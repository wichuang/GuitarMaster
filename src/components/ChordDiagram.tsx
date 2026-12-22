import React from 'react';
import { ChordVoicing } from '../music/chords';
import { STANDARD_TUNING_MIDI, semitoneToNote } from '../music/theory';

export type DiagramLabelMode = 'fingers' | 'notes' | 'intervals' | 'none';

interface ChordDiagramProps {
  voicing: ChordVoicing;
  rootSemitone?: number;
  labelMode?: DiagramLabelMode;
  dotColor?: string;
  rootColor?: string;
  compact?: boolean;
  onClick?: () => void;
}

export const ChordDiagram: React.FC<ChordDiagramProps> = ({
  voicing,
  rootSemitone,
  labelMode = 'fingers',
  dotColor = '#E8EEF8',
  rootColor = '#EF6A5B',
  compact = false,
  onClick,
}) => {
  const numFrets = 5;
  const width = compact ? 116 : 138;
  const height = compact ? 128 : 148;
  const padLeft = 24;
  const padRight = 14;
  const padTop = 22;
  const padBottom = 10;

  const gridW = width - padLeft - padRight;
  const gridH = height - padTop - padBottom;
  const stringGap = gridW / 5;
  const fretGap = gridH / numFrets;

  const baseFret = voicing.baseFret || 1;
  const isNut = baseFret === 1;

  const getDotText = (sIdx: number, fret: number, finger: number): string => {
    if (labelMode === 'none') return '';
    if (labelMode === 'fingers') return finger > 0 ? String(finger) : '';
    const midi = STANDARD_TUNING_MIDI[sIdx] + fret;
    if (labelMode === 'notes') return semitoneToNote(midi);
    if (labelMode === 'intervals' && rootSemitone !== undefined) {
      const rel = ((midi - rootSemitone) % 12 + 12) % 12;
      const map: Record<number, string> = {
        0: '1',
        1: 'b2',
        2: '2',
        3: 'b3',
        4: '3',
        5: '4',
        6: 'b5',
        7: '5',
        8: 'b6',
        9: '6',
        10: 'b7',
        11: '7',
      };
      return map[rel] || '';
    }
    return '';
  };

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      onClick={onClick}
      style={{ cursor: onClick ? 'pointer' : 'default', display: 'block', margin: '0 auto' }}
    >
      {/* Fret label if baseFret > 1 */}
      {!isNut && (
        <text
          x={padLeft - 6}
          y={padTop + fretGap * 0.65}
          textAnchor="end"
          fontSize="10"
          fontWeight="600"
          fill="#98A6BF"
        >
          {baseFret}fr
        </text>
      )}

      {/* Nut or top fret line */}
      <line
        x1={padLeft}
        y1={padTop}
        x2={padLeft + gridW}
        y2={padTop}
        stroke={isNut ? '#D7E2F2' : '#4C5C78'}
        strokeWidth={isNut ? 4 : 1.5}
        strokeLinecap="round"
      />

      {/* Horizontal fret lines */}
      {Array.from({ length: numFrets }).map((_, idx) => {
        const y = padTop + (idx + 1) * fretGap;
        return (
          <line
            key={`f-${idx}`}
            x1={padLeft}
            y1={y}
            x2={padLeft + gridW}
            y2={y}
            stroke="#3B4963"
            strokeWidth={1.2}
          />
        );
      })}

      {/* Vertical string lines */}
      {Array.from({ length: 6 }).map((_, sIdx) => {
        const x = padLeft + sIdx * stringGap;
        return (
          <line
            key={`s-${sIdx}`}
            x1={x}
            y1={padTop}
            x2={x}
            y2={padTop + gridH}
            stroke="#566785"
            strokeWidth={1.4 - sIdx * 0.08}
          />
        );
      })}

      {/* Open (o) and Muted (x) indicators */}
      {voicing.frets.map((fret, sIdx) => {
        const x = padLeft + sIdx * stringGap;
        const y = padTop - 9;
        if (fret === -1) {
          return (
            <text
              key={`m-${sIdx}`}
              x={x}
              y={y + 3}
              textAnchor="middle"
              fontSize="11"
              fontWeight="600"
              fill="#7A89A6"
            >
              ×
            </text>
          );
        }
        if (fret === 0) {
          return (
            <circle
              key={`o-${sIdx}`}
              cx={x}
              cy={y}
              r={4}
              fill="none"
              stroke="#C5D2E8"
              strokeWidth={1.4}
            />
          );
        }
        return null;
      })}

      {/* Barre bar */}
      {voicing.barre && (() => {
        const rel = voicing.barre.fret - baseFret;
        if (rel < 0 || rel >= numFrets) return null;
        const y = padTop + (rel + 0.5) * fretGap;
        const x1 = padLeft + voicing.barre.fromString * stringGap;
        const x2 = padLeft + voicing.barre.toString * stringGap;
        return (
          <line
            x1={x1}
            y1={y}
            x2={x2}
            y2={y}
            stroke={dotColor}
            strokeWidth={13}
            strokeLinecap="round"
            opacity={0.95}
          />
        );
      })()}

      {/* Finger dots */}
      {voicing.frets.map((fret, sIdx) => {
        if (fret <= 0) return null;
        const rel = fret - baseFret;
        if (rel < 0 || rel >= numFrets) return null;
        const x = padLeft + sIdx * stringGap;
        const y = padTop + (rel + 0.5) * fretGap;
        const midi = STANDARD_TUNING_MIDI[sIdx] + fret;
        const isRoot = rootSemitone !== undefined && ((midi - rootSemitone) % 12 + 12) % 12 === 0;
        const text = getDotText(sIdx, fret, voicing.fingers[sIdx]);
        const fill = isRoot && labelMode !== 'fingers' ? rootColor : dotColor;
        const textFill = fill === '#E8EEF8' ? '#0F1522' : '#FFFFFF';
        return (
          <g key={`d-${sIdx}`}>
            <circle
              cx={x}
              cy={y}
              r={7.5}
              fill={fill}
              stroke={isRoot ? rootColor : 'none'}
              strokeWidth={isRoot ? 1.8 : 0}
            />
            {text && (
              <text
                x={x}
                y={y + 3.2}
                textAnchor="middle"
                fontSize={text.length > 1 ? '8' : '9.5'}
                fontWeight="700"
                fill={textFill}
              >
                {text}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
};
