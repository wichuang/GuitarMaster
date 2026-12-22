import { CagedLetter, STANDARD_TUNING_MIDI, semitoneToNote } from './theory';

export interface CagedPosition {
  letter: CagedLetter;
  minFret: number;
  maxFret: number;
  // Chord skeleton points: [stringIndex 0..5, fret]
  chordTones: { stringIdx: number; fret: number; interval: string; isRoot: boolean; note: string }[];
  // Scale tones inside the window
  scaleTones: { stringIdx: number; fret: number; interval: string; isRoot: boolean; isChordTone: boolean; note: string }[];
}

// Base CAGED windows for C Major (root = 0)
// C shape: frets 0-3 (or 12-15)
// A shape: frets 2-5
// G shape: frets 5-8
// E shape: frets 7-10
// D shape: frets 9-13
const BASE_CAGED_RANGES_C: Record<CagedLetter, [number, number]> = {
  C: [0, 3],
  A: [2, 5],
  G: [5, 8],
  E: [7, 10],
  D: [9, 13],
};

export const CAGED_ORDER: CagedLetter[] = ['C', 'A', 'G', 'E', 'D'];

export function getCagedPositions(
  rootSemitone: number,
  isMinor = false,
  scaleIntervals?: number[]
): CagedPosition[] {
  const modRoot = ((rootSemitone % 12) + 12) % 12;
  // For minor keys, align CAGED to relative major (+3 semitones) so shapes map cleanly
  const effectiveMajorRoot = isMinor ? (modRoot + 3) % 12 : modRoot;
  const intervals = scaleIntervals ?? (isMinor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9]);
  const chordIntervals = isMinor ? [0, 3, 7] : [0, 4, 7];

  const positions: CagedPosition[] = CAGED_ORDER.map((letter) => {
    const [baseMin, baseMax] = BASE_CAGED_RANGES_C[letter];
    let minFret = baseMin + effectiveMajorRoot;
    let maxFret = baseMax + effectiveMajorRoot;

    // Wrap into fret 0..16 nicely
    if (minFret >= 12 && maxFret > 15) {
      minFret -= 12;
      maxFret -= 12;
    }
    if (minFret === 0 && letter === 'C' && effectiveMajorRoot === 0) {
      // Keep C shape at 12-15 if needed, or 0-3; let's keep 0-3 for C unless we want 12-15
    }

    const scaleTones: CagedPosition['scaleTones'] = [];
    const chordTones: CagedPosition['chordTones'] = [];

    for (let s = 0; s < 6; s++) {
      for (let f = Math.max(0, minFret); f <= Math.min(16, maxFret); f++) {
        const midi = STANDARD_TUNING_MIDI[s] + f;
        const rel = ((midi - modRoot) % 12 + 12) % 12;
        if (intervals.includes(rel)) {
          const isRoot = rel === 0;
          const isChordTone = chordIntervals.includes(rel);
          const note = semitoneToNote(midi);
          const intervalLabel =
            rel === 0
              ? '1'
              : rel === 2
              ? '2'
              : rel === 3
              ? 'b3'
              : rel === 4
              ? '3'
              : rel === 5
              ? '4'
              : rel === 6
              ? 'b5'
              : rel === 7
              ? '5'
              : rel === 8
              ? 'b6'
              : rel === 9
              ? '6'
              : rel === 10
              ? 'b7'
              : rel === 11
              ? '7'
              : 'b2';

          scaleTones.push({
            stringIdx: s,
            fret: f,
            interval: intervalLabel,
            isRoot,
            isChordTone,
            note,
          });
          if (isChordTone) {
            chordTones.push({
              stringIdx: s,
              fret: f,
              interval: intervalLabel,
              isRoot,
              note,
            });
          }
        }
      }
    }

    return {
      letter,
      minFret: Math.max(0, minFret),
      maxFret: Math.min(16, maxFret),
      chordTones,
      scaleTones,
    };
  });

  // Sort by minFret ascending so they read left-to-right across the neck
  return positions.sort((a, b) => a.minFret - b.minFret);
}
