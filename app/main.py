"""Routes only. The thinking happens in engine.py, the API calls in sarvam.py."""
import hashlib
import ipaddress
import mimetypes
import threading
import time
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app import access, accounts, behavioral, creatures, embeddings, engine, jd_prep, language, learn, lessons, limits, live, pdf_prep, quickprep, rehearsal, rounds, sarvam
from app.sarvam import SarvamError

# Some Windows PCs serve .js files as plain text without this.
mimetypes.add_type("text/javascript", ".js")

STATIC = Path(__file__).resolve().parent.parent / "static"
SAMPLES = Path(__file__).resolve().parent.parent / "samples"
DEMO_CLIPS = {
    "reply.mp3",
    "topic-duck.mp3",
    "topic-alien.mp3",
    "topic-intern.mp3",
    "voice-duck-A-en.mp3",
    "voice-duck-B-en.mp3",
    "voice-duck-C-en.mp3",
    "voice-duck-D-en.mp3",
    "voice-duck-A-hi.mp3",
    "gujarati-A.mp3",
    # Guided interview preview. Optional: without these files it shows captions only.
    "preview-auth-answer.mp3",
    "preview-auth-feedback.mp3",
    "preview-auth-follow-up.mp3",
    "preview-auth-steady.mp3",
}
PUBLIC_API_PATHS = {
    "/api/content", "/api/access/status", "/api/access/unlock", "/api/access/lock",
    "/api/auth/google", "/api/auth/email", "/api/auth/judge", "/api/auth/logout",
}
JOB_PATHS = {"/api/pdf/extract", "/api/jd-prep/generate"}  # these answer at once and go on working behind the scenes
JOB_REPEAT_SECONDS = 10
USER_POSTS = 60  # per ten minutes
MAX_AUDIO_BYTES = 5_000_000  # 30 seconds from a browser is well under 1 MB
MAX_JSON_BYTES = 65_536
MAX_UPLOAD_BYTES = 5_242_880
MAX_SAVE_BYTES = 900_000
AUDIO_TYPES = {"audio/webm", "audio/mp4", "audio/ogg", "audio/wav", "audio/mpeg"}
app = FastAPI(title="Wobble")
app.add_middleware(GZipMiddleware, minimum_size=512)


@lru_cache(maxsize=256)
def judged(topic: str, explanation: str) -> dict:
    """The same words always get the same verdicts, whichever creature is listening."""
    return engine.assess(topic, explanation)


class NewTopic(BaseModel):
    topic: str = Field(max_length=80)


LANGUAGE = language.regex_pattern(allow_empty=True)  # empty means: answer in the language the learner uses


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


class BehavioralStart(BaseModel):
    question_id: str = Field("", max_length=60)
    custom_question: str = Field("", max_length=400)
    category: str = Field("situational", max_length=40)
    title: str = Field("", max_length=80)
    role_context: str = Field("", max_length=2500)
    language: str = Field("", pattern=LANGUAGE)


class BehavioralAnswer(BaseModel):
    session_id: str = Field(max_length=40)
    words: str = Field("", max_length=4000)


class PdfTopicStart(BaseModel):
    doc_id: str = Field(max_length=40)
    topic_id: str = Field(max_length=20)
    language: str = Field("", pattern=LANGUAGE)
    question_id: str = Field("", max_length=20)


class LearnShuffle(BaseModel):
    category: str = Field("any", max_length=40)
    difficulty: str = Field("beginner", pattern="^(beginner|intermediate)$")
    custom_topic: str = Field("", max_length=80)
    language: str = Field("", pattern=LANGUAGE)
    seen: list[str] = Field(default_factory=list, max_length=80)
    interests: list[str] = Field(default_factory=list, max_length=20)
    learner_name: str = Field("", max_length=40)
    session_minutes: int = Field(10, ge=5, le=15)
    listen_only: bool = False


class LearnRespond(BaseModel):
    session_id: str = Field(max_length=40)
    words: str = Field("", max_length=2500)
    action: str = Field("", pattern="^(|got_it|simpler|different|tell_more|ask_question|skip_to_recap)$")
    language: str = Field("", pattern=LANGUAGE)


class UnlockRequest(BaseModel):
    code: str = Field(max_length=120)


class EmailRequest(BaseModel):
    email: str = Field(max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class JudgeLoginRequest(BaseModel):
    email: str = Field(max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(min_length=1, max_length=200)


class SaveRequest(BaseModel):
    value: str = Field(max_length=accounts.MAX_VALUE_BYTES)
    base: int = Field(0, ge=0, le=2_000_000_000)


class LearnRelatedRequest(BaseModel):
    query: str = Field("", max_length=160)
    interests: list[str] = Field(default_factory=list, max_length=14)
    seen: list[str] = Field(default_factory=list, max_length=60)
    limit: int = Field(4, ge=1, le=8)


class PdfSearchRequest(BaseModel):
    doc_id: str = Field(max_length=40)
    query: str = Field(max_length=240)
    top_k: int = Field(3, ge=1, le=6)


class LearnSegmentRequest(BaseModel):
    session_id: str = Field(max_length=40)
    index: int = Field(0, ge=0, le=12)
    language: str = Field("", pattern=LANGUAGE)
    extend: bool = False


class QuickPrepPlanRequest(BaseModel):
    minutes: int = Field(15)
    topic_id: str = Field("", max_length=60)
    custom_topic: str = Field("", max_length=80)
    doc_id: str = Field("", max_length=40)
    language: str = Field("", pattern=LANGUAGE)


class QuickPrepAssessRequest(BaseModel):
    session_id: str = Field(max_length=40)
    item_id: str = Field(max_length=20)
    words: str = Field("", max_length=3500)


class WobbleRevisitRequest(BaseModel):
    mode: str = Field(pattern="^(question|assess)$")
    topic: str = Field(max_length=100)
    concept: str = Field(max_length=160)
    issue: str = Field("", max_length=300)
    previous_question: str = Field("", max_length=400)
    words: str = Field("", max_length=3000)
    language: str = Field("", pattern=LANGUAGE)


class RehearsalStartRequest(BaseModel):
    source_kind: str = Field("topic", pattern="^(topic|hr|pdf)$")
    topic_id: str = Field("", max_length=60)
    custom_topic: str = Field("", max_length=80)
    hr_category: str = Field("", max_length=40)
    question_id: str = Field("", max_length=60)
    doc_id: str = Field("", max_length=40)
    language: str = Field("", pattern=LANGUAGE)


class RehearsalAnswerRequest(BaseModel):
    session_id: str = Field(max_length=40)
    item_id: str = Field(max_length=20)
    words: str = Field("", max_length=3500)


class RehearsalFinishRequest(BaseModel):
    session_id: str = Field(max_length=40)


class JdPrepGenerateRequest(BaseModel):
    jd_text: str = Field("", max_length=20000)
    jd_doc_id: str = Field("", max_length=40)
    experience_level: str = Field("", max_length=60)
    prep_time: str = Field("", max_length=60)
    language: str = Field("", pattern=LANGUAGE)


class JdPrepStartRequest(BaseModel):
    guide_id: str = Field("", max_length=40)
    item_id: str = Field("", max_length=20)
    item_kind: str = Field("technical", pattern="^(technical|behavioural|scenario)$")
    custom_title: str = Field("", max_length=100)
    custom_prompt: str = Field("", max_length=380)
    custom_context: str = Field("", max_length=300)
    language: str = Field("", pattern=LANGUAGE)



def _is_private_proxy(host: str) -> bool:
    try:
        addr = ipaddress.ip_address(host)
    except ValueError:
        return False
    return addr.is_private and not addr.is_loopback and not addr.is_link_local


def _client_ip(request: Request) -> str:
    peer = request.client.host if request.client else "unknown"
    if _is_private_proxy(peer):
        raw_xff = request.headers.get("x-forwarded-for") or ""
        for part in reversed(raw_xff.split(",")):
            candidate = part.strip()
            try:
                addr = ipaddress.ip_address(candidate)
            except ValueError:
                continue
            if not (addr.is_private or addr.is_loopback or addr.is_link_local):
                return str(addr)
    return peer


def _login_required() -> bool:
    return accounts.enabled() or access.is_required()


def _session_sid(request: Request) -> str:
    session = getattr(request.state, "access_session", None)
    return session["sid"] if session else ""


def _check_owner(request: Request | None, owner_sid: str | None) -> None:
    if request is None or not _login_required():
        return
    if not _session_sid(request) or (owner_sid or "") != _session_sid(request):
        if accounts.enabled():
            raise HTTPException(403, "That was started by someone else. Please start a new one.")
        raise HTTPException(403, "Please start a fresh session with your current access code.")


def _access_payload(request: Request = None) -> dict:
    if accounts.enabled():
        return _account_payload(request)
    required = access.is_required()
    session = access.session_from_request(request) if request else None
    unlocked = (session is not None) if required else True
    return {
        "access_required": required,
        "unlocked": unlocked,
        "expires_at": session["exp"] if session else None,
        "session": limits.session_usage(session["sid"]) if session else None,
    }


def _account_payload(request: Request = None) -> dict:
    session = getattr(request.state, "access_session", None) if request else None
    down = bool(getattr(request.state, "store_down", False)) if request else False
    usage = None
    if session:
        try:
            usage = accounts.usage(session["sid"])
        except accounts.StoreDown:
            pass
    return {
        "mode": "accounts",
        "access_required": True,
        "unlocked": session is not None,
        "expires_at": session["exp"] if session else None,
        "session": usage,
        "user": {"id": session["sid"], "email": session["email"]} if session else None,
        "store_down": down or not accounts.ready(),
        "judge_login_enabled": accounts.judge_login_enabled(),
    }


_running = {}  # what each person is waiting for right now, so a double tap is not paid for twice


def _claim(key: str, now: float) -> bool:
    for old in [k for k, until in _running.items() if until < now]:
        del _running[old]
    if key in _running:
        return False
    _running[key] = now + 300
    return True


def _release(key: str, path: str, worked: bool) -> None:
    if path in JOB_PATHS and worked:
        _running[key] = time.time() + JOB_REPEAT_SECONDS
    else:
        _running.pop(key, None)


_CSP_HEADER = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self'; "
    "img-src 'self' data:; "
    "font-src 'self'; "
    "media-src 'self' blob:; "
    "connect-src 'self' https://apps.sarvam.ai wss://apps.sarvam.ai wss://*.sarvam.ai; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "frame-ancestors 'none'; "
    "form-action 'self'"
)


def _same_origin(request: Request) -> bool:
    sec_fetch = (request.headers.get("sec-fetch-site") or "").strip().lower()
    if sec_fetch == "cross-site":
        return False
    origin = (request.headers.get("origin") or "").strip()
    if not origin:
        return True
    if origin.lower() == "null":
        return False
    peer = request.client.host if request.client else ""
    forwarded_host = request.headers.get("x-forwarded-host") if _is_private_proxy(peer) else None
    expected = (forwarded_host or request.headers.get("host") or request.url.netloc or "")
    expected_host = expected.split(",")[0].strip().lower()
    return bool(expected_host) and urlparse(origin).netloc.lower() == expected_host


def _with_security_headers(response: Response, path: str) -> Response:
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Permissions-Policy", "microphone=(self), camera=(), geolocation=()")
    response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
    response.headers.setdefault("Content-Security-Policy", _CSP_HEADER)
    if path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    elif path in ("/", "/index.html") or path.endswith((".js", ".css")):
        response.headers.setdefault("Cache-Control", "no-cache")
    return response


async def _run_as(request: Request, call_next, session: dict | None) -> Response:
    request.state.access_session = session
    with (
        sarvam.for_session(session["sid"] if session else ""),
        creatures.with_caption_script(request.headers.get("x-caption-script", "roman")),
        creatures.with_display_language(request.headers.get("x-display-language", "")),
        sarvam.with_gujarati_style(request.headers.get("x-gujarati-style", "natural")),
    ):
        return await call_next(request)


async def _for_account(request: Request, call_next, path: str, is_public: bool, is_poll: bool) -> Response:
    """Everything but the preview needs a signed-in person, and every doubt means no."""
    if request.method != "GET":
        cap = MAX_SAVE_BYTES if path.startswith("/api/me/") else MAX_JSON_BYTES if is_public else MAX_UPLOAD_BYTES
        body = bytearray()
        async for chunk in request.stream():  # counted here too, because a chunked request has no Content-Length
            body += chunk
            if len(body) > cap:
                return JSONResponse(status_code=413, content={"error": "Request payload is too large."})
        request._body = bytes(body)  # the same place request.body() keeps it, so the route reads it from there
    session = None
    try:
        token = request.cookies.get(accounts.COOKIE, "")
        session = await run_in_threadpool(accounts.find_session, token) if token else None
    except accounts.StoreDown:
        request.state.store_down = True
        if not is_public:
            return JSONResponse(status_code=503, content={"error": "Wobble can't check your account right now, so live features are paused. Please try again in a few minutes."})
    if is_public:
        return await _run_as(request, call_next, session)
    if session is None:
        return JSONResponse(status_code=401, content={"error": "Please sign in to use live features. The guided preview is open to everyone."})
    if request.method != "POST" or is_poll:
        return await _run_as(request, call_next, session)

    if not limits.recently("posts", session["sid"], USER_POSTS):
        return JSONResponse(status_code=429, content={"error": "That was a lot of practice. Take a short break and try again."})
    key = f"{session['sid']} {path} {hashlib.sha256(request._body).hexdigest()}"
    if not _claim(key, time.time()):
        return JSONResponse(status_code=409, content={"error": "Wobble is already working on that. Give it a moment."})
    worked = False
    try:
        response = await _run_as(request, call_next, session)
        worked = response.status_code < 400
        return response
    finally:
        _release(key, path, worked)


@app.middleware("http")
async def slow_down(request: Request, call_next):
    """Enforce CSRF origin checks, visitor rate limits, access-code sessions, quotas, and security headers."""
    path = request.url.path
    if path.startswith("/api/"):
        raw_len = request.headers.get("content-length")
        if raw_len:
            try:
                content_len = int(raw_len)
            except ValueError:
                return _with_security_headers(JSONResponse(status_code=400, content={"error": "Invalid Content-Length."}), path)
            cap = MAX_SAVE_BYTES if path.startswith("/api/me/") else MAX_UPLOAD_BYTES if path in ("/api/pdf/extract", "/api/jd-prep/parse-pdf", "/api/transcribe", "/api/transcribe/compare") else MAX_JSON_BYTES
            if content_len > cap:
                return _with_security_headers(JSONResponse(status_code=413, content={"error": "Request payload is too large."}), path)
        if request.method in ("POST", "PUT", "PATCH", "DELETE") and not _same_origin(request):
            return _with_security_headers(
                JSONResponse(status_code=403, content={"error": "Cross-site request blocked."}),
                path,
            )
        is_public = path in PUBLIC_API_PATHS or path.startswith("/api/demo/")
        is_poll = path.startswith("/api/pdf/progress/") or path.startswith("/api/jd-prep/progress/")
        if not is_public and not is_poll and not limits.visitor_allowed(_client_ip(request)):
            return _with_security_headers(
                JSONResponse(status_code=429, content={"error": "That was a lot of practice. Take a short break and try again."}),
                path,
            )
        if accounts.enabled():
            return _with_security_headers(await _for_account(request, call_next, path, is_public, is_poll), path)
        session = access.session_from_request(request)
        if not is_public and access.is_required() and session is None:
            return _with_security_headers(
                JSONResponse(
                    status_code=401,
                    content={"error": "Enter an access code to use live features, or try the guided preview."},
                ),
                path,
            )
        return _with_security_headers(await _run_as(request, call_next, session), path)
    return _with_security_headers(await call_next(request), path)


@app.exception_handler(SarvamError)
def sarvam_failed(_: Request, err: SarvamError):
    return JSONResponse(status_code=502, content={"error": str(err)})


@app.exception_handler(HTTPException)
def request_failed(_: Request, err: HTTPException):
    return JSONResponse(status_code=err.status_code, content={"error": err.detail})


@app.exception_handler(RequestValidationError)
def bad_request(_: Request, err: RequestValidationError):
    return JSONResponse(status_code=422, content={"error": "That is too long. Please shorten it."})


@app.exception_handler(Exception)
def unexpected_error(_: Request, __: Exception):
    return JSONResponse(status_code=500, content={"error": "Something went wrong on our side. Please try again."})


@app.get("/healthz")
async def healthz():
    """Lightweight unauthenticated readiness probe without DB or Sarvam API access.

    Async on purpose: sync routes wait for a worker thread, and slow Sarvam calls can hold them all.
    """
    return {"ok": True}


@app.get("/api/content")
def content(request: Request = None):
    info = _access_payload(request)
    return {
        "topics": engine.public_topics(),
        "creatures": creatures.public_creatures(),
        "live": sorted(live.CREATURES) if (live.ready() and info["unlocked"]) else [],
        "behavioral": behavioral.public_bank(),
        "learn": learn.public_options(),
        "languages": language.public_languages(),
        "demo_audio": sorted(name for name in DEMO_CLIPS if (SAMPLES / name).is_file()),
        "access": info,
    }


@app.get("/api/access/status")
def access_status(request: Request):
    return _access_payload(request)


# ---- Accounts ----

def _set_cookie(resp: Response, request: Request, name: str, value: str, seconds: int) -> None:
    resp.set_cookie(name, value, max_age=seconds, httponly=True, samesite="lax", path="/",
                    secure=access.is_https(request) or accounts.public_url().startswith("https://"))


def _accounts_only() -> None:
    if not accounts.enabled():
        raise HTTPException(404, "Accounts are not switched on.")


def _back_home(result: str) -> RedirectResponse:
    resp = RedirectResponse(f"/?signin={result}", status_code=303)
    resp.headers["Cache-Control"] = "no-store"
    resp.delete_cookie(accounts.VERIFIER_COOKIE, path="/", httponly=True, samesite="lax")
    return resp


@app.get("/api/auth/google")
def auth_google(request: Request):
    _accounts_only()
    if not limits.recently("signin", _client_ip(request), 20):
        return _back_home("busy")
    verifier, challenge = accounts.new_verifier()
    try:
        resp = RedirectResponse(accounts.google_url(challenge), status_code=303)
    except accounts.StoreDown:
        return _back_home("down")
    _set_cookie(resp, request, accounts.VERIFIER_COOKIE, verifier, accounts.VERIFIER_SECONDS)
    return resp


@app.post("/api/auth/email")
def auth_email(body: EmailRequest, request: Request):
    _accounts_only()
    email = body.email.strip().lower()
    if not limits.recently("email-from", _client_ip(request), 8) or not limits.recently("email-to", email, 3):
        raise HTTPException(429, "Too many links were asked for. Check your inbox, or try again in ten minutes.")
    verifier, challenge = accounts.new_verifier()
    try:
        accounts.email_link(email, challenge)
    except accounts.SignInFailed as err:
        raise HTTPException(400, str(err)) from None
    except accounts.StoreDown:
        raise HTTPException(503, "Sign-in is not available right now. Please try again in a few minutes.") from None
    resp = JSONResponse({"sent": True})
    _set_cookie(resp, request, accounts.VERIFIER_COOKIE, verifier, accounts.VERIFIER_SECONDS)
    return resp


@app.get("/auth/callback")
def auth_callback(request: Request, code: str = "", error: str = "", error_code: str = ""):
    _accounts_only()
    if not limits.recently("signin", _client_ip(request), 20):
        return _back_home("busy")
    if error or not code or len(code) > 200:
        return _back_home("expired" if error_code == "otp_expired" else "cancelled")
    verifier = request.cookies.get(accounts.VERIFIER_COOKIE, "")
    if not verifier:
        return _back_home("browser")
    try:
        token = accounts.finish_sign_in(code, verifier)
    except accounts.SignInFailed:
        return _back_home("expired")
    except accounts.StoreDown:
        return _back_home("down")
    resp = _back_home("ok")
    _set_cookie(resp, request, accounts.COOKIE, token, accounts.SESSION_SECONDS)
    return resp


@app.post("/api/auth/judge")
def auth_judge(body: JudgeLoginRequest, request: Request):
    _accounts_only()
    if not accounts.judge_login_enabled():
        raise HTTPException(404, "Not available.")
    if not limits.recently("judge-from", _client_ip(request), 6):
        raise HTTPException(429, "Too many attempts. Please wait a few minutes and try again.")
    try:
        token = accounts.judge_password_sign_in(body.email, body.password)
    except accounts.SignInFailed:
        raise HTTPException(401, "Invalid email or password.") from None
    except accounts.StoreDown:
        raise HTTPException(503, "Sign-in is not available right now. Please try again in a few minutes.") from None
    resp = JSONResponse({"ok": True})
    _set_cookie(resp, request, accounts.COOKIE, token, accounts.SESSION_SECONDS)
    return resp


@app.post("/api/auth/logout")
def auth_logout(request: Request):
    _accounts_only()
    try:
        accounts.close_session(request.cookies.get(accounts.COOKIE, ""))
    except accounts.StoreDown:  # keep the cookie: saying "signed out" would not be true yet
        raise HTTPException(503, "Couldn't sign you out just now. Please try again.") from None
    _purge_server_session(_session_sid(request))
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(accounts.COOKIE, path="/", httponly=True, samesite="lax")
    return resp


@app.get("/api/me/data")
def my_data(request: Request):
    _accounts_only()
    return {"data": accounts.load(_session_sid(request))}


@app.put("/api/me/data/{kind}")
def save_my_data(kind: str, body: SaveRequest, request: Request):
    _accounts_only()
    if kind not in accounts.KINDS:
        raise HTTPException(404, "Wobble does not save that.")
    if len(body.value.encode("utf-8")) > accounts.MAX_VALUE_BYTES:
        raise HTTPException(413, "That is too much to save in your account.")
    if not limits.recently("saves", _session_sid(request), 200):
        raise HTTPException(429, "Too many changes at once. They are still in this browser.")
    version = accounts.save(_session_sid(request), kind, body.value, body.base)
    if not version:  # another device saved first, so hand back what it saved
        return JSONResponse(status_code=409, content={"error": "Changed on another device.", "current": accounts.load(_session_sid(request)).get(kind)})
    return {"version": version}


@app.exception_handler(accounts.StoreDown)
def store_down(_: Request, __: accounts.StoreDown):
    return JSONResponse(status_code=503, content={"error": "Wobble can't reach your account right now. Please try again in a few minutes."})


# ---- Access codes: the way back while accounts are being checked ----

@app.post("/api/access/unlock")
def access_unlock(body: UnlockRequest, request: Request):
    if accounts.enabled():
        raise HTTPException(404, "Access codes are switched off. Please sign in.")
    ip = _client_ip(request)
    if not access.attempt_allowed(ip):
        raise HTTPException(429, "Too many code attempts. Take a short breather and try again in a few minutes.")
    fp = access.verify_code(body.code)
    if fp is None:
        access.record_failure(ip)
        raise HTTPException(401, "That code didn't match. Double-check it or try the guided preview.")
    access.clear_failures(ip)
    token, payload = access.issue_token(fp)
    resp = JSONResponse({
        "unlocked": True,
        "access_required": access.is_required(),
        "expires_at": payload["exp"],
        "session": limits.session_usage(payload["sid"]),
    })
    resp.set_cookie(
        key=access.COOKIE_NAME,
        value=token,
        max_age=access.ttl_seconds(),
        httponly=True,
        samesite="lax",
        secure=access.is_https(request),
        path="/",
    )
    return resp


def _purge_server_session(sid: str) -> int:
    if not sid:
        return 0
    return sum(
        fn(sid)
        for fn in (
            rounds.purge_session,
            creatures.purge_session,
            behavioral.purge_session,
            learn.purge_session,
            quickprep.purge_session,
            rehearsal.purge_session,
            pdf_prep.purge_session,
            jd_prep.purge_session,
        )
    )


@app.post("/api/access/lock")
def access_lock(request: Request):
    if accounts.enabled():
        raise HTTPException(404, "Access codes are switched off. Please sign out instead.")
    session = access.session_from_request(request)
    cleared = _purge_server_session(session["sid"] if session else "")
    resp = JSONResponse({"unlocked": False, "access_required": access.is_required(), "cleared": cleared})
    resp.delete_cookie(
        access.COOKIE_NAME,
        path="/",
        httponly=True,
        samesite="lax",
        secure=access.is_https(request),
    )
    return resp


@app.post("/api/session/clear")
def session_clear(request: Request):
    """Immediately delete all server-side in-memory lessons, PDFs, clips, and sessions for this session."""
    session = getattr(request.state, "access_session", None)
    cleared = _purge_server_session(session["sid"] if session else "")
    return {"ok": True, "cleared": cleared}


@app.get("/api/demo/audio/{clip_name}")
def demo_audio(clip_name: str):
    """Local prerecorded audio for the free demo. Makes zero Sarvam API calls."""
    if clip_name not in DEMO_CLIPS:
        raise HTTPException(404, "Demo clip not found.")
    clip = SAMPLES / clip_name
    if not clip.is_file():
        raise HTTPException(404, "Demo clip unavailable.")
    return Response(clip.read_bytes(), media_type="audio/mpeg", headers={"Cache-Control": "public, max-age=3600"})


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


async def _read_audio_clip(request: Request) -> tuple[bytes, str]:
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
    return bytes(audio), mime


def _saaras_opts(request: Request) -> tuple[str, str, list[str]]:
    mode = (request.headers.get("x-stt-mode") or request.query_params.get("mode") or "codemix").strip().lower()
    lang_hint = (request.headers.get("x-stt-language") or request.query_params.get("language") or "unknown").strip()
    raw_terms = (request.headers.get("x-stt-keyterms") or "").strip()
    terms = [t.strip() for t in raw_terms.split(",") if t.strip()][:15]
    return mode, lang_hint or "unknown", terms


@app.post("/api/transcribe")
async def transcribe(request: Request):
    audio, mime = await _read_audio_clip(request)
    provider = (request.headers.get("x-stt-provider") or request.query_params.get("provider") or "dictate").strip().lower()
    if provider == "saaras":
        mode, lang_hint, terms = _saaras_opts(request)
        return await run_in_threadpool(sarvam.transcribe_saaras, audio, mime, mode, lang_hint, terms)
    return await run_in_threadpool(sarvam.transcribe, audio, mime)


@app.post("/api/transcribe/compare")
async def transcribe_compare(request: Request):
    """Opt-in debug comparison running both Dictate and Saaras v4 on one clip."""
    audio, mime = await _read_audio_clip(request)
    mode, lang_hint, terms = _saaras_opts(request)

    def _run_both():
        out = {}
        for name, runner in (
            ("dictate", lambda: sarvam.transcribe(audio, mime)),
            ("saaras", lambda: sarvam.transcribe_saaras(audio, mime, mode, lang_hint, terms)),
        ):
            t0 = time.monotonic()
            try:
                res = runner()
                out[name] = {**res, "ok": True, "latency_ms": int((time.monotonic() - t0) * 1000)}
            except SarvamError as err:
                out[name] = {"ok": False, "error": str(err), "latency_ms": int((time.monotonic() - t0) * 1000)}
        if not out["dictate"]["ok"] and not out["saaras"]["ok"]:
            raise SarvamError(out["saaras"]["error"] or out["dictate"]["error"])
        return out

    return await run_in_threadpool(_run_both)


def _clean(words: str, fewest: int) -> str:
    words = "".join(c for c in words if c.isprintable() or c.isspace()).strip()
    if len(words.split()) < fewest:
        raise HTTPException(400, "Say a little more, at least a short sentence." if fewest > 1 else "Say something first.")
    return words


def _lesson(lesson_id: str, request: Request = None) -> tuple:
    lesson = rounds.find(lesson_id)
    topic = lesson and engine.find_topic(lesson["topic"])
    if not topic:
        raise HTTPException(404, "I lost track of this lesson. Please go back and teach it again.")
    if request is not None:
        _check_owner(request, lesson.get("sid"))
    return lesson, topic


def _nothing(topic: dict) -> list:
    """Every idea before the learner has said a word."""
    return [{"id": p["id"], "label": p["label"], "verdict": "missing", "evidence": None} for p in topic["points"]]


def _progress(lesson: dict, gap) -> dict:
    now = lesson["now"]
    return {"lesson": lesson["id"], "results": now, "asked": gap["id"] if gap else None, "questions": len(lesson["asked"]),
            "came_across": rounds.came_across(now), "needed": rounds.needed(now),
            "open_mistakes": sum(r["verdict"] == "misconception" for r in now),
            "evidence_checked": bool(lesson.get("evidence_checked"))}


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
    assessment = judged(body.topic, words)
    results = assessment["results"]
    lesson = rounds.start(body.topic, body.creature, results, body.language or language.detect(words))
    lesson["mode"] = body.mode
    lesson["evidence_checked"] = bool(assessment.get("evidence_checked"))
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
def answer(body: Answer, request: Request = None):
    """Step 2, as often as needed: an answer, then the next question or the new situation."""
    lesson, topic = _lesson(body.lesson, request)
    words = _clean(body.words, 1)
    if not lesson["asked"]:
        raise HTTPException(409, "There is no question to answer.")
    asked = lesson["asked"][-1]
    mistakes = {r["id"]: r["evidence"] for r in lesson["now"] if r["verdict"] == "misconception"}
    result = engine.assess_answer(lesson["topic"], asked, lesson["question"], words, mistakes)

    lesson["now"] = rounds.merge(lesson["now"], result["results"])
    lesson["evidence_checked"] = bool(result.get("evidence_checked"))
    code = lesson["language"]  # one English answer does not switch the whole lesson to English
    got_it = any(r["id"] == asked and r["verdict"] == "correct" for r in result["results"])
    turn = len(lesson["asked"]) - 1
    reaction = "noted" if lesson["mode"] == "interview" else "got_it" if got_it else "stuck"
    gap, question = _next_question(lesson, topic)
    line = creatures.react(lesson["creature"], [reaction] if gap else [reaction, "lead"], code, turn, question)
    return {**_progress(lesson, gap), "line": line, "got_it": None if lesson["mode"] == "interview" else got_it,
            "situation": None if gap else creatures.situation(lesson["creature"], topic, code)}


@app.post("/api/hint")
def hint(body: LessonId, request: Request = None):
    """First a smaller question. The second time the idea itself, and the briefing says that it was a hint."""
    lesson, topic = _lesson(body.lesson, request)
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
def skip(body: Answer, request: Request = None):
    """The learner has had enough questions and wants the new situation now."""
    lesson, topic = _lesson(body.lesson, request)
    if lesson["asked"]:
        lesson["asked"].pop()  # that question was never answered
    line = creatures.react(lesson["creature"], ["lead"], lesson["language"])
    return {**_progress(lesson, None), "line": line,
            "situation": creatures.situation(lesson["creature"], topic, lesson["language"])}


# ---- Live calls ----

def _spend_live_call(sid: str) -> None:
    answer = limits.spend(sid, "live")
    if answer == "ok" and accounts.enabled():  # a live call goes to Sarvam too, so it also counts as one of today's calls
        answer = limits.spend(sid)
    if answer == "down":
        raise HTTPException(503, sarvam.LIMIT_MESSAGES["down"])
    if answer == "user":
        raise HTTPException(429, "You have reached your live-call limit for now. Talk in turns or type instead.")
    if answer == "day":
        raise HTTPException(429, "Wobble has had enough calls for one day. You can still talk in turns or type.")


@app.post("/api/live/start")
def live_start(body: LiveStart, request: Request):
    topic = engine.find_topic(body.topic)
    if topic is None:
        raise HTTPException(404, "That lesson is gone. Please build it again.")
    if not live.ready() or body.creature not in live.CREATURES:
        raise HTTPException(409, "Live calls are not set up yet. You can talk in turns instead.")
    sid = _session_sid(request)
    _spend_live_call(sid)
    lesson = rounds.start(body.topic, body.creature, _nothing(topic), body.language)
    lesson.update(live="ready", calls=1, sid=sid)
    return {**_progress(lesson, None), "seconds": live.SECONDS, "brief": live.brief(topic, body.language)}


@app.post("/api/live/again")
def live_again(body: LessonId, request: Request = None):
    """Sarvam ended the call, for example after a quiet moment. It goes on with what came across so far."""
    lesson, topic = _lesson(body.lesson, request)
    if lesson.get("live") != "used":
        raise HTTPException(409, "This call is over. Please start a new one.")
    if lesson["calls"] >= live.MOST_CALLS:
        raise HTTPException(429, "That was a long call. Try the real case now, or start a new call.")
    if accounts.enabled():
        _spend_live_call(_session_sid(request))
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
    session = getattr(request.state, "access_session", None)
    if not lesson or lesson.get("live") != "ready":
        raise HTTPException(403, "Please start the call again.")
    if _login_required() and lesson.get("sid") != (session["sid"] if session else None):
        raise HTTPException(403, "Please start a fresh call.")
    lesson["live"] = "used"
    return live.connect()


@app.post("/api/live/caption")
def live_caption(body: LiveWords, request: Request = None):
    _lesson(body.lesson, request)
    return {"text": live.in_english_letters(body.words[:1000])}


@app.post("/api/live/heard")
def live_heard(body: LiveWords, request: Request = None):
    """One turn of the learner. The conversation goes on while this is being judged."""
    lesson, _ = _lesson(body.lesson, request)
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
def live_end(body: LiveWords, request: Request = None):
    """After the call: which ideas the creature gave away, and a new situation without its help."""
    lesson, topic = _lesson(body.lesson, request)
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
def finish(body: LessonId, request: Request = None):
    """The learner stops here. They get the briefing without the new situation."""
    lesson, topic = _lesson(body.lesson, request)
    facts = engine.revision(lesson["topic"])
    return {"results": [], "line": None, "revision": {p["id"]: facts[p["id"]] for p in topic["points"]},
            **_summary(lesson)}


@app.post("/api/retry")
def retry(body: LessonId, request: Request = None):
    """Fix my wobbles: keep what already came across, and ask about the rest again."""
    old, topic = _lesson(body.lesson, request)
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
def apply(body: Answer, request: Request = None):
    """Step 3: the new situation. Now the learner may see the facts."""
    lesson, _ = _lesson(body.lesson, request)
    words = _clean(body.words, 3)
    assessment = engine.assess_scenario(lesson["topic"], words)
    results = assessment["results"]
    solved = all(r["verdict"] == "correct" for r in results)
    line = creatures.react(lesson["creature"], ["solved" if solved else "revise"], lesson["language"])
    return {"results": results, "evidence_checked": bool(assessment.get("evidence_checked")),
            "line": line, "revision": engine.revision(lesson["topic"]), **_summary(lesson)}


@app.get("/api/voice/{voice_id}")
def voice(voice_id: str, request: Request = None):
    audio = creatures.voice(voice_id)
    if audio is None:
        raise HTTPException(404, "That line is gone. Teach again to hear a new one.")
    _check_owner(request, creatures.owner_of(voice_id))
    return Response(audio, media_type="audio/mpeg", headers={"Cache-Control": "private, max-age=3600"})


# ---- Behavioural STAR Practice ----

@app.post("/api/behavioral/start")
def behavioral_start(body: BehavioralStart):
    try:
        return behavioral.start_session(
            question_id=body.question_id,
            custom_question=body.custom_question,
            category=body.category,
            title=body.title,
            role_context=body.role_context,
            code=body.language,
        )
    except ValueError as err:
        raise HTTPException(400, str(err)) from None


@app.post("/api/behavioral/answer")
def behavioral_answer(body: BehavioralAnswer, request: Request = None):
    sess = behavioral.find(body.session_id)
    if sess:
        _check_owner(request, sess.get("sid"))
    words = _clean(body.words, 3)
    res = behavioral.assess_answer(body.session_id, words)
    if res is None:
        raise HTTPException(404, "I lost track of this behavioural question. Please pick one again.")
    return res


# ---- Role PDF Study Guide ----

@app.post("/api/pdf/extract")
async def pdf_extract(request: Request):
    mime = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if mime != "application/pdf":
        raise HTTPException(415, "Please upload a PDF file (.pdf).")
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > pdf_prep.MAX_PDF_BYTES:
            raise HTTPException(413, "That PDF is too large. Keep it under 5 MB.")
    raw_bytes = bytes(raw)
    filename = request.headers.get("x-filename", "study-guide.pdf")

    if request.query_params.get("async") in ("1", "true"):
        try:
            # Parsing is slow, so on the event loop it would freeze every request, health checks too.
            await run_in_threadpool(pdf_prep.inspect_pdf, raw_bytes)
        except ValueError as err:
            raise HTTPException(400, str(err)) from None
        session = getattr(request.state, "access_session", None)
        sid = session["sid"] if session else ""
        task_id = pdf_prep.create_task(sid)

        def worker():
            with sarvam.for_session(sid):
                try:
                    res = pdf_prep.ingest_pdf(
                        raw_bytes,
                        filename,
                        on_progress=lambda stage, msg: pdf_prep.update_task(task_id, stage=stage, message=msg),
                    )
                    if pdf_prep.get_task(task_id, sid) is None:
                        pdf_prep._DOCS.pop(res["doc_id"], None)
                    else:
                        pdf_prep.update_task(task_id, status="done", stage="done", message="Ready!", result=res)
                except (SarvamError, ValueError) as err:
                    pdf_prep.update_task(task_id, status="error", stage="error", message=str(err), error=str(err))
                except Exception:
                    pdf_prep.update_task(
                        task_id, status="error", stage="error",
                        message="Could not finish reading that PDF.", error="Could not finish reading that PDF.",
                    )

        threading.Thread(target=worker, daemon=True).start()
        return {"task_id": task_id, "status": "running", "stage": "validated", "message": "Validated PDF in memory..."}

    try:
        return await run_in_threadpool(pdf_prep.ingest_pdf, raw_bytes, filename)
    except ValueError as err:
        raise HTTPException(400, str(err)) from None


@app.get("/api/pdf/progress/{task_id}")
def pdf_progress(task_id: str, request: Request):
    session = getattr(request.state, "access_session", None)
    sid = session["sid"] if session else ""
    task = pdf_prep.get_task(task_id, sid)
    if not task:
        raise HTTPException(404, "That PDF upload task expired. Please upload the PDF again.")
    return task


@app.post("/api/pdf/start")
def pdf_start(body: PdfTopicStart, request: Request = None):
    doc = pdf_prep.find_doc(body.doc_id)
    if doc is not None:
        _check_owner(request, doc.get("sid"))
    try:
        return pdf_prep.start_topic(body.doc_id, body.topic_id, body.language, body.question_id)
    except KeyError as err:
        raise HTTPException(404, str(err)) from None


# ---- Learn Something New ----

@app.post("/api/learn/shuffle")
def learn_shuffle(body: LearnShuffle):
    return learn.shuffle_concept(
        category=body.category,
        difficulty=body.difficulty,
        custom_topic=body.custom_topic,
        code=body.language,
        seen=body.seen,
        interests=body.interests,
        learner_name=body.learner_name,
        session_minutes=body.session_minutes,
        listen_only=body.listen_only,
    )


@app.post("/api/learn/respond")
def learn_respond(body: LearnRespond, request: Request = None):
    sess = learn.find(body.session_id)
    if sess:
        _check_owner(request, sess.get("sid"))
    words = body.words.strip()
    if not body.action:
        words = _clean(words, 1)
    res = learn.respond(body.session_id, words=words, action=body.action, code=body.language)
    if res is None:
        raise HTTPException(404, "That concept session expired. Shuffle a fresh concept to continue.")
    return res


@app.post("/api/learn/segment")
def learn_segment(body: LearnSegmentRequest, request: Request = None):
    sess = learn.find(body.session_id)
    if sess:
        _check_owner(request, sess.get("sid"))
    res = learn.segment(body.session_id, index=body.index, code=body.language, extend=body.extend)
    if res is None:
        raise HTTPException(404, "That segment is not available for this learning session.")
    return res


@app.post("/api/learn/related")
def learn_related(body: LearnRelatedRequest):
    return embeddings.recommend_concepts(
        concepts=learn.CONCEPTS,
        query_text=body.query,
        interests=body.interests,
        seen=body.seen,
        limit=body.limit,
    )


@app.post("/api/pdf/search")
def pdf_search(body: PdfSearchRequest, request: Request = None):
    doc = pdf_prep.find_doc(body.doc_id)
    if doc is None:
        raise HTTPException(404, "That PDF session expired. Please upload the PDF again.")
    _check_owner(request, doc.get("sid"))
    return embeddings.rank_pdf_chunks(
        chunks=pdf_prep.chunks_for_doc(doc),
        query=body.query,
        top_k=body.top_k,
    )


# ---- Interview in 15 minutes? (Quick Prep) & My Wobbles Revisit ----

@app.post("/api/quickprep/plan")
def quickprep_plan(body: QuickPrepPlanRequest, request: Request = None):
    if body.doc_id:
        doc = pdf_prep.find_doc(body.doc_id)
        if doc is not None:
            _check_owner(request, doc.get("sid"))
    try:
        return quickprep.create_plan(
            minutes=body.minutes,
            topic_id=body.topic_id,
            custom_topic=body.custom_topic,
            doc_id=body.doc_id,
            code=body.language,
        )
    except KeyError as err:
        raise HTTPException(404, str(err)) from None
    except ValueError as err:
        raise HTTPException(400, str(err)) from None


@app.post("/api/quickprep/assess")
def quickprep_assess(body: QuickPrepAssessRequest, request: Request = None):
    sess = quickprep.find(body.session_id)
    if sess:
        _check_owner(request, sess.get("sid"))
    words = _clean(body.words, 2)
    res = quickprep.assess_item(body.session_id, body.item_id, words)
    if res is None:
        raise HTTPException(404, "That Quick Prep session expired. Build a fresh revision plan.")
    return res


@app.post("/api/wobbles/revisit")
def wobbles_revisit(body: WobbleRevisitRequest):
    words = _clean(body.words, 2) if body.mode == "assess" else ""
    return quickprep.revisit_wobble(
        mode=body.mode,
        topic=body.topic,
        concept=body.concept,
        issue=body.issue,
        previous_question=body.previous_question,
        words=words,
        code=body.language,
    )


# ---- 5-Minute Interview Rehearsal ----

@app.post("/api/rehearsal/start")
def rehearsal_start(body: RehearsalStartRequest, request: Request = None):
    if body.doc_id:
        doc = pdf_prep.find_doc(body.doc_id)
        if doc is not None:
            _check_owner(request, doc.get("sid"))
    try:
        return rehearsal.start_rehearsal(
            source_kind=body.source_kind,
            topic_id=body.topic_id,
            custom_topic=body.custom_topic,
            hr_category=body.hr_category,
            question_id=body.question_id,
            doc_id=body.doc_id,
            code=body.language,
        )
    except KeyError as err:
        raise HTTPException(404, str(err)) from None
    except ValueError as err:
        raise HTTPException(400, str(err)) from None


@app.post("/api/rehearsal/answer")
def rehearsal_answer(body: RehearsalAnswerRequest, request: Request = None):
    sess = rehearsal.find(body.session_id)
    if sess:
        _check_owner(request, sess.get("sid"))
    words = _clean(body.words, 2)
    res = rehearsal.answer_step(body.session_id, body.item_id, words)
    if res is None:
        raise HTTPException(404, "That rehearsal session expired. Start a fresh 5-minute rehearsal.")
    return res


@app.post("/api/rehearsal/finish")
def rehearsal_finish(body: RehearsalFinishRequest, request: Request = None):
    sess = rehearsal.find(body.session_id)
    if sess:
        _check_owner(request, sess.get("sid"))
    res = rehearsal.finish_rehearsal(body.session_id)
    if res is None:
        raise HTTPException(404, "That rehearsal session expired. Start a fresh 5-minute rehearsal.")
    return res


# ---- Build my interview prep (JD -> Editable Study Guide) ----

@app.post("/api/jd-prep/parse-pdf")
async def jd_prep_parse_pdf(request: Request):
    mime = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if mime != "application/pdf":
        raise HTTPException(415, "Please upload a PDF file (.pdf).")
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > pdf_prep.MAX_PDF_BYTES:
            raise HTTPException(413, "That JD PDF is too large. Keep it under 5 MB.")
    raw_bytes = bytes(raw)
    filename = request.headers.get("x-filename", "job-description.pdf")
    try:
        return await run_in_threadpool(jd_prep.parse_jd_pdf, raw_bytes, filename)
    except ValueError as err:
        raise HTTPException(400, str(err)) from None


@app.post("/api/jd-prep/generate")
async def jd_prep_generate(body: JdPrepGenerateRequest, request: Request):
    if body.jd_doc_id:
        doc = jd_prep.find_jd_doc(body.jd_doc_id)
        if doc is None:
            raise HTTPException(404, "That uploaded JD PDF expired. Please upload it again.")
        _check_owner(request, doc.get("sid"))
    elif len((body.jd_text or "").strip().split()) < 10:
        raise HTTPException(400, "Paste at least a short job description (or upload a JD PDF) first.")

    if request.query_params.get("async") in ("1", "true"):
        sid = _session_sid(request)
        task_id = jd_prep.create_task(sid)

        def worker():
            with sarvam.for_session(sid):
                try:
                    res = jd_prep.generate_guide(
                        jd_text=body.jd_text,
                        jd_doc_id=body.jd_doc_id,
                        experience_level=body.experience_level,
                        prep_time=body.prep_time,
                        code=body.language,
                        on_progress=lambda stage, msg: jd_prep.update_task(task_id, stage=stage, message=msg),
                        task_id=task_id,
                    )
                    if jd_prep.is_cancelled(task_id):
                        jd_prep._GUIDES.pop(res["guide_id"], None)
                    else:
                        jd_prep.update_task(task_id, status="done", stage="done", message="Study guide ready!", result=res)
                except (SarvamError, ValueError, KeyError) as err:
                    if not jd_prep.is_cancelled(task_id):
                        jd_prep.update_task(task_id, status="error", stage="error", message=str(err), error=str(err))
                except Exception:
                    if not jd_prep.is_cancelled(task_id):
                        jd_prep.update_task(
                            task_id,
                            status="error",
                            stage="error",
                            message="Could not finish building that study guide.",
                            error="Could not finish building that study guide.",
                        )

        threading.Thread(target=worker, daemon=True).start()
        return {"task_id": task_id, "status": "running", "stage": "validating", "message": "Validating job description..."}

    try:
        return await run_in_threadpool(
            jd_prep.generate_guide,
            body.jd_text,
            body.jd_doc_id,
            body.experience_level,
            body.prep_time,
            body.language,
        )
    except KeyError as err:
        raise HTTPException(404, str(err)) from None
    except ValueError as err:
        raise HTTPException(400, str(err)) from None


@app.get("/api/jd-prep/progress/{task_id}")
def jd_prep_progress(task_id: str, request: Request):
    task = jd_prep.get_task(task_id, _session_sid(request))
    if not task:
        raise HTTPException(404, "That study guide task expired. Please try building it again.")
    return task


@app.post("/api/jd-prep/cancel/{task_id}")
def jd_prep_cancel(task_id: str, request: Request):
    ok = jd_prep.cancel_task(task_id, _session_sid(request))
    if not ok:
        raise HTTPException(404, "That study guide task is no longer running.")
    return {"ok": True, "task_id": task_id, "status": "cancelled"}


@app.post("/api/jd-prep/start")
def jd_prep_start(body: JdPrepStartRequest, request: Request = None):
    if body.guide_id:
        guide = jd_prep.find_guide(body.guide_id)
        if guide is not None:
            _check_owner(request, guide.get("sid"))
    try:
        return jd_prep.start_item(
            guide_id=body.guide_id,
            item_id=body.item_id,
            item_kind=body.item_kind,
            custom_title=body.custom_title,
            custom_prompt=body.custom_prompt,
            custom_context=body.custom_context,
            language=body.language,
        )
    except ValueError as err:
        raise HTTPException(400, str(err)) from None


# Keep this last, so it does not swallow the /api routes.
app.mount("/", StaticFiles(directory=STATIC, html=True), name="static")
