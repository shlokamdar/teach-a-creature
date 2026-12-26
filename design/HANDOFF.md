# Wobble: how the design maps to the code

The page is plain HTML, CSS and JavaScript in `static/`, with no build step. The server decides every verdict and every next step. The page only shows them.

## Files

| File | What it holds |
|---|---|
| `static/tokens.css` | Colours, type, space, shape, for the night and for the morning. Change a value here and every screen follows. |
| `static/style.css` | Components first, then the screens in order, then smaller screens and calm motion |
| `static/art/` | The pixel art: four Wobbles, two rooms, two room corners without Wobble |
| `static/wobble.js` | Which Wobble goes with which mood, and the chips that show the ideas |
| `static/app.js` | The session: screens, modes, mic, clock, messages |
| `static/live.js` | Live calls and turn-by-turn calls, with the same screen |
| `static/briefing.js` | The learning recap |
| `static/voice.js` | Recording, and the length of a pause in a call in turns (`YOUR_TURN`) |
| `demo/` | The offline demo. `demo/build.py` rebuilds it from the real page. It is never served by the app. |

## The seven screens

| Screen | Section in `index.html` | Picture |
|---|---|---|
| Welcome | `#home` | the night room. Wobble is part of the picture, so no other Wobble is added. |
| Practice | `#setup` | the window corner, and one Wobble |
| Warm Up, Interview Room, Pressure Round | `#room`, with `data-mode` on the body | a room corner, and one Wobble. When the feedback card shows its own, the one at the top steps aside. |
| Call | `#phone` | the window corner, and one Wobble in a soft glow |
| Learning recap | `#briefing`, with the morning colours | the sunrise room, with Wobble in it |

## The four states of an idea

Colour is never the only sign. Each state has its own mark and name.

| Server verdict | Name on screen | Mark | Colour | Recap group |
|---|---|---|---|---|
| `correct` | Steady | tick | mint | Steady, or Getting there if Wobble had to tell you |
| `misconception` | Shaky | wave | coral | Shaky |
| `unclear` | Not sure | question mark | lavender | Getting there |
| `missing` | Not said yet | dot | grey | Not said yet |

There is no score, in points or in percent. The feedback card uses the same words: Steady, Getting there, Shaky or Just started.

## Screens and routes

| Screen | Starts with | Goes on with |
|---|---|---|
| Practice | `GET /api/content` | `POST /api/lesson` for your own topic |
| Warm Up | `POST /api/teach` | `/api/answer`, `/api/hint`, `/api/skip`, then `/api/apply` |
| Interview Room | `POST /api/teach` with `mode: "interview"` | one `/api/answer`, then `/api/apply` |
| Pressure Round | `POST /api/situation` for each case | `/api/apply` |
| Live call | `POST /api/live/start` | `/api/live/heard`, `/api/live/caption`, `/api/live/again` if the line closed, `/api/live/end`, then `/api/apply` |
| Call in turns | the Warm Up routes | the Warm Up routes |
| Recap | the reply of `/api/apply`, or `POST /api/finish` when you stop early | `POST /api/retry` for Untangle this next |

## What the page keeps

`stage` is `teach`, `answer`, `apply` or `judged`. The server's `asked` and `situation` decide which one comes next:
- `asked` is set: a question
- `situation` is set: the real case
- neither: the wrong topic

`data-voice` on the body is the one place for the mic status: `ready`, `recording`, `writing`, `edit`, `thinking`, `sent` or `blocked`. On a call it is `data-state` on `#handset`. The words on screen come from these two and nothing else.

## Your words

1. Tap the mic and talk. A long answer appears piece by piece.
2. The words land in the box. Edit them, or record again to add more.
3. Send to Wobble, or Ctrl+Enter. Nothing is sent by itself.
4. Wobble's reply opens under your words. Answer out loud or Type my answer moves its question to the top.

## When something goes wrong

| What happened | What you see | What is kept |
|---|---|---|
| Mic blocked or missing | The reason, and Type instead | Everything |
| Nothing heard, or too short | The reason | The words already in the box |
| No answer after 8 seconds | "Still thinking. Your words are safe here." | The request goes on |
| Request failed | The reason, and Try again | Your words |
| No voice | "No sound" on the replay button | The text |
| Credits used up | The reason, and See my recap | The session |
| Server restarted (404) | Start this topic again | Your words, not the verdicts |
| Topics did not load | The reason, and a reload button | Nothing was started yet |
| Live line closed or dropped | Keep talking, or Go to the real case | The verdicts and the time left. The same call goes on, up to 4 times. |
| Time is up | A nudge to finish. It never cuts you off. | Everything |

## Taking turns on a call

| You | Wobble |
|---|---|
| start to talk (0.12 seconds) | gets quieter |
| keep talking (0.6 seconds) | stops, even if Sarvam did not notice you |
| only coughed | goes on at normal volume |
| tap Let me talk | stops |
| say nothing for 4 seconds | waits, and the screen suggests an idea to start with |

The bars show how loud you are. Wobble learns how loud its own echo is while it says hello, so it can't be cut in on by voice during that first second and a half. The numbers are at the top of `static/live.js`.

## Moods and motion

| Picture | Moods |
|---|---|
| listening | idle, listening, talking, encouraging, ringing |
| thinking | thinking, asking |
| confused | a new mistake, the wrong topic, something failed |
| happy | an idea clicks, a case is solved |

The exact list is `EXPRESSION` in `static/wobble.js`. The pictures are pixel art at their true size, scaled up with `image-rendering: pixelated`.

Motion is a slow bob, the lamp and four stars. Calm motion on the welcome page stops all of it and is remembered. So does the reduced motion setting of the computer or phone.

## Sizes

- Every control is at least 44 px high.
- Checked at 1440, 1024, 820, 390 and 320 px wide.
- On a phone the mic and Send stay at the bottom of the screen while the words scroll.
