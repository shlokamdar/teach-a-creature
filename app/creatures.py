"""Personalities. They choose the words and the voice, never the verdict.

Sarvam 105B finds the gap in the learner's explanation. This file picks the creature's own
question about that gap, in the learner's language, and repeats the learner's words back.
Every question is hand-written, because a machine translation once turned "Quack" into
"nonsense". All lines are stored in English letters, so a person can check them.
"""
import json
import secrets
from collections import OrderedDict
from pathlib import Path

from app import language, sarvam

QUESTIONS = json.loads(
    (Path(__file__).resolve().parent.parent / "content" / "questions.json").read_text(encoding="utf-8"))
LONGEST_QUOTE = 14  # words. A longer quote is dull to hear read back.

# voice: (speaker, pitch, pace). Each creature keeps its Hindi voice for Gujarati, because in a
# listening test that sounded more natural than the Gujarati voices. A lower pitch helped too.
CREATURES = {
    "duck": {
        "name": "Rubber duck",
        "sound": "Quack!",
        "greeting": "Walk me through it, one step at a time. I float, I listen.",
        "voice": {"en": ("aparna_en_companion", 0.2, 0.95),
                  "hi": ("aparna_hi_customer", 0.2, 0.95),
                  "gu": ("aparna_hi_customer", 0.0, 1.0)},
        "quote": {"en": 'You said, "{}".', "hi": 'Tumne kaha, "{}".', "gu": 'Tame kahyu, "{}".'},
        "done": {"en": "I followed every step and found no holes. Nicely explained!",
                 "hi": "Maine har step follow kiya, kahin koi gap nahi mila. Bahut achha samjhaya!",
                 "gu": "Me darek step follow karyu, kyay gap na malyo. Bahu saras samjavyu!"},
    },
    "alien": {
        "name": "Alien",
        "sound": "Bloop!",
        "greeting": "I just landed. I have never seen a computer. Start from zero.",
        "voice": {"en": ("sanchita_en_social", 0.5, 0.95),
                  "hi": ("sanchita_hi_social", 0.5, 0.95),
                  "gu": ("sanchita_hi_social", 0.2, 1.0)},
        "quote": {"en": 'You told me, "{}".', "hi": 'Tumne bataya, "{}".', "gu": 'Tame mane kahyu, "{}".'},
        "done": {"en": "I understand it, and I only landed today. I will report this to my planet!",
                 "hi": "Main aaj hi utri hoon, aur mujhe bhi samajh aa gaya. Apne planet par sabko bataungi!",
                 "gu": "Hu aaje j utri chhu, ane mane pan samjai gayu. Mara planet par badhane kahish!"},
    },
    "goose": {
        "name": "Goose",
        "sound": "Honk!",
        "greeting": "Go on, convince me. I question everything.",
        "voice": {"en": ("ojas_en_social", 0.2, 1.1),
                  "hi": ("ritu_hi_reels", 0.1, 1.15),
                  "gu": ("ritu_hi_reels", 0.0, 1.1)},
        "quote": {"en": 'So you say, "{}".', "hi": 'Toh tumhara kehna hai, "{}".', "gu": 'To tame kaho chho, "{}".'},
        "done": {"en": "I pushed on every part and nothing fell over. Fine. You win.",
                 "hi": "Maine har baat par sawaal uthaya, par kuch nahi gira. Theek hai. Tum jeet gaye.",
                 "gu": "Me darek vaat par sawaal karyo, pan kashu padyu nahi. Saru. Tame jiti gaya."},
    },
    "sloth": {
        "name": "Sloth",
        "sound": "Mmm...",
        "greeting": "Slowly, please. Small words. Short sentences.",
        "voice": {"en": ("shubh_en_narration_gentle", 0.0, 0.8),
                  "hi": ("shubh_hi_recovery", 0.0, 0.8),
                  "gu": ("shubh_hi_recovery", 0.0, 0.8)},
        "quote": {"en": 'You said, "{}".', "hi": 'Tumne kaha, "{}".', "gu": 'Tame kahyu, "{}".'},
        "done": {"en": "Ahh. That was clear. Even I got it. Time for a nap.",
                 "hi": "Aah. Sab saaf hai. Mujhe bhi samajh aa gaya. Ab main so jaata hoon.",
                 "gu": "Aah. Badhu samjai gayu. Have hu sui jau chhu."},
    },
    "intern": {
        "name": "Intern",
        "sound": "Ooh!",
        "greeting": "It's my first week! How does this work on a real project?",
        "voice": {"en": ("ishita_en_social", 0.0, 1.05),
                  "hi": ("ishita_hi_social", 0.0, 1.05),
                  "gu": ("ishita_hi_social", 0.0, 1.05)},
        "quote": {"en": 'I wrote down, "{}".', "hi": 'Maine likh liya, "{}".', "gu": 'Me lakhi lidhu, "{}".'},
        "done": {"en": "Got it, writing that down! I could explain this to my manager now.",
                 "hi": "Samajh gayi, likh rahi hoon! Ab main yeh apne manager ko samjha sakti hoon.",
                 "gu": "Samjai gayu, lakhi lau chhu! Have hu aa mara manager ne samjavi shakish."},
    },
}

WRONG_TOPIC = {
    "en": "I did not hear anything about {}. Did you pick the right topic?",
    "hi": "Maine {} ke baare mein kuch nahi suna. Kya tumne sahi topic chuna hai?",
    "gu": "{} vishe me kai sambhlyu nahi. Tame sacho topic lidho chhe?",
}


def public_creatures() -> list:
    return [{"id": i, "name": c["name"], "sound": c["sound"], "greeting": c["greeting"]}
            for i, c in CREATURES.items()]


def pick_target(results: list):
    """The gap worth asking about. The same for every creature."""
    for verdict in ("misconception", "unclear", "missing"):
        for result in results:
            if result["verdict"] == verdict:
                return result
    return None


def respond(creature_id: str, topic: dict, results: list, explanation: str) -> dict:
    creature = CREATURES[creature_id]
    code = language.detect(explanation)
    target = pick_target(results)

    if target is None:
        text = creature["done"][code]
    elif all(r["verdict"] == "missing" for r in results):
        text = WRONG_TOPIC[code].format(topic["title"])
    else:
        text = QUESTIONS[topic["id"]][target["id"]][creature_id][code]
        quote = target["evidence"]
        if quote and len(quote.split()) <= LONGEST_QUOTE:
            text = f"{creature['quote'][code].format(quote)} {text}"
    return {"text": text, "language": code, "voice": remember(creature_id, text, code)}


# The browser can only play lines that we wrote, so nobody can spend our credits
# by sending their own text to the voice.
_lines = OrderedDict()


def remember(creature_id: str, text: str, code: str) -> str:
    voice_id = secrets.token_urlsafe(9)
    _lines[voice_id] = {"creature": creature_id, "text": text, "language": code, "audio": None}
    while len(_lines) > 200:
        _lines.popitem(last=False)
    return voice_id


def for_voice(text: str, code: str) -> str:
    """Bulbul pronounces Hindi and Gujarati properly only in their own script."""
    if code == "en":
        return text
    if code == "hi":
        return sarvam.to_native_script(text, code)
    # Our own Gujarati words are spelled exactly. Only the learner's quote needs converting.
    before, open_mark, rest = text.partition('"')
    quote, close_mark, after = rest.rpartition('"')
    parts = []
    for part in (before, quote, after):
        script = language.gujarati_script(part)
        parts.append(sarvam.to_native_script(part, code) if script is None else script)
    return parts[0] + open_mark + parts[1] + close_mark + parts[2]


def voice(voice_id: str):
    """The spoken line as MP3, or None if we do not know this id."""
    line = _lines.get(voice_id)
    if line is None:
        return None
    if line["audio"] is None:
        speaker, pitch, pace = CREATURES[line["creature"]]["voice"][line["language"]]
        line["audio"] = sarvam.speak(
            for_voice(line["text"], line["language"]), line["language"], speaker, pitch, pace)
    return line["audio"]
