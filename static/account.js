// Keeps this browser's saved work and the signed-in account the same. The modules go on reading and
// writing localStorage. This file sends changes up, and brings down what other devices saved.
(() => {
  const LISTS = {
    wobble_my_wobbles_v1: (item) => item.key || item.id,
    wobble_learn_saved_v1: (item) => item.title,
    wobble_learn_seen_v1: (item) => item,
    wobble_jd_guides_v1: (item) => item.guide_id || item.id,
  };
  const PERSONAL = [...Object.keys(LISTS), "wobble_learn_profile_v1"];
  const SETTINGS = ["wobble_ui_lang_v1", "wobble_display_lang_v1", "wobble_practice_coaching_v1"];
  const KEYS = [...PERSONAL, ...SETTINGS];
  const BOOK = "wobble_account_v1"; // { owner, versions: {key: n}, dirty: [key] }

  const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); return true; } catch { return false; } };
  const drop = (key) => { try { localStorage.removeItem(key); } catch {} };
  const parse = (text, fallback) => { try { return JSON.parse(text) ?? fallback; } catch { return fallback; } };

  let book = { owner: "", versions: {}, dirty: [], ...parse(read(BOOK), {}) };
  const keepBook = () => write(BOOK, JSON.stringify(book));
  let live = false;
  let timer = 0;
  let sending = null;
  let warned = false;

  const isEmpty = (key) => { const value = read(key); return !value || value === "[]" || value === "{}"; };
  const mark = (key) => { if (!book.dirty.includes(key)) book.dirty.push(key); keepBook(); };

  function forget() {
    for (const key of PERSONAL) drop(key);
    book = { owner: "", versions: {}, dirty: [] };
    drop(BOOK);
    window.WobbleApp?.syncNotebookNav();
  }

  // Both devices changed the same list: keep every item, and this browser's copy where both have it.
  function merge(key, mine, theirs) {
    const id = LISTS[key];
    const a = parse(mine, null), b = parse(theirs, null);
    if (!id || !Array.isArray(a) || !Array.isArray(b)) return mine;
    const have = new Set(a.map(id));
    return JSON.stringify([...a, ...b.filter((item) => !have.has(id(item)))]);
  }

  async function put(key) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const value = read(key) ?? "";
      const response = await fetch(`/api/me/data/${key}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value, base: book.versions[key] || 0 }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        book.versions[key] = data.version;
        if ((read(key) ?? "") === value) {
          book.dirty = book.dirty.filter((k) => k !== key);
          return keepBook();
        }
      } else if (response.status === 409) {
        book.versions[key] = data.current?.version || 0;
        if (data.current) write(key, merge(key, value, data.current.value));
      } else throw new Error(data.error || "Not saved");
    }
  }

  function push() {
    clearTimeout(timer);
    sending = (sending || Promise.resolve()).then(async () => {
      if (!live) return;
      try {
        for (const key of [...book.dirty]) await put(key);
        warned = false;
      } catch {
        if (!warned) window.WobbleApp?.toast("Couldn't save to your account. It's still in this browser, and Wobble will try again.");
        warned = true;
      }
    });
    return sending;
  }

  function changed(key) {
    if (!book.owner || !KEYS.includes(key)) return;
    mark(key);
    clearTimeout(timer);
    timer = setTimeout(push, 800);
  }

  // Work saved here before anyone signed in may be someone else's on a shared computer, so ask.
  function askImport() {
    return new Promise((resolve) => {
      const dialog = document.getElementById("import-dialog");
      const answer = (yes) => { dialog.close(); resolve(yes); };
      document.getElementById("import-yes").onclick = () => answer(true);
      document.getElementById("import-no").onclick = () => answer(false);
      dialog.oncancel = (event) => event.preventDefault();
      dialog.showModal();
    });
  }

  // Runs on every page load, once the server has said who is here. True means that the page is reloading.
  async function sync(info) {
    if (info?.mode !== "accounts") return;
    if (!info.user) {
      if (!info.store_down && book.owner) forget(); // signed out: leave nothing behind for the next person
      return;
    }
    if (book.owner && book.owner !== info.user.id) forget();
    let remote;
    try {
      const response = await fetch("/api/me/data", { cache: "no-store", signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error();
      remote = (await response.json()).data;
    } catch {
      live = Boolean(book.owner);
      window.WobbleApp?.toast("Couldn't load your saved work just now. Reload to try again.");
      return;
    }
    let fresh = false;
    if (!book.owner && PERSONAL.some((key) => !isEmpty(key))) {
      const keep = await askImport();
      for (const key of PERSONAL) {
        if (keep && !isEmpty(key)) mark(key);
        else drop(key);
      }
      if (!keep) fresh = true;
    }
    book.owner = info.user.id;
    live = true;
    for (const key of KEYS) {
      const theirs = remote[key], mine = read(key);
      if (theirs) {
        if (!book.dirty.includes(key)) {
          if (mine !== theirs.value) fresh = write(key, theirs.value) || fresh;
          book.versions[key] = theirs.version;
        } else if ((book.versions[key] || 0) !== theirs.version) {
          write(key, merge(key, mine ?? "", theirs.value));
          book.versions[key] = theirs.version;
          fresh = true;
        }
      } else {
        book.versions[key] = 0;
        if (mine !== null) mark(key);
      }
    }
    keepBook();
    await push();
    if (!fresh) return;
    // The modules read their data once, at the start. One reload gives them the account's copy.
    let again = false;
    try { again = sessionStorage.getItem("wobble_synced") !== info.user.id; sessionStorage.setItem("wobble_synced", info.user.id); } catch {}
    if (again) location.reload();
    else window.WobbleApp?.syncNotebookNav();
    return again;
  }

  async function signOut() {
    if (book.dirty.length) await push();
    if (book.dirty.length && !confirm("Some changes haven't reached your account yet, and signing out removes them from this browser. Sign out anyway?")) return false;
    const response = await fetch("/api/auth/logout", { method: "POST" });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "Couldn't sign you out. Please try again.");
    live = false;
    forget();
    try { sessionStorage.removeItem("wobble_synced"); } catch {}
    return true;
  }

  window.WobbleAccount = { changed, sync, signOut };
})();
