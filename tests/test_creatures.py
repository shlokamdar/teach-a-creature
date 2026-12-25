"""Offline tests for the personalities. They use no credits and no internet.

Run:  .venv\\Scripts\\python -m unittest tests.test_creatures
"""
import json
import re
import unittest
from pathlib import Path
from unittest.mock import patch

from app import creatures, engine, language

TOPIC = engine.TOPICS["sg-vs-nacl"]
QUOTE = "Security groups stateless hote hain"
HINDI = QUOTE + ", isiliye rule nahi chahiye"


def results(evidence=QUOTE, **verdicts):
    return [{"id": p["id"], "label": p["label"], "verdict": verdicts.get(p["id"], "correct"),
             "evidence": evidence if verdicts.get(p["id"]) != "missing" else None} for p in TOPIC["points"]]


class HandWrittenQuestions(unittest.TestCase):
    def test_all_225_questions_are_short_fair_and_different(self):
        for topic in engine.TOPICS.values():
            for point in topic["points"]:
                questions = creatures.QUESTIONS[topic["id"]][point["id"]]
                self.assertEqual(set(questions), set(creatures.CREATURES))
                for code in ("en", "hi", "gu"):
                    lines = [q[code] for q in questions.values()]
                    self.assertEqual(len(set(lines)), 5, "two creatures ask the same thing")
                    for line in lines:
                        with self.subTest(line):
                            self.assertTrue(line.endswith("?") and line.count("?") == 1)
                            self.assertLessEqual(len(line.split()), 36)
                            self.assertTrue(line.isascii(), "must be in English letters")
                            self.assertNotRegex(line.lower(), r"\b(quack|honk|incorrect|wrong|mistake)\b")
                            self.assertFalse([w for w in point["giveaways"] if w in line.lower()])


class Respond(unittest.TestCase):
    def respond(self, creature, said, **verdicts):
        return creatures.respond(creature, TOPIC, results(**verdicts), said)

    def test_mistakes_come_before_gaps_for_every_creature(self):
        self.assertEqual(creatures.pick_target(results(sg_memory="missing", level="misconception"))["id"], "level")

    def test_mistake_is_quoted_back_in_the_learners_language(self):
        line = self.respond("goose", HINDI, sg_memory="misconception")
        question = creatures.QUESTIONS["sg-vs-nacl"]["sg_memory"]["goose"]["hi"]
        self.assertEqual(line["text"], f'Toh tumhara kehna hai, "{QUOTE}". {question}')
        self.assertEqual(line["language"], "hi")

    def test_a_gap_or_a_long_quote_is_just_asked_about(self):
        question = creatures.QUESTIONS["sg-vs-nacl"]["sg_memory"]["duck"]["en"]
        self.assertEqual(self.respond("duck", "Groups work.", sg_memory="missing")["text"], question)
        long_quote = results(evidence="word " * 20, sg_memory="misconception")
        self.assertEqual(creatures.respond("duck", TOPIC, long_quote, "Groups work.")["text"], question)

    def test_done_and_wrong_topic_exist_in_every_language(self):
        gujarati = "Access key pote expire nathi thati, etle hu role vaparish"
        for said, code in (("All done here.", "en"), (HINDI, "hi"), (gujarati, "gu")):
            for creature in creatures.CREATURES:
                self.assertEqual(self.respond(creature, said)["text"], creatures.CREATURES[creature]["done"][code])
            line = self.respond("sloth", said, **{p["id"]: "missing" for p in TOPIC["points"]})
            self.assertIn(TOPIC["title"], line["text"])


class Languages(unittest.TestCase):
    def test_every_test_case_is_recognised(self):
        cases = json.loads((Path(__file__).parent / "cases.json").read_text(encoding="utf-8"))
        hindi = {"sg-mixed", "sg-spoken", "rds-mixed", "rds-incomplete", "rds-spoken", "iam-incomplete", "iam-wrong-2"}
        for case in cases:
            want = "gu" if "gujarati" in case["id"] else "hi" if case["id"] in hindi else "en"
            with self.subTest(case["id"]):
                self.assertEqual(language.detect(case["explanation"]), want)


class Voices(unittest.TestCase):
    def test_only_our_own_lines_can_be_spoken_and_only_once_each(self):
        voice_id = creatures.remember("sloth", "Ek chuno.", "hi")
        with patch("app.sarvam.speak", return_value=b"mp3") as speak, \
                patch("app.sarvam.to_native_script", side_effect=lambda text, code: f"<{code} {text}>"):
            self.assertEqual(creatures.voice(voice_id), b"mp3")
            self.assertEqual(creatures.voice(voice_id), b"mp3")
            self.assertIsNone(creatures.voice("made-up"))
        speak.assert_called_once_with("<hi Ek chuno.>", "hi", "shubh_hi_recovery", 0.0, 0.8)

    def test_every_gujarati_line_has_an_exact_spelling(self):
        lines = [q["gu"] for topic in creatures.QUESTIONS.values() for point in topic.values() for q in point.values()]
        for creature in creatures.CREATURES.values():
            lines += [creature["done"]["gu"], creature["quote"]["gu"].format("")]
        lines += [creatures.WRONG_TOPIC["gu"].format(topic["title"]) for topic in engine.TOPICS.values()]
        for line in lines:
            with self.subTest(line):
                unknown = [w for w in re.findall(r"\w+", line) if w.lower() not in language.GUJARATI]
                self.assertEqual(unknown, [], "new word: add it to content/gujarati.json")
                self.assertRegex(language.gujarati_script(line), "[\u0A80-\u0AFF]")

    def test_only_the_learners_gujarati_quote_is_converted(self):
        with patch("app.sarvam.to_native_script", side_effect=lambda text, code: f"<{text}>") as convert:
            self.assertEqual(creatures.for_voice("Be varas pachhi koi e key use kare, to shu thay?", "gu"),
                             "\u0aac\u0ac7 \u0ab5\u0ab0\u0ab8 \u0aaa\u0a9b\u0ac0 \u0a95\u0acb\u0a88 \u0a8f key use "
                             "\u0a95\u0ab0\u0ac7, \u0aa4\u0acb \u0ab6\u0ac1\u0a82 \u0aa5\u0abe\u0aaf?")
            convert.assert_not_called()
            self.assertIn('"<Key pote jaay>". \u0a8f', creatures.for_voice('Tame kahyu, "Key pote jaay". E kem?', "gu"))
            self.assertEqual(creatures.for_voice("Which one?", "en"), "Which one?")
            convert.assert_called_once()


if __name__ == "__main__":
    unittest.main()
