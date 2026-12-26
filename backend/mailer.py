"""Sends TorqueTutor's sign-up verification emails through Resend (https://resend.com).

Two modes, chosen from the environment when the server starts:

- Normal: RESEND_API_KEY and EMAIL_FROM are both set. If either is missing, `can_send` is False and
  server.py refuses password sign-ups instead of creating accounts nobody can verify.
- Local testing: LOCAL_EMAIL_MODE=true prints each email in the back end's log and sends nothing.
  It needs APP_ENV=development AND a localhost FRONTEND_URL and OAUTH_REDIRECT_URI. Otherwise the
  server refuses to start, so the switch can't expose verification links on a real site.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Mapping
from urllib.parse import urlparse

import httpx

logger = logging.getLogger("engine_db_agent.mailer")

RESEND_URL = "https://api.resend.com/emails"
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


class EmailError(RuntimeError):
    """The email was not accepted for delivery. Never contains the link or the API key."""


def _is_local(url: str) -> bool:
    return (urlparse(url).hostname or "") in LOCAL_HOSTS


@dataclass(frozen=True)
class Mailer:
    api_key: str = ""
    sender: str = ""
    local_mode: bool = False

    @classmethod
    def from_env(cls, env: Mapping[str, str]) -> "Mailer":
        local_mode = env.get("LOCAL_EMAIL_MODE", "").strip().lower() in {"1", "true", "yes", "on"}
        if local_mode:
            if env.get("APP_ENV", "production").strip().lower() != "development":
                raise RuntimeError("LOCAL_EMAIL_MODE is for local testing only: it needs APP_ENV=development")
            if not (_is_local(env.get("FRONTEND_URL", "")) and _is_local(env.get("OAUTH_REDIRECT_URI", ""))):
                raise RuntimeError(
                    "LOCAL_EMAIL_MODE is for local testing only: FRONTEND_URL and OAUTH_REDIRECT_URI must be localhost"
                )
        return cls(
            api_key=env.get("RESEND_API_KEY", "").strip(),
            sender=env.get("EMAIL_FROM", "").strip(),
            local_mode=local_mode,
        )

    @property
    def can_send(self) -> bool:
        return self.local_mode or bool(self.api_key and self.sender)

    async def send_verification(self, to: str, link: str) -> None:
        subject = "Confirm your TorqueTutor account"
        text = (
            "Someone signed up for TorqueTutor with this email address.\n\n"
            f"If it was you, open this link and enter the password you chose:\n{link}\n\n"
            "The link works once and expires in 48 hours.\n"
            "If it wasn't you, ignore this email and the account stays locked."
        )
        if self.local_mode:
            logger.warning("LOCAL_EMAIL_MODE: not sent. To: %s | %s\n%s", to, subject, text)
            return
        if not self.can_send:
            raise EmailError("email is not configured")
        try:
            async with httpx.AsyncClient(timeout=15) as http:
                resp = await http.post(
                    RESEND_URL,
                    headers={"Authorization": f"Bearer {self.api_key}"},
                    json={"from": self.sender, "to": [to], "subject": subject, "text": text},
                )
        except httpx.HTTPError as exc:
            raise EmailError(f"could not reach Resend ({type(exc).__name__})") from None
        if resp.status_code >= 300:
            raise EmailError(f"Resend refused the email (HTTP {resp.status_code})")
