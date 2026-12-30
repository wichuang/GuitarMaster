"""
AINotes — 吉他音符 / 和弦 / 六線譜 AI 辨識後端 (FastAPI)
支援兩種辨識引擎：
1. local（免費本機離線 DSP 引擎，完全不需 Gemini API Key）
2. gemini（Gemini 4 多模態影片／音訊理解引擎，精準度與延伸和弦／技巧辨識更高）
"""

from __future__ import annotations
import logging
import os
import shutil
import time
import uuid
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

LOG_FILE = Path(__file__).parent / "ainotes.log"
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[
        logging.FileHandler(LOG_FILE, encoding="utf-8"),
        logging.StreamHandler(),
    ],
    force=True,
)
logger = logging.getLogger("ainotes.api")

from audio_dsp import (
    MEDIA_DIR,
    cleanup_media_cache,
    download_audio_with_ytdlp,
    download_video_with_ytdlp,
    extract_youtube_id,
    fetch_youtube_metadata,
    get_media_cache_stats,
    is_facebook_url,
    is_youtube_url,
    normalize_youtube_url,
    probe_media_duration,
)
from demo_data import get_demo_transcription
from gemini_analyzer import (
    analyze_audio_chunked_with_gemini,
    analyze_media_file_with_gemini,
    analyze_youtube_with_gemini,
)
from local_analyzer import analyze_audio_locally
from visual_tab_analyzer import (
    analyze_video_tab_gemini,
    analyze_video_tab_local,
    detect_video_has_printed_tab,
)

load_dotenv()

app = FastAPI(title="AINotes Guitar Tab & Chord AI API", version="1.1.0")


@app.middleware("http")
async def log_requests(request: Request, call_next):
    t0 = time.time()
    logger.info("--> %s %s", request.method, request.url.path)
    try:
        response = await call_next(request)
        elapsed = time.time() - t0
        logger.info("<-- %s %s %d (%.2fs)", request.method, request.url.path, response.status_code, elapsed)
        return response
    except Exception as exc:
        elapsed = time.time() - t0
        logger.exception("xx  %s %s FAILED (%.2fs): %s", request.method, request.url.path, elapsed, exc)
        raise

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 掛載下載與上傳的影片／音訊暫存資料夾
app.mount("/media", StaticFiles(directory=str(MEDIA_DIR)), name="media")


class AnalyzeUrlRequest(BaseModel):
    url: str
    engine: str = "auto"  # "auto" | "local" | "gemini"
    inputMode: str = "auto"  # "auto" | "audio_chunked" | "visual_tab" | "video_direct"
    stemMode: str = "guitar"  # "guitar" | "guitar_plus_other" | "auto"
    apiKey: Optional[str] = None
    model: str = "gemini-4-hydrogen"
    startSec: Optional[int] = None
    endSec: Optional[int] = None


class CacheCleanupRequest(BaseModel):
    clearAll: bool = False
    maxMB: Optional[int] = None
    maxAgeDays: Optional[float] = None


def _has_usable_gemini_key(api_key: Optional[str]) -> bool:
    return bool((api_key or os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip())


def _should_use_local(engine: str, api_key: Optional[str]) -> bool:
    if engine == "local":
        return True
    if engine == "gemini":
        return False
    # auto: 沒填 API Key 就自動走免費本機離線辨識
    return not _has_usable_gemini_key(api_key)


@app.get("/api/health")
def health():
    has_env_key = _has_usable_gemini_key(None)
    return {
        "status": "ok",
        "hasEnvApiKey": has_env_key,
        "offlineReady": True,
        "defaultModel": "gemini-4-hydrogen",
        "models": ["gemini-4-hydrogen", "gemini-3.5-flash-lite", "gemini-4-neon", "gemini-4-carbon"],
    }


@app.get("/api/cache/stats")
def cache_stats():
    return get_media_cache_stats()


@app.post("/api/cache/cleanup")
def cache_cleanup(req: CacheCleanupRequest = CacheCleanupRequest()):
    max_bytes = req.maxMB * 1024 * 1024 if req.maxMB is not None else None
    return cleanup_media_cache(
        max_bytes=max_bytes,
        max_age_days=req.maxAgeDays,
        clear_all=req.clearAll,
    )


@app.get("/api/demo")
def demo():
    return get_demo_transcription()


@app.post("/api/analyze/url")
def analyze_url(req: AnalyzeUrlRequest):
    url = (req.url or "").strip()
    if not url:
        raise HTTPException(status_code=400, detail="請輸入 YouTube 或 Facebook 影片連結。")

    use_local = _should_use_local(req.engine, req.apiKey)

    try:
        # 1. YouTube 連結
        if is_youtube_url(url):
            yt_id = extract_youtube_id(url)
            if not yt_id:
                raise HTTPException(status_code=400, detail="無法解析 YouTube 影片 ID，請確認網址格式。")
            canonical_url = normalize_youtube_url(yt_id)

            # 自動偵測模式：先下載/讀快取影片抽 2 張圖判斷是否含畫面六線譜
            effective_mode = req.inputMode
            auto_badge = ""
            cached_video_path: Optional[Path] = None
            cached_video_meta: Optional[dict] = None

            if effective_mode == "auto":
                try:
                    cached_video_path, cached_video_meta = download_video_with_ytdlp(canonical_url, cache_key=yt_id)
                    probe = detect_video_has_printed_tab(cached_video_path, req.startSec, req.endSec)
                    if probe["hasPrintedTab"]:
                        effective_mode = "visual_tab"
                        chords_hint = f"（如 {', '.join(probe.get('sampleChords', [])[:3])}）" if probe.get("sampleChords") else ""
                        auto_badge = f"自動判定：影片含畫面六線譜{chords_hint} → 採用視覺讀譜模式"
                    else:
                        effective_mode = "audio_chunked"
                        auto_badge = "自動判定：純演奏／無印譜畫面 → 採用音訊 AI 辨識模式"
                except Exception as probe_err:
                    logger.warning("Auto video probe skipped (%s), defaulting to audio mode.", probe_err)
                    effective_mode = "audio_chunked"
                    auto_badge = "自動判定：無法擷取畫面影格 → 自動採用音訊 AI 辨識模式"

            if use_local:
                if effective_mode == "visual_tab":
                    if not cached_video_path:
                        try:
                            cached_video_path, cached_video_meta = download_video_with_ytdlp(canonical_url, cache_key=yt_id)
                        except Exception as dl_err:
                            raise HTTPException(
                                status_code=400,
                                detail=f"YouTube 影片下載失敗（畫面讀譜需影片影格）：{dl_err}",
                            )
                    res = analyze_video_tab_local(
                        video_path=cached_video_path,
                        source_type="youtube",
                        meta=cached_video_meta or {},
                        youtube_id=yt_id,
                        public_media_url=None,
                        start_sec=req.startSec,
                        end_sec=req.endSec,
                    )
                    res["detectionBadge"] = auto_badge or "手動模式：影片畫面六線譜讀譜（macOS Vision OCR）"
                    return res

                if cached_video_path:
                    audio_path, meta = cached_video_path, cached_video_meta or {}
                else:
                    try:
                        audio_path, meta = download_audio_with_ytdlp(canonical_url, cache_key=yt_id)
                    except Exception as dl_err:
                        raise HTTPException(
                            status_code=400,
                            detail=f"YouTube 音軌擷取失敗：{dl_err}（若遇到 YouTube 403 限制，可改用「上傳檔案」分頁，或改選 Gemini 完整影片直連模式。）",
                        )
                res = analyze_audio_locally(
                    media_path=audio_path,
                    source_type="youtube",
                    meta=meta,
                    youtube_id=yt_id,
                    public_media_url=None,
                    start_sec=req.startSec,
                    end_sec=req.endSec,
                    stem_mode=req.stemMode,
                )
                res["detectionBadge"] = auto_badge or "手動模式：本機純音訊 AI 辨識"
                return res
            else:
                if effective_mode == "visual_tab":
                    try:
                        if not cached_video_path:
                            cached_video_path, cached_video_meta = download_video_with_ytdlp(canonical_url, cache_key=yt_id)
                        res = analyze_video_tab_gemini(
                            video_path=cached_video_path,
                            source_type="youtube",
                            meta=cached_video_meta or {},
                            youtube_id=yt_id,
                            public_media_url=None,
                            api_key=req.apiKey,
                            model=req.model,
                            start_sec=req.startSec,
                            end_sec=req.endSec,
                        )
                        res["detectionBadge"] = auto_badge or "手動模式：Gemini 畫面六線譜截圖讀譜"
                        return res
                    except Exception as dl_err:
                        logger.warning(
                            "Visual TAB download failed (%s), falling back to Gemini direct YouTube URL mode...",
                            dl_err,
                        )
                        meta = fetch_youtube_metadata(canonical_url)
                        res = analyze_youtube_with_gemini(
                            youtube_url=canonical_url,
                            youtube_id=yt_id,
                            meta=meta,
                            api_key=req.apiKey,
                            model=req.model,
                            start_sec=req.startSec,
                            end_sec=req.endSec,
                        )
                        res["detectionBadge"] = "自動備援：Gemini 完整影片直連多模態分析"
                        return res
                elif effective_mode == "audio_chunked":
                    try:
                        if cached_video_path:
                            audio_path, meta = cached_video_path, cached_video_meta or {}
                        else:
                            audio_path, meta = download_audio_with_ytdlp(canonical_url, cache_key=yt_id)
                        res = analyze_audio_chunked_with_gemini(
                            media_path=audio_path,
                            source_type="youtube",
                            meta=meta,
                            youtube_id=yt_id,
                            public_media_url=None,
                            api_key=req.apiKey,
                            model=req.model,
                            start_sec=req.startSec,
                            end_sec=req.endSec,
                            stem_mode=req.stemMode,
                        )
                        res["detectionBadge"] = auto_badge or "手動模式：Gemini 純音軌 30 秒分段辨識"
                        return res
                    except Exception as dl_err:
                        logger.warning(
                            "yt-dlp audio fetch failed (%s), auto-falling back to Gemini direct YouTube URL mode...",
                            dl_err,
                        )
                        meta = fetch_youtube_metadata(canonical_url)
                        res = analyze_youtube_with_gemini(
                            youtube_url=canonical_url,
                            youtube_id=yt_id,
                            meta=meta,
                            api_key=req.apiKey,
                            model=req.model,
                            start_sec=req.startSec,
                            end_sec=req.endSec,
                        )
                        res["detectionBadge"] = "自動備援：Gemini 完整影片直連多模態分析"
                        return res
                else:
                    meta = fetch_youtube_metadata(canonical_url)
                    res = analyze_youtube_with_gemini(
                        youtube_url=canonical_url,
                        youtube_id=yt_id,
                        meta=meta,
                        api_key=req.apiKey,
                        model=req.model,
                        start_sec=req.startSec,
                        end_sec=req.endSec,
                    )
                    res["detectionBadge"] = "手動模式：Gemini 完整影片直連（聲音＋吉他手畫面）"
                    return res

        # 2. Facebook 或其他公開影片連結
        try:
            video_path, meta = download_video_with_ytdlp(url)
        except Exception as dl_err:
            hint = ""
            if is_facebook_url(url):
                hint = "（Facebook 分享連結有時需登入或受隱私權限限制，若無法自動擷取，建議先下載成 MP4 後改用「上傳檔案」分頁。）"
            raise HTTPException(status_code=400, detail=f"影片擷取失敗：{dl_err} {hint}")

        public_url = f"/media/{video_path.name}"
        effective_mode = req.inputMode
        auto_badge = ""
        if effective_mode == "auto":
            probe = detect_video_has_printed_tab(video_path, req.startSec, req.endSec)
            if probe["hasPrintedTab"]:
                effective_mode = "visual_tab"
                auto_badge = "自動判定：影片含畫面六線譜 → 採用視覺讀譜模式"
            else:
                effective_mode = "audio_chunked"
                auto_badge = "自動判定：純演奏／無印譜畫面 → 採用音訊 AI 辨識模式"

        if use_local:
            if effective_mode == "visual_tab":
                res = analyze_video_tab_local(
                    video_path=video_path,
                    source_type="video",
                    meta=meta,
                    youtube_id=None,
                    public_media_url=public_url,
                    start_sec=req.startSec,
                    end_sec=req.endSec,
                )
                res["detectionBadge"] = auto_badge or "手動模式：影片畫面六線譜讀譜（macOS Vision OCR）"
                return res
            res = analyze_audio_locally(
                media_path=video_path,
                source_type="video",
                meta=meta,
                youtube_id=None,
                public_media_url=public_url,
                start_sec=req.startSec,
                end_sec=req.endSec,
                stem_mode=req.stemMode,
            )
            res["detectionBadge"] = auto_badge or "手動模式：本機純音訊 AI 辨識"
            return res

        if effective_mode == "visual_tab":
            res = analyze_video_tab_gemini(
                video_path=video_path,
                source_type="video",
                meta=meta,
                youtube_id=None,
                public_media_url=public_url,
                api_key=req.apiKey,
                model=req.model,
                start_sec=req.startSec,
                end_sec=req.endSec,
            )
            res["detectionBadge"] = auto_badge or "手動模式：Gemini 畫面六線譜截圖讀譜"
            return res

        if effective_mode == "audio_chunked":
            res = analyze_audio_chunked_with_gemini(
                media_path=video_path,
                source_type="video",
                meta=meta,
                youtube_id=None,
                public_media_url=public_url,
                api_key=req.apiKey,
                model=req.model,
                start_sec=req.startSec,
                end_sec=req.endSec,
                stem_mode=req.stemMode,
            )
            res["detectionBadge"] = auto_badge or "手動模式：Gemini 純音軌 30 秒分段辨識"
            return res

        res = analyze_media_file_with_gemini(
            media_path=video_path,
            media_type="video",
            mime_type="video/mp4",
            meta=meta,
            public_media_url=public_url,
            api_key=req.apiKey,
            model=req.model,
        )
        res["detectionBadge"] = "手動模式：Gemini 完整影片直連（聲音＋吉他手畫面）"
        return res
    except HTTPException as he:
        logger.warning("POST /api/analyze/url HTTP %d: %s", he.status_code, he.detail)
        raise
    except ValueError as ve:
        logger.warning("POST /api/analyze/url ValueError: %s", ve)
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        logger.exception("POST /api/analyze/url unexpected error: %s", exc)
        raise HTTPException(status_code=500, detail=f"辨識過程發生錯誤：{exc}")


@app.post("/api/analyze/upload")
async def analyze_upload(
    file: UploadFile = File(...),
    engine: str = Form(default="auto"),
    inputMode: str = Form(default="auto"),
    stemMode: str = Form(default="guitar"),
    apiKey: Optional[str] = Form(default=None),
    model: str = Form(default="gemini-4-hydrogen"),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="請選擇要上傳的影片或音訊檔案。")

    ext = Path(file.filename).suffix.lower() or ".mp4"
    allowed_video = {".mp4", ".mov", ".webm", ".mkv", ".m4v"}
    allowed_audio = {".mp3", ".wav", ".m4a", ".flac", ".ogg", ".aac"}
    if ext not in allowed_video and ext not in allowed_audio:
        raise HTTPException(
            status_code=400,
            detail=f"不支援的檔案格式 ({ext})，請上傳 MP4/MOV/WebM 影片或 MP3/WAV/M4A 音檔。",
        )

    job_id = uuid.uuid4().hex[:10]
    save_path = MEDIA_DIR / f"{job_id}{ext}"
    with save_path.open("wb") as out_f:
        shutil.copyfileobj(file.file, out_f)
    cleanup_media_cache(protect_paths=[save_path])

    duration = probe_media_duration(save_path)
    is_video = ext in allowed_video
    mime_map = {
        ".mp4": "video/mp4",
        ".mov": "video/quicktime",
        ".webm": "video/webm",
        ".mkv": "video/x-matroska",
        ".m4v": "video/mp4",
        ".mp3": "audio/mpeg",
        ".wav": "audio/wav",
        ".m4a": "audio/mp4",
        ".flac": "audio/flac",
        ".ogg": "audio/ogg",
        ".aac": "audio/aac",
    }
    mime_type = file.content_type or mime_map.get(ext, "video/mp4" if is_video else "audio/mpeg")
    meta = {
        "title": Path(file.filename).stem,
        "artist": "Uploaded Performance",
        "duration": duration,
    }

    use_local = _should_use_local(engine, apiKey)

    try:
        effective_mode = inputMode
        auto_badge = ""
        if effective_mode == "auto":
            if is_video:
                probe = detect_video_has_printed_tab(save_path)
                if probe["hasPrintedTab"]:
                    effective_mode = "visual_tab"
                    auto_badge = "自動判定：影片含畫面六線譜 → 採用視覺讀譜模式"
                else:
                    effective_mode = "audio_chunked"
                    auto_badge = "自動判定：純演奏／無印譜畫面 → 採用音訊 AI 辨識模式"
            else:
                effective_mode = "audio_chunked"
                auto_badge = "自動判定：純音訊檔 → 採用音訊 AI 辨識模式"

        if use_local:
            if effective_mode == "visual_tab" and is_video:
                res = analyze_video_tab_local(
                    video_path=save_path,
                    source_type="video",
                    meta=meta,
                    youtube_id=None,
                    public_media_url=f"/media/{save_path.name}",
                )
                res["detectionBadge"] = auto_badge or "手動模式：影片畫面六線譜讀譜（macOS Vision OCR）"
                return res
            res = analyze_audio_locally(
                media_path=save_path,
                source_type="video" if is_video else "audio",
                meta=meta,
                youtube_id=None,
                public_media_url=f"/media/{save_path.name}",
                stem_mode=stemMode,
            )
            res["detectionBadge"] = auto_badge or "手動模式：本機純音訊 AI 辨識"
            return res

        if effective_mode == "visual_tab" and is_video:
            res = analyze_video_tab_gemini(
                video_path=save_path,
                source_type="video",
                meta=meta,
                youtube_id=None,
                public_media_url=f"/media/{save_path.name}",
                api_key=apiKey,
                model=model,
            )
            res["detectionBadge"] = auto_badge or "手動模式：Gemini 畫面六線譜截圖讀譜"
            return res

        if effective_mode == "audio_chunked":
            res = analyze_audio_chunked_with_gemini(
                media_path=save_path,
                source_type="video" if is_video else "audio",
                meta=meta,
                youtube_id=None,
                public_media_url=f"/media/{save_path.name}",
                api_key=apiKey,
                model=model,
                stem_mode=stemMode,
            )
            res["detectionBadge"] = auto_badge or "手動模式：Gemini 純音軌 30 秒分段辨識"
            return res

        res = analyze_media_file_with_gemini(
            media_path=save_path,
            media_type="video" if is_video else "audio",
            mime_type=mime_type,
            meta=meta,
            public_media_url=f"/media/{save_path.name}",
            api_key=apiKey,
            model=model,
        )
        res["detectionBadge"] = "手動模式：Gemini 完整影片直連（聲音＋吉他手畫面）"
        return res
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"辨識過程發生錯誤：{exc}")


from extra_routes import router as extra_router  # noqa: E402

app.include_router(extra_router)
