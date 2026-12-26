"""Engine DB Agent - FastAPI backend.

Provides:
- Google OAuth flow (Sheets scope)
- Sheets read/write proxy
- AI audit / chat / build / research endpoints (Claude via Anthropic's official library, see llm.py)
- Approval queue
- Simple web research scraping
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional
from urllib.parse import quote_plus

import httpx
from bs4 import BeautifulSoup
from dotenv import load_dotenv
from fastapi import BackgroundTasks, Cookie, Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse, RedirectResponse
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import Flow
from googleapiclient.discovery import build
from itsdangerous import BadSignature, URLSafeTimedSerializer
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
from starlette.middleware.cors import CORSMiddleware

from llm import LlmChat, UserMessage  # replaces Emergent's emergentintegrations
from mailer import EmailError, Mailer

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("engine_db_agent")

# ---- Config ----
MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
GOOGLE_CLIENT_ID = os.environ["GOOGLE_CLIENT_ID"]
GOOGLE_CLIENT_SECRET = os.environ["GOOGLE_CLIENT_SECRET"]
OAUTH_REDIRECT_URI = os.environ["OAUTH_REDIRECT_URI"]
FRONTEND_URL = os.environ["FRONTEND_URL"]
SESSION_SECRET = os.environ["SESSION_SECRET"]
ANTHROPIC_API_KEY = os.environ["ANTHROPIC_API_KEY"]
DEFAULT_SHEET_ID = os.environ.get("DEFAULT_SHEET_ID", "")
CORS_ORIGINS = os.environ.get("CORS_ORIGINS", "*").split(",")

ADMIN_EMAIL = os.environ.get("ADMIN_EMAIL", "").strip().lower()

mailer = Mailer.from_env(os.environ)  # stops the server if local email mode is on for a real site

SCOPES = [
    "https://www.googleapis.com/auth/spreadsheets",
    "openid",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/userinfo.profile",
]
CLAUDE_MODEL = ("anthropic", os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5"))

# ---- Mongo ----
client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

# ---- Session signing ----
signer = URLSafeTimedSerializer(SESSION_SECRET, salt="session")
SESSION_COOKIE = "edb_session"
SESSION_MAX_AGE = 60 * 60 * 24 * 14  # 14 days


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat()


def parse_iso(value: str | datetime) -> datetime:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    return datetime.fromisoformat(value)


# ---- Models ----
class StatusOut(BaseModel):
    ok: bool = True


class MeOut(BaseModel):
    user_id: str
    email: str
    name: Optional[str] = None
    picture: Optional[str] = None
    connected: bool
    sheet_id: Optional[str] = None
    sheet_title: Optional[str] = None
    default_sheet_id: Optional[str] = None
    role: str = "viewer"
    auth_provider: str = "google"
    email_verified: bool = True


class TabInfo(BaseModel):
    name: str
    sheet_id: int
    rows: int
    cols: int


class TabData(BaseModel):
    name: str
    headers: list[str]
    rows: list[list[str]]
    row_count: int


class ChatMessageIn(BaseModel):
    session_id: str
    message: str
    context: Optional[dict[str, Any]] = None


class ChatMessageOut(BaseModel):
    session_id: str
    reply: str
    citations: list[str] = []


class AuditRequest(BaseModel):
    tab_name: str
    max_rows: int = 60


class AuditIssue(BaseModel):
    severity: str  # high | medium | low
    category: str  # missing | duplicate | inconsistent | suspicious | format | other
    row_index: Optional[int] = None
    column: Optional[str] = None
    description: str
    suggestion: Optional[str] = None
    confidence: str = "Estimated"


class AuditResult(BaseModel):
    tab_name: str
    issues: list[AuditIssue]
    summary: str
    stats: dict[str, Any]


class ResearchRequest(BaseModel):
    query: str
    tab_name: Optional[str] = None
    part_context: Optional[dict[str, Any]] = None


class ResearchResult(BaseModel):
    summary: str
    findings: list[dict[str, Any]]
    sources: list[dict[str, str]]


class BuildSpec(BaseModel):
    block: Optional[str] = None
    crankshaft: Optional[str] = None
    rod: Optional[str] = None
    piston: Optional[str] = None
    camshaft: Optional[str] = None
    head: Optional[str] = None
    valves: Optional[str] = None
    rockers: Optional[str] = None
    valve_springs: Optional[str] = None
    pushrods: Optional[str] = None
    flywheel: Optional[str] = None
    clutch: Optional[str] = None
    torque_converter: Optional[str] = None
    stage_kit: Optional[str] = None
    carburetor: Optional[str] = None
    exhaust: Optional[str] = None
    ignition: Optional[str] = None
    fuel: Optional[str] = None
    use_case: Optional[str] = None
    notes: Optional[str] = None


class BuildEstimate(BaseModel):
    estimated_hp: str
    estimated_torque: str
    rpm_range: str
    reliability: str
    heat_profile: str
    notes: str
    compatibility_warnings: list[str]
    recommended_changes: list[str]
    confidence: str


class BuilderExplainIn(BaseModel):
    step_key: str
    step_label: str
    selected_value: Optional[str] = None
    spec_so_far: dict[str, str] = {}


class BuilderExplainOut(BaseModel):
    explanation: str
    source: str = "ai"  # "ai" or "fallback"


class ApprovalCreate(BaseModel):
    tab_name: str
    row_index: int  # 1-based row in sheet (excluding header) — None for new rows
    operation: str  # update | append | delete
    cell_updates: Optional[dict[str, str]] = None  # column header -> new value
    new_row: Optional[list[str]] = None  # for append
    rationale: str
    source: Optional[str] = None
    confidence: str = "Estimated"


class ApprovalOut(ApprovalCreate):
    id: str
    status: str
    created_at: str
    decided_at: Optional[str] = None


# ---- Session helpers ----
def make_session_cookie(user: dict, via: str) -> str:
    """`via` is how they signed in ("google" or "password"). `sv` must match the account's
    session_version, so raising that number ends every session the account has."""
    return signer.dumps({"uid": user["user_id"], "sv": user.get("session_version", 0), "via": via})


def read_session(value: Optional[str]) -> Optional[dict]:
    if not value:
        return None
    try:
        data = signer.loads(value, max_age=SESSION_MAX_AGE)
        return data if data.get("uid") else None
    except BadSignature:
        return None
    except Exception:
        return None


def password_proven(user: dict) -> bool:
    """True once the account's password was confirmed from a link sent to its inbox.

    Accounts verified before links were emailed lack `verified_via`: their check proved nothing,
    so they have to verify again.
    """
    accepted = {"email", "local"} if mailer.local_mode else {"email"}
    return bool(user.get("email_verified")) and user.get("verified_via") in accepted


def is_admin_account(user: dict) -> bool:
    return bool(ADMIN_EMAIL) and user.get("email", "").lower() == ADMIN_EMAIL and user.get("auth_provider") == "google"


async def current_user(request: Request) -> dict:
    session = read_session(request.cookies.get(SESSION_COOKIE))
    if not session:
        raise HTTPException(status_code=401, detail="Not authenticated")
    uid = session["uid"]
    user = await db.users.find_one({"user_id": uid}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    if session.get("sv", 0) != user.get("session_version", 0):
        raise HTTPException(status_code=401, detail="Session ended")
    if session.get("via") != "google" and user.get("password_hash") and not password_proven(user):
        raise HTTPException(status_code=401, detail="Email not verified")
    # Worked out on every request, never read from the database, so changing ADMIN_EMAIL takes
    # effect at once and a password sign-in is never admin.
    user["role"] = "admin" if session.get("via") == "google" and is_admin_account(user) else "viewer"
    return user


async def require_admin(user: dict = Depends(current_user)) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin only")
    return user


async def data_owner_id(user: dict) -> str:
    """For read endpoints, viewers see the admin's connected data."""
    if user.get("role") == "admin":
        return user["user_id"]
    admin = await db.users.find_one({"email": ADMIN_EMAIL, "auth_provider": "google"}, {"_id": 0, "user_id": 1})
    if admin:
        return admin["user_id"]
    return user["user_id"]


# ---- Google OAuth helpers ----
def _flow(code_verifier: Optional[str] = None) -> Flow:
    flow = Flow.from_client_config(
        {
            "web": {
                "client_id": GOOGLE_CLIENT_ID,
                "client_secret": GOOGLE_CLIENT_SECRET,
                "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                "token_uri": "https://oauth2.googleapis.com/token",
            }
        },
        scopes=SCOPES,
        redirect_uri=OAUTH_REDIRECT_URI,
        autogenerate_code_verifier=True,
    )
    if code_verifier is not None:
        flow.code_verifier = code_verifier
    return flow


async def get_user_creds(user: dict) -> Credentials:
    token = user.get("token")
    if not token:
        raise HTTPException(status_code=400, detail="Google not connected")
    creds = Credentials(
        token=token["access_token"],
        refresh_token=token.get("refresh_token"),
        token_uri=token["token_uri"],
        client_id=token["client_id"],
        client_secret=token["client_secret"],
        scopes=token.get("scopes", SCOPES),
    )
    expires = parse_iso(token["expires_at"])
    if now_utc() >= expires - timedelta(seconds=60):
        await asyncio.to_thread(creds.refresh, GoogleRequest())
        await db.users.update_one(
            {"user_id": user["user_id"]},
            {
                "$set": {
                    "token.access_token": creds.token,
                    "token.expires_at": iso(creds.expiry.replace(tzinfo=timezone.utc) if creds.expiry else now_utc() + timedelta(minutes=50)),
                }
            },
        )
    return creds


def _sheets_service(creds: Credentials):
    return build("sheets", "v4", credentials=creds, cache_discovery=False)


# ---- App ----
app = FastAPI(title="Engine DB Agent")
api = app.router  # we'll mount /api prefix at the end


@app.get("/api/health", response_model=StatusOut)
async def health():
    return StatusOut()


# ---- Auth endpoints ----
@app.get("/api/auth/login")
async def auth_login():
    flow = _flow()
    state = secrets.token_urlsafe(24)
    url, _ = flow.authorization_url(access_type="offline", prompt="consent", state=state)
    await db.oauth_states.insert_one(
        {
            "state": state,
            "code_verifier": flow.code_verifier,
            "created_at": iso(now_utc()),
        }
    )
    return {"authorization_url": url}


@app.get("/api/oauth/sheets/callback")
async def oauth_callback(code: str = Query(...), state: str = Query(...)):
    record = await db.oauth_states.find_one({"state": state})
    if not record:
        return RedirectResponse(f"{FRONTEND_URL}/?error=invalid_state")
    await db.oauth_states.delete_one({"state": state})

    flow = _flow(code_verifier=record.get("code_verifier"))
    import warnings

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            await asyncio.to_thread(flow.fetch_token, code=code)
    except Exception:
        logger.exception("OAuth fetch_token failed")
        return RedirectResponse(f"{FRONTEND_URL}/?error=token_exchange_failed")
    creds = flow.credentials

    granted = set(creds.scopes or [])
    if "https://www.googleapis.com/auth/spreadsheets" not in granted:
        return RedirectResponse(f"{FRONTEND_URL}/?error=missing_sheets_scope")

    # Get user profile
    async with httpx.AsyncClient(timeout=15) as http:
        resp = await http.get(
            "https://www.googleapis.com/oauth2/v2/userinfo",
            headers={"Authorization": f"Bearer {creds.token}"},
        )
        if resp.status_code != 200:
            return RedirectResponse(f"{FRONTEND_URL}/?error=userinfo_failed")
        info = resp.json()

    email = (info.get("email") or "").strip().lower()
    if not email or info.get("verified_email") is not True:
        return RedirectResponse(f"{FRONTEND_URL}/?error=google_email_not_verified")
    expires_at = creds.expiry.replace(tzinfo=timezone.utc) if creds.expiry else now_utc() + timedelta(minutes=50)

    # Older Google accounts may be stored with capital letters.
    existing = await db.users.find_one({"email": {"$in": [email, info["email"]]}})
    user_id = existing["user_id"] if existing else str(uuid.uuid4())
    token_doc = {
        "access_token": creds.token,
        "refresh_token": creds.refresh_token or (existing or {}).get("token", {}).get("refresh_token"),
        "expires_at": iso(expires_at),
        "client_id": GOOGLE_CLIENT_ID,
        "client_secret": GOOGLE_CLIENT_SECRET,
        "token_uri": "https://oauth2.googleapis.com/token",
        "scopes": list(creds.scopes or SCOPES),
    }
    update = {
        "user_id": user_id,
        "email": email,
        "name": info.get("name"),
        "picture": info.get("picture"),
        "token": token_doc,
        "auth_provider": "google",
        "email_verified": True,
        "updated_at": iso(now_utc()),
    }
    changes = {"$set": update, "$setOnInsert": {"created_at": iso(now_utc())}}
    if existing and existing.get("password_hash") and not password_proven(existing):
        # Anyone could have set this password without owning the inbox. Google just proved who does,
        # so drop the password and any pending link, and end every session the account had.
        changes["$unset"] = {
            "password_hash": "", "verified_via": "", "verification_token": "",
            "verification_token_hash": "", "verification_expires": "", "verification_sent_at": "",
        }
        changes["$inc"] = {"session_version": 1}
    await db.users.update_one(
        {"user_id": user_id},
        changes,
        upsert=True,
    )

    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    session_value = make_session_cookie(user, via="google")
    response = RedirectResponse(f"{FRONTEND_URL}/dashboard")
    response.set_cookie(
        SESSION_COOKIE,
        session_value,
        max_age=SESSION_MAX_AGE,
        httponly=True,
        samesite="lax",
        secure=True,
        path="/",
    )
    return response


@app.post("/api/auth/logout")
async def logout(response: JSONResponse = None):
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(SESSION_COOKIE, path="/")
    return resp


@app.get("/api/auth/me", response_model=MeOut)
async def auth_me(user: dict = Depends(current_user)):
    sheet = await db.user_sheets.find_one({"user_id": user["user_id"]}, {"_id": 0})
    return MeOut(
        user_id=user["user_id"],
        email=user["email"],
        name=user.get("name"),
        picture=user.get("picture"),
        connected=True,
        sheet_id=(sheet or {}).get("spreadsheet_id"),
        sheet_title=(sheet or {}).get("title"),
        default_sheet_id=DEFAULT_SHEET_ID or None,
        role=user.get("role", "viewer"),
        auth_provider=user.get("auth_provider", "google"),
        email_verified=user.get("email_verified", True),
    )


# ---- Sheets endpoints ----
SHEET_URL_RE = re.compile(r"/spreadsheets/d/([A-Za-z0-9_-]+)")


def extract_sheet_id(value: str) -> str:
    value = value.strip()
    match = SHEET_URL_RE.search(value)
    if match:
        return match.group(1)
    return value


class ConnectSheetIn(BaseModel):
    spreadsheet_id_or_url: str


@app.post("/api/sheets/connect")
async def connect_sheet(payload: ConnectSheetIn, user: dict = Depends(require_admin)):
    sid = extract_sheet_id(payload.spreadsheet_id_or_url)
    if not sid:
        raise HTTPException(status_code=400, detail="Could not parse Sheet ID")
    creds = await get_user_creds(user)
    try:
        meta = await asyncio.to_thread(
            lambda: _sheets_service(creds).spreadsheets().get(spreadsheetId=sid, includeGridData=False).execute()
        )
    except Exception as e:
        logger.exception("Sheet metadata failed")
        raise HTTPException(status_code=400, detail=f"Could not open sheet: {e}")

    tabs = [
        {
            "name": s["properties"]["title"],
            "sheet_id": s["properties"]["sheetId"],
            "rows": s["properties"].get("gridProperties", {}).get("rowCount", 0),
            "cols": s["properties"].get("gridProperties", {}).get("columnCount", 0),
        }
        for s in meta.get("sheets", [])
    ]

    doc = {
        "user_id": user["user_id"],
        "spreadsheet_id": sid,
        "title": meta.get("properties", {}).get("title"),
        "tabs": tabs,
        "connected_at": iso(now_utc()),
    }
    await db.user_sheets.update_one({"user_id": user["user_id"]}, {"$set": doc}, upsert=True)
    return {"ok": True, "spreadsheet_id": sid, "title": doc["title"], "tabs": tabs}


@app.get("/api/sheets/tabs")
async def list_tabs(user: dict = Depends(current_user)):
    sheet = await db.user_sheets.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not sheet:
        raise HTTPException(status_code=400, detail="No sheet connected")
    return {"spreadsheet_id": sheet["spreadsheet_id"], "title": sheet["title"], "tabs": sheet.get("tabs", [])}


@app.get("/api/sheets/data")
async def get_tab_data(tab: str = Query(...), user: dict = Depends(current_user)):
    owner_id = await data_owner_id(user)
    sheet = await db.user_sheets.find_one({"user_id": owner_id}, {"_id": 0})
    if not sheet:
        raise HTTPException(status_code=400, detail="No sheet connected")
    # Viewers: use cached data only (no Google API call) since we have admin's creds, not theirs
    if user.get("role") != "admin":
        cache = await db.sheet_cache.find_one({"user_id": owner_id, "tab": tab}, {"_id": 0})
        if cache:
            return {"name": tab, "headers": cache["headers"], "rows": cache["rows"], "row_count": len(cache["rows"])}
        # Otherwise fall through to live read using admin's credentials
        admin = await db.users.find_one({"user_id": owner_id})
        if admin:
            user = admin
    creds = await get_user_creds(user)
    range_ = f"'{tab}'"
    try:
        result = await asyncio.to_thread(
            lambda: _sheets_service(creds)
            .spreadsheets()
            .values()
            .get(spreadsheetId=sheet["spreadsheet_id"], range=range_)
            .execute()
        )
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Read failed: {e}")

    values = result.get("values", [])
    headers = values[0] if values else []
    rows = values[1:] if len(values) > 1 else []
    max_cols = max([len(headers)] + [len(r) for r in rows]) if values else 0
    headers = headers + [""] * (max_cols - len(headers))
    rows = [r + [""] * (max_cols - len(r)) for r in rows]
    await db.sheet_cache.update_one(
        {"user_id": owner_id, "tab": tab},
        {"$set": {"headers": headers, "rows": rows, "cached_at": iso(now_utc())}},
        upsert=True,
    )
    return {"name": tab, "headers": headers, "rows": rows, "row_count": len(rows)}


class WriteCellIn(BaseModel):
    tab: str
    row_index: int  # 1-based, excluding header (1 = first data row)
    column: str  # header name
    value: str


@app.post("/api/sheets/write_cell")
async def write_cell(payload: WriteCellIn, user: dict = Depends(require_admin)):
    sheet = await db.user_sheets.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not sheet:
        raise HTTPException(status_code=400, detail="No sheet connected")
    cache = await db.sheet_cache.find_one({"user_id": user["user_id"], "tab": payload.tab}, {"_id": 0})
    if not cache:
        # Force a read first
        await get_tab_data(payload.tab, user)  # type: ignore
        cache = await db.sheet_cache.find_one({"user_id": user["user_id"], "tab": payload.tab}, {"_id": 0})
    headers = cache["headers"]
    try:
        col_idx = headers.index(payload.column)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Column '{payload.column}' not found in tab")
    col_letter = _col_letter(col_idx)
    sheet_row = payload.row_index + 1  # header offset
    rng = f"'{payload.tab}'!{col_letter}{sheet_row}"
    creds = await get_user_creds(user)
    try:
        await asyncio.to_thread(
            lambda: _sheets_service(creds)
            .spreadsheets()
            .values()
            .update(
                spreadsheetId=sheet["spreadsheet_id"],
                range=rng,
                valueInputOption="USER_ENTERED",
                body={"values": [[payload.value]]},
            )
            .execute()
        )
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Write failed: {e}")
    return {"ok": True, "range": rng}


class AppendRowIn(BaseModel):
    tab: str
    values: list[str]


@app.post("/api/sheets/append")
async def append_row(payload: AppendRowIn, user: dict = Depends(require_admin)):
    sheet = await db.user_sheets.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not sheet:
        raise HTTPException(status_code=400, detail="No sheet connected")
    creds = await get_user_creds(user)
    rng = f"'{payload.tab}'!A:A"
    try:
        await asyncio.to_thread(
            lambda: _sheets_service(creds)
            .spreadsheets()
            .values()
            .append(
                spreadsheetId=sheet["spreadsheet_id"],
                range=rng,
                valueInputOption="USER_ENTERED",
                insertDataOption="INSERT_ROWS",
                body={"values": [payload.values]},
            )
            .execute()
        )
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Append failed: {e}")
    return {"ok": True}


def _col_letter(idx: int) -> str:
    n = idx + 1
    letters = ""
    while n > 0:
        n, rem = divmod(n - 1, 26)
        letters = chr(65 + rem) + letters
    return letters


# ---- AI helpers ----
def _make_chat(session_id: str, system_message: str) -> LlmChat:
    return LlmChat(
        api_key=ANTHROPIC_API_KEY,
        session_id=session_id,
        system_message=system_message,
    ).with_model(*CLAUDE_MODEL)


SYSTEM_BASE = (
    "You are an expert engine engineering and database management agent specializing in small "
    "single-cylinder engines (Honda GX/Predator/Tillotson/clones) from 79cc to 420cc, used in "
    "mini bikes, go-karts, drag, oval-track and racing applications. You understand cylinder "
    "head flow, cam timing, valve train, compression, ignition, carburetion, and dyno analysis. "
    "Be precise. Use real engineering units (in, mm, g, cc, CFM, RPM, deg). When you are unsure, "
    "label data as 'Estimated' or 'Unverified'. Never fabricate part numbers or measurements. "
    "When citing flow numbers, durations, lifts, valve sizes, jet sizes, etc., reference the "
    "source category: OEM Verified, Manufacturer Verified, Dyno Verified, Community Verified, "
    "Estimated, or Unverified."
)


def _condense(headers: list[str], rows: list[list[str]], max_rows: int = 80) -> str:
    if not headers:
        return "(empty tab)"
    selected = rows[:max_rows]
    lines = ["| " + " | ".join(headers) + " |"]
    lines.append("|" + "|".join(["---"] * len(headers)) + "|")
    for i, r in enumerate(selected, start=1):
        cells = [str(c).replace("|", "/") for c in r]
        # Pad/truncate to header width
        if len(cells) < len(headers):
            cells = cells + [""] * (len(headers) - len(cells))
        else:
            cells = cells[: len(headers)]
        lines.append("| " + " | ".join(cells) + " |")
    if len(rows) > max_rows:
        lines.append(f"... ({len(rows) - max_rows} more rows truncated)")
    return "\n".join(lines)


# ---- Chat ----
@app.post("/api/ai/chat", response_model=ChatMessageOut)
async def ai_chat(payload: ChatMessageIn, user: dict = Depends(current_user)):
    session_id = payload.session_id or str(uuid.uuid4())
    sheet = await db.user_sheets.find_one({"user_id": user["user_id"]}, {"_id": 0})
    context_block = ""
    if payload.context and payload.context.get("tab"):
        cache = await db.sheet_cache.find_one(
            {"user_id": user["user_id"], "tab": payload.context["tab"]}, {"_id": 0}
        )
        if cache:
            context_block = f"\n\nCurrent tab '{payload.context['tab']}' (cached snapshot):\n" + _condense(
                cache["headers"], cache["rows"], max_rows=40
            )

    system = SYSTEM_BASE
    if sheet:
        system += f"\n\nConnected spreadsheet: '{sheet.get('title')}' with tabs: {', '.join(t['name'] for t in sheet.get('tabs', []))}."
    if context_block:
        system += context_block

    chat = _make_chat(session_id, system)
    # Persist user message
    await db.chat_messages.insert_one(
        {
            "session_id": session_id,
            "user_id": user["user_id"],
            "role": "user",
            "content": payload.message,
            "created_at": iso(now_utc()),
        }
    )
    try:
        reply = await chat.send_message(UserMessage(text=payload.message))
    except Exception as exc:
        msg = str(exc)
        if "Budget has been exceeded" in msg or "budget_exceeded" in msg:
            raise HTTPException(
                status_code=402,
                detail="AI budget exhausted. Add credit or raise the spending limit in the Anthropic Console (console.anthropic.com).",
            )
        raise HTTPException(status_code=502, detail=f"AI provider error: {msg[:300]}")
    reply_text = reply if isinstance(reply, str) else str(reply)

    await db.chat_messages.insert_one(
        {
            "session_id": session_id,
            "user_id": user["user_id"],
            "role": "assistant",
            "content": reply_text,
            "created_at": iso(now_utc()),
        }
    )
    return ChatMessageOut(session_id=session_id, reply=reply_text)


@app.get("/api/ai/chat/{session_id}")
async def chat_history(session_id: str, user: dict = Depends(current_user)):
    msgs = (
        await db.chat_messages.find(
            {"session_id": session_id, "user_id": user["user_id"]},
            {"_id": 0},
        )
        .sort("created_at", 1)
        .to_list(500)
    )
    return {"session_id": session_id, "messages": msgs}


# ---- Audit ----
AUDIT_INSTRUCTION = (
    "You are auditing a tab of the engine parts database. Identify issues: missing critical "
    "specs, duplicate entries, inconsistent units/formatting, suspicious or out-of-range values, "
    "broken compatibility claims, and weak provenance. Return STRICT JSON only, no prose, no "
    "code fences, matching this schema:\n"
    '{ "summary": "<short overview>", '
    '"issues": [ { "severity": "high|medium|low", '
    '"category": "missing|duplicate|inconsistent|suspicious|format|other", '
    '"row_index": <int or null, 1-based excluding header>, '
    '"column": "<header name or null>", '
    '"description": "<what is wrong>", '
    '"suggestion": "<concrete fix or null>", '
    '"confidence": "OEM Verified|Manufacturer Verified|Dyno Verified|Community Verified|Estimated|Unverified" '
    "} ] }\n"
    "Limit to the 25 most important issues. Be conservative; don't flag valid blanks in optional cols."
)


def _strip_json(text: str) -> str:
    s = text.strip()
    if s.startswith("```"):
        s = re.sub(r"^```(?:json)?", "", s).rstrip("`").strip()
    # Grab first JSON object
    start = s.find("{")
    end = s.rfind("}")
    if start != -1 and end != -1:
        s = s[start : end + 1]
    return s


@app.post("/api/ai/audit", response_model=AuditResult)
async def ai_audit(payload: AuditRequest, user: dict = Depends(require_admin)):
    cache = await db.sheet_cache.find_one(
        {"user_id": user["user_id"], "tab": payload.tab_name}, {"_id": 0}
    )
    if not cache:
        raise HTTPException(status_code=400, detail="Load the tab first via /api/sheets/data")
    table = _condense(cache["headers"], cache["rows"], max_rows=payload.max_rows)
    prompt = (
        f"{AUDIT_INSTRUCTION}\n\nTab: {payload.tab_name}\nHeaders: {cache['headers']}\n\n"
        f"Data (showing up to {payload.max_rows} rows):\n{table}"
    )
    chat = _make_chat(f"audit-{user['user_id']}-{payload.tab_name}-{uuid.uuid4()}", SYSTEM_BASE)
    try:
        raw = await chat.send_message(UserMessage(text=prompt))
    except Exception as exc:
        msg = str(exc)
        if "Budget has been exceeded" in msg or "budget_exceeded" in msg:
            raise HTTPException(
                status_code=402,
                detail="AI budget exhausted. Add credit or raise the spending limit in the Anthropic Console (console.anthropic.com).",
            )
        raise HTTPException(status_code=502, detail=f"AI provider error: {msg[:300]}")
    raw_text = raw if isinstance(raw, str) else str(raw)
    try:
        data = json.loads(_strip_json(raw_text))
    except Exception:
        data = {"summary": "Could not parse AI output", "issues": []}
    issues = []
    for it in data.get("issues", []):
        try:
            issues.append(AuditIssue(**it))
        except Exception:
            continue
    stats = {
        "row_count": len(cache["rows"]),
        "col_count": len(cache["headers"]),
        "issues_total": len(issues),
        "high": sum(1 for i in issues if i.severity == "high"),
        "medium": sum(1 for i in issues if i.severity == "medium"),
        "low": sum(1 for i in issues if i.severity == "low"),
    }
    result = AuditResult(
        tab_name=payload.tab_name,
        issues=issues,
        summary=data.get("summary", ""),
        stats=stats,
    )
    await db.audits.insert_one(
        {
            "user_id": user["user_id"],
            "tab_name": payload.tab_name,
            "summary": result.summary,
            "stats": stats,
            "issues": [i.model_dump() for i in issues],
            "created_at": iso(now_utc()),
        }
    )
    return result


# ---- Build configurator ----
BUILD_INSTRUCTION = (
    "Estimate this small single-cylinder engine build's performance. Consider the FULL valvetrain "
    "(rockers, valve springs, pushrods, valve weight), driveline (flywheel, clutch, torque converter), "
    "and any stage kits. If the chosen camshaft profile or RPM target needs heavier valve springs, "
    "stronger rockers, lighter flywheels, or different clutch engagement, call it out explicitly in "
    "recommended_changes — and if the user supplied those parts already, verify they're appropriate. "
    "Output STRICT JSON, no prose:"
    '\n{ "estimated_hp": "<x-y hp>", "estimated_torque": "<x-y ft-lb>", '
    '"rpm_range": "<idle - redline>", "reliability": "<low|medium|high|race-only>", '
    '"heat_profile": "<short>", "notes": "<engineering reasoning, 2-4 sentences>", '
    '"compatibility_warnings": ["..."], "recommended_changes": ["..."], '
    '"confidence": "OEM Verified|Manufacturer Verified|Dyno Verified|Community Verified|Estimated|Unverified" }'
)


@app.post("/api/ai/build", response_model=BuildEstimate)
async def ai_build(payload: BuildSpec, user: dict = Depends(current_user)):
    spec = json.dumps(payload.model_dump(exclude_none=True), indent=2)
    prompt = (
        f"{BUILD_INSTRUCTION}\n\nBuild spec:\n{spec}\n\n"
        "Consider piston-to-valve clearance, cam-spring match, jetting vs flow, gearing and use case."
    )
    chat = _make_chat(f"build-{user['user_id']}-{uuid.uuid4()}", SYSTEM_BASE)
    try:
        raw = await chat.send_message(UserMessage(text=prompt))
    except Exception as exc:
        msg = str(exc)
        if "Budget has been exceeded" in msg or "budget_exceeded" in msg:
            raise HTTPException(
                status_code=402,
                detail="AI budget exhausted. Add credit or raise the spending limit in the Anthropic Console (console.anthropic.com).",
            )
        raise HTTPException(status_code=502, detail=f"AI provider error: {msg[:300]}")
    raw_text = raw if isinstance(raw, str) else str(raw)
    try:
        data = json.loads(_strip_json(raw_text))
        return BuildEstimate(**data)
    except Exception:
        logger.exception("Build parse failed")
        return BuildEstimate(
            estimated_hp="?",
            estimated_torque="?",
            rpm_range="?",
            reliability="?",
            heat_profile="?",
            notes=raw_text[:800],
            compatibility_warnings=[],
            recommended_changes=[],
            confidence="Unverified",
        )


# ---- Engine Builder Assistant (guided, step-by-step teaching flow) ----
BUILDER_TEACH_INSTRUCTION = (
    "You are a patient, encouraging small-engine teacher helping a complete beginner build a "
    "single-cylinder engine (Honda GX/Predator/Tillotson/clone style, 79cc-420cc) one part at a "
    "time, in a fixed build order, so they walk away actually understanding how the engine works. "
    "For the CURRENT step, write a short explanation in plain English, around 80-150 words, as a "
    "couple of short paragraphs with no markdown headers, bullet characters, or JSON. Cover, in "
    "this order: "
    "(1) what this part physically is and the specific job it does while the engine is running; "
    "(2) why it has to be picked at THIS point in the order -- what it depends on from parts "
    "already chosen earlier in the build, and what it will lock in or constrain for parts still to "
    "come; "
    "(3) only if the user has already picked a specific part for this step, one extra sentence on "
    "how that particular choice fits with (or risks clashing with) what's already in the build. "
    "Be concrete and specific to the actual parts named in the build-so-far, never generic filler "
    "text. Never invent specific measurements, flow numbers or part numbers that were not given to "
    "you -- speak in principles when you don't have the exact figure."
)

BUILDER_STEP_FALLBACK = {
    "block": (
        "The block is the foundation of the engine -- it's the cylinder, the crankcase, and the "
        "mounting points for everything else, all in one casting. Every other part you pick from "
        "here on has to physically fit and be rated for this specific block, which is why it's the "
        "very first choice: it sets the bore size, deck height, and overall architecture that the "
        "rest of the build has to match."
    ),
    "crankshaft": (
        "The crankshaft turns the up-and-down motion of the piston into the spinning motion that "
        "drives the output shaft. Stock cranks are reliable but limited in RPM and stroke; "
        "aftermarket and stroker cranks change the stroke length (and therefore displacement and "
        "powerband) and need a rod, piston, and often a taller block to match -- which is why this "
        "comes right after the block, before anything else is sized."
    ),
    "camshaft": (
        "The camshaft controls exactly when the intake and exhaust valves open and close, and for "
        "how long. A wilder cam moves the powerband higher up in the RPM range but can need "
        "stiffer valve springs and a different flywheel/clutch setup to stay reliable -- so it's "
        "picked early, right after the bottom end, because it drives several of the choices coming "
        "later in valvetrain and gearing."
    ),
    "flywheel": (
        "The flywheel stores rotational energy to smooth out the power pulses of a single-cylinder "
        "engine and carries the ignition magnets. A lighter flywheel lets the engine rev up faster "
        "(good for a racier cam) but makes low-RPM power feel weaker and can make the clutch "
        "engagement more abrupt, so it's chosen with the camshaft's powerband already in mind."
    ),
    "ignition": (
        "The ignition coil fires the spark plug at the right instant to ignite the air/fuel "
        "mixture. A performance coil with the right timing curve matters more as compression and "
        "RPM go up, so it's matched to the bottom end and cam you've already chosen rather than "
        "picked in isolation."
    ),
    "rod": (
        "The connecting rod links the piston to the crankshaft's rod journal. Its length and "
        "strength have to match the crank's stroke and journal size exactly, and a stronger rod is "
        "what lets you safely rev higher or run more compression -- which is why it's picked right "
        "after the crank, before the piston."
    ),
    "piston": (
        "The piston is what the combustion pressure actually pushes on, and its dome shape, "
        "compression height, and wrist-pin size have to match the rod and block you've already "
        "picked (and will set your final compression ratio together with the head). Getting this "
        "wrong is the single most common source of piston-to-valve or deck-height problems, which "
        "is why it comes right after the rod."
    ),
    "head": (
        "The cylinder head seals the top of the combustion chamber and holds the valves, springs, "
        "and ports that control airflow in and out. Its combustion-chamber volume combines with "
        "the piston you just picked to set your actual compression ratio, and its port size has to "
        "work with the cam and carb choices still to come."
    ),
    "valves": (
        "The valves open and close to let air/fuel in and exhaust out. Bigger valves can flow more "
        "air (more top-end power) but have to physically fit the head you picked without hitting "
        "the piston at the exact lift and timing your camshaft commands -- so valve sizing is "
        "checked against both of those earlier choices."
    ),
    "valve_springs": (
        "Valve springs close the valves against the cam's lobes, and the retainers, keepers, and "
        "lash caps are the small hardware that actually locks the spring onto the valve stem and "
        "sets the valve lash (clearance). A wilder cam needs stiffer springs and often different "
        "retainers to keep the valve from 'floating' (bouncing open) at high RPM, so this is sized "
        "directly off the camshaft you already chose."
    ),
    "rockers": (
        "Rocker arms pivot to transfer the pushrod's motion into valve movement, often with a "
        "ratio that multiplies the cam's lift. Higher-ratio rockers increase effective valve lift "
        "without changing the cam, but they also increase stress on the valve springs and pushrods "
        "you're about to pick, so they're chosen with the cam and springs already in mind."
    ),
    "pushrods": (
        "Pushrods transmit the cam's motion up to the rocker arms. Their length has to match the "
        "exact stack-up of block, cam, lifter, and head you've already chosen, and stiffer "
        "(hardened or larger-diameter) pushrods resist flexing at high RPM when stiffer valve "
        "springs are in play -- which is why pushrods are the last valvetrain piece to be picked."
    ),
    "carburetor": (
        "The carburetor meters the air/fuel mixture the engine burns. Its size (venturi diameter) "
        "needs to roughly match the engine's displacement and the head/cam's airflow potential -- "
        "too big and it hurts low-end throttle response, too small and it chokes the top end you "
        "just built for."
    ),
    "exhaust": (
        "The exhaust lets spent gases escape and, through its pipe length and diameter, actually "
        "tunes the engine's powerband by timing pressure waves that help pull the next charge in. "
        "It's matched to the cam and carb so the whole intake-to-exhaust airflow path works "
        "together instead of fighting itself."
    ),
    "cosmetic": (
        "These last choices -- side cover, valve cover, intake manifold finish, and exhaust style "
        "-- are about looks rather than performance, so they're saved for the end: everything "
        "mechanical is already locked in, so now you're just picking the finish and styling that "
        "fits your build's theme."
    ),
}


def _builder_fallback_text(step_key: str) -> str:
    return BUILDER_STEP_FALLBACK.get(
        step_key,
        "This part plays an important role in how the engine runs -- pick it based on your build "
        "goals, budget, and how it needs to work with the parts you've already chosen.",
    )


@app.post("/api/ai/builder_explain", response_model=BuilderExplainOut)
async def builder_explain(payload: BuilderExplainIn, user: dict = Depends(current_user)):
    owner_id = await data_owner_id(user)
    sheet = await db.user_sheets.find_one({"user_id": owner_id}, {"_id": 0})

    context_block = ""
    keywords = BUILD_SLOT_TABS.get(payload.step_key)
    if sheet and keywords:
        tab_name = _find_tab(sheet.get("tabs", []), keywords)
        if tab_name:
            cache = await db.sheet_cache.find_one(
                {"user_id": owner_id, "tab": tab_name}, {"_id": 0}
            )
            if cache and cache.get("headers"):
                context_block = (
                    f"\n\nReference data from the '{tab_name}' tab (ground your explanation in "
                    f"this real data where relevant, don't dump it verbatim):\n"
                    + _condense(cache["headers"], cache["rows"], max_rows=15)
                )

    spec_lines = "\n".join(f"- {k}: {v}" for k, v in payload.spec_so_far.items() if v) or (
        "(nothing chosen yet -- this is the first part of the build)"
    )
    if payload.selected_value:
        selected_line = f"\n\nThe user just selected for this step: {payload.selected_value}"
    else:
        selected_line = (
            "\n\nThe user has not picked a specific part for this step yet -- explain the "
            "category and what to look for in general."
        )

    prompt = (
        f"Current step: {payload.step_label} (key: {payload.step_key})\n\n"
        f"Parts already chosen earlier in this build, in order:\n{spec_lines}"
        f"{selected_line}"
        f"{context_block}"
    )

    chat = _make_chat(
        f"builder-{user['user_id']}-{uuid.uuid4()}",
        f"{SYSTEM_BASE}\n\n{BUILDER_TEACH_INSTRUCTION}",
    )
    try:
        raw = await chat.send_message(UserMessage(text=prompt))
        text = raw if isinstance(raw, str) else str(raw)
        text = text.strip()
        if not text:
            raise ValueError("empty response")
        return BuilderExplainOut(explanation=text, source="ai")
    except Exception:
        return BuilderExplainOut(explanation=_builder_fallback_text(payload.step_key), source="fallback")


# ---- Research (web + LLM synthesis) ----
async def _ddg_search(
    query: str, max_results: int = 5, site_filters: Optional[list[str]] = None
) -> list[dict[str, str]]:
    """Search DDG. If site_filters is provided, restrict to those domains via `site:` operator."""
    final_q = query
    if site_filters:
        # DDG supports multiple `site:` joined with OR
        sites_expr = " OR ".join(f"site:{s}" for s in site_filters[:8])
        final_q = f"{query} ({sites_expr})"
    url = "https://duckduckgo.com/html/"
    headers = {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
    }
    async with httpx.AsyncClient(timeout=20, follow_redirects=True) as http:
        try:
            resp = await http.post(url, data={"q": final_q}, headers=headers)
            html = resp.text
        except Exception as e:
            logger.warning("DDG search failed: %s", e)
            return []
    soup = BeautifulSoup(html, "lxml")
    results: list[dict[str, str]] = []
    for a in soup.select("a.result__a")[:max_results]:
        title = a.get_text(strip=True)
        href = a.get("href") or ""
        snippet_node = a.find_parent("div", class_="result__body")
        snippet = ""
        if snippet_node:
            snip = snippet_node.select_one(".result__snippet")
            if snip:
                snippet = snip.get_text(strip=True)
        if href:
            # Clean DDG redirect wrapper if present
            if "duckduckgo.com/l/?uddg=" in href:
                from urllib.parse import unquote, parse_qs, urlparse
                try:
                    parsed = urlparse(href)
                    qs = parse_qs(parsed.query)
                    if "uddg" in qs:
                        href = unquote(qs["uddg"][0])
                except Exception:
                    pass
            results.append({"title": title, "url": href, "snippet": snippet})
    return results


def _domain_of(url: str) -> str:
    try:
        from urllib.parse import urlparse
        host = urlparse(url).netloc.lower()
        if host.startswith("www."):
            host = host[4:]
        return host
    except Exception:
        return ""


async def _trusted_search(
    user_id: str, query: str, max_per_tier: int = 3
) -> tuple[list[dict[str, str]], dict[str, str]]:
    """Search restricted to user's trusted sources, returning results + a domain→tier map.
    Falls back to unrestricted search if no trusted sources or no hits."""
    sources = await db.trusted_sources.find(
        {"user_id": user_id, "enabled": True}, {"_id": 0}
    ).to_list(100)
    tier_order = ["oem", "manufacturer", "vendor", "community"]
    tier_map: dict[str, str] = {}
    for s in sources:
        d = (s.get("domain") or "").lower()
        if d.startswith("www."):
            d = d[4:]
        tier_map[d] = s.get("tier", "vendor")

    all_results: list[dict[str, str]] = []
    if sources:
        # Group domains by tier, query highest tiers first
        by_tier: dict[str, list[str]] = {t: [] for t in tier_order}
        for s in sources:
            t = s.get("tier", "vendor")
            d = (s.get("domain") or "").lower().replace("www.", "")
            if t in by_tier and d:
                by_tier[t].append(d)
        for tier in tier_order:
            if not by_tier[tier]:
                continue
            hits = await _ddg_search(query, max_results=max_per_tier, site_filters=by_tier[tier])
            for h in hits:
                h["tier"] = tier
                all_results.append(h)

    if not all_results:
        # Fallback: unrestricted, mark as community
        hits = await _ddg_search(query, max_results=5)
        for h in hits:
            d = _domain_of(h["url"])
            h["tier"] = tier_map.get(d, "community")
            all_results.append(h)
    return all_results, tier_map


TIER_TO_CONFIDENCE = {
    "oem": "OEM Verified",
    "manufacturer": "Manufacturer Verified",
    "vendor": "Manufacturer Verified",
    "community": "Community Verified",
}


async def _fetch_url(url: str, max_chars: int = 6000) -> str:
    headers = {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
    }
    try:
        async with httpx.AsyncClient(timeout=20, follow_redirects=True) as http:
            r = await http.get(url, headers=headers)
            html = r.text
    except Exception as e:
        return f"(fetch failed: {e})"
    soup = BeautifulSoup(html, "lxml")
    for tag in soup(["script", "style", "noscript", "header", "footer", "nav", "form"]):
        tag.decompose()
    text = re.sub(r"\s+", " ", soup.get_text(" ", strip=True))
    return text[:max_chars]


@app.post("/api/ai/research", response_model=ResearchResult)
async def ai_research(payload: ResearchRequest, user: dict = Depends(require_admin)):
    sources = await _ddg_search(payload.query, max_results=5)
    excerpts = []
    for s in sources[:3]:
        body = await _fetch_url(s["url"])
        excerpts.append({"url": s["url"], "title": s.get("title", ""), "excerpt": body})

    research_block = "\n\n".join(
        f"SOURCE: {e['title']} ({e['url']})\nCONTENT: {e['excerpt']}" for e in excerpts
    ) or "(no web results)"
    context_block = ""
    if payload.part_context:
        context_block = "\n\nPart context: " + json.dumps(payload.part_context)

    prompt = (
        f"Research request: {payload.query}{context_block}\n\n"
        f"Web excerpts:\n{research_block}\n\n"
        "Synthesize findings into STRICT JSON, no prose, schema:\n"
        '{ "summary": "<2-4 sentence summary>", '
        '"findings": [ { "field": "<spec>", "value": "<value with units>", '
        '"confidence": "OEM Verified|Manufacturer Verified|Dyno Verified|Community Verified|Estimated|Unverified", '
        '"source_url": "<best matching url or empty>" } ], '
        '"sources": [ { "title": "...", "url": "..." } ] }\n'
        "Only include findings supported by the excerpts. Mark anything not directly supported as Estimated/Unverified."
    )
    chat = _make_chat(f"research-{user['user_id']}-{uuid.uuid4()}", SYSTEM_BASE)
    try:
        raw = await chat.send_message(UserMessage(text=prompt))
    except Exception as exc:
        msg = str(exc)
        if "Budget has been exceeded" in msg or "budget_exceeded" in msg:
            raise HTTPException(
                status_code=402,
                detail="AI budget exhausted. Add credit or raise the spending limit in the Anthropic Console (console.anthropic.com).",
            )
        raise HTTPException(status_code=502, detail=f"AI provider error: {msg[:300]}")
    raw_text = raw if isinstance(raw, str) else str(raw)
    try:
        data = json.loads(_strip_json(raw_text))
        return ResearchResult(
            summary=data.get("summary", ""),
            findings=data.get("findings", []),
            sources=data.get("sources", [{"title": s["title"], "url": s["url"]} for s in sources]),
        )
    except Exception:
        return ResearchResult(
            summary=raw_text[:600],
            findings=[],
            sources=[{"title": s["title"], "url": s["url"]} for s in sources],
        )


# ---- Approval queue ----
@app.post("/api/approvals", response_model=ApprovalOut)
async def create_approval(payload: ApprovalCreate, user: dict = Depends(require_admin)):
    aid = str(uuid.uuid4())
    doc = {
        "id": aid,
        "user_id": user["user_id"],
        "status": "pending",
        "created_at": iso(now_utc()),
        **payload.model_dump(),
    }
    await db.approvals.insert_one(doc)
    return ApprovalOut(**{k: v for k, v in doc.items() if k != "user_id"})


@app.get("/api/approvals")
async def list_approvals(status: Optional[str] = None, user: dict = Depends(current_user)):
    q = {"user_id": user["user_id"]}
    if status:
        q["status"] = status
    docs = (
        await db.approvals.find(q, {"_id": 0, "user_id": 0})
        .sort("created_at", -1)
        .to_list(500)
    )
    return {"items": docs}


@app.post("/api/approvals/{approval_id}/approve")
async def approve_change(approval_id: str, user: dict = Depends(require_admin)):
    doc = await db.approvals.find_one({"id": approval_id, "user_id": user["user_id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Approval not found")
    if doc["status"] != "pending":
        raise HTTPException(status_code=400, detail=f"Already {doc['status']}")

    try:
        if doc["operation"] == "update":
            for col, val in (doc.get("cell_updates") or {}).items():
                await write_cell(
                    WriteCellIn(tab=doc["tab_name"], row_index=doc["row_index"], column=col, value=val),
                    user,
                )
                # Record cell metadata
                await record_cell_metadata(
                    user_id=user["user_id"],
                    tab=doc["tab_name"],
                    row_index=doc["row_index"],
                    column=col,
                    value=val,
                    confidence=doc.get("confidence", "Unverified"),
                    source_url=doc.get("source"),
                    set_by=doc.get("source") or "user-approval",
                )
        elif doc["operation"] == "append":
            await append_row(AppendRowIn(tab=doc["tab_name"], values=doc.get("new_row") or []), user)
            # Refresh cache to know new row index, then record metadata for each populated cell
            try:
                cache_after = await db.sheet_cache.find_one(
                    {"user_id": user["user_id"], "tab": doc["tab_name"]}, {"_id": 0}
                )
                if cache_after:
                    new_row_idx = len(cache_after.get("rows", []))
                    headers_after = cache_after.get("headers", [])
                    for j, v in enumerate(doc.get("new_row") or []):
                        if j < len(headers_after) and headers_after[j] and str(v).strip():
                            await record_cell_metadata(
                                user_id=user["user_id"],
                                tab=doc["tab_name"],
                                row_index=new_row_idx,
                                column=headers_after[j],
                                value=str(v),
                                confidence=doc.get("confidence", "Unverified"),
                                source_url=doc.get("source"),
                                set_by=doc.get("source") or "user-approval",
                            )
            except Exception as exc:
                logger.warning("Append metadata record failed: %s", exc)
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported operation {doc['operation']}")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Apply failed: {e}")

    await db.approvals.update_one(
        {"id": approval_id, "user_id": user["user_id"]},
        {"$set": {"status": "applied", "decided_at": iso(now_utc())}},
    )
    return {"ok": True}


@app.post("/api/approvals/{approval_id}/reject")
async def reject_change(approval_id: str, user: dict = Depends(require_admin)):
    res = await db.approvals.update_one(
        {"id": approval_id, "user_id": user["user_id"], "status": "pending"},
        {"$set": {"status": "rejected", "decided_at": iso(now_utc())}},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Approval not found or already decided")
    return {"ok": True}


# ---- Build Lab dropdown options ----
# Mapping build slots → sheet tab name (partial match) + fallback presets
BUILD_SLOT_TABS = {
    "block": ["block"],
    "crankshaft": ["crank"],
    "rod": ["rod"],
    "piston": ["piston"],
    "camshaft": ["cam"],
    "head": ["head"],
    "valves": ["valve"],
    "rockers": ["rocker"],
    "valve_springs": ["spring"],
    "pushrods": ["pushrod"],
    "ignition": ["ignition", "coil"],
    "flywheel": ["flywheel"],
    "clutch": ["clutch"],
    "torque_converter": ["torque", "converter"],
    "stage_kit": ["stage"],
}
BUILD_SLOT_PRESETS = {
    "carburetor": [
        "Stock OEM",
        "Mikuni VM22",
        "Tillotson 24mm",
        "PZ 22",
        "Walbro WYK",
        "Honda 19mm",
    ],
    "exhaust": [
        "Stock muffler",
        "Header (RLV B-91)",
        "Header (ARC stinger)",
        "Megaphone unmuffled",
        "Side-pipe",
        "Tuned pipe (2-stroke style)",
    ],
    "fuel": [
        "Pump gas 87",
        "Pump gas 91",
        "Race gas 100",
        "Race gas 110",
        "E85",
        "Methanol",
        "Nitromethane blend",
    ],
    "use_case": [
        "Mini bike street",
        "Mini bike trail",
        "Mini bike race",
        "Go-kart sprint",
        "Go-kart oval",
        "Drag racing",
        "Pulling tractor",
        "Lawnmower racing",
        "Generator / industrial",
    ],
    "side_cover": [
        "Stock stamped-steel side cover",
        "Billet aluminum side cover (natural)",
        "Billet aluminum side cover (anodized color)",
        "Clear/sight-window side cover",
        "Custom painted or powder-coated side cover",
    ],
    "valve_cover": [
        "Stock plastic valve cover",
        "Stock stamped-steel valve cover",
        "Billet aluminum valve cover (natural)",
        "Billet aluminum valve cover (anodized color)",
        "Chrome valve cover",
        "Custom painted or powder-coated valve cover",
    ],
    "intake_manifold": [
        "Stock cast intake manifold",
        "Billet aluminum intake manifold (natural)",
        "Billet aluminum intake manifold (anodized color)",
        "Velocity-stack / open-element intake",
        "Custom painted or powder-coated intake manifold",
    ],
    "exhaust_finish": [
        "Raw/natural steel",
        "Ceramic-coated (black)",
        "Ceramic-coated (color)",
        "Chrome",
        "Brushed or polished stainless",
        "High-temp painted (color)",
    ],
}


def _find_tab(tabs: list[dict], keywords: list[str]) -> Optional[str]:
    for t in tabs:
        name_lower = t["name"].lower()
        if any(k in name_lower for k in keywords):
            return t["name"]
    return None


@app.get("/api/parts/options")
async def parts_options(user: dict = Depends(current_user)):
    """Return dropdown options for each build-lab slot, sourced from the connected sheet."""
    owner_id = await data_owner_id(user)
    sheet = await db.user_sheets.find_one({"user_id": owner_id}, {"_id": 0})
    if not sheet:
        raise HTTPException(status_code=400, detail="No sheet connected")

    result: dict[str, dict[str, Any]] = {}

    # Load sheet-derived slots
    for slot, keywords in BUILD_SLOT_TABS.items():
        tab_name = _find_tab(sheet.get("tabs", []), keywords)
        if not tab_name:
            result[slot] = {"source": "preset", "tab": None, "options": []}
            continue
        cache = await db.sheet_cache.find_one(
            {"user_id": owner_id, "tab": tab_name}, {"_id": 0}
        )
        if not cache:
            try:
                # Viewers can't refresh from Google — only use cache
                if user.get("role") != "admin":
                    cache = {"headers": [], "rows": []}
                else:
                    creds = await get_user_creds(user)
                    rng = f"'{tab_name}'"
                    values_resp = await asyncio.to_thread(
                        lambda: _sheets_service(creds)
                        .spreadsheets()
                        .values()
                        .get(spreadsheetId=sheet["spreadsheet_id"], range=rng)
                        .execute()
                    )
                    values = values_resp.get("values", [])
                    headers = values[0] if values else []
                    rows = values[1:] if len(values) > 1 else []
                    cache = {"headers": headers, "rows": rows}
                    await db.sheet_cache.update_one(
                        {"user_id": owner_id, "tab": tab_name},
                        {"$set": {**cache, "cached_at": iso(now_utc())}},
                        upsert=True,
                    )
            except Exception:
                cache = {"headers": [], "rows": []}

        headers = cache.get("headers", [])
        rows = cache.get("rows", [])

        # Build display label: pick first non-empty cell of each row, prefer columns like name/part/model
        label_idx = 0
        for i, h in enumerate(headers):
            if h and re.search(r"name|part|model|description|brand|mfg|spec", h, re.I):
                label_idx = i
                break

        seen = set()
        options: list[dict[str, str]] = []
        for ri, row in enumerate(rows, start=1):
            if not row or all(not str(c).strip() for c in row):
                continue
            label = (row[label_idx] if label_idx < len(row) else "").strip()
            if not label:
                # Fallback: first non-empty cell
                label = next((str(c).strip() for c in row if str(c).strip()), "")
            if not label or label in seen:
                continue
            seen.add(label)
            # Build a small summary from the remaining cells
            extras = []
            for j, c in enumerate(row):
                if j == label_idx:
                    continue
                if j < len(headers) and headers[j] and str(c).strip():
                    extras.append(f"{headers[j]}: {c}")
                if len(extras) >= 4:
                    break
            options.append({"value": label, "row_index": ri, "details": " · ".join(extras)})
        result[slot] = {"source": "sheet", "tab": tab_name, "options": options}

    # Add preset slots
    for slot, opts in BUILD_SLOT_PRESETS.items():
        result[slot] = {
            "source": "preset",
            "tab": None,
            "options": [{"value": o, "row_index": 0, "details": ""} for o in opts],
        }

    return {"slots": result}


# ---- Autonomous Curator Agent ----
class AgentSettings(BaseModel):
    enabled: bool = False
    interval_minutes: int = 30
    max_approvals_per_run: int = 3
    target_tabs: list[str] = []  # empty = all tabs
    do_research: bool = True


class AgentStatus(BaseModel):
    enabled: bool
    interval_minutes: int
    next_run_at: Optional[str] = None
    last_run_at: Optional[str] = None
    last_run_status: Optional[str] = None
    last_run_summary: Optional[str] = None
    is_running: bool = False
    target_tabs: list[str] = []
    max_approvals_per_run: int = 3
    do_research: bool = True


CURATOR_INSTRUCTION = (
    "You are the autonomous Curator. Given a single tab of engine data and a list of cells that need "
    "the most attention (currently Unverified or Estimated), pick the TOP issue that most needs "
    "correction. Output STRICT JSON only:\n"
    '{ "row_index": <int 1-based>, "column": "<header>", '
    '"current_value": "<current>", "proposed_value": "<corrected>", '
    '"rationale": "<engineering reason, 1-2 sentences>", '
    '"confidence": "OEM Verified|Manufacturer Verified|Dyno Verified|Community Verified|Estimated|Unverified", '
    '"research_query": "<best web search query to verify this>" }\n'
    "If nothing actionable, return: { \"row_index\": 0 }. Prefer cells in the weakest_cells list."
)


async def _curator_pick_target(user_id: str, target_tabs: list[str]) -> Optional[dict]:
    sheet = await db.user_sheets.find_one({"user_id": user_id}, {"_id": 0})
    if not sheet:
        return None
    candidates = target_tabs or [t["name"] for t in sheet.get("tabs", [])]
    # Round-robin: pick the tab least recently audited
    docs = await db.curator_state.find(
        {"user_id": user_id, "tab_name": {"$in": candidates}}, {"_id": 0}
    ).to_list(100)
    seen_at = {d["tab_name"]: d.get("last_run_at", "0") for d in docs}
    candidates_sorted = sorted(candidates, key=lambda t: seen_at.get(t, "0"))
    if not candidates_sorted:
        return None
    return {"sheet": sheet, "tab_name": candidates_sorted[0]}


async def _curator_run_once(user_id: str) -> dict:
    started = now_utc()
    run = {
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "started_at": iso(started),
        "status": "running",
        "actions": [],
    }
    await db.curator_runs.insert_one(run)

    settings_doc = await db.curator_settings.find_one({"user_id": user_id}, {"_id": 0}) or {}
    settings = AgentSettings(**{k: v for k, v in settings_doc.items() if k in AgentSettings.model_fields})

    summary = ""
    try:
        target = await _curator_pick_target(user_id, settings.target_tabs)
        if not target:
            summary = "No sheet connected or no tabs available."
            run["status"] = "no_target"
        else:
            user = await db.users.find_one({"user_id": user_id})
            tab_name = target["tab_name"]
            # Refresh cache
            try:
                creds = await get_user_creds(user)
                rng = f"'{tab_name}'"
                values_resp = await asyncio.to_thread(
                    lambda: _sheets_service(creds)
                    .spreadsheets()
                    .values()
                    .get(spreadsheetId=target["sheet"]["spreadsheet_id"], range=rng)
                    .execute()
                )
                values = values_resp.get("values", [])
                headers = values[0] if values else []
                rows = values[1:] if len(values) > 1 else []
                await db.sheet_cache.update_one(
                    {"user_id": user_id, "tab": tab_name},
                    {"$set": {"headers": headers, "rows": rows, "cached_at": iso(now_utc())}},
                    upsert=True,
                )
            except Exception as exc:
                logger.warning("Curator refresh failed for %s: %s", tab_name, exc)
                cache = await db.sheet_cache.find_one({"user_id": user_id, "tab": tab_name}, {"_id": 0})
                headers = (cache or {}).get("headers", [])
                rows = (cache or {}).get("rows", [])

            if not headers or not rows:
                summary = f"Tab '{tab_name}' is empty."
                run["status"] = "empty_tab"
            else:
                count = 0
                # Fetch weak-cell hints from cell metadata
                weak_cells: list[str] = []
                try:
                    weak_docs = (
                        await db.cell_metadata.find(
                            {
                                "user_id": user_id,
                                "tab": tab_name,
                                "confidence": {"$in": ["Unverified", "Estimated"]},
                            },
                            {"_id": 0, "row_index": 1, "column": 1, "confidence": 1},
                        ).to_list(40)
                    )
                    weak_cells = [
                        f"(row {w['row_index']}, col '{w['column']}', tier {w['confidence']})"
                        for w in weak_docs
                    ]
                except Exception:
                    weak_cells = []
                weak_hint = "Weakest tracked cells: " + "; ".join(weak_cells[:20]) if weak_cells else "No tracked weak cells yet."

                for _ in range(settings.max_approvals_per_run):
                    table = _condense(headers, rows, max_rows=60)
                    prompt = (
                        f"{CURATOR_INSTRUCTION}\n\nTab: {tab_name}\nHeaders: {headers}\n\n"
                        f"{weak_hint}\n\nData:\n{table}"
                    )
                    chat = _make_chat(f"curator-{user_id}-{uuid.uuid4()}", SYSTEM_BASE)
                    raw = await chat.send_message(UserMessage(text=prompt))
                    raw_text = raw if isinstance(raw, str) else str(raw)
                    try:
                        pick = json.loads(_strip_json(raw_text))
                    except Exception:
                        run["actions"].append({"step": "parse_failed", "raw": raw_text[:300]})
                        break

                    if not pick.get("row_index") or pick.get("row_index") == 0:
                        run["actions"].append({"step": "nothing_actionable"})
                        break

                    # Validate proposal
                    col = pick.get("column")
                    if col not in headers:
                        run["actions"].append({"step": "invalid_column", "column": col})
                        break

                    proposed = pick.get("proposed_value", "")
                    research_findings = []
                    research_sources: list[dict[str, str]] = []
                    matched_tier: Optional[str] = None
                    if settings.do_research and pick.get("research_query"):
                        try:
                            sources, tier_map = await _trusted_search(
                                user_id, pick["research_query"], max_per_tier=3
                            )
                            for s in sources[:3]:
                                body = await _fetch_url(s["url"])
                                research_findings.append(
                                    {
                                        "url": s["url"],
                                        "title": s.get("title", ""),
                                        "excerpt": body[:1500],
                                        "tier": s.get("tier", "community"),
                                    }
                                )
                            research_sources = [
                                {"title": s["title"], "url": s["url"], "tier": s.get("tier", "community")}
                                for s in sources
                            ]
                            if research_sources:
                                # Highest tier among returned hits wins for confidence stamp
                                tiers_priority = ["oem", "manufacturer", "vendor", "community"]
                                for t in tiers_priority:
                                    if any(rs.get("tier") == t for rs in research_sources):
                                        matched_tier = t
                                        break

                            # Synthesize: ask Claude to confirm/refine proposed value using web evidence
                            if research_findings:
                                synth_prompt = (
                                    f"Validate this proposed correction against the web evidence from "
                                    f"the user's trusted sources.\n\n"
                                    f"Tab: {tab_name}\nColumn: {col}\nCurrent value: {pick.get('current_value')}\n"
                                    f"Proposed: {proposed}\n\nEvidence (tier in brackets):\n"
                                    + "\n\n".join(
                                        f"[{r['tier'].upper()}] {r['title']} ({r['url']})\n{r['excerpt']}"
                                        for r in research_findings
                                    )
                                    + "\n\nReturn STRICT JSON only: "
                                    '{ "final_value": "<value>", "confidence": "...", '
                                    '"rationale": "<short>", "supported_by": "<best source url>" }'
                                )
                                chat2 = _make_chat(f"curator-synth-{uuid.uuid4()}", SYSTEM_BASE)
                                raw2 = await chat2.send_message(UserMessage(text=synth_prompt))
                                raw2t = raw2 if isinstance(raw2, str) else str(raw2)
                                try:
                                    refined = json.loads(_strip_json(raw2t))
                                    if refined.get("final_value"):
                                        proposed = refined["final_value"]
                                    pick["confidence"] = refined.get(
                                        "confidence",
                                        TIER_TO_CONFIDENCE.get(matched_tier or "", pick.get("confidence", "Estimated")),
                                    )
                                    pick["rationale"] = (
                                        (pick.get("rationale", "") + " · " + refined.get("rationale", ""))
                                        .strip(" ·")
                                    )
                                    if refined.get("supported_by"):
                                        pick["source"] = refined["supported_by"]
                                except Exception:
                                    if matched_tier:
                                        pick["confidence"] = TIER_TO_CONFIDENCE[matched_tier]
                        except Exception as exc:
                            logger.warning("Research step failed: %s", exc)

                    # Skip if proposed equals current (no-op)
                    row_idx = int(pick["row_index"])
                    if 1 <= row_idx <= len(rows):
                        try:
                            current_actual = rows[row_idx - 1][headers.index(col)]
                        except Exception:
                            current_actual = ""
                        if (current_actual or "").strip() == (proposed or "").strip():
                            run["actions"].append({"step": "no_change_needed", "row": row_idx, "column": col})
                            continue
                    else:
                        run["actions"].append({"step": "row_out_of_range", "row": row_idx})
                        continue

                    # Create approval
                    aid = str(uuid.uuid4())
                    approval = {
                        "id": aid,
                        "user_id": user_id,
                        "status": "pending",
                        "created_at": iso(now_utc()),
                        "tab_name": tab_name,
                        "row_index": row_idx,
                        "operation": "update",
                        "cell_updates": {col: str(proposed)},
                        "new_row": None,
                        "rationale": pick.get("rationale", ""),
                        "source": pick.get("source") or (research_sources[0]["url"] if research_sources else "ai-curator"),
                        "confidence": pick.get("confidence", "Estimated"),
                    }
                    await db.approvals.insert_one(approval)
                    run["actions"].append(
                        {
                            "step": "approval_created",
                            "approval_id": aid,
                            "tab": tab_name,
                            "row": row_idx,
                            "column": col,
                            "old": pick.get("current_value"),
                            "new": proposed,
                            "research_sources": [s["url"] for s in research_sources[:2]],
                        }
                    )
                    count += 1

                summary = f"Curated {tab_name}: created {count} approval(s)."
                run["status"] = "completed"

            await db.curator_state.update_one(
                {"user_id": user_id, "tab_name": tab_name},
                {"$set": {"last_run_at": iso(now_utc())}},
                upsert=True,
            )

    except Exception as e:
        logger.exception("Curator run failed")
        summary = f"Run failed: {e}"
        run["status"] = "failed"

    run["finished_at"] = iso(now_utc())
    run["summary"] = summary
    await db.curator_runs.update_one({"id": run["id"]}, {"$set": run})
    await db.curator_settings.update_one(
        {"user_id": user_id},
        {
            "$set": {
                "last_run_at": run["finished_at"],
                "last_run_status": run["status"],
                "last_run_summary": summary,
            }
        },
        upsert=True,
    )
    return {"run_id": run["id"], "summary": summary, "status": run["status"], "actions": run["actions"]}


# ---- Scheduler ----
from apscheduler.schedulers.asyncio import AsyncIOScheduler  # noqa: E402

scheduler = AsyncIOScheduler()


async def _scheduled_curator_tick():
    enabled_settings = await db.curator_settings.find({"enabled": True}, {"_id": 0}).to_list(50)
    for s in enabled_settings:
        try:
            last = parse_iso(s["last_run_at"]) if s.get("last_run_at") else None
            interval = timedelta(minutes=int(s.get("interval_minutes", 30)))
            if last and now_utc() - last < interval:
                continue
            await _curator_run_once(s["user_id"])
        except Exception as e:
            logger.exception("Scheduled curator tick failed for user %s: %s", s.get("user_id"), e)


@app.on_event("startup")
async def _start_scheduler():
    if not scheduler.running:
        scheduler.add_job(_scheduled_curator_tick, "interval", minutes=1, id="curator_tick", replace_existing=True)
        scheduler.start()
        logger.info("Curator scheduler started")


@app.on_event("startup")
async def _warn_if_no_admin_possible():
    if not (ADMIN_EMAIL and GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET):
        logger.warning("Nobody can be admin: set ADMIN_EMAIL, GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET")


@app.get("/api/agent/status", response_model=AgentStatus)
async def agent_status(user: dict = Depends(current_user)):
    s = await db.curator_settings.find_one({"user_id": user["user_id"]}, {"_id": 0}) or {}
    next_run = None
    if s.get("enabled") and s.get("last_run_at"):
        try:
            next_run = iso(parse_iso(s["last_run_at"]) + timedelta(minutes=int(s.get("interval_minutes", 30))))
        except Exception:
            next_run = None
    elif s.get("enabled"):
        next_run = iso(now_utc())
    return AgentStatus(
        enabled=bool(s.get("enabled", False)),
        interval_minutes=int(s.get("interval_minutes", 30)),
        next_run_at=next_run,
        last_run_at=s.get("last_run_at"),
        last_run_status=s.get("last_run_status"),
        last_run_summary=s.get("last_run_summary"),
        is_running=False,
        target_tabs=list(s.get("target_tabs", [])),
        max_approvals_per_run=int(s.get("max_approvals_per_run", 3)),
        do_research=bool(s.get("do_research", True)),
    )


@app.post("/api/agent/settings", response_model=AgentStatus)
async def update_agent_settings(settings: AgentSettings, user: dict = Depends(require_admin)):
    await db.curator_settings.update_one(
        {"user_id": user["user_id"]},
        {"$set": settings.model_dump()},
        upsert=True,
    )
    return await agent_status(user)  # type: ignore


@app.post("/api/agent/run_once")
async def agent_run_once(user: dict = Depends(require_admin)):
    return await _curator_run_once(user["user_id"])


@app.get("/api/agent/runs")
async def agent_runs(user: dict = Depends(current_user), limit: int = 20):
    runs = (
        await db.curator_runs.find(
            {"user_id": user["user_id"]},
            {"_id": 0, "user_id": 0},
        )
        .sort("started_at", -1)
        .to_list(limit)
    )
    return {"items": runs}


# ---- Trusted Sources ----
class TrustedSourceIn(BaseModel):
    domain: str  # e.g. "arcracing.com"
    name: Optional[str] = None
    tier: str = "vendor"  # oem | manufacturer | vendor | community
    scope_tags: list[str] = []  # e.g. ["rods","cams"]
    notes: Optional[str] = None
    enabled: bool = True


class TrustedSourceOut(TrustedSourceIn):
    id: str
    created_at: str


DEFAULT_TRUSTED_SOURCES: list[dict[str, Any]] = [
    # OEM
    {"domain": "engines.honda.com", "name": "Honda Engines (OEM)", "tier": "oem", "scope_tags": ["block", "crank", "head", "carb"]},
    {"domain": "honda.com", "name": "Honda", "tier": "oem", "scope_tags": ["block"]},
    {"domain": "harborfreight.com", "name": "Harbor Freight Predator (OEM clone)", "tier": "oem", "scope_tags": ["block"]},
    # Manufacturer / Builder
    {"domain": "arcracing.com", "name": "ARC Racing & Motorsports", "tier": "manufacturer", "scope_tags": ["rods", "flywheels", "cams", "valves"]},
    {"domain": "wiseco.com", "name": "Wiseco Pistons", "tier": "manufacturer", "scope_tags": ["pistons"]},
    {"domain": "ngk.com", "name": "NGK Spark Plugs", "tier": "manufacturer", "scope_tags": ["ignition"]},
    {"domain": "mikuni.com", "name": "Mikuni Carburetors", "tier": "manufacturer", "scope_tags": ["carb"]},
    {"domain": "tillotson.ie", "name": "Tillotson", "tier": "manufacturer", "scope_tags": ["carb", "block"]},
    {"domain": "walbro.com", "name": "Walbro", "tier": "manufacturer", "scope_tags": ["carb"]},
    {"domain": "compcams.com", "name": "Comp Cams", "tier": "manufacturer", "scope_tags": ["cams"]},
    # Vendor / Specialist
    {"domain": "affordablegokarts.com", "name": "Affordable Go Karts", "tier": "vendor", "scope_tags": ["all"]},
    {"domain": "gopowersports.com", "name": "GoPowerSports", "tier": "vendor", "scope_tags": ["all"]},
    {"domain": "bmiracing.com", "name": "BMI Karts", "tier": "vendor", "scope_tags": ["all"]},
    {"domain": "nrracing.com", "name": "NR Racing", "tier": "vendor", "scope_tags": ["all"]},
    {"domain": "powersportsplus.com", "name": "PowerSportsPlus", "tier": "vendor", "scope_tags": ["all"]},
    {"domain": "ggptllc.com", "name": "GoPowerSports parts", "tier": "vendor", "scope_tags": ["all"]},
    {"domain": "bsppower.com", "name": "BSP Performance", "tier": "vendor", "scope_tags": ["all"]},
    {"domain": "mod2fast.com", "name": "Mod2Fast", "tier": "vendor", "scope_tags": ["all"]},
    {"domain": "pricelessracing.com", "name": "Priceless Racing", "tier": "vendor", "scope_tags": ["all"]},
    {"domain": "yellowcrankshaft.com", "name": "Yellow Crankshaft", "tier": "vendor", "scope_tags": ["crank"]},
    {"domain": "djsmallengines.com", "name": "DJ Small Engines", "tier": "vendor", "scope_tags": ["all"]},
    {"domain": "oldminibikes.com", "name": "OldMiniBikes", "tier": "vendor", "scope_tags": ["all"]},
    # Community / Forum
    {"domain": "4cycle.com", "name": "4Cycle.com community", "tier": "community", "scope_tags": ["all"]},
    {"domain": "diygokarts.com", "name": "DIY Go Karts", "tier": "community", "scope_tags": ["all"]},
]


@app.get("/api/sources")
async def list_sources(user: dict = Depends(current_user)):
    docs = (
        await db.trusted_sources.find({"user_id": user["user_id"]}, {"_id": 0, "user_id": 0})
        .sort([("tier", 1), ("domain", 1)])
        .to_list(500)
    )
    return {"items": docs}


@app.post("/api/sources", response_model=TrustedSourceOut)
async def add_source(payload: TrustedSourceIn, user: dict = Depends(require_admin)):
    domain = (payload.domain or "").strip().lower().replace("https://", "").replace("http://", "").strip("/")
    if not domain:
        raise HTTPException(status_code=400, detail="Domain required")
    if payload.tier not in ("oem", "manufacturer", "vendor", "community"):
        raise HTTPException(status_code=400, detail="Invalid tier")
    existing = await db.trusted_sources.find_one({"user_id": user["user_id"], "domain": domain})
    if existing:
        raise HTTPException(status_code=400, detail=f"Domain {domain} already exists")
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": user["user_id"],
        "domain": domain,
        "name": payload.name or domain,
        "tier": payload.tier,
        "scope_tags": payload.scope_tags,
        "notes": payload.notes,
        "enabled": payload.enabled,
        "created_at": iso(now_utc()),
    }
    await db.trusted_sources.insert_one(doc)
    return TrustedSourceOut(**{k: v for k, v in doc.items() if k != "user_id"})


class TrustedSourceUpdate(BaseModel):
    name: Optional[str] = None
    tier: Optional[str] = None
    scope_tags: Optional[list[str]] = None
    notes: Optional[str] = None
    enabled: Optional[bool] = None


@app.patch("/api/sources/{source_id}")
async def update_source(source_id: str, payload: TrustedSourceUpdate, user: dict = Depends(require_admin)):
    update = {k: v for k, v in payload.model_dump(exclude_none=True).items()}
    if "tier" in update and update["tier"] not in ("oem", "manufacturer", "vendor", "community"):
        raise HTTPException(status_code=400, detail="Invalid tier")
    if not update:
        return {"ok": True}
    res = await db.trusted_sources.update_one(
        {"id": source_id, "user_id": user["user_id"]},
        {"$set": update},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Source not found")
    return {"ok": True}


@app.delete("/api/sources/{source_id}")
async def delete_source(source_id: str, user: dict = Depends(require_admin)):
    res = await db.trusted_sources.delete_one({"id": source_id, "user_id": user["user_id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Source not found")
    return {"ok": True}


@app.post("/api/sources/seed_defaults")
async def seed_default_sources(user: dict = Depends(require_admin)):
    """Insert any built-in trusted sources the user doesn't already have."""
    inserted = 0
    for s in DEFAULT_TRUSTED_SOURCES:
        domain = s["domain"].lower()
        existing = await db.trusted_sources.find_one(
            {"user_id": user["user_id"], "domain": domain}
        )
        if existing:
            continue
        doc = {
            "id": str(uuid.uuid4()),
            "user_id": user["user_id"],
            "domain": domain,
            "name": s.get("name", domain),
            "tier": s.get("tier", "vendor"),
            "scope_tags": s.get("scope_tags", []),
            "notes": s.get("notes"),
            "enabled": True,
            "created_at": iso(now_utc()),
        }
        await db.trusted_sources.insert_one(doc)
        inserted += 1
    return {"inserted": inserted}


class ResearchPartRequest(BaseModel):
    tab_name: str
    row_index: int  # 1-based
    extra_query: Optional[str] = None
    specific_urls: list[str] = []  # user-provided URLs to scrape directly


@app.post("/api/agent/research_row")
async def research_specific_row(payload: ResearchPartRequest, user: dict = Depends(require_admin)):
    """Deep-research a specific row using trusted sources and any user-supplied URLs.
    Stages 0-N approvals based on findings."""
    user_id = user["user_id"]
    cache = await db.sheet_cache.find_one({"user_id": user_id, "tab": payload.tab_name}, {"_id": 0})
    if not cache:
        raise HTTPException(status_code=400, detail="Load the tab first via /api/sheets/data")
    headers = cache["headers"]
    rows = cache["rows"]
    if not (1 <= payload.row_index <= len(rows)):
        raise HTTPException(status_code=400, detail="row_index out of range")
    row = rows[payload.row_index - 1]
    # Build natural-language part identity from row
    pairs = []
    for h, v in zip(headers, row):
        if h and str(v).strip():
            pairs.append(f"{h}: {v}")
    part_identity = " · ".join(pairs[:8])
    query = payload.extra_query or part_identity

    # Gather research
    findings: list[dict[str, Any]] = []
    sources_used: list[dict[str, str]] = []
    matched_tier: Optional[str] = None

    # 1) User-supplied URLs first (highest priority)
    for u in payload.specific_urls[:5]:
        body = await _fetch_url(u, max_chars=8000)
        findings.append({"url": u, "title": "(user-supplied)", "excerpt": body[:2000], "tier": "manufacturer"})
        sources_used.append({"title": "(user-supplied)", "url": u, "tier": "manufacturer"})
        if not matched_tier:
            matched_tier = "manufacturer"

    # 2) Trusted-domain DDG
    trusted, _tier_map = await _trusted_search(user_id, query, max_per_tier=2)
    for s in trusted[:4]:
        body = await _fetch_url(s["url"], max_chars=4000)
        findings.append({"url": s["url"], "title": s.get("title", ""), "excerpt": body[:1500], "tier": s.get("tier", "community")})
        sources_used.append({"title": s.get("title", ""), "url": s["url"], "tier": s.get("tier", "community")})

    if findings:
        for t in ["oem", "manufacturer", "vendor", "community"]:
            if any(f["tier"] == t for f in findings):
                matched_tier = matched_tier or t
                break

    evidence_block = "\n\n".join(
        f"[{f['tier'].upper()}] {f['title']} ({f['url']})\n{f['excerpt']}" for f in findings
    ) or "(no evidence)"

    prompt = (
        f"You are validating and completing this single row of an engine parts database.\n\n"
        f"Tab: {payload.tab_name}\nHeaders: {headers}\nCurrent row (1-based index {payload.row_index}):\n"
        f"{dict(zip(headers, row))}\n\nResearch evidence:\n{evidence_block}\n\n"
        "Identify EVERY field that should be added or corrected based on the evidence. Return STRICT JSON only:\n"
        '{ "updates": [ { "column": "<header>", "new_value": "<value>", "rationale": "<why>", '
        '"confidence": "OEM Verified|Manufacturer Verified|Dyno Verified|Community Verified|Estimated|Unverified", '
        '"source_url": "<url>" } ] }\n'
        "Only return updates that are supported by the evidence. Skip fields already correct."
    )
    chat = _make_chat(f"deep-research-{user_id}-{uuid.uuid4()}", SYSTEM_BASE)
    try:
        raw = await chat.send_message(UserMessage(text=prompt))
    except Exception as exc:
        msg = str(exc)
        if "Budget has been exceeded" in msg or "budget_exceeded" in msg:
            raise HTTPException(status_code=402, detail="LLM budget exhausted. Top up Universal Key.")
        raise HTTPException(status_code=502, detail=f"AI error: {msg[:300]}")
    raw_text = raw if isinstance(raw, str) else str(raw)

    try:
        data = json.loads(_strip_json(raw_text))
    except Exception:
        data = {"updates": []}
    staged = []
    for upd in data.get("updates", []):
        col = upd.get("column")
        if col not in headers:
            continue
        new_val = str(upd.get("new_value", "")).strip()
        if not new_val:
            continue
        try:
            cur = row[headers.index(col)]
        except Exception:
            cur = ""
        if (cur or "").strip() == new_val:
            continue
        aid = str(uuid.uuid4())
        approval = {
            "id": aid,
            "user_id": user_id,
            "status": "pending",
            "created_at": iso(now_utc()),
            "tab_name": payload.tab_name,
            "row_index": payload.row_index,
            "operation": "update",
            "cell_updates": {col: new_val},
            "new_row": None,
            "rationale": upd.get("rationale", ""),
            "source": upd.get("source_url") or (sources_used[0]["url"] if sources_used else "ai-deep-research"),
            "confidence": upd.get("confidence")
            or TIER_TO_CONFIDENCE.get(matched_tier or "community", "Estimated"),
        }
        await db.approvals.insert_one(approval)
        staged.append({"approval_id": aid, "column": col, "old": cur, "new": new_val})

    return {
        "staged": staged,
        "sources_used": sources_used,
        "summary": f"Researched row {payload.row_index} of {payload.tab_name} — staged {len(staged)} update(s).",
    }


# ---- Schema mutations: add column / add tab ----
class AddColumnIn(BaseModel):
    tab: str
    header: str
    after_column: Optional[str] = None  # if None, append at end


@app.post("/api/sheets/add_column")
async def add_column(payload: AddColumnIn, user: dict = Depends(require_admin)):
    sheet = await db.user_sheets.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not sheet:
        raise HTTPException(status_code=400, detail="No sheet connected")
    creds = await get_user_creds(user)
    svc = _sheets_service(creds)

    # Fetch current sheet metadata to find sheetId + current col count
    meta = await asyncio.to_thread(
        lambda: svc.spreadsheets().get(spreadsheetId=sheet["spreadsheet_id"], includeGridData=False).execute()
    )
    target = next((s for s in meta.get("sheets", []) if s["properties"]["title"] == payload.tab), None)
    if not target:
        raise HTTPException(status_code=400, detail=f"Tab '{payload.tab}' not found")
    sheet_id = target["properties"]["sheetId"]
    col_count = target["properties"].get("gridProperties", {}).get("columnCount", 26)

    # Get existing headers
    rng = f"'{payload.tab}'!1:1"
    values_resp = await asyncio.to_thread(
        lambda: svc.spreadsheets().values().get(spreadsheetId=sheet["spreadsheet_id"], range=rng).execute()
    )
    headers = (values_resp.get("values") or [[]])[0]
    if payload.header in headers:
        raise HTTPException(status_code=400, detail=f"Column '{payload.header}' already exists")

    insert_idx = len(headers)
    if payload.after_column:
        try:
            insert_idx = headers.index(payload.after_column) + 1
        except ValueError:
            insert_idx = len(headers)

    # If we need to insert (not just append), use batchUpdate insertDimension
    requests = []
    if insert_idx < len(headers):
        # Make sure there's room — if at exactly col_count, append a column first
        if len(headers) + 1 > col_count:
            requests.append(
                {
                    "appendDimension": {
                        "sheetId": sheet_id,
                        "dimension": "COLUMNS",
                        "length": 1,
                    }
                }
            )
        requests.append(
            {
                "insertDimension": {
                    "range": {
                        "sheetId": sheet_id,
                        "dimension": "COLUMNS",
                        "startIndex": insert_idx,
                        "endIndex": insert_idx + 1,
                    },
                    "inheritFromBefore": True,
                }
            }
        )
        if requests:
            await asyncio.to_thread(
                lambda: svc.spreadsheets()
                .batchUpdate(spreadsheetId=sheet["spreadsheet_id"], body={"requests": requests})
                .execute()
            )

    # Write the header value
    col_letter = _col_letter(insert_idx)
    write_rng = f"'{payload.tab}'!{col_letter}1"
    await asyncio.to_thread(
        lambda: svc.spreadsheets()
        .values()
        .update(
            spreadsheetId=sheet["spreadsheet_id"],
            range=write_rng,
            valueInputOption="USER_ENTERED",
            body={"values": [[payload.header]]},
        )
        .execute()
    )

    # Invalidate cache
    await db.sheet_cache.delete_one({"user_id": user["user_id"], "tab": payload.tab})

    return {"ok": True, "tab": payload.tab, "column": payload.header, "index": insert_idx}


class AddTabIn(BaseModel):
    name: str
    headers: list[str] = []


@app.post("/api/sheets/add_tab")
async def add_tab(payload: AddTabIn, user: dict = Depends(require_admin)):
    sheet = await db.user_sheets.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not sheet:
        raise HTTPException(status_code=400, detail="No sheet connected")
    creds = await get_user_creds(user)
    svc = _sheets_service(creds)

    body = {"requests": [{"addSheet": {"properties": {"title": payload.name}}}]}
    try:
        resp = await asyncio.to_thread(
            lambda: svc.spreadsheets().batchUpdate(spreadsheetId=sheet["spreadsheet_id"], body=body).execute()
        )
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Add tab failed: {e}")

    if payload.headers:
        write_rng = f"'{payload.name}'!A1"
        await asyncio.to_thread(
            lambda: svc.spreadsheets()
            .values()
            .update(
                spreadsheetId=sheet["spreadsheet_id"],
                range=write_rng,
                valueInputOption="USER_ENTERED",
                body={"values": [payload.headers]},
            )
            .execute()
        )

    # Update cached tabs list
    new_sheet_id = resp.get("replies", [{}])[0].get("addSheet", {}).get("properties", {}).get("sheetId")
    new_tab_entry = {
        "name": payload.name,
        "sheet_id": new_sheet_id,
        "rows": 1000,
        "cols": max(26, len(payload.headers)),
    }
    await db.user_sheets.update_one(
        {"user_id": user["user_id"]},
        {"$push": {"tabs": new_tab_entry}},
    )

    return {"ok": True, "name": payload.name, "sheet_id": new_sheet_id, "headers": payload.headers}


# ---- Image scraping from product pages ----
async def _find_product_image(url: str) -> Optional[str]:
    """Fetch a URL and return the best candidate product image URL."""
    headers = {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
    }
    try:
        async with httpx.AsyncClient(timeout=20, follow_redirects=True) as http:
            r = await http.get(url, headers=headers)
            html = r.text
            final_url = str(r.url)
    except Exception:
        return None
    soup = BeautifulSoup(html, "lxml")

    candidates: list[tuple[int, str]] = []  # (score, url)

    # 1) OG image — usually the canonical product image
    og = soup.find("meta", attrs={"property": "og:image"}) or soup.find(
        "meta", attrs={"name": "og:image"}
    )
    if og and og.get("content"):
        candidates.append((100, og["content"]))

    # 2) Twitter card image
    tw = soup.find("meta", attrs={"name": "twitter:image"}) or soup.find(
        "meta", attrs={"property": "twitter:image"}
    )
    if tw and tw.get("content"):
        candidates.append((90, tw["content"]))

    # 3) JSON-LD product image
    for ld in soup.find_all("script", attrs={"type": "application/ld+json"}):
        try:
            data = json.loads(ld.string or "{}")
        except Exception:
            continue
        items = data if isinstance(data, list) else [data]
        for it in items:
            if not isinstance(it, dict):
                continue
            img = it.get("image")
            if isinstance(img, list) and img:
                candidates.append((80, img[0] if isinstance(img[0], str) else img[0].get("url", "")))
            elif isinstance(img, str):
                candidates.append((80, img))
            elif isinstance(img, dict) and img.get("url"):
                candidates.append((80, img["url"]))

    # 4) <img> tags — score by alt text & size hints
    skip_patterns = re.compile(r"(logo|icon|sprite|banner|placeholder|loading|spinner|nav-|menu-)", re.I)
    for img in soup.find_all("img"):
        src = img.get("data-src") or img.get("src") or img.get("data-original") or ""
        if not src or src.startswith("data:"):
            continue
        if skip_patterns.search(src):
            continue
        score = 30
        alt = (img.get("alt") or "").lower()
        if "product" in alt or "part" in alt:
            score += 20
        # Size hints
        try:
            w = int(img.get("width", 0))
            h = int(img.get("height", 0))
            if w >= 300 or h >= 300:
                score += 15
        except Exception:
            pass
        if any(k in src for k in ["product", "images/", "/img/", "cdn", "thumb_large", "large_"]):
            score += 10
        candidates.append((score, src))

    if not candidates:
        return None

    # Resolve relative URLs
    from urllib.parse import urljoin

    candidates.sort(key=lambda x: -x[0])
    for _, raw in candidates:
        if not raw:
            continue
        absolute = urljoin(final_url, raw)
        if absolute.startswith("http"):
            return absolute
    return None


IMAGE_COLUMN_RE = re.compile(r"(image|photo|picture|img|pic)\b", re.I)


def _is_image_column(name: str) -> bool:
    return bool(name and IMAGE_COLUMN_RE.search(name))


class FindImagesIn(BaseModel):
    tab: str
    image_column: Optional[str] = None  # if None, auto-detect or create
    max_rows: int = 20
    only_empty: bool = True


@app.post("/api/agent/find_images")
async def agent_find_images(payload: FindImagesIn, user: dict = Depends(require_admin)):
    """For each row in the tab, find a product image from trusted sources and stage update."""
    user_id = user["user_id"]
    sheet = await db.user_sheets.find_one({"user_id": user_id}, {"_id": 0})
    if not sheet:
        raise HTTPException(status_code=400, detail="No sheet connected")

    # Load tab data
    cache = await db.sheet_cache.find_one({"user_id": user_id, "tab": payload.tab}, {"_id": 0})
    if not cache:
        try:
            creds = await get_user_creds(user)
            rng = f"'{payload.tab}'"
            values_resp = await asyncio.to_thread(
                lambda: _sheets_service(creds)
                .spreadsheets()
                .values()
                .get(spreadsheetId=sheet["spreadsheet_id"], range=rng)
                .execute()
            )
            values = values_resp.get("values", [])
            headers = values[0] if values else []
            rows = values[1:] if len(values) > 1 else []
            await db.sheet_cache.update_one(
                {"user_id": user_id, "tab": payload.tab},
                {"$set": {"headers": headers, "rows": rows, "cached_at": iso(now_utc())}},
                upsert=True,
            )
            cache = {"headers": headers, "rows": rows}
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Failed to load tab: {e}")

    headers = cache.get("headers", [])
    rows = cache.get("rows", [])

    # Determine image column
    img_col = payload.image_column
    if not img_col:
        img_col = next((h for h in headers if _is_image_column(h)), None)
    if not img_col:
        # Auto-add an "Image URL" column
        try:
            await add_column(AddColumnIn(tab=payload.tab, header="Image URL"), user)
            img_col = "Image URL"
            # Refresh cache
            await db.sheet_cache.delete_one({"user_id": user_id, "tab": payload.tab})
            creds = await get_user_creds(user)
            rng = f"'{payload.tab}'"
            values_resp = await asyncio.to_thread(
                lambda: _sheets_service(creds)
                .spreadsheets()
                .values()
                .get(spreadsheetId=sheet["spreadsheet_id"], range=rng)
                .execute()
            )
            values = values_resp.get("values", [])
            headers = values[0] if values else []
            rows = values[1:] if len(values) > 1 else []
            await db.sheet_cache.update_one(
                {"user_id": user_id, "tab": payload.tab},
                {"$set": {"headers": headers, "rows": rows, "cached_at": iso(now_utc())}},
                upsert=True,
            )
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"Auto-create image column failed: {e}")

    try:
        img_col_idx = headers.index(img_col)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Image column '{img_col}' not in headers")

    staged = []
    visited = 0
    for i, row in enumerate(rows, start=1):
        if visited >= payload.max_rows:
            break
        if not row or all(not str(c).strip() for c in row):
            continue
        existing = row[img_col_idx] if img_col_idx < len(row) else ""
        if payload.only_empty and existing and existing.strip():
            continue

        # Build natural part identity
        pairs = []
        for h, v in zip(headers, row):
            if h and str(v).strip() and h != img_col and not _is_image_column(h):
                pairs.append(f"{h}: {v}")
        identity = " · ".join(pairs[:6])
        if not identity:
            continue
        visited += 1

        try:
            search_q = f"{identity} product image"
            hits, _tier = await _trusted_search(user_id, search_q, max_per_tier=2)
            chosen_url: Optional[str] = None
            chosen_page: Optional[str] = None
            chosen_tier: str = "community"
            for h in hits[:5]:
                img_url = await _find_product_image(h["url"])
                if img_url:
                    chosen_url = img_url
                    chosen_page = h["url"]
                    chosen_tier = h.get("tier", "community")
                    break

            if not chosen_url:
                continue

            aid = str(uuid.uuid4())
            approval = {
                "id": aid,
                "user_id": user_id,
                "status": "pending",
                "created_at": iso(now_utc()),
                "tab_name": payload.tab,
                "row_index": i,
                "operation": "update",
                "cell_updates": {img_col: chosen_url},
                "new_row": None,
                "rationale": f"Found product image from {_domain_of(chosen_page or '')}",
                "source": chosen_page,
                "confidence": TIER_TO_CONFIDENCE.get(chosen_tier, "Community Verified"),
            }
            await db.approvals.insert_one(approval)
            staged.append(
                {
                    "approval_id": aid,
                    "row": i,
                    "image_url": chosen_url,
                    "source_page": chosen_page,
                    "tier": chosen_tier,
                }
            )
        except Exception as exc:
            logger.warning("find_images for row %s failed: %s", i, exc)
            continue

    return {
        "summary": f"Scanned {visited} rows in '{payload.tab}', staged {len(staged)} image updates.",
        "image_column": img_col,
        "staged": staged,
    }


# ---- Architect Mode: NL → plan → execute ----
class ArchitectIn(BaseModel):
    instruction: str


ARCHITECT_INSTRUCTION = (
    "You are the Database Architect. The user will give you a natural-language command to extend or "
    "improve their engine parts database. Output a STRICT JSON plan of operations, no prose, no code fences. "
    "Available operations:\n"
    '- { "op": "add_column", "tab": "<tab>", "header": "<new column>", "after_column": "<optional existing column>" }\n'
    '- { "op": "add_tab", "name": "<new tab name>", "headers": ["col1","col2",...] }\n'
    '- { "op": "find_images", "tab": "<tab>", "max_rows": <int default 20>, "only_empty": true }\n'
    '- { "op": "research_row", "tab": "<tab>", "row_index": <int>, "extra_query": "<optional>" }\n'
    "\nSchema:\n"
    '{ "summary": "<1-2 sentence plan>", '
    '"operations": [ <op>, ... ], '
    '"requires_approval": <bool, true if any cell-level data changes>, '
    '"notes": "<optional engineering notes>" }\n'
    "Be conservative — prefer fewer, well-targeted operations. If the request is ambiguous, return "
    '{ "summary": "...", "operations": [], "needs_clarification": "<your question>" }.'
)


@app.post("/api/architect/plan")
async def architect_plan(payload: ArchitectIn, user: dict = Depends(require_admin)):
    sheet = await db.user_sheets.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not sheet:
        raise HTTPException(status_code=400, detail="No sheet connected")
    schema_summary = "\n".join(
        f"- {t['name']}" for t in sheet.get("tabs", [])
    )
    prompt = (
        f"{ARCHITECT_INSTRUCTION}\n\n"
        f"Spreadsheet: {sheet.get('title')}\n"
        f"Available tabs:\n{schema_summary}\n\n"
        f"User instruction: {payload.instruction}"
    )
    chat = _make_chat(f"architect-plan-{user['user_id']}-{uuid.uuid4()}", SYSTEM_BASE)
    try:
        raw = await chat.send_message(UserMessage(text=prompt))
    except Exception as exc:
        msg = str(exc)
        if "Budget has been exceeded" in msg or "budget_exceeded" in msg:
            raise HTTPException(status_code=402, detail="LLM budget exhausted. Top up Universal Key.")
        raise HTTPException(status_code=502, detail=f"AI error: {msg[:300]}")
    raw_text = raw if isinstance(raw, str) else str(raw)
    try:
        plan = json.loads(_strip_json(raw_text))
    except Exception:
        plan = {"summary": raw_text[:300], "operations": [], "raw": raw_text}
    # Persist plan
    plan_id = str(uuid.uuid4())
    await db.architect_plans.insert_one(
        {
            "id": plan_id,
            "user_id": user["user_id"],
            "instruction": payload.instruction,
            "plan": plan,
            "status": "draft",
            "created_at": iso(now_utc()),
        }
    )
    return {"plan_id": plan_id, **plan}


class ArchitectExecuteIn(BaseModel):
    plan_id: str


@app.post("/api/architect/execute")
async def architect_execute(payload: ArchitectExecuteIn, user: dict = Depends(require_admin)):
    record = await db.architect_plans.find_one({"id": payload.plan_id, "user_id": user["user_id"]}, {"_id": 0})
    if not record:
        raise HTTPException(status_code=404, detail="Plan not found")
    if record.get("status") == "executed":
        raise HTTPException(status_code=400, detail="Plan already executed")

    results = []
    for op in record["plan"].get("operations", []):
        try:
            kind = op.get("op")
            if kind == "add_column":
                r = await add_column(
                    AddColumnIn(tab=op["tab"], header=op["header"], after_column=op.get("after_column")),
                    user,
                )
                results.append({"op": kind, "ok": True, "result": r})
            elif kind == "add_tab":
                r = await add_tab(
                    AddTabIn(name=op["name"], headers=op.get("headers", [])),
                    user,
                )
                results.append({"op": kind, "ok": True, "result": r})
            elif kind == "find_images":
                r = await agent_find_images(
                    FindImagesIn(
                        tab=op["tab"],
                        image_column=op.get("image_column"),
                        max_rows=int(op.get("max_rows", 20)),
                        only_empty=bool(op.get("only_empty", True)),
                    ),
                    user,
                )
                results.append({"op": kind, "ok": True, "result": r})
            elif kind == "research_row":
                r = await research_specific_row(
                    ResearchPartRequest(
                        tab_name=op["tab"],
                        row_index=int(op["row_index"]),
                        extra_query=op.get("extra_query"),
                        specific_urls=op.get("specific_urls", []),
                    ),
                    user,
                )
                results.append({"op": kind, "ok": True, "result": r})
            else:
                results.append({"op": kind, "ok": False, "error": f"Unknown op {kind}"})
        except HTTPException as e:
            results.append({"op": op.get("op"), "ok": False, "error": e.detail})
        except Exception as exc:
            results.append({"op": op.get("op"), "ok": False, "error": str(exc)[:300]})

    await db.architect_plans.update_one(
        {"id": payload.plan_id},
        {"$set": {"status": "executed", "results": results, "executed_at": iso(now_utc())}},
    )
    return {"plan_id": payload.plan_id, "results": results}


# ---- File uploads (Photo Drop Zone) ----
from fastapi import File, UploadFile  # noqa: E402
from fastapi.responses import FileResponse  # noqa: E402
import aiofiles  # noqa: E402

UPLOAD_DIR = ROOT_DIR / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)
ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
MAX_UPLOAD_BYTES = 8 * 1024 * 1024  # 8 MB


@app.post("/api/uploads/image")
async def upload_image(file: UploadFile = File(...), user: dict = Depends(require_admin)):
    if file.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(status_code=400, detail=f"Unsupported type {file.content_type}")
    content = await file.read()
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="File exceeds 8MB limit")
    ext = (file.filename or "").rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else "bin"
    if ext not in ("jpg", "jpeg", "png", "webp", "gif"):
        ext = file.content_type.split("/")[-1].replace("jpeg", "jpg")
    file_id = f"{uuid.uuid4()}.{ext}"
    user_dir = UPLOAD_DIR / user["user_id"]
    user_dir.mkdir(exist_ok=True)
    target = user_dir / file_id
    async with aiofiles.open(target, "wb") as f:
        await f.write(content)
    public_url = f"{FRONTEND_URL}/api/uploads/files/{user['user_id']}/{file_id}"
    await db.uploads.insert_one(
        {
            "user_id": user["user_id"],
            "file_id": file_id,
            "filename": file.filename,
            "content_type": file.content_type,
            "size": len(content),
            "url": public_url,
            "created_at": iso(now_utc()),
        }
    )
    return {"url": public_url, "file_id": file_id, "size": len(content)}


@app.get("/api/uploads/files/{user_dir}/{file_id}")
async def serve_upload(user_dir: str, file_id: str):
    # The address comes from the visitor, so never serve anything outside the uploads folder
    # (".." in it would otherwise reach the server's own files, including .env).
    path = (UPLOAD_DIR / user_dir / file_id).resolve()
    if not path.is_relative_to(UPLOAD_DIR.resolve()) or not path.is_file():
        raise HTTPException(status_code=404, detail="Not found")
    return FileResponse(path)


# ---- Bulk audit (all tabs sequentially) ----
class BulkAuditIn(BaseModel):
    tabs: Optional[list[str]] = None  # None = all tabs
    max_rows_per_tab: int = 50


@app.post("/api/ai/audit_all")
async def ai_audit_all(payload: BulkAuditIn, user: dict = Depends(require_admin)):
    sheet = await db.user_sheets.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not sheet:
        raise HTTPException(status_code=400, detail="No sheet connected")
    target_tabs = payload.tabs or [t["name"] for t in sheet.get("tabs", [])]
    summary_by_tab: list[dict[str, Any]] = []
    creds = await get_user_creds(user)
    svc = _sheets_service(creds)
    for tab in target_tabs:
        try:
            # Refresh cache
            values_resp = await asyncio.to_thread(
                lambda t=tab: svc.spreadsheets()
                .values()
                .get(spreadsheetId=sheet["spreadsheet_id"], range=f"'{t}'")
                .execute()
            )
            values = values_resp.get("values", [])
            headers = values[0] if values else []
            rows = values[1:] if len(values) > 1 else []
            await db.sheet_cache.update_one(
                {"user_id": user["user_id"], "tab": tab},
                {"$set": {"headers": headers, "rows": rows, "cached_at": iso(now_utc())}},
                upsert=True,
            )
            if not headers or not rows:
                summary_by_tab.append({"tab": tab, "skipped": True, "reason": "empty"})
                continue
            # Run audit
            res = await ai_audit(
                AuditRequest(tab_name=tab, max_rows=payload.max_rows_per_tab), user
            )
            summary_by_tab.append(
                {
                    "tab": tab,
                    "stats": res.stats,
                    "summary": res.summary,
                    "high": res.stats.get("high", 0),
                    "medium": res.stats.get("medium", 0),
                    "low": res.stats.get("low", 0),
                }
            )
        except HTTPException as exc:
            summary_by_tab.append({"tab": tab, "error": str(exc.detail)[:200]})
        except Exception as exc:
            summary_by_tab.append({"tab": tab, "error": str(exc)[:200]})
    return {
        "tabs_audited": len([s for s in summary_by_tab if "stats" in s]),
        "total_high": sum(s.get("high", 0) for s in summary_by_tab),
        "total_medium": sum(s.get("medium", 0) for s in summary_by_tab),
        "total_low": sum(s.get("low", 0) for s in summary_by_tab),
        "by_tab": summary_by_tab,
    }


# ---- Cell-level confidence tracking ----
CONFIDENCE_TIER = {
    "OEM Verified": 6,
    "Manufacturer Verified": 5,
    "Dyno Verified": 4,
    "Community Verified": 3,
    "Estimated": 2,
    "Unverified": 1,
}


async def record_cell_metadata(
    user_id: str,
    tab: str,
    row_index: int,
    column: str,
    value: str,
    confidence: str = "Unverified",
    source_url: Optional[str] = None,
    set_by: str = "user-manual-edit",
) -> None:
    """Upsert metadata for a single cell. Preserves up to 5 prior values."""
    key = {"user_id": user_id, "tab": tab, "row_index": row_index, "column": column}
    existing = await db.cell_metadata.find_one(key, {"_id": 0})
    prior = []
    if existing:
        prior = existing.get("prior_values", [])
        if existing.get("value") != value:
            prior = (
                [
                    {
                        "value": existing.get("value", ""),
                        "confidence": existing.get("confidence"),
                        "source_url": existing.get("source_url"),
                        "set_by": existing.get("set_by"),
                        "set_at": existing.get("set_at"),
                    }
                ]
                + prior
            )[:5]
    doc = {
        **key,
        "value": value,
        "confidence": confidence,
        "source_url": source_url,
        "set_by": set_by,
        "set_at": iso(now_utc()),
        "prior_values": prior,
    }
    await db.cell_metadata.update_one(key, {"$set": doc}, upsert=True)


@app.get("/api/sheets/cell_metadata")
async def get_cell_metadata(tab: str = Query(...), user: dict = Depends(current_user)):
    owner_id = await data_owner_id(user)
    docs = (
        await db.cell_metadata.find(
            {"user_id": owner_id, "tab": tab},
            {"_id": 0, "user_id": 0},
        ).to_list(20000)
    )
    return {"tab": tab, "items": docs}


@app.get("/api/sheets/confidence_heatmap")
async def confidence_heatmap(user: dict = Depends(current_user)):
    owner_id = await data_owner_id(user)
    sheet = await db.user_sheets.find_one({"user_id": owner_id}, {"_id": 0})
    if not sheet:
        raise HTTPException(status_code=400, detail="No sheet connected")
    pipeline = [
        {"$match": {"user_id": owner_id}},
        {
            "$group": {
                "_id": {"tab": "$tab", "column": "$column"},
                "count": {"$sum": 1},
                "tiers": {"$push": "$confidence"},
            }
        },
    ]
    rows = await db.cell_metadata.aggregate(pipeline).to_list(10000)
    grid: dict[str, dict[str, dict[str, Any]]] = {}
    for r in rows:
        tab = r["_id"]["tab"]
        col = r["_id"]["column"]
        tiers_num = [CONFIDENCE_TIER.get(t, 1) for t in r["tiers"]]
        avg = sum(tiers_num) / len(tiers_num) if tiers_num else 0
        # Determine dominant label
        from collections import Counter

        counter = Counter(r["tiers"])
        dominant = counter.most_common(1)[0][0] if counter else "Unverified"
        grid.setdefault(tab, {})[col] = {
            "count": r["count"],
            "avg_tier": round(avg, 2),
            "dominant": dominant,
        }
    return {
        "tabs": [t["name"] for t in sheet.get("tabs", [])],
        "grid": grid,
    }


@app.get("/api/sheets/cell_history")
async def cell_history(
    tab: str = Query(...),
    row_index: int = Query(...),
    column: str = Query(...),
    user: dict = Depends(current_user),
):
    doc = await db.cell_metadata.find_one(
        {"user_id": user["user_id"], "tab": tab, "row_index": row_index, "column": column},
        {"_id": 0, "user_id": 0},
    )
    return doc or {"tab": tab, "row_index": row_index, "column": column, "value": None, "prior_values": []}


# ---- Compatibility Matrix Engine ----
COMPAT_INSTRUCTION = (
    "You are a compatibility-checker for small single-cylinder engine builds. "
    "Given a set of parts from the user's database, evaluate pairwise compatibility based on physical "
    "dimensions, bolt patterns, lifter style, and Hemi vs non-Hemi status when relevant. "
    "Output STRICT JSON only, no prose:\n"
    '{ "summary": "<short>", "checks": [ '
    '{ "category": "block_piston|block_head|crank_rod|rod_piston|piston_valve|cam_spring|cam_lifter|head_valve", '
    '"left": { "tab": "<tab>", "row_index": <int>, "label": "<short>" }, '
    '"right": { "tab": "<tab>", "row_index": <int>, "label": "<short>" }, '
    '"status": "compatible|marginal|incompatible|unknown", '
    '"rationale": "<engineering reason>", '
    '"required_mods": [ "<modification, if any>" ] '
    "} ] }\n"
    "Only return checks you can substantiate from the supplied dimensions. Cap at 60 checks."
)


def _condense_for_compat(tab_name: str, headers: list, rows: list, max_rows: int = 12) -> str:
    """Compact representation: tab name + first N rows as labeled JSON."""
    out = [f"### {tab_name}"]
    out.append("headers: " + ", ".join(headers))
    for i, r in enumerate(rows[:max_rows], start=1):
        pairs = []
        for h, v in zip(headers, r):
            if h and str(v).strip():
                pairs.append(f"{h}={v}")
        out.append(f"row {i}: " + " · ".join(pairs[:10]))
    return "\n".join(out)


COMPAT_RELEVANT_TABS = [
    ("block", ["block"]),
    ("crank", ["crank"]),
    ("rod", ["rod"]),
    ("piston", ["piston"]),
    ("camshaft", ["cam"]),
    ("head", ["head"]),
    ("valves", ["valve"]),
    ("springs", ["spring"]),
]


@app.post("/api/compatibility/build")
async def build_compatibility_matrix(user: dict = Depends(require_admin)):
    """Build pairwise compatibility matrix using Claude. Caches result."""
    user_id = user["user_id"]
    sheet = await db.user_sheets.find_one({"user_id": user_id}, {"_id": 0})
    if not sheet:
        raise HTTPException(status_code=400, detail="No sheet connected")

    # Gather data from relevant tabs
    creds = await get_user_creds(user)
    svc = _sheets_service(creds)
    parts_blocks: list[str] = []
    available_tabs = sheet.get("tabs", [])
    for _slot, keywords in COMPAT_RELEVANT_TABS:
        tab_name = next(
            (t["name"] for t in available_tabs if any(k in t["name"].lower() for k in keywords)),
            None,
        )
        if not tab_name:
            continue
        try:
            vresp = await asyncio.to_thread(
                lambda tn=tab_name: svc.spreadsheets()
                .values()
                .get(spreadsheetId=sheet["spreadsheet_id"], range=f"'{tn}'")
                .execute()
            )
            values = vresp.get("values", [])
            headers = values[0] if values else []
            rows = values[1:] if len(values) > 1 else []
            if headers and rows:
                parts_blocks.append(_condense_for_compat(tab_name, headers, rows, max_rows=12))
        except Exception as exc:
            logger.warning("compat tab load failed %s: %s", tab_name, exc)
            continue

    if not parts_blocks:
        raise HTTPException(status_code=400, detail="No relevant tabs found")

    prompt = (
        f"{COMPAT_INSTRUCTION}\n\nParts data:\n\n"
        + "\n\n".join(parts_blocks)
        + "\n\nEvaluate compatibility now."
    )
    chat = _make_chat(f"compat-{user_id}-{uuid.uuid4()}", SYSTEM_BASE)
    try:
        raw = await chat.send_message(UserMessage(text=prompt))
    except Exception as exc:
        msg = str(exc)
        if "Budget has been exceeded" in msg or "budget_exceeded" in msg:
            raise HTTPException(status_code=402, detail="LLM budget exhausted. Top up Universal Key.")
        raise HTTPException(status_code=502, detail=f"AI error: {msg[:300]}")
    raw_text = raw if isinstance(raw, str) else str(raw)
    try:
        data = json.loads(_strip_json(raw_text))
    except Exception:
        data = {"summary": raw_text[:400], "checks": []}

    # Cache
    matrix_doc = {
        "user_id": user_id,
        "summary": data.get("summary", ""),
        "checks": data.get("checks", []),
        "built_at": iso(now_utc()),
    }
    await db.compatibility_matrix.update_one(
        {"user_id": user_id}, {"$set": matrix_doc}, upsert=True
    )

    # Build stats
    statuses = [c.get("status", "unknown") for c in matrix_doc["checks"]]
    stats = {
        "total": len(statuses),
        "compatible": statuses.count("compatible"),
        "marginal": statuses.count("marginal"),
        "incompatible": statuses.count("incompatible"),
        "unknown": statuses.count("unknown"),
    }
    return {"summary": matrix_doc["summary"], "checks": matrix_doc["checks"], "stats": stats, "built_at": matrix_doc["built_at"]}


@app.get("/api/compatibility/matrix")
async def get_compatibility_matrix(user: dict = Depends(current_user)):
    owner_id = await data_owner_id(user)
    doc = await db.compatibility_matrix.find_one({"user_id": owner_id}, {"_id": 0, "user_id": 0})
    if not doc:
        return {"built": False, "checks": [], "summary": "", "stats": None}
    statuses = [c.get("status", "unknown") for c in doc.get("checks", [])]
    return {
        "built": True,
        "summary": doc.get("summary", ""),
        "checks": doc.get("checks", []),
        "built_at": doc.get("built_at"),
        "stats": {
            "total": len(statuses),
            "compatible": statuses.count("compatible"),
            "marginal": statuses.count("marginal"),
            "incompatible": statuses.count("incompatible"),
            "unknown": statuses.count("unknown"),
        },
    }


# ---- Email + Password Auth ----
import bcrypt as bcrypt_lib  # noqa: E402


def hash_password(password: str) -> str:
    return bcrypt_lib.hashpw(password.encode("utf-8"), bcrypt_lib.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt_lib.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))
    except Exception:
        return False


class RegisterIn(BaseModel):
    email: str
    password: str
    name: Optional[str] = None


class LoginIn(BaseModel):
    email: str
    password: str


class EmailIn(BaseModel):
    email: str


class VerifyIn(BaseModel):
    token: str
    password: str


EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
VERIFY_LINK_LIFETIME = timedelta(hours=48)
RESEND_COOLDOWN = timedelta(seconds=60)
RESEND_DAILY_LIMIT = 5


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _new_verification() -> tuple[str, dict]:
    """A link for the email, and the fields to store. Only the token's hash is ever saved."""
    token = secrets.token_urlsafe(32)
    # After "#" so browsers never send the token to web servers, where it would land in their logs.
    link = f"{FRONTEND_URL}/verify#token={token}"
    return link, {
        "verification_token_hash": _hash_token(token),
        "verification_expires": iso(now_utc() + VERIFY_LINK_LIFETIME),
    }


@app.post("/api/auth/register")
async def auth_register(payload: RegisterIn):
    email = payload.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Invalid email")
    if len(payload.password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 chars")
    if not mailer.can_send:
        raise HTTPException(status_code=503, detail="Email sign-up isn't available right now. Try Google sign-in.")
    # The admin address can only be used through Google sign-in.
    if email == ADMIN_EMAIL or await db.users.find_one({"email": email}):
        raise HTTPException(status_code=400, detail="Email already registered")
    user_id = str(uuid.uuid4())
    link, verification = _new_verification()
    await db.users.insert_one({
        "user_id": user_id,
        "email": email,
        "name": payload.name or email.split("@")[0],
        "auth_provider": "password",
        "password_hash": hash_password(payload.password),
        "email_verified": False,
        **verification,
        "verification_sent_at": [iso(now_utc())],
        "created_at": iso(now_utc()),
    })
    try:
        await mailer.send_verification(email, link)
    except EmailError as exc:
        logger.error("Sign-up email failed: %s", exc)
        await db.users.delete_one({"user_id": user_id})  # so they can simply try again
        raise HTTPException(status_code=502, detail="We couldn't send the verification email. Please try again.")
    return {
        "ok": True,
        "email": email,
        "needs_verification": True,
        "message": "Account created. Check your email for the verification link.",
    }


@app.post("/api/auth/login")
async def auth_password_login(payload: LoginIn):
    email = payload.email.strip().lower()
    user = await db.users.find_one({"email": email})
    if not user or not user.get("password_hash"):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    # Brute force protection — simple per-email tracking
    key = f"login:{email}"
    attempt = await db.login_attempts.find_one({"key": key})
    if attempt:
        last_at = parse_iso(attempt.get("last_at", iso(now_utc() - timedelta(hours=1))))
        if attempt.get("count", 0) >= 5 and now_utc() - last_at < timedelta(minutes=15):
            raise HTTPException(status_code=429, detail="Too many failed attempts. Try again in 15 minutes.")
    if not verify_password(payload.password, user["password_hash"]):
        await db.login_attempts.update_one(
            {"key": key},
            {"$inc": {"count": 1}, "$set": {"last_at": iso(now_utc())}},
            upsert=True,
        )
        raise HTTPException(status_code=401, detail="Invalid credentials")
    if not password_proven(user):
        raise HTTPException(status_code=403, detail="Please verify your email first. Check your inbox.")
    # Success
    await db.login_attempts.delete_one({"key": key})
    session_value = make_session_cookie(user, via="password")
    response = JSONResponse({"ok": True, "user_id": user["user_id"], "email": email, "role": "viewer"})
    response.set_cookie(
        SESSION_COOKIE,
        session_value,
        max_age=SESSION_MAX_AGE,
        httponly=True,
        samesite="lax",
        secure=True,
        path="/",
    )
    return response


@app.post("/api/auth/verify")
async def auth_verify_email(payload: VerifyIn):
    """Needs the emailed token AND the sign-up password. The password stops an inbox owner from
    activating an account that a stranger created with their address."""
    token_hash = _hash_token(payload.token)
    user = await db.users.find_one({"verification_token_hash": token_hash})
    if not user:
        raise HTTPException(status_code=400, detail="This link is invalid or was already used.")
    if now_utc() > parse_iso(user["verification_expires"]):
        raise HTTPException(status_code=400, detail="This link has expired. Request a new one.")
    if not verify_password(payload.password, user.get("password_hash") or ""):
        raise HTTPException(status_code=400, detail="That isn't the password used to sign up.")
    # Matching on the hash again makes the link single-use even if two requests arrive together.
    result = await db.users.update_one(
        {"user_id": user["user_id"], "verification_token_hash": token_hash},
        {
            "$set": {"email_verified": True, "verified_via": "local" if mailer.local_mode else "email"},
            "$unset": {"verification_token_hash": "", "verification_expires": "", "verification_token": ""},
        },
    )
    if not result.modified_count:
        raise HTTPException(status_code=400, detail="This link is invalid or was already used.")
    return {"ok": True}


async def _resend_verification(email: str) -> None:
    user = await db.users.find_one({"email": email})
    if not user or not user.get("password_hash") or password_proven(user):
        return
    previous = user.get("verification_sent_at")
    now = now_utc()
    recent = [t for t in previous or [] if now - parse_iso(t) < timedelta(days=1)]
    if len(recent) >= RESEND_DAILY_LIMIT or (recent and now - parse_iso(recent[-1]) < RESEND_COOLDOWN):
        return
    link, verification = _new_verification()
    # Only goes through if nobody else sent one since we looked, so parallel requests can't beat the limit.
    claimed = await db.users.update_one(
        {"user_id": user["user_id"], "verification_sent_at": previous},
        {
            "$set": {**verification, "verification_sent_at": recent + [iso(now)]},
            "$unset": {"verification_token": ""},
        },
    )
    if not claimed.modified_count:
        return
    try:
        await mailer.send_verification(email, link)
    except EmailError as exc:
        logger.error("Verification email resend failed: %s", exc)


@app.post("/api/auth/resend_verification")
async def auth_resend_verification(payload: EmailIn, background: BackgroundTasks):
    # The work happens after the reply, so neither the answer nor its timing shows who has an account.
    background.add_task(_resend_verification, payload.email.strip().lower())
    return {"ok": True, "message": "If that account still needs verifying, a new link is on its way."}


# ---- Suggestions / Ratings / Corrections / User Builds ----
class SuggestionIn(BaseModel):
    text: str
    page: Optional[str] = None


@app.post("/api/suggestions")
async def submit_suggestion(payload: SuggestionIn, user: dict = Depends(current_user)):
    text = (payload.text or "").strip()
    if not (1 <= len(text) <= 500):
        raise HTTPException(status_code=400, detail="Suggestion must be 1-500 characters")
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": user["user_id"],
        "email": user["email"],
        "name": user.get("name"),
        "text": text,
        "page": payload.page,
        "status": "new",
        "created_at": iso(now_utc()),
    }
    await db.suggestions.insert_one(doc)
    return {"ok": True, "id": doc["id"]}


@app.get("/api/suggestions")
async def list_suggestions(user: dict = Depends(require_admin), status: Optional[str] = None):
    q = {}
    if status:
        q["status"] = status
    docs = await db.suggestions.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)
    return {"items": docs}


@app.post("/api/suggestions/{sid}/mark")
async def mark_suggestion(sid: str, status: str = Query(...), user: dict = Depends(require_admin)):
    if status not in ("new", "reviewed", "actioned", "dismissed"):
        raise HTTPException(status_code=400, detail="Invalid status")
    res = await db.suggestions.update_one({"id": sid}, {"$set": {"status": status}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}


class RatingIn(BaseModel):
    stars: int
    review: Optional[str] = None


@app.post("/api/ratings")
async def submit_rating(payload: RatingIn, user: dict = Depends(current_user)):
    if not (1 <= payload.stars <= 5):
        raise HTTPException(status_code=400, detail="Stars must be 1-5")
    review = (payload.review or "").strip()
    if len(review) > 200:
        raise HTTPException(status_code=400, detail="Review must be 200 characters or less")
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": user["user_id"],
        "email": user["email"],
        "name": user.get("name"),
        "stars": payload.stars,
        "review": review,
        "created_at": iso(now_utc()),
    }
    await db.ratings.insert_one(doc)
    return {"ok": True, "id": doc["id"]}


@app.get("/api/ratings")
async def list_ratings(user: dict = Depends(require_admin)):
    docs = await db.ratings.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    avg = (sum(d["stars"] for d in docs) / len(docs)) if docs else 0
    return {"items": docs, "average": round(avg, 2), "count": len(docs)}


class CorrectionIn(BaseModel):
    tab: Optional[str] = None
    row_index: Optional[int] = None
    column: Optional[str] = None
    description: str  # what's wrong / missing
    proposed_value: Optional[str] = None
    source_url: Optional[str] = None


@app.post("/api/corrections")
async def submit_correction(payload: CorrectionIn, user: dict = Depends(current_user)):
    description = (payload.description or "").strip()
    if not (1 <= len(description) <= 1000):
        raise HTTPException(status_code=400, detail="Description must be 1-1000 chars")
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": user["user_id"],
        "email": user["email"],
        "name": user.get("name"),
        "tab": payload.tab,
        "row_index": payload.row_index,
        "column": payload.column,
        "description": description,
        "proposed_value": payload.proposed_value,
        "source_url": payload.source_url,
        "status": "new",
        "created_at": iso(now_utc()),
    }
    await db.corrections.insert_one(doc)
    return {"ok": True, "id": doc["id"]}


@app.get("/api/corrections")
async def list_corrections(user: dict = Depends(require_admin), status: Optional[str] = None):
    q = {}
    if status:
        q["status"] = status
    docs = await db.corrections.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)
    return {"items": docs}


@app.post("/api/corrections/{cid}/mark")
async def mark_correction(cid: str, status: str = Query(...), user: dict = Depends(require_admin)):
    if status not in ("new", "reviewed", "fixed", "dismissed"):
        raise HTTPException(status_code=400, detail="Invalid status")
    res = await db.corrections.update_one({"id": cid}, {"$set": {"status": status}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}


# User Builds (any user can save their own)
class UserBuildIn(BaseModel):
    name: str
    spec: dict
    estimate: Optional[dict] = None


@app.post("/api/user_builds")
async def save_user_build(payload: UserBuildIn, user: dict = Depends(current_user)):
    name = (payload.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Build name required")
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": user["user_id"],
        "email": user["email"],
        "name": name,
        "spec": payload.spec,
        "estimate": payload.estimate,
        "created_at": iso(now_utc()),
    }
    await db.user_builds.insert_one(doc)
    return {"ok": True, "id": doc["id"]}


@app.get("/api/user_builds")
async def list_user_builds(user: dict = Depends(current_user)):
    docs = (
        await db.user_builds.find({"user_id": user["user_id"]}, {"_id": 0, "user_id": 0})
        .sort("created_at", -1)
        .to_list(200)
    )
    return {"items": docs}


@app.delete("/api/user_builds/{bid}")
async def delete_user_build(bid: str, user: dict = Depends(current_user)):
    res = await db.user_builds.delete_one({"id": bid, "user_id": user["user_id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}


# ---- TorqueTutor: Social Profiles, Public Builds, Browse, Follow ----
class ProfileIn(BaseModel):
    display_name: Optional[str] = None
    bio: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    country: Optional[str] = None
    avatar_url: Optional[str] = None
    engine_types: list[str] = []
    vehicles: list[str] = []  # e.g. ["mini bike", "go-kart"]
    skill_level: Optional[str] = None  # beginner | intermediate | advanced | pro
    riding_styles: list[str] = []  # drag, oval, trail, street, kart
    social_links: dict = {}  # {youtube: "...", instagram: "...", facebook: "..."}


@app.get("/api/profile/me")
async def profile_me(user: dict = Depends(current_user)):
    p = await db.profiles.find_one({"user_id": user["user_id"]}, {"_id": 0}) or {}
    return {
        **p,
        "user_id": user["user_id"],
        "email": user.get("email"),
        "name": user.get("name"),
        "picture": user.get("picture"),
        "role": user.get("role", "viewer"),
    }


@app.put("/api/profile/me")
async def profile_update(payload: ProfileIn, user: dict = Depends(current_user)):
    doc = payload.model_dump(exclude_none=False)
    doc["user_id"] = user["user_id"]
    doc["updated_at"] = iso(now_utc())
    await db.profiles.update_one(
        {"user_id": user["user_id"]},
        {"$set": doc, "$setOnInsert": {"created_at": iso(now_utc())}},
        upsert=True,
    )
    if payload.display_name:
        await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"name": payload.display_name}})
    return {"ok": True}


@app.get("/api/profile/{uid}")
async def profile_public(uid: str, user: dict = Depends(current_user)):
    p = await db.profiles.find_one({"user_id": uid}, {"_id": 0}) or {}
    u = await db.users.find_one({"user_id": uid}, {"_id": 0, "password_hash": 0, "token": 0, "verification_token": 0, "verification_token_hash": 0})
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    followers = await db.follows.count_documents({"following_id": uid})
    following = await db.follows.count_documents({"follower_id": uid})
    is_following = await db.follows.find_one(
        {"follower_id": user["user_id"], "following_id": uid}
    ) is not None
    builds_count = await db.user_builds.count_documents({"user_id": uid, "public": True})
    return {
        "user_id": uid,
        "email_visible": False,  # never expose other users' email
        "name": u.get("name"),
        "display_name": p.get("display_name") or u.get("name"),
        "avatar_url": p.get("avatar_url") or u.get("picture"),
        "bio": p.get("bio"),
        "city": p.get("city"),
        "state": p.get("state"),
        "country": p.get("country"),
        "engine_types": p.get("engine_types", []),
        "vehicles": p.get("vehicles", []),
        "skill_level": p.get("skill_level"),
        "riding_styles": p.get("riding_styles", []),
        "social_links": p.get("social_links", {}),
        "role": "admin" if is_admin_account(u) else "viewer",
        "followers_count": followers,
        "following_count": following,
        "is_following": is_following,
        "public_builds_count": builds_count,
        "joined_at": u.get("created_at"),
    }


@app.get("/api/profile/browse")
async def profile_browse(limit: int = 50, user: dict = Depends(current_user)):
    docs = (
        await db.profiles.find({}, {"_id": 0})
        .sort("updated_at", -1)
        .to_list(limit)
    )
    out = []
    for p in docs:
        u = await db.users.find_one({"user_id": p["user_id"]}, {"_id": 0, "name": 1, "picture": 1, "role": 1})
        if not u:
            continue
        followers = await db.follows.count_documents({"following_id": p["user_id"]})
        out.append({
            "user_id": p["user_id"],
            "display_name": p.get("display_name") or u.get("name"),
            "avatar_url": p.get("avatar_url") or u.get("picture"),
            "bio": p.get("bio"),
            "city": p.get("city"),
            "skill_level": p.get("skill_level"),
            "engine_types": p.get("engine_types", [])[:3],
            "vehicles": p.get("vehicles", []),
            "followers_count": followers,
        })
    return {"items": out}


@app.post("/api/follow/{uid}")
async def follow_user(uid: str, user: dict = Depends(current_user)):
    if uid == user["user_id"]:
        raise HTTPException(status_code=400, detail="Cannot follow yourself")
    target = await db.users.find_one({"user_id": uid})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    await db.follows.update_one(
        {"follower_id": user["user_id"], "following_id": uid},
        {"$set": {"follower_id": user["user_id"], "following_id": uid, "created_at": iso(now_utc())}},
        upsert=True,
    )
    return {"ok": True}


@app.delete("/api/follow/{uid}")
async def unfollow_user(uid: str, user: dict = Depends(current_user)):
    await db.follows.delete_one({"follower_id": user["user_id"], "following_id": uid})
    return {"ok": True}


# Public builds — extend the existing user_builds with public/photos/slug
class PublishBuildIn(BaseModel):
    public: Optional[bool] = None
    photos: Optional[list[str]] = None
    description: Optional[str] = None
    title: Optional[str] = None


@app.patch("/api/user_builds/{bid}")
async def patch_user_build(bid: str, payload: PublishBuildIn, user: dict = Depends(current_user)):
    set_fields = {k: v for k, v in payload.model_dump(exclude_none=True).items()}
    if "title" in set_fields:
        set_fields["name"] = set_fields.pop("title")
    res = await db.user_builds.update_one(
        {"id": bid, "user_id": user["user_id"]},
        {"$set": set_fields},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}


@app.get("/api/builds/public")
async def builds_public(limit: int = 30, user: dict = Depends(current_user)):
    docs = (
        await db.user_builds.find({"public": True}, {"_id": 0})
        .sort("created_at", -1)
        .to_list(limit)
    )
    # enrich with author profile
    out = []
    for b in docs:
        u = await db.users.find_one({"user_id": b["user_id"]}, {"_id": 0, "name": 1, "picture": 1})
        p = await db.profiles.find_one({"user_id": b["user_id"]}, {"_id": 0, "display_name": 1, "avatar_url": 1})
        out.append({
            **b,
            "author": {
                "user_id": b["user_id"],
                "display_name": (p or {}).get("display_name") or (u or {}).get("name") or "anon",
                "avatar_url": (p or {}).get("avatar_url") or (u or {}).get("picture"),
            },
        })
    return {"items": out}


@app.get("/api/builds/{bid}")
async def build_public_get(bid: str, user: dict = Depends(current_user)):
    b = await db.user_builds.find_one({"id": bid}, {"_id": 0})
    if not b:
        raise HTTPException(status_code=404, detail="Build not found")
    if not b.get("public") and b.get("user_id") != user["user_id"]:
        raise HTTPException(status_code=403, detail="Build is private")
    u = await db.users.find_one({"user_id": b["user_id"]}, {"_id": 0, "name": 1, "picture": 1})
    p = await db.profiles.find_one({"user_id": b["user_id"]}, {"_id": 0, "display_name": 1, "avatar_url": 1})
    return {
        **b,
        "is_owner": b.get("user_id") == user["user_id"],
        "author": {
            "user_id": b["user_id"],
            "display_name": (p or {}).get("display_name") or (u or {}).get("name") or "anon",
            "avatar_url": (p or {}).get("avatar_url") or (u or {}).get("picture"),
        },
    }


@app.get("/api/users/{uid}/builds")
async def user_builds_public(uid: str, user: dict = Depends(current_user)):
    q = {"user_id": uid}
    if uid != user["user_id"]:
        q["public"] = True
    docs = await db.user_builds.find(q, {"_id": 0}).sort("created_at", -1).to_list(200)
    return {"items": docs}


# ---- CORS ----
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def shutdown():
    client.close()
