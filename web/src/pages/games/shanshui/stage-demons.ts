// The Burning Pagoda arena of the Demon Seal mode: a rain-wet basalt causeway that runs through the carved demon gate to
// the pagoda on fire behind it, watched over by talisman pillars and bronze braziers.

import * as THREE from "three";
import { createGlowParticleTexture, createPainterlySurfaceTexture, createSeededRng } from "../shared3d/studio3d";
import { calmMotion } from "./motion";
import { FLAME, MIST, NOISE, SMOKE, buildCards, buildEmbers, buildRain, geometry, lathe, paintTexture, type Card, type EmberSource, type Live } from "./stage-kit";
import { Pieces, Scatter, TAU, blob, damp, noise3, place, taperedTube, type Tint } from "./world-architecture";
import type { ScenarioLighting, ScenarioStage } from "./world-stage";

const LIGHTING: ScenarioLighting = {
  zenith: "#191118", horizon: "#7a3520", coolHorizon: "#382228", nadir: "#120c10", fogColor: "#2a1816", fogDensity: 0.011,
  keyColor: "#ff9b54", keyIntensity: 2.1, keyPos: [-15, 24, 17], fillSky: "#7590b8", fillGround: "#33252a", fillIntensity: 1.7,
  night: 0.85, bloomStrength: 0.72, bloomThreshold: 0.68,
};

/** Half width of the causeway between its kerbs. */
const ROAD = 4.4;
const GATE_Z = -12;
/** Gate columns. The three demon lanes squeeze through the centre bay and fan out on the causeway beyond it. */
const [INNER, OUTER] = [4.1, 9.3];
const PILLARS = [[-6.8, 3], [6.8, 3], [-6.8, -6], [6.8, -6]] as const;
const BRAZIERS = [[-5.45, 4.3], [5.45, 4.3], [-5.55, -4.5], [5.55, -4.5]] as const;
const BRAZIER_RIM = 1.22;

const tone = (hex: string): THREE.Color => new THREE.Color(hex);
const C = {
  granite: tone("#75808a"), graniteDark: tone("#4b535d"), basalt: tone("#30353d"), moss: tone("#33472a"), tile: tone("#59616e"), charcoal: tone("#35343b"),
  vermilion: tone("#a8301c"), vermilionDeep: tone("#5e1a13"), bronze: tone("#8f6a3a"), gold: tone("#d6a04a"), bark: tone("#4a372c"), barkDark: tone("#241a18"),
};

type Vec3 = readonly [number, number, number];
const vec = ([x, y, z]: Vec3): THREE.Vector3 => new THREE.Vector3(x, y, z);
const curve = (rows: readonly Vec3[], count: number): THREE.Vector3[] => new THREE.CatmullRomCurve3(rows.map(vec)).getPoints(count - 1);
const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
/** Uneven, hand-worked colour with grime gathered low and under ledges. */
const worn = (c: THREE.Color, seed: number): Tint => (p, n) =>
  c.clone().multiplyScalar(0.86 + 0.22 * noise3(p.x * 1.3 + seed, p.y * 1.3, p.z * 1.3) + 0.12 * n.y).lerp(C.moss, 0.35 * THREE.MathUtils.smoothstep(noise3(p.x * 0.9, p.y * 0.9 + seed, p.z * 0.9) - p.y * 0.12, 0.1, 0.6));

/** One bucket per material; each becomes a single draw call. */
type Kit = Readonly<Record<"stone" | "carved" | "rock" | "timber" | "tile" | "bronze" | "glow", Pieces>>;

/** Seal script, centred on the points it is drawn at. */
function serif(ctx: CanvasRenderingContext2D, px: number): void {
  ctx.font = `700 ${px}px "Noto Serif SC", "Source Han Serif SC", "Songti SC", serif`;
  [ctx.textAlign, ctx.textBaseline] = ["center", "middle"];
}

/** Cloud scrolls in relief, light on top and inked in the cuts. */
function paintCarving(ctx: CanvasRenderingContext2D): void {
  const rng = createSeededRng(77);
  ctx.fillStyle = "#b9b5ad";
  ctx.fillRect(0, 0, 512, 512);
  ctx.lineCap = "round";
  for (let k = 0; k < 46; k++) {
    const [x, y, r, spin] = [(k % 7) * 73 + rng() * 40, Math.floor(k / 7) * 73 + rng() * 40, 22 + rng() * 20, rng() > 0.5 ? 1 : -1];
    const start = rng() * TAU;
    // Repeats across the seams so the shaft shows no joint.
    for (const [ox, oy] of [[0, 0], [-512, 0], [0, -512], [-512, -512]]) {
      for (const [shift, width, ink] of [[3, 9, "#45413f"], [0, 6, "#e6e1d6"]] as const) {
        ctx.strokeStyle = ink;
        ctx.lineWidth = width;
        ctx.beginPath();
        for (let i = 0; i <= 34; i++) {
          const a = start + spin * (i / 34) * TAU * 1.6;
          const q = r * (1 - i / 40);
          ctx.lineTo(x + ox + Math.cos(a) * q + shift, y + oy + Math.sin(a) * q + shift);
        }
        ctx.stroke();
      }
    }
  }
}

function paintTalisman(ctx: CanvasRenderingContext2D): void {
  const wash = ctx.createLinearGradient(0, 0, 0, 96);
  for (const [at, c] of [[0, "#d99a2c"], [0.5, "#ffd566"], [1, "#d08c26"]] as const) wash.addColorStop(at, c);
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, 1024, 96);
  ctx.fillStyle = ctx.strokeStyle = "#b3200f";
  for (const y of [6, 86]) ctx.fillRect(0, y, 1024, 4);
  serif(ctx, 58);
  ctx.lineWidth = 5;
  [..."敕令镇妖封魔急急"].forEach((char, k) => {
    ctx.fillText(char, 40 + k * 128, 50);
    ctx.beginPath();
    for (let i = 0; i <= 12; i++) ctx.lineTo(78 + k * 128 + i * 3.4, 48 + 22 * Math.sin(i * 1.5 + k));
    ctx.stroke();
  });
}

/** Rings, trigrams and seal script, white on black for additive light. */
function paintSeal(ctx: CanvasRenderingContext2D): void {
  ctx.fillRect(0, 0, 1024, 1024);
  ctx.translate(512, 512);
  ctx.strokeStyle = ctx.fillStyle = "#ffffff";
  const loop = (points: number, r: number, width: number, turn = 0): void => {
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let k = 0; k <= points; k++) ctx.lineTo(Math.cos(turn + (k / points) * TAU) * r, Math.sin(turn + (k / points) * TAU) * r);
    ctx.stroke();
  };
  for (const [r, w] of [[496, 9], [478, 3], [372, 4], [356, 2], [214, 6], [198, 2]]) loop(96, r, w);
  for (const turn of [0, Math.PI / 4]) loop(4, 356, 4, turn);
  serif(ctx, 74);
  [7, 6, 5, 4, 3, 2, 1, 0].forEach((trigram, k) => {
    for (let row = 0; row < 3; row++) {
      if (trigram & (1 << row)) ctx.fillRect(-52, row * 26 - 462, 104, 14);
      else for (const x of [-52, 10]) ctx.fillRect(x, row * 26 - 462, 42, 14);
    }
    ctx.rotate(Math.PI / 8);
    ctx.fillText("天地玄黄镇邪封魔"[k], 0, -424);
    ctx.rotate(Math.PI / 8);
  });
  serif(ctx, 260);
  ctx.fillText("镇", 0, 12);
}

function paintPlaque(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = "#160806";
  ctx.fillRect(0, 0, 512, 224);
  [ctx.strokeStyle, ctx.lineWidth, ctx.fillStyle] = ["#c9812e", 12, "#ff6a30"];
  ctx.strokeRect(12, 12, 488, 200);
  serif(ctx, 168);
  ctx.fillText("妖", 150, 118);
  ctx.fillText("门", 362, 118);
}

/** u runs from the valley between two barrel tiles to their crown, v from ridge to eave. */
function paintTile(ctx: CanvasRenderingContext2D): void {
  const across = ctx.createLinearGradient(0, 0, 64, 0);
  for (const [at, c] of [[0, "#1d1b20"], [0.45, "#77747c"], [1, "#e4dfdc"]] as const) across.addColorStop(at, c);
  ctx.fillStyle = across;
  ctx.fillRect(0, 0, 64, 256);
  ctx.fillStyle = "rgba(10,8,12,0.45)";
  for (let y = 0; y < 256; y += 21) ctx.fillRect(0, y, 64, 5);
}

/** `lift` is how far the corners sweep up; `stretch` widens the roof along x, for the long caps of walls and gates. */
interface Roof { readonly sides: number; readonly inner: number; readonly outer: number; readonly top: number; readonly eave: number; readonly lift: number; readonly stretch?: number }

/** s runs -1..1 between two corners, t runs 0 (ridge) to 1 (eave). */
function roofPoint(r: Roof, k: number, s: number, t: number): THREE.Vector3 {
  const half = Math.PI / r.sides;
  const mid = k * half * 2;
  const near = Math.abs(s) ** 3.2 * t ** 3;
  const reach = THREE.MathUtils.lerp(r.inner, r.outer, t);
  const [out, across] = [reach * Math.cos(half) * (1 + near * 0.05), reach * Math.sin(half) * s * (1 + near * 0.1)];
  return new THREE.Vector3((Math.sin(mid) * out + Math.cos(mid) * across) * (r.stretch ?? 1), r.eave + (r.top - r.eave) * (1 - t) ** 1.8 + near * r.lift, Math.cos(mid) * out - Math.sin(mid) * across);
}

function addRoof(kit: Kit, r: Roof, frame: THREE.Matrix4): void {
  const [position, uv, index]: [number[], number[], number[]] = [[], [], []];
  const rows = 9;
  for (let k = 0; k < r.sides; k++) {
    const wide = 2 * r.outer * Math.sin(Math.PI / r.sides) * (k % 2 ? 1 : (r.stretch ?? 1));
    const barrels = Math.max(2, Math.round(wide / 0.36));
    const cols = barrels * 4;
    const base = position.length / 3;
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const crown = 0.5 - 0.5 * Math.cos((i / 4) * TAU);
        const p = roofPoint(r, k, (i / cols) * 2 - 1, j / rows);
        position.push(p.x, p.y + crown * 0.085, p.z);
        uv.push(0.04 + crown * 0.92, j / rows);
        if (i === cols || j === rows) continue;
        const a = base + j * (cols + 1) + i;
        index.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2);
      }
    }
    // The hip ridge runs past the eave and curls into a horn.
    const hip = Array.from({ length: 9 }, (_, i) => roofPoint(r, k, 1, i / 8).add(new THREE.Vector3(0, 0.08, 0)));
    const away = hip[8].clone().setY(0).normalize();
    for (const [out, up] of [[0.2, 0.13], [0.34, 0.36], [0.33, 0.6]]) hip.push(hip[8].clone().addScaledVector(away, out).setY(hip[8].y + up));
    kit.timber.add(taperedTube(hip, (t) => 0.115 * (t > 0.75 ? 1.06 - (t - 0.75) * 3.6 : 1), 6), frame, C.charcoal);
    const eave = Array.from({ length: 17 }, (_, i) => roofPoint(r, k, (i / 16) * 2 - 1, 1).add(new THREE.Vector3(0, -0.05, 0)));
    kit.timber.add(taperedTube(eave, () => 0.085, 5), frame, C.vermilionDeep);
    // Soffit with rafters.
    for (let i = 1; i < 16; i += 2) {
      const inner = roofPoint(r, k, (i / 16) * 2 - 1, 0.3).setY(r.eave - 0.12);
      kit.timber.add(taperedTube([inner, eave[i].clone().add(new THREE.Vector3(0, -0.05, 0))], () => 0.05, 4), frame, C.vermilion);
    }
  }
  kit.tile.add(geometry({ position: [position, 3], uv: [uv, 2] }, index), frame, C.tile);
}

const PAGODA = place(0, 0.8, -26, 0, 0, 0, 0.99);

function buildPagoda(kit: Kit): void {
  const at = (...a: Parameters<typeof place>): THREE.Matrix4 => PAGODA.clone().multiply(place(...a));
  const flat = Math.PI / 8;
  const ring = (k: number, r: number): THREE.Vector3 => new THREE.Vector3(Math.sin((k + 0.5) * flat * 2) * r, 0, Math.cos((k + 0.5) * flat * 2) * r);
  for (const [r0, r1, y, h, c] of [[7.1, 7.4, -0.2, 1.2, C.graniteDark], [7.3, 7.3, 0.45, 0.14, C.granite], [6.2, 6.4, 0.85, 0.9, C.graniteDark], [6.4, 6.4, 1.34, 0.14, C.granite]] as const) {
    kit.stone.add(new THREE.CylinderGeometry(r0, r1, h, 8), at(0, y, 0, flat), worn(c, 3));
  }
  // Floor, storey height, wall radius and eave radius of each tier.
  const tiers = [[1.4, 3.9, 3.9, 6.1], [6.35, 1.75, 3.35, 5.35], [9.25, 1.5, 2.85, 4.7], [11.75, 1.35, 2.4, 4.1], [14.0, 1.2, 1.98, 3.55]] as const;
  tiers.forEach(([floor, high, r, eaveR], tier) => {
    const eave = floor + high;
    const last = tier === tiers.length - 1;
    addRoof(kit, { sides: 8, inner: last ? 0.2 : tiers[tier + 1][2] + 0.1, outer: eaveR, top: last ? eave + 1.75 : tiers[tier + 1][0] + 0.02, eave, lift: 0.5 }, PAGODA);
    kit.timber.add(new THREE.CylinderGeometry(r * 0.93, r * 0.93, high, 8), at(0, floor + high / 2, 0, flat), C.vermilionDeep);
    kit.timber.add(new THREE.CylinderGeometry(eaveR * 0.8, r, 0.34, 8, 1, true), at(0, eave - 0.16, 0, flat), C.vermilion);
    if (tier) kit.timber.add(new THREE.CylinderGeometry(r + 0.62, r + 0.5, 0.16, 8), at(0, floor + 0.05, 0, flat), C.vermilionDeep);
    for (let k = 0; k < 8; k++) {
      const [c, d] = [ring(k, r), ring(k + 1, r)];
      const mid = c.clone().add(d).multiplyScalar(0.5);
      const [yaw, long] = [Math.atan2(mid.x, mid.z), c.distanceTo(d)];
      // u across the wall, y up from the floor, out from the wall face.
      const on = (u: number, y: number, out = 0): THREE.Matrix4 =>
        at(mid.x + Math.cos(yaw) * u + Math.sin(yaw) * out, floor + y, mid.z - Math.sin(yaw) * u + Math.cos(yaw) * out, yaw);
      kit.timber.add(new THREE.CylinderGeometry(0.15, 0.17, high, 9), at(c.x, floor + high / 2, c.z), C.vermilion);
      for (const y of [0.12, high * 0.76, high - 0.14]) kit.timber.add(box(long, 0.17, 0.2), on(0, y), C.vermilion);
      for (let i = 0; i < 5; i++) kit.timber.add(box(0.24, 0.24, 0.5), on((i / 4 - 0.5) * long * 0.9, high - 0.36, 0.18), i % 2 ? C.gold : C.vermilion);
      // Storeys burn from within: three lit bays per wall behind dark lattice.
      const [paneW, paneH, paneY] = [long * 0.27, high * 0.55, high * 0.44];
      for (const bay of [-1, 0, 1]) {
        const u = bay * long * 0.305;
        kit.glow.add(new THREE.PlaneGeometry(paneW, paneH), on(u, paneY, 0.02), (p) => new THREE.Color(1, 0.27, 0.045).multiplyScalar(0.7 + 0.5 * noise3(p.x * 1.7, p.y * 1.9, tier + k)));
        for (const i of [-0.5, -0.17, 0.17, 0.5]) kit.timber.add(box(0.05, paneH, 0.07), on(u + i * paneW, paneY, 0.05), C.vermilionDeep);
        for (const i of [-0.5, 0, 0.5]) kit.timber.add(box(paneW, 0.05, 0.07), on(u, paneY + i * paneH, 0.05), C.vermilionDeep);
      }
      if (!tier) continue;
      const rail = (long * (r + 0.55)) / r;
      for (const [y, h] of [[0.62, 0.08], [0.4, 0.05]]) kit.timber.add(box(rail, h, 0.08), on(0, y, 0.52), C.vermilion);
      for (let i = 0; i < 9; i++) kit.timber.add(box(0.055, 0.5, 0.055), on((i / 8 - 0.5) * rail, 0.36, 0.52), i % 4 ? C.vermilionDeep : C.vermilion);
    }
  });
  // Bronze spire: bowl, nine rings, flame jewel.
  kit.bronze.add(lathe([[0.55, 16.7], [0.5, 17.0], [0.22, 17.15], [0.09, 17.3], [0.05, 18.75], [0.001, 19.1]], 12), PAGODA, C.bronze);
  for (let k = 0; k < 9; k++) kit.bronze.add(new THREE.TorusGeometry(0.34 - k * 0.026, 0.055, 6, 16), at(0, 17.35 + k * 0.13, 0, 0, Math.PI / 2), C.gold);
  kit.bronze.add(new THREE.SphereGeometry(0.15, 10, 8), at(0, 18.65, 0), C.gold);

  // Grand stair up to the burning hall.
  for (let k = 0; k < 9; k++) kit.stone.add(box(4.6, 0.24, 0.5), place(0, 0.12 + k * 0.225, -15.4 - k * 0.48), worn(k % 2 ? C.granite : C.graniteDark, k));
  for (const s of [-1, 1]) {
    kit.stone.add(box(0.42, 0.5, 5), place(s * 2.5, 1.25, -17.4, 0, 0.43), worn(C.granite, 5));
    for (let k = 0; k < 4; k++) {
      const [y, z] = [1.0 + k * 0.62, -15.5 - k * 1.35];
      kit.stone.add(box(0.26, 1.15, 0.26), place(s * 2.5, y + 0.2, z), worn(C.granite, k));
      kit.stone.add(new THREE.SphereGeometry(0.2, 8, 6), place(s * 2.5, y + 0.88, z), C.granite);
    }
    // Courtyard wall and side halls close the view on both sides of the gate.
    kit.timber.add(box(15, 3.1, 0.5), place(s * 14.4, 1.5, -18.5), worn(C.vermilionDeep, 8));
    addRoof(kit, { sides: 4, inner: 0.12, outer: 0.95, top: 3.75, eave: 3.1, lift: 0.12, stretch: 11.4 }, place(s * 14.4, 0, -18.5));
    kit.timber.add(box(7.4, 4, 5), place(s * 14, 2, -25.5), C.vermilionDeep);
    for (let k = -2; k <= 2; k++) kit.glow.add(new THREE.PlaneGeometry(0.9, 1), place(s * 14 + k * 1.4, 3.2, -22.95), new THREE.Color(0.8, 0.3, 0.09));
    addRoof(kit, { sides: 4, inner: 1.2, outer: 5.2, top: 6.7, eave: 4.3, lift: 0.7, stretch: 1.35 }, place(s * 14, 0, -25.5));
    kit.timber.add(box(3.2, 0.42, 0.42), place(s * 14, 6.8, -25.5), C.charcoal);
  }
}

function addLion(kit: Kit, x: number, z: number): void {
  const s = -Math.sign(x);
  kit.stone.add(box(1.25, 0.24, 1.45), place(x, 0.12, z), worn(C.graniteDark, 2));
  kit.carved.add(box(1.02, 0.66, 1.2), place(x, 0.55, z), C.graniteDark);
  kit.stone.add(box(1.18, 0.14, 1.36), place(x, 0.95, z), worn(C.granite, 4));
  const part = (r: number, px: number, py: number, pz: number, sx = 1, sy = 1, sz = 1): void => {
    kit.stone.add(blob(r, 8, 0.12, 2.2, px * 9 + py), place(x + px * s, 1.02 + py, z + pz, 0, 0, 0, sx, sy, sz), worn(C.granite, py));
  };
  part(0.4, 0, 0.34, -0.22, 0.95, 0.95, 1.15);
  part(0.34, 0, 0.62, 0.08, 1, 1.35, 0.9);
  part(0.33, 0.04, 1.12, 0.2, 1.05, 1, 1);
  part(0.19, 0.05, 1.02, 0.48, 1.15, 0.8, 0.9);
  for (const k of [-1, 1]) {
    part(0.13, k * 0.2, 0.32, 0.36, 1, 2.6, 1);
    part(0.15, k * 0.2, 0.07, 0.46, 1, 0.6, 1.4);
    part(0.09, k * 0.27, 1.4, 0.16);
  }
  // Mane of tight curls.
  for (let k = 0; k < 13; k++) part(0.105, Math.cos((k / 12) * Math.PI) * 0.37, 0.95 + Math.sin((k / 12) * Math.PI) * 0.44, 0.02 + (k % 2) * 0.09);
}

function buildGate(kit: Kit): void {
  for (const s of [-1, 1]) {
    for (const [x, high, w] of [[s * INNER, 7.3, 0.86], [s * OUTER, 6.3, 0.74]]) {
      kit.stone.add(box(w * 1.75, 0.4, w * 2.3), place(x, 0.2, GATE_Z), worn(C.graniteDark, x));
      kit.stone.add(box(w * 1.45, 0.7, w * 1.9), place(x, 0.7, GATE_Z), worn(C.granite, x));
      kit.carved.add(box(w, high, w), place(x, high / 2, GATE_Z), C.granite);
      // Drum stones brace every column fore and aft.
      for (const z of [-1, 1]) kit.stone.add(new THREE.CylinderGeometry(0.42, 0.42, w * 0.7, 16), place(x, 1.4, GATE_Z + z * w * 0.72, 0, 0, Math.PI / 2), worn(C.granite, z));
      kit.stone.add(box(w * 1.25, 0.16, w * 1.25), place(x, high, GATE_Z), C.graniteDark);
      kit.stone.add(new THREE.CylinderGeometry(w * 0.46, w * 0.5, 0.62, 12), place(x, high + 0.36, GATE_Z), worn(C.granite, 7));
      kit.stone.add(lathe([[0.3, 0], [0.42, 0.14], [0.36, 0.34], [0.12, 0.52], [0.001, 0.62]], 10), place(x, high + 0.66, GATE_Z), C.graniteDark);
    }
    addLion(kit, s * 5.55, GATE_Z + 1.9);
  }
  // Each bay: tie beam, carved panel, crowning beam, tiled cap. Centre bay stands taller.
  for (const [x, wide, y, panel] of [[0, INNER * 2, 5.0, 0.86], [-(INNER + OUTER) / 2, OUTER - INNER, 4.75, 0.56], [(INNER + OUTER) / 2, OUTER - INNER, 4.75, 0.56]]) {
    kit.stone.add(box(wide, 0.34, 0.62), place(x, y, GATE_Z), worn(C.granite, x));
    kit.carved.add(box(wide - 0.5, panel, 0.42), place(x, y + 0.17 + panel / 2, GATE_Z), C.granite);
    kit.stone.add(box(wide + 0.3, 0.28, 0.7), place(x, y + 0.3 + panel, GATE_Z), worn(C.granite, x + 2));
    for (let u = -0.42; u < 0.43; u += 0.14) kit.stone.add(box(0.2, 0.24, 0.95), place(x + u * wide, y + 0.54 + panel, GATE_Z), C.graniteDark);
    const roofY = y + 0.62 + panel;
    addRoof(kit, { sides: 4, inner: 0.14, outer: 1.15, top: roofY + 0.62, eave: roofY, lift: 0.3, stretch: (wide - 0.5) / 1.63 }, place(x, 0, GATE_Z));
    kit.stone.add(box(wide * 0.92, 0.2, 0.26), place(x, roofY + 0.7, GATE_Z), C.graniteDark);
    for (const s of [-1, 1]) {
      // Carved brackets soften the corners where beam meets column.
      for (let k = 0; k < 4; k++) kit.stone.add(box(0.34, 0.24 * (4 - k), 0.3), place(x + s * (wide / 2 - 0.55 - k * 0.32), y - 0.17 - 0.12 * (4 - k), GATE_Z), worn(C.granite, k));
      kit.stone.add(taperedTube(curve([[0, 0, 0], [s * 0.3, 0.1, 0], [s * 0.5, 0.42, 0], [s * 0.28, 0.66, 0]], 10), (t) => 0.13 * (1 - t * 0.7), 6), place(x + s * wide * 0.44, roofY + 0.7, GATE_Z), C.graniteDark);
    }
  }
  // Two dragons on the ridge chase a flaming pearl.
  for (const s of [-1, 1]) {
    const body = curve([[2.7, 0.5, 0], [2.3, 0.12, 0], [1.85, 0.42, 0], [1.4, 0.16, 0], [1.0, 0.5, 0], [0.66, 0.74, 0]].map(([x, y, z]) => [x * s, y, z] as const), 34);
    kit.stone.add(taperedTube(body, (t) => 0.05 + 0.12 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.62), 8), place(0, 7.2, GATE_Z), C.graniteDark);
    for (let k = 3; k < 33; k += 3) kit.stone.add(new THREE.ConeGeometry(0.06, 0.24, 4), place(body[k].x, 7.36 + body[k].y, GATE_Z), C.granite);
    kit.stone.add(blob(0.2, 7, 0.25, 2.5, 4), place(s * 0.6, 7.98, GATE_Z, 0, 0, 0, 1.4, 0.9, 0.9), C.graniteDark);
  }
  kit.glow.add(new THREE.SphereGeometry(0.17, 12, 8), place(0, 7.95, GATE_Z), new THREE.Color(1.6, 0.6, 0.16));
}

const SHAFT = 0.53;

function buildPillar(kit: Kit, x: number, z: number): void {
  for (const [w, h, y, c] of [[1.8, 0.34, 0.17, C.graniteDark], [1.56, 0.2, 0.44, C.granite], [1.42, 0.26, 1.0, C.granite]] as const) kit.stone.add(box(w, h, w), place(x, y, z), worn(c, x + y));
  kit.carved.add(box(1.28, 0.4, 1.28), place(x, 0.72, z), C.graniteDark);
  kit.carved.add(new THREE.CylinderGeometry(SHAFT * 0.94, SHAFT, 4.7, 24), place(x, 3.45, z), C.granite);
  for (const [y, r, h] of [[1.24, 0.65, 0.22], [5.02, 0.58, 0.12], [5.8, 0.67, 0.2], [5.98, 0.58, 0.16]]) kit.stone.add(new THREE.CylinderGeometry(r, r, h, 20), place(x, y, z), worn(C.granite, y));
  // Lotus bud.
  kit.stone.add(lathe([[0.3, 6.05], [0.4, 6.25], [0.35, 6.6], [0.16, 7.0], [0.001, 7.2]], 14), place(x, 0, z), worn(C.graniteDark, 1));
  for (let k = 0; k < 14; k++) {
    const [a, high] = [(k / 7) * TAU + (k > 6 ? 0.45 : 0), k > 6 ? 6.6 : 6.26];
    kit.stone.add(blob(0.19, 6, 0.05, 1, 2), place(x + Math.sin(a) * (k > 6 ? 0.25 : 0.33), high, z + Math.cos(a) * (k > 6 ? 0.25 : 0.33), a, -0.25, 0, 0.95, 1.4, 0.5), C.granite);
  }
}

function buildBrazier(kit: Kit, x: number, z: number): void {
  kit.stone.add(new THREE.CylinderGeometry(0.72, 0.8, 0.14, 20), place(x, 0.07, z), worn(C.graniteDark, x));
  kit.bronze.add(lathe([[0.001, 0.42], [0.36, 0.45], [0.6, 0.66], [0.66, 0.88], [0.56, 1.08], [0.55, 1.13], [0.68, 1.16], [0.68, BRAZIER_RIM], [0.56, BRAZIER_RIM], [0.5, 1.06], [0.001, 1.02]], 24), place(x, 0, z), worn(C.bronze, x));
  kit.bronze.add(new THREE.TorusGeometry(0.655, 0.035, 6, 28), place(x, 0.84, z, 0, Math.PI / 2), C.gold);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * TAU + Math.PI / 3;
    const [s, c] = [Math.sin(a), Math.cos(a)];
    kit.bronze.add(taperedTube(curve([[s * 0.42, 0.66, c * 0.42], [s * 0.6, 0.46, c * 0.6], [s * 0.46, 0.28, c * 0.46], [s * 0.54, 0.12, c * 0.54]], 10), (t) => 0.15 - 0.09 * Math.sin(t * Math.PI * 0.8), 8), place(x, 0, z), C.bronze);
  }
  for (let k = 0; k < 12; k++) kit.bronze.add(new THREE.SphereGeometry(0.05, 6, 5), place(x + Math.sin((k / 12) * TAU) * 0.64, 0.98, z + Math.cos((k / 12) * TAU) * 0.64), C.gold);
  for (const s of [-1, 1]) kit.bronze.add(taperedTube(curve([[s * 0.6, 0.86, 0], [s * 0.86, 0.96, 0], [s * 0.84, 1.3, 0], [s * 0.94, 1.52, 0]], 12), () => 0.065, 7), place(x, 0, z), C.bronze);
  kit.glow.add(new THREE.CircleGeometry(0.52, 18), place(x, 1.12, z, 0, -Math.PI / 2), new THREE.Color(1.5, 0.45, 0.1));
}

/** Paper talisman spiralling down a pillar. `aFree` is 0 where it is bound to the stone and 1 at a loose tip. */
function talismanRibbon(x: number, z: number): THREE.BufferGeometry {
  const [position, uv, free, index]: [number[], number[], number[], number[]] = [[], [], [], []];
  const spin = Math.sign(x);
  const count = 150;
  const [a0, sweep, r] = [-0.5 * spin, (TAU * 2 + 0.8) * spin, SHAFT + 0.05];
  const wrap = (u: number): THREE.Vector3 => new THREE.Vector3(Math.sin(a0 + sweep * u) * r, 4.75 - 3.0 * u, Math.cos(a0 + sweep * u) * r);
  const [start, end] = [wrap(0), wrap(1)];
  const [out0, out1] = [start.clone().sub(wrap(0.01)).setY(0).normalize(), end.clone().sub(wrap(0.99)).setY(0).normalize()];
  let run = 0;
  let last: THREE.Vector3 | null = null;
  for (let i = 0; i <= count; i++) {
    const u = -0.16 + (i / count) * 1.42;
    const loose = u < 0 ? -u / 0.16 : u > 1 ? (u - 1) / 0.26 : 0;
    const p = u < 0 ? start.clone().addScaledVector(out0, loose * 1.0).add(new THREE.Vector3(0, 0.12 * loose - 0.5 * loose * loose, 0.2 * loose))
      : u > 1 ? end.clone().addScaledVector(out1, loose * 1.5).add(new THREE.Vector3(0, -0.45 * loose - 0.25 * loose * loose, 0.35 * loose))
      : wrap(u);
    if (last) run += p.distanceTo(last);
    last = p;
    // Swallowtail cut at the tips.
    for (const v of [-1, 0, 1]) {
      const notch = loose > 0.97 && v === 0 ? 0.88 : 1;
      position.push(x + p.x * notch, p.y + v * 0.2, z + p.z * notch);
      uv.push((spin * run) / 3.6, v * 0.5 + 0.5);
      free.push(loose);
    }
    if (i < count) for (const k of [0, 1]) index.push(i * 3 + k, i * 3 + k + 3, i * 3 + k + 1, i * 3 + k + 1, i * 3 + k + 3, i * 3 + k + 4);
  }
  return geometry({ position: [position, 3], uv: [uv, 2], aFree: [free, 1] }, index);
}

/** x, y, z, radius, height stretch. */
const CRAGS: readonly (readonly [number, number, number, number, number])[] = [
  [-13.2, 0.2, -3.5, 3.6, 1.5], [-10.6, 0, -8.5, 2.3, 1.7], [-16, 1, -10, 4.6, 1.9], [-11.6, 0, 1.2, 1.9, 1.1], [-13.5, 0, -14, 2.8, 1.2],
  [13.4, 0.2, -4.5, 3.7, 1.4], [10.8, 0, -8.6, 2.3, 1.6], [17, 1, -12, 5, 2.3], [11.6, 0, 1, 1.9, 1.1], [13.6, 0, -14.4, 2.7, 1.3], [23, 0, -22, 6, 2.2], [-24, 0, -24, 6, 1.9],
  [-6.5, -0.2, 9.3, 1.15, 0.85], [6.6, -0.2, 9.3, 1.15, 0.85], [-9, -0.1, 5.8, 1.1, 0.9], [9, -0.1, 5.6, 1.1, 0.9], [-9.1, -0.1, -2, 0.8, 1], [9.2, -0.1, -2.4, 0.9, 0.9],
];

function buildCliffs(kit: Kit): void {
  CRAGS.forEach(([x, y, z, r, tall], k) => {
    const g = blob(r, r > 2 ? 26 : 14, 0.5, 1.5, k * 3.7);
    const pos = g.getAttribute("position");
    // Split the face into upright basalt slabs.
    for (let i = 0; i < pos.count; i++) {
      const [px, py, pz] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      const slab = 1 + 0.2 * noise3(px * 1.9 + k, py * 0.35, pz * 1.9) + 0.06 * noise3(px * 4, py * 3, pz * 4);
      pos.setXYZ(i, px * slab, py * (1 + 0.1 * noise3(px, k, pz)), pz * slab);
    }
    kit.rock.add(g, place(x, y, z, k, 0, 0, 1, tall, 1), (p, n) =>
      C.basalt.clone().multiplyScalar(1.15 + 0.6 * noise3(p.x * 2.2, p.y * 0.5, p.z * 2.2)).lerp(C.moss, 0.8 * THREE.MathUtils.smoothstep(n.y + 0.4 * noise3(p.x * 2, p.y * 2, p.z * 2), 0.55, 0.95)));
  });
}

/** Root, size, and the side each pine leans and reaches to. */
const PINES: readonly (readonly [Vec3, number, 1 | -1])[] = [[[-11.9, 3, -2.8], 1.4, 1], [[12, 3.2, -5], 1.15, -1], [[-13, 2.2, -13.4], 1.05, 1], [[18.6, 10.4, -13], 0.75, -1]];

/** Limbs as start on trunk, reach, rise and depth, in units of tree size. */
const LIMBS = [[0.42, 3.4, 0.5, 1.0], [0.56, -2.3, 0.7, 0.6], [0.66, 4.6, 0.2, 0.2], [0.76, 2.6, 0.9, -1.4], [0.86, -2.0, 0.8, -0.5], [0.97, 2.2, 0.7, 0.6]] as const;

function buildPines(kit: Kit, needles: Scatter, software: boolean): void {
  const rng = createSeededRng(2207);
  const tufts = software ? 30 : 95;
  const bark: Tint = (p, n) => C.barkDark.clone().lerp(C.bark, THREE.MathUtils.clamp(0.5 + 0.7 * noise3(p.x * 5, p.y * 2.2, p.z * 5) + 0.25 * n.y, 0, 1));
  for (const [root, size, lean] of PINES) {
    const frame = place(...root, 0, 0, 0, size);
    const trunk = curve([[-lean * 0.5, -1.6, 0], [0, 0, 0], [lean * 0.95, 1.3, 0.2], [lean * 0.35, 2.7, 0], [lean * 1.2, 3.9, -0.2], [lean * 0.9, 5.0, 0]], 40);
    kit.timber.add(taperedTube(trunk, (t) => (0.5 - 0.36 * t + 0.35 * Math.max(0, 0.25 - t)) * (1 + 0.16 * Math.sin(t * 31)), 9), frame, bark);
    const pads: [THREE.Vector3, number][] = [[trunk[39].clone().add(new THREE.Vector3(0, 0.25, 0)), 1.15]];
    for (const [t, reach, rise, depth] of LIMBS) {
      const from = trunk[Math.round(t * 39)];
      const limb = curve([[0, 0, 0], [reach * 0.3, rise * 0.75, depth * 0.3], [reach * 0.62, rise * 0.35, depth * 0.8], [reach, rise, depth]].map(([x, y, z]) => [from.x + x * lean, from.y + y + (rng() - 0.5) * 0.2, from.z + z] as const), 18);
      kit.timber.add(taperedTube(limb, (u) => 0.17 * (1 - u * 0.75) * (1 + 0.15 * Math.sin(u * 22 + t * 9)), 7), frame, bark);
      for (const [u, r] of [[17, 1.05], [12, 0.85], [8, 0.55]]) pads.push([limb[u].clone().add(new THREE.Vector3((rng() - 0.5) * 0.5, 0.22, (rng() - 0.5) * 0.7)), r * (0.85 + rng() * 0.35)]);
    }
    for (const [at, r] of pads) {
      kit.rock.add(blob(r * 0.8, 8, 0.4, 2, at.x), frame.clone().multiply(place(at.x, at.y, at.z, 0, 0, 0, 1, 0.26, 0.8)), new THREE.Color("#1c2b18"));
      for (let k = 0; k < tufts; k++) {
        const [a, q] = [rng() * TAU, Math.sqrt(rng())];
        const [dx, dz, dy] = [Math.cos(a) * q * r, Math.sin(a) * q * r * 0.8, (1 - q * q) * r * 0.36 * (rng() > 0.2 ? 1 : -0.6)];
        const tone = new THREE.Color("#22381f").lerp(new THREE.Color("#7d9a48"), THREE.MathUtils.clamp(0.25 + dy * 1.5 + rng() * 0.35, 0, 1));
        needles.add(frame.clone().multiply(place(at.x + dx, at.y + dy, at.z + dz, a, 0, 0, 0.8 + rng() * 0.5).multiply(place(0, 0, 0, 0, 0, -q * 0.7))), tone);
      }
    }
  }
}

/** A spray of pine needles, each one a sliver. */
function needleTuft(): THREE.BufferGeometry {
  const [position, normal]: [number[], number[]] = [[], []];
  for (let k = 0; k < 13; k++) {
    const [a, out] = [k * 2.4, 0.16 + 0.75 * (k / 13)];
    const [x, z, y] = [Math.cos(a) * out, Math.sin(a) * out, Math.sqrt(1 - out * out)];
    const [w, l] = [0.03, 0.3];
    position.push(-z * w, 0, x * w, z * w, 0, -x * w, x * l, y * l, z * l);
    for (let i = 0; i < 3; i++) normal.push(x * 0.5, 0.85, z * 0.5);
  }
  return geometry({ position: [position, 3], normal: [normal, 3] });
}

/** Torn storm cloud lit from below by the fire, over two ranges of far peaks. */
const createSkyMaterial = (live: Live): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  depthTest: false,
  uniforms: { ...live, uZenith: { value: tone(LIGHTING.zenith) }, uHorizon: { value: tone(LIGHTING.horizon) }, uCool: { value: tone(LIGHTING.coolHorizon) }, uNadir: { value: tone(LIGHTING.nadir) }, uFog: { value: tone(LIGHTING.fogColor) } },
  vertexShader: "varying vec3 vDir;\nvoid main() { vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); }",
  fragmentShader: /* glsl */ `
    uniform vec3 uZenith, uHorizon, uCool, uNadir, uFog;
    uniform float uTime, uStorm;
    varying vec3 vDir;
    ${NOISE}
    void main() {
      vec3 dir = normalize(vDir);
      float h = dir.y, az = atan(dir.x, -dir.z), fire = exp(-az * az * 5.0);
      vec3 col = mix(mix(uCool, uHorizon * 0.85, 0.25 + 0.75 * fire), uZenith, smoothstep(0.08, 0.5, h));
      vec2 p = vec2(az * 4.2 + uTime * 0.012, h * 10.0 - az * 1.6);
      float bank = fbm(p + 1.9 * vec2(fbm(p * 0.8 + 3.0), fbm(p * 0.8 - 6.0 + uTime * 0.01)));
      vec3 dark = mix(vec3(0.03, 0.032, 0.048), vec3(0.055, 0.02, 0.022), fire);
      col = mix(col, dark, smoothstep(0.4, 0.62, bank) * smoothstep(0.02, 0.22, h) * 0.85);
      // Undersides catch the blaze.
      float rim = smoothstep(0.34, 0.42, bank) * (1.0 - smoothstep(0.43, 0.54, bank)) * smoothstep(0.03, 0.16, h) * (1.0 - smoothstep(0.2, 0.62, h));
      col += mix(vec3(0.13, 0.045, 0.05), vec3(0.4, 0.1, 0.045), fire) * rim * (0.2 + 0.6 * fire) * (1.0 + 0.5 * uStorm);
      col += vec3(0.3, 0.075, 0.025) * exp(-dot(vec2(az, h - 0.08), vec2(az, h - 0.08)) * 16.0) * (0.55 + 0.35 * uStorm);
      float far = 0.05 + 0.13 * fbm(vec2(az * 5.0 + 2.0, 1.0)) + 0.02 * vnoise(vec2(az * 40.0, 3.0));
      float close = 0.02 + 0.15 * fbm(vec2(az * 3.4 + 9.0, 5.0)) + 0.012 * vnoise(vec2(az * 60.0, 8.0));
      col = mix(mix(uCool * 0.75, uHorizon * 0.5, fire * 0.7), col, smoothstep(-0.004, 0.004, h - far));
      col = mix(mix(uFog, uCool * 0.5, 0.4), col, smoothstep(-0.004, 0.004, h - close));
      gl_FragColor = vec4(mix(uNadir, col, smoothstep(-0.3, -0.02, h)), 1.0);
    }
  `,
});

/** Position and glow size of everything the wet floor mirrors: braziers, gate threshold, pagoda. */
const FIRES: readonly THREE.Vector4[] = [
  ...BRAZIERS.map(([x, z]) => new THREE.Vector4(x, 1.8, z, 0.42)),
  new THREE.Vector4(0, 3.4, -21, 1.5),
  ...[-1, 1].flatMap((s) => [new THREE.Vector4(s * 2.9, 3.6, -20.6, 0.75), new THREE.Vector4(s * 4.9, 8, -22, 1.0)]),
];

/** Rain-wet basalt: slabs laid in the shader, polished by water, with the fires drawn out along the reflected ray. */
function createCausewayMaterial(live: Live, map: THREE.Texture): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: "#2a3038", map, roughness: 0.5, metalness: 0.12, envMapIntensity: 0.45 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, live, { uFires: { value: FIRES } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vAt;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = (modelMatrix * vec4(position, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", /* glsl */ `#include <common>
        varying vec3 vAt;
        uniform vec4 uFires[${FIRES.length}];
        uniform float uTime, uStorm;
        ${NOISE}
        float joint(float c, float row) { return c + 0.42 * (hash(vec2(c, row * 3.7)) - 0.5); }
        /** Distance to the nearest joint in metres, and the slab's own random number. */
        vec2 slab(vec2 p, vec2 size) {
          p += 0.05 * (vec2(vnoise(p * 1.7), vnoise(p * 1.7 + 9.0)) - 0.5);
          float row = floor(p.y / size.y);
          float x = p.x / size.x + hash(vec2(row, 4.0));
          float c = floor(x);
          if (x < joint(c, row)) c -= 1.0;
          else if (x > joint(c + 1.0, row)) c += 1.0;
          vec2 q = vec2(min(x - joint(c, row), joint(c + 1.0, row) - x) * size.x, (0.5 - abs(fract(p.y / size.y) - 0.5)) * size.y);
          return vec2(min(q.x, q.y) - 0.05 * (1.0 - smoothstep(0.0, 0.16, max(q.x, q.y))), hash(vec2(c + 0.5, row + 0.5)));
        }
        float ripple(vec2 p) {
          vec2 id = floor(p);
          float clock = uTime * 1.25 + hash(id) * 7.0;
          float age = fract(clock);
          vec2 at = id + 0.3 + 0.4 * vec2(hash(id + floor(clock)), hash(id - floor(clock)));
          return sin(clamp((distance(p, at) - age * 0.34) * 42.0, -3.14, 3.14)) * (1.0 - age) * step(distance(p, at), 0.4);
        }`)
      .replace("#include <map_fragment>", /* glsl */ `#include <map_fragment>
        float road = step(abs(vAt.x), ${ROAD.toFixed(2)});
        vec2 cut = road > 0.5 ? slab(vAt.xz, vec2(1.75, 1.05)) : slab(vAt.zx + 31.0, vec2(1.5, 1.25));
        float soft = max(0.012, 0.9 * fwidth(vAt.z));
        float seam = 1.0 - smoothstep(0.018 - soft * 0.3, 0.03 + soft, cut.x);
        float bevel = 1.0 - smoothstep(0.0, 0.13, cut.x);
        float pool = smoothstep(0.44, 0.62, fbm(vAt.xz * 0.42 + 4.0) + 0.1 * road);
        float wet = clamp(mix(0.5, 1.0, pool) * mix(0.55, 1.0, road) * (1.0 - 0.8 * seam), 0.0, 1.0);
        diffuseColor.rgb *= (0.62 + 0.5 * cut.y) * mix(1.0, 0.6, pool) * (1.0 - 0.85 * seam) * (1.0 - 0.22 * bevel);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.022, 0.03, 0.012), (1.0 - road) * 0.6 * smoothstep(0.5, 0.75, fbm(vAt.xz * 0.8)));`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(0.62, 0.2, wet) + 0.3 * seam;")
      .replace("#include <normal_fragment_maps>", /* glsl */ `#include <normal_fragment_maps>
        vec2 lean = (vec2(cut.y, fract(cut.y * 17.0)) - 0.5) * 0.045 * (1.0 - 0.7 * pool);
        lean += (vec2(vnoise(vAt.xz * 3.1), vnoise(vAt.xz * 3.1 + 17.0)) - 0.5) * 0.075 * (1.0 - 0.6 * pool);
        lean += ripple(vAt.xz * 2.2) * pool * 0.035 * (0.6 + 0.6 * uStorm) * (1.0 - smoothstep(6.0, 26.0, distance(vAt, cameraPosition)));
        vec3 wetN = normalize(vec3(lean.x, 1.0, lean.y));
        normal = normalize((viewMatrix * vec4(wetN, 0.0)).xyz);`)
      .replace("#include <emissivemap_fragment>", /* glsl */ `#include <emissivemap_fragment>
        vec3 look = normalize(vAt - cameraPosition);
        vec3 ray = reflect(look, wetN);
        float sheen = 0.06 + 0.94 * pow(1.0 - clamp(dot(-look, wetN), 0.0, 1.0), 3.0);
        // Gate columns stand between the floor and the fire behind them.
        float gateX = abs(vAt.x + ray.x * max(0.0, (${GATE_Z.toFixed(1)} - vAt.z) / min(ray.z, -0.01)));
        float open = vAt.z > ${GATE_Z.toFixed(1)} ? smoothstep(0.35, 0.75, abs(gateX - ${INNER.toFixed(1)})) : 1.0;
        vec3 mirrored = vec3(0.045, 0.034, 0.045);
        for (int i = 0; i < ${FIRES.length}; i++) {
          vec4 f = uFires[i];
          float reach = dot(f.xz - vAt.xz, ray.xz) / max(dot(ray.xz, ray.xz), 1e-4);
          vec3 hit = vAt + ray * max(reach, 0.0) - f.xyz;
          float side = length(hit.xz) / f.w;
          float rise = hit.y / (f.w * 3.4);
          float lick = 0.8 + 0.2 * sin(uTime * 7.0 + float(i) * 2.1 + vAt.z * 1.4);
          mirrored += mix(vec3(1.3, 0.3, 0.035), vec3(2.4, 0.86, 0.13), exp(-side * side * 3.0)) * exp(-side * side - rise * rise) * step(0.0, reach) * lick * (i > 3 ? open : 1.0);
        }
        totalEmissiveRadiance += mirrored * sheen * wet * wet * (1.0 + 0.35 * uStorm);`)
      // The streaks above carry the fires; bare point-light hotspots would burn white holes in them.
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.13, 0.065, 0.03));");
  };
  return material;
}

/** Paper that glows from its script; loose ends whip in the wind and a pulse of light climbs the spiral. */
const createTalismanMaterial = (live: Live, map: THREE.Texture, gust: number): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: { ...live, uMap: { value: map }, uGust: { value: gust } },
  vertexShader: /* glsl */ `
    attribute float aFree;
    uniform float uTime, uStorm, uGust;
    varying vec2 vUv;
    varying vec3 vN;
    void main() {
      vUv = uv;
      float wave = uTime * (4.2 + 2.0 * uStorm) - uv.x * 13.0 + position.x;
      vec3 p = position + normal * 0.015 * sin(uTime * 2.2 + uv.x * 9.0);
      p += vec3(0.16 * cos(wave * 0.8), 0.2 * sin(wave), 0.26 * sin(wave * 0.9 + 1.0)) * aFree * uGust * (1.0 + 0.5 * uStorm);
      vN = normalize(mat3(modelMatrix) * normal + vec3(0.0, 0.0, 0.5 * cos(wave) * aFree));
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uMap;
    uniform float uTime, uStorm;
    varying vec2 vUv;
    varying vec3 vN;
    void main() {
      vec3 col = texture2D(uMap, vUv).rgb;
      float shade = 0.62 + 0.38 * abs(dot(normalize(vN), normalize(vec3(-0.35, 0.45, 0.82))));
      float pulse = pow(0.5 + 0.5 * sin(vUv.x * 4.2 + uTime * 1.9), 5.0);
      gl_FragColor = vec4(col * shade * (0.62 + (0.5 + 0.4 * uStorm) * pulse), 1.0);
    }
  `,
});

/** Ink contour: the back faces, pushed out by a constant width on screen. */
const createInkMaterial = (): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  side: THREE.BackSide,
  vertexShader: /* glsl */ `
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      mv.xyz += normalize(normalMatrix * normal) * min(0.0016 * -mv.z, 0.045);
      gl_Position = projectionMatrix * mv;
    }
  `,
  fragmentShader: "void main() { gl_FragColor = vec4(0.012, 0.008, 0.01, 1.0); }",
});

/** Embers swirl up from each fire: x, y, z, spread, rise, share. */
const EMBER_SOURCES: readonly EmberSource[] = [...BRAZIERS.map(([x, z]) => [x, BRAZIER_RIM, z, 0.4, 4.2, 1] as const), [0, 2.4, -18, 5, 9, 2.4], [0, 8, -23, 5.5, 13, 3.2]];

const FLAMES: readonly Card[] = [
  [-2.9, 2.1, -20.6, 2.2, 3.6], [2.9, 2.1, -20.6, 2.4, 3.9], [-4.6, 1.6, -19.8, 1.9, 2.8], [4.7, 1.6, -19.8, 1.9, 3.0], [-5.0, 6.1, -22.2, 2.6, 4.0], [4.7, 6.2, -22, 3.2, 5.4],
  [5.6, 6.0, -23, 2.2, 3.4], [-4.1, 9.0, -22.6, 1.4, 2.3], [3.6, 9.2, -22.4, 2.0, 3.4], [-2.4, 11.6, -23, 1.1, 1.8], [2.9, 13.5, -23.2, 1.3, 2.1], [1.5, 15.3, -24.2, 2.0, 2.8],
  ...BRAZIERS.flatMap(([x, z]): Card[] => [[x, BRAZIER_RIM - 0.24, z, 1.35, 2.2], [x + 0.12, BRAZIER_RIM - 0.24, z + 0.2, 0.95, 1.35]]),
];
const SMOKES: readonly Card[] = [[-4.6, 6.5, -27.5, 7, 13], [5, 7, -27.5, 8, 14], [1.6, 15.5, -26.5, 5, 8], [6, 7.5, -21.6, 3.4, 7]];
const MISTS: readonly Card[] = [
  [-10, -0.4, 1.4, 8, 3], [10, -0.4, 1.4, 8, 3], [-10.5, -0.4, -7.6, 12, 3.6], [10.5, -0.4, -7.6, 12, 3.6], [-7, -0.3, -14, 11, 2.6], [7, -0.3, -14, 11, 2.6], [0, -0.3, -14.6, 9, 1.5],
];
/** Soft air-light around each fire, and the crimson threshold behind the gate: position, width, height, strength, tint. */
const HALOS = [...BRAZIERS.map(([x, z]) => [x, 1.9, z, 3.6, 3.6, 0.1, "#ff7a28"] as const), [0, 3.1, -14.4, 13, 7, 0.13, "#ff4a1c"], [0, 9, -23.5, 26, 22, 0.08, "#ff4a1c"]] as const;
/** Position, power, range, tint. The gate comes first: it is the only one a CPU rasterizer keeps, as each costs every lit pixel. */
const LAMPS = [[0, 3.2, -15, 26, 18, "#ff6a26"], ...BRAZIERS.map(([x, z]) => [x, 2.3, z + 0.2, 11, 12, "#ff9440"] as const), [0, 11, -18.5, 60, 15, "#ff7330"]] as const;

export function buildDemonArenaStage(software: boolean): ScenarioStage {
  const group = new THREE.Group();
  group.name = "shanshui-demon-arena";
  const live: Live = { uTime: { value: 0 }, uStorm: { value: 0 } };
  const steady = calmMotion() ? 0.35 : 1;

  const glow = createGlowParticleTexture(128);
  const grain = createPainterlySurfaceTexture({ base: "#d8d4d0", accentA: "#8f8c92", accentB: "#fff4e2", seed: 61, size: 512, repeat: 9 });
  const chisel = createPainterlySurfaceTexture({ base: "#e4e0da", accentA: "#8b8784", accentB: "#fff6e6", seed: 19, size: 256 });
  const carving = paintTexture(512, 512, paintCarving);
  carving.repeat.set(2, 3);
  const [tiles, script, seal, plaque] = [paintTexture(64, 256, paintTile), paintTexture(1024, 96, paintTalisman), paintTexture(1024, 1024, paintSeal), paintTexture(512, 224, paintPlaque)];

  const kit: Kit = { stone: new Pieces(), carved: new Pieces(), rock: new Pieces(), timber: new Pieces(), tile: new Pieces(), bronze: new Pieces(), glow: new Pieces() };
  const needles = new Scatter();
  buildPagoda(kit);
  buildGate(kit);
  buildCliffs(kit);
  buildPines(kit, needles, software);
  for (const [x, z] of PILLARS) buildPillar(kit, x, z);
  for (const [x, z] of BRAZIERS) buildBrazier(kit, x, z);
  // Raised kerbs along the causeway.
  for (const s of [-1, 1]) for (let k = 0; k < 17; k++) kit.stone.add(box(0.46, 0.24, 1.7), place(s * (ROAD + 0.22), 0.1, 15.4 - k * 1.74), worn(k % 2 ? C.graniteDark : C.basalt, k));

  const windows = new THREE.MeshBasicMaterial({ vertexColors: true });
  const solids: readonly (readonly [Pieces, THREE.Material])[] = [
    [kit.stone, new THREE.MeshStandardMaterial({ vertexColors: true, map: chisel, roughness: 0.72, envMapIntensity: 0.7 })],
    [kit.carved, new THREE.MeshStandardMaterial({ vertexColors: true, map: carving, bumpMap: carving, bumpScale: 2.2, roughness: 0.68, envMapIntensity: 0.7 })],
    [kit.rock, new THREE.MeshStandardMaterial({ vertexColors: true, map: chisel, bumpMap: chisel, bumpScale: 3, roughness: 0.66, flatShading: true, envMapIntensity: 0.6 })],
    [kit.timber, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, envMapIntensity: 0.6 })],
    [kit.tile, new THREE.MeshStandardMaterial({ vertexColors: true, map: tiles, roughness: 0.45, side: THREE.DoubleSide, envMapIntensity: 0.9 })],
    [kit.bronze, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.55, envMapIntensity: 1.3 })],
  ];
  const ink = createInkMaterial();
  for (const [pieces, material] of solids) {
    const mesh = new THREE.Mesh(pieces.merge(), material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    if (!software) group.add(new THREE.Mesh(mesh.geometry, ink));
  }
  const foliage = needles.build(needleTuft(), new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide, envMapIntensity: 0.4 }));

  const sky = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 20), createSkyMaterial(live));
  sky.renderOrder = -9;
  sky.frustumCulled = false;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(72, 62).rotateX(-Math.PI / 2), createCausewayMaterial(live, grain));
  floor.position.z = -13;
  floor.receiveShadow = true;

  const sealLight = new THREE.MeshBasicMaterial({ map: seal, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const circle = new THREE.Mesh(new THREE.CircleGeometry(2.9, 64).rotateX(-Math.PI / 2), sealLight);
  circle.position.set(0, 0.04, 5.5);
  const plaqueLight = new THREE.MeshBasicMaterial({ map: plaque });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.74), plaqueLight);
  sign.position.set(0, 5.6, GATE_Z + 0.4);

  const paper = createTalismanMaterial(live, script, steady);
  const ribbons = PILLARS.map(([x, z]) => new THREE.Mesh(talismanRibbon(x, z), paper));
  const flames = buildCards(FLAMES, live, FLAME, true);
  const [smoke, mist] = [buildCards(SMOKES, live, SMOKE), buildCards(MISTS, live, MIST)];
  const embers = buildEmbers(live, glow, EMBER_SOURCES, software ? 160 : 620);
  const rain = buildRain(software ? 260 : 1300, 31, { min: new THREE.Vector3(-17, 0, -22), size: new THREE.Vector3(34, 17, 36) });
  smoke.renderOrder = 1;
  flames.renderOrder = 2;
  mist.renderOrder = 3;
  embers.renderOrder = rain.renderOrder = 4;

  const halos = HALOS.map(([x, y, z, w, h, power, tint]) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: tint, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: power, fog: false }));
    sprite.position.set(x, y, z);
    sprite.scale.set(w, h, 1);
    return { sprite, power };
  });
  const lamps = LAMPS.slice(0, software ? 1 : undefined).map(([x, y, z, power, range, tint]) => {
    const light = new THREE.PointLight(tint, power, range, 1.7);
    light.position.set(x, y, z);
    return { light, power };
  });
  group.add(sky, floor, circle, sign, foliage, new THREE.Mesh(kit.glow.merge(), windows), ...ribbons, smoke, flames, mist, embers, rain, ...halos.map((h) => h.sprite), ...lamps.map((l) => l.light));

  let storm = 0;
  const update = (dt: number, elapsed: number, intensity: number): void => {
    storm += (THREE.MathUtils.clamp(intensity, 0, 1) - storm) * damp(1.6, dt);
    live.uTime.value = elapsed;
    live.uStorm.value = storm;
    const flicker = (k: number): number => 1 + steady * (0.09 * Math.sin(elapsed * 8.3 + k * 2.1) + 0.06 * Math.sin(elapsed * 14.9 + k * 4.7) + 0.05 * noise3(elapsed * 3.1, k, 0));
    lamps.forEach(({ light, power }, k) => (light.intensity = power * flicker(k) * (1 + 0.35 * storm)));
    halos.forEach(({ sprite, power }, k) => (sprite.material.opacity = power * flicker(k + 1) * (1 + 0.3 * storm)));
    windows.color.setScalar(0.85 * flicker(3) * (1 + 0.25 * storm));
    plaqueLight.color.setScalar(1.15 + 0.2 * Math.sin(elapsed * 1.3) + 0.4 * storm);
    sealLight.color.setRGB(1.0, 0.34, 0.09).multiplyScalar(0.42 + 0.1 * Math.sin(elapsed * 1.1) + 0.25 * storm);
    circle.rotation.y = elapsed * 0.035 * steady;
    const r = rain.material.uniforms;
    r.uTime.value = elapsed;
    r.uAmount.value = 0.5 + 0.5 * storm;
    r.uWind.value = 0.35 + 0.5 * storm;
    r.uShade.value = 0.2 + 0.1 * storm;
  };
  update(0, 0, 0);

  const dispose = (): void => {
    group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.LineSegments) {
        (o.geometry as THREE.BufferGeometry).dispose();
        for (const m of [o.material as THREE.Material | THREE.Material[]].flat()) m.dispose();
      } else if (o instanceof THREE.Sprite) o.material.dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    for (const { light } of lamps) light.dispose();
    for (const t of [glow, grain, chisel, carving, tiles, script, seal, plaque]) t.dispose();
    group.removeFromParent();
    group.clear();
  };

  return { group, lighting: LIGHTING, cameraEye: [0, 5.2, 16.5], cameraTarget: [0, 4.8, -10], inkOrigin: [-1.4, 3.8, 7.2], inkScale: 0.68, update, dispose };
}
