import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import { UnifiedChord, UnifiedNote, UnifiedScore } from '../score/unifiedScore';
import { getChordVoicings } from '../music/chords';
import { ChordDiagram } from './ChordDiagram';

export type ThreeDGuitarStyle = 'electric-left' | 'acoustic-cutaway';

export interface ThreeDSettings {
  guitarStyle: ThreeDGuitarStyle;
  autoTrack: boolean;
  perspective: number;
  rotateX: number;
  rotateZ: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  showTopTab: boolean;
  showChordCard: boolean;
  showTrail: boolean;
  showWatermark: boolean;
  watermarkText: string;
}

export const PRESET_3D_ELECTRIC: Partial<ThreeDSettings> = {
  guitarStyle: 'electric-left',
  perspective: 880,
  rotateX: 28,
  rotateZ: 44,
  scale: 1.18,
  offsetX: -12,
  offsetY: 64,
};

export const PRESET_3D_ACOUSTIC: Partial<ThreeDSettings> = {
  guitarStyle: 'acoustic-cutaway',
  perspective: 760,
  rotateX: 34,
  rotateZ: -64,
  scale: 1.12,
  offsetX: 36,
  offsetY: 118,
};

export const DEFAULT_3D_SETTINGS: ThreeDSettings = {
  guitarStyle: 'acoustic-cutaway',
  autoTrack: true,
  perspective: 760,
  rotateX: 34,
  rotateZ: -64,
  scale: 1.12,
  offsetX: 36,
  offsetY: 118,
  showTopTab: true,
  showChordCard: true,
  showTrail: true,
  showWatermark: true,
  watermarkText: 'GuitarMaster · 3D',
};

const FB_X0 = 40;
const FB_WIDTH = 1200;
const FB_TOP = 38;
const FB_HEIGHT = 186;
const NUM_FRETS = 19;
const SCALE_FACTOR = 1.032;
const TRAIL_WINDOW = 1.45;
const INLAY_FRETS = [3, 5, 7, 9, 12, 15, 17, 19];

const STRING_STYLES: Record<number, { width: number; color: string }> = {
  1: { width: 1.5, color: '#f3f4f6' },
  2: { width: 2.0, color: '#e5e7eb' },
  3: { width: 2.5, color: '#dcd7cf' },
  4: { width: 3.1, color: '#d7a974' },
  5: { width: 3.7, color: '#c89158' },
  6: { width: 4.4, color: '#b77d46' },
};

const FRET_X: number[] = (() => {
  const arr = [FB_X0];
  let rawSum = 0;
  const rawWidths: number[] = [];
  for (let f = 1; f <= NUM_FRETS; f++) {
    const w = Math.pow(SCALE_FACTOR, NUM_FRETS - f);
    rawWidths.push(w);
    rawSum += w;
  }
  let acc = FB_X0;
  for (let f = 1; f <= NUM_FRETS; f++) {
    acc += (rawWidths[f - 1] / rawSum) * FB_WIDTH;
    arr.push(acc);
  }
  return arr;
})();

function getFretCenterX(fret: number): number {
  if (fret <= 0) return FB_X0 - 12;
  const clamped = Math.min(fret, NUM_FRETS);
  return (FRET_X[clamped - 1] + FRET_X[clamped]) / 2;
}

function getStringY(stringNum: number): number {
  const pad = 16;
  const usable = FB_HEIGHT - pad * 2;
  return FB_TOP + pad + ((stringNum - 1) / 5) * usable;
}

interface ThreeDFretboardViewProps {
  score: UnifiedScore;
  currentTime: number;
  activeChord: UnifiedChord | null;
  settings: ThreeDSettings;
  recordingMode: boolean;
  onExitRecordingMode: () => void;
  onNoteClick?: (note: UnifiedNote) => void;
}

export const ThreeDFretboardView: React.FC<ThreeDFretboardViewProps> = ({
  score,
  currentTime,
  activeChord,
  settings,
  recordingMode,
  onExitRecordingMode,
  onNoteClick,
}) => {
  // Active & trail notes within window
  const { activeNotes, trailNotes, autoOffsetX } = useMemo(() => {
    const active: UnifiedNote[] = [];
    const trail: UnifiedNote[] = [];
    for (const n of score.notes) {
      if (n.time > currentTime + 0.04) break;
      const elapsed = currentTime - n.time;
      if (elapsed >= 0 && elapsed <= Math.max(0.28, n.duration)) {
        active.push(n);
      }
      if (elapsed >= 0 && elapsed <= TRAIL_WINDOW) {
        trail.push(n);
      }
    }

    let trackX = 0;
    if (settings.autoTrack && trail.length > 0) {
      const latest = trail[trail.length - 1];
      const fx = getFretCenterX(latest.fret);
      const center = FB_X0 + FB_WIDTH * 0.45;
      trackX = Math.max(-240, Math.min(200, (center - fx) * 0.36));
    }
    return { activeNotes: active, trailNotes: trail, autoOffsetX: trackX };
  }, [score.notes, currentTime, settings.autoTrack]);

  // Visible scrolling TAB notes in 3D top strip (-1.2s .. +3.6s)
  const visibleStripNotes = useMemo(() => {
    return score.notes.filter((n) => n.time >= currentTime - 1.2 && n.time <= currentTime + 3.6);
  }, [score.notes, currentTime]);

  const activeVoicing = useMemo(() => {
    if (!activeChord) return null;
    const list = getChordVoicings(activeChord.rootSemitone, activeChord.quality, ['barre', 'open']);
    if (activeChord.frets && activeChord.frets.length === 6) {
      const exact = list.find((v) => v.frets.every((f, i) => f === activeChord.frets![i]));
      if (exact) return exact;
    }
    return list[0] || null;
  }, [activeChord]);

  const activeStringSet = useMemo(() => {
    const set = new Set<number>();
    activeNotes.forEach((n) => set.add(n.stringNum));
    return set;
  }, [activeNotes]);

  const isAcoustic = settings.guitarStyle === 'acoustic-cutaway';

  const stageContent = (
    <div
      style={{
        position: 'relative',
        width: '100%',
        maxWidth: recordingMode ? 480 : 540,
        aspectRatio: '9 / 15',
        margin: '0 auto',
        borderRadius: recordingMode ? 0 : 20,
        overflow: 'hidden',
        background: isAcoustic
          ? 'radial-gradient(circle at 75% 22%, #59554E 0%, #2E2B27 42%, #171513 78%, #0C0B0A 100%)'
          : 'radial-gradient(circle at 50% 24%, #1C2538 0%, #0C111C 68%, #070A12 100%)',
        border: recordingMode ? 'none' : '1px solid #2A3854',
        boxShadow: '0 22px 60px rgba(0,0,0,0.55)',
        userSelect: 'none',
      }}
    >
      {/* Top Watermark */}
      {settings.showWatermark && (
        <div
          style={{
            position: 'absolute',
            top: 10,
            left: 14,
            right: 14,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            zIndex: 10,
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: 0.8,
            color: 'rgba(232, 238, 248, 0.72)',
          }}
        >
          <span>{settings.watermarkText || score.title}</span>
          <span style={{ color: '#F5C953' }}>{score.bpm} BPM</span>
        </div>
      )}

      {/* Top Scrolling 6-String TAB Strip */}
      {settings.showTopTab && (
        <div
          style={{
            position: 'absolute',
            top: 32,
            left: 10,
            right: 10,
            height: 112,
            borderRadius: 12,
            background: 'rgba(12, 18, 30, 0.86)',
            border: '1px solid rgba(74, 144, 255, 0.28)',
            zIndex: 10,
            overflow: 'hidden',
          }}
        >
          <svg width="100%" height="100%" viewBox="0 0 360 112" preserveAspectRatio="none">
            {/* 6 TAB lines */}
            {[0, 1, 2, 3, 4, 5].map((i) => {
              const y = 16 + i * 16;
              return (
                <g key={i}>
                  <text x={10} y={y + 3.5} fontSize="9.5" fontWeight="700" fill="#7D8DA9">
                    {['e', 'B', 'G', 'D', 'A', 'E'][i]}
                  </text>
                  <line x1={24} y1={y} x2={352} y2={y} stroke="#28354D" strokeWidth={1} />
                </g>
              );
            })}
            {/* Playhead */}
            <line x1={96} y1={8} x2={96} y2={104} stroke="#FF8A2B" strokeWidth={2.2} opacity={0.9} />
            {/* Scrolling notes */}
            {visibleStripNotes.map((n) => {
              const x = 96 + (n.time - currentTime) * 76;
              const y = 16 + (n.stringNum - 1) * 16;
              const isHit = Math.abs(n.time - currentTime) < 0.14;
              return (
                <g
                  key={n.id}
                  style={{ cursor: onNoteClick ? 'pointer' : 'default' }}
                  onClick={() => onNoteClick && onNoteClick(n)}
                >
                  <rect
                    x={x - 9}
                    y={y - 7}
                    width={18}
                    height={14}
                    rx={4}
                    fill={isHit ? '#FF7A18' : '#19243A'}
                    stroke={isHit ? '#FFD08A' : '#3C4F73'}
                    strokeWidth={1}
                  />
                  <text
                    x={x}
                    y={y + 3.5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="800"
                    fill="#FFFFFF"
                  >
                    {n.fret}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {/* Floating 2D Chord Card (upper right below TAB) */}
      {settings.showChordCard && activeChord && activeVoicing && (
        <div
          style={{
            position: 'absolute',
            top: settings.showTopTab ? 154 : 38,
            right: 12,
            zIndex: 12,
            background: 'rgba(16, 23, 38, 0.9)',
            border: '1px solid rgba(94, 166, 255, 0.35)',
            borderRadius: 14,
            padding: '6px 8px 4px',
            textAlign: 'center',
            backdropFilter: 'blur(6px)',
          }}
        >
          <div style={{ fontSize: 13.5, fontWeight: 800, color: '#F5C953', marginBottom: 2 }}>
            {activeChord.symbol}
          </div>
          <div style={{ transform: 'scale(0.76)', transformOrigin: 'top center', height: 96, marginBottom: -4 }}>
            <ChordDiagram
              voicing={activeVoicing}
              rootSemitone={activeChord.rootSemitone}
              labelMode="fingers"
              compact
            />
          </div>
        </div>
      )}

      {/* 3D Perspective Rosewood Fretboard */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          perspective: `${settings.perspective}px`,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            width: 1280,
            height: 290,
            transform: `translate(${settings.offsetX + autoOffsetX}px, ${settings.offsetY}px) scale(${settings.scale}) rotateX(${settings.rotateX}deg) rotateZ(${settings.rotateZ}deg)`,
            transformStyle: 'preserve-3d',
            transition: 'transform 180ms ease-out',
          }}
        >
          <svg width="1280" height="290" viewBox="0 0 1280 290" style={{ overflow: 'visible' }}>
            <defs>
              <linearGradient id="rosewoodGrad3d" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={isAcoustic ? '#4A2B18' : '#3B2316'} />
                <stop offset="50%" stopColor={isAcoustic ? '#2F190D' : '#26150D'} />
                <stop offset="100%" stopColor="#1A0E08" />
              </linearGradient>
              <linearGradient id="bodyWoodGrad3d" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#8C562B" />
                <stop offset="60%" stopColor="#5A3316" />
                <stop offset="100%" stopColor="#2E190B" />
              </linearGradient>
              <linearGradient id="spruceTopGrad3d" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#F2CE8A" />
                <stop offset="45%" stopColor="#DFB164" />
                <stop offset="100%" stopColor="#B8833A" />
              </linearGradient>
              <linearGradient id="tortoiseGrad3d" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#6B1D12" />
                <stop offset="50%" stopColor="#3E0F09" />
                <stop offset="100%" stopColor="#1E0704" />
              </linearGradient>
              <filter id="orangeGlow3d" x="-60%" y="-60%" width="220%" height="220%">
                <feGaussianBlur stdDeviation="5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Acoustic Cutaway Body (Image 2 style: spruce top, soundhole rosette, tortoiseshell pickguard) */}
            {isAcoustic ? (
              <g transform={`translate(${FB_X0 * 2 + FB_WIDTH}, 0) scale(-1, 1)`}>
                {/* Spruce cutaway acoustic body extending at high-fret end (which flips to lower-left) */}
                <path
                  d={`M ${FRET_X[14]} ${FB_TOP - 22}
                      C ${FRET_X[15] + 20} ${FB_TOP - 150}, ${FRET_X[17] + 60} ${FB_TOP - 240}, ${FRET_X[19] + 190} ${FB_TOP - 230}
                      L ${FRET_X[19] + 460} ${FB_TOP - 210}
                      L ${FRET_X[19] + 460} ${FB_TOP + FB_HEIGHT + 300}
                      L ${FRET_X[19] + 180} ${FB_TOP + FB_HEIGHT + 280}
                      C ${FRET_X[16] + 40} ${FB_TOP + FB_HEIGHT + 250}, ${FRET_X[15] - 10} ${FB_TOP + FB_HEIGHT + 120}, ${FRET_X[14] + 20} ${FB_TOP + FB_HEIGHT + 40}
                      Q ${FRET_X[14] + 60} ${FB_TOP + FB_HEIGHT + 10} ${FRET_X[14]} ${FB_TOP + FB_HEIGHT + 4} Z`}
                  fill="url(#spruceTopGrad3d)"
                  stroke="#E8CFA0"
                  strokeWidth="5"
                />
                {/* Tortoiseshell Pickguard on lower bout */}
                <path
                  d={`M ${FRET_X[19] + 40} ${FB_TOP + FB_HEIGHT - 10}
                      Q ${FRET_X[19] + 150} ${FB_TOP + FB_HEIGHT + 15} ${FRET_X[19] + 230} ${FB_TOP + FB_HEIGHT + 145}
                      Q ${FRET_X[19] + 130} ${FB_TOP + FB_HEIGHT + 195} ${FRET_X[19] + 35} ${FB_TOP + FB_HEIGHT + 120} Z`}
                  fill="url(#tortoiseGrad3d)"
                  stroke="#7D291C"
                  strokeWidth="2"
                  opacity="0.92"
                />
                {/* Soundhole & Concentric Rosette */}
                <circle
                  cx={FRET_X[19] + 135}
                  cy={FB_TOP + FB_HEIGHT / 2}
                  r={126}
                  fill="#120B07"
                  stroke="#3D2616"
                  strokeWidth="12"
                />
                <circle
                  cx={FRET_X[19] + 135}
                  cy={FB_TOP + FB_HEIGHT / 2}
                  r={142}
                  fill="none"
                  stroke="#EED9AF"
                  strokeWidth="3"
                />
                <circle
                  cx={FRET_X[19] + 135}
                  cy={FB_TOP + FB_HEIGHT / 2}
                  r={150}
                  fill="none"
                  stroke="#3D2616"
                  strokeWidth="4"
                />
                {/* Headstock silhouette at nut end */}
                <path
                  d={`M ${FB_X0 - 6} ${FB_TOP - 4} L ${FB_X0 - 150} ${FB_TOP - 22} L ${FB_X0 - 150} ${FB_TOP + FB_HEIGHT + 22} L ${FB_X0 - 6} ${FB_TOP + FB_HEIGHT + 4} Z`}
                  fill="#1D120C"
                  stroke="#4A3222"
                  strokeWidth="2"
                />
              </g>
            ) : (
              /* Electric guitar cutaway silhouette */
              <path
                d={`M ${FRET_X[13] - 12} ${FB_TOP - 28}
                    Q ${FRET_X[15] + 40} ${FB_TOP - 150} ${FRET_X[19] + 220} ${FB_TOP - 110}
                    L ${FRET_X[19] + 260} ${FB_TOP + FB_HEIGHT + 210}
                    Q ${FRET_X[15] + 40} ${FB_TOP + FB_HEIGHT + 165} ${FRET_X[13] - 12} ${FB_TOP + FB_HEIGHT + 28} Z`}
                fill="url(#bodyWoodGrad3d)"
                stroke="#E9C897"
                strokeWidth="3"
                opacity="0.92"
              />
            )}

            {/* Neck, frets, inlays, strings, trails, and notes (mirrored horizontally for Acoustic Cutaway so nut is top-right & body is lower-left!) */}
            <g transform={isAcoustic ? `translate(${FB_X0 * 2 + FB_WIDTH}, 0) scale(-1, 1)` : undefined}>

            {/* Rosewood neck with ivory binding */}
            <rect
              x={FB_X0 - 6}
              y={FB_TOP}
              width={FB_WIDTH + 10}
              height={FB_HEIGHT}
              rx={5}
              fill="url(#rosewoodGrad3d)"
              stroke="#EDE0C8"
              strokeWidth="3.5"
            />

            {/* Nut */}
            <rect x={FB_X0 - 6} y={FB_TOP} width={9} height={FB_HEIGHT} fill="#F4EFE6" rx={2} />

            {/* Frets & fret numbers */}
            {FRET_X.slice(1).map((x, idx) => {
              const fretNum = idx + 1;
              return (
                <g key={fretNum}>
                  <line
                    x1={x}
                    y1={FB_TOP + 2}
                    x2={x}
                    y2={FB_TOP + FB_HEIGHT - 2}
                    stroke="#D4D8DF"
                    strokeWidth={2.5}
                    opacity={0.85}
                  />
                  {(isAcoustic || INLAY_FRETS.includes(fretNum)) && (
                    <g transform={isAcoustic ? `translate(${getFretCenterX(fretNum)}, ${FB_TOP - 14}) scale(-1, 1)` : undefined}>
                      <text
                        x={isAcoustic ? 0 : getFretCenterX(fretNum)}
                        y={isAcoustic ? 0 : FB_TOP - 12}
                        textAnchor="middle"
                        fontSize={isAcoustic ? '18' : '16'}
                        fontWeight="800"
                        fill={isAcoustic ? '#F8FAFC' : '#9CC1FF'}
                        opacity={isAcoustic ? 0.92 : 0.8}
                      >
                        {fretNum}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Pearl fret inlays */}
            {INLAY_FRETS.map((f) => {
              const cx = getFretCenterX(f);
              const cy = FB_TOP + FB_HEIGHT / 2;
              if (f === 12) {
                return (
                  <g key={`in-${f}`} opacity={0.78}>
                    <circle cx={cx} cy={cy - 36} r={7} fill="#EAE6DC" />
                    <circle cx={cx} cy={cy + 36} r={7} fill="#EAE6DC" />
                  </g>
                );
              }
              return <circle key={`in-${f}`} cx={cx} cy={cy} r={7.5} fill="#EAE6DC" opacity={0.72} />;
            })}

            {/* 6 Metallic/Copper strings */}
            {[1, 2, 3, 4, 5, 6].map((sNum) => {
              const y = getStringY(sNum);
              const st = STRING_STYLES[sNum];
              const isHit = activeStringSet.has(sNum);
              return (
                <line
                  key={`st-${sNum}`}
                  x1={FB_X0 - 12}
                  y1={y}
                  x2={FB_X0 + FB_WIDTH + 40}
                  y2={y}
                  stroke={isHit ? '#FFB257' : st.color}
                  strokeWidth={isHit ? st.width + 1.6 : st.width}
                  filter={isHit ? 'url(#orangeGlow3d)' : undefined}
                />
              );
            })}

            {/* Luminous White Bezier Trail connecting recently played notes */}
            {settings.showTrail && trailNotes.length >= 2 && (
              <g>
                {trailNotes.slice(1).map((curr, idx) => {
                  const prev = trailNotes[idx];
                  const x1 = getFretCenterX(prev.fret);
                  const y1 = getStringY(prev.stringNum);
                  const x2 = getFretCenterX(curr.fret);
                  const y2 = getStringY(curr.stringNum);
                  const age = (currentTime - curr.time) / TRAIL_WINDOW;
                  const opacity = Math.max(0.08, 0.92 * (1 - age));
                  const cx = (x1 + x2) / 2;
                  const cy = (y1 + y2) / 2 - 22;
                  return (
                    <path
                      key={`tr-${prev.id}-${curr.id}`}
                      d={`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`}
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth={3.5 * (1 - age * 0.5)}
                      strokeLinecap="round"
                      opacity={opacity}
                      filter="url(#orangeGlow3d)"
                    />
                  );
                })}
              </g>
            )}

            {/* Active glowing orange hit circles + ripple rings */}
            {trailNotes.map((n) => {
              const cx = getFretCenterX(n.fret);
              const cy = getStringY(n.stringNum);
              const elapsed = currentTime - n.time;
              const isNow = elapsed >= 0 && elapsed <= Math.max(0.28, n.duration);
              const fade = Math.max(0, 1 - elapsed / TRAIL_WINDOW);
              return (
                <g key={`hit-${n.id}`} opacity={isNow ? 1 : fade * 0.55}>
                  {isNow && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={18 + Math.min(24, elapsed * 50)}
                      fill="none"
                      stroke="#FFB04D"
                      strokeWidth={2.5}
                      opacity={Math.max(0, 0.85 - elapsed * 1.4)}
                    />
                  )}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isNow ? 15 : 10}
                    fill={isNow ? '#FF7A18' : '#E28A38'}
                    stroke="#FFF4E0"
                    strokeWidth={isNow ? 2.8 : 1.4}
                    filter="url(#orangeGlow3d)"
                  />
                  <g transform={isAcoustic ? `translate(${cx}, ${cy}) scale(-1, 1)` : undefined}>
                    <text
                      x={isAcoustic ? 0 : cx}
                      y={isAcoustic ? 5 : cy + 5}
                      textAnchor="middle"
                      fontSize={isNow ? '14' : '11'}
                      fontWeight="800"
                      fill="#FFFFFF"
                    >
                      {n.fret}
                    </text>
                  </g>
                </g>
              );
            })}
            </g>
          </svg>
        </div>
      </div>

      {/* Exit Recording Mode floating button */}
      {recordingMode && (
        <button
          className="btn btn-sm"
          onClick={onExitRecordingMode}
          style={{
            position: 'absolute',
            bottom: 16,
            right: 16,
            zIndex: 30,
            background: 'rgba(15, 21, 34, 0.72)',
            borderColor: 'rgba(255,255,255,0.2)',
          }}
        >
          <X size={14} /> 退出錄影 (Esc)
        </button>
      )}
    </div>
  );

  if (recordingMode) {
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 200,
          background: '#05080F',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {stageContent}
      </div>
    );
  }

  return stageContent;
};
