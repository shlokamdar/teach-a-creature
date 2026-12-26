"""Protects the credits once the app is public.

Both limits are kept in memory, so a restart resets them. That is fine for a small demo: the
prepaid credits are the hard stop.
"""
import os
import time
from collections import defaultdict, deque

WINDOW = 600  # seconds
PER_VISITOR = 150  # a full lesson needs about 25 requests, and a classroom can share one address

_visits = defaultdict(deque)
_calls = {"day": 0, "count": 0}


def visitor_allowed(address: str, now: float = None) -> bool:
    now = time.time() if now is None else now
    visits = _visits[address]
    while visits and visits[0] < now - WINDOW:
        visits.popleft()
    if len(visits) >= PER_VISITOR:
        return False
    visits.append(now)
    if len(_visits) > 2000:  # forget visitors who left
        for old in [a for a, v in _visits.items() if not v or v[-1] < now - WINDOW]:
            del _visits[old]
    return True


def call_allowed(now: float = None) -> bool:
    """Counts calls to Sarvam. DAILY_CALLS is only set on the public server."""
    most = int(os.getenv("DAILY_CALLS") or 0)
    if not most:
        return True
    day = int((time.time() if now is None else now) // 86400)
    if _calls["day"] != day:
        _calls.update(day=day, count=0)
    _calls["count"] += 1
    return _calls["count"] <= most


_live = {"day": 0, "count": 0}


def live_call_allowed(now: float = None) -> bool:
    """Live calls are paid by the minute, so the public server has its own daily limit."""
    most = int(os.getenv("DAILY_LIVE_CALLS") or 0)
    if not most:
        return True
    day = int((time.time() if now is None else now) // 86400)
    if _live["day"] != day:
        _live.update(day=day, count=0)
    _live["count"] += 1
    return _live["count"] <= most
