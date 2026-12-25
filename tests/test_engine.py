"""Offline tests. They use no credits and no internet.

Run:  .venv\\Scripts\\python -m unittest tests.test_engine
"""
import unittest
from unittest.mock import patch

from app import engine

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
    def run_with(self, model_output):
        with patch("app.sarvam.chat_json", return_value=model_output):
            results = engine.assess("sg-vs-nacl", SAID)["results"]
        return {r["id"]: r for r in results}

    def test_verdict_without_a_real_quote_becomes_unclear(self):
        out = self.run_with({
            "sg_memory": {"verdict": "misconception", "evidence": "Security groups stateless hote hain"},
            "nacl_reply": {"verdict": "correct", "evidence": "NACL stateless hota hai"},
        })
        self.assertEqual(out["sg_memory"]["verdict"], "misconception")
        self.assertEqual(out["nacl_reply"]["verdict"], "unclear")

    def test_skipped_or_broken_points_do_not_crash(self):
        out = self.run_with({"level": "nonsense", "rule_type": {"verdict": "missing", "evidence": ""}})
        self.assertEqual(out["level"]["verdict"], "unclear")
        self.assertEqual(out["rule_type"]["verdict"], "missing")
        self.assertEqual(len(out), 5)

    def test_browser_never_receives_the_facts(self):
        text = str(engine.public_topics())
        self.assertNotIn("fact", text)
        self.assertNotIn("stateful", text)


if __name__ == "__main__":
    unittest.main()
