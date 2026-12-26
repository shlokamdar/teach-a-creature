"""Offline tests for the new Practice paths (Behavioural STAR, PDF role prep) and Learn Something New.

Run:  .venv\\Scripts\\python -m unittest tests.test_journeys
"""
import io
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import behavioral, learn, lessons, main, pdf_prep


def make_minimal_pdf(text: str) -> bytes:
    """Build a minimal valid text-based PDF in memory for testing without external files."""
    # Escape parentheses in PDF text operator
    safe = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT /F1 12 Tf 72 720 Td ({safe}) Tj ET".encode("latin-1", errors="ignore")
    objs = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
        f"4 0 obj\n<< /Length {len(stream)} >>\nstream\n".encode("ascii") + stream + b"\nendstream\nendobj\n",
        b"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    ]
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = []
    for obj in objs:
        offsets.append(out.tell())
        out.write(obj)
    xref_pos = out.tell()
    out.write(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets:
        out.write(f"{off:010d} 00000 n \n".encode("ascii"))
    out.write(f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
    return out.getvalue()


class BehavioralStarTests(unittest.TestCase):
    def setUp(self):
        self.web = TestClient(main.app)

    def test_bank_covers_all_seven_themes(self):
        bank = self.web.get("/api/content").json()["behavioral"]
        cats = {q["category"] for q in bank["questions"]}
        self.assertEqual(cats, {"introductions", "teamwork", "leadership", "conflict", "failures", "strengths", "situational"})

    def test_star_verifies_real_quotes_and_probes_missing_parts(self):
        started = self.web.post("/api/behavioral/start", json={"question_id": "conflict-disagree", "language": "en"}).json()
        self.assertEqual(len(started["star"]), 4)
        answer_text = "During our Q3 release, the API latency spiked. I profiled the queries myself and added an index."

        def fake_chat(system, user, schema, name, **_):
            return {
                "situation": {"verdict": "strong", "evidence": "During our Q3 release, the API latency spiked"},
                "task": {"verdict": "missing", "evidence": ""},
                "action": {"verdict": "strong", "evidence": "I profiled the queries myself and added an index"},
                # Fabricated quote must be caught and downgraded rather than shown as real!
                "result": {"verdict": "strong", "evidence": "Latency dropped by 80 percent"},
                "what_landed": "You clearly described the spike and your own debugging steps.",
                "constructive_gap": "You have not shared the measurable outcome yet.",
                "follow_up": "What happened after you added the index?",
                "tip": "End with one concrete result or lesson.",
            }

        with patch("app.sarvam.chat_json", side_effect=fake_chat):
            res = self.web.post("/api/behavioral/answer", json={"session_id": started["session_id"], "words": answer_text}).json()

        star = {s["id"]: s for s in res["star"]}
        self.assertEqual(star["situation"]["verdict"], "strong")
        self.assertEqual(star["action"]["verdict"], "strong")
        self.assertEqual(star["result"]["verdict"], "partial")
        self.assertIsNone(star["result"]["evidence"])
        self.assertFalse(res["all_strong"])
        self.assertIn("index", res["follow_up"])


class PdfPrepTests(unittest.TestCase):
    def setUp(self):
        self.web = TestClient(main.app)

    def test_rejects_non_pdf_and_invalid_magic_header(self):
        bad_mime = self.web.post("/api/pdf/extract", headers={"Content-Type": "text/plain"}, content=b"hello")
        self.assertEqual(bad_mime.status_code, 415)
        bad_magic = self.web.post("/api/pdf/extract", headers={"Content-Type": "application/pdf"}, content=b"not a pdf")
        self.assertEqual(bad_magic.status_code, 400)

    def test_extracts_topics_and_launches_grounded_session(self):
        pdf_bytes = make_minimal_pdf(
            "Backend Engineer Study Guide: Focus on PostgreSQL indexing, connection pooling, idempotent payment APIs, "
            "distributed caching, and handling production incidents calmly under pressure with clear stakeholder updates."
        )

        def fake_chat(system, user, schema, name, **_):
            if name == "pdf_topics":
                empty = {"title": "", "kind": "technical", "priority": "medium", "summary": "", "question_prompt": "", "excerpt": ""}
                return {
                    "valid": True,
                    "role_summary": "Backend Engineer interview prep",
                    "count": 2,
                    "t1": {"title": "PostgreSQL Indexing", "kind": "technical", "priority": "high",
                           "summary": "B-tree indexes and query plans.", "question_prompt": "",
                           "excerpt": "PostgreSQL indexing speeds up reads using B-tree indexes."},
                    "t2": {"title": "Handling Incidents", "kind": "behavioural", "priority": "medium",
                           "summary": "Communicating during production outages.",
                           "question_prompt": "Tell me about a time you handled a production outage.",
                           "excerpt": "Clear stakeholder updates during incidents."},
                    **{f"t{n}": empty for n in range(3, 9)},
                }
            if name == "lesson":
                ideas = {i: {"label": f"What is {i}?", "short": f"Idea {i}", "fact": f"{i} fact",
                             "misconception": f"{i} mistake", "probe": f"Why {i}?"}
                         for i in lessons.IDEAS + lessons.SITUATION}
                return {"suitable": True, "title": "PostgreSQL Indexing", "prompt": "Explain PostgreSQL indexing.",
                        "situation": "Queries are slow. What now?", **ideas}
            if name == "check":
                return {k: "true" if "fact" in user.splitlines()[int(k) - 1] else "false" for k in schema["properties"]}
            raise AssertionError(f"Unexpected schema {name}")

        with patch("app.sarvam.chat_json", side_effect=fake_chat):
            extracted = self.web.post(
                "/api/pdf/extract",
                headers={"Content-Type": "application/pdf", "X-Filename": "backend-guide.pdf"},
                content=pdf_bytes,
            )
            self.assertEqual(extracted.status_code, 200)
            body = extracted.json()
            self.assertEqual(len(body["topics"]), 2)
            self.assertEqual(body["filename"], "backend-guide.pdf")

            tech = self.web.post("/api/pdf/start", json={"doc_id": body["doc_id"], "topic_id": "t1", "language": "en"})
            self.assertEqual(tech.status_code, 200)
            self.assertEqual(tech.json()["kind"], "technical")
            self.assertIn("points", tech.json()["topic"])

            beh = self.web.post("/api/pdf/start", json={"doc_id": body["doc_id"], "topic_id": "t2", "language": "en"})
            self.assertEqual(beh.status_code, 200)
            self.assertEqual(beh.json()["kind"], "behavioural")
            self.assertIn("session_id", beh.json()["session"])


class LearnModeTests(unittest.TestCase):
    def setUp(self):
        self.web = TestClient(main.app)

    def test_shuffle_avoids_seen_concepts_and_handles_dialogue(self):
        seen = [c["title"] for c in learn.CONCEPTS if c["category"] == "tech" and c["difficulty"] == "beginner"][:-1]

        def fake_chat(system, user, schema, name, **_):
            if name == "learn_concept":
                return {
                    "title": "Database Indexing",
                    "category_label": "Tech & Systems",
                    "hook": "Ever wondered how a database finds one row in a million?",
                    "explanation": "An index keeps a sorted lookup map alongside the table.",
                    "analogy": "Like an index at the back of a thick cookbook.",
                    "example": "Searching by user email takes milliseconds instead of scanning every row.",
                    "spoken_lesson": "Think of a database index like the index at the back of a cookbook.",
                    "application_question": "If you add indexes to every single column, what slows down?",
                    "key_takeaway": "Indexes speed up reads at the cost of extra work on writes.",
                }
            if name == "learn_respond":
                return {"intent": "ready_for_check", "reply": "Great, let us test that idea!", "move_to_question": True}
            if name == "learn_check":
                return {"outcome": "clicked", "reply": "Spot on! Writes have to update every index too."}
            raise AssertionError(name)

        with patch("app.sarvam.chat_json", side_effect=fake_chat):
            shuffled = self.web.post("/api/learn/shuffle", json={
                "category": "tech", "difficulty": "beginner", "language": "en", "seen": seen,
            }).json()
            self.assertEqual(shuffled["stage"], "lesson")
            self.assertTrue(shuffled["line"]["voice"])

            moved = self.web.post("/api/learn/respond", json={
                "session_id": shuffled["session_id"], "words": "Okay, got it",
            }).json()
            self.assertEqual(moved["stage"], "question")

            checked = self.web.post("/api/learn/respond", json={
                "session_id": shuffled["session_id"], "words": "Inserts and updates get slower.",
            }).json()
            self.assertEqual(checked["stage"], "completed")
            self.assertTrue(checked["passed"])


if __name__ == "__main__":
    unittest.main()
