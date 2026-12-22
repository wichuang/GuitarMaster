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
  GripVertical,
  Drum,
  X,
} from 'lucide-react';
import {
  DISPLAY_NOTES,
  SCALES,
  CAGED_COLORS,
  CagedLetter,
  ChordQuality,
  STANDARD_TUNING_MIDI,
  INTERVAL_LABELS,
  getScaleById,
  semitoneToNote,
  formatChordSymbol,
} from '../music/theory';
import { getChordVoicings, voicingToMidiNotes } from '../music/chords';
import { getCagedPositions } from '../music/caged';
import { ChordDiagram, DiagramLabelMode } from '../components/ChordDiagram';
import { HorizontalFretboard, FretDot } from '../components/HorizontalFretboard';
import { audioEngine, GuitarTone } from '../audio/audioEngine';

interface ProgressionSlot {
  id: string;
  degree: string;
  rootSemitone: number;
  quality: ChordQuality;
  voicingIdx: number;
  locked: boolean;
}

interface ProgressionPreset {
  style: string;
  mode: string;
  scaleId: string;
  slots: { degree: string; offset: number; quality: ChordQuality }[];
}

const STYLE_PRESETS: Record<string, ProgressionPreset[]> = {
  藍調: [
    {
      style: '藍調',
      mode: '小調',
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
      mode: '屬七',
      scaleId: 'minor-blues',
      slots: [
        { degree: 'I7', offset: 0, quality: '7' },
        { degree: 'IV7', offset: 5, quality: '7' },
        { degree: 'I7', offset: 0, quality: '7' },
        { degree: 'V7', offset: 7, quality: '7' },
      ],
    },
  ],
  流行: [
    {
      style: '流行',
      mode: '大調',
      scaleId: 'major',
      slots: [
        { degree: 'I', offset: 0, quality: 'maj' },
        { degree: 'V', offset: 7, quality: 'maj' },
        { degree: 'vi', offset: 9, quality: 'min' },
        { degree: 'IV', offset: 5, quality: 'maj' },
      ],
    },
    {
      style: '流行',
      mode: '大調',
      scaleId: 'major',
      slots: [
        { degree: 'I', offset: 0, quality: 'maj' },
        { degree: 'vi', offset: 9, quality: 'min' },
        { degree: 'IV', offset: 5, quality: 'maj' },
        { degree: 'V', offset: 7, quality: 'maj' },
      ],
    },
  ],
  搖滾: [
    {
      style: '搖滾',
      mode: '大調',
      scaleId: 'major-pentatonic',
      slots: [
        { degree: 'I', offset: 0, quality: 'maj' },
        { degree: 'bVII', offset: 10, quality: 'maj' },
        { degree: 'IV', offset: 5, quality: 'maj' },
        { degree: 'I', offset: 0, quality: 'maj' },
      ],
    },
  ],
  爵士: [
    {
      style: '爵士',
      mode: '大調',
      scaleId: 'major',
      slots: [
        { degree: 'ii7', offset: 2, quality: 'min7' },
        { degree: 'V7', offset: 7, quality: '7' },
        { degree: 'Imaj7', offset: 0, quality: 'maj7' },
        { degree: 'vi7', offset: 9, quality: 'min7' },
      ],
    },
  ],
  民謠: [
    {
      style: '民謠',
      mode: '大調',
      scaleId: 'major',
      slots: [
        { degree: 'I', offset: 0, quality: 'maj' },
        { degree: 'IV', offset: 5, quality: 'maj' },
        { degree: 'I', offset: 0, quality: 'maj' },
        { degree: 'V', offset: 7, quality: 'maj' },
      ],
    },
  ],
};

const STRUM_PATTERNS: Record<string, { label: string; steps: ('D' | 'U' | '-')[] }> = {
  'DDUUDU': { label: 'D D U U D U', steps: ['D', '-', 'D', 'U', '-', 'U', 'D', 'U'] },
  'DDDD': { label: 'D D D D', steps: ['D', '-', 'D', '-', 'D', '-', 'D', '-'] },
  'DUDUDUDU': { label: 'D U D U D U D U', steps: ['D', 'U', 'D', 'U', 'D', 'U', 'D', 'U'] },
  'WALTZ': { label: 'D D U (3/4)', steps: ['D', '-', 'D', 'U', 'D', 'U'] },
};

interface ProgressionPageProps {
  onSaveFavorite: (title: string, detail: string) => void;
  showToast: (msg: string) => void;
}

export const ProgressionPage: React.FC<ProgressionPageProps> = ({ onSaveFavorite, showToast }) => {
  const [keyFilter, setKeyFilter] = useState<string>('全部');
  const [modeFilter, setModeFilter] = useState<string>('自動');
  const [styleFilter, setStyleFilter] = useState<string>('全部');
  const [shapeFilter, setShapeFilter] = useState<'open-barre' | 'open' | 'barre'>('open-barre');
  const [colorFilter, setColorFilter] = useState<'basic' | 'sevenths' | 'extended'>('basic');
  const [timeSig, setTimeSig] = useState<'4/4' | '3/4' | '6/8'>('4/4');
  const [rhythmStyle, setRhythmStyle] = useState<string>('原聲 Pop');
  const [guitarTone, setGuitarTone] = useState<GuitarTone>('acoustic');
  const [strumKey, setStrumKey] = useState<string>('DDUUDU');
  const [bpm, setBpm] = useState<number>(92);

  // Active progression state (default matches screenshot: E 藍調 Em - Am - B - Em)
  const [activeKeySemitone, setActiveKeySemitone] = useState<number>(4); // E
  const [activeTitle, setActiveTitle] = useState<string>('E 藍調');
  const [chordCount, setChordCount] = useState<number>(4);
  const [slots, setSlots] = useState<ProgressionSlot[]>([
    { id: 's1', degree: 'i', rootSemitone: 4, quality: 'min', voicingIdx: 0, locked: false },
    { id: 's2', degree: 'iv', rootSemitone: 9, quality: 'min', voicingIdx: 0, locked: false },
    { id: 's3', degree: 'V', rootSemitone: 11, quality: 'maj', voicingIdx: 0, locked: false },
    { id: 's4', degree: 'i', rootSemitone: 4, quality: 'min', voicingIdx: 0, locked: false },
  ]);

  // Playback state
  const [enableDrums, setEnableDrums] = useState<boolean>(true);
  const [enableChords, setEnableChords] = useState<boolean>(true);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [activeSlotIdx, setActiveSlotIdx] = useState<number>(-1);
  const [activeBeat, setActiveBeat] = useState<number>(-1);
  const [diagramLabelMode, setDiagramLabelMode] = useState<DiagramLabelMode>('fingers');
  const [showMixerModal, setShowMixerModal] = useState<boolean>(false);
  const [guitarVol, setGuitarVol] = useState<number>(85);
  const [drumVol, setDrumVol] = useState<number>(70);
  const [editingSlotIdx, setEditingSlotIdx] = useState<number | null>(null);
  const [zoomedSlotIdx, setZoomedSlotIdx] = useState<number | null>(null);

  // Lower panel: Scale / Chord fretboard
  const [lowerTab, setLowerTab] = useState<'scale' | 'chord'>('scale');
  const [selectedScaleId, setSelectedScaleId] = useState<string>('minor-blues');
  const [scaleDisplayTab, setScaleDisplayTab] = useState<'mode' | 'pentatonic' | 'shape'>('mode');
  const [cagedFilter, setCagedFilter] = useState<'ALL' | CagedLetter>('ALL');
  const [fretLabelMode, setFretLabelMode] = useState<'intervals' | 'notes'>('intervals');

  // Drag reorder
  const dragIndexRef = useRef<number | null>(null);
  const playTimerRef = useRef<number | null>(null);
  const stepCounterRef = useRef<number>(0);

  const beatsPerMeasure = timeSig === '3/4' ? 3 : timeSig === '6/8' ? 6 : 4;

  // Apply volume updates
  useEffect(() => {
    audioEngine.guitarVolume = guitarVol / 100;
    audioEngine.drumVolume = drumVol / 100;
  }, [guitarVol, drumVol]);

  // Playback loop
  useEffect(() => {
    if (!isPlaying) {
      if (playTimerRef.current) window.clearInterval(playTimerRef.current);
      setActiveSlotIdx(-1);
      setActiveBeat(-1);
      return;
    }

    const eighthMs = (60 / bpm / 2) * 1000;
    const stepsPerBar = beatsPerMeasure * 2;
    stepCounterRef.current = 0;

    const tick = () => {
      const step = stepCounterRef.current;
      const barIdx = Math.floor(step / stepsPerBar) % slots.length;
      const stepInBar = step % stepsPerBar;
      const beatInBar = Math.floor(stepInBar / 2);

      setActiveSlotIdx(barIdx);
      setActiveBeat(beatInBar);

      const slot = slots[barIdx];
      const voicings = getChordVoicings(slot.rootSemitone, slot.quality, shapeFilter);
      const voicing = voicings[slot.voicingIdx % voicings.length];
      const midiNotes = voicingToMidiNotes(voicing);

      // Guitar strumming
      if (enableChords) {
        const pattern = STRUM_PATTERNS[strumKey]?.steps || STRUM_PATTERNS['DDUUDU'].steps;
        const strumAction = pattern[stepInBar % pattern.length];
        if (strumAction === 'D' || strumAction === 'U') {
          audioEngine.strumChord(
            midiNotes,
            guitarTone,
            strumAction === 'D' ? 'down' : 'up',
            undefined,
            0.022,
            stepInBar === 0 ? 1.5 : 0.75,
            stepInBar === 0 ? 0.85 : 0.62
          );
        }
      }

      // Drum beat
      if (enableDrums) {
        if (stepInBar === 0) {
          audioEngine.playKick();
          audioEngine.playHiHat(undefined, false, 0.55);
        } else if (stepInBar === 4 && beatsPerMeasure === 4) {
          audioEngine.playSnare();
          audioEngine.playHiHat(undefined, false, 0.5);
        } else if (stepInBar === 2 && beatsPerMeasure === 3) {
          audioEngine.playSnare(undefined, 0.55);
        } else if (stepInBar % 2 === 0) {
          audioEngine.playHiHat(undefined, false, 0.45);
          if (stepInBar === 6 && rhythmStyle === '搖滾') audioEngine.playKick(undefined, 0.7);
        } else if (rhythmStyle !== '簡約') {
          audioEngine.playHiHat(undefined, false, 0.25);
        }
      }

      stepCounterRef.current += 1;
    };

    tick();
    playTimerRef.current = window.setInterval(tick, eighthMs);
    return () => {
      if (playTimerRef.current) window.clearInterval(playTimerRef.current);
    };
  }, [isPlaying, bpm, slots, shapeFilter, enableChords, enableDrums, guitarTone, strumKey, beatsPerMeasure, rhythmStyle]);

  const handleGenerate = () => {
    const keySemi =
      keyFilter === '全部'
        ? Math.floor(Math.random() * 12)
        : DISPLAY_NOTES.indexOf(keyFilter as (typeof DISPLAY_NOTES)[number]);

    const styleNames = Object.keys(STYLE_PRESETS);
    const chosenStyle =
      styleFilter === '全部' ? styleNames[Math.floor(Math.random() * styleNames.length)] : styleFilter;
    const presetList = STYLE_PRESETS[chosenStyle] || STYLE_PRESETS['流行'];
    const preset = presetList[Math.floor(Math.random() * presetList.length)];

    const nextSlots: ProgressionSlot[] = [];
    for (let i = 0; i < chordCount; i++) {
      if (slots[i]?.locked) {
        nextSlots.push(slots[i]);
      } else {
        const tpl = preset.slots[i % preset.slots.length];
        let quality: ChordQuality = tpl.quality;
        if (colorFilter === 'sevenths') {
          if (quality === 'maj') quality = i === 2 ? '7' : 'maj7';
          else if (quality === 'min') quality = 'min7';
        } else if (colorFilter === 'extended') {
          if (quality === 'maj') quality = 'maj9';
          else if (quality === 'min') quality = 'min9';
          else if (quality === '7') quality = '9';
        }
        nextSlots.push({
          id: `slot-${i}-${Date.now()}`,
          degree: tpl.degree,
          rootSemitone: (keySemi + tpl.offset) % 12,
          quality,
          voicingIdx: 0,
          locked: false,
        });
      }
    }

    setActiveKeySemitone(keySemi);
    setActiveTitle(`${semitoneToNote(keySemi)} ${chosenStyle}`);
    setSelectedScaleId(modeFilter === '大調' ? 'major' : modeFilter === '小調' ? 'minor' : preset.scaleId);
    setSlots(nextSlots);
    showToast(`已生成 ${semitoneToNote(keySemi)} ${chosenStyle} 和弦進行`);
  };

  const handleReset = () => {
    setIsPlaying(false);
    setKeyFilter('全部');
    setModeFilter('自動');
    setStyleFilter('全部');
    setColorFilter('basic');
    setBpm(92);
    setActiveKeySemitone(4);
    setActiveTitle('E 藍調');
    setSelectedScaleId('minor-blues');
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

  // Build lower fretboard dots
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
        activeKeySemitone,
        activeScale.id.includes('minor') || activeScale.id.includes('dorian'),
        activeScale.intervals
      ),
    [activeKeySemitone, activeScale]
  );

  const selectedCagedObj =
    cagedFilter === 'ALL' ? null : cagedPositions.find((p) => p.letter === cagedFilter) || null;

  const fretboardDots: FretDot[] = useMemo(() => {
    const dots: FretDot[] = [];
    const targetChord = slots[activeSlotIdx >= 0 ? activeSlotIdx : 0];

    for (let s = 0; s < 6; s++) {
      for (let f = 0; f <= 16; f++) {
        const midi = STANDARD_TUNING_MIDI[s] + f;
        if (lowerTab === 'scale') {
          const rel = ((midi - activeKeySemitone) % 12 + 12) % 12;
          if (!activeScale.intervals.includes(rel)) continue;
          const inCaged =
            !selectedCagedObj || (f >= selectedCagedObj.minFret && f <= selectedCagedObj.maxFret);
          const isRoot = rel === 0;
          const isBlue = activeScale.blueNote !== undefined && rel === activeScale.blueNote;
          dots.push({
            stringIdx: s,
            fret: f,
            label: fretLabelMode === 'intervals' ? INTERVAL_LABELS[rel] : semitoneToNote(midi),
            color: isRoot ? '#EF6A5B' : isBlue ? '#4A88F5' : '#E8EEF8',
            textColor: isRoot || isBlue ? '#FFFFFF' : '#101725',
            dimmed: !inCaged,
          });
        } else if (targetChord) {
          const rel = ((midi - targetChord.rootSemitone) % 12 + 12) % 12;
          const chordIntervals =
            targetChord.quality === 'min' || targetChord.quality === 'min7'
              ? [0, 3, 7]
              : targetChord.quality === 'dim'
              ? [0, 3, 6]
              : [0, 4, 7];
          if (!chordIntervals.includes(rel)) continue;
          const isRoot = rel === 0;
          dots.push({
            stringIdx: s,
            fret: f,
            label: fretLabelMode === 'intervals' ? INTERVAL_LABELS[rel] : semitoneToNote(midi),
            color: isRoot ? '#EF6A5B' : '#2CC986',
            textColor: '#FFFFFF',
          });
        }
      }
    }
    return dots;
  }, [activeKeySemitone, activeScale, selectedCagedObj, lowerTab, slots, activeSlotIdx, fretLabelMode]);

  return (
    <>
      {/* Top Control Card */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="grid-3">
          <div>
            <div className="field-label">調</div>
            <select className="select-box" value={keyFilter} onChange={(e) => setKeyFilter(e.target.value)}>
              <option value="全部">全部</option>
              {DISPLAY_NOTES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="field-label">調式</div>
            <select className="select-box" value={modeFilter} onChange={(e) => setModeFilter(e.target.value)}>
              <option value="自動">自動</option>
              <option value="大調">大調</option>
              <option value="小調">小調</option>
              <option value="Dorian">Dorian</option>
              <option value="Mixolydian">Mixolydian</option>
            </select>
          </div>
          <div>
            <div className="field-label">風格</div>
            <select className="select-box" value={styleFilter} onChange={(e) => setStyleFilter(e.target.value)}>
              <option value="全部">全部</option>
              {Object.keys(STYLE_PRESETS).map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid-2">
          <div>
            <div className="field-label">和弦形狀</div>
            <select
              className="select-box"
              value={shapeFilter}
              onChange={(e) => setShapeFilter(e.target.value as 'open-barre' | 'open' | 'barre')}
            >
              <option value="open-barre">開放和弦, 橫按</option>
              <option value="open">僅開放和弦</option>
              <option value="barre">僅橫按和弦</option>
            </select>
          </div>
          <div>
            <div className="field-label">和弦色彩</div>
            <select
              className="select-box"
              value={colorFilter}
              onChange={(e) => setColorFilter(e.target.value as 'basic' | 'sevenths' | 'extended')}
            >
              <option value="basic">僅基礎和弦</option>
              <option value="sevenths">加入七和弦</option>
              <option value="extended">加入九/延伸和弦</option>
            </select>
          </div>
        </div>

        <div className="grid-3">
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
            <select className="select-box" value={rhythmStyle} onChange={(e) => setRhythmStyle(e.target.value)}>
              <option value="原聲 Pop">原聲 Pop</option>
              <option value="搖滾">搖滾</option>
              <option value="藍調">藍調</option>
              <option value="簡約">簡約</option>
            </select>
          </div>
          <div>
            <div className="field-label">吉他</div>
            <select
              className="select-box"
              value={guitarTone}
              onChange={(e) => setGuitarTone(e.target.value as GuitarTone)}
            >
              <option value="acoustic">原聲</option>
              <option value="electric">電吉他清音</option>
              <option value="nylon">尼龍弦</option>
              <option value="overdrive">輕破音</option>
            </select>
          </div>
        </div>

        {/* Tempo & Strum pattern row */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span className="field-label" style={{ margin: 0 }}>
              速度
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
              <span>刷弦型：</span>
              <select
                value={strumKey}
                onChange={(e) => setStrumKey(e.target.value)}
                style={{
                  background: 'transparent',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 6,
                  padding: '2px 6px',
                  fontSize: 11.5,
                  color: 'var(--text-primary)',
                }}
              >
                {Object.entries(STRUM_PATTERNS).map(([k, v]) => (
                  <option key={k} value={k} style={{ background: '#161d2b' }}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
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
            <span style={{ minWidth: 30, textAlign: 'right', fontWeight: 700, fontSize: 14 }}>{bpm}</span>
            <button
              className="btn btn-icon btn-outline-active"
              title="節奏與音量控制"
              onClick={() => setShowMixerModal(true)}
            >
              <Drum size={17} />
            </button>
          </div>
        </div>
      </div>

      {/* Action Buttons Row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" style={{ flex: '1 1 110px', maxWidth: 150 }} onClick={handleGenerate}>
          <Sparkles size={15} /> 生成
        </button>
        <button
          className={`btn btn-sm ${enableDrums ? 'btn-outline-active' : ''}`}
          style={{ height: 38, padding: '0 12px' }}
          onClick={() => setEnableDrums((v) => !v)}
        >
          節奏
        </button>
        <button
          className={`btn btn-sm ${enableChords ? 'btn-outline-active' : ''}`}
          style={{ height: 38, padding: '0 12px' }}
          onClick={() => setEnableChords((v) => !v)}
        >
          和弦
        </button>
        <button
          className={`btn ${isPlaying ? 'btn-primary' : 'btn-outline-active'}`}
          style={{ minWidth: 64 }}
          onClick={() => setIsPlaying((p) => !p)}
        >
          {isPlaying ? <Square size={15} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
        <button className="btn" onClick={handleReset}>
          重設
        </button>
      </div>

      {/* Beat Progress Bar & Progression Header */}
      <div className="beat-bars">
        {Array.from({ length: beatsPerMeasure }).map((_, b) => (
          <div key={b} className={`beat-bar ${activeBeat === b ? 'active' : ''}`} />
        ))}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px' }}>
        <button
          className="btn btn-icon"
          title="切換和弦圖標籤（指法/音名/音程）"
          onClick={() =>
            setDiagramLabelMode((m) => (m === 'fingers' ? 'notes' : m === 'notes' ? 'intervals' : 'fingers'))
          }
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
            <option value={4} style={{ background: '#161d2b' }}>
              4 個和弦 ▾
            </option>
            <option value={6} style={{ background: '#161d2b' }}>
              6 個和弦 ▾
            </option>
            <option value={8} style={{ background: '#161d2b' }}>
              8 個和弦 ▾
            </option>
          </select>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn btn-icon" title="音量混合" onClick={() => setShowMixerModal(true)}>
            <Volume2 size={16} />
          </button>
          <button
            className="btn btn-icon"
            title="收藏此和弦進行"
            onClick={() => {
              const summary = slots.map((s) => formatChordSymbol(s.rootSemitone, s.quality)).join(' - ');
              onSaveFavorite(`和弦進行：${activeTitle}`, `${summary} (${bpm} BPM)`);
            }}
          >
            <Star size={16} />
          </button>
        </div>
      </div>

      {/* Chord Cards Grid */}
      <div className="grid-2">
        {slots.map((slot, idx) => {
          const voicings = getChordVoicings(slot.rootSemitone, slot.quality, shapeFilter);
          const safeIdx = slot.voicingIdx % voicings.length;
          const voicing = voicings[safeIdx];
          const symbol = formatChordSymbol(slot.rootSemitone, slot.quality);
          const isCurrent = activeSlotIdx === idx;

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
                  onClick={() => setEditingSlotIdx(idx)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    fontSize: 18,
                    fontWeight: 700,
                    cursor: 'pointer',
                    color: 'var(--text-primary)',
                  }}
                  title="點按手動替換和弦"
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
                  compact
                  onClick={() => setZoomedSlotIdx(idx)}
                />

                <button
                  className="btn btn-icon"
                  style={{ width: 28, height: 28, borderRadius: 999 }}
                  title="試聽單一和弦"
                  onClick={() => audioEngine.strumChord(voicingToMidiNotes(voicing), guitarTone, 'down')}
                >
                  <Play size={12} fill="currentColor" />
                </button>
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

      {/* Integrated Lower Scale / Chord Fretboard Panel (from 02-和玹進行-2.png) */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span style={{ width: 36 }} />
          <div className="segmented" style={{ width: 170 }}>
            <button
              className={`segmented-btn ${lowerTab === 'scale' ? 'active' : ''}`}
              onClick={() => setLowerTab('scale')}
            >
              音階
            </button>
            <button
              className={`segmented-btn ${lowerTab === 'chord' ? 'active' : ''}`}
              onClick={() => setLowerTab('chord')}
            >
              和弦
            </button>
          </div>
          <button
            className="btn btn-icon"
            title="切換音程 / 音名顯示"
            onClick={() => setFretLabelMode((m) => (m === 'intervals' ? 'notes' : 'intervals'))}
          >
            <Settings size={16} />
          </button>
        </div>

        <div style={{ textAlign: 'center' }}>
          <select
            value={selectedScaleId}
            onChange={(e) => setSelectedScaleId(e.target.value)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-primary)',
              fontSize: 16,
              fontWeight: 700,
              cursor: 'pointer',
              textAlign: 'center',
            }}
          >
            {SCALES.map((sc) => (
              <option key={sc.id} value={sc.id} style={{ background: '#161d2b' }}>
                {semitoneToNote(activeKeySemitone)} {sc.shortName}
              </option>
            ))}
          </select>

          {lowerTab === 'scale' && (
            <div style={{ display: 'flex', justifyContent: 'center', gap: 18, marginTop: 6, fontSize: 13 }}>
              {(
                [
                  ['mode', '調式'],
                  ['pentatonic', '五聲音階'],
                  ['shape', '指型'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setScaleDisplayTab(key)}
                  style={{
                    background: 'none',
                    border: 'none',
                    borderBottom: scaleDisplayTab === key ? '2px solid #4A88F5' : '2px solid transparent',
                    paddingBottom: 4,
                    color: scaleDisplayTab === key ? '#7EB0FF' : 'var(--text-secondary)',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        <HorizontalFretboard
          minFret={0}
          maxFret={16}
          dots={fretboardDots}
          highlightRange={
            selectedCagedObj
              ? {
                  minFret: selectedCagedObj.minFret,
                  maxFret: selectedCagedObj.maxFret,
                  color: CAGED_COLORS[selectedCagedObj.letter],
                }
              : null
          }
          showStringNames={false}
          compact
          onNoteClick={(_s, _f, midi) => audioEngine.playGuitarNote(midi, guitarTone)}
        />

        {/* CAGED Selector */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              className={`btn btn-sm ${cagedFilter === 'ALL' ? 'btn-outline-active' : ''}`}
              onClick={() => setCagedFilter('ALL')}
            >
              完整
            </button>
            {(['C', 'A', 'G', 'E', 'D'] as CagedLetter[]).map((letter) => (
              <button
                key={letter}
                className={`btn btn-sm ${cagedFilter === letter ? 'btn-outline-active' : ''}`}
                style={
                  cagedFilter === letter
                    ? { borderColor: CAGED_COLORS[letter], background: `${CAGED_COLORS[letter]}28` }
                    : undefined
                }
                onClick={() => setCagedFilter(letter)}
              >
                {letter}
              </button>
            ))}
          </div>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>CAGED 指型 · 點擊指板音符可試聽</span>
        </div>
      </div>

      {/* Mixer Modal */}
      {showMixerModal && (
        <div className="modal-backdrop" onClick={() => setShowMixerModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>音量與節奏控制</h3>
              <button className="btn btn-icon btn-sm" onClick={() => setShowMixerModal(false)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <div className="field-label">吉他音量：{guitarVol}%</div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={guitarVol}
                  onChange={(e) => setGuitarVol(Number(e.target.value))}
                  className="slider"
                />
              </div>
              <div>
                <div className="field-label">鼓組音量：{drumVol}%</div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={drumVol}
                  onChange={(e) => setDrumVol(Number(e.target.value))}
                  className="slider"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manual Chord Replace Modal */}
      {editingSlotIdx !== null && (
        <div className="modal-backdrop" onClick={() => setEditingSlotIdx(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>手動替換第 {editingSlotIdx + 1} 個和弦</h3>
              <button className="btn btn-icon btn-sm" onClick={() => setEditingSlotIdx(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="field-label">選擇根音</div>
            <div className="grid-4" style={{ marginBottom: 12 }}>
              {DISPLAY_NOTES.map((n, semi) => (
                <button
                  key={n}
                  className={`btn btn-sm ${slots[editingSlotIdx].rootSemitone === semi ? 'btn-primary' : ''}`}
                  onClick={() =>
                    setSlots((prev) =>
                      prev.map((s, i) => (i === editingSlotIdx ? { ...s, rootSemitone: semi, voicingIdx: 0 } : s))
                    )
                  }
                >
                  {n}
                </button>
              ))}
            </div>
            <div className="field-label">選擇和弦性質</div>
            <div className="grid-4">
              {(['maj', 'min', '7', 'maj7', 'min7', 'dim', 'aug', 'sus4'] as ChordQuality[]).map((q) => (
                <button
                  key={q}
                  className={`btn btn-sm ${slots[editingSlotIdx].quality === q ? 'btn-primary' : ''}`}
                  onClick={() =>
                    setSlots((prev) =>
                      prev.map((s, i) => (i === editingSlotIdx ? { ...s, quality: q, voicingIdx: 0 } : s))
                    )
                  }
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Zoomed Chord Modal */}
      {zoomedSlotIdx !== null && (() => {
        const slot = slots[zoomedSlotIdx];
        const voicings = getChordVoicings(slot.rootSemitone, slot.quality, shapeFilter);
        const voicing = voicings[slot.voicingIdx % voicings.length];
        return (
          <div className="modal-backdrop" onClick={() => setZoomedSlotIdx(null)}>
            <div className="modal-sheet" style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{voicing.name}</span>
                <button className="btn btn-icon btn-sm" onClick={() => setZoomedSlotIdx(null)}>
                  <X size={16} />
                </button>
              </div>
              <h2 style={{ margin: '0 0 12px' }}>{formatChordSymbol(slot.rootSemitone, slot.quality)}</h2>
              <div style={{ transform: 'scale(1.2)', margin: '18px 0' }}>
                <ChordDiagram voicing={voicing} rootSemitone={slot.rootSemitone} labelMode={diagramLabelMode} />
              </div>
              <button
                className="btn btn-primary"
                style={{ marginTop: 12 }}
                onClick={() => audioEngine.strumChord(voicingToMidiNotes(voicing), guitarTone)}
              >
                <Play size={15} fill="currentColor" /> 試聽和弦
              </button>
            </div>
          </div>
        );
      })()}
    </>
  );
};
