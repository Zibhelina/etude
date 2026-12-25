// Zero-dependency, iPad Safari & Capacitor-safe Web Audio synthesis engine for Etude Games.
// Chain: Sources -> [sfxGain | ambientGain] -> DynamicsCompressorNode -> masterGain -> destination.

export const GAME_AUDIO_STORAGE_KEY = "etude.games.audio.v1";
export const GAME_AUDIO_EVENT = "etude:games-audio";

export type UiTickKind = "tap" | "toggle" | "card" | "brass";
export type ComboScale = "pentatonic" | "lydian" | "major";
export type ImpactMaterial = "wood" | "metal" | "glass" | "stone" | "felt" | "organic";
export type FanfareTier = "stage" | "win" | "highscore" | "daily";
export type AmbientPreset = "warm-study" | "observatory" | "lab" | "microscope" | "station";

interface AudioPrefs { muted: boolean; ambient: boolean; }
interface WebkitWindow { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext; }
interface AmbientRig {
  preset: AmbientPreset; oscs: OscillatorNode[]; lfo: OscillatorNode;
  lfoGain: GainNode; filter: BiquadFilterNode; localGain: GainNode;
}
interface ToneOpts {
  type: OscillatorType; startHz: number; endHz?: number; gain: number;
  attack?: number; duration: number; delay?: number; pan?: number; filterHz?: number; detune?: number;
}
interface NoiseOpts {
  filterType: BiquadFilterType; freq: number; q?: number; gain: number; duration: number; delay?: number; pan?: number;
}

const MAX_VOICES = 16, THROTTLE_MS = 18, C4_HZ = 261.63;
const SCALES: Record<ComboScale, readonly number[]> = {
  pentatonic: [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28],
  lydian: [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18, 19, 24],
  major: [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 24],
};
const FANFARES: Record<FanfareTier, readonly number[]> = {
  stage: [523.25, 659.25, 783.99],
  win: [261.63, 392.0, 493.88, 587.33, 659.25],
  highscore: [293.66, 440.0, 554.37, 659.25, 739.99, 880.0],
  daily: [349.23, 523.25, 659.25, 783.99, 987.77],
};
const AMBIENT_CONFIG: Record<AmbientPreset, { freqs: readonly number[]; cutoff: number; lfoHz: number; gain: number }> = {
  "warm-study": { freqs: [130.81, 196.0], cutoff: 440, lfoHz: 0.11, gain: 0.07 },
  observatory: { freqs: [146.83, 220.0, 329.63], cutoff: 540, lfoHz: 0.08, gain: 0.06 },
  lab: { freqs: [174.61, 261.63], cutoff: 410, lfoHz: 0.14, gain: 0.06 },
  microscope: { freqs: [220.0, 329.63], cutoff: 600, lfoHz: 0.12, gain: 0.055 },
  station: { freqs: [98.0, 146.83], cutoff: 360, lfoHz: 0.09, gain: 0.075 },
};
const semitoneHz = (baseHz: number, semis: number): number => baseHz * Math.pow(2, semis / 12);

function loadPrefs(): AudioPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(GAME_AUDIO_STORAGE_KEY);
    if (!raw) return { muted: false, ambient: false };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null) {
      const r = parsed as { muted?: unknown; ambient?: unknown };
      return { muted: Boolean(r.muted), ambient: Boolean(r.ambient) };
    }
  } catch { /* ignore */ }
  return { muted: false, ambient: false };
}

function savePrefs(prefs: AudioPrefs): void {
  try { globalThis.localStorage?.setItem(GAME_AUDIO_STORAGE_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}

class SharedGameAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private prefs: AudioPrefs = loadPrefs();
  private activeVoices = 0;
  private lastByCategory = new Map<string, number>();
  private ambientRig: AmbientRig | null = null;
  private desiredAmbientPreset: AmbientPreset | null = null;
  private visibilityBound = false;

  unlock(): void {
    if (typeof window === "undefined") return;
    const ctor = (globalThis as WebkitWindow).AudioContext ?? (globalThis as WebkitWindow).webkitAudioContext;
    if (!ctor) return;
    if (!this.ctx) {
      try {
        this.ctx = new ctor();
        this.buildGraph(this.ctx);
        this.bindVisibility();
      } catch { this.ctx = null; return; }
    }
    const maybeMount = () => {
      if (this.prefs.ambient && !this.prefs.muted && this.desiredAmbientPreset && !this.ambientRig) {
        this.mountAmbient(this.desiredAmbientPreset);
      }
    };
    const state = this.ctx.state as string;
    if (state === "suspended" || state === "interrupted") void this.ctx.resume().then(maybeMount).catch(() => {});
    else maybeMount();
  }

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = this.prefs.muted || (typeof document !== "undefined" && document.hidden) ? 0 : 1;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 6;
    comp.attack.value = 0.003; comp.release.value = 0.15;
    const sfx = ctx.createGain(), amb = ctx.createGain();
    sfx.connect(comp); amb.connect(comp); comp.connect(master); master.connect(ctx.destination);
    this.masterGain = master; this.sfxGain = sfx; this.ambientGain = amb;

    const len = Math.max(1, Math.floor(ctx.sampleRate * 0.16));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.24));
    this.noiseBuf = buf;
  }

  private bindVisibility(): void {
    if (this.visibilityBound || typeof document === "undefined") return;
    this.visibilityBound = true;
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx || !this.masterGain) return;
      const now = this.ctx.currentTime;
      if (document.hidden) {
        this.masterGain.gain.setTargetAtTime(0, now, 0.03);
      } else {
        this.masterGain.gain.setTargetAtTime(this.prefs.muted ? 0 : 1, now, 0.045);
        if (!this.prefs.muted && (this.ctx.state as string) !== "running") void this.ctx.resume().catch(() => {});
      }
    });
  }

  private emitChange(): void {
    try {
      if (typeof window !== "undefined" && typeof CustomEvent === "function") {
        window.dispatchEvent(new CustomEvent(GAME_AUDIO_EVENT, { detail: { ...this.prefs } }));
      }
    } catch { /* ignore */ }
  }

  isMuted(): boolean { return this.prefs.muted; }
  isAmbientOn(): boolean { return this.prefs.ambient; }
  getContext(): AudioContext | null { return this.ctx; }
  getSfxBus(): GainNode | null { return this.sfxGain; }

  setMuted(v: boolean): void {
    const muted = Boolean(v);
    if (this.prefs.muted === muted) return;
    this.prefs = { ...this.prefs, muted };
    savePrefs(this.prefs);
    if (this.ctx && this.masterGain) {
      const hidden = typeof document !== "undefined" && document.hidden;
      this.masterGain.gain.setTargetAtTime(muted || hidden ? 0 : 1, this.ctx.currentTime, 0.02);
    }
    if (!muted && this.prefs.ambient && this.desiredAmbientPreset && !this.ambientRig) this.mountAmbient(this.desiredAmbientPreset);
    this.emitChange();
  }

  toggleMute(): boolean { this.setMuted(!this.prefs.muted); return this.prefs.muted; }

  setAmbientOn(v: boolean): void {
    const ambient = Boolean(v);
    if (this.prefs.ambient === ambient) return;
    this.prefs = { ...this.prefs, ambient };
    savePrefs(this.prefs);
    if (ambient) {
      if (!this.ctx) this.unlock();
      else if (this.desiredAmbientPreset && !this.prefs.muted) this.mountAmbient(this.desiredAmbientPreset);
    } else {
      this.teardownAmbient();
    }
    this.emitChange();
  }

  private ready(category: string, cooldownMs = THROTTLE_MS): boolean {
    if (this.prefs.muted || !this.ctx || !this.sfxGain || this.ctx.state !== "running" || this.activeVoices >= MAX_VOICES) return false;
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (nowMs - (this.lastByCategory.get(category) ?? -Infinity) < cooldownMs) return false;
    this.lastByCategory.set(category, nowMs);
    return true;
  }

  private trackVoice(node: AudioScheduledSourceNode): boolean {
    if (this.activeVoices >= MAX_VOICES) return false;
    this.activeVoices += 1;
    let done = false;
    node.onended = () => { if (!done) { done = true; this.activeVoices = Math.max(0, this.activeVoices - 1); } };
    return true;
  }

  private connectOutput(node: AudioNode, pan = 0): void {
    if (!this.ctx || !this.sfxGain) return;
    if (Math.abs(pan) > 0.01 && typeof this.ctx.createStereoPanner === "function") {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      node.connect(p).connect(this.sfxGain);
    } else node.connect(this.sfxGain);
  }

  private tone(o: ToneOpts): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    if (!this.trackVoice(osc)) return;
    const t0 = this.ctx.currentTime + (o.delay ?? 0), tEnd = t0 + o.duration;
    osc.type = o.type;
    osc.frequency.setValueAtTime(Math.max(24, o.startHz), t0);
    if (o.endHz !== undefined && o.endHz !== o.startHz) osc.frequency.exponentialRampToValueAtTime(Math.max(24, o.endHz), tEnd);
    if (o.detune) osc.detune.setValueAtTime(o.detune, t0);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.001, o.gain), t0 + (o.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, tEnd);
    if (o.filterHz) {
      const f = this.ctx.createBiquadFilter();
      f.type = "lowpass"; f.frequency.setValueAtTime(o.filterHz, t0);
      osc.connect(f).connect(g);
    } else osc.connect(g);
    this.connectOutput(g, o.pan ?? 0);
    osc.start(t0); osc.stop(tEnd + 0.012);
  }

  private noiseBurst(o: NoiseOpts): void {
    if (!this.ctx || !this.noiseBuf) return;
    const src = this.ctx.createBufferSource();
    if (!this.trackVoice(src)) return;
    src.buffer = this.noiseBuf;
    const t0 = this.ctx.currentTime + (o.delay ?? 0);
    const f = this.ctx.createBiquadFilter();
    f.type = o.filterType; f.frequency.setValueAtTime(o.freq, t0);
    if (o.q !== undefined) f.Q.value = o.q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.001, o.gain), t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.duration);
    src.connect(f).connect(g);
    this.connectOutput(g, o.pan ?? 0);
    src.start(t0); src.stop(t0 + o.duration + 0.01);
  }

  playUiTick(kind: UiTickKind = "tap"): void {
    if (!this.ready(`ui:${kind}`, 18)) return;
    if (kind === "tap") {
      this.tone({ type: "triangle", startHz: 560, endHz: 330, gain: 0.11, duration: 0.032 });
      this.noiseBurst({ filterType: "bandpass", freq: 1700, q: 2.2, gain: 0.08, duration: 0.014 });
    } else if (kind === "toggle") {
      this.tone({ type: "triangle", startHz: 420, endHz: 660, gain: 0.1, duration: 0.034 });
    } else if (kind === "card") {
      this.noiseBurst({ filterType: "bandpass", freq: 2100, q: 1.4, gain: 0.12, duration: 0.026 });
      this.tone({ type: "sine", startHz: 290, endHz: 150, gain: 0.08, duration: 0.028 });
    } else {
      this.tone({ type: "sine", startHz: 920, endHz: 870, gain: 0.11, duration: 0.048 });
      this.tone({ type: "triangle", startHz: 1840, gain: 0.045, duration: 0.036 });
    }
  }

  playComboStep(step: number, scale: ComboScale = "pentatonic"): void {
    if (!this.ready("combo", 18)) return;
    const notes = SCALES[scale], clamped = Math.max(0, Math.floor(step));
    const idx = Math.min(clamped, notes.length - 1);
    const freq = semitoneHz(C4_HZ, notes[idx] + Math.min(6, Math.max(0, clamped - (notes.length - 1))));
    const heat = Math.min(1, clamped / 10), pan = Math.sin(clamped * 0.95) * (0.14 + heat * 0.24);
    this.tone({ type: "triangle", startHz: freq, gain: 0.16 + heat * 0.06, attack: 0.005, duration: 0.19 + heat * 0.08, pan });
    this.tone({ type: "sine", startHz: freq * 2, gain: 0.035 + heat * 0.055, attack: 0.008, duration: 0.17 + heat * 0.09, pan: -pan * 0.5, detune: 3 });
    if (clamped >= 4) this.tone({ type: "sine", startHz: freq * 1.5, gain: 0.03 + heat * 0.03, attack: 0.01, duration: 0.15, delay: 0.014, pan });
  }

  playImpact(intensity: number, material: ImpactMaterial): void {
    if (!this.ready(`impact:${material}`, 18)) return;
    const k = Math.max(0.06, Math.min(1, Number.isFinite(intensity) ? intensity : 0.5));
    if (material === "wood") {
      this.tone({ type: "triangle", startHz: 195 + k * 90, endHz: 70, gain: 0.24 * k, duration: 0.068 });
      this.noiseBurst({ filterType: "bandpass", freq: 820 + k * 420, q: 2.8, gain: 0.18 * k, duration: 0.03 });
    } else if (material === "metal") {
      const f = 760 + k * 240;
      this.tone({ type: "sine", startHz: f, gain: 0.14 * k, duration: 0.16 });
      this.tone({ type: "triangle", startHz: f * 2.756, gain: 0.07 * k, duration: 0.11 });
      this.noiseBurst({ filterType: "highpass", freq: 2400, gain: 0.12 * k, duration: 0.022 });
    } else if (material === "glass") {
      const f = 1620 + k * 480;
      this.tone({ type: "sine", startHz: f, gain: 0.13 * k, duration: 0.14 });
      this.tone({ type: "sine", startHz: f * 1.88, gain: 0.07 * k, duration: 0.095 });
      this.noiseBurst({ filterType: "highpass", freq: 3600, gain: 0.1 * k, duration: 0.018 });
    } else if (material === "stone") {
      this.tone({ type: "sine", startHz: 128 + k * 40, endHz: 42, gain: 0.28 * k, duration: 0.095 });
      this.noiseBurst({ filterType: "bandpass", freq: 620, q: 1.5, gain: 0.16 * k, duration: 0.036 });
    } else if (material === "felt") {
      this.tone({ type: "sine", startHz: 112 + k * 28, endHz: 46, gain: 0.2 * k, duration: 0.075 });
      this.noiseBurst({ filterType: "lowpass", freq: 440, gain: 0.1 * k, duration: 0.03 });
    } else {
      this.tone({ type: "sine", startHz: 250 + k * 90, endHz: 135, gain: 0.18 * k, duration: 0.078 });
      this.tone({ type: "triangle", startHz: 410 + k * 60, gain: 0.06 * k, duration: 0.055, filterHz: 900 });
    }
  }

  playCorrect(streak = 0): void {
    if (!this.ready("correct", 25)) return;
    const lift = Math.min(8, Math.max(0, Math.floor(streak))), root = semitoneHz(392.0, lift);
    this.tone({ type: "triangle", startHz: root, gain: 0.15, attack: 0.006, duration: 0.22, pan: -0.1 });
    this.tone({ type: "sine", startHz: root * 1.498, gain: 0.14, attack: 0.008, duration: 0.26, delay: 0.045, pan: 0.12 });
    if (lift >= 3) this.tone({ type: "sine", startHz: root * 2.245, gain: 0.07, attack: 0.01, duration: 0.28, delay: 0.09, pan: 0.18 });
  }

  playError(): void {
    if (!this.ready("error", 45)) return;
    this.tone({ type: "triangle", startHz: 178, endHz: 118, gain: 0.2, duration: 0.085, filterHz: 520 });
    this.tone({ type: "triangle", startHz: 136, endHz: 86, gain: 0.18, duration: 0.11, delay: 0.068, filterHz: 460 });
  }

  playFanfare(tier: FanfareTier): void {
    if (!this.ready(`fanfare:${tier}`, 120)) return;
    const notes = FANFARES[tier], step = tier === "stage" ? 0.065 : 0.072;
    for (let i = 0; i < notes.length; i++) {
      const pan = notes.length > 1 ? (i / (notes.length - 1) - 0.5) * 0.44 : 0;
      this.tone({ type: "triangle", startHz: notes[i], gain: 0.11, attack: 0.014, duration: 0.46, delay: i * step, pan, detune: -3 });
      this.tone({ type: "sine", startHz: notes[i], gain: 0.08, attack: 0.018, duration: 0.54, delay: i * step, pan: -pan * 0.4, detune: 3 });
    }
  }

  playShatter(): void {
    if (!this.ready("shatter", 90)) return;
    this.tone({ type: "sine", startHz: 162, endHz: 50, gain: 0.22, duration: 0.16 });
    this.noiseBurst({ filterType: "highpass", freq: 2600, gain: 0.15, duration: 0.095 });
    const shards = [2480, 1960, 1590, 1210, 910];
    for (let i = 0; i < shards.length; i++) {
      this.tone({ type: "sine", startHz: shards[i], endHz: shards[i] * 0.78, gain: 0.075 - i * 0.008, duration: 0.09, delay: i * 0.026, pan: (i % 2 === 0 ? -1 : 1) * (0.28 - i * 0.04) });
    }
  }

  startAmbient(preset: AmbientPreset): void {
    this.desiredAmbientPreset = preset;
    if (!this.prefs.ambient || this.prefs.muted || this.ambientRig?.preset === preset) return;
    this.mountAmbient(preset);
  }

  stopAmbient(): void { this.desiredAmbientPreset = null; this.teardownAmbient(); }

  private mountAmbient(preset: AmbientPreset): void {
    this.teardownAmbient();
    if (!this.ctx || !this.ambientGain || this.ctx.state !== "running") return;
    const cfg = AMBIENT_CONFIG[preset], now = this.ctx.currentTime;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass"; filter.frequency.setValueAtTime(cfg.cutoff, now);
    const localGain = this.ctx.createGain();
    localGain.gain.setValueAtTime(0.0001, now); localGain.gain.linearRampToValueAtTime(cfg.gain, now + 0.65);
    const lfo = this.ctx.createOscillator(), lfoGain = this.ctx.createGain();
    lfo.frequency.value = cfg.lfoHz; lfoGain.gain.value = cfg.cutoff * 0.18;
    lfo.connect(lfoGain).connect(filter.frequency); lfo.start(now);
    const oscs = cfg.freqs.map((freq, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = i === 0 ? "sine" : "triangle"; osc.frequency.value = freq; osc.detune.value = i % 2 === 0 ? -4 : 4;
      osc.connect(filter); osc.start(now); return osc;
    });
    filter.connect(localGain).connect(this.ambientGain);
    this.ambientRig = { preset, oscs, lfo, lfoGain, filter, localGain };
  }

  private teardownAmbient(): void {
    const rig = this.ambientRig; this.ambientRig = null;
    if (!rig || !this.ctx) return;
    const stopAt = this.ctx.currentTime + 0.16;
    try {
      rig.localGain.gain.cancelScheduledValues(this.ctx.currentTime);
      rig.localGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.04);
      rig.lfo.onended = () => {
        try { rig.lfoGain.disconnect(); rig.filter.disconnect(); rig.localGain.disconnect(); } catch { /* ignore */ }
      };
      for (const osc of rig.oscs) osc.stop(stopAt);
      rig.lfo.stop(stopAt);
    } catch { /* already stopped */ }
  }
}

export const gameAudio = new SharedGameAudioEngine();
