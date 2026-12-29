// The session: which screen you are on, what Wobble has heard, and what happens next.
// The server decides every verdict and every next step. This file only shows them.

const $ = (id) => document.getElementById(id);

// textContent everywhere: learner text and AI text are never treated as HTML.
function add(parent, tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  parent.append(node);
  return node;
}

async function api(path, options) {
  const opts = { ...(options || {}) };
  opts.headers = {
    ...(opts.headers || {}),
    "X-Caption-Script": captionScript,
    "X-Gujarati-Style": gujaratiStyle,
    "X-Display-Language": displayLanguage,
  };
  let response;
  try {
    response = await fetch(path, opts);
  } catch {
    throw Object.assign(new Error("I can't reach the server. Your words are still here, so try again in a moment."), { offline: true });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const isAuthDenied = response.status === 401 || (response.status === 403 && /access code|access session/i.test(data.error || ""));
    if (isAuthDenied && path !== "/api/access/unlock" && window.WobbleDemo) {
      handleAuthExpired(withAccounts() && isUnlocked() ? "Your sign-in has ended. Please sign in again." : liveNote());
      throw Object.assign(new Error(data.error || "Access code required."), { status: response.status, authRequired: true });
    }
    throw Object.assign(new Error(data.error || "Something went wrong. Please try again."), { status: response.status });
  }
  return data;
}

const send = (path, body) => {
  if (window.WobbleDemo?.isActive()) {
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        try {
          resolve(WobbleDemo.handle(path, body));
        } catch (err) {
          reject(err);
        }
      }, 280);
    });
  }
  return api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
};

let sttProvider = "dictate";
let sttMode = "codemix";
let lastSttInfo = "";

const sttHeaders = () => {
  const headers = { "X-STT-Provider": sttProvider, "X-STT-Mode": sttMode };
  if (language && LANGUAGE_CODES[language]) headers["X-STT-Language"] = LANGUAGE_CODES[language];
  const terms = [topic?.title, ...(topic?.sides || [])].filter(Boolean).join(",");
  if (terms) headers["X-STT-Keyterms"] = terms.slice(0, 200);
  return headers;
};

const transcribe = async (clip) => {
  const res = await api("/api/transcribe", {
    method: "POST",
    headers: { "Content-Type": clip.type, ...sttHeaders() },
    body: clip,
  });
  lastSttInfo = res.provider === "saaras"
    ? `Transcript: mixed languages${res.language ? ` · ${res.language}` : ""}`
    : `Transcript: English letters${res.language ? ` · ${res.language}` : ""}`;
  if ($("stt-used-label")) $("stt-used-label").textContent = lastSttInfo;
  return res.text;
};

// ---- What you can choose ----

const MODES = {
  warmup: { name: "Warm Up", icon: "flame", tag: "The desk, think out loud", place: "The desk",
    text: "Think out loud without judgment. Wobble listens, writes it down, and asks about the shaky parts.",
    go: "Sit at the desk", foot: "No timer. Think at your own pace." },
  interview: { name: "Interview Room", icon: "messages-square", tag: "The rehearsal, one question", place: "The rehearsal",
    text: "One question, one follow-up and one real case, with feedback on your own words each time.",
    go: "Start rehearsal", foot: "One question at a time." },
  pressure: { name: "Pressure Round", icon: "zap", tag: "Think on your feet, real cases", place: "Think on your feet",
    text: "Straight into real cases. Practise staying calm when things break.",
    go: "Test my thinking", foot: "No multiple choice. Real reasoning." },
};
const LENGTHS = [[0, "Off"], [5, "5 min"], [15, "15 min"], [30, "30 min"]];
const DEFAULT_LANGUAGES = [
  ["", "Any mix", true],
  ["en", "English", true],
  ["hi", "Hindi · हिन्दी", true],
  ["gu", "Gujarati · ગુજરાતી (Natural)", true],
  ["gu-mix", "Gujarati + English (Mixed)", true],
  ["bn", "Bengali · বাংলা", false],
  ["mr", "Marathi · मराठी", false],
  ["ta", "Tamil · தமிழ்", false],
  ["te", "Telugu · తెలుగు", false],
  ["kn", "Kannada · ಕನ್ನಡ", false],
  ["ml", "Malayalam · മലയാളം", false],
  ["pa", "Punjabi · ਪੰਜਾਬੀ", false],
  ["od", "Odia · ଓଡ଼ିଆ", false],
];
let LANGUAGES = DEFAULT_LANGUAGES.map(([id, label]) => [id, label]);
let LIVE_LANGUAGES = DEFAULT_LANGUAGES.filter(([id, , live]) => id && live).map(([id, label]) => [id, label.split(" ·")[0]]);
let LANGUAGE_CODES = {
  en: "en-IN", hi: "hi-IN", gu: "gu-IN", bn: "bn-IN", mr: "mr-IN",
  ta: "ta-IN", te: "te-IN", kn: "kn-IN", ml: "ml-IN", pa: "pa-IN", od: "od-IN",
};
const SLOW = 8000;
const CASE_SECONDS = 120;

let topics = [];
let topic = null;
let mode = "warmup";
let minutes = 0;
let language = "";
let languagePref = "";
let gujaratiStyle = "natural";
let captionScript = "roman";
let displayLanguage = (() => {
  try { return localStorage.getItem("wobble_display_lang_v1") || ""; } catch { return ""; }
})();
let practiceCoaching = (() => {
  try { return localStorage.getItem("wobble_practice_coaching_v1") === "1"; } catch { return false; }
})();
let liveReady = false;

let stage = "teach"; // teach, answer, apply or judged
let lesson = null; // what the server last said about this lesson
let cases = null; // the Pressure Round: [{ topic, lesson, data }]
let current = 0;
let turns = [];
let working = false;
let talk = null; // the mic while it records
let call = null;
let deadline = 0;
let timeIsUp = false;
let lastWords = ""; // so that nothing is lost when a request fails
let answered = false; // your words are in, and Wobble's reply is on the screen
let ending = null; // the end of an interview: the recap waits until you have read the feedback
let recapOf = null; // the lesson or the round that the recap shows

const roomWobble = wobbleWith($("room-wobble"), $("room-ideas"));
const callWobble = wobbleWith($("call-wobble"), $("call-ideas"));

// ---- Screens ----

const LIVE_SCREENS = new Set(["setup", "learn", "room", "star-room", "quickprep-room", "rehearsal-room", "phone"]);
const SAFE_SCREENS = new Set(["home", "hub", "walkthrough", "wobbles"]);
const inSession = () => ["room", "phone", "star-room", "quickprep-room", "rehearsal-room"].includes(document.body.dataset.screen);

function showRaw(screen, focus = true) {
  if (!["home", "setup", "learn", "wobbles", "walkthrough"].includes(screen)) $("toast").textContent = "";
  const prev = document.body.dataset.screen;
  document.body.dataset.screen = screen;
  document.body.dataset.mode = mode;
  for (const name of ["home", "hub", "walkthrough", "setup", "room", "star-room", "learn", "quickprep-room", "rehearsal-room", "wobbles", "phone", "briefing"]) {
    const el = $(name);
    if (el) el.hidden = name !== screen;
  }
  $("top").hidden = inSession();
  $("session").hidden = !inSession();
  for (const [id, name] of [["nav-practice", "setup"], ["nav-learn", "learn"], ["nav-wobbles", "wobbles"], ["nav-recap", "briefing"]])
    screen === name ? $(id).setAttribute("aria-current", "page") : $(id).removeAttribute("aria-current");
  document.querySelector("meta[name=theme-color]").content = getComputedStyle(document.body).getPropertyValue("--page").trim();
  document.title = {
    home: "Wobble",
    hub: "What are we doing today?. Wobble",
    walkthrough: "Guided preview. Wobble",
    setup: "Practice. Wobble",
    room: `${MODES[mode].name}. Wobble`,
    "star-room": "Behavioural STAR. Wobble",
    learn: "Learn something new. Wobble",
    "quickprep-room": "Quick Prep. Wobble",
    "rehearsal-room": "5-min Rehearsal. Wobble",
    wobbles: "My Wobbles. Wobble",
    phone: "Call. Wobble",
    briefing: "Learning recap. Wobble",
  }[screen] || "Wobble";
  syncNotebookNav();
  if (prev !== screen) {
    if ($("lang-drawer") && !$("lang-drawer").hidden) {
      $("lang-drawer").hidden = true;
      $("lang-settings-btn")?.setAttribute("aria-expanded", "false");
    }
    window.onScreenChange?.(screen);
  }
  window.WobbleTour?.maybeAutoStart(screen);
  if (!focus) return;
  scrollTo(0, 0);
  $(screen).querySelector("h1")?.focus({ preventScroll: true });
}

// My Wobbles joins the menu once this browser has something saved in it.
function syncNotebookNav() {
  const hasItems = ["wobble_my_wobbles_v1", "wobble_learn_saved_v1", "wobble_jd_guides_v1"].some((key) => {
    try { return JSON.parse(localStorage.getItem(key) || "[]").length > 0; } catch { return false; }
  });
  $("nav-wobbles").hidden = !hasItems && document.body.dataset.screen !== "wobbles";
}

// A thin line under the sticky header: how far down a long page you are.
function syncPageProgress() {
  const root = document.documentElement;
  const room = root.scrollHeight - innerHeight;
  $("page-progress").hidden = room < innerHeight * 0.25;
  $("page-progress").style.transform = `scaleX(${room > 0 ? Math.min(1, scrollY / room) : 0})`;
}
addEventListener("scroll", syncPageProgress, { passive: true });
new ResizeObserver(syncPageProgress).observe(document.body);

function show(screen, focus = true) {
  if (LIVE_SCREENS.has(screen)) {
    const track = screen === "learn" ? "learn" : "practice";
    if (!requireUnlocked(() => showRaw(screen, focus), { safeScreen: currentSafeScreen(), demoTrack: track })) {
      return;
    }
  }
  showRaw(screen, focus);
}

function sessionBar(label, about) {
  $("session-mode").textContent = label;
  $("session-topic").textContent = about;
  $("session-language").textContent = languagePref
    ? (LANGUAGES.find(([code]) => code === languagePref)?.[1]?.split(" (")[0] || "Mixed languages welcome")
    : "Mixed languages welcome";
}

let toastTimer;
function toast(text) {
  $("toast").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").textContent = ""), 3500);
}

// ---- Wobble's face ----

let resting = "idle";
let flashing = 0;

function mood(name) {
  resting = name;
  if (!flashing) feel(name);
}
function feel(name) {
  (document.body.dataset.screen === "phone" ? callWobble : roomWobble).feel(name);
}
function flash(name, time = 1300) {
  feel(name);
  clearTimeout(flashing);
  flashing = setTimeout(() => {
    flashing = 0;
    feel(resting);
  }, time);
}
const calmMood = () => (mode === "interview" || stage === "apply" ? "asking" : "idle");

// ---- The map of ideas ----

function sideOf(point) {
  const twins = topic.points.filter((other) => other.short === point.short).length > 1;
  return topic.sides && twins && point.side !== "both" ? topic.sides[point.side === "a" ? 0 : 1] : "";
}

function ideasFrom(results, note) {
  return topic.points.map((point) => {
    const result = results && results.find((item) => item.id === point.id);
    return { id: point.id, name: point.short || point.label, side: sideOf(point), state: result ? result.verdict : "missing",
      onPick: note && (() => note(point, result)) };
  });
}

function explainIdea(point, result) {
  const place = $("idea-note");
  place.replaceChildren();
  const state = result ? result.verdict : "missing";
  const prismTag = result?.prism?.decision
    ? ` · AI check: ${result.prism.decision.replace("_", " ")} (${Math.round((result.prism.confidence || 0) * 100)}%)`
    : "";
  if (state === "missing") place.textContent = `Not said yet: ${point.label}${prismTag}`;
  else if (state === "unclear") {
    const why = result?.prism?.reason ? `Uncertain (${result.prism.reason})` : "I found no exact words to back this one up, so I did not judge it.";
    place.textContent = `${why}${prismTag}`;
    if (result?.evidence) {
      place.append(" You said: ");
      add(place, "q", "", result.evidence);
    }
  } else {
    place.append(`${STATES[state].name}. You said: `);
    add(place, "q", "", result.evidence || "");
    if (prismTag) add(place, "span", "small", prismTag);
  }
}

// In the Pressure Round every chip is one case. In the Interview Room the feedback card does this job.
function caseState(item) {
  const results = item.data?.results;
  const some = (verdict) => results.some((r) => r.verdict === verdict);
  return !results ? "missing" : results.every((r) => r.verdict === "correct") ? "correct"
    : some("misconception") ? "misconception" : some("unclear") ? "unclear" : some("correct") ? "unclear" : "missing";
}
function paint(name = calmMood()) {
  const ideas = cases ? cases.map((item) => ({ id: item.topic.id, name: item.topic.title, side: item.skipped ? "Skipped" : "", state: caseState(item) }))
    : mode === "interview" ? [] : ideasFrom(lesson?.results, explainIdea);
  roomWobble.show({ ideas, mood: name });
  resting = name;
  $("progress").hidden = !ideas.length;
}

// ---- The clock ----

function startClock() {
  timeIsUp = false;
  deadline = minutes ? Date.now() + minutes * 60000 : 0;
  $("clock").hidden = !deadline;
  tick();
}
function tick() {
  if (!deadline || !inSession()) return;
  const left = Math.max(0, Math.round((deadline - Date.now()) / 1000));
  $("clock").textContent = left ? `${clock(left)} left` : "Time's up";
  if (left || timeIsUp) return;
  timeIsUp = true;
  if (document.body.dataset.screen === "room" && stage !== "judged")
    notice("Time's up. Finish this thought if you like, then open your recap.", [["See my recap", finish]]);
  else toast("Time's up. Finish this thought.");
}
setInterval(tick, 1000);

let caseTimer;
function startCountdown() {
  clearInterval(caseTimer);
  const on = $("countdown").checked && mode === "pressure" && stage === "apply" && !answered;
  $("countdown-left").hidden = !on;
  if (!on) return;
  const end = Date.now() + CASE_SECONDS * 1000;
  const step = () => {
    const left = Math.max(0, Math.round((end - Date.now()) / 1000));
    $("countdown-left").textContent = left ? clock(left) : "Take your time and finish.";
    if (!left) clearInterval(caseTimer);
  };
  step();
  caseTimer = setInterval(step, 1000);
}
$("countdown").onchange = startCountdown;

// ---- Messages ----

const say = (text) => ($("status").textContent = text);

// Moves as little as possible.
const bringUp = (id) => $(id).scrollIntoView({ block: "nearest" });

// Every problem says what happened, what is safe, and what to press.
function notice(text, actions = []) {
  $("notice-text").textContent = text;
  $("notice-actions").replaceChildren();
  for (const [label, act] of actions) {
    const button = add($("notice-actions"), "button", "chip", label);
    button.type = "button";
    button.onclick = () => {
      clearNotice();
      act();
    };
  }
  $("notice").hidden = false;
  bringUp("notice");
}
const clearNotice = () => ($("notice").hidden = true);

// What the mic and Wobble are doing right now. Only this one state is ever on the screen.
const VOICE_WORDS = { ready: "Ready", edit: "Check your words", recording: "Recording", writing: "Writing it down", thinking: "Wobble is thinking", sent: "Sent", blocked: "Mic is off" };
function voiceState(state, extra = "") {
  document.body.dataset.voice = state;
  $("voice-state").textContent = VOICE_WORDS[state] + extra;
  if (state === "edit" && /^Tap the mic/.test($("status").textContent)) say(""); // you know how by now
  buttons();
}

function problem(error, words) {
  mood("tired");
  if (words) $("words").value = words;
  voiceState(words ? "edit" : "ready");
  if (error?.authRequired) return;
  const again = ["Try again", () => submit(words)];
  if (error.status === 404 && stage !== "teach")
    return notice("I lost track of this session, probably because the server restarted. Your words are still here.",
      [["Start this topic again", () => begin(words)]]);
  if (error.status === 400 || error.status === 422) return notice(error.message);
  if (/credits have run out|enough for one day/.test(error.message))
    return notice(error.message, lesson?.lesson && stage !== "teach" ? [["See my recap", finish]] : []);
  notice(error.message, words ? [again] : []);
}

// ---- Wobble's voice ----

const player = new Audio();
let quiet = false; // the voice failed once, so say that it is text only

function voice(id) {
  player.pause();
  $("hear").hidden = !id || answered; // the reply card has its own button
  if (!id) return Promise.resolve();
  player.src = window.WobbleDemo ? WobbleDemo.voiceUrl(id) : `/api/voice/${id}`;
  return speak();
}
function speak() {
  if (player.error) player.load();
  player.currentTime = 0;
  return new Promise((done) => {
    for (const end of ["pause", "ended", "error"]) player.addEventListener(end, () => done(), { once: true });
    player.play().catch(() => done()); // the words are on screen, whatever the browser says
  });
}
// The button at the top and the one on the reply card say the same thing.
let hearLabel = "Hear it again";
function hearing(label) {
  hearLabel = label;
  for (const button of document.querySelectorAll("#hear, .hear")) button.lastElementChild.textContent = label;
}
player.addEventListener("playing", () => {
  quiet = false;
  mood("talking");
  hearing("Stop");
});
for (const end of ["pause", "ended", "error"])
  player.addEventListener(end, () => {
    if (resting === "talking") mood(document.body.dataset.screen === "phone" ? "listening" : answered ? "idle" : calmMood());
    hearing(end === "error" ? "No sound. Try the voice again" : "Hear it again");
    if (end === "error" && !quiet && document.body.dataset.screen === "room") {
      quiet = true;
      say("No sound right now. Everything Wobble says is written here.");
    }
  });
$("hear").onclick = () => (player.paused ? speak() : player.pause());

// ---- The room ----

function buttons() {
  const taken = working || Boolean(talk);
  const open = !answered && stage !== "judged";
  const has = Boolean($("words").value.trim());
  $("controls").hidden = !open;
  $("words").readOnly = taken || !open;
  $("mic").disabled = working || !CAN_LISTEN;
  $("mic").classList.toggle("on", Boolean(talk));
  setIcon($("mic").firstElementChild, talk ? "square" : CAN_LISTEN ? "mic" : "mic-off");
  $("mic-label").textContent = talk ? "Stop recording" : has ? "Record more" : "Answer out loud";
  $("send").disabled = taken || !has;
  $("restart").disabled = working;
  $("restart").hidden = !has && !talk;
  $("hint").hidden = mode !== "warmup" || stage === "apply" || Boolean(talk);
  $("hint").disabled = taken || Boolean(lesson?.told);
  $("end").disabled = $("to-call").disabled = $("skip").disabled = working;
  for (const button of $("next").querySelectorAll("button")) button.disabled = working || Boolean(button.dataset.spent);
  $("countdown-row").hidden = !(mode === "pressure" && stage === "apply") || answered;
}
$("words").oninput = () => {
  if (!talk && !working) voiceState($("words").value.trim() ? "edit" : "ready");
};

const STEP = { teach: 1, answer: 2, apply: 3, judged: 3 };

function where() {
  sessionBar(cases ? `Pressure Round, case ${current + 1} of ${cases.length}`
    : mode === "interview" ? `The rehearsal, question ${STEP[stage] - (answered && stage !== "judged" ? 1 : 0)} of 3` : `${MODES[mode].place}, ${MODES[mode].name}`, topic.title);
  $("where").textContent = cases ? "Your cases" : lesson?.results ? `${count(lesson.results, "correct")} of ${topic.points.length} ideas steady` : "Ideas Wobble listens for";
}

function speakLine(text, { who = "Wobble asks", reaction = "", good, language: code = "en" } = {}) {
  $("who").textContent = who;
  $("reaction").hidden = !reaction;
  $("reaction").textContent = reaction;
  $("reaction").className = good === true ? "good" : good === false ? "shaky" : "";
  $("line").textContent = text;
  $("line").lang = langOf(code); // helps screen readers
  $("line").classList.toggle("long", text.length > 95);
}
const langOf = (code) => {
  if (!code || code === "en") return "en";
  const base = code === "od" ? "or" : code;
  return captionScript === "native" ? base : `${base}-Latn`;
};

function showSituation(here) {
  $("case").hidden = !here;
  $("in-english").hidden = !here?.english;
  $("case-title").textContent = `Real case: ${topic.title}`;
  if (!here) return;
  $("situation").textContent = here.text;
  $("situation").lang = langOf(here.language);
  $("in-english").textContent = here.english ? `In English: ${here.english}` : "";
}

function log(who, text) {
  if (!text) return;
  turns.push([who, text]);
  const row = add($("turns"), "li", who === "You" ? "me" : "", "");
  add(row, "b", "", who);
  row.append(text);
}

function enterRoom(words = "") {
  stage = cases ? "apply" : "teach";
  turns = [];
  lastWords = "";
  ending = null;
  $("turns").replaceChildren();
  $("log").open = false;
  $("room-foot").textContent = MODES[mode].foot;
  $("to-call").hidden = mode === "interview";
  $("to-call").textContent = mode === "pressure" ? "Talk it through on a call" : "Switch to voice call";
  freshCard(words);
  show("room");
  tick();
}

// An empty transcript for the next answer.
function freshCard(words = "") {
  answered = false;
  clearNotice();
  $("next").hidden = true;
  $("next").replaceChildren();
  $("idea-note").textContent = "";
  $("hear").hidden = true;
  $("words").value = words;
  say(CAN_LISTEN ? "Tap the mic, talk, and tap it again. You can edit the words before you send them." : "This browser can't record here. Type your answer.");
  voiceState(words ? "edit" : "ready");
}

function begin(words = "") {
  lesson = null;
  cases = null;
  startClock();
  if (mode === "pressure") return beginPressure();
  enterRoom(words);
  speakLine(topic.prompt, { who: mode === "interview" ? "Your question" : "Wobble asks" });
  showSituation(null);
  log("Wobble", topic.prompt);
  where();
  paint(mode === "interview" ? "asking" : "listening");
  buttons();
}

// Reads what the server decided, and shows Wobble's reply.
function follow(data) {
  const before = lesson?.results || [];
  const results = data.results;
  lesson = { ...lesson, ...data, told: false };
  const line = data.line;
  const nothing = !data.asked && !data.situation;
  if (data.asked) stage = "answer";
  else if (data.situation) stage = "apply";

  const was = (item) => before.find((old) => old.id === item.id)?.verdict;
  const clicked = results.some((item) => item.verdict === "correct" && was(item) !== "correct");
  const wobbled = results.some((item) => item.verdict === "misconception" && was(item) !== "misconception");

  const reaction = line.reaction || "";
  const rest = line.text.slice(reaction.length).trim();
  const reply = { text: rest, reaction, good: data.got_it ?? undefined, language: line.language, situation: data.situation };
  log("Wobble", line.text);
  if (data.situation) log("Wobble", data.situation.text);
  $("idea-note").textContent = "";

  if (nothing) {
    answerCard({ title: "Let's untangle that", tag: "Nothing to build on yet", reply, actions: [["Say it again", () => freshCard(lastWords), "rotate-ccw"], ["Choose another topic", () => show("setup")]] });
  } else if (mode === "interview" && before !== results && lastWords) {
    interviewFeedback(data, reply);
  } else if (data.asked) {
    followUp(data, reply);
  } else {
    nextQuestion(reply);
  }
  where();
  paint(nothing ? "confused" : answered ? "idle" : calmMood());
  if (clicked) flash("clicking");
  else if (wobbled) flash("confused");
  buttons();
  voice(line.voice).then(() => {
    if (data.situation?.voice && stage === "apply" && !talk && !working && document.body.dataset.screen === "room") voice(data.situation.voice);
  });
}

// The question goes to the top, and the transcript is empty again.
function nextQuestion({ text, reaction, good, language: code, situation }, record = false) {
  freshCard();
  $("hear").hidden = !player.src;
  speakLine(situation ? text || "Here is a real case." : text, { who: situation ? "Now a real case" : "Wobble asks", reaction, good, language: code });
  showSituation(situation);
  where();
  mood(calmMood());
  buttons();
  scrollTo(0, 0);
  $("line").focus({ preventScroll: true });
  if (record && CAN_LISTEN) $("mic").click();
  else if (record !== false) $("words").focus();
}

// ---- Wobble's reply under your words ----

function openNext(className) {
  answered = true;
  voiceState("sent");
  say("");
  const card = $("next");
  card.className = `card ${className}`;
  card.replaceChildren();
  card.hidden = false;
  return card;
}

function actionRow(card, actions) {
  const row = add(card, "div", "row", "");
  actions.filter(Boolean).forEach(([label, act, icon], i) => {
    const button = add(row, "button", i ? "secondary" : "primary", "");
    button.type = "button";
    if (icon) setIcon(add(button, "i", "", ""), icon);
    button.append(label);
    button.onclick = act;
  });
  card.scrollIntoView({ block: "nearest" });
  card.focus({ preventScroll: true });
  return row;
}

function answerCard({ title, tag, evidenceChecked, reply, actions }) {
  const card = openNext("follow");
  const head = add(card, "div", "spread", "");
  add(head, "h2", "", title);
  const meta = add(head, "div", "row", "");
  if (evidenceChecked === true) add(meta, "span", "evidence-badge", "Evidence checked");
  add(meta, "span", "mono", tag);
  if (reply.reaction) add(card, "p", `reaction ${reply.good === true ? "good" : reply.good === false ? "shaky" : ""}`, reply.reaction);
  const question = add(card, "p", "question", reply.text);
  question.lang = langOf(reply.language);
  actionRow(card, actions);
  return card;
}

function hearAgain(row) {
  const button = add(row, "button", "text hear", "");
  button.type = "button";
  setIcon(add(button, "i", "", ""), "volume");
  add(button, "span", "", hearLabel);
  button.onclick = () => (player.paused ? speak() : player.pause());
}

const speakOrType = (reply) => [
  CAN_LISTEN && ["Answer out loud", () => nextQuestion(reply, true), "mic"],
  ["Type my answer", () => nextQuestion(reply, null), "keyboard"],
];

function followUp(data, reply) {
  const gapItem = (data.results || []).find((r) => r.id === data.asked);
  const uncertain = Boolean(gapItem?.prism?.uncertain);
  const card = answerCard({
    title: uncertain ? "Let's clarify that part" : "Targeted follow-up",
    tag: uncertain ? "Uncertain · Clarifying question" : "Gentle nudge",
    evidenceChecked: data.evidence_checked === true,
    reply,
    actions: speakOrType(reply),
  });
  const more = add(card, "div", "row", "");
  const hint = add(more, "button", "text", "");
  hint.type = "button";
  setIcon(add(hint, "i", "", ""), "lightbulb");
  hint.append("Give me a hint");
  hint.onclick = () => askHint((line, told) => {
    reply.text = line.text;
    reply.reaction = told ? TOLD : "A smaller step";
    reply.good = undefined;
    reply.language = line.language;
    followUp(data, reply);
    if (told) $("next").querySelector(".text").dataset.spent = "yes";
  });
  const skip = add(more, "button", "text", "Skip to the real case");
  skip.type = "button";
  skip.onclick = skipAhead;
  hearAgain(more);
}

// Feedback uses only what the server found: your quotes, the idea that is still open, and its fact.
function feedbackCard({ title, shaky, state, landed, sharpen, question, actions, evidenceChecked }) {
  const card = openNext(`feedback ${shaky ? "shaky" : ""}`);
  const head = add(card, "div", "head", "");
  const face = add(head, "img", "wobble", "");
  face.alt = "";
  pose(face, shaky ? "confused" : landed.length ? "clicking" : "thinking");
  const words = add(head, "div", "", "");
  add(words, "h2", "", title);
  add(words, "p", "mono", "Feedback on your own words");
  if (evidenceChecked === true) add(words, "span", "evidence-badge", "Evidence checked");
  add(head, "span", "state", state);
  const boxes = add(card, "div", "boxes", "");
  const landedBox = add(boxes, "div", "box", "");
  add(landedBox, "p", "mono", "What landed");
  if (!landed.length) add(landedBox, "p", "", "Nothing I can quote yet. That is what rehearsals are for.");
  const list = add(landedBox, "ul", "", "");
  for (const item of landed) {
    const row = add(list, "li", "", "");
    add(row, "strong", "", item.label);
    if (item.evidence) add(row, "q", "", item.evidence);
  }
  if (sharpen.length) {
    const box = add(boxes, "div", "box sharpen", "");
    add(box, "p", "mono", sharpen.length > 1 ? "Things to sharpen" : "One thing to sharpen");
    const rows = add(box, "ul", "", "");
    for (const item of sharpen) {
      const row = add(rows, "li", "", "");
      add(row, "strong", "", item.label);
      if (item.evidence) add(row, "q", "", item.evidence);
      if (item.text) add(row, "span", "", item.text);
    }
  }
  if (question?.text) {
    const p = add(card, "p", "question", question.text);
    p.lang = langOf(question.language);
  }
  const row = actionRow(card, actions);
  if (question?.text) hearAgain(row);
}

// In words, because one answer cannot give an honest score.
const standing = (results) => (results.every((r) => r.verdict === "correct") ? "Steady" : results.some((r) => r.verdict === "correct") ? "Getting there"
  : results.some((r) => r.verdict === "misconception") ? "Shaky" : "Just started");

function interviewFeedback(data, reply) {
  const landed = data.results.filter((r) => r.verdict === "correct");
  const wrong = data.results.find((r) => r.verdict === "misconception");
  const open = data.results.find((r) => r.id === data.asked) || wrong || data.results.find((r) => r.verdict !== "correct");
  const sharpen = !open ? [] : [{ label: open.label, evidence: open.verdict === "misconception" ? open.evidence : "",
    text: open.verdict === "misconception" ? "This part does not hold up yet." : open.verdict === "unclear" ? (open.prism?.reason || "I could not tell from your words. Say it more directly.") : "You have not touched on this yet." }];
  const steady = landed.length === data.results.length;
  feedbackCard({
    title: steady ? "That holds together." : landed.length ? "Wait, I think it's clicking." : "Let's untangle that.",
    state: standing(data.results), landed, sharpen,
    evidenceChecked: data.evidence_checked === true,
    question: data.situation ? null : reply,
    actions: data.situation ? [["Next: a real case", () => nextQuestion({ ...reply, reaction: "", text: "" })]] : speakOrType(reply),
  });
}

// ---- Talking and sending ----

async function busy(message, job, state = "thinking") {
  working = true;
  voiceState(state);
  clearNotice();
  say(message);
  player.pause();
  mood("thinking");
  const slow = setTimeout(() => say("Still thinking. Your words are safe here."), SLOW);
  try {
    return await job();
  } finally {
    clearTimeout(slow);
    working = false;
    if ($("status").textContent === message || $("status").textContent.startsWith("Still thinking")) say("");
    voiceState(answered ? "sent" : $("words").value.trim() ? "edit" : "ready");
    mood(answered ? "idle" : calmMood());
  }
}

async function submit(words) {
  words = (words ?? $("words").value).trim();
  if (!words || working || talk) return;
  if (!requireUnlocked(() => submit(words), { demoTrack: "practice" })) return;
  lastWords = words;
  $("words").value = words;
  try {
    if (stage === "teach") {
      const data = await busy("Wobble is thinking about what you said", () =>
        send("/api/teach", { topic: topic.id, creature: "wobble", words, mode, language }));
      log("You", words);
      follow(data);
    } else if (stage === "answer") {
      const data = await busy("Wobble is thinking about your answer", () => send("/api/answer", { lesson: lesson.lesson, words }));
      log("You", words);
      follow(data);
    } else if (stage === "apply") {
      const data = await busy("Wobble is trying your idea on the case", () => send("/api/apply", { lesson: lesson.lesson, words }));
      log("You", words);
      if (cases || mode === "interview") judged(data);
      else brief(data);
    }
  } catch (error) {
    problem(error, words);
  }
}

$("talk").onsubmit = (event) => {
  event.preventDefault();
  submit();
};
$("words").onkeydown = (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) submit();
};

async function skipAhead() {
  try {
    lastWords = "";
    follow(await busy("Finding you a real case", () => send("/api/skip", { lesson: lesson.lesson })));
  } catch (error) {
    problem(error);
  }
}

const TOLD = "Here it is. Now say it back in your own words.";
async function askHint(use) {
  try {
    const { line, told } = await busy("Finding a smaller step", () => send("/api/hint", { lesson: lesson.lesson }));
    log("Wobble", line.text);
    lesson.told = told;
    use(line, told);
    mood("encouraging");
    voice(line.voice);
    buttons();
  } catch (error) {
    problem(error);
  }
}
$("hint").onclick = () => {
  if (stage === "teach")
    return say(`Start with what it is, then give one example. Listen out for: ${topic.points[0].label.replace(/[?.]$/, "")}.`);
  askHint((line, told) => speakLine(line.text, { reaction: told ? TOLD : "A smaller step", language: line.language }));
};

$("restart").onclick = () => {
  if (talk) talk.cancel();
  $("words").value = "";
  voiceState("ready");
  $("words").focus();
};

// Tap, talk, tap. The words land in the box, where you can fix or add to them before you send.
$("mic").onclick = async () => {
  if (window.WobbleDemo?.isActive()) {
    if (working) return;
    clearNotice();
    player.pause();
    mood("listening");
    voiceState("recording");
    say("Demo mic: preparing a sample spoken answer (no live AI)...");
    await new Promise((r) => setTimeout(r, 700));
    $("words").value = WobbleDemo.sampleTranscript("topic", topic?.id, stage, lesson?.asked);
    say("Demo voice sample inserted. Edit it or send to Wobble.");
    voiceState("edit");
    mood("idle");
    $("send").focus({ preventScroll: true });
    return;
  }
  if (talk) return talk.finish();
  if (working) return;
  if (!requireUnlocked(() => $("mic").click(), { demoTrack: "practice" })) return;
  clearNotice();
  player.pause();
  const before = $("words").value.trim();
  const together = (text) => [before, text].filter(Boolean).join(" ").slice(0, 3000);
  try {
    await openMic();
  } catch (error) {
    mood("tired");
    voiceState("blocked");
    notice(micProblem(error), [["Type instead", () => {
      voiceState("ready");
      $("words").focus();
    }]]);
    return;
  }
  const started = performance.now();
  mood("listening");
  let cancelled = false;
  const recording = listen({ handsFree: false, transcribe,
    onTick: (seconds) => ($("voice-state").textContent = `Recording ${clock(seconds)}`),
    onText: (text) => {
      if (cancelled) return;
      $("words").value = together(text); // a long answer appears piece by piece
      $("words").scrollTop = $("words").scrollHeight;
    } });
  const text = recording.text;
  text.catch(() => {});
  const meter = setInterval(() => $("room-bars").style.setProperty("--loud", mic ? Math.min(1, mic.level() * 9).toFixed(2) : 0), 80);
  await new Promise((done) => {
    talk = {
      finish() {
        done();
        return recording.finish();
      },
      cancel() {
        cancelled = true;
        recording.cancel();
        done();
      },
    };
    say("Listening. Tap again when you are done.");
    voiceState("recording");
    text.then(done, done);
  });
  clearInterval(meter);
  $("room-bars").style.setProperty("--loud", 0);
  if (mic) mic.close();
  talk = null;
  if (cancelled) {
    mood(calmMood());
    return buttons();
  }
  try {
    const words = await busy("Writing down what you said", async () => {
      if (performance.now() - started < 1000) throw new Error("That was too short. Tap the mic, talk, then tap it again.");
      return text;
    }, "writing");
    $("words").value = together(words);
    say("Fix what I misheard, or add more.");
    voiceState("edit");
    $("send").focus({ preventScroll: true });
  } catch (error) {
    problem(error, $("words").value.trim());
  }
};

// ---- Pressure Round ----

async function beginPressure(only) {
  const checked = topics.filter((item) => !item.made_by_ai);
  const deck = only || (topic.made_by_ai ? [topic] : [topic, ...checked.filter((item) => item.id !== topic.id)]);
  cases = deck.map((item) => ({ topic: item }));
  current = 0;
  enterRoom();
  await openCase();
}

async function openCase() {
  const item = cases[current];
  topic = item.topic;
  stage = "apply";
  item.data = null;
  item.skipped = false;
  freshCard();
  speakLine("Okay, but what if it fails?", { who: "Your next case is on its way" });
  showSituation(null);
  where();
  paint("asking");
  scrollTo(0, 0);
  try {
    const data = await busy("Getting the case ready", () => send("/api/situation", { topic: topic.id, creature: "wobble", language }));
    lesson = data;
    speakLine("Okay, but what if it fails?", { who: "What would you do, and why?" });
    showSituation(data.situation);
    log("Wobble", data.situation.text);
    mood("asking");
    say(CAN_LISTEN ? "Tap the mic and talk me through what you do first." : "Type what you would do first, and why.");
    startCountdown();
    $("line").focus({ preventScroll: true });
    voice(data.situation.voice);
  } catch (error) {
    speakLine("This case did not load.", { who: "One moment" });
    notice(error.message, [["Try again", openCase]]);
  }
}

// The case is judged. In the Interview Room this is the last step before the recap.
function judged(data) {
  const item = cases?.[current];
  if (item) item.data = data;
  stage = "judged";
  startCountdown();
  const good = data.results.every((r) => r.verdict === "correct");
  const landed = data.results.filter((r) => r.verdict === "correct");
  const sharpen = data.results.filter((r) => r.verdict !== "correct").map((r) => ({ label: r.label, evidence: r.evidence, text: data.revision[r.id].fact }));
  const last = !cases || cases.every((other) => other.data || other.skipped);
  if (!cases) ending = data;
  const recap = ["See my recap", finish];
  feedbackCard({
    title: good ? "That holds up." : landed.length ? "Nearly there." : "Let's untangle that.",
    shaky: data.results.some((r) => r.verdict === "misconception"),
    state: standing(data.results), landed, sharpen,
    evidenceChecked: data.evidence_checked === true,
    actions: cases ? [last ? recap : ["Next case", nextCase], ["Try that again", openCase, "rotate-ccw"]]
      : [recap, ["Next: Pressure Round", () => {
          remember(data);
          pickMode("pressure");
          begin();
        }]],
  });
  where();
  paint(good ? "excited" : "encouraging");
  if (good) flash("celebrating", 1800);
  buttons();
  voice(data.line.voice);
}

$("skip").onclick = () => {
  if (talk) talk.cancel();
  cases[current].skipped = true;
  nextCase();
};

function nextCase() {
  const next = cases.findIndex((item) => !item.data && !item.skipped);
  if (next < 0) return finish();
  current = next;
  openCase();
}

// ---- Learning recap ----

let copyText = "";

async function finish() {
  player.pause();
  clearInterval(caseTimer);
  if (talk) talk.cancel();
  if (cases) {
    const done = cases.filter((item) => item.data);
    if (!done.length) return leave("No cases answered yet, so there is nothing to recap.");
    return brief(null, done);
  }
  if (ending) return brief(ending);
  if (!lesson?.lesson || stage === "teach") return leave("You haven't said anything yet, so there is nothing to recap.");
  try {
    brief(await busy("Putting your recap together", () => send("/api/finish", { lesson: lesson.lesson })));
  } catch (error) {
    problem(error);
  }
}

function leave(reason) {
  show("setup");
  if (reason) toast(reason);
}

// Fills the recap page without opening it.
function remember(data, done) {
  recapOf = { topic, mode, lesson: lesson?.lesson, done };
  const { text, next } = showRecap({ topic, data, cases: done });
  copyText = text;
  $("fix-wobbles").textContent = next.weak ? "Untangle this next" : "Try a Pressure Round";
  $("fix-wobbles").onclick = next.weak ? () => untangle(done) : () => {
    pickMode("pressure");
    begin();
  };
}
function brief(data, done) {
  remember(data, done);
  window.WobbleNotebook?.collectFromRecap({ topic, data, cases: done });
  show("briefing");
  if (data?.line && !ending) voice(data.line.voice);
}

async function untangle(done) {
  if (done) {
    pickMode("pressure");
    startClock();
    return beginPressure(done.filter((item) => item.data.results.some((r) => r.verdict !== "correct")).map((item) => item.topic));
  }
  topic = recapOf.topic;
  $("fix-wobbles").disabled = true;
  try {
    const data = await send("/api/retry", { lesson: recapOf.lesson });
    pickMode("warmup");
    cases = null;
    startClock();
    enterRoom();
    if (!data.asked) return follow(data);
    lesson = { ...data, told: false };
    stage = "answer";
    log("Wobble", data.line.text);
    nextQuestion({ text: data.line.text, reaction: "", language: data.line.language });
    paint("listening");
    voice(data.line.voice);
  } catch (error) {
    if (error.status === 404) {
      pickMode("warmup");
      begin();
      return toast("The server restarted, so we start this topic fresh.");
    }
    toast(error.message);
  } finally {
    $("fix-wobbles").disabled = false;
  }
}

$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(copyText);
    toast("Recap copied");
  } catch {
    toast("This browser did not allow copying. Print the page instead.");
  }
};
$("another").onclick = () => leave();
$("end").onclick = finish;

// ---- Call Wobble ----

const CALL_WORDS = {
  ready: "Ready when you are",
  incoming: "Incoming practice call",
  connecting: "Ringing",
  listening: "Your turn. Take your time.",
  speaking: "Wobble is speaking. Talk to cut in.",
  thinking: "Wobble is thinking",
  muted: "You are muted",
  paused: "Call paused",
  over: "Call ended",
};
const CALL_MOODS = { paused: "idle", ready: "idle", incoming: "ringing", connecting: "ringing", listening: "listening", speaking: "talking", thinking: "thinking", muted: "idle", over: "tired" };
let stopRing = () => {};
let captionsOn = true;
let muted = false;

function callState(state) {
  const shown = muted && state === "listening" ? "muted" : state;
  $("handset").dataset.state = shown;
  $("call-state").textContent = state === "speaking" && muted ? "Wobble is talking. You are muted." : CALL_WORDS[shown];
  if (!["listening", "speaking"].includes(state)) hideTip();
  $("call-ready").hidden = state !== "ready";
  $("call-incoming").hidden = state !== "incoming";
  $("call-over").hidden = !["over", "paused"].includes(state);
  $("call-controls").hidden = ["ready", "incoming", "over", "paused"].includes(state);
  // The same button lets you cut in, and in a call in turns it also sends your answer without the pause.
  const done = state === "listening" && call && !call.live;
  $("cut-in").disabled = !(state === "speaking" || done);
  setIcon($("cut-in").firstElementChild, done ? "send" : "hand");
  $("phone-title").textContent = { ready: "Call Wobble", incoming: "Wobble is calling" }[state] || "On a call with Wobble";
  $("captions-card").hidden = state === "ready";
  $("call-bars").classList.toggle("talking", state === "speaking");
  $("call-bars").classList.toggle("busy", ["connecting", "thinking"].includes(state));
  $("cut-in").lastElementChild.textContent = done ? "I'm done" : "Let me talk";
  if (["paused", "over"].includes(state)) flashing = clearTimeout(flashing); // no cheering about a dropped line
  mood(CALL_MOODS[shown]);
}

function caption(id, text) {
  $(id).dataset.text = text;
  $(id).textContent = captionsOn ? text : "";
}

function openPhone(incoming = false) {
  if (window.WobbleDemo?.isActive() || isAccessLocked()) {
    return requireUnlocked(() => openPhone(incoming), { demoTrack: "practice" });
  }
  topic = topic || topics[0];
  if (!topic) return toast("The topics are still loading.");
  player.pause();
  if (talk) talk.cancel();
  mode = "warmup";
  cases = null;
  lesson = null;
  ending = null;
  call = null;
  deadline = 0;
  muted = false;
  $("clock").hidden = true;
  sessionBar(liveReady ? "Late-night call" : "Call in turns", topic.title);
  $("call-turns").hidden = !liveReady;
  $("call-languages").parentElement.hidden = !liveReady;
  $("call-note").textContent = `About ${topic.title}. ` + (liveReady ? "Talk normally, cut in, or ask for a hint (Voice Agents: English, Hindi & Gujarati). Up to 3 minutes."
    : "Talk, then pause or tap I'm done. Wobble answers a few seconds later.");
  choices("call-languages", "call-languages", LIVE_LANGUAGES, LIVE_LANGUAGES.some(([id]) => id === language) ? language : "en", () => {});
  hideTip();
  callUi.level(0);
  show("phone");
  callWobble.show({ ideas: [], mood: "idle" });
  caption("call-line", `Got a minute for ${topic.title}?`);
  caption("you-said", "");
  $("call-left").textContent = "";
  callState(incoming ? "incoming" : "ready");
  if (!incoming) return;
  stopRing = ring();
  navigator.vibrate?.([200, 120, 200]);
}

const TIP_STAYS = 10000;
let tipSince = 0;
let tipTimer;
function hideTip() {
  clearTimeout(tipTimer);
  $("call-tip").textContent = "";
}

const callUi = {
  state: callState,
  wobble(text) {
    caption("call-line", text);
    log("Wobble", text);
  },
  you(text) {
    caption("you-said", `You: ${text}`);
    log("You", text);
  },
  left: (text) => ($("call-left").textContent = text),
  level: (loud) => $("call-bars").style.setProperty("--loud", loud.toFixed(2)),
  // Silence is fine. The screen offers a way on, so Wobble does not have to ask.
  // It stays long enough to read, whatever happens in between: a cough, a word, or Wobble talking.
  quiet(on) {
    clearTimeout(tipTimer);
    const shown = $("call-tip").textContent;
    if (on && shown) return;
    if (!on && shown) {
      tipTimer = setTimeout(hideTip, Math.max(0, tipSince + TIP_STAYS - Date.now()));
      return;
    }
    if (on) tipSince = Date.now();
    const next = on && (lesson?.results || []).find((item) => item.verdict !== "correct");
    $("call-tip").textContent = !on || !topic ? "" : `No rush. You could start with: ${(next || topic.points[0]).label.replace(/[?.]$/, "")}.` +
      (call?.live ? " Or say \u201cgive me a hint\u201d." : "");
  },
  // Sarvam closed the line. Nothing is lost, and the same call can go on.
  paused(text) {
    const said = lesson?.results?.some((item) => item.verdict !== "missing");
    callState("paused");
    caption("you-said", "");
    $("call-line").textContent = `${text} ${said ? "Everything you said is safe." : "Call back whenever you are ready."}`;
    const over = $("call-over");
    over.replaceChildren();
    return new Promise((choose) => {
      const button = (label, className, more) => (add(over, "button", className, label).onclick = () => choose(more));
      button("Keep talking", "primary", true);
      button(said ? "Go to the real case" : "Stop here", "secondary", false);
      over.querySelector("button").focus({ preventScroll: true });
    });
  },
  progress(data) {
    const before = lesson?.results || [];
    lesson = { ...lesson, ...data };
    callWobble.show({ ideas: ideasFrom(data.results), mood: resting });
    const was = (item) => before.find((old) => old.id === item.id)?.verdict;
    if (before.length && data.results.some((item) => item.verdict === "correct" && was(item) !== "correct")) flash("clicking");
    else if (data.results.some((item) => item.verdict === "misconception" && was(item) !== "misconception")) flash("confused");
  },
};

async function dial(live) {
  stopRing();
  turns = [];
  $("turns").replaceChildren();
  muted = false;
  setMute();
  lesson = null;
  callState("connecting");
  callWobble.show({ ideas: ideasFrom(null), mood: "ringing" });
  caption("call-line", "");
  $("hang-up").focus({ preventScroll: true });
  const endRing = live ? ring() : () => {};
  const code = document.querySelector("[name=call-languages]:checked")?.value || "en";
  const ui = { ...callUi, state: (state) => {
    endRing();
    callState(state);
  } };
  call = live
    ? liveCall(ui, { topicId: topic.id, language: code })
    : turnCall(ui, {
        firstLine: topic.prompt,
        say: (line) => voice(line.voice),
        hush: () => player.pause(),
        turn: (words) => lesson?.asked
          ? send("/api/answer", { lesson: lesson.lesson, words })
          : send("/api/teach", { topic: topic.id, creature: "wobble", words, mode: "warmup", language }),
      });
  const result = await call.done;
  endRing();
  await afterCall(result);
}

async function afterCall({ reason, problem: message, lost, data }) {
  const wasLive = call.live;
  const said = lesson?.results?.some((item) => item.verdict !== "missing");
  $("call-left").textContent = "";
  if (reason === "failed" || reason === "dropped" || !said) {
    callState("over");
    if (reason === "failed") $("call-state").textContent = "The call did not start";
    if (reason === "dropped") $("call-state").textContent = "The line dropped";
    caption("you-said", "");
    $("call-line").textContent = message || (said ? "What you said is safe, and the ideas still show it."
      : reason === "you" ? "No idea came across yet. Call again whenever you like." : "I did not catch any ideas that time.");
    const over = $("call-over");
    over.replaceChildren();
    const button = (label, act, main) => {
      const node = add(over, "button", main ? "primary" : "secondary", label);
      node.onclick = act;
    };
    if (said) button("Carry on with a real case", () => toRealCase(wasLive, lost), true);
    button("Call again", () => dial(wasLive), !said);
    if (wasLive) button("Talk in turns instead", () => dial(false));
    else button("Type instead", () => {
      begin();
      $("words").focus();
    });
    over.querySelector("button").focus({ preventScroll: true });
    call = null;
    return;
  }
  await toRealCase(wasLive, lost, data);
}

// After the call comes a new situation, on your own.
async function toRealCase(wasLive, lost, data) {
  callState("thinking");
  $("call-controls").hidden = true;
  $("call-over").hidden = true;
  $("call-state").textContent = "Looking back at your call";
  const ask = () => (wasLive ? send("/api/live/end", { lesson: lesson.lesson }) : send("/api/skip", { lesson: lesson.lesson }));
  try {
    data = data || (await ask().catch(ask)); // one more try, because this call cannot be repeated
  } catch (error) {
    call = null;
    return afterCallFailed(error, wasLive, lost);
  }
  call = null;
  const kept = [...turns];
  const spoken = [...$("turns").children];
  stage = "apply";
  enterRoom();
  turns = kept;
  $("turns").replaceChildren(...spoken);
  lastWords = "";
  follow(data);
  const hints = lesson.helped?.length;
  say(`${lesson.came_across} of ${topic.points.length} ideas are steady after the call${hints ? `, ${hints} of them after a hint` : ""}. Now this one on your own.` +
    (lost ? " Some words could not be checked, so an idea may be missing." : ""));
}

function afterCallFailed(error, wasLive, lost) {
  callState("over");
  $("call-state").textContent = "I could not get the next step";
  $("call-line").textContent = `${error.message} What you said on the call is safe.`;
  $("call-over").replaceChildren();
  add($("call-over"), "button", "primary", "Try again").onclick = () => toRealCase(wasLive, lost);
}

function setMute() {
  $("mute").setAttribute("aria-pressed", String(muted));
  $("mute").setAttribute("aria-label", muted ? "Unmute my mic" : "Mute my mic");
  setIcon($("mute").firstElementChild, muted ? "mic-off" : "mic");
}
$("mute").onclick = () => {
  muted = !muted;
  call?.mute(muted);
  setMute();
  const state = $("handset").dataset.state;
  if (["listening", "muted", "speaking"].includes(state)) callState(state === "muted" ? "listening" : state);
};
$("captions").onclick = () => {
  captionsOn = !captionsOn;
  $("captions").setAttribute("aria-pressed", String(captionsOn));
  toast(captionsOn ? "Captions on" : "Captions off");
  for (const id of ["call-line", "you-said"]) $(id).textContent = captionsOn ? $(id).dataset.text || "" : "";
};
$("hang-up").onclick = () => call?.hangUp();
$("cut-in").onclick = () => ($("handset").dataset.state === "speaking" || call?.live ? call?.cutIn() : call?.finishTurn());
$("call-go").onclick = () => dial(liveReady);
$("call-turns").onclick = () => dial(false);
$("accept").onclick = () => dial(liveReady);
$("decline").onclick = () => {
  stopRing();
  show("setup");
};

// ---- Practice ----

function choices(place, name, items, picked, choose) {
  $(place).replaceChildren();
  for (const [value, label] of items) {
    const box = add($(place), "label", "", "");
    const radio = add(box, "input", "", "");
    radio.type = "radio";
    radio.name = name;
    radio.value = value;
    radio.checked = value === picked;
    radio.onchange = () => choose(value);
    add(box, "span", "", label);
  }
}

function pickMode(id) {
  mode = id;
  document.body.dataset.mode = id;
}

for (const [id, { name, icon, tag, text, go }] of Object.entries(MODES)) {
  const card = add($("modes"), "button", `mode ${id}`, "");
  card.type = "submit";
  card.value = id;
  card.disabled = true; // until the topics are here
  const top = add(card, "span", "top", name);
  setIcon(add(top, "i", "", ""), icon);
  add(card, "span", "mono", tag);
  add(card, "span", "what", text);
  setIcon(add(add(card, "span", "go", go), "i", "", ""), "arrow-right");
}

// The language can be picked on two screens. They always show the same choice.
function pickLanguage(pref) {
  languagePref = pref || "";
  if (languagePref === "gu-mix") {
    language = "gu";
    gujaratiStyle = "mixed";
  } else if (languagePref === "gu") {
    language = "gu";
    gujaratiStyle = "natural";
  } else {
    language = languagePref;
    gujaratiStyle = "natural";
  }
  $("language-top").value = languagePref;
  if ($("lang-speech-select")) $("lang-speech-select").value = languagePref;
  for (const radio of document.querySelectorAll("[name=languages]")) radio.checked = radio.value === languagePref;
}

function listTopics() {
  const known = topics.map((item) => [item.id, item.title]);
  choices("topics", "topics", known, topic?.id, (id) => {
    topic = topics.find((item) => item.id === id);
    $("own").value = "";
    $("own-error").textContent = "";
  });
}

$("own").oninput = () => {
  const typing = Boolean($("own").value.trim());
  for (const radio of document.querySelectorAll("[name=topics]")) radio.checked = !typing && radio.value === topic?.id;
  $("own-error").textContent = "";
};

$("setup-form").onsubmit = async (event) => {
  event.preventDefault();
  const chosenMode = event.submitter?.value || "warmup";
  const own = $("own").value.trim();
  const runSubmit = async () => {
    pickMode(chosenMode);
    if (own) {
      $("setup-form").hidden = true;
      $("building").hidden = false;
      $("building-note").textContent = `Writing a lesson about ${own} and checking the facts. This takes a little while.`;
      const slow = setTimeout(() => ($("building-note").textContent = "Still checking the facts. I would rather be slow than wrong."), 15000);
      try {
        const made = await send("/api/lesson", { topic: own });
        topics = [...topics.filter((item) => item.id !== made.id), made];
        topic = made;
        $("own").value = "";
        listTopics();
      } catch (error) {
        if (error?.authRequired) return;
        $("own-error").textContent = error.message;
        return;
      } finally {
        clearTimeout(slow);
        $("setup-form").hidden = false;
        $("building").hidden = true;
        if ($("own-error").textContent) $("own").focus();
      }
    }
    begin();
  };
  if (own && (window.WobbleDemo?.isActive() || isAccessLocked())) {
    return requireUnlocked(runSubmit, { demoTrack: "practice" });
  }
  if (!requireUnlocked(runSubmit, { demoTrack: "practice" })) return;
  await runSubmit();
};

// ---- Welcome and the rest ----

const openPractice = () => show("setup");
const openLearn = () => show("learn");
const openQuickPrep = () => {
  if (!requireUnlocked(() => {
    showRaw("setup");
    window.WobbleJourneys?.selectPracticeTab("tab-quickprep");
  }, { demoTrack: "practice" })) return;
  showRaw("setup");
  window.WobbleJourneys?.selectPracticeTab("tab-quickprep");
};

$("start").onclick = $("nav-practice").onclick = openPractice;
$("start-learn").onclick = $("nav-learn").onclick = openLearn;
$("nav-wobbles").onclick = () => {
  window.WobbleNotebook?.render();
  showRaw("wobbles");
};
$("home-quickprep-btn").onclick = openQuickPrep;
$("enter-wobble-home").onclick = () => showRaw("hub");
for (const button of document.querySelectorAll(".go-practice")) button.onclick = openPractice;
for (const button of document.querySelectorAll(".go-learn")) button.onclick = openLearn;
$("hub-practice-btn")?.addEventListener("click", openPractice);
$("hub-learn-btn")?.addEventListener("click", openLearn);
$("hub-quickprep-btn")?.addEventListener("click", openQuickPrep);
$("home-lang-btn").addEventListener("click", () => {
  if ($("lang-drawer")) {
    scrollTo(0, 0);
    $("lang-drawer").hidden = false;
    $("lang-settings-btn")?.setAttribute("aria-expanded", "true");
    $("lang-ui-select")?.focus();
  }
});
$("hub-home-btn")?.addEventListener("click", () => show("home"));

// Hero guided preview (zero paid API calls)
(() => {
  const { answer, feedback, followUp } = WobbleDemo.preview;
  const steps = [
    { pose: "confused", badge: "Shaky", cls: "hp-state shaky", label: "Sample answer", text: answer, note: "Mixes the two ideas together.", btn: "See Wobble's reply" },
    { pose: "thinking", badge: "Thinking", cls: "hp-state thinking", label: "Wobble replies", text: feedback, note: "", btn: "See the second try" },
    { pose: "steady", badge: "Steady", cls: "hp-state steady", label: "Second try", text: followUp, note: "It works because login proves identity, and the role decides access.", btn: "Replay" },
  ];
  let idx = 0;
  function renderStep() {
    const s = steps[idx];
    if (!$("hp-wobble")) return;
    pose($("hp-wobble"), s.pose);
    $("hp-badge").textContent = s.badge;
    $("hp-badge").className = s.cls;
    $("hp-label").textContent = s.label;
    $("hp-text").textContent = `“${s.text}”`;
    $("hp-step-note").textContent = s.note;
    $("hp-next-btn").textContent = s.btn;
    $("hp-count").textContent = `${idx + 1}/${steps.length}`;
  }
  $("hp-next-btn")?.addEventListener("click", () => {
    idx = (idx + 1) % steps.length;
    renderStep();
  });
  renderStep();
})();
$("call-top").onclick = $("to-call").onclick = () => openPhone();
$("ring-me").onclick = () => openPhone(true);

// Opens the recap of the last session, or of the one that is still open.
$("nav-recap").onclick = () => {
  const open = !cases && lesson?.lesson && stage !== "teach" && recapOf?.lesson !== lesson.lesson;
  if (open || (cases && cases.some((item) => item.data) && recapOf?.done?.length !== cases.filter((item) => item.data).length)) return finish();
  if (!recapOf) emptyRecap();
  show("briefing");
};

function stopEverything() {
  player.pause();
  clearInterval(caseTimer);
  if (talk) talk.cancel();
  stopRing();
  deadline = 0;
  window.onStopEverything?.();
}
$("logo").onclick = () => {
  stopEverything();
  show("home");
};
$("back").onclick = () => {
  if (call) return toast("End the call first, then you can go back.");
  stopEverything();
  show("setup");
  if (lesson?.lesson && stage !== "teach") toast("Your answers are kept. Open Learning recap to see them.");
};
$("help").onclick = () => $("guide").showModal();
$("tour-replay-btn")?.addEventListener("click", () => {
  $("guide").close();
  if (document.body.dataset.screen === "home") show("hub");
  setTimeout(() => window.WobbleTour?.start(true), 120);
});

for (const img of document.querySelectorAll("img[data-pose]")) pose(img, img.dataset.pose);
for (const place of document.querySelectorAll(".bars")) putBars(place);
putIcons();
drawKey($("guide-key"));
pose($("room-wobble"), "idle");
pose($("call-wobble"), "idle");
choices("lengths", "lengths", LENGTHS, minutes, (value) => (minutes = value));
function renderLanguageSelectors() {
  choices("languages", "languages", LANGUAGES, languagePref, pickLanguage);
  const sel = $("language-top");
  sel.replaceChildren();
  for (const [code, name] of LANGUAGES) add(sel, "option", "", name).value = code;
  sel.value = languagePref;

  const uiSel = $("lang-ui-select");
  if (uiSel && window.WobbleI18n) {
    uiSel.replaceChildren();
    for (const [code, name] of WobbleI18n.LANGUAGES) add(uiSel, "option", "", name).value = code;
    uiSel.value = WobbleI18n.getUiLang();
  }
  const speechSel = $("lang-speech-select");
  if (speechSel) {
    speechSel.replaceChildren();
    for (const [code, name] of LANGUAGES) add(speechSel, "option", "", name).value = code;
    speechSel.value = languagePref;
  }
  const dispSel = $("lang-display-select");
  if (dispSel) {
    dispSel.replaceChildren();
    add(dispSel, "option", "", window.WobbleI18n ? WobbleI18n.t("lang.same_as_speech") : "Same as speech").value = "";
    for (const [code, name] of LANGUAGES) {
      if (code) add(dispSel, "option", "", name).value = code;
    }
    dispSel.value = displayLanguage;
  }
  const scriptSel = $("lang-script-select");
  if (scriptSel) scriptSel.value = captionScript;
  const coachChk = $("lang-practice-coaching");
  if (coachChk) coachChk.checked = practiceCoaching;
}

renderLanguageSelectors();
window.WobbleI18n?.apply(document);
$("language-top").onchange = () => pickLanguage($("language-top").value);
if ($("lang-settings-btn") && $("lang-drawer")) {
  $("lang-settings-btn").onclick = () => {
    if ($("lang-drawer").hidden) scrollTo(0, 0); // the header follows you down the page, the settings do not
    $("lang-drawer").hidden = !$("lang-drawer").hidden;
    $("lang-settings-btn").setAttribute("aria-expanded", String(!$("lang-drawer").hidden));
  };
  $("lang-drawer-close")?.addEventListener("click", () => {
    $("lang-drawer").hidden = true;
    $("lang-settings-btn").setAttribute("aria-expanded", "false");
  });
}
$("lang-ui-select")?.addEventListener("change", () => {
  window.WobbleI18n?.setUiLang($("lang-ui-select").value);
  renderLanguageSelectors();
});
$("lang-speech-select")?.addEventListener("change", () => {
  pickLanguage($("lang-speech-select").value);
});
$("lang-display-select")?.addEventListener("change", () => {
  WobbleApp.setDisplayLanguage($("lang-display-select").value);
});
$("lang-script-select")?.addEventListener("change", () => {
  WobbleApp.setCaptionScript($("lang-script-select").value);
});
$("lang-practice-coaching")?.addEventListener("change", () => {
  WobbleApp.setPracticeCoaching($("lang-practice-coaching").checked);
});
if ($("caption-script")) {
  $("caption-script").onchange = () => {
    captionScript = $("caption-script").value;
    if ($("lang-script-select")) $("lang-script-select").value = captionScript;
  };
}
pickMode("warmup");

if ($("stt-provider")) {
  $("stt-provider").onchange = () => {
    sttProvider = $("stt-provider").value;
    $("stt-mode-wrap").hidden = sttProvider !== "saaras";
    if ($("stt-used-label")) $("stt-used-label").textContent = "";
  };
}
if ($("stt-mode")) {
  $("stt-mode").onchange = () => {
    sttMode = $("stt-mode").value;
  };
}
if ($("stt-compare-btn")) {
  let compareRec = null;
  $("stt-compare-btn").onclick = async () => {
    if (compareRec) {
      compareRec.finish();
      return;
    }
    if (talk || working) return;
    if (!requireUnlocked(() => $("stt-compare-btn").click(), { demoTrack: "practice" })) return;
    const status = $("stt-compare-status");
    const box = $("stt-compare-results");
    box.hidden = true;
    status.textContent = "";
    try {
      await openMic();
    } catch (err) {
      status.textContent = micProblem(err);
      return;
    }
    const btn = $("stt-compare-btn");
    btn.textContent = "Stop & compare (max 10s)";
    let clipBlob = null;
    const rec = listen({
      handsFree: false,
      transcribe: async (blob) => { clipBlob = blob; return ""; },
      onTick: (sec) => {
        status.textContent = `Recording sample (${sec}s)...`;
        if (sec >= 10 && compareRec) compareRec.finish();
      },
    });
    compareRec = rec;
    try {
      await rec.text;
    } catch {}
    if (mic) mic.close();
    compareRec = null;
    btn.textContent = "Record & compare";
    if (!clipBlob) {
      status.textContent = "Recording was too short. Speak for at least 2 seconds.";
      return;
    }
    status.textContent = "Writing down your clip in both styles...";
    try {
      const cmp = await api("/api/transcribe/compare", {
        method: "POST",
        headers: { "Content-Type": clipBlob.type, ...sttHeaders() },
        body: clipBlob,
      });
      box.replaceChildren();
      for (const [key, title] of [["dictate", "English letters"], ["saaras", "Mixed languages"]]) {
        const entry = cmp[key] || {};
        const card = add(box, "div", "stt-compare-card", "");
        const head = add(card, "div", "spread", "");
        add(head, "strong", "", title);
        add(head, "span", "mono", entry.latency_ms ? `${entry.latency_ms}ms` : "");
        if (entry.ok) {
          add(card, "p", "", entry.text);
          if (entry.language) add(card, "span", "small", `Detected: ${entry.language}`);
          const useBtn = add(card, "button", "pill", "Use this transcript");
          useBtn.type = "button";
          useBtn.onclick = () => {
            $("words").value = entry.text;
            voiceState("edit");
            $("stt-used-label").textContent = `Selected ${title} (editable)`;
          };
        } else {
          add(card, "p", "error", entry.error || "Unavailable");
        }
      }
      box.hidden = false;
      status.textContent = "Compared both engines on that clip. Edit or pick either transcript.";
    } catch (err) {
      status.textContent = err.message;
    }
  };
}

let lastAccessInfo = { access_required: false, unlocked: true, session: null };
let accessChecked = false;
let accessVerifiedAt = 0;
let pendingAccessAction = null;
let unlockSafeScreen = "home";
let unlockDemoTrack = "practice";
const ACCESS_VERIFY_TTL_MS = 4000;

const withAccounts = () => lastAccessInfo.mode === "accounts";
const isUnlocked = () => Boolean(lastAccessInfo.unlocked);
const liveNote = () => (withAccounts()
  ? "Live practice and lessons need you to sign in. The guided preview is open to everyone and uses scripted sample responses."
  : "Live practice and lessons need an access code. The guided preview is free and uses scripted sample responses.");
const isAccessLocked = () => Boolean(window.WobbleDemo?.isAccessRequired() && !window.WobbleDemo?.isUnlocked());
const currentSafeScreen = () => {
  const s = document.body.dataset.screen;
  if (SAFE_SCREENS.has(s)) return s;
  return unlockSafeScreen || "home";
};
const inferDemoTrack = (hint = "") => {
  if (hint === "learn" || hint === "practice") return hint;
  return document.body.dataset.screen === "learn" ? "learn" : "practice";
};

function stopAllActiveUi() {
  stopEverything();
  working = false;
  if ($("building")) $("building").hidden = true;
  if ($("setup-form")) $("setup-form").hidden = false;
  if ($("reload")) $("reload").hidden = true;
  if ($("unlock-submit")) $("unlock-submit").disabled = false;
}

async function verifyAccessSession(force = false) {
  if (!force && accessChecked && Date.now() - accessVerifiedAt < ACCESS_VERIFY_TTL_MS) {
    return !isAccessLocked();
  }
  try {
    const resp = await fetch("/api/access/status", { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(8000) });
    if (!resp.ok) return !isAccessLocked();
    const info = await resp.json();
    accessChecked = true;
    accessVerifiedAt = Date.now();
    if (window.WobbleDemo) {
      const lockedNow = Boolean(info.access_required && !info.unlocked);
      const keepDemo = WobbleDemo.isActive() && !info.access_required;
      WobbleDemo.setAccessState(info, lockedNow ? true : (keepDemo ? true : undefined));
      syncAccessUi(info);
    }
    return !(info.access_required && !info.unlocked);
  } catch {
    return !isAccessLocked();
  }
}

function showUnlockStep(showInput) {
  if ($("unlock-code-wrap")) $("unlock-code-wrap").hidden = !showInput;
  if ($("unlock-gate-actions")) $("unlock-gate-actions").hidden = showInput;
  if ($("unlock-form-actions")) $("unlock-form-actions").hidden = !showInput;
  if (showInput) {
    $("unlock-code").value = "";
    $("unlock-error").textContent = "";
    $("unlock-code").focus();
  } else {
    $("unlock-enter-btn")?.focus();
  }
}

function openUnlockModal(message = "", opts = {}) {
  const { showInput = false, safeScreen = currentSafeScreen(), demoTrack = inferDemoTrack(), keepPending = false } = opts;
  unlockSafeScreen = SAFE_SCREENS.has(safeScreen) ? safeScreen : "home";
  unlockDemoTrack = inferDemoTrack(demoTrack);
  if (!keepPending) {
    pendingAccessAction = opts.onUnlock
      ? { fn: opts.onUnlock, safeScreen: unlockSafeScreen, demoTrack: unlockDemoTrack }
      : null;
  }
  $("unlock-error").textContent = "";
  $("unlock-title").textContent = "🔒 Wobble needs a key!";
  $("unlock-note").textContent = message || liveNote();
  $("unlock-code").value = "";
  $("signin-form").hidden = !withAccounts();
  $("unlock-form").hidden = withAccounts();
  $("signin-note").textContent = message || liveNote();
  signInMessage(lastAccessInfo.store_down ? SIGNIN_RESULTS.down : "");
  if (!$("unlock-dialog").open) $("unlock-dialog").showModal();
  if (withAccounts()) $("signin-title").focus();
  else showUnlockStep(showInput);
}

// ---- Signing in with an account ----

const SIGNIN_RESULTS = {
  cancelled: "Sign-in didn't finish. Please try again.",
  expired: "That link has expired or was already used. Ask for a new one.",
  browser: "Open the link in the same browser where you asked for it, or ask for a new one here.",
  busy: "Too many tries. Please wait ten minutes and try again.",
  down: "Sign-in is not available right now. Please try again in a few minutes. The guided preview still works.",
};

function signInMessage(error = "", status = "") {
  $("signin-error").textContent = error;
  $("signin-status").textContent = status;
}

// Leaving for Google or the inbox loses this page, so remember where the learner was going.
function rememberGoal() {
  try { pendingAccessAction ? sessionStorage.setItem("wobble_goal", unlockDemoTrack) : sessionStorage.removeItem("wobble_goal"); } catch {}
}

$("signin-google").onclick = () => {
  rememberGoal();
  $("signin-google").disabled = true;
  signInMessage("", "Taking you to Google...");
  location.assign("/api/auth/google");
};
addEventListener("pageshow", () => ($("signin-google").disabled = false));

$("signin-form").onsubmit = async (event) => {
  event.preventDefault();
  const email = $("signin-email").value.trim();
  if (!email || !$("signin-email").checkValidity()) {
    signInMessage("Enter a full email address, like you@example.com.");
    return $("signin-email").focus();
  }
  rememberGoal();
  $("signin-send").disabled = true;
  signInMessage("", "Sending your link...");
  try {
    await api("/api/auth/email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
    signInMessage("", `Check ${email} for a sign-in link, and open it in this browser. It can take a minute, so look in spam too.`);
  } catch (err) {
    signInMessage(err.message);
  } finally {
    $("signin-send").disabled = false;
  }
};

async function submitJudgeLogin() {
  const email = ($("judge-email")?.value || "").trim();
  const password = $("judge-password")?.value || "";
  const errEl = $("judge-error");
  if (errEl) errEl.textContent = "";
  if (!email || !password) {
    if (errEl) errEl.textContent = "Enter both email and password.";
    return;
  }
  $("judge-submit").disabled = true;
  try {
    await api("/api/auth/judge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if ($("judge-password")) $("judge-password").value = "";
    const info = await api("/api/access/status");
    lastAccessInfo = info;
    if (window.WobbleDemo) WobbleDemo.setAccessState(info, false);
    if ($("unlock-dialog").open) $("unlock-dialog").close();
    syncAccessUi(info);
    if (window.WobbleAccount?.sync) {
      const reloading = await WobbleAccount.sync(info);
      if (reloading) return;
    }
    toast(`Signed in as ${info.user?.email || "judge account"}`);
    if (document.body.dataset.screen === "home") show("hub");
  } catch (err) {
    if (errEl) errEl.textContent = err.message || "Invalid email or password.";
  } finally {
    $("judge-submit").disabled = false;
  }
}
$("judge-submit")?.addEventListener("click", submitJudgeLogin);
$("judge-password")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    submitJudgeLogin();
  }
});

// Back from Google or from the emailed link.
function finishSignIn(info) {
  const result = new URLSearchParams(location.search).get("signin");
  if (!result || info.mode !== "accounts") return;
  history.replaceState(null, "", location.pathname);
  if (result === "ok" && info.unlocked) {
    let goal = "";
    try { goal = sessionStorage.getItem("wobble_goal") || ""; sessionStorage.removeItem("wobble_goal"); } catch {}
    toast(`Signed in as ${info.user.email}`);
    return showRaw(goal === "learn" ? "learn" : goal ? "setup" : "hub");
  }
  openUnlockModal();
  signInMessage(SIGNIN_RESULTS[result === "ok" ? "cancelled" : result] || SIGNIN_RESULTS.cancelled);
}

function handleAuthExpired(message = "", opts = {}) {
  const prevScreen = document.body.dataset.screen;
  const safe = opts.safeScreen || (SAFE_SCREENS.has(prevScreen) ? prevScreen : "hub");
  const track = inferDemoTrack(opts.demoTrack || (prevScreen === "learn" ? "learn" : "practice"));
  accessChecked = true;
  accessVerifiedAt = 0;
  stopAllActiveUi();
  if (window.WobbleDemo) {
    const lockedInfo = { mode: lastAccessInfo.mode, access_required: true, unlocked: false };
    WobbleDemo.setAccessState(lockedInfo, true);
    syncAccessUi(lockedInfo);
  }
  openUnlockModal(message || liveNote(), {
    showInput: false,
    safeScreen: safe,
    demoTrack: track,
    keepPending: Boolean(pendingAccessAction),
  });
}

function dismissUnlockModal({ toDemo = false } = {}) {
  const safe = unlockSafeScreen || "home";
  const track = unlockDemoTrack || "practice";
  pendingAccessAction = null;
  if ($("unlock-dialog").open) $("unlock-dialog").close();
  stopAllActiveUi();
  if (toDemo) {
    window.WobbleDemo?.setDemo(true);
    syncAccessUi();
    if (document.body.dataset.screen !== "walkthrough") {
      window.WobbleWalkthrough?.start(track);
    }
    return;
  }
  const cur = document.body.dataset.screen;
  if (LIVE_SCREENS.has(cur) || (cur === "briefing" && !recapOf)) {
    showRaw(safe);
  }
}

function requireUnlocked(action, opts = {}) {
  const safe = opts.safeScreen || currentSafeScreen();
  const track = inferDemoTrack(opts.demoTrack);
  if (isAccessLocked()) {
    pendingAccessAction = action ? { fn: action, safeScreen: safe, demoTrack: track } : null;
    openUnlockModal(opts.message || "", { showInput: false, safeScreen: safe, demoTrack: track, keepPending: true });
    return false;
  }
  if (!accessChecked || (window.WobbleDemo?.isAccessRequired() && Date.now() - accessVerifiedAt >= ACCESS_VERIFY_TTL_MS)) {
    verifyAccessSession(true).then((ok) => {
      if (ok) {
        action?.();
      } else {
        pendingAccessAction = action ? { fn: action, safeScreen: safe, demoTrack: track } : null;
        openUnlockModal(opts.message || "", { showInput: false, safeScreen: safe, demoTrack: track, keepPending: true });
      }
    });
    return false;
  }
  return true;
}

function syncAccessUi(info = lastAccessInfo) {
  lastAccessInfo = info;
  const demoOn = Boolean(window.WobbleDemo?.isActive());
  const unlocked = Boolean(info.unlocked) && !demoOn;
  const required = Boolean(info.access_required);

  document.body.dataset.auth = withAccounts() ? "account" : "code";
  $("lock-session-btn").title = info.user ? `Signed in as ${info.user.email}` : "";
  document.body.dataset.access = required && !info.unlocked ? "locked" : "open";
  $("unlock-top").hidden = !required || Boolean(info.unlocked);
  $("lock-session-btn").hidden = !required || !info.unlocked;
  if ($("judge-login-wrap")) $("judge-login-wrap").hidden = !info.judge_login_enabled;
  $("call-top").hidden = demoOn || !liveReady;
  if ($("pdf-demo-btn")) $("pdf-demo-btn").hidden = !demoOn;
  if ($("stt-compare-box")) $("stt-compare-box").hidden = demoOn;
  if ($("stt-provider")) $("stt-provider").disabled = demoOn;

  $("hero-ctas-locked").hidden = unlocked;
  $("hero-ctas-unlocked").hidden = !unlocked;
  if (unlocked) {
    const rem = info.session?.remaining;
    const lim = info.session?.limit;
    $("gate-quota").textContent = required && lim ? withAccounts() ? `${rem} of ${lim} live calls left today` : `Unlocked · ${rem}/${lim} calls left` : "Live features are on";
  }
}

$("unlock-top").onclick = $("get-code-home").onclick = () => openUnlockModal("", { showInput: true });
$("unlock-enter-btn")?.addEventListener("click", () => showUnlockStep(true));
$("signin-preview").onclick = () => dismissUnlockModal({ toDemo: true });
$("unlock-close").onclick = $("unlock-not-now").onclick = $("signin-close").onclick = () => dismissUnlockModal({ toDemo: false });
$("unlock-demo-instead").onclick = () => dismissUnlockModal({ toDemo: true });
$("unlock-demo-from-form")?.addEventListener("click", () => dismissUnlockModal({ toDemo: true }));
$("unlock-dialog").addEventListener("cancel", (event) => {
  event.preventDefault();
  dismissUnlockModal({ toDemo: false });
});

$("try-demo-home").onclick = () => {
  window.WobbleWalkthrough?.start("practice"); // scripted, so it never needs demo mode or a code
};

$("lock-session-btn").onclick = async () => {
  try {
    if (withAccounts()) {
      if (await WobbleAccount.signOut()) location.assign("/");
      return;
    }
    stopAllActiveUi();
    pendingAccessAction = null;
    const info = await api("/api/access/lock", { method: "POST" });
    accessChecked = true;
    accessVerifiedAt = Date.now();
    WobbleDemo.setAccessState(info, true);
    syncAccessUi(info);
    load();
    if (LIVE_SCREENS.has(document.body.dataset.screen)) showRaw("hub");
    toast("Session locked and temporary data cleared.");
  } catch (err) {
    if (!err?.authRequired) toast(err.message);
  }
};

$("unlock-form").onsubmit = async (event) => {
  event.preventDefault();
  if ($("unlock-code-wrap")?.hidden) {
    showUnlockStep(true);
    return;
  }
  const code = $("unlock-code").value.trim();
  if (!code) {
    $("unlock-error").textContent = "Enter your access code first.";
    $("unlock-code").focus();
    return;
  }
  $("unlock-submit").disabled = true;
  $("unlock-error").textContent = "";
  try {
    const info = await api("/api/access/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const resume = pendingAccessAction;
    pendingAccessAction = null;
    accessChecked = true;
    accessVerifiedAt = Date.now();
    WobbleDemo.setAccessState(info, false);
    $("unlock-dialog").close();
    await load();
    toast("Full Wobble unlocked for this session!");
    if (resume?.fn) resume.fn();
  } catch (err) {
    $("unlock-error").textContent = err.message;
    $("unlock-code").select();
  } finally {
    $("unlock-submit").disabled = false;
  }
};

function load() {
  $("reload").hidden = true;
  $("own-error").textContent = "";
  return api("/api/content")
    .then((data) => {
      topics = data.topics;
      topic = topics[0];
      liveReady = (data.live || []).includes("wobble");
      window.WobbleDemo?.setClips(data.demo_audio);
      if (Array.isArray(data.languages) && data.languages.length) {
        const list = [["", "Any mix"]];
        for (const l of data.languages) {
          if (l.id === "gu") {
            list.push(["gu", "Gujarati · ગુજરાતી (Natural)"]);
            list.push(["gu-mix", "Gujarati + English (Mixed)"]);
          } else {
            list.push([l.id, l.native && l.native !== l.name ? `${l.name} · ${l.native}` : l.name]);
          }
        }
        LANGUAGES = list;
        LIVE_LANGUAGES = data.languages.filter((l) => l.live_supported).map((l) => [l.id, l.name]);
        LANGUAGE_CODES = Object.fromEntries(data.languages.map((l) => [l.id, l.code]));
        renderLanguageSelectors();
      }
      if (data.access && window.WobbleDemo) {
        accessChecked = true;
        accessVerifiedAt = Date.now();
        const keepDemo = WobbleDemo.isActive() && !data.access.access_required;
        WobbleDemo.setAccessState(data.access, keepDemo ? true : undefined);
        syncAccessUi(data.access);
        // Bringing in saved work may reload the page, and then the next load finishes the sign-in.
        WobbleAccount.sync(data.access).then((reloading) => reloading || finishSignIn(data.access));
      }
      listTopics();
      for (const card of document.querySelectorAll(".mode")) card.disabled = false;
      window.onContentLoaded?.(data);
    })
    .catch((error) => {
      if (error?.authRequired) return;
      $("own-error").textContent = error.message;
      $("reload").hidden = false;
    });
}
$("reload").onclick = load;
load();

window.WobbleApp = {
  show,
  showRaw,
  sessionBar,
  toast,
  langOf,
  stopVoice: () => player.pause(),
  openUnlockModal,
  requireUnlocked,
  verifyAccessSession,
  handleAuthExpired,
  isAccessLocked,
  syncAccessUi,
  getTopics: () => topics,
  getLanguage: () => language,
  getLanguagePref: () => languagePref,
  getGujaratiStyle: () => gujaratiStyle,
  getDisplayLanguage: () => displayLanguage,
  setDisplayLanguage: (code) => {
    displayLanguage = code === "same" ? "" : (code || "");
    try { localStorage.setItem("wobble_display_lang_v1", displayLanguage); } catch {}
    window.WobbleAccount?.changed("wobble_display_lang_v1");
    if ($("lang-display-select")) $("lang-display-select").value = displayLanguage;
    if ($("learn-pref-display-lang")) $("learn-pref-display-lang").value = displayLanguage;
  },
  getPracticeCoaching: () => practiceCoaching,
  setPracticeCoaching: (val) => {
    practiceCoaching = Boolean(val);
    try { localStorage.setItem("wobble_practice_coaching_v1", practiceCoaching ? "1" : "0"); } catch {}
    window.WobbleAccount?.changed("wobble_practice_coaching_v1");
    if ($("lang-practice-coaching")) $("lang-practice-coaching").checked = practiceCoaching;
  },
  getCaptionScript: () => captionScript,
  setCaptionScript: (s) => {
    captionScript = s === "native" ? "native" : "roman";
    if ($("caption-script")) $("caption-script").value = captionScript;
    if ($("lang-script-select")) $("lang-script-select").value = captionScript;
  },
  setLanguage: (code) => {
    pickLanguage(code || "");
  },
  getLanguages: () => LANGUAGES,
  syncNotebookNav,
  startTechnicalTopic(newTopic, chosenMode = "warmup") {
    if (!requireUnlocked(() => window.WobbleApp.startTechnicalTopic(newTopic, chosenMode), { demoTrack: "practice" })) return;
    topics = [...topics.filter((item) => item.id !== newTopic.id), newTopic];
    topic = newTopic;
    listTopics();
    pickMode(chosenMode);
    begin();
  },
};
