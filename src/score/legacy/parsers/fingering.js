// 標準吉他 6 弦空弦 MIDI 音高（1=高音e4 → 6=低音E2）
export const STRING_OPEN_MIDI = {
  1: 64, // E4
  2: 59, // B3
  3: 55, // G3
  4: 50, // D3
  5: 45, // A2
  6: 40, // E2
};

const MIN_MIDI = 40; // E2
const MAX_MIDI = 83; // B5 (string 1 fret 19)
const MAX_FRET = 19;

/**
 * 將超出吉他音域的 MIDI 音高移調至可演奏範圍（E2 - B5）
 */
export function clampToGuitarRange(midi) {
  let m = midi;
  while (m < MIN_MIDI) m += 12;
  while (m > MAX_MIDI) m -= 12;
  return m;
}

/**
 * 列出單一 MIDI 音高在指板上所有合法的 (string, fret) 候選位置
 */
export function getCandidatesForMidi(midi) {
  const clamped = clampToGuitarRange(midi);
  const candidates = [];
  for (let s = 1; s <= 6; s++) {
    const fret = clamped - STRING_OPEN_MIDI[s];
    if (fret >= 0 && fret <= MAX_FRET) {
      candidates.push({ string: s, fret });
    }
  }
  return candidates;
}

/**
 * 根據偏好把位與前一個音符位置，為一連串 MIDI 音符自動分配最順手的 (string, fret)
 * @param {Array<{time: number, midi: number, duration: number}>} midiNotes
 * @param {{ position?: 'auto' | 'low' | 'mid' | 'high' }} options
 */
export function mapMidiNotesToFretboard(midiNotes, { position = 'auto' } = {}) {
  const targetFret =
    position === 'low' ? 2 : position === 'mid' ? 7 : position === 'high' ? 12 : 5;

  let prev = null;
  // 追蹤同時間點（和弦同時發聲）已佔用的琴弦，避免兩顆音擠在同一弦
  const usedStringsAtTime = new Map();

  return midiNotes.map((item) => {
    const timeKey = Math.round(item.time * 100);
    if (!usedStringsAtTime.has(timeKey)) {
      usedStringsAtTime.set(timeKey, new Set());
    }
    const usedStrings = usedStringsAtTime.get(timeKey);

    const candidates = getCandidatesForMidi(item.midi);
    let best = candidates[0] || { string: 1, fret: 0 };
    let bestScore = Infinity;

    for (const c of candidates) {
      let score = 0;

      // 同時間點若該弦已被佔用，大幅懲罰
      if (usedStrings.has(c.string)) {
        score += 100;
      }

      // 偏好把位距離
      if (position === 'low' && c.fret === 0) {
        score -= 1.5; // 低把位鼓勵使用空弦
      } else {
        score += Math.abs(c.fret - targetFret) * (position === 'auto' ? 0.55 : 1.35);
      }

      // 鄰近連貫性：距離上一個音符越近越順手
      if (prev) {
        const fretDist = c.fret === 0 ? 1.5 : Math.abs(c.fret - prev.fret);
        const stringDist = Math.abs(c.string - prev.string);
        score += fretDist * 1.15 + stringDist * 0.45;
      }

      // 稍微偏好高音弦讓 3D 指板視覺更清晰（僅做平手微調）
      score += c.string * 0.08;

      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }

    usedStrings.add(best.string);
    if (best.fret > 0) {
      prev = best;
    }

    return {
      time: Number(item.time.toFixed(3)),
      string: best.string,
      fret: best.fret,
      duration: Number((item.duration || 0.65).toFixed(3)),
    };
  });
}
