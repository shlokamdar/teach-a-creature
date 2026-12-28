"""The host restarts the server when /healthz stops answering, so slow work must never block it."""
import asyncio
import os
import unittest
from unittest.mock import patch

from app import main, pdf_prep


class HealthUnderLoadTests(unittest.TestCase):
    def test_healthz_does_not_wait_for_a_worker_thread(self):
        self.assertTrue(asyncio.iscoroutinefunction(main.healthz))

    def test_pdf_is_not_parsed_on_the_event_loop(self):
        from fastapi.testclient import TestClient

        seen = {}

        def inspect(raw):
            try:
                asyncio.get_running_loop()
                seen["on_loop"] = True
            except RuntimeError:
                seen["on_loop"] = False
            raise ValueError("stop here")

        env = {"REQUIRE_ACCESS_CODE": "0", "ACCESS_CODE_HASHES": "", "ACCESS_CODES": ""}
        with patch.dict(os.environ, env), patch.object(pdf_prep, "inspect_pdf", inspect):
            reply = TestClient(main.app).post(
                "/api/pdf/extract?async=1", content=b"%PDF-", headers={"content-type": "application/pdf"})
        self.assertEqual(reply.status_code, 400)
        self.assertIs(seen["on_loop"], False)


if __name__ == "__main__":
    unittest.main()
