// Shared Three.js geometry builders, procedural noise/linen textures, and colour palette for Aether Drift.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { createSeededRng } from "../shared3d/studio3d";
import { clamp, type Vec3 } from "./flight";

export const TAU = Math.PI * 2;
export const v3 = (p: Vec3) => new THREE.Vector3(p.x, p.y, p.z);
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in -1..1. */
export function noise3(x: number, y: number, z: number): number {
  const [xi, yi, zi] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const f = (t: number) => t * t * (3 - 2 * t);
  const [u, v, w] = [f(x - xi), f(y - yi), f(z - zi)];
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const plane = (k: number) =>
    mix(
      mix(hash3(xi, yi, zi + k), hash3(xi + 1, yi, zi + k), u),
      mix(hash3(xi, yi + 1, zi + k), hash3(xi + 1, yi + 1, zi + k), u),
      v,
    );
  return mix(plane(0), plane(1), w) * 2 - 1;
}

export type Tint = THREE.Color | ((p: THREE.Vector3, n: THREE.Vector3) => THREE.Color);

/** Collects tinted pieces and merges them into one draw call. */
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
    if (!out) throw new Error("Aether Drift: geometry pieces do not match");
    return out;
  }
}

export const place = (x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, "YXZ")),
    new THREE.Vector3(sx, sy, sz),
  );

export const color = (hex: string) => new THREE.Color(hex);

/** Smoothly shaded displaced sphere, used for foliage and boulders. */
export function blob(radius: number, detail: number, rough: number, freq: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(radius, detail * 2, detail);
  const pos = g.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const k = 1 + rough * noise3((x / radius) * freq + seed, (y / radius) * freq, (z / radius) * freq - seed);
    pos.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Ribbon following `pts`; `side(i)` gives its half-width vector. uv.x runs along, uv.y across. */
export function ribbon(pts: readonly THREE.Vector3[], side: (i: number) => THREE.Vector3, phase: number): THREE.BufferGeometry {
  const n = pts.length;
  const position = new Float32Array(n * 6);
  const uv = new Float32Array(n * 4);
  const index: number[] = [];
  pts.forEach((p, i) => {
    const s = side(i);
    position.set([p.x - s.x, p.y - s.y, p.z - s.z, p.x + s.x, p.y + s.y, p.z + s.z], i * 6);
    uv.set([i / (n - 1), 0, i / (n - 1), 1], i * 4);
    if (i < n - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setAttribute("aPhase", new THREE.BufferAttribute(new Float32Array(n * 2).fill(phase), 1));
  g.setIndex(index);
  return g;
}

export function instanced(base: THREE.BufferGeometry, attributes: Record<string, [Float32Array, number]>): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(base.index);
  for (const name of Object.keys(base.attributes)) g.setAttribute(name, base.getAttribute(name));
  let count = 0;
  for (const [name, [data, size]] of Object.entries(attributes)) {
    g.setAttribute(name, new THREE.InstancedBufferAttribute(data, size));
    count = data.length / size;
  }
  g.instanceCount = count;
  return g;
}

/** Tileable half-float noise shared by every shader; see NOISE in shaders.ts for the channels. */
export function createNoiseTexture(size: number, seed: number): THREE.DataTexture {
  const rng = createSeededRng(seed);
  const data = new Uint16Array(size * size * 4);
  const store = (channel: number, sum: Float32Array) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of sum) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    for (let i = 0; i < sum.length; i++) data[i * 4 + channel] = THREE.DataUtils.toHalfFloat((sum[i] - lo) / (hi - lo));
  };
  const smooth = (): Float32Array => {
    const sum = new Float32Array(size * size);
    let amp = 0.5;
    for (let cells = 8; cells <= 64; cells *= 2) {
      const grid = Float32Array.from({ length: cells * cells }, rng);
      const at = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)];
      const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
      for (let y = 0; y < size; y++) {
        const fy = (y / size) * cells;
        const iy = Math.floor(fy);
        const v = ease(fy - iy);
        for (let x = 0; x < size; x++) {
          const fx = (x / size) * cells;
          const ix = Math.floor(fx);
          const u = ease(fx - ix);
          const top = at(ix, iy) * (1 - u) + at(ix + 1, iy) * u;
          const bottom = at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u;
          sum[y * size + x] += amp * (top * (1 - v) + bottom * v);
        }
      }
      amp *= 0.5;
    }
    return sum;
  };
  // Distance to the nearest feature point, turned into round domes that meet in creases.
  const domes = (first: number): Float32Array => {
    const sum = new Float32Array(size * size);
    let amp = 0.62;
    for (let cells = first; cells <= first * 4; cells *= 2) {
      const px = Float32Array.from({ length: cells * cells }, rng);
      const py = Float32Array.from({ length: cells * cells }, rng);
      for (let y = 0; y < size; y++) {
        const fy = (y / size) * cells;
        const iy = Math.floor(fy);
        for (let x = 0; x < size; x++) {
          const fx = (x / size) * cells;
          const ix = Math.floor(fx);
          let near = 9;
          for (let oy = -1; oy <= 1; oy++) {
            const row = ((iy + oy + cells) % cells) * cells;
            for (let ox = -1; ox <= 1; ox++) {
              const k = row + ((ix + ox + cells) % cells);
              const dx = ix + ox + px[k] - fx;
              const dy = iy + oy + py[k] - fy;
              near = Math.min(near, dx * dx + dy * dy);
            }
          }
          sum[y * size + x] += amp * Math.sqrt(Math.max(0, 1.15 - near));
        }
      }
      amp *= 0.42;
    }
    return sum;
  };
  store(0, smooth());
  store(1, smooth());
  store(2, domes(7));
  store(3, domes(9));
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Cream linen with stitched ribs and a crane-teal band near the tip. */
export function createLinenTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext("2d");
  if (ctx) {
    const rng = createSeededRng(77);
    ctx.fillStyle = "#fbe9c4";
    ctx.fillRect(0, 0, 512, 256);
    ctx.globalAlpha = 0.045;
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = rng() > 0.5 ? "#a97c4c" : "#ffffff";
      if (rng() > 0.5) ctx.fillRect(rng() * 512, 0, 1, 256);
      else ctx.fillRect(0, rng() * 256, 512, 1);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#2f8f92";
    ctx.fillRect(404, 0, 34, 256);
    ctx.fillStyle = "#c9512f";
    ctx.fillRect(444, 0, 10, 256);
    for (let i = 1; i < 9; i++) {
      const x = i * 54;
      const shade = ctx.createLinearGradient(x - 4, 0, x + 4, 0);
      shade.addColorStop(0, "rgba(120,78,40,0)");
      shade.addColorStop(0.5, "rgba(120,78,40,0.42)");
      shade.addColorStop(1, "rgba(120,78,40,0)");
      ctx.fillStyle = shade;
      ctx.fillRect(x - 4, 0, 8, 256);
      ctx.fillStyle = "rgba(90,56,28,0.5)";
      for (let y = 4; y < 256; y += 11) ctx.fillRect(x - 0.8, y, 1.6, 5);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export const PALETTE = {
  grass: color("#6fae3c"),
  grassLight: color("#b6cf4e"),
  grassDeep: color("#3f8a45"),
  stone: color("#ecd9b4"),
  stoneShade: color("#cbb08a"),
  stoneTrim: color("#fbeecf"),
  rock: color("#d9b98e"),
  rockWarm: color("#e6c79a"),
  rockCool: color("#9a86a0"),
  rockDeep: color("#6f6890"),
  terracotta: color("#c8603a"),
  terracottaDeep: color("#a4472b"),
  plaster: color("#fbf0dc"),
  timber: color("#7a4d2c"),
  dark: color("#3a2a2c"),
  brass: color("#e0a94a"),
  patina: color("#4fa39a"),
  window: color("#ffcf7a"),
} as const;

export const mixColor = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, clamp(t, 0, 1));
