// The bell instrument. Partials sit at exact whole-number multiples of each pitch, so the beating a
// player hears between two bells is the real interference the filaments draw.

import { createSeededRng } from "../shared3d/studio3d";
import { BELL_PARTIALS } from "./acoustics";

interface Voice {
  readonly out: GainNode;
  readonly sources: AudioScheduledSourceNode[];
}

const MASTER = 0.62;

export class SonoraAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private dry: GainNode | null = null;
  private wet: GainNode | null = null;
  private readonly voices = new Map<string, Voice>();
  private pads: Voice[] = [];
  private ambience: AudioScheduledSourceNode[] = [];
  private muted: boolean;
  private disposed = false;

  constructor(muted: boolean) {
    this.muted = muted;
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  /** Browsers only start audio from a gesture, so every input path calls this. */
  unlock(): void {
    if (this.disposed) return;
    if (!this.ctx) this.build();
    if (this.ctx?.state !== "running" && !document.hidden) void this.ctx?.resume().catch(() => undefined);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(muted ? 0 : MASTER, this.ctx.currentTime, 0.06);
  }

  /** Strike a bell. Striking the same bell again damps its previous note, as a hand on the rim would. */
  strike(id: string, hz: number, velocity: number, pan: number): void {
    const { ctx, dry, wet } = this;
    if (!ctx || !dry || !wet || ctx.state !== "running") return;
    this.damp(id, 0.09);
    const t = ctx.currentTime + 0.004;
    const out = ctx.createGain();
    out.gain.value = 1;
    const place = ctx.createStereoPanner();
    place.pan.value = pan;
    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.Q.value = 0.3;
    // Harder strikes are brighter, and every bell darkens as it rings.
    tone.frequency.setValueAtTime(Math.min(9000, hz * (5 + velocity * 9)), t);
    tone.frequency.exponentialRampToValueAtTime(Math.max(700, hz * 3), t + 2.4);
    tone.connect(out).connect(place);
    place.connect(dry);
    place.connect(wet);

    const sources: AudioScheduledSourceNode[] = [];
    // Equal strikes sound quieter down low, so lean on the bass a little.
    const level = velocity * 0.2 * Math.min(1.35, (330 / hz) ** 0.3);
    const body = 5.4 * Math.min(1.25, (300 / hz) ** 0.35);
    let end = t;
    BELL_PARTIALS.forEach((amp, i) => {
      const n = i + 1;
      if (hz * n > 12000) return;
      const osc = ctx.createOscillator();
      osc.frequency.value = hz * n;
      const env = ctx.createGain();
      const decay = body / n ** 0.75;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(level * amp, t + 0.006 + i * 0.001);
      env.gain.exponentialRampToValueAtTime(level * amp * 0.34, t + decay * 0.22);
      env.gain.exponentialRampToValueAtTime(0.00008, t + decay);
      osc.connect(env).connect(tone);
      osc.start(t);
      osc.stop(t + decay + 0.05);
      end = Math.max(end, t + decay);
      sources.push(osc);
    });

    // Marimba bar: a quick inharmonic knock two octaves up, gone before it can colour the interval.
    const bar = ctx.createOscillator();
    bar.type = "triangle";
    bar.frequency.setValueAtTime(hz * 4.02, t);
    const barEnv = ctx.createGain();
    barEnv.gain.setValueAtTime(level * 0.5, t);
    barEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    bar.connect(barEnv).connect(tone);
    bar.start(t);
    bar.stop(t + 0.15);
    const mallet = ctx.createOscillator();
    mallet.frequency.setValueAtTime(190, t);
    mallet.frequency.exponentialRampToValueAtTime(78, t + 0.06);
    const malletEnv = ctx.createGain();
    malletEnv.gain.setValueAtTime(level * 0.55, t);
    malletEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
    mallet.connect(malletEnv).connect(place);
    mallet.start(t);
    mallet.stop(t + 0.09);
    sources.push(bar, mallet);

    const voice: Voice = { out, sources };
    this.voices.set(id, voice);
    const lastSource = sources.reduce((a, b) => (a === bar || a === mallet ? b : a));
    lastSource.onended = () => {
      if (this.voices.get(id) === voice && ctx.currentTime >= end - 1) this.voices.delete(id);
      place.disconnect();
    };
  }

  /** A choir pad that blooms under a solved harmony. */
  swell(freqs: readonly number[], seconds: number): void {
    const { ctx, dry, wet } = this;
    if (!ctx || !dry || !wet || ctx.state !== "running") return;
    const t = ctx.currentTime + 0.05;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.6 / Math.sqrt(Math.max(1, freqs.length)), t + 1.3);
    out.gain.setValueAtTime(0.6 / Math.sqrt(Math.max(1, freqs.length)), t + seconds * 0.55);
    out.gain.linearRampToValueAtTime(0, t + seconds);
    out.connect(dry);
    out.connect(wet);
    const sources: AudioScheduledSourceNode[] = [];
    for (const hz of freqs) {
      const saw = ctx.createOscillator();
      saw.type = "sawtooth";
      saw.frequency.value = hz;
      // Two vowel formants turn a plain sawtooth into an open "ah".
      for (const [centre, q, gain] of [[620, 5, 0.075], [1080, 7, 0.04]] as const) {
        const formant = ctx.createBiquadFilter();
        formant.type = "bandpass";
        formant.frequency.value = centre;
        formant.Q.value = q;
        const g = ctx.createGain();
        g.gain.value = gain;
        saw.connect(formant).connect(g).connect(out);
      }
      const sine = ctx.createOscillator();
      sine.frequency.value = hz;
      const sg = ctx.createGain();
      sg.gain.value = 0.075;
      sine.connect(sg).connect(out);
      for (const o of [saw, sine]) {
        o.start(t);
        o.stop(t + seconds + 0.1);
        sources.push(o);
      }
    }
    const pad: Voice = { out, sources };
    this.pads.push(pad);
    const first = sources[0];
    if (first) first.onended = () => {
      out.disconnect();
      this.pads = this.pads.filter((p) => p !== pad);
    };
  }

  /** The end of a bell's pitch ladder: a soft wooden stop. */
  thud(): void {
    const { ctx, dry } = this;
    if (!ctx || !dry || ctx.state !== "running") return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(130, t);
    osc.frequency.exponentialRampToValueAtTime(58, t + 0.09);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.16, t);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    osc.connect(env).connect(dry);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  /** Let everything that is sounding fade, used when the chamber changes. */
  release(): void {
    for (const id of [...this.voices.keys()]) this.damp(id, 0.5);
    const { ctx } = this;
    if (!ctx) return;
    for (const pad of this.pads) {
      pad.out.gain.cancelScheduledValues(ctx.currentTime);
      pad.out.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
    }
  }

  dispose(): void {
    this.disposed = true;
    document.removeEventListener("visibilitychange", this.onVisibility);
    for (const s of this.ambience) s.stop();
    this.ambience = [];
    this.voices.clear();
    this.pads = [];
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }

  private damp(id: string, tau: number): void {
    const voice = this.voices.get(id);
    if (!voice || !this.ctx) return;
    this.voices.delete(id);
    const t = this.ctx.currentTime;
    voice.out.gain.setTargetAtTime(0, t, tau);
    for (const s of voice.sources) s.stop(t + tau * 7);
  }

  private readonly onVisibility = () => {
    if (!this.ctx) return;
    void (document.hidden ? this.ctx.suspend() : this.ctx.resume()).catch(() => undefined);
  };

  private build(): void {
    let ctx: AudioContext;
    try {
      ctx = new AudioContext({ latencyHint: "interactive" });
    } catch {
      // No audio device or blocked by policy: the game stays playable by sight.
      return;
    }
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : MASTER;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -13;
    limiter.ratio.value = 5;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.22;
    master.connect(limiter).connect(ctx.destination);
    this.master = master;

    const dry = ctx.createGain();
    dry.gain.value = 0.82;
    dry.connect(master);
    this.dry = dry;

    // Chorus, echo and reverb touch only the wet path, which keeps the direct pitches beat-free.
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.wet = wet;
    const chorusOut = ctx.createGain();
    for (const [base, rate, pan] of [[0.019, 0.23, -0.8], [0.027, 0.31, 0.8]] as const) {
      const delay = ctx.createDelay(0.1);
      delay.delayTime.value = base;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const depth = ctx.createGain();
      depth.gain.value = 0.0021;
      lfo.connect(depth).connect(delay.delayTime);
      lfo.start();
      this.ambience.push(lfo);
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      wet.connect(delay).connect(p).connect(chorusOut);
    }

    const reverb = ctx.createConvolver();
    reverb.buffer = this.cathedral(ctx, 4.2);
    const reverbGain = ctx.createGain();
    reverbGain.gain.value = 0.95;
    chorusOut.connect(reverb).connect(reverbGain).connect(master);

    const left = ctx.createDelay(1.5);
    const right = ctx.createDelay(1.5);
    left.delayTime.value = 0.37;
    right.delayTime.value = 0.53;
    const murk = ctx.createBiquadFilter();
    murk.type = "lowpass";
    murk.frequency.value = 1500;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.34;
    const pl = ctx.createStereoPanner();
    pl.pan.value = -0.65;
    const pr = ctx.createStereoPanner();
    pr.pan.value = 0.65;
    const echo = ctx.createGain();
    echo.gain.value = 0.24;
    chorusOut.connect(murk).connect(left);
    left.connect(right).connect(feedback).connect(left);
    left.connect(pl).connect(echo);
    right.connect(pr).connect(echo);
    echo.connect(master);
    echo.connect(reverb);

    this.buildAmbience(ctx, master);
  }

  /** Impulse response of a large flooded nave: dense, late, and darker the longer it lasts. */
  private cathedral(ctx: AudioContext, seconds: number): AudioBuffer {
    const rng = createSeededRng(2718);
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const onset = Math.min(1, i / (ctx.sampleRate * 0.028));
        const colour = 0.42 * (1 - t) ** 2 + 0.035;
        low += ((rng() * 2 - 1) - low) * colour;
        data[i] = low * onset * Math.exp(-5.6 * t) * 1.6;
      }
    }
    return buffer;
  }

  private buildAmbience(ctx: AudioContext, master: GainNode): void {
    const rng = createSeededRng(3141);
    const length = ctx.sampleRate * 8;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    const seam = ctx.sampleRate;
    for (let ch = 0; ch < 2; ch++) {
      const raw = new Float32Array(length + seam);
      let brown = 0;
      for (let i = 0; i < raw.length; i++) {
        brown = (brown + 0.02 * (rng() * 2 - 1)) / 1.02;
        raw[i] = brown * 3.2;
      }
      const data = buffer.getChannelData(ch);
      // Cross-fade the tail into the head so the loop has no click.
      for (let i = 0; i < length; i++) {
        const k = i < seam ? i / seam : 1;
        data[i] = (raw[i] ?? 0) * Math.sqrt(k) + (i < seam ? (raw[length + i] ?? 0) * Math.sqrt(1 - k) : 0);
      }
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 310;
    const swell = ctx.createOscillator();
    swell.frequency.value = 0.07;
    const depth = ctx.createGain();
    depth.gain.value = 130;
    swell.connect(depth).connect(filter.frequency);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.17, ctx.currentTime + 4);
    source.connect(filter).connect(gain).connect(master);
    source.start();
    swell.start();
    this.ambience.push(source, swell);
  }
}
