"""Backend tests for Engine DB Agent.

Coverage:
- Health check
- Auth: /api/auth/login (OAuth URL generation + state persistence)
- Auth: /api/auth/me (401 without cookie)
- Auth: /api/auth/logout
- OAuth callback invalid state handling
- Protected endpoints all return 401 without session cookie
"""
import os
from urllib.parse import parse_qs, urlparse

import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://minibike-social-beta.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

# Direct mongo client for state verification
MONGO_URL = "mongodb://localhost:27017"
DB_NAME = "engine_db_agent"


@pytest.fixture(scope="module")
def client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def mongo_db():
    cli = MongoClient(MONGO_URL, serverSelectionTimeoutMS=2000)
    yield cli[DB_NAME]
    cli.close()


# ---------- Health ----------
class TestHealth:
    def test_health_ok(self, client):
        r = client.get(f"{API}/health")
        assert r.status_code == 200
        data = r.json()
        assert data == {"ok": True}


# ---------- Auth: login + state persistence ----------
class TestAuthLogin:
    def test_login_returns_valid_google_auth_url(self, client, mongo_db):
        r = client.get(f"{API}/auth/login")
        assert r.status_code == 200
        data = r.json()
        assert "authorization_url" in data
        url = data["authorization_url"]
        assert url.startswith("https://accounts.google.com/")

        parsed = urlparse(url)
        qs = parse_qs(parsed.query)
        # Required scopes
        scopes_str = qs.get("scope", [""])[0]
        assert "https://www.googleapis.com/auth/spreadsheets" in scopes_str
        assert "https://www.googleapis.com/auth/userinfo.email" in scopes_str
        # Client id + redirect
        assert qs.get("client_id"), "client_id missing in auth URL"
        assert "response_type" in qs
        assert qs.get("access_type", [""])[0] == "offline"
        assert qs.get("prompt", [""])[0] == "consent"

        # State should exist in qs and be in mongo
        state = qs.get("state", [""])[0]
        assert state, "state param missing from auth URL"
        rec = mongo_db.oauth_states.find_one({"state": state})
        assert rec is not None, "OAuth state was not persisted to mongo"


# ---------- Auth: me + logout ----------
class TestAuthMeLogout:
    def test_me_without_cookie_returns_401(self, client):
        # use fresh session w/o any cookies
        s = requests.Session()
        r = s.get(f"{API}/auth/me")
        assert r.status_code == 401

    def test_me_with_invalid_cookie_returns_401(self, client):
        s = requests.Session()
        s.cookies.set("edb_session", "garbage.invalid.cookie")
        r = s.get(f"{API}/auth/me")
        assert r.status_code == 401

    def test_logout_returns_ok_and_clears_cookie(self, client):
        s = requests.Session()
        # set a dummy cookie so we can verify delete
        s.cookies.set("edb_session", "dummyvalue")
        r = s.post(f"{API}/auth/logout")
        assert r.status_code == 200
        assert r.json() == {"ok": True}
        # Server should send a Set-Cookie with empty/expired edb_session
        set_cookie = r.headers.get("set-cookie", "")
        assert "edb_session" in set_cookie.lower()


# ---------- OAuth callback invalid state ----------
class TestOAuthCallback:
    def test_callback_invalid_state_redirects_with_error(self, client):
        # Don't follow redirects, just check the 3xx location
        r = requests.get(
            f"{API}/oauth/sheets/callback",
            params={"code": "fake_code", "state": "definitely_not_a_real_state"},
            allow_redirects=False,
        )
        assert r.status_code in (302, 307)
        loc = r.headers.get("location", "")
        assert "error=invalid_state" in loc

    def test_callback_missing_params_returns_422(self, client):
        # FastAPI required Query params => 422 when missing
        r = requests.get(f"{API}/oauth/sheets/callback", allow_redirects=False)
        assert r.status_code == 422


# ---------- Protected endpoints: 401 without cookie ----------
PROTECTED_GET = [
    ("/sheets/tabs", {}),
    ("/sheets/data", {"tab": "Blocks"}),
    ("/approvals", {}),
]

PROTECTED_POST = [
    ("/sheets/connect", {"spreadsheet_id_or_url": "abc"}),
    ("/sheets/write_cell", {"tab": "x", "row_index": 1, "column": "y", "value": "z"}),
    ("/sheets/append", {"tab": "x", "values": ["a"]}),
    ("/ai/chat", {"session_id": "s", "message": "hi"}),
    ("/ai/audit", {"tab_name": "x"}),
    ("/ai/build", {"block": "GX200"}),
    ("/ai/research", {"query": "honda gx200"}),
    ("/approvals", {
        "tab_name": "Blocks",
        "row_index": 1,
        "operation": "update",
        "cell_updates": {"col": "val"},
        "rationale": "test",
    }),
    ("/approvals/some-id/approve", {}),
    ("/approvals/some-id/reject", {}),
]


class TestProtectedEndpointsAuth:
    @pytest.mark.parametrize("path,params", PROTECTED_GET)
    def test_protected_get_requires_auth(self, path, params):
        s = requests.Session()  # no cookies
        r = s.get(f"{API}{path}", params=params)
        assert r.status_code == 401, f"{path} expected 401, got {r.status_code}: {r.text[:200]}"

    @pytest.mark.parametrize("path,body", PROTECTED_POST)
    def test_protected_post_requires_auth(self, path, body):
        s = requests.Session()
        r = s.post(f"{API}{path}", json=body)
        assert r.status_code == 401, f"{path} expected 401, got {r.status_code}: {r.text[:200]}"


# ---------- Server boot sanity: no obvious 500s on public routes ----------
class TestServerSanity:
    def test_no_500_on_health(self, client):
        r = client.get(f"{API}/health")
        assert r.status_code < 500

    def test_no_500_on_login(self, client):
        r = client.get(f"{API}/auth/login")
        assert r.status_code < 500
