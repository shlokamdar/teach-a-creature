"""Live calls with a creature, through Sarvam Voice Agents.

The browser talks to Sarvam directly, so it feels like a call. It gets there with a one-time
address that our server asks for, which keeps the API key here. The live agent only holds the
conversation. What came across is still judged by engine.py, from the learner's exact words.

Voice Agents has its own API key. The one for speech and chat does not work here.

Check the settings without starting a call:  .venv\\Scripts\\python -m app.live
"""
import os
import re
from functools import lru_cache

import httpx

from app import sarvam

RUNTIME = "https://apps.sarvam.ai/api/app-runtime"
SECONDS = 180
# It speaks with the voice that was chosen for the agent in the dashboard.
CREATURES = {"wobble"}

LANGUAGES = {"en": "English", "hi": "Hindi", "gu": "Gujarati"}
GREETINGS = {
    "en": "Hi, I am Wobble! Today you explain {} to me. Go on, start!",
    "hi": "हाय, मैं Wobble हूँ! आज तुम मुझे {} समझाओ। चलो, शुरू करो!",
    "gu": "હાય, હું Wobble છું! આજે તમે મને {} શીખવાડો. ચાલો, શરૂ કરો!",
}


SETTINGS = ("VOICE_API_KEY", "VOICE_ORG_ID", "VOICE_WORKSPACE_ID", "VOICE_APP_ID")


def _settings() -> list:
    return [os.getenv(name, "").strip() for name in SETTINGS]


def ready() -> bool:
    return all(_settings())


def brief(topic: dict, code: str) -> dict:
    """What the agent needs to know before it says hello."""
    ideas = "\n".join(
        f"{n}. {p['label']}\n   Right: {p.get('learn', p['fact'])}\n   Common mistake: {p['misconception']}"
        for n, p in enumerate(topic["points"], 1))
    return {
        "agent_variables": {"topic": topic["title"], "ideas": ideas},
        "initial_language_name": LANGUAGES[code],
        "initial_bot_message": GREETINGS[code].format(topic["title"]),
    }


def connect() -> dict:
    """A one-time address for one call. This is the only place where the key is used."""
    key, org, workspace, agent = _settings()
    try:
        reply = httpx.get(
            f"{RUNTIME}/orgs/{org}/workspaces/{workspace}/apps/{agent}/url",
            params={"interaction_type": "call"},
            headers={"X-API-Key": key},
            timeout=15,
        )
    except httpx.HTTPError as err:
        print(f"Sarvam live call: {type(err).__name__}")
        raise sarvam.SarvamError("The live call could not connect. Please try again.") from err
    if reply.status_code != 200:
        print(f"Sarvam live call: {reply.status_code} {reply.text[:300]}")
        raise sarvam.SarvamError({
            401: "Sarvam did not accept VOICE_API_KEY. It has to be the key from the Voice Agents dashboard.",
            403: "This key does not belong to this organisation or workspace. Check the VOICE_ values in .env.",
            404: "The Wobble agent was not found. Check the three VOICE_ values in .env, and commit a version of the agent.",
            429: "Too many live calls right now. Please try again in a minute.",
        }.get(reply.status_code, "The live call could not connect. Please try again."))
    data = reply.json()
    return {"url": data["url"], "reference_id": data["reference_id"]}


SCRIPTS = {"gu": re.compile("[\u0A80-\u0AFF]"), "hi": re.compile("[\u0900-\u097F]")}


def language_of(text: str) -> str:
    """Live transcripts use the script of the language, so the letters are enough to tell."""
    return next((code for code, letters in SCRIPTS.items() if letters.search(text)), "en")


@lru_cache(maxsize=500)
def in_english_letters(text: str) -> str:
    """Everything on screen is in English letters. The same line is only converted once."""
    code = language_of(text)
    return text if code == "en" else sarvam.to_english_letters(text, code)


def check() -> str:
    """Asks for one address and throws it away, so nobody is called."""
    missing = [name for name, value in zip(SETTINGS, _settings()) if not value]
    if missing:
        return f"Not ready. Add this to .env: {', '.join(missing)}"
    try:
        connect()
    except sarvam.SarvamError as err:
        return f"Not ready. {err}"
    return "OK. Live calls can connect."


if __name__ == "__main__":
    print(check())
