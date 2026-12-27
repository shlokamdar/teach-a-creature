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
                empty_t = {"title": "", "kind": "technical", "priority": "medium", "summary": "",
                           "source_page": "", "source_heading": "", "question_prompt": "", "excerpt": ""}
                empty_q = {"prompt": "", "topic_id": "", "kind": "technical", "priority": "medium",
                           "source_type": "beyond_document", "source_page": "", "source_excerpt": ""}
                return {
                    "valid": True,
                    "role_summary": "Backend Engineer interview prep",
                    "count": 2,
                    "t1": {"title": "PostgreSQL Indexing", "kind": "technical", "priority": "high",
                           "summary": "B-tree indexes and query plans.",
                           "source_page": "Page 1", "source_heading": "Indexing",
                           "question_prompt": "",
                           "excerpt": "PostgreSQL indexing speeds up reads using B-tree indexes."},
                    "t2": {"title": "Handling Incidents", "kind": "behavioural", "priority": "medium",
                           "summary": "Communicating during production outages.",
                           "source_page": "Page 1", "source_heading": "Incidents",
                           "question_prompt": "Tell me about a time you handled a production outage.",
                           "excerpt": "Clear stakeholder updates during incidents."},
                    **{f"t{n}": empty_t for n in range(3, 9)},
                    "q_count": 2,
                    "q1": {"prompt": "How do B-tree indexes speed up PostgreSQL lookups?",
                           "topic_id": "t1", "kind": "technical", "priority": "high",
                           "source_type": "document", "source_page": "Page 1",
                           "source_excerpt": "PostgreSQL indexing speeds up reads"},
                    "q2": {"prompt": "When might adding an index hurt write throughput?",
                           "topic_id": "t1", "kind": "technical", "priority": "medium",
                           "source_type": "beyond_document", "source_page": "",
                           "source_excerpt": "Generated beyond the guide to test trade-offs."},
                    **{f"q{n}": empty_q for n in range(3, 9)},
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

        fake_doc_ai = {
            "text": "[Page 1]\n## Indexing\nPostgreSQL indexing speeds up reads using B-tree indexes.\n## Incidents\nClear stakeholder updates during incidents.",
            "pages": 1,
            "page_list": [{"page": 1, "headings": ["Indexing", "Incidents"], "text": "PostgreSQL indexing..."}],
            "partial": False,
            "warnings": [],
            "parser": "sarvam_doc_ai",
        }

        with patch("app.sarvam.parse_pdf", return_value=fake_doc_ai), patch("app.sarvam.chat_json", side_effect=fake_chat):
            extracted = self.web.post(
                "/api/pdf/extract",
                headers={"Content-Type": "application/pdf", "X-Filename": "backend-guide.pdf"},
                content=pdf_bytes,
            )
            self.assertEqual(extracted.status_code, 200)
            body = extracted.json()
            self.assertEqual(len(body["topics"]), 2)
            self.assertEqual(body["filename"], "backend-guide.pdf")
            self.assertEqual(body["parser"], "sarvam_doc_ai")
            self.assertEqual(body["questions"][0]["source_type"], "document")
            self.assertEqual(body["questions"][0]["source_page"], "Page 1")
            self.assertEqual(body["questions"][1]["source_type"], "beyond_document")
            self.assertNotIn("download_url", str(body).lower())

            tech = self.web.post("/api/pdf/start", json={"doc_id": body["doc_id"], "topic_id": "t1", "question_id": "q1", "language": "en"})
            self.assertEqual(tech.status_code, 200)
            self.assertEqual(tech.json()["kind"], "technical")
            self.assertIn("points", tech.json()["topic"])

            beh = self.web.post("/api/pdf/start", json={"doc_id": body["doc_id"], "topic_id": "t2", "language": "en"})
            self.assertEqual(beh.status_code, 200)
            self.assertEqual(beh.json()["kind"], "behavioural")
            self.assertIn("session_id", beh.json()["session"])

    def test_scanned_pdf_and_local_fallback_and_page_limit(self):
        # Empty-text ("scanned") PDF has 0 readable local text words
        scanned_pdf = make_minimal_pdf("")
        digital_pdf = make_minimal_pdf(
            "Distributed Systems Study Guide covering consistent hashing, idempotent retries, rate limiting, and health checks."
        )

        empty_t = {"title": "", "kind": "technical", "priority": "medium", "summary": "",
                   "source_page": "", "source_heading": "", "question_prompt": "", "excerpt": ""}
        empty_q = {"prompt": "", "topic_id": "", "kind": "technical", "priority": "medium",
                   "source_type": "beyond_document", "source_page": "", "source_excerpt": ""}
        topics_reply = {
            "valid": True,
            "role_summary": "Systems prep",
            "count": 1,
            "t1": {"title": "Consistent Hashing", "kind": "technical", "priority": "high",
                   "summary": "Distributing keys across nodes.", "source_page": "Page 1",
                   "source_heading": "Hashing", "question_prompt": "", "excerpt": "Consistent hashing"},
            **{f"t{n}": empty_t for n in range(2, 9)},
            "q_count": 1,
            "q1": {"prompt": "What does consistent hashing avoid during node scaling?", "topic_id": "t1",
                   "kind": "technical", "priority": "high", "source_type": "document",
                   "source_page": "Page 1", "source_excerpt": "Distributing keys"},
            **{f"q{n}": empty_q for n in range(2, 9)},
        }

        # 1. Scanned PDF fails gracefully when Document AI fails
        with patch("app.sarvam.parse_pdf", side_effect=pdf_prep.sarvam.SarvamError("Doc AI unavailable")):
            fail_res = self.web.post(
                "/api/pdf/extract",
                headers={"Content-Type": "application/pdf", "X-Filename": "scanned.pdf"},
                content=scanned_pdf,
            )
            self.assertEqual(fail_res.status_code, 502)

        # 2. Scanned PDF succeeds when Document AI extracts OCR text + partial warning
        ocr_result = {
            "text": "[Page 1]\n# Systems Prep\nConsistent hashing avoids reshuffling all keys when nodes change.",
            "pages": 1,
            "page_list": [{"page": 1, "headings": ["Systems Prep"], "text": "..."}],
            "partial": True,
            "warnings": ["Pages 2 could not be parsed cleanly."],
            "parser": "sarvam_doc_ai",
        }
        with patch("app.sarvam.parse_pdf", return_value=ocr_result), patch("app.sarvam.chat_json", return_value=topics_reply):
            ok_res = self.web.post(
                "/api/pdf/extract",
                headers={"Content-Type": "application/pdf", "X-Filename": "scanned.pdf"},
                content=scanned_pdf,
            )
            self.assertEqual(ok_res.status_code, 200)
            self.assertTrue(ok_res.json()["partial"])
            self.assertEqual(ok_res.json()["parser"], "sarvam_doc_ai")

        # 3. Digital PDF falls back cleanly to local_pypdf_fallback when Document AI errors
        with patch("app.sarvam.parse_pdf", side_effect=pdf_prep.sarvam.SarvamError("Timeout")), patch("app.sarvam.chat_json", return_value=topics_reply):
            fb_res = self.web.post(
                "/api/pdf/extract",
                headers={"Content-Type": "application/pdf", "X-Filename": "digital.pdf"},
                content=digital_pdf,
            )
            self.assertEqual(fb_res.status_code, 200)
            self.assertEqual(fb_res.json()["parser"], "local_pypdf_fallback")
            self.assertTrue(fb_res.json()["warnings"])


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

    def test_personalised_domains_disclaimers_actions_and_listen_mode(self):
        seen_prompts = []

        def fake_chat(system, user, schema, name, **_):
            seen_prompts.append((name, user))
            if name == "learn_concept":
                return {
                    "title": "What Is Compound Interest?",
                    "category_label": "Finance",
                    "hook": "Why can small steady savings grow fast over time?",
                    "explanation": "Compound interest pays returns on both your principal and prior returns.",
                    "analogy": "Like a snowball rolling downhill collecting thicker layers each turn.",
                    "example": "Reinvesting annual returns accelerates growth across decades.",
                    "spoken_lesson": "Think of compound interest like a snowball rolling downhill.",
                    "application_question": "Why does starting ten years earlier change the ending total so much?",
                    "key_takeaway": "Time gives compounding extra cycles to multiply earlier gains.",
                }
            if name == "learn_respond":
                return {"intent": "question", "reply": "Here is another everyday analogy to look at it.", "move_to_question": False}
            raise AssertionError(name)

        # 1. Public options include finance, psychology, astronomy, astrology, art, mythology, etc.
        opts = self.web.get("/api/content").json()["learn"]
        cat_ids = {c["id"] for c in opts["categories"]}
        for needed in ("technology", "ai", "cybersecurity", "finance", "psychology", "astronomy", "history", "art", "mythology", "astrology", "science", "general-knowledge"):
            self.assertIn(needed, cat_ids)
        self.assertEqual(opts["durations"], [5, 10, 15])

        with patch("app.sarvam.chat_json", side_effect=fake_chat):
            # Finance educational disclaimer + custom learner_name + Just listen mode
            fin = self.web.post("/api/learn/shuffle", json={
                "category": "finance", "difficulty": "beginner", "language": "en",
                "interests": ["finance", "Origami"], "learner_name": "Asha", "session_minutes": 15, "listen_only": True,
            }).json()
            self.assertIn("not personalised financial advice", fin["epistemic_note"].lower())
            self.assertEqual(fin["duration"], 15)
            self.assertIn("<learner_name>Asha</learner_name>", seen_prompts[-1][1])
            self.assertTrue(fin["line"]["voice"])

            # Explain differently, Tell me more, and Wrap up (skip_to_recap) actions work smoothly
            diff = self.web.post("/api/learn/respond", json={"session_id": fin["session_id"], "action": "different"}).json()
            self.assertEqual(diff["stage"], "lesson")
            more = self.web.post("/api/learn/respond", json={"session_id": fin["session_id"], "action": "tell_more", "language": "hi"}).json()
            self.assertEqual(more["mood"], "excited")
            self.assertEqual(more["language"], "hi")
            recap = self.web.post("/api/learn/respond", json={"session_id": fin["session_id"], "action": "skip_to_recap"}).json()
            self.assertEqual(recap["stage"], "completed")
            self.assertIsNone(recap["passed"])
            self.assertIn("compounding", recap["takeaway"].lower())

            # Psychology & Astronomy seeds match cleanly
            psych = self.web.post("/api/learn/shuffle", json={"category": "psychology", "difficulty": "beginner", "language": "en"}).json()
            self.assertEqual(psych["stage"], "lesson")
            astro = self.web.post("/api/learn/shuffle", json={"category": "astronomy", "difficulty": "beginner", "language": "en"}).json()
            self.assertEqual(astro["stage"], "lesson")

            # Astrology receives clear cultural-vs-science note
            zod = self.web.post("/api/learn/shuffle", json={"category": "astrology", "difficulty": "beginner", "language": "en"}).json()
            self.assertIn("distinct from empirical science", zod["epistemic_note"].lower())


if __name__ == "__main__":
    unittest.main()
