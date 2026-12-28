"""Day 4 release-readiness regression tests (offline, zero Sarvam calls).

Covers:
1. Strict JSON Schema compliance on Learn segment generation (_SEGMENT_SCHEMA).
2. Just Listen 5/10/15-min multi-segment auto-progression, pause-before-ended race,
   pause/resume re-arming, stop cancelling in-flight fetch, duration cap jumping to recap,
   extend +5 min cache invalidation, HTTP 429 quota halt, and preloaded queue progression.
3. Landing -> Hub -> Learn/Practice navigation wiring, #lang-drawer cleanup, and zero
   secrets in static/demo assets.
"""
import json
import os
import re
import shutil
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import access, learn, main

ROOT = Path(__file__).resolve().parent.parent


class Day4BackendAndStaticTests(unittest.TestCase):
    def setUp(self):
        learn._sessions.clear()
        access._failures.clear()

    def test_segment_schema_has_additional_properties_false(self):
        self.assertEqual(learn._SEGMENT_SCHEMA.get("type"), "object")
        self.assertFalse(learn._SEGMENT_SCHEMA.get("additionalProperties", True))
        self.assertEqual(
            set(learn._SEGMENT_SCHEMA.get("required", [])),
            {"title", "spoken_text", "summary"},
        )

    def test_all_learn_schemas_disallow_additional_properties(self):
        for name in ("_CONCEPT_SCHEMA", "_RESPOND_SCHEMA", "_CHECK_SCHEMA", "_SEGMENT_SCHEMA"):
            schema = getattr(learn, name)
            self.assertIs(schema.get("additionalProperties"), False, f"{name} must set additionalProperties=False")

    def test_access_protection_and_public_routes_when_locked(self):
        client = TestClient(main.app)
        secret_hash = access.hash_code("judge-day4-code")
        with patch.dict(os.environ, {
            "REQUIRE_ACCESS_CODE": "1",
            "ACCESS_CODE_HASHES": secret_hash,
            "ACCESS_CODES": "",
            "SESSION_SECRET": "day4-test-signing-secret",
            "SESSION_TTL_SECONDS": "3600",
        }):
            # Public endpoints succeed without auth
            self.assertEqual(client.get("/healthz").status_code, 200)
            st = client.get("/api/access/status")
            self.assertEqual(st.status_code, 200)
            self.assertEqual((st.json()["access_required"], st.json()["unlocked"]), (True, False))
            self.assertEqual(client.get("/api/content").status_code, 200)

            # Paid/session endpoints return 401 when locked
            for method, path, body in [
                ("POST", "/api/learn/shuffle", {"category": "science", "session_minutes": 10, "listen_only": True}),
                ("POST", "/api/learn/segment", {"session_id": "abc", "index": 1}),
                ("POST", "/api/learn/respond", {"session_id": "abc", "words": "hi"}),
                ("POST", "/api/learn/related", {"query": "gravity"}),
                ("POST", "/api/pdf/search", {"doc_id": "doc1", "query": "sql"}),
                ("GET", "/api/voice/nonexistent", None),
            ]:
                resp = client.request(method, path, json=body) if body is not None else client.request(method, path)
                self.assertEqual(resp.status_code, 401, f"{method} {path} should require access code")

    def test_show_closes_lang_drawer_and_hub_has_scenery(self):
        app_js = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
        self.assertIn('$("lang-drawer").hidden = true;', app_js)
        self.assertIn('aria-expanded", "false"', app_js)

        style_css = (ROOT / "static" / "style.css").read_text(encoding="utf-8")
        self.assertIn('[data-screen="hub"]', style_css)
        self.assertIn('#scenery :is(.window, .glow)', style_css)

        index_html = (ROOT / "static" / "index.html").read_text(encoding="utf-8")
        self.assertIn("style.css?v=20261228r9", index_html)
        self.assertIn("i18n.js?v=20261228r9", index_html)
        self.assertIn("demo-mode.js?v=20261228r9", index_html)
        self.assertIn("app.js?v=20261228r9", index_html)
        self.assertIn("journeys.js?v=20261228r9", index_html)
        self.assertIn("quickprep.js?v=20261228r9", index_html)
        self.assertIn("rehearsal.js?v=20261228r4", index_html)
        self.assertIn("jd-prep.js?v=20261228r9", index_html)
        self.assertIn("🔒 Wobble needs a key!", index_html)
        self.assertIn("Enter access code", index_html)
        self.assertIn("See guided preview", index_html)

    def test_no_secrets_or_paid_endpoints_in_demo_mode_js(self):
        demo_js = (ROOT / "static" / "demo-mode.js").read_text(encoding="utf-8")
        self.assertNotRegex(demo_js, r"https?://.*sarvam\.ai")
        self.assertNotRegex(demo_js, r"sk_[A-Za-z0-9]{10,}")
        self.assertNotIn("fetch(", demo_js)

    def test_guided_preview_uses_the_security_scenario(self):
        demo_js = (ROOT / "static" / "demo-mode.js").read_text(encoding="utf-8")
        app_js = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
        index_html = (ROOT / "static" / "index.html").read_text(encoding="utf-8")
        for line in (
            "What is the difference between authentication and authorization?",
            "They're both used to check whether someone can access a system.",
            "You're on the right track. Authentication verifies who you are; authorization determines what "
            "you're allowed to access. Can you explain the difference using an everyday example?",
            "Logging into a university portal proves my identity, but my student role determines which pages I can access.",
        ):
            self.assertIn(line, demo_js)
        self.assertIn("“What is the difference between authentication and authorization?”", index_html)
        self.assertIn("Guided preview", index_html)
        self.assertIn("Scripted sample responses", index_html)
        for text in (demo_js, app_js, index_html):
            self.assertNotRegex(text.lower(), r"sunlight|curtain")
        for clip in re.findall(r"/api/demo/audio/(preview-[\w-]+\.mp3)", demo_js):
            self.assertIn(clip, main.DEMO_CLIPS)

    def test_locked_state_privacy_and_empty_states_are_clear(self):
        index_html = (ROOT / "static" / "index.html").read_text(encoding="utf-8")
        journeys_js = (ROOT / "static" / "journeys.js").read_text(encoding="utf-8")
        for text in ("Unlock full experience", "Lock session", "Pick a topic to practise", "Nothing to revisit yet",
                     "The file is sent to Sarvam AI to read it."):
            self.assertIn(text, index_html)
        self.assertNotRegex(index_html.lower(), r"guided demo|never stored|stay in memory only")
        self.assertNotIn("dub_onboarding", index_html + journeys_js)
        # Each mic and the call button say where the voice goes.
        self.assertEqual(index_html.count('class="small sent-note"'), 7)

    def test_hero_has_two_actions_and_model_names_stay_in_the_footer(self):
        index_html = (ROOT / "static" / "index.html").read_text(encoding="utf-8")
        hero = index_html.split('id="hero-ctas-locked"')[1].split("</div>")[0]
        self.assertEqual(hero.count("<button"), 2)
        for text in ("Try the free preview", "Sign in", "Get access code"):  # the last one only shows in access-code mode
            self.assertIn(f">{text}<", hero)
        self.assertNotIn("Welcome back", index_html)
        footer = index_html.split('<footer id="home-sarvam"')[1].split("</footer>")[0]
        self.assertIn("Powered by Sarvam AI", footer)
        names = r"105B|Prism|Document AI|Saaras|Dictate|Bulbul|Mayura|EmbeddingGemma|Token Factory"
        visible = re.sub(r"<!--.*?-->", "", index_html.replace(footer, ""), flags=re.S)
        self.assertEqual(re.findall(names, visible), [])

    def test_no_em_dashes_in_website_files(self):
        hits = []
        for base in (ROOT / "static", ROOT / "content", ROOT / "app"):
            if not base.exists():
                continue
            for path in base.rglob("*"):
                if not path.is_file():
                    continue
                if any(part in ("vendor", "fonts", "__pycache__") for part in path.parts):
                    continue
                if path.suffix.lower() not in (".html", ".js", ".css", ".json", ".py", ".md", ".txt"):
                    continue
                text = path.read_text(encoding="utf-8")
                if "\u2014" in text or "&mdash;" in text or "&#8212;" in text or "&#x2014;" in text:
                    hits.append(str(path.relative_to(ROOT)))
        self.assertEqual(hits, [], f"Em dashes found in: {hits}")


@unittest.skipUnless(shutil.which("node"), "node is required for JS progression tests")
class Day4JustListenProgressionJsTests(unittest.TestCase):
    """Run static/journeys.js in a minimal Node DOM + fake HTML5 Audio harness."""

    def test_just_listen_auto_progression_edge_cases(self):
        harness = r"""
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function makeHarness({ sendImpl, audioFactory }) {
  const els = new Map();
  function makeEl(id = "") {
    const el = {
      id,
      hidden: false,
      disabled: false,
      readOnly: false,
      open: false,
      value: "",
      textContent: "",
      title: "",
      className: "",
      dataset: {},
      style: { width: "", setProperty() {} },
      attrs: {},
      children: [],
      listeners: {},
      classList: {
        add() {},
        remove() {},
        toggle() {},
        contains() { return false; },
      },
      firstElementChild: { textContent: "", setAttribute() {}, dataset: {} },
      lastElementChild: { textContent: "", setAttribute() {}, dataset: {} },
      append(...nodes) { this.children.push(...nodes); },
      replaceChildren(...nodes) { this.children = [...nodes]; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
      querySelector() { return makeEl(); },
      querySelectorAll() { return []; },
      scrollIntoView() {},
      focus() {},
      click() {
        this.onclick?.({ preventDefault() {} });
        for (const fn of this.listeners.click || []) fn({ preventDefault() {} });
      },
    };
    el.offsetWidth = 0;
    return el;
  }
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, makeEl(id));
    return els.get(id);
  };

  let createdAudio = null;
  let intervalCb = null;
  class FakeAudio {
    constructor() {
      this.src = "";
      this.currentTime = 0;
      this.paused = true;
      this.ended = false;
      this.onplaying = null;
      this.onpause = null;
      this.onended = null;
      this.onerror = null;
      this.playCalls = 0;
      this.srcs = [];
      createdAudio = this;
      audioFactory?.(this);
    }
    play() {
      this.playCalls += 1;
      this.paused = false;
      this.ended = false;
      this.srcs.push(this.src);
      queueMicrotask(() => this.onplaying?.());
      return Promise.resolve();
    }
    pause() {
      if (this.paused) return;
      this.paused = true;
      this.onpause?.();
    }
    finishWithPauseBeforeEnded() {
      this.paused = true;
      this.ended = true;
      // Exact Chromium/Safari order that broke auto-progression previously:
      this.onpause?.();
      this.onended?.();
    }
    finishCleanly() {
      this.paused = true;
      this.ended = true;
      this.onended?.();
    }
  }

  const modeTalk = makeEl("mode-talk");
  modeTalk.dataset.learnMode = "talk";
  const modeListen = makeEl("mode-listen");
  modeListen.dataset.learnMode = "listen";

  const ctx = {
    console,
    setTimeout,
    clearTimeout,
    setInterval: (fn) => { intervalCb = fn; return 1; },
    clearInterval: () => { intervalCb = null; },
    performance: { now: () => 100 },
    URL: { createObjectURL: () => "blob:mock", revokeObjectURL() {} },
    CAN_LISTEN: false,
    localStorage: { getItem: () => null, setItem() {} },
    document: {
      body: { dataset: { screen: "learn" } },
      getElementById: getEl,
      createElement: (tag) => makeEl(tag),
      querySelector: () => makeEl(),
      querySelectorAll: (sel) => (sel === ".seg-btn[data-learn-mode]" ? [modeTalk, modeListen] : []),
    },
    window: {
      addEventListener() {},
      WobbleDemo: { isActive: () => false, voiceUrl: (id) => `/api/voice/${id}` },
      WobbleApp: {
        stopVoice() {},
        toast() {},
        syncNotebookNav() {},
        show(s) { ctx.document.body.dataset.screen = s; },
        getLanguage: () => "en",
        getLanguages: () => [["en", "English"]],
        getLanguagePref: () => "en",
        getCaptionScript: () => "roman",
        getDisplayLanguage: () => "en",
      },
      WobbleI18n: null,
    },
    Audio: FakeAudio,
    $: getEl,
    add: (p, tag, cls, txt) => {
      const n = makeEl(tag);
      n.className = cls;
      n.textContent = txt;
      p.append(n);
      return n;
    },
    setIcon() {},
    pose() {},
    clock: (s) => `${s}s`,
    micProblem: (e) => String(e),
    send: sendImpl,
    fetch: () => Promise.resolve({ ok: false }),
  };
  ctx.window.document = ctx.document;
  ctx.WobbleApp = ctx.window.WobbleApp;
  ctx.WobbleDemo = ctx.window.WobbleDemo;
  vm.createContext(ctx);
  const src = fs.readFileSync("static/journeys.js", "utf8");
  vm.runInContext(src, ctx, { filename: "static/journeys.js" });

  return {
    getEl,
    modeListen,
    getAudio: () => createdAudio,
    tickSeconds: (n) => { for (let i = 0; i < n; i++) intervalCb?.(); },
    setScreen: (s) => { ctx.document.body.dataset.screen = s; },
  };
}

function makePlan(mins) {
  if (mins === 5) {
    return {
      session_minutes: 5,
      target_seconds: 300,
      segments: [
        { index: 0, id: "intro", kind: "concept", title: "Part 0", estimated_seconds: 100 },
        { index: 1, id: "apply", kind: "application", title: "Apply", estimated_seconds: 110 },
        { index: 2, id: "recap", kind: "recap", title: "Recap", estimated_seconds: 90 },
      ],
    };
  }
  return {
    session_minutes: 10,
    target_seconds: 600,
    segments: [
      { index: 0, id: "intro", kind: "concept", title: "Part 0", estimated_seconds: 120 },
      { index: 1, id: "deep", kind: "deep_dive", title: "Deep Dive", estimated_seconds: 160 },
      { index: 2, id: "apply", kind: "application", title: "Apply", estimated_seconds: 180 },
      { index: 3, id: "recap", kind: "recap", title: "Recap", estimated_seconds: 140 },
    ],
  };
}

const flush = () => new Promise((r) => setTimeout(r, 15));

(async () => {
  // 1) pause-before-ended race auto-advances all 4 segments of a 10-min journey without Next clicks
  {
    const calls = [];
    const plan = makePlan(10);
    const h = makeHarness({
      sendImpl: async (path, body) => {
        calls.push({ path, index: body.index, extend: body.extend });
        if (path === "/api/learn/shuffle") {
          return {
            session_id: "s10", title: "Part 0", category_label: "Science", difficulty: "beginner",
            duration: 10, plan, stage: "lesson", epistemic_note: "",
            cards: { hook: "h", explanation: "e", analogy: "a", example: "x", takeaway: "Final takeaway" },
            application_question: "q?", line: { text: "s0", language: "en", voice: "v0" },
          };
        }
        const s = plan.segments[body.index];
        return {
          session_id: "s10", index: body.index, total: plan.segments.length,
          kind: s.kind, title: s.title, summary: `sum-${body.index}`, estimated_seconds: s.estimated_seconds,
          plan, line: { text: `s${body.index}`, language: "en", voice: `v${body.index}` }, done: s.kind === "recap",
        };
      },
    });
    h.modeListen.click();
    h.getEl("learn-begin").click();
    await flush();
    assert.equal(h.getAudio().srcs.at(-1), "/api/voice/v0");

    // Advance 0 -> 1 -> 2 -> 3 using pause-before-ended race every time
    for (const next of [1, 2, 3]) {
      h.getAudio().finishWithPauseBeforeEnded();
      await flush();
      assert.equal(h.getAudio().srcs.at(-1), `/api/voice/v${next}`, `expected auto-advance to v${next}`);
    }
    assert.equal(h.getEl("learn").dataset.learnView, "recap");
    assert.equal(h.getEl("learn-recap-takeaway").textContent, "sum-3");
  }

  // 2) Pause then Resume re-arms ended listener and still auto-advances
  {
    const plan = makePlan(5);
    const h = makeHarness({
      sendImpl: async (path, body) => {
        if (path === "/api/learn/shuffle") {
          return {
            session_id: "s5", title: "Part 0", category_label: "Science", difficulty: "beginner",
            duration: 5, plan, stage: "lesson", epistemic_note: "",
            cards: { hook: "h", explanation: "e", analogy: "a", example: "x", takeaway: "t" },
            application_question: "q?", line: { text: "s0", language: "en", voice: "v0" },
          };
        }
        const s = plan.segments[body.index];
        return {
          session_id: "s5", index: body.index, total: plan.segments.length,
          kind: s.kind, title: s.title, summary: `sum-${body.index}`, estimated_seconds: s.estimated_seconds,
          plan, line: { text: `s${body.index}`, language: "en", voice: `v${body.index}` }, done: s.kind === "recap",
        };
      },
    });
    h.modeListen.click();
    h.getEl("learn-begin").click();
    await flush();
    // Pause
    h.getEl("learn-listen-play").click();
    await flush();
    assert.equal(h.getAudio().paused, true);
    assert.match(h.getEl("learn-timer-label").textContent, /Paused/);
    // Resume
    h.getEl("learn-listen-play").click();
    await flush();
    assert.equal(h.getAudio().paused, false);
    // Segment 0 finishes after resume -> must advance to v1!
    h.getAudio().finishWithPauseBeforeEnded();
    await flush();
    assert.equal(h.getAudio().srcs.at(-1), "/api/voice/v1");
  }

  // 3) Stop cancels progression and in-flight fetch never restarts playback
  {
    let resolveSeg;
    const plan = makePlan(5);
    const h = makeHarness({
      sendImpl: async (path, body) => {
        if (path === "/api/learn/shuffle") {
          return {
            session_id: "s5", title: "Part 0", category_label: "Science", difficulty: "beginner",
            duration: 5, plan, stage: "lesson", epistemic_note: "",
            cards: { hook: "h", explanation: "e", analogy: "a", example: "x", takeaway: "t" },
            application_question: "q?", line: { text: "s0", language: "en", voice: "v0" },
          };
        }
        return new Promise((resolve) => { resolveSeg = () => resolve({
          session_id: "s5", index: body.index, total: 3, kind: "application", title: "Apply",
          summary: "sum", estimated_seconds: 110, plan, line: { text: "s1", language: "en", voice: "v1" }, done: false,
        }); });
      },
    });
    h.modeListen.click();
    h.getEl("learn-begin").click();
    await flush();
    const callsBeforeStop = h.getAudio().playCalls;
    h.getEl("learn-listen-stop").click();
    resolveSeg?.();
    await flush();
    assert.equal(h.getAudio().playCalls, callsBeforeStop, "stopped session must not restart audio");
  }

  // 4) Duration cap jumps straight to recap when target_seconds elapsed
  {
    const plan = makePlan(10);
    const h = makeHarness({
      sendImpl: async (path, body) => {
        if (path === "/api/learn/shuffle") {
          return {
            session_id: "s10", title: "Part 0", category_label: "Science", difficulty: "beginner",
            duration: 10, plan, stage: "lesson", epistemic_note: "",
            cards: { hook: "h", explanation: "e", analogy: "a", example: "x", takeaway: "t" },
            application_question: "q?", line: { text: "s0", language: "en", voice: "v0" },
          };
        }
        const s = plan.segments[body.index];
        return {
          session_id: "s10", index: body.index, total: plan.segments.length,
          kind: s.kind, title: s.title, summary: `sum-${body.index}`, estimated_seconds: s.estimated_seconds,
          plan, line: { text: `s${body.index}`, language: "en", voice: `v${body.index}` }, done: s.kind === "recap",
        };
      },
    });
    h.modeListen.click();
    h.getEl("learn-begin").click();
    await flush();
    h.tickSeconds(600);
    h.getAudio().finishCleanly();
    await flush();
    assert.equal(h.getAudio().srcs.at(-1), "/api/voice/v3", "must jump to recap segment when session duration met");
  }

  // 5) HTTP 429 quota limit stops auto-advance cleanly and surfaces error in Just Listen status
  {
    const plan = makePlan(5);
    const h = makeHarness({
      sendImpl: async (path) => {
        if (path === "/api/learn/shuffle") {
          return {
            session_id: "s5", title: "Part 0", category_label: "Science", difficulty: "beginner",
            duration: 5, plan, stage: "lesson", epistemic_note: "",
            cards: { hook: "h", explanation: "e", analogy: "a", example: "x", takeaway: "t" },
            application_question: "q?", line: { text: "s0", language: "en", voice: "v0" },
          };
        }
        throw Object.assign(new Error("Your session credit limit is reached."), { status: 429 });
      },
    });
    h.modeListen.click();
    h.getEl("learn-begin").click();
    await flush();
    h.getAudio().finishCleanly();
    await flush();
    assert.match(h.getEl("learn-preload-status").textContent, /credit limit/i);
    assert.equal(h.getAudio().srcs.length, 1);
  }

  // 6) Extend +5 min invalidates stale cached recap at the shifted index
  {
    const plan = makePlan(5);
    let segCalls = 0;
    const h = makeHarness({
      sendImpl: async (path, body) => {
        if (path === "/api/learn/shuffle") {
          return {
            session_id: "s5", title: "Part 0", category_label: "Science", difficulty: "beginner",
            duration: 5, plan: JSON.parse(JSON.stringify(plan)), stage: "lesson", epistemic_note: "",
            cards: { hook: "h", explanation: "e", analogy: "a", example: "x", takeaway: "t" },
            application_question: "q?", line: { text: "s0", language: "en", voice: "v0" },
          };
        }
        segCalls += 1;
        if (body.extend) {
          const extPlan = JSON.parse(JSON.stringify(plan));
          extPlan.segments.splice(2, 0, { index: 2, id: "ext-1", kind: "case_study", title: "Bonus case study", estimated_seconds: 300 });
          extPlan.segments.forEach((s, i) => (s.index = i));
          extPlan.session_minutes = 10;
          extPlan.target_seconds = 600;
          return {
            session_id: "s5", index: 2, total: 4, kind: "case_study", title: "Bonus case study",
            summary: "bonus", estimated_seconds: 300, plan: extPlan,
            line: { text: "bonus", language: "en", voice: "v-bonus" }, done: false,
          };
        }
        const s = plan.segments[body.index];
        return {
          session_id: "s5", index: body.index, total: 3, kind: s.kind, title: s.title,
          summary: `sum-${body.index}`, estimated_seconds: s.estimated_seconds, plan,
          line: { text: `s${body.index}`, language: "en", voice: `v${body.index}` }, done: s.kind === "recap",
        };
      },
    });
    h.modeListen.click();
    h.getEl("learn-begin").click();
    await flush();
    h.getEl("learn-seg-extend").click();
    await flush();
    assert.equal(h.getAudio().srcs.at(-1), "/api/voice/v-bonus");
    assert.equal(h.getEl("learn-seg-label").textContent, "Part 3 of 4 · Bonus case study");
  }

  console.log("ALL_DAY4_JS_OK");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
"""
        proc = subprocess.run(
            ["node", "-e", harness],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            timeout=15,
        )
        self.assertEqual(proc.returncode, 0, f"stdout:\n{proc.stdout}\nstderr:\n{proc.stderr}")
        self.assertIn("ALL_DAY4_JS_OK", proc.stdout)


if __name__ == "__main__":
    unittest.main()
