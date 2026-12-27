"""Offline tests for Wobble: the interview keeps a straight face, hints are marked, nothing is lost.

Run:  .venv\\Scripts\\python -m unittest tests.test_wobble
"""
from contextlib import contextmanager
import re
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app import creatures, engine, language, main

TOPIC = "sg-vs-nacl"
IDEAS = [p["id"] for p in engine.TOPICS[TOPIC]["points"]]
FACTS = {p["id"]: p["fact"] for p in engine.TOPICS[TOPIC]["points"]}


def says(verdict, evidence):
    return {"verdict": verdict, "evidence": evidence}


@contextmanager
def model(**said):
    def chat_json(system, user, schema, name, **_):
        return {point: said.get(point, says("missing", "")) for point in schema["properties"]}
    with patch("app.sarvam.chat_json", side_effect=chat_json), patch("app.sarvam.prism_verify", return_value=None):
        yield


def teach(words, **more):
    main.judged.cache_clear()
    return main.teach(main.Explanation(topic=TOPIC, creature="wobble", words=words, **more))


def answer(data, words):
    return main.answer(main.Answer(lesson=data["lesson"], words=words))


def here(data):
    return main.LessonId(lesson=data["lesson"])


class OnThePage(unittest.TestCase):
    def test_only_wobble_is_offered(self):
        self.assertEqual([c["id"] for c in main.content()["creatures"]], ["wobble"])

    def test_every_own_line_can_be_spoken_in_gujarati(self):
        own = [o["gu"] for o in creatures.OPENINGS["wobble"].values()] + [o["gu"] for o in creatures.REACTIONS["wobble"]["noted"]]
        for line in own:
            with self.subTest(line):
                self.assertTrue(line.isascii())
                self.assertEqual([w for w in re.findall(r"\w+", line) if w.lower() not in language.GUJARATI], [])

    def test_the_reaction_is_the_start_of_the_line(self):
        with model(sg_memory=says("misconception", "it forgets")):
            data = teach("I think it forgets everything.")
        with model(sg_memory=says("correct", "it does remember them")):
            line = answer(data, "Oh no, it does remember them.")["line"]
        self.assertTrue(line["text"].startswith(line["reaction"] + " "))
        self.assertEqual(line["reaction"], "Oh! That clicked!")


class InterviewRoom(unittest.TestCase):
    def test_one_follow_up_and_no_verdict_in_the_lines(self):
        for verdict in ("correct", "missing"):
            with model(sg_memory=says("misconception", "it forgets")):
                data = teach("I think it forgets everything.", mode="interview")
            self.assertEqual((data["asked"], data["questions"]), ("sg_memory", 1))
            with model(sg_memory=says(verdict, "it does remember them")):
                data = answer(data, "Oh no, it does remember them.")
            self.assertIsNone(data["asked"])
            self.assertIsNone(data["got_it"])
            self.assertIsNotNone(data["situation"])
            self.assertTrue(data["line"]["text"].startswith("Thanks, I have that."), data["line"]["text"])

    def test_a_perfect_answer_is_not_praised_yet(self):
        with model(**{i: says("correct", "all of it") for i in IDEAS}):
            data = teach("I know all of it.", mode="interview")
        self.assertTrue(data["line"]["text"].startswith("Thanks, I have that."))
        self.assertIsNotNone(data["situation"])

    def test_no_hints(self):
        with model(sg_memory=says("misconception", "it forgets")):
            data = teach("I think it forgets everything.", mode="interview")
        with self.assertRaises(HTTPException) as caught:
            main.hint(here(data))
        self.assertEqual(caught.exception.status_code, 409)


class Hints(unittest.TestCase):
    def setUp(self):
        with model(sg_memory=says("misconception", "it forgets")):
            self.data = teach("I think it forgets everything.")

    def test_first_a_smaller_question_then_the_idea(self):
        first, second = main.hint(here(self.data)), main.hint(here(self.data))
        self.assertEqual((first["told"], second["told"]), (False, True))
        self.assertIn("Step one", first["line"]["text"])
        self.assertNotIn("stateful", first["line"]["text"].lower())
        self.assertIn(FACTS["sg_memory"], second["line"]["text"])

    def test_only_an_idea_that_was_told_counts_as_help(self):
        main.hint(here(self.data))
        with model(sg_memory=says("correct", "it does remember them")):
            data = answer(self.data, "It does remember them.")
        self.assertEqual(main.finish(here(data))["helped"], [])

        main.hint(here(data)), main.hint(here(data))
        with model(**{data["asked"]: says("correct", "the reply just leaves")}):
            after = answer(data, "Then the reply just leaves.")
        self.assertEqual(main.finish(here(after))["helped"], [data["asked"]])

    def test_an_idea_that_was_told_but_did_not_land_is_not_listed_as_help(self):
        main.hint(here(self.data)), main.hint(here(self.data))
        with model():
            data = answer(self.data, "I still do not know.")
        self.assertEqual(main.finish(here(data))["helped"], [])


class PressureRound(unittest.TestCase):
    def test_it_starts_at_the_situation_in_the_chosen_language(self):
        data = main.situation(main.Scenario(topic=TOPIC, creature="wobble", language="gu"))
        self.assertEqual(data["situation"]["text"], engine.TOPICS[TOPIC]["scenario"]["text"]["gu"])
        self.assertNotIn("revision", data)
        with model(sc_cause=says("correct", "the network ACL blocks it")):
            done = main.apply(main.Answer(lesson=data["lesson"], words="I think the network ACL blocks it."))
        self.assertEqual({r["id"]: r["verdict"] for r in done["results"]}, {"sc_cause": "correct", "sc_fix": "missing"})


class StopAndRetry(unittest.TestCase):
    def setUp(self):
        with model(sg_memory=says("correct", "it remembers"), rule_type=says("misconception", "deny it there")):
            self.data = teach("A security group: it remembers, and you can deny it there.")

    def test_stopping_early_still_gives_a_briefing_without_the_situation(self):
        done = main.finish(here(self.data))
        self.assertEqual((done["results"], set(done["revision"])), ([], set(IDEAS)))
        self.assertEqual({r["verdict"] for r in done["now"]}, {"correct", "misconception", "missing"})

    def test_fix_my_wobbles_starts_with_the_mistake_and_keeps_what_clicked(self):
        again = main.retry(here(self.data))
        self.assertNotEqual(again["lesson"], self.data["lesson"])
        self.assertEqual((again["asked"], again["came_across"], again["questions"]), ("rule_type", 1, 1))
        self.assertIn('I heard, "deny it there".', again["line"]["text"])

    def test_nothing_left_to_fix_goes_to_a_real_situation(self):
        with model(**{i: says("correct", "all of it") for i in IDEAS}):
            data = teach("I know all of it.")
        again = main.retry(here(data))
        self.assertIsNone(again["asked"])
        self.assertIsNotNone(again["situation"])


if __name__ == "__main__":
    unittest.main()
