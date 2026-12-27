"""Offline tests for the 5-minute Interview Rehearsal mode.

Run:  .venv\\Scripts\\python -m unittest tests.test_rehearsal
"""
import os
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import main, pdf_prep, rehearsal, sarvam


class RehearsalTests(unittest.TestCase):
    def setUp(self):
        self.web = TestClient(main.app)

    def _fake_plan(self, system, user, schema, name, **_):
        item = lambda c, q, f, t: {"concept": c, "question": q, "expected_fact": f, "misconception_watch": t, "source_note": ""}
        return {
            "summary": "Focused 5-minute rehearsal.",
            "q1": item("Stateful vs Stateless", "How do Security Groups remember return traffic?",
                       "Security groups are stateful and allow return replies automatically.", "Confusing SG with NACL"),
            "q2": item("Outbound NACL Rules", "Why does a NACL need an explicit outbound rule?",
                       "NACLs are stateless so replies require explicit outbound allow rules.", "Forgetting return rules"),
            "q3": item("Deny Rules", "Which VPC firewall lets you block a single IP explicitly?",
                       "Network ACLs support explicit deny rules.", "Saying Security Groups support deny"),
            "scenario": item("Incident Debugging", "Return packets fail on port 443 even with SG open. What do you check?",
                             "Check subnet NACL outbound ephemeral rules.", "Only editing Security Group"),
        }

    def test_starts_from_topic_hr_and_pdf_and_runs_adaptive_loop_with_prism(self):
        # 1. Start from curated topic
        with patch("app.sarvam.chat_json", side_effect=self._fake_plan):
            started = self.web.post("/api/rehearsal/start", json={"source_kind": "topic", "topic_id": "sg-vs-nacl"}).json()
        self.assertEqual(len(started["items"]), 4)
        self.assertTrue(started["items"][-1]["is_scenario"])
        sid = started["session_id"]

        # 2. Answer step with incomplete draft -> Prism & 105B mark getting + adaptive follow-up + Evidence checked
        assess_incomplete = {
            "verdict": "getting",
            "evidence": "Security groups are stateful",
            "feedback": "Good start identifying statefulness.",
            "adapted_follow_up": "What does that mean for outbound reply rules?",
            "revision_note": "Statefulness removes the need for a separate outbound rule.",
        }
        with patch("app.sarvam.chat_json", return_value=assess_incomplete), \
                patch("app.sarvam.prism_verify", return_value={"q1": {"decision": "incomplete", "confidence": 0.81, "probabilities": {"incomplete": 0.81}}}):
            a1 = self.web.post("/api/rehearsal/answer", json={
                "session_id": sid, "item_id": "q1",
                "words": "Security groups are stateful when traffic enters.",
            }).json()
        self.assertTrue(a1["evidence_checked"])
        self.assertEqual(a1["verdict"], "getting")
        self.assertIn("outbound", a1["follow_up"].lower())
        self.assertEqual(a1["evidence"], "Security groups are stateful")

        # 3. Retry with strong answer when Prism is unavailable -> evidence_checked must stay False
        assess_steady = {
            "verdict": "steady",
            "evidence": "allow return traffic automatically",
            "feedback": "Spot on!",
            "adapted_follow_up": "",
            "revision_note": "Clean explanation.",
        }
        with patch("app.sarvam.chat_json", return_value=assess_steady), \
                patch("app.sarvam.prism_verify", return_value=None):
            a1_retry = self.web.post("/api/rehearsal/answer", json={
                "session_id": sid, "item_id": "q1",
                "words": "Security groups are stateful so they allow return traffic automatically.",
            }).json()
        self.assertFalse(a1_retry["evidence_checked"])
        self.assertEqual(a1_retry["verdict"], "steady")
        self.assertEqual(a1_retry["follow_up"], "")

        # 4. Finish & build recap -> strengths, gaps, improved answer, revisit questions
        recap_reply = {
            "improved_answer": "NACLs are stateless, so both inbound and outbound return rules must allow ephemeral ports.",
            "why_better": "Names stateless evaluation and return traffic clearly.",
            "extra_revisit_1": "When would you choose an explicit NACL deny?",
            "extra_revisit_2": "How do ephemeral ports affect NACL rules?",
        }
        with patch("app.sarvam.chat_json", return_value=recap_reply):
            recap = self.web.post("/api/rehearsal/finish", json={"session_id": sid}).json()
        self.assertEqual(len(recap["strengths"]), 1)
        self.assertEqual(len(recap["gaps"]), 3)
        self.assertIn("ephemeral", recap["improved_answer"]["better_version"].lower())
        self.assertTrue(recap["revisit_questions"])

        # 5. Start from HR bank & uploaded PDF
        with patch("app.sarvam.chat_json", side_effect=self._fake_plan):
            hr_res = self.web.post("/api/rehearsal/start", json={"source_kind": "hr", "hr_category": "conflict"})
        self.assertEqual(hr_res.status_code, 200)

        pdf_prep._DOCS["doc-rh-1"] = {
            "id": "doc-rh-1", "filename": "guide.pdf", "pages": 2, "role_summary": "Backend", "full_text": "Redis",
            "topics": {"t1": {"id": "t1", "title": "Redis TTL", "source_page": "Page 1", "excerpt": "TTL eviction"}},
            "questions": {"q1": {"id": "q1", "prompt": "Explain Redis TTL.", "source_page": "Page 1", "source_type": "document"}},
        }
        with patch("app.sarvam.chat_json", side_effect=self._fake_plan):
            pdf_res = self.web.post("/api/rehearsal/start", json={"source_kind": "pdf", "doc_id": "doc-rh-1"})
        self.assertEqual(pdf_res.status_code, 200)

    def test_requires_access_code_when_enabled(self):
        with patch.dict(os.environ, {"REQUIRE_ACCESS_CODE": "1", "ACCESS_CODE_HASHES": "abc"}):
            res = self.web.post("/api/rehearsal/start", json={"source_kind": "topic", "topic_id": "sg-vs-nacl"})
        self.assertEqual(res.status_code, 401)


if __name__ == "__main__":
    unittest.main()
