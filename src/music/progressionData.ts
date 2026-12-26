import { ChordQuality } from './theory';
import { ChordShapeType } from './chords';
import { GuitarTone } from '../audio/audioEngine';

export interface KeyOption {
  label: string;
  semitone: number | null; // null = 全部
}

// Matches IMG_0814
export const KEY_OPTIONS: KeyOption[] = [
  { label: '全部', semitone: null },
  { label: 'A', semitone: 9 },
  { label: 'Ab/G#', semitone: 8 },
  { label: 'B', semitone: 11 },
  { label: 'Bb/A#', semitone: 10 },
  { label: 'C', semitone: 0 },
  { label: 'D', semitone: 2 },
  { label: 'Db/C#', semitone: 1 },
  { label: 'E', semitone: 4 },
  { label: 'Eb/D#', semitone: 3 },
  { label: 'F', semitone: 5 },
  { label: 'F#/Gb', semitone: 6 },
  { label: 'G', semitone: 7 },
];

// Matches IMG_0815
export interface ModeOption {
  id: string;
  label: string;
  scaleId: string;
  isMinorLike: boolean;
}

export const MODE_OPTIONS: ModeOption[] = [
  { id: 'major', label: '伊奧尼亞（大調）', scaleId: 'major', isMinorLike: false },
  { id: 'dorian', label: '多利亞', scaleId: 'dorian', isMinorLike: true },
  { id: 'phrygian', label: '弗里几亞', scaleId: 'phrygian', isMinorLike: true },
  { id: 'lydian', label: '利底亞', scaleId: 'lydian', isMinorLike: false },
  { id: 'mixolydian', label: '混合利底亞', scaleId: 'mixolydian', isMinorLike: false },
  { id: 'minor', label: '愛奧尼亞（小調）', scaleId: 'minor', isMinorLike: true },
  { id: 'locrian', label: '洛克里亞', scaleId: 'locrian', isMinorLike: true },
  { id: 'major-blues', label: '藍調（大調）', scaleId: 'major-blues', isMinorLike: false },
  { id: 'minor-blues', label: '藍調（小調）', scaleId: 'minor-blues', isMinorLike: true },
  { id: 'harmonic-minor', label: '和聲小調', scaleId: 'harmonic-minor', isMinorLike: true },
  { id: 'melodic-minor', label: '旋律小調（爵士）', scaleId: 'melodic-minor', isMinorLike: true },
];

// Matches IMG_0816 (all unlocked)
export interface ProgressionPreset {
  style: string;
  modeId: string;
  scaleId: string;
  slots: { degree: string; offset: number; quality: ChordQuality }[];
}

export const STYLE_LIST = [
  '全部',
  '歡快',
  '憂傷',
  '深色',
  '金屬',
  '藍調',
  '爵士',
  '夢幻',
  '懷舊',
  '振奮',
  '電影感',
  '獨立',
] as const;

export const STYLE_PRESETS: Record<string, ProgressionPreset[]> = {
  歡快: [
    {
      style: '歡快',
      modeId: 'major',
      scaleId: 'major',
      slots: [
        { degree: 'I', offset: 0, quality: 'maj' },
        { degree: 'V', offset: 7, quality: 'maj' },
        { degree: 'vi', offset: 9, quality: 'min' },
        { degree: 'IV', offset: 5, quality: 'maj' },
      ],
    },
    {
      style: '歡快',
      modeId: 'major',
      scaleId: 'major',
      slots: [
        { degree: 'I', offset: 0, quality: 'maj' },
        { degree: 'IV', offset: 5, quality: 'maj' },
        { degree: 'V', offset: 7, quality: 'maj' },
        { degree: 'IV', offset: 5, quality: 'maj' },
      ],
    },
  ],
  憂傷: [
    {
      style: '憂傷',
      modeId: 'minor',
      scaleId: 'minor',
      slots: [
        { degree: 'i', offset: 0, quality: 'min' },
        { degree: 'VI', offset: 8, quality: 'maj' },
        { degree: 'III', offset: 3, quality: 'maj' },
        { degree: 'VII', offset: 10, quality: 'maj' },
      ],
    },
    {
      style: '憂傷',
      modeId: 'minor',
      scaleId: 'minor',
      slots: [
        { degree: 'i', offset: 0, quality: 'min' },
        { degree: 'iv', offset: 5, quality: 'min' },
        { degree: 'VI', offset: 8, quality: 'maj' },
        { degree: 'V', offset: 7, quality: 'maj' },
      ],
    },
  ],
  深色: [
    {
      style: '深色',
      modeId: 'phrygian',
      scaleId: 'phrygian',
      slots: [
        { degree: 'i', offset: 0, quality: 'min' },
        { degree: 'bII', offset: 1, quality: 'maj' },
        { degree: 'bvii', offset: 10, quality: 'min' },
        { degree: 'i', offset: 0, quality: 'min' },
      ],
    },
    {
      style: '深色',
      modeId: 'harmonic-minor',
      scaleId: 'harmonic-minor',
      slots: [
        { degree: 'i', offset: 0, quality: 'min' },
        { degree: 'bVI', offset: 8, quality: 'maj' },
        { degree: 'ii°', offset: 2, quality: 'dim' },
        { degree: 'V7', offset: 7, quality: '7' },
      ],
    },
  ],
  金屬: [
    {
      style: '金屬',
      modeId: 'phrygian',
      scaleId: 'phrygian',
      slots: [
        { degree: 'i5', offset: 0, quality: '5' },
        { degree: 'bII5', offset: 1, quality: '5' },
        { degree: 'bVI5', offset: 8, quality: '5' },
        { degree: 'bVII5', offset: 10, quality: '5' },
      ],
    },
    {
      style: '金屬',
      modeId: 'minor',
      scaleId: 'minor',
      slots: [
        { degree: 'i5', offset: 0, quality: '5' },
        { degree: 'bVI5', offset: 8, quality: '5' },
        { degree: 'bVII5', offset: 10, quality: '5' },
        { degree: 'i5', offset: 0, quality: '5' },
      ],
    },
  ],
  藍調: [
    {
      style: '藍調',
      modeId: 'minor-blues',
      scaleId: 'minor-blues',
      slots: [
        { degree: 'i', offset: 0, quality: 'min' },
        { degree: 'iv', offset: 5, quality: 'min' },
        { degree: 'V', offset: 7, quality: 'maj' },
        { degree: 'i', offset: 0, quality: 'min' },
      ],
    },
    {
      style: '藍調',
      modeId: 'major-blues',
      scaleId: 'major-blues',
      slots: [
        { degree: 'I7', offset: 0, quality: '7' },
        { degree: 'IV7', offset: 5, quality: '7' },
        { degree: 'I7', offset: 0, quality: '7' },
        { degree: 'V7', offset: 7, quality: '7' },
      ],
    },
  ],
  爵士: [
    {
      style: '爵士',
      modeId: 'major',
      scaleId: 'major',
      slots: [
        { degree: 'ii7', offset: 2, quality: 'min7' },
        { degree: 'V7', offset: 7, quality: '7' },
        { degree: 'Imaj7', offset: 0, quality: 'maj7' },
        { degree: 'vi7', offset: 9, quality: 'min7' },
      ],
    },
    {
      style: '爵士',
      modeId: 'dorian',
      scaleId: 'dorian',
      slots: [
        { degree: 'i7', offset: 0, quality: 'min7' },
        { degree: 'IV9', offset: 5, quality: '9' },
        { degree: 'i9', offset: 0, quality: 'min9' },
        { degree: 'V13', offset: 7, quality: '13' },
      ],
    },
  ],
  夢幻: [
    {
      style: '夢幻',
      modeId: 'lydian',
      scaleId: 'lydian',
      slots: [
        { degree: 'Imaj7', offset: 0, quality: 'maj7' },
        { degree: 'II', offset: 2, quality: 'maj' },
        { degree: 'vii', offset: 11, quality: 'min' },
        { degree: 'Imaj7', offset: 0, quality: 'maj7' },
      ],
    },
  ],
  懷舊: [
    {
      style: '懷舊',
      modeId: 'major',
      scaleId: 'major',
      slots: [
        { degree: 'I', offset: 0, quality: 'maj' },
        { degree: 'vi', offset: 9, quality: 'min' },
        { degree: 'IV', offset: 5, quality: 'maj' },
        { degree: 'V', offset: 7, quality: 'maj' },
      ],
    },
  ],
  振奮: [
    {
      style: '振奮',
      modeId: 'mixolydian',
      scaleId: 'mixolydian',
      slots: [
        { degree: 'I', offset: 0, quality: 'maj' },
        { degree: 'bVII', offset: 10, quality: 'maj' },
        { degree: 'IV', offset: 5, quality: 'maj' },
        { degree: 'I', offset: 0, quality: 'maj' },
      ],
    },
  ],
  電影感: [
    {
      style: '電影感',
      modeId: 'minor',
      scaleId: 'minor',
      slots: [
        { degree: 'i', offset: 0, quality: 'min' },
        { degree: 'bVI', offset: 8, quality: 'maj7' },
        { degree: 'bIII', offset: 3, quality: 'maj' },
        { degree: 'bVII', offset: 10, quality: 'sus2' },
      ],
    },
  ],
  獨立: [
    {
      style: '獨立',
      modeId: 'major',
      scaleId: 'major',
      slots: [
        { degree: 'Imaj7', offset: 0, quality: 'maj7' },
        { degree: 'iii7', offset: 4, quality: 'min7' },
        { degree: 'IVmaj7', offset: 5, quality: 'maj7' },
        { degree: 'iv', offset: 5, quality: 'min' },
      ],
    },
  ],
};

// Matches IMG_0817
export const CHORD_SHAPE_OPTIONS: { id: ChordShapeType; label: string }[] = [
  { id: 'open', label: '開放和弦' },
  { id: 'barre', label: '橫按' },
  { id: 'triad', label: '三和弦' },
  { id: 'power', label: '強力和弦' },
];

// Matches IMG_0818 & IMG_0826
export interface ChordColorCategory {
  id: string;
  label: string;
  items: { quality: ChordQuality; symbol: string; zh: string }[];
}

export const CHORD_COLOR_CATEGORIES: ChordColorCategory[] = [
  {
    id: 'sevenths',
    label: '七和弦',
    items: [
      { quality: '7', symbol: '7', zh: '屬七和弦' },
      { quality: 'maj7', symbol: 'maj7', zh: '大 7' },
      { quality: 'min7', symbol: 'm7', zh: '小 7' },
      { quality: 'm7b5', symbol: 'm7♭5', zh: '半減' },
      { quality: 'dim7', symbol: 'dim7', zh: '減七和弦' },
      { quality: 'mmaj7', symbol: 'm(maj7)', zh: '小大 7' },
      { quality: 'augmaj7', symbol: 'aug(maj7)', zh: '增大 7' },
      { quality: '7sus4', symbol: '7sus4', zh: '屬 7 掛 4' },
      { quality: 'maj7sharp11', symbol: 'maj7#11', zh: '大 7 升 11' },
    ],
  },
  {
    id: 'sus-add',
    label: 'Sus/add',
    items: [
      { quality: 'sus2', symbol: 'sus2', zh: '掛 2' },
      { quality: 'sus4', symbol: 'sus4', zh: '掛 4' },
      { quality: 'add9', symbol: 'add9', zh: '加 9' },
      { quality: 'madd9', symbol: 'madd9', zh: '小加 9' },
      { quality: '7sus4', symbol: '7sus4', zh: '屬 7 掛 4' },
    ],
  },
  {
    id: 'sixths',
    label: '六和弦',
    items: [
      { quality: '6', symbol: '6', zh: '大 6' },
      { quality: 'min6', symbol: 'm6', zh: '小 6' },
      { quality: '69', symbol: '6/9', zh: '六九和弦' },
    ],
  },
  {
    id: 'ninths',
    label: '九和弦',
    items: [
      { quality: '9', symbol: '9', zh: '屬 9' },
      { quality: 'maj9', symbol: 'maj9', zh: '大 9' },
      { quality: 'min9', symbol: 'm9', zh: '小 9' },
    ],
  },
  {
    id: 'elevenths',
    label: '十一和弦',
    items: [
      { quality: '11', symbol: '11', zh: '屬 11' },
      { quality: 'maj11', symbol: 'maj11', zh: '大 11' },
      { quality: 'min11', symbol: 'm11', zh: '小 11' },
    ],
  },
  {
    id: 'thirteenths',
    label: '十三和弦',
    items: [
      { quality: '13', symbol: '13', zh: '屬 13' },
      { quality: 'maj13', symbol: 'maj13', zh: '大 13' },
      { quality: 'min13', symbol: 'm13', zh: '小 13' },
    ],
  },
  {
    id: 'dim-aug',
    label: '減 / 增',
    items: [
      { quality: 'm7b5', symbol: 'm7♭5', zh: '半減' },
      { quality: 'dim7', symbol: 'dim7', zh: '減七' },
      { quality: 'augmaj7', symbol: 'aug(maj7)', zh: '增大 7' },
      { quality: 'dim', symbol: 'dim', zh: '減三和弦' },
      { quality: 'aug', symbol: 'aug', zh: '增三和弦' },
    ],
  },
];

// Matches IMG_0826 (Chord Picker categories includes 基礎)
export const CHORD_PICKER_CATEGORIES: ChordColorCategory[] = [
  {
    id: 'basic',
    label: '基礎',
    items: [
      { quality: 'maj', symbol: 'maj', zh: '大三和弦' },
      { quality: 'min', symbol: 'm', zh: '小三和弦' },
      { quality: '5', symbol: '5', zh: '強力和弦' },
    ],
  },
  ...CHORD_COLOR_CATEGORIES,
];

// Matches IMG_0820 (all unlocked)
export const RHYTHM_STYLES = [
  '節拍器',
  '原聲 Pop',
  'Rock',
  '動感搖滾',
  '半拍感',
  '輕放克',
  '緊湊放克',
  '爵士搖擺',
  '邦哥鼓',
  'Shuffle',
  '半拍感 Shuffle',
  'Bossa Nova',
] as const;

// Matches IMG_0821 (all unlocked)
export const GUITAR_TONE_OPTIONS: { id: GuitarTone; label: string }[] = [
  { id: 'acoustic', label: '原聲' },
  { id: 'acoustic-arp', label: '原聲 琶音' },
  { id: '12string', label: '12弦' },
  { id: '12string-arp', label: '12弦 琶音' },
  { id: 'electric', label: '電吉他' },
  { id: 'electric-arp', label: '電吉他 琶音' },
  { id: 'overdrive', label: 'Overdrive' },
  { id: 'overdrive-arp', label: 'Overdrive 琶音' },
  { id: 'crunch', label: 'Crunch' },
  { id: 'crunch-arp', label: 'Crunch 琶音' },
  { id: 'highgain', label: 'High Gain' },
  { id: 'highgain-arp', label: 'High Gain 琶音' },
];

// Matches IMG_0822 & IMG_0823
export interface StrumPattern {
  id: string;
  label: string;
  shortLabel: string;
  steps: ('D' | 'U' | '-')[]; // 8 steps (8th notes) or 16 steps (16th notes) or 6/12 steps
  timeSig: '4/4' | '3/4' | '6/8';
  custom?: boolean;
}

export const PRESET_STRUM_PATTERNS: StrumPattern[] = [
  { id: 'p-4-1', label: 'D - | D - | D - | D -', shortLabel: 'D D D D', steps: ['D', '-', 'D', '-', 'D', '-', 'D', '-'], timeSig: '4/4' },
  { id: 'p-4-2', label: 'D U | D U | D U | D U', shortLabel: 'D U D U D U D U', steps: ['D', 'U', 'D', 'U', 'D', 'U', 'D', 'U'], timeSig: '4/4' },
  { id: 'p-4-3', label: 'D - | D U | - U | D U', shortLabel: 'D D U U D U', steps: ['D', '-', 'D', 'U', '-', 'U', 'D', 'U'], timeSig: '4/4' },
  { id: 'p-4-4', label: '- U | - U | - U | - U', shortLabel: 'U U U U', steps: ['-', 'U', '-', 'U', '-', 'U', '-', 'U'], timeSig: '4/4' },
  { id: 'p-4-5', label: 'D - | - U | D - | - U', shortLabel: 'D U D U', steps: ['D', '-', '-', 'U', 'D', '-', '-', 'U'], timeSig: '4/4' },
  {
    id: 'p-4-6',
    label: 'D - - U | - - D - | D - - U | - - D -',
    shortLabel: '16分 切分 A',
    steps: ['D', '-', '-', 'U', '-', '-', 'D', '-', 'D', '-', '-', 'U', '-', '-', 'D', '-'],
    timeSig: '4/4',
  },
  {
    id: 'p-4-7',
    label: 'D - - U | D - - U | - - D - | D - U -',
    shortLabel: '16分 切分 B',
    steps: ['D', '-', '-', 'U', 'D', '-', '-', 'U', '-', '-', 'D', '-', 'D', '-', 'U', '-'],
    timeSig: '4/4',
  },
  { id: 'p-4-8', label: 'D - | - - | D - | - -', shortLabel: 'D - D -', steps: ['D', '-', '-', '-', 'D', '-', '-', '-'], timeSig: '4/4' },
  { id: 'p-4-9', label: 'D D | D D | D D | D D', shortLabel: 'D D D D D D D D', steps: ['D', 'D', 'D', 'D', 'D', 'D', 'D', 'D'], timeSig: '4/4' },
  { id: 'p-4-10', label: 'D - | D U | D - | D U', shortLabel: 'D D U D D U', steps: ['D', '-', 'D', 'U', 'D', '-', 'D', 'U'], timeSig: '4/4' },
  { id: 'p-4-11', label: '- - | D - | - - | D -', shortLabel: '反拍 D - D', steps: ['-', '-', 'D', '-', '-', '-', 'D', '-'], timeSig: '4/4' },
  {
    id: 'p-4-12',
    label: 'D - - U | - - D U | - - D - | D - - U',
    shortLabel: '16分 切分 C',
    steps: ['D', '-', '-', 'U', '-', '-', 'D', 'U', '-', '-', 'D', '-', 'D', '-', '-', 'U'],
    timeSig: '4/4',
  },
  {
    id: 'p-4-13',
    label: 'D - - | - - U | D - - | - - U',
    shortLabel: '三連 Shuffle',
    steps: ['D', '-', '-', '-', '-', 'U', 'D', '-', '-', '-', '-', 'U'],
    timeSig: '4/4',
  },
  { id: 'p-4-14', label: 'D - | - U | - D | - U', shortLabel: 'D U D U (切分)', steps: ['D', '-', '-', 'U', '-', 'D', '-', 'U'], timeSig: '4/4' },
  // 3/4 presets
  { id: 'p-3-1', label: 'D - | D U | D U', shortLabel: 'D D U D U (3/4)', steps: ['D', '-', 'D', 'U', 'D', 'U'], timeSig: '3/4' },
  { id: 'p-3-2', label: 'D - | D - | D -', shortLabel: 'D D D (3/4)', steps: ['D', '-', 'D', '-', 'D', '-'], timeSig: '3/4' },
  // 6/8 presets
  { id: 'p-6-1', label: 'D - - | D - U | D - - | D - U', shortLabel: '6/8 民謠', steps: ['D', '-', '-', 'D', '-', 'U', 'D', '-', '-', 'D', '-', 'U'], timeSig: '6/8' },
];

// Matches IMG_0824 Drum Kit density (0=關閉, 1=輕簡, 2=標準, 3=密集)
export interface DrumKitDensity {
  kick: number;
  snare: number;
  hihat: number;
  tom: number;
  tambourine: number;
  bongo: number;
  fill: number;
}

export const DEFAULT_DRUM_DENSITY: DrumKitDensity = {
  kick: 2,
  snare: 2,
  hihat: 2,
  tom: 0,
  tambourine: 0,
  bongo: 0,
  fill: 0,
};

export const DRUM_DENSITY_LABELS = ['關閉', '輕簡', '標準', '密集'] as const;

export const DRUM_PART_LIST: { key: keyof DrumKitDensity; label: string }[] = [
  { key: 'kick', label: '大鼓' },
  { key: 'snare', label: '小鼓' },
  { key: 'hihat', label: 'Hi-hat' },
  { key: 'tom', label: 'Tom' },
  { key: 'tambourine', label: '鈴鼓' },
  { key: 'bongo', label: '手鼓' },
  { key: 'fill', label: '過門' },
];

export type NoteEffectStyle = 'classic' | 'glow' | 'pulse';
export type ScaleColorMode = 'default' | 'triad' | 'modal' | 'triad-modal';
export type StringAnimMode = 'always' | 'audition' | 'off';
