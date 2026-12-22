import { midiToFreq } from '../music/theory';

export type GuitarTone = 'acoustic' | 'electric' | 'nylon' | 'overdrive';
export type MetronomeSound = 'wood' | 'click' | 'rim' | 'mute';

class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  public guitarVolume = 0.85;
  public drumVolume = 0.7;
  public metronomeVolume = 0.8;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.9;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public getCurrentTime(): number {
    return this.ensureContext().currentTime;
  }

  /**
   * Plucked guitar synthesis combining rich harmonics + filtered burst attack
   * Sounds warm, responsive, and works reliably on iOS Safari & macOS Safari/Chrome.
   */
  public playGuitarNote(
    midi: number,
    tone: GuitarTone = 'acoustic',
    when?: number,
    duration = 1.6,
    velocity = 0.75
  ) {
    const ctx = this.ensureContext();
    const start = when ?? ctx.currentTime;
    const freq = midiToFreq(midi);

    const outGain = ctx.createGain();
    const vol = Math.max(0.01, this.guitarVolume * velocity * 0.34);

    // Lowpass filter envelope mimicking plucked string brightness decay
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const startCutoff =
      tone === 'acoustic'
        ? Math.min(5800, freq * 9)
        : tone === 'nylon'
        ? Math.min(2800, freq * 5.5)
        : tone === 'electric'
        ? Math.min(4200, freq * 7.5)
        : Math.min(5200, freq * 10);
    const endCutoff = tone === 'nylon' ? Math.max(400, freq * 1.6) : Math.max(520, freq * 2.1);

    filter.frequency.setValueAtTime(startCutoff, start);
    filter.frequency.exponentialRampToValueAtTime(endCutoff, start + Math.min(duration * 0.7, 0.9));
    filter.Q.value = tone === 'electric' ? 2.2 : 1.1;

    // Main oscillators
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = tone === 'nylon' ? 'triangle' : 'sawtooth';
    osc2.type = tone === 'overdrive' ? 'square' : 'triangle';

    osc1.frequency.setValueAtTime(freq, start);
    osc2.frequency.setValueAtTime(freq * 2, start);
    osc2.detune.setValueAtTime(tone === 'acoustic' ? 3 : 1.5, start);

    const osc1Gain = ctx.createGain();
    const osc2Gain = ctx.createGain();
    osc1Gain.gain.value = 0.78;
    osc2Gain.gain.value = tone === 'nylon' ? 0.14 : 0.24;

    // Pluck transient noise burst
    const noiseDur = 0.018;
    const bufferSize = Math.floor(ctx.sampleRate * noiseDur);
    const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(tone === 'nylon' ? 0.12 : 0.25, start);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, start + noiseDur);

    // Amplitude envelope
    outGain.gain.setValueAtTime(0.0001, start);
    outGain.gain.linearRampToValueAtTime(vol, start + 0.007);
    outGain.gain.exponentialRampToValueAtTime(vol * 0.42, start + 0.22);
    outGain.gain.exponentialRampToValueAtTime(0.0008, start + duration);

    osc1.connect(osc1Gain);
    osc2.connect(osc2Gain);
    osc1Gain.connect(filter);
    osc2Gain.connect(filter);
    noise.connect(noiseGain);
    noiseGain.connect(filter);

    if (tone === 'overdrive') {
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i * 2) / 256 - 1;
        curve[i] = Math.tanh(x * 3.5);
      }
      shaper.curve = curve;
      filter.connect(shaper);
      shaper.connect(outGain);
    } else {
      filter.connect(outGain);
    }

    outGain.connect(this.masterGain!);

    osc1.start(start);
    osc2.start(start);
    noise.start(start);
    osc1.stop(start + duration + 0.05);
    osc2.stop(start + duration + 0.05);
  }

  public strumChord(
    midiNotes: number[],
    tone: GuitarTone = 'acoustic',
    direction: 'down' | 'up' = 'down',
    when?: number,
    spreadSec = 0.024,
    duration = 1.6,
    velocity = 0.78
  ) {
    const ctx = this.ensureContext();
    const start = when ?? ctx.currentTime;
    const ordered = direction === 'down' ? [...midiNotes] : [...midiNotes].reverse();
    ordered.forEach((midi, idx) => {
      this.playGuitarNote(midi, tone, start + idx * spreadSec, duration, velocity);
    });
  }

  public playArpeggioNotes(
    midiNotes: number[],
    tone: GuitarTone = 'acoustic',
    stepSec = 0.16,
    when?: number
  ) {
    const ctx = this.ensureContext();
    const start = when ?? ctx.currentTime;
    midiNotes.forEach((midi, idx) => {
      this.playGuitarNote(midi, tone, start + idx * stepSec, 1.3, 0.75);
    });
  }

  // Drum synthesis
  public playKick(when?: number, velocity = 0.9) {
    const ctx = this.ensureContext();
    const t = when ?? ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
    gain.gain.setValueAtTime(this.drumVolume * velocity * 0.65, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  public playSnare(when?: number, velocity = 0.75) {
    const ctx = this.ensureContext();
    const t = when ?? ctx.currentTime;
    // Noise
    const bufLen = Math.floor(ctx.sampleRate * 0.14);
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) ch[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1100;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(this.drumVolume * velocity * 0.36, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(this.masterGain!);
    noise.start(t);

    // Body
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, t);
    osc.frequency.exponentialRampToValueAtTime(110, t + 0.08);
    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(this.drumVolume * velocity * 0.28, t);
    oGain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(oGain);
    oGain.connect(this.masterGain!);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  public playHiHat(when?: number, open = false, velocity = 0.5) {
    const ctx = this.ensureContext();
    const t = when ?? ctx.currentTime;
    const dur = open ? 0.22 : 0.055;
    const bufLen = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) ch[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6500;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(this.drumVolume * velocity * 0.22, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    noise.connect(hp);
    hp.connect(gain);
    gain.connect(this.masterGain!);
    noise.start(t);
  }

  // Metronome click
  public playMetronomeClick(
    accent: 'accent' | 'normal' | 'sub' | 'mute',
    sound: MetronomeSound = 'wood',
    when?: number
  ) {
    if (accent === 'mute' || sound === 'mute') return;
    const ctx = this.ensureContext();
    const t = when ?? ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    const baseFreq =
      sound === 'wood'
        ? accent === 'accent'
          ? 1250
          : accent === 'normal'
          ? 880
          : 660
        : sound === 'rim'
        ? accent === 'accent'
          ? 1700
          : accent === 'normal'
          ? 1200
          : 900
        : accent === 'accent'
        ? 1000
        : accent === 'normal'
        ? 750
        : 550;

    osc.type = sound === 'click' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(baseFreq, t);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.65, t + 0.035);

    const amp =
      (accent === 'accent' ? 0.55 : accent === 'normal' ? 0.34 : 0.18) * this.metronomeVolume;
    gain.gain.setValueAtTime(amp, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);

    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(t);
    osc.stop(t + 0.05);
  }

  // Pure reference tone for Tuner
  public playReferenceTone(freq: number, duration = 1.8) {
    const ctx = this.ensureContext();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.28, t + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }
}

export const audioEngine = new AudioEngine();

/**
 * Autocorrelation pitch detector (YIN-inspired) for guitar tuner.
 * Returns detected frequency in Hz or null if signal is too quiet / unstable.
 */
export function detectPitch(buffer: Float32Array, sampleRate: number): number | null {
  const size = buffer.length;
  let rms = 0;
  for (let i = 0; i < size; i++) {
    rms += buffer[i] * buffer[i];
  }
  rms = Math.sqrt(rms / size);
  if (rms < 0.012) return null;

  // Guitar range: ~65 Hz (C2) to ~1050 Hz (C6)
  const minLag = Math.floor(sampleRate / 1050);
  const maxLag = Math.min(Math.floor(sampleRate / 65), Math.floor(size / 2));

  const diff = new Float32Array(maxLag + 1);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = 0; i < size - lag; i++) {
      const d = buffer[i] - buffer[i + lag];
      sum += d * d;
    }
    diff[lag] = sum;
  }

  // Cumulative mean normalized difference (CMND)
  const cmnd = new Float32Array(maxLag + 1);
  let runningSum = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    runningSum += diff[lag];
    cmnd[lag] = runningSum === 0 ? 1 : (diff[lag] * lag) / runningSum;
  }

  // Find first dip below threshold
  const threshold = 0.16;
  let bestLag = -1;
  for (let lag = minLag; lag < maxLag; lag++) {
    if (cmnd[lag] < threshold) {
      while (lag + 1 < maxLag && cmnd[lag + 1] < cmnd[lag]) {
        lag++;
      }
      bestLag = lag;
      break;
    }
  }

  if (bestLag === -1) {
    // Fallback to global minimum if reasonably periodic
    let minVal = 1;
    for (let lag = minLag; lag < maxLag; lag++) {
      if (cmnd[lag] < minVal) {
        minVal = cmnd[lag];
        bestLag = lag;
      }
    }
    if (minVal > 0.28 || bestLag <= 0) return null;
  }

  // Parabolic interpolation for sub-sample accuracy
  const x0 = bestLag > minLag ? cmnd[bestLag - 1] : cmnd[bestLag];
  const x1 = cmnd[bestLag];
  const x2 = bestLag < maxLag ? cmnd[bestLag + 1] : cmnd[bestLag];
  const denom = 2 * (2 * x1 - x2 - x0);
  const shift = denom !== 0 ? (x2 - x0) / denom : 0;
  const refinedLag = bestLag + shift;

  if (refinedLag <= 0) return null;
  return sampleRate / refinedLag;
}
