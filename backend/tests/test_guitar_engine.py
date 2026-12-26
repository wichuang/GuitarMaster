import sys
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from guitar_engine import (
    get_candidate_positions,
    midi_to_note_name,
    note_name_to_midi,
    optimize_guitar_positions,
    string_fret_to_midi,
    suggest_finger,
)


class TestGuitarEngine(unittest.TestCase):
    def test_note_name_and_midi_roundtrip(self):
        self.assertEqual(note_name_to_midi("E2"), 40)
        self.assertEqual(note_name_to_midi("A2"), 45)
        self.assertEqual(note_name_to_midi("E4"), 64)
        self.assertEqual(note_name_to_midi("Bb3"), 58)
        self.assertEqual(note_name_to_midi("C#4"), 61)
        self.assertEqual(midi_to_note_name(64), "E4")
        self.assertEqual(midi_to_note_name(61), "C#4")
        self.assertIsNone(note_name_to_midi(""))
        self.assertIsNone(note_name_to_midi("INVALID"))

    def test_string_fret_and_candidates(self):
        self.assertEqual(string_fret_to_midi(6, 0), 40)
        self.assertEqual(string_fret_to_midi(1, 0), 64)
        self.assertEqual(string_fret_to_midi(1, 5), 69)
        candidates = get_candidate_positions(64)
        self.assertIn((1, 0), candidates)
        self.assertIn((2, 5), candidates)
        self.assertIn((3, 9), candidates)

    def test_suggest_finger(self):
        self.assertEqual(suggest_finger(0, 5), "不按弦")
        self.assertEqual(suggest_finger(5, 5), "食指 (1指)")
        self.assertEqual(suggest_finger(6, 5), "中指 (2指)")
        self.assertEqual(suggest_finger(7, 5), "無名指 (3指)")
        self.assertEqual(suggest_finger(8, 5), "小指 (4指)")

    def test_viterbi_optimization_keeps_reasonable_hand_position(self):
        # 連續五聲音階上行音符，確認 Viterbi 會選出合理弦格且不亂跳把位
        notes = [
            {"id": "n1", "time": 0.0, "duration": 0.25, "midi": 57, "pitch": "A3"},
            {"id": "n2", "time": 0.25, "duration": 0.25, "midi": 60, "pitch": "C4"},
            {"id": "n3", "time": 0.50, "duration": 0.25, "midi": 62, "pitch": "D4"},
            {"id": "n4", "time": 0.75, "duration": 0.25, "midi": 64, "pitch": "E4"},
            {"id": "n5", "time": 1.00, "duration": 0.25, "midi": 67, "pitch": "G4"},
        ]
        optimized = optimize_guitar_positions(notes)
        self.assertEqual(len(optimized), 5)
        for n in optimized:
            self.assertGreaterEqual(n["string"], 1)
            self.assertLessEqual(n["string"], 6)
            self.assertGreaterEqual(n["fret"], 0)
            self.assertEqual(string_fret_to_midi(n["string"], n["fret"]), n["midi"])
            self.assertTrue(n["finger"])
            self.assertTrue(n["stringLabel"])
            self.assertTrue(n["fretLabel"])
        frets = [n["fret"] for n in optimized if n["fret"] > 0]
        if frets:
            self.assertLessEqual(max(frets) - min(frets), 5)


if __name__ == "__main__":
    unittest.main()
