// Non-visual game-feel ("juice") helpers: hit-stop, quadratic trauma shake,
// damped 1D springs, and pre-allocated zero-GC ring-buffer pools.

export function prefersReducedMotion(): boolean {
  try {
    if (typeof document !== "undefined" && document.documentElement?.dataset?.reduceMotion === "on") return true;
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }
  } catch { /* non-DOM */ }
  return false;
}

export class HitstopController {
  private remaining = 0;
  trigger(durationSec: number): void {
    if (Number.isFinite(durationSec) && durationSec > this.remaining) this.remaining = durationSec;
  }
  step(dt: number): number {
    if (!Number.isFinite(dt) || dt <= 0) return 0;
    if (this.remaining <= 0) return dt;
    if (dt < this.remaining) { this.remaining -= dt; return 0; }
    const leftover = dt - this.remaining;
    this.remaining = 0;
    return leftover;
  }
  isActive(): boolean { return this.remaining > 0; }
  getRemaining(): number { return this.remaining; }
  reset(): void { this.remaining = 0; }
}

export interface ShakeOffset { readonly x: number; readonly y: number; readonly rotation: number; readonly intensity: number; }
export interface TraumaShakeOptions { maxOffsetPx?: number; maxAngleRad?: number; respectReducedMotion?: boolean; }
const ZERO_SHAKE: ShakeOffset = { x: 0, y: 0, rotation: 0, intensity: 0 };

/** Damped camera recoil using exact quadratic decay `(1 - t / d)^2` and reduced-motion gating. */
export class TraumaShake {
  private readonly maxOffsetPx: number;
  private readonly maxAngleRad: number;
  private readonly respectReducedMotion: boolean;
  private peak = 0;
  private elapsed = 0;
  private duration = 0;
  private phase = 0;
  private dirX = 0;
  private dirY = 0;
  private current: ShakeOffset = ZERO_SHAKE;

  constructor(opts: TraumaShakeOptions = {}) {
    this.maxOffsetPx = opts.maxOffsetPx ?? 7;
    this.maxAngleRad = opts.maxAngleRad ?? 0.012;
    this.respectReducedMotion = opts.respectReducedMotion ?? true;
  }

  add(amount: number, durationSec = 0.26, dirX = 0, dirY = 0): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (this.respectReducedMotion && prefersReducedMotion()) return;
    this.peak = Math.min(1, Math.max(this.current.intensity + amount, amount));
    this.elapsed = 0;
    this.duration = Math.max(0.04, Number.isFinite(durationSec) ? durationSec : 0.26);
    this.dirX = Number.isFinite(dirX) ? Math.max(-1, Math.min(1, dirX)) : 0;
    this.dirY = Number.isFinite(dirY) ? Math.max(-1, Math.min(1, dirY)) : 0;
  }

  step(dt: number): ShakeOffset {
    if ((this.respectReducedMotion && prefersReducedMotion()) || this.duration <= 0 || this.peak <= 0) {
      this.reset(); return this.current;
    }
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.elapsed += safeDt;
    if (this.elapsed >= this.duration) { this.reset(); return this.current; }
    const u = 1 - this.elapsed / this.duration;
    const intensity = this.peak * u * u;
    this.phase += safeDt * 62;
    const ox = Math.sin(this.phase * 1.13) * 0.72 + Math.cos(this.phase * 2.37) * 0.28;
    const oy = Math.cos(this.phase * 1.41) * 0.72 + Math.sin(this.phase * 2.09) * 0.28;
    const amp = this.maxOffsetPx * intensity;
    this.current = {
      x: (ox * 0.65 + this.dirX * 0.35) * amp,
      y: (oy * 0.65 + this.dirY * 0.35) * amp,
      rotation: Math.sin(this.phase * 0.91) * this.maxAngleRad * intensity,
      intensity,
    };
    return this.current;
  }

  getOffset(): ShakeOffset { return this.current; }
  isActive(): boolean { return this.current.intensity > 0 || (this.peak > 0 && this.elapsed < this.duration); }
  reset(): void { this.peak = 0; this.elapsed = 0; this.duration = 0; this.current = ZERO_SHAKE; }
}

/** Numerically stable 1D harmonic spring (critically damped or underdamped). */
export class Spring1D {
  value: number; velocity = 0; target: number; stiffness: number; damping: number;
  constructor(initial = 0, stiffness = 260, damping = 26) {
    this.value = initial; this.target = initial;
    this.stiffness = Math.max(1, stiffness); this.damping = Math.max(0.1, damping);
  }
  static critical(initial = 0, stiffness = 260): Spring1D {
    return new Spring1D(initial, stiffness, 2 * Math.sqrt(Math.max(1, stiffness)));
  }
  setTarget(target: number): void { if (Number.isFinite(target)) this.target = target; }
  impulse(dv: number): void { if (Number.isFinite(dv)) this.velocity += dv; }
  snap(v: number): void { if (Number.isFinite(v)) { this.value = v; this.target = v; this.velocity = 0; } }
  step(dt: number): number {
    if (!Number.isFinite(dt) || dt <= 0) return this.value;
    const clamped = Math.min(dt, 0.25);
    const steps = Math.max(1, Math.ceil(clamped * 120));
    const h = clamped / steps;
    for (let i = 0; i < steps; i++) {
      this.velocity += ((this.target - this.value) * this.stiffness - this.velocity * this.damping) * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }
  isSettled(eps = 0.001): boolean { return Math.abs(this.target - this.value) <= eps && Math.abs(this.velocity) <= eps; }
}

export interface FloatingTextItem {
  active: boolean; x: number; y: number; vy: number; text: string; color: string; scale: number; life: number; maxLife: number;
}

export class FloatingTextPool {
  private readonly items: FloatingTextItem[];
  private cursor = 0;
  constructor(capacity = 32) {
    this.items = Array.from({ length: Math.max(1, Math.floor(capacity)) }, () => ({
      active: false, x: 0, y: 0, vy: -38, text: "", color: "#f4f4f2", scale: 1, life: 0, maxLife: 0.75,
    }));
  }
  spawn(o: { x: number; y: number; text: string; color?: string; vy?: number; scale?: number; maxLife?: number }): void {
    const s = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.items.length;
    s.active = true; s.x = o.x; s.y = o.y; s.vy = o.vy ?? -42; s.text = o.text;
    s.color = o.color ?? "#f4f4f2"; s.scale = o.scale ?? 1; s.life = 0; s.maxLife = Math.max(0.05, o.maxLife ?? 0.78);
  }
  step(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const damp = Math.exp(-1.8 * dt);
    for (const it of this.items) {
      if (!it.active) continue;
      it.life += dt;
      if (it.life >= it.maxLife) { it.active = false; continue; }
      it.y += it.vy * dt; it.vy *= damp;
    }
  }
  forEachActive(fn: (item: Readonly<FloatingTextItem>, alpha: number) => void): void {
    for (const it of this.items) {
      if (!it.active) continue;
      const t = it.life / it.maxLife;
      fn(it, t < 0.16 ? t / 0.16 : Math.max(0, 1 - (t - 0.16) / 0.84));
    }
  }
  activeCount(): number { return this.items.reduce((n, it) => n + (it.active ? 1 : 0), 0); }
  clear(): void { for (const it of this.items) it.active = false; }
}

export type ParticleShape = "circle" | "square" | "spark";
export interface PooledParticle {
  active: boolean; x: number; y: number; vx: number; vy: number; gravity: number; drag: number;
  size: number; color: string; shape: ParticleShape; rotation: number; vRot: number; life: number; maxLife: number;
}

export class ParticlePool {
  private readonly items: PooledParticle[];
  private cursor = 0;
  constructor(capacity = 256) {
    this.items = Array.from({ length: Math.max(1, Math.floor(capacity)) }, () => ({
      active: false, x: 0, y: 0, vx: 0, vy: 0, gravity: 0, drag: 3, size: 3,
      color: "#f4f4f2", shape: "circle", rotation: 0, vRot: 0, life: 0, maxLife: 0.4,
    }));
  }
  spawn(o: Omit<Partial<PooledParticle>, "active" | "life"> & { x: number; y: number }): void {
    const p = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.items.length;
    p.active = true; p.x = o.x; p.y = o.y; p.vx = o.vx ?? 0; p.vy = o.vy ?? 0;
    p.gravity = o.gravity ?? 0; p.drag = o.drag ?? 3.2; p.size = o.size ?? 3;
    p.color = o.color ?? "#f4f4f2"; p.shape = o.shape ?? "circle";
    p.rotation = o.rotation ?? 0; p.vRot = o.vRot ?? 0; p.life = 0; p.maxLife = Math.max(0.04, o.maxLife ?? 0.45);
  }
  burst(o: {
    x: number; y: number; count: number; color?: string; colors?: readonly string[];
    speedMin?: number; speedMax?: number; sizeMin?: number; sizeMax?: number;
    gravity?: number; drag?: number; lifeMin?: number; lifeMax?: number; shape?: ParticleShape; rng?: () => number;
  }): void {
    const rand = o.rng ?? Math.random, count = Math.max(0, Math.floor(o.count));
    const palette = o.colors?.length ? o.colors : [o.color ?? "#f4f4f2"];
    const s0 = o.speedMin ?? 40, s1 = o.speedMax ?? 160, z0 = o.sizeMin ?? 2, z1 = o.sizeMax ?? 4.5;
    const l0 = o.lifeMin ?? 0.28, l1 = o.lifeMax ?? 0.62;
    for (let i = 0; i < count; i++) {
      const a = (i / Math.max(1, count)) * Math.PI * 2 + (rand() - 0.5) * 0.4, spd = s0 + rand() * (s1 - s0);
      this.spawn({
        x: o.x, y: o.y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, gravity: o.gravity ?? 0, drag: o.drag ?? 3.4,
        size: z0 + rand() * (z1 - z0), color: palette[i % palette.length], shape: o.shape ?? "circle",
        rotation: a, vRot: (rand() - 0.5) * 6, maxLife: l0 + rand() * (l1 - l0),
      });
    }
  }
  step(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (const p of this.items) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) { p.active = false; continue; }
      const d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vy = p.vy * d + p.gravity * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rotation += p.vRot * dt;
    }
  }
  forEachActive(fn: (particle: Readonly<PooledParticle>, alpha: number) => void): void {
    for (const p of this.items) if (p.active) fn(p, Math.max(0, 1 - p.life / p.maxLife));
  }
  activeCount(): number { return this.items.reduce((n, p) => n + (p.active ? 1 : 0), 0); }
  clear(): void { for (const p of this.items) p.active = false; }
}
