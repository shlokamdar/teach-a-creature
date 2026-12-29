"""Offline tests for accounts: sign-in, isolation, quotas that fail closed, saved work, and the way back.

A small fake stands in for Supabase, so nothing here needs a network or a key.
"""
import json
import os
import threading
import time
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

import httpx
from fastapi.testclient import TestClient

from app import access, accounts, creatures, engine, limits, main, rounds, sarvam

KEY = "sb_secret_test-only"
ENV = {
    "AUTH_MODE": "accounts",
    "SUPABASE_URL": "https://project.supabase.test",
    "SUPABASE_SECRET_KEY": KEY,
    "PUBLIC_URL": "https://wobble.test",
    "SARVAM_API_KEY": "offline",
    "DAILY_CALLS": "50",
    "USER_DAILY_CALLS": "25",
    "REQUIRE_ACCESS_CODE": "1",
    "ACCESS_CODE_HASHES": access.hash_code("old-code"),
}


class FakeSupabase:
    def __init__(self):
        self.down = False
        self.codes, self.sessions, self.used, self.data = {}, {}, {}, {}
        self.emails, self.confirmed = [], True

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("down")
        assert request.headers["apikey"] == KEY
        body, path = json.loads(request.content), request.url.path
        if path == "/auth/v1/otp":
            self.emails.append((body["email"], request.url.params["redirect_to"], body["code_challenge"]))
            return httpx.Response(200, json={})
        if path == "/auth/v1/token":
            person = self.codes.pop(body["auth_code"], None)
            if person is None or person[1] != challenge_of(body["code_verifier"]):
                return httpx.Response(400, json={"error_code": "bad_code_verifier"})
            return httpx.Response(200, json={"access_token": "never-shown", "user": {
                "id": person[0], "email": f"{person[0]}@example.com",
                "email_confirmed_at": "2026-12-28T00:00:00Z" if self.confirmed else None}})
        return httpx.Response(200, json=getattr(self, path.rsplit("/", 1)[1])(**body))

    def wobble_open_session(self, p_hash, p_user, p_email, p_seconds):
        self.sessions[p_hash] = {"user_id": p_user, "email": p_email, "expires": int(time.time()) + p_seconds}

    def wobble_find_session(self, p_hash):
        return [self.sessions[p_hash]] if p_hash in self.sessions else []

    def wobble_close_session(self, p_hash):
        self.sessions.pop(p_hash, None)

    def wobble_spend(self, p_user, p_kind, p_user_limit, p_day_limit):
        if self.used.get(("all", p_kind), 0) >= p_day_limit:
            return "day"
        if self.used.get((p_user, p_kind), 0) >= p_user_limit:
            return "user"
        for who in ("all", p_user):
            self.used[(who, p_kind)] = self.used.get((who, p_kind), 0) + 1
        return "ok"

    def wobble_used(self, p_user):
        return self.used.get((p_user, "call"), 0)

    def wobble_load(self, p_user):
        return [{"kind": k, "value": v[0], "version": v[1]} for (u, k), v in self.data.items() if u == p_user]

    def wobble_save(self, p_user, p_kind, p_value, p_base):
        _, version = self.data.get((p_user, p_kind), ("", 0))
        if version != p_base:
            return 0
        self.data[(p_user, p_kind)] = (p_value, version + 1)
        return version + 1


def challenge_of(verifier: str) -> str:
    with patch.object(accounts.secrets, "token_urlsafe", return_value=verifier):
        return accounts.new_verifier()[1]


class AccountTests(unittest.TestCase):
    def setUp(self):
        self.cloud = FakeSupabase()
        for item in (patch.dict(os.environ, ENV), patch.object(accounts, "_http", httpx.Client(transport=httpx.MockTransport(self.cloud)))):
            item.start()
            self.addCleanup(item.stop)
        for store in (access._failures, accounts._cache, limits._recent, limits._visits, main._running):
            store.clear()

    def browser(self) -> TestClient:
        return TestClient(main.app, base_url="https://wobble.test", follow_redirects=False)

    def sign_in(self, user="ana", web=None) -> TestClient:
        web = web or self.browser()
        to = web.get("/api/auth/google")
        query = parse_qs(urlparse(to.headers["location"]).query)
        self.cloud.codes["code-" + user] = (user, query["code_challenge"][0])
        back = web.get(f"/auth/callback?code=code-{user}")
        self.assertEqual(back.headers["location"], "/?signin=ok", back.text)
        return web

    # ---- Signing in ----

    def test_google_sign_in_gives_a_safe_cookie_and_leaks_nothing(self):
        web = self.browser()
        start = web.get("/api/auth/google")
        self.assertTrue(start.headers["location"].startswith("https://project.supabase.test/auth/v1/authorize?provider=google"))
        self.assertIn("redirect_to=https%3A%2F%2Fwobble.test%2Fauth%2Fcallback", start.headers["location"])
        self.sign_in(web=web)
        status = web.get("/api/access/status")
        self.assertEqual((status.json()["mode"], status.json()["unlocked"], status.json()["user"]["email"]), ("accounts", True, "ana@example.com"))
        self.assertNotIn(KEY, status.text + start.headers["location"])
        self.assertNotIn("never-shown", status.text)
        self.assertNotIn(web.cookies[accounts.COOKIE], self.cloud.sessions)  # only its hash is stored

    def test_cookie_flags(self):
        web = self.browser()
        query = parse_qs(urlparse(web.get("/api/auth/google").headers["location"]).query)
        self.cloud.codes["c"] = ("ana", query["code_challenge"][0])
        cookie = next(c for c in web.get("/auth/callback?code=c").headers.get_list("set-cookie") if c.startswith(accounts.COOKIE)).lower()
        for flag in ("httponly", "secure", "samesite=lax", "path=/"):
            self.assertIn(flag, cookie)

    def test_email_link_and_its_limits(self):
        web = self.browser()
        self.assertEqual(web.post("/api/auth/email", json={"email": "Ana@Example.com"}).json(), {"sent": True})
        email, back, challenge = self.cloud.emails[0]
        self.assertEqual((email, back), ("ana@example.com", "https://wobble.test/auth/callback"))
        self.cloud.codes["mail"] = ("ana", challenge)
        self.assertEqual(web.get("/auth/callback?code=mail").headers["location"], "/?signin=ok")
        self.assertEqual(web.post("/api/auth/email", json={"email": "not an email"}).status_code, 422)
        codes = [web.post("/api/auth/email", json={"email": "ana@example.com"}).status_code for _ in range(3)]
        self.assertEqual(codes, [200, 200, 429])

    def test_sign_in_that_goes_wrong_says_why(self):
        self.assertEqual(self.browser().get("/auth/callback?code=x").headers["location"], "/?signin=browser")
        web = self.browser()
        web.get("/api/auth/google")
        self.assertEqual(web.get("/auth/callback?error=access_denied&error_code=otp_expired").headers["location"], "/?signin=expired")
        self.assertEqual(web.get("/auth/callback?error=access_denied").headers["location"], "/?signin=cancelled")

    def test_a_stolen_code_or_unverified_email_does_not_sign_in(self):
        victim, thief = self.browser(), self.browser()
        query = parse_qs(urlparse(victim.get("/api/auth/google").headers["location"]).query)
        self.cloud.codes["c"] = ("ana", query["code_challenge"][0])
        thief.get("/api/auth/google")
        self.assertEqual(thief.get("/auth/callback?code=c").headers["location"], "/?signin=expired")
        self.assertNotIn(accounts.COOKIE, thief.cookies)
        self.cloud.confirmed = False
        web = self.browser()
        query = parse_qs(urlparse(web.get("/api/auth/google").headers["location"]).query)
        self.cloud.codes["d"] = ("bob", query["code_challenge"][0])
        self.assertEqual(web.get("/auth/callback?code=d").headers["location"], "/?signin=expired")
        self.assertEqual(self.cloud.sessions, {})

    def test_logout_ends_the_session_everywhere_it_counts(self):
        web = self.sign_in()
        token = web.cookies[accounts.COOKIE]
        self.assertEqual(web.post("/api/auth/logout", headers={"origin": "https://evil.test"}).status_code, 403)
        self.assertEqual(web.post("/api/auth/logout").status_code, 200)
        thief = self.browser()
        thief.cookies.set(accounts.COOKIE, token)
        self.assertEqual(thief.get("/api/me/data").status_code, 401)

    def test_expired_and_made_up_sessions_are_refused(self):
        web = self.sign_in()
        for row in self.cloud.sessions.values():
            row["expires"] = int(time.time()) - 1
        accounts._cache.clear()
        self.assertEqual(web.get("/api/me/data").status_code, 401)
        web.cookies.set(accounts.COOKIE, "made-up")
        self.assertEqual(web.get("/api/me/data").status_code, 401)

    # ---- What needs an account ----

    def test_every_api_route_but_the_public_ones_needs_an_account(self):
        web, checked = self.browser(), 0
        public = main.PUBLIC_API_PATHS | {"/api/demo/audio/{clip_name}"}
        for route in main.app.routes:
            path = getattr(route, "path", "")
            if not path.startswith("/api/") or path in public:
                continue
            for method in route.methods - {"HEAD"}:
                with self.subTest(f"{method} {path}"):
                    self.assertEqual(web.request(method, path.replace("{path:path}", "x"), json={}).status_code, 401)
                    checked += 1
        self.assertGreater(checked, 35)

    def test_preview_stays_public_and_free_even_when_supabase_is_down(self):
        self.cloud.down = True
        web = self.browser()
        web.cookies.set(accounts.COOKIE, "anything")
        with patch.object(sarvam, "client", side_effect=AssertionError("paid call")):
            content = web.get("/api/content")
            self.assertEqual((content.status_code, content.json()["access"]["unlocked"], content.json()["access"]["store_down"]), (200, False, True))
            self.assertEqual(web.get("/").status_code, 200)

    def test_access_codes_are_off_and_old_cookies_do_not_work(self):
        web = self.browser()
        web.cookies.set(access.COOKIE_NAME, access.issue_token(access.hash_code("old-code")[:12])[0])
        self.assertEqual(web.post("/api/access/unlock", json={"code": "old-code"}).status_code, 404)
        self.assertEqual(web.get("/api/me/data").status_code, 401)

    def test_access_code_mode_is_the_way_back(self):
        with patch.dict(os.environ, {"AUTH_MODE": "access_code"}):
            web = self.browser()
            self.assertEqual(web.post("/api/access/unlock", json={"code": "old-code"}).status_code, 200)
            self.assertEqual(web.get("/api/auth/google").status_code, 404)
            self.assertEqual(web.post("/api/behavioral/start", json={"question_id": "conflict-disagree"}).status_code, 200)

    def test_a_public_server_is_never_open_by_mistake(self):
        for env in ({"AUTH_MODE": "acounts"}, {"AUTH_MODE": "off"}, {"AUTH_MODE": "", "RENDER": "true", "REQUIRE_ACCESS_CODE": "", "ACCESS_CODE_HASHES": ""}):
            with self.subTest(env), patch.dict(os.environ, env):
                self.assertEqual(self.browser().post("/api/lesson", json={"topic": "SQL"}).status_code, 401)
        with patch.dict(os.environ, {"SUPABASE_SECRET_KEY": ""}):
            web = self.browser()
            web.cookies.set(accounts.COOKIE, "x")
            self.assertEqual(web.post("/api/lesson", json={"topic": "SQL"}).status_code, 503)
            self.assertEqual(web.get("/api/auth/google").headers["location"], "/?signin=down")

    # ---- Isolation ----

    def test_people_cannot_reach_each_others_work(self):
        ana, bob = self.sign_in("ana"), self.sign_in("bob")
        self.assertEqual(ana.put("/api/me/data/wobble_my_wobbles_v1", json={"value": "[1]", "base": 0}).json(), {"version": 1})
        self.assertEqual(ana.get("/api/me/data").json()["data"]["wobble_my_wobbles_v1"]["value"], "[1]")
        self.assertEqual(bob.get("/api/me/data").json()["data"], {})
        practice = ana.post("/api/behavioral/start", json={"question_id": "conflict-disagree"}).json()["session_id"]
        self.assertEqual(bob.post("/api/behavioral/answer", json={"session_id": practice, "words": "I would talk to them first"}).status_code, 403)
        with sarvam.for_session("ana"):
            lesson = rounds.start(engine.public_topics()[0]["id"], "wobble", [], "en")["id"]
        self.assertEqual(bob.post("/api/hint", json={"lesson": lesson}).status_code, 403)

    def test_saved_work_has_a_fixed_shape_size_and_version(self):
        web = self.sign_in()
        self.assertEqual(web.put("/api/me/data/recording", json={"value": "x"}).status_code, 404)
        self.assertIn(web.put("/api/me/data/wobble_my_wobbles_v1", json={"value": "x" * 400_001}).status_code, (413, 422))
        self.assertEqual(web.put("/api/me/data/wobble_my_wobbles_v1", content=(b"x" * 100_000 for _ in range(12))).status_code, 413)
        web.put("/api/me/data/wobble_ui_lang_v1", json={"value": "gu", "base": 0})
        late = web.put("/api/me/data/wobble_ui_lang_v1", json={"value": "mr", "base": 0})
        self.assertEqual((late.status_code, late.json()["current"]), (409, {"value": "gu", "version": 1}))

    # ---- Limits ----

    def call_sarvam(self, user):
        with sarvam.for_session(user):
            return sarvam._with_retry(lambda: "answer")

    def test_user_and_daily_limits(self):
        for _ in range(25):
            self.call_sarvam("ana")
        with self.assertRaisesRegex(sarvam.SarvamError, "used your live practice"):
            self.call_sarvam("ana")
        for _ in range(25):
            self.call_sarvam("bob")
        with self.assertRaisesRegex(sarvam.SarvamError, "enough for one day"):
            self.call_sarvam("cy")
        self.assertEqual(self.cloud.used[("all", "call")], 50)

    def test_missing_or_broken_limits_fall_back_to_the_safe_ones(self):
        for bad in ("", "0", "-5", "lots"):
            with patch.dict(os.environ, {"DAILY_CALLS": bad, "USER_DAILY_CALLS": bad}):
                self.assertEqual(accounts.limits_for("call"), (25, 50))

    def test_no_count_means_no_call(self):
        paid = []
        self.cloud.down = True
        for user in ("ana", ""):
            with sarvam.for_session(user), self.assertRaisesRegex(sarvam.SarvamError, "paused"):
                sarvam._with_retry(lambda: paid.append(1))
        self.cloud.down = False
        with self.assertRaises(sarvam.SarvamError):  # nobody to count it against
            sarvam._with_retry(lambda: paid.append(1))
        with patch.object(self.cloud, "wobble_spend", return_value="surprise", create=True), self.assertRaises(sarvam.SarvamError):
            self.call_sarvam("ana")
        self.assertEqual(paid, [])

    def test_live_calls_count_as_calls_too(self):
        web, topic = self.sign_in(), engine.public_topics()[0]["id"]
        with patch.object(main.live, "ready", return_value=True), patch.object(main.live, "brief", return_value=""):
            for _ in range(3):
                self.assertEqual(web.post("/api/live/start", json={"topic": topic, "creature": "wobble", "language": "en"}).status_code, 200)
            self.assertEqual(web.post("/api/live/start", json={"topic": topic, "creature": "wobble", "language": "en"}).status_code, 429)
        self.assertEqual((self.cloud.used[("ana", "live")], self.cloud.used[("ana", "call")]), (3, 3))

    def test_too_many_requests_from_one_person(self):
        web = self.sign_in()
        codes = [web.post("/api/hint", json={"lesson": str(i)}).status_code for i in range(main.USER_POSTS + 1)]
        self.assertEqual((codes[0], codes[-2], codes[-1]), (404, 404, 429))

    def test_a_double_tap_is_only_paid_for_once(self):
        web, busy, go, results = self.sign_in(), threading.Event(), threading.Event(), []

        def slow(*_):
            busy.set()
            go.wait(5)
            raise sarvam.SarvamError("done")

        with patch.object(main, "made", side_effect=slow) as made:
            first = threading.Thread(target=lambda: results.append(web.post("/api/lesson", json={"topic": "SQL"}).status_code))
            first.start()
            busy.wait(5)
            copy = self.browser()
            copy.cookies.set(accounts.COOKIE, web.cookies[accounts.COOKIE])
            self.assertEqual(copy.post("/api/lesson", json={"topic": "SQL"}).status_code, 409)
            go.set()
            first.join()
            self.assertEqual((results, made.call_count), ([502], 1))
            self.assertEqual(web.post("/api/lesson", json={"topic": "SQL"}).status_code, 502)  # trying again later is fine

    def test_background_jobs_are_not_started_twice(self):
        web, body = self.sign_in(), {"jd_text": "We need a cloud engineer who knows AWS networking and Python very well"}
        with patch.object(main.jd_prep, "generate_guide", side_effect=sarvam.SarvamError("x")):
            codes = [web.post("/api/jd-prep/generate?async=1", json=body).status_code for _ in range(2)]
        self.assertEqual(codes, [200, 409])

    def test_checks_in_parallel_threads_still_belong_to_the_person(self):
        topic, seen = engine.public_topics()[0]["id"], []

        def judge(points, _):
            seen.append(sarvam.current_session_id())
            return {points[0]["id"]: {"verdict": "missing"}}

        ideas = {p["id"]: "said before" for p in engine.find_topic(topic)["points"]}
        with sarvam.for_session("ana"), patch.object(engine, "judge_together", side_effect=judge):
            engine.given_away(topic, ideas)
        self.assertEqual(set(seen), {"ana"})

    def test_judge_login_disabled_by_default_and_never_leaks_email(self):
        web = self.browser()
        with patch.dict(os.environ, {"JUDGE_LOGIN_ENABLED": "0", "JUDGE_TEST_EMAIL": "judge@example.com"}):
            st = web.get("/api/access/status").json()
            self.assertFalse(st["judge_login_enabled"])
            self.assertNotIn("judge@example.com", str(st))
            res = web.post("/api/auth/judge", json={"email": "judge@example.com", "password": "pw"})
            self.assertEqual(res.status_code, 404)

    def test_judge_login_rejects_other_emails_wrong_password_and_rate_limits(self):
        web = self.browser()
        with patch.dict(os.environ, {"JUDGE_LOGIN_ENABLED": "1", "JUDGE_TEST_EMAIL": "judge@example.com"}), \
             patch.object(accounts, "_post") as mock_post, \
             patch.object(main.limits, "recently", return_value=True):
            # Non-judge email is rejected locally without touching Supabase
            r_other = web.post("/api/auth/judge", json={"email": "someone@example.com", "password": "pw"})
            self.assertEqual(r_other.status_code, 401)
            self.assertEqual(r_other.json()["error"], "Invalid email or password.")
            mock_post.assert_not_called()

            # Wrong password rejected with generic error
            mock_post.return_value = httpx.Response(400, json={"error": "invalid_grant"})
            r_bad = web.post("/api/auth/judge", json={"email": "judge@example.com", "password": "wrong"})
            self.assertEqual(r_bad.status_code, 401)
            self.assertEqual(r_bad.json()["error"], "Invalid email or password.")

        with patch.dict(os.environ, {"JUDGE_LOGIN_ENABLED": "1", "JUDGE_TEST_EMAIL": "judge@example.com"}), \
             patch.object(main.limits, "recently", return_value=False):
            r_rl = web.post("/api/auth/judge", json={"email": "judge@example.com", "password": "pw"})
            self.assertEqual(r_rl.status_code, 429)

    def test_judge_login_accepts_confirmed_judge_account_and_issues_session(self):
        web = self.browser()
        fake_auth = httpx.Response(200, json={
            "user": {"id": "judge-uuid-1", "email": "judge@example.com", "email_confirmed_at": "2026-12-29T00:00:00Z"}
        })
        sessions = {}

        def fake_rpc(name, **kw):
            if name == "wobble_open_session":
                sessions[kw["p_hash"]] = {"user_id": kw["p_user"], "email": kw["p_email"], "expires": int(time.time()) + 3600}
                return None
            if name == "wobble_find_session":
                row = sessions.get(kw["p_hash"])
                return [row] if row else []
            if name == "wobble_close_session":
                sessions.pop(kw["p_hash"], None)
                return None
            return 0

        with patch.dict(os.environ, {"JUDGE_LOGIN_ENABLED": "1", "JUDGE_TEST_EMAIL": "judge@example.com"}), \
             patch.object(accounts, "_post", return_value=fake_auth) as mock_post, \
             patch.object(accounts, "_rpc", side_effect=fake_rpc), \
             patch.object(main.limits, "recently", return_value=True):
            st = web.get("/api/access/status").json()
            self.assertTrue(st["judge_login_enabled"])
            self.assertNotIn("judge@example.com", str(st))

            res = web.post("/api/auth/judge", json={"email": "JUDGE@example.com", "password": "correct-password"})
            self.assertEqual(res.status_code, 200)
            self.assertIn(accounts.COOKIE, res.cookies)
            self.assertEqual(mock_post.call_args_list[0].args[2], {"grant_type": "password"})

            me = web.get("/api/access/status").json()
            self.assertTrue(me["unlocked"])
            self.assertEqual(me["user"]["id"], "judge-uuid-1")

            out = web.post("/api/auth/logout")
            self.assertEqual(out.status_code, 200)
            self.assertEqual(sessions, {})


if __name__ == "__main__":
    unittest.main()
