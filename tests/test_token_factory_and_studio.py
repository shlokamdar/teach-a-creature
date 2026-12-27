"""Offline regression tests for Token Factory (EmbeddingGemma 2) & Content Studio dubbing script."""
import io
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import access, embeddings, learn, pdf_prep, sarvam
from app.main import app
from scripts import dub_onboarding


class TokenFactoryAndStudioTests(unittest.TestCase):
    def setUp(self):
        embeddings._catalogue_vectors.clear()
        embeddings._cache_loaded = True

    def test_finance_interest_surfaces_compound_interest_with_embeddings(self):
        sample_concepts = [
            {"id": "c-fin", "title": "Compound Interest", "category": "finance", "category_label": "Finance", "hook": "Interest earns interest.", "explanation": "Growth compounds over time."},
            {"id": "c-psy", "title": "Cognitive Dissonance", "category": "psychology", "category_label": "Psychology", "hook": "Competing beliefs.", "explanation": "Discomfort when beliefs clash."},
            {"id": "c-psy2", "title": "Confirmation Bias", "category": "psychology", "category_label": "Psychology", "hook": "Favoring beliefs.", "explanation": "Seeking evidence that confirms existing views."},
        ]
        # Deterministic 3D orthogonal vectors: [finance, psychology, other]
        vec_map = {
            "Compound Interest": [0.98, 0.05, 0.02],
            "Cognitive Dissonance": [0.05, 0.96, 0.08],
            "Confirmation Bias": [0.04, 0.95, 0.12],
        }

        def fake_embed(inputs):
            out = []
            for text in inputs:
                low = text.lower()
                if "finance" in low or "interest" in low or "ચક્રવૃદ્ધિ" in low:
                    out.append([1.0, 0.0, 0.0])
                elif "dissonance" in low or "bias" in low or "psychology" in low:
                    out.append([0.0, 1.0, 0.0])
                else:
                    for title, v in vec_map.items():
                        if title.lower() in low:
                            out.append(v)
                            break
                    else:
                        out.append([0.0, 0.0, 1.0])
            return out

        with patch("app.embeddings.embed_texts", side_effect=fake_embed), \
             patch("app.embeddings._save_catalogue_cache"):
            fin = embeddings.recommend_concepts(sample_concepts, query_text="", interests=["finance"], limit=2)
            psy = embeddings.recommend_concepts(sample_concepts, query_text="Cognitive Dissonance", interests=["psychology"], limit=2)
            multi = embeddings.recommend_concepts(sample_concepts, query_text="ચક્રવૃદ્ધિ વ્યાજ", interests=[], limit=2)

        self.assertEqual(fin["provider"], "embeddinggemma-2")
        self.assertEqual(fin["items"][0]["title"], "Compound Interest")
        self.assertEqual(psy["items"][0]["title"], "Confirmation Bias")
        self.assertEqual(multi["items"][0]["title"], "Compound Interest")

    def test_embeddings_unavailable_falls_back_to_keyword_matching(self):
        sample_concepts = [
            {"id": "c-fin", "title": "Compound Interest", "category": "finance", "category_label": "Finance", "hook": "Interest grows.", "explanation": "Saving early helps."},
            {"id": "c-ast", "title": "Black Holes", "category": "astronomy", "category_label": "Astronomy", "hook": "Extreme gravity.", "explanation": "Even light cannot escape."},
        ]
        with patch("app.embeddings.embed_texts", side_effect=sarvam.SarvamError("API down")):
            res = embeddings.recommend_concepts(sample_concepts, query_text="interest", interests=["finance"], limit=2)
        self.assertEqual(res["provider"], "keyword_fallback")
        self.assertEqual(res["items"][0]["title"], "Compound Interest")

    def test_pdf_chunk_retrieval_preserves_page_citations(self):
        doc = {
            "full_text": (
                "[Page 1]\n# Overview\nThis role focuses on Python APIs and async queues.\n"
                "[Page 2]\n# Caching\nRedis TTL eviction prevents stale reads under burst load.\n"
            )
        }
        chunks = pdf_prep.chunks_for_doc(doc)
        self.assertEqual(len(chunks), 2)
        self.assertEqual(chunks[1]["page"], 2)
        self.assertEqual(chunks[1]["heading"], "Caching")

        with patch("app.embeddings.embed_texts", side_effect=sarvam.SarvamError("offline")):
            hits = embeddings.rank_pdf_chunks(chunks, "Redis cache TTL", top_k=1)
        self.assertEqual(hits["provider"], "keyword_fallback")
        self.assertEqual(hits["items"][0]["page"], 2)
        self.assertIn("Redis TTL", hits["items"][0]["excerpt"])

    def test_related_and_pdf_search_endpoints_require_access_code(self):
        client = TestClient(app)
        with patch.object(access, "is_required", return_value=True), \
             patch.object(access, "session_from_request", return_value=None):
            r1 = client.post("/api/learn/related", json={"query": "finance"})
            r2 = client.post("/api/pdf/search", json={"doc_id": "abc", "query": "redis"})
        self.assertEqual(r1.status_code, 401)
        self.assertEqual(r2.status_code, 401)

    def test_dub_onboarding_script_defaults_to_dry_run_without_paid_calls(self):
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = dub_onboarding.main(["--source", "demo-source.mp4"])
        self.assertEqual(code, 0)
        out = buf.getvalue()
        self.assertIn("DRY RUN", out)
        self.assertIn("preset_voice", out)
        self.assertIn("hi-IN", out)
        self.assertIn("gu-IN", out)


if __name__ == "__main__":
    unittest.main()
