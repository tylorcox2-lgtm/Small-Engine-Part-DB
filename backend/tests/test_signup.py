"""Password sign-up: the verification link only ever goes out by email."""
import json
from datetime import timedelta

EMAIL = "rider@example.test"
CRED = {"email": EMAIL, "password": "rider-password"}


def signup(site, cred=CRED):
    r = site.browser().post("/api/auth/register", cred)
    assert r.status_code == 200, r.text
    return r


def verify(site, token, password=CRED["password"]):
    return site.browser().post("/api/auth/verify", {"token": token, "password": password})


def login(site, cred=CRED):
    return site.browser().post("/api/auth/login", cred)


def everything_in_db(site):
    out = []
    for name in site.run(site.db.list_collection_names()):
        out += site.run(site.db[name].find({}, {"_id": 0}).to_list(None))
    return json.dumps(out, default=str)


def allow_resend_now(site):
    old = site.server.iso(site.server.now_utc() - timedelta(minutes=5))
    site.run(site.db.users.update_one({"email": EMAIL}, {"$set": {"verification_sent_at": [old]}}))


def test_link_is_emailed_and_appears_nowhere_else(site, caplog):
    caplog.set_level("DEBUG")
    r = signup(site)
    allow_resend_now(site)
    first = site.last_token()
    r2 = site.browser().post("/api/auth/resend_verification", {"email": EMAIL})
    assert [to for to, _ in site.mail.sent] == [EMAIL, EMAIL]
    for token in (first, site.last_token()):
        assert token not in r.text + r2.text
        assert token not in caplog.text
        assert token not in everything_in_db(site)
    assert "verify_link" not in r.text + r2.text


def test_full_signup(site):
    signup(site)
    assert login(site).status_code == 403
    assert verify(site, site.last_token()).status_code == 200
    r = login(site)
    assert r.status_code == 200 and r.json()["role"] == "viewer"


def test_link_works_once(site):
    signup(site)
    assert verify(site, site.last_token()).status_code == 200
    assert verify(site, site.last_token()).status_code == 400


def test_expired_link(site):
    signup(site)
    past = site.server.iso(site.server.now_utc() - timedelta(seconds=1))
    site.run(site.db.users.update_one({"email": EMAIL}, {"$set": {"verification_expires": past}}))
    r = verify(site, site.last_token())
    assert r.status_code == 400 and "expired" in r.text
    assert login(site).status_code == 403


def test_inbox_owner_cannot_activate_a_strangers_signup(site):
    signup(site)
    assert verify(site, site.last_token(), "not-the-password").status_code == 400
    assert login(site).status_code == 403


def test_old_get_link_no_longer_verifies(site):
    signup(site)
    assert site.browser().get("/api/auth/verify", params={"token": site.last_token()}).status_code == 405


def test_signup_refused_without_email_setup(site):
    site.mail.can_send = False
    assert site.browser().post("/api/auth/register", CRED).status_code == 503
    assert site.user(EMAIL) is None


def test_failed_email_leaves_no_account(site):
    site.mail.fail = True
    assert site.browser().post("/api/auth/register", CRED).status_code == 502
    assert site.user(EMAIL) is None
    site.mail.fail = False
    signup(site)


def test_resend_reply_is_the_same_for_everyone(site):
    signup(site)
    b = site.browser()
    replies = [b.post("/api/auth/resend_verification", {"email": e}) for e in (EMAIL, "nobody@example.test")]
    assert replies[0].status_code == replies[1].status_code == 200
    assert replies[0].text == replies[1].text


def test_resend_replaces_link_and_has_a_cooldown(site):
    signup(site)
    first = site.last_token()
    b = site.browser()
    b.post("/api/auth/resend_verification", {"email": EMAIL})
    assert len(site.mail.sent) == 1  # too soon
    allow_resend_now(site)
    b.post("/api/auth/resend_verification", {"email": EMAIL})
    assert len(site.mail.sent) == 2
    assert verify(site, first).status_code == 400
    assert verify(site, site.last_token()).status_code == 200


def test_resend_daily_limit(site):
    signup(site)
    old = [site.server.iso(site.server.now_utc() - timedelta(hours=h)) for h in (5, 4, 3, 2, 1)]
    site.run(site.db.users.update_one({"email": EMAIL}, {"$set": {"verification_sent_at": old}}))
    site.browser().post("/api/auth/resend_verification", {"email": EMAIL})
    assert len(site.mail.sent) == 1


def test_accounts_verified_the_old_way_must_verify_again(site):
    s = site.server
    site.run(site.db.users.insert_one({
        "user_id": "old", "email": EMAIL, "auth_provider": "password", "role": "viewer",
        "password_hash": s.hash_password(CRED["password"]), "email_verified": True,
    }))
    b = site.browser()
    b.http.cookies.set(s.SESSION_COOKIE, s.signer.dumps({"uid": "old"}))
    assert b.get("/api/auth/me").status_code == 401  # an old session ends too
    assert login(site).status_code == 403
    b.post("/api/auth/resend_verification", {"email": EMAIL})
    assert verify(site, site.last_token()).status_code == 200
    assert login(site).status_code == 200
