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
  characteristicIntervals?: number[];
}

export const SCALES: ScaleDefinition[] = [
  { id: 'major', name: '伊奧尼亞（大調）', shortName: '伊奧尼亞 (大調)', intervals: [0, 2, 4, 5, 7, 9, 11], category: 'mode', characteristicIntervals: [11] },
  { id: 'minor', name: '愛奧尼亞（小調）', shortName: '愛奧尼亞 (小調)', intervals: [0, 2, 3, 5, 7, 8, 10], category: 'mode', characteristicIntervals: [8] },
  { id: 'dorian', name: '多利亞 (Dorian)', shortName: '多利亞', intervals: [0, 2, 3, 5, 7, 9, 10], category: 'mode', characteristicIntervals: [9] },
  { id: 'phrygian', name: '弗里几亞 (Phrygian)', shortName: '弗里几亞', intervals: [0, 1, 3, 5, 7, 8, 10], category: 'mode', characteristicIntervals: [1] },
  { id: 'lydian', name: '利底亞 (Lydian)', shortName: '利底亞', intervals: [0, 2, 4, 6, 7, 9, 11], category: 'mode', characteristicIntervals: [6] },
  { id: 'mixolydian', name: '混合利底亞 (Mixolydian)', shortName: '混合利底亞', intervals: [0, 2, 4, 5, 7, 9, 10], category: 'mode', characteristicIntervals: [10] },
  { id: 'locrian', name: '洛克里亞 (Locrian)', shortName: '洛克里亞', intervals: [0, 1, 3, 5, 6, 8, 10], category: 'mode', characteristicIntervals: [1, 6] },
  { id: 'harmonic-minor', name: '和聲小調', shortName: '和聲小調', intervals: [0, 2, 3, 5, 7, 8, 11], category: 'mode', characteristicIntervals: [11] },
  { id: 'melodic-minor', name: '旋律小調（爵士）', shortName: '旋律小調', intervals: [0, 2, 3, 5, 7, 9, 11], category: 'mode', characteristicIntervals: [9, 11] },
  { id: 'major-pentatonic', name: '大調五聲音階', shortName: '大調五聲音階', intervals: [0, 2, 4, 7, 9], category: 'pentatonic' },
  { id: 'minor-pentatonic', name: '小調五聲音階', shortName: '小調五聲音階', intervals: [0, 3, 5, 7, 10], category: 'pentatonic' },
  { id: 'minor-blues', name: '藍調（小調）', shortName: '小調 藍調音階', intervals: [0, 3, 5, 6, 7, 10], category: 'blues', blueNote: 6, characteristicIntervals: [6] },
  { id: 'major-blues', name: '藍調（大調）', shortName: '大調 藍調音階', intervals: [0, 2, 3, 4, 7, 9], category: 'blues', blueNote: 3, characteristicIntervals: [3] },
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
  | '5'
  | 'dim'
  | 'aug'
  | '7'
  | 'maj7'
  | 'min7'
  | 'm7b5'
  | 'dim7'
  | 'mmaj7'
  | 'augmaj7'
  | '7sus4'
  | 'maj7sharp11'
  | 'sus2'
  | 'sus4'
  | 'add9'
  | 'madd9'
  | '6'
  | 'min6'
  | '69'
  | '9'
  | 'maj9'
  | 'min9'
  | '11'
  | 'maj11'
  | 'min11'
  | '13'
  | 'maj13'
  | 'min13';

export const CHORD_INTERVALS: Record<ChordQuality, number[]> = {
  maj: [0, 4, 7],
  min: [0, 3, 7],
  '5': [0, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  min7: [0, 3, 7, 10],
  m7b5: [0, 3, 6, 10],
  dim7: [0, 3, 6, 9],
  mmaj7: [0, 3, 7, 11],
  augmaj7: [0, 4, 8, 11],
  '7sus4': [0, 5, 7, 10],
  maj7sharp11: [0, 4, 6, 7, 11],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  '6': [0, 4, 7, 9],
  min6: [0, 3, 7, 9],
  '69': [0, 4, 7, 9, 14],
  '9': [0, 4, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
  min9: [0, 3, 7, 10, 14],
  '11': [0, 4, 7, 10, 14, 17],
  maj11: [0, 4, 7, 11, 14, 17],
  min11: [0, 3, 7, 10, 14, 17],
  '13': [0, 4, 7, 10, 14, 21],
  maj13: [0, 4, 7, 11, 14, 21],
  min13: [0, 3, 7, 10, 14, 21],
};

export const CHORD_QUALITY_SUFFIX: Record<ChordQuality, string> = {
  maj: '',
  min: 'm',
  '5': '5',
  dim: 'dim',
  aug: 'aug',
  '7': '7',
  maj7: 'maj7',
  min7: 'm7',
  m7b5: 'm7b5',
  dim7: 'dim7',
  mmaj7: 'm(maj7)',
  augmaj7: 'aug(maj7)',
  '7sus4': '7sus4',
  maj7sharp11: 'maj7#11',
  sus2: 'sus2',
  sus4: 'sus4',
  add9: 'add9',
  madd9: 'madd9',
  '6': '6',
  min6: 'm6',
  '69': '6/9',
  '9': '9',
  maj9: 'maj9',
  min9: 'm9',
  '11': '11',
  maj11: 'maj11',
  min11: 'm11',
  '13': '13',
  maj13: 'maj13',
  min13: 'm13',
};

export const CHORD_QUALITY_ZH: Record<ChordQuality, string> = {
  maj: '大調',
  min: '小調',
  '5': '強力五度',
  dim: '減三和弦',
  aug: '增三和弦',
  '7': '屬七和弦',
  maj7: '大7',
  min7: '小7',
  m7b5: '半減',
  dim7: '減七和弦',
  mmaj7: '小大7',
  augmaj7: '增大7',
  '7sus4': '屬7掛4',
  maj7sharp11: '大7升11',
  sus2: '掛2',
  sus4: '掛4',
  add9: '加9',
  madd9: '小加9',
  '6': '大6',
  min6: '小6',
  '69': '六九和弦',
  '9': '屬9',
  maj9: '大9',
  min9: '小9',
  '11': '屬11',
  maj11: '大11',
  min11: '小11',
  '13': '屬13',
  maj13: '大13',
  min13: '小13',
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
