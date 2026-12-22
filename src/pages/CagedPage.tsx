import React, { useState, useMemo } from 'react';
import { Volume2, Settings, Play, Drum } from 'lucide-react';
import {
  DISPLAY_NOTES,
  CAGED_COLORS,
  CagedLetter,
  STANDARD_TUNING_MIDI,
  STANDARD_STRING_NAMES,
  getScaleNotes,
  semitoneToNote,
} from '../music/theory';
import { getCagedPositions } from '../music/caged';
import { getChordVoicings, voicingToMidiNotes } from '../music/chords';
import { HorizontalFretboard, FretDot } from '../components/HorizontalFretboard';
import { ChordDiagram } from '../components/ChordDiagram';
import { audioEngine, GuitarTone } from '../audio/audioEngine';

export const CagedPage: React.FC = () => {
  const [rootSemitone, setRootSemitone] = useState<number>(0); // C
  const [isMinor, setIsMinor] = useState<boolean>(false);
  const [selectedLetter, setSelectedLetter] = useState<CagedLetter>('G');
  const [viewMode, setViewMode] = useState<'chord' | 'overlay' | 'scale'>('overlay');
  const [guitarTone, setGuitarTone] = useState<GuitarTone>('acoustic');
  const [bpm, setBpm] = useState<number>(92);
  const [labelType, setLabelType] = useState<'notes' | 'intervals'>('notes');

  const scaleId = isMinor ? 'minor-pentatonic' : 'major-pentatonic';
  const scaleNotes = getScaleNotes(rootSemitone, scaleId);
  const positions = useMemo(() => getCagedPositions(rootSemitone, isMinor), [rootSemitone, isMinor]);
  const activePos = positions.find((p) => p.letter === selectedLetter) || positions[0];
  const activeColor = CAGED_COLORS[activePos.letter];

  // Full neck pentatonic dots
  const fullNeckDots: FretDot[] = useMemo(() => {
    const intervals = isMinor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
    const chordIntervals = isMinor ? [0, 3, 7] : [0, 4, 7];
    const list: FretDot[] = [];
    for (let s = 0; s < 6; s++) {
      for (let f = 1; f <= 16; f++) {
        const midi = STANDARD_TUNING_MIDI[s] + f;
        const rel = ((midi - rootSemitone) % 12 + 12) % 12;
        if (!intervals.includes(rel)) continue;
        const inWindow = f >= activePos.minFret && f <= activePos.maxFret;
        const isChordTone = chordIntervals.includes(rel);
        const isRoot = rel === 0;
        list.push({
          stringIdx: s,
          fret: f,
          label: '',
          color: inWindow ? (isChordTone ? '#32C896' : '#8E6BFF') : '#5B6A85',
          ringColor: inWindow && isRoot ? '#EF6A5B' : undefined,
          dimmed: !inWindow,
        });
      }
    }
    return list;
  }, [rootSemitone, isMinor, activePos]);

  // Skeleton connect lines for chord tones inside activePos
  const connectLines = useMemo(() => {
    const sorted = [...activePos.chordTones].sort((a, b) => a.stringIdx - b.stringIdx || a.fret - b.fret);
    const lines: { from: { stringIdx: number; fret: number }; to: { stringIdx: number; fret: number }; color: string }[] = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      lines.push({
        from: { stringIdx: sorted[i].stringIdx, fret: sorted[i].fret },
        to: { stringIdx: sorted[i + 1].stringIdx, fret: sorted[i + 1].fret },
        color: activeColor,
      });
    }
    return lines;
  }, [activePos, activeColor]);

  // Matching CAGED chord voicing
  const voicings = getChordVoicings(rootSemitone, isMinor ? 'min' : 'maj', 'open-barre');
  const matchingVoicing = voicings.find((v) => v.cagedShape === activePos.letter) || voicings[0];

  const minF = Math.max(1, activePos.minFret);
  const maxF = Math.max(minF + 3, activePos.maxFret);

  const playPosition = () => {
    const notesToPlay =
      viewMode === 'chord'
        ? activePos.chordTones
        : activePos.scaleTones;
    const midis = Array.from(
      new Set(notesToPlay.map((n) => STANDARD_TUNING_MIDI[n.stringIdx] + n.fret))
    ).sort((a, b) => a - b);
    if (viewMode === 'chord') {
      audioEngine.strumChord(midis, guitarTone);
    } else {
      audioEngine.playArpeggioNotes(midis, guitarTone, (60 / bpm) * 0.5);
    }
  };

  return (
    <>
      {/* Top Overview Card matching 07-CAGED-1.png */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <select
            className="select-box"
            style={{ width: 80 }}
            value={rootSemitone}
            onChange={(e) => setRootSemitone(Number(e.target.value))}
          >
            {DISPLAY_NOTES.map((n, idx) => (
              <option key={n} value={idx}>
                {n}
              </option>
            ))}
          </select>
          <div className="segmented" style={{ flex: 1 }}>
            <button className={`segmented-btn ${!isMinor ? 'active-blue' : ''}`} onClick={() => setIsMinor(false)}>
              大調
            </button>
            <button className={`segmented-btn ${isMinor ? 'active-blue' : ''}`} onClick={() => setIsMinor(true)}>
              小調
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>
            {semitoneToNote(rootSemitone)} {isMinor ? '小調' : '大調'} 五聲音階
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
            音名：{scaleNotes.join(' ')}
          </div>
        </div>

        <HorizontalFretboard
          minFret={1}
          maxFret={16}
          dots={fullNeckDots}
          highlightRange={{ minFret: activePos.minFret, maxFret: activePos.maxFret, color: activeColor }}
          connectLines={connectLines}
          showStringNames={false}
          compact
          onNoteClick={(_s, _f, midi) => audioEngine.playGuitarNote(midi, guitarTone)}
        />

        {/* 5 CAGED Mini Cards */}
        <div className="grid-5">
          {positions.map((pos) => {
            const isSel = pos.letter === activePos.letter;
            const col = CAGED_COLORS[pos.letter];
            return (
              <button
                key={pos.letter}
                onClick={() => setSelectedLetter(pos.letter)}
                style={{
                  padding: '8px 4px',
                  borderRadius: 12,
                  border: `1.8px solid ${isSel ? col : '#26324A'}`,
                  background: isSel ? `${col}22` : '#151D2B',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 700 }}>{pos.letter} 指型</span>
                {/* Mini dot thumbnail */}
                <svg width="42" height="32" viewBox="0 0 42 32">
                  {[0, 1, 2, 3, 4].map((x) => (
                    <line key={x} x1={5 + x * 8} y1={2} x2={5 + x * 8} y2={30} stroke="#364663" strokeWidth={0.9} />
                  ))}
                  {[0, 1, 2, 3].map((y) => (
                    <line key={y} x1={5} y1={5 + y * 8} x2={37} y2={5 + y * 8} stroke="#2A3750" strokeWidth={0.9} />
                  ))}
                  {pos.chordTones.slice(0, 6).map((ct, idx) => {
                    const relF = Math.min(3, Math.max(0, ct.fret - pos.minFret));
                    return (
                      <circle
                        key={idx}
                        cx={5 + (ct.stringIdx / 5) * 32}
                        cy={5 + relF * 8}
                        r={2.6}
                        fill={col}
                      />
                    );
                  })}
                </svg>
                <span style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                  {pos.minFret}–{pos.maxFret}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Detailed Shape Card matching bottom half of 07-CAGED-1.png */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <select
            className="select-box"
            style={{ width: 118 }}
            value={guitarTone}
            onChange={(e) => setGuitarTone(e.target.value as GuitarTone)}
          >
            <option value="acoustic">🎸 原聲</option>
            <option value="electric">🎸 電吉他</option>
            <option value="nylon">🎸 尼龍</option>
          </select>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{activePos.letter} 指型</div>
          <button
            className="btn btn-icon"
            title="切換音名 / 音程"
            onClick={() => setLabelType((t) => (t === 'notes' ? 'intervals' : 'notes'))}
          >
            <Settings size={16} />
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(125px, 0.8fr) 1.25fr',
            gap: 12,
            alignItems: 'center',
          }}
        >
          {/* Left: Chord shape */}
          <div style={{ textAlign: 'center' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <span style={{ fontSize: 18, fontWeight: 700 }}>
                {semitoneToNote(rootSemitone)}
                {isMinor ? 'm' : ''}
              </span>
              <button
                style={{ background: 'none', border: 'none', color: '#5D9BFF', cursor: 'pointer' }}
                onClick={() => audioEngine.strumChord(voicingToMidiNotes(matchingVoicing), guitarTone)}
              >
                <Volume2 size={16} />
              </button>
            </div>
            <ChordDiagram
              voicing={matchingVoicing}
              rootSemitone={rootSemitone}
              labelMode={labelType === 'notes' ? 'notes' : 'intervals'}
              dotColor="#32C896"
              compact
              onClick={() => audioEngine.strumChord(voicingToMidiNotes(matchingVoicing), guitarTone)}
            />
          </div>

          {/* Right: Detailed Vertical Box with Glowing Orange/Color Skeleton */}
          <svg width="100%" viewBox="0 0 210 190" style={{ maxWidth: 230, margin: '0 auto', display: 'block' }}>
            {STANDARD_STRING_NAMES.map((sn, sIdx) => (
              <text key={sn + sIdx} x={34 + sIdx * 31} y={14} textAnchor="middle" fontSize="11" fill="#8B9BB8">
                {sn}
              </text>
            ))}
            {Array.from({ length: 6 }).map((_, sIdx) => (
              <line
                key={`cs-${sIdx}`}
                x1={34 + sIdx * 31}
                y1={24}
                x2={34 + sIdx * 31}
                y2={176}
                stroke="#435270"
                strokeWidth={1.3}
              />
            ))}
            {Array.from({ length: maxF - minF + 1 }).map((_, idx) => {
              const f = minF + idx;
              const y = 40 + idx * 42;
              return (
                <g key={`cf-${f}`}>
                  <line x1={28} y1={y + 18} x2={195} y2={y + 18} stroke="#2B374E" strokeWidth={1.1} />
                  <text x={14} y={y + 4} textAnchor="middle" fontSize="11" fill="#7D8CA8">
                    {f}
                  </text>
                </g>
              );
            })}

            {/* Chord Skeleton Line */}
            {viewMode !== 'scale' &&
              connectLines.map((ln, idx) => {
                const y1 = 40 + (ln.from.fret - minF) * 42;
                const y2 = 40 + (ln.to.fret - minF) * 42;
                if (ln.from.fret < minF || ln.to.fret < minF) return null;
                return (
                  <line
                    key={`cl-${idx}`}
                    x1={34 + ln.from.stringIdx * 31}
                    y1={y1}
                    x2={34 + ln.to.stringIdx * 31}
                    y2={y2}
                    stroke={activeColor}
                    strokeWidth={3}
                    strokeLinecap="round"
                    opacity={0.9}
                  />
                );
              })}

            {/* Scale & Chord Dots */}
            {activePos.scaleTones.map((tone, idx) => {
              if (tone.fret < minF || tone.fret > maxF) return null;
              if (viewMode === 'chord' && !tone.isChordTone) return null;
              const x = 34 + tone.stringIdx * 31;
              const y = 40 + (tone.fret - minF) * 42;
              const midi = STANDARD_TUNING_MIDI[tone.stringIdx] + tone.fret;
              const fill =
                viewMode === 'scale'
                  ? '#8A63F2'
                  : tone.isChordTone
                  ? '#32C896'
                  : '#8A63F2';
              const text = labelType === 'notes' ? tone.note : tone.interval;
              return (
                <g
                  key={`cd-${idx}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => audioEngine.playGuitarNote(midi, guitarTone)}
                >
                  <circle
                    cx={x}
                    cy={y}
                    r={12}
                    fill={fill}
                    stroke={tone.isRoot ? '#EF6A5B' : 'none'}
                    strokeWidth={tone.isRoot ? 2.4 : 0}
                  />
                  <text
                    x={x}
                    y={y + 4}
                    textAnchor="middle"
                    fontSize={text.length > 1 ? '9' : '11'}
                    fontWeight="700"
                    fill="#FFFFFF"
                  >
                    {text}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Chord / Overlay / Scale Segmented Selector */}
        <div className="segmented">
          <button
            className={`segmented-btn ${viewMode === 'chord' ? 'active-blue' : ''}`}
            onClick={() => setViewMode('chord')}
          >
            ● 和弦
          </button>
          <button
            className={`segmented-btn ${viewMode === 'overlay' ? 'active-blue' : ''}`}
            onClick={() => setViewMode('overlay')}
          >
            疊加
          </button>
          <button
            className={`segmented-btn ${viewMode === 'scale' ? 'active-blue' : ''}`}
            onClick={() => setViewMode('scale')}
          >
            ● 音階
          </button>
        </div>

        {/* Play Controls */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <button className="btn btn-icon" onClick={playPosition}>
            <Play size={15} fill="currentColor" />
          </button>
          <select
            className="select-box"
            style={{ width: 96, height: 34 }}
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
      </div>
    </>
  );
};
