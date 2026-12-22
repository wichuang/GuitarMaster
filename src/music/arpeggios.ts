import {
  CagedLetter,
  ChordQuality,
  CHORD_INTERVALS,
  INTERVAL_LABELS,
  STANDARD_TUNING_MIDI,
  semitoneToNote,
} from './theory';

export interface ArpeggioNote {
  stringIdx: number; // 0..5
  fret: number;
  midi: number;
  note: string;
  interval: string;
  isRoot: boolean;
}

export type ArpeggioDirection = 'up' | 'down' | 'up-down';
export type ArpeggioRhythm = 'quarter' | 'eighth' | 'triplet' | 'sixteenth';

const SHAPE_WINDOWS_C: Record<CagedLetter, [number, number]> = {
  C: [0, 3],
  A: [2, 5],
  G: [5, 8],
  E: [7, 10],
  D: [9, 13],
};

export function buildArpeggio(
  rootSemitone: number,
  quality: ChordQuality,
  shape: CagedLetter,
  scope: 'full' | 'octave',
  direction: ArpeggioDirection
): { notes: ArpeggioNote[]; sequence: ArpeggioNote[]; minFret: number; maxFret: number; formula: string } {
  const modRoot = ((rootSemitone % 12) + 12) % 12;
  const intervals = (CHORD_INTERVALS[quality] || [0, 4, 7]).map((i) => i % 12);
  const [baseMin, baseMax] = SHAPE_WINDOWS_C[shape];

  let minF = baseMin + modRoot;
  let maxF = baseMax + modRoot;
  if (minF > 11) {
    minF -= 12;
    maxF -= 12;
  }
  if (minF < 0) minF = 0;

  const collected: ArpeggioNote[] = [];
  for (let s = 0; s < 6; s++) {
    for (let f = minF; f <= maxF + 1; f++) {
      const midi = STANDARD_TUNING_MIDI[s] + f;
      const rel = ((midi - modRoot) % 12 + 12) % 12;
      if (intervals.includes(rel)) {
        collected.push({
          stringIdx: s,
          fret: f,
          midi,
          note: semitoneToNote(midi),
          interval: INTERVAL_LABELS[rel] || '1',
          isRoot: rel === 0,
        });
      }
    }
  }

  // Sort by pitch ascending and deduplicate identical MIDI pitches
  collected.sort((a, b) => a.midi - b.midi || a.stringIdx - b.stringIdx);
  const unique: ArpeggioNote[] = [];
  for (const n of collected) {
    if (!unique.some((u) => u.midi === n.midi)) {
      unique.push(n);
    }
  }

  // Trim to start on a root if possible
  const firstRootIdx = unique.findIndex((n) => n.isRoot);
  let trimmed = firstRootIdx >= 0 ? unique.slice(firstRootIdx) : unique;
  if (scope === 'octave' && trimmed.length > 0) {
    const startMidi = trimmed[0].midi;
    trimmed = trimmed.filter((n) => n.midi <= startMidi + 12);
  }

  let sequence: ArpeggioNote[] = [];
  if (direction === 'up') {
    sequence = [...trimmed];
  } else if (direction === 'down') {
    sequence = [...trimmed].reverse();
  } else {
    const desc = [...trimmed].reverse().slice(1);
    sequence = [...trimmed, ...desc];
  }

  const playedFrets = trimmed.map((n) => n.fret);
  const dispMin = playedFrets.length ? Math.max(0, Math.min(...playedFrets)) : minF;
  const dispMax = playedFrets.length ? Math.max(dispMin + 4, Math.max(...playedFrets)) : maxF;

  const formula = intervals.map((i) => INTERVAL_LABELS[i] || '1').join(' · ');

  return {
    notes: trimmed,
    sequence,
    minFret: dispMin,
    maxFret: dispMax,
    formula,
  };
}
