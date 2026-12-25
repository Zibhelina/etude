// Deterministic sled dynamics: energy-exact sliding, ballistic flight, impact loads, and wreckage.

import { cuspBetween, evalTrack, signedArea, signedCurvature, type TrackSpline } from "./spline.ts";
import {
  AIR_DRAG, G_LIMIT, GRAVITY, PERFECT_ANGLE, PERFECT_BOOST, RING_BOOST, RING_RADIUS, ROLL_FRICTION,
  START_SPEED, SUSPENSION,
  type Course, type CrashReason, type Insets, type Medals, type RunState, type View,
} from "./types.ts";

export const FIXED_DT = 1 / 240;
const MAX_RUN_TIME = 30;
const STALL_TIME = 0.9;

export function createRun(course: Course, spline: TrackSpline): RunState {
  const p = evalTrack(spline, spline.x0);
  return {
    course, spline, phase: "track", t: 0, x: spline.x0, y: p.y, v: START_SPEED, vx: 0, vy: 0,
    angle: Math.atan(p.d1), dir: 1, g: 0, peakG: 0, airTime: 0, reverseTime: 0, chain: 0, bestChain: 0,
    rings: course.rings.map(() => "pending"), crash: null, events: [],
  };
}

/** Peak load (in g) when suspension absorbs a normal impact speed: v_n^2 / (2 d g). */
export const impactLoad = (normalSpeed: number): number => (normalSpeed * normalSpeed) / (2 * SUSPENSION * GRAVITY);

/** Load from hitting a corner that turns the heading by `turn`. Only upward corners slam the skis. */
export function cuspLoad(speed: number, turn: number): number {
  if (turn <= 0) return 0;
  return impactLoad(speed * Math.sin(Math.min(turn, Math.PI / 2)));
}

function crash(run: RunState, reason: CrashReason, g: number): void {
  run.phase = "crashed";
  run.crash = reason;
  run.g = g;
  run.peakG = Math.max(run.peakG, g);
  run.vx = run.dir * run.v * Math.cos(run.angle);
  run.vy = run.dir * run.v * Math.sin(run.angle);
  run.events.push({ kind: "crash", reason, g });
}

function takeOff(run: RunState): void {
  run.phase = "air";
  run.airTime = 0;
  run.g = 0;
  run.vx = run.dir * run.v * Math.cos(run.angle);
  run.vy = run.dir * run.v * Math.sin(run.angle);
  run.events.push({ kind: "launch" });
}

function slide(run: RunState, dt: number): void {
  const { spline } = run;
  const p = evalTrack(spline, run.x);
  const cos = 1 / Math.sqrt(1 + p.d1 * p.d1);
  run.angle = Math.atan(p.d1);
  const centripetal = run.v * run.v * signedCurvature(p.d1, p.d2);
  const normal = GRAVITY * cos + centripetal;
  // A crest falling away faster than gravity can follow: the skis leave the stone.
  if (normal < 0) { takeOff(run); return; }
  run.g = Math.max(0, centripetal) / GRAVITY;
  run.peakG = Math.max(run.peakG, run.g);
  if (run.g > G_LIMIT) { crash(run, "gforce", run.g); return; }

  let nextX = Math.max(spline.x0, run.x + run.dir * run.v * cos * dt);
  const cusp = cuspBetween(spline, run.x, nextX);
  if (cusp) {
    if (cusp.turn < 0) {
      run.x = cusp.x + run.dir * 1e-6;
      run.y = cusp.y;
      takeOff(run);
      return;
    }
    const load = cuspLoad(run.v, cusp.turn);
    if (load > G_LIMIT || cusp.turn >= Math.PI / 2) {
      run.x = cusp.x;
      run.y = cusp.y;
      crash(run, "cusp", load);
      return;
    }
    run.g = load;
    run.peakG = Math.max(run.peakG, load);
    run.v *= Math.cos(cusp.turn);
    nextX = cusp.x + run.dir * 1e-6;
  }

  const nextY = evalTrack(spline, nextX).y;
  const ds = Math.hypot(nextX - run.x, nextY - run.y);
  // Work-energy step: with zero losses v^2/2 + g*y is conserved to rounding error.
  const losses = (ROLL_FRICTION * normal + AIR_DRAG * run.v * run.v) * ds;
  const v2 = run.v * run.v - 2 * GRAVITY * (nextY - run.y) - 2 * losses;
  if (v2 <= 0.01) {
    run.v = 0.1;
    run.dir = p.d1 > 0 ? -1 : 1;
    if (Math.abs(p.d1) < ROLL_FRICTION) crash(run, "stalled", 0);
    return;
  }
  run.v = Math.sqrt(v2);
  run.x = nextX;
  run.y = nextY;
}

function fly(run: RunState, dt: number): void {
  run.airTime += dt;
  const wind = run.course.updraft;
  const pull = wind && run.x >= wind.from && run.x <= wind.to ? GRAVITY - wind.lift : GRAVITY;
  run.x += run.vx * dt;
  run.y += run.vy * dt - 0.5 * pull * dt * dt;
  run.vy -= pull * dt;
  run.v = Math.hypot(run.vx, run.vy);
  run.angle = Math.atan2(run.vy, run.vx);
  const p = evalTrack(run.spline, run.x);
  if (run.y > p.y || run.x >= run.spline.x1) return;

  const cos = 1 / Math.sqrt(1 + p.d1 * p.d1);
  const sin = p.d1 * cos;
  const load = impactLoad(Math.max(0, run.vx * sin - run.vy * cos));
  const along = run.vx * cos + run.vy * sin;
  run.y = p.y;
  run.g = load;
  run.peakG = Math.max(run.peakG, load);
  if (load > G_LIMIT) { crash(run, "landing", load); return; }
  run.events.push({ kind: "land", g: load, airTime: run.airTime });
  run.phase = "track";
  run.dir = along < 0 ? -1 : 1;
  run.v = Math.max(0.1, Math.abs(along));
  run.angle = Math.atan(p.d1);
}

function passRings(run: RunState, fromX: number, fromY: number): void {
  const { rings } = run.course;
  for (let i = 0; i < rings.length; i++) {
    const ring = rings[i];
    if (run.rings[i] !== "pending" || fromX >= ring.x || run.x < ring.x) continue;
    const y = fromY + ((run.y - fromY) * (ring.x - fromX)) / (run.x - fromX);
    const offset = Math.abs((y - ring.y) * Math.cos(ring.angle));
    const outcome = offset > RING_RADIUS ? "missed" : Math.abs(run.angle - ring.angle) <= PERFECT_ANGLE ? "perfect" : "hit";
    run.rings[i] = outcome;
    run.chain = outcome === "perfect" ? run.chain + 1 : 0;
    run.bestChain = Math.max(run.bestChain, run.chain);
    if (outcome !== "missed") {
      const v = run.v + (outcome === "perfect" ? PERFECT_BOOST : RING_BOOST);
      if (run.phase === "air") {
        run.vx *= v / run.v;
        run.vy *= v / run.v;
      }
      run.v = v;
    }
    run.events.push({ kind: "ring", index: i, outcome, chain: run.chain });
  }
}

/** Advances one fixed step. Callers drain `run.events`. */
export function stepRun(run: RunState, dt = FIXED_DT): void {
  if (run.phase === "crashed" || run.phase === "finished") return;
  run.t += dt;
  const fromX = run.x;
  const fromY = run.y;
  if (run.phase === "air") fly(run, dt);
  else slide(run, dt);
  if (run.x > fromX) passRings(run, fromX, fromY);
  // `slide` and `fly` may have ended the run, which control-flow narrowing cannot see.
  if ((run.phase as RunState["phase"]) === "crashed") return;

  if (run.x >= run.spline.x1) {
    run.phase = "finished";
    run.events.push({ kind: "finish" });
    return;
  }
  run.reverseTime = run.dir < 0 ? run.reverseTime + dt : 0;
  if (run.reverseTime > STALL_TIME || run.t > MAX_RUN_TIME) crash(run, "stalled", 0);
}

export interface TracePoint {
  readonly t: number; readonly x: number; readonly y: number; readonly angle: number;
  readonly v: number; readonly g: number; readonly air: boolean;
}
export interface SimulatedRun { readonly run: RunState; readonly trace: readonly TracePoint[] }

/** Runs to completion and keeps one trace point per `every` steps. */
export function simulate(course: Course, spline: TrackSpline, every = 4): SimulatedRun {
  const run = createRun(course, spline);
  const trace: TracePoint[] = [];
  let held = 0;
  const over = () => run.phase === "crashed" || run.phase === "finished";
  for (let i = 0; !over(); i++) {
    stepRun(run);
    held = Math.max(held, run.g);
    if (i % every === 0 || over()) {
      trace.push({ t: run.t, x: run.x, y: run.y, angle: run.angle, v: run.v, g: held, air: run.phase === "air" });
      held = 0;
    }
  }
  return { run, trace };
}

/** Stress (load / limit) per evenly spaced x bin: simulated where the sled rode, energy bound elsewhere. */
export function trackStress(course: Course, sim: SimulatedRun, bins: number): Float32Array {
  const { spline } = sim.run;
  const out = new Float32Array(bins + 1).fill(-1);
  const span = spline.x1 - spline.x0;
  for (const p of sim.trace) {
    const i = Math.round(((p.x - spline.x0) / span) * bins);
    if (i >= 0 && i <= bins) out[i] = Math.max(out[i], p.air ? 0 : p.g / G_LIMIT);
  }
  const speed2 = (y: number) => Math.max(0, START_SPEED * START_SPEED + 2 * GRAVITY * (course.startY - y));
  for (let i = 0; i <= bins; i++) {
    if (out[i] >= 0) continue;
    const p = evalTrack(spline, spline.x0 + (span * i) / bins);
    out[i] = Math.max(0, (speed2(p.y) * signedCurvature(p.d1, p.d2)) / GRAVITY / G_LIMIT);
  }
  for (const c of spline.cusps) {
    const i = Math.round(((c.x - spline.x0) / span) * bins);
    // Downward corners are safe launch lips, so they only ever warn in amber.
    const stress = c.turn > 0 ? Math.max(0.6, cuspLoad(Math.sqrt(speed2(c.y)), c.turn) / G_LIMIT) : 0.6;
    for (let j = i - 1; j <= i + 1; j++) if (j >= 0 && j <= bins) out[j] = Math.max(out[j], stress);
  }
  return out;
}

export const clayLeft = (course: Course, spline: TrackSpline): number =>
  (course.clayBudget - signedArea(spline)) / course.clayBudget;

export function awardMedals(course: Course, run: RunState): Medals {
  const done = run.phase === "finished";
  return {
    speed: done && run.t <= course.parTime,
    clay: done && clayLeft(course, run.spline) >= course.parClay,
    chain: done && run.rings.every((r) => r === "perfect"),
  };
}

export function scoreRun(course: Course, run: RunState): number {
  if (run.phase !== "finished") return 0;
  const rings = run.rings.reduce((sum, r) => sum + (r === "perfect" ? 500 : r === "hit" ? 200 : 0), 0);
  const speed = Math.max(0, Math.min(1500, 1000 * (course.parTime / run.t)));
  const clay = Math.max(0, Math.min(1000, 800 * clayLeft(course, run.spline)));
  return Math.round(rings + speed + clay);
}

// ── Brachistochrone ghost ───────────────────────────────────────────────────

export interface Cycloid { readonly r: number; readonly phiEnd: number; readonly time: number; readonly startY: number }

/** Cycloid of fastest frictionless descent from rest at the start to the finish. */
export function solveCycloid(length: number, startY: number, finishY: number): Cycloid {
  const drop = startY - finishY;
  if (!(drop > 0) || !(length > 0)) throw new Error("The ghost needs a finish below the start");
  let lo = 1e-4;
  let hi = 2 * Math.PI - 1e-6;
  for (let i = 0; i < 80; i++) {
    const phi = (lo + hi) / 2;
    if ((phi - Math.sin(phi)) / (1 - Math.cos(phi)) < length / drop) lo = phi;
    else hi = phi;
  }
  const phiEnd = (lo + hi) / 2;
  const r = length / (phiEnd - Math.sin(phiEnd));
  return { r, phiEnd, time: phiEnd * Math.sqrt(r / GRAVITY), startY };
}

export function cycloidAt(c: Cycloid, t: number): { x: number; y: number; angle: number } {
  const phi = Math.max(0, Math.min(c.phiEnd, t * Math.sqrt(GRAVITY / c.r)));
  return {
    x: c.r * (phi - Math.sin(phi)),
    y: c.startY - c.r * (1 - Math.cos(phi)),
    angle: Math.atan2(-Math.sin(phi), Math.max(1e-6, 1 - Math.cos(phi))),
  };
}

// ── Wreckage ────────────────────────────────────────────────────────────────

/** `slice` is a sub-rectangle of the sled sprite (0..1), or null for a ceramic shard. */
export interface Debris {
  x: number; y: number; vx: number; vy: number; rot: number; vr: number;
  readonly size: number;
  readonly slice: readonly [number, number, number, number] | null;
}

const SLED_SLICES: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 0.3, 0.62], [0.3, 0, 0.3, 0.62], [0.6, 0, 0.4, 0.62], [0.14, 0.62, 0.42, 0.38], [0.56, 0.62, 0.42, 0.38],
];

export function createDebris(run: RunState, rng: () => number): Debris[] {
  const pieces: Debris[] = [];
  const cos = Math.cos(run.angle);
  const sin = Math.sin(run.angle);
  const add = (along: number, up: number, kick: number, size: number, slice: Debris["slice"]) => {
    pieces.push({
      x: run.x + along * cos - up * sin, y: run.y + along * sin + up * cos + 0.4,
      vx: run.vx * (0.45 + rng() * 0.4) + (rng() - 0.5) * kick,
      vy: Math.abs(run.vy) * 0.25 + 5 + rng() * kick, rot: run.angle, vr: (rng() - 0.5) * 14, size, slice,
    });
  };
  for (const s of SLED_SLICES) add((s[0] + s[2] / 2 - 0.5) * 10, (1 - s[1] - s[3] / 2) * 4, 10, 1, s);
  for (let i = 0; i < 16; i++) add((rng() - 0.5) * 6, rng() * 2, 22, 0.35 + rng() * 0.6, null);
  return pieces;
}

export function stepDebris(pieces: readonly Debris[], spline: TrackSpline, dt: number): void {
  for (const d of pieces) {
    d.vy -= GRAVITY * dt;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.rot += d.vr * dt;
    if (d.x < spline.x0 || d.x > spline.x1) continue;
    const p = evalTrack(spline, d.x);
    if (d.y > p.y + 0.3 || d.y < p.y - 3) continue;
    const cos = 1 / Math.sqrt(1 + p.d1 * p.d1);
    const sin = p.d1 * cos;
    const vn = d.vy * cos - d.vx * sin;
    d.y = p.y + 0.3;
    if (vn >= 0) continue;
    // Reflect the normal part with heavy loss and scrub the tangential slide.
    const vt = (d.vx * cos + d.vy * sin) * 0.82;
    const bounce = -vn * 0.42;
    d.vx = vt * cos - bounce * sin;
    d.vy = vt * sin + bounce * cos;
    d.vr *= 0.7;
  }
}

// ── Camera ──────────────────────────────────────────────────────────────────

export function fitView(course: Course, w: number, h: number, inset: Insets): View {
  // Generous side margins keep the start monolith, full sled, and finish spire in frame on phones.
  const margin = w < 640 ? 12 : 10;
  const left = -margin;
  const right = course.length + margin;
  const top = Math.max(course.startY + 14, 42);
  const bottom = -28;
  const availW = Math.max(80, w - inset.left - inset.right);
  const availH = Math.max(80, h - inset.top - inset.bottom);
  const scale = Math.min(availW / (right - left), availH / (top - bottom));
  const extraH = Math.max(0, availH - (top - bottom) * scale);
  // Portrait viewports have tall vertical slack; anchor higher to cut wasted upper sky while clearing the silo.
  const yBias = h > w ? 0.35 : 0.5;
  return {
    scale,
    ox: inset.left + availW / 2 - ((left + right) / 2) * scale,
    oy: inset.top + extraH * yBias + top * scale,
  };
}

/** Tighter framing that leads the sled while keeping the canyon edges in shot. */
export function chaseView(fit: View, w: number, h: number, run: RunState): View {
  const scale = Math.max(fit.scale * (run.phase === "crashed" ? 1.75 : 1.4), w / 78);
  const lead = run.phase === "crashed" ? 0 : Math.min(9, run.v * 0.24);
  return { scale, ox: w * 0.42 - (run.x + lead) * scale, oy: h * 0.5 + (run.y + 1) * scale };
}

export function easeView(view: View, target: View, dt: number, rate: number): void {
  const k = 1 - Math.exp(-rate * dt);
  view.scale += (target.scale - view.scale) * k;
  view.ox += (target.ox - view.ox) * k;
  view.oy += (target.oy - view.oy) * k;
}
