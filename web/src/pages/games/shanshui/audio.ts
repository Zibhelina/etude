// Sound for Shanshui: spoken Mandarin from the voice sprite over a synthesised valley, guzheng, jade, bronze and bamboo.

import { AWAKENING_KEYS, type AudioEvent, type ToneId } from "./types.ts";
import { SHANSHUI_VOICE_MAP, type VoiceClip } from "./voice-map.ts";

const MASTER_LEVEL = 0.92;
const SFX_LEVEL = 0.48;
const SFX_DUCK = 0.16;
const VOICE_LEVEL = 1.22;
const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);
const clamp01 = (v: number) => (v > 0 ? Math.min(1, v) : 0);

/** D major pentatonic from D4 to F#5. */
const GUZHENG = [62, 64, 66, 69, 71, 74, 76, 78];
const JADE = [74, 76, 78, 81, 83, 86, 88, 90];
const WIND_CHIMES = [86, 88, 90, 93, 95, 98, 100];
const WOODEN_FISH = { "stroke-miss": 430, "tone-miss": 390, "forge-miss": 350 };
const CLEAR_PHRASE = [62, 66, 69, 71, 69, 74, 76, 78, 81];

/** Rising figures whose register follows the tone: high for 1, climbing for 2, low for 3, wide for 4, light for 5. */
const TONE_CHIMES: Record<ToneId, readonly number[]> = {
  1: [81, 86, 90], 2: [74, 78, 81, 86], 3: [62, 69, 74], 4: [69, 78, 86], 5: [76, 81],
};

/** Pitch targets are [position in 0..1, Hz], joined smoothly on a logarithmic scale. */
const CONTOURS: Record<ToneId, { seconds: number; keys: readonly (readonly [number, number])[] }> = {
  1: { seconds: 0.42, keys: [[0, 440], [1, 440]] },
  2: { seconds: 0.44, keys: [[0, 305], [1, 465]] },
  3: { seconds: 0.56, keys: [[0, 275], [0.45, 200], [1, 345]] },
  4: { seconds: 0.34, keys: [[0, 495], [1, 230]] },
  5: { seconds: 0.16, keys: [[0, 340], [1, 340]] },
};

/** Each partial is [frequency ratio, level, decay relative to the whole note]. */
type Partials = readonly (readonly [number, number, number])[];
const JADE_PARTIALS: Partials = [[1, 1, 1], [2.003, 0.3, 0.6], [3.01, 0.16, 0.34], [5.43, 0.07, 0.15]];
const BELL_PARTIALS: Partials = [[1, 1, 1], [1.004, 0.55, 0.95], [2, 0.6, 0.72], [2.76, 0.42, 0.5], [4.07, 0.24, 0.3]];
const GONG_PARTIALS: Partials = [[1, 1, 1], [1.007, 0.7, 0.95], [1.48, 0.5, 0.8], [2.09, 0.42, 0.65], [2.76, 0.28, 0.5], [3.71, 0.16, 0.4]];

interface Graph extends Record<"master" | "sfx" | "hall" | "ambience" | "waterGain" | "windGain" | "rainGain", GainNode> {
  ctx: AudioContext;
  noise: AudioBuffer;
  flute: PeriodicWave;
  strings: Map<number, AudioBuffer>;
  windTone: BiquadFilterNode;
}

export class ShanshuiAudio {
  private graph: Graph | null = null;
  private muted = false;
  private speechEnabled = true;
  private disposed = false;
  private utterance: SpeechSynthesisUtterance | null = null;
  private contourGate: GainNode | null = null;
  private voiceSpriteUrl: string | undefined;
  private voiceBuffer: AudioBuffer | null = null;
  private voiceLoading: Promise<AudioBuffer | null> | null = null;
  private voiceSource: AudioBufferSourceNode | null = null;
  private voiceGain: GainNode | null = null;
  /** Changes whenever the current word is replaced or silenced, so a word still loading knows it is out of date. */
  private ticket = 0;
  /** Sounds asked for while the context was suspended, in order. */
  private waiting: ((g: Graph) => void)[] = [];
  private resuming = false;
  /** The latest ambience, or null while the valley is hushed. */
  private valley: { wind: number; rain: number } | null = null;

  /** Without a sprite, words fall back to speech synthesis and the bamboo flute. */
  constructor(voiceSpriteUrl?: string) {
    this.voiceSpriteUrl = voiceSpriteUrl;
  }

  setVoiceSpriteUrl(url: string): void {
    if (url === this.voiceSpriteUrl) return;
    this.voiceSpriteUrl = url;
    this.voiceBuffer = this.voiceLoading = null;
    if (this.graph) void this.loadVoice(this.graph);
  }

  /** Call from a user gesture; browsers keep audio suspended until then. */
  unlock(): void {
    const g = this.ensureGraph();
    if (!g) return;
    this.resume(g);
    void this.loadVoice(g);
    // Strings are rendered, and the lazily loaded voice list requested, before play needs them.
    for (const note of GUZHENG) this.guzhengString(g, note);
    this.chineseVoice();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.waiting = [];
    this.stopVoice();
    this.graph?.master.gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL, this.graph.ctx.currentTime, 0.05);
  }

  setSpeechEnabled(enabled: boolean): void {
    this.speechEnabled = enabled;
    if (!enabled) this.stopVoice();
  }

  /** Stops the voice and fades the valley while paused or in a menu; the next `updateAmbience` brings the valley back. */
  hush(): void {
    this.valley = null;
    this.graph?.ambience.gain.setTargetAtTime(0, this.graph.ctx.currentTime, 0.25);
    this.stopVoice();
  }

  /** Follows the `wind` and `rain` intensities of the world awakening, both in 0..1. */
  updateAmbience(wind: number, rain: number): void {
    this.valley = { wind: clamp01(wind), rain: clamp01(rain) };
    const g = this.ensureGraph();
    if (g?.ctx.state === "running") this.applyValley(g);
    // This runs several times a second, so one request at a time is enough; gestures always ask again.
    else if (g && !this.resuming) this.resume(g);
  }

  playEvent(ev: AudioEvent): void {
    if (!this.muted) this.withRunning((g) => this.perform(g, ev));
  }

  private perform(g: Graph, ev: AudioEvent): void {
    switch (ev.kind) {
      case "stroke-ok":
        return this.pluck(g, GUZHENG[Math.max(0, ev.strokeIndex) % GUZHENG.length], 0, 0.36);
      case "stroke-miss":
      case "forge-miss":
      case "tone-miss":
        return this.woodenFish(g, WOODEN_FISH[ev.kind]);
      case "forge-pick":
        return this.jade(g, JADE[Math.min(Math.max(0, ev.step), JADE.length - 1)], 0, 0.18, 1.2);
      case "forge-complete":
        // Two notes a fifth apart, each doubled a few cents wide so the chord shimmers.
        for (const [k, note] of [81, 88].entries()) {
          this.jade(g, note, k * 0.07, 0.17, 2.1);
          this.jade(g, note + 0.06, k * 0.07 + 0.02, 0.1, 2.1);
        }
        break;
      case "char-complete": {
        this.templeBell(g, 0, 0.18, 3.2);
        const notes = GUZHENG.slice(0, 4 + Math.min(4, Math.max(0, ev.combo)));
        return notes.forEach((note, k) => this.pluck(g, note, 0.12 + k * 0.075, 0.16 + k * 0.008));
      }
      case "tone-ok":
        return TONE_CHIMES[ev.tone].forEach((note, k) => this.jade(g, note, k * 0.085, 0.16, 1.2));
      case "world-awaken": {
        this.strike(g, 73.4, GONG_PARTIALS, 0, 0.24, 4.8, 0.4);
        // Each element starts the cascade at its own place in the chimes.
        const first = AWAKENING_KEYS.indexOf(ev.element);
        for (let k = 0; k < 9; k++) {
          const note = WIND_CHIMES[(first + k * 3) % WIND_CHIMES.length];
          this.jade(g, note, 0.35 + k * 0.11 + Math.random() * 0.05, 0.045 * (1 - k * 0.06), 1.3);
        }
        break;
      }
      case "chapter-clear": {
        const stars = Math.min(3, Math.max(0, Math.round(ev.stars)));
        const phrase = CLEAR_PHRASE.slice(0, 3 + stars * 2);
        phrase.forEach((note, k) => this.pluck(g, note, k * 0.15, 0.2));
        const end = phrase.length * 0.15;
        for (const note of [62, 69, 74, 78]) this.pluck(g, note, end + (note - 62) * 0.003, 0.12);
        for (let k = 0; k < Math.max(1, stars); k++) this.templeBell(g, end + k * 0.55, 0.16 + stars * 0.025, 3 + stars);
        break;
      }
      case "ui-tap":
        this.tone(g, 1180, 0, 0.06, 0.045, 0.72);
        return this.burst(g, 2100, 3, 0.08, 0.025);
    }
  }

  /** Plays the pitch shape of a Mandarin tone on a bamboo flute, so tones stay audible without a Chinese voice. */
  playToneContour(tone: ToneId): void {
    this.speakMandarin("", tone, { contourOnly: true });
  }

  /** Plays the recorded word when the sprite has it; otherwise the system voice, if it is Chinese, with the flute. */
  speakMandarin(text: string, tone: ToneId, opts?: { contourOnly?: boolean }): void {
    if (this.muted) return;
    this.stopVoice();
    const ticket = this.ticket;
    const spoken = this.speechEnabled && !opts?.contourOnly;
    const clip = spoken && this.voiceSpriteUrl ? SHANSHUI_VOICE_MAP[text] : undefined;
    const g = clip ? this.ensureGraph() : null;
    if (!clip || !g) return this.speakWithoutClip(text, tone, spoken);
    this.resume(g);
    void this.loadVoice(g).then((buffer) => {
      if (ticket !== this.ticket) return;
      if (buffer) this.withRunning(() => ticket === this.ticket && this.playClip(g, buffer, clip));
      else this.speakWithoutClip(text, tone, spoken);
    });
  }

  dispose(): void {
    this.disposed = true;
    this.stopVoice();
    void this.graph?.ctx.close();
    this.graph = null;
  }

  private ensureGraph(): Graph | null {
    if (this.disposed || typeof AudioContext === "undefined") return this.graph;
    return (this.graph ??= this.build(new AudioContext()));
  }

  /** Runs now, or as soon as a suspended context starts, so the first click or key press is never lost. */
  private withRunning(play: (g: Graph) => void): void {
    const g = this.ensureGraph();
    if (!g) return;
    this.waiting.push(play);
    if (g.ctx.state === "running") this.flush(g);
    else this.resume(g);
  }

  private resume(g: Graph): void {
    if (g.ctx.state === "running") return;
    this.resuming = true;
    const settled = () => {
      this.resuming = false;
      if (this.graph === g && g.ctx.state === "running") this.flush(g);
    };
    // A refusal means there was no gesture yet: the queue stays, and the next gesture asks again.
    g.ctx.resume().then(settled, settled);
  }

  private flush(g: Graph): void {
    this.applyValley(g);
    for (const play of this.waiting.splice(0)) play(g);
  }

  private applyValley(g: Graph): void {
    if (!this.valley) return;
    const { wind, rain } = this.valley;
    const t = g.ctx.currentTime;
    g.ambience.gain.setTargetAtTime(1, t, 0.5);
    g.waterGain.gain.setTargetAtTime(0.055 + 0.025 * rain, t, 0.8);
    g.windTone.frequency.setTargetAtTime(300 + 360 * wind, t, 0.8);
    g.windGain.gain.setTargetAtTime(0.045 + 0.1 * wind, t, 0.8);
    g.rainGain.gain.setTargetAtTime(0.2 * rain, t, 0.6);
  }

  /** Fetches and decodes the sprite once. A failure resolves to null and is forgotten, so a later word can try again. */
  private loadVoice(g: Graph): Promise<AudioBuffer | null> {
    const url = this.voiceSpriteUrl;
    if (!url || this.voiceBuffer) return Promise.resolve(this.voiceBuffer);
    if (this.voiceLoading) return this.voiceLoading;
    const loading: Promise<AudioBuffer | null> = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => g.ctx.decodeAudioData(data))
      .catch((error: unknown) => {
        if (this.graph === g) console.warn("Shanshui could not load its voice recordings", error);
        return null;
      })
      .then((buffer) => {
        if (this.voiceLoading !== loading) return buffer;
        this.voiceLoading = null;
        return (this.voiceBuffer = buffer);
      });
    return (this.voiceLoading = loading);
  }

  private playClip(g: Graph, buffer: AudioBuffer, clip: VoiceClip): void {
    const t = g.ctx.currentTime;
    const seconds = clip[1] + 0.04;
    // Duck effects and their reverb tail while the word is spoken so chimes never mask the voice.
    g.sfx.gain.cancelScheduledValues(t);
    g.sfx.gain.setTargetAtTime(SFX_DUCK, t, 0.012);
    g.sfx.gain.setTargetAtTime(SFX_LEVEL, t + seconds + 0.05, 0.14);
    const source = new AudioBufferSourceNode(g.ctx, { buffer });
    const fade = new GainNode(g.ctx, { gain: 1 });
    fade.gain.setValueAtTime(1, t + seconds - 0.018);
    fade.gain.linearRampToValueAtTime(0, t + seconds);
    const gain = new GainNode(g.ctx, { gain: VOICE_LEVEL });
    source.connect(fade).connect(gain).connect(g.master);
    source.onended = () => gain.disconnect();
    source.start(t, clip[0], seconds);
    this.voiceSource = source;
    this.voiceGain = gain;
  }

  private speakWithoutClip(text: string, tone: ToneId, spoken: boolean): void {
    const level = spoken && this.say(text) ? 0.13 : 0.34;
    const ticket = this.ticket;
    this.withRunning((g) => ticket === this.ticket && this.contour(g, tone, level));
  }

  /** Silences the current word, whether it is recorded, still loading, spoken by the system or played on the flute. */
  private stopVoice(): void {
    this.ticket++;
    // Only speech this game started, so read-aloud elsewhere in the app is left alone.
    if (this.utterance) globalThis.speechSynthesis.cancel();
    this.utterance = null;
    const now = this.graph?.ctx.currentTime ?? 0;
    // A few milliseconds of fade before the stop keep the cut from clicking.
    this.voiceGain?.gain.setTargetAtTime(0, now, 0.004);
    this.voiceSource?.stop(now + 0.03);
    this.contourGate?.gain.setTargetAtTime(0, now, 0.012);
    if (this.graph) {
      this.graph.sfx.gain.cancelScheduledValues(now);
      this.graph.sfx.gain.setTargetAtTime(SFX_LEVEL, now, 0.08);
    }
    this.voiceSource = this.voiceGain = null;
  }

  private build(ctx: AudioContext): Graph {
    const master = new GainNode(ctx, { gain: this.muted ? 0 : MASTER_LEVEL });
    master.connect(new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 5 })).connect(ctx.destination);
    const sfx = new GainNode(ctx, { gain: SFX_LEVEL });
    sfx.connect(master);
    const noise = this.whiteNoise(ctx, 6);
    const ambience = new GainNode(ctx, { gain: 0 });
    ambience.connect(master);
    const bed = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true });
    const layer = (source: AudioNode, type: BiquadFilterType, frequency: number, q: number): [BiquadFilterNode, GainNode] => {
      const tone = new BiquadFilterNode(ctx, { type, frequency, Q: q });
      const gain = new GainNode(ctx, { gain: 0 });
      source.connect(tone).connect(gain).connect(ambience);
      return [tone, gain];
    };
    const [waterTone, waterGain] = layer(bed, "bandpass", 380, 0.9);
    const [windTone, windGain] = layer(bed, "bandpass", 300, 0.6);
    const drops = new AudioBufferSourceNode(ctx, { buffer: this.rainPatter(ctx, 5), loop: true });
    const [, rainGain] = layer(drops, "highpass", 900, 0.5);
    // Slow, unrelated drifts keep the stream and the breeze from sounding like a loop.
    this.drift(ctx, 0.23, 90, waterTone.frequency);
    this.drift(ctx, 0.09, 90, windTone.frequency);
    bed.start();
    drops.start();
    const flute = ctx.createPeriodicWave(new Float32Array(7), new Float32Array([0, 1, 0.42, 0.24, 0.1, 0.06, 0.03]));
    return { ctx, master, sfx, hall: this.templeHall(ctx, sfx), noise, flute, strings: new Map(), ambience, waterGain, windTone, windGain, rainGain };
  }

  /** Four damped delays feeding each other in a ring: a warm hall with a tail of about two seconds. */
  private templeHall(ctx: AudioContext, out: AudioNode): GainNode {
    const input = new GainNode(ctx, { gain: 0.3 });
    const rumbleCut = input.connect(new BiquadFilterNode(ctx, { type: "highpass", frequency: 140, Q: 0.707 }));
    const lines = [0.0631, 0.0797, 0.0973, 0.1187].map((seconds, k) => {
      const delay = new DelayNode(ctx, { delayTime: seconds });
      const damp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 2700 - k * 250, Q: 0.707 });
      const feedback = new GainNode(ctx, { gain: 0.76 });
      rumbleCut.connect(delay).connect(damp).connect(feedback);
      damp.connect(new StereoPannerNode(ctx, { pan: k % 2 ? 0.7 : -0.7 })).connect(out);
      return { delay, feedback };
    });
    lines.forEach((line, k) => line.feedback.connect(lines[(k + 1) % lines.length].delay));
    return input;
  }

  private drift(ctx: AudioContext, rate: number, amount: number, target: AudioParam): void {
    const lfo = new OscillatorNode(ctx, { frequency: rate });
    lfo.connect(new GainNode(ctx, { gain: amount })).connect(target);
    lfo.start();
  }

  /** White noise has no correlation across the seam, so it loops without a click. */
  private whiteNoise(ctx: AudioContext, seconds: number, level = 1): AudioBuffer {
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const out = buffer.getChannelData(0);
    for (let i = 0; i < out.length; i++) out[i] = (Math.random() * 2 - 1) * level;
    return buffer;
  }

  /** Scattered droplets, each a tiny decaying ping over a faint hiss. Drops wrap around the end, so it loops cleanly. */
  private rainPatter(ctx: AudioContext, seconds: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const buffer = this.whiteNoise(ctx, seconds, 0.035);
    const out = buffer.getChannelData(0);
    const n = out.length;
    for (let drop = 0; drop < seconds * 70; drop++) {
      const start = Math.floor(Math.random() * n);
      const step = (2 * Math.PI * (1500 + Math.random() * 3800)) / rate;
      const level = 0.08 + 0.4 * Math.random() ** 3;
      const length = Math.floor(rate * (0.006 + Math.random() * 0.014));
      for (let i = 0; i < length; i++) out[(start + i) % n] += Math.sin(step * i) * level * (1 - i / length) ** 3;
    }
    return buffer;
  }

  /** A Karplus-Strong string: a plucked pulse circulating through a gentle lowpass, tuned by an allpass. */
  private guzhengString(g: Graph, note: number): AudioBuffer {
    const cached = g.strings.get(note);
    if (cached) return cached;
    const rate = g.ctx.sampleRate;
    const soften = 0.32;
    const period = rate / midi(note);
    const whole = Math.floor(period - soften - 0.2);
    const rest = period - soften - whole;
    const allpass = (1 - rest) / (1 + rest);
    const loss = 10 ** (-3 / (midi(note) * 3.2));
    const n = Math.floor(rate * 2.6);
    const buffer = g.ctx.createBuffer(1, n, rate);
    const out = buffer.getChannelData(0);
    // The pulse width sets the pluck point, here near the bridge; it averages to zero, and a little noise adds the nail.
    const bridge = Math.round(whole * 0.18) / whole;
    for (let i = 0; i < whole; i++) out[i] = (i < bridge * whole ? 1 : 0) - bridge + (Math.random() - 0.5) * 0.12;
    let [lastIn, lastOut] = [0, 0];
    for (let i = whole; i < n; i++) {
      const older = i > whole ? out[i - whole - 1] : 0;
      const x = loss * ((1 - soften) * out[i - whole] + soften * older);
      lastOut = allpass * x + lastIn - allpass * lastOut;
      lastIn = x;
      out[i] = lastOut;
    }
    let peak = 0;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    for (let i = 0; i < n; i++) out[i] *= Math.min(1, (n - i) / (rate * 0.4)) / peak;
    g.strings.set(note, buffer);
    return buffer;
  }

  private pluck(g: Graph, note: number, delay: number, level: number): void {
    const t = g.ctx.currentTime + delay;
    const string = new AudioBufferSourceNode(g.ctx, { buffer: this.guzhengString(g, note) });
    // The string starts slightly sharp and settles as the tension evens out.
    string.playbackRate.setValueAtTime(1.014, t);
    string.playbackRate.setTargetAtTime(1, t, 0.035);
    const warmth = new BiquadFilterNode(g.ctx, { type: "lowpass", frequency: 6500, Q: 0 });
    warmth.frequency.setTargetAtTime(2200, t, 0.35);
    const gain = new GainNode(g.ctx, { gain: level });
    string.connect(warmth).connect(gain);
    this.voice(g, string, gain, t, t + 2.6);
  }

  /** Sends a one-shot to the effects bus and the hall, and drops its nodes once it ends. */
  private voice(g: Graph, source: AudioScheduledSourceNode, out: GainNode, start: number, stop: number): void {
    out.connect(g.sfx);
    out.connect(g.hall);
    source.start(start);
    source.stop(stop);
    source.onended = () => out.disconnect();
  }

  private tone(g: Graph, hz: number, delay: number, level: number, seconds: number, bend = 1, attack = 0.003): void {
    const t = g.ctx.currentTime + delay;
    const osc = g.ctx.createOscillator();
    osc.frequency.setValueAtTime(hz, t);
    if (bend !== 1) osc.frequency.exponentialRampToValueAtTime(hz * bend, t + seconds);
    const env = g.ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level, t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + attack + seconds);
    osc.connect(env);
    this.voice(g, osc, env, t, t + attack + seconds + 0.03);
  }

  private burst(g: Graph, hz: number, q: number, level: number, seconds: number): void {
    const t = g.ctx.currentTime;
    const source = new AudioBufferSourceNode(g.ctx, { buffer: g.noise, loop: true });
    const env = g.ctx.createGain();
    env.gain.setValueAtTime(level, t);
    env.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    source.connect(new BiquadFilterNode(g.ctx, { type: "bandpass", frequency: hz, Q: q })).connect(env);
    this.voice(g, source, env, t, t + seconds + 0.02);
  }

  private strike(g: Graph, hz: number, partials: Partials, delay: number, level: number, seconds: number, attack = 0.004): void {
    for (const [ratio, amount, decay] of partials) this.tone(g, hz * ratio, delay, level * amount, seconds * decay, 1, attack);
  }

  private jade(g: Graph, note: number, delay: number, level: number, seconds: number): void {
    this.strike(g, midi(note), JADE_PARTIALS, delay, level, seconds);
  }

  private templeBell(g: Graph, delay: number, level: number, seconds: number): void {
    this.strike(g, midi(50), BELL_PARTIALS, delay, level, seconds);
  }

  /** The hollow body gives two close resonances under a short mallet click. */
  private woodenFish(g: Graph, hz: number): void {
    this.tone(g, hz, 0, 0.42, 0.15, 0.86);
    this.tone(g, hz * 1.52, 0, 0.2, 0.08, 0.9);
    this.burst(g, hz * 3.2, 2.5, 0.3, 0.03);
  }

  private contour(g: Graph, tone: ToneId, level: number): void {
    const { seconds, keys } = CONTOURS[tone];
    const t = g.ctx.currentTime + 0.01;
    const gate = (this.contourGate = g.ctx.createGain());
    const pitch = Float32Array.from({ length: 64 }, (_, i) => {
      const u = i / 63;
      const next = Math.max(1, keys.findIndex(([at]) => at >= u));
      const [fromAt, from] = keys[next - 1];
      const [toAt, to] = keys[next];
      const x = (u - fromAt) / (toAt - fromAt);
      return from * (to / from) ** (x * x * (3 - 2 * x));
    });
    const osc = new OscillatorNode(g.ctx, { periodicWave: g.flute });
    osc.frequency.setValueCurveAtTime(pitch, t, seconds);
    const breath = new AudioBufferSourceNode(g.ctx, { buffer: g.noise, loop: true });
    const env = g.ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level, t + (tone === 5 ? 0.012 : 0.03));
    env.gain.setValueAtTime(level, t + seconds * 0.7);
    env.gain.linearRampToValueAtTime(0, t + seconds);
    osc.connect(env);
    const airy = new BiquadFilterNode(g.ctx, { type: "bandpass", frequency: pitch[0] * 2, Q: 4 });
    breath.connect(airy).connect(new GainNode(g.ctx, { gain: 0.07 })).connect(env);
    env.connect(gate);
    breath.start(t);
    breath.stop(t + seconds);
    this.voice(g, osc, gate, t, t + seconds);
  }

  /** Mandarin voices only: `zh-HK` and `yue` voices would read the characters in Cantonese. */
  private chineseVoice(): SpeechSynthesisVoice | undefined {
    if (!("speechSynthesis" in globalThis)) return undefined;
    const voices = globalThis.speechSynthesis.getVoices();
    const matching = (pattern: RegExp) => voices.find((v) => pattern.test(v.lang));
    return matching(/^(zh|cmn)[-_](\w+[-_])?CN/i) ?? matching(/^(zh|cmn)(?!.*[-_](HK|MO))/i);
  }

  private say(text: string): boolean {
    const voice = this.chineseVoice();
    if (!voice) return false;
    try {
      const utterance = Object.assign(new SpeechSynthesisUtterance(text), { lang: "zh-CN", rate: 0.86, voice });
      // Finished speech is no longer ours to cancel.
      utterance.onend = utterance.onerror = () => {
        if (this.utterance === utterance) this.utterance = null;
      };
      globalThis.speechSynthesis.speak(utterance);
      this.utterance = utterance;
      return true;
    } catch {
      // Some webviews expose speech synthesis but throw when it is used; the flute contour still carries the tone.
      return false;
    }
  }
}
