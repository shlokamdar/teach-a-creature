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
        with patch("app.sarvam.chat_json", side_effect=answers) as calls, \
                patch("app.sarvam.prism_verify", return_value=None):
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
        res = self.run_with(" Role vaparish. ")
        self.assertEqual(res["text"], "Role vaparish.")
        self.assertEqual(res["language"], "Gujarati")
        self.assertEqual(res["provider"], "dictate")

    def test_never_shows_gujarati_script(self):
        native = "\u0ab0\u0acb\u0ab2"
        self.assertEqual(self.run_with(native, "Role")["text"], "Role")
        with self.assertRaises(sarvam.SarvamError):
            self.run_with(native, native)

    def test_silence_is_explained(self):
        with self.assertRaises(sarvam.SarvamError):
            self.run_with("  ")

    def test_saaras_codemix_and_translit_modes(self):
        seen = []

        def fake_stt(**kwargs):
            seen.append(kwargs)
            return SimpleNamespace(
                transcript="Security groups \u0938\u094d\u091f\u0947\u091f\u092b\u0941\u0932 \u0939\u094b\u0924\u0947 \u0939\u0948\u0902",
                language_code="hi-IN",
                language_probability=0.92,
            )

        fake = SimpleNamespace(speech_to_text=SimpleNamespace(transcribe=fake_stt))
        with patch("app.sarvam.client", return_value=fake):
            res = sarvam.transcribe_saaras(b"audio", "audio/webm", mode="codemix", language_code="hi-IN", keyterms=["Security groups"])
        self.assertEqual(res["provider"], "saaras")
        self.assertEqual(res["mode"], "codemix")
        self.assertEqual(res["script"], "codemix")
        self.assertEqual(res["language"], "Hindi")
        self.assertEqual(seen[0]["model"], "saaras:v4")
        self.assertEqual(seen[0]["keyterms"], ["Security groups"])

    def test_single_transcribe_endpoint_never_calls_both_providers(self):
        from fastapi.testclient import TestClient
        from app import main
        web = TestClient(main.app)
        with patch("app.sarvam.transcribe_saaras", return_value={"text": "Redis cache", "language": "English", "provider": "saaras"}) as s_mock, \
                patch("app.sarvam.transcribe") as d_mock:
            res = web.post("/api/transcribe", headers={"Content-Type": "audio/webm", "X-STT-Provider": "saaras"}, content=b"123")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["provider"], "saaras")
        s_mock.assert_called_once()
        d_mock.assert_not_called()

    def test_opt_in_compare_runs_both_on_demand(self):
        from fastapi.testclient import TestClient
        from app import main
        web = TestClient(main.app)
        with patch("app.sarvam.transcribe", return_value={"text": "Security group stateful", "language": "English", "provider": "dictate"}), \
                patch("app.sarvam.transcribe_saaras", return_value={"text": "Security group stateful", "language": "Hindi", "provider": "saaras"}):
            res = web.post("/api/transcribe/compare", headers={"Content-Type": "audio/webm"}, content=b"123")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["dictate"]["ok"])
        self.assertTrue(res.json()["saaras"]["ok"])


class PrismVerification(unittest.TestCase):
    def _base_judge(self, **overrides):
        points = engine.TOPICS["sg-vs-nacl"]["points"]
        out = {p["id"]: {"verdict": "missing", "evidence": ""} for p in points}
        out.update(overrides)
        return out

    def _run(self, words, chat_out, prism_out):
        with patch("app.sarvam.chat_json", return_value=chat_out), \
                patch("app.sarvam.prism_verify", return_value=prism_out):
            return engine.assess("sg-vs-nacl", words)

    def test_correct_and_contradicted_agreement_sets_evidence_checked(self):
        words = "Security groups are stateful, while Network ACLs are stateless."
        out = self._run(
            words,
            self._base_judge(
                sg_memory={"verdict": "correct", "evidence": "Security groups are stateful"},
                nacl_reply={"verdict": "misconception", "evidence": "Network ACLs are stateless"},
            ),
            {
                "sg_memory": {"decision": "correct", "confidence": 0.91, "probabilities": {"correct": 0.91}},
                "sg_reply": {"decision": "not_addressed", "confidence": 0.95, "probabilities": {"not_addressed": 0.95}},
                "nacl_reply": {"decision": "contradicted", "confidence": 0.88, "probabilities": {"contradicted": 0.88}},
                "level": {"decision": "not_addressed", "confidence": 0.99, "probabilities": {"not_addressed": 0.99}},
                "rule_type": {"decision": "not_addressed", "confidence": 0.99, "probabilities": {"not_addressed": 0.99}},
            },
        )
        self.assertTrue(out["evidence_checked"])
        by_id = {r["id"]: r for r in out["results"]}
        self.assertEqual(by_id["sg_memory"]["verdict"], "correct")
        self.assertFalse(by_id["sg_memory"]["prism"]["uncertain"])
        self.assertEqual(by_id["nacl_reply"]["verdict"], "misconception")

    def test_incomplete_or_low_confidence_or_disagreement_marks_uncertain(self):
        words = "Security groups are kinda automatic for replies and work somehow."
        out = self._run(
            words,
            self._base_judge(
                sg_memory={"verdict": "correct", "evidence": "Security groups are kinda automatic"},
                sg_reply={"verdict": "correct", "evidence": "automatic for replies and work somehow"},
            ),
            {
                "sg_memory": {"decision": "incomplete", "confidence": 0.84, "probabilities": {"incomplete": 0.84}},
                "sg_reply": {"decision": "correct", "confidence": 0.48, "probabilities": {"correct": 0.48}},
                "nacl_reply": {"decision": "not_addressed", "confidence": 0.90, "probabilities": {"not_addressed": 0.90}},
                "level": {"decision": "not_addressed", "confidence": 0.90, "probabilities": {"not_addressed": 0.90}},
                "rule_type": {"decision": "not_addressed", "confidence": 0.90, "probabilities": {"not_addressed": 0.90}},
            },
        )
        self.assertTrue(out["evidence_checked"])
        by_id = {r["id"]: r for r in out["results"]}
        self.assertEqual(by_id["sg_memory"]["verdict"], "unclear")
        self.assertTrue(by_id["sg_memory"]["prism"]["uncertain"])
        self.assertEqual(by_id["sg_reply"]["verdict"], "unclear")
        self.assertTrue(by_id["sg_reply"]["prism"]["uncertain"])

    def test_unavailable_prism_never_claims_evidence_checked(self):
        words = "Security groups are stateful."
        out = self._run(
            words,
            self._base_judge(sg_memory={"verdict": "correct", "evidence": "Security groups are stateful"}),
            None,
        )
        self.assertFalse(out["evidence_checked"])
        by_id = {r["id"]: r for r in out["results"]}
        self.assertNotIn("prism", by_id["sg_memory"])


if __name__ == "__main__":
    unittest.main()
