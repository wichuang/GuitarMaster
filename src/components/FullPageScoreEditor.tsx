import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Undo2,
  Redo2,
  Play,
  Square,
  RotateCcw,
  Repeat,
  Maximize2,
  Minimize2,
  Plus,
  Trash2,
  Copy,
  ArrowLeft,
  ArrowRight,
  Shuffle,
  Sparkles,
  ExternalLink,
  Save,
  XCircle,
} from 'lucide-react';
import {
  ScoreTechnique,
  UnifiedChord,
  UnifiedNote,
  UnifiedScore,
  formatScoreTime,
  parseChordLabel,
} from '../score/unifiedScore';
import { NOTE_NAMES_SHARP, STANDARD_TUNING_MIDI, noteToSemitone } from '../music/theory';
import { getChordVoicings, voicingToMidiNotes } from '../music/chords';
import { Articulation, GuitarTone, audioEngine } from '../audio/audioEngine';
import { convertScoreToTraditional } from '../utils/zhConvert';
import { OriginalSourceRef, openOriginalSourceWindow } from '../utils/originalViewer';

interface FullPageScoreEditorProps {
  score: UnifiedScore;
  onChange: (next: UnifiedScore) => void;
  showToast: (msg: string) => void;
  originalSource?: OriginalSourceRef | null;
  isDirty?: boolean;
  onSaveEdits?: () => void;
  onDiscardEdits?: () => void;
}

const JIANPU_MAP: Record<number, string> = {
  0: '1',
  1: '#1',
  2: '2',
  3: 'b3',
  4: '3',
  5: '4',
  6: '#4',
  7: '5',
  8: '#5',
  9: '6',
  10: 'b7',
  11: '7',
};

const JP_TO_SEMI: Record<number, number> = {
  1: 0,
  2: 2,
  3: 4,
  4: 5,
  5: 7,
  6: 9,
  7: 11,
};

const TECHNIQUES: { id: ScoreTechnique; label: string }[] = [
  { id: '', label: '無' },
  { id: '/', label: '/ 上滑' },
  { id: '\\', label: '\\ 下滑' },
  { id: 'h', label: 'h 槌弦' },
  { id: 'p', label: 'p 勾弦' },
  { id: 'b', label: 'b 推弦' },
  { id: '~', label: '~ 顫音' },
  { id: 'x', label: '× 消音' },
  { id: 'g', label: '() 幽靈' },
];

const DURATION_PRESETS: { beats: number; label: string }[] = [
  { beats: 4, label: '4拍' },
  { beats: 2, label: '2拍' },
  { beats: 1.5, label: '1.5拍' },
  { beats: 1, label: '1拍' },
  { beats: 0.75, label: '0.75' },
  { beats: 0.5, label: '½拍' },
  { beats: 0.25, label: '¼拍' },
];

const SEMI_TO_DEGREE: Record<number, string> = {
  0: '1',
  1: '#1',
  2: '2',
  3: 'b3',
  4: '3',
  5: '4',
  6: '#4',
  7: '5',
  8: 'b6',
  9: '6',
  10: 'b7',
  11: '7',
};

const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm']);
const NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** Convert absolute chord symbol (e.g. "Cmaj7", "C/D", "D7sus4") to relative Nashville degree in keyName (e.g. "4M7", "4/5", "57sus4"). */
function chordSymbolToDegree(symbol: string, keyName: string): string {
  const trimmed = symbol.trim();
  if (!trimmed) return '';
  const m = trimmed.match(/^([A-G](?:#|b)?)(.*?)(?:\/([A-G](?:#|b)?))?$/);
  if (!m) return trimmed;
  const [, rootStr, rawQual, bassStr] = m;
  const keySemi = noteToSemitone(keyName || 'C');
  const rootRel = ((noteToSemitone(rootStr) - keySemi) % 12 + 12) % 12;
  const deg = SEMI_TO_DEGREE[rootRel] || '1';
  const qual = rawQual.replace(/^maj(?=\d)/i, 'M');
  if (bassStr) {
    const bassRel = ((noteToSemitone(bassStr) - keySemi) % 12 + 12) % 12;
    const bassDeg = SEMI_TO_DEGREE[bassRel] || '1';
    return `${deg}${qual}/${bassDeg}`;
  }
  return `${deg}${qual}`;
}

/** Convert relative degree chord input (e.g. "4M7", "2m7", "5sus7", "4/5", "b7M7") to absolute chord symbol in keyName. Passes through valid letter chords unchanged. */
function degreeToChordSymbol(rawInput: string, keyName: string): string {
  const s = rawInput.trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  if (!s) return '';
  // Already an absolute letter chord (e.g. "Cmaj7", "Am7", "D/F#")
  if (/^[A-G](?:#|b)?/.test(s)) return s;

  const m = s.match(/^([#b]?)([1-7])([#b]?)(.*?)(?:\/([#b]?)([1-7])([#b]?))?$/);
  if (!m) return s;

  const [, accPre, degStr, accPost, rawQual, bAccPre, bDegStr, bAccPost] = m;
  const keySemi = noteToSemitone(keyName || 'C');
  const useFlat = FLAT_KEYS.has(keyName);
  const noteNames = useFlat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;

  const degToSemi = (dStr: string, aPre: string, aPost: string) => {
    const acc = aPre || aPost;
    const shift = acc === '#' ? 1 : acc === 'b' ? -1 : 0;
    return ((keySemi + (JP_TO_SEMI[Number(dStr)] ?? 0) + shift) % 12 + 12) % 12;
  };

  const rootName = noteNames[degToSemi(degStr, accPre, accPost)];
  let qual = rawQual.trim();
  if (/^M(\d)/.test(qual)) qual = qual.replace(/^M/, 'maj');
  if (qual === 'sus7') qual = '7sus4';

  if (bDegStr) {
    const bassName = noteNames[degToSemi(bDegStr, bAccPre || '', bAccPost || '')];
    return `${rootName}${qual}/${bassName}`;
  }
  return `${rootName}${qual}`;
}

function mapTechniqueToArticulation(tech?: ScoreTechnique): Articulation {
  if (
    tech === 'h' ||
    tech === 'p' ||
    tech === '/' ||
    tech === '\\' ||
    tech === 'b' ||
    tech === 'x' ||
    tech === 'g'
  ) {
    return tech;
  }
  if (tech === '~') return 'v';
  return 'normal';
}

/** Pick best playable (stringNum 1..6, fret 0..19) near a preferred fret */
function bestPositionForMidi(midi: number, preferFret = 5): { stringNum: number; stringIdx: number; fret: number } {
  let clamped = midi;
  while (clamped < 40) clamped += 12;
  while (clamped > 84) clamped -= 12;
  let best = { stringNum: 1, stringIdx: 5, fret: Math.max(0, Math.min(20, clamped - 64)) };
  let bestCost = 1e9;
  for (let sNum = 1; sNum <= 6; sNum++) {
    const sIdx = 6 - sNum;
    const fret = clamped - STANDARD_TUNING_MIDI[sIdx];
    if (fret >= 0 && fret <= 19) {
      const cost = Math.abs(fret - preferFret) + (fret > 12 ? 4 : 0) + (sNum === 6 ? 0.6 : 0);
      if (cost < bestCost) {
        bestCost = cost;
        best = { stringNum: sNum, stringIdx: sIdx, fret };
      }
    }
  }
  return best;
}

export const FullPageScoreEditor: React.FC<FullPageScoreEditorProps> = ({
  score,
  onChange,
  showToast,
  originalSource = null,
  isDirty = false,
  onSaveEdits,
  onDiscardEdits,
}) => {
  const [undoStack, setUndoStack] = useState<UnifiedScore[]>([]);
  const [redoStack, setRedoStack] = useState<UnifiedScore[]>([]);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(score.notes[0]?.id || null);
  const [fullscreen, setFullscreen] = useState<boolean>(false);
  const [editingChordMeasure, setEditingChordMeasure] = useState<number | null>(null);
  const [chordInput, setChordInput] = useState<string>('');
  const [chordDisplayMode, setChordDisplayMode] = useState<'letter' | 'degree'>('letter');
  const [editingJianpuNoteId, setEditingJianpuNoteId] = useState<string | null>(null);
  const [jianpuInput, setJianpuInput] = useState<string>('');

  // Continuous Audition Player State (supports playing full song & starting from ANY note/measure!)
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playTime, setPlayTime] = useState<number>(0);
  const [loopPlay, setLoopPlay] = useState<boolean>(false);
  const [playChords, setPlayChords] = useState<boolean>(true);
  const [editorTone, setEditorTone] = useState<GuitarTone>('acoustic');

  const playTimeRef = useRef<number>(0);
  const playStopAtRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);
  const triggeredNotesRef = useRef<Set<string>>(new Set());
  const lastChordIdxRef = useRef<number>(-1);

  const commitChange = (next: UnifiedScore) => {
    setUndoStack((prev) => [...prev.slice(-24), score]);
    setRedoStack([]);
    // Clear stale rawAINote snapshot so exports & saves reflect the user's latest edits
    onChange({ ...next, rawAINote: undefined });
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prevScore = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, score]);
    setUndoStack((u) => u.slice(0, -1));
    onChange(prevScore);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nextScore = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, score]);
    setRedoStack((r) => r.slice(0, -1));
    onChange(nextScore);
  };

  const beatsPerBar = score.timeSig === '3/4' ? 3 : score.timeSig === '6/8' ? 6 : 4;
  const secPerBeat = 60 / Math.max(30, score.bpm);
  const barSec = secPerBeat * beatsPerBar;
  const totalMeasures = Math.max(4, Math.min(80, Math.ceil(score.duration / barSec)));
  const keyRoot = useMemo(() => noteToSemitone(score.keyName || 'C'), [score.keyName]);

  const selectedNote = useMemo(
    () => score.notes.find((n) => n.id === selectedNoteId) || null,
    [score.notes, selectedNoteId]
  );

  // Stop playback when score ID changes completely
  useEffect(() => {
    setIsPlaying(false);
    playTimeRef.current = 0;
    setPlayTime(0);
    triggeredNotesRef.current.clear();
    lastChordIdxRef.current = -1;
  }, [score.id]);

  // Continuous 60fps RAF playback scheduler (plays entire score from playTimeRef without stopping after 24 notes!)
  useEffect(() => {
    if (!isPlaying) {
      lastFrameRef.current = null;
      return;
    }

    let rafId = 0;
    const tick = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }
      const dt = Math.min(0.1, (now - lastFrameRef.current) / 1000);
      lastFrameRef.current = now;

      const prevT = playTimeRef.current;
      let nextT = prevT + dt;

      const stopAt = playStopAtRef.current;
      if (stopAt !== null && nextT >= stopAt) {
        playTimeRef.current = stopAt;
        setPlayTime(stopAt);
        playStopAtRef.current = null;
        setIsPlaying(false);
        return;
      }

      if (nextT >= score.duration) {
        if (loopPlay) {
          nextT = 0;
          triggeredNotesRef.current.clear();
          lastChordIdxRef.current = -1;
        } else {
          playTimeRef.current = score.duration;
          setPlayTime(score.duration);
          setIsPlaying(false);
          return;
        }
      }

      // Trigger all notes in [prevT, nextT] (stay strictly within single-measure stopAt if set)
      for (let i = 0; i < score.notes.length; i++) {
        const n = score.notes[i];
        if (n.time > nextT) break;
        if (stopAt !== null && n.time >= stopAt - 0.025) break;
        if (n.time >= prevT - 0.02 && !triggeredNotesRef.current.has(n.id)) {
          triggeredNotesRef.current.add(n.id);
          const prevNote = i > 0 ? score.notes[i - 1] : null;
          const art = mapTechniqueToArticulation(n.technique);
          const dur = Math.max(0.24, n.duration);
          audioEngine.playGuitarNote(
            n.midi,
            editorTone,
            undefined,
            dur,
            n.technique === 'g' ? 0.38 : 0.86,
            {
              technique: art,
              fromMidi: (art === '/' || art === '\\') && prevNote ? prevNote.midi : undefined,
              vibrato: n.technique === '~' || dur >= 0.85,
              sustain: dur >= 0.75 || n.technique === '~',
            }
          );
        }
      }

      // Optional accompaniment chord strum when entering a new chord
      if (playChords && score.chords.length > 0) {
        let curIdx = -1;
        for (let i = 0; i < score.chords.length; i++) {
          if (score.chords[i].time <= nextT + 0.02) curIdx = i;
          else break;
        }
        if (curIdx >= 0 && curIdx !== lastChordIdxRef.current) {
          lastChordIdxRef.current = curIdx;
          const ch = score.chords[curIdx];
          const v = getChordVoicings(ch.rootSemitone, ch.quality, ['open', 'barre'])[0];
          if (v) {
            audioEngine.strumChord(voicingToMidiNotes(v), editorTone, 'down', undefined, 0.02, Math.max(0.8, barSec * 0.9), 0.38);
          }
        }
      }

      playTimeRef.current = nextT;
      setPlayTime(nextT);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, score.notes, score.chords, score.duration, loopPlay, playChords, editorTone, barSec]);

  const startPlaybackFrom = (startSec: number, stopAtSec: number | null = null) => {
    const clamped = Math.max(0, Math.min(score.duration - 0.05, startSec));
    playTimeRef.current = clamped;
    playStopAtRef.current = stopAtSec;
    setPlayTime(clamped);
    // Mark all notes strictly before clamped as already triggered so we start cleanly right at clamped!
    triggeredNotesRef.current = new Set(
      score.notes.filter((n) => n.time < clamped - 0.015).map((n) => n.id)
    );
    lastChordIdxRef.current = -1;
    lastFrameRef.current = null;
    setIsPlaying(true);
  };

  const togglePlayFromSelection = () => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (score.notes.length === 0) {
      showToast('目前沒有可播放的音符');
      return;
    }
    const startT = selectedNote ? selectedNote.time : playTimeRef.current >= score.duration - 0.1 ? 0 : playTimeRef.current;
    startPlaybackFrom(startT);
  };

  const auditionSingleNote = (n: UnifiedNote) => {
    const art = mapTechniqueToArticulation(n.technique);
    audioEngine.playGuitarNote(n.midi, editorTone, undefined, Math.max(0.35, n.duration), 0.85, {
      technique: art,
      vibrato: n.technique === '~',
      sustain: n.duration >= 0.75 || n.technique === '~',
    });
  };

  // Group notes & chords by measure (4 measures per row)
  const measureRows = useMemo(() => {
    const measures: {
      mIdx: number;
      start: number;
      end: number;
      chord: UnifiedChord | null;
      notes: UnifiedNote[];
    }[] = [];

    for (let m = 0; m < totalMeasures; m++) {
      const start = m * barSec;
      const end = (m + 1) * barSec;
      const chord =
        score.chords.find((c) => c.time >= start - 0.05 && c.time < end - 0.05) || null;
      const notes = score.notes.filter((n) => n.time >= start - 0.03 && n.time < end - 0.03);
      measures.push({ mIdx: m, start, end, chord, notes });
    }

    const rows: (typeof measures)[] = [];
    for (let i = 0; i < measures.length; i += 4) {
      rows.push(measures.slice(i, i + 4));
    }
    return rows;
  }, [score.notes, score.chords, totalMeasures, barSec]);

  const updateSelectedNote = (patch: Partial<UnifiedNote>, shouldAudition = true) => {
    if (!selectedNote) return;
    let updatedNote: UnifiedNote | null = null;
    const nextNotes = score.notes
      .map((n) => {
        if (n.id !== selectedNote.id) return n;
        const stringNum = patch.stringNum ?? n.stringNum;
        const stringIdx = 6 - stringNum;
        const fret = Math.max(0, Math.min(22, patch.fret ?? n.fret));
        const midi = patch.midi ?? STANDARD_TUNING_MIDI[stringIdx] + fret;
        const next: UnifiedNote = {
          ...n,
          ...patch,
          time: Number(Math.max(0, patch.time ?? n.time).toFixed(3)),
          duration: Number(Math.max(0.12, patch.duration ?? n.duration).toFixed(3)),
          stringNum,
          stringIdx,
          fret,
          midi,
        };
        updatedNote = next;
        return next;
      })
      .sort((a, b) => a.time - b.time);

    const maxEnd = nextNotes.reduce((acc, n) => Math.max(acc, n.time + n.duration), 0);
    if (updatedNote && shouldAudition && (patch.stringNum !== undefined || patch.fret !== undefined || patch.technique !== undefined || patch.midi !== undefined)) {
      auditionSingleNote(updatedNote);
    }
    commitChange({ ...score, notes: nextNotes, duration: Math.max(score.duration, maxEnd + 0.6) });
  };

  // Set selected note directly by Jianpu degree (1..7) preserving approximate octave
  const setSelectedNoteByJianpu = (deg: number, octaveDelta = 0) => {
    if (!selectedNote) return;
    const curOctBase = Math.floor((selectedNote.midi - keyRoot) / 12) * 12 + keyRoot;
    const targetMidi = curOctBase + (JP_TO_SEMI[deg] ?? 0) + octaveDelta * 12;
    const pos = bestPositionForMidi(targetMidi, Math.min(10, selectedNote.fret));
    updateSelectedNote({ ...pos, midi: STANDARD_TUNING_MIDI[pos.stringIdx] + pos.fret }, true);
  };

  // Inline Jianpu edit commit (supports 1..7, #/b, ' high octave, , low octave, 0 delete)
  const commitInlineJianpu = (note: UnifiedNote, rawValue: string, advanceToNext = false) => {
    const val = rawValue.trim().replace(/♯/g, '#').replace(/♭/g, 'b');
    setEditingJianpuNoteId(null);
    if (!val) return;

    if (val === '0') {
      const nextNotes = score.notes.filter((x) => x.id !== note.id);
      setSelectedNoteId(nextNotes[0]?.id || null);
      commitChange({ ...score, notes: nextNotes });
      return;
    }

    const m = val.match(/^([#b]?)([1-7])(['+]*|[,_]*)$/);
    if (!m) return;
    const [, acc, degStr, octMarks] = m;
    const deg = Number(degStr);
    const accShift = acc === '#' ? 1 : acc === 'b' ? -1 : 0;
    let octShift = 0;
    for (const ch of octMarks) {
      if (ch === "'" || ch === '+') octShift += 1;
      else if (ch === ',' || ch === '_') octShift -= 1;
    }

    const curOctBase = Math.floor((note.midi - keyRoot) / 12) * 12 + keyRoot;
    const targetMidi = curOctBase + (JP_TO_SEMI[deg] ?? 0) + accShift + octShift * 12;
    const pos = bestPositionForMidi(targetMidi, Math.min(10, note.fret));
    const finalMidi = STANDARD_TUNING_MIDI[pos.stringIdx] + pos.fret;

    const nextNotes = score.notes.map((x) =>
      x.id === note.id
        ? { ...x, ...pos, midi: finalMidi }
        : x
    );
    const updated = nextNotes.find((x) => x.id === note.id);
    if (updated) auditionSingleNote(updated);
    commitChange({ ...score, notes: nextNotes });

    if (advanceToNext) {
      const idx = nextNotes.findIndex((x) => x.id === note.id);
      const nxt = nextNotes[idx + 1];
      if (nxt) {
        const nxtJp = JIANPU_MAP[((nxt.midi - keyRoot) % 12 + 12) % 12] || '1';
        setSelectedNoteId(nxt.id);
        setEditingJianpuNoteId(nxt.id);
        setJianpuInput(nxtJp);
      }
    }
  };

  // Cycle selected note to an alternate string playing the exact same MIDI pitch!
  const cycleSamePitchString = () => {
    if (!selectedNote) return;
    const options: { stringNum: number; stringIdx: number; fret: number }[] = [];
    for (let sNum = 1; sNum <= 6; sNum++) {
      const sIdx = 6 - sNum;
      const f = selectedNote.midi - STANDARD_TUNING_MIDI[sIdx];
      if (f >= 0 && f <= 20) options.push({ stringNum: sNum, stringIdx: sIdx, fret: f });
    }
    if (options.length <= 1) {
      showToast('此音高在指板上沒有其他可用弦位');
      return;
    }
    const curIdx = options.findIndex((o) => o.stringNum === selectedNote.stringNum);
    const next = options[(curIdx + 1) % options.length];
    updateSelectedNote(next, true);
  };

  const addNoteAt = (time: number, stringNum: number, fret = 0, durationOverride?: number, tech: ScoreTechnique = '') => {
    const stringIdx = 6 - stringNum;
    const midi = STANDARD_TUNING_MIDI[stringIdx] + fret;
    const newNote: UnifiedNote = {
      id: `ed-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      time: Number(Math.max(0, time).toFixed(3)),
      duration: Number((durationOverride ?? secPerBeat * 0.5).toFixed(3)),
      stringNum,
      stringIdx,
      fret,
      midi,
      finger: fret > 0 ? Math.min(4, fret) : 0,
      technique: tech,
      isLead: true,
    };
    const nextNotes = [...score.notes, newNote].sort((a, b) => a.time - b.time);
    const nextDuration = Math.max(score.duration, newNote.time + newNote.duration + 0.8);
    setSelectedNoteId(newNote.id);
    auditionSingleNote(newNote);
    commitChange({ ...score, notes: nextNotes, duration: nextDuration });
  };

  const deleteSelectedNote = () => {
    if (!selectedNote) return;
    const idx = score.notes.findIndex((n) => n.id === selectedNote.id);
    const nextNotes = score.notes.filter((n) => n.id !== selectedNote.id);
    const fallback = nextNotes[Math.min(idx, nextNotes.length - 1)] || null;
    setSelectedNoteId(fallback?.id || null);
    commitChange({ ...score, notes: nextNotes });
  };

  // Batch Whole-Score Operations (Shift Octave / Transpose / Optimize Frets / Add Measures)
  const transposeAllNotes = (semitones: number, preferLowFret = false) => {
    if (score.notes.length === 0) return;
    const nextNotes = score.notes.map((n) => {
      const targetMidi = n.midi + semitones;
      const pos = bestPositionForMidi(targetMidi, preferLowFret ? 4 : Math.min(10, n.fret));
      return {
        ...n,
        ...pos,
        midi: STANDARD_TUNING_MIDI[pos.stringIdx] + pos.fret,
      };
    });
    commitChange({ ...score, notes: nextNotes });
    showToast(
      semitones === 0
        ? '已一鍵最佳化全曲至舒適低把位（0–12 格）'
        : `已將全曲移調 ${semitones > 0 ? `+${semitones}` : semitones} 半音`
    );
  };

  const saveMeasureChord = (mIdx: number, rawSymbol: string) => {
    const start = mIdx * barSec;
    const end = (mIdx + 1) * barSec;
    const trimmed = rawSymbol.trim();
    const filtered = score.chords.filter((c) => !(c.time >= start - 0.05 && c.time < end - 0.05));
    if (!trimmed) {
      commitChange({ ...score, chords: filtered });
      setEditingChordMeasure(null);
      return;
    }
    // Convert degree input (e.g. "4M7", "2m7", "4/5") to absolute letter chord in current key
    const resolvedSymbol = degreeToChordSymbol(trimmed, score.keyName || 'C');
    const { rootSemitone, quality } = parseChordLabel(resolvedSymbol);
    const v = getChordVoicings(rootSemitone, quality, ['open', 'barre'])[0];
    const newChord: UnifiedChord = {
      time: Number(start.toFixed(3)),
      duration: barSec,
      symbol: resolvedSymbol,
      rootSemitone,
      quality,
      frets: v?.frets,
    };
    const nextChords = [...filtered, newChord].sort((a, b) => a.time - b.time);
    commitChange({ ...score, chords: nextChords });
    setEditingChordMeasure(null);
  };

  // Keyboard shortcuts when editing (Space play/pause, Arrows navigate/fret, Delete remove, Cmd+Z undo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayFromSelection();
        return;
      }
      if (!selectedNote) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelectedNote();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const idx = score.notes.findIndex((n) => n.id === selectedNote.id);
        const nxt = score.notes[idx + 1];
        if (nxt) {
          setSelectedNoteId(nxt.id);
          auditionSingleNote(nxt);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const idx = score.notes.findIndex((n) => n.id === selectedNote.id);
        const prev = score.notes[idx - 1];
        if (prev) {
          setSelectedNoteId(prev.id);
          auditionSingleNote(prev);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        updateSelectedNote({ fret: Math.min(22, selectedNote.fret + 1) }, true);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        updateSelectedNote({ fret: Math.max(0, selectedNote.fret - 1) }, true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const editorBody = (
    <div
      className="card"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        height: fullscreen ? '100%' : 'auto',
        overflowY: fullscreen ? 'auto' : 'visible',
      }}
    >
      {/* Top Editor Header + Continuous Playback Controls + Compare Original / Save / Discard */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 15.5, fontWeight: 800, color: '#F1F5FF' }}>整頁樂譜編輯器</span>
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: 999,
              background: isDirty ? 'rgba(245, 158, 11, 0.16)' : 'rgba(16, 185, 129, 0.14)',
              border: `1px solid ${isDirty ? 'rgba(245, 158, 11, 0.5)' : 'rgba(16, 185, 129, 0.35)'}`,
              color: isDirty ? '#FCD34D' : '#6EE7B7',
            }}
          >
            {isDirty ? '● 有未存檔修改' : '✓ 已存檔'}
          </span>
          {originalSource && (
            <button
              className="btn btn-sm"
              style={{
                height: 26,
                fontSize: 11.5,
                background: 'rgba(56, 189, 248, 0.14)',
                borderColor: 'rgba(56, 189, 248, 0.55)',
                color: '#7DD3FC',
                fontWeight: 700,
              }}
              onClick={() => {
                const ok = openOriginalSourceWindow(originalSource);
                if (!ok) showToast('瀏覽器阻擋了彈出視窗，請允許本站開啟新視窗以比對原檔');
              }}
              title={
                originalSource.archivedPaths?.length
                  ? `另開視窗比對原檔（已自動歸檔至：${originalSource.archivedPaths[0]}）`
                  : `另開視窗比對原始檔案：${originalSource.title}`
              }
            >
              <ExternalLink size={12} /> 另開視窗比對原檔
            </button>
          )}
          {onSaveEdits && (
            <button
              className="btn btn-sm"
              style={{
                height: 26,
                fontSize: 11.5,
                background: isDirty ? '#059669' : '#182438',
                borderColor: isDirty ? '#10B981' : '#2D3E5E',
                color: isDirty ? '#FFFFFF' : '#94A3B8',
                fontWeight: 700,
              }}
              onClick={onSaveEdits}
              title="儲存目前編輯（會同步存檔至 Google 雲端硬碟或本機並清除未存檔標記）"
            >
              <Save size={12} /> 存檔
            </button>
          )}
          {onDiscardEdits && isDirty && (
            <button
              className="btn btn-sm"
              style={{
                height: 26,
                fontSize: 11.5,
                background: 'rgba(239, 68, 68, 0.14)',
                borderColor: 'rgba(239, 68, 68, 0.5)',
                color: '#FCA5A5',
                fontWeight: 700,
              }}
              onClick={onDiscardEdits}
              title="放棄此次所有未存檔修改，還原為上次存檔版本"
            >
              <XCircle size={12} /> 放棄編輯
            </button>
          )}
        </div>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
          <button className="btn btn-sm" onClick={handleUndo} disabled={undoStack.length === 0} title="復原 (Cmd+Z)">
            <Undo2 size={13} /> 復原
          </button>
          <button className="btn btn-sm" onClick={handleRedo} disabled={redoStack.length === 0} title="重做">
            <Redo2 size={13} /> 重做
          </button>
          <button className="btn btn-sm" onClick={() => startPlaybackFrom(0)} title="從第 1 小節從頭播放">
            <RotateCcw size={12} /> 從頭播
          </button>
          <button
            className={`btn btn-sm ${isPlaying ? 'btn-primary' : 'btn-outline-active'}`}
            onClick={togglePlayFromSelection}
            title="從目前選取的音符一路往後連續播放（快捷鍵 Space）"
          >
            {isPlaying ? <Square size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
            {isPlaying ? '暫停' : selectedNote ? '從選取音播放' : '播放全曲'}
          </button>
          <button
            className={`btn btn-sm ${loopPlay ? 'btn-outline-active' : ''}`}
            onClick={() => setLoopPlay((v) => !v)}
            title="循環播放全曲"
          >
            <Repeat size={12} /> 循環
          </button>
          <button
            className={`btn btn-sm ${playChords ? 'btn-outline-active' : ''}`}
            onClick={() => setPlayChords((v) => !v)}
            title="播放時加入和弦伴奏"
          >
            和弦伴奏
          </button>
          <select
            className="select-box"
            style={{ width: 88, height: 28, fontSize: 11.5 }}
            value={editorTone}
            onChange={(e) => setEditorTone(e.target.value as GuitarTone)}
            title="試聽吉他音色"
          >
            <option value="acoustic">木吉他</option>
            <option value="electric">電吉他</option>
            <option value="overdrive">破音</option>
            <option value="nylon">古典</option>
          </select>
          <span style={{ fontSize: 11.5, color: '#9CC1FF', fontFamily: 'ui-monospace, monospace', marginLeft: 2 }}>
            {formatScoreTime(playTime)} / {formatScoreTime(score.duration)}
          </span>
          <button className="btn btn-sm" onClick={() => setFullscreen((v) => !v)}>
            {fullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            {fullscreen ? '退出全螢幕' : '全螢幕'}
          </button>
        </div>
      </div>

      {/* Metadata + Whole-Score Tools + Complete Selected Note Inspector */}
      <div
        style={{
          background: '#0F1522',
          border: '1px solid var(--border-subtle)',
          borderRadius: 12,
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {/* Row 1: Song Metadata + Batch Score Tools */}
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 180px', minWidth: 140 }}>
            <div className="field-label">曲名</div>
            <input
              type="text"
              className="select-box"
              style={{ width: '100%', height: 30, backgroundImage: 'none' }}
              value={score.title}
              onChange={(e) => commitChange({ ...score, title: e.target.value })}
            />
          </div>
          <div style={{ width: 68 }}>
            <div className="field-label">BPM</div>
            <input
              type="number"
              className="select-box"
              style={{ width: '100%', height: 30, backgroundImage: 'none' }}
              value={score.bpm}
              min={30}
              max={240}
              onChange={(e) => commitChange({ ...score, bpm: Math.max(30, Number(e.target.value) || 96) })}
            />
          </div>
          <div style={{ width: 68 }}>
            <div className="field-label">調性</div>
            <select
              className="select-box"
              style={{ height: 30 }}
              value={score.keyName}
              onChange={(e) => commitChange({ ...score, keyName: e.target.value })}
            >
              {NOTE_NAMES_SHARP.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
          <div style={{ width: 70 }}>
            <div className="field-label">拍號</div>
            <select
              className="select-box"
              style={{ height: 30 }}
              value={score.timeSig}
              onChange={(e) => commitChange({ ...score, timeSig: e.target.value as '4/4' | '3/4' | '6/8' })}
            >
              <option value="4/4">4/4</option>
              <option value="3/4">3/4</option>
              <option value="6/8">6/8</option>
            </select>
          </div>

          {/* Whole-Score Quick Batch Tools */}
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              className="btn btn-sm"
              style={{ height: 30, fontSize: 11.5 }}
              onClick={() => transposeAllNotes(-12, true)}
              title="整首樂譜全部降一個八度（適合高把位 OCR 結果拉回低把位）"
            >
              整曲 -8va
            </button>
            <button
              className="btn btn-sm"
              style={{ height: 30, fontSize: 11.5 }}
              onClick={() => transposeAllNotes(12, false)}
              title="整首樂譜全部升一個八度"
            >
              +8va
            </button>
            <button
              className="btn btn-sm"
              style={{ height: 30, fontSize: 11.5 }}
              onClick={() => transposeAllNotes(-1, false)}
              title="整曲降半音"
            >
              -1半音
            </button>
            <button
              className="btn btn-sm"
              style={{ height: 30, fontSize: 11.5 }}
              onClick={() => transposeAllNotes(1, false)}
              title="整曲升半音"
            >
              +1半音
            </button>
            <button
              className="btn btn-sm btn-outline-active"
              style={{ height: 30, fontSize: 11.5 }}
              onClick={() => transposeAllNotes(0, true)}
              title="保持音高不變，自動將高把位（15–19格）重新分配到舒適低把位"
            >
              <Sparkles size={11} /> 最佳化把位
            </button>
            <button
              className="btn btn-sm btn-outline-active"
              style={{ height: 30, fontSize: 11.5 }}
              onClick={() => {
                const { score: converted, changedCount } = convertScoreToTraditional(score);
                commitChange(converted);
                showToast(
                  changedCount > 0
                    ? `已將曲名與歌詞轉為繁體中文（共轉換 ${changedCount} 處）`
                    : '目前歌詞已是繁體中文'
                );
              }}
              title="一鍵將整首樂譜的曲名與所有歌詞從簡體轉為繁體（支援復原）"
            >
              簡轉繁
            </button>
            <button
              className="btn btn-sm btn-outline-active"
              style={{ height: 30, fontSize: 11.5 }}
              onClick={() => setChordDisplayMode((m) => (m === 'letter' ? 'degree' : 'letter'))}
              title="一鍵切換和弦顯示與編輯模式：絕對字母和弦 vs 相對級數號碼"
            >
              {chordDisplayMode === 'letter'
                ? `和弦：絕對音 (${score.keyName})`
                : `和弦：相對級數 (1=${score.keyName})`}
            </button>
            <button
              className="btn btn-sm"
              style={{ height: 30, fontSize: 11.5 }}
              onClick={() => {
                commitChange({ ...score, duration: score.duration + barSec * 4 });
                showToast('已於尾端新增 4 個空白小節');
              }}
            >
              <Plus size={11} /> +4小節
            </button>
          </div>
        </div>

        {/* Row 2 & 3: Complete Selected Note Inspector */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: 8,
          }}
        >
          {!selectedNote ? (
            <span style={{ fontSize: 12, color: '#68A4FF', fontWeight: 600 }}>
              請點選下方六線譜任一音符進行完整編輯，或點擊弦線空白處新增音符（雙擊任一音符可從該音符直接開始連續播放）
            </span>
          ) : (
            <>
              {/* Inspector Line A: Pitch, String/Fret, Jianpu Quick-Set, Technique, Lyric */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#68A4FF', marginRight: 2 }}>
                  {NOTE_NAMES_SHARP[selectedNote.midi % 12]}
                  {Math.floor(selectedNote.midi / 12) - 1} · {selectedNote.time.toFixed(2)}s
                </span>

                <button
                  className="btn btn-sm btn-primary"
                  style={{ height: 26, fontSize: 11.5, padding: '0 8px' }}
                  onClick={() => startPlaybackFrom(selectedNote.time)}
                  title="從這個音符開始一路往後播放"
                >
                  <Play size={11} fill="currentColor" /> 從此播
                </button>

                {/* String & Fret with -/+ */}
                <select
                  className="select-box"
                  style={{ width: 76, height: 26, fontSize: 11.5 }}
                  value={selectedNote.stringNum}
                  onChange={(e) => updateSelectedNote({ stringNum: Number(e.target.value) })}
                >
                  {[1, 2, 3, 4, 5, 6].map((s) => (
                    <option key={s} value={s}>
                      第 {s} 弦
                    </option>
                  ))}
                </select>

                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                  <button
                    className="btn btn-sm"
                    style={{ height: 26, padding: '0 6px', fontSize: 12 }}
                    onClick={() => updateSelectedNote({ fret: Math.max(0, selectedNote.fret - 1) })}
                    title="降 1 格"
                  >
                    −
                  </button>
                  <select
                    className="select-box"
                    style={{ width: 68, height: 26, fontSize: 11.5 }}
                    value={selectedNote.fret}
                    onChange={(e) => updateSelectedNote({ fret: Number(e.target.value) })}
                  >
                    {Array.from({ length: 23 }).map((_, f) => (
                      <option key={f} value={f}>
                        {f} 格
                      </option>
                    ))}
                  </select>
                  <button
                    className="btn btn-sm"
                    style={{ height: 26, padding: '0 6px', fontSize: 12 }}
                    onClick={() => updateSelectedNote({ fret: Math.min(22, selectedNote.fret + 1) })}
                    title="升 1 格"
                  >
                    +
                  </button>
                </div>

                <button
                  className="btn btn-sm"
                  style={{ height: 26, fontSize: 11, padding: '0 7px' }}
                  onClick={cycleSamePitchString}
                  title="保持相同音高，自動切換到另一條弦的把位"
                >
                  <Shuffle size={11} /> 同音換弦
                </button>

                {/* Direct Jianpu 1-7 Quick Buttons + Octave */}
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                  <span style={{ fontSize: 11, color: '#D4B26A', fontWeight: 700, marginRight: 2 }}>簡譜:</span>
                  {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                    const curJp = JIANPU_MAP[((selectedNote.midi - keyRoot) % 12 + 12) % 12];
                    const isCur = curJp === String(d);
                    return (
                      <button
                        key={`jp-${d}`}
                        className={`btn btn-sm ${isCur ? 'btn-primary' : ''}`}
                        style={{ height: 24, minWidth: 22, padding: '0 5px', fontSize: 11.5, fontWeight: 800 }}
                        onClick={() => setSelectedNoteByJianpu(d, 0)}
                      >
                        {d}
                      </button>
                    );
                  })}
                  <button
                    className="btn btn-sm"
                    style={{ height: 24, padding: '0 6px', fontSize: 11 }}
                    onClick={() => {
                      const pos = bestPositionForMidi(selectedNote.midi - 12, Math.min(10, selectedNote.fret));
                      updateSelectedNote({ ...pos, midi: STANDARD_TUNING_MIDI[pos.stringIdx] + pos.fret });
                    }}
                    title="此音符降八度"
                  >
                    -8va
                  </button>
                  <button
                    className="btn btn-sm"
                    style={{ height: 24, padding: '0 6px', fontSize: 11 }}
                    onClick={() => {
                      const pos = bestPositionForMidi(selectedNote.midi + 12, Math.min(10, selectedNote.fret));
                      updateSelectedNote({ ...pos, midi: STANDARD_TUNING_MIDI[pos.stringIdx] + pos.fret });
                    }}
                    title="此音符升八度"
                  >
                    +8va
                  </button>
                </div>
              </div>

              {/* Inspector Line B: Duration, Time Nudge, Technique, Lyric, Duplicate, Delete */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)', marginRight: 2 }}>時值:</span>
                  {DURATION_PRESETS.map((dp) => {
                    const curBeats = selectedNote.duration / secPerBeat;
                    const active = Math.abs(curBeats - dp.beats) < 0.12;
                    return (
                      <button
                        key={dp.label}
                        className={`btn btn-sm ${active ? 'btn-outline-active' : ''}`}
                        style={{ height: 24, padding: '0 6px', fontSize: 11 }}
                        onClick={() => updateSelectedNote({ duration: dp.beats * secPerBeat }, false)}
                      >
                        {dp.label}
                      </button>
                    );
                  })}
                </div>

                {/* Position Nudge */}
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                  <button
                    className="btn btn-sm"
                    style={{ height: 24, padding: '0 6px', fontSize: 11 }}
                    onClick={() => updateSelectedNote({ time: Math.max(0, selectedNote.time - secPerBeat * 0.25) }, false)}
                    title="音符時間前移 1/4 拍"
                  >
                    <ArrowLeft size={11} /> ¼拍
                  </button>
                  <button
                    className="btn btn-sm"
                    style={{ height: 24, padding: '0 6px', fontSize: 11 }}
                    onClick={() => updateSelectedNote({ time: selectedNote.time + secPerBeat * 0.25 }, false)}
                    title="音符時間後移 1/4 拍"
                  >
                    ¼拍 <ArrowRight size={11} />
                  </button>
                </div>

                <select
                  className="select-box"
                  style={{ width: 96, height: 26, fontSize: 11.5 }}
                  value={selectedNote.technique || ''}
                  onChange={(e) => updateSelectedNote({ technique: e.target.value as ScoreTechnique })}
                >
                  {TECHNIQUES.map((t) => (
                    <option key={t.id} value={t.id}>
                      技巧：{t.label}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  className="select-box"
                  style={{ width: 84, height: 26, fontSize: 11.5, backgroundImage: 'none', paddingRight: 8 }}
                  value={selectedNote.lyric || ''}
                  onChange={(e) => updateSelectedNote({ lyric: e.target.value }, false)}
                  placeholder="歌詞"
                  title="此音符對應歌詞（會顯示於六線譜與 PDF 樂譜）"
                />

                <button
                  className="btn btn-sm"
                  style={{ height: 26, fontSize: 11.5 }}
                  onClick={() =>
                    addNoteAt(
                      selectedNote.time + Math.max(secPerBeat * 0.25, selectedNote.duration),
                      selectedNote.stringNum,
                      selectedNote.fret,
                      selectedNote.duration,
                      selectedNote.technique
                    )
                  }
                  title="複製目前音符並緊接插入到後方"
                >
                  <Copy size={11} /> 複製插音
                </button>

                <button
                  className="btn btn-sm"
                  style={{ height: 26, fontSize: 11.5, color: '#FCA5A5' }}
                  onClick={deleteSelectedNote}
                  title="刪除音符 (Delete)"
                >
                  <Trash2 size={11} /> 刪除
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Multi-Row Full-Width Interactive TAB Sheet (4 measures per row) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {measureRows.map((row, rowIdx) => (
          <div
            key={`mrow-${rowIdx}`}
            style={{
              background: '#0D131F',
              border: '1px solid #24314A',
              borderRadius: 12,
              padding: '10px 12px',
              overflowX: 'auto',
            }}
          >
            {/* Measure Headers: Play-from-measure icon + Measure Num + Clickable Chord Tag */}
            <div style={{ display: 'grid', gridTemplateColumns: `34px repeat(${row.length}, minmax(180px, 1fr))`, gap: 4, marginBottom: 6 }}>
              <span />
              {row.map((m) => (
                <div key={`mh-${m.mIdx}`} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <button
                    onClick={() => startPlaybackFrom(m.start, m.end)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: 18,
                      height: 18,
                      borderRadius: 999,
                      border: '1px solid #2E4266',
                      background: isPlaying && playTime >= m.start && playTime < m.end ? '#2563EB' : '#141E30',
                      color: '#9CC1FF',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                    title={`只播放第 ${m.mIdx + 1} 小節`}
                  >
                    <Play size={9} fill="currentColor" />
                  </button>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#7D8DA9' }}>M{m.mIdx + 1}</span>
                  {editingChordMeasure === m.mIdx ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        saveMeasureChord(m.mIdx, chordInput);
                      }}
                      style={{ display: 'inline-flex', gap: 4 }}
                    >
                      <input
                        type="text"
                        className="select-box"
                        style={{ width: 72, height: 22, fontSize: 11.5, padding: '0 6px', backgroundImage: 'none' }}
                        value={chordInput}
                        onChange={(e) => setChordInput(e.target.value)}
                        autoFocus
                        onBlur={() => saveMeasureChord(m.mIdx, chordInput)}
                      />
                    </form>
                  ) : (
                    <button
                      onClick={() => {
                        setEditingChordMeasure(m.mIdx);
                        const initialText = m.chord
                          ? chordDisplayMode === 'degree'
                            ? chordSymbolToDegree(m.chord.symbol, score.keyName || 'C')
                            : m.chord.symbol
                          : '';
                        setChordInput(initialText);
                      }}
                      style={{
                        padding: '1px 8px',
                        borderRadius: 6,
                        background: m.chord ? '#1E2940' : 'transparent',
                        border: `1px solid ${m.chord ? '#F5C953' : '#2C3A54'}`,
                        color: m.chord ? '#F5C953' : '#64748B',
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                      title={
                        chordDisplayMode === 'degree'
                          ? `點擊以相對級數修改和弦（例如 1, 2m7, 4M7, 5sus7, 4/5，基準 1=${score.keyName}）`
                          : '點擊修改或新增此小節和弦（支援字母如 Cmaj7 或級數如 4M7）'
                      }
                    >
                      {m.chord
                        ? chordDisplayMode === 'degree'
                          ? chordSymbolToDegree(m.chord.symbol, score.keyName || 'C')
                          : m.chord.symbol
                        : '+ 和弦'}
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* 6-String Editable Grid for this row */}
            <div style={{ display: 'grid', gridTemplateColumns: `34px repeat(${row.length}, minmax(180px, 1fr))`, gap: 0 }}>
              {/* String labels column */}
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '4px 0 56px' }}>
                {['e', 'B', 'G', 'D', 'A', 'E'].map((sName) => (
                  <div
                    key={sName}
                    style={{ height: 22, lineHeight: '22px', textAlign: 'center', fontSize: 11, fontWeight: 700, color: '#7D8DA9' }}
                  >
                    {sName}
                  </div>
                ))}
              </div>

              {/* Each Measure Cell */}
              {row.map((m) => {
                const showPlayhead = playTime >= m.start && playTime < m.end;
                const playheadPct = showPlayhead ? Math.max(0, Math.min(100, ((playTime - m.start) / barSec) * 100)) : 0;
                return (
                  <div
                    key={`mc-${m.mIdx}`}
                    style={{
                      position: 'relative',
                      borderLeft: '1.5px solid #3C5073',
                      paddingBottom: 56,
                      background: showPlayhead && isPlaying ? 'rgba(56, 189, 248, 0.04)' : 'transparent',
                    }}
                  >
                    {/* Live Moving Playhead Cursor */}
                    {showPlayhead && (
                      <div
                        style={{
                          position: 'absolute',
                          left: `${playheadPct}%`,
                          top: 0,
                          bottom: 52,
                          width: 2,
                          background: '#38BDF8',
                          boxShadow: '0 0 8px rgba(56, 189, 248, 0.85)',
                          zIndex: 6,
                          pointerEvents: 'none',
                        }}
                      />
                    )}

                    {/* 6 Clickable String Lines */}
                    {[1, 2, 3, 4, 5, 6].map((sNum) => (
                      <div
                        key={`str-${m.mIdx}-${sNum}`}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const ratio = Math.max(0, Math.min(0.95, (e.clientX - rect.left) / rect.width));
                          const quantizedBeat = Math.round(ratio * beatsPerBar * 4) / 4;
                          addNoteAt(m.start + quantizedBeat * secPerBeat, sNum, 0);
                        }}
                        style={{
                          height: 22,
                          position: 'relative',
                          cursor: 'crosshair',
                        }}
                        title={`點擊第 ${sNum} 弦新增音符`}
                      >
                        <div
                          style={{
                            position: 'absolute',
                            left: 0,
                            right: 0,
                            top: '50%',
                            height: 1,
                            background: '#293854',
                          }}
                        />
                      </div>
                    ))}

                    {/* Rendered Notes in this Measure */}
                    {m.notes.map((n) => {
                      const relPct = Math.max(4, Math.min(92, ((n.time - m.start) / barSec) * 100));
                      const topPx = (n.stringNum - 1) * 22 + 2;
                      const isSel = n.id === selectedNoteId;
                      const isNowPlaying = isPlaying && playTime >= n.time - 0.03 && playTime <= n.time + Math.max(0.2, n.duration);
                      const noteName = `${NOTE_NAMES_SHARP[n.midi % 12]}${Math.floor(n.midi / 12) - 1}`;
                      const jp = JIANPU_MAP[((n.midi - keyRoot) % 12 + 12) % 12] || '1';
                      return (
                        <React.Fragment key={n.id}>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedNoteId(n.id);
                              playTimeRef.current = n.time;
                              setPlayTime(n.time);
                              auditionSingleNote(n);
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setSelectedNoteId(n.id);
                              startPlaybackFrom(n.time);
                            }}
                            style={{
                              position: 'absolute',
                              left: `${relPct}%`,
                              top: topPx,
                              transform: 'translateX(-50%)',
                              minWidth: 22,
                              height: 18,
                              padding: '0 4px',
                              borderRadius: 4,
                              background: isNowPlaying ? '#0EA5E9' : isSel ? '#2B6BF3' : '#1D2B46',
                              border: isNowPlaying
                                ? '1.5px solid #E0F2FE'
                                : isSel
                                ? '1.5px solid #7DD3FC'
                                : '1px solid #3E5785',
                              boxShadow: isNowPlaying ? '0 0 10px rgba(56, 189, 248, 0.75)' : 'none',
                              color: '#FFFFFF',
                              fontSize: 11,
                              fontWeight: 800,
                              cursor: 'pointer',
                              zIndex: isNowPlaying ? 7 : isSel ? 5 : 2,
                            }}
                            title={`第 ${n.stringNum} 弦 ${n.fret} 格 (${noteName})・雙擊從此音符開始連續播放`}
                          >
                            {n.fret}
                            {n.technique ? (
                              <span style={{ color: '#F5C953', marginLeft: 1, fontSize: 9.5 }}>{n.technique}</span>
                            ) : null}
                          </button>
                          {/* Note name, Jianpu (with standard duration underlines/dots/dashes) & Lyric */}
                          {(() => {
                            const noteBeats = n.duration / secPerBeat;
                            const underlineCount = noteBeats <= 0.35 ? 2 : noteBeats <= 0.85 ? 1 : 0;
                            const isDotted =
                              (noteBeats > 0.65 && noteBeats <= 0.85) ||
                              (noteBeats > 1.25 && noteBeats <= 1.75);
                            const dashSuffix =
                              noteBeats >= 3.5 ? '---' : noteBeats >= 2.6 ? '--' : noteBeats >= 1.75 ? '-' : '';
                            return (
                              <>
                                <span
                                  style={{
                                    position: 'absolute',
                                    left: `${relPct}%`,
                                    bottom: 39,
                                    transform: 'translateX(-50%)',
                                    fontSize: 9,
                                    color: isSel ? '#68A4FF' : '#8EA2C2',
                                    pointerEvents: 'none',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {noteName}
                                </span>
                                {editingJianpuNoteId === n.id ? (
                                  <input
                                    type="text"
                                    value={jianpuInput}
                                    autoFocus
                                    onFocus={(e) => e.currentTarget.select()}
                                    onChange={(e) => setJianpuInput(e.target.value)}
                                    onClick={(e) => e.stopPropagation()}
                                    onBlur={() => commitInlineJianpu(n, jianpuInput, false)}
                                    onKeyDown={(e) => {
                                      e.stopPropagation();
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        commitInlineJianpu(n, jianpuInput, false);
                                      } else if (e.key === 'Tab') {
                                        e.preventDefault();
                                        commitInlineJianpu(n, jianpuInput, true);
                                      } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        setEditingJianpuNoteId(null);
                                      }
                                    }}
                                    style={{
                                      position: 'absolute',
                                      left: `${relPct}%`,
                                      bottom: 15,
                                      transform: 'translateX(-50%)',
                                      width: 34,
                                      height: 20,
                                      padding: '0 3px',
                                      textAlign: 'center',
                                      fontSize: 11,
                                      fontWeight: 800,
                                      color: '#FEF08A',
                                      background: '#1E293B',
                                      border: '1.5px solid #F5C953',
                                      borderRadius: 4,
                                      outline: 'none',
                                      zIndex: 12,
                                    }}
                                    title="輸入 1-7（可加 #/b、' 升八度、, 降八度、0 刪除）；Enter 確認、Tab 跳下一音"
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedNoteId(n.id);
                                      setEditingJianpuNoteId(n.id);
                                      setJianpuInput(jp);
                                    }}
                                    style={{
                                      position: 'absolute',
                                      left: `${relPct}%`,
                                      bottom: 17,
                                      transform: 'translateX(-50%)',
                                      display: 'inline-flex',
                                      flexDirection: 'column',
                                      alignItems: 'center',
                                      lineHeight: 1.05,
                                      fontSize: 11,
                                      fontWeight: 800,
                                      color: isSel ? '#FDE68A' : '#D4B26A',
                                      background: 'transparent',
                                      border: 'none',
                                      padding: '1px 3px',
                                      borderRadius: 3,
                                      cursor: 'pointer',
                                      whiteSpace: 'nowrap',
                                      zIndex: 6,
                                    }}
                                    title="點擊直接編輯簡譜號碼（支援 1-7、#/b、' 高八度、, 低八度、0 刪除，Tab 連續編輯下一音）"
                                  >
                                    <span>
                                      {jp}
                                      {isDotted ? '·' : ''}
                                      {dashSuffix}
                                    </span>
                                    {underlineCount >= 1 && (
                                      <span
                                        style={{
                                          display: 'block',
                                          width: 11,
                                          height: 1.4,
                                          background: isSel ? '#FDE68A' : '#D4B26A',
                                          marginTop: 1.5,
                                        }}
                                      />
                                    )}
                                    {underlineCount >= 2 && (
                                      <span
                                        style={{
                                          display: 'block',
                                          width: 11,
                                          height: 1.4,
                                          background: isSel ? '#FDE68A' : '#D4B26A',
                                          marginTop: 1.5,
                                        }}
                                      />
                                    )}
                                  </button>
                                )}
                              </>
                            );
                          })()}
                          {n.lyric && (
                            <span
                              style={{
                                position: 'absolute',
                                left: `${relPct}%`,
                                bottom: 2,
                                transform: 'translateX(-50%)',
                                fontSize: 10.5,
                                color: '#E2E8F0',
                                pointerEvents: 'none',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {n.lyric}
                            </span>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  if (fullscreen) {
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 180,
          background: '#090D16',
          padding: 16,
          overflowY: 'auto',
        }}
      >
        {editorBody}
      </div>
    );
  }

  return editorBody;
};
