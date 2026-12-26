// Two ways to call Wobble. Both take the same ui, so the call screen looks the same:
//   liveCall   a real two-way conversation through Sarvam Voice Agents
//   turnCall   you talk, pause, and Wobble answers a few seconds later
//
// ui.state(name)    connecting, listening, speaking, thinking
// ui.wobble(text)   what Wobble said          ui.you(text)   what you said
// ui.progress(data) the server's new verdicts ui.left(text)  time left
// ui.level(0 to 1)  how loud you are          ui.quiet(on)   you have not said anything for a while
// ui.paused(text)   the line closed, but you did not hang up. Resolves to true if you want to go on.
//
// Each returns a call with hangUp(), mute(on), cutIn() and done, a promise with { reason, problem, lost }.
// turnCall also has finishTurn(), for people who do not want to wait for the pause.

const mayUseMic = async () =>
  (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((track) => track.stop());

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

// The kit puts our server's answer inside its own error text.
const serverSaid = (error) => /"error":"([^"]+)"/.exec(error.message)?.[1];

const NOTICED = 120; // ms of your voice before Wobble goes quiet
const CERTAIN = 600; // ms of your voice before Wobble stops
const FALSE_ALARM = 500; // ms of silence after which it was only a cough, so Wobble goes on
const WHISPER = 0.12; // how loud Wobble is in between
const STILL_THINKING = 4000; // ms of silence before the screen offers help

// Tells your voice from the room, and from Wobble's own voice coming back through the speakers.
// It learns how loud that echo is while Wobble says hello, so it cannot cut in during that second.
function makeEar() {
  const LEARN = 1500; // ms
  let room = 0.004;
  let echo = 0;
  let learned = 0;
  let voice = 0;
  let silence = 0;
  return {
    hear(level, ms, wobbleTalks, lowered = false) {
      if (!wobbleTalks && !lowered) room = level < room ? level : Math.min(room + (level - room) * 0.002, 0.02);
      else if (!lowered) {
        if (learned < LEARN) {
          learned += ms;
          echo = Math.max(echo, level);
          return { voice: 0, silence: 0 };
        }
        echo *= 0.995 ** (ms / 30);
      }
      const voiced = level > (wobbleTalks || lowered ? Math.max(0.02, room * 4, echo * 1.6) : Math.max(0.008, room * 3.5));
      if (voiced) {
        voice += ms;
        silence = 0;
      } else {
        silence += ms;
        if (silence > 240) voice = 0;
      }
      return { voice, silence };
    },
    falseAlarm() {
      echo = Math.min(Math.max(echo, 0.012) * 1.5, 0.3); // an echo or a noise, so be harder to convince
    },
    rest() {
      voice = silence = 0;
    },
  };
}

const loudness = (bytes) => {
  const wave = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.length / 2));
  let sum = 0;
  for (const x of wave) sum += (x / 32768) ** 2;
  return Math.sqrt(sum / (wave.length || 1));
};

// The kit's own sound, but Wobble makes room for you. Sarvam also stops Wobble when it hears you.
// That takes a moment and it can miss a soft voice, so the page lowers Wobble's voice right away.
function politeSound({ onLevel, onCutIn, onQuiet }) {
  const sound = new SarvamCall.BrowserAudioInterface(16000);
  const start = sound.start.bind(sound);
  const output = sound.output.bind(sound);
  const interrupt = sound.interrupt.bind(sound);
  const ear = makeEar();
  let talksUntil = 0; // when Wobble's last loud piece ends
  let low = false;
  let hushed = false; // you cut in, so the rest of this sentence is not played
  let muted = false;
  let waiting = 0;

  const volume = (to) => {
    low = to < 1;
    const gain = sound.outputGainNode?.gain;
    if (gain) gain.setTargetAtTime(to, sound.playbackContext.currentTime, 0.03);
  };
  const cutIn = () => {
    hushed = true;
    talksUntil = 0;
    interrupt();
    volume(1);
    ear.rest();
    onCutIn();
  };

  sound.start = (pass) => start(async (bytes, frames) => {
    const ms = (frames / 16000) * 1000;
    const level = muted ? 0 : loudness(bytes);
    const wobbleTalks = performance.now() < talksUntil;
    const { voice, silence } = ear.hear(level, ms, wobbleTalks, low);
    onLevel(wobbleTalks ? 0 : level);
    if (wobbleTalks && voice >= CERTAIN) cutIn();
    else if (wobbleTalks && voice >= NOTICED && !low) volume(WHISPER);
    else if (low && silence >= FALSE_ALARM) {
      volume(1);
      ear.falseAlarm();
    }
    waiting = wobbleTalks || voice >= NOTICED || muted ? 0 : waiting + ms; // a click or a breath is still silence
    onQuiet(waiting >= STILL_THINKING);
    return pass(bytes, frames);
  });
  sound.output = async (bytes, rate) => {
    if (hushed) return;
    await output(bytes, rate);
    // The agent can send soft background noise all the time. Only a voice counts as talking.
    if (loudness(bytes) > 0.01) talksUntil = performance.now() + Math.max(0, sound.nextPlayTime - sound.playbackContext.currentTime) * 1000;
  };
  sound.interrupt = () => { // Sarvam heard you too
    hushed = false;
    talksUntil = 0;
    if (low) volume(1);
    interrupt();
  };
  return {
    sound,
    cutIn: () => performance.now() < talksUntil && cutIn(),
    nextSentence: () => (hushed = false),
    mute(on) {
      muted = on;
      ear.rest();
    },
  };
}

async function openLine(start, sound, on) {
  const { ConversationAgent, InteractionType } = SarvamCall;
  const agent = new ConversationAgent({
    apiKey: "", // our server adds it
    baseUrl: "/api/live/connect/",
    customHeaders: { "X-Lesson": start.lesson },
    audioInterface: sound,
    config: {
      org_id: "-", // our server knows these three
      workspace_id: "-",
      app_id: "-",
      user_identifier_type: "custom",
      user_identifier: "learner",
      interaction_type: InteractionType.CALL,
      input_sample_rate: 16000,
      output_sample_rate: 16000,
      ...start.brief,
    },
    transcriptCallback: async ({ role, content }) => on.words(role === "user", content),
    stateCallback: (state) => on.state(state),
    endCallback: async () => on.end(),
    telemetryCallback: ({ name, properties }) => { // the browser console shows why a line closed
      if (["ws_disconnected", "session_ended"].includes(name)) console.info(`Call: ${name}`, JSON.stringify(properties));
    },
  });
  try {
    await agent.start();
    if (!(await agent.waitForConnect(15))) throw new Error("no answer");
  } catch (error) {
    agent.stop().catch(() => {});
    throw new Error(serverSaid(error) || "The call did not connect. Try again, or talk in turns.");
  }
  return agent;
}

// The conversation runs between this page and Sarvam. Our server only opens the line, because it
// holds the key, and judges what you said while the call goes on.
function liveCall(ui, { topicId, language }) {
  let agent = null;
  let polite = null;
  let over = false;
  let muted = false;
  let hangUp = () => {};

  async function run() {
    let start = null;
    let mine = ""; // what you said and we have not judged yet
    let theirs = ""; // what Wobble said before that
    let lines = []; // Wobble's turn, for the captions
    let checking = Promise.resolve(); // one at a time, in the order you said them
    let lost = 0;
    let pause;

    const check = async (body, tries = 2) => {
      try {
        const data = await send("/api/live/heard", body);
        ui.progress(data);
        if (!over) ui.you(data.text);
      } catch {
        if (tries > 1) return check(body, tries - 1);
        lost += 1;
      }
    };
    const judge = () => {
      clearTimeout(pause);
      if (!mine.trim()) return;
      const body = { lesson: start.lesson, words: mine.trim(), creature: theirs.trim() };
      mine = theirs = "";
      lines = [];
      checking = checking.then(() => check(body));
    };
    const caption = async (text) => {
      const turn = lines;
      const place = turn.push("") - 1;
      turn[place] = /[\u0900-\u097F\u0A80-\u0AFF]/.test(text)
        ? await send("/api/live/caption", { lesson: start.lesson, words: text }).then((data) => data.text, () => text)
        : text;
      if (turn === lines && !over) ui.wobble(turn.filter(Boolean).join(" "));
    };

    // One line to Sarvam. Resolves with the reason when it closes.
    let left = 0;
    const talk = async () => {
      let close;
      const closed = new Promise((done) => (close = done));
      let open = true;
      let quiet = false;
      let wasQuiet = false; // stays true while Wobble asks if you are still there
      hangUp = close;
      polite = politeSound({
        onLevel: (level) => open && ui.level(Math.min(1, level * 9)),
        onCutIn: () => open && ui.state("listening"),
        onQuiet(on) {
          if (!open || on === quiet) return;
          quiet = on;
          wasQuiet = wasQuiet || on;
          ui.quiet(on);
        },
      });
      polite.mute(muted);
      const on = {
        words(isMe, text) {
          if (!text || !text.trim()) return;
          if (isMe) {
            wasQuiet = false;
            mine += ` ${text}`;
            clearTimeout(pause);
            pause = setTimeout(judge, 1200);
          } else {
            judge();
            theirs += ` ${text}`;
            caption(text);
          }
        },
        state(state) {
          if (!open) return;
          if (state === "listening") polite.nextSentence();
          if (state === "speaking" || state === "listening") ui.state(state);
          if (state === "error") close("dropped");
        },
        end: () => close("ended"),
      };
      let ticking;
      try {
        agent = await openLine(start, polite.sound, on);
        if (muted) agent.mute();
        ui.left(`${clock(left)} left`);
        ticking = setInterval(() => {
          left -= 1;
          ui.left(`${clock(Math.max(left, 0))} left`);
          if (left <= 0) close("time");
          if (!agent.isConnected()) close("dropped"); // the kit does not say so when a line goes dead
        }, 1000);
        const reason = await closed;
        return { reason, quiet: wasQuiet };
      } finally {
        open = false;
        clearInterval(ticking);
        if (agent) agent.stop().catch(() => {});
        ui.quiet(false);
        ui.level(0);
      }
    };

    let result = { reason: "failed", problem: "" };
    try {
      await mayUseMic().catch((error) => {
        throw new Error(micProblem(error));
      });
      start = await send("/api/live/start", { topic: topicId, creature: "wobble", language });
      ui.progress(start);
      if (over) throw new Error("");
      left = start.seconds;
      for (;;) {
        const { reason, quiet } = await talk();
        result = { reason, problem: "" };
        if (reason === "you" || reason === "time" || left < 10) break;
        // Sarvam or the network closed the line. You did not hang up, so you decide what happens.
        judge();
        const more = await ui.paused(quiet ? "It was quiet for a while, so the line closed." : "The line closed by itself.");
        if (!more) {
          result.reason = "you";
          break;
        }
        ui.state("connecting");
        hangUp = () => (over = true);
        const again = await send("/api/live/again", { lesson: start.lesson });
        if (over) {
          result.reason = "you";
          break;
        }
        start = { ...start, brief: again.brief };
        lines = [];
        theirs = "";
      }
    } catch (error) {
      result = { reason: agent ? "dropped" : "failed", problem: error.message };
    }
    over = true;
    ui.left("");
    if (!agent) return { ...result, lost };
    ui.state("thinking");
    judge(); // the last words
    await checking;
    return { ...result, lost };
  }

  return {
    live: true,
    done: run(),
    hangUp: () => {
      if (!agent) over = true;
      hangUp("you");
    },
    cutIn: () => polite?.cutIn(),
    mute(on) {
      muted = on;
      polite?.mute(on);
      if (agent) on ? agent.mute() : agent.unmute();
    },
  };
}

// The fallback. It uses the same routes as the other modes, so it works without a voice agent.
function turnCall(ui, { firstLine, turn, say, hush }) {
  let over = false;
  let clip = null;
  let talking = false;

  // Starting to talk also stops Wobble here, the way it does in a live call.
  const ear = makeEar();
  async function speakUntilCut(line) {
    ear.rest();
    talking = true;
    const watch = setInterval(() => {
      if (mic && ear.hear(mic.level(), 50, true).voice >= CERTAIN) hush();
    }, 50);
    await say(line);
    clearInterval(watch);
    talking = false;
  }

  async function run() {
    try {
      await openMic();
    } catch (error) {
      return { reason: "failed", problem: micProblem(error), lost: 0 };
    }
    let misses = 0;
    let result = { reason: "you", problem: "", lost: 0 };
    ui.wobble(firstLine);
    const meter = setInterval(() => ui.level(clip && mic ? Math.min(1, mic.level() * 9) : 0), 80);
    while (!over && mic) {
      ui.state("listening");
      let text;
      try {
        clip = listen({ handsFree: true, transcribe, onTick: () => {}, onQuiet: ui.quiet });
        text = await clip.text;
        misses = 0;
      } catch (error) {
        if (over) break;
        misses += 1;
        if (misses < 3) continue;
        result = { reason: "dropped", problem: error.message, lost: 0 };
        break;
      } finally {
        clip = null;
        ui.quiet(false);
      }
      ui.you(text);
      ui.state("thinking");
      try {
        const data = await turn(text);
        ui.progress(data);
        if (data.situation) {
          result = { reason: "ready", problem: "", lost: 0, data };
          break;
        }
        ui.wobble(data.line.text);
        if (over) break;
        ui.state("speaking");
        await speakUntilCut(data.line);
      } catch (error) {
        result = { reason: "dropped", problem: error.message, lost: 1, words: text };
        break;
      }
    }
    clearInterval(meter);
    ui.level(0);
    if (mic) mic.close();
    return result;
  }

  return {
    live: false,
    done: run(),
    hangUp() {
      over = true;
      if (clip) clip.cancel();
      hush();
    },
    cutIn: () => talking && hush(),
    finishTurn: () => clip?.finish(),
    mute(on) {
      if (mic) mic.stream.getTracks().forEach((track) => (track.enabled = !on));
    },
  };
}

// A soft two-note ring, made in the browser. stop() ends it.
function ring() {
  let context;
  try {
    context = new AudioContext();
  } catch {
    return () => {};
  }
  const chirp = () => {
    for (const [at, pitch] of [[0, 660], [0.18, 880], [0.5, 660], [0.68, 880]]) {
      const tone = context.createOscillator();
      const volume = context.createGain();
      tone.type = "sine";
      tone.frequency.value = pitch;
      const start = context.currentTime + at;
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(0.12, start + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      tone.connect(volume).connect(context.destination);
      tone.start(start);
      tone.stop(start + 0.18);
    }
  };
  chirp();
  const again = setInterval(chirp, 2200);
  return () => {
    clearInterval(again);
    if (context.state !== "closed") context.close();
  };
}
