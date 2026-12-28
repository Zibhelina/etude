// Handcrafted landmarks of the valley: the marble Moon Bridge, the vermilion pavilion, the Jade Spirit Brush, and the
// sun and moon. The site layout and the geometry toolkit live here because every other builder places itself around them.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { createGlowParticleTexture, createPainterlySurfaceTexture, createSeededRng } from "../shared3d/studio3d";
import { MOON_POSITION, SUN_POSITION } from "./shaders";
import type { WorldAwakening } from "./types";

/** Metres, y = 0 at the river surface. */
export const SITE = {
  pavilion: new THREE.Vector3(6.2, 1.15, -2.6),
  bridgeFrom: new THREE.Vector3(-11.4, 0, 5),
  bridgeTo: new THREE.Vector3(1.4, 0, -0.6),
  /** Where the brush tip rests between strokes. */
  brush: new THREE.Vector3(0.4, 5.2, 2.6),
} as const;

/** The unseen scroll the spirit brush paints on: a square before the pavilion, turned to the calligraphy camera. */
export const SCROLL = { center: new THREE.Vector3(0.2, 5.8, 3.4), size: 4.8, yaw: -0.115 } as const;

/** Pad coordinates (0..1, y down) to that scroll, `depth` metres in front of it. */
export function scrollPoint(nx: number, ny: number, depth = 0): THREE.Vector3 {
  const across = (THREE.MathUtils.clamp(nx, -0.15, 1.15) - 0.5) * SCROLL.size;
  const [c, s] = [Math.cos(SCROLL.yaw), Math.sin(SCROLL.yaw)];
  const up = (0.5 - THREE.MathUtils.clamp(ny, -0.15, 1.15)) * SCROLL.size;
  return new THREE.Vector3(across * c + depth * s, up, depth * c - across * s).add(SCROLL.center);
}

// ---------------------------------------------------------------------------
// Geometry toolkit
// ---------------------------------------------------------------------------

export const TAU = Math.PI * 2;
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in -1..1. */
export function noise3(x: number, y: number, z: number): number {
  const [xi, yi, zi] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const ease = (t: number) => t * t * (3 - 2 * t);
  const [u, v, w] = [ease(x - xi), ease(y - yi), ease(z - zi)];
  const mix = THREE.MathUtils.lerp;
  const plane = (k: number) =>
    mix(mix(hash3(xi, yi, zi + k), hash3(xi + 1, yi, zi + k), u), mix(hash3(xi, yi + 1, zi + k), hash3(xi + 1, yi + 1, zi + k), u), v);
  return mix(plane(0), plane(1), w) * 2 - 1;
}

export type Tint = THREE.Color | ((p: THREE.Vector3, n: THREE.Vector3) => THREE.Color);

/** Collects vertex-tinted pieces and merges them into a single draw call. */
export class Pieces {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(source: THREE.BufferGeometry, matrix: THREE.Matrix4 | null, tint: Tint): this {
    const g = source.index ? source.toNonIndexed() : source.clone();
    source.dispose();
    if (matrix) g.applyMatrix4(matrix);
    for (const name of Object.keys(g.attributes)) {
      if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
    }
    const pos = g.getAttribute("position");
    const nor = g.getAttribute("normal");
    if (!g.getAttribute("uv")) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
    const colors = new Float32Array(pos.count * 3);
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const c = typeof tint === "function" ? tint(p.fromBufferAttribute(pos, i), n.fromBufferAttribute(nor, i)) : tint;
      c.toArray(colors, i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.parts.push(g);
    return this;
  }

  merge(): THREE.BufferGeometry {
    const out = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts.length = 0;
    if (!out) throw new Error("Shanshui: geometry pieces do not match");
    return out;
  }
}

export const place = (x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0, sx = 1, sy = sx, sz = sx): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, "YXZ")), new THREE.Vector3(sx, sy, sz));

/** Sphere pushed around by noise: boulders, foliage cores, buds. */
export function blob(radius: number, detail: number, rough: number, freq: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(radius, detail * 2, detail);
  const pos = g.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const k = 1 + rough * noise3((x / radius) * freq + seed, (y / radius) * freq, (z / radius) * freq - seed);
    pos.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Tube through `points` whose radius follows `radius(t)`, for branches, roof ridges, and carved shafts. */
export function taperedTube(points: readonly THREE.Vector3[], radius: (t: number) => number, sides = 7): THREE.BufferGeometry {
  const rows = points.length;
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3(1, 0, 0);
  const lift = new THREE.Vector3();
  for (let i = 0; i < rows; i++) {
    tangent.subVectors(points[Math.min(i + 1, rows - 1)], points[Math.max(i - 1, 0)]).normalize();
    if (Math.abs(side.dot(tangent)) > 0.95) side.set(0, 0, 1);
    side.addScaledVector(tangent, -side.dot(tangent)).normalize();
    lift.crossVectors(tangent, side);
    const r = radius(i / (rows - 1));
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * TAU;
      const [c, s] = [Math.cos(a) * r, Math.sin(a) * r];
      position.push(points[i].x + side.x * c + lift.x * s, points[i].y + side.y * c + lift.y * s, points[i].z + side.z * c + lift.z * s);
      uv.push(k / sides, i / (rows - 1));
      if (i < rows - 1 && k < sides) {
        const a0 = i * (sides + 1) + k;
        index.push(a0, a0 + 1, a0 + sides + 1, a0 + 1, a0 + sides + 2, a0 + sides + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Instance matrices (and optional tints) gathered on the CPU, then baked into one InstancedMesh. */
export class Scatter {
  readonly matrices: THREE.Matrix4[] = [];
  private readonly tints: THREE.Color[] = [];
  private readonly roots: number[] = [];

  add(matrix: THREE.Matrix4, tint?: THREE.Color, root?: readonly [number, number, number, number]): void {
    this.matrices.push(matrix);
    if (tint) this.tints.push(tint);
    if (root) this.roots.push(...root);
  }

  build(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, this.matrices.length);
    this.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    if (this.tints.length === this.matrices.length) this.tints.forEach((c, i) => mesh.setColorAt(i, c));
    if (this.roots.length === this.matrices.length * 4) {
      geometry.setAttribute("aRoot", new THREE.InstancedBufferAttribute(new Float32Array(this.roots), 4));
    }
    mesh.frustumCulled = false;
    return mesh;
  }
}

export const pick = <T>(rng: () => number, list: readonly T[]): T => list[Math.floor(rng() * list.length) % list.length];

// ---------------------------------------------------------------------------
// Bridge
// ---------------------------------------------------------------------------

const C = {
  marble: new THREE.Color("#ebe6da"),
  marbleWarm: new THREE.Color("#d6cdba"),
  marbleShade: new THREE.Color("#94978a"),
  lacquer: new THREE.Color("#c42a1c"),
  lacquerDeep: new THREE.Color("#7d1812"),
  tile: new THREE.Color("#d2502c"),
  tileDeep: new THREE.Color("#8a2417"),
  gold: new THREE.Color("#e8b85c"),
  bronze: new THREE.Color("#7a5a34"),
  jade: new THREE.Color("#6fc3a0"),
  bamboo: new THREE.Color("#3f8a5e"),
  ink: new THREE.Color("#14100e"),
};

const shade = (c: THREE.Color, k: number): THREE.Color => c.clone().multiplyScalar(k);

const HALF = 6.9;
const deckHeight = (x: number): number => 1.12 + 2.55 * Math.pow(Math.max(0, 1 - (x / HALF) ** 2), 1.35);

/** Hand-cut ashlar: offset courses with worn, slightly different stones. */
function createMasonryTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const ctx = c.getContext("2d");
  if (ctx) {
    const rng = createSeededRng(41);
    ctx.fillStyle = "#8d8f84";
    ctx.fillRect(0, 0, 512, 512);
    for (let row = 0; row < 8; row++) {
      for (let col = -1; col < 5; col++) {
        const x = col * 128 + (row % 2) * 64;
        const v = 214 + Math.floor(rng() * 34);
        ctx.fillStyle = `rgb(${v},${v - 5},${v - 20})`;
        ctx.beginPath();
        ctx.roundRect(x + 2, row * 64 + 2, 124, 60, 6);
        ctx.fill();
        for (let k = 0; k < 14; k++) {
          ctx.globalAlpha = 0.1;
          ctx.fillStyle = rng() > 0.45 ? "#7f8f7a" : "#fffaf0";
          ctx.beginPath();
          ctx.ellipse(x + 10 + rng() * 104, row * 64 + 8 + rng() * 48, 4 + rng() * 22, 2 + rng() * 7, rng() * 3, 0, TAU);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / 2.6, 1 / 2.6);
  t.anisotropy = 8;
  return t;
}

/** Carved thunder-meander line, painted white so the material colour drives the glow. */
function createRuneTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 5;
    for (let i = 0; i < 4; i++) {
      const x = i * 64;
      ctx.beginPath();
      [[4, 56], [4, 10], [54, 10], [54, 46], [18, 46], [18, 24], [40, 24], [40, 34], [30, 34]].forEach(([px, py], k) => (k ? ctx.lineTo(x + px, py) : ctx.moveTo(x + px, py)));
      ctx.moveTo(x + 4, 56);
      ctx.lineTo(x + 68, 56);
      ctx.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

interface Landmark {
  group: THREE.Group;
  textures: THREE.Texture[];
}

function buildBridge(): Landmark & { runes: THREE.MeshBasicMaterial } {
  const group = new THREE.Group();
  const width = 3.3;
  const arch = { x: 0.25, y: -0.25, r: 2.95 };

  const outline = new THREE.Shape();
  outline.moveTo(-HALF, -1.6);
  outline.lineTo(arch.x - arch.r, -1.6);
  outline.lineTo(arch.x - arch.r, arch.y);
  outline.absarc(arch.x, arch.y, arch.r, Math.PI, 0, true);
  outline.lineTo(arch.x + arch.r, -1.6);
  outline.lineTo(HALF, -1.6);
  for (let i = 0; i <= 40; i++) {
    const x = HALF - (i / 40) * HALF * 2;
    outline.lineTo(x, deckHeight(x));
  }
  const masonry = createMasonryTexture();
  const walls = new THREE.ExtrudeGeometry(outline, { depth: width, bevelEnabled: false, curveSegments: 36 });
  walls.translate(0, 0, -width / 2);
  const wallMaterial = new THREE.MeshStandardMaterial({ map: masonry, bumpMap: masonry, bumpScale: 1.4, color: "#f2ede2", roughness: 0.82, envMapIntensity: 0.8 });
  const wallMesh = new THREE.Mesh(walls, wallMaterial);

  const rng = createSeededRng(7);
  const stone = new Pieces();
  const marble = (): THREE.Color => C.marble.clone().lerp(C.marbleWarm, rng()).multiplyScalar(0.88 + rng() * 0.14);
  // Voussoirs around the opening.
  for (const z of [-1, 1]) {
    for (let k = 0; k < 19; k++) {
      const a = ((k + 0.5) / 19) * Math.PI;
      const r = arch.r + 0.24;
      stone.add(new THREE.BoxGeometry(0.5, 0.485, 0.16), place(arch.x + Math.cos(a) * r, arch.y + Math.sin(a) * r, (z * width) / 2, 0, 0, a), marble());
    }
  }
  // Steps climb both flanks and flatten at the crown.
  for (let k = 0; k < 44; k++) {
    const x = -HALF + ((k + 0.5) / 44) * HALF * 2;
    stone.add(new THREE.BoxGeometry(0.33, 0.24, width - 0.3), place(x, deckHeight(x) + 0.02, 0), marble());
  }
  const along = (offset: number, z: number, r: number) => {
    const pts = Array.from({ length: 49 }, (_, i) => {
      const x = -HALF + (i / 48) * HALF * 2;
      return new THREE.Vector3(x, deckHeight(x) + offset, z);
    });
    stone.add(taperedTube(pts, () => r, 6), null, C.marble);
  };
  const runeParts: THREE.BufferGeometry[] = [];
  const posts = 10;
  for (const side of [-1, 1]) {
    const z = side * (width / 2 - 0.02);
    along(0.0, side * (width / 2 + 0.05), 0.13);
    along(0.92, z, 0.1);
    along(0.62, z, 0.045);
    for (let k = 0; k <= posts; k++) {
      const x = -HALF + 0.15 + (k / posts) * (HALF * 2 - 0.3);
      const y = deckHeight(x);
      stone.add(new THREE.BoxGeometry(0.28, 1.28, 0.28), place(x, y + 0.56, z), marble());
      stone.add(new THREE.CylinderGeometry(0.2, 0.16, 0.08, 8), place(x, y + 1.23, z), C.marbleShade);
      stone.add(new THREE.CylinderGeometry(0.15, 0.17, 0.26, 10), place(x, y + 1.38, z), C.marble);
      stone.add(new THREE.SphereGeometry(0.155, 10, 6), place(x, y + 1.51, z, 0, 0, 0, 1, 0.7, 1), C.marble);
      if (k === posts) continue;
      const x1 = x + (HALF * 2 - 0.3) / posts;
      const [xm, slope] = [(x + x1) / 2, Math.atan2(deckHeight(x1) - y, x1 - x)];
      const long = Math.hypot(x1 - x, deckHeight(x1) - y);
      const ym = (y + deckHeight(x1)) / 2;
      stone.add(new THREE.BoxGeometry(long - 0.2, 0.42, 0.1), place(xm, ym + 0.3, z, 0, 0, slope), marble());
      stone.add(new THREE.BoxGeometry(long - 0.52, 0.2, 0.15), place(xm, ym + 0.3, z, 0, 0, slope), C.marbleShade);
      for (const u of [-0.25, 0.25]) stone.add(new THREE.SphereGeometry(0.1, 8, 6), place(xm + u * long, ym + 0.76 + u * long * Math.tan(slope), z, 0, 0, 0, 1.3, 1, 0.7), C.marble);
      const rune = new THREE.PlaneGeometry(long - 0.6, 0.17);
      rune.applyMatrix4(place(xm, ym + 0.3, z + side * 0.082, side > 0 ? 0 : Math.PI, 0, side > 0 ? slope : -slope));
      runeParts.push(rune);
    }
    // Drum stones close the balustrade at each landing.
    for (const end of [-1, 1]) {
      const y = deckHeight(HALF);
      stone.add(new THREE.CylinderGeometry(0.42, 0.42, 0.22, 20), place(end * (HALF + 0.36), y + 0.38, z, 0, Math.PI / 2), C.marble);
      stone.add(new THREE.TorusGeometry(0.27, 0.05, 6, 20), place(end * (HALF + 0.36), y + 0.38, z + side * 0.12), C.marbleShade);
      stone.add(new THREE.SphereGeometry(0.1, 8, 6), place(end * (HALF + 0.36), y + 0.38, z + side * 0.12), C.marble);
    }
    for (let k = 0; k < 16; k++) {
      const a = ((k + 0.5) / 16) * Math.PI;
      const rune = new THREE.PlaneGeometry(0.62, 0.2);
      rune.applyMatrix4(place(arch.x + Math.cos(a) * (arch.r + 0.24), arch.y + Math.sin(a) * (arch.r + 0.24), side * (width / 2 + 0.09), side > 0 ? 0 : Math.PI, 0, side > 0 ? a - Math.PI / 2 : Math.PI / 2 - a));
      runeParts.push(rune);
    }
  }
  const stoneMesh = new THREE.Mesh(stone.merge(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, envMapIntensity: 0.85 }));
  const runeTexture = createRuneTexture();
  const runes = new THREE.MeshBasicMaterial({ map: runeTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  const runeGeometry = mergeGeometries(runeParts);
  for (const g of runeParts) g.dispose();
  const runeMesh = new THREE.Mesh(runeGeometry, runes);
  for (const m of [wallMesh, stoneMesh]) m.castShadow = m.receiveShadow = true;
  group.add(wallMesh, stoneMesh, runeMesh);
  const span = new THREE.Vector3().subVectors(SITE.bridgeTo, SITE.bridgeFrom);
  group.position.addVectors(SITE.bridgeFrom, SITE.bridgeTo).multiplyScalar(0.5);
  group.rotation.y = Math.atan2(-span.z, span.x);
  return { group, runes, textures: [masonry, runeTexture] };
}

// ---------------------------------------------------------------------------
// Pavilion
// ---------------------------------------------------------------------------

const EIGHTH = Math.PI / 4;
/** Corner k of an octagon that turns a flat side towards the viewer. */
const corner = (k: number, r: number, y = 0): THREE.Vector3 => {
  const a = (k + 0.5) * EIGHTH;
  return new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r);
};

interface RoofSpec {
  inner: number;
  outer: number;
  top: number;
  eave: number;
  /** How far the corners sweep up and out. */
  lift: number;
  curve: number;
}

/** Point on one roof side: s runs -1..1 between two corners, t runs 0 (ridge) to 1 (eave). */
function roofPoint(spec: RoofSpec, sideIndex: number, s: number, t: number, out: THREE.Vector3): THREE.Vector3 {
  const r = THREE.MathUtils.lerp(spec.inner, spec.outer, t);
  const near = Math.pow(Math.abs(s), 3.2) * t * t * t;
  const mid = sideIndex * EIGHTH;
  const apothem = r * Math.cos(EIGHTH / 2) * (1 + near * 0.045);
  const across = r * Math.sin(EIGHTH / 2) * s * (1 + near * 0.1);
  const y = spec.eave + (spec.top - spec.eave) * Math.pow(1 - t, spec.curve) + near * spec.lift;
  return out.set(Math.sin(mid) * apothem + Math.cos(mid) * across, y, Math.cos(mid) * apothem - Math.sin(mid) * across);
}

function roofGeometry(spec: RoofSpec): THREE.BufferGeometry {
  const [cols, rows] = [64, 26];
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  for (let k = 0; k < 8; k++) {
    const base = position.length / 3;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const halfWidth = THREE.MathUtils.lerp(spec.inner, spec.outer, t) * Math.sin(EIGHTH / 2);
      for (let i = 0; i <= cols; i++) {
        const s = (i / cols) * 2 - 1;
        roofPoint(spec, k, s, t, p);
        // Barrel tiles run straight down the slope, each course stepping over the next.
        const barrel = Math.max(0, Math.cos(((s * halfWidth) / 0.25) * TAU));
        p.y += barrel * 0.075 + ((j * 0.5) % 1) * 0.05;
        position.push(p.x, p.y, p.z);
        uv.push(barrel, t);
        if (i < cols && j < rows) {
          const a = base + j * (cols + 1) + i;
          index.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // Valleys between the tiles sit in ink; crowns catch the light.
  const tint = new Float32Array(position.length);
  const c = new THREE.Color();
  for (let i = 0; i < position.length / 3; i++) {
    c.lerpColors(C.tileDeep, C.tile, 0.12 + 0.88 * uv[i * 2]).multiplyScalar(0.78 + 0.34 * uv[i * 2 + 1]);
    c.toArray(tint, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(tint, 3));
  return g;
}

function addRoofTrim(wood: Pieces, gilt: Pieces, spec: RoofSpec): void {
  const p = new THREE.Vector3();
  for (let k = 0; k < 8; k++) {
    const hip = Array.from({ length: 15 }, (_, i) => roofPoint(spec, k, 1, i / 14, p).clone().add(new THREE.Vector3(0, 0.09, 0)));
    const out = hip[14].clone().setY(0).normalize();
    // The ridge runs past the eave and curls up into a horn.
    hip.push(hip[14].clone().addScaledVector(out, 0.2).add(new THREE.Vector3(0, 0.16, 0)));
    hip.push(hip[14].clone().addScaledVector(out, 0.34).add(new THREE.Vector3(0, 0.42, 0)));
    hip.push(hip[14].clone().addScaledVector(out, 0.36).add(new THREE.Vector3(0, 0.66, 0)));
    wood.add(taperedTube(hip, (t) => (t > 0.86 ? 0.13 * (1 - (t - 0.86) * 5.4) : 0.13), 7), null, shade(C.tile, 0.92));
    gilt.add(new THREE.SphereGeometry(0.085, 8, 6), place(hip[12].x, hip[12].y + 0.16, hip[12].z), C.gold);
    const eave = Array.from({ length: 25 }, (_, i) => roofPoint(spec, k, (i / 24) * 2 - 1, 1, p).clone().add(new THREE.Vector3(0, -0.04, 0)));
    wood.add(taperedTube(eave, () => 0.085, 6), null, C.lacquer);
    for (let i = 1; i < 24; i += 2) gilt.add(new THREE.SphereGeometry(0.062, 6, 5), place(eave[i].x * 1.012, eave[i].y - 0.02, eave[i].z * 1.012), C.gold);
    // Soffit rafters.
    for (let i = 2; i < 23; i += 3) {
      const inner = roofPoint(spec, k, (i / 24) * 2 - 1, 0.45, p).clone().add(new THREE.Vector3(0, -0.14, 0));
      wood.add(taperedTube([inner, eave[i].clone().add(new THREE.Vector3(0, -0.06, 0))], () => 0.045, 4), null, C.lacquerDeep);
    }
  }
}

function lanternGeometry(): { paper: THREE.BufferGeometry; trim: THREE.BufferGeometry } {
  const profile = Array.from({ length: 17 }, (_, i) => {
    const t = i / 16;
    return new THREE.Vector2(0.13 + 0.21 * Math.pow(Math.sin(t * Math.PI), 0.62) + (i % 2 ? 0.012 : 0), (t - 0.5) * 0.82);
  });
  const trim = new Pieces();
  for (const y of [-0.44, 0.44]) trim.add(new THREE.CylinderGeometry(0.17, 0.17, 0.08, 14), place(0, y, 0), C.gold);
  trim.add(new THREE.CylinderGeometry(0.014, 0.014, 0.6, 5), place(0, 0.76, 0), C.bronze);
  trim.add(new THREE.SphereGeometry(0.05, 8, 6), place(0, -0.54, 0), C.gold);
  trim.add(new THREE.CylinderGeometry(0.025, 0.075, 0.4, 8), place(0, -0.78, 0), C.lacquer);
  return { paper: new THREE.LatheGeometry(profile, 20), trim: trim.merge() };
}

interface Pavilion extends Landmark {
  lanterns: THREE.Group[];
  paper: THREE.MeshStandardMaterial;
  windows: THREE.MeshStandardMaterial;
  halo: THREE.SpriteMaterial;
  light: THREE.PointLight;
}

function buildPavilion(glow: THREE.Texture): Pavilion {
  const group = new THREE.Group();
  group.position.copy(SITE.pavilion);
  const wood = new Pieces();
  const gilt = new Pieces();
  const stone = new Pieces();
  const panes = new Pieces();
  const flat = EIGHTH / 2;

  stone.add(new THREE.CylinderGeometry(4.25, 4.4, 0.9, 8), place(0, -0.2, 0, flat), C.marbleWarm);
  stone.add(new THREE.CylinderGeometry(4.36, 4.36, 0.12, 8), place(0, 0.28, 0, flat), C.marble);
  stone.add(new THREE.CylinderGeometry(3.75, 3.85, 0.3, 8), place(0, 0.46, 0, flat), C.marbleWarm);
  stone.add(new THREE.CylinderGeometry(3.86, 3.86, 0.08, 8), place(0, 0.62, 0, flat), C.marble);
  // Entrance steps face the bridge.
  const door = 7;
  for (let k = 0; k < 4; k++) {
    const r = 3.95 + k * 0.38;
    const a = door * EIGHTH;
    stone.add(new THREE.BoxGeometry(1.9, 0.2, 0.44), place(Math.sin(a) * r, 0.46 - k * 0.19, Math.cos(a) * r, a), k % 2 ? C.marble : C.marbleWarm);
  }

  const floor = 0.66;
  const [ring, columnTop] = [3.05, 4.55];
  for (let k = 0; k < 8; k++) {
    const c = corner(k, ring);
    const d = corner(k + 1, ring);
    const mid = c.clone().add(d).multiplyScalar(0.5);
    const long = c.distanceTo(d);
    const yaw = Math.atan2(mid.x, mid.z);
    const beam = (y: number, h: number, depth: number, tint: THREE.Color, inset = 0) =>
      wood.add(new THREE.BoxGeometry(long - inset, h, depth), place(mid.x, y, mid.z, yaw), tint);
    const spot = (u: number): THREE.Vector3 => c.clone().lerp(d, u);

    stone.add(new THREE.CylinderGeometry(0.24, 0.3, 0.22, 12), place(c.x, floor + 0.1, c.z), C.marble);
    wood.add(new THREE.CylinderGeometry(0.165, 0.185, columnTop - floor, 14), place(c.x, (columnTop + floor) / 2, c.z), C.lacquer);
    gilt.add(new THREE.CylinderGeometry(0.178, 0.178, 0.07, 14), place(c.x, columnTop - 0.62, c.z), C.gold);
    beam(columnTop - 0.08, 0.26, 0.2, C.lacquer);
    beam(columnTop - 0.72, 0.1, 0.11, C.lacquer);
    // Fretwork frieze hanging between the beams.
    for (let i = 1; i < 12; i++) {
      const q = spot(i / 12);
      wood.add(new THREE.BoxGeometry(0.045, 0.5, 0.05), place(q.x, columnTop - 0.44, q.z, yaw), C.lacquerDeep);
      if (i % 2) wood.add(new THREE.BoxGeometry(0.2, 0.045, 0.05), place(q.x, columnTop - (i % 4 === 1 ? 0.36 : 0.54), q.z, yaw), C.lacquer);
    }
    for (const u of [0.13, 0.87]) wood.add(new THREE.TorusGeometry(0.3, 0.035, 5, 10, Math.PI / 2), place(spot(u).x, columnTop - 1.03, spot(u).z, yaw, 0, u < 0.5 ? Math.PI / 2 : 0), C.lacquer);
    // Bracket sets under the eave.
    for (const u of [0, 0.33, 0.67]) {
      const q = spot(u);
      for (let i = 0; i < 3; i++) gilt.add(new THREE.BoxGeometry(0.16 + i * 0.13, 0.085, 0.24 + i * 0.16), place(q.x * (1 + i * 0.025), columnTop + 0.12 + i * 0.1, q.z * (1 + i * 0.025), yaw), i === 1 ? C.jade : C.gold);
    }
    if (k === (door + 7) % 8) continue;
    beam(floor + 0.86, 0.09, 0.13, C.lacquer);
    beam(floor + 0.52, 0.06, 0.08, C.lacquer);
    beam(floor + 0.16, 0.08, 0.1, C.lacquer);
    for (let i = 1; i < 14; i++) {
      const q = spot(i / 14);
      wood.add(new THREE.BoxGeometry(0.045, 0.7, 0.045), place(q.x * 1.02, floor + 0.5, q.z * 1.02, yaw, 0.1), i % 2 ? C.lacquer : C.lacquerDeep);
    }
  }

  const lower: RoofSpec = { inner: 1.85, outer: 4.75, top: 6.35, eave: 4.75, lift: 0.62, curve: 1.75 };
  const upper: RoofSpec = { inner: 0.16, outer: 3.35, top: 9.7, eave: 7.4, lift: 0.6, curve: 1.9 };
  // Clerestory with lit lattice windows.
  for (let k = 0; k < 8; k++) {
    const c = corner(k, 1.95);
    const mid = c.clone().add(corner(k + 1, 1.95)).multiplyScalar(0.5);
    const yaw = Math.atan2(mid.x, mid.z);
    wood.add(new THREE.CylinderGeometry(0.11, 0.11, 1.5, 8), place(c.x, 6.85, c.z), C.lacquer);
    for (const y of [6.3, 7.32]) wood.add(new THREE.BoxGeometry(1.5, 0.18, 0.16), place(mid.x, y, mid.z, yaw), C.lacquer);
    panes.add(new THREE.PlaneGeometry(1.4, 0.88), place(mid.x * 0.985, 6.82, mid.z * 0.985, yaw), new THREE.Color("#ffd890"));
    for (let i = -3; i <= 3; i++) wood.add(new THREE.BoxGeometry(0.035, 0.86, 0.05), place(mid.x + Math.cos(yaw) * i * 0.19, 6.82, mid.z - Math.sin(yaw) * i * 0.19, yaw), C.lacquerDeep);
    for (const y of [6.66, 6.98]) wood.add(new THREE.BoxGeometry(1.4, 0.035, 0.05), place(mid.x, y, mid.z, yaw), C.lacquerDeep);
  }
  wood.add(new THREE.CylinderGeometry(3.0, 3.0, 0.1, 8), place(0, 4.72, 0, flat), C.lacquerDeep);
  wood.add(new THREE.CylinderGeometry(2.0, 2.0, 0.1, 8), place(0, 7.42, 0, flat), C.lacquerDeep);
  addRoofTrim(wood, gilt, lower);
  addRoofTrim(wood, gilt, upper);
  // Gourd finial.
  for (const [y, r, h] of [[9.78, 0.34, 0.5], [10.12, 0.27, 0.9], [10.5, 0.19, 0.9], [10.76, 0.09, 1.7]]) gilt.add(new THREE.SphereGeometry(r, 16, 10), place(0, y, 0, 0, 0, 0, 1, h, 1), C.gold);

  const stoneMap = createPainterlySurfaceTexture({ base: "#ffffff", accentA: "#c3c4b2", accentB: "#fff6e2", seed: 12, size: 256 });
  const lacquer = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3, envMapIntensity: 0.9 });
  const gold = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.75, envMapIntensity: 1.5 });
  const tile = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide, envMapIntensity: 0.9 });
  const windows = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: "#ff9a36", emissiveIntensity: 0.5, roughness: 0.8 });
  const solids = [
    new THREE.Mesh(stone.merge(), new THREE.MeshStandardMaterial({ vertexColors: true, map: stoneMap, roughness: 0.8, flatShading: true })),
    new THREE.Mesh(wood.merge(), lacquer),
    new THREE.Mesh(gilt.merge(), gold),
    new THREE.Mesh(roofGeometry(lower), tile),
    new THREE.Mesh(roofGeometry(upper), tile),
  ];
  for (const m of solids) m.castShadow = m.receiveShadow = true;
  group.add(...solids, new THREE.Mesh(panes.merge(), windows));

  const { paper: paperGeometry, trim } = lanternGeometry();
  const paper = new THREE.MeshStandardMaterial({ color: "#ffcf7a", emissive: "#ff9a34", emissiveIntensity: 0.3, roughness: 0.9 });
  const halo = new THREE.SpriteMaterial({ map: glow, color: "#ff9c3a", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const lanterns = [6, 7, 0, 1].map((k) => {
    const pivot = new THREE.Group();
    pivot.position.copy(corner(k, 4.2, 4.9));
    const body = new THREE.Mesh(paperGeometry, paper);
    const fittings = new THREE.Mesh(trim, gold);
    const aura = new THREE.Sprite(halo);
    aura.scale.setScalar(2.6);
    for (const m of [body, fittings, aura]) m.position.y = -1.06;
    pivot.add(body, fittings, aura);
    group.add(pivot);
    return pivot;
  });
  const light = new THREE.PointLight("#ffa24a", 0, 17, 1.7);
  light.position.set(-0.4, 3.5, 2.6);
  group.add(light);
  return { group, lanterns, paper, windows, halo, light, textures: [stoneMap] };
}

// ---------------------------------------------------------------------------
// Braziers, brush, sun and moon
// ---------------------------------------------------------------------------

interface Brazier {
  group: THREE.Group;
  flames: THREE.Mesh[];
}

function buildBrazier(bronze: THREE.Material, flame: THREE.Material, halo: THREE.SpriteMaterial, x: number, z: number, y: number): Brazier {
  const group = new THREE.Group();
  const body = new Pieces();
  body.add(new THREE.LatheGeometry([[0.05, 0.42], [0.3, 0.46], [0.42, 0.66], [0.38, 0.86], [0.47, 0.95], [0.44, 1.0], [0.34, 0.9], [0, 0.84]].map(([a, b]) => new THREE.Vector2(a, b)), 20), null, C.bronze);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * TAU;
    body.add(new THREE.CylinderGeometry(0.075, 0.045, 0.52, 7), place(Math.sin(a) * 0.27, 0.25, Math.cos(a) * 0.27, a, -0.16), C.bronze);
  }
  for (const s of [-1, 1]) body.add(new THREE.TorusGeometry(0.13, 0.032, 6, 14), place(s * 0.44, 1.06, 0, 0, 0, 0), C.gold);
  const vessel = new THREE.Mesh(body.merge(), bronze);
  vessel.castShadow = true;
  const flames = [0, 1, 2].map((k) => {
    const g = new THREE.LatheGeometry([[0.001, 0], [0.13, 0.09], [0.15, 0.2], [0.09, 0.42], [0.001, 0.72]].map(([a, b]) => new THREE.Vector2(a, b)), 9);
    const m = new THREE.Mesh(g, flame);
    m.position.set(Math.sin(k * 2.1) * 0.13, 0.86, Math.cos(k * 2.1) * 0.13);
    return m;
  });
  const aura = new THREE.Sprite(halo);
  aura.scale.setScalar(2.8);
  aura.position.y = 1.15;
  group.add(vessel, ...flames, aura);
  group.position.set(x, y, z);
  return { group, flames };
}

interface Brush {
  group: THREE.Group;
  tip: THREE.MeshStandardMaterial;
  halo: THREE.SpriteMaterial;
}

/** The group origin is the tip, so the brush pivots where it writes. */
function buildBrush(glow: THREE.Texture): Brush {
  const group = new THREE.Group();
  const shaft = new Pieces();
  const metal = new Pieces();
  const line = (from: number, to: number, n: number) => Array.from({ length: n }, (_, i) => new THREE.Vector3(0, from + ((to - from) * i) / (n - 1), 0));
  // Carved like bamboo: a raised ring at every joint.
  shaft.add(taperedTube(line(1.08, 3.9, 57), (t) => 0.105 + 0.03 * Math.exp(-(((((t * 4.6 + 0.5) % 1) - 0.5) / 0.07) ** 2)) - 0.012 * t, 16), null, (p) => C.jade.clone().lerp(C.bamboo, 0.5 + 0.5 * Math.sin(p.y * 10.3)));
  for (const [y, r, h] of [[1.0, 0.15, 0.2], [0.88, 0.165, 0.05], [1.13, 0.14, 0.05], [3.92, 0.12, 0.12]]) metal.add(new THREE.CylinderGeometry(r, r, h, 18), place(0, y, 0), C.gold);
  metal.add(new THREE.SphereGeometry(0.09, 12, 8), place(0, 4.02, 0), C.gold);
  metal.add(new THREE.TorusGeometry(0.1, 0.015, 6, 18), place(0, 4.18, 0), C.gold);
  const hair = [[0.001, 0], [0.028, 0.1], [0.085, 0.3], [0.15, 0.55], [0.158, 0.72], [0.13, 0.9]].map(([a, b]) => new THREE.Vector2(a, b));
  const jade = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.2, emissive: "#1f7a58", emissiveIntensity: 0.25 });
  const gold = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.85, envMapIntensity: 1.6 });
  const tip = new THREE.MeshStandardMaterial({ color: "#2a1712", emissive: "#ff7426", emissiveIntensity: 0.4, roughness: 0.6 });
  const halo = new THREE.SpriteMaterial({ map: glow, color: "#ffac48", transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending });
  const aura = new THREE.Sprite(halo);
  aura.position.y = 0.2;
  aura.scale.setScalar(2.2);
  const meshes = [new THREE.Mesh(shaft.merge(), jade), new THREE.Mesh(metal.merge(), gold), new THREE.Mesh(new THREE.LatheGeometry(hair, 18), tip)];
  for (const m of meshes) m.castShadow = true;
  group.add(...meshes, aura);
  return { group, tip, halo };
}

/** Crescent between two arcs, opening up and to the right. */
function crescentGeometry(r: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.absarc(0, 0, r, 0.9, 0.9 + Math.PI * 1.28, false);
  const [a, b] = [0.9 + Math.PI * 1.28, 0.9 + TAU];
  const [p, q] = [new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r), new THREE.Vector2(Math.cos(b) * r, Math.sin(b) * r)];
  const bulge = new THREE.Vector2(-Math.cos((a + b) / 2), -Math.sin((a + b) / 2)).multiplyScalar(r * 1.2);
  s.quadraticCurveTo(bulge.x * 0.55 + p.x * 0.5, bulge.y * 0.55 + p.y * 0.5, bulge.x * 0.42, bulge.y * 0.42);
  s.quadraticCurveTo(bulge.x * 0.55 + q.x * 0.5, bulge.y * 0.55 + q.y * 0.5, q.x, q.y);
  return new THREE.ShapeGeometry(s, 40);
}

/** How the brush is held: `paint` 0 floats at rest, 1 is a writing grip whose shaft leans with the hand's speed. */
export interface BrushPose {
  activity: number;
  paint: number;
  leanX: number;
  leanY: number;
}

export interface ShanshuiArchitecture {
  group: THREE.Group;
  brushGroup: THREE.Group;
  update(dt: number, elapsed: number, awakening: WorldAwakening, pose: BrushPose): void;
  dispose(): void;
}

export function buildShanshuiArchitecture(scene: THREE.Scene, software: boolean): ShanshuiArchitecture {
  const group = new THREE.Group();
  group.name = "shanshui-architecture";
  const glow = createGlowParticleTexture(128);
  const bridge = buildBridge();
  const pavilion = buildPavilion(glow);
  const brush = buildBrush(glow);
  brush.group.position.copy(SITE.brush);

  const bronze = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.8, envMapIntensity: 1.4 });
  const flame = new THREE.MeshBasicMaterial({ color: "#ff8a2c", transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const fireHalo = new THREE.SpriteMaterial({ map: glow, color: "#ff7a28", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const ground = SITE.pavilion.y;
  const braziers = [buildBrazier(bronze, flame, fireHalo, 2.0, 2.0, ground), buildBrazier(bronze, flame, fireHalo, 9.2, 2.35, ground)];
  const fireLight = new THREE.PointLight("#ff7d30", 0, 9, 1.8);
  fireLight.position.set(5.4, ground + 1.7, 3);

  const sunMaterial = new THREE.MeshBasicMaterial({ color: "#ffe2a8", fog: false, transparent: true });
  const sun = new THREE.Mesh(new THREE.CircleGeometry(5.2, 56), sunMaterial);
  const moonMaterial = new THREE.MeshBasicMaterial({ color: "#e6f0ff", fog: false, transparent: true });
  const moon = new THREE.Mesh(crescentGeometry(4.2), moonMaterial);
  // Behind the dome's clouds in spirit: drawn right after the sky, before any peak.
  sun.renderOrder = moon.renderOrder = -9;
  sunMaterial.depthWrite = moonMaterial.depthWrite = false;

  group.add(bridge.group, pavilion.group, brush.group, ...braziers.map((b) => b.group), sun, moon);
  // Extra point lights cost every lit pixel, so CPU rasterizers keep only the lantern light.
  if (!software) group.add(fireLight);
  scene.add(group);

  let flare = 0;
  const [shaft, grip] = [new THREE.Vector3(), new THREE.Quaternion()];
  const update = (dt: number, elapsed: number, awakening: WorldAwakening, pose: BrushPose): void => {
    const e = awakening.elements;
    const night = THREE.MathUtils.smoothstep(awakening.timeOfDay, 0.55, 0.95);
    const flicker = 0.92 + 0.05 * Math.sin(elapsed * 7.3) + 0.04 * Math.sin(elapsed * 12.7 + 1.3);

    const rune = e.bridgeGlow * (0.8 + 0.2 * Math.sin(elapsed * 1.6));
    bridge.runes.opacity = Math.min(1, rune);
    bridge.runes.color.setRGB(0.95, 1.0, 0.42).multiplyScalar(0.35 + rune * (0.65 + 0.6 * night));

    const lit = e.lanterns * flicker;
    pavilion.paper.emissiveIntensity = 0.2 + lit * (0.85 + night * 0.9);
    pavilion.windows.emissiveIntensity = 0.12 + lit * (0.4 + night * 1.3);
    pavilion.halo.opacity = lit * (0.14 + night * 0.3);
    pavilion.light.intensity = lit * (11 + night * 60);
    pavilion.lanterns.forEach((l, i) => {
      const sway = 0.03 + 0.12 * e.wind;
      l.rotation.set(Math.sin(elapsed * 1.1 + i * 1.7) * sway, 0, Math.sin(elapsed * 1.35 + i * 2.3) * sway + 0.1 * e.wind);
    });

    flame.color.setRGB(2.6, 0.95, 0.24).multiplyScalar(flicker);
    fireHalo.opacity = e.braziers * (0.2 + 0.25 * night) * flicker;
    fireLight.intensity = e.braziers * (12 + night * 26) * flicker;
    braziers.forEach((b, i) =>
      b.flames.forEach((f, k) => {
        const beat = 0.78 + 0.2 * Math.sin(elapsed * (8.1 + k * 2.3) + i * 2 + k) + 0.1 * Math.sin(elapsed * 17 + k * 4);
        const size = Math.max(0.0001, e.braziers);
        f.scale.set(size, size * beat * (k ? 0.85 : 1.25), size);
        f.rotation.z = -0.35 * e.wind + 0.08 * Math.sin(elapsed * 5 + k);
        f.visible = e.braziers > 0.01;
      }),
    );

    flare += (Math.min(1, pose.activity) - flare) * damp(pose.activity > flare ? 18 : 3.2, dt);
    brush.group.rotation.set(0.16 + 0.05 * Math.sin(elapsed * 0.9) + flare * 0.12, elapsed * 0.12, -0.42 + 0.05 * Math.sin(elapsed * 0.7 + 1) - flare * 0.1);
    // Held over the scroll, the shaft leans right and out to the viewer, clear of the ink it leaves behind.
    shaft.set(0.42 + pose.leanX, 1, 0.62 - pose.leanY).normalize();
    brush.group.quaternion.slerp(grip.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, shaft), pose.paint);
    brush.tip.emissiveIntensity = 0.45 + 0.12 * Math.sin(elapsed * 1.8) + flare * 3.4;
    brush.halo.opacity = 0.1 + flare * 0.6;

    sun.visible = e.sun > 0.01 && night < 0.99;
    sun.position.copy(SUN_POSITION);
    sun.position.y += (e.sun - 1) * 34 - night * 30;
    sunMaterial.color.setRGB(1.3, 0.95, 0.5);
    sunMaterial.opacity = Math.min(1, e.sun * 1.4) * (1 - night);
    moon.visible = e.moon > 0.01;
    moon.position.copy(MOON_POSITION);
    moon.position.y += (e.moon - 1) * 30;
    moonMaterial.color.setRGB(1.0, 1.12, 1.3).multiplyScalar(0.7 + night * 0.3);
    moonMaterial.opacity = e.moon * (0.4 + 0.6 * night);
  };

  const dispose = (): void => {
    for (const t of [glow, ...bridge.textures, ...pavilion.textures]) t.dispose();
    pavilion.light.dispose();
    fireLight.dispose();
    group.traverse((o) => {
      if (o instanceof THREE.Sprite) o.material.dispose();
    });
  };

  return { group, brushGroup: brush.group, update, dispose };
}
