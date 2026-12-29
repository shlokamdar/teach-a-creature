"""Accounts through Supabase: Google or an emailed link, server-side sessions, saved work and daily usage.

The browser never sees a Supabase key or token. It holds one random HttpOnly cookie, and only a hash
of that cookie is stored. If Supabase cannot be reached, live features stop: StoreDown is never "allowed".
"""
import base64
import hashlib
import os
import secrets
import threading
import time
from urllib.parse import urlencode

import httpx

COOKIE = "wobble_account"
VERIFIER_COOKIE = "wobble_signin"  # proves that the browser finishing a sign-in is the one that started it
SESSION_SECONDS = 7 * 86400
VERIFIER_SECONDS = 3600
CACHE_SECONDS = 60
DEFAULT_DAILY_CALLS = 50
DEFAULT_USER_CALLS = 25
MAX_VALUE_BYTES = 400_000

# Everything an account can save, by the name the browser uses. No recordings, on purpose.
KINDS = {
    "wobble_my_wobbles_v1",
    "wobble_learn_saved_v1",
    "wobble_learn_seen_v1",
    "wobble_learn_profile_v1",
    "wobble_jd_guides_v1",
    "wobble_ui_lang_v1",
    "wobble_display_lang_v1",
    "wobble_practice_coaching_v1",
}

_cache = {}
_lock = threading.Lock()
_http = httpx.Client(timeout=6, follow_redirects=False)


class StoreDown(Exception):
    """Supabase did not answer properly, so nothing about the user or the limits is known."""


class SignInFailed(Exception):
    """The link or code was not accepted."""


def enabled() -> bool:
    """AUTH_MODE=access_code (or empty) keeps the old flow. Anything else means accounts, so a typo stays locked."""
    return (os.getenv("AUTH_MODE") or "access_code").strip().lower() != "access_code"


def _config() -> tuple[str, str]:
    url = (os.getenv("SUPABASE_URL") or "").strip().rstrip("/")
    key = (os.getenv("SUPABASE_SECRET_KEY") or "").strip()
    if not url or not key:
        raise StoreDown("Supabase is not configured")
    return url, key


def ready() -> bool:
    try:
        return bool(_config())
    except StoreDown:
        return False


def public_url() -> str:
    """Never taken from the request, so a forged Host header cannot redirect a sign-in."""
    return (os.getenv("PUBLIC_URL") or os.getenv("RENDER_EXTERNAL_URL") or "http://localhost:8000").strip().rstrip("/")


def _post(path: str, body: dict, params: dict = None) -> httpx.Response:
    url, key = _config()
    headers = {"apikey": key}
    if key.startswith("eyJ") and path.startswith("/rest/"):  # the older service_role key is a JWT and goes here too
        headers["Authorization"] = f"Bearer {key}"
    try:
        return _http.post(url + path, json=body, params=params, headers=headers)
    except httpx.HTTPError as err:
        print(f"Supabase connection error: {type(err).__name__}")
        raise StoreDown("no connection") from None


def _rpc(name: str, **args):
    res = _post(f"/rest/v1/rpc/{name}", args)
    if res.status_code not in (200, 204):
        print(f"Supabase error: {name} HTTP {res.status_code}")
        raise StoreDown(name)
    if not res.content:
        return None
    try:
        return res.json()
    except ValueError:
        raise StoreDown(name) from None


# ---- Signing in ----

def new_verifier() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return verifier, base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def google_url(challenge: str) -> str:
    url, _ = _config()
    return f"{url}/auth/v1/authorize?" + urlencode({
        "provider": "google",
        "redirect_to": f"{public_url()}/auth/callback",
        "code_challenge": challenge,
        "code_challenge_method": "s256",
    })


def email_link(email: str, challenge: str) -> None:
    res = _post(
        "/auth/v1/otp",
        {"email": email, "create_user": True, "code_challenge": challenge, "code_challenge_method": "s256"},
        {"redirect_to": f"{public_url()}/auth/callback"},
    )
    if res.status_code == 429:
        raise SignInFailed("Too many emails were sent just now. Wait a few minutes, or use Google.")
    if res.status_code in (400, 422):
        print(f"Supabase refused a sign-in email: HTTP {res.status_code}")
        raise SignInFailed("We couldn't send a link to that address. Check it, or use Google.")
    if res.status_code != 200:
        print(f"Supabase sign-in email error: HTTP {res.status_code}")
        raise StoreDown("otp")


def judge_test_email() -> str:
    return (os.getenv("JUDGE_TEST_EMAIL") or "").strip().lower()


def judge_login_enabled() -> bool:
    flag = (os.getenv("JUDGE_LOGIN_ENABLED") or "").strip().lower()
    return enabled() and flag in ("1", "true", "yes") and bool(judge_test_email())


def judge_password_sign_in(email: str, password: str) -> str:
    """Authenticate only the pre-created, confirmed judge test account via Supabase password grant."""
    if not judge_login_enabled():
        raise SignInFailed("disabled")
    allowed = judge_test_email()
    submitted = (email or "").strip().lower()
    if not submitted or not password or not secrets.compare_digest(submitted, allowed):
        raise SignInFailed("invalid")
    res = _post("/auth/v1/token", {"email": submitted, "password": password}, {"grant_type": "password"})
    if res.status_code >= 500:
        raise StoreDown("token")
    if res.status_code != 200:
        raise SignInFailed("invalid")
    try:
        user = res.json()["user"]
        user_id, user_email, confirmed = user["id"], (user["email"] or "").strip().lower(), user.get("email_confirmed_at")
    except (ValueError, KeyError, TypeError):
        raise StoreDown("token") from None
    if not user_id or not user_email or not confirmed or not secrets.compare_digest(user_email, allowed):
        raise SignInFailed("invalid")
    token = secrets.token_urlsafe(32)
    _rpc("wobble_open_session", p_hash=_hash(token), p_user=user_id, p_email=user_email, p_seconds=SESSION_SECONDS)
    return token


def finish_sign_in(code: str, verifier: str) -> str:
    """Swap the one-time code for the verified person, then open our own session. Returns the cookie value."""
    res = _post("/auth/v1/token", {"auth_code": code, "code_verifier": verifier}, {"grant_type": "pkce"})
    if res.status_code >= 500:
        raise StoreDown("token")
    if res.status_code != 200:
        raise SignInFailed("expired")
    try:
        user = res.json()["user"]
        user_id, email, confirmed = user["id"], user["email"], user.get("email_confirmed_at")
    except (ValueError, KeyError, TypeError):
        raise StoreDown("token") from None
    if not user_id or not email or not confirmed:
        raise SignInFailed("unverified")
    token = secrets.token_urlsafe(32)
    _rpc("wobble_open_session", p_hash=_hash(token), p_user=user_id, p_email=email, p_seconds=SESSION_SECONDS)
    return token


# ---- Sessions ----

def _hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def find_session(token: str) -> dict | None:
    """The signed-in person, or None. Remembered for a minute so that not every request asks Supabase."""
    if not token or len(token) > 200:
        return None
    key, now = _hash(token), time.time()
    with _lock:
        hit = _cache.get(key)
    if hit and hit[1] > now:
        found = hit[0]
    else:
        rows = _rpc("wobble_find_session", p_hash=key)
        found = {"sid": rows[0]["user_id"], "email": rows[0]["email"], "exp": rows[0]["expires"]} if rows else None
        if found:
            with _lock:
                if len(_cache) > 2000:
                    _cache.clear()
                _cache[key] = (found, now + CACHE_SECONDS)
    return found if found and found["exp"] > now else None


def close_session(token: str) -> None:
    if not token:
        return
    _rpc("wobble_close_session", p_hash=_hash(token))
    with _lock:
        _cache.pop(_hash(token), None)


# ---- Usage ----

def _limit(name: str, default: int) -> int:
    """A missing, broken or zero limit means the safe default here, never "unlimited"."""
    try:
        value = int(os.getenv(name) or 0)
    except ValueError:
        value = 0
    return value if value > 0 else default


def limits_for(kind: str) -> tuple[int, int]:
    """(per user, whole app) for one UTC day."""
    return {
        "call": (_limit("USER_DAILY_CALLS", DEFAULT_USER_CALLS), _limit("DAILY_CALLS", DEFAULT_DAILY_CALLS)),
        "live": (_limit("SESSION_LIVE_LIMIT", 3), _limit("DAILY_LIVE_CALLS", 15)),
        "doc_ai": (_limit("SESSION_DOC_AI_LIMIT", 6), _limit("DAILY_DOC_AI_JOBS", 50)),
        "prism": (_limit("SESSION_PRISM_LIMIT", 40), _limit("DAILY_PRISM_CALLS", 500)),
    }[kind]


def spend(user_id: str, kind: str) -> str:
    """'ok', 'user' or 'day'. Raises StoreDown when the count cannot be made."""
    if not user_id:
        raise StoreDown("no user")
    user_limit, day_limit = limits_for(kind)
    answer = _rpc("wobble_spend", p_user=user_id, p_kind=kind, p_user_limit=user_limit, p_day_limit=day_limit)
    if answer not in ("ok", "user", "day"):
        raise StoreDown("spend")
    return answer


def usage(user_id: str) -> dict:
    limit = limits_for("call")[0]
    used = int(_rpc("wobble_used", p_user=user_id) or 0)
    return {"calls": used, "limit": limit, "remaining": max(0, limit - used)}


# ---- Saved work ----

def load(user_id: str) -> dict:
    rows = _rpc("wobble_load", p_user=user_id) or []
    return {r["kind"]: {"value": r["value"], "version": r["version"]} for r in rows if r["kind"] in KINDS}


def save(user_id: str, kind: str, value: str, base: int) -> int:
    return int(_rpc("wobble_save", p_user=user_id, p_kind=kind, p_value=value, p_base=base) or 0)
