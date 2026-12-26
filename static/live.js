// Two ways to call Wobble. Both take the same ui, so the call screen looks the same:
//   liveCall   a real two-way conversation through Sarvam Voice Agents
//   turnCall   you talk, pause, and Wobble answers a few seconds later
//
// ui.state(name)    connecting, listening, speaking, thinking
// ui.wobble(text)   what Wobble said          ui.you(text)   what you said
// ui.progress(data) the server's new verdicts ui.left(text)  time left
//
// Each returns a call with hangUp(), mute(on) and done, a promise with { reason, problem, lost }.

const mayUseMic = async () =>
  (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((track) => track.stop());

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

// The kit puts our server's answer inside its own error text.
const serverSaid = (error) => /"error":"([^"]+)"/.exec(error.message)?.[1];

async function openLine(start, on) {
  const { ConversationAgent, BrowserAudioInterface, InteractionType } = SarvamCall;
  const agent = new ConversationAgent({
    apiKey: "", // our server adds it
    baseUrl: "/api/live/connect/",
    customHeaders: { "X-Lesson": start.lesson },
    audioInterface: new BrowserAudioInterface(),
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
  let over = false;
  let muted = false;
  let hangUp;
  const ended = new Promise((done) => (hangUp = done));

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
    const on = {
      words(isMe, text) {
        if (!text || !text.trim()) return;
        if (isMe) {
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
        if (over) return;
        if (state === "speaking" || state === "listening") ui.state(state);
        if (state === "error") hangUp("dropped");
      },
      end: () => hangUp("ended"),
    };

    let ticking;
    let reason = "failed";
    let problem = "";
    try {
      await mayUseMic().catch((error) => {
        throw new Error(micProblem(error));
      });
      start = await send("/api/live/start", { topic: topicId, creature: "wobble", language });
      ui.progress(start);
      if (over) throw new Error("");
      agent = await openLine(start, on);
      if (muted) agent.mute();
      let left = start.seconds;
      ui.left(`${clock(left)} left`);
      ticking = setInterval(() => {
        left -= 1;
        ui.left(`${clock(Math.max(left, 0))} left`);
        if (left <= 0) hangUp("time");
        if (!agent.isConnected()) hangUp("dropped"); // the kit does not say so when a line goes dead
      }, 1000);
      reason = await ended;
    } catch (error) {
      problem = error.message;
    }
    over = true;
    clearInterval(ticking);
    if (agent) agent.stop().catch(() => {});
    ui.left("");
    if (!agent) return { reason, problem, lost };
    ui.state("thinking");
    judge(); // the last words
    await checking;
    return { reason, problem, lost };
  }

  return {
    live: true,
    done: run(),
    hangUp: () => {
      if (!agent) over = true;
      hangUp("you");
    },
    mute(on) {
      muted = on;
      if (agent) on ? agent.mute() : agent.unmute();
    },
  };
}

// The fallback. It uses the same routes as the other modes, so it works without a voice agent.
function turnCall(ui, { firstLine, turn, say }) {
  let over = false;
  let clip = null;
  let stopTalking = () => {};

  async function run() {
    try {
      await openMic();
    } catch (error) {
      return { reason: "failed", problem: micProblem(error), lost: 0 };
    }
    let misses = 0;
    let result = { reason: "you", problem: "", lost: 0 };
    ui.wobble(firstLine);
    while (!over && mic) {
      ui.state("listening");
      let text;
      try {
        clip = listen({ handsFree: true, transcribe, onTick: () => {} });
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
        await new Promise((done) => {
          stopTalking = done;
          say(data.line).then(done);
        });
      } catch (error) {
        result = { reason: "dropped", problem: error.message, lost: 1, words: text };
        break;
      }
    }
    if (mic) mic.close();
    return result;
  }

  return {
    live: false,
    done: run(),
    hangUp() {
      over = true;
      if (clip) clip.cancel();
      stopTalking();
    },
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
