// Interview in 15 minutes? (Quick Prep) and My Wobbles personal desk notebook.
// Reuses api(), send(), WobbleApp, WobbleDemo, and WobbleJourneys.

(() => {
  const WOBBLES_KEY = "wobble_my_wobbles_v1";
  const todayStr = () => new Date().toISOString().slice(0, 10);
  const clipText = (txt, max = 240) => {
    const s = String(txt || "").trim();
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
  };

  // ---- My Wobbles Local Notebook Store ----
  function readWobbles() {
    try {
      const items = JSON.parse(localStorage.getItem(WOBBLES_KEY) || "[]");
      return Array.isArray(items) ? items : [];
    } catch {
      return [];
    }
  }

  function writeWobbles(items) {
    try {
      localStorage.setItem(WOBBLES_KEY, JSON.stringify(items.slice(0, 100)));
    } catch {}
    window.WobbleApp?.syncNotebookNav();
    window.WobbleAccount?.changed(WOBBLES_KEY);
  }

  function upsertWobble({ key, topic, concept, issue, original_answer, feedback, revision_note, status, last_question = "" }) {
    if (!concept) return;
    const list = readWobbles();
    const normKey = (key || `${topic}::${concept}`).toLowerCase();
    const idx = list.findIndex((x) => x.key === normKey);
    const entry = {
      id: idx >= 0 ? list[idx].id : `wb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      key: normKey,
      topic: clipText(topic, 90),
      concept: clipText(concept, 140),
      issue: clipText(issue || "Needs clearer explanation", 240),
      original_answer: clipText(original_answer || (idx >= 0 ? list[idx].original_answer : ""), 240),
      feedback: clipText(feedback || (idx >= 0 ? list[idx].feedback : ""), 280),
      revision_note: clipText(revision_note || (idx >= 0 ? list[idx].revision_note : ""), 260),
      status: ["Shaky", "Getting there", "Steady"].includes(status) ? status : "Shaky",
      last_practised: todayStr(),
      last_question: clipText(last_question || (idx >= 0 ? list[idx].last_question : ""), 260),
    };
    if (idx >= 0) list.splice(idx, 1);
    list.unshift(entry);
    writeWobbles(list);
  }

  const Notebook = {
    list: readWobbles,
    collectFromRecap({ topic, data, cases }) {
      const rounds = cases ? cases.map((c) => ({ topic: c.topic, data: c.data })) : [{ topic, data }];
      for (const r of rounds) {
        if (!r.data) continue;
        const results = cases ? r.data.results : (r.data.now || []);
        const helped = r.data.helped || [];
        const rev = r.data.revision || {};
        for (const item of results) {
          if (item.verdict === "correct" && !helped.includes(item.id)) continue;
          const status = item.verdict === "misconception" ? "Shaky" : "Getting there";
          const issue = item.verdict === "misconception"
            ? "Misconception spotted in explanation"
            : item.verdict === "unclear"
              ? "Explanation needed clearer phrasing"
              : helped.includes(item.id)
                ? "Needed a hint before explaining"
                : "Skipped or missed during session";
          upsertWobble({
            key: `${r.topic.title}::${item.label}`,
            topic: r.topic.title,
            concept: item.label,
            issue,
            original_answer: item.evidence || "",
            feedback: rev[item.id]?.fact ? `Key fact: ${rev[item.id].fact}` : issue,
            revision_note: rev[item.id]?.fact || "",
            status,
            last_question: item.label,
          });
        }
      }
    },
    collectFromStar(res, words) {
      for (const part of res.star || []) {
        if (part.verdict === "strong") continue;
        upsertWobble({
          key: `STAR::${res.question.title}::${part.label}`,
          topic: `HR STAR · ${res.question.category_label || "Behavioural"}`,
          concept: `${res.question.title} (${part.label})`,
          issue: part.verdict === "missing" ? `Missing ${part.label} in STAR story` : `${part.label} needed sharper detail`,
          original_answer: part.evidence || words,
          feedback: res.constructive_gap || res.follow_up || "",
          revision_note: res.tip || `Make sure ${part.label} highlights your own concrete action or outcome.`,
          status: part.verdict === "missing" ? "Shaky" : "Getting there",
          last_question: res.question.question,
        });
      }
    },
    collectFromQuickPrep(session) {
      for (const item of session.items) {
        if (item.status === "steady") continue;
        upsertWobble({
          key: `${session.title}::${item.concept}`,
          topic: session.title,
          concept: item.concept,
          issue: item.status === "shaky" ? "Shaky during Quick Prep sprint" : item.status === "pending" ? "Skipped during Quick Prep sprint" : "Partially covered in Quick Prep",
          original_answer: item.user_answer || "",
          feedback: item.feedback || item.misconception_watch,
          revision_note: item.revision_note || item.key_fact || "",
          status: item.status === "shaky" ? "Shaky" : "Getting there",
          last_question: item.question,
        });
      }
    },
    collectFromLearn({ session, words, feedback }) {
      if (!session) return;
      upsertWobble({
        key: `Learn::${session.title}`,
        topic: `Learn · ${session.category_label}`,
        concept: session.title,
        issue: "Needs another pass on the application puzzle",
        original_answer: words,
        feedback,
        revision_note: session.cards?.takeaway || "",
        status: "Shaky",
        last_question: session.application_question || "",
      });
    },
    collectFromRehearsal(recap) {
      for (const gap of recap?.gaps || []) {
        upsertWobble({
          key: `Rehearsal::${recap.title}::${gap.concept}`,
          topic: recap.title,
          concept: gap.concept,
          issue: gap.issue || "Gap spotted in 5-minute rehearsal",
          original_answer: gap.original_answer || "",
          feedback: gap.feedback || "",
          revision_note: gap.revision_note || "",
          status: gap.status || "Getting there",
          last_question: gap.question || "",
        });
      }
    },
    render: renderWobbles,
  };
  window.WobbleNotebook = Notebook;

  // ---- Render My Wobbles & Independent Revisit ----
  let currentFilter = "all";
  let revisitTarget = null;
  let revisitQuestion = "";
  let revisitVoiceId = null;

  function renderWobbles() {
    const items = readWobbles();
    const counts = {
      all: items.length,
      Shaky: items.filter((x) => x.status === "Shaky").length,
      "Getting there": items.filter((x) => x.status === "Getting there").length,
      Steady: items.filter((x) => x.status === "Steady").length,
    };
    $("wf-all").textContent = counts.all || "";
    $("wf-shaky").textContent = counts.Shaky || "";
    $("wf-getting").textContent = counts["Getting there"] || "";
    $("wf-steady").textContent = counts.Steady || "";
    $("wobbles-clear").hidden = !items.length;

    const shown = currentFilter === "all" ? items : items.filter((x) => x.status === currentFilter);
    $("wobbles-filters").hidden = !items.length;
    $("wobbles-empty").hidden = items.length > 0;
    $("wobbles-filter-empty").hidden = !items.length || shown.length > 0;
    const list = $("wobbles-list");
    list.replaceChildren();

    for (const item of shown) {
      const li = add(list, "li", `card wobble-entry status-${item.status.toLowerCase().replace(/\s+/g, "-")}`, "");
      const head = add(li, "div", "spread", "");
      const titleWrap = add(head, "div", "", "");
      add(titleWrap, "p", "mono", `${item.topic} · Last practised ${item.last_practised}`);
      add(titleWrap, "h3", "", item.concept);
      add(head, "span", "wobble-badge mono", item.status);

      add(li, "p", "small", item.issue);
      if (item.original_answer) {
        const said = add(li, "p", "said", "You said: ");
        add(said, "q", "", item.original_answer);
      }
      if (item.feedback) add(li, "p", "", item.feedback);
      if (item.revision_note) {
        const note = add(li, "p", "small notebook-note", "");
        add(note, "strong", "", "Revision note: ");
        note.append(item.revision_note);
      }

      const actions = add(li, "div", "row", "");
      const again = add(actions, "button", "primary", "");
      again.type = "button";
      setIcon(add(again, "i", "", ""), "rotate-ccw");
      again.append("Practise again");
      again.onclick = () => startRevisit(item);

      const del = add(actions, "button", "text", "");
      del.type = "button";
      setIcon(add(del, "i", "", ""), "trash");
      del.append("Delete");
      del.onclick = () => {
        writeWobbles(readWobbles().filter((x) => x.id !== item.id));
        if (revisitTarget?.id === item.id) $("wobble-revisit").hidden = true;
        renderWobbles();
      };
    }
  }

  for (const radio of document.querySelectorAll('[name="wobble-filter"]')) {
    radio.onchange = () => {
      currentFilter = radio.value;
      renderWobbles();
    };
  }

  $("wobbles-show-all").onclick = () => document.querySelector('[name="wobble-filter"][value="all"]').click();

  $("wobbles-clear").onclick = () => {
    writeWobbles([]);
    $("wobble-revisit").hidden = true;
    renderWobbles();
    WobbleApp.toast("My Wobbles notebook cleared");
  };

  async function startRevisit(item) {
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => startRevisit(item), { demoTrack: "practice" })) {
      return;
    }
    revisitTarget = item;
    revisitQuestion = "";
    revisitVoiceId = null;
    $("wobble-revisit").hidden = false;
    $("revisit-topic").textContent = item.topic;
    $("revisit-concept").textContent = item.concept;
    $("revisit-question").textContent = "Crafting a fresh angle to test this concept...";
    $("revisit-words").value = "";
    $("revisit-result").hidden = true;
    $("revisit-status").textContent = "";
    pose($("revisit-wobble"), "thinking");
    $("wobble-revisit").scrollIntoView({ block: "nearest" });

    try {
      const res = await send("/api/wobbles/revisit", {
        mode: "question",
        topic: item.topic,
        concept: item.concept,
        issue: item.issue,
        previous_question: item.last_question || "",
        language: WobbleApp.getLanguage(),
      });
      revisitQuestion = res.question;
      revisitVoiceId = res.line?.voice || null;
      $("revisit-question").textContent = res.line?.text || res.question;
      pose($("revisit-wobble"), "asking");
      revisitInput.refresh();
      playRevisitVoice();
    } catch (error) {
      if (error?.authRequired) {
        $("wobble-revisit").hidden = true;
        return;
      }
      $("revisit-question").textContent = error.message;
      pose($("revisit-wobble"), "confused");
    }
  }

  function playRevisitVoice() {
    if (!revisitVoiceId) return;
    WobbleJourneys.playJourneyVoice(revisitVoiceId, {
      onPlay: () => {
        pose($("revisit-wobble"), "talking");
        $("revisit-hear").lastElementChild.textContent = "Stop";
      },
      onStop: () => {
        pose($("revisit-wobble"), "listening");
        $("revisit-hear").lastElementChild.textContent = "Hear question";
      },
    });
  }

  $("revisit-hear").onclick = () => playRevisitVoice();
  $("revisit-close").onclick = () => {
    WobbleJourneys.stopJourneyAudio();
    $("wobble-revisit").hidden = true;
  };

  async function submitRevisit() {
    const words = $("revisit-words").value.trim();
    if (!words || !revisitTarget) return;
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => submitRevisit(), { demoTrack: "practice" })) {
      return;
    }
    WobbleJourneys.stopJourneyAudio();
    revisitInput.setBusy(true, "Checking independent application");
    pose($("revisit-wobble"), "thinking");
    $("revisit-status").textContent = "Checking your answer...";
    try {
      const res = await send("/api/wobbles/revisit", {
        mode: "assess",
        topic: revisitTarget.topic,
        concept: revisitTarget.concept,
        issue: revisitTarget.issue,
        previous_question: revisitQuestion,
        words,
        language: WobbleApp.getLanguage(),
      });
      revisitVoiceId = res.line?.voice || null;
      $("revisit-res-status").textContent = `Updated status: ${res.status}`;
      $("revisit-res-feedback").textContent = res.feedback;
      $("revisit-res-note").textContent = res.revision_note ? `Note: ${res.revision_note}` : "";
      $("revisit-result").hidden = false;
      pose($("revisit-wobble"), res.status === "Steady" ? "celebrating" : res.status === "Shaky" ? "confused" : "encouraging");

      upsertWobble({
        key: revisitTarget.key,
        topic: revisitTarget.topic,
        concept: revisitTarget.concept,
        issue: res.status === "Steady" ? "Applied independently on revisit" : revisitTarget.issue,
        original_answer: res.evidence || words,
        feedback: res.feedback,
        revision_note: res.revision_note || revisitTarget.revision_note,
        status: res.status,
        last_question: revisitQuestion,
      });
      renderWobbles();
      playRevisitVoice();
      $("revisit-status").textContent = res.status === "Steady" ? "Nice! Marked Steady in your notebook." : "Keep practising; try refining or revisit again later.";
    } catch (error) {
      if (error?.authRequired) return;
      $("revisit-status").textContent = error.message;
      pose($("revisit-wobble"), "confused");
    } finally {
      revisitInput.setBusy(false);
      revisitInput.refresh();
    }
  }

  const revisitInput = WobbleJourneys.bindVoiceInput({
    demoKind: "revisit",
    micBtn: $("revisit-mic"),
    micLabel: $("revisit-mic-label"),
    barsEl: $("revisit-bars"),
    stateEl: $("revisit-voice-state"),
    statusEl: $("revisit-status"),
    textarea: $("revisit-words"),
    sendBtn: $("revisit-send"),
    wobbleEl: $("revisit-wobble"),
    onSubmit: submitRevisit,
  });
  $("revisit-talk").onsubmit = (e) => {
    e.preventDefault();
    submitRevisit();
  };

  // ---- Interview in 15 minutes? (Quick Prep) ----
  let qpPlan = null;
  let qpIndex = 0;
  let qpSecondsLeft = 900;
  let qpPaused = false;
  let qpTimerId = null;
  let qpVoiceId = null;

  function populateQuickPrepSources(data) {
    const sel = $("qp-topic");
    sel.replaceChildren();
    add(sel, "option", "", "Choose a curated topic...").value = "";
    for (const t of data.topics || []) {
      add(sel, "option", "", t.title).value = t.id;
    }
    syncPdfOptions();
  }

  function syncPdfOptions() {
    const sel = $("qp-pdf-select");
    const doc = WobbleJourneys.getLoadedPdf();
    sel.replaceChildren();
    add(sel, "option", "", doc ? `${doc.filename} (${doc.topics.length} topics)` : "None selected").value = doc ? doc.doc_id : "";
    if (doc) sel.value = doc.doc_id;
  }

  window.onPdfLoaded = () => syncPdfOptions();
  window.onQuickPrepContentLoaded = (data) => populateQuickPrepSources(data);

  $("qp-pdf-file").onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (WobbleDemo.isActive() || window.WobbleApp?.isAccessLocked?.()) {
      $("qp-pdf-file").value = "";
      return WobbleApp.requireUnlocked?.(null, { demoTrack: "practice" });
    }
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(null, { demoTrack: "practice" })) {
      $("qp-pdf-file").value = "";
      return;
    }
    $("qp-error").textContent = "";
    $("qp-build-status").textContent = "Reading PDF...";
    try {
      const doc = await WobbleJourneys.extractPdfWithProgress(file, (msg) => {
        $("qp-build-status").textContent = msg;
      });
      WobbleJourneys.setLoadedPdf(doc);
      $("qp-build-status").textContent = `Loaded ${doc.filename}`;
    } catch (err) {
      if (err?.authRequired) {
        $("qp-build-status").textContent = "";
        return;
      }
      $("qp-error").textContent = err.message;
      $("qp-build-status").textContent = "";
    }
  };

  $("qp-build").onclick = async () => {
    $("qp-error").textContent = "";
    const mins = Number(document.querySelector('[name="qp-duration"]:checked')?.value || 15);
    const topicId = $("qp-topic").value;
    const custom = $("qp-custom").value.trim();
    const docId = $("qp-pdf-select").value;

    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => $("qp-build").click(), { demoTrack: "practice" })) {
      return;
    }
    if (!topicId && !custom && !docId) {
      $("qp-error").textContent = "Pick a topic, type a role/topic, or select an uploaded PDF first.";
      return;
    }

    $("qp-build").disabled = true;
    $("qp-build-status").textContent = `Building your ${mins}-minute prioritised plan...`;
    $("qp-plan-card").hidden = true;
    try {
      const plan = await send("/api/quickprep/plan", {
        minutes: mins,
        topic_id: $("qp-topic").value,
        custom_topic: custom,
        doc_id: docId,
        language: WobbleApp.getLanguage(),
      });
      qpPlan = plan;
      $("qp-plan-meta").textContent = `${plan.minutes} min sprint · ${plan.items.length} steps`;
      $("qp-plan-title").textContent = plan.title;
      $("qp-plan-summary").textContent = plan.plan_summary;
      const list = $("qp-plan-list");
      list.replaceChildren();
      for (const item of plan.items) {
        const li = add(list, "li", "", "");
        add(li, "strong", "", item.concept);
        add(li, "span", "small", item.id === "scenario" ? "Final realistic application scenario" : `Watch out: ${item.misconception_watch}`);
      }
      $("qp-plan-card").hidden = false;
      $("qp-plan-card").scrollIntoView({ block: "nearest" });
      $("qp-build-status").textContent = "";
    } catch (err) {
      if (err?.authRequired) {
        $("qp-build-status").textContent = "";
        return;
      }
      $("qp-error").textContent = err.message;
      $("qp-build-status").textContent = "";
    } finally {
      $("qp-build").disabled = false;
    }
  };

  function startQuickPrepTimer(mins) {
    clearInterval(qpTimerId);
    qpSecondsLeft = mins * 60;
    qpPaused = false;
    $("qp-pause").setAttribute("aria-pressed", "false");
    $("qp-pause").lastElementChild.textContent = "Pause timer";
    renderTimer();
    qpTimerId = setInterval(() => {
      if (qpPaused || document.body.dataset.screen !== "quickprep-room") return;
      if (qpSecondsLeft > 0) qpSecondsLeft -= 1;
      renderTimer();
    }, 1000);
  }

  function renderTimer() {
    $("qp-timer").textContent = clock(qpSecondsLeft);
    $("qp-timer-note").textContent = qpSecondsLeft === 0
      ? "Time's up: no penalty, take your time finishing"
      : qpPaused
        ? "Timer paused. Breathe and think"
        : "Calm pace · no time penalty";
  }

  $("qp-pause").onclick = () => {
    qpPaused = !qpPaused;
    $("qp-pause").setAttribute("aria-pressed", String(qpPaused));
    $("qp-pause").lastElementChild.textContent = qpPaused ? "Resume timer" : "Pause timer";
    renderTimer();
  };

  $("qp-start").onclick = () => {
    if (!qpPlan?.items?.length) return;
    qpIndex = 0;
    $("qp-active").hidden = false;
    $("qp-recap").hidden = true;
    WobbleApp.sessionBar(`Quick Prep · ${qpPlan.minutes} min`, qpPlan.title);
    WobbleApp.show("quickprep-room");
    startQuickPrepTimer(qpPlan.minutes);
    renderQpSteps();
    loadQpStep(0);
  };

  function renderQpSteps() {
    const nav = $("qp-steps");
    nav.replaceChildren();
    qpPlan.items.forEach((item, idx) => {
      const btn = add(nav, "button", `qp-step-pill status-${item.status}`, "");
      btn.type = "button";
      if (idx === qpIndex) btn.setAttribute("aria-current", "step");
      btn.textContent = item.id === "scenario" ? "Case" : `${idx + 1}. ${item.concept}`;
      btn.onclick = () => loadQpStep(idx);
    });
  }

  function loadQpStep(idx) {
    qpIndex = idx;
    const item = qpPlan.items[idx];
    qpVoiceId = item.line?.voice || null;
    $("qp-step-meta").textContent = item.id === "scenario"
      ? `Step ${idx + 1} of ${qpPlan.items.length} · Real scenario`
      : `Step ${idx + 1} of ${qpPlan.items.length} · ${item.concept}`;
    $("qp-q-text").textContent = item.line?.text || item.question;
    $("qp-trap").textContent = item.misconception_watch ? `Focus: ${item.misconception_watch}` : "";
    $("qp-words").value = item.user_answer || "";
    $("qp-feedback").hidden = item.status === "pending";
    if (item.status !== "pending") {
      $("qp-fb-verdict").textContent = item.status === "steady" ? "Steady" : item.status === "shaky" ? "Shaky" : "Getting there";
      $("qp-fb-badge").textContent = item.concept;
      $("qp-fb-text").textContent = item.feedback || "";
      $("qp-fb-quote").hidden = !item.evidence;
      $("qp-fb-quote").textContent = item.evidence ? `You said: "${item.evidence}"` : "";
      $("qp-fb-note").textContent = item.revision_note ? `Takeaway: ${item.revision_note}` : "";
    }
    pose($("qp-wobble"), "asking");
    renderQpSteps();
    qpInput.refresh();
    playQpVoice();
  }

  function playQpVoice() {
    if (!qpVoiceId) return;
    WobbleJourneys.playJourneyVoice(qpVoiceId, {
      onPlay: () => {
        pose($("qp-wobble"), "talking");
        $("qp-hear").lastElementChild.textContent = "Stop";
      },
      onStop: () => {
        pose($("qp-wobble"), "listening");
        $("qp-hear").lastElementChild.textContent = "Hear question";
      },
    });
  }

  $("qp-hear").onclick = () => playQpVoice();

  async function submitQpAnswer() {
    const words = $("qp-words").value.trim();
    if (!words || !qpPlan) return;
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => submitQpAnswer(), { demoTrack: "practice" })) {
      return;
    }
    const item = qpPlan.items[qpIndex];
    WobbleJourneys.stopJourneyAudio();
    qpInput.setBusy(true, "Checking your answer");
    pose($("qp-wobble"), "thinking");
    $("qp-status").textContent = "Checking your words...";
    try {
      const res = await send("/api/quickprep/assess", {
        session_id: qpPlan.session_id,
        item_id: item.id,
        words,
      });
      item.status = res.verdict;
      item.user_answer = words;
      item.feedback = res.feedback;
      item.evidence = res.evidence;
      item.revision_note = res.revision_note;
      item.key_fact = res.key_fact;
      qpVoiceId = res.line?.voice || null;

      $("qp-fb-verdict").textContent = res.verdict === "steady" ? "Steady!" : res.verdict === "shaky" ? "Shaky: watch this one" : "Getting there";
      $("qp-fb-badge").textContent = item.concept;
      $("qp-fb-text").textContent = res.feedback;
      $("qp-fb-quote").hidden = !res.evidence;
      $("qp-fb-quote").textContent = res.evidence ? `You said: "${res.evidence}"` : "";
      $("qp-fb-note").textContent = res.revision_note ? `Takeaway: ${res.revision_note}` : "";
      $("qp-next").textContent = qpIndex < qpPlan.items.length - 1 ? "Next step" : "See Quick Prep recap";
      $("qp-feedback").hidden = false;
      $("qp-feedback").scrollIntoView({ block: "nearest" });
      pose($("qp-wobble"), res.verdict === "steady" ? "celebrating" : res.verdict === "shaky" ? "confused" : "encouraging");
      renderQpSteps();
      playQpVoice();
      $("qp-status").textContent = "Move on, or try phrasing it one more time.";
    } catch (err) {
      if (err?.authRequired) return;
      $("qp-status").textContent = err.message;
      pose($("qp-wobble"), "confused");
    } finally {
      qpInput.setBusy(false);
      qpInput.refresh();
    }
  }

  const qpInput = WobbleJourneys.bindVoiceInput({
    demoKind: "quickprep",
    micBtn: $("qp-mic"),
    micLabel: $("qp-mic-label"),
    barsEl: $("qp-bars"),
    stateEl: $("qp-voice-state"),
    statusEl: $("qp-status"),
    textarea: $("qp-words"),
    sendBtn: $("qp-send"),
    wobbleEl: $("qp-wobble"),
    onSubmit: submitQpAnswer,
  });

  $("qp-talk").onsubmit = (e) => {
    e.preventDefault();
    submitQpAnswer();
  };
  $("qp-retry").onclick = () => {
    $("qp-feedback").hidden = true;
    $("qp-words").focus();
  };
  $("qp-skip").onclick = () => {
    if (qpIndex < qpPlan.items.length - 1) loadQpStep(qpIndex + 1);
    else finishQuickPrep();
  };
  $("qp-next").onclick = () => {
    if (qpIndex < qpPlan.items.length - 1) loadQpStep(qpIndex + 1);
    else finishQuickPrep();
  };
  $("qp-finish-btn").onclick = finishQuickPrep;

  function finishQuickPrep() {
    clearInterval(qpTimerId);
    WobbleJourneys.stopJourneyAudio();
    if (!qpPlan) return;
    Notebook.collectFromQuickPrep(qpPlan);

    $("qp-active").hidden = true;
    $("qp-recap").hidden = false;
    $("qp-recap-title").textContent = `${qpPlan.title} · Recap`;

    const steadyList = $("qp-recap-steady");
    const weakList = $("qp-recap-weak");
    const remList = $("qp-remember-list");
    steadyList.replaceChildren();
    weakList.replaceChildren();
    remList.replaceChildren();

    const steady = qpPlan.items.filter((x) => x.status === "steady");
    const weak = qpPlan.items.filter((x) => x.status !== "steady");
    if (!steady.length) add(steadyList, "li", "small", "Nothing marked steady yet. Check the notebook items next.");
    for (const s of steady) add(steadyList, "li", "", `${s.concept}`);

    if (!weak.length) add(weakList, "li", "small", "Every step held up cleanly!");
    for (const w of weak) add(weakList, "li", "", `${w.concept} (${w.status === "pending" ? "skipped" : w.status})`);

    for (const note of qpPlan.three_to_remember || []) add(remList, "li", "", note);
  }

  $("qp-open-wobbles").onclick = () => {
    Notebook.render();
    WobbleApp.show("wobbles");
  };
  $("qp-another").onclick = () => {
    WobbleApp.show("setup");
    WobbleJourneys.selectPracticeTab("tab-quickprep");
  };

})();
