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
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw Object.assign(new Error("I can't reach the server. Your words are still here, so try again in a moment."), { offline: true });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || "Something went wrong. Please try again."), { status: response.status });
  return data;
}

const send = (path, body) =>
  api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const transcribe = async (clip) =>
  (await api("/api/transcribe", { method: "POST", headers: { "Content-Type": clip.type }, body: clip })).text;

// ---- What you can choose ----

const MODES = {
  warmup: { name: "Warm Up", icon: "flame", text: "Explain a concept in your own words. Wobble asks about the shaky parts.", steps: ["Explain", "Questions", "Real case"] },
  interview: { name: "Interview Room", icon: "messages-square", text: "One question, one follow-up, one real case. No verdicts until the end.", steps: ["Question", "Follow-up", "Real case"] },
  pressure: { name: "Pressure Round", icon: "zap", text: "Straight into real cases. Skip one, or try it again.", steps: [] },
};
const LENGTHS = [[15, "15 minutes, last-minute sprint"], [5, "5 minutes"], [30, "30 minutes"], [0, "No clock"]];
const LANGUAGES = [["", "What I speak"], ["en", "English"], ["hi", "Hindi"], ["gu", "Gujarati"]];
const SLOW = 8000;
const TIME_TO_OBJECT = 2500;
const CASE_SECONDS = 120;

let topics = [];
let topic = null;
let mode = "warmup";
let minutes = 15;
let language = "";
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

const roomMind = mindOn($("room-mind"));
const callMind = mindOn($("call-mind"));
const heroMind = mindOn($("hero-mind"));
const briefingMind = mindOn($("briefing-mind"));

// ---- Screens ----

const inSession = () => ["room", "phone"].includes(document.body.dataset.screen);

function show(screen, focus = true) {
  document.body.dataset.screen = screen;
  paintPage();
  for (const name of ["home", "setup", "room", "phone", "briefing"]) $(name).hidden = name !== screen;
  $("session").hidden = !inSession();
  $("end").hidden = screen !== "room";
  $("help").hidden = $("call-top").hidden = inSession();
  document.title = { home: "Wobble", setup: "Set up. Wobble", room: `${MODES[mode].name}. Wobble`, phone: "Call. Wobble", briefing: "Your briefing. Wobble" }[screen];
  if (!focus) return;
  scrollTo(0, 0);
  $(screen).querySelector("h1")?.focus({ preventScroll: true });
}

// The colour of the page says where you are: one for each mode, and night for a call.
function paintPage() {
  document.body.dataset.mode = mode;
  document.querySelector("meta[name=theme-color]").content = getComputedStyle(document.body).getPropertyValue("--page-top").trim();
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
  (document.body.dataset.screen === "phone" ? callMind : roomMind).feel(name);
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

// ---- The brain as a map ----

function sideOf(point) {
  const twins = topic.points.filter((other) => other.short === point.short).length > 1;
  return topic.sides && twins && point.side !== "both" ? topic.sides[point.side === "a" ? 0 : 1] : "";
}

function ideasFrom(results, note) {
  return topic.points.map((point) => {
    const result = results && results.find((item) => item.id === point.id);
    const state = result ? result.verdict : "missing";
    return { id: point.id, name: point.short || point.label, side: sideOf(point), state,
      onPick: note && (() => note(point, result)) };
  });
}

function explainFold(place) {
  return (point, result) => {
    place.replaceChildren();
    const state = result ? result.verdict : "missing";
    if (state === "missing") place.textContent = point.label;
    else if (state === "unclear") place.textContent = "I found no exact words to back this one up, so I did not judge it.";
    else {
      place.append(`${STATES[state].name}. You said: `);
      add(place, "q", "", result.evidence || "");
    }
  };
}

// In the Pressure Round every fold is one case. In the Interview Room the folds stay closed.
function paint(name = calmMood()) {
  const sealed = mode === "interview";
  const ideas = cases
    ? cases.map((item, i) => {
        const results = item.data?.results;
        const state = !results ? "missing" : results.every((r) => r.verdict === "correct") ? "correct"
          : results.some((r) => r.verdict === "misconception") ? "misconception" : results.some((r) => r.verdict === "unclear") ? "unclear" : "missing";
        return { id: item.topic.id, name: item.topic.title, side: item.skipped ? "Skipped" : "", state };
      })
    : sealed ? topic.points.map((point) => ({ id: point.id, name: "", side: "", state: "sealed" }))
      : ideasFrom(lesson?.results, explainFold($("fold-note")));
  roomMind.show({ ideas, mood: name });
  resting = name;
  $("room-key").hidden = sealed;
  if (sealed) $("fold-note").textContent = "Wobble keeps a straight face here. You see what clicked in your briefing.";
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
    notice("Time's up. Finish this thought if you like, then open your briefing.", [["See my briefing", finish]]);
  else toast("Time's up. Finish this thought.");
}
setInterval(tick, 1000);

let caseTimer;
function startCountdown() {
  clearInterval(caseTimer);
  const on = $("countdown").checked && mode === "pressure" && stage === "apply";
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

function editor(open, text) {
  $("editor").hidden = !open;
  $("type").setAttribute("aria-expanded", String(open));
  if (text !== undefined) $("words").value = text;
  if (open) $("words").focus();
}

function problem(error, words) {
  mood("tired");
  if (words) $("words").value = words;
  const again = ["Try again", () => submit(words)];
  const fix = ["Fix my words", () => editor(true)];
  if (error.status === 404 && stage !== "teach")
    return notice("I lost track of this session, probably because the server restarted. Your words are still here.",
      [["Start this topic again", () => begin(words)]]);
  if (error.status === 400 || error.status === 422) {
    notice(error.message);
    return editor(true);
  }
  if (/credits have run out|enough for one day/.test(error.message))
    return notice(error.message, lesson?.lesson && stage !== "teach" ? [["See my briefing", finish]] : []);
  notice(error.message, words ? [again, fix] : [["Type instead", () => editor(true)]]);
}

// ---- Wobble's voice ----

const player = new Audio();
let quiet = false; // the voice failed once, so say that it is text only

function voice(id) {
  player.pause();
  $("hear").hidden = !id;
  if (!id) return Promise.resolve();
  player.src = `/api/voice/${id}`;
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
player.addEventListener("playing", () => {
  quiet = false;
  mood("talking");
  $("hear").lastElementChild.textContent = "Stop";
});
for (const end of ["pause", "ended", "error"])
  player.addEventListener(end, () => {
    if (resting === "talking") mood(document.body.dataset.screen === "phone" ? "listening" : calmMood());
    $("hear").lastElementChild.textContent = end === "error" ? "No sound. Try the voice again" : "Hear it again";
    if (end === "error" && !quiet && document.body.dataset.screen === "room") {
      quiet = true;
      say("No sound right now. Everything Wobble says is written here.");
    }
  });
$("hear").onclick = () => (player.paused ? speak() : player.pause());

// ---- The room ----

function buttons() {
  const taken = working || Boolean(talk);
  const open = ["teach", "answer", "apply"].includes(stage);
  $("dock").hidden = !open;
  $("mic").disabled = working || !CAN_LISTEN;
  $("mic").classList.toggle("on", Boolean(talk));
  setIcon($("mic").firstElementChild, talk ? "square" : CAN_LISTEN ? "mic" : "mic-off");
  $("mic-label").textContent = talk ? "Stop and send my answer" : "Answer out loud";
  for (const id of ["hint", "type", "send", "skip", "end", "countdown"]) $(id).disabled = taken;
  $("hint").style.visibility = mode === "interview" || stage === "apply" ? "hidden" : "";
  $("mic-note").hidden = !open || Boolean(talk) || working;
  $("mic-note").textContent = CAN_LISTEN ? "Tap to talk, tap again when you are done" : "This browser can't record here. Type your answer.";
  const skipTo = mode === "pressure" && stage === "apply" ? "Skip this case" : stage === "answer" ? "Skip to the real case" : "";
  $("skip").hidden = !skipTo;
  $("skip").lastElementChild.textContent = skipTo;
  $("countdown-row").hidden = !(mode === "pressure" && stage === "apply");
}

function where() {
  const steps = MODES[mode].steps;
  $("steps").replaceChildren();
  $("steps").hidden = !steps.length;
  const at = { teach: 0, answer: 1, apply: 2, judged: 3 }[stage];
  steps.forEach((name, i) => {
    const step = add($("steps"), "li", i < at ? "done" : "", name);
    if (i === at) step.setAttribute("aria-current", "step");
  });
  if (cases) {
    $("where").textContent = `Case ${current + 1} of ${cases.length}`;
    $("where-more").textContent = topic.title;
    return;
  }
  const counting = mode !== "interview" && stage === "answer";
  $("where").textContent = counting ? `${lesson.came_across} of ${topic.points.length} ideas clicked` : topic.title;
  $("where-more").textContent = counting ? topic.title : "";
}

function speakLine(text, { reaction = "", good, language: code = "en" } = {}) {
  $("reaction").hidden = !reaction;
  $("reaction").textContent = reaction;
  $("reaction").className = `reaction ${good === true ? "good" : good === false ? "shaky" : ""}`;
  $("line").textContent = text;
  $("line").lang = code === "en" ? "en" : `${code}-Latn`; // helps screen readers
  $("line").classList.toggle("long", text.length > 95);
}

function showSituation(here) {
  $("situation").hidden = !here;
  $("in-english").hidden = !here?.english;
  if (!here) return;
  $("situation").textContent = here.text;
  $("situation").lang = here.language === "en" ? "en" : `${here.language}-Latn`;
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
  $("turns").replaceChildren();
  $("log").open = mode === "interview";
  $("session-mode").textContent = MODES[mode].name;
  resetCard();
  editor(Boolean(words) || !CAN_LISTEN, words);
  show("room");
  tick();
}

function resetCard() {
  clearNotice();
  say("");
  $("review").hidden = $("verdicts").hidden = $("after").hidden = true;
  $("fold-note").textContent = "";
  $("hear").hidden = true;
  $("words").value = "";
}

function begin(words = "") {
  lesson = null;
  cases = null;
  startClock();
  if (mode === "pressure") return beginPressure();
  enterRoom(words);
  speakLine(topic.prompt);
  showSituation(null);
  log("Wobble", topic.prompt);
  where();
  paint(mode === "interview" ? "asking" : "excited");
  buttons();
}

// Reads what the server decided, and moves to the next step.
function follow(data) {
  const before = lesson?.results || [];
  const results = data.results;
  lesson = { ...lesson, ...data };
  const line = data.line;
  const nothing = !data.asked && !data.situation;
  if (data.asked) stage = "answer";
  else if (data.situation) stage = "apply";

  const was = (item) => before.find((old) => old.id === item.id)?.verdict;
  const clicked = results.some((item) => item.verdict === "correct" && was(item) !== "correct");
  const wobbled = results.some((item) => item.verdict === "misconception" && was(item) !== "misconception");

  const reaction = line.reaction || "";
  const rest = line.text.slice(reaction.length).trim();
  speakLine(rest || "Here is a real case.", { reaction, good: data.got_it ?? undefined, language: line.language });
  $("fold-note").textContent = "";
  log("Wobble", line.text);
  showSituation(data.situation);
  if (data.situation) log("Wobble", data.situation.text);

  where();
  paint();
  if (mode !== "interview") {
    if (clicked) flash("clicking");
    else if (wobbled || nothing) flash("confused");
  }
  if (nothing) notice("Different topic? Go back and choose another one, or say it again.", [["Choose another topic", () => show("setup")]]);
  editor(!CAN_LISTEN || nothing, nothing ? lastWords : "");
  buttons();
  $("line").focus({ preventScroll: true });
  scrollTo(0, 0); // the brain has just changed
  bringUp(data.situation ? "situation" : "line");
  voice(line.voice).then(() => {
    if (data.situation?.voice && stage === "apply" && !talk && !working && document.body.dataset.screen === "room") voice(data.situation.voice);
  });
}

// Moves as little as possible, so the brain stays in sight while a fold changes.
const bringUp = (id = "line") => $(id).scrollIntoView({ block: "nearest" });

async function busy(message, job) {
  working = true;
  buttons();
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
    buttons();
  }
}

async function submit(words) {
  words = (words ?? $("words").value).trim();
  if (!words || working || talk) return;
  lastWords = words;
  $("review").hidden = true;
  editor(false, words);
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
      if (cases) judged(data);
      else brief(data);
    }
  } catch (error) {
    problem(error, words);
    buttons();
  }
}

$("editor").onsubmit = (event) => {
  event.preventDefault();
  submit();
};
$("words").onkeydown = (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) submit();
};

$("skip").onclick = async () => {
  if (cases) {
    cases[current].skipped = true;
    return nextCase();
  }
  try {
    follow(await busy("Finding you a real case", () => send("/api/skip", { lesson: lesson.lesson })));
  } catch (error) {
    problem(error);
  }
};

$("hint").onclick = async () => {
  if (stage === "teach") {
    const names = topic.points.map((point) => point.label.replace(/[?.]$/, ""));
    say(`Start with what it is, then give one example. Listen out for: ${names[0]}.`);
    return flash("encouraging", 2200);
  }
  try {
    const { line, told } = await busy("Finding a smaller step", () => send("/api/hint", { lesson: lesson.lesson }));
    speakLine(line.text, { reaction: told ? "Here it is. Now say it back in your own words." : "A smaller step", language: line.language });
    log("Wobble", line.text);
    if (told) $("hint").disabled = true;
    mood("encouraging");
    voice(line.voice);
  } catch (error) {
    problem(error);
  }
};

$("type").onclick = () => editor($("editor").hidden);

// Tap, talk, tap. Then you have a moment to fix a misheard word before it counts.
$("mic").onclick = async () => {
  if (talk) return talk.finish();
  if (working) return;
  clearNotice();
  say("");
  player.pause();
  editor(false);
  $("review").hidden = true;
  try {
    await openMic();
  } catch (error) {
    mood("tired");
    notice(micProblem(error), [["Type instead", () => editor(true)]]);
    return;
  }
  const started = performance.now();
  mood("listening");
  talk = listen({ handsFree: false, transcribe, onTick: (seconds) => say(`Listening. ${clock(seconds)}`) });
  buttons();
  const finish = talk.finish;
  const text = talk.text;
  text.catch(() => {});
  await new Promise((done) => {
    talk.finish = () => {
      done();
      return finish();
    };
    text.then(done, done);
  });
  if (mic) mic.close();
  talk = null;
  try {
    const words = await busy("Writing down what you said", async () => {
      if (performance.now() - started < 1000) throw new Error("That was too short. Tap the mic, talk, then tap it again.");
      return (await text).slice(0, 3000);
    });
    if (await noObjection(words)) submit(words);
    else editor(true, words);
  } catch (error) {
    problem(error);
  }
};

function noObjection(words) {
  mood(calmMood());
  $("heard").textContent = words;
  $("review").hidden = false;
  say("Sending your words");
  working = true;
  buttons();
  $("fix").focus({ preventScroll: true });
  return new Promise((done) => {
    const answer = (fine) => {
      clearTimeout(timer);
      $("review").hidden = true;
      say("");
      working = false;
      buttons();
      done(fine);
    };
    const timer = setTimeout(() => answer(true), TIME_TO_OBJECT);
    $("fix").onclick = () => answer(false);
  });
}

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
  resetCard();
  speakLine("Reading you the next case");
  showSituation(null);
  where();
  paint("asking");
  try {
    const data = await busy("Getting the case ready", () => send("/api/situation", { topic: topic.id, creature: "wobble", language }));
    lesson = data;
    speakLine("What would you say in the interview?");
    showSituation(data.situation);
    log("Wobble", data.situation.text);
    mood("asking");
    editor(!CAN_LISTEN);
    startCountdown();
    $("line").focus({ preventScroll: true });
    voice(data.situation.voice);
  } catch (error) {
    speakLine("This case did not load.");
    notice(error.message, [["Try again", openCase]]);
  }
}

function judged(data) {
  const item = cases[current];
  item.data = data;
  stage = "judged";
  startCountdown();
  const good = data.results.every((r) => r.verdict === "correct");
  speakLine(good ? "That holds up." : "Here is what to add.", { reaction: data.line.reaction || data.line.text, good });
  $("verdicts").replaceChildren();
  for (const r of data.results) {
    const row = add($("verdicts"), "li", r.verdict, "");
    const node = add(row, "span", "mark", "");
    node.innerHTML = markIcon(r.verdict);
    add(row, "strong", "", `${r.label}: ${STATES[r.verdict].name.toLowerCase()}`);
    if (r.evidence) add(row, "q", "", r.evidence);
    if (r.verdict !== "correct") add(row, "span", "", data.revision[r.id].fact);
  }
  $("verdicts").hidden = false;
  const last = cases.every((other) => other.data || other.skipped);
  $("after").replaceChildren();
  const on = add($("after"), "button", "primary", last ? "See my briefing" : "Next case");
  on.onclick = nextCase;
  const again = add($("after"), "button", "chip", "Try this one again");
  again.onclick = openCase;
  $("after").hidden = false;
  where();
  paint(good ? "excited" : "encouraging");
  if (good) flash("celebrating", 1800);
  buttons();
  $("line").focus({ preventScroll: true });
  voice(data.line.voice);
}

function nextCase() {
  const next = cases.findIndex((item) => !item.data && !item.skipped);
  if (next < 0) return finish();
  current = next;
  openCase();
}

// ---- Briefing ----

let copyText = "";

async function finish() {
  player.pause();
  clearInterval(caseTimer);
  if (cases) {
    const done = cases.filter((item) => item.data);
    if (!done.length) return leave("No cases answered yet, so there is no briefing.");
    return brief(null, done);
  }
  if (!lesson?.lesson || stage === "teach") return leave("You haven't said anything yet, so there is no briefing.");
  try {
    brief(await busy("Writing your briefing", () => send("/api/finish", { lesson: lesson.lesson })));
  } catch (error) {
    problem(error);
  }
}

function leave(reason) {
  show("setup");
  if (reason) toast(reason);
}

function brief(data, done) {
  const { text, weak, steady } = showBriefing({ topic, mode, data, cases: done });
  copyText = text;
  if (done) {
    briefingMind.show({ mood: steady ? "celebrating" : "encouraging", ideas: done.map((item) => ({ id: item.topic.id, name: item.topic.title, side: "",
      state: item.data.results.every((r) => r.verdict === "correct") ? "correct" : item.data.results.some((r) => r.verdict === "misconception") ? "misconception" : "missing" })) });
  } else {
    briefingMind.show({ ideas: ideasFrom(data.now), mood: steady ? "celebrating" : "encouraging" });
  }
  const all = done ? done.flatMap((item) => item.data.results) : data.now;
  const share = count(all, "correct") / all.length;
  $("briefing-says").textContent = steady ? "Whoa. Look how steady I am!"
    : !share ? "First try done. That is the hard one." : share >= 0.6 ? "So close. Only a few wobbles left." : "Good start. Now say the rest out loud.";
  $("fix-wobbles").lastElementChild.textContent = weak ? "Fix my wobbles" : "Try another real case";
  $("fix-wobbles").onclick = weak ? () => fixWobbles(done) : () => {
    mode = "pressure";
    begin();
  };
  show("briefing");
  if (data?.line) voice(data.line.voice);
}

async function fixWobbles(done) {
  if (done) {
    mode = "pressure";
    startClock();
    return beginPressure(done.filter((item) => item.data.results.some((r) => r.verdict !== "correct")).map((item) => item.topic));
  }
  const old = lesson;
  $("fix-wobbles").disabled = true;
  try {
    const data = await send("/api/retry", { lesson: old.lesson });
    mode = "warmup";
    startClock();
    enterRoom();
    lesson = { results: data.results };
    follow(data);
  } catch (error) {
    if (error.status === 404) {
      mode = "warmup";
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
    toast("Briefing copied");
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
  speaking: "Wobble is talking. Talk to cut in.",
  thinking: "Thinking",
  muted: "You are muted",
  paused: "Still here when you are",
  over: "Call ended",
};
const CALL_MOODS = { paused: "idle", ready: "excited", incoming: "ringing", connecting: "ringing", listening: "listening", speaking: "talking", thinking: "thinking", muted: "idle", over: "tired" };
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
  $("phone-title").textContent = { ready: "Call Wobble", incoming: "Wobble is calling" }[state] || "Wobble";
  $("cut-in").lastElementChild.textContent = done ? "I'm done" : "Let me talk";
  mood(CALL_MOODS[shown]);
}

function caption(id, text) {
  $(id).dataset.text = text;
  $(id).textContent = captionsOn ? text : "";
}

function openPhone(incoming = false) {
  topic = topic || topics[0];
  if (!topic) return toast("The topics are still loading.");
  player.pause();
  mode = "warmup";
  cases = null;
  lesson = null;
  call = null;
  deadline = 0;
  muted = false;
  $("clock").hidden = true;
  $("session-mode").textContent = topic.title;
  $("call-kind").textContent = liveReady ? "Live call" : "Call in turns";
  $("call-turns").hidden = !liveReady;
  $("call-languages").parentElement.hidden = !liveReady;
  $("call-note").textContent = liveReady ? "Talk normally, cut in, or ask for a hint. Up to 3 minutes."
    : "Talk, then pause or tap I'm done. Wobble answers a few seconds later.";
  hideTip();
  callUi.level(0);
  show("phone");
  callMind.show({ ideas: ideasFrom(null), mood: "idle" });
  caption("call-line", `Teach me this: ${topic.title}`);
  caption("you-said", "");
  $("call-left").textContent = "";
  callState(incoming ? "incoming" : "ready");
  if (!incoming) return;
  caption("call-line", `Got a minute for ${topic.title}?`);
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
  level: (loud) => $("meter").style.setProperty("--loud", loud.toFixed(2)),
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
      button("Keep talking", "primary light", true);
      button(said ? "Go to the real case" : "Stop here", "chip", false);
      over.querySelector("button").focus({ preventScroll: true });
    });
  },
  progress(data) {
    const before = lesson?.results || [];
    lesson = { ...lesson, ...data };
    callMind.show({ ideas: ideasFrom(data.results), mood: resting });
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
    $("call-line").textContent = message || (said ? "What you said is safe, and the brain still shows it."
      : reason === "you" ? "No idea came across yet. Call again whenever you like." : "I did not catch any ideas that time.");
    const over = $("call-over");
    over.replaceChildren();
    const button = (label, act, main) => {
      const node = add(over, "button", main ? "primary light" : "chip", label);
      node.onclick = act;
    };
    if (said) button("Carry on with a real case", () => toRealCase(wasLive, lost), true);
    button("Call again", () => dial(wasLive), !said);
    if (wasLive) button("Talk in turns instead", () => dial(false));
    else button("Type instead", () => begin());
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
  stage = "apply";
  resetCard();
  editor(false, "");
  $("log").open = false;
  show("room");
  turns = kept;
  $("session-mode").textContent = "After the call";
  follow(data);
  const hints = lesson.helped?.length;
  say(`${lesson.came_across} of ${topic.points.length} ideas clicked on the call${hints ? `, ${hints} after a hint` : ""}. Now this one on your own.` +
    (lost ? " Some words could not be checked, so an idea may be missing." : ""));
}

function afterCallFailed(error, wasLive, lost) {
  callState("over");
  $("call-state").textContent = "I could not get the next step";
  $("call-line").textContent = `${error.message} What you said on the call is safe.`;
  $("call-over").replaceChildren();
  add($("call-over"), "button", "primary light", "Try again").onclick = () => toRealCase(wasLive, lost);
}

function setMute() {
  $("mute").setAttribute("aria-pressed", String(muted));
  setIcon($("mute").firstElementChild, muted ? "mic-off" : "mic");
  $("mute").lastElementChild.textContent = muted ? "Unmute" : "Mute";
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
  $("captions").lastElementChild.textContent = captionsOn ? "Captions on" : "Captions off";
  for (const id of ["call-line", "you-said"]) $(id).textContent = captionsOn ? $(id).dataset.text || "" : "";
};
$("hang-up").onclick = () => call?.hangUp();
$("cut-in").onclick = () => ($("handset").dataset.state === "speaking" || call?.live ? call?.cutIn() : call?.finishTurn());
$("call-go").onclick = () => dial(liveReady);
$("call-turns").onclick = () => dial(false);
$("accept").onclick = () => dial(liveReady);
$("decline").onclick = () => {
  stopRing();
  show("home");
};

// ---- Setup ----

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

function modeCard(id) {
  const { name, icon, text } = MODES[id];
  const box = document.createElement("div");
  box.className = `card ${id}`;
  setIcon(add(box, "i", "", ""), icon);
  const words = add(box, "div", "", "");
  add(words, "strong", "", name);
  words.append(text);
  return box;
}

function pickMode(id) {
  mode = id;
  for (const radio of document.querySelectorAll("[name=mode]")) radio.checked = radio.value === id;
  $("begin-label").textContent = `Start ${MODES[id].name}`;
  paintPage();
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
  const own = $("own").value.trim();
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

// ---- Landing ----

const HERO = [
  ["Remembering connections", "correct"], ["Replies going out", "correct"], ["What it protects", "missing"],
  ["Allow and deny rules", "misconception"], ["The real case", "misconception"],
].map(([name, state], i) => ({ id: `h${i}`, name, side: "", state }));

function drawHero(name = "excited") {
  heroMind.show({ ideas: HERO, mood: name });
}
let heroRest;
$("poke").onclick = () => {
  const next = HERO.find((idea) => idea.state !== "correct");
  if (next) next.state = "correct";
  else ["correct", "correct", "missing", "misconception", "misconception"].forEach((state, i) => (HERO[i].state = state));
  const left = HERO.filter((idea) => idea.state !== "correct").length;
  drawHero(next ? (left ? "clicking" : "celebrating") : "confused");
  heroMind.poke();
  $("hero-says").textContent = next ? (left ? "Oh! That clicked!" : "Everything clicked. Your turn!") : "Wait, my brain is wobbling.";
  $("poke").textContent = left ? "Steady a wobble" : "Wobble me again";
  clearTimeout(heroRest);
  heroRest = setTimeout(() => heroMind.feel(left ? "idle" : "steady"), 1600);
};

for (const id of Object.keys(MODES)) {
  const card = modeCard(id);
  const button = document.createElement("button");
  button.type = "button";
  button.className = card.className;
  button.append(...card.childNodes);
  button.onclick = () => {
    pickMode(id);
    show("setup");
  };
  $("home-modes").append(button);

  const label = add($("modes"), "label", "", "");
  const radio = add(label, "input", "", "");
  radio.type = "radio";
  radio.name = "mode";
  radio.value = id;
  radio.checked = id === mode;
  radio.onchange = () => pickMode(id);
  label.append(modeCard(id));
}

$("start").onclick = () => show("setup");
$("ring-me").onclick = () => openPhone(true);
$("call-top").onclick = $("call-band").onclick = () => openPhone();
$("logo").onclick = () => {
  if (call) return toast("Hang up first, then you can go back.");
  player.pause();
  if (talk) talk.cancel();
  stopRing();
  deadline = 0;
  show("home");
};
$("help").onclick = () => $("guide").showModal();

document.querySelector(".logo-art").innerHTML = LOGO;
$("building-art").innerHTML = wobble("thinking");
$("band-art").innerHTML = wobble("ringing");
for (const place of document.querySelectorAll("[data-pose]")) place.innerHTML = wobble(place.dataset.pose);
putIcons();
for (const id of ["room-key", "call-key", "guide-key"]) drawKey($(id));
choices("lengths", "lengths", LENGTHS, minutes, (value) => (minutes = value));
choices("languages", "languages", LANGUAGES, language, (value) => (language = value));
choices("call-languages", "call-languages", LANGUAGES.slice(1), "en", () => {});
drawHero("excited");
pickMode("warmup");

function load() {
  $("reload").hidden = true;
  $("own-error").textContent = "";
  return api("/api/content")
    .then((data) => {
      topics = data.topics;
      topic = topics[0];
      liveReady = (data.live || []).includes("wobble");
      listTopics();
      $("begin").disabled = false;
    })
    .catch((error) => {
      $("own-error").textContent = error.message;
      $("reload").hidden = false;
    });
}
$("reload").onclick = load;
load();
