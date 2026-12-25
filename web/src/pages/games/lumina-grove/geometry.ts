// Shared geometry builders, terrain helpers, and procedural materials for Lumina Grove.

import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { createPainterlySurfaceTexture } from "../shared3d/studio3d";
import { BLUE, GREEN, RED, WHITE } from "./optics";
import { createMoonMaterial, withRim, type GroveUniforms } from "./shaders";

export const BEAM_Y = 1.1;
/** Height of light and shadow laid over the grass tips. */
export const MEADOW_Y = 0.3;
export const TAU = Math.PI * 2;

export const bandColor = (mask: number): THREE.Color => {
  if (mask === WHITE) return new THREE.Color(1, 0.88, 0.7);
  const c = new THREE.Color(0, 0, 0);
  if (mask & RED) c.add(new THREE.Color(1.25, 0.05, 0.09));
  if (mask & GREEN) c.add(new THREE.Color(0.03, 0.66, 0.2));
  if (mask & BLUE) c.add(new THREE.Color(0.05, 0.3, 1.1));
  return c;
};

/** Tube along a smooth curve whose radius shrinks from `r0` to `r1`. */
export function taperedTube(points: readonly THREE.Vector3[], r0: number, r1: number, sides = 8, rings = 14, wobble = 0): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([...points]);
  const frames = curve.computeFrenetFrames(rings, false);
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const p = curve.getPointAt(t);
    for (let j = 0; j <= sides; j++) {
      const a = ((j % sides) / sides) * TAU;
      const r = THREE.MathUtils.lerp(r0, r1, t) * (1 + wobble * Math.sin(a * 3 + i * 0.9) + wobble * 0.6 * Math.sin(i * 1.7));
      const o = frames.normals[i].clone().multiplyScalar(Math.cos(a) * r).addScaledVector(frames.binormals[i], Math.sin(a) * r);
      pos.push(p.x + o.x, p.y + o.y, p.z + o.z);
      uv.push(j / sides, t * 3);
      if (i < rings && j < sides) {
        const k = i * (sides + 1) + j;
        index.push(k, k + 1, k + sides + 1, k + 1, k + sides + 2, k + sides + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

export function lathe(profile: readonly (readonly [number, number])[], segments = 24): THREE.LatheGeometry {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
}

/** River-worn stone: a sphere pushed around by low-frequency noise. */
export function stoneGeometry(seed: number, detail = 2, rough = 0.16): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 2.7 + seed) * Math.cos(v.y * 2.3 - seed * 1.3) + Math.sin(v.z * 3.1 + seed * 2.1) * 0.6;
    v.multiplyScalar(1 + n * rough);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  // Weld the triangle soup so light rolls over the stone instead of catching every facet.
  geo.deleteAttribute("normal");
  geo.deleteAttribute("uv");
  const smooth = mergeVertices(geo, 1e-3);
  geo.dispose();
  const q = smooth.attributes.position;
  const uv = new Float32Array(q.count * 2);
  for (let i = 0; i < q.count; i++) uv.set([q.getX(i) * 0.35 + 0.5, (q.getZ(i) + q.getY(i) * 0.6) * 0.35 + 0.5], i * 2);
  smooth.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  smooth.computeVertexNormals();
  return smooth;
}

export function mapleLeafGeometry(): THREE.BufferGeometry {
  const outline: [number, number][] = [
    [0.025, -0.6], [0.05, -0.28], [0.34, -0.36], [0.27, -0.17], [0.6, 0.06], [0.42, 0.11], [0.47, 0.32], [0.2, 0.19], [0.22, 0.42], [0.1, 0.37], [0, 0.66],
  ];
  // The left half mirrors the right, walking back down to the stem.
  outline.push(...outline.slice(0, -1).reverse().map(([x, y]): [number, number] => [-x, y]));
  const geo = new THREE.ShapeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))));
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, -Math.abs(p.getX(i)) * 0.45 - p.getY(i) * p.getY(i) * 0.2);
  geo.deleteAttribute("uv");
  geo.computeVertexNormals();
  return geo;
}

export function starGeometry(r: number): THREE.BufferGeometry {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * TAU + Math.PI / 2;
    const q = i % 2 ? r * 0.45 : r;
    return new THREE.Vector2(Math.cos(a) * q, Math.sin(a) * q);
  });
  return new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: r * 0.18, bevelEnabled: false });
}

/** Tuft of three leaning blades, unit height. */
export function tuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const index: number[] = [];
  const blade = (ox: number, oz: number, lean: number, h: number, yaw: number) => {
    const base = pos.length / 3;
    const rows = [[0, 0.055], [0.4, 0.046], [0.75, 0.028]] as const;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const put = (x: number, y: number) => pos.push(ox + x * c + lean * y * y * s, y * h, oz - x * s + lean * y * y * c);
    for (const [y, w] of rows) {
      put(-w, y);
      put(w, y);
    }
    put(0, 1);
    index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4, base + 3, base + 5, base + 4, base + 4, base + 5, base + 6);
  };
  blade(0, 0, 0.18, 1, 0);
  blade(0.1, 0.07, -0.24, 0.78, 1.9);
  blade(-0.09, 0.08, 0.3, 0.66, 4.1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setIndex(index);
  return geo;
}

export const pathZ = (x: number): number => 0.75 + Math.sin(x * 0.42 + 0.4) * 1.05;

export function terrainHeight(x: number, z: number): number {
  const r = Math.hypot(x / 1.35, z);
  const rise = THREE.MathUtils.smoothstep(r, 7, 17);
  return rise * (1.1 + Math.sin(x * 0.31 + 1.2) * 0.7 + Math.cos(z * 0.37 + x * 0.12) * 0.6);
}

export function closestPointOnAxis(ray: THREE.Ray, y: number, out: THREE.Vector3): THREE.Vector3 | null {
  if (Math.abs(ray.direction.y) < 1e-4) return null;
  const t = (y - ray.origin.y) / ray.direction.y;
  return t > 0 ? out.copy(ray.origin).addScaledVector(ray.direction, t) : null;
}

export function buildMaterials(u: GroveUniforms, glowTex: THREE.Texture) {
  const stoneTex = createPainterlySurfaceTexture({ base: "#b6a6dc", accentA: "#efe0ff", accentB: "#7f6cb0", seed: 11, strokes: 520 });
  const barkTex = createPainterlySurfaceTexture({ base: "#6d5278", accentA: "#a07d98", accentB: "#3b2852", seed: 23, strokes: 620 });
  const groundTex = createPainterlySurfaceTexture({ base: "#c9c0d8", accentA: "#ffffff", accentB: "#8f7fb4", seed: 5, strokes: 700, repeat: 7 });
  const std = (p: THREE.MeshStandardMaterialParameters, rim = "#8f6bff", k = 0.5) => withRim(new THREE.MeshStandardMaterial(p), rim, k);
  return {
    stone: std({ map: stoneTex, color: new THREE.Color(1.02, 0.96, 1.08), roughness: 0.92 }, "#a58cff", 0.75),
    moss: std({ color: "#6a7a3c", roughness: 1 }, "#c6a24a", 0.35),
    bark: std({ map: barkTex, roughness: 0.95 }, "#b07cff", 0.5),
    ground: new THREE.MeshStandardMaterial({ map: groundTex, vertexColors: true, roughness: 1, envMapIntensity: 0.3 }),
    brass: std({ color: "#e2a04a", metalness: 0.85, roughness: 0.32, envMapIntensity: 2.4 }, "#ffd38a", 0.5),
    silver: new THREE.MeshStandardMaterial({ color: "#eef1ff", metalness: 1, roughness: 0.09, envMapIntensity: 3.2, emissive: "#5f74d8", emissiveIntensity: 0.22 }),
    wood: std({ color: "#6b4030", roughness: 0.85 }, "#c98a6a", 0.35),
    cloak: std({ color: "#2436c4", roughness: 0.78 }, "#6f8cff", 0.75),
    hat: std({ color: "#6a24c8", roughness: 0.72 }, "#c07bff", 0.85),
    gold: std({ color: "#f0a02e", roughness: 0.5, metalness: 0.25, emissive: "#6b3000", emissiveIntensity: 0.5 }, "#ffd38a", 0.4),
    teal: std({ color: "#1f9c9a", roughness: 0.75, side: THREE.DoubleSide }, "#7dffe6", 0.4),
    shadowFace: std({ color: "#2a1745", roughness: 0.9 }, "#7e5cff", 0.4),
    leather: std({ color: "#5a2f2a", roughness: 0.8 }, "#c98a6a", 0.3),
    robe: std({ color: "#3a25a8", roughness: 0.85 }, "#8f7bff", 0.6),
    sack: std({ color: "#a8708e", roughness: 0.95 }, "#ffb0a0", 0.4),
    straw: std({ color: "#d9923e", roughness: 0.95 }, "#ffd38a", 0.4),
    starGlow: new THREE.MeshStandardMaterial({ color: "#fff1d8", emissive: "#ffdca8", emissiveIntensity: 0.75 }),
    orb: createMoonMaterial(u, 0.86),
    bigMoon: createMoonMaterial(u, 1.0),
    lampGlass: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.7, 0.62) }),
    capGlow: withRim(new THREE.MeshStandardMaterial({ color: "#1f8f9c", emissive: "#1aa6ac", emissiveIntensity: 0.6, roughness: 0.45 }), "#a8fff4", 1.1, 2),
    contact: new THREE.MeshBasicMaterial({ map: glowTex, color: "#05020f", transparent: true, opacity: 0.92, depthWrite: false, fog: false }),
    stem: std({ color: "#d7c2ea", roughness: 0.8 }, "#8ffff2", 0.6),
  };
}

export type GroveMaterials = ReturnType<typeof buildMaterials>;

export function addMesh(geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0, shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = shadow;
  parent.add(m);
  return m;
}

/** Soft dark disc over the grass that seats a heavy prop in the meadow. */
export function addContactShadow(parent: THREE.Object3D, mats: GroveMaterials, r: number, x = 0, z = 0): void {
  addMesh(new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2), mats.contact, parent, x, MEADOW_Y - 0.04, z, false).renderOrder = 1;
}

export function createGlowSprite(glowTex: THREE.Texture, color: THREE.ColorRepresentation, size: number, opacity: number): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  s.scale.setScalar(size);
  return s;
}

export function buildPedestal(parent: THREE.Object3D, r: number, h: number, mats: GroveMaterials, rng: () => number): void {
  addContactShadow(parent, mats, r * 3.4);
  addMesh(new THREE.CylinderGeometry(r * 1.24, r * 1.34, 0.14, 24), mats.stone, parent, 0, 0.07, 0);
  addMesh(lathe([[r * 0.98, 0.13], [r * 0.78, 0.2], [r * 0.7, h * 0.62], [r * 0.92, h * 0.86], [r, h], [0.001, h]], 20), mats.stone, parent);
  addMesh(new THREE.TorusGeometry(r * 0.95, 0.028, 8, 32).rotateX(Math.PI / 2), mats.brass, parent, 0, h, 0);
  for (let k = 0; k < 4; k++) {
    const a = rng() * TAU;
    const m = addMesh(stoneGeometry(k * 2.1, 1, 0.25), mats.moss, parent, Math.cos(a) * r * 1.14, 0.13, Math.sin(a) * r * 1.14);
    m.scale.set(0.15, 0.05, 0.12);
  }
}
