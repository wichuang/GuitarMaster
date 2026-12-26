"""
內建示範譜面資料 (Room 335 - Matteo Mancuso 風格示範)
與使用者附圖風格一致，方便在未輸入 API Key 時也能立即體驗動態六線譜、和弦與 Web Audio 合成播放。
"""

from guitar_engine import optimize_guitar_positions


def get_demo_transcription() -> dict:
    bpm = 120
    beat_sec = 60.0 / bpm  # 0.5s per beat, 2.0s per 4/4 measure

    def t(measure: int, beat: float) -> float:
        """measure: 1-indexed, beat: 1-indexed (1.0 ~ 4.99)"""
        return round(((measure - 1) * 4 + (beat - 1.0)) * beat_sec, 3)

    chords = [
        {"chord": "Dmaj7", "measure": 1, "beat": 1.0, "startTime": t(1, 1.0), "endTime": t(1, 3.0), "voicing": "x-5-7-6-7-5"},
        {"chord": "Aadd9/C#", "measure": 1, "beat": 3.0, "startTime": t(1, 3.0), "endTime": t(2, 1.0), "voicing": "x-4-7-6-0-0"},
        {"chord": "Bbmaj9", "measure": 2, "beat": 1.0, "startTime": t(2, 1.0), "endTime": t(2, 2.5), "voicing": "6-x-7-5-6-x"},
        {"chord": "Am7", "measure": 2, "beat": 2.5, "startTime": t(2, 2.5), "endTime": t(3, 1.0), "voicing": "5-x-5-5-5-x"},
        {"chord": "Gm7", "measure": 3, "beat": 1.0, "startTime": t(3, 1.0), "endTime": t(3, 3.0), "voicing": "3-x-3-3-3-x"},
        {"chord": "G/A", "measure": 3, "beat": 3.0, "startTime": t(3, 3.0), "endTime": t(4, 1.0), "voicing": "x-0-5-4-3-3"},
        {"chord": "Dmaj9", "measure": 4, "beat": 1.0, "startTime": t(4, 1.0), "endTime": t(5, 1.0), "voicing": "x-5-4-6-5-x"},
        {"chord": "Bm7", "measure": 5, "beat": 1.0, "startTime": t(5, 1.0), "endTime": t(5, 3.0), "voicing": "7-x-7-7-7-x"},
        {"chord": "Em9", "measure": 5, "beat": 3.0, "startTime": t(5, 3.0), "endTime": t(6, 1.0), "voicing": "0-7-5-7-7-x"},
        {"chord": "A13", "measure": 6, "beat": 1.0, "startTime": t(6, 1.0), "endTime": t(6, 3.0), "voicing": "5-x-5-6-7-x"},
        {"chord": "Gmaj7#11", "measure": 6, "beat": 3.0, "startTime": t(6, 3.0), "endTime": t(7, 1.0), "voicing": "3-x-4-4-2-x"},
        {"chord": "F#m7", "measure": 7, "beat": 1.0, "startTime": t(7, 1.0), "endTime": t(7, 3.0), "voicing": "2-x-2-2-2-x"},
        {"chord": "Bm11", "measure": 7, "beat": 3.0, "startTime": t(7, 3.0), "endTime": t(8, 1.0), "voicing": "7-x-7-7-5-x"},
        {"chord": "Em7", "measure": 8, "beat": 1.0, "startTime": t(8, 1.0), "endTime": t(8, 3.0), "voicing": "x-7-5-7-8-x"},
        {"chord": "A7sus4", "measure": 8, "beat": 3.0, "startTime": t(8, 3.0), "endTime": t(9, 1.0), "voicing": "x-0-5-7-5-5"},
    ]

    raw_notes = [
        # Measure 1 — 完整對齊附圖開頭：A弦 7-5-0 (長音延音跨小節)
        {"id": "n1", "measure": 1, "beat": 1.0, "time": t(1, 1.0), "duration": 0.25, "string": 5, "fret": 7, "finger": "無名指 (3指)", "technique": "", "rhythm": "16th"},
        {"id": "n2", "measure": 1, "beat": 1.5, "time": t(1, 1.5), "duration": 0.25, "string": 5, "fret": 5, "finger": "食指 (1指)", "technique": "", "rhythm": "16th"},
        {"id": "n3", "measure": 1, "beat": 2.0, "time": t(1, 2.0), "duration": 1.75, "string": 5, "fret": 0, "finger": "不按弦", "technique": "", "rhythm": "half", "tieToNext": True},

        # Measure 2 — 延音後上行琶音：A 4-5, D 4-7, G 5-6(H), B 5-7, e 5
        {"id": "n4", "measure": 2, "beat": 1.0, "time": t(2, 1.0), "duration": 0.5, "string": 5, "fret": 0, "finger": "不按弦", "technique": "", "rhythm": "8th"},
        {"id": "n5", "measure": 2, "beat": 2.5, "time": t(2, 2.5), "duration": 0.18, "string": 5, "fret": 4, "finger": "食指 (1指)", "technique": "", "rhythm": "16th"},
        {"id": "n6", "measure": 2, "beat": 2.85, "time": t(2, 2.85), "duration": 0.18, "string": 5, "fret": 5, "finger": "中指 (2指)", "technique": "", "rhythm": "16th"},
        {"id": "n7", "measure": 2, "beat": 3.2, "time": t(2, 3.2), "duration": 0.18, "string": 4, "fret": 4, "finger": "食指 (1指)", "technique": "", "rhythm": "16th"},
        {"id": "n8", "measure": 2, "beat": 3.5, "time": t(2, 3.5), "duration": 0.18, "string": 4, "fret": 7, "finger": "小指 (4指)", "technique": "", "rhythm": "16th"},
        {"id": "n9", "measure": 2, "beat": 3.8, "time": t(2, 3.8), "duration": 0.18, "string": 3, "fret": 5, "finger": "食指 (1指)", "technique": "", "rhythm": "16th"},
        {"id": "n10", "measure": 2, "beat": 4.05, "time": t(2, 4.05), "duration": 0.18, "string": 3, "fret": 6, "finger": "中指 (2指)", "technique": "H", "rhythm": "16th"},
        {"id": "n11", "measure": 2, "beat": 4.3, "time": t(2, 4.3), "duration": 0.18, "string": 2, "fret": 5, "finger": "食指 (1指)", "technique": "", "rhythm": "16th"},
        {"id": "n12", "measure": 2, "beat": 4.55, "time": t(2, 4.55), "duration": 0.18, "string": 2, "fret": 7, "finger": "無名指 (3指)", "technique": "", "rhythm": "16th"},
        {"id": "n13", "measure": 2, "beat": 4.8, "time": t(2, 4.8), "duration": 0.22, "string": 1, "fret": 5, "finger": "食指 (1指)", "technique": "", "rhythm": "16th"},

        # Measure 3 — Gm7 -> G/A 旋律樂句 (含顫音、推弦、滑音)
        {"id": "n14", "measure": 3, "beat": 1.0, "time": t(3, 1.0), "duration": 0.45, "string": 1, "fret": 8, "finger": "小指 (4指)", "technique": "~", "rhythm": "quarter"},
        {"id": "n15", "measure": 3, "beat": 2.0, "time": t(3, 2.0), "duration": 0.25, "string": 1, "fret": 7, "finger": "無名指 (3指)", "technique": "P", "rhythm": "8th"},
        {"id": "n16", "measure": 3, "beat": 2.5, "time": t(3, 2.5), "duration": 0.25, "string": 1, "fret": 5, "finger": "食指 (1指)", "technique": "", "rhythm": "8th"},
        {"id": "n17", "measure": 3, "beat": 3.0, "time": t(3, 3.0), "duration": 0.45, "string": 2, "fret": 8, "finger": "小指 (4指)", "technique": "B", "rhythm": "quarter"},
        {"id": "n18", "measure": 3, "beat": 4.0, "time": t(3, 4.0), "duration": 0.25, "string": 2, "fret": 7, "finger": "無名指 (3指)", "technique": "", "rhythm": "8th"},
        {"id": "n19", "measure": 3, "beat": 4.5, "time": t(3, 4.5), "duration": 0.25, "string": 2, "fret": 5, "finger": "食指 (1指)", "technique": "P", "rhythm": "8th"},

        # Measure 4 — Dmaj9 解決樂句
        {"id": "n20", "measure": 4, "beat": 1.0, "time": t(4, 1.0), "duration": 0.75, "string": 3, "fret": 7, "finger": "無名指 (3指)", "technique": "~", "rhythm": "quarter"},
        {"id": "n21", "measure": 4, "beat": 2.5, "time": t(4, 2.5), "duration": 0.25, "string": 3, "fret": 6, "finger": "中指 (2指)", "technique": "", "rhythm": "8th"},
        {"id": "n22", "measure": 4, "beat": 3.0, "time": t(4, 3.0), "duration": 0.25, "string": 4, "fret": 7, "finger": "無名指 (3指)", "technique": "", "rhythm": "8th"},
        {"id": "n23", "measure": 4, "beat": 3.5, "time": t(4, 3.5), "duration": 0.25, "string": 4, "fret": 5, "finger": "食指 (1指)", "technique": "G", "rhythm": "8th"},
        {"id": "n24", "measure": 4, "beat": 4.0, "time": t(4, 4.0), "duration": 0.45, "string": 4, "fret": 4, "finger": "食指 (1指)", "technique": "", "rhythm": "quarter"},

        # Measure 5 — Bm7 -> Em9 爵士融合跑句
        {"id": "n25", "measure": 5, "beat": 1.0, "time": t(5, 1.0), "duration": 0.25, "string": 4, "fret": 9, "finger": "無名指 (3指)", "technique": "/", "rhythm": "8th"},
        {"id": "n26", "measure": 5, "beat": 1.5, "time": t(5, 1.5), "duration": 0.25, "string": 3, "fret": 7, "finger": "食指 (1指)", "technique": "", "rhythm": "8th"},
        {"id": "n27", "measure": 5, "beat": 2.0, "time": t(5, 2.0), "duration": 0.25, "string": 2, "fret": 7, "finger": "食指 (1指)", "technique": "", "rhythm": "8th"},
        {"id": "n28", "measure": 5, "beat": 2.5, "time": t(5, 2.5), "duration": 0.25, "string": 2, "fret": 10, "finger": "小指 (4指)", "technique": "H", "rhythm": "8th"},
        {"id": "n29", "measure": 5, "beat": 3.0, "time": t(5, 3.0), "duration": 0.45, "string": 1, "fret": 7, "finger": "食指 (1指)", "technique": "", "rhythm": "quarter"},
        {"id": "n30", "measure": 5, "beat": 4.0, "time": t(5, 4.0), "duration": 0.45, "string": 1, "fret": 10, "finger": "小指 (4指)", "technique": "~", "rhythm": "quarter"},

        # Measure 6 — A13 -> Gmaj7#11
        {"id": "n31", "measure": 6, "beat": 1.0, "time": t(6, 1.0), "duration": 0.25, "string": 1, "fret": 9, "finger": "無名指 (3指)", "technique": "", "rhythm": "8th"},
        {"id": "n32", "measure": 6, "beat": 1.5, "time": t(6, 1.5), "duration": 0.25, "string": 1, "fret": 7, "finger": "食指 (1指)", "technique": "P", "rhythm": "8th"},
        {"id": "n33", "measure": 6, "beat": 2.0, "time": t(6, 2.0), "duration": 0.25, "string": 2, "fret": 10, "finger": "小指 (4指)", "technique": "", "rhythm": "8th"},
        {"id": "n34", "measure": 6, "beat": 2.5, "time": t(6, 2.5), "duration": 0.25, "string": 2, "fret": 8, "finger": "中指 (2指)", "technique": "", "rhythm": "8th"},
        {"id": "n35", "measure": 6, "beat": 3.0, "time": t(6, 3.0), "duration": 0.5, "string": 2, "fret": 7, "finger": "食指 (1指)", "technique": "~", "rhythm": "quarter"},
        {"id": "n36", "measure": 6, "beat": 4.0, "time": t(6, 4.0), "duration": 0.4, "string": 3, "fret": 7, "finger": "食指 (1指)", "technique": "X", "rhythm": "quarter"},

        # Measure 7 — F#m7 -> Bm11
        {"id": "n37", "measure": 7, "beat": 1.0, "time": t(7, 1.0), "duration": 0.35, "string": 3, "fret": 6, "finger": "食指 (1指)", "technique": "", "rhythm": "8th"},
        {"id": "n38", "measure": 7, "beat": 1.75, "time": t(7, 1.75), "duration": 0.35, "string": 3, "fret": 9, "finger": "小指 (4指)", "technique": "H", "rhythm": "8th"},
        {"id": "n39", "measure": 7, "beat": 2.5, "time": t(7, 2.5), "duration": 0.25, "string": 2, "fret": 7, "finger": "食指 (1指)", "technique": "", "rhythm": "8th"},
        {"id": "n40", "measure": 7, "beat": 3.0, "time": t(7, 3.0), "duration": 0.5, "string": 2, "fret": 10, "finger": "小指 (4指)", "technique": "B", "rhythm": "quarter"},
        {"id": "n41", "measure": 7, "beat": 4.0, "time": t(7, 4.0), "duration": 0.45, "string": 1, "fret": 10, "finger": "小指 (4指)", "technique": "", "rhythm": "quarter"},

        # Measure 8 — Em7 -> A7sus4 收尾回到主調
        {"id": "n42", "measure": 8, "beat": 1.0, "time": t(8, 1.0), "duration": 0.25, "string": 1, "fret": 12, "finger": "小指 (4指)", "technique": "/", "rhythm": "8th"},
        {"id": "n43", "measure": 8, "beat": 1.5, "time": t(8, 1.5), "duration": 0.25, "string": 1, "fret": 10, "finger": "中指 (2指)", "technique": "P", "rhythm": "8th"},
        {"id": "n44", "measure": 8, "beat": 2.0, "time": t(8, 2.0), "duration": 0.25, "string": 1, "fret": 9, "finger": "食指 (1指)", "technique": "", "rhythm": "8th"},
        {"id": "n45", "measure": 8, "beat": 2.5, "time": t(8, 2.5), "duration": 0.25, "string": 2, "fret": 10, "finger": "中指 (2指)", "technique": "", "rhythm": "8th"},
        {"id": "n46", "measure": 8, "beat": 3.0, "time": t(8, 3.0), "duration": 0.9, "string": 2, "fret": 7, "finger": "食指 (1指)", "technique": "~", "rhythm": "half"},
    ]

    notes = optimize_guitar_positions(raw_notes)

    return {
        "id": "demo-room-335",
        "title": "Room 335",
        "artist": "MATTEO MANCUSO",
        "subtitle": "吉他六線譜",
        "bpm": bpm,
        "key": "D Major",
        "timeSignature": "4/4",
        "duration": 16.0,
        "totalMeasures": 8,
        "sourceType": "demo",
        "videoUrl": None,
        "youtubeId": None,
        "summary": "示範曲目：融合爵士 (Jazz Fusion) 經典進行，包含 Dmaj7 → Aadd9/C# → Bbmaj9 → Am7 → Gm7 → G/A，展示動態六線譜、即時指法與技巧標記。",
        "chords": chords,
        "notes": notes,
    }
