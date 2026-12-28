// Build my interview prep: JD text or JD PDF -> editable, grounded study guide saved locally in My Wobbles.
// Reuses api(), send(), add(), WobbleApp, WobbleDemo, and WobbleJourneys.

(() => {
  const GUIDES_KEY = "wobble_jd_guides_v1";
  const RETURN_CTX_KEY = "wobble_jd_return_ctx_v1";
  const MAX_SAVED_GUIDES = 15;
  let lastHighlightedItemId = "";

  function saveReturnCtx(item) {
    if (!currentGuide) return;
    if (!currentGuide.local_id) currentGuide.local_id = "jd-" + Date.now();
    const ctx = {
      localId: currentGuide.local_id,
      itemId: item?.id || "",
      scrollY: window.scrollY || 0,
    };
    try {
      localStorage.setItem(RETURN_CTX_KEY, JSON.stringify(ctx));
    } catch {}
    saveCurrentGuide();
  }

  function readReturnCtx() {
    try {
      return JSON.parse(localStorage.getItem(RETURN_CTX_KEY) || "null");
    } catch {
      return null;
    }
  }

  function clearReturnCtx() {
    try {
      localStorage.removeItem(RETURN_CTX_KEY);
    } catch {}
  }

  function returnToGuide() {
    const ctx = readReturnCtx();
    if (!ctx?.localId) {
      if (WobbleApp.showRaw) WobbleApp.showRaw("setup");
      else WobbleApp.show("setup");
      window.WobbleJourneys?.selectPracticeTab?.("tab-pdf");
      return;
    }
    const found = readSavedGuides().find((g) => g.local_id === ctx.localId);
    if (WobbleApp.showRaw) WobbleApp.showRaw("setup");
    else WobbleApp.show("setup");
    window.WobbleJourneys?.selectPracticeTab?.("tab-pdf");
    if (found) {
      currentGuide = found;
      lastHighlightedItemId = ctx.itemId || "";
      renderGuide();
      setTimeout(() => {
        if (ctx.itemId) {
          const el = document.querySelector(`[data-jd-item-id="${CSS.escape(ctx.itemId)}"]`);
          if (el) {
            el.scrollIntoView({ block: "center", behavior: "smooth" });
            return;
          }
        }
        window.scrollTo({ top: Number(ctx.scrollY) || 0, behavior: "auto" });
      }, 80);
    }
  }

  function allGuideItems(guide) {
    if (!guide) return [];
    return [
      ...(guide.technical_concepts || []),
      ...(guide.behavioral_questions || []),
      ...(guide.scenario_questions || []),
    ];
  }

  function renderProgressSummary() {
    const el = $("jd-progress-summary");
    if (!el || !currentGuide) return;
    const items = allGuideItems(currentGuide);
    const explored = items.filter((i) => i.explored).length;
    const practised = items.filter((i) => i.practised).length;
    const completed = items.filter((i) => i.completed).length;
    el.textContent = `${explored} explored · ${practised} practised · ${completed} completed (of ${items.length})`;
  }
  const MAX_JD_CHARS = 20000;
  const MAX_PDF_BYTES = 5_000_000;

  let uploadedJdDoc = null;
  let currentGuide = null;
  let activeTaskId = null;
  let activeRunId = 0;
  let pollTimer = null;
  let isGenerating = false;
  let isParsingPdf = false;
  let hasUnsavedEdits = false;
  let editingItemId = null;

  function readSavedGuides() {
    try {
      const parsed = JSON.parse(localStorage.getItem(GUIDES_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeSavedGuides(list) {
    try {
      localStorage.setItem(GUIDES_KEY, JSON.stringify(list.slice(0, MAX_SAVED_GUIDES)));
    } catch {}
    window.WobbleApp?.syncNotebookNav();
    window.WobbleAccount?.changed(GUIDES_KEY);
  }

  function setDirty(dirty) {
    hasUnsavedEdits = Boolean(dirty);
    if ($("jd-unsaved-note")) $("jd-unsaved-note").hidden = !hasUnsavedEdits;
    if ($("jd-save-btn")) {
      const span = $("jd-save-btn").querySelector("span");
      if (span) span.textContent = hasUnsavedEdits ? "Save changes to My Wobbles" : "Saved to My Wobbles";
    }
  }

  function clearPoll() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  function resetBusyUi() {
    clearPoll();
    isGenerating = false;
    isParsingPdf = false;
    if ($("jd-progress")) $("jd-progress").hidden = true;
    if ($("jd-starting")) $("jd-starting").hidden = true;
    if ($("jd-build-btn")) $("jd-build-btn").disabled = false;
    if ($("jd-cancel-btn")) $("jd-cancel-btn").hidden = true;
    if ($("jd-pdf-file")) $("jd-pdf-file").disabled = false;
  }

  function stopActive() {
    activeRunId += 1;
    const tid = activeTaskId;
    activeTaskId = null;
    resetBusyUi();
    if (tid) {
      api(`/api/jd-prep/cancel/${encodeURIComponent(tid)}`, { method: "POST" }).catch(() => {});
    }
  }

  function updateCharCount() {
    const el = $("jd-text");
    const counter = $("jd-char-count");
    if (!el || !counter) return;
    counter.textContent = !el.value ? "" : `${el.value.length.toLocaleString()} / ${MAX_JD_CHARS.toLocaleString()}`;
  }

  function showPdfChip(doc) {
    uploadedJdDoc = doc;
    if (!doc) {
      if ($("jd-pdf-chip")) $("jd-pdf-chip").hidden = true;
      if ($("jd-pdf-label")) $("jd-pdf-label").textContent = "Upload a JD PDF";
      if ($("jd-pdf-file")) $("jd-pdf-file").value = "";
      return;
    }
    const parser = doc.parser === "sarvam_doc_ai"
      ? (doc.partial ? "Some pages could not be read" : "All pages read")
      : "Text only, no scanned pages";
    if ($("jd-pdf-label")) $("jd-pdf-label").textContent = doc.filename;
    if ($("jd-pdf-chip-text")) {
      $("jd-pdf-chip-text").textContent = `${doc.filename} · ${doc.pages} page${doc.pages === 1 ? "" : "s"} · ${parser}`;
    }
    if ($("jd-pdf-chip")) $("jd-pdf-chip").hidden = false;
  }

  async function handleJdPdfUpload(file) {
    if (!file || isParsingPdf || isGenerating) return;
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => handleJdPdfUpload(file), { demoTrack: "practice" })) {
      if ($("jd-pdf-file")) $("jd-pdf-file").value = "";
      return;
    }
    if ($("jd-error")) $("jd-error").textContent = "";
    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      if ($("jd-error")) $("jd-error").textContent = "Please choose a .pdf file for the job description.";
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      if ($("jd-error")) $("jd-error").textContent = "That JD PDF is over 5 MB. Upload a smaller PDF or paste the text.";
      return;
    }

    const myRun = ++activeRunId;
    isParsingPdf = true;
    if ($("jd-build-btn")) $("jd-build-btn").disabled = true;
    if ($("jd-pdf-file")) $("jd-pdf-file").disabled = true;
    if ($("jd-cancel-btn")) $("jd-cancel-btn").hidden = false;
    if ($("jd-status")) $("jd-status").textContent = "Sending your PDF to Sarvam AI to read it...";
    if ($("jd-progress")) $("jd-progress").hidden = false;

    try {
      const doc = await api("/api/jd-prep/parse-pdf", {
        method: "POST",
        headers: {
          "Content-Type": "application/pdf",
          "X-Filename": file.name.replace(/[^\x20-\x7E]/g, ""),
        },
        body: file,
      });
      if (myRun !== activeRunId) return;
      showPdfChip(doc);
      WobbleApp.toast(`JD PDF ready (${doc.pages} page${doc.pages === 1 ? "" : "s"}).`);
    } catch (err) {
      if (myRun !== activeRunId) return;
      if (err?.authRequired) return;
      if ($("jd-error")) $("jd-error").textContent = err.message || "Could not parse that JD PDF.";
    } finally {
      if (myRun === activeRunId) resetBusyUi();
    }
  }

  async function buildStudyGuide() {
    if (isGenerating || isParsingPdf) return;
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => buildStudyGuide(), { demoTrack: "practice" })) {
      return;
    }

    const jdText = ($("jd-text")?.value || "").trim();
    const jdDocId = uploadedJdDoc?.jd_doc_id || "";
    const experienceLevel = $("jd-level")?.value || "";
    const prepTime = $("jd-time")?.value || "2 days";

    if ($("jd-error")) $("jd-error").textContent = "";
    if ($("jd-guide-error")) $("jd-guide-error").textContent = "";
    if (!jdDocId && jdText.split(/\s+/).filter(Boolean).length < 10) {
      if ($("jd-error")) $("jd-error").textContent = "Paste at least a short job description (10+ words) or upload a JD PDF.";
      $("jd-text")?.focus();
      return;
    }

    const myRun = ++activeRunId;
    isGenerating = true;
    editingItemId = null;
    if ($("jd-build-btn")) $("jd-build-btn").disabled = true;
    if ($("jd-pdf-file")) $("jd-pdf-file").disabled = true;
    if ($("jd-cancel-btn")) $("jd-cancel-btn").hidden = false;
    if ($("jd-status")) $("jd-status").textContent = "Validating job description...";
    if ($("jd-progress")) $("jd-progress").hidden = false;

    try {
      const start = await send("/api/jd-prep/generate?async=1", {
        jd_text: jdText,
        jd_doc_id: jdDocId,
        experience_level: experienceLevel,
        prep_time: prepTime,
        language: WobbleApp.getLanguage(),
      });
      if (myRun !== activeRunId) {
        if (start?.task_id) api(`/api/jd-prep/cancel/${encodeURIComponent(start.task_id)}`, { method: "POST" }).catch(() => {});
        return;
      }

      if (start.guide_id) {
        activeTaskId = null;
        currentGuide = normalizeGuideForClient(start);
        setDirty(true);
        renderGuide();
        resetBusyUi();
        return;
      }

      activeTaskId = start.task_id;
      const deadline = Date.now() + 125_000;
      let wait = 900;

      const poll = async () => {
        if (myRun !== activeRunId || !activeTaskId) return;
        if (Date.now() > deadline) {
          stopActive();
          if ($("jd-error")) $("jd-error").textContent = "Study guide generation timed out. Try a shorter job description.";
          return;
        }
        try {
          const prog = await api(`/api/jd-prep/progress/${encodeURIComponent(activeTaskId)}`);
          if (myRun !== activeRunId) return;
          if (prog.message && $("jd-status")) $("jd-status").textContent = prog.message;
          if (prog.status === "done" && prog.result) {
            activeTaskId = null;
            currentGuide = normalizeGuideForClient(prog.result);
            setDirty(true);
            renderGuide();
            resetBusyUi();
            return;
          }
          if (prog.status === "cancelled") {
            activeTaskId = null;
            resetBusyUi();
            return;
          }
          if (prog.status === "error") {
            activeTaskId = null;
            resetBusyUi();
            if ($("jd-error")) $("jd-error").textContent = prog.error || prog.message || "Could not build that study guide.";
            return;
          }
          wait = Math.min(2600, Math.round(wait * 1.25));
          pollTimer = setTimeout(poll, wait);
        } catch (err) {
          if (myRun !== activeRunId) return;
          activeTaskId = null;
          resetBusyUi();
          if (err?.authRequired) return;
          if ($("jd-error")) $("jd-error").textContent = err.message || "Lost connection while building your guide.";
        }
      };
      pollTimer = setTimeout(poll, wait);
    } catch (err) {
      if (myRun !== activeRunId) return;
      activeTaskId = null;
      resetBusyUi();
      if (err?.authRequired) return;
      if ($("jd-error")) $("jd-error").textContent = err.message || "Could not start study guide generation.";
    }
  }

  function normalizeGuideForClient(raw) {
    return {
      local_id: raw.local_id || `jd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      guide_id: raw.guide_id || "",
      saved_at: raw.saved_at || "",
      role_title: String(raw.role_title || "Target Role"),
      role_summary: String(raw.role_summary || ""),
      experience_level: String(raw.experience_level || "Not specified"),
      prep_time: String(raw.prep_time || "2 days"),
      source: raw.source || { input_kind: "text", filename: "", pages: 0, parser: "pasted_text", partial: false },
      embeddings_provider: raw.embeddings_provider || "keyword_fallback",
      prism_provider: raw.prism_provider || "unavailable",
      warnings: Array.isArray(raw.warnings) ? [...raw.warnings] : [],
      technical_concepts: Array.isArray(raw.technical_concepts) ? raw.technical_concepts.map((x) => ({ ...x })) : [],
      behavioral_questions: Array.isArray(raw.behavioral_questions) ? raw.behavioral_questions.map((x) => ({ ...x })) : [],
      scenario_questions: Array.isArray(raw.scenario_questions) ? raw.scenario_questions.map((x) => ({ ...x })) : [],
      prep_plan: Array.isArray(raw.prep_plan) ? raw.prep_plan.map((x) => ({ ...x })) : [],
    };
  }

  function sourceLabel(item) {
    if (item.source_type === "jd_requirement") {
      return item.source_page ? `JD requirement · ${item.source_page}` : "JD requirement";
    }
    return "Suggested study topic";
  }

  function relevanceLabel(rel) {
    if (rel === "direct_jd_match") return "Direct JD match";
    if (rel === "relevant_supporting") return "Relevant support";
    if (rel === "weak_or_unrelated") return "Weak JD link";
    return "";
  }

  async function launchPractice(item, kind) {
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(() => launchPractice(item, kind), { demoTrack: "practice" })) {
      return;
    }
    item.practised = true;
    saveReturnCtx(item);
    renderProgressSummary();
    if ($("jd-guide-error")) $("jd-guide-error").textContent = "";
    if ($("jd-starting")) $("jd-starting").hidden = false;
    try {
      const res = await send("/api/jd-prep/start", {
        guide_id: currentGuide?.guide_id || "",
        item_id: item.id || "",
        item_kind: kind,
        custom_title: String(item.title || "").slice(0, 100),
        custom_prompt: String(item.prompt || "").slice(0, 380),
        custom_context: String(item.focus || "").slice(0, 300),
        language: WobbleApp.getLanguage(),
      });
      if (res.kind === "behavioural") {
        window.WobbleJourneys?.openStarSession?.(res.session, { fromGuide: true });
      } else if (res.topic) {
        WobbleApp.startTechnicalTopic(res.topic, "warmup");
      }
    } catch (err) {
      if (err?.authRequired) return;
      if ($("jd-guide-error")) $("jd-guide-error").textContent = err.message || "Could not start practice for that item.";
    } finally {
      if ($("jd-starting")) $("jd-starting").hidden = true;
    }
  }

  function launchLearn(item) {
    if (!item?.title) return;
    item.explored = true;
    saveReturnCtx(item);
    renderProgressSummary();
    if (window.WobbleJourneys?.openLearnForConcept) {
      window.WobbleJourneys.openLearnForConcept(item.title, { fromGuide: true, guideId: currentGuide?.local_id || "", itemId: item.id || "" });
    }
  }

  function renderBucket(containerEl, items, bucketKey, itemKind) {
    if (!containerEl) return;
    containerEl.replaceChildren();
    if (!items.length) {
      add(containerEl, "p", "small jd-empty-bucket", "No items here yet.");
      return;
    }

    items.forEach((item, idx) => {
      const isEditing = editingItemId === item.id;
      const isSuggested = item.source_type !== "jd_requirement";
      const card = add(containerEl, "article", `jd-item-card${isSuggested ? " suggested" : ""}${item.id === lastHighlightedItemId ? " jd-card-returned" : ""}`, "");
      card.dataset.jdItemId = item.id || "";

      const top = add(card, "div", "jd-card-top", "");
      const tags = add(top, "div", "jd-tags", "");
      add(tags, "span", `mono jd-pill ${isSuggested ? "lavender" : "amber"}`, sourceLabel(item));
      add(tags, "span", "mono jd-pill subtle", item.priority === "high" ? "High priority" : "Core");
      const relTxt = relevanceLabel(item.relevance);
      if (relTxt) {
        const cls = item.relevance === "weak_or_unrelated" ? "warn" : "ok";
        add(tags, "span", `mono jd-pill ${cls}`, relTxt);
      }

      const miniActions = add(top, "div", "jd-mini-actions", "");
      const editBtn = add(miniActions, "button", "text", isEditing ? "Done" : "Edit");
      editBtn.type = "button";
      editBtn.onclick = () => {
        editingItemId = isEditing ? null : item.id;
        renderGuide();
      };
      const rmBtn = add(miniActions, "button", "text", "Remove");
      rmBtn.type = "button";
      rmBtn.onclick = () => {
        currentGuide[bucketKey].splice(idx, 1);
        if (editingItemId === item.id) editingItemId = null;
        setDirty(true);
        renderGuide();
      };

      if (isEditing) {
        const titleInput = add(card, "input", "jd-edit-input", "");
        titleInput.type = "text";
        titleInput.maxLength = 90;
        titleInput.value = item.title || "";
        titleInput.setAttribute("aria-label", "Topic title");
        titleInput.oninput = () => { item.title = titleInput.value; setDirty(true); };

        const focusInput = add(card, "input", "jd-edit-input", "");
        focusInput.type = "text";
        focusInput.maxLength = 240;
        focusInput.placeholder = "Key focus / note";
        focusInput.value = item.focus || "";
        focusInput.setAttribute("aria-label", "Focus note");
        focusInput.oninput = () => { item.focus = focusInput.value; setDirty(true); };

        const promptInput = add(card, "textarea", "jd-edit-textarea", "");
        promptInput.rows = 3;
        promptInput.maxLength = 360;
        promptInput.value = item.prompt || "";
        promptInput.setAttribute("aria-label", "Practice question");
        promptInput.oninput = () => { item.prompt = promptInput.value; setDirty(true); };

        const prioSel = add(card, "select", "jd-edit-select", "");
        prioSel.setAttribute("aria-label", "Priority");
        for (const [val, lbl] of [["high", "High priority"], ["core", "Core"]]) {
          const opt = add(prioSel, "option", "", lbl);
          opt.value = val;
          opt.selected = item.priority === val;
        }
        prioSel.onchange = () => { item.priority = prioSel.value; setDirty(true); };
      } else {
        add(card, "strong", "jd-card-title", item.title);
        if (item.focus) add(card, "p", "small jd-card-focus", item.focus);
        if (item.prompt) add(card, "p", "jd-card-prompt", item.prompt);
        if (item.source_excerpt) add(card, "p", "pdf-excerpt", item.source_excerpt);
        if (item.matched_concept?.title) {
          add(
            card,
            "p",
            "mono jd-match-note",
            `Matched Wobble concept: ${item.matched_concept.title}`,
          );
        }
      }

      const footer = add(card, "div", "row jd-card-actions", "");
      if (itemKind !== "behavioural") {
        const learnBtn = add(footer, "button", "secondary", "Learn this concept");
        learnBtn.type = "button";
        learnBtn.onclick = () => launchLearn(item);
      }
      const pracBtn = add(footer, "button", "primary", "Practise this question");
      pracBtn.type = "button";
      pracBtn.onclick = () => launchPractice(item, itemKind);
    });
  }

  function renderPlan(guide) {
    const list = $("jd-plan-list");
    if (!list) return;
    list.replaceChildren();
    if ($("jd-plan-meta")) {
      const done = guide.prep_plan.filter((s) => s.done).length;
      $("jd-plan-meta").textContent = `${guide.prep_time} · ${done}/${guide.prep_plan.length} done`;
    }
    guide.prep_plan.forEach((step) => {
      const li = add(list, "li", `jd-plan-step${step.done ? " done" : ""}`, "");
      const label = add(li, "label", "jd-plan-check", "");
      const cb = add(label, "input", "", "");
      cb.type = "checkbox";
      cb.checked = Boolean(step.done);
      cb.onchange = () => {
        step.done = cb.checked;
        li.classList.toggle("done", step.done);
        if ($("jd-plan-meta")) {
          const done = guide.prep_plan.filter((s) => s.done).length;
          $("jd-plan-meta").textContent = `${guide.prep_time} · ${done}/${guide.prep_plan.length} done`;
        }
        setDirty(true);
      };
      const body = add(label, "span", "jd-plan-body", "");
      add(body, "span", "mono amber", step.window || "Step");
      add(body, "strong", "", step.title || "Focus block");
      if (step.task) add(body, "span", "small", step.task);
    });
  }

  function renderGuide() {
    const card = $("jd-guide-card");
    if (!card) return;
    if (!currentGuide) {
      card.hidden = true;
      return;
    }

    if ($("jd-guide-title")) $("jd-guide-title").value = currentGuide.role_title || "";
    if ($("jd-guide-summary")) $("jd-guide-summary").textContent = currentGuide.role_summary || "";

    const badges = $("jd-guide-badges");
    if (badges) {
      badges.replaceChildren();
      const src = currentGuide.source || {};
      const srcText = src.input_kind === "pdf"
        ? `${src.filename || "JD PDF"} (${src.pages || 1} page${(src.pages || 1) === 1 ? "" : "s"})`
        : "Pasted JD text";
      add(badges, "span", "mono jd-pill subtle", srcText);
      if (currentGuide.experience_level && currentGuide.experience_level !== "Not specified") {
        add(badges, "span", "mono jd-pill subtle", currentGuide.experience_level);
      }
      add(badges, "span", "mono jd-pill subtle", `Prep time: ${currentGuide.prep_time}`);
      add(
        badges,
        "span",
        `mono jd-pill ${currentGuide.embeddings_provider === "embeddinggemma-2" ? "ok" : "subtle"}`,
        currentGuide.embeddings_provider === "embeddinggemma-2"
          ? "Concepts matched by meaning"
          : "Concepts matched by keyword",
      );
      add(
        badges,
        "span",
        `mono jd-pill ${currentGuide.prism_provider === "sarvam-prism" ? "ok" : "subtle"}`,
        currentGuide.prism_provider === "sarvam-prism"
          ? "Relevance checked by AI"
          : "Checked against the JD text",
      );
    }

    const warnEl = $("jd-guide-warnings");
    if (warnEl) {
      if (currentGuide.warnings?.length) {
        warnEl.textContent = currentGuide.warnings.join(" ");
        warnEl.hidden = false;
      } else {
        warnEl.textContent = "";
        warnEl.hidden = true;
      }
    }

    renderBucket($("jd-tech-list"), currentGuide.technical_concepts, "technical_concepts", "technical");
    renderBucket($("jd-beh-list"), currentGuide.behavioral_questions, "behavioral_questions", "behavioural");
    renderBucket($("jd-scen-list"), currentGuide.scenario_questions, "scenario_questions", "scenario");
    renderPlan(currentGuide);
    renderProgressSummary();

    card.hidden = false;
  }

  function saveCurrentGuide() {
    if (!currentGuide) return;
    currentGuide.role_title = ($("jd-guide-title")?.value || currentGuide.role_title || "Target Role").trim().slice(0, 90);
    currentGuide.saved_at = new Date().toISOString();
    const list = readSavedGuides().filter((g) => g.local_id !== currentGuide.local_id);
    list.unshift(currentGuide);
    writeSavedGuides(list);
    setDirty(false);
    renderSavedGuides();
    WobbleApp.toast("Study guide saved in My Wobbles.");
  }

  function renderSavedGuides() {
    const empty = $("wobbles-guides-empty");
    const listEl = $("wobbles-guides-list");
    if (!listEl || !empty) return;
    const guides = readSavedGuides();
    listEl.replaceChildren();
    empty.hidden = guides.length > 0;
    for (const g of guides) {
      const li = add(listEl, "li", "card jd-saved-row", "");
      const meta = add(li, "div", "jd-saved-meta", "");
      const techN = g.technical_concepts?.length || 0;
      const behN = g.behavioral_questions?.length || 0;
      const scenN = g.scenario_questions?.length || 0;
      add(meta, "p", "mono amber", `${g.prep_time || "Study guide"} · ${techN} tech · ${behN} STAR · ${scenN} scenario`);
      add(meta, "strong", "", g.role_title || "Target Role");
      if (g.role_summary) add(meta, "p", "small", g.role_summary);
      const actions = add(li, "div", "row", "");
      const openBtn = add(actions, "button", "primary", "Open guide");
      openBtn.type = "button";
      openBtn.onclick = () => openSavedGuide(g);
      const rmBtn = add(actions, "button", "text", "Delete");
      rmBtn.type = "button";
      rmBtn.onclick = () => {
        writeSavedGuides(readSavedGuides().filter((x) => x.local_id !== g.local_id));
        renderSavedGuides();
      };
    }
  }

  function openSavedGuide(guide) {
    currentGuide = normalizeGuideForClient(guide);
    editingItemId = null;
    setDirty(false);
    renderGuide();
    if (WobbleApp.showRaw) WobbleApp.showRaw("setup");
    else WobbleApp.show("setup");
    window.WobbleJourneys?.selectPracticeTab?.("tab-pdf");
    $("jd-guide-card")?.scrollIntoView({ block: "nearest" });
  }

  // Event bindings
  $("jd-text")?.addEventListener("input", updateCharCount);
  $("jd-pdf-file")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) handleJdPdfUpload(file);
  });
  $("jd-pdf-clear")?.addEventListener("click", () => showPdfChip(null));
  $("jd-build-btn")?.addEventListener("click", buildStudyGuide);
  $("jd-cancel-btn")?.addEventListener("click", () => {
    stopActive();
    if ($("jd-error")) $("jd-error").textContent = "Generation cancelled.";
  });
  $("jd-guide-title")?.addEventListener("input", () => {
    if (currentGuide) {
      currentGuide.role_title = $("jd-guide-title").value;
      setDirty(true);
    }
  });
  $("jd-save-btn")?.addEventListener("click", saveCurrentGuide);
  $("jd-add-topic-btn")?.addEventListener("click", () => {
    if (!currentGuide) return;
    const id = `custom-${Date.now().toString(36)}`;
    currentGuide.technical_concepts.unshift({
      id,
      kind: "technical",
      title: "New study topic",
      priority: "core",
      source_type: "suggested",
      source_page: "",
      source_excerpt: "Added by you.",
      focus: "",
      prompt: "Explain this concept and how you would apply it on the job.",
      relevance: null,
      matched_concept: null,
    });
    editingItemId = id;
    setDirty(true);
    renderGuide();
  });
  $("jd-clear-btn")?.addEventListener("click", () => {
    currentGuide = null;
    editingItemId = null;
    setDirty(false);
    renderGuide();
  });
  $("wobbles-guides-go")?.addEventListener("click", () => {
    const go = () => {
      if (WobbleApp.showRaw) WobbleApp.showRaw("setup");
      else WobbleApp.show("setup");
      window.WobbleJourneys?.selectPracticeTab?.("tab-pdf");
    };
    if (window.WobbleApp?.requireUnlocked && !WobbleApp.requireUnlocked(go, { demoTrack: "practice" })) return;
    go();
  });

  updateCharCount();
  renderSavedGuides();

  window.WobbleJdPrep = {
    openSavedGuide,
    renderSavedGuides,
    returnToGuide,
    clearReturnCtx,
    hasReturnGuide: () => Boolean(readReturnCtx()?.localId),
    stopActive,
    getCurrentGuide: () => currentGuide,
  };
})();
