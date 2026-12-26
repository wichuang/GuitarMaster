import sys
import unittest
from pathlib import Path

from fastapi import HTTPException

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from main import AnalyzeUrlRequest, analyze_url, cache_stats, demo, health


class TestApiEndpoints(unittest.TestCase):
    def test_health_endpoint(self):
        res = health()
        self.assertEqual(res["status"], "ok")
        self.assertTrue(res["offlineReady"])
        self.assertEqual(res["defaultModel"], "gemini-4-hydrogen")
        self.assertIn("gemini-4-hydrogen", res["models"])

    def test_demo_endpoint(self):
        res = demo()
        self.assertEqual(res["sourceType"], "demo")
        self.assertGreater(len(res["chords"]), 0)
        self.assertGreater(len(res["notes"]), 0)

    def test_cache_stats_endpoint(self):
        res = cache_stats()
        self.assertIn("totalBytes", res)
        self.assertIn("totalMB", res)
        self.assertIn("maxMB", res)

    def test_analyze_url_rejects_empty_url(self):
        with self.assertRaises(HTTPException) as ctx:
            analyze_url(AnalyzeUrlRequest(url="   "))
        self.assertEqual(ctx.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()
