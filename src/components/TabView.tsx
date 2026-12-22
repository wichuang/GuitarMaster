import React, { useEffect, useRef } from 'react';
import { STANDARD_STRING_NAMES, STANDARD_TUNING_MIDI } from '../music/theory';

export interface SimpleTabNote {
  stringIdx: number; // 0 = low E, 5 = high e
  fret: number;
  measure?: number;
  tripletGroup?: boolean;
  technique?: string;
}

interface TabViewProps {
  notes: SimpleTabNote[];
  activeIndex: number;
  onSelectIndex?: (index: number, midi: number) => void;
}

export const TabView: React.FC<TabViewProps> = ({ notes, activeIndex, onSelectIndex }) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stepW = 36;
  const padLeft = 42;
  const padRight = 24;
  const padTop = 20;
  const rowH = 18;
  const width = Math.max(320, padLeft + notes.length * stepW + padRight);
  const height = padTop + 5 * rowH + 30;

  useEffect(() => {
    if (activeIndex >= 0 && scrollRef.current) {
      const targetX = padLeft + activeIndex * stepW - scrollRef.current.clientWidth / 2;
      scrollRef.current.scrollTo({ left: Math.max(0, targetX), behavior: 'smooth' });
    }
  }, [activeIndex]);

  const stringY = (sIdx: number) => padTop + (5 - sIdx) * rowH;

  return (
    <div
      ref={scrollRef}
      style={{
        width: '100%',
        overflowX: 'auto',
        background: '#111724',
        borderRadius: 12,
        border: '1px solid #243047',
        padding: '6px 0',
      }}
    >
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: 'block' }}>
        {/* TAB label */}
        <text x={14} y={14} fontSize="10" fontWeight="700" fill="#98A6BF">
          TAB
        </text>

        {/* Horizontal TAB lines */}
        {Array.from({ length: 6 }).map((_, sIdx) => {
          const y = stringY(sIdx);
          return (
            <g key={`tstr-${sIdx}`}>
              <text x={16} y={y + 3.5} textAnchor="middle" fontSize="10" fontWeight="600" fill="#70809C">
                {STANDARD_STRING_NAMES[sIdx]}
              </text>
              <line x1={32} y1={y} x2={width - 12} y2={y} stroke="#2E3B55" strokeWidth={1.1} />
            </g>
          );
        })}

        {/* Measure barlines */}
        {notes.map((n, idx) => {
          const prevMeasure = idx > 0 ? notes[idx - 1].measure : 0;
          if (n.measure && n.measure !== prevMeasure) {
            const x = padLeft + idx * stepW - stepW * 0.45;
            return (
              <g key={`bar-${idx}`}>
                <line x1={x} y1={padTop} x2={x} y2={padTop + 5 * rowH} stroke="#445676" strokeWidth={1.3} />
                <text x={x + 4} y={13} fontSize="9.5" fill="#7D8DA9">
                  {n.measure}
                </text>
              </g>
            );
          }
          return null;
        })}

        {/* Playhead vertical cursor */}
        {activeIndex >= 0 && activeIndex < notes.length && (
          <line
            x1={padLeft + activeIndex * stepW}
            y1={padTop - 6}
            x2={padLeft + activeIndex * stepW}
            y2={padTop + 5 * rowH + 8}
            stroke="#4A90FF"
            strokeWidth={2}
            opacity={0.85}
          />
        )}

        {/* Notes */}
        {notes.map((n, idx) => {
          const x = padLeft + idx * stepW;
          const y = stringY(n.stringIdx);
          const isActive = idx === activeIndex;
          const midi = STANDARD_TUNING_MIDI[n.stringIdx] + n.fret;
          return (
            <g
              key={`tn-${idx}`}
              style={{ cursor: 'pointer' }}
              onClick={() => onSelectIndex && onSelectIndex(idx, midi)}
            >
              <rect
                x={x - 10}
                y={y - 8}
                width={20}
                height={16}
                rx={4}
                fill={isActive ? '#2B6BF3' : '#111724'}
              />
              <text
                x={x}
                y={y + 4}
                textAnchor="middle"
                fontSize="11.5"
                fontWeight="700"
                fill={isActive ? '#FFFFFF' : '#DDE7F7'}
              >
                {n.fret}
              </text>
              {n.technique && (
                <text x={x + 12} y={y - 3} fontSize="8.5" fill="#7BA9FF" fontWeight="700">
                  {n.technique}
                </text>
              )}
              {/* Triplet bracket hint */}
              {n.tripletGroup && idx % 3 === 0 && idx + 2 < notes.length && (
                <g>
                  <line
                    x1={x}
                    y1={padTop + 5 * rowH + 16}
                    x2={x + 2 * stepW}
                    y2={padTop + 5 * rowH + 16}
                    stroke="#536585"
                    strokeWidth={1.1}
                  />
                  <text
                    x={x + stepW}
                    y={padTop + 5 * rowH + 26}
                    textAnchor="middle"
                    fontSize="9"
                    fill="#7C8CA8"
                  >
                    3
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};
