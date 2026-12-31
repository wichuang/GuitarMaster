import type { AINoteSongV1, SongChord, SongEvent, SongMeasure } from "./legacy/lib/scoreBridge";

export interface PdfScoreOptions {
  /** 曲首風格標記（選填，未指定時依 tempo 自動推斷） */
  styleLabel?: string;
  /** 單行歌詞省頁數模式（只顯示 lyric，略過 lyric2） */
  singleLineLyrics?: boolean;
  /** 顯示貝斯根音線 (Bs: ...) */
  showBassCue?: boolean;
  /** 在簡譜與歌詞間加入「弦-品」吉他把位行 */
  showTabHint?: boolean;
  /** 把位提示來源：tab（開放把位）或 leadTab（獨奏把位） */
  tabHintSource?: "tab" | "leadTab";
  /** 附上譜尾演奏路線與開放把位和弦表（預設關閉以維持純淨新樂譜頁尾） */
  includeAppendix?: boolean;
  /** 每行最多小節數（預設 4，程式依小節欄位密度自動排 2~4 小節） */
  maxMeasuresPerRow?: 2 | 3 | 4;
  /** 和弦標示模式：both（級數＋字母）| degree（僅數字級數碼）| symbol（僅字母簡碼） */
  chordDisplayMode?: "both" | "degree" | "symbol";
  /** 色彩主題：light（白底黑字）| dark（黑底白字）| orange（橘色底譜面） */
  theme?: "light" | "dark" | "orange";
  /** 是否在頁面底部加入「自動捲動＋速度拉 Bar」控制列（列印時自動隱藏） */
  enableAutoScroll?: boolean;
  /** 樂譜內文字體縮放比例（0.75 ~ 1.60，預設 1.0；變更時自動重排每行小節數） */
  fontScale?: number;
  /** 樂譜字型風格：classic（經典明體）| sans（現代黑體）| kaiti（手寫楷體）| round（圓體風格）| mono（等寬對齊） */
  fontFamily?: "classic" | "sans" | "kaiti" | "round" | "mono";
}

export interface AlignedColumn {
  beat: number;
  chord?: string;
  degree?: string;
  bassDegree?: string;
  isRest: boolean;
  isDash: boolean;
  jianpu: number;
  octave: number;
  accidental: "" | "#" | "b";
  underlineCount: 0 | 1 | 2;
  hasDot: boolean;
  tieFromPrev: boolean;
  fermata: boolean;
  tabLabel: string;
  lyric1: string;
  lyric2: string;
}

const EPS = 1e-4;

const NOTE_TO_PC: Record<string, number> = {
  C: 0, "B#": 0,
  "C#": 1, Db: 1, DB: 1,
  D: 2,
  "D#": 3, Eb: 3, EB: 3,
  E: 4, Fb: 4, FB: 4,
  F: 5, "E#": 5,
  "F#": 6, Gb: 6, GB: 6,
  G: 7,
  "G#": 8, Ab: 8, AB: 8,
  A: 9,
  "A#": 10, Bb: 10, BB: 10,
  B: 11, Cb: 11, CB: 11,
};

const SEMI_TO_DEGREE = [
  "1", "#1", "2", "b3", "3", "4", "#4", "5", "#5", "6", "b7", "7",
];

function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function parseKeyDoPc(keyStr?: string): number {
  if (!keyStr) return 0;
  const cleaned = keyStr.trim().replace("♯", "#").replace("♭", "b");
  const m = cleaned.match(/^([A-G][#b]?)/i);
  if (!m) return 0;
  const norm = m[1][0].toUpperCase() + (m[1][1] || "");
  return NOTE_TO_PC[norm] ?? 0;
}

function noteNameToDegree(noteToken: string, doPc: number): string {
  const cleaned = noteToken.trim().replace("♯", "#").replace("♭", "b");
  const m = cleaned.match(/^([A-G][#b]?)/i);
  if (!m) return "";
  const norm = m[1][0].toUpperCase() + (m[1][1] || "");
  const pc = NOTE_TO_PC[norm];
  if (pc === undefined) return "";
  return SEMI_TO_DEGREE[((pc - doPc) % 12 + 12) % 12];
}

/**
 * 將字母和弦（如 Am(add9)、Cmaj7/G、Fmaj7、Bm7-5、Eaug、Bb）轉換為經典樂隊級數記號（如 6m(add9)、1M7/5、4M7、7m7-5、3aug、b7）。
 */
export function chordToScaleDegree(symbol: string, keyStr?: string): {
  degree: string;
  bassDegree: string;
} {
  const doPc = parseKeyDoPc(keyStr);
  const cleaned = symbol.trim().replace("♯", "#").replace("♭", "b");
  const [mainPart, bassPart] = cleaned.split("/");
  const m = mainPart.match(/^([A-G][#b]?)(.*)$/);
  if (!m) return { degree: symbol, bassDegree: "" };

  const rootDeg = noteNameToDegree(m[1], doPc);
  let quality = (m[2] || "").trim();
  // 新樂譜習慣將 maj7 簡寫為 M7
  quality = quality.replace(/maj7/gi, "M7").replace(/maj9/gi, "M9");

  let bassDeg = "";
  let degree = `${rootDeg}${quality}`;
  if (bassPart) {
    bassDeg = noteNameToDegree(bassPart, doPc);
    if (bassDeg) {
      degree = `${degree}/${bassDeg}`;
    }
  }
  return { degree, bassDegree: bassDeg || rootDeg };
}

function inferStyleAndBeat(song: AINoteSongV1, customStyle?: string): {
  style: string;
  beatFeel: string;
} {
  const tempo = Number(song.meta.tempo) || 120;
  const allEvents = song.sections.flatMap((s) =>
    (s.measures || []).flatMap((m) => m.events || [])
  );
  const has16th = allEvents.some((e) => e.type === "note" && e.durationBeats <= 0.26);
  const beatFeel = has16th ? "16 Beat" : "8 Beat";

  if (customStyle) return { style: customStyle, beatFeel };
  if (tempo <= 74) return { style: "SLOW BALLAD", beatFeel };
  if (tempo <= 100) return { style: "SLOW ROCK / BALLAD", beatFeel };
  if (tempo <= 122) return { style: "MODERATO", beatFeel };
  return { style: "ENKA / POP BALLAD", beatFeel };
}

function formatRangeMotif(song: AINoteSongV1): string {
  const notes = song.sections.flatMap((s) =>
    (s.measures || []).flatMap((m) =>
      (m.events || []).filter((e) => e.type === "note" && typeof e.midiNote === "number")
    )
  );
  if (notes.length === 0) return "";
  let low = notes[0];
  let high = notes[0];
  for (const n of notes) {
    if ((n.midiNote ?? 60) < (low.midiNote ?? 60)) low = n;
    if ((n.midiNote ?? 60) > (high.midiNote ?? 60)) high = n;
  }
  const fmt = (ev: SongEvent) => {
    const acc = ev.accidental === "#" ? "♯" : ev.accidental === "b" ? "♭" : "";
    const oct = Number(ev.octave ?? 0);
    const num = String(ev.jianpu ?? 1);
    if (oct > 0) return `${acc}${num}${"\u0307".repeat(Math.min(2, oct))}`;
    if (oct < 0) return `${acc}${num}${"\u0323".repeat(Math.min(2, Math.abs(oct)))}`;
    return `${acc}${num}`;
  };
  return `${fmt(low)} ~ ${fmt(high)}`;
}

function getUnderlineAndDot(dur: number): { underlineCount: 0 | 1 | 2; hasDot: boolean } {
  if (Math.abs(dur - 0.25) < 0.03) return { underlineCount: 2, hasDot: false };
  if (Math.abs(dur - 0.375) < 0.03) return { underlineCount: 2, hasDot: true };
  if (Math.abs(dur - 0.5) < 0.03) return { underlineCount: 1, hasDot: false };
  if (Math.abs(dur - 0.75) < 0.03) return { underlineCount: 1, hasDot: true };
  if (Math.abs(dur - 1.5) < 0.03) return { underlineCount: 0, hasDot: true };
  if (Math.abs(dur - 3.0) < 0.03) return { underlineCount: 0, hasDot: false };
  if (dur < 0.35) return { underlineCount: 2, hasDot: false };
  if (dur < 0.7) return { underlineCount: 1, hasDot: false };
  return { underlineCount: 0, hasDot: false };
}

/**
 * 將單一小節的 events 與 chords 對齊展開為垂直欄位：
 * - 雙層方框和弦（上層級數、下層字母和弦）精準對齊實際換和弦的拍點
 * - 若和弦落在長音／長休止中間拍點，自動切出對應延音或休止欄位放上和弦框
 */
export function buildAlignedMeasureColumns(
  measure: SongMeasure,
  options: PdfScoreOptions = {},
  keyStr = "C"
): AlignedColumn[] {
  const events: SongEvent[] = measure.events || [];
  const chords: SongChord[] = [...(measure.chords || [])].sort((a, b) => a.atBeat - b.atBeat);
  const tabSource = options.tabHintSource || "tab";

  const chordEntries = chords.map((c) => {
    const { degree, bassDegree } = chordToScaleDegree(c.symbol, keyStr);
    return {
      beat: Number(c.atBeat),
      symbol: c.symbol,
      degree,
      bassDegree,
      used: false,
    };
  });

  const takeChordAt = (beat: number, tol = 0.06) => {
    const hits = chordEntries.filter((c) => !c.used && Math.abs(c.beat - beat) <= tol);
    if (hits.length === 0) return null;
    hits.forEach((h) => {
      h.used = true;
    });
    return {
      symbol: hits.map((h) => h.symbol).join(" / "),
      degree: hits.map((h) => h.degree).join(" / "),
      bassDegree: hits[0].bassDegree,
    };
  };

  const columns: AlignedColumn[] = [];
  let cursorBeat = 0;

  events.forEach((ev, evIdx) => {
    const startBeat = typeof ev.startBeat === "number" ? ev.startBeat : cursorBeat;
    const dur = Number(ev.durationBeats) || 1;
    const endBeat = startBeat + dur;
    cursorBeat = endBeat;

    const midChordBeats = Array.from(
      new Set(
        chordEntries
          .filter((c) => !c.used && c.beat > startBeat + 0.05 && c.beat < endBeat - 0.05)
          .map((c) => c.beat)
      )
    ).sort((a, b) => a - b);

    const splitPoints: number[] = [startBeat, ...midChordBeats];
    if (ev.type === "note" && dur >= 2.0 - EPS) {
      const wholeSpans = Math.floor(dur + EPS);
      for (let k = 1; k < wholeSpans; k++) {
        const b = startBeat + k;
        if (b < endBeat - 0.05 && !splitPoints.some((p) => Math.abs(p - b) < 0.06)) {
          splitPoints.push(b);
        }
      }
      splitPoints.sort((a, b) => a - b);
    }

    const tabObj = tabSource === "leadTab" ? (ev.leadTab || ev.tab) : (ev.tab || ev.leadTab);
    const tabLabel = tabObj ? `${tabObj.string}-${tabObj.fret}` : "";
    const isLastEvent = evIdx === events.length - 1;

    splitPoints.forEach((pt, pIdx) => {
      const nextPt = pIdx + 1 < splitPoints.length ? splitPoints[pIdx + 1] : endBeat;
      const segDur = nextPt - pt;
      const chordHit = takeChordAt(pt);

      if (pIdx === 0) {
        const { underlineCount, hasDot } = getUnderlineAndDot(
          splitPoints.length === 1 ? dur : segDur
        );
        columns.push({
          beat: pt,
          chord: chordHit?.symbol,
          degree: chordHit?.degree,
          bassDegree: chordHit?.bassDegree,
          isRest: ev.type === "rest",
          isDash: false,
          jianpu: ev.type === "rest" ? 0 : Number(ev.jianpu ?? 1),
          octave: ev.type === "rest" ? 0 : Number(ev.octave ?? 0),
          accidental: ev.type === "rest" ? "" : ((ev.accidental || "") as "" | "#" | "b"),
          underlineCount,
          hasDot: ev.type === "note" && hasDot,
          tieFromPrev: Boolean(ev.tieFromPrev),
          fermata: Boolean(measure.fermata && isLastEvent && splitPoints.length === 1),
          tabLabel: ev.type === "note" ? tabLabel : "",
          lyric1: ev.type === "note" ? (ev.lyric || "") : "",
          lyric2: ev.type === "note" && !options.singleLineLyrics ? (ev.lyric2 || "") : "",
        });
      } else {
        columns.push({
          beat: pt,
          chord: chordHit?.symbol,
          degree: chordHit?.degree,
          bassDegree: chordHit?.bassDegree,
          isRest: ev.type === "rest",
          isDash: ev.type === "note",
          jianpu: 0,
          octave: 0,
          accidental: "",
          underlineCount: 0,
          hasDot: false,
          tieFromPrev: false,
          fermata: Boolean(measure.fermata && isLastEvent && pIdx === splitPoints.length - 1),
          tabLabel: "",
          lyric1: "",
          lyric2: "",
        });
      }
    });
  });

  for (const leftover of chordEntries.filter((c) => !c.used)) {
    if (columns.length === 0) break;
    let nearest = columns[0];
    let bestDist = Math.abs(columns[0].beat - leftover.beat);
    for (const col of columns) {
      const d = Math.abs(col.beat - leftover.beat);
      if (d < bestDist) {
        bestDist = d;
        nearest = col;
      }
    }
    nearest.chord = nearest.chord ? `${nearest.chord} / ${leftover.symbol}` : leftover.symbol;
    nearest.degree = nearest.degree ? `${nearest.degree} / ${leftover.degree}` : leftover.degree;
    nearest.bassDegree = nearest.bassDegree || leftover.bassDegree;
    leftover.used = true;
  }

  return columns;
}

function renderMelodyGlyph(
  col: AlignedColumn,
  beamInfo: { u1Left: boolean; u1Right: boolean; u2Left: boolean; u2Right: boolean }
): string {
  const beamClasses: string[] = [];
  if (col.underlineCount >= 1) {
    beamClasses.push("has-u1");
    if (beamInfo.u1Left) beamClasses.push("u1-left");
    if (beamInfo.u1Right) beamClasses.push("u1-right");
  }
  if (col.underlineCount >= 2) {
    beamClasses.push("has-u2");
    if (beamInfo.u2Left) beamClasses.push("u2-left");
    if (beamInfo.u2Right) beamClasses.push("u2-right");
  }
  const beamClassStr = beamClasses.length ? ` ${beamClasses.join(" ")}` : "";

  if (col.isDash) {
    return `<span class="jp-cell${beamClassStr}"><span class="jp-core"><span class="jp-dash">-</span>${col.fermata ? '<span class="jp-fermata">𝄐</span>' : ""}</span></span>`;
  }

  const accHtml =
    col.accidental === "#"
      ? '<span class="jp-acc">♯</span>'
      : col.accidental === "b"
        ? '<span class="jp-acc">♭</span>'
        : "";

  const highDots =
    col.octave > 0
      ? `<span class="jp-dots-top">${"•".repeat(Math.min(2, col.octave))}</span>`
      : "";
  const lowDots =
    col.octave < 0
      ? `<span class="jp-dots-bot">${"•".repeat(Math.min(2, Math.abs(col.octave)))}</span>`
      : "";

  const tieHtml = col.tieFromPrev ? '<span class="jp-tie" title="連結線">⌒</span>' : "";
  const dotHtml = col.hasDot ? '<span class="jp-dot">·</span>' : "";
  const fermataHtml = col.fermata ? '<span class="jp-fermata">𝄐</span>' : "";
  const digit = col.isRest ? "0" : String(col.jianpu);

  return `
    <span class="jp-cell${beamClassStr}">
      <span class="jp-core">
        ${fermataHtml}
        ${tieHtml}
        ${accHtml}
        <span class="jp-num-wrap">
          ${highDots}
          <span class="jp-num">${digit}</span>
          ${lowDots}
        </span>
        ${dotHtml}
      </span>
    </span>
  `;
}

/**
 * 清理段落名稱：去除括號內補充說明與 | 後的時間戳，只留乾淨段落名（如 Intro、Verse 1、Chorus）。
 */
export function formatCleanSectionName(label?: string): string {
  if (!label) return "";
  const cleaned = label.split(/[（(|｜]/)[0].trim();
  return cleaned || label.trim();
}

function estimateChordWidthPx(
  col: AlignedColumn,
  chordMode: "both" | "degree" | "symbol"
): number {
  if (!col.chord) return 0;
  const degLen = chordMode !== "symbol" ? (col.degree || "").length : 0;
  const symLen = chordMode !== "degree" ? col.chord.length : 0;
  const maxLen = Math.max(degLen, symLen);
  if (maxLen === 0) return 0;
  // 每個半形字約 6.5px，加上左右安全留白 8px
  return Math.ceil(maxLen * 6.5 + 8);
}

/**
 * 計算單一小節內每個欄位的寬度（預設緊湊 21px；若相鄰和弦或小節首尾和弦會重疊，自動加寬對應欄位）。
 */
export function computeColumnWidthsPx(
  cols: AlignedColumn[],
  chordMode: "both" | "degree" | "symbol",
  baseColWidth = 19,
  fontScale = 1.0
): number[] {
  const scaledBase = Math.round(baseColWidth * fontScale);
  const widths = cols.map(() => scaledBase);
  const chordWidths = cols.map((c) => Math.ceil(estimateChordWidthPx(c, chordMode) * fontScale));

  // 1. 確保每個含和弦的欄位在左右跨小節邊界時不會撞到鄰近小節的和弦
  for (let i = 0; i < cols.length; i++) {
    const cw = chordWidths[i];
    if (cw <= 0) continue;
    if (i === 0 || i === cols.length - 1) {
      const needed = Math.ceil(cw * 0.72);
      if (needed > widths[i]) widths[i] = needed;
    }
  }

  // 2. 確保同小節內任意相鄰的兩個和弦不會重疊
  const chordIndices = cols
    .map((c, idx) => (c.chord ? idx : -1))
    .filter((idx) => idx >= 0);

  const chordGap = Math.round(6 * fontScale);
  for (let k = 0; k + 1 < chordIndices.length; k++) {
    const i = chordIndices[k];
    const j = chordIndices[k + 1];
    const requiredCenterDist = (chordWidths[i] + chordWidths[j]) / 2 + chordGap;
    let currentCenterDist = widths[i] / 2 + widths[j] / 2;
    for (let m = i + 1; m < j; m++) {
      currentCenterDist += widths[m];
    }
    if (currentCenterDist < requiredCenterDist) {
      const deficit = Math.ceil(requiredCenterDist - currentCenterDist);
      const leftAdd = Math.ceil(deficit);
      widths[i] += Math.ceil(leftAdd / 2);
      widths[j] += Math.floor(leftAdd / 2);
    }
  }

  return widths;
}

/**
 * 依段落內小節的實際估算寬度自動分行（每行 2~4 小節，同時避免超出版面寬度）。
 */
function packMeasuresIntoRows<T extends { cols: AlignedColumn[]; barWidthPx: number }>(
  items: T[],
  maxPerRow: number,
  maxRowWidthPx = 740
): T[][] {
  const rows: T[][] = [];
  let current: T[] = [];
  let currentWidth = 0;

  for (const item of items) {
    const w = item.barWidthPx + 14; // 含小節線與內距
    const wouldOverflow =
      current.length > 0 &&
      (current.length >= maxPerRow || currentWidth + w > maxRowWidthPx);

    if (wouldOverflow) {
      rows.push(current);
      current = [item];
      currentWidth = w;
    } else {
      current.push(item);
      currentWidth += w;
    }
  }
  if (current.length > 0) {
    rows.push(current);
  }
  return rows;
}

/**
 * 將標準 AINoteSongV1 轉換為「新樂譜 / 滾石唱片出版風格」A4 直向黑白簡譜印刷 HTML。
 */
export function buildPrintableScoreHtml(
  song: AINoteSongV1,
  options: PdfScoreOptions = {}
): string {
  const meta = song.meta;
  const tempo = Number(meta.tempo) || 120;
  const defaultTs = meta.defaultTimeSignature || "4/4";
  const keyStr = meta.key || "C";
  const { style, beatFeel } = inferStyleAndBeat(song, options.styleLabel);
  const rangeMotif = formatRangeMotif(song);
  const showBassCue = options.showBassCue !== false;
  const maxPerRow = options.maxMeasuresPerRow || 4;
  const chordMode = options.chordDisplayMode || "both";
  const themeMode = options.theme ?? "light";
  const isDarkTheme = themeMode === "dark";
  const isOrangeTheme = themeMode === "orange";
  const enableAutoScroll = options.enableAutoScroll ?? false;
  const fontScale = Math.max(0.75, Math.min(1.6, Number(options.fontScale) || 1.0));
  const fontKey = options.fontFamily || "classic";
  const FONT_PRESETS: Record<string, { body: string; num: string; title: string }> = {
    classic: {
      body: '"Songti TC", "Noto Serif TC", "PMingLiU", "PingFang TC", serif',
      num: '"SF Mono", "Menlo", "Helvetica Neue", monospace',
      title: '"Songti TC", "Noto Serif TC", "STSong", serif',
    },
    sans: {
      body: '"PingFang TC", "Noto Sans TC", "Microsoft JhengHei", -apple-system, sans-serif',
      num: '"PingFang TC", "Helvetica Neue", "Noto Sans TC", sans-serif',
      title: '"PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif',
    },
    kaiti: {
      body: '"Kaiti TC", "BiauKai", "STKaiti", "DFKai-SB", serif',
      num: '"Kaiti TC", "BiauKai", "Georgia", serif',
      title: '"Kaiti TC", "BiauKai", "STKaiti", serif',
    },
    round: {
      body: '"Hiragino Maru Gothic ProN", "Yuanti TC", "PingFang TC", "Noto Sans TC", sans-serif',
      num: '"Hiragino Maru Gothic ProN", "Yuanti TC", "Helvetica Neue", sans-serif',
      title: '"Hiragino Maru Gothic ProN", "Yuanti TC", "PingFang TC", sans-serif',
    },
    mono: {
      body: '"SF Mono", "Menlo", "Consolas", "PingFang TC", monospace',
      num: '"SF Mono", "Menlo", "Consolas", monospace',
      title: '"SF Mono", "Menlo", "PingFang TC", monospace',
    },
  };
  const chosenFont = FONT_PRESETS[fontKey] || FONT_PRESETS.classic;
  const maxRowWidthPx = 740;

  const allMeasures = song.sections.flatMap((s) => s.measures || []);
  const hasAnyLyric2 =
    !options.singleLineLyrics &&
    allMeasures.some((m) =>
      (m.events || []).some((e) => Boolean(e.lyric2 && e.lyric2.trim()))
    );

  const sectionLabelMap = new Map<string, string>();
  for (const sec of song.sections) {
    sectionLabelMap.set(sec.id, sec.label || sec.id);
  }

  let prevTs = defaultTs;
  const sectionsHtml = song.sections
    .map((sec, secIdx) => {
      const measures = sec.measures || [];
      const prepared = measures.map((m) => {
        const ts = m.timeSignature || defaultTs;
        const tsChanged = ts !== prevTs;
        prevTs = ts;
        const cols = buildAlignedMeasureColumns(m, options, keyStr);
        const colWidths = computeColumnWidthsPx(cols, chordMode, 19, fontScale);
        const barWidthPx = colWidths.reduce((a, b) => a + b, 0);
        return {
          measure: m,
          ts,
          tsChanged,
          cols,
          colWidths,
          barWidthPx,
        };
      });

      const rows = packMeasuresIntoRows(prepared, maxPerRow, maxRowWidthPx);
      const isLastSection = secIdx === song.sections.length - 1;

      const rowsHtml = rows
        .map((row, rowIdx) => {
          const isLastRowOfSec = rowIdx === rows.length - 1;
          const totalWeight = row.reduce((sum, item) => sum + Math.max(2, item.cols.length), 0);

          const cellsHtml = row
            .map((item, cellIdx) => {
              const { measure: m, ts, tsChanged, cols, colWidths } = item;
              const isFirstInRow = cellIdx === 0;
              const isLastInRow = cellIdx === row.length - 1;
              const isFinalBar = isLastSection && isLastRowOfSec && isLastInRow;

              const weight = Math.max(2, cols.length);
              const flexBasis = ((weight / totalWeight) * 100).toFixed(2);

              // 左側小節線符號：反覆起點 ||:、變拍雙線 || 2/4、或一般單線 |
              let leftBar = "|";
              if (m.repeatStart) leftBar = "||:";
              else if (tsChanged) leftBar = `|| <span class="inline-meter">${escapeHtml(ts)}</span>`;
              else if (isFirstInRow && rowIdx === 0 && secIdx === 0) leftBar = "||";

              // 右側結尾小節線
              let rightBar = "";
              if (isLastInRow) {
                if (m.repeatEnd) rightBar = ":||";
                else if (isFinalBar) rightBar = "||";
                else rightBar = "|";
              }

              // 第 1 層：小節上只保留簡短演奏表情記號（如 *、rit.），絕不塞入長篇校對備註撐寬小節
              const cueParts: string[] = [];
              if (m.dalSegnoMark) cueParts.push("*");
              if (m.expression) cueParts.push(m.expression);
              const cueText = cueParts.join(" ");

              const colCount = Math.max(1, cols.length);
              const colsHtml = cols
                .map((col, colIdx) => {
                  const prevCol = colIdx > 0 ? cols[colIdx - 1] : null;
                  const nextCol = colIdx + 1 < cols.length ? cols[colIdx + 1] : null;
                  const sameBeatPrev =
                    Boolean(prevCol) &&
                    Math.floor(prevCol!.beat + EPS) === Math.floor(col.beat + EPS);
                  const sameBeatNext =
                    Boolean(nextCol) &&
                    Math.floor(nextCol!.beat + EPS) === Math.floor(col.beat + EPS);
                  const beamInfo = {
                    u1Left: sameBeatPrev && (prevCol?.underlineCount ?? 0) >= 1,
                    u1Right: sameBeatNext && (nextCol?.underlineCount ?? 0) >= 1,
                    u2Left: sameBeatPrev && (prevCol?.underlineCount ?? 0) >= 2,
                    u2Right: sameBeatNext && (nextCol?.underlineCount ?? 0) >= 2,
                  };

                  let chordInner = "";
                  if (col.chord) {
                    const degHtml =
                      chordMode !== "symbol"
                        ? `<span class="chord-deg${chordMode === "degree" ? " chord-single" : ""}">${escapeHtml(col.degree || "")}</span>`
                        : "";
                    const symHtml =
                      chordMode !== "degree"
                        ? `<span class="chord-sym${chordMode === "symbol" ? " chord-single" : ""}">${escapeHtml(col.chord)}</span>`
                        : "";
                    chordInner = `<div class="chord-frame">${degHtml}${symHtml}</div>`;
                  }

                  const tabRow = options.showTabHint
                    ? `<div class="col-tab">${escapeHtml(col.tabLabel)}</div>`
                    : "";
                  const lyric2Row = hasAnyLyric2
                    ? `<div class="col-lyric col-lyric-2">${escapeHtml(col.lyric2)}</div>`
                    : "";
                  const bassRow = showBassCue
                    ? `<div class="col-bass">${col.bassDegree ? escapeHtml(col.bassDegree) : ""}</div>`
                    : "";

                  const colW = colWidths[colIdx] ?? 19;
                  return `
                    <div class="beat-col" style="width:${colW}px;min-width:${colW}px;">
                      <div class="col-chord">${chordInner}</div>
                      <div class="col-melody">${renderMelodyGlyph(col, beamInfo)}</div>
                      ${tabRow}
                      <div class="col-lyric">${escapeHtml(col.lyric1)}</div>
                      ${lyric2Row}
                      ${bassRow}
                    </div>
                  `;
                })
                .join("");

              return `
                <div class="bar-unit" style="flex: 1 1 ${flexBasis}%;">
                  <div class="bar-line bar-line-left">${leftBar}</div>
                  <div class="bar-content">
                    <div class="bar-cue-row">
                      <span class="bar-num">${m.measure}</span>
                      ${cueText ? `<span class="bar-cue-text">${escapeHtml(cueText)}</span>` : ""}
                    </div>
                    <div class="bar-grid" style="grid-template-columns: repeat(${colCount}, minmax(0, 1fr));">
                      ${colsHtml}
                    </div>
                  </div>
                  ${rightBar ? `<div class="bar-line bar-line-right">${rightBar}</div>` : ""}
                </div>
              `;
            })
            .join("");

          return `
            <div class="score-line">
              ${showBassCue ? '<div class="line-bass-prefix">Bs:</div>' : ""}
              <div class="line-bars">${cellsHtml}</div>
            </div>
          `;
        })
        .join("");

      const cleanHeading = formatCleanSectionName(sec.label);
      const sectionTitleHtml = cleanHeading
        ? `<div class="section-heading">${escapeHtml(cleanHeading)}</div>`
        : "";
      return `<section class="score-section">${sectionTitleHtml}${rowsHtml}</section>`;
    })
    .join("");

  // 曲首資訊區（新樂譜 / 滾石出版風格）
  const keyBadge = meta.relativeMinor
    ? `( ${meta.relativeMinor} ) 1=${keyStr}`
    : `( ${keyStr} )`;
  const origHint = meta.originalKey
    ? `原調(${meta.originalMinor || meta.originalKey})${typeof meta.capoForOriginal === "number" ? ` Capo ${meta.capoForOriginal}` : ""}`
    : "";

  const artistLines = (meta.artist || "")
    .split(/[；;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

  // 可選譜尾附錄（預設關閉，維持純淨新樂譜出版風格）
  let appendixHtml = "";
  if (options.includeAppendix) {
    const roadmapHtml =
      song.roadmap && song.roadmap.length > 0
        ? `<div class="appendix-block"><div class="appendix-title">演奏路線（Roadmap）</div><div class="appendix-text">${song.roadmap
            .map((r, idx) => `${idx + 1}. ${escapeHtml(sectionLabelMap.get(r.sectionId) || r.sectionId)}${r.lyricVariant && r.lyricVariant > 1 ? `(詞${r.lyricVariant})` : ""}`)
            .join(" → ")}</div></div>`
        : "";
    const chordEntries = Object.entries(song.chordLibrary || {});
    const chordLibHtml =
      chordEntries.length > 0
        ? `<div class="appendix-block"><div class="appendix-title">和弦指法對照（6→1弦）</div><div class="chord-lib-grid">${chordEntries
            .map(
              ([sym, def]) =>
                `<div class="chord-lib-item"><strong>${escapeHtml(sym)}</strong><span>${escapeHtml((def.frets || []).join("-"))}</span></div>`
            )
            .join("")}</div></div>`
        : "";
    if (roadmapHtml || chordLibHtml) {
      appendixHtml = `<section class="appendix-section">${roadmapHtml}${chordLibHtml}</section>`;
    }
  }

  return `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(meta.title)} - GuitarMaster 樂譜</title>
  <style>
    :root {
      --s: ${fontScale};
      --gm-font-body: ${chosenFont.body};
      --gm-font-num: ${chosenFont.num};
      --gm-font-title: ${chosenFont.title};
    }
    @page {
      size: A4 portrait;
      margin: 10mm 7mm 13mm 7mm;
      @bottom-center {
        content: "(" counter(page) ")";
        font-family: "Songti TC", "Noto Serif TC", serif;
        font-size: 9pt;
        color: #000;
      }
      @bottom-right {
        content: "● GuitarMaster  " counter(page) "/" counter(pages);
        font-family: "Songti TC", "Noto Serif TC", serif;
        font-size: 8.5pt;
        font-weight: 700;
        color: #000;
      }
    }
    * {
      box-sizing: border-box;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #000000;
      font-family: var(--gm-font-body);
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet-page {
      width: 100%;
      max-width: 196mm;
      margin: 0 auto;
      padding: 2mm 0 10mm;
    }

    /* 曲首資訊區（新樂譜 / 滾石出版風格） */
    .sheet-header {
      display: grid;
      grid-template-columns: 1.25fr 1.5fr 1.25fr;
      align-items: end;
      gap: 6px;
      padding-bottom: 6px;
      margin-bottom: 8px;
      border-bottom: 1.4px solid #000;
    }
    .header-left {
      font-size: 8.8pt;
      line-height: 1.45;
      color: #000;
    }
    .header-style-line {
      font-weight: 700;
      letter-spacing: 0.3px;
    }
    .header-motif {
      font-family: "Helvetica Neue", Arial, sans-serif;
      font-weight: 700;
      font-size: 9.5pt;
    }
    .header-center {
      text-align: center;
    }
    .header-title {
      margin: 0;
      font-size: 22pt;
      font-weight: 900;
      letter-spacing: 2px;
      line-height: 1.15;
      font-family: var(--gm-font-title);
    }
    .header-sub {
      margin-top: 3px;
      font-size: 9.5pt;
      font-family: "Kaiti TC", "BiauKai", "Songti TC", serif;
      color: #111;
    }
    .header-right {
      text-align: right;
      font-size: 8.5pt;
      line-height: 1.45;
      font-family: "Kaiti TC", "BiauKai", "Songti TC", serif;
      color: #000;
    }

    /* 樂句行（HTML 與 PDF 共用完全一致的緊湊排版，僅白底黑字／黑底白字配色不同） */
    .score-section {
      margin-bottom: 10px;
    }
    .section-heading {
      font-size: calc(9.5pt * var(--s));
      font-weight: 700;
      color: #111;
      margin: calc(6px * var(--s)) 0 calc(4px * var(--s)) 2px;
      letter-spacing: 0.4px;
      break-after: avoid;
      page-break-after: avoid;
    }
    .score-line {
      position: relative;
      display: flex;
      align-items: stretch;
      margin-bottom: calc(11px * var(--s));
      padding-bottom: 2px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .line-bass-prefix {
      position: absolute;
      left: -2px;
      bottom: 2px;
      font-size: calc(7pt * var(--s));
      font-weight: 700;
      font-family: "Helvetica Neue", Arial, sans-serif;
      color: #222;
      pointer-events: none;
    }
    .line-bars {
      display: flex;
      width: 100%;
      align-items: stretch;
      justify-content: flex-start;
      flex-wrap: nowrap;
    }
    .bar-unit {
      display: flex;
      align-items: stretch;
      flex: 0 0 auto !important;
      min-width: 0;
    }
    .bar-line {
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: "Helvetica Neue", Arial, sans-serif;
      font-size: calc(12pt * var(--s));
      font-weight: 400;
      color: #000;
      padding: calc(14px * var(--s)) calc(4px * var(--s)) calc(10px * var(--s));
      white-space: nowrap;
      line-height: 1;
    }
    .inline-meter {
      font-size: calc(8.5pt * var(--s));
      font-weight: 800;
      margin-left: 2px;
      padding: 0 2px;
      border-bottom: 1px solid #000;
    }
    .bar-content {
      flex: 0 0 auto;
      min-width: 0;
      padding: 0 2px;
    }

    /* 第 1 層：配器與段落提示 */
    .bar-cue-row {
      display: flex;
      align-items: baseline;
      gap: 3px;
      min-height: calc(12px * var(--s));
      margin-bottom: 1px;
      overflow: hidden;
    }
    .bar-num {
      font-family: "Helvetica Neue", Arial, sans-serif;
      font-size: calc(7pt * var(--s));
      font-weight: 700;
      color: #555;
      flex-shrink: 0;
    }
    .bar-cue-text {
      font-family: "Kaiti TC", "BiauKai", "Songti TC", serif;
      font-size: calc(8pt * var(--s));
      font-weight: 600;
      color: #111;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .bar-grid {
      display: inline-flex;
      align-items: stretch;
      gap: 0;
    }
    .beat-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      width: calc(19px * var(--s));
      min-width: calc(19px * var(--s));
      padding: 0;
    }

    /* 第 2 層：和弦（置中浮於音符正上方，預留底部間距避免與連結線⌒／高音點重疊） */
    .col-chord {
      position: relative;
      width: 100%;
      min-height: calc(22px * var(--s));
      display: flex;
      align-items: flex-end;
      justify-content: center;
      margin-bottom: calc(9px * var(--s));
      overflow: visible;
    }
    .chord-frame {
      position: absolute;
      left: 50%;
      bottom: 0;
      transform: translateX(-50%);
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      background: transparent;
      border: none;
      padding: 0;
      line-height: 1.05;
      white-space: nowrap;
      font-family: "Helvetica Neue", Arial, sans-serif;
      z-index: 2;
    }
    .chord-deg {
      font-size: calc(7.2pt * var(--s));
      font-weight: 700;
      color: #000;
      padding-bottom: 0;
      margin-bottom: 0;
      width: 100%;
      text-align: center;
    }
    .chord-deg.chord-single {
      font-size: calc(7.6pt * var(--s));
    }
    .chord-sym {
      font-size: calc(6.8pt * var(--s));
      font-weight: 600;
      color: #333;
    }
    .chord-sym.chord-single {
      font-size: calc(7.4pt * var(--s));
      font-weight: 700;
      color: #000;
    }

    /* 第 3 層：簡譜旋律與同拍相連減時線 */
    .col-melody {
      width: 100%;
      min-height: calc(23px * var(--s));
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: var(--gm-font-num);
    }
    .jp-cell {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      padding: 0 0 calc(5px * var(--s));
      line-height: 1;
    }
    /* 第一條減時線（八分音符）：同拍內相連 */
    .jp-cell.has-u1::before {
      content: "";
      position: absolute;
      bottom: calc(2.5px * var(--s));
      left: 16%;
      right: 16%;
      height: calc(1.3px * var(--s));
      background: #000;
    }
    .jp-cell.has-u1.u1-left::before {
      left: 0;
    }
    .jp-cell.has-u1.u1-right::before {
      right: 0;
    }
    /* 第二條減時線（十六分音符）：同拍內相連 */
    .jp-cell.has-u2::after {
      content: "";
      position: absolute;
      bottom: 0;
      left: 16%;
      right: 16%;
      height: calc(1.3px * var(--s));
      background: #000;
    }
    .jp-cell.has-u2.u2-left::after {
      left: 0;
    }
    .jp-cell.has-u2.u2-right::after {
      right: 0;
    }
    .jp-core {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      line-height: 1;
    }
    .jp-num-wrap {
      position: relative;
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      line-height: 1;
    }
    .jp-num, .jp-dash {
      font-size: calc(12.5pt * var(--s));
      font-weight: 600;
      line-height: 1.05;
    }
    .jp-acc {
      font-size: calc(7.5pt * var(--s));
      font-weight: 700;
      margin-right: 0.5px;
      align-self: flex-start;
    }
    .jp-dot {
      font-size: calc(11pt * var(--s));
      font-weight: 800;
      margin-left: 1px;
    }
    .jp-dots-top {
      position: absolute;
      top: calc(-6.5px * var(--s));
      font-size: calc(6.5pt * var(--s));
      line-height: 1;
      letter-spacing: -1px;
    }
    .jp-dots-bot {
      position: absolute;
      bottom: calc(-7.5px * var(--s));
      font-size: calc(6.5pt * var(--s));
      line-height: 1;
      letter-spacing: -1px;
    }
    .jp-tie {
      position: absolute;
      top: calc(-9px * var(--s));
      left: calc(-6px * var(--s));
      font-size: calc(8.5pt * var(--s));
      line-height: 1;
    }
    .jp-fermata {
      position: absolute;
      top: calc(-12px * var(--s));
      font-size: calc(9.5pt * var(--s));
      line-height: 1;
    }

    /* 選用把位 */
    .col-tab {
      min-height: calc(12px * var(--s));
      font-family: ui-monospace, Menlo, monospace;
      font-size: calc(6.8pt * var(--s));
      color: #333;
      margin-top: 1px;
      white-space: nowrap;
    }

    /* 第 4 層：歌詞 */
    .col-lyric {
      min-height: calc(14px * var(--s));
      margin-top: calc(2px * var(--s));
      font-size: calc(8.5pt * var(--s));
      letter-spacing: -0.02em;
      line-height: 1.2;
      text-align: center;
      color: #000;
      white-space: nowrap;
    }
    .col-lyric-2 {
      margin-top: 1px;
      color: #333;
    }

    /* 第 5 層：貝斯根音線 */
    .col-bass {
      min-height: calc(12px * var(--s));
      margin-top: 1px;
      font-family: "Helvetica Neue", Arial, sans-serif;
      font-size: calc(7pt * var(--s));
      font-weight: 600;
      color: #333;
      text-align: center;
      white-space: nowrap;
    }

    /* 可選附錄 */
    .appendix-section {
      margin-top: 12px;
      padding-top: 6px;
      border-top: 1px solid #000;
      font-size: 8.5pt;
    }
    .appendix-block {
      margin-bottom: 8px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .appendix-title {
      font-weight: 700;
      margin-bottom: 3px;
    }
    .appendix-text {
      line-height: 1.5;
    }
    .chord-lib-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 3px 10px;
    }
    .chord-lib-item {
      display: flex;
      justify-content: space-between;
      border-bottom: 0.5px dotted #666;
      padding: 1px 0;
      font-family: ui-monospace, Menlo, monospace;
      font-size: 7.8pt;
    }

    /* 螢幕預覽頁尾（列印時由 @page 頁尾接手） */
    .sheet-footer {
      margin-top: 14px;
      padding-top: 6px;
      border-top: 0.8px solid #000;
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      font-size: 8.5pt;
    }
    .footer-page {
      grid-column: 2;
      text-align: center;
    }
    .footer-brand {
      grid-column: 3;
      text-align: right;
      font-weight: 700;
      letter-spacing: 0.5px;
    }

    /* 深色主題（輸出 HTML 用：僅切換為黑底白字，版面與 PDF 完全一致） */
    body.dark-theme {
      background: #0a0a0a;
      color: #f5f5f5;
    }
    body.dark-theme .sheet-header {
      border-bottom-color: #2a2a2a;
    }
    body.dark-theme .header-title,
    body.dark-theme .col-melody,
    body.dark-theme .col-lyric {
      color: #f5f5f5;
    }
    body.dark-theme .header-left,
    body.dark-theme .header-right,
    body.dark-theme .section-heading,
    body.dark-theme .bar-cue-text {
      color: #e5e5e5;
    }
    body.dark-theme .header-sub,
    body.dark-theme .col-lyric-2,
    body.dark-theme .col-tab,
    body.dark-theme .col-bass,
    body.dark-theme .line-bass-prefix {
      color: #a3a3a3;
    }
    body.dark-theme .bar-num {
      color: #737373;
    }
    body.dark-theme .bar-line {
      color: rgba(255, 255, 255, 0.55);
    }
    body.dark-theme .chord-deg,
    body.dark-theme .chord-sym.chord-single {
      color: #4ade80;
    }
    body.dark-theme .chord-sym {
      color: #94a3b8;
    }
    body.dark-theme .jp-cell.has-u1::before,
    body.dark-theme .jp-cell.has-u2::after {
      background: #f5f5f5;
    }
    body.dark-theme .inline-meter {
      border-bottom-color: #f5f5f5;
    }
    body.dark-theme .appendix-section,
    body.dark-theme .sheet-footer {
      border-top-color: #2a2a2a;
      color: #a3a3a3;
    }
    body.dark-theme .chord-lib-item {
      border-bottom-color: #262626;
    }

    /* 橘色底樂譜主題（溫暖護眼橘底深墨字，列印時仍自動轉為白底黑字） */
    body.orange-theme {
      background: #FFE8C8;
      color: #1F1206;
    }
    body.orange-theme .sheet-header {
      border-bottom-color: #D99B52;
    }
    body.orange-theme .header-title,
    body.orange-theme .col-melody,
    body.orange-theme .col-lyric {
      color: #1F1206;
    }
    body.orange-theme .chord-deg,
    body.orange-theme .chord-sym.chord-single {
      color: #C2410C;
    }
    body.orange-theme .chord-sym {
      color: #7C2D12;
    }
    body.orange-theme .bar-line {
      color: rgba(124, 45, 18, 0.55);
    }
    body.orange-theme .bar-num {
      color: #9A3412;
    }
    body.orange-theme .jp-cell.has-u1::before,
    body.orange-theme .jp-cell.has-u2::after {
      background: #1F1206;
    }
    body.orange-theme .appendix-section,
    body.orange-theme .sheet-footer {
      border-top-color: #D99B52;
      color: #7C2D12;
    }

    /* 浮動自動捲動控制列（可調整快慢拉 Bar，列印時自動隱藏） */
    .auto-scroll-bar {
      position: fixed;
      left: 50%;
      bottom: 14px;
      transform: translateX(-50%);
      z-index: 9999;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 14px;
      border-radius: 999px;
      background: rgba(17, 24, 39, 0.92);
      border: 1px solid rgba(251, 146, 60, 0.65);
      color: #F8FAFC;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang TC", sans-serif;
      font-size: 12.5px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
      backdrop-filter: blur(8px);
      white-space: nowrap;
    }
    .auto-scroll-bar button {
      background: #EA580C;
      color: #fff;
      border: none;
      border-radius: 999px;
      padding: 5px 12px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .auto-scroll-bar button.sec {
      background: #334155;
      color: #E2E8F0;
    }
    .auto-scroll-bar input[type="range"] {
      width: 130px;
      accent-color: #F97316;
      cursor: pointer;
    }
    body.is-fullscreen .sheet-page {
      max-width: 1160px;
      padding: 16px 28px 96px;
      zoom: 1.15;
    }
    @media print {
      .auto-scroll-bar {
        display: none !important;
      }
      body.orange-theme {
        background: #fff;
        color: #000;
      }
      body.orange-theme * {
        color: #000 !important;
      }
    }

    @media print {
      body,
      body.dark-theme {
        background: #fff;
        color: #000;
      }
      body.dark-theme .sheet-header,
      body.dark-theme .chord-frame,
      body.dark-theme .chord-deg,
      body.dark-theme .inline-meter,
      body.dark-theme .appendix-section {
        border-color: #000;
        background: #fff;
      }
      body.dark-theme .jp-cell.has-u1::before,
      body.dark-theme .jp-cell.has-u2::after {
        background: #000;
      }
      body.dark-theme * {
        color: #000 !important;
      }
      .sheet-page {
        max-width: none;
        padding: 0;
      }
      .sheet-footer {
        display: none;
      }
    }
  </style>
</head>
<body class="${isDarkTheme ? "dark-theme" : isOrangeTheme ? "orange-theme" : ""}" style="${enableAutoScroll ? "padding-bottom: 72px;" : ""}">
  <div class="sheet-page">
    <header class="sheet-header">
      <div class="header-left">
        <div class="header-style-line">${escapeHtml(style)} ${escapeHtml(defaultTs)} ${escapeHtml(keyBadge)}</div>
        ${rangeMotif ? `<div class="header-motif">${escapeHtml(rangeMotif)}</div>` : ""}
        <div>♩ = ${tempo} (${escapeHtml(beatFeel)})${origHint ? ` · ${escapeHtml(origHint)}` : ""}</div>
      </div>
      <div class="header-center">
        <h1 class="header-title">${escapeHtml(meta.title)}</h1>
        ${artistLines[0] ? `<div class="header-sub">${escapeHtml(artistLines[0])}</div>` : ""}
      </div>
      <div class="header-right">
        ${artistLines.slice(0, 3).map((line) => `<div>${escapeHtml(line)}</div>`).join("")}
      </div>
    </header>

    <main>
      ${sectionsHtml}
    </main>

    ${appendixHtml}

    <footer class="sheet-footer">
      <div class="footer-page">(1)</div>
      <div class="footer-brand">● GuitarMaster</div>
    </footer>
  </div>
  ${
    enableAutoScroll
      ? `<div class="auto-scroll-bar" id="gmScrollBar">
    <button id="gmScrollToggle">▶ 自動捲動</button>
    <span style="opacity:0.85;">速度</span>
    <input id="gmScrollSpeed" type="range" min="1" max="100" value="28" />
    <span id="gmScrollVal" style="min-width:34px;text-align:right;font-variant-numeric:tabular-nums;">28</span>
    <button id="gmScrollTop" class="sec">↺ 頂部</button>
    <button id="gmFullscreen" class="sec" title="一鍵放大全螢幕（快捷鍵 F）">⛶ 全螢幕</button>
  </div>
  <script>
    (function () {
      var playing = false;
      var lastTs = null;
      var accY = 0;
      var btn = document.getElementById('gmScrollToggle');
      var slider = document.getElementById('gmScrollSpeed');
      var valEl = document.getElementById('gmScrollVal');
      var topBtn = document.getElementById('gmScrollTop');
      var fsBtn = document.getElementById('gmFullscreen');
      function pxPerSec() {
        var v = Number(slider.value) || 28;
        return 6 + (v / 100) * 154;
      }
      function updateBtn() {
        btn.textContent = playing ? '⏸ 暫停捲動' : '▶ 自動捲動';
      }
      function isFs() {
        return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      }
      function updateFsBtn() {
        var active = isFs();
        document.body.classList.toggle('is-fullscreen', active);
        fsBtn.textContent = active ? '✕ 退出全螢幕' : '⛶ 全螢幕';
      }
      function toggleFullscreen() {
        var el = document.documentElement;
        if (isFs()) {
          var exit = document.exitFullscreen || document.webkitExitFullscreen;
          if (exit) {
            Promise.resolve(exit.call(document)).catch(function () {
              if (window.parent && window.parent !== window) {
                window.parent.postMessage({ type: 'gm-toggle-fullscreen' }, '*');
              }
            });
          } else if (window.parent && window.parent !== window) {
            window.parent.postMessage({ type: 'gm-toggle-fullscreen' }, '*');
          }
          return;
        }
        var req = el.requestFullscreen || el.webkitRequestFullscreen;
        if (req) {
          Promise.resolve(req.call(el)).catch(function () {
            if (window.parent && window.parent !== window) {
              window.parent.postMessage({ type: 'gm-toggle-fullscreen' }, '*');
            }
          });
        } else if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'gm-toggle-fullscreen' }, '*');
        }
      }
      function step(ts) {
        if (!playing) { lastTs = null; return; }
        if (lastTs === null) lastTs = ts;
        var dt = Math.min(0.1, (ts - lastTs) / 1000);
        lastTs = ts;
        accY += pxPerSec() * dt;
        var move = Math.floor(accY);
        if (move >= 1) {
          accY -= move;
          window.scrollBy(0, move);
        }
        if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
          playing = false;
          updateBtn();
          return;
        }
        requestAnimationFrame(step);
      }
      btn.addEventListener('click', function () {
        playing = !playing;
        updateBtn();
        if (playing) requestAnimationFrame(step);
      });
      slider.addEventListener('input', function () {
        valEl.textContent = slider.value;
      });
      topBtn.addEventListener('click', function () {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      fsBtn.addEventListener('click', toggleFullscreen);
      document.addEventListener('fullscreenchange', updateFsBtn);
      document.addEventListener('webkitfullscreenchange', updateFsBtn);
      window.addEventListener('keydown', function (e) {
        if (e.code === 'Space' && e.target === document.body) {
          e.preventDefault();
          btn.click();
        } else if ((e.key === 'f' || e.key === 'F') && e.target === document.body) {
          e.preventDefault();
          toggleFullscreen();
        }
      });
    })();
  </script>`
      : ""
  }
</body>
</html>`;
}

/**
 * 透過隱藏 iframe 觸發瀏覽器原生 A4 列印／另存 PDF，零彈窗阻擋、支援中英日字型。
 */
export function printScoreHtmlAsPdf(html: string): void {
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = iframe.contentDocument || win?.document;
  if (!doc || !win) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    win.focus();
    win.print();
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 1500);
  };

  if (doc.readyState === "complete") {
    window.setTimeout(triggerPrint, 120);
  } else {
    iframe.onload = () => window.setTimeout(triggerPrint, 120);
  }
}

export function downloadScoreHtml(html: string, title: string): void {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${(title || "score").replace(/\s+/g, "_")}_sheet.html`;
  a.click();
  URL.revokeObjectURL(url);
}
