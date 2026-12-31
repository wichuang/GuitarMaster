import { STANDARD_TUNING_MIDI } from '../music/theory';

export interface ParsedGpTrack {
  index: number;
  name: string;
  noteCount: number;
  notes: Record<string, unknown>[];
  chords: Record<string, unknown>[];
  duration: number;
}

export interface ParsedGpResult {
  title: string;
  artist: string;
  bpm: number;
  key: string;
  timeSig: '4/4' | '3/4' | '6/8';
  engine: string;
  tracks: ParsedGpTrack[];
  notes: Record<string, unknown>[];
  chords: Record<string, unknown>[];
  duration: number;
}

const ACCIDENTALS_TO_MAJOR_KEY: Record<number, string> = {
  [-7]: 'Cb',
  [-6]: 'Gb',
  [-5]: 'Db',
  [-4]: 'Ab',
  [-3]: 'Eb',
  [-2]: 'Bb',
  [-1]: 'F',
  0: 'C',
  1: 'G',
  2: 'D',
  3: 'A',
  4: 'E',
  5: 'B',
  6: 'F#',
  7: 'C#',
};

const ACCIDENTALS_TO_MINOR_KEY: Record<number, string> = {
  [-7]: 'Abm',
  [-6]: 'Ebm',
  [-5]: 'Bbm',
  [-4]: 'Fm',
  [-3]: 'Cm',
  [-2]: 'Gm',
  [-1]: 'Dm',
  0: 'Am',
  1: 'Em',
  2: 'Bm',
  3: 'F#m',
  4: 'C#m',
  5: 'G#m',
  6: 'D#m',
  7: 'A#m',
};

function keySignatureToName(ks: number | undefined, ksType: number | undefined): string {
  const acc = typeof ks === 'number' ? ks : 0;
  // alphaTab KeySignatureType: 0 = Major, 1 = Minor
  if (ksType === 1) {
    return ACCIDENTALS_TO_MINOR_KEY[acc] || 'Am';
  }
  return ACCIDENTALS_TO_MAJOR_KEY[acc] || 'C';
}

function midiToGuitarStringFret(midi: number): { string: number; fret: number } {
  let clamped = midi;
  while (clamped < 40) clamped += 12;
  while (clamped > 84) clamped -= 12;
  for (let sNum = 1; sNum <= 6; sNum++) {
    const f = clamped - STANDARD_TUNING_MIDI[6 - sNum];
    if (f >= 0 && f <= 15) return { string: sNum, fret: f };
  }
  return { string: 1, fret: Math.max(0, Math.min(20, clamped - 64)) };
}

/**
 * Battle-tested browser-native Guitar Pro parser powered by @coderline/alphatab
 * (lazy-loaded on demand). Handles quirky real-world .gp3, .gp4, .gp5, .gpx, and .gp files
 * (including trailing padding bytes and duplicate track tempo markers) with zero backend needed!
 */
export async function parseGuitarProFileInBrowser(file: File): Promise<ParsedGpResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const alphaTab = await import('@coderline/alphatab');
  const settings = new alphaTab.Settings();
  const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);

  const baseBpm = Math.max(30, Math.min(260, Math.round(score.tempo || 100)));
  const firstMb = score.masterBars[0];
  const key = keySignatureToName(firstMb?.keySignature, firstMb?.keySignatureType);
  const num = firstMb?.timeSignatureNumerator || 4;
  const den = firstMb?.timeSignatureDenominator || 4;
  const timeSig: '4/4' | '3/4' | '6/8' =
    num === 3 && den === 4 ? '3/4' : num === 6 && den === 8 ? '6/8' : '4/4';

  // Build cumulative masterBar start time in seconds (respecting per-bar tempo automations)
  const TICKS_PER_QUARTER = 960;
  const barStartSec: number[] = [];
  const barBpm: number[] = [];
  let runningSec = 0;
  let curBpm = baseBpm;
  for (const mb of score.masterBars) {
    if (mb.tempoAutomation && mb.tempoAutomation.value > 0) {
      curBpm = Math.max(30, Math.min(260, mb.tempoAutomation.value));
    }
    barStartSec.push(runningSec);
    barBpm.push(curBpm);
    const barDurTicks = mb.calculateDuration();
    runningSec += (barDurTicks / TICKS_PER_QUARTER) * (60 / curBpm);
  }

  const tracksOut: ParsedGpTrack[] = [];

  for (let tIdx = 0; tIdx < score.tracks.length; tIdx++) {
    const track = score.tracks[tIdx];
    const staff = track.staves[0];
    if (!staff || staff.isPercussion || track.playbackInfo?.primaryChannel === 9) {
      continue;
    }

    const stringCount = staff.tuning?.length || 6;
    const notesOut: Record<string, unknown>[] = [];
    const chordsOut: Record<string, unknown>[] = [];
    const seenChordKey = new Set<string>();
    let maxTime = 0;

    for (let bIdx = 0; bIdx < staff.bars.length; bIdx++) {
      const bar = staff.bars[bIdx];
      const mStart = barStartSec[bIdx] ?? 0;
      const bpmHere = barBpm[bIdx] ?? baseBpm;
      const secPerTick = 60 / bpmHere / TICKS_PER_QUARTER;

      // Primary voice (voice 0) — fallback to first non-empty voice
      const voice = bar.voices.find((v) => !v.isEmpty) || bar.voices[0];
      if (!voice) continue;

      for (const beat of voice.beats) {
        const beatStartSec = Number((mStart + (beat.playbackStart || 0) * secPerTick).toFixed(3));
        const beatDurSec = Number(Math.max(0.12, (beat.playbackDuration || 480) * secPerTick).toFixed(3));

        // Extract chord name attached to this beat
        if (beat.chord?.name) {
          const cKey = `${beatStartSec.toFixed(2)}:${beat.chord.name}`;
          if (!seenChordKey.has(cKey)) {
            seenChordKey.add(cKey);
            chordsOut.push({ time: beatStartSec, chord: beat.chord.name });
          }
        }

        if (beat.isRest || !beat.notes || beat.notes.length === 0) continue;

        const beatLyric = beat.lyrics && beat.lyrics[0] ? String(beat.lyrics[0]).trim() : '';

        for (let nIdx = 0; nIdx < beat.notes.length; nIdx++) {
          const note = beat.notes[nIdx];
          if (note.isTieDestination) continue;

          let sNum: number;
          let fret: number;
          if (note.isStringed && note.string >= 1) {
            // alphaTab: string 1 = lowest (thickest E), string N = highest (thinnest e)
            // GuitarMaster: string 1 = highest (e), string 6 = lowest (E)
            sNum = Math.max(1, Math.min(6, stringCount - note.string + 1));
            fret = Math.max(0, Math.min(22, note.fret || 0));
          } else {
            const pos = midiToGuitarStringFret(note.realValue || 64);
            sNum = pos.string;
            fret = pos.fret;
          }

          let technique = '';
          if (note.isDead) technique = 'x';
          else if (note.isGhost) technique = 'g';
          else if (note.hasBend) technique = 'b';
          else if (note.vibrato && Number(note.vibrato) !== 0) technique = '~';
          else if (note.slideOutType && Number(note.slideOutType) !== 0) {
            technique = Number(note.slideOutType) === 4 ? '\\' : '/';
          } else if (note.slideInType && Number(note.slideInType) !== 0) {
            technique = Number(note.slideInType) === 2 ? '\\' : '/';
          } else if (note.isHammerPullOrigin) {
            technique = note.hammerPullDestination && note.hammerPullDestination.fret < note.fret ? 'p' : 'h';
          }

          maxTime = Math.max(maxTime, beatStartSec + beatDurSec);
          notesOut.push({
            time: beatStartSec,
            duration: beatDurSec,
            string: sNum,
            fret,
            technique,
            lyric: nIdx === 0 ? beatLyric : '',
          });
        }
      }
    }

    if (notesOut.length > 0) {
      tracksOut.push({
        index: tIdx,
        name: track.name?.trim() || `Track ${tIdx + 1}`,
        noteCount: notesOut.length,
        notes: notesOut,
        chords: chordsOut,
        duration: Number((maxTime + 1.0).toFixed(2)),
      });
    }
  }

  if (tracksOut.length === 0) {
    throw new Error('此 Guitar Pro 檔案中沒有可讀取的吉他／旋律音軌。');
  }

  const best = tracksOut.reduce((acc, cur) => (cur.noteCount > acc.noteCount ? cur : acc), tracksOut[0]);
  const fallbackTitle = file.name.replace(/\.[^.]+$/, '') || 'Guitar Pro 樂譜';

  return {
    title: score.title?.trim() || fallbackTitle,
    artist: score.artist?.trim() || '',
    bpm: baseBpm,
    key,
    timeSig,
    engine: `Guitar Pro (alphaTab) · ${best.name}`,
    tracks: tracksOut,
    notes: best.notes,
    chords: best.chords,
    duration: best.duration,
  };
}
