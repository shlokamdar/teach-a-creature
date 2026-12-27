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
    def test_all_270_questions_are_short_fair_and_different(self):
        for topic in engine.TOPICS.values():
            for point in topic["points"]:
                questions = creatures.QUESTIONS[topic["id"]][point["id"]]
                self.assertEqual(set(questions), set(creatures.CREATURES))
                for code in ("en", "hi", "gu"):
                    lines = [q[code] for q in questions.values()]
                    self.assertEqual(len(set(lines)), 6, "two creatures ask the same thing")
                    for line in lines:
                        with self.subTest(line):
                            self.assertTrue(line.endswith("?") and line.count("?") == 1)
                            self.assertLessEqual(len(line.split()), 36)
                            self.assertTrue(line.isascii(), "must be in English letters")
                            self.assertNotRegex(line.lower(), r"\b(quack|honk|incorrect|wrong|mistake)\b")
                            self.assertFalse([w for w in point["giveaways"] if w in line.lower()])


class Openings(unittest.TestCase):
    def test_every_opening_is_short_and_different(self):
        self.assertEqual(set(creatures.OPENINGS), set(creatures.CREATURES))
        for moment in ("doubt", "missing", "again"):
            for code in ("en", "hi", "gu"):
                lines = [creatures.OPENINGS[c][moment][code] for c in creatures.CREATURES]
                self.assertEqual(len(set(lines)), 6)
                for line in lines:
                    with self.subTest(line):
                        self.assertTrue(line.endswith(".") and "?" not in line and line.isascii())
                        self.assertNotRegex(line.lower(), r"\b(quack|honk|incorrect|wrong|mistake)\b")

    def test_a_title_is_never_spoken_as_gujarati(self):
        line = creatures.WRONG_TOPIC["gu"].format(creatures.NAME.format("How to be calm"))
        with patch("app.sarvam.to_native_script") as convert:
            self.assertIn("How to be calm", creatures.for_voice(line, "gu"))  # "to" and "be" are Gujarati words too
        convert.assert_not_called()


class AnyTopic(unittest.TestCase):
    topic = {"id": "ai-1", "title": "Phishing", "points": [
        {"id": "p1", "label": "What is phishing?", "probe": "A strange SMS asks for your password. What is that?"}]}

    def ask(self, code="gu", second_time=False, **gap):
        return creatures.ask("goose", self.topic, {"id": "p1", "verdict": "missing", "evidence": None, **gap}, code, second_time)

    def test_a_gap_a_mistake_and_a_second_try_are_asked_differently(self):
        self.assertEqual(self.ask()["english"], "What is phishing?")
        mistake = self.ask("en", verdict="misconception", evidence="only by email")
        self.assertEqual((mistake["own"], mistake["english"]),
                         ('So you say, "only by email". I am not so sure.', self.topic["points"][0]["probe"]))
        self.assertEqual(self.ask("en", True, verdict="misconception", evidence="only by email")["own"], "You rushed past this one.")

    def test_only_the_question_is_translated_and_the_voice_gets_its_own_script(self):
        creatures._translated.cache_clear()
        native = "Phishing \u0ab6\u0ac1\u0a82 \u0a9b\u0ac7?"
        with patch("app.sarvam.translate", side_effect=lambda text, code, voice: native if voice else "Phishing shu chhe?") as translate, \
                patch("app.sarvam.speak", return_value=b"mp3") as speak:
            question = self.ask()
            line = creatures.first_line("goose", self.topic, [{"verdict": "correct"}], question, "gu")
            self.assertEqual(line["text"], "Tame ek vaat chhodi didhi, ane me joi lidhu. Phishing shu chhe?")
            creatures.voice(line["voice"])
        self.assertTrue(speak.call_args[0][0].endswith(native))
        self.assertEqual([c[0][0] for c in translate.call_args_list], ["What is phishing?"] * 2)

    def test_english_is_better_than_nothing(self):
        creatures._translated.cache_clear()
        with patch("app.sarvam.translate", side_effect=creatures.sarvam.SarvamError("busy")):
            self.assertEqual(creatures.in_language("What now?", "hi"), "What now?")


class Speak(unittest.TestCase):
    def ask(self, creature, code, second_time=False, **result):
        return creatures.ask(creature, TOPIC, {"id": "sg_memory", "verdict": "misconception", "evidence": QUOTE, **result},
                             code, second_time)["own"]

    def test_mistake_is_quoted_back_in_the_learners_language(self):
        question = creatures.QUESTIONS["sg-vs-nacl"]["sg_memory"]["goose"]["hi"]
        self.assertEqual(self.ask("goose", "hi"), f'Toh tumhara kehna hai, "{QUOTE}". {question}')

    def test_a_gap_or_a_long_quote_is_just_asked_about(self):
        question = creatures.QUESTIONS["sg-vs-nacl"]["sg_memory"]["duck"]["en"]
        self.assertEqual(self.ask("duck", "en", verdict="missing", evidence=None), question)
        self.assertEqual(self.ask("duck", "en", evidence="word " * 20), question)
        self.assertEqual(self.ask("duck", "en", second_time=True), f"I still don't follow this step. {question}")

    def test_done_and_wrong_topic_exist_in_every_language(self):
        nothing = [{"id": p["id"], "verdict": "missing", "evidence": None} for p in TOPIC["points"]]
        all_right = [{**r, "verdict": "correct"} for r in nothing]
        for code in ("en", "hi", "gu"):
            for creature in creatures.CREATURES:
                done = creatures.first_line(creature, TOPIC, all_right, None, code)["text"]
                self.assertTrue(done.startswith(creatures.CREATURES[creature]["done"][code]))
                self.assertIn(TOPIC["title"], creatures.first_line(creature, TOPIC, nothing, None, code)["text"])


class Reactions(unittest.TestCase):
    def test_every_creature_reacts_in_its_own_words_and_every_language(self):
        self.assertEqual(set(creatures.REACTIONS), set(creatures.CREATURES))
        for moment in ("got_it", "stuck", "lead", "solved", "revise"):
            for code in ("en", "hi", "gu"):
                options = [creatures.REACTIONS[c][moment] for c in creatures.CREATURES]
                lines = [o[code] for option in options for o in (option if isinstance(option, list) else [option])]
                self.assertEqual(len(set(lines)), len(lines))
                self.assertEqual(len(lines), {"got_it": 18, "stuck": 12}.get(moment, 6))
                for line in lines:
                    with self.subTest(line):
                        self.assertTrue(line.isascii() and len(line.split()) <= 20)
                        self.assertNotRegex(line.lower(), r"\b(quack|honk|wrong|mistake|master)")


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
        for creature in creatures.REACTIONS.values():
            for option in creature.values():
                lines += [o["gu"] for o in (option if isinstance(option, list) else [option])]
        lines += [m["gu"] for creature in creatures.OPENINGS.values() for m in creature.values()]
        lines += [topic["scenario"]["text"]["gu"] for topic in engine.TOPICS.values()]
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

    def test_all_eleven_languages_have_central_config_detection_and_tts(self):
        from fastapi.testclient import TestClient
        from app import main
        self.assertEqual(len(language.SUPPORTED), 11)
        expected_ids = {"en", "hi", "gu", "bn", "mr", "ta", "te", "kn", "ml", "pa", "od"}
        self.assertEqual(set(language.IDS), expected_ids)
        self.assertEqual(language.normalize("ta-IN"), "ta")
        self.assertEqual(language.normalize("unknown-code"), "en")

        samples = {
            "gu": "\u0ab8\u0ac7\u0a95\u0acd\u0aaf\u0ac1\u0ab0\u0abf\u0a9f\u0ac0 \u0a97\u0acd\u0ab0\u0ac1\u0aaa",
            "hi": "\u0938\u093f\u0915\u094d\u092f\u094b\u0930\u093f\u091f\u0940 \u0917\u094d\u0930\u0941\u092a",
            "mr": "\u0939\u0947 \u0928\u093f\u092f\u092e \u0906\u0939\u0947",
            "bn": "\u098f\u0987 \u09ac\u09bf\u09b7\u09df",
            "ta": "\u0b87\u0ba8\u0bcd\u0ba4 \u0bb5\u0bbf\u0ba4\u0bbf",
            "te": "\u0c08 \u0c28\u0c3f\u0c2f\u0c2e\u0c02",
            "kn": "\u0c88 \u0ca8\u0cbf\u0caf\u0cae",
            "ml": "\u0d08 \u0d28\u0d3f\u0d2f\u0d2e\u0d02",
            "pa": "\u0a07\u0a39 \u0a28\u0a3f\u0a2f\u0a2e",
            "od": "\u0b0f\u0b39\u0b3f \u0b28\u0b3f\u0b5f\u0b2e",
            "en": "Security groups are stateful.",
        }
        for lang_id, text in samples.items():
            self.assertEqual(language.detect(text), lang_id)

        creatures._translated.cache_clear()
        with patch("app.sarvam.translate", side_effect=lambda txt, c, voice: f"[{c}:{'native' if voice else 'roman'} {txt}]"), \
                patch("app.sarvam.speak", return_value=b"mp3") as speak:
            for item in language.SUPPORTED:
                lid = item["id"]
                line = creatures.line_for("What happens to reply traffic?", lid)
                self.assertEqual(line["language"], lid)
                if lid != "en":
                    self.assertIn(":roman", line["text"])
                self.assertEqual(creatures.voice(line["voice"]), b"mp3")
                if lid != "en":
                    with creatures.with_caption_script("native"):
                        native_line = creatures.line_for("What about latency?", lid)
                        self.assertIn(":native", native_line["text"])
            self.assertEqual(speak.call_count, 11)

        content = TestClient(main.app).get("/api/content").json()
        self.assertEqual({x["code"] for x in content["languages"]},
                         {"en-IN", "hi-IN", "gu-IN", "bn-IN", "mr-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN", "pa-IN", "od-IN"})


if __name__ == "__main__":
    unittest.main()
