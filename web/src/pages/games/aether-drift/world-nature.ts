// Living and atmospheric scene builders for Aether Drift: cloud sea, cumulus puffs, flora, waterfalls, thermals, wind streams, motes, and birds.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { createGlowParticleTexture } from "../shared3d/studio3d";
import {
  AQUEDUCTS,
  ARCHIPELAGO_WIND,
  CLOUD_LEVEL,
  COLLIDERS,
  ISLANDS,
  WATERFALLS,
  clamp,
  islandById,
  islandCap,
  islandRim,
  traceStreamline,
  vec,
  waterfallTop,
  type Island,
  type Vec3,
} from "./flight";
import {
  SUN_DIRECTION,
  createCloudPuffMaterial,
  createCloudSeaMaterial,
  createStreamMaterial,
  createWaterfallMaterial,
  type TimeUniform,
} from "./shaders";
import {
  applySway,
  createMistMaterial,
  createMoteMaterial,
  createThermalMoteMaterial,
  createThermalRibbonMaterial,
  createThermalShaftMaterial,
  createWindStreamMaterial,
} from "./shaders-fx";
import type { KeepOut } from "./world-archipelago";
import { PALETTE, Pieces, TAU, blob, color, instanced, mixColor, noise3, place, ribbon, v3 } from "./world-geometry";

export interface BirdFlock {
  mesh: THREE.InstancedMesh;
  center: THREE.Vector3;
  radius: number;
  seeds: number[];
}

export interface PuffField {
  mesh: THREE.Mesh;
  at: Float32Array;
  look: Float32Array;
  order: Uint16Array;
  depth: Float32Array;
  sortAt: THREE.Vector3;
  sortDir: THREE.Vector3;
}

export interface NatureBuildContext {
  scene: THREE.Scene;
  rng: () => number;
  noise: THREE.DataTexture;
  time: TimeUniform;
  light: boolean;
  keep: <T extends THREE.Texture>(t: T) => T;
  keepOut: readonly KeepOut[];
  sizedSprites: THREE.ShaderMaterial[];
  birds: BirdFlock[];
}

/** Curved sheet pouring over a rim. */
function fallSheet(top: THREE.Vector3, out: THREE.Vector3, width: number, drop: number, reach: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 10, 30);
  const pos = g.getAttribute("position");
  const uv = g.getAttribute("uv");
  const side = new THREE.Vector3(-out.z, 0, out.x);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i);
    const t = 0.5 - pos.getY(i);
    const flare = 1 + t * 0.35;
    const bow = Math.sqrt(t) * reach + (1 - 4 * u * u) * 0.8;
    p.copy(top).addScaledVector(side, u * width * flare).addScaledVector(out, bow - 1.4);
    p.y += 0.5 - drop * t ** 1.25;
    pos.setXYZ(i, p.x, p.y, p.z);
    uv.setXY(i, u + 0.5, t);
  }
  g.setAttribute("aSeed", new THREE.BufferAttribute(new Float32Array(pos.count).fill(seed), 1));
  g.computeVertexNormals();
  return g;
}

function cypressGeometry(): THREE.BufferGeometry {
  const out = new Pieces();
  out.add(new THREE.CylinderGeometry(0.22, 0.34, 2.4, 7), place(0, 0.7, 0), PALETTE.timber);
  const g = new THREE.LatheGeometry(
    [[0.05, 1], [0.95, 1.5], [1.5, 3], [1.45, 5.5], [1.05, 8.4], [0.5, 11], [0.02, 13]].map(([x, y]) => new THREE.Vector2(x, y)),
    18,
  );
  const dense = g.toNonIndexed();
  dense.dispose();
  const pos = g.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const k = 1 + 0.24 * noise3(x * 1.7, y * 1.1, z * 1.7);
    pos.setXYZ(i, x * k, y, z * k);
  }
  g.computeVertexNormals();
  out.add(g, null, (p) => mixColor(color("#255f45"), color("#6fa653"), (p.y - 1) / 12 + noise3(p.x * 2, p.y * 2, p.z * 2) * 0.35));
  return out.merge();
}

function broadleafGeometry(): THREE.BufferGeometry {
  const out = new Pieces();
  out.add(new THREE.CylinderGeometry(0.3, 0.55, 4, 7), place(0, 1.4, 0), PALETTE.timber);
  const tint = (p: THREE.Vector3) => mixColor(color("#4f8d33"), color("#dcd05a"), (p.y - 3) / 7 + noise3(p.x * 1.4, p.y * 1.4, p.z * 1.4) * 0.4);
  const puffs = [[0, 5.4, 0, 2.7], [1.9, 4.7, 0.5, 1.9], [-1.7, 4.8, 0.9, 1.95], [0.2, 4.6, -1.9, 1.85], [0.5, 7, 0.3, 1.9], [-0.9, 6.3, -0.8, 1.7]];
  puffs.forEach(([x, y, z, r], k) => out.add(blob(r, 9, 0.3, 2.3, k * 3.1), place(x, y, z, 0, 0, 0, 1, 0.88, 1), tint));
  return out.merge();
}

function grassGeometry(): THREE.BufferGeometry {
  const position: number[] = [];
  const colors: number[] = [];
  const normal: number[] = [];
  const low = color("#4f9440");
  const high = color("#cfe06a");
  for (let k = 0; k < 4; k++) {
    const a = k * 1.9;
    const [cx, cz] = [Math.cos(k * 2.6) * 0.26, Math.sin(k * 2.6) * 0.26];
    const [dx, dz] = [Math.cos(a) * 0.13, Math.sin(a) * 0.13];
    const h = 0.8 + 0.35 * Math.sin(k * 5);
    position.push(cx - dx, 0, cz - dz, cx + dx, 0, cz + dz, cx + dz * 2.4, h, cz - dx * 2.4);
    for (const c of [low, low, high]) colors.push(c.r, c.g, c.b);
    for (let q = 0; q < 3; q++) normal.push(0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return g;
}

/** True when a point on an island is clear of masonry. */
function clearOfStone(x: number, y: number, z: number, margin: number): boolean {
  for (const c of COLLIDERS) {
    if (Math.min(c.a.y, c.b.y) > y + 16) continue;
    const abx = c.b.x - c.a.x;
    const abz = c.b.z - c.a.z;
    const s = clamp(((x - c.a.x) * abx + (z - c.a.z) * abz) / (abx * abx + abz * abz || 1), 0, 1);
    if (Math.hypot(x - c.a.x - abx * s, z - c.a.z - abz * s) < c.radius + margin) return false;
  }
  return true;
}

export function buildCloudSea(ctx: NatureBuildContext): THREE.Mesh {
  // Polar grid: dense under the glider, coarse at the horizon.
  const rings = ctx.light ? 120 : 190;
  const sectors = ctx.light ? 160 : 256;
  const position: number[] = [];
  const index: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const d = 4 + 5200 * (r / rings) ** 2.7 + r * 1.6;
    for (let s = 0; s <= sectors; s++) {
      const a = ((s + (r % 2) * 0.5) / sectors) * TAU;
      position.push(Math.cos(a) * d, 0, Math.sin(a) * d);
    }
  }
  const w = sectors + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sectors; s++) {
      const k = r * w + s;
      index.push(k, k + 1, k + w, k + 1, k + w + 1, k + w);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, createCloudSeaMaterial(ctx.noise, ctx.time, !ctx.light));
  mesh.position.y = CLOUD_LEVEL;
  mesh.frustumCulled = false;
  ctx.scene.add(mesh);
  return mesh;
}

export function buildPlants(ctx: NatureBuildContext): void {
  const { light, rng } = ctx;
  const foliage = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, envMapIntensity: 0.6 });
  applySway(foliage, ctx.time, 0.022, 1.2);
  const grass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, envMapIntensity: 0.6 });
  applySway(grass, ctx.time, 0.16, 0.05);

  const spots = (perIsland: number, margin: number, edge: number, visit: (x: number, y: number, z: number, i: Island, d: number) => void) => {
    for (const i of ISLANDS) {
      const n = Math.round(perIsland * (i.radius / 62) ** 2);
      for (let k = 0; k < n; k++) {
        const a = rng() * TAU;
        const d = Math.sqrt(rng()) * edge;
        const rim = islandRim(i, a) * d;
        const [x, z] = [i.x + Math.cos(a) * rim, i.z + Math.sin(a) * rim];
        const y = i.y + islandCap(i, x, z);
        if (clearOfStone(x, y, z, margin) && !ctx.keepOut.some((h) => Math.hypot(h.x - x, h.z - z) < h.r + margin * 0.5)) visit(x, y, z, i, d);
      }
    }
  };
  // One batch per island, so the camera and the shadow pass can both skip the islands they can't see.
  const scatter = (g: THREE.BufferGeometry, material: THREE.Material, list: [THREE.Matrix4, THREE.Color][], cast: boolean) => {
    const batches = ISLANDS.map((): [THREE.Matrix4, THREE.Color][] => []);
    for (const entry of list) {
      const [x, z] = [entry[0].elements[12], entry[0].elements[14]];
      let home = 0;
      ISLANDS.forEach((i, k) => {
        if (Math.hypot(i.x - x, i.z - z) < Math.hypot(ISLANDS[home].x - x, ISLANDS[home].z - z)) home = k;
      });
      batches[home].push(entry);
    }
    for (const batch of batches) {
      if (!batch.length) continue;
      const mesh = new THREE.InstancedMesh(g, material, batch.length);
      batch.forEach(([m, c], k) => {
        mesh.setMatrixAt(k, m);
        mesh.setColorAt(k, c);
      });
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      ctx.scene.add(mesh);
    }
  };

  const cypress: [THREE.Matrix4, THREE.Color][] = [];
  const broad: [THREE.Matrix4, THREE.Color][] = [];
  spots(light ? 26 : 42, 6, 0.93, (x, y, z, i, d) => {
    const grove = noise3(x * 0.04 + i.seed, 3, z * 0.04);
    if (grove < -0.2 && d < 0.6) return;
    const tall = noise3(x * 0.028, i.seed, z * 0.028) > 0;
    const s = (tall ? 0.62 : 0.72) + rng() * 0.55;
    const tint = mixColor(color("#ffffff"), color(tall ? "#c8e8c0" : "#ffd98a"), rng());
    (tall ? cypress : broad).push([place(x, y - 0.4, z, rng() * TAU, 0, 0, s, s * (0.85 + rng() * 0.35), s), tint]);
  });
  scatter(cypressGeometry(), foliage, cypress, true);
  scatter(broadleafGeometry(), foliage, broad, true);

  const bushes: [THREE.Matrix4, THREE.Color][] = [];
  spots(light ? 24 : 44, 2.5, 0.985, (x, y, z) => {
    const s = 0.5 + rng() * 1.2;
    bushes.push([place(x, y + s * 0.2, z, rng() * TAU, 0, 0, s * 1.2, s * 0.8, s * 1.2), mixColor(color("#7fb84a"), color("#3f8a4c"), rng())]);
  });
  const bush = blob(1, 8, 0.35, 2.6, 5);
  bush.setAttribute("color", new THREE.BufferAttribute(new Float32Array(bush.getAttribute("position").count * 3).fill(1), 3));
  scatter(bush, foliage, bushes, true);

  const blades: [THREE.Matrix4, THREE.Color][] = [];
  const flowers: [THREE.Matrix4, THREE.Color][] = [];
  const petals = ["#fff3d0", "#ffb3a0", "#ffd24f", "#c9a4f0", "#ff8a7a"];
  spots(light ? 900 : 3000, 1.2, 0.99, (x, y, z, i) => {
    const s = 0.8 + rng() * 1.1;
    const patch = noise3(x * 0.045 + i.seed, 0, z * 0.045);
    if (rng() < 0.07 && patch > -0.1) {
      flowers.push([place(x, y + 0.45, z, 0, 0, 0, 0.16 + rng() * 0.16), color(petals[Math.floor(rng() * petals.length)])]);
    }
    blades.push([place(x, y - 0.05, z, rng() * TAU, 0, 0, s, s, s), mixColor(color("#e8f5b8"), color("#9fd48a"), 0.5 - patch)]);
  });
  // A fringe of longer grass hides the cut edge of the turf.
  for (const i of ISLANDS) {
    const n = Math.round(i.radius * (light ? 6 : 16));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU + rng() * 0.02;
      const r = islandRim(i, a) + 0.5 - rng() * 1.6;
      const s = 1.3 + rng() * 1.3;
      blades.push([place(i.x + Math.cos(a) * r, i.y - 0.25, i.z + Math.sin(a) * r, rng() * TAU, Math.sin(a) * 0.5, -Math.cos(a) * 0.5, s, s, s), mixColor(color("#c8e890"), color("#86c070"), rng())]);
    }
  }
  scatter(grassGeometry(), grass, blades, false);
  scatter(new THREE.OctahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.7 }), flowers, false);
}

export function buildWater(ctx: NatureBuildContext): void {
  const { rng } = ctx;
  const falls: THREE.BufferGeometry[] = [];
  const streams: THREE.BufferGeometry[] = [];
  const mistAt: number[] = [];
  const mistSeed: number[] = [];
  const plume = (p: THREE.Vector3, spread: number, count: number) => {
    for (let k = 0; k < count; k++) {
      mistAt.push(p.x, p.y, p.z);
      mistSeed.push((rng() - 0.5) * spread * 2, (rng() - 0.5) * spread * 2, rng(), rng());
    }
  };
  WATERFALLS.forEach((w, n) => {
    const i = islandById(w.island);
    const top = v3(waterfallTop(w));
    const out = new THREE.Vector3(Math.cos(w.angle), 0, Math.sin(w.angle));
    falls.push(fallSheet(top, out, w.width, w.drop, 13, n), fallSheet(top, out, w.width * 0.62, w.drop * 0.94, 15.5, n + 0.5));
    const foot = top.clone().addScaledVector(out, 11);
    foot.y -= w.drop * 0.94;
    plume(foot, w.width * 0.9, ctx.light ? 12 : 26);
    plume(foot.clone().setY(top.y - w.drop * 0.5).addScaledVector(out, 1), w.width * 0.5, 7);

    // The brook that feeds it, winding out from the middle of the island.
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 26; k++) {
      const t = k / 26;
      const a = w.angle + Math.sin(t * 5.2 + i.seed) * 0.34 * (1 - t);
      const d = islandRim(i, a) * (0.34 + 0.66 * t);
      const [x, z] = [i.x + Math.cos(a) * d, i.z + Math.sin(a) * d];
      pts.push(new THREE.Vector3(x, i.y + islandCap(i, x, z) + 0.28, z));
    }
    const g = ribbon(pts, (k) => {
      const a = pts[Math.max(0, k - 1)];
      const b = pts[Math.min(pts.length - 1, k + 1)];
      const width = w.width * (0.16 + 0.32 * (k / 26) ** 1.5);
      return new THREE.Vector3(-(b.z - a.z), 0, b.x - a.x).normalize().multiplyScalar(width);
    }, 0);
    g.deleteAttribute("aPhase");
    const uv = g.getAttribute("uv");
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getY(k), uv.getX(k) * 9);
    streams.push(g);
  });

  // The launch aqueduct is broken off at its seaward end and spills into the sky.
  for (const [q, end] of [[AQUEDUCTS[0], AQUEDUCTS[0].b]] as const) {
    const out = new THREE.Vector3(q.b.x - q.a.x, 0, q.b.z - q.a.z).normalize();
    const top = new THREE.Vector3(end.x, q.deck - 0.4, end.z).addScaledVector(out, 1.3);
    falls.push(fallSheet(top, out, 4.6, 104, 17, 20), fallSheet(top, out, 3, 96, 19, 21));
    plume(top.clone().addScaledVector(out, 15).setY(top.y - 98), 9, 22);
  }

  const sheet = mergeGeometries(falls, false);
  const brook = mergeGeometries(streams, false);
  if (sheet) {
    const mesh = new THREE.Mesh(sheet, createWaterfallMaterial(ctx.noise, ctx.time));
    mesh.renderOrder = 2;
    ctx.scene.add(mesh);
  }
  if (brook) ctx.scene.add(new THREE.Mesh(brook, createStreamMaterial(ctx.noise, ctx.time)));

  const mist = new THREE.BufferGeometry();
  mist.setAttribute("position", new THREE.Float32BufferAttribute(mistAt, 3));
  mist.setAttribute("aSeed", new THREE.Float32BufferAttribute(mistSeed, 4));
  const material = createMistMaterial(ctx.keep(createGlowParticleTexture(64)), ctx.time);
  ctx.sizedSprites.push(material);
  const points = new THREE.Points(mist, material);
  points.frustumCulled = false;
  points.renderOrder = 3;
  ctx.scene.add(points);
}

export function buildPuffs(ctx: NatureBuildContext): PuffField {
  const at: number[] = [];
  const look: number[] = [];
  const { rng, light } = ctx;
  const cloud = (x: number, y: number, z: number, size: number, count: number, opacity: number) => {
    const sx = SUN_DIRECTION.x;
    const sz = SUN_DIRECTION.z;
    for (let k = 0; k < count; k++) {
      const a = rng() * TAU;
      const d = Math.sqrt(rng());
      const lift = (1 - d * d) * (0.35 + rng() * 0.65);
      const [dx, dz] = [Math.cos(a) * d * size * 1.5, Math.sin(a) * d * size];
      const r = size * (0.4 + 0.46 * (1 - d) + rng() * 0.2);
      at.push(x + dx, y + lift * size * 0.85, z + dz, r);
      look.push(rng(), lift, clamp((dx * sx + dz * sz) / size, -1, 1), opacity);
    }
  };
  // Skirts that let the islands float out of the cloud.
  for (const i of ISLANDS) {
    const n = light ? 4 : 7;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU + rng();
      const d = i.radius * (0.35 + rng() * 0.75);
      cloud(i.x + Math.cos(a) * d, i.y - i.depth * (0.86 + rng() * 0.25), i.z + Math.sin(a) * d, 20 + rng() * 14, light ? 6 : 9, 0.86);
    }
  }
  // Distant towers of cumulus on the horizon and a few low drifters inside the archipelago.
  for (let k = 0; k < (light ? 18 : 30); k++) {
    const a = (k / (light ? 18 : 30)) * TAU + rng() * 0.2;
    const d = 900 + rng() * 900;
    cloud(20 + Math.cos(a) * d, -10 + rng() * 60, -130 + Math.sin(a) * d, 90 + rng() * 120, light ? 9 : 14, 0.95);
  }
  for (const [x, y, z, s] of [[-120, 150, -90, 20], [120, 168, -200, 22], [-330, 170, 60, 26], [370, 140, 10, 28], [-10, 30, -210, 26], [80, 10, 100, 28], [-90, 20, 190, 26], [430, 30, -260, 26], [-190, 70, -420, 28], [30, 60, -620, 34], [140, 30, 230, 26]]) {
    cloud(x, y, z, s, light ? 8 : 13, 0.8);
  }
  const count = at.length / 4;
  const quad = new THREE.PlaneGeometry(2, 2);
  const g = instanced(quad, { aPuff: [new Float32Array(at), 4], aLook: [new Float32Array(look), 4] });
  const mesh = new THREE.Mesh(g, createCloudPuffMaterial(ctx.noise, ctx.time));
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  ctx.scene.add(mesh);
  return {
    mesh,
    at: new Float32Array(at),
    look: new Float32Array(look),
    order: Uint16Array.from({ length: count }, (_, k) => k),
    depth: new Float32Array(count),
    sortAt: new THREE.Vector3(Infinity, 0, 0),
    sortDir: new THREE.Vector3(),
  };
}

/** Back-to-front order only changes noticeably when the camera moves or turns, so sort then. */
export function sortPuffs(puffs: PuffField | null, camera: THREE.PerspectiveCamera): void {
  if (!puffs) return;
  const e = camera.matrixWorld.elements;
  const [fx, fy, fz] = [-e[8], -e[9], -e[10]];
  const p = camera.position;
  if (p.distanceToSquared(puffs.sortAt) < 16 && puffs.sortDir.x * fx + puffs.sortDir.y * fy + puffs.sortDir.z * fz > 0.995) return;
  puffs.sortAt.copy(p);
  puffs.sortDir.set(fx, fy, fz);
  for (let k = 0; k < puffs.depth.length; k++) puffs.depth[k] = (puffs.at[k * 4] - p.x) * fx + (puffs.at[k * 4 + 1] - p.y) * fy + (puffs.at[k * 4 + 2] - p.z) * fz;
  puffs.order.sort((a, b) => puffs.depth[b] - puffs.depth[a]);
  const at = puffs.mesh.geometry.getAttribute("aPuff");
  const look = puffs.mesh.geometry.getAttribute("aLook");
  puffs.order.forEach((from, to) => {
    for (let c = 0; c < 4; c++) {
      at.array[to * 4 + c] = puffs.at[from * 4 + c];
      look.array[to * 4 + c] = puffs.look[from * 4 + c];
    }
  });
  at.needsUpdate = true;
  look.needsUpdate = true;
}

export function buildThermals(ctx: NatureBuildContext): void {
  const shafts: THREE.BufferGeometry[] = [];
  const moteColumn: number[] = [];
  const moteSeed: number[] = [];
  const strandColumn: number[] = [];
  const strand: number[] = [];
  const strands = ctx.light ? 6 : 9;
  for (const t of ARCHIPELAGO_WIND.thermals) {
    const h = t.y1 - t.y0;
    for (const [scale, turn] of [[0.78, 0], [0.42, 2]]) {
      const g = new THREE.CylinderGeometry(t.radius * scale * 1.15, t.radius * scale * 0.8, h, 40, 1, true);
      g.rotateY(turn);
      g.translate(t.x, t.y0 + h / 2, t.z);
      shafts.push(g);
    }
    const motes = ctx.light ? 26 : 46;
    for (let k = 0; k < motes; k++) {
      moteColumn.push(t.x, t.z, t.y0, t.y1);
      moteSeed.push((k % 3) * (TAU / 3) + ctx.rng() * 0.9, ctx.rng(), t.radius * (0.3 + 0.38 * ctx.rng()), ctx.rng());
    }
    for (let k = 0; k < strands; k++) {
      strandColumn.push(t.x, t.z, t.y0, t.y1);
      strand.push(k * 2.4 + t.x, (k * 0.618) % 1, t.radius * (0.26 + 0.42 * ((k * 0.382) % 1)), 3 + 3 * ((k * 0.71) % 1));
    }
  }
  const shaft = mergeGeometries(shafts, false);
  const add = (g: THREE.BufferGeometry, m: THREE.Material, order: number) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    ctx.scene.add(mesh);
  };
  if (shaft) add(shaft, createThermalShaftMaterial(ctx.noise, ctx.time), 4);
  add(instanced(new THREE.PlaneGeometry(1, 1, 2, 48), { aColumn: [new Float32Array(strandColumn), 4], aStrand: [new Float32Array(strand), 4] }), createThermalRibbonMaterial(ctx.time), 5);
  add(instanced(new THREE.PlaneGeometry(2, 2), { aColumn: [new Float32Array(moteColumn), 4], aSeed: [new Float32Array(moteSeed), 4] }), createThermalMoteMaterial(ctx.time), 5);
}

export function buildWind(ctx: NatureBuildContext): void {
  const filaments: THREE.BufferGeometry[] = [];
  const bands: THREE.BufferGeometry[] = [];
  for (const v of ARCHIPELAGO_WIND.vortices) {
    const axis = new THREE.CatmullRomCurve3(v.path.map(v3));
    const steps = 150;
    const frames = axis.computeFrenetFrames(steps, false);
    const centre = axis.getSpacedPoints(steps);
    const turns = axis.getLength() / 66;
    // Swirl is axis × r, so every strand winds the way the air actually turns.
    const helix = (a0: number, r: number) =>
      centre.map((c, k) => {
        const t = k / steps;
        const a = a0 + t * turns * TAU;
        const e1 = frames.normals[k];
        const e2 = new THREE.Vector3().crossVectors(frames.tangents[k], e1);
        const rad = r * (1 + 0.35 * (1 - Math.min(1, t * 6)) + 0.25 * Math.max(0, t * 5 - 4));
        return c.clone().addScaledVector(e1, Math.cos(a) * rad).addScaledVector(e2, Math.sin(a) * rad);
      });
    const strands = 5;
    for (let k = 0; k < strands; k++) {
      const pts = helix((k / strands) * TAU, v.radius * (k % 2 ? 0.86 : 0.98));
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), steps, k % 2 ? 0.09 : 0.15, 5);
      g.deleteAttribute("normal");
      g.setAttribute("aPhase", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count).fill(k * 0.37), 1));
      filaments.push(g);
    }
    for (let k = 0; k < 2; k++) {
      const pts = helix((k / 2) * TAU + 0.3, v.radius * 0.94);
      bands.push(
        ribbon(pts, (q) => {
          const along = new THREE.Vector3().subVectors(pts[Math.min(q + 1, steps)], pts[Math.max(q - 1, 0)]);
          const inward = new THREE.Vector3().subVectors(centre[q], pts[q]);
          return new THREE.Vector3().crossVectors(along, inward).normalize().multiplyScalar(0.3 + 2.9 * Math.sin((q / steps) * Math.PI) ** 0.7);
        }, k * 0.33),
      );
    }
  }
  const teal = color("#12bfc0");
  const mint = new THREE.Color(0.55, 2.3, 2.15);
  const strands = mergeGeometries(filaments, false);
  const silk = mergeGeometries(bands, false);
  const add = (g: THREE.BufferGeometry | null, m: THREE.Material) => {
    if (!g) return;
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = 5;
    ctx.scene.add(mesh);
  };
  add(strands, createWindStreamMaterial(ctx.time, { noise: ctx.noise, color: teal, core: mint, speed: 0.75, dashes: 3, base: 0.24, opacity: 0.8, ribbon: false, distant: 0.22 }));
  add(silk, createWindStreamMaterial(ctx.time, { noise: ctx.noise, color: color("#2fd0cb"), core: new THREE.Color(0.7, 1.9, 1.8), speed: 0.55, dashes: 2, base: 0.4, opacity: 0.66, ribbon: true, distant: 0.35 }));

  // Streamlines integrated through the same field the physics samples.
  const jets: THREE.BufferGeometry[] = [];
  const seeds: Vec3[] = [];
  for (const s of ARCHIPELAGO_WIND.shears) {
    const w = new THREE.Vector3(s.wind.x, 0, s.wind.z).normalize();
    for (let k = 0; k < 6; k++) {
      const across = (k - 2.5) * 26;
      seeds.push(vec(s.x - w.x * 110 - w.z * across, s.y - 18 + ((k * 17) % 44), s.z - w.z * 110 + w.x * across));
    }
  }
  for (const [x, y, z] of [[-120, 96, 210], [-60, 70, 40], [60, 108, -10], [-300, 128, -40], [150, 118, -260], [-40, 128, -230], [330, 112, -230], [-130, 170, -330]]) seeds.push(vec(x, y, z));
  const field = ARCHIPELAGO_WIND;
  seeds.forEach((seed, n) => {
    const pts = traceStreamline(field, seed, 70, 3.4).map(v3);
    if (pts.length < 20) return;
    const up = new THREE.Vector3(0, 1, 0);
    const width = 0.9 + (n % 3) * 0.5;
    jets.push(
      ribbon(pts, (k) => {
        const along = new THREE.Vector3().subVectors(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)]).normalize();
        const side = new THREE.Vector3().crossVectors(along, up);
        if (side.lengthSq() < 0.01) side.set(1, 0, 0);
        const twist = Math.sin(k * 0.09 + n) * 0.8;
        return side.normalize().multiplyScalar(Math.cos(twist) * width).addScaledVector(up, Math.sin(twist) * width);
      }, n * 0.29),
    );
  });
  add(
    mergeGeometries(jets, false),
    createWindStreamMaterial(ctx.time, { noise: ctx.noise, color: color("#fff6e2"), core: new THREE.Color(1.6, 1.5, 1.25), speed: 0.28, dashes: 1.4, base: 0.2, opacity: 0.62, ribbon: true, distant: 0.6 }),
  );
}

export function buildMotes(ctx: NatureBuildContext): THREE.ShaderMaterial {
  const n = ctx.light ? 160 : 320;
  const seeds = new Float32Array(n * 3).map(() => ctx.rng());
  const material = createMoteMaterial(ctx.time);
  const mesh = new THREE.Mesh(instanced(new THREE.PlaneGeometry(2, 2), { aSeed: [seeds, 3] }), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  ctx.scene.add(mesh);
  return material;
}

export function buildBirds(ctx: NatureBuildContext): void {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, -0.5, 0, 0, 0.5, 1, 0.3, 0.05, 0, 0, -0.5, 0, 0, 0.5, -1, 0.3, 0.05, 1, 0.3, 0.05, 0.1, 0, 0.3, 2.1, 0.12, 0.5, -1, 0.3, 0.05, -0.1, 0, 0.3, -2.1, 0.12, 0.5], 3));
  g.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ color: color("#fffaf0"), side: THREE.DoubleSide, roughness: 0.8, emissive: color("#8a8090"), emissiveIntensity: 0.3 });
  for (const [x, y, z, radius] of [[-60, 104, 220, 46], [150, 116, -90, 70], [-280, 138, -170, 60], [240, 96, -380, 50], [-60, 215, -470, 64]]) {
    const count = 9;
    const mesh = new THREE.InstancedMesh(g, material, count);
    mesh.frustumCulled = false;
    ctx.scene.add(mesh);
    ctx.birds.push({ mesh, center: new THREE.Vector3(x, y, z), radius, seeds: Array.from({ length: count }, () => ctx.rng()) });
  }
}
