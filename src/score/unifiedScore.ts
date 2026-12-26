import {
  ChordQuality,
  CHORD_QUALITY_SUFFIX,
  NOTE_NAMES_FLAT,
  NOTE_NAMES_SHARP,
  STANDARD_TUNING_MIDI,
  semitoneToNote,
} from '../music/theory';
import { getChordVoicings } from '../music/chords';
// @ts-ignore - JS parser modules ported from Guitar-Tab-3D-Player
import {
  parseAsciiTab,
  parseStaffNotation,
  parseJianpu,
  parseEcosystemJson,
  detectScoreFormat,
  SCORE_SAMPLES,
} from './legacy/parsers/index.js';
// @ts-ignore - JS presets ported from Guitar-Tab-3D-Player
import { PRESETS } from './legacy/data/presets.js';

export type ScoreTechnique = 'h' | 'p' | '/' | '\\' | 'b' | '~' | 'x' | 'g' | '';

export interface UnifiedNote {
  id: string;
  time: number; // seconds
  duration: number; // seconds
  stringNum: number; // 1 = high e, 6 = low E
  stringIdx: number; // 0 = low E, 5 = high e
  fret: number;
  midi: number;
  finger?: number;
  technique?: ScoreTechnique;
  isLead?: boolean;
}

export interface UnifiedChord {
  time: number;
  duration: number;
  symbol: string;
  rootSemitone: number;
  quality: ChordQuality;
  frets?: number[]; // 6 strings low E..high e
}

export interface UnifiedScore {
  id: string;
  title: string;
  subtitle?: string;
  sourceLabel: string;
  bpm: number;
  keyName: string;
  timeSig: '4/4' | '3/4' | '6/8';
  duration: number;
  mediaUrl?: string;
  chords: UnifiedChord[];
  notes: UnifiedNote[];
}

export function parseChordLabel(symbol: string): {
  rootSemitone: number;
  quality: ChordQuality;
} {
  const clean = (symbol || 'C').trim().split('/')[0];
  const m = clean.match(/^([A-G](?:#|b)?)(.*)$/);
  if (!m) return { rootSemitone: 0, quality: 'maj' };
  const [, rootStr, suf] = m;
  let root = (NOTE_NAMES_SHARP as readonly string[]).indexOf(rootStr);
  if (root === -1) root = (NOTE_NAMES_FLAT as readonly string[]).indexOf(rootStr);
  if (root === -1) root = 0;

  const entries = Object.entries(CHORD_QUALITY_SUFFIX) as [ChordQuality, string][];
  const found = entries.find(([, s]) => s === suf);
  if (found) return { rootSemitone: root, quality: found[0] };
  if (suf === 'm' || suf === 'min') return { rootSemitone: root, quality: 'min' };
  if (suf === 'M7') return { rootSemitone: root, quality: 'maj7' };
  return { rootSemitone: root, quality: 'maj' };
}

export function suggestFinger(fret: number, minWindowFret = 1): number {
  if (fret <= 0) return 0;
  const rel = fret - Math.max(1, minWindowFret) + 1;
  return Math.max(1, Math.min(4, rel));
}

export function fingerNameZh(finger?: number): string {
  if (!finger || finger <= 0) return '空弦 (0)';
  if (finger === 1) return '食指 (1指)';
  if (finger === 2) return '中指 (2指)';
  if (finger === 3) return '無名指 (3指)';
  return '小指 (4指)';
}

export function techniqueNameZh(tech?: ScoreTechnique): string {
  if (!tech) return '—';
  const map: Record<string, string> = {
    h: 'H 捶弦',
    p: 'P 勾弦',
    '/': '/ 上滑音',
    '\\': '\\ 下滑音',
    b: '↗ 推弦',
    '~': '~ 顫音',
    x: '× 消音',
    g: '() 幽靈音',
  };
  return map[tech] || tech;
}

export function normalizeLegacyRawScore(
  raw: {
    id?: string;
    title?: string;
    section?: string;
    watermark?: string;
    bpm?: number;
    key?: string;
    timeSig?: string;
    duration?: number;
    chords?: { time: number; name?: string; symbol?: string; frets?: number[] }[];
    notes?: {
      time: number;
      duration?: number;
      string?: number; // 1=high e..6=low E
      stringIdx?: number; // 0=low E..5=high e
      fret: number;
      finger?: number;
      technique?: string;
    }[];
  },
  sourceLabel = '匯入樂譜'
): UnifiedScore {
  const bpm = Number(raw.bpm) > 20 ? Number(raw.bpm) : 96;
  const rawNotes = Array.isArray(raw.notes) ? raw.notes : [];

  const notes: UnifiedNote[] = rawNotes
    .map((n, idx) => {
      const stringNum =
        typeof n.string === 'number'
          ? Math.max(1, Math.min(6, n.string))
          : typeof n.stringIdx === 'number'
          ? 6 - Math.max(0, Math.min(5, n.stringIdx))
          : 1;
      const stringIdx = 6 - stringNum;
      const fret = Math.max(0, Math.min(22, Number(n.fret) || 0));
      const midi = STANDARD_TUNING_MIDI[stringIdx] + fret;
      const rawTech = (n.technique || '').toLowerCase();
      const technique: ScoreTechnique =
        rawTech === 'h' ||
        rawTech === 'p' ||
        rawTech === '/' ||
        rawTech === '\\' ||
        rawTech === 'b' ||
        rawTech === '~' ||
        rawTech === 'x' ||
        rawTech === 'g'
          ? (rawTech as ScoreTechnique)
          : '';
      return {
        id: `n-${idx}-${n.time}`,
        time: Math.max(0, Number(n.time) || 0),
        duration: Math.max(0.12, Number(n.duration) || 0.45),
        stringNum,
        stringIdx,
        fret,
        midi,
        finger: typeof n.finger === 'number' ? n.finger : suggestFinger(fret, Math.max(1, fret - 2)),
        technique,
        isLead: true,
      };
    })
    .sort((a, b) => a.time - b.time);

  const maxNoteEnd = notes.reduce((acc, n) => Math.max(acc, n.time + n.duration), 0);
  const duration = Math.max(Number(raw.duration) || 0, maxNoteEnd + 0.8, 4);

  const rawChords = Array.isArray(raw.chords) ? raw.chords : [];
  const sortedChords = [...rawChords].sort((a, b) => (a.time || 0) - (b.time || 0));
  const chords: UnifiedChord[] = sortedChords.map((c, idx) => {
    const symbol = c.name || c.symbol || 'C';
    const { rootSemitone, quality } = parseChordLabel(symbol);
    const nextTime = sortedChords[idx + 1]?.time ?? duration;
    const voicing = getChordVoicings(rootSemitone, quality, ['open', 'barre'])[0];
    return {
      time: Math.max(0, Number(c.time) || 0),
      duration: Math.max(0.5, nextTime - (Number(c.time) || 0)),
      symbol,
      rootSemitone,
      quality,
      frets: Array.isArray(c.frets) && c.frets.length === 6 ? c.frets : voicing?.frets,
    };
  });

  const keyName = raw.key || (chords[0] ? semitoneToNote(chords[0].rootSemitone) : 'C');
  const timeSig: '4/4' | '3/4' | '6/8' =
    raw.timeSig === '3/4' || raw.timeSig === '6/8' ? raw.timeSig : '4/4';

  return {
    id: raw.id || `score-${Date.now()}`,
    title: raw.title || '未命名樂譜',
    subtitle: raw.watermark || raw.section || 'GuitarMaster',
    sourceLabel,
    bpm,
    keyName,
    timeSig,
    duration,
    chords,
    notes,
  };
}

export function convertAiAnalyzeResponseToScore(resp: Record<string, unknown>): UnifiedScore {
  const bpm = Number(resp.bpm) || 100;
  const title = String(resp.title || 'AI 辨識樂譜');
  const keyName = String(resp.key || 'C');
  const mediaUrl = typeof resp.media_url === 'string' ? resp.media_url : undefined;

  const rawNotes = (Array.isArray(resp.notes) ? resp.notes : []) as Record<string, unknown>[];
  const rawChords = (Array.isArray(resp.chords) ? resp.chords : []) as Record<string, unknown>[];

  const mappedNotes = rawNotes.map((n) => ({
    time: Number(n.time ?? n.start ?? 0),
    duration: Number(n.duration ?? 0.45),
    string: Number(n.string ?? 1),
    fret: Number(n.fret ?? 0),
    finger: typeof n.finger === 'number' ? n.finger : undefined,
    technique: typeof n.technique === 'string' ? n.technique : '',
  }));

  const mappedChords = rawChords.map((c) => ({
    time: Number(c.time ?? c.start ?? 0),
    name: String(c.chord ?? c.name ?? c.symbol ?? 'C'),
  }));

  const score = normalizeLegacyRawScore(
    {
      title,
      section: String(resp.engine || 'AI 辨識'),
      bpm,
      key: keyName,
      duration: Number(resp.duration) || undefined,
      chords: mappedChords,
      notes: mappedNotes,
    },
    `AI 辨識 · ${String(resp.engine || 'AINotes')}`
  );
  score.mediaUrl = mediaUrl;
  return score;
}

export function parseImportedScore(
  text: string,
  format: 'auto' | 'tab' | 'staff' | 'jianpu' | 'json',
  filename = '',
  defaultBpm = 96
): UnifiedScore {
  const resolved = format === 'auto' ? detectScoreFormat(filename, text) : format;
  if (resolved === 'json') {
    const parsed = parseEcosystemJson(text) as {
      format?: string;
      formatLabel?: string;
      song?: Parameters<typeof normalizeLegacyRawScore>[0];
    };
    const songObj = parsed?.song || (parsed as unknown as Parameters<typeof normalizeLegacyRawScore>[0]);
    return normalizeLegacyRawScore(songObj, `匯入 JSON · ${parsed?.formatLabel || parsed?.format || 'json'}`);
  }
  if (resolved === 'tab') {
    const parsed = parseAsciiTab(text, { bpm: defaultBpm, title: filename || '六線譜匯入' });
    return normalizeLegacyRawScore(parsed, '匯入六線譜 · ASCII TAB');
  }
  if (resolved === 'staff') {
    const parsed = parseStaffNotation(text, { bpm: defaultBpm, title: filename || '五線譜匯入' });
    return normalizeLegacyRawScore(parsed, '匯入五線譜 · ABC / XML');
  }
  const parsed = parseJianpu(text, { bpm: defaultBpm, title: filename || '簡譜匯入' });
  return normalizeLegacyRawScore(parsed, '匯入簡譜 · 1234567');
}

export const BUILTIN_SCORES: UnifiedScore[] = Object.entries(
  PRESETS as Record<string, Parameters<typeof normalizeLegacyRawScore>[0]>
).map(([id, p], idx) => normalizeLegacyRawScore({ ...p, id }, `內建示範 #${idx + 1}`));

export const IMPORT_SAMPLES = SCORE_SAMPLES as {
  tab: { title: string; bpm: number; content: string };
  staff: { title: string; bpm: number; content: string };
  jianpu: { title: string; bpm: number; key: string; content: string };
};

export function formatScoreTime(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function exportScoreToAsciiTab(score: UnifiedScore): string {
  const strings = ['e', 'B', 'G', 'D', 'A', 'E'];
  const cols = score.notes.slice(0, 120);
  const lines = strings.map((s) => `${s}|`);
  cols.forEach((n) => {
    const fStr = String(n.fret).padEnd(2, '-');
    for (let sNum = 1; sNum <= 6; sNum++) {
      lines[sNum - 1] += sNum === n.stringNum ? `-${fStr}-` : '----';
    }
  });
  return `${score.title} (${score.bpm} BPM · ${score.keyName})\n\n${lines.map((l) => `${l}|`).join('\n')}`;
}
