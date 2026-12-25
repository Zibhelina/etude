// Vector math helpers and analytical wind field for Aether Drift.
// Pure math with no DOM or rendering imports. Units are SI; Y is up and yaw 0 faces -Z.

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const vec = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
export const sub = (a: Vec3, b: Vec3): Vec3 => vec(a.x - b.x, a.y - b.y, a.z - b.z);
export const length = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
export const cross = (a: Vec3, b: Vec3): Vec3 => vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a) || 1;
  return vec(a.x / l, a.y / l, a.z / l);
};
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const smoothstep = (lo: number, hi: number, v: number) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};
export const wrapAngle = (a: number) => {
  const t = (a + Math.PI) % (Math.PI * 2);
  return (t < 0 ? t + Math.PI * 2 : t) - Math.PI;
};

// ---------------------------------------------------------------------------
// Wind field
// ---------------------------------------------------------------------------

/** Gaussian updraft column. Air accelerates upward over its height and spreads outward: ∇·v > 0. */
export interface Thermal {
  x: number;
  z: number;
  y0: number;
  y1: number;
  radius: number;
  strength: number;
}

/** Helical stream along a curved axis: tangential swirl (∇×v ≠ 0) plus an axial jet. */
export interface Vortex {
  path: readonly Vec3[];
  radius: number;
  swirl: number;
  axial: number;
}

/** Regional crosswind that strengthens with altitude: ∂v/∂y ≠ 0. */
export interface ShearZone {
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  wind: Vec3;
}

/** Cool, laminar air around a waterfall: low drag and a push along the flight path. */
export interface MistZone {
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface WindField {
  breeze: Vec3;
  thermals: readonly Thermal[];
  vortices: readonly Vortex[];
  shears: readonly ShearZone[];
  mists: readonly MistZone[];
}

export interface WindSample {
  /** Velocity of the air. */
  wind: Vec3;
  /** Along-axis part of the vortex jet, already included in `wind`. */
  jet: Vec3;
  /** Inward acceleration towards the low-pressure core of a vortex. */
  suction: Vec3;
  /** 0..1 presence of each feature, for the HUD, audio and drag. */
  thermal: number;
  curl: number;
  shear: number;
  mist: number;
}

export const EMPTY_WIND: WindField = { breeze: vec(), thermals: [], vortices: [], shears: [], mists: [] };

function thermalProfile(t: Thermal, y: number): number {
  const u = (y - t.y0) / (t.y1 - t.y0);
  if (u <= 0 || u >= 1) return 0;
  return smoothstep(0, 0.12, u) * (0.72 + 0.28 * u) * (1 - smoothstep(0.82, 1, u));
}

export function sampleWind(field: WindField, p: Vec3): WindSample {
  const out: WindSample = { wind: { ...field.breeze }, jet: vec(), suction: vec(), thermal: 0, curl: 0, shear: 0, mist: 0 };

  for (const t of field.thermals) {
    const dx = p.x - t.x;
    const dz = p.z - t.z;
    const r2 = (dx * dx + dz * dz) / (t.radius * t.radius);
    if (r2 > 6) continue;
    const g = Math.exp(-r2) * thermalProfile(t, p.y);
    out.wind.y += t.strength * g;
    // Entrained air spreads as it rises.
    out.wind.x += dx * 0.03 * g;
    out.wind.z += dz * 0.03 * g;
    out.thermal = Math.max(out.thermal, g);
  }

  for (const v of field.vortices) {
    let best = Infinity;
    let axis = vec();
    let off = vec();
    let along = 0;
    const segs = v.path.length - 1;
    for (let i = 0; i < segs; i++) {
      const a = v.path[i];
      const ab = sub(v.path[i + 1], a);
      const len2 = dot(ab, ab) || 1;
      const s = clamp(dot(sub(p, a), ab) / len2, 0, 1);
      const o = vec(p.x - a.x - ab.x * s, p.y - a.y - ab.y * s, p.z - a.z - ab.z * s);
      const d2 = dot(o, o);
      if (d2 < best) {
        best = d2;
        axis = ab;
        off = o;
        along = (i + s) / segs;
      }
    }
    const r2 = best / (v.radius * v.radius);
    if (r2 > 5) continue;
    axis = normalize(axis);
    const ends = smoothstep(0, 0.06, along) * (1 - smoothstep(0.94, 1, along));
    const g = Math.exp(-r2) * ends;
    // Solid-body rotation in the core, decaying outside: v_t = ω × r.
    const tangent = cross(axis, off);
    const omega = (v.swirl / v.radius) * 1.65 * g;
    const jet = v.axial * g;
    out.wind.x += tangent.x * omega + axis.x * jet;
    out.wind.y += tangent.y * omega + axis.y * jet;
    out.wind.z += tangent.z * omega + axis.z * jet;
    out.jet.x += axis.x * jet;
    out.jet.y += axis.y * jet;
    out.jet.z += axis.z * jet;
    const pull = 0.55 * g;
    out.suction.x -= off.x * pull;
    out.suction.y -= off.y * pull;
    out.suction.z -= off.z * pull;
    out.curl = Math.max(out.curl, g);
  }

  for (const s of field.shears) {
    const dx = p.x - s.x;
    const dz = p.z - s.z;
    const dy = (p.y - s.y) / s.height;
    const r2 = (dx * dx + dz * dz) / (s.radius * s.radius);
    if (r2 > 5 || dy < -3) continue;
    const g = Math.exp(-r2) * (0.5 + 0.5 * Math.tanh(dy * 1.4));
    out.wind.x += s.wind.x * g;
    out.wind.y += s.wind.y * g;
    out.wind.z += s.wind.z * g;
    out.shear = Math.max(out.shear, g);
  }

  for (const m of field.mists) {
    const d2 = (p.x - m.x) ** 2 + (p.z - m.z) ** 2 + ((p.y - m.y) * 0.45) ** 2;
    out.mist = Math.max(out.mist, Math.exp(-d2 / (m.radius * m.radius)));
  }
  return out;
}

export function divergence(field: WindField, p: Vec3, h = 0.5): number {
  const w = (x: number, y: number, z: number) => sampleWind(field, vec(p.x + x, p.y + y, p.z + z)).wind;
  return (w(h, 0, 0).x - w(-h, 0, 0).x + w(0, h, 0).y - w(0, -h, 0).y + w(0, 0, h).z - w(0, 0, -h).z) / (2 * h);
}

export function curl(field: WindField, p: Vec3, h = 0.5): Vec3 {
  const w = (x: number, y: number, z: number) => sampleWind(field, vec(p.x + x, p.y + y, p.z + z)).wind;
  const dx = sub(w(h, 0, 0), w(-h, 0, 0));
  const dy = sub(w(0, h, 0), w(0, -h, 0));
  const dz = sub(w(0, 0, h), w(0, 0, -h));
  const k = 1 / (2 * h);
  return vec((dy.z - dz.y) * k, (dz.x - dx.z) * k, (dx.y - dy.x) * k);
}

/** Follow the wind from `start` with midpoint steps of roughly constant length. */
export function traceStreamline(field: WindField, start: Vec3, steps: number, stepLength: number): Vec3[] {
  const pts: Vec3[] = [{ ...start }];
  let p = start;
  for (let i = 0; i < steps; i++) {
    const a = sampleWind(field, p).wind;
    if (length(a) < 0.05) break;
    const da = normalize(a);
    const mid = vec(p.x + da.x * stepLength * 0.5, p.y + da.y * stepLength * 0.5, p.z + da.z * stepLength * 0.5);
    const db = normalize(sampleWind(field, mid).wind);
    p = vec(p.x + db.x * stepLength, p.y + db.y * stepLength, p.z + db.z * stepLength);
    pts.push(p);
  }
  return pts;
}

export function catmull(points: readonly Vec3[], perSegment: number): Vec3[] {
  const out: Vec3[] = [];
  const at = (i: number) => points[clamp(i, 0, points.length - 1)];
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < perSegment; k++) {
      const t = k / perSegment;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      out.push(vec(f(p0.x, p1.x, p2.x, p3.x), f(p0.y, p1.y, p2.y, p3.y), f(p0.z, p1.z, p2.z, p3.z)));
    }
  }
  out.push({ ...points[points.length - 1] });
  return out;
}
