import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Sparkles,
  Play,
  Square,
  Lock,
  Unlock,
  Volume2,
  Star,
  Settings,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  GripVertical,
  Drum,
  X,
  Check,
  Plus,
  RotateCcw,
  Share2,
  Trash2,
  Copy,
  ArrowDown,
  ArrowUp,
} from 'lucide-react';
import {
  NOTE_NAMES_SHARP,
  NOTE_NAMES_FLAT,
  SCALES,
  CAGED_COLORS,
  CagedLetter,
  ChordQuality,
  CHORD_QUALITY_SUFFIX,
  STANDARD_TUNING_MIDI,
  INTERVAL_LABELS,
  getScaleById,
  getDiatonicChords,
  semitoneToNote,
  formatChordSymbol,
} from '../music/theory';
import { ChordShapeType, getChordVoicings, voicingToMidiNotes } from '../music/chords';
import { getCagedPositions } from '../music/caged';
import {
  KEY_OPTIONS,
  MODE_OPTIONS,
  STYLE_LIST,
  STYLE_PRESETS,
  CHORD_SHAPE_OPTIONS,
  CHORD_COLOR_CATEGORIES,
  CHORD_PICKER_CATEGORIES,
  RHYTHM_STYLES,
  GUITAR_TONE_OPTIONS,
  PRESET_STRUM_PATTERNS,
  StrumPattern,
  DrumKitDensity,
  DEFAULT_DRUM_DENSITY,
  DRUM_DENSITY_LABELS,
  DRUM_PART_LIST,
  NoteEffectStyle,
  ScaleColorMode,
  StringAnimMode,
} from '../music/progressionData';
import { ChordDiagram, DiagramHighlightMode, DiagramLabelMode } from '../components/ChordDiagram';
import { HorizontalFretboard, FretDot } from '../components/HorizontalFretboard';
import { FavoriteItem } from '../components/MenuModal';
import { audioEngine, GuitarTone, isArpTone } from '../audio/audioEngine';

interface ProgressionSlot {
  id: string;
  degree: string;
  rootSemitone: number;
  quality: ChordQuality;
  voicingIdx: number;
  locked: boolean;
}

interface SavedProgressionSlot extends ProgressionSlot {
  voicingName?: string;
  voicingFrets?: number[];
  voicingBaseFret?: number;
}

const SCALE_APPEARANCE_KEY = 'guitar-master-scale-appearance-v1';
const CUSTOM_STRUMS_KEY = 'guitar-master-custom-strums-v1';

const ROOT_GRID_BUTTONS: { semitone: number; top: string; sub?: string }[] = [
  { semitone: 0, top: 'C' },
  { semitone: 1, top: 'Db', sub: 'C#' },
  { semitone: 2, top: 'D' },
  { semitone: 3, top: 'Eb', sub: 'D#' },
  { semitone: 4, top: 'E' },
  { semitone: 5, top: 'F' },
  { semitone: 6, top: 'Gb', sub: 'F#' },
  { semitone: 7, top: 'G' },
  { semitone: 8, top: 'Ab', sub: 'G#' },
  { semitone: 9, top: 'A' },
  { semitone: 10, top: 'Bb', sub: 'A#' },
  { semitone: 11, top: 'B' },
];

const DEGREE_TO_SEMITONE: Record<string, number> = {
  '1': 0,
  'b2': 1,
  '#1': 1,
  '2': 2,
  'b3': 3,
  '#2': 3,
  '3': 4,
  '4': 5,
  '#4': 6,
  'b5': 6,
  '5': 7,
  'b6': 8,
  '#5': 8,
  '6': 9,
  'b7': 10,
  '#6': 10,
  '7': 11,
};

const SEMITONE_TO_NUMBER: Record<number, string> = {
  0: '1',
  1: 'b2',
  2: '2',
  3: 'b3',
  4: '3',
  5: '4',
  6: 'b5',
  7: '5',
  8: 'b6',
  9: '6',
  10: 'b7',
  11: '7',
};

const MAJOR_DIATONIC_QUALITIES: Record<number, ChordQuality> = {
  0: 'maj',
  2: 'min',
  4: 'min',
  5: 'maj',
  7: 'maj',
  9: 'min',
  11: 'dim',
};

function formatNashvilleDegree(rootSemitone: number, quality: ChordQuality, refKeySemitone: number): string {
  const offset = ((rootSemitone - refKeySemitone) % 12 + 12) % 12;
  const num = SEMITONE_TO_NUMBER[offset] || '1';
  const suffixMap: Partial<Record<ChordQuality, string>> = {
    maj: '',
    min: 'm',
    maj7: 'M7',
    min7: 'm7',
    '7': '7',
    '7sus4': 'sus7',
    dim: '°',
    dim7: '°7',
    aug: '+',
    m7b5: 'm7b5',
    mmaj7: 'mM7',
    augmaj7: '+M7',
    maj7sharp11: 'M7#11',
    sus2: 'sus2',
    sus4: 'sus4',
    add9: 'add9',
    madd9: 'madd9',
    '6': '6',
    min6: 'm6',
    '69': '6/9',
    '9': '9',
    maj9: 'M9',
    min9: 'm9',
    '11': '11',
    maj11: 'M11',
    min11: 'm11',
    '13': '13',
    maj13: 'M13',
    min13: 'm13',
    '5': '5',
  };
  return `${num}${suffixMap[quality] ?? ''}`;
}

function getBaseDegreeNumber(rootSemitone: number, refKeySemitone: number): string {
  const offset = ((rootSemitone - refKeySemitone) % 12 + 12) % 12;
  return SEMITONE_TO_NUMBER[offset] || '1';
}

/**
 * Scores all 12 major keys against current slots to suggest the best relative major key
 * (e.g. Cmaj7 - Bm7 - Am7 - D7sus4 -> G Major: 4M7 - 3m7 - 2m7 - 5sus7).
 */
function detectBestMajorKey(slots: ProgressionSlot[], fallbackKey: number): { key: number; score: number } {
  const majorOffsets = [0, 2, 4, 5, 7, 9, 11];
  let bestKey = fallbackKey;
  let bestScore = -1;
  for (let k = 0; k < 12; k++) {
    let score = 0;
    for (const s of slots) {
      const off = ((s.rootSemitone - k) % 12 + 12) % 12;
      if (!majorOffsets.includes(off)) continue;
      score += 1;
      const expected = MAJOR_DIATONIC_QUALITIES[off];
      const isMinorQ = s.quality.startsWith('min') || s.quality === 'madd9' || s.quality === 'mmaj7';
      const isMajorQ = s.quality === 'maj' || s.quality.startsWith('maj') || s.quality === 'add9' || s.quality === '6' || s.quality === '69';
      const isDomQ = s.quality === '7' || s.quality === '7sus4' || s.quality === '9' || s.quality === '11' || s.quality === '13';
      if (expected === 'min' && isMinorQ) score += 1.5;
      else if (expected === 'maj' && off === 7 && (isDomQ || isMajorQ)) score += 1.5;
      else if (expected === 'maj' && isMajorQ) score += 1.5;
      else if (expected === 'dim' && (s.quality === 'dim' || s.quality === 'm7b5')) score += 1.5;
    }
    if (score > bestScore || (score === bestScore && k === fallbackKey)) {
      bestScore = score;
      bestKey = k;
    }
  }
  return { key: bestKey, score: bestScore };
}

function parseChordSymbolToSlot(raw: string, idx: number): ProgressionSlot | null {
  const s = raw.trim();
  const match = s.match(/^([A-G](?:#|b)?)(.*)$/);
  if (!match) return null;
  const [, rootStr, suffixRaw] = match;
  let rootSemitone = (NOTE_NAMES_SHARP as readonly string[]).indexOf(rootStr);
  if (rootSemitone === -1) {
    rootSemitone = (NOTE_NAMES_FLAT as readonly string[]).indexOf(rootStr);
  }
  if (rootSemitone === -1) return null;

  const entries = Object.entries(CHORD_QUALITY_SUFFIX) as [ChordQuality, string][];
  let quality: ChordQuality = 'maj';
  const found = entries.find(([, suf]) => suf === suffixRaw);
  if (found) {
    quality = found[0];
  } else if (suffixRaw === '°' || suffixRaw === 'dim') {
    quality = 'dim';
  } else if (suffixRaw === '+' || suffixRaw === 'aug') {
    quality = 'aug';
  }

  return {
    id: `fav-${Date.now()}-${idx}`,
    degree: `${idx + 1}`,
    rootSemitone,
    quality,
    voicingIdx: 0,
    locked: false,
  };
}

function getAllColorQualities(): ChordQuality[] {
  const set = new Set<ChordQuality>();
  CHORD_COLOR_CATEGORIES.forEach((c) => c.items.forEach((it) => set.add(it.quality)));
  return Array.from(set);
}

interface ProgressionPageProps {
  onSaveFavorite: (title: string, detail: string, data?: Record<string, unknown>) => void;
  showToast: (msg: string) => void;
  restoreFavorite?: { fav: FavoriteItem; nonce: number } | null;
}

export const ProgressionPage: React.FC<ProgressionPageProps> = ({
  onSaveFavorite,
  showToast,
  restoreFavorite,
}) => {
  // Top filters
  const [keyFilter, setKeyFilter] = useState<string>('全部');
  const [autoMode, setAutoMode] = useState<boolean>(true);
  const [selectedModes, setSelectedModes] = useState<string[]>([
    'major',
    'dorian',
    'phrygian',
    'lydian',
    'mixolydian',
    'minor',
    'locrian',
    'major-blues',
    'minor-blues',
  ]);
  const [styleFilter, setStyleFilter] = useState<string>('全部');
  const [selectedShapes, setSelectedShapes] = useState<ChordShapeType[]>(['open', 'barre']);
  const [selectedColors, setSelectedColors] = useState<ChordQuality[]>([]);
  const [timeSig, setTimeSig] = useState<'4/4' | '3/4' | '6/8'>('4/4');
  const [rhythmStyle, setRhythmStyle] = useState<string>('原聲 Pop');
  const [guitarTone, setGuitarTone] = useState<GuitarTone>('acoustic');
  const [strumPatternId, setStrumPatternId] = useState<string>('p-4-3');
  const [customStrums, setCustomStrums] = useState<StrumPattern[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_STRUMS_KEY);
      return raw ? (JSON.parse(raw) as StrumPattern[]) : [];
    } catch {
      return [];
    }
  });
  const [bpm, setBpm] = useState<number>(92);

  // Active progression state
  const [activeKeySemitone, setActiveKeySemitone] = useState<number>(4); // E
  const [activeTitle, setActiveTitle] = useState<string>('E 藍調');
  const [chordCount, setChordCount] = useState<number>(4);
  const [slots, setSlots] = useState<ProgressionSlot[]>([
    { id: 's1', degree: 'i', rootSemitone: 4, quality: 'min', voicingIdx: 0, locked: false },
    { id: 's2', degree: 'iv', rootSemitone: 9, quality: 'min', voicingIdx: 0, locked: false },
    { id: 's3', degree: 'V', rootSemitone: 11, quality: 'maj', voicingIdx: 0, locked: false },
    { id: 's4', degree: 'i', rootSemitone: 4, quality: 'min', voicingIdx: 0, locked: false },
  ]);

  // Playback & Drum Kit state
  const [enableDrums, setEnableDrums] = useState<boolean>(true);
  const [enableChords, setEnableChords] = useState<boolean>(true);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [activeSlotIdx, setActiveSlotIdx] = useState<number>(-1);
  const [activeBeat, setActiveBeat] = useState<number>(-1);
  const [activeStrum, setActiveStrum] = useState<{
    slotIdx: number;
    direction: 'down' | 'up';
    tick: number;
  } | null>(null);
  const [auditionStrum, setAuditionStrum] = useState<{
    slotIdx: number;
    direction: 'down' | 'up';
    tick: number;
  } | null>(null);
  const [guitarVol, setGuitarVol] = useState<number>(85);
  const [drumVol, setDrumVol] = useState<number>(75);
  const [drumDensity, setDrumDensity] = useState<DrumKitDensity>({ ...DEFAULT_DRUM_DENSITY });

  // Chord appearance (IMG_0825)
  const [diagramLabelMode, setDiagramLabelMode] = useState<DiagramLabelMode>('fingers');
  const [diagramHighlightMode, setDiagramHighlightMode] = useState<DiagramHighlightMode>('root');
  const [stringAnimMode, setStringAnimMode] = useState<StringAnimMode>('always');

  // Lower Scale / Chord fretboard & appearance (IMG_0827, IMG_0828, IMG_0829)
  const [lowerTab, setLowerTab] = useState<'scale' | 'chord'>('scale');
  const [scaleAutoRoot, setScaleAutoRoot] = useState<boolean>(true);
  const [manualScaleRoot, setManualScaleRoot] = useState<number>(4);
  const [selectedScaleId, setSelectedScaleId] = useState<string>('minor-blues');
  const [scaleDisplayTab, setScaleDisplayTab] = useState<'mode' | 'pentatonic' | 'shape'>('mode');
  const [cagedFilter, setCagedFilter] = useState<'ALL' | CagedLetter>('ALL');

  const [scaleAppearance, setScaleAppearance] = useState<{
    noteEffect: NoteEffectStyle;
    chordOutline: boolean;
    scaleShapeOutline: boolean;
    labelMode: 'intervals' | 'notes';
    colorMode: ScaleColorMode;
  }>(() => {
    try {
      const raw = localStorage.getItem(SCALE_APPEARANCE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    return {
      noteEffect: 'classic',
      chordOutline: false,
      scaleShapeOutline: false,
      labelMode: 'intervals',
      colorMode: 'default',
    };
  });

  // Modals
  const [showModeModal, setShowModeModal] = useState<boolean>(false);
  const [draftAutoMode, setDraftAutoMode] = useState<boolean>(true);
  const [draftModes, setDraftModes] = useState<string[]>([]);

  const [showShapeModal, setShowShapeModal] = useState<boolean>(false);
  const [draftShapes, setDraftShapes] = useState<ChordShapeType[]>(['open', 'barre']);

  const [showColorModal, setShowColorModal] = useState<boolean>(false);
  const [draftColors, setDraftColors] = useState<ChordQuality[]>([]);
  const [activeColorCat, setActiveColorCat] = useState<string>('sevenths');

  const [showStrumModal, setShowStrumModal] = useState<boolean>(false);
  const [showCustomStrumCreator, setShowCustomStrumCreator] = useState<boolean>(false);
  const [customStrumSteps, setCustomStrumSteps] = useState<('D' | 'U' | '-')[]>([
    'D',
    '-',
    'D',
    'U',
    '-',
    'U',
    'D',
    'U',
  ]);

  const [showMixerModal, setShowMixerModal] = useState<boolean>(false);
  const [showChordAppearanceModal, setShowChordAppearanceModal] = useState<boolean>(false);
  const [showScalePickerModal, setShowScalePickerModal] = useState<boolean>(false);
  const [draftScaleAuto, setDraftScaleAuto] = useState<boolean>(true);
  const [draftScaleRoot, setDraftScaleRoot] = useState<number>(4);
  const [draftScaleId, setDraftScaleId] = useState<string>('minor-blues');

  const [showScaleAppearanceModal, setShowScaleAppearanceModal] = useState<boolean>(false);

  const [editingSlotIdx, setEditingSlotIdx] = useState<number | null>(null);
  const [pickerRoot, setPickerRoot] = useState<number>(0);
  const [pickerCatId, setPickerCatId] = useState<string>('basic');
  const [pickerQuality, setPickerQuality] = useState<ChordQuality>('maj');

  const [zoomedSlotIdx, setZoomedSlotIdx] = useState<number | null>(null);
  const [showSaveModal, setShowSaveModal] = useState<boolean>(false);
  const [saveNameInput, setSaveNameInput] = useState<string>('');

  // Nashville degree display & reorder state
  const [degreeRefKey, setDegreeRefKey] = useState<number | null>(null); // null = follow activeKeySemitone
  const [degreeOrderInput, setDegreeOrderInput] = useState<string>('');
  const [showDiatonicChords, setShowDiatonicChords] = useState<boolean>(true);
  const [selectedDiatonicIdx, setSelectedDiatonicIdx] = useState<number | null>(null);
  const [diatonicModeOverride, setDiatonicModeOverride] = useState<'auto' | 'major' | 'minor'>('auto');

  const dragIndexRef = useRef<number | null>(null);
  const playTimerRef = useRef<number | null>(null);
  const stepCounterRef = useRef<number>(0);

  // Persist scale appearance & custom strums
  useEffect(() => {
    try {
      localStorage.setItem(SCALE_APPEARANCE_KEY, JSON.stringify(scaleAppearance));
    } catch {
      // ignore
    }
  }, [scaleAppearance]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_STRUMS_KEY, JSON.stringify(customStrums));
    } catch {
      // ignore
    }
  }, [customStrums]);

  const allStrumPatterns = useMemo(
    () => [...PRESET_STRUM_PATTERNS, ...customStrums].filter((p) => p.timeSig === timeSig),
    [customStrums, timeSig]
  );

  const activeStrumPattern = useMemo(
    () => allStrumPatterns.find((p) => p.id === strumPatternId) || allStrumPatterns[0] || PRESET_STRUM_PATTERNS[0],
    [allStrumPatterns, strumPatternId]
  );

  // Sync strum pattern when time signature changes
  useEffect(() => {
    if (!allStrumPatterns.some((p) => p.id === strumPatternId) && allStrumPatterns.length > 0) {
      setStrumPatternId(allStrumPatterns[0].id);
    }
  }, [timeSig, allStrumPatterns, strumPatternId]);

  const beatsPerMeasure = timeSig === '3/4' ? 3 : timeSig === '6/8' ? 6 : 4;

  // Compute effective reference key for Nashville degree chart & keep editable input synced
  const effectiveDegreeKey = degreeRefKey !== null ? degreeRefKey : activeKeySemitone;
  const detectedRelativeKey = useMemo(
    () => detectBestMajorKey(slots, activeKeySemitone),
    [slots, activeKeySemitone]
  );

  const currentDegreeNumbersStr = useMemo(
    () => slots.map((s) => getBaseDegreeNumber(s.rootSemitone, effectiveDegreeKey)).join('-'),
    [slots, effectiveDegreeKey]
  );

  const diatonicIsMinor =
    diatonicModeOverride === 'minor'
      ? true
      : diatonicModeOverride === 'major'
      ? false
      : degreeRefKey === null &&
        (selectedScaleId.includes('minor') ||
          selectedScaleId === 'dorian' ||
          selectedScaleId === 'phrygian' ||
          selectedScaleId === 'locrian');

  const diatonicChords = useMemo(
    () => getDiatonicChords(effectiveDegreeKey, diatonicIsMinor),
    [effectiveDegreeKey, diatonicIsMinor]
  );

  useEffect(() => {
    setDegreeOrderInput(currentDegreeNumbersStr);
  }, [currentDegreeNumbersStr]);

  const handleApplyDegreeOrder = (rawInput: string) => {
    const tokens = rawInput
      .trim()
      .split(/[\s,\-|]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;

    // Map existing slots by their current base degree number so reordering preserves exact chords & voicings
    const existingByDegree = new Map<string, ProgressionSlot[]>();
    slots.forEach((s) => {
      const deg = getBaseDegreeNumber(s.rootSemitone, effectiveDegreeKey);
      const arr = existingByDegree.get(deg) || [];
      arr.push(s);
      existingByDegree.set(deg, arr);
    });
    const usedCount = new Map<string, number>();

    const nextSlots: ProgressionSlot[] = [];
    tokens.forEach((tok, idx) => {
      const norm = tok.replace('♭', 'b').replace('♯', '#');
      const semiOffset = DEGREE_TO_SEMITONE[norm];
      if (semiOffset === undefined) return;

      const pool = existingByDegree.get(norm);
      const used = usedCount.get(norm) || 0;
      if (pool && pool.length > 0) {
        const picked = pool[used % pool.length];
        usedCount.set(norm, used + 1);
        nextSlots.push({
          ...picked,
          id: `deg-${Date.now()}-${idx}`,
          degree: formatNashvilleDegree(picked.rootSemitone, picked.quality, effectiveDegreeKey),
        });
      } else {
        const rootSemitone = (effectiveDegreeKey + semiOffset) % 12;
        const quality: ChordQuality = MAJOR_DIATONIC_QUALITIES[semiOffset] || 'maj';
        nextSlots.push({
          id: `deg-${Date.now()}-${idx}`,
          degree: formatNashvilleDegree(rootSemitone, quality, effectiveDegreeKey),
          rootSemitone,
          quality,
          voicingIdx: 0,
          locked: false,
        });
      }
    });

    if (nextSlots.length === 0) {
      showToast('請輸入有效級數（例如 1-3-2-5 或 4-3-2-5）');
      return;
    }
    setSlots(nextSlots);
    setChordCount(nextSlots.length);
    showToast(`已套用級數順序：${tokens.join('-')}`);
  };

  // Apply volume updates
  useEffect(() => {
    audioEngine.guitarVolume = guitarVol / 100;
    audioEngine.drumVolume = drumVol / 100;
  }, [guitarVol, drumVol]);

  // Restore saved favorite progression
  useEffect(() => {
    if (!restoreFavorite) return;
    const { fav } = restoreFavorite;
    setIsPlaying(false);

    const data = fav.data as
      | {
          kind?: string;
          activeTitle?: string;
          activeKeySemitone?: number;
          chordCount?: number;
          slots?: SavedProgressionSlot[];
          bpm?: number;
          timeSig?: '4/4' | '3/4' | '6/8';
          rhythmStyle?: string;
          guitarTone?: GuitarTone;
          strumPatternId?: string;
          selectedShapes?: ChordShapeType[];
          shapeFilter?: 'open-barre' | 'open' | 'barre';
          selectedColors?: ChordQuality[];
          selectedScaleId?: string;
          drumDensity?: DrumKitDensity;
        }
      | undefined;

    if (data && data.kind === 'progression' && Array.isArray(data.slots) && data.slots.length > 0) {
      const targetShapes: ChordShapeType[] = Array.isArray(data.selectedShapes) && data.selectedShapes.length > 0
        ? data.selectedShapes
        : data.shapeFilter === 'open'
        ? ['open']
        : data.shapeFilter === 'barre'
        ? ['barre']
        : selectedShapes;

      setSelectedShapes(targetShapes);

      const restoredSlots: ProgressionSlot[] = data.slots.map((s, i) => {
        const voicings = getChordVoicings(s.rootSemitone, s.quality, targetShapes);
        let resolvedIdx =
          typeof s.voicingIdx === 'number' && voicings.length > 0
            ? ((s.voicingIdx % voicings.length) + voicings.length) % voicings.length
            : 0;

        if (Array.isArray(s.voicingFrets) && s.voicingFrets.length === 6) {
          const byFrets = voicings.findIndex(
            (v) => v.frets.length === 6 && v.frets.every((f, idx) => f === s.voicingFrets![idx])
          );
          if (byFrets !== -1) resolvedIdx = byFrets;
        } else if (s.voicingName) {
          const byName = voicings.findIndex((v) => v.name === s.voicingName);
          if (byName !== -1) resolvedIdx = byName;
        }

        return {
          id: `fav-${restoreFavorite.nonce}-${i}`,
          degree: s.degree,
          rootSemitone: s.rootSemitone,
          quality: s.quality,
          voicingIdx: resolvedIdx,
          locked: Boolean(s.locked),
        };
      });

      setSlots(restoredSlots);
      setChordCount(restoredSlots.length);
      if (data.activeTitle) setActiveTitle(data.activeTitle);
      if (typeof data.activeKeySemitone === 'number') setActiveKeySemitone(data.activeKeySemitone);
      if (typeof data.bpm === 'number') setBpm(data.bpm);
      if (data.timeSig) setTimeSig(data.timeSig);
      if (data.rhythmStyle) setRhythmStyle(data.rhythmStyle);
      if (data.guitarTone) setGuitarTone(data.guitarTone);
      if (data.strumPatternId) setStrumPatternId(data.strumPatternId);
      if (Array.isArray(data.selectedColors)) setSelectedColors(data.selectedColors);
      if (data.selectedScaleId) setSelectedScaleId(data.selectedScaleId);
      if (data.drumDensity) setDrumDensity({ ...DEFAULT_DRUM_DENSITY, ...data.drumDensity });
      showToast(`已載入收藏：${data.activeTitle || fav.title}`);
      return;
    }

    // Legacy text-only favorite parser
    const bpmMatch = fav.detail.match(/\((\d+)\s*BPM\)/i);
    if (bpmMatch) setBpm(Number(bpmMatch[1]));
    const chordsPart = fav.detail.replace(/\(\d+\s*BPM\)/i, '').trim();
    const parsedSlots = chordsPart
      .split(/\s*-\s*/)
      .map((token, idx) => parseChordSymbolToSlot(token, idx))
      .filter((x): x is ProgressionSlot => x !== null);

    if (parsedSlots.length > 0) {
      setSlots(parsedSlots);
      setChordCount(parsedSlots.length);
      const cleanTitle = fav.title.replace(/^和弦進行[：:]\s*/, '').trim();
      if (cleanTitle) setActiveTitle(cleanTitle);
      setActiveKeySemitone(parsedSlots[0].rootSemitone);
      showToast(`已載入收藏：${cleanTitle || fav.title}（${parsedSlots.length} 個和弦）`);
    }
  }, [restoreFavorite]);

  // Playback engine (supports 8/12/16-step strums, arpeggio tones, 12 drum grooves, 7-piece drum density)
  useEffect(() => {
    if (!isPlaying) {
      if (playTimerRef.current) window.clearInterval(playTimerRef.current);
      setActiveSlotIdx(-1);
      setActiveBeat(-1);
      setActiveStrum(null);
      return;
    }

    const stepsPerBar = activeStrumPattern.steps.length;
    const barMs = (60 / bpm) * beatsPerMeasure * 1000;
    const stepMs = barMs / stepsPerBar;
    stepCounterRef.current = 0;

    const tick = () => {
      const step = stepCounterRef.current;
      const barIdx = Math.floor(step / stepsPerBar) % slots.length;
      const stepInBar = step % stepsPerBar;
      const beatInBar = Math.floor((stepInBar / stepsPerBar) * beatsPerMeasure);
      const isLastBar = barIdx === slots.length - 1;

      setActiveSlotIdx(barIdx);
      setActiveBeat(beatInBar);

      const slot = slots[barIdx];
      if (enableChords && slot) {
        const voicings = getChordVoicings(slot.rootSemitone, slot.quality, selectedShapes);
        const v = voicings[slot.voicingIdx % voicings.length];
        const midis = voicingToMidiNotes(v);

        if (isArpTone(guitarTone)) {
          // Arpeggio playback: pluck one string per step in a musical up-down wave
          if (midis.length > 0) {
            const patternOrder = [...midis, ...midis.slice(1, -1).reverse()];
            const posInWave = stepInBar % patternOrder.length;
            const noteMidi = patternOrder[posInWave];
            const dir: 'down' | 'up' = posInWave < midis.length ? 'down' : 'up';
            setActiveStrum({ slotIdx: barIdx, direction: dir, tick: step });
            audioEngine.playGuitarNote(noteMidi, guitarTone, undefined, Math.max(0.45, (stepMs / 1000) * 2.4), 0.78);
          }
        } else {
          const strumAction = activeStrumPattern.steps[stepInBar] || '-';
          if (strumAction === 'D' || strumAction === 'U') {
            const dir: 'down' | 'up' = strumAction === 'D' ? 'down' : 'up';
            setActiveStrum({ slotIdx: barIdx, direction: dir, tick: step });
            audioEngine.strumChord(
              midis,
              guitarTone,
              dir,
              undefined,
              0.02,
              Math.max(0.35, (stepMs / 1000) * 2.2),
              stepInBar === 0 ? 0.86 : 0.68
            );
          }
        }
      }

      if (enableDrums) {
        // Normalize step to 8th-note grid (0..7) for groove triggers
        const pos = (stepInBar / stepsPerBar) * 8;
        const isExactEighth = Math.abs(pos - Math.round(pos)) < 0.01;
        const eighthIdx = Math.round(pos) % 8;

        if (rhythmStyle === '節拍器') {
          if (isExactEighth && eighthIdx % 2 === 0) {
            audioEngine.playMetronomeClick(eighthIdx === 0 ? 'accent' : 'normal', 'wood');
          }
        } else if (isExactEighth) {
          const { kick, snare, hihat, tom, tambourine, bongo, fill } = drumDensity;

          // Kick patterns by groove + density
          if (kick > 0) {
            const kickHit =
              rhythmStyle === '半拍感' || rhythmStyle === '半拍感 Shuffle'
                ? eighthIdx === 0 || (kick >= 2 && eighthIdx === 6) || (kick === 3 && eighthIdx === 3)
                : rhythmStyle === 'Bossa Nova'
                ? eighthIdx === 0 || (kick >= 2 && (eighthIdx === 3 || eighthIdx === 4)) || (kick === 3 && eighthIdx === 7)
                : rhythmStyle === '緊湊放克' || rhythmStyle === '輕放克'
                ? eighthIdx === 0 || (kick >= 2 && (eighthIdx === 3 || eighthIdx === 5)) || (kick === 3 && eighthIdx === 6)
                : rhythmStyle === '動感搖滾' || rhythmStyle === 'Rock'
                ? eighthIdx === 0 || (kick >= 2 && (eighthIdx === 4 || eighthIdx === 5)) || (kick === 3 && eighthIdx === 7)
                : eighthIdx === 0 || (kick >= 2 && eighthIdx === 4) || (kick === 3 && (eighthIdx === 3 || eighthIdx === 6));
            if (kickHit) audioEngine.playKick(undefined, eighthIdx === 0 ? 0.92 : 0.76);
          }

          // Snare patterns
          if (snare > 0) {
            const snareHit =
              rhythmStyle === '半拍感' || rhythmStyle === '半拍感 Shuffle'
                ? eighthIdx === 4 || (snare === 3 && eighthIdx === 7)
                : rhythmStyle === 'Bossa Nova'
                ? eighthIdx === 2 || (snare >= 2 && eighthIdx === 5)
                : rhythmStyle === '爵士搖擺'
                ? eighthIdx === 2 || (snare >= 2 && eighthIdx === 6)
                : eighthIdx === 2 || (snare >= 2 && eighthIdx === 6) || (snare === 3 && eighthIdx === 7);
            if (snareHit) audioEngine.playSnare(undefined, eighthIdx === 2 || eighthIdx === 6 ? 0.76 : 0.45);
          }

          // Hi-hat patterns
          if (hihat > 0) {
            const hhHit =
              hihat === 1
                ? eighthIdx % 2 === 0
                : hihat === 2
                ? rhythmStyle === '爵士搖擺' || rhythmStyle === 'Shuffle'
                  ? eighthIdx === 0 || eighthIdx === 2 || eighthIdx === 3 || eighthIdx === 4 || eighthIdx === 6 || eighthIdx === 7
                  : true
                : true;
            if (hhHit) {
              const open = hihat === 3 && eighthIdx === 7;
              audioEngine.playHiHat(undefined, open, eighthIdx % 2 === 0 ? 0.52 : 0.34);
            }
          }

          // Tom
          if (tom > 0) {
            const tomHit =
              (tom === 1 && eighthIdx === 6) ||
              (tom === 2 && (eighthIdx === 3 || eighthIdx === 6)) ||
              (tom === 3 && (eighthIdx === 1 || eighthIdx === 3 || eighthIdx === 6 || eighthIdx === 7));
            if (tomHit) audioEngine.playTom(undefined, eighthIdx < 4 ? 155 : 118, 0.65);
          }

          // Tambourine
          if (tambourine > 0) {
            const tambHit =
              (tambourine === 1 && (eighthIdx === 2 || eighthIdx === 6)) ||
              (tambourine === 2 && eighthIdx % 2 === 0) ||
              tambourine === 3;
            if (tambHit) audioEngine.playTambourine(undefined, eighthIdx % 2 === 0 ? 0.5 : 0.32);
          }

          // Bongo / Hand drum (auto-active if rhythm is 邦哥鼓 even at density 1+)
          const effectiveBongo = rhythmStyle === '邦哥鼓' ? Math.max(2, bongo) : bongo;
          if (effectiveBongo > 0) {
            const bongoHit =
              (effectiveBongo === 1 && (eighthIdx === 0 || eighthIdx === 4)) ||
              (effectiveBongo === 2 && (eighthIdx === 0 || eighthIdx === 3 || eighthIdx === 5)) ||
              (effectiveBongo === 3 && (eighthIdx === 0 || eighthIdx === 2 || eighthIdx === 3 || eighthIdx === 5 || eighthIdx === 7));
            if (bongoHit) audioEngine.playBongo(undefined, eighthIdx % 2 === 1, 0.72);
          }

          // Fill on last bar beats 3-4
          if (fill > 0 && isLastBar && eighthIdx >= (fill === 1 ? 6 : fill === 2 ? 5 : 4)) {
            const pitches = [190, 165, 140, 115];
            audioEngine.playTom(undefined, pitches[eighthIdx - 4] || 130, 0.78);
          }
        }
      }

      stepCounterRef.current += 1;
    };

    tick();
    playTimerRef.current = window.setInterval(tick, stepMs);
    return () => {
      if (playTimerRef.current) window.clearInterval(playTimerRef.current);
    };
  }, [
    isPlaying,
    bpm,
    beatsPerMeasure,
    slots,
    enableChords,
    enableDrums,
    guitarTone,
    selectedShapes,
    activeStrumPattern,
    rhythmStyle,
    drumDensity,
  ]);

  // Generate new chord progression honoring Key, Mode(s), Style, Shapes, and Chord Colors
  const handleGenerate = () => {
    const keyOpt = KEY_OPTIONS.find((k) => k.label === keyFilter);
    const keySemi =
      keyOpt && keyOpt.semitone !== null ? keyOpt.semitone : Math.floor(Math.random() * 12);

    const stylePool =
      styleFilter === '全部' ? Object.keys(STYLE_PRESETS) : [styleFilter];
    const chosenStyle = stylePool[Math.floor(Math.random() * stylePool.length)] || '藍調';
    const presets = STYLE_PRESETS[chosenStyle] || STYLE_PRESETS['藍調'];
    const preset = presets[Math.floor(Math.random() * presets.length)];

    // Resolve mode
    let chosenModeId = preset.modeId;
    if (!autoMode && selectedModes.length > 0) {
      chosenModeId = selectedModes[Math.floor(Math.random() * selectedModes.length)];
    }
    const modeObj = MODE_OPTIONS.find((m) => m.id === chosenModeId) || MODE_OPTIONS[0];

    const onlyPower = selectedShapes.length === 1 && selectedShapes[0] === 'power';

    const applyColor = (baseQuality: ChordQuality, idx: number): ChordQuality => {
      if (onlyPower) return '5';
      if (selectedColors.length === 0) return baseQuality;
      // Pick a compatible color from user's selectedColors on ~60% of chords
      if (idx === 0 && Math.random() < 0.35) return baseQuality;
      const minorFamily: ChordQuality[] = ['min7', 'min9', 'min6', 'min11', 'min13', 'madd9', 'mmaj7', 'm7b5'];
      const majorFamily: ChordQuality[] = ['maj7', 'maj9', 'add9', '6', '69', 'sus2', 'sus4', 'maj7sharp11', 'maj11', 'maj13'];
      const domFamily: ChordQuality[] = ['7', '9', '11', '13', '7sus4'];

      const pool =
        baseQuality === 'min' || baseQuality === 'min7'
          ? selectedColors.filter((q) => minorFamily.includes(q))
          : baseQuality === '7'
          ? selectedColors.filter((q) => domFamily.includes(q) || majorFamily.includes(q))
          : selectedColors.filter((q) => majorFamily.includes(q) || domFamily.includes(q));

      if (pool.length > 0) {
        return pool[Math.floor(Math.random() * pool.length)];
      }
      return selectedColors[Math.floor(Math.random() * selectedColors.length)];
    };

    const nextSlots: ProgressionSlot[] = [];
    for (let i = 0; i < chordCount; i++) {
      const existing = slots[i];
      if (existing && existing.locked) {
        nextSlots.push(existing);
      } else {
        const tpl = preset.slots[i % preset.slots.length];
        let quality: ChordQuality = tpl.quality;
        if (!autoMode) {
          if (modeObj.id === 'locrian' && i % 4 === 0) quality = 'dim';
          else if (modeObj.isMinorLike && i % 4 === 0 && quality === 'maj') quality = 'min';
          else if (!modeObj.isMinorLike && i % 4 === 0 && quality === 'min') quality = 'maj';
        }
        quality = applyColor(quality, i);

        nextSlots.push({
          id: `gen-${Date.now()}-${i}`,
          degree: tpl.degree,
          rootSemitone: (keySemi + tpl.offset) % 12,
          quality,
          voicingIdx: 0,
          locked: false,
        });
      }
    }

    const titleSuffix = styleFilter === '全部' && !autoMode ? modeObj.label.replace(/（.*）/, '') : chosenStyle;
    setActiveKeySemitone(keySemi);
    setDegreeRefKey(null);
    setActiveTitle(`${semitoneToNote(keySemi)} ${titleSuffix}`);
    setSelectedScaleId(modeObj.scaleId);
    setSlots(nextSlots);
    showToast(`已生成 ${semitoneToNote(keySemi)} ${titleSuffix} 和弦進行`);
  };

  const handleReset = () => {
    setIsPlaying(false);
    setKeyFilter('全部');
    setAutoMode(true);
    setStyleFilter('全部');
    setSelectedShapes(['open', 'barre']);
    setSelectedColors([]);
    setTimeSig('4/4');
    setRhythmStyle('原聲 Pop');
    setGuitarTone('acoustic');
    setStrumPatternId('p-4-3');
    setDrumDensity({ ...DEFAULT_DRUM_DENSITY });
    setBpm(92);
    setActiveKeySemitone(4);
    setDegreeRefKey(null);
    setActiveTitle('E 藍調');
    setSelectedScaleId('minor-blues');
    setScaleAutoRoot(true);
    setChordCount(4);
    setSlots([
      { id: 's1', degree: 'i', rootSemitone: 4, quality: 'min', voicingIdx: 0, locked: false },
      { id: 's2', degree: 'iv', rootSemitone: 9, quality: 'min', voicingIdx: 0, locked: false },
      { id: 's3', degree: 'V', rootSemitone: 11, quality: 'maj', voicingIdx: 0, locked: false },
      { id: 's4', degree: 'i', rootSemitone: 4, quality: 'min', voicingIdx: 0, locked: false },
    ]);
  };

  const handleChordCountChange = (newCount: number) => {
    setChordCount(newCount);
    setSlots((prev) => {
      if (newCount === prev.length) return prev;
      if (newCount < prev.length) return prev.slice(0, newCount);
      const extra = [...prev];
      while (extra.length < newCount) {
        const src = prev[extra.length % prev.length];
        extra.push({ ...src, id: `extra-${extra.length}-${Date.now()}`, locked: false });
      }
      return extra;
    });
  };

  // Share progression as PNG image (IMG_0825)
  const handleShareProgressionImage = () => {
    try {
      const cols = Math.min(4, slots.length);
      const rows = Math.max(1, Math.ceil(slots.length / cols));
      const canvas = document.createElement('canvas');
      canvas.width = 960;
      canvas.height = 160 + rows * 132;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#0F1522';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = '#E8EEF8';
      ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(`GuitarMaster · ${activeTitle}`, 44, 68);

      ctx.fillStyle = '#98A6BF';
      ctx.font = '20px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(`${slots.length} 個和弦 · ${bpm} BPM · ${timeSig} · ${rhythmStyle}`, 44, 106);

      const cardW = 205;
      const cardH = 115;
      slots.forEach((s, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const x = 44 + col * 222;
        const y = 136 + row * 132;
        const voicings = getChordVoicings(s.rootSemitone, s.quality, selectedShapes);
        const v = voicings[s.voicingIdx % voicings.length];

        ctx.fillStyle = '#192233';
        ctx.strokeStyle = '#2E3B55';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(x, y, cardW, cardH, 14);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#9CC1FF';
        ctx.font = 'bold 16px -apple-system, sans-serif';
        ctx.fillText(s.degree, x + 16, y + 30);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 30px -apple-system, sans-serif';
        ctx.fillText(formatChordSymbol(s.rootSemitone, s.quality), x + 16, y + 68);

        ctx.fillStyle = '#8FA0BD';
        ctx.font = '14px -apple-system, sans-serif';
        ctx.fillText(v?.name || '', x + 16, y + 96);
      });

      const link = document.createElement('a');
      link.download = `${activeTitle.replace(/\s+/g, '_')}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      showToast('已匯出和弦進行圖片 PNG');
    } catch {
      showToast('匯出圖片失敗');
    }
  };

  // Lower fretboard scale & dots
  const effectiveScaleRoot = scaleAutoRoot ? activeKeySemitone : manualScaleRoot;
  const activeScale = getScaleById(
    scaleDisplayTab === 'pentatonic'
      ? selectedScaleId.includes('minor') || selectedScaleId.includes('blues')
        ? 'minor-pentatonic'
        : 'major-pentatonic'
      : selectedScaleId
  );

  const cagedPositions = useMemo(
    () =>
      getCagedPositions(
        effectiveScaleRoot,
        activeScale.id.includes('minor') || activeScale.id.includes('dorian') || activeScale.id.includes('phrygian') || activeScale.id.includes('locrian'),
        activeScale.intervals
      ),
    [effectiveScaleRoot, activeScale]
  );

  // Active playing chord voicing MIDI set for "和弦輪廓" toggle (IMG_0828)
  const activeChordNoteSet = useMemo(() => {
    const idx = activeSlotIdx >= 0 ? activeSlotIdx : 0;
    const slot = slots[idx];
    if (!slot) return new Set<string>();
    const voicings = getChordVoicings(slot.rootSemitone, slot.quality, selectedShapes);
    const v = voicings[slot.voicingIdx % voicings.length];
    const set = new Set<string>();
    v.frets.forEach((f, sIdx) => {
      if (f >= 0) set.add(`${sIdx}-${f}`);
    });
    return set;
  }, [activeSlotIdx, slots, selectedShapes]);

  const fretboardDots: FretDot[] = useMemo(() => {
    const dots: FretDot[] = [];
    if (lowerTab === 'scale') {
      const activeBox = cagedFilter === 'ALL' ? null : cagedPositions.find((p) => p.letter === cagedFilter);
      const isMinorScale = activeScale.intervals.includes(3);
      const thirdInterval = isMinorScale ? 3 : 4;
      const charIntervals = activeScale.characteristicIntervals || [];

      for (let s = 0; s < 6; s++) {
        for (let f = 0; f <= 15; f++) {
          const midi = STANDARD_TUNING_MIDI[s] + f;
          const rel = ((midi - effectiveScaleRoot) % 12 + 12) % 12;
          if (!activeScale.intervals.includes(rel)) continue;

          const inBox = !activeBox || (f >= activeBox.minFret && f <= activeBox.maxFret);
          if (!inBox && !scaleAppearance.scaleShapeOutline) continue;

          const isRoot = rel === 0;
          const isTriad = rel === 0 || rel === thirdInterval || rel === 7;
          const isModalChar = charIntervals.includes(rel);
          const isBlue = activeScale.blueNote !== undefined && rel === activeScale.blueNote;
          const isChordOutlineHit = scaleAppearance.chordOutline && activeChordNoteSet.has(`${s}-${f}`);

          let color = '#E8EEF8';
          let textColor = '#101725';

          if (scaleAppearance.colorMode === 'triad') {
            if (isRoot) {
              color = '#EF6A5B';
              textColor = '#FFFFFF';
            } else if (rel === thirdInterval) {
              color = '#34C77B';
              textColor = '#FFFFFF';
            } else if (rel === 7) {
              color = '#F5A623';
              textColor = '#101725';
            }
          } else if (scaleAppearance.colorMode === 'modal') {
            if (isModalChar) {
              color = '#B07CFF';
              textColor = '#FFFFFF';
            } else if (isRoot) {
              color = '#EF6A5B';
              textColor = '#FFFFFF';
            }
          } else if (scaleAppearance.colorMode === 'triad-modal') {
            if (isRoot) {
              color = '#EF6A5B';
              textColor = '#FFFFFF';
            } else if (rel === thirdInterval) {
              color = '#34C77B';
              textColor = '#FFFFFF';
            } else if (rel === 7) {
              color = '#F5A623';
              textColor = '#101725';
            } else if (isModalChar) {
              color = '#B07CFF';
              textColor = '#FFFFFF';
            }
          } else {
            if (isRoot) {
              color = '#EF6A5B';
              textColor = '#FFFFFF';
            } else if (isBlue) {
              color = '#4A90FF';
              textColor = '#FFFFFF';
            }
          }

          dots.push({
            stringIdx: s,
            fret: f,
            label: scaleAppearance.labelMode === 'intervals' ? INTERVAL_LABELS[rel] : semitoneToNote(midi),
            color,
            textColor,
            dimmed: !inBox,
            ringColor: isChordOutlineHit ? '#6BA3FF' : undefined,
            active: isChordOutlineHit || (scaleAppearance.noteEffect !== 'classic' && isRoot && isPlaying),
          });
        }
      }
    } else {
      const targetIdx = activeSlotIdx >= 0 ? activeSlotIdx : 0;
      const slot = slots[targetIdx];
      if (slot) {
        const voicings = getChordVoicings(slot.rootSemitone, slot.quality, selectedShapes);
        const v = voicings[slot.voicingIdx % voicings.length];
        v.frets.forEach((f, s) => {
          if (f < 0) return;
          const midi = STANDARD_TUNING_MIDI[s] + f;
          const rel = ((midi - slot.rootSemitone) % 12 + 12) % 12;
          const isRoot = rel === 0;
          dots.push({
            stringIdx: s,
            fret: f,
            label: scaleAppearance.labelMode === 'intervals' ? INTERVAL_LABELS[rel] : semitoneToNote(midi),
            color: isRoot ? '#EF6A5B' : '#4A90FF',
            textColor: '#FFFFFF',
            active: activeSlotIdx === targetIdx,
          });
        });
      }
    }
    return dots;
  }, [
    lowerTab,
    cagedFilter,
    cagedPositions,
    effectiveScaleRoot,
    activeScale,
    scaleAppearance,
    activeChordNoteSet,
    isPlaying,
    activeSlotIdx,
    slots,
    selectedShapes,
  ]);

  const highlightRange = useMemo(() => {
    if (lowerTab !== 'scale' || cagedFilter === 'ALL') return null;
    const found = cagedPositions.find((p) => p.letter === cagedFilter);
    return found ? { minFret: found.minFret, maxFret: found.maxFret, color: CAGED_COLORS[found.letter] } : null;
  }, [lowerTab, cagedFilter, cagedPositions]);

  // Display summaries for modal trigger buttons
  const modeSummary = autoMode
    ? '自動'
    : selectedModes.length === 1
    ? MODE_OPTIONS.find((m) => m.id === selectedModes[0])?.label.replace(/（.*）/, '') || '自訂'
    : `${selectedModes.length} 種調式`;

  const shapeSummary = CHORD_SHAPE_OPTIONS.filter((o) => selectedShapes.includes(o.id))
    .map((o) => o.label)
    .join(', ');

  const colorSummary =
    selectedColors.length === 0 ? '僅基礎和弦' : `已選 ${selectedColors.length} 種色彩`;

  const previewStrumPattern = (pattern: StrumPattern) => {
    const slot = slots[0];
    if (!slot) return;
    const voicings = getChordVoicings(slot.rootSemitone, slot.quality, selectedShapes);
    const v = voicings[slot.voicingIdx % voicings.length];
    const midis = voicingToMidiNotes(v);
    const barSec = (60 / bpm) * beatsPerMeasure;
    const stepSec = barSec / pattern.steps.length;
    const now = audioEngine.getCurrentTime() + 0.04;
    pattern.steps.forEach((st, idx) => {
      if (st === 'D' || st === 'U') {
        audioEngine.strumChord(midis, guitarTone, st === 'D' ? 'down' : 'up', now + idx * stepSec, 0.02, Math.max(0.3, stepSec * 2), idx === 0 ? 0.85 : 0.65);
      }
    });
  };

  return (
    <>
      {/* Top Control Card */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {/* Row 1: 調 / 調式 / 風格 */}
        <div className="grid-3">
          <div>
            <div className="field-label">調</div>
            <select className="select-box" value={keyFilter} onChange={(e) => setKeyFilter(e.target.value)}>
              {KEY_OPTIONS.map((k) => (
                <option key={k.label} value={k.label}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="field-label">調式</div>
            <button
              className="select-box"
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                textAlign: 'left',
                cursor: 'pointer',
                backgroundImage: 'none',
                paddingRight: 10,
              }}
              onClick={() => {
                setDraftAutoMode(autoMode);
                setDraftModes([...selectedModes]);
                setShowModeModal(true);
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {modeSummary}
              </span>
              <ChevronDown size={14} style={{ flexShrink: 0, opacity: 0.7 }} />
            </button>
          </div>
          <div>
            <div className="field-label">風格</div>
            <select className="select-box" value={styleFilter} onChange={(e) => setStyleFilter(e.target.value)}>
              {STYLE_LIST.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Row 2: 和弦形狀 / 和弦色彩 */}
        <div className="grid-2">
          <div>
            <div className="field-label">和弦形狀</div>
            <button
              className="select-box"
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                textAlign: 'left',
                cursor: 'pointer',
                backgroundImage: 'none',
                paddingRight: 10,
              }}
              onClick={() => {
                setDraftShapes([...selectedShapes]);
                setShowShapeModal(true);
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {shapeSummary || '開放和弦, 橫按'}
              </span>
              <ChevronDown size={14} style={{ flexShrink: 0, opacity: 0.7 }} />
            </button>
          </div>
          <div>
            <div className="field-label">和弦色彩</div>
            <button
              className="select-box"
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                textAlign: 'left',
                cursor: 'pointer',
                backgroundImage: 'none',
                paddingRight: 10,
              }}
              onClick={() => {
                setDraftColors([...selectedColors]);
                setShowColorModal(true);
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {colorSummary}
              </span>
              <ChevronDown size={14} style={{ flexShrink: 0, opacity: 0.7 }} />
            </button>
          </div>
        </div>

        {/* Row 3: 拍號 / 節奏 / 吉他 */}
        <div style={{ display: 'grid', gridTemplateColumns: '76px 1fr 1fr', gap: 8 }}>
          <div>
            <div className="field-label">拍號</div>
            <select
              className="select-box"
              value={timeSig}
              onChange={(e) => setTimeSig(e.target.value as '4/4' | '3/4' | '6/8')}
            >
              <option value="4/4">4/4</option>
              <option value="3/4">3/4</option>
              <option value="6/8">6/8</option>
            </select>
          </div>
          <div>
            <div className="field-label">節奏</div>
            <select
              className="select-box"
              value={rhythmStyle}
              onChange={(e) => setRhythmStyle(e.target.value)}
            >
              {RHYTHM_STYLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="field-label">吉他</div>
            <select
              className="select-box"
              value={guitarTone}
              onChange={(e) => {
                const next = e.target.value as GuitarTone;
                setGuitarTone(next);
                void audioEngine.preloadTone(next);
              }}
            >
              {GUITAR_TONE_OPTIONS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Row 4: 速度 & 刷弦型 & Drum Kit Mixer button */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <span className="field-label" style={{ marginBottom: 0 }}>
              速度
            </span>
            <button
              onClick={() => {
                setShowCustomStrumCreator(false);
                setShowStrumModal(true);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: 'none',
                border: 'none',
                color: 'var(--text-secondary)',
                fontSize: 12,
                cursor: 'pointer',
                padding: '2px 4px',
              }}
            >
              <span>刷弦型：</span>
              <strong style={{ color: 'var(--text-primary)' }}>{activeStrumPattern.shortLabel}</strong>
              <ChevronDown size={13} />
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <input
              type="range"
              min={45}
              max={180}
              value={bpm}
              onChange={(e) => setBpm(Number(e.target.value))}
              className="slider"
            />
            <span style={{ fontSize: 15, fontWeight: 700, minWidth: 32, textAlign: 'right' }}>{bpm}</span>
            <button
              className="btn btn-icon btn-outline-active"
              title="節奏與鼓組設定"
              onClick={() => setShowMixerModal(true)}
            >
              <Drum size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* Action Bar */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn btn-primary" style={{ flex: 1.4, minWidth: 112 }} onClick={handleGenerate}>
          <Sparkles size={15} />
          生成
        </button>
        <button
          className={`btn ${enableDrums ? 'btn-outline-active' : ''}`}
          onClick={() => setEnableDrums((v) => !v)}
        >
          節奏
        </button>
        <button
          className={`btn ${enableChords ? 'btn-outline-active' : ''}`}
          onClick={() => setEnableChords((v) => !v)}
        >
          和弦
        </button>
        <button
          className={`btn ${isPlaying ? 'btn-primary' : 'btn-outline-active'}`}
          style={{ minWidth: 52 }}
          onClick={() => setIsPlaying((p) => !p)}
          title={isPlaying ? '停止播放' : '開始播放'}
        >
          {isPlaying ? <Square size={15} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
        <button className="btn" onClick={handleReset}>
          重設
        </button>
      </div>

      {/* Beat Progress Bar */}
      <div style={{ display: 'flex', justifyContent: 'center', gap: 8, margin: '2px 0' }}>
        {Array.from({ length: beatsPerMeasure }).map((_, bIdx) => (
          <div
            key={bIdx}
            style={{
              width: 24,
              height: 4,
              borderRadius: 99,
              background: isPlaying && activeBeat === bIdx ? '#4A90FF' : '#263249',
              transition: 'background 0.1s',
            }}
          />
        ))}
      </div>

      {/* Progression Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2px' }}>
        <button
          className="btn btn-icon"
          title="和弦外觀設定"
          onClick={() => setShowChordAppearanceModal(true)}
        >
          <Settings size={16} />
        </button>

        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 19, fontWeight: 700 }}>{activeTitle}</div>
          <select
            value={chordCount}
            onChange={(e) => handleChordCountChange(Number(e.target.value))}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-secondary)',
              fontSize: 12.5,
              cursor: 'pointer',
              marginTop: 2,
            }}
          >
            {[2, 3, 4, 8, 12, 16].map((cnt) => (
              <option key={cnt} value={cnt} style={{ background: '#161d2b' }}>
                {cnt} 個和弦 ▾
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn btn-icon" title="節奏與音量混合" onClick={() => setShowMixerModal(true)}>
            <Volume2 size={16} />
          </button>
          <button
            className="btn btn-icon"
            title="收藏此和弦進行"
            onClick={() => {
              setSaveNameInput(activeTitle);
              setShowSaveModal(true);
            }}
          >
            <Star size={16} />
          </button>
        </div>
      </div>

      {/* Nashville Degree & Relative Key Chart + Reorder Bar */}
      <div className="card card-tight" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#9CC1FF' }}>級數 / 相對調號</span>
            <select
              className="select-box"
              style={{ height: 28, fontSize: 12, padding: '2px 24px 2px 8px', width: 'auto' }}
              value={degreeRefKey === null ? 'auto' : String(degreeRefKey)}
              onChange={(e) =>
                setDegreeRefKey(e.target.value === 'auto' ? null : Number(e.target.value))
              }
            >
              <option value="auto">目前調（{semitoneToNote(activeKeySemitone)}調）</option>
              {ROOT_GRID_BUTTONS.map((r) => (
                <option key={r.semitone} value={r.semitone}>
                  {semitoneToNote(r.semitone)}調
                </option>
              ))}
            </select>
            {detectedRelativeKey.key !== effectiveDegreeKey && (
              <button
                className="btn btn-sm btn-outline-active"
                style={{ height: 26, fontSize: 11.5, padding: '0 8px' }}
                onClick={() => setDegreeRefKey(detectedRelativeKey.key)}
                title="偵測到此進行更符合此大調順階和弦"
              >
                切換建議調：{semitoneToNote(detectedRelativeKey.key)}調
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              className={`btn btn-sm ${showDiatonicChords ? 'btn-outline-active' : ''}`}
              style={{ height: 26, fontSize: 11.5, padding: '0 8px' }}
              onClick={() => setShowDiatonicChords((v) => !v)}
              title="顯示或隱藏此調的順階和弦"
            >
              調內和弦 {showDiatonicChords ? '開' : '關'}
            </button>
            <button
              className="btn btn-sm"
              style={{ height: 26, fontSize: 11.5, padding: '0 8px' }}
              onClick={() => {
                const degCells = slots.map((s) => formatNashvilleDegree(s.rootSemitone, s.quality, effectiveDegreeKey));
                const chordCells = slots.map((s) => formatChordSymbol(s.rootSemitone, s.quality));
                const widths = slots.map((_, i) => Math.max(degCells[i].length, chordCells[i].length) + 1);
                const line1 = `級數：| ${degCells.map((c, i) => c.padEnd(widths[i], ' ')).join('| ')}|`;
                const keyLbl = `${semitoneToNote(effectiveDegreeKey)}調`;
                const line2 = `${keyLbl.padEnd(2, ' ')}：| ${chordCells.map((c, i) => c.padEnd(widths[i], ' ')).join('| ')}|`;
                const text = `${line1}\n${line2}`;
                if (navigator.clipboard) {
                  navigator.clipboard.writeText(text).then(() => showToast('已複製級數與調號譜表'));
                }
              }}
              title="複製純文字級數表"
            >
              <Copy size={12} /> 複製
            </button>
          </div>
        </div>

        {/* Aligned 2-row Plaintext-style degree / chord table */}
        <div
          style={{
            overflowX: 'auto',
            background: '#0E1420',
            border: '1px solid var(--border-subtle)',
            borderRadius: 10,
            padding: '10px 12px',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', minWidth: 'max-content', marginBottom: 6 }}>
            <span style={{ color: 'var(--text-secondary)', width: 52, flexShrink: 0 }}>級數：</span>
            <span style={{ color: '#4A5B7A' }}>|</span>
            {slots.map((s, idx) => {
              const degText = formatNashvilleDegree(s.rootSemitone, s.quality, effectiveDegreeKey);
              const isCur = activeSlotIdx === idx;
              return (
                <React.Fragment key={`deg-row-${s.id}`}>
                  <span
                    style={{
                      minWidth: 68,
                      padding: '0 8px',
                      fontWeight: 700,
                      color: isCur ? '#68A4FF' : '#E8EEF8',
                    }}
                  >
                    {degText}
                  </span>
                  <span style={{ color: '#4A5B7A' }}>|</span>
                </React.Fragment>
              );
            })}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', minWidth: 'max-content' }}>
            <span style={{ color: 'var(--text-secondary)', width: 52, flexShrink: 0 }}>
              {semitoneToNote(effectiveDegreeKey)}調：
            </span>
            <span style={{ color: '#4A5B7A' }}>|</span>
            {slots.map((s, idx) => {
              const sym = formatChordSymbol(s.rootSemitone, s.quality);
              const isCur = activeSlotIdx === idx;
              return (
                <React.Fragment key={`chd-row-${s.id}`}>
                  <span
                    style={{
                      minWidth: 68,
                      padding: '0 8px',
                      fontWeight: 700,
                      color: isCur ? '#68A4FF' : '#9CC1FF',
                    }}
                  >
                    {sym}
                  </span>
                  <span style={{ color: '#4A5B7A' }}>|</span>
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* Editable degree sequence input (e.g. 1-3-2-5) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleApplyDegreeOrder(degreeOrderInput);
          }}
          style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
        >
          <span style={{ fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
            級數順序：
          </span>
          <input
            type="text"
            className="select-box"
            style={{
              flex: 1,
              minWidth: 140,
              height: 32,
              fontSize: 13.5,
              fontWeight: 700,
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              letterSpacing: 0.6,
              backgroundImage: 'none',
              paddingRight: 10,
            }}
            value={degreeOrderInput}
            onChange={(e) => setDegreeOrderInput(e.target.value)}
            placeholder="例如：1-3-2-5 或 4-3-2-5"
          />
          <button type="submit" className="btn btn-primary btn-sm" style={{ height: 32 }}>
            套用級數
          </button>
        </form>

        {/* Toggleable Diatonic Chords Strip (matching Image 2: X 大調/小調 的和弦) */}
        {showDiatonicChords && (
          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 10 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 8,
                gap: 8,
              }}
            >
              <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                {semitoneToNote(effectiveDegreeKey)} {diatonicIsMinor ? '小調' : '大調'} 的和弦
              </span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  className={`btn btn-sm ${!diatonicIsMinor ? 'btn-primary' : ''}`}
                  style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                  onClick={() => setDiatonicModeOverride('major')}
                >
                  大調
                </button>
                <button
                  className={`btn btn-sm ${diatonicIsMinor ? 'btn-primary' : ''}`}
                  style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                  onClick={() => setDiatonicModeOverride('minor')}
                >
                  小調
                </button>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
              {diatonicChords.map((ch, idx) => {
                const isSelected = selectedDiatonicIdx === idx;
                return (
                  <button
                    key={`${ch.degree}-${ch.symbol}`}
                    onClick={() => {
                      setSelectedDiatonicIdx(idx);
                      const voicings = getChordVoicings(ch.rootSemitone, ch.quality, selectedShapes);
                      const v = voicings[0];
                      if (v) {
                        audioEngine.strumChord(voicingToMidiNotes(v), guitarTone, 'down');
                      }
                    }}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '8px 4px',
                      borderRadius: 12,
                      border: `1.5px solid ${isSelected ? '#5B9BFF' : 'var(--border-subtle)'}`,
                      background: isSelected ? '#2B6BF3' : '#192233',
                      color: '#FFFFFF',
                      cursor: 'pointer',
                      minHeight: 54,
                      transition: 'background 0.12s, border-color 0.12s',
                    }}
                    title={`試聽 ${ch.symbol}`}
                  >
                    <span
                      style={{
                        fontSize: 11,
                        color: isSelected ? 'rgba(255,255,255,0.85)' : 'var(--text-secondary)',
                        marginBottom: 2,
                      }}
                    >
                      {ch.degree}
                    </span>
                    <span style={{ fontSize: 13.5, fontWeight: 700, whiteSpace: 'nowrap' }}>
                      {ch.symbol}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Chord Cards Grid */}
      <div className="grid-2">
        {slots.map((slot, idx) => {
          const voicings = getChordVoicings(slot.rootSemitone, slot.quality, selectedShapes);
          const safeIdx = slot.voicingIdx % voicings.length;
          const voicing = voicings[safeIdx];
          const symbol = formatChordSymbol(slot.rootSemitone, slot.quality);
          const isCurrent = activeSlotIdx === idx;
          const cardStrum =
            stringAnimMode === 'off'
              ? null
              : stringAnimMode === 'audition'
              ? auditionStrum?.slotIdx === idx
                ? auditionStrum
                : null
              : auditionStrum?.slotIdx === idx
              ? auditionStrum
              : activeStrum?.slotIdx === idx
              ? activeStrum
              : null;
          const shouldAnimateStrum = Boolean(cardStrum);

          return (
            <div
              key={slot.id}
              draggable
              onDragStart={() => {
                dragIndexRef.current = idx;
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                const from = dragIndexRef.current;
                if (from === null || from === idx) return;
                setSlots((prev) => {
                  const arr = [...prev];
                  const [moved] = arr.splice(from, 1);
                  arr.splice(idx, 0, moved);
                  return arr;
                });
                dragIndexRef.current = null;
              }}
              className="card card-tight"
              style={{
                borderColor: isCurrent ? '#4A88F5' : 'var(--border-subtle)',
                boxShadow: isCurrent ? '0 0 0 1px #4A88F5, 0 6px 20px rgba(43,107,243,0.22)' : 'none',
                transition: 'border-color 0.15s, box-shadow 0.15s',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 11,
                  color: 'var(--text-secondary)',
                  marginBottom: 2,
                }}
              >
                <span style={{ fontWeight: 600 }}>{slot.degree}</span>
                <span>{voicing.name}</span>
              </div>

              <div style={{ textAlign: 'center', marginBottom: 4 }}>
                <button
                  onClick={() => {
                    setEditingSlotIdx(idx);
                    setPickerRoot(slot.rootSemitone);
                    setPickerQuality(slot.quality);
                    const cat = CHORD_PICKER_CATEGORIES.find((c) =>
                      c.items.some((it) => it.quality === slot.quality)
                    );
                    setPickerCatId(cat?.id || 'basic');
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    fontSize: 18,
                    fontWeight: 700,
                    cursor: 'pointer',
                    color: 'var(--text-primary)',
                  }}
                  title="點按選擇和弦"
                >
                  {symbol} <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>⌄</span>
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <button
                  className={`btn btn-icon ${slot.locked ? 'btn-outline-active' : ''}`}
                  style={{ width: 28, height: 28, borderRadius: 999 }}
                  title={slot.locked ? '解鎖和弦' : '鎖定和弦'}
                  onClick={() =>
                    setSlots((prev) =>
                      prev.map((s, i) => (i === idx ? { ...s, locked: !s.locked } : s))
                    )
                  }
                >
                  {slot.locked ? <Lock size={13} /> : <Unlock size={13} />}
                </button>

                <ChordDiagram
                  voicing={voicing}
                  rootSemitone={slot.rootSemitone}
                  labelMode={diagramLabelMode}
                  highlightMode={diagramHighlightMode}
                  animateStrum={shouldAnimateStrum}
                  strumDirection={cardStrum?.direction ?? null}
                  strumKey={cardStrum?.tick ?? 0}
                  compact
                  onClick={() => setZoomedSlotIdx(idx)}
                />

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                  <div
                    style={{
                      height: 18,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#5EA6FF',
                    }}
                  >
                    {cardStrum && (
                      <span
                        key={`arr-${cardStrum.tick}`}
                        className={
                          cardStrum.direction === 'down' ? 'strum-arrow-down' : 'strum-arrow-up'
                        }
                        style={{ display: 'inline-flex', alignItems: 'center' }}
                        title={cardStrum.direction === 'down' ? '下刷 (Down)' : '上刷 (Up)'}
                      >
                        {cardStrum.direction === 'down' ? (
                          <ArrowDown size={15} strokeWidth={2.5} />
                        ) : (
                          <ArrowUp size={15} strokeWidth={2.5} />
                        )}
                      </span>
                    )}
                  </div>
                  <button
                    className="btn btn-icon"
                    style={{ width: 28, height: 28, borderRadius: 999 }}
                    title="試聽單一和弦"
                    onClick={() => {
                      const tick = Date.now();
                      setAuditionStrum({ slotIdx: idx, direction: 'down', tick });
                      window.setTimeout(
                        () => setAuditionStrum((p) => (p?.tick === tick ? null : p)),
                        480
                      );
                      const midis = voicingToMidiNotes(voicing);
                      if (isArpTone(guitarTone)) {
                        audioEngine.playArpeggioNotes(midis, guitarTone, 0.12);
                      } else {
                        audioEngine.strumChord(midis, guitarTone, 'down');
                      }
                    }}
                  >
                    <Play size={12} fill="currentColor" />
                  </button>
                  <div style={{ height: 18 }} />
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginTop: 4,
                  fontSize: 11.5,
                  color: 'var(--text-secondary)',
                }}
              >
                <span style={{ width: 18 }} />
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 2 }}
                    onClick={() =>
                      setSlots((prev) =>
                        prev.map((s, i) =>
                          i === idx
                            ? { ...s, voicingIdx: (s.voicingIdx - 1 + voicings.length) % voicings.length }
                            : s
                        )
                      )
                    }
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span>
                    {safeIdx + 1} / {voicings.length}
                  </span>
                  <button
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 2 }}
                    onClick={() =>
                      setSlots((prev) =>
                        prev.map((s, i) =>
                          i === idx ? { ...s, voicingIdx: (s.voicingIdx + 1) % voicings.length } : s
                        )
                      )
                    }
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
                <span title="拖曳以重新排序" style={{ cursor: 'grab', color: 'var(--text-muted)' }}>
                  <GripVertical size={14} />
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Lower Scale & Chord Fretboard Card */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ width: 34 }} />
          <div className="segmented" style={{ width: 170 }}>
            <button
              className={`segmented-btn ${lowerTab === 'scale' ? 'active-blue' : ''}`}
              onClick={() => setLowerTab('scale')}
            >
              音階
            </button>
            <button
              className={`segmented-btn ${lowerTab === 'chord' ? 'active-blue' : ''}`}
              onClick={() => setLowerTab('chord')}
            >
              和弦
            </button>
          </div>
          <button
            className="btn btn-icon"
            title="音階外觀設定"
            onClick={() => setShowScaleAppearanceModal(true)}
          >
            <Settings size={16} />
          </button>
        </div>

        {lowerTab === 'scale' ? (
          <>
            <div style={{ textAlign: 'center' }}>
              <button
                onClick={() => {
                  setDraftScaleAuto(scaleAutoRoot);
                  setDraftScaleRoot(effectiveScaleRoot);
                  setDraftScaleId(selectedScaleId);
                  setShowScalePickerModal(true);
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-primary)',
                  fontSize: 16.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <span>
                  {scaleAutoRoot ? '自動 · ' : ''}
                  {semitoneToNote(effectiveScaleRoot)} {activeScale.shortName}
                </span>
                <ChevronDown size={15} color="#98A6BF" />
              </button>
            </div>

            <div className="segmented">
              <button
                className={`segmented-btn ${scaleDisplayTab === 'mode' ? 'active' : ''}`}
                onClick={() => setScaleDisplayTab('mode')}
              >
                調式
              </button>
              <button
                className={`segmented-btn ${scaleDisplayTab === 'pentatonic' ? 'active' : ''}`}
                onClick={() => setScaleDisplayTab('pentatonic')}
              >
                五聲音階
              </button>
              <button
                className={`segmented-btn ${scaleDisplayTab === 'shape' ? 'active' : ''}`}
                onClick={() => setScaleDisplayTab('shape')}
              >
                指型
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'center', gap: 6, flexWrap: 'wrap' }}>
              <button
                className={`btn btn-sm ${cagedFilter === 'ALL' ? 'btn-primary' : ''}`}
                onClick={() => setCagedFilter('ALL')}
              >
                全部
              </button>
              {(['C', 'A', 'G', 'E', 'D'] as CagedLetter[]).map((letter) => (
                <button
                  key={letter}
                  className="btn btn-sm"
                  style={{
                    minWidth: 36,
                    background: cagedFilter === letter ? CAGED_COLORS[letter] : undefined,
                    borderColor: cagedFilter === letter ? CAGED_COLORS[letter] : undefined,
                    color: cagedFilter === letter ? '#fff' : undefined,
                  }}
                  onClick={() => setCagedFilter(letter)}
                >
                  {letter}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div style={{ textAlign: 'center', fontSize: 13.5, color: 'var(--text-secondary)' }}>
            目前高亮顯示：
            <strong style={{ color: 'var(--text-primary)', marginLeft: 4 }}>
              {slots[activeSlotIdx >= 0 ? activeSlotIdx : 0]
                ? formatChordSymbol(
                    slots[activeSlotIdx >= 0 ? activeSlotIdx : 0].rootSemitone,
                    slots[activeSlotIdx >= 0 ? activeSlotIdx : 0].quality
                  )
                : ''}
            </strong>
          </div>
        )}

        <HorizontalFretboard
          minFret={0}
          maxFret={15}
          dots={fretboardDots}
          highlightRange={highlightRange}
          onNoteClick={(_s, _f, midi) => audioEngine.playGuitarNote(midi, guitarTone)}
        />
      </div>

      {/* ==================== MODALS ==================== */}

      {/* 1. Mode Multi-Select Modal (IMG_0815) */}
      {showModeModal && (
        <div className="modal-backdrop" onClick={() => setShowModeModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>選擇調式</h3>
              <button className="btn btn-icon btn-sm" onClick={() => setShowModeModal(false)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, maxHeight: '62vh', overflowY: 'auto' }}>
              <button
                onClick={() => setDraftAutoMode((v) => !v)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: `1.5px solid ${draftAutoMode ? '#6BA3FF' : 'var(--border-subtle)'}`,
                  background: draftAutoMode ? 'rgba(43, 107, 243, 0.22)' : '#192233',
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                  textAlign: 'left',
                  fontSize: 14,
                  fontWeight: 600,
                }}
              >
                <span
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 5,
                    background: draftAutoMode ? '#7DB0FF' : 'transparent',
                    border: draftAutoMode ? 'none' : '1.5px solid #667794',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {draftAutoMode && <Check size={13} color="#0F1522" strokeWidth={3} />}
                </span>
                自動
              </button>

              {MODE_OPTIONS.map((m) => {
                const checked = draftModes.includes(m.id);
                return (
                  <button
                    key={m.id}
                    onClick={() => {
                      setDraftAutoMode(false);
                      setDraftModes((prev) =>
                        prev.includes(m.id) ? prev.filter((x) => x !== m.id) : [...prev, m.id]
                      );
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 10,
                      border: `1.5px solid ${checked ? '#6BA3FF' : 'var(--border-subtle)'}`,
                      background: checked ? 'rgba(43, 107, 243, 0.18)' : '#192233',
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontSize: 14,
                    }}
                  >
                    <span
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: 5,
                        background: checked ? '#7DB0FF' : 'transparent',
                        border: checked ? 'none' : '1.5px solid #667794',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {checked && <Check size={13} color="#0F1522" strokeWidth={3} />}
                    </span>
                    {m.label}
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button className="btn" onClick={() => setShowModeModal(false)}>
                取消
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  setAutoMode(draftAutoMode || draftModes.length === 0);
                  if (draftModes.length > 0) setSelectedModes(draftModes);
                  setShowModeModal(false);
                }}
              >
                完成
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Chord Shape Multi-Select Modal (IMG_0817) */}
      {showShapeModal && (
        <div className="modal-backdrop" onClick={() => setShowShapeModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 400 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>選擇和弦指型</h3>
              <button className="btn btn-icon btn-sm" onClick={() => setShowShapeModal(false)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {CHORD_SHAPE_OPTIONS.map((opt) => {
                const checked = draftShapes.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    onClick={() =>
                      setDraftShapes((prev) =>
                        prev.includes(opt.id)
                          ? prev.length > 1
                            ? prev.filter((x) => x !== opt.id)
                            : prev
                          : [...prev, opt.id]
                      )
                    }
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '12px 14px',
                      borderRadius: 12,
                      background: '#192233',
                      border: `1.5px solid ${checked ? '#4A88F5' : 'var(--border-subtle)'}`,
                      color: 'var(--text-primary)',
                      fontSize: 15,
                      cursor: 'pointer',
                    }}
                  >
                    <span>{opt.label}</span>
                    <span
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 999,
                        background: checked ? '#2B6BF3' : 'transparent',
                        border: checked ? 'none' : '1.5px solid #556684',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {checked && <Check size={14} color="#FFFFFF" strokeWidth={2.8} />}
                    </span>
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
              <button className="btn" onClick={() => setShowShapeModal(false)}>
                取消
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  setSelectedShapes(draftShapes);
                  setShowShapeModal(false);
                }}
              >
                套用
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Chord Colors Modal (IMG_0818) */}
      {showColorModal && (
        <div className="modal-backdrop" onClick={() => setShowColorModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>選擇和弦色彩</h3>
              <button className="btn btn-icon btn-sm" onClick={() => setShowColorModal(false)}>
                <X size={16} />
              </button>
            </div>

            <div className="grid-2" style={{ marginBottom: 12 }}>
              <button className="btn btn-sm" onClick={() => setDraftColors(getAllColorQualities())}>
                全選
              </button>
              <button className="btn btn-sm" onClick={() => setDraftColors([])}>
                全部清除
              </button>
            </div>

            <div className="field-label">類別</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
              {CHORD_COLOR_CATEGORIES.map((cat) => {
                const count = cat.items.filter((it) => draftColors.includes(it.quality)).length;
                const active = activeColorCat === cat.id;
                return (
                  <button
                    key={cat.id}
                    onClick={() => setActiveColorCat(cat.id)}
                    style={{
                      padding: '6px 10px',
                      borderRadius: 10,
                      border: `1.5px solid ${active ? '#6BA3FF' : 'var(--border-subtle)'}`,
                      background: active ? 'rgba(43, 107, 243, 0.24)' : '#192233',
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                      fontSize: 12.5,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      minWidth: 74,
                    }}
                  >
                    <span style={{ fontWeight: 700 }}>{cat.label}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      {count}/{cat.items.length}
                    </span>
                  </button>
                );
              })}
            </div>

            {(() => {
              const cat =
                CHORD_COLOR_CATEGORIES.find((c) => c.id === activeColorCat) || CHORD_COLOR_CATEGORIES[0];
              const allInCatSelected = cat.items.every((it) => draftColors.includes(it.quality));
              return (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontSize: 13.5, fontWeight: 700 }}>{cat.label}</span>
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        const catQuals = cat.items.map((i) => i.quality);
                        if (allInCatSelected) {
                          setDraftColors((prev) => prev.filter((q) => !catQuals.includes(q)));
                        } else {
                          setDraftColors((prev) => Array.from(new Set([...prev, ...catQuals])));
                        }
                      }}
                    >
                      {allInCatSelected ? '取消整組' : '選擇整組'}
                    </button>
                  </div>
                  <div className="grid-3">
                    {cat.items.map((it) => {
                      const active = draftColors.includes(it.quality);
                      return (
                        <button
                          key={`${cat.id}-${it.quality}`}
                          onClick={() =>
                            setDraftColors((prev) =>
                              prev.includes(it.quality)
                                ? prev.filter((q) => q !== it.quality)
                                : [...prev, it.quality]
                            )
                          }
                          style={{
                            padding: '10px 6px',
                            borderRadius: 10,
                            border: `1.5px solid ${active ? '#6BA3FF' : 'var(--border-subtle)'}`,
                            background: active ? 'rgba(43, 107, 243, 0.24)' : '#192233',
                            color: 'var(--text-primary)',
                            cursor: 'pointer',
                            textAlign: 'center',
                          }}
                        >
                          <div style={{ fontSize: 14, fontWeight: 700 }}>{it.symbol}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>{it.zh}</div>
                        </button>
                      );
                    })}
                  </div>
                </>
              );
            })()}

            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 12 }}>
              {draftColors.length === 0 ? '僅基礎和弦' : `已選擇 ${draftColors.length} 種延伸色彩`}
            </div>
            <div className="grid-2" style={{ marginTop: 10 }}>
              <button className="btn" onClick={() => setShowColorModal(false)}>
                取消
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  setSelectedColors(draftColors);
                  setShowColorModal(false);
                }}
              >
                套用
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Strum Pattern Picker Modal (IMG_0822 & IMG_0823) */}
      {showStrumModal && (
        <div className="modal-backdrop" onClick={() => setShowStrumModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>
                刷弦節奏型 <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{timeSig}</span>
              </h3>
              <button className="btn btn-sm btn-primary" onClick={() => setShowStrumModal(false)}>
                完成
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => setShowCustomStrumCreator((v) => !v)}
              >
                <Plus size={14} /> 自訂刷弦
              </button>
              {customStrums.length > 0 && (
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setCustomStrums([]);
                    showToast('已清除自訂刷弦');
                  }}
                >
                  清除自訂
                </button>
              )}
            </div>

            {showCustomStrumCreator && (
              <div
                style={{
                  background: '#192233',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 12,
                  padding: 12,
                  marginBottom: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  點按每個節拍切換：<strong>D（下刷）→ U（上刷）→ -（休止）</strong>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 5 }}>
                  {customStrumSteps.map((st, idx) => (
                    <button
                      key={idx}
                      className={`btn btn-sm ${st !== '-' ? 'btn-outline-active' : ''}`}
                      style={{ padding: '6px 0', fontWeight: 700 }}
                      onClick={() =>
                        setCustomStrumSteps((prev) =>
                          prev.map((v, i) => (i === idx ? (v === 'D' ? 'U' : v === 'U' ? '-' : 'D') : v))
                        )
                      }
                    >
                      {st}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      previewStrumPattern({
                        id: 'preview',
                        label: '',
                        shortLabel: '',
                        steps: customStrumSteps,
                        timeSig,
                      })
                    }
                  >
                    <Play size={12} fill="currentColor" /> 試聽
                  </button>
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      const grouped = `${customStrumSteps[0]} ${customStrumSteps[1]} | ${customStrumSteps[2]} ${customStrumSteps[3]} | ${customStrumSteps[4]} ${customStrumSteps[5]} | ${customStrumSteps[6]} ${customStrumSteps[7]}`;
                      const newPat: StrumPattern = {
                        id: `custom-${Date.now()}`,
                        label: grouped,
                        shortLabel: customStrumSteps.filter((x) => x !== '-').join(' ') || '自訂刷弦',
                        steps: [...customStrumSteps],
                        timeSig,
                        custom: true,
                      };
                      setCustomStrums((prev) => [newPat, ...prev]);
                      setStrumPatternId(newPat.id);
                      setShowCustomStrumCreator(false);
                      showToast('已新增自訂刷弦');
                    }}
                  >
                    儲存刷弦
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '58vh', overflowY: 'auto' }}>
              {allStrumPatterns.map((pat) => {
                const selected = pat.id === activeStrumPattern.id;
                return (
                  <div
                    key={pat.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 10,
                      background: selected ? 'rgba(43, 107, 243, 0.22)' : '#192233',
                      border: `1px solid ${selected ? '#4A88F5' : 'var(--border-subtle)'}`,
                    }}
                  >
                    <button
                      className="btn btn-icon btn-sm"
                      title="試聽此刷弦型"
                      onClick={() => previewStrumPattern(pat)}
                    >
                      <Play size={12} fill="currentColor" />
                    </button>
                    <button
                      onClick={() => {
                        setStrumPatternId(pat.id);
                        setShowStrumModal(false);
                      }}
                      style={{
                        flex: 1,
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-primary)',
                        textAlign: 'left',
                        cursor: 'pointer',
                        fontSize: 13.5,
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        letterSpacing: 0.4,
                      }}
                    >
                      {pat.label}
                    </button>
                    {selected && <Check size={15} color="#7DB0FF" />}
                    {pat.custom && (
                      <button
                        className="btn btn-icon btn-sm"
                        onClick={() => setCustomStrums((prev) => prev.filter((c) => c.id !== pat.id))}
                        title="刪除自訂"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 5. Rhythm & Drum Kit Mixer Modal (IMG_0824) */}
      {showMixerModal && (
        <div className="modal-backdrop" onClick={() => setShowMixerModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 450 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <h3 style={{ margin: 0, fontSize: 18 }}>節奏</h3>
                <div style={{ display: 'flex', gap: 5 }}>
                  {Array.from({ length: beatsPerMeasure }).map((_, idx) => (
                    <span
                      key={idx}
                      style={{
                        width: 14,
                        height: 5,
                        borderRadius: 99,
                        background: isPlaying && activeBeat === idx ? '#4A90FF' : '#32415C',
                      }}
                    />
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className={`btn btn-sm ${isPlaying ? 'btn-primary' : 'btn-outline-active'}`}
                  onClick={() => setIsPlaying((p) => !p)}
                >
                  {isPlaying ? <Square size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                </button>
                <button className="btn btn-icon btn-sm" onClick={() => setShowMixerModal(false)}>
                  <X size={16} />
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '64px 1fr', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>節奏</span>
                <select
                  className="select-box"
                  value={rhythmStyle}
                  onChange={(e) => setRhythmStyle(e.target.value)}
                >
                  {RHYTHM_STYLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '64px 1fr 44px', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>吉他</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={guitarVol}
                  onChange={(e) => setGuitarVol(Number(e.target.value))}
                  className="slider"
                />
                <span style={{ fontSize: 13, textAlign: 'right' }}>{guitarVol}%</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '64px 1fr 44px', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>鼓組</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={drumVol}
                  onChange={(e) => setDrumVol(Number(e.target.value))}
                  className="slider"
                />
                <span style={{ fontSize: 13, textAlign: 'right' }}>{drumVol}%</span>
              </div>

              <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 15, fontWeight: 700 }}>鼓組</span>
                <button
                  className="btn btn-sm"
                  onClick={() => setDrumDensity({ ...DEFAULT_DRUM_DENSITY })}
                >
                  <RotateCcw size={13} /> 重設鼓組
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '76px 1fr', gap: 8, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                <span />
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0 4px' }}>
                  {DRUM_DENSITY_LABELS.map((lbl) => (
                    <span key={lbl}>{lbl}</span>
                  ))}
                </div>
              </div>

              {DRUM_PART_LIST.map((part) => (
                <div
                  key={part.key}
                  style={{ display: 'grid', gridTemplateColumns: '76px 1fr', alignItems: 'center', gap: 8 }}
                >
                  <span style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>{part.label}</span>
                  <input
                    type="range"
                    min={0}
                    max={3}
                    step={1}
                    value={drumDensity[part.key]}
                    onChange={(e) =>
                      setDrumDensity((prev) => ({ ...prev, [part.key]: Number(e.target.value) }))
                    }
                    className="slider"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 6. Chord Appearance Modal (IMG_0825) */}
      {showChordAppearanceModal && (
        <div className="modal-backdrop" onClick={() => setShowChordAppearanceModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>和弦外觀</h3>
              <button className="btn btn-icon btn-sm" onClick={() => setShowChordAppearanceModal(false)}>
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <div className="field-label">標籤</div>
                <div className="segmented">
                  {(
                    [
                      ['fingers', '手指'],
                      ['notes', '音名'],
                      ['intervals', '音程'],
                    ] as [DiagramLabelMode, string][]
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      className={`segmented-btn ${diagramLabelMode === val ? 'active-blue' : ''}`}
                      onClick={() => setDiagramLabelMode(val)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="field-label">色彩突顯</div>
                <div className="segmented">
                  {(
                    [
                      ['none', '無'],
                      ['root', '根音'],
                      ['triad', '三和弦'],
                      ['intervals', '音程'],
                    ] as [DiagramHighlightMode, string][]
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      className={`segmented-btn ${diagramHighlightMode === val ? 'active-blue' : ''}`}
                      onClick={() => setDiagramHighlightMode(val)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 6 }}>
                  音程以和弦根音為基準。
                </div>
              </div>

              <div>
                <div className="field-label">琴弦動畫</div>
                <div className="segmented">
                  {(
                    [
                      ['always', '一律開啟'],
                      ['audition', '僅試聽'],
                      ['off', '關閉'],
                    ] as [StringAnimMode, string][]
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      className={`segmented-btn ${stringAnimMode === val ? 'active-blue' : ''}`}
                      onClick={() => setStringAnimMode(val)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ height: 1, background: 'var(--border-subtle)' }} />

              <button
                className="btn"
                style={{ justifyContent: 'center', color: '#9CC1FF' }}
                onClick={handleShareProgressionImage}
              >
                <Share2 size={15} /> 分享進行圖片
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 7. Chord Picker Modal (IMG_0826) */}
      {editingSlotIdx !== null && (
        <div className="modal-backdrop" onClick={() => setEditingSlotIdx(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>選擇和弦</div>
                <h3 style={{ margin: 0, fontSize: 20 }}>{formatChordSymbol(pickerRoot, pickerQuality)}</h3>
              </div>
              <button className="btn btn-icon btn-sm" onClick={() => setEditingSlotIdx(null)}>
                <X size={16} />
              </button>
            </div>

            <div className="field-label">根音</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 6, marginBottom: 12 }}>
              {ROOT_GRID_BUTTONS.map((r) => {
                const active = pickerRoot === r.semitone;
                return (
                  <button
                    key={r.semitone}
                    onClick={() => setPickerRoot(r.semitone)}
                    style={{
                      padding: '8px 4px',
                      borderRadius: 10,
                      border: `1.5px solid ${active ? '#6BA3FF' : 'var(--border-subtle)'}`,
                      background: active ? 'rgba(43, 107, 243, 0.25)' : '#192233',
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      minHeight: 46,
                    }}
                  >
                    <span style={{ fontSize: 14, fontWeight: 700 }}>{r.top}</span>
                    {r.sub && <span style={{ fontSize: 10, color: 'var(--text-secondary)' }}>{r.sub}</span>}
                  </button>
                );
              })}
            </div>

            <div className="field-label">類別</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginBottom: 12 }}>
              {CHORD_PICKER_CATEGORIES.map((cat) => {
                const active = pickerCatId === cat.id;
                return (
                  <button
                    key={cat.id}
                    onClick={() => {
                      setPickerCatId(cat.id);
                      if (!cat.items.some((i) => i.quality === pickerQuality) && cat.items[0]) {
                        setPickerQuality(cat.items[0].quality);
                      }
                    }}
                    style={{
                      padding: '8px 4px',
                      borderRadius: 10,
                      border: `1.5px solid ${active ? '#6BA3FF' : 'var(--border-subtle)'}`,
                      background: active ? 'rgba(43, 107, 243, 0.24)' : '#192233',
                      color: 'var(--text-primary)',
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            <div className="field-label">和弦類型</div>
            <div className="grid-3" style={{ marginBottom: 14 }}>
              {(
                CHORD_PICKER_CATEGORIES.find((c) => c.id === pickerCatId)?.items ||
                CHORD_PICKER_CATEGORIES[0].items
              ).map((it) => {
                const active = pickerQuality === it.quality;
                return (
                  <button
                    key={it.quality}
                    onClick={() => setPickerQuality(it.quality)}
                    style={{
                      padding: '9px 6px',
                      borderRadius: 10,
                      border: `1.5px solid ${active ? '#6BA3FF' : 'var(--border-subtle)'}`,
                      background: active ? 'rgba(43, 107, 243, 0.24)' : '#192233',
                      color: 'var(--text-primary)',
                      fontSize: 13.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {it.symbol}
                  </button>
                );
              })}
            </div>

            <div className="grid-2">
              <button className="btn" onClick={() => setEditingSlotIdx(null)}>
                取消
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  setSlots((prev) =>
                    prev.map((s, i) =>
                      i === editingSlotIdx
                        ? { ...s, rootSemitone: pickerRoot, quality: pickerQuality, voicingIdx: 0 }
                        : s
                    )
                  );
                  setEditingSlotIdx(null);
                }}
              >
                套用
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 8. Scale Picker Modal (IMG_0827) */}
      {showScalePickerModal && (
        <div className="modal-backdrop" onClick={() => setShowScalePickerModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>選擇音階</div>
                <h3 style={{ margin: 0, fontSize: 18 }}>
                  {draftScaleAuto ? '自動 · ' : ''}
                  {semitoneToNote(draftScaleAuto ? activeKeySemitone : draftScaleRoot)}{' '}
                  {getScaleById(draftScaleId).shortName}
                </h3>
              </div>
              <button className="btn btn-icon btn-sm" onClick={() => setShowScalePickerModal(false)}>
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <span className="field-label" style={{ marginBottom: 0 }}>
                根音
              </span>
              <button
                className={`btn btn-sm ${draftScaleAuto ? 'btn-outline-active' : ''}`}
                onClick={() => setDraftScaleAuto((v) => !v)}
              >
                自動
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 6, marginBottom: 14 }}>
              {ROOT_GRID_BUTTONS.map((r) => {
                const active = !draftScaleAuto && draftScaleRoot === r.semitone;
                return (
                  <button
                    key={r.semitone}
                    onClick={() => {
                      setDraftScaleAuto(false);
                      setDraftScaleRoot(r.semitone);
                    }}
                    style={{
                      padding: '8px 4px',
                      borderRadius: 10,
                      border: `1.5px solid ${active ? '#6BA3FF' : 'var(--border-subtle)'}`,
                      background: active ? 'rgba(43, 107, 243, 0.25)' : '#192233',
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      minHeight: 44,
                    }}
                  >
                    <span style={{ fontSize: 14, fontWeight: 700 }}>{r.top}</span>
                    {r.sub && <span style={{ fontSize: 10, color: 'var(--text-secondary)' }}>{r.sub}</span>}
                  </button>
                );
              })}
            </div>

            <div className="field-label">音階 / 調式</div>
            <div className="grid-2" style={{ maxHeight: '38vh', overflowY: 'auto', marginBottom: 12 }}>
              {SCALES.map((sc) => {
                const active = draftScaleId === sc.id;
                return (
                  <button
                    key={sc.id}
                    onClick={() => setDraftScaleId(sc.id)}
                    style={{
                      padding: '10px 8px',
                      borderRadius: 10,
                      border: `1.5px solid ${active ? '#6BA3FF' : 'var(--border-subtle)'}`,
                      background: active ? 'rgba(43, 107, 243, 0.24)' : '#192233',
                      color: 'var(--text-primary)',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {sc.name}
                  </button>
                );
              })}
            </div>

            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 10 }}>
              變更顯示的音階和參考和弦。
            </div>
            <div className="grid-2">
              <button className="btn" onClick={() => setShowScalePickerModal(false)}>
                取消
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  setScaleAutoRoot(draftScaleAuto);
                  setManualScaleRoot(draftScaleRoot);
                  setSelectedScaleId(draftScaleId);
                  setShowScalePickerModal(false);
                }}
              >
                套用
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 9. Scale Appearance Modal (IMG_0828 + IMG_0829 merged) */}
      {showScaleAppearanceModal && (
        <div className="modal-backdrop" onClick={() => setShowScaleAppearanceModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 430 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>音階外觀</h3>
              <button className="btn btn-icon btn-sm" onClick={() => setShowScaleAppearanceModal(false)}>
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxHeight: '72vh', overflowY: 'auto' }}>
              {/* 音符特效 */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>音符特效</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>播放音階指型時顯示。</div>
                </div>
                <select
                  className="select-box"
                  style={{ width: 110 }}
                  value={scaleAppearance.noteEffect}
                  onChange={(e) =>
                    setScaleAppearance((prev) => ({
                      ...prev,
                      noteEffect: e.target.value as NoteEffectStyle,
                    }))
                  }
                >
                  <option value="classic">經典</option>
                  <option value="glow">光暈</option>
                  <option value="pulse">脈衝</option>
                </select>
              </div>

              {/* 和弦輪廓 */}
              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>和弦輪廓</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    在音階圖上顯示所演奏和弦的指型。
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={scaleAppearance.chordOutline}
                  onChange={(e) =>
                    setScaleAppearance((prev) => ({ ...prev, chordOutline: e.target.checked }))
                  }
                />
              </label>

              {/* 音階指型輪廓 */}
              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>音階指型輪廓</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    保持所有音符可見，並在支援的音階上顯示所選指型的輪廓。
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={scaleAppearance.scaleShapeOutline}
                  onChange={(e) =>
                    setScaleAppearance((prev) => ({ ...prev, scaleShapeOutline: e.target.checked }))
                  }
                />
              </label>

              <div style={{ height: 1, background: 'var(--border-subtle)' }} />

              {/* 標籤 */}
              <div>
                <div className="field-label">標籤</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {(
                    [
                      ['intervals', '音程', '音階級數（例如：1、b3、5）。'],
                      ['notes', '音名', '音名（例如：A、C、E）。'],
                    ] as const
                  ).map(([mode, title, desc]) => {
                    const active = scaleAppearance.labelMode === mode;
                    return (
                      <button
                        key={mode}
                        onClick={() => setScaleAppearance((prev) => ({ ...prev, labelMode: mode }))}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          padding: '10px 12px',
                          borderRadius: 10,
                          border: `1.5px solid ${active ? '#6BA3FF' : 'var(--border-subtle)'}`,
                          background: active ? 'rgba(43, 107, 243, 0.18)' : '#192233',
                          color: 'var(--text-primary)',
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        <span style={{ width: 16 }}>{active && <Check size={15} color="#7DB0FF" />}</span>
                        <div>
                          <div style={{ fontSize: 14, fontWeight: 700 }}>{title}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 音符顏色 */}
              <div>
                <div className="field-label">音符顏色</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {(
                    [
                      ['default', '預設', '原始音階顏色。', ['#EF6A5B']],
                      ['triad', '突顯三和弦音', '突顯根音、三音和五音。', ['#EF6A5B', '#34C77B', '#F5A623']],
                      ['modal', '調式特徵音', '突顯適用調式的特徵音。', ['#B07CFF']],
                      [
                        'triad-modal',
                        '三和弦 + 調式',
                        '突顯三和弦音與調式特徵音。',
                        ['#EF6A5B', '#34C77B', '#F5A623', '#B07CFF'],
                      ],
                    ] as [ScaleColorMode, string, string, string[]][]
                  ).map(([mode, title, desc, dots]) => {
                    const active = scaleAppearance.colorMode === mode;
                    return (
                      <button
                        key={mode}
                        onClick={() => setScaleAppearance((prev) => ({ ...prev, colorMode: mode }))}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '10px 12px',
                          borderRadius: 10,
                          border: `1.5px solid ${active ? '#6BA3FF' : 'var(--border-subtle)'}`,
                          background: active ? 'rgba(43, 107, 243, 0.18)' : '#192233',
                          color: 'var(--text-primary)',
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span style={{ width: 16 }}>{active && <Check size={15} color="#7DB0FF" />}</span>
                          <div>
                            <div style={{ fontSize: 14, fontWeight: 700 }}>{title}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{desc}</div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 4 }}>
                          {dots.map((c, idx) => (
                            <span
                              key={idx}
                              style={{ width: 10, height: 10, borderRadius: 999, background: c }}
                            />
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>設定會保留到下次使用。</div>
            </div>
          </div>
        </div>
      )}

      {/* 10. Save Favorite Modal with custom name */}
      {showSaveModal && (
        <div className="modal-backdrop" onClick={() => setShowSaveModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>收藏和弦進行</h3>
              <button className="btn btn-icon btn-sm" onClick={() => setShowSaveModal(false)}>
                <X size={16} />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const finalName = saveNameInput.trim() || activeTitle;
                const savedSlots: SavedProgressionSlot[] = slots.map((s) => {
                  const voicings = getChordVoicings(s.rootSemitone, s.quality, selectedShapes);
                  const safeIdx =
                    voicings.length > 0
                      ? ((s.voicingIdx % voicings.length) + voicings.length) % voicings.length
                      : 0;
                  const v = voicings[safeIdx];
                  return {
                    ...s,
                    voicingIdx: safeIdx,
                    voicingName: v?.name,
                    voicingFrets: v?.frets ? [...v.frets] : undefined,
                    voicingBaseFret: v?.baseFret,
                  };
                });
                const summary = savedSlots
                  .map((s) => formatChordSymbol(s.rootSemitone, s.quality))
                  .join(' - ');
                setActiveTitle(finalName);
                onSaveFavorite(finalName, `${summary} (${bpm} BPM)`, {
                  kind: 'progression',
                  activeTitle: finalName,
                  activeKeySemitone,
                  chordCount: savedSlots.length,
                  slots: savedSlots,
                  bpm,
                  timeSig,
                  rhythmStyle,
                  guitarTone,
                  strumPatternId,
                  selectedShapes,
                  selectedColors,
                  selectedScaleId,
                  drumDensity,
                });
                setShowSaveModal(false);
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div>
                <div className="field-label">收藏名稱（預設為自動產生，可自行修改）</div>
                <input
                  type="text"
                  className="select-box"
                  style={{ width: '100%' }}
                  value={saveNameInput}
                  onChange={(e) => setSaveNameInput(e.target.value)}
                  placeholder={activeTitle}
                  autoFocus
                  onFocus={(e) => e.target.select()}
                />
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                將儲存 <strong>{slots.length} 個和弦</strong>與目前每個和弦的把位（
                {slots.map((s) => formatChordSymbol(s.rootSemitone, s.quality)).join(' - ')} · {bpm} BPM）
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn" onClick={() => setShowSaveModal(false)}>
                  取消
                </button>
                <button type="submit" className="btn btn-primary">
                  <Star size={14} fill="currentColor" /> 確認收藏
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 11. Zoomed Chord Diagram Modal */}
      {zoomedSlotIdx !== null && slots[zoomedSlotIdx] && (() => {
        const slot = slots[zoomedSlotIdx];
        const voicings = getChordVoicings(slot.rootSemitone, slot.quality, selectedShapes);
        const voicing = voicings[slot.voicingIdx % voicings.length];
        return (
          <div className="modal-backdrop" onClick={() => setZoomedSlotIdx(null)}>
            <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ textAlign: 'center', maxWidth: 360 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{voicing.name}</span>
                <button className="btn btn-icon btn-sm" onClick={() => setZoomedSlotIdx(null)}>
                  <X size={16} />
                </button>
              </div>
              <h2 style={{ margin: '0 0 8px', fontSize: 26 }}>
                {formatChordSymbol(slot.rootSemitone, slot.quality)}
              </h2>
              <ChordDiagram
                voicing={voicing}
                rootSemitone={slot.rootSemitone}
                labelMode={diagramLabelMode}
                highlightMode={diagramHighlightMode}
              />
              <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 14 }}>
                <button
                  className="btn btn-primary"
                  onClick={() => audioEngine.strumChord(voicingToMidiNotes(voicing), guitarTone)}
                >
                  <Play size={14} fill="currentColor" /> 試聽和弦
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
};
