// Pure flight model for Aether Drift: glider aerodynamics, run rules, and autopilot.
// Re-exports the analytical wind field and archipelago/course geometry so callers have one entry point.
// No rendering or DOM imports, so the same numbers drive the game, the visible streamlines and the unit tests.
//
// Units are SI. Y is up and yaw 0 faces -Z; positive yaw turns right.

import {
  ARCHIPELAGO_WIND,
  CLOUD_LEVEL,
  COLLIDERS,
  COURSES,
  FREE_FLIGHT_START,
  ISLANDS,
  islandCap,
  islandRim,
  islandTaper,
  type Course,
  type Pose,
  type Ring,
} from "./flight-archipelago.ts";
import {
  EMPTY_WIND,
  clamp,
  dot,
  length,
  normalize,
  sampleWind,
  smoothstep,
  sub,
  vec,
  wrapAngle,
  type Vec3,
  type WindField,
  type WindSample,
} from "./flight-wind.ts";

export {
  EMPTY_WIND,
  clamp,
  curl,
  divergence,
  sampleWind,
  traceStreamline,
  vec,
  wrapAngle,
  type MistZone,
  type ShearZone,
  type Thermal,
  type Vec3,
  type Vortex,
  type WindField,
  type WindSample,
} from "./flight-wind.ts";

export {
  AQUEDUCTS,
  ARCHIPELAGO_WIND,
  CLOUD_LEVEL,
  COLLIDERS,
  COURSES,
  FREE_FLIGHT_START,
  GATES,
  ISLANDS,
  TOWERS,
  WATERFALLS,
  WINDMILLS,
  courseById,
  islandById,
  islandCap,
  islandRim,
  islandTaper,
  waterfallTop,
  type Aqueduct,
  type Collider,
  type Course,
  type CourseId,
  type Island,
  type Pose,
  type Ring,
  type StoneGate,
  type Tower,
  type Waterfall,
  type Windmill,
} from "./flight-archipelago.ts";

// ---------------------------------------------------------------------------
// Aerodynamics
// ---------------------------------------------------------------------------

export const AERO = {
  gravity: 9.81,
  airDensity: 1.2,
  mass: 160,
  wingArea: 7,
  /** Lift coefficient at zero angle of attack (cambered wing) and its slope per radian. */
  cl0: 0.25,
  clSlope: 5,
  stallAlpha: 0.29,
  /** Parasitic drag, and the induced-drag factor in Cd = Cd0 + k Cl². */
  cd0: 0.024,
  inducedK: 0.045,
  /** Above this airspeed the linen flutters and drag climbs steeply. */
  flutterSpeed: 44,
  /** Bank limit at cruise and at speed. Fast air can carry the extra load of a tighter turn. */
  maxBank: 1.05,
  maxBankFast: 1.3,
  climbAngle: 0.62,
  diveAngle: 0.8,
  /** Hands-off flight path: a shallow glide. */
  glideAngle: -0.045,
  sideForce: 0.045,
  maxLoad: 46,
} as const;

/** ½ρS/m, so that acceleration = Q · V² · C. */
const Q = (0.5 * AERO.airDensity * AERO.wingArea) / AERO.mass;

export function liftCoefficient(alpha: number): number {
  const linear = AERO.cl0 + AERO.clSlope * alpha;
  const peak = AERO.cl0 + AERO.clSlope * AERO.stallAlpha;
  if (alpha > AERO.stallAlpha) return peak - (peak - 0.85) * smoothstep(0, 0.22, alpha - AERO.stallAlpha);
  return Math.max(linear, -0.9);
}

export function dragCoefficient(cl: number, airspeed: number): number {
  const over = Math.max(0, airspeed - AERO.flutterSpeed) / 12;
  return AERO.cd0 * (1 + over * over * 2.2) + AERO.inducedK * cl * cl;
}

/** Angle of attack that supports the glider at this speed and bank: L cos φ = mg. */
export function trimAlpha(airspeed: number, bank = 0): number {
  const cl = AERO.gravity / (Q * Math.max(airspeed, 6) ** 2 * Math.max(0.24, Math.cos(bank)));
  return clamp((cl - AERO.cl0) / AERO.clSlope, -0.045, AERO.stallAlpha + 0.03);
}

export const bankLimit = (airspeed: number) =>
  AERO.maxBank + (AERO.maxBankFast - AERO.maxBank) * smoothstep(26, 42, airspeed);

// ---------------------------------------------------------------------------
// Glider
// ---------------------------------------------------------------------------

export interface FlightInput {
  /** -1 nose down .. +1 nose up. */
  pitch: number;
  /** -1 left .. +1 right. */
  bank: number;
  /** Folds the wings: less lift, less drag. Releasing flares them. */
  tuck: boolean;
}

export const NEUTRAL_INPUT: FlightInput = { pitch: 0, bank: 0, tuck: false };

export interface GliderState {
  position: Vec3;
  velocity: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
  /** 0 spread .. 1 folded. */
  tuck: number;
  flare: number;
  stall: number;
  /** Seconds left of the updraft off the cloud tops. */
  gust: number;
  // Telemetry from the last step.
  airspeed: number;
  alpha: number;
  /** Lift acceleration in g. */
  load: number;
  /** 0..1 contact with an air cushion. */
  bump: number;
  sample: WindSample;
}

export function createGlider(pose: Pose): GliderState {
  const f = vec(Math.sin(pose.yaw), 0, -Math.cos(pose.yaw));
  return {
    position: { ...pose.position },
    velocity: vec(f.x * pose.speed, 0, f.z * pose.speed),
    yaw: pose.yaw,
    pitch: trimAlpha(pose.speed),
    roll: 0,
    tuck: 0,
    flare: 0,
    stall: 0,
    gust: 0,
    airspeed: pose.speed,
    alpha: trimAlpha(pose.speed),
    load: 1,
    bump: 0,
    sample: sampleWind(EMPTY_WIND, pose.position),
  };
}

/** Specific mechanical energy E = ½v² + gh, in J/kg. */
export const mechanicalEnergy = (g: GliderState) => 0.5 * dot(g.velocity, g.velocity) + AERO.gravity * g.position.y;

export interface BodyAxes {
  nose: Vec3;
  up: Vec3;
  right: Vec3;
}

export function bodyAxes(yaw: number, pitch: number, roll: number): BodyAxes {
  const [sy, cy, sp, cp, sr, cr] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch), Math.sin(roll), Math.cos(roll)];
  const nose = vec(sy * cp, sp, -cy * cp);
  const level = vec(cy, 0, sy);
  const upright = vec(-sy * sp, cp, cy * sp);
  return {
    nose,
    // Positive roll drops the right wing, which tilts lift to the right.
    up: vec(upright.x * cr + level.x * sr, upright.y * cr, upright.z * cr + level.z * sr),
    right: vec(level.x * cr - upright.x * sr, -upright.y * sr, level.z * cr - upright.z * sr),
  };
}

export interface StepOptions {
  field: WindField;
  /** Islands, stonework, the cloud floor and the edge of the map. */
  terrain: boolean;
}

export const WORLD_OPTIONS: StepOptions = { field: ARCHIPELAGO_WIND, terrain: true };

export function stepGlider(g: GliderState, input: FlightInput, dt: number, opts: StepOptions = WORLD_OPTIONS): void {
  const wind = sampleWind(opts.field, g.position);
  if (g.gust > 0) wind.wind.y += 30 * Math.min(1, g.gust * 1.5);
  g.sample = wind;

  // The jet is driven by a pressure gradient that also accelerates the glider, so it acts as thrust below
  // instead of as a tailwind that would rob the wings of airspeed.
  const air = vec(
    g.velocity.x - wind.wind.x + wind.jet.x,
    g.velocity.y - wind.wind.y + wind.jet.y,
    g.velocity.z - wind.wind.z + wind.jet.z,
  );
  const v = Math.max(0.5, length(air));

  const wasTucked = g.tuck > 0.6;
  g.tuck += ((input.tuck ? 1 : 0) - g.tuck) * (1 - Math.exp(-9 * dt));
  if (wasTucked && !input.tuck && g.flare <= 0) g.flare = 0.7;
  g.flare = Math.max(0, g.flare - dt);

  // Attitude. The stick asks for a flight-path angle and a bank; the controls add the trim that holds it.
  const slow = 1 - smoothstep(16, 23, v);
  const command = input.pitch >= 0 ? input.pitch * AERO.climbAngle : input.pitch * AERO.diveAngle;
  const handsOff = 1 - Math.min(1, Math.abs(input.pitch) * 3);
  let path = AERO.glideAngle + command - handsOff * slow * 0.3;
  path += (-0.55 - path) * g.stall;
  g.roll += (input.bank * bankLimit(v) - g.roll) * (1 - Math.exp(-4.6 * dt));
  const lead = trimAlpha(v, g.roll);
  const targetPitch = clamp(path + lead * Math.cos(g.roll), -1.15, 1);
  g.pitch += (targetPitch - g.pitch) * (1 - Math.exp(-(3.4 - 1.6 * g.stall) * dt));
  const course = Math.atan2(air.x, -air.z);
  // Feed the expected turn rate forward: chasing the airflow alone would lag and wash out the turn's angle of attack.
  const turnRate = Q * v * liftCoefficient(lead) * Math.sin(g.roll);
  const yawError = wrapAngle(course + lead * Math.sin(g.roll) - g.yaw);
  g.yaw = wrapAngle(g.yaw + clamp(turnRate + yawError * 7, -2.6, 2.6) * dt);

  const axes = bodyAxes(g.yaw, g.pitch, g.roll);
  const vhat = vec(air.x / v, air.y / v, air.z / v);
  const alpha = Math.atan2(-dot(air, axes.up), Math.max(0.1, dot(air, axes.nose)));
  g.alpha = alpha;
  const stalling = alpha > AERO.stallAlpha && v < 19 ? 1 : 0;
  g.stall = clamp(g.stall + (stalling ? 3 : v > 20 ? -2.4 : -0.5) * dt, 0, 1);

  // Lift is perpendicular to the relative airflow, in the plane of the body's up axis.
  const cl = liftCoefficient(alpha) * (1 - 0.42 * g.tuck) + (g.flare > 0 ? 0.32 * (g.flare / 0.7) : 0);
  const along = dot(axes.up, vhat);
  const lhat = normalize(vec(axes.up.x - vhat.x * along, axes.up.y - vhat.y * along, axes.up.z - vhat.z * along));
  const lift = clamp(Q * v * v * cl, -AERO.maxLoad, AERO.maxLoad);
  const drag = Q * v * v * dragCoefficient(cl, v) * (1 - 0.45 * g.tuck) * (1 - 0.75 * wind.mist);
  const slip = -AERO.sideForce * v * dot(air, axes.right);
  g.load = lift / AERO.gravity;

  const push = wind.mist * 7 * (1 - smoothstep(38, 52, v));
  const jet = 0.85 * (1 - smoothstep(36, 50, length(g.velocity)));
  g.velocity.x += (lhat.x * lift - vhat.x * (drag - push) + axes.right.x * slip + wind.jet.x * jet + wind.suction.x) * dt;
  g.velocity.y += (lhat.y * lift - vhat.y * (drag - push) + axes.right.y * slip + wind.jet.y * jet + wind.suction.y - AERO.gravity) * dt;
  g.velocity.z += (lhat.z * lift - vhat.z * (drag - push) + axes.right.z * slip + wind.jet.z * jet + wind.suction.z) * dt;

  g.position.x += g.velocity.x * dt;
  g.position.y += g.velocity.y * dt;
  g.position.z += g.velocity.z * dt;
  g.airspeed = v;

  g.bump = Math.max(0, g.bump - dt * 2.5);
  if (opts.terrain) applyTerrain(g, dt);
}

/** Air cushion: a spring that starts `reach` metres out, and a floor that is never crossed. */
function cushion(g: GliderState, n: Vec3, gap: number, reach: number, floor: number, dt: number): void {
  if (gap >= reach) return;
  const closing = dot(g.velocity, n);
  const depth = clamp((reach - gap) / (reach - floor), 0, 1);
  const accel = depth * depth * 60 + (closing < 0 ? -closing * depth * 7 : 0);
  let dv = accel * dt;
  if (gap < floor) {
    const fix = floor - gap;
    g.position.x += n.x * fix;
    g.position.y += n.y * fix;
    g.position.z += n.z * fix;
    if (closing < 0) dv = Math.max(dv, -closing * 1.15);
    g.bump = 1;
  }
  g.velocity.x += n.x * dv;
  g.velocity.y += n.y * dv;
  g.velocity.z += n.z * dv;
}

export const WORLD_CENTER = vec(20, 0, -130);
export const WORLD_RADIUS = 640;
export const WORLD_CEILING = 300;

function applyTerrain(g: GliderState, dt: number): void {
  const p = g.position;
  for (const i of ISLANDS) {
    const dx = p.x - i.x;
    const dz = p.z - i.z;
    const d = Math.hypot(dx, dz);
    if (d > i.radius * 1.15 + 8 || p.y < i.y - i.depth - 6) continue;
    const rim = islandRim(i, Math.atan2(dz, dx));
    const above = p.y - i.y;
    const wall = rim * islandTaper(-above / i.depth);
    if (d < rim && (above >= 0 || -above < wall - d)) {
      cushion(g, vec(0, 1, 0), above - islandCap(i, p.x, p.z), 6, 1.8, dt);
    } else if (above < 0) {
      cushion(g, vec(dx / (d || 1), 0, dz / (d || 1)), d - wall, 7, 2.5, dt);
    }
  }
  for (const c of COLLIDERS) {
    const ab = sub(c.b, c.a);
    const s = clamp(dot(sub(p, c.a), ab) / (dot(ab, ab) || 1), 0, 1);
    const off = vec(p.x - c.a.x - ab.x * s, p.y - c.a.y - ab.y * s, p.z - c.a.z - ab.z * s);
    const d = length(off);
    if (d > c.radius + 4) continue;
    cushion(g, d > 1e-4 ? vec(off.x / d, off.y / d, off.z / d) : vec(0, 1, 0), d - c.radius, 3.4, 1.6, dt);
  }

  // The cloud sea is a trampoline: warm air off the cloud tops throws the glider up and onwards.
  const floor = CLOUD_LEVEL + 34;
  if (p.y < floor && g.velocity.y < 10) g.gust = 2.6;
  if (g.gust > 0) {
    g.gust -= dt;
    if (p.y < floor) g.velocity.y += (floor - p.y) * 5 * dt;
    if (g.airspeed < 32) {
      g.velocity.x += Math.sin(g.yaw) * 22 * dt;
      g.velocity.z -= Math.cos(g.yaw) * 22 * dt;
    }
  }
  // A following breeze keeps a slow glider flying level, so running out of height is never the end of a run.
  const follow = 2.4 * (1 - smoothstep(19, 26, g.airspeed));
  g.velocity.x += Math.sin(g.yaw) * follow * dt;
  g.velocity.z -= Math.cos(g.yaw) * follow * dt;
  if (p.y > WORLD_CEILING) g.velocity.y -= (p.y - WORLD_CEILING) * 0.8 * dt;

  const ex = p.x - WORLD_CENTER.x;
  const ez = p.z - WORLD_CENTER.z;
  const e = Math.hypot(ex, ez);
  if (e > WORLD_RADIUS) {
    const back = Math.min(30, (e - WORLD_RADIUS) * 0.35);
    g.velocity.x -= (ex / e) * back * dt;
    g.velocity.z -= (ez / e) * back * dt;
  }
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

export const PHYSICS_STEP = 1 / 120;
/** Rings count slightly outside the brass so near misses still feel fair. */
export const RING_GRACE = 1.3;
export const MISS_PENALTY = 4;
/** How far ahead a ring can be threaded, skipping the ones before it. */
const SKIP_AHEAD = 2;
/** Flying past a ring this close counts it as missed and moves on, so nobody has to turn back for one. */
const PASS_BY = 60;
const RING_SURGE = 5;
const RING_SPEED_CAP = 38;

export type RunEvent = { type: "ring"; index: number; combo: number; missed: number } | { type: "miss"; index: number } | { type: "finish"; time: number } | { type: "bump" };

export interface Run {
  /** null in free flight. */
  course: Course | null;
  glider: GliderState;
  /** Next ring to thread. */
  next: number;
  combo: number;
  missed: number;
  /** Flight time without penalties. */
  clock: number;
  finished: boolean;
}

export function createRun(course: Course | null): Run {
  return {
    course,
    glider: createGlider(course ? course.start : FREE_FLIGHT_START),
    next: 0,
    combo: 0,
    missed: 0,
    clock: 0,
    finished: false,
  };
}

export const runTime = (run: Run) => run.clock + run.missed * MISS_PENALTY;

export function starsFor(course: Course, time: number): number {
  return course.stars.filter((limit) => time <= limit).length;
}

/** Distance from the ring's centre where the segment `a`→`b` crosses its plane forwards, or null if it doesn't. */
export function ringCrossing(ring: Ring, a: Vec3, b: Vec3): number | null {
  const da = dot(sub(a, ring.center), ring.normal);
  const db = dot(sub(b, ring.center), ring.normal);
  if (da > 0 || db <= 0) return null;
  const t = da / (da - db);
  const hit = vec(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
  return length(sub(hit, ring.center));
}

export const crossesRing = (ring: Ring, a: Vec3, b: Vec3): boolean => {
  const d = ringCrossing(ring, a, b);
  return d !== null && d <= ring.radius * RING_GRACE;
};

export function stepRun(run: Run, input: FlightInput, dt: number, events: RunEvent[]): void {
  const g = run.glider;
  const before = { ...g.position };
  const calm = g.bump < 0.5;
  stepGlider(g, input, dt);
  if (calm && g.bump >= 0.5) events.push({ type: "bump" });
  if (!run.course || run.finished) return;
  run.clock += dt;

  const rings = run.course.rings;
  const finish = () => {
    if (run.next < rings.length) return;
    run.finished = true;
    events.push({ type: "finish", time: runTime(run) });
  };
  for (let i = run.next; i < Math.min(rings.length, run.next + SKIP_AHEAD + 1); i++) {
    if (!crossesRing(rings[i], before, g.position)) continue;
    const missed = i - run.next;
    run.missed += missed;
    run.combo = missed ? 1 : run.combo + 1;
    run.next = i + 1;
    const speed = length(g.velocity);
    const gain = clamp(RING_SPEED_CAP - speed, 0, RING_SURGE) / (speed || 1);
    g.velocity.x += g.velocity.x * gain;
    g.velocity.y += g.velocity.y * gain;
    g.velocity.z += g.velocity.z * gain;
    events.push({ type: "ring", index: i, combo: run.combo, missed });
    finish();
    return;
  }
  const passed = ringCrossing(rings[run.next], before, g.position);
  if (passed !== null && passed <= PASS_BY) {
    events.push({ type: "miss", index: run.next });
    run.missed += 1;
    run.combo = 0;
    run.next += 1;
    finish();
  }
}

const FREE_TOUR: readonly Vec3[] = COURSES[COURSES.length - 1].rings.map((r) => r.center);

/** Steers towards the next ring. Flies the title-screen demo and proves in tests that every course can be flown. */
export function autopilot(run: Run): FlightInput {
  const g = run.glider;
  const ring = run.course?.rings[Math.min(run.next, run.course.rings.length - 1)];
  let aim: Vec3;
  if (ring) {
    // Aim ahead of the ring while far away so the glider arrives along its axis.
    const dist = length(sub(ring.center, g.position));
    const back = clamp(dist * 0.3 - 6, 0, 24);
    aim = vec(ring.center.x - ring.normal.x * back, ring.center.y - ring.normal.y * back * 0.5, ring.center.z - ring.normal.z * back);
    if (run.finished) aim = vec(ring.center.x + ring.normal.x * 400, ring.center.y, ring.center.z + ring.normal.z * 400);
  } else {
    if (length(sub(FREE_TOUR[run.next % FREE_TOUR.length], g.position)) < 30) run.next = (run.next + 1) % FREE_TOUR.length;
    aim = FREE_TOUR[run.next % FREE_TOUR.length];
  }
  const to = sub(aim, g.position);
  const flat = Math.hypot(to.x, to.z);
  const heading = Math.atan2(g.velocity.x, -g.velocity.z);
  const turn = wrapAngle(Math.atan2(to.x, -to.z) - heading);
  const want = Math.atan2(to.y, Math.max(flat, 4));
  const have = Math.atan2(g.velocity.y, Math.hypot(g.velocity.x, g.velocity.z));
  // A target inside the turning circle can't be reached by turning harder: extend first.
  const turnRadius = (g.airspeed * g.airspeed) / (AERO.gravity * Math.tan(bankLimit(g.airspeed)));
  const goal = ring?.center ?? aim;
  const off = Math.abs(wrapAngle(Math.atan2(goal.x - g.position.x, -(goal.z - g.position.z)) - heading));
  const inside = off > 1.1 && Math.hypot(goal.x - g.position.x, goal.z - g.position.z) < turnRadius * 2.1 * Math.sin(Math.min(off, Math.PI / 2));
  const path = want + (want - have) * 0.6 - AERO.glideAngle;
  const limit = smoothstep(14, 24, g.airspeed);
  const pitch = path >= 0 ? Math.min(path / AERO.climbAngle, limit) : path / AERO.diveAngle;
  return { pitch: clamp(pitch, -1, 1), bank: inside ? 0 : clamp(turn * 4, -1, 1), tuck: false };
}
