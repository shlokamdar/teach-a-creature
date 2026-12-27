"""Protects Sarvam credits via rate limits, global daily budgets, and per-session quotas.

When QUOTA_DB_PATH is set, daily and per-session counters are persisted to SQLite so they
survive server restarts within the same host/volume. Otherwise counters live in memory.
"""
import os
import sqlite3
import threading
import time
from collections import defaultdict, deque

WINDOW = 600  # seconds
PER_VISITOR = 150  # a full lesson needs about 25 requests, and a classroom can share one address
DEFAULT_SESSION_CALLS = 80
DEFAULT_SESSION_LIVE = 3
DEFAULT_SESSION_DOC_AI = 6
DEFAULT_SESSION_PRISM = 40

_visits = defaultdict(deque)
_calls = {"day": 0, "count": 0}
_live = {"day": 0, "count": 0}
_doc_ai = {"day": 0, "count": 0}
_prism = {"day": 0, "count": 0}
_session_calls = defaultdict(int)
_session_live = defaultdict(int)
_session_doc_ai = defaultdict(int)
_session_prism = defaultdict(int)
_lock = threading.Lock()


def _db_conn():
    path = (os.getenv("QUOTA_DB_PATH") or "").strip()
    if not path:
        return None
    try:
        conn = sqlite3.connect(path, timeout=5, isolation_level=None)
        conn.execute(
            "CREATE TABLE IF NOT EXISTS quotas ("
            "scope TEXT NOT NULL, key TEXT NOT NULL, day INTEGER NOT NULL, count INTEGER NOT NULL, "
            "PRIMARY KEY (scope, key))"
        )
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


def visitor_allowed(address: str, now: float = None) -> bool:
    now = time.time() if now is None else now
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


def call_allowed(now: float = None) -> bool:
    """Global daily cap on Sarvam API calls."""
    most = int(os.getenv("DAILY_CALLS") or 0)
    if not most:
        return True
    day = int((time.time() if now is None else now) // 86400)
    ok, _ = _db_increment("daily", "calls", day, most)
    if ok is not None:
        return ok
    if _calls["day"] != day:
        _calls.update(day=day, count=0)
    _calls["count"] += 1
    return _calls["count"] <= most


def live_call_allowed(now: float = None) -> bool:
    """Global daily cap on Voice Agent live calls."""
    most = int(os.getenv("DAILY_LIVE_CALLS") or 0)
    if not most:
        return True
    day = int((time.time() if now is None else now) // 86400)
    ok, _ = _db_increment("daily", "live", day, most)
    if ok is not None:
        return ok
    if _live["day"] != day:
        _live.update(day=day, count=0)
    _live["count"] += 1
    return _live["count"] <= most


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
    if _doc_ai["day"] != day:
        _doc_ai.update(day=day, count=0)
    _doc_ai["count"] += 1
    return _doc_ai["count"] <= most


def session_doc_ai_allowed(sid: str, now: float = None) -> bool:
    most = session_doc_ai_limit()
    if not most or not sid:
        return True
    day = int((time.time() if now is None else now) // 86400)
    ok, _ = _db_increment("session_doc_ai", sid, day, most)
    if ok is not None:
        return ok
    if _session_doc_ai[sid] >= most:
        return False
    _session_doc_ai[sid] += 1
    if len(_session_doc_ai) > 2000:
        _session_doc_ai.pop(next(iter(_session_doc_ai)))
    return True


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
    if _prism["day"] != day:
        _prism.update(day=day, count=0)
    _prism["count"] += 1
    return _prism["count"] <= most


def session_prism_allowed(sid: str, now: float = None) -> bool:
    most = session_prism_limit()
    if not most or not sid:
        return True
    day = int((time.time() if now is None else now) // 86400)
    ok, _ = _db_increment("session_prism", sid, day, most)
    if ok is not None:
        return ok
    if _session_prism[sid] >= most:
        return False
    _session_prism[sid] += 1
    if len(_session_prism) > 2000:
        _session_prism.pop(next(iter(_session_prism)))
    return True


def session_call_allowed(sid: str, now: float = None) -> bool:
    most = session_call_limit()
    if not most or not sid:
        return True
    day = int((time.time() if now is None else now) // 86400)
    ok, _ = _db_increment("session_calls", sid, day, most)
    if ok is not None:
        return ok
    if _session_calls[sid] >= most:
        return False
    _session_calls[sid] += 1
    if len(_session_calls) > 2000:
        _session_calls.pop(next(iter(_session_calls)))
    return True


def session_live_allowed(sid: str, now: float = None) -> bool:
    most = session_live_limit()
    if not most or not sid:
        return True
    day = int((time.time() if now is None else now) // 86400)
    ok, _ = _db_increment("session_live", sid, day, most)
    if ok is not None:
        return ok
    if _session_live[sid] >= most:
        return False
    _session_live[sid] += 1
    return True


def session_usage(sid: str, now: float = None) -> dict:
    limit = session_call_limit()
    if not sid:
        return {"calls": 0, "limit": limit, "remaining": limit}
    day = int((time.time() if now is None else now) // 86400)
    used = _db_get("session_calls", sid, day)
    if used is None:
        used = _session_calls.get(sid, 0)
    return {"calls": used, "limit": limit, "remaining": max(0, limit - used)}
