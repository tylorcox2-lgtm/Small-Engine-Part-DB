"""Engine DB Agent - FastAPI backend.

Provides:
- Google OAuth flow (Sheets scope)
- Sheets read/write proxy
- AI audit / chat / build / research endpoints (Claude Sonnet 4.5 via emergentintegrations)
- Approval queue
- Simple web research scraping
"""
from __future__ import annotations

import asyncio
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
from fastapi import Cookie, Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse, RedirectResponse
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import Flow
from googleapiclient.discovery import build
from itsdangerous import BadSignature, URLSafeTimedSerializer
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
from starlette.middleware.cors import CORSMiddleware

from emergentintegrations.llm.chat import LlmChat, UserMessage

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
EMERGENT_LLM_KEY = os.environ["EMERGENT_LLM_KEY"]
DEFAULT_SHEET_ID = os.environ.get("DEFAULT_SHEET_ID", "")
CORS_ORIGINS = os.environ.get("CORS_ORIGINS", "*").split(",")

SCOPES = [
    "https://www.googleapis.com/auth/spreadsheets",
    "openid",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/userinfo.profile",
]
CLAUDE_MODEL = ("anthropic", "claude-sonnet-4-5-20250929")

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
def make_session_cookie(user_id: str) -> str:
    return signer.dumps({"uid": user_id})


def read_session(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    try:
        data = signer.loads(value, max_age=SESSION_MAX_AGE)
        return data.get("uid")
    except BadSignature:
        return None
    except Exception:
        return None


async def current_user(request: Request) -> dict:
    uid = read_session(request.cookies.get(SESSION_COOKIE))
    if not uid:
        raise HTTPException(status_code=401, detail="Not authenticated")
    user = await db.users.find_one({"user_id": uid}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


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
    except Exception as e:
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

    email = info.get("email") or "unknown"
    expires_at = creds.expiry.replace(tzinfo=timezone.utc) if creds.expiry else now_utc() + timedelta(minutes=50)

    existing = await db.users.find_one({"email": email})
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
        "updated_at": iso(now_utc()),
    }
    await db.users.update_one(
        {"email": email},
        {"$set": update, "$setOnInsert": {"created_at": iso(now_utc())}},
        upsert=True,
    )

    session_value = make_session_cookie(user_id)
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
async def connect_sheet(payload: ConnectSheetIn, user: dict = Depends(current_user)):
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
    sheet = await db.user_sheets.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not sheet:
        raise HTTPException(status_code=400, detail="No sheet connected")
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
    # Normalize row width
    max_cols = max([len(headers)] + [len(r) for r in rows]) if values else 0
    headers = headers + [""] * (max_cols - len(headers))
    rows = [r + [""] * (max_cols - len(r)) for r in rows]

    # Cache for AI usage
    await db.sheet_cache.update_one(
        {"user_id": user["user_id"], "tab": tab},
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
async def write_cell(payload: WriteCellIn, user: dict = Depends(current_user)):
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
async def append_row(payload: AppendRowIn, user: dict = Depends(current_user)):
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
        api_key=EMERGENT_LLM_KEY,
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
    reply = await chat.send_message(UserMessage(text=payload.message))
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
async def ai_audit(payload: AuditRequest, user: dict = Depends(current_user)):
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
    raw = await chat.send_message(UserMessage(text=prompt))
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
    "Estimate this small single-cylinder engine build's performance. Output STRICT JSON, no prose:"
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
    raw = await chat.send_message(UserMessage(text=prompt))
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


# ---- Research (web + LLM synthesis) ----
async def _ddg_search(query: str, max_results: int = 5) -> list[dict[str, str]]:
    url = "https://duckduckgo.com/html/"
    headers = {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
    }
    async with httpx.AsyncClient(timeout=20, follow_redirects=True) as http:
        try:
            resp = await http.post(url, data={"q": query}, headers=headers)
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
            results.append({"title": title, "url": href, "snippet": snippet})
    return results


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
async def ai_research(payload: ResearchRequest, user: dict = Depends(current_user)):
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
    raw = await chat.send_message(UserMessage(text=prompt))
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
async def create_approval(payload: ApprovalCreate, user: dict = Depends(current_user)):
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
async def approve_change(approval_id: str, user: dict = Depends(current_user)):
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
        elif doc["operation"] == "append":
            await append_row(AppendRowIn(tab=doc["tab_name"], values=doc.get("new_row") or []), user)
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
async def reject_change(approval_id: str, user: dict = Depends(current_user)):
    res = await db.approvals.update_one(
        {"id": approval_id, "user_id": user["user_id"], "status": "pending"},
        {"$set": {"status": "rejected", "decided_at": iso(now_utc())}},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Approval not found or already decided")
    return {"ok": True}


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
