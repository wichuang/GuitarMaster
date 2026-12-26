import React from 'react';
import {
  UnifiedScore,
  UnifiedNote,
  UnifiedChord,
  fingerNameZh,
  techniqueNameZh,
  formatScoreTime,
} from '../score/unifiedScore';

interface ScoreHudCardProps {
  score: UnifiedScore;
  currentTime: number;
  activeChord: UnifiedChord | null;
  nextChord: UnifiedChord | null;
  activeNote: UnifiedNote | null;
  playbackRate: number;
  onCycleSpeed: () => void;
  onSeek: (time: number) => void;
}

export const ScoreHudCard: React.FC<ScoreHudCardProps> = ({
  score,
  currentTime,
  activeChord,
  nextChord,
  activeNote,
  playbackRate,
  onCycleSpeed,
  onSeek,
}) => {
  const beatsPerBar = score.timeSig === '3/4' ? 3 : score.timeSig === '6/8' ? 6 : 4;
  const secPerBeat = 60 / Math.max(30, score.bpm);
  const totalBeats = currentTime / secPerBeat;
  const currentBar = Math.floor(totalBeats / beatsPerBar) + 1;
  const currentBeatInBar = Math.floor(totalBeats % beatsPerBar);
  const totalBars = Math.max(1, Math.ceil(score.duration / (secPerBeat * beatsPerBar)));

  const fretsText = activeChord?.frets
    ? activeChord.frets.map((f) => (f < 0 ? 'x' : String(f))).join('-')
    : '—';

  const speedLabel =
    Math.abs(playbackRate - 1) < 0.01 ? '原速' : `${playbackRate.toFixed(2).replace(/\.?0+$/, '')}x`;

  return (
    <div
      className="card"
      style={{
        background: 'linear-gradient(180deg, #131B2B 0%, #0E1523 100%)',
        border: '1px solid #24324A',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      {/* Header: Italic Title + Source + BPM/Key */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontSize: 22,
              fontWeight: 800,
              fontStyle: 'italic',
              letterSpacing: 0.2,
              color: '#F2F6FF',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {score.title}
          </div>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: '#D4B26A', letterSpacing: 1.2, marginTop: 2 }}>
            {(score.subtitle || 'GUITARMASTER').toUpperCase()}
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: '#DCE6F7' }}>{score.sourceLabel}</div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
            {score.bpm} BPM · {score.keyName}
          </div>
        </div>
      </div>

      {/* Status Pill */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '6px 12px',
          borderRadius: 10,
          background: 'rgba(37, 99, 235, 0.14)',
          border: '1px solid rgba(74, 144, 255, 0.35)',
          fontSize: 12,
          color: '#BFD9FF',
        }}
      >
        <span style={{ width: 7, height: 7, borderRadius: 999, background: '#38BDF8', flexShrink: 0 }} />
        <span>
          {score.sourceLabel}（{totalBars} 小節 · {score.timeSig} · {score.notes.length} 音符）
        </span>
      </div>

      {/* Main Chord + Next Chord */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          paddingBottom: 10,
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div>
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 2 }}>伴奏和弦</div>
          <div
            style={{
              fontSize: 40,
              fontWeight: 800,
              lineHeight: 1.05,
              color: '#F5C953',
              textShadow: '0 0 22px rgba(245, 201, 83, 0.28)',
            }}
          >
            {activeChord?.symbol || '—'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4, fontFamily: 'ui-monospace, monospace' }}>
            把位 {fretsText}
          </div>
        </div>

        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 4 }}>下一個和弦</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#E8EEF8' }}>
            {nextChord?.symbol || '—'}
          </div>
        </div>
      </div>

      {/* 4-column Live Telemetry Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
        <div>
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 3 }}>弦位</div>
          <div style={{ fontSize: 15, fontWeight: 700, color: '#E8EEF8' }}>
            {activeNote ? `第 ${activeNote.stringNum} 弦` : '—'}
          </div>
        </div>
        <div>
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 3 }}>格位</div>
          <div
            style={{
              fontSize: 15,
              fontWeight: 800,
              color: activeNote ? '#38BDF8' : '#E8EEF8',
              textShadow: activeNote ? '0 0 12px rgba(56, 189, 248, 0.45)' : 'none',
            }}
          >
            {activeNote ? (activeNote.fret === 0 ? '空弦 0 格' : `第 ${activeNote.fret} 格`) : '—'}
          </div>
        </div>
        <div>
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 3 }}>建議指法</div>
          <div style={{ fontSize: 14.5, fontWeight: 700, color: '#E8EEF8' }}>
            {activeNote ? fingerNameZh(activeNote.finger) : '—'}
          </div>
        </div>
        <div>
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 3 }}>技巧</div>
          <div style={{ fontSize: 14.5, fontWeight: 700, color: '#F5C953' }}>
            {activeNote ? techniqueNameZh(activeNote.technique) : '—'}
          </div>
        </div>
      </div>

      {/* Technique Legend + Speed Pill */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--text-secondary)' }}>
          <span>
            <strong style={{ color: '#F5C953' }}>~</strong> 顫音
          </span>
          <span>
            <strong style={{ color: '#F59E0B' }}>↗</strong> 推弦
          </span>
          <span>
            <strong style={{ color: '#38BDF8' }}>()</strong> 幽靈音
          </span>
          <span>
            <strong style={{ color: '#60A5FA' }}>×</strong> 消音
          </span>
        </div>
        <button
          className="btn btn-sm"
          style={{ height: 26, fontSize: 12, padding: '0 10px' }}
          onClick={onCycleSpeed}
          title="點按切換播放速度 (0.5x / 0.75x / 原速 / 1.25x)"
        >
          {speedLabel}
        </button>
      </div>

      {/* Beat Dots + Bar + Timecode + Scrubber */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <strong style={{ color: '#E8EEF8' }}>{score.timeSig}</strong>
            <div style={{ display: 'flex', gap: 5 }}>
              {Array.from({ length: beatsPerBar }).map((_, b) => (
                <span
                  key={b}
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 999,
                    background: b === currentBeatInBar ? '#F5C953' : '#2C3A52',
                    boxShadow: b === currentBeatInBar ? '0 0 8px rgba(245, 201, 83, 0.7)' : 'none',
                  }}
                />
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, color: 'var(--text-secondary)', fontFamily: 'ui-monospace, monospace' }}>
            <span style={{ color: '#E8EEF8', fontWeight: 600 }}>
              第 {String(currentBar).padStart(2, '0')} 小節
            </span>
            <span>
              {formatScoreTime(currentTime)} / {formatScoreTime(score.duration)}
            </span>
          </div>
        </div>

        <input
          type="range"
          min={0}
          max={Math.max(0.1, score.duration)}
          step={0.05}
          value={Math.min(currentTime, score.duration)}
          onChange={(e) => onSeek(Number(e.target.value))}
          className="slider"
        />
      </div>
    </div>
  );
};
