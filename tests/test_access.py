"""Offline tests for access-code authentication, cookie expiry/revocation, demo audio, and durable quotas.

Run:  .venv\\Scripts\\python -m unittest tests.test_access
"""
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import access, behavioral, creatures, engine, learn, limits, main, pdf_prep, quickprep, rehearsal, rounds, sarvam

SECRET_CODE = "hack-sarvam-2026"
SECRET_HASH = access.hash_code(SECRET_CODE)
ALT_HASH = access.hash_code("rotated-code-2027")


class AccessProtectionTests(unittest.TestCase):
    def setUp(self):
        access._failures.clear()
        self.web = TestClient(main.app)

    def env(self, **extra):
        base = {
            "REQUIRE_ACCESS_CODE": "1",
            "ACCESS_CODE_HASHES": SECRET_HASH,
            "ACCESS_CODES": "",
            "SESSION_SECRET": "test-signing-secret-123",
            "SESSION_TTL_SECONDS": "3600",
        }
        base.update(extra)
        return patch.dict(os.environ, base)

    def test_public_routes_and_demo_audio_work_without_credentials(self):
        with self.env():
            status = self.web.get("/api/access/status")
            self.assertEqual(status.status_code, 200)
            self.assertEqual((status.json()["access_required"], status.json()["unlocked"]), (True, False))

            content = self.web.get("/api/content")
            self.assertEqual(content.status_code, 200)
            self.assertEqual(content.json()["live"], [])

            with tempfile.TemporaryDirectory() as folder, patch.object(main, "SAMPLES", Path(folder)):
                self.assertEqual(self.web.get("/api/content").json()["demo_audio"], [])
                self.assertEqual(self.web.get("/api/demo/audio/preview-auth-answer.mp3").status_code, 404)

                (Path(folder) / "preview-auth-answer.mp3").write_bytes(b"clip")
                (Path(folder) / "private.mp3").write_bytes(b"not public")
                self.assertEqual(self.web.get("/api/content").json()["demo_audio"], ["preview-auth-answer.mp3"])
                clip = self.web.get("/api/demo/audio/preview-auth-answer.mp3")
                self.assertEqual((clip.status_code, clip.content), (200, b"clip"))
                self.assertEqual(self.web.get("/api/demo/audio/private.mp3").status_code, 404)

            bad_clip = self.web.get("/api/demo/audio/..%2F.env")
            self.assertEqual(bad_clip.status_code, 404)

    def test_all_metered_endpoints_reject_unauthenticated_requests(self):
        metered = [
            ("POST", "/api/lesson", {"topic": "SQL"}),
            ("POST", "/api/transcribe", None),
            ("POST", "/api/teach", {"topic": "sg-vs-nacl", "creature": "wobble", "words": "test words here"}),
            ("POST", "/api/answer", {"lesson": "x", "words": "test"}),
            ("POST", "/api/hint", {"lesson": "x"}),
            ("POST", "/api/skip", {"lesson": "x"}),
            ("POST", "/api/situation", {"topic": "sg-vs-nacl", "creature": "wobble"}),
            ("POST", "/api/finish", {"lesson": "x"}),
            ("POST", "/api/retry", {"lesson": "x"}),
            ("POST", "/api/apply", {"lesson": "x", "words": "test words here"}),
            ("GET", "/api/voice/abc123", None),
            ("POST", "/api/live/start", {"topic": "sg-vs-nacl", "creature": "wobble", "language": "en"}),
            ("POST", "/api/live/again", {"lesson": "x"}),
            ("GET", "/api/live/connect/x", None),
            ("POST", "/api/live/caption", {"lesson": "x", "words": "hi"}),
            ("POST", "/api/live/heard", {"lesson": "x", "words": "hello world test"}),
            ("POST", "/api/live/end", {"lesson": "x"}),
            ("POST", "/api/behavioral/start", {"question_id": "conflict-disagree"}),
            ("POST", "/api/behavioral/answer", {"session_id": "x", "words": "hello world test"}),
            ("POST", "/api/pdf/extract", None),
            ("POST", "/api/pdf/start", {"doc_id": "x", "topic_id": "t1"}),
            ("POST", "/api/learn/shuffle", {"category": "tech", "difficulty": "beginner"}),
            ("POST", "/api/learn/respond", {"session_id": "x", "words": "got it"}),
            ("POST", "/api/quickprep/plan", {"minutes": 15, "topic_id": "sg-vs-nacl"}),
            ("POST", "/api/quickprep/assess", {"session_id": "x", "item_id": "qp-1", "words": "test answer"}),
            ("POST", "/api/wobbles/revisit", {"mode": "question", "topic": "t", "concept": "c"}),
        ]
        with self.env():
            for method, path, payload in metered:
                with self.subTest(f"{method} {path}"):
                    res = self.web.request(method, path, json=payload)
                    self.assertEqual(res.status_code, 401)
                    self.assertNotIn(SECRET_CODE, res.text)
                    self.assertNotIn(SECRET_HASH, res.text)

    def test_unlock_cookie_expiry_and_rotation(self):
        with self.env():
            # Valid code unlocks session with HttpOnly cookie
            ok = self.web.post("/api/access/unlock", json={"code": SECRET_CODE})
            self.assertEqual(ok.status_code, 200)
            self.assertTrue(ok.json()["unlocked"])
            set_cookie = ok.headers.get("set-cookie", "").lower()
            self.assertIn("httponly", set_cookie)
            self.assertIn("samesite=lax", set_cookie)
            self.assertIn(access.COOKIE_NAME, set_cookie)

            # Unlocked session can call metered endpoint
            beh = self.web.post("/api/behavioral/start", json={"question_id": "conflict-disagree"})
            self.assertEqual(beh.status_code, 200)

            # Expired token fails
            token, _ = access.issue_token(SECRET_HASH[:12], now=1000)
            self.assertIsNone(access.verify_token(token, now=1000 + 4000))

            # Rotating the hash immediately revokes cookies issued under old code
            with patch.dict(os.environ, {"ACCESS_CODE_HASHES": ALT_HASH}):
                rejected = self.web.post("/api/behavioral/start", json={"question_id": "conflict-disagree"})
                self.assertEqual(rejected.status_code, 401)

    def test_wrong_code_rate_limit_and_fail_closed(self):
        with self.env():
            for _ in range(access.MAX_ATTEMPTS):
                r = self.web.post("/api/access/unlock", json={"code": "wrong-guess"})
                self.assertEqual(r.status_code, 401)
                self.assertNotIn(SECRET_CODE, r.text)
            blocked = self.web.post("/api/access/unlock", json={"code": SECRET_CODE})
            self.assertEqual(blocked.status_code, 429)

        # Fail closed if REQUIRE_ACCESS_CODE=1 and no hashes are configured
        access._failures.clear()
        with self.env(ACCESS_CODE_HASHES="", ACCESS_CODES=""):
            self.assertEqual(self.web.post("/api/access/unlock", json={"code": "anything"}).status_code, 401)
            self.assertEqual(self.web.post("/api/learn/shuffle", json={"category": "tech", "difficulty": "beginner"}).status_code, 401)

        # Unlock lockout survives in-memory clear when QUOTA_DB_PATH is set (hashed IP only)
        with tempfile.TemporaryDirectory() as tmp:
            db = str(Path(tmp) / "quotas.db")
            with self.env(QUOTA_DB_PATH=db):
                for _ in range(access.MAX_ATTEMPTS):
                    self.assertFalse(not access.attempt_allowed("198.51.100.5"))
                    access.record_failure("198.51.100.5")
                access._failures.clear()
                self.assertFalse(access.attempt_allowed("198.51.100.5"))
                access.clear_failures("198.51.100.5")
                self.assertTrue(access.attempt_allowed("198.51.100.5"))

    def test_session_quota_and_sqlite_persistence_survive_restart(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = str(Path(tmp) / "quotas.db")
            with self.env(QUOTA_DB_PATH=db, SESSION_CALL_LIMIT="2", DAILY_CALLS="5"):
                self.assertTrue(limits.call_allowed(now=9e9))
                self.assertTrue(limits.session_call_allowed("sid-1", now=9e9))
                self.assertTrue(limits.session_call_allowed("sid-1", now=9e9))
                # Third call in same session hits per-session cap
                self.assertFalse(limits.session_call_allowed("sid-1", now=9e9))

                # Clear in-memory dicts to simulate process restart; SQLite still enforces cap
                limits._calls.update(day=0, count=0)
                limits._session_calls.clear()
                self.assertFalse(limits.session_call_allowed("sid-1", now=9e9))
                usage = limits.session_usage("sid-1", now=9e9)
                self.assertEqual((usage["calls"], usage["limit"], usage["remaining"]), (2, 2, 0))

            # Sarvam _with_retry enforces session cap before hitting Sarvam
            with self.env(QUOTA_DB_PATH=db, SESSION_CALL_LIMIT="2"), patch("app.sarvam.client") as cli, \
                    patch("app.limits.time.time", return_value=9e9):
                with sarvam.for_session("sid-1"), self.assertRaises(sarvam.SarvamError):
                    sarvam._with_retry(lambda: "should-not-run")
                cli.assert_not_called()

    def test_healthz_is_public_and_skips_db_and_sarvam(self):
        with self.env(), patch("app.sarvam.client") as cli, patch("app.limits.session_usage") as usage:
            r = self.web.get("/healthz")
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.json(), {"ok": True})
            cli.assert_not_called()
            usage.assert_not_called()

    def test_xff_spoofing_cannot_bypass_unlock_lockout(self):
        with self.env():
            for i in range(access.MAX_ATTEMPTS):
                r = self.web.post(
                    "/api/access/unlock",
                    json={"code": "wrong"},
                    headers={"X-Forwarded-For": f"203.0.113.{10 + i}"},
                )
                self.assertEqual(r.status_code, 401)
            blocked = self.web.post(
                "/api/access/unlock",
                json={"code": SECRET_CODE},
                headers={"X-Forwarded-For": "198.51.100.77"},
            )
            self.assertEqual(blocked.status_code, 429)

        # Behind a private reverse proxy hop, take rightmost non-private IP, not leftmost spoofed one.
        proxied_req = SimpleNamespace(
            client=SimpleNamespace(host="10.0.0.5"),
            headers={"x-forwarded-for": "1.1.1.1, 93.184.216.34, 10.0.0.9"},
        )
        self.assertEqual(main._client_ip(proxied_req), "93.184.216.34")

    def test_session_ownership_prevents_cross_session_hijack(self):
        with self.env(), patch("app.creatures.line_for", side_effect=lambda text, lang="en": {"text": text, "english": text, "language": lang, "voice": "v-test-1"}):
            c1 = TestClient(main.app)
            c2 = TestClient(main.app)
            self.assertEqual(c1.post("/api/access/unlock", json={"code": SECRET_CODE}).status_code, 200)
            self.assertEqual(c2.post("/api/access/unlock", json={"code": SECRET_CODE}).status_code, 200)
            sid1 = access.verify_token(c1.cookies[access.COOKIE_NAME])["sid"]

            with sarvam.for_session(sid1):
                first_topic = engine.public_topics()[0]["id"]
                lesson = rounds.start(first_topic, "wobble", [{"id": "p1", "label": "Rules", "verdict": "missing", "evidence": None}], "en")
                lesson["asked"].append("p1")
                lesson["question"] = "Why?"
                beh_sess = behavioral.start_session(question_id="conflict-disagree")
                with patch("app.sarvam.chat_json", return_value={"title": "Idempotency", "category_label": "Tech", "hook": "h", "explanation": "e", "analogy": "a", "example": "ex", "key_takeaway": "k", "spoken_lesson": "s", "application_question": "q"}):
                    lrn_sess = learn.shuffle_concept(category="tech", difficulty="beginner")
                voice_id = creatures.remember("wobble", "Quick line for testing.", "en")
                with patch("app.pdf_prep._extract_with_doc_ai", return_value={"text": "[Page 1]\nVPC guide", "pages": 1, "parser": "test", "partial": False, "warnings": []}), \
                        patch("app.sarvam.chat_json", return_value={"valid": True, "count": 1, "q_count": 0, "role_summary": "Backend", "t1": {"title": "VPC", "kind": "technical", "priority": "high", "summary": "Net", "source_page": "Page 1", "source_heading": "Net", "question_prompt": "Explain VPC", "excerpt": "VPC text"}}):
                    pdf_doc = pdf_prep.ingest_pdf(b"%PDF-1.4\n%%EOF", "guide.pdf")
                task_id = pdf_prep.create_task(sid1)

                qp_plan = {
                    "title": "Quick", "plan_summary": "Focus", "c1": {"concept": "CIDR", "priority": "high", "misconception_watch": "mask", "question": "Explain CIDR?", "key_fact": "blocks"},
                    "c2": {"concept": "NAT", "priority": "high", "misconception_watch": "public", "question": "Explain NAT?", "key_fact": "gateway"},
                    "scenario_question": "Debug route?", "scenario_fact": "route", "remember_1": "r1", "remember_2": "r2", "remember_3": "r3",
                }
                with patch("app.sarvam.chat_json", return_value=qp_plan):
                    qp_sess = quickprep.create_plan(minutes=5, custom_topic="Firewalls")

                rh_plan = {
                    "summary": "Brief",
                    "q1": {"concept": "C1", "question": "Q1?", "expected_fact": "F1", "misconception_watch": "W1", "source_note": ""},
                    "q2": {"concept": "C2", "question": "Q2?", "expected_fact": "F2", "misconception_watch": "W2", "source_note": ""},
                    "q3": {"concept": "C3", "question": "Q3?", "expected_fact": "F3", "misconception_watch": "W3", "source_note": ""},
                    "scenario": {"concept": "S1", "question": "SQ?", "expected_fact": "SF", "misconception_watch": "SW", "source_note": ""},
                }
                with patch("app.sarvam.chat_json", return_value=rh_plan):
                    rh_sess = rehearsal.start_rehearsal(source_kind="topic", custom_topic="Firewalls")

            # Another unlocked session (c2) is blocked from hijacking c1's resources.
            self.assertEqual(c2.post("/api/answer", json={"lesson": lesson["id"], "words": "Security group allows traffic cleanly."}).status_code, 403)
            self.assertEqual(c2.post("/api/behavioral/answer", json={"session_id": beh_sess["session_id"], "words": "Situation task action result here."}).status_code, 403)
            self.assertEqual(c2.post("/api/learn/respond", json={"session_id": lrn_sess["session_id"], "action": "got_it"}).status_code, 403)
            self.assertEqual(c2.post("/api/quickprep/assess", json={"session_id": qp_sess["session_id"], "item_id": "qp-1", "words": "CIDR allocates IP ranges."}).status_code, 403)
            self.assertEqual(c2.post("/api/rehearsal/answer", json={"session_id": rh_sess["session_id"], "item_id": "q1", "words": "Traffic flows via stateful rules."}).status_code, 403)
            self.assertEqual(c2.post("/api/rehearsal/finish", json={"session_id": rh_sess["session_id"]}).status_code, 403)
            self.assertEqual(c2.post("/api/pdf/start", json={"doc_id": pdf_doc["doc_id"], "topic_id": "t1"}).status_code, 403)
            self.assertEqual(c2.get(f"/api/pdf/progress/{task_id}").status_code, 404)
            with patch("app.creatures.voice", return_value=b"fake-mp3"):
                self.assertEqual(c2.get(f"/api/voice/{voice_id}").status_code, 403)
                self.assertEqual(c1.get(f"/api/voice/{voice_id}").status_code, 200)

    def test_memory_fallback_session_quotas_reset_each_utc_day(self):
        day1 = 1_800_000_000.0
        day2 = day1 + 86400.0
        with self.env(QUOTA_DB_PATH="", SESSION_CALL_LIMIT="2", DAILY_CALLS="10"):
            limits._session_calls.clear()
            self.assertTrue(limits.session_call_allowed("sid-daily", now=day1))
            self.assertTrue(limits.session_call_allowed("sid-daily", now=day1))
            self.assertFalse(limits.session_call_allowed("sid-daily", now=day1))
            self.assertEqual(limits.session_usage("sid-daily", now=day1)["remaining"], 0)
            # Next UTC day rolls over cleanly even in memory fallback mode.
            self.assertEqual(limits.session_usage("sid-daily", now=day2)["calls"], 0)
            self.assertTrue(limits.session_call_allowed("sid-daily", now=day2))

    def test_parse_pdf_no_api_key_skips_quota_and_page_limit_rejects_oversize(self):
        with self.env(QUOTA_DB_PATH="", SARVAM_API_KEY="", DAILY_DOC_AI="10"):
            before = limits._doc_ai["count"]
            with self.assertRaises(sarvam.SarvamError):
                sarvam.parse_pdf(b"%PDF-1.4\n%%EOF")
            self.assertEqual(limits._doc_ai["count"], before)

        fake_reader = SimpleNamespace(is_encrypted=False, pages=[object()] * (pdf_prep.MAX_PDF_PAGES + 1))
        with patch("app.pdf_prep.PdfReader", return_value=fake_reader):
            with self.assertRaises(ValueError):
                pdf_prep.inspect_pdf(b"%PDF-1.4\n%%EOF")


if __name__ == "__main__":
    unittest.main()
