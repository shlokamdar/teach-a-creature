"""Offline tests for lessons about any topic. They use no credits and no internet.

Run:  .venv\\Scripts\\python -m unittest tests.test_lessons
"""
from contextlib import contextmanager
import re
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app import creatures, engine, lessons, main, sarvam


def draft(**changes):
    ideas = {i: {"label": f"What is {i}?", "short": f"Idea {i}", "fact": f"{i} fact", "misconception": f"{i} mistake",
                 "probe": f"Is {i} always so?"}
             for i in lessons.IDEAS + lessons.SITUATION}
    return {"suitable": True, "title": "Chai", "prompt": "Explain chai.", "situation": "The milk is gone. What now?",
            **ideas, **changes}


@contextmanager
def model(lesson, believes_mistakes_about=(), verdicts=None):
    """A pretend model that writes, checks and judges."""
    def chat_json(system, user, schema, name, **_):
        model.sent.append((name, user))
        if name == "lesson":
            return lesson
        if name == "check":
            return {n: "true" if "fact" in text or any(f"{i} mistake" in text for i in believes_mistakes_about) else "false"
                    for n, text in re.findall(r"^(\d+)\. (.*)$", user, re.M)}
        return {i: (verdicts or {}).get(i, {"verdict": "missing", "evidence": ""}) for i in schema["properties"]}
    model.sent = []
    with patch("app.sarvam.chat_json", side_effect=chat_json), patch("app.sarvam.prism_verify", return_value=None):
        yield


class Check(unittest.TestCase):
    def test_ideas_pass_only_if_the_checker_agrees_on_both_halves(self):
        with model(None, ["p2"]):
            problems = lessons.check(draft())
        self.assertEqual([i for i, problem in problems.items() if problem], ["p2"])
        self.assertIn("mistake", problems["p2"])

    def test_the_checker_is_not_told_which_is_which_and_sees_the_situation(self):
        with model(None):
            lessons.check(draft())
        sent = model.sent[0][1]
        self.assertEqual(len(re.findall(r"^\d+\. ", sent, re.M)), 18)
        self.assertNotIn("misconception", sent)
        self.assertEqual(sent.count("Situation: The milk is gone."), 4)

    def test_an_incomplete_idea_is_dropped(self):
        with model(None):
            self.assertEqual(lessons.check(draft(p3={"label": "p3?"}))["p3"], "incomplete")


class Make(unittest.TestCase):
    def test_a_good_lesson_keeps_only_what_passed(self):
        with model(draft(), ["p2", "s1"]):
            topic = lessons.make("chai")
        self.assertEqual([p["id"] for p in topic["points"]], ["p1", "p3", "p4", "p5", "p6"])
        self.assertEqual([p["id"] for p in topic["scenario"]["points"]], ["s2"])
        self.assertIs(engine.find_topic(topic["id"]), topic)

    def test_a_thin_lesson_gets_a_second_try_and_is_used_if_nothing_better_comes(self):
        with model(draft(), ["p1", "p2", "p3", "p4"]):
            self.assertEqual(len(lessons.make("chai")["points"]), 3)
        self.assertEqual(len(model.sent), 4)

    def test_a_lesson_that_fails_twice_is_never_shown(self):
        with model(draft(), ["p1", "p2", "p3", "p4", "p5"]), self.assertRaises(sarvam.SarvamError):
            lessons.make("chai")
        self.assertEqual([name for name, _ in model.sent], ["lesson", "check"] * 2)

    def test_an_unsuitable_topic_is_refused_at_once(self):
        with model(draft(suitable=False)), self.assertRaises(sarvam.SarvamError):
            lessons.make("something harmful")
        self.assertEqual(len(model.sent), 1)

    def test_names_do_not_give_the_answer_away(self):
        def name(label, short, fact):
            return lessons.heading({"label": label, "short": short, "fact": fact}, "Hashing vs encryption")
        self.assertEqual(name("What is a hash function?", "one-way function", "It is one-way."), "Hash function")
        self.assertEqual(name("How do hash collisions occur?", "different inputs, same hash", "Two different inputs match."), "Hash collisions")
        self.assertEqual(name("How are passwords kept?", "Password storage", "Only a hash is kept."), "Password storage")


class WholeLesson(unittest.TestCase):
    def setUp(self):
        main.made.cache_clear()
        main.judged.cache_clear()

    def test_any_topic_goes_from_name_to_map(self):
        with model(draft(), verdicts={
            "p1": {"verdict": "misconception", "evidence": "chai is always sweet"},
            "s1": {"verdict": "correct", "evidence": "use black tea"}, "s2": {"verdict": "correct", "evidence": "use black tea"},
        }):
            topic = main.new_lesson(main.NewTopic(topic="  Chai "))
            self.assertTrue(topic["made_by_ai"])
            self.assertNotIn("fact", str(topic))
            self.assertEqual(main.new_lesson(main.NewTopic(topic="chai"))["id"], topic["id"])
            self.assertEqual(len(model.sent), 2, "the same topic must not be written twice")

            taught = main.teach(main.Explanation(topic=topic["id"], creature="sloth", words="I think chai is always sweet."))
            self.assertEqual(taught["line"]["text"], 'You said, "chai is always sweet". Hmm. Slowly. Is p1 always so?')
            here = {"lesson": taught["lesson"]}
            data = main.answer(main.Answer(**here, words="No idea."))
            self.assertIn("<question>Is p1 always so?</question>", model.sent[-1][1])
            self.assertEqual(data["line"]["text"], "Hmm. Still not clear. It is on your map. One thing left. What is p2?")
            main.skip(main.Answer(**here))
            done = main.apply(main.Answer(**here, words="I would use black tea."))
        self.assertEqual(done["revision"]["p1"], {"fact": "p1 fact", "sources": []})

    def test_the_situation_follows_the_learners_language_and_is_translated_once(self):
        with model(draft()):
            topic = engine.find_topic(main.new_lesson(main.NewTopic(topic="chai"))["id"])
        creatures._translated.cache_clear()
        with patch("app.sarvam.translate", return_value="Doodh khatam thai gayu. Have shu?") as translate:
            for _ in range(2):
                here = creatures.situation("duck", topic, "gu")
                self.assertEqual((here["text"], here["language"], here["english"]),
                                 ("Doodh khatam thai gayu. Have shu?", "gu", "The milk is gone. What now?"))
            translate.assert_called_once()
        with patch("app.sarvam.translate", side_effect=sarvam.SarvamError("busy")):
            here = creatures.situation("duck", topic, "hi")
            self.assertEqual((here["text"], here["language"], here["english"]), ("The milk is gone. What now?", "en", None))
        self.assertIsNone(creatures.situation("duck", engine.TOPICS["roles-vs-keys"], "gu")["english"])

    def test_the_wrong_topic_and_a_lost_lesson_are_explained(self):
        with model(draft()):
            topic = main.new_lesson(main.NewTopic(topic="chai"))
            line = main.teach(main.Explanation(topic=topic["id"], creature="duck", words="I like cricket."))["line"]["text"]
        self.assertIn("anything about Chai.", line)
        with self.assertRaises(HTTPException) as caught:
            main.teach(main.Explanation(topic="ai-gone", creature="duck", words="I like cricket."))
        self.assertIn("build it again", caught.exception.detail)
        with self.assertRaises(HTTPException):
            main.new_lesson(main.NewTopic(topic=" ?! "))


if __name__ == "__main__":
    unittest.main()
