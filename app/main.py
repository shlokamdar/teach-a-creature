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

from app import creatures, engine, sarvam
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


class AssessRequest(BaseModel):
    topic: str = Field(max_length=60)
    creature: str = Field(max_length=20)
    explanation: str = Field(max_length=1500)


@app.exception_handler(SarvamError)
def sarvam_failed(_: Request, err: SarvamError):
    return JSONResponse(status_code=502, content={"error": str(err)})


@app.exception_handler(HTTPException)
def request_failed(_: Request, err: HTTPException):
    return JSONResponse(status_code=err.status_code, content={"error": err.detail})


@app.exception_handler(RequestValidationError)
def bad_request(_: Request, err: RequestValidationError):
    return JSONResponse(status_code=422, content={"error": "Keep the explanation under 1,500 characters."})


@app.get("/api/content")
def content():
    return {"topics": engine.public_topics(), "creatures": creatures.public_creatures()}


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


@app.post("/api/assess")
def assess(body: AssessRequest):
    explanation = body.explanation.strip()
    if body.topic not in engine.TOPICS:
        raise HTTPException(404, "That topic does not exist.")
    if body.creature not in creatures.CREATURES:
        raise HTTPException(404, "That creature does not exist.")
    if len(explanation.split()) < 3:
        raise HTTPException(400, "Say a little more, at least a short sentence.")
    result = judged(body.topic, explanation)
    line = creatures.respond(body.creature, engine.TOPICS[body.topic], result["results"], explanation)
    return {**result, "line": line}


@app.get("/api/voice/{voice_id}")
def voice(voice_id: str):
    audio = creatures.voice(voice_id)
    if audio is None:
        raise HTTPException(404, "That line is gone. Teach again to hear a new one.")
    return Response(audio, media_type="audio/mpeg", headers={"Cache-Control": "private, max-age=3600"})


# Keep this last, so it does not swallow the /api routes.
app.mount("/", StaticFiles(directory=STATIC, html=True), name="static")
