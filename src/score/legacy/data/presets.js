/**
 * 範例 1：Bm Outro 分解樂句
 */
function buildBmOutroPreset() {
  const bpm = 96;
  const step = 60 / bpm / 1.5; // 約 0.416s 一顆八分三連分解音感
  const notes = [];
  let t = 0.6;
  const push = (string, fret, duration = 0.65) => {
    notes.push({ time: Number(t.toFixed(3)), string, fret, duration });
    t += step;
  };

  // 前段 Bm：e10 → B12 → G11 × 3 次
  const chords = [{ time: 0, name: 'Bm' }];
  for (let i = 0; i < 3; i++) {
    push(1, 10);
    push(2, 12);
    push(3, 11);
  }

  // 中段 F#：e9 → B11 → G11 × 3 次
  chords.push({ time: Number(t.toFixed(3)), name: 'F#' });
  for (let i = 0; i < 3; i++) {
    push(1, 9);
    push(2, 11);
    push(3, 11);
  }

  // 變化句 F#：e9 → e14 → e9 → B11
  push(1, 9, 0.55);
  push(1, 14, 0.65);
  push(1, 9, 0.55);
  push(2, 11, 0.8);

  // G：e10 → B12 → G12 × 2
  chords.push({ time: Number(t.toFixed(3)), name: 'G' });
  for (let i = 0; i < 2; i++) {
    push(1, 10);
    push(2, 12);
    push(3, 12);
  }

  // D/F#：e10 → B10 → G11 × 2
  chords.push({ time: Number(t.toFixed(3)), name: 'D/F#' });
  for (let i = 0; i < 2; i++) {
    push(1, 10);
    push(2, 10);
    push(3, 11);
  }

  // Em：e12 → B12 → G12 × 2
  chords.push({ time: Number(t.toFixed(3)), name: 'Em' });
  for (let i = 0; i < 2; i++) {
    push(1, 12);
    push(2, 12);
    push(3, 12);
  }

  // F# 收束：e9 → B11 → G11
  chords.push({ time: Number(t.toFixed(3)), name: 'F#' });
  push(1, 9);
  push(2, 11);
  push(3, 11);
  push(1, 14, 0.7);
  push(2, 11, 0.7);

  // 回到 Bm 分解收尾
  chords.push({ time: Number(t.toFixed(3)), name: 'Bm' });
  push(1, 10, 0.65);
  push(2, 12, 0.65);
  push(3, 11, 0.65);
  push(1, 10, 1.8);

  return {
    title: 'Bm ThreeD',
    section: 'ThreeD',
    watermark: 'Guitar ThreeD',
    bpm,
    duration: Number((t + 1.8).toFixed(2)),
    chords,
    notes,
  };
}

/**
 * 範例 2：A 小調五聲 Solo
 */
function buildAmSoloPreset() {
  const bpm = 104;
  const s8 = 60 / bpm / 2;
  const notes = [];
  let t = 0.55;
  const add = (string, fret, beats = 1, duration = 0.6) => {
    notes.push({ time: Number(t.toFixed(3)), string, fret, duration });
    t += s8 * beats;
  };

  const chords = [{ time: 0, name: 'Am' }];
  add(3, 5);
  add(3, 7);
  add(2, 5);
  add(2, 8);
  add(1, 5, 2, 0.9);
  add(1, 8);
  add(1, 5);
  add(2, 8);
  add(2, 5);
  add(3, 7, 2, 0.9);

  chords.push({ time: Number(t.toFixed(3)), name: 'F' });
  add(3, 5);
  add(2, 6);
  add(1, 5);
  add(1, 8, 2, 0.9);
  add(1, 10);
  add(1, 8);
  add(2, 6);

  chords.push({ time: Number(t.toFixed(3)), name: 'C' });
  add(1, 12);
  add(1, 8);
  add(2, 8);
  add(2, 10);
  add(1, 8, 2, 0.95);

  chords.push({ time: Number(t.toFixed(3)), name: 'G' });
  add(1, 10);
  add(2, 8);
  add(3, 7);
  add(2, 8);
  add(1, 10, 2, 1.0);

  chords.push({ time: Number(t.toFixed(3)), name: 'Am' });
  add(1, 12);
  add(1, 10);
  add(2, 10);
  add(2, 8);
  add(1, 5, 3, 1.8);

  return {
    title: 'A 小調五聲 Solo',
    section: 'Solo',
    watermark: 'Am Pentatonic',
    bpm,
    duration: Number((t + 1.6).toFixed(2)),
    chords,
    notes,
  };
}

export const PRESETS = {
  bm_outro: buildBmOutroPreset(),
  am_solo: buildAmSoloPreset(),
};

export function clonePreset(key) {
  const preset = PRESETS[key];
  return preset ? structuredClone(preset) : null;
}
