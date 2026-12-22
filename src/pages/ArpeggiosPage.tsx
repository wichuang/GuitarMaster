import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Play, Square, Star, Settings, Drum, ChevronDown, ChevronUp } from 'lucide-react';
import {
  DISPLAY_NOTES,
  CagedLetter,
  ChordQuality,
  CHORD_QUALITY_ZH,
  STANDARD_TUNING_MIDI,
  semitoneToNote,
} from '../music/theory';
import { CAGED_ORDER } from '../music/caged';
import { buildArpeggio, ArpeggioDirection, ArpeggioRhythm } from '../music/arpeggios';
import { HorizontalFretboard, FretDot } from '../components/HorizontalFretboard';
import { TabView } from '../components/TabView';
import { audioEngine, GuitarTone } from '../audio/audioEngine';

interface ArpeggiosPageProps {
  onSaveFavorite: (title: string, detail: string) => void;
}

const ARP_QUALITIES: ChordQuality[] = ['maj', 'min', '7', 'maj7', 'min7', 'dim', 'aug', 'm7b5'];

export const ArpeggiosPage: React.FC<ArpeggiosPageProps> = ({ onSaveFavorite }) => {
  const [rootSemitone, setRootSemitone] = useState<number>(2); // D (matching screenshot 10-琵音訓練器-1.png)
  const [quality, setQuality] = useState<ChordQuality>('maj');
  const [guitarTone, setGuitarTone] = useState<GuitarTone>('acoustic');
  const [shape, setShape] = useState<CagedLetter>('C');
  const [direction, setDirection] = useState<ArpeggioDirection>('up-down');
  const [rhythm, setRhythm] = useState<ArpeggioRhythm>('quarter');
  const [scope, setScope] = useState<'full' | 'octave'>('full');

  const [countIn, setCountIn] = useState<boolean>(true);
  const [useMetronome, setUseMetronome] = useState<boolean>(false);
  const [loop, setLoop] = useState<boolean>(true);
  const [cycleShapes, setCycleShapes] = useState<boolean>(false);
  const [bpm, setBpm] = useState<number>(60);
  const [labelMode, setLabelMode] = useState<'intervals' | 'notes'>('intervals');
  const [showTab, setShowTab] = useState<boolean>(true);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [activeIdx, setActiveIdx] = useState<number>(-1);
  const timerRef = useRef<number | null>(null);

  const arp = useMemo(
    () => buildArpeggio(rootSemitone, quality, shape, scope, direction),
    [rootSemitone, quality, shape, scope, direction]
  );

  const notesPerBeat =
    rhythm === 'quarter' ? 1 : rhythm === 'eighth' ? 2 : rhythm === 'triplet' ? 3 : 4;

  useEffect(() => {
    if (!isPlaying) {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      setActiveIdx(-1);
      return;
    }

    let cancelled = false;
    let idx = 0;
    const stepMs = (60 / bpm / notesPerBeat) * 1000;

    const tick = () => {
      if (cancelled) return;
      if (idx >= arp.sequence.length) {
        if (cycleShapes) {
          const nextShape = CAGED_ORDER[(CAGED_ORDER.indexOf(shape) + 1) % CAGED_ORDER.length];
          setShape(nextShape);
          idx = 0;
          return;
        }
        if (loop) {
          idx = 0;
        } else {
          setIsPlaying(false);
          return;
        }
      }

      const n = arp.sequence[idx];
      if (n) {
        setActiveIdx(idx);
        audioEngine.playGuitarNote(n.midi, guitarTone, undefined, Math.max(0.35, (stepMs / 1000) * 1.4));
        if (useMetronome && idx % notesPerBeat === 0) {
          audioEngine.playMetronomeClick(idx === 0 ? 'accent' : 'normal', 'wood');
        }
      }
      idx += 1;
      timerRef.current = window.setTimeout(tick, stepMs);
    };

    if (countIn) {
      let c = 0;
      const beatMs = (60 / bpm) * 1000;
      const runCount = () => {
        if (cancelled) return;
        if (c < 4) {
          audioEngine.playMetronomeClick(c === 0 ? 'accent' : 'normal', 'rim');
          c += 1;
          timerRef.current = window.setTimeout(runCount, beatMs);
        } else {
          tick();
        }
      };
      runCount();
    } else {
      tick();
    }

    return () => {
      cancelled = true;
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [isPlaying, bpm, notesPerBeat, arp.sequence, guitarTone, useMetronome, loop, cycleShapes, countIn, shape]);

  const activeNote = activeIdx >= 0 ? arp.sequence[activeIdx] : null;

  const dots: FretDot[] = useMemo(
    () =>
      arp.notes.map((n) => ({
        stringIdx: n.stringIdx,
        fret: n.fret,
        label: labelMode === 'intervals' ? n.interval : n.note,
        color: n.isRoot ? '#EF6A5B' : '#EEF3FA',
        textColor: n.isRoot ? '#FFFFFF' : '#101725',
        active: Boolean(activeNote && activeNote.stringIdx === n.stringIdx && activeNote.fret === n.fret),
      })),
    [arp.notes, labelMode, activeNote]
  );

  return (
    <>
      {/* Top Controls Card matching 10-琵音訓練器-1.png */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="grid-3">
          <div>
            <div className="field-label">根音</div>
            <select
              className="select-box"
              value={rootSemitone}
              onChange={(e) => setRootSemitone(Number(e.target.value))}
            >
              {DISPLAY_NOTES.map((n, idx) => (
                <option key={n} value={idx}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="field-label">和弦</div>
            <select
              className="select-box"
              value={quality}
              onChange={(e) => setQuality(e.target.value as ChordQuality)}
            >
              {ARP_QUALITIES.map((q) => (
                <option key={q} value={q}>
                  {CHORD_QUALITY_ZH[q]}
                </option>
              ))}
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
              <option value="electric">電吉他</option>
              <option value="nylon">尼龍</option>
            </select>
          </div>
        </div>

        <div>
          <div className="field-label">和弦指型</div>
          <div className="grid-5">
            {CAGED_ORDER.map((letter) => (
              <button
                key={letter}
                className={`btn btn-sm ${shape === letter ? 'btn-outline-active' : ''}`}
                style={{ height: 34 }}
                onClick={() => setShape(letter)}
              >
                {letter}
              </button>
            ))}
          </div>
        </div>

        <div className="grid-3">
          <div>
            <div className="field-label">方向</div>
            <select
              className="select-box"
              value={direction}
              onChange={(e) => setDirection(e.target.value as ArpeggioDirection)}
            >
              <option value="up-down">上行及下行</option>
              <option value="up">上行</option>
              <option value="down">下行</option>
            </select>
          </div>
          <div>
            <div className="field-label">節奏</div>
            <select
              className="select-box"
              value={rhythm}
              onChange={(e) => setRhythm(e.target.value as ArpeggioRhythm)}
            >
              <option value="quarter">四分音符</option>
              <option value="eighth">八分音符</option>
              <option value="triplet">三連音</option>
              <option value="sixteenth">十六分音符</option>
            </select>
          </div>
          <div>
            <div className="field-label">指型</div>
            <select
              className="select-box"
              value={scope}
              onChange={(e) => setScope(e.target.value as 'full' | 'octave')}
            >
              <option value="full">完整指型</option>
              <option value="octave">一個八度</option>
            </select>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <label className="check-label">
            <input type="checkbox" checked={countIn} onChange={(e) => setCountIn(e.target.checked)} />
            預備拍
          </label>
          <label className="check-label">
            <input type="checkbox" checked={useMetronome} onChange={(e) => setUseMetronome(e.target.checked)} />
            節拍器
          </label>
          <label className="check-label">
            <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />
            循環
          </label>
          <label className="check-label">
            <input type="checkbox" checked={cycleShapes} onChange={(e) => setCycleShapes(e.target.checked)} />
            切換指型
          </label>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            className={`btn ${isPlaying ? 'btn-primary' : 'btn-outline-active'}`}
            style={{ minWidth: 56 }}
            onClick={() => setIsPlaying((p) => !p)}
          >
            {isPlaying ? <Square size={15} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
          </button>
          <div style={{ flex: 1 }}>
            <div className="field-label" style={{ marginBottom: 4 }}>
              速度
            </div>
            <input
              type="range"
              min={40}
              max={160}
              value={bpm}
              onChange={(e) => setBpm(Number(e.target.value))}
              className="slider"
            />
          </div>
          <div style={{ textAlign: 'center', minWidth: 36 }}>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{bpm}</div>
            <div style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>BPM</div>
          </div>
          <button className="btn btn-icon btn-outline-active" onClick={() => setUseMetronome((v) => !v)}>
            <Drum size={16} />
          </button>
        </div>
      </div>

      {/* Fretboard + Collapsible TAB Card */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ width: 68 }} />
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 19, fontWeight: 700 }}>
              {semitoneToNote(rootSemitone)} {CHORD_QUALITY_ZH[quality]}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{arp.formula}</div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className="btn btn-icon btn-sm"
              onClick={() =>
                onSaveFavorite(
                  `琶音：${semitoneToNote(rootSemitone)} ${CHORD_QUALITY_ZH[quality]}`,
                  `${shape} 指型 · ${bpm} BPM`
                )
              }
            >
              <Star size={15} />
            </button>
            <button
              className="btn btn-icon btn-sm"
              title="切換音程/音名"
              onClick={() => setLabelMode((m) => (m === 'intervals' ? 'notes' : 'intervals'))}
            >
              <Settings size={15} />
            </button>
          </div>
        </div>

        <HorizontalFretboard
          minFret={arp.minFret}
          maxFret={arp.maxFret}
          dots={dots}
          onNoteClick={(_s, _f, midi) => audioEngine.playGuitarNote(midi, guitarTone)}
        />
        <div style={{ textAlign: 'center', fontSize: 11.5, color: 'var(--text-muted)' }}>輕點音符試聽</div>

        {/* Collapsible TAB */}
        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 10 }}>
          <button
            onClick={() => setShowTab((v) => !v)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'none',
              border: 'none',
              color: 'var(--text-primary)',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer',
              marginBottom: showTab ? 8 : 0,
            }}
          >
            <span>TAB</span>
            {showTab ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          {showTab && (
            <TabView
              notes={arp.sequence.map((n) => ({ stringIdx: n.stringIdx, fret: n.fret }))}
              activeIndex={activeIdx}
              onSelectIndex={(idx, midi) => {
                setActiveIdx(idx);
                audioEngine.playGuitarNote(midi, guitarTone);
              }}
            />
          )}
        </div>
      </div>
    </>
  );
};
