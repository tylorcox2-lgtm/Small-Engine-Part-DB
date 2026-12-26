"""Email sender: configuration rules and the Resend request. Nothing here leaves this computer."""
import asyncio
import json
import sys
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import mailer  # noqa: E402

LOCAL = {
    "LOCAL_EMAIL_MODE": "true",
    "APP_ENV": "development",
    "FRONTEND_URL": "http://localhost",
    "OAUTH_REDIRECT_URI": "http://localhost/api/oauth/sheets/callback",
}
LINK = "https://site.test/verify#token=abc"


def fake_resend(monkeypatch, handler):
    real = httpx.AsyncClient
    monkeypatch.setattr(mailer.httpx, "AsyncClient", lambda **k: real(transport=httpx.MockTransport(handler)))


def test_off_by_default():
    m = mailer.Mailer.from_env({})
    assert not m.local_mode and not m.can_send


@pytest.mark.parametrize("missing", ["RESEND_API_KEY", "EMAIL_FROM"])
def test_needs_both_key_and_sender(missing):
    env = {"RESEND_API_KEY": "k", "EMAIL_FROM": "a@site.test"}
    assert mailer.Mailer.from_env(env).can_send
    assert not mailer.Mailer.from_env({**env, missing: ""}).can_send


def test_local_mode_allowed_on_localhost():
    assert mailer.Mailer.from_env(LOCAL).local_mode


@pytest.mark.parametrize("change", [
    {"APP_ENV": "production"},
    {"APP_ENV": ""},
    {"FRONTEND_URL": "https://torquetutor.org"},
    {"FRONTEND_URL": "http://localhost.evil.test"},
    {"OAUTH_REDIRECT_URI": "https://torquetutor.org/api/oauth/sheets/callback"},
])
def test_local_mode_refuses_anything_else(change):
    with pytest.raises(RuntimeError):
        mailer.Mailer.from_env({**LOCAL, **change})


def test_local_mode_refuses_when_app_env_is_missing():
    env = {k: v for k, v in LOCAL.items() if k != "APP_ENV"}
    with pytest.raises(RuntimeError):
        mailer.Mailer.from_env(env)


def test_sends_through_resend(monkeypatch):
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json={"id": "1"})

    fake_resend(monkeypatch, handler)
    asyncio.run(mailer.Mailer("test-key", "TorqueTutor <a@site.test>").send_verification("b@site.test", LINK))
    body = json.loads(seen[0].content)
    assert str(seen[0].url) == mailer.RESEND_URL
    assert seen[0].headers["authorization"] == "Bearer test-key"
    assert body["to"] == ["b@site.test"] and LINK in body["text"]


def test_failure_hides_key_and_link(monkeypatch, caplog):
    fake_resend(monkeypatch, lambda r: httpx.Response(403, json={"message": "no"}))
    with pytest.raises(mailer.EmailError) as err:
        asyncio.run(mailer.Mailer("test-key", "a@site.test").send_verification("b@site.test", LINK))
    assert "test-key" not in str(err.value) + caplog.text
    assert LINK not in str(err.value) + caplog.text
