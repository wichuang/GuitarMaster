import React from 'react';
import { STANDARD_STRING_NAMES, STANDARD_TUNING_MIDI } from '../music/theory';

export interface FretDot {
  stringIdx: number; // 0 = low E (bottom row), 5 = high e (top row)
  fret: number;
  label: string;
  color?: string;
  textColor?: string;
  ringColor?: string;
  dimmed?: boolean;
  active?: boolean;
}

interface HorizontalFretboardProps {
  minFret: number;
  maxFret: number;
  dots: FretDot[];
  highlightRange?: { minFret: number; maxFret: number; color: string } | null;
  connectLines?: { from: { stringIdx: number; fret: number }; to: { stringIdx: number; fret: number }; color: string }[];
  showStringNames?: boolean;
  onNoteClick?: (stringIdx: number, fret: number, midi: number) => void;
  compact?: boolean;
}

export const HorizontalFretboard: React.FC<HorizontalFretboardProps> = ({
  minFret,
  maxFret,
  dots,
  highlightRange,
  connectLines,
  showStringNames = true,
  onNoteClick,
  compact = false,
}) => {
  const showOpen = minFret === 0;
  const startFret = showOpen ? 1 : minFret;
  const fretCount = Math.max(1, maxFret - startFret + 1);

  const cellW = fretCount > 12 ? 32 : compact ? 38 : 48;
  const rowH = compact ? 22 : 28;
  const padLeft = showStringNames ? (showOpen ? 46 : 30) : showOpen ? 30 : 14;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 24;

  const width = padLeft + fretCount * cellW + padRight;
  const height = padTop + 5 * rowH + padBottom;

  // String 5 (high e) at top (row 0), String 0 (low E) at bottom (row 5)
  const stringY = (sIdx: number) => padTop + (5 - sIdx) * rowH;
  const fretCenterX = (fret: number) => {
    if (fret === 0) return padLeft - 14;
    return padLeft + (fret - startFret + 0.5) * cellW;
  };
  const fretLineX = (idx: number) => padLeft + idx * cellW;

  const dotRadius = fretCount > 12 ? 8.5 : compact ? 9.5 : 11.5;

  return (
    <div style={{ width: '100%', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
      <svg
        width="100%"
        viewBox={`0 0 ${width} ${height}`}
        style={{ minWidth: fretCount > 12 ? 520 : 280, display: 'block', margin: '0 auto' }}
      >
        {/* Highlight CAGED range box */}
        {highlightRange && (
          <rect
            x={Math.max(padLeft - 22, fretLineX(Math.max(0, highlightRange.minFret - startFret)))}
            y={padTop - 10}
            width={Math.max(
              cellW,
              (Math.min(maxFret, highlightRange.maxFret) - Math.max(startFret, highlightRange.minFret) + 1) * cellW
            )}
            height={5 * rowH + 20}
            rx={10}
            fill={highlightRange.color}
            fillOpacity={0.14}
            stroke={highlightRange.color}
            strokeOpacity={0.55}
            strokeWidth={1.5}
          />
        )}

        {/* Fretboard background */}
        <rect
          x={padLeft}
          y={padTop}
          width={fretCount * cellW}
          height={5 * rowH}
          fill="#111724"
          rx={3}
        />

        {/* Fret marker inlays (3, 5, 7, 9, 12, 15) */}
        {Array.from({ length: fretCount }).map((_, idx) => {
          const fret = startFret + idx;
          const cx = fretCenterX(fret);
          const midY = padTop + 2.5 * rowH;
          if ([3, 5, 7, 9, 15].includes(fret)) {
            return <circle key={`inlay-${fret}`} cx={cx} cy={midY} r={3.2} fill="#26324A" />;
          }
          if (fret === 12) {
            return (
              <g key={`inlay-${fret}`}>
                <circle cx={cx} cy={padTop + 1.5 * rowH} r={3.2} fill="#26324A" />
                <circle cx={cx} cy={padTop + 3.5 * rowH} r={3.2} fill="#26324A" />
              </g>
            );
          }
          return null;
        })}

        {/* Vertical fret wires */}
        {Array.from({ length: fretCount + 1 }).map((_, idx) => {
          const x = fretLineX(idx);
          const isNut = showOpen && idx === 0;
          return (
            <line
              key={`wire-${idx}`}
              x1={x}
              y1={padTop}
              x2={x}
              y2={padTop + 5 * rowH}
              stroke={isNut ? '#DCE6F7' : '#35435E'}
              strokeWidth={isNut ? 4 : 1.2}
            />
          );
        })}

        {/* Horizontal strings */}
        {Array.from({ length: 6 }).map((_, sIdx) => {
          const y = stringY(sIdx);
          return (
            <g key={`str-${sIdx}`}>
              {showStringNames && (
                <text
                  x={showOpen ? 10 : 12}
                  y={y + 4}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="600"
                  fill="#7D8CA8"
                >
                  {STANDARD_STRING_NAMES[sIdx]}
                </text>
              )}
              <line
                x1={padLeft}
                y1={y}
                x2={padLeft + fretCount * cellW}
                y2={y}
                stroke="#5A6C8D"
                strokeWidth={2.0 - sIdx * 0.22}
              />
            </g>
          );
        })}

        {/* Fret numbers below */}
        {Array.from({ length: fretCount }).map((_, idx) => {
          const fret = startFret + idx;
          return (
            <text
              key={`fnum-${fret}`}
              x={fretCenterX(fret)}
              y={height - 6}
              textAnchor="middle"
              fontSize="10"
              fontWeight="600"
              fill="#7A89A6"
            >
              {fret}
            </text>
          );
        })}

        {/* Connection lines (e.g., CAGED chord skeleton) */}
        {connectLines &&
          connectLines.map((line, i) => (
            <line
              key={`conn-${i}`}
              x1={fretCenterX(line.from.fret)}
              y1={stringY(line.from.stringIdx)}
              x2={fretCenterX(line.to.fret)}
              y2={stringY(line.to.stringIdx)}
              stroke={line.color}
              strokeWidth={2.5}
              strokeLinecap="round"
              opacity={0.85}
            />
          ))}

        {/* Note Dots */}
        {dots.map((dot, idx) => {
          if (dot.fret < minFret || dot.fret > maxFret) return null;
          const cx = fretCenterX(dot.fret);
          const cy = stringY(dot.stringIdx);
          const fill = dot.color || '#E8EEF8';
          const textColor = dot.textColor || (fill === '#E8EEF8' ? '#101725' : '#FFFFFF');
          const midi = STANDARD_TUNING_MIDI[dot.stringIdx] + dot.fret;
          return (
            <g
              key={`dot-${dot.stringIdx}-${dot.fret}-${idx}`}
              style={{ cursor: onNoteClick ? 'pointer' : 'default' }}
              opacity={dot.dimmed ? 0.35 : 1}
              onClick={() => onNoteClick && onNoteClick(dot.stringIdx, dot.fret, midi)}
            >
              {dot.active && (
                <circle cx={cx} cy={cy} r={dotRadius + 4} fill="none" stroke="#62A0FF" strokeWidth={2.2} />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={dotRadius}
                fill={fill}
                stroke={dot.ringColor || 'none'}
                strokeWidth={dot.ringColor ? 2 : 0}
              />
              <text
                x={cx}
                y={cy + 3.4}
                textAnchor="middle"
                fontSize={dot.label.length > 2 ? '8' : dot.label.length > 1 ? '9' : '10'}
                fontWeight="700"
                fill={textColor}
              >
                {dot.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
