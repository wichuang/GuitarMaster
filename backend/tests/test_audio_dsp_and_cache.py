import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from audio_dsp import (
    cleanup_media_cache,
    extract_youtube_id,
    get_media_cache_stats,
    is_facebook_url,
    is_youtube_url,
    normalize_youtube_url,
)


class TestAudioDspAndCache(unittest.TestCase):
    def test_youtube_url_parsing(self):
        self.assertEqual(extract_youtube_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ")
        self.assertEqual(extract_youtube_id("https://youtu.be/dQw4w9WgXcQ?t=10"), "dQw4w9WgXcQ")
        self.assertEqual(extract_youtube_id("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ")
        self.assertEqual(extract_youtube_id("https://www.youtube.com/embed/dQw4w9WgXcQ"), "dQw4w9WgXcQ")
        self.assertTrue(is_youtube_url("https://youtu.be/dQw4w9WgXcQ"))
        self.assertFalse(is_youtube_url("https://example.com/video.mp4"))
        self.assertEqual(normalize_youtube_url("dQw4w9WgXcQ"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ")

    def test_facebook_url_detection(self):
        self.assertTrue(is_facebook_url("https://www.facebook.com/watch/?v=123456"))
        self.assertTrue(is_facebook_url("https://fb.watch/abc123/"))
        self.assertFalse(is_facebook_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ"))

    def test_cache_lru_cleanup_and_protection(self):
        with tempfile.TemporaryDirectory(prefix="ainotes_cache_test_") as tmp:
            cache_dir = Path(tmp)
            stems_dir = cache_dir / "stems"
            stems_dir.mkdir()

            old_file = cache_dir / "old_video.mp4"
            mid_stem = stems_dir / "demucs_old"
            mid_stem.mkdir()
            new_file = cache_dir / "new_video.mp4"

            old_file.write_bytes(b"a" * 5000)
            (mid_stem / "guitar_target.wav").write_bytes(b"b" * 5000)
            new_file.write_bytes(b"c" * 5000)

            now = time.time()
            os.utime(old_file, (now - 300, now - 300))
            os.utime(mid_stem, (now - 200, now - 200))
            os.utime(new_file, (now - 10, now - 10))

            stats_before = get_media_cache_stats(cache_dir)
            self.assertEqual(stats_before["totalBytes"], 15000)
            self.assertEqual(stats_before["fileCount"], 2)
            self.assertEqual(stats_before["stemDirCount"], 1)

            # 限制容量 9000 bytes，應先刪最舊的 old_video.mp4 與 demucs_old，保留受保護的 new_video.mp4
            res = cleanup_media_cache(
                cache_dir=cache_dir,
                max_bytes=9000,
                max_age_days=30,
                protect_paths=[new_file],
            )
            self.assertEqual(res["removedCount"], 2)
            self.assertFalse(old_file.exists())
            self.assertFalse(mid_stem.exists())
            self.assertTrue(new_file.exists())
            self.assertEqual(res["totalBytes"], 5000)

    def test_cache_clear_all(self):
        with tempfile.TemporaryDirectory(prefix="ainotes_cache_clear_") as tmp:
            cache_dir = Path(tmp)
            f1 = cache_dir / "a.mp4"
            f2 = cache_dir / "b.m4a"
            f1.write_bytes(b"1" * 1024)
            f2.write_bytes(b"2" * 2048)

            res = cleanup_media_cache(cache_dir=cache_dir, clear_all=True)
            self.assertEqual(res["removedCount"], 2)
            self.assertEqual(res["totalBytes"], 0)


if __name__ == "__main__":
    unittest.main()
