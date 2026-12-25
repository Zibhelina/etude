// Synthesised sound for Aether Drift: an airspeed-driven wind bed, a thermal shimmer, a vortex whoosh and ring bells.

export interface FlightSound {
  airspeed: number;
  thermal: number;
  curl: number;
  mist: number;
  tuck: number;
}

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);
/** D major pentatonic with the added ninth, climbing as a combo grows. */
const COMBO_SCALE = [62, 66, 69, 71, 74, 76, 78, 81, 83, 86, 88, 90];

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  echo: DelayNode;
  windTone: BiquadFilterNode;
  windGain: GainNode;
  airTone: BiquadFilterNode;
  airGain: GainNode;
  thermalGain: GainNode;
  curlTone: BiquadFilterNode;
  curlGain: GainNode;
}

export class AetherAudio {
  private graph: Graph | null = null;
  private muted = false;

  /** Call from a user gesture; browsers keep audio suspended until then. */
  unlock(): void {
    if (typeof AudioContext === "undefined") return;
    this.graph ??= this.build(new AudioContext());
    if (this.graph.ctx.state === "suspended") void this.graph.ctx.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    const g = this.graph;
    if (g) g.master.gain.setTargetAtTime(muted ? 0 : 0.8, g.ctx.currentTime, 0.05);
  }

  /** Fades the wind bed while a menu is open. */
  hush(): void {
    this.update({ airspeed: 0, thermal: 0, curl: 0, mist: 0, tuck: 0 });
  }

  suspend(): void {
    if (this.graph?.ctx.state === "running") void this.graph.ctx.suspend();
  }

  resume(): void {
    if (this.graph?.ctx.state === "suspended") void this.graph.ctx.resume();
  }

  private build(ctx: AudioContext): Graph {
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.8;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 5;
    master.connect(limiter).connect(ctx.destination);

    // A soft feedback echo gives the bells some sky to ring in.
    const echo = ctx.createDelay(1);
    echo.delayTime.value = 0.31;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.36;
    const dull = ctx.createBiquadFilter();
    dull.type = "lowpass";
    dull.frequency.value = 2600;
    echo.connect(dull).connect(feedback).connect(echo);
    dull.connect(master);

    const noise = ctx.createBufferSource();
    noise.buffer = this.pinkNoise(ctx, 6);
    noise.loop = true;
    const filtered = (type: BiquadFilterType, frequency: number, q: number): [BiquadFilterNode, GainNode] => {
      const tone = ctx.createBiquadFilter();
      tone.type = type;
      tone.frequency.value = frequency;
      tone.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      noise.connect(tone).connect(gain).connect(master);
      return [tone, gain];
    };
    const [windTone, windGain] = filtered("lowpass", 300, 0.4);
    const [airTone, airGain] = filtered("bandpass", 1600, 0.8);
    const [curlTone, curlGain] = filtered("bandpass", 620, 5);
    noise.start();

    const thermalGain = ctx.createGain();
    thermalGain.gain.value = 0;
    thermalGain.connect(master);
    thermalGain.connect(echo);
    [50, 57, 62, 66, 73].forEach((note, k) => {
      const osc = ctx.createOscillator();
      osc.type = k < 2 ? "triangle" : "sine";
      osc.frequency.value = midi(note);
      osc.detune.value = (k - 2) * 4;
      const level = ctx.createGain();
      level.gain.value = 0.05 / (1 + k * 0.35);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.35 + k * 0.23;
      const depth = ctx.createGain();
      depth.gain.value = level.gain.value * 0.6;
      lfo.connect(depth).connect(level.gain);
      osc.connect(level).connect(thermalGain);
      osc.start();
      lfo.start();
    });
    return { ctx, master, echo, windTone, windGain, airTone, airGain, thermalGain, curlTone, curlGain };
  }

  /** Paul Kellet's filter: white noise shaped to -3 dB per octave. The tail is folded in so the loop has no click. */
  private pinkNoise(ctx: AudioContext, seconds: number): AudioBuffer {
    const fade = Math.floor(ctx.sampleRate * 0.25);
    const n = Math.floor(ctx.sampleRate * seconds);
    const raw = new Float32Array(n + fade);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < raw.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      raw[i] = (b0 + b1 + b2 + w * 0.1848) * 0.16;
    }
    const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
    const out = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const t = i / fade;
      out[i] = t < 1 ? raw[i] * Math.sqrt(t) + raw[n + i] * Math.sqrt(1 - t) : raw[i];
    }
    return buffer;
  }

  update(s: FlightSound): void {
    const g = this.graph;
    if (!g) return;
    const t = g.ctx.currentTime;
    const v = Math.min(1.3, Math.max(0, (s.airspeed - 8) / 40));
    const slow = 0.12;
    g.windTone.frequency.setTargetAtTime(170 + 1500 * v * v, t, slow);
    g.windGain.gain.setTargetAtTime(0.08 * Math.min(1, v * 4) + 0.5 * v * v, t, slow);
    g.airTone.frequency.setTargetAtTime(1100 + 2600 * v + s.mist * 1500, t, slow);
    g.airGain.gain.setTargetAtTime(0.13 * v * v * (1 + s.tuck * 0.8) + s.mist * 0.12, t, slow);
    g.thermalGain.gain.setTargetAtTime(Math.min(1, s.thermal * 1.2), t, 0.35);
    g.curlTone.frequency.setTargetAtTime(420 + 620 * s.curl + 160 * Math.sin(t * 5), t, 0.08);
    g.curlGain.gain.setTargetAtTime(s.curl * 0.55, t, 0.15);
  }

  private bell(note: number, delay: number, level: number, length: number): void {
    const g = this.graph;
    if (!g || this.muted) return;
    const t = g.ctx.currentTime + delay;
    for (const [ratio, amount, decay] of [[1, 1, 1], [2.001, 0.42, 0.6], [3.01, 0.2, 0.36], [5.42, 0.09, 0.16]]) {
      const osc = g.ctx.createOscillator();
      osc.frequency.value = midi(note) * ratio;
      const env = g.ctx.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(level * amount, t + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, t + length * decay);
      osc.connect(env);
      env.connect(g.master);
      env.connect(g.echo);
      osc.start(t);
      osc.stop(t + length * decay + 0.05);
      osc.onended = () => env.disconnect();
    }
  }

  ring(combo: number): void {
    const step = Math.min(combo - 1, COMBO_SCALE.length - 4);
    for (const [k, up] of [0, 2, 3].entries()) this.bell(COMBO_SCALE[Math.max(0, step) + up], k * 0.055, 0.16, 1.5);
  }

  miss(): void {
    this.bell(57, 0, 0.07, 0.6);
  }

  bump(): void {
    const g = this.graph;
    if (!g || this.muted) return;
    const t = g.ctx.currentTime;
    const osc = g.ctx.createOscillator();
    osc.frequency.setValueAtTime(130, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.2);
    const env = g.ctx.createGain();
    env.gain.setValueAtTime(0.3, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    osc.connect(env).connect(g.master);
    osc.start(t);
    osc.stop(t + 0.3);
    osc.onended = () => env.disconnect();
  }

  /** Dmaj9, rolled from the bass upwards. */
  finish(): void {
    [38, 50, 57, 62, 66, 69, 73, 76, 81, 85].forEach((note, k) => this.bell(note, k * 0.085, k < 2 ? 0.2 : 0.13, 3.8));
  }

  dispose(): void {
    const g = this.graph;
    this.graph = null;
    if (g) void g.ctx.close();
  }
}
