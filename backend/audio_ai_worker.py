"""
獨立 Python 3.11 音訊 AI 工作進程 (Meta Demucs 6-Stem 吉他音軌分離 + Spotify Basic Pitch ONNX 複音轉錄)
由主後端透過 backend/.venv_audio_ai/bin/python 呼叫，輸出結構化 JSON。
"""

from __future__ import annotations
import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import List, Optional, Tuple

import numpy as np
import soundfile as sf


def _file_sha1(path: Path) -> str:
    h = hashlib.sha1()
    with path.open("rb") as f:
        while True:
            chunk = f.read(65536)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()[:12]


def _pick_device() -> str:
    try:
        import torch
        if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
            return "mps"
        if torch.cuda.is_available():
            return "cuda"
    except Exception:
        pass
    return "cpu"


def _apply_soft_noise_gate(y: np.ndarray, sr: int) -> np.ndarray:
    """
    對 Demucs 分離後的純吉他軌套用溫和能量閘門，壓低殘留底噪與人聲／鈸漏音，
    大幅降低 Basic Pitch 把殘響誤判成雜訊音符的機率。
    """
    if len(y) < sr * 0.2:
        return y
    win = max(64, int(sr * 0.025))
    sq = y.astype(np.float64) ** 2
    kernel = np.ones(win, dtype=np.float64) / win
    rms = np.sqrt(np.convolve(sq, kernel, mode="same") + 1e-12)
    peak_rms = float(np.percentile(rms, 98))
    if peak_rms < 1e-5:
        return y
    gate_thresh = peak_rms * 0.065  # 約 -24 dB 以下視為殘留漏音
    # 平滑過渡增益 (0.08 ~ 1.0)，避免硬切產生爆音
    ratio = np.clip(rms / (gate_thresh + 1e-9), 0.0, 1.0)
    gain = 0.08 + 0.92 * (ratio ** 1.6)
    return (y * gain).astype(np.float32)


def run_demucs_guitar_separation(
    input_wav: Path,
    cache_dir: Path,
    stem_mode: str = "guitar",
) -> Tuple[Path, Path]:
    """
    使用 Meta Demucs htdemucs_6s（6 軌模型：vocals / drums / bass / guitar / piano / other）
    分離出：
    1. guitar_target_<mode>.wav（獨立純吉他軌，支援 guitar / guitar_plus_other / auto）
    2. harmonic_mix.wav（去除鼓與人聲的純和聲伴奏軌，大幅提升和弦辨識準確度）
    """
    mode = stem_mode if stem_mode in ("guitar", "guitar_plus_other", "auto") else "guitar"
    sig = _file_sha1(input_wav)
    stem_dir = cache_dir / f"demucs_{sig}"
    guitar_out = stem_dir / (
        "guitar_target.wav" if mode == "guitar" else f"guitar_target_{mode}.wav"
    )
    harmonic_out = stem_dir / "harmonic_mix.wav"

    if guitar_out.exists() and harmonic_out.exists():
        print(f"[audio_ai] Demucs cache hit ({mode}): {stem_dir}", file=sys.stderr)
        return guitar_out, harmonic_out

    stem_dir.mkdir(parents=True, exist_ok=True)
    model_out = stem_dir / "htdemucs_6s" / input_wav.stem
    guitar_wav = model_out / "guitar.wav"

    if not guitar_wav.exists():
        device = _pick_device()
        print(f"[audio_ai] Running Demucs htdemucs_6s on device={device} (mode={mode})...", file=sys.stderr)

        cmd = [
            sys.executable,
            "-m", "demucs.separate",
            "-n", "htdemucs_6s",
            "-d", device,
            "-o", str(stem_dir),
            str(input_wav),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0 and device == "mps":
            # 若 MPS 遇相容性問題，自動退回 CPU
            print("[audio_ai] MPS failed, retrying Demucs on CPU...", file=sys.stderr)
            cmd[cmd.index("-d") + 1] = "cpu"
            res = subprocess.run(cmd, capture_output=True, text=True)

        if res.returncode != 0:
            raise RuntimeError(f"Demucs 分離失敗: {res.stderr[-400:]}")

    other_wav = model_out / "other.wav"
    piano_wav = model_out / "piano.wav"
    bass_wav = model_out / "bass.wav"

    if not guitar_wav.exists():
        raise RuntimeError(f"找不到 Demucs 輸出的 guitar.wav ({model_out})")

    g_data, sr = sf.read(str(guitar_wav), dtype="float32")
    g_mono = np.mean(g_data, axis=1) if g_data.ndim > 1 else g_data

    def _read_mono(p: Path) -> np.ndarray:
        if not p.exists():
            return np.zeros_like(g_mono)
        d, _ = sf.read(str(p), dtype="float32")
        m = np.mean(d, axis=1) if d.ndim > 1 else d
        if len(m) < len(g_mono):
            m = np.pad(m, (0, len(g_mono) - len(m)))
        return m[: len(g_mono)]

    o_mono = _read_mono(other_wav)
    p_mono = _read_mono(piano_wav)
    b_mono = _read_mono(bass_wav)

    g_rms = float(np.sqrt(np.mean(g_mono ** 2)))
    o_rms = float(np.sqrt(np.mean(o_mono ** 2)))

    if mode == "guitar":
        # 嚴格獨立純吉他軌（僅在完全無訊號時才微幅補入 other）
        target_guitar = g_mono if g_rms >= 0.004 else (g_mono + 0.35 * o_mono)
    elif mode == "guitar_plus_other":
        # 適合破音電吉他 / 雙吉他 / 爵士吉他（部分吉他能量落在 other 軌，依然完全不含人聲與鼓）
        target_guitar = g_mono + 0.6 * o_mono
    else:
        # auto: 若吉他軌偏弱且 other 能量明顯較高，自動適度補入 other
        if g_rms < 0.015 and o_rms > g_rms * 1.5:
            target_guitar = g_mono + 0.5 * o_mono
        else:
            target_guitar = g_mono

    # 套用能量閘門濾除殘留底噪，再正規化寫出純吉他軌
    gated_guitar = _apply_soft_noise_gate(target_guitar, sr)
    peak_g = float(np.max(np.abs(gated_guitar))) + 1e-8
    sf.write(str(guitar_out), gated_guitar / peak_g * 0.92, sr)

    # 組合無鼓無人聲的純和聲伴奏軌（供和弦辨識）
    harmonic = g_mono + 0.85 * p_mono + 0.75 * o_mono + 0.8 * b_mono
    peak_h = float(np.max(np.abs(harmonic))) + 1e-8
    sf.write(str(harmonic_out), harmonic / peak_h * 0.92, sr)

    print(
        f"[audio_ai] Demucs separation done (mode={mode}): g_rms={g_rms:.4f}, o_rms={o_rms:.4f}",
        file=sys.stderr,
    )
    return guitar_out, harmonic_out


def run_basic_pitch_transcription(audio_wav: Path) -> List[dict]:
    """使用 Spotify Basic Pitch (ONNX) 進行抗雜訊高精度純吉他轉錄。"""
    import basic_pitch
    from basic_pitch import ICASSP_2022_MODEL_PATH
    from basic_pitch.inference import predict

    onnx_path = Path(basic_pitch.__file__).parent / "saved_models" / "icassp_2022" / "nmp.onnx"
    model_path = onnx_path if onnx_path.exists() else ICASSP_2022_MODEL_PATH

    print(f"[audio_ai] Running Basic Pitch ({Path(model_path).name}) on {audio_wav.name}...", file=sys.stderr)
    _, _, note_events = predict(
        str(audio_wav),
        model_or_model_path=model_path,
        onset_threshold=0.62,
        frame_threshold=0.45,
        minimum_note_length=95.0,  # ms，濾除撥片雜音與殘響碎音
        minimum_frequency=82.0,    # E2
        maximum_frequency=1320.0,  # E6
        melodia_trick=True,
    )

    raw_candidates: List[dict] = []
    # note_events 元素: (start_time_s, end_time_s, pitch_midi, amplitude, pitch_bends)
    for ev in sorted(note_events, key=lambda x: (float(x[0]), -float(x[3]))):
        start_s = float(ev[0])
        end_s = float(ev[1])
        midi = int(round(float(ev[2])))
        amp = float(ev[3])
        bends = ev[4] if len(ev) > 4 and ev[4] is not None else []

        if midi < 40 or midi > 86:
            continue
        if amp < 0.34 or (end_s - start_s) < 0.085:
            continue

        # 從 Basic Pitch 的 pitch_bends 偵測推弦 (B) 或顫音 (~)
        technique = ""
        if bends:
            b_arr = np.asarray(bends, dtype=np.float32)
            max_b = float(np.max(b_arr))
            min_b = float(np.min(b_arr))
            if max_b >= 2.0:
                technique = "B"
            elif (max_b - min_b) >= 1.5 and len(b_arr) >= 6:
                diffs = np.diff(b_arr)
                sign_changes = int(np.sum(np.diff(np.sign(diffs)) != 0))
                if sign_changes >= 3:
                    technique = "~"

        raw_candidates.append({
            "time": round(start_s, 3),
            "duration": round(max(0.09, end_s - start_s), 3),
            "midi": midi,
            "amplitude": round(amp, 3),
            "technique": technique,
        })

    # 動態振幅門檻：若音符過密，自動濾除最弱的底部 25% 雜音
    if len(raw_candidates) > 30:
        amps = np.array([n["amplitude"] for n in raw_candidates], dtype=np.float32)
        dyn_floor = max(0.34, float(np.percentile(amps, 25)))
        notes = [n for n in raw_candidates if n["amplitude"] >= dyn_floor]
    else:
        notes = raw_candidates

    # 1. 同音高連續抖動合併（< 110ms 內重複觸發同音高，合併延長）
    # 2. 泛音／琴箱共鳴鬼音過濾（同時間 < 75ms 相差 12 / 19 / 24 半音，濾除較弱鬼音）
    # 3. 同時間點 (< 60ms) 最多保留振幅最強的前 2 個複音
    filtered: List[dict] = []
    for n in notes:
        # 檢查最近同音高抖動
        merged = False
        for prev in reversed(filtered[-6:]):
            if prev["midi"] == n["midi"] and (n["time"] - prev["time"]) < 0.11:
                prev["duration"] = round(max(prev["duration"], (n["time"] + n["duration"]) - prev["time"]), 3)
                prev["amplitude"] = max(prev["amplitude"], n["amplitude"])
                merged = True
                break
        if merged:
            continue

        cluster = [x for x in filtered[-8:] if abs(x["time"] - n["time"]) < 0.075]
        if any(abs(x["midi"] - n["midi"]) in (12, 19, 24) and x["amplitude"] >= n["amplitude"] * 0.85 for x in cluster):
            continue
        close_cluster = [x for x in cluster if abs(x["time"] - n["time"]) < 0.06]
        if len(close_cluster) >= 2:
            continue
        filtered.append(n)

    print(
        f"[audio_ai] Basic Pitch extracted {len(filtered)} clean guitar notes (from {len(raw_candidates)} raw).",
        file=sys.stderr,
    )
    return filtered


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, help="輸入 WAV/音訊路徑")
    parser.add_argument("--output", required=True, help="輸出 JSON 結果路徑")
    parser.add_argument("--cache-dir", required=True, help="Demucs 分離結果快取目錄")
    parser.add_argument(
        "--stem-mode",
        default="guitar",
        choices=["guitar", "guitar_plus_other", "auto"],
        help="分軌策略：guitar（嚴格純吉他）| guitar_plus_other（雙吉他/破音增強）| auto",
    )
    parser.add_argument("--skip-demucs", action="store_true", help="跳過 Demucs 直接執行 Basic Pitch")
    parser.add_argument("--separate-only", action="store_true", help="僅執行 Demucs 分離，不執行 Basic Pitch")
    args = parser.parse_args()

    input_path = Path(args.input)
    output_path = Path(args.output)
    cache_dir = Path(args.cache_dir)
    cache_dir.mkdir(parents=True, exist_ok=True)

    used_demucs = False
    guitar_wav = input_path
    harmonic_wav = input_path

    if not args.skip_demucs:
        guitar_wav, harmonic_wav = run_demucs_guitar_separation(
            input_path, cache_dir, stem_mode=args.stem_mode
        )
        used_demucs = True

    notes = [] if args.separate_only else run_basic_pitch_transcription(guitar_wav)

    payload = {
        "usedDemucs": used_demucs,
        "usedBasicPitch": not args.separate_only,
        "stemMode": args.stem_mode,
        "guitarWav": str(guitar_wav),
        "harmonicWav": str(harmonic_wav),
        "notes": notes,
    }
    output_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
