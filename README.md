<p align="center">
  <img src="static/favicon.svg" alt="Wobble" width="56" height="56">
</p>

# Wobble. Learn out loud.

A voice-first companion for interview rehearsal and curiosity-led learning across English and 10 Indian languages. Explain ideas aloud, catch shaky gaps from your exact words, and explore new topics naturally.

**Live app:** [learnwithwobble.onrender.com](https://learnwithwobble.onrender.com/)  
Sarvam Year-End Hackathon 2026 · Learn a New Skill · Built by **Shloka Kamdar**

## Two journeys

| Journey | What you do |
|---|---|
| **Practice** | Rehearse technical topics, **STAR** behavioural stories, **job-role PDFs**, **Quick Prep** sprints, or **5-min Interview Rehearsal**. Wobble quotes your words and probes gaps. |
| **Learn** | Curiosity-led **5 / 10 / 15-min** sessions with a persistent **Conversation / Just listen** switch, no forced quiz after every explanation, and a clean **End & recap / Finish session** exit. |

The **JD Study Guide** turns a pasted job description or PDF into an editable prep notebook (tracking *explored*, *practised*, and *completed* separately) with direct **Back to my study guide** handoffs into Learn and Practice. **My Wobbles** organizes **To revisit**, **Discoveries**, and saved guides.

## Accounts, tour & languages

- **Guided tour:** Short, skippable first-visit tour covering Practice, Learn, languages, and My Wobbles; replayable from **How it works**.
- **Accounts:** Supabase Auth supports **Google sign-in** and **verified email magic links** with durable Postgres storage, RLS, and per-user daily quotas (`AUTH_MODE=access_code` stays available as a rollback option).
- **Independent languages:** Mix **Interface** (`EN`, `GU`, `MR` static dictionaries, zero API calls), **Speech** (including Natural vs Mixed Gujarati), and **Display** languages (preserving original transcripts).

## Built with Sarvam

| Product | Role | Status |
|---|---|---|
| **Sarvam 105B** | Lessons, STAR/rehearsal coaching, curiosity-led replies, JD/PDF structuring | Live |
| **Sarvam Prism** | Second-pass typed rubric checks (`correct`, `incomplete`, `contradicted`, `not_addressed`) and JD relevance checks | Live |
| **Document AI Parse** | In-memory OCR for digital/scanned PDFs (`pypdf` fallback) | Live |
| **Dictate & Saaras v4** | Default STT plus code-mixed/transliterated STT | Live |
| **Bulbul v4 Flash** | Native-script speech (incl. `pooja_gu_conversational` for Natural Gujarati) | Live; regional native audit pending |
| **Mayura & Transliterate** | Natural vs mixed translation; Roman or native captions | Live |
| **Voice Agents** | Optional live WebSocket calls (`en`, `hi`, `gu`) | Live when configured |
| **Token Factory** (`embeddinggemma-2`) | Semantic JD concept matching, related-topic discovery, and PDF chunk retrieval (`keyword_fallback` when unavailable) | Offline-tested; live smoke test pending |
| **Content Studio** (Dubbing) | Admin-only offline script (`scripts/dub_onboarding.py`) + lazy-loaded demo player | Script & UI wired; paid dub job pending |

## Quick start

- **No sign-in needed:** Click **Try the free preview** at [learnwithwobble.onrender.com](https://learnwithwobble.onrender.com/) (zero paid API calls) or open `demo/Wobble-demo.html`.
- **Run locally:** Install `requirements.txt` in Python 3.13+, configure `.env` from `.env.example`, and run `uvicorn app.main:app --reload`.

## Testing status & limitations

- **Verified offline:** **`184 / 184`** unit/regression tests pass (auth, RLS/isolation, prompt-injection boundaries, CSRF, semantic matching, curiosity-led Learn, and JD prep), plus desktop/mobile browser checks with zero console/CSP errors.
- **Pending live verification:** Public email magic-link delivery (requires custom SMTP), cross-device account sync, live retest with the Gujarati tester, native-speaker audits for non-EN/HI voices, live `embeddinggemma-2` smoke test, and Content Studio dubbing.
- **Limitations:** AI feedback can still miss nuance (evidence quotes are always shown); raw voice recordings and PDFs are processed in memory and not stored. Live features transmit inputs to Sarvam AI—avoid uploading confidential documents.

**Docs:** [Setup & Deploy](docs/SETUP.md) · [Architecture](docs/ARCHITECTURE.md) · [Languages](docs/LANGUAGES.md) · [Testing](docs/TESTING.md) · [Security](SECURITY.md)
