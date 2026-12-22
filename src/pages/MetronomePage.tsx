import React, { useState, useEffect, useRef } from 'react';
import { Play, Square, Minus, Plus, Bookmark } from 'lucide-react';
import { audioEngine, MetronomeSound } from '../audio/audioEngine';

type BeatAccent = 'accent' | 'normal' | 'mute';

interface MetronomePreset {
  name: string;
  bpm: number;
  beats: number;
  subdivision: number;
}

export const MetronomePage: React.FC = () => {
  const [bpm, setBpm] = useState<number>(100);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [beatsPerBar, setBeatsPerBar] = useState<number>(4);
  const [beatUnit, setBeatUnit] = useState<number>(4);
  const [subdivision, setSubdivision] = useState<number>(1);
  const [swing, setSwing] = useState<boolean>(false);
  const [sound, setSound] = useState<MetronomeSound>('wood');
  const [accents, setAccents] = useState<BeatAccent[]>(['accent', 'normal', 'normal', 'normal']);

  // Speed trainer & silent bars
  const [speedTrainer, setSpeedTrainer] = useState<boolean>(false);
  const [speedStep, setSpeedStep] = useState<number>(5);
  const [everyBars, setEveryBars] = useState<number>(4);
  const [silentBars, setSilentBars] = useState<boolean>(false);

  // Visual state
  const [currentBeat, setCurrentBeat] = useState<number>(-1);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [presets, setPresets] = useState<MetronomePreset[]>([
    { name: '暖手 80 BPM', bpm: 80, beats: 4, subdivision: 1 },
    { name: '華爾滋 3/4', bpm: 110, beats: 3, subdivision: 1 },
    { name: '十六分音符練習', bpm: 92, beats: 4, subdivision: 4 },
  ]);

  const tapTimesRef = useRef<number[]>([]);
  const stepRef = useRef<number>(0);
  const barCountRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const bpmRef = useRef<number>(bpm);

  useEffect(() => {
    bpmRef.current = bpm;
  }, [bpm]);

  // Keep accents array length synced with beatsPerBar
  useEffect(() => {
    setAccents((prev) => {
      const next: BeatAccent[] = [];
      for (let i = 0; i < beatsPerBar; i++) {
        next.push(prev[i] || (i === 0 ? 'accent' : 'normal'));
      }
      return next;
    });
  }, [beatsPerBar]);

  // Elapsed timer
  useEffect(() => {
    if (!isRunning) return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [isRunning]);

  // Metronome scheduler
  useEffect(() => {
    if (!isRunning) {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      setCurrentBeat(-1);
      return;
    }

    let cancelled = false;
    stepRef.current = 0;
    barCountRef.current = 0;

    const tick = () => {
      if (cancelled) return;
      const totalStepsPerBar = beatsPerBar * subdivision;
      const stepInBar = stepRef.current % totalStepsPerBar;
      const beatIdx = Math.floor(stepInBar / subdivision);
      const subIdx = stepInBar % subdivision;

      if (stepInBar === 0 && stepRef.current > 0) {
        barCountRef.current += 1;
        if (speedTrainer && barCountRef.current % everyBars === 0) {
          setBpm((prev) => Math.min(240, prev + speedStep));
        }
      }

      setCurrentBeat(beatIdx);

      const isSilentBar = silentBars && barCountRef.current % 2 === 1;
      if (!isSilentBar) {
        if (subIdx === 0) {
          audioEngine.playMetronomeClick(accents[beatIdx] || 'normal', sound);
        } else {
          audioEngine.playMetronomeClick('sub', sound);
        }
      }

      const baseBeatMs = (60 / bpmRef.current) * 1000;
      let delay = baseBeatMs / subdivision;
      if (subdivision === 2 && swing) {
        delay = subIdx === 0 ? baseBeatMs * 0.66 : baseBeatMs * 0.34;
      }

      stepRef.current += 1;
      timerRef.current = window.setTimeout(tick, delay);
    };

    tick();
    return () => {
      cancelled = true;
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [isRunning, beatsPerBar, subdivision, swing, sound, accents, speedTrainer, speedStep, everyBars, silentBars]);

  const handleTapTempo = () => {
    const now = performance.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2500);
    recent.push(now);
    tapTimesRef.current = recent;
    if (recent.length >= 2) {
      const diffs = [];
      for (let i = 1; i < recent.length; i++) diffs.push(recent[i] - recent[i - 1]);
      const avg = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      const calcBpm = Math.round(60000 / avg);
      if (calcBpm >= 30 && calcBpm <= 240) setBpm(calcBpm);
    }
  };

  const cycleAccent = (idx: number) => {
    setAccents((prev) =>
      prev.map((a, i) => (i === idx ? (a === 'accent' ? 'normal' : a === 'normal' ? 'mute' : 'accent') : a))
    );
  };

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  // Circular dial angle for active beat dot
  const dialAngle = currentBeat >= 0 ? (currentBeat / beatsPerBar) * 360 : 0;
  const rad = ((dialAngle - 90) * Math.PI) / 180;
  const dotX = 120 + 96 * Math.cos(rad);
  const dotY = 120 + 96 * Math.sin(rad);

  return (
    <>
      {/* Main Dial Card matching 12-節拍器-1.png */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-secondary)' }}>
          <span>速度</span>
          <span style={{ color: isRunning ? '#2CC986' : 'var(--text-secondary)' }}>
            ● {isRunning ? '運行中' : '就緒'}
          </span>
        </div>

        {/* Circular Tempo Dial */}
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <svg width={240} height={240} viewBox="0 0 240 240">
            <circle cx={120} cy={120} r={108} fill="none" stroke="#222D42" strokeWidth={1.5} />
            <circle cx={120} cy={120} r={86} fill="none" stroke="#27344D" strokeWidth={1.2} />

            {/* 48 ticks around the circle */}
            {Array.from({ length: 48 }).map((_, i) => {
              const a = ((i * 7.5 - 90) * Math.PI) / 180;
              const isMajor = i % 4 === 0;
              const r1 = isMajor ? 95 : 100;
              const r2 = 106;
              return (
                <line
                  key={i}
                  x1={120 + r1 * Math.cos(a)}
                  y1={120 + r1 * Math.sin(a)}
                  x2={120 + r2 * Math.cos(a)}
                  y2={120 + r2 * Math.sin(a)}
                  stroke={isMajor ? '#4C5E80' : '#2C3952'}
                  strokeWidth={isMajor ? 1.8 : 1}
                />
              );
            })}

            {/* Moving beat indicator dot */}
            <circle cx={dotX} cy={dotY} r={5.5} fill={isRunning ? '#4A90FF' : '#9EB6DF'} />

            <text x={120} y={128} textAnchor="middle" fontSize="52" fontWeight="700" fill="#F1F5FB">
              {bpm}
            </text>
            <text x={120} y={150} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#8C9BB8">
              BPM
            </text>
            <text x={120} y={168} textAnchor="middle" fontSize="11.5" fill="#70809E">
              {beatUnit === 8 ? '八分音符拍' : '四分音符拍'}
            </text>
          </svg>
        </div>

        {/* Slider with - / + buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button className="btn btn-icon" onClick={() => setBpm((b) => Math.max(30, b - 1))}>
            <Minus size={16} />
          </button>
          <input
            type="range"
            min={30}
            max={240}
            value={bpm}
            onChange={(e) => setBpm(Number(e.target.value))}
            className="slider"
          />
          <button className="btn btn-icon" onClick={() => setBpm((b) => Math.min(240, b + 1))}>
            <Plus size={16} />
          </button>
        </div>

        {/* Start / Tap Tempo / Reset */}
        <div className="grid-3">
          <button
            className={`btn ${isRunning ? 'btn-outline-active' : 'btn-primary'}`}
            style={{ height: 42 }}
            onClick={() => setIsRunning((r) => !r)}
          >
            {isRunning ? <Square size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
            {isRunning ? '停止' : '開始'}
          </button>
          <button className="btn" style={{ height: 42 }} onClick={handleTapTempo}>
            點按測速
          </button>
          <button
            className="btn"
            style={{ height: 42 }}
            onClick={() => {
              setIsRunning(false);
              setBpm(100);
              setElapsedSec(0);
            }}
          >
            重設
          </button>
        </div>
      </div>

      {/* Accent Card */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>重音</div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
          {accents.map((acc, idx) => {
            const isNow = currentBeat === idx;
            return (
              <button
                key={idx}
                onClick={() => cycleAccent(idx)}
                style={{
                  width: 44,
                  height: 46,
                  borderRadius: 11,
                  border: `1.8px solid ${
                    isNow ? '#4A90FF' : acc === 'accent' ? '#588EEB' : 'var(--border-subtle)'
                  }`,
                  background: isNow
                    ? 'rgba(74, 144, 255, 0.28)'
                    : acc === 'mute'
                    ? '#111622'
                    : 'var(--bg-control)',
                  color: acc === 'mute' ? '#55637D' : '#FFFFFF',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 700 }}>{idx + 1}</span>
                <span style={{ fontSize: 10 }}>
                  {acc === 'accent' ? '◆' : acc === 'normal' ? '•' : '×'}
                </span>
              </button>
            );
          })}
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
          點按拍子數字：重音 (◆) → 普通音 (•) → 靜音 (×)。
        </div>
        <div
          style={{
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: 8,
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 12,
            color: 'var(--text-secondary)',
          }}
        >
          <span>{isRunning ? '練習計時中' : '已停止'}</span>
          <span>{formatTime(elapsedSec)}</span>
        </div>
      </div>

      {/* Rhythm & Sound & Speed Trainer Card */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 15, fontWeight: 700 }}>節奏</span>
          <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 600 }}>
            {beatsPerBar} / {beatUnit}
          </span>
        </div>

        <div className="grid-3">
          <div>
            <div className="field-label">每小節拍數</div>
            <select
              className="select-box"
              value={beatsPerBar}
              onChange={(e) => setBeatsPerBar(Number(e.target.value))}
            >
              {[2, 3, 4, 5, 6, 7, 8].map((b) => (
                <option key={b} value={b}>
                  {b} 拍
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="field-label">拍子單位</div>
            <select
              className="select-box"
              value={beatUnit}
              onChange={(e) => setBeatUnit(Number(e.target.value))}
            >
              <option value={4}>4 (四分音符)</option>
              <option value={8}>8 (八分音符)</option>
            </select>
          </div>
          <div>
            <div className="field-label">每拍細分</div>
            <select
              className="select-box"
              value={subdivision}
              onChange={(e) => setSubdivision(Number(e.target.value))}
            >
              <option value={1}>1 (四分)</option>
              <option value={2}>2 (八分)</option>
              <option value={3}>3 (三連音)</option>
              <option value={4}>4 (十六分)</option>
            </select>
          </div>
        </div>

        <div className="grid-2">
          <div>
            <div className="field-label">聲音音色</div>
            <select
              className="select-box"
              value={sound}
              onChange={(e) => setSound(e.target.value as MetronomeSound)}
            >
              <option value="wood">木魚聲</option>
              <option value="click">電子滴答</option>
              <option value="rim">鼓邊敲擊</option>
              <option value="mute">靜音（視覺節拍）</option>
            </select>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, paddingBottom: 6 }}>
            <label className="check-label">
              <input
                type="checkbox"
                checked={swing}
                disabled={subdivision !== 2}
                onChange={(e) => setSwing(e.target.checked)}
              />
              搖擺 Swing
            </label>
            <label className="check-label">
              <input
                type="checkbox"
                checked={silentBars}
                onChange={(e) => setSilentBars(e.target.checked)}
              />
              交替靜音小節
            </label>
          </div>
        </div>

        {/* Speed Trainer */}
        <div
          style={{
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: 10,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <label className="check-label" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={speedTrainer}
              onChange={(e) => setSpeedTrainer(e.target.checked)}
            />
            速度訓練（自動加速）
          </label>
          {speedTrainer && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              每
              <select
                className="select-box"
                style={{ width: 64, height: 30 }}
                value={everyBars}
                onChange={(e) => setEveryBars(Number(e.target.value))}
              >
                {[2, 4, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              小節 +
              <select
                className="select-box"
                style={{ width: 64, height: 30 }}
                value={speedStep}
                onChange={(e) => setSpeedStep(Number(e.target.value))}
              >
                {[2, 5, 10].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              BPM
            </div>
          )}
        </div>

        {/* Presets */}
        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>你的預設</span>
            <button
              className="btn btn-sm"
              onClick={() =>
                setPresets((prev) => [
                  ...prev,
                  { name: `${bpm} BPM (${beatsPerBar}/${beatUnit})`, bpm, beats: beatsPerBar, subdivision },
                ])
              }
            >
              <Bookmark size={13} /> 儲存目前設定
            </button>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {presets.map((p, idx) => (
              <button
                key={idx}
                className="btn btn-sm"
                onClick={() => {
                  setBpm(p.bpm);
                  setBeatsPerBar(p.beats);
                  setSubdivision(p.subdivision);
                }}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
};
