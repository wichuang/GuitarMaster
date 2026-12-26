"""
影片畫面六線譜／和弦視覺辨識引擎 (Mode A: 本機 macOS Apple Vision OCR | Mode B: Gemini 關鍵影格讀譜)
適用情境：影片本身已包含吉他六線譜 (TAB) 與和弦名稱，直接從畫面讀譜並對齊時間軸，準確率最高！
"""

from __future__ import annotations
import base64
import json
import logging
import math
import re
import subprocess
import tempfile
import uuid
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np

from audio_dsp import MEDIA_DIR, probe_media_duration
from gemini_analyzer import (
    ALLOWED_MODELS,
    ChordSegment,
    GuitarNoteEvent,
    GuitarTranscriptionSchema,
    _create_interaction_with_retry,
    _new_client,
    _postprocess_transcription,
    _resolve_api_key,
)
from guitar_engine import midi_to_note_name, optimize_guitar_positions, string_fret_to_midi
from local_analyzer import (
    MAJOR_SCALE_INTERVALS,
    MINOR_SCALE_INTERVALS,
    _compute_chroma,
    _decode_to_mono_wav,
    _detect_key,
    _estimate_bpm,
    _guess_voicing,
    _hpss_harmonic_mag,
    _match_chord,
)
from scipy.signal import stft

logger = logging.getLogger("ainotes.visual_tab")
BACKEND_DIR = Path(__file__).parent
MACOS_OCR_BIN = BACKEND_DIR / "macos_ocr"

# 音樂和弦正則（支援 Dmaj7, Aadd9/C#, Bbmaj9, F#m7b5, G/A, Csus4 等）
CHORD_REGEX = re.compile(
    r"^[A-G][#♯b♭]?(?:maj|min|m|M|dim|aug|sus|add)?\d*(?:(?:maj|min|m|add|sus|dim|aug)?\d*)*(?:[#b]\d+)?(?:/[A-G][#♯b♭]?)?$"
)

# 格位數字或帶技巧記號的六線譜 token（例如 0, 12, 7h9, 5p3, 5/7, (5), x）
TAB_TOKEN_REGEX = re.compile(r"^(?:\(\d{1,2}\)|[xX]|\d{1,2}(?:[hHpPsS/\\~bB]\d{1,2})?)$")


def _extract_audio_bpm_key_chords(
    video_path: Path,
    start_sec: Optional[int],
    end_sec: Optional[int],
) -> Tuple[int, str, List[dict]]:
    """從影片音軌計算 BPM、調性與備援和弦進行（當畫面未印和弦或 OCR 漏讀時自動補齊）。"""
    try:
        sr = 22050
        y, offset_sec = _decode_to_mono_wav(
            video_path, sr=sr, start_sec=start_sec, end_sec=end_sec, max_duration=180
        )
        hop = 512
        hop_sec = hop / sr
        freqs, times, Zxx = stft(y, fs=sr, nperseg=4096, noverlap=4096 - hop)
        mag = np.abs(Zxx)
        flux = np.maximum(0.0, np.diff(np.log1p(mag * 10.0), axis=1, prepend=np.log1p(mag[:, :1] * 10.0)))
        bpm = _estimate_bpm(np.sum(flux, axis=0), hop_sec)
        beat_sec = 60.0 / bpm
        bar_sec = beat_sec * 4.0

        mag_harm = _hpss_harmonic_mag(mag)
        chroma = _compute_chroma(freqs, mag_harm)
        detected_key, key_root, is_major = _detect_key(chroma)
        intervals = MAJOR_SCALE_INTERVALS if is_major else MINOR_SCALE_INTERVALS
        key_pcs = {(key_root + iv) % 12 for iv in intervals}

        clip_dur = len(y) / sr
        step_sec = beat_sec * 2.0
        chords: List[dict] = []
        cur = 0.0
        while cur < clip_dur - 0.15:
            seg_end = min(clip_dur, cur + step_sec)
            mask = (times >= cur) & (times < seg_end)
            if np.any(mask):
                c_name, _ = _match_chord(np.mean(chroma[:, mask], axis=1), key_pcs)
            else:
                c_name = "C"
            abs_s = round(offset_sec + cur, 3)
            abs_e = round(offset_sec + seg_end, 3)
            if chords and chords[-1]["chord"] == c_name:
                chords[-1]["endTime"] = abs_e
            else:
                m_idx = int(abs_s / bar_sec) + 1
                b_pos = round(((abs_s - (m_idx - 1) * bar_sec) / beat_sec) + 1.0, 2)
                chords.append({
                    "chord": c_name,
                    "measure": m_idx,
                    "beat": b_pos,
                    "startTime": abs_s,
                    "endTime": abs_e,
                    "voicing": _guess_voicing(c_name),
                })
            cur += step_sec
        return bpm, detected_key, chords
    except Exception:
        return 120, "C Major", []


def _extract_bpm_from_video_audio(video_path: Path, start_sec: Optional[int], end_sec: Optional[int]) -> int:
    bpm, _, _ = _extract_audio_bpm_key_chords(video_path, start_sec, end_sec)
    return bpm


def extract_tab_keyframes(
    video_path: Path,
    work_dir: Path,
    start_sec: Optional[int] = None,
    end_sec: Optional[int] = None,
    sample_interval_sec: float = 2.0,
    max_duration: int = 180,
) -> List[dict]:
    """
    從影片依固定間隔抽取關鍵影格，並針對畫面下半部六線譜區域做去重（翻頁／捲動才保留新影格）。
    回傳清單：[{"path": Path, "cropPath": Path, "startTime": float, "endTime": float}, ...]
    """
    total_dur = probe_media_duration(video_path)
    s_start = max(0.0, float(start_sec or 0))
    s_end = min(total_dur, float(end_sec)) if end_sec and end_sec > s_start else min(total_dur, s_start + max_duration)
    if s_end <= s_start + 0.5:
        s_end = s_start + min(30.0, max(5.0, total_dur))
    clip_dur = s_end - s_start

    fps_expr = f"1/{sample_interval_sec}"
    raw_pattern = str(work_dir / "frame_%04d.jpg")
    cmd = [
        "ffmpeg", "-y",
        "-ss", str(s_start),
        "-t", str(clip_dur),
        "-i", str(video_path),
        "-vf", f"fps={fps_expr},scale=1280:-2",
        "-q:v", "3",
        raw_pattern,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if res.returncode != 0:
        raise RuntimeError(f"ffmpeg 關鍵影格擷取失敗: {res.stderr[-250:]}")

    frame_files = sorted(work_dir.glob("frame_*.jpg"))
    if not frame_files:
        raise RuntimeError("無法從影片擷取到任何畫面影格。")

    # 用簡易灰階縮圖比對下半部 TAB 區域差異，去除靜止重複頁（最多保留 20 個關鍵頁）
    def _bottom_signature(img_path: Path) -> np.ndarray:
        raw_bytes = subprocess.run(
            [
                "ffmpeg", "-v", "quiet", "-i", str(img_path),
                "-vf", "crop=iw:ih*0.48:0:ih*0.52,scale=160:48,format=gray",
                "-f", "rawvideo", "pipe:1",
            ],
            capture_output=True,
            timeout=15,
        ).stdout
        if len(raw_bytes) == 160 * 48:
            return np.frombuffer(raw_bytes, dtype=np.uint8).astype(np.float32)
        return np.zeros(160 * 48, dtype=np.float32)

    kept: List[dict] = []
    prev_sig: Optional[np.ndarray] = None

    for idx, fpath in enumerate(frame_files):
        t_sec = round(s_start + idx * sample_interval_sec, 2)
        sig = _bottom_signature(fpath)
        if prev_sig is None:
            is_new = True
        else:
            mad = float(np.mean(np.abs(sig - prev_sig)))
            # 畫面譜面變動明顯（翻頁或捲動超過閾值）或距上一張已超過 8 秒
            elapsed_since_last = t_sec - kept[-1]["startTime"]
            is_new = (mad > 5.5) or (elapsed_since_last >= 8.0)

        if is_new:
            if kept:
                kept[-1]["endTime"] = t_sec
            kept.append({
                "path": fpath,
                "startTime": t_sec,
                "endTime": round(min(s_end, t_sec + sample_interval_sec), 2),
            })
            prev_sig = sig
            if len(kept) >= 24:
                break

    if kept:
        kept[-1]["endTime"] = round(s_end, 2)

    # 幫每一張保留的關鍵影格裁切下半部高解析 TAB 區（供本機 Vision OCR 更精準讀數字）
    for idx, item in enumerate(kept):
        crop_path = work_dir / f"tab_crop_{idx:03d}.png"
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "quiet",
                "-i", str(item["path"]),
                "-vf", "crop=iw:ih*0.52:0:ih*0.48",
                str(crop_path),
            ],
            capture_output=True,
            timeout=15,
        )
        item["cropPath"] = crop_path if crop_path.exists() else item["path"]

    logger.info("Extracted %d deduplicated TAB keyframes from %d raw frames.", len(kept), len(frame_files))
    return kept


def run_macos_vision_ocr(image_path: Path) -> List[dict]:
    """呼叫編譯好的 macOS 原生 Apple Vision OCR 二進位檔，回傳帶座標文字框。"""
    if not MACOS_OCR_BIN.exists():
        raise RuntimeError("尚未編譯 macOS Vision OCR 元件 (backend/macos_ocr)。")
    res = subprocess.run(
        [str(MACOS_OCR_BIN), str(image_path)],
        capture_output=True,
        text=True,
        timeout=25,
    )
    if res.returncode != 0:
        raise RuntimeError(f"macOS Vision OCR 失敗: {res.stderr[-200:]}")
    try:
        return json.loads(res.stdout)
    except json.JSONDecodeError:
        return []


def _parse_ocr_boxes_to_tab(
    boxes: List[dict],
    page_start: float,
    page_end: float,
) -> Tuple[List[dict], List[dict]]:
    """
    將一張 TAB 截圖（畫面下半部 52%）的 Vision OCR 文字框解析為：
    - chords: 位於六線譜上方的和弦名稱清單（支援 D, F#m/C#, Am6/C, B7, Dmaj7, Aadd9/C# 等）
    - notes: 對應第 1~6 弦與格位數字的音符清單
    """
    page_dur = max(0.5, page_end - page_start)
    chords: List[dict] = []
    tab_candidates: List[Tuple[float, float, str]] = []  # (cx, cy, token)
    chord_candidates: List[Tuple[float, float, str]] = []  # (cx, cy, token)

    # 先找出左側弦名錨點 (e, B, G, D, A, E) 或 TAB 直排字樣來定位六線譜 Y 軸範圍
    string_label_ys: List[float] = []
    tab_marker_ys: List[float] = []

    for b in boxes:
        raw_txt = b["text"].strip()
        if not raw_txt:
            continue
        cy = b["y"] + b["h"] / 2.0
        if b["x"] < 0.08:
            if raw_txt in ("e", "E", "B", "G", "D", "A"):
                string_label_ys.append(cy)
            elif raw_txt.upper() in ("T", "A", "B", "TAB"):
                tab_marker_ys.append(cy)

        # 拆開可能連在一起的 token（保留和弦中的 / # b 符號，不拆 '/'）
        normalized = raw_txt.replace("♯", "#").replace("♭", "b")
        tokens = re.split(r"[\s—–-]+", normalized)
        n_tok = max(1, len(tokens))
        for t_idx, tok in enumerate(tokens):
            tok = tok.strip()
            if not tok:
                continue
            tok_x = b["x"] + b["w"] * ((t_idx + 0.5) / n_tok)

            # 1. 候選和弦（稍後會依六線譜 top_y 過濾，確保無論六線譜在畫面 30% 還是 70% 處都抓得到！）
            if len(tok) <= 14 and CHORD_REGEX.match(tok) and tok[0].isupper():
                chord_candidates.append((tok_x, cy, tok))
                continue

            # 2. 六線譜格位數字區 (cx >= 0.04)
            if tok_x >= 0.04 and TAB_TOKEN_REGEX.match(tok):
                # 排除前導零兩位數小節號 (01, 02...)
                if len(tok) == 2 and tok.startswith("0"):
                    continue
                tab_candidates.append((tok_x, cy, tok))

    # 計算 6 條弦的 Y 軸範圍 (top_y = 第1弦 e, bottom_y = 第6弦 E)
    if len(string_label_ys) >= 4:
        top_y = min(string_label_ys)
        bot_y = max(string_label_ys)
    elif len(tab_candidates) >= 3:
        ys = [c[1] for c in tab_candidates]
        top_y = float(np.percentile(ys, 5))
        bot_y = float(np.percentile(ys, 95))
        if bot_y - top_y < 0.14:
            mid = (top_y + bot_y) / 2.0
            top_y = max(0.25, mid - 0.12)
            bot_y = min(0.92, mid + 0.12)
    elif len(tab_marker_ys) >= 2:
        top_y = min(tab_marker_ys)
        bot_y = max(tab_marker_ys)
    else:
        top_y, bot_y = 0.38, 0.82

    # 只保留位於六線譜上方（cy < top_y + 0.015）的和弦，避免把左側弦名 B/G/D/A/E 當成和弦
    for tok_x, cy, tok in sorted(chord_candidates, key=lambda item: item[0]):
        if cy > top_y + 0.015:
            continue
        # 若在最左側且只有單一字母且與弦名區非常接近，才跳過
        if len(tok) == 1 and tok_x < 0.03 and cy > top_y - 0.03:
            continue
        rel_x = max(0.0, min(0.98, (tok_x - 0.03) / 0.92))
        chords.append({
            "chord": tok,
            "startTime": round(page_start + rel_x * page_dur, 3),
            "endTime": round(page_end, 3),
            "voicing": _guess_voicing(tok),
        })

    span_y = max(0.14, bot_y - top_y)
    notes: List[dict] = []

    for tok_x, cy, tok in sorted(tab_candidates, key=lambda item: item[0]):
        norm_y = (cy - top_y) / span_y
        if norm_y < -0.25 or norm_y > 1.25:
            continue
        string_num = int(round(max(0.0, min(1.0, norm_y)) * 5)) + 1  # 1..6
        rel_x = max(0.0, min(0.98, (tok_x - 0.04) / 0.91))
        note_time = round(page_start + rel_x * page_dur, 3)

        # 解析格位數字與技巧
        tech = ""
        fret = 0
        if tok.lower() == "x":
            tech = "X"
            fret = 0
        elif tok.startswith("(") and tok.endswith(")"):
            tech = "G"
            fret = int(tok[1:-1])
        else:
            m = re.match(r"^(\d{1,2})(?:([hHpPsS/\\~bB])(\d{1,2}))?$", tok)
            if not m:
                continue
            fret = int(m.group(1))
            if fret > 24:
                continue
            if m.group(2) and m.group(3):
                sym = m.group(2).upper()
                fret2 = int(m.group(3))
                midi1 = string_fret_to_midi(string_num, fret)
                notes.append({
                    "time": note_time,
                    "duration": 0.22,
                    "string": string_num,
                    "fret": fret,
                    "midi": midi1,
                    "pitch": midi_to_note_name(midi1),
                    "technique": "",
                    "rhythm": "8th",
                })
                if fret2 <= 24:
                    midi2 = string_fret_to_midi(string_num, fret2)
                    notes.append({
                        "time": round(min(page_end - 0.05, note_time + 0.16), 3),
                        "duration": 0.25,
                        "string": string_num,
                        "fret": fret2,
                        "midi": midi2,
                        "pitch": midi_to_note_name(midi2),
                        "technique": sym if sym in ("H", "P", "/", "\\", "B", "~") else "H",
                        "rhythm": "8th",
                    })
                continue

        midi = string_fret_to_midi(string_num, fret)
        notes.append({
            "time": note_time,
            "duration": 0.35,
            "string": string_num,
            "fret": fret,
            "midi": midi,
            "pitch": midi_to_note_name(midi),
            "technique": tech,
            "rhythm": "8th",
        })

    return chords, notes


def detect_video_has_printed_tab(
    video_path: Path,
    start_sec: Optional[int] = None,
    end_sec: Optional[int] = None,
) -> dict:
    """
    快速抽 2 張代表性畫面（約 25% 與 55% 處）用 macOS Vision OCR 掃描，
    自動判斷該影片是否「本身印有六線譜／和弦字幕」。
    """
    total_dur = probe_media_duration(video_path)
    s_start = max(0.0, float(start_sec or 0))
    s_end = min(total_dur, float(end_sec)) if end_sec and end_sec > s_start else min(total_dur, s_start + 120.0)
    span = max(2.0, s_end - s_start)
    probe_times = [round(s_start + span * 0.25, 2), round(s_start + span * 0.55, 2)]

    found_chords = 0
    found_notes = 0
    sample_chords: List[str] = []

    if not MACOS_OCR_BIN.exists():
        return {
            "hasPrintedTab": False,
            "detectedType": "performance_audio",
            "reason": "未找到 Vision OCR 工具，改走音訊 AI 辨識",
        }

    with tempfile.TemporaryDirectory(prefix="ainotes_probe_") as tmp:
        tmp_dir = Path(tmp)
        for idx, t_s in enumerate(probe_times):
            crop_p = tmp_dir / f"probe_{idx}.png"
            res = subprocess.run(
                [
                    "ffmpeg", "-y", "-v", "quiet",
                    "-ss", str(t_s),
                    "-i", str(video_path),
                    "-frames:v", "1",
                    "-vf", "scale=1280:-2,crop=iw:ih*0.52:0:ih*0.48",
                    str(crop_p),
                ],
                capture_output=True,
                timeout=15,
            )
            if res.returncode != 0 or not crop_p.exists():
                continue
            try:
                boxes = run_macos_vision_ocr(crop_p)
                c_list, n_list = _parse_ocr_boxes_to_tab(boxes, t_s, t_s + 2.0)
                found_chords += len(c_list)
                found_notes += len(n_list)
                for c in c_list[:4]:
                    if c["chord"] not in sample_chords:
                        sample_chords.append(c["chord"])
            except Exception as exc:
                logger.warning("Auto-detect OCR probe failed at %.1fs: %s", t_s, exc)

    has_tab = (found_chords >= 2) or (found_notes >= 4) or (found_chords >= 1 and found_notes >= 2)
    logger.info(
        "Auto-detect video type: hasPrintedTab=%s (chords=%d %s, notes=%d)",
        has_tab, found_chords, sample_chords, found_notes,
    )
    return {
        "hasPrintedTab": has_tab,
        "detectedType": "printed_tab" if has_tab else "performance_audio",
        "foundChords": found_chords,
        "foundNotes": found_notes,
        "sampleChords": sample_chords,
    }


def analyze_video_tab_local(
    video_path: Path,
    source_type: str,
    meta: dict,
    youtube_id: Optional[str] = None,
    public_media_url: Optional[str] = None,
    start_sec: Optional[int] = None,
    end_sec: Optional[int] = None,
) -> dict:
    """
    Mode A：免 API Key 本機 macOS Apple Vision OCR 畫面讀譜引擎。
    直接讀取影片畫面中的六線譜格位數字與和弦名稱，並對齊時間軸。
    """
    bpm, detected_key, audio_chords = _extract_audio_bpm_key_chords(video_path, start_sec, end_sec)
    beat_sec = 60.0 / bpm
    bar_sec = beat_sec * 4.0

    all_chords: List[dict] = []
    all_notes: List[dict] = []

    with tempfile.TemporaryDirectory(prefix="ainotes_ocr_") as tmp:
        keyframes = extract_tab_keyframes(
            video_path=video_path,
            work_dir=Path(tmp),
            start_sec=start_sec,
            end_sec=end_sec,
            sample_interval_sec=2.0,
        )
        for idx, kf in enumerate(keyframes):
            boxes = run_macos_vision_ocr(kf["cropPath"])
            c_list, n_list = _parse_ocr_boxes_to_tab(boxes, kf["startTime"], kf["endTime"])
            all_chords.extend(c_list)
            all_notes.extend(n_list)
            logger.info(
                "Local Vision OCR frame %d/%d [%.1fs-%.1fs]: +%d chords, +%d notes",
                idx + 1, len(keyframes), kf["startTime"], kf["endTime"], len(c_list), len(n_list),
            )

    # 整理和弦時間軸（若畫面未讀到和弦，自動以音軌和弦補齊，絕不空白！）
    all_chords.sort(key=lambda c: c["startTime"])
    merged_chords: List[dict] = []
    for c in all_chords:
        if merged_chords and merged_chords[-1]["chord"] == c["chord"] and c["startTime"] - merged_chords[-1]["startTime"] < 2.0:
            merged_chords[-1]["endTime"] = max(merged_chords[-1]["endTime"], c["endTime"])
        else:
            if merged_chords:
                merged_chords[-1]["endTime"] = max(merged_chords[-1]["startTime"] + 0.2, c["startTime"])
            m_idx = int(c["startTime"] / bar_sec) + 1
            b_pos = round(((c["startTime"] - (m_idx - 1) * bar_sec) / beat_sec) + 1.0, 2)
            c["measure"] = m_idx
            c["beat"] = b_pos
            merged_chords.append(c)

    if not merged_chords and audio_chords:
        logger.info("No OCR chords found; backfilling %d chords from audio chromagram.", len(audio_chords))
        merged_chords = audio_chords

    # 整理音符並透過 guitar_engine 補齊指法與顯示標籤（保留畫面讀到的精確弦位與格位！）
    all_notes.sort(key=lambda n: (n["time"], n["string"]))
    for i, n in enumerate(all_notes):
        n["id"] = f"n{i + 1}"
        if i + 1 < len(all_notes):
            gap = all_notes[i + 1]["time"] - n["time"]
            if gap > 0.08:
                n["duration"] = round(min(1.5, gap), 3)
        m_idx = int(n["time"] / bar_sec) + 1
        b_pos = round(((n["time"] - (m_idx - 1) * bar_sec) / beat_sec) + 1.0, 2)
        n["measure"] = m_idx
        n["beat"] = b_pos

    notes = optimize_guitar_positions(all_notes)

    total_duration = round(max(float(meta.get("duration") or 60.0), max((n["time"] for n in notes), default=16.0)), 2)
    total_measures = max(
        int(math.ceil(total_duration / bar_sec)),
        max((n["measure"] for n in notes), default=1),
        max((c["measure"] for c in merged_chords), default=1),
    )

    return {
        "id": f"ocr-{uuid.uuid4().hex[:8]}",
        "title": meta.get("title") or "Visual TAB Track",
        "artist": (meta.get("artist") or "APPLE VISION OCR").upper(),
        "subtitle": "吉他六線譜 · 本機畫面讀譜 (Vision OCR)",
        "bpm": bpm,
        "key": detected_key,
        "timeSignature": "4/4",
        "duration": total_duration,
        "totalMeasures": total_measures,
        "sourceType": source_type,
        "youtubeId": youtube_id,
        "videoUrl": public_media_url,
        "summary": f"已透過本機 macOS Apple Vision OCR 直接讀取影片畫面六線譜與和弦：曲速約 {bpm} BPM，共讀出 {len(merged_chords)} 個和弦標記與 {len(notes)} 個精確弦位／格位音符。",
        "chords": merged_chords,
        "notes": notes,
    }


VISUAL_GEMINI_PROMPT = """你是一位專業的吉他六線譜視覺讀譜師。
下面附上這段吉他演奏影片依時間順序擷取的關鍵畫面截圖（每張圖都標示了對應的影片時間區間 [startTime ~ endTime]）。
畫面中本身印有「吉他六線譜 (e B G D A E)」與「和弦名稱（可能在六線譜上方或右上角面板）」。

請嚴格遵守以下要求：
1. **直接精準照抄畫面上的和弦名稱**（例如 Dmaj7, Aadd9/C#, Bbmaj9, Am7, Gm7, G/A），依每張圖標示的影片秒數區間由左到右均勻分配 `startTime` 與 `endTime`。
2. **直接精準照抄六線譜 6 條弦上的格位數字**：
   - `string` 必須完全符合畫面上的弦線位置：`1` = 最上方細 `e` 弦、`2` = `B`、`3` = `G`、`4` = `D`、`5` = `A`、`6` = 最下方粗 `E` 弦。
   - `fret` 必須完全符合畫面上印出的數字（`0`~`24`）。
   - 若畫面上印有技巧記號（`H` 擊弦、`P` 勾弦、`/` 滑音、`~` 顫音、`↗`/`b` 推弦、`( )` 幽靈音、`×` 消音），請準確填入 `technique`。
   - 依每個音符在該張六線譜從左到右的水平位置，將 `time` 線性對應到該張圖標示的時間區間 `[startTime ~ endTime]`（必須使用影片原始絕對秒數）。
3. 若畫面上有顯示曲名、演奏者、BPM 或拍號，請一併精準讀出。
4. `summary` 請用繁體中文簡短說明這段譜面的特色。
"""


def analyze_video_tab_gemini(
    video_path: Path,
    source_type: str,
    meta: dict,
    youtube_id: Optional[str] = None,
    public_media_url: Optional[str] = None,
    api_key: Optional[str] = None,
    model: str = "gemini-3.5-flash-lite",
    start_sec: Optional[int] = None,
    end_sec: Optional[int] = None,
) -> dict:
    """
    Mode B：Gemini 關鍵影格視覺讀譜引擎（省 90%+ Token，且直接照抄畫面六線譜與複雜和弦！）。
    若某批次遇 503/429 失敗，自動用 Mode A (macOS Apple Vision OCR) 無縫補齊該批次！
    """
    key = _resolve_api_key(api_key)
    chosen_model = model if model in ALLOWED_MODELS else "gemini-3.5-flash-lite"
    client = _new_client(key, timeout_ms=45_000)

    bpm_est = _extract_bpm_from_video_audio(video_path, start_sec, end_sec)
    total_dur = float(meta.get("duration") or probe_media_duration(video_path))

    merged_chords: List[ChordSegment] = []
    merged_notes: List[GuitarNoteEvent] = []
    detected_title = meta.get("title") or "Visual TAB Track"
    detected_artist = meta.get("artist") or "Unknown Artist"
    detected_bpm = bpm_est
    detected_key = "C Major"
    detected_ts = "4/4"
    summaries: List[str] = []
    last_used_model = chosen_model
    gemini_batches_ok = 0
    ocr_backfill_batches = 0

    with tempfile.TemporaryDirectory(prefix="ainotes_vgem_") as tmp:
        keyframes = extract_tab_keyframes(
            video_path=video_path,
            work_dir=Path(tmp),
            start_sec=start_sec,
            end_sec=end_sec,
            sample_interval_sec=2.0,
        )

        # 每 4 張截圖為 1 批送給 Gemini（圖片小、省 Token、讀譜準確率極高）
        batch_size = 4
        batches = [keyframes[i : i + batch_size] for i in range(0, len(keyframes), batch_size)]
        consecutive_gemini_failures = 0

        for b_idx, batch in enumerate(batches):
            def _backfill_batch_with_ocr() -> None:
                for kf in batch:
                    try:
                        boxes = run_macos_vision_ocr(kf["cropPath"])
                        c_list, n_list = _parse_ocr_boxes_to_tab(boxes, kf["startTime"], kf["endTime"])
                        for lc in c_list:
                            merged_chords.append(
                                ChordSegment(
                                    chord=lc["chord"],
                                    measure=0,
                                    beat=1.0,
                                    startTime=lc["startTime"],
                                    endTime=lc["endTime"],
                                    voicing=lc.get("voicing", ""),
                                )
                            )
                        for ln in n_list:
                            merged_notes.append(
                                GuitarNoteEvent(
                                    measure=0,
                                    beat=0.0,
                                    time=ln["time"],
                                    duration=ln["duration"],
                                    pitch=ln["pitch"],
                                    string=ln["string"],
                                    fret=ln["fret"],
                                    technique=ln.get("technique", ""),
                                    rhythm=ln.get("rhythm", "8th"),
                                )
                            )
                    except Exception:
                        pass

            # 若連續 2 批 Gemini 全數失敗，直接對剩餘批次使用本機 Vision OCR，避免浪費數分鐘等待
            if consecutive_gemini_failures >= 2:
                logger.info(
                    "Visual Gemini circuit-open (consecutive failures=%d); fast-backfilling batch %d/%d with macOS Vision OCR.",
                    consecutive_gemini_failures, b_idx + 1, len(batches),
                )
                _backfill_batch_with_ocr()
                ocr_backfill_batches += 1
                continue

            input_parts: List[dict] = []
            desc_lines = [
                f"{VISUAL_GEMINI_PROMPT}",
                f"參考曲名：{detected_title}",
                f"參考演奏者：{detected_artist}",
                f"這是第 {b_idx + 1}/{len(batches)} 批截圖，各圖對應的影片時間區間如下：",
            ]
            for f_i, kf in enumerate(batch):
                desc_lines.append(
                    f"- 圖 {f_i + 1}：影片時間 {kf['startTime']:.1f}s ~ {kf['endTime']:.1f}s"
                )
                img_b64 = base64.b64encode(kf["path"].read_bytes()).decode("utf-8")
                input_parts.append({
                    "type": "image",
                    "data": img_b64,
                    "mime_type": "image/jpeg",
                })
            input_parts.append({"type": "text", "text": "\n".join(desc_lines)})

            logger.info(
                "Visual Gemini batch %d/%d (%d frames, %.1fs..%.1fs) sending...",
                b_idx + 1, len(batches), len(batch), batch[0]["startTime"], batch[-1]["endTime"],
            )
            try:
                interaction, used_model = _create_interaction_with_retry(
                    client=client,
                    primary_model=chosen_model,
                    input_payload=input_parts,
                    schema=GuitarTranscriptionSchema.model_json_schema(),
                )
                last_used_model = used_model
                if not interaction.output_text:
                    raise RuntimeError("Gemini 回傳空內容")

                parsed = GuitarTranscriptionSchema.model_validate_json(interaction.output_text)
                if gemini_batches_ok == 0:
                    if parsed.title and parsed.title.strip():
                        detected_title = parsed.title.strip()
                    if parsed.artist and parsed.artist.strip():
                        detected_artist = parsed.artist.strip()
                    if parsed.bpm and 40 <= parsed.bpm <= 260:
                        detected_bpm = int(parsed.bpm)
                    if parsed.key:
                        detected_key = parsed.key
                    if parsed.timeSignature:
                        detected_ts = parsed.timeSignature
                if parsed.summary:
                    summaries.append(parsed.summary)

                b_start = batch[0]["startTime"]
                b_end = batch[-1]["endTime"]
                for c in parsed.chords:
                    c.startTime = round(max(b_start, min(b_end, c.startTime)), 3)
                    c.endTime = round(max(c.startTime + 0.1, min(b_end, c.endTime)), 3)
                    c.measure = 0
                    merged_chords.append(c)
                for n in parsed.notes:
                    n.time = round(max(b_start, min(b_end, n.time)), 3)
                    n.measure = 0
                    n.beat = 0.0
                    merged_notes.append(n)

                gemini_batches_ok += 1
                consecutive_gemini_failures = 0
                logger.info(
                    "Visual Gemini batch %d/%d DONE via %s -> +%d chords, +%d notes",
                    b_idx + 1, len(batches), used_model, len(parsed.chords), len(parsed.notes),
                )
            except Exception as err:
                consecutive_gemini_failures += 1
                logger.warning(
                    "Visual Gemini batch %d/%d failed (%s); backfilling with macOS Vision OCR...",
                    b_idx + 1, len(batches), err,
                )
                _backfill_batch_with_ocr()
                ocr_backfill_batches += 1

    mode_note = (
        f"（Gemini 視覺讀譜完成 {gemini_batches_ok}/{len(batches)} 批，本機 Vision OCR 補齊 {ocr_backfill_batches} 批）"
        if ocr_backfill_batches > 0
        else f"（Gemini {last_used_model} 關鍵影格視覺讀譜完成全部 {gemini_batches_ok} 批）"
    )

    combined = GuitarTranscriptionSchema(
        title=detected_title,
        artist=detected_artist,
        bpm=detected_bpm,
        key=detected_key,
        timeSignature=detected_ts,
        summary=(summaries[0] + " " + mode_note) if summaries else f"已完成影片畫面讀譜 {mode_note}。",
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
    result["subtitle"] = (
        f"吉他六線譜 · {last_used_model} + Vision OCR"
        if ocr_backfill_batches > 0
        else f"吉他六線譜 · {last_used_model} (畫面截圖讀譜)"
    )
    return result
