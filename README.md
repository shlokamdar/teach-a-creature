# Wobble

**Get your wobbles out before the interview — or discover something new with a curious friend.**

Wobble is a friendly, hyperactive little brain with headphones in a midnight study room. Built for the **Sarvam Year-End Hackathon (Learn a New Skill track)**, Wobble helps you learn new skills, prepare for interviews, and build confidence speaking out loud in **English, Hindi, Gujarati, or the mix you really speak**.

![The welcome screen: Wobble studies at a desk by a rainy window at night](design/screens/welcome.jpg)

## Two journeys in Wobble's world

### 1. Practice — *"You've learnt it. Now let's see if you can explain it."*
Late-night interview rehearsal at Wobble's desk, with three focused paths where **you do most of the talking**:

| Path | What happens |
|---|---|
| **Choose a topic** | Pick a curated AWS topic or enter any technical topic. Rehearse via Warm Up, Interview Room, Pressure Round, or a live Call Wobble session. Wobble listens, challenges misconceptions with real quotes from your words, and asks targeted follow-ups. |
| **HR & behavioural (STAR)** | Curated question bank across **Introductions, Teamwork, Leadership, Conflict, Failures, Strengths, and Situational** prompts. Wobble tracks Situation, Task, Action, and Result with quote-verified evidence, shares constructive feedback, and probes gaps so you can refine your story out loud. |
| **Prepare for a job role (PDF)** | Paste the built-in study-guide prompt with your job description into your preferred AI, export as a PDF, and upload it (in-memory only, never stored or exposed publicly). Wobble extracts prioritised topics—choose or shuffle any topic to launch a source-grounded practice session. |
| **Interview in 15 minutes? (Quick Prep)** | Choose 5, 15, or 30 minutes and a topic, role, or PDF. Wobble generates a duration-fitted revision plan with high-value concepts, common traps, and one scenario, guides you with a calm non-penalising countdown, and ends with a concise recap + three things to remember. |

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

## How it uses Sarvam

| Sarvam | What it does here |
|---|---|
| **Voice Agents** | The live call. The browser talks to Sarvam directly, so it feels like a phone call. |
| **Sarvam 105B** | Compares your words with the checklist, and writes and checks lessons for new topics |
| **Dictate** | Turns speech into text, and keeps mixed Hindi, Gujarati and English in English letters |
| **Bulbul v4 Flash** | Wobble's voice in the other modes |
| **Translate and Transliterate** | Questions in your language, and captions you can read in any script |

During a live call the agent only holds the conversation. Your own words go to the same judge as in
the other modes, while you keep talking.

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

Your voice and words go to Sarvam to be understood. This app does not store them. The API keys stay on
the server and never reach the browser.

## Where things are

| Folder | What is in it |
|---|---|
| `app/` | The FastAPI server: `engine.py` (verdict/quote checking), `lessons.py` (topic & PDF-grounded lessons), `behavioral.py` (STAR coaching), `pdf_prep.py` (in-memory PDF parsing & topic extraction), `learn.py` (concept shuffle & dialogue), `live.py` (Voice Agents), `sarvam.py` (Sarvam SDK wrapper). |
| `static/` | Plain HTML, CSS, and JavaScript (`index.html`, `tokens.css`, `style.css`, `app.js`, `journeys.js`, `wobble.js`, `voice.js`, `live.js`, `briefing.js`, `icons.js`), with no build step. Pixel art is in `static/art/`. |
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
