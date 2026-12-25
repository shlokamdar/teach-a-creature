"""Offline checks on topics.json. They catch typos, not wrong facts. You check the facts.

Run:  .venv\\Scripts\\python -m unittest tests.test_content
"""
import re
import unittest
from urllib.parse import urlparse

from app import engine

AWS_HOSTS = {"docs.aws.amazon.com", "aws.amazon.com", "repost.aws"}


class Content(unittest.TestCase):
    def test_three_topics_with_five_points_and_a_scenario(self):
        self.assertEqual(len(engine.TOPICS), 3)
        for topic in engine.TOPICS.values():
            with self.subTest(topic["id"]):
                self.assertEqual(len(topic["points"]), 5)
                self.assertEqual(len(topic["scenario"]["points"]), 2)
                self.assertTrue(topic["scenario"]["text"].endswith("?"))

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
            text = " ".join([topic["title"], topic["prompt"], *(p["label"] for p in topic["points"])])
            self.assertIsNone(re.search(spoilers, text, re.IGNORECASE), topic["id"])

    def test_browser_never_receives_scenarios_or_facts(self):
        for topic in engine.public_topics():
            self.assertEqual(set(topic), {"id", "title", "prompt", "points"})
            for p in topic["points"]:
                self.assertEqual(set(p), {"id", "label"})


if __name__ == "__main__":
    unittest.main()
