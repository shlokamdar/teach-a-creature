# Architecture & Repository Map

## Folder Inventory

| Folder | Contents |
|---|---|
| `app/` | FastAPI server: `main.py` (routes, middleware, security headers), `engine.py` (105B + Prism assessment & quote verification), `lessons.py`, `behavioral.py` (STAR coaching), `pdf_prep.py` (Document AI Parse + `pypdf` fallback + page-tagged chunking), `embeddings.py` (Token Factory `embeddinggemma-2` retrieval + keyword fallback), `rehearsal.py` (5-min rehearsal), `quickprep.py`, `learn.py` (5/10/15-min multi-segment journeys & semantic feedback), `language.py` (11-language config), `creatures.py` (line formatting, Bulbul voice selection, independent display translation), `live.py`, `limits.py`, `access.py`, `sarvam.py`. |
| `static/` | Vanilla HTML, CSS, and JS with zero build step: `index.html`, `tokens.css`, `style.css`, `i18n.js` (EN/GU/MR static dictionaries), `app.js`, `journeys.js`, `quickprep.js`, `rehearsal.js`, `demo-mode.js`, `wobble.js`, `voice.js`, `live.js`, `briefing.js`, `icons.js`. Assets live in `static/art/`, `static/fonts/`, and `static/media/onboarding/`. |
| `content/` | Curated AWS topics, STAR behavioural bank (`behavioral.json`), Learn concept seeds (`learn_concepts.json`), questions, Gujarati script dictionary (`gujarati.json`), and multilingual Wobble lines. |
| `scripts/` | Admin-only offline scripts (`dub_onboarding.py` for Content Studio dubbing). |
| `voice-agent/` | System prompt instructions for the optional Sarvam Voice Agent. |
| `design/` | Original Stitch screen exports and design handoff notes. |
| `demo/` | Standalone offline HTML demo. |
| `tests/` | Offline unit/regression suites (`140` tests) and live evaluation scripts (`run_eval.py`, `run_followup_eval.py`). |

## Security Architecture

See [`SECURITY.md`](../SECURITY.md) for the complete threat/control/test matrix and responsible disclosure details.

```text
Browser (strict CSP, no inline scripts, localStorage only)
  │  Same-origin HTTPS + HttpOnly SameSite=Lax cookie + Origin/Sec-Fetch-Site CSRF checks
  ▼
Render Reverse Proxy ──▶ FastAPI (access gate, sid ownership, wrap_untrusted(), schema & quote checks)
                              │  In-memory RAM only (purged on lock/clear); integer quotas in SQLite /tmp
                              ▼
                         Sarvam AI APIs (server-side keys only)
```

- **Auth & isolation:** Non-public `/api/*` endpoints require a verified signed session cookie when `REQUIRE_ACCESS_CODE=1`; stateful lessons, PDFs, tasks, and voice clips enforce per-session (`sid`) ownership.
- **AI & PDF guardrails:** Untrusted PDFs and learner inputs are sanitized with `sarvam.wrap_untrusted()` to prevent XML tag breakouts, constrained to strict JSON schemas, and checked against verbatim learner quotes and valid page ranges (`1..pages`). Ungrounded PDF questions are flagged `beyond_document`.
- **Embeddings boundary:** Public concept catalogue vectors can be cached in `content/learn_embeddings_cache.json`. User PDF chunk vectors live strictly in memory per session and are never persisted to disk or shared.
- **Privacy:** Voice, transcripts, and PDFs (max 5 MB, 25 pages) are handled in memory and purged on `POST /api/access/lock` or `POST /api/session/clear`. Because unlocked sessions call Sarvam APIs, Wobble cannot verify deletion inside Sarvam's systems—avoid uploading confidential documents.
- **Storage note:** This repo has **no cloud SSO/account database**. My Wobbles (**Practice** and **Discoveries** tabs) and Learn preferences persist locally in `localStorage`.

## Credits

Screens and pixel art started from a design created in Google Stitch. Fonts: Instrument Sans, Recursive, Source Code Pro, and Noto Sans (licences in `static/fonts/`). Icons: [Lucide](https://lucide.dev). The project started as *Teach a Creature*, so the repository keeps that name.
