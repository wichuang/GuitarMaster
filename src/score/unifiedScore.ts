import type { AINoteSongV1, SongMeasure } from './legacy/lib/scoreBridge';
import {
  ChordQuality,
  CHORD_QUALITY_SUFFIX,
  NOTE_NAMES_FLAT,
  NOTE_NAMES_SHARP,
  STANDARD_TUNING_MIDI,
  semitoneToNote,
} from '../music/theory';
import { ChordVoicing, getChordVoicings } from '../music/chords';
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
  lyric?: string;
  lyric2?: string;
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
  rawAINote?: AINoteSongV1;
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

export function findNearestBarreVoicing(
  rootSemitone: number,
  quality: ChordQuality,
  targetFret: number
): ChordVoicing | null {
  const barreList = getChordVoicings(rootSemitone, quality, ['barre']);
  const allList = getChordVoicings(rootSemitone, quality, ['barre', 'open']);
  const pool = targetFret >= 3 && barreList.length > 0 ? barreList : allList;
  if (pool.length === 0) return null;

  let best = pool[0];
  let bestDist = Infinity;
  for (const v of pool) {
    const played = v.frets.filter((f) => f > 0);
    const avgFret = played.length > 0 ? played.reduce((a, b) => a + b, 0) / played.length : 0;
    const dist = Math.abs(avgFret - targetFret);
    if (dist < bestDist) {
      bestDist = dist;
      best = v;
    }
  }
  return best;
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
    let rawJsonObj: Record<string, unknown> | null = null;
    try {
      rawJsonObj = JSON.parse(text);
    } catch {
      rawJsonObj = null;
    }

    const parsed = parseEcosystemJson(text) as {
      format?: string;
      formatLabel?: string;
      song?: Parameters<typeof normalizeLegacyRawScore>[0];
    };
    const songObj = parsed?.song || (parsed as unknown as Parameters<typeof normalizeLegacyRawScore>[0]);
    const normalized = normalizeLegacyRawScore(
      songObj,
      `匯入 JSON · ${parsed?.formatLabel || parsed?.format || 'json'}`
    );

    // Preserve full AINoteSongV1 (including lyrics, dual-line lyrics, sections, roadmap, chordLibrary!)
    if (rawJsonObj && rawJsonObj.schemaVersion === 'ainote-song-v1' && Array.isArray(rawJsonObj.sections)) {
      const ainote = rawJsonObj as unknown as AINoteSongV1;
      normalized.rawAINote = ainote;
      if (ainote.meta?.artist) normalized.subtitle = ainote.meta.artist;
      if (ainote.meta?.key) normalized.keyName = ainote.meta.key;

      // Also copy per-note lyrics onto UnifiedNote in order for the inline editor
      const flatLyrics: { lyric?: string; lyric2?: string }[] = [];
      for (const sec of ainote.sections) {
        for (const m of sec.measures || []) {
          for (const ev of m.events || []) {
            if (ev.type === 'note') {
              flatLyrics.push({ lyric: ev.lyric, lyric2: ev.lyric2 });
            }
          }
        }
      }
      normalized.notes = normalized.notes.map((n, idx) => ({
        ...n,
        lyric: flatLyrics[idx]?.lyric || n.lyric,
        lyric2: flatLyrics[idx]?.lyric2 || n.lyric2,
      }));
    }

    return normalized;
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

const SEMI_TO_JP: { jianpu: number; accidental: '' | '#' | 'b' }[] = [
  { jianpu: 1, accidental: '' },
  { jianpu: 1, accidental: '#' },
  { jianpu: 2, accidental: '' },
  { jianpu: 3, accidental: 'b' },
  { jianpu: 3, accidental: '' },
  { jianpu: 4, accidental: '' },
  { jianpu: 4, accidental: '#' },
  { jianpu: 5, accidental: '' },
  { jianpu: 5, accidental: '#' },
  { jianpu: 6, accidental: '' },
  { jianpu: 7, accidental: 'b' },
  { jianpu: 7, accidental: '' },
];

/**
 * Converts GuitarMaster's UnifiedScore into AINoteSongV1 so it can be rendered
 * with AINotes' Classic Band PDF Score exporter (新樂譜 / 滾石出版風格).
 */
export function unifiedScoreToAINoteV1(score: UnifiedScore): AINoteSongV1 {
  // If this score came from a full AINoteSongV1 (with lyrics, sections, roadmap, etc.),
  // preserve all original lyrics & structure while syncing edited metadata!
  if (score.rawAINote) {
    return {
      ...score.rawAINote,
      meta: {
        ...score.rawAINote.meta,
        title: score.title,
        artist: score.subtitle || score.rawAINote.meta.artist,
        key: score.keyName || score.rawAINote.meta.key,
        tempo: score.bpm,
        defaultTimeSignature: score.timeSig,
      },
    };
  }

  const beatsPerBar = score.timeSig === '3/4' ? 3 : score.timeSig === '6/8' ? 6 : 4;
  const secPerBeat = 60 / Math.max(30, score.bpm);
  const barSec = secPerBeat * beatsPerBar;
  const totalBars = Math.max(1, Math.min(200, Math.ceil(score.duration / barSec)));
  const keyPc = parseChordLabel(score.keyName || 'C').rootSemitone;

  const measures: SongMeasure[] = [];
  for (let mIdx = 0; mIdx < totalBars; mIdx++) {
    const mStart = mIdx * barSec;
    const mEnd = (mIdx + 1) * barSec;

    const mChords = score.chords
      .filter((c) => c.time >= mStart - 0.05 && c.time < mEnd - 0.05)
      .map((c) => ({
        atBeat: Math.max(0, Math.round(((c.time - mStart) / secPerBeat) * 4) / 4),
        symbol: c.symbol,
      }));

    if (mChords.length === 0 && mIdx === 0 && score.chords[0]) {
      mChords.push({ atBeat: 0, symbol: score.chords[0].symbol });
    }

    const mEvents = score.notes
      .filter((n) => n.time >= mStart - 0.04 && n.time < mEnd - 0.04)
      .map((n) => {
        const diff = n.midi - (60 + keyPc);
        const rel = ((diff % 12) + 12) % 12;
        const octave = Math.floor(diff / 12);
        const jp = SEMI_TO_JP[rel] || { jianpu: 1, accidental: '' as const };
        const noteName = `${NOTE_NAMES_SHARP[n.midi % 12]}${Math.floor(n.midi / 12) - 1}`;
        return {
          type: 'note' as const,
          jianpu: jp.jianpu,
          octave,
          accidental: jp.accidental,
          display: `${jp.accidental}${jp.jianpu}`,
          noteName,
          midiNote: n.midi,
          startBeat: Math.max(0, Math.round(((n.time - mStart) / secPerBeat) * 4) / 4),
          durationBeats: Math.max(0.25, Math.round((n.duration / secPerBeat) * 4) / 4),
          lyric: n.lyric,
          lyric2: n.lyric2,
          tab: { string: n.stringNum, fret: n.fret },
          leadTab: { string: n.stringNum, fret: n.fret },
        };
      });

    measures.push({
      measure: mIdx + 1,
      timeSignature: score.timeSig,
      chords: mChords,
      events: mEvents,
    });
  }

  return {
    schemaVersion: 'ainote-song-v1',
    meta: {
      title: score.title,
      artist: score.subtitle || 'GuitarMaster',
      key: score.keyName || 'C',
      tempo: score.bpm,
      defaultTimeSignature: score.timeSig,
      capoForOriginal: 0,
    },
    roadmap: [{ sectionId: 'main' }],
    chordLibrary: {},
    sections: [
      {
        id: 'main',
        label: 'Main',
        measures,
      },
    ],
  };
}
