import React, { useMemo, useState } from 'react';
import { UnifiedChord, UnifiedNote, UnifiedScore } from '../score/unifiedScore';
import { HorizontalFretboard, FretDot, FretTrailArrow } from './HorizontalFretboard';
import { NOTE_NAMES_SHARP, STANDARD_TUNING_MIDI, noteToSemitone, semitoneToNote } from '../music/theory';

interface LiveFretboardViewProps {
  score: UnifiedScore;
  currentTime: number;
  activeChord: UnifiedChord | null;
  showTab?: boolean;
  showFretboard?: boolean;
  onSelectNote: (note: UnifiedNote) => void;
  onFretClick: (midi: number) => void;
}

const JIANPU_SCALE: { num: string; acc: string }[] = [
  { num: '1', acc: '' },
  { num: '1', acc: '#' },
  { num: '2', acc: '' },
  { num: '3', acc: 'b' },
  { num: '3', acc: '' },
  { num: '4', acc: '' },
  { num: '4', acc: '#' },
  { num: '5', acc: '' },
  { num: '5', acc: '#' },
  { num: '6', acc: '' },
  { num: '7', acc: 'b' },
  { num: '7', acc: '' },
];

export const LiveFretboardView: React.FC<LiveFretboardViewProps> = ({
  score,
  currentTime,
  activeChord,
  showTab = true,
  showFretboard = true,
  onSelectNote,
  onFretClick,
}) => {
  const [showNoteNames, setShowNoteNames] = useState<boolean>(true);
  const [showJianpu, setShowJianpu] = useState<boolean>(true);
  const [movableDo, setMovableDo] = useState<boolean>(true);
  const [monoOnly, setMonoOnly] = useState<boolean>(false);

  const keyRootSemitone = useMemo(() => noteToSemitone(score.keyName || 'C'), [score.keyName]);

  // Filter mono lead notes (keep highest pitch when simultaneous) if monoOnly is enabled
  const displayNotes = useMemo(() => {
    if (!monoOnly) return score.notes;
    const out: UnifiedNote[] = [];
    for (const n of score.notes) {
      const prev = out[out.length - 1];
      if (prev && Math.abs(n.time - prev.time) < 0.04) {
        if (n.midi > prev.midi) out[out.length - 1] = n;
      } else {
        out.push(n);
      }
    }
    return out;
  }, [score.notes, monoOnly]);

  // Beat / measure geometry for 60fps virtualized window
  const beatsPerBar = score.timeSig === '3/4' ? 3 : score.timeSig === '6/8' ? 6 : 4;
  const secPerBeat = 60 / Math.max(30, score.bpm);
  const barSec = secPerBeat * beatsPerBar;
  const pxPerSec = 148;
  const leftAxisW = 46;
  const playheadX = leftAxisW + 18;
  const svgW = 920;

  const visibleStart = Math.max(0, currentTime - 1.2);
  const visibleEnd = currentTime + (svgW - playheadX) / pxPerSec + 0.6;

  const visibleNotes = useMemo(() => {
    return displayNotes.filter((n) => n.time >= visibleStart && n.time <= visibleEnd);
  }, [displayNotes, visibleStart, visibleEnd]);

  const visibleChords = useMemo(() => {
    return score.chords.filter((c) => c.time >= visibleStart - barSec && c.time <= visibleEnd);
  }, [score.chords, visibleStart, visibleEnd, barSec]);

  const visibleMeasures = useMemo(() => {
    const startBar = Math.max(0, Math.floor(visibleStart / barSec));
    const endBar = Math.min(400, Math.ceil(visibleEnd / barSec));
    const list: { barIdx: number; time: number }[] = [];
    for (let b = startBar; b <= endBar; b++) {
      list.push({ barIdx: b, time: b * barSec });
    }
    return list;
  }, [visibleStart, visibleEnd, barSec]);

  const activeNotes = useMemo(() => {
    return displayNotes.filter(
      (n) => currentTime >= n.time - 0.03 && currentTime <= n.time + Math.max(0.26, n.duration)
    );
  }, [displayNotes, currentTime]);

  // Recent trail notes (1.45s window) for 3D-style sliding arrows & gliding blue pointer
  const { trailArrows, slidingPointer, maxFretRange } = useMemo(() => {
    const TRAIL_SEC = 1.45;
    const recent: UnifiedNote[] = [];
    let maxF = 15;
    for (const n of displayNotes) {
      if (n.fret > maxF) maxF = Math.min(20, n.fret);
      if (n.time > currentTime + 0.04) break;
      const elapsed = currentTime - n.time;
      if (elapsed >= 0 && elapsed <= TRAIL_SEC) {
        recent.push(n);
      }
    }

    const arrows: FretTrailArrow[] = [];
    for (let i = 1; i < recent.length; i++) {
      const prev = recent[i - 1];
      const curr = recent[i];
      if (prev.stringIdx === curr.stringIdx && prev.fret === curr.fret) continue;
      const age = (currentTime - curr.time) / TRAIL_SEC;
      arrows.push({
        from: { stringIdx: prev.stringIdx, fret: prev.fret },
        to: { stringIdx: curr.stringIdx, fret: curr.fret },
        opacity: Math.max(0.18, 0.95 * (1 - age)),
        color: '#7DD3FC',
      });
    }

    const latest = recent.length > 0 ? recent[recent.length - 1] : null;
    const pointer = latest
      ? { stringIdx: latest.stringIdx, fret: latest.fret, label: String(latest.fret) }
      : null;

    return { trailArrows: arrows, slidingPointer: pointer, maxFretRange: maxF };
  }, [displayNotes, currentTime]);

  // Horizontal fretboard dots below
  const fretboardDots: FretDot[] = useMemo(() => {
    const map = new Map<string, FretDot>();
    if (activeChord?.frets) {
      activeChord.frets.forEach((fret, stringIdx) => {
        if (fret < 0) return;
        const midi = STANDARD_TUNING_MIDI[stringIdx] + fret;
        map.set(`${stringIdx}-${fret}`, {
          stringIdx,
          fret,
          label: semitoneToNote(midi),
          color: '#2A3A59',
          textColor: '#DCE8FF',
          ringColor: '#F5C953',
        });
      });
    }
    activeNotes.forEach((n) => {
      map.set(`${n.stringIdx}-${n.fret}`, {
        stringIdx: n.stringIdx,
        fret: n.fret,
        label: String(n.fret),
        color: '#2B6BF3',
        textColor: '#FFFFFF',
        ringColor: '#38BDF8',
        active: true,
      });
    });
    return Array.from(map.values());
  }, [activeChord, activeNotes]);

  // Vertical layout matching Image 1
  const headerH = 52; // measure numbers + gold chord symbols + technique markers
  const tabTop = headerH + 6;
  const rowH = 19;
  const tabBottom = tabTop + 5 * rowH;
  const rhythmTop = tabBottom + 16;
  const rhythmBottom = rhythmTop + 22;
  const noteNameY = rhythmBottom + 24;
  const jianpuY = showNoteNames ? noteNameY + 28 : rhythmBottom + 26;
  const svgH =
    (showJianpu ? jianpuY + 22 : showNoteNames ? noteNameY + 20 : rhythmBottom + 16);

  const timeToX = (t: number) => playheadX + (t - currentTime) * pxPerSec;

  const getJianpuInfo = (midi: number) => {
    const ref = movableDo ? keyRootSemitone : 0;
    const diff = midi - (60 + ref);
    const rel = ((diff % 12) + 12) % 12;
    const octaveShift = Math.floor(diff / 12); // -1 = dot below, +1 = dot above
    return { ...JIANPU_SCALE[rel], octaveShift };
  };

  // Group consecutive fast notes for rhythm beams
  const beamSegments = useMemo(() => {
    const segs: { x1: number; x2: number; isSixteenth: boolean }[] = [];
    for (let i = 0; i < visibleNotes.length - 1; i++) {
      const a = visibleNotes[i];
      const b = visibleNotes[i + 1];
      const gap = b.time - a.time;
      if (gap > 0.04 && gap <= secPerBeat * 0.65 && Math.floor(a.time / barSec) === Math.floor(b.time / barSec)) {
        const x1 = timeToX(a.time);
        const x2 = timeToX(b.time);
        if (x2 >= leftAxisW && x1 <= svgW) {
          segs.push({ x1, x2, isSixteenth: gap <= secPerBeat * 0.34 });
        }
      }
    }
    return segs;
  }, [visibleNotes, currentTime, secPerBeat, barSec]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* AINotes-style Pro Interactive TAB Canvas (Matching Image 1) */}
      {showTab && (
      <div
        style={{
          background: '#090E18',
          borderRadius: 14,
          border: '1px solid #1E2A40',
          overflow: 'hidden',
        }}
      >
        <svg
          width="100%"
          viewBox={`0 0 ${svgW} ${svgH}`}
          style={{ display: 'block', userSelect: 'none' }}
        >
          <defs>
            <linearGradient id="playheadBandGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="rgba(56, 189, 248, 0.28)" />
              <stop offset="100%" stopColor="rgba(56, 189, 248, 0.04)" />
            </linearGradient>
            <filter id="cyanNoteGlow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Clip scrolling area right of sticky left axis */}
          <clipPath id="tabScrollClip">
            <rect x={leftAxisW} y={0} width={svgW - leftAxisW} height={svgH} />
          </clipPath>

          {/* 6 Horizontal String Lines */}
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const y = tabTop + i * rowH;
            return (
              <line
                key={`sline-${i}`}
                x1={leftAxisW}
                y1={y}
                x2={svgW}
                y2={y}
                stroke="#1E2B42"
                strokeWidth={1.1}
              />
            );
          })}

          {/* Horizontal Divider Lines for Note Name & Jianpu rows */}
          {showNoteNames && (
            <line x1={0} y1={noteNameY - 16} x2={svgW} y2={noteNameY - 16} stroke="#141E30" strokeWidth={1} />
          )}
          {showJianpu && (
            <line x1={0} y1={jianpuY - 18} x2={svgW} y2={jianpuY - 18} stroke="#141E30" strokeWidth={1} />
          )}

          {/* Scrolling Content (Measures, Chords, Notes, Rhythm Beams, Note Names, Jianpu) */}
          <g clipPath="url(#tabScrollClip)">
            {/* Measure Barlines, Beat Grid Lines & Measure Numbers */}
            {visibleMeasures.map((m) => {
              const x = timeToX(m.time);
              return (
                <g key={`m-${m.barIdx}`}>
                  {/* Solid measure barline */}
                  <line
                    x1={x}
                    y1={tabTop}
                    x2={x}
                    y2={tabBottom}
                    stroke="#3C4E6E"
                    strokeWidth={1.4}
                  />
                  {/* Measure number (01, 02, 03...) */}
                  <text x={x + 4} y={14} fontSize="10" fontWeight="700" fill="#6D7E9C">
                    {String(m.barIdx + 1).padStart(2, '0')}
                  </text>
                  {/* Subtle dashed beat subdivisions inside measure */}
                  {Array.from({ length: beatsPerBar - 1 }).map((_, bi) => {
                    const bx = timeToX(m.time + (bi + 1) * secPerBeat);
                    return (
                      <line
                        key={`b-${m.barIdx}-${bi}`}
                        x1={bx}
                        y1={tabTop}
                        x2={bx}
                        y2={tabBottom}
                        stroke="#182235"
                        strokeWidth={1}
                        strokeDasharray="3 3"
                      />
                    );
                  })}
                </g>
              );
            })}

            {/* Bold Golden Chord Symbols along top header */}
            {visibleChords.map((c, idx) => {
              const x = timeToX(c.time);
              if (x < leftAxisW - 40 || x > svgW + 20) return null;
              return (
                <text
                  key={`ch-${idx}-${c.time}`}
                  x={x + 4}
                  y={31}
                  fontSize="13.5"
                  fontWeight="800"
                  fill="#F5C953"
                >
                  {c.symbol}
                </text>
              );
            })}

            {/* Glowing Cyan Playhead Highlight Band */}
            <rect
              x={playheadX - 10}
              y={40}
              width={22}
              height={svgH - 46}
              rx={4}
              fill="url(#playheadBandGrad)"
              stroke="rgba(56, 189, 248, 0.35)"
              strokeWidth={1}
            />
            <polygon
              points={`${playheadX - 5},39 ${playheadX + 5},39 ${playheadX},45`}
              fill="#56CCF2"
            />

            {/* Rhythm Beams connecting 8th/16th notes */}
            {beamSegments.map((seg, idx) => (
              <g key={`bm-${idx}`}>
                <line
                  x1={seg.x1}
                  y1={rhythmBottom}
                  x2={seg.x2}
                  y2={rhythmBottom}
                  stroke="#DCE6F7"
                  strokeWidth={2.2}
                />
                {seg.isSixteenth && (
                  <line
                    x1={seg.x1}
                    y1={rhythmBottom - 4}
                    x2={seg.x2}
                    y2={rhythmBottom - 4}
                    stroke="#DCE6F7"
                    strokeWidth={1.8}
                  />
                )}
              </g>
            ))}

            {/* Notes: Fret Pills + Techniques + Rhythm Stems + Note Names + Jianpu */}
            {visibleNotes.map((n) => {
              const x = timeToX(n.time);
              if (x < leftAxisW - 14 || x > svgW + 14) return null;
              const y = tabTop + (n.stringNum - 1) * rowH;
              const isHit =
                currentTime >= n.time - 0.04 && currentTime <= n.time + Math.max(0.22, n.duration);
              const isLongNote = n.duration >= secPerBeat * 1.6;
              const noteLetter = NOTE_NAMES_SHARP[n.midi % 12];
              const noteOctave = Math.floor(n.midi / 12) - 1;
              const jp = getJianpuInfo(n.midi);

              return (
                <g
                  key={n.id}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onSelectNote(n)}
                >
                  {/* Technique symbol above top string */}
                  {n.technique && (
                    <text
                      x={x}
                      y={46}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="800"
                      fill="#F5C953"
                    >
                      {n.technique === '~' ? '∿' : n.technique.toUpperCase()}
                    </text>
                  )}

                  {/* Fret Pill */}
                  <rect
                    x={x - 10}
                    y={y - 9}
                    width={20}
                    height={18}
                    rx={5}
                    fill={isHit ? '#38BDF8' : '#111A2B'}
                    stroke={isHit ? '#BAE6FD' : '#253552'}
                    strokeWidth={isHit ? 1.4 : 1}
                    filter={isHit ? 'url(#cyanNoteGlow)' : undefined}
                  />
                  <text
                    x={x}
                    y={y + 4}
                    textAnchor="middle"
                    fontSize="11.5"
                    fontWeight="800"
                    fill={isHit ? '#061320' : '#F1F5FF'}
                  >
                    {n.fret}
                  </text>

                  {/* Rhythm Stem or Long Note Oval + Tie Arc */}
                  {isLongNote ? (
                    <g>
                      <ellipse
                        cx={x}
                        cy={rhythmTop + 9}
                        rx={5.5}
                        ry={3.8}
                        fill="none"
                        stroke="#DCE6F7"
                        strokeWidth={1.6}
                      />
                      <path
                        d={`M ${x + 8} ${rhythmTop + 8} Q ${x + Math.min(90, n.duration * pxPerSec * 0.45)} ${rhythmTop + 1} ${x + Math.min(180, n.duration * pxPerSec * 0.85)} ${rhythmTop + 8}`}
                        fill="none"
                        stroke="#94A6C4"
                        strokeWidth={1.3}
                      />
                    </g>
                  ) : (
                    <line
                      x1={x}
                      y1={rhythmTop}
                      x2={x}
                      y2={rhythmBottom}
                      stroke={isHit ? '#38BDF8' : '#C8D6EE'}
                      strokeWidth={1.5}
                    />
                  )}

                  {/* Absolute Note Name Row (e.g. C#3, D3, E4) */}
                  {showNoteNames && (
                    <text x={x} y={noteNameY} textAnchor="middle" fontSize="11.5" fontWeight="700" fill={isHit ? '#38BDF8' : '#DCE6F7'}>
                      {noteLetter}
                      <tspan fontSize="8.5" fill="#7D8DA9" dy="1">
                        {noteOctave}
                      </tspan>
                    </text>
                  )}

                  {/* Jianpu Row with Octave Dots above/below */}
                  {showJianpu && (
                    <g>
                      {jp.octaveShift > 0 && (
                        <circle cx={x} cy={jianpuY - 12} r={1.6} fill="#F5C953" />
                      )}
                      <text
                        x={x}
                        y={jianpuY}
                        textAnchor="middle"
                        fontSize="12"
                        fontWeight="800"
                        fill={isHit ? '#38BDF8' : '#F5C953'}
                      >
                        {jp.acc && (
                          <tspan fontSize="9.5" dy="-1">
                            {jp.acc}
                          </tspan>
                        )}
                        <tspan dy={jp.acc ? '1' : '0'}>{jp.num}</tspan>
                      </text>
                      {jp.octaveShift < 0 && (
                        <circle cx={x} cy={jianpuY + 5} r={1.6} fill="#F5C953" />
                      )}
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* Left Sticky Header Column */}
          <rect x={0} y={0} width={leftAxisW} height={svgH} fill="#090E18" />
          <line x1={leftAxisW} y1={0} x2={leftAxisW} y2={svgH} stroke="#1E2A40" strokeWidth={1.2} />
          {['e', 'B', 'G', 'D', 'A', 'E'].map((name, i) => (
            <text
              key={`lbl-${name}`}
              x={leftAxisW / 2}
              y={tabTop + i * rowH + 4}
              textAnchor="middle"
              fontSize="12"
              fontWeight="700"
              fill="#B4C3DC"
            >
              {name}
            </text>
          ))}
          {showNoteNames && (
            <text
              x={leftAxisW / 2}
              y={noteNameY}
              textAnchor="middle"
              fontSize="11.5"
              fontWeight="700"
              fill="#38BDF8"
            >
              音名
            </text>
          )}
          {showJianpu && (
            <text
              x={leftAxisW / 2}
              y={jianpuY}
              textAnchor="middle"
              fontSize="11.5"
              fontWeight="700"
              fill="#F5C953"
            >
              簡譜
            </text>
          )}
        </svg>

        {/* Bottom Footer Display Bar (exact pill style from Image 1) */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            padding: '10px 14px',
            borderTop: '1px solid #1B273D',
            background: '#0B111E',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>譜面顯示：</span>

            <button
              onClick={() => setShowNoteNames((v) => !v)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '5px 12px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                background: showNoteNames ? 'rgba(14, 165, 233, 0.16)' : '#131C2E',
                border: `1.2px solid ${showNoteNames ? '#38BDF8' : '#26344D'}`,
                color: showNoteNames ? '#BAE6FD' : '#7D8DA9',
              }}
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 999,
                  background: showNoteNames ? '#38BDF8' : '#475569',
                }}
              />
              絕對音 (C / D / E...)
            </button>

            <button
              onClick={() => setShowJianpu((v) => !v)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '5px 12px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                background: showJianpu ? 'rgba(245, 201, 83, 0.14)' : '#131C2E',
                border: `1.2px solid ${showJianpu ? '#D4B26A' : '#26344D'}`,
                color: showJianpu ? '#FDE68A' : '#7D8DA9',
              }}
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 999,
                  background: showJianpu ? '#F5C953' : '#475569',
                }}
              />
              簡譜 (1 / 2 / 3 / 4...)
            </button>

            <button
              onClick={() => setMonoOnly((v) => !v)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '5px 12px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                background: monoOnly ? 'rgba(99, 102, 241, 0.2)' : '#131C2E',
                border: `1.2px solid ${monoOnly ? '#818CF8' : '#26344D'}`,
                color: monoOnly ? '#E0E7FF' : '#8A9BB8',
              }}
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 999,
                  background: monoOnly ? '#818CF8' : '#475569',
                }}
              />
              單音主旋律 (Mono)
            </button>

            {showJianpu && (
              <button
                onClick={() => setMovableDo((v) => !v)}
                style={{
                  padding: '4px 11px',
                  borderRadius: 8,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: 'rgba(245, 201, 83, 0.08)',
                  border: '1px dashed #B5954E',
                  color: '#F5C953',
                }}
                title="點擊切換首調 / 固定調 (1=C)"
              >
                基準：{movableDo ? `1=${score.keyName}` : '1=C'}
              </button>
            )}
          </div>

          <span style={{ fontSize: 11.5, color: '#6E7F9C' }}>點擊任意音符可立即跳轉並試聽</span>
        </div>
      </div>
      )}

      {/* Live Horizontal Guitar Fretboard */}
      {showFretboard && (
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 13.5, fontWeight: 700, color: '#9CC1FF' }}>吉他指板</span>
          <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
            藍點＝當前演奏音符 · 金框＝伴奏和弦把位
          </span>
        </div>
        <HorizontalFretboard
          minFret={0}
          maxFret={maxFretRange}
          dots={fretboardDots}
          trailArrows={trailArrows}
          slidingPointer={slidingPointer}
          onNoteClick={(_s, _f, midi) => onFretClick(midi)}
        />
      </div>
      )}
    </div>
  );
};
