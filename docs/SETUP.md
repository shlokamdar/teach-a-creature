# Setup, Deployment & Admin Scripts

## Local Setup

Requirements: Python 3.13+ and a [Sarvam AI](https://www.sarvam.ai) API key.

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

Add `SARVAM_API_KEY` to `.env`, then start the server:

```powershell
.venv\Scripts\python -m uvicorn app.main:app --reload
```

(On Mac/Linux use `.venv/bin/python`.) Open `http://localhost:8000` and allow microphone access. Chrome works best.

## Try Without an API Key

- Open `http://localhost:8000` and click **See how Wobble works** for the zero-API public guided walkthrough.
  - Its practice story is a prepared cybersecurity question (authentication vs authorization). To add sound, put `preview-auth-answer.mp3`, `preview-auth-feedback.mp3`, `preview-auth-follow-up.mp3` and `preview-auth-steady.mp3` in `samples/`, reading the lines in `PREVIEW` in `static/demo-mode.js`. Missing clips fall back to captions. Audio is git-ignored, so commit clips you want online with `git add -f`.
- Or open `demo/Wobble-demo.html` directly in a browser (sample answers only; nothing is recorded or sent).

## Access-Code Protection & Credit Guardrails

To unlock live Sarvam features on a public deployment without user accounts:

1. Generate a SHA-256 hash of each access code (never commit plain codes or hashes):
   ```powershell
   .venv\Scripts\python -c "import hashlib; print(hashlib.sha256(b'your-secret-code').hexdigest())"
   ```
2. Generate a session signing secret:
   ```powershell
   .venv\Scripts\python -c "import secrets; print(secrets.token_hex(32))"
   ```
3. Set `REQUIRE_ACCESS_CODE=1`, `ACCESS_CODE_HASHES=<comma-separated-hashes>`, and `SESSION_SECRET=<secret>` in `.env` or Render's **Environment** dashboard.
4. Rotate or revoke codes anytime by editing `ACCESS_CODE_HASHES`—sessions store the matched code's hash prefix, so removing a hash immediately invalidates cookies issued with it.

## Optional: Switch On Live Voice Calls

Without this, **Call Wobble** works cleanly in turns (you speak, pause, Wobble replies).

1. In Sarvam **Voice Agents**, create an agent and paste `voice-agent/wobble.txt`.
2. Add input variables `topic` and `ideas_here` where the prompt says `TOPIC_HERE` and `IDEAS_HERE`.
3. Configure settings for thinking time:
   - Let callers interrupt: **On**
   - Eagerness to respond: **One step more patient than Balanced**
   - Nudge quiet callers: **After 30 seconds**
   - Hang up after unanswered nudges: **Off**
   - Max call length: **5 minutes**
4. Click **Commit agent** and fill in the four `VOICE_*` lines in `.env` (`VOICE_API_KEY` comes from Voice Agents settings, not `SARVAM_API_KEY`).
5. Verify without starting a call:
   ```powershell
   .venv\Scripts\python -m app.live
   ```
   Expected output: `OK. Live calls can connect.`

## Optional: Content Studio Onboarding Dubbing (Admin-Only)

`scripts/dub_onboarding.py` prepares Hindi and Gujarati onboarding clips offline — it is **never** exposed as a public endpoint and defaults to `--dry-run` (zero paid calls):

```powershell
# Preview plan and script (no API calls)
python scripts/dub_onboarding.py --source path/to/wobble-intro.mp4

# Submit only after checking pricing and approving credit spend
python scripts/dub_onboarding.py --source path/to/wobble-intro.mp4 --execute --approve-credits
```

Uses preset voices unless `--allow-cloning` is explicitly authorized. Update `static/media/onboarding/manifest.json` after placing compressed clips in `static/media/onboarding/`.

## Deploy on Render

`render.yaml` defines a free web service named `learnwithwobble` in Singapore with health check `/healthz`. Set `sync: false` secrets (`SARVAM_API_KEY`, `ACCESS_CODE_HASHES`, `SESSION_SECRET`, and optional `VOICE_*`) in Render's dashboard.

Default guardrails in `render.yaml`:
- `DAILY_CALLS=1000`, `DAILY_LIVE_CALLS=15`, `SESSION_CALL_LIMIT=80`, `SESSION_LIVE_LIMIT=3`, `SESSION_TTL_SECONDS=14400`.
- `QUOTA_DB_PATH=/tmp/wobble_quotas.db` persists counters across restarts within the same container. Because Render Free uses ephemeral `/tmp` across redeploys/spin-downs, also configure a hard spending cap in your Sarvam dashboard.
