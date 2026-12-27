"""Centralised configuration and script/word detection for 10 Indian languages + English.

Supports Hindi (hi-IN), Gujarati (gu-IN), Bengali (bn-IN), Marathi (mr-IN), Tamil (ta-IN),
Telugu (te-IN), Kannada (kn-IN), Malayalam (ml-IN), Punjabi (pa-IN), Odia (od-IN), and English (en-IN).
"""
import json
import re
from pathlib import Path

SUPPORTED = [
    {"id": "en", "code": "en-IN", "name": "English", "native": "English",
     "tts_speaker": "ishita_en_social", "live_supported": True, "script": None},
    {"id": "hi", "code": "hi-IN", "name": "Hindi", "native": "हिन्दी",
     "tts_speaker": "ishita_hi_social", "live_supported": True, "script": r"[\u0900-\u097F]"},
    {"id": "gu", "code": "gu-IN", "name": "Gujarati", "native": "ગુજરાતી",
     "tts_speaker": "pooja_gu_conversational", "live_supported": True, "script": r"[\u0A80-\u0AFF]"},
    {"id": "bn", "code": "bn-IN", "name": "Bengali", "native": "বাংলা",
     "tts_speaker": "roopa_bn_conversational", "live_supported": False, "script": r"[\u0980-\u09FF]"},
    {"id": "mr", "code": "mr-IN", "name": "Marathi", "native": "मराठी",
     "tts_speaker": "ishita_mr_conversational", "live_supported": False, "script": r"[\u0900-\u097F]"},
    {"id": "ta", "code": "ta-IN", "name": "Tamil", "native": "தமிழ்",
     "tts_speaker": "gokul_ta_narration", "live_supported": False, "script": r"[\u0B80-\u0BFF]"},
    {"id": "te", "code": "te-IN", "name": "Telugu", "native": "తెలుగు",
     "tts_speaker": "kavitha_te_conversation", "live_supported": False, "script": r"[\u0C00-\u0C7F]"},
    {"id": "kn", "code": "kn-IN", "name": "Kannada", "native": "ಕನ್ನಡ",
     "tts_speaker": "chaitra_kn_conversation", "live_supported": False, "script": r"[\u0C80-\u0CFF]"},
    {"id": "ml", "code": "ml-IN", "name": "Malayalam", "native": "മലയാളം",
     "tts_speaker": "ishita_en_social", "live_supported": False, "script": r"[\u0D00-\u0D7F]"},
    {"id": "pa", "code": "pa-IN", "name": "Punjabi", "native": "ਪੰਜਾਬੀ",
     "tts_speaker": "anand_pa_conversation", "live_supported": False, "script": r"[\u0A00-\u0A7F]"},
    {"id": "od", "code": "od-IN", "name": "Odia", "native": "ଓଡ଼ିଆ",
     "tts_speaker": "ishita_en_social", "live_supported": False, "script": r"[\u0B00-\u0B7F]"},
]

BY_ID = {item["id"]: item for item in SUPPORTED}
BY_CODE = {item["code"].lower(): item for item in SUPPORTED}
IDS = tuple(item["id"] for item in SUPPORTED)
CODES = {item["id"]: item["code"] for item in SUPPORTED}
NAMES = {item["id"]: item["name"] for item in SUPPORTED}

_SCRIPT_ORDER = [(item["id"], re.compile(item["script"])) for item in SUPPORTED
                 if item["script"] and item["id"] not in ("hi", "mr")]
_DEVANAGARI = re.compile(r"[\u0900-\u097F]")
_MARATHI_CUES = ("आहे", "नाही", "आणि", "तुम्ही", "मला", "माझं", "केलं", "होते", "मध्ये", "किंवा")

# Every word in our Gujarati lines, with its exact spelling in Gujarati script.
GUJARATI = json.loads(
    (Path(__file__).resolve().parent.parent / "content" / "gujarati.json").read_text(encoding="utf-8"))

SMALL_WORDS = {
    "hi": "hai hain nahi nahin aur ki ka se mein toh vo voh woh jo hota hoti hote karna karne karta karte "
          "karti isliye isiliye kyunki kyunke agar bhi apne aap jaata jaati jaate jata jati raha rahi rahe "
          "liye padta padti sakta sakti sakte deta deti dete usko uska uske usme isme pe tak wala chahiye",
    "gu": "chhe che nathi ane etle mate maate thay thaay thai thati thatu hoy hoi karish karshe karvu karva "
          "aapshe aape sathe saathe jyare jyaare tyare tyaare tya tyaar jyaar jya pan ene eni enu hu "
          "samay sudhi pote joie joiye rakhvi rakhvu padti padtu vaparish kare nakhe detu jaay",
    "mr": "aahe ahe nahi aani tumhi mala maza kela hota madhe kinva mhanje tyache",
}
SMALL_WORDS = {code: set(words.split()) for code, words in SMALL_WORDS.items()}


def normalize(code: str, allow_empty: bool = False) -> str:
    raw = (code or "").strip()
    if not raw:
        return "" if allow_empty else "en"
    if raw in BY_ID:
        return raw
    if raw.lower() in BY_CODE:
        return BY_CODE[raw.lower()]["id"]
    short = raw.split("-")[0].lower()
    if short in BY_ID:
        return short
    return "" if allow_empty else "en"


def bcp47(code: str) -> str:
    return CODES.get(normalize(code), "en-IN")


def tts_tuple(code: str) -> tuple[str, float, float]:
    norm = normalize(code)
    return (BY_ID[norm]["tts_speaker"], 0.1, 1.0)


def regex_pattern(allow_empty: bool = True) -> str:
    prefix = "|" if allow_empty else ""
    return f"^({prefix}{'|'.join(IDS)})$"


def public_languages() -> list[dict]:
    return [
        {
            "id": item["id"],
            "code": item["code"],
            "name": item["name"],
            "native": item["native"],
            "live_supported": item["live_supported"],
        }
        for item in SUPPORTED
    ]


def detect(text: str) -> str:
    """Detect one of our supported language IDs from native script or romanised everyday cues."""
    for lang_id, pattern in _SCRIPT_ORDER:
        if pattern.search(text):
            return lang_id
    if _DEVANAGARI.search(text):
        return "mr" if any(cue in text for cue in _MARATHI_CUES) else "hi"
    words = re.findall(r"[a-z]+", text.lower())
    hits = {code: sum(word in small for word in words) for code, small in SMALL_WORDS.items()}
    best = max(hits, key=hits.get)
    return best if hits[best] >= 2 and hits[best] >= len(words) * 0.12 else "en"


def gujarati_script(text: str):
    """The same words in Gujarati script, or None if any word is not in our list."""
    if any(word.lower() not in GUJARATI for word in re.findall(r"\w+", text)):
        return None

    def swap(match):
        script = GUJARATI[match.group().lower()]
        return match.group() if script.isascii() else script  # English words stay as they are

    return re.sub(r"\w+", swap, text)
