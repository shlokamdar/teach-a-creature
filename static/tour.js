// Lightweight Driver.js-inspired guided product tour for Wobble.
// Zero external CDN dependencies, strict CSP safe, zero paid API calls, zero mic access.

(() => {
  const STORAGE_KEY = "wobble_tour_done_v1";
  const STEPS = [
    {
      targets: ["#hub-practice-btn", "#nav-practice"],
      title: "Practice",
      body: "Explain technical topics, HR stories, or job-role PDFs out loud. Wobble quotes your words and probes shaky spots.",
    },
    {
      targets: ["#hub-learn-btn", "#nav-learn"],
      title: "Learn",
      body: "Explore any curiosity as a natural conversation, or switch to Just listen. No forced quiz after every idea.",
    },
    {
      targets: ["#lang-settings-btn", "#hub-lang-btn"],
      title: "Speech & display languages",
      body: "Mix them freely: speak Gujarati while reading English, or switch the whole interface to Gujarati or Marathi.",
    },
    {
      targets: ["#hub-wobbles-btn", "#nav-wobbles"],
      title: "My Wobbles",
      body: "Concepts to revisit, saved discoveries, and interview guides live here on your device.",
    },
  ];

  let active = false;
  let stepIdx = 0;
  let activeSteps = [];
  let currentTarget = null;
  let rootEl = null;
  let ringEl = null;
  let cardEl = null;
  let titleEl = null;
  let bodyEl = null;
  let countEl = null;
  let prevBtn = null;
  let nextBtn = null;
  let skipBtn = null;

  function markDone() {
    try {
      localStorage.setItem(STORAGE_KEY, "1");
    } catch {}
  }

  function hasSeen() {
    try {
      return localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  }

  function resolveTarget(step) {
    for (const sel of step.targets) {
      const el = document.querySelector(sel);
      if (el && !el.hidden && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0) {
        return el;
      }
    }
    return null;
  }

  function ensureDom() {
    if (rootEl) return;
    rootEl = document.createElement("div");
    rootEl.id = "wobble-tour";
    rootEl.className = "tour-overlay";
    rootEl.hidden = true;
    rootEl.setAttribute("role", "dialog");
    rootEl.setAttribute("aria-modal", "true");
    rootEl.setAttribute("aria-labelledby", "tour-step-title");

    ringEl = document.createElement("div");
    ringEl.className = "tour-spotlight";
    ringEl.setAttribute("aria-hidden", "true");

    cardEl = document.createElement("div");
    cardEl.className = "tour-popover";

    const head = document.createElement("div");
    head.className = "tour-head";
    countEl = document.createElement("span");
    countEl.className = "mono tour-count";
    skipBtn = document.createElement("button");
    skipBtn.type = "button";
    skipBtn.className = "text tour-skip";
    skipBtn.textContent = "Skip";
    skipBtn.onclick = finish;
    head.append(countEl, skipBtn);

    titleEl = document.createElement("h3");
    titleEl.id = "tour-step-title";
    titleEl.className = "tour-title";
    bodyEl = document.createElement("p");
    bodyEl.className = "tour-body";

    const foot = document.createElement("div");
    foot.className = "tour-foot";
    prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "secondary tour-btn";
    prevBtn.textContent = "Back";
    prevBtn.onclick = () => showStep(stepIdx - 1);

    nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "primary tour-btn";
    nextBtn.textContent = "Next";
    nextBtn.onclick = () => {
      if (stepIdx >= activeSteps.length - 1) finish();
      else showStep(stepIdx + 1);
    };
    foot.append(prevBtn, nextBtn);

    cardEl.append(head, titleEl, bodyEl, foot);
    rootEl.append(ringEl, cardEl);
    rootEl.addEventListener("click", (e) => {
      if (e.target === rootEl) finish();
    });
    document.body.append(rootEl);
  }

  function position() {
    if (!active || !rootEl) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const mobile = vw <= 600;

    if (currentTarget) {
      const r = currentTarget.getBoundingClientRect();
      const pad = 6;
      const top = Math.max(4, r.top - pad);
      const left = Math.max(4, r.left - pad);
      const width = Math.min(vw - left - 4, r.width + pad * 2);
      const height = Math.min(vh - top - 4, r.height + pad * 2);
      ringEl.style.top = `${top}px`;
      ringEl.style.left = `${left}px`;
      ringEl.style.width = `${width}px`;
      ringEl.style.height = `${height}px`;
      ringEl.hidden = false;

      if (mobile) {
        cardEl.classList.add("tour-mobile-dock");
        cardEl.style.top = "";
        cardEl.style.left = "";
      } else {
        cardEl.classList.remove("tour-mobile-dock");
        const cw = Math.min(340, vw - 24);
        const preferredTop = r.bottom + 14;
        const fitsBelow = preferredTop + 190 < vh;
        const cardTop = fitsBelow ? preferredTop : Math.max(12, r.top - 185);
        const cardLeft = Math.max(12, Math.min(vw - cw - 12, r.left));
        cardEl.style.top = `${cardTop}px`;
        cardEl.style.left = `${cardLeft}px`;
      }
    } else {
      ringEl.hidden = true;
      cardEl.classList.add("tour-mobile-dock");
    }
  }

  function showStep(idx) {
    activeSteps = STEPS.filter((s) => resolveTarget(s));
    if (!activeSteps.length) {
      finish();
      return;
    }
    stepIdx = Math.max(0, Math.min(activeSteps.length - 1, idx));
    const step = activeSteps[stepIdx];
    currentTarget = resolveTarget(step);

    if (currentTarget) {
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      currentTarget.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    }

    countEl.textContent = `${stepIdx + 1} / ${activeSteps.length}`;
    titleEl.textContent = step.title;
    bodyEl.textContent = step.body;
    prevBtn.hidden = stepIdx === 0;
    nextBtn.textContent = stepIdx === activeSteps.length - 1 ? "Done" : "Next";
    rootEl.hidden = false;
    position();
    setTimeout(position, 220);
    nextBtn.focus({ preventScroll: true });
  }

  function onKey(e) {
    if (!active) return;
    if (e.key === "Escape") {
      e.preventDefault();
      finish();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      if (stepIdx >= activeSteps.length - 1) finish();
      else showStep(stepIdx + 1);
    } else if (e.key === "ArrowLeft" && stepIdx > 0) {
      e.preventDefault();
      showStep(stepIdx - 1);
    }
  }

  function start(force = false) {
    if (!force && hasSeen()) return false;
    if (active) return false;
    ensureDom();
    active = true;
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    document.addEventListener("keydown", onKey);
    showStep(0);
    return true;
  }

  function finish() {
    active = false;
    currentTarget = null;
    markDone();
    window.removeEventListener("resize", position);
    window.removeEventListener("scroll", position, true);
    document.removeEventListener("keydown", onKey);
    if (rootEl) rootEl.hidden = true;
  }

  // Trigger automatically once when entering the app workspace (#hub)
  function maybeAutoStart(screen) {
    if (screen === "hub" && !hasSeen()) {
      setTimeout(() => {
        if (document.body.dataset.screen === "hub" && !hasSeen()) start(false);
      }, 380);
    }
  }

  window.WobbleTour = {
    start,
    finish,
    maybeAutoStart,
    isActive: () => active,
    reset: () => {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {}
    },
  };
})();
