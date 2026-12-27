# Wobble

**Get your wobbles out before the interview — or discover something new with a curious friend.**

Wobble is a friendly, hyperactive little brain with headphones in a midnight study room. Built for the **Sarvam Year-End Hackathon (Learn a New Skill track)**, Wobble helps you learn new skills, prepare for interviews, and build confidence speaking out loud in **English and 10 Indian languages (Hindi, Gujarati, Bengali, Marathi, Tamil, Telugu, Kannada, Malayalam, Punjabi, Odia)** with natural code-switching.

Live production URL: https://learnwithwobble.onrender.com/

![The welcome screen: Wobble studies at a desk by a rainy window at night](design/screens/welcome.jpg)

## Two journeys in Wobble's world

### 1. Practice — *"You've learnt it. Now let's see if you can explain it."*
Late-night interview rehearsal at Wobble's desk, with three focused paths where **you do most of the talking**:

| Path | What happens |
|---|---|
| **Choose a topic** | Pick a curated AWS topic or enter any technical topic. Rehearse via Warm Up, Interview Room, Pressure Round, or a live Call Wobble session. Wobble listens, verifies concepts across Sarvam 105B + Sarvam Prism, challenges misconceptions with real quotes, and probes shaky parts. |
| **HR & behavioural (STAR)** | Curated question bank across **Introductions, Teamwork, Leadership, Conflict, Failures, Strengths, and Situational** prompts. Wobble tracks Situation, Task, Action, and Result with quote-verified evidence and probes gaps out loud. |
| **Prepare for a job role (PDF)** | Upload digital or scanned PDFs (max 5 MB, up to 25 pages) parsed strictly in memory via **Sarvam Document AI Parse** (with page-numbered local `pypdf` fallback for digital text). Shows parsing progress, prioritised topics, and interview questions marked **From document** (page + excerpt) vs **Beyond document · AI follow-up**. |
| **Interview in 15 minutes? (Quick Prep)** | Choose 5, 15, or 30 minutes and a topic, role, or PDF for a calm duration-fitted sprint with recap and three things to remember. |
| **5-min Interview Rehearsal** | Signature focused loop using a topic, HR bank theme/question, or uploaded PDF: 3–4 adaptive questions + 1 realistic scenario, pause/retry without penalty, Prism verification, evidence-backed strengths, gaps saved to **My Wobbles**, one improved answer, and questions worth revisiting. |

### 2. Learn Something New & My Wobbles
- **Learn Something New** (*"No idea what to study? Let's discover something together."*) — voice-first concept discovery in Wobble's little library with category/difficulty controls, **Shuffle a concept**, short explanation + analogy + practical example, interruptions, and one application puzzle.
- **My Wobbles** — a personal desk notebook stored locally in your browser (`localStorage`) that automatically collects genuine gaps from completed Practice, Quick Prep, STAR, and Learn sessions and tests them again with fresh questions before marking them Steady.

## What makes it different

- **You see where you stand while you talk.** Every idea in a topic is steady, shaky, not sure or not
  said yet. Tap one to see the words behind it.
- **Every verdict needs proof.** The AI must quote your exact words. If the quote is not really in
  what you said, the verdict is thrown away and a second check reads your answer part by part. If
  that does not settle it, the idea says "Not sure" instead of guessing.
- **Wobble does not hand you the answer.** It repeats what you said and asks what would happen in a
  real situation. If it had to tell you an idea, your recap says so.
- **Then comes a case you have not seen.** Repeating a definition is easy. Using it is the test.
- **No score.** One short talk cannot give an honest one.

![The recap: the study room at sunrise, what is steady and what is not, and one next step](design/screens/recap.jpg)

The pictures on this page were taken on a test server with sample answers.

## How it uses Sarvam (Product Matrix)

| Sarvam Product / Model | Role in Wobble |
|---|---|
| **Sarvam 105B** (`sarvam-105b`) | Lesson generation & verification, STAR/rehearsal/topic conversation, adaptive follow-ups, PDF topic/question structuring |
| **Sarvam Prism** (`sarvam-prism`) | Second-pass typed decision & probability verifier (`correct`, `incomplete`, `contradicted`, `not_addressed`); triggers `"Evidence checked"` badge & clarifying questions when 105B/Prism disagree |
| **Document AI Parse** (`doc_ai.parse`) | Digital & scanned PDF OCR preserving `[Page N]` markers and headings in memory (with local `pypdf` text fallback; download URLs never exposed) |
| **Saaras v4** (`saaras:v4`) | Alternate STT engine for mixed-language technical speech (`codemix` native+English or `translit` romanised) + opt-in Dictate vs Saaras comparison |
| **Dictate** (`dictate.transcribe`) | Fast default STT converting mixed English/Indic speech into editable English letters |
| **Bulbul v4 Flash** (`bulbul:v4-flash`) | Spoken voice output across all 11 supported language codes using native-script input |
| **Mayura v1 & Transliterate** | Code-mixed translation (`en-IN` <-> 10 Indian languages) preserving technical English terms, supporting both Romanised & Native script captions |
| **Voice Agents** | Optional real-time WebSocket voice calls (`en`, `hi`, `gu` only — see language matrix below) |
| **Token Factory — EmbeddingGemma 2** (`embeddinggemma-2`, `POST /v2/embeddings`) | Semantic concept recommendations (`POST /api/learn/related`, "Explore something related" in Learn recap & My Wobbles → Discoveries) and session-isolated PDF chunk retrieval (`POST /api/pdf/search`) with page citations and local keyword fallback. *Offline-tested; live API smoke test pending credit run.* |
| **Content Studio — Dubbing API** | Admin-only offline script (`scripts/dub_onboarding.py`, `--dry-run` by default requiring `--execute --approve-credits`) + lazy-loaded localized onboarding clip player (`static/media/onboarding/manifest.json`) in the public guided demo with English/Hindi/Gujarati captions and English fallback. *Script & UI wired; paid dubbing job pending credit approval & native-speaker review.* |

## Language Support Matrix

Centralised in [`app/language.py`](app/language.py) and exposed via `/api/content`:

| Language | BCP-47 | Translate + Captions | Bulbul TTS + Saaras STT (API smoke tested) | Live Voice Agents | Native-speaker quality audit |
|---|---|---|---|---|---|
| English | `en-IN` | Yes | Tested (`ishita_en_social`) | Supported | Tested |
| Hindi | `hi-IN` | Yes | Tested (`ishita_hi_social`) | Supported | Tested |
| Gujarati | `gu-IN` | Yes | Tested (`ishita_hi_social`) | Supported | Tested |
| Bengali | `bn-IN` | Yes | API smoke tested (`roopa_bn_conversational`) | Not enabled (use voice turns) | Needs native human review |
| Marathi | `mr-IN` | Yes | API smoke tested (`ishita_mr_conversational`) | Not enabled (use voice turns) | Needs native human review |
| Tamil | `ta-IN` | Yes | API smoke tested (`gokul_ta_narration`) | Not enabled (use voice turns) | Needs native human review |
| Telugu | `te-IN` | Yes | API smoke tested (`kavitha_te_conversation`) | Not enabled (use voice turns) | Needs native human review |
| Kannada | `kn-IN` | Yes | API smoke tested (`chaitra_kn_conversation`) | Not enabled (use voice turns) | Needs native human review |
| Malayalam | `ml-IN` | Yes | API smoke tested (`ishita_en_social`) | Not enabled (use voice turns) | Needs native human review |
| Punjabi | `pa-IN` | Yes | API smoke tested (`anand_pa_conversation`) | Not enabled (use voice turns) | Needs native human review |
| Odia | `od-IN` | Yes | API smoke tested (`ishita_en_social`) | Not enabled (use voice turns) | Needs native human review |

*Note: Non-Hindi/Gujarati regional languages have been verified via automated end-to-end API smoke tests (English -> Mayura code-mixed translation -> Bulbul v4 Flash MP3 -> Saaras v4 STT round-trip), not yet human native-speaker linguistic quality audits.*

## Try it without a key

Download the project and open `demo/Wobble-demo.html` in a browser. It is the real page with sample
answers. Nothing is recorded or sent.

## Run it yourself

You need Python 3.13 and a [Sarvam](https://www.sarvam.ai) API key.

**Windows (PowerShell)**

```powershell
git clone https://github.com/shlokamdar/teach-a-creature.git
cd teach-a-creature
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
copy .env.example .env
```

**Mac or Linux**

```bash
git clone https://github.com/shlokamdar/teach-a-creature.git
cd teach-a-creature
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env
```

Put your key in `.env` as `SARVAM_API_KEY`, then start the app:

```powershell
.venv\Scripts\python -m uvicorn app.main:app --reload
```

On Mac or Linux, use `.venv/bin/python` instead. Open http://localhost:8000 and allow the mic.
Chrome works best.

## Switch on live calls

This part is optional. Without it, "Call Wobble" works in turns: you talk, pause, and Wobble answers.

1. In Sarvam's **Voice Agents**, create an agent and paste in `voice-agent/wobble.txt`.
2. Add two input variables, `topic` and `ideas_here`. Put them where the text says `TOPIC_HERE` and
   `IDEAS_HERE`.
3. In the agent's **Settings**, give people time to think:

   | Setting | Value |
   |---|---|
   | Let callers interrupt | On |
   | Eagerness to respond | One step more patient than Balanced |
   | Nudge quiet callers | After 30 seconds |
   | Hang up after unanswered nudges | Off |
   | Max call length | 5 minutes |

4. Click **Commit agent**. Calls only use a committed version.
5. Fill in the four `VOICE_` lines in `.env`. `VOICE_API_KEY` comes from the Voice Agents settings.
   It is not the same key as `SARVAM_API_KEY`.
6. Check it without starting a call:

```powershell
.venv\Scripts\python -m app.live
```

It should print `OK. Live calls can connect.`

## Guided demo & access-code protection

Everyone can explore the public homepage and launch the **Guided demo** (`See how Wobble works`), which walks through sample Practice and Learn conversations with prerecorded local audio (`samples/`), sample transcriptions, concept map updates, follow-ups, and a Morning-After Recap while making **zero paid Sarvam API calls**. Real microphone recording, custom topics, PDF coaching, and live sessions require an access code.

To unlock live Sarvam 105B, Dictate speech, Bulbul TTS, custom topics, PDF uploads, and Voice Agent calls on a public deployment without user accounts or passwords:

1. **Generate an access-code SHA-256 hash** (never commit plain codes or hashes):
   ```powershell
   .venv\Scripts\python -c "import hashlib; print(hashlib.sha256(b'your-secret-code').hexdigest())"
   ```
2. **Generate a session signing secret**:
   ```powershell
   .venv\Scripts\python -c "import secrets; print(secrets.token_hex(32))"
   ```
3. Set `REQUIRE_ACCESS_CODE=1`, `ACCESS_CODE_HASHES=<comma-separated-hashes>`, and `SESSION_SECRET=<secret>` in `.env` (locally) or in Render's **Environment** dashboard.
4. **Rotate or revoke codes anytime**: update `ACCESS_CODE_HASHES` on the server—sessions carry the matched code's hash prefix, so removing a hash immediately invalidates cookies issued with that code without any frontend change.

## Put it online

`render.yaml` is configured for a free web service named `learnwithwobble` in Singapore. Create a Blueprint or Web Service from this repo and set the `sync: false` secrets (`SARVAM_API_KEY`, `ACCESS_CODE_HASHES`, `SESSION_SECRET`, and optional `VOICE_*` keys) in Render's dashboard.

Credit-protection guardrails in `render.yaml`:
- `DAILY_CALLS` (`1000`), `DAILY_LIVE_CALLS` (`15`), `SESSION_CALL_LIMIT` (`80`), `SESSION_LIVE_LIMIT` (`3`), and `SESSION_TTL_SECONDS` (`14400`).
- `QUOTA_DB_PATH=/tmp/wobble_quotas.db` persists counters across process restarts on the same container; because Render's free tier uses ephemeral `/tmp` storage across redeploys and cold spin-downs, also configure a hard spending cap in your Sarvam dashboard.

## Tests

```powershell
.venv\Scripts\python -m unittest
```

These run offline and cost nothing. Two more scripts measure the judge against explanations with
known answers, in all three languages. They call the real API:

| Script | What it checks | Result on 25 Dec 2026 |
|---|---|---|
| `tests/run_eval.py` | 22 first explanations, each judged twice | 192 of 210 verdicts matched |
| `tests/run_followup_eval.py` | 26 answers to questions and cases, each judged twice | 52 of 60 verdicts matched |

The follow-up questions and the live calls have changed since then, so those numbers do not cover
them. All answers and verdicts are in `tests/`.

## What it can't do yet

- The AI can misjudge you. That is why the recap shows your exact words.
- Lessons on your own topics are written by AI and checked by a second AI call, not by a person.
- Sessions live in memory on the server (uploaded PDFs are parsed in memory and never written to disk or exposed publicly). Learn-mode explored/saved progress is remembered locally in your browser's `localStorage`.

## Privacy

- **Server-side processing**: Spoken answers, transcripts, and uploaded PDFs (max 5 MB, 25 pages) are handled strictly in memory and never written to disk or exposed publicly. Locking or clearing your session (`POST /api/access/lock` or `POST /api/session/clear`) immediately purges that session's server-side in-memory lessons, voice buffers, and PDF documents.
- **Browser storage**: **My Wobbles** notes and **Learn** concept progress are stored locally in your browser's `localStorage` and can be cleared anytime in the UI.
- **Sarvam AI third-party processing**: Unlocked sessions send audio, answers, and PDF contents to Sarvam AI APIs to generate responses. Wobble cannot verify or guarantee deletion within Sarvam AI's own systems—avoid uploading sensitive personal or confidential company documents.
- **Credentials**: `SARVAM_API_KEY`, `ACCESS_CODE_HASHES`, `SESSION_SECRET`, and `VOICE_API_KEY` stay strictly on the server.

## Security architecture

See [SECURITY.md](SECURITY.md) for the complete architecture, threat/control/test matrix, known limitations (including prompt-injection boundaries), and responsible disclosure instructions.

```text
Browser (strict CSP, no inline scripts, localStorage only)
  │  Same-origin HTTPS + HttpOnly SameSite=Lax cookie + Origin/Sec-Fetch-Site CSRF checks
  ▼
Render Reverse Proxy ──▶ FastAPI (access gate, sid ownership, wrap_untrusted(), schema & quote checks)
                              │  In-memory RAM only (purged on lock/clear); integer quotas in SQLite /tmp
                              ▼
                         Sarvam AI APIs (server-side keys only)
```

- **Auth & isolation**: Non-public `/api/*` endpoints require a verified signed session cookie when `REQUIRE_ACCESS_CODE=1`; stateful lessons, PDFs, tasks, and voice clips enforce per-session (`sid`) ownership.
- **AI & PDF guardrails**: Untrusted PDFs and learner inputs are sanitized with `sarvam.wrap_untrusted()` to prevent XML tag breakouts, constrained to strict JSON schemas, and checked against verbatim learner quotes (`find_evidence`) and valid page ranges (`1..pages`), flagging ungrounded questions as `beyond_document`.
- **HTTP hardening**: Responses set `Content-Security-Policy` (`script-src 'self'; style-src 'self'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: microphone=(self)`, `Cache-Control: no-store` on API routes, `64 KB` JSON / `5 MB` upload size caps, redacted upstream logs, and generic 500 error messages.

## Where things are

| Folder | What is in it |
|---|---|
| `app/` | The FastAPI server: `engine.py` (105B + Prism assessment & quote verification), `lessons.py`, `behavioral.py` (STAR coaching), `pdf_prep.py` (Document AI Parse + `pypdf` fallback), `rehearsal.py` (5-min rehearsal), `quickprep.py`, `learn.py`, `language.py` (11-language central config), `creatures.py`, `live.py`, `limits.py`, `sarvam.py`. |
| `static/` | Plain HTML, CSS, and JavaScript (`index.html`, `tokens.css`, `style.css`, `app.js`, `journeys.js`, `quickprep.js`, `rehearsal.js`, `demo-mode.js`, `wobble.js`, `voice.js`, `live.js`, `briefing.js`, `icons.js`), with no build step. Pixel art is in `static/art/`. |
| `content/` | Curated AWS topics, STAR behavioural bank (`behavioral.json`), Learn concept seeds (`learn_concepts.json`), questions, and multilingual Wobble lines. |
| `voice-agent/` | The instructions for the live Voice Agent |
| `design/` | Screenshots, and notes on how the design works |
| `demo/` | The offline demo |
| `tests/` | Unit tests (`test_wobble.py`, `test_journeys.py`, etc.) and measured eval results |

The project started as *Teach a Creature*, so the repo still has that name.

## Credits

The screens and the pixel art started as a design made in Google Stitch. Fonts: Instrument Sans,
Recursive, Source Code Pro and Noto Sans. Icons: [Lucide](https://lucide.dev). The licences are in
`static/fonts/`.
