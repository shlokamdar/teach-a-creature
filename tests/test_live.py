"""Live calls: the key stays on the server, hints are not counted as the learner's own work."""
import os
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import engine, limits, live, main, rounds, sarvam

IDS = {"VOICE_API_KEY": "voice_secret", "VOICE_ORG_ID": "org", "VOICE_WORKSPACE_ID": "space", "VOICE_APP_ID": "goose-1",
       "SARVAM_API_KEY": "sk_secret"}
TOPIC = engine.public_topics()[0]["id"]
POINTS = [p["id"] for p in engine.find_topic(TOPIC)["points"]]


class Reply:
    def __init__(self, status=200):
        self.status_code, self.text = status, "why"

    def json(self):
        return {"url": "wss://one-time", "reference_id": "r", "extra": "not passed on"}


def judge_says(right: dict, wrong: dict = None):
    """right and wrong: {idea id: quote}. The verdict needs that quote in the words."""
    def judge(points, words, context=""):
        found = {}
        for p in points:
            for verdict, quotes in (("correct", right), ("misconception", wrong or {})):
                if quotes.get(p["id"], "\0") in words:
                    found[p["id"]] = {"verdict": verdict, "evidence": quotes[p["id"]]}
        return {p["id"]: found.get(p["id"], {"verdict": "missing", "evidence": None}) for p in points}
    return patch.object(engine, "judge_together", judge)


@patch.dict(os.environ, IDS)
class LiveCallTest(unittest.TestCase):
    def setUp(self):
        self.web = TestClient(main.app)

    def start(self, language="en", creature="wobble"):
        return self.web.post("/api/live/start", json={"topic": TOPIC, "creature": creature, "language": language})

    def heard(self, lesson, words, creature=""):
        return self.web.post("/api/live/heard", json={"lesson": lesson, "words": words, "creature": creature}).json()

    def test_only_offered_when_it_is_set_up(self):
        self.assertEqual(self.web.get("/api/content").json()["live"], ["wobble"])
        for name in live.SETTINGS:
            with patch.dict(os.environ, {name: ""}):
                self.assertEqual(self.web.get("/api/content").json()["live"], [])
                self.assertEqual(self.start().status_code, 409)
                self.assertIn(name, live.check())
        self.assertEqual(self.start(creature="duck").status_code, 409)

    def test_the_key_never_reaches_the_browser(self):
        started = self.start("gu")
        self.assertIn("\u0ab6\u0ac0\u0a96\u0ab5\u0abe\u0aa1\u0acb", started.json()["brief"]["initial_bot_message"])
        with patch.object(live.httpx, "get", return_value=Reply()) as get:
            line = self.web.get("/api/live/connect/orgs/-/workspaces/-/apps/-/url",
                                headers={"X-Lesson": started.json()["lesson"]})
        self.assertEqual(line.json(), {"url": "wss://one-time", "reference_id": "r"})
        self.assertTrue(get.call_args.args[0].endswith("/orgs/org/workspaces/space/apps/goose-1/url"))
        self.assertEqual(get.call_args.kwargs["headers"], {"X-API-Key": "voice_secret"})
        self.assertNotIn("_secret", started.text + line.text)

    def test_one_line_for_each_call(self):
        lesson = self.start().json()["lesson"]
        with patch.object(live.httpx, "get", return_value=Reply()) as get:
            for expected in (200, 403):
                self.assertEqual(self.web.get("/api/live/connect/x", headers={"X-Lesson": lesson}).status_code, expected)
            self.assertEqual(self.web.get("/api/live/connect/x").status_code, 403)
            self.assertEqual(get.call_count, 1)

    def test_sarvam_errors_are_explained(self):
        for status, word in ((401, "VOICE_API_KEY"), (403, "workspace"), (404, "commit"), (500, "try again")):
            lesson = self.start().json()["lesson"]
            with patch.object(live.httpx, "get", return_value=Reply(status)), patch("builtins.print"):
                reply = self.web.get("/api/live/connect/x", headers={"X-Lesson": lesson})
            self.assertEqual(reply.status_code, 502)
            self.assertIn(word, reply.json()["error"])

    def test_the_check_says_what_is_wrong(self):
        with patch.object(live.httpx, "get", return_value=Reply()):
            self.assertEqual(live.check(), "OK. Live calls can connect.")
        with patch.object(live.httpx, "get", return_value=Reply(401)), patch("builtins.print"):
            self.assertIn("VOICE_API_KEY", live.check())

    def test_daily_limit(self):
        with patch.dict(os.environ, {"DAILY_LIVE_CALLS": "2"}), patch.dict(limits._live, {"day": 0, "count": 0}):
            self.assertEqual([limits.live_call_allowed(now=900000) for _ in range(3)], [True, True, False])
            self.assertTrue(limits.live_call_allowed(now=990000))

    def test_a_mistake_can_be_put_right_and_hints_are_marked(self):
        lesson = self.start().json()["lesson"]
        a, b, c = POINTS[:3]
        right = {a: "this is my own idea", b: "you should always check twice", c: "a third idea of mine"}
        with judge_says(right, {a: "it works by magic only"}), \
                patch.object(main.creatures, "situation", return_value={"text": "s"}):
            now = self.heard(lesson, "I think it works by magic only")
            self.assertEqual((now["open_mistakes"], now["came_across"]), (1, 0))
            now = self.heard(lesson, "No, this is my own idea", "Magic? Really?")
            self.assertEqual((now["open_mistakes"], now["came_across"]), (0, 1))
            self.heard(lesson, "Okay, you should always check twice", "I heard you should always check twice.")
            # The creature repeats the third idea only after the learner said it, so that is not a hint.
            self.heard(lesson, "And here is a third idea of mine", "And what else?")
            self.heard(lesson, "yes that is right", "Oh, a third idea of mine!")
            end = self.web.post("/api/live/end", json={"lesson": lesson}).json()
        self.assertEqual(end["helped"], [b])
        self.assertEqual(end["situation"], {"text": "s"})
        first = {r["id"]: r["verdict"] for r in rounds.find(lesson)["first"]}
        self.assertEqual((first[a], first[b]), ("misconception", "correct"))

    def test_a_short_yes_is_not_judged(self):
        lesson = self.start().json()["lesson"]
        with patch.object(engine, "judge_together", side_effect=AssertionError):
            self.assertEqual(self.heard(lesson, "haa okay", "PIN is for sending money, right?")["came_across"], 0)

    def test_nothing_said_means_no_situation(self):
        lesson = self.start().json()["lesson"]
        self.assertIsNone(self.web.post("/api/live/end", json={"lesson": lesson}).json()["situation"])

    def test_unknown_hints_are_not_hidden(self):
        lesson = self.start().json()["lesson"]
        with judge_says({POINTS[0]: "this is my own idea"}):
            self.heard(lesson, "well this is my own idea", "Go on!")
        with patch.object(engine, "given_away", side_effect=sarvam.SarvamError("busy")), \
                patch.object(main.creatures, "situation", return_value={"text": "s"}):
            self.assertIsNone(self.web.post("/api/live/end", json={"lesson": lesson}).json()["helped"])

    def test_gujarati_is_shown_in_english_letters_and_decides_the_language(self):
        lesson = self.start("en").json()["lesson"]
        live.in_english_letters.cache_clear()
        with patch.object(sarvam, "to_english_letters", return_value="paisa leva PIN na joie") as convert, \
                judge_says({POINTS[0]: "paisa leva PIN na joie"}), \
                patch.object(main.creatures, "situation", return_value={"text": "s"}) as situation:
            now = self.heard(lesson, "\u0aaa\u0ac8\u0ab8\u0abe \u0ab2\u0ac7\u0ab5\u0abe PIN \u0aa8 \u0a9c\u0acb\u0a88\u0a8f")
            self.assertEqual((now["text"], now["came_across"]), ("paisa leva PIN na joie", 1))
            self.web.post("/api/live/end", json={"lesson": lesson})
            self.assertEqual(situation.call_args.args[2], "gu")
            self.assertEqual(convert.call_args.args[1], "gu")


if __name__ == "__main__":
    unittest.main()
