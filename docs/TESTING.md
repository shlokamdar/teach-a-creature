# Testing & Evaluation Log

## Automated Offline Regression Suite (`140` tests)

Run offline with zero Sarvam credits:

```powershell
$env:SARVAM_API_KEY="offline-audit"
.\.venv\Scripts\python.exe -m unittest discover -s tests
```

Verified on 27 Dec 2026:
- **Existing regression suite:** `128` passed (`7.774s`) — covers auth/access gating, session ownership, PDF validation & prompt-injection boundaries, quotas, Prism fallback, Saaras/Dictate paths, and Practice/Learn flows.
- **Day 3 user-testing regressions** ([`tests/test_day3_user_testing.py`](../tests/test_day3_user_testing.py)): `7` passed (`0.028s`) — covers semantic equivalence (curtains open overnight), fresh-air-only retry & 2-retry cap, Natural vs Mixed Gujarati translation & cache isolation, independent speech/display language preserving `original_text`, 5/10/15-min multi-segment plans + caching + `+5 min` extension, access-code gate on `/api/learn/segment`, and EN/GU/MR static dictionary key parity.
- **Token Factory & Content Studio regressions** ([`tests/test_token_factory_and_studio.py`](../tests/test_token_factory_and_studio.py)): `5` passed (`0.030s`) — covers mocked `embeddinggemma-2` recommendations (finance → Compound Interest, psychology → Confirmation Bias, Gujarati query), graceful `keyword_fallback`, page-cited PDF chunk retrieval, `401` enforcement on `/api/learn/related` and `/api/pdf/search`, and `scripts/dub_onboarding.py` dry-run default.
- **Browser smoke checks (Desktop `1280×800` & Mobile `375×812`):** Zero console errors, zero CSP violations, zero failed requests, independent Marathi UI + English/Gujarati mixed settings verified, multi-select interest pills & custom `Origami` pill verified, `Let's begin` placement and My Wobbles tabs verified with zero horizontal overflow.

## Historical Live API Evaluations

Measured against real Sarvam APIs on 25 Dec 2026 (before follow-up prompts and live calls were revised):

| Script | What it checked | Result |
|---|---|---|
| `tests/run_eval.py` | 22 first explanations, each judged twice (EN/HI/GU) | 192 / 210 verdicts matched |
| `tests/run_followup_eval.py` | 26 answers to questions and cases, each judged twice | 52 / 60 verdicts matched |

## Real User Testing Finding (Gujarati Tester, Day 3)

1. **Rigid answer matching:** When asked how to use morning sunlight to feel alert, the tester answered he would leave curtains open at night so sunlight enters in the morning. Wobble repeatedly insisted he open curtains *after* waking.
   - *Fix implemented:* Updated `CHECK_APPLICATION` and `TOGETHER`/`BY_SENTENCE` prompts to evaluate underlying causal meaning, credit valid alternative routes on the first turn, reconsider when corrected, and cap retries at `2`.
   - *Status:* Verified via mocked regression tests (`test_day3_user_testing.py`); **live retest with the Gujarati tester is still pending**.
2. **Unnatural Gujarati phrasing:** Mixed English idioms (`wide awake`, `built-in timer`, `ready to go`, `sluggish`) leaked into Gujarati output.
   - *Fix implemented:* Split **Natural Gujarati** (`mode="modern-colloquial"`, idiom simplification, `pooja_gu_conversational` speaker) from **Gujarati + English (Mixed)** (`mode="code-mixed"`).
   - *Status:* Unit-tested offline; **live native-speaker audio validation is still pending**.
3. **Hands-free turns & multi-segment pacing:** Added explicit opt-in **Start conversation** (echo-guarded mic turns, spoken commands, turn/silence caps) and bounded 5/10/15-min multi-segment lessons with `Just listen` auto-advance.
   - *Status:* Browser UI and JS verified offline; full live mic turn-taking test across real mobile hardware is pending.

## Honest Limitations

- AI assessments can still misjudge an answer — every verdict cites the learner's words so they can verify or push back.
- Non-Hindi/Gujarati regional languages are API smoke-tested only, not native-speaker audited.
- `embeddinggemma-2` live API ranking and Content Studio paid dubbing jobs have **not** yet been executed against paid credits.
- No cloud SSO/database exists yet; progress and preferences live locally in `localStorage`.
