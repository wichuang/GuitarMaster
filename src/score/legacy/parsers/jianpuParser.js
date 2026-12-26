import { mapMidiNotesToFretboard } from './fingering.js';

// 各調號主音「1 (Do)」對應的基礎 MIDI 音高（第 4 八度，適合吉他中高把位旋律）
export const JIANPU_KEY_BASE_MIDI = {
  C: 60, // C4
  G: 55, // G3
  D: 62, // D4
  A: 57, // A3
  E: 64, // E4
  F: 65, // F4
  Bb: 58, // Bb3
  Eb: 63, // Eb4
};

// 大調音階 1~7 對應半音偏移
const DEGREE_SEMITONES = {
  1: 0,
  2: 2,
  3: 4,
  4: 5,
  5: 7,
  6: 9,
  7: 11,
};

/**
 * 解析簡譜文字為播放器 Song 物件
 * 語法支援：
 * - 1~7 音符、0 休止符
 * - # / b 升降記號（如 #4, b7）
 * - ' 高八度、, 低八度（可疊加如 1'' 或 5,,）
 * - - 延長一拍（如 5 - 為兩拍）
 * - . 附點（1.5 倍時值）
 * - /2 八分音符、/4 十六分音符
 * - [1 2] 括號內視為八分音符（每音 0.5 拍）、((1 2 3 4)) 為十六分音符（0.25 拍）
 * - {Bm} 和弦標記
 * - | 小節線
 */
export function parseJianpu(
  text,
  { title = '簡譜演奏', bpm = 96, key = 'C', position = 'auto' } = {}
) {
  let effectiveKey = key;
  let effectiveBpm = bpm;

  // 支援在譜面開頭寫 1=G 或 BPM=100
  const cleanedLines = [];
  for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//')) continue;

    const keyMatch = line.match(/^1\s*=\s*([A-G][#b]?)/i);
    if (keyMatch) {
      const k = keyMatch[1][0].toUpperCase() + (keyMatch[1][1] || '');
      if (JIANPU_KEY_BASE_MIDI[k] !== undefined) {
        effectiveKey = k;
      }
      const bpmInSameLine = line.match(/BPM\s*[:=]\s*(\d+)/i);
      if (bpmInSameLine) {
        effectiveBpm = Math.max(40, Math.min(240, parseInt(bpmInSameLine[1], 10)));
      }
      continue;
    }

    const bpmOnly = line.match(/^BPM\s*[:=]\s*(\d+)/i);
    if (bpmOnly) {
      effectiveBpm = Math.max(40, Math.min(240, parseInt(bpmOnly[1], 10)));
      continue;
    }

    cleanedLines.push(line);
  }

  const body = cleanedLines.join(' ');
  const baseMidi = JIANPU_KEY_BASE_MIDI[effectiveKey] ?? 60;
  const secPerBeat = 60 / effectiveBpm;

  const midiNotes = [];
  const chords = [];
  let cursorTime = 0.5;
  let bracketDepth = 0; // 每進入一層 [ 或 ( 拍子減半

  let i = 0;
  while (i < body.length) {
    const ch = body[i];

    // 空白與小節線
    if (/\s/.test(ch) || ch === '|') {
      i++;
      continue;
    }

    // 和弦標記 {Am}
    if (ch === '{') {
      const end = body.indexOf('}', i + 1);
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

    // 節奏分組括號 [1 2] 或 (1 2)
    if (ch === '[' || ch === '(') {
      bracketDepth += 1;
      i++;
      continue;
    }
    if (ch === ']' || ch === ')') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      i++;
      continue;
    }

    // 延長線 - ：延長上一個音符 1 拍（若無上一個音符則推進 1 拍）
    if (ch === '-') {
      const addDur = secPerBeat;
      if (midiNotes.length > 0) {
        midiNotes[midiNotes.length - 1].duration += addDur;
      }
      cursorTime += addDur;
      i++;
      continue;
    }

    // 音符或休止符：可帶前置 # / b
    let acc = 0;
    let scan = i;
    if (body[scan] === '#') {
      acc = 1;
      scan++;
    } else if (body[scan] === 'b') {
      acc = -1;
      scan++;
    }

    const digit = body[scan];
    if (digit >= '0' && digit <= '7') {
      scan++;
      let octaveShift = 0;
      while (scan < body.length && (body[scan] === "'" || body[scan] === ',')) {
        if (body[scan] === "'") octaveShift += 1;
        else octaveShift -= 1;
        scan++;
      }

      // 基礎拍數（受括號深度影響）
      let beats = Math.pow(0.5, bracketDepth);

      // 顯式時值修飾：/2, /4, *2
      if (body[scan] === '/') {
        scan++;
        let dStr = '';
        while (scan < body.length && body[scan] >= '0' && body[scan] <= '9') {
          dStr += body[scan++];
        }
        const denom = dStr ? parseInt(dStr, 10) : 2;
        if (denom > 0) beats /= denom;
      } else if (body[scan] === '*') {
        scan++;
        let mStr = '';
        while (scan < body.length && body[scan] >= '0' && body[scan] <= '9') {
          mStr += body[scan++];
        }
        const mult = mStr ? parseInt(mStr, 10) : 2;
        if (mult > 0) beats *= mult;
      }

      // 附點 .
      if (body[scan] === '.') {
        beats *= 1.5;
        scan++;
      }

      const dur = beats * secPerBeat;
      if (digit !== '0') {
        const midi = baseMidi + DEGREE_SEMITONES[digit] + acc + octaveShift * 12;
        midiNotes.push({
          time: cursorTime,
          midi,
          duration: Math.max(0.3, dur),
        });
      }
      cursorTime += dur;
      i = scan;
      continue;
    }

    // 無法辨識字元略過
    i++;
  }

  if (midiNotes.length === 0) {
    throw new Error('簡譜中未偵測到任何有效音符（1-7）');
  }

  const notes = mapMidiNotesToFretboard(midiNotes, { position });
  const lastTime = notes[notes.length - 1].time;

  return {
    title,
    section: `1=${effectiveKey}`,
    watermark: title,
    bpm: effectiveBpm,
    duration: Number((lastTime + 1.8).toFixed(2)),
    chords: chords.length > 0 ? chords : [{ time: 0, name: effectiveKey }],
    notes,
  };
}
