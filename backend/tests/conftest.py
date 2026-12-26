"""Shared setup for the sign-in tests.

They run the real server code against a throwaway database on a local MongoDB (TEST_MONGO_URL,
default mongodb://127.0.0.1:27017). All settings are fake, emails are captured instead of sent, and
the settings are forced here so a developer's own backend/.env is never used.
"""
import asyncio
import os
import sys
import uuid
from pathlib import Path

import httpx
import pytest

ADMIN = "owner@example.test"
MONGO = os.environ.get("TEST_MONGO_URL", "mongodb://127.0.0.1:27017")
SETTINGS = {
    "MONGO_URL": MONGO, "DB_NAME": f"tt_test_{uuid.uuid4().hex[:8]}", "ADMIN_EMAIL": ADMIN,
    "GOOGLE_CLIENT_ID": "test-client", "GOOGLE_CLIENT_SECRET": "test-google-secret",
    "OAUTH_REDIRECT_URI": "https://site.test/api/oauth/sheets/callback", "FRONTEND_URL": "https://site.test",
    "SESSION_SECRET": "test-session-secret", "ANTHROPIC_API_KEY": "", "DEFAULT_SHEET_ID": "",
    "CORS_ORIGINS": "https://site.test", "RESEND_API_KEY": "", "EMAIL_FROM": "",
    "LOCAL_EMAIL_MODE": "false", "APP_ENV": "production",
}


class FakeMailer:
    can_send = True
    local_mode = False
    fail = False

    def __init__(self):
        self.sent = []

    async def send_verification(self, to, link):
        if self.fail:
            from mailer import EmailError
            raise EmailError("test failure")
        self.sent.append((to, link))


class Site:
    """The server plus helpers. Every call runs on one event loop, which the database driver needs."""

    def __init__(self, server, loop):
        self.server, self.loop, self.mail = server, loop, FakeMailer()

    def run(self, coro):
        return self.loop.run_until_complete(coro)

    def browser(self):
        return Browser(self)

    @property
    def db(self):
        return self.server.db

    def user(self, email):
        return self.run(self.db.users.find_one({"email": email}))

    def last_token(self):
        return self.mail.sent[-1][1].split("#token=")[1]


class Browser:
    """One visitor with their own cookies."""

    def __init__(self, site):
        self.site = site
        self.http = httpx.AsyncClient(transport=httpx.ASGITransport(app=site.server.app), base_url="https://site.test")

    def get(self, path, **kw):
        return self.site.run(self.http.get(path, **kw))

    def post(self, path, body):
        return self.site.run(self.http.post(path, json=body))


@pytest.fixture(scope="session")
def _server():
    os.environ.update(SETTINGS)
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    import server
    assert server.DB_NAME == SETTINGS["DB_NAME"]
    yield server, loop
    loop.run_until_complete(server.client.drop_database(SETTINGS["DB_NAME"]))
    server.client.close()


@pytest.fixture
def site(_server, monkeypatch):
    server, loop = _server
    s = Site(server, loop)
    monkeypatch.setattr(server, "mailer", s.mail)
    for name in s.run(server.db.list_collection_names()):
        s.run(server.db[name].delete_many({}))
    return s
