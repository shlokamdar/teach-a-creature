# Architecture & Repository Map

## Folder Inventory

| Folder | Contents |
|---|---|
| `app/` | FastAPI server: `main.py` (routes, GZip, CSRF, security headers), `accounts.py` (Supabase Auth PKCE, hashed sessions, per-user/global quotas, durable data sync), `access.py` (rollback access-code gate), `engine.py` (105B + Prism assessment & quote verification), `lessons.py`, `behavioral.py` (STAR coaching), `pdf_prep.py` (Document AI Parse + `pypdf` fallback + page-tagged chunking), `jd_prep.py` (JD study-guide notebook + strict concept matching), `embeddings.py` (Token Factory `embeddinggemma-2` retrieval + keyword fallback), `rehearsal.py`, `quickprep.py`, `learn.py` (curiosity-led multi-segment journeys), `language.py` (11-language registry), `creatures.py`, `live.py`, `limits.py`, `sarvam.py`. |
| `db/` | `accounts.sql` — idempotent Postgres schema (`wobble_sessions`, `wobble_data`, `wobble_usage`), RLS policies, and 7 `service_role`-only RPC functions. |
| `supabase/` | Initialized Supabase CLI config (`config.jsonc`) and pushed migration `migrations/20261228153407_wobble_accounts.sql`. |
| `static/` | Vanilla HTML/CSS/JS (zero build step, deferred scripts): `index.html`, `tokens.css`, `style.css`, `i18n.js` (EN/GU/MR static dictionaries), `account.js`, `tour.js` (first-visit/replayable guided tour), `app.js`, `journeys.js`, `jd-prep.js`, `quickprep.js`, `rehearsal.js`, `demo-mode.js`, `wobble.js`, `voice.js`, `live.js`, `briefing.js`, `icons.js`. Media lives in `static/art/`, `static/fonts/`, and `static/media/onboarding/`. |
| `content/` | Curated AWS topics, STAR behavioural bank (`behavioral.json`), Learn concept seeds (`learn_concepts.json`), questions, Gujarati script map (`gujarati.json`), and multilingual lines. |
| `scripts/` | Admin-only offline tooling (`dub_onboarding.py` for Content Studio dubbing). |
| `voice-agent/` | System prompt instructions for the optional Sarvam Voice Agent. |
| `demo/` | Standalone offline HTML preview. |
| `tests/` | `184` offline unit/regression tests (including `test_accounts.py`, `test_jd_prep.py`, `test_security.py`, `test_day3_user_testing.py`, `test_day4_release_readiness.py`, `test_token_factory_and_studio.py`). |

## System & Security Architecture

See [`SECURITY.md`](../SECURITY.md) for the complete threat/control/test matrix and responsible disclosure instructions.

```text
Browser (strict CSP, deferred JS, no Supabase keys or tokens)
  │  Same-origin HTTPS + HttpOnly SameSite=Lax cookie + Origin/Sec-Fetch-Site CSRF checks
  ▼
Render Reverse Proxy ──▶ FastAPI (GZip, auth/access gate, sid ownership, wrap_untrusted(), schema & quote checks)
                              ├──▶ Supabase Postgres (service_role only, RLS enabled)
                              │      sessions (hashed tokens), saved work (optimistic versions), atomic UTC quotas
                              └──▶ Sarvam AI APIs (server-side keys only; audio & PDFs in RAM only)
```

- **Authentication & durable persistence (`AUTH_MODE=accounts`):** Supabase verifies Google OAuth and email magic links via PKCE (`S256`). FastAPI stores only the SHA-256 hash of Wobble's random `HttpOnly` session cookie in `public.wobble_sessions`. Preferences, My Wobbles, discoveries, seen history, and JD study-guide notebooks sync per `user_id` in `public.wobble_data` with optimistic version checks (`p_base`).
- **Rollback gate (`AUTH_MODE=access_code`):** Retains HMAC-signed access-code cookies and SQLite `/tmp` quota counters if you need to roll back instantly.
- **Zero-paid-call preview:** The public guided preview uses scripted local responses and prerecorded samples without sign-in or Sarvam calls.
- **AI, PDF & embeddings boundaries:** Untrusted PDFs and learner text are wrapped with `sarvam.wrap_untrusted()` and checked against strict JSON schemas, verbatim quotes, and page ranges. Public concept vectors may cache in `content/learn_embeddings_cache.json`; user PDF chunk vectors stay strictly in memory per session.
- **Privacy:** Voice recordings, transcripts, and PDFs (max 5 MB, 25 pages) stay strictly in server RAM and purge on lock/clear/logout. Raw recordings are never saved to `wobble_data`. Unlocked sessions transmit inputs to Sarvam AI APIs—avoid uploading confidential documents.

## Credits

Screens and pixel art started from a design created in Google Stitch. Fonts: Instrument Sans, Recursive, Source Code Pro, and Noto Sans (licences in `static/fonts/`). Icons: [Lucide](https://lucide.dev). The repository retains its original name, *teach-a-creature*.
