const $ = (id) => document.getElementById(id);

const VERDICTS = {
  correct: "Got it",
  misconception: "Needs another look",
  missing: "Not mentioned",
  unclear: "Not sure",
};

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

// Voice messages sit next to the mic button, the rest next to "Teach it".
function say(message, isError = false, place = "status") {
  $("status").textContent = $("voice-status").textContent = "";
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

function chooseTopic(next) {
  const text = $("explanation").value;
  if (topic) drafts[topic.id] = wrongTopic ? "" : text;
  topic = next;
  $("topic-prompt").textContent = topic.prompt;
  $("explanation").value = drafts[topic.id] || (wrongTopic ? text : "");
  wrongTopic = false;
  $("restore").hidden = true;
  say("");
  $("notes").hidden = true;
  player.pause();
  if (creature) showLine(creature.greeting);
}

function showChoices(place, items, choose, fill) {
  items.forEach((item, index) => {
    const label = add($(place), "label", "choice", "");
    const radio = add(label, "input", "", "");
    radio.type = "radio";
    radio.name = place;
    radio.checked = index === 0;
    radio.addEventListener("change", () => choose(item));
    fill(add(label, "span", "", ""), item);
  });
  choose(items[0]);
}

$("lesson").addEventListener("submit", async (event) => {
  event.preventDefault();
  busy(true);
  $("record").disabled = true;
  say("Thinking about what you said...");
  player.pause();
  mood("think");
  try {
    const data = await api("/api/assess", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: topic.id, creature: creature.id, explanation: $("explanation").value }),
    });
    say("");
    $("restore").hidden = true;
    wrongTopic = data.results.every((item) => item.verdict === "missing");
    showResults(data.results);
    showLine(data.line.text, data.line.voice, data.line.language);
    $("bubble").focus({ preventScroll: true });
    $("stage").scrollIntoView({ block: "nearest" });
  } catch (error) {
    mood("idle");
    say(error.message, true);
  } finally {
    busy(false);
    $("record").disabled = false;
  }
});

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
    $("record-label").textContent = "Explain out loud";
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
    sayVoice(`${heard.language ? `I heard ${heard.language}. ` : ""}Check the words before you teach it. One small word, like "nahi" or "not", changes everything.`);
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
    showChoices("topics", topics, chooseTopic, (box, item) => (box.textContent = item.title));
    $("teach").disabled = false;
  })
  .catch((error) => {
    $("topic-prompt").textContent = "The lesson did not load.";
    say(error.message, true);
  });
