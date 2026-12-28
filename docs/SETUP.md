# Setup, Accounts, Deployment & Admin Scripts

## Local Setup

Requirements: Python 3.13+, a [Sarvam AI](https://www.sarvam.ai) API key, and (for account sign-in) a Supabase project.

```powershell
# Windows (PowerShell)
git clone https://github.com/shlokamdar/teach-a-creature.git
cd teach-a-creature
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
copy .env.example .env
```

On Mac/Linux, replace `python` / `.venv\Scripts\pip` / `copy` with `python3` / `.venv/bin/pip` / `cp`.

Add your server-side keys to `.env` (never commit `.env` or paste secrets into chat), then start:

```powershell
.venv\Scripts\python -m uvicorn app.main:app --reload --env-file .env
```

Open `http://localhost:8000` and allow microphone access.

## Try Without Credentials

- Click **Try the free preview** on the landing page for the scripted, zero-paid-call guided preview (missing local sample MP3s in `samples/` fall back cleanly to captions).
- Or open `demo/Wobble-demo.html` directly in a browser (nothing recorded or sent).

## Accounts & Durable Storage (`AUTH_MODE=accounts`)

Wobble uses **Supabase Auth** (Google OAuth + verified email magic links via PKCE) and **Supabase Postgres** for hashed sessions, saved learning progress, JD study-guide notebooks, and atomic UTC daily quotas.

1. **Database schema:** Push `supabase/migrations/20261228153407_wobble_accounts.sql` (or run `db/accounts.sql` in Supabase SQL Editor). All 3 tables (`wobble_sessions`, `wobble_data`, `wobble_usage`) enable RLS and all 7 RPCs grant `EXECUTE` strictly to `service_role`.
2. **Auth URL configuration:** Set **Site URL** to `https://learnwithwobble.onrender.com` and add Redirect URLs:
   - `https://learnwithwobble.onrender.com/auth/callback`
   - `http://localhost:8000/auth/callback` (and/or `http://127.0.0.1:8771/auth/callback` for local testing)
3. **Google OAuth:** Create a Web OAuth client in Google Cloud Console with authorized redirect URI `<SUPABASE_URL>/auth/v1/callback`, then paste the client ID & secret under **Authentication → Providers → Google** in Supabase.
4. **Email magic links:** Keep **Email** and email confirmation enabled. Configure custom SMTP before public launch (Supabase's default sender only delivers to project team members), and disable sender link tracking so magic links are not invalidated.
5. **Server environment variables:**

| Variable | Purpose |
|---|---|
| `AUTH_MODE` | `accounts` (recommended) or `access_code` (rollback) |
| `SUPABASE_URL` | Project URL (`https://<ref>.supabase.co`) |
| `SUPABASE_SECRET_KEY` | Server-only secret / `service_role` key (never exposed to browser) |
| `PUBLIC_URL` | App origin (optional on Render where `RENDER_EXTERNAL_URL` is set) |
| `DAILY_CALLS` / `USER_DAILY_CALLS` | Global (`50`) and per-user (`25`) daily UTC Sarvam call limits |

Existing `SESSION_LIVE_LIMIT`, `SESSION_DOC_AI_LIMIT`, `SESSION_PRISM_LIMIT`, and their `DAILY_*` counterparts enforce per-user/day limits (UTC day resets at 05:30 IST). If Supabase is unreachable or paused, live features fail closed while the free preview stays available.

## Rollback Option (`AUTH_MODE=access_code`)

To roll back to shared access codes without changing frontend code:
1. Set `AUTH_MODE=access_code` and `REQUIRE_ACCESS_CODE=1`.
2. Provide `ACCESS_CODE_HASHES` (comma-separated SHA-256 hex digests) and `SESSION_SECRET` (random 32-byte hex).
3. Restart the server. Removing a hash from `ACCESS_CODE_HASHES` immediately revokes cookies issued with it.

## Optional: Live Voice Calls (Voice Agents)

Without this, **Call Wobble** runs in turn-based voice mode.
1. Create a Sarvam **Voice Agent** using `voice-agent/wobble.txt` with input variables `topic` and `ideas_here`.
2. Configure interruption **On**, patience one step above Balanced, quiet nudge **30s**, max call **5 minutes**, then commit the agent.
3. Add the four `VOICE_*` env vars to `.env` / Render (`VOICE_API_KEY` comes from Voice Agents settings) and check with:
   ```powershell
   .venv\Scripts\python -m app.live
   ```

## Optional: Content Studio Dubbing (Admin-Only)

`scripts/dub_onboarding.py` is offline/admin-only and defaults to `--dry-run` (zero paid calls):

```powershell
python scripts/dub_onboarding.py --source path/to/wobble-intro.mp4
python scripts/dub_onboarding.py --source path/to/wobble-intro.mp4 --execute --approve-credits
```

## Deploy on Render

`render.yaml` configures `learnwithwobble` (Free plan, Singapore, health check `/healthz`, `--forwarded-allow-ips` restricted to private proxy CIDRs). Set `sync: false` secrets in Render's **Environment** dashboard. Also set a hard spending cap in your Sarvam dashboard as an independent billing backstop.
