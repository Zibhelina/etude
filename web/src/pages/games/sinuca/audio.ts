// Zero-dependency Web Audio synthesizer for Sinuca (iPad Safari safe).
// Produces crisp phenolic ball clicks, soft felt cushion thumps, cue strikes, pocket drops, and victory chimes.

import type { PhysicsEvent } from "./types";

class SinucaAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private muted = false;
  private lastBallAt = 0;
  private lastRailAt = 0;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Must be called inside a pointer/touch/click gesture so iPad Safari unlocks AudioContext. */
  unlock(): void {
    if (typeof window === "undefined") return;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    if (!this.ctx) {
      this.ctx = new Ctor();
      this.buildNoiseBuffer();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
  }

  private buildNoiseBuffer(): void {
    if (!this.ctx) return;
    const length = Math.floor(this.ctx.sampleRate * 0.14);
    const buf = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.18));
    }
    this.noiseBuf = buf;
  }

  playCueStrike(power: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const gain = Math.max(0.06, Math.min(0.45, power * 0.42));

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(220 + power * 180, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.055);
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);

    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1400 + power * 900;
      filter.Q.value = 2.1;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(gain * 0.55, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      src.connect(filter).connect(ng).connect(this.ctx.destination);
      src.start(now);
    }
  }

  playPhysicsEvents(events: readonly PhysicsEvent[]): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running" || events.length === 0) return;
    const nowMs = performance.now();

    let maxBall = 0;
    let maxRail = 0;
    let pocketed = false;

    for (const ev of events) {
      if (ev.kind === "ball") maxBall = Math.max(maxBall, ev.intensity);
      else if (ev.kind === "rail") maxRail = Math.max(maxRail, ev.intensity);
      else if (ev.kind === "pocket") pocketed = true;
    }

    if (maxBall > 0.03 && nowMs - this.lastBallAt > 18) {
      this.lastBallAt = nowMs;
      this.playBallClick(maxBall);
    }
    if (maxRail > 0.05 && nowMs - this.lastRailAt > 35) {
      this.lastRailAt = nowMs;
      this.playRailThump(maxRail);
    }
    if (pocketed) {
      this.playPocketDrop();
    }
  }

  private playBallClick(intensity: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const vol = Math.max(0.03, Math.min(0.42, intensity * 0.4));

    // Crisp phenolic resin click: short high-Q resonant burst + filtered impulse.
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sine";
    const base = 1850 + intensity * 850 + (Math.random() - 0.5) * 160;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 0.58, now + 0.022);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.026);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.03);

    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = this.ctx.createBiquadFilter();
      f.type = "highpass";
      f.frequency.value = 1800;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(vol * 0.75, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.018);
      src.connect(f).connect(ng).connect(this.ctx.destination);
      src.start(now);
    }
  }

  private playRailThump(intensity: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const vol = Math.max(0.03, Math.min(0.28, intensity * 0.28));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(125 + intensity * 35, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.07);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  private playPocketDrop(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    // Two soft woody-leather rattles as the ball drops into the net.
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.065;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(i === 0 ? 210 : 145, t);
      osc.frequency.exponentialRampToValueAtTime(64, t + 0.075);
      g.gain.setValueAtTime(i === 0 ? 0.22 : 0.15, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.09);
    }
  }

  playWinChime(): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      if (!this.ctx) return;
      const t = now + i * 0.075;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }
}

export const sinucaAudio = new SinucaAudioEngine();
