import { STANDARD_TUNING_MIDI } from './theory';

export interface TabEvent {
  stringIdx: number; // 0 = low E, 5 = high e
  fret: number;
  durationBeats: number; // e.g., 1/3 for triplet, 0.5 for eighth, 1 for quarter
  measure: number; // 1-based measure
  tripletGroup?: boolean;
  technique?: 'h' | 'p' | '/' | 'b' | 'v';
}

export interface PracticeExercise {
  id: string;
  code: string;
  title: string;
  difficulty: '初級' | '中級' | '進階';
  type: '練習與樂句' | '音階練習' | '樂句即興' | '分解和弦';
  technique: '五聲音階模式' | '交替撥弦' | '槌勾弦' | '藍調推弦' | '掃撥琶音' | '指彈分解';
  description: string;
  defaultRootSemitone: number; // e.g., 11 = B
  scaleId: string;
  defaultBpm: number;
  measures: number;
  // Base fret anchor for transposition (offset relative to root on 6th string)
  baseFret: number;
  // Events defined relative to baseFret (0 means baseFret)
  relEvents: {
    stringIdx: number;
    relFret: number;
    durationBeats: number;
    measure: number;
    tripletGroup?: boolean;
    technique?: 'h' | 'p' | '/' | 'b' | 'v';
  }[];
}

export const PRACTICE_EXERCISES: PracticeExercise[] = [
  {
    id: 'pt-01',
    code: 'PT-01',
    title: '小調五聲音階 · 三連音',
    difficulty: '中級',
    type: '練習與樂句',
    technique: '五聲音階模式',
    description: '中級 · 五聲音階模式 · 三連音。',
    defaultRootSemitone: 11, // B minor pentatonic (fret 7)
    scaleId: 'minor-pentatonic',
    defaultBpm: 70,
    measures: 4,
    baseFret: 7,
    relEvents: [
      // Measure 1 (triplets ascending box 1)
      { stringIdx: 0, relFret: 0, durationBeats: 1 / 3, measure: 1, tripletGroup: true },
      { stringIdx: 0, relFret: 3, durationBeats: 1 / 3, measure: 1, tripletGroup: true },
      { stringIdx: 1, relFret: 0, durationBeats: 1 / 3, measure: 1, tripletGroup: true },
      { stringIdx: 0, relFret: 3, durationBeats: 1 / 3, measure: 1, tripletGroup: true },
      { stringIdx: 1, relFret: 0, durationBeats: 1 / 3, measure: 1, tripletGroup: true },
      { stringIdx: 1, relFret: 2, durationBeats: 1 / 3, measure: 1, tripletGroup: true },
      { stringIdx: 1, relFret: 0, durationBeats: 1 / 3, measure: 1, tripletGroup: true },
      { stringIdx: 1, relFret: 2, durationBeats: 1 / 3, measure: 1, tripletGroup: true },
      { stringIdx: 2, relFret: 0, durationBeats: 1 / 3, measure: 1, tripletGroup: true },
      { stringIdx: 1, relFret: 2, durationBeats: 1 / 3, measure: 1, tripletGroup: true },
      { stringIdx: 2, relFret: 0, durationBeats: 1 / 3, measure: 1, tripletGroup: true },
      { stringIdx: 2, relFret: 2, durationBeats: 1 / 3, measure: 1, tripletGroup: true },
      // Measure 2
      { stringIdx: 2, relFret: 0, durationBeats: 1 / 3, measure: 2, tripletGroup: true },
      { stringIdx: 2, relFret: 2, durationBeats: 1 / 3, measure: 2, tripletGroup: true },
      { stringIdx: 3, relFret: 0, durationBeats: 1 / 3, measure: 2, tripletGroup: true },
      { stringIdx: 2, relFret: 2, durationBeats: 1 / 3, measure: 2, tripletGroup: true },
      { stringIdx: 3, relFret: 0, durationBeats: 1 / 3, measure: 2, tripletGroup: true },
      { stringIdx: 3, relFret: 2, durationBeats: 1 / 3, measure: 2, tripletGroup: true },
      { stringIdx: 3, relFret: 0, durationBeats: 1 / 3, measure: 2, tripletGroup: true },
      { stringIdx: 3, relFret: 2, durationBeats: 1 / 3, measure: 2, tripletGroup: true },
      { stringIdx: 4, relFret: 0, durationBeats: 1 / 3, measure: 2, tripletGroup: true },
      { stringIdx: 3, relFret: 2, durationBeats: 1 / 3, measure: 2, tripletGroup: true },
      { stringIdx: 4, relFret: 0, durationBeats: 1 / 3, measure: 2, tripletGroup: true },
      { stringIdx: 4, relFret: 3, durationBeats: 1 / 3, measure: 2, tripletGroup: true },
      // Measure 3 (top turnaround & descend)
      { stringIdx: 4, relFret: 0, durationBeats: 1 / 3, measure: 3, tripletGroup: true },
      { stringIdx: 4, relFret: 3, durationBeats: 1 / 3, measure: 3, tripletGroup: true },
      { stringIdx: 5, relFret: 0, durationBeats: 1 / 3, measure: 3, tripletGroup: true },
      { stringIdx: 4, relFret: 3, durationBeats: 1 / 3, measure: 3, tripletGroup: true },
      { stringIdx: 5, relFret: 0, durationBeats: 1 / 3, measure: 3, tripletGroup: true },
      { stringIdx: 5, relFret: 3, durationBeats: 1 / 3, measure: 3, tripletGroup: true },
      { stringIdx: 5, relFret: 3, durationBeats: 1 / 3, measure: 3, tripletGroup: true },
      { stringIdx: 5, relFret: 0, durationBeats: 1 / 3, measure: 3, tripletGroup: true },
      { stringIdx: 4, relFret: 3, durationBeats: 1 / 3, measure: 3, tripletGroup: true },
      { stringIdx: 5, relFret: 0, durationBeats: 1 / 3, measure: 3, tripletGroup: true },
      { stringIdx: 4, relFret: 3, durationBeats: 1 / 3, measure: 3, tripletGroup: true },
      { stringIdx: 4, relFret: 0, durationBeats: 1 / 3, measure: 3, tripletGroup: true },
      // Measure 4 (resolve to root)
      { stringIdx: 4, relFret: 0, durationBeats: 1 / 3, measure: 4, tripletGroup: true },
      { stringIdx: 3, relFret: 2, durationBeats: 1 / 3, measure: 4, tripletGroup: true },
      { stringIdx: 3, relFret: 0, durationBeats: 1 / 3, measure: 4, tripletGroup: true },
      { stringIdx: 3, relFret: 0, durationBeats: 1 / 3, measure: 4, tripletGroup: true },
      { stringIdx: 2, relFret: 2, durationBeats: 1 / 3, measure: 4, tripletGroup: true },
      { stringIdx: 2, relFret: 0, durationBeats: 1 / 3, measure: 4, tripletGroup: true },
      { stringIdx: 1, relFret: 2, durationBeats: 1 / 3, measure: 4, tripletGroup: true },
      { stringIdx: 1, relFret: 0, durationBeats: 1 / 3, measure: 4, tripletGroup: true },
      { stringIdx: 0, relFret: 3, durationBeats: 1 / 3, measure: 4, tripletGroup: true },
      { stringIdx: 0, relFret: 0, durationBeats: 1, measure: 4 },
    ],
  },
  {
    id: 'ap-02',
    code: 'AP-02',
    title: '四音爬格子 · 交替撥弦',
    difficulty: '初級',
    type: '音階練習',
    technique: '交替撥弦',
    description: '初級 · 交替撥弦 · 穩定左右手同步與八分音符均勻度。',
    defaultRootSemitone: 9, // A (fret 5)
    scaleId: 'minor-pentatonic',
    defaultBpm: 80,
    measures: 3,
    baseFret: 5,
    relEvents: [
      { stringIdx: 0, relFret: 0, durationBeats: 0.5, measure: 1 },
      { stringIdx: 0, relFret: 3, durationBeats: 0.5, measure: 1 },
      { stringIdx: 1, relFret: 0, durationBeats: 0.5, measure: 1 },
      { stringIdx: 1, relFret: 2, durationBeats: 0.5, measure: 1 },
      { stringIdx: 2, relFret: 0, durationBeats: 0.5, measure: 1 },
      { stringIdx: 2, relFret: 2, durationBeats: 0.5, measure: 1 },
      { stringIdx: 3, relFret: 0, durationBeats: 0.5, measure: 1 },
      { stringIdx: 3, relFret: 2, durationBeats: 0.5, measure: 1 },
      { stringIdx: 4, relFret: 0, durationBeats: 0.5, measure: 2 },
      { stringIdx: 4, relFret: 3, durationBeats: 0.5, measure: 2 },
      { stringIdx: 5, relFret: 0, durationBeats: 0.5, measure: 2 },
      { stringIdx: 5, relFret: 3, durationBeats: 0.5, measure: 2 },
      { stringIdx: 5, relFret: 0, durationBeats: 0.5, measure: 2 },
      { stringIdx: 4, relFret: 3, durationBeats: 0.5, measure: 2 },
      { stringIdx: 4, relFret: 0, durationBeats: 0.5, measure: 2 },
      { stringIdx: 3, relFret: 2, durationBeats: 0.5, measure: 2 },
      { stringIdx: 3, relFret: 0, durationBeats: 0.5, measure: 3 },
      { stringIdx: 2, relFret: 2, durationBeats: 0.5, measure: 3 },
      { stringIdx: 2, relFret: 0, durationBeats: 0.5, measure: 3 },
      { stringIdx: 1, relFret: 2, durationBeats: 0.5, measure: 3 },
      { stringIdx: 1, relFret: 0, durationBeats: 0.5, measure: 3 },
      { stringIdx: 0, relFret: 3, durationBeats: 0.5, measure: 3 },
      { stringIdx: 0, relFret: 0, durationBeats: 1, measure: 3 },
    ],
  },
  {
    id: 'bl-03',
    code: 'BL-03',
    title: '經典藍調終止樂句',
    difficulty: '中級',
    type: '樂句即興',
    technique: '藍調推弦',
    description: '中級 · 藍調音階 · 加入 b5 藍調經過音的經典樂句。',
    defaultRootSemitone: 4, // E (fret 12 or 0 -> use 5 for A or 12 for E)
    scaleId: 'minor-blues',
    defaultBpm: 76,
    measures: 2,
    baseFret: 5,
    relEvents: [
      { stringIdx: 3, relFret: 2, durationBeats: 0.5, measure: 1 },
      { stringIdx: 3, relFret: 3, durationBeats: 0.5, measure: 1, technique: 'h' },
      { stringIdx: 3, relFret: 2, durationBeats: 0.5, measure: 1, technique: 'p' },
      { stringIdx: 3, relFret: 0, durationBeats: 0.5, measure: 1 },
      { stringIdx: 2, relFret: 2, durationBeats: 0.5, measure: 1 },
      { stringIdx: 3, relFret: 0, durationBeats: 0.5, measure: 1 },
      { stringIdx: 4, relFret: 0, durationBeats: 1, measure: 1 },
      { stringIdx: 4, relFret: 3, durationBeats: 0.5, measure: 2 },
      { stringIdx: 5, relFret: 0, durationBeats: 0.5, measure: 2 },
      { stringIdx: 4, relFret: 3, durationBeats: 0.5, measure: 2, technique: 'p' },
      { stringIdx: 4, relFret: 0, durationBeats: 0.5, measure: 2 },
      { stringIdx: 3, relFret: 2, durationBeats: 0.5, measure: 2 },
      { stringIdx: 2, relFret: 2, durationBeats: 1.5, measure: 2 },
    ],
  },
  {
    id: 'lg-04',
    code: 'LG-04',
    title: '圓滑音槌勾弦耐力練習',
    difficulty: '進階',
    type: '練習與樂句',
    technique: '槌勾弦',
    description: '進階 · 槌弦與勾弦連奏 · 強化左手獨立性與流暢度。',
    defaultRootSemitone: 7, // G major (fret 3)
    scaleId: 'major',
    defaultBpm: 88,
    measures: 2,
    baseFret: 3,
    relEvents: [
      { stringIdx: 3, relFret: 0, durationBeats: 0.5, measure: 1 },
      { stringIdx: 3, relFret: 2, durationBeats: 0.5, measure: 1, technique: 'h' },
      { stringIdx: 3, relFret: 4, durationBeats: 0.5, measure: 1, technique: 'h' },
      { stringIdx: 3, relFret: 2, durationBeats: 0.5, measure: 1, technique: 'p' },
      { stringIdx: 4, relFret: 0, durationBeats: 0.5, measure: 1 },
      { stringIdx: 4, relFret: 2, durationBeats: 0.5, measure: 1, technique: 'h' },
      { stringIdx: 4, relFret: 4, durationBeats: 0.5, measure: 1, technique: 'h' },
      { stringIdx: 4, relFret: 2, durationBeats: 0.5, measure: 1, technique: 'p' },
      { stringIdx: 5, relFret: 0, durationBeats: 0.5, measure: 2 },
      { stringIdx: 5, relFret: 2, durationBeats: 0.5, measure: 2, technique: 'h' },
      { stringIdx: 5, relFret: 4, durationBeats: 0.5, measure: 2, technique: 'h' },
      { stringIdx: 5, relFret: 2, durationBeats: 0.5, measure: 2, technique: 'p' },
      { stringIdx: 5, relFret: 0, durationBeats: 0.5, measure: 2, technique: 'p' },
      { stringIdx: 4, relFret: 4, durationBeats: 0.5, measure: 2 },
      { stringIdx: 4, relFret: 2, durationBeats: 1, measure: 2 },
    ],
  },
  {
    id: 'ar-05',
    code: 'AR-05',
    title: '大三和弦分解琶音',
    difficulty: '初級',
    type: '分解和弦',
    technique: '指彈分解',
    description: '初級 · 分解和弦 · 熟悉大調三和弦 1-3-5 在指板上的位置。',
    defaultRootSemitone: 0, // C major (fret 8)
    scaleId: 'major',
    defaultBpm: 72,
    measures: 2,
    baseFret: 8,
    relEvents: [
      { stringIdx: 0, relFret: 0, durationBeats: 0.5, measure: 1 },
      { stringIdx: 1, relFret: 2, durationBeats: 0.5, measure: 1 },
      { stringIdx: 2, relFret: 2, durationBeats: 0.5, measure: 1 },
      { stringIdx: 3, relFret: 1, durationBeats: 0.5, measure: 1 },
      { stringIdx: 4, relFret: 0, durationBeats: 0.5, measure: 1 },
      { stringIdx: 5, relFret: 0, durationBeats: 0.5, measure: 1 },
      { stringIdx: 5, relFret: 4, durationBeats: 0.5, measure: 1 },
      { stringIdx: 5, relFret: 0, durationBeats: 0.5, measure: 1 },
      { stringIdx: 4, relFret: 0, durationBeats: 0.5, measure: 2 },
      { stringIdx: 3, relFret: 1, durationBeats: 0.5, measure: 2 },
      { stringIdx: 2, relFret: 2, durationBeats: 0.5, measure: 2 },
      { stringIdx: 1, relFret: 2, durationBeats: 0.5, measure: 2 },
      { stringIdx: 0, relFret: 0, durationBeats: 2, measure: 2 },
    ],
  },
  {
    id: 'ac-06',
    code: 'AC-06',
    title: '木吉他抒情獨奏 · 滑音與揉弦',
    difficulty: '中級',
    type: '樂句即興',
    technique: '指彈分解',
    description: '中級 · 木吉他抒情獨奏 · 結合滑音(/)、捶弦(h)、勾弦(p)與自然揉弦(v)表現力。',
    defaultRootSemitone: 7, // G major (baseFret 3)
    scaleId: 'major',
    defaultBpm: 72,
    measures: 4,
    baseFret: 3,
    relEvents: [
      // Measure 1: Melodic climb with slide & hammer-on
      { stringIdx: 3, relFret: 4, durationBeats: 0.5, measure: 1 },
      { stringIdx: 4, relFret: 2, durationBeats: 0.5, measure: 1 },
      { stringIdx: 4, relFret: 5, durationBeats: 0.5, measure: 1, technique: '/' },
      { stringIdx: 4, relFret: 7, durationBeats: 0.5, measure: 1, technique: 'h' },
      { stringIdx: 4, relFret: 5, durationBeats: 0.5, measure: 1, technique: 'p' },
      { stringIdx: 5, relFret: 4, durationBeats: 1.5, measure: 1, technique: 'v' },
      // Measure 2: Singing phrase on high strings
      { stringIdx: 5, relFret: 5, durationBeats: 0.5, measure: 2, technique: 'h' },
      { stringIdx: 5, relFret: 4, durationBeats: 0.5, measure: 2, technique: 'p' },
      { stringIdx: 4, relFret: 5, durationBeats: 0.5, measure: 2 },
      { stringIdx: 4, relFret: 7, durationBeats: 0.5, measure: 2, technique: '/' },
      { stringIdx: 5, relFret: 7, durationBeats: 0.5, measure: 2 },
      { stringIdx: 5, relFret: 5, durationBeats: 1.5, measure: 2, technique: 'v' },
      // Measure 3: Gentle bend & descending melody
      { stringIdx: 4, relFret: 7, durationBeats: 0.5, measure: 3 },
      { stringIdx: 4, relFret: 7, durationBeats: 1, measure: 3, technique: 'b' },
      { stringIdx: 4, relFret: 5, durationBeats: 0.5, measure: 3, technique: 'p' },
      { stringIdx: 3, relFret: 4, durationBeats: 0.5, measure: 3 },
      { stringIdx: 3, relFret: 6, durationBeats: 0.5, measure: 3, technique: 'h' },
      { stringIdx: 4, relFret: 5, durationBeats: 1, measure: 3, technique: 'v' },
      // Measure 4: Warm resolution to root
      { stringIdx: 4, relFret: 2, durationBeats: 0.5, measure: 4 },
      { stringIdx: 4, relFret: 5, durationBeats: 0.5, measure: 4, technique: '/' },
      { stringIdx: 4, relFret: 2, durationBeats: 0.5, measure: 4, technique: 'p' },
      { stringIdx: 3, relFret: 4, durationBeats: 0.5, measure: 4 },
      { stringIdx: 3, relFret: 2, durationBeats: 0.5, measure: 4, technique: 'p' },
      { stringIdx: 2, relFret: 2, durationBeats: 1.5, measure: 4, technique: 'v' },
    ],
  },
];

export function transposeExerciseEvents(
  exercise: PracticeExercise,
  targetRootSemitone: number | null
): { events: TabEvent[]; baseFret: number; rootSemitone: number } {
  const root = targetRootSemitone === null ? exercise.defaultRootSemitone : targetRootSemitone;
  // Calculate 6th string fret for root
  const openLowE = STANDARD_TUNING_MIDI[0] % 12; // 4 (E)
  let baseFret = (root - openLowE + 12) % 12;
  if (baseFret === 0) baseFret = 12;
  if (baseFret < 2) baseFret += 12;
  if (baseFret > 12) baseFret -= 12;

  const events: TabEvent[] = exercise.relEvents.map((e) => ({
    stringIdx: e.stringIdx,
    fret: baseFret + e.relFret,
    durationBeats: e.durationBeats,
    measure: e.measure,
    tripletGroup: e.tripletGroup,
    technique: e.technique,
  }));

  return { events, baseFret, rootSemitone: root };
}
