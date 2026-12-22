"""Claude calls for TorqueTutor through Anthropic's official library.

Replaces Emergent's `emergentintegrations` package (which billed AI use to the Emergent Universal
Key). The class and method names match the old ones, so server.py's AI features did not change:

    chat = LlmChat(api_key=..., session_id=..., system_message=...).with_model("anthropic", MODEL)
    text = await chat.send_message(UserMessage(text="..."))

Like before, one LlmChat object remembers its own back-and-forth; a new object starts fresh.
Out-of-credit errors contain "budget_exceeded" so the existing error handling still works.
"""
from __future__ import annotations

import os
from dataclasses import dataclass

from anthropic import APIStatusError, AsyncAnthropic

DEFAULT_MAX_TOKENS = int(os.environ.get("LLM_MAX_TOKENS", "8192"))
_clients: dict[str, AsyncAnthropic] = {}


@dataclass
class UserMessage:
    text: str


def _client(api_key: str) -> AsyncAnthropic:
    if api_key not in _clients:
        _clients[api_key] = AsyncAnthropic(api_key=api_key, max_retries=3, timeout=180.0)
    return _clients[api_key]


class LlmChat:
    def __init__(self, api_key: str, session_id: str, system_message: str = ""):
        if not api_key:
            raise RuntimeError("ANTHROPIC_API_KEY is not set")
        self.api_key = api_key
        self.session_id = session_id
        self.system_message = system_message
        self.model = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
        self.max_tokens = DEFAULT_MAX_TOKENS
        self.history: list[dict] = []

    def with_model(self, provider: str, model: str) -> "LlmChat":
        if provider != "anthropic":
            raise ValueError(f"only Anthropic models are supported, not '{provider}'")
        self.model = model
        return self

    async def send_message(self, message: UserMessage) -> str:
        messages = self.history + [{"role": "user", "content": message.text}]
        kwargs = {"model": self.model, "max_tokens": self.max_tokens, "messages": messages}
        if self.system_message:
            kwargs["system"] = self.system_message
        try:
            resp = await _client(self.api_key).messages.create(**kwargs)
        except APIStatusError as exc:
            text = str(exc)
            if "credit balance" in text.lower() or exc.status_code == 402:
                raise RuntimeError(f"budget_exceeded: {text[:200]}") from exc
            raise
        reply = "".join(block.text for block in resp.content if getattr(block, "type", "") == "text")
        self.history = messages + [{"role": "assistant", "content": reply}]
        return reply
