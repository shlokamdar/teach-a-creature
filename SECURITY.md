# Wobble Security Architecture & Policy

Wobble is a FastAPI + vanilla JavaScript application designed to run on a single Render web service while keeping paid Sarvam credentials on the server, isolating untrusted user/document inputs from AI instructions, and protecting visitor privacy.

This document describes **only protections that are implemented and tested in this repository**.

---

## 1. System & Trust-Boundary Data Flow

```text
+-------------------------------------------------------------------------+
| Browser (Vanilla HTML/CSS/JS, strict CSP)                               |
|  - Locked demo: local prerecorded samples (/api/demo/audio/*), zero API |
|  - Browser localStorage: My Wobbles notebook & Learn saved/seen lists   |
|  - Optional live WebSocket audio to Sarvam Voice Agents (1-time URL)    |
+-----------------------------------+-------------------------------------+
                                    | HTTPS (HttpOnly SameSite=Lax cookie,
                                    | Origin / Sec-Fetch-Site CSRF check)
                                    v
+-------------------------------------------------------------------------+
| Render / Uvicorn Reverse Proxy (--proxy-headers restricted to private   |
| proxy CIDRs in render.yaml: RFC1918 + CGNAT 100.64/10 + loopback)       |
+-----------------------------------+-------------------------------------+
                                    v
+-------------------------------------------------------------------------+
| FastAPI Server (app/main.py)                                            |
|  [Unauthenticated Public]  GET /healthz, /, /api/content,               |
|                            /api/access/*, /auth/*, /api/demo/audio/*    |
|  [Account Auth (default)]  AUTH_MODE=accounts: Supabase PKCE (S256) +   |
|                            wobble_account HttpOnly cookie (SHA-256 hash |
|                            stored in Postgres); fail-closed on outage   |
|  [Rollback Gate]           AUTH_MODE=access_code: HMAC-SHA256 cookie    |
|                            verified on non-public /api/* routes         |
|  [AI Trust Boundary]       sarvam.wrap_untrusted() neutralizes < >      |
|                            tag breakouts; strict JSON schemas;          |
|                            find_evidence() quote checks; page-range +   |
|                            excerpt grounding; Prism 2nd-pass check      |
|  [Server RAM Only]         Active sessions, MP3 buffers, PDF docs       |
|                            (bounded LRU caches, purged on lock/clear)   |
|  [Quotas]                  Postgres advisory-locked UTC limits in       |
|                            accounts mode (SQLite /tmp in rollback mode) |
+-----------------------------------+-------------------------------------+
                                    | Server-side HTTPS (API keys never
                                    | sent to browser)
                                    v
+-------------------------------------------------------------------------+
| Sarvam AI APIs                                                          |
|  - Sarvam 105B, Sarvam Prism, Dictate, Saaras v4, Document AI Parse,    |
|    Bulbul v4 Flash TTS, Mayura Translate, Transliterate, Voice Agents   |
+-------------------------------------------------------------------------+
```

---

## Accounts (`AUTH_MODE=accounts`)

- **Sign-in:** Supabase checks the person, using PKCE. The verifier sits in a short-lived HttpOnly cookie, so a stolen code is useless in another browser. Only verified emails are accepted.
- **Session:** one random HttpOnly, SameSite=Lax, Secure cookie for 7 days. The database holds only its hash. Signing out deletes it. Supabase's tokens and key never reach the browser.
- **Isolation:** the server takes the user ID from the session, never from the request. Tables have row-level security with no policies, and only the server's key can use them.
- **Spending:** each Sarvam request, retries included, takes one unit in a single locked database step. If that step fails, the request is not sent.
- **Abuse:** limits per IP and per person, capped bodies, and a second copy of a running request is refused.
- **Saved:** notes, discoveries, guides, interests and language settings. Never recordings.

Code: [accounts.py](app/accounts.py), [accounts.sql](db/accounts.sql). Tests: `tests/test_accounts.py`.

---

## 2. Threat, Control & Test Matrix

| Threat / Risk | Implemented Control | Code Location | Verification Test |
|---|---|---|---|
| Unauthenticated use of paid Sarvam APIs | `REQUIRE_ACCESS_CODE=1` enforces HMAC-SHA256 signed `wobble_session` cookie across all non-public `/api/*` routes; zero-API demo works without credentials | [access.py](app/access.py), [main.py](app/main.py) | `test_all_metered_endpoints_reject_unauthenticated_requests`, `test_every_non_public_api_route_requires_access_session` |
| Brute-force & forged `X-Forwarded-For` bypass | Per-IP unlock throttling (`5` failures / `10m`); `render.yaml` restricts `--forwarded-allow-ips` to private/CGNAT proxy CIDRs; `_client_ip()` resolves rightmost non-private hop only behind private proxy | [access.py](app/access.py), [main.py](app/main.py), [render.yaml](render.yaml) | `test_wrong_code_rate_limit_and_fail_closed`, `test_xff_spoofing_cannot_bypass_unlock_lockout` |
| Cross-session data/PDF/clip hijack | Stateful sessions, uploaded PDFs, Doc AI tasks, and voice clips store `sid`; routes enforce ownership (`403` / `404` mismatch) | [main.py](app/main.py), [pdf_prep.py](app/pdf_prep.py), [creatures.py](app/creatures.py), [rounds.py](app/rounds.py), [behavioral.py](app/behavioral.py), [learn.py](app/learn.py), [quickprep.py](app/quickprep.py), [rehearsal.py](app/rehearsal.py) | `test_session_ownership_prevents_cross_session_hijack` |
| Prompt injection via PDFs or answers | `sarvam.wrap_untrusted()` strips non-printable chars and neutralizes `<` / `>` inside XML boundaries across all prompts; outputs constrained via `strict: True` JSON schemas | [sarvam.py](app/sarvam.py), [engine.py](app/engine.py), [lessons.py](app/lessons.py), [pdf_prep.py](app/pdf_prep.py), [behavioral.py](app/behavioral.py), [learn.py](app/learn.py), [quickprep.py](app/quickprep.py), [rehearsal.py](app/rehearsal.py) | `test_synthetic_pdf_prompt_injection_isolation_and_page_grounding`, `test_adversarial_answers_isolated_and_unverified_scores_rejected` |
| Fabricated evidence or out-of-range PDF citations | `engine.find_evidence()` downgrades unsupported `correct` / `strong` / `steady` claims; `pdf_prep.ingest_pdf()` clears out-of-range `source_page` (`1..pages`) and downgrades ungrounded `document` questions to `beyond_document` with a warning | [engine.py](app/engine.py), [pdf_prep.py](app/pdf_prep.py) | `test_synthetic_pdf_prompt_injection_isolation_and_page_grounding`, `test_fake_quote_gets_a_second_opinion_for_that_point_only`, `test_rehearsal` |
| Cross-site request forgery (CSRF) & framing | Unsafe `/api/*` requests reject mismatched `Origin` (`null` or cross-host) and `Sec-Fetch-Site: cross-site` (`403`); no CORS wildcard headers; `SameSite=Lax`, `HttpOnly`, HTTPS `Secure` cookies; `X-Frame-Options: DENY` + `frame-ancestors 'none'` | [main.py](app/main.py), [access.py](app/access.py) | `test_csrf_cross_origin_posts_blocked_and_no_cors_wildcard`, `test_security_headers_csp_and_safe_errors` |
| Oversized uploads & worker exhaustion | PDF uploads capped at `5 MB` and `25` pages, MIME + `%PDF-` header + encryption check; audio uploads capped at `5 MB`; Doc AI bounded by `BoundedSemaphore(3)` + explicit HTTP timeouts | [pdf_prep.py](app/pdf_prep.py), [main.py](app/main.py), [sarvam.py](app/sarvam.py) | `test_pdf_validation_and_ordinary_end_to_end_flows`, `test_parse_pdf_no_api_key_skips_quota_and_page_limit_rejects_oversize` |
| Secret/payload leakage in logs or client | Secrets stay in env vars; Voice Agent URL requested server-side (`live.connect()`); upstream HTTP response bodies and arbitrary Prism exception strings redacted from stdout; unhandled `500` errors stripped of tracebacks; `Cache-Control: no-store` on API responses | [sarvam.py](app/sarvam.py), [live.py](app/live.py), [main.py](app/main.py) | `test_logs_never_leak_upstream_secrets_and_session_purge_deletes_ram`, `test_the_key_never_reaches_the_browser`, `test_security_headers_csp_and_safe_errors` |
| Stale server-side session data retention | Uploaded PDFs, voice clips, and sessions reside only in bounded in-memory `OrderedDict`s; `POST /api/access/lock` and `POST /api/session/clear` immediately purge all server RAM state owned by the session | [main.py](app/main.py) | `test_logs_never_leak_upstream_secrets_and_session_purge_deletes_ram` |

---

## 3. Privacy, Retention & Third-Party Processing

- **Wobble server (FastAPI)**:
  - **Recordings & uploaded PDFs**: Processed strictly in memory (`bytes` / `io.BytesIO`), never written to disk, and never exposed via public URLs or Document AI signed download links.
  - **Active sessions & generated MP3 clips**: Kept in bounded in-memory caches (`<= 25` PDF docs, `<= 120–150` sessions/voice clips) and immediately deleted from RAM when you lock/exit (`POST /api/access/lock`) or clear (`POST /api/session/clear`), or on worker restart.
  - **Quota counters**: Only integer daily call/session counts keyed by UTC date and opaque session ID (`sid`) are written to `QUOTA_DB_PATH` (SQLite) — no audio, PDFs, or transcripts.
- **Supabase Postgres (`AUTH_MODE=accounts`)**:
  - **Stored**: hashed session tokens (`wobble_sessions`), per-user preferences/My Wobbles/discoveries/JD guides (`wobble_data`, 400 KB limit per entry), and UTC integer quota counters (`wobble_usage`). All tables enforce RLS and grant access strictly to `service_role`.
  - **Never stored**: raw voice recordings or uploaded PDF files.
- **Browser (`localStorage`)**:
  - Holds guest/cached preferences, **My Wobbles**, **Learn** progress, and JD return context (`wobble_jd_return_ctx_v1`); never holds Supabase keys, access codes, or tokens. Users can delete entries or clear history anytime.
- **Third-party processing (Sarvam AI)**:
  - When unlocked features run, your speech audio, typed answers, and PDF study-guide text are transmitted server-to-server over HTTPS to Sarvam AI (`105B`, `Prism`, `Dictate`, `Saaras v4`, `Document AI`, `Bulbul`, `Mayura`, and optional `Voice Agents`) to perform transcription, evaluation, translation, and speech synthesis.
  - **Retention honesty**: Wobble does not retain your recordings or PDFs after processing/session purge, **but Wobble cannot verify or guarantee deletion timelines inside Sarvam AI's third-party infrastructure**; Sarvam's own API data-retention and privacy policies govern upstream handling. Do not upload confidential personal data, proprietary company secrets, or regulated documents.

---

## 4. Known Limitations

1. **Prompt injection cannot be 100% solved**: Delimiter escaping (`wrap_untrusted`), strict schemas, verbatim quote checking, and page grounding raise the bar against instruction hijacking in PDFs and learner answers, but sufficiently subtle adversarial text may still bias qualitative LLM coaching wording. Never rely on automated scores without reading the evidence quotes.
2. **Free-tier ephemeral state (`render.yaml`)**: `QUOTA_DB_PATH` lives under `/tmp` on Render Free and resets on container redeploys or cold spin-downs. Set a **hard spending limit in your Sarvam dashboard** as an independent billing backstop.
3. **In-memory per-IP visit rate limiting**: `limits._visits` resets if the single Uvicorn worker restarts (note: brute-force unlock failures persist across soft restarts in `QUOTA_DB_PATH` when set, keyed by hashed IP).
4. **CSP compatibility**: Both `script-src` and `style-src` are locked to `'self'` with zero `'unsafe-inline'`; live audio-meter updates rely strictly on CSSOM custom properties (`style.setProperty`).
5. **Regional language quality**: Non-Hindi/Gujarati regional languages are smoke-tested at the API level, not yet audited by native speakers.

---

## 5. Responsible Disclosure

If you discover a security issue, exposed secret, or abuse vector in Wobble:
1. Do **not** publish access codes, session tokens, or exploit payloads against the live hackathon deployment.
2. Open a private vulnerability report via the repository's **GitHub Security Advisories** tab (`shlokamdar/teach-a-creature`) or contact the maintainer directly before public disclosure.
