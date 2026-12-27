"""Token Factory semantic embeddings client using Sarvam's EmbeddingGemma 2 (`embeddinggemma-2`).

Calls `POST https://api.sarvam.ai/v2/embeddings` with OpenAI-compatible payloads.
Vectors are 768-dim unit-length floats (dot product == cosine similarity).

Security & privacy rules:
- Public concept catalogue vectors may be cached on disk (`content/learn_embeddings_cache.json`).
- User PDF chunk vectors live strictly in memory per session and are never persisted to disk.
- Used strictly for retrieval & recommendation — NEVER as proof that a learner's answer is correct.
- Falls back cleanly to keyword/category overlap if the API key is missing or `/v2/embeddings` fails.
"""
import json
import math
import os
import re
import urllib.error
import urllib.request
from pathlib import Path

from app import limits, sarvam

EMBED_MODEL = "embeddinggemma-2"
EMBED_URL = "https://api.sarvam.ai/v2/embeddings"
CACHE_PATH = Path(__file__).resolve().parent.parent / "content" / "learn_embeddings_cache.json"
TIMEOUT_SECONDS = 15
MAX_BATCH = 24

_STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "do", "for", "from", "how",
    "in", "is", "it", "of", "on", "or", "that", "the", "this", "to", "what", "why", "with",
}

_catalogue_vectors: dict[str, list[float]] = {}
_cache_loaded = False


def _dot(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    return sum(x * y for x, y in zip(a, b))


def _normalize_vec(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(x * x for x in vec))
    if norm <= 0:
        return vec
    return [x / norm for x in vec]


def _tokens(text: str) -> set[str]:
    words = re.findall(r"[a-z0-9\u0900-\u0d7f]+", (text or "").lower())
    return {w for w in words if len(w) > 1 and w not in _STOPWORDS}


def _load_catalogue_cache() -> dict[str, list[float]]:
    global _cache_loaded
    if _cache_loaded:
        return _catalogue_vectors
    _cache_loaded = True
    try:
        if CACHE_PATH.exists():
            raw = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
            if isinstance(raw, dict) and raw.get("model") == EMBED_MODEL:
                vecs = raw.get("vectors")
                if isinstance(vecs, dict):
                    _catalogue_vectors.update(vecs)
    except Exception:
        pass
    return _catalogue_vectors


def _save_catalogue_cache() -> None:
    try:
        CACHE_PATH.write_text(
            json.dumps({"model": EMBED_MODEL, "vectors": _catalogue_vectors}),
            encoding="utf-8",
        )
    except Exception:
        pass


def embed_texts(inputs: list[str]) -> list[list[float]]:
    """Call POST /v2/embeddings with model='embeddinggemma-2' and return normalized float vectors."""
    if not inputs:
        return []
    key = (os.getenv("SARVAM_API_KEY") or "").strip()
    if not key or key == "offline-audit":
        raise sarvam.SarvamError("Embeddings API key is not configured.")

    sid = sarvam.current_session_id()
    if not limits.call_allowed() or (sid and not limits.session_call_allowed(sid)):
        raise sarvam.SarvamError("Embedding quota reached for this session.")

    vectors: list[list[float]] = []
    for i in range(0, len(inputs), MAX_BATCH):
        batch = [str(item)[:1800] for item in inputs[i : i + MAX_BATCH]]
        payload = json.dumps({"model": EMBED_MODEL, "input": batch}).encode("utf-8")
        req = urllib.request.Request(
            EMBED_URL,
            data=payload,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {key}",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as resp:
                body = json.loads(resp.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as err:
            raise sarvam.SarvamError(f"Embeddings request unavailable: {type(err).__name__}") from None

        data = sorted(body.get("data") or [], key=lambda item: item.get("index", 0))
        if len(data) != len(batch):
            raise sarvam.SarvamError("Embeddings response was incomplete.")
        for item in data:
            emb = item.get("embedding")
            if not isinstance(emb, list) or not emb:
                raise sarvam.SarvamError("Embeddings vector missing from response.")
            vectors.append(_normalize_vec([float(x) for x in emb]))
    return vectors


def _concept_doc_text(concept: dict) -> str:
    tags = ", ".join(concept.get("tags") or [])
    desc = " ".join(filter(None, [
        concept.get("category_label", ""),
        concept.get("hook", ""),
        concept.get("explanation", ""),
        tags,
    ]))
    return f"title: {concept.get('title', 'none')} | text: {desc}"


def _ensure_catalogue_vectors(concepts: list[dict]) -> dict[str, list[float]]:
    cache = _load_catalogue_cache()
    missing = [c for c in concepts if c.get("id") and c["id"] not in cache]
    if missing:
        docs = [_concept_doc_text(c) for c in missing]
        vecs = embed_texts(docs)
        for c, v in zip(missing, vecs):
            cache[c["id"]] = v
        _save_catalogue_cache()
    return cache


def _keyword_score(concept: dict, query_text: str, interests: list[str]) -> float:
    q_toks = _tokens(query_text)
    i_toks = _tokens(" ".join(interests or []))
    c_blob = " ".join([
        concept.get("title", ""),
        concept.get("category", ""),
        concept.get("category_label", ""),
        concept.get("hook", ""),
        concept.get("explanation", ""),
        " ".join(concept.get("tags") or []),
    ])
    c_toks = _tokens(c_blob)
    score = float(len(q_toks & c_toks)) * 2.0 + float(len(i_toks & c_toks)) * 1.5
    cat = (concept.get("category") or "").lower()
    if any(cat and cat in (i or "").lower() for i in (interests or [])):
        score += 2.5
    return score


def recommend_concepts(
    concepts: list[dict],
    query_text: str = "",
    interests: list[str] | None = None,
    seen: list[str] | None = None,
    limit: int = 4,
) -> dict:
    """Return related concept recommendations via EmbeddingGemma 2, falling back to keyword overlap."""
    interests = [str(i).strip() for i in (interests or []) if str(i).strip()]
    seen_low = {str(s).strip().lower() for s in (seen or []) if str(s).strip()}
    q_clean = " ".join(filter(None, [query_text.strip(), ", ".join(interests)])).strip()

    candidates = [
        c for c in concepts
        if c.get("title", "").strip().lower() not in seen_low
        and c.get("title", "").strip().lower() != query_text.strip().lower()
    ]
    if not candidates:
        candidates = list(concepts)

    provider = "keyword_fallback"
    scored: list[tuple[float, dict]] = []
    if q_clean:
        try:
            q_vec = embed_texts([f"task: search result | query: {q_clean}"])[0]
            cat_vecs = _ensure_catalogue_vectors(candidates)
            for c in candidates:
                sim = _dot(q_vec, cat_vecs.get(c["id"], []))
                scored.append((sim, c))
            provider = EMBED_MODEL
        except Exception:
            scored = [(_keyword_score(c, query_text, interests), c) for c in candidates]
    else:
        scored = [(_keyword_score(c, query_text, interests), c) for c in candidates]

    scored.sort(key=lambda pair: pair[0], reverse=True)
    items = [
        {
            "id": c["id"],
            "title": c["title"],
            "category": c.get("category", ""),
            "category_label": c.get("category_label", ""),
            "difficulty": c.get("difficulty", "beginner"),
            "score": round(score, 4),
        }
        for score, c in scored[: max(1, min(8, int(limit or 4)))]
    ]
    return {"items": items, "provider": provider, "model": EMBED_MODEL if provider == EMBED_MODEL else ""}


def rank_pdf_chunks(chunks: list[dict], query: str, top_k: int = 3) -> dict:
    """Retrieve the most relevant PDF chunks while preserving exact page numbers & citations.

    Chunk vectors are computed strictly in memory and never persisted to disk.
    """
    q = (query or "").strip()
    if not chunks or not q:
        return {"items": [], "provider": "keyword_fallback", "model": ""}

    provider = "keyword_fallback"
    scored: list[tuple[float, dict]] = []
    try:
        docs = [f"title: Page {c.get('page', '?')} {c.get('heading', '')} | text: {c.get('text', '')}" for c in chunks]
        vecs = embed_texts([f"task: search result | query: {q}", *docs])
        q_vec, doc_vecs = vecs[0], vecs[1:]
        for c, dv in zip(chunks, doc_vecs):
            scored.append((_dot(q_vec, dv), c))
        provider = EMBED_MODEL
    except Exception:
        q_toks = _tokens(q)
        for c in chunks:
            c_toks = _tokens(f"{c.get('heading', '')} {c.get('text', '')}")
            scored.append((float(len(q_toks & c_toks)), c))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    items = [
        {
            "page": c.get("page"),
            "heading": c.get("heading", ""),
            "excerpt": (c.get("text") or "")[:400],
            "score": round(score, 4),
        }
        for score, c in scored[: max(1, min(6, int(top_k or 3)))]
    ]
    return {"items": items, "provider": provider, "model": EMBED_MODEL if provider == EMBED_MODEL else ""}
