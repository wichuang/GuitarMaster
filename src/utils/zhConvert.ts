import * as OpenCC from 'opencc-js';
import type { UnifiedScore } from '../score/unifiedScore';

let cachedConverter: ((text: string) => string) | null = null;

function getS2TConverter(): (text: string) => string {
  if (!cachedConverter) {
    cachedConverter = OpenCC.Converter({ from: 'cn', to: 'tw' });
  }
  return cachedConverter;
}

/** Convert Simplified Chinese text to Traditional Chinese (Taiwan standard). */
export function convertSimplifiedToTraditional(text: string): string {
  if (!text) return text;
  try {
    return getS2TConverter()(text);
  } catch {
    return text;
  }
}

/**
 * Phrase-aware conversion of an array of per-note lyrics:
 * joins adjacent lyrics with a zero-width separator so OpenCC can use phrase context
 * (e.g. correctly disambiguating 干/乾, 发/發/髮, 里/裡) while keeping 1-to-1 note mapping.
 */
function convertLyricList(list: (string | undefined)[]): { values: (string | undefined)[]; changed: number } {
  const conv = getS2TConverter();
  let changed = 0;

  // Group contiguous non-empty single-char lyrics for phrase-level context conversion
  const out = [...list];
  let i = 0;
  while (i < list.length) {
    if (!list[i]) {
      i++;
      continue;
    }
    const start = i;
    const chunks: string[] = [];
    while (i < list.length && list[i]) {
      chunks.push(list[i]!);
      i++;
    }
    const joined = chunks.join('');
    const convertedJoined = conv(joined);
    if (convertedJoined.length === joined.length) {
      let offset = 0;
      for (let k = 0; k < chunks.length; k++) {
        const len = chunks[k].length;
        const piece = convertedJoined.slice(offset, offset + len);
        offset += len;
        if (piece !== chunks[k]) changed++;
        out[start + k] = piece;
      }
    } else {
      for (let k = 0; k < chunks.length; k++) {
        const piece = conv(chunks[k]);
        if (piece !== chunks[k]) changed++;
        out[start + k] = piece;
      }
    }
  }
  return { values: out, changed };
}

/** Convert title, subtitle, all note lyrics, and rawAINote lyrics from Simplified to Traditional Chinese. */
export function convertScoreToTraditional(score: UnifiedScore): { score: UnifiedScore; changedCount: number } {
  let changedCount = 0;

  const nextTitle = convertSimplifiedToTraditional(score.title);
  if (nextTitle !== score.title) changedCount++;

  const nextSubtitle = score.subtitle ? convertSimplifiedToTraditional(score.subtitle) : score.subtitle;
  if (nextSubtitle !== score.subtitle) changedCount++;

  const l1 = convertLyricList(score.notes.map((n) => n.lyric));
  const l2 = convertLyricList(score.notes.map((n) => n.lyric2));
  changedCount += l1.changed + l2.changed;

  const nextNotes = score.notes.map((n, idx) => ({
    ...n,
    lyric: l1.values[idx],
    lyric2: l2.values[idx],
  }));

  let nextRawAINote = score.rawAINote;
  if (nextRawAINote) {
    nextRawAINote = {
      ...nextRawAINote,
      meta: {
        ...nextRawAINote.meta,
        title: convertSimplifiedToTraditional(nextRawAINote.meta.title),
        artist: nextRawAINote.meta.artist
          ? convertSimplifiedToTraditional(nextRawAINote.meta.artist)
          : nextRawAINote.meta.artist,
      },
      sections: nextRawAINote.sections.map((sec) => ({
        ...sec,
        label: sec.label ? convertSimplifiedToTraditional(sec.label) : sec.label,
        measures: (sec.measures || []).map((m) => ({
          ...m,
          events: (m.events || []).map((ev) => ({
            ...ev,
            lyric: ev.lyric ? convertSimplifiedToTraditional(ev.lyric) : ev.lyric,
            lyric2: ev.lyric2 ? convertSimplifiedToTraditional(ev.lyric2) : ev.lyric2,
          })),
        })),
      })),
    };
  }

  return {
    score: {
      ...score,
      title: nextTitle,
      subtitle: nextSubtitle,
      notes: nextNotes,
      rawAINote: nextRawAINote,
    },
    changedCount,
  };
}
