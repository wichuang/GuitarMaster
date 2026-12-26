"""
免 API Key 本機離線音訊辨識引擎 v2 (High-Precision Local DSP Chord & Guitar TAB Recognizer)
升級重點：
1. 支援最長 6 分鐘 (360 秒) 完整曲目，移除 180 音符上限（最高 2,400 音符），解決 40 秒後沒音符的問題。
2. 諧波／打擊音分離 (HPSS)：濾除鼓聲與撥片雜訊，只保留純淨旋律與和聲頻譜。
3. 吉他頻段濾波 + 高解析零填充頻譜 (nfft=16384, df=1.35Hz)：大幅提升低把位與中把位音高精準度。
4. 局部自適應 Onset 門檻：確保整首歌安靜段落與高潮段落都能穩定偵測音符。
5. 結合調性與和弦先驗加權 + Viterbi 動態規劃指板求解，產生自然順手的吉他按法。
"""

from __future__ import annotations
import json
import logging
import math
import subprocess
import time
import uuid
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from scipy.io import wavfile
from scipy.ndimage import median_filter, uniform_filter1d
from scipy.signal import butter, find_peaks, sosfiltfilt, stft

from guitar_engine import NOTE_NAMES_SHARP, midi_to_note_name, optimize_guitar_positions

logger = logging.getLogger("ainotes.local")
BACKEND_DIR = Path(__file__).parent
AUDIO_AI_PYTHON = BACKEND_DIR / ".venv_audio_ai" / "bin" / "python"
AUDIO_AI_WORKER = BACKEND_DIR / "audio_ai_worker.py"
STEMS_CACHE_DIR = BACKEND_DIR / "media_cache" / "stems"

# 常見和弦模板 (相對於根音的半音集合與權重)
CHORD_TEMPLATES: Dict[str, List[Tuple[int, float]]] = {
    "": [(0, 1.0), (4, 0.85), (7, 0.9)],
    "m": [(0, 1.0), (3, 0.85), (7, 0.9)],
    "7": [(0, 1.0), (4, 0.8), (7, 0.85), (10, 0.72)],
    "maj7": [(0, 1.0), (4, 0.8), (7, 0.85), (11, 0.72)],
    "m7": [(0, 1.0), (3, 0.8), (7, 0.85), (10, 0.72)],
    "sus4": [(0, 1.0), (5, 0.82), (7, 0.88)],
    "add9": [(0, 1.0), (2, 0.65), (4, 0.8), (7, 0.85)],
}

CHORD_VOICING_BASE: Dict[str, str] = {
    "C": "x-3-2-0-1-0", "Cm": "x-3-5-5-4-3", "Cmaj7": "x-3-2-0-0-0", "Cm7": "x-3-5-3-4-3", "C7": "x-3-2-3-1-0",
    "D": "x-x-0-2-3-2", "Dm": "x-x-0-2-3-1", "Dmaj7": "x-x-0-2-2-2", "Dm7": "x-x-0-2-1-1", "D7": "x-x-0-2-1-2",
    "E": "0-2-2-1-0-0", "Em": "0-2-2-0-0-0", "Emaj7": "0-2-1-1-0-0", "Em7": "0-2-0-0-0-0", "E7": "0-2-0-1-0-0",
    "F": "1-3-3-2-1-1", "Fm": "1-3-3-1-1-1", "Fmaj7": "x-x-3-2-1-0", "Fm7": "1-3-1-1-1-1", "F7": "1-3-1-2-1-1",
    "G": "3-2-0-0-0-3", "Gm": "3-5-5-3-3-3", "Gmaj7": "3-x-4-4-3-x", "Gm7": "3-5-3-3-3-3", "G7": "3-2-0-0-0-1",
    "A": "x-0-2-2-2-0", "Am": "x-0-2-2-1-0", "Amaj7": "x-0-2-1-2-0", "Am7": "x-0-2-0-1-0", "A7": "x-0-2-0-2-0",
    "B": "x-2-4-4-4-2", "Bm": "x-2-4-4-3-2", "Bmaj7": "x-2-4-3-4-2", "Bm7": "x-2-4-2-3-2", "B7": "x-2-1-2-0-2",
}

MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
MAJOR_SCALE_INTERVALS = {0, 2, 4, 5, 7, 9, 11}
MINOR_SCALE_INTERVALS = {0, 2, 3, 5, 7, 8, 10}


def _decode_to_mono_wav(
    media_path: Path,
    sr: int = 22050,
    start_sec: Optional[int] = None,
    end_sec: Optional[int] = None,
    max_duration: int = 360,
) -> Tuple[np.ndarray, float]:
    """使用 ffmpeg 將任意音訊／影片解碼為 22050Hz 單聲道 float32 陣列（最長支援 6 分鐘）。"""
    tmp_wav = media_path.with_suffix(".dsp.wav")
    start = max(0, int(start_sec or 0))
    if end_sec is not None and end_sec > start:
        dur = min(max_duration, int(end_sec - start))
    else:
        dur = max_duration

    cmd = [
        "ffmpeg", "-y",
        "-ss", str(start),
        "-t", str(dur),
        "-i", str(media_path),
        "-vn", "-ac", "1", "-ar", str(sr),
        "-sample_fmt", "s16",
        str(tmp_wav),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if res.returncode != 0 or not tmp_wav.exists():
        raise RuntimeError(f"音訊解碼失敗：{res.stderr[-250:]}")

    try:
        _, raw = wavfile.read(str(tmp_wav))
        if raw.ndim > 1:
            raw = raw[:, 0]
        y = raw.astype(np.float32) / 32768.0
        peak = float(np.max(np.abs(y))) if len(y) > 0 else 0.0
        if peak > 1e-6:
            y = y / peak
        return y, float(start)
    finally:
        try:
            tmp_wav.unlink(missing_ok=True)
        except Exception:
            pass


def _bandpass_guitar(y: np.ndarray, sr: int, low_hz: float = 110.0, high_hz: float = 2800.0) -> np.ndarray:
    """吉他頻段帶通濾波：壓低大鼓／低音貝斯 (<110Hz) 與鈸高頻雜訊 (>2800Hz)。"""
    sos = butter(4, [low_hz, high_hz], btype="bandpass", fs=sr, output="sos")
    return sosfiltfilt(sos, y).astype(np.float32)


def _hpss_harmonic_mag(mag: np.ndarray, freq_kernel: int = 17, time_kernel: int = 7) -> np.ndarray:
    """
    快速諧波／打擊音分離 (HPSS)：
    - 沿時間軸中值濾波保留旋律持續音（吉他／和聲）
    - 沿頻率軸中值濾波捕捉寬頻瞬間打擊音（鼓／撥片雜訊）
    """
    h_filt = median_filter(mag, size=(1, time_kernel))
    p_filt = median_filter(mag, size=(freq_kernel, 1))
    mask = (h_filt ** 2) / (h_filt ** 2 + p_filt ** 2 + 1e-10)
    return mag * mask


def _estimate_bpm(onset_env: np.ndarray, hop_sec: float) -> int:
    if len(onset_env) < 32:
        return 120
    env = onset_env - np.mean(onset_env)
    ac = np.correlate(env, env, mode="full")[len(env) - 1 :]
    min_lag = max(1, int(round((60.0 / 176.0) / hop_sec)))
    max_lag = min(len(ac) - 1, int(round((60.0 / 68.0) / hop_sec)))
    if max_lag <= min_lag:
        return 120
    window = ac[min_lag : max_lag + 1]
    best_lag = min_lag + int(np.argmax(window))
    bpm = int(round(60.0 / (best_lag * hop_sec)))
    return max(68, min(176, bpm))


def _compute_chroma(freqs: np.ndarray, mag: np.ndarray) -> np.ndarray:
    chroma = np.zeros((12, mag.shape[1]), dtype=np.float32)
    valid = (freqs >= 75.0) & (freqs <= 2400.0)
    v_freqs = freqs[valid]
    v_mag = mag[valid]
    midi_bins = np.round(69.0 + 12.0 * np.log2(v_freqs / 440.0)).astype(int)
    pcs = midi_bins % 12
    for pc in range(12):
        mask = pcs == pc
        if np.any(mask):
            chroma[pc] = np.sum(v_mag[mask] ** 2, axis=0)
    norms = np.linalg.norm(chroma, axis=0, keepdims=True) + 1e-8
    return chroma / norms


def _detect_key(chroma: np.ndarray) -> Tuple[str, int, bool]:
    """回傳 (調性名稱, 根音0..11, 是否為大調)。"""
    mean_c = np.mean(chroma, axis=1)
    best_score = -1e9
    best_key = "C Major"
    best_root = 0
    best_is_major = True
    for root in range(12):
        maj_p = np.roll(MAJOR_PROFILE, root)
        min_p = np.roll(MINOR_PROFILE, root)
        s_maj = float(np.corrcoef(mean_c, maj_p)[0, 1])
        s_min = float(np.corrcoef(mean_c, min_p)[0, 1])
        if s_maj > best_score:
            best_score = s_maj
            best_key = f"{NOTE_NAMES_SHARP[root]} Major"
            best_root = root
            best_is_major = True
        if s_min > best_score:
            best_score = s_min
            best_key = f"{NOTE_NAMES_SHARP[root]} Minor"
            best_root = root
            best_is_major = False
    return best_key, best_root, best_is_major


def _match_chord(vec12: np.ndarray, key_pcs: set[int]) -> Tuple[str, set[int]]:
    norm = np.linalg.norm(vec12)
    if norm < 1e-6:
        return "N.C.", set()
    v = vec12 / norm
    best_name = "C"
    best_pcs: set[int] = {0, 4, 7}
    best_score = -1.0
    for root in range(12):
        root_name = NOTE_NAMES_SHARP[root]
        for suffix, intervals in CHORD_TEMPLATES.items():
            tmpl = np.zeros(12, dtype=np.float32)
            chord_pcs = set()
            for semi, w in intervals:
                pc = (root + semi) % 12
                tmpl[pc] = w
                chord_pcs.add(pc)
            tmpl /= np.linalg.norm(tmpl) + 1e-8
            score = float(np.dot(v, tmpl))
            if suffix in ("", "m"):
                score += 0.03
            elif suffix in ("7", "maj7", "m7"):
                score += 0.015
            # 調內和弦微幅加分
            if root in key_pcs:
                score += 0.02
            if score > best_score:
                best_score = score
                best_name = f"{root_name}{suffix}"
                best_pcs = chord_pcs
    return best_name, best_pcs


def _guess_voicing(chord_name: str) -> str:
    if chord_name in CHORD_VOICING_BASE:
        return CHORD_VOICING_BASE[chord_name]
    root_str = chord_name[:2] if len(chord_name) >= 2 and chord_name[1] in ("#", "b") else chord_name[:1]
    if root_str in NOTE_NAMES_SHARP:
        r_idx = NOTE_NAMES_SHARP.index(root_str)
        fret = (r_idx - 4) % 12
        is_minor = "m" in chord_name[len(root_str) :] and "maj" not in chord_name
        if is_minor:
            return f"{fret}-{fret+2}-{fret+2}-{fret}-{fret}-{fret}"
        return f"{fret}-{fret+2}-{fret+2}-{fret+1}-{fret}-{fret}"
    return "x-0-2-2-2-0"


def _detect_guitar_midi_hires(
    freqs: np.ndarray,
    frame_mag: np.ndarray,
    key_pcs: set[int],
    chord_pcs: set[int],
    prev_midi: Optional[int] = None,
) -> Optional[int]:
    """
    高解析度諧波加權音高偵測 (df ≈ 1.34Hz)：
    - 搜尋吉他主奏常用音域 E2 (40) ~ D6 (86)
    - 要求基頻 f0 本身具足夠能量（避免誤判低八度假音）
    - 搭配調性／當前和弦微幅先驗與旋律連續性，大幅減少八度跳躍誤判
    """
    max_val = float(np.max(frame_mag))
    if max_val < 1e-5:
        return None

    norm_mag = frame_mag / max_val
    df = freqs[1] - freqs[0]
    best_midi = None
    best_score = 0.0

    for midi in range(42, 85):  # F#2 (92Hz) ~ C#6 (1108Hz) — 聚焦吉他實音區避開低音大鼓
        f0 = 440.0 * (2.0 ** ((midi - 69) / 12.0))
        idx0 = int(round(f0 / df))
        if idx0 < 2 or idx0 >= len(norm_mag) - 2:
            continue

        # 基頻本身必須有明顯能量，防止將泛音列誤判為低八度
        f0_amp = float(np.max(norm_mag[idx0 - 1 : idx0 + 2]))
        if f0_amp < 0.08:
            continue

        score = f0_amp * 1.15
        for h, weight in ((2, 0.72), (3, 0.45), (4, 0.25), (5, 0.12)):
            fh = f0 * h
            idx = int(round(fh / df))
            if 1 <= idx < len(norm_mag) - 1:
                score += weight * float(np.max(norm_mag[idx - 1 : idx + 2]))

        # 樂理先驗加權（和弦內音 +10%，調內音 +5%）
        pc = midi % 12
        if pc in chord_pcs:
            score *= 1.10
        elif pc in key_pcs:
            score *= 1.05

        # 吉他主奏音域中心 (G3=55 ~ E5=76) 微幅偏好，避免無故飄到極低/極高八度
        if 52 <= midi <= 78:
            score *= 1.06

        # 與前一個音的旋律連續性（相距一個八度內小幅加分）
        if prev_midi is not None and abs(midi - prev_midi) <= 9:
            score *= 1.05

        if score > best_score:
            best_score = score
            best_midi = midi

    return best_midi if best_score >= 0.32 else None


def _duration_to_rhythm(dur_sec: float, beat_sec: float) -> str:
    beats = dur_sec / max(0.1, beat_sec)
    if beats >= 3.2:
        return "whole"
    if beats >= 1.6:
        return "half"
    if beats >= 0.78:
        return "quarter"
    if beats >= 0.38:
        return "8th"
    return "16th"


def _stem_path_to_public_url(stem_path: Optional[str]) -> Optional[str]:
    """將位於 media_cache 內的分離音軌路徑轉為前端可播放的 /media/... URL。"""
    if not stem_path:
        return None
    try:
        p = Path(stem_path).resolve()
        media_root = (BACKEND_DIR / "media_cache").resolve()
        rel = p.relative_to(media_root)
        return f"/media/{rel.as_posix()}"
    except Exception:
        return None


def _run_demucs_basic_pitch_worker(
    clip_wav: Path,
    use_demucs: bool = True,
    stem_mode: str = "guitar",
    separate_only: bool = False,
) -> Optional[dict]:
    """若本機已安裝 .venv_audio_ai（Demucs + Basic Pitch），呼叫獨立 AI 工作進程進行 6 軌吉他分離與神經網路轉錄。"""
    if not AUDIO_AI_PYTHON.exists() or not AUDIO_AI_WORKER.exists():
        return None

    out_json = clip_wav.with_suffix(".ai.json")
    cmd = [
        str(AUDIO_AI_PYTHON),
        str(AUDIO_AI_WORKER),
        "--input", str(clip_wav),
        "--output", str(out_json),
        "--cache-dir", str(STEMS_CACHE_DIR),
        "--stem-mode", stem_mode,
    ]
    if not use_demucs:
        cmd.append("--skip-demucs")
    if separate_only:
        cmd.append("--separate-only")

    t0 = time.time()
    logger.info(
        "Launching local Audio AI worker (Demucs=%s, stem_mode=%s, separate_only=%s)...",
        use_demucs, stem_mode, separate_only,
    )
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
        if res.stderr:
            for line in res.stderr.strip().splitlines()[-8:]:
                logger.info("[audio_ai] %s", line)
        if res.returncode != 0 or not out_json.exists():
            logger.warning("Audio AI worker failed (code=%d), falling back to DSP.", res.returncode)
            return None
        data = json.loads(out_json.read_text(encoding="utf-8"))
        logger.info(
            "Audio AI worker DONE in %.2fs -> %d notes (Demucs=%s)",
            time.time() - t0,
            len(data.get("notes", [])),
            data.get("usedDemucs"),
        )
        return data
    except Exception as exc:
        logger.warning("Audio AI worker exception (%s), falling back to DSP.", exc)
        return None
    finally:
        out_json.unlink(missing_ok=True)


def separate_guitar_stem_with_demucs(
    media_path: Path,
    start_sec: Optional[int] = None,
    end_sec: Optional[int] = None,
    stem_mode: str = "guitar",
) -> Tuple[Optional[Path], Optional[str]]:
    """
    先透過 Meta Demucs 分離出獨立純吉他音軌（供 Gemini 純音軌模式先分軌再辨識）。
    回傳 (guitar_wav_path, public_guitar_stem_url)；若不可用則回傳 (None, None)。
    """
    if not AUDIO_AI_PYTHON.exists():
        return None, None
    try:
        sr = 22050
        y, offset_sec = _decode_to_mono_wav(
            media_path=media_path,
            sr=sr,
            start_sec=start_sec,
            end_sec=end_sec,
            max_duration=360,
        )
        if len(y) < sr * 0.5:
            return None, None
        clip_wav = media_path.with_name(f"{media_path.stem}_sep_{int(offset_sec)}.wav")
        try:
            wavfile.write(str(clip_wav), sr, np.int16(np.clip(y, -1.0, 1.0) * 32767))
            res = _run_demucs_basic_pitch_worker(
                clip_wav,
                use_demucs=True,
                stem_mode=stem_mode,
                separate_only=True,
            )
        finally:
            clip_wav.unlink(missing_ok=True)
        if res and res.get("guitarWav") and Path(res["guitarWav"]).exists():
            g_path = Path(res["guitarWav"])
            return g_path, _stem_path_to_public_url(str(g_path))
    except Exception as exc:
        logger.warning("separate_guitar_stem_with_demucs skipped (%s)", exc)
    return None, None


def _smooth_chord_segments(
    segments: List[Tuple[float, float, str, set[int]]],
    beat_sec: float,
    bar_sec: float,
) -> Tuple[List[dict], List[Tuple[float, float, set[int]]]]:
    """
    對原始半小節和弦偵測序列進行 3-window 多數決平滑與合併，
    避免單拍雜訊造成和弦每秒亂跳。
    """
    if not segments:
        return [], []

    names = [s[2] for s in segments]
    smoothed_names = list(names)
    for i in range(1, len(names) - 1):
        if names[i - 1] == names[i + 1] and names[i] != names[i - 1]:
            smoothed_names[i] = names[i - 1]

    merged: List[dict] = []
    timeline: List[Tuple[float, float, set[int]]] = []
    for idx, (abs_start, abs_end, _, c_pcs) in enumerate(segments):
        c_name = smoothed_names[idx]
        timeline.append((abs_start, abs_end, c_pcs))
        if merged and merged[-1]["chord"] == c_name:
            merged[-1]["endTime"] = abs_end
        else:
            m_idx = int(abs_start / bar_sec) + 1
            b_pos = round(((abs_start - (m_idx - 1) * bar_sec) / beat_sec) + 1.0, 2)
            if b_pos >= 5.0:
                m_idx += 1
                b_pos = 1.0
            merged.append({
                "chord": c_name,
                "measure": m_idx,
                "beat": b_pos,
                "startTime": abs_start,
                "endTime": abs_end,
                "voicing": _guess_voicing(c_name),
            })

    return merged, timeline


def analyze_audio_locally(
    media_path: Path,
    source_type: str,
    meta: dict,
    youtube_id: Optional[str] = None,
    public_media_url: Optional[str] = None,
    start_sec: Optional[int] = None,
    end_sec: Optional[int] = None,
    use_ai_stems: bool = True,
    stem_mode: str = "guitar",
) -> dict:
    """
    完全離線、免 API Key 的全曲吉他辨識流程：
    - 優先使用 Meta Demucs (htdemucs_6s 6 軌分離純吉他與純和聲) + Spotify Basic Pitch ONNX 複音神經網路
    - 若 AI 環境尚未安裝，自動退回輕量 NumPy/SciPy HPSS 頻譜引擎
    """
    sr = 22050
    y, offset_sec = _decode_to_mono_wav(
        media_path=media_path,
        sr=sr,
        start_sec=start_sec,
        end_sec=end_sec,
        max_duration=360,  # 最長支援 6 分鐘完整曲目
    )
    if len(y) < sr * 0.5:
        raise RuntimeError("音訊長度過短，無法進行辨識。")

    # 嘗試呼叫 Demucs + Basic Pitch 本機 AI 引擎
    ai_result: Optional[dict] = None
    if use_ai_stems and AUDIO_AI_PYTHON.exists():
        clip_wav = media_path.with_name(f"{media_path.stem}_clip_{int(offset_sec)}.wav")
        try:
            wavfile.write(str(clip_wav), sr, np.int16(np.clip(y, -1.0, 1.0) * 32767))
            ai_result = _run_demucs_basic_pitch_worker(
                clip_wav, use_demucs=True, stem_mode=stem_mode
            )
        finally:
            clip_wav.unlink(missing_ok=True)

    guitar_stem_url = _stem_path_to_public_url(
        ai_result.get("guitarWav") if ai_result else None
    )

    # 若 Demucs 分離出無鼓無人聲的純和聲軌，用來做和弦與調性辨識（準確度大幅提升！）
    y_for_chords = y
    if ai_result and ai_result.get("harmonicWav") and Path(ai_result["harmonicWav"]).exists():
        try:
            y_harm, _ = _decode_to_mono_wav(Path(ai_result["harmonicWav"]), sr=sr, max_duration=360)
            if len(y_harm) >= sr * 0.5:
                y_for_chords = y_harm
        except Exception:
            pass

    # 1. 和聲與節奏 STFT (hop=512 ≈ 23.2ms)
    hop = 512
    hop_sec = hop / sr
    freqs_c, times_c, Zxx_full = stft(y_for_chords, fs=sr, nperseg=4096, noverlap=4096 - hop)
    mag_full = np.abs(Zxx_full)
    mag_harm_full = _hpss_harmonic_mag(mag_full)

    # BPM 仍從原曲節奏（含鼓組）估計最準
    freqs_r, _, Zxx_r = stft(y, fs=sr, nperseg=2048, noverlap=2048 - hop)
    mag_r = np.abs(Zxx_r)
    flux_r = np.maximum(0.0, np.diff(np.log1p(mag_r * 10.0), axis=1, prepend=np.log1p(mag_r[:, :1] * 10.0)))
    onset_env_r = np.sum(flux_r, axis=0)
    bpm = _estimate_bpm(onset_env_r, hop_sec)
    beat_sec = 60.0 / bpm
    bar_sec = beat_sec * 4.0

    # 2. Chromagram、調性與全曲和弦進行
    chroma = _compute_chroma(freqs_c, mag_harm_full)
    detected_key, key_root, is_major = _detect_key(chroma)
    intervals = MAJOR_SCALE_INTERVALS if is_major else MINOR_SCALE_INTERVALS
    key_pcs = {(key_root + iv) % 12 for iv in intervals}

    clip_duration = len(y) / sr
    step_sec = beat_sec * 2.0  # 每半小節 (2 拍) 辨識和弦，再經多數決平滑
    raw_segments: List[Tuple[float, float, str, set[int]]] = []

    cur = 0.0
    while cur < clip_duration - 0.15:
        seg_end = min(clip_duration, cur + step_sec)
        mask = (times_c >= cur) & (times_c < seg_end)
        if np.any(mask):
            vec = np.mean(chroma[:, mask], axis=1)
            chord_name, c_pcs = _match_chord(vec, key_pcs)
        else:
            chord_name, c_pcs = "N.C.", set()

        abs_start = round(offset_sec + cur, 3)
        abs_end = round(offset_sec + seg_end, 3)
        raw_segments.append((abs_start, abs_end, chord_name, c_pcs))
        cur += step_sec

    raw_chords, chord_pcs_timeline = _smooth_chord_segments(raw_segments, beat_sec, bar_sec)

    raw_notes: List[dict] = []
    used_neural = bool(ai_result and ai_result.get("notes"))

    if used_neural and ai_result:
        # 使用 Demucs 純吉他軌 + Basic Pitch 神經網路複音音符
        for n in ai_result["notes"][:2400]:
            abs_t = round(offset_sec + float(n["time"]), 3)
            dur = round(max(0.08, min(3.0, float(n["duration"]))), 3)
            midi = int(n["midi"])
            m_idx = int(abs_t / bar_sec) + 1
            b_pos = round(((abs_t - (m_idx - 1) * bar_sec) / beat_sec) + 1.0, 2)
            raw_notes.append({
                "id": f"n{len(raw_notes) + 1}",
                "measure": m_idx,
                "beat": b_pos,
                "time": abs_t,
                "duration": dur,
                "midi": midi,
                "pitch": midi_to_note_name(midi),
                "amplitude": float(n.get("amplitude", 0.8)),
                "rhythm": _duration_to_rhythm(dur, beat_sec),
                "technique": n.get("technique", ""),
            })
    else:
        # 備援：輕量 DSP 吉他頻段濾波 + HPSS + 高解析 FFT
        y_guitar = _bandpass_guitar(y, sr, low_hz=110.0, high_hz=2800.0)
        freqs_hi, times_hi, Zxx_g = stft(
            y_guitar, fs=sr, nperseg=4096, noverlap=4096 - hop, nfft=16384
        )
        mag_g = np.abs(Zxx_g)
        hi_cut = int(np.searchsorted(freqs_hi, 3500.0))
        freqs_hi = freqs_hi[:hi_cut]
        mag_g = mag_g[:hi_cut, :]
        mag_g_harm = _hpss_harmonic_mag(mag_g, freq_kernel=37, time_kernel=5)

        log_mag = np.log1p(mag_g * 12.0)
        flux = np.maximum(0.0, np.diff(log_mag, axis=1, prepend=log_mag[:, :1]))
        onset_env = np.sum(flux, axis=0)
        p99 = float(np.percentile(onset_env, 99)) if len(onset_env) > 0 else 0.0
        if p99 > 1e-8:
            onset_env = np.clip(onset_env / p99, 0.0, 2.0)

        def _get_chord_pcs_at(abs_t: float) -> set[int]:
            for s_t, e_t, pcs in chord_pcs_timeline:
                if s_t <= abs_t < e_t:
                    return pcs
            return set()

        win_frames = max(15, int(round(1.5 / hop_sec)))
        local_mean = uniform_filter1d(onset_env, size=win_frames, mode="nearest")
        adaptive_env = np.maximum(0.0, onset_env - local_mean * 1.05)
        min_dist_frames = max(4, int(round(0.11 / hop_sec)))
        frame_energy = np.mean(mag_g_harm, axis=0)
        noise_floor = max(1e-6, float(np.percentile(frame_energy, 15)) * 1.2)

        peaks, _ = find_peaks(
            adaptive_env,
            height=0.04,
            distance=min_dist_frames,
            prominence=0.03,
        )

        prev_midi: Optional[int] = None
        for i, pk in enumerate(peaks[:2400]):
            if frame_energy[pk] < noise_floor:
                continue
            t_rel = float(times_hi[pk])
            next_t_rel = (
                float(times_hi[peaks[i + 1]])
                if i + 1 < len(peaks)
                else min(clip_duration, t_rel + beat_sec)
            )
            dur = max(0.12, min(2.0, next_t_rel - t_rel))
            f_start = min(mag_g_harm.shape[1] - 1, pk + 1)
            f_end = min(mag_g_harm.shape[1], pk + 7)
            avg_mag = np.mean(mag_g_harm[:, f_start:f_end], axis=1)

            abs_t = round(offset_sec + t_rel, 3)
            c_pcs = _get_chord_pcs_at(abs_t)
            midi = _detect_guitar_midi_hires(
                freqs=freqs_hi,
                frame_mag=avg_mag,
                key_pcs=key_pcs,
                chord_pcs=c_pcs,
                prev_midi=prev_midi,
            )
            if midi is None:
                continue

            prev_midi = midi
            m_idx = int(abs_t / bar_sec) + 1
            b_pos = round(((abs_t - (m_idx - 1) * bar_sec) / beat_sec) + 1.0, 2)
            raw_notes.append({
                "id": f"n{len(raw_notes) + 1}",
                "measure": m_idx,
                "beat": b_pos,
                "time": abs_t,
                "duration": round(dur, 3),
                "midi": midi,
                "pitch": midi_to_note_name(midi),
                "rhythm": _duration_to_rhythm(dur, beat_sec),
                "technique": "",
            })

    # 3. 全域 Viterbi DP 指板把位最佳化
    notes = optimize_guitar_positions(raw_notes)

    # 簡易圓滑音推斷（保留 Basic Pitch 已偵測的推弦 B 與顫音 ~）
    for idx in range(1, len(notes)):
        prev_n = notes[idx - 1]
        cur_n = notes[idx]
        if cur_n.get("technique"):
            continue
        dt = cur_n["time"] - prev_n["time"]
        if cur_n["string"] == prev_n["string"] and dt < beat_sec * 0.55:
            diff = cur_n["fret"] - prev_n["fret"]
            if 1 <= diff <= 3:
                cur_n["technique"] = "H"
                cur_n["techniqueLabel"] = "擊弦 (Hammer-on)"
            elif -3 <= diff <= -1:
                cur_n["technique"] = "P"
                cur_n["techniqueLabel"] = "勾弦 (Pull-off)"

    total_duration = round(max(float(meta.get("duration") or 0.0), offset_sec + clip_duration, 16.0), 2)
    total_measures = max(
        int(math.ceil(total_duration / bar_sec)),
        max((n["measure"] for n in notes), default=1),
        max((c["measure"] for c in raw_chords), default=1),
    )

    subtitle = "吉他六線譜 · Demucs + Basic Pitch AI" if used_neural else "吉他六線譜 · 高精度離線辨識"
    summary_engine = (
        "Meta Demucs 6軌吉他音軌分離 ＋ Spotify Basic Pitch 神經網路複音轉錄 ＋ Viterbi 指板最佳化"
        if used_neural
        else "本機高精度離線引擎（HPSS 諧波分離＋Viterbi 指板最佳化）"
    )

    return {
        "id": f"local-{uuid.uuid4().hex[:8]}",
        "title": meta.get("title") or "Local Guitar Track",
        "artist": (meta.get("artist") or "LOCAL AUDIO AI").upper(),
        "subtitle": subtitle,
        "bpm": bpm,
        "key": detected_key,
        "timeSignature": "4/4",
        "duration": total_duration,
        "totalMeasures": total_measures,
        "sourceType": source_type,
        "youtubeId": youtube_id,
        "videoUrl": public_media_url,
        "guitarStemUrl": guitar_stem_url,
        "stemMode": stem_mode if used_neural else None,
        "summary": f"已透過「{summary_engine}」完成分析：曲速 {bpm} BPM、調性 {detected_key}，共辨識 {len(raw_chords)} 段和弦進行與 {len(notes)} 個吉他音符。",
        "chords": raw_chords,
        "notes": notes,
    }
