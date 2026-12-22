import React, { useState, useEffect, useRef } from 'react';
import { Mic, MicOff, Volume2 } from 'lucide-react';
import { TUNING_PRESETS, freqToMidi, midiToFreq, midiToNoteInfo } from '../music/theory';
import { audioEngine, detectPitch } from '../audio/audioEngine';

export const TunerPage: React.FC = () => {
  const [tuningId, setTuningId] = useState<string>('standard');
  const [a4Freq, setA4Freq] = useState<number>(440);
  const [lockedStringIdx, setLockedStringIdx] = useState<number | null>(null); // null = Auto
  const [isListening, setIsListening] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [detectedNote, setDetectedNote] = useState<string>('—');
  const [detectedOctave, setDetectedOctave] = useState<string>('');
  const [detectedFreq, setDetectedFreq] = useState<number | null>(null);
  const [cents, setCents] = useState<number | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const smoothCentsRef = useRef<number>(0);

  const tuning = TUNING_PRESETS.find((t) => t.id === tuningId) || TUNING_PRESETS[0];

  const stopListening = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setIsListening(false);
    setDetectedNote('—');
    setDetectedOctave('');
    setDetectedFreq(null);
    setCents(null);
  };

  useEffect(() => {
    return () => stopListening();
  }, []);

  const startListening = async () => {
    setErrorMsg(null);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setErrorMsg('目前環境不支援麥克風 API（在 iPhone 上需透過 HTTPS 開啟）。您仍可使用右側「試聽參考音」進行調音。');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      streamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      source.connect(analyser);

      const buffer = new Float32Array(analyser.fftSize);
      setIsListening(true);

      const update = () => {
        analyser.getFloatTimeDomainData(buffer);
        const freq = detectPitch(buffer, ctx.sampleRate);
        if (freq) {
          const midiFloat = freqToMidi(freq, a4Freq);
          let targetMidi: number;

          if (lockedStringIdx !== null) {
            targetMidi = tuning.midi[lockedStringIdx];
          } else {
            // Find closest string in tuning, or nearest chromatic note
            targetMidi = Math.round(midiFloat);
          }

          const diffCents = Math.max(-50, Math.min(50, (midiFloat - targetMidi) * 100));
          smoothCentsRef.current = smoothCentsRef.current * 0.65 + diffCents * 0.35;

          const info = midiToNoteInfo(targetMidi);
          setDetectedNote(info.note);
          setDetectedOctave(String(info.octave));
          setDetectedFreq(freq);
          setCents(Math.round(smoothCentsRef.current));
        }
        rafRef.current = requestAnimationFrame(update);
      };
      update();
    } catch {
      setErrorMsg('無法存取麥克風，請在瀏覽器或系統設定中允許麥克風權限。');
      stopListening();
    }
  };

  const refStringIdx = lockedStringIdx ?? 0;
  const refLabel = `${tuning.labels[refStringIdx].note}${tuning.labels[refStringIdx].octave}`;
  const refFreq = midiToFreq(tuning.midi[refStringIdx], a4Freq);

  const isInTune = cents !== null && Math.abs(cents) <= 5;
  const needlePercent = cents === null ? 50 : 50 + (cents / 50) * 48;

  return (
    <>
      {/* Main Tuner Meter Card matching 13-調音器-1.png */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.08em', color: 'var(--text-secondary)' }}>
            GUITAR TUNER
          </span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              color: isListening ? '#2CC986' : 'var(--text-muted)',
            }}
          >
            <span
              style={{
                width: 14,
                height: 6,
                borderRadius: 99,
                background: isListening ? '#2CC986' : '#313F58',
              }}
            />
            {isListening ? '聆聽中' : '麥克風關閉'}
          </span>
        </div>

        {/* Big Note + Cents Readout */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1px 1fr',
            alignItems: 'center',
            minHeight: 74,
          }}
        >
          <div style={{ textAlign: 'center' }}>
            <span
              style={{
                fontSize: 52,
                fontWeight: 800,
                color: isInTune ? '#2CC986' : '#F1F5FB',
                lineHeight: 1,
              }}
            >
              {detectedNote}
            </span>
            {detectedOctave && (
              <span style={{ fontSize: 20, fontWeight: 600, color: 'var(--text-secondary)', marginLeft: 3 }}>
                {detectedOctave}
              </span>
            )}
          </div>

          <div style={{ height: 48, background: 'var(--border-subtle)' }} />

          <div style={{ textAlign: 'center' }}>
            <div
              style={{
                fontSize: 28,
                fontWeight: 700,
                color: isInTune ? '#2CC986' : cents !== null ? '#F0984B' : 'var(--text-primary)',
              }}
            >
              {cents === null ? '—' : cents > 0 ? `+${cents}` : cents}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              cents {detectedFreq ? `· ${detectedFreq.toFixed(1)} Hz` : ''}
            </div>
          </div>
        </div>

        {/* Flat / Sharp Meter Bar */}
        <div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: 11.5,
              color: 'var(--text-secondary)',
              marginBottom: 8,
            }}
          >
            <span>♭ FLAT 偏低</span>
            <span style={{ color: isInTune ? '#2CC986' : '#65B591', fontWeight: 700 }}>0</span>
            <span>偏高 SHARP ♯</span>
          </div>

          <div
            style={{
              position: 'relative',
              height: 36,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            {/* Tick track */}
            <div style={{ width: '100%', height: 2, background: '#2A3852', position: 'relative' }}>
              {Array.from({ length: 21 }).map((_, idx) => (
                <div
                  key={idx}
                  style={{
                    position: 'absolute',
                    left: `${idx * 5}%`,
                    top: idx === 10 ? -12 : idx % 5 === 0 ? -8 : -5,
                    width: idx === 10 ? 2 : 1,
                    height: idx === 10 ? 26 : idx % 5 === 0 ? 18 : 12,
                    background: idx === 10 ? '#2CC986' : '#3C4E6F',
                  }}
                />
              ))}
            </div>

            {/* Center tolerance zone */}
            <div
              style={{
                position: 'absolute',
                left: 'calc(50% - 10px)',
                width: 20,
                height: 30,
                borderRadius: 6,
                background: 'rgba(44, 201, 134, 0.16)',
                border: '1px solid rgba(44, 201, 134, 0.35)',
              }}
            />

            {/* Moving needle */}
            <div
              style={{
                position: 'absolute',
                left: `calc(${needlePercent}% - 3px)`,
                width: 6,
                height: 30,
                borderRadius: 99,
                background: cents === null ? '#4C655D' : isInTune ? '#2CC986' : '#EF6A5B',
                transition: 'left 0.08s linear',
                boxShadow: cents !== null ? '0 0 12px rgba(44,201,134,0.5)' : 'none',
              }}
            />
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 10.5,
              color: 'var(--text-muted)',
              marginTop: 4,
            }}
          >
            <span>-50</span>
            <span>-25</span>
            <span>cents</span>
            <span>+25</span>
            <span>+50</span>
          </div>
        </div>

        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
            {isListening
              ? isInTune
                ? '✓ 音準完美！'
                : cents === null
                ? '請撥動任一根琴弦...'
                : cents < 0
                ? '音高偏低，請稍微調緊琴弦'
                : '音高偏高，請稍微放鬆琴弦'
              : '開始聆聽，然後每次撥動一根琴弦。'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {errorMsg || (isListening ? '等待穩定音高輸入' : '點選下方按鈕啟動麥克風或播放參考音')}
          </div>
        </div>
      </div>

      {/* Tuning Controls Card matching bottom of 13-調音器-1.png */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 94px', gap: 10 }}>
          <div>
            <div className="field-label">調弦</div>
            <select
              className="select-box"
              value={tuningId}
              onChange={(e) => setTuningId(e.target.value)}
            >
              {TUNING_PRESETS.map((tp) => (
                <option key={tp.id} value={tp.id}>
                  {tp.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="field-label">A4 · Hz</div>
            <input
              type="number"
              min={415}
              max={466}
              value={a4Freq}
              onChange={(e) => setA4Freq(Math.max(415, Math.min(466, Number(e.target.value) || 440)))}
              style={{
                width: '100%',
                height: 36,
                borderRadius: 9,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-control)',
                textAlign: 'center',
                fontWeight: 700,
                fontSize: 14,
              }}
            />
          </div>
        </div>

        {/* Auto + 6 Strings Selector */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
          <button
            className={`btn btn-sm ${lockedStringIdx === null ? 'btn-outline-active' : ''}`}
            style={{ height: 52, padding: 0, fontSize: 12 }}
            onClick={() => setLockedStringIdx(null)}
          >
            自動
          </button>
          {tuning.labels.map((st, idx) => {
            const stringNumber = 6 - idx;
            const active = lockedStringIdx === idx;
            return (
              <button
                key={idx}
                className={`btn btn-sm ${active ? 'btn-outline-active' : ''}`}
                style={{
                  height: 52,
                  padding: 0,
                  flexDirection: 'column',
                  gap: 1,
                }}
                onClick={() => {
                  setLockedStringIdx(idx);
                  audioEngine.playReferenceTone(midiToFreq(tuning.midi[idx], a4Freq), 1.4);
                }}
              >
                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{stringNumber}</span>
                <span style={{ fontSize: 14, fontWeight: 700 }}>
                  {st.note}
                  <sub style={{ fontSize: 9 }}>{st.octave}</sub>
                </span>
              </button>
            );
          })}
        </div>

        <div style={{ textAlign: 'center', fontSize: 11.5, color: 'var(--text-muted)' }}>
          自動辨識目標琴弦，或點一下琴弦將其鎖定並試聽參考音
        </div>

        <div className="grid-2">
          <button
            className={`btn ${isListening ? 'btn-outline-active' : 'btn-primary'}`}
            style={{ height: 44 }}
            onClick={() => (isListening ? stopListening() : startListening())}
          >
            {isListening ? <MicOff size={16} /> : <Mic size={16} />}
            {isListening ? '停止聆聽' : '開始聆聽'}
          </button>
          <button
            className="btn"
            style={{ height: 44 }}
            onClick={() => audioEngine.playReferenceTone(refFreq, 2.0)}
          >
            <Volume2 size={16} /> 試聽 {refLabel}
          </button>
        </div>

        <div style={{ textAlign: 'center', fontSize: 11, color: 'var(--text-muted)' }}>
          麥克風音訊僅在您的裝置本機處理，不會上傳。
        </div>
      </div>
    </>
  );
};
