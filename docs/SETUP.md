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

- Open `http://localhost:8000` and click **Try the free preview** for the scripted, zero-API guided preview.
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
- `DAILY_CALLS=50`, `DAILY_LIVE_CALLS=15`, `SESSION_CALL_LIMIT=80`, `SESSION_LIVE_LIMIT=3`, `SESSION_TTL_SECONDS=14400`.
- `QUOTA_DB_PATH=/tmp/wobble_quotas.db` persists counters across restarts within the same container. Because Render Free uses ephemeral `/tmp` across redeploys/spin-downs, also configure a hard spending cap in your Sarvam dashboard.

## Accounts

People sign in with Google or an emailed link through Supabase. Supabase also holds sessions, saved work and daily usage. `AUTH_MODE=accounts` switches this on. Empty or `access_code` keeps the access codes.

1. **Project:** create a Supabase project in the Singapore region.
2. **Tables:** paste `db/accounts.sql` into SQL Editor and run it.
3. **Addresses:** under Authentication, URL Configuration, set the Site URL to Wobble's address. Add `https://learnwithwobble.onrender.com/auth/callback` and `http://localhost:8000/auth/callback` as redirect URLs.
4. **Google:** create a Web application OAuth client in Google Cloud. Its redirect address is `<SUPABASE_URL>/auth/v1/callback`. Put its client ID and secret in Supabase under Authentication, Providers, Google.
5. **Email:** keep the Email provider and email confirmation on. Add your own SMTP sender, because Supabase's built-in one only writes to members of the project's team. Turn off link tracking at the sender, since it breaks sign-in links.
6. **Server settings:** set the variables below, then restart.

| Variable | What it is |
|---|---|
| `AUTH_MODE` | `accounts`, or `access_code` to go back |
| `SUPABASE_URL` | The project's address |
| `SUPABASE_SECRET_KEY` | A secret API key of the project. Server only |
| `PUBLIC_URL` | Wobble's own address. Not needed on Render |
| `DAILY_CALLS` | Sarvam calls for everyone together, 50 |
| `USER_DAILY_CALLS` | Sarvam calls for one person, 25 |

The existing `SESSION_LIVE_LIMIT`, `SESSION_DOC_AI_LIMIT`, `SESSION_PRISM_LIMIT` and their `DAILY_` versions apply per person and per day. Days follow UTC, so they start at 5:30 am in India.

**Going back:** set `AUTH_MODE=access_code` and restart. Keep `REQUIRE_ACCESS_CODE`, `ACCESS_CODE_HASHES` and `SESSION_SECRET` until accounts are proven. Then delete the codes. On Render, live features stay locked even if every one of these settings is missing.

**If Supabase is unreachable** or a free project has been paused for lack of use, live features stop and the guided preview keeps working.
