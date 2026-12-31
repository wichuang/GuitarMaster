"""
High-accuracy local 2D Jianpu / Chord / Lyric / Guitar TAB OCR parser.
Consumes structured JSON output from `backend/macos_ocr` (Apple Vision + pixel-level
octave dot & underline detection) and reconstructs accurate pitch, rhythm, chords
(supporting both letter chords & Rock/XinYuePu boxed degree chords), lyrics, and
Viterbi-optimized guitar fingerings.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

STANDARD_STRING_MIDI = {1: 64, 2: 59, 3: 55, 4: 50, 5: 45, 6: 40}

KEY_TO_ROOT_MIDI = {
    "C": 60,
    "C#": 61, "Db": 61,
    "D": 62,
    "D#": 63, "Eb": 63,
    "E": 64,
    "F": 65,
    "F#": 66, "Gb": 66,
    "G": 55,
    "G#": 56, "Ab": 56,
    "A": 57,
    "A#": 58, "Bb": 58,
    "B": 59,
}

# Major scale note names per key (for converting numeric/boxed degree chords to letter chords)
MAJOR_SCALES: Dict[str, List[str]] = {
    "C":  ["C", "D", "E", "F", "G", "A", "B"],
    "G":  ["G", "A", "B", "C", "D", "E", "F#"],
    "D":  ["D", "E", "F#", "G", "A", "B", "C#"],
    "A":  ["A", "B", "C#", "D", "E", "F#", "G#"],
    "E":  ["E", "F#", "G#", "A", "B", "C#", "D#"],
    "B":  ["B", "C#", "D#", "E", "F#", "G#", "A#"],
    "F#": ["F#", "G#", "A#", "B", "C#", "D#", "F"],
    "Gb": ["Gb", "Ab", "Bb", "B", "Db", "Eb", "F"],
    "F":  ["F", "G", "A", "Bb", "C", "D", "E"],
    "Bb": ["Bb", "C", "D", "Eb", "F", "G", "A"],
    "Eb": ["Eb", "F", "G", "Ab", "Bb", "C", "D"],
    "Ab": ["Ab", "Bb", "C", "Db", "Eb", "F", "G"],
    "Db": ["Db", "Eb", "F", "Gb", "Ab", "Bb", "C"],
    "C#": ["C#", "D#", "F", "F#", "G#", "A#", "C"],
    "D#": ["Eb", "F", "G", "Ab", "Bb", "C", "D"],
    "G#": ["Ab", "Bb", "C", "Db", "Eb", "F", "G"],
    "A#": ["Bb", "C", "D", "Eb", "F", "G", "A"],
}

JIANPU_SEMITONES = {
    "1": 0,
    "2": 2,
    "3": 4,
    "4": 5,
    "5": 7,
    "6": 9,
    "7": 11,
}

CIRCLED_DIGIT_MAP = str.maketrans("①②③④⑤⑥⑦", "1234567")

STRICT_CHORD_RE = re.compile(
    r"^[A-G](?:#|b|♯|♭)?(?:maj7|maj9|maj|m7b5|dim7|dim|aug|sus2|sus4|7sus4|add9|add11|m11|m9|m7|m6|m|7|9|11|13|6|5)?(?:/[A-G](?:#|b|♯|♭)?)?$"
)

# Numeric / Boxed degree chords (supports Rock/XinYuePu forms: 4M7, 3m7, 2m7, 5sus7, 7bM7, 6bM7, 7bM9, 5/4, 4/5, 17, 1..7)
DEGREE_CHORD_RE = re.compile(
    r"^([#b♯♭]?)([1-7])([#b♯♭]?)(maj7|maj9|maj|M7|M9|m7b5|m11|m9|m7|m6|m|sus7|7sus4|sus4|sus2|add9|dim7|dim|aug|13|11|9|7|6)?(?:/([#b♯♭]?)([1-7]))?$"
)

KEY_RE = re.compile(r"1\s*[=＝]\s*([#b♯♭]?[A-G][#b♯♭]?)", re.IGNORECASE)
KEY_PARENS_RE = re.compile(r"(?:[2346]\s*/\s*[48]|女[调調]|原[调調]|Key)\s*[\(（1I:\s：=]+([A-G][#b♯♭]?)\s*[\)）]?", re.IGNORECASE)
TIMESIG_RE = re.compile(r"\b([2346])\s*/\s*([48])\b")
BPM_RE = re.compile(r"(?:♩|•|·|BPM|bpm|速度)\s*[=＝:]\s*(\d{2,3})\b")
BASS_LINE_RE = re.compile(r"^(?:Bs|Bass|8s|85|B5)\s*[:：]", re.IGNORECASE)
SECTION_RE = re.compile(
    r"^(?:Intro|Verse|Chorus|Bridge|Outro|Solo|Main|Interlude|Pre-Chorus|Tempo|Only\s+EP|Strings|前奏|主歌|副歌|間奏|尾奏|橋段)\b",
    re.IGNORECASE,
)
FOOTER_RE = re.compile(r"^(?:[\(（]\d+[\)）]|●\s*新[樂乐][譜谱]|新[樂乐][譜谱]|Page\s*\d+|第\s*\d+\s*頁|\d+\s*/\s*\d+)$", re.IGNORECASE)


def _normalize_key_name(raw: str) -> str:
    s = raw.strip().replace("♯", "#").replace("♭", "b")
    if not s:
        return "C"
    if len(s) >= 2 and s[0] in ("#", "b"):
        s = s[1].upper() + s[0]
    else:
        s = s[0].upper() + s[1:]
    return s


def _key_to_tonic_midi(key_name: str) -> int:
    clean = _normalize_key_name(key_name)
    base = clean.rstrip("m")
    midi = KEY_TO_ROOT_MIDI.get(base, 60)
    if midi < 57:
        midi += 12
    return midi


def _is_cjk(ch: str) -> bool:
    code = ord(ch)
    return (
        0x4E00 <= code <= 0x9FFF
        or 0x3400 <= code <= 0x4DBF
        or 0x3040 <= code <= 0x30FF
        or 0xAC00 <= code <= 0xD7AF
    )


def _box_is_mostly_cjk(box: Dict[str, Any]) -> bool:
    txt = str(box.get("text", "")).strip()
    non_sp = [c for c in txt if not c.isspace()]
    if not non_sp:
        return False
    cjk = sum(1 for c in non_sp if _is_cjk(c))
    return cjk >= 1 and (cjk / len(non_sp)) >= 0.45


def _box_is_mostly_digits(box: Dict[str, Any]) -> bool:
    txt = str(box.get("text", "")).strip()
    non_sp = [c for c in txt if not c.isspace()]
    if not non_sp:
        return False
    digs = sum(1 for c in non_sp if c in "01234567iI-|—–.·?？!！")
    cjk = sum(1 for c in non_sp if _is_cjk(c))
    return digs >= 1 and cjk == 0 and (digs / len(non_sp)) >= 0.55


def _is_chord_token(tok: str) -> bool:
    t = tok.strip("()[]{}.,;:|（）")
    if not t or len(t) > 10:
        return False
    if t[0] not in "ABCDEFG":
        return False
    return bool(STRICT_CHORD_RE.match(t))


def _clean_degree_chord_token(tok: str) -> str:
    """Normalize OCR-read boxed degree chords like '（4M7', '（5susZ', '④/5', '7bM7', '（2mZ'."""
    t = tok.translate(CIRCLED_DIGIT_MAP)
    t = t.strip("()[]{}（）［］「」.,;:|~•·")
    t = t.replace("♯", "#").replace("♭", "b")
    # Fix common OCR confusions inside XinYuePu boxed chords
    t = re.sub(r"sus[Z2]$", "sus7", t)
    t = re.sub(r"^([1-7]m)Z$", r"\g<1>7", t)
    t = re.sub(r"^([1-7]M)ZT?$", r"\g<1>7", t)
    t = re.sub(r"^([1-7])MZ$", r"\g<1>M7", t)
    t = re.sub(r"^G([236]m)$", r"\g<1>", t)  # e.g. 'G3m' from box border + '3m'
    t = re.sub(r"^([1-7])/$", r"\g<1>/5", t)
    return t


def _is_strong_degree_chord(tok: str) -> bool:
    t = _clean_degree_chord_token(tok)
    if len(t) < 2 or len(t) > 10:
        return False
    m = DEGREE_CHORD_RE.match(t)
    if not m:
        return False
    # Must have quality, accidental, or slash bass (not bare single digit)
    return bool(m.group(1) or m.group(3) or m.group(4) or m.group(6))


def _degree_chord_to_letter(tok: str, key_name: str) -> Optional[str]:
    t = _clean_degree_chord_token(tok)
    if _is_chord_token(t):
        return t
    m = DEGREE_CHORD_RE.match(t)
    if not m:
        return None
    acc_pre, deg_s, acc_post, qual, b_acc, b_deg_s = (
        m.group(1) or "",
        m.group(2),
        m.group(3) or "",
        m.group(4) or "",
        m.group(5) or "",
        m.group(6),
    )
    acc = acc_pre or acc_post
    scale = MAJOR_SCALES.get(_normalize_key_name(key_name).rstrip("m"), MAJOR_SCALES["C"])
    deg_idx = int(deg_s) - 1
    if not (0 <= deg_idx < 7):
        return None

    def apply_acc(note: str, a: str) -> str:
        if a == "#":
            return note[:-1] if note.endswith("b") else (note if note.endswith("#") else note + "#")
        if a == "b":
            return note[:-1] if note.endswith("#") else (note if note.endswith("b") else note + "b")
        return note

    root = apply_acc(scale[deg_idx], acc)
    if qual == "M7":
        qual = "maj7"
    elif qual == "M9":
        qual = "maj9"
    elif qual == "sus7":
        qual = "7sus4"

    chord = f"{root}{qual}"
    if b_deg_s:
        b_idx = int(b_deg_s) - 1
        if 0 <= b_idx < 7:
            bass = apply_acc(scale[b_idx], b_acc)
            chord = f"{chord}/{bass}"
    return chord


@dataclass
class VisualRow:
    y: float
    h: float
    boxes: List[Dict[str, Any]] = field(default_factory=list)
    role: str = "UNKNOWN"

    @property
    def text(self) -> str:
        return " ".join(b.get("text", "").strip() for b in self.boxes if b.get("text", "").strip())

    @property
    def chars(self) -> List[Dict[str, Any]]:
        out: List[Dict[str, Any]] = []
        for b in self.boxes:
            c_list = b.get("chars") or []
            if c_list:
                out.extend(c_list)
            else:
                txt = b.get("text", "")
                n = max(1, len(txt))
                bx, by, bw, bh = float(b.get("x", 0)), float(b.get("y", 0)), float(b.get("w", 0.05)), float(b.get("h", 0.02))
                for idx, ch in enumerate(txt):
                    if not ch.isspace():
                        out.append({
                            "ch": ch,
                            "x": bx + (bw * idx / n),
                            "y": by,
                            "w": bw / n,
                            "h": bh,
                            "dotsAbove": 0,
                            "dotsBelow": 0,
                            "underlines": 0,
                            "dotted": False,
                        })
        out.sort(key=lambda c: float(c.get("x", 0.0)))
        return out


def _cluster_into_rows(boxes: List[Dict[str, Any]]) -> Tuple[List[VisualRow], float]:
    valid = [b for b in boxes if str(b.get("text", "")).strip()]
    if not valid:
        return [], 0.02

    heights = sorted(float(b.get("h", 0.02)) for b in valid)
    med_h = heights[len(heights) // 2] if heights else 0.02

    valid.sort(key=lambda b: float(b.get("y", 0.0)) + float(b.get("h", 0.0)) * 0.5)

    rows: List[VisualRow] = []
    for b in valid:
        by = float(b.get("y", 0.0))
        bh = float(b.get("h", 0.02))
        b_cy = by + bh * 0.5
        b_cjk = _box_is_mostly_cjk(b)
        b_dig = _box_is_mostly_digits(b)

        placed = False
        for row in reversed(rows[-6:]):
            r_cy = row.y + row.h * 0.5
            # Prevent melody digits and adjacent Chinese lyrics directly beneath them from merging!
            row_cjk = any(_box_is_mostly_cjk(rb) for rb in row.boxes)
            row_dig = any(_box_is_mostly_digits(rb) for rb in row.boxes)
            if (b_cjk and row_dig and not row_cjk) or (b_dig and row_cjk and not row_dig):
                tol = med_h * 0.30
            else:
                tol = min(med_h * 0.78, max(row.h, bh, med_h * 0.75) * 0.48)

            if abs(b_cy - r_cy) <= tol:
                row.boxes.append(b)
                n = len(row.boxes)
                row.y = (row.y * (n - 1) + by) / n
                row.h = min(med_h * 2.2, max(row.h, bh))
                placed = True
                break
        if not placed:
            rows.append(VisualRow(y=by, h=bh, boxes=[b]))

    for row in rows:
        row.boxes.sort(key=lambda b: float(b.get("x", 0.0)))
    rows.sort(key=lambda r: r.y)
    return rows, med_h


def _extract_header_meta(rows: List[VisualRow], default_bpm: int) -> Dict[str, Any]:
    meta: Dict[str, Any] = {
        "title": None,
        "key": "C",
        "timeSig": "4/4",
        "bpm": default_bpm,
    }
    top_rows = [r for r in rows if r.y < 0.16]
    title_candidates: List[Tuple[float, str]] = []

    for r in top_rows:
        txt = r.text.strip()
        if not txt:
            continue

        m_key = KEY_RE.search(txt)
        if m_key:
            meta["key"] = _normalize_key_name(m_key.group(1))
        else:
            m_pk = KEY_PARENS_RE.search(txt)
            if m_pk and meta["key"] == "C":
                meta["key"] = _normalize_key_name(m_pk.group(1))

        m_ts = TIMESIG_RE.search(txt)
        if m_ts:
            meta["timeSig"] = f"{m_ts.group(1)}/{m_ts.group(2)}"

        m_bpm = BPM_RE.search(txt)
        if m_bpm:
            v = int(m_bpm.group(1))
            if 36 <= v <= 240:
                meta["bpm"] = v

        if r.y < 0.12:
            for b in r.boxes:
                bt = b.get("text", "").strip()
                bx = float(b.get("x", 0.0))
                bw = float(b.get("w", 0.0))
                bh = float(b.get("h", 0.0))
                cx = bx + bw * 0.5
                if (
                    0.28 <= cx <= 0.72
                    and len(bt) >= 2
                    and not KEY_RE.search(bt)
                    and not TIMESIG_RE.search(bt)
                    and not BPM_RE.search(bt)
                    and not re.fullmatch(r"[\d\s\-|./]+", bt)
                ):
                    title_candidates.append((bh, bt))

    if title_candidates:
        title_candidates.sort(key=lambda pair: pair[0], reverse=True)
        meta["title"] = title_candidates[0][1]

    return meta


def _classify_row(row: VisualRow, med_h: float, score_type: str) -> str:
    txt = row.text.strip()
    if not txt:
        return "IGNORE"

    if FOOTER_RE.match(txt) or "新樂譜" in txt or "新乐谱" in txt or "http" in txt.lower() or "www." in txt.lower():
        return "META"

    if BASS_LINE_RE.match(txt):
        return "BASS"

    if row.y < 0.11 and (KEY_RE.search(txt) or KEY_PARENS_RE.search(txt) or TIMESIG_RE.search(txt) or BPM_RE.search(txt)):
        if len(re.findall(r"[0-7]", txt)) < 8:
            return "META"

    if SECTION_RE.match(txt) and len(txt) <= 32 and len(re.findall(r"[0-7]", txt)) < 4:
        return "SECTION"

    if score_type in ("tab", "auto", "mixed"):
        dash_cnt = txt.count("-") + txt.count("—")
        if re.match(r"^[eBGDAE]\s*[\|\-]", txt) or (dash_cnt >= 6 and re.search(r"\d", txt)):
            return "TAB"

    tokens = [t for t in re.split(r"[\s|‖]+", txt) if t]
    if not tokens:
        return "IGNORE"

    # Measure numbers row
    if all(re.fullmatch(r"\d{1,3}", t) for t in tokens):
        vals = [int(t) for t in tokens]
        is_increasing = len(vals) >= 2 and all(1 <= (vals[i + 1] - vals[i]) <= 4 for i in range(len(vals) - 1))
        has_gt7 = any(v > 7 for v in vals)
        if (
            (row.h < med_h * 0.78 and len(tokens) <= 6)
            or (is_increasing and len(tokens) <= 6)
            or (len(tokens) == 1 and vals[0] > 7)
            or has_gt7
        ):
            return "MEASURE_NUM"

    # Letter chords & Rock/XinYuePu boxed degree chords
    # Also split glued boxed chords like "7bM7（6bM74/5"
    expanded_tokens: List[str] = []
    for t in tokens:
        for sub in re.split(r"[（(\[\]]+", t):
            if sub:
                expanded_tokens.append(sub)

    chord_hits = sum(1 for t in expanded_tokens if _is_chord_token(t))
    strong_deg_hits = sum(1 for t in expanded_tokens if _is_strong_degree_chord(t))
    circled_hits = sum(1 for ch in txt if ch in "①②③④⑤⑥⑦")

    if chord_hits >= 1 and (chord_hits + strong_deg_hits) / max(1, len(expanded_tokens)) >= 0.50:
        return "CHORD_DEGREE" if strong_deg_hits >= 2 else "CHORD"

    # Boxed degree chord row (e.g. "（4M7 （3m7 （2m7 （5sus7 5" or "① 3m ④ 3m")
    if strong_deg_hits >= 2 or (strong_deg_hits >= 1 and circled_hits >= 1) or circled_hits >= 2:
        bare_melody_digits = sum(1 for ch in txt if ch in "01234567")
        if bare_melody_digits < 14:
            return "CHORD_DEGREE"
    # Also catch noisy boxed chord rows like "GMDEP （m7 （2m7 （susz"
    if strong_deg_hits >= 1 and re.search(r"(?:m7|M7|sus|/[1-7])", txt, re.IGNORECASE) and len(re.findall(r"[0-7]", txt)) < 10:
        return "CHORD_DEGREE"

    non_space = [ch for ch in txt if not ch.isspace()]
    if not non_space:
        return "IGNORE"

    jp_digits = sum(1 for ch in non_space if ch in "01234567iI？?！!")
    jp_syms = sum(1 for ch in non_space if ch in "01234567iI-—–|‖:.·#b♯♭~^'()/？?！!")
    cjk_cnt = sum(1 for ch in non_space if _is_cjk(ch))
    alpha_cnt = sum(1 for ch in non_space if ch.isascii() and ch.isalpha() and ch not in ("i", "I"))

    jp_ratio = jp_syms / len(non_space)
    if jp_digits >= 3 and jp_ratio >= 0.48 and cjk_cnt <= max(2, jp_digits // 2):
        return "MELODY"

    if cjk_cnt >= 2 or (alpha_cnt >= 3 and chord_hits == 0):
        return "LYRIC"

    if jp_digits >= 3 and jp_digits / len(non_space) >= 0.42:
        return "MELODY"

    return "OTHER"


def _viterbi_guitar_fingering(midis: List[int]) -> List[Tuple[int, int]]:
    if not midis:
        return []

    candidates_per_note: List[List[Tuple[int, int]]] = []
    for m in midis:
        cands: List[Tuple[int, int]] = []
        clamped = m
        while clamped < 40:
            clamped += 12
        while clamped > 84:
            clamped -= 12

        for s_num in range(1, 7):
            fret = clamped - STANDARD_STRING_MIDI[s_num]
            if 0 <= fret <= 19:
                cands.append((s_num, fret))
        if not cands:
            cands = [(1, max(0, min(19, clamped - 64)))]
        candidates_per_note.append(cands)

    dp: List[List[Tuple[float, int]]] = []
    first_layer: List[Tuple[float, int]] = []
    for s, f in candidates_per_note[0]:
        init_cost = abs(f - 5) * 0.25 + (0.4 if s >= 5 else 0.0) + (2.0 if f > 12 else 0.0)
        first_layer.append((init_cost, -1))
    dp.append(first_layer)

    for i in range(1, len(candidates_per_note)):
        prev_cands = candidates_per_note[i - 1]
        cur_cands = candidates_per_note[i]
        layer: List[Tuple[float, int]] = []
        for s, f in cur_cands:
            base_pen = (1.5 if f > 12 else 0.0) + (0.35 if s == 6 else 0.0)
            best_cost = 1e9
            best_prev = 0
            for p_idx, (ps, pf) in enumerate(prev_cands):
                prev_cost = dp[i - 1][p_idx][0]
                fret_jump = 0.8 if (f == 0 or pf == 0) else abs(f - pf)
                str_jump = abs(s - ps) * 0.55
                cost = prev_cost + fret_jump + str_jump + base_pen
                if cost < best_cost:
                    best_cost = cost
                    best_prev = p_idx
            layer.append((best_cost, best_prev))
        dp.append(layer)

    best_last = min(range(len(dp[-1])), key=lambda k: dp[-1][k][0])
    chosen: List[Tuple[int, int]] = []
    idx = best_last
    for i in range(len(candidates_per_note) - 1, -1, -1):
        chosen.append(candidates_per_note[i][idx])
        idx = dp[i][idx][1]
    chosen.reverse()
    return chosen


def _select_row_barlines(
    row: VisualRow,
    all_barlines: List[Dict[str, Any]],
    med_h: float,
) -> List[float]:
    """
    Find clean vertical barline x-positions for a MELODY row from pixel-detected barlines.
    Filters out false narrow hits (like digits) and enforces realistic measure spacing (>= 0.13 width).
    """
    row_cy = row.y + row.h * 0.5
    tol_y = max(row.h * 1.15, med_h * 1.8, 0.028)

    cands: List[Dict[str, Any]] = []
    for b in all_barlines:
        by = float(b.get("y", 0.0))
        bh = float(b.get("h", 0.02))
        b_cy = by + bh * 0.5
        if abs(b_cy - row_cy) <= tol_y:
            cands.append(b)

    if not cands:
        return []

    # Sort by x and deduplicate within 0.035 (keep taller or double barline)
    cands.sort(key=lambda b: float(b.get("x", 0.0)))
    dedup: List[Dict[str, Any]] = []
    for b in cands:
        bx = float(b.get("x", 0.0))
        if dedup and abs(bx - float(dedup[-1].get("x", 0.0))) < 0.035:
            prev = dedup[-1]
            prev_score = float(prev.get("h", 0.0)) + (0.02 if prev.get("isDouble") else 0.0)
            cur_score = float(b.get("h", 0.0)) + (0.02 if b.get("isDouble") else 0.0)
            if cur_score > prev_score:
                dedup[-1] = b
        else:
            dedup.append(b)

    # Filter interior false hits that create impossibly narrow measures (< 0.13 width)
    # Keep leftmost/rightmost anchors first, then greedily pick best-spaced interior barlines
    xs = [float(b.get("x", 0.0)) for b in dedup]
    if len(xs) <= 2:
        return xs

    min_bar_w = 0.13
    cleaned: List[float] = [xs[0]]
    for idx in range(1, len(xs)):
        x = xs[idx]
        is_last = idx == len(xs) - 1
        gap = x - cleaned[-1]
        if gap >= min_bar_w:
            cleaned.append(x)
        elif is_last and x > 0.88:
            # Replace the too-close interior false hit with the true right-margin ending barline
            if len(cleaned) >= 2 and (x - cleaned[-2]) >= min_bar_w:
                cleaned[-1] = x
            else:
                cleaned.append(x)
        else:
            # Choose whichever of cleaned[-1] or x gives a more even gap with the previous anchor
            if len(cleaned) >= 2:
                prev_anchor = cleaned[-2]
                cur_h = float(dedup[idx].get("h", 0.0))
                if cur_h > 0.028 and (x - prev_anchor) <= 0.30 and (cleaned[-1] - prev_anchor) < 0.16:
                    cleaned[-1] = x

    return cleaned


def _parse_melody_row_events(
    row: VisualRow,
    start_time: float,
    sec_per_beat: float,
    beats_per_bar: int,
    key_tonic_midi: int,
    med_h: float,
    barline_xs: List[float],
) -> Tuple[List[Dict[str, Any]], float, List[Tuple[float, float, float]]]:
    """
    Parse one Jianpu melody row into timestamped note/rest events.
    When pixel barlines are available, splits the row into exact measures, strips
    barlines misread as '1'/'I'/'T', and locks each measure to exact bar boundaries
    so rhythm never drifts across measures!
    Returns: (events, next_start_time, measure_spans [(x_left, x_right, m_start_time), ...])
    """
    bar_sec = sec_per_beat * beats_per_bar
    pending_acc = 0

    filtered_chars: List[Dict[str, Any]] = []
    for box in row.boxes:
        bt = str(box.get("text", "")).strip()
        bh = float(box.get("h", med_h))
        if not bt:
            continue
        if _box_is_mostly_cjk(box):
            continue
        if _is_chord_token(bt) or _is_strong_degree_chord(bt):
            continue
        if bh < med_h * 0.62 and re.fullmatch(r"\d{1,3}", bt):
            continue
        c_list = box.get("chars") or []
        if c_list:
            filtered_chars.extend(c_list)
        else:
            n = max(1, len(bt))
            bx, by, bw = float(box.get("x", 0)), float(box.get("y", 0)), float(box.get("w", 0.05))
            for i, ch in enumerate(bt):
                if not ch.isspace():
                    filtered_chars.append({
                        "ch": ch,
                        "x": bx + bw * i / n,
                        "y": by,
                        "w": bw / n,
                        "h": bh,
                        "dotsAbove": 0,
                        "dotsBelow": 0,
                        "underlines": 0,
                        "dotted": False,
                    })

    filtered_chars.sort(key=lambda c: float(c.get("x", 0.0)))

    # Helper to convert a slice of chars into raw relative-beat events
    def parse_char_slice(chars_slice: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        nonlocal pending_acc
        evts: List[Dict[str, Any]] = []
        rel_beat = 0.0
        for c in chars_slice:
            ch = str(c.get("ch", ""))
            cx = float(c.get("x", 0.0)) + float(c.get("w", 0.01)) * 0.5

            # Strip characters that sit directly on a detected pixel barline (prevents '|' misread as '1')
            if barline_xs and ch in ("1", "|", "‖", ":", "I", "l", "T"):
                if any(abs(cx - bx) <= 0.013 for bx in barline_xs):
                    pending_acc = 0
                    continue

            if ch in ("#", "♯"):
                pending_acc = 1
                continue
            if ch in ("b", "♭"):
                pending_acc = -1
                continue
            if ch in ("|", "‖", ":", "I", "T") or bool(c.get("isBarline", False)):
                pending_acc = 0
                continue

            if ch in ("-", "—", "–", "一"):
                if evts and evts[-1]["kind"] == "note":
                    evts[-1]["beats"] += 1.0
                rel_beat += 1.0
                pending_acc = 0
                continue

            if ch in (".", "·", "…"):
                if evts and not evts[-1].get("dotted_applied"):
                    extra = evts[-1]["beats"] * 0.5
                    evts[-1]["beats"] += extra
                    evts[-1]["dotted_applied"] = True
                    rel_beat += extra
                continue

            if ch == "0":
                ul = max(0, min(2, int(c.get("underlines", 0) or 0)))
                beats = 1.0 / (2 ** ul)
                is_dot = bool(c.get("dotted", False))
                if is_dot:
                    beats *= 1.5
                evts.append({
                    "kind": "rest",
                    "x": cx,
                    "rel_beat": rel_beat,
                    "beats": beats,
                    "dotted_applied": is_dot,
                })
                rel_beat += beats
                pending_acc = 0
                continue

            inferred_above = 0
            inferred_below = 0
            if ch == "i":
                ch = "1"
                inferred_above = 1
            elif ch in ("?", "？"):
                ch = "7"
                inferred_below = 1
            elif ch in ("!", "！"):
                ch = "1"
                inferred_below = 1

            if ch in JIANPU_SEMITONES:
                ul = max(0, min(2, int(c.get("underlines", 0) or 0)))
                dots_above = max(inferred_above, min(2, int(c.get("dotsAbove", 0) or 0)))
                dots_below = max(inferred_below, min(2, int(c.get("dotsBelow", 0) or 0)))
                is_dot = bool(c.get("dotted", False))

                beats = 1.0 / (2 ** ul)
                if is_dot:
                    beats *= 1.5

                semi = JIANPU_SEMITONES[ch] + pending_acc + (dots_above - dots_below) * 12
                midi = key_tonic_midi + semi

                evts.append({
                    "kind": "note",
                    "x": cx,
                    "rel_beat": rel_beat,
                    "beats": beats,
                    "midi": midi,
                    "degree": ch,
                    "lyric": "",
                    "dotted_applied": is_dot,
                })
                rel_beat += beats
                pending_acc = 0
                continue

        return evts

    # Mode A: Barline-Driven Exact Measure Segmentation!
    if len(barline_xs) >= 2:
        # Ensure boundaries cover the whole melody row
        bounds = list(barline_xs)
        if bounds[0] > 0.14:
            bounds.insert(0, 0.0)
        if bounds[-1] < 0.84:
            bounds.append(1.0)

        all_evts: List[Dict[str, Any]] = []
        measure_spans: List[Tuple[float, float, float]] = []
        t = start_time

        for m_i in range(len(bounds) - 1):
            x_l, x_r = bounds[m_i], bounds[m_i + 1]
            if x_r - x_l < 0.08:
                continue
            m_chars = [
                c for c in filtered_chars
                if x_l - 0.008 <= (float(c.get("x", 0.0)) + float(c.get("w", 0.01)) * 0.5) <= x_r + 0.008
            ]
            m_evts = parse_char_slice(m_chars)
            measure_spans.append((x_l, x_r, t))

            if m_evts:
                raw_total = sum(e["beats"] for e in m_evts)
                # Normalize beat durations to fit cleanly into `beats_per_bar` so measures never drift!
                scale = (beats_per_bar / raw_total) if raw_total > 0.01 else 1.0
                # Avoid extreme distortion if a measure only had 1 partial pickup beat
                if raw_total < 0.5:
                    scale = 1.0
                acc_b = 0.0
                for e in m_evts:
                    scaled_b = max(0.25, round((e["beats"] * scale) * 4) / 4)
                    # Clamp to stay inside [0, beats_per_bar)
                    if acc_b >= beats_per_bar:
                        acc_b = max(0.0, beats_per_bar - 0.25)
                    if acc_b + scaled_b > beats_per_bar:
                        scaled_b = max(0.25, beats_per_bar - acc_b)
                    all_evts.append({
                        **e,
                        "time": t + acc_b * sec_per_beat,
                        "duration": scaled_b * sec_per_beat,
                    })
                    acc_b += scaled_b
            t += bar_sec

        return all_evts, t, measure_spans

    # Mode B: Fallback when no pixel barlines were detected
    raw_evts = parse_char_slice(filtered_chars)
    out_evts: List[Dict[str, Any]] = []
    t = start_time
    for e in raw_evts:
        dur = e["beats"] * sec_per_beat
        out_evts.append({**e, "time": t, "duration": dur})
        t += dur
    # Snap row end to nearest whole measure boundary
    bars_used = max(1, round((t - start_time) / bar_sec))
    next_t = start_time + bars_used * bar_sec
    return out_evts, next_t, [(0.0, 1.0, start_time)]


def _extract_chords_from_row(row: VisualRow, key_name: str, allow_degree: bool) -> List[Tuple[float, str]]:
    out: List[Tuple[float, str]] = []
    for box in row.boxes:
        bt = str(box.get("text", "")).strip()
        if not bt:
            continue
        bx = float(box.get("x", 0.0))
        bw = float(box.get("w", 0.04))
        # Split whitespace and box borders like '7bM7（6bM74/5'
        parts = [p for p in re.split(r"[\s|（(\[\]]+", bt) if p]
        n = max(1, len(parts))
        for idx, tok in enumerate(parts):
            cx = bx + bw * (idx + 0.5) / n
            if _is_chord_token(tok):
                clean = tok.strip("()[]{}.,;:|（）").replace("♯", "#").replace("♭", "b")
                out.append((cx, clean))
            elif allow_degree:
                converted = _degree_chord_to_letter(tok, key_name)
                if converted:
                    out.append((cx, converted))
    out.sort(key=lambda pair: pair[0])
    return out


def _extract_lyrics_from_row(row: VisualRow) -> List[Tuple[float, str]]:
    out: List[Tuple[float, str]] = []
    for c in row.chars:
        ch = str(c.get("ch", "")).strip()
        if not ch or ch in ("|", "-", "—", ".", "·", "(", ")", "（", "）"):
            continue
        if _is_cjk(ch):
            cx = float(c.get("x", 0.0)) + float(c.get("w", 0.01)) * 0.5
            out.append((cx, ch))
    if out:
        return out
    for box in row.boxes:
        bt = str(box.get("text", "")).strip()
        if not bt:
            continue
        bx, bw = float(box.get("x", 0.0)), float(box.get("w", 0.05))
        words = bt.split()
        n = max(1, len(words))
        for idx, w in enumerate(words):
            if not _is_chord_token(w):
                out.append((bx + bw * (idx + 0.5) / n, w))
    return out


def _parse_tab_system(tab_rows: List[VisualRow], start_time: float, sec_per_beat: float) -> Tuple[List[Dict[str, Any]], float]:
    raw_hits: List[Tuple[float, int, int]] = []
    for idx, row in enumerate(tab_rows[:6]):
        s_num = idx + 1
        for box in row.boxes:
            bt = str(box.get("text", ""))
            bx = float(box.get("x", 0.0))
            bw = max(0.01, float(box.get("w", 0.1)))
            L = max(1, len(bt))
            for m in re.finditer(r"\b(\d{1,2})\b", bt):
                fret = int(m.group(1))
                if 0 <= fret <= 22:
                    cx = bx + bw * ((m.start() + m.end()) * 0.5 / L)
                    raw_hits.append((cx, s_num, fret))

    if not raw_hits:
        return [], start_time

    raw_hits.sort(key=lambda item: item[0])
    step = sec_per_beat * 0.5
    notes: List[Dict[str, Any]] = []
    t = start_time
    last_x: Optional[float] = None
    for cx, s_num, fret in raw_hits:
        if last_x is not None and abs(cx - last_x) > 0.016:
            t += step
        notes.append({
            "time": round(t, 3),
            "duration": round(step * 1.1, 3),
            "string": s_num,
            "fret": fret,
            "technique": "",
            "lyric": "",
        })
        last_x = cx

    return notes, t + step


def parse_ocr_pages(
    pages: List[Dict[str, Any]],
    score_type: str = "auto",
    default_bpm: int = 96,
    fallback_title: str = "OCR 辨識樂譜",
) -> Dict[str, Any]:
    all_ocr_lines: List[str] = []
    meta = {"title": None, "key": "C", "timeSig": "4/4", "bpm": default_bpm}

    all_melody_events: List[Dict[str, Any]] = []
    all_tab_notes: List[Dict[str, Any]] = []
    all_chords: List[Dict[str, Any]] = []

    cur_time = 0.0
    sec_per_beat = 60.0 / max(40, default_bpm)
    key_tonic_midi = _key_to_tonic_midi("C")

    for page_idx, page in enumerate(pages):
        boxes = page.get("boxes") if isinstance(page, dict) else (page if isinstance(page, list) else [])
        page_barlines = page.get("barlines") if isinstance(page, dict) else []
        if not boxes:
            continue

        rows, med_h = _cluster_into_rows(boxes)
        for r in rows:
            if r.text:
                all_ocr_lines.append(r.text)

        if page_idx == 0:
            meta = _extract_header_meta(rows, default_bpm)
            sec_per_beat = 60.0 / max(40, int(meta["bpm"]))
            key_tonic_midi = _key_to_tonic_midi(str(meta["key"]))

        ts_str = str(meta.get("timeSig", "4/4"))
        beats_per_bar = 3 if ts_str == "3/4" else 6 if ts_str == "6/8" else 2 if ts_str == "2/4" else 4

        for r in rows:
            r.role = _classify_row(r, med_h, score_type)

        i = 0
        pending_chords: List[Tuple[float, str]] = []
        last_melody_events: List[Dict[str, Any]] = []
        last_melody_y: float = -1.0

        while i < len(rows):
            r = rows[i]

            if r.role == "TAB" and score_type in ("tab", "auto", "mixed"):
                tab_group = [r]
                j = i + 1
                while j < len(rows) and len(tab_group) < 6 and rows[j].role == "TAB":
                    tab_group.append(rows[j])
                    j += 1
                if len(tab_group) >= 3:
                    t_notes, cur_time = _parse_tab_system(tab_group, cur_time, sec_per_beat)
                    all_tab_notes.extend(t_notes)
                    if pending_chords and t_notes:
                        t0 = t_notes[0]["time"]
                        span = max(sec_per_beat, cur_time - t0)
                        for cx, ch_sym in pending_chords:
                            ct = t0 + max(0.0, min(1.0, cx)) * span
                            all_chords.append({"time": round(ct, 3), "chord": ch_sym})
                    pending_chords = []
                    i = j
                    continue

            if r.role in ("CHORD", "CHORD_DEGREE"):
                pending_chords.extend(
                    _extract_chords_from_row(r, str(meta["key"]), allow_degree=(r.role == "CHORD_DEGREE"))
                )
                i += 1
                continue

            if r.role == "MELODY" and score_type in ("jianpu", "auto", "mixed", "staff"):
                row_bars = _select_row_barlines(r, page_barlines or [], med_h)
                evts, cur_time, m_spans = _parse_melody_row_events(
                    r, cur_time, sec_per_beat, beats_per_bar, key_tonic_midi, med_h, row_bars
                )
                if evts:
                    if pending_chords:
                        used_bar_first = set()
                        for cx, ch_sym in pending_chords:
                            # Align chord to its exact measure span if available!
                            placed_t = None
                            for span_idx, (xl, xr, m_start) in enumerate(m_spans):
                                if xl - 0.02 <= cx <= xr + 0.02:
                                    rel = (cx - xl) / max(0.01, xr - xl)
                                    if span_idx not in used_bar_first and rel < 0.38:
                                        placed_t = m_start
                                        used_bar_first.add(span_idx)
                                    else:
                                        placed_t = m_start + round(rel * beats_per_bar * 2) / 2 * sec_per_beat
                                    break
                            if placed_t is None:
                                nearest = min(evts, key=lambda e: abs(e["x"] - cx))
                                placed_t = nearest["time"]
                            all_chords.append({"time": round(placed_t, 3), "chord": ch_sym})
                        pending_chords = []

                    all_melody_events.extend(evts)
                    last_melody_events = [e for e in evts if e["kind"] == "note"]
                    last_melody_y = r.y
                i += 1
                continue

            if r.role == "LYRIC" and last_melody_events and (r.y - last_melody_y) <= max(0.09, med_h * 4.5):
                lyric_items = _extract_lyrics_from_row(r)
                used_indices = set()
                for lx, l_txt in lyric_items:
                    best_idx = None
                    best_dist = 0.065
                    for idx_n, ev in enumerate(last_melody_events):
                        if idx_n in used_indices:
                            continue
                        d = abs(ev["x"] - lx)
                        if d < best_dist:
                            best_dist = d
                            best_idx = idx_n
                    if best_idx is not None:
                        last_melody_events[best_idx]["lyric"] = l_txt
                        used_indices.add(best_idx)
                last_melody_events = []
                i += 1
                continue

            i += 1

        if pending_chords:
            bar_sec = sec_per_beat * 4.0
            base_t = max(0.0, cur_time - len(pending_chords) * bar_sec)
            for idx_c, (_, ch_sym) in enumerate(pending_chords):
                all_chords.append({"time": round(base_t + idx_c * bar_sec, 3), "chord": ch_sym})

    melody_notes_only = [e for e in all_melody_events if e["kind"] == "note"]
    midis = [int(e["midi"]) for e in melody_notes_only]
    fingerings = _viterbi_guitar_fingering(midis)

    final_notes: List[Dict[str, Any]] = []
    for ev, (s_num, fret) in zip(melody_notes_only, fingerings):
        final_notes.append({
            "time": round(float(ev["time"]), 3),
            "duration": round(max(0.12, float(ev["duration"])), 3),
            "string": s_num,
            "fret": fret,
            "technique": "",
            "lyric": ev.get("lyric", ""),
        })

    if score_type == "tab" and all_tab_notes:
        final_notes = all_tab_notes
    elif not final_notes and all_tab_notes:
        final_notes = all_tab_notes

    all_chords.sort(key=lambda c: c["time"])
    dedup_chords: List[Dict[str, Any]] = []
    for ch in all_chords:
        if dedup_chords and abs(dedup_chords[-1]["time"] - ch["time"]) < 0.15 and dedup_chords[-1]["chord"] == ch["chord"]:
            continue
        dedup_chords.append(ch)

    if not dedup_chords and final_notes:
        dedup_chords = [{"time": 0.0, "chord": str(meta["key"])}]

    duration = max(
        cur_time + 1.0,
        max((n["time"] + n["duration"] for n in final_notes), default=0.0) + 1.0,
        8.0,
    )

    return {
        "title": meta["title"] or fallback_title,
        "bpm": int(meta["bpm"]),
        "key": str(meta["key"]),
        "timeSig": str(meta["timeSig"]),
        "duration": round(duration, 2),
        "notes": final_notes,
        "chords": dedup_chords,
        "ocr_lines": all_ocr_lines[:60],
    }
