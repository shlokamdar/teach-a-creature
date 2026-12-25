"""Offline checks on topics.json. They catch typos, not wrong facts. You check the facts.

Run:  .venv\\Scripts\\python -m unittest tests.test_content
"""
import json
import re
import unittest
from pathlib import Path
from urllib.parse import urlparse

from app import creatures, engine

AWS_HOSTS = {"docs.aws.amazon.com", "aws.amazon.com", "repost.aws"}


class Content(unittest.TestCase):
    def test_three_topics_with_five_points_and_a_scenario(self):
        self.assertEqual(len(engine.TOPICS), 3)
        for topic in engine.TOPICS.values():
            with self.subTest(topic["id"]):
                self.assertEqual(len(topic["points"]), 5)
                self.assertEqual(len(topic["scenario"]["points"]), 2)
                self.assertEqual({p["side"] for p in topic["points"]}, {"a", "b", "both"})
                self.assertTrue(all(p["name"] for p in topic["points"]))
                self.assertEqual(len(topic["sides"]), 2)
                self.assertEqual(set(topic["scenario"]["text"]), {"en", "hi", "gu"})
                for text in topic["scenario"]["text"].values():
                    self.assertTrue(text.endswith("?") and text.isascii())

    def test_every_point_is_complete_and_cites_aws(self):
        for topic in engine.TOPICS.values():
            points = topic["points"] + topic["scenario"]["points"]
            ids = [p["id"] for p in points]
            self.assertEqual(len(ids), len(set(ids)), "duplicate point id")
            for p in points:
                with self.subTest(f"{topic['id']}/{p['id']}"):
                    self.assertRegex(p["id"], r"^[a-z_]+$")
                    for field in ("label", "fact", "misconception"):
                        self.assertTrue(p[field].strip())
                    self.assertTrue(p["sources"])
                    for url in p["sources"]:
                        self.assertEqual(urlparse(url).scheme, "https")
                        self.assertIn(urlparse(url).hostname, AWS_HOSTS)

    def test_labels_and_prompts_do_not_give_answers_away(self):
        spoilers = r"stateful|stateless|synchronous|temporary|long-term|high availability"
        for topic in engine.public_topics():
            text = " ".join([topic["title"], topic["prompt"], *(p["label"] for p in topic["points"]),
                             *(p["short"] for p in topic["points"])])
            self.assertIsNone(re.search(spoilers, text, re.IGNORECASE), topic["id"])

    def test_the_learner_never_sees_notes_for_the_judge(self):
        for topic_id in engine.TOPICS:
            for item in engine.revision(topic_id).values():
                self.assertNotRegex(item["fact"], r"bonus|not required|also counts")

    def test_browser_never_receives_scenarios_or_facts(self):
        for topic in engine.public_topics():
            self.assertEqual(set(topic), {"id", "title", "prompt", "sides", "made_by_ai", "points"})
            for p in topic["points"]:
                self.assertEqual(set(p), {"id", "label", "short", "side"})


class Cases(unittest.TestCase):
    def test_every_case_uses_real_topics_points_and_verdicts(self):
        cases = json.loads((Path(__file__).parent / "cases.json").read_text(encoding="utf-8"))
        self.assertEqual(len(cases), 22)
        for case in cases:
            with self.subTest(case["id"]):
                points = {p["id"] for p in engine.TOPICS[case["topic"]]["points"]}
                self.assertLessEqual(set(case["expected"]), points)
                self.assertLessEqual(set(case["expected"].values()), {"correct", "misconception"})


class FollowUpCases(unittest.TestCase):
    def test_every_case_uses_real_questions_and_points(self):
        cases = json.loads((Path(__file__).parent / "followup_cases.json").read_text(encoding="utf-8"))
        self.assertEqual(len({c["id"] for c in cases}), 26)
        for case in cases:
            with self.subTest(case["id"]):
                topic = engine.TOPICS[case["topic"]]
                self.assertLessEqual(set(case["expected"].values()), {"correct", "misconception", "missing"})
                if "asked" in case:
                    self.assertEqual(set(case["expected"]), {case["asked"]})
                    self.assertIn(case["creature"], creatures.QUESTIONS[case["topic"]][case["asked"]])
                else:
                    self.assertEqual(set(case["expected"]), {p["id"] for p in topic["scenario"]["points"]})


if __name__ == "__main__":
    unittest.main()
