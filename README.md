<p align="center">
  <img src="static/favicon.svg" alt="Wobble" width="56" height="56">
</p>

# Wobble. Learn out loud.

A voice-first companion for interview rehearsal and concept discovery across English and 10 Indian languages.

**Live demo:** [learnwithwobble.onrender.com](https://learnwithwobble.onrender.com/)  
Sarvam Year-End Hackathon 2026 · Learn a New Skill · Built by **Shloka Kamdar**

## Why I built it

Before interviews, I often understood concepts in my head yet stumbled when explaining them out loud. Re-reading notes never helped; speaking aloud and being probed on exact gaps did. Wobble began as a late-night interview desk and grew into a friendlier companion for exploring new ideas in whichever language feels natural.

## Two ways to learn

| Journey | What you do |
|---|---|
| **Practice** — *“Explain what you learnt.”* | Pick a technical topic, practise **STAR** behavioural stories, upload a **job-role PDF** for page-cited questions, run a **5/15/30-min Quick Prep** sprint, or finish a **5-min Rehearsal**. You do the talking; Wobble quotes your words and probes gaps. Defaults to English with optional native-language coaching. |
| **Learn** — *“Discover something together.”* | Multi-select interests, **Let's begin** (custom topic or **Surprise me**), and **5/10/15-min** multi-segment lessons in **Conversation** or **Just listen** mode. Separate **Interface**, **Speech**, and **Display** languages let you hear Gujarati while reading English, or run Marathi end-to-end. |

**My Wobbles** stores gaps and saved lessons locally in two tabs: **Practice** and **Discoveries**.

## Built with Sarvam

| Product | Role | Status |
|---|---|---|
| **Sarvam 105B** | Lessons, STAR/rehearsal coaching, follow-ups, PDF structuring | Live |
| **Sarvam Prism** | Second-pass typed decisions (`correct`, `incomplete`, `contradicted`, `not_addressed`) and probabilities—no numeric mastery scores | Live |
| **Document AI Parse** | In-memory OCR for digital/scanned PDFs (`pypdf` fallback) | Live |
| **Dictate & Saaras v4** | Default STT plus code-mixed/transliterated STT | Live |
| **Bulbul v4 Flash** | Native-script speech (incl. `pooja_gu_conversational`) | Live; native audit pending for regional voices |
| **Mayura & Transliterate** | Natural vs mixed translation; Roman or native captions | Live |
| **Voice Agents** | Optional live WebSocket calls (`en`, `hi`, `gu`) | Live when configured |
| **Token Factory** (`embeddinggemma-2`) | Semantic related-topic discovery and PDF chunk retrieval with keyword fallback | Offline-tested; live smoke test pending |
| **Content Studio** (Dubbing) | Admin-only `scripts/dub_onboarding.py` + lazy-loaded demo player | Wired; paid dub job pending approval |

**Languages:** English + 10 Indian languages. Static UI dictionaries cover **English, Gujarati, and Marathi** with zero page-load API calls ([docs/LANGUAGES.md](docs/LANGUAGES.md)).

## Security and privacy

The **Guided preview** makes zero paid calls. Live routes require a signed `HttpOnly` cookie from server-side SHA-256 hashed access codes, with per-session ownership, daily/session quotas, XML-escaped `<untrusted>` boundaries, schema and verbatim-quote checks, and strict CSP. Audio, transcripts, and PDFs (max 5 MB, 25 pages) stay in RAM and purge on lock/clear; notes live in `localStorage`, or in the learner's account when [accounts](docs/SETUP.md#accounts) are switched on. Avoid uploading confidential documents. See [SECURITY.md](SECURITY.md).

## Testing & what I learned

- **Verification:** `140` offline tests pass; desktop (`1280×800`) and mobile (`375×812`) smoke checks pass with zero console/CSP errors or overflow. Historical live evals (25 Dec 2026) matched `192/210` first explanations and `52/60` follow-ups.
- **Gujarati user test (Day 3):** Leaving curtains open *overnight* for morning sunlight was wrongly rejected because the prompt expected opening them *after* waking, and English idioms leaked into Gujarati. Prompts now judge causal meaning (retries capped at 2), and Natural Gujarati is split from Mixed Gujarati. Offline regressions pass; **live retest and native audio review remain pending**.
- **Limitations:** AI feedback can miss nuance (quotes are always shown). Hands-free turns require browser mic support with manual fallback.

## Getting started

- **No key needed:** Click **Try the free preview** on the [live demo](https://learnwithwobble.onrender.com/) (or open `demo/Wobble-demo.html`).
- **Local:** Install `requirements.txt` in Python 3.13+, set `SARVAM_API_KEY` in `.env`, run `uvicorn app.main:app --reload`.

**Docs:** [Setup & Deploy](docs/SETUP.md) · [Architecture](docs/ARCHITECTURE.md) · [Languages](docs/LANGUAGES.md) · [Testing & Evals](docs/TESTING.md) · [Security](SECURITY.md)
