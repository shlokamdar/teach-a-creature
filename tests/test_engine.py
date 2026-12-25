"""Offline tests. They use no credits and no internet.

Run:  .venv\\Scripts\\python -m unittest tests.test_engine
"""
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from app import engine, sarvam

# The real transcript and the real model quote from the first API test.
SAID = "Security groups stateless hote hain, isiliye reply ke liye outbound rule nahi dalna padta."
MODEL_QUOTE = "Security groups stateless hote hain, isiliye reply ke ke liye outbound rule nahi dalna padta."


class FindEvidence(unittest.TestCase):
    def test_exact_part_is_found(self):
        self.assertEqual(engine.find_evidence("security groups STATELESS hote hain", SAID),
                         "Security groups stateless hote hain")

    def test_repeated_word_is_forgiven_and_real_words_are_shown(self):
        self.assertEqual(engine.find_evidence(MODEL_QUOTE, SAID), SAID.rstrip("."))

    def test_changed_word_is_rejected(self):
        self.assertIsNone(engine.find_evidence("Security groups stateful hote hain", SAID))

    def test_dropped_nahi_is_rejected(self):
        self.assertIsNone(engine.find_evidence("reply ke liye outbound rule dalna padta", SAID))

    def test_invented_or_empty_quote_is_rejected(self):
        self.assertIsNone(engine.find_evidence("Network ACLs are stateless", SAID))
        self.assertIsNone(engine.find_evidence("", SAID))


class Assess(unittest.TestCase):
    def run_with(self, first, second=None):
        """first and second are the model's answers to the two calls."""
        answers = [first, second if second is not None else sarvam.SarvamError("busy")]
        with patch("app.sarvam.chat_json", side_effect=answers) as calls:
            results = engine.assess("sg-vs-nacl", SAID)["results"]
        self.calls = calls.call_count
        return {r["id"]: r for r in results}

    def all_missing(self, **changes):
        points = engine.TOPICS["sg-vs-nacl"]["points"]
        return {**{p["id"]: {"verdict": "missing", "evidence": ""} for p in points}, **changes}

    def test_real_quotes_need_one_call_only(self):
        out = self.run_with(self.all_missing(
            sg_memory={"verdict": "misconception", "evidence": "Security groups stateless hote hain"}))
        self.assertEqual(out["sg_memory"]["verdict"], "misconception")
        self.assertEqual(self.calls, 1)

    def test_fake_quote_gets_a_second_opinion_for_that_point_only(self):
        out = self.run_with(
            self.all_missing(sg_reply={"verdict": "misconception", "evidence": "a made up quote"}),
            {"1": {"meaning": "", "agrees_with": [], "conflicts_with": ["level"]},
             "2": {"meaning": "", "agrees_with": ["sg_reply"], "conflicts_with": []}})
        self.assertEqual(out["sg_reply"]["verdict"], "correct")
        self.assertEqual(out["level"]["verdict"], "missing")
        self.assertEqual(self.calls, 2)

    def test_if_the_second_opinion_fails_we_say_not_sure(self):
        out = self.run_with(self.all_missing(level="nonsense"))
        self.assertEqual(out["level"], {"id": "level", "label": out["level"]["label"],
                                        "verdict": "unclear", "evidence": None})

    def test_browser_never_receives_the_facts(self):
        text = str(engine.public_topics())
        self.assertNotIn("fact", text)
        self.assertNotIn("stateful", text)


class BySentence(unittest.TestCase):
    def run_with(self, model_output, explanation=SAID):
        points = engine.TOPICS["sg-vs-nacl"]["points"]
        with patch("app.sarvam.chat_json", return_value=model_output):
            return engine.judge_by_sentence(points, explanation)

    def test_splits_at_sentences_and_long_commas_only(self):
        self.assertEqual(engine.split_parts(SAID), [
            "Security groups stateless hote hain,",
            "isiliye reply ke liye outbound rule nahi dalna padta.",
        ])
        self.assertEqual(len(engine.split_parts("So, yes, a role is temporary. It expires.")), 2)
        self.assertEqual(len(engine.split_parts("word " * 90)), 1)
        self.assertEqual(len(engine.split_parts("This is one part. " * 40)), 20)

    def test_wrong_reason_and_right_result_are_both_kept(self):
        out = self.run_with({
            "1": {"meaning": "", "agrees_with": [], "conflicts_with": ["sg_memory"]},
            "2": {"meaning": "", "agrees_with": ["sg_reply"], "conflicts_with": []},
        })
        self.assertEqual(out["sg_memory"], {"verdict": "misconception", "evidence": "Security groups stateless hote hain"})
        self.assertEqual(out["sg_reply"]["verdict"], "correct")
        self.assertEqual(out["level"]["verdict"], "missing")

    def test_a_mistake_outranks_a_right_part_and_both_at_once_is_unclear(self):
        out = self.run_with({
            "1": {"meaning": "", "agrees_with": ["level", "rule_type"], "conflicts_with": ["rule_type"]},
            "2": {"meaning": "", "agrees_with": [], "conflicts_with": ["level"]},
        })
        self.assertEqual(out["level"]["verdict"], "misconception")
        self.assertEqual(out["rule_type"]["verdict"], "unclear")

    def test_broken_output_does_not_crash(self):
        out = self.run_with({"1": "nonsense", "2": {"agrees_with": ["made_up"], "conflicts_with": None}})
        self.assertEqual({r["verdict"] for r in out.values()}, {"missing"})


class Transcribe(unittest.TestCase):
    def run_with(self, *texts):
        replies = [SimpleNamespace(text=t, language_code="gu-IN") for t in texts]
        fake = SimpleNamespace(dictate=SimpleNamespace(transcribe=lambda **_: replies.pop(0)))
        with patch("app.sarvam.client", return_value=fake):
            return sarvam.transcribe(b"audio", "audio/webm")

    def test_returns_text_and_language(self):
        self.assertEqual(self.run_with(" Role vaparish. "), {"text": "Role vaparish.", "language": "Gujarati"})

    def test_never_shows_gujarati_script(self):
        native = "\u0ab0\u0acb\u0ab2"
        self.assertEqual(self.run_with(native, "Role")["text"], "Role")
        with self.assertRaises(sarvam.SarvamError):
            self.run_with(native, native)

    def test_silence_is_explained(self):
        with self.assertRaises(sarvam.SarvamError):
            self.run_with("  ")


if __name__ == "__main__":
    unittest.main()
