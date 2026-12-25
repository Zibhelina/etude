// Live station stage for Babel Express: sunlit concourse plate, ligne claire passengers, the express, the
// signal lantern, and one unlucky croissant cart. Foley lives here too, so motion and sound stay in step.

import backdropUrl from "@/assets/games/babel-express/backdrop.webp";
import cartUrl from "@/assets/games/babel-express/pastry-cart.webp";
import lampUrl from "@/assets/games/babel-express/signal-lamp.webp";
import { HitstopController, TraumaShake, prefersReducedMotion } from "../shared/juice.ts";
import { gameAudio } from "../shared/sound.ts";
import { PLAIN_TINT, TINT } from "./languages.ts";
import {
  CAST, CONDUCTOR, FEET_Y, INK, PLATE_W, RAIL_Y, TRAIN_WHEEL_RATIO, drawCarriage, drawCoupler, drawCroissant,
  drawFigure, drawLocomotive, drawSteamPuffs, passengerAnchors, stageLayout,
  type PassengerAnchor, type PassengerScene, type StageLayout, type SteamPuff,
} from "./stage-art.ts";
import type { ArtId } from "./types.ts";

export { passengerAnchors, stageLayout, type PassengerAnchor, type PassengerScene, type StageLayout };

export type Signal = "hold" | "go" | "stop";

interface Sprite { canvas: HTMLCanvasElement; w: number; h: number; }
interface Crumb { x: number; y: number; vx: number; vy: number; rot: number; spin: number; r: number; life: number; }

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();
function loadImage(url: string): Promise<HTMLImageElement | null> {
  let pending = imageCache.get(url);
  if (!pending) {
    pending = new Promise((resolve) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => { imageCache.delete(url); resolve(null); };
      img.src = url;
    });
    imageCache.set(url, pending);
  }
  return pending;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return [canvas, canvas.getContext("2d")];
}

/** Trims transparent margins and deepens the render so PBR metal sits beside flat ligne claire colour. */
function gradeSprite(img: HTMLImageElement, depth: number): Sprite {
  const [full, fctx] = makeCanvas(img.naturalWidth, img.naturalHeight);
  if (!fctx) return { canvas: full, w: full.width, h: full.height };
  fctx.drawImage(img, 0, 0);
  const { data, width, height } = fctx.getImageData(0, 0, full.width, full.height);
  let x0 = width, y0 = height, x1 = 0, y1 = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] > 12) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  if (x1 <= x0 || y1 <= y0) return { canvas: full, w: width, h: height };
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const [canvas, ctx] = makeCanvas(w, h);
  if (!ctx) return { canvas: full, w: width, h: height };
  ctx.drawImage(full, -x0, -y0);
  ctx.globalCompositeOperation = "multiply";
  ctx.globalAlpha = depth;
  ctx.drawImage(full, -x0, -y0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(full, -x0, -y0);
  return { canvas, w, h };
}

/** The lantern render has a green lens; the other aspects recolour only that glass. */
const LENS = { x: 0.33, y: 0.614, r: 0.225 };
function tintLens(lamp: Sprite, color: string): Sprite {
  const [canvas, ctx] = makeCanvas(lamp.w, lamp.h);
  if (!ctx) return lamp;
  ctx.drawImage(lamp.canvas, 0, 0);
  ctx.globalCompositeOperation = "color";
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(lamp.w * LENS.x, lamp.h * LENS.y, lamp.w * LENS.r, 0, Math.PI * 2);
  ctx.fill();
  return { canvas, w: lamp.w, h: lamp.h };
}

// ── Stage ───────────────────────────────────────────────────────────────────

type TrainMode = "wait" | "pass" | "crash";
const PASS_SECONDS = 2.5, IMPACT_AT = 0.85, CRASH_SECONDS = 2.7;

export class BabelStage {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private layout = stageLayout(800, 500);
  private dpr = 1;
  private plate: HTMLImageElement | null = null;
  private plateBake: HTMLCanvasElement | null = null;
  private cart: Sprite | null = null;
  private lamps: Partial<Record<Signal, Sprite>> = {};
  private raf = 0;
  private last = 0;
  private time = 0;
  private disposed = false;
  private readonly hitstop = new HitstopController();
  private readonly shake = new TraumaShake({ maxOffsetPx: 10 });
  private signal: Signal = "hold";
  private mode: TrainMode = "wait";
  private clock = 0;
  private approach = 0;
  private shownApproach = 0;
  private livery = PLAIN_TINT;
  private scenes: readonly (PassengerScene | null)[] = [null, null, null];
  private readonly lift = [0, 0, 0];
  private cheer = 0;
  private shock = 0;
  private hit = false;
  private cartFlight = { x: 0, y: 0, vx: 0, vy: 0, rot: 0, spin: 0, active: false };
  private cartDrop = 0;
  private puffs: SteamPuff[] = [];
  private crumbs: Crumb[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    void Promise.all([loadImage(backdropUrl), loadImage(cartUrl), loadImage(lampUrl)]).then(([plate, cart, lamp]) => {
      if (this.disposed) return;
      this.plate = plate;
      this.bakePlate();
      if (cart) this.cart = gradeSprite(cart, 0.22);
      if (lamp) {
        const go = gradeSprite(lamp, 0.3);
        this.lamps = { go, stop: tintLens(go, "#e8321f"), hold: tintLens(go, "#f0a020") };
      }
    });
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  dispose(): void { this.disposed = true; cancelAnimationFrame(this.raf); }

  resize(w: number, h: number): void {
    this.layout = stageLayout(w, h);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.bakePlate();
  }

  setScenes(scenes: readonly PassengerScene[], livery: string): void { this.scenes = scenes; this.livery = livery; }
  setSignal(signal: Signal): void { this.signal = signal; }
  /** 0 = just announced, 1 = at the platform. The train itself is the departure clock. */
  setApproach(value: number): void { this.approach = Math.max(0, Math.min(1, value)); }
  poke(index: number): void { this.lift[index] = 1; }

  /** Glides the express through. Resolves the visual beat only; game state never waits on it. */
  pass(): void {
    this.mode = "pass"; this.clock = 0; this.signal = "go"; this.cheer = 1;
    playDeparture();
  }

  crash(): void { this.mode = "crash"; this.clock = 0; this.hit = false; this.signal = "stop"; }

  private bakePlate(): void {
    if (!this.plate) return;
    const { w, h, s, ox, oy } = this.layout;
    const [canvas, ctx] = makeCanvas(w * this.dpr, h * this.dpr);
    if (!ctx) return;
    ctx.scale(this.dpr, this.dpr);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.plate, ox, oy, PLATE_W * s, 900 * s);
    const light = ctx.createLinearGradient(0, 0, w * 0.6, h);
    light.addColorStop(0, "rgba(255, 246, 214, 0.34)"); light.addColorStop(0.6, "rgba(255, 236, 190, 0.06)"); light.addColorStop(1, "rgba(150, 90, 40, 0.10)");
    ctx.fillStyle = light; ctx.fillRect(0, 0, w, h);
    this.plateBake = canvas;
  }

  private readonly frame = (now: number): void => {
    if (this.disposed) return;
    const raw = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.step(this.hitstop.step(raw), raw);
    this.draw();
    this.raf = requestAnimationFrame(this.frame);
  };

  private engineSize(): { w: number; h: number; car: number } {
    const h = Math.min(this.layout.figure * 1.2, 214 * this.layout.s);
    const w = h * 1.88;
    return { w, h, car: w * 0.78 };
  }

  /** Nose position of the engine for the current beat. */
  private noseX(): number {
    const { w, lampX, cartX } = this.layout;
    const { w: ew, car } = this.engineSize();
    const hold = -ew * 0.12 + this.shownApproach * (lampX + ew * 0.42);
    if (this.mode === "pass") {
      const t = Math.min(1, this.clock / PASS_SECONDS);
      return hold + (w + ew + car * 2 + 60 - hold) * (t * t * (1.9 - 0.9 * t));
    }
    if (this.mode === "crash") {
      const impact = cartX - 26;
      if (this.clock < IMPACT_AT) return hold + (impact - hold) * Math.pow(this.clock / IMPACT_AT, 2.2);
      const after = this.clock - IMPACT_AT;
      const recoil = Math.sin(Math.min(1, after / 0.35) * Math.PI * 0.5) * 34;
      const back = Math.max(0, (after - 0.75) / (CRASH_SECONDS - IMPACT_AT - 0.75));
      return impact - recoil - (impact + ew * 0.2) * back * back;
    }
    return hold;
  }

  private step(dt: number, raw: number): void {
    const { w, s, oy, cartX } = this.layout;
    this.time += raw;
    this.shake.step(raw);
    if (dt <= 0) return;
    this.cheer = Math.max(0, this.cheer - dt / 1.5);
    this.shock = Math.max(0, this.shock - dt / 1.6);
    for (let i = 0; i < 3; i++) this.lift[i] = Math.max(0, this.lift[i] - dt * 1.1);
    this.shownApproach += (this.approach - this.shownApproach) * Math.min(1, dt * 3);
    const rail = oy + RAIL_Y * s;
    const nose = this.noseX();
    const { w: ew, h: eh } = this.engineSize();
    const stackX = nose - ew * 0.275, stackY = rail - eh * 1.01;
    if (this.mode === "wait") {
      if (!prefersReducedMotion() && stackX > 8 && Math.random() < dt * 2.4) this.puff(stackX, stackY, 0.72);
    } else {
      this.clock += dt;
      if (!prefersReducedMotion() && Math.random() < dt * 24 && stackX > 0) this.puff(stackX, stackY, 1.05);
      if (this.mode === "crash" && !this.hit && this.clock >= IMPACT_AT) {
        this.hit = true;
        this.shock = 1;
        this.hitstop.trigger(0.07);
        this.shake.add(1, 0.55, 1, -0.3);
        playCrash();
        this.cartFlight = { x: cartX, y: rail - 60 * s, vx: Math.min(90, w * 0.1), vy: -430 * Math.max(0.7, s), rot: 0, spin: 5.2, active: true };
        for (let i = 0; i < 18; i++) {
          this.crumbs.push({
            x: cartX, y: rail - 130 * s, vx: -(60 + Math.random() * Math.min(620, w * 0.75)) + 70, vy: -(260 + Math.random() * 420) * Math.max(0.72, s),
            rot: Math.random() * 6, spin: (Math.random() - 0.5) * 14, r: (9 + Math.random() * 6) * Math.max(0.8, s), life: 0,
          });
        }
        for (let i = 0; i < 6; i++) this.puff(cartX - 10 + (Math.random() - 0.5) * 48, rail - eh * 0.9 - Math.random() * 28 * s, 1.15);
      }
      if (this.clock >= (this.mode === "pass" ? PASS_SECONDS : CRASH_SECONDS)) {
        if (this.mode === "crash") this.cartDrop = 1;
        this.cartFlight.active = false;
        this.mode = "wait"; this.shownApproach = 0; this.signal = "hold";
      }
    }
    const f = this.cartFlight;
    if (f.active) { f.vy += 980 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.rot += f.spin * dt; }
    this.cartDrop = Math.max(0, this.cartDrop - dt * 1.8);
    for (const c of this.crumbs) {
      c.life += dt; c.vy += 880 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.spin * dt;
      const floor = oy + (FEET_Y + 8) * s;
      if (c.y > floor && c.vy > 0) { c.y = floor; c.vy *= -0.38; c.vx *= 0.6; c.spin *= 0.4; }
    }
    this.crumbs = this.crumbs.filter((c) => c.life < 2.6);
    for (const p of this.puffs) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - dt * 0.85;
      p.vy -= 18 * dt;
      p.r += dt * 18;
    }
    this.puffs = this.puffs.filter((p) => p.life < p.max);
  }

  private puff(x: number, y: number, k: number): void {
    if (this.puffs.length > 48) return;
    const scale = Math.max(0.7, this.layout.s);
    this.puffs.push({
      x: x + (Math.random() - 0.5) * 6,
      y,
      vx: -(16 + Math.random() * 32) * scale,
      vy: -(78 + Math.random() * 44) * scale,
      r: (11 + Math.random() * 9) * k * scale,
      life: 0,
      max: 1.05 + Math.random() * 0.55,
      seed: Math.random(),
    });
  }

  private draw(): void {
    const { ctx } = this;
    if (!ctx) return;
    const { w, h, s, oy, floorY, figure, xs, cartX, lampX } = this.layout;
    const still = prefersReducedMotion();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const offset = this.shake.getOffset();
    if (this.plateBake) ctx.drawImage(this.plateBake, 0, 0);
    else { ctx.fillStyle = "#ecd9ae"; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height); }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, offset.x * this.dpr, offset.y * this.dpr);
    this.drawSun(ctx, w, h);
    const feet = oy + FEET_Y * s, rail = oy + RAIL_Y * s;
    if (w >= 1000) drawFigure(ctx, CONDUCTOR, lampX + 92, feet - 6, figure * 1.04, this.time, this.cheer, this.shock, null, 0, still);
    xs.forEach((x, i) => drawFigure(ctx, CAST[i], x - figure * 0.08, feet, figure * (i === 1 ? 1.03 : 0.98), this.time + i * 2, this.cheer, this.shock, this.scenes[i] ?? null, this.lift[i], still));
    if (!this.cartFlight.active) this.drawCart(ctx, cartX, rail - 14 * s - this.cartDrop * this.cartDrop * h, 0, 1);
    // Volumetric steam rises softly behind/above the front rail without masking faces in opaque blobs.
    drawSteamPuffs(ctx, this.puffs);
    this.drawTrain(ctx, rail, still);
    this.drawLamp(ctx, lampX, oy + (floorY - 6) * s);
    if (this.cartFlight.active) this.drawCart(ctx, this.cartFlight.x, this.cartFlight.y + this.cartHeight() / 2, this.cartFlight.rot, 1);
    for (const c of this.crumbs) { ctx.globalAlpha = Math.min(1, (2.6 - c.life) * 2.5); drawCroissant(ctx, c.x, c.y, c.r, c.rot); }
    ctx.globalAlpha = 1;
  }

  private drawSun(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const still = prefersReducedMotion();
    const drift = still ? 0 : this.time;
    for (let i = 0; i < 3; i++) {
      const x = w * (0.18 + i * 0.27) + Math.sin(drift * 0.12 + i) * 16;
      ctx.fillStyle = `rgba(255, 244, 206, ${0.09 + (still ? 0 : Math.sin(drift * 0.4 + i * 2) * 0.03)})`;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + w * 0.07, 0); ctx.lineTo(x + w * 0.2, h); ctx.lineTo(x + w * 0.06, h); ctx.fill();
    }
    ctx.fillStyle = "rgba(255, 250, 226, 0.75)";
    for (let i = 0; i < 22; i++) {
      const x = ((i * 0.618 + drift * 0.006 * (1 + (i % 3))) % 1) * w, y = ((i * 0.377 + drift * 0.009) % 1) * h * 0.86;
      ctx.beginPath(); ctx.arc(x, y, 0.8 + (i % 3) * 0.45, 0, Math.PI * 2); ctx.fill();
    }
  }

  private cartHeight(): number { return Math.min(this.layout.figure * 1.02, 176 * this.layout.s); }

  private drawCart(ctx: CanvasRenderingContext2D, x: number, base: number, rot: number, alpha: number): void {
    if (!this.cart) return;
    const h = this.cartHeight(), w = h * (this.cart.w / this.cart.h);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (rot === 0) {
      const g = ctx.createRadialGradient(x, base - 2, 2, x, base - 2, w * 0.48);
      g.addColorStop(0, "rgba(84, 52, 22, 0.30)"); g.addColorStop(1, "rgba(84, 52, 22, 0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, base - 2, w * 0.48, 6.5, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.translate(x, base - h / 2); ctx.rotate(rot);
    ctx.drawImage(this.cart.canvas, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  private drawTrain(ctx: CanvasRenderingContext2D, rail: number, still: boolean): void {
    const nose = this.noseX();
    if (nose <= 0) return;
    const { w: ew, h: eh, car } = this.engineSize();
    const bob = this.mode === "wait" || still ? 0 : Math.sin(this.clock * 34) * 0.7;
    const engLeft = nose - ew;
    const wheelAngle = nose / Math.max(10, eh * TRAIN_WHEEL_RATIO);
    for (let i = 2; i >= 1; i--) {
      const cx = engLeft - car * i + 4;
      drawCarriage(ctx, cx, rail + bob * (i % 2 ? 1 : -1), car - 6, eh, this.livery, i, wheelAngle);
      drawCoupler(ctx, cx + car - 5, rail + bob * (i % 2 ? 0.5 : -0.5), eh);
    }
    drawLocomotive(ctx, engLeft, rail + bob, ew, eh, this.livery, wheelAngle, still ? 0 : this.time);
  }

  private drawLamp(ctx: CanvasRenderingContext2D, x: number, base: number): void {
    const lamp = this.lamps[this.signal];
    const { w: stageW, figure } = this.layout;
    const narrow = stageW < 700;
    const h = figure * (narrow ? 0.5 : 0.66), top = base - figure * (narrow ? 1.48 : 1.62);
    ctx.lineWidth = 1.4; ctx.strokeStyle = INK;
    const pole = Math.max(5, figure * 0.05);
    ctx.fillStyle = "#c9973d"; ctx.beginPath(); ctx.rect(x - pole / 2, top + h - 4, pole, base - top - h); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#4a5a5e"; ctx.beginPath(); ctx.roundRect(x - pole * 2.4, base - 10, pole * 4.8, 14, 3); ctx.fill(); ctx.stroke();
    if (!lamp) return;
    const w = h * (lamp.w / lamp.h), left = x - w / 2;
    const rgb = this.signal === "go" ? "72, 220, 130" : this.signal === "stop" ? "255, 72, 44" : "255, 184, 60";
    const flash = this.signal === "stop" ? 0.55 + Math.sin(this.time * 16) * 0.35 : this.signal === "go" ? 0.85 : 0.42 + Math.sin(this.time * 2.4) * 0.1;
    ctx.drawImage(lamp.canvas, left, top, w, h);
    const lx = left + w * LENS.x, ly = top + h * LENS.y, r = w * 1.25;
    const glow = ctx.createRadialGradient(lx, ly, 0, lx, ly, r);
    glow.addColorStop(0, `rgba(${rgb}, ${flash * 0.8})`); glow.addColorStop(0.3, `rgba(${rgb}, ${flash * 0.32})`); glow.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(lx, ly, r, 0, Math.PI * 2); ctx.fill();
  }
}

/** Resolves the livery and the held prop tint for a picture. */
export const tintOf = (thing: ArtId, color: ArtId | null): string => (color && TINT[color]) || TINT[thing] || PLAIN_TINT;

// ── Foley ───────────────────────────────────────────────────────────────────

interface Rig { ctx: AudioContext; bus: GainNode; at: number; }
function rig(): Rig | null {
  const ctx = gameAudio.getContext(), bus = gameAudio.getSfxBus();
  return ctx && bus && ctx.state === "running" && !gameAudio.isMuted() ? { ctx, bus, at: ctx.currentTime } : null;
}

function tone(r: Rig, type: OscillatorType, from: number, to: number, gain: number, delay: number, length: number, lowpass = 0): void {
  const osc = r.ctx.createOscillator(), g = r.ctx.createGain(), t = r.at + delay;
  osc.type = type; osc.frequency.setValueAtTime(from, t); osc.frequency.exponentialRampToValueAtTime(to, t + length);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + Math.min(0.02, length * 0.2)); g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  if (lowpass) { const f = r.ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = lowpass; osc.connect(f).connect(g); } else osc.connect(g);
  g.connect(r.bus); osc.start(t); osc.stop(t + length + 0.02);
}

const noiseCache = new Map<string, AudioBuffer>();
/** One pre-mixed buffer per effect keeps a whole board flip to a single voice. */
function noise(r: Rig, key: string, seconds: number, fill: (t: number, i: number) => number, freq: number, q: number, gain: number, delay = 0): void {
  const id = `${key}:${r.ctx.sampleRate}`;
  let buffer = noiseCache.get(id);
  if (!buffer) {
    buffer = r.ctx.createBuffer(1, Math.ceil(r.ctx.sampleRate * seconds), r.ctx.sampleRate);
    const ch = buffer.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = fill(i / r.ctx.sampleRate, i) * (Math.random() * 2 - 1);
    noiseCache.set(id, buffer);
  }
  const src = r.ctx.createBufferSource(), f = r.ctx.createBiquadFilter(), g = r.ctx.createGain();
  src.buffer = buffer; f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q; g.gain.value = gain;
  src.connect(f).connect(g).connect(r.bus); src.start(r.at + delay);
}

/** Solari flaps: dozens of tiny plastic slaps, dense at first and thinning as the letters settle. */
export function playFlaps(): void {
  const r = rig();
  if (!r) return;
  noise(r, "flaps", 0.95, (t) => {
    const pitch = 0.013 + t * 0.021;
    return Math.exp(-(t % pitch) * 620) * (1 - t / 0.95) * (0.6 + 0.4 * Math.sin(t * 91));
  }, 2300, 0.9, 0.5);
}

/** Heavy walnut block on paper, with a little brass rattle. */
export function playStamp(): void {
  const r = rig();
  if (!r) return;
  tone(r, "sine", 170, 44, 0.75, 0, 0.2);
  tone(r, "triangle", 320, 90, 0.34, 0, 0.09);
  noise(r, "stamp", 0.09, (t) => Math.exp(-t * 60), 620, 0.8, 0.95);
  tone(r, "sine", 1460, 1420, 0.05, 0.03, 0.16);
}

function playDeparture(): void {
  const r = rig();
  if (!r) return;
  for (const [i, f] of [659.25, 523.25, 783.99].entries()) for (const [m, g] of [[1, 0.13], [2.01, 0.05], [3.02, 0.022]] as const) tone(r, "sine", f * m, f * m * 0.998, g, i * 0.17, 0.75);
  noise(r, "steam", 1.7, (t) => Math.pow(Math.max(0, Math.sin(t * (9 + t * 9))), 2) * Math.max(0, 1 - t / 1.7), 1100, 0.6, 0.24, 0.25);
}

function playCrash(): void {
  const r = rig();
  if (!r) return;
  for (const [f, g] of [[155.56, 0.26], [196, 0.2], [233.08, 0.13]] as const) { tone(r, "sawtooth", f, f * 0.97, g, 0, 0.26, 900); tone(r, "sawtooth", f * 0.94, f * 0.72, g, 0.32, 0.55, 760); }
  tone(r, "sine", 130, 40, 0.5, 0, 0.24);
  noise(r, "clatter", 0.8, (t) => Math.exp(-(t % 0.085) * 70) * Math.exp(-t * 3.4), 1500, 0.7, 0.75);
}
