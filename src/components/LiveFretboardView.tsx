import React, { useMemo, useState } from 'react';
import { UnifiedChord, UnifiedNote, UnifiedScore } from '../score/unifiedScore';
import { HorizontalFretboard, FretDot } from './HorizontalFretboard';
import { NOTE_NAMES_SHARP, STANDARD_TUNING_MIDI, noteToSemitone, semitoneToNote } from '../music/theory';

interface LiveFretboardViewProps {
  score: UnifiedScore;
  currentTime: number;
  activeChord: UnifiedChord | null;
  onSelectNote: (note: UnifiedNote) => void;
  onFretClick: (midi: number) => void;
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

export const LiveFretboardView: React.FC<LiveFretboardViewProps> = ({
  score,
  currentTime,
  activeChord,
  onSelectNote,
  onFretClick,
}) => {
  const [showNoteNames, setShowNoteNames] = useState<boolean>(true);
  const [showJianpu, setShowJianpu] = useState<boolean>(true);
  const [movableDo, setMovableDo] = useState<boolean>(true);
  const [monoOnly, setMonoOnly] = useState<boolean>(false);

  const keyRootSemitone = useMemo(() => noteToSemitone(score.keyName || 'C'), [score.keyName]);

  // Filter mono lead notes (keep highest note when simultaneous) if monoOnly is enabled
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

  // Virtualized 60fps time window (-1.5s .. +5.5s around playhead)
  const visibleNotes = useMemo(() => {
    return displayNotes.filter((n) => n.time >= currentTime - 1.5 && n.time <= currentTime + 5.5);
  }, [displayNotes, currentTime]);

  const activeNotes = useMemo(() => {
    return displayNotes.filter(
      (n) => currentTime >= n.time - 0.03 && currentTime <= n.time + Math.max(0.26, n.duration)
    );
  }, [displayNotes, currentTime]);

  // Horizontal fretboard dots: active notes (bright blue) + current chord voicing (soft gold)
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

  const pxPerSec = 115;
  const playheadX = 110;
  const svgW = 760;
  const tabTop = 26;
  const rowH = 20;
  const svgH = tabTop + 5 * rowH + (showNoteNames ? 20 : 0) + (showJianpu ? 18 : 0) + 18;

  const formatJianpu = (midi: number): string => {
    const ref = movableDo ? keyRootSemitone : 0;
    const rel = ((midi - ref) % 12 + 12) % 12;
    return JIANPU_MAP[rel] || '1';
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* 60fps Interactive Scrolling TAB Card */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontSize: 13.5, fontWeight: 700, color: '#9CC1FF' }}>互動六線譜（點選音符可跳轉試聽）</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              className={`btn btn-sm ${showNoteNames ? 'btn-outline-active' : ''}`}
              onClick={() => setShowNoteNames((v) => !v)}
            >
              音名
            </button>
            <button
              className={`btn btn-sm ${showJianpu ? 'btn-outline-active' : ''}`}
              onClick={() => setShowJianpu((v) => !v)}
            >
              簡譜
            </button>
            {showJianpu && (
              <button
                className="btn btn-sm"
                onClick={() => setMovableDo((v) => !v)}
                title="切換首調 / 固定調簡譜"
              >
                {movableDo ? `首調 (1=${score.keyName})` : '固定調 (1=C)'}
              </button>
            )}
            <button
              className={`btn btn-sm ${monoOnly ? 'btn-primary' : ''}`}
              onClick={() => setMonoOnly((v) => !v)}
              title="僅顯示單音主旋律"
            >
              Mono 主旋律
            </button>
          </div>
        </div>

        <div
          style={{
            width: '100%',
            overflow: 'hidden',
            background: '#0E1420',
            borderRadius: 12,
            border: '1px solid #243047',
          }}
        >
          <svg
            width="100%"
            viewBox={`0 0 ${svgW} ${svgH}`}
            style={{ display: 'block', minHeight: 158 }}
          >
            {/* 6 String Lines */}
            {['e', 'B', 'G', 'D', 'A', 'E'].map((name, i) => {
              const y = tabTop + i * rowH;
              return (
                <g key={name}>
                  <text x={18} y={y + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="#7D8DA9">
                    {name}
                  </text>
                  <line x1={34} y1={y} x2={svgW - 10} y2={y} stroke="#28354D" strokeWidth={1.1} />
                </g>
              );
            })}

            {/* Playhead Cursor */}
            <line
              x1={playheadX}
              y1={tabTop - 10}
              x2={playheadX}
              y2={tabTop + 5 * rowH + 10}
              stroke="#38BDF8"
              strokeWidth={2.2}
            />

            {/* Virtualized Notes */}
            {visibleNotes.map((n) => {
              const x = playheadX + (n.time - currentTime) * pxPerSec;
              if (x < 36 || x > svgW - 12) return null;
              const y = tabTop + (n.stringNum - 1) * rowH;
              const isHit = currentTime >= n.time - 0.04 && currentTime <= n.time + Math.max(0.24, n.duration);
              const noteName = `${NOTE_NAMES_SHARP[n.midi % 12]}${Math.floor(n.midi / 12) - 1}`;
              return (
                <g
                  key={n.id}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onSelectNote(n)}
                >
                  <rect
                    x={x - 11}
                    y={y - 8}
                    width={22}
                    height={16}
                    rx={4}
                    fill={isHit ? '#2B6BF3' : '#162033'}
                    stroke={isHit ? '#68D3FF' : '#354769'}
                    strokeWidth={1.1}
                  />
                  <text
                    x={x}
                    y={y + 4}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="800"
                    fill="#FFFFFF"
                  >
                    {n.fret}
                  </text>
                  {n.technique && (
                    <text x={x + 12} y={y - 4} fontSize="9" fontWeight="800" fill="#F5C953">
                      {n.technique.toUpperCase()}
                    </text>
                  )}
                  {showNoteNames && (
                    <text
                      x={x}
                      y={tabTop + 5 * rowH + 22}
                      textAnchor="middle"
                      fontSize="9.5"
                      fill={isHit ? '#68D3FF' : '#94A6C4'}
                    >
                      {noteName}
                    </text>
                  )}
                  {showJianpu && (
                    <text
                      x={x}
                      y={tabTop + 5 * rowH + (showNoteNames ? 38 : 22)}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill={isHit ? '#F5C953' : '#6F82A3'}
                    >
                      {formatJianpu(n.midi)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Live Horizontal Guitar Fretboard */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 13.5, fontWeight: 700, color: '#9CC1FF' }}>即時吉他指板</span>
          <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
            藍點＝當前演奏音符 · 金框＝伴奏和弦把位
          </span>
        </div>
        <HorizontalFretboard
          minFret={0}
          maxFret={15}
          dots={fretboardDots}
          onNoteClick={(_s, _f, midi) => onFretClick(midi)}
        />
      </div>
    </div>
  );
};
