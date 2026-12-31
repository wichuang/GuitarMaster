import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import { UnifiedChord, UnifiedNote, UnifiedScore } from '../score/unifiedScore';
import { getChordVoicings } from '../music/chords';
import { ChordDiagram } from './ChordDiagram';

export type ThreeDGuitarStyle = 'electric-left' | 'acoustic-cutaway';
export type ThreeDOrientation = 'left' | 'right' | 'vertical';

export interface ThreeDSettings {
  guitarStyle: ThreeDGuitarStyle;
  orientation: ThreeDOrientation;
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

export const PRESET_3D_ORIENTATION: Record<ThreeDOrientation, Partial<ThreeDSettings>> = {
  left: {
    orientation: 'left',
    perspective: 860,
    rotateX: 24,
    rotateZ: 54,
    scale: 0.66,
    offsetX: 38,
    offsetY: 82,
  },
  right: {
    orientation: 'right',
    perspective: 860,
    rotateX: 24,
    rotateZ: -54,
    scale: 0.66,
    offsetX: -38,
    offsetY: 82,
  },
  vertical: {
    orientation: 'vertical',
    perspective: 920,
    rotateX: 18,
    rotateZ: 90,
    scale: 0.56,
    offsetX: 0,
    offsetY: 96,
  },
};

export const DEFAULT_3D_SETTINGS: ThreeDSettings = {
  guitarStyle: 'acoustic-cutaway',
  orientation: 'right',
  autoTrack: true,
  perspective: 860,
  rotateX: 24,
  rotateZ: -54,
  scale: 0.66,
  offsetX: -38,
  offsetY: 82,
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
  const isAcoustic = settings.guitarStyle === 'acoustic-cutaway';
  const orientation: ThreeDOrientation = settings.orientation || (isAcoustic ? 'right' : 'left');
  const isFlipped = orientation === 'right';
  const isVertical = orientation === 'vertical';

  // Active & trail notes within window
  const { activeNotes, trailNotes, autoOffsetX, autoOffsetY } = useMemo(() => {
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
    let trackY = 0;
    if (settings.autoTrack && trail.length > 0) {
      const latest = trail[trail.length - 1];
      const fx = getFretCenterX(latest.fret);
      const center = FB_X0 + FB_WIDTH * 0.42;
      const delta = (center - fx) * 0.16;
      if (isVertical) {
        trackY = Math.max(-90, Math.min(90, delta));
      } else {
        trackX = Math.max(-110, Math.min(110, isFlipped ? -delta : delta));
      }
    }
    return { activeNotes: active, trailNotes: trail, autoOffsetX: trackX, autoOffsetY: trackY };
  }, [score.notes, currentTime, settings.autoTrack, isVertical, isFlipped]);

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

      {/* Floating 2D Chord Card (auto-side: right for Left-slanted, left for Right-slanted & Vertical) */}
      {settings.showChordCard && activeChord && activeVoicing && (
        <div
          style={{
            position: 'absolute',
            top: settings.showTopTab ? 154 : 38,
            ...(orientation === 'left' ? { right: 12 } : { left: 12 }),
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
            transform: `translate(${settings.offsetX + autoOffsetX}px, ${settings.offsetY + autoOffsetY}px) scale(${settings.scale}) rotateX(${settings.rotateX}deg) rotateZ(${settings.rotateZ}deg)`,
            transformStyle: 'preserve-3d',
            transition: 'transform 180ms ease-out',
          }}
        >
          <svg width="1280" height="290" viewBox="0 0 1280 290" style={{ overflow: 'visible' }}>
            <defs>
              <linearGradient id="rosewoodGrad3d" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={isAcoustic ? '#4A2B18' : '#262024'} />
                <stop offset="50%" stopColor={isAcoustic ? '#2F190D' : '#181418'} />
                <stop offset="100%" stopColor={isAcoustic ? '#1A0E08' : '#0E0C10'} />
              </linearGradient>
              <linearGradient id="electricBodyGrad3d" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#2563EB" />
                <stop offset="45%" stopColor="#1D4ED8" />
                <stop offset="82%" stopColor="#1E3A8A" />
                <stop offset="100%" stopColor="#0F172A" />
              </linearGradient>
              <linearGradient id="electricHeadGrad3d" x1="0" y1="0" x2="1" y2="0.4">
                <stop offset="0%" stopColor="#E5C088" />
                <stop offset="60%" stopColor="#CFA162" />
                <stop offset="100%" stopColor="#A97B40" />
              </linearGradient>
              <linearGradient id="pickguardGrad3d" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#F8FAFC" />
                <stop offset="55%" stopColor="#E2E8F0" />
                <stop offset="100%" stopColor="#CBD5E1" />
              </linearGradient>
              <linearGradient id="chromeGrad3d" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#F1F5F9" />
                <stop offset="50%" stopColor="#94A3B8" />
                <stop offset="100%" stopColor="#475569" />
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

            {/* Unified Guitar Group (Body + Neck + Frets + Strings + Trails + Notes; flipped horizontally only for 'right' orientation) */}
            <g transform={isFlipped ? `translate(${FB_X0 * 2 + FB_WIDTH}, 0) scale(-1, 1)` : undefined}>

            {/* Acoustic Cutaway Body vs Electric Double-Cutaway Body */}
            {isAcoustic ? (
              <g>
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
              /* Stratocaster / Modern Double-Cutaway Electric Guitar Body + Headstock + Pickups + Bridge */
              <g>
                {/* Strat-style Maple Headstock at nut end (left) */}
                <path
                  d={`M ${FB_X0 - 4} ${FB_TOP + 6}
                      C ${FB_X0 - 38} ${FB_TOP - 8}, ${FB_X0 - 80} ${FB_TOP - 32}, ${FB_X0 - 150} ${FB_TOP - 28}
                      C ${FB_X0 - 196} ${FB_TOP - 24}, ${FB_X0 - 216} ${FB_TOP + 12}, ${FB_X0 - 208} ${FB_TOP + 54}
                      C ${FB_X0 - 202} ${FB_TOP + 92}, ${FB_X0 - 155} ${FB_TOP + 122}, ${FB_X0 - 108} ${FB_TOP + 138}
                      C ${FB_X0 - 65} ${FB_TOP + 152}, ${FB_X0 - 34} ${FB_TOP + FB_HEIGHT - 4}, ${FB_X0 - 4} ${FB_TOP + FB_HEIGHT - 4} Z`}
                  fill="url(#electricHeadGrad3d)"
                  stroke="#F5DEB3"
                  strokeWidth="2.5"
                />
                {/* 6 Inline Chrome Tuning Pegs along top edge of headstock */}
                {[0, 1, 2, 3, 4, 5].map((tIdx) => {
                  const tx = FB_X0 - 34 - tIdx * 26;
                  const ty = FB_TOP - 16 - Math.min(12, tIdx * 2.2);
                  return (
                    <g key={`tuner-${tIdx}`}>
                      <rect x={tx - 5} y={ty - 14} width={10} height={15} rx={3} fill="url(#chromeGrad3d)" stroke="#334155" strokeWidth="1" />
                      <circle cx={tx} cy={ty + 18} r={5.5} fill="#CBD5E1" stroke="#475569" strokeWidth="1.5" />
                    </g>
                  );
                })}

                {/* Double-Cutaway Metallic Sapphire Electric Guitar Body */}
                <path
                  d={`M ${FRET_X[15] + 10} ${FB_TOP - 4}
                      C ${FRET_X[15] - 18} ${FB_TOP - 70}, ${FRET_X[13] + 25} ${FB_TOP - 120}, ${FRET_X[14] + 20} ${FB_TOP - 148}
                      C ${FRET_X[15] + 35} ${FB_TOP - 178}, ${FRET_X[17] + 60} ${FB_TOP - 160}, ${FRET_X[19] + 70} ${FB_TOP - 125}
                      C ${FRET_X[19] + 165} ${FB_TOP - 175}, ${FRET_X[19] + 345} ${FB_TOP - 185}, ${FRET_X[19] + 440} ${FB_TOP - 95}
                      C ${FRET_X[19] + 495} ${FB_TOP - 35}, ${FRET_X[19] + 495} ${FB_TOP + FB_HEIGHT + 55}, ${FRET_X[19] + 435} ${FB_TOP + FB_HEIGHT + 120}
                      C ${FRET_X[19] + 340} ${FB_TOP + FB_HEIGHT + 210}, ${FRET_X[19] + 150} ${FB_TOP + FB_HEIGHT + 200}, ${FRET_X[19] + 55} ${FB_TOP + FB_HEIGHT + 145}
                      C ${FRET_X[17] + 10} ${FB_TOP + FB_HEIGHT + 175}, ${FRET_X[15] + 10} ${FB_TOP + FB_HEIGHT + 155}, ${FRET_X[15] + 16} ${FB_TOP + FB_HEIGHT + 115}
                      C ${FRET_X[15] + 22} ${FB_TOP + FB_HEIGHT + 72}, ${FRET_X[16] + 18} ${FB_TOP + FB_HEIGHT + 24}, ${FRET_X[15] + 22} ${FB_TOP + FB_HEIGHT + 4} Z`}
                  fill="url(#electricBodyGrad3d)"
                  stroke="#93C5FD"
                  strokeWidth="4"
                />

                {/* Pearloid White Pickguard */}
                <path
                  d={`M ${FRET_X[17] + 8} ${FB_TOP - 16}
                      C ${FRET_X[18] + 15} ${FB_TOP - 95}, ${FRET_X[19] + 110} ${FB_TOP - 88}, ${FRET_X[19] + 215} ${FB_TOP - 38}
                      L ${FRET_X[19] + 245} ${FB_TOP + FB_HEIGHT + 30}
                      C ${FRET_X[19] + 260} ${FB_TOP + FB_HEIGHT + 118}, ${FRET_X[19] + 165} ${FB_TOP + FB_HEIGHT + 148}, ${FRET_X[19] + 68} ${FB_TOP + FB_HEIGHT + 102}
                      C ${FRET_X[18] + 10} ${FB_TOP + FB_HEIGHT + 70}, ${FRET_X[17] + 14} ${FB_TOP + FB_HEIGHT + 18}, ${FRET_X[17] + 8} ${FB_TOP + FB_HEIGHT + 4} Z`}
                  fill="url(#pickguardGrad3d)"
                  stroke="#94A3B8"
                  strokeWidth="2"
                  opacity="0.96"
                />

                {/* Neck Single-Coil Pickup */}
                <g transform={`translate(${FRET_X[19] + 34}, ${FB_TOP + 12})`}>
                  <rect x={0} y={0} width={28} height={FB_HEIGHT - 24} rx={12} fill="#1E293B" stroke="#CBD5E1" strokeWidth="2" />
                  {[0, 1, 2, 3, 4, 5].map((p) => (
                    <circle key={`np-${p}`} cx={14} cy={14 + p * 26.5} r={4.2} fill="#E2E8F0" />
                  ))}
                </g>

                {/* Middle Single-Coil Pickup */}
                <g transform={`translate(${FRET_X[19] + 108}, ${FB_TOP + 12})`}>
                  <rect x={0} y={0} width={28} height={FB_HEIGHT - 24} rx={12} fill="#1E293B" stroke="#CBD5E1" strokeWidth="2" />
                  {[0, 1, 2, 3, 4, 5].map((p) => (
                    <circle key={`mp-${p}`} cx={14} cy={14 + p * 26.5} r={4.2} fill="#E2E8F0" />
                  ))}
                </g>

                {/* Bridge Humbucker Pickup (Dual Coil) */}
                <g transform={`translate(${FRET_X[19] + 182}, ${FB_TOP + 8})`}>
                  <rect x={-4} y={-4} width={58} height={FB_HEIGHT - 8} rx={7} fill="#0F172A" stroke="#94A3B8" strokeWidth="2" />
                  <rect x={2} y={4} width={21} height={FB_HEIGHT - 24} rx={8} fill="#1E293B" stroke="#64748B" strokeWidth="1" />
                  <rect x={27} y={4} width={21} height={FB_HEIGHT - 24} rx={8} fill="#1E293B" stroke="#64748B" strokeWidth="1" />
                  {[0, 1, 2, 3, 4, 5].map((p) => (
                    <g key={`bp-${p}`}>
                      <circle cx={12.5} cy={16 + p * 26} r={3.6} fill="#E2E8F0" />
                      <circle cx={37.5} cy={16 + p * 26} r={3.6} fill="#E2E8F0" />
                    </g>
                  ))}
                </g>

                {/* Chrome Tremolo Bridge + 6 Saddles */}
                <g transform={`translate(${FRET_X[19] + 274}, ${FB_TOP + 4})`}>
                  <rect x={0} y={0} width={56} height={FB_HEIGHT - 8} rx={5} fill="url(#chromeGrad3d)" stroke="#334155" strokeWidth="2" />
                  {[0, 1, 2, 3, 4, 5].map((s) => (
                    <rect key={`sad-${s}`} x={10} y={10 + s * 27.5} width={22} height={18} rx={2} fill="#E2E8F0" stroke="#475569" strokeWidth="1" />
                  ))}
                  {/* Tremolo arm socket */}
                  <circle cx={42} cy={FB_HEIGHT - 24} r={6} fill="#1E293B" stroke="#E2E8F0" strokeWidth="1.5" />
                </g>

                {/* 5-Way Pickup Selector Switch + 3 Knobs (Volume / Tone / Tone) */}
                <rect
                  x={FRET_X[19] + 102}
                  y={FB_TOP + FB_HEIGHT + 52}
                  width={36}
                  height={8}
                  rx={4}
                  fill="#0F172A"
                />
                <rect
                  x={FRET_X[19] + 112}
                  y={FB_TOP + FB_HEIGHT + 46}
                  width={12}
                  height={20}
                  rx={4}
                  fill="#F8FAFC"
                  stroke="#475569"
                  strokeWidth="1.5"
                />
                {[0, 1, 2].map((kIdx) => (
                  <g key={`knob-${kIdx}`} transform={`translate(${FRET_X[19] + 168 + kIdx * 42}, ${FB_TOP + FB_HEIGHT + 74 + kIdx * 10})`}>
                    <circle cx={0} cy={0} r={15} fill="url(#chromeGrad3d)" stroke="#1E293B" strokeWidth="2" />
                    <circle cx={0} cy={0} r={9} fill="#F8FAFC" stroke="#94A3B8" strokeWidth="1" />
                  </g>
                ))}
              </g>
            )}

            {/* Rosewood/Ebony neck with ivory binding */}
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
                  {(fretNum <= 15 || INLAY_FRETS.includes(fretNum)) && (
                    <g
                      transform={
                        isFlipped
                          ? `translate(${getFretCenterX(fretNum)}, ${FB_TOP - 14}) scale(-1, 1)`
                          : isVertical
                          ? `translate(${getFretCenterX(fretNum)}, ${FB_TOP - 16}) rotate(-90)`
                          : undefined
                      }
                    >
                      <text
                        x={isFlipped || isVertical ? 0 : getFretCenterX(fretNum)}
                        y={isFlipped || isVertical ? 5 : FB_TOP - 12}
                        textAnchor="middle"
                        fontSize="18"
                        fontWeight="800"
                        fill={isAcoustic ? '#F8FAFC' : '#9CC1FF'}
                        opacity={0.92}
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
              const elecColor = sNum <= 3 ? '#F1F5F9' : '#CBD5E1';
              return (
                <line
                  key={`st-${sNum}`}
                  x1={FB_X0 - 12}
                  y1={y}
                  x2={isAcoustic ? FB_X0 + FB_WIDTH + 40 : FRET_X[19] + 296}
                  y2={y}
                  stroke={isHit ? '#FFB257' : isAcoustic ? st.color : elecColor}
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
                  <g
                    transform={
                      isFlipped
                        ? `translate(${cx}, ${cy}) scale(-1, 1)`
                        : isVertical
                        ? `translate(${cx}, ${cy}) rotate(-90)`
                        : undefined
                    }
                  >
                    <text
                      x={isFlipped || isVertical ? 0 : cx}
                      y={isFlipped || isVertical ? 5 : cy + 5}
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
