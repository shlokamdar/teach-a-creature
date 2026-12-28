// Always-on demo copy of Wobble. Loaded only by the static site that scripts/build_demo_site.py makes.
// It never contacts the live server until a visitor presses "Wake live Wobble", and it stops by itself.

(() => {
  const LIVE = document.querySelector('meta[name="wobble-live"]').content.replace(/\/$/, "");
  const LIMIT_MS = 6 * 60 * 1000; // give up after six minutes
  const MAX_TRIES = 180;
  // Render answers a sleeping service with instant 502s until it starts, and widely spaced requests may not
  // start it. One try of each on 28 Dec 2026: 12 seconds apart failed for 6 minutes, 2 seconds apart took 2.
  const GAP_MS = 2 * 1000;
  const TRY_MS = 45 * 1000; // a sleeping server can hold a request while it starts

  // ---- No server here: serve the saved content list, and refuse every other API call locally. ----
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, options) => {
    const url = new URL(typeof input === "string" ? input : input.url || String(input), location.href);
    if (url.origin === location.origin && url.pathname === "/api/content") return realFetch("demo-content.json");
    if (url.origin === location.origin && url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/demo/")) {
      return Promise.resolve(new Response(JSON.stringify({ error: "That needs live Wobble. The guided demo works right here." }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }));
    }
    return realFetch(input, options);
  };

  document.addEventListener("DOMContentLoaded", () => {
    const $ = (id) => document.getElementById(id);
    const dialog = $("live-dialog");
    let run = 0; // raising this number cancels whatever is waiting
    let clock = 0;
    let probe = null;
    let nudge = null;

    // Short, neutral lines for sample screens outside the walkthrough.
    WobbleDemo.voiceUrl = (id) => `/api/demo/audio/wobble-prompt-${(Number(String(id).replace("demo-", "")) || 0) % 2 + 1}.mp3`;

    function stop() {
      run += 1;
      clearInterval(clock);
      nudge?.abort();
      if (probe) {
        probe.onload = probe.onerror = null;
        probe.src = "data:,";
        probe = null;
      }
    }

    function view(name) {
      dialog.dataset.view = name;
      for (const part of dialog.querySelectorAll("[data-for]")) part.hidden = !part.dataset.for.split(" ").includes(name);
      $("live-wobble").src = `art/wobble-${{ ask: "happy", waking: "thinking", ready: "happy", failed: "confused" }[name]}.png`;
      $("live-title").textContent = {
        ask: "Go live with Wobble",
        waking: "Wobble is waking up",
        ready: "Wobble is awake",
        failed: "Wobble is still asleep",
      }[name];
    }

    function openLive(message) {
      stop();
      view("ask");
      $("live-reason").textContent = typeof message === "string" ? message.replace(/Enter an access code[^.]*\.\s*/i, "").trim() : "";
      $("live-reason").hidden = !$("live-reason").textContent;
      if (!dialog.open) dialog.showModal();
      $("live-title").focus();
    }

    // A picture is the one thing another site may load and tell apart from an error page.
    const awake = () => new Promise((resolve) => {
      const img = probe = new Image();
      const finish = (ok) => {
        clearTimeout(timer);
        img.onload = img.onerror = null;
        resolve(ok);
      };
      const timer = setTimeout(() => { finish(false); img.src = "data:,"; }, TRY_MS);
      img.referrerPolicy = "no-referrer";
      img.onload = () => finish(true);
      img.onerror = () => finish(false);
      img.src = `${LIVE}/favicon.svg?wake=${Date.now()}`;
      // The answer cannot be read from here. It only helps the server start.
      realFetch(`${LIVE}/healthz`, { mode: "no-cors", cache: "no-store", credentials: "omit", signal: nudge.signal }).catch(() => {});
    });

    async function wake() {
      stop();
      nudge = new AbortController();
      const mine = run;
      const started = Date.now();
      const passed = () => Date.now() - started;
      const tick = () => {
        const s = Math.min(Math.floor(passed() / 1000), LIMIT_MS / 1000);
        $("live-time").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
        $("live-progress").value = s;
      };
      $("live-progress").max = LIMIT_MS / 1000;
      view("waking");
      tick();
      clock = setInterval(() => {
        tick();
        if (passed() >= LIMIT_MS && mine === run) fail();
      }, 1000);
      for (let tries = 0; tries < MAX_TRIES && mine === run; tries += 1) {
        const ok = await awake();
        if (mine !== run) return;
        if (ok) {
          stop();
          view("ready");
          const going = run;
          setTimeout(() => { if (going === run) location.assign(`${LIVE}/`); }, 900);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, GAP_MS));
      }
      if (mine === run) fail();
    }

    function fail() {
      stop();
      view("failed");
    }

    function guided() {
      stop();
      dialog.close();
      WobbleWalkthrough.start("practice");
    }

    $("live-wake").onclick = $("live-again").onclick = wake;
    $("live-demo").onclick = guided;
    $("live-close").onclick = () => dialog.close();
    dialog.addEventListener("close", stop);
    for (const link of dialog.querySelectorAll("a[data-live]")) link.href = `${LIVE}/`;
    window.addEventListener("pageshow", (event) => { if (event.persisted && dialog.open) dialog.close(); });

    // Every road into a live feature leads to the same question.
    window.openUnlockModal = WobbleApp.openUnlockModal = openLive;
    document.addEventListener("click", (event) => {
      if (!event.target.closest?.("#nav-enter-wobble, #enter-wobble-home")) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      openLive();
    }, true);
  });
})();
