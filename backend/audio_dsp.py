"""
影片連結解析與音訊擷取工具 (YouTube / Facebook / 本地檔案)
- 解析 YouTube ID（支援 watch?v=, youtu.be/, shorts/, embed/）
- 支援 yt-dlp 下載影片/音訊（Facebook 公開影片、YouTube 或其他支援網址）
- 使用 ffmpeg 取得影片時長與提取 MP3 音訊
"""

from __future__ import annotations
import json
import logging
import os
import re
import shutil
import subprocess
import time
import uuid
from pathlib import Path
from typing import Iterable, List, Optional, Tuple

logger = logging.getLogger("ainotes.media")

MEDIA_DIR = Path(__file__).parent / "media_cache"
MEDIA_DIR.mkdir(parents=True, exist_ok=True)


def _get_cache_max_bytes() -> int:
    try:
        mb = float(os.getenv("AINOTES_CACHE_MAX_MB", "1024"))
    except ValueError:
        mb = 1024.0
    return max(64, int(mb)) * 1024 * 1024


def _get_cache_max_age_days() -> float:
    try:
        return max(0.0, float(os.getenv("AINOTES_CACHE_MAX_AGE_DAYS", "7")))
    except ValueError:
        return 7.0


def _entry_size(path: Path) -> int:
    if path.is_file():
        try:
            return path.stat().st_size
        except OSError:
            return 0
    total = 0
    if path.is_dir():
        for p in path.rglob("*"):
            if p.is_file():
                try:
                    total += p.stat().st_size
                except OSError:
                    pass
    return total


def _list_cache_entries(cache_dir: Path) -> List[Path]:
    """列出可清理的快取項目：根目錄媒體檔與 stems/ 下的獨立分離目錄。"""
    entries: List[Path] = []
    if not cache_dir.exists():
        return entries
    stems_dir = cache_dir / "stems"
    for item in cache_dir.iterdir():
        if item.name == "stems" and item.is_dir():
            for sub in stems_dir.iterdir():
                entries.append(sub)
        else:
            entries.append(item)
    return entries


def get_media_cache_stats(cache_dir: Path = MEDIA_DIR) -> dict:
    """回傳目前媒體快取的磁碟使用統計。"""
    entries = _list_cache_entries(cache_dir)
    total_bytes = 0
    file_count = 0
    stem_dir_count = 0
    stems_dir = cache_dir / "stems"
    for entry in entries:
        total_bytes += _entry_size(entry)
        if entry.parent == stems_dir and entry.is_dir():
            stem_dir_count += 1
        else:
            file_count += 1
    return {
        "totalBytes": total_bytes,
        "totalMB": round(total_bytes / (1024 * 1024), 2),
        "fileCount": file_count,
        "stemDirCount": stem_dir_count,
        "maxMB": round(_get_cache_max_bytes() / (1024 * 1024), 1),
        "maxAgeDays": _get_cache_max_age_days(),
    }


def cleanup_media_cache(
    cache_dir: Path = MEDIA_DIR,
    max_bytes: Optional[int] = None,
    max_age_days: Optional[float] = None,
    protect_paths: Optional[Iterable[Path]] = None,
    clear_all: bool = False,
) -> dict:
    """
    清理過期或超出容量上限的媒體快取（採最舊優先 LRU 策略）。
    - protect_paths 中的檔案／目錄會跳過不刪。
    """
    limit_bytes = _get_cache_max_bytes() if max_bytes is None else max(0, int(max_bytes))
    age_days = _get_cache_max_age_days() if max_age_days is None else max(0.0, float(max_age_days))
    protected = {p.resolve() for p in (protect_paths or []) if p is not None}

    entries_meta: List[Tuple[float, int, Path]] = []
    for entry in _list_cache_entries(cache_dir):
        try:
            resolved = entry.resolve()
        except OSError:
            continue
        if resolved in protected:
            continue
        try:
            mtime = entry.stat().st_mtime
        except OSError:
            continue
        size = _entry_size(entry)
        entries_meta.append((mtime, size, entry))

    # 由最舊到最新排序
    entries_meta.sort(key=lambda x: x[0])

    removed_count = 0
    freed_bytes = 0
    now = time.time()
    cutoff = now - age_days * 86400.0 if age_days > 0 else 0.0

    def _delete_entry(path: Path) -> bool:
        try:
            if path.is_dir():
                shutil.rmtree(path, ignore_errors=False)
            else:
                path.unlink(missing_ok=True)
            return True
        except OSError as exc:
            logger.warning("Failed to remove cache entry %s: %s", path, exc)
            return False

    remaining: List[Tuple[float, int, Path]] = []
    for mtime, size, entry in entries_meta:
        should_remove = clear_all or (cutoff > 0 and mtime < cutoff)
        if should_remove:
            if _delete_entry(entry):
                removed_count += 1
                freed_bytes += size
        else:
            remaining.append((mtime, size, entry))

    if not clear_all:
        # 加上受保護項目的容量，避免誤算總量
        protected_bytes = sum(_entry_size(p) for p in protected if p.exists())
        total_bytes = protected_bytes + sum(size for _, size, _ in remaining)
        for mtime, size, entry in remaining:
            if total_bytes <= limit_bytes:
                break
            if _delete_entry(entry):
                removed_count += 1
                freed_bytes += size
                total_bytes -= size

    if removed_count > 0:
        logger.info(
            "Media cache cleanup removed %d item(s), freed %.2f MB",
            removed_count,
            freed_bytes / (1024 * 1024),
        )

    stats = get_media_cache_stats(cache_dir)
    return {
        "removedCount": removed_count,
        "freedBytes": freed_bytes,
        "freedMB": round(freed_bytes / (1024 * 1024), 2),
        **stats,
    }


def extract_youtube_id(url: str) -> Optional[str]:
    """從各種 YouTube 網址格式萃取出 11 碼影片 ID。"""
    if not url:
        return None
    patterns = [
        r"(?:youtube\.com/watch\?v=|youtu\.be/|youtube\.com/embed/|youtube\.com/shorts/)([A-Za-z0-9_-]{11})",
        r"[?&]v=([A-Za-z0-9_-]{11})",
    ]
    for pat in patterns:
        m = re.search(pat, url)
        if m:
            return m.group(1)
    return None


def is_youtube_url(url: str) -> bool:
    return extract_youtube_id(url) is not None


def is_facebook_url(url: str) -> bool:
    lower = url.lower()
    return "facebook.com" in lower or "fb.watch" in lower


def normalize_youtube_url(video_id: str) -> str:
    return f"https://www.youtube.com/watch?v={video_id}"


def probe_media_duration(file_path: Path) -> float:
    """用 ffprobe 取得影片/音檔秒數，失敗時回傳 60.0。"""
    try:
        cmd = [
            "ffprobe",
            "-v", "quiet",
            "-print_format", "json",
            "-show_format",
            str(file_path),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
        if res.returncode == 0:
            data = json.loads(res.stdout)
            dur = float(data.get("format", {}).get("duration", 0))
            if dur > 0:
                return round(dur, 2)
    except Exception:
        pass
    return 60.0


def extract_audio_mp3(video_path: Path, max_seconds: int = 180) -> Path:
    """用 ffmpeg 從影片抽出單聲道 MP3 供快速分析。"""
    out_path = video_path.with_suffix(".mp3")
    if out_path.exists() and out_path.stat().st_size > 1024:
        return out_path
    cmd = [
        "ffmpeg",
        "-y",
        "-i", str(video_path),
        "-t", str(max_seconds),
        "-vn",
        "-ac", "1",
        "-ar", "22050",
        "-b:a", "128k",
        str(out_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
    if res.returncode != 0 or not out_path.exists():
        raise RuntimeError(f"ffmpeg 音訊擷取失敗: {res.stderr[-300:]}")
    return out_path


def download_video_with_ytdlp(url: str, cache_key: Optional[str] = None) -> Tuple[Path, dict]:
    """
    透過 yt-dlp 下載影片（用於 Facebook 影片、或 YouTube 畫面六線譜視覺讀譜模式）。
    支援 cache_key 快取與多用戶端備援避免 403。
    """
    import yt_dlp

    if cache_key:
        cached_files = [
            p for p in MEDIA_DIR.glob(f"yt_vid_{cache_key}.*")
            if p.suffix.lower() in (".mp4", ".mkv", ".webm", ".mov") and p.stat().st_size > 50_000
        ]
        if cached_files:
            cached = cached_files[0]
            meta = fetch_youtube_metadata(url)
            meta["duration"] = float(meta.get("duration") or probe_media_duration(cached))
            return cached, meta

    prefix = f"yt_vid_{cache_key}" if cache_key else uuid.uuid4().hex[:10]
    out_template = str(MEDIA_DIR / f"{prefix}.%(ext)s")

    client_profiles = [
        None,
        {"youtube": {"player_client": ["android", "ios"]}},
        {"youtube": {"player_client": ["tv", "web"]}},
    ]

    last_err: Optional[Exception] = None
    for ext_args in client_profiles:
        ydl_opts = {
            "format": "bestvideo[ext=mp4][height<=720]+bestaudio[ext=m4a]/best[ext=mp4][height<=720]/best",
            "outtmpl": out_template,
            "merge_output_format": "mp4",
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "retries": 2,
        }
        if ext_args:
            ydl_opts["extractor_args"] = ext_args

        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(url, download=True)
                filename = ydl.prepare_filename(info)

            file_path = Path(filename)
            if not file_path.exists():
                mp4_candidate = file_path.with_suffix(".mp4")
                if mp4_candidate.exists():
                    file_path = mp4_candidate
            if not file_path.exists():
                matches = [
                    p for p in MEDIA_DIR.glob(f"{prefix}.*")
                    if p.suffix.lower() not in (".part", ".ytdl")
                ]
                if matches:
                    file_path = matches[0]

            if file_path.exists() and file_path.stat().st_size > 50_000:
                meta = {
                    "title": info.get("title") or "Untitled Performance",
                    "artist": info.get("uploader") or info.get("channel") or "Unknown Artist",
                    "duration": float(info.get("duration") or probe_media_duration(file_path)),
                }
                cleanup_media_cache(protect_paths=[file_path])
                return file_path, meta
        except Exception as exc:
            last_err = exc
            for leftover in MEDIA_DIR.glob(f"{prefix}.*.part"):
                leftover.unlink(missing_ok=True)
            continue

    raise RuntimeError(f"無法下載該影片連結（{last_err}），請確認連結為公開影片，或改用本地檔案上傳。")


def download_audio_with_ytdlp(url: str, cache_key: Optional[str] = None) -> Tuple[Path, dict]:
    """
    透過 yt-dlp 僅下載音軌（供免 API Key 本機離線或純音軌分段分析使用）。
    - 若提供 cache_key（例如 YouTube ID），自動快取於 media_cache，同一部影片不重複下載（避免 YouTube 403）。
    - 若預設 client 遇到 403 Forbidden，自動切換 android/ios/tv player_client 重試。
    """
    import yt_dlp

    # 1. 檢查本機音軌快取
    if cache_key:
        cached_files = [
            p for p in MEDIA_DIR.glob(f"yt_{cache_key}.*")
            if p.suffix.lower() not in (".part", ".ytdl", ".wav") and "_chunk" not in p.stem and p.stat().st_size > 10_000
        ]
        if cached_files:
            cached = cached_files[0]
            meta = fetch_youtube_metadata(url)
            meta["duration"] = float(meta.get("duration") or probe_media_duration(cached))
            return cached, meta

    prefix = f"yt_{cache_key}" if cache_key else f"{uuid.uuid4().hex[:10]}_audio"
    out_template = str(MEDIA_DIR / f"{prefix}.%(ext)s")

    client_profiles = [
        None,  # 預設
        {"youtube": {"player_client": ["android", "ios"]}},
        {"youtube": {"player_client": ["tv", "web"]}},
    ]

    last_err: Optional[Exception] = None
    for ext_args in client_profiles:
        ydl_opts = {
            "format": "bestaudio[ext=m4a]/bestaudio/best",
            "outtmpl": out_template,
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "retries": 2,
        }
        if ext_args:
            ydl_opts["extractor_args"] = ext_args

        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(url, download=True)
                filename = ydl.prepare_filename(info)

            file_path = Path(filename)
            if not file_path.exists():
                matches = [
                    p for p in MEDIA_DIR.glob(f"{prefix}.*")
                    if p.suffix.lower() not in (".part", ".ytdl")
                ]
                if matches:
                    file_path = matches[0]
            if file_path.exists() and file_path.stat().st_size > 10_000:
                meta = {
                    "title": info.get("title") or "Untitled Performance",
                    "artist": info.get("uploader") or info.get("channel") or "Unknown Artist",
                    "duration": float(info.get("duration") or probe_media_duration(file_path)),
                }
                cleanup_media_cache(protect_paths=[file_path])
                return file_path, meta
        except Exception as exc:
            last_err = exc
            # 清理殘留的 .part 檔再試下一個 client
            for leftover in MEDIA_DIR.glob(f"{prefix}.*.part"):
                leftover.unlink(missing_ok=True)
            continue

    raise RuntimeError(f"無法下載該影片音軌：{last_err}")


def fetch_youtube_metadata(url: str) -> dict:
    """輕量取得 YouTube 標題、作者與時長（不下載影片檔案，直接用 YouTube IFrame 播放）。"""
    try:
        import yt_dlp
        with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True, "skip_download": True}) as ydl:
            info = ydl.extract_info(url, download=False)
            return {
                "title": info.get("title") or "YouTube Guitar Video",
                "artist": info.get("uploader") or info.get("channel") or "YouTube Artist",
                "duration": float(info.get("duration") or 120.0),
            }
    except Exception:
        return {
            "title": "YouTube Guitar Performance",
            "artist": "Unknown Artist",
            "duration": 120.0,
        }
