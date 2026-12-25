// Flask stage renderer: baked copper and borosilicate layers, live burner and liquid, WebGL2 orbs,
// valence prongs, electrostatic tethers, weather, and fracture FX.

import {
  FloatingTextPool, HitstopController, ParticlePool, Spring1D, TraumaShake, prefersReducedMotion,
} from "../shared/juice.ts";
import { SPECIES } from "./chemistry.ts";
import {
  BURNER_Y, OrbShader, PLATE_Y, bakeBack, bakeFront, bakeStand, copper, flaskPath, glowSprite, makeCanvas, paintOrb2D, rgbaOf,
  type OrbInstance,
} from "./orb-shader.ts";
import type { ExothermSim } from "./physics.ts";
import {
  BASE_Y, CX, DANGER_Y, NECK_HALF, RAIL_Y, RIM_Y, SHOULDER_Y, SURFACE_Y, WORLD_H, WORLD_W, halfWidthAt,
  type Body, type SimEvent, type SpeciesId, type Tether, type WeatherId,
} from "./types.ts";

const TAU = Math.PI * 2;
const FONT = "'Inter', ui-sans-serif, system-ui, sans-serif";
export const NEXT_SPOT = { x: 580, y: 92, r: 30 } as const;
const THERMO = { x: 58, top: 112, bottom: 330 } as const;

type Ctx = CanvasRenderingContext2D;
interface Shard { x: number; y: number; vx: number; vy: number; a: number; va: number; pts: readonly (readonly [number, number])[]; }
interface Bubble { x: number; y: number; r: number; v: number; p: number; }
interface Bolt { x1: number; y1: number; x2: number; y2: number; life: number; }

export interface StageLayout { scale: number; ox: number; oy: number; }

/** Fits the 640 x 980 world into the stage, leaving room for docked panels. */
export function computeLayout(w: number, h: number, padTop: number, padBottom: number): StageLayout {
  const scale = Math.max(0.1, Math.min(w / WORLD_W, (h - padTop - padBottom) / WORLD_H));
  return { scale, ox: (w - WORLD_W * scale) / 2, oy: padTop + Math.max(0, (h - padTop - padBottom - WORLD_H * scale) / 2) };
}

const WEATHER_TINT: Record<WeatherId, string> = {
  "uv-flash": "#8a5cff", "high-pressure": "#e0a060", "cryo-bath": "#9fdcf5",
  "catalyst-storm": "#7fc8ff", "oxygen-starvation": "#8a6a50",
};

export class FlaskRenderer {
  readonly particles = new ParticlePool(420);
  readonly texts = new FloatingTextPool(28);
  readonly shake = new TraumaShake({ maxOffsetPx: 11, maxAngleRad: 0.01 });
  readonly hitstop = new HitstopController();
  layout: StageLayout = { scale: 1, ox: 0, oy: 0 };

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: Ctx;
  private readonly shader: OrbShader | null;
  private readonly surface = new Spring1D(0, 90, 5);
  private readonly bubbles: Bubble[] = Array.from({ length: 34 }, (_, i) => ({ x: (i * 0.618) % 1, y: 1 + i * 0.05, r: 2 + (i % 5), v: 60 + (i % 7) * 14, p: i }));
  private stand: HTMLCanvasElement | null = null;
  private back: HTMLCanvasElement | null = null;
  private front: HTMLCanvasElement | null = null;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private time = 0;
  private shards: Shard[] = [];
  private bolts: Bolt[] = [];
  private flash = 0;
  private uv = 0;

  constructor(canvas: HTMLCanvasElement, ctx: Ctx, forceCanvas = false) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.shader = forceCanvas ? null : OrbShader.create();
  }

  get usesWebGL(): boolean { return this.shader !== null; }

  dispose(): void { this.shader?.dispose(); }

  reset(): void {
    this.shards = [];
    this.bolts = [];
    this.flash = 0;
    this.uv = 0;
    this.particles.clear();
    this.texts.clear();
    this.shake.reset();
    this.hitstop.reset();
    this.surface.snap(0);
  }

  resize(w: number, h: number, dpr: number, padTop: number, padBottom: number): void {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.layout = computeLayout(w, h, padTop, padBottom);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    const k = this.layout.scale * dpr;
    const bake = (paint: (ctx: Ctx) => void) => {
      const c = makeCanvas(WORLD_W * k, WORLD_H * k);
      const g = c.getContext("2d");
      if (g) { g.scale(k, k); paint(g); }
      return c;
    };
    this.stand = bake(bakeStand);
    this.back = bake(bakeBack);
    this.front = bake(bakeFront);
  }

  /** Turns simulation events into particles, callouts, shake, and hit-stop. */
  consume(ev: SimEvent): void {
    switch (ev.type) {
      case "splash":
        this.surface.impulse(Math.min(150, ev.speed * 0.2));
        this.particles.burst({ x: ev.x, y: ev.y, count: 9, colors: ["#bfe6f5", "#7fc4e4"], speedMin: 40, speedMax: 170, gravity: 700, sizeMin: 1.5, sizeMax: 3.6 });
        break;
      case "reaction": {
        const { reaction: r, x, y } = ev;
        const cold = r.kJ < 0;
        const big = Math.min(1, Math.abs(r.kJ) / 900);
        const soot = r.tags.includes("incomplete");
        const colors = cold ? ["#e6faff", "#9fe0f7", "#ffffff"] : soot ? ["#4a413c", "#7a6a60", "#ff8a3c"] : r.tags.includes("sodium") ? ["#fff1c9", "#ffc04d", "#ff8a2a"] : ["#ffe3b0", "#ffa24a", "#8fd4ff"];
        this.particles.burst({ x, y, count: Math.round(12 + big * 34), colors, speedMin: 70, speedMax: 210 + big * 420, sizeMin: 1.8, sizeMax: 5, lifeMin: 0.35, lifeMax: 0.95, gravity: cold ? -60 : 160, shape: cold ? "square" : "spark" });
        this.particles.burst({ x, y, count: 9, color: "#d9f2ff", speedMin: 60, speedMax: 190, sizeMin: 2, sizeMax: 6, gravity: -260, lifeMin: 0.6, lifeMax: 1.3 });
        const sign = r.kJ < 0 ? "−" : "+";
        const mult = ev.mult > 1 ? ` ×${Math.round(ev.mult * 10) / 10}` : "";
        const quiet = r.tags.includes("dissolve") && !r.tags.includes("cooling");
        this.texts.spawn({
          x: Math.max(130, Math.min(WORLD_W - 130, x)), y: y - 26, text: `${sign}${Math.abs(ev.kJ)} kJ${mult}`,
          color: cold ? "#b9ecff" : soot ? "#d8b49a" : ev.chain >= 4 ? "#ffcf6b" : "#fff0d2",
          scale: quiet ? 0.6 : Math.min(1.75, 0.9 + big * 0.3 + ev.chain * 0.09), vy: -72, maxLife: quiet ? 0.8 : 1.25,
        });
        if (quiet) break;
        this.surface.impulse(30 + big * 130);
        if (!cold) {
          this.flash = Math.max(this.flash, 0.25 + big * 0.4);
          this.shake.add(0.16 + big * 0.42 + Math.min(0.3, ev.chain * 0.04), 0.3 + big * 0.2, 0, -0.4);
          if (big > 0.35) this.hitstop.trigger(Math.min(0.075, 0.024 + big * 0.03 + ev.chain * 0.004));
        }
        break;
      }
      case "arc":
        this.bolts.push({ x1: ev.x1, y1: ev.y1, x2: ev.x2, y2: ev.y2, life: 0.32 });
        break;
      case "fizz":
        this.particles.burst({ x: ev.x, y: ev.y, count: 6, colors: ["#fff4d6", "#ffc268", "#bfe9ff"], speedMin: 35, speedMax: 135, sizeMin: 1.5, sizeMax: 3.4, gravity: -180, lifeMin: 0.25, lifeMax: 0.55, shape: "spark" });
        break;
      case "vent":
        this.particles.burst({ x: ev.x, y: ev.y, count: 10, colors: [SPECIES[ev.species].glow, "#ffffff"], speedMin: 30, speedMax: 130, gravity: -420 });
        break;
      case "bonus-drops":
        this.texts.spawn({ x: NEXT_SPOT.x - 40, y: NEXT_SPOT.y + 76, text: `+${ev.count}`, color: "#b9ecff", scale: 1.3, vy: -30, maxLife: 1.4 });
        break;
      case "saved":
        this.particles.burst({ x: CX, y: 520, count: 80, colors: ["#e6faff", "#9fe0f7"], speedMin: 120, speedMax: 620, shape: "square", lifeMin: 0.5, lifeMax: 1.2 });
        break;
      case "uv-pulse":
        this.uv = 1;
        break;
      case "shatter":
        this.breakGlass();
        break;
      default:
        break;
    }
  }

  private breakGlass(): void {
    const rows = 9, cols = 6;
    const at = (r: number, c: number): readonly [number, number] => {
      const y = RIM_Y + (r / rows) * (BASE_Y - RIM_Y + 8);
      const edge = c === 0 || c === cols;
      const jx = edge ? 0 : Math.sin(r * 12.9 + c * 78.2) * 24, jy = r === 0 || r === rows ? 0 : Math.cos(r * 39.3 + c * 11.1) * 20;
      return [CX + ((c / cols) * 2 - 1) * (halfWidthAt(y) + 11) + jx, y + jy];
    };
    this.shards = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const q = [at(r, c), at(r, c + 1), at(r + 1, c + 1), at(r + 1, c)] as const;
      for (const tri of (r + c) % 2 ? [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] : [[q[0], q[1], q[3]], [q[1], q[2], q[3]]]) {
        const x = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, y = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
        const dx = x - CX, dy = y - 560, d = Math.hypot(dx, dy) || 1, k = 260 + Math.random() * 520;
        this.shards.push({ x, y, vx: (dx / d) * k, vy: (dy / d) * k - 240, a: 0, va: (Math.random() - 0.5) * 9, pts: tri.map(([px, py]) => [px - x, py - y] as const) });
      }
    }
    this.particles.burst({ x: CX, y: 560, count: 150, colors: ["#e8f7ff", "#ffb057", "#7fc4e4", "#ffffff"], speedMin: 160, speedMax: 900, sizeMin: 1.5, sizeMax: 5, gravity: 900, lifeMin: 0.6, lifeMax: 1.6, drag: 1.2, shape: "spark" });
    this.shake.add(1, 0.75);
    this.hitstop.trigger(0.11);
    this.flash = 0.9;
  }

  // ── Frame ─────────────────────────────────────────────────────────────────

  /** `dt` is display time; the caller has already scaled simulation time. */
  frame(sim: ExothermSim, dt: number, hover: boolean): void {
    this.time += dt;
    const still = prefersReducedMotion();
    this.particles.step(dt);
    this.texts.step(dt);
    this.surface.step(dt);
    this.flash = Math.max(0, this.flash - dt * 2.6);
    this.uv = Math.max(0, this.uv - dt * 1.7);
    for (const b of this.bolts) b.life -= dt;
    this.bolts = this.bolts.filter((b) => b.life > 0);
    const broken = sim.phase === "shatter" || (sim.phase === "over" && sim.endReason !== "spent");
    const { ctx, dpr, layout } = this;
    const k = layout.scale * dpr;
    const sh = this.shake.step(dt);
    const ox = (layout.ox + sh.x) * dpr, oy = (layout.oy + sh.y) * dpr;
    const flame = Math.max(0, Math.min(1, sim.heat / 100));

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const world = () => ctx.setTransform(k, 0, 0, k, ox, oy);
    world();
    this.drawAmbience(sim, flame, still);
    ctx.setTransform(1, 0, 0, 1, ox, oy);
    if (this.stand) ctx.drawImage(this.stand, 0, 0);
    if (this.back && !broken) ctx.drawImage(this.back, 0, 0);
    world();
    this.drawFlame(sim, flame);
    if (!broken) this.drawLiquid(flame, dt);

    ctx.globalCompositeOperation = "lighter";
    for (const b of sim.bodies) this.drawGlow(b);
    for (const t of sim.tethers) this.drawTether(t);
    ctx.globalCompositeOperation = "source-over";
    this.drawOrbs(sim, k, ox, oy, flame, hover);
    world();
    this.drawProngs(sim);
    for (const b of sim.bodies) this.drawLabel(b.species, b.x, b.y, b.r, b.grow);

    if (broken) this.drawShards(dt);
    else if (this.front) { ctx.setTransform(1, 0, 0, 1, ox, oy); ctx.drawImage(this.front, 0, 0); world(); }
    if (!broken) {
      for (const t of sim.tethers) {
        if (t.starved && t.fuse > 0 && t.need) this.drawStarved(t);
        else if (t.need) this.drawNeed(t);
      }
    }
    this.drawThermometer(sim);
    if (!broken) this.drawDanger(sim);
    if (sim.phase === "play") this.drawRail(sim, hover);
    if (!still && !broken) {
      if (sim.weather === "catalyst-storm" && Math.random() < dt * 2.4) {
        const s = Math.random() < 0.5 ? -1 : 1;
        this.bolts.push({ x1: CX + s * 190, y1: RIM_Y + 40, x2: CX + s * (210 + Math.random() * 90), y2: 420 + Math.random() * 260, life: 0.2 });
      }
      for (const t of sim.tethers) {
        if (t.fizz && Math.random() < dt * 11) {
          this.particles.burst({ x: (t.a.x + t.b.x) / 2, y: (t.a.y + t.b.y) / 2, count: 2, colors: ["#fff5dc", "#ffba5a", "#cceeff"], speedMin: 28, speedMax: 110, sizeMin: 1.4, sizeMax: 3.2, gravity: -220, lifeMin: 0.25, lifeMax: 0.55 });
        }
      }
    }
    ctx.globalCompositeOperation = "lighter";
    for (const b of this.bolts) this.zap(b.x1, b.y1, b.x2, b.y2, "#6fb8ff", Math.min(0.8, b.life * 4), 1.7);
    this.drawParticles();
    if (this.flash > 0 && !still) {
      ctx.globalAlpha = this.flash * 0.3;
      ctx.drawImage(glowSprite("#ffb468"), CX - 420, 120, 840, 840);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    this.drawTexts();
  }

  private drawAmbience(sim: ExothermSim, flame: number, still: boolean): void {
    const { ctx, time } = this;
    const tint = WEATHER_TINT[sim.weather];
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.16 + flame * 0.34;
    ctx.drawImage(glowSprite("#ff8a3a"), CX - 460, 560, 920, 620);
    ctx.globalAlpha = 0.13 + this.uv * 0.4 + (still ? 0 : Math.sin(time * 1.3) * 0.025);
    ctx.drawImage(glowSprite(tint), CX - 560, -60, 1120, 900);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    if (still) return;
    ctx.fillStyle = tint;
    const w = sim.weather;
    for (let i = 0; i < 26; i++) {
      const f = (i * 0.618) % 1, speed = 0.02 + (i % 5) * 0.008;
      const cycle = (f + time * speed) % 1;
      const y = w === "cryo-bath" ? cycle * WORLD_H : WORLD_H * (1 - cycle);
      const inward = w === "high-pressure" ? 1 - cycle * 0.35 : 1;
      const x = CX + (((i * 0.377) % 1) - 0.5) * 1100 * inward + Math.sin(time * 0.6 + i) * 18;
      ctx.globalAlpha = Math.sin(cycle * Math.PI) * (w === "oxygen-starvation" ? 0.1 : 0.42);
      const r = w === "oxygen-starvation" ? 34 + (i % 4) * 10 : w === "cryo-bath" ? 2.6 : 1.7;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawFlame(sim: ExothermSim, flame: number): void {
    const { ctx, time } = this;
    // A starved burner turns lazy and yellow instead of blue.
    const lazy = sim.weather === "oxygen-starvation";
    const spread = 100 + flame * 150, top = PLATE_Y + 14;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = -5; i <= 5; i++) {
      const u = i / 5, wob = Math.sin(time * (7 + Math.abs(i)) + i * 2.1) * (5 + flame * 9);
      const tx = CX + u * spread + wob, hot = 1 - Math.abs(u);
      const g = ctx.createLinearGradient(CX, BURNER_Y, tx, top);
      const mid = lazy ? "#ff9a3a" : hot > 0.62 - flame * 0.4 ? "#ffa644" : "#4a7dff";
      g.addColorStop(0, rgbaOf(lazy ? "#ffb14a" : "#3f6dff", 0.75));
      g.addColorStop(0.45, rgbaOf(mid, 0.34 + flame * 0.2));
      g.addColorStop(1, rgbaOf(hot > 0.5 ? "#ffd08a" : mid, 0));
      ctx.fillStyle = g;
      const half = 13 + flame * 13;
      ctx.beginPath();
      ctx.moveTo(CX + u * 16 - 7, BURNER_Y);
      ctx.quadraticCurveTo(CX + u * spread * 0.4 - half, (BURNER_Y + top) / 2, tx - half, top);
      ctx.lineTo(tx + half, top);
      ctx.quadraticCurveTo(CX + u * spread * 0.4 + half, (BURNER_Y + top) / 2, CX + u * 16 + 7, BURNER_Y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 0.55 + flame * 0.4;
    ctx.drawImage(glowSprite("#ffb05a"), CX - spread * 1.25, top - 46, spread * 2.5, 92);
    ctx.restore();
  }

  private drawLiquid(flame: number, dt: number): void {
    const { ctx, time } = this;
    ctx.save();
    flaskPath(ctx, 1, RIM_Y);
    ctx.clip();
    const amp = Math.max(-13, Math.min(13, this.surface.value));
    const wave = (x: number) => SURFACE_Y + Math.sin(x * 0.03 + time * 2.2) * 2.2 + Math.cos((x - CX) * 0.024) * amp;
    const g = ctx.createLinearGradient(0, SURFACE_Y, 0, BASE_Y);
    g.addColorStop(0, "rgba(112, 188, 214, 0.2)");
    g.addColorStop(0.45, "rgba(44, 92, 124, 0.24)");
    g.addColorStop(1, `rgba(${Math.round(120 + flame * 135)}, ${Math.round(78 + flame * 42)}, 52, ${0.22 + flame * 0.34})`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, BASE_Y + 20);
    for (let x = CX - 190; x <= CX + 190; x += 19) ctx.lineTo(x, wave(x));
    ctx.lineTo(WORLD_W, SHOULDER_Y);
    ctx.lineTo(WORLD_W, BASE_Y + 20);
    ctx.fill();
    ctx.beginPath();
    for (let x = CX - 180; x <= CX + 180; x += 12) (x === CX - 180 ? ctx.moveTo(x, wave(x)) : ctx.lineTo(x, wave(x)));
    ctx.strokeStyle = "rgba(210, 242, 252, 0.55)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.strokeStyle = "rgba(220, 244, 252, 0.5)";
    ctx.lineWidth = 1.1;
    const live = 8 + Math.floor(flame * (this.bubbles.length - 8));
    for (let i = 0; i < live; i++) {
      const b = this.bubbles[i];
      b.y -= (b.v * (0.5 + flame * 1.6) * dt) / (BASE_Y - SURFACE_Y);
      if (b.y < 0) { b.y = 1; b.x = Math.random(); }
      const y = SURFACE_Y + Math.min(1, b.y) * (BASE_Y - SURFACE_Y);
      const x = CX + (b.x * 2 - 1) * (halfWidthAt(y) - 24) + Math.sin(time * 3 + b.p) * 4;
      ctx.globalAlpha = Math.min(1, (1 - Math.min(1, b.y)) * 6, 0.75);
      ctx.beginPath();
      ctx.arc(x, y, b.r * (0.7 + flame * 0.5), 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawGlow(b: Body): void {
    const s = SPECIES[b.species];
    const hot = Math.min(1, b.hot / 1.6);
    const base = s.material === "gas" ? 0.42 : s.material === "liquid" ? 0.3 : 0.16;
    const d = b.r * (3.1 + hot * 1.2);
    this.ctx.globalAlpha = base + hot * 0.45;
    this.ctx.drawImage(glowSprite(hot > 0.2 ? "#ff9a4a" : s.glow), b.x - d / 2, b.y - d / 2, d, d);
    this.ctx.globalAlpha = 1;
  }

  private zap(x1: number, y1: number, x2: number, y2: number, color: string, alpha: number, width: number): void {
    const { ctx } = this;
    const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy) || 1;
    const steps = Math.max(3, Math.round(d / 14));
    // Re-seeding 18 times a second reads as electricity without strobing.
    const seed = Math.floor(this.time * 18) + x1;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    for (let i = 1; i < steps; i++) {
      const t = i / steps, off = Math.sin(seed * 12.7 + i * 47.3) * Math.min(9, d * 0.16) * Math.sin(t * Math.PI);
      ctx.lineTo(x1 + dx * t - (dy / d) * off, y1 + dy * t + (dx / d) * off);
    }
    ctx.lineTo(x2, y2);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = rgbaOf(color, 0.28 * alpha);
    ctx.lineWidth = width * 3.4;
    ctx.stroke();
    ctx.strokeStyle = `rgba(255, 246, 228, ${0.85 * alpha})`;
    ctx.lineWidth = width * 0.75;
    ctx.stroke();
  }

  private drawTether(t: Tether): void {
    const d = Math.hypot(t.b.x - t.a.x, t.b.y - t.a.y) || 1;
    const ux = (t.b.x - t.a.x) / d, uy = (t.b.y - t.a.y) / d;
    const pad = 0.62, live = t.fuse > 0;
    const color = t.starved ? "#c8703a" : live ? "#ffc26a" : t.fizz ? "#ffbe62" : SPECIES[t.needSpecies ?? t.a.species].glow;
    const alpha = live ? 0.65 + t.fuse * 0.35 : t.partial ? 0.76 + 0.16 * Math.sin(this.time * 7) : 0.42 * t.strength;
    const width = live ? 1.6 + t.fuse * 2.2 : t.partial ? 2.4 : 1.6;
    this.zap(t.a.x + ux * t.a.r * pad, t.a.y + uy * t.a.r * pad, t.b.x - ux * t.b.r * pad, t.b.y - uy * t.b.r * pad, color, alpha, width);
  }

  /** Countdown ring naming the missing reagent while a lean methane flame can still be saved. */
  private drawStarved(t: Tether): void {
    const { ctx } = this;
    const x = (t.a.x + t.b.x) / 2, y = (t.a.y + t.b.y) / 2;
    ctx.fillStyle = "rgba(16, 11, 9, 0.88)";
    ctx.beginPath();
    ctx.arc(x, y, 19, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "#ff8a4a";
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.arc(x, y, 19, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - t.fuse));
    ctx.stroke();
    this.label(t.need ?? "+O₂", x, y, 14, "#ffe6d2", null);
  }

  /** Floating stoichiometry pill naming the missing reagent(s) for a touching partial cluster. */
  private drawNeed(t: Tether): void {
    const text = t.need;
    if (!text) return;
    const { ctx } = this;
    const accent = SPECIES[t.needSpecies ?? t.a.species].glow;
    ctx.font = `700 13.5px ${FONT}`;
    const pw = Math.max(44, ctx.measureText(text).width + 18), ph = 24;
    const bob = prefersReducedMotion() ? 0 : Math.sin(this.time * 4.5 + t.a.id) * 2;
    const y = Math.max(RIM_Y + 26, Math.min(BASE_Y - 22, (t.a.y + t.b.y) / 2 - 14 + bob));
    const maxDx = Math.max(0, halfWidthAt(y) - pw / 2 - 10);
    const x = Math.max(CX - maxDx, Math.min(CX + maxDx, (t.a.x + t.b.x) / 2));
    const pulse = prefersReducedMotion() ? 0.92 : 0.78 + 0.22 * Math.sin(this.time * 5.2 + t.a.id);
    ctx.save();
    ctx.fillStyle = "rgba(14, 11, 10, 0.92)";
    ctx.strokeStyle = rgbaOf(accent, pulse);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(x - pw / 2, y - ph / 2, pw, ph, ph / 2);
    ctx.fill();
    ctx.stroke();
    this.label(text, x, y + 0.5, 13.5, "#fff6ea", null);
    ctx.restore();
  }

  private drawOrbs(sim: ExothermSim, k: number, ox: number, oy: number, flame: number, hover: boolean): void {
    const { ctx } = this;
    const orbs: OrbInstance[] = sim.bodies.map((b) => ({
      species: SPECIES[b.species], x: b.x * k + ox, y: b.y * k + oy, r: b.r * k, angle: b.angle,
      seed: (b.id * 1.37) % 20, hot: Math.min(1, b.hot / 1.6), alpha: Math.min(1, b.grow * 1.2),
    }));
    if (sim.phase === "play") {
      const cur = sim.current;
      if (cur) {
        const ready = 1 - Math.min(1, sim.cooldown / 0.36);
        orbs.push({ species: SPECIES[cur], x: sim.aimX * k + ox, y: this.hoverY() * k + oy, r: SPECIES[cur].radius * k * (0.55 + 0.45 * ready), angle: this.time * 0.4, seed: 3, hot: 0, alpha: hover || ready > 0.2 ? 1 : 0.6 });
      }
      sim.upcoming(2).forEach((id, i) => {
        orbs.push({ species: SPECIES[id], x: (NEXT_SPOT.x + (i ? 6 : 0)) * k + ox, y: (NEXT_SPOT.y + (i ? 62 : 0)) * k + oy, r: (i ? 15 : 24) * k, angle: 0.3, seed: 6 + i, hot: 0, alpha: i ? 0.8 : 1 });
      });
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const gpu = this.shader?.render({ width: this.canvas.width, height: this.canvas.height, time: this.time, flame, orbs });
    if (gpu) ctx.drawImage(gpu, 0, 0);
    else for (const o of orbs) paintOrb2D(ctx, o, this.time, flame);
  }

  private hoverY(): number { return RAIL_Y + Math.sin(this.time * 2.4) * 2.5; }

  private drawProngs(sim: ExothermSim): void {
    const toward = new Map<Body, number>();
    for (const t of sim.tethers) {
      if (!toward.has(t.a)) toward.set(t.a, Math.atan2(t.b.y - t.a.y, t.b.x - t.a.x));
      if (!toward.has(t.b)) toward.set(t.b, Math.atan2(t.a.y - t.b.y, t.a.x - t.b.x));
    }
    for (const b of sim.bodies) if (b.grow > 0.8) this.prongs(b.species, b.x, b.y, b.r, toward.get(b) ?? b.angle + this.time * 0.25, toward.has(b));
    if (sim.phase === "play" && sim.current) this.prongs(sim.current, sim.aimX, this.hoverY(), SPECIES[sim.current].radius, this.time * 0.6, false);
  }

  private prongs(id: SpeciesId, x: number, y: number, r: number, angle: number, live: boolean): void {
    const s = SPECIES[id];
    if (s.valence === 0) return;
    const { ctx } = this;
    ctx.lineCap = "round";
    ctx.strokeStyle = rgbaOf(s.glow, live ? 0.6 : 0.3);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, r + 4.5, 0, TAU);
    ctx.stroke();
    for (let i = 0; i < s.valence; i++) {
      const a = angle + (i / s.valence) * TAU, cx = Math.cos(a), cy = Math.sin(a);
      ctx.strokeStyle = live ? "#fff3d8" : rgbaOf(s.glow, 0.95);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x + cx * (r + 2), y + cy * (r + 2));
      ctx.lineTo(x + cx * (r + 7), y + cy * (r + 7));
      ctx.stroke();
      if (s.charge !== 0) this.label(s.charge > 0 ? "+" : "−", x + cx * (r + 14), y + cy * (r + 14), 15, "#fff3d8", "rgba(10, 8, 6, 0.8)");
    }
  }

  private label(text: string, x: number, y: number, size: number, color: string, halo: string | null): void {
    const { ctx } = this;
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (halo) {
      ctx.lineJoin = "round";
      ctx.strokeStyle = halo;
      ctx.lineWidth = Math.max(2.5, size * 0.2);
      ctx.strokeText(text, x, y);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  private drawLabel(id: SpeciesId, x: number, y: number, r: number, alpha: number): void {
    const f = SPECIES[id].formula;
    const size = r * (f.length >= 6 ? 0.5 : f.length >= 4 ? 0.58 : 0.74);
    this.ctx.globalAlpha = Math.min(1, alpha);
    this.label(f, x, y + size * 0.04, size, "#ffffff", "rgba(12, 9, 8, 0.72)");
    this.ctx.globalAlpha = 1;
  }

  private drawRail(sim: ExothermSim, hover: boolean): void {
    const { ctx } = this;
    const id = sim.current;
    if (id) {
      const x = sim.aimX, r = SPECIES[id].radius;
      let land = BASE_Y;
      for (const b of sim.bodies) if (Math.abs(b.x - x) < b.r + r * 0.4 && b.y > RIM_Y) land = Math.min(land, b.y - b.r);
      ctx.strokeStyle = rgbaOf(SPECIES[id].glow, hover ? 0.6 : 0.34);
      ctx.lineWidth = 2;
      ctx.setLineDash([2, 10]);
      ctx.lineCap = "round";
      ctx.lineDashOffset = -this.time * 26;
      ctx.beginPath();
      ctx.moveTo(x, RAIL_Y + r + 12);
      ctx.lineTo(x, Math.max(RAIL_Y + r + 14, land - 6));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = copper(ctx, x - 13, 0, x + 13, 0);
      ctx.beginPath();
      ctx.roundRect(x - 13, 5, 26, 18, 4);
      ctx.fill();
      this.drawLabel(id, x, this.hoverY(), r, 1);
    }
    const next = sim.upcoming(2);
    if (next.length === 0) return;
    ctx.strokeStyle = "rgba(240, 214, 184, 0.62)";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    // Two chasing arrows: the next orb can be swapped in.
    for (const base of [0, Math.PI]) {
      const a0 = base - 0.95, a1 = base + 0.95, R = 33;
      ctx.beginPath();
      ctx.arc(NEXT_SPOT.x, NEXT_SPOT.y, R, a0, a1);
      const ex = NEXT_SPOT.x + Math.cos(a1) * R, ey = NEXT_SPOT.y + Math.sin(a1) * R, dir = a1 + Math.PI / 2;
      ctx.moveTo(ex - Math.cos(dir - 0.6) * 8, ey - Math.sin(dir - 0.6) * 8);
      ctx.lineTo(ex, ey);
      ctx.lineTo(ex - Math.cos(dir + 0.6) * 8, ey - Math.sin(dir + 0.6) * 8);
      ctx.stroke();
    }
    this.drawLabel(next[0], NEXT_SPOT.x, NEXT_SPOT.y, 24, 1);
    if (next[1]) this.drawLabel(next[1], NEXT_SPOT.x + 6, NEXT_SPOT.y + 62, 16, 0.9);
  }

  private drawThermometer(sim: ExothermSim): void {
    const { ctx } = this;
    const { x, top, bottom } = THERMO;
    const t = Math.max(0, Math.min(1, sim.heat / 100)), y = bottom - (bottom - top) * t;
    const danger = t > 0.74;
    const pulse = danger ? 0.5 + 0.5 * Math.sin(this.time * 9) : 0;
    ctx.fillStyle = "rgba(14, 18, 24, 0.62)";
    ctx.strokeStyle = danger ? `rgba(255, 120, 70, ${0.6 + pulse * 0.4})` : "rgba(214, 236, 244, 0.5)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(x - 9, top - 14, 18, bottom - top + 20, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(255, 96, 56, 0.24)";
    ctx.fillRect(x - 7, top, 14, (bottom - top) * 0.25);
    const col = danger ? "#ff5a33" : t > 0.45 ? "#ffa03c" : "#4f8dff";
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.roundRect(x - 5, y, 10, bottom - y + 10, 5);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, bottom + 18, 18, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
    ctx.beginPath();
    ctx.arc(x - 6, bottom + 12, 4.5, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.35 + t * 0.4;
    ctx.drawImage(glowSprite(col), x - 48, bottom - 30, 96, 96);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "rgba(230, 240, 244, 0.6)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const ty = bottom - ((bottom - top) * i) / 8;
      ctx.moveTo(x + 13, ty);
      ctx.lineTo(x + (i % 2 ? 18 : 23), ty);
    }
    ctx.stroke();
    this.label(`${Math.round(sim.heat * 6 + 20)}°`, x, top - 30, 17, danger ? "#ffb59a" : "#eef4f6", "rgba(8, 10, 14, 0.7)");
  }

  private drawDanger(sim: ExothermSim): void {
    const { ctx } = this;
    const f = Math.min(1, sim.overflow / sim.overflowLimit);
    ctx.strokeStyle = `rgba(255, ${Math.round(150 - f * 90)}, ${Math.round(110 - f * 70)}, ${0.42 + f * 0.58})`;
    ctx.lineWidth = 1.8 + f * 2.4;
    ctx.setLineDash([9, 7]);
    ctx.beginPath();
    ctx.moveTo(CX - NECK_HALF + 4, DANGER_Y);
    ctx.lineTo(CX + NECK_HALF - 4, DANGER_Y);
    ctx.stroke();
    ctx.setLineDash([]);
    if (f <= 0) return;
    ctx.fillStyle = "rgba(255, 92, 52, 0.95)";
    ctx.fillRect(CX - (NECK_HALF - 6) * f, DANGER_Y - 2.5, (NECK_HALF - 6) * 2 * f, 5);
  }

  private drawShards(dt: number): void {
    const { ctx } = this;
    ctx.lineWidth = 1.4;
    for (const s of this.shards) {
      s.vy += 1100 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.a += s.va * dt;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.a);
      ctx.beginPath();
      s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = `rgba(190, 226, 240, ${0.12 + 0.14 * Math.abs(Math.cos(s.a * 2))})`;
      ctx.fill();
      ctx.strokeStyle = "rgba(240, 251, 255, 0.72)";
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawParticles(): void {
    const { ctx } = this;
    this.particles.forEachActive((p, alpha) => {
      ctx.globalAlpha = alpha;
      if (p.shape === "spark") {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size * 0.6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
        ctx.stroke();
        return;
      }
      ctx.fillStyle = p.color;
      ctx.beginPath();
      if (p.shape === "square") {
        const c = Math.cos(p.rotation) * p.size, s = Math.sin(p.rotation) * p.size;
        ctx.moveTo(p.x + c, p.y + s); ctx.lineTo(p.x - s, p.y + c); ctx.lineTo(p.x - c, p.y - s); ctx.lineTo(p.x + s, p.y - c);
      } else ctx.arc(p.x, p.y, p.size * 0.7, 0, TAU);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  private drawTexts(): void {
    const { ctx } = this;
    this.texts.forEachActive((t, alpha) => {
      const pop = t.life < 0.14 ? 0.6 + (t.life / 0.14) * 0.52 : 1.12 - Math.min(0.12, (t.life - 0.14) * 0.9);
      ctx.globalAlpha = Math.min(1, alpha * 1.5);
      this.label(t.text, t.x, t.y, 29 * t.scale * pop, t.color, "rgba(18, 8, 3, 0.85)");
    });
    ctx.globalAlpha = 1;
  }
}
