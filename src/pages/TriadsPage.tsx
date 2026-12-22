import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Play, Square, Star, Settings, Drum } from 'lucide-react';
import { DISPLAY_NOTES, semitoneToNote } from '../music/theory';
import { computeTriadInversions, TriadQuality, StringSetId } from '../music/triads';
import { HorizontalFretboard, FretDot } from '../components/HorizontalFretboard';
import { audioEngine, GuitarTone } from '../audio/audioEngine';

interface TriadsPageProps {
  onSaveFavorite: (title: string, detail: string) => void;
}

const QUALITY_LABELS: { id: TriadQuality; label: string }[] = [
  { id: 'maj', label: '大調' },
  { id: 'min', label: '小調' },
  { id: 'dim', label: '減' },
  { id: 'aug', label: '增' },
];

const STRING_SETS: StringSetId[] = ['1-3', '2-4', '3-5', '4-6'];

export const TriadsPage: React.FC<TriadsPageProps> = ({ onSaveFavorite }) => {
  const [practiceMode, setPracticeMode] = useState<'string-set' | 'compare'>('string-set');
  const [rootSemitone, setRootSemitone] = useState<number>(0); // C
  const [quality, setQuality] = useState<TriadQuality>('maj');
  const [stringSet, setStringSet] = useState<StringSetId>('3-5');
  const [playStyle, setPlayStyle] = useState<'strum' | 'arpeggio'>('strum');
  const [guitarTone, setGuitarTone] = useState<GuitarTone>('acoustic');
  const [bpm, setBpm] = useState<number>(92);
  const [loop, setLoop] = useState<boolean>(true);
  const [labelMode, setLabelMode] = useState<'degree' | 'note' | 'finger'>('degree');

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [activeCardIdx, setActiveCardIdx] = useState<number>(-1);
  const timerRef = useRef<number | null>(null);

  const inversions = useMemo(() => {
    if (practiceMode === 'compare') {
      return (['maj', 'min', 'dim', 'aug'] as TriadQuality[]).map((q, idx) => {
        const inv = computeTriadInversions(rootSemitone, q, stringSet)[0];
        return {
          ...inv,
          index: idx + 1,
          label: QUALITY_LABELS[idx].label,
          color: ['#4A88F5', '#38C98A', '#F0984B', '#A66BFF'][idx],
        };
      });
    }
    return computeTriadInversions(rootSemitone, quality, stringSet);
  }, [practiceMode, rootSemitone, quality, stringSet]);

  const playCard = (idx: number) => {
    const card = inversions[idx];
    if (!card) return;
    const midis = card.notes.map((n) => n.midi);
    if (playStyle === 'strum') {
      audioEngine.strumChord(midis, guitarTone, 'down', undefined, 0.03, 1.4);
    } else {
      audioEngine.playArpeggioNotes(midis, guitarTone, (60 / bpm) * 0.35);
    }
  };

  useEffect(() => {
    if (!isPlaying) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      setActiveCardIdx(-1);
      return;
    }

    let idx = 0;
    const stepMs = (60 / bpm) * 2000; // 2 beats per triad card
    const run = () => {
      setActiveCardIdx(idx);
      playCard(idx);
      idx += 1;
      if (idx >= inversions.length) {
        if (loop) idx = 0;
        else {
          setIsPlaying(false);
          return;
        }
      }
    };
    run();
    timerRef.current = window.setInterval(run, stepMs);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [isPlaying, bpm, loop, inversions, playStyle, guitarTone]);

  // Shared horizontal fretboard dots across all inversions (0..12 frets)
  const sharedDots: FretDot[] = useMemo(() => {
    const list: FretDot[] = [];
    inversions.slice(0, 3).forEach((inv) => {
      inv.notes.forEach((n) => {
        if (n.fret > 12) return;
        list.push({
          stringIdx: n.stringIdx,
          fret: n.fret,
          label: labelMode === 'degree' ? n.degree : labelMode === 'note' ? n.note : String(n.finger || '0'),
          color: inv.color,
          textColor: '#FFFFFF',
        });
      });
    });
    return list;
  }, [inversions, labelMode]);

  const rootName = semitoneToNote(rootSemitone);
  const qualityName = QUALITY_LABELS.find((q) => q.id === quality)?.label || '大調';

  return (
    <>
      {/* Top Control Card matching 08-三和玹訓練器-1.png */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="grid-2">
          <div>
            <div className="field-label">練習</div>
            <select
              className="select-box"
              value={practiceMode}
              onChange={(e) => setPracticeMode(e.target.value as 'string-set' | 'compare')}
            >
              <option value="string-set">按弦組練習</option>
              <option value="compare">比較和弦類型</option>
            </select>
          </div>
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
        </div>

        {practiceMode === 'string-set' && (
          <div>
            <div className="field-label">性質</div>
            <div className="grid-4">
              {QUALITY_LABELS.map((q) => (
                <button
                  key={q.id}
                  className={`btn btn-sm ${quality === q.id ? 'btn-outline-active' : ''}`}
                  style={{ height: 34 }}
                  onClick={() => setQuality(q.id)}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="field-label">弦組</div>
          <div className="grid-4">
            {STRING_SETS.map((ss) => (
              <button
                key={ss}
                className={`btn btn-sm ${stringSet === ss ? 'btn-outline-active' : ''}`}
                style={{ height: 34 }}
                onClick={() => setStringSet(ss)}
              >
                {ss}
              </button>
            ))}
          </div>
        </div>

        <div className="grid-2">
          <div>
            <div className="field-label">播放</div>
            <div className="grid-2" style={{ gap: 6 }}>
              <button
                className={`btn btn-sm ${playStyle === 'strum' ? 'btn-outline-active' : ''}`}
                style={{ height: 36 }}
                onClick={() => setPlayStyle('strum')}
              >
                刷弦
              </button>
              <button
                className={`btn btn-sm ${playStyle === 'arpeggio' ? 'btn-outline-active' : ''}`}
                style={{ height: 36 }}
                onClick={() => setPlayStyle('arpeggio')}
              >
                琶音
              </button>
            </div>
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
            </select>
          </div>
        </div>

        <div>
          <div className="field-label">速度</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <input
              type="range"
              min={50}
              max={160}
              value={bpm}
              onChange={(e) => setBpm(Number(e.target.value))}
              className="slider"
            />
            <span style={{ fontWeight: 700, minWidth: 28, textAlign: 'right' }}>{bpm}</span>
            <button className="btn btn-icon btn-outline-active">
              <Drum size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* Transport & Title */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '0 4px' }}>
        <button
          className={`btn ${isPlaying ? 'btn-primary' : 'btn-outline-active'}`}
          style={{ minWidth: 58 }}
          onClick={() => setIsPlaying((p) => !p)}
        >
          {isPlaying ? <Square size={15} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>

        <div className="beat-bars">
          {inversions.map((_, i) => (
            <div key={i} className={`beat-bar ${activeCardIdx === i ? 'active' : ''}`} />
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <label className="check-label">
            <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />
            循環
          </label>
          <button
            className="btn btn-icon btn-sm"
            onClick={() =>
              onSaveFavorite(`三和弦：${rootName} ${qualityName}`, `第 ${stringSet} 弦組`)
            }
          >
            <Star size={15} />
          </button>
          <button
            className="btn btn-icon btn-sm"
            title="切換音程 / 音名 / 指法標籤"
            onClick={() =>
              setLabelMode((m) => (m === 'degree' ? 'note' : m === 'note' ? 'finger' : 'degree'))
            }
          >
            <Settings size={15} />
          </button>
        </div>
      </div>

      <div style={{ textAlign: 'center', fontSize: 18, fontWeight: 700 }}>
        {rootName} {practiceMode === 'compare' ? '四種三和弦比較' : qualityName}
      </div>

      {/* 4 Inversion Cards */}
      <div className="grid-2">
        {inversions.map((inv, idx) => {
          const isAct = activeCardIdx === idx;
          const baseF = inv.baseFret;
          const isNut = baseF === 1 && inv.notes.some((n) => n.fret <= 3);
          const startF = isNut ? 1 : baseF;

          return (
            <div
              key={inv.index}
              className="card card-tight"
              style={{
                borderColor: isAct ? inv.color : 'var(--border-subtle)',
                boxShadow: isAct ? `0 0 0 1px ${inv.color}` : 'none',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-secondary)' }}>
                <span>{inv.index}</span>
                <span>{inv.label}</span>
              </div>
              <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 16, margin: '2px 0 4px' }}>
                {rootName}
                {practiceMode === 'compare'
                  ? ['', 'm', '°', '+'][idx]
                  : quality === 'min'
                  ? 'm'
                  : quality === 'dim'
                  ? '°'
                  : quality === 'aug'
                  ? '+'
                  : ''}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <svg width="116" height="122" viewBox="0 0 116 122" style={{ display: 'block', margin: '0 auto' }}>
                  {!isNut && (
                    <text x={18} y={32} textAnchor="end" fontSize="9.5" fill="#98A6BF">
                      {startF}fr
                    </text>
                  )}
                  <line x1={24} y1={20} x2={104} y2={20} stroke={isNut ? '#DCE6F7' : '#4C5C78'} strokeWidth={isNut ? 3.5 : 1.5} />
                  {[1, 2, 3, 4, 5].map((r) => (
                    <line key={r} x1={24} y1={20 + r * 18} x2={104} y2={20 + r * 18} stroke="#384763" strokeWidth={1.1} />
                  ))}
                  {[0, 1, 2, 3, 4, 5].map((s) => (
                    <line key={s} x1={24 + s * 16} y1={20} x2={24 + s * 16} y2={110} stroke="#556785" strokeWidth={1.2} />
                  ))}

                  {/* Muted strings */}
                  {[0, 1, 2, 3, 4, 5].map((s) => {
                    const found = inv.notes.find((n) => n.stringIdx === s);
                    const x = 24 + s * 16;
                    if (!found) {
                      return (
                        <text key={`x-${s}`} x={x} y={14} textAnchor="middle" fontSize="10" fill="#6F7E9B">
                          ×
                        </text>
                      );
                    }
                    if (found.fret === 0) {
                      const lbl = labelMode === 'degree' ? found.degree : labelMode === 'note' ? found.note : '0';
                      return (
                        <g key={`o-${s}`}>
                          <circle cx={x} cy={11} r={6.5} fill={inv.color} />
                          <text x={x} y={14} textAnchor="middle" fontSize="8" fontWeight="700" fill="#FFF">
                            {lbl}
                          </text>
                        </g>
                      );
                    }
                    const rel = found.fret - startF;
                    const y = 20 + (Math.min(4, Math.max(0, rel)) + 0.5) * 18;
                    const lbl =
                      labelMode === 'degree'
                        ? found.degree
                        : labelMode === 'note'
                        ? found.note
                        : String(found.finger);
                    return (
                      <g key={`n-${s}`}>
                        <circle cx={x} cy={y} r={7.2} fill={inv.color} />
                        <text x={x} y={y + 3} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#FFF">
                          {lbl}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                <button
                  className="btn btn-icon"
                  style={{ width: 28, height: 28, borderRadius: 999 }}
                  onClick={() => playCard(idx)}
                >
                  <Play size={12} fill="currentColor" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Shared Neck Horizontal Fretboard (from 09-三和玹訓練器-2.png) */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ textAlign: 'center', fontSize: 15, fontWeight: 700 }}>
          {rootName} {qualityName} 三和弦 · 第 {stringSet} 弦
        </div>
        <HorizontalFretboard
          minFret={0}
          maxFret={12}
          dots={sharedDots}
          showStringNames={false}
          onNoteClick={(_s, _f, midi) => audioEngine.playGuitarNote(midi, guitarTone)}
        />
      </div>
    </>
  );
};
