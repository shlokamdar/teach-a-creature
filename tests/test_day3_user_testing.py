"""Regression tests for Day 3 real user-testing fixes (offline, zero Sarvam calls)."""
import re
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import access, creatures, learn, sarvam
from app.main import app


class Day3UserTestingTests(unittest.TestCase):
    def setUp(self):
        learn._sessions.clear()
        creatures._translated.cache_clear()
        creatures._translated_styled.cache_clear()

    def _seed_sunlight_session(self, language_code="gu"):
        concept = {
            "title": "Circadian Rhythm & Morning Light",
            "category_label": "Science",
            "hook": "Your body keeps its own daily clock.",
            "explanation": "Morning sunlight signals your brain to wake up and sets when you get sleepy at night.",
            "analogy": "Think of it like resetting a watch each morning.",
            "example": "Stepping near a sunny window helps shake off grogginess.",
            "spoken_lesson": "Your body keeps its own daily clock reset by morning sunlight.",
            "application_question": "How could you use morning sunlight to feel more alert when you wake up?",
            "key_takeaway": "Bright morning light resets your internal clock for the day.",
        }
        with patch("app.learn.sarvam.chat_json", return_value=concept), \
             patch("app.creatures.in_language", side_effect=lambda text, code, for_voice=False: f"[{code}] {text}"):
            data = learn.shuffle_concept(
                category="science",
                difficulty="beginner",
                custom_topic="Circadian rhythm",
                code=language_code,
                session_minutes=5,
            )
        return data["session_id"]

    def test_valid_alternative_curtains_answer_credits_immediately(self):
        sid = self._seed_sunlight_session("en")
        learn.respond(sid, action="ask_question", code="en")

        seen_prompts = []

        def fake_check(system, prompt, schema, kind, temperature=0.2):
            seen_prompts.append((system, prompt))
            return {
                "outcome": "clicked",
                "reply": "Leaving the curtains open overnight so morning sunlight wakes you works brilliantly!",
            }

        with patch("app.learn.sarvam.chat_json", side_effect=fake_check):
            res = learn.respond(
                sid,
                words="I would leave my curtains open at night so the morning sunlight comes in automatically.",
                code="en",
            )
        self.assertEqual(res["stage"], "completed")
        self.assertTrue(res["passed"])
        self.assertIn("leaving curtains open at night", seen_prompts[0][0].lower())
        self.assertIn("underlying meaning", seen_prompts[0][0].lower())

    def test_fresh_air_only_answer_triggers_targeted_retry_then_caps_at_two(self):
        sid = self._seed_sunlight_session("en")
        learn.respond(sid, action="ask_question", code="en")

        with patch("app.learn.sarvam.chat_json", return_value={
            "outcome": "retry",
            "reply": "Fresh air feels nice! What about morning sunlight—how would you get light into your eyes?",
        }):
            first = learn.respond(sid, words="I would open the window for fresh air.", code="en")
        self.assertEqual(first["stage"], "question")
        self.assertFalse(first["passed"])

        with patch("app.learn.sarvam.chat_json", return_value={
            "outcome": "retry",
            "reply": "Cool breeze helps a bit, though light is the main cue for your clock.",
        }):
            second = learn.respond(sid, words="Maybe just keep a fan running for fresh air.", code="en")
        # Cap reached: wraps up smoothly with the key takeaway instead of trapping the user
        self.assertEqual(second["stage"], "completed")
        self.assertIn("Bright morning light resets your internal clock", second["line"]["text"])

    def test_natural_vs_mixed_gujarati_translation_and_cache_isolation(self):
        calls = []

        def fake_translate(**kwargs):
            calls.append(kwargs)
            return type("Resp", (), {"translated_text": f"{kwargs.get('mode')}:{kwargs.get('input')}"})()

        fake_client = type("Client", (), {"text": type("Text", (), {"translate": staticmethod(fake_translate)})()})()

        with patch("app.sarvam.client", return_value=fake_client):
            with sarvam.with_gujarati_style("natural"):
                nat = creatures.in_language("Feel wide awake with your built-in timer.", "gu")
            with sarvam.with_gujarati_style("mixed"):
                mix = creatures.in_language("Feel wide awake with your built-in timer.", "gu")

        self.assertNotEqual(nat, mix)
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0]["mode"], "modern-colloquial")
        self.assertNotIn("wide awake", calls[0]["input"].lower())
        self.assertNotIn("built-in timer", calls[0]["input"].lower())
        self.assertEqual(calls[1]["mode"], "code-mixed")
        self.assertEqual(creatures._voice_for("wobble", "gu")[0], "pooja_gu_conversational")

    def test_independent_speech_and_display_language_preserves_original(self):
        with patch("app.creatures.in_language", side_effect=lambda text, code, for_voice=False: f"[{code}] {text}"):
            with creatures.with_display_language("en"):
                line = creatures.line_for("Morning sunlight resets your body clock.", "gu")
        self.assertEqual(line["language"], "en")
        self.assertEqual(line["speech_language"], "gu")
        self.assertTrue(line["translated_display"])
        self.assertEqual(line["text"], "Morning sunlight resets your body clock.")
        self.assertEqual(line["original_text"], "[gu] Morning sunlight resets your body clock.")

    def test_five_ten_fifteen_minute_multi_segment_plans_and_extend(self):
        concept = {
            "title": "Compound Interest",
            "category_label": "Finance",
            "hook": "Snowballs grow faster as they roll.",
            "explanation": "Interest earns interest on top of earlier interest.",
            "analogy": "Like a snowball rolling downhill.",
            "example": "₹100 at 10% becomes ₹121 after two years.",
            "spoken_lesson": "Compound interest grows faster every cycle.",
            "application_question": "Why does starting 5 years earlier matter so much?",
            "key_takeaway": "Time multiplies growth when gains earn gains.",
        }
        with patch("app.learn.sarvam.chat_json", return_value=concept):
            s5 = learn.shuffle_concept(category="finance", session_minutes=5)
            s10 = learn.shuffle_concept(category="finance", session_minutes=10)
            s15 = learn.shuffle_concept(category="finance", session_minutes=15)

        self.assertEqual(s5["plan"]["target_seconds"], 300)
        self.assertEqual(len(s5["plan"]["segments"]), 3)
        self.assertEqual(s10["plan"]["target_seconds"], 600)
        self.assertEqual(len(s10["plan"]["segments"]), 4)
        self.assertEqual(s15["plan"]["target_seconds"], 900)
        self.assertEqual(len(s15["plan"]["segments"]), 5)

        calls = []

        def fake_seg(*args, **kwargs):
            calls.append(1)
            return {"title": "Real-world twist", "spoken_text": "Here is how compounding plays out.", "summary": "Long horizons dominate."}

        with patch("app.learn.sarvam.chat_json", side_effect=fake_seg):
            first = learn.segment(s10["session_id"], index=1)
            cached = learn.segment(s10["session_id"], index=1)
            ext = learn.segment(s10["session_id"], index=0, extend=True)

        self.assertEqual(first["title"], "Real-world twist")
        self.assertEqual(cached["title"], "Real-world twist")
        self.assertEqual(len(calls), 2)  # index=1 cached on revisit; extend generated 1 new segment
        self.assertEqual(ext["plan"]["session_minutes"], 15)

    def test_learn_segment_endpoint_requires_access_code_when_enabled(self):
        client = TestClient(app)
        with patch.object(access, "is_required", return_value=True), \
             patch.object(access, "session_from_request", return_value=None):
            resp = client.post("/api/learn/segment", json={"session_id": "abc", "index": 0})
        self.assertEqual(resp.status_code, 401)

    def test_deja_vu_curiosity_conversation_never_forces_quiz(self):
        sid = self._seed_sunlight_session("en")
        with patch("app.learn.sarvam.chat_json", return_value={
            "intent": "continue",
            "reply": "That connects directly to familiarity vs recall—your brain fires the familiarity signal first.",
            "move_to_question": False,
        }):
            cont = learn.respond(sid, words="Got it, interesting!", action="got_it", code="en")
        self.assertEqual(cont["stage"], "lesson")

        # Even if learner explicitly opens the optional puzzle, asking a curious question answers it directly
        learn.respond(sid, action="ask_question", code="en")
        with patch("app.learn.sarvam.chat_json", return_value={
            "intent": "question",
            "reply": "Fatigue lowers attention filtering, so those false-familiarity blips happen more often.",
            "move_to_question": False,
        }):
            follow = learn.respond(sid, words="Does fatigue make that happen more often?", code="en")
        self.assertEqual(follow["stage"], "lesson")
        self.assertIn("Fatigue", follow["line"]["text"])

    def test_static_i18n_dictionary_has_en_gu_mr_parity(self):
        src = Path("static/i18n.js").read_text(encoding="utf-8")
        en_block = re.search(r"en:\s*\{(.*?)\},\s*gu:", src, re.S).group(1)
        gu_block = re.search(r"gu:\s*\{(.*?)\},\s*mr:", src, re.S).group(1)
        mr_block = re.search(r"mr:\s*\{(.*?)\},\s*\};", src, re.S).group(1)
        keys = lambda b: set(re.findall(r'"([^"]+)":', b))
        self.assertEqual(keys(en_block), keys(gu_block))
        self.assertEqual(keys(en_block), keys(mr_block))


if __name__ == "__main__":
    unittest.main()
