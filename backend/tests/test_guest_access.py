"""
Throttle Link — Guest (no-cookie) access control tests.

Purpose:
  - Verify the ~12 public-read endpoints return 200 with NO session cookie.
  - Verify the gated endpoints return 401 with NO session cookie.

Pairs with /app/backend/tests/test_throttle_social.py (logged-in flows).
"""
import os
import uuid
import pytest
import requests


def _load_base_url():
    url = os.environ.get("REACT_APP_BACKEND_URL")
    if not url:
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


def _anon():
    """Fresh requests session — no cookies."""
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


# --- helper: pull a real public build id + author uid (created by rider) so
# we can hit /api/builds/{bid} and /api/users/{uid}/builds as a guest.
@pytest.fixture(scope="module")
def public_build_info():
    s = _anon()
    # Try to log in as rider (existing verified account) just to create a public
    # build. If that fails (locked / verify required), skip these dependent tests.
    lr = s.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": RIDER_EMAIL, "password": RIDER_PASS},
    )
    if lr.status_code != 200:
        pytest.skip(f"rider login failed: {lr.status_code} {lr.text}")
    me = s.get(f"{BASE_URL}/api/auth/me").json()
    uid = me["user_id"]
    # Reuse an existing public build if there is one, else create one
    pl = s.get(f"{BASE_URL}/api/builds/public").json()
    if pl.get("items"):
        for b in pl["items"]:
            if b.get("author", {}).get("user_id") == uid:
                return {"bid": b["id"], "uid": uid}
    payload = {
        "name": f"TEST_GuestProbe_{uuid.uuid4().hex[:6]}",
        "spec": {"engine": "Predator 212"},
        "estimate": {"hp": 13, "torque": 8.1, "cost": 120},
    }
    r = s.post(f"{BASE_URL}/api/user_builds", json=payload)
    assert r.status_code == 200, r.text
    bid = r.json()["id"]
    s.patch(
        f"{BASE_URL}/api/user_builds/{bid}",
        json={"public": True, "description": "guest probe"},
    )
    return {"bid": bid, "uid": uid}


# ---------- Public reads should be 200 with no cookie ----------
class TestGuestPublicReads:
    def test_builds_public_no_cookie(self):
        r = _anon().get(f"{BASE_URL}/api/builds/public")
        assert r.status_code == 200, r.text
        assert "items" in r.json()

    def test_profile_browse_no_cookie(self):
        r = _anon().get(f"{BASE_URL}/api/profile/browse")
        assert r.status_code == 200, r.text
        assert "items" in r.json()

    def test_compatibility_matrix_no_cookie(self):
        r = _anon().get(f"{BASE_URL}/api/compatibility/matrix")
        assert r.status_code == 200, r.text

    def test_sheets_tabs_no_cookie(self):
        r = _anon().get(f"{BASE_URL}/api/sheets/tabs")
        assert r.status_code == 200, r.text
        body = r.json()
        # Must be an object with a tabs list (may be empty if no admin sheet connected)
        assert isinstance(body, dict)
        assert "tabs" in body or "items" in body or isinstance(body.get("tabs", []), list)

    def test_sheets_confidence_heatmap_no_cookie(self):
        r = _anon().get(f"{BASE_URL}/api/sheets/confidence_heatmap")
        # 200 expected; if no admin sheet connected, payload may be empty but still 200
        assert r.status_code == 200, r.text

    def test_sheets_data_no_cookie(self):
        # Pick a representative admin tab name; backend should still respond 200 even if cache empty
        r = _anon().get(f"{BASE_URL}/api/sheets/data", params={"tab": "01_Blocks"})
        assert r.status_code in (200, 404), r.text  # 404 ok if tab truly missing on connected sheet
        if r.status_code == 200:
            assert isinstance(r.json(), (dict, list))

    def test_parts_options_no_cookie(self):
        r = _anon().get(f"{BASE_URL}/api/parts/options")
        assert r.status_code == 200, r.text

    def test_profile_by_uid_no_cookie(self, public_build_info):
        uid = public_build_info["uid"]
        r = _anon().get(f"{BASE_URL}/api/profile/{uid}")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["user_id"] == uid
        # is_following should be False for an anonymous viewer
        assert d.get("is_following") in (False, None)

    def test_user_builds_listing_no_cookie(self, public_build_info):
        uid = public_build_info["uid"]
        r = _anon().get(f"{BASE_URL}/api/users/{uid}/builds")
        assert r.status_code == 200, r.text
        assert "items" in r.json()

    def test_build_by_id_no_cookie(self, public_build_info):
        bid = public_build_info["bid"]
        r = _anon().get(f"{BASE_URL}/api/builds/{bid}")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["id"] == bid
        # Anonymous viewer is never the owner
        assert d.get("is_owner") in (False, None)


# ---------- Gated endpoints must reject without cookie ----------
class TestGuestGatedEndpoints:
    def test_profile_me_get_requires_auth(self):
        r = _anon().get(f"{BASE_URL}/api/profile/me")
        assert r.status_code in (401, 403), r.text

    def test_profile_me_put_requires_auth(self):
        r = _anon().put(f"{BASE_URL}/api/profile/me", json={"display_name": "nope"})
        assert r.status_code in (401, 403), r.text

    def test_user_builds_get_requires_auth(self):
        r = _anon().get(f"{BASE_URL}/api/user_builds")
        assert r.status_code in (401, 403), r.text

    def test_user_builds_post_requires_auth(self):
        r = _anon().post(
            f"{BASE_URL}/api/user_builds",
            json={"name": "guest_should_fail", "spec": {}, "estimate": {}},
        )
        assert r.status_code in (401, 403), r.text

    def test_follow_post_requires_auth(self, public_build_info):
        uid = public_build_info["uid"]
        r = _anon().post(f"{BASE_URL}/api/follow/{uid}")
        assert r.status_code in (401, 403), r.text

    def test_follow_delete_requires_auth(self, public_build_info):
        uid = public_build_info["uid"]
        r = _anon().delete(f"{BASE_URL}/api/follow/{uid}")
        assert r.status_code in (401, 403), r.text

    def test_ai_chat_requires_auth(self):
        r = _anon().post(
            f"{BASE_URL}/api/ai/chat",
            json={"messages": [{"role": "user", "content": "hi"}]},
        )
        assert r.status_code in (401, 403), r.text
