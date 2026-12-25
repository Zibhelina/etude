// Pure geometric optics for Lumina Grove: reflection, Snell refraction with dispersion, thin lenses, dichroic gates.
// Everything lives on the horizontal shrine plane. An angle `a` points along (cos a, sin a) in (x, z).

export type Band = "red" | "green" | "blue";
export type PieceKind = "mirror" | "prism" | "lens" | "gate";

export const RED = 1;
export const GREEN = 2;
export const BLUE = 4;
export const WHITE = RED | GREEN | BLUE;

export interface BandInfo {
  readonly band: Band;
  readonly mask: number;
  readonly wavelengthNm: number;
  /** Refractive index of the shrine glass at this wavelength. */
  readonly n: number;
}

export const BANDS: readonly BandInfo[] = [
  { band: "red", mask: RED, wavelengthNm: 650, n: 1.51 },
  { band: "green", mask: GREEN, wavelengthNm: 532, n: 1.53 },
  { band: "blue", mask: BLUE, wavelengthNm: 460, n: 1.56 },
];

export const N_AIR = 1;
export const MAX_INTERACTIONS = 16;
export const BEAM_HALF_WIDTH = 0.13;
export const MIRROR_HALF = 0.62;
export const GATE_HALF = 0.62;
export const LENS_HALF = 0.62;
export const PRISM_R = 0.8;
export const TARGET_R = 0.3;
/** Playable half extents of the clearing. Beams fade out past `REACH`. */
export const BOARD = { x: 7, z: 4.3 } as const;
const REACH = 11;
const EPS = 1e-6;
/** Tightest spot the hearth crystal can resolve; caps the concentration factor. */
const MIN_SPOT = 0.04;
const MIRROR_REFLECTANCE = 0.98;
const GLASS_TRANSMITTANCE = 0.97;
const LIT_POWER = 0.5;
const PURITY_LIMIT = 0.2;

export interface Emitter {
  readonly x: number;
  readonly z: number;
  readonly angle: number;
  readonly mask?: number;
}

export interface Piece {
  readonly id: string;
  readonly kind: PieceKind;
  x: number;
  z: number;
  /** Mirror, gate, lens: direction of the surface. Prism: direction of its first vertex. */
  angle: number;
  /** Gate only: transmitted bands. Everything else is reflected. */
  readonly mask?: number;
  /** Lens only: focal length. */
  readonly focal?: number;
}

export interface Target {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  /** Bands this lantern needs. A single-colour lantern rejects impure light. */
  readonly mask: number;
  /** Minimum concentration (1 = unfocused moonbeam). Ancient hearths need a focal point. */
  readonly focus?: number;
  /** Crystal lanterns let the beam continue. */
  readonly pass?: boolean;
}

export interface Blocker {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

export interface OpticalScene {
  readonly emitters: readonly Emitter[];
  readonly pieces: readonly Piece[];
  readonly targets: readonly Target[];
  readonly blockers: readonly Blocker[];
}

export interface Level extends OpticalScene {
  readonly id: string;
  readonly pieces: readonly Piece[];
  /** Proven solution: piece id to angle in radians. */
  readonly solution: Readonly<Record<string, number>>;
  readonly hero: { readonly x: number; readonly z: number };
}

export interface BeamSegment {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  readonly mask: number;
  readonly power: number;
  /** Path length from the emitter to the segment start. */
  readonly dist: number;
  /** Index inside the parallel bundle: -1, 0, 1. */
  readonly sub: number;
  readonly insideGlass: boolean;
  /** True when the beam leaves the grove instead of hitting something. */
  readonly open: boolean;
}

export type InteractionKind = "reflect" | "refract-in" | "refract-out" | "total-internal" | "focus" | "transmit" | "absorb";

export interface Interaction {
  readonly pieceId: string | null;
  readonly kind: InteractionKind;
  readonly x: number;
  readonly z: number;
  readonly mask: number;
  readonly sub: number;
  /** Angles from the surface normal, radians. */
  readonly thetaIn: number;
  readonly thetaOut: number;
  readonly dirIn: number;
  readonly dirOut: number;
}

export interface TargetState {
  readonly id: string;
  readonly lit: boolean;
  /** 0 to 1 progress toward ignition, for the glow. */
  readonly charge: number;
  readonly concentration: number;
  readonly power: readonly [number, number, number];
}

export interface TraceResult {
  readonly segments: readonly BeamSegment[];
  readonly interactions: readonly Interaction[];
  readonly targets: readonly TargetState[];
  readonly solved: boolean;
}

interface Vec {
  x: number;
  z: number;
}

// ---------------------------------------------------------------- laws

/** Mirror `d` about a surface with unit normal `n`. */
export function reflect(d: Vec, n: Vec): Vec {
  const k = 2 * (d.x * n.x + d.z * n.z);
  return { x: d.x - k * n.x, z: d.z - k * n.z };
}

/** Snell's law. `n` is the unit normal facing the incoming ray. Null means total internal reflection. */
export function refract(d: Vec, n: Vec, n1: number, n2: number): Vec | null {
  const eta = n1 / n2;
  const cosI = -(d.x * n.x + d.z * n.z);
  const sin2T = eta * eta * (1 - cosI * cosI);
  if (sin2T >= 1) return null;
  const k = eta * cosI - Math.sqrt(1 - sin2T);
  return { x: eta * d.x + k * n.x, z: eta * d.z + k * n.z };
}

/** Thin lens in its own frame: slope' = slope - h / f. */
export function lensSlope(slope: number, height: number, focal: number): number {
  return slope - height / focal;
}

/** Total deviation through an equilateral prism for incidence `i`, or null when the exit face reflects totally. */
export function prismDeviation(i: number, n: number): number | null {
  const apex = Math.PI / 3;
  const s = n * Math.sin(apex - Math.asin(Math.sin(i) / n));
  return Math.abs(s) >= 1 ? null : i + Math.asin(s) - apex;
}

/** Surface angle that sends light arriving from `from` at `at` on to `to`. */
export function mirrorAngleBetween(from: Vec, at: Vec, to: Vec): number {
  const a = Math.atan2(at.z - from.z, at.x - from.x);
  const b = Math.atan2(to.z - at.z, to.x - at.x);
  return normalizeAngle(Math.atan2(Math.sin(a) + Math.sin(b), Math.cos(a) + Math.cos(b)), Math.PI);
}

// ---------------------------------------------------------------- angles

/** Rotation that maps the piece onto itself. */
export function symmetryOf(kind: PieceKind): number {
  return kind === "prism" ? (Math.PI * 2) / 3 : Math.PI;
}

export function normalizeAngle(a: number, period = Math.PI * 2): number {
  const r = a % period;
  return r < 0 ? r + period : r;
}

/** Signed shortest difference `a - b` under the given symmetry. */
export function angleDelta(a: number, b: number, period = Math.PI * 2): number {
  const d = normalizeAngle(a - b, period);
  return d > period / 2 ? d - period : d;
}

const SNAP_HOLD = (1.6 * Math.PI) / 180;
const SNAP_REACH = (4 * Math.PI) / 180;

/** Soft magnet: holds inside a small window around each notch, then eases back to the raw angle without a jump. */
export function magnetize(raw: number, notches: readonly number[], period: number): { angle: number; held: boolean } {
  for (const notch of notches) {
    const d = angleDelta(raw, notch, period);
    const m = Math.abs(d);
    if (m <= SNAP_HOLD) return { angle: raw - d, held: true };
    if (m < SNAP_REACH) {
      const eased = ((m - SNAP_HOLD) * SNAP_REACH) / (SNAP_REACH - SNAP_HOLD);
      return { angle: raw - d + Math.sign(d) * eased, held: false };
    }
  }
  return { angle: raw, held: false };
}

// ---------------------------------------------------------------- tracing

interface Ray {
  x: number;
  z: number;
  dx: number;
  dz: number;
  mask: number;
  power: number;
  dist: number;
  sub: number;
  depth: number;
  prism: Piece | null;
}

type Hit =
  | { t: number; type: "segment"; piece: Piece; nx: number; nz: number; h: number }
  | { t: number; type: "face"; piece: Piece; nx: number; nz: number }
  | { t: number; type: "target"; target: Target; b: number }
  | { t: number; type: "blocker" };

function hitSegment(r: Ray, cx: number, cz: number, angle: number, half: number): { t: number; h: number } | null {
  const tx = Math.cos(angle);
  const tz = Math.sin(angle);
  const denom = r.dx * tz - r.dz * tx;
  if (Math.abs(denom) < 1e-9) return null;
  const ox = cx - r.x;
  const oz = cz - r.z;
  const t = (ox * tz - oz * tx) / denom;
  if (t < EPS) return null;
  const h = (r.x + r.dx * t - cx) * tx + (r.z + r.dz * t - cz) * tz;
  return Math.abs(h) <= half ? { t, h } : null;
}

function hitCircle(r: Ray, cx: number, cz: number, radius: number): { t: number; b: number } | null {
  const ox = cx - r.x;
  const oz = cz - r.z;
  const along = ox * r.dx + oz * r.dz;
  const b = ox * r.dz - oz * r.dx;
  if (Math.abs(b) >= radius) return null;
  const t = along - Math.sqrt(radius * radius - b * b);
  return t > EPS ? { t, b } : null;
}

/** The three faces of a prism as centre, tangent angle and outward normal. */
export function prismFaces(p: Piece): { x: number; z: number; tangent: number; nx: number; nz: number; half: number }[] {
  const inner = PRISM_R / 2;
  const half = (PRISM_R * Math.sqrt(3)) / 2;
  return [0, 1, 2].map((k) => {
    const a = p.angle + Math.PI / 3 + (k * Math.PI * 2) / 3;
    const nx = Math.cos(a);
    const nz = Math.sin(a);
    return { x: p.x + nx * inner, z: p.z + nz * inner, tangent: a + Math.PI / 2, nx, nz, half };
  });
}

function nearest(r: Ray, scene: OpticalScene): Hit | null {
  let best: Hit | null = null;
  const better = (t: number) => !best || t < best.t;

  const faces = (p: Piece, inside: boolean) => {
    for (const f of prismFaces(p)) {
      const facing = r.dx * f.nx + r.dz * f.nz;
      if (inside ? facing <= 0 : facing >= 0) continue;
      const h = hitSegment(r, f.x, f.z, f.tangent, f.half);
      if (h && better(h.t)) best = { t: h.t, type: "face", piece: p, nx: f.nx, nz: f.nz };
    }
  };

  if (r.prism) {
    faces(r.prism, true);
    return best;
  }
  for (const p of scene.pieces) {
    if (p.kind === "prism") {
      faces(p, false);
      continue;
    }
    const half = p.kind === "mirror" ? MIRROR_HALF : p.kind === "gate" ? GATE_HALF : LENS_HALF;
    const h = hitSegment(r, p.x, p.z, p.angle, half);
    if (h && better(h.t)) best = { t: h.t, type: "segment", piece: p, nx: -Math.sin(p.angle), nz: Math.cos(p.angle), h: h.h };
  }
  for (const target of scene.targets) {
    const h = hitCircle(r, target.x, target.z, TARGET_R);
    if (h && better(h.t)) best = { t: h.t, type: "target", target, b: h.b };
  }
  for (const b of scene.blockers) {
    const h = hitCircle(r, b.x, b.z, b.r);
    if (h && better(h.t)) best = { t: h.t, type: "blocker" };
  }
  return best;
}

/** Distance until the ray leaves the grove. */
function exitDistance(r: Ray): number {
  const tx = r.dx > EPS ? (REACH - r.x) / r.dx : r.dx < -EPS ? (-REACH - r.x) / r.dx : Infinity;
  const tz = r.dz > EPS ? (REACH - r.z) / r.dz : r.dz < -EPS ? (-REACH - r.z) / r.dz : Infinity;
  return Math.max(0, Math.min(tx, tz));
}

interface TargetHit {
  mask: number;
  power: number;
  sub: number;
  b: number;
}

function evaluateTarget(target: Target, hits: readonly TargetHit[]): TargetState {
  const power: [number, number, number] = [0, 0, 0];
  let concentration = 0;
  BANDS.forEach((info, i) => {
    const mine = hits.filter((h) => h.mask & info.mask);
    for (const h of mine) power[i] += h.power;
    // The whole bundle has to arrive before its spread says anything about focus.
    if (target.mask & info.mask && new Set(mine.map((h) => h.sub)).size === 3) {
      const offsets = mine.map((h) => h.b);
      const spread = Math.max(...offsets) - Math.min(...offsets);
      concentration = Math.max(concentration, (2 * BEAM_HALF_WIDTH) / Math.max(MIN_SPOT, spread));
    }
  });
  const wanted = BANDS.map((b, i) => (target.mask & b.mask ? power[i] : null)).filter((p): p is number => p !== null);
  const stray = BANDS.reduce((sum, b, i) => (target.mask & b.mask ? sum : sum + power[i]), 0);
  const feed = Math.min(1, Math.min(...wanted) / LIT_POWER);
  const pure = stray <= PURITY_LIMIT;
  const need = target.focus ?? 0;
  const focusFeed = need > 0 ? Math.min(1, concentration / need) : 1;
  const charge = pure ? feed * focusFeed : Math.min(0.25, feed);
  return { id: target.id, lit: pure && feed >= 1 && focusFeed >= 1, charge, concentration, power };
}

/** Trace every emitter. Terminates because each ray carries at most `MAX_INTERACTIONS` events. */
export function traceScene(scene: OpticalScene): TraceResult {
  const segments: BeamSegment[] = [];
  const interactions: Interaction[] = [];
  const hits = new Map<string, TargetHit[]>();
  const stack: Ray[] = [];

  for (const e of scene.emitters) {
    const dx = Math.cos(e.angle);
    const dz = Math.sin(e.angle);
    for (const sub of [-1, 0, 1]) {
      stack.push({
        x: e.x - dz * sub * BEAM_HALF_WIDTH,
        z: e.z + dx * sub * BEAM_HALF_WIDTH,
        dx,
        dz,
        mask: e.mask ?? WHITE,
        power: 1 / 3,
        dist: 0,
        sub,
        depth: 0,
        prism: null,
      });
    }
  }

  for (let r = stack.pop(); r; r = stack.pop()) {
    const ray = r;
    const hit = nearest(ray, scene);
    const limit = exitDistance(ray);
    const open = !hit || hit.t > limit;
    const t = open ? limit : hit.t;
    const x = ray.x + ray.dx * t;
    const z = ray.z + ray.dz * t;
    segments.push({ x0: ray.x, z0: ray.z, x1: x, z1: z, mask: ray.mask, power: ray.power, dist: ray.dist, sub: ray.sub, insideGlass: ray.prism !== null, open });
    if (open || !hit) continue;

    const dirIn = Math.atan2(ray.dz, ray.dx);
    const log = (pieceId: string | null, kind: InteractionKind, mask: number, nx: number, nz: number, out: Vec) => {
      const cosI = Math.min(1, Math.abs(ray.dx * nx + ray.dz * nz));
      const cosO = Math.min(1, Math.abs(out.x * nx + out.z * nz));
      interactions.push({
        pieceId, kind, x, z, mask, sub: ray.sub,
        thetaIn: Math.acos(cosI), thetaOut: Math.acos(cosO), dirIn, dirOut: Math.atan2(out.z, out.x),
      });
    };
    const spawn = (out: Vec, mask: number, loss: number, prism: Piece | null) => {
      if (ray.depth + 1 > MAX_INTERACTIONS) return;
      stack.push({
        x: x + out.x * EPS * 4, z: z + out.z * EPS * 4, dx: out.x, dz: out.z,
        mask, power: ray.power * loss, dist: ray.dist + t, sub: ray.sub, depth: ray.depth + 1, prism,
      });
    };
    const dir = { x: ray.dx, z: ray.dz };

    if (hit.type === "blocker") {
      log(null, "absorb", ray.mask, -ray.dx, -ray.dz, dir);
    } else if (hit.type === "target") {
      const list = hits.get(hit.target.id) ?? [];
      list.push({ mask: ray.mask, power: ray.power, sub: ray.sub, b: hit.b });
      hits.set(hit.target.id, list);
      log(null, "absorb", ray.mask, -ray.dx, -ray.dz, dir);
      if (hit.target.pass) {
        // Resume on the far side of the crystal so the same lantern is counted once.
        const chord = 2 * Math.sqrt(TARGET_R * TARGET_R - hit.b * hit.b);
        segments.push({ x0: x, z0: z, x1: x + ray.dx * chord, z1: z + ray.dz * chord, mask: ray.mask, power: ray.power, dist: ray.dist + t, sub: ray.sub, insideGlass: true, open: false });
        if (ray.depth + 1 <= MAX_INTERACTIONS) {
          stack.push({ ...ray, x: x + ray.dx * (chord + EPS * 4), z: z + ray.dz * (chord + EPS * 4), dist: ray.dist + t + chord, depth: ray.depth + 1 });
        }
      }
    } else if (hit.type === "face") {
      const inside = ray.prism !== null;
      const n = inside ? { x: -hit.nx, z: -hit.nz } : { x: hit.nx, z: hit.nz };
      for (const info of BANDS) {
        if (!(ray.mask & info.mask)) continue;
        const out = inside ? refract(dir, n, info.n, N_AIR) : refract(dir, n, N_AIR, info.n);
        if (out) {
          log(hit.piece.id, inside ? "refract-out" : "refract-in", info.mask, n.x, n.z, out);
          spawn(out, info.mask, GLASS_TRANSMITTANCE, inside ? null : hit.piece);
        } else {
          const back = reflect(dir, n);
          log(hit.piece.id, "total-internal", info.mask, n.x, n.z, back);
          spawn(back, info.mask, 1, hit.piece);
        }
      }
    } else if (hit.piece.kind === "lens") {
      const p = hit.piece;
      const side = Math.sign(dir.x * hit.nx + dir.z * hit.nz) || 1;
      const ax = { x: hit.nx * side, z: hit.nz * side };
      const tan = { x: Math.cos(p.angle), z: Math.sin(p.angle) };
      const along = dir.x * ax.x + dir.z * ax.z;
      const slope = lensSlope((dir.x * tan.x + dir.z * tan.z) / along, hit.h, p.focal ?? 3);
      const len = Math.hypot(1, slope);
      const out = { x: (ax.x + tan.x * slope) / len, z: (ax.z + tan.z * slope) / len };
      log(p.id, "focus", ray.mask, ax.x, ax.z, out);
      spawn(out, ray.mask, GLASS_TRANSMITTANCE, null);
    } else {
      const p = hit.piece;
      const through = p.kind === "gate" ? ray.mask & (p.mask ?? 0) : 0;
      const bounced = ray.mask & ~through;
      if (through) {
        log(p.id, "transmit", through, hit.nx, hit.nz, dir);
        spawn(dir, through, GLASS_TRANSMITTANCE, null);
      }
      if (bounced) {
        const out = reflect(dir, { x: hit.nx, z: hit.nz });
        log(p.id, "reflect", bounced, hit.nx, hit.nz, out);
        spawn(out, bounced, MIRROR_REFLECTANCE, null);
      }
    }
  }

  const targets = scene.targets.map((target) => evaluateTarget(target, hits.get(target.id) ?? []));
  return { segments, interactions, targets, solved: targets.length > 0 && targets.every((s) => s.lit) };
}

// ---------------------------------------------------------------- shrines

const deg = (d: number) => (d * Math.PI) / 180;

/** Piece angles below are the opening state; `solution` is replayed through the tracer by the test suite. */
export const LEVELS: readonly Level[] = [
  {
    id: "path",
    emitters: [{ x: -5.8, z: -2.6, angle: deg(0) }],
    pieces: [
      { id: "m1", kind: "mirror", x: 2.6, z: -2.6, angle: deg(36.3) },
    ],
    targets: [
      { id: "t1", x: -1.2, z: 2.9, mask: WHITE },
    ],
    blockers: [{ x: -3.4, z: 0.4, r: 0.75 }],
    solution: { m1: deg(62.3) },
    hero: { x: -0.4, z: 0.6 },
  },
  {
    id: "twin",
    emitters: [{ x: -5.8, z: 2.7, angle: deg(0) }],
    pieces: [
      { id: "m1", kind: "mirror", x: 4.6, z: 2.7, angle: deg(160.9) },
      { id: "m2", kind: "mirror", x: 3.6, z: -2.9, angle: deg(13.4) },
    ],
    targets: [
      { id: "t1", x: 4.1, z: -0.1, mask: WHITE, pass: true },
      { id: "t2", x: -4.4, z: -2.2, mask: WHITE },
    ],
    blockers: [{ x: -0.6, z: 0.2, r: 1 }],
    solution: { m1: deg(129.9), m2: deg(37.4) },
    hero: { x: -2.6, z: 1 },
  },
  {
    id: "prism",
    emitters: [{ x: -6, z: -2.4, angle: deg(0) }],
    pieces: [
      { id: "p1", kind: "prism", x: -2.4, z: -2.4, angle: deg(-5) },
    ],
    targets: [
      { id: "blue", x: 0.92, z: 2, mask: BLUE },
      { id: "green", x: 2.38, z: 2.51, mask: GREEN },
      { id: "red", x: 3.45, z: 2.99, mask: RED },
    ],
    blockers: [],
    solution: { p1: deg(33) },
    hero: { x: -3.4, z: 0.2 },
  },
  {
    id: "amber",
    emitters: [{ x: -5.8, z: 2.9, angle: deg(0) }],
    pieces: [
      { id: "m1", kind: "mirror", x: 3.8, z: 2.9, angle: deg(132.1) },
      { id: "l1", kind: "lens", x: 0.28, z: -0.07, angle: deg(188.2), focal: 3.77 },
    ],
    targets: [
      { id: "hearth", x: -2.6, z: -2.5, mask: WHITE, focus: 5 },
    ],
    blockers: [{ x: -3.2, z: 0.6, r: 0.7 }],
    solution: { m1: deg(110.1), l1: deg(130.2) },
    hero: { x: 0.4, z: 1 },
  },
  {
    id: "crossroads",
    emitters: [{ x: -6, z: -3.3, angle: deg(79.4) }],
    pieces: [
      { id: "m1", kind: "mirror", x: -4.8, z: 3.1, angle: deg(33.4) },
      { id: "p1", kind: "prism", x: -2, z: -0.3, angle: deg(136.5) },
      { id: "m2", kind: "mirror", x: 3.11, z: -0.15, angle: deg(85.5) },
    ],
    targets: [
      { id: "green", x: 4.71, z: -0.89, mask: GREEN },
      { id: "red", x: 6.46, z: -1.49, mask: RED },
      { id: "blue", x: 0.6, z: -3.3, mask: BLUE },
    ],
    blockers: [{ x: -1.2, z: -2.4, r: 0.6 }, { x: 0.6, z: 2.4, r: 0.7 }],
    solution: { m1: deg(14.4), p1: deg(102.5), m2: deg(118.5) },
    hero: { x: -2.6, z: 2.2 },
  },
  {
    id: "choir",
    emitters: [{ x: 6.2, z: -3.4, angle: deg(180) }],
    pieces: [
      { id: "m1", kind: "mirror", x: -4.6, z: -3.4, angle: deg(106.2) },
      { id: "p1", kind: "prism", x: -3.9, z: -0.9, angle: deg(81.4) },
      { id: "m2", kind: "mirror", x: 1.14, z: 1.4, angle: deg(199.7) },
      { id: "l1", kind: "lens", x: 3.14, z: -0.05, angle: deg(5), focal: 2.8 },
    ],
    targets: [
      { id: "green", x: 2.83, z: 2.94, mask: GREEN },
      { id: "red", x: 3.65, z: 3.92, mask: RED },
      { id: "hearth", x: 5.4, z: -1.7, mask: BLUE, focus: 5 },
    ],
    blockers: [{ x: -0.6, z: -1.9, r: 0.6 }],
    solution: { m1: deg(127.2), p1: deg(40.4), m2: deg(172.7), l1: deg(54) },
    hero: { x: -2.2, z: 2.6 },
  },
  {
    id: "cathedral",
    emitters: [{ x: 6.2, z: 3.5, angle: deg(180) }],
    pieces: [
      { id: "m1", kind: "mirror", x: -5, z: 3.5, angle: deg(61.1) },
      { id: "m2", kind: "mirror", x: -5.2, z: -3.1, angle: deg(107) },
      { id: "p1", kind: "prism", x: -1.8, z: -3, angle: deg(-1.3) },
      { id: "g1", kind: "gate", x: 1.37, z: 0.16, angle: deg(52.1), mask: GREEN },
    ],
    targets: [
      { id: "green", x: 2.88, z: 2.16, mask: GREEN },
      { id: "red", x: 5.4, z: -2.2, mask: RED },
      { id: "blue", x: 1.46, z: 1.72, mask: BLUE },
    ],
    blockers: [{ x: -2.6, z: 0.6, r: 0.7 }],
    solution: { m1: deg(44.1), m2: deg(135), p1: deg(34.7), g1: deg(8.1) },
    hero: { x: -3.6, z: 1.6 },
  },
  {
    id: "crown",
    emitters: [{ x: -6.2, z: -3.2, angle: deg(0) }],
    pieces: [
      { id: "g1", kind: "gate", x: -2, z: -3.2, angle: deg(81.9), mask: RED },
      { id: "m1", kind: "mirror", x: -5, z: 3, angle: deg(7.2) },
      { id: "p1", kind: "prism", x: -1.6, z: 0.2, angle: deg(150.5) },
      { id: "m2", kind: "mirror", x: 5.4, z: -3.2, angle: deg(29.1) },
      { id: "l1", kind: "lens", x: 5.07, z: -0.22, angle: deg(58.2), focal: 3.44 },
    ],
    targets: [
      { id: "hearth", x: 4.7, z: 3.2, mask: RED, focus: 5 },
      { id: "green", x: 3.34, z: 0.69, mask: GREEN },
      { id: "blue", x: 2.43, z: 1.12, mask: BLUE },
    ],
    blockers: [{ x: 1.4, z: -1.5, r: 0.8 }],
    solution: { g1: deg(57.9), m1: deg(38.2), p1: deg(113.5), m2: deg(48.1), l1: deg(6.2) },
    hero: { x: -2.8, z: 2.6 },
  },
];

export const SANDBOX: Level = {
  id: "sandbox",
  emitters: [{ x: -6, z: -1.6, angle: 0 }],
  pieces: [
    { id: "m1", kind: "mirror", x: -1.6, z: -1.6, angle: deg(38) },
    { id: "p1", kind: "prism", x: -0.6, z: 1.6, angle: deg(20) },
  ],
  targets: [
    { id: "red", x: 5.2, z: 2.6, mask: RED },
    { id: "green", x: 5.8, z: 0.4, mask: GREEN },
    { id: "blue", x: 5.2, z: -1.8, mask: BLUE },
  ],
  blockers: [],
  solution: {},
  hero: { x: -3.4, z: 1.8 },
};

/** Fresh, mutable copy of the pieces so play never touches the level data. */
export function clonePieces(level: Level): Piece[] {
  return level.pieces.map((p) => ({ ...p }));
}

export function applySolution(level: Level): Piece[] {
  return level.pieces.map((p) => ({ ...p, angle: level.solution[p.id] ?? p.angle }));
}

/** Angles worth resting on: the shrine's own alignment, or a 15 degree rose in the sandbox. */
export function notchesFor(level: Level, pieceId: string): readonly number[] {
  const own = level.solution[pieceId];
  return own === undefined ? SANDBOX_ROSE : [own];
}

const SANDBOX_ROSE: readonly number[] = Array.from({ length: 24 }, (_, i) => deg(i * 15));

export const SANDBOX_LIMIT = 12;
const PIECE_GAP = 1.15;

/** Clamp a sandbox piece onto the board and keep it from overlapping its neighbours. Null when there is no room. */
export function placePiece(scene: OpticalScene, id: string, x: number, z: number): { x: number; z: number } | null {
  const px = Math.max(-BOARD.x + 0.6, Math.min(BOARD.x - 0.6, x));
  const pz = Math.max(-BOARD.z + 0.5, Math.min(BOARD.z - 0.5, z));
  const others = [...scene.pieces.filter((p) => p.id !== id), ...scene.targets, ...scene.emitters];
  return others.every((o) => Math.hypot(o.x - px, o.z - pz) >= PIECE_GAP) ? { x: px, z: pz } : null;
}

/** Spiral outward from the clearing's centre to the first free spot. */
export function findFreeSpot(scene: OpticalScene): { x: number; z: number } | null {
  for (let i = 0; i < 160; i++) {
    const a = i * 2.399963;
    const r = 0.45 * Math.sqrt(i);
    const spot = placePiece(scene, "", Math.cos(a) * r, Math.sin(a) * r * 0.7);
    if (spot) return spot;
  }
  return null;
}
