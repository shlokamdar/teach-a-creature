// Listening. Dictate takes clips of up to 30 seconds, so a longer talk is cut at a pause into
// several clips, and the texts are joined again. Nothing is stored, here or on the server.

const FORMATS = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
const FORMAT = window.MediaRecorder && FORMATS.find((type) => MediaRecorder.isTypeSupported(type));
const CAN_LISTEN = Boolean(FORMAT && navigator.mediaDevices && window.AudioContext);

const LONGEST_TALK = 120; // seconds
const CUT_AFTER = 15000; // cut at the next short pause after this
const CUT_NOW = 27000; // no pause came, so cut anyway
const YOUR_TURN = 3500; // in a call in turns, this much silence means that you have finished
const THINKING = 4000; // no word yet, so offer help
const NOBODY_THERE = 60000;

let mic = null;

async function openMic() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const context = new AudioContext();
  await context.resume();
  const meter = context.createAnalyser();
  meter.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(meter);
  const wave = new Float32Array(meter.fftSize);
  let quietest = 0.004;
  mic = {
    stream,
    level() {
      meter.getFloatTimeDomainData(wave);
      return Math.sqrt(wave.reduce((sum, x) => sum + x * x, 0) / wave.length);
    },
    // Compared with the room, not with a fixed level, because every mic is different.
    hearsVoice() {
      const level = this.level();
      quietest = level < quietest ? level : Math.min(quietest + (level - quietest) * 0.002, 0.02);
      return level > Math.max(0.008, quietest * 3.5);
    },
    close() {
      stream.getTracks().forEach((track) => track.stop()); // turns the mic light off
      context.close();
      mic = null;
    },
  };
}

function micProblem(error) {
  if (error.name === "NotAllowedError") return "The mic is blocked. Allow it next to the web address, or type your answer.";
  if (error.name === "NotFoundError") return "No mic found. You can type your answer instead.";
  return "The mic did not start. You can type your answer instead.";
}

function newClip() {
  const chunks = [];
  const recorder = new MediaRecorder(mic.stream, { mimeType: FORMAT });
  recorder.ondataavailable = (event) => chunks.push(event.data);
  const audio = new Promise((done) => (recorder.onstop = () => done(new Blob(chunks, { type: FORMAT }))));
  recorder.start();
  return { recorder, audio, started: performance.now(), voice: 0 };
}

// Returns { text, finish, cancel }. text is a promise with everything that was said.
function listen({ handsFree, transcribe, onTick, onQuiet = () => {}, onText = () => {}, turnSilenceMs = YOUR_TURN }) {
  const texts = [];
  const soFar = []; // the pieces that are already written down, in order
  const started = performance.now();
  let clip = newClip();
  let quietSince = started;
  let spoke = 0;
  let clock = null;
  let settle;
  const text = new Promise((resolve, reject) => (settle = { resolve, reject }));

  function send(done) {
    done.recorder.stop();
    if (handsFree ? done.voice >= 250 : performance.now() - done.started > 900) {
      const place = texts.length;
      texts.push(done.audio.then(transcribe));
      texts[place].then((piece) => {
        soFar[place] = piece;
        onText(soFar.filter(Boolean).join(" "));
      }, () => {});
    }
  }

  async function finish() {
    if (clock === null) return;
    clearInterval(clock);
    clock = null;
    send(clip);
    const results = await Promise.allSettled(texts);
    const heard = results.filter((r) => r.status === "fulfilled").map((r) => r.value);
    if (heard.length) settle.resolve(heard.join(" "));
    else settle.reject(results.length ? results[0].reason : new Error("I did not hear anything. Please try again."));
  }

  function cancel() {
    if (clock === null) return;
    clearInterval(clock);
    clock = null;
    clip.recorder.stop();
    settle.reject(new Error("cancelled"));
  }

  let last = started;
  clock = setInterval(() => {
    const now = performance.now();
    const step = now - last;
    last = now;
    if (mic.hearsVoice()) {
      clip.voice += step;
      spoke += step;
      quietSince = null;
    } else if (quietSince === null) quietSince = now;
    const quiet = quietSince === null ? 0 : now - quietSince;
    const age = now - clip.started;

    if (handsFree && spoke < 250 && age > 8000 && quiet > 350) {
      clip.recorder.stop(); // only silence so far, so do not send it
      clip = newClip();
    } else if (age > CUT_NOW || (age > CUT_AFTER && quiet > 350)) {
      const done = clip;
      clip = newClip(); // start the next one first, so no word falls in between
      send(done);
    }
    onTick(Math.floor((now - started) / 1000));
    onQuiet(spoke < 250 && now - started > THINKING);
    if (now - started > LONGEST_TALK * 1000) finish();
    else if (handsFree && spoke >= 250 && quiet > turnSilenceMs) finish();
    else if (handsFree && spoke < 250 && now - started > NOBODY_THERE) finish();
  }, 50);

  return { text, finish, cancel };
}
