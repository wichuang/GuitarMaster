"""
吉他指板與指法最佳化引擎 (Guitar Fretboard & Viterbi DP Fingering Engine)
- 標準調弦 (E2 A2 D3 G3 B3 E4)
- 音符名稱 / MIDI <-> (弦位 1-6, 格位 0-22) 轉換
- 真正全域動態規劃 (Viterbi DP) 計算最符合真實吉他手把位移動與音色習慣的按法與建議指法
"""

from __future__ import annotations
from typing import Dict, List, Optional, Tuple

# 標準調弦 1 弦(細e) 到 6 弦(粗E) 的空弦 MIDI 音高
STANDARD_TUNING_MIDI: Dict[int, int] = {
    1: 64,  # e4
    2: 59,  # B3
    3: 55,  # G3
    4: 50,  # D3
    5: 45,  # A2
    6: 40,  # E2
}

NOTE_NAMES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
NOTE_MAP = {
    "C": 0, "B#": 0,
    "C#": 1, "DB": 1,
    "D": 2,
    "D#": 3, "EB": 3,
    "E": 4, "FB": 4,
    "F": 5, "E#": 5,
    "F#": 6, "GB": 6,
    "G": 7,
    "G#": 8, "AB": 8,
    "A": 9,
    "A#": 10, "BB": 10,
    "B": 11, "CB": 11,
}

TECHNIQUE_LABELS: Dict[str, str] = {
    "": "—",
    "none": "—",
    "H": "擊弦 (Hammer-on)",
    "P": "勾弦 (Pull-off)",
    "S": "滑音 (Slide)",
    "/": "上滑音 (Slide Up)",
    "\\": "下滑音 (Slide Down)",
    "~": "顫音 (Vibrato)",
    "B": "推弦 (Bend)",
    "G": "幽靈音 (Ghost)",
    "X": "消音 (Mute)",
    "PM": "悶音 (Palm Mute)",
}


def note_name_to_midi(note_name: str) -> Optional[int]:
    """將音名如 'C#4', 'Bb3', 'A2' 轉為 MIDI 音高。"""
    if not note_name:
        return None
    s = note_name.strip().upper().replace("♯", "#").replace("♭", "B")
    if len(s) < 2:
        return None
    idx = len(s) - 1
    while idx >= 0 and (s[idx].isdigit() or s[idx] == "-"):
        idx -= 1
    pitch_part = s[: idx + 1]
    octave_part = s[idx + 1 :]
    if pitch_part not in NOTE_MAP or not octave_part:
        return None
    try:
        octave = int(octave_part)
    except ValueError:
        return None
    return (octave + 1) * 12 + NOTE_MAP[pitch_part]


def midi_to_note_name(midi: int) -> str:
    octave = (midi // 12) - 1
    pc = midi % 12
    return f"{NOTE_NAMES_SHARP[pc]}{octave}"


def string_fret_to_midi(string_num: int, fret: int) -> int:
    base = STANDARD_TUNING_MIDI.get(string_num, 45)
    return base + max(0, fret)


def get_candidate_positions(midi: int, max_fret: int = 20) -> List[Tuple[int, int]]:
    """回傳該 MIDI 音高在吉他指板上所有合理可彈奏的 (string, fret) 位置。"""
    # 若音高超出標準吉他範圍，折疊到最近的八度
    while midi < 40:
        midi += 12
    while midi > 64 + max_fret:
        midi -= 12

    positions: List[Tuple[int, int]] = []
    for s in range(1, 7):
        fret = midi - STANDARD_TUNING_MIDI[s]
        if 0 <= fret <= max_fret:
            positions.append((s, fret))
    return positions or [(3, 5)]


def _emission_cost(string_num: int, fret: int) -> float:
    """單一音符位置的自然度成本（偏好中把位、避免在粗弦彈超高把位）。"""
    cost = 0.0
    # 粗弦 (5, 6 弦) 彈超過第 10 格音色悶且極少見，給予較高懲罰
    if string_num >= 5 and fret > 9:
        cost += (fret - 9) * 1.6
    elif string_num == 4 and fret > 14:
        cost += (fret - 14) * 1.1
    # 整體超高把位微幅懲罰
    if fret > 15:
        cost += (fret - 15) * 0.7
    # 吉他手最常使用的自然甜蜜區 (2 ~ 12 格) 微微加分
    if 2 <= fret <= 12:
        cost -= 0.4
    return cost


def _transition_cost(
    prev_pos: Tuple[int, int],
    cur_pos: Tuple[int, int],
    dt: float,
) -> float:
    """相鄰兩音之間的把位移動成本：時間越短，大跳躍懲罰越重。"""
    ps, pf = prev_pos
    cs, cf = cur_pos

    # 空弦不需左手移動，但若前後都在高把位 (>6格) 突然跳空弦略扣分
    if pf == 0 and cf == 0:
        fret_dist = 0.0
    elif pf == 0:
        fret_dist = 0.4 if cf <= 5 else (cf - 4) * 0.6
    elif cf == 0:
        fret_dist = 0.4 if pf <= 5 else (pf - 4) * 0.6
    else:
        raw_d = abs(cf - pf)
        # 在同一個 4 格把位框內移動幾乎無痛；跨出把位框線性增加成本
        if raw_d <= 3:
            fret_dist = raw_d * 0.45
        else:
            fret_dist = 1.35 + (raw_d - 3) * 1.35

    str_dist = abs(cs - ps)
    # 跨多條弦的成本
    str_cost = str_dist * 0.65 + (max(0, str_dist - 1) * 0.55)

    # 音符間隔很短 (< 0.35s) 時，大幅提高把位跳躍懲罰；間隔很長 (> 1.2s) 允許換把位
    speed_weight = 1.45 if dt < 0.35 else (0.55 if dt > 1.2 else 1.0)
    return (fret_dist + str_cost) * speed_weight


def suggest_finger(fret: int, anchor_fret: int = 1) -> str:
    """根據格位與目前把位 (anchor_fret) 建議左手按弦指法。"""
    if fret <= 0:
        return "不按弦"
    if anchor_fret <= 0:
        anchor_fret = max(1, fret - 1)
    offset = fret - anchor_fret
    if offset <= 0:
        return "食指 (1指)"
    if offset == 1:
        return "中指 (2指)"
    if offset == 2:
        return "無名指 (3指)"
    return "小指 (4指)"


def format_fret_label(fret: int) -> str:
    if fret == 0:
        return "空弦"
    return f"第 {fret} 格"


def format_string_label(string_num: int) -> str:
    return f"第 {string_num} 弦"


def optimize_guitar_positions(notes: List[dict]) -> List[dict]:
    """
    使用全域 Viterbi 動態規劃為音符序列計算最符合吉他手演奏習慣的弦位、格位與建議指法。
    - 若音符已明確指定合法 (string, fret)（如示範曲或 Gemini 已看畫面標記），保留原位並補齊指法與標籤。
    - 若未指定 string/fret，用 Viterbi DP 找全域最小移動成本路徑。
    """
    if not notes:
        return []

    n_count = len(notes)
    candidates_list: List[List[Tuple[int, int]]] = []
    midis: List[int] = []
    times: List[float] = []

    for n in notes:
        s = n.get("string")
        f = n.get("fret")
        midi = n.get("midi")
        pitch = n.get("pitch")
        t = float(n.get("time", 0.0))
        times.append(t)

        if midi is None and pitch:
            midi = note_name_to_midi(pitch)

        if isinstance(s, int) and 1 <= s <= 6 and isinstance(f, int) and 0 <= f <= 24:
            candidates_list.append([(s, f)])
            midis.append(int(midi) if midi is not None else string_fret_to_midi(s, f))
        else:
            m_val = int(midi) if midi is not None else 57  # A3 fallback
            cands = get_candidate_positions(m_val)
            candidates_list.append(cands)
            midis.append(m_val)

    # Viterbi DP
    dp: List[List[float]] = []
    backptr: List[List[int]] = []

    first_costs = [_emission_cost(s, f) for (s, f) in candidates_list[0]]
    dp.append(first_costs)
    backptr.append([-1] * len(candidates_list[0]))

    for i in range(1, n_count):
        dt = max(0.05, times[i] - times[i - 1])
        prev_cands = candidates_list[i - 1]
        cur_cands = candidates_list[i]
        cur_dp: List[float] = []
        cur_bp: List[int] = []

        for c_pos in cur_cands:
            em = _emission_cost(c_pos[0], c_pos[1])
            best_val = 1e18
            best_j = 0
            for j, p_pos in enumerate(prev_cands):
                val = dp[i - 1][j] + _transition_cost(p_pos, c_pos, dt) + em
                if val < best_val:
                    best_val = val
                    best_j = j
            cur_dp.append(best_val)
            cur_bp.append(best_j)

        dp.append(cur_dp)
        backptr.append(cur_bp)

    # 回溯最佳路徑
    chosen: List[Tuple[int, int]] = [(3, 5)] * n_count
    last_idx = min(range(len(dp[-1])), key=lambda k: dp[-1][k])
    for i in range(n_count - 1, -1, -1):
        chosen[i] = candidates_list[i][last_idx]
        last_idx = backptr[i][last_idx]

    # 組裝最終結果並計算流暢的 4 格把位指法
    optimized: List[dict] = []
    # 以滑動視窗計算局部把位錨點
    non_open_frets = [f for (_, f) in chosen if f > 0]
    anchor_fret = non_open_frets[0] if non_open_frets else 1

    for i, n in enumerate(notes):
        item = dict(n)
        s, f = chosen[i]
        midi = midis[i]
        pitch = item.get("pitch") or midi_to_note_name(midi)

        if f > 0:
            # 往前看接下來 3 個非空弦音符，決定最合理的食指把位錨點
            lookahead = [chosen[k][1] for k in range(i, min(n_count, i + 4)) if chosen[k][1] > 0]
            if lookahead:
                min_la = min(lookahead)
                max_la = max(lookahead)
                if max_la - min_la <= 3:
                    anchor_fret = min_la
                elif f < anchor_fret or f > anchor_fret + 3:
                    anchor_fret = max(1, f - 1) if f > anchor_fret else f

        finger = item.get("finger")
        if not finger or finger == "—":
            finger = suggest_finger(f, anchor_fret)

        tech = (item.get("technique") or "").strip()
        tech_label = TECHNIQUE_LABELS.get(tech, tech if tech else "—")

        item["string"] = int(s)
        item["fret"] = int(f)
        item["midi"] = int(midi)
        item["pitch"] = pitch
        item["finger"] = finger
        item["technique"] = tech
        item["techniqueLabel"] = tech_label
        item["stringLabel"] = format_string_label(int(s))
        item["fretLabel"] = format_fret_label(int(f))
        optimized.append(item)

    return optimized
