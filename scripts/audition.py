"""Make voice samples so you can choose who plays each creature.

Run:  .venv\\Scripts\\python scripts\\audition.py
Then: start samples\\voices.html
"""
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app import sarvam  # noqa: E402

LINES = {
    "duck": ("Walk me through it, one step at a time. What happens next?",
             "Mujhe ek ek step karke samjhao. Uske baad kya hota hai?"),
    "alien": ("I just landed on your planet. What does a security group really do?",
              "Main abhi abhi tumhare planet par aayi hoon. Yeh security group asal mein karta kya hai?"),
    "goose": ("Go on, convince me. Why should I believe that?",
              "Chalo, mujhe yakeen dilao. Main yeh baat kyun maan lun?"),
}
# letter: (English voice, Hindi voice, pitch, pace)
OPTIONS = {
    "duck": {"A": ("aparna_en_companion", "aparna_hi_customer", 0.2, 0.95),
             "B": ("simran_en_edtech", "simran_hi_assistant", 0.3, 0.95),
             "C": ("shalini_en_companion", "shalini_hi_companion", 0.35, 0.95),
             "D": ("sunny_en_social", "sunny_hi_ads", 0.35, 0.95)},
    "alien": {"A": ("nupur_en_kids", "chhavi_hi_kids", 0.4, 0.95),
              "B": ("sanchita_en_social", "sanchita_hi_social", 0.5, 0.95),
              "C": ("sunny_en_social", "kunal_hi_kids", 0.5, 0.9),
              "D": ("varun_en_suspense", "mukul_hi_suspense", -0.4, 0.95)},
    "goose": {"A": ("rustom_en_suspense", "mukul_hi_suspense", 0.15, 1.1),
              "B": ("ritu_en_reels", "ritu_hi_reels", 0.1, 1.15),
              "C": ("ojas_en_social", "chirag_hi_social", 0.2, 1.1),
              "D": ("sunny_en_social", "sunny_hi_reels", 0.25, 1.15)},
}


def main() -> None:
    folder = ROOT / "samples"
    page = ['<!doctype html><meta charset="utf-8"><title>Voices</title>',
            "<style>body{font:18px system-ui;max-width:44rem;margin:2rem auto;padding:0 1rem}"
            "div{display:grid;grid-template-columns:2rem 1fr 1fr;gap:.5rem;align-items:center;margin:.5rem 0}"
            "audio{width:100%}</style><p>Left is English, right is Hindi.</p>"]
    for creature, options in OPTIONS.items():
        page.append(f"<h2>{creature.title()}</h2>")
        for letter, (english, hindi, pitch, pace) in options.items():
            players = []
            for code, speaker, text in (("en", english, LINES[creature][0]), ("hi", hindi, LINES[creature][1])):
                name = f"voice-{creature}-{letter}-{code}.mp3"
                try:
                    native = text if code == "en" else sarvam.to_native_script(text, code)
                    (folder / name).write_bytes(sarvam.speak(native, code, speaker, pitch, pace))
                    players.append(f'<audio controls preload="none" src="{name}"></audio>')
                    print(f"{creature} {letter} {code}: ok")
                except sarvam.SarvamError as err:
                    players.append("<span>did not work</span>")
                    print(f"{creature} {letter} {code}: {err}")
                time.sleep(0.5)
            page.append(f"<div><b>{letter}</b>{''.join(players)}</div>")
    (folder / "voices.html").write_text("\n".join(page), encoding="utf-8")
    print("\nNow run:  start samples\\voices.html")


if __name__ == "__main__":
    main()
