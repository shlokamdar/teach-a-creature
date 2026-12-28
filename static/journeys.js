// Practice paths (HR & behavioural STAR, Job-role PDF) and Learn Something New.
// Reuses api(), send(), transcribe(), openMic(), listen(), micProblem(), pose(), and WobbleApp.

(() => {
  const STORAGE_SEEN = "wobble_learn_seen_v1";
  const STORAGE_SAVED = "wobble_learn_saved_v1";

  const journeyAudio = new Audio();
  let activeVoiceHandler = null;
  let activeRecorder = null;
  let stopAllHooks = [];

  function clearJourneyAudioListeners() {
    journeyAudio.onplaying = null;
    journeyAudio.onended = null;
    journeyAudio.onpause = null;
    journeyAudio.onerror = null;
  }

  function stopJourneyAudio() {
    clearJourneyAudioListeners();
    journeyAudio.pause();
    if (activeVoiceHandler) {
      const h = activeVoiceHandler;
      activeVoiceHandler = null;
      h.onStop?.({ finished: false, errored: false, stopped: true });
    }
  }

  function attachJourneyVoiceHandlers(handlers = {}) {
    activeVoiceHandler = handlers;
    return new Promise((done) => {
      let settled = false;
      const finish = (finished = false, errored = false, playError = null) => {
        if (settled) return;
        settled = true;
        clearJourneyAudioListeners();
        if (activeVoiceHandler === handlers) activeVoiceHandler = null;
        handlers.onStop?.({ finished, errored, playError });
        done({ finished, errored, playError });
      };
      journeyAudio.onplaying = () => handlers.onPlay?.();
      journeyAudio.onended = () => finish(true, false);
      journeyAudio.onpause = () => {
        // Chromium/Safari fire "pause" with ended=true right before "ended" at natural end of track.
        if (journeyAudio.ended) {
          finish(true, false);
          return;
        }
        finish(false, false);
      };
      journeyAudio.onerror = () => finish(false, true);
      journeyAudio.play().catch((err) => finish(false, true, err));
    });
  }

  function playJourneyVoice(voiceId, handlers = {}, srcOverride = "") {
    WobbleApp.stopVoice();
    stopJourneyAudio();
    const src = srcOverride || (voiceId ? (window.WobbleDemo ? WobbleDemo.voiceUrl(voiceId) : `/api/voice/${voiceId}`) : "");
    if (!src) return Promise.resolve({ finished: false, errored: false });
    journeyAudio.src = src;
    try {
      journeyAudio.currentTime = 0;
    } catch {}
    return attachJourneyVoiceHandlers(handlers);
  }

  function resumeJourneyVoice(handlers = {}) {
    if (!journeyAudio.src || journeyAudio.ended) return Promise.resolve({ finished: false, errored: false });
    WobbleApp.stopVoice();
    clearJourneyAudioListeners();
    return attachJourneyVoiceHandlers(handlers);
  }

  window.onStopEverything = () => {
    stopJourneyAudio();
    window.WobbleWalkthrough?.stop();
    if (activeRecorder) {
      activeRecorder.cancel();
      activeRecorder = null;
    }
    if ($("pdf-loading")) $("pdf-loading").hidden = true;
    if ($("pdf-starting")) $("pdf-starting").hidden = true;
    if ($("learn-loader")) $("learn-loader").hidden = true;
    for (const id of ["learn-begin", "learn-shuffle", "learn-next-concept", "learn-listen-next"]) {
      if ($(id)) $(id).disabled = false;
    }
    for (const hook of stopAllHooks) hook();
    window.WobbleJdPrep?.stopActive?.();
  };

  window.onScreenChange = (screen) => {
    if (screen !== "walkthrough") window.WobbleWalkthrough?.stop();
    if (screen !== "learn") {
      for (const hook of stopAllHooks) hook();
    }
    if (!["star-room", "learn", "quickprep-room", "rehearsal-room", "wobbles"].includes(screen)) {
      stopJourneyAudio();
      if (activeRecorder) {
        activeRecorder.cancel();
        activeRecorder = null;
      }
    }
  };

  // Shared voice capture controller for STAR Room and Learn Room.
  function bindVoiceInput({ demoKind, micBtn, micLabel, barsEl, stateEl, statusEl, textarea, clearBtn, sendBtn, wobbleEl, onSubmit, onInterrupt }) {
    let working = false;
    let recording = null;

    const setBusy = (isBusy, label = "") => {
      working = isBusy;
      textarea.readOnly = isBusy;
      micBtn.disabled = isBusy || !CAN_LISTEN;
      sendBtn.disabled = isBusy || Boolean(recording) || !textarea.value.trim();
      if (clearBtn) clearBtn.hidden = isBusy || (!textarea.value.trim() && !recording);
      if (label) stateEl.textContent = label;
    };

    const refresh = () => {
      const hasText = Boolean(textarea.value.trim());
      micBtn.classList.toggle("on", Boolean(recording));
      micBtn.disabled = working || !CAN_LISTEN;
      setIcon(micBtn.firstElementChild, recording ? "square" : CAN_LISTEN ? "mic" : "mic-off");
      micLabel.textContent = recording ? "Stop recording" : hasText ? "Record more" : "Speak out loud";
      sendBtn.disabled = working || Boolean(recording) || !hasText;
      if (clearBtn) clearBtn.hidden = working || (!hasText && !recording);
      barsEl.hidden = !recording;
      if (!recording && !working) stateEl.textContent = hasText ? "Check your words" : "Ready";
    };

    textarea.addEventListener("input", refresh);
    textarea.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !sendBtn.disabled) {
        e.preventDefault();
        onSubmit();
      }
    });

    if (clearBtn) {
      clearBtn.onclick = () => {
        if (recording) recording.cancel();
        textarea.value = "";
        statusEl.textContent = "";
        refresh();
        textarea.focus();
      };
    }

    micBtn.onclick = async () => {
      if (window.WobbleDemo?.isActive()) {
        if (working) return;
        onInterrupt?.();
        stopJourneyAudio();
        WobbleApp.stopVoice();
        setBusy(true, "Demo recording");
        pose(wobbleEl, "listening");
        statusEl.textContent = "Demo mic: preparing a sample spoken answer (no live AI)...";
        await new Promise((r) => setTimeout(r, 700));
        textarea.value = WobbleDemo.sampleTranscript(demoKind);
        statusEl.textContent = "Demo voice sample inserted. Edit it or send to Wobble.";
        pose(wobbleEl, "idle");
        setBusy(false);
        refresh();
        sendBtn.focus({ preventScroll: true });
        return;
      }
      if (recording) {
        recording.finish();
        return;
      }
      if (working) return;
      const track = demoKind === "learn" ? "learn" : "practice";
      if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => micBtn.click(), { demoTrack: track })) {
        return;
      }
      onInterrupt?.();
      stopJourneyAudio();
      WobbleApp.stopVoice();

      const before = textarea.value.trim();
      const join = (txt) => [before, txt].filter(Boolean).join(" ").slice(0, 3500);
      try {
        await openMic();
      } catch (error) {
        pose(wobbleEl, "tired");
        stateEl.textContent = "Mic is off";
        statusEl.textContent = micProblem(error);
        textarea.focus();
        return;
      }

      const started = performance.now();
      pose(wobbleEl, "listening");
      let cancelled = false;
      const clip = listen({
        handsFree: false,
        transcribe,
        onTick: (sec) => (stateEl.textContent = `Recording ${clock(sec)}`),
        onText: (txt) => {
          if (cancelled) return;
          textarea.value = join(txt);
          textarea.scrollTop = textarea.scrollHeight;
        },
      });
      clip.text.catch(() => {});
      const meter = setInterval(() => {
        barsEl.style.setProperty("--loud", mic ? Math.min(1, mic.level() * 9).toFixed(2) : 0);
      }, 80);

      await new Promise((done) => {
        recording = {
          finish: () => {
            done();
            return clip.finish();
          },
          cancel: () => {
            cancelled = true;
            clip.cancel();
            done();
          },
        };
        activeRecorder = recording;
        stateEl.textContent = "Recording";
        statusEl.textContent = "Listening. Tap the mic again when you finish.";
        refresh();
        clip.text.then(done, done);
      });

      clearInterval(meter);
      barsEl.style.setProperty("--loud", 0);
      if (mic) mic.close();
      recording = null;
      activeRecorder = null;
      if (cancelled) {
        pose(wobbleEl, "idle");
        refresh();
        return;
      }

      try {
        setBusy(true, "Writing it down");
        statusEl.textContent = "Writing down what you said...";
        pose(wobbleEl, "thinking");
        if (performance.now() - started < 900) {
          throw new Error("That clip was too short. Tap the mic, speak, then tap again.");
        }
        const words = await clip.text;
        textarea.value = join(words);
        statusEl.textContent = "Edit anything misheard, or send to Wobble.";
        pose(wobbleEl, "idle");
        sendBtn.focus({ preventScroll: true });
      } catch (error) {
        statusEl.textContent = error.message;
        pose(wobbleEl, "confused");
      } finally {
        setBusy(false);
        refresh();
      }
    };

    refresh();
    return { setBusy, refresh, startMic: () => micBtn.click(), isRecording: () => Boolean(recording) };
  }

  // ---- Practice Hub Tabs ----
  const tabs = [
    ["tab-topic", "panel-topic"],
    ["tab-behavioral", "panel-behavioral"],
    ["tab-pdf", "panel-pdf"],
    ["tab-quickprep", "panel-quickprep"],
    ["tab-rehearsal", "panel-rehearsal"],
  ];

  function selectPracticeTab(activeTabId) {
    for (const [tabId, panelId] of tabs) {
      const active = tabId === activeTabId;
      $(tabId).setAttribute("aria-selected", String(active));
      $(panelId).hidden = !active;
    }
  }
  for (const [tabId] of tabs) {
    $(tabId).onclick = () => selectPracticeTab(tabId);
  }

  // ---- Path B: HR & Behavioural (STAR) ----
  let behData = { categories: [], questions: [] };
  let behCategory = "all";
  let starSession = null;
  let starVoiceId = null;

  function filteredBehavioral() {
    return behCategory === "all"
      ? behData.questions
      : behData.questions.filter((q) => q.category === behCategory);
  }

  function renderBehavioralBank() {
    const cats = $("beh-categories");
    cats.replaceChildren();
    for (const cat of behData.categories) {
      const label = add(cats, "label", "", "");
      const radio = add(label, "input", "", "");
      radio.type = "radio";
      radio.name = "beh-cat";
      radio.value = cat.id;
      radio.checked = cat.id === behCategory;
      radio.onchange = () => {
        behCategory = cat.id;
        renderBehavioralList();
      };
      add(label, "span", "", cat.label);
    }
    renderBehavioralList();
  }

  function renderBehavioralList() {
    const list = $("beh-list");
    list.replaceChildren();
    for (const q of filteredBehavioral()) {
      const card = add(list, "button", "beh-card", "");
      card.type = "button";
      add(card, "span", "mono amber", q.category_label);
      add(card, "strong", "", q.title);
      add(card, "span", "small", q.question);
      card.onclick = () => startBehavioralQuestion(q);
    }
  }

  async function startBehavioralQuestion(q) {
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => startBehavioralQuestion(q), { demoTrack: "practice" })) {
      return;
    }
    try {
      const data = await send("/api/behavioral/start", {
        question_id: q.id,
        language: WobbleApp.getLanguage(),
      });
      openStarSession(data);
    } catch (error) {
      if (error?.authRequired) return;
      WobbleApp.toast(error.message);
    }
  }

  $("beh-shuffle").onclick = () => {
    const pool = filteredBehavioral();
    if (!pool.length) return;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    startBehavioralQuestion(picked);
  };

  function updateStarMeter(starList) {
    for (const item of starList) {
      const pill = document.querySelector(`.star-pill[data-part="${item.id}"]`);
      if (!pill) continue;
      pill.dataset.verdict = item.verdict;
      const small = pill.querySelector("small");
      if (item.verdict === "strong") small.textContent = item.evidence ? `"${item.evidence.slice(0, 44)}..."` : "Strong";
      else if (item.verdict === "partial") small.textContent = "Needs detail";
      else small.textContent = "Not said yet";
    }
  }

  function openStarSession(data) {
    starSession = data;
    starVoiceId = data.line?.voice || null;
    $("star-category").textContent = `${data.question.category_label} · STAR rehearsal`;
    $("star-question").textContent = data.line?.text || data.question.question;
    $("star-words").value = "";
    $("star-status").textContent = "Walk through Situation, Task, what YOU did, and Result.";
    $("star-feedback").hidden = true;
    $("star-tip-box").open = false;
    updateStarMeter(data.star);
    WobbleApp.sessionBar("Behavioural STAR", data.question.title);
    WobbleApp.show("star-room");
    pose($("star-wobble"), "asking");
    starInput.refresh();
    playStarVoice(starVoiceId);
  }

  function playStarVoice(voiceId) {
    if (!voiceId) return;
    playJourneyVoice(voiceId, {
      onPlay: () => {
        pose($("star-wobble"), "talking");
        $("star-hear").lastElementChild.textContent = "Stop";
      },
      onStop: () => {
        pose($("star-wobble"), "listening");
        $("star-hear").lastElementChild.textContent = "Hear question";
      },
    });
  }

  $("star-hear").onclick = () => {
    if (!journeyAudio.paused) stopJourneyAudio();
    else playStarVoice(starVoiceId);
  };

  $("star-next-q").onclick = () => {
    const pool = filteredBehavioral().filter((q) => q.id !== starSession?.question?.id);
    const list = pool.length ? pool : filteredBehavioral();
    if (list.length) startBehavioralQuestion(list[Math.floor(Math.random() * list.length)]);
  };

  $("star-back-bank").onclick = () => {
    stopJourneyAudio();
    WobbleApp.show("setup");
    selectPracticeTab("tab-behavioral");
  };

  async function submitStarAnswer() {
    const words = $("star-words").value.trim();
    if (!words || !starSession) return;
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => submitStarAnswer(), { demoTrack: "practice" })) {
      return;
    }
    stopJourneyAudio();
    starInput.setBusy(true, "Wobble is listening closely");
    $("star-status").textContent = "Checking STAR structure and real quotes...";
    pose($("star-wobble"), "thinking");
    try {
      const res = await send("/api/behavioral/answer", { session_id: starSession.session_id, words });
      starSession = { ...starSession, ...res };
      starVoiceId = res.line?.voice || null;
      updateStarMeter(res.star);
      $("star-fb-title").textContent = res.all_strong ? "Strong STAR story!" : "Constructive STAR feedback";
      $("star-attempt-badge").textContent = `Attempt ${res.attempts} · ${res.strong_count}/4 STAR`;
      $("star-landed").textContent = res.what_landed;
      $("star-gap").textContent = res.constructive_gap || "All four STAR parts came through clearly.";
      $("star-follow-up").textContent = res.follow_up || "Would you like to tighten your phrasing, or move to another question?";
      $("star-tip").textContent = res.tip || "";
      $("star-tip-box").hidden = !res.tip;
      $("star-tip-box").open = false;
      $("star-feedback").hidden = false;
      $("star-feedback").scrollIntoView({ block: "nearest" });
      $("star-words").value = "";
      $("star-status").textContent = "Respond to Wobble's follow-up or try refining your story.";
      pose($("star-wobble"), res.all_strong ? "celebrating" : "encouraging");
      window.WobbleNotebook?.collectFromStar(res, words);
      playStarVoice(starVoiceId);
    } catch (error) {
      if (error?.authRequired) return;
      $("star-status").textContent = error.message;
      pose($("star-wobble"), "confused");
    } finally {
      starInput.setBusy(false);
      starInput.refresh();
    }
  }

  const starInput = bindVoiceInput({
    demoKind: "star",
    micBtn: $("star-mic"),
    micLabel: $("star-mic-label"),
    barsEl: $("star-bars"),
    stateEl: $("star-voice-state"),
    statusEl: $("star-status"),
    textarea: $("star-words"),
    clearBtn: $("star-clear"),
    sendBtn: $("star-send"),
    wobbleEl: $("star-wobble"),
    onSubmit: submitStarAnswer,
  });

  $("star-talk").onsubmit = (e) => {
    e.preventDefault();
    submitStarAnswer();
  };
  $("star-try-again").onclick = () => {
    $("star-words").focus();
    if (CAN_LISTEN) starInput.startMic();
  };

  // ---- Path C: Prepare for a job role (PDF) ----
  let currentPdfDoc = null;

  if ($("copy-jd-prompt")) {
    $("copy-jd-prompt").onclick = async () => {
      const prompt = $("jd-prompt-text")?.textContent.trim() || "";
      try {
        await navigator.clipboard.writeText(prompt);
        WobbleApp.toast("Study-guide prompt copied");
      } catch {
        WobbleApp.toast("Select and copy the prompt text manually.");
      }
    };
  }

  async function extractPdfWithProgress(file, onStatus) {
    onStatus?.("Uploading your PDF...");
    const start = await api("/api/pdf/extract?async=1", {
      method: "POST",
      headers: { "Content-Type": "application/pdf", "X-Filename": file.name.replace(/[^\x20-\x7E]/g, "") },
      body: file,
    });
    if (start.doc_id) return start;
    const deadline = Date.now() + 95_000;
    let wait = 1000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, wait));
      wait = Math.min(3000, Math.round(wait * 1.4));
      const prog = await api(`/api/pdf/progress/${encodeURIComponent(start.task_id)}`);
      if (prog.message) onStatus?.(prog.message);
      if (prog.status === "done" && prog.result) return prog.result;
      if (prog.status === "error") throw new Error(prog.error || prog.message || "Could not read that PDF.");
    }
    throw new Error("PDF parsing timed out. Please try a shorter PDF.");
  }

  async function handlePdfUpload(file) {
    if (!file) return;
    if (window.WobbleDemo?.isActive() || window.WobbleApp?.isAccessLocked?.()) {
      $("pdf-file").value = "";
      return WobbleApp.requireUnlocked?.(null, { demoTrack: "practice" });
    }
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => handlePdfUpload(file), { demoTrack: "practice" })) {
      return;
    }
    $("pdf-error").textContent = "";
    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      $("pdf-error").textContent = "Please choose a .pdf file.";
      return;
    }
    if (file.size > 5_000_000) {
      $("pdf-error").textContent = "That PDF is over 5 MB. Export a smaller study guide PDF.";
      return;
    }

    $("pdf-file-label").textContent = file.name;
    $("pdf-loading").hidden = false;
    $("pdf-topics-card").hidden = true;
    try {
      const data = await extractPdfWithProgress(file, (msg) => { $("pdf-status").textContent = msg; });
      currentPdfDoc = data;
      renderPdfTopics(data);
      window.onPdfLoaded?.(data);
    } catch (error) {
      if (error?.authRequired) return;
      $("pdf-error").textContent = error.message;
    } finally {
      $("pdf-loading").hidden = true;
      $("pdf-status").textContent = "Reading your PDF and extracting role priorities...";
    }
  }

  function renderPdfTopics(doc) {
    const parserLabel = doc.parser === "sarvam_doc_ai"
      ? (doc.partial ? "Some pages could not be read" : "All pages read")
      : (doc.parser === "local_pypdf_fallback" ? "Text only, no scanned pages" : "Sample guide");
    $("pdf-doc-meta").textContent = `${doc.filename} · ${doc.pages} page${doc.pages === 1 ? "" : "s"} · ${parserLabel} · ${doc.topics.length} topics`;
    $("pdf-role-summary").textContent = doc.role_summary || "Extracted topics from your guide";
    const warnEl = $("pdf-warnings");
    if (doc.warnings && doc.warnings.length) {
      warnEl.textContent = doc.warnings.join(" ");
      warnEl.hidden = false;
    } else {
      warnEl.textContent = "";
      warnEl.hidden = true;
    }

    const grid = $("pdf-topics");
    grid.replaceChildren();
    for (const item of doc.topics) {
      const card = add(grid, "button", "pdf-topic-card", "");
      card.type = "button";
      const head = add(card, "div", "spread", "");
      add(head, "span", `mono ${item.kind === "behavioural" ? "lavender" : "amber"}`, item.kind);
      add(head, "span", "mono", item.priority === "high" ? "High priority" : "Supporting");
      add(card, "strong", "", item.title);
      add(card, "span", "small", item.summary);
      const loc = [item.source_page, item.source_heading].filter(Boolean).join(" · ");
      if (loc) add(card, "span", "mono pdf-source-tag", loc);
      card.onclick = () => startPdfTopic(item.id);
    }

    const qWrap = $("pdf-questions-wrap");
    const qList = $("pdf-questions");
    qList.replaceChildren();
    const questions = Array.isArray(doc.questions) ? doc.questions : [];
    if (questions.length) {
      for (const q of questions) {
        const beyond = q.source_type === "beyond_document";
        const btn = add(qList, "button", `pdf-question-card ${beyond ? "beyond" : ""}`, "");
        btn.type = "button";
        const row = add(btn, "div", "spread", "");
        add(row, "span", `mono ${beyond ? "lavender" : "amber"}`,
            beyond ? "Beyond document · AI follow-up" : `From document · ${q.source_page || "PDF source"}`);
        add(row, "span", "mono", q.priority === "high" ? "High priority" : "Practice");
        add(btn, "strong", "", q.prompt);
        if (q.source_excerpt) add(btn, "p", "pdf-excerpt", q.source_excerpt);
        btn.onclick = () => startPdfTopic(q.topic_id, q.id);
      }
      qWrap.hidden = false;
    } else {
      qWrap.hidden = true;
    }

    $("pdf-topics-card").hidden = false;
    $("pdf-topics-card").scrollIntoView({ block: "nearest" });
  }

  async function startPdfTopic(topicId, questionId = "") {
    if (!currentPdfDoc) return;
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => startPdfTopic(topicId, questionId), { demoTrack: "practice" })) {
      return;
    }
    $("pdf-error").textContent = "";
    $("pdf-starting").hidden = false;
    try {
      const res = await send("/api/pdf/start", {
        doc_id: currentPdfDoc.doc_id,
        topic_id: topicId,
        question_id: questionId || "",
        language: WobbleApp.getLanguage(),
      });
      if (res.kind === "behavioural") {
        openStarSession(res.session);
      } else {
        WobbleApp.startTechnicalTopic(res.topic, "warmup");
      }
    } catch (error) {
      if (error?.authRequired) return;
      $("pdf-error").textContent = error.message;
    } finally {
      $("pdf-starting").hidden = true;
    }
  }

  $("pdf-shuffle").onclick = () => {
    if (!currentPdfDoc?.topics?.length) return;
    const picked = currentPdfDoc.topics[Math.floor(Math.random() * currentPdfDoc.topics.length)];
    startPdfTopic(picked.id);
  };

  $("pdf-file").onchange = (e) => handlePdfUpload(e.target.files?.[0]);
  $("pdf-demo-btn").onclick = () => {
    currentPdfDoc = WobbleDemo.samplePdf();
    renderPdfTopics(currentPdfDoc);
    WobbleApp.toast("Loaded sample Backend guide (Free demo)");
  };
  const dropzone = document.querySelector(".dropzone");
  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("drag");
  });
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("drag"));
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("drag");
    handlePdfUpload(e.dataTransfer?.files?.[0]);
  });

  // ---- Learn Something New: Personalised Discovery & Listen Mode ----
  const STORAGE_PROFILE = "wobble_learn_profile_v1";
  const INTEREST_OPTIONS = [
    ["technology", "Technology"],
    ["ai", "AI"],
    ["cybersecurity", "Cybersecurity"],
    ["finance", "Finance"],
    ["psychology", "Psychology"],
    ["astronomy", "Astronomy"],
    ["history", "History"],
    ["art", "Art"],
    ["mythology", "Mythology"],
    ["astrology", "Astrology"],
    ["science", "Science"],
    ["general-knowledge", "General Knowledge"],
    ["surprise", "Surprise me"],
  ];

  let learnDifficulty = "beginner";
  let learnListenMode = false;
  let learnSession = null;
  let learnVoiceId = null;
  let learnCatalogSuggestions = [
    { id: "why-we-procrastinate", title: "Why Do We Procrastinate?", category: "psychology", category_label: "Psychology", difficulty: "beginner" },
    { id: "how-black-holes-form", title: "How Do Black Holes Form?", category: "astronomy", category_label: "Astronomy", difficulty: "beginner" },
    { id: "compound-interest", title: "What Is Compound Interest?", category: "finance", category_label: "Finance", difficulty: "beginner" },
    { id: "transformer-attention", title: "How AI Pays Attention to Words", category: "ai", category_label: "AI", difficulty: "beginner" },
  ];

  const readJson = (key, fallback) => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };
  const readStore = (key) => {
    const val = readJson(key, []);
    return Array.isArray(val) ? val : [];
  };
  const writeStore = (key, val) => {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {}
    window.WobbleApp?.syncNotebookNav();
    window.WobbleAccount?.changed(key);
  };

  function defaultProfile() {
    return {
      name: "",
      language: WobbleApp.getLanguagePref?.() || WobbleApp.getLanguage() || "",
      script: WobbleApp.getCaptionScript?.() || "roman",
      interests: ["psychology", "astronomy", "finance"],
      custom_interests: [],
      duration: 10,
      onboarded: false,
    };
  }

  let learnProfile = (() => {
    const saved = readJson(STORAGE_PROFILE, null);
    if (!saved || typeof saved !== "object") return defaultProfile();
    return {
      name: String(saved.name || "").slice(0, 40),
      language: String(saved.language || ""),
      script: saved.script === "native" ? "native" : "roman",
      interests: Array.isArray(saved.interests) ? saved.interests.slice(0, 14) : ["surprise"],
      custom_interests: Array.isArray(saved.custom_interests) ? saved.custom_interests.slice(0, 8) : [],
      duration: [5, 10, 15].includes(Number(saved.duration)) ? Number(saved.duration) : 10,
      onboarded: Boolean(saved.onboarded),
    };
  })();

  let draftProfile = { ...learnProfile, interests: [...learnProfile.interests], custom_interests: [...learnProfile.custom_interests] };

  function renderProfileEditor() {
    $("learn-pref-name").value = draftProfile.name || "";
    const langSel = $("learn-pref-lang");
    langSel.replaceChildren();
    for (const [code, label] of WobbleApp.getLanguages()) {
      add(langSel, "option", "", label).value = code;
    }
    langSel.value = draftProfile.language ?? WobbleApp.getLanguagePref?.() ?? WobbleApp.getLanguage() ?? "";
    const scriptSel = $("learn-pref-script");
    if (scriptSel) scriptSel.value = draftProfile.script === "native" ? "native" : "roman";
    const dispSel = $("learn-pref-display-lang");
    if (dispSel) {
      dispSel.replaceChildren();
      add(dispSel, "option", "", window.WobbleI18n ? WobbleI18n.t("lang.same_as_speech") : "Same as speech").value = "";
      for (const [code, label] of WobbleApp.getLanguages()) {
        if (code) add(dispSel, "option", "", label).value = code;
      }
      dispSel.value = WobbleApp.getDisplayLanguage?.() || "";
    }

    for (const btn of document.querySelectorAll(".seg-btn[data-learn-dur]")) {
      btn.setAttribute("aria-pressed", String(Number(btn.dataset.learnDur) === Number(draftProfile.duration)));
    }

    const totalSelected = draftProfile.interests.filter((x) => x !== "surprise").length + draftProfile.custom_interests.length;
    const countEl = $("learn-interest-count");
    if (countEl) {
      countEl.textContent = !totalSelected ? "" : window.WobbleI18n
        ? WobbleI18n.t("learn.selected_count", { n: totalSelected })
        : `${totalSelected} selected`;
    }

    const chips = $("learn-interest-chips");
    chips.replaceChildren();
    for (const [id, label] of INTEREST_OPTIONS) {
      const selected = draftProfile.interests.includes(id);
      const b = add(chips, "button", selected ? "chip interest-pill selected" : "chip interest-pill", "");
      b.type = "button";
      b.setAttribute("aria-pressed", String(selected));
      if (selected) add(b, "span", "pill-check", "✓ ");
      b.append(label);
      b.onclick = () => {
        draftProfile.name = $("learn-pref-name").value.slice(0, 40);
        draftProfile.language = $("learn-pref-lang").value;
        draftProfile.script = $("learn-pref-script")?.value === "native" ? "native" : "roman";
        if (id === "surprise") {
          draftProfile.interests = draftProfile.interests.includes("surprise") ? [] : ["surprise"];
        } else {
          draftProfile.interests = draftProfile.interests.filter((x) => x !== "surprise");
          draftProfile.interests = draftProfile.interests.includes(id)
            ? draftProfile.interests.filter((x) => x !== id)
            : [...draftProfile.interests, id];
        }
        renderProfileEditor();
      };
    }

    const customWrap = $("learn-custom-tags");
    customWrap.replaceChildren();
    for (const tag of draftProfile.custom_interests) {
      const chip = add(customWrap, "button", "chip interest-pill selected custom", "");
      chip.type = "button";
      chip.setAttribute("aria-pressed", "true");
      add(chip, "span", "pill-check", "✓ ");
      chip.append(`${tag} `);
      add(chip, "span", "pill-x", "×");
      chip.setAttribute("aria-label", `Remove ${tag}`);
      chip.onclick = () => {
        draftProfile.name = $("learn-pref-name").value.slice(0, 40);
        draftProfile.language = $("learn-pref-lang").value;
        draftProfile.script = $("learn-pref-script")?.value === "native" ? "native" : "roman";
        draftProfile.custom_interests = draftProfile.custom_interests.filter((t) => t !== tag);
        renderProfileEditor();
      };
    }
  }

  $("learn-pref-name").oninput = () => {
    draftProfile.name = $("learn-pref-name").value.slice(0, 40);
  };
  $("learn-pref-lang").onchange = () => {
    draftProfile.language = $("learn-pref-lang").value;
  };

  function renderLearnSuggestions() {
    const box = $("learn-suggestions");
    if (!box) return;
    box.replaceChildren();
    const seenTitles = new Set(readStore(STORAGE_SEEN).map((s) => String(s).toLowerCase()));
    const ints = new Set(learnProfile.interests.map((x) => x.toLowerCase()));
    const matching = learnCatalogSuggestions.filter(
      (s) => !seenTitles.has(s.title.toLowerCase()) && (ints.has("surprise") || ints.size === 0 || ints.has(s.category)),
    );
    const pool = matching.length >= 3 ? matching : learnCatalogSuggestions.filter((s) => !seenTitles.has(s.title.toLowerCase()));
    const picks = (pool.length ? pool : learnCatalogSuggestions).slice(0, 3);

    for (const custom of learnProfile.custom_interests.slice(0, 2)) {
      const btn = add(box, "button", "suggestion-pill", custom);
      btn.type = "button";
      btn.onclick = () => {
        $("learn-custom").value = custom;
        shuffleConcept();
      };
    }
    for (const item of picks) {
      const btn = add(box, "button", "suggestion-pill", item.title);
      btn.type = "button";
      btn.onclick = () => {
        $("learn-custom").value = item.title;
        shuffleConcept();
      };
    }
  }

  function updateLearnMeta() {
    const seen = readStore(STORAGE_SEEN);
    const saved = readStore(STORAGE_SAVED);
    const who = learnProfile.name ? `${learnProfile.name} · ` : "";
    $("learn-progress-text").textContent = `${who}${seen.length} explored · ${saved.length} saved · ${learnProfile.duration} min`;
    $("learn-title").textContent = learnProfile.name
      ? `What should we explore next, ${learnProfile.name}?`
      : "No syllabus, just one good idea at a time.";
    const isSaved = learnSession && saved.some((s) => s.title.toLowerCase() === learnSession.title.toLowerCase());
    $("learn-save").setAttribute("aria-pressed", String(Boolean(isSaved)));
    $("learn-save").lastElementChild.textContent = isSaved ? "Saved" : "Save";
    $("learn-revisit-btn").hidden = saved.length === 0 && seen.length === 0;
    $("learn-onboarding").hidden = learnProfile.onboarded;
    renderLearnSuggestions();
  }

  function saveDiscoveryEntry(entry, completed = false) {
    if (!entry?.title) return;
    const saved = readStore(STORAGE_SAVED);
    const idx = saved.findIndex((s) => s.title.toLowerCase() === entry.title.toLowerCase());
    const next = {
      title: entry.title,
      category_label: entry.category_label || "Discovery",
      difficulty: entry.difficulty || "beginner",
      takeaway: entry.takeaway || (idx >= 0 ? saved[idx].takeaway : ""),
      completed: completed || (idx >= 0 ? Boolean(saved[idx].completed) : false),
      saved_at: Date.now(),
    };
    if (idx >= 0) saved[idx] = next;
    else saved.unshift(next);
    writeStore(STORAGE_SAVED, saved.slice(0, 40));
  }

  function renderSavedList() {
    const saved = readStore(STORAGE_SAVED);
    const list = $("learn-saved-list");
    list.replaceChildren();
    if (!saved.length) {
      add(list, "li", "small", "No discoveries saved yet. Explore a concept or tap Save to revisit later.");
      return;
    }
    for (const item of saved) {
      const li = add(list, "li", "saved-item", "");
      const info = add(li, "div", "", "");
      add(info, "strong", "", item.title);
      add(info, "span", "mono", `${item.category_label} · ${item.difficulty}${item.completed ? " · Completed" : ""}`);
      if (item.takeaway) add(info, "p", "small", item.takeaway);
      const actions = add(li, "div", "row", "");
      const openBtn = add(actions, "button", "pill", "Revisit");
      openBtn.type = "button";
      openBtn.onclick = () => {
        $("learn-saved-drawer").hidden = true;
        $("learn-custom").value = item.title;
        shuffleConcept();
      };
      const rmBtn = add(actions, "button", "text", "Remove");
      rmBtn.type = "button";
      rmBtn.onclick = () => {
        writeStore(STORAGE_SAVED, readStore(STORAGE_SAVED).filter((s) => s.title !== item.title));
        renderSavedList();
        updateLearnMeta();
      };
    }
  }

  for (const btn of document.querySelectorAll(".seg-btn[data-diff]")) {
    btn.onclick = () => {
      learnDifficulty = btn.dataset.diff;
      for (const other of document.querySelectorAll(".seg-btn[data-diff]")) {
        other.setAttribute("aria-pressed", String(other === btn));
      }
    };
  }

  function syncLearnListenUi() {
    for (const b of document.querySelectorAll(".seg-btn[data-learn-mode]")) {
      b.setAttribute("aria-pressed", String((b.dataset.learnMode === "listen") === learnListenMode));
    }
    $("learn-listen-bar").hidden = !learnListenMode;
    $("learn-talk").hidden = learnListenMode;
    $("learn-quick-chips").hidden = learnListenMode;
    if (learnListenMode) {
      stopHandsFree?.();
      if (activeRecorder) activeRecorder.cancel();
    }
  }

  function switchLearnMode(nextListen) {
    const wasListen = learnListenMode;
    if (nextListen === wasListen) return;

    const inActiveSession = Boolean(
      learnSession && !$("learn-stage").hidden && $("learn").dataset.learnView !== "recap"
    );

    if (nextListen) {
      // Switching to Just listen: stop mic/hands-free immediately, keep topic/history/timer/language
      stopHandsFree?.();
      if (activeRecorder) {
        const rec = activeRecorder;
        activeRecorder = null;
        rec.cancel();
      }
      try { if (typeof mic !== "undefined" && mic) mic.close(); } catch {}
      learnListenStopped = false;
      learnListenRunId += 1;
      learnListenMode = true;
      syncLearnListenUi();
      if (inActiveSession) {
        setLearnView("listen");
        renderJourneyProgress();
        // If audio is not currently playing, continue seamlessly into narrated flow
        if (journeyAudio.paused && !learnLoading) {
          const total = learnSession?.plan?.segments?.length || 0;
          if (total && learnSegIndex + 1 < total) {
            playSegmentAt(learnSegIndex + 1);
          } else if (learnVoiceId) {
            playLearnVoice(learnVoiceId, learnActiveAudioSrc);
          }
        }
        WobbleApp.toast("Switched to Just listen. Continuing from the same topic.");
      } else {
        WobbleApp.toast("Just listen mode: calm audio with no speaking prompts.");
      }
    } else {
      // Switching to Conversation: pause playback, prevent auto-advance, resume from same context
      learnListenStopped = true;
      learnListenRunId += 1;
      stopJourneyAudio();
      learnListenMode = false;
      syncLearnListenUi();
      if (inActiveSession) {
        setLearnView("session");
        renderJourneyProgress();
        $("learn-status").textContent = "Playback paused. Respond out loud, tap Start conversation, or type below to continue.";
        WobbleApp.toast("Switched to Conversation. Your place and history are saved.");
      } else {
        WobbleApp.toast("Conversation mode active.");
      }
    }
  }

  for (const btn of document.querySelectorAll(".seg-btn[data-learn-mode]")) {
    btn.onclick = () => switchLearnMode(btn.dataset.learnMode === "listen");
  }

  for (const btn of document.querySelectorAll(".seg-btn[data-learn-dur]")) {
    btn.onclick = () => {
      draftProfile.duration = Number(btn.dataset.learnDur) || 10;
      for (const other of document.querySelectorAll(".seg-btn[data-learn-dur]")) {
        other.setAttribute("aria-pressed", String(other === btn));
      }
    };
  }

  function addCustomInterestFromInput() {
    draftProfile.name = $("learn-pref-name").value.slice(0, 40);
    draftProfile.language = $("learn-pref-lang").value;
    draftProfile.script = $("learn-pref-script")?.value === "native" ? "native" : "roman";
    const val = $("learn-custom-interest").value.trim().slice(0, 40);
    if (!val) return;
    if (!draftProfile.custom_interests.some((t) => t.toLowerCase() === val.toLowerCase())) {
      draftProfile.custom_interests = [...draftProfile.custom_interests, val].slice(0, 12);
    }
    $("learn-custom-interest").value = "";
    renderProfileEditor();
  }
  $("learn-add-interest").onclick = addCustomInterestFromInput;
  $("learn-custom-interest").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addCustomInterestFromInput();
    }
  });

  $("learn-profile-toggle").onclick = () => {
    const box = $("learn-onboarding");
    if (box.hidden) {
      draftProfile = { ...learnProfile, interests: [...learnProfile.interests], custom_interests: [...learnProfile.custom_interests] };
      renderProfileEditor();
      box.hidden = false;
    } else {
      box.hidden = true;
    }
  };

  $("learn-profile-skip").onclick = () => {
    learnProfile.onboarded = true;
    writeStore(STORAGE_PROFILE, learnProfile);
    $("learn-onboarding").hidden = true;
    updateLearnMeta();
  };

  $("learn-profile-save").onclick = () => {
    draftProfile.name = $("learn-pref-name").value.trim().slice(0, 40);
    draftProfile.language = $("learn-pref-lang").value;
    draftProfile.script = $("learn-pref-script")?.value === "native" ? "native" : "roman";
    draftProfile.onboarded = true;
    learnProfile = { ...draftProfile, interests: [...draftProfile.interests], custom_interests: [...draftProfile.custom_interests] };
    writeStore(STORAGE_PROFILE, learnProfile);
    WobbleApp.setLanguage?.(learnProfile.language);
    WobbleApp.setCaptionScript?.(learnProfile.script);
    if ($("learn-pref-display-lang")) {
      WobbleApp.setDisplayLanguage?.($("learn-pref-display-lang").value);
    }
    $("learn-onboarding").hidden = true;
    updateLearnMeta();
    WobbleApp.toast("Learning preferences saved locally");
  };

  $("learn-saved-toggle").onclick = () => {
    const open = $("learn-saved-drawer").hidden;
    if (open) renderSavedList();
    $("learn-saved-drawer").hidden = !open;
  };
  $("learn-saved-close").onclick = () => ($("learn-saved-drawer").hidden = true);
  $("learn-reset-history").onclick = () => {
    writeStore(STORAGE_SEEN, []);
    writeStore(STORAGE_SAVED, []);
    renderSavedList();
    updateLearnMeta();
    WobbleApp.toast("Your discoveries history cleared.");
  };

  $("learn-save").onclick = () => {
    if (!learnSession) return;
    const saved = readStore(STORAGE_SAVED);
    const exists = saved.some((s) => s.title.toLowerCase() === learnSession.title.toLowerCase());
    if (exists) {
      writeStore(STORAGE_SAVED, saved.filter((s) => s.title.toLowerCase() !== learnSession.title.toLowerCase()));
      WobbleApp.toast("Removed from Your discoveries");
    } else {
      saveDiscoveryEntry({
        title: learnSession.title,
        category_label: learnSession.category_label,
        difficulty: learnSession.difficulty,
        takeaway: learnSession.cards?.takeaway || "",
      }, learnSession.stage === "completed");
      WobbleApp.toast("Saved to Your discoveries");
    }
    updateLearnMeta();
  };

  const HF_MAX_TURNS = 10;
  let hfActive = false;
  let hfPaused = false;
  let hfBusy = false;
  let hfTurns = 0;
  let hfStartedAt = 0;
  let hfSilenceStreak = 0;
  let hfRunId = 0;
  let hfTimer = null;
  let learnActiveAudioSrc = "";
  let preloadedQueue = [];
  let preloadIndex = -1;
  let learnLoading = false;
  let learnLoadTimer = null;
  let learnLoadReqId = 0;
  let learnLastRetryFn = null;
  let learnClickAt = 0;
  let learnSegIndex = 0;
  let learnSegCache = {};
  let learnPrefetching = false;
  let learnActiveSec = 0;
  let learnTimerHandle = null;
  let learnTimerPaused = false;
  let learnListenStopped = false;
  let learnListenRunId = 0;
  let learnInPreloaded = false;
  let learnPrefetchStopped = false;

  function setListenStatus(msg = "") {
    if (msg && $("learn-status")) $("learn-status").textContent = msg;
    const st = $("learn-preload-status");
    if (st) st.textContent = msg;
  }

  function formatSec(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, "0")}`;
  }

  function showLearnLoader(msgKey, fallbackText, retryFn = null) {
    const el = $("learn-loader");
    if (!el) return;
    const text = window.WobbleI18n ? WobbleI18n.t(msgKey) : fallbackText;
    $("learn-loader-text").textContent = text;
    $("learn-loader-retry").hidden = true;
    $("learn-loader-cancel").hidden = true;
    el.hidden = false;
    learnLastRetryFn = retryFn;
    clearTimeout(learnLoadTimer);
    learnLoadTimer = setTimeout(() => {
      if (!el.hidden) {
        $("learn-loader-text").textContent = "Still working; this is taking a little longer than usual.";
        $("learn-loader-retry").hidden = !retryFn;
        $("learn-loader-cancel").hidden = false;
      }
    }, 9000);
  }

  function hideLearnLoader() {
    clearTimeout(learnLoadTimer);
    learnLoadTimer = null;
    const el = $("learn-loader");
    if (el) el.hidden = true;
  }

  $("learn-loader-cancel")?.addEventListener("click", () => {
    learnLoadReqId += 1;
    learnLoading = false;
    hideLearnLoader();
    if ($("learn-begin")) $("learn-begin").disabled = false;
    $("learn-shuffle").disabled = false;
    $("learn-next-concept").disabled = false;
    $("learn-listen-next").disabled = false;
  });
  $("learn-loader-retry")?.addEventListener("click", () => {
    const fn = learnLastRetryFn;
    hideLearnLoader();
    if (fn) fn();
  });

  function showOriginalTranscript(line) {
    const wrap = $("learn-original-wrap");
    const txt = $("learn-original-text");
    if (!wrap || !txt) return;
    if (line?.original_text && line.original_text !== line.text) {
      txt.textContent = line.original_text;
      wrap.hidden = false;
    } else {
      txt.textContent = "";
      wrap.hidden = true;
    }
  }

  function stopJourneyTimer() {
    if (learnTimerHandle) {
      clearInterval(learnTimerHandle);
      learnTimerHandle = null;
    }
  }

  function startJourneyTimer() {
    stopJourneyTimer();
    learnTimerPaused = false;
    learnTimerHandle = setInterval(() => {
      if (!learnSession || learnTimerPaused || document.body.dataset.screen !== "learn") return;
      learnActiveSec += 1;
      renderJourneyProgress();
    }, 1000);
  }

  function renderJourneyProgress() {
    const bar = $("learn-journey-bar");
    const plan = learnSession?.plan;
    if (!bar || !plan?.segments?.length) {
      if (bar) bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const total = plan.segments.length;
    const idx = Math.min(total - 1, Math.max(0, learnSegIndex));
    const rem = Math.max(0, (plan.target_seconds || 300) - learnActiveSec);
    $("learn-seg-label").textContent = `Part ${idx + 1} of ${total} · ${plan.segments[idx].title}`;
    $("learn-timer-label").textContent = learnTimerPaused
      ? `${formatSec(learnActiveSec)} elapsed · Paused`
      : `${formatSec(learnActiveSec)} elapsed · ~${formatSec(rem)} left`;
    $("learn-journey-fill").style.width = `${Math.round(((idx + 1) / total) * 100)}%`;
    const pills = $("learn-seg-pills");
    pills.replaceChildren();
    for (const seg of plan.segments) {
      const cls = seg.index === idx ? "seg-dot active" : seg.index < idx ? "seg-dot done" : "seg-dot";
      const s = add(pills, "span", cls, seg.title);
      s.title = `Part ${seg.index + 1}: ${seg.title}`;
    }
  }

  async function fetchSegment(idx, extend = false) {
    if (!learnSession?.session_id) return null;
    if (!extend && learnSegCache[idx]) return learnSegCache[idx];
    const data = await send("/api/learn/segment", {
      session_id: learnSession.session_id,
      index: idx,
      language: WobbleApp.getLanguage(),
      extend,
    });
    if (data?.plan) learnSession.plan = data.plan;
    if (extend && data) {
      for (const k of Object.keys(learnSegCache)) {
        if (Number(k) >= data.index) delete learnSegCache[k];
      }
      learnPrefetchStopped = false;
    }
    if (data) learnSegCache[data.index] = data;
    return data;
  }

  async function prefetchNextSegment() {
    if (learnPrefetching || learnPrefetchStopped || learnListenStopped || learnInPreloaded || !learnSession?.plan?.segments) return;
    if (window.WobbleDemo?.isActive()) return;
    if (document.body.dataset.screen !== "learn") return;
    const nextIdx = learnSegIndex + 1;
    if (nextIdx >= learnSession.plan.segments.length || learnSegCache[nextIdx]) return;
    const runToken = learnListenRunId;
    learnPrefetching = true;
    try {
      await fetchSegment(nextIdx, false);
    } catch (err) {
      if (err?.status === 429 || err?.status === 401 || err?.status === 403 || runToken !== learnListenRunId) {
        learnPrefetchStopped = true;
      }
    } finally {
      learnPrefetching = false;
    }
  }

  async function playSegmentAt(idx, extend = false, opts = {}) {
    if (!learnSession || learnLoading) return;
    if (opts.auto && (learnListenStopped || !learnListenMode || document.body.dataset.screen !== "learn")) return;
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => playSegmentAt(idx, extend, { auto: false }), { demoTrack: "learn" })) {
      learnListenStopped = true;
      learnTimerPaused = true;
      renderJourneyProgress();
      return;
    }
    const reqId = ++learnLoadReqId;
    const runToken = opts.auto ? learnListenRunId : ++learnListenRunId;
    if (!opts.auto) learnListenStopped = false;
    learnLoading = true;
    showLearnLoader("learn.loading_next", "Gathering your next discovery…", () => playSegmentAt(idx, extend));
    try {
      const seg = await fetchSegment(idx, extend);
      if (reqId !== learnLoadReqId || runToken !== learnListenRunId || !seg) return;
      if (opts.auto && (learnListenStopped || !learnListenMode || document.body.dataset.screen !== "learn")) return;
      learnSegIndex = seg.index;
      learnVoiceId = seg.line?.voice || null;
      $("learn-concept-title").textContent = seg.title || learnSession.title;
      $("learn-wobble-line").textContent = seg.line?.text || seg.summary || "";
      showOriginalTranscript(seg.line);
      appendLearnTurn("Wobble", seg.line?.text || seg.summary);
      if (seg.kind === "application") {
        $("learn-puzzle-card").hidden = false;
        $("learn-puzzle-text").textContent = seg.summary || learnSession.application_question;
        learnSession.stage = "question";
        renderLearnQuickChips("question");
      } else if (seg.done) {
        learnSession.stage = "completed";
        showLearnRecap(seg.summary || learnSession.cards?.takeaway);
        saveDiscoveryEntry({
          title: learnSession.title,
          category_label: learnSession.category_label,
          difficulty: learnSession.difficulty,
          takeaway: seg.summary || learnSession.cards?.takeaway || "",
        }, true);
        updateLearnMeta();
        renderLearnQuickChips("completed");
      } else {
        renderLearnQuickChips("lesson");
      }
      renderJourneyProgress();
      hideLearnLoader();
      if (learnListenMode) setListenStatus("");
      playLearnVoice(learnVoiceId);
      if (!seg.done) prefetchNextSegment();
    } catch (err) {
      if (reqId !== learnLoadReqId) return;
      hideLearnLoader();
      learnListenStopped = true;
      learnTimerPaused = true;
      if (err?.status === 429 || err?.status === 401 || err?.status === 403) learnPrefetchStopped = true;
      renderJourneyProgress();
      if (err?.authRequired) return;
      const msg = err.message || "Could not load the next part right now.";
      setListenStatus(msg);
      pose($("learn-wobble"), "confused");
    } finally {
      if (reqId === learnLoadReqId) learnLoading = false;
    }
  }

  $("learn-seg-skip")?.addEventListener("click", () => {
    stopJourneyAudio();
    learnListenStopped = false;
    const total = learnSession?.plan?.segments?.length || 0;
    if (learnSegIndex + 1 < total) playSegmentAt(learnSegIndex + 1);
    else shuffleConcept();
  });
  $("learn-seg-extend")?.addEventListener("click", () => {
    stopJourneyAudio();
    learnListenStopped = false;
    playSegmentAt(learnSegIndex + 1, true);
  });

  stopAllHooks.push(() => {
    learnLoading = false;
    learnLoadReqId += 1;
    learnListenStopped = true;
    learnListenRunId += 1;
    learnTimerPaused = true;
    stopJourneyTimer();
    hideLearnLoader();
  });

  function revokePreloadedQueue() {
    for (const item of preloadedQueue) {
      if (item.blobUrl) URL.revokeObjectURL(item.blobUrl);
    }
    preloadedQueue = [];
    preloadIndex = -1;
    const st = $("learn-preload-status");
    if (st) st.textContent = "";
  }

  function detectLearnVoiceCommand(text) {
    const raw = String(text || "").trim().toLowerCase();
    if (!raw) return "";
    const words = raw.split(/\s+/).filter(Boolean);
    if (words.length > 4 && !/^(please|wobble)\s/.test(raw)) return "";
    if (/^(stop|bandh|band|ruk|thobho)\b|બંધ|થોભો|रोको|बंद/.test(raw) || /\b(stop now|please stop|bandh karo)\b/.test(raw)) return "stop";
    if (/^(pause|wait|thamb|roko)\b|વિરામ|રોકાવ|रुक/.test(raw)) return "pause";
    if (/\b(repeat|say again|fari|phari|fari thi|dubara)\b|ફરી|ફરીથી|दोबारा/.test(raw)) return "repeat";
    if (/\b(simpler|simple|easier|easy|saral|sadi|sahelu|aasan|samjhao)\b|સરળ|સહેલું|आसान|सरल/.test(raw)) return "simpler";
    if (/^(next|skip|aagad|agla|biju|naya)\b|આગળ|બીજું|अगला/.test(raw) || /\b(next topic|skip this|biju topic)\b/.test(raw)) return "next";
    return "";
  }

  function updateHandsFreeUi(stateLabel = "Idle", statusMsg = "") {
    const bar = $("learn-handsfree-bar");
    const btn = $("learn-converse-btn");
    const pauseBtn = $("learn-hf-pause");
    if (!bar || !btn) return;
    bar.hidden = !hfActive;
    btn.setAttribute("aria-pressed", String(hfActive));
    btn.textContent = hfActive ? "Conversation on" : "Start conversation";
    $("learn-hf-state").textContent = stateLabel;
    $("learn-hf-turns").textContent = `Turn ${hfTurns} / ${HF_MAX_TURNS}`;
    if (pauseBtn) pauseBtn.textContent = hfPaused ? "Resume" : "Pause";
    if (statusMsg) $("learn-hf-status").textContent = statusMsg;
  }

  function stopHandsFree(reason = "") {
    hfRunId += 1;
    if (hfTimer) {
      clearTimeout(hfTimer);
      hfTimer = null;
    }
    hfActive = false;
    hfPaused = false;
    hfBusy = false;
    hfSilenceStreak = 0;
    if (activeRecorder) {
      const rec = activeRecorder;
      activeRecorder = null;
      rec.cancel();
    }
    try {
      if (typeof mic !== "undefined" && mic) mic.close();
    } catch {}
    updateHandsFreeUi("Idle", reason);
    if (reason) $("learn-status").textContent = reason;
  }

  stopAllHooks.push(() => stopHandsFree());

  function pauseHandsFree(reason = "Paused. Tap Resume or Start conversation when ready.") {
    hfRunId += 1;
    if (hfTimer) {
      clearTimeout(hfTimer);
      hfTimer = null;
    }
    hfPaused = true;
    hfBusy = false;
    if (activeRecorder) {
      const rec = activeRecorder;
      activeRecorder = null;
      rec.cancel();
    }
    try {
      if (typeof mic !== "undefined" && mic) mic.close();
    } catch {}
    stopJourneyAudio();
    updateHandsFreeUi("Paused", reason);
    pose($("learn-wobble"), "idle");
  }

  function scheduleHandsFreeListen(delayMs = 340) {
    if (!hfActive || hfPaused || learnListenMode) return;
    if (hfTurns >= HF_MAX_TURNS) {
      stopHandsFree(`Reached the ${HF_MAX_TURNS}-turn cap for this hands-free session.`);
      return;
    }
    const maxMs = Math.min(20, Number(learnProfile.duration) || 10) * 60_000;
    if (hfStartedAt && Date.now() - hfStartedAt > maxMs) {
      stopHandsFree("Reached your session time cap. Tap Start conversation anytime for a fresh round.");
      return;
    }
    if (hfTimer) clearTimeout(hfTimer);
    const runToken = hfRunId;
    hfTimer = setTimeout(() => {
      hfTimer = null;
      if (runToken === hfRunId) runHandsFreeTurn(runToken);
    }, delayMs);
  }

  async function runHandsFreeTurn(runToken) {
    if (!hfActive || hfPaused || hfBusy || learnListenMode || runToken !== hfRunId) return;
    if (!CAN_LISTEN) {
      stopHandsFree("Hands-free voice requires microphone recording, which this browser cannot open. Please type or use voice dictation.");
      return;
    }
    if (!journeyAudio.paused) return;
    if (!learnSession) {
      await shuffleConcept();
      return;
    }
    hfBusy = true;
    updateHandsFreeUi("Listening", "Listening for your reply (say 'next', 'repeat', 'simpler', 'pause', or 'stop')...");
    pose($("learn-wobble"), "listening");

    try {
      await openMic();
    } catch (error) {
      hfBusy = false;
      if (runToken !== hfRunId) return;
      stopHandsFree(micProblem(error));
      return;
    }
    if (!hfActive || hfPaused || runToken !== hfRunId) {
      hfBusy = false;
      try { if (typeof mic !== "undefined" && mic) mic.close(); } catch {}
      return;
    }

    const clip = listen({
      handsFree: true,
      transcribe,
      turnSilenceMs: 2200,
      onTick: (sec) => {
        if (runToken === hfRunId) $("learn-hf-state").textContent = `Listening ${sec}s`;
      },
      onQuiet: (quiet) => {
        if (quiet && runToken === hfRunId) $("learn-hf-status").textContent = "Speak naturally when ready, or say 'pause' / 'stop'.";
      },
      onText: (partial) => {
        if (runToken === hfRunId && partial) $("learn-words").value = partial.slice(0, 3500);
      },
    });
    activeRecorder = clip;

    let spoken = "";
    try {
      spoken = (await clip.text).trim();
    } catch (error) {
      if (error?.message === "cancelled" || runToken !== hfRunId) return;
      hfSilenceStreak += 1;
      hfBusy = false;
      if (activeRecorder === clip) activeRecorder = null;
      try { if (typeof mic !== "undefined" && mic) mic.close(); } catch {}
      if (hfSilenceStreak >= 2) {
        pauseHandsFree("Paused after quiet air so we do not burn credits. Tap Resume when ready.");
      } else {
        updateHandsFreeUi("Listening", "Did not catch speech. Listening once more, or say 'pause'.");
        scheduleHandsFreeListen(500);
      }
      return;
    } finally {
      if (activeRecorder === clip) activeRecorder = null;
      try { if (typeof mic !== "undefined" && mic) mic.close(); } catch {}
    }

    if (!hfActive || hfPaused || runToken !== hfRunId) {
      hfBusy = false;
      return;
    }

    hfSilenceStreak = 0;
    const cmd = detectLearnVoiceCommand(spoken);
    if (cmd === "stop") {
      hfBusy = false;
      stopHandsFree("Hands-free conversation stopped.");
      return;
    }
    if (cmd === "pause") {
      hfBusy = false;
      pauseHandsFree("Paused on your command. Tap Resume when ready.");
      return;
    }
    if (cmd === "repeat") {
      hfBusy = false;
      updateHandsFreeUi("Speaking", "Repeating Wobble's last explanation...");
      playLearnVoice(learnVoiceId, learnActiveAudioSrc);
      return;
    }
    if (cmd === "next") {
      hfTurns += 1;
      hfBusy = false;
      updateHandsFreeUi("Processing", "Shuffling to the next discovery...");
      await shuffleConcept();
      return;
    }
    if (cmd === "simpler") {
      hfTurns += 1;
      updateHandsFreeUi("Processing", "Asking Wobble for a simpler explanation...");
      await sendLearnTurn("", "simpler");
      hfBusy = false;
      return;
    }

    hfTurns += 1;
    updateHandsFreeUi("Processing", "Transcribing and checking your answer...");
    $("learn-words").value = spoken;
    await sendLearnTurn(spoken, "");
    hfBusy = false;
  }

  function buildLearnVoiceHandlers() {
    return {
      onPlay: () => {
        if (learnClickAt) {
          const latencyMs = Math.round(performance.now() - learnClickAt);
          window.__wobbleLastFirstAudioMs = latencyMs;
          learnClickAt = 0;
        }
        learnTimerPaused = false;
        pose($("learn-wobble"), "talking");
        $("learn-speak-bars").classList.add("talking");
        $("learn-hear").lastElementChild.textContent = window.WobbleI18n ? WobbleI18n.t("learn.pause") : "Pause";
        $("learn-listen-play").lastElementChild.textContent = window.WobbleI18n ? WobbleI18n.t("learn.pause") : "Pause";
        $("learn-interrupt").hidden = learnListenMode;
        if (hfActive && !hfPaused) updateHandsFreeUi("Speaking", "Wobble is speaking...");
      },
      onStop: (result = {}) => {
        pose($("learn-wobble"), learnSession?.stage === "question" ? "asking" : learnSession?.stage === "completed" ? "celebrating" : "listening");
        $("learn-speak-bars").classList.remove("talking");
        $("learn-hear").lastElementChild.textContent = window.WobbleI18n ? WobbleI18n.t("learn.speak") : "Speak";
        $("learn-listen-play").lastElementChild.textContent = "Play";
        $("learn-interrupt").hidden = true;
        if (!result.finished) {
          learnTimerPaused = true;
          renderJourneyProgress();
          if (learnListenMode && !result.stopped && result.errored) {
            learnListenStopped = true;
            setListenStatus("Audio paused. Tap Play to continue listening.");
          }
          return;
        }
        if (learnListenStopped || document.body.dataset.screen !== "learn") {
          learnTimerPaused = true;
          renderJourneyProgress();
          return;
        }
        if (learnInPreloaded) {
          if (learnListenMode && preloadIndex + 1 < preloadedQueue.length) {
            displayPreloadedLesson(preloadIndex + 1);
          } else {
            learnListenStopped = true;
            learnTimerPaused = true;
            renderJourneyProgress();
            setListenStatus("Finished all preloaded lessons.");
          }
          return;
        }
        if (learnListenMode && learnSession?.plan?.segments?.length) {
          const segments = learnSession.plan.segments;
          let nextIdx = learnSegIndex + 1;
          if (nextIdx >= segments.length) {
            learnListenStopped = true;
            learnTimerPaused = true;
            renderJourneyProgress();
            return;
          }
          const targetSec = Number(learnSession.plan.target_seconds) || 0;
          if (targetSec > 0 && learnActiveSec >= targetSec && segments[nextIdx].kind !== "recap") {
            const recapIdx = segments.findIndex((s) => s.kind === "recap");
            if (recapIdx > learnSegIndex) nextIdx = recapIdx;
          }
          playSegmentAt(nextIdx, false, { auto: true });
          return;
        }
        if (hfActive && !hfPaused && !hfBusy && !learnListenMode) {
          scheduleHandsFreeListen(360);
        }
      },
    };
  }

  function playLearnVoice(voiceId, srcOverride = "") {
    if (!voiceId && !srcOverride) return;
    learnActiveAudioSrc = srcOverride || "";
    playJourneyVoice(voiceId, buildLearnVoiceHandlers(), srcOverride);
  }

  function resumeLearnVoice() {
    learnListenStopped = false;
    learnTimerPaused = false;
    renderJourneyProgress();
    resumeJourneyVoice(buildLearnVoiceHandlers());
  }

  $("learn-converse-btn").onclick = async () => {
    if (window.WobbleDemo?.isActive() || window.WobbleApp?.isAccessLocked?.()) {
      return WobbleApp.requireUnlocked?.(() => $("learn-converse-btn").click(), { demoTrack: "learn" });
    }
    if (hfActive) {
      stopHandsFree("Hands-free conversation stopped.");
      return;
    }
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => $("learn-converse-btn").click(), { demoTrack: "learn" })) {
      return;
    }
    if (!CAN_LISTEN) {
      $("learn-status").textContent = "This browser does not support automatic microphone recording. Use the text box below instead.";
      $("learn-words").focus();
      return;
    }
    if (learnListenMode) {
      learnListenMode = false;
      syncLearnListenUi();
    }
    try {
      await openMic();
      try { if (typeof mic !== "undefined" && mic) mic.close(); } catch {}
    } catch (error) {
      $("learn-status").textContent = micProblem(error);
      return;
    }
    hfActive = true;
    hfPaused = false;
    hfBusy = false;
    hfTurns = 0;
    hfSilenceStreak = 0;
    hfStartedAt = Date.now();
    updateHandsFreeUi(learnSession ? "Listening" : "Starting", "Hands-free mode active. Listening after Wobble speaks.");
    if (!learnSession) {
      await shuffleConcept();
    } else if (journeyAudio.paused) {
      scheduleHandsFreeListen(250);
    }
  };

  $("learn-hf-pause").onclick = () => {
    if (!hfActive) return;
    if (hfPaused) {
      hfPaused = false;
      hfSilenceStreak = 0;
      updateHandsFreeUi("Listening", "Resuming hands-free listening...");
      if (journeyAudio.paused) scheduleHandsFreeListen(250);
    } else {
      pauseHandsFree();
    }
  };
  $("learn-hf-stop").onclick = () => stopHandsFree("Hands-free conversation stopped.");

  function displayPreloadedLesson(idx) {
    const item = preloadedQueue[idx];
    if (!item) return false;
    preloadIndex = idx;
    learnInPreloaded = true;
    learnListenStopped = false;
    learnListenRunId += 1;
    learnSegIndex = 0;
    learnSegCache = {};
    learnActiveSec = 0;
    learnTimerPaused = false;
    const data = item.data;
    learnSession = data;
    learnVoiceId = data.line?.voice || null;
    $("learn-empty").hidden = true;
    $("learn-stage").hidden = false;
    setLearnView(learnListenMode ? "listen" : "session");
    $("learn-badge").textContent = `${data.category_label} · ${data.difficulty} · Preloaded`;
    $("learn-concept-title").textContent = data.title;
    $("learn-wobble-line").textContent = data.line?.text || data.cards.hook;
    $("learn-explanation").textContent = data.cards.explanation;
    $("learn-analogy").textContent = data.cards.analogy;
    $("learn-example").textContent = data.cards.example;
    $("learn-epistemic").hidden = !data.epistemic_note;
    if (data.epistemic_note) $("learn-epistemic").textContent = data.epistemic_note;
    $("learn-turns").replaceChildren();
    appendLearnTurn("Wobble", data.line?.text);
    if (!learnListenMode) showLearnRecap(data.cards?.takeaway);
    if ($("learn-journey-bar")) $("learn-journey-bar").hidden = true;
    $("learn-preload-status").textContent = `Preloaded lesson ${idx + 1} of ${preloadedQueue.length} ready for offline listening.`;
    playLearnVoice(learnVoiceId, item.blobUrl);
    return true;
  }

  $("learn-preload-btn").onclick = async () => {
    if (window.WobbleDemo?.isActive() || window.WobbleApp?.isAccessLocked?.()) {
      return WobbleApp.requireUnlocked?.(() => $("learn-preload-btn").click(), { demoTrack: "learn" });
    }
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => $("learn-preload-btn").click(), { demoTrack: "learn" })) {
      return;
    }
    const btn = $("learn-preload-btn");
    const status = $("learn-preload-status");
    btn.disabled = true;
    status.textContent = "Downloading 2 audio lessons before you head out...";
    revokePreloadedQueue();
    const seen = readStore(STORAGE_SEEN);
    const localSeen = [...seen];
    const items = [];
    try {
      for (let i = 0; i < 2; i += 1) {
        const data = await send("/api/learn/shuffle", {
          category: $("learn-category").value || "any",
          difficulty: learnDifficulty,
          custom_topic: "",
          language: WobbleApp.getLanguage(),
          seen: localSeen.slice(-50),
          interests: [...learnProfile.interests, ...learnProfile.custom_interests],
          learner_name: learnProfile.name,
          session_minutes: learnProfile.duration,
          listen_only: true,
        });
        localSeen.push(data.title);
        let blobUrl = "";
        if (data.line?.voice) {
          const resp = await fetch(`/api/voice/${data.line.voice}`, { credentials: "same-origin" });
          if (resp.ok) blobUrl = URL.createObjectURL(await resp.blob());
        }
        items.push({ data, blobUrl });
      }
      preloadedQueue = items;
      writeStore(STORAGE_SEEN, localSeen.slice(-60));
      updateLearnMeta();
      displayPreloadedLesson(0);
    } catch (error) {
      status.textContent = error.message || "Could not pre-load lessons right now.";
    } finally {
      btn.disabled = false;
    }
  };

  $("learn-hear").onclick = () => {
    if (!journeyAudio.paused) {
      learnListenStopped = true;
      learnListenRunId += 1;
      learnTimerPaused = true;
      stopJourneyAudio();
      renderJourneyProgress();
    } else {
      learnListenStopped = false;
      playLearnVoice(learnVoiceId, learnActiveAudioSrc);
    }
  };
  $("learn-listen-play").onclick = () => {
    if (!journeyAudio.paused) {
      learnListenStopped = true;
      learnListenRunId += 1;
      learnTimerPaused = true;
      journeyAudio.pause();
    } else if (journeyAudio.src && journeyAudio.currentTime > 0 && !journeyAudio.ended) {
      setListenStatus("");
      resumeLearnVoice();
    } else {
      learnListenStopped = false;
      setListenStatus("");
      playLearnVoice(learnVoiceId, learnActiveAudioSrc);
    }
  };
  $("learn-listen-repeat").onclick = () => {
    learnListenStopped = false;
    learnListenRunId += 1;
    setListenStatus("");
    stopJourneyAudio();
    playLearnVoice(learnVoiceId, learnActiveAudioSrc);
  };
  $("learn-listen-stop").onclick = () => {
    learnListenStopped = true;
    learnListenRunId += 1;
    learnTimerPaused = true;
    stopJourneyAudio();
    try {
      journeyAudio.currentTime = 0;
    } catch {}
    renderJourneyProgress();
  };
  $("learn-listen-next").onclick = () => {
    learnListenStopped = false;
    if (preloadedQueue.length && preloadIndex + 1 < preloadedQueue.length) {
      displayPreloadedLesson(preloadIndex + 1);
    } else {
      shuffleConcept();
    }
  };

  $("learn-interrupt").onclick = () => {
    if (hfActive && !hfPaused) {
      stopJourneyAudio();
      scheduleHandsFreeListen(220);
      return;
    }
    stopJourneyAudio();
    $("learn-words").focus();
    if (CAN_LISTEN) learnInput.startMic();
  };

  function appendLearnTurn(who, text) {
    if (!text) return;
    const li = add($("learn-turns"), "li", who === "You" ? "me" : "", "");
    add(li, "b", "", who);
    li.append(text);
  }

  function setLearnView(view) {
    const el = $("learn");
    if (el) el.dataset.learnView = view;
    const endBtn = $("learn-end-recap");
    if (endBtn) endBtn.textContent = view === "recap" ? "Finish session" : "End & recap";
    const modeSwitch = document.querySelector(".learn-active-mode-switch");
    if (modeSwitch) modeSwitch.hidden = view === "recap";
  }

  function stopActiveLearnWork() {
    learnLoadReqId += 1;
    learnLoading = false;
    learnListenStopped = true;
    learnListenRunId += 1;
    learnTimerPaused = true;
    hideLearnLoader();
    stopJourneyAudio();
    stopHandsFree?.();
    if (activeRecorder) {
      const rec = activeRecorder;
      activeRecorder = null;
      rec.cancel();
    }
    try { if (typeof mic !== "undefined" && mic) mic.close(); } catch {}
    stopJourneyTimer?.();
    if ($("learn-begin")) $("learn-begin").disabled = false;
    if ($("learn-shuffle")) $("learn-shuffle").disabled = false;
    if ($("learn-next-concept")) $("learn-next-concept").disabled = false;
    if ($("learn-listen-next")) $("learn-listen-next").disabled = false;
  }

  function finishLearnToSetup() {
    stopActiveLearnWork();
    $("learn-stage").hidden = true;
    $("learn-empty").hidden = false;
    setLearnView("setup");
    updateLearnMeta();
    $("learn-title")?.focus({ preventScroll: true });
  }

  function renderRecapCovered() {
    const wrap = $("learn-recap-covered-wrap");
    const list = $("learn-recap-covered");
    if (!wrap || !list) return;
    list.replaceChildren();
    const titles = [];
    if (learnSession?.title) titles.push(learnSession.title);
    const segs = learnSession?.plan?.segments || [];
    for (const seg of segs) {
      if (seg.index <= learnSegIndex && seg.title && !titles.some((t) => t.toLowerCase() === seg.title.toLowerCase())) {
        titles.push(seg.title);
      }
    }
    if (!titles.length) {
      wrap.hidden = true;
      return;
    }
    for (const t of titles) add(list, "li", "small", t);
    wrap.hidden = false;
  }

  function showLearnRecap(takeawayText) {
    $("learn-recap-takeaway").textContent = takeawayText || learnSession?.cards?.takeaway || "Discovery saved to your notebook.";
    renderRecapCovered();
    const nextRow = $("learn-next-chips");
    nextRow.replaceChildren();
    for (const sug of learnSession?.next_suggestions || []) {
      const btn = add(nextRow, "button", "suggestion-pill", `Up next: ${sug.title}`);
      btn.type = "button";
      btn.onclick = () => {
        $("learn-custom").value = sug.title;
        shuffleConcept({ surprise: false });
      };
    }
    $("learn-recap-card").hidden = false;
    setLearnView("recap");
    $("learn-recap-finish")?.focus({ preventScroll: true });
  }

  $("learn-back-setup")?.addEventListener("click", finishLearnToSetup);
  $("learn-recap-finish")?.addEventListener("click", finishLearnToSetup);
  $("learn-recap-wobbles")?.addEventListener("click", () => {
    stopActiveLearnWork();
    window.WobbleNotebook?.render();
    selectWobblesTab("discoveries");
    WobbleApp.show("wobbles");
  });

  $("learn-end-recap")?.addEventListener("click", () => {
    if ($("learn")?.dataset.learnView === "recap") {
      finishLearnToSetup();
      return;
    }
    stopActiveLearnWork();
    if (!learnSession) {
      finishLearnToSetup();
      return;
    }
    saveDiscoveryEntry({
      title: learnSession.title,
      category_label: learnSession.category_label,
      difficulty: learnSession.difficulty,
      takeaway: learnSession.cards?.takeaway || "",
    }, true);
    updateLearnMeta();
    showLearnRecap(learnSession.cards?.takeaway || "");
  });

  function renderLearnQuickChips(stage) {
    const row = $("learn-quick-chips");
    row.replaceChildren();
    const items = stage === "lesson"
      ? [
          ["got_it", "Got it", "check"],
          ["different", "Explain differently", "rotate-ccw"],
          ["tell_more", "Tell me more", "lightbulb"],
          ["ask", "Ask a question", "messages-square"],
          ["skip_to_recap", "Wrap up", "book-open"],
          ["shuffle", "Next topic", "shuffle"],
        ]
      : stage === "question"
        ? [
            ["ask", "Answer out loud", "mic"],
            ["simpler", "Explain simpler", "lightbulb"],
            ["skip_to_recap", "Wrap up takeaway", "book-open"],
            ["shuffle", "Next topic", "shuffle"],
          ]
        : [
            ["shuffle", "Next topic", "shuffle"],
          ];
    for (const [act, label, icon] of items) {
      const btn = add(row, "button", "pill", "");
      btn.type = "button";
      setIcon(add(btn, "i", "", ""), icon);
      btn.append(label);
      btn.onclick = () => {
        if (act === "shuffle") return shuffleConcept();
        if (act === "ask") {
          stopJourneyAudio();
          if (CAN_LISTEN) learnInput.startMic();
          else $("learn-words").focus();
          return;
        }
        sendLearnTurn("", act);
      };
    }
  }

  async function shuffleConcept(opts = {}) {
    if (learnLoading) return;
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => shuffleConcept(opts), { demoTrack: "learn" })) {
      return;
    }
    const isSurprise = Boolean(opts?.surprise);
    learnLoading = true;
    learnClickAt = performance.now();
    const reqId = ++learnLoadReqId;
    const runToken = ++learnListenRunId;
    learnListenStopped = false;
    learnInPreloaded = false;
    learnPrefetchStopped = false;
    stopJourneyAudio();
    stopJourneyTimer();
    learnActiveAudioSrc = "";
    learnSegIndex = 0;
    learnSegCache = {};
    learnActiveSec = 0;
    learnTimerPaused = false;
    setListenStatus("");
    if ($("learn-begin")) $("learn-begin").disabled = true;
    $("learn-shuffle").disabled = true;
    $("learn-next-concept").disabled = true;
    $("learn-listen-next").disabled = true;
    $("learn-empty").hidden = true;
    $("learn-onboarding").hidden = true;
    $("learn-stage").hidden = false;
    setLearnView(learnListenMode ? "listen" : "session");
    $("learn-concept-title").textContent = window.WobbleI18n ? WobbleI18n.t("common.thinking") : "Wobble is thinking…";
    $("learn-wobble-line").textContent = "";
    showOriginalTranscript(null);
    $("learn-epistemic").hidden = true;
    $("learn-puzzle-card").hidden = true;
    $("learn-recap-card").hidden = true;
    $("learn-turns").replaceChildren();
    syncLearnListenUi();
    showLearnLoader("learn.loading_start", "Untangling my neurons…", () => shuffleConcept(opts));
    pose($("learn-wobble"), "thinking");

    const seen = readStore(STORAGE_SEEN);
    const custom = isSurprise ? "" : $("learn-custom").value.trim();
    if (custom) {
      $("learn-concept-title").textContent = `Preparing: ${custom}`;
      if ($("learn-loader-text")) $("learn-loader-text").textContent = `Preparing your lesson on "${custom}"…`;
    }
    setLearnControlsDisabled(true);
    const apiStartAt = performance.now();
    const combinedInterests = [...learnProfile.interests, ...learnProfile.custom_interests];
    const selectedCategory = isSurprise ? "any" : ($("learn-category").value || "any");
    try {
      const data = await send("/api/learn/shuffle", {
        category: selectedCategory,
        difficulty: learnDifficulty,
        custom_topic: custom,
        language: WobbleApp.getLanguage(),
        seen: seen.slice(-50),
        interests: combinedInterests,
        learner_name: learnProfile.name,
        session_minutes: learnProfile.duration,
        listen_only: learnListenMode,
      });
      if (reqId !== learnLoadReqId || runToken !== learnListenRunId) return;
      window.__wobbleLastLearnApiMs = Math.round(performance.now() - apiStartAt);
      setLearnControlsDisabled(false);
      if (!isSurprise) $("learn-custom").value = "";
      learnSession = data;
      learnVoiceId = data.line?.voice || null;

      // Remember locally so Shuffle avoids repeating
      const nextSeen = [...seen.filter((t) => t.toLowerCase() !== data.title.toLowerCase()), data.title].slice(-60);
      writeStore(STORAGE_SEEN, nextSeen);
      updateLearnMeta();

      $("learn-badge").textContent = `${data.category_label} · ${data.difficulty} · ${data.duration || learnProfile.duration} min`;
      $("learn-concept-title").textContent = data.title;
      $("learn-wobble-line").textContent = data.line?.text || data.cards.hook;
      showOriginalTranscript(data.line);
      $("learn-explanation").textContent = data.cards.explanation;
      $("learn-analogy").textContent = data.cards.analogy;
      $("learn-example").textContent = data.cards.example;
      if (data.epistemic_note) {
        $("learn-epistemic").textContent = data.epistemic_note;
        $("learn-epistemic").hidden = false;
      }
      $("learn-puzzle-text").textContent = data.application_question;
      $("learn-puzzle-status").textContent = "";
      $("learn-puzzle-card").hidden = true;
      $("learn-words").value = "";
      $("learn-status").textContent = "Say 'Got it', 'Explain differently', 'Tell me more', or ask a question.";
      appendLearnTurn("Wobble", data.line?.text);
      renderLearnQuickChips("lesson");
      renderJourneyProgress();
      startJourneyTimer();
      if (learnListenMode && !data.plan?.segments?.length) showLearnRecap(data.cards.takeaway);

      const book = $("learn-book");
      book.classList.remove("turn");
      void book.offsetWidth;
      book.classList.add("turn");

      hideLearnLoader();
      playLearnVoice(learnVoiceId);
      prefetchNextSegment();
    } catch (error) {
      if (error?.authRequired) {
        hideLearnLoader();
        $("learn-stage").hidden = true;
        $("learn-empty").hidden = false;
        setLearnView("setup");
        return;
      }
      if (reqId !== learnLoadReqId) return;
      hideLearnLoader();
      $("learn-wobble-line").textContent = error.message;
      pose($("learn-wobble"), "confused");
    } finally {
      if (reqId === learnLoadReqId) {
        learnLoading = false;
        if ($("learn-begin")) $("learn-begin").disabled = false;
        $("learn-shuffle").disabled = false;
        $("learn-next-concept").disabled = false;
        $("learn-listen-next").disabled = false;
        learnInput.refresh();
      }
    }
  }

  async function sendLearnTurn(wordsOverride, action = "") {
    if (!learnSession) return;
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => sendLearnTurn(wordsOverride, action), { demoTrack: "learn" })) {
      return;
    }
    const words = (wordsOverride ?? $("learn-words").value).trim();
    if (!action && !words) return;
    stopJourneyAudio();
    learnInput.setBusy(true, "Wobble is thinking");
    $("learn-status").textContent = "Thinking about what you said...";
    pose($("learn-wobble"), "thinking");

    const chipLabels = {
      got_it: "Got it.",
      simpler: "Can you explain that simpler?",
      different: "Can you explain this differently with a new analogy?",
      tell_more: "Tell me more about this!",
      skip_to_recap: "Let's wrap up with the takeaway.",
    };
    if (words) appendLearnTurn("You", words);
    else if (chipLabels[action]) appendLearnTurn("You", chipLabels[action]);

    try {
      const res = await send("/api/learn/respond", {
        session_id: learnSession.session_id,
        words,
        action,
        language: WobbleApp.getLanguage(),
      });
      learnSession.stage = res.stage;
      learnVoiceId = res.line?.voice || null;
      $("learn-wobble-line").textContent = res.line?.text || "";
      showOriginalTranscript(res.line);
      appendLearnTurn("Wobble", res.line?.text);
      $("learn-words").value = "";

      if (res.stage === "question") {
        $("learn-puzzle-text").textContent = res.application_question;
        $("learn-puzzle-card").hidden = false;
        $("learn-puzzle-status").textContent = res.passed === false ? "Another angle" : "Optional";
      } else if (res.stage === "completed") {
        if (res.passed === true) {
          $("learn-puzzle-card").hidden = false;
          $("learn-puzzle-status").textContent = "Clicked!";
        }
        saveDiscoveryEntry({
          title: learnSession.title,
          category_label: learnSession.category_label,
          difficulty: learnSession.difficulty,
          takeaway: res.takeaway || learnSession.cards?.takeaway || "",
        }, true);
        updateLearnMeta();
        showLearnRecap(res.takeaway);
      }
      renderLearnQuickChips(res.stage);
      $("learn-status").textContent = res.stage === "completed"
        ? "Saved in Your discoveries. Ready for the next topic anytime."
        : res.stage === "question"
          ? "Talk through an idea, or tap Wrap up takeaway. No pressure."
          : "Ask a follow-up, 'Explain differently', or 'Got it'.";
      pose($("learn-wobble"), res.mood || "listening");
      playLearnVoice(learnVoiceId);
    } catch (error) {
      if (error?.authRequired) return;
      $("learn-status").textContent = error.message;
      pose($("learn-wobble"), "confused");
    } finally {
      learnInput.setBusy(false);
      learnInput.refresh();
    }
  }

  const learnInput = bindVoiceInput({
    demoKind: "learn",
    micBtn: $("learn-mic"),
    micLabel: $("learn-mic-label"),
    barsEl: $("learn-bars"),
    stateEl: $("learn-voice-state"),
    statusEl: $("learn-status"),
    textarea: $("learn-words"),
    sendBtn: $("learn-send"),
    wobbleEl: $("learn-wobble"),
    onSubmit: () => sendLearnTurn(),
    onInterrupt: stopJourneyAudio,
  });

  $("learn-talk").onsubmit = (e) => {
    e.preventDefault();
    sendLearnTurn();
  };
  $("learn-begin")?.addEventListener("click", () => shuffleConcept({ surprise: false }));
  $("learn-custom")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      shuffleConcept({ surprise: false });
    }
  });
  $("learn-shuffle").onclick = () => shuffleConcept({ surprise: true });
  $("learn-next-concept").onclick = () => shuffleConcept({ surprise: false });
  $("learn-keep-learning").onclick = () => shuffleConcept({ surprise: false });
  $("learn-recap-next").onclick = () => shuffleConcept({ surprise: true });

  // ---- My Wobbles two tabs: Practice | Discoveries ----
  function renderWobblesDiscoveries() {
    const saved = readStore(STORAGE_SAVED);
    const list = $("wobbles-disc-list");
    const empty = $("wobbles-disc-empty");
    if (!list || !empty) return;
    list.replaceChildren();
    empty.hidden = saved.length > 0;
    if ($("wobbles-related-bar")) $("wobbles-related-bar").hidden = !saved.length;
    if (!saved.length) $("wobbles-related-chips")?.replaceChildren();
    for (const item of saved) {
      const li = add(list, "li", "saved-item", "");
      const info = add(li, "div", "", "");
      add(info, "strong", "", item.title);
      add(info, "span", "mono", `${item.category_label} · ${item.difficulty}${item.completed ? " · Completed" : ""}`);
      if (item.takeaway) add(info, "p", "small", item.takeaway);
      const actions = add(li, "div", "row", "");
      const openBtn = add(actions, "button", "pill", window.WobbleI18n ? WobbleI18n.t("wobbles.resume") : "Resume");
      openBtn.type = "button";
      openBtn.onclick = () => {
        WobbleApp.show("learn");
        $("learn-custom").value = item.title;
        shuffleConcept({ surprise: false });
      };
      const rmBtn = add(actions, "button", "text", window.WobbleI18n ? WobbleI18n.t("wobbles.remove") : "Remove");
      rmBtn.type = "button";
      rmBtn.onclick = () => {
        writeStore(STORAGE_SAVED, readStore(STORAGE_SAVED).filter((s) => s.title !== item.title));
        renderWobblesDiscoveries();
        updateLearnMeta();
      };
    }
  }

  function selectWobblesTab(tab) {
    const isDisc = tab === "discoveries";
    const isGuides = tab === "guides";
    const isPractice = !isDisc && !isGuides;
    $("wobbles-tab-practice")?.setAttribute("aria-selected", String(isPractice));
    $("wobbles-tab-practice")?.setAttribute("aria-pressed", String(isPractice));
    $("wobbles-tab-discoveries")?.setAttribute("aria-selected", String(isDisc));
    $("wobbles-tab-discoveries")?.setAttribute("aria-pressed", String(isDisc));
    $("wobbles-tab-guides")?.setAttribute("aria-selected", String(isGuides));
    $("wobbles-tab-guides")?.setAttribute("aria-pressed", String(isGuides));
    if ($("wobbles-practice-pane")) $("wobbles-practice-pane").hidden = !isPractice;
    if ($("wobbles-discoveries-pane")) $("wobbles-discoveries-pane").hidden = !isDisc;
    if ($("wobbles-guides-pane")) $("wobbles-guides-pane").hidden = !isGuides;
    if (isDisc) renderWobblesDiscoveries();
    if (isGuides) window.WobbleJdPrep?.renderSavedGuides?.();
  }
  $("wobbles-tab-practice")?.addEventListener("click", () => selectWobblesTab("practice"));
  $("wobbles-tab-discoveries")?.addEventListener("click", () => selectWobblesTab("discoveries"));
  $("wobbles-tab-guides")?.addEventListener("click", () => selectWobblesTab("guides"));

  // ---- Token Factory: Explore something related (EmbeddingGemma 2 + fallback) ----
  async function loadRelatedSuggestions(query, targetChipsEl, metaEl, btnEl) {
    if (!targetChipsEl) return;
    if (btnEl) btnEl.disabled = true;
    if (metaEl) metaEl.textContent = "Finding related ideas…";
    const interests = [...learnProfile.interests, ...learnProfile.custom_interests];
    const seen = readStore(STORAGE_SEEN);
    try {
      let items = [];
      let provider = "demo_local";
      if (window.WobbleDemo?.isActive() || window.WobbleApp?.isAccessLocked?.()) {
        items = learnCatalogSuggestions
          .filter((s) => s.title.toLowerCase() !== String(query || "").toLowerCase())
          .slice(0, 3);
      } else {
        const res = await send("/api/learn/related", {
          query: String(query || "").slice(0, 160),
          interests,
          seen: seen.slice(-40),
          limit: 4,
        });
        items = Array.isArray(res.items) ? res.items : [];
        provider = res.provider || "keyword_fallback";
      }
      targetChipsEl.replaceChildren();
      for (const sug of items) {
        const btn = add(targetChipsEl, "button", "suggestion-pill", sug.title);
        btn.type = "button";
        btn.onclick = () => {
          const go = () => {
            if (WobbleApp.showRaw) WobbleApp.showRaw("learn");
            else WobbleApp.show("learn");
            $("learn-custom").value = sug.title;
            shuffleConcept({ surprise: false });
          };
          if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(go, { demoTrack: "learn" })) return;
          go();
        };
      }
      if (metaEl) {
        metaEl.textContent = provider === "embeddinggemma-2"
          ? "Matched by meaning."
          : provider === "demo_local"
            ? "Sample suggestions."
            : "Matched by shared words.";
      }
    } catch (err) {
      if (err?.authRequired) return;
      if (metaEl) metaEl.textContent = err.message || "Could not load related ideas right now.";
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  $("learn-explore-related")?.addEventListener("click", () => {
    loadRelatedSuggestions(
      learnSession?.title || "",
      $("learn-next-chips"),
      $("learn-related-meta"),
      $("learn-explore-related"),
    );
  });
  $("wobbles-explore-related")?.addEventListener("click", () => {
    const saved = readStore(STORAGE_SAVED);
    const seedTitle = saved[0]?.title || readStore(STORAGE_SEEN).slice(-1)[0] || "";
    loadRelatedSuggestions(
      seedTitle,
      $("wobbles-related-chips"),
      $("wobbles-related-meta"),
      $("wobbles-explore-related"),
    );
  });

  // ---- Content Studio: Lazy-loaded localized onboarding clip ----
  let studioManifest = null;
  async function updateStudioClip(langCode) {
    const cap = $("wt-studio-caption");
    const vid = $("wt-studio-video");
    const note = $("wt-studio-note");
    if (!cap || !vid) return;
    if (!studioManifest) {
      try {
        const resp = await fetch("media/onboarding/manifest.json");
        if (resp.ok) studioManifest = await resp.json();
      } catch {}
    }
    if (!studioManifest && langCode === "en") return; // the page already says this in English
    const clips = studioManifest?.clips || {};
    const chosen = clips[langCode];
    const name = { en: "English", hi: "Hindi", gu: "Gujarati" }[langCode] || "This language";
    const caption = chosen?.caption || clips.en?.caption || cap.textContent;
    const captionsIn = chosen?.caption ? name : "English";
    const audioIn = chosen?.src ? name : clips.en?.src ? "English" : "";
    const src = chosen?.src || clips.en?.src || "";
    cap.textContent = caption;
    cap.lang = chosen?.caption ? langCode : "en";
    const captionsOnly = () => {
      vid.hidden = true;
      vid.removeAttribute("src");
      const what = langCode === "en" ? "No recording yet." : `No ${name} recording yet.`;
      if (note) note.textContent = `${what} ${captionsIn} captions are shown instead.`;
    };
    if (!src) return captionsOnly();
    vid.onerror = captionsOnly;
    vid.src = src;
    vid.hidden = false;
    if (note) {
      note.textContent = audioIn === name
        ? `The audio is in ${name}.`
        : `No ${name} recording yet. The audio is in English, with ${captionsIn} captions below.`;
    }
  }
  $("wt-studio-lang")?.addEventListener("change", () => updateStudioClip($("wt-studio-lang").value));
  updateStudioClip("en");
  $("learn-revisit-btn").onclick = () => {
    const saved = readStore(STORAGE_SAVED);
    const seen = readStore(STORAGE_SEEN);
    const target = saved[0]?.title || seen[seen.length - 1];
    if (target) {
      $("learn-custom").value = target;
      shuffleConcept();
    }
  };

  // ---- Content Bootstrap ----
  window.onContentLoaded = (data) => {
    if (data.behavioral) {
      behData = data.behavioral;
      window.__behQuestions = data.behavioral.questions;
      renderBehavioralBank();
    }
    if (data.learn) {
      const select = $("learn-category");
      select.replaceChildren();
      for (const cat of data.learn.categories) {
        add(select, "option", "", cat.label).value = cat.id;
      }
      if (Array.isArray(data.learn.suggestions) && data.learn.suggestions.length) {
        learnCatalogSuggestions = data.learn.suggestions;
      }
    }
    renderProfileEditor();
    updateLearnMeta();
    window.onQuickPrepContentLoaded?.(data);
  };

  window.addEventListener("wobble:uilang", () => {
    renderProfileEditor();
    renderWobblesDiscoveries();
  });

  if (learnProfile.onboarded) {
    if (learnProfile.language) WobbleApp.setLanguage?.(learnProfile.language);
    if (learnProfile.script) WobbleApp.setCaptionScript?.(learnProfile.script);
  }
  renderProfileEditor();
  updateLearnMeta();

  let learnFromGuide = false;

  function setGuideBackButtons(showBack) {
    learnFromGuide = Boolean(showBack);
    const btn = $("learn-back-guide");
    if (btn) btn.hidden = !learnFromGuide;
  }

  $("learn-back-guide")?.addEventListener("click", () => {
    stopActiveLearnWork();
    setGuideBackButtons(false);
    window.WobbleJdPrep?.returnToGuide?.();
  });
  $("star-back-guide")?.addEventListener("click", () => {
    stopJourneyAudio();
    if (activeRecorder) activeRecorder.cancel();
    $("star-back-guide").hidden = true;
    window.WobbleJdPrep?.returnToGuide?.();
  });

  function setLearnControlsDisabled(disabled) {
    if ($("learn-hear")) $("learn-hear").disabled = disabled;
    if ($("learn-converse-btn")) $("learn-converse-btn").disabled = disabled;
    if ($("learn-listen-play")) $("learn-listen-play").disabled = disabled;
  }

  window.WobbleJourneys = {
    selectPracticeTab,
    selectWobblesTab,
    bindVoiceInput,
    playJourneyVoice,
    stopJourneyAudio,
    openStarSession: (data, meta = {}) => {
      if ($("star-back-guide")) $("star-back-guide").hidden = !meta?.fromGuide;
      openStarSession(data);
    },
    openLearnForConcept: (conceptTitle, meta = {}) => {
      const target = String(conceptTitle || "").trim();
      if (!target) return;
      const go = () => {
        setGuideBackButtons(Boolean(meta?.fromGuide));
        if (WobbleApp.showRaw) WobbleApp.showRaw("learn");
        else WobbleApp.show("learn");
        if ($("learn-custom")) $("learn-custom").value = target.slice(0, 80);
        shuffleConcept({ surprise: false });
      };
      if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(go, { demoTrack: "learn" })) return;
      go();
    },
    getLoadedPdf: () => currentPdfDoc,
    setLoadedPdf: (doc) => {
      currentPdfDoc = doc;
      window.onPdfLoaded?.(doc);
    },
    extractPdfWithProgress,
  };

  updateLearnMeta();
})();
