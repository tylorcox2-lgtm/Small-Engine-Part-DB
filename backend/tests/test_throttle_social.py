"""
Throttle Link — viewer/social end-to-end backend tests.
Covers: register, verify, login, brute-force lockout, /auth/me, profile CRUD,
profile/browse, follow/unfollow, build save/publish, builds/public, logout.
"""
import os
import time
import uuid
import pytest
import requests

def _load_base_url():
    url = os.environ.get("REACT_APP_BACKEND_URL")
    if not url:
        # Fallback: read /app/frontend/.env
        try:
            with open("/app/frontend/.env") as f:
                for ln in f:
                    if ln.startswith("REACT_APP_BACKEND_URL="):
                        url = ln.split("=", 1)[1].strip().strip('"')
                        break
        except FileNotFoundError:
            pass
    if not url:
        raise RuntimeError("REACT_APP_BACKEND_URL not set")
    return url.rstrip("/")

BASE_URL = _load_base_url()
RIDER_EMAIL = "rider@throttle.test"
RIDER_PASS = "Throttle123!"


def _mongo_db():
    """Connect to the app DB to read verification tokens (register no longer
    leaks them in the response — a security fix — so tests fetch them here)."""
    from pymongo import MongoClient
    mongo_url = db_name = None
    with open("/app/backend/.env") as f:
        for ln in f:
            if ln.startswith("MONGO_URL="):
                mongo_url = ln.split("=", 1)[1].strip().strip('"')
            elif ln.startswith("DB_NAME="):
                db_name = ln.split("=", 1)[1].strip().strip('"')
    return MongoClient(mongo_url)[db_name]


def _verify_email(session, email):
    """Look up the account's verification token in Mongo and hit /auth/verify."""
    doc = _mongo_db().users.find_one({"email": email.lower()})
    token = (doc or {}).get("verification_token")
    assert token, f"no verification_token for {email}"
    vr = session.get(f"{BASE_URL}/api/auth/verify", params={"token": token}, allow_redirects=False)
    assert vr.status_code in (302, 307), f"verify should redirect, got {vr.status_code}"


# ---------- session helpers ----------
def _sess():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def rider():
    """Logged-in rider session (reuses existing verified account)."""
    s = _sess()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": RIDER_EMAIL, "password": RIDER_PASS})
    if r.status_code == 429:
        pytest.skip("rider locked out from previous brute-force test run; rerun in 15min")
    assert r.status_code == 200, f"rider login failed: {r.status_code} {r.text}"
    data = r.json()
    assert data["ok"] is True
    assert data["role"] == "viewer"
    assert "edb_session" in s.cookies, "session cookie not set"
    return s


@pytest.fixture(scope="module")
def second_user():
    """Register a second viewer to follow (registration logs in instantly now)."""
    s = _sess()
    email = f"TEST_peer_{uuid.uuid4().hex[:8]}@throttle.test"
    pw = "PeerPass123!"
    r = s.post(f"{BASE_URL}/api/auth/register", json={"email": email, "password": pw, "name": "Peer Rider"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] is True
    assert "edb_session" in s.cookies, "register should set a session cookie (instant login)"
    return {"session": s, "email": email, "user_id": body["user_id"]}


# ---------- health ----------
class TestHealth:
    def test_health(self):
        r = requests.get(f"{BASE_URL}/api/health")
        assert r.status_code == 200
        assert r.json().get("ok") is True or r.json().get("status") == "ok"


# ---------- auth ----------
class TestAuth:
    def test_register_logs_in_instantly(self):
        # Google login removed: registration creates a verified account and logs in immediately.
        s = _sess()
        email = f"test_instant_{uuid.uuid4().hex[:8]}@throttle.test"
        pw = "Instant123!"
        r = s.post(f"{BASE_URL}/api/auth/register", json={"email": email, "password": pw})
        assert r.status_code == 200, r.text
        assert r.json()["ok"] is True
        assert "edb_session" in s.cookies, "register should set a session cookie"
        # session works right away
        me = s.get(f"{BASE_URL}/api/auth/me")
        assert me.status_code == 200 and me.json()["email"] == email
        # and a fresh login also works (no verification needed)
        lr = _sess().post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": pw})
        assert lr.status_code == 200, f"login should succeed immediately, got {lr.status_code} {lr.text}"

    def test_register_short_password(self):
        s = _sess()
        r = s.post(f"{BASE_URL}/api/auth/register", json={"email": f"TEST_{uuid.uuid4().hex[:6]}@x.com", "password": "short"})
        assert r.status_code == 400

    def test_register_invalid_email(self):
        s = _sess()
        r = s.post(f"{BASE_URL}/api/auth/register", json={"email": "not-an-email", "password": "longenough1"})
        assert r.status_code == 400

    def test_brute_force_lockout(self):
        # Use a throwaway account so we don't lock rider
        s = _sess()
        email = f"TEST_bf_{uuid.uuid4().hex[:8]}@throttle.test"
        pw = "BfPass123!"
        reg = s.post(f"{BASE_URL}/api/auth/register", json={"email": email, "password": pw})
        assert reg.status_code == 200
        # 5 failed attempts
        last = None
        for _ in range(6):
            last = s.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": "wrongpass"})
        assert last.status_code == 429, f"expected 429 after 5 fails, got {last.status_code}"

    def test_auth_me_unauthenticated(self):
        r = requests.get(f"{BASE_URL}/api/auth/me")
        assert r.status_code in (401, 403)

    def test_auth_me_authenticated(self, rider):
        r = rider.get(f"{BASE_URL}/api/auth/me")
        assert r.status_code == 200
        data = r.json()
        assert data["email"] == RIDER_EMAIL
        assert data["role"] == "viewer"

    def test_logout(self):
        s = _sess()
        r = s.post(f"{BASE_URL}/api/auth/login", json={"email": RIDER_EMAIL, "password": RIDER_PASS})
        if r.status_code != 200:
            pytest.skip("login failed for logout test")
        lr = s.post(f"{BASE_URL}/api/auth/logout")
        assert lr.status_code == 200
        me = s.get(f"{BASE_URL}/api/auth/me")
        assert me.status_code in (401, 403)


# ---------- profile + browse ----------
class TestProfile:
    def test_get_profile_me(self, rider):
        r = rider.get(f"{BASE_URL}/api/profile/me")
        assert r.status_code == 200
        d = r.json()
        assert d["email"] == RIDER_EMAIL
        assert "role" in d

    def test_update_profile_persists(self, rider):
        payload = {
            "display_name": "Rider Test",
            "bio": "Throttle Link e2e",
            "city": "Austin",
            "state": "TX",
            "country": "US",
            "engine_types": ["Predator 212", "GX200"],
            "vehicles": ["mini bike", "go-kart"],
            "skill_level": "intermediate",
            "riding_styles": ["drag", "trail"],
            "social_links": {"youtube": "https://yt/x"},
        }
        r = rider.put(f"{BASE_URL}/api/profile/me", json=payload)
        assert r.status_code == 200, r.text
        assert r.json()["ok"] is True
        # GET to verify persistence
        g = rider.get(f"{BASE_URL}/api/profile/me")
        assert g.status_code == 200
        d = g.json()
        assert d["display_name"] == "Rider Test"
        assert d["city"] == "Austin"
        assert "Predator 212" in d["engine_types"]
        assert d["skill_level"] == "intermediate"
        assert "drag" in d["riding_styles"]

    def test_profile_browse_route_not_shadowed(self, rider):
        """Regression: /api/profile/browse must not be captured by /api/profile/{uid}."""
        r = rider.get(f"{BASE_URL}/api/profile/browse")
        assert r.status_code == 200, f"profile/browse failed: {r.status_code} {r.text}"
        data = r.json()
        assert "items" in data
        assert isinstance(data["items"], list)

    def test_profile_public_by_uid(self, rider, second_user):
        r = rider.get(f"{BASE_URL}/api/profile/{second_user['user_id']}")
        assert r.status_code == 200
        d = r.json()
        assert d["user_id"] == second_user["user_id"]
        assert "is_following" in d
        assert "followers_count" in d


# ---------- follow / unfollow ----------
class TestFollow:
    def test_follow_then_unfollow(self, rider, second_user):
        uid = second_user["user_id"]
        # Follow
        r = rider.post(f"{BASE_URL}/api/follow/{uid}")
        assert r.status_code == 200, r.text
        # Verify follower count via public profile
        p = rider.get(f"{BASE_URL}/api/profile/{uid}").json()
        assert p["is_following"] is True
        assert p["followers_count"] >= 1
        # Unfollow
        d = rider.delete(f"{BASE_URL}/api/follow/{uid}")
        assert d.status_code == 200
        p2 = rider.get(f"{BASE_URL}/api/profile/{uid}").json()
        assert p2["is_following"] is False

    def test_cannot_follow_self(self, rider):
        me = rider.get(f"{BASE_URL}/api/auth/me").json()
        r = rider.post(f"{BASE_URL}/api/follow/{me['user_id']}")
        assert r.status_code == 400


# ---------- builds / publish ----------
class TestBuilds:
    @pytest.fixture(scope="class")
    def created_build(self, rider):
        payload = {
            "name": f"TEST_Build_{uuid.uuid4().hex[:6]}",
            "spec": {"engine": "Predator 212", "intake": "stock"},
            "estimate": {"hp": 13, "torque": 8.1, "cost": 120},
        }
        r = rider.post(f"{BASE_URL}/api/user_builds", json=payload)
        assert r.status_code == 200, r.text
        bid = r.json()["id"]
        yield {"bid": bid, "name": payload["name"]}
        # cleanup
        rider.delete(f"{BASE_URL}/api/user_builds/{bid}")

    def test_list_my_builds(self, rider, created_build):
        r = rider.get(f"{BASE_URL}/api/user_builds")
        assert r.status_code == 200
        names = [b["name"] for b in r.json()["items"]]
        assert created_build["name"] in names

    def test_publish_build_appears_in_public(self, rider, created_build):
        # Mark public
        r = rider.patch(
            f"{BASE_URL}/api/user_builds/{created_build['bid']}",
            json={"public": True, "description": "e2e public build"},
        )
        assert r.status_code == 200, r.text
        # Public listing should include it
        time.sleep(0.3)
        pl = rider.get(f"{BASE_URL}/api/builds/public")
        assert pl.status_code == 200, pl.text
        items = pl.json()["items"]
        ids = [b["id"] for b in items]
        assert created_build["bid"] in ids
        for b in items:
            if b["id"] == created_build["bid"]:
                assert b["public"] is True
                assert "author" in b
                assert b["author"]["user_id"]
                break

    def test_get_public_build_by_id(self, rider, created_build):
        # ensure public
        rider.patch(f"{BASE_URL}/api/user_builds/{created_build['bid']}", json={"public": True})
        r = rider.get(f"{BASE_URL}/api/builds/{created_build['bid']}")
        assert r.status_code == 200
        d = r.json()
        assert d["id"] == created_build["bid"]
        assert d["is_owner"] is True

    def test_get_user_public_builds(self, rider, created_build):
        me = rider.get(f"{BASE_URL}/api/auth/me").json()
        r = rider.get(f"{BASE_URL}/api/users/{me['user_id']}/builds")
        assert r.status_code == 200
        assert any(b["id"] == created_build["bid"] for b in r.json()["items"])
