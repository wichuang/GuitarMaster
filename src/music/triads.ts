import { STANDARD_TUNING_MIDI, semitoneToNote } from './theory';

export type TriadQuality = 'maj' | 'min' | 'dim' | 'aug';
export type StringSetId = '1-3' | '2-4' | '3-5' | '4-6';

export interface TriadNote {
  stringIdx: number; // 0 = low E (6th), 5 = high e (1st)
  fret: number;
  degree: '1' | '3' | 'b3' | '5' | 'b5' | '#5';
  note: string;
  midi: number;
  finger: number;
}

export interface TriadInversion {
  index: number; // 1..4
  label: string; // 原位, 第一轉位, 第二轉位, 原位 · 八度
  color: string;
  notes: TriadNote[]; // 3 notes on the selected string set
  baseFret: number;
}

export const STRING_SET_INDICES: Record<StringSetId, [number, number, number]> = {
  '4-6': [0, 1, 2], // strings 6, 5, 4
  '3-5': [1, 2, 3], // strings 5, 4, 3
  '2-4': [2, 3, 4], // strings 4, 3, 2
  '1-3': [3, 4, 5], // strings 3, 2, 1
};

const TRIAD_INTERVALS: Record<TriadQuality, { semi: number; deg: TriadNote['degree'] }[]> = {
  maj: [
    { semi: 0, deg: '1' },
    { semi: 4, deg: '3' },
    { semi: 7, deg: '5' },
  ],
  min: [
    { semi: 0, deg: '1' },
    { semi: 3, deg: 'b3' },
    { semi: 7, deg: '5' },
  ],
  dim: [
    { semi: 0, deg: '1' },
    { semi: 3, deg: 'b3' },
    { semi: 6, deg: 'b5' },
  ],
  aug: [
    { semi: 0, deg: '1' },
    { semi: 4, deg: '3' },
    { semi: 8, deg: '#5' },
  ],
};

const INVERSION_META = [
  { label: '原位', color: '#4A88F5' },
  { label: '第一轉位', color: '#38C98A' },
  { label: '第二轉位', color: '#F0984B' },
  { label: '原位 · 八度', color: '#4A88F5' },
];

export function computeTriadInversions(
  rootSemitone: number,
  quality: TriadQuality,
  stringSet: StringSetId
): TriadInversion[] {
  const [sLow, sMid, sHigh] = STRING_SET_INDICES[stringSet];
  const tones = TRIAD_INTERVALS[quality];
  const modRoot = ((rootSemitone % 12) + 12) % 12;

  // Permutations of [lowStringToneIdx, midStringToneIdx, highStringToneIdx] for close-voiced triads:
  // Root position: 1 - 3 - 5 (0, 1, 2)
  // 1st inversion: 3 - 5 - 1 (1, 2, 0)
  // 2nd inversion: 5 - 1 - 3 (2, 0, 1)
  const orders: [number, number, number][] = [
    [0, 1, 2],
    [1, 2, 0],
    [2, 0, 1],
  ];

  const findShape = (order: [number, number, number], minStartFret: number): TriadNote[] => {
    const strings = [sLow, sMid, sHigh];
    const targetLowSemi = (modRoot + tones[order[0]].semi) % 12;
    const openLowSemi = STANDARD_TUNING_MIDI[sLow] % 12;
    let f0 = (targetLowSemi - openLowSemi + 12) % 12;
    while (f0 < minStartFret) f0 += 12;

    // Find closest playable fret for sMid and sHigh within [-3, +4] of f0
    const pickFret = (sIdx: number, targetSemi: number, anchor: number) => {
      const openSemi = STANDARD_TUNING_MIDI[sIdx] % 12;
      let best = (targetSemi - openSemi + 12) % 12;
      let bestDist = Math.abs(best - anchor);
      for (let oct = 1; oct <= 2; oct++) {
        const cand = best + 12 * oct;
        const d = Math.abs(cand - anchor);
        if (d < bestDist && cand <= 17) {
          best = cand;
          bestDist = d;
        }
      }
      return best;
    };

    const f1 = pickFret(sMid, (modRoot + tones[order[1]].semi) % 12, f0);
    const f2 = pickFret(sHigh, (modRoot + tones[order[2]].semi) % 12, Math.round((f0 + f1) / 2));

    const frets = [f0, f1, f2];
    const minNonZero = Math.min(...frets.filter((x) => x > 0), 99);

    return strings.map((sIdx, idx) => {
      const fret = frets[idx];
      const midi = STANDARD_TUNING_MIDI[sIdx] + fret;
      const finger = fret === 0 ? 0 : Math.min(4, Math.max(1, fret - minNonZero + 1));
      return {
        stringIdx: sIdx,
        fret,
        degree: tones[order[idx]].deg,
        note: semitoneToNote(midi),
        midi,
        finger,
      };
    });
  };

  // Build all 3 inversions within frets 0..12, then sort by average fret, plus 4th = octave of first
  const candidates = orders.map((ord, invIdx) => {
    const notes = findShape(ord, 0);
    const avgFret = notes.reduce((acc, n) => acc + n.fret, 0) / 3;
    return { invIdx, notes, avgFret };
  });

  candidates.sort((a, b) => a.avgFret - b.avgFret);

  const first = candidates[0];
  const octaveNotes = first.notes.map((n) => ({
    ...n,
    fret: n.fret + 12,
    midi: n.midi + 12,
  }));

  const finalList = [
    ...candidates.map((c, idx) => ({
      index: idx + 1,
      label: INVERSION_META[c.invIdx].label,
      color: INVERSION_META[c.invIdx].color,
      notes: c.notes,
      baseFret: Math.max(1, Math.min(...c.notes.map((n) => n.fret).filter((f) => f > 0), 1)),
    })),
    {
      index: 4,
      label: `${INVERSION_META[first.invIdx].label} · 八度`,
      color: INVERSION_META[first.invIdx].color,
      notes: octaveNotes,
      baseFret: Math.max(1, Math.min(...octaveNotes.map((n) => n.fret))),
    },
  ];

  return finalList;
}
