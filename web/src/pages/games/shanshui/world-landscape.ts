// The Shan-Shui valley itself: karst spires, waterfall, river, banks, bamboo, plum blossom, pines, and lotus.
// One analytic height field shapes the banks, the river bed, and the shoreline the water shader reads.

import * as THREE from "three";
import { createPainterlySurfaceTexture, createSeededRng } from "../shared3d/studio3d";
import {
  createKarstMountainMaterial,
  createLotusRiverMaterial,
  createMistBandMaterial,
  createWaterfallMaterial,
  type SharedUniforms,
} from "./shaders";
import type { WorldAwakening } from "./types";
import { Pieces, SITE, Scatter, TAU, blob, noise3, pick, place, taperedTube } from "./world-architecture";

type Rng = () => number;
type Vec = THREE.Vector3;
const vec = (x: number, y: number, z: number): Vec => new THREE.Vector3(x, y, z);
const { lerp, smoothstep, clamp } = THREE.MathUtils;

// ---------------------------------------------------------------------------
// Terrain
// ---------------------------------------------------------------------------

const BED = -2.7;
const BOUNDS = { x: -62, z: -60, w: 124, d: 92 };

interface Mound {
  x: number;
  z: number;
  rx: number;
  rz: number;
  top: number;
}

const MOUNDS: readonly Mound[] = [
  { x: 6.6, z: -2.4, rx: 8.6, rz: 6.6, top: 1.15 },
  { x: -20.5, z: 8, rx: 12.6, rz: 10.5, top: 1.15 },
  { x: -9.4, z: 14.6, rx: 5.6, rz: 3.4, top: 0.75 },
  { x: 16.4, z: 12.6, rx: 7, rz: 6, top: 1.6 },
  { x: 26, z: -11, rx: 11, rz: 13, top: 2 },
  { x: -29, z: -6, rx: 10, rz: 10, top: 2 },
  { x: -19.5, z: -19, rx: 9.5, rz: 4, top: 0.9 },
  { x: -24, z: -32, rx: 13, rz: 7, top: 1.2 },
  { x: -5, z: -32, rx: 5.5, rz: 4, top: 0.8 },
  { x: 21, z: -31, rx: 13, rz: 7, top: 1.2 },
];

/** Ground height in metres; negative is under water. */
export function terrainHeight(x: number, z: number): number {
  const wobble = 0.13 * noise3(x * 0.32, 2.5, z * 0.32) + 0.05 * noise3(x * 1.1, 7.5, z * 1.1);
  let h = BED + 0.35 * noise3(x * 0.2, 0.5, z * 0.2);
  for (const m of MOUNDS) {
    const d = Math.hypot((x - m.x) / m.rx, (z - m.z) / m.rz) + wobble;
    if (d > 1.25) continue;
    const swell = m.top + 0.24 * (1 - d) + 0.13 * noise3(x * 0.5, 4.5, z * 0.5);
    h = Math.max(h, lerp(BED, swell, 1 - smoothstep(d, 0.8, 1.2)));
  }
  return h;
}

function createShoreTexture(): THREE.DataTexture {
  const n = 384;
  const data = new Uint16Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) data[j * n + i] = THREE.DataUtils.toHalfFloat(terrainHeight(BOUNDS.x + ((i + 0.5) / n) * BOUNDS.w, BOUNDS.z + ((j + 0.5) / n) * BOUNDS.d));
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const PATH: readonly Vec[] = [vec(-25, 0, 11.2), vec(-20.5, 0, 9.6), vec(-16.5, 0, 7.8), vec(-13.4, 0, 6.1), vec(-11.2, 0, 4.9)];

function pathDistance(x: number, z: number): number {
  let best = 99;
  for (let i = 0; i < PATH.length - 1; i++) {
    const [a, b] = [PATH[i], PATH[i + 1]];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, Math.hypot(x - a.x - dx * t, z - a.z - dz * t));
  }
  return best;
}

function buildTerrain(software: boolean): { mesh: THREE.Mesh; map: THREE.Texture } {
  const [cols, rows] = software ? [150, 110] : [310, 230];
  const g = new THREE.PlaneGeometry(BOUNDS.w, BOUNDS.d, cols, rows);
  g.rotateX(-Math.PI / 2);
  g.translate(BOUNDS.x + BOUNDS.w / 2, 0, BOUNDS.z + BOUNDS.d / 2);
  const pos = g.getAttribute("position");
  const tint = new Float32Array(pos.count * 3);
  const palette = ["#2f8d7a", "#8d9a74", "#55733a", "#87a04a", "#b7aa84"].map((h) => new THREE.Color(h));
  const [silt, wet, moss, meadow, dust] = palette;
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const [x, z] = [pos.getX(i), pos.getZ(i)];
    const y = terrainHeight(x, z);
    pos.setY(i, y);
    const mottled = 0.5 + 0.5 * noise3(x * 0.45, 9.5, z * 0.45);
    c.copy(silt).lerp(wet, smoothstep(y, -0.9, 0.12));
    c.lerp(moss, smoothstep(y, 0.1, 0.5));
    c.lerp(meadow, smoothstep(y, 0.45, 1.1) * (0.35 + 0.65 * mottled));
    c.lerp(dust, (1 - smoothstep(pathDistance(x, z), 0.9, 1.7)) * smoothstep(y, 0.3, 0.8));
    c.toArray(tint, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(tint, 3));
  g.computeVertexNormals();
  const map = createPainterlySurfaceTexture({ base: "#f4f4ee", accentA: "#b9c79a", accentB: "#ffffff", seed: 5, repeat: 26, strokes: 520 });
  map.anisotropy = 8;
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, map, roughness: 0.95, envMapIntensity: 0.6 }));
  mesh.receiveShadow = true;
  return { mesh, map };
}

// ---------------------------------------------------------------------------
// Karst
// ---------------------------------------------------------------------------

interface Spire {
  x: number;
  z: number;
  r: number;
  h: number;
  seed: number;
  /** Width along x relative to z. */
  wide?: number;
  lean?: number;
}

/** Chiselled limestone tower: an irregular polygon of slabs, stepped by ledges and split by gullies. */
function spireGeometry(s: Spire, cols: number, rows: number): THREE.BufferGeometry {
  const rng = createSeededRng(s.seed);
  const slabs = Array.from({ length: 9 }, (_, k) => ({ a: ((k + rng() * 0.75) / 9) * TAU, d: 0.74 + rng() * 0.3, top: 0.72 + rng() * 0.32, phase: rng() * 40 }));
  const position: number[] = [];
  const crown: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const v = Math.pow(j / rows, 0.9);
    const cap = v < 0.84 ? 1 : Math.sqrt(Math.max(0, 1 - ((v - 0.84) / 0.16) ** 2));
    for (let i = 0; i < cols; i++) {
      const a = (i / cols) * TAU;
      const [ca, sa] = [Math.cos(a), Math.sin(a)];
      let r = 1.5;
      for (const f of slabs) {
        const facing = Math.cos(a - f.a);
        if (facing < 0.25) continue;
        // Each slab ends at its own height and steps back in a few ledges on the way up.
        const ledge = 0.09 * Math.floor(v * 4.3 + 0.8 * noise3(f.phase, v * 3, 1.5) + f.phase) - 0.09 * (v * 4.3 + f.phase);
        const retreat = 0.5 * smoothstep(v, f.top - 0.02, f.top + 0.14);
        r = Math.min(r, (f.d + ledge - retreat - 0.12 * v + 0.2 * (1 - v) ** 3) / facing);
      }
      const y = v * s.h;
      const gully = Math.abs(noise3(ca * 2.6 + s.seed, y * 0.05, sa * 2.6));
      r *= 1 + 0.16 * noise3(ca * 1.6, y * 0.12 + s.seed, sa * 1.6) - 0.17 * Math.max(0, 1 - gully * 6) + 0.05 * noise3(ca * 7, y * 0.45, sa * 7 + s.seed);
      r = Math.max(0.16, r) * cap;
      const dome = v > 0.84 ? 0.035 * s.h * noise3(ca * r * 2 + s.seed, 3.5, sa * r * 2) : 0;
      position.push(s.x + ca * r * s.r * (s.wide ?? 1) + (s.lean ?? 0) * v * v * s.h, y - 0.6 + dome, s.z + sa * r * s.r);
      crown.push(v);
      if (j < rows) {
        const [p, q] = [j * cols + i, j * cols + ((i + 1) % cols)];
        index.push(p, p + cols, q, q, p + cols, q + cols);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("aCrown", new THREE.Float32BufferAttribute(crown, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const HERO: readonly Spire[] = [
  // Left flank
  { x: -27.5, z: -5, r: 5.2, h: 17.5, seed: 11, wide: 1.1 },
  { x: -23.2, z: -8, r: 3.2, h: 11.5, seed: 12 },
  // Right flank, taller than the frame
  { x: 28.5, z: -9, r: 7.6, h: 33, seed: 21, lean: 0.03 },
  { x: 21.6, z: -11, r: 3.6, h: 15, seed: 22 },
  { x: 18.6, z: -10, r: 2.5, h: 7.4, seed: 23 },
];

const MIDDLE: readonly Spire[] = [
  // Waterfall massif
  { x: -22.8, z: -36, r: 7.2, h: 28, seed: 31, wide: 1.05 },
  { x: -28.8, z: -34, r: 5, h: 18.5, seed: 32 },
  { x: -17.6, z: -34.5, r: 3.6, h: 20, seed: 33 },
  { x: -12.6, z: -38.5, r: 4.4, h: 17.2, seed: 34, wide: 1.2 },
  { x: -8.2, z: -36, r: 4.4, h: 22, seed: 35 },
  { x: -3.4, z: -35, r: 3.2, h: 11.5, seed: 36 },
  // Sun-side tower
  { x: 20.5, z: -38, r: 6.6, h: 31, seed: 41 },
  { x: 26.8, z: -37, r: 5, h: 20, seed: 42 },
  { x: 14.6, z: -36, r: 3, h: 10.5, seed: 43 },
];

const FAR: readonly Spire[] = [
  { x: -45, z: -74, r: 9, h: 41, seed: 51 },
  { x: -35, z: -78, r: 6, h: 27, seed: 52 },
  { x: -1, z: -80, r: 6, h: 19, seed: 53 },
  { x: 6.5, z: -84, r: 4.5, h: 15, seed: 54 },
  { x: 14.5, z: -78, r: 7.4, h: 28, seed: 55 },
  { x: 24, z: -88, r: 7, h: 21, seed: 56 },
  { x: 44, z: -76, r: 8.5, h: 35, seed: 57 },
  { x: 55, z: -84, r: 9, h: 27, seed: 58 },
  { x: -60, z: -80, r: 11, h: 30, seed: 59 },
  { x: -15, z: -98, r: 8, h: 24, seed: 60 },
  { x: 72, z: -70, r: 12, h: 40, seed: 61 },
  { x: -78, z: -62, r: 12, h: 38, seed: 62 },
];

// ---------------------------------------------------------------------------
// Foliage helpers
// ---------------------------------------------------------------------------

/** Bends instanced plants in world space. `aRoot` is root x, root z, root y, height. */
function addSway(material: THREE.Material, uniforms: SharedUniforms, grow: { value: number }, softNormals: boolean): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: uniforms.uTime, uWind: uniforms.uWind, uGrow: grow });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aRoot;\nuniform float uTime;\nuniform float uWind;\nuniform float uGrow;")
      .replace(
        "#include <project_vertex>",
        /* glsl */ `
        vec4 mvPosition = instanceMatrix * vec4(transformed, 1.0);
        float young = mix(0.55, 1.0, uGrow) + 0.12 * uGrow * sin(aRoot.x * 7.0 + aRoot.y);
        mvPosition.xyz = mix(vec3(aRoot.x, aRoot.z, aRoot.y), mvPosition.xyz, vec3(0.82 + 0.18 * young, young, 0.82 + 0.18 * young));
        float rise = clamp((mvPosition.y - aRoot.z) / aRoot.w, 0.0, 1.3);
        float gust = sin(uTime * 1.15 + aRoot.x * 0.33 + aRoot.y * 0.2) + 0.45 * sin(uTime * 2.7 + aRoot.x * 1.3 + mvPosition.y * 0.6);
        float bend = rise * rise * aRoot.w * (0.012 + 0.05 * uWind) * (gust + 1.6 * uWind);
        mvPosition.x += bend;
        mvPosition.z += bend * 0.35;
        mvPosition.y -= abs(bend) * 0.22;
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    // Leaves lit from both sides alike read as soft masses instead of flickering cards.
    if (softNormals) shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;");
  };
  material.customProgramCacheKey = () => `shanshui-sway-${softNormals}`;
}

/** Pointed blade from the origin along +y, cupped slightly; normals lean outward from the cluster. */
function bladeGeometry(length: number, width: number, droop: number): THREE.BufferGeometry {
  const pts = [[0, 0, 0], [-width, length * 0.38, 0], [width, length * 0.38, 0], [0, length * 0.4, width * 0.5], [0, length, -droop]];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, 1, 3, 0, 3, 2, 1, 4, 3, 3, 4, 2].flatMap((k) => pts[k]), 3));
  g.computeVertexNormals();
  return g;
}

function clusterGeometry(rng: Rng, blades: number, make: (k: number) => [THREE.BufferGeometry, THREE.Matrix4], lift: number): THREE.BufferGeometry {
  const parts = new Pieces();
  for (let k = 0; k < blades; k++) {
    const [g, m] = make(k);
    const v = 0.82 + rng() * 0.3;
    parts.add(g, m, new THREE.Color(v, v, v * 0.94));
  }
  const g = parts.merge();
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    n.set(pos.getX(i), pos.getY(i) + lift, pos.getZ(i)).normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}

const jitter = (c: THREE.Color, rng: Rng, k = 0.16): THREE.Color => c.clone().multiplyScalar(1 - k + rng() * k * 2);

// ---------------------------------------------------------------------------
// Trees
// ---------------------------------------------------------------------------

interface Tree {
  wood: THREE.BufferGeometry;
  /** Places a flower or a needle pad can sit. */
  twigs: Vec[];
}

const BARK = new THREE.Color("#5a3d2e");
const BARK_LIT = new THREE.Color("#8b6650");

/** Gnarled tree grown recursively; `spread` flattens the crown, `lean` bends the trunk along x. */
function growTree(seed: number, size: number, lean: number, depthMax: number, spread: number): Tree {
  const rng = createSeededRng(seed);
  const parts = new Pieces();
  const twigs: Vec[] = [];
  const branch = (from: Vec, dir: Vec, length: number, radius: number, depth: number): void => {
    const steps = depth === 0 ? 9 : 6;
    const pts = [from.clone()];
    const d = dir.clone();
    for (let i = 1; i <= steps; i++) {
      const kink = depth === 0 ? 0.36 : 0.44;
      d.x += (rng() - 0.5) * kink + (depth === 0 ? lean * 0.12 : 0);
      d.z += (rng() - 0.5) * kink;
      d.y += (rng() - 0.42) * kink * (depth === 0 ? 0.5 : 1 - spread);
      d.normalize();
      pts.push(pts[i - 1].clone().addScaledVector(d, length / steps));
      if (depth >= 2 || (depth === 1 && i > 3)) twigs.push(pts[i]);
    }
    const curve = new THREE.CatmullRomCurve3(pts).getPoints(steps * 2);
    parts.add(taperedTube(curve, (t) => radius * lerp(1, 0.42, t) * (depth === 0 ? 1 + 0.9 * (1 - t) ** 6 : 1), depth === 0 ? 10 : 5), null, (p, n) =>
      BARK.clone().lerp(BARK_LIT, clamp(0.4 + n.x * 0.35 + 0.45 * noise3(p.x * 5, p.y * 2, p.z * 5), 0, 1)),
    );
    if (depth >= depthMax) return;
    const kids = depth === 0 ? 6 : 3;
    for (let k = 0; k < kids; k++) {
      const at = pts[Math.min(steps, Math.max(2, Math.round(steps * lerp(depth === 0 ? 0.42 : 0.3, 1, (k + 0.5) / kids))))];
      const a = (k / kids) * TAU * 1.62 + rng() * 1.4;
      const out = vec(Math.cos(a), lerp(0.62, 0.12, spread) + rng() * 0.35, Math.sin(a) * 0.85).addScaledVector(d, 0.35).normalize();
      branch(at, out, length * (0.52 + rng() * 0.22), radius * (depth === 0 ? 0.5 : 0.56), depth + 1);
    }
  };
  branch(vec(0, 0, 0), vec(lean * 0.55, 1, 0.05).normalize(), size, size * 0.075, 0);
  return { wood: parts.merge(), twigs };
}

function blossomGeometry(): THREE.BufferGeometry {
  const parts = new Pieces();
  const [rim, heart] = [new THREE.Color("#ffffff"), new THREE.Color("#ff8fae")];
  for (let k = 0; k < 5; k++) {
    const petal = new THREE.CircleGeometry(0.5, 7);
    petal.applyMatrix4(place(0, 0.52, 0, 0, 0, 0, 0.92, 1.05, 1));
    petal.applyMatrix4(place(0, 0, 0, 0, 0.34));
    parts.add(petal, place(0, 0, 0, 0, 0, (k / 5) * TAU), (p) => heart.clone().lerp(rim, smoothstep(Math.hypot(p.x, p.y), 0.15, 0.75)));
  }
  parts.add(new THREE.SphereGeometry(0.13, 6, 4), place(0, 0, 0.1), new THREE.Color("#ffd76a"));
  return parts.merge();
}

const PINK = ["#ff9db8", "#ffb9cb", "#f987a8", "#ffd3dc"].map((h) => new THREE.Color(h));

interface Planting {
  x: number;
  z: number;
  size: number;
  lean: number;
  seed: number;
  flowers: number;
  petal: number;
}

const PLUMS: readonly Planting[] = [
  { x: 12.5, z: 11.4, size: 3.3, lean: -0.45, seed: 104, flowers: 1900, petal: 0.125 },
  { x: -18.5, z: -17.5, size: 4.6, lean: 0.3, seed: 205, flowers: 1500, petal: 0.24 },
  { x: 0.9, z: -5.6, size: 3, lean: -0.55, seed: 303, flowers: 1200, petal: 0.17 },
  { x: -15.4, z: 3.2, size: 2.5, lean: 0.5, seed: 402, flowers: 900, petal: 0.13 },
];

// ---------------------------------------------------------------------------
// Lotus
// ---------------------------------------------------------------------------

function padGeometry(cup: number): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(0.02, 1, 40, 5, 0.16, TAU - 0.32);
  g.rotateX(-Math.PI / 2);
  const pos = g.getAttribute("position");
  const tint = new Float32Array(pos.count * 3);
  const [vein, leaf, edge] = ["#b5d678", "#3f8f4e", "#6fae52"].map((h) => new THREE.Color(h));
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const [x, z] = [pos.getX(i), pos.getZ(i)];
    const [r, a] = [Math.hypot(x, z), Math.atan2(z, x)];
    pos.setY(i, cup * r * r + 0.05 * r * r * r * Math.sin(a * 6 + 1) + 0.03 * r * Math.cos(a * 11));
    c.copy(leaf).lerp(vein, Math.pow(0.5 + 0.5 * Math.cos(a * 13), 5) * 0.65 * (1 - r * 0.4) + 0.4 * (1 - smoothstep(r, 0, 0.22)));
    c.lerp(edge, smoothstep(r, 0.82, 1)).toArray(tint, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(tint, 3));
  g.computeVertexNormals();
  return g;
}

function lotusGeometry(tip: string, base: string, open: number): THREE.BufferGeometry {
  const parts = new Pieces();
  const [t, b] = [new THREE.Color(tip), new THREE.Color(base)];
  for (const [ring, count, tilt, size] of [[0, 9, 1.18, 1], [1, 8, 0.82, 0.94], [2, 7, 0.46, 0.84], [3, 5, 0.18, 0.7]]) {
    for (let k = 0; k < count; k++) {
      const g = new THREE.PlaneGeometry(1, 1, 4, 6);
      const pos = g.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        const v = pos.getY(i) + 0.5;
        const w = 0.27 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.09 + v * 0.91)), 0.72);
        const u = pos.getX(i) * 2;
        pos.setXYZ(i, u * w, v, 0.13 * u * u * Math.sin(v * Math.PI) + 0.24 * v * v);
      }
      g.computeVertexNormals();
      const m = place(0, 0, 0, (k / count) * TAU + ring * 0.37, tilt * open, 0, size).multiply(place(0, 0.05, 0));
      parts.add(g, m, (p) => b.clone().lerp(t, smoothstep(p.length() / size, 0.35, 1.02)));
    }
  }
  parts.add(new THREE.CylinderGeometry(0.17, 0.09, 0.2, 12), place(0, 0.18, 0), new THREE.Color("#f3cf4f"));
  return parts.merge();
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

export interface ShanshuiLandscape {
  group: THREE.Group;
  /** Hidden while the mirror image is rendered. */
  river: THREE.Mesh;
  update(dt: number, elapsed: number, awakening: WorldAwakening): void;
  dispose(): void;
}

export function buildShanshuiLandscape(scene: THREE.Scene, sharedUniforms: SharedUniforms, software: boolean): ShanshuiLandscape {
  const group = new THREE.Group();
  group.name = "shanshui-landscape";
  const rng = createSeededRng(2026);
  const textures: THREE.Texture[] = [];
  const share = software ? 0.4 : 1;
  const bambooGrow = { value: 0 };
  const steady = { value: 1 };
  const bloom = { value: 0 };

  const cast = (mesh: THREE.Mesh, throws = true): THREE.Mesh => {
    mesh.castShadow = throws;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // Ground, river, rocks -----------------------------------------------------
  const terrain = buildTerrain(software);
  const shore = createShoreTexture();
  textures.push(terrain.map, shore);
  group.add(terrain.mesh);
  const river = new THREE.Mesh(new THREE.PlaneGeometry(420, 300), createLotusRiverMaterial(sharedUniforms, shore, new THREE.Vector4(BOUNDS.x, BOUNDS.z, BOUNDS.w, BOUNDS.d)));
  river.geometry.rotateX(-Math.PI / 2);
  river.position.z = -80;
  river.renderOrder = 1;
  group.add(river);

  const rockMap = createPainterlySurfaceTexture({ base: "#e8e6da", accentA: "#8f9a86", accentB: "#fff4dc", seed: 9, size: 256, repeat: 2 });
  textures.push(rockMap);
  const rockGeometry = (seed: number): THREE.BufferGeometry => {
    const stone = new THREE.Color("#8d9384");
    const moss = new THREE.Color("#7c9a48");
    return new Pieces().add(blob(1, 9, 0.42, 1.25, seed), null, (p, n) => stone.clone().lerp(moss, smoothstep(n.y + 0.3 * noise3(p.x * 3, p.y * 3, p.z * 3), 0.42, 0.85))).merge();
  };
  const rockMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, map: rockMap, roughness: 0.9, envMapIntensity: 0.7, flatShading: true });
  const rockSets = [3, 17, 29].map(() => new Scatter());
  for (const m of MOUNDS.slice(0, 7)) {
    const count = Math.round((m.rx + m.rz) * 2.1);
    for (let k = 0; k < count; k++) {
      const a = ((k + rng()) / count) * TAU;
      // Walk outwards until the bank drops under the water line.
      let d = 0.6;
      while (d < 1.3 && terrainHeight(m.x + Math.cos(a) * m.rx * d, m.z + Math.sin(a) * m.rz * d) > 0.12) d += 0.02;
      const [x, z] = [m.x + Math.cos(a) * m.rx * d, m.z + Math.sin(a) * m.rz * d];
      if (Math.abs(terrainHeight(x, z)) > 0.55 || pathDistance(x, z) < 2.1 || (x < 3.4 && x > -1 && z > -3 && z < 3)) continue;
      const s = 0.35 + rng() ** 2 * 1.05;
      pick(rng, rockSets).add(place(x, s * 0.12, z, rng() * TAU, 0, 0, s * (1 + rng() * 0.5), s * (0.6 + rng() * 0.35), s));
    }
  }
  // Foreground boulders that anchor the lower corners.
  for (const [x, z, s] of [[-15.2, 12.6, 1.7], [-12.9, 13.6, 1.05], [12.2, 14.2, 1.5], [15, 9.6, 1.3], [-17.5, 5.4, 1.4]]) pick(rng, rockSets).add(place(x, terrainHeight(x, z) + s * 0.15, z, rng() * TAU, 0, 0, s * 1.2, s * 0.8, s));
  // Stepping stones towards the right bank.
  for (let k = 0; k < 6; k++) rockSets[k % 3].add(place(lerp(12.9, 14.6, k / 5) + (k % 2) * 0.5, 0.02, lerp(2.6, 7.2, k / 5), rng() * TAU, 0, 0, 0.62, 0.2, 0.54));
  rockSets.forEach((set, k) => set.matrices.length && cast(set.build(rockGeometry([3, 17, 29][k]), rockMaterial)));

  const cobbles = new Scatter();
  const slab = new THREE.CylinderGeometry(0.5, 0.54, 0.16, 7);
  const route = new THREE.CatmullRomCurve3([...PATH]);
  for (let k = 0; k < 40; k++) {
    const p = route.getPointAt((k + 0.5) / 40);
    const t = route.getTangentAt((k + 0.5) / 40);
    for (let lane = -1; lane <= 1; lane++) {
      const off = lane * 0.78 + (rng() - 0.5) * 0.2;
      const [x, z] = [p.x - t.z * off + (k % 2) * t.x * 0.1, p.z + t.x * off];
      const s = 0.72 + rng() * 0.28;
      cobbles.add(place(x, terrainHeight(x, z) + 0.03, z, rng() * TAU, 0, 0, s, 1, s * 0.88), jitter(new THREE.Color("#ddd0b0"), rng, 0.12));
    }
  }
  cast(cobbles.build(slab, new THREE.MeshStandardMaterial({ map: rockMap, roughness: 0.92 })), false);

  // Mountains ----------------------------------------------------------------
  const karst = createKarstMountainMaterial(sharedUniforms);
  const tufts = new Scatter();
  const greens = ["#527f38", "#6f9640", "#356c40", "#87a247"].map((h) => new THREE.Color(h));
  const tuft = (x: number, y: number, z: number, s: number, c: THREE.Color): void =>
    tufts.add(place(x, y, z, rng() * TAU, (rng() - 0.5) * 0.7, (rng() - 0.5) * 0.7, s, s * 0.85, s), c, [x, z, y - 0.4, Math.max(1, s * 2)]);
  const detail = software ? 0.45 : 1;
  const raise = (list: readonly Spire[], cols: number, rows: number, shrubs: number): void => {
    for (const s of list) {
      const g = spireGeometry(s, Math.round(cols * detail), Math.round(rows * detail));
      group.add(new THREE.Mesh(g, karst));
      const [pos, nor, crown] = [g.getAttribute("position"), g.getAttribute("normal"), g.getAttribute("aCrown")];
      let left = Math.round(shrubs * share);
      for (let tries = 0; left > 0 && tries < shrubs * 40; tries++) {
        const i = Math.floor(rng() * pos.count);
        if (nor.getY(i) < 0.42 || crown.getX(i) < 0.12 || nor.getZ(i) < -0.4) continue;
        const size = s.r * (0.055 + rng() * 0.07) + 0.12;
        for (let k = 0; k < 3; k++) tuft(pos.getX(i) + (rng() - 0.5) * size * 1.6, pos.getY(i) + rng() * size * 0.5, pos.getZ(i) + (rng() - 0.5) * size * 1.6, size, jitter(pick(rng, greens), rng));
        left--;
      }
    }
  };
  raise(HERO, 190, 150, 170);
  raise(MIDDLE, 150, 120, 150);
  raise(FAR, 80, 60, 0);

  // Waterfall ----------------------------------------------------------------
  const lip = new THREE.CatmullRomCurve3([vec(-13.1, 17.4, -34.2), vec(-13.1, 17.2, -33), vec(-13.05, 15.4, -32.2), vec(-13, 8, -31.7), vec(-12.9, -0.4, -31.1)]);
  const fallGeometry = new THREE.PlaneGeometry(1, 1, 10, 48);
  const fallPos = fallGeometry.getAttribute("position");
  for (let i = 0; i < fallPos.count; i++) {
    const v = 0.5 - fallPos.getY(i);
    const p = lip.getPoint(v);
    const u = fallPos.getX(i);
    fallPos.setXYZ(i, p.x + u * lerp(2.4, 4.1, v), p.y, p.z + 0.5 - 1.6 * u * u);
  }
  const fall = new THREE.Mesh(fallGeometry, createWaterfallMaterial(sharedUniforms));
  fall.renderOrder = 2;
  group.add(fall);

  // Mist ---------------------------------------------------------------------
  const veils: THREE.Mesh[] = [];
  const mist = (x: number, y: number, z: number, w: number, h: number, seed: number, density: number, order: number): void => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), createMistBandMaterial(sharedUniforms, seed, density));
    m.position.set(x, y, z);
    m.renderOrder = order;
    m.userData.home = x;
    veils.push(m);
    group.add(m);
  };
  mist(0, 9, -66, 190, 22, 1, 0.85, 0);
  mist(-6, 6.2, -46, 130, 15, 2, 0.8, 0);
  mist(16, 4.4, -29, 74, 10, 3, 0.62, 3);
  mist(-22, 3.4, -28.4, 60, 8, 4, 0.6, 3);
  mist(-13, 2.6, -28.2, 17, 8, 5, 1, 4);
  mist(-12.6, 1.6, -26.6, 23, 5.4, 6, 0.85, 4);
  mist(24, 3, -15, 34, 7, 7, 0.4, 5);
  mist(-26, 2.8, -12, 30, 6.4, 8, 0.4, 5);

  // Pines, shrubs, grass -----------------------------------------------------
  const barkMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, envMapIntensity: 0.5 });
  const needle = ["#2f6a3c", "#4d8a3f", "#8fae45"].map((h) => new THREE.Color(h));
  const pine = (x: number, y: number, z: number, size: number, lean: number, seed: number): void => {
    const tree = growTree(seed, size, lean, 1, 0.95);
    const wood = new THREE.Mesh(tree.wood, barkMaterial);
    wood.position.set(x, y, z);
    cast(wood);
    // Cloud pads: flat ellipses of needles, dark below and sunlit on top.
    const pads = tree.twigs.filter((_, k) => k % 2 === 1).concat(vec(lean * size * 0.7, size * 0.95, 0));
    for (const pad of pads) {
      const [rx, count] = [size * (0.24 + rng() * 0.12), Math.round(64 * share)];
      for (let k = 0; k < count; k++) {
        const [a, r] = [rng() * TAU, Math.sqrt(rng())];
        const up = (1 - r * r) * 0.36 * rng();
        tuft(x + pad.x + Math.cos(a) * r * rx, y + pad.y + 0.05 * size + up * rx, z + pad.z + Math.sin(a) * r * rx * 0.8, size * 0.075, jitter(needle[0].clone().lerp(needle[up > 0.13 ? 2 : 1], 0.35 + up * 2), rng, 0.1));
      }
    }
  };
  pine(-22.6, 10.4, -5.6, 4.2, 0.9, 71);
  pine(21.4, 5.4, -10, 5, -0.8, 72);
  pine(23, 15.4, -8.4, 3.4, -0.9, 73);
  pine(-16.4, 19.2, -33, 3.6, 0.5, 74);
  pine(-3.4, 11.2, -33.6, 3, 0.4, 75);
  pine(14.4, 10, -34.6, 3.2, -0.4, 76);
  pine(-23.6, 26, -33.4, 3.2, -0.5, 77);

  const bush = (x: number, z: number, r: number, n: number): void => {
    const y = terrainHeight(x, z);
    for (let k = 0; k < n * share; k++) {
      const [a, u] = [rng() * TAU, rng()];
      const flat = Math.sqrt(1 - u * u);
      tuft(x + Math.cos(a) * flat * r, y + u * r * 0.85, z + Math.sin(a) * flat * r, r * 0.3, jitter(greens[0].clone().lerp(greens[3], u * 0.9), rng));
    }
  };
  for (const [x, z, r] of [[11.8, -4.6, 1.1], [12.6, -2.4, 0.75], [1.6, -4.4, 0.8], [-13, -19.5, 2], [-15.5, -21, 2.6], [-11, -20, 1.3], [-5.5, -30, 2], [17.4, -28.5, 3], [22, -27, 2.4], [-25.5, 1.5, 1.6], [18.6, -3.4, 1.9], [21, 2.2, 1.7], [-21, 2.4, 1.3]]) bush(x, z, r, 110);

  const leafMaterial = (opts: THREE.MeshStandardMaterialParameters, grow: { value: number }): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75, envMapIntensity: 0.7, ...opts });
    addSway(m, sharedUniforms, grow, true);
    return m;
  };
  const withDepth = (mesh: THREE.InstancedMesh, grow: { value: number }): THREE.InstancedMesh => {
    const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    addSway(depth, sharedUniforms, grow, false);
    mesh.customDepthMaterial = depth;
    return mesh;
  };
  const tuftGeometry = clusterGeometry(rng, 13, () => [bladeGeometry(0.75 + rng() * 0.5, 0.17, 0.2), place(0, 0, 0, rng() * TAU, 0.25 + rng() * 1.15)], 0.55);
  const foliage = tufts.build(tuftGeometry, leafMaterial({}, steady));
  cast(withDepth(foliage, steady));

  const grass = new Scatter();
  const lawn = (cx: number, cz: number, rx: number, rz: number, n: number): void => {
    for (let k = 0; k < n * share; k++) {
      const [x, z] = [cx + (rng() - 0.5) * 2 * rx, cz + (rng() - 0.5) * 2 * rz];
      const y = terrainHeight(x, z);
      if (y < 0.32 || pathDistance(x, z) < 1.25 + rng() * 0.4) continue;
      if (Math.hypot(x - SITE.pavilion.x, z - SITE.pavilion.z) < 4.6) continue;
      const s = 0.2 + rng() * 0.26;
      grass.add(place(x, y - 0.03, z, rng() * TAU, 0, 0, s * 1.2, s, s * 1.2), jitter(rng() > 0.4 ? greens[1] : greens[3], rng, 0.2), [x, z, y, 0.6]);
    }
  };
  lawn(-19, 8.5, 10.5, 9, 4200);
  lawn(-9.5, 14.4, 5, 3, 900);
  lawn(6.6, -2, 8.2, 6.2, 2600);
  lawn(16.5, 12, 6, 6, 1500);
  lawn(-19.5, -18, 9, 3.6, 700);
  const grassGeometry = clusterGeometry(rng, 9, () => [bladeGeometry(0.7 + rng() * 0.6, 0.055, 0.25), place((rng() - 0.5) * 0.7, 0, (rng() - 0.5) * 0.7, rng() * TAU, 0.1 + rng() * 0.5)], 1.6);
  cast(grass.build(grassGeometry, leafMaterial({}, steady)), false);

  // Bamboo -------------------------------------------------------------------
  const culms = new Scatter();
  const leaves = new Scatter();
  const [cane, caneOld] = [new THREE.Color("#6f9f4a"), new THREE.Color("#2f6f48")];
  const [leafDay, leafDeep] = [new THREE.Color("#9ccb4a"), new THREE.Color("#3a8a48")];
  const thicket = (cx: number, cz: number, rx: number, rz: number, n: number, low: number, high: number, leafSize: number): void => {
    for (let k = 0; k < n * share; k++) {
      const [x, z] = [cx + (rng() - 0.5) * 2 * rx, cz + (rng() - 0.5) * 2 * rz];
      const y = Math.max(0, terrainHeight(x, z)) - 0.1;
      const h = low + rng() * (high - low);
      const [tiltX, tiltZ] = [(rng() - 0.5) * 0.16, (rng() - 0.5) * 0.24];
      const girth = 0.045 + h * 0.0085;
      const m = place(x, y, z, 0, tiltX, tiltZ, girth, h, girth);
      const root: [number, number, number, number] = [x, z, y, h];
      culms.add(m, caneOld.clone().lerp(cane, rng()), root);
      const sprays = Math.round((h * 2.3) * (software ? 0.6 : 1));
      for (let j = 0; j < sprays; j++) {
        const t = 0.3 + 0.72 * Math.pow((j + rng()) / sprays, 0.8);
        const a = rng() * TAU;
        const reach = (0.25 + rng() * 0.75) * leafSize * (1.15 - t * 0.5);
        const p = vec(0, Math.min(t, 1), 0).applyMatrix4(m).add(vec(Math.cos(a) * reach, rng() * 0.2, Math.sin(a) * reach));
        const s = leafSize * (0.75 + rng() * 0.5);
        leaves.add(place(p.x, p.y, p.z, -a + Math.PI / 2, 0.15 + rng() * 0.35, (rng() - 0.5) * 0.5, s), leafDeep.clone().lerp(leafDay, clamp(t * 0.75 + (rng() - 0.35) * 0.6, 0, 1)), root);
      }
    }
  };
  thicket(-15.2, 9.6, 2.6, 2, 20, 5.6, 9.4, 0.95);
  thicket(-18.8, 4, 2.6, 2.6, 26, 7, 10.5, 1);
  thicket(-13.4, 2.6, 1.1, 0.9, 7, 5, 7.4, 0.85);
  thicket(12.4, -5.6, 1.7, 1.5, 17, 6, 9, 0.9);
  thicket(1.7, -7, 1.8, 1, 12, 5.5, 7.6, 0.85);
  thicket(21.6, 1.4, 2.6, 3, 20, 6, 9.5, 1);
  const caneProfile: THREE.Vector2[] = [];
  for (let k = 0; k <= 11; k++) {
    const [t, r] = [k / 11, 1 - 0.55 * (k / 11)];
    caneProfile.push(new THREE.Vector2(r * 1.02, t), new THREE.Vector2(r * 1.24, Math.min(1, t + 0.004)), new THREE.Vector2(r * 0.97, Math.min(1, t + 0.012)));
  }
  const caneMaterial = new THREE.MeshStandardMaterial({ roughness: 0.42, envMapIntensity: 0.9 });
  addSway(caneMaterial, sharedUniforms, bambooGrow, false);
  cast(withDepth(culms.build(new THREE.LatheGeometry(caneProfile, 8), caneMaterial), bambooGrow));
  // A spray of lanceolate leaves fanning from one twig and hanging at the tips.
  const sprayGeometry = clusterGeometry(rng, 8, (k) => [bladeGeometry(0.62 + rng() * 0.4, 0.062, 0.16), place((rng() - 0.5) * 0.12, -k * 0.015, k * 0.05, (k / 7 - 0.5) * 2.5, 1.35 + rng() * 0.75)], 0.9);
  cast(withDepth(leaves.build(sprayGeometry, leafMaterial({ emissive: "#28400c", emissiveIntensity: 0.35 }, bambooGrow)), bambooGrow));

  // Plum blossom -------------------------------------------------------------
  const flowers = new Scatter();
  const plumRng = createSeededRng(88);
  for (const p of PLUMS) {
    const tree = growTree(p.seed, p.size, p.lean, 3, 0.42);
    const y = terrainHeight(p.x, p.z) - 0.12;
    const wood = new THREE.Mesh(tree.wood, barkMaterial);
    wood.position.set(p.x, y, p.z);
    cast(wood);
    for (let k = 0; k < p.flowers * share; k++) {
      const at = pick(plumRng, tree.twigs);
      const away = p.size * 0.075;
      const [ox, oy, oz] = [0, 1, 2].map(() => (plumRng() + plumRng() - 1) * away);
      const s = p.petal * (0.65 + plumRng() * 0.7);
      flowers.add(place(p.x + at.x + ox, y + at.y + oy, p.z + at.z + oz, (plumRng() - 0.4) * 2.6, (plumRng() - 0.7) * 1.5, plumRng() * TAU, s), jitter(pick(plumRng, PINK), plumRng, 0.08));
    }
  }
  const petalMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75, emissive: "#ff5f88", emissiveIntensity: 0.12 });
  petalMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uBloom = bloom;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uBloom;")
      // Every flower opens at its own moment, from bud to full.
      .replace("#include <begin_vertex>", "float when = fract(sin(dot(instanceMatrix[3].xyz, vec3(12.9, 78.2, 37.7))) * 43758.5);\nvec3 transformed = position * mix(0.34, 1.0, smoothstep(when * 0.6, when * 0.6 + 0.4, uBloom));");
  };
  const flowerMesh = flowers.build(blossomGeometry(), petalMaterial);
  cast(flowerMesh);

  // Lotus --------------------------------------------------------------------
  const pads = new Scatter();
  const raised = new Scatter();
  const stems = new Scatter();
  const pinks = new Scatter();
  const whites = new Scatter();
  const buds = new Scatter();
  const stem = (x: number, z: number, h: number): void => stems.add(place(x, h / 2 - 0.4, z, 0, 0, 0, 0.03, h + 0.8, 0.03));
  const bed = (cx: number, cz: number, spread: number, floating: number, lifted: number, size: number): void => {
    const taken: Array<[number, number, number]> = [];
    for (let tries = 0, done = 0; done < floating && tries < floating * 12; tries++) {
      const [a, r] = [rng() * TAU, Math.sqrt(rng()) * spread];
      const [x, z, s] = [cx + Math.cos(a) * r, cz + Math.sin(a) * r * 0.7, size * (0.38 + rng() * 0.4)];
      if (terrainHeight(x, z) > -0.35 || taken.some(([u, w, q]) => Math.hypot(u - x, w - z) < (q + s) * 0.92)) continue;
      taken.push([x, z, s]);
      pads.add(place(x, 0.035, z, rng() * TAU, 0, 0, s), jitter(new THREE.Color("#ffffff"), rng, 0.14));
      done++;
    }
    for (let k = 0; k < lifted; k++) {
      const [x, z, h] = [cx + (rng() - 0.5) * spread * 1.1, cz + (rng() - 0.5) * spread * 0.6, 0.35 + rng() * 0.75];
      if (terrainHeight(x, z) > 0.2) continue;
      stem(x, z, h);
      raised.add(place(x, h, z, rng() * TAU, (rng() - 0.3) * 0.5, (rng() - 0.5) * 0.4, size * (0.55 + rng() * 0.35)), jitter(new THREE.Color("#ffffff"), rng, 0.14));
    }
  };
  bed(-4.6, 12.6, 2.6, 7, 7, 1);
  bed(2.6, 7.2, 3.2, 9, 0, 0.9);
  bed(9.4, 6, 3, 9, 6, 0.95);
  bed(10, 12.4, 2, 6, 6, 1.05);
  bed(-12, -9, 4.5, 14, 0, 1.2);
  bed(14.6, 2.4, 2, 6, 3, 0.9);
  const flower = (set: Scatter, x: number, z: number, h: number, s: number): void => {
    if (h > 0.2) stem(x, z, h);
    set.add(place(x, Math.max(0.06, h), z, rng() * TAU, 0.12, 0.1, s));
  };
  for (const [x, z, h, s] of [[-3.1, 13.2, 0.55, 0.72], [8.6, 5.2, 0.9, 0.6], [-13.6, -8, 0.1, 0.75], [-9.4, -10, 0.1, 0.7], [11.7, 11.4, 0.8, 0.5]]) flower(pinks, x, z, h, s);
  for (const [x, z, h, s] of [[2.9, 7.7, 0.08, 0.56], [9.9, 12.9, 0.75, 0.6], [-11.4, -7, 0.1, 0.8], [4.6, 5.4, 0.07, 0.4]]) flower(whites, x, z, h, s);
  for (const [x, z, h, s] of [[-4.6, 11.4, 1.25, 0.34], [-0.7, 12.8, 0.45, 0.28], [8.3, 11.7, 0.85, 0.32], [10.5, 5.4, 1.2, 0.3], [-5.9, 12.2, 1.35, 0.32]]) flower(buds, x, z, h, s);
  const padMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.5, envMapIntensity: 0.9 });
  const lotusMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.6, emissive: "#ff9db4", emissiveIntensity: 0.1 });
  cast(pads.build(padGeometry(0.05), padMaterial));
  cast(raised.build(padGeometry(0.3), padMaterial));
  cast(stems.build(new THREE.CylinderGeometry(1, 1, 1, 6), new THREE.MeshStandardMaterial({ color: "#5f9a4a", roughness: 0.7 })));
  const lotusMeshes = [pinks.build(lotusGeometry("#f4668f", "#ffe9ec", 1), lotusMaterial), whites.build(lotusGeometry("#ffffff", "#fdf6d8", 1), lotusMaterial), buds.build(lotusGeometry("#ee5f8c", "#ffd3de", 0.16), lotusMaterial)];
  for (const m of lotusMeshes) cast(m);

  scene.add(group);

  const update = (_dt: number, elapsed: number, awakening: WorldAwakening): void => {
    const e = awakening.elements;
    bambooGrow.value = 0.3 + 0.7 * e.bamboo;
    bloom.value = 0.18 + 0.82 * e.blossoms;
    petalMaterial.emissiveIntensity = 0.06 + 0.16 * e.blossoms;
    for (const [k, m] of veils.entries()) {
      m.position.x = Number(m.userData.home) + Math.sin(elapsed * 0.05 + k * 1.9) * 1.6;
      (m.material as THREE.ShaderMaterial).uniforms.uDensity.value = Number((m.userData.density ??= (m.material as THREE.ShaderMaterial).uniforms.uDensity.value)) * (1.12 - 0.22 * e.mountains);
    }
  };

  const dispose = (): void => {
    for (const t of textures) t.dispose();
    group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) {
        o.customDepthMaterial?.dispose();
        o.dispose();
      }
    });
  };

  return { group, river, update, dispose };
}
