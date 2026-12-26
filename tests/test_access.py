"""Offline tests for access-code authentication, cookie expiry/revocation, demo audio, and durable quotas.

Run:  .venv\\Scripts\\python -m unittest tests.test_access
"""
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import access, limits, main, sarvam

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

            clip = self.web.get("/api/demo/audio/reply.mp3")
            self.assertEqual(clip.status_code, 200)
            self.assertTrue(len(clip.content) > 1000)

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


if __name__ == "__main__":
    unittest.main()
