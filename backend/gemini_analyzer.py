"""
Gemini 多模態吉他音符 / 和弦 / 指法辨識核心
使用最新 google-genai SDK (>= 3.8.0) 與 Interactions API (client.interactions.create)
支援模型：gemini-4-hydrogen (快速精準)、gemini-4-neon (高深度樂理與細節分析)
"""

from __future__ import annotations
import base64
import logging
import math
import os
import subprocess
import time
import uuid
from pathlib import Path
from typing import List, Optional, Tuple

from google import genai
from pydantic import BaseModel, Field

from guitar_engine import optimize_guitar_positions

logger = logging.getLogger("ainotes.gemini")


DEFAULT_MODEL = "gemini-4-hydrogen"

ALLOWED_MODELS = {
    "gemini-4-hydrogen",
    "gemini-4-neon",
    "gemini-4-carbon",
    "gemini-3.5-flash-lite",
}

FALLBACK_ORDER = {
    "gemini-4-hydrogen": ["gemini-4-hydrogen", "gemini-3.5-flash-lite", "gemini-4-neon"],
    "gemini-4-neon": ["gemini-4-neon", "gemini-4-hydrogen", "gemini-3.5-flash-lite"],
    "gemini-4-carbon": ["gemini-4-carbon", "gemini-4-hydrogen", "gemini-3.5-flash-lite"],
    "gemini-3.5-flash-lite": ["gemini-3.5-flash-lite", "gemini-4-hydrogen", "gemini-4-neon"],
}

# 模型熔斷冷卻表：model_name -> monotonic timestamp
_MODEL_COOLDOWN_UNTIL: dict[str, float] = {}
ZERO_QUOTA_COOLDOWN_SEC = 600.0
TRANSIENT_COOLDOWN_SEC = 45.0


def clear_model_cooldowns() -> None:
    """清除所有模型的熔斷冷卻紀錄（主要供測試或手動重置使用）。"""
    _MODEL_COOLDOWN_UNTIL.clear()


def get_model_cooldowns() -> dict[str, float]:
    """回傳目前仍在冷卻中的模型與剩餘秒數。"""
    now = time.monotonic()
    return {
        model: round(until - now, 1)
        for model, until in _MODEL_COOLDOWN_UNTIL.items()
        if until > now
    }


def _is_model_in_cooldown(model_name: str) -> bool:
    until = _MODEL_COOLDOWN_UNTIL.get(model_name, 0.0)
    return time.monotonic() < until


def _mark_model_cooldown(model_name: str, seconds: float, reason: str) -> None:
    _MODEL_COOLDOWN_UNTIL[model_name] = time.monotonic() + seconds
    logger.warning(
        "Model %s entered cooldown for %.0fs (%s)",
        model_name,
        seconds,
        reason,
    )


def _new_client(api_key: str, timeout_ms: int = 120_000) -> genai.Client:
    """建立禁用 SDK 內部長時間靜默重試的 Client，讓錯誤與備援模型切換可即時回報並寫入 log。"""
    return genai.Client(
        api_key=api_key,
        http_options={
            "timeout": timeout_ms,
            "retry_options": {"attempts": 1},
        },
    )


def _is_zero_quota_error(exc: Exception) -> bool:
    """偵測 Free Tier 無額度（limit: 0）錯誤，這類錯誤重試毫無意義應立即熔斷。"""
    msg = str(exc).lower()
    return (
        "limit: 0" in msg
        or "limit:0" in msg
        or ("free tier" in msg and ("429" in msg or "rate limit" in msg or "quota" in msg))
    )


def _is_transient_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return any(
        token in msg
        for token in (
            "503",
            "service_unavailable",
            "high demand",
            "unavailable",
            "429",
            "resource_exhausted",
            "too_many_requests",
            "rate limit",
            "overloaded",
            "temporarily",
            "timeout",
            "timed out",
        )
    )


def _create_interaction_with_retry(
    client: genai.Client,
    primary_model: str,
    input_payload: list,
    schema: dict,
):
    """
    呼叫 client.interactions.create，具備快速熔斷與多模型備援：
    1. 自動跳過冷卻中的模型（例如 Free Tier limit: 0 或剛超時的模型）。
    2. 遇到 limit: 0 立即熔斷 10 分鐘且不 sleep、不重試，直接切下一個備援模型。
    3. 遇到一般 429 / 503 / timeout 立即標記短冷卻並切換備援模型，避免多批次長時間卡死。
    回傳 (interaction, actual_model_used)。
    """
    candidates = FALLBACK_ORDER.get(primary_model, [primary_model, "gemini-4-hydrogen", "gemini-3.5-flash-lite"])
    active_candidates = [m for m in candidates if not _is_model_in_cooldown(m)]
    if not active_candidates:
        cooldowns = get_model_cooldowns()
        raise RuntimeError(
            f"所有 Gemini 候選模型目前皆處於冷卻中 ({cooldowns})，已快速略過重複請求。"
            "建議稍候再試，或使用「免費本機離線辨識（免 API Key）」模式。"
        )

    last_err: Optional[Exception] = None

    for m_idx, model_name in enumerate(active_candidates):
        max_attempts = 2 if m_idx == 0 else 1
        for attempt in range(max_attempts):
            try:
                t0 = time.time()
                logger.info("Calling Gemini model=%s (attempt %d/%d)...", model_name, attempt + 1, max_attempts)
                interaction = client.interactions.create(
                    model=model_name,
                    input=input_payload,
                    response_format={
                        "type": "text",
                        "mime_type": "application/json",
                        "schema": schema,
                    },
                )
                logger.info(
                    "Gemini SUCCESS model=%s in %.2fs (output_len=%d)",
                    model_name,
                    time.time() - t0,
                    len(interaction.output_text or ""),
                )
                return interaction, model_name
            except Exception as exc:
                last_err = exc
                logger.warning("Gemini ERROR model=%s (attempt %d): %s", model_name, attempt + 1, exc)
                if not _is_transient_error(exc):
                    raise
                if _is_zero_quota_error(exc):
                    _mark_model_cooldown(model_name, ZERO_QUOTA_COOLDOWN_SEC, "429 limit: 0 / Free Tier")
                    break
                exc_lower = str(exc).lower()
                if "429" in exc_lower or "quota" in exc_lower or "resource_exhausted" in exc_lower or "rate limit" in exc_lower:
                    _mark_model_cooldown(model_name, TRANSIENT_COOLDOWN_SEC, "429 rate limit")
                    break
                if "timeout" in exc_lower or "timed out" in exc_lower:
                    _mark_model_cooldown(model_name, TRANSIENT_COOLDOWN_SEC, "timeout")
                    break
                if attempt + 1 >= max_attempts:
                    _mark_model_cooldown(model_name, TRANSIENT_COOLDOWN_SEC, "503 unavailable")
                    break
                wait_s = 1.5
                logger.info("Transient 503 error detected, retrying in %.1fs...", wait_s)
                time.sleep(wait_s)

    raise RuntimeError(
        f"Gemini 伺服器目前處於高負載或配額受限，已快速嘗試備援模型仍無法連線：{last_err}。"
        "建議稍候再試，或切換至「免費本機離線辨識（免 API Key）」模式。"
    )


class ChordSegment(BaseModel):
    chord: str = Field(description="和弦名稱，例如 Dmaj7, Aadd9/C#, Bbmaj9, Am7, Gm7, G/A")
    measure: int = Field(description="所屬小節數（從 1 開始）")
    beat: float = Field(description="在該小節中的起始拍（例如 1.0, 3.0）")
    startTime: float = Field(description="開始時間（秒）")
    endTime: float = Field(description="結束時間（秒）")
    voicing: Optional[str] = Field(default="", description="建議吉他和弦按法（第6弦到第1弦），例如 x-5-7-6-7-5")


class GuitarNoteEvent(BaseModel):
    measure: int = Field(description="所屬小節數（從 1 開始）")
    beat: float = Field(description="該小節內拍點位置（例如 1.0, 1.5, 2.25）")
    time: float = Field(description="音符發音時間點（秒）")
    duration: float = Field(description="音符持續秒數（例如 0.25, 0.5, 1.0）")
    pitch: str = Field(description="科學音高記號，例如 E4, C#3, A2")
    string: int = Field(description="吉他弦位 1~6（1=最細e弦, 2=B, 3=G, 4=D, 5=A, 6=最粗E弦）")
    fret: int = Field(description="吉他格位 0~24（0=空弦）")
    finger: Optional[str] = Field(default="", description="建議左手按法：不按弦 / 食指 (1指) / 中指 (2指) / 無名指 (3指) / 小指 (4指)")
    technique: Optional[str] = Field(default="", description="演奏技巧代碼：空字串表示一般撥弦，H=擊弦, P=勾弦, /=上滑音, \\=下滑音, ~=顫音, B=推弦, G=幽靈音, X=消音")
    rhythm: Optional[str] = Field(default="8th", description="節奏時值：whole, half, quarter, 8th, 16th")


class GuitarTranscriptionSchema(BaseModel):
    title: str = Field(description="樂曲名稱")
    artist: str = Field(description="演奏者或樂團名稱")
    bpm: int = Field(description="偵測到的曲速 BPM（例如 120）")
    key: str = Field(description="偵測到的調性（例如 D Major, A Minor）")
    timeSignature: str = Field(default="4/4", description="拍號，例如 4/4, 3/4, 6/8")
    summary: str = Field(description="以繁體中文簡短說明這段演奏的風格、和弦進行特色與演奏重點（2-3 句）")
    chords: List[ChordSegment] = Field(description="依時間排序的和弦進行時間軸")
    notes: List[GuitarNoteEvent] = Field(description="依時間排序的吉他主旋律／獨奏音符與六線譜指法事件")


ANALYSIS_PROMPT = """你是一位世界級的吉他採譜師、音樂理論家與電吉他／木吉他演奏專家。
請仔細聆聽並觀察這段音樂／影片（若有畫面，請同時觀察吉他手左手把位與按弦位置），進行精確的「音符、和弦與吉他六線譜指法辨識」。

請嚴格遵守以下要求：
1. **曲目資訊**：辨識或推斷曲名 (title)、演奏者 (artist)、準確的曲速 (bpm)、調性 (key) 與拍號 (timeSignature)。
2. **和弦進行 (chords)**：
   - 依實際播放時間軸標註伴奏和弦（包含精準延伸音與轉位，如 Dmaj7, Aadd9/C#, Bbmaj9, Am7, Gm7, G/A 等）。
   - 每個和弦提供 `startTime`、`endTime`（秒）、對應的 `measure`（小節）與 `beat`（拍點），以及建議吉他把位 `voicing`（第6弦到第1弦，如 `x-5-7-6-7-5`）。
   - 和弦時間軸必須連續覆蓋整段分析區間。
3. **吉他六線譜音符 (notes)**：
   - 採譜出主奏吉他（或主要旋律／分解和弦）的音符事件，重點捕捉開頭至核心樂段（建議至少 24~90 個關鍵音符，覆蓋前 30~90 秒或完整短片）。
   - 每個音符必須給出準確的 `time`（秒）、`duration`（秒）、`pitch`（如 A2, E4）、`string`（1~6，1為高音e弦，6為低音E弦）與 `fret`（0~22，符合真實吉他手把位連貫性，盡量減少不合理的大跳躍）。
   - 若觀察或聽出技巧，請標記 `technique`：`H`（擊弦）、`P`（勾弦）、`/`（上滑音）、`\\`（下滑音）、`~`（顫音）、`B`（推弦）、`G`（幽靈音）、`X`（消音），一般彈奏留空字串 `""`。
   - 提供合理的左手建議指法 `finger`（`不按弦`、`食指 (1指)`、`中指 (2指)`、`無名指 (3指)`、`小指 (4指)`）。
4. **時間同步**：確保 `time` 與影片／音訊真實發音時間對齊，`measure` 與 `beat` 與 BPM 一致。
5. `summary` 請使用繁體中文撰寫。
"""


def _resolve_api_key(api_key: Optional[str]) -> str:
    key = (api_key or os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
    if not key:
        raise ValueError("尚未設定 Gemini API Key。請在介面右上角輸入 API Key，或在後端環境變數設定 GEMINI_API_KEY。")
    return key


def _postprocess_transcription(
    raw: GuitarTranscriptionSchema,
    source_type: str,
    duration_hint: float,
    youtube_id: Optional[str] = None,
    video_url: Optional[str] = None,
    fallback_title: Optional[str] = None,
    fallback_artist: Optional[str] = None,
) -> dict:
    bpm = max(40, min(260, int(raw.bpm or 120)))
    beat_sec = 60.0 / bpm
    beats_per_bar = 4
    try:
        beats_per_bar = int((raw.timeSignature or "4/4").split("/")[0])
    except Exception:
        beats_per_bar = 4

    # 整理和弦
    chords = sorted([c.model_dump() for c in raw.chords], key=lambda x: x["startTime"])
    for idx, c in enumerate(chords):
        c["startTime"] = round(max(0.0, float(c["startTime"])), 3)
        if idx + 1 < len(chords):
            next_start = round(max(c["startTime"] + 0.1, float(chords[idx + 1]["startTime"])), 3)
            c["endTime"] = max(c["startTime"] + 0.1, min(float(c["endTime"]), next_start))
        else:
            c["endTime"] = round(max(c["startTime"] + beat_sec * 2, float(c["endTime"])), 3)
        if not c.get("measure") or c["measure"] < 1:
            c["measure"] = int(c["startTime"] / (beat_sec * beats_per_bar)) + 1

    # 整理並最佳化音符指法
    notes_raw = sorted([n.model_dump() for n in raw.notes], key=lambda x: (x["time"], x["string"]))
    for i, n in enumerate(notes_raw):
        n["id"] = f"n{i + 1}"
        n["time"] = round(max(0.0, float(n["time"])), 3)
        n["duration"] = round(max(0.08, float(n["duration"] or 0.25)), 3)
        if not n.get("measure") or n["measure"] < 1:
            n["measure"] = int(n["time"] / (beat_sec * beats_per_bar)) + 1
        if not n.get("beat") or n["beat"] < 1.0:
            bar_start = (n["measure"] - 1) * beats_per_bar * beat_sec
            n["beat"] = round(((n["time"] - bar_start) / beat_sec) + 1.0, 2)

    notes = optimize_guitar_positions(notes_raw)

    max_note_end = max((n["time"] + n["duration"] for n in notes), default=0.0)
    max_chord_end = max((c["endTime"] for c in chords), default=0.0)
    duration = round(max(duration_hint, max_note_end, max_chord_end, 16.0), 2)
    total_measures = max(
        int(math.ceil(duration / (beat_sec * beats_per_bar))),
        max((n["measure"] for n in notes), default=1),
        max((c["measure"] for c in chords), default=1),
    )

    title = raw.title.strip() if raw.title and raw.title.strip() else (fallback_title or "Untitled Guitar Track")
    artist = raw.artist.strip() if raw.artist and raw.artist.strip() else (fallback_artist or "Unknown Artist")

    return {
        "id": f"job-{uuid.uuid4().hex[:8]}",
        "title": title,
        "artist": artist.upper(),
        "subtitle": "吉他六線譜",
        "bpm": bpm,
        "key": raw.key or "C Major",
        "timeSignature": raw.timeSignature or "4/4",
        "duration": duration,
        "totalMeasures": total_measures,
        "sourceType": source_type,
        "youtubeId": youtube_id,
        "videoUrl": video_url,
        "summary": raw.summary or "",
        "chords": chords,
        "notes": notes,
    }


def analyze_youtube_with_gemini(
    youtube_url: str,
    youtube_id: str,
    meta: dict,
    api_key: Optional[str] = None,
    model: str = "gemini-4-neon",
    start_sec: Optional[int] = None,
    end_sec: Optional[int] = None,
) -> dict:
    """直接使用 Gemini Interactions API 多模態分析公開 YouTube 影片（內建 503 自動重試與備援模型切換）。"""
    key = _resolve_api_key(api_key)
    chosen_model = model if model in ALLOWED_MODELS else "gemini-4-neon"
    client = _new_client(key, timeout_ms=300_000)

    extra_range = ""
    if start_sec is not None or end_sec is not None:
        s_val = start_sec or 0
        e_val = end_sec or int(meta.get("duration", 90))
        extra_range = f"\n\n特別指定：請聚焦分析影片從第 {s_val} 秒到第 {e_val} 秒的演奏片段，時間戳記請保持影片原始秒數。"

    prompt = (
        f"{ANALYSIS_PROMPT}\n"
        f"參考影片標題：{meta.get('title', '')}\n"
        f"參考頻道／演奏者：{meta.get('artist', '')}"
        f"{extra_range}"
    )

    interaction, used_model = _create_interaction_with_retry(
        client=client,
        primary_model=chosen_model,
        input_payload=[
            {"type": "video", "uri": youtube_url, "mime_type": "video/mp4"},
            {"type": "text", "text": prompt},
        ],
        schema=GuitarTranscriptionSchema.model_json_schema(),
    )

    if not interaction.output_text:
        raise RuntimeError("Gemini 未回傳分析結果，請確認該 YouTube 影片為公開影片且 API Key 額度正常。")

    parsed = GuitarTranscriptionSchema.model_validate_json(interaction.output_text)
    result = _postprocess_transcription(
        raw=parsed,
        source_type="youtube",
        duration_hint=float(meta.get("duration") or 120.0),
        youtube_id=youtube_id,
        video_url=None,
        fallback_title=meta.get("title"),
        fallback_artist=meta.get("artist"),
    )
    result["subtitle"] = f"吉他六線譜 · {used_model}"
    return result


def analyze_media_file_with_gemini(
    media_path: Path,
    media_type: str,  # "video" or "audio"
    mime_type: str,
    meta: dict,
    public_media_url: str,
    api_key: Optional[str] = None,
    model: str = "gemini-4-neon",
) -> dict:
    """透過 Gemini Files API 上傳本地影片或音訊（含從 Facebook 下載的影片），並用 Interactions API 辨識音符與和弦。"""
    key = _resolve_api_key(api_key)
    chosen_model = model if model in ALLOWED_MODELS else "gemini-4-neon"
    client = _new_client(key, timeout_ms=300_000)

    uploaded = client.files.upload(file=str(media_path))
    try:
        # 等待檔案處理完成
        waited = 0
        while getattr(uploaded, "state", None) and getattr(uploaded.state, "name", "") != "ACTIVE":
            state_name = getattr(uploaded.state, "name", "")
            if state_name == "FAILED":
                raise RuntimeError("Gemini 媒體檔案處理失敗，請嘗試其他檔案格式。")
            if waited > 120:
                raise RuntimeError("Gemini 媒體處理逾時，請嘗試較短的片段。")
            time.sleep(3)
            waited += 3
            uploaded = client.files.get(name=uploaded.name)

        prompt = (
            f"{ANALYSIS_PROMPT}\n"
            f"參考曲名：{meta.get('title', '')}\n"
            f"參考演奏者：{meta.get('artist', '')}"
        )

        interaction, used_model = _create_interaction_with_retry(
            client=client,
            primary_model=chosen_model,
            input_payload=[
                {
                    "type": media_type,
                    "uri": uploaded.uri,
                    "mime_type": uploaded.mime_type or mime_type,
                },
                {"type": "text", "text": prompt},
            ],
            schema=GuitarTranscriptionSchema.model_json_schema(),
        )

        if not interaction.output_text:
            raise RuntimeError("Gemini 未回傳分析結果，請稍後再試。")

        parsed = GuitarTranscriptionSchema.model_validate_json(interaction.output_text)
        result = _postprocess_transcription(
            raw=parsed,
            source_type="video" if media_type == "video" else "audio",
            duration_hint=float(meta.get("duration") or 60.0),
            youtube_id=None,
            video_url=public_media_url,
            fallback_title=meta.get("title"),
            fallback_artist=meta.get("artist"),
        )
        result["subtitle"] = f"吉他六線譜 · {used_model}"
        return result
    finally:
        # 清理 Gemini 雲端暫存檔
        try:
            client.files.delete(name=uploaded.name)
        except Exception:
            pass


def _slice_audio_chunk_mp3(media_path: Path, chunk_start: float, chunk_dur: float, idx: int) -> Path:
    """用 ffmpeg 將音訊切出單段精簡 MP3（16kHz 單聲道 48kbps，30秒僅 ~180KB / ~960 tokens）。"""
    out_path = media_path.with_name(f"{media_path.stem}_chunk{idx}.mp3")
    cmd = [
        "ffmpeg", "-y",
        "-ss", str(chunk_start),
        "-t", str(chunk_dur),
        "-i", str(media_path),
        "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k",
        str(out_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    if res.returncode != 0 or not out_path.exists():
        raise RuntimeError(f"音訊分段切割失敗 (chunk {idx}): {res.stderr[-200:]}")
    return out_path


def analyze_audio_chunked_with_gemini(
    media_path: Path,
    source_type: str,
    meta: dict,
    youtube_id: Optional[str] = None,
    public_media_url: Optional[str] = None,
    api_key: Optional[str] = None,
    model: str = "gemini-4-hydrogen",
    start_sec: Optional[int] = None,
    end_sec: Optional[int] = None,
    chunk_seconds: int = 30,
    stem_mode: str = "guitar",
) -> dict:
    """
    純吉他分軌 + 分段分析模式 (先用 Demucs 濾除人聲與鼓，再切 30 秒一段送給 Gemini)：
    - 若本機已安裝 Demucs，優先分離獨立吉他軌再送 Gemini，辨識準確度大幅提升
    - 自動合併每段和弦與音符並對齊原始時間軸，最後經 Viterbi 指板引擎最佳化
    """
    key = _resolve_api_key(api_key)
    chosen_model = model if model in ALLOWED_MODELS else DEFAULT_MODEL
    client = _new_client(key, timeout_ms=35_000)

    total_dur = float(meta.get("duration") or 60.0)
    range_start = max(0.0, float(start_sec or 0))
    range_end = min(total_dur, float(end_sec)) if end_sec and end_sec > range_start else min(total_dur, range_start + 180.0)
    if range_end <= range_start + 1.0:
        range_end = range_start + min(60.0, max(15.0, total_dur))

    # 先用 Demucs 分離出獨立純吉他音軌（若可用）
    from local_analyzer import separate_guitar_stem_with_demucs

    guitar_wav, guitar_stem_url = separate_guitar_stem_with_demucs(
        media_path=media_path,
        start_sec=int(range_start) if range_start > 0 else start_sec,
        end_sec=int(math.ceil(range_end)) if end_sec else None,
        stem_mode=stem_mode,
    )
    use_separated_guitar = bool(guitar_wav and guitar_wav.exists())
    slice_source = guitar_wav if use_separated_guitar and guitar_wav else media_path

    # 建立分段清單
    chunks: List[Tuple[float, float]] = []
    cur = range_start
    while cur < range_end - 0.5:
        dur = min(float(chunk_seconds), range_end - cur)
        chunks.append((cur, dur))
        cur += dur

    logger.info(
        "Starting chunked audio analysis: total=%.1fs range=[%.1f..%.1f] chunks=%d model=%s demucs_guitar=%s",
        total_dur, range_start, range_end, len(chunks), chosen_model, use_separated_guitar,
    )

    merged_chords: List[ChordSegment] = []
    merged_notes: List[GuitarNoteEvent] = []
    detected_title = meta.get("title") or "Untitled Track"
    detected_artist = meta.get("artist") or "Unknown Artist"
    detected_bpm = 120
    detected_key = "C Major"
    detected_ts = "4/4"
    summaries: List[str] = []
    last_used_model = chosen_model
    gemini_ok_count = 0
    local_backfill_count = 0

    for idx, (c_start, c_dur) in enumerate(chunks):
        # 若來源是 Demucs 分離後的片段 WAV，其 0 秒對應 range_start
        slice_start = (c_start - range_start) if use_separated_guitar else c_start
        chunk_mp3 = _slice_audio_chunk_mp3(slice_source, max(0.0, slice_start), c_dur, idx)
        try:
            audio_b64 = base64.b64encode(chunk_mp3.read_bytes()).decode("utf-8")
            stem_hint = (
                "此音訊已預先經 Demucs 分離出獨立純吉他音軌（已去除人聲與鼓聲），請專注辨識吉他真實彈奏的音高、和弦與指法。\n"
                if use_separated_guitar
                else ""
            )
            chunk_prompt = (
                f"{ANALYSIS_PROMPT}\n"
                f"{stem_hint}"
                f"參考曲名：{detected_title}\n"
                f"參考演奏者：{detected_artist}\n"
                f"重要說明：這是整首曲目的第 {idx + 1}/{len(chunks)} 段純音訊（原始位置 {c_start:.1f}s ~ {c_start + c_dur:.1f}s，長度 {c_dur:.1f} 秒）。\n"
                f"請以這段音訊開頭為 0.0 秒標註每個和弦的 startTime/endTime 與每個音符的 time（範圍 0.0 ~ {c_dur:.1f} 秒）。"
            )
            if idx > 0:
                chunk_prompt += f"\n前段已偵測曲速約 {detected_bpm} BPM、調性 {detected_key}，請盡量維持一致。"

            logger.info("Chunk %d/%d [%.1fs-%.1fs] sending (%d KB MP3)...", idx + 1, len(chunks), c_start, c_start + c_dur, len(audio_b64) * 3 // 4096)
            try:
                interaction, used_model = _create_interaction_with_retry(
                    client=client,
                    primary_model=chosen_model,
                    input_payload=[
                        {"type": "audio", "data": audio_b64, "mime_type": "audio/mp3"},
                        {"type": "text", "text": chunk_prompt},
                    ],
                    schema=GuitarTranscriptionSchema.model_json_schema(),
                )
                last_used_model = used_model
                if not interaction.output_text:
                    raise RuntimeError("Gemini 回傳空內容")

                parsed = GuitarTranscriptionSchema.model_validate_json(interaction.output_text)
                if gemini_ok_count == 0:
                    if parsed.title and parsed.title.strip():
                        detected_title = parsed.title.strip()
                    if parsed.artist and parsed.artist.strip():
                        detected_artist = parsed.artist.strip()
                    detected_bpm = max(40, min(260, int(parsed.bpm or 120)))
                    detected_key = parsed.key or "C Major"
                    detected_ts = parsed.timeSignature or "4/4"
                if parsed.summary:
                    summaries.append(parsed.summary)

                for c in parsed.chords:
                    shift = 0.0 if (c_start > 5.0 and c.startTime >= c_start - 1.0) else c_start
                    c.startTime = round(max(c_start, min(c_start + c_dur, c.startTime + shift)), 3)
                    c.endTime = round(max(c.startTime + 0.1, min(c_start + c_dur, c.endTime + shift)), 3)
                    c.measure = 0
                    merged_chords.append(c)

                for n in parsed.notes:
                    shift = 0.0 if (c_start > 5.0 and n.time >= c_start - 1.0) else c_start
                    n.time = round(max(c_start, min(c_start + c_dur, n.time + shift)), 3)
                    n.measure = 0
                    n.beat = 0.0
                    merged_notes.append(n)

                gemini_ok_count += 1
                logger.info(
                    "Chunk %d/%d DONE via %s -> +%d chords, +%d notes",
                    idx + 1, len(chunks), used_model, len(parsed.chords), len(parsed.notes),
                )
            except Exception as chunk_err:
                err_text = str(chunk_err)
                if "API_KEY_INVALID" in err_text or "API key not valid" in err_text:
                    raise ValueError(
                        "Gemini API Key 無效，請檢查後重填，或切換至「免費本機離線辨識（免 API Key）」模式。"
                    )
                # 單段若因 503/429 失敗，保留其他成功分段，並自動以本機高精度離線引擎無縫補齊此段！
                logger.warning(
                    "Chunk %d/%d Gemini failed (%s); backfilling this chunk with local DSP engine...",
                    idx + 1, len(chunks), chunk_err,
                )
                from local_analyzer import analyze_audio_locally

                local_res = analyze_audio_locally(
                    media_path=chunk_mp3,
                    source_type=source_type,
                    meta={"title": detected_title, "artist": detected_artist, "duration": c_dur},
                    start_sec=0,
                    end_sec=int(math.ceil(c_dur)),
                    use_ai_stems=not use_separated_guitar,
                    stem_mode=stem_mode,
                )
                if gemini_ok_count == 0 and local_backfill_count == 0:
                    detected_bpm = int(local_res.get("bpm") or 120)
                    detected_key = str(local_res.get("key") or "C Major")

                for lc in local_res.get("chords", []):
                    merged_chords.append(
                        ChordSegment(
                            chord=lc["chord"],
                            measure=0,
                            beat=1.0,
                            startTime=round(c_start + float(lc["startTime"]), 3),
                            endTime=round(min(c_start + c_dur, c_start + float(lc["endTime"])), 3),
                            voicing=lc.get("voicing", ""),
                        )
                    )
                for ln in local_res.get("notes", []):
                    merged_notes.append(
                        GuitarNoteEvent(
                            measure=0,
                            beat=0.0,
                            time=round(c_start + float(ln["time"]), 3),
                            duration=float(ln.get("duration", 0.25)),
                            pitch=ln.get("pitch", "A3"),
                            string=int(ln.get("string", 3)),
                            fret=int(ln.get("fret", 5)),
                            finger=ln.get("finger", ""),
                            technique=ln.get("technique", ""),
                            rhythm=ln.get("rhythm", "8th"),
                        )
                    )
                local_backfill_count += 1
                logger.info(
                    "Chunk %d/%d BACKFILLED via local DSP -> +%d chords, +%d notes",
                    idx + 1, len(chunks), len(local_res.get("chords", [])), len(local_res.get("notes", [])),
                )
        finally:
            chunk_mp3.unlink(missing_ok=True)

        # 批次之間稍停 1 秒，避免瞬間連發撞 RPM
        if idx + 1 < len(chunks):
            time.sleep(1.0)

    mode_note = (
        f"（Gemini 完成 {gemini_ok_count}/{len(chunks)} 段，本機離線引擎補齊 {local_backfill_count} 段）"
        if local_backfill_count > 0
        else f"（Gemini {last_used_model} 完成全部 {gemini_ok_count} 段）"
    )

    combined = GuitarTranscriptionSchema(
        title=detected_title,
        artist=detected_artist,
        bpm=detected_bpm,
        key=detected_key,
        timeSignature=detected_ts,
        summary=(summaries[0] + " " + mode_note) if summaries else f"已完成混合辨識 {mode_note}。",
        chords=merged_chords,
        notes=merged_notes,
    )

    result = _postprocess_transcription(
        raw=combined,
        source_type=source_type,
        duration_hint=total_dur,
        youtube_id=youtube_id,
        video_url=public_media_url,
        fallback_title=meta.get("title"),
        fallback_artist=meta.get("artist"),
    )
    result["guitarStemUrl"] = guitar_stem_url
    result["stemMode"] = stem_mode if use_separated_guitar else None
    result["subtitle"] = (
        f"吉他六線譜 · {last_used_model} + 本機補齊"
        if local_backfill_count > 0
        else (
            f"吉他六線譜 · Demucs 分軌 + {last_used_model}"
            if use_separated_guitar
            else f"吉他六線譜 · {last_used_model} (純音軌分段)"
        )
    )
    return result
