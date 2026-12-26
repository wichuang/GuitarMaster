import { mapMidiNotesToFretboard } from './fingering.js';

const PITCH_SEMITONE = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

// 常見調號升降記號表（給 ABC 記譜法使用）
const KEY_ACCIDENTALS = {
  C: {},
  Am: {},
  G: { F: 1 },
  Em: { F: 1 },
  D: { F: 1, C: 1 },
  Bm: { F: 1, C: 1 },
  A: { F: 1, C: 1, G: 1 },
  'F#m': { F: 1, C: 1, G: 1 },
  E: { F: 1, C: 1, G: 1, D: 1 },
  'C#m': { F: 1, C: 1, G: 1, D: 1 },
  B: { F: 1, C: 1, G: 1, D: 1, A: 1 },
  F: { B: -1 },
  Dm: { B: -1 },
  Bb: { B: -1, E: -1 },
  Gm: { B: -1, E: -1 },
  Eb: { B: -1, E: -1, A: -1 },
  Cm: { B: -1, E: -1, A: -1 },
};

/**
 * 解析標準科學音名（如 C4, F#4, Bb3, E5）為 MIDI 音高
 */
function scientificNoteToMidi(token) {
  const m = token.match(/^([A-Ga-g])([#b]?)(-?\d)$/);
  if (!m) return null;
  const letter = m[1].toUpperCase();
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  const octave = parseInt(m[3], 10);
  return (octave + 1) * 12 + PITCH_SEMITONE[letter] + acc;
}

/**
 * 解析 MusicXML（.xml / .musicxml）檔案文字
 */
export function parseMusicXml(xmlText, { title = 'MusicXML 樂譜', bpm: fallbackBpm = 96, position = 'auto' } = {}) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('MusicXML 格式解析失敗，請確認檔案為合法的 XML');
  }

  const workTitle =
    doc.querySelector('work-title')?.textContent?.trim() ||
    doc.querySelector('movement-title')?.textContent?.trim() ||
    title;

  let bpm = fallbackBpm;
  const soundEl = doc.querySelector('sound[tempo]');
  if (soundEl) {
    const t = parseFloat(soundEl.getAttribute('tempo'));
    if (Number.isFinite(t) && t > 20 && t < 300) bpm = Math.round(t);
  }

  const part = doc.querySelector('part');
  if (!part) {
    throw new Error('MusicXML 中找不到 <part> 樂譜內容');
  }

  let divisions = 1;
  let currentBeats = 0;
  let lastNoteStartBeats = 0;
  const secPerBeat = 60 / bpm;

  const directTabNotes = [];
  const midiNotes = [];
  const chords = [];

  const measures = part.querySelectorAll('measure');
  measures.forEach((measure) => {
    const divEl = measure.querySelector('attributes > divisions');
    if (divEl) {
      const d = parseInt(divEl.textContent, 10);
      if (d > 0) divisions = d;
    }

    Array.from(measure.children).forEach((child) => {
      if (child.tagName === 'harmony') {
        const rootStep = child.querySelector('root > root-step')?.textContent?.trim();
        const rootAlter = parseInt(child.querySelector('root > root-alter')?.textContent || '0', 10);
        const kind = child.querySelector('kind')?.textContent?.trim() || '';
        if (rootStep) {
          const acc = rootAlter === 1 ? '#' : rootAlter === -1 ? 'b' : '';
          const suffix = kind.includes('minor') ? 'm' : kind.includes('dominant') ? '7' : '';
          chords.push({
            time: Number((0.5 + currentBeats * secPerBeat).toFixed(3)),
            name: `${rootStep}${acc}${suffix}`,
          });
        }
      } else if (child.tagName === 'backup') {
        const dur = parseInt(child.querySelector('duration')?.textContent || '0', 10);
        currentBeats = Math.max(0, currentBeats - dur / divisions);
      } else if (child.tagName === 'forward') {
        const dur = parseInt(child.querySelector('duration')?.textContent || '0', 10);
        currentBeats += dur / divisions;
      } else if (child.tagName === 'note') {
        const isChord = Boolean(child.querySelector('chord'));
        const isRest = Boolean(child.querySelector('rest'));
        const durVal = parseInt(child.querySelector('duration')?.textContent || String(divisions), 10);
        const beats = durVal / divisions;
        const startBeats = isChord ? lastNoteStartBeats : currentBeats;
        const time = 0.5 + startBeats * secPerBeat;
        const duration = Math.max(0.25, beats * secPerBeat);

        if (!isRest) {
          const strEl = child.querySelector('notations > technical > string');
          const fretEl = child.querySelector('notations > technical > fret');
          if (strEl && fretEl) {
            directTabNotes.push({
              time: Number(time.toFixed(3)),
              string: Math.min(6, Math.max(1, parseInt(strEl.textContent, 10))),
              fret: Math.min(19, Math.max(0, parseInt(fretEl.textContent, 10))),
              duration: Number(duration.toFixed(3)),
            });
          } else {
            const pitchEl = child.querySelector('pitch');
            if (pitchEl) {
              const step = pitchEl.querySelector('step')?.textContent?.trim().toUpperCase();
              const alter = parseInt(pitchEl.querySelector('alter')?.textContent || '0', 10);
              const octave = parseInt(pitchEl.querySelector('octave')?.textContent || '4', 10);
              if (step && PITCH_SEMITONE[step] !== undefined) {
                const midi = (octave + 1) * 12 + PITCH_SEMITONE[step] + alter;
                midiNotes.push({ time, midi, duration });
              }
            }
          }
        }

        if (!isChord) {
          lastNoteStartBeats = startBeats;
          currentBeats += beats;
        }
      }
    });
  });

  const mapped = directTabNotes.length > 0
    ? directTabNotes
    : mapMidiNotesToFretboard(midiNotes, { position });

  if (mapped.length === 0) {
    throw new Error('MusicXML 中未找到任何可演奏的音符');
  }

  mapped.sort((a, b) => a.time - b.time || a.string - b.string);
  const lastTime = mapped[mapped.length - 1].time;

  return {
    title: workTitle,
    section: 'Staff',
    watermark: workTitle,
    bpm,
    duration: Number((lastTime + 1.8).toFixed(2)),
    chords: chords.length > 0 ? chords : [{ time: 0, name: 'Am' }],
    notes: mapped,
  };
}

/**
 * 解析 ABC 記譜法（五線譜文字標準）
 */
function parseAbcNotation(text, { title: fallbackTitle = '五線譜 (ABC)', bpm: fallbackBpm = 96, position = 'auto' } = {}) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let title = fallbackTitle;
  let bpm = fallbackBpm;
  let unitBeats = 0.5; // 預設 L:1/8（八分音符 = 0.5 拍）
  let keySig = {};
  const bodyLines = [];

  for (const rawLine of lines) {
    const line = rawLine.replace(/%.*$/, '').trim();
    if (!line) continue;
    const headerMatch = line.match(/^([A-Za-z]):\s*(.*)$/);
    if (headerMatch) {
      const [, field, value] = headerMatch;
      if (field === 'T' && value) title = value;
      else if (field === 'Q') {
        const qMatch = value.match(/(\d+)\s*$/);
        if (qMatch) bpm = Math.max(40, Math.min(240, parseInt(qMatch[1], 10)));
      } else if (field === 'L') {
        const lMatch = value.match(/^(\d+)\/(\d+)$/);
        if (lMatch) {
          unitBeats = (parseInt(lMatch[1], 10) / parseInt(lMatch[2], 10)) * 4;
        }
      } else if (field === 'K') {
        const keyName = value.split(/\s+/)[0];
        keySig = KEY_ACCIDENTALS[keyName] || {};
      }
    } else {
      bodyLines.push(line);
    }
  }

  const body = bodyLines.join(' ');
  const secPerBeat = 60 / bpm;
  const midiNotes = [];
  const chords = [];
  let cursorTime = 0.5;
  let measureAccidentals = {};

  function parseDurationMultiplier(str, idx) {
    let i = idx;
    let numStr = '';
    while (i < str.length && str[i] >= '0' && str[i] <= '9') {
      numStr += str[i++];
    }
    let denStr = '';
    let hasSlash = false;
    while (i < str.length && str[i] === '/') {
      hasSlash = true;
      i++;
      let d = '';
      while (i < str.length && str[i] >= '0' && str[i] <= '9') {
        d += str[i++];
      }
      denStr = d || String((denStr ? parseInt(denStr, 10) : 1) * 2);
    }
    const num = numStr ? parseInt(numStr, 10) : 1;
    const den = hasSlash ? parseInt(denStr || '2', 10) : 1;
    return { mult: num / den, nextIdx: i };
  }

  function parseSingleAbcPitch(str, idx) {
    let i = idx;
    let explicitAcc = null;
    if (str[i] === '^') {
      explicitAcc = 1;
      i++;
      if (str[i] === '^') {
        explicitAcc = 2;
        i++;
      }
    } else if (str[i] === '_') {
      explicitAcc = -1;
      i++;
      if (str[i] === '_') {
        explicitAcc = -2;
        i++;
      }
    } else if (str[i] === '=') {
      explicitAcc = 0;
      i++;
    }

    const ch = str[i];
    if (!ch || !/[A-Ga-g]/.test(ch)) return null;
    i++;

    const isLower = ch >= 'a' && ch <= 'g';
    const letter = ch.toUpperCase();
    let octave = isLower ? 5 : 4;

    while (i < str.length && (str[i] === "'" || str[i] === ',')) {
      if (str[i] === "'") octave += 1;
      else octave -= 1;
      i++;
    }

    const pitchKey = `${letter}${octave}`;
    let acc;
    if (explicitAcc !== null) {
      acc = explicitAcc;
      measureAccidentals[pitchKey] = explicitAcc;
    } else if (measureAccidentals[pitchKey] !== undefined) {
      acc = measureAccidentals[pitchKey];
    } else {
      acc = keySig[letter] || 0;
    }

    const midi = (octave + 1) * 12 + PITCH_SEMITONE[letter] + acc;
    const dur = parseDurationMultiplier(str, i);
    return { midi, mult: dur.mult, nextIdx: dur.nextIdx };
  }

  let i = 0;
  while (i < body.length) {
    const ch = body[i];

    // 空白與裝飾符號
    if (/\s/.test(ch) || ch === '~' || ch === '-' || ch === '(' || ch === ')') {
      i++;
      continue;
    }

    // 小節線：重置小節內臨時記號
    if (ch === '|' || ch === ':') {
      measureAccidentals = {};
      i++;
      continue;
    }

    // 和弦標記 "Bm"
    if (ch === '"') {
      const end = body.indexOf('"', i + 1);
      if (end !== -1) {
        const chordName = body.slice(i + 1, end).trim();
        if (chordName) {
          chords.push({ time: Number(cursorTime.toFixed(3)), name: chordName });
        }
        i = end + 1;
        continue;
      }
      i++;
      continue;
    }

    // 休止符 z / x
    if (ch === 'z' || ch === 'x' || ch === 'Z') {
      const dur = parseDurationMultiplier(body, i + 1);
      cursorTime += unitBeats * dur.mult * secPerBeat;
      i = dur.nextIdx;
      continue;
    }

    // 同時發聲和弦 [CEG]
    if (ch === '[') {
      i++;
      const chordPitches = [];
      while (i < body.length && body[i] !== ']') {
        const parsed = parseSingleAbcPitch(body, i);
        if (parsed) {
          chordPitches.push(parsed);
          i = parsed.nextIdx;
        } else {
          i++;
        }
      }
      if (body[i] === ']') i++;
      const outerDur = parseDurationMultiplier(body, i);
      i = outerDur.nextIdx;

      if (chordPitches.length > 0) {
        const stepDur = unitBeats * (chordPitches[0].mult * outerDur.mult) * secPerBeat;
        chordPitches.forEach((p) => {
          midiNotes.push({
            time: cursorTime,
            midi: p.midi,
            duration: Math.max(0.35, stepDur),
          });
        });
        cursorTime += stepDur;
      }
      continue;
    }

    // 單音
    const parsed = parseSingleAbcPitch(body, i);
    if (parsed) {
      const stepDur = unitBeats * parsed.mult * secPerBeat;
      midiNotes.push({
        time: cursorTime,
        midi: parsed.midi,
        duration: Math.max(0.35, stepDur),
      });
      cursorTime += stepDur;
      i = parsed.nextIdx;
    } else {
      i++;
    }
  }

  if (midiNotes.length === 0) {
    throw new Error('ABC 五線譜中未解析到任何有效音符');
  }

  const notes = mapMidiNotesToFretboard(midiNotes, { position });
  const lastTime = notes[notes.length - 1].time;

  return {
    title,
    section: 'Staff',
    watermark: title,
    bpm,
    duration: Number((lastTime + 1.8).toFixed(2)),
    chords: chords.length > 0 ? chords : [{ time: 0, name: 'Am' }],
    notes,
  };
}

/**
 * 解析標準音名譜（例如：E4/8 G4/8 B4/4 | [Bm] D5/4 B4/4）
 */
function parseScientificPitchList(text, { title = '音名五線譜', bpm = 96, position = 'auto' } = {}) {
  const tokens = text
    .replace(/\|/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const secPerBeat = 60 / bpm;
  const midiNotes = [];
  const chords = [];
  let cursorTime = 0.5;

  for (const tok of tokens) {
    // 和弦標記 [Bm] 或 {Bm}
    const chordMatch = tok.match(/^[\[{]([A-G][#b]?[^\]}]*)[\]}]$/);
    if (chordMatch) {
      chords.push({ time: Number(cursorTime.toFixed(3)), name: chordMatch[1].trim() });
      continue;
    }

    // 休止符 R 或 R/8
    const restMatch = tok.match(/^[Rr0](?:\/(\d+)|:([\d.]+))?$/);
    if (restMatch) {
      const beats = restMatch[1]
        ? 4 / parseFloat(restMatch[1])
        : restMatch[2]
          ? parseFloat(restMatch[2])
          : 1;
      cursorTime += beats * secPerBeat;
      continue;
    }

    // 音名 + 時值（如 D5/8、F#4:0.5、B4）
    const noteMatch = tok.match(/^([A-Ga-g][#b]?-?\d)(?:\/(\d+)|:([\d.]+))?$/);
    if (noteMatch) {
      const midi = scientificNoteToMidi(noteMatch[1]);
      if (midi !== null) {
        const beats = noteMatch[2]
          ? 4 / parseFloat(noteMatch[2])
          : noteMatch[3]
            ? parseFloat(noteMatch[3])
            : 1;
        const dur = beats * secPerBeat;
        midiNotes.push({
          time: cursorTime,
          midi,
          duration: Math.max(0.35, dur),
        });
        cursorTime += dur;
      }
    }
  }

  if (midiNotes.length === 0) {
    throw new Error('找不到有效的音名（例如 C4 D4 E4/8 F#4/4）或 ABC 記譜內容');
  }

  const notes = mapMidiNotesToFretboard(midiNotes, { position });
  const lastTime = notes[notes.length - 1].time;

  return {
    title,
    section: 'Staff',
    watermark: title,
    bpm,
    duration: Number((lastTime + 1.8).toFixed(2)),
    chords: chords.length > 0 ? chords : [{ time: 0, name: 'Am' }],
    notes,
  };
}

/**
 * 統一五線譜解析入口：自動辨識 MusicXML、ABC 記譜法或標準音名譜
 */
export function parseStaffNotation(text, options = {}) {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('請輸入五線譜內容（支援 ABC 記譜法、標準音名或上傳 MusicXML）');
  }

  // 1. MusicXML
  if (trimmed.startsWith('<?xml') || trimmed.includes('<score-partwise') || trimmed.includes('<score-timewise')) {
    return parseMusicXml(trimmed, options);
  }

  // 2. 標準科學音名（例如大量出現 C4, F#4, D5/8）
  const scientificHits = trimmed.match(/\b[A-Ga-g][#b]?-?\d(?:\/\d+|:[\d.]+)?\b/g) || [];
  const hasAbcHeader = /^[A-Z]:/m.test(trimmed);
  if (!hasAbcHeader && scientificHits.length >= 2) {
    return parseScientificPitchList(trimmed, options);
  }

  // 3. ABC 記譜法
  return parseAbcNotation(trimmed, options);
}
