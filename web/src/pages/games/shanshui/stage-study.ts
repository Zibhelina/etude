// The Listening Scribe's scenario: a scholar's study on a rainy night, its moon window open on a bamboo courtyard.

import * as THREE from "three";
import { createGlowParticleTexture, createPainterlySurfaceTexture, createSeededRng } from "../shared3d/studio3d";
import { buildRain, courtyardTexture, lathe, mistTexture, moonTexture, weaveTexture, wispMaterial, woodTexture } from "./stage-kit";
import { Pieces, TAU, blob, damp, noise3, place, taperedTube, type Tint } from "./world-architecture";
import type { ScenarioLighting, ScenarioStage } from "./world-stage";

const LIGHTING: ScenarioLighting = {
  zenith: "#0c1926",
  horizon: "#1d3847",
  coolHorizon: "#162d3c",
  nadir: "#0c141c",
  fogColor: "#142632",
  fogDensity: 0.016,
  keyColor: "#ffdca8",
  keyIntensity: 1.55,
  keyPos: [5, 10, 9],
  fillSky: "#5a869c",
  fillGround: "#3c2618",
  fillIntensity: 0.85,
  night: 0.9,
  bloomStrength: 0.54,
  bloomThreshold: 0.74,
};

/** Room axis, half width, and the plane of the window wall. */
const ROOM = { x: -0.6, half: 7.4, back: -5.2, top: 10.2 } as const;
const WINDOW = { x: -0.8, y: 4.4, r: 3.8 } as const;
const MOON = new THREE.Vector3(-0.1, 6, -18);
const DESK = { x: -0.5, z: 1.6, top: 1.75, w: 6.4, d: 3.4 } as const;
const LAMP = new THREE.Vector3(1.85, DESK.top, 0.95);
const CENSER = new THREE.Vector3(2.12, DESK.top, 2.1);
const CUP = new THREE.Vector3(-2.35, DESK.top, 0.85);

const hue = (hex: string): THREE.Color => new THREE.Color(hex);
const C = {
  cedar: hue("#6e4427"),
  cedarDark: hue("#40261a"),
  lacquer: hue("#4a2419"),
  rosewood: hue("#7c3a22"),
  rosewoodDark: hue("#4a2015"),
  rosewoodLit: hue("#a4552f"),
  floor: hue("#6a432b"),
  plaster: hue("#b79a70"),
  straw: hue("#b7a063"),
  reed: hue("#b98d4e"),
  hem: hue("#3e4c34"),
  stone: hue("#8b8a80"),
  paper: hue("#ead9b4"),
  paperShade: hue("#bb9f70"),
  celadon: hue("#9cc7ae"),
  indigo: hue("#2c4a66"),
  bronze: hue("#a87a3e"),
  slate: hue("#23272c"),
  cinnabar: hue("#c3241a"),
  tassel: hue("#a8432a"),
  leaf: hue("#4f7d3c"),
  leafDeep: hue("#1f4629"),
  bark: hue("#5c4431"),
  wax: hue("#f0dfb8"),
};
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const on = (base: THREE.Matrix4, local: THREE.Matrix4): THREE.Matrix4 => base.clone().multiply(local);

/** Everything opaque, gathered by finish so the whole room is a handful of draw calls. */
interface Kit {
  timber: Pieces;
  rosewood: Pieces;
  matte: Pieces;
  glaze: Pieces;
  metal: Pieces;
  rng: () => number;
}

// ---------------------------------------------------------------------------
// Joinery helpers
// ---------------------------------------------------------------------------

/** Box whose grain (texture u) follows the longer edge of every face, in metres. */
function board(w: number, h: number, d: number, scale = 0.42): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute("uv");
  const slip = (w * 7.31 + h * 3.7 + d * 1.9) % 1;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 8);
    const [a, b] = [face === 0 ? d : w, face === 1 ? d : h];
    const [u, v] = [uv.getX(i) * a * scale, uv.getY(i) * b * scale];
    if (a >= b) uv.setXY(i, u + slip, v + slip);
    else uv.setXY(i, v + slip, u + slip);
  }
  return g;
}

/** Turns the grain of a lathed or tubular piece along its length. */
function turned(g: THREE.BufferGeometry, length: number, girth: number): THREE.BufferGeometry {
  const uv = g.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * length * 0.42, uv.getX(i) * girth * 0.42);
  return g;
}

const rod = (r0: number, r1: number, h: number, sides = 10): THREE.BufferGeometry => turned(new THREE.CylinderGeometry(r0, r1, h, sides), h, r1 * TAU);

/** Carved cloud curl lying in the xy plane. */
function curl(x: number, y: number, z: number, r: number, spin: number, start: number, thick: number): THREE.BufferGeometry {
  const pts = Array.from({ length: 17 }, (_, i) => {
    const t = i / 16;
    const [a, k] = [start + spin * t * 8.2, r * (1 - t * 0.86)];
    return V(x + Math.cos(a) * k, y + Math.sin(a) * k, z);
  });
  return taperedTube(pts, (t) => thick * (1 - t * 0.35), 5);
}

interface Panel {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  step: number;
  rows: readonly number[];
  hole?: { x: number; y: number; r: number };
}

/** Parts of a..b left outside a round opening, for a bar offset `off` from its centre. */
function outside(a: number, b: number, mid: number, off: number, r: number): [number, number][] {
  if (Math.abs(off) >= r) return [[a, b]];
  const half = Math.sqrt(r * r - off * off);
  const cut: [number, number][] = [[a, Math.min(b, mid - half)], [Math.max(a, mid + half), b]];
  return cut.filter(([p, q]) => q - p > 0.05);
}

/** Wooden lattice screen in the local xy plane, fitted around an optional moon opening. */
function lattice(out: Pieces, at: THREE.Matrix4, p: Panel): void {
  const hole = p.hole ?? { x: 0, y: -99, r: 0 };
  const bar = (x: number, y: number, w: number, h: number, t: number, tint: THREE.Color) => out.add(board(w, h, t), on(at, place(x, y, 0)), tint);
  const count = Math.round((p.x1 - p.x0) / p.step);
  const pitch = (p.x1 - p.x0) / count;
  for (let i = 0; i <= count; i++) {
    const x = p.x0 + i * pitch;
    const heavy = i % 4 === 0;
    for (const [a, b] of outside(p.y0, p.y1, hole.y, x - hole.x, hole.r)) bar(x, (a + b) / 2, heavy ? 0.085 : 0.05, b - a, heavy ? 0.11 : 0.07, heavy ? C.cedar : C.cedarDark);
  }
  for (const y of p.rows) {
    for (const [a, b] of outside(p.x0, p.x1, hole.x, y - hole.y, hole.r)) bar((a + b) / 2, y, b - a, 0.05, 0.085, C.cedar);
  }
  // Stepped fretwork between each pair of rails.
  for (let k = 0; k + 1 < p.rows.length; k += 2) {
    const [lo, hi] = [p.rows[k], p.rows[k + 1]];
    for (let i = 0; i < count; i++) {
      const x = p.x0 + (i + 0.5) * pitch;
      if (Math.hypot(x - hole.x, (lo + hi) / 2 - hole.y) < hole.r + 0.2) continue;
      bar(x, (lo + hi) / 2, 0.04, hi - lo, 0.06, C.cedar);
      if (i % 2) bar(x, (lo + hi) / 2, pitch, 0.04, 0.06, C.cedarDark);
    }
  }
}

/** Rolled scroll lying along local x, with turned roller ends and a tie. */
function rolledScroll(k: Kit, at: THREE.Matrix4, length: number, r: number): void {
  k.matte.add(new THREE.CylinderGeometry(r, r, length, 16), on(at, place(0, 0, 0, 0, 0, Math.PI / 2)), (p, n) => (Math.abs(p.y) > 99 ? C.paper : C.paper.clone().lerp(C.paperShade, 0.35 - 0.35 * n.y)));
  for (const s of [-1, 1]) {
    k.matte.add(new THREE.TorusGeometry(r * 0.62, r * 0.09, 4, 14), on(at, place(s * length * 0.5, 0, 0, Math.PI / 2)), C.paperShade);
    k.rosewood.add(rod(r * 0.5, r * 0.5, 0.05, 12), on(at, place(s * (length / 2 + 0.025), 0, 0, 0, 0, Math.PI / 2)), C.rosewoodDark);
    k.rosewood.add(new THREE.SphereGeometry(r * 0.66, 12, 8), on(at, place(s * (length / 2 + 0.085), 0, 0, 0, 0, 0, 0.72, 1, 1)), C.rosewood);
  }
  k.matte.add(new THREE.TorusGeometry(r * 1.02, 0.014, 5, 18), on(at, place(length * 0.08, 0, 0, Math.PI / 2)), C.tassel);
}

/** Folded blade pointing down local +y, for bamboo, orchids and pine tufts. */
function blade(length: number, width: number, droop: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const [y, z] = [length * 0.36, droop * 0.2];
  const v = [0, 0, 0, -width, y, z, 0, y, z + width * 0.4, 0, 0, 0, 0, y, z + width * 0.4, width, y, z, -width, y, z, 0, length, droop, 0, y, z + width * 0.4, 0, y, z + width * 0.4, 0, length, droop, width, y, z];
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

/** Miniature pine: a gnarled trunk stepping out into flat clouds of needles. */
function bonsai(k: Kit, at: THREE.Matrix4, pot: THREE.Color): void {
  k.glaze.add(lathe([[0, 0], [0.26, 0], [0.3, 0.05], [0.4, 0.26], [0.45, 0.28], [0.45, 0.33], [0.38, 0.33], [0.36, 0.27], [0, 0.27]]), at, pot);
  k.matte.add(blob(0.36, 7, 0.1, 3, 4), on(at, place(0, 0.26, 0, 0, 0, 0, 1, 0.22, 1)), C.leafDeep);
  const trunk = [V(0, 0.22, 0), V(0.1, 0.42, 0.03), V(0.02, 0.62, 0.05), V(-0.16, 0.78, 0), V(-0.1, 0.98, -0.04), V(0.06, 1.14, 0)];
  k.matte.add(taperedTube(new THREE.CatmullRomCurve3(trunk).getPoints(26), (t) => 0.085 * (1 - t * 0.72), 7), at, (p) => C.bark.clone().multiplyScalar(0.7 + 0.5 * Math.abs(noise3(p.x * 9, p.y * 5, p.z * 9))));
  const pads: readonly (readonly [number, number, number, number])[] = [[0.08, 1.24, 0, 0.3], [-0.42, 0.98, 0.04, 0.27], [0.4, 0.94, 0.08, 0.28], [-0.24, 0.72, 0.16, 0.18], [0.34, 0.66, -0.04, 0.2]];
  pads.forEach(([x, y, z, r], i) => {
    k.matte.add(taperedTube([V(0, y - 0.24, 0), V(x * 0.5, y - 0.1, z * 0.5), V(x, y - 0.02, z)], (t) => 0.035 * (1 - t * 0.5), 5), at, C.bark);
    const green: Tint = (_, n) => C.leafDeep.clone().lerp(C.leaf, THREE.MathUtils.clamp(0.42 + 0.62 * n.y, 0, 1));
    for (let j = 0; j < 4; j++) k.matte.add(blob(r * (0.52 + 0.14 * (j % 3)), 8, 0.34, 3.2, i * 5 + j), on(at, place(x + Math.cos(j * 1.9) * r * 0.52, y + (j % 2) * 0.05, z + Math.sin(j * 1.9) * r * 0.4, 0, 0, 0, 1.15, 0.52, 1)), green);
    for (let j = 0; j < 30; j++) {
      const a = k.rng() * TAU;
      const reach = r * (0.5 + 0.5 * k.rng());
      k.matte.add(blade(0.1 + 0.05 * k.rng(), 0.014, 0.01), on(at, place(x + Math.cos(a) * reach, y + 0.03 + 0.1 * k.rng(), z + Math.sin(a) * reach * 0.8, Math.PI / 2 - a, 0.5 + k.rng() * 0.7)), C.leaf);
    }
  });
}

// ---------------------------------------------------------------------------
// Room
// ---------------------------------------------------------------------------

function buildRoom(k: Kit): void {
  const { timber, matte } = k;
  const back = place(0, 0, ROOM.back);
  const [left, right] = [ROOM.x - 6.55, ROOM.x + 6.55];
  const beam = (w: number, h: number, d: number, x: number, y: number, z: number, tint = C.cedar) => timber.add(board(w, h, d), place(x, y, z), tint);

  // Window wall: sill, header, transom and the two screens around the moon opening.
  lattice(timber, back, { x0: left, x1: right, y0: 0.62, y1: 8.42, step: 0.41, rows: [0.86, 1.12, 3.06, 3.3, 5.5, 5.74, 7.68, 7.94], hole: { x: WINDOW.x, y: WINDOW.y, r: WINDOW.r + 0.04 } });
  lattice(timber, back, { x0: left, x1: right, y0: 8.8, y1: 9.9, step: 0.82, rows: [9.05, 9.65] });
  beam(15, 0.42, 0.3, ROOM.x, 0.42, ROOM.back, C.cedar);
  beam(15, 0.24, 0.44, ROOM.x, 0.12, ROOM.back + 0.04, C.cedarDark);
  beam(15, 0.4, 0.42, ROOM.x, 8.62, ROOM.back + 0.02, C.cedar);
  beam(15, 0.08, 0.5, ROOM.x, 8.4, ROOM.back + 0.04, C.lacquer);
  beam(15, 0.36, 0.42, ROOM.x, 10.02, ROOM.back, C.cedarDark);
  const r = WINDOW.r;
  const profile = [[r - 0.2, -0.16], [r - 0.2, 0.17], [r - 0.13, 0.25], [r - 0.08, 0.2], [r + 0.08, 0.22], [r + 0.13, 0.29], [r + 0.22, 0.24], [r + 0.25, 0.1], [r + 0.25, -0.16], [r - 0.2, -0.16]] as const;
  const ring = lathe(profile, 112);
  const ringUv = ring.getAttribute("uv");
  for (let i = 0; i < ringUv.count; i++) ringUv.setXY(i, ringUv.getX(i) * 10, ringUv.getY(i) * 0.5);
  timber.add(ring, place(WINDOW.x, WINDOW.y, ROOM.back, 0, Math.PI / 2), (p) => C.lacquer.clone().lerp(C.cedar, 0.35 + 0.3 * noise3(p.x * 1.4, p.y * 1.4, p.z * 4)));

  // Side walls: plaster bays between posts, reed blinds above, one latticed window near the viewer.
  for (const s of [-1, 1]) {
    const wall = place(ROOM.x + s * ROOM.half, 0, 0, (-s * Math.PI) / 2);
    const bay = (w: number, h: number, d: number, x: number, y: number, z: number, tint: THREE.Color) => timber.add(board(w, h, d), on(wall, place(x, y, z)), tint);
    matte.add(new THREE.PlaneGeometry(15, ROOM.top, 40, 26), on(wall, place(s * 2, ROOM.top / 2, 0)), (p) => C.plaster.clone().multiplyScalar(0.72 + 0.2 * noise3(p.z * 0.9, p.y * 0.7, 3) + 0.12 * noise3(p.z * 4, p.y * 3, 9) - 0.2 * Math.exp(-p.y * 0.8)));
    for (const z of [-5, -2.1, 1.4, 4.9, 8.4]) bay(0.3, ROOM.top, 0.26, s * z, ROOM.top / 2, 0.06, C.cedar);
    for (const [y, h] of [[0.16, 0.32], [2.62, 0.14], [8.62, 0.4], [10, 0.4]]) bay(15, h, 0.24, s * 2, y, 0.08, C.cedar);
    lattice(timber, on(wall, place(0, 0, 0.09)), { x0: s < 0 ? -1.25 : -1.95, x1: s < 0 ? 1.95 : 1.25, y0: 2.7, y1: 6.2, step: 0.32, rows: [2.95, 3.2, 5.7, 5.95] });
    for (const z of [-3.55, -0.35, 3.15]) {
      const [span, low] = [z < -3 ? 2.5 : 3.1, z < -3 ? 5.9 : 6.3];
      for (let y = low; y < 8.4; y += 0.075) matte.add(new THREE.CylinderGeometry(0.036, 0.036, span, 5), on(wall, place(s * z, y, 0.27, 0, 0, Math.PI / 2)), C.reed.clone().multiplyScalar(0.62 + 0.4 * k.rng()));
      matte.add(new THREE.CylinderGeometry(0.17, 0.17, span + 0.12, 12), on(wall, place(s * z, low - 0.1, 0.34, 0, 0, Math.PI / 2)), (_, n) => C.reed.clone().multiplyScalar(0.8 + 0.3 * n.y));
      for (const u of [-0.36, 0.36]) {
        const x = s * z + u * span;
        matte.add(new THREE.CylinderGeometry(0.012, 0.012, 2.9, 4), on(wall, place(x, low + 0.9, 0.53)), C.cedarDark);
        matte.add(new THREE.SphereGeometry(0.05, 8, 6), on(wall, place(x, low - 0.55, 0.53)), C.tassel);
        matte.add(new THREE.CylinderGeometry(0.03, 0.075, 0.36, 8), on(wall, place(x, low - 0.76, 0.53)), C.tassel);
      }
    }
  }

  // Round pillars on carved drums, with tie beams running to the walls.
  for (const s of [-1, 1]) {
    for (const [x, z, w] of [[6.72, -4.7, 0.34], [4.72, -0.5, 0.36]]) {
      const px = ROOM.x + s * x;
      timber.add(turned(new THREE.CylinderGeometry(w * 0.94, w, ROOM.top - 0.5, 28, 14), 9.7, 2.3), place(px, ROOM.top / 2 + 0.25, z), (p) => C.cedar.clone().multiplyScalar(0.92 + 0.22 * noise3(p.x * 3, p.y * 0.5, p.z * 3)));
      matte.add(lathe([[0, 0], [w * 1.62, 0], [w * 1.66, 0.12], [w * 1.42, 0.17], [w * 1.62, 0.3], [w * 1.56, 0.48], [w * 1.2, 0.58], [w * 1.18, 0.64], [0, 0.64]], 30), place(px, 0, z), (p) => C.stone.clone().multiplyScalar(0.82 + 0.26 * noise3(p.x * 5, p.y * 6, p.z * 5)));
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU;
        matte.add(new THREE.SphereGeometry(0.09, 7, 5), place(px + Math.sin(a) * w * 1.58, 0.38, z + Math.cos(a) * w * 1.58, a, 0, 0, 0.8, 1.1, 0.35), C.stone);
      }
      beam(ROOM.half - x, 0.34, 0.24, ROOM.x + s * (x + ROOM.half) * 0.5, 8.62, z);
    }
    beam(0.28, 0.42, 14, ROOM.x + s * 4.72, 9.6, 1.8, C.cedarDark);
  }
}

/** Low scroll cabinet against a side wall, plus the candle stand beside the window. */
function buildFurniture(k: Kit, s: number): THREE.Vector3 {
  const { rosewood, glaze, matte, metal, rng } = k;
  const base = place(ROOM.x + s * 6.72, 0, -2.85, (-s * Math.PI) / 2);
  const panel = (w: number, h: number, d: number, x: number, y: number, z: number, tint = C.rosewood) => rosewood.add(board(w, h, d), on(base, place(x, y, z)), tint);
  const [w, d, h] = [3.1, 0.95, 1.95];
  panel(w + 0.24, 0.1, d + 0.12, 0, h, 0, C.rosewoodLit);
  panel(w, 0.07, d, 0, 1.02, 0);
  panel(w, 0.07, d, 0, 0.22, 0);
  panel(w, h, 0.05, 0, h / 2, -d / 2 + 0.03, C.rosewoodDark);
  for (const x of [-1, 0, 1]) panel(0.1, h, x ? d : d - 0.1, x * (w / 2 - 0.05), h / 2, 0);
  for (const x of [-1, 1]) {
    panel(w / 2 - 0.2, 0.6, 0.06, x * w * 0.25, 0.62, d / 2 - 0.06, C.rosewoodLit);
    panel(w / 2 - 0.42, 0.4, 0.06, x * w * 0.25, 0.62, d / 2 - 0.035);
    metal.add(new THREE.TorusGeometry(0.075, 0.014, 5, 14, Math.PI), on(base, place(x * w * 0.25, 0.64, d / 2 + 0.02, 0, 0, Math.PI)), C.bronze);
    const bay = x * w * 0.25;
    if (x === s) {
      // Scroll ends face the room.
      for (let i = 0; i < 9; i++) rolledScroll(k, on(base, place(bay - 0.52 + (i % 5) * 0.26 + (i > 4 ? 0.13 : 0), 1.17 + (i > 4 ? 0.22 : 0), 0.02, Math.PI / 2)), 0.72, 0.115);
    } else {
      for (let i = 0; i < 7; i++) {
        const [y, tone] = [1.12 + (i % 4) * 0.13, i % 3 ? C.indigo : C.plaster];
        const at = on(base, place(bay + (i < 4 ? -0.3 : 0.36), y, 0.05, (rng() - 0.5) * 0.16));
        matte.add(new THREE.BoxGeometry(0.52, 0.118, 0.62), at, tone);
        matte.add(new THREE.BoxGeometry(0.49, 0.09, 0.635), at, C.paper);
      }
    }
  }
  const vase = (x: number, z: number, size: number, tint: THREE.Color) =>
    glaze.add(lathe([[0, 0], [0.17, 0], [0.2, 0.04], [0.33, 0.22], [0.35, 0.36], [0.26, 0.53], [0.12, 0.64], [0.1, 0.76], [0.17, 0.86], [0.15, 0.86], [0.08, 0.75], [0, 0.7]], 28), on(base, place(x, h + 0.05, z, 0, 0, 0, size)), (p) => tint.clone().multiplyScalar(0.9 + 0.14 * noise3(p.x * 6, p.y * 6, p.z * 6)));
  if (s < 0) {
    vase(-0.1, 0.05, 1.1, C.celadon);
    for (let i = 0; i < 30; i++) matte.add(blade(0.75 + rng() * 0.5, 0.028, 0.35 + rng() * 0.3), on(base, place(-0.1, h + 0.88, 0.05, i * 2.4, 0.12 + rng() * 0.6)), C.leafDeep.clone().lerp(C.leaf, rng()));
    vase(-1.05, -0.05, 0.72, C.indigo.clone().lerp(C.celadon, 0.4));
    rolledScroll(k, on(base, place(0.85, h + 0.17, 0.1, 0.25)), 0.85, 0.11);
  } else {
    bonsai(k, on(base, place(0.1, h + 0.05, 0.05, 0.6, 0, 0, 1.02)), C.bronze.clone().lerp(C.cinnabar, 0.25));
    vase(1.08, 0, 0.88, C.celadon);
    for (let i = 0; i < 3; i++) rolledScroll(k, on(base, place(-0.95, h + 0.16 + (i > 1 ? 0.18 : 0), -0.12 + (i % 2) * 0.23 + (i > 1 ? 0.11 : 0), 0.06)), 0.8, 0.105);
  }

  const [x, z, top] = [ROOM.x + s * 5.35, -3.7, 2.15];
  rosewood.add(board(0.82, 0.08, 0.82), place(x, top, z), C.rosewoodLit);
  rosewood.add(board(0.66, 0.22, 0.66), place(x, top - 0.15, z), C.rosewood);
  rosewood.add(board(0.62, 0.05, 0.62), place(x, 0.45, z), C.rosewood);
  for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    rosewood.add(taperedTube([V(0.33 * i, top - 0.05, 0.33 * j), V(0.3 * i, 1.2, 0.3 * j), V(0.3 * i, 0.3, 0.3 * j), V(0.37 * i, 0, 0.37 * j)], (t) => 0.045 - 0.012 * t, 6), place(x, 0, z), C.rosewood);
    if (j > 0) rosewood.add(curl(x + i * 0.17, top - 0.37, z + 0.31, 0.09, -i, i > 0 ? 0 : Math.PI, 0.02), null, C.rosewoodLit);
  }
  metal.add(lathe([[0, 0], [0.17, 0], [0.18, 0.03], [0.06, 0.07], [0.045, 0.17], [0.08, 0.2], [0.21, 0.25], [0.23, 0.29], [0.2, 0.28], [0, 0.24]]), place(x, top + 0.04, z), C.bronze);
  matte.add(new THREE.CylinderGeometry(0.095, 0.105, 0.42, 14), place(x, top + 0.48, z), C.wax);
  for (let i = 0; i < 4; i++) matte.add(new THREE.SphereGeometry(0.028, 6, 5), place(x + Math.cos(i * 1.7) * 0.095, top + 0.62 - i * 0.05, z + Math.sin(i * 1.7) * 0.095, 0, 0, 0, 1, 2.6, 1), C.wax);
  matte.add(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 4), place(x, top + 0.71, z), C.slate);
  return V(x, top + 0.72, z);
}

// ---------------------------------------------------------------------------
// Desk
// ---------------------------------------------------------------------------

function buildDesk(k: Kit): void {
  const { rosewood } = k;
  const at = place(DESK.x, 0, DESK.z);
  const { w, d, top } = DESK;
  const part = (sx: number, sy: number, sz: number, x: number, y: number, z: number, tint = C.rosewood) => rosewood.add(board(sx, sy, sz), on(at, place(x, y, z)), tint);
  part(w - 0.5, 0.12, d - 0.5, 0, top - 0.068, 0, C.rosewoodLit);
  for (const s of [-1, 1]) {
    part(w, 0.14, 0.26, 0, top - 0.065, s * (d / 2 - 0.13));
    part(0.26, 0.14, d - 0.52, s * (w / 2 - 0.13), top - 0.066, 0);
    part(w - 0.54, 0.012, 0.022, 0, top + 0.002, s * (d / 2 - 0.27), C.rosewoodDark);
    // Everted flange along each end.
    const lip = Array.from({ length: 7 }, (_, i) => V(s * (w / 2 - 0.05 + 0.15 * Math.sin(i * 0.24)), top - 0.08 + i * 0.042, 0));
    lip.forEach((p, i) => part(0.11 - i * 0.006, 0.06, d + 0.03, p.x, p.y, 0, i > 4 ? C.rosewoodLit : C.rosewood));
    part(w - 0.5, 0.06, 0.18, 0, top - 0.17, s * (d / 2 - 0.17), C.rosewoodDark);
    part(w - 0.6, 0.36, 0.1, 0, top - 0.36, s * (d / 2 - 0.2));
    part(0.1, 0.36, d - 0.7, s * (w / 2 - 0.42), top - 0.36, 0);
    part(0.12, 0.14, d - 0.8, s * (w / 2 - 0.42), 0.34, 0);
    for (const e of [-1, 1]) {
      part(0.24, top - 0.14, 0.24, s * (w / 2 - 0.42), (top - 0.14) / 2, e * (d / 2 - 0.24));
      part(0.32, 0.12, 0.32, s * (w / 2 - 0.42), 0.06, e * (d / 2 - 0.24), C.rosewoodDark);
      const [cx, cz] = [s * (w / 2 - 0.7), e * (d / 2 - 0.2)];
      rosewood.add(curl(cx, top - 0.65, cz, 0.13, -s, s > 0 ? 0 : Math.PI, 0.03), at, C.rosewoodLit);
      rosewood.add(curl(cx - s * 0.2, top - 0.6, cz, 0.08, s, s > 0 ? 0 : Math.PI, 0.024), at, C.rosewoodLit);
    }
  }
  // Three framed panels of scrolling cloud vine on the viewer's side.
  const face = d / 2 - 0.14;
  for (const c of [-1, 0, 1]) {
    const [cx, half] = [c * 1.86, 0.84];
    for (const e of [-1, 1]) {
      part(half * 2 + 0.05, 0.028, 0.03, cx, top - 0.36 + e * 0.15, face, C.rosewoodLit);
      part(0.028, 0.3, 0.03, cx + e * half, top - 0.36, face, C.rosewoodLit);
    }
    const stem = Array.from({ length: 33 }, (_, i) => V(cx + (i / 16 - 1) * (half - 0.1), top - 0.36 + 0.055 * Math.sin((i / 32) * TAU * 2), face));
    rosewood.add(taperedTube(stem, () => 0.017, 5), at, C.rosewoodLit);
    for (let i = 0; i < 6; i++) rosewood.add(curl(cx + (i - 2.5) * 0.26, top - 0.36 + (i % 2 ? 0.035 : -0.035), face, 0.075, i % 2 ? 1 : -1, i % 2 ? 0 : Math.PI, 0.015), at, C.rosewoodLit);
    for (let i = 0; i < 5; i++) rosewood.add(new THREE.SphereGeometry(0.05, 8, 6), on(at, place(cx, top - 0.36, face, 0, 0, (i - 2) * 0.62, 0.5, 1.5, 0.5)), C.rosewoodLit);
  }
}

function buildDeskware(k: Kit, sheet: THREE.Material): THREE.Mesh {
  const { rosewood, matte, glaze, metal, rng } = k;
  const y = DESK.top;
  // The open scroll: a sheet that lifts softly into both rollers.
  const [cx, cz, long, deep] = [-0.6, 2.12, 2.9, 1.3];
  const paper = new THREE.PlaneGeometry(long, deep, 60, 12).rotateX(-Math.PI / 2);
  const pos = paper.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const u = Math.abs(pos.getX(i)) / (long / 2);
    pos.setY(i, 0.012 + 0.1 * Math.pow(u, 14) + 0.007 * (1 + noise3(pos.getX(i) * 2.2, 1, pos.getZ(i) * 2.2)));
  }
  paper.computeVertexNormals();
  const scroll = new THREE.Mesh(paper, sheet);
  scroll.position.set(cx, y, cz);
  scroll.rotation.y = -0.03;
  scroll.receiveShadow = true;
  for (const s of [-1, 1]) rolledScroll(k, on(place(cx, y, cz, -0.03), place(s * (long / 2 + 0.03), 0.095, 0, Math.PI / 2 + s * 0.02)), deep + 0.04, 0.095);
  rolledScroll(k, place(-3.28, y + 0.115, 2.05, 1.28), 1.25, 0.115);
  rolledScroll(k, place(-2.98, y + 0.115, 2.2, 1.22), 1.2, 0.115);

  // Inkstone: rounded slate with a sunken well. The wet pool is a separate glossy piece.
  const slab = new THREE.Shape();
  slab.absarc(0.24, 0.32, 0.12, 0, Math.PI / 2);
  slab.absarc(-0.24, 0.32, 0.12, Math.PI / 2, Math.PI);
  slab.absarc(-0.24, -0.32, 0.12, Math.PI, Math.PI * 1.5);
  slab.absarc(0.24, -0.32, 0.12, Math.PI * 1.5, TAU);
  const stone = place(-2.46, y, 2.2, 0.1, -Math.PI / 2);
  const body = (depth: number, holes: THREE.Path[]) => {
    const s = slab.clone();
    s.holes.push(...holes);
    return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.018, bevelSegments: 2, curveSegments: 6 });
  };
  const well = new THREE.Path();
  well.absellipse(0, -0.02, 0.26, 0.33, 0, TAU, true);
  glaze.add(body(0.05, []), on(stone, place(0, 0, 0.02)), C.slate);
  glaze.add(body(0.07, [well]), on(stone, place(0, 0, 0.09)), C.slate);
  glaze.add(new THREE.CircleGeometry(0.275, 30), on(stone, place(0, -0.02, 0.118, 0, 0, 0, 1, 1.24, 1)), hue("#030405"));
  glaze.add(board(0.12, 0.09, 0.42), place(-2.28, y + 0.21, 2.02, 0.5, 0, 0.1), hue("#0c0b0c"));
  for (let i = 0; i < 6; i++) glaze.add(new THREE.CircleGeometry(0.02 + rng() * 0.035, 12), place(-2.85 + rng() * 0.75, y + 0.006, 2.72 + rng() * 0.16, 0, -Math.PI / 2), hue("#08070a"));

  // Celadon cup and saucer.
  const cup = place(CUP.x, CUP.y, CUP.z);
  glaze.add(lathe([[0, 0], [0.16, 0], [0.19, 0.025], [0.34, 0.06], [0.35, 0.08], [0.2, 0.05], [0, 0.05]], 32), cup, C.celadon);
  glaze.add(lathe([[0, 0.05], [0.13, 0.05], [0.14, 0.09], [0.21, 0.17], [0.265, 0.33], [0.285, 0.45], [0.268, 0.45], [0.245, 0.33], [0.2, 0.2], [0, 0.16]], 32), cup, C.celadon);
  glaze.add(new THREE.CircleGeometry(0.258, 28), on(cup, place(0, 0.39, 0, 0, -Math.PI / 2)), hue("#7a4a1c"));

  // Cinnabar paste in its porcelain box, lid leaning beside it, and a lacquer tray with the seals.
  const paste = place(-1.45, y, 0.98);
  glaze.add(lathe([[0, 0], [0.2, 0], [0.23, 0.04], [0.23, 0.12], [0.205, 0.12], [0.2, 0.08], [0, 0.08]], 30), paste, C.wax);
  matte.add(blob(0.19, 8, 0.16, 3, 2), on(paste, place(0, 0.09, 0, 0, 0, 0, 1, 0.24, 1)), C.cinnabar);
  const lid = on(paste, place(0.4, 0.06, -0.02, 0, 0, 0.34));
  glaze.add(lathe([[0, 0], [0.23, 0], [0.23, 0.05], [0.16, 0.09], [0, 0.1]], 30), lid, C.wax);
  glaze.add(new THREE.TorusGeometry(0.13, 0.012, 5, 24), on(lid, place(0, 0.096, 0, 0, Math.PI / 2)), C.cinnabar);
  const tray = place(-0.16, y, 0.86, -0.12);
  for (const s of [-1, 1]) {
    rosewood.add(board(0.6, 0.14, 0.035), on(tray, place(0, 0.07, s * 0.19)), C.rosewoodDark);
    rosewood.add(board(0.035, 0.14, 0.4), on(tray, place(s * 0.29, 0.07, 0)), C.rosewoodDark);
    glaze.add(new THREE.BoxGeometry(0.13, 0.24, 0.13), on(tray, place(s * 0.12, 0.13, 0.02, s * 0.2)), s > 0 ? C.celadon : C.cinnabar);
    glaze.add(new THREE.SphereGeometry(0.07, 10, 7), on(tray, place(s * 0.12, 0.28, 0.02)), s > 0 ? C.celadon : C.cinnabar);
  }
  rosewood.add(board(0.6, 0.03, 0.4), on(tray, place(0, 0.015, 0)), C.rosewood);

  // Carved bamboo brush pot under a hanging rail.
  const pot = place(0.98, y, 0.72);
  matte.add(lathe([[0, 0], [0.235, 0], [0.245, 0.04], [0.225, 0.07], [0.225, 0.6], [0.245, 0.63], [0.235, 0.67], [0.2, 0.67], [0.195, 0.1], [0, 0.1]], 28), pot, C.reed);
  for (let i = 0; i < 12; i++) {
    for (const s of [-1, 1]) {
      const twine = Array.from({ length: 9 }, (_, j) => {
        const a = (i / 12) * TAU + s * (j / 8) * 1.1;
        return V(Math.sin(a) * 0.229, 0.09 + (j / 8) * 0.49, Math.cos(a) * 0.229);
      });
      matte.add(taperedTube(twine, () => 0.009, 4), pot, C.reed.clone().multiplyScalar(0.55));
    }
  }
  for (let i = 0; i < 7; i++) {
    const brush = on(pot, place(Math.sin(i * 0.9) * 0.1, 0.12, Math.cos(i * 0.9) * 0.1, 0, 0.09 * Math.cos(i * 0.9), -0.17 * Math.sin(i * 0.9)));
    const tall = 0.72 + 0.09 * (i % 3);
    rosewood.add(rod(0.02, 0.018, tall, 8), on(brush, place(0, tall / 2, 0)), i % 2 ? C.reed : C.rosewood);
    metal.add(new THREE.CylinderGeometry(0.027, 0.022, 0.06, 8), on(brush, place(0, tall + 0.02, 0)), C.bronze);
    matte.add(lathe([[0.024, 0], [0.036, 0.06], [0.026, 0.14], [0.001, 0.24]], 8), on(brush, place(0, tall + 0.05, 0)), (p) => C.wax.clone().lerp(C.slate, THREE.MathUtils.smoothstep(p.y, y + 0.98, y + 1.12)));
  }
  for (const s of [-1, 1]) rosewood.add(taperedTube([V(s * 0.27, 0, -0.16), V(s * 0.27, 0.8, -0.16), V(s * 0.29, 1.2, -0.16)], () => 0.022, 6), pot, C.rosewoodDark);
  rosewood.add(taperedTube(Array.from({ length: 13 }, (_, i) => V((i / 6 - 1) * 0.42, 1.2 + 0.07 * Math.pow(i / 6 - 1, 2), -0.16)), () => 0.03, 6), pot, C.rosewood);

  // Turned lamp stem and a tripod censer with a pierced lid.
  rosewood.add(turned(lathe([[0, 0], [0.34, 0], [0.35, 0.05], [0.27, 0.09], [0.12, 0.13], [0.07, 0.2], [0.1, 0.3], [0.13, 0.4], [0.08, 0.5], [0.055, 0.62], [0.085, 0.67], [0.05, 0.74], [0.04, 1.2], [0, 1.2]], 28), 1.2, 0.8), place(LAMP.x, y, LAMP.z), C.rosewoodLit);
  metal.add(new THREE.TorusGeometry(0.33, 0.016, 6, 30), place(LAMP.x, y + 0.055, LAMP.z, 0, Math.PI / 2), C.bronze);
  const censer = place(CENSER.x, CENSER.y, CENSER.z);
  metal.add(lathe([[0, 0.07], [0.12, 0.08], [0.22, 0.17], [0.235, 0.25], [0.18, 0.31], [0.21, 0.34], [0.2, 0.36], [0.19, 0.36], [0.16, 0.44], [0.08, 0.5], [0.035, 0.52], [0.05, 0.56], [0.001, 0.6]], 26), censer, C.bronze);
  for (let i = 0; i < 9; i++) metal.add(new THREE.SphereGeometry(0.022, 6, 5), on(censer, place(Math.sin(i * 0.7) * 0.16, 0.425, Math.cos(i * 0.7) * 0.16)), C.slate);
  for (let i = 0; i < 3; i++) metal.add(new THREE.CylinderGeometry(0.045, 0.026, 0.14, 8), on(censer, place(Math.sin(i * 2.1) * 0.14, 0.06, Math.cos(i * 2.1) * 0.14)), C.bronze);
  for (const s of [-1, 1]) metal.add(new THREE.TorusGeometry(0.06, 0.015, 5, 14), on(censer, place(s * 0.255, 0.28, 0)), C.bronze);
  return scroll;
}

/** Scalloped silk shade. Its glow is painted into vertex colour, hottest where the flame sits. */
function lampShade(k: Kit): THREE.BufferGeometry {
  const profile = Array.from({ length: 15 }, (_, i): [number, number] => [0.29 + 0.33 * Math.pow(1 - i / 14, 1.7), (i / 14) * 0.98]);
  const g = lathe(profile, 64);
  const pos = g.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const rib = Math.abs(Math.sin(Math.atan2(pos.getX(i), pos.getZ(i)) * 4));
    const [swell, low] = [1 + 0.055 * rib, Math.pow(1 - pos.getY(i) / 0.98, 5)];
    pos.setXYZ(i, pos.getX(i) * swell, pos.getY(i) - 0.075 * rib * low, pos.getZ(i) * swell);
  }
  const at = place(LAMP.x, LAMP.y + 0.86, LAMP.z);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const [x, z] = [Math.sin(a), Math.cos(a)];
    k.metal.add(taperedTube(profile.map(([r, y]) => V(x * (r + 0.004), y, z * (r + 0.004))), () => 0.009, 4), at, C.bronze);
    k.matte.add(new THREE.SphereGeometry(0.032, 8, 6), on(at, place(x * 0.63, -0.06, z * 0.63)), C.reed);
    k.matte.add(new THREE.CylinderGeometry(0.018, 0.046, 0.2, 8), on(at, place(x * 0.63, -0.18, z * 0.63)), C.reed);
  }
  k.metal.add(new THREE.TorusGeometry(0.295, 0.018, 6, 32), on(at, place(0, 0.98, 0, 0, Math.PI / 2)), C.bronze);
  k.metal.add(lathe([[0.001, 0], [0.3, 0.0], [0.05, 0.05], [0.03, 0.09], [0.045, 0.13], [0.001, 0.17]], 16), on(at, place(0, 0.98, 0)), C.bronze);
  const [amber, cream] = [hue("#e07a24"), hue("#ffe0a0")];
  return new Pieces()
    .add(g, at, (p) => {
      const t = (p.y - LAMP.y - 0.86) / 0.98;
      const heat = Math.exp(-(((t - 0.4) / 0.34) ** 2));
      const rib = Math.abs(Math.sin(Math.atan2(p.x - LAMP.x, p.z - LAMP.z) * 4));
      return amber.clone().lerp(cream, heat * (0.6 + 0.4 * rib)).multiplyScalar(0.55 + 0.85 * heat);
    })
    .merge();
}

// ---------------------------------------------------------------------------
// Courtyard
// ---------------------------------------------------------------------------

/** Bamboo, fence and stepping stones, all with their moonlight baked in so the warm room light never reaches them. */
function courtyardGeometry(software: boolean): THREE.BufferGeometry {
  const rng = createSeededRng(77);
  const out = new Pieces();
  const [moonlit, emerald, deep, haze] = [hue("#a8d8c0"), hue("#2f8a63"), hue("#0e3a32"), hue("#335a64")];
  const lit = (depth: number, bright: number): Tint => (_, n) =>
    deep.clone().lerp(emerald, bright).lerp(moonlit, 0.42 * Math.max(0, 0.75 * n.y + 0.55 * n.x * (depth > 0.5 ? -1 : 1))).lerp(haze, depth * 0.72);
  const stalk = (x: number, z: number, height: number, lean: number) => {
    const depth = THREE.MathUtils.clamp((-z - 7.8) / 9, 0, 1);
    const girth = 0.055 + rng() * 0.045;
    const line = (t: number) => V(x + lean * t * t, height * t - 0.3, z);
    const joints = Math.round(height / 0.7);
    out.add(taperedTube(Array.from({ length: joints * 4 + 1 }, (_, i) => line(i / (joints * 4))), (t) => girth * (1 - 0.6 * t) * (Math.abs(((t * joints + 0.5) % 1) - 0.5) < 0.05 ? 1.32 : 1), 6), null, lit(depth, 0.45 + rng() * 0.4));
    for (let j = 3; j <= joints * 2; j++) {
      const root = line(Math.min(1, j / (joints * 2)));
      if (rng() < 0.18) continue;
      const [yaw, reach] = [rng() * TAU, 0.45 + rng() * 0.8];
      const tip = root.clone().add(V(Math.sin(yaw) * reach, 0.16 + rng() * 0.2, Math.cos(yaw) * reach * 0.4));
      out.add(taperedTube([root, root.clone().lerp(tip, 0.5).add(V(0, 0.1, 0)), tip], (t) => 0.013 * (1 - t * 0.6), 3), null, lit(depth, 0.5));
      const leaves = software ? 5 : 9;
      for (let i = 0; i < leaves; i++) {
        const p = root.clone().lerp(tip, 0.35 + 0.65 * (i / (leaves - 1)));
        // Blades fan from the twig and hang under the rain.
        out.add(blade(0.38 + rng() * 0.36, 0.034 + rng() * 0.018, 0.06), place(p.x, p.y, p.z, (rng() - 0.5) * 0.9, (rng() - 0.5) * 0.7, Math.sign(Math.sin(yaw)) * -(1.3 + rng() * 1.35)), lit(depth, 0.25 + rng() * 0.75));
      }
    }
  };
  // Two groves part around the moon.
  for (let i = 0; i < (software ? 24 : 46); i++) {
    const side = i % 2 ? 1 : -1;
    const z = -8.1 - Math.pow(rng(), 1.3) * 8.5;
    const open = 2.1 + (-z - 8) * 0.24;
    stalk(-0.5 + side * (open + rng() * (4.4 + (-z - 8) * 0.5)), z, 7.5 + rng() * 4, -side * (0.2 + rng() * 1.1));
  }
  for (let i = 0; i < 15; i++) {
    const side = i % 2 ? 1 : -1;
    const [x, z] = [side * (1.9 + rng() * 5) - 0.6, -8.2 - rng() * 5];
    const depth = (-z - 8) / 8;
    for (let j = 0; j < 26; j++) out.add(blade(0.5 + rng() * 0.6, 0.045, 0.22), place(x + (rng() - 0.5) * 0.7, 0.1 + rng() * 0.45, z, rng() * TAU, 0.3 + rng() * 0.8), lit(depth, rng()));
  }
  const wood: Tint = (_, n) => hue("#2a2f30").lerp(hue("#7f9a9c"), 0.3 * Math.max(0, n.y));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const x = -0.6 + s * (1.75 + i * 1.5);
      out.add(new THREE.BoxGeometry(0.17, 1.5, 0.17), place(x, 0.6, -7.7), wood);
      out.add(new THREE.SphereGeometry(0.13, 8, 6), place(x, 1.42, -7.7), wood);
    }
    for (const y of [0.55, 1.1]) out.add(new THREE.BoxGeometry(4.6, 0.09, 0.09), place(-0.6 + s * 4, y, -7.7), wood);
  }
  for (let i = 0; i < 11; i++) out.add(blob(0.55, 6, 0.2, 2, i), place(-0.6 + Math.sin(i * 0.8) * 0.8, 0, -8 - i * 1.05, i, 0, 0, 1.25, 0.12, 0.7), (_, n) => hue("#24383c").lerp(hue("#8fb4bb"), 0.55 * Math.max(0, n.y)));
  out.add(new THREE.PlaneGeometry(60, 24, 40, 20), place(0, -0.02, -17.6, 0, -Math.PI / 2), (p) => hue("#14292a").lerp(hue("#48707a"), 0.4 + 0.3 * noise3(p.x * 0.7, 2, p.z * 0.9)));
  return out.merge();
}

const swayVertex = /* glsl */ `
vec3 transformed = position;
float bend = pow(max(position.y, 0.0) * 0.11, 2.0) * uGust;
float beat = position.x * 0.5 + position.z * 0.8;
transformed.x += bend * (0.2 * sin(uTime * 0.75 + beat) + 0.07 * sin(uTime * 1.9 + beat * 2.7));
transformed.y -= bend * 0.05 * sin(uTime * 0.75 + beat);
transformed.xy += 0.016 * uGust * step(1.6, position.y) * vec2(sin(uTime * 2.7 + position.y * 5.0 + beat), cos(uTime * 2.3 + position.x * 6.0));
`;

// ---------------------------------------------------------------------------
// Stage
// ---------------------------------------------------------------------------

const PUFFS = 16;

export function buildStudyStage(software: boolean): ScenarioStage {
  const group = new THREE.Group();
  group.name = "shanshui-stage-study";
  const kit: Kit = { timber: new Pieces(), rosewood: new Pieces(), matte: new Pieces(), glaze: new Pieces(), metal: new Pieces(), rng: createSeededRng(3) };
  const [grain, rosewoodGrain, planks, weave] = [woodTexture(11), woodTexture(29), woodTexture(47, 4), weaveTexture()];
  const [glow, moonMap, courtyard, mistMap] = [createGlowParticleTexture(128), moonTexture(), courtyardTexture(), mistTexture()];
  const paperMap = createPainterlySurfaceTexture({ base: "#f1e3c2", accentA: "#dcc594", accentB: "#fff8e4", seed: 8, size: 256, strokes: 160 });
  const textures: THREE.Texture[] = [grain, rosewoodGrain, planks, weave, glow, moonMap, courtyard, mistMap, paperMap];

  // Interior.
  buildRoom(kit);
  const wicks = [buildFurniture(kit, -1), buildFurniture(kit, 1)];
  bonsai(kit, place(-5.05, 0.02, -3.0, 0.4, 0, 0, 1.35), C.indigo);
  buildDesk(kit);
  const scroll = buildDeskware(kit, new THREE.MeshStandardMaterial({ map: paperMap, roughness: 0.92, side: THREE.DoubleSide }));
  const shadeGeometry = lampShade(kit);
  const vertexColors = true;
  const finishes: readonly (readonly [Pieces, THREE.Material])[] = [
    [kit.timber, new THREE.MeshStandardMaterial({ vertexColors, map: grain, bumpMap: grain, bumpScale: 0.8, roughness: 0.58 })],
    [kit.rosewood, new THREE.MeshPhysicalMaterial({ vertexColors, map: rosewoodGrain, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35 })],
    [kit.matte, new THREE.MeshStandardMaterial({ vertexColors, roughness: 0.9, side: THREE.DoubleSide })],
    [kit.glaze, new THREE.MeshPhysicalMaterial({ vertexColors, roughness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.12, side: THREE.DoubleSide, envMapIntensity: 1.5 })],
    [kit.metal, new THREE.MeshStandardMaterial({ vertexColors, roughness: 0.36, metalness: 0.7, envMapIntensity: 1.6 })],
  ];
  const floor = new Pieces().add(board(15, 0.1, 15.4, 0.36), place(ROOM.x, -0.05, 2.3), C.floor);
  const mats = new Pieces();
  for (const [x, z] of [[-3.75, 0.55], [-0.6, 0.55], [2.55, 0.55], [-3.75, 3.7], [-0.6, 3.7], [2.55, 3.7]]) {
    mats.add(board(3.1, 0.05, 3.1, 0.9), place(x, 0.025, z), C.straw);
    for (const s of [-1, 1]) mats.add(board(3.12, 0.056, 0.13), place(x, 0.027, z + s * 1.49), C.hem);
  }
  const solids = finishes.map(([pieces, material]) => new THREE.Mesh(pieces.merge(), material));
  solids.push(new THREE.Mesh(floor.merge(), new THREE.MeshStandardMaterial({ vertexColors, map: planks, roughness: 0.4, envMapIntensity: 1.3 })));
  solids.push(new THREE.Mesh(mats.merge(), new THREE.MeshStandardMaterial({ vertexColors, map: weave, roughness: 0.95 })));
  for (const m of solids) m.castShadow = m.receiveShadow = true;
  // The ceiling closes tall framings; it must not shade the room from the key light.
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(15, 9).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: planks, color: C.cedarDark, roughness: 0.9 }));
  ceiling.position.set(ROOM.x, ROOM.top, -0.8);
  // Moonlit paper behind the side lattices.
  const pane = new THREE.MeshBasicMaterial({ color: "#2a4a5e" });
  const panes = [-1, 1].map((s) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.5), pane);
    m.position.set(ROOM.x + s * (ROOM.half - 0.03), 4.45, -0.35);
    m.rotation.y = (-s * Math.PI) / 2;
    return m;
  });
  group.add(...solids, scroll, ceiling, ...panes);

  // Lamp and candles.
  const shade = new THREE.MeshBasicMaterial({ vertexColors, side: THREE.DoubleSide });
  const flame = new THREE.MeshBasicMaterial({ vertexColors, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const aura = (at: THREE.Vector3, size: number, tint: string, opacity: number): THREE.SpriteMaterial => {
    const material = new THREE.SpriteMaterial({ map: glow, color: tint, opacity, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
    const sprite = new THREE.Sprite(material);
    sprite.position.copy(at);
    sprite.scale.setScalar(size);
    group.add(sprite);
    return material;
  };
  const bulb = V(LAMP.x, LAMP.y + 1.3, LAMP.z);
  const lampAura = aura(bulb, 3.6, "#ff9a3c", 0.2);
  const lampLight = new THREE.PointLight("#ffb45e", 0, 13, 1.7);
  lampLight.position.copy(bulb);
  group.add(new THREE.Mesh(shadeGeometry, shade), lampLight);
  const candles = wicks.map((at) => {
    const body = lathe([[0.001, 0], [0.034, 0.03], [0.046, 0.08], [0.03, 0.17], [0.001, 0.28]], 10);
    const mesh = new THREE.Mesh(new Pieces().add(body, null, (p) => hue("#ffe9a8").lerp(hue("#ff8a24"), Math.min(1, p.y * 4)).multiplyScalar(2.4)).merge(), flame);
    mesh.position.copy(at);
    group.add(mesh);
    const light = new THREE.PointLight("#ffa048", 0, 8, 1.7);
    light.position.set(at.x, at.y + 0.2, at.z + 0.35);
    // Extra point lights cost every lit pixel, so CPU rasterizers keep only the lamp.
    if (!software) group.add(light);
    return { mesh, light, aura: aura(at.clone().add(V(0, 0.12, 0)), 1.9, "#ff9a40", 0.4) };
  });
  const moonLight = new THREE.PointLight("#86b8d6", software ? 0 : 26, 16, 1.6);
  moonLight.position.set(0.2, 6.2, -6.2);
  if (!software) group.add(moonLight);

  // Courtyard.
  const time: THREE.IUniform<number> = { value: 0 };
  const gust: THREE.IUniform<number> = { value: 1 };
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.MeshBasicMaterial({ map: courtyard, fog: false }));
  sky.position.set(-0.6, 7, -26);
  const moon = new THREE.Mesh(new THREE.CircleGeometry(1.12, 56), new THREE.MeshBasicMaterial({ map: moonMap, fog: false, color: new THREE.Color(1.25, 1.2, 1.05) }));
  moon.position.copy(MOON);
  const halos = [aura(MOON.clone().setZ(MOON.z - 0.2), 6.4, "#cfe0d8", 0.36), aura(MOON.clone().setZ(MOON.z - 0.4), 15, "#7fa8b8", 0.2)];
  const foliage = new THREE.MeshBasicMaterial({ vertexColors, side: THREE.DoubleSide });
  foliage.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: time, uGust: gust });
    shader.vertexShader = `uniform float uTime;\nuniform float uGust;\n${shader.vertexShader.replace("#include <begin_vertex>", swayVertex)}`;
  };
  const garden = new THREE.Mesh(courtyardGeometry(software), foliage);
  const banks = [[-9.4, 1.5, 3.4, 0.34], [-13, 2.2, 5, 0.4], [-19.5, 3.4, 8, 0.4]].map(([z, y, h, opacity], i) => {
    const map = mistMap.clone();
    map.repeat.x = 1.4;
    map.offset.x = i * 0.37;
    textures.push(map);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(44, h), new THREE.MeshBasicMaterial({ map, color: "#7fa3ad", transparent: true, opacity, depthWrite: false, fog: false }));
    m.position.set(-0.6, y, z);
    return { map, mesh: m, speed: 0.006 - i * 0.0015 };
  });
  // The box ends well behind the window wall, so no streak can fall indoors.
  const rain = buildRain(software ? 380 : 1100, 9, { min: V(-13, -0.4, -16.5), size: V(26, 14, 9) });
  group.add(sky, moon, garden, ...banks.map((b) => b.mesh), rain);

  // Steam and incense.
  const vapour = [[CUP, 0.44, 0.85, 1.15, 0.5, "#cfd8d2"], [CENSER, 0.58, 0.6, 1.3, 0.42, "#c9c2b6"]] as const;
  vapour.forEach(([at, lift, w, h, opacity, tint], i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wispMaterial(time, i * 2.7, opacity, tint));
    m.position.set(at.x, at.y + lift + h / 2, at.z);
    group.add(m);
  });
  const smoke = new THREE.BufferGeometry();
  const smokeAt = new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const smokeTint = new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3).setUsage(THREE.DynamicDrawUsage);
  smoke.setAttribute("position", smokeAt).setAttribute("color", smokeTint);
  const puffs = new THREE.Points(smoke, new THREE.PointsMaterial({ map: glow, size: 0.2, vertexColors, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
  puffs.frustumCulled = false;
  group.add(puffs);

  let mood = 0;
  const update = (dt: number, elapsed: number, intensity: number): void => {
    mood += (THREE.MathUtils.clamp(intensity, 0, 1) - mood) * damp(1.6, dt);
    time.value = elapsed;
    gust.value = 0.8 + 0.25 * Math.sin(elapsed * 0.23) + 0.5 * mood;
    rain.material.uniforms.uTime.value = elapsed;
    rain.material.uniforms.uAmount.value = 0.55 + 0.45 * mood;
    rain.material.uniforms.uShade.value = 0.62;
    for (const b of banks) b.map.offset.x += b.speed * dt;

    const breath = 1 + 0.035 * Math.sin(elapsed * 1.3) + 0.018 * Math.sin(elapsed * 3.1 + 1) + 0.12 * mood;
    shade.color.setScalar(1.25 * breath);
    lampLight.intensity = 15 * breath;
    lampAura.opacity = 0.2 * breath;
    halos[0].opacity = 0.36 + 0.03 * Math.sin(elapsed * 0.4);
    candles.forEach(({ mesh, light, aura: halo }, i) => {
      const flick = 1 + 0.07 * Math.sin(elapsed * 7.1 + i * 2) + 0.05 * Math.sin(elapsed * 12.7 + i * 5);
      mesh.scale.set(2 - flick, flick * 1.1, 2 - flick);
      mesh.rotation.z = 0.07 * Math.sin(elapsed * 1.7 + i * 3);
      light.intensity = 9 * flick;
      halo.opacity = 0.4 * flick;
    });
    for (let i = 0; i < PUFFS; i++) {
      const t = (elapsed * 0.13 + i / PUFFS) % 1;
      const wide = 0.02 + 0.2 * t;
      smokeAt.setXYZ(i, CENSER.x + 0.16 * t + wide * Math.sin(t * 9 - elapsed * 0.5), CENSER.y + 0.56 + t * 1.25, CENSER.z + wide * Math.cos(t * 7 - elapsed * 0.4));
      const k = 0.16 * Math.sin(Math.PI * Math.pow(t, 0.6));
      smokeTint.setXYZ(i, k, k * 0.96, k * 0.9);
    }
    smokeAt.needsUpdate = smokeTint.needsUpdate = true;
  };
  update(0, 0, 0);

  const dispose = (): void => {
    group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments || o instanceof THREE.Points) {
        o.geometry.dispose();
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
      } else if (o instanceof THREE.Sprite) {
        o.material.dispose();
      }
    });
    for (const t of textures) t.dispose();
    for (const l of [lampLight, moonLight, ...candles.map((c) => c.light)]) l.dispose();
    group.removeFromParent();
    group.clear();
  };

  return {
    group,
    lighting: LIGHTING,
    cameraEye: [-0.6, 3.6, 8.6],
    cameraTarget: [-0.6, 3.1, -4.5],
    inkOrigin: [-1.1, 3.4, 2.2],
    inkScale: 0.72,
    update,
    dispose,
  };
}
