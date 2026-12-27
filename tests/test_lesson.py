"""Offline tests for the whole lesson: teach, questions, new situation, map.

Run:  .venv\\Scripts\\python -m unittest tests.test_lesson
"""
from contextlib import contextmanager
import os
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app import engine, limits, main, rounds, sarvam

TOPIC = "roles-vs-keys"
IDEAS = [p["id"] for p in engine.TOPICS[TOPIC]["points"]]


def right(evidence):
    return {"verdict": "correct", "evidence": evidence}


def mistake(evidence):
    return {"verdict": "misconception", "evidence": evidence}


@contextmanager
def model(**said):
    """A pretend model that finds only what we tell it to, and remembers what it was sent."""
    def chat_json(system, user, schema, name, **_):
        model.sent = user
        return {point: said.get(point, {"verdict": "missing", "evidence": ""}) for point in schema["properties"]}
    with patch("app.sarvam.chat_json", side_effect=chat_json), patch("app.sarvam.prism_verify", return_value=None):
        yield


def teach(words, creature="sloth", topic=TOPIC):
    main.judged.cache_clear()
    return main.teach(main.Explanation(topic=topic, creature=creature, words=words))


def answer(data, words):
    return main.answer(main.Answer(lesson=data["lesson"], words=words))


class Teach(unittest.TestCase):
    def test_a_gap_leads_to_a_question_and_keeps_the_situation_secret(self):
        with model(key_lifetime=mistake("keys expire")):
            data = teach("I think keys expire quickly.")
        self.assertEqual((data["asked"], data["questions"], data["needed"]), ("key_lifetime", 1, 4))
        self.assertIsNone(data["situation"])
        self.assertNotIn("<question>", model.sent)

    def test_no_gap_goes_straight_to_the_situation(self):
        with model(**{i: right("all of it") for i in IDEAS}):
            data = teach("I know all of it.")
        self.assertIsNone(data["asked"])
        self.assertIn("teammate", data["situation"]["text"])

    def test_the_wrong_topic_stops_there(self):
        with model():
            data = teach("I like cricket a lot.")
        self.assertIsNone(data["asked"])
        self.assertIsNone(data["situation"])


class Questions(unittest.TestCase):
    def test_it_keeps_asking_until_most_ideas_came_across(self):
        with model(key_lifetime=mistake("keys expire")):
            data = teach("I think keys expire quickly.")
        asked = [data["asked"]]
        for idea in ("key_lifetime", "role_lifetime", "storage"):
            with model(**{idea: right("this is my answer")}):
                data = answer(data, "Well, this is my answer.")
            asked.append(data["asked"])
        self.assertEqual(asked, ["key_lifetime", "role_lifetime", "storage", "attach"])
        with model(attach=right("this is my answer")):
            data = answer(data, "Well, this is my answer.")
        self.assertEqual((data["came_across"], data["asked"], data["questions"]), (4, None, 4))
        self.assertIn("teammate", data["situation"]["text"])

    def test_a_learner_who_is_stuck_is_not_kept_forever(self):
        with model(key_lifetime=mistake("keys expire")):
            data = teach("I think keys expire quickly.")
        asked = []
        while data["asked"]:
            asked.append(data["asked"])
            with model():
                data = answer(data, "I do not know this one.")
        self.assertEqual(asked, [*IDEAS, "key_lifetime"])  # every gap once, then a second try
        self.assertEqual(len(asked), rounds.MOST_QUESTIONS)
        self.assertIsNotNone(data["situation"])

    def test_one_answer_can_settle_other_gaps_too(self):
        with model(key_lifetime=mistake("keys expire")):
            data = teach("I think keys expire quickly.")
        with model(key_lifetime=right("Never"), choice=right("Never"), storage=right("a role needs no key")):
            data = answer(data, "Never. And a role needs no key.")
        verdicts = {r["id"]: r["verdict"] for r in data["results"]}
        self.assertEqual((verdicts["key_lifetime"], verdicts["storage"]), ("correct", "correct"))
        self.assertEqual(verdicts["choice"], "missing", "a one-word quote only settles the question that was asked")

    def test_the_judge_hears_the_question_and_the_earlier_mistake(self):
        with model(key_lifetime=mistake("keys expire")):
            data = teach("I think keys expire quickly.")
        with model(key_lifetime=right("When does it stop working")):
            data = answer(data, "I have no idea.")
        self.assertIn("<question>An access key. When does it stop working?</question>", model.sent)
        self.assertIn("- key_lifetime: keys expire", model.sent)
        self.assertEqual(data["came_across"], 0, "quoting the question is not an answer")
        self.assertTrue(data["line"]["text"].startswith("Hmm. Still not clear."))

    def test_every_open_mistake_reaches_the_judge_not_only_the_one_asked_about(self):
        with model(key_lifetime=mistake("keys expire"), attach=mistake("roles go on the bucket")):
            data = teach("I think keys expire, and roles go on the bucket.")
        with model():
            answer(data, "I have no idea.")
        self.assertIn("- attach: roles go on the bucket", model.sent)

    def test_it_does_not_leave_while_a_mistake_is_open(self):
        fine = {i: right("all of it") for i in IDEAS if i != "choice"}
        with model(**fine, choice=mistake("keys are better")):
            data = teach("I know all of it, and keys are better.")
        self.assertEqual((data["came_across"], data["needed"], data["asked"]), (4, 4, "choice"))
        with model():
            data = answer(data, "I have no idea.")
        self.assertEqual((data["asked"], data["open_mistakes"]), ("choice", 1), "a mistake gets a second try")
        with model():
            data = answer(data, "Still no idea.")
        self.assertIsNone(data["asked"])

    def test_the_language_is_kept_and_skipping_works(self):
        with model(key_lifetime=mistake("Access key pote expire thai jaay chhe")):
            data = teach("Access key pote expire thai jaay chhe, etle hu access key vaparish.")
        with model():
            data = answer(data, "Khabar nathi.")
        self.assertEqual(data["line"]["language"], "gu")
        with model():
            data = answer(data, "We use access keys to log in to the account, I think.")
        self.assertEqual(data["line"]["language"], "gu", "one English answer must not switch the lesson")
        data = main.skip(main.Answer(lesson=data["lesson"]))
        self.assertEqual((data["questions"], data["situation"]["language"]), (2, "gu"))
        self.assertTrue(data["situation"]["voice"])

    def test_a_lost_lesson_is_explained(self):
        with self.assertRaises(HTTPException) as caught:
            main.answer(main.Answer(lesson="gone", words="Anything"))
        self.assertIn("lost track", caught.exception.detail)


class NewSituation(unittest.TestCase):
    def setUp(self):
        with model(**{i: right("all of it") for i in IDEAS}):
            self.data = teach("I know all of it.")

    def apply(self, words):
        return main.apply(main.Answer(lesson=self.data["lesson"], words=words))

    def test_facts_and_links_arrive_only_now(self):
        self.assertNotIn("revision", self.data)
        with model(sc_now=right("deactivate the key"), sc_later=right("use a role")):
            data = self.apply("I deactivate the key and use a role.")
        self.assertIn("public GitHub repo", model.sent)
        self.assertEqual({r["id"] for r in data["results"]}, {"sc_now", "sc_later"})
        self.assertEqual((len(data["revision"]), data["questions"], data["asked"]), (7, 0, []))
        self.assertTrue(data["line"]["text"].startswith("You solved it."))

    def test_one_miss_is_enough_to_suggest_revision(self):
        with model(sc_now=right("deactivate the key")):
            self.assertTrue(self.apply("I deactivate the key.")["line"]["text"].startswith("Almost."))


class Limits(unittest.TestCase):
    def test_one_visitor_cannot_use_everything(self):
        allowed = [limits.visitor_allowed("test", 1000.0) for _ in range(limits.PER_VISITOR + 1)]
        self.assertEqual((allowed[-2], allowed[-1]), (True, False))
        self.assertTrue(limits.visitor_allowed("test", 1000.0 + limits.WINDOW + 1))

    def test_the_daily_limit_only_works_on_the_public_server(self):
        with patch.dict(os.environ, {"DAILY_CALLS": "2"}):
            self.assertEqual([limits.call_allowed(9e9) for _ in range(3)], [True, True, False])
            self.assertTrue(limits.call_allowed(9e9 + 86400))
        with patch.dict(os.environ, {"DAILY_CALLS": "1"}), patch("app.sarvam.client"):
            limits._calls.update(day=0, count=0)
            sarvam._with_retry(lambda: "fine")
            with self.assertRaises(sarvam.SarvamError):
                sarvam._with_retry(lambda: "too many")
        with patch.dict(os.environ, {"DAILY_CALLS": ""}):
            self.assertTrue(all(limits.call_allowed() for _ in range(1000)))


if __name__ == "__main__":
    unittest.main()
