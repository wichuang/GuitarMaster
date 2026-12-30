/**
 * scoreBridge.d.ts — AINote (ainote-song-v1) ↔ GuitarScaleMixer (GuitarScore) TypeScript 型別宣告
 * 自動配對同目錄的 scoreBridge.js。
 */

export interface TabPos {
  string: number; // 6 (低E) ~ 1 (高e)
  fret: number;
}

export interface SongEvent {
  type: "note" | "rest";
  jianpu: number;
  octave?: number;
  accidental?: "" | "#" | "b";
  display: string;
  noteName?: string;
  midiNote?: number;
  startBeat: number;
  durationBeats: number;
  tieFromPrev?: boolean;
  lyric?: string;
  lyric2?: string;
  tab?: TabPos;
  leadTab?: TabPos;
}

export interface SongChord {
  symbol: string;
  atBeat: number;
  bassTab?: TabPos & { midi: number };
}

export interface SongMeasure {
  measure: number;
  timeSignature: string; // e.g. "4/4", "2/4"
  chords: SongChord[];
  events: SongEvent[];
  repeatStart?: boolean;
  repeatEnd?: boolean;
  dalSegnoMark?: boolean;
  expression?: string;
  fermata?: boolean;
  note?: string;
  lyricsLine1?: string;
  lyricsLine2?: string;
}

export interface GuitarScaleMixerMeta {
  originalName?: string;
  rawText?: string;
  scaleType?: string;
  startString?: number;
  octaveOffset?: number;
  youtubeUrl?: string;
  showYoutube?: boolean;
  youtubeLayout?: { x: number; y: number; width: number; height: number };
  viewMode?: string;
  ticksPerBeat?: number;
}

export interface AINoteSongV1 {
  schemaVersion: "ainote-song-v1";
  meta: {
    title: string;
    artist?: string;
    key: string;
    relativeMinor?: string;
    originalKey?: string;
    originalMinor?: string;
    capoForOriginal?: number;
    tempo: number;
    defaultTimeSignature: string;
    pitchStandard?: string;
    tuning?: string[];
    sources?: string[];
    correctionsApplied?: string[];
    guitarScaleMixer?: GuitarScaleMixerMeta;
    [k: string]: unknown;
  };
  chordLibrary: Record<string, { frets: (number | "x")[]; altFrets?: (number | "x")[] }>;
  roadmap: { sectionId: string; lyricVariant?: 1 | 2; note?: string }[];
  sections: { id: string; label: string; measures: SongMeasure[] }[];
  abcReference?: string;
}

export interface GuitarScoreToken {
  isSeparator?: boolean;
  isRest?: boolean;
  isPaddingRest?: boolean;
  isExtension?: boolean;
  isNote?: boolean;
  jianpu: number | string;
  displayStr: string;
  noteName?: string;
  octave?: number;
  midiNote?: number | null;
  accidentalStr?: "" | "#" | "b";
  index?: number;
  durationBeats?: number;
  startBeat?: number;
  chord?: string;
  tab?: TabPos;
  leadTab?: TabPos;
  lyric?: string;
  lyric2?: string;
  tieFromPrev?: boolean;
}

export interface GuitarScoreFile {
  name: "GuitarScore" | string;
  data: {
    text: string;
    notes: GuitarScoreToken[];
    key: string;
    scaleType: string;
    tempo: number;
    startString: number;
    octaveOffset: number;
    youtubeUrl?: string;
    showYoutube?: boolean;
    youtubeLayout?: { x: number; y: number; width: number; height: number };
    viewMode?: string;
    ticksPerBeat?: number;
    ainoteExtension?: {
      schemaVersion: "ainote-song-v1";
      rhythmExact: boolean;
      meta: Record<string, unknown>;
      chordLibrary: AINoteSongV1["chordLibrary"];
      roadmap: AINoteSongV1["roadmap"];
      sections: { id: string; label: string; measureCount: number }[];
      measures: Omit<SongMeasure, "events">[];
      abcReference?: string;
    };
  };
}

export type ScoreFormat = "ainote-song-v1" | "guitar-score" | "unknown";
export type RhythmMode = "slot-compact" | "grid-16th";

export interface ConvertOptions {
  title?: string;
  fileName?: string;
  rhythmMode?: RhythmMode;
  includeExtended?: boolean;
}

export interface ImportResult<T = AINoteSongV1 | GuitarScoreFile> {
  ok: boolean;
  sourceFormat: ScoreFormat;
  data?: T;
  song?: AINoteSongV1;
  errors: string[];
  warnings: string[];
}

export interface SongSummary {
  title: string;
  artist?: string;
  key: string;
  relativeMinor?: string;
  tempo: number;
  sectionCount: number;
  measureCount: number;
  noteCount: number;
  chordCount: number;
  meterChanges: string[];
}

export function detectScoreFormat(input: unknown): ScoreFormat;
export function validateAINoteSong(song: unknown): { errors: string[]; warnings: string[] };
export function guitarScoreToAINote(
  raw: GuitarScoreFile | Record<string, unknown>,
  options?: ConvertOptions
): { song: AINoteSongV1; warnings: string[] };
export function ainoteToGuitarScore(
  song: AINoteSongV1,
  options?: ConvertOptions
): GuitarScoreFile;
export function parseAndConvertImport(
  input: string | unknown,
  targetFormat?: "ainote" | "guitarscore",
  options?: ConvertOptions
): ImportResult;
export function summarizeSong(song: AINoteSongV1): SongSummary;
export function midiToScientific(midi: number): string;
export function midiToPitchClass(midi: number): string;
export function formatAINoteDisplay(jianpu: number, octave?: number, accidental?: string): string;
export function formatGuitarScoreDisplay(jianpu: number, octave?: number, accidental?: string): string;
export function parseGuitarScoreDisplay(displayStr: string): {
  jianpu: number;
  octave: number;
  accidental: "" | "#" | "b";
};
