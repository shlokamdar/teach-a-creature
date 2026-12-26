# Wobble: how the design maps to the code

The page is plain HTML, CSS and JavaScript in `static/`, with no build step. The server decides every verdict and every next step. The page only shows them.

## Files

| File | What it holds |
|---|---|
| `static/tokens.css` | Colours, type, space, shape. Change a value here and every screen follows. |
| `static/style.css` | Components and screens, in the order of the screens |
| `static/wobble.js` | The character. `wobble(mood)` is the small pose, `mindOn(element)` is the brain with one fold for each idea. |
| `static/app.js` | The session: screens, modes, mic, clock, messages |
| `static/live.js` | Live calls and turn-by-turn calls, with the same screen |
| `static/briefing.js` | The receipt at the end |
| `static/voice.js` | Recording, and the length of a pause in a call in turns (`YOUR_TURN`) |
| `demo/` | The offline demo. `demo/build.py` rebuilds it from the real page. It is never served by the app. |

## The page colour says where you are

| Screen | Token | Colour |
|---|---|---|
| Home | `--sky` | sky blue, above an edge shaped like brain folds |
| Warm Up | `--leaf` | green |
| Interview Room | `--lilac` | lilac |
| Pressure Round | `--amber` | amber |
| A call | `--night` | dark violet |

Setup takes the colour of the mode you pick, and the briefing keeps the colour of the mode you came from. Cards are paper on top of that colour.

## The four states of an idea

Colour is never the only sign. Each state has its own mark, edge, line and name.

| Server verdict | Name on screen | Mark | Edge | Line | Colour |
|---|---|---|---|---|---|
| `correct` | Clicked | tick | solid | flat | mint |
| `misconception` | Wobbly | wave | solid | shaking wave | honey |
| `unclear` | Not sure | question mark | dotted | dots | lilac |
| `missing` | Not said yet | dot | dashed | none | pale peach |

In the Interview Room the folds stay closed (`sealed`), and tapping them shows nothing. The verdicts do arrive from the server, so someone technical could find them. The page shows them only in the briefing.

## Screens and routes

| Screen | Starts with | Goes on with |
|---|---|---|
| Setup | `GET /api/content` | `POST /api/lesson` for your own topic |
| Warm Up | `POST /api/teach` | `/api/answer`, `/api/hint`, `/api/skip`, then `/api/apply` |
| Interview Room | `POST /api/teach` with `mode: "interview"` | one `/api/answer`, then `/api/apply` |
| Pressure Round | `POST /api/situation` for each case | `/api/apply` |
| Live call | `POST /api/live/start` | `/api/live/heard`, `/api/live/caption`, `/api/live/again` if the line closed, `/api/live/end`, then `/api/apply` |
| Call in turns | the Warm Up routes | the Warm Up routes |
| Briefing | the reply of `/api/apply`, or `POST /api/finish` when you stop early | `POST /api/retry` for Fix my wobbles |

New routes: `/api/situation`, `/api/hint`, `/api/finish`, `/api/retry`, `/api/live/again`.

New fields:
- `mode` and `language` in `/api/teach`
- `got_it` in `/api/answer`. It is empty in the Interview Room.
- `reaction` in a line, which is the start of its `text`

## What the page keeps

`stage` is `teach`, `answer`, `apply` or `judged`. The server's `asked` and `situation` decide which one comes next:
- `asked` is set: a question
- `situation` is set: the real case
- neither: the wrong topic

## When something goes wrong

| What happened | What you see | What is kept |
|---|---|---|
| Mic blocked or missing | The reason, and Type instead | Everything |
| No answer after 8 seconds | "Still thinking. Your words are safe here." | The request goes on |
| Request failed | The reason, Try again, Fix my words | Your words |
| No voice | "No sound" on the replay button | The text |
| Credits used up | The reason, See my briefing | The session |
| Server restarted (404) | Start this topic again | Your words, not the verdicts |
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

The bars next to "Your turn" show how loud you are. Wobble learns how loud its own echo is while it says hello, so it can't be cut in on by voice during that first second and a half. The numbers are at the top of `static/live.js`.

## The briefing

What you still have to say comes first, with the line to say and a box to tick. What clicked comes next, then the real case. Every fact is on the page once. The full answer in order is folded away.

## Moods and motion

| Mood | When | Motion |
|---|---|---|
| idle, asking, talking, encouraging | resting, or saying a line | slow bob, and the mouth moves while talking |
| listening | the mic is on | quicker bob |
| thinking | waiting for the server | slow sway |
| confused | a new mistake, or the wrong topic | four small sways |
| clicking | an idea clicks | two squishes, sparks, the fold brightens |
| celebrating | a case is solved, or nothing is left to fix | two squishes and sparks |
| ringing | a call is ringing | quick sway |
| excited | the start | two hops |
| steady, tired | all done, or something failed | still |

With reduced motion switched on, nothing moves. The marks, names and faces still change.

## Sizes

- Small pose from 120 px. Below that, use `static/favicon.svg` or `design/logo-mark.svg`.
- The brain works for 1 to 7 ideas. Lessons have 3 to 5.
- Every control is at least 44 px. The mic is 104 px on a computer and 84 px on a phone.
- On a phone the brain, the question and the mic fit on one screen of 390 by 844.
