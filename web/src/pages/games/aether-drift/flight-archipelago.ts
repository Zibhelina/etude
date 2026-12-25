// Archipelago layout, wind field instance, colliders, and courses for Aether Drift.
// Pure data and geometry helpers shared between the physics simulation and Three.js world builder.

import { catmull, clamp, normalize, sub, vec, type Vec3, type WindField } from "./flight-wind.ts";

// ---------------------------------------------------------------------------
// Archipelago
// ---------------------------------------------------------------------------

export interface Island {
  id: string;
  x: number;
  /** Altitude of the rim. */
  y: number;
  z: number;
  radius: number;
  depth: number;
  dome: number;
  seed: number;
}

export const ISLANDS: readonly Island[] = [
  { id: "haven", x: 0, y: 60, z: 260, radius: 62, depth: 82, dome: 5, seed: 1.3 },
  { id: "meadow", x: -190, y: 42, z: 60, radius: 70, depth: 84, dome: 7, seed: 2.9 },
  { id: "millhigh", x: -330, y: 76, z: -110, radius: 58, depth: 80, dome: 7, seed: 4.1 },
  { id: "millcrown", x: -210, y: 112, z: -250, radius: 54, depth: 92, dome: 7, seed: 5.7 },
  { id: "archwest", x: 60, y: 62, z: -60, radius: 56, depth: 86, dome: 4, seed: 7.7 },
  { id: "archeast", x: 230, y: 62, z: -110, radius: 60, depth: 92, dome: 4, seed: 8.2 },
  { id: "canyoneast", x: 330, y: 74, z: -330, radius: 78, depth: 124, dome: 10, seed: 9.9 },
  { id: "canyonwest", x: 150, y: 68, z: -420, radius: 72, depth: 118, dome: 8, seed: 11.4 },
  { id: "citadel", x: -60, y: 128, z: -470, radius: 74, depth: 128, dome: 8, seed: 12.6 },
];

export const islandById = (id: string): Island => {
  const found = ISLANDS.find((i) => i.id === id);
  if (!found) throw new Error(`Unknown island: ${id}`);
  return found;
};

export function islandRim(i: Island, angle: number): number {
  const s = i.seed;
  return i.radius * (1 + 0.065 * Math.sin(3 * angle + s) + 0.04 * Math.sin(5 * angle + s * 2.1) + 0.02 * Math.sin(11 * angle + s * 3.7));
}

/** Width of the rock at `t` (0 at the rim, 1 at the lowest tip) relative to the rim. */
export const islandTaper = (t: number) => (1 - clamp(t, 0, 1) ** 1.9) ** 0.9;

/** Meadow height above the rim. */
export function islandCap(i: Island, x: number, z: number): number {
  const dx = x - i.x;
  const dz = z - i.z;
  const d = Math.min(1, Math.hypot(dx, dz) / islandRim(i, Math.atan2(dz, dx)));
  const hills = 0.5 + 0.28 * Math.sin(dx * 0.075 + i.seed) + 0.22 * Math.sin(dz * 0.09 - i.seed * 1.7 + dx * 0.03);
  return i.dome * (1 - d * d) * (0.45 + 0.75 * hills);
}

export interface Collider {
  a: Vec3;
  b: Vec3;
  radius: number;
}

export interface Aqueduct {
  a: Vec3;
  b: Vec3;
  /** Altitude of the water channel. */
  deck: number;
  base: number;
  /** One wide arch, measured along the span, or none. */
  grand: { at: number; radius: number } | null;
}

const between = (from: Island, to: Island, s: number): Vec3 => {
  const d = Math.hypot(to.x - from.x, to.z - from.z);
  return vec(from.x + ((to.x - from.x) * s) / d, 0, from.z + ((to.z - from.z) * s) / d);
};
const archWest = islandById("archwest");
const archEast = islandById("archeast");

export const AQUEDUCTS: readonly Aqueduct[] = [
  { a: vec(0, 0, 300), b: vec(0, 0, 184), deck: 84, base: 58, grand: null },
  {
    a: between(archWest, archEast, 12),
    b: between(archWest, archEast, 166),
    deck: 94,
    base: 58,
    grand: { at: 75, radius: 28 },
  },
];

/** Free-standing arches on their own floating footings. */
export interface StoneGate {
  x: number;
  y: number;
  z: number;
  yaw: number;
  radius: number;
}

export const GATES: readonly StoneGate[] = [
  { x: 58, y: 86, z: -238, yaw: -0.92, radius: 20 },
  { x: -168, y: 146, z: -470, yaw: 0, radius: 21 },
];

export interface Windmill {
  island: string;
  dx: number;
  dz: number;
  height: number;
  facing: number;
}

export const WINDMILLS: readonly Windmill[] = [
  { island: "meadow", dx: 18, dz: 14, height: 26, facing: 0.9 },
  { island: "millhigh", dx: 8, dz: 10, height: 28, facing: 0.6 },
  { island: "millcrown", dx: -4, dz: 12, height: 26, facing: 0.35 },
  { island: "haven", dx: -30, dz: 8, height: 19, facing: 0.35 },
];

export interface Tower {
  island: string;
  dx: number;
  dz: number;
  height: number;
  radius: number;
}

export const TOWERS: readonly Tower[] = [
  { island: "citadel", dx: 0, dz: -6, height: 74, radius: 8.5 },
  { island: "citadel", dx: 25, dz: 10, height: 44, radius: 6 },
  { island: "citadel", dx: -25, dz: 12, height: 50, radius: 6 },
  { island: "citadel", dx: 20, dz: -30, height: 36, radius: 5.5 },
  { island: "citadel", dx: -22, dz: -28, height: 40, radius: 5.5 },
];

/** Angle around the island rim (atan2(dz, dx)) where water spills. */
export interface Waterfall {
  island: string;
  angle: number;
  width: number;
  drop: number;
}

export const WATERFALLS: readonly Waterfall[] = [
  { island: "canyoneast", angle: 2.72, width: 17, drop: 96 },
  { island: "canyoneast", angle: 3.42, width: 11, drop: 90 },
  { island: "canyonwest", angle: -0.5, width: 15, drop: 92 },
  { island: "canyonwest", angle: 0.3, width: 9, drop: 84 },
  { island: "archwest", angle: 1.15, width: 12, drop: 84 },
  { island: "meadow", angle: 0.55, width: 12, drop: 76 },
  { island: "citadel", angle: 1.2, width: 15, drop: 118 },
  { island: "millcrown", angle: 1.1, width: 9, drop: 88 },
];

function buildColliders(): Collider[] {
  const out: Collider[] = [];
  const at = (q: Aqueduct, s: number, y: number) => {
    const len = Math.hypot(q.b.x - q.a.x, q.b.z - q.a.z);
    return vec(q.a.x + ((q.b.x - q.a.x) * s) / len, y, q.a.z + ((q.b.z - q.a.z) * s) / len);
  };
  for (const q of AQUEDUCTS) {
    const len = Math.hypot(q.b.x - q.a.x, q.b.z - q.a.z);
    out.push({ a: at(q, 0, q.deck - 2), b: at(q, len, q.deck - 2), radius: 3.6 });
    const walls: [number, number][] = q.grand ? [[0, q.grand.at - q.grand.radius - 3], [q.grand.at + q.grand.radius + 3, len]] : [[0, len]];
    for (const [s0, s1] of walls) {
      for (let y = q.base + 3; y < q.deck - 4; y += 6) out.push({ a: at(q, s0, y), b: at(q, s1, y), radius: 3.2 });
    }
  }
  for (const g of GATES) {
    const r = g.radius + 2.4;
    const side = vec(Math.cos(g.yaw), 0, Math.sin(g.yaw));
    const pt = (a: number) => vec(g.x + side.x * Math.cos(a) * r, g.y + Math.sin(a) * r, g.z + side.z * Math.cos(a) * r);
    for (let k = 0; k < 7; k++) out.push({ a: pt((k / 7) * Math.PI), b: pt(((k + 1) / 7) * Math.PI), radius: 2.6 });
    for (const a of [0, Math.PI]) {
      const top = pt(a);
      out.push({ a: top, b: vec(top.x, top.y - 16, top.z), radius: 5 });
    }
  }
  const upright = (island: string, dx: number, dz: number, height: number, radius: number) => {
    const i = islandById(island);
    const x = i.x + dx;
    const z = i.z + dz;
    const y = i.y + islandCap(i, x, z);
    out.push({ a: vec(x, y, z), b: vec(x, y + height, z), radius });
  };
  for (const w of WINDMILLS) upright(w.island, w.dx, w.dz, w.height, 5.5);
  for (const t of TOWERS) upright(t.island, t.dx, t.dz, t.height, t.radius);
  return out;
}

export const COLLIDERS: readonly Collider[] = buildColliders();

export const waterfallTop = (w: Waterfall): Vec3 => {
  const i = islandById(w.island);
  const r = islandRim(i, w.angle);
  return vec(i.x + Math.cos(w.angle) * r, i.y, i.z + Math.sin(w.angle) * r);
};

export const CLOUD_LEVEL = -62;

/** The single wind field of the archipelago; every course flies through the same air. */
export const ARCHIPELAGO_WIND: WindField = {
  breeze: vec(1.2, 0, -0.5),
  thermals: [
    { x: -62, z: 92, y0: -55, y1: 175, radius: 36, strength: 15 },
    { x: -258, z: -28, y0: -55, y1: 200, radius: 38, strength: 17 },
    { x: -292, z: -200, y0: -40, y1: 245, radius: 36, strength: 18 },
    { x: 412, z: -205, y0: -55, y1: 205, radius: 40, strength: 17 },
    { x: 28, z: -345, y0: -40, y1: 255, radius: 38, strength: 18 },
    { x: 130, z: 110, y0: -55, y1: 170, radius: 36, strength: 15 },
  ],
  vortices: [
    { path: catmull([vec(168, 84, 6), vec(139, 74, -84), vec(116, 78, -172)], 7), radius: 17, swirl: 8, axial: 17 },
    { path: catmull([vec(230, 82, -214), vec(302, 84, -186), vec(330, 88, -112), vec(292, 94, -36)], 6), radius: 18, swirl: 8, axial: 16 },
    { path: catmull([vec(108, 88, -190), vec(58, 92, -238), vec(-8, 106, -290), vec(-84, 118, -312)], 6), radius: 18, swirl: 8, axial: 17 },
    { path: catmull([vec(34, 142, -390), vec(42, 146, -470), vec(6, 150, -566)], 7), radius: 17, swirl: 9, axial: 17 },
    { path: catmull([vec(-140, 150, -572), vec(-168, 152, -470), vec(-150, 152, -376)], 7), radius: 18, swirl: 9, axial: 17 },
  ],
  shears: [
    { x: -60, y: 165, z: -350, radius: 110, height: 40, wind: vec(9, 0, 2) },
    { x: -70, y: 160, z: -600, radius: 110, height: 40, wind: vec(-9, 0, 0) },
    { x: 60, y: 130, z: 60, radius: 120, height: 45, wind: vec(5, 0, -6) },
  ],
  mists: [
    { x: 247, y: 52, z: -300, radius: 40 },
    { x: 226, y: 42, z: -378, radius: 46 },
    { x: 262, y: 46, z: -432, radius: 36 },
    { x: 88, y: 48, z: 6, radius: 26 },
    { x: -128, y: 28, z: 102, radius: 26 },
  ],
};

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------

export interface Pose {
  position: Vec3;
  yaw: number;
  speed: number;
}

export interface Ring {
  center: Vec3;
  /** Unit direction of travel through the ring. */
  normal: Vec3;
  radius: number;
}

export type CourseId = "crossing" | "millstone" | "spiral" | "canyon" | "gale" | "grand";

export interface Course {
  id: CourseId;
  start: Pose;
  rings: readonly Ring[];
  /** Seconds for one, two and three stars, slowest first. */
  stars: readonly [number, number, number];
}

type RingSpot = readonly [x: number, y: number, z: number, radius?: number];

function makeCourse(id: CourseId, position: Vec3, speed: number, spots: readonly RingSpot[], stars: Course["stars"]): Course {
  const pts = [position, ...spots.map(([x, y, z]) => vec(x, y, z))];
  const rings = spots.map(([x, y, z, radius = 10], i): Ring => {
    const here = pts[i + 1];
    const into = normalize(sub(here, pts[i]));
    const next = pts[i + 2];
    const out = next ? normalize(sub(next, here)) : into;
    return { center: vec(x, y, z), normal: normalize(vec(into.x + out.x, (into.y + out.y) * 0.5, into.z + out.z)), radius };
  });
  const first = sub(pts[1], position);
  return { id, start: { position, yaw: Math.atan2(first.x, -first.z), speed }, rings, stars };
}

export const COURSES: readonly Course[] = [
  // The opening ring of both launch courses hangs clear above the broken aqueduct, whose coping tops out near 85.
  makeCourse("crossing", vec(0, 112, 318), 27, [
    [0, 104, 168, 12],
    [-36, 90, 112, 12],
    [-72, 92, 62, 12],
    [-82, 94, -14, 12],
    [-64, 88, -100, 12],
    [-20, 82, -176, 12],
  ], [60, 30, 20]),
  makeCourse("millstone", vec(-70, 88, 170), 27, [
    [-128, 76, 98, 11],
    [-204, 72, 18, 11],
    [-258, 92, -28, 12],
    [-316, 122, -88, 11],
    [-322, 122, -156, 11],
    [-288, 148, -204, 12],
    [-228, 164, -246, 11],
    [-150, 156, -262, 11],
  ], [70, 36, 24]),
  makeCourse("spiral", vec(196, 112, 112), 28, [
    [167, 86, 10, 11],
    [139, 73, -84, 11],
    [132, 78, -166, 11],
    [218, 84, -214, 12],
    [302, 86, -186, 11],
    [330, 90, -112, 11],
    [286, 102, -34, 12],
    [190, 112, -18, 12],
    [139, 114, -84, 12],
    [104, 96, -186, 12],
    [58, 89, -238, 11],
    [-40, 108, -300, 12],
  ], [100, 52, 34]),
  makeCourse("canyon", vec(118, 132, -168), 28, [
    [168, 106, -246, 11],
    [209, 76, -318, 11],
    [240, 60, -380, 10],
    [276, 52, -452, 11],
    [338, 54, -516, 12],
    [424, 60, -512, 12],
    [482, 68, -430, 12],
    [476, 78, -318, 12],
    [416, 104, -208, 13],
    [330, 126, -196, 12],
    [246, 112, -262, 12],
  ], [100, 54, 35]),
  makeCourse("gale", vec(150, 184, -262), 30, [
    [74, 158, -322, 11],
    [36, 146, -394, 11],
    [42, 148, -470, 10],
    [6, 152, -562, 11],
    [-70, 156, -604, 12],
    [-140, 152, -566, 11],
    [-168, 150, -470, 10],
    [-146, 154, -376, 11],
    [-60, 164, -350, 12],
    [22, 172, -346, 12],
    [104, 132, -290, 11],
  ], [95, 48, 31]),
  makeCourse("grand", vec(0, 113, 330), 28, [
    [0, 104, 170, 12],
    [-66, 88, 92, 12],
    [-150, 88, 28, 12],
    [-256, 100, -28, 12],
    [-318, 132, -96, 12],
    [-290, 150, -200, 12],
    [-206, 166, -266, 12],
    [-122, 160, -318, 12],
    [-20, 154, -346, 12],
    [38, 148, -410, 11],
    [40, 146, -492, 11],
    [96, 128, -548, 12],
    [212, 86, -550, 12],
    [290, 62, -470, 11],
    [240, 60, -380, 10],
    [214, 74, -318, 11],
    [232, 82, -226, 12],
    [306, 86, -196, 12],
    [330, 90, -112, 11],
    [286, 102, -34, 12],
    [196, 106, 50, 12],
    [112, 112, 118, 13],
    [36, 118, 196, 13],
  ], [220, 130, 90]),
];

export const courseById = (id: CourseId): Course => {
  const found = COURSES.find((c) => c.id === id);
  if (!found) throw new Error(`Unknown course: ${id}`);
  return found;
};

export const FREE_FLIGHT_START: Pose = { position: vec(0, 112, 350), yaw: 0, speed: 27 };
