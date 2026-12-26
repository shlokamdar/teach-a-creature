const $ = (id) => document.getElementById(id);

const VERDICTS = {
  correct: "Got it",
  misconception: "Needs another look",
  missing: "Not mentioned",
  unclear: "Not sure",
};

// What the form says at each stage. The creature's bubble carries the question itself.
const STAGES = {
  teach: {
    label: "Your explanation",
    send: "Teach it",
    record: "Explain out loud",
    wait: "Thinking about what you said...",
  },
  answer: {
    label: "Your answer",
    send: "Answer",
    record: "Answer out loud",
    wait: "Thinking about your answer...",
  },
  apply: {
    label: "What you would do",
    send: "Show my map",
    record: "Answer out loud",
    wait: "Trying your idea on the new situation...",
  },
};

let stage = "teach";
let lesson = null; // what the server last said about this lesson, plus the text we started from
let topic = null;
let creature = null;
let wrongTopic = false; // nothing matched, so keep the text when the topic changes
const drafts = {}; // keeps your text if you switch topics

async function api(path, options) {
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error("The server is not answering. Is it still running?");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

// Voice messages sit next to the mic button, the rest next to the send button.
function say(message, isError = false, place = "status") {
  $("status").textContent =
    $("voice-status").textContent =
    $("own-status").textContent =
      "";
  $(place).className = isError ? "error" : "";
  $(place).textContent = message;
}
const sayVoice = (message, isError = false) =>
  say(message, isError, "voice-status");

let working = false; // waiting for the server
let talk = null; // what the mic is recording now
let call = null; // a hands-free lesson: { stop }

function busy(isBusy) {
  working = isBusy;
  refresh();
}

// One place decides what can be pressed, because a call, a recording and a request can overlap.
function refresh() {
  const taken = Boolean(working || talk || call);
  $("change").disabled = $("type").disabled = taken;
  $("type").hidden = !CAN_LISTEN || !!call;
  $("languages").hidden = !CAN_LISTEN || !!call || stage !== "teach";
  $("record").hidden = !CAN_LISTEN;
  $("editor").hidden =
    !!call || $("type").getAttribute("aria-expanded") !== "true";
  $("hear").disabled = Boolean(talk) || working;
  for (const id of ["teach", "picker", "topic-picker", "back", "skip"])
    $(id).disabled = taken;
  $("record").disabled = working || Boolean(call);
  $("call").disabled = !call && (working || Boolean(talk));
  $("voice").classList.toggle("live", Boolean(talk && !call));
  $("voice").classList.toggle("on-call", Boolean(call));
  $("record-label").textContent =
    talk && !call ? "Stop" : (STAGES[stage] || STAGES.teach).record;
  $("call-label").textContent = call
    ? "End the call"
    : `Call the ${creature ? creature.name.toLowerCase() : "creature"}`;
}

// textContent everywhere: learner text is never treated as HTML.
function add(parent, tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  parent.append(node);
  return node;
}

function showResults(results) {
  const list = $("results");
  list.replaceChildren();
  for (const item of results) {
    const row = add(list, "li", item.verdict, "");
    add(row, "span", "badge", VERDICTS[item.verdict]);
    add(row, "strong", "", item.label);
    if (item.evidence) add(row, "q", "", item.evidence);
    if (item.verdict === "unclear")
      add(
        row,
        "small",
        "",
        "No exact quote backed this up, so it was not judged.",
      );
  }
  $("notes").hidden = false;
}

// ---- The creature ----

const mood = (name) => ($("stage").dataset.mood = name);
const player = new Audio();

function chooseCreature(next) {
  creature = next;
  document.body.dataset.creature = creature.id;
  $("art").innerHTML = drawCreature(creature.id, true); // our own drawing, never learner text
  $("sound").textContent = creature.sound; // drawn like a comic, because spoken quacks sound silly
  player.pause();
  refresh();
  showLine(creature.greeting);
}

function showLine(text, voice = null, language = "en") {
  $("line").textContent = text;
  $("line").lang = language === "en" ? "en" : `${language}-Latn`; // helps screen readers
  $("hear").hidden = !voice;
  mood("idle");
  spoken = Promise.resolve();
  if (!voice) return;
  player.src = `/api/voice/${voice}`;
  speak();
}

let spoken = Promise.resolve(); // settles when the creature stops talking, for any reason

function speak() {
  if (player.error) player.load();
  player.currentTime = 0;
  spoken = new Promise((done) => {
    for (const end of ["pause", "ended", "error"])
      player.addEventListener(end, done, { once: true });
    // If the browser or the voice says no, the words are still on screen.
    player.play().catch(() => {
      mood("idle");
      done();
    });
  });
}

player.addEventListener("playing", () => {
  mood("talk");
  $("hear").textContent = "Stop";
});
for (const end of ["pause", "ended", "error"]) {
  player.addEventListener(end, () => {
    if ($("stage").dataset.mood === "talk") mood("idle");
    $("hear").textContent =
      end === "error" ? "No sound. Try the voice again" : "Hear it again";
  });
}
$("hear").addEventListener("click", () =>
  player.paused ? speak() : player.pause(),
);

// ---- Choosing ----

function enter(next) {
  stage = next;
  $("room").dataset.step = stage;
  $("change").hidden = next === "map";
  if (next !== "map") paintMind(next === "teach" ? [] : lesson.results);
  const words = STAGES[next];
  for (const step of $("steps").children) {
    if (step.dataset.stage === next) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
  }
  $("picker").hidden = $("topic-picker").hidden = next !== "teach";
  $("lesson").hidden = next === "map";
  $("map").hidden = next !== "map";
  $("notes").hidden = next !== "answer"; // no hints during the new situation
  $("back").hidden = $("skip").hidden = $("so-far").hidden = next !== "answer";
  $("restore").hidden = $("in-english").hidden = true;
  if (!words) return;
  $("words-label").textContent = words.label;
  $("teach").textContent = words.send;
  refresh();
  const prompt = $("topic-prompt");
  prompt.className = next;
  prompt.lang = "en";
  if (next === "teach") prompt.textContent = topic.prompt;
  if (next === "answer") {
    prompt.textContent = `Answer the ${creature.name.toLowerCase()}'s question in your own words.`;
    const enough = lesson.came_across >= lesson.needed;
    $("so-far").textContent =
      `Question ${lesson.questions}. ${lesson.came_across} of ${topic.points.length} ideas so far. ` +
      (enough && lesson.open_mistakes
        ? "One thing still needs another look."
        : `It needs ${lesson.needed}.`);
  }
  if (next === "apply") {
    prompt.textContent = lesson.situation.text;
    $("in-english").textContent = `In English: ${lesson.situation.english}`;
    $("in-english").hidden = !lesson.situation.english;
    prompt.lang =
      lesson.situation.language === "en"
        ? "en"
        : `${lesson.situation.language}-Latn`;
  }
}

function startAgain(text) {
  lesson = null;
  wrongTopic = false;
  $("explanation").value = text;
  enter("teach");
  say("");
  player.pause();
  showLine(creature.greeting);
  $("stage").scrollIntoView({ block: "start" });
}

function chooseTopic(next) {
  const text = $("explanation").value;
  if (topic) drafts[topic.id] = wrongTopic ? "" : text;
  topic = next;
  $("own").value = "";
  $("title").textContent = topic.title;
  lesson = null;
  for (const note of document.querySelectorAll(".source")) {
    note.textContent = topic.made_by_ai
      ? "Sarvam wrote this lesson and checked it once more. No person has checked it, so look up anything that surprises you. The verdicts can be wrong too, so check the quotes."
      : "An AI compared your words with a checklist from the AWS docs. It can be wrong, so check the quotes.";
  }
  enter("teach");
  $("explanation").value = drafts[topic.id] || (wrongTopic ? text : "");
  wrongTopic = false;
  say("");
  player.pause();
  if (creature) showLine(creature.greeting);
}

function addChoice(place, item, choose, fill, checked) {
  const label = add($(place), "label", "choice", "");
  const radio = add(label, "input", "", "");
  radio.value = item.id;
  radio.type = "radio";
  radio.name = place;
  radio.checked = checked;
  radio.addEventListener("change", () => choose(item));
  fill(add(label, "span", "", ""), item);
}

function showChoices(place, items, choose, fill) {
  items.forEach((item, index) =>
    addChoice(place, item, choose, fill, index === 0),
  );
  choose(items[0]);
}

const topicName = (box, item) => (box.textContent = item.title);

async function buildLesson() {
  if (!$("own").value.trim()) {
    if (topic) openRoom();
    else say("Type a topic or pick one below.", true, "own-status");
    return;
  }
  $("setup").classList.add("building");
  $("build").textContent = "Building your lesson…";
  busy(true);
  player.pause();
  mood("think");
  say(
    `Reading up on "${$("own").value.trim()}" and checking the facts. This takes a little while...`,
    false,
    "own-status",
  );
  try {
    const made = await api("/api/lesson", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: $("own").value }),
    });
    const old = [...$("topics").querySelectorAll("input")].find(
      (radio) => radio.value === made.id,
    );
    if (old) old.checked = true;
    else {
      addChoice("topics", made, chooseTopic, topicName, true);
      $("topics").lastChild.firstChild.value = made.id;
    }
    chooseTopic(made);
    $("own").value = "";
    openRoom();
  } catch (error) {
    say(error.message, true, "own-status");
  } finally {
    $("setup").classList.remove("building");
    $("build").textContent = "Start lesson →";
    mood("idle");
    busy(false);
  }
}

$("build").addEventListener("click", buildLesson);
$("own").addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault(); // Enter builds the lesson, it does not send the explanation
  buildLesson();
});

// ---- The lesson: teach, answer, new situation, map ----

const send = (path, body) =>
  api(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

// The server decides what comes next: another question, or the new situation.
function follow(data) {
  lesson = { ...lesson, ...data };
  if (data.asked) enter("answer");
  else if (data.situation) enter("apply");
  else $("notes").hidden = false; // nothing matched, so stay here and let them switch topic
  if (stage !== "teach") $("explanation").value = "";
  return data.line;
}

const NEXT = {
  async teach() {
    const words = $("explanation").value;
    const data = await send("/api/teach", {
      topic: topic.id,
      creature: creature.id,
      words,
    });
    lesson = { text: words };
    wrongTopic = data.results.every((item) => item.verdict === "missing");
    showResults(data.results);
    return follow(data);
  },
  async answer() {
    const data = await send("/api/answer", {
      lesson: lesson.lesson,
      words: $("explanation").value,
    });
    showResults(data.results);
    return follow(data);
  },
  async skip() {
    return follow(await send("/api/skip", { lesson: lesson.lesson }));
  },
  async apply() {
    const data = await send("/api/apply", {
      lesson: lesson.lesson,
      words: $("explanation").value,
    });
    paintMind(data.now);
    showMap(topic, data);
    enter("map");
    $("explanation").value = "";
    return data.line;
  },
};

async function go(step, waiting) {
  busy(true);
  say(waiting);
  player.pause();
  mood("think");
  try {
    const line = await NEXT[step]();
    say("");
    $("restore").hidden = true;
    showLine(line.text, line.voice, line.language);
    if (wrongTopic)
      say("Different topic? Choose Change lesson to keep your words.", true);
    if (wrongTopic) {
      paintMind(lesson.results);
      edit(true);
    } else if (!call && stage !== "map")
      edit(!CAN_LISTEN || !$("editor").hidden);
    $("bubble").focus({ preventScroll: true });
    $("stage").scrollIntoView({ block: "start" });
    return true;
  } catch (error) {
    mood("idle");
    say(error.message, true);
    edit(true);
    return false;
  } finally {
    busy(false);
  }
}

$("lesson").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!working && !talk && !call) go(stage, STAGES[stage].wait);
});
$("skip").addEventListener("click", () =>
  go("skip", "Finding a new situation..."),
);
$("back").addEventListener("click", () => {
  startAgain(lesson.text);
  edit(true);
});
$("again").addEventListener("click", () => {
  startAgain("");
  setup();
});

// ---- Voice ----

let oldText = "";

const transcribe = async (clip) =>
  (
    await api("/api/transcribe", {
      method: "POST",
      headers: { "Content-Type": clip.type },
      body: clip,
    })
  ).text;

// One recording: talk, press stop, check the words, then send them yourself.
async function record() {
  sayVoice("");
  player.pause();
  try {
    await openMic();
  } catch (error) {
    sayVoice(micProblem(error), true);
    return;
  }
  const started = performance.now();
  mood("listen");
  talk = listen({
    handsFree: false,
    transcribe,
    onTick: (seconds) =>
      ($("timer").textContent =
        `${seconds} seconds. Take up to ${LONGEST_TALK / 60} minutes.`),
  });
  refresh();
  const text = talk.text; // finish() below clears talk
  text.catch(() => {});
  await stopped(talk);
  mic.close();
  mood("idle");
  talk = null;
  busy(true);
  $("timer").textContent = "";
  sayVoice("Writing down what you said...");
  try {
    if (performance.now() - started < 1000)
      throw new Error(
        "That was too short. Press the button, talk, then press it again.",
      );
    writeIn(await text);
    sayVoice(
      'Check the words before you send them. One small word, like "nahi" or "not", changes everything.',
    );
    $("explanation").focus();
  } catch (error) {
    sayVoice(error.message, true);
  } finally {
    busy(false);
  }
}

// Settles as soon as the recording stops, before the words are ready.
function stopped(current) {
  return new Promise((done) => {
    const finish = current.finish;
    current.finish = () => {
      done();
      return finish();
    };
    current.text.then(done, done);
  });
}

function writeIn(text) {
  oldText = $("explanation").value;
  $("explanation").value = text.slice(0, 3000);
  $("restore").hidden = !oldText.trim();
}

// A call: the creature talks, then it is your turn, until the map or until you hang up.
async function startCall() {
  let hungUp = false;
  call = {
    stop: () => {
      hungUp = true;
      if (talk) talk.cancel();
      player.pause();
    },
  };
  refresh();
  say("");
  player.pause();
  let problem = "";
  try {
    await openMic();
  } catch (error) {
    problem = micProblem(error);
  }
  let misses = 0;
  while (mic && !hungUp && stage !== "map") {
    mood("listen");
    sayVoice(
      stage === "apply"
        ? "Your turn. Take your time, and stop talking when you are done."
        : "Your turn. I am listening.",
    );
    talk = listen({ handsFree: true, transcribe, onTick: () => {} });
    refresh();
    let text;
    try {
      text = await talk.text;
      misses = 0;
    } catch (error) {
      if (hungUp) break;
      misses += 1;
      if (misses < 3) continue;
      problem = `${error.message} I ended the call, but you can call again.`;
      break;
    } finally {
      talk = null;
      refresh();
    }
    mood("idle");
    writeIn(text);
    if (!(await noObjection())) {
      problem = "Fix the words, then send them. You can call again after that.";
      break;
    }
    const wasTeaching = stage === "teach";
    if (hungUp || !(await go(stage, STAGES[stage].wait))) break;
    await spoken;
    if (!hungUp && wasTeaching && stage === "teach") break; // the wrong topic, so let them choose
    if (!hungUp && stage === "apply" && lesson.situation.voice) {
      showLineAgain(lesson.situation);
      await spoken;
    }
  }
  if (mic) mic.close();
  call = null;
  if ($("stage").dataset.mood === "listen") mood("idle");
  refresh();
  if (problem) {
    sayVoice(problem, true);
    edit(true);
  } else if ($("status").classList.contains("error") && $("status").textContent)
    edit(true);
  else if ($("voice-status").textContent && !$("status").textContent)
    sayVoice("");
  if (!$("editor").hidden && stage !== "map") $("explanation").focus();
}

// The situation is already on the page, so only play it.
function showLineAgain({ voice }) {
  player.src = `/api/voice/${voice}`;
  speak();
}

function noObjection() {
  sayVoice("Sending your words...");
  $("transcript").textContent = $("explanation").value;
  $("review").hidden = $("fix").hidden = false;
  $("fix").focus();
  $("fix").scrollIntoView({ block: "nearest" });
  return new Promise((done) => {
    const timer = setTimeout(() => answer(true), 2500);
    const answer = (fine) => {
      clearTimeout(timer);
      $("review").hidden = $("fix").hidden = true;
      done(fine);
    };
    $("fix").onclick = () => answer(false);
  });
}

$("call").addEventListener("click", () => (call ? call.stop() : startCall()));
$("record").addEventListener("click", () => (talk ? talk.finish() : record()));
$("restore").addEventListener("click", () => {
  $("explanation").value = oldText;
  $("restore").hidden = true;
  sayVoice("");
});

// Browsers only offer the mic on localhost or https. Typing always works.
$("voice").hidden = !CAN_LISTEN;

api("/api/content")
  .then(({ topics, creatures }) => {
    showChoices("creatures", creatures, chooseCreature, (box, item) => {
      box.dataset.creature = item.id; // its own habitat colour
      box.innerHTML = drawCreature(item.id);
      add(box, "b", "", item.name);
    });
    topics.forEach((item) =>
      addChoice("topics", item, chooseTopic, topicName, false),
    );
    $("build").disabled = false;
    refresh();
  })
  .catch((error) => {
    $("topic-prompt").textContent = "The lesson did not load.";
    say(error.message, true, "own-status");
    $("reload").hidden = false;
  });

function edit(open) {
  $("type").setAttribute("aria-expanded", String(open));
  $("type").textContent = open ? "Close keyboard" : "Type instead";
  refresh();
}
function setup() {
  player.pause();
  $("setup").hidden = false;
  $("room").hidden = true;
  say("");
  scrollTo(0, 0);
}
function openRoom() {
  const keep = wrongTopic;
  chooseTopic(topic);
  $("setup").hidden = true;
  $("room").hidden = false;
  fitHead();
  edit(!CAN_LISTEN || keep || !!$("explanation").value);
  scrollTo(0, 0);
  $("bubble").focus({ preventScroll: true });
}
function paintMind(results = []) {
  const mind = $("mind");
  mind.replaceChildren();

  for (const p of topic.points) {
    const state = verdictOf(results, p.id)?.verdict || "missing";
    const node = add(mind, "span", "idea " + state, "");
    const name = p.short || p.label;
    let prefix = "";
    if (topic.sides && topic.points.filter((x) => x.short === name).length > 1)
      prefix = topic.sides[p.side === "a" ? 0 : 1] + " · ";
    add(node, "b", "mark", MARKS[state]);
    add(node, "span", "", prefix + name);
    node.title = `${p.label} (${VERDICTS[state]})`;
    add(node, "span", "unseen", `: ${VERDICTS[state]}`);
  }
  fitHead();
}
$("mind").setAttribute("aria-live", "polite");
$("change").onclick = setup;
$("help").onclick = () => $("guide").showModal();
drawKey($("guide-key"));
drawKey($("live-key"));
$("reload").onclick = () => location.reload();
$("type").onclick = () => {
  edit($("editor").hidden);
  if (!$("editor").hidden) $("explanation").focus();
};
$("own").oninput = () => {
  for (const radio of $("topics").querySelectorAll("input"))
    radio.checked = !$("own").value.trim() && topic?.id === radio.value;
};
$("build").disabled = true;

// Extend the outline below its crown so wrapped labels never cover the eyes.
function fitHead() {
  const width = $("scene").clientWidth;
  if (!width || !creature) return;
  const scale = width / 540;
  const offset = creature.id === "intern" ? 94 : 72;
  $("mind").style.top = offset * scale + "px";
  const extra = Math.max(
    0,
    Math.ceil($("mind").offsetHeight / scale + offset - 143),
  );
  $("art").innerHTML = drawCreature(creature.id, true, extra);
}
new ResizeObserver(fitHead).observe($("mind"));
