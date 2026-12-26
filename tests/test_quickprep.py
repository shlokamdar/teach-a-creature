"""Offline tests for Interview in 15 minutes? (Quick Prep) and My Wobbles independent revisit.

Run:  .venv\\Scripts\\python -m unittest tests.test_quickprep
"""
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import main


class QuickPrepAndWobblesTests(unittest.TestCase):
    def setUp(self):
        self.web = TestClient(main.app)

    def test_quickprep_sizes_plan_to_duration_and_verifies_quotes(self):
        def fake_chat(system, user, schema, name, **_):
            if name == "quickprep_plan":
                count = sum(1 for k in schema["properties"] if k.startswith("c"))
                out = {
                    "title": "AWS Networking Sprint",
                    "plan_summary": f"Focused {count}-concept sprint.",
                    "scenario_question": "Users time out on HTTPS. What is blocking replies?",
                    "scenario_fact": "The network ACL lacks an outbound allow rule.",
                    "remember_1": "Security groups are stateful.",
                    "remember_2": "Network ACLs are stateless.",
                    "remember_3": "Allow ephemeral return traffic on NACLs.",
                }
                for i in range(1, count + 1):
                    out[f"c{i}"] = {
                        "concept": f"Priority {i}",
                        "priority": "high" if i <= 2 else "core",
                        "misconception_watch": "Confusing stateful vs stateless",
                        "question": f"Explain priority {i} out loud?",
                        "key_fact": f"Fact for priority {i}.",
                    }
                return out
            if name == "quickprep_assess":
                return {
                    "verdict": "steady",
                    # Fabricated quote not in user's words -> must downgrade from steady to getting!
                    "evidence": "not actually said",
                    "feedback": "Good start.",
                    "revision_note": "Keep this crisp.",
                    "follow_up": "Add one concrete detail.",
                }
            raise AssertionError(name)

        with patch("app.sarvam.chat_json", side_effect=fake_chat):
            plan5 = self.web.post("/api/quickprep/plan", json={"minutes": 5, "topic_id": "sg-vs-nacl"}).json()
            self.assertEqual(len(plan5["items"]), 3)  # 2 concepts + 1 scenario
            plan15 = self.web.post("/api/quickprep/plan", json={"minutes": 15, "topic_id": "sg-vs-nacl"}).json()
            self.assertEqual(len(plan15["items"]), 5)  # 4 concepts + 1 scenario
            self.assertEqual(len(plan15["three_to_remember"]), 3)

            assessed = self.web.post("/api/quickprep/assess", json={
                "session_id": plan15["session_id"],
                "item_id": "qp-1",
                "words": "Security groups remember connections.",
            }).json()
            self.assertEqual(assessed["verdict"], "getting")
            self.assertIsNone(assessed["evidence"])

    def test_wobble_revisit_generates_fresh_question_and_checks_evidence(self):
        def fake_chat(system, user, schema, name, **_):
            if name == "revisit_q":
                self.assertIn("Old question here", user)
                return {"question": "In an incident where a service slows down, how would you apply this?"}
            if name == "revisit_assess":
                return {
                    "status": "Steady",
                    "evidence": "remember connections automatically",
                    "feedback": "Well applied in your own words!",
                    "revision_note": "Stateful means return traffic is allowed automatically.",
                }
            raise AssertionError(name)

        with patch("app.sarvam.chat_json", side_effect=fake_chat):
            q = self.web.post("/api/wobbles/revisit", json={
                "mode": "question",
                "topic": "Security groups",
                "concept": "Remembering connections",
                "issue": "Called it stateless",
                "previous_question": "Old question here",
                "language": "en",
            }).json()
            self.assertIn("incident", q["question"])

            res = self.web.post("/api/wobbles/revisit", json={
                "mode": "assess",
                "topic": "Security groups",
                "concept": "Remembering connections",
                "issue": "Called it stateless",
                "previous_question": q["question"],
                "words": "Security groups remember connections automatically so return traffic works.",
                "language": "en",
            }).json()
            self.assertEqual(res["status"], "Steady")
            self.assertEqual(res["evidence"], "remember connections automatically")


if __name__ == "__main__":
    unittest.main()
