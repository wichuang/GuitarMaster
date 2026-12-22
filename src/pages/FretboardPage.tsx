import React, { useState, useMemo } from 'react';
import { Star, Settings, Play } from 'lucide-react';
import {
  DISPLAY_NOTES,
  SCALES,
  CAGED_COLORS,
  CagedLetter,
  STANDARD_TUNING_MIDI,
  INTERVAL_LABELS,
  getScaleById,
  semitoneToNote,
  ChordQuality,
  CHORD_INTERVALS,
} from '../music/theory';
import { getCagedPositions, CAGED_ORDER } from '../music/caged';
import { getChordVoicings, voicingToMidiNotes } from '../music/chords';
import { audioEngine } from '../audio/audioEngine';

interface FretboardPageProps {
  initialRoot?: number;
  initialScaleId?: string;
  onSaveFavorite: (title: string, detail: string) => void;
}

export const FretboardPage: React.FC<FretboardPageProps> = ({
  initialRoot = 0,
  initialScaleId = 'major',
  onSaveFavorite,
}) => {
  const [rootSemitone, setRootSemitone] = useState<number>(initialRoot);
  const [scaleId, setScaleId] = useState<string>(initialScaleId);
  const [chordQuality, setChordQuality] = useState<ChordQuality>('maj');
  const [mode, setMode] = useState<'scale' | 'chord' | 'overlay'>('scale');
  const [showFullScale, setShowFullScale] = useState<boolean>(true);
  const [activeShapes, setActiveShapes] = useState<Record<CagedLetter, boolean>>({
    C: true,
    A: true,
    G: true,
    E: true,
    D: true,
  });
  const [labelType, setLabelType] = useState<'notes' | 'intervals'>('notes');
  const [showOutlines, setShowOutlines] = useState<boolean>(true);

  const scale = getScaleById(scaleId);
  const chordIntervals = CHORD_INTERVALS[chordQuality] || [0, 4, 7];

  const cagedPositions = useMemo(
    () => getCagedPositions(rootSemitone, scaleId.includes('minor'), scale.intervals),
    [rootSemitone, scaleId, scale.intervals]
  );

  const toggleShape = (letter: CagedLetter) => {
    setActiveShapes((prev) => ({ ...prev, [letter]: !prev[letter] }));
  };

  // Vertical fretboard geometry (frets 0..15)
  const totalFrets = 15;
  const width = 330;
  const padLeft = 44;
  const padRight = 24;
  const padTop = 36;
  const fretH = 38;
  const height = padTop + totalFrets * fretH + 20;
  const gridW = width - padLeft - padRight;
  const stringGap = gridW / 5;

  const stringX = (sIdx: number) => padLeft + sIdx * stringGap;
  const fretCenterY = (fret: number) => (fret === 0 ? padTop - 16 : padTop + (fret - 0.5) * fretH);

  const anyShapeSelected = Object.values(activeShapes).some(Boolean);

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 12 }}>
      {/* Vertical Full Fretboard matching 05-指板探索器-1.png */}
      <div
        style={{
          maxHeight: '58dvh',
          overflowY: 'auto',
          background: '#111724',
          borderRadius: 14,
          border: '1px solid var(--border-subtle)',
          padding: '8px 0',
        }}
      >
        <svg width="100%" viewBox={`0 0 ${width} ${height}`} style={{ maxWidth: 370, display: 'block', margin: '0 auto' }}>
          {/* Nut */}
          <line
            x1={padLeft}
            y1={padTop}
            x2={padLeft + gridW}
            y2={padTop}
            stroke="#E5ECF8"
            strokeWidth={4.5}
            strokeLinecap="round"
          />

          {/* Horizontal Frets */}
          {Array.from({ length: totalFrets }).map((_, idx) => {
            const fret = idx + 1;
            const y = padTop + fret * fretH;
            return (
              <g key={`vf-${fret}`}>
                <line x1={padLeft} y1={y} x2={padLeft + gridW} y2={y} stroke="#334059" strokeWidth={1.3} />
                <text
                  x={padLeft - 16}
                  y={padTop + (fret - 0.5) * fretH + 4}
                  textAnchor="end"
                  fontSize="11"
                  fontWeight="600"
                  fill="#7D8DA8"
                >
                  {fret}
                </text>
              </g>
            );
          })}

          {/* Vertical Strings */}
          {Array.from({ length: 6 }).map((_, sIdx) => {
            const x = stringX(sIdx);
            return (
              <line
                key={`vs-${sIdx}`}
                x1={x}
                y1={padTop}
                x2={x}
                y2={padTop + totalFrets * fretH}
                stroke="#647596"
                strokeWidth={2.0 - sIdx * 0.22}
              />
            );
          })}

          {/* Colored CAGED Outline Boxes */}
          {showOutlines &&
            cagedPositions.map((pos) => {
              if (!activeShapes[pos.letter]) return null;
              const yTop = pos.minFret === 0 ? padTop - 30 : padTop + (pos.minFret - 1) * fretH + 3;
              const yBot = padTop + Math.min(totalFrets, pos.maxFret) * fretH - 3;
              return (
                <rect
                  key={`box-${pos.letter}`}
                  x={padLeft - 14}
                  y={yTop}
                  width={gridW + 28}
                  height={Math.max(30, yBot - yTop)}
                  rx={12}
                  fill="none"
                  stroke={CAGED_COLORS[pos.letter]}
                  strokeWidth={2.3}
                  opacity={0.9}
                />
              );
            })}

          {/* Notes on vertical fretboard */}
          {Array.from({ length: 6 }).map((_, sIdx) =>
            Array.from({ length: totalFrets + 1 }).map((__, fret) => {
              const midi = STANDARD_TUNING_MIDI[sIdx] + fret;
              const rel = ((midi - rootSemitone) % 12 + 12) % 12;
              const inScale = scale.intervals.includes(rel);
              const inChord = chordIntervals.map((i) => i % 12).includes(rel);

              const shouldShow =
                mode === 'scale'
                  ? inScale
                  : mode === 'chord'
                  ? inChord
                  : inScale || inChord;

              if (!shouldShow) return null;

              const inSelectedCaged =
                showFullScale ||
                !anyShapeSelected ||
                cagedPositions.some(
                  (p) => activeShapes[p.letter] && fret >= p.minFret && fret <= p.maxFret
                );

              if (!inSelectedCaged) return null;

              const isRoot = rel === 0;
              const cx = stringX(sIdx);
              const cy = fretCenterY(fret);
              const label = labelType === 'notes' ? semitoneToNote(midi) : INTERVAL_LABELS[rel];
              const fill = isRoot
                ? '#EF6A5B'
                : mode === 'overlay' && inChord
                ? '#2CC986'
                : '#EEF3FA';
              const textColor = fill === '#EEF3FA' ? '#0F1522' : '#FFFFFF';

              return (
                <g
                  key={`vn-${sIdx}-${fret}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => audioEngine.playGuitarNote(midi, 'acoustic')}
                >
                  <circle cx={cx} cy={cy} r={11.5} fill={fill} />
                  <text
                    x={cx}
                    y={cy + 4}
                    textAnchor="middle"
                    fontSize={label.length > 1 ? '9.5' : '11'}
                    fontWeight="700"
                    fill={textColor}
                  >
                    {label}
                  </text>
                </g>
              );
            })
          )}
        </svg>
      </div>

      {/* Bottom Control Panel matching 05-指板探索器-1.png */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1, display: 'flex', gap: 6 }}>
          <select
            className="select-box"
            style={{ width: 72 }}
            value={rootSemitone}
            onChange={(e) => setRootSemitone(Number(e.target.value))}
          >
            {DISPLAY_NOTES.map((n, idx) => (
              <option key={n} value={idx}>
                {n}
              </option>
            ))}
          </select>
          {mode === 'chord' ? (
            <select
              className="select-box"
              style={{ flex: 1 }}
              value={chordQuality}
              onChange={(e) => setChordQuality(e.target.value as ChordQuality)}
            >
              <option value="maj">大三和弦</option>
              <option value="min">小三和弦</option>
              <option value="7">屬七和弦</option>
              <option value="maj7">大七和弦</option>
              <option value="min7">小七和弦</option>
              <option value="dim">減三和弦</option>
            </select>
          ) : (
            <select
              className="select-box"
              style={{ flex: 1 }}
              value={scaleId}
              onChange={(e) => setScaleId(e.target.value)}
            >
              {SCALES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shortName}
                </option>
              ))}
            </select>
          )}
        </div>

        <button
          className={`btn btn-sm ${showFullScale ? 'btn-outline-active' : ''}`}
          style={{ height: 36 }}
          onClick={() => setShowFullScale((v) => !v)}
        >
          {showFullScale ? '✓ ' : ''}顯示完整音階
        </button>

        <button
          className="btn btn-icon"
          title="收藏此指板設定"
          onClick={() =>
            onSaveFavorite(
              `指板探索：${semitoneToNote(rootSemitone)} ${scale.shortName}`,
              `模式：${mode === 'scale' ? '音階' : mode === 'chord' ? '和弦' : '疊加'}`
            )
          }
        >
          <Star size={16} />
        </button>
      </div>

      {/* Mode Segmented Bar + Strum / Settings */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div className="segmented" style={{ flex: 1 }}>
          {(
            [
              ['scale', '音階'],
              ['chord', '和弦'],
              ['overlay', '疊加'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              className={`segmented-btn ${mode === k ? 'active' : ''}`}
              onClick={() => setMode(k)}
            >
              {lbl}
            </button>
          ))}
        </div>

        {mode !== 'scale' && (
          <button
            className="btn btn-sm btn-outline-active"
            style={{ height: 36 }}
            onClick={() => {
              const v = getChordVoicings(rootSemitone, chordQuality, 'open-barre')[0];
              if (v) audioEngine.strumChord(voicingToMidiNotes(v), 'acoustic');
            }}
          >
            <Play size={13} fill="currentColor" /> 刷弦
          </button>
        )}

        <button
          className="btn btn-icon"
          title="切換音名/音程或外框顯示"
          onClick={() => {
            if (labelType === 'notes') setLabelType('intervals');
            else {
              setLabelType('notes');
              setShowOutlines((v) => !v);
            }
          }}
        >
          <Settings size={16} />
        </button>
      </div>

      {/* Colored CAGED Shape Buttons */}
      <div className="grid-5">
        {CAGED_ORDER.map((letter) => {
          const isOn = activeShapes[letter];
          const color = CAGED_COLORS[letter];
          return (
            <button
              key={letter}
              onClick={() => toggleShape(letter)}
              style={{
                height: 36,
                borderRadius: 10,
                border: `1.8px solid ${isOn ? color : '#2A354D'}`,
                background: isOn ? `${color}22` : '#171E2C',
                color: isOn ? '#FFFFFF' : '#7A89A6',
                fontWeight: 700,
                fontSize: 13.5,
                cursor: 'pointer',
              }}
            >
              {letter}
            </button>
          );
        })}
      </div>
      <div style={{ textAlign: 'center', fontSize: 11.5, color: 'var(--text-muted)' }}>
        CAGED 指型 · 點按指板任一音符即可試聽
      </div>
    </div>
  );
};
