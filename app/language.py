"""Works out which language an explanation is in, even when it is typed in English letters,
and turns our Gujarati lines back into Gujarati script for the voice.

Technical words are English in every mix ("Role na credentials"), so we count small
everyday words instead. If in doubt, the answer is English.
"""
import json
import re
from pathlib import Path

# Every word in our Gujarati lines, with its exact spelling in Gujarati script. The automatic
# converter guesses, and it once read "be varas" (two years) as a different word.
GUJARATI = json.loads(
    (Path(__file__).resolve().parent.parent / "content" / "gujarati.json").read_text(encoding="utf-8"))

SMALL_WORDS = {
    "hi": "hai hain nahi nahin aur ki ka se mein toh vo voh woh jo hota hoti hote karna karne karta karte "
          "karti isliye isiliye kyunki kyunke agar bhi apne aap jaata jaati jaate jata jati raha rahi rahe "
          "liye padta padti sakta sakti sakte deta deti dete usko uska uske usme isme pe tak wala chahiye",
    "gu": "chhe che nathi ane etle mate maate thay thaay thai thati thatu hoy hoi karish karshe karvu karva "
          "aapshe aape sathe saathe jyare jyaare tyare tyaare tya tyaar jyaar jya pan ene eni enu hu "
          "samay sudhi pote joie joiye rakhvi rakhvu padti padtu vaparish kare nakhe detu jaay",
}
SMALL_WORDS = {code: set(words.split()) for code, words in SMALL_WORDS.items()}


def detect(text: str, before: str = "en") -> str:
    """Return "en", "hi" or "gu". A very short answer keeps the language used before it."""
    if re.search(r"[\u0A80-\u0AFF]", text):
        return "gu"
    if re.search(r"[\u0900-\u097F]", text):
        return "hi"
    words = re.findall(r"[a-z]+", text.lower())
    hits = {code: sum(word in small for word in words) for code, small in SMALL_WORDS.items()}
    best = max(hits, key=hits.get)
    if hits[best] >= 2 and hits[best] >= len(words) * 0.12:
        return best
    return before if len(words) < 8 else "en"


def gujarati_script(text: str):
    """The same words in Gujarati script, or None if any word is not in our list."""
    if any(word.lower() not in GUJARATI for word in re.findall(r"\w+", text)):
        return None

    def swap(match):
        script = GUJARATI[match.group().lower()]
        return match.group() if script.isascii() else script  # English words stay as they are

    return re.sub(r"\w+", swap, text)
