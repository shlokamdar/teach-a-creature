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

from app import creatures, engine, language, lessons, limits, live, rounds, sarvam
from app.sarvam import SarvamError

# Some Windows PCs serve .js files as plain text without this.
mimetypes.add_type("text/javascript", ".js")

STATIC = Path(__file__).resolve().parent.parent / "static"
MAX_AUDIO_BYTES = 5_000_000  # 30 seconds from a browser is well under 1 MB
AUDIO_TYPES = {"audio/webm", "audio/mp4", "audio/ogg", "audio/wav", "audio/mpeg"}
app = FastAPI(title="Wobble")


@lru_cache(maxsize=256)
def judged(topic: str, explanation: str) -> dict:
    """The same words always get the same verdicts, whichever creature is listening."""
    return engine.assess(topic, explanation)


class NewTopic(BaseModel):
    topic: str = Field(max_length=80)


LANGUAGE = "^(|en|hi|gu)$"  # empty means: answer in the language the learner uses


class Explanation(BaseModel):
    topic: str = Field(max_length=60)
    creature: str = Field(max_length=20)
    words: str = Field(max_length=3000)
    mode: str = Field("warmup", pattern="^(warmup|interview)$")
    language: str = Field("", pattern=LANGUAGE)


class Scenario(BaseModel):
    topic: str = Field(max_length=60)
    creature: str = Field(max_length=20)
    language: str = Field("", pattern=LANGUAGE)


class LessonId(BaseModel):
    lesson: str = Field(max_length=40)


class LiveStart(BaseModel):
    topic: str = Field(max_length=60)
    creature: str = Field(max_length=20)
    language: str = Field(pattern="^(en|hi|gu)$")


class LiveWords(BaseModel):
    lesson: str = Field(max_length=40)
    words: str = Field("", max_length=4000)
    creature: str = Field("", max_length=4000)  # what the creature said just before


class Answer(BaseModel):
    lesson: str = Field(max_length=40)
    words: str = Field("", max_length=3000)


@app.middleware("http")
async def slow_down(request: Request, call_next):
    """Everything under /api can cost credits, except the list of topics."""
    path = request.url.path
    if path.startswith("/api/") and path != "/api/content":
        if not limits.visitor_allowed(request.client.host if request.client else "unknown"):
            return JSONResponse(status_code=429, content={"error": "That was a lot of practice. Take a short break and try again."})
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
    return {"topics": engine.public_topics(), "creatures": creatures.public_creatures(),
            "live": sorted(live.CREATURES) if live.ready() else []}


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


def _nothing(topic: dict) -> list:
    """Every idea before the learner has said a word."""
    return [{"id": p["id"], "label": p["label"], "verdict": "missing", "evidence": None} for p in topic["points"]]


def _progress(lesson: dict, gap) -> dict:
    now = lesson["now"]
    return {"lesson": lesson["id"], "results": now, "asked": gap["id"] if gap else None, "questions": len(lesson["asked"]),
            "came_across": rounds.came_across(now), "needed": rounds.needed(now),
            "open_mistakes": sum(r["verdict"] == "misconception" for r in now)}


def _next_question(lesson: dict, topic: dict) -> tuple:
    gap = rounds.next_gap(lesson)
    if gap is None:
        return None, None
    question = creatures.ask(lesson["creature"], topic, gap, lesson["language"], gap["id"] in lesson["asked"])
    lesson["asked"].append(gap["id"])
    lesson["question"] = question["english"]
    return gap, question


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
    lesson = rounds.start(body.topic, body.creature, results, body.language or language.detect(words))
    lesson["mode"] = body.mode
    return _after_first_words(lesson, topic)


def _after_first_words(lesson: dict, topic: dict) -> dict:
    results, code = lesson["now"], lesson["language"]
    if all(r["verdict"] == "missing" for r in results):
        return {**_progress(lesson, None), "line": creatures.first_line(lesson["creature"], topic, results, None, code),
                "situation": None}
    gap, question = _next_question(lesson, topic)
    if gap is None and lesson["mode"] == "interview":  # no praise yet, an interviewer keeps a straight face
        line = creatures.react(lesson["creature"], ["noted", "lead"], code)
    else:
        line = creatures.first_line(lesson["creature"], topic, results, question, code)
    return {**_progress(lesson, gap), "line": line,
            "situation": None if gap else creatures.situation(lesson["creature"], topic, code)}


@app.post("/api/answer")
def answer(body: Answer):
    """Step 2, as often as needed: an answer, then the next question or the new situation."""
    lesson, topic = _lesson(body.lesson)
    words = _clean(body.words, 1)
    if not lesson["asked"]:
        raise HTTPException(409, "There is no question to answer.")
    asked = lesson["asked"][-1]
    mistakes = {r["id"]: r["evidence"] for r in lesson["now"] if r["verdict"] == "misconception"}
    result = engine.assess_answer(lesson["topic"], asked, lesson["question"], words, mistakes)

    lesson["now"] = rounds.merge(lesson["now"], result["results"])
    code = lesson["language"]  # one English answer does not switch the whole lesson to English
    got_it = any(r["id"] == asked and r["verdict"] == "correct" for r in result["results"])
    turn = len(lesson["asked"]) - 1
    reaction = "noted" if lesson["mode"] == "interview" else "got_it" if got_it else "stuck"
    gap, question = _next_question(lesson, topic)
    line = creatures.react(lesson["creature"], [reaction] if gap else [reaction, "lead"], code, turn, question)
    return {**_progress(lesson, gap), "line": line, "got_it": None if lesson["mode"] == "interview" else got_it,
            "situation": None if gap else creatures.situation(lesson["creature"], topic, code)}


@app.post("/api/hint")
def hint(body: LessonId):
    """First a smaller question. The second time the idea itself, and the briefing says that it was a hint."""
    lesson, topic = _lesson(body.lesson)
    if lesson["mode"] == "interview":
        raise HTTPException(409, "No hints in the Interview Room. Say what you do know, out loud.")
    if not lesson["asked"]:
        raise HTTPException(409, "There is no question to give a hint for.")
    asked = lesson["asked"][-1]
    tell = asked in lesson["hints"]
    lesson["hints"][asked] = True
    if tell and asked not in lesson["helped"]:
        lesson["helped"].append(asked)
    return {"line": creatures.hint(lesson["creature"], topic, asked, lesson["language"], tell), "told": tell}


@app.post("/api/skip")
def skip(body: Answer):
    """The learner has had enough questions and wants the new situation now."""
    lesson, topic = _lesson(body.lesson)
    if lesson["asked"]:
        lesson["asked"].pop()  # that question was never answered
    line = creatures.react(lesson["creature"], ["lead"], lesson["language"])
    return {**_progress(lesson, None), "line": line,
            "situation": creatures.situation(lesson["creature"], topic, lesson["language"])}


# ---- Live calls ----

@app.post("/api/live/start")
def live_start(body: LiveStart):
    topic = engine.find_topic(body.topic)
    if topic is None:
        raise HTTPException(404, "That lesson is gone. Please build it again.")
    if not live.ready() or body.creature not in live.CREATURES:
        raise HTTPException(409, "Live calls are not set up yet. You can talk in turns instead.")
    if not limits.live_call_allowed():
        raise HTTPException(429, "Wobble has had enough calls for one day. You can still talk in turns or type.")
    lesson = rounds.start(body.topic, body.creature, _nothing(topic), body.language)
    lesson.update(live="ready", calls=1)
    return {**_progress(lesson, None), "seconds": live.SECONDS, "brief": live.brief(topic, body.language)}


@app.post("/api/live/again")
def live_again(body: LessonId):
    """Sarvam ended the call, for example after a quiet moment. It goes on with what came across so far."""
    lesson, topic = _lesson(body.lesson)
    if lesson.get("live") != "used":
        raise HTTPException(409, "This call is over. Please start a new one.")
    if lesson["calls"] >= live.MOST_CALLS:
        raise HTTPException(429, "That was a long call. Try the real case now, or start a new call.")
    lesson.update(live="ready", calls=lesson["calls"] + 1)
    clicked = {r["id"] for r in lesson["now"] if r["verdict"] == "correct"}
    return {**_progress(lesson, None), "brief": live.brief(topic, _spoken_most(lesson), clicked)}


def _spoken_most(lesson: dict) -> str:
    spoken = lesson.get("spoken")
    return max(spoken, key=spoken.get) if spoken else lesson["language"]


@app.get("/api/live/connect/{path:path}")
def live_connect(path: str, request: Request):
    """The SDK asks here instead of at Sarvam. Every lesson started above can connect once."""
    lesson = rounds.find(request.headers.get("x-lesson", ""))
    if not lesson or lesson.get("live") != "ready":
        raise HTTPException(403, "Please start the call again.")
    lesson["live"] = "used"
    return live.connect()


@app.post("/api/live/caption")
def live_caption(body: LiveWords):
    _lesson(body.lesson)
    return {"text": live.in_english_letters(body.words[:1000])}


@app.post("/api/live/heard")
def live_heard(body: LiveWords):
    """One turn of the learner. The conversation goes on while this is being judged."""
    lesson, _ = _lesson(body.lesson)
    words = _clean(body.words, 1)[:1000]
    spoken = lesson.setdefault("spoken", {})
    code = live.language_of(words)
    spoken[code] = spoken.get(code, 0) + len(words)

    said = lesson.setdefault("said", [])
    if body.creature.strip():
        lesson["before"] = body.creature.strip()[-1000:]
        said.append(live.in_english_letters(lesson["before"]))
        lesson["just_said"] = ""  # Wobble spoke, so this is a new answer
    just_said = lesson.get("just_said", "")
    lesson["just_said"] = f"{just_said} {words}".strip()[-600:]
    # The judge reads what was really said. The screen shows it in English letters.
    spoken_words, words = words, live.in_english_letters(words)
    if len(words.split()) >= 3:  # "ha" or "okay" is not an explanation
        before = {r["id"]: r for r in lesson["now"]}
        mistakes = {i: r["evidence"] for i, r in before.items() if r["verdict"] == "misconception"}
        with sarvam.in_a_hurry():
            heard = engine.assess_spoken(lesson["topic"], lesson.get("before", ""), just_said, spoken_words, mistakes, words)["results"]
        lesson["now"] = rounds.merge(lesson["now"], heard)
        lesson["first"] = [now if first["verdict"] == "missing" else first
                           for first, now in zip(lesson["first"], lesson["now"])]
        for r in lesson["now"]:
            if r["verdict"] == "correct" and before[r["id"]]["verdict"] != "correct":
                lesson.setdefault("heard_before", {})[r["id"]] = " ".join(said)[-3000:]
    return {**_progress(lesson, None), "text": words}


@app.post("/api/live/end")
def live_end(body: LiveWords):
    """After the call: which ideas the creature gave away, and a new situation without its help."""
    lesson, topic = _lesson(body.lesson)
    lesson["live"] = "ended"
    if all(r["verdict"] == "missing" for r in lesson["now"]):
        return {**_progress(lesson, None), "line": None, "situation": None}
    right = {r["id"] for r in lesson["now"] if r["verdict"] == "correct"}
    before = {i: said for i, said in lesson.get("heard_before", {}).items() if i in right}
    try:
        lesson["helped"] = engine.given_away(lesson["topic"], before)
    except SarvamError:
        lesson["helped"] = None  # say so on the map instead of guessing
    code = lesson["language"] = _spoken_most(lesson)  # the new situation comes in the language the learner used most
    return {**_progress(lesson, None), "helped": lesson["helped"],
            "line": creatures.react(lesson["creature"], ["lead"], code),
            "situation": creatures.situation(lesson["creature"], topic, code)}


@app.post("/api/situation")
def situation(body: Scenario):
    """The Pressure Round starts at the new situation, without explaining the topic first."""
    topic = engine.find_topic(body.topic)
    if topic is None:
        raise HTTPException(404, "That lesson is gone. Please build it again.")
    if body.creature not in creatures.CREATURES:
        raise HTTPException(404, "That creature does not exist.")
    lesson = rounds.start(body.topic, body.creature, _nothing(topic), body.language or "en")
    lesson["mode"] = "pressure"
    return {**_progress(lesson, None), "line": None,
            "situation": creatures.situation(body.creature, topic, lesson["language"])}


@app.post("/api/finish")
def finish(body: LessonId):
    """The learner stops here. They get the briefing without the new situation."""
    lesson, topic = _lesson(body.lesson)
    facts = engine.revision(lesson["topic"])
    return {"results": [], "line": None, "revision": {p["id"]: facts[p["id"]] for p in topic["points"]},
            **_summary(lesson)}


@app.post("/api/retry")
def retry(body: LessonId):
    """Fix my wobbles: keep what already came across, and ask about the rest again."""
    old, topic = _lesson(body.lesson)
    lesson = rounds.start(old["topic"], old["creature"], old["now"], old["language"])
    lesson["helped"] = _helped(old) or []
    gap, question = _next_question(lesson, topic)
    line = creatures.only_ask(lesson["creature"], question, lesson["language"]) if gap \
        else creatures.react(lesson["creature"], ["lead"], lesson["language"])
    return {**_progress(lesson, gap), "line": line,
            "situation": None if gap else creatures.situation(lesson["creature"], topic, lesson["language"])}


def _helped(lesson: dict):
    """Ideas that came across only after they were told. None means that we could not check."""
    if lesson["helped"] is None:
        return None
    right = {r["id"] for r in lesson["now"] if r["verdict"] == "correct"}
    return [i for i in lesson["helped"] if i in right]


def _summary(lesson: dict) -> dict:
    return {"first": lesson["first"], "now": lesson["now"], "questions": len(lesson["asked"]),
            "asked": sorted(set(lesson["asked"])), "live": "live" in lesson, "helped": _helped(lesson)}


@app.post("/api/apply")
def apply(body: Answer):
    """Step 3: the new situation. Now the learner may see the facts."""
    lesson, _ = _lesson(body.lesson)
    words = _clean(body.words, 3)
    results = engine.assess_scenario(lesson["topic"], words)["results"]
    solved = all(r["verdict"] == "correct" for r in results)
    line = creatures.react(lesson["creature"], ["solved" if solved else "revise"], lesson["language"])
    return {"results": results, "line": line, "revision": engine.revision(lesson["topic"]), **_summary(lesson)}


@app.get("/api/voice/{voice_id}")
def voice(voice_id: str):
    audio = creatures.voice(voice_id)
    if audio is None:
        raise HTTPException(404, "That line is gone. Teach again to hear a new one.")
    return Response(audio, media_type="audio/mpeg", headers={"Cache-Control": "private, max-age=3600"})


# Keep this last, so it does not swallow the /api routes.
app.mount("/", StaticFiles(directory=STATIC, html=True), name="static")
