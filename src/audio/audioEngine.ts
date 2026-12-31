import { midiToFreq } from '../music/theory';

export type GuitarTone =
  | 'acoustic'
  | 'acoustic-arp'
  | '12string'
  | '12string-arp'
  | 'electric'
  | 'electric-arp'
  | 'nylon'
  | 'overdrive'
  | 'overdrive-arp'
  | 'crunch'
  | 'crunch-arp'
  | 'highgain'
  | 'highgain-arp';

export type BaseGuitarTone = 'acoustic' | '12string' | 'electric' | 'nylon' | 'overdrive' | 'crunch' | 'highgain';

export function isArpTone(tone: GuitarTone): boolean {
  return tone.endsWith('-arp');
}

export function toBaseTone(tone: GuitarTone): BaseGuitarTone {
  return tone.replace(/-arp$/, '') as BaseGuitarTone;
}

type SampleBankKey = 'acoustic' | 'nylon' | 'electric' | 'overdrive';

function toSampleBankKey(tone: GuitarTone): SampleBankKey {
  const base = toBaseTone(tone);
  if (base === '12string' || base === 'acoustic') return 'acoustic';
  if (base === 'nylon') return 'nylon';
  if (base === 'electric') return 'electric';
  return 'overdrive';
}
export type MetronomeSound = 'wood' | 'click' | 'rim' | 'mute';
export type EngineMode = 'auto' | 'physical';
export type SampleStatus = 'idle' | 'loading' | 'ready' | 'fallback';
export type Articulation = 'normal' | 'h' | 'p' | '/' | '\\' | 'b' | 'v' | 'x' | 'g';

export interface NotePlayOptions {
  technique?: Articulation;
  fromMidi?: number;
  bendSemitones?: number;
  vibrato?: boolean;
  sustain?: boolean;
  humanize?: boolean;
}

// Sparse anchor MIDI notes every 3 semitones across full guitar range (E2..E5)
// Keeps pitch shifting within ±1.5 semitones (virtually transparent) with fast loading
const SAMPLE_ANCHOR_MIDIS = [40, 43, 46, 49, 52, 55, 58, 61, 64, 67, 70, 73, 76];

const MIDI_NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

function midiToSampleName(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  const name = MIDI_NOTE_NAMES_FLAT[((midi % 12) + 12) % 12];
  return `${name}${octave}`;
}

const SOUNDFONT_INSTRUMENTS: Record<SampleBankKey, string> = {
  acoustic: 'acoustic_guitar_steel',
  nylon: 'acoustic_guitar_nylon',
  electric: 'electric_guitar_clean',
  overdrive: 'overdrive_guitar',
};

const SOUNDFONT_CDNS = [
  'https://gleitz.github.io/midi-js-soundfonts/MusyngKite',
  'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM',
];

/**
 * Generates a realistic warm stereo studio room impulse response for Convolution Reverb.
 */
function createStereoReverbIR(ctx: AudioContext, duration = 1.9, decay = 2.6): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * duration);
  const ir = ctx.createBuffer(2, length, rate);

  // Early reflection tap times (in seconds) for natural acoustic guitar room feel
  const earlyTaps = [
    { t: 0.011, gL: 0.35, gR: 0.22 },
    { t: 0.019, gL: 0.2, gR: 0.32 },
    { t: 0.031, gL: 0.24, gR: 0.18 },
    { t: 0.047, gL: 0.16, gR: 0.21 },
    { t: 0.068, gL: 0.12, gR: 0.14 },
  ];

  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    let lpState = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      // Smooth attack envelope so early transient stays crisp
      const env = Math.pow(1 - i / length, decay) * Math.min(1, t / 0.018);
      // Warm damped noise (simple 1-pole lowpass to tame metallic high-freq tail)
      const white = Math.random() * 2 - 1;
      const damp = 0.28 + 0.45 * Math.exp(-t * 2.2);
      lpState = lpState + damp * (white - lpState);
      data[i] = lpState * env * 0.65;
    }

    // Add early reflections
    for (const tap of earlyTaps) {
      const idx = Math.floor(tap.t * rate);
      if (idx < length) {
        data[idx] += ch === 0 ? tap.gL : tap.gR;
      }
    }
  }
  return ir;
}

/**
 * Karplus-Strong fractional-delay plucked string synthesis rendered to an AudioBuffer.
 * Includes pick-position comb filtering, velocity-dependent brightness, and body warmth.
 */
function synthesizeKarplusStrongBuffer(
  ctx: AudioContext,
  freq: number,
  tone: GuitarTone,
  duration: number
): AudioBuffer {
  const sr = ctx.sampleRate;
  const totalSec = Math.min(3.6, Math.max(0.8, duration + 0.5));
  const length = Math.floor(sr * totalSec);
  const buffer = ctx.createBuffer(1, length, sr);
  const out = buffer.getChannelData(0);

  const exactDelay = sr / Math.max(55, freq);
  const delayInt = Math.floor(exactDelay);
  const frac = exactDelay - delayInt;
  const bufLen = delayInt + 2;
  const ring = new Float32Array(bufLen);

  // Pick position (fraction along string): closer to bridge = brighter steel twang
  const pickPos = tone === 'acoustic' ? 0.14 : tone === 'electric' ? 0.18 : tone === 'overdrive' ? 0.12 : 0.28;
  const pickDelay = Math.max(1, Math.floor(delayInt * pickPos));

  // Initial noise excitation filtered by pick-position comb + soft lowpass
  const rawNoise = new Float32Array(delayInt);
  let lp = 0;
  const excAlpha = tone === 'nylon' ? 0.32 : tone === 'electric' ? 0.55 : 0.72;
  for (let i = 0; i < delayInt; i++) {
    const n = Math.random() * 2 - 1;
    lp = lp + excAlpha * (n - lp);
    rawNoise[i] = lp;
  }

  for (let i = 0; i < delayInt; i++) {
    const comb = i >= pickDelay ? rawNoise[i] - 0.82 * rawNoise[i - pickDelay] : rawNoise[i];
    // Slight sinusoidal fundamental reinforcement for warm low-end body
    const bodySeed = Math.sin((2 * Math.PI * i) / delayInt) * (tone === 'nylon' ? 0.25 : 0.12);
    ring[i] = comb * 0.85 + bodySeed;
  }

  // Frequency-dependent decay & string damping (generous sustain even on high frets 10-15)
  const pitchFactor = Math.min(1, Math.max(0, (freq - 82) / 720));
  const baseDecay =
    tone === 'overdrive' || tone === 'highgain' || tone === 'crunch'
      ? 0.9988
      : tone === 'electric'
      ? 0.9982
      : tone === 'acoustic' || tone === '12string'
      ? 0.9978
      : 0.9964;
  const decay = baseDecay - pitchFactor * 0.0014;

  // Smoothing blend (lower = brighter steel harmonics, higher = warmer nylon)
  const smooth =
    tone === 'nylon'
      ? 0.54
      : tone === 'acoustic'
      ? 0.34 + pitchFactor * 0.12
      : tone === 'electric'
      ? 0.38
      : 0.25;

  let readIdx = 0;
  let prevSample = 0;
  let allpassPrevIn = 0;
  let allpassPrevOut = 0;
  const apCoeff = (1 - frac) / (1 + frac);

  // Subtle DC blocker state
  let dcPrevIn = 0;
  let dcPrevOut = 0;

  let peak = 0.0001;
  for (let i = 0; i < length; i++) {
    const curr = ring[readIdx];
    const nextIdx = (readIdx + 1) % delayInt;
    const next = ring[nextIdx];

    // Weighted lowpass filter simulating string & bridge energy loss
    const filtered = decay * ((1 - smooth) * curr + smooth * ((curr + next) * 0.5));

    // First-order Thiran allpass for fractional delay tuning accuracy
    const tuned = apCoeff * (filtered - allpassPrevOut) + allpassPrevIn;
    allpassPrevIn = filtered;
    allpassPrevOut = tuned;

    // Slight coupling with previous sample to eliminate high-freq aliasing buzz
    const smoothed = tuned * 0.92 + prevSample * 0.08;
    prevSample = smoothed;

    ring[readIdx] = smoothed;
    readIdx = nextIdx;

    // DC blocker
    const dcOut = curr - dcPrevIn + 0.995 * dcPrevOut;
    dcPrevIn = curr;
    dcPrevOut = dcOut;

    out[i] = dcOut;
    const absVal = Math.abs(dcOut);
    if (absVal > peak) peak = absVal;
  }

  // Normalize peak so all strings & frets have consistent loudness
  const norm = 0.88 / peak;
  for (let i = 0; i < length; i++) {
    out[i] *= norm;
  }

  return buffer;
}

class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private guitarBus: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;

  // Sample caches: bankKey -> Map<anchorMidi, AudioBuffer>
  private sampleBank: Map<SampleBankKey, Map<number, AudioBuffer>> = new Map();
  private toneStatus: Map<SampleBankKey, SampleStatus> = new Map();
  private loadingPromises: Map<SampleBankKey, Promise<boolean>> = new Map();

  // Physical modeling buffer cache: `${tone}:${midi}` -> AudioBuffer
  private ksCache: Map<string, AudioBuffer> = new Map();

  // Listeners for UI status updates
  private listeners: Set<() => void> = new Set();

  public guitarVolume = 0.85;
  public drumVolume = 0.7;
  public metronomeVolume = 0.8;

  private _engineMode: EngineMode = 'auto';
  private _reverbMix = 0.28;
  public vibratoEnabled = true;
  public humanizeEnabled = true;

  public get engineMode(): EngineMode {
    return this._engineMode;
  }

  public set engineMode(mode: EngineMode) {
    this._engineMode = mode;
    this.notify();
  }

  public get reverbMix(): number {
    return this._reverbMix;
  }

  public set reverbMix(val: number) {
    this._reverbMix = Math.max(0, Math.min(0.85, val));
    if (this.wetGain && this.dryGain && this.ctx) {
      const t = this.ctx.currentTime;
      this.wetGain.gain.setTargetAtTime(this._reverbMix, t, 0.02);
      this.dryGain.gain.setTargetAtTime(1 - this._reverbMix * 0.35, t, 0.02);
    }
    this.notify();
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  public getToneSampleStatus(tone: GuitarTone): SampleStatus {
    return this.toneStatus.get(toSampleBankKey(tone)) ?? 'idle';
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      // Master dynamics compressor for warm, balanced glue
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 3.2;
      this.compressor.attack.value = 0.008;
      this.compressor.release.value = 0.16;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.92;

      // Guitar bus -> Dry + Stereo Convolution Reverb Wet
      this.guitarBus = this.ctx.createGain();
      this.guitarBus.gain.value = 1.0;

      this.dryGain = this.ctx.createGain();
      this.dryGain.gain.value = 1 - this._reverbMix * 0.35;

      this.wetGain = this.ctx.createGain();
      this.wetGain.gain.value = this._reverbMix;

      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = createStereoReverbIR(this.ctx, 1.9, 2.6);

      // Gentle high-pass on reverb wet return to keep low strings clean
      const reverbHp = this.ctx.createBiquadFilter();
      reverbHp.type = 'highpass';
      reverbHp.frequency.value = 170;

      this.guitarBus.connect(this.dryGain);
      this.dryGain.connect(this.compressor);

      this.guitarBus.connect(this.reverbNode);
      this.reverbNode.connect(reverbHp);
      reverbHp.connect(this.wetGain);
      this.wetGain.connect(this.compressor);

      this.compressor.connect(this.masterGain);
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
   * Lazily fetches real guitar SoundFont MP3 samples for a tone and caches decoded AudioBuffers.
   * Falls back seamlessly to Karplus-Strong physical modeling if offline or while loading.
   */
  public preloadTone(tone: GuitarTone): Promise<boolean> {
    const bankKey = toSampleBankKey(tone);
    if (this.toneStatus.get(bankKey) === 'ready') {
      return Promise.resolve(true);
    }
    const existing = this.loadingPromises.get(bankKey);
    if (existing) return existing;

    const ctx = this.ensureContext();
    this.toneStatus.set(bankKey, 'loading');
    this.notify();

    const instrument = SOUNDFONT_INSTRUMENTS[bankKey];
    let bank = this.sampleBank.get(bankKey);
    if (!bank) {
      bank = new Map<number, AudioBuffer>();
      this.sampleBank.set(bankKey, bank);
    }

    const fetchAnchor = async (midi: number): Promise<boolean> => {
      const noteName = midiToSampleName(midi);
      for (const cdn of SOUNDFONT_CDNS) {
        const url = `${cdn}/${instrument}-mp3/${noteName}.mp3`;
        try {
          const res = await fetch(url, { mode: 'cors' });
          if (!res.ok) continue;
          const arrayBuf = await res.arrayBuffer();
          const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
          bank!.set(midi, audioBuf);
          return true;
        } catch {
          // Try next CDN
        }
      }
      return false;
    };

    const promise = Promise.all(SAMPLE_ANCHOR_MIDIS.map(fetchAnchor))
      .then((results) => {
        const loadedCount = results.filter(Boolean).length;
        const ok = loadedCount >= 5;
        this.toneStatus.set(bankKey, ok ? 'ready' : 'fallback');
        this.loadingPromises.delete(bankKey);
        this.notify();
        return ok;
      })
      .catch(() => {
        this.toneStatus.set(bankKey, 'fallback');
        this.loadingPromises.delete(bankKey);
        this.notify();
        return false;
      });

    this.loadingPromises.set(bankKey, promise);
    return promise;
  }

  private getNearestSample(
    tone: GuitarTone,
    midi: number
  ): { buffer: AudioBuffer; anchorMidi: number } | null {
    const bank = this.sampleBank.get(toSampleBankKey(tone));
    if (!bank || bank.size === 0) return null;

    let bestMidi = -1;
    let bestDist = Infinity;
    for (const anchor of bank.keys()) {
      const dist = Math.abs(anchor - midi);
      if (dist < bestDist) {
        bestDist = dist;
        bestMidi = anchor;
      }
    }
    if (bestMidi === -1) return null;
    const buffer = bank.get(bestMidi);
    return buffer ? { buffer, anchorMidi: bestMidi } : null;
  }

  private getOrCreateKSBuffer(ctx: AudioContext, tone: GuitarTone, midi: number): AudioBuffer {
    const key = `${tone}:${midi}`;
    const cached = this.ksCache.get(key);
    if (cached) return cached;

    const buf = synthesizeKarplusStrongBuffer(ctx, midiToFreq(midi), tone, 3.6);
    // Keep cache bounded
    if (this.ksCache.size > 160) {
      const firstKey = this.ksCache.keys().next().value;
      if (firstKey) this.ksCache.delete(firstKey);
    }
    this.ksCache.set(key, buf);
    return buf;
  }

  /**
   * Connects an acoustic guitar body resonance EQ chain (for physical modeling or tone shaping).
   */
  private createToneShaper(ctx: AudioContext, tone: GuitarTone, isSampled: boolean): {
    input: AudioNode;
    output: AudioNode;
  } {
    const base = toBaseTone(tone);
    if (base === 'overdrive' || base === 'crunch' || base === 'highgain') {
      const preGain = ctx.createGain();
      preGain.gain.value =
        base === 'highgain' ? (isSampled ? 1.85 : 2.6) : base === 'crunch' ? (isSampled ? 1.45 : 2.1) : isSampled ? 1.15 : 1.8;
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(256);
      const drive =
        base === 'highgain' ? (isSampled ? 4.8 : 7.5) : base === 'crunch' ? (isSampled ? 3.2 : 5.2) : isSampled ? 2.1 : 4.0;
      for (let i = 0; i < 256; i++) {
        const x = (i * 2) / 256 - 1;
        curve[i] = Math.tanh(x * drive);
      }
      shaper.curve = curve;
      shaper.oversample = '2x';

      const cabFilter = ctx.createBiquadFilter();
      cabFilter.type = 'lowpass';
      cabFilter.frequency.value = base === 'highgain' ? 4400 : base === 'crunch' ? 4000 : 3800;
      cabFilter.Q.value = base === 'highgain' ? 1.4 : 0.9;

      preGain.connect(shaper);
      shaper.connect(cabFilter);
      return { input: preGain, output: cabFilter };
    }

    if (isSampled) {
      const warm = ctx.createBiquadFilter();
      warm.type = 'peaking';
      warm.frequency.value = base === 'acoustic' || base === '12string' ? 195 : base === 'nylon' ? 230 : 280;
      warm.Q.value = 1.1;
      warm.gain.value = base === 'acoustic' ? 2.0 : base === '12string' ? 1.4 : base === 'nylon' ? 2.5 : 1.0;

      const air = ctx.createBiquadFilter();
      air.type = 'highshelf';
      air.frequency.value = 3400;
      air.gain.value = base === '12string' ? 3.4 : base === 'acoustic' ? 1.8 : base === 'nylon' ? -1.5 : 1.2;

      warm.connect(air);
      return { input: warm, output: air };
    }

    // Physical modeling acoustic body resonance (Helmholtz air + top plate + presence)
    const bodyAir = ctx.createBiquadFilter();
    bodyAir.type = 'peaking';
    bodyAir.frequency.value = tone === 'nylon' ? 115 : 108;
    bodyAir.Q.value = 2.2;
    bodyAir.gain.value = tone === 'electric' ? 1.5 : 4.8;

    const bodyTop = ctx.createBiquadFilter();
    bodyTop.type = 'peaking';
    bodyTop.frequency.value = tone === 'nylon' ? 220 : 210;
    bodyTop.Q.value = 1.8;
    bodyTop.gain.value = tone === 'electric' ? 2.0 : 3.6;

    const midScoop = ctx.createBiquadFilter();
    midScoop.type = 'peaking';
    midScoop.frequency.value = 540;
    midScoop.Q.value = 1.1;
    midScoop.gain.value = tone === 'acoustic' ? -2.8 : -1.2;

    const sparkle = ctx.createBiquadFilter();
    sparkle.type = 'peaking';
    sparkle.frequency.value = tone === 'nylon' ? 2100 : 2900;
    sparkle.Q.value = 1.0;
    sparkle.gain.value = tone === 'acoustic' ? 3.2 : tone === 'electric' ? 2.5 : -1.0;

    bodyAir.connect(bodyTop);
    bodyTop.connect(midScoop);
    midScoop.connect(sparkle);
    return { input: bodyAir, output: sparkle };
  }

  /**
   * Plays a single guitar note using:
   * 1. Real multi-sampled SoundFont guitar (when available & mode === 'auto')
   * 2. Karplus-Strong physical modeling + acoustic body resonance (instant offline fallback or physical mode)
   * Supports expressive solo articulations: slide ('/'), hammer-on ('h'), pull-off ('p'), bend ('b'), vibrato ('v').
   */
  public playGuitarNote(
    midi: number,
    tone: GuitarTone = 'acoustic',
    when?: number,
    duration = 1.8,
    velocity = 0.78,
    options?: NotePlayOptions
  ) {
    const ctx = this.ensureContext();
    const technique = options?.technique ?? 'normal';
    const useHumanize = options?.humanize ?? this.humanizeEnabled;

    // Trigger lazy background sample preload when in 'auto' mode
    if (this._engineMode === 'auto' && this.getToneSampleStatus(tone) === 'idle') {
      void this.preloadTone(tone);
    }

    const jitterTime = useHumanize && when === undefined ? Math.random() * 0.005 : 0;
    const jitterVel = useHumanize ? 0.94 + Math.random() * 0.12 : 1.0;
    const start = (when ?? ctx.currentTime) + jitterTime;

    const sampleMatch = this._engineMode === 'auto' ? this.getNearestSample(tone, midi) : null;
    const isSampled = Boolean(sampleMatch);

    const source = ctx.createBufferSource();
    let baseRate = 1.0;

    if (sampleMatch) {
      source.buffer = sampleMatch.buffer;
      baseRate = Math.pow(2, (midi - sampleMatch.anchorMidi) / 12);
    } else {
      source.buffer = this.getOrCreateKSBuffer(ctx, tone, midi);
      baseRate = 1.0;
    }

    source.playbackRate.setValueAtTime(baseRate, start);

    // Subtle human pitch micro-detune (±2.5 cents) for organic realism
    const microDetune = useHumanize ? (Math.random() - 0.5) * 5 : 0;
    source.detune.setValueAtTime(microDetune, start);

    // --- Expressive Articulations (clearly audible vibrato, bend, slide, mute, legato, sustain) ---
    const isMute = technique === 'x';
    const isGhost = technique === 'g';
    const isLegato = technique === 'h' || technique === 'p';
    const startOffset = isLegato ? (isSampled ? 0.028 : 0.016) : 0;

    // Effective audible duration: natural guitar sustain unless muted ('x')
    const effectiveDur = isMute
      ? 0.085
      : technique === 'v' || technique === 'b'
      ? Math.max(duration + 0.55, 0.92)
      : options?.sustain
      ? Math.max(duration + 0.85, 1.35)
      : Math.max(duration + 0.42, 0.65);

    // 1. Slide Up ('/') & Slide Down ('\\'): smooth expressive pitch glide
    if (technique === '/' || technique === '\\') {
      const defaultFrom = technique === '/' ? midi - 2 : midi + 2;
      const fromMidi = options?.fromMidi ?? defaultFrom;
      const semitoneDiff = Math.max(-7, Math.min(7, fromMidi - midi)) || (technique === '/' ? -2 : 2);
      const startRate = baseRate * Math.pow(2, semitoneDiff / 12);
      const slideTime = Math.min(0.16, Math.max(0.085, effectiveDur * 0.24));
      source.playbackRate.setValueAtTime(startRate, start);
      source.playbackRate.exponentialRampToValueAtTime(baseRate, start + slideTime);
    }

    // 2. Hammer-on / Pull-off ('h' / 'p'): subtle quick legato pitch snap + soft pickless attack
    if (isLegato) {
      const graceSemi = technique === 'h' ? -0.6 : 0.6;
      source.playbackRate.setValueAtTime(baseRate * Math.pow(2, graceSemi / 12), start);
      source.playbackRate.exponentialRampToValueAtTime(baseRate, start + 0.028);
    }

    // 3. Bend ('b'): realistic string bend up (2 semitones) + apex vibrato
    if (technique === 'b') {
      const bendSemi = options?.bendSemitones ?? 2;
      const targetRate = baseRate * Math.pow(2, bendSemi / 12);
      const bendTime = Math.min(0.20, Math.max(0.11, effectiveDur * 0.28));
      source.playbackRate.setValueAtTime(baseRate, start);
      source.playbackRate.setValueAtTime(baseRate, start + 0.025);
      source.playbackRate.exponentialRampToValueAtTime(targetRate, start + bendTime);
    }

    // 4. Vibrato ('v', bend apex vibrato, or gentle auto-vibrato on long sustained notes)
    const shouldVibrato =
      !isMute &&
      (technique === 'v' ||
        technique === 'b' ||
        (options?.vibrato ?? (this.vibratoEnabled && duration >= 0.85 && !isLegato)));
    let vibOsc: OscillatorNode | null = null;
    if (shouldVibrato && effectiveDur >= 0.22) {
      vibOsc = ctx.createOscillator();
      const vibGain = ctx.createGain();
      vibOsc.type = 'sine';
      vibOsc.frequency.value = technique === 'v' ? 5.8 : technique === 'b' ? 5.5 : 5.1;
      const depthCents = technique === 'v' ? 44 : technique === 'b' ? 30 : 20;
      const vibDelay = technique === 'v' ? 0.04 : technique === 'b' ? 0.16 : 0.16;
      const rampTime = technique === 'v' ? 0.10 : 0.16;

      vibGain.gain.setValueAtTime(0.001, start);
      vibGain.gain.setValueAtTime(0.001, start + vibDelay);
      vibGain.gain.linearRampToValueAtTime(depthCents, start + vibDelay + rampTime);

      vibOsc.connect(vibGain);
      vibGain.connect(source.detune);
      vibOsc.start(start);
      vibOsc.stop(start + effectiveDur + 0.35);
    }

    // Amplitude envelope with rich natural sustain (or crisp percussive dead-note for 'x')
    const outGain = ctx.createGain();
    const legatoScale = isLegato ? 0.80 : isGhost ? 0.36 : isMute ? 0.72 : 1.0;
    const baseGain = isSampled ? 0.84 : 0.54;
    const peakVol = Math.max(0.01, this.guitarVolume * velocity * jitterVel * legatoScale * baseGain);

    const attack = isMute ? 0.002 : isLegato ? 0.022 : 0.004;
    const noteEnd = start + effectiveDur;

    outGain.gain.setValueAtTime(0.0001, start);
    outGain.gain.linearRampToValueAtTime(peakVol, start + attack);

    if (isMute) {
      // Crisp dead-note chop
      outGain.gain.exponentialRampToValueAtTime(0.0008, start + 0.085);
    } else {
      // Keep full musical sustain through the note body, then smooth natural release
      const holdUntil = Math.max(start + attack + 0.04, start + duration * 0.85);
      outGain.gain.setValueAtTime(peakVol * 0.94, holdUntil);
      outGain.gain.exponentialRampToValueAtTime(0.0008, noteEnd + 0.28);
    }

    // Optional subtle tremolo swell on explicit vibrato ('v') so hand vibrato feels alive
    if (technique === 'v') {
      const ampLfo = ctx.createOscillator();
      const ampLfoGain = ctx.createGain();
      ampLfo.type = 'sine';
      ampLfo.frequency.value = 5.8;
      ampLfoGain.gain.value = peakVol * 0.11;
      ampLfo.connect(ampLfoGain);
      ampLfoGain.connect(outGain.gain);
      ampLfo.start(start + 0.04);
      ampLfo.stop(noteEnd + 0.3);
    }

    // Subtle stereo panning slightly by pitch
    const pan = Math.max(-0.22, Math.min(0.22, ((midi - 58) / 24) * 0.22));
    const shaper = this.createToneShaper(ctx, tone, isSampled);

    source.connect(shaper.input);

    // Extra mute/ghost tone damping filter so 'x' and 'g' sound unmistakably distinct
    let lastNode: AudioNode = shaper.output;
    if (isMute || isGhost) {
      const dampFilter = ctx.createBiquadFilter();
      dampFilter.type = 'lowpass';
      dampFilter.frequency.value = isMute ? 620 : 1850;
      dampFilter.Q.value = isMute ? 1.4 : 0.7;
      lastNode.connect(dampFilter);
      lastNode = dampFilter;
    }
    lastNode.connect(outGain);

    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      outGain.connect(panner);
      panner.connect(this.guitarBus!);
    } else {
      outGain.connect(this.guitarBus!);
    }

    source.start(start, startOffset);
    source.stop(noteEnd + 0.32);

    // 12-string shimmer: layer subtle octave-up string on low/mid notes or detuned unison on high notes
    if (toBaseTone(tone) === '12string') {
      const pairMidi = midi < 59 ? midi + 12 : midi;
      this.playGuitarNote(pairMidi, 'acoustic', start + 0.005, duration * 0.92, velocity * 0.42, {
        ...options,
        humanize: true,
        vibrato: false,
      });
    }
  }

  public strumChord(
    midiNotes: number[],
    tone: GuitarTone = 'acoustic',
    direction: 'down' | 'up' = 'down',
    when?: number,
    spreadSec = 0.026,
    duration = 1.9,
    velocity = 0.78
  ) {
    const ctx = this.ensureContext();
    const start = when ?? ctx.currentTime;
    const ordered = direction === 'down' ? [...midiNotes] : [...midiNotes].reverse();
    ordered.forEach((midi, idx) => {
      // Natural acoustic strum: slightly stronger on first struck strings, subtle human spread
      const strVel = velocity * (direction === 'down' ? 1 - idx * 0.04 : 0.92 - idx * 0.03);
      const jitter = this.humanizeEnabled ? (Math.random() - 0.5) * 0.004 : 0;
      this.playGuitarNote(
        midi,
        tone,
        Math.max(start, start + idx * spreadSec + jitter),
        duration,
        Math.max(0.45, strVel),
        { vibrato: false, humanize: this.humanizeEnabled }
      );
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
      this.playGuitarNote(midi, tone, start + idx * stepSec, 1.5, 0.76, {
        vibrato: idx === midiNotes.length - 1,
        humanize: this.humanizeEnabled,
      });
    });
  }

  /**
   * Plays a short expressive acoustic guitar solo preview showcasing
   * slides, hammer-ons, pull-offs, vibrato, and warm room reverb.
   */
  public playAcousticSoloDemo(tone: GuitarTone = 'acoustic') {
    const ctx = this.ensureContext();
    const now = ctx.currentTime + 0.06;

    // Warm G major chord arpeggio + melodic acoustic solo lick with slide, hammer-on, pull-off, vibrato
    const demoEvents: {
      t: number;
      midi: number;
      dur: number;
      vel: number;
      opt?: NotePlayOptions;
    }[] = [
      // Gentle G chord roll
      { t: 0.0, midi: 43, dur: 2.2, vel: 0.72, opt: { vibrato: false } }, // G2
      { t: 0.04, midi: 50, dur: 2.0, vel: 0.65, opt: { vibrato: false } }, // D3
      { t: 0.08, midi: 55, dur: 2.0, vel: 0.68, opt: { vibrato: false } }, // G3
      { t: 0.12, midi: 59, dur: 1.9, vel: 0.7, opt: { vibrato: false } }, // B3
      // Melodic solo phrase (high B & e strings)
      { t: 0.55, midi: 64, dur: 0.35, vel: 0.8 }, // E4
      { t: 0.82, midi: 67, dur: 0.45, vel: 0.84, opt: { technique: '/', fromMidi: 64 } }, // Slide E4 -> G4
      { t: 1.18, midi: 69, dur: 0.35, vel: 0.82, opt: { technique: 'h' } }, // Hammer-on A4
      { t: 1.42, midi: 67, dur: 0.35, vel: 0.76, opt: { technique: 'p' } }, // Pull-off G4
      { t: 1.72, midi: 71, dur: 1.35, vel: 0.86, opt: { technique: 'v', vibrato: true } }, // B4 with vibrato
      // Resolution
      { t: 2.75, midi: 69, dur: 0.32, vel: 0.78 }, // A4
      { t: 3.02, midi: 67, dur: 1.6, vel: 0.82, opt: { technique: 'v', vibrato: true } }, // G4 resolve
      { t: 3.04, midi: 43, dur: 1.8, vel: 0.68, opt: { vibrato: false } }, // Bass G2
    ];

    demoEvents.forEach((ev) => {
      this.playGuitarNote(ev.midi, tone, now + ev.t, ev.dur, ev.vel, ev.opt);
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

  public playTom(when?: number, pitch = 135, velocity = 0.72) {
    const ctx = this.ensureContext();
    const t = when ?? ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, t);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.58, t + 0.16);
    gain.gain.setValueAtTime(this.drumVolume * velocity * 0.48, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  public playTambourine(when?: number, velocity = 0.45) {
    const ctx = this.ensureContext();
    const t = when ?? ctx.currentTime;
    const dur = 0.095;
    const bufLen = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) ch[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 8200;
    bp.Q.value = 2.4;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(this.drumVolume * velocity * 0.28, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    noise.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain!);
    noise.start(t);
  }

  public playBongo(when?: number, high = true, velocity = 0.68) {
    const ctx = this.ensureContext();
    const t = when ?? ctx.currentTime;
    const base = high ? 340 : 225;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base * 1.18, t);
    osc.frequency.exponentialRampToValueAtTime(base, t + 0.06);
    gain.gain.setValueAtTime(this.drumVolume * velocity * 0.44, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(t);
    osc.stop(t + 0.16);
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
