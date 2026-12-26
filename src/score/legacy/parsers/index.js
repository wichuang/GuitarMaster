import { parseAsciiTab } from './tabParser.js';
import { parseStaffNotation } from './staffParser.js';
import { parseJianpu } from './jianpuParser.js';
import { parseEcosystemJson, detectEcosystemJsonFormat } from './ecosystemJsonParser.js';

export { parseAsciiTab, parseStaffNotation, parseJianpu, parseEcosystemJson, detectEcosystemJsonFormat };

export const SCORE_SAMPLES = {
  tab: {
    title: '卡農分解六線譜',
    bpm: 96,
    content: `C               G               Am              Em
e|---0-------0---|---3-------3---|---0-------0---|---0-------0---|
B|-----1-------1-|-----0-------0-|-----1-------1-|-----0-------0-|
G|-------0-------|-------0-------|-------2-------|-------0-------|
D|---------------|---------------|---------------|---------------|
A|-3-------------|---------------|-0-------------|---------------|
E|---------------|-3-------------|---------------|-0-------------|

F               C               Dm              G
e|---1-------1---|---0-------0---|---1-------1---|---3-----------|
B|-----1-------1-|-----1-------1-|-----3-------3-|-----0---------|
G|-------2-------|-------0-------|-------2-------|-------0-------|
D|-3-------------|---------------|-0-------------|---------------|
A|---------------|-3-------------|---------------|---------------|
E|---------------|---------------|---------------|-3-------------|`,
  },

  staff: {
    title: '小星星 (ABC 五線譜)',
    bpm: 108,
    content: `X:1
T:小星星 (Twinkle Star)
M:4/4
L:1/4
Q:108
K:C
"C" C C G G | "F" A A "C" G2 | "F" F F "C" E E | "G" D D "C" C2 |
"C" G G "F" F F | "C" E E "G" D2 | "C" G G "F" F F | "C" E E "G" D2 |
"C" C C G G | "F" A A "C" G2 | "F" F F "C" E E | "G" D D "C" C2 |]`,
  },

  jianpu: {
    title: '卡農旋律 (簡譜)',
    bpm: 96,
    key: 'C',
    content: `1=C BPM=96
{C} 3' - {G} 2' - | {Am} 1' - {Em} 7 - |
{F} 6 - {C} 5 - | {Dm} 6 - {G} 7 - |
{C} [3' 1'] [2' 3'] {G} [2' 7] [1' 2'] | {Am} [1' 6] [7 1'] {Em} [7 5] [6 7] |
{F} [6 4] [5 6] {C} [5 3] [4 5] | {Dm} [6 4] [5 6] {G} 7 - | {C} 1' - - - |`,
  },
};

/**
 * 依據副檔名與內容自動判斷匯入檔案的樂譜格式
 */
export function detectScoreFormat(filename = '', content = '') {
  const lower = filename.toLowerCase();
  const trimmed = content.trim();

  if (lower.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
  if (
    lower.endsWith('.xml') ||
    lower.endsWith('.musicxml') ||
    lower.endsWith('.abc') ||
    trimmed.startsWith('<?xml') ||
    trimmed.includes('<score-partwise') ||
    /^[A-Z]:/m.test(trimmed)
  ) {
    return 'staff';
  }
  if (lower.endsWith('.tab') || /^[eBGDAE]\s*\|/m.test(trimmed)) {
    return 'tab';
  }
  if (/^1\s*=\s*[A-G]/im.test(trimmed)) {
    return 'jianpu';
  }
  return 'tab';
}

/**
 * 統一解析入口
 */
export function parseScoreByFormat(format, content, options = {}) {
  if (format === 'tab') {
    return parseAsciiTab(content, options);
  }
  if (format === 'staff') {
    return parseStaffNotation(content, options);
  }
  if (format === 'jianpu') {
    return parseJianpu(content, options);
  }
  if (format === 'json') {
    const res = parseEcosystemJson(content, options);
    return {
      ...res.song,
      _importMeta: {
        format: res.format,
        formatLabel: res.formatLabel,
        warnings: res.warnings,
        entries: res.entries,
      },
    };
  }
  throw new Error(`不支援的譜面格式：${format}`);
}
