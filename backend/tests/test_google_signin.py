"""Google sign-in with this site's own Google client.

Google's own library runs for real. Only Google's two servers are replaced: a small local web server
plays the token endpoint, and the profile lookup is answered in memory. Both record what they were
asked, which shows no other company (such as Emergent) is involved.
"""
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

import httpx
import pytest

ADMIN = "owner@example.test"
RIDER = "rider@example.test"


@pytest.fixture
def google(site, monkeypatch):
    state = SimpleNamespace(email=ADMIN, verified=True, token_requests=[], profile_urls=[])

    class TokenEndpoint(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers["content-length"])).decode()
            state.token_requests.append({k: v[0] for k, v in parse_qs(body).items()})
            reply = json.dumps({
                "access_token": "fake-access", "refresh_token": "fake-refresh", "token_type": "Bearer",
                "expires_in": 3600, "scope": " ".join(site.server.SCOPES),
            }).encode()
            self.send_response(200)
            self.send_header("content-type", "application/json")
            self.end_headers()
            self.wfile.write(reply)

        def log_message(self, *args):
            pass

    web = HTTPServer(("127.0.0.1", 0), TokenEndpoint)
    threading.Thread(target=web.serve_forever, daemon=True).start()
    monkeypatch.setenv("OAUTHLIB_INSECURE_TRANSPORT", "1")  # the stand-in has no HTTPS
    real_flow = site.server._flow

    def flow(**kw):
        f = real_flow(**kw)
        assert f.client_config["token_uri"] == "https://oauth2.googleapis.com/token"
        f.client_config["token_uri"] = f"http://127.0.0.1:{web.server_port}/token"
        return f

    def profile(request):
        state.profile_urls.append(str(request.url))
        assert request.headers["authorization"] == "Bearer fake-access"
        return httpx.Response(200, json={"email": state.email, "verified_email": state.verified, "name": "Test"})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(site.server, "_flow", flow)
    monkeypatch.setattr(site.server, "httpx", SimpleNamespace(
        AsyncClient=lambda **k: real_client(transport=httpx.MockTransport(profile))))

    def sign_in(browser, email=ADMIN):
        state.email = email
        url = browser.get("/api/auth/login").json()["authorization_url"]
        query = {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}
        r = browser.get("/api/oauth/sheets/callback", params={"code": "fake-code", "state": query["state"]})
        return url, query, r

    state.sign_in = sign_in
    yield state
    web.shutdown()
    web.server_close()


def squat(site, email=ADMIN, **extra):
    """An account made by a stranger with someone else's address."""
    s = site.server
    site.run(site.db.users.insert_one({
        "user_id": "squatted", "email": email, "auth_provider": "password", "role": "admin",
        "password_hash": s.hash_password("stranger-pass"), "email_verified": False, **extra,
    }))


def test_whole_sign_in_uses_only_google_and_our_own_client(site, google):
    b = site.browser()
    url, query, r = google.sign_in(b)
    assert urlparse(url).hostname == "accounts.google.com"
    assert query["client_id"] == "test-client"
    assert query["redirect_uri"] == "https://site.test/api/oauth/sheets/callback"
    sent = google.token_requests[0]
    assert sent["code"] == "fake-code" and sent["code_verifier"]
    assert google.profile_urls == ["https://www.googleapis.com/oauth2/v2/userinfo"]
    assert r.headers["location"] == "https://site.test/dashboard"
    me = b.get("/api/auth/me").json()
    assert me["email"] == ADMIN and me["role"] == "admin"


def test_state_works_once(site, google):
    b = site.browser()
    _, query, _ = google.sign_in(b)
    r = b.get("/api/oauth/sheets/callback", params={"code": "fake-code", "state": query["state"]})
    assert "error=invalid_state" in r.headers["location"]


def test_unverified_google_email_is_refused(site, google):
    google.verified = False
    b = site.browser()
    _, _, r = google.sign_in(b)
    assert "google_email_not_verified" in r.headers["location"]
    assert b.get("/api/auth/me").status_code == 401 and site.user(ADMIN) is None


@pytest.mark.parametrize("already_verified_the_old_way", [False, True])
def test_strangers_password_and_sessions_end_when_owner_signs_in(site, google, already_verified_the_old_way):
    squat(site, email_verified=already_verified_the_old_way)
    s = site.server
    strangers = []
    for cookie in ({"uid": "squatted"}, {"uid": "squatted", "sv": 0, "via": "password"}, {"uid": "squatted", "sv": 0, "via": "google"}):
        b = site.browser()
        b.http.cookies.set(s.SESSION_COOKIE, s.signer.dumps(cookie))
        strangers.append(b)

    owner = site.browser()
    google.sign_in(owner)

    assert owner.get("/api/auth/me").json()["role"] == "admin"
    assert "password_hash" not in site.user(ADMIN)
    r = site.browser().post("/api/auth/login", {"email": ADMIN, "password": "stranger-pass"})
    assert r.status_code == 401
    assert [b.get("/api/auth/me").status_code for b in strangers] == [401, 401, 401]


def test_pending_link_dies_when_owner_signs_in(site, google):
    cred = {"email": RIDER, "password": "stranger-pass"}
    site.browser().post("/api/auth/register", cred)
    google.sign_in(site.browser(), RIDER)
    r = site.browser().post("/api/auth/verify", {"token": site.last_token(), "password": "stranger-pass"})
    assert r.status_code == 400


def test_confirmed_password_account_keeps_working(site, google):
    cred = {"email": RIDER, "password": "rider-password"}
    b = site.browser()
    b.post("/api/auth/register", cred)
    b.post("/api/auth/verify", {"token": site.last_token(), "password": cred["password"]})
    assert b.post("/api/auth/login", cred).status_code == 200
    google.sign_in(site.browser(), RIDER)
    assert b.get("/api/auth/me").status_code == 200
    assert site.browser().post("/api/auth/login", cred).status_code == 200


def test_capital_letters_do_not_make_a_second_account(site, google):
    site.run(site.db.users.insert_one({"user_id": "u1", "email": "Rider@Example.test", "auth_provider": "google"}))
    google.sign_in(site.browser(), "Rider@Example.test")
    assert site.run(site.db.users.count_documents({})) == 1
    assert site.user(RIDER)["user_id"] == "u1"


# ---- Admin access ----
ADMIN_ONLY = "/api/suggestions"


def test_admin_through_google(site, google):
    b = site.browser()
    google.sign_in(b)
    assert b.get(ADMIN_ONLY).status_code == 200


def test_other_google_accounts_are_viewers(site, google):
    b = site.browser()
    google.sign_in(b, RIDER)
    assert b.get("/api/auth/me").json()["role"] == "viewer"
    assert b.get(ADMIN_ONLY).status_code == 403


def test_admin_address_cannot_sign_up_with_a_password(site):
    r = site.browser().post("/api/auth/register", {"email": " Owner@Example.test ", "password": "stranger-pass"})
    assert r.status_code == 400 and site.user(ADMIN) is None and site.mail.sent == []


def test_password_sign_in_is_never_admin(site):
    squat(site, email_verified=True, verified_via="email", auth_provider="google")
    b = site.browser()
    r = b.post("/api/auth/login", {"email": ADMIN, "password": "stranger-pass"})
    assert r.status_code == 200 and r.json()["role"] == "viewer"
    assert b.get("/api/auth/me").json()["role"] == "viewer"
    assert b.get(ADMIN_ONLY).status_code == 403


def test_changing_admin_email_removes_the_old_admin(site, google, monkeypatch):
    b = site.browser()
    google.sign_in(b)
    monkeypatch.setattr(site.server, "ADMIN_EMAIL", "new-owner@example.test")
    assert b.get(ADMIN_ONLY).status_code == 403


def test_saved_admin_role_is_ignored(site, google):
    b = site.browser()
    google.sign_in(b, RIDER)
    site.run(site.db.users.update_one({"email": RIDER}, {"$set": {"role": "admin"}}))
    assert b.get(ADMIN_ONLY).status_code == 403


def test_no_admin_when_admin_email_is_blank(site, google, monkeypatch):
    monkeypatch.setattr(site.server, "ADMIN_EMAIL", "")
    b = site.browser()
    google.sign_in(b)
    assert b.get(ADMIN_ONLY).status_code == 403


def test_viewers_do_not_read_data_from_a_squatted_admin_account(site):
    squat(site)
    assert site.run(site.server.data_owner_id({"user_id": "me", "role": "viewer"})) == "me"
