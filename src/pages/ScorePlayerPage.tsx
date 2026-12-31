import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Square,
  RotateCcw,
  Rewind,
  FastForward,
  Repeat,
  Upload,
  Star,
  Download,
  Video,
  Drum,
  X,
  Guitar,
  Box,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  BUILTIN_SCORES,
  IMPORT_SAMPLES,
  UnifiedChord,
  UnifiedNote,
  UnifiedScore,
  exportScoreToAsciiTab,
  findNearestBarreVoicing,
  formatScoreTime,
  parseImportedScore,
} from '../score/unifiedScore';
import {
  DEFAULT_DRUM_DENSITY,
  DRUM_DENSITY_LABELS,
  DRUM_PART_LIST,
  DrumKitDensity,
  GUITAR_TONE_OPTIONS,
  PRESET_STRUM_PATTERNS,
  RHYTHM_STYLES,
} from '../music/progressionData';
import { getChordVoicings, voicingToMidiNotes } from '../music/chords';
import { Articulation, GuitarTone, audioEngine } from '../audio/audioEngine';
import { ScoreHudCard } from '../components/ScoreHudCard';
import { LiveFretboardView } from '../components/LiveFretboardView';
import {
  DEFAULT_3D_SETTINGS,
  PRESET_3D_ORIENTATION,
  ThreeDFretboardView,
  ThreeDOrientation,
  ThreeDSettings,
} from '../components/ThreeDFretboardView';
import { FavoriteItem } from '../components/MenuModal';

const SPEEDS = [0.5, 0.75, 1.0, 1.25];

interface ScorePlayerPageProps {
  onSaveFavorite: (title: string, detail: string, data?: Record<string, unknown>) => void;
  showToast: (msg: string) => void;
  restoreFavorite?: { fav: FavoriteItem; nonce: number } | null;
  externalScore?: { score: UnifiedScore; nonce: number } | null;
}

export const ScorePlayerPage: React.FC<ScorePlayerPageProps> = ({
  onSaveFavorite,
  showToast,
  restoreFavorite,
  externalScore,
}) => {
  const [viewMode, setViewMode] = useState<'live' | '3d'>('live');
  const [score, setScore] = useState<UnifiedScore>(BUILTIN_SCORES[0]);

  // Unified GuitarMaster Audio & Playback Controls
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [loop, setLoop] = useState<boolean>(true);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [timeSig, setTimeSig] = useState<'4/4' | '3/4' | '6/8'>('4/4');
  const [rhythmStyle, setRhythmStyle] = useState<string>('原聲 Pop');
  const [guitarTone, setGuitarTone] = useState<GuitarTone>('acoustic');
  const [strumPatternId, setStrumPatternId] = useState<string>('p-4-1');
  const [enableLeadAudio, setEnableLeadAudio] = useState<boolean>(true);
  const [enableChordStrum, setEnableChordStrum] = useState<boolean>(true);
  const [enableDrums, setEnableDrums] = useState<boolean>(false);
  const [guitarVol, setGuitarVol] = useState<number>(85);
  const [drumVol, setDrumVol] = useState<number>(70);
  const [drumDensity, setDrumDensity] = useState<DrumKitDensity>({ ...DEFAULT_DRUM_DENSITY });

  // 3D-only settings (only rendered in UI when viewMode === '3d')
  const [threeDSettings, setThreeDSettings] = useState<ThreeDSettings>({ ...DEFAULT_3D_SETTINGS });
  const [recordingMode, setRecordingMode] = useState<boolean>(false);

  // Per-section visibility toggles (Image 2 & Image 3)
  const [showControls, setShowControls] = useState<boolean>(true);
  const [showLiveTab, setShowLiveTab] = useState<boolean>(true);
  const [showLiveFretboard, setShowLiveFretboard] = useState<boolean>(true);
  const [showThreeDStage, setShowThreeDStage] = useState<boolean>(true);
  const [showThreeDSettings, setShowThreeDSettings] = useState<boolean>(true);
  const [showHud, setShowHud] = useState<boolean>(true);

  // Modals
  const [showImportModal, setShowImportModal] = useState<boolean>(false);
  const [showMixerModal, setShowMixerModal] = useState<boolean>(false);
  const [importFormat, setImportFormat] = useState<'auto' | 'tab' | 'staff' | 'jianpu' | 'json'>('auto');
  const [importText, setImportText] = useState<string>('');
  const [importBpm, setImportBpm] = useState<number>(96);

  // Playback refs for 60fps RAF scheduler
  const lastFrameRef = useRef<number | null>(null);
  const timeRef = useRef<number>(0);
  const triggeredNotesRef = useRef<Set<string>>(new Set());
  const lastStrumStepRef = useRef<number>(-1);
  const lastDrumStepRef = useRef<number>(-1);

  const activeStrumPattern = useMemo(() => {
    const list = PRESET_STRUM_PATTERNS.filter((p) => p.timeSig === timeSig);
    return list.find((p) => p.id === strumPatternId) || list[0] || PRESET_STRUM_PATTERNS[0];
  }, [timeSig, strumPatternId]);

  useEffect(() => {
    audioEngine.guitarVolume = guitarVol / 100;
    audioEngine.drumVolume = drumVol / 100;
  }, [guitarVol, drumVol]);

  // Load score transferred from ScoreRecognitionPage
  useEffect(() => {
    if (!externalScore?.score) return;
    setIsPlaying(false);
    setScore(externalScore.score);
    setTimeSig(externalScore.score.timeSig || '4/4');
    setThreeDSettings((prev) => ({
      ...prev,
      watermarkText: `${externalScore.score.title} · GuitarMaster`,
    }));
    setCurrentTime(0);
    timeRef.current = 0;
    triggeredNotesRef.current.clear();
  }, [externalScore?.nonce]);

  // Restore saved score favorite
  useEffect(() => {
    if (!restoreFavorite) return;
    const data = restoreFavorite.fav.data as { kind?: string; score?: UnifiedScore } | undefined;
    if (data?.kind === 'score' && data.score) {
      setIsPlaying(false);
      setScore(data.score);
      setTimeSig(data.score.timeSig || '4/4');
      setCurrentTime(0);
      timeRef.current = 0;
      triggeredNotesRef.current.clear();
      showToast(`已載入收藏樂譜：${data.score.title}`);
    }
  }, [restoreFavorite]);

  // Keyboard shortcuts: Space (play/pause), Left/Right (±2s), Esc (exit recording mode)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement ||
        document.activeElement instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seekTo(Math.max(0, timeRef.current - 2));
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seekTo(Math.min(score.duration, timeRef.current + 2));
      } else if (e.code === 'Escape' && recordingMode) {
        setRecordingMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [score.duration, recordingMode]);

  const seekTo = (t: number) => {
    const clamped = Math.max(0, Math.min(score.duration, t));
    timeRef.current = clamped;
    setCurrentTime(clamped);
    triggeredNotesRef.current.clear();
    lastStrumStepRef.current = -1;
    lastDrumStepRef.current = -1;
  };

  // Derive activeChord (with nearest barre voicing to nearby melody notes!), nextChord, activeNote
  const { activeChord, nextChord, activeNote } = useMemo(() => {
    let curChord: UnifiedChord | null = null;
    let nxtChord: UnifiedChord | null = null;
    for (let i = 0; i < score.chords.length; i++) {
      if (score.chords[i].time <= currentTime + 0.05) {
        curChord = score.chords[i];
        nxtChord = score.chords[i + 1] || null;
      } else {
        if (!curChord) nxtChord = score.chords[i];
        break;
      }
    }

    let curNote: UnifiedNote | null = null;
    for (let i = score.notes.length - 1; i >= 0; i--) {
      const n = score.notes[i];
      if (currentTime >= n.time - 0.02 && currentTime <= n.time + Math.max(0.35, n.duration)) {
        curNote = n;
        break;
      }
    }

    // Pick the barre/closed chord voicing closest to the melody notes in this chord's window
    if (curChord) {
      const cStart = curChord.time;
      const cEnd = nxtChord ? nxtChord.time : score.duration;
      const windowNotes = score.notes.filter(
        (n) => n.time >= cStart - 0.1 && n.time <= cEnd + 0.1 && n.fret > 0
      );
      const targetFret =
        windowNotes.length > 0
          ? windowNotes.reduce((sum, n) => sum + n.fret, 0) / windowNotes.length
          : curNote && curNote.fret > 0
          ? curNote.fret
          : 5;
      const nearest = findNearestBarreVoicing(curChord.rootSemitone, curChord.quality, targetFret);
      if (nearest) {
        curChord = { ...curChord, frets: [...nearest.frets] };
      }
    }

    return { activeChord: curChord, nextChord: nxtChord, activeNote: curNote };
  }, [score, currentTime]);

  // 60fps Unified Playback Loop driving GuitarMaster audioEngine
  useEffect(() => {
    if (!isPlaying) {
      lastFrameRef.current = null;
      return;
    }

    let rafId = 0;
    const beatsPerBar = timeSig === '3/4' ? 3 : timeSig === '6/8' ? 6 : 4;
    const barSec = (60 / Math.max(30, score.bpm)) * beatsPerBar;
    const strumStepSec = barSec / activeStrumPattern.steps.length;
    const drumStepSec = barSec / 8;

    const frame = (nowMs: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = nowMs;
      }
      const dt = Math.min(0.08, ((nowMs - lastFrameRef.current) / 1000) * playbackRate);
      lastFrameRef.current = nowMs;

      const prevT = timeRef.current;
      let nextT = prevT + dt;

      if (nextT >= score.duration) {
        if (loop) {
          nextT = 0;
          triggeredNotesRef.current.clear();
          lastStrumStepRef.current = -1;
          lastDrumStepRef.current = -1;
        } else {
          timeRef.current = score.duration;
          setCurrentTime(score.duration);
          setIsPlaying(false);
          return;
        }
      }

      // 1. Trigger lead notes falling in [prevT, nextT]
      if (enableLeadAudio) {
        for (let i = 0; i < score.notes.length; i++) {
          const n = score.notes[i];
          if (n.time > nextT) break;
          if (n.time >= prevT - 0.015 && !triggeredNotesRef.current.has(n.id)) {
            triggeredNotesRef.current.add(n.id);
            const prevNote = i > 0 ? score.notes[i - 1] : null;
            const art: Articulation =
              n.technique === 'h' ||
              n.technique === 'p' ||
              n.technique === '/' ||
              n.technique === '\\' ||
              n.technique === 'b' ||
              n.technique === 'x' ||
              n.technique === 'g'
                ? n.technique
                : n.technique === '~'
                ? 'v'
                : 'normal';
            const scaledDur = Math.max(0.24, n.duration / playbackRate);
            audioEngine.playGuitarNote(
              n.midi,
              guitarTone,
              undefined,
              scaledDur,
              n.technique === 'g' ? 0.40 : 0.88,
              {
                technique: art,
                fromMidi: (art === '/' || art === '\\') && prevNote ? prevNote.midi : undefined,
                vibrato: n.technique === '~' || scaledDur >= 0.85,
                sustain: scaledDur >= 0.75 || n.technique === '~',
              }
            );
          }
        }
      }

      // 2. Optional chord strumming on beat using GuitarMaster strum pattern
      if (enableChordStrum && score.chords.length > 0) {
        const stepIdx = Math.floor(nextT / strumStepSec);
        if (stepIdx !== lastStrumStepRef.current) {
          lastStrumStepRef.current = stepIdx;
          const action = activeStrumPattern.steps[stepIdx % activeStrumPattern.steps.length];
          if (action === 'D' || action === 'U') {
            let chordForStep: UnifiedChord | null = null;
            for (const c of score.chords) {
              if (c.time <= nextT + 0.04) chordForStep = c;
              else break;
            }
            if (chordForStep) {
              const nearbyNotes = score.notes.filter(
                (n) => Math.abs(n.time - nextT) <= 1.5 && n.fret > 0
              );
              const avgFret =
                nearbyNotes.length > 0
                  ? nearbyNotes.reduce((a, b) => a + b.fret, 0) / nearbyNotes.length
                  : 5;
              const voicing =
                findNearestBarreVoicing(chordForStep.rootSemitone, chordForStep.quality, avgFret) ||
                getChordVoicings(chordForStep.rootSemitone, chordForStep.quality, ['barre', 'open'])[0];
              if (voicing) {
                audioEngine.strumChord(
                  voicingToMidiNotes(voicing),
                  guitarTone,
                  action === 'D' ? 'down' : 'up',
                  undefined,
                  0.022,
                  Math.max(0.4, strumStepSec * 1.8),
                  0.45
                );
              }
            }
          }
        }
      }

      // 3. Optional drum groove
      if (enableDrums) {
        const dStep = Math.floor(nextT / drumStepSec);
        if (dStep !== lastDrumStepRef.current) {
          lastDrumStepRef.current = dStep;
          const eighth = dStep % 8;
          if (rhythmStyle === '節拍器') {
            if (eighth % 2 === 0) audioEngine.playMetronomeClick(eighth === 0 ? 'accent' : 'normal', 'wood');
          } else {
            if (drumDensity.kick > 0 && (eighth === 0 || (drumDensity.kick >= 2 && eighth === 4))) {
              audioEngine.playKick(undefined, eighth === 0 ? 0.85 : 0.68);
            }
            if (drumDensity.snare > 0 && (eighth === 2 || (drumDensity.snare >= 2 && eighth === 6))) {
              audioEngine.playSnare(undefined, 0.7);
            }
            if (drumDensity.hihat > 0 && (drumDensity.hihat >= 2 || eighth % 2 === 0)) {
              audioEngine.playHiHat(undefined, drumDensity.hihat === 3 && eighth === 7, 0.4);
            }
            if (drumDensity.tambourine > 0 && eighth % 2 === 0) {
              audioEngine.playTambourine(undefined, 0.35);
            }
            if (drumDensity.bongo > 0 && (eighth === 0 || eighth === 3 || eighth === 5)) {
              audioEngine.playBongo(undefined, eighth % 2 === 1, 0.58);
            }
          }
        }
      }

      timeRef.current = nextT;
      setCurrentTime(nextT);
      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    isPlaying,
    score,
    playbackRate,
    loop,
    enableLeadAudio,
    enableChordStrum,
    enableDrums,
    guitarTone,
    timeSig,
    activeStrumPattern,
    rhythmStyle,
    drumDensity,
  ]);

  const loadScore = (next: UnifiedScore) => {
    setIsPlaying(false);
    setScore(next);
    setTimeSig(next.timeSig || '4/4');
    setThreeDSettings((prev) => ({ ...prev, watermarkText: `${next.title} · GuitarMaster` }));
    timeRef.current = 0;
    setCurrentTime(0);
    triggeredNotesRef.current.clear();
  };

  return (
    <>
      {/* Top Mode Switcher & Action Bar */}
      <div
        className="card card-tight"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
      >
        {/* View Mode Switcher: 吉他指板 vs 3D 吉他 */}
        <div className="segmented" style={{ width: 240 }}>
          <button
            className={`segmented-btn ${viewMode === 'live' ? 'active-blue' : ''}`}
            onClick={() => setViewMode('live')}
          >
            <Guitar size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
            吉他指板
          </button>
          <button
            className={`segmented-btn ${viewMode === '3d' ? 'active-blue' : ''}`}
            onClick={() => setViewMode('3d')}
          >
            <Box size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
            3D 吉他
          </button>
        </div>

        {/* Source & Utility Actions */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            className="select-box"
            style={{ width: 155, height: 34, fontSize: 12.5 }}
            value={BUILTIN_SCORES.some((b) => b.id === score.id) ? score.id : '__custom__'}
            onChange={(e) => {
              const found = BUILTIN_SCORES.find((b) => b.id === e.target.value);
              if (found) loadScore(found);
            }}
          >
            {BUILTIN_SCORES.map((b) => (
              <option key={b.id} value={b.id}>
                示範：{b.title}
              </option>
            ))}
            {!BUILTIN_SCORES.some((b) => b.id === score.id) && (
              <option value="__custom__">目前：{score.title}</option>
            )}
          </select>

          <button className="btn btn-sm btn-outline-active" onClick={() => setShowImportModal(true)}>
            <Upload size={13} /> 匯入樂譜
          </button>
          {viewMode === '3d' && (
            <button
              className="btn btn-sm"
              onClick={() => setRecordingMode(true)}
              title="隱藏控制列，進入 9:16 純淨錄影模式"
            >
              <Video size={13} /> 純淨錄影
            </button>
          )}
          <button
            className="btn btn-icon btn-sm"
            title="收藏此樂譜（跨裝置同步）"
            onClick={() =>
              onSaveFavorite(
                `樂譜：${score.title}`,
                `${score.bpm} BPM · ${score.keyName} · ${score.notes.length} 音符`,
                { kind: 'score', score }
              )
            }
          >
            <Star size={14} />
          </button>
          <button
            className="btn btn-icon btn-sm"
            title="匯出 ASCII 六線譜 (.txt)"
            onClick={() => {
              const txt = exportScoreToAsciiTab(score);
              const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
              const u = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = u;
              a.download = `${score.title.replace(/\s+/g, '_')}.txt`;
              a.click();
              URL.revokeObjectURL(u);
              showToast('已匯出 ASCII 六線譜');
            }}
          >
            <Download size={14} />
          </button>
        </div>
      </div>

      {/* Section Visibility Toggle Bar (Toggle any block in Live / 3D mode) */}
      <div
        className="card card-tight"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          flexWrap: 'wrap',
          padding: '8px 12px',
        }}
      >
        <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 700, marginRight: 2 }}>
          區塊顯示：
        </span>
        {(
          viewMode === 'live'
            ? [
                { label: '播放與音色控制', active: showControls, toggle: () => setShowControls((v) => !v) },
                { label: '互動六線譜', active: showLiveTab, toggle: () => setShowLiveTab((v) => !v) },
                { label: '吉他指板', active: showLiveFretboard, toggle: () => setShowLiveFretboard((v) => !v) },
                { label: '和弦與進度資訊', active: showHud, toggle: () => setShowHud((v) => !v) },
              ]
            : [
                { label: '播放與音色控制', active: showControls, toggle: () => setShowControls((v) => !v) },
                { label: '3D 吉他舞台', active: showThreeDStage, toggle: () => setShowThreeDStage((v) => !v) },
                { label: '3D 舞台設定', active: showThreeDSettings, toggle: () => setShowThreeDSettings((v) => !v) },
                { label: '和弦與進度資訊', active: showHud, toggle: () => setShowHud((v) => !v) },
              ]
        ).map((item) => (
          <button
            key={item.label}
            className={`btn btn-sm ${item.active ? 'btn-outline-active' : ''}`}
            style={{
              height: 28,
              fontSize: 12,
              opacity: item.active ? 1 : 0.55,
            }}
            onClick={item.toggle}
          >
            {item.active ? <Eye size={12} /> : <EyeOff size={12} />}
            {item.label}
          </button>
        ))}
      </div>

      {/* GuitarMaster-style Unified Audio & Playback Control Card (Compact 1-row params + Transport + Beat/Progress Bar) */}
      {showControls && (() => {
        const beatsPerBar = timeSig === '3/4' ? 3 : timeSig === '6/8' ? 6 : 4;
        const secPerBeat = 60 / Math.max(30, score.bpm);
        const totalBeats = currentTime / secPerBeat;
        const currentBar = Math.floor(totalBeats / beatsPerBar) + 1;
        const currentBeatInBar = Math.floor(totalBeats % beatsPerBar);

        return (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {/* Row 1: Compact Single-Row Parameters (拍號 / 節奏 / 吉他 / 刷弦型 / 速度拉Bar / 混音) */}
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ width: 64, flexShrink: 0 }}>
                <div className="field-label" style={{ fontSize: 11, marginBottom: 3 }}>拍號</div>
                <select
                  className="select-box"
                  style={{ height: 34, fontSize: 12.5, padding: '0 22px 0 8px' }}
                  value={timeSig}
                  onChange={(e) => setTimeSig(e.target.value as '4/4' | '3/4' | '6/8')}
                >
                  <option value="4/4">4/4</option>
                  <option value="3/4">3/4</option>
                  <option value="6/8">6/8</option>
                </select>
              </div>

              <div style={{ width: 116, flexShrink: 0 }}>
                <div className="field-label" style={{ fontSize: 11, marginBottom: 3 }}>節奏</div>
                <select
                  className="select-box"
                  style={{ height: 34, fontSize: 12.5, padding: '0 24px 0 8px' }}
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

              <div style={{ width: 112, flexShrink: 0 }}>
                <div className="field-label" style={{ fontSize: 11, marginBottom: 3 }}>吉他</div>
                <select
                  className="select-box"
                  style={{ height: 34, fontSize: 12.5, padding: '0 24px 0 8px' }}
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

              <div style={{ width: 102, flexShrink: 0 }}>
                <div className="field-label" style={{ fontSize: 11, marginBottom: 3 }}>刷弦型</div>
                <select
                  className="select-box"
                  style={{ height: 34, fontSize: 12, padding: '0 22px 0 8px' }}
                  value={activeStrumPattern.id}
                  onChange={(e) => setStrumPatternId(e.target.value)}
                >
                  {PRESET_STRUM_PATTERNS.filter((p) => p.timeSig === timeSig).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.shortLabel}
                    </option>
                  ))}
                </select>
              </div>

              {/* Compact Speed Slider */}
              <div style={{ flex: '1 1 160px', maxWidth: 230, minWidth: 145 }}>
                <div
                  className="field-label"
                  style={{
                    fontSize: 11,
                    marginBottom: 3,
                    display: 'flex',
                    justifyContent: 'space-between',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span>速度 {Math.round(score.bpm * playbackRate)} BPM</span>
                  <span style={{ color: '#9CC1FF', fontWeight: 700 }}>{playbackRate.toFixed(2)}x</span>
                </div>
                <div style={{ height: 34, display: 'flex', alignItems: 'center' }}>
                  <input
                    type="range"
                    min={0.5}
                    max={1.5}
                    step={0.05}
                    value={playbackRate}
                    onChange={(e) => setPlaybackRate(Number(e.target.value))}
                    className="slider"
                  />
                </div>
              </div>

              {/* Mixer Button aligned with controls */}
              <div style={{ flexShrink: 0 }}>
                <div className="field-label" style={{ fontSize: 11, marginBottom: 3 }}>混音</div>
                <button
                  className="btn btn-outline-active"
                  style={{ height: 34, padding: '0 10px', fontSize: 12 }}
                  title="鼓組與音量混音"
                  onClick={() => setShowMixerModal(true)}
                >
                  <Drum size={15} />
                </button>
              </div>
            </div>

            {/* Row 2: Transport Bar */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <button className="btn btn-sm" onClick={() => seekTo(0)} title="從頭開始">
                <RotateCcw size={13} /> 從頭
              </button>
              <button className="btn btn-sm" onClick={() => seekTo(currentTime - 5)} title="倒退 5 秒">
                <Rewind size={13} /> -5s
              </button>
              <button
                className={`btn btn-sm ${isPlaying ? 'btn-primary' : 'btn-outline-active'}`}
                style={{ minWidth: 84 }}
                onClick={() => setIsPlaying((p) => !p)}
              >
                {isPlaying ? <Square size={13} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                {isPlaying ? '暫停' : '播放'}
              </button>
              <button className="btn btn-sm" onClick={() => seekTo(currentTime + 5)} title="前進 5 秒">
                <FastForward size={13} /> +5s
              </button>
              <button
                className={`btn btn-sm ${loop ? 'btn-outline-active' : ''}`}
                onClick={() => setLoop((v) => !v)}
              >
                <Repeat size={13} /> 循環
              </button>
              <button
                className={`btn btn-sm ${enableLeadAudio ? 'btn-outline-active' : ''}`}
                onClick={() => setEnableLeadAudio((v) => !v)}
              >
                主奏音
              </button>
              <button
                className={`btn btn-sm ${enableChordStrum ? 'btn-outline-active' : ''}`}
                onClick={() => setEnableChordStrum((v) => !v)}
              >
                和弦掃弦
              </button>
              <button
                className={`btn btn-sm ${enableDrums ? 'btn-outline-active' : ''}`}
                onClick={() => setEnableDrums((v) => !v)}
              >
                節奏鼓
              </button>
            </div>

            {/* Row 3: Beat Dots + Bar/Timecode + Progress Scrubber (Moved from ScoreHudCard Image 3) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, paddingTop: 2, borderTop: '1px solid var(--border-subtle)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong style={{ color: '#E8EEF8' }}>{timeSig}</strong>
                  <div style={{ display: 'flex', gap: 5 }}>
                    {Array.from({ length: beatsPerBar }).map((_, b) => (
                      <span
                        key={b}
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 999,
                          background: b === currentBeatInBar ? '#F5C953' : '#2C3A52',
                          boxShadow: b === currentBeatInBar ? '0 0 8px rgba(245, 201, 83, 0.7)' : 'none',
                        }}
                      />
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 10, color: 'var(--text-secondary)', fontFamily: 'ui-monospace, monospace' }}>
                  <span style={{ color: '#E8EEF8', fontWeight: 600 }}>
                    第 {String(currentBar).padStart(2, '0')} 小節
                  </span>
                  <span>
                    {formatScoreTime(currentTime)} / {formatScoreTime(score.duration)}
                  </span>
                </div>
              </div>

              <input
                type="range"
                min={0}
                max={Math.max(0.1, score.duration)}
                step={0.05}
                value={Math.min(currentTime, score.duration)}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="slider"
              />
            </div>
          </div>
        );
      })()}

      {/* Active View Mode Stage */}
      {viewMode === 'live' ? (
        (showLiveTab || showLiveFretboard) && (
          <LiveFretboardView
            score={score}
            currentTime={currentTime}
            activeChord={activeChord}
            showTab={showLiveTab}
            showFretboard={showLiveFretboard}
            onSelectNote={(n) => {
              seekTo(n.time);
              audioEngine.playGuitarNote(n.midi, guitarTone, undefined, 0.9, 0.85);
            }}
            onFretClick={(midi) => audioEngine.playGuitarNote(midi, guitarTone)}
          />
        )
      ) : (
        (showThreeDStage || showThreeDSettings) && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns:
                showThreeDStage && showThreeDSettings
                  ? 'minmax(0, 1.65fr) minmax(240px, 280px)'
                  : '1fr',
              gap: 12,
              alignItems: 'start',
            }}
          >
            {/* Large 3D Perspective Guitar Stage */}
            {showThreeDStage && (
              <div className="card" style={{ padding: 10 }}>
                <ThreeDFretboardView
                  score={score}
                  currentTime={currentTime}
                  activeChord={activeChord}
                  settings={threeDSettings}
                  recordingMode={recordingMode}
                  onExitRecordingMode={() => setRecordingMode(false)}
                  onNoteClick={(n) => {
                    seekTo(n.time);
                    audioEngine.playGuitarNote(n.midi, guitarTone, undefined, 0.9, 0.85);
                  }}
                />
              </div>
            )}

            {/* Compact 3D-Only Perspective & Stage Parameters (narrower panel so guitar is much bigger!) */}
            {showThreeDSettings && (
              <div className="card card-tight" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 13.5, fontWeight: 700, color: '#9CC1FF' }}>3D 吉他與舞台設定</span>
              <button
                className="btn btn-sm"
                style={{ padding: '0 8px', height: 26, fontSize: 11.5 }}
                onClick={() =>
                  setThreeDSettings((prev) => ({
                    ...prev,
                    ...PRESET_3D_ORIENTATION[prev.orientation || 'right'],
                  }))
                }
              >
                <RotateCcw size={11} /> 重設
              </button>
            </div>

            {/* Guitar Appearance (Acoustic vs Electric) */}
            <div>
              <div className="field-label">吉他外觀</div>
              <div className="segmented">
                <button
                  className={`segmented-btn ${threeDSettings.guitarStyle === 'acoustic-cutaway' ? 'active-blue' : ''}`}
                  style={{ fontSize: 12, padding: '6px 4px' }}
                  onClick={() =>
                    setThreeDSettings((prev) => ({ ...prev, guitarStyle: 'acoustic-cutaway' }))
                  }
                >
                  木吉他
                </button>
                <button
                  className={`segmented-btn ${threeDSettings.guitarStyle === 'electric-left' ? 'active-blue' : ''}`}
                  style={{ fontSize: 12, padding: '6px 4px' }}
                  onClick={() =>
                    setThreeDSettings((prev) => ({ ...prev, guitarStyle: 'electric-left' }))
                  }
                >
                  電吉他
                </button>
              </div>
            </div>

            {/* Guitar Orientation: 左向 / 右向 / 直式 (all consistently showing frets 1–15) */}
            <div>
              <div className="field-label">方向（1–15 格可視）</div>
              <div className="segmented">
                {(
                  [
                    ['left', '左向'],
                    ['right', '右向'],
                    ['vertical', '直式'],
                  ] as [ThreeDOrientation, string][]
                ).map(([ori, lbl]) => (
                  <button
                    key={ori}
                    className={`segmented-btn ${threeDSettings.orientation === ori ? 'active-blue' : ''}`}
                    style={{ fontSize: 12, padding: '6px 4px' }}
                    onClick={() =>
                      setThreeDSettings((prev) => ({ ...prev, ...PRESET_3D_ORIENTATION[ori] }))
                    }
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <label className="check-label" style={{ justifyContent: 'space-between' }}>
              <span>鏡頭自動追蹤音符（防止跑出畫面）</span>
              <input
                type="checkbox"
                checked={threeDSettings.autoTrack}
                onChange={(e) =>
                  setThreeDSettings((prev) => ({ ...prev, autoTrack: e.target.checked }))
                }
              />
            </label>

            {(
              [
                ['perspective', '透視深度', 500, 1400, 10, 'px'],
                ['rotateX', '俯仰角 (X)', 0, 60, 1, '°'],
                ['rotateZ', '斜轉角 (Z)', -90, 90, 1, '°'],
                ['scale', '縮放比例', 0.45, 1.6, 0.02, 'x'],
                ['offsetX', '水平偏移', -240, 240, 4, 'px'],
                ['offsetY', '垂直偏移', -120, 260, 4, 'px'],
              ] as const
            ).map(([key, label, min, max, step, unit]) => (
              <div
                key={key}
                style={{ display: 'grid', gridTemplateColumns: '68px 1fr 44px', alignItems: 'center', gap: 6 }}
              >
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{label}</span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={threeDSettings[key]}
                  onChange={(e) =>
                    setThreeDSettings((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                  }
                  className="slider"
                />
                <span style={{ fontSize: 11, textAlign: 'right', fontFamily: 'ui-monospace, monospace' }}>
                  {key === 'scale' ? threeDSettings[key].toFixed(2) : threeDSettings[key]}
                  {unit}
                </span>
              </div>
            ))}

            <div style={{ height: 1, background: 'var(--border-subtle)' }} />

            <div className="grid-2">
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={threeDSettings.showTopTab}
                  onChange={(e) =>
                    setThreeDSettings((prev) => ({ ...prev, showTopTab: e.target.checked }))
                  }
                />
                頂部六線譜
              </label>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={threeDSettings.showChordCard}
                  onChange={(e) =>
                    setThreeDSettings((prev) => ({ ...prev, showChordCard: e.target.checked }))
                  }
                />
                和弦圖卡片
              </label>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={threeDSettings.showTrail}
                  onChange={(e) =>
                    setThreeDSettings((prev) => ({ ...prev, showTrail: e.target.checked }))
                  }
                />
                白色連線軌跡
              </label>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={threeDSettings.showWatermark}
                  onChange={(e) =>
                    setThreeDSettings((prev) => ({ ...prev, showWatermark: e.target.checked }))
                  }
                />
                頂部浮水印
              </label>
            </div>

            <div>
              <div className="field-label">頂部浮水印文字</div>
              <input
                type="text"
                className="select-box"
                style={{ width: '100%', backgroundImage: 'none' }}
                value={threeDSettings.watermarkText}
                onChange={(e) =>
                  setThreeDSettings((prev) => ({ ...prev, watermarkText: e.target.value }))
                }
              />
            </div>

            <button className="btn btn-primary" onClick={() => setRecordingMode(true)}>
              <Video size={14} /> 進入純淨預覽 / 錄影模式
            </button>
          </div>
            )}
        </div>
        )
      )}

      {/* Moved to Bottom (Image 1): Live Song HUD Card */}
      {showHud && (
        <ScoreHudCard
          score={score}
          activeChord={activeChord}
          nextChord={nextChord}
          activeNote={activeNote}
          playbackRate={playbackRate}
          onCycleSpeed={() => {
            const idx = SPEEDS.findIndex((s) => Math.abs(s - playbackRate) < 0.03);
            setPlaybackRate(SPEEDS[(idx + 1) % SPEEDS.length]);
          }}
        />
      )}

      {/* Multi-format Score Import Modal */}
      {showImportModal && (
        <div className="modal-backdrop" onClick={() => setShowImportModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>匯入多格式樂譜（TAB / 五線譜 / 簡譜 / JSON）</h3>
              <button className="btn btn-icon btn-sm" onClick={() => setShowImportModal(false)}>
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              {(
                [
                  ['auto', '自動偵測'],
                  ['tab', '六線譜 TAB'],
                  ['jianpu', '簡譜 1234567'],
                  ['staff', 'ABC / MusicXML'],
                  ['json', 'JSON (AINote/收藏)'],
                ] as const
              ).map(([fmt, lbl]) => (
                <button
                  key={fmt}
                  className={`btn btn-sm ${importFormat === fmt ? 'btn-primary' : ''}`}
                  onClick={() => setImportFormat(fmt)}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              <button
                className="btn btn-sm"
                onClick={() => {
                  setImportFormat('tab');
                  setImportText(IMPORT_SAMPLES.tab.content);
                  setImportBpm(IMPORT_SAMPLES.tab.bpm);
                }}
              >
                填入六線譜範例
              </button>
              <button
                className="btn btn-sm"
                onClick={() => {
                  setImportFormat('jianpu');
                  setImportText(IMPORT_SAMPLES.jianpu.content);
                  setImportBpm(IMPORT_SAMPLES.jianpu.bpm);
                }}
              >
                填入簡譜範例
              </button>
              <button
                className="btn btn-sm"
                onClick={() => {
                  setImportFormat('staff');
                  setImportText(IMPORT_SAMPLES.staff.content);
                  setImportBpm(IMPORT_SAMPLES.staff.bpm);
                }}
              >
                填入五線譜範例
              </button>
              <label className="btn btn-sm btn-outline-active" style={{ cursor: 'pointer' }}>
                <Upload size={12} /> 上傳檔案
                <input
                  type="file"
                  accept=".txt,.tab,.abc,.xml,.musicxml,.json"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    f.text().then((txt) => {
                      try {
                        const parsed = parseImportedScore(txt, 'auto', f.name, importBpm);
                        loadScore(parsed);
                        setShowImportModal(false);
                        showToast(`已匯入：${parsed.title}`);
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : '匯入解析失敗');
                      }
                    });
                  }}
                />
              </label>
            </div>

            <textarea
              className="select-box"
              style={{
                width: '100%',
                minHeight: 170,
                fontFamily: 'ui-monospace, monospace',
                fontSize: 12,
                backgroundImage: 'none',
                padding: 10,
                resize: 'vertical',
              }}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="貼上六線譜、簡譜、ABC 五線譜、MusicXML 或 JSON..."
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>預設 BPM</span>
                <input
                  type="number"
                  className="select-box"
                  style={{ width: 72, height: 30, backgroundImage: 'none' }}
                  value={importBpm}
                  onChange={(e) => setImportBpm(Number(e.target.value) || 96)}
                />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn" onClick={() => setShowImportModal(false)}>
                  取消
                </button>
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    if (!importText.trim()) return;
                    try {
                      const parsed = parseImportedScore(importText, importFormat, '', importBpm);
                      loadScore(parsed);
                      setShowImportModal(false);
                      showToast(`已載入樂譜：${parsed.title}（${parsed.notes.length} 音符）`);
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : '解析失敗，請確認格式');
                    }
                  }}
                >
                  解析並載入
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Drum & Volume Mixer Modal */}
      {showMixerModal && (
        <div className="modal-backdrop" onClick={() => setShowMixerModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>吉他與鼓組混音</h3>
              <button className="btn btn-icon btn-sm" onClick={() => setShowMixerModal(false)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '64px 1fr 44px', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 13 }}>吉他</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={guitarVol}
                  onChange={(e) => setGuitarVol(Number(e.target.value))}
                  className="slider"
                />
                <span style={{ fontSize: 12.5, textAlign: 'right' }}>{guitarVol}%</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '64px 1fr 44px', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 13 }}>鼓組</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={drumVol}
                  onChange={(e) => setDrumVol(Number(e.target.value))}
                  className="slider"
                />
                <span style={{ fontSize: 12.5, textAlign: 'right' }}>{drumVol}%</span>
              </div>
              <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />
              <div style={{ display: 'grid', gridTemplateColumns: '76px 1fr', gap: 8, fontSize: 11, color: 'var(--text-secondary)' }}>
                <span />
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  {DRUM_DENSITY_LABELS.map((l) => (
                    <span key={l}>{l}</span>
                  ))}
                </div>
              </div>
              {DRUM_PART_LIST.map((p) => (
                <div key={p.key} style={{ display: 'grid', gridTemplateColumns: '76px 1fr', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{p.label}</span>
                  <input
                    type="range"
                    min={0}
                    max={3}
                    step={1}
                    value={drumDensity[p.key]}
                    onChange={(e) =>
                      setDrumDensity((prev) => ({ ...prev, [p.key]: Number(e.target.value) }))
                    }
                    className="slider"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
