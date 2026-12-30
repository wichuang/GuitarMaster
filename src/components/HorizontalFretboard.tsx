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

export interface FretTrailArrow {
  from: { stringIdx: number; fret: number };
  to: { stringIdx: number; fret: number };
  opacity: number;
  color?: string;
}

interface HorizontalFretboardProps {
  minFret: number;
  maxFret: number;
  dots: FretDot[];
  highlightRange?: { minFret: number; maxFret: number; color: string } | null;
  connectLines?: { from: { stringIdx: number; fret: number }; to: { stringIdx: number; fret: number }; color: string }[];
  trailArrows?: FretTrailArrow[];
  slidingPointer?: { stringIdx: number; fret: number; label?: string } | null;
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
  trailArrows,
  slidingPointer,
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

        {/* Water-Droplet / Teardrop Comet Trails between consecutive notes */}
        {trailArrows && trailArrows.length > 0 && (
          <g>
            <defs>
              <filter id="fretTrailGlow" x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation="2.8" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            {trailArrows.map((tr, idx) => {
              if (
                tr.from.fret < minFret ||
                tr.from.fret > maxFret ||
                tr.to.fret < minFret ||
                tr.to.fret > maxFret
              ) {
                return null;
              }
              const x1 = fretCenterX(tr.from.fret);
              const y1 = stringY(tr.from.stringIdx);
              const x2 = fretCenterX(tr.to.fret);
              const y2 = stringY(tr.to.stringIdx);
              const dx = x2 - x1;
              const dy = y2 - y1;
              const dist = Math.hypot(dx, dy);
              if (dist < 4) return null;

              const ux = dx / dist;
              const uy = dy / dist;
              // Perpendicular unit vector for teardrop width
              const px = -uy;
              const py = ux;

              const trim = Math.min(dotRadius + 1, dist * 0.28);
              const hx = x2 - ux * trim;
              const hy = y2 - uy * trim;
              const cx = (x1 + hx) / 2;
              const cy = (y1 + hy) / 2 - Math.min(18, dist * 0.2);

              // Tapered teardrop ribbon: narrow point at (x1, y1), swelling into a rounded droplet head at (hx, hy)
              const headRadius = 4.6;
              const gradId = `dropGrad-${idx}`;
              const leftHeadX = hx + px * headRadius;
              const leftHeadY = hy + py * headRadius;
              const rightHeadX = hx - px * headRadius;
              const rightHeadY = hy - py * headRadius;
              const tipX = hx + ux * (headRadius * 1.15);
              const tipY = hy + uy * (headRadius * 1.15);

              return (
                <g key={`tr-drop-${idx}`} opacity={tr.opacity} filter="url(#fretTrailGlow)">
                  <defs>
                    <linearGradient id={gradId} x1={x1} y1={y1} x2={hx} y2={hy} gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor={tr.color || '#38BDF8'} stopOpacity="0.06" />
                      <stop offset="60%" stopColor={tr.color || '#7DD3FC'} stopOpacity="0.62" />
                      <stop offset="100%" stopColor="#E0F2FE" stopOpacity="0.96" />
                    </linearGradient>
                  </defs>
                  {/* Tapered liquid teardrop body */}
                  <path
                    d={`M ${x1} ${y1} Q ${cx + px * 1.8} ${cy + py * 1.8} ${leftHeadX} ${leftHeadY} Q ${tipX} ${tipY} ${rightHeadX} ${rightHeadY} Q ${cx - px * 1.8} ${cy - py * 1.8} ${x1} ${y1} Z`}
                    fill={`url(#${gradId})`}
                  />
                  {/* Luminous water droplet head + specular highlight */}
                  <circle cx={hx} cy={hy} r={headRadius * 0.78} fill="#BAE6FD" opacity={0.9} />
                  <circle cx={hx - ux * 1.2 + px * 1.2} cy={hy - uy * 1.2 + py * 1.2} r={1.4} fill="#FFFFFF" />
                </g>
              );
            })}
          </g>
        )}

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

        {/* Smoothly Sliding Active Note Pointer (glides from note to note like 3D guitar) */}
        {slidingPointer && slidingPointer.fret >= minFret && slidingPointer.fret <= maxFret && (
          <g
            style={{
              transform: `translate(${fretCenterX(slidingPointer.fret)}px, ${stringY(slidingPointer.stringIdx)}px)`,
              transition: 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1)',
              pointerEvents: 'none',
            }}
          >
            <circle
              cx={0}
              cy={0}
              r={dotRadius + 5}
              fill="rgba(56, 189, 248, 0.22)"
              stroke="#38BDF8"
              strokeWidth={2}
            />
            <circle
              cx={0}
              cy={0}
              r={dotRadius + 1}
              fill="#2B6BF3"
              stroke="#BAE6FD"
              strokeWidth={2}
            />
            {slidingPointer.label && (
              <text
                x={0}
                y={3.5}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight="800"
                fill="#FFFFFF"
              >
                {slidingPointer.label}
              </text>
            )}
          </g>
        )}
      </svg>
    </div>
  );
};
