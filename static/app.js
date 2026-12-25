const $ = (id) => document.getElementById(id);

const VERDICTS = {
  correct: "Got it",
  misconception: "Needs another look",
  missing: "Not mentioned",
  unclear: "Not sure",
};

// What the form says at each stage. The creature's bubble carries the question itself.
const STAGES = {
  teach: { label: "Your explanation", send: "Teach it", record: "Explain out loud", wait: "Thinking about what you said..." },
  answer: { label: "Your answer", send: "Answer", record: "Answer out loud", wait: "Thinking about your answer..." },
  apply: { label: "What you would do", send: "Show my map", record: "Answer out loud", wait: "Trying your idea on the new situation..." },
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
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

// Voice messages sit next to the mic button, the rest next to the send button.
function say(message, isError = false, place = "status") {
  $("status").textContent = $("voice-status").textContent = $("own-status").textContent = "";
  $(place).className = isError ? "error" : "";
  $(place).textContent = message;
}
const sayVoice = (message, isError = false) => say(message, isError, "voice-status");

function busy(isBusy) {
  $("teach").disabled = $("picker").disabled = $("topic-picker").disabled = isBusy;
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
    if (item.verdict === "unclear") add(row, "small", "", "No exact quote backed this up, so it was not judged.");
  }
  $("notes").hidden = false;
}

// ---- The creature ----

const mood = (name) => ($("stage").dataset.mood = name);
const player = new Audio();

function chooseCreature(next) {
  creature = next;
  document.body.dataset.creature = creature.id;
  $("art").innerHTML = drawCreature(creature.id); // our own drawing, never learner text
  $("sound").textContent = creature.sound; // drawn like a comic, because spoken quacks sound silly
  player.pause();
  showLine(creature.greeting);
}

function showLine(text, voice = null, language = "en") {
  $("line").textContent = text;
  $("line").lang = language === "en" ? "en" : `${language}-Latn`; // helps screen readers
  $("hear").hidden = !voice;
  mood("idle");
  if (!voice) return;
  player.src = `/api/voice/${voice}`;
  speak();
}

function speak() {
  // If the browser or the voice says no, the words are still on screen.
  if (player.error) player.load();
  player.currentTime = 0;
  player.play().catch(() => mood("idle"));
}

player.addEventListener("playing", () => {
  mood("talk");
  $("hear").textContent = "Stop";
});
for (const end of ["pause", "ended", "error"]) {
  player.addEventListener(end, () => {
    if ($("stage").dataset.mood === "talk") mood("idle");
    $("hear").textContent = end === "error" ? "No sound. Try the voice again" : "Hear it again";
  });
}
$("hear").addEventListener("click", () => (player.paused ? speak() : player.pause()));

// ---- Choosing ----

function enter(next) {
  stage = next;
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
  $("record-label").textContent = words.record;
  const prompt = $("topic-prompt");
  prompt.className = next;
  prompt.lang = "en";
  if (next === "teach") prompt.textContent = topic.prompt;
  if (next === "answer") {
    prompt.textContent = `Answer the ${creature.name.toLowerCase()}'s question in your own words.`;
    if (topic.made_by_ai) prompt.textContent += ` It is about: ${topic.points.find((p) => p.id === lesson.asked).label}`;
    const enough = lesson.came_across >= lesson.needed;
    $("so-far").textContent = `Question ${lesson.questions}. ${lesson.came_across} of ${topic.points.length} ideas so far. `
      + (enough && lesson.open_mistakes ? "One thing still needs another look." : `It needs ${lesson.needed}.`);
  }
  if (next === "apply") {
    prompt.textContent = lesson.situation.text;
    $("in-english").textContent = `In English: ${lesson.situation.english}`;
    $("in-english").hidden = !lesson.situation.english;
    prompt.lang = lesson.situation.language === "en" ? "en" : `${lesson.situation.language}-Latn`;
  }
}

function startAgain(text) {
  $("explanation").value = text;
  enter("teach");
  say("");
  player.pause();
  showLine(creature.greeting);
  $("stage").scrollIntoView({ block: "nearest" });
}

function chooseTopic(next) {
  const text = $("explanation").value;
  if (topic) drafts[topic.id] = wrongTopic ? "" : text;
  topic = next;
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
  radio.type = "radio";
  radio.name = place;
  radio.checked = checked;
  radio.addEventListener("change", () => choose(item));
  fill(add(label, "span", "", ""), item);
}

function showChoices(place, items, choose, fill) {
  items.forEach((item, index) => addChoice(place, item, choose, fill, index === 0));
  choose(items[0]);
}

const topicName = (box, item) => (box.textContent = item.title);

async function buildLesson() {
  busy(true);
  $("record").disabled = true;
  player.pause();
  mood("think");
  say(`Reading up on "${$("own").value.trim()}" and checking the facts. This takes a little while...`, false, "own-status");
  try {
    const made = await api("/api/lesson", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: $("own").value }),
    });
    const old = [...$("topics").querySelectorAll("input")].find((radio) => radio.value === made.id);
    if (old) old.checked = true;
    else {
      addChoice("topics", made, chooseTopic, topicName, true);
      $("topics").lastChild.firstChild.value = made.id;
    }
    chooseTopic(made);
    $("own").value = "";
    $("topic-prompt").scrollIntoView({ block: "center" });
  } catch (error) {
    say(error.message, true, "own-status");
  } finally {
    mood("idle");
    busy(false);
    $("record").disabled = false;
  }
}

$("build").addEventListener("click", buildLesson);
$("own").addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault(); // Enter builds the lesson, it does not send the explanation
  buildLesson();
});

// ---- The lesson: teach, answer, new situation, map ----

const send = (path, body) => api(path, {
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
    const data = await send("/api/teach", { topic: topic.id, creature: creature.id, words });
    lesson = { text: words };
    wrongTopic = data.results.every((item) => item.verdict === "missing");
    showResults(data.results);
    return follow(data);
  },
  async answer() {
    const data = await send("/api/answer", { lesson: lesson.lesson, words: $("explanation").value });
    showResults(data.results);
    return follow(data);
  },
  async skip() {
    return follow(await send("/api/skip", { lesson: lesson.lesson }));
  },
  async apply() {
    const data = await send("/api/apply", { lesson: lesson.lesson, words: $("explanation").value });
    showMap(topic, data);
    enter("map");
    $("explanation").value = "";
    return data.line;
  },
};

async function go(step, waiting) {
  busy(true);
  $("record").disabled = $("back").disabled = $("skip").disabled = true;
  say(waiting);
  player.pause();
  mood("think");
  try {
    const line = await NEXT[step]();
    say("");
    $("restore").hidden = true;
    showLine(line.text, line.voice, line.language);
    $("bubble").focus({ preventScroll: true });
    $("stage").scrollIntoView({ block: "nearest" });
  } catch (error) {
    mood("idle");
    say(error.message, true);
  } finally {
    busy(false);
    $("record").disabled = $("back").disabled = $("skip").disabled = false;
  }
}

$("lesson").addEventListener("submit", (event) => {
  event.preventDefault();
  go(stage, STAGES[stage].wait);
});
$("skip").addEventListener("click", () => go("skip", "Finding a new situation..."));
$("back").addEventListener("click", () => startAgain(lesson.text));
$("again").addEventListener("click", () => startAgain(""));

// ---- Voice ----

const MAX_SECONDS = 29; // Dictate rejects clips over 30 seconds
const FORMATS = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
const format = window.MediaRecorder && FORMATS.find((type) => MediaRecorder.isTypeSupported(type));
let recorder = null;
let oldText = "";

function micProblem(error) {
  if (error.name === "NotAllowedError") return "The mic is blocked. Allow it next to the web address, or type below.";
  if (error.name === "NotFoundError") return "No mic found. You can type below instead.";
  return "The mic did not start. You can type below instead.";
}

async function startRecording() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    sayVoice(micProblem(error), true);
    return;
  }
  const chunks = [];
  const started = Date.now();
  recorder = new MediaRecorder(stream, { mimeType: format });
  recorder.ondataavailable = (event) => chunks.push(event.data);

  const showTime = () => {
    const left = MAX_SECONDS - Math.floor((Date.now() - started) / 1000);
    $("timer").textContent = `${Math.max(left, 0)} seconds left`;
    if (left <= 0) stopRecording();
  };
  const clock = setInterval(showTime, 200);

  recorder.onstop = () => {
    clearInterval(clock);
    mood("idle");
    stream.getTracks().forEach((track) => track.stop()); // turns the mic light off
    recorder = null;
    $("voice").classList.remove("live");
    $("record-label").textContent = STAGES[stage].record;
    $("timer").textContent = "Up to 30 seconds";
    if (Date.now() - started < 1000) {
      busy(false);
      sayVoice("That was too short. Press the button, talk, then press it again.", true);
      return;
    }
    writeDown(new Blob(chunks, { type: format }));
  };

  recorder.start();
  player.pause();
  mood("listen");
  busy(true);
  sayVoice("");
  $("voice").classList.add("live");
  $("record-label").textContent = "Stop";
  showTime();
}

function stopRecording() {
  if (recorder && recorder.state === "recording") recorder.stop();
}

async function writeDown(clip) {
  busy(true);
  $("record").disabled = true;
  sayVoice("Writing down what you said...");
  try {
    const heard = await api("/api/transcribe", {
      method: "POST",
      headers: { "Content-Type": clip.type },
      body: clip,
    });
    oldText = $("explanation").value;
    $("explanation").value = heard.text;
    $("restore").hidden = !oldText.trim();
    sayVoice(`${heard.language ? `I heard ${heard.language}. ` : ""}Check the words before you send them. One small word, like "nahi" or "not", changes everything.`);
    $("explanation").focus();
  } catch (error) {
    sayVoice(error.message, true);
  } finally {
    busy(false);
    $("record").disabled = false;
  }
}

$("record").addEventListener("click", () => (recorder ? stopRecording() : startRecording()));
$("restore").addEventListener("click", () => {
  $("explanation").value = oldText;
  $("restore").hidden = true;
  sayVoice("");
});

// Browsers only offer the mic on localhost or https. Typing always works.
$("voice").hidden = !(format && navigator.mediaDevices);

api("/api/content")
  .then(({ topics, creatures }) => {
    showChoices("creatures", creatures, chooseCreature, (box, item) => {
      box.dataset.creature = item.id; // its own habitat colour
      box.innerHTML = drawCreature(item.id);
      add(box, "b", "", item.name);
    });
    showChoices("topics", topics, chooseTopic, topicName);
    $("teach").disabled = false;
  })
  .catch((error) => {
    $("topic-prompt").textContent = "The lesson did not load.";
    say(error.message, true);
  });
