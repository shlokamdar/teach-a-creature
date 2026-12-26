"""The only file that talks to Sarvam. The API key never leaves this module."""
import base64
import json
import os
import re
import time
from contextlib import contextmanager
from contextvars import ContextVar
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from sarvamai import SarvamAI
from sarvamai.core.api_error import ApiError

from app import limits

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

CHAT_MODEL = "sarvam-105b"
VOICE_MODEL = "bulbul:v4-flash"
RETRY_CODES = {429, 500, 502, 503, 504}


class SarvamError(Exception):
    """Carries a message that is safe to show to the learner."""


@lru_cache(maxsize=1)
def client() -> SarvamAI:
    key = (os.getenv("SARVAM_API_KEY") or "").strip()
    if not key:
        raise SarvamError("The server has no API key. Add SARVAM_API_KEY to .env and restart.")
    return SarvamAI(api_subscription_key=key, timeout=45, follow_redirects=False)


_options = ContextVar("options", default=None)
_session_id = ContextVar("session_id", default="")


@contextmanager
def for_session(sid: str):
    """Bind the unlocked session id so per-session Sarvam call quotas are enforced."""
    token = _session_id.set(sid or "")
    try:
        yield
    finally:
        _session_id.reset(token)


@contextmanager
def in_a_hurry(seconds: int = 8):
    """For live calls. Most answers take about a second, but now and then one hangs for a minute.

    So this gives up early and asks again, instead of leaving the folds behind the conversation.
    """
    before = _options.set({"timeout_in_seconds": seconds, "max_retries": 0})
    try:
        yield
    finally:
        _options.reset(before)


def _friendly(code) -> str:
    if code == 402:
        return "The Sarvam credits have run out."
    if code in (401, 403):
        return "Sarvam rejected the API key. Check .env and restart the server."
    if code == 400:
        return "Sarvam could not read that. If it was a recording, try again and keep it short."
    if code == 429:
        return "Too many requests right now. Wait a minute and try again."
    return "Sarvam could not answer that one. Please try again."


def _with_retry(fn):
    """Try once, wait a moment, then try once more if the failure looks temporary."""
    sid = _session_id.get()
    for attempt in (1, 2):
        if sid and not limits.session_call_allowed(sid):
            raise SarvamError("Your session credit limit is reached. Re-enter an access code later or try the free demo.")
        if not limits.call_allowed():
            raise SarvamError("Wobble has practised enough for one day. Please come back tomorrow.")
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


def chat_json(system: str, user: str, schema: dict, name: str,
              temperature: float = 0.1, effort: str = "low") -> dict:
    """Ask Sarvam 105B for JSON that matches the schema. Asks again once if it is unreadable."""
    for _ in range(2):
        reply = _with_retry(lambda: client().chat.completions_v2(
            model=CHAT_MODEL,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
            temperature=temperature,
            reasoning_effort=effort,
            max_tokens=4000,  # reasoning tokens count towards this
            response_format={
                "type": "json_schema",
                "json_schema": {"name": name, "schema": schema, "strict": True},
            },
            request_options=_options.get(),
        ))
        match = re.search(r"\{.*\}", reply.choices[0].message.content or "", re.DOTALL)
        try:
            return json.loads(match.group())
        except (AttributeError, json.JSONDecodeError):
            print(f"Unreadable model output, finish_reason={reply.choices[0].finish_reason}")
    raise SarvamError("Wobble got confused. Please try again.")


LANGUAGES = {"en": "English", "hi": "Hindi", "gu": "Gujarati"}
INDIC_LETTERS = re.compile(r"[\u0900-\u0DFF]")


def transcribe(audio: bytes, mime: str) -> dict:
    """Turn a clip of up to 30 seconds into text in English letters.

    The audio only ever lives in memory. "light" keeps the learner's wording, because a
    heavier clean-up could hide the very confusion we are looking for.
    """
    name = "clip." + mime.split("/")[-1]
    for _ in range(2):
        heard = _with_retry(lambda: client().dictate.transcribe(
            file=(name, audio, mime),
            language_code="auto",
            mode="translit",
            style={"preset": "light"},
        ))
        text = heard.text.strip()
        if not text:
            raise SarvamError("I could not hear any words. Try again, a little closer to the mic.")
        if not INDIC_LETTERS.search(text):
            return {"text": text, "language": LANGUAGES.get((heard.language_code or "")[:2])}
    raise SarvamError("I heard you, but could not write it in English letters. Please try again.")


CODES = {"en": "en-IN", "hi": "hi-IN", "gu": "gu-IN"}


def to_native_script(text: str, code: str) -> str:
    """Hindi or Gujarati in English letters, converted to its own script for Bulbul."""
    reply = _with_retry(lambda: client().text.transliterate(
        input=text,
        source_language_code="en-IN",
        target_language_code=CODES[code],
        spoken_form=True,
        spoken_form_numerals_language="english",
    ))
    return reply.transliterated_text.strip() or text


def to_english_letters(text: str, code: str) -> str:
    """The same words, written the way people type them on a phone."""
    reply = _with_retry(lambda: client().text.transliterate(
        input=text[:1000],
        source_language_code=CODES[code],
        target_language_code="en-IN",
        numerals_format="international",
    ))
    return reply.transliterated_text.strip() or text


def translate(text: str, code: str, for_voice: bool = False) -> str:
    """Plain English into everyday Hindi or Gujarati.

    Captions come in English letters. The voice gets the language's own script, with English words
    left in English. Only questions and situations the AI wrote go through here. The creatures' own
    lines are written by hand, because a translation once turned "Quack" into "nonsense".
    """
    reply = _with_retry(lambda: client().text.translate(
        input=text[:1000],
        source_language_code="en-IN",
        target_language_code=CODES[code],
        model="mayura:v1",
        mode="code-mixed",
        **({} if for_voice else {"output_script": "roman"}),
        numerals_format="international",
    ))
    result = reply.translated_text.strip()
    if not result or (INDIC_LETTERS.search(result) and not for_voice):
        raise SarvamError("The translation came back in the wrong script.")
    return result


def speak(text: str, code: str, speaker: str, pitch: float, pace: float) -> bytes:
    """Say one line exactly as given and return it as MP3."""
    reply = _with_retry(lambda: client().text_to_speech.convert(
        text=text,
        language_code=CODES[code],
        model=VOICE_MODEL,
        speaker=speaker,
        pitch=pitch,
        pace=pace,
        output_audio_codec="mp3",
    ))
    return base64.b64decode(reply.audios[0])
