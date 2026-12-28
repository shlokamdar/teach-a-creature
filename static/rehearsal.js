// Focused 5-minute Interview Rehearsal mode inside Practice.
// Reuses send(), WobbleApp, WobbleDemo, WobbleJourneys, WobbleNotebook, pose(), and Bulbul/Saaras/Dictate voice.

(() => {
  let rhSession = null;
  let rhIndex = 0;
  let rhSecondsLeft = 300;
  let rhPaused = false;
  let rhTimerId = null;
  let rhVoiceId = null;
  let rhSource = "topic";

  function syncRhSourcePanels() {
    for (const src of ["topic", "hr", "pdf"]) {
      const box = $(`rh-src-${src}`);
      const pill = $(`rh-pick-${src}`);
      if (box) box.hidden = src !== rhSource;
      if (pill) pill.setAttribute("aria-pressed", String(src === rhSource));
    }
  }

  for (const src of ["topic", "hr", "pdf"]) {
    const btn = $(`rh-pick-${src}`);
    if (btn) {
      btn.onclick = () => {
        rhSource = src;
        syncRhSourcePanels();
      };
    }
  }

  function populateSources(data) {
    const tSel = $("rh-topic");
    if (tSel) {
      tSel.replaceChildren();
      add(tSel, "option", "", "Choose a curated topic...").value = "";
      for (const t of data.topics || []) add(tSel, "option", "", t.title).value = t.id;
    }
    const cSel = $("rh-hr-cat");
    const qSel = $("rh-hr-q");
    if (cSel && data.behavioral?.categories) {
      cSel.replaceChildren();
      for (const c of data.behavioral.categories) add(cSel, "option", "", c.label).value = c.id;
    }
    if (qSel && data.behavioral?.questions) {
      qSel.replaceChildren();
      add(qSel, "option", "", "Mix questions from chosen theme").value = "";
      for (const q of data.behavioral.questions) add(qSel, "option", "", `${q.category_label}: ${q.title}`).value = q.id;
    }
    syncRhPdf();
  }

  function syncRhPdf() {
    const sel = $("rh-pdf-select");
    if (!sel) return;
    const doc = WobbleJourneys.getLoadedPdf();
    sel.replaceChildren();
    add(sel, "option", "", doc ? `${doc.filename} (${doc.topics.length} topics)` : "None uploaded yet").value = doc ? doc.doc_id : "";
    if (doc) sel.value = doc.doc_id;
  }

  const prevPdfHook = window.onPdfLoaded;
  window.onPdfLoaded = (doc) => {
    prevPdfHook?.(doc);
    syncRhPdf();
  };
  const prevContentHook = window.onQuickPrepContentLoaded;
  window.onQuickPrepContentLoaded = (data) => {
    prevContentHook?.(data);
    populateSources(data);
  };

  if ($("rh-pdf-file")) {
    $("rh-pdf-file").onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (WobbleDemo.isActive() || window.WobbleApp?.isAccessLocked?.()) {
        $("rh-pdf-file").value = "";
        return WobbleApp.requireUnlocked?.(null, { demoTrack: "practice" });
      }
      if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(null, { demoTrack: "practice" })) {
        $("rh-pdf-file").value = "";
        return;
      }
      $("rh-error").textContent = "";
      $("rh-status").textContent = "Reading PDF...";
      try {
        const doc = await WobbleJourneys.extractPdfWithProgress(file, (msg) => {
          $("rh-status").textContent = msg;
        });
        WobbleJourneys.setLoadedPdf(doc);
        $("rh-status").textContent = `Loaded ${doc.filename}`;
      } catch (err) {
        if (err?.authRequired) {
          $("rh-status").textContent = "";
          return;
        }
        $("rh-error").textContent = err.message;
        $("rh-status").textContent = "";
      }
    };
  }

  const fmtClock = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

  function renderTimer() {
    $("rh-timer").textContent = fmtClock(rhSecondsLeft);
    $("rh-timer-note").textContent = rhPaused ? "Paused: take all the time you need" : "5-min focused rehearsal · no penalty";
  }

  function startTimer() {
    clearInterval(rhTimerId);
    rhSecondsLeft = 300;
    rhPaused = false;
    $("rh-pause").setAttribute("aria-pressed", "false");
    $("rh-pause").querySelector("span").textContent = "Pause timer";
    renderTimer();
    rhTimerId = setInterval(() => {
      if (rhPaused || document.body.dataset.screen !== "rehearsal-room") return;
      if (rhSecondsLeft > 0) {
        rhSecondsLeft -= 1;
        renderTimer();
      }
    }, 1000);
  }

  $("rh-pause").onclick = () => {
    rhPaused = !rhPaused;
    $("rh-pause").setAttribute("aria-pressed", String(rhPaused));
    $("rh-pause").querySelector("span").textContent = rhPaused ? "Resume timer" : "Pause timer";
    renderTimer();
  };

  function renderSteps() {
    const nav = $("rh-steps");
    nav.replaceChildren();
    rhSession.items.forEach((item, idx) => {
      const b = add(nav, "button", `qp-step-pill status-${item.status}`, "");
      b.type = "button";
      if (idx === rhIndex) b.setAttribute("aria-current", "step");
      b.textContent = `${item.is_scenario ? "Scenario" : `Q${idx + 1}`}: ${item.concept}`;
      b.onclick = () => loadStep(idx);
    });
  }

  function loadStep(idx) {
    rhIndex = idx;
    const item = rhSession.items[idx];
    renderSteps();
    $("rh-active").hidden = false;
    $("rh-recap").hidden = true;
    $("rh-feedback").hidden = true;
    $("rh-status-bar").textContent = "";
    $("rh-words").value = item.user_answer || "";
    $("rh-step-meta").textContent = `${item.is_scenario ? "Application scenario" : `Question ${idx + 1} of ${rhSession.items.length}`} · ${item.concept}${item.source_note ? ` · ${item.source_note}` : ""}`;
    $("rh-q-text").textContent = item.line?.text || item.question;
    $("rh-trap").textContent = item.misconception_watch ? `Watch for: ${item.misconception_watch}` : "";
    $("rh-skip").textContent = idx >= rhSession.items.length - 1 ? "Finish & see recap" : "Skip for now";
    rhVoiceId = item.line?.voice || null;
    $("rh-hear").hidden = !rhVoiceId;
    pose($("rh-wobble"), item.is_scenario ? "asking" : "listening");
    rhInput.refresh();
    WobbleJourneys.playJourneyVoice(rhVoiceId, {
      onPlay: () => pose($("rh-wobble"), "happy"),
      onStop: () => pose($("rh-wobble"), "listening"),
    });
  }

  async function submitRehearsalAnswer() {
    const words = $("rh-words").value.trim();
    if (!words || !rhSession) return;
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => submitRehearsalAnswer(), { demoTrack: "practice" })) {
      return;
    }
    const item = rhSession.items[rhIndex];
    rhInput.setBusy(true, "Thinking");
    pose($("rh-wobble"), "thinking");
    try {
      const res = await send("/api/rehearsal/answer", {
        session_id: rhSession.session_id,
        item_id: item.id,
        words,
      });
      item.status = res.verdict;
      item.user_answer = words;
      renderSteps();

      const labelMap = { steady: "Steady", getting: "Getting there", shaky: "Wobbly: try refining" };
      $("rh-fb-verdict").textContent = labelMap[res.verdict] || "Feedback";
      $("rh-fb-badge").textContent = res.verdict.toUpperCase();
      $("rh-fb-ev").hidden = res.evidence_checked !== true;
      $("rh-fb-text").textContent = res.feedback;

      if (res.follow_up) {
        $("rh-fb-followup").textContent = `Adaptive follow-up: ${res.follow_up}`;
        $("rh-fb-followup").hidden = false;
      } else {
        $("rh-fb-followup").hidden = true;
      }

      if (res.evidence) {
        $("rh-fb-quote").textContent = `From your words: "${res.evidence}"`;
        $("rh-fb-quote").hidden = false;
      } else {
        $("rh-fb-quote").hidden = true;
      }

      $("rh-fb-note").textContent = res.revision_note ? `Key point: ${res.revision_note}` : "";
      $("rh-next").textContent = rhIndex >= rhSession.items.length - 1 ? "See Wobble recap" : "Next question";
      $("rh-feedback").hidden = false;

      pose($("rh-wobble"), res.mood || (res.verdict === "steady" ? "celebrating" : res.verdict === "shaky" ? "confused" : "encouraging"));
      if (res.line?.voice) {
        rhVoiceId = res.line.voice;
        WobbleJourneys.playJourneyVoice(rhVoiceId);
      }
    } catch (err) {
      if (err?.authRequired) return;
      $("rh-status-bar").textContent = err.message;
      pose($("rh-wobble"), "tired");
    } finally {
      rhInput.setBusy(false);
      rhInput.refresh();
    }
  }

  const rhInput = WobbleJourneys.bindVoiceInput({
    demoKind: "quickprep",
    micBtn: $("rh-mic"),
    micLabel: $("rh-mic-label"),
    barsEl: $("rh-bars"),
    stateEl: $("rh-voice-state"),
    statusEl: $("rh-status-bar"),
    textarea: $("rh-words"),
    sendBtn: $("rh-send"),
    wobbleEl: $("rh-wobble"),
    onSubmit: submitRehearsalAnswer,
  });

  $("rh-talk").onsubmit = (e) => {
    e.preventDefault();
    submitRehearsalAnswer();
  };
  $("rh-hear").onclick = () => WobbleJourneys.playJourneyVoice(rhVoiceId);
  $("rh-retry").onclick = () => {
    $("rh-feedback").hidden = true;
    $("rh-status-bar").textContent = "";
    $("rh-words").focus();
    pose($("rh-wobble"), "listening");
  };
  $("rh-skip").onclick = () => {
    if (rhIndex < rhSession.items.length - 1) loadStep(rhIndex + 1);
    else finishRehearsal();
  };
  $("rh-next").onclick = () => {
    if (rhIndex < rhSession.items.length - 1) loadStep(rhIndex + 1);
    else finishRehearsal();
  };
  $("rh-finish-btn").onclick = finishRehearsal;

  async function finishRehearsal() {
    clearInterval(rhTimerId);
    WobbleJourneys.stopJourneyAudio();
    if (!rhSession) return;
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => finishRehearsal(), { demoTrack: "practice" })) {
      return;
    }
    $("rh-finish-btn").disabled = true;
    try {
      const recap = await send("/api/rehearsal/finish", { session_id: rhSession.session_id });
      window.WobbleNotebook?.collectFromRehearsal?.(recap);

      $("rh-active").hidden = true;
      $("rh-recap").hidden = false;
      $("rh-recap-title").textContent = `${recap.title} · Recap`;
      pose($("rh-recap-wobble"), recap.gaps?.length ? "encouraging" : "celebrating");

      const stList = $("rh-recap-strengths");
      const gapList = $("rh-recap-gaps");
      const revList = $("rh-recap-revisit");
      stList.replaceChildren();
      gapList.replaceChildren();
      revList.replaceChildren();

      if (!recap.strengths?.length) {
        add(stList, "li", "small", "No fully verified strengths yet. Check the improved example and practise the gaps below.");
      }
      for (const s of recap.strengths || []) {
        const li = add(stList, "li", "", "");
        add(li, "strong", "", s.concept);
        if (s.evidence) add(li, "q", "", s.evidence);
      }

      if (!recap.gaps?.length) {
        add(gapList, "li", "small", "Every question held up cleanly! Nothing added to My Wobbles.");
      }
      for (const g of recap.gaps || []) {
        const li = add(gapList, "li", "", "");
        add(li, "strong", "", `${g.concept} (${g.status})`);
        add(li, "span", "small", g.revision_note || g.issue);
      }

      if (recap.improved_answer) {
        $("rh-improved-q").textContent = `${recap.improved_answer.concept}: ${recap.improved_answer.question}`;
        $("rh-improved-draft").textContent = recap.improved_answer.what_you_said;
        $("rh-improved-better").textContent = recap.improved_answer.better_version;
        $("rh-improved-why").textContent = recap.improved_answer.why_better || "";
      }

      for (const q of recap.revisit_questions || []) add(revList, "li", "", q);
    } catch (err) {
      if (err?.authRequired) return;
      $("rh-status-bar").textContent = err.message;
    } finally {
      $("rh-finish-btn").disabled = false;
    }
  }

  $("rh-start").onclick = async () => {
    $("rh-error").textContent = "";
    const topicId = $("rh-topic").value;
    const custom = $("rh-custom").value.trim();
    const hrCat = $("rh-hr-cat").value;
    const hrQ = $("rh-hr-q").value;
    const docId = $("rh-pdf-select").value;

    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => $("rh-start").click(), { demoTrack: "practice" })) {
      return;
    }
    if (rhSource === "topic" && !topicId && !custom) {
      $("rh-error").textContent = "Pick a curated topic or type a custom topic first.";
      return;
    }
    if (rhSource === "pdf" && !docId) {
      $("rh-error").textContent = "Upload a study-guide PDF first, or switch to Topic or HR.";
      return;
    }

    $("rh-start").disabled = true;
    $("rh-status").textContent = "Building your 5-minute rehearsal...";
    try {
      const session = await send("/api/rehearsal/start", {
        source_kind: rhSource,
        topic_id: rhSource === "topic" ? ($("rh-topic").value || "") : "",
        custom_topic: rhSource === "topic" ? custom : "",
        hr_category: rhSource === "hr" ? hrCat : "",
        question_id: rhSource === "hr" ? hrQ : "",
        doc_id: rhSource === "pdf" ? docId : "",
        language: WobbleApp.getLanguage(),
      });
      rhSession = session;
      WobbleApp.sessionBar("5-min rehearsal", session.title);
      WobbleApp.show("rehearsal-room");
      startTimer();
      loadStep(0);
    } catch (err) {
      if (err?.authRequired) return;
      $("rh-error").textContent = err.message;
    } finally {
      $("rh-start").disabled = false;
      $("rh-status").textContent = "";
    }
  };

  $("rh-open-wobbles").onclick = () => {
    window.WobbleNotebook?.render();
    WobbleApp.show("wobbles");
  };
  $("rh-another").onclick = () => {
    WobbleApp.show("setup");
    WobbleJourneys.selectPracticeTab("tab-rehearsal");
  };

  syncRhSourcePanels();
})();
