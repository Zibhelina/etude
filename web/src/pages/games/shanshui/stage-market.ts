// The Midnight Canal Lantern Market, stage of the Lantern Riddles: two rows of timber shopfronts over dark water, moored
// sampans, and eight stone lamps that light up with the player's streak.

import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { createGlowParticleTexture, createPainterlySurfaceTexture, createSeededRng } from "../shared3d/studio3d";
import { calmMotion } from "./motion";
import { Pieces, TAU, blob, damp, place } from "./world-architecture";
import { Joinery, glintMaterial, lathe, latticeTexture, masonryTexture, sculptLantern, sculptSkyLantern, sheet } from "./stage-kit";
import type { ScenarioLighting, ScenarioStage } from "./world-stage";

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const vec = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const hue = (hex: string, gain = 1): THREE.Color => new THREE.Color(hex).multiplyScalar(gain);

/** Height of the quays over the water, the canal's edge, and the line the shopfronts stand on. */
const QUAY = 1.1;
const BANK = 7;
const FRONT = 10.5;
const CANAL_END = -46;
/** Nearest to farthest, which is the order they light in. */
const LAMP_Z = [3.8, 0, -7, -14] as const;
const LAMP_X = 7.8;
const LAMPS = LAMP_Z.flatMap((z) => [vec(-LAMP_X, QUAY, z), vec(LAMP_X, QUAY, z)]);
const LAMP_CORE = 1.78;

const LIGHTING: ScenarioLighting = {
  zenith: "#070d1e", horizon: "#1d2948", coolHorizon: "#101b36", nadir: "#060a14", fogColor: "#111b33", fogDensity: 0.0095,
  keyColor: "#ffba6b", keyIntensity: 1.45, keyPos: [-10, 26, 32], fillSky: "#3e588c", fillGround: "#3b2316", fillIntensity: 0.78,
  night: 1, bloomStrength: 0.68, bloomThreshold: 0.68,
};

const C = {
  timber: hue("#855637"), timberDark: hue("#4a2f21"), timberRed: hue("#8f4c30"), plaster: hue("#b9a78c"), tile: hue("#6b86ad"), tileDark: hue("#3d4e6b"),
  stone: hue("#8d8f92"), stoneDark: hue("#62666c"), thatch: hue("#94683c"), clay: hue("#6b4630"), leaf: hue("#3f5a3a"), gilt: hue("#c99544"), white: hue("#ffffff"),
};

const row = <T>(count: number, make: (i: number) => T): T[] => Array.from({ length: count }, (_, i) => make(i));

/** `top` and `bottom` are half widths at the ridge and at the eave. */
type Slope = Readonly<Record<"top" | "bottom" | "run" | "rise" | "lift", number>>;

/** One tiled slope falling towards +z: concave, with corners swept up and round tile rows down to the eave. */
function roofSlope(j: Joinery, s: Slope, at: THREE.Matrix4, step: number): void {
  const surface = (x: number, v: number): THREE.Vector3 => {
    const u = clamp(Math.abs(x) / lerp(s.top, s.bottom, v), 0, 1);
    return vec(x, s.rise * Math.pow(Math.max(0, 1 - v), 1.45) + s.lift * u ** 5 * v * v, s.run * v);
  };
  const across = (u: number, v: number): THREE.Vector3 => surface((u * 2 - 1) * lerp(s.top, s.bottom, v), v);
  j.solid.add(sheet(across, 14, 6), at, C.tileDark);
  const rows = Math.max(3, Math.round((s.bottom * 2) / step));
  for (let k = 0; k <= rows; k++) {
    const x = lerp(-s.bottom, s.bottom, k / rows) * 0.985;
    const from = s.bottom > s.top ? clamp((Math.abs(x) - s.top) / (s.bottom - s.top), 0, 0.94) : 0;
    const line = row(6, (i) => surface(x, lerp(from, 1.012, i / 5)).add(vec(0, 0.03, 0)));
    j.tube(line, step * 0.23, j.tone(C.tile, 0.34), 4, at);
    const eave = surface(x, 0.9);
    j.solid.add(new THREE.BoxGeometry(0.09, 0.11, 0.62), at.clone().multiply(place(x, eave.y - 0.17, eave.z - 0.2, 0, 0.1)), C.timber);
  }
  const edge = row(15, (i) => across(i / 14, 1).add(vec(0, -0.05, 0)));
  j.tube(edge, 0.075, C.tileDark, 5, at);
  j.tube(edge.map((p) => p.clone().add(vec(0, -0.14, -0.12))), 0.06, C.timberRed, 4, at);
}

/** Four slopes around a centre, with hip ridges that curl past the eaves. */
function hipRoof(j: Joinery, y: number, cz: number, top: readonly [number, number], bottom: readonly [number, number], rise: number, lift: number, step: number): void {
  for (let k = 0; k < 4; k++) {
    const [a, b] = k % 2 ? [1, 0] : [0, 1];
    const yaw = (k * Math.PI) / 2;
    // The slope facing away from the canal is never seen.
    if (k !== 2) {
      const at = place(0, y, cz, yaw).multiply(place(0, 0, top[b]));
      roofSlope(j, { top: top[a], bottom: bottom[a], run: bottom[b] - top[b], rise, lift }, at, step);
    }
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const line = row(9, (i) => {
        const v = (i / 8) * 1.09;
        const fall = rise * Math.pow(Math.max(0, 1 - v), 1.45);
        return vec(sx * lerp(top[0], bottom[0], v), y + fall + lift * v * v + 0.08 + 3 * Math.max(0, v - 0.96), cz + sz * lerp(top[1], bottom[1], v));
      });
      j.tube(line, (t) => 0.13 - 0.07 * t, C.tile, 6);
    }
  }
}

/** Hip-and-gable roof: a sweeping hip below, a pitched crown with a carved ridge above. */
function crownRoof(j: Joinery, y: number, cz: number, half: readonly [number, number], rise: number, lift: number, step: number): void {
  const waist: readonly [number, number] = [half[0] * 0.74, half[1] * 0.5];
  hipRoof(j, y, cz, waist, half, rise * 0.42, lift, step);
  const [base, peak] = [y + rise * 0.42 - 0.04, rise * 0.58];
  for (const yaw of [0, Math.PI]) roofSlope(j, { top: waist[0] + 0.22, bottom: waist[0] + 0.22, run: waist[1] + 0.12, rise: peak, lift: 0.12 }, place(0, base, cz, yaw), step);
  for (const s of [-1, 1]) {
    const x = s * waist[0];
    const gable = sheet((u, v) => vec(x, base + peak * 0.96 * (1 - v) * Math.max(0, 1 - Math.abs(u * 2 - 1)) ** 1.3, cz + (u * 2 - 1) * waist[1] * 0.96), 12, 3);
    j.solid.add(gable, null, C.timber);
    j.box(0.08, peak * 0.62, 0.12, x + s * 0.05, base + peak * 0.3, cz, C.timberDark);
    j.box(0.08, 0.12, waist[1] * 1.1, x + s * 0.05, base + peak * 0.22, cz, C.timberDark);
    const finial = [vec(s * (waist[0] - 0.3), 0, 0), vec(s * (waist[0] + 0.12), 0.05, 0), vec(s * (waist[0] + 0.3), 0.32, 0), vec(s * (waist[0] + 0.16), 0.62, 0), vec(s * (waist[0] - 0.02), 0.6, 0)];
    j.tube(finial, (t) => 0.17 - 0.12 * t, C.tile, 6, place(0, base + peak + 0.1, cz));
  }
  j.box(waist[0] * 2 + 0.1, 0.3, 0.2, 0, base + peak + 0.08, cz, C.tile);
}

/** Fretwork balustrade along x, its feet at `y`. */
function balcony(j: Joinery, width: number, y: number, z: number, bays: number): void {
  for (const [h, t] of [[0.95, 0.1], [0.7, 0.05], [0.12, 0.07]]) j.box(width, t, t + 0.02, 0, y + h, z, C.timberRed);
  const bay = width / bays;
  for (let b = 0; b < bays; b++) {
    const x0 = -width / 2 + b * bay;
    for (let k = 1; k < 8; k++) j.box(0.04, k % 2 ? 0.58 : 0.3, 0.045, x0 + (k / 8) * bay, y + (k % 2 ? 0.41 : 0.27), z, C.timber);
    for (const h of [0.27, 0.42, 0.56]) j.box(bay * (h === 0.42 ? 0.92 : 0.5), 0.035, 0.045, x0 + bay / 2, y + h, z, C.timber);
  }
}

/** Lantern hanging points of a building: x, y, z, scale. */
type Anchor = readonly [number, number, number, number];

interface Building {
  readonly solid: THREE.BufferGeometry;
  readonly glass: THREE.BufferGeometry;
  readonly anchors: readonly Anchor[];
}

/** Columns, lattice windows and brackets of one storey; the wall stands at `z`. */
function storey(j: Joinery, width: number, y: number, h: number, z: number, bays: number, door: boolean): void {
  const bay = width / bays;
  j.box(width, h, 0.16, 0, y + h / 2, z - 0.12, C.timberDark);
  j.box(width, 0.26, 0.3, 0, y + h - 0.13, z + 0.06, C.timberRed);
  j.box(width, 0.12, 0.22, 0, y + h - 0.62, z + 0.05, C.timber);
  for (let b = 0; b <= bays; b++) {
    const x = -width / 2 + b * bay;
    j.post(0.15, 0.16, h, x, y + h / 2, z + 0.06, C.timberRed);
    for (let k = 0; k < 3; k++) j.box(0.24 + k * 0.24, 0.1, 0.24 + k * 0.16, x, y + h - 0.36 + k * 0.12, z + 0.2 + k * 0.05, C.timber);
    if (b === bays) continue;
    const isDoor = door && b === Math.floor(bays / 2);
    const [sill, panes] = [isDoor ? 0.12 : h * 0.24, 3];
    const tall = h - 0.72 - sill;
    const pane = (bay - 0.42) / panes;
    for (let k = 0; k < panes; k++) j.window(pane, tall, x + 0.21 + pane * (k + 0.5), y + sill + tall / 2, z + 0.01, isDoor ? 1.12 : 0.92);
    if (isDoor) j.box(bay - 0.4, tall * 0.3, 0.05, x + bay / 2, y + sill + tall * 0.15, z + 0.03, C.timber);
    else j.box(bay - 0.34, sill, 0.1, x + bay / 2, y + sill / 2, z, j.rng() > 0.5 ? C.plaster : C.timber);
  }
}

/** Side walls and the upstand behind a storey, plain enough to sit in shadow. */
const core = (j: Joinery, width: number, y: number, h: number, front: number, depth: number, tint: THREE.Color): void => {
  j.box(width, h, depth, 0, y + h / 2, front - depth / 2 - 0.2, tint);
  for (const s of [-1, 1]) {
    for (const z of [0.05, 0.5, 0.95]) j.box(0.12, h, 0.2, s * (width / 2 + 0.02), y + h / 2, front - 0.2 - depth * z, C.timber);
    for (const u of [0.04, 0.5, 0.94]) j.box(0.1, 0.18, depth, s * (width / 2 + 0.02), y + h * u, front - 0.2 - depth / 2, C.timber);
    j.glass.add(new THREE.PlaneGeometry(1.1, h * 0.42), place(s * (width / 2 + 0.07), y + h * 0.72, front - depth * 0.28, (s * Math.PI) / 2), C.white.clone().multiplyScalar(0.72));
  }
};

const plinth = (j: Joinery, width: number): void => {
  j.box(width, 0.26, 2.6, 0, 0.13, 0.1, C.stone);
  j.box(2.2, 0.13, 0.4, 0, 0.065, 1.58, C.stone);
};

function awning(j: Joinery, x: number, width: number, tint: THREE.Color): void {
  const cloth = sheet((u, v) => vec(x + (u - 0.5) * width, 3.25 - 0.62 * v - 0.1 * Math.sin(v * Math.PI) - (v > 0.93 ? 0.12 + 0.05 * Math.sin(u * 40) : 0), 0.1 + 1.6 * Math.min(1, v * 1.07)), 28, 12);
  j.solid.add(cloth, null, tint);
  for (const s of [-1, 1]) j.tube([vec(x + s * width * 0.47, 1.7, 0.1), vec(x + s * width * 0.47, 2.6, 1.6)], 0.035, C.timberDark, 5);
}

/** The long two-storey teahouse: arcade, tiled skirt, balcony, sweeping crown. */
function teahouse(width: number, step: number, seed: number): Building {
  const j = new Joinery(createSeededRng(seed));
  const bays = Math.round(width / 2.4);
  const anchors: Anchor[] = [];
  plinth(j, width);
  core(j, width, 0, 4.6, 0, 6, C.plaster);
  storey(j, width, 0.26, 3.75, 0, bays, true);
  hipRoof(j, 3.72, -3, [width / 2, 3], [width / 2 + 0.42, 4.75], 1.02, 0.34, step);
  for (let b = 0; b <= bays; b++) {
    const x = -width / 2 + 0.12 + (b / bays) * (width - 0.24);
    j.post(0.13, 0.14, 3.5, x, 2, 1.18, C.timberRed);
    j.post(0.2, 0.25, 0.24, x, 0.36, 1.18, C.stone);
    j.box(0.1, 0.16, 1.3, x, 3.62, 0.6, C.timber);
    if (b < bays) anchors.push([x + width / bays / 2, 3.05, 1.5, 1.05]);
  }
  j.box(width, 0.2, 0.14, 0, 3.66, 1.18, C.timber);
  awning(j, -width / bays, width / bays - 0.2, hue("#8c4a30"));
  core(j, width - 0.3, 4.6, 3.3, -0.95, 4.6, C.plaster);
  j.box(width, 0.16, 1.3, 0, 4.78, -0.35, C.timber);
  storey(j, width - 0.3, 4.86, 2.95, -0.95, bays, false);
  balcony(j, width - 0.1, 4.86, 0.18, bays);
  for (let b = 0; b <= bays; b++) {
    const x = -width / 2 + 0.12 + (b / bays) * (width - 0.24);
    j.post(0.11, 0.12, 3, x, 6.3, 0.14, C.timberRed);
    if (b < bays) anchors.push([x + width / bays / 2, 7.0, 0.85, 0.95]);
  }
  j.box(width, 0.22, 0.16, 0, 7.72, 0.14, C.timberRed);
  crownRoof(j, 7.72, -3, [width / 2 + 0.75, 4.45], 3.1, 0.62, step);
  return { solid: j.solid.merge(), glass: j.glass.merge(), anchors };
}

/** Narrow whitewashed house with an awning, filling the gaps between the big fronts. */
function townhouse(width: number, step: number, seed: number): Building {
  const j = new Joinery(createSeededRng(seed));
  plinth(j, width);
  core(j, width, 0, 6.7, 0, 6, hue("#d8cdb8"));
  storey(j, width * 0.78, 0.26, 3, 0.05, 2, false);
  awning(j, 0, width * 0.7, hue("#55684c"));
  hipRoof(j, 3.6, -3, [width / 2, 3], [width / 2 + 0.2, 4.2], 0.72, 0.16, step);
  storey(j, width * 0.7, 4.4, 2.15, 0.05, 2, false);
  crownRoof(j, 6.5, -3, [width / 2 + 0.45, 4], 2.3, 0.42, step);
  const anchors: Anchor[] = [-1, 1].flatMap((s) => [0, 1, 2].map((k): Anchor => [s * width * 0.45, 5.75 - k * 0.78, 1.02, 0.74]));
  anchors.push([-width * 0.3, 2.7, 1.3, 0.85], [width * 0.3, 2.7, 1.3, 0.85]);
  return { solid: j.solid.merge(), glass: j.glass.merge(), anchors };
}

/** Three-tier pavilion tower, the tall accent of each row. */
function tower(step: number, seed: number): Building {
  const j = new Joinery(createSeededRng(seed));
  const anchors: Anchor[] = [];
  plinth(j, 7.4);
  const tiers = [[3.3, 0, 3.9], [2.9, 4.55, 2.7], [2.35, 8.1, 2.2]] as const;
  tiers.forEach(([half, y, h], tier) => {
    const front = half - 3.3;
    core(j, half * 2, y, h + 0.6, front, half * 2, tier ? C.timber : C.plaster);
    storey(j, half * 2, y + (tier ? 0.2 : 0.26), h, front, 3, tier === 0);
    // The flank that faces the visitor is as lit as the front.
    for (const s of [-1, 1]) for (const k of [-1, 0, 1]) {
      j.glass.add(new THREE.PlaneGeometry(half * 0.5, h * 0.55), place(s * (half + 0.09), y + h * 0.55, front - half - 0.2 + k * half * 0.58, (s * Math.PI) / 2), C.white.clone().multiplyScalar(0.85));
    }
    if (tier) balcony(j, half * 2 + 0.7, y + 0.2, front + 0.5, 3);
    const [cz, reach] = [front - half, half + 1.35];
    if (tier < 2) {
      const next = tiers[tier + 1][0];
      hipRoof(j, y + h, cz, [next, next], [reach, reach], 1.05, 0.55, step);
    } else crownRoof(j, y + h + 0.1, cz, [reach, reach], 2.9, 0.75, step);
    for (const x of [-1, -0.36, 0.36, 1]) {
      for (let k = 0; k < (tier === 1 && Math.abs(x) === 1 ? 3 : 1); k++) anchors.push([x * (reach - 0.35), y + h - 0.62 - k * 0.8, front + 1.1, 0.8]);
    }
    for (const s of [-1, 1]) for (const k of [0.5, 1.4]) anchors.push([s * (reach - 0.2), y + h - 0.6, front - half * k, 0.8]);
  });
  return { solid: j.solid.merge(), glass: j.glass.merge(), anchors };
}

function sculptBoat(): THREE.BufferGeometry {
  const j = new Joinery(createSeededRng(77));
  const LONG = 5.2;
  const beam = (u: number): number => 0.98 * Math.pow(Math.sin(Math.PI * clamp(u * 0.9 + 0.05, 0, 1)), 0.6);
  const sheer = (u: number): number => 0.48 + 0.62 * Math.abs(u * 2 - 1) ** 2.7;
  const x = (u: number): number => (u - 0.5) * LONG;
  j.solid.add(sheet((u, v) => {
    const a = (v - 0.5) * Math.PI;
    return vec(x(u), sheer(u) - 0.78 * Math.cos(a) * (0.5 + 0.5 * beam(u)), beam(u) * Math.sin(a));
  }, 26, 10), null, (p) => C.timber.clone().multiplyScalar(0.62 + 0.3 * Math.abs(Math.sin(p.y * 11))));
  for (const s of [-1, 1]) {
    j.tube(row(17, (i) => vec(x(i / 16), sheer(i / 16), s * beam(i / 16))), 0.065, C.timber, 6);
    j.tube([vec(-1.25, 0.98, s * 0.84), vec(1.25, 0.98, s * 0.84)], 0.035, C.timber, 5);
    for (const px of [-1.25, -0.42, 0.42, 1.25]) j.box(0.09, 1.3, 0.09, px, 1.05, s * 0.86, C.timber);
    for (let k = 0; k < 9; k++) j.box(0.035, 0.45, 0.035, -1.1 + k * 0.275, 0.74, s * 0.84, C.timberRed);
  }
  for (let k = 0; k < 17; k++) {
    const u = 0.08 + (k / 16) * 0.84;
    j.box(0.24, 0.05, beam(u) * 1.8, x(u), 0.34 + (sheer(u) - 0.48) * 0.8, 0, C.timber);
  }
  // Woven canopy under bent bamboo ribs.
  const arch = (a: number, px: number, r: number): THREE.Vector3 => vec(px, 1.62 + 0.62 * r * Math.cos(a), 1.04 * r * Math.sin(a));
  j.solid.add(sheet((u, v) => arch((v - 0.5) * 2.9, lerp(-1.55, 1.55, u), 1), 20, 12), null, (p) => C.thatch.clone().multiplyScalar(0.62 + 0.32 * Math.abs(Math.sin(p.x * 9 + p.z * 5))));
  for (let k = 0; k < 7; k++) {
    j.tube(row(11, (i) => arch((i / 10 - 0.5) * 2.95, lerp(-1.55, 1.55, k / 6), 1.02)), 0.04, C.timber, 5);
  }
  return j.solid.merge();
}

const BOAT_LANTERNS = [vec(-1.72, 1.2, 0.72), vec(1.72, 1.2, 0.72), vec(-1.72, 1.2, -0.72), vec(1.72, 1.2, -0.72), vec(2.25, 1.62, 0)];

function sculptLampStone(): THREE.BufferGeometry {
  const j = new Joinery(createSeededRng(5));
  j.box(0.86, 0.18, 0.86, 0, 0.09, 0, C.stoneDark);
  j.box(0.68, 0.16, 0.68, 0, 0.26, 0, C.stone);
  j.post(0.27, 0.37, 0.98, 0, 0.83, 0, C.stone, 4);
  j.box(0.52, 0.09, 0.52, 0, 1.34, 0, C.stoneDark);
  j.box(0.72, 0.1, 0.72, 0, 1.43, 0, C.stone);
  for (const a of [-1, 1]) for (const b of [-1, 1]) j.box(0.1, 0.62, 0.1, a * 0.26, LAMP_CORE, b * 0.26, C.stone);
  j.box(0.68, 0.08, 0.68, 0, 2.1, 0, C.stoneDark);
  const roof = lathe([[0.68, 0.06], [0.7, 0.0], [0.5, 0.1], [0.32, 0.23], [0.17, 0.42], [0.06, 0.5]], 4).toNonIndexed();
  roof.computeVertexNormals();
  j.solid.add(roof, place(0, 2.13, 0, Math.PI / 4), C.stone);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + Math.PI / 4;
    j.tube([[0.08, 0.5], [0.3, 0.26], [0.52, 0.12], [0.78, 0.13]].map(([r, y]) => vec(Math.sin(a) * r, 2.15 + y, Math.cos(a) * r)), 0.045, C.stone, 5);
  }
  j.post(0.05, 0.1, 0.16, 0, 2.68, 0, C.stone);
  j.solid.add(new THREE.SphereGeometry(0.09, 8, 6), place(0, 2.8, 0, 0, 0, 0, 1, 1.25, 1), C.stone);
  return j.solid.merge();
}

/** Paper box with two round panes a side; the instance colour carries the flame. */
function sculptLampCore(): THREE.BufferGeometry {
  const p = new Pieces().add(new THREE.BoxGeometry(0.46, 0.56, 0.46), place(0, LAMP_CORE, 0), hue("#ffffff", 0.36));
  for (let k = 0; k < 4; k++) {
    for (const s of [-1, 1]) p.add(new THREE.CircleGeometry(0.1, 14), place(0, LAMP_CORE, 0, (k * Math.PI) / 2).multiply(place(s * 0.112, 0, 0.236, 0, 0, 0, 0.98, 1.9, 1)), C.white);
  }
  return p.merge();
}

/** Coping, balustrades, the arch bridge, jars and barrels: everything that never moves, in world space. */
function sculptQuays(software: boolean): { solid: THREE.BufferGeometry; anchors: Anchor[] } {
  const j = new Joinery(createSeededRng(31));
  const { rng } = j;
  const anchors: Anchor[] = [];
  for (const s of [-1, 1]) {
    for (let z = 20; z > CANAL_END; z -= 1.5) {
      j.box(0.62, 0.2, 1.46, s * (BANK + 0.22), QUAY - 0.04 + rng() * 0.025, z, C.stone);
      if (z > -16 || z < -40) continue;
      j.post(0.13, 0.15, 0.95, s * (BANK + 0.3), QUAY + 0.5, z, C.stone, 4);
      j.solid.add(new THREE.SphereGeometry(0.13, 7, 5), place(s * (BANK + 0.3), QUAY + 1.04, z), C.stone);
      for (const y of [0.32, 0.74]) j.box(0.1, y > 0.5 ? 0.12 : 0.32, 1.3, s * (BANK + 0.3), QUAY + y, z - 0.75, C.stone);
    }
    // Mooring steps down to the boats.
    for (let k = 0; k < 4; k++) j.box(0.5, 0.24, 2, s * (BANK - 0.1 - k * 0.24), QUAY - 0.28 - k * 0.24, -10.4, C.stoneDark);
    for (let k = 0; k < 15; k++) {
      const [x, z] = [s * (FRONT - 1.75 + rng() * 0.35), 3 - k * 2.3 - rng()];
      const size = 0.8 + rng() * 0.4;
      if (k % 3 === 0) {
        j.solid.add(lathe([[0.2, 0], [0.32, 0.2], [0.34, 0.4], [0.22, 0.6], [0.26, 0.68]], 10), place(x, QUAY, z, 0, 0, 0, size), j.tone(C.clay, 0.5));
      } else if (k % 3 === 1) {
        j.solid.add(lathe([[0.26, 0], [0.34, 0.4], [0.26, 0.8], [0.001, 0.8]], 10), place(x, QUAY, z, 0, 0, 0, size), j.tone(C.timber));
        for (const y of [0.2, 0.6]) j.solid.add(new THREE.TorusGeometry(0.325, 0.02, 4, 12), place(x, QUAY + y * size, z, 0, Math.PI / 2, 0, size), C.stoneDark);
      } else if (rng() > 0.4) j.box(0.6 * size, 0.5 * size, 0.6 * size, x, QUAY + 0.25 * size, z, C.timber, rng());
      else {
        j.post(0.28, 0.2, 0.36, x, QUAY + 0.18, z, C.clay);
        j.solid.add(blob(0.5 * size, 9, 0.5, 2.6, k + s), place(x, QUAY + 0.75, z), (_, n) => C.leaf.clone().multiplyScalar(0.7 + 0.45 * n.y));
      }
    }
  }

  // The footbridge that closes the view.
  const deck = (x: number): number => QUAY + 3.1 * Math.max(0, Math.cos((x / (BANK + 1.4)) * (Math.PI / 2))) ** 1.1;
  const outline = new THREE.Shape().moveTo(-BANK - 1.4, -0.4).lineTo(-4.6, -0.4);
  outline.absellipse(0, -0.4, 4.6, 3.7, Math.PI, 0, true, 0);
  outline.lineTo(BANK + 1.4, -0.4);
  for (let i = 0; i <= 28; i++) outline.lineTo(lerp(1, -1, i / 28) * (BANK + 1.4), deck(lerp(1, -1, i / 28) * (BANK + 1.4)));
  j.solid.add(new THREE.ExtrudeGeometry(outline, { depth: 2.6, bevelEnabled: false, curveSegments: 24 }), place(0, 0, -31.3), C.stoneDark);
  for (const z of [-28.75, -31.25]) {
    for (const [h, r] of [[0.02, 0.12], [0.82, 0.08], [0.48, 0.05]]) j.tube(row(25, (i) => vec(lerp(-8.2, 8.2, i / 24), deck(lerp(-8.2, 8.2, i / 24)) + h, z)), r, C.stone, 5);
    for (let k = 0; k <= 12; k++) j.box(0.2, 1.05, 0.2, lerp(-8.2, 8.2, k / 12), deck(lerp(-8.2, 8.2, k / 12)) + 0.5, z, C.stone);
    for (let k = 0; k < 15; k++) {
      const a = ((k + 0.5) / 15) * Math.PI;
      j.box(0.42, 0.7, 0.12, Math.cos(a) * 4.8, -0.4 + Math.sin(a) * 3.9, z + (z > -30 ? 0.12 : -0.12), C.stone, 0, 0, a);
    }
  }
  for (const x of [-4.8, -1.6, 1.6, 4.8]) anchors.push([x, deck(x) - 0.25, -28.4, 0.7]);

  // Garlands from roof to roof, behind the airspace the riddle lanterns rise through.
  for (const [z, high] of software ? [[-19, 9.9]] : [[-12.5, 10.4], [-19, 9.9], [-25.5, 9.5]]) {
    const cord = (t: number): THREE.Vector3 => vec(lerp(-9.6, 9.6, t), high - 1.9 * (1 - (2 * t - 1) ** 2), z + 0.9 * (t - 0.5));
    j.tube(row(21, (i) => cord(i / 20)), 0.022, C.timberDark, 4);
    for (let k = 1; k < 12; k++) {
      const p = cord(k / 12);
      anchors.push([p.x, p.y - 0.62, p.z, k % 2 ? 0.72 : 0.56]);
    }
  }
  return { solid: j.solid.merge(), anchors };
}

// ---------------------------------------------------------------------------
// Textures and materials
// ---------------------------------------------------------------------------

interface Shared {
  readonly uTime: { value: number };
  readonly uGlow: { value: number };
  readonly uSway: { value: number };
  /** Lamp positions, with how brightly each burns in w. */
  readonly uLamps: { value: THREE.Vector4[] };
}

/** Light the lanterns shed on `p`: two rows under each bank's eaves, plus the stone lamps that burn. */
const LANTERN_LIGHT = /* glsl */ `
  uniform vec4 uLamps[8]; uniform float uGlow;
  float shed(vec3 to, vec3 n, float reach) {
    float d2 = dot(to, to); return max(0.0, 0.14 + 0.86 * dot(n, to / sqrt(d2 + 1e-4))) / (1.0 + d2 * reach);
  }
  vec3 lanternLight(vec3 p, vec3 n) {
    float bank = p.x < 0.0 ? -1.0 : 1.0; float rhythm = 0.8 + 0.2 * cos(p.z * 2.6);
    float rows = 0.62 * shed(vec3(bank * 8.8 - p.x, 4.3 - p.y, 0.0), n, 0.34) + 0.42 * shed(vec3(bank * 9.2 - p.x, 8.1 - p.y, 0.0), n, 0.3);
    vec3 light = vec3(1.0, 0.5, 0.22) * rows * rhythm * uGlow;
    for (int i = 0; i < 8; i++) light += vec3(1.0, 0.6, 0.23) * uLamps[i].w * 1.7 * shed(uLamps[i].xyz - p, n, 0.42); return light;
  }
`;

function litMaterial(shared: Shared, map: THREE.Texture, vertexColors: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, vertexColors, side: vertexColors ? THREE.DoubleSide : THREE.FrontSide, roughness: 0.86, envMapIntensity: 0.6 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vStage;")
      .replace("#include <project_vertex>", /* glsl */ `#include <project_vertex>
        vec4 stageAt = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          stageAt = instanceMatrix * stageAt;
        #endif
        vStage = (modelMatrix * stageAt).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vStage;\n${LANTERN_LIGHT}`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * lanternLight(vStage, inverseTransformDirection(normal, viewMatrix));");
  };
  return m;
}
/** Glowing paper: a hot core seen face on, deepening to `rim` at the silhouette. */
function lanternMaterial(shared: Shared, heart: THREE.Color, rim: THREE.Color): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    fog: true, side: THREE.DoubleSide, vertexColors: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uHeart: { value: heart }, uRim: { value: rim } }, vertexShader: /* glsl */ `
      uniform float uTime, uSway; varying vec3 vTint, vNormalV, vEye; varying float vUp, vPulse;
      #include <fog_pars_vertex>
      void main() {
        mat4 world = modelMatrix;
        #ifdef USE_INSTANCING
          world = modelMatrix * instanceMatrix;
        #endif
        float phase = dot(world[3].xyz, vec3(1.7, 0.9, 2.3)); vec3 p = position; p.x += (0.86 - p.y) * uSway * sin(uTime * 1.15 + phase);
        p.z += (0.86 - p.y) * uSway * 0.7 * sin(uTime * 0.83 + phase * 1.7); vec4 mvPosition = viewMatrix * world * vec4(p, 1.0); vTint = color.rgb;
        vUp = position.y; vPulse = 0.95 + 0.05 * sin(uTime * 5.0 + phase * 3.0); vNormalV = mat3(viewMatrix) * mat3(world) * normal;
        vEye = -mvPosition.xyz; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHeart, uRim; uniform float uGlow; varying vec3 vTint, vNormalV, vEye; varying float vUp, vPulse;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        float facing = abs(dot(normalize(vNormalV), normalize(vEye))); float core = pow(facing, 3.6) * smoothstep(0.62, -0.12, abs(vUp + 0.06));
        float ribs = 0.86 + 0.14 * smoothstep(-0.7, 0.3, cos(vUp * 58.0)); float paper = step(0.98, min(vTint.r, min(vTint.g, vTint.b)));
        vec3 col = mix(vTint * 0.75, mix(uRim, uHeart, core) * ribs * vPulse * uGlow, paper); gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  Object.assign(m.uniforms, shared);
  return m;
}

const WATER_VERTEX = /* glsl */ `
  uniform mat4 textureMatrix; varying vec4 vMirror; varying vec3 vStage;
  #include <fog_pars_vertex>
  void main() {
    vMirror = textureMatrix * vec4(position, 1.0); vec4 world = modelMatrix * vec4(position, 1.0); vStage = world.xyz;
    vec4 mvPosition = viewMatrix * world; gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

/** With MIRROR the banks are sampled from a real reflection; without it, the reflected ray is traced to a sketch of the fronts. */
const WATER_FRAGMENT = /* glsl */ `
  uniform vec3 color; uniform sampler2D tDiffuse; uniform float uTime; uniform vec4 uLamps[8]; uniform float uGlow; varying vec4 vMirror;
  varying vec3 vStage;
  #include <common>
  #include <fog_pars_fragment>
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
  }
  // Long lazy crests lying across the view, with finer chop on top.
  float swell(vec2 p) {
    return noise(p * vec2(0.55, 1.5) + vec2(uTime * 0.12, uTime * 0.3)) * 0.6 + noise(p * vec2(1.5, 4.6) - vec2(uTime * 0.2, uTime * 0.42)) * 0.3 + noise(p * vec2(3.4, 11.0) + uTime * 0.5) * 0.1;
  }
  vec3 banks(vec3 from, vec3 ray) {
    float side = ray.x < 0.0 ? -1.0 : 1.0; float t = (side * 9.4 - from.x) / (abs(ray.x) < 1e-3 ? side * 1e-3 : ray.x); vec3 hit = from + ray * t;
    float bay = 0.35 + 0.65 * pow(0.5 + 0.5 * cos(hit.z * 2.6), 2.0);
    float row = exp(-2.2 * pow(hit.y - 4.2, 2.0)) + 0.8 * exp(-1.6 * pow(hit.y - 8.0, 2.0));
    float panes = smoothstep(1.4, 2.0, hit.y) * smoothstep(8.6, 7.0, hit.y) * 0.16;
    vec3 sum = (vec3(1.5, 0.42, 0.12) * row * bay + vec3(1.0, 0.55, 0.2) * panes) * step(hit.z, 12.0) * step(-44.0, hit.z) * uGlow;
    for (int i = 0; i < 8; i++) {
      vec3 to = uLamps[i].xyz - from;
      sum += vec3(2.4, 1.3, 0.45) * uLamps[i].w * exp(-3.2 * dot(cross(to, ray), cross(to, ray))) * step(0.0, dot(to, ray));
    }
    return sum;
  }
  void main() {
    vec2 p = vStage.xz; vec3 eye = cameraPosition - vStage; float away = length(eye); float e = 0.05 + away * 0.0035; float h = swell(p);
    vec2 slope = vec2(swell(p + vec2(e, 0.0)) - h, swell(p + vec2(0.0, e)) - h) / e; slope *= 1.0 / (1.0 + away * 0.035);
    vec3 n = normalize(vec3(-slope.x * 0.05, 1.0, -slope.y * 0.09)); float facing = max(dot(n, eye / away), 0.0); vec3 seen = vec3(0.0);
    #ifdef MIRROR
      vec2 uv = vMirror.xy / vMirror.w + slope * vec2(0.011, 0.034); float total = 0.0;
      for (int i = -3; i <= 3; i++) {
        float k = float(i) / 3.0; float w = 1.0 - 0.7 * k * k; vec2 tap = uv + vec2(k * slope.x * 0.004, k * 0.026);
        seen += min(texture2D(tDiffuse, clamp(tap, 0.002, 0.998)).rgb, vec3(3.0)) * w; total += w;
      }
      seen /= total;
    #else
      seen = banks(vStage, reflect(-eye / away, n)) + vec3(0.012, 0.022, 0.055);
    #endif
    float crest = smoothstep(0.42, 0.72, h); float fresnel = mix(0.5, 1.0, pow(1.0 - facing, 2.2)); vec3 deep = color * (0.75 + 0.5 * crest);
    vec3 col = deep + seen * fresnel * (0.72 + 0.62 * crest);
    // Wet shade under the quay walls.
    col *= 0.55 + 0.45 * smoothstep(${(BANK + 0.1).toFixed(1)}, ${(BANK - 1.4).toFixed(1)}, abs(p.x)); gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

function buildWater(software: boolean, shared: Shared): { mesh: THREE.Mesh; free: () => void } {
  const plane = new THREE.PlaneGeometry(18, 18 - CANAL_END + 6);
  const uniforms = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } };
  const shader = { name: "MarketCanal", uniforms, vertexShader: WATER_VERTEX, fragmentShader: WATER_FRAGMENT };
  const deep = "#070f24";
  let mesh: THREE.Mesh;
  let free: () => void;
  if (software) {
    const material = new THREE.ShaderMaterial({ ...shader, fog: true });
    Object.assign(material.uniforms, shared, { color: { value: new THREE.Color(deep) }, textureMatrix: { value: new THREE.Matrix4() } });
    mesh = new THREE.Mesh(plane, material);
    free = () => material.dispose();
  } else {
    const mirror = new Reflector(plane, { color: deep, textureWidth: 1280, textureHeight: 720, multisample: 2, shader: { ...shader, fragmentShader: `#define MIRROR\n${WATER_FRAGMENT}` } });
    const material = mirror.material as THREE.ShaderMaterial;
    material.fog = true;
    Object.assign(material.uniforms, shared);
    mesh = mirror;
    free = () => mirror.dispose();
  }
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0, (18 + 6 + CANAL_END) / 2);
  return { mesh, free: () => { free(); plane.dispose(); } };
}

// ---------------------------------------------------------------------------
// Stage
// ---------------------------------------------------------------------------

type HouseKind = "teahouse" | "townhouse" | "tower";

/** Each bank from the visitor to the bridge and on into the haze: kind, centre z, scale. */
const ROWS: readonly (readonly (readonly [HouseKind, number, number])[])[] = [
  [["teahouse", 5.4, 1], ["teahouse", -4.4, 1], ["townhouse", -11.6, 1], ["tower", -17.8, 1], ["townhouse", -24.1, 0.96], ["teahouse", -31.4, 0.92], ["tower", -40.4, 0.9]],
  [["teahouse", 5.4, 1], ["teahouse", -4.4, 1], ["townhouse", -11.6, 1.02], ["tower", -17.8, 1.04], ["teahouse", -26.7, 0.94], ["townhouse", -34, 0.95], ["tower", -40.6, 0.86]],
];
const SKYLINE: readonly (readonly [HouseKind, number, number, number])[] = [["teahouse", -8.6, -51, 0.72], ["tower", -1.6, -55, 0.72], ["teahouse", 5.8, -52, 0.7], ["tower", 13, -56, 0.95], ["tower", -15, -57, 1]];

export function buildMarketStage(software: boolean): ScenarioStage {
  const group = new THREE.Group();
  group.name = "shanshui-market";
  const calm = calmMotion();
  const rng = createSeededRng(888);
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(thing: T): T => {
    owned.push(thing);
    return thing;
  };
  const shared: Shared = {
    uTime: { value: 0 }, uGlow: { value: 1 }, uSway: { value: calm ? 0.015 : 0.07 },
    uLamps: { value: LAMPS.map((p) => new THREE.Vector4(p.x, p.y + LAMP_CORE, p.z, 0)) },
  };

  const brushwork = own(createPainterlySurfaceTexture({ base: "#e6e0d6", accentA: "#ffffff", accentB: "#8f8578", size: 256, seed: 9, strokes: 260 }));
  const masonry = own(masonryTexture());
  const glow = own(createGlowParticleTexture(64));
  const solid = own(litMaterial(shared, brushwork, true));
  const stone = own(litMaterial(shared, masonry, false));
  const glass = own(new THREE.MeshBasicMaterial({ map: own(latticeTexture()), vertexColors: true, color: new THREE.Color(0.82, 0.66, 0.46) }));
  const paper = own(lanternMaterial(shared, new THREE.Color(2.1, 0.62, 0.13), new THREE.Color(0.72, 0.045, 0.018)));
  const skyPaper = own(lanternMaterial(shared, new THREE.Color(1.9, 0.95, 0.32), new THREE.Color(0.95, 0.32, 0.07)));

  const addSolid = (mesh: THREE.Mesh): THREE.Mesh => {
    mesh.castShadow = mesh.receiveShadow = !software;
    group.add(mesh);
    return mesh;
  };

  // Shopfronts -----------------------------------------------------------------
  const step = software ? 0.62 : 0.34;
  const kinds: Readonly<Record<HouseKind, Building>> = { teahouse: teahouse(9.6, step, 3), townhouse: townhouse(4.4, step, 14), tower: tower(step, 25) };
  const sites: Record<HouseKind, THREE.Matrix4[]> = { teahouse: [], townhouse: [], tower: [] };
  ROWS.forEach((row, k) => {
    const side = k ? 1 : -1;
    for (const [kind, z, scale] of row) sites[kind].push(place(side * FRONT, QUAY, z, (-side * Math.PI) / 2, 0, 0, scale));
  });
  for (const [kind, x, z, scale] of SKYLINE) sites[kind].push(place(x, QUAY, z, 0, 0, 0, scale));

  const quays = sculptQuays(software);
  const hung = quays.anchors.map(([x, y, z, s]) => place(x, y, z, rng() * TAU, 0, 0, s));
  for (const kind of ["teahouse", "townhouse", "tower"] as const) {
    const house = kinds[kind];
    for (const [form, material] of [[own(house.solid), solid], [own(house.glass), glass]] as const) {
      const mesh = own(new THREE.InstancedMesh(form, material, sites[kind].length));
      sites[kind].forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.frustumCulled = false;
      if (material === solid) addSolid(mesh);
      else group.add(mesh);
    }
    for (const site of sites[kind]) for (const [x, y, z, s] of house.anchors) hung.push(site.clone().multiply(place(x, y, z, 0, 0, 0, s)));
  }

  // Quays and water ------------------------------------------------------------
  const slab = (w: number, h: number, at: THREE.Matrix4): void => {
    const g = own(new THREE.PlaneGeometry(w, h));
    const uv = g.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / 3.6, (uv.getY(i) * h) / 3);
    g.applyMatrix4(at);
    addSolid(new THREE.Mesh(g, stone));
  };
  for (const s of [-1, 1]) {
    slab(114, 34, place(s * (BANK + 17), QUAY, -33, Math.PI / 2, -Math.PI / 2));
    slab(114, 2.4, place(s * BANK, QUAY - 1.2, -33, (-s * Math.PI) / 2));
  }
  slab(BANK * 2, 44, place(0, QUAY, CANAL_END - 22, 0, -Math.PI / 2));
  slab(BANK * 2, 2.4, place(0, QUAY - 1.2, CANAL_END));
  addSolid(new THREE.Mesh(own(quays.solid), solid));
  const water = buildWater(software, shared);
  group.add(water.mesh);

  // Hanging lanterns and their halos ---------------------------------------------
  const lanternForm = own(sculptLantern(software ? 8 : 14));
  const hanging = own(new THREE.InstancedMesh(lanternForm, paper, hung.length));
  hung.forEach((m, i) => hanging.setMatrixAt(i, m));
  hanging.frustumCulled = false;
  group.add(hanging);

  const glints = (spots: readonly { at: THREE.Vector3; size: number; tint: THREE.Color }[], twinkle: number, order: number): THREE.Points => {
    const g = own(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.Float32BufferAttribute(spots.flatMap((s) => s.at.toArray()), 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(spots.flatMap((s) => s.tint.toArray()), 3));
    g.setAttribute("aSize", new THREE.Float32BufferAttribute(spots.map((s) => s.size), 1));
    const material = own(glintMaterial(shared, glow, twinkle));
    const points = new THREE.Points(g, material);
    const viewport = new THREE.Vector4();
    points.onBeforeRender = (renderer) => {
      material.uniforms.uViewport.value = renderer.getCurrentViewport(viewport).w;
    };
    points.frustumCulled = false;
    points.renderOrder = order;
    group.add(points);
    return points;
  };
  const halo = new THREE.Color(0.11, 0.024, 0.006);
  // The first eight belong to the stone lamps, dark until lit.
  const halos = glints([
    ...LAMPS.map((p) => ({ at: p.clone().add(vec(0, LAMP_CORE, 0)), size: 4.2, tint: new THREE.Color(0, 0, 0) })),
    ...hung.map((m) => ({ at: new THREE.Vector3().setFromMatrixPosition(m), size: 2.5 * m.getMaxScaleOnAxis(), tint: halo })),
  ], 0.12, 3);
  const haloTint = halos.geometry.getAttribute("color");
  glints(row(software ? 220 : 620, () => {
    const [turn, height, bright] = [(rng() - 0.5) * 3, 0.1 + 0.85 * rng(), rng() ** 3];
    const at = vec(Math.sin(turn) * Math.cos(height), Math.sin(height), -Math.cos(turn) * Math.cos(height)).multiplyScalar(170);
    return { at, size: 0.3 + 0.7 * bright, tint: new THREE.Color(0.62, 0.74, 1).lerp(new THREE.Color(1, 0.86, 0.66), rng() * 0.7).multiplyScalar(0.45 + 0.8 * bright) };
  }), 0.55, -5);

  // Stone lamps ----------------------------------------------------------------
  const lampStone = own(new THREE.InstancedMesh(own(sculptLampStone()), solid, LAMPS.length));
  const lampCores = own(new THREE.InstancedMesh(own(sculptLampCore()), own(new THREE.MeshBasicMaterial({ vertexColors: true })), LAMPS.length));
  const unlit = new THREE.Color(0.075, 0.07, 0.075);
  const flame = new THREE.Color(2.2, 1.12, 0.3);
  const tint = new THREE.Color();
  LAMPS.forEach((p, i) => {
    const m = place(p.x, p.y, p.z);
    lampStone.setMatrixAt(i, m);
    lampCores.setMatrixAt(i, m);
    lampCores.setColorAt(i, unlit);
  });
  lampStone.frustumCulled = lampCores.frustumCulled = false;
  addSolid(lampStone);
  group.add(lampCores);
  const lamps = LAMPS.map(() => ({ lit: 0, flare: 0, on: false }));

  // Sampans --------------------------------------------------------------------
  const boatForm = own(sculptBoat());
  const boats = [[-4.3, 4, 1.35], [4.5, 3.6, 1.78], [4.4, -5, 1.45], [-4.7, -5.6, 1.7], [-4.5, -15, 1.5], [4.8, -15.8, 1.66]].map(([x, z, yaw], k) => {
    const boat = new THREE.Group();
    const lights = own(new THREE.InstancedMesh(lanternForm, paper, BOAT_LANTERNS.length));
    BOAT_LANTERNS.forEach((p, i) => lights.setMatrixAt(i, place(p.x, p.y, p.z, 0, 0, 0, 0.6)));
    const hull = new THREE.Mesh(boatForm, solid);
    hull.castShadow = hull.receiveShadow = !software;
    boat.add(hull, lights);
    boat.position.set(x, 0, z);
    boat.rotation.y = yaw;
    group.add(boat);
    return { boat, x, z, yaw, phase: k * 1.9 };
  });

  // Sky lanterns, kept to the far sky and off the middle of the canal -------------
  const drifting = row(software ? 18 : 44, (k) => ({
    x: (k % 2 ? 1 : -1) * (4.5 + rng() * 27), z: -34 - rng() * 46, from: rng(), speed: 0.007 + rng() * 0.008, size: 0.8 + rng() * 0.8, phase: rng() * TAU,
  }));
  const sky = own(new THREE.InstancedMesh(own(sculptSkyLantern()), skyPaper, drifting.length));
  sky.frustumCulled = false;
  group.add(sky);
  const [pose, spin, where, size, euler] = [new THREE.Matrix4(), new THREE.Quaternion(), vec(0, 0, 0), vec(1, 1, 1), new THREE.Euler()];

  const update = (dt: number, elapsed: number, intensity: number, lampsLit = 0): void => {
    const pace = calm ? 0.35 : 1;
    const t = elapsed * pace;
    shared.uTime.value = t;
    shared.uGlow.value = 0.92 + 0.2 * clamp(intensity, 0, 1);

    lamps.forEach((lamp, i) => {
      const on = i < lampsLit;
      if (on && !lamp.on) lamp.flare = calm ? 0 : 1;
      lamp.on = on;
      lamp.lit += ((on ? 1 : 0) - lamp.lit) * damp(on ? 6 : 3, dt);
      lamp.flare *= Math.exp(-2.6 * dt);
      const burn = lamp.lit * (1 + 0.9 * lamp.flare + 0.05 * Math.sin(t * 7 + i * 2.1) * Math.sin(t * 3.1 + i));
      shared.uLamps.value[i].w = burn;
      lampCores.setColorAt(i, tint.copy(unlit).lerp(flame, Math.min(1, lamp.lit)).multiplyScalar(1 + 0.6 * lamp.flare));
      haloTint.setXYZ(i, 0.34 * burn, 0.14 * burn, 0.034 * burn);
    });
    if (lampCores.instanceColor) lampCores.instanceColor.needsUpdate = true;
    haloTint.needsUpdate = true;

    for (const b of boats) {
      b.boat.position.set(b.x + 0.1 * Math.sin(t * 0.31 + b.phase), -0.02 + 0.055 * Math.sin(t * 0.9 + b.phase), b.z + 0.14 * Math.sin(t * 0.23 + b.phase * 2));
      b.boat.rotation.set(0.03 * Math.sin(t * 0.8 + b.phase), b.yaw + 0.03 * Math.sin(t * 0.27 + b.phase), 0.018 * Math.sin(t * 0.7 + b.phase * 1.4));
    }

    drifting.forEach((d, i) => {
      const rise = (d.from + t * d.speed) % 1;
      where.set(d.x + 1.4 * Math.sin(t * 0.17 + d.phase), lerp(5, 38, rise), d.z);
      spin.setFromEuler(euler.set(0.08 * Math.sin(t * 0.6 + d.phase), t * 0.1 + d.phase, 0.08 * Math.sin(t * 0.5 + d.phase * 2)));
      sky.setMatrixAt(i, pose.compose(where, spin, size.setScalar(d.size * smoothstep(rise, 0, 0.08) * (1 - smoothstep(rise, 0.88, 1)) + 1e-4)));
    });
    sky.instanceMatrix.needsUpdate = true;
  };
  update(0, 0, 0);

  let disposed = false;
  return {
    group,
    lighting: LIGHTING,
    cameraEye: [0, 5.4, 17.5],
    cameraTarget: [0, 5.2, -14],
    inkOrigin: [-1.2, 4.4, 7],
    inkScale: 0.9,
    update,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      water.free();
      for (const thing of owned.splice(0)) thing.dispose();
      group.removeFromParent();
      group.clear();
    },
  };
}
