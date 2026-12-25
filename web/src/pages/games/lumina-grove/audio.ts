// Procedural sound for Lumina Grove. No audio files: breeze, footsteps, glass harp, lantern bloom and shrine fanfare.

/** Major pentatonic on D, spread over three octaves. */
const SCALE = [293.66, 329.63, 369.99, 440, 493.88, 587.33, 659.26, 739.99, 880, 987.77, 1174.66, 1318.51];

export class GroveAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private wet: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private muted: boolean;
  private lastStep = -1;
  private lastChime = 0;

  constructor(muted: boolean) {
    this.muted = muted;
  }

  /** Must run inside a user gesture; browsers keep the context suspended otherwise. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    if (typeof AudioContext === "undefined") return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.7;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 5;
    master.connect(limiter).connect(ctx.destination);
    this.master = master;

    const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = noise;

    const reverb = ctx.createConvolver();
    const tail = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 2.6), ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = tail.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3.2;
    }
    reverb.buffer = tail;
    const wet = ctx.createGain();
    wet.gain.value = 0.34;
    wet.connect(reverb).connect(master);
    this.wet = wet;
    this.startAmbience(ctx, master, noise);
  }

  private startAmbience(ctx: AudioContext, master: GainNode, noise: AudioBuffer): void {
    const breeze = ctx.createBufferSource();
    breeze.buffer = noise;
    breeze.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 420;
    const g = ctx.createGain();
    g.gain.value = 0.035;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const depth = ctx.createGain();
    depth.gain.value = 190;
    lfo.connect(depth).connect(low.frequency);
    const swell = ctx.createOscillator();
    swell.frequency.value = 0.061;
    const swellDepth = ctx.createGain();
    swellDepth.gain.value = 0.016;
    swell.connect(swellDepth).connect(g.gain);
    breeze.connect(low).connect(g).connect(master);
    breeze.start();
    lfo.start();
    swell.start();

    // Two detuned low fifths breathe under everything.
    for (const [f, v] of [[146.83, 0.012], [220, 0.008], [147.4, 0.01]] as const) {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const og = ctx.createGain();
      og.gain.value = v;
      o.connect(og).connect(master);
      o.start();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(muted ? 0 : 0.7, this.ctx.currentTime, 0.04);
  }

  private get live(): boolean {
    return this.ctx !== null && !this.muted && this.ctx.state === "running";
  }

  /** Struck-glass voice: pure fundamental with slightly stretched partials. */
  private glass(freq: number, at: number, gain: number, decay: number): void {
    const { ctx, master, wet } = this;
    if (!ctx || !master || !wet) return;
    for (const [ratio, level, life] of [[1, 1, 1], [2.01, 0.32, 0.6], [3.98, 0.13, 0.32], [6.1, 0.05, 0.18]] as const) {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = freq * ratio;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(gain * level, at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, at + decay * life);
      o.connect(g);
      g.connect(master);
      g.connect(wet);
      o.start(at);
      o.stop(at + decay * life + 0.05);
    }
  }

  /** Every 7.5 degrees rings the next harp string. A held alignment adds a clear fifth. */
  turn(angle: number, aligned: boolean): void {
    const step = Math.round((angle * 24) / Math.PI);
    if (!this.live || !this.ctx) {
      this.lastStep = step;
      return;
    }
    const now = this.ctx.currentTime;
    if (aligned) {
      this.glass(880, now, 0.1, 1.5);
      this.glass(1318.51, now + 0.05, 0.075, 1.7);
      this.lastStep = step;
      return;
    }
    if (step === this.lastStep || now - this.lastChime < 0.05) return;
    this.lastStep = step;
    this.lastChime = now;
    // Up and back down, so a full turn never jumps octaves.
    const span = SCALE.length * 2 - 2;
    const k = ((step % span) + span) % span;
    this.glass(SCALE[k < SCALE.length ? k : span - k], now, 0.05, 0.9);
  }

  step(): void {
    const { ctx, master, noise } = this;
    if (!this.live || !ctx || !master || !noise) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 520 + Math.random() * 360;
    f.Q.value = 1.3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.055, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    src.connect(f).connect(g).connect(master);
    src.start(now, Math.random() * 2, 0.1);
  }

  select(): void {
    if (this.live && this.ctx) this.glass(587.33, this.ctx.currentTime, 0.045, 0.6);
  }

  ignite(index: number): void {
    if (!this.live || !this.ctx) return;
    const now = this.ctx.currentTime;
    const root = [293.66, 329.63, 440][index % 3];
    [1, 1.25, 1.5, 2, 2.5, 3].forEach((r, i) => this.glass(root * r, now + i * 0.055, 0.075 - i * 0.007, 2.2));
  }

  fanfare(): void {
    if (!this.live || !this.ctx) return;
    const now = this.ctx.currentTime + 0.25;
    [0, 2, 3, 5, 7, 8, 10].forEach((n, i) => this.glass(SCALE[n], now + i * 0.115, 0.1, 1.8));
    [293.66, 440, 587.33, 739.99, 880].forEach((f) => this.glass(f, now + 0.95, 0.075, 3.6));
  }

  dispose(): void {
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.wet = null;
    if (ctx && ctx.state !== "closed") void ctx.close();
  }
}
