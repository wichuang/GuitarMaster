import {
  ChordQuality,
  STANDARD_TUNING_MIDI,
  formatChordSymbol,
  semitoneToNote,
  CagedLetter,
} from './theory';

export interface ChordVoicing {
  id: string;
  name: string; // e.g., "開放和弦 Em", "A 指型橫按", "E 指型橫按"
  shapeType: 'open' | 'barre' | 'triad';
  cagedShape?: CagedLetter;
  // 6 strings from low E (index 0) to high e (index 5). -1 = muted (x), 0 = open (o), >0 = fret number
  frets: [number, number, number, number, number, number];
  // finger numbers 0 = open/none, 1..4 = finger
  fingers: [number, number, number, number, number, number];
  barre?: { fret: number; fromString: number; toString: number; finger: number }; // string index 0..5
  baseFret: number; // first fret displayed in diagram (1 for open chords)
}

interface MovableTemplate {
  name: string;
  cagedShape: CagedLetter;
  rootString: number; // 0 = low E, 1 = A, 2 = D
  baseRootSemitone: number; // open string semitone + root offset when baseFret = 0
  relFrets: [number, number, number, number, number, number]; // -1 = muted, >=0 = offset from shift
  fingers: [number, number, number, number, number, number];
  barre?: { relFret: number; fromString: number; toString: number; finger: number };
}

// Open chord templates for common roots (semitone 0..11)
const OPEN_VOICINGS: Record<string, ChordVoicing[]> = {
  '0-maj': [
    {
      id: 'open-C',
      name: '開放和弦 C',
      shapeType: 'open',
      cagedShape: 'C',
      frets: [-1, 3, 2, 0, 1, 0],
      fingers: [0, 3, 2, 0, 1, 0],
      baseFret: 1,
    },
  ],
  '0-maj7': [
    {
      id: 'open-Cmaj7',
      name: '開放和弦 Cmaj7',
      shapeType: 'open',
      cagedShape: 'C',
      frets: [-1, 3, 2, 0, 0, 0],
      fingers: [0, 3, 2, 0, 0, 0],
      baseFret: 1,
    },
  ],
  '0-7': [
    {
      id: 'open-C7',
      name: '開放和弦 C7',
      shapeType: 'open',
      cagedShape: 'C',
      frets: [-1, 3, 2, 3, 1, 0],
      fingers: [0, 3, 2, 4, 1, 0],
      baseFret: 1,
    },
  ],
  '0-add9': [
    {
      id: 'open-Cadd9',
      name: '開放和弦 Cadd9',
      shapeType: 'open',
      cagedShape: 'C',
      frets: [-1, 3, 2, 0, 3, 0],
      fingers: [0, 2, 1, 0, 3, 0],
      baseFret: 1,
    },
  ],
  '2-maj': [
    {
      id: 'open-D',
      name: '開放和弦 D',
      shapeType: 'open',
      cagedShape: 'D',
      frets: [-1, -1, 0, 2, 3, 2],
      fingers: [0, 0, 0, 1, 3, 2],
      baseFret: 1,
    },
  ],
  '2-min': [
    {
      id: 'open-Dm',
      name: '開放和弦 Dm',
      shapeType: 'open',
      cagedShape: 'D',
      frets: [-1, -1, 0, 2, 3, 1],
      fingers: [0, 0, 0, 2, 3, 1],
      baseFret: 1,
    },
  ],
  '2-7': [
    {
      id: 'open-D7',
      name: '開放和弦 D7',
      shapeType: 'open',
      cagedShape: 'D',
      frets: [-1, -1, 0, 2, 1, 2],
      fingers: [0, 0, 0, 2, 1, 3],
      baseFret: 1,
    },
  ],
  '2-min7': [
    {
      id: 'open-Dm7',
      name: '開放和弦 Dm7',
      shapeType: 'open',
      cagedShape: 'D',
      frets: [-1, -1, 0, 2, 1, 1],
      fingers: [0, 0, 0, 2, 1, 1],
      barre: { fret: 1, fromString: 4, toString: 5, finger: 1 },
      baseFret: 1,
    },
  ],
  '2-maj7': [
    {
      id: 'open-Dmaj7',
      name: '開放和弦 Dmaj7',
      shapeType: 'open',
      cagedShape: 'D',
      frets: [-1, -1, 0, 2, 2, 2],
      fingers: [0, 0, 0, 1, 1, 1],
      barre: { fret: 2, fromString: 3, toString: 5, finger: 1 },
      baseFret: 1,
    },
  ],
  '4-maj': [
    {
      id: 'open-E',
      name: '開放和弦 E',
      shapeType: 'open',
      cagedShape: 'E',
      frets: [0, 2, 2, 1, 0, 0],
      fingers: [0, 2, 3, 1, 0, 0],
      baseFret: 1,
    },
  ],
  '4-min': [
    {
      id: 'open-Em',
      name: '開放和弦 Em',
      shapeType: 'open',
      cagedShape: 'E',
      frets: [0, 2, 2, 0, 0, 0],
      fingers: [0, 2, 3, 0, 0, 0],
      baseFret: 1,
    },
  ],
  '4-7': [
    {
      id: 'open-E7',
      name: '開放和弦 E7',
      shapeType: 'open',
      cagedShape: 'E',
      frets: [0, 2, 0, 1, 0, 0],
      fingers: [0, 2, 0, 1, 0, 0],
      baseFret: 1,
    },
  ],
  '4-min7': [
    {
      id: 'open-Em7',
      name: '開放和弦 Em7',
      shapeType: 'open',
      cagedShape: 'E',
      frets: [0, 2, 2, 0, 3, 0],
      fingers: [0, 1, 2, 0, 3, 0],
      baseFret: 1,
    },
  ],
  '7-maj': [
    {
      id: 'open-G',
      name: '開放和弦 G',
      shapeType: 'open',
      cagedShape: 'G',
      frets: [3, 2, 0, 0, 0, 3],
      fingers: [2, 1, 0, 0, 0, 3],
      baseFret: 1,
    },
  ],
  '7-7': [
    {
      id: 'open-G7',
      name: '開放和弦 G7',
      shapeType: 'open',
      cagedShape: 'G',
      frets: [3, 2, 0, 0, 0, 1],
      fingers: [3, 2, 0, 0, 0, 1],
      baseFret: 1,
    },
  ],
  '7-maj7': [
    {
      id: 'open-Gmaj7',
      name: '開放和弦 Gmaj7',
      shapeType: 'open',
      cagedShape: 'G',
      frets: [3, 2, 0, 0, 0, 2],
      fingers: [3, 1, 0, 0, 0, 2],
      baseFret: 1,
    },
  ],
  '9-maj': [
    {
      id: 'open-A',
      name: '開放和弦 A',
      shapeType: 'open',
      cagedShape: 'A',
      frets: [-1, 0, 2, 2, 2, 0],
      fingers: [0, 0, 1, 2, 3, 0],
      baseFret: 1,
    },
  ],
  '9-min': [
    {
      id: 'open-Am',
      name: '開放和弦 Am',
      shapeType: 'open',
      cagedShape: 'A',
      frets: [-1, 0, 2, 2, 1, 0],
      fingers: [0, 0, 2, 3, 1, 0],
      baseFret: 1,
    },
  ],
  '9-7': [
    {
      id: 'open-A7',
      name: '開放和弦 A7',
      shapeType: 'open',
      cagedShape: 'A',
      frets: [-1, 0, 2, 0, 2, 0],
      fingers: [0, 0, 2, 0, 3, 0],
      baseFret: 1,
    },
  ],
  '9-min7': [
    {
      id: 'open-Am7',
      name: '開放和弦 Am7',
      shapeType: 'open',
      cagedShape: 'A',
      frets: [-1, 0, 2, 0, 1, 0],
      fingers: [0, 0, 2, 0, 1, 0],
      baseFret: 1,
    },
  ],
  '9-maj7': [
    {
      id: 'open-Amaj7',
      name: '開放和弦 Amaj7',
      shapeType: 'open',
      cagedShape: 'A',
      frets: [-1, 0, 2, 1, 2, 0],
      fingers: [0, 0, 2, 1, 3, 0],
      baseFret: 1,
    },
  ],
};

// Movable barre / CAGED templates for each quality
const MOVABLE_TEMPLATES: Record<ChordQuality, MovableTemplate[]> = {
  maj: [
    {
      name: 'E 指型橫按',
      cagedShape: 'E',
      rootString: 0,
      baseRootSemitone: 4,
      relFrets: [0, 2, 2, 1, 0, 0],
      fingers: [1, 3, 4, 2, 1, 1],
      barre: { relFret: 0, fromString: 0, toString: 5, finger: 1 },
    },
    {
      name: 'A 指型橫按',
      cagedShape: 'A',
      rootString: 1,
      baseRootSemitone: 9,
      relFrets: [-1, 0, 2, 2, 2, 0],
      fingers: [0, 1, 2, 3, 4, 1],
      barre: { relFret: 0, fromString: 1, toString: 5, finger: 1 },
    },
    {
      name: 'C 指型橫按',
      cagedShape: 'C',
      rootString: 1,
      baseRootSemitone: 0,
      relFrets: [-1, 3, 2, 0, 1, 0],
      fingers: [0, 4, 3, 1, 2, 1],
      barre: { relFret: 0, fromString: 3, toString: 5, finger: 1 },
    },
    {
      name: 'G 指型把位',
      cagedShape: 'G',
      rootString: 0,
      baseRootSemitone: 7,
      relFrets: [3, 2, 0, 0, 0, 3],
      fingers: [3, 2, 1, 1, 1, 4],
      barre: { relFret: 0, fromString: 2, toString: 4, finger: 1 },
    },
    {
      name: 'D 指型把位',
      cagedShape: 'D',
      rootString: 2,
      baseRootSemitone: 2,
      relFrets: [-1, -1, 0, 2, 3, 2],
      fingers: [0, 0, 1, 2, 4, 3],
    },
  ],
  min: [
    {
      name: 'Em 指型橫按',
      cagedShape: 'E',
      rootString: 0,
      baseRootSemitone: 4,
      relFrets: [0, 2, 2, 0, 0, 0],
      fingers: [1, 3, 4, 1, 1, 1],
      barre: { relFret: 0, fromString: 0, toString: 5, finger: 1 },
    },
    {
      name: 'Am 指型橫按',
      cagedShape: 'A',
      rootString: 1,
      baseRootSemitone: 9,
      relFrets: [-1, 0, 2, 2, 1, 0],
      fingers: [0, 1, 3, 4, 2, 1],
      barre: { relFret: 0, fromString: 1, toString: 5, finger: 1 },
    },
    {
      name: 'Dm 指型把位',
      cagedShape: 'D',
      rootString: 2,
      baseRootSemitone: 2,
      relFrets: [-1, -1, 0, 2, 3, 1],
      fingers: [0, 0, 1, 3, 4, 2],
    },
    {
      name: 'Cm 指型把位',
      cagedShape: 'C',
      rootString: 1,
      baseRootSemitone: 0,
      relFrets: [-1, 3, 1, 0, 1, -1],
      fingers: [0, 4, 2, 1, 3, 0],
    },
    {
      name: 'Gm 指型把位',
      cagedShape: 'G',
      rootString: 0,
      baseRootSemitone: 7,
      relFrets: [3, 1, 0, 0, 3, 3],
      fingers: [3, 2, 1, 1, 4, 4],
    },
  ],
  dim: [
    {
      name: 'A 弦根音減三和弦',
      cagedShape: 'A',
      rootString: 1,
      baseRootSemitone: 9,
      relFrets: [-1, 0, 1, 2, 1, -1],
      fingers: [0, 1, 2, 4, 3, 0],
    },
    {
      name: 'E 弦根音減三和弦',
      cagedShape: 'E',
      rootString: 0,
      baseRootSemitone: 4,
      relFrets: [0, 1, 2, 0, -1, -1],
      fingers: [1, 2, 4, 1, 0, 0],
    },
    {
      name: 'D 弦根音減三和弦',
      cagedShape: 'D',
      rootString: 2,
      baseRootSemitone: 2,
      relFrets: [-1, -1, 0, 1, 3, 1],
      fingers: [0, 0, 1, 2, 4, 3],
    },
  ],
  aug: [
    {
      name: 'E 弦根音增三和弦',
      cagedShape: 'E',
      rootString: 0,
      baseRootSemitone: 4,
      relFrets: [0, 3, 2, 1, 1, -1],
      fingers: [1, 4, 3, 2, 2, 0],
    },
    {
      name: 'A 弦根音增三和弦',
      cagedShape: 'A',
      rootString: 1,
      baseRootSemitone: 9,
      relFrets: [-1, 0, 3, 2, 2, 1],
      fingers: [0, 1, 4, 3, 3, 2],
    },
  ],
  '7': [
    {
      name: 'E7 指型橫按',
      cagedShape: 'E',
      rootString: 0,
      baseRootSemitone: 4,
      relFrets: [0, 2, 0, 1, 0, 0],
      fingers: [1, 3, 1, 2, 1, 1],
      barre: { relFret: 0, fromString: 0, toString: 5, finger: 1 },
    },
    {
      name: 'A7 指型橫按',
      cagedShape: 'A',
      rootString: 1,
      baseRootSemitone: 9,
      relFrets: [-1, 0, 2, 0, 2, 0],
      fingers: [0, 1, 3, 1, 4, 1],
      barre: { relFret: 0, fromString: 1, toString: 5, finger: 1 },
    },
    {
      name: 'C7 指型把位',
      cagedShape: 'C',
      rootString: 1,
      baseRootSemitone: 0,
      relFrets: [-1, 3, 2, 3, 1, -1],
      fingers: [0, 3, 2, 4, 1, 0],
    },
  ],
  maj7: [
    {
      name: 'Emaj7 指型橫按',
      cagedShape: 'E',
      rootString: 0,
      baseRootSemitone: 4,
      relFrets: [0, 2, 1, 1, 0, 0],
      fingers: [1, 4, 2, 3, 1, 1],
      barre: { relFret: 0, fromString: 0, toString: 5, finger: 1 },
    },
    {
      name: 'Amaj7 指型橫按',
      cagedShape: 'A',
      rootString: 1,
      baseRootSemitone: 9,
      relFrets: [-1, 0, 2, 1, 2, 0],
      fingers: [0, 1, 3, 2, 4, 1],
      barre: { relFret: 0, fromString: 1, toString: 5, finger: 1 },
    },
    {
      name: 'Dmaj7 指型把位',
      cagedShape: 'D',
      rootString: 2,
      baseRootSemitone: 2,
      relFrets: [-1, -1, 0, 2, 2, 2],
      fingers: [0, 0, 1, 2, 3, 4],
    },
  ],
  min7: [
    {
      name: 'Em7 指型橫按',
      cagedShape: 'E',
      rootString: 0,
      baseRootSemitone: 4,
      relFrets: [0, 2, 0, 0, 0, 0],
      fingers: [1, 3, 1, 1, 1, 1],
      barre: { relFret: 0, fromString: 0, toString: 5, finger: 1 },
    },
    {
      name: 'Am7 指型橫按',
      cagedShape: 'A',
      rootString: 1,
      baseRootSemitone: 9,
      relFrets: [-1, 0, 2, 0, 1, 0],
      fingers: [0, 1, 3, 1, 2, 1],
      barre: { relFret: 0, fromString: 1, toString: 5, finger: 1 },
    },
    {
      name: 'Dm7 指型把位',
      cagedShape: 'D',
      rootString: 2,
      baseRootSemitone: 2,
      relFrets: [-1, -1, 0, 2, 1, 1],
      fingers: [0, 0, 1, 3, 2, 2],
    },
  ],
  m7b5: [
    {
      name: 'A 弦根音半減七',
      cagedShape: 'A',
      rootString: 1,
      baseRootSemitone: 9,
      relFrets: [-1, 0, 1, 0, 1, -1],
      fingers: [0, 1, 3, 2, 4, 0],
    },
    {
      name: 'E 弦根音半減七',
      cagedShape: 'E',
      rootString: 0,
      baseRootSemitone: 4,
      relFrets: [0, -1, 0, 0, -1, -1],
      fingers: [1, 0, 2, 3, 0, 0],
    },
  ],
  sus2: [
    {
      name: 'Asus2 指型橫按',
      cagedShape: 'A',
      rootString: 1,
      baseRootSemitone: 9,
      relFrets: [-1, 0, 2, 2, 0, 0],
      fingers: [0, 1, 3, 4, 1, 1],
      barre: { relFret: 0, fromString: 1, toString: 5, finger: 1 },
    },
  ],
  sus4: [
    {
      name: 'Esus4 指型橫按',
      cagedShape: 'E',
      rootString: 0,
      baseRootSemitone: 4,
      relFrets: [0, 2, 2, 2, 0, 0],
      fingers: [1, 2, 3, 4, 1, 1],
      barre: { relFret: 0, fromString: 0, toString: 5, finger: 1 },
    },
    {
      name: 'Asus4 指型橫按',
      cagedShape: 'A',
      rootString: 1,
      baseRootSemitone: 9,
      relFrets: [-1, 0, 2, 2, 3, 0],
      fingers: [0, 1, 2, 3, 4, 1],
      barre: { relFret: 0, fromString: 1, toString: 5, finger: 1 },
    },
  ],
  add9: [
    {
      name: 'Cadd9 指型把位',
      cagedShape: 'C',
      rootString: 1,
      baseRootSemitone: 0,
      relFrets: [-1, 3, 2, 0, 3, 0],
      fingers: [0, 2, 1, 0, 3, 0],
    },
  ],
  '9': [
    {
      name: 'A 弦根音屬九和弦',
      cagedShape: 'C',
      rootString: 1,
      baseRootSemitone: 0,
      relFrets: [-1, 2, 1, 2, 2, 2],
      fingers: [0, 2, 1, 3, 3, 3],
    },
  ],
  maj9: [
    {
      name: 'A 弦根音大九和弦',
      cagedShape: 'C',
      rootString: 1,
      baseRootSemitone: 0,
      relFrets: [-1, 2, 1, 3, 2, -1],
      fingers: [0, 2, 1, 4, 3, 0],
    },
  ],
  min9: [
    {
      name: 'A 弦根音小九和弦',
      cagedShape: 'C',
      rootString: 1,
      baseRootSemitone: 0,
      relFrets: [-1, 2, 0, 2, 2, -1],
      fingers: [0, 2, 1, 3, 4, 0],
    },
  ],
};

export function getChordVoicings(
  rootSemitone: number,
  quality: ChordQuality,
  shapeFilter: 'all' | 'open-barre' | 'open' | 'barre' = 'open-barre'
): ChordVoicing[] {
  const modRoot = ((rootSemitone % 12) + 12) % 12;
  const results: ChordVoicing[] = [];

  const openKey = `${modRoot}-${quality}`;
  const openList = OPEN_VOICINGS[openKey] || [];
  if (shapeFilter !== 'barre') {
    results.push(...openList);
  }

  const templates = MOVABLE_TEMPLATES[quality] || MOVABLE_TEMPLATES.maj;
  if (shapeFilter !== 'open') {
    for (const tpl of templates) {
      let shift = (modRoot - tpl.baseRootSemitone + 12) % 12;
      if (shift === 0) shift = 12; // avoid duplicating open position at 0; use 12th fret octave

      const frets = tpl.relFrets.map((f) => (f < 0 ? -1 : f + shift)) as [
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      const playedFrets = frets.filter((f) => f > 0);
      const minFret = playedFrets.length ? Math.min(...playedFrets) : 1;
      const maxFret = playedFrets.length ? Math.max(...playedFrets) : 1;
      if (maxFret > 16) continue;

      const baseFret = maxFret <= 4 ? 1 : minFret;
      results.push({
        id: `mov-${modRoot}-${quality}-${tpl.cagedShape}-${shift}`,
        name: tpl.name,
        shapeType: 'barre',
        cagedShape: tpl.cagedShape,
        frets,
        fingers: tpl.fingers,
        barre: tpl.barre
          ? {
              fret: tpl.barre.relFret + shift,
              fromString: tpl.barre.fromString,
              toString: tpl.barre.toString,
              finger: tpl.barre.finger,
            }
          : undefined,
        baseFret,
      });
    }
  }

  // Fallback if open filter yielded nothing
  if (results.length === 0) {
    return getChordVoicings(modRoot, quality, 'open-barre');
  }

  // Sort open chords first, then ascending by baseFret
  return results.sort((a, b) => {
    if (a.shapeType === 'open' && b.shapeType !== 'open') return -1;
    if (b.shapeType === 'open' && a.shapeType !== 'open') return 1;
    return a.baseFret - b.baseFret;
  });
}

export function voicingToMidiNotes(voicing: ChordVoicing): number[] {
  const notes: number[] = [];
  voicing.frets.forEach((fret, stringIdx) => {
    if (fret >= 0) {
      notes.push(STANDARD_TUNING_MIDI[stringIdx] + fret);
    }
  });
  return notes;
}

export function getChordToneNames(rootSemitone: number, quality: ChordQuality): string[] {
  const intervals =
    quality === 'maj'
      ? [0, 4, 7]
      : quality === 'min'
      ? [0, 3, 7]
      : quality === 'dim'
      ? [0, 3, 6]
      : quality === 'aug'
      ? [0, 4, 8]
      : quality === '7'
      ? [0, 4, 7, 10]
      : quality === 'maj7'
      ? [0, 4, 7, 11]
      : quality === 'min7'
      ? [0, 3, 7, 10]
      : [0, 4, 7];
  return intervals.map((i) => semitoneToNote(rootSemitone + i));
}

export { formatChordSymbol };
