// Demo only. Runs after the real scripts and swaps in a pretend mic, voice and live call.

const SAMPLES = {
  "sg-vs-nacl": {
    teach: "A security group is stateful. When a request comes in, the reply goes out on its own. A network ACL also lets the reply out by itself.",
    apply: "The network ACL is blocking the replies on the way out. I would add an outbound rule to the network ACL.",
    nacl_reply: "Ah, the network ACL is stateless, so it needs its own outbound rule for the reply.",
    level: "The security group sits on the instance, and the network ACL sits on the whole subnet.",
    rule_type: ["I would deny that IP in the security group.", "Oh right, only the network ACL can deny that address."],
    sg_memory: "The security group is stateful, it remembers the connection.",
    sg_reply: "The security group lets the reply go out on its own.",
  },
  "multiaz-vs-replica": {
    teach: "Multi-AZ is there for availability if a zone has an outage. A read replica takes the reads off the primary.",
    apply: "Multi-AZ helps with the outage. For the slow reports I would add a read replica.",
    standby_reads: "The standby cannot serve read traffic.",
    replication: "The standby gets data synchronously, and the replica is a little behind.",
    takeover: "The standby takes over by itself, but you have to promote the replica.",
    maz_purpose: "Multi-AZ is for availability.",
    rr_purpose: "The replica handles more reads.",
  },
  "roles-vs-keys": {
    teach: "An access key works until someone deletes it. A role gives temporary credentials.",
    apply: "First I deactivate the key. Then I attach a role, so there is no key in the code.",
    storage: "With a role there is nothing to store on the server.",
    attach: "You attach the role to the EC2 instance.",
    choice: "I would use a role for this app.",
    key_lifetime: "The key works until someone deletes it.",
    role_lifetime: "The role gives temporary credentials.",
  },
};
const told = {};
function sampleAnswer() {
  const set = SAMPLES[topic.id];
  if (stage === "apply") return set.apply;
  if (stage === "teach" && !(lesson && lesson.asked)) return set.teach;
  const options = [].concat(set[lesson.asked] || set.teach);
  const key = lesson.asked;
  const turn = (told[key] = (told[key] ?? -1) + 1);
  return options[Math.min(turn, options.length - 1)];
}

window.openMic = async () => {
  if (DEMO.problem === "mic") {
    DEMO.done();
    throw new DOMException("no", "NotAllowedError");
  }
  mic = { stream: { getTracks: () => [] }, level: () => 0.03 + Math.random() * 0.06, close: () => (mic = null) };
};
window.listen = ({ handsFree, onTick }) => {
  const started = Date.now();
  let settle;
  const text = new Promise((resolve, reject) => (settle = { resolve, reject }));
  const ticking = setInterval(() => onTick(Math.floor((Date.now() - started) / 1000)), 200);
  const stop = () => clearInterval(ticking);
  const finish = async () => {
    stop();
    settle.resolve(sampleAnswer());
  };
  const auto = setTimeout(finish, handsFree ? 2600 : 60000);
  return { text, finish: () => { clearTimeout(auto); return finish(); }, cancel: () => { clearTimeout(auto); stop(); settle.reject(new Error("cancelled")); } };
};

// Wobble's mouth moves, but there is no sound in the demo.
{
  const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src");
  Object.defineProperty(player, "src", {
    get() { return real.get.call(this); },
    set(url) {
      if (DEMO.problem === "voice") {
        DEMO.done();
        return real.set.call(this, "data:audio/wav;base64,AAAA");
      }
      const seconds = Math.min(4, 0.6 + Number(url.split("/t").pop() || 40) / 40);
      const size = Math.round(8000 * seconds);
      const bytes = new Uint8Array(44 + size).fill(128);
      const view = new DataView(bytes.buffer);
      const word = (at, text) => [...text].forEach((c, i) => (bytes[at + i] = c.charCodeAt(0)));
      word(0, "RIFF"); view.setUint32(4, 36 + size, true); word(8, "WAVEfmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
      view.setUint32(24, 8000, true); view.setUint32(28, 8000, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true); word(36, "data"); view.setUint32(40, size, true);
      real.set.call(this, URL.createObjectURL(new Blob([bytes], { type: "audio/wav" })));
    },
  });
}

// A scripted call that uses the same screen, the same folds and the same ending as a real one.
window.liveCall = (ui, { topicId }) => {
  let end;
  const pretend = { cutIn() {} };
  const over = new Promise((done) => (end = done));
  const done = (async () => {
    const { lesson: mine, progress } = DEMO.start(topicId);
    ui.progress(progress());
    let stopped = false;
    over.then(() => (stopped = true));
    let cut = () => {};
    pretend.cutIn = () => cut();
    const wait = (ms) => Promise.race([new Promise((r) => setTimeout(r, ms)), over, new Promise((r) => (cut = r))]);
    // The bars move the way they do when you talk.
    const meter = setInterval(() => ui.level(document.getElementById("handset").dataset.state === "listening" && talking ? 0.3 + Math.random() * 0.7 : 0), 90);
    over.then(() => clearInterval(meter));
    let talking = false;
    await wait(2400);
    if (DEMO.problem === "nocall") {
      DEMO.done();
      return { reason: "failed", problem: "The call did not connect. Try again, or talk in turns.", lost: 0 };
    }
    let left = 180;
    ui.left(`${clock(left)} left`);
    const ticking = setInterval(() => ui.left(`${clock(--left)} left`), 1000);
    const set = SAMPLES[topicId];
    const wobbleSays = async (text) => {
      if (stopped) return;
      ui.state("speaking");
      ui.wobble(text);
      await wait(1500 + text.length * 32);
    };
    const youSay = async (text) => {
      if (stopped) return;
      ui.state("listening");
      talking = true;
      await wait(2300);
      talking = false;
      if (stopped) return;
      ui.you(text);
      DEMO.merge(mine, DEMO.judge(mine.topic, mine.topic.points, text));
      ui.progress(progress());
      await wait(500);
    };
    await wobbleSays(`Hi, I am Wobble! Today you explain ${mine.topic.title} to me. Go on, start!`);
    await youSay(set.teach);
    if (DEMO.problem === "drop") {
      DEMO.done();
      if (!(await ui.paused("The line closed by itself."))) {
        clearInterval(ticking);
        return { reason: "you", problem: "", lost: 0 };
      }
      await wobbleSays(`I am back! Take your time. Where were we with ${mine.topic.title}?`);
    }
    if (DEMO.problem === "quiet") {
      DEMO.done();
      await wobbleSays("And what about the other one?");
      ui.state("listening");
      await wait(1500);
      ui.quiet(true);
      await wait(4500);
      ui.quiet(false);
      if (!stopped && !(await ui.paused("It was quiet for a while, so the line closed."))) {
        clearInterval(ticking);
        clearInterval(meter);
        return { reason: "you", problem: "", lost: 0 };
      }
      await wobbleSays(`I am back! Take your time. Where were we with ${mine.topic.title}?`);
    }
    const asked = [];
    while (!stopped) {
      const next = mine.now.find((r) => r.verdict === "misconception" && !asked.includes(r.id)) || mine.now.find((r) => r.verdict !== "correct" && !asked.includes(r.id));
      if (!next) break;
      asked.push(next.id);
      const point = mine.topic.points.find((p) => p.id === next.id);
      await wobbleSays(next.verdict === "misconception" ? `"${next.evidence}"? Wait, my brain is wobbling. Can you walk me through that?` : `Ooh. And what about this: ${point.label.replace(/[?.]$/, "")}?`);
      await youSay([].concat(set[next.id] || set.teach).at(-1));
      await wobbleSays("Oh! That clicked!");
    }
    await wobbleSays("I learned a lot. Hang up when you are ready, there is a real case waiting for you.");
    if (!stopped) ui.state("listening");
    await over;
    clearInterval(ticking);
    return { reason: "you", problem: "", lost: 0 };
  })();
  return Object.assign(pretend, { live: true, done, hangUp: () => end(), mute() {} });
};

// The strip above the page.
$("demo-problem").onchange = (event) => {
  DEMO.problem = event.target.value;
  $("demo-note").textContent = event.target.value ? "It happens the next time you answer, call or start." : "";
};
DEMO.done = () => {
  DEMO.problem = "";
  $("demo-problem").value = "";
  $("demo-note").textContent = "";
};
$("own").placeholder = "The demo only has the three lessons above";
