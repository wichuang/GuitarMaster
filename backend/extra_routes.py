import glob
import io
import json
import mimetypes
import os
import re
import subprocess
import tempfile
import zipfile
import xml.etree.ElementTree as ET
from datetime import datetime
from pathlib import Path
from typing import List, Optional
from urllib.parse import quote

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from jianpu_ocr_parser import parse_ocr_pages

router = APIRouter()

BACKEND_DIR = Path(__file__).resolve().parent
MACOS_OCR_BIN = BACKEND_DIR / "macos_ocr"

STANDARD_STRING_MIDI = {1: 64, 2: 59, 3: 55, 4: 50, 5: 45, 6: 40}
CHORD_TOKEN_RE = re.compile(
    r"\b([A-G](?:#|b)?(?:maj7|maj9|m7b5|dim7|dim|aug|sus2|sus4|7sus4|add9|m9|m7|m6|m|7|9|11|13|6|5)?(?:/[A-G](?:#|b)?)?)\b"
)


def _detect_gdrive_dir() -> Optional[str]:
    home = Path.home()
    candidates = sorted(glob.glob(str(home / "Library" / "CloudStorage" / "GoogleDrive-*" / "My Drive")))
    if not candidates:
        candidates = sorted(glob.glob(str(home / "Library" / "CloudStorage" / "GoogleDrive-*" / "我的雲端硬碟")))
    if candidates:
        return str(Path(candidates[0]) / "GuitarMaster")
    fallback = home / "Google Drive" / "My Drive"
    if fallback.exists():
        return str(fallback / "GuitarMaster")
    return None


@router.get("/api/storage/gdrive")
async def get_gdrive_status():
    gdrive_dir = _detect_gdrive_dir()
    local_dir = str(Path.home() / "Documents" / "GuitarMaster")
    return {
        "detected": bool(gdrive_dir),
        "gdriveDir": gdrive_dir or local_dir,
        "localDir": local_dir,
    }


class SaveScoreRequest(BaseModel):
    filename: str
    content: str
    target: str = "gdrive"  # "gdrive" | "local" | "custom"
    customDir: Optional[str] = None


def _resolve_base_storage_dir(custom_dir: Optional[str] = None) -> Path:
    if custom_dir and custom_dir.strip():
        return Path(os.path.expanduser(custom_dir.strip())).resolve()
    detected = _detect_gdrive_dir()
    if detected:
        return Path(detected)
    return Path.home() / "Documents" / "GuitarMaster"


def _archive_bytes_to_subdir(
    data: bytes,
    filename: str,
    category: str,
    custom_dir: Optional[str] = None,
) -> dict:
    """Archive an original uploaded file into Google Drive (or local fallback) subfolder."""
    safe_cat = re.sub(r"[^a-zA-Z0-9_-]+", "_", category).strip("_") or "others"
    safe_name = re.sub(r'[\\/:*?"<>|]+', "_", filename or "original.bin").strip() or "original.bin"
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    base_dir = _resolve_base_storage_dir(custom_dir)
    sub_dir = base_dir / "originals" / safe_cat
    sub_dir.mkdir(parents=True, exist_ok=True)
    out_path = sub_dir / f"{stamp}_{safe_name}"
    out_path.write_bytes(data)
    return {
        "name": safe_name,
        "category": safe_cat,
        "savedPath": str(out_path),
        "viewUrl": f"/api/ai/storage/original?path={quote(str(out_path))}",
    }


@router.post("/api/storage/archive-original")
async def archive_original_file(
    category: str = Form("video_audio"),
    custom_dir: Optional[str] = Form(None),
    source_url: Optional[str] = Form(None),
    title: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
):
    try:
        if file is not None:
            raw = await file.read()
            info = _archive_bytes_to_subdir(raw, file.filename or "media.bin", category, custom_dir)
            return {"ok": True, **info}
        if source_url and source_url.strip():
            safe_title = re.sub(r'[\\/:*?"<>|]+', "_", (title or "video_link")).strip() or "video_link"
            content = f"[InternetShortcut]\nURL={source_url.strip()}\n"
            info = _archive_bytes_to_subdir(content.encode("utf-8"), f"{safe_title}.url", category, custom_dir)
            return {"ok": True, **info, "externalUrl": source_url.strip()}
        raise HTTPException(status_code=400, detail="請提供要歸檔的原始檔案或網址。")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"原始檔案備份失敗：{exc}")


@router.get("/api/storage/original")
async def serve_archived_original(path: str = Query(...)):
    target = Path(path).resolve()
    allowed_roots = [
        (Path.home() / "Documents" / "GuitarMaster").resolve(),
        (BACKEND_DIR / "media_cache").resolve(),
    ]
    gdrive = _detect_gdrive_dir()
    if gdrive:
        allowed_roots.append(Path(gdrive).resolve())
    # Allow user custom dir under home if inside a GuitarMaster folder
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="找不到原始檔案。")
    in_allowed = any(str(target).startswith(str(root)) for root in allowed_roots) or "GuitarMaster" in str(target)
    if not in_allowed:
        raise HTTPException(status_code=403, detail="不允許存取此目錄以外的檔案。")
    media_type, _ = mimetypes.guess_type(str(target))
    return FileResponse(str(target), media_type=media_type or "application/octet-stream", filename=target.name)


@router.post("/api/storage/save")
async def save_score_to_disk(req: SaveScoreRequest):
    safe_name = re.sub(r'[\\/:*?"<>|]+', "_", req.filename).strip() or "guitarmaster_score.json"
    if req.target == "custom" and req.customDir:
        target_dir = Path(os.path.expanduser(req.customDir)).resolve()
    elif req.target == "gdrive":
        detected = _detect_gdrive_dir()
        if not detected:
            raise HTTPException(
                status_code=400,
                detail="找不到 macOS Google Drive 同步資料夾，請改用「自訂路徑」指定本機或雲端目錄。",
            )
        target_dir = Path(detected)
    else:
        target_dir = Path.home() / "Documents" / "GuitarMaster"

    try:
        target_dir.mkdir(parents=True, exist_ok=True)
        out_path = target_dir / safe_name
        out_path.write_text(req.content, encoding="utf-8")
        return {"ok": True, "savedPath": str(out_path), "directory": str(target_dir)}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"寫入檔案失敗：{exc}")


def _run_macos_ocr_structured(image_path: str) -> dict:
    if not MACOS_OCR_BIN.exists():
        return {"width": 0, "height": 0, "boxes": []}
    try:
        proc = subprocess.run(
            [str(MACOS_OCR_BIN), image_path],
            capture_output=True,
            text=True,
            timeout=35,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return {"width": 0, "height": 0, "boxes": []}
        parsed = json.loads(proc.stdout)
        if isinstance(parsed, dict) and "boxes" in parsed:
            return parsed
        if isinstance(parsed, list):
            return {"width": 0, "height": 0, "boxes": parsed}
        return {"width": 0, "height": 0, "boxes": []}
    except Exception:
        return {"width": 0, "height": 0, "boxes": []}


@router.post("/api/analyze/image")
async def analyze_score_images(
    files: List[UploadFile] = File(...),
    engine: str = Form("local"),
    score_type: str = Form("auto"),
    bpm: int = Form(96),
    gemini_api_key: Optional[str] = Form(None),
    gemini_model: Optional[str] = Form("gemini-4-hydrogen"),
    custom_dir: Optional[str] = Form(None),
):
    if not files:
        raise HTTPException(status_code=400, detail="請至少上傳一張樂譜圖片。")

    tmp_paths: List[str] = []
    archived_originals: List[dict] = []
    try:
        for idx, f in enumerate(files):
            suffix = Path(f.filename or "score.png").suffix or ".png"
            data = await f.read()
            tf = tempfile.NamedTemporaryFile(delete=False, suffix=suffix)
            tf.write(data)
            tf.close()
            tmp_paths.append(tf.name)
            try:
                orig_name = f.filename or f"ocr_page_{idx + 1}{suffix}"
                archived_originals.append(
                    _archive_bytes_to_subdir(data, orig_name, "ocr_images", custom_dir)
                )
            except Exception:
                pass

        title = Path(files[0].filename or "OCR 辨識樂譜").stem

        # Gemini Vision Multimodal OCR
        if engine == "gemini":
            api_key = (gemini_api_key or os.environ.get("GEMINI_API_KEY") or "").strip()
            if not api_key:
                raise HTTPException(status_code=400, detail="使用 Gemini Vision 讀譜需要提供 Gemini API Key。")
            try:
                from google import genai
                from google.genai import types

                client = genai.Client(api_key=api_key)
                parts = [
                    f"""You are a professional guitar score OCR transcription engine.
Analyze the uploaded sheet music image(s) (score_type hint: {score_type}; supports Jianpu/numbered notation, 6-string Guitar TAB, Standard Staff, and Mixed scores).
Return ONLY valid JSON (no markdown fences) with this exact schema:
{{
  "title": "Song Title",
  "bpm": {bpm},
  "key": "C",
  "timeSig": "4/4",
  "chords": [{{"time": 0.0, "chord": "G"}}],
  "notes": [{{"time": 0.0, "duration": 0.5, "string": 1, "fret": 3, "technique": ""}}]
}}
Rules:
- string is 1 (high e) to 6 (low E). fret is 0 to 20.
- technique is one of "", "h", "p", "/", "\\\\", "b", "~", "x", "g".
- Compute realistic timestamps in seconds according to bpm."""
                ]
                for p in tmp_paths:
                    mime = "image/jpeg" if p.lower().endswith((".jpg", ".jpeg")) else "image/png"
                    parts.append(types.Part.from_bytes(data=Path(p).read_bytes(), mime_type=mime))

                model_candidates = [gemini_model or "gemini-4-hydrogen", "gemini-2.5-flash"]
                last_err = None
                raw_json = None
                for mdl in model_candidates:
                    try:
                        resp = client.models.generate_content(model=mdl, contents=parts)
                        text = (resp.text or "").strip()
                        text = re.sub(r"^```(?:json)?\s*", "", text)
                        text = re.sub(r"\s*```$", "", text)
                        raw_json = json.loads(text)
                        break
                    except Exception as e:
                        last_err = e
                if not raw_json:
                    raise RuntimeError(f"Gemini Vision 讀譜失敗：{last_err}")

                return {
                    "title": raw_json.get("title") or title,
                    "bpm": int(raw_json.get("bpm") or bpm),
                    "key": str(raw_json.get("key") or "C"),
                    "engine": "Gemini Vision OCR",
                    "chords": raw_json.get("chords") or [],
                    "notes": raw_json.get("notes") or [],
                    "archived_originals": archived_originals,
                }
            except HTTPException:
                raise
            except Exception as exc:
                raise HTTPException(status_code=500, detail=f"Gemini Vision OCR 錯誤：{exc}")

        # Local Apple Vision 2D OCR + Pixel Jianpu Mark Detector
        ocr_pages = [_run_macos_ocr_structured(p) for p in tmp_paths]
        result = parse_ocr_pages(
            ocr_pages,
            score_type=score_type,
            default_bpm=bpm,
            fallback_title=title,
        )
        return {
            "title": result["title"],
            "bpm": result["bpm"],
            "key": result["key"],
            "timeSig": result["timeSig"],
            "duration": result["duration"],
            "engine": f"Apple Vision 2D 簡譜 OCR ({score_type})",
            "ocr_lines": result["ocr_lines"],
            "chords": result["chords"],
            "notes": result["notes"],
            "archived_originals": archived_originals,
        }
    finally:
        for p in tmp_paths:
            try:
                os.unlink(p)
            except OSError:
                pass


@router.post("/api/parse/guitarpro")
async def parse_guitar_pro_file(file: UploadFile = File(...)):
    filename = file.filename or "song.gp5"
    ext = Path(filename).suffix.lower()
    raw = await file.read()

    # 1. GP3 / GP4 / GP5 via PyGuitarPro
    if ext in (".gp3", ".gp4", ".gp5"):
        try:
            import guitarpro

            song = guitarpro.parse(io.BytesIO(raw))
            bpm = int(getattr(song, "tempo", 100) or 100)
            sec_per_quarter = 60.0 / max(30, bpm)
            tracks_out = []

            for t_idx, track in enumerate(song.tracks):
                if getattr(track, "isPercussionTrack", False):
                    continue
                notes = []
                chords = []
                cur_time = 0.0
                for measure in track.measures:
                    m_start = cur_time
                    voice = measure.voices[0] if measure.voices else None
                    if not voice:
                        continue
                    beat_t = m_start
                    for beat in voice.beats:
                        dur_val = getattr(beat.duration, "value", 4) or 4
                        dur_sec = sec_per_quarter * (4.0 / dur_val)
                        if getattr(beat.duration, "isDotted", False):
                            dur_sec *= 1.5
                        if getattr(beat, "effect", None) and getattr(beat.effect, "chord", None):
                            cname = getattr(beat.effect.chord, "name", "")
                            if cname:
                                chords.append({"time": round(beat_t, 3), "chord": cname})
                        for note in beat.notes:
                            if getattr(note, "type", None) and str(note.type).endswith("rest"):
                                continue
                            s_num = max(1, min(6, int(getattr(note, "string", 1))))
                            fret = max(0, min(22, int(getattr(note, "value", 0))))
                            notes.append(
                                {
                                    "time": round(beat_t, 3),
                                    "duration": round(max(0.14, dur_sec * 0.95), 3),
                                    "string": s_num,
                                    "fret": fret,
                                    "technique": "",
                                }
                            )
                        beat_t += dur_sec
                    cur_time = max(beat_t, m_start + sec_per_quarter * 4.0)

                if notes:
                    tracks_out.append(
                        {
                            "index": t_idx,
                            "name": getattr(track, "name", f"Track {t_idx + 1}") or f"Track {t_idx + 1}",
                            "noteCount": len(notes),
                            "notes": notes,
                            "chords": chords,
                            "duration": round(cur_time + 1.0, 2),
                        }
                    )

            if not tracks_out:
                raise HTTPException(status_code=400, detail="此 Guitar Pro 檔案中沒有可讀取的吉他音軌。")

            best = max(tracks_out, key=lambda x: x["noteCount"])
            return {
                "title": getattr(song, "title", "") or Path(filename).stem,
                "artist": getattr(song, "artist", "") or "",
                "bpm": bpm,
                "key": "C",
                "engine": f"Guitar Pro ({ext})",
                "tracks": tracks_out,
                "notes": best["notes"],
                "chords": best["chords"],
                "duration": best["duration"],
            }
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Guitar Pro 解析失敗：{exc}")

    # 2. GP7/8 (.gp ZIP with Content/score.gpif XML)
    if ext == ".gp":
        try:
            with zipfile.ZipFile(io.BytesIO(raw)) as zf:
                gpif_name = next((n for n in zf.namelist() if n.endswith("score.gpif")), None)
                if not gpif_name:
                    raise ValueError("找不到 score.gpif 內容")
                root = ET.fromstring(zf.read(gpif_name))
                title = root.findtext(".//Score/Title") or Path(filename).stem
                bpm = 100
                notes = []
                t = 0.0
                for note_el in root.findall(".//Notes/Note")[:500]:
                    s_el = note_el.find(".//Property[@name='String']/String")
                    f_el = note_el.find(".//Property[@name='Fret']/Fret")
                    if s_el is not None and f_el is not None:
                        s_val = int(s_el.text or 0)
                        s_num = max(1, min(6, 6 - s_val))
                        fret = max(0, min(22, int(f_el.text or 0)))
                        notes.append({"time": round(t, 3), "duration": 0.4, "string": s_num, "fret": fret, "technique": ""})
                        t += 0.35
                return {
                    "title": title,
                    "bpm": bpm,
                    "key": "C",
                    "engine": "Guitar Pro (.gp)",
                    "notes": notes,
                    "chords": [{"time": 0.0, "chord": "C"}],
                    "duration": max(t + 1.0, 8.0),
                }
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f".gp 解析失敗：{exc}")

    raise HTTPException(status_code=400, detail=f"不支援的 Guitar Pro 副檔名：{ext}（支援 .gp3 / .gp4 / .gp5 / .gp）")
