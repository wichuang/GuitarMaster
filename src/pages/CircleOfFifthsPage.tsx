import React, { useState, useMemo } from 'react';
import { Volume2, ChevronLeft, ChevronRight, Play, Settings, Drum, ArrowUpRight } from 'lucide-react';
import {
  CIRCLE_OF_FIFTHS,
  CagedLetter,
  STANDARD_TUNING_MIDI,
  STANDARD_STRING_NAMES,
  getDiatonicChords,
  getScaleNotes,
  semitoneToNote,
} from '../music/theory';
import { getChordVoicings, getChordToneNames, voicingToMidiNotes } from '../music/chords';
import { getCagedPositions, CAGED_ORDER } from '../music/caged';
import { ChordDiagram } from '../components/ChordDiagram';
import { audioEngine, GuitarTone } from '../audio/audioEngine';

interface CircleOfFifthsPageProps {
  onOpenFretboard: (rootSemitone: number, scaleId: string) => void;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArcWedge(cx: number, cy: number, rInner: number, rOuter: number, startAngle: number, endAngle: number) {
  const p1 = polarToCartesian(cx, cy, rOuter, startAngle);
  const p2 = polarToCartesian(cx, cy, rOuter, endAngle);
  const p3 = polarToCartesian(cx, cy, rInner, endAngle);
  const p4 = polarToCartesian(cx, cy, rInner, startAngle);
  return `M ${p1.x} ${p1.y} A ${rOuter} ${rOuter} 0 0 1 ${p2.x} ${p2.y} L ${p3.x} ${p3.y} A ${rInner} ${rInner} 0 0 0 ${p4.x} ${p4.y} Z`;
}

export const CircleOfFifthsPage: React.FC<CircleOfFifthsPageProps> = ({ onOpenFretboard }) => {
  const [selectedCircleIdx, setSelectedCircleIdx] = useState<number>(0); // 0 = C / Am
  const [isMinorKey, setIsMinorKey] = useState<boolean>(false);
  const [selectedDegreeIdx, setSelectedDegreeIdx] = useState<number>(0);
  const [voicingIdx, setVoicingIdx] = useState<number>(0);
  const [selectedCaged, setSelectedCaged] = useState<CagedLetter>('C');
  const [guitarTone, setGuitarTone] = useState<GuitarTone>('acoustic');
  const [bpm, setBpm] = useState<number>(92);
  const [playMode, setPlayMode] = useState<'once' | 'loop'>('once');
  const [showNotes, setShowNotes] = useState<boolean>(true);

  const circleInfo = CIRCLE_OF_FIFTHS[selectedCircleIdx];
  const keySemitone = isMinorKey ? circleInfo.minorSemitone : circleInfo.semitone;
  const diatonicChords = useMemo(
    () => getDiatonicChords(keySemitone, isMinorKey, circleInfo.preferFlat),
    [keySemitone, isMinorKey, circleInfo.preferFlat]
  );

  const activeChord = diatonicChords[selectedDegreeIdx] || diatonicChords[0];
  const voicings = useMemo(
    () => getChordVoicings(activeChord.rootSemitone, activeChord.quality, 'open-barre'),
    [activeChord]
  );
  const safeVoicingIdx = voicingIdx % voicings.length;
  const activeVoicing = voicings[safeVoicingIdx];
  const chordTones = getChordToneNames(activeChord.rootSemitone, activeChord.quality);
  const scaleNotes = getScaleNotes(keySemitone, isMinorKey ? 'minor' : 'major', circleInfo.preferFlat);

  const cagedPositions = useMemo(
    () =>
      getCagedPositions(
        keySemitone,
        isMinorKey,
        isMinorKey ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]
      ),
    [keySemitone, isMinorKey]
  );

  const cagedWindow = cagedPositions.find((p) => p.letter === selectedCaged) || cagedPositions[0];
  const minF = cagedWindow.minFret;
  const maxF = Math.max(minF + 3, cagedWindow.maxFret);

  const playScaleSequence = () => {
    const midiList = scaleNotes.map((_, idx) => {
      const intervals = isMinorKey ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
      return 48 + keySemitone + intervals[idx];
    });
    midiList.push(48 + keySemitone + 12);
    const step = (60 / bpm) * 0.5;
    audioEngine.playArpeggioNotes(midiList, guitarTone, step);
  };

  // Circle SVG dimensions
  const cx = 140;
  const cy = 140;

  return (
    <>
      {/* Circle of Fifths Interactive Wheel */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: 14 }}>
        <svg width={280} height={280} viewBox="0 0 280 280">
          {CIRCLE_OF_FIFTHS.map((item, i) => {
            const startA = i * 30 - 15;
            const endA = i * 30 + 15;
            const isSelectedMajor = i === selectedCircleIdx && !isMinorKey;
            const isSelectedMinor = i === selectedCircleIdx && isMinorKey;
            const isNeighbor =
              i === (selectedCircleIdx + 1) % 12 || i === (selectedCircleIdx + 11) % 12;

            const outerPath = describeArcWedge(cx, cy, 86, 130, startA, endA);
            const innerPath = describeArcWedge(cx, cy, 48, 84, startA, endA);
            const outerPos = polarToCartesian(cx, cy, 108, i * 30);
            const innerPos = polarToCartesian(cx, cy, 66, i * 30);

            return (
              <g key={item.major}>
                {/* Outer Major Wedge */}
                <path
                  d={outerPath}
                  fill={isSelectedMajor ? '#2B6BF3' : isNeighbor ? '#203254' : '#182132'}
                  stroke="#0D121B"
                  strokeWidth={2}
                  style={{ cursor: 'pointer', transition: 'fill 0.15s' }}
                  onClick={() => {
                    setSelectedCircleIdx(i);
                    setIsMinorKey(false);
                    setSelectedDegreeIdx(0);
                    setVoicingIdx(0);
                    const v = getChordVoicings(item.semitone, 'maj', 'open-barre')[0];
                    if (v) audioEngine.strumChord(voicingToMidiNotes(v), guitarTone);
                  }}
                />
                <text
                  x={outerPos.x}
                  y={outerPos.y + 5}
                  textAnchor="middle"
                  fontSize="13.5"
                  fontWeight="700"
                  fill={isSelectedMajor ? '#FFFFFF' : '#DCE6F7'}
                  style={{ pointerEvents: 'none' }}
                >
                  {item.major}
                </text>

                {/* Inner Relative Minor Wedge */}
                <path
                  d={innerPath}
                  fill={isSelectedMinor ? '#2B6BF3' : i === selectedCircleIdx || isNeighbor ? '#1D2C48' : '#141B29'}
                  stroke="#0D121B"
                  strokeWidth={2}
                  style={{ cursor: 'pointer', transition: 'fill 0.15s' }}
                  onClick={() => {
                    setSelectedCircleIdx(i);
                    setIsMinorKey(true);
                    setSelectedDegreeIdx(0);
                    setVoicingIdx(0);
                    const v = getChordVoicings(item.minorSemitone, 'min', 'open-barre')[0];
                    if (v) audioEngine.strumChord(voicingToMidiNotes(v), guitarTone);
                  }}
                />
                <text
                  x={innerPos.x}
                  y={innerPos.y + 4}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="600"
                  fill={isSelectedMinor ? '#FFFFFF' : '#A8B7D1'}
                  style={{ pointerEvents: 'none' }}
                >
                  {item.minor}
                </text>
              </g>
            );
          })}

          {/* Center Display */}
          <circle cx={cx} cy={cy} r={44} fill="#101724" stroke="#28354E" strokeWidth={1.5} />
          <text x={cx} y={cy - 4} textAnchor="middle" fontSize="22" fontWeight="800" fill="#FFFFFF">
            {isMinorKey ? circleInfo.minor : circleInfo.major}
          </text>
          <text x={cx} y={cy + 14} textAnchor="middle" fontSize="11.5" fill="#98A6BF">
            {isMinorKey ? '小調' : '大調'}
          </text>
          <text x={cx} y={cy + 28} textAnchor="middle" fontSize="10" fill="#6D7D99">
            {circleInfo.accidentals}
          </text>
        </svg>
      </div>

      {/* Synchronized Chord Diagram + Scale Position Card (matching 06-五度圈-1.png) */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(130px, 0.85fr) 1.2fr',
            gap: 12,
            alignItems: 'center',
          }}
        >
          {/* Left: Selected Chord Voicing */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', borderRight: '1px solid var(--border-subtle)', paddingRight: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
              <span style={{ fontSize: 20, fontWeight: 700 }}>{activeChord.symbol}</span>
              <button
                style={{ background: 'none', border: 'none', color: '#5D9BFF', cursor: 'pointer', padding: 2 }}
                onClick={() => audioEngine.strumChord(voicingToMidiNotes(activeVoicing), guitarTone)}
              >
                <Volume2 size={16} />
              </button>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 4 }}>
              {chordTones.join(' · ')}
            </div>
            <ChordDiagram
              voicing={activeVoicing}
              rootSemitone={activeChord.rootSemitone}
              dotColor="#32C896"
              compact
              onClick={() => audioEngine.strumChord(voicingToMidiNotes(activeVoicing), guitarTone)}
            />
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginTop: 6,
                background: 'var(--bg-control)',
                padding: '4px 10px',
                borderRadius: 10,
                fontSize: 11.5,
              }}
            >
              <button
                style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}
                onClick={() => setVoicingIdx((v) => (v - 1 + voicings.length) % voicings.length)}
              >
                <ChevronLeft size={14} />
              </button>
              <span style={{ textAlign: 'center', lineHeight: 1.2 }}>
                和弦指法
                <br />
                <strong>
                  {safeVoicingIdx + 1} / {voicings.length}
                </strong>
              </span>
              <button
                style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}
                onClick={() => setVoicingIdx((v) => (v + 1) % voicings.length)}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>

          {/* Right: Mini Vertical Scale Box with Highlighted Chord Tones */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ width: 24 }} />
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>音階</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', letterSpacing: '0.06em' }}>
                  {scaleNotes.join(' ')}
                </div>
              </div>
              <button
                className="btn btn-icon btn-sm"
                style={{ width: 28, height: 28 }}
                onClick={() => setShowNotes((v) => !v)}
              >
                <Settings size={13} />
              </button>
            </div>

            {/* Mini vertical fret box */}
            <svg width="100%" viewBox="0 0 185 162" style={{ maxWidth: 210 }}>
              {/* String headers */}
              {STANDARD_STRING_NAMES.map((sn, sIdx) => (
                <text
                  key={sn + sIdx}
                  x={28 + sIdx * 28}
                  y={12}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#8B9BB8"
                >
                  {sn}
                </text>
              ))}
              {/* Grid */}
              {Array.from({ length: 6 }).map((_, sIdx) => (
                <line
                  key={`ms-${sIdx}`}
                  x1={28 + sIdx * 28}
                  y1={24}
                  x2={28 + sIdx * 28}
                  y2={150}
                  stroke="#3E4E6B"
                  strokeWidth={1.2}
                />
              ))}
              {Array.from({ length: 4 }).map((_, row) => {
                const f = minF + row;
                const y = 34 + row * 34;
                return (
                  <g key={`mf-${row}`}>
                    <line
                      x1={24}
                      y1={y + 14}
                      x2={172}
                      y2={y + 14}
                      stroke={f === 0 ? '#DCE6F7' : '#2C3850'}
                      strokeWidth={f === 0 ? 3 : 1}
                    />
                    <text x={11} y={y + 4} textAnchor="middle" fontSize="10" fill="#7C8CA8">
                      {f}
                    </text>
                  </g>
                );
              })}

              {/* Dots */}
              {Array.from({ length: 6 }).map((_, sIdx) =>
                Array.from({ length: 4 }).map((__, row) => {
                  const fret = minF + row;
                  const midi = STANDARD_TUNING_MIDI[sIdx] + fret;
                  const noteName = semitoneToNote(midi, circleInfo.preferFlat);
                  if (!scaleNotes.includes(noteName)) return null;
                  const isChordRoot = ((midi - activeChord.rootSemitone) % 12 + 12) % 12 === 0;
                  const isChordTone = chordTones.includes(semitoneToNote(midi));
                  const cxDot = 28 + sIdx * 28;
                  const cyDot = 34 + row * 34;
                  const fill = isChordRoot ? '#2B6BF3' : isChordTone ? '#32C896' : '#7B61FF';
                  return (
                    <g
                      key={`md-${sIdx}-${row}`}
                      style={{ cursor: 'pointer' }}
                      onClick={() => audioEngine.playGuitarNote(midi, guitarTone)}
                    >
                      <circle cx={cxDot} cy={cyDot} r={10.5} fill={fill} />
                      {showNotes && (
                        <text
                          x={cxDot}
                          y={cyDot + 3.5}
                          textAnchor="middle"
                          fontSize={noteName.length > 1 ? '8.5' : '10'}
                          fontWeight="700"
                          fill="#FFFFFF"
                        >
                          {noteName}
                        </text>
                      )}
                    </g>
                  );
                })
              )}
            </svg>

            {/* CAGED quick selector */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)', marginRight: 2 }}>CAGED</span>
              {CAGED_ORDER.map((l) => (
                <button
                  key={l}
                  className={`btn btn-sm ${selectedCaged === l ? 'btn-outline-active' : ''}`}
                  style={{ width: 28, height: 26, padding: 0, fontSize: 11.5 }}
                  onClick={() => setSelectedCaged(l)}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Scale Playback Strip */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-icon" onClick={playScaleSequence} title="播放音階">
            <Play size={14} fill="currentColor" />
          </button>
          <select
            className="select-box"
            style={{ width: 92, height: 34 }}
            value={playMode}
            onChange={(e) => setPlayMode(e.target.value as 'once' | 'loop')}
          >
            <option value="once">一次</option>
            <option value="loop">循環</option>
          </select>
          <select
            className="select-box"
            style={{ width: 112, height: 34 }}
            value={bpm}
            onChange={(e) => setBpm(Number(e.target.value))}
          >
            {[72, 84, 92, 108, 120].map((v) => (
              <option key={v} value={v}>
                {v} bpm
              </option>
            ))}
          </select>
          <button className="btn btn-icon btn-outline-active" style={{ width: 34, height: 34 }}>
            <Drum size={15} />
          </button>
        </div>

        {/* Diatonic Chords Strip (I ii iii IV V vi vii°) */}
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
            {isMinorKey ? circleInfo.minor : `${circleInfo.major} 大調`} 的和弦
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 5 }}>
            {diatonicChords.map((ch, idx) => {
              const active = idx === selectedDegreeIdx;
              return (
                <button
                  key={ch.degree}
                  onClick={() => {
                    setSelectedDegreeIdx(idx);
                    setVoicingIdx(0);
                    const v = getChordVoicings(ch.rootSemitone, ch.quality, 'open-barre')[0];
                    if (v) audioEngine.strumChord(voicingToMidiNotes(v), guitarTone);
                  }}
                  style={{
                    padding: '8px 2px',
                    borderRadius: 10,
                    border: active ? '1px solid #5B96FF' : '1px solid var(--border-subtle)',
                    background: active ? '#2B6BF3' : 'var(--bg-control)',
                    color: '#FFFFFF',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 2,
                  }}
                >
                  <span style={{ fontSize: 10.5, opacity: 0.78 }}>{ch.degree}</span>
                  <span style={{ fontSize: 13, fontWeight: 700 }}>{ch.symbol}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer: Guitar tone + Jump to Fretboard Explorer */}
        <div className="grid-2">
          <select
            className="select-box"
            value={guitarTone}
            onChange={(e) => setGuitarTone(e.target.value as GuitarTone)}
          >
            <option value="acoustic">🎸 原聲</option>
            <option value="electric">🎸 電吉他清音</option>
            <option value="nylon">🎸 尼龍弦</option>
          </select>
          <button
            className="btn"
            onClick={() => onOpenFretboard(keySemitone, isMinorKey ? 'minor' : 'major')}
          >
            指板探索器 <ArrowUpRight size={15} />
          </button>
        </div>
      </div>
    </>
  );
};
