"""Protects Sarvam credits via rate limits, global daily budgets, and per-session quotas.

When QUOTA_DB_PATH is set, daily and per-session counters are persisted to SQLite so they
survive server restarts within the same host/volume. Otherwise counters live in memory.
"""
import os
import sqlite3
import threading
import time
from collections import defaultdict, deque

from app import accounts

WINDOW = 600  # seconds
PER_VISITOR = 150  # a full lesson needs about 25 requests, and a classroom can share one address
DEFAULT_SESSION_CALLS = 80
DEFAULT_SESSION_LIVE = 3
DEFAULT_SESSION_DOC_AI = 6
DEFAULT_SESSION_PRISM = 40

_visits = defaultdict(deque)
_recent = defaultdict(deque)
_calls = {"day": 0, "count": 0}
_live = {"day": 0, "count": 0}
_doc_ai = {"day": 0, "count": 0}
_prism = {"day": 0, "count": 0}
_session_calls = {}
_session_live = {}
_session_doc_ai = {}
_session_prism = {}
_initialized_dbs = set()
_lock = threading.Lock()


def _db_conn():
    path = (os.getenv("QUOTA_DB_PATH") or "").strip()
    if not path:
        return None
    try:
        conn = sqlite3.connect(path, timeout=5, isolation_level=None)
        if path not in _initialized_dbs:
            with _lock:
                if path not in _initialized_dbs:
                    conn.execute("PRAGMA journal_mode=WAL")
                    conn.execute(
                        "CREATE TABLE IF NOT EXISTS quotas ("
                        "scope TEXT NOT NULL, key TEXT NOT NULL, day INTEGER NOT NULL, count INTEGER NOT NULL, "
                        "PRIMARY KEY (scope, key))"
                    )
                    _initialized_dbs.add(path)
        return conn
    except sqlite3.Error:
        return None


def _db_increment(scope: str, key: str, day: int, limit: int) -> tuple[bool | None, int]:
    conn = _db_conn()
    if conn is None:
        return None, 0
    try:
        with _lock:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT day, count FROM quotas WHERE scope=? AND key=?", (scope, key)).fetchone()
            count = (row[1] if row and row[0] == day else 0) + 1
            if limit and count > limit:
                conn.execute("ROLLBACK")
                return False, count - 1
            conn.execute(
                "INSERT INTO quotas(scope, key, day, count) VALUES (?, ?, ?, ?) "
                "ON CONFLICT(scope, key) DO UPDATE SET day=excluded.day, count=excluded.count",
                (scope, key, day, count),
            )
            conn.execute("COMMIT")
            return True, count
    except sqlite3.Error:
        return None, 0
    finally:
        conn.close()


def _db_get(scope: str, key: str, day: int) -> int | None:
    conn = _db_conn()
    if conn is None:
        return None
    try:
        row = conn.execute("SELECT day, count FROM quotas WHERE scope=? AND key=?", (scope, key)).fetchone()
        return row[1] if row and row[0] == day else 0
    except sqlite3.Error:
        return None
    finally:
        conn.close()


def _mem_daily_inc(bucket: dict, day: int, limit: int) -> bool:
    with _lock:
        if bucket["day"] != day:
            bucket.update(day=day, count=0)
        bucket["count"] += 1
        return bucket["count"] <= limit


def _mem_session_inc(store: dict, sid: str, day: int, limit: int) -> bool:
    with _lock:
        prev_day, prev_count = store.get(sid, (day, 0))
        count = (prev_count if prev_day == day else 0) + 1
        if count > limit:
            store[sid] = (day, prev_count if prev_day == day else 0)
            return False
        store[sid] = (day, count)
        if len(store) > 2000:
            store.pop(next(iter(store)))
        return True


def visitor_allowed(address: str, now: float = None) -> bool:
    now = time.time() if now is None else now
    with _lock:
        visits = _visits[address]
        while visits and visits[0] < now - WINDOW:
            visits.popleft()
        if len(visits) >= PER_VISITOR:
            return False
        visits.append(now)
        if len(_visits) > 2000:
            for old in [a for a, v in _visits.items() if not v or v[-1] < now - WINDOW]:
                del _visits[old]
        return True


def spend(sid: str, kind: str = "call") -> str:
    """Take one unit of today's allowance: "ok", "user", "day", or "down" when it cannot be counted."""
    if accounts.enabled():
        try:
            return accounts.spend(sid, kind)
        except accounts.StoreDown:
            return "down"
    mine, everyone = {
        "call": (session_call_allowed, call_allowed),
        "live": (session_live_allowed, live_call_allowed),
        "doc_ai": (session_doc_ai_allowed, doc_ai_allowed),
        "prism": (session_prism_allowed, prism_allowed),
    }[kind]
    if sid and not mine(sid):
        return "user"
    return "ok" if everyone() else "day"


def recently(bucket: str, key: str, most: int, now: float = None) -> bool:
    """True while this key has used the bucket fewer than `most` times in the last ten minutes."""
    now = time.time() if now is None else now
    with _lock:
        seen = _recent[(bucket, key)]
        while seen and seen[0] < now - WINDOW:
            seen.popleft()
        if len(seen) >= most:
            return False
        seen.append(now)
        if len(_recent) > 5000:
            for old in [k for k, v in _recent.items() if not v or v[-1] < now - WINDOW]:
                del _recent[old]
        return True


def call_allowed(now: float = None) -> bool:
    """Global daily cap on Sarvam API calls."""
    most = int(os.getenv("DAILY_CALLS") or 0)
    if not most:
        return True
    day = int((time.time() if now is None else now) // 86400)
    ok, _ = _db_increment("daily", "calls", day, most)
    if ok is not None:
        return ok
    return _mem_daily_inc(_calls, day, most)


def live_call_allowed(now: float = None) -> bool:
    """Global daily cap on Voice Agent live calls."""
    most = int(os.getenv("DAILY_LIVE_CALLS") or 0)
    if not most:
        return True
    day = int((time.time() if now is None else now) // 86400)
    ok, _ = _db_increment("daily", "live", day, most)
    if ok is not None:
        return ok
    return _mem_daily_inc(_live, day, most)


def session_call_limit() -> int:
    raw = os.getenv("SESSION_CALL_LIMIT")
    if raw is None or not raw.strip():
        return DEFAULT_SESSION_CALLS
    return max(0, int(raw))


def session_live_limit() -> int:
    raw = os.getenv("SESSION_LIVE_LIMIT")
    if raw is None or not raw.strip():
        return DEFAULT_SESSION_LIVE
    return max(0, int(raw))


def session_doc_ai_limit() -> int:
    raw = os.getenv("SESSION_DOC_AI_LIMIT")
    if raw is None or not raw.strip():
        return DEFAULT_SESSION_DOC_AI
    return max(0, int(raw))


def doc_ai_allowed(now: float = None) -> bool:
    """Global daily cap on Sarvam Document AI Parse jobs."""
    most = int(os.getenv("DAILY_DOC_AI_JOBS") or 0)
    if not most:
        return True
    day = int((time.time() if now is None else now) // 86400)
    ok, _ = _db_increment("daily", "doc_ai", day, most)
    if ok is not None:
        return ok
    return _mem_daily_inc(_doc_ai, day, most)


def session_doc_ai_allowed(sid: str, now: float = None) -> bool:
    most = session_doc_ai_limit()
    if not most or not sid:
        return True
    day = int((time.time() if now is None else now) // 86400)
    ok, _ = _db_increment("session_doc_ai", sid, day, most)
    if ok is not None:
        return ok
    return _mem_session_inc(_session_doc_ai, sid, day, most)


def session_prism_limit() -> int:
    raw = os.getenv("SESSION_PRISM_LIMIT")
    if raw is None or not raw.strip():
        return DEFAULT_SESSION_PRISM
    return max(0, int(raw))


def prism_allowed(now: float = None) -> bool:
    """Global daily cap on Sarvam Prism verification calls."""
    most = int(os.getenv("DAILY_PRISM_CALLS") or 0)
    if not most:
        return True
    day = int((time.time() if now is None else now) // 86400)
    ok, _ = _db_increment("daily", "prism", day, most)
    if ok is not None:
        return ok
    return _mem_daily_inc(_prism, day, most)


def session_prism_allowed(sid: str, now: float = None) -> bool:
    most = session_prism_limit()
    if not most or not sid:
        return True
    day = int((time.time() if now is None else now) // 86400)
    ok, _ = _db_increment("session_prism", sid, day, most)
    if ok is not None:
        return ok
    return _mem_session_inc(_session_prism, sid, day, most)


def session_call_allowed(sid: str, now: float = None) -> bool:
    most = session_call_limit()
    if not most or not sid:
        return True
    day = int((time.time() if now is None else now) // 86400)
    ok, _ = _db_increment("session_calls", sid, day, most)
    if ok is not None:
        return ok
    return _mem_session_inc(_session_calls, sid, day, most)


def session_live_allowed(sid: str, now: float = None) -> bool:
    most = session_live_limit()
    if not most or not sid:
        return True
    day = int((time.time() if now is None else now) // 86400)
    ok, _ = _db_increment("session_live", sid, day, most)
    if ok is not None:
        return ok
    return _mem_session_inc(_session_live, sid, day, most)


def session_usage(sid: str, now: float = None) -> dict:
    limit = session_call_limit()
    if not sid:
        return {"calls": 0, "limit": limit, "remaining": limit}
    day = int((time.time() if now is None else now) // 86400)
    used = _db_get("session_calls", sid, day)
    if used is None:
        with _lock:
            prev_day, prev_count = _session_calls.get(sid, (day, 0))
            used = prev_count if prev_day == day else 0
    return {"calls": used, "limit": limit, "remaining": max(0, limit - used)}
