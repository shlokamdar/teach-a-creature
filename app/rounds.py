"""Keeps one lesson going: what came across so far, what to ask next, and when to stop.

Lessons live in memory only. Nothing about the learner is saved, and a restart forgets them.
"""
import secrets
from collections import OrderedDict

from app import sarvam

MOST_QUESTIONS = 6
FOLLOW_UPS = 1  # an interviewer asks one natural follow-up, then moves on
ASK_EACH = 2  # an idea gets a second question only after every other gap had its first

_rounds = OrderedDict()


def start(topic_id: str, creature: str, results: list, language: str) -> dict:
    lesson = {"id": secrets.token_urlsafe(9), "topic": topic_id, "creature": creature,
              "first": results, "now": results, "asked": [], "question": "", "language": language,
              "mode": "warmup", "hints": {}, "helped": [], "evidence_checked": False,
              "sid": sarvam.current_session_id()}
    _rounds[lesson["id"]] = lesson
    while len(_rounds) > 150:
        _rounds.popitem(last=False)
    return lesson


def find(lesson_id: str):
    return _rounds.get(lesson_id)


def came_across(results: list) -> int:
    return sum(r["verdict"] == "correct" for r in results)


def needed(results: list) -> int:
    """Most of the ideas, not all of them. One small gap should not keep a learner here."""
    return len(results) - 1


def merge(before: list, answer: list) -> list:
    """A later verdict counts only if the learner said something about that idea.

    An idea that already clicked keeps its first words. Later remarks are often about something
    else, and they must not replace a good quote with a vague one. Uncertain Prism flags are updated
    so Wobble asks a clarifying question when models disagree.
    """
    later = {
        r["id"]: r
        for r in answer
        if r["verdict"] in ("correct", "misconception") or (r.get("prism") or {}).get("uncertain")
    }
    return [r if r["verdict"] == "correct" and later.get(r["id"], r)["verdict"] == "correct" else later.get(r["id"], r)
            for r in before]


def next_gap(lesson: dict):
    """The next idea to ask about, or None when it is time for the new situation."""
    now, asked = lesson["now"], lesson["asked"]
    if len(asked) >= (FOLLOW_UPS if lesson["mode"] == "interview" else MOST_QUESTIONS):
        return None
    gaps = [r for r in now if r["verdict"] != "correct"]
    if asked and came_across(now) >= needed(now):
        gaps = [r for r in gaps if r["verdict"] == "misconception"]  # a small gap is fine, a mistake is not
    for times in range(ASK_EACH):
        for verdict in ("misconception", "unclear", "missing"):
            for gap in gaps:
                if gap["verdict"] == verdict and asked.count(gap["id"]) == times:
                    return gap
    return None


def purge_session(sid: str) -> int:
    """Immediately delete all active lessons belonging to a session id from RAM."""
    if not sid:
        return 0
    doomed = [k for k, v in _rounds.items() if v.get("sid") == sid]
    for k in doomed:
        _rounds.pop(k, None)
    return len(doomed)
