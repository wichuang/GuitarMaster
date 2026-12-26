import {
  detectScoreFormat as detectBridgeFormat,
  parseAndConvertImport,
  expectedBeatsForTimeSig,
} from '../lib/scoreBridge.js';
import { mapMidiNotesToFretboard } from './fingering.js';

const PC_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const QUALITY_SUFFIX = {
  maj: '',
  min: 'm',
  '7': '7',
  maj7: 'maj7',
  min7: 'm7',
  m7: 'm7',
  '7sus4': '7sus4',
  sus4: 'sus4',
  sus2: 'sus2',
  dim: 'dim',
  dim7: 'dim7',
  aug: 'aug',
  add9: 'add9',
  '6': '6',
  m6: 'm6',
  '9': '9',
};

/**
 * 將 chordLibrary 或 voicingFrets（可能含 "x" / -1）轉為標準 2D 和弦圖物件
 */
function normalizeChordDiagram(name, fretsRaw, explicitBaseFret) {
  if (!Array.isArray(fretsRaw) || fretsRaw.length !== 6) return null;
  const frets = fretsRaw.map((f) => {
    if (f === 'x' || f === 'X' || f === null || f === undefined || f === -1) return -1;
    const n = Number(f);
    return Number.isFinite(n) ? n : -1;
  });
  const positive = frets.filter((f) => f > 0);
  const minPos = positive.length ? Math.min(...positive) : 1;
  const maxPos = positive.length ? Math.max(...positive) : 1;
  const baseFret = explicitBaseFret || (maxPos > 4 ? minPos : 1);
  return { name, baseFret, frets };
}

/**
 * 偵測 JSON 來源專案格式：
 * 'guitar-tab-3d' | 'ainote-song-v1' | 'guitar-score' | 'guitarmaster' | 'unknown'
 */
export function detectEcosystemJsonFormat(raw) {
  if (!raw || typeof raw !== 'object') return 'unknown';

  // 1. AINote / GuitarScaleMixer (透過共用 scoreBridge)
  const bridgeFmt = detectBridgeFormat(raw);
  if (bridgeFmt === 'ainote-song-v1' || bridgeFmt === 'guitar-score') {
    return bridgeFmt;
  }

  // 2. GuitarMaster（favorites.json、FavoriteItem 陣列、單一 FavoriteItem 或 progression 物件）
  if (Array.isArray(raw.favorites)) return 'guitarmaster';
  if (Array.isArray(raw) && raw.length > 0 && raw[0]?.data?.kind === 'progression') {
    return 'guitarmaster';
  }
  if (raw.data?.kind === 'progression' && Array.isArray(raw.data.slots)) {
    return 'guitarmaster';
  }
  if (raw.kind === 'progression' && Array.isArray(raw.slots)) {
    return 'guitarmaster';
  }

  // 3. Guitar-Tab-3D-Player 原生格式
  if (Array.isArray(raw.notes) && raw.notes.length > 0) {
    const first = raw.notes[0];
    if (typeof first?.time === 'number' && typeof first?.string === 'number' && typeof first?.fret === 'number') {
      return 'guitar-tab-3d';
    }
  }

  return 'unknown';
}

/**
 * 列出 GuitarMaster JSON 內包含的所有可匯入曲目（供多首收藏檔選擇）
 */
export function listGuitarMasterEntries(raw) {
  if (!raw || typeof raw !== 'object') return [];
  if (Array.isArray(raw.favorites)) {
    return raw.favorites
      .filter((item) => item?.data?.kind === 'progression' && Array.isArray(item.data.slots))
      .map((item, idx) => ({
        index: idx,
        title: item.title || item.data.activeTitle || `Progression ${idx + 1}`,
        bpm: item.data.bpm || 96,
        slotCount: item.data.slots.length,
        item,
      }));
  }
  if (Array.isArray(raw)) {
    return raw
      .filter((item) => item?.data?.kind === 'progression' && Array.isArray(item.data.slots))
      .map((item, idx) => ({
        index: idx,
        title: item.title || item.data.activeTitle || `Progression ${idx + 1}`,
        bpm: item.data.bpm || 96,
        slotCount: item.data.slots.length,
        item,
      }));
  }
  if (raw.data?.kind === 'progression' && Array.isArray(raw.data.slots)) {
    return [
      {
        index: 0,
        title: raw.title || raw.data.activeTitle || 'GuitarMaster Progression',
        bpm: raw.data.bpm || 96,
        slotCount: raw.data.slots.length,
        item: raw,
      },
    ];
  }
  if (raw.kind === 'progression' && Array.isArray(raw.slots)) {
    return [
      {
        index: 0,
        title: raw.activeTitle || 'GuitarMaster Progression',
        bpm: raw.bpm || 96,
        slotCount: raw.slots.length,
        item: { title: raw.activeTitle || 'GuitarMaster Progression', data: raw },
      },
    ];
  }
  return [];
}

/**
 * 將 AINote (ainote-song-v1) 物件轉為 Guitar-Tab-3D-Player 播放格式
 */
function convertAINoteToPlayerSong(song, { position = 'auto', sourceLabel = 'AINote' } = {}) {
  const bpm = Math.max(40, Math.min(240, Number(song?.meta?.tempo) || 96));
  const secPerBeat = 60 / bpm;

  // 整理自訂和弦圖字典
  const chordDiagrams = {};
  for (const [symbol, def] of Object.entries(song?.chordLibrary || {})) {
    const diagram = normalizeChordDiagram(symbol, def?.frets);
    if (diagram) chordDiagrams[symbol] = diagram;
  }

  // 依 roadmap 展開段落（若無 roadmap 則依 sections 順序）
  const sectionMap = new Map((song?.sections || []).map((s) => [s.id, s]));
  const orderedSections =
    Array.isArray(song?.roadmap) && song.roadmap.length > 0
      ? song.roadmap.map((step) => sectionMap.get(step.sectionId)).filter(Boolean)
      : song?.sections || [];

  const chords = [];
  const rawItems = []; // { time, duration, tab?, leadTab?, midiNote? }
  let cursorBeats = 0;
  const startOffset = 0.5;

  for (const sec of orderedSections) {
    for (const m of sec.measures || []) {
      const ts = m.timeSignature || song?.meta?.defaultTimeSignature || '4/4';
      const measureBeats = expectedBeatsForTimeSig(ts);

      // 紀錄小節內的和弦
      for (const ch of m.chords || []) {
        const at = Number(ch.atBeat) || 0;
        chords.push({
          time: Number((startOffset + (cursorBeats + at) * secPerBeat).toFixed(3)),
          name: ch.symbol,
        });
      }

      // 若整小節只有休止符（如前奏純和弦伴奏），從 chords[].bassTab 補出伴奏低音讓 3D 指板不空白
      const events = m.events || [];
      const hasNotes = events.some((ev) => ev.type === 'note');
      if (!hasNotes && Array.isArray(m.chords) && m.chords.length > 0) {
        for (const ch of m.chords) {
          const at = Number(ch.atBeat) || 0;
          const time = startOffset + (cursorBeats + at) * secPerBeat;
          if (ch.bassTab && typeof ch.bassTab.string === 'number' && typeof ch.bassTab.fret === 'number') {
            rawItems.push({
              time,
              duration: Math.max(0.5, secPerBeat * 1.5),
              directTab: { string: ch.bassTab.string, fret: ch.bassTab.fret },
            });
          } else if (chordDiagrams[ch.symbol]) {
            // 用和弦圖最低發聲弦補一個根音分解
            const frets = chordDiagrams[ch.symbol].frets;
            const playable = [];
            frets.forEach((f, idx) => {
              if (f >= 0) playable.push({ string: 6 - idx, fret: f });
            });
            playable.slice(0, 3).forEach((p, k) => {
              rawItems.push({
                time: time + k * (secPerBeat * 0.5),
                duration: Math.max(0.45, secPerBeat),
                directTab: p,
              });
            });
          }
        }
      }

      let localBeat = 0;
      for (const ev of events) {
        const durBeats = Number(ev.durationBeats) || 1;
        const startBeat = typeof ev.startBeat === 'number' ? ev.startBeat : localBeat;
        const time = startOffset + (cursorBeats + startBeat) * secPerBeat;
        const durSec = Math.max(0.28, durBeats * secPerBeat);

        if (ev.type === 'note') {
          if (ev.tieFromPrev && rawItems.length > 0) {
            rawItems[rawItems.length - 1].duration += durSec;
          } else {
            // 依據把位偏好決定使用 tab（開放把位）或 leadTab（中高把位）
            let chosenTab = null;
            if (position === 'high' || position === 'mid') {
              chosenTab = ev.leadTab || ev.tab || null;
            } else if (position === 'low') {
              chosenTab = ev.tab || ev.leadTab || null;
            } else {
              chosenTab = ev.leadTab || ev.tab || null;
            }

            if (chosenTab && typeof chosenTab.string === 'number' && typeof chosenTab.fret === 'number') {
              rawItems.push({
                time,
                duration: durSec,
                directTab: {
                  string: Math.min(6, Math.max(1, chosenTab.string)),
                  fret: Math.min(19, Math.max(0, chosenTab.fret)),
                },
              });
            } else if (typeof ev.midiNote === 'number') {
              rawItems.push({
                time,
                duration: durSec,
                midi: ev.midiNote,
              });
            }
          }
        }
        localBeat = startBeat + durBeats;
      }

      cursorBeats += Math.max(measureBeats, localBeat);
    }
  }

  // 將缺少 directTab 的音符透過指板映射器補上 (string, fret)
  const midiOnly = rawItems
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => !item.directTab && typeof item.midi === 'number');

  const mappedMidi = mapMidiNotesToFretboard(
    midiOnly.map(({ item }) => ({ time: item.time, midi: item.midi, duration: item.duration })),
    { position }
  );

  const mappedByIdx = new Map();
  midiOnly.forEach(({ idx }, k) => {
    mappedByIdx.set(idx, mappedMidi[k]);
  });

  const notes = [];
  rawItems.forEach((item, idx) => {
    if (item.directTab) {
      notes.push({
        time: Number(item.time.toFixed(3)),
        string: item.directTab.string,
        fret: item.directTab.fret,
        duration: Number(item.duration.toFixed(3)),
      });
    } else if (mappedByIdx.has(idx)) {
      notes.push(mappedByIdx.get(idx));
    }
  });

  if (notes.length === 0) {
    throw new Error(`${sourceLabel} 檔案中未找到可演奏的音符`);
  }

  notes.sort((a, b) => a.time - b.time || a.string - b.string);
  chords.sort((a, b) => a.time - b.time);

  const title = song?.meta?.title || `${sourceLabel} 樂譜`;
  const lastTime = notes[notes.length - 1].time;

  return {
    title,
    section: song?.meta?.relativeMinor || `1=${song?.meta?.key || 'C'}`,
    watermark: song?.meta?.artist ? `${title} · ${song.meta.artist}` : title,
    bpm,
    duration: Number((lastTime + 1.8).toFixed(2)),
    chords: chords.length > 0 ? chords : [{ time: 0, name: song?.meta?.relativeMinor || song?.meta?.key || 'C' }],
    chordDiagrams,
    notes,
  };
}

/**
 * 將 GuitarMaster 的單一和弦進行收藏轉為 Guitar-Tab-3D-Player 播放格式（自動分解和弦）
 */
function convertGuitarMasterToPlayerSong(entry) {
  const prog = entry.item.data;
  const bpm = Math.max(40, Math.min(240, Number(prog.bpm) || 96));
  const secPerBeat = 60 / bpm;
  const beatsPerSlot = prog.timeSig === '3/4' ? 3 : prog.timeSig === '6/8' ? 3 : 4;

  const chordDiagrams = {};
  const chords = [];
  const notes = [];
  let cursorTime = 0.5;

  for (const slot of prog.slots || []) {
    const rootName = PC_NAMES[((Number(slot.rootSemitone) || 0) % 12 + 12) % 12];
    const suffix = QUALITY_SUFFIX[slot.quality] ?? (slot.quality || '');
    const symbol = `${rootName}${suffix}`;

    chords.push({
      time: Number(cursorTime.toFixed(3)),
      name: symbol,
    });

    const diagram = normalizeChordDiagram(symbol, slot.voicingFrets, slot.voicingBaseFret);
    if (diagram) {
      chordDiagrams[symbol] = diagram;
    }

    // 找出該和弦所有可彈奏的弦（低音弦 → 高音弦：idx 0 = 6弦E, idx 5 = 1弦e）
    const playable = [];
    if (diagram) {
      diagram.frets.forEach((fret, idx) => {
        if (fret >= 0) {
          playable.push({ string: 6 - idx, fret: Math.min(19, fret) });
        }
      });
    }

    if (playable.length > 0) {
      // 依小節拍數產生掃弦音符（每拍刷一次：第 1、3 拍下刷全弦，其餘拍下刷，並於最後半拍補上刷過渡）
      const spreadSec = 0.022;
      const strumEvents = [];
      for (let b = 0; b < beatsPerSlot; b++) {
        strumEvents.push({ beatOffset: b, dir: 'down' });
        // 在第 2 與最後一拍的後半拍加上輕快上刷，呈現自然掃弦律動
        if (b === 1 || b === beatsPerSlot - 1) {
          strumEvents.push({ beatOffset: b + 0.5, dir: 'up' });
        }
      }

      for (const ev of strumEvents) {
        let strings = playable.slice();
        if (ev.dir === 'up') {
          strings = strings.reverse();
          if (strings.length > 4) strings = strings.slice(0, 4);
        }
        const baseTime = cursorTime + ev.beatOffset * secPerBeat;
        strings.forEach((item, idx) => {
          notes.push({
            time: Number((baseTime + idx * spreadSec).toFixed(3)),
            string: item.string,
            fret: item.fret,
            duration: Number(Math.max(0.45, secPerBeat * 0.95).toFixed(3)),
          });
        });
      }
    }

    cursorTime += beatsPerSlot * secPerBeat;
  }

  if (notes.length === 0) {
    throw new Error('GuitarMaster 和弦進行中沒有可演奏的指法');
  }

  const title = entry.title || prog.activeTitle || 'GuitarMaster Progression';
  return {
    title,
    section: 'ThreeD',
    watermark: title,
    bpm,
    isStrumTrack: true,
    duration: Number((cursorTime + 1.2).toFixed(2)),
    chords,
    chordDiagrams,
    notes,
  };
}

/**
 * 統一多專案相容 JSON 解析入口
 * 支援：
 * 1. Guitar-Tab-3D-Player 原生 JSON
 * 2. AINote (ainote-song-v1 / .ainote.json)
 * 3. Guitar-scale-mixer (GuitarScore / .guitarscore.json)
 * 4. GuitarMaster (guitarmaster-favorites.json / progression JSON)
 */
export function parseEcosystemJson(input, options = {}) {
  const raw = typeof input === 'string' ? JSON.parse(input) : input;
  const format = detectEcosystemJsonFormat(raw);

  if (format === 'guitar-tab-3d') {
    const cloned = structuredClone(raw);
    cloned.notes.sort((a, b) => a.time - b.time);
    const lastNote = cloned.notes[cloned.notes.length - 1];
    cloned.duration = cloned.duration || Number((lastNote.time + 2).toFixed(2));
    cloned.chords =
      Array.isArray(cloned.chords) && cloned.chords.length > 0
        ? cloned.chords
        : [{ time: 0, name: 'Bm' }];
    return {
      format,
      formatLabel: 'Guitar-Tab-3D 原生 JSON',
      song: cloned,
      warnings: [],
      entries: [],
    };
  }

  if (format === 'ainote-song-v1') {
    const res = parseAndConvertImport(raw, 'ainote', options);
    if (!res.ok) {
      throw new Error(res.errors.join('；'));
    }
    const song = convertAINoteToPlayerSong(res.song, {
      position: options.position || 'auto',
      sourceLabel: 'AINote',
    });
    return {
      format,
      formatLabel: 'AINote (ainote-song-v1)',
      song,
      warnings: res.warnings || [],
      entries: [],
    };
  }

  if (format === 'guitar-score') {
    const res = parseAndConvertImport(raw, 'ainote', options);
    if (!res.ok) {
      throw new Error(res.errors.join('；'));
    }
    const song = convertAINoteToPlayerSong(res.song, {
      position: options.position || 'auto',
      sourceLabel: 'Guitar-scale-mixer',
    });
    return {
      format,
      formatLabel: 'Guitar-scale-mixer (GuitarScore)',
      song,
      warnings: res.warnings || [],
      entries: [],
    };
  }

  if (format === 'guitarmaster') {
    const entries = listGuitarMasterEntries(raw);
    if (entries.length === 0) {
      throw new Error('GuitarMaster JSON 中找不到有效的和弦進行（progression）資料');
    }
    const chosenIdx = Math.min(entries.length - 1, Math.max(0, Number(options.entryIndex) || 0));
    const song = convertGuitarMasterToPlayerSong(entries[chosenIdx]);
    return {
      format,
      formatLabel: 'GuitarMaster (和弦進行收藏)',
      song,
      warnings: entries.length > 1 ? [`偵測到 ${entries.length} 首收藏曲目，可在上方下拉選單切換`] : [],
      entries,
    };
  }

  throw new Error(
    '無法辨識的 JSON 格式。支援 Guitar-Tab-3D、AINote (ainote-song-v1)、Guitar-scale-mixer (GuitarScore) 與 GuitarMaster 匯出檔。'
  );
}
