const CHORD_TOKEN_RE = /^[A-G][#b]?(?:m|maj|min|dim|aug|sus|add)?[0-9]*(?:\/[A-G][#b]?)?$/;

/**
 * 判斷一行是否為六線譜弦線
 */
function isTabStringLine(line) {
  const trimmed = line.trim();
  if (trimmed.length < 6) return false;
  // 必須包含多個連字號或直線
  const dashCount = (trimmed.match(/-/g) || []).length;
  if (dashCount < 3) return false;
  // 常見開頭：e|, B|, G|, D|, A|, E|, 1|..6|, 或直接 |--- / ---
  return /^(?:[eBGDAE1-6][#b]?\s*\|)?[\s0-9\-|hp/\\b~xXv^()]+$/.test(trimmed);
}

/**
 * 判斷一行是否可能是標註在六線譜上方的和弦行
 */
function isChordHeaderLine(line) {
  const tokens = line.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return false;
  return tokens.every((tok) => CHORD_TOKEN_RE.test(tok));
}

/**
 * 從一行弦線中去除開頭弦名（如 "e|"）並回傳 { prefixLen, body }
 */
function stripStringPrefix(line) {
  const match = line.match(/^(\s*(?:[eBGDAE1-6][#b]?)?\s*\|)(.*)$/);
  if (match) {
    return { prefixLen: match[1].length, body: match[2] };
  }
  return { prefixLen: 0, body: line };
}

/**
 * 解析 ASCII 六線譜文字為播放器 Song 物件
 * @param {string} text
 * @param {{ title?: string, bpm?: number, stepBeats?: number }} options
 */
export function parseAsciiTab(text, { title = '自訂六線譜', bpm = 96, stepBeats = 0.25 } = {}) {
  const rawLines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks = [];

  let i = 0;
  while (i < rawLines.length) {
    // 尋找連續 6 條有效弦線
    if (i + 5 < rawLines.length && rawLines.slice(i, i + 6).every(isTabStringLine)) {
      const chordLine = i > 0 && isChordHeaderLine(rawLines[i - 1]) ? rawLines[i - 1] : null;
      blocks.push({
        chordLine,
        lines: rawLines.slice(i, i + 6),
      });
      i += 6;
    } else {
      i += 1;
    }
  }

  if (blocks.length === 0) {
    throw new Error('找不到有效的 6 條連續六線譜（每組需包含 e/B/G/D/A/E 共 6 行與「-」格線）');
  }

  const secPerStep = (60 / bpm) * stepBeats;
  const notes = [];
  const chords = [];
  let cursorTime = 0.5;

  for (const block of blocks) {
    const stripped = block.lines.map(stripStringPrefix);
    const prefixLen = stripped[0].prefixLen;
    const bodies = stripped.map((s) => s.body);
    const maxLen = Math.max(...bodies.map((b) => b.length));

    // 預掃描每一欄是否為小節線（小節線不佔拍子）
    const colTimeMap = new Array(maxLen).fill(cursorTime);
    let colTime = cursorTime;
    for (let col = 0; col < maxLen; col++) {
      colTimeMap[col] = colTime;
      const isBarCol = bodies.every((b) => {
        const ch = b[col] || ' ';
        return ch === '|' || ch === ' ';
      });
      if (!isBarCol) {
        colTime += secPerStep;
      }
    }

    // 解析上方和弦行並對齊欄位時間
    if (block.chordLine) {
      const regex = /\S+/g;
      let m;
      while ((m = regex.exec(block.chordLine)) !== null) {
        const chordName = m[0];
        if (!CHORD_TOKEN_RE.test(chordName)) continue;
        const bodyCol = Math.max(0, Math.min(maxLen - 1, m.index - prefixLen));
        chords.push({
          time: Number(colTimeMap[bodyCol].toFixed(3)),
          name: chordName,
        });
      }
    }

    // 逐弦逐欄解析品格數字（支援 10~19 兩位數）
    for (let sIdx = 0; sIdx < 6; sIdx++) {
      const body = bodies[sIdx];
      let col = 0;
      while (col < body.length) {
        const ch = body[col];
        if (ch >= '0' && ch <= '9') {
          let numStr = ch;
          const startCol = col;
          if (col + 1 < body.length && body[col + 1] >= '0' && body[col + 1] <= '9') {
            const twoDigit = parseInt(ch + body[col + 1], 10);
            if (twoDigit <= 24) {
              numStr += body[col + 1];
              col += 1;
            }
          }
          const fret = Math.min(19, parseInt(numStr, 10));
          notes.push({
            time: Number(colTimeMap[startCol].toFixed(3)),
            string: sIdx + 1, // 1 = e, 6 = E
            fret,
            duration: Number(Math.max(0.45, secPerStep * 2.5).toFixed(3)),
          });
        }
        col += 1;
      }
    }

    cursorTime = colTime + secPerStep * 2;
  }

  if (notes.length === 0) {
    throw new Error('六線譜中未偵測到任何品格數字（0-19）');
  }

  notes.sort((a, b) => a.time - b.time || a.string - b.string);
  chords.sort((a, b) => a.time - b.time);

  const lastTime = notes[notes.length - 1].time;
  return {
    title,
    section: 'TAB',
    watermark: title,
    bpm,
    duration: Number((lastTime + 1.8).toFixed(2)),
    chords: chords.length > 0 ? chords : [{ time: 0, name: 'Am' }],
    notes,
  };
}
