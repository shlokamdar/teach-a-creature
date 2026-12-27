"""Personalities. They choose the words and the voice, never the verdict.

Wobble is the one on the page. The five older creatures stay here because the measured results in
tests/ use their questions, and Wobble borrows the duck's questions as hints.

Sarvam 105B finds the gap in the learner's explanation. This file picks the creature's own
question about that gap, in the learner's language, and repeats the learner's words back.
The AWS topics have a question for every creature. On any other topic, the creature opens in its
own words and then asks a question from the lesson, translated for the learner.
Every question is hand-written, because a machine translation once turned "Quack" into
"nonsense". All lines are stored in English letters, so a person can check them.
"""
import json
import re
import secrets
from collections import OrderedDict
from contextlib import contextmanager
from contextvars import ContextVar
from functools import lru_cache
from pathlib import Path

from app import language, sarvam

_caption_script = ContextVar("caption_script", default="roman")
_display_language = ContextVar("display_language", default="")


@contextmanager
def with_caption_script(script: str = "roman"):
    chosen = "native" if (script or "").strip().lower() == "native" else "roman"
    tok = _caption_script.set(chosen)
    try:
        yield
    finally:
        _caption_script.reset(tok)


@contextmanager
def with_display_language(code: str = ""):
    raw = (code or "").strip().lower()
    chosen = "" if raw in ("", "same", "auto") else language.normalize(raw)
    tok = _display_language.set(chosen)
    try:
        yield
    finally:
        _display_language.reset(tok)


def current_display_language() -> str:
    return _display_language.get()

CONTENT = Path(__file__).resolve().parent.parent / "content"
QUESTIONS = json.loads((CONTENT / "questions.json").read_text(encoding="utf-8"))
REACTIONS = json.loads((CONTENT / "reactions.json").read_text(encoding="utf-8"))
OPENINGS = json.loads((CONTENT / "openings.json").read_text(encoding="utf-8"))  # fit any topic
LONGEST_QUOTE = 14  # words. A longer quote is dull to hear read back.

# voice: (speaker, pitch, pace). Each creature keeps its Hindi voice for Gujarati, because in a
# listening test that sounded more natural than the Gujarati voices. A lower pitch helped too.
CREATURES = {
    "wobble": {
        "name": "Wobble",
        "sound": "",
        "greeting": "Hi, I'm Wobble! Tell me what you know, and I'll tell you where it wobbles.",
        "voice": {"en": ("ishita_en_social", 0.2, 1.05),
                  "hi": ("ishita_hi_social", 0.2, 1.05),
                  "gu": ("pooja_gu_conversational", 0.0, 1.02)},
        "quote": {"en": 'I heard, "{}".', "hi": 'Maine suna, "{}".', "gu": 'Me sambhlyu, "{}".'},
        "done": {"en": "Whoa. Everything just clicked. Nicely explained!",
                 "hi": "Waah. Sab kuch ekdam click ho gaya. Bahut badhiya samjhaya!",
                 "gu": "Vaah. Badhu ekdam click thai gayu. Bahu saras samjavyu!"},
    },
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


ON_THE_PAGE = ("wobble",)


def public_creatures() -> list:
    return [{"id": i, "name": CREATURES[i]["name"], "greeting": CREATURES[i]["greeting"]} for i in ON_THE_PAGE]


# Marks around an English name inside a line, so the voice does not treat it as Gujarati.
NAME = "\x02{}\x03"


@lru_cache(maxsize=2000)
def _translated(text: str, code: str, for_voice: bool = False) -> str:
    return sarvam.translate(text, code, for_voice)


@lru_cache(maxsize=2000)
def _translated_styled(text: str, code: str, for_voice: bool, gu_style: str) -> str:
    with sarvam.with_gujarati_style(gu_style):
        return sarvam.translate(text, code, for_voice)


def in_language(text: str, code: str, for_voice: bool = False) -> str:
    """English from the lesson, in the learner's language. English is better than nothing."""
    lang = language.normalize(code)
    use_native = for_voice or _caption_script.get() == "native"
    try:
        if lang == "en":
            return text
        if lang == "gu":
            style = sarvam.current_gujarati_style()
            if style == "mixed":
                return _translated_styled(text, lang, use_native, style)
        return _translated(text, lang, use_native)
    except sarvam.SarvamError:
        return text


def _hand_line(values: dict, code: str) -> str:
    """Return hand-written line for en/hi/gu, or translated English for other Indian languages."""
    lang = language.normalize(code)
    if lang in values:
        return values[lang]
    return in_language(values["en"], lang)


def _voice_for(creature_id: str, code: str) -> tuple:
    lang = language.normalize(code)
    voices = CREATURES[creature_id]["voice"]
    return voices[lang] if lang in voices else language.tts_tuple(lang)


def _line(creature_id: str, own: str, code: str, english: str = "") -> dict:
    """own: words written by hand. english: a sentence from the lesson that still needs translating."""
    lang = language.normalize(code)
    speech_shown = own.replace("\x02", "").replace("\x03", "")
    if speech_shown and lang not in ("en", "hi", "gu"):
        speech_shown = in_language(speech_shown, lang)
    if english:
        speech_shown = f"{speech_shown} {in_language(english, lang)}".strip()

    display_lang = _display_language.get() or lang
    payload = {"text": speech_shown, "language": lang, "voice": remember(creature_id, own, lang, english)}
    if display_lang and display_lang != lang:
        base_en = f"{own.replace(chr(2), '').replace(chr(3), '')} {english}".strip() if (lang == "en" or not english) else english
        if display_lang == "en" and english:
            display_shown = english.strip()
        elif display_lang == "en":
            display_shown = base_en
        else:
            display_shown = in_language(english or base_en, display_lang)
        payload["text"] = display_shown
        payload["language"] = display_lang
        payload["speech_language"] = lang
        payload["original_text"] = speech_shown
        payload["translated_display"] = True
    return payload


def line_for(text_en: str, code: str = "en") -> dict:
    """Build a Wobble display + Bulbul voice payload for an English line in the learner's language."""
    return _line("wobble", "", language.normalize(code), text_en)


def ask(creature_id: str, topic: dict, gap: dict, code: str, second_time: bool = False) -> dict:
    """One question about one gap: {own words, English to translate, the whole question in English}."""
    lang = language.normalize(code)
    point = next(p for p in topic["points"] if p["id"] == gap["id"])
    mistake = gap["verdict"] == "misconception" and not second_time
    quote = gap["evidence"] if mistake else None
    own = []
    if quote and len(quote.split()) <= LONGEST_QUOTE:
        q_tmpl = CREATURES[creature_id]["quote"]
        own.append(q_tmpl[lang].format(quote) if lang in q_tmpl else q_tmpl["en"].format(quote))

    if topic["id"] in QUESTIONS:  # written by hand for every creature
        questions = QUESTIONS[topic["id"]][point["id"]][creature_id]
        if lang in questions:
            if second_time or (gap.get("prism") or {}).get("uncertain"):
                own.append(OPENINGS[creature_id]["again"][lang])
            return {"own": " ".join([*own, questions[lang]]), "translate": "", "english": questions["en"]}
        if second_time or (gap.get("prism") or {}).get("uncertain"):
            own.append(OPENINGS[creature_id]["again"]["en"])
        return {"own": " ".join(own), "translate": questions["en"], "english": questions["en"]}

    moment = "again" if second_time or gap["verdict"] == "unclear" else "doubt" if mistake else "missing"
    opening = OPENINGS[creature_id][moment]
    question = point["probe"] if mistake else point["label"]
    own_text = opening[lang] if lang in opening else opening["en"]
    return {"own": " ".join([*own, own_text]), "translate": question, "english": question}


def first_line(creature_id: str, topic: dict, results: list, question, code: str) -> dict:
    """What the creature says after the first explanation."""
    lang = language.normalize(code)
    if all(r["verdict"] == "missing" for r in results):
        msg = WRONG_TOPIC[lang] if lang in WRONG_TOPIC else WRONG_TOPIC["en"]
        return _line(creature_id, msg.format(NAME.format(topic["title"])), lang)
    if question is None:
        done_map = CREATURES[creature_id]["done"]
        lead_map = REACTIONS[creature_id]["lead"]
        if lang in done_map and lang in lead_map:
            return _line(creature_id, f"{done_map[lang]} {lead_map[lang]}", lang)
        return _line(creature_id, f"{done_map['en']} {lead_map['en']}", lang)
    return _line(creature_id, question["own"], lang, question["translate"])


def react(creature_id: str, moments: list, code: str, turn: int = 0, question: dict = None) -> dict:
    """What the creature says after an answer. The moments are the keys in reactions.json.

    "reaction" repeats the first part, so the page can show it apart from the next question.
    """
    lang = language.normalize(code)
    said = []
    for moment in moments:
        options = REACTIONS[creature_id][moment]
        chosen = options[turn % len(options)] if isinstance(options, list) else options
        said.append(chosen[lang] if lang in chosen else chosen["en"])
    first = _hand_line({"en": said[0]}, lang) if lang not in ("en", "hi", "gu") else said[0]
    if question:
        said.append(question["own"])
    return {**_line(creature_id, " ".join(said), lang, question["translate"] if question else ""), "reaction": first}


HINTS_FROM = "duck"  # its questions go one step at a time, and never give the answer away


def hint(creature_id: str, topic: dict, idea: str, code: str, tell: bool) -> dict:
    """First a smaller question. If that does not help, the idea itself, so the learner can say it back."""
    lang = language.normalize(code)
    point = next(p for p in topic["points"] if p["id"] == idea)
    open_map = OPENINGS[creature_id]["tell" if tell else "hint"]
    own = open_map[lang] if lang in open_map else open_map["en"]
    if tell:
        return _line(creature_id, own, lang, point.get("learn", point["fact"]))
    if topic["id"] in QUESTIONS:
        h_map = QUESTIONS[topic["id"]][idea][HINTS_FROM]
        if lang in h_map:
            return _line(creature_id, f"{own} {h_map[lang]}", lang)
        return _line(creature_id, own, lang, h_map["en"])
    return _line(creature_id, own, lang, point.get("probe") or point["label"])


def only_ask(creature_id: str, question: dict, code: str) -> dict:
    return _line(creature_id, question["own"], code, question["translate"])


def situation(creature_id: str, topic: dict, code: str) -> dict:
    """The new situation, to read and to hear. A translated one also shows the English."""
    text = topic["scenario"]["text"]
    if code in text:
        return {**_line(creature_id, text[code], code), "english": None}
    line = _line(creature_id, "", code, text["en"])
    translated = line["text"] != text["en"]
    return {**line, "language": code if translated else "en", "english": text["en"] if translated else None}


# The browser can only play lines that we wrote, so nobody can spend our credits
# by sending their own text to the voice.
_lines = OrderedDict()


def remember(creature_id: str, own: str, code: str, english: str = "") -> str:
    voice_id = secrets.token_urlsafe(9)
    _lines[voice_id] = {
        "creature": creature_id,
        "own": own,
        "english": english,
        "language": code,
        "gu_style": sarvam.current_gujarati_style(),
        "audio": None,
        "sid": sarvam.current_session_id(),
    }
    while len(_lines) > 150:
        _lines.popitem(last=False)
    return voice_id


def owner_of(voice_id: str) -> str | None:
    line = _lines.get(voice_id)
    return line.get("sid", "") if line else None


def for_voice(text: str, code: str) -> str:
    """Bulbul pronounces Indic scripts properly in their own script."""
    lang = language.normalize(code)
    clean = text.replace("\x02", "").replace("\x03", "")
    if lang == "en":
        return clean
    if lang == "gu":
        # Our own Gujarati words are spelled exactly, and English names stay in English letters.
        # Only the learner's quote needs converting.
        pieces = re.split("\x02(.*?)\x03", text)
        return "".join(piece if n % 2 else _gujarati(piece) for n, piece in enumerate(pieces))
    if lang == "hi":
        return sarvam.to_native_script(clean, lang)
    return in_language(clean, lang, for_voice=True)


def _gujarati(text: str) -> str:
    before, open_mark, rest = text.partition('"')
    quote, close_mark, after = rest.rpartition('"')
    parts = []
    for part in (before, quote, after):
        script = language.gujarati_script(part)
        parts.append(sarvam.to_native_script(part, "gu") if script is None else script)
    return parts[0] + open_mark + parts[1] + close_mark + parts[2]


def voice(voice_id: str):
    """The spoken line as MP3, or None if we do not know this id."""
    line = _lines.get(voice_id)
    if line is None:
        return None
    if line["audio"] is None:
        code = language.normalize(line["language"])
        speaker, pitch, pace = _voice_for(line["creature"], code)
        with sarvam.with_gujarati_style(line.get("gu_style", "natural")):
            say = [for_voice(line["own"], code)] if line["own"] else []
            if line["english"]:
                say.append(in_language(line["english"], code, for_voice=True))
            line["audio"] = sarvam.speak(" ".join(say), code, speaker, pitch, pace)
    return line["audio"]


def purge_session(sid: str) -> int:
    """Delete all generated audio clips/lines owned by a session id from RAM."""
    if not sid:
        return 0
    doomed = [k for k, v in _lines.items() if v.get("sid") == sid]
    for k in doomed:
        _lines.pop(k, None)
    return len(doomed)
