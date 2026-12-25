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


class Patterns(unittest.TestCase):
    def test_45_patterns_are_short_fair_and_different(self):
        self.assertEqual(set(creatures.PATTERNS), set(creatures.CREATURES))
        for moment in ("doubt", "missing", "again"):
            for code in ("en", "hi", "gu"):
                lines = [creatures.PATTERNS[c][moment][code] for c in creatures.CREATURES]
                self.assertEqual(len(set(lines)), 5)
                for line in lines:
                    with self.subTest(line):
                        self.assertTrue(line.endswith("?") and line.count("?") == 1 and line.isascii())
                        self.assertEqual("{short}" in line, moment != "doubt")
                        self.assertNotRegex(line.lower(), r"\b(quack|honk|incorrect|wrong|mistake)\b")

    def test_a_name_is_shown_plainly_and_never_spoken_as_gujarati(self):
        topic = {"id": "ai-1", "title": "Phishing", "points": [{"id": "p1", "short": "Be calm, not to hurry"}, {"id": "p2", "short": "VPN"}]}
        text = creatures.question("goose", topic, topic["points"][0], "gu")
        self.assertIn("be calm, not to hurry", creatures._line("goose", text, "gu")["text"])
        self.assertNotRegex(creatures._line("goose", text, "gu")["text"], "[\x02\x03]")
        with patch("app.sarvam.to_native_script") as convert:
            self.assertIn("be calm, not to hurry", creatures.for_voice(text, "gu"))  # "be" and "to" are Gujarati words too
        convert.assert_not_called()
        self.assertIn("VPN", creatures.question("goose", topic, topic["points"][1], "en"))
        self.assertIn("One thing left. \x02VPN\x03.", creatures.question("sloth", topic, topic["points"][1], "en"))


class Speak(unittest.TestCase):
    def ask(self, creature, code, second_time=False, **result):
        gap = {"id": "sg_memory", "verdict": "misconception", "evidence": QUOTE, **result}
        return creatures.ask(creature, TOPIC, gap, code, second_time).replace("\x02", "").replace("\x03", "")

    def test_mistake_is_quoted_back_in_the_learners_language(self):
        question = creatures.QUESTIONS["sg-vs-nacl"]["sg_memory"]["goose"]["hi"]
        self.assertEqual(self.ask("goose", "hi"), f'Toh tumhara kehna hai, "{QUOTE}". {question}')

    def test_a_gap_or_a_long_quote_is_just_asked_about(self):
        question = creatures.QUESTIONS["sg-vs-nacl"]["sg_memory"]["duck"]["en"]
        self.assertEqual(self.ask("duck", "en", verdict="missing", evidence=None), question)
        self.assertEqual(self.ask("duck", "en", evidence="word " * 20), question)

    def test_the_second_time_it_asks_differently(self):
        self.assertEqual(self.ask("sloth", "en", second_time=True),
                         "A little slower. A security group's memory. One more time?")

    def test_done_and_wrong_topic_exist_in_every_language(self):
        nothing = [{"id": p["id"], "verdict": "missing", "evidence": None} for p in TOPIC["points"]]
        for code in ("en", "hi", "gu"):
            for creature in creatures.CREATURES:
                done = creatures.first_line(creature, TOPIC, nothing, None, code)["text"]
                self.assertTrue(done.startswith(creatures.CREATURES[creature]["done"][code]))
                self.assertIn(TOPIC["title"], creatures.first_line(creature, TOPIC, nothing, nothing[0], code)["text"])


class Reactions(unittest.TestCase):
    def test_every_creature_reacts_in_its_own_words_and_every_language(self):
        self.assertEqual(set(creatures.REACTIONS), set(creatures.CREATURES))
        for moment in ("got_it", "stuck", "lead", "solved", "revise"):
            for code in ("en", "hi", "gu"):
                options = [creatures.REACTIONS[c][moment] for c in creatures.CREATURES]
                lines = [o[code] for option in options for o in (option if isinstance(option, list) else [option])]
                self.assertEqual(len(set(lines)), len(lines))
                self.assertEqual(len(lines), {"got_it": 15, "stuck": 10}.get(moment, 5))
                for line in lines:
                    with self.subTest(line):
                        self.assertTrue(line.isascii() and len(line.split()) <= 20)
                        self.assertNotRegex(line.lower(), r"\b(quack|honk|wrong|mistake|master)")


class Languages(unittest.TestCase):
    def test_a_very_short_answer_keeps_the_language(self):
        self.assertEqual(language.detect("Network ACL.", "gu"), "gu")
        self.assertEqual(language.detect("Network ACL."), "en")
        self.assertEqual(language.detect("It keeps working until someone deletes the key.", "gu"), "en")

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
        for creature in creatures.REACTIONS.values():
            for option in creature.values():
                lines += [o["gu"] for o in (option if isinstance(option, list) else [option])]
        lines += [m["gu"].replace("{short}", "") for creature in creatures.PATTERNS.values() for m in creature.values()]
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
