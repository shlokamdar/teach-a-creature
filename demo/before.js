// Demo only. A small stand-in for the server and the mic, so the real page runs without either.
// A word match replaces the AI here. It is only good enough for the three AWS lessons.
const DEMO = { problem: "" };

if (!navigator.mediaDevices) Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async () => ({ getTracks: () => [] }) } });
if (!window.MediaRecorder) window.MediaRecorder = class { static isTypeSupported() { return true; } };
if (!window.AudioContext) window.AudioContext = class {};

{
  const DATA = JSON.parse(document.getElementById("demo-data").textContent);
  const TOPICS = Object.fromEntries(DATA.topics.map((topic) => [topic.id, topic]));
  const lessons = {};
  let made = 0;

  // about: which of the two things the sentence has to be about. yes and no: what counts.
  const RULES = {
    sg_memory: { about: "a", yes: /stateful|remembers?\b[^.]*/i, no: /stateless|forgets?\b[^.]*/i },
    sg_reply: { about: "a", yes: /(repl(y|ies)|response|return)[^.,]*(automatic\w*|on its own|by itself|go(es)? out)/i, no: /needs?[^.]*outbound rule/i },
    nacl_reply: { about: "b", yes: /stateless|[^.,]*outbound[^.,]*rule/i, no: /stateful|[^.,]*(automatic\w*|on its own|by itself)/i },
    level: { yes: /[^.]*(instance|server)[^.]*subnet[^.]*/i },
    rule_type: { split: { a: /[^.,]*(deny|block)[^.,]*/i, b: /[^.,]*(deny|block)[^.,]*/i } },
    maz_purpose: { about: "a", yes: /(availab|fail ?over|outage|disaster)[^.,]*/i, no: /[^.,]*(faster|more reads|performance)/i },
    rr_purpose: { about: "b", yes: /[^.,]*(reads?\b|read-only|reports?)[^.,]*/i, no: /[^.,]*writes?[^.,]*/i },
    standby_reads: { about: "a", yes: /[^.,]*(can ?not|can't|does not|doesn't|no)[^.,]*(read|quer|serve)[^.,]*/i, no: /[^.,]*(reads? from|quer(y|ies))[^.,]*/i },
    replication: { yes: /[^.]*(\bsynchron|same time)[^.]*/i },
    takeover: { yes: /[^.]*(promot|take over|takes over)[^.]*/i },
    key_lifetime: { about: "b", yes: /[^.,]*(long|never expires?|does not expire|until)[^.,]*/i, no: /[^.,]*(expires?|temporary)[^.,]*/i },
    role_lifetime: { about: "a", yes: /[^.,]*(temporary|expires?|rotat|refresh)[^.,]*/i },
    storage: { about: "a", yes: /[^.,]*(no key|nothing|not store|no secret|don't store)[^.,]*/i, no: /[^.,]*store the key[^.,]*/i },
    attach: { about: "a", yes: /[^.,]*(attach|instance profile)[^.,]*/i },
    choice: { yes: /[^.]*(pick|choose|use|prefer)[^.]*role[^.]*/i, no: /[^.]*(pick|choose|prefer)[^.]*access key[^.]*/i },
    sc_cause: { yes: /[^.,]*(nacl|network acl)[^.,]*(block|repl|outbound|stateless)[^.,]*/i, no: /[^.,]*security group[^.,]*block[^.,]*/i },
    sc_fix: { yes: /[^.,]*outbound[^.,]*(nacl|network acl|rule)[^.,]*/i, no: /[^.,]*(open|change)[^.,]*security group[^.,]*/i },
    sc_outage: { yes: /[^.,]*(outage|zone|fail ?over)[^.,]*/i },
    sc_reports: { yes: /[^.,]*(read replica|reports?)[^.,]*/i },
    sc_now: { yes: /[^.,]*(deactivate|revoke|disable|rotate|delete the key)[^.,]*/i, no: /[^.,]*(private|delete the file)[^.,]*/i },
    sc_later: { yes: /[^.,]*role[^.,]*/i },
  };
  const NAMES = {
    "sg-vs-nacl": [/security groups?|\bsg\b/i, /nacls?|network acls?/i],
    "multiaz-vs-replica": [/multi-?az|standby/i, /replicas?/i],
    "roles-vs-keys": [/\broles?\b/i, /access keys?|\bkeys?\b/i],
  };

  function judge(topic, points, words) {
    let subject = "";
    const parts = words.split(/(?<=[.!?])\s+|,\s+(?=and|but|so)/).map((text) => {
      const [a, b] = NAMES[topic.id].map((name) => name.test(text));
      if (a !== b) subject = a ? "a" : "b";
      return { text, subject: a && b ? "both" : subject };
    });
    return points.map((point) => {
      const rule = RULES[point.id] || {};
      const found = (verdict, match) => ({ id: point.id, label: point.label, verdict, evidence: match[0].trim().replace(/[.!?]$/, "") });
      const read = rule.about || rule.split ? parts : [{ text: words, subject: "" }]; // some ideas need the whole answer
      for (const { text, subject: about } of read) {
        if (rule.split) {
          const match = rule.split.b.exec(text);
          if (match && about === "b") return found("correct", match);
          if (match && about === "a" && !/only|not|n't|cannot/i.test(text)) return found("misconception", match);
          continue;
        }
        if (rule.about && about !== rule.about && about !== "both") continue;
        const yes = rule.yes && rule.yes.exec(text);
        const no = rule.no && rule.no.exec(text);
        if (yes) return found("correct", yes);
        if (no) return found("misconception", no);
      }
      return { id: point.id, label: point.label, verdict: "missing", evidence: null };
    });
  }

  const line = (text, reaction = "") => ({ text, reaction, language: "en", voice: `t${text.length}` });
  const W = DATA.reactions;
  const right = (lesson) => lesson.now.filter((r) => r.verdict === "correct").length;
  const progress = (lesson, asked = null) => ({ lesson: lesson.id, results: lesson.now, asked, questions: lesson.asked.length, came_across: right(lesson),
    needed: lesson.now.length - 1, open_mistakes: lesson.now.filter((r) => r.verdict === "misconception").length });
  const situation = (topic, code = "en") => ({ text: topic.scenario.text[code || "en"], language: code || "en", english: null, voice: "t160" });

  function gap(lesson) {
    if (lesson.asked.length >= (lesson.mode === "interview" ? 1 : 6)) return null;
    let gaps = lesson.now.filter((r) => r.verdict !== "correct");
    if (lesson.asked.length && right(lesson) >= lesson.now.length - 1) gaps = gaps.filter((r) => r.verdict === "misconception");
    for (const times of [0, 1])
      for (const verdict of ["misconception", "unclear", "missing"]) {
        const next = gaps.find((r) => r.verdict === verdict && lesson.asked.filter((id) => id === r.id).length === times);
        if (next) return next;
      }
    return null;
  }
  function ask(lesson, next) {
    const again = lesson.asked.includes(next.id) || next.verdict === "unclear";
    lesson.asked.push(next.id);
    const quote = next.verdict === "misconception" && !again && next.evidence.split(" ").length <= 14 ? `I heard, "${next.evidence}". ` : "";
    return `${quote}${again ? `${DATA.openings.again.en} ` : ""}${DATA.questions[lesson.topic.id][next.id].wobble}`;
  }
  function start(topic, results, mode) {
    const lesson = { id: `demo${++made}`, topic, first: results, now: results, asked: [], hints: {}, helped: [], mode };
    lessons[lesson.id] = lesson;
    return lesson;
  }
  const nothing = (topic) => topic.points.map((p) => ({ id: p.id, label: p.label, verdict: "missing", evidence: null }));
  const facts = (points) => Object.fromEntries(points.map((p) => [p.id, { fact: p.learn || p.fact, sources: p.sources }]));
  const summary = (lesson) => ({ first: lesson.first, now: lesson.now, questions: lesson.asked.length, asked: [...new Set(lesson.asked)], live: !!lesson.live,
    helped: lesson.helped.filter((id) => lesson.now.find((r) => r.id === id).verdict === "correct") });

  function after(lesson, reaction) {
    const next = gap(lesson);
    const question = next && ask(lesson, next);
    if (question) return { ...progress(lesson, next.id), line: line(`${reaction ? `${reaction} ` : ""}${question}`, reaction), situation: null };
    const lead = W.lead.en;
    return { ...progress(lesson), line: reaction ? line(`${reaction} ${lead}`, reaction) : line(lead, lead), situation: situation(lesson.topic) };
  }
  DEMO.merge = (lesson, results) => {
    lesson.now = lesson.now.map((old, i) => (["correct", "misconception"].includes(results[i].verdict) && !(old.verdict === "correct" && results[i].verdict === "correct") ? results[i] : old));
  };
  DEMO.lesson = (id) => lessons[id];
  DEMO.judge = judge;
  DEMO.start = (topicId) => {
    const lesson = start(TOPICS[topicId], nothing(TOPICS[topicId]), "warmup");
    lesson.live = true;
    return { lesson, progress: () => progress(lesson) };
  };

  const ROUTES = {
    "/api/content": () => ({ live: ["wobble"], creatures: [], topics: DATA.topics.map(({ id, title, prompt, sides, points }) => ({ id, title, prompt, sides, made_by_ai: false,
      points: points.map((p) => ({ id: p.id, label: p.label, short: p.short, side: p.side })) })) }),
    "/api/lesson": () => ({ error: "This demo only knows the three AWS lessons. The real app writes a lesson about any topic.", code: 502 }),
    "/api/teach": ({ topic: id, words, mode: picked }) => {
      const topic = TOPICS[id];
      const results = judge(topic, topic.points, words);
      const lesson = start(topic, results, picked);
      if (results.every((r) => r.verdict === "missing"))
        return { ...progress(lesson), line: line(`I did not hear anything about ${topic.title}. Did you pick the right topic?`), situation: null };
      if (DEMO.problem === "unsure") {
        lesson.now = lesson.now.map((r) => (r.verdict === "missing" ? { ...r, verdict: "unclear" } : r));
        DEMO.done();
      }
      return after(lesson, "");
    },
    "/api/answer": ({ lesson: id, words }) => {
      const lesson = lessons[id];
      const asked = lesson.asked.at(-1);
      const point = lesson.topic.points.find((p) => p.id === asked);
      const named = NAMES[lesson.topic.id].some((name) => name.test(words));
      const hint = named || point.side === "both" ? words : `${lesson.topic.sides[point.side === "a" ? 0 : 1]}: ${words}`;
      const results = judge(lesson.topic, lesson.topic.points, hint).map((r) => ({ ...r, evidence: r.evidence && r.evidence.replace(/^.*?: /, "") }));
      DEMO.merge(lesson, results);
      const got = results.find((r) => r.id === asked).verdict === "correct";
      const options = lesson.mode === "interview" ? W.noted : got ? W.got_it : W.stuck;
      return { ...after(lesson, options[(lesson.asked.length - 1) % options.length].en), got_it: lesson.mode === "interview" ? null : got };
    },
    "/api/hint": ({ lesson: id }) => {
      const lesson = lessons[id];
      const asked = lesson.asked.at(-1);
      const told = !!lesson.hints[asked];
      lesson.hints[asked] = true;
      if (told && !lesson.helped.includes(asked)) lesson.helped.push(asked);
      const point = lesson.topic.points.find((p) => p.id === asked);
      return { told, line: line(told ? `${DATA.openings.tell.en} ${point.learn || point.fact}` : `${DATA.openings.hint.en} ${DATA.questions[lesson.topic.id][asked].duck}`) };
    },
    "/api/skip": ({ lesson: id }) => {
      const lesson = lessons[id];
      lesson.asked.pop();
      return { ...progress(lesson), line: line(W.lead.en, W.lead.en), situation: situation(lesson.topic) };
    },
    "/api/situation": ({ topic: id, language: code }) => {
      const lesson = start(TOPICS[id], nothing(TOPICS[id]), "pressure");
      return { ...progress(lesson), line: null, situation: situation(TOPICS[id], code) };
    },
    "/api/apply": ({ lesson: id, words }) => {
      const lesson = lessons[id];
      const results = judge(lesson.topic, lesson.topic.scenario.points, words);
      const text = (results.every((r) => r.verdict === "correct") ? W.solved : W.revise).en;
      return { results, line: line(text, text), revision: facts([...lesson.topic.points, ...lesson.topic.scenario.points]), ...summary(lesson) };
    },
    "/api/finish": ({ lesson: id }) => ({ results: [], line: null, revision: facts(lessons[id].topic.points), ...summary(lessons[id]) }),
    "/api/retry": ({ lesson: id }) => {
      const old = lessons[id];
      const lesson = start(old.topic, old.now, "warmup");
      return after(lesson, "");
    },
    "/api/live/end": ({ lesson: id }) => {
      const lesson = lessons[id];
      return { ...progress(lesson), helped: [], line: line(W.lead.en, W.lead.en), situation: situation(lesson.topic) };
    },
  };

  const reply = (body, status = 200) => ({ ok: status === 200, status, json: async () => structuredClone(body) });
  window.fetch = async (path, options) => {
    const problem = path === "/api/content" ? "" : DEMO.problem;
    await new Promise((done) => setTimeout(done, path === "/api/content" ? 0 : problem === "slow" ? 11000 : 900));
    if (problem === "slow") DEMO.done();
    if (problem === "offline") {
      DEMO.done();
      throw new TypeError("offline");
    }
    if (problem === "credits") {
      DEMO.done();
      return reply({ error: "The Sarvam credits have run out." }, 502);
    }
    const body = ROUTES[path](options ? JSON.parse(options.body) : {});
    return body.error ? reply({ error: body.error }, body.code) : reply(body);
  };
}
