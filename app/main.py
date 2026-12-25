"""Routes only. The thinking happens in engine.py, the API calls in sarvam.py."""
import mimetypes
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app import engine
from app.sarvam import SarvamError

# Some Windows PCs serve .js files as plain text without this.
mimetypes.add_type("text/javascript", ".js")

STATIC = Path(__file__).resolve().parent.parent / "static"
app = FastAPI(title="Teach a Creature")


class AssessRequest(BaseModel):
    topic: str = Field(max_length=60)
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


@app.get("/api/topics")
def topics():
    return engine.public_topics()


@app.post("/api/assess")
def assess(body: AssessRequest):
    explanation = body.explanation.strip()
    if body.topic not in engine.TOPICS:
        raise HTTPException(404, "That topic does not exist.")
    if len(explanation.split()) < 3:
        raise HTTPException(400, "Say a little more, at least a short sentence.")
    return engine.assess(body.topic, explanation)


# Keep this last, so it does not swallow the /api routes.
app.mount("/", StaticFiles(directory=STATIC, html=True), name="static")
