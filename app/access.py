"""Access-code verification and signed expiring session cookies.

Codes or SHA-256 hashes live only in server environment variables (never in static files,
logs, or API responses). Rotating or revoking a code immediately invalidates sessions issued
for that code because each cookie carries the code's hash prefix.
"""
import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import threading
import time
from collections import defaultdict, deque
from pathlib import Path

COOKIE_NAME = "wobble_session"
DEFAULT_TTL = 14400  # 4 hours
ATTEMPT_WINDOW = 600  # 10 minutes
MAX_ATTEMPTS = 5

_FALLBACK_SECRET = secrets.token_bytes(32)
_failures = defaultdict(deque)
_lock = threading.Lock()
_init_dbs = set()


def _db_conn():
    path = (os.getenv("QUOTA_DB_PATH") or "").strip()
    if not path:
        return None
    db_file = Path(path)
    if str(db_file.parent) not in ("", "."):
        db_file.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_file), timeout=5)
    if path not in _init_dbs:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("CREATE TABLE IF NOT EXISTS unlock_failures (ip_hash TEXT PRIMARY KEY, timestamps TEXT NOT NULL)")
        conn.commit()
        _init_dbs.add(path)
    return conn


def _ip_key(address: str) -> str:
    return hashlib.sha256((address or "unknown").encode("utf-8")).hexdigest()[:24]


def hash_code(code: str) -> str:
    return hashlib.sha256(code.strip().encode("utf-8")).hexdigest()


def _secret() -> bytes:
    raw = (os.getenv("SESSION_SECRET") or "").strip()
    return raw.encode("utf-8") if raw else _FALLBACK_SECRET


def ttl_seconds() -> int:
    try:
        val = int(os.getenv("SESSION_TTL_SECONDS") or DEFAULT_TTL)
    except ValueError:
        val = DEFAULT_TTL
    return max(60, min(val, 7 * 86400))


def configured_hashes() -> list[str]:
    """All accepted SHA-256 hex digests from ACCESS_CODE_HASHES and ACCESS_CODES."""
    out = []
    for item in (os.getenv("ACCESS_CODE_HASHES") or "").split(","):
        cleaned = item.strip().lower().removeprefix("sha256:")
        if len(cleaned) == 64 and all(c in "0123456789abcdef" for c in cleaned):
            out.append(cleaned)
    for plain in (os.getenv("ACCESS_CODES") or "").split(","):
        if plain.strip():
            out.append(hash_code(plain))
    return list(dict.fromkeys(out))


def is_required() -> bool:
    """True when access codes are configured or REQUIRE_ACCESS_CODE is enabled."""
    req = (os.getenv("REQUIRE_ACCESS_CODE") or "").strip().lower() in ("1", "true", "yes", "on")
    on_render = bool(os.getenv("RENDER"))  # a public server never runs open, even with the settings removed
    return req or on_render or bool(configured_hashes())


def attempt_allowed(address: str, now: float = None) -> bool:
    now = time.time() if now is None else now
    cutoff = now - ATTEMPT_WINDOW
    with _lock:
        conn = _db_conn()
        if conn is not None:
            try:
                key = _ip_key(address)
                row = conn.execute("SELECT timestamps FROM unlock_failures WHERE ip_hash=?", (key,)).fetchone()
                times = [float(t) for t in json.loads(row[0])] if row else []
                fresh = [t for t in times if t >= cutoff]
                if len(fresh) != len(times):
                    conn.execute(
                        "INSERT INTO unlock_failures (ip_hash, timestamps) VALUES (?, ?) "
                        "ON CONFLICT(ip_hash) DO UPDATE SET timestamps=excluded.timestamps",
                        (key, json.dumps(fresh)),
                    )
                    conn.commit()
                return len(fresh) < MAX_ATTEMPTS
            finally:
                conn.close()
        q = _failures[address]
        while q and q[0] < cutoff:
            q.popleft()
        return len(q) < MAX_ATTEMPTS


def record_failure(address: str, now: float = None) -> None:
    now = time.time() if now is None else now
    cutoff = now - ATTEMPT_WINDOW
    with _lock:
        conn = _db_conn()
        if conn is not None:
            try:
                key = _ip_key(address)
                row = conn.execute("SELECT timestamps FROM unlock_failures WHERE ip_hash=?", (key,)).fetchone()
                times = [float(t) for t in json.loads(row[0])] if row else []
                fresh = [t for t in times if t >= cutoff]
                fresh.append(now)
                conn.execute(
                    "INSERT INTO unlock_failures (ip_hash, timestamps) VALUES (?, ?) "
                    "ON CONFLICT(ip_hash) DO UPDATE SET timestamps=excluded.timestamps",
                    (key, json.dumps(fresh)),
                )
                conn.commit()
                return
            finally:
                conn.close()
        q = _failures[address]
        while q and q[0] < cutoff:
            q.popleft()
        q.append(now)
        if len(_failures) > 2000:
            for old in [a for a, v in _failures.items() if not v or v[-1] < cutoff]:
                del _failures[old]


def clear_failures(address: str) -> None:
    with _lock:
        conn = _db_conn()
        if conn is not None:
            try:
                conn.execute("DELETE FROM unlock_failures WHERE ip_hash=?", (_ip_key(address),))
                conn.commit()
            finally:
                conn.close()
        _failures.pop(address, None)


def verify_code(code: str) -> str | None:
    """Constant-time check against configured hashes. Returns fingerprint prefix on match."""
    candidate = (code or "").strip()
    if not candidate:
        return None
    digest = hash_code(candidate)
    matched = None
    for target in configured_hashes():
        if hmac.compare_digest(digest, target):
            matched = target[:12]
    return matched


def _b64e(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64d(text: str) -> bytes:
    pad = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + pad)


def issue_token(fingerprint: str, now: int = None) -> tuple[str, dict]:
    now = int(time.time() if now is None else now)
    ttl = ttl_seconds()
    payload = {
        "sid": secrets.token_urlsafe(12),
        "iat": now,
        "exp": now + ttl,
        "fp": fingerprint,
    }
    body = _b64e(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    sig = _b64e(hmac.new(_secret(), body.encode("ascii"), hashlib.sha256).digest())
    return f"{body}.{sig}", payload


def verify_token(token: str, now: int = None) -> dict | None:
    if not token or "." not in token:
        return None
    try:
        body, sig = token.split(".", 1)
        expected = _b64e(hmac.new(_secret(), body.encode("ascii"), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, expected):
            return None
        payload = json.loads(_b64d(body))
        now = int(time.time() if now is None else now)
        if not isinstance(payload, dict) or int(payload.get("exp", 0)) <= now:
            return None
        if not payload.get("sid"):
            return None
        if is_required():
            fp = str(payload.get("fp") or "")
            if not any(hmac.compare_digest(fp, h[:12]) for h in configured_hashes()):
                return None
        return payload
    except Exception:
        return None


def session_from_request(request) -> dict | None:
    token = request.cookies.get(COOKIE_NAME, "")
    return verify_token(token)


def is_https(request) -> bool:
    proto = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip().lower()
    return request.url.scheme == "https" or proto == "https"
