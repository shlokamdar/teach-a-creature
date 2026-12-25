"""The only file that talks to Sarvam. The API key never leaves this module."""
import json
import os
import re
import time
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from sarvamai import SarvamAI
from sarvamai.core.api_error import ApiError

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

CHAT_MODEL = "sarvam-105b"
RETRY_CODES = {429, 500, 502, 503, 504}


class SarvamError(Exception):
    """Carries a message that is safe to show to the learner."""


@lru_cache(maxsize=1)
def client() -> SarvamAI:
    key = (os.getenv("SARVAM_API_KEY") or "").strip()
    if not key:
        raise SarvamError("The server has no API key. Add SARVAM_API_KEY to .env and restart.")
    return SarvamAI(api_subscription_key=key, timeout=45, follow_redirects=False)


def _friendly(code) -> str:
    if code == 402:
        return "The Sarvam credits have run out."
    if code in (401, 403):
        return "Sarvam rejected the API key. Check .env and restart the server."
    if code == 429:
        return "Too many requests right now. Wait a minute and try again."
    return "Sarvam could not answer that one. Please try again."


def _with_retry(fn):
    """Try once, wait a moment, then try once more if the failure looks temporary."""
    for attempt in (1, 2):
        try:
            return fn()
        except ApiError as err:
            if err.status_code in RETRY_CODES and attempt == 1:
                time.sleep(1.5)
                continue
            print(f"Sarvam API error: HTTP {err.status_code}")
            raise SarvamError(_friendly(err.status_code)) from None
        except SarvamError:
            raise
        except Exception as err:  # network, DNS, timeout
            if attempt == 1:
                time.sleep(1.5)
                continue
            print(f"Sarvam connection error: {type(err).__name__}")
            raise SarvamError("Could not reach Sarvam. Check your internet connection.") from None


def chat_json(system: str, user: str, schema: dict, name: str, temperature: float = 0.1) -> dict:
    """Ask Sarvam 105B for JSON that matches the schema. Asks again once if it is unreadable."""
    for _ in range(2):
        reply = _with_retry(lambda: client().chat.completions_v2(
            model=CHAT_MODEL,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
            temperature=temperature,
            reasoning_effort="low",
            max_tokens=4000,  # reasoning tokens count towards this
            response_format={
                "type": "json_schema",
                "json_schema": {"name": name, "schema": schema, "strict": True},
            },
        ))
        match = re.search(r"\{.*\}", reply.choices[0].message.content or "", re.DOTALL)
        try:
            return json.loads(match.group())
        except (AttributeError, json.JSONDecodeError):
            print(f"Unreadable model output, finish_reason={reply.choices[0].finish_reason}")
    raise SarvamError("The creature got confused. Please try again.")
