# Wobble

**Get your wobbles out before the interview.**

Your interview is tomorrow. Reading your notes again feels safe, but it does not show you what
you can't explain yet. Saying it out loud does.

Explain a topic to Wobble, a very curious brain with headphones, in its night study room. Wobble
listens, shows which ideas are steady and which are shaky, and asks about the shaky ones. In the
morning you get a recap with your own words in it, and one thing to practise next.

It works in English, Hindi, Gujarati, or the mix you really speak.

![The welcome screen: Wobble studies at a desk by a rainy window at night](design/screens/welcome.jpg)

Built solo for the Sarvam Year-End Hackathon.

## Four ways to practise

| Mode | What happens |
|---|---|
| **Warm Up** | Explain a topic in your own words. Wobble asks about the shaky parts, and you can ask for a hint. |
| **Interview Room** | One question, one follow-up, one real case. After each answer you see what landed and one thing to sharpen. |
| **Pressure Round** | Straight into real cases, with a two-minute countdown if you want one. |
| **Call Wobble** | A live phone-style conversation of up to 3 minutes. Cut in, think out loud, ask for a hint. |

There are three AWS lessons with facts from the AWS docs. You can also type any other topic, and
Sarvam writes a lesson for it on the spot.

What you record lands in a box first. Fix a misheard word, add to it, then send it.

| Warm Up | Call Wobble |
|---|---|
| ![Warm Up: a follow-up question that quotes the learner's own words](design/screens/warm-up.jpg) | ![A live call: captions, and ideas that turn steady or shaky](design/screens/call.jpg) |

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

## Put it online

`render.yaml` is ready for a free web service on Render. Create a Blueprint from this repo and type
the keys into Render's dashboard. Two limits protect the credits: `DAILY_CALLS` (1000 requests to
Sarvam) and `DAILY_LIVE_CALLS` (15 calls).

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
- Sessions live in memory. A server restart ends them, and nothing is saved between visits.

## Privacy

Your voice and words go to Sarvam to be understood. This app does not store them. The API keys stay on
the server and never reach the browser.

## Where things are

| Folder | What is in it |
|---|---|
| `app/` | The FastAPI server. `engine.py` judges, `live.py` opens calls, `lessons.py` writes lessons. |
| `static/` | The page: plain HTML, CSS and JavaScript, with no build step. The pixel art is in `static/art/`. |
| `content/` | The AWS lessons, the questions and everything Wobble says, in three languages |
| `voice-agent/` | The instructions for the live agent |
| `design/` | Screenshots, and notes on how the design works |
| `demo/` | The offline demo |
| `tests/` | The tests and the measured results |

The project started as *Teach a Creature*, so the repo still has that name.

## Credits

The screens and the pixel art started as a design made in Google Stitch. Fonts: Instrument Sans,
Recursive, Source Code Pro and Noto Sans. Icons: [Lucide](https://lucide.dev). The licences are in
`static/fonts/`.
