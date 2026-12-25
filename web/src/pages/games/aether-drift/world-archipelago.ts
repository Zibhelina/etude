// Archipelago terrain and stonework builders for Aether Drift: floating islands, aqueducts, gates, towers, windmills, hamlets, and weather vanes.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  AQUEDUCTS,
  GATES,
  ISLANDS,
  TOWERS,
  WINDMILLS,
  clamp,
  islandById,
  islandCap,
  islandRim,
  islandTaper,
  type Aqueduct,
  type Island,
} from "./flight";
import { createStreamMaterial, type TimeUniform } from "./shaders";
import { PALETTE, Pieces, TAU, blob, color, hash3, mixColor, noise3, place, type Tint } from "./world-geometry";

export interface KeepOut {
  x: number;
  z: number;
  r: number;
}

export interface MillRotor {
  group: THREE.Group;
  speed: number;
}

export interface ArchipelagoBuildContext {
  scene: THREE.Scene;
  rng: () => number;
  noise: THREE.DataTexture;
  time: TimeUniform;
  brass: THREE.MeshStandardMaterial;
  surface: (base: string, accentA: string, accentB: string, seed: number) => THREE.CanvasTexture;
  solid: (g: THREE.BufferGeometry, m: THREE.Material, cast?: boolean) => THREE.Mesh;
  keepOut: KeepOut[];
  rotors: MillRotor[];
  vanes: THREE.Group[];
}

function islandMeadow(i: Island): THREE.BufferGeometry {
  const rings = 40;
  const sectors = 112;
  const position: number[] = [];
  const colors: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  for (let r = 0; r <= rings + 3; r++) {
    for (let s = 0; s <= sectors; s++) {
      const a = (s / sectors) * TAU;
      const rim = islandRim(i, a);
      // The last rows roll over the edge into a ragged turf lip.
      const over = Math.max(0, r - rings);
      const t = Math.min(1, r / rings);
      const ragged = noise3(Math.cos(a) * 7 + i.seed, 0, Math.sin(a) * 7) * 1.5;
      const d = rim * t + [0, 1.1, 1.3, 0.2][over];
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      const y = over ? -[0, 0.7, 2.2, 4.2][over] - (over === 3 ? ragged : 0) : islandCap(i, i.x + x, i.z + z);
      position.push(i.x + x, i.y + y, i.z + z);
      uv.push((i.x + x) / 26, (i.z + z) / 26);
      const patch = noise3(x * 0.045 + i.seed, 0, z * 0.045) * 0.6 + noise3(x * 0.15, i.seed, z * 0.15) * 0.4;
      c.copy(PALETTE.grass).lerp(patch > 0 ? PALETTE.grassLight : PALETTE.grassDeep, Math.min(1, Math.abs(patch) * 1.5));
      if (over) c.lerp(PALETTE.grassDeep, 0.25 * over);
      colors.push(c.r, c.g, c.b);
    }
  }
  const w = sectors + 1;
  for (let r = 0; r < rings + 3; r++) {
    for (let s = 0; s < sectors; s++) {
      const k = r * w + s;
      index.push(k, k + 1, k + w, k + 1, k + w + 1, k + w);
    }
  }
  return finishRadial(position, colors, uv, index, w);
}

function islandRock(i: Island): THREE.BufferGeometry {
  const rows = 46;
  const sectors = 112;
  const position: number[] = [];
  const colors: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  for (let r = 0; r <= rows; r++) {
    for (let s = 0; s <= sectors; s++) {
      const a = (s / sectors) * TAU;
      const t = r / rows;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Vertical buttresses, horizontal ledges and a little grain.
      const flute = noise3(ca * 3.4 + i.seed, t * 1.3, sa * 3.4) * 0.11 * (0.3 + t);
      const crag = noise3(ca * 9 - i.seed, t * 5, sa * 9) * 0.05;
      const strata = t * i.depth * 0.115 + noise3(ca * 2, i.seed, sa * 2) * 0.7;
      const ledge = (Math.abs((strata % 1) - 0.5) * 2) ** 3 * 0.045;
      const rad = Math.max(0.2, islandRim(i, a) * (islandTaper(t) * (1 + flute + crag) - ledge * (1 - t * 0.5)) - 0.4);
      const spike = t > 0.55 ? noise3(ca * 2.2 + 9, i.seed, sa * 2.2) * 14 * (t - 0.55) : 0;
      const y = -1.2 - t * i.depth + spike;
      position.push(i.x + ca * rad, i.y + y, i.z + sa * rad);
      uv.push((a / TAU) * 14, (t * i.depth) / 24);
      const band = 0.5 + 0.5 * Math.sin(strata * TAU);
      c.copy(PALETTE.rock).lerp(PALETTE.rockWarm, band);
      c.lerp(PALETTE.rockCool, clamp(t * 1.25 - 0.12 + crag * 3, 0, 1));
      c.lerp(PALETTE.rockDeep, clamp(t * 1.5 - 0.75, 0, 0.85));
      const moss = noise3(ca * 5, t * 7, sa * 5 + i.seed);
      if (moss > 0.12) c.lerp(PALETTE.grassDeep, Math.min(0.75, (moss - 0.12) * 2.6) * (1 - t));
      colors.push(c.r, c.g, c.b);
    }
  }
  const w = sectors + 1;
  for (let r = 0; r < rows; r++) {
    for (let s = 0; s < sectors; s++) {
      const k = r * w + s;
      index.push(k, k + 1, k + w, k + 1, k + w + 1, k + w);
    }
  }
  return finishRadial(position, colors, uv, index, w);
}

/** Builds the geometry and welds the normals where the first and last sectors meet. */
function finishRadial(position: number[], colors: number[], uv: number[], index: number[], width: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const n = g.getAttribute("normal");
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let k = 0; k < n.count; k += width) {
    a.fromBufferAttribute(n, k).add(b.fromBufferAttribute(n, k + width - 1)).normalize();
    n.setXYZ(k, a.x, a.y, a.z);
    n.setXYZ(k + width - 1, a.x, a.y, a.z);
  }
  return g;
}

/** Limestone varies from block to block and darkens towards the foot. */
const stoneTint = (base: THREE.Color, foot: number, height: number) => (p: THREE.Vector3) => {
  const block = hash3(Math.floor(p.x / 2.4), Math.floor(p.y / 1.6), Math.floor(p.z / 2.4));
  const c = mixColor(PALETTE.stoneShade, base, 0.35 + 0.65 * clamp((p.y - foot) / height, 0, 1));
  return c.multiplyScalar(0.93 + block * 0.12);
};

function buildAqueduct(q: Aqueduct, out: Pieces, water: THREE.BufferGeometry[]): void {
  const len = Math.hypot(q.b.x - q.a.x, q.b.z - q.a.z);
  const yaw = Math.atan2(-(q.b.z - q.a.z), q.b.x - q.a.x);
  const height = q.deck - q.base;
  const frame = new THREE.Matrix4().makeRotationY(yaw).setPosition(q.a.x, q.base, q.a.z);
  const depth = 5.6;
  const wall = new THREE.Shape();
  const top = height - 1.4;
  const lowerTop = height * 0.62;
  const holes: { x: number; r: number; y0: number; y1: number }[] = [];
  const bay = 12.2;

  wall.moveTo(0, 0);
  if (q.grand) {
    const { at, radius } = q.grand;
    wall.lineTo(at - radius, 0);
    wall.absarc(at, 1, radius, Math.PI, 0, true);
    wall.lineTo(at + radius, 0);
  }
  wall.lineTo(len, 0);
  wall.lineTo(len, top);
  wall.lineTo(0, top);
  wall.closePath();

  const clearOfGrand = (x: number, r: number) => !q.grand || Math.abs(x - q.grand.at) > q.grand.radius + r + 1.6;
  const bays = Math.floor(len / bay);
  const pad = (len - bays * bay) / 2;
  for (let b = 0; b < bays; b++) {
    const x = pad + (b + 0.5) * bay;
    if (clearOfGrand(x, 4.7)) holes.push({ x, r: 4.7, y0: 0.05, y1: lowerTop - 6.2 });
  }
  const small = bay / 3;
  for (let b = 0; b < Math.floor(len / small); b++) {
    const x = (len % small) / 2 + (b + 0.5) * small;
    const r = 1.35;
    const y1 = top - 3.1;
    const crown = q.grand ? q.grand.radius + 2.6 : 0;
    const blocked = q.grand && Math.hypot(x - q.grand.at, lowerTop + 0.7 - 1) < crown + r;
    if (!blocked && y1 > lowerTop + 0.9) holes.push({ x, r, y0: lowerTop + 0.8, y1 });
  }
  for (const h of holes) {
    const path = new THREE.Path();
    path.moveTo(h.x - h.r, h.y0);
    path.lineTo(h.x + h.r, h.y0);
    path.lineTo(h.x + h.r, h.y1);
    path.absarc(h.x, h.y1, h.r, 0, Math.PI, false);
    path.closePath();
    wall.holes.push(path);
  }
  const body = new THREE.ExtrudeGeometry(wall, { depth, bevelEnabled: false, curveSegments: 20 });
  const uvs = body.getAttribute("uv");
  for (let k = 0; k < uvs.count; k++) uvs.setXY(k, uvs.getX(k) / 14, uvs.getY(k) / 14);
  const tint = stoneTint(PALETTE.stone, q.base, height);
  out.add(body, frame.clone().multiply(place(0, 0, -depth / 2)), tint);

  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, c: Tint = PALETTE.stoneTrim) =>
    out.add(new THREE.BoxGeometry(sx, sy, sz), frame.clone().multiply(place(x, y, z)), c);
  // Cornices, channel walls and coping stones.
  if (!q.grand) box(len / 2, lowerTop, 0, len, 0.7, depth + 1);
  box(len / 2, top + 0.35, 0, len + 0.6, 0.7, depth + 1.4);
  for (let x = 1; x < len; x += 1.9) box(x, top - 0.45, 0, 0.8, 0.9, depth + 1);
  for (const side of [-1, 1]) {
    box(len / 2, top + 1.35, side * (depth / 2 + 0.05), len, 1.5, 0.9, tint);
    for (let x = 1.5; x < len; x += 3.2) box(x, top + 2.25, side * (depth / 2 + 0.05), 2.5, 0.35, 1.2);
  }
  // Voussoirs round every large arch.
  const rib = (x: number, y: number, r: number, thick: number) => {
    for (const side of [-1, 1]) {
      const g = new THREE.TorusGeometry(r + thick * 0.7, thick, 5, 28, Math.PI);
      out.add(g, frame.clone().multiply(place(x, y, side * (depth / 2), 0, 0, 0, 1, 1, 0.55)), PALETTE.stoneTrim);
    }
  };
  for (const h of holes) if (h.r > 2) rib(h.x, h.y1, h.r, 0.42);
  if (q.grand) {
    rib(q.grand.at, 1, q.grand.radius, 1.05);
    for (const side of [-1, 1]) {
      const foot = q.grand.at + side * (q.grand.radius + 3);
      box(foot, height * 0.4, 0, 5.4, height * 0.8, depth + 2.2, tint);
      box(foot, height * 0.8 + 0.5, 0, 6.4, 1, depth + 3.2);
      // Rock corbels tie the piers back into the cliffs.
      out.add(blob(9, 9, 0.45, 1.6, foot), frame.clone().multiply(place(foot + side * 2, -5, 0, 0, 0, 0, 1, 1.35, 0.9)), PALETTE.rock);
    }
  }

  const channel = new THREE.PlaneGeometry(len, depth - 0.8, 1, 1);
  const cuv = channel.getAttribute("uv");
  for (let k = 0; k < cuv.count; k++) cuv.setXY(k, cuv.getY(k), (cuv.getX(k) * len) / 5);
  channel.rotateX(-Math.PI / 2);
  channel.applyMatrix4(frame.clone().multiply(place(len / 2, top + 1.35, 0)));
  water.push(channel);
}

function buildGates(out: Pieces, moss: Pieces): void {
  for (const g of GATES) {
    const frame = new THREE.Matrix4().makeRotationY(-g.yaw).setPosition(g.x, g.y, g.z);
    const r = g.radius;
    const shape = new THREE.Shape();
    shape.absarc(0, 0, r + 4.6, 0, Math.PI, false);
    shape.lineTo(-r - 5.4, -12);
    shape.lineTo(-r, -12);
    shape.lineTo(-r, 0);
    shape.absarc(0, 0, r, Math.PI, 0, true);
    shape.lineTo(r, -12);
    shape.lineTo(r + 5.4, -12);
    shape.closePath();
    const body = new THREE.ExtrudeGeometry(shape, { depth: 6, bevelEnabled: true, bevelSize: 0.35, bevelThickness: 0.35, bevelSegments: 1, curveSegments: 40 });
    const uvs = body.getAttribute("uv");
    for (let k = 0; k < uvs.count; k++) uvs.setXY(k, uvs.getX(k) / 14, uvs.getY(k) / 14);
    out.add(body, frame.clone().multiply(place(0, 0, -3)), stoneTint(PALETTE.stone, g.y - 12, 34));
    for (const side of [-1, 1]) {
      out.add(new THREE.TorusGeometry(r + 0.7, 0.75, 6, 48, Math.PI), frame.clone().multiply(place(0, 0, side * 3.3)), PALETTE.stoneTrim);
      out.add(new THREE.BoxGeometry(7.4, 1.2, 8), frame.clone().multiply(place(side * (r + 2.6), 0, 0)), PALETTE.stoneTrim);
      const rock = blob(12, 14, 0.4, 1.8, side * 3 + g.x);
      out.add(rock, frame.clone().multiply(place(side * (r + 4), -20, 0, 0, 0, 0, 0.85, 1.25, 0.8)), (p) =>
        mixColor(PALETTE.rockWarm, PALETTE.rockCool, (g.y - 14 - p.y) / 22),
      );
      moss.add(blob(9.4, 12, 0.25, 2.2, side), frame.clone().multiply(place(side * (r + 4), -9.6, 0, 0, 0, 0, 1.05, 0.28, 0.98)), PALETTE.grass);
    }
    out.add(new THREE.BoxGeometry(4.2, 6.4, 8), frame.clone().multiply(place(0, r + 2.7, 0)), PALETTE.stoneTrim);
  }
}

function gable(w: number, h: number, d: number): THREE.BufferGeometry {
  const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]);
  return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2);
}

function buildHouse(out: Pieces, glow: Pieces, x: number, y: number, z: number, yaw: number, s: number, roof: THREE.Color): void {
  const at = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  const put = (g: THREE.BufferGeometry, m: THREE.Matrix4, c: Tint) => out.add(g, at.clone().multiply(m), c);
  put(new THREE.BoxGeometry(5 * s, 5.4 * s, 7 * s), place(0, 1.7 * s, 0), (p) => mixColor(PALETTE.stoneShade, PALETTE.plaster, (p.y - y) / (3 * s)));
  put(gable(5 * s, 2.6 * s, 6.96 * s), place(0, 4.4 * s, 0), PALETTE.plaster);
  const slope = Math.atan2(2.6, 2.5);
  for (const side of [-1, 1]) {
    put(new THREE.BoxGeometry(4.3 * s, 0.36 * s, 8 * s), place(side * 1.42 * s, 5.72 * s, 0, 0, 0, -side * slope), roof);
    for (const wz of [-1.9, 1.9]) {
      glow.add(new THREE.BoxGeometry(0.12 * s, 1.2 * s, 0.9 * s), at.clone().multiply(place(side * 2.52 * s, 2.6 * s, wz * s)), PALETTE.window);
      put(new THREE.BoxGeometry(0.2 * s, 0.2 * s, 1.3 * s), place(side * 2.56 * s, 1.9 * s, wz * s), PALETTE.timber);
    }
  }
  put(new THREE.BoxGeometry(1.3 * s, 2.5 * s, 0.16 * s), place(0, 1.6 * s, 3.52 * s), PALETTE.timber);
  put(new THREE.BoxGeometry(0.9 * s, 2.2 * s, 0.9 * s), place(1.2 * s, 7 * s, -2 * s), PALETTE.stone);
}

function buildTower(out: Pieces, glow: Pieces, x: number, y: number, z: number, h: number, r: number, roof: THREE.Color): void {
  const body = h * 0.72;
  const profile = [
    [r * 1.18, -4], [r * 1.1, 0], [r * 0.96, body * 0.1], [r * 0.86, body * 0.6], [r * 0.84, body * 0.86],
    [r * 1.14, body * 0.94], [r * 1.14, body], [r * 0.7, body],
  ].map(([px, py]) => new THREE.Vector2(px, py));
  out.add(new THREE.LatheGeometry(profile, 28), place(x, y, z), stoneTint(PALETTE.stone, y, body));
  for (const k of [0.3, 0.62]) out.add(new THREE.TorusGeometry(r * (0.93 - k * 0.06), 0.35, 5, 28), place(x, y + body * k, z, 0, Math.PI / 2), PALETTE.stoneTrim);
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * TAU;
    out.add(new THREE.BoxGeometry(r * 0.32, r * 0.22, r * 0.22), place(x + Math.cos(a) * r * 1.05, y + body + r * 0.1, z + Math.sin(a) * r * 1.05, -a), PALETTE.stoneTrim);
  }
  const spire = [[r * 1.02, 0], [r * 0.8, h * 0.035], [r * 0.42, h * 0.13], [r * 0.14, h * 0.24], [0.02, h * 0.28]].map(([px, py]) => new THREE.Vector2(px, py));
  out.add(new THREE.LatheGeometry(spire, 24), place(x, y + body, z), (p) => mixColor(roof, PALETTE.brass, (p.y - y - h * 0.9) / (h * 0.1)));
  for (let k = 0; k < 9; k++) {
    const a = k * 2.4;
    const wy = body * (0.16 + 0.075 * k);
    const wr = r * (0.94 - 0.1 * (wy / body));
    glow.add(new THREE.BoxGeometry(0.5, 2, 1), place(x + Math.cos(a) * wr, y + wy, z + Math.sin(a) * wr, -a), PALETTE.window);
  }
}

function buildWindmillBody(out: Pieces, glow: Pieces, x: number, y: number, z: number, h: number, facing: number): THREE.Vector3 {
  const r = h * 0.17;
  const body = h * 0.72;
  const profile = [[r * 1.3, -3], [r * 1.2, 0], [r * 1.02, body * 0.35], [r * 0.82, body * 0.92], [r * 0.95, body], [r * 0.3, body]].map(
    ([px, py]) => new THREE.Vector2(px, py),
  );
  out.add(new THREE.LatheGeometry(profile, 26), place(x, y, z), (p) => mixColor(PALETTE.stoneShade, PALETTE.plaster, (p.y - y) / (body * 0.3)));
  out.add(new THREE.TorusGeometry(r * 1.03, 0.42, 6, 28), place(x, y + body * 0.34, z, 0, Math.PI / 2), PALETTE.terracotta);
  // Gallery round the waist.
  out.add(new THREE.CylinderGeometry(r * 1.6, r * 1.45, 0.4, 26), place(x, y + body * 0.3, z), PALETTE.timber);
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * TAU;
    out.add(new THREE.BoxGeometry(0.16, 1.4, 0.16), place(x + Math.cos(a) * r * 1.52, y + body * 0.3 + 0.8, z + Math.sin(a) * r * 1.52), PALETTE.timber);
  }
  out.add(new THREE.TorusGeometry(r * 1.52, 0.1, 5, 28), place(x, y + body * 0.3 + 1.5, z, 0, Math.PI / 2), PALETTE.timber);
  const cap = [[r * 1.12, -0.2], [r * 1.06, h * 0.03], [r * 0.72, h * 0.13], [r * 0.3, h * 0.2], [0.02, h * 0.23]].map(([px, py]) => new THREE.Vector2(px, py));
  out.add(new THREE.LatheGeometry(cap, 24), place(x, y + body, z), (p) => mixColor(PALETTE.terracottaDeep, PALETTE.terracotta, (p.y - y - body) / (h * 0.12)));
  out.add(new THREE.SphereGeometry(0.5, 10, 8), place(x, y + h * 0.95, z), PALETTE.brass);
  const dir = new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing));
  for (const [k, turn] of [[0.5, 0.5], [0.66, -0.7], [0.16, 0.05]] as const) {
    const a = facing + turn;
    glow.add(new THREE.BoxGeometry(1.1, 1.9, 0.4), place(x + Math.sin(a) * r * (1.03 - k * 0.2), y + body * k, z + Math.cos(a) * r * (1.03 - k * 0.2), a), PALETTE.window);
  }
  const hub = new THREE.Vector3(x, y + body + h * 0.05, z).addScaledVector(dir, r * 1.35);
  out.add(new THREE.CylinderGeometry(0.4, 0.55, r * 1.6, 10), place(hub.x - dir.x * r * 0.7, hub.y, hub.z - dir.z * r * 0.7, facing, Math.PI / 2), PALETTE.timber);
  return hub;
}

/** Four lattice sails, half dressed in linen. Faces +Z. */
function sailGeometry(length: number): { frame: THREE.BufferGeometry; cloth: THREE.BufferGeometry } {
  const frame = new Pieces();
  const cloth = new Pieces();
  const w = length * 0.24;
  frame.add(new THREE.SphereGeometry(length * 0.07, 12, 10), null, PALETTE.brass);
  for (let k = 0; k < 4; k++) {
    const turn = new THREE.Matrix4().makeRotationZ((k * Math.PI) / 2 + 0.35);
    const put = (g: THREE.BufferGeometry, m: THREE.Matrix4, c: Tint, to = frame) => to.add(g, turn.clone().multiply(m), c);
    put(new THREE.BoxGeometry(0.34, length, 0.34), place(0, length / 2, 0), PALETTE.timber);
    put(new THREE.BoxGeometry(0.16, length * 0.8, 0.14), place(w, length * 0.58, 0.1, 0.16), PALETTE.timber);
    for (let b = 0; b < 8; b++) put(new THREE.BoxGeometry(w, 0.13, 0.13), place(w / 2, length * (0.18 + b * 0.114), 0.05, 0.16), PALETTE.timber);
    const sheet = new THREE.PlaneGeometry(w * 0.96, length * 0.78, 6, 14);
    const pos = sheet.getAttribute("position");
    for (let q = 0; q < pos.count; q++) {
      const bx = pos.getX(q) / w + 0.5;
      const by = pos.getY(q) / (length * 0.78) + 0.5;
      pos.setZ(q, Math.sin(bx * Math.PI) * 0.55 * (0.6 + 0.4 * Math.sin(by * Math.PI * 7) ** 2));
    }
    sheet.computeVertexNormals();
    put(sheet, place(w / 2, length * 0.58, 0.16, 0.16), (p) => {
      const r = Math.hypot(p.x, p.y) / length;
      return r > 0.84 ? PALETTE.terracotta : r > 0.78 ? PALETTE.patina : color("#ffeecb");
    }, cloth);
  }
  return { frame: frame.merge(), cloth: cloth.merge() };
}

function buildCitadelWalls(out: Pieces): void {
  const i = islandById("citadel");
  const corners = TOWERS.filter((t) => t.island === "citadel" && t.height < 60);
  const order = [corners[0], corners[1], corners[3], corners[2]];
  order.forEach((from, k) => {
    const to = order[(k + 1) % order.length];
    const [ax, az, bx, bz] = [i.x + from.dx, i.z + from.dz, i.x + to.dx, i.z + to.dz];
    const len = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(-(bz - az), bx - ax);
    const y = i.y + islandCap(i, (ax + bx) / 2, (az + bz) / 2);
    const at = new THREE.Matrix4().makeRotationY(yaw).setPosition((ax + bx) / 2, y, (az + bz) / 2);
    const wall = new THREE.Shape([new THREE.Vector2(-len / 2, -4), new THREE.Vector2(len / 2, -4), new THREE.Vector2(len / 2, 13), new THREE.Vector2(-len / 2, 13)]);
    const door = new THREE.Path();
    door.moveTo(-3.4, -3.9).lineTo(3.4, -3.9).lineTo(3.4, 5).absarc(0, 5, 3.4, 0, Math.PI, false);
    door.closePath();
    wall.holes.push(door);
    const g = new THREE.ExtrudeGeometry(wall, { depth: 3, bevelEnabled: false });
    const uv = g.getAttribute("uv");
    for (let q = 0; q < uv.count; q++) uv.setXY(q, uv.getX(q) / 14, uv.getY(q) / 14);
    out.add(g, at.clone().multiply(place(0, 0, -1.5)), stoneTint(PALETTE.stone, y, 13));
    out.add(new THREE.BoxGeometry(len, 0.8, 4), at.clone().multiply(place(0, 13.2, 0)), PALETTE.stoneTrim);
    for (let x = -len / 2 + 1.5; x < len / 2; x += 3) out.add(new THREE.BoxGeometry(1.5, 1.5, 3.6), at.clone().multiply(place(x, 14.3, 0)), PALETTE.stoneTrim);
  });
  // Domed hall at the foot of the great spire.
  const [x, z] = [i.x, i.z - 6];
  const y = i.y + islandCap(i, x, z);
  out.add(new THREE.CylinderGeometry(15, 16, 12, 32), place(x, y + 5, z), stoneTint(PALETTE.stone, y, 12));
  out.add(new THREE.SphereGeometry(15, 32, 12, 0, TAU, 0, Math.PI / 2), place(x, y + 11, z, 0, 0, 0, 1, 0.62, 1), PALETTE.patina);
  out.add(new THREE.TorusGeometry(15.3, 0.7, 6, 40), place(x, y + 11, z, 0, Math.PI / 2), PALETTE.stoneTrim);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * TAU;
    out.add(new THREE.CylinderGeometry(0.7, 0.8, 11, 10), place(x + Math.cos(a) * 16.4, y + 5, z + Math.sin(a) * 16.4), PALETTE.stoneTrim);
  }
}

export function buildIslands(ctx: ArchipelagoBuildContext): void {
  const turf = new THREE.MeshStandardMaterial({ map: ctx.surface("#f4f4ea", "#ffffff", "#c8d8a8", 11), vertexColors: true, roughness: 0.95, envMapIntensity: 0.7 });
  const rock = new THREE.MeshStandardMaterial({ map: ctx.surface("#f2ece6", "#ffffff", "#dccbc8", 23), vertexColors: true, roughness: 0.92, envMapIntensity: 0.8 });
  for (const i of ISLANDS) {
    ctx.solid(islandMeadow(i), turf);
    ctx.solid(islandRock(i), rock);
  }
  // Drifting boulders round each island.
  const rubble = new THREE.InstancedMesh(blob(1, 10, 0.5, 1.7, 3), rock, ISLANDS.length * 9);
  rubble.geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(rubble.geometry.getAttribute("position").count * 3).fill(1), 3));
  let k = 0;
  const m = new THREE.Matrix4();
  for (const i of ISLANDS) {
    for (let q = 0; q < 9; q++) {
      const a = ctx.rng() * TAU;
      const t = 0.35 + ctx.rng() * 0.55;
      const d = islandRim(i, a) * islandTaper(t) + 5 + ctx.rng() * 9;
      const s = 0.9 + ctx.rng() ** 2 * 4;
      m.copy(place(i.x + Math.cos(a) * d, i.y - t * i.depth, i.z + Math.sin(a) * d, ctx.rng() * TAU, ctx.rng(), ctx.rng(), s, s * (0.7 + ctx.rng() * 0.8), s));
      rubble.setMatrixAt(k, m);
      rubble.setColorAt(k++, mixColor(PALETTE.rockWarm, PALETTE.rockCool, t * 1.2));
    }
  }
  rubble.castShadow = true;
  rubble.receiveShadow = true;
  ctx.scene.add(rubble);
}

export function buildStonework(ctx: ArchipelagoBuildContext): void {
  const stone = new Pieces();
  const moss = new Pieces();
  const glow = new Pieces();
  const channels: THREE.BufferGeometry[] = [];
  for (const q of AQUEDUCTS) buildAqueduct(q, stone, channels);
  buildGates(stone, moss);
  for (const t of TOWERS) {
    const i = islandById(t.island);
    const [x, z] = [i.x + t.dx, i.z + t.dz];
    buildTower(stone, glow, x, i.y + islandCap(i, x, z), z, t.height, t.radius, t.height > 60 ? PALETTE.patina : PALETTE.terracotta);
  }
  buildCitadelWalls(stone);

  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85, emissive: color("#e8c89a"), emissiveIntensity: 0.14 });
  const timber = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  WINDMILLS.forEach((w, n) => {
    const i = islandById(w.island);
    const [x, z] = [i.x + w.dx, i.z + w.dz];
    const hub = buildWindmillBody(stone, glow, x, i.y + islandCap(i, x, z), z, w.height, w.facing);
    const parts = sailGeometry(w.height * 0.56);
    const group = new THREE.Group();
    group.position.copy(hub);
    group.rotation.y = w.facing;
    const rotor = new THREE.Group();
    for (const [g, mat] of [[parts.frame, timber], [parts.cloth, cloth]] as const) {
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = true;
      rotor.add(mesh);
    }
    group.add(rotor);
    ctx.scene.add(group);
    ctx.rotors.push({ group: rotor, speed: 0.5 + n * 0.07 });
  });

  const hamlet = (id: string, spots: readonly (readonly [number, number, number, number])[]) => {
    const i = islandById(id);
    spots.forEach(([dx, dz, yaw, s], n) => {
      const [x, z] = [i.x + dx, i.z + dz];
      ctx.keepOut.push({ x, z, r: 6 * s });
      buildHouse(stone, glow, x, i.y + islandCap(i, x, z), z, yaw, s, n % 3 === 2 ? PALETTE.patina : PALETTE.terracotta);
    });
  };
  hamlet("haven", [[-26, -24, 0.5, 1], [-38, -10, 1.3, 0.85], [24, -18, -0.5, 1.05], [34, -4, -1.1, 0.85], [27, 16, 2.4, 0.95], [-20, 32, 2.8, 0.9]]);
  hamlet("meadow", [[-14, 34, 0.7, 1.1], [-32, 18, 1.4, 0.9], [-24, -18, -0.4, 1], [38, -22, -1.2, 0.9]]);
  hamlet("millhigh", [[-22, -12, 0.9, 0.95], [28, -14, -0.6, 0.85]]);
  hamlet("millcrown", [[20, -14, -0.8, 0.9], [-24, -12, 0.7, 0.85]]);
  hamlet("archwest", [[-24, 12, 0.6, 1], [-14, 28, 1.2, 0.85], [-22, -20, -0.3, 0.9]]);
  hamlet("archeast", [[24, -26, -0.7, 1.05], [36, -8, -1.2, 0.85], [18, 28, 2.1, 0.95]]);
  hamlet("canyoneast", [[22, 20, 0.7, 1.1], [36, 4, 1.3, 0.9], [10, 38, 0.2, 0.95]]);
  hamlet("canyonwest", [[-26, 14, 0.9, 1], [-14, -24, 0.1, 0.9]]);

  const vane = new Pieces();
  vane.add(new THREE.ConeGeometry(0.4, 1.4, 4), place(0, 0, -2.4, 0, -Math.PI / 2, 0, 1, 1, 0.3), PALETTE.brass);
  vane.add(new THREE.CylinderGeometry(0.07, 0.07, 4.4, 6), place(0, 0, 0, 0, Math.PI / 2), PALETTE.brass);
  vane.add(new THREE.BoxGeometry(0.06, 1.2, 1.3), place(0, 0.1, 2), PALETTE.brass);
  vane.add(new THREE.TorusGeometry(0.75, 0.05, 6, 22), place(0, 0, 0, Math.PI / 2), PALETTE.brass);
  const vaneGeometry = vane.merge();
  const poles = new Pieces();
  for (const [id, dx, dz] of [["haven", 13, -36], ["meadow", 40, 8], ["archwest", -30, -4], ["millcrown", 26, 18], ["citadel", 44, -4], ["canyonwest", 26, 30], ["canyoneast", -34, 34]] as const) {
    const i = islandById(id);
    const [x, z] = [i.x + dx, i.z + dz];
    const y = i.y + islandCap(i, x, z);
    poles.add(new THREE.CylinderGeometry(0.12, 0.2, 9, 8), place(x, y + 4.2, z), PALETTE.brass);
    poles.add(new THREE.SphereGeometry(0.32, 12, 8), place(x, y + 9, z), PALETTE.brass);
    poles.add(new THREE.CylinderGeometry(0.9, 1.2, 1, 10), place(x, y + 0.2, z), PALETTE.stoneTrim);
    const head = new THREE.Group();
    head.position.set(x, y + 9.6, z);
    const mesh = new THREE.Mesh(vaneGeometry, ctx.brass);
    mesh.castShadow = true;
    head.add(mesh);
    ctx.scene.add(head);
    ctx.vanes.push(head);
  }
  ctx.solid(poles.merge(), ctx.brass);

  const stoneMaterial = new THREE.MeshStandardMaterial({ map: ctx.surface("#f6efe4", "#ffffff", "#d3bda0", 37), vertexColors: true, roughness: 0.88 });
  ctx.solid(stone.merge(), stoneMaterial);
  ctx.solid(moss.merge(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  ctx.solid(glow.merge(), new THREE.MeshStandardMaterial({ vertexColors: true, emissive: color("#ffb347"), emissiveIntensity: 1.5, roughness: 0.4 }), false);
  const water = mergeGeometries(channels, false);
  if (water) ctx.scene.add(new THREE.Mesh(water, createStreamMaterial(ctx.noise, ctx.time)));
}
