export const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
export const NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

export const DISPLAY_NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

// Standard guitar tuning MIDI numbers from string 6 (low E) to string 1 (high e)
// Index 0 = String 6 (E2 = 40), Index 5 = String 1 (E4 = 64)
export const STANDARD_TUNING_MIDI = [40, 45, 50, 55, 59, 64] as const;
export const STANDARD_STRING_NAMES = ['E', 'A', 'D', 'G', 'B', 'e'] as const;

export interface TuningPreset {
  id: string;
  name: string;
  midi: number[]; // 6 strings low -> high
  labels: { note: string; octave: number }[];
}

export const TUNING_PRESETS: TuningPreset[] = [
  {
    id: 'standard',
    name: 'Standard',
    midi: [40, 45, 50, 55, 59, 64],
    labels: [
      { note: 'E', octave: 2 },
      { note: 'A', octave: 2 },
      { note: 'D', octave: 3 },
      { note: 'G', octave: 3 },
      { note: 'B', octave: 3 },
      { note: 'E', octave: 4 },
    ],
  },
  {
    id: 'drop-d',
    name: 'Drop D',
    midi: [38, 45, 50, 55, 59, 64],
    labels: [
      { note: 'D', octave: 2 },
      { note: 'A', octave: 2 },
      { note: 'D', octave: 3 },
      { note: 'G', octave: 3 },
      { note: 'B', octave: 3 },
      { note: 'E', octave: 4 },
    ],
  },
  {
    id: 'eb-standard',
    name: 'Half-Step Down (Eb)',
    midi: [39, 44, 49, 54, 58, 63],
    labels: [
      { note: 'Eb', octave: 2 },
      { note: 'Ab', octave: 2 },
      { note: 'Db', octave: 3 },
      { note: 'Gb', octave: 3 },
      { note: 'Bb', octave: 3 },
      { note: 'Eb', octave: 4 },
    ],
  },
  {
    id: 'dadgad',
    name: 'DADGAD',
    midi: [38, 45, 50, 55, 57, 62],
    labels: [
      { note: 'D', octave: 2 },
      { note: 'A', octave: 2 },
      { note: 'D', octave: 3 },
      { note: 'G', octave: 3 },
      { note: 'A', octave: 3 },
      { note: 'D', octave: 4 },
    ],
  },
  {
    id: 'open-g',
    name: 'Open G',
    midi: [38, 43, 50, 55, 59, 62],
    labels: [
      { note: 'D', octave: 2 },
      { note: 'G', octave: 2 },
      { note: 'D', octave: 3 },
      { note: 'G', octave: 3 },
      { note: 'B', octave: 3 },
      { note: 'D', octave: 4 },
    ],
  },
  {
    id: 'open-d',
    name: 'Open D',
    midi: [38, 45, 50, 54, 57, 62],
    labels: [
      { note: 'D', octave: 2 },
      { note: 'A', octave: 2 },
      { note: 'D', octave: 3 },
      { note: 'F#', octave: 3 },
      { note: 'A', octave: 3 },
      { note: 'D', octave: 4 },
    ],
  },
];

export const INTERVAL_LABELS: Record<number, string> = {
  0: '1',
  1: 'b2',
  2: '2',
  3: 'b3',
  4: '3',
  5: '4',
  6: 'b5',
  7: '5',
  8: 'b6',
  9: '6',
  10: 'b7',
  11: '7',
};

export interface IntervalInfo {
  semitones: number;
  short: string;
  zh: string;
}

export const ALL_INTERVALS: IntervalInfo[] = [
  { semitones: 1, short: 'm2', zh: '小二度' },
  { semitones: 2, short: 'M2', zh: '大二度' },
  { semitones: 3, short: 'm3', zh: '小三度' },
  { semitones: 4, short: 'M3', zh: '大三度' },
  { semitones: 5, short: 'P4', zh: '完全四度' },
  { semitones: 6, short: 'TT', zh: '三全音' },
  { semitones: 7, short: 'P5', zh: '完全五度' },
  { semitones: 8, short: 'm6', zh: '小六度' },
  { semitones: 9, short: 'M6', zh: '大六度' },
  { semitones: 10, short: 'm7', zh: '小七度' },
  { semitones: 11, short: 'M7', zh: '大七度' },
  { semitones: 12, short: 'P8', zh: '完全八度' },
];

export interface ScaleDefinition {
  id: string;
  name: string;
  shortName: string;
  intervals: number[];
  category: 'mode' | 'pentatonic' | 'blues';
  blueNote?: number;
}

export const SCALES: ScaleDefinition[] = [
  { id: 'major', name: '大調 (Ionian)', shortName: '大調', intervals: [0, 2, 4, 5, 7, 9, 11], category: 'mode' },
  { id: 'minor', name: '自然小調 (Aeolian)', shortName: '小調', intervals: [0, 2, 3, 5, 7, 8, 10], category: 'mode' },
  { id: 'dorian', name: 'Dorian 調式', shortName: 'Dorian', intervals: [0, 2, 3, 5, 7, 9, 10], category: 'mode' },
  { id: 'phrygian', name: 'Phrygian 調式', shortName: 'Phrygian', intervals: [0, 1, 3, 5, 7, 8, 10], category: 'mode' },
  { id: 'lydian', name: 'Lydian 調式', shortName: 'Lydian', intervals: [0, 2, 4, 6, 7, 9, 11], category: 'mode' },
  { id: 'mixolydian', name: 'Mixolydian 調式', shortName: 'Mixolydian', intervals: [0, 2, 4, 5, 7, 9, 10], category: 'mode' },
  { id: 'locrian', name: 'Locrian 調式', shortName: 'Locrian', intervals: [0, 1, 3, 5, 6, 8, 10], category: 'mode' },
  { id: 'major-pentatonic', name: '大調五聲音階', shortName: '大調五聲音階', intervals: [0, 2, 4, 7, 9], category: 'pentatonic' },
  { id: 'minor-pentatonic', name: '小調五聲音階', shortName: '小調五聲音階', intervals: [0, 3, 5, 7, 10], category: 'pentatonic' },
  { id: 'minor-blues', name: '小調藍調音階', shortName: '小調 藍調音階', intervals: [0, 3, 5, 6, 7, 10], category: 'blues', blueNote: 6 },
  { id: 'major-blues', name: '大調藍調音階', shortName: '大調 藍調音階', intervals: [0, 2, 3, 4, 7, 9], category: 'blues', blueNote: 3 },
];

export function noteToSemitone(note: string): number {
  const normalized = note.replace('♯', '#').replace('♭', 'b');
  const idxSharp = NOTE_NAMES_SHARP.indexOf(normalized as (typeof NOTE_NAMES_SHARP)[number]);
  if (idxSharp >= 0) return idxSharp;
  const idxFlat = NOTE_NAMES_FLAT.indexOf(normalized as (typeof NOTE_NAMES_FLAT)[number]);
  if (idxFlat >= 0) return idxFlat;
  return 0;
}

export function semitoneToNote(semitone: number, preferFlat = false): string {
  const mod = ((semitone % 12) + 12) % 12;
  return preferFlat ? NOTE_NAMES_FLAT[mod] : DISPLAY_NOTES[mod];
}

export function midiToFreq(midi: number, a4 = 440): number {
  return a4 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freq: number, a4 = 440): number {
  return 69 + 12 * Math.log2(freq / a4);
}

export function midiToNoteInfo(midi: number, preferFlat = false): { note: string; octave: number; label: string } {
  const rounded = Math.round(midi);
  const note = semitoneToNote(rounded, preferFlat);
  const octave = Math.floor(rounded / 12) - 1;
  return { note, octave, label: `${note}${octave}` };
}

export function getScaleById(id: string): ScaleDefinition {
  return SCALES.find((s) => s.id === id) || SCALES[0];
}

export function getScaleNotes(rootSemitone: number, scaleId: string, preferFlat = false): string[] {
  const scale = getScaleById(scaleId);
  return scale.intervals.map((i) => semitoneToNote(rootSemitone + i, preferFlat));
}

export interface DiatonicChord {
  degree: string;
  rootSemitone: number;
  rootName: string;
  quality: ChordQuality;
  symbol: string;
}

export type ChordQuality =
  | 'maj'
  | 'min'
  | 'dim'
  | 'aug'
  | '7'
  | 'maj7'
  | 'min7'
  | 'm7b5'
  | 'sus2'
  | 'sus4'
  | 'add9'
  | '9'
  | 'maj9'
  | 'min9';

export const CHORD_INTERVALS: Record<ChordQuality, number[]> = {
  maj: [0, 4, 7],
  min: [0, 3, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  min7: [0, 3, 7, 10],
  m7b5: [0, 3, 6, 10],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  add9: [0, 4, 7, 14],
  '9': [0, 4, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
  min9: [0, 3, 7, 10, 14],
};

export const CHORD_QUALITY_SUFFIX: Record<ChordQuality, string> = {
  maj: '',
  min: 'm',
  dim: '°',
  aug: '+',
  '7': '7',
  maj7: 'maj7',
  min7: 'm7',
  m7b5: 'm7b5',
  sus2: 'sus2',
  sus4: 'sus4',
  add9: 'add9',
  '9': '9',
  maj9: 'maj9',
  min9: 'm9',
};

export const CHORD_QUALITY_ZH: Record<ChordQuality, string> = {
  maj: '大調',
  min: '小調',
  dim: '減',
  aug: '增',
  '7': '屬七',
  maj7: '大七',
  min7: '小七',
  m7b5: '半減七',
  sus2: '掛二',
  sus4: '掛四',
  add9: '加九',
  '9': '屬九',
  maj9: '大九',
  min9: '小九',
};

export function formatChordSymbol(rootSemitone: number, quality: ChordQuality, preferFlat = false): string {
  return `${semitoneToNote(rootSemitone, preferFlat)}${CHORD_QUALITY_SUFFIX[quality]}`;
}

export function getDiatonicChords(rootSemitone: number, isMinor = false, preferFlat = false): DiatonicChord[] {
  const majorPattern: { offset: number; quality: ChordQuality; degree: string }[] = [
    { offset: 0, quality: 'maj', degree: 'I' },
    { offset: 2, quality: 'min', degree: 'ii' },
    { offset: 4, quality: 'min', degree: 'iii' },
    { offset: 5, quality: 'maj', degree: 'IV' },
    { offset: 7, quality: 'maj', degree: 'V' },
    { offset: 9, quality: 'min', degree: 'vi' },
    { offset: 11, quality: 'dim', degree: 'vii°' },
  ];
  const minorPattern: { offset: number; quality: ChordQuality; degree: string }[] = [
    { offset: 0, quality: 'min', degree: 'i' },
    { offset: 2, quality: 'dim', degree: 'ii°' },
    { offset: 3, quality: 'maj', degree: 'III' },
    { offset: 5, quality: 'min', degree: 'iv' },
    { offset: 7, quality: 'min', degree: 'v' },
    { offset: 8, quality: 'maj', degree: 'VI' },
    { offset: 10, quality: 'maj', degree: 'VII' },
  ];

  const pattern = isMinor ? minorPattern : majorPattern;
  return pattern.map((item) => {
    const r = (rootSemitone + item.offset) % 12;
    const rootName = semitoneToNote(r, preferFlat);
    return {
      degree: item.degree,
      rootSemitone: r,
      rootName,
      quality: item.quality,
      symbol: formatChordSymbol(r, item.quality, preferFlat),
    };
  });
}

export interface CircleKeyInfo {
  major: string;
  minor: string;
  semitone: number;
  minorSemitone: number;
  accidentals: string;
  preferFlat: boolean;
}

export const CIRCLE_OF_FIFTHS: CircleKeyInfo[] = [
  { major: 'C', minor: 'Am', semitone: 0, minorSemitone: 9, accidentals: '0 # / b', preferFlat: false },
  { major: 'G', minor: 'Em', semitone: 7, minorSemitone: 4, accidentals: '1 #', preferFlat: false },
  { major: 'D', minor: 'Bm', semitone: 2, minorSemitone: 11, accidentals: '2 #', preferFlat: false },
  { major: 'A', minor: 'F#m', semitone: 9, minorSemitone: 6, accidentals: '3 #', preferFlat: false },
  { major: 'E', minor: 'C#m', semitone: 4, minorSemitone: 1, accidentals: '4 #', preferFlat: false },
  { major: 'B', minor: 'G#m', semitone: 11, minorSemitone: 8, accidentals: '5 #', preferFlat: false },
  { major: 'F#', minor: 'D#m', semitone: 6, minorSemitone: 3, accidentals: '6 #', preferFlat: false },
  { major: 'Db', minor: 'Bbm', semitone: 1, minorSemitone: 10, accidentals: '5 b', preferFlat: true },
  { major: 'Ab', minor: 'Fm', semitone: 8, minorSemitone: 5, accidentals: '4 b', preferFlat: true },
  { major: 'Eb', minor: 'Cm', semitone: 3, minorSemitone: 0, accidentals: '3 b', preferFlat: true },
  { major: 'Bb', minor: 'Gm', semitone: 10, minorSemitone: 7, accidentals: '2 b', preferFlat: true },
  { major: 'F', minor: 'Dm', semitone: 5, minorSemitone: 2, accidentals: '1 b', preferFlat: true },
];

export type CagedLetter = 'C' | 'A' | 'G' | 'E' | 'D';

export const CAGED_COLORS: Record<CagedLetter, string> = {
  C: '#2E86DE',
  A: '#1DB977',
  G: '#E58E26',
  E: '#8E44AD',
  D: '#D63384',
};
