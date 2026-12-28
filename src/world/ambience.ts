/** The sound of the meadow, synthesised. Knows nothing of the world, so it can be rendered offline. */

const LEVEL = {
  wind: 0.12,
  birds: 0.08,
  crickets: 0.036,
  steps: 0.16,
  whoosh: 0.15,
  swell: 0.05,
};

export interface Air {
  night: number;
  speed: number;
  height: number;
}

export type Species = 'warbler' | 'chickadee' | 'thrush' | 'finch' | 'dove';

const between = (a: number, b: number): number => a + Math.random() * (b - a);
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

function breeze(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * seconds);
  const seam = Math.floor(ctx.sampleRate * 0.5);
  const out = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const raw = new Float32Array(n + seam);
    let a = 0;
    let b = 0;
    for (let i = 0; i < raw.length; i++) {
      const white = Math.random() * 2 - 1;
      a = a * 0.985 + white * 0.06;
      b = b * 0.86 + white * 0.09;
      raw[i] = a + b;
    }
    const data = out.getChannelData(c);
    data.set(raw.subarray(0, n));
    for (let i = 0; i < seam; i++) {
      const k = i / seam;
      data[i] = raw[i] * Math.sqrt(k) + raw[n + i] * Math.sqrt(1 - k);
    }
  }
  return out;
}

function cricketLoop(ctx: BaseAudioContext, seconds: number, pitch: number, rate: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.floor(sr * seconds), sr);
  const data = buffer.getChannelData(0);
  const chirps = Math.round(seconds * rate);
  for (let c = 0; c < chirps; c++) {
    if (Math.random() < 0.14) continue;
    const loud = between(0.7, 1);
    const start = ((c + between(0, 0.12)) / chirps) * seconds;
    for (let pulse = 0; pulse < 3; pulse++) {
      const from = Math.floor((start + pulse * 0.032) * sr);
      const length = Math.floor(0.022 * sr);
      for (let i = 0; i < length && from + i < data.length; i++) {
        const shape = Math.sin((Math.PI * i) / length) ** 2;
        data[from + i] = Math.sin((2 * Math.PI * pitch * i) / sr) * shape * loud * (0.7 + pulse * 0.15);
      }
    }
  }
  return buffer;
}

export class Ambience {
  readonly out: GainNode;
  private readonly noise: AudioBuffer;
  private readonly wind: GainNode;
  private readonly windTone: BiquadFilterNode;
  private readonly whistle: GainNode;
  private readonly whistleTone: BiquadFilterNode;
  private readonly crickets: GainNode;
  private readonly far: GainNode;

  constructor(
    private readonly ctx: BaseAudioContext,
    destination: AudioNode,
  ) {
    this.out = ctx.createGain();
    this.out.gain.setValueAtTime(0, ctx.currentTime);
    this.out.gain.linearRampToValueAtTime(1, ctx.currentTime + 2.5);
    this.out.connect(destination);

    this.noise = breeze(ctx, 6);
    const blow = this.loop(this.noise);
    this.windTone = this.filter('lowpass', 380, 0.4);
    this.wind = this.gain(0);
    blow.connect(this.windTone).connect(this.wind).connect(this.out);
    this.whistleTone = this.filter('bandpass', 900, 2.2);
    this.whistle = this.gain(0);
    blow.connect(this.whistleTone).connect(this.whistle).connect(this.out);

    this.crickets = this.gain(0);
    this.crickets.connect(this.out);
    for (const [seconds, pitch, rate, pan, level] of [
      [3.7, 4350, 2.1, -0.75, 1],
      [4.9, 4720, 1.7, 0.6, 0.75],
      [5.3, 3980, 2.4, 0.1, 0.4],
    ]) {
      this.loop(cricketLoop(ctx, seconds, pitch, rate))
        .connect(this.gain(level))
        .connect(this.pan(pan))
        .connect(this.crickets);
    }

    this.far = this.gain(1);
    this.far.connect(this.out);
    const delay = ctx.createDelay(0.5);
    delay.delayTime.value = 0.17;
    const again = this.gain(0.32);
    const dull = this.filter('lowpass', 2400, 0.3);
    this.far.connect(delay).connect(dull).connect(again);
    again.connect(delay);
    again.connect(this.out);
  }

  setAir({ night, speed, height }: Air): void {
    const { ctx } = this;
    const t = ctx.currentTime;
    const breath =
      0.5 + 0.28 * Math.sin(t * 0.41) + 0.16 * Math.sin(t * 0.173 + 1.3) + 0.06 * Math.sin(t * 1.07 + 4);
    const rush = 1 - Math.exp(-speed / 9);
    const lift = clamp01((height - 1) / 11);
    const force = 0.3 + 0.42 * breath + 1.1 * rush + 0.45 * lift;
    this.glide(this.wind.gain, LEVEL.wind * force * (1 - 0.25 * night));
    this.glide(this.windTone.frequency, 260 + 260 * breath + 900 * rush + 260 * lift);
    this.glide(this.whistle.gain, LEVEL.wind * (0.1 * breath + 0.45 * rush + 0.22 * lift));
    this.glide(this.whistleTone.frequency, 620 + 380 * breath + 700 * rush);
    this.glide(this.crickets.gain, LEVEL.crickets * clamp01((night - 0.35) / 0.65) * (1 - 0.6 * lift));
  }

  footstep(surface: 'stone' | 'grass', side: number, pace: number): void {
    const t = this.ctx.currentTime;
    const force = LEVEL.steps * Math.min(1.5, 0.55 + 0.45 * pace) * between(0.8, 1.1);
    const pan = this.pan(side * 0.16);
    pan.connect(this.out);
    if (surface === 'stone') {
      this.burst(pan, t, { type: 'bandpass', freq: between(1500, 2100), q: 0.9, gain: force * 0.75, attack: 0.002, decay: 0.045 });
      this.burst(pan, t + 0.035, { type: 'bandpass', freq: between(2600, 3400), q: 0.7, gain: force * 0.28, attack: 0.012, decay: 0.07 });
      this.voice(pan, t, [[0, between(120, 138)], [0.07, 72]], force * 0.5, 0.004, 0.09);
    } else {
      this.burst(pan, t, { type: 'bandpass', freq: between(2300, 3300), q: 0.5, gain: force * 0.55, attack: 0.03, decay: 0.13 });
      this.burst(pan, t + 0.06, { type: 'highpass', freq: between(4200, 5400), q: 0.4, gain: force * 0.2, attack: 0.03, decay: 0.11 });
      this.burst(pan, t, { type: 'lowpass', freq: 240, q: 0.4, gain: force * 0.7, attack: 0.008, decay: 0.09 });
    }
  }

  bird(species: Species, pan: number, near: number): void {
    const t = this.ctx.currentTime + 0.03;
    const to = this.pan(pan);
    const air = this.filter('lowpass', 2600 + 5200 * near, 0.2);
    air.connect(to).connect(this.far);
    const g = LEVEL.birds * (0.25 + 0.75 * near) * between(0.8, 1.1);
    const key = between(0.94, 1.07);
    if (species === 'chickadee') {
      this.voice(air, t, [[0, 3720 * key], [0.3, 3640 * key]], g, 0.03, 0.32);
      this.voice(air, t + 0.44, [[0, 3120 * key], [0.36, 3060 * key]], g * 0.9, 0.03, 0.38);
    } else if (species === 'warbler') {
      const notes = Math.floor(between(6, 11));
      for (let i = 0; i < notes; i++) {
        const top = (3900 + 700 * Math.sin(i * 0.9)) * key;
        this.voice(air, t + i * 0.115, [[0, top * 0.82], [0.03, top], [0.075, top * 0.7]], g * (0.45 + (0.55 * i) / notes), 0.012, 0.07);
      }
    } else if (species === 'thrush') {
      const scale = [1, 1.125, 1.25, 1.5, 1.667, 2];
      let at = t;
      for (let i = 0; i < 4 + Math.floor(Math.random() * 3); i++) {
        const f = 1850 * key * scale[Math.floor(Math.random() * scale.length)];
        const long = between(0.1, 0.24);
        this.voice(air, at, [[0, f * 0.97], [long * 0.4, f], [long, f * between(0.88, 1.1)]], g, 0.025, long);
        at += long + between(0.05, 0.16);
      }
    } else if (species === 'finch') {
      for (let i = 0; i < 3; i++) {
        this.voice(air, t + i * 0.19, [[0, 4600 * key], [0.05, 3300 * key], [0.11, 4100 * key]], g * 0.7, 0.01, 0.12);
      }
    } else {
      for (const [at, long, f] of [[0, 0.22, 0.94], [0.34, 0.5, 1.06], [0.98, 0.32, 0.94], [1.4, 0.32, 0.92]]) {
        this.voice(air, t + at, [[0, 520 * key * f], [long * 0.4, 545 * key * f], [long, 512 * key * f]], g * 0.9, 0.07, long);
      }
    }
  }

  whoosh(seconds: number): void {
    const t = this.ctx.currentTime;
    for (const side of [-1, 1]) {
      const src = this.loop(this.noise, t, t + seconds + 0.2, Math.random() * 4);
      const tone = this.filter('bandpass', 180, 0.7);
      tone.frequency.setValueAtTime(180, t);
      tone.frequency.exponentialRampToValueAtTime(760 + side * 90, t + seconds * 0.5);
      tone.frequency.exponentialRampToValueAtTime(160, t + seconds);
      const env = this.gain(0);
      env.gain.setValueCurveAtTime(
        Float32Array.from({ length: 48 }, (_, i) => LEVEL.whoosh * Math.sin((Math.PI * i) / 47) ** 2),
        t,
        seconds,
      );
      const pan = this.pan(side * 0.7);
      pan.pan.setValueAtTime(side * 0.7, t);
      pan.pan.linearRampToValueAtTime(side * 0.15, t + seconds);
      src.connect(tone).connect(env).connect(pan).connect(this.out);
    }
  }

  swell(): void {
    const t = this.ctx.currentTime;
    [146.83, 220, 293.66, 369.99, 440, 659.26].forEach((freq, i) => {
      const pan = this.pan((i % 2 ? 1 : -1) * 0.12 * i);
      pan.connect(this.far);
      const g = LEVEL.swell / (1 + i * 0.35);
      for (const detune of [0.9985, 1.0015]) {
        this.voice(pan, t + i * 0.13, [[0, freq * detune]], g / 2, 1.1 + i * 0.12, 3.6 - i * 0.2);
      }
    });
  }

  private gain(value: number): GainNode {
    const node = this.ctx.createGain();
    node.gain.value = value;
    return node;
  }

  private filter(type: BiquadFilterType, freq: number, q: number): BiquadFilterNode {
    const node = this.ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = freq;
    node.Q.value = q;
    return node;
  }

  private pan(value: number): StereoPannerNode {
    const node = this.ctx.createStereoPanner();
    node.pan.value = value;
    return node;
  }

  private loop(buffer: AudioBuffer, from = this.ctx.currentTime, to?: number, offset = 0): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.start(from, offset);
    if (to !== undefined) src.stop(to);
    return src;
  }

  private glide(param: AudioParam, value: number): void {
    param.setTargetAtTime(value, this.ctx.currentTime, 0.35);
  }

  private envelope(at: number, peak: number, attack: number, decay: number): GainNode {
    const node = this.gain(0);
    node.gain.setValueAtTime(0, at);
    node.gain.linearRampToValueAtTime(peak, at + attack);
    node.gain.setTargetAtTime(0, at + attack, decay / 4);
    return node;
  }

  private voice(
    to: AudioNode,
    at: number,
    pitch: Array<[t: number, hz: number]>,
    peak: number,
    attack: number,
    decay: number,
  ): void {
    const osc = this.ctx.createOscillator();
    pitch.forEach(([dt, hz], i) =>
      i ? osc.frequency.exponentialRampToValueAtTime(hz, at + dt) : osc.frequency.setValueAtTime(hz, at),
    );
    osc.connect(this.envelope(at, peak, attack, decay)).connect(to);
    osc.start(at);
    osc.stop(at + attack + decay * 2);
  }

  private burst(
    to: AudioNode,
    at: number,
    b: { type: BiquadFilterType; freq: number; q: number; gain: number; attack: number; decay: number },
  ): void {
    this.loop(this.noise, at, at + b.attack + b.decay * 2, Math.random() * 5)
      .connect(this.filter(b.type, b.freq, b.q))
      .connect(this.gain(b.freq > 1000 ? 6 : 1.5))
      .connect(this.envelope(at, b.gain, b.attack, b.decay))
      .connect(to);
  }
}
