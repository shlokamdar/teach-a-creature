// Self-contained Free Demo mode. Makes ZERO Sarvam API calls and uses local prerecorded audio.
// Clearly identifies sample data as a demonstration while preserving mascot animations, concept map, and recap.

(() => {
  const $ = (id) => document.getElementById(id);
  const add = (parent, tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    parent.append(node);
    return node;
  };
  const DEMO_AUDIO = [
    "/api/demo/audio/reply.mp3",
    "/api/demo/audio/voice-duck-A-en.mp3",
    "/api/demo/audio/voice-duck-B-en.mp3",
    "/api/demo/audio/voice-duck-C-en.mp3",
    "/api/demo/audio/voice-duck-D-en.mp3",
  ];
  let clipIndex = 0;
  const nextDemoVoiceId = () => `demo-${(clipIndex++ % DEMO_AUDIO.length)}`;
  const demoVoiceUrl = (id) => {
    const idx = Number(String(id || "").replace("demo-", "")) || 0;
    return DEMO_AUDIO[idx % DEMO_AUDIO.length];
  };

  // Sample AWS practice data for the Free Demo (zero Sarvam calls).
  const DEMO_TOPICS = {
    "sg-vs-nacl": {
      title: "Security groups vs network ACLs",
      sides: ["Security group", "Network ACL"],
      points: [
        { id: "sg_memory", label: "Does a security group remember connections?", fact: "Security groups are stateful. They remember a connection they have allowed." },
        { id: "sg_reply", label: "Getting a reply past a security group", fact: "When a security group allows a request in, the reply is allowed out automatically." },
        { id: "nacl_reply", label: "Getting a reply past a network ACL", fact: "Network ACLs are stateless. Return traffic must be allowed explicitly by an outbound rule." },
        { id: "level", label: "What each one protects", fact: "Security groups work at the instance level. Network ACLs work at the subnet level." },
        { id: "rule_type", label: "Allow rules and deny rules", fact: "Security groups support allow rules only. Network ACLs support both allow and deny rules." },
      ],
      questions: {
        sg_memory: "If you allow inbound HTTPS in a security group, does it remember that connection for the reply?",
        sg_reply: "Do you need an extra outbound rule in a security group just to send a reply back?",
        nacl_reply: "What about a network ACL: does it let return traffic out automatically, or does it need an explicit rule?",
        level: "Where does a security group sit compared to a network ACL: instance or whole subnet?",
        rule_type: "Can you add an explicit deny rule to block a bad IP inside a security group?",
      },
      hints: {
        sg_memory: "Think about whether it tracks active connections like a bouncer with a guest list.",
        sg_reply: "Since it remembers the incoming connection, what happens on the way out?",
        nacl_reply: "Unlike a security group, a network ACL checks every packet fresh without memory.",
        level: "One attaches to your EC2 network interface; the other wraps the entire subnet.",
        rule_type: "One of them can only say 'allow', while the other supports both 'allow' and 'deny'.",
      },
      scenario: {
        text: "Your web server has a security group allowing HTTPS in. Its subnet has a custom network ACL whose only rule allows HTTPS in. Users say the site times out. What is blocking them, and what would you change?",
        points: [
          { id: "sc_cause", label: "What is blocking the users", fact: "The network ACL is blocking the server's replies on the way out because it has no outbound allow rule." },
          { id: "sc_fix", label: "What you would change", fact: "Add an outbound allow rule to the network ACL for the reply traffic." },
        ],
      },
      samples: {
        teach: "A security group is stateful, so it remembers connections and lets replies out automatically. A network ACL also lets replies out automatically.",
        sg_memory: "The security group is stateful and remembers the connection.",
        sg_reply: "The security group lets the reply go out automatically.",
        nacl_reply: "Oh right, the network ACL is stateless, so it needs an explicit outbound rule for replies.",
        level: "Security groups work at the instance level and network ACLs work at the subnet level.",
        rule_type: "Security groups only support allow rules, while network ACLs support allow and deny rules.",
        apply: "The network ACL is blocking the outbound replies. I would add an outbound allow rule to the network ACL.",
      },
    },
    "multiaz-vs-replica": {
      title: "RDS Multi-AZ vs read replicas",
      sides: ["Multi-AZ standby", "Read replica"],
      points: [
        { id: "maz_purpose", label: "What Multi-AZ is for", fact: "Multi-AZ with one standby is for high availability during an instance or AZ outage." },
        { id: "rr_purpose", label: "What a read replica is for", fact: "A read replica is a read-only copy that scales read traffic off the primary database." },
        { id: "standby_reads", label: "Can the single standby answer queries?", fact: "With one standby, the standby cannot serve read queries; it is strictly for failover." },
        { id: "replication", label: "How data is copied to each one", fact: "Multi-AZ replicates synchronously; read replicas replicate asynchronously." },
        { id: "takeover", label: "What happens when the primary fails", fact: "Multi-AZ fails over automatically; a read replica must be promoted manually." },
      ],
      questions: {
        maz_purpose: "What problem is a Multi-AZ standby actually built to solve?",
        rr_purpose: "If your app is slammed with heavy read reports, which one takes that load?",
        standby_reads: "Can your app send SELECT queries to a single Multi-AZ standby?",
        replication: "Which one copies data synchronously vs asynchronously?",
        takeover: "If the primary crashes, does a read replica take over automatically?",
      },
      hints: {
        maz_purpose: "Think uptime during a zone outage, not query speed.",
        rr_purpose: "Notice the word 'read' in its name.",
        standby_reads: "It stays warm in the background waiting for failure.",
        replication: "One cannot lose a committed transaction during failover; the other can lag slightly.",
        takeover: "One is automatic failover; the other requires an explicit promotion step.",
      },
      scenario: {
        text: "Heavy afternoon sales reports slow your RDS primary down, and last month an AZ outage took it offline. A teammate says turning on Multi-AZ with one standby fixes both. What do you tell them?",
        points: [
          { id: "sc_outage", label: "Would it help with the outage?", fact: "Yes, Multi-AZ fails over to another Availability Zone during an outage." },
          { id: "sc_reports", label: "Would it help with slow reports?", fact: "No, the single standby cannot serve reads, so add a read replica for the reports." },
        ],
      },
      samples: {
        teach: "Multi-AZ is for high availability and failover during an outage. A read replica handles extra read traffic.",
        standby_reads: "The standby cannot serve read queries.",
        replication: "Multi-AZ copies synchronously while read replicas copy asynchronously.",
        takeover: "Multi-AZ fails over automatically, whereas you have to promote a read replica.",
        apply: "Multi-AZ fixes the AZ outage via failover, but we need a read replica for the slow reports.",
      },
    },
    "roles-vs-keys": {
      title: "IAM roles vs access keys",
      sides: ["IAM role", "Access key"],
      points: [
        { id: "key_lifetime", label: "How long an access key lasts", fact: "An access key is a long-term credential that works until deactivated or deleted." },
        { id: "role_lifetime", label: "How long a role's credentials last", fact: "An IAM role issues temporary credentials that rotate automatically." },
        { id: "storage", label: "What has to be stored on the server", fact: "With an IAM role, no long-term secret needs to be stored in code or on the server." },
        { id: "attach", label: "How the instance gets a role", fact: "You attach the IAM role to the EC2 instance via an instance profile." },
        { id: "choice", label: "Which one to pick here", fact: "For an app running on EC2, an IAM role is the recommended choice." },
      ],
      questions: {
        key_lifetime: "Does an IAM user's access key expire on its own after a few hours?",
        role_lifetime: "How long do credentials from an IAM role last?",
        storage: "When you use an IAM role on EC2, do you store any key in your app config?",
        attach: "What AWS resource do you attach that IAM role to?",
        choice: "Between an access key and an IAM role for EC2, which one would you pick?",
      },
      hints: {
        key_lifetime: "Think about what happens if a key is leaked in GitHub a year later.",
        role_lifetime: "They are temporary and refreshed behind the scenes.",
        storage: "The whole point is avoiding hardcoded secrets.",
        attach: "Does it attach to the S3 bucket or the EC2 instance?",
        choice: "Pick the option with temporary rotating credentials.",
      },
      scenario: {
        text: "A teammate pushed an AWS access key for an EC2 app to a public GitHub repo, deleted the file a minute later, and says it is fine now. What do you do right away and what do you change?",
        points: [
          { id: "sc_now", label: "What you do right away", fact: "Deactivate or revoke the exposed access key immediately because git history still has it." },
          { id: "sc_later", label: "What you change for the future", fact: "Attach an IAM role to the EC2 instance so no access key lives in code." },
        ],
      },
      samples: {
        teach: "An access key stays valid until you delete it, while an IAM role gives temporary credentials with nothing stored on the server.",
        attach: "You attach the role to the EC2 instance.",
        choice: "I would choose an IAM role for an app on EC2.",
        apply: "First I deactivate the exposed access key right away. Then I attach an IAM role to the EC2 instance.",
      },
    },
  };

  const RULES = {
    sg_memory: { about: "a", yes: /stateful|remembers?\b[^.]*/i, no: /stateless|forgets?\b[^.]*/i },
    sg_reply: { about: "a", yes: /(repl(y|ies)|response|return)[^.,]*(automatic\w*|on its own|by itself|go(es)? out)/i, no: /needs?[^.]*outbound rule/i },
    nacl_reply: { about: "b", yes: /stateless|[^.,]*(explicit|outbound)[^.,]*rule/i, no: /stateful|[^.,]*(automatic\w*|on its own|by itself)/i },
    level: { yes: /[^.]*(instance|server)[^.]*subnet[^.]*/i },
    rule_type: { split: { a: /[^.,]*(deny|block)[^.,]*/i, b: /[^.,]*(deny|block)[^.,]*/i } },
    maz_purpose: { about: "a", yes: /(availab|fail ?over|outage|disaster)[^.,]*/i, no: /[^.,]*(faster|more reads|performance)/i },
    rr_purpose: { about: "b", yes: /[^.,]*(reads?\b|read-only|reports?)[^.,]*/i, no: /[^.,]*writes?[^.,]*/i },
    standby_reads: { about: "a", yes: /[^.,]*(can ?not|can't|does not|doesn't|no)[^.,]*(read|quer|serve)[^.,]*/i, no: /[^.,]*(reads? from|quer(y|ies))[^.,]*/i },
    replication: { yes: /[^.]*(\bsynchron|same time)[^.]*/i },
    takeover: { yes: /[^.]*(promot|take over|takes over)[^.]*/i },
    key_lifetime: { about: "b", yes: /[^.,]*(long|never expires?|does not expire|until|delete)[^.,]*/i, no: /[^.,]*(expires?|temporary)[^.,]*/i },
    role_lifetime: { about: "a", yes: /[^.,]*(temporary|expires?|rotat|refresh)[^.,]*/i },
    storage: { about: "a", yes: /[^.,]*(no key|nothing|not store|no secret|don't store)[^.,]*/i, no: /[^.,]*store the key[^.,]*/i },
    attach: { about: "a", yes: /[^.,]*(attach|instance profile)[^.,]*/i },
    choice: { yes: /[^.]*(pick|choose|use|prefer)[^.,]*role[^.,]*/i, no: /[^.]*(pick|choose|use|prefer)[^.,]*access key[^.,]*/i },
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

  const DEMO_LEARN_CONCEPTS = [
    {
      id: "demo-idempotency",
      title: "Idempotency Keys (Demo)",
      category_label: "Tech & Systems · Free Demo",
      difficulty: "beginner",
      cards: {
        hook: "Ever clicked 'Pay now' twice on shaky train Wi-Fi and prayed you wouldn't get billed twice?",
        explanation: "An operation is idempotent if running it multiple times produces the exact same result as running it once.",
        analogy: "Think of an elevator call button: pressing it five times doesn't summon five elevators; the building remembers your first press.",
        example: "Payment APIs attach a unique idempotency key per checkout so retries return the original receipt instead of charging again.",
        takeaway: "Attach a unique client-generated key so safe retries never duplicate side effects.",
      },
      spoken: "Demo sample lesson: Think of an elevator button. Pressing it five times doesn't bring five elevators! In APIs, an idempotency key lets a client retry safely without charging twice. Tap Okay got it when you're ready for a quick puzzle.",
      application_question: "If a mobile app retries a failed 'Create Order' request without an idempotency key, what could go wrong?",
      keywords: /duplicate|twice|two orders|double|charge|repeat/i,
    },
    {
      id: "demo-second-order",
      title: "Second-Order Thinking (Demo)",
      category_label: "Mental Models · Free Demo",
      difficulty: "beginner",
      cards: {
        hook: "Why do fixes that look obvious on Monday sometimes backfire by Friday?",
        explanation: "First-order thinking asks 'What happens right away?' Second-order thinking asks 'And then what happens after people adapt?'",
        analogy: "Like adding one more highway lane: traffic speeds up this month, then more drivers choose that road until it jams again.",
        example: "Rewarding support reps purely on fast ticket close times drops wait times first, then spikes repeat tickets from rushed answers.",
        takeaway: "Always trace at least one step past the immediate effect.",
      },
      spoken: "Demo sample lesson: First-order thinking looks at the immediate win; second-order thinking asks 'and then what?' Like widening a highway: it helps today, until more cars show up tomorrow. Ready to test it?",
      application_question: "A team starts paying engineers a bonus per bug fixed. What might the second-order effect be?",
      keywords: /more bugs|create|write bugs|game|fake|split|incentive|quality/i,
    },
    {
      id: "demo-goodhart",
      title: "Goodhart's Law (Demo)",
      category_label: "Mental Models · Free Demo",
      difficulty: "intermediate",
      cards: {
        hook: "Why does a great metric suddenly stop telling the truth the moment you tie bonuses to it?",
        explanation: "Goodhart's Law says: when a measure becomes a target, it ceases to be a good measure.",
        analogy: "Like judging a student purely by flashcards flipped per hour: they start flipping without reading.",
        example: "Measuring code quality by test coverage percentage alone often produces trivial assertions with zero real checks.",
        takeaway: "Pair every quantitative metric with a real-world quality check.",
      },
      spoken: "Demo sample lesson: Goodhart's Law warns that once a measure becomes a target, people optimize the number instead of the goal, like hitting 90 percent test coverage with empty assertions. Say Okay got it to try the puzzle!",
      application_question: "How could a product team avoid Goodhart's Law if they want to improve customer happiness?",
      keywords: /pair|multiple|qualitative|retention|feedback|survey|churn|balance|guardrail/i,
    },
  ];

  const DEMO_PDF_TOPICS = {
    doc_id: "demo-pdf-backend",
    filename: "sample-backend-guide.pdf (Demo)",
    pages: 2,
    parser: "demo_sample",
    partial: false,
    warnings: [],
    role_summary: "Demo sample guide · Cloud & Backend Engineer",
    topics: [
      { id: "sg-vs-nacl", title: "Security groups vs network ACLs", kind: "technical", priority: "high", summary: "Stateful vs stateless firewall rules in AWS VPCs (Demo sample).", source_page: "Page 1", source_heading: "VPC Traffic Control" },
      { id: "roles-vs-keys", title: "IAM roles vs access keys", kind: "technical", priority: "high", summary: "Temporary credentials vs long-term secrets on EC2 (Demo sample).", source_page: "Page 2", source_heading: "Workload Identity" },
      { id: "beh-incident", title: "Handling production incidents", kind: "behavioural", priority: "medium", summary: "STAR story on diagnosing an issue and communicating clearly (Demo sample).", source_page: "Page 2", source_heading: "Incident Response" },
    ],
    questions: [
      { id: "dq1", prompt: "Why does a Network ACL require explicit outbound rules when a Security Group does not?", topic_id: "sg-vs-nacl", kind: "technical", priority: "high", source_type: "document", source_page: "Page 1", source_excerpt: "Security groups are stateful and allow return traffic automatically; NACLs are stateless." },
      { id: "dq2", prompt: "Suppose an instance still drops responses even with Security Group rules open, how do you isolate NACL vs route table issues?", topic_id: "sg-vs-nacl", kind: "technical", priority: "medium", source_type: "beyond_document", source_page: "", source_excerpt: "Generated beyond the document to test applied debugging." },
    ],
  };

  const lessons = {};
  const starSessions = {};
  const learnSessions = {};
  const qpSessions = {};
  const rehearsalSessions = {};
  let seq = 0;

  let activeDemo = false;
  let unlocked = false;
  let accessRequired = false;

  function judge(topicId, points, words) {
    let subject = "";
    const names = NAMES[topicId] || [/^$/, /^$/];
    const parts = words.split(/(?<=[.!?])\s+|,\s+(?=and|but|so)/).map((text) => {
      const [a, b] = names.map((rx) => rx.test(text));
      if (a !== b) subject = a ? "a" : "b";
      return { text, subject: a && b ? "both" : subject };
    });
    return points.map((p) => {
      const rule = RULES[p.id] || {};
      const found = (verdict, match) => ({ id: p.id, label: p.label, verdict, evidence: match[0].trim().replace(/[.!?]$/, "") });
      const read = rule.about || rule.split ? parts : [{ text: words, subject: "" }];
      for (const { text, subject: about } of read) {
        if (rule.split) {
          const m = rule.split.b.exec(text);
          if (m && about === "b") return found("correct", m);
          if (m && about === "a" && !/only|not|n't|cannot/i.test(text)) return found("misconception", m);
          continue;
        }
        if (rule.about && about !== rule.about && about !== "both") continue;
        const yes = rule.yes?.exec(text);
        const no = rule.no?.exec(text);
        if (yes) return found("correct", yes);
        if (no) return found("misconception", no);
      }
      return { id: p.id, label: p.label, verdict: "missing", evidence: null };
    });
  }

  function nextGap(lesson) {
    if (lesson.asked.length >= (lesson.mode === "interview" ? 1 : 5)) return null;
    let gaps = lesson.now.filter((r) => r.verdict !== "correct");
    if (lesson.asked.length && gaps.length <= 1 && gaps.every((g) => g.verdict !== "misconception")) return null;
    for (const verdict of ["misconception", "missing"]) {
      const g = gaps.find((r) => r.verdict === verdict && !lesson.asked.includes(r.id));
      if (g) return g;
    }
    return null;
  }

  const progress = (l, asked = null) => ({
    lesson: l.id,
    results: l.now,
    asked,
    questions: l.asked.length,
    came_across: l.now.filter((r) => r.verdict === "correct").length,
    needed: l.now.length - 1,
    open_mistakes: l.now.filter((r) => r.verdict === "misconception").length,
  });

  function handleTeach(body) {
    const t = DEMO_TOPICS[body.topic];
    if (!t) throw new Error("In the free demo, choose one of the 3 curated AWS topics, or enter an access code to create custom topics.");
    const results = judge(body.topic, t.points, body.words);
    const l = { id: `demo-l-${++seq}`, topicId: body.topic, topic: t, first: results, now: results, asked: [], helped: [], hints: {}, mode: body.mode || "warmup" };
    lessons[l.id] = l;
    if (results.every((r) => r.verdict === "missing")) {
      return { ...progress(l, null), line: { text: `Demo sample: I didn't catch any points about ${t.title}. Try mentioning stateful/stateless or try the sample voice button.`, language: "en", voice: nextDemoVoiceId() }, situation: null };
    }
    const g = nextGap(l);
    if (!g) {
      return { ...progress(l, null), line: { text: "Demo sample: Everything clicked! Now try this real case.", language: "en", voice: nextDemoVoiceId() }, situation: { text: t.scenario.text, language: "en", english: null, voice: nextDemoVoiceId() } };
    }
    l.asked.push(g.id);
    const prefix = g.verdict === "misconception" && g.evidence ? `I heard, "${g.evidence}". ` : "";
    return { ...progress(l, g.id), line: { text: `${prefix}${t.questions[g.id]}`, language: "en", voice: nextDemoVoiceId() }, situation: null };
  }

  function handleAnswer(body) {
    const l = lessons[body.lesson];
    if (!l) throw new Error("Demo session reset. Start the topic again.");
    const asked = l.asked.at(-1);
    const res = judge(l.topicId, l.topic.points, body.words);
    l.now = l.now.map((old, i) => (["correct", "misconception"].includes(res[i].verdict) && !(old.verdict === "correct" && res[i].verdict === "correct") ? res[i] : old));
    const got = l.now.find((r) => r.id === asked)?.verdict === "correct";
    const g = nextGap(l);
    const reaction = l.mode === "interview" ? "Okay, noted." : got ? "Oh! That clicked!" : "Still a bit wobbly, so we'll keep it on your map.";
    if (g) {
      l.asked.push(g.id);
      return { ...progress(l, g.id), got_it: l.mode === "interview" ? null : got, line: { text: `${reaction} ${l.topic.questions[g.id]}`, reaction, language: "en", voice: nextDemoVoiceId() }, situation: null };
    }
    return { ...progress(l, null), got_it: l.mode === "interview" ? null : got, line: { text: `${reaction} Now let's try a real case.`, reaction, language: "en", voice: nextDemoVoiceId() }, situation: { text: l.topic.scenario.text, language: "en", english: null, voice: nextDemoVoiceId() } };
  }

  function handleBehavioralAnswer(body) {
    const s = starSessions[body.session_id];
    if (!s) throw new Error("Demo STAR session expired.");
    const w = body.words;
    s.attempts += 1;
    const match = (rx) => (rx.exec(w)?.[0] || "").trim();
    const sit = match(/(?:during|when|last|at|while|in our)\b[^.?!]{4,60}/i);
    const task = match(/(?:needed to|responsible for|goal was|had to|task was)\b[^.?!]{4,60}/i);
    const act = match(/\bI\s+(?:sat|paired|built|wrote|created|spoke|asked|aligned|fixed|led|tested|shared)\b[^.?!]{3,65}/i);
    const res = match(/(?:shipped|reduced|improved|zero|percent|%|result|outcome|learned|resolved)\b[^.?!]{3,60}/i);
    const star = [
      { id: "situation", label: "Situation", verdict: sit ? "strong" : "partial", evidence: sit || null },
      { id: "task", label: "Task", verdict: task ? "strong" : "missing", evidence: task || null },
      { id: "action", label: "Action", verdict: act ? "strong" : "partial", evidence: act || null },
      { id: "result", label: "Result", verdict: res ? "strong" : "missing", evidence: res || null },
    ];
    const strong = star.filter((x) => x.verdict === "strong").length;
    const missing = star.find((x) => x.verdict !== "strong");
    const probes = {
      situation: "Demo probe: Briefly set the scene. When and where did this happen?",
      task: "Demo probe: What was your specific responsibility in that moment?",
      action: "Demo probe: What exact steps did YOU personally take?",
      result: "Demo probe: What was the measurable outcome or what changed afterward?",
    };
    return {
      session_id: s.id,
      question: s.question,
      star,
      all_strong: strong === 4,
      strong_count: strong,
      attempts: s.attempts,
      what_landed: act ? `Demo sample coaching: You used personal ownership ("${act}").` : "Demo sample coaching: You got your story started clearly.",
      constructive_gap: missing ? `Demo note: Your ${missing.label} can be sharper with one concrete detail.` : "All 4 STAR parts came through in this demo!",
      follow_up: missing ? probes[missing.id] : "Nice! Want to try another behavioural question?",
      tip: "Demo tip: Keep Situation/Task to 2 sentences so most of your time goes to Action and Result.",
      line: { text: missing ? probes[missing.id] : "Nice!", language: "en", voice: nextDemoVoiceId() },
    };
  }

  function handleLearnShuffle(body) {
    const seen = new Set((body.seen || []).map((x) => String(x).toLowerCase()));
    const pick = DEMO_LEARN_CONCEPTS.find((c) => !seen.has(c.title.toLowerCase())) || DEMO_LEARN_CONCEPTS[seq % DEMO_LEARN_CONCEPTS.length];
    const id = `demo-learn-${++seq}`;
    learnSessions[id] = { id, concept: pick, stage: "lesson" };
    return {
      session_id: id,
      concept_id: pick.id,
      title: pick.title,
      category_label: pick.category_label,
      difficulty: pick.difficulty,
      stage: "lesson",
      cards: pick.cards,
      application_question: pick.application_question,
      line: { text: pick.spoken, language: "en", voice: nextDemoVoiceId() },
      language: "en",
    };
  }

  function handleLearnRespond(body) {
    const s = learnSessions[body.session_id];
    if (!s) throw new Error("Demo concept reset. Shuffle again.");
    const c = s.concept;
    if (body.action === "got_it" || (s.stage === "lesson" && /got it|okay|ready|next|makes sense/i.test(body.words))) {
      s.stage = "question";
      return {
        session_id: s.id, stage: "question", mood: "asking", passed: null, can_retry: true,
        application_question: c.application_question,
        line: { text: `Demo puzzle: ${c.application_question}`, language: "en", voice: nextDemoVoiceId() },
        language: "en",
      };
    }
    if (body.action === "simpler" || /simpler|confus|didn't get/i.test(body.words)) {
      return {
        session_id: s.id, stage: s.stage, mood: "encouraging", passed: null, can_retry: true,
        application_question: c.application_question,
        line: { text: `Demo simpler take: ${c.cards.analogy} ${c.cards.takeaway}`, language: "en", voice: nextDemoVoiceId() },
        language: "en",
      };
    }
    if (s.stage === "lesson") {
      return {
        session_id: s.id, stage: "lesson", mood: "excited", passed: null, can_retry: true,
        application_question: c.application_question,
        line: { text: `Great question! Demo note: ${c.cards.example} Say 'Okay, got it' whenever you want to try the puzzle.`, language: "en", voice: nextDemoVoiceId() },
        language: "en",
      };
    }
    const clicked = c.keywords.test(body.words);
    s.stage = clicked ? "completed" : "question";
    return {
      session_id: s.id,
      stage: s.stage,
      mood: clicked ? "celebrating" : "confused",
      passed: clicked,
      can_retry: true,
      application_question: c.application_question,
      line: {
        text: clicked
          ? `Demo check: That clicked! ${c.cards.takeaway}`
          : `Demo hint: Think back to this clue: ${c.cards.example} Give it another shot!`,
        language: "en",
        voice: nextDemoVoiceId(),
      },
      language: "en",
    };
  }

  function handleQuickPrepPlan(body) {
    const mins = [5, 15, 30].includes(Number(body.minutes)) ? Number(body.minutes) : 15;
    const count = mins === 5 ? 2 : mins === 15 ? 4 : 5;
    const tid = DEMO_TOPICS[body.topic_id] ? body.topic_id : "sg-vs-nacl";
    const t = DEMO_TOPICS[tid];
    const items = t.points.slice(0, count).map((p, idx) => ({
      id: `qp-${idx + 1}`,
      pointId: p.id,
      concept: p.label.replace(/\?$/, ""),
      priority: idx < 2 ? "high" : "core",
      misconception_watch: "Watch out for mixing up the two sides or skipping why it behaves that way.",
      question: t.questions[p.id],
      key_fact: p.fact,
      line: { text: t.questions[p.id], language: "en", voice: nextDemoVoiceId() },
      status: "pending",
    }));
    items.push({
      id: "scenario",
      pointId: "scenario",
      concept: "Real-world application",
      priority: "high",
      misconception_watch: "Combining concepts under real constraints",
      question: t.scenario.text,
      key_fact: t.scenario.points.map((p) => p.fact).join(" "),
      line: { text: t.scenario.text, language: "en", voice: nextDemoVoiceId() },
      status: "pending",
    });
    const id = `demo-qp-${++seq}`;
    qpSessions[id] = { id, topicId: tid, topic: t, items: Object.fromEntries(items.map((x) => [x.id, x])) };
    return {
      session_id: id,
      title: `${t.title} (Demo ${mins}-min prep)`,
      minutes: mins,
      plan_summary: `Demo revision plan sized for ${mins} minutes: ${count} core priorities plus 1 real scenario.`,
      items: items.map(({ key_fact, pointId, ...pub }) => pub),
      three_to_remember: t.points.slice(0, 3).map((p) => p.fact),
    };
  }

  function handleQuickPrepAssess(body) {
    const s = qpSessions[body.session_id];
    if (!s || !s.items[body.item_id]) throw new Error("Demo Quick Prep session expired.");
    const item = s.items[body.item_id];
    if (body.item_id === "scenario") {
      const res = judge(s.topicId, s.topic.scenario.points, body.words);
      const rightCount = res.filter((r) => r.verdict === "correct").length;
      const verdict = rightCount === res.length ? "steady" : rightCount > 0 ? "getting" : "shaky";
      const evidence = res.find((r) => r.evidence)?.evidence || null;
      return {
        session_id: s.id, item_id: body.item_id, verdict, evidence,
        feedback: verdict === "steady" ? "Demo check: Solid scenario reasoning!" : "Demo check: You spotted part of it, check the remaining detail.",
        revision_note: item.key_fact,
        follow_up: verdict === "steady" ? "" : "Name both what is blocking traffic and the exact fix.",
        key_fact: item.key_fact,
        line: { text: verdict === "steady" ? "Nice scenario reasoning!" : "Almost! Check what else needs changing.", language: "en", voice: nextDemoVoiceId() },
      };
    }
    const pt = s.topic.points.find((p) => p.id === item.pointId);
    const res = judge(s.topicId, [pt], body.words)[0];
    const verdict = res.verdict === "correct" ? "steady" : res.verdict === "misconception" ? "shaky" : "getting";
    return {
      session_id: s.id, item_id: body.item_id, verdict, evidence: res.evidence,
      feedback: verdict === "steady" ? "Demo check: That landed clearly in your own words." : verdict === "shaky" ? "Demo check: Watch out, that matches the common trap." : "Demo check: On the right track, add one more crisp detail.",
      revision_note: item.key_fact,
      follow_up: verdict === "steady" ? "" : "Try saying the exact mechanism in one sentence.",
      key_fact: item.key_fact,
      line: { text: verdict === "steady" ? "That clicked!" : "Let's tighten that detail.", language: "en", voice: nextDemoVoiceId() },
    };
  }

  function handleWobbleRevisit(body) {
    if (body.mode === "question") {
      const q = `Demo fresh angle: Suppose a teammate asks why "${body.concept}" matters in production, how would you explain and apply it?`;
      return { question: q, line: { text: q, language: "en", voice: nextDemoVoiceId() }, language: "en" };
    }
    const words = String(body.words || "").trim();
    const meaningful = words.split(/\s+/).length >= 6 && !/^(okay|got it|i read|yes|sure|done)/i.test(words);
    const status = meaningful ? "Steady" : "Getting there";
    const feedback = meaningful
      ? "Demo revisit: You explained it independently in your own words. Marked Steady!"
      : "Demo revisit: Give a real explanation in your own words rather than a short acknowledgement.";
    return {
      status,
      evidence: meaningful ? words.slice(0, 80) : null,
      feedback,
      revision_note: body.issue || `Keep practising ${body.concept}.`,
      line: { text: feedback, language: "en", voice: nextDemoVoiceId() },
      language: "en",
    };
  }

  function handleRehearsalStart(body) {
    const id = `demo-rh-${++seq}`;
    const isHr = body.source_kind === "hr";
    const t = DEMO_TOPICS[body.topic_id] || DEMO_TOPICS["sg-vs-nacl"];
    const items = isHr
      ? [
          { id: "q1", step: 1, is_scenario: false, concept: "Situation & Context", question: "Demo HR: Briefly set the scene for a technical disagreement on your team.", misconception_watch: "Skipping why the disagreement mattered", source_note: "HR bank · Demo", line: { text: "Demo HR: Briefly set the scene for a technical disagreement on your team.", language: "en", voice: nextDemoVoiceId() }, status: "pending", followed_up: false },
          { id: "q2", step: 2, is_scenario: false, concept: "Personal Action", question: "What concrete step did YOU take to evaluate both approaches?", misconception_watch: "Saying 'we decided' instead of what you did", source_note: "HR bank · Demo", line: { text: "What concrete step did YOU take to evaluate both approaches?", language: "en", voice: nextDemoVoiceId() }, status: "pending", followed_up: false },
          { id: "q3", step: 3, is_scenario: false, concept: "Measurable Outcome", question: "How did the decision impact latency, reliability, or team velocity?", misconception_watch: "Ending without an outcome or lesson", source_note: "HR bank · Demo", line: { text: "How did the decision impact latency, reliability, or team velocity?", language: "en", voice: nextDemoVoiceId() }, status: "pending", followed_up: false },
          { id: "scenario", step: 4, is_scenario: true, concept: "Trade-off Pushback", question: "Demo scenario: Suppose a senior stakeholder still disagrees 24h before launch. How do you handle that?", misconception_watch: "Escalating blindly without data", source_note: "Scenario · Demo", line: { text: "Demo scenario: Suppose a senior stakeholder still disagrees 24h before launch. How do you handle that?", language: "en", voice: nextDemoVoiceId() }, status: "pending", followed_up: false },
        ]
      : [
          ...t.points.slice(0, 3).map((p, idx) => ({
            id: `q${idx + 1}`, step: idx + 1, is_scenario: false, concept: p.label,
            question: `Demo question: ${t.questions[p.id] || p.label}`, misconception_watch: "Demo guide check",
            source_note: "Demo sample", line: { text: `Demo question: ${t.questions[p.id] || p.label}`, language: "en", voice: nextDemoVoiceId() },
            status: "pending", followed_up: false, pointId: p.id,
          })),
          { id: "scenario", step: 4, is_scenario: true, concept: "Real-world scenario",
            question: `Demo scenario: ${t.scenario.text}`, misconception_watch: "Applying concepts under constraints",
            source_note: "Demo sample", line: { text: `Demo scenario: ${t.scenario.text}`, language: "en", voice: nextDemoVoiceId() },
            status: "pending", followed_up: false },
        ];
    const s = { id, title: isHr ? "Demo · HR Rehearsal" : `Demo · ${t.title}`, summary: "Offline demo 5-min rehearsal (zero Sarvam calls).", minutes: 5, topicId: t.id, topic: t, items, answers: {} };
    rehearsalSessions[id] = s;
    return { session_id: id, title: s.title, summary: s.summary, minutes: 5, items };
  }

  function handleRehearsalAnswer(body) {
    const s = rehearsalSessions[body.session_id];
    const item = s?.items.find((x) => x.id === body.item_id);
    if (!item) throw new Error("Demo rehearsal session expired.");
    const words = String(body.words || "").trim();
    let verdict = "getting";
    let evidence = words.slice(0, 60) || null;
    if (item.pointId) {
      const pt = s.topic.points.find((p) => p.id === item.pointId);
      const r = judge(s.topicId, [pt], words)[0];
      verdict = r.verdict === "correct" ? "steady" : r.verdict === "misconception" ? "shaky" : "getting";
      evidence = r.evidence;
    } else if (words.split(/\s+/).length >= 10) {
      verdict = "steady";
    }
    item.status = verdict;
    s.answers[item.id] = { verdict, evidence, words };
    const followUp = verdict === "steady" || item.followed_up ? "" : `Say a little more on: ${item.misconception_watch}.`;
    if (followUp) item.followed_up = true;
    const feedback = verdict === "steady" ? "Demo check: Solid explanation grounded in your words." : "Demo check: Try tightening the missing condition and retrying.";
    return {
      session_id: s.id, item_id: item.id, verdict,
      mood: verdict === "steady" ? "celebrating" : verdict === "shaky" ? "confused" : "encouraging",
      evidence, evidence_checked: false, feedback, follow_up: followUp,
      revision_note: item.misconception_watch, can_retry: true,
      line: { text: feedback, language: "en", voice: nextDemoVoiceId() }, language: "en",
    };
  }

  function handleRehearsalFinish(body) {
    const s = rehearsalSessions[body.session_id];
    if (!s) throw new Error("Demo rehearsal session expired.");
    const strengths = s.items.filter((i) => i.status === "steady").map((i) => ({ concept: i.concept, evidence: s.answers[i.id]?.evidence || "", note: "Covered clearly in demo." }));
    const gaps = s.items.filter((i) => i.status !== "steady").map((i) => ({
      concept: i.concept, status: i.status === "shaky" ? "Shaky" : "Getting there",
      issue: "Needs clearer detail (Demo)", original_answer: s.answers[i.id]?.words || "",
      feedback: i.misconception_watch, revision_note: i.misconception_watch, question: i.question,
    }));
    const target = gaps[0] || s.items[0];
    return {
      session_id: s.id, title: s.title, strengths, gaps,
      improved_answer: {
        concept: target.concept, question: target.question,
        what_you_said: target.original_answer || "Sample draft in demo.",
        better_version: "Demo example: State the core rule first, explain why return traffic or trade-offs behave that way, and connect it to the incident.",
        why_better: "Direct, structured, and names the underlying mechanism.",
      },
      revisit_questions: s.items.slice(0, 2).map((i) => i.question),
    };
  }

  function sampleTranscriptFor(context, topicId, stage, asked) {
    if (context === "learn") return "Okay, got it!";
    if (context === "star") return "During our Q3 release, the API was failing under load and I needed to stabilize it before Monday. I profiled the slow endpoints and added caching, which cut p95 latency in half.";
    if (context === "quickprep") return "Security groups are stateful and remember allowed connections, whereas network ACLs are stateless and need explicit outbound rules.";
    if (context === "revisit") return "In production, attaching an IAM role avoids storing long-term keys on the server because credentials are temporary and rotated automatically.";
    const t = DEMO_TOPICS[topicId] || DEMO_TOPICS["sg-vs-nacl"];
    if (stage === "apply") return t.samples.apply;
    if (stage === "answer" && asked && t.samples[asked]) return t.samples[asked];
    return t.samples.teach;
  }

  function handleDemoApi(path, body = {}) {
    if (path === "/api/teach") return handleTeach(body);
    if (path === "/api/answer") return handleAnswer(body);
    if (path === "/api/hint") {
      const l = lessons[body.lesson];
      const asked = l.asked.at(-1);
      const told = Boolean(l.hints[asked]);
      l.hints[asked] = true;
      if (told && !l.helped.includes(asked)) l.helped.push(asked);
      const pt = l.topic.points.find((p) => p.id === asked);
      return { told, line: { text: told ? `Demo hint: ${pt.fact}` : l.topic.hints[asked], language: "en", voice: nextDemoVoiceId() } };
    }
    if (path === "/api/skip") {
      const l = lessons[body.lesson];
      l.asked.pop();
      return { ...progress(l, null), line: { text: "Demo sample: Let's try a real case.", language: "en", voice: nextDemoVoiceId() }, situation: { text: l.topic.scenario.text, language: "en", english: null, voice: nextDemoVoiceId() } };
    }
    if (path === "/api/situation") {
      const t = DEMO_TOPICS[body.topic];
      const l = { id: `demo-l-${++seq}`, topicId: body.topic, topic: t, first: [], now: t.points.map((p) => ({ id: p.id, label: p.label, verdict: "missing", evidence: null })), asked: [], helped: [], hints: {}, mode: "pressure" };
      lessons[l.id] = l;
      return { ...progress(l, null), line: null, situation: { text: t.scenario.text, language: "en", english: null, voice: nextDemoVoiceId() } };
    }
    if (path === "/api/apply") {
      const l = lessons[body.lesson];
      const res = judge(l.topicId, l.topic.scenario.points, body.words);
      const solved = res.every((r) => r.verdict === "correct");
      const rev = Object.fromEntries([...l.topic.points, ...l.topic.scenario.points].map((p) => [p.id, { fact: p.fact, sources: [] }]));
      return {
        results: res,
        line: { text: solved ? "Demo recap: You applied it well in the real case!" : "Demo recap: Check the highlighted points below.", language: "en", voice: nextDemoVoiceId() },
        revision: rev,
        first: l.first, now: l.now, questions: l.asked.length, asked: [...new Set(l.asked)], live: false, helped: l.helped,
      };
    }
    if (path === "/api/finish") {
      const l = lessons[body.lesson];
      const rev = Object.fromEntries(l.topic.points.map((p) => [p.id, { fact: p.fact, sources: [] }]));
      return { results: [], line: null, revision: rev, first: l.first, now: l.now, questions: l.asked.length, asked: [...new Set(l.asked)], live: false, helped: l.helped };
    }
    if (path === "/api/retry") {
      const old = lessons[body.lesson];
      const l = { ...old, id: `demo-l-${++seq}`, asked: [] };
      lessons[l.id] = l;
      const g = nextGap(l);
      if (g) l.asked.push(g.id);
      return { ...progress(l, g?.id || null), line: { text: g ? old.topic.questions[g.id] : "Let's try the real case.", language: "en", voice: nextDemoVoiceId() }, situation: g ? null : { text: old.topic.scenario.text, language: "en", english: null, voice: nextDemoVoiceId() } };
    }
    if (path === "/api/behavioral/start") {
      const id = `demo-b-${++seq}`;
      const q = (window.__behQuestions || []).find((x) => x.id === body.question_id) || { id: body.question_id || "demo-q", category_label: "Demo STAR", title: "Demo behavioural story", question: body.custom_question || "Tell me about a time you resolved a team disagreement." };
      starSessions[id] = { id, question: q, attempts: 0 };
      return {
        session_id: id,
        question: q,
        star: ["situation", "task", "action", "result"].map((p) => ({ id: p, label: p[0].toUpperCase() + p.slice(1), verdict: "missing", evidence: null })),
        line: { text: q.question, language: "en", voice: nextDemoVoiceId() },
        attempts: 0,
      };
    }
    if (path === "/api/behavioral/answer") return handleBehavioralAnswer(body);
    if (path === "/api/learn/shuffle") return handleLearnShuffle(body);
    if (path === "/api/learn/respond") return handleLearnRespond(body);
    if (path === "/api/quickprep/plan") return handleQuickPrepPlan(body);
    if (path === "/api/quickprep/assess") return handleQuickPrepAssess(body);
    if (path === "/api/wobbles/revisit") return handleWobbleRevisit(body);
    if (path === "/api/rehearsal/start") return handleRehearsalStart(body);
    if (path === "/api/rehearsal/answer") return handleRehearsalAnswer(body);
    if (path === "/api/rehearsal/finish") return handleRehearsalFinish(body);
    if (path === "/api/pdf/start") {
      if (body.topic_id === "beh-incident") {
        return { kind: "behavioural", session: handleDemoApi("/api/behavioral/start", { custom_question: "Tell me about a time you handled a critical production incident and communicated with stakeholders." }) };
      }
      const t = DEMO_TOPICS[body.topic_id] || DEMO_TOPICS["sg-vs-nacl"];
      return {
        kind: "technical",
        topic: { id: body.topic_id, title: `${t.title} (Demo PDF)`, prompt: `Demo PDF topic: Explain ${t.title} out loud.`, sides: t.sides, made_by_ai: false, points: t.points.map((p) => ({ id: p.id, label: p.label, short: p.label, side: "both" })) },
      };
    }
    throw new Error("This feature requires full access. Enter an access code to unlock live Sarvam AI.");
  }

  window.WobbleDemo = {
    isActive: () => activeDemo,
    isUnlocked: () => unlocked,
    isAccessRequired: () => accessRequired,
    setAccessState(info, forceDemo) {
      accessRequired = Boolean(info?.access_required);
      unlocked = Boolean(info?.unlocked);
      if (forceDemo !== undefined) activeDemo = forceDemo;
      else activeDemo = accessRequired && !unlocked;
    },
    setDemo(on) {
      activeDemo = Boolean(on);
    },
    voiceUrl(voiceId) {
      return String(voiceId || "").startsWith("demo-") ? demoVoiceUrl(voiceId) : `/api/voice/${voiceId}`;
    },
    handle: handleDemoApi,
    samplePdf: () => structuredClone(DEMO_PDF_TOPICS),
    sampleTranscript: sampleTranscriptFor,
  };

  // ---- Guided Demo Walkthrough (clearly labeled sample conversation, zero Sarvam API calls) ----
  const wtAudio = new Audio();
  let wtTrack = "practice";
  let wtStep = 0;

  const WT_PRACTICE_STEPS = [
    {
      label: "Step 1 of 6 · Example question",
      heading: "Wobble asks you to explain out loud",
      caption: "Wobble opens with a real interview prompt: no notes, no multiple choice.",
      mood: "asking",
      who: "Wobble asks · Security groups vs network ACLs",
      prompt: "Explain how security groups and network ACLs protect a server in AWS. What happens when the server replies to a request?",
      btn: "Play sample answer",
      btnIcon: "volume",
    },
    {
      label: "Step 2 of 6 · Sample transcription & concept map",
      heading: "Sample speech transcribed & mapped",
      caption: "In live mode, Sarvam Dictate transcribes English, Hindi, Gujarati, or mixed speech while Wobble maps steady vs. shaky ideas.",
      mood: "thinking",
      who: "Wobble listens · Concept map updates",
      prompt: "Notice how Wobble caught the misconception on network ACLs without revealing the answer yet.",
      transcriptLabel: "Sample speaker transcript (prerecorded example)",
      transcript: "A security group is stateful, so it remembers connections and lets replies out automatically. A network ACL also lets replies out automatically.",
      audio: "/api/demo/audio/reply.mp3",
      ideas: [
        { id: "sg_memory", name: "Remembering connections", side: "Security group", state: "correct" },
        { id: "sg_reply", name: "Replies going out", side: "Security group", state: "correct" },
        { id: "nacl_reply", name: "Replies going out", side: "Network ACL", state: "misconception" },
        { id: "level", name: "What it protects", side: "", state: "missing" },
        { id: "rule_type", name: "Allow and deny rules", side: "", state: "missing" },
      ],
      btn: "See Wobble's follow-up",
      btnIcon: "arrow-right",
    },
    {
      label: "Step 3 of 6 · Constructive follow-up",
      heading: "Wobble probes the shaky claim",
      caption: "Wobble quotes the shaky sentence verbatim and asks one focused follow-up question instead of lecturing.",
      mood: "confused",
      who: "Wobble asks",
      prompt: "I heard, \"A network ACL also lets replies out automatically.\" What happens to return traffic if a network ACL has no outbound rule?",
      audio: "/api/demo/audio/voice-duck-A-en.mp3",
      btn: "See an example response",
      btnIcon: "volume",
    },
    {
      label: "Step 4 of 6 · Trying again",
      heading: "The gap turns steady",
      caption: "Once the speaker corrects the idea in their own words, Wobble lights up and updates the concept map.",
      mood: "clicking",
      who: "Wobble reacts",
      prompt: "Oh! That clicked! Now let's test this in a real production scenario.",
      transcriptLabel: "Sample follow-up response (prepared example)",
      transcript: "Oh right, network ACLs are stateless, so return traffic needs an explicit outbound allow rule.",
      audio: "/api/demo/audio/voice-duck-B-en.mp3",
      ideas: [
        { id: "sg_memory", name: "Remembering connections", side: "Security group", state: "correct" },
        { id: "sg_reply", name: "Replies going out", side: "Security group", state: "correct" },
        { id: "nacl_reply", name: "Replies going out", side: "Network ACL", state: "correct" },
        { id: "level", name: "What it protects", side: "", state: "missing" },
        { id: "rule_type", name: "Allow and deny rules", side: "", state: "missing" },
      ],
      btn: "See real application case",
      btnIcon: "arrow-right",
    },
    {
      label: "Step 5 of 6 · Real application case",
      heading: "Apply it under pressure",
      caption: "Every rehearsal tests whether you can diagnose a real scenario instead of reciting definitions.",
      mood: "encouraging",
      who: "Real case · What would you change?",
      prompt: "Your web server's security group allows HTTPS in. Its subnet has a custom network ACL allowing HTTPS in only. Users say the site times out. Why?",
      transcriptLabel: "Sample case response (prepared example)",
      transcript: "The network ACL is stateless, so it blocks the server's outbound replies. I would add an outbound allow rule to the network ACL.",
      feedbackLabel: "Case evaluation · 2 of 2 Steady",
      feedback: "Nice! You spotted the outbound NACL block and picked the exact fix without touching the security group.",
      btn: "See sample recap",
      btnIcon: "arrow-right",
    },
    {
      label: "Step 6 of 6 · Morning-After Recap",
      heading: "Leave with your own quotes & next step",
      caption: "Unfinished or shaky points automatically flow into My Wobbles for quick revision before your interview.",
      mood: "celebrating",
      who: "Morning-After Learning Recap (Sample)",
      prompt: "Here is how your sample session settles: every steady idea, every caught wobble, and one concrete thing to practise next.",
      recap: {
        steady: ["Remembering connections (Security group)", "Replies going out (Security group)", "Real case: Outbound NACL fix"],
        fixed: ["Replies going out (Network ACL): corrected on follow-up", "Saved to My Wobbles: What it protects · Allow and deny rules"],
      },
    },
  ];

  const WT_LEARN_STEPS = [
    {
      label: "Step 1 of 4 · Curious library",
      heading: "Learn like talking to a curious friend",
      caption: "Wobble introduces a fresh concept aloud with a short explanation, an everyday analogy, and a practical example.",
      mood: "happy",
      who: "Wobble teaches · Idempotency Keys (Sample)",
      prompt: "Think of an elevator call button: pressing it five times doesn't summon five elevators. Payment APIs use an idempotency key so retries never charge you twice.",
      btn: "Play sample lesson",
      btnIcon: "volume",
    },
    {
      label: "Step 2 of 4 · Respond naturally",
      heading: "Interrupt, ask questions, or continue",
      caption: "Learners can say 'Explain simpler', ask 'What if...', or say 'Okay, got it' to move to the puzzle.",
      mood: "listening",
      who: "Sample learner response",
      prompt: "The learner taps or says they are ready to try the application check.",
      transcriptLabel: "Sample learner response (prepared example)",
      transcript: "Okay, got it! Ask me the application question.",
      audio: "/api/demo/audio/voice-duck-C-en.mp3",
      btn: "See application puzzle",
      btnIcon: "arrow-right",
    },
    {
      label: "Step 3 of 4 · One application puzzle",
      heading: "Check intuition with one puzzle",
      caption: "Instead of a dry quiz, Wobble asks one concrete scenario question to check whether the concept clicked.",
      mood: "asking",
      who: "Wobble asks",
      prompt: "If a mobile app retries a failed 'Create Order' request on shaky Wi-Fi without an idempotency key, what could go wrong?",
      btn: "See an example response",
      btnIcon: "volume",
    },
    {
      label: "Step 4 of 4 · Concept clicked!",
      heading: "Honest feedback & local progress",
      caption: "Wobble confirms what clicked in the learner's own words and saves progress locally so concepts don't repeat.",
      mood: "celebrating",
      who: "Wobble celebrates",
      prompt: "Spot on! Without that key, the server treats each retry as a brand-new order and creates duplicates.",
      transcriptLabel: "Sample puzzle answer (prepared example)",
      transcript: "The server would treat the retry as a new request and create duplicate orders or double-charge the customer.",
      audio: "/api/demo/audio/voice-duck-D-en.mp3",
      feedbackLabel: "Understanding check · Clicked!",
      feedback: "Saved to explored concepts. You can save any lesson for later or shuffle to the next concept.",
      recap: {
        steady: ["Analogy: Elevator call button", "Puzzle: Prevented duplicate orders on retry"],
        fixed: ["Saved locally to avoid repeating concepts"],
      },
    },
  ];

  function playWtAudio(url) {
    wtAudio.pause();
    if (!url) return;
    wtAudio.src = url;
    wtAudio.currentTime = 0;
    wtAudio.onplaying = () => {
      pose($("wt-wobble"), "talking");
      if ($("wt-audio-state")) $("wt-audio-state").textContent = "Playing prerecorded sample";
    };
    const done = () => {
      const steps = wtTrack === "practice" ? WT_PRACTICE_STEPS : WT_LEARN_STEPS;
      pose($("wt-wobble"), steps[wtStep]?.mood || "listening");
      if ($("wt-audio-state")) $("wt-audio-state").textContent = "Prerecorded sample";
    };
    wtAudio.onended = done;
    wtAudio.onpause = done;
    wtAudio.onerror = done;
    wtAudio.play().catch(done);
  }

  function renderWalkthrough() {
    const steps = wtTrack === "practice" ? WT_PRACTICE_STEPS : WT_LEARN_STEPS;
    const s = steps[wtStep] || steps[0];

    $("wt-track-practice").setAttribute("aria-selected", String(wtTrack === "practice"));
    $("wt-track-learn").setAttribute("aria-selected", String(wtTrack === "learn"));

    const stepper = $("wt-stepper");
    stepper.replaceChildren();
    steps.forEach((item, idx) => {
      const b = add(stepper, "button", `wt-step-btn${idx < wtStep ? " done" : ""}`, `${idx + 1}`);
      b.type = "button";
      b.setAttribute("aria-label", item.label);
      if (idx === wtStep) b.setAttribute("aria-current", "step");
      b.onclick = () => {
        wtStep = idx;
        renderWalkthrough();
      };
    });

    pose($("wt-wobble"), s.mood);
    $("wt-step-label").textContent = s.label;
    $("wt-heading").textContent = s.heading;
    $("wt-caption").textContent = s.caption;
    $("wt-prompt-who").textContent = s.who;
    $("wt-prompt-text").textContent = s.prompt;

    $("wt-transcript-box").hidden = !s.transcript;
    if (s.transcript) {
      $("wt-transcript-label").textContent = s.transcriptLabel || "Sample transcript";
      $("wt-transcript-text").textContent = s.transcript;
    }

    $("wt-map-wrap").hidden = !s.ideas;
    if (s.ideas) drawIdeas($("wt-ideas"), s.ideas);

    $("wt-feedback-box").hidden = !s.feedback;
    if (s.feedback) {
      $("wt-feedback-label").textContent = s.feedbackLabel || "Feedback";
      $("wt-feedback-text").textContent = s.feedback;
    }

    $("wt-recap-box").hidden = !s.recap;
    if (s.recap) {
      const steady = $("wt-recap-steady");
      const fixed = $("wt-recap-fixed");
      steady.replaceChildren();
      fixed.replaceChildren();
      s.recap.steady.forEach((t) => add(steady, "li", "", t));
      s.recap.fixed.forEach((t) => add(fixed, "li", "", t));
    }

    const isLast = wtStep === steps.length - 1;
    $("wt-actions").hidden = isLast;
    if (!isLast) {
      setIcon($("wt-primary-btn").firstElementChild, s.btnIcon || "arrow-right");
      $("wt-primary-btn").lastElementChild.textContent = s.btn || "Next step";
      $("wt-prev-btn").hidden = wtStep === 0;
      $("wt-next-btn").hidden = false;
    }
  }

  $("wt-track-practice").onclick = () => {
    wtAudio.pause();
    wtTrack = "practice";
    wtStep = 0;
    renderWalkthrough();
  };
  $("wt-track-learn").onclick = () => {
    wtAudio.pause();
    wtTrack = "learn";
    wtStep = 0;
    renderWalkthrough();
  };
  $("wt-primary-btn").onclick = () => {
    const steps = wtTrack === "practice" ? WT_PRACTICE_STEPS : WT_LEARN_STEPS;
    if (wtStep < steps.length - 1) {
      wtStep += 1;
      renderWalkthrough();
      if (steps[wtStep].audio) playWtAudio(steps[wtStep].audio);
    }
  };
  $("wt-prev-btn").onclick = () => {
    wtAudio.pause();
    if (wtStep > 0) {
      wtStep -= 1;
      renderWalkthrough();
    }
  };
  $("wt-next-btn").onclick = () => {
    wtAudio.pause();
    const steps = wtTrack === "practice" ? WT_PRACTICE_STEPS : WT_LEARN_STEPS;
    if (wtStep < steps.length - 1) {
      wtStep += 1;
      renderWalkthrough();
    }
  };
  $("wt-replay-btn").onclick = () => {
    wtAudio.pause();
    wtStep = 0;
    renderWalkthrough();
  };
  $("wt-unlock-btn").onclick = () => {
    wtAudio.pause();
    WobbleApp.openUnlockModal("Ready to practise yourself? Enter an access code to unlock live recording, custom topics, PDF coaching, and personalised feedback.");
  };

  window.WobbleWalkthrough = {
    start(track = "practice") {
      wtAudio.pause();
      wtTrack = track === "learn" ? "learn" : "practice";
      wtStep = 0;
      WobbleApp.show("walkthrough");
      renderWalkthrough();
    },
    stop: () => wtAudio.pause(),
  };
})();
