"""Routes only. The thinking happens in engine.py, the API calls in sarvam.py."""
import mimetypes
from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app import creatures, engine, language, lessons, limits, rounds, sarvam
from app.sarvam import SarvamError

# Some Windows PCs serve .js files as plain text without this.
mimetypes.add_type("text/javascript", ".js")

STATIC = Path(__file__).resolve().parent.parent / "static"
MAX_AUDIO_BYTES = 5_000_000  # 30 seconds from a browser is well under 1 MB
AUDIO_TYPES = {"audio/webm", "audio/mp4", "audio/ogg", "audio/wav", "audio/mpeg"}
app = FastAPI(title="Teach a Creature")


@lru_cache(maxsize=256)
def judged(topic: str, explanation: str) -> dict:
    """The same words always get the same verdicts, whichever creature is listening."""
    return engine.assess(topic, explanation)


class NewTopic(BaseModel):
    topic: str = Field(max_length=80)


class Explanation(BaseModel):
    topic: str = Field(max_length=60)
    creature: str = Field(max_length=20)
    words: str = Field(max_length=1500)


class Answer(BaseModel):
    lesson: str = Field(max_length=40)
    words: str = Field("", max_length=1500)


@app.middleware("http")
async def slow_down(request: Request, call_next):
    """Everything under /api can cost credits, except the list of topics."""
    path = request.url.path
    if path.startswith("/api/") and path != "/api/content":
        if not limits.visitor_allowed(request.client.host if request.client else "unknown"):
            return JSONResponse(status_code=429, content={"error": "That was a lot of teaching. Take a short break and try again."})
    return await call_next(request)


@app.exception_handler(SarvamError)
def sarvam_failed(_: Request, err: SarvamError):
    return JSONResponse(status_code=502, content={"error": str(err)})


@app.exception_handler(HTTPException)
def request_failed(_: Request, err: HTTPException):
    return JSONResponse(status_code=err.status_code, content={"error": err.detail})


@app.exception_handler(RequestValidationError)
def bad_request(_: Request, err: RequestValidationError):
    return JSONResponse(status_code=422, content={"error": "That is too long. Please shorten it."})


@app.get("/api/content")
def content():
    return {"topics": engine.public_topics(), "creatures": creatures.public_creatures()}


@lru_cache(maxsize=100)
def made(topic: str) -> str:
    """The same topic is only written once."""
    return lessons.make(topic)["id"]


@app.post("/api/lesson")
def new_lesson(body: NewTopic):
    """Build a lesson about any topic. This is the only place where the AI writes the facts."""
    topic = " ".join(body.topic.split())
    if not any(letter.isalpha() for letter in topic):
        raise HTTPException(400, "Type a topic first, such as phishing or chai.")
    found = engine.find_topic(made(topic.lower()))
    if found is None:  # pushed out by newer lessons
        made.cache_clear()
        found = engine.find_topic(made(topic.lower()))
    return engine.public(found)


@app.post("/api/transcribe")
async def transcribe(request: Request):
    mime = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if mime not in AUDIO_TYPES:
        raise HTTPException(415, "This browser records in a format we cannot use. Please type instead.")
    audio = bytearray()
    async for chunk in request.stream():
        audio += chunk
        if len(audio) > MAX_AUDIO_BYTES:
            raise HTTPException(413, "That recording is too big. Keep it under 30 seconds.")
    if not audio:
        raise HTTPException(400, "The recording was empty. Please try again.")
    return await run_in_threadpool(sarvam.transcribe, bytes(audio), mime)


def _clean(words: str, fewest: int) -> str:
    words = "".join(c for c in words if c.isprintable() or c.isspace()).strip()
    if len(words.split()) < fewest:
        raise HTTPException(400, "Say a little more, at least a short sentence." if fewest > 1 else "Say something first.")
    return words


def _lesson(lesson_id: str) -> tuple:
    lesson = rounds.find(lesson_id)
    topic = lesson and engine.find_topic(lesson["topic"])
    if not topic:
        raise HTTPException(404, "I lost track of this lesson. Please go back and teach it again.")
    return lesson, topic


def _situation(topic: dict, code: str) -> dict:
    """The new situation in the learner's language. A translated one also shows the English."""
    text = topic["scenario"]["text"]
    if code not in text:
        try:
            text[code] = sarvam.translate(text["en"], code)  # kept, so it is only paid for once
        except SarvamError:
            code = "en"  # better in English than not at all
    translated = topic.get("made_by_ai") and code != "en"
    return {"text": text[code], "language": code, "english": text["en"] if translated else None}


def _progress(lesson: dict, gap) -> dict:
    now = lesson["now"]
    return {"lesson": lesson["id"], "results": now, "asked": gap["id"] if gap else None, "questions": len(lesson["asked"]),
            "came_across": rounds.came_across(now), "needed": rounds.needed(now),
            "open_mistakes": sum(r["verdict"] == "misconception" for r in now)}


@app.post("/api/teach")
def teach(body: Explanation):
    """Step 1: the explanation. The creature asks about a gap, or moves on if there is none."""
    topic = engine.find_topic(body.topic)
    if topic is None:
        raise HTTPException(404, "That lesson is gone. Please build it again.")
    if body.creature not in creatures.CREATURES:
        raise HTTPException(404, "That creature does not exist.")
    words = _clean(body.words, 3)
    results = judged(body.topic, words)["results"]
    lesson = rounds.start(body.topic, body.creature, results, language.detect(words))
    gap = rounds.next_gap(lesson)
    line = creatures.first_line(body.creature, topic, results, gap, lesson["language"])
    if all(r["verdict"] == "missing" for r in results):
        return {**_progress(lesson, None), "line": line, "situation": None}
    if gap:
        lesson["asked"].append(gap["id"])
    return {**_progress(lesson, gap), "line": line, "situation": None if gap else _situation(topic, lesson["language"])}


@app.post("/api/answer")
def answer(body: Answer):
    """Step 2, as often as needed: an answer, then the next question or the new situation."""
    lesson, topic = _lesson(body.lesson)
    words = _clean(body.words, 1)
    if not lesson["asked"]:
        raise HTTPException(409, "There is no question to answer.")
    asked = lesson["asked"][-1]
    point = next(p for p in topic["points"] if p["id"] == asked)
    question = point["label"] if topic.get("made_by_ai") else creatures.question(lesson["creature"], topic, point, "en")
    mistakes = {r["id"]: r["evidence"] for r in lesson["now"] if r["verdict"] == "misconception"}
    result = engine.assess_answer(lesson["topic"], asked, question, words, mistakes)

    lesson["now"] = rounds.merge(lesson["now"], result["results"])
    lesson["language"] = code = language.detect(words, lesson["language"])
    got_it = any(r["id"] == asked and r["verdict"] == "correct" for r in result["results"])
    turn = len(lesson["asked"]) - 1
    reaction = "got_it" if got_it else "stuck"
    gap = rounds.next_gap(lesson)
    if gap is None:
        line = creatures.react(lesson["creature"], [reaction, "lead"], code, turn)
        return {**_progress(lesson, None), "line": line, "situation": _situation(topic, code)}
    then = creatures.ask(lesson["creature"], topic, gap, code, gap["id"] in lesson["asked"])
    lesson["asked"].append(gap["id"])
    return {**_progress(lesson, gap), "line": creatures.react(lesson["creature"], [reaction], code, turn, then), "situation": None}


@app.post("/api/skip")
def skip(body: Answer):
    """The learner has had enough questions and wants the new situation now."""
    lesson, topic = _lesson(body.lesson)
    if lesson["asked"]:
        lesson["asked"].pop()  # that question was never answered
    line = creatures.react(lesson["creature"], ["lead"], lesson["language"])
    return {**_progress(lesson, None), "line": line, "situation": _situation(topic, lesson["language"])}


@app.post("/api/apply")
def apply(body: Answer):
    """Step 3: the new situation. Now the learner may see the facts."""
    lesson, _ = _lesson(body.lesson)
    words = _clean(body.words, 3)
    results = engine.assess_scenario(lesson["topic"], words)["results"]
    solved = all(r["verdict"] == "correct" for r in results)
    line = creatures.react(lesson["creature"], ["solved" if solved else "revise"], language.detect(words, lesson["language"]))
    return {"results": results, "line": line, "revision": engine.revision(lesson["topic"]),
            "first": lesson["first"], "now": lesson["now"], "questions": len(lesson["asked"])}


@app.get("/api/voice/{voice_id}")
def voice(voice_id: str):
    audio = creatures.voice(voice_id)
    if audio is None:
        raise HTTPException(404, "That line is gone. Teach again to hear a new one.")
    return Response(audio, media_type="audio/mpeg", headers={"Cache-Control": "private, max-age=3600"})


# Keep this last, so it does not swallow the /api routes.
app.mount("/", StaticFiles(directory=STATIC, html=True), name="static")
