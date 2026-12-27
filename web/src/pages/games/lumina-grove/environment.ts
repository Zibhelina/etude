// Procedural clearing environment for Lumina Grove: sky, terrain, grass, path, trees, ruins, scarecrow, and atmosphere.

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  TAU,
  addContactShadow,
  addMesh,
  createGlowSprite,
  lathe,
  mapleLeafGeometry,
  pathZ,
  starGeometry,
  stoneGeometry,
  taperedTube,
  terrainHeight,
  tuftGeometry,
  type GroveMaterials,
} from "./geometry";
import {
  createFallingLeafMaterial,
  createFireflyMaterial,
  createGodRayMaterial,
  createGrassMaterial,
  createLeafMaterial,
  createSkyMaterial,
  withRim,
  type GroveUniforms,
} from "./shaders";

export interface PerimeterItem {
  group: THREE.Object3D;
  x: number;
  z: number;
}

export interface EnvironmentContext {
  scene: THREE.Scene;
  backdrop: THREE.Group;
  u: GroveUniforms;
  mats: GroveMaterials;
  glowTex: THREE.Texture;
  pixelScale: { value: number };
  rng: () => number;
  phone: boolean;
  software?: boolean;
}

export interface EnvironmentResult {
  perimeter: PerimeterItem[];
  swayers: THREE.Object3D[];
}

export function buildEnvironment(ctx: EnvironmentContext): EnvironmentResult {
  const perimeter: PerimeterItem[] = [];
  const swayers: THREE.Object3D[] = [];

  buildSkyAndGround(ctx);
  buildGrass(ctx);
  buildPath(ctx);
  buildTrees(ctx, perimeter, swayers);
  buildLandmarks(ctx, perimeter);
  buildAtmosphere(ctx);

  return { perimeter, swayers };
}

function buildSkyAndGround(ctx: EnvironmentContext): void {
  const sky = addMesh(new THREE.SphereGeometry(90, 32, 20), createSkyMaterial(ctx.u), ctx.scene, 0, 0, 0, false);
  sky.frustumCulled = false;
  sky.renderOrder = -10;

  const segs = ctx.software ? 48 : 210;
  const geo = new THREE.PlaneGeometry(84, 84, segs, segs).rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const violet = new THREE.Color("#1b0f35");
  const plum = new THREE.Color("#2e154c");
  const path = new THREE.Color("#8f7fc0");
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    p.setY(i, terrainHeight(x, z) + Math.sin(x * 2.1) * Math.cos(z * 1.7) * 0.02 - 0.02);
    const n = Math.sin(x * 0.7 + 1) * Math.cos(z * 0.9) * 0.5 + 0.5;
    c.copy(violet).lerp(plum, n);
    const d = Math.abs(z - pathZ(x));
    if (Math.abs(x) < 13) c.lerp(path, 1 - THREE.MathUtils.smoothstep(d, 0.45, 0.95));
    c.toArray(colors, i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  addMesh(geo, ctx.mats.ground, ctx.scene).castShadow = false;
}

function buildGrass(ctx: EnvironmentContext): void {
  const { rng } = ctx;
  const count = ctx.software ? 600 : ctx.phone ? 7000 : 12000;
  const geo = tuftGeometry();
  const blade = new Float32Array(count * 4);
  const root = new Float32Array(count * 3);
  const tip = new Float32Array(count * 3);
  const mesh = new THREE.InstancedMesh(geo, createGrassMaterial(ctx.u), count);
  const m = new THREE.Matrix4();
  const roots = [new THREE.Color("#1b0f35"), new THREE.Color("#25113f"), new THREE.Color("#170f38")];
  const cool = [new THREE.Color("#4a2a78"), new THREE.Color("#5a2c74"), new THREE.Color("#3b2a7c")];
  const embers = [new THREE.Color("#a83a5c"), new THREE.Color("#d2603a"), new THREE.Color("#e29a4c")];
  // Warm tips gather under the hanging lanterns and stay rare everywhere else.
  const lanterns = [[3.6, -5.6], [5.4, -4.4], [7.8, -4.6], [-7, -6.4], [-10.2, 3.6], [10.2, 3.6], [-10.4, -3]] as const;
  const c = new THREE.Color();
  for (let i = 0; i < count; ) {
    const inner = rng() < 0.62;
    const x = (rng() * 2 - 1) * (inner ? 8.4 : 17);
    const z = (rng() * 2 - 1) * (inner ? 5.8 : 13);
    const onPath = Math.abs(z - pathZ(x)) < 0.72 + rng() * 0.3;
    if (onPath && Math.abs(x) < 13) continue;
    const verge = THREE.MathUtils.smoothstep(Math.abs(z - pathZ(x)), 0.8, 1.9);
    if (rng() > 0.4 + verge * 0.6) continue;
    const edge = THREE.MathUtils.smoothstep(Math.hypot(x / 8, z / 5.2), 0.75, 1.25);
    const patch = Math.sin(x * 0.55 + 0.7) * Math.cos(z * 0.8 - 0.4) * 0.5 + 0.5;
    blade[i * 4] = rng() * TAU;
    blade[i * 4 + 1] = (0.2 + rng() * 0.15) * (0.72 + verge * 0.28) * (1 + edge * 1.7);
    blade[i * 4 + 2] = 0.85 + rng() * 0.5 + edge * 0.5;
    blade[i * 4 + 3] = rng();
    roots[Math.floor(rng() * 3)].toArray(root, i * 3);
    const near = lanterns.reduce((m, [lx, lz]) => Math.max(m, 1 - Math.hypot(x - lx, z - lz) / 3.4), 0);
    const warm = near * 0.7 + patch * 0.12 + rng() * 0.42;
    c.copy(warm > 0.5 ? embers[Math.min(2, Math.floor(rng() * 1.6 + near * 1.4))] : cool[Math.floor(rng() * 3)]);
    c.multiplyScalar(0.8 + rng() * 0.35).toArray(tip, i * 3);
    mesh.setMatrixAt(i, m.makeTranslation(x, terrainHeight(x, z) - 0.03, z));
    i++;
  }
  geo.setAttribute("aBlade", new THREE.InstancedBufferAttribute(blade, 4));
  geo.setAttribute("aRoot", new THREE.InstancedBufferAttribute(root, 3));
  geo.setAttribute("aTip", new THREE.InstancedBufferAttribute(tip, 3));
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  ctx.scene.add(mesh);
}

function addStones(
  ctx: EnvironmentContext,
  spots: readonly { x: number; y: number; z: number; sx: number; sy: number; sz: number }[],
  seed: number,
  tone: readonly string[],
): void {
  const { rng } = ctx;
  const mesh = new THREE.InstancedMesh(stoneGeometry(seed), ctx.mats.stone, spots.length);
  const q = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  spots.forEach((s, i) => {
    q.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.16, rng() * TAU, (rng() - 0.5) * 0.16));
    mesh.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, s.y, s.z), q, new THREE.Vector3(s.sx, s.sy, s.sz)));
    mesh.setColorAt(i, c.set(tone[Math.floor(rng() * tone.length)]).multiplyScalar(0.85 + rng() * 0.3));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  ctx.scene.add(mesh);
}

function buildPath(ctx: EnvironmentContext): void {
  const { rng } = ctx;
  const cobbles: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [];
  for (let x = -12; x < 12; x += 0.4) {
    for (let k = -1; k <= 1; k++) {
      if (rng() < 0.1) continue;
      const r = 0.17 + rng() * 0.09;
      const px = x + (rng() - 0.5) * 0.16 + (k % 2) * 0.12;
      const pz = pathZ(px) + k * 0.44 + (rng() - 0.5) * 0.12;
      cobbles.push({ x: px, y: terrainHeight(px, pz) + 0.02, z: pz, sx: r * 1.12, sy: 0.075 + rng() * 0.035, sz: r });
    }
  }
  addStones(ctx, cobbles, 3, ["#e6d6ff", "#c8b2f0", "#f4d8dc", "#b7a2e0"]);

  // Low boundary wall of rounded stones, broken here and there.
  const wall: typeof cobbles = [];
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * TAU;
    const x = Math.cos(a) * 8.7;
    const z = Math.sin(a) * 6.1;
    if (Math.sin(i * 0.7) > 0.72 || Math.abs(z - pathZ(x)) < 1.3) continue;
    const s = 0.3 + rng() * 0.13;
    wall.push({ x, y: terrainHeight(x, z) + s * 0.4, z, sx: s * 1.2, sy: s * 0.85, sz: s });
    if (rng() > 0.62) wall.push({ x: x + 0.1, y: terrainHeight(x, z) + s * 1.25, z, sx: s * 0.8, sy: s * 0.6, sz: s * 0.7 });
  }
  addStones(ctx, wall, 8, ["#b59af0", "#8f78d8", "#d3a6d8"]);
}

function hangOrb(ctx: EnvironmentContext, swayers: THREE.Object3D[], parent: THREE.Object3D, x: number, y: number, z: number, r: number): void {
  const pivot = new THREE.Group();
  pivot.position.set(x, y + 1.5, z);
  pivot.userData.sway = ctx.rng() * TAU;
  addMesh(new THREE.CylinderGeometry(0.012, 0.012, 1.5, 4), ctx.mats.wood, pivot, 0, -0.75, 0, false);
  addMesh(new THREE.SphereGeometry(r, 24, 18), ctx.mats.orb, pivot, 0, -1.5 - r * 0.8, 0, false);
  addMesh(new THREE.CylinderGeometry(r * 0.3, r * 0.42, r * 0.3, 8), ctx.mats.brass, pivot, 0, -1.5 + r * 0.14, 0, false);
  const g = createGlowSprite(ctx.glowTex, "#ff8a4a", r * 5, 0.2);
  g.position.y = -1.5 - r * 0.8;
  pivot.add(g);
  swayers.push(pivot);
  parent.add(pivot);
}

function buildTrees(ctx: EnvironmentContext, perimeter: PerimeterItem[], swayers: THREE.Object3D[]): void {
  interface Cluster {
    c: THREE.Vector3;
    r: THREE.Vector3;
    leaves: number;
  }
  const { rng, mats, scene } = ctx;
  const heavy = ctx.software ? 0.12 : ctx.phone ? 0.6 : 1;
  const palettes = [
    ["#ff3b1f", "#e01f2e", "#ff6a22", "#c4143c"],
    ["#ff7a1e", "#ff4a1c", "#ffa733", "#e8302a"],
    ["#e0204e", "#b3154f", "#ff4433", "#8f1660"],
    ["#ffb23a", "#ff8a24", "#ff5a1f", "#ffd05c"],
  ];
  const leafGeoBase = mapleLeafGeometry();
  const leafMat = createLeafMaterial(ctx.u);
  const heartMats = ["#6a1230", "#7c2a14", "#5a0f3c", "#8a4414"].map((c) => withRim(new THREE.MeshStandardMaterial({ color: c, roughness: 1 }), "#ff5a3a", 0.3));

  const plant = (x: number, z: number, h: number, spread: number, palette: number, leafScale: number, density: number, shape: "tree" | "giant") => {
    const group = new THREE.Group();
    group.position.set(x, terrainHeight(x, z) - 0.1, z);
    const lean = (rng() - 0.5) * 0.9;
    const V = (a: number, b: number, c: number) => new THREE.Vector3(a, b, c);
    const clusters: Cluster[] = [];
    const girth = shape === "giant" ? 0.62 : 0.2 + h * 0.028;
    const top = V(lean * 0.8, h * 0.72, lean * 0.3);
    addMesh(taperedTube([V(0, 0, 0), V(lean * 0.35, h * 0.25, 0.1), V(lean * 0.2, h * 0.5, -0.1), top], girth, girth * 0.42, 9, 14, 0.07), mats.bark, group);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU + rng();
      addMesh(taperedTube([V(Math.cos(a) * girth * 0.3, 0.5, Math.sin(a) * girth * 0.3), V(Math.cos(a) * girth * 1.2, 0.16, Math.sin(a) * girth * 1.2), V(Math.cos(a) * girth * 2.4, -0.08, Math.sin(a) * girth * 2.4)], girth * 0.42, 0.04, 6, 6), mats.bark, group);
    }
    const limbs = shape === "giant" ? 7 : 4;
    for (let k = 0; k < limbs; k++) {
      const a = (k / limbs) * TAU + rng() * 0.7;
      const len = spread * (0.62 + rng() * 0.35);
      const y0 = h * (0.42 + rng() * 0.22);
      const end = V(top.x + Math.cos(a) * len, h * (0.72 + rng() * 0.18), top.z + Math.sin(a) * len);
      addMesh(taperedTube([V(lean * 0.25, y0, 0), V(Math.cos(a) * len * 0.4, y0 + h * 0.16, Math.sin(a) * len * 0.4), end], girth * 0.4, 0.05, 6, 9), mats.bark, group);
      clusters.push({ c: end.clone().add(V(0, 0.2, 0)), r: V(spread * 0.52, spread * 0.36, spread * 0.52), leaves: Math.round(density * heavy) });
    }
    clusters.push({ c: top.clone().add(V(0, h * 0.24, 0)), r: V(spread * 0.72, spread * 0.5, spread * 0.72), leaves: Math.round(density * 1.6 * heavy) });

    const total = clusters.reduce((s, c) => s + c.leaves, 0);
    const geo = leafGeoBase.clone();
    const n = new Float32Array(total * 3);
    const tint = new Float32Array(total * 3);
    const phase = new Float32Array(total);
    const mesh = new THREE.InstancedMesh(geo, leafMat, total);
    const dir = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const twist = new THREE.Quaternion();
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    let i = 0;
    for (const cl of clusters) {
      const heart = addMesh(stoneGeometry(rng() * 9, 1, 0.2), heartMats[palette], group, cl.c.x, cl.c.y, cl.c.z);
      heart.scale.copy(cl.r).multiplyScalar(0.74);
      heart.receiveShadow = false;
      for (let k = 0; k < cl.leaves; k++, i++) {
        const y = rng() * 1.75 - 0.75;
        const a = rng() * TAU;
        const rr = Math.sqrt(Math.max(0, 1 - Math.min(1, y * y)));
        dir.set(Math.cos(a) * rr, y, Math.sin(a) * rr).normalize();
        const shell = 0.78 + rng() * 0.34;
        const pos = new THREE.Vector3(cl.c.x + dir.x * cl.r.x * shell, cl.c.y + dir.y * cl.r.y * shell, cl.c.z + dir.z * cl.r.z * shell);
        q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
        twist.setFromEuler(new THREE.Euler((rng() - 0.5) * 1.5, (rng() - 0.5) * 1.5, rng() * TAU));
        const s = leafScale * (0.7 + rng() * 0.6);
        mesh.setMatrixAt(i, m.compose(pos, q.multiply(twist), new THREE.Vector3(s, s, s)));
        // Blend the lobe normal with the whole crown so lighting reads as one painterly mass.
        dir.multiplyScalar(0.7).add(pos.clone().sub(top).setY(pos.y - h * 0.62).normalize().multiplyScalar(0.5)).normalize().toArray(n, i * 3);
        col.set(palettes[palette][Math.floor(rng() * 4)]).multiplyScalar(0.8 + rng() * 0.4).toArray(tint, i * 3);
        phase[i] = rng();
      }
    }
    geo.setAttribute("aCanopyN", new THREE.InstancedBufferAttribute(n, 3));
    geo.setAttribute("aTint", new THREE.InstancedBufferAttribute(tint, 3));
    geo.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phase, 1));
    mesh.castShadow = shape === "giant";
    mesh.frustumCulled = false;
    group.add(mesh);
    scene.add(group);
    perimeter.push({ group, x, z });
    return group;
  };

  const giant = plant(6.4, -7.2, 6.3, 3.6, 0, 0.6, 210, "giant");
  // Moon-lanterns hang from the giant's limbs.
  const hung: [number, number, number, number][] = [[-3.1, 3.5, 1.3, 0.34], [-2.2, 2.9, 2.3, 0.26], [-0.9, 3.2, 3.1, 0.3], [1.2, 3.4, 2.8, 0.24], [-3.9, 4.3, 0.1, 0.24]];
  for (const [x, y, z, r] of hung) hangOrb(ctx, swayers, giant, x, y, z, r);
  const ladder = new THREE.Group();
  for (const s of [-1, 1]) addMesh(new THREE.CylinderGeometry(0.045, 0.05, 3.9, 6), mats.straw, ladder, s * 0.27, 1.9, 0);
  for (let k = 0; k < 8; k++) addMesh(new THREE.CylinderGeometry(0.035, 0.035, 0.54, 5).rotateZ(Math.PI / 2), mats.straw, ladder, 0, 0.35 + k * 0.45, 0);
  ladder.position.set(-0.5, 0, 1.75);
  ladder.rotation.x = -0.3;
  giant.add(ladder);

  const ringTrees: [number, number, number, number, number][] = [
    [-8.8, -7, 4.7, 2.5, 1], [-4.2, -10, 5.2, 2.8, 2], [0.9, -9.8, 4.6, 2.6, 3], [11.8, -3.4, 5, 2.5, 2], [12, 3.2, 6, 2.6, 1],
    [-12.2, -3.4, 6.4, 2.6, 0], [-12, 3.4, 5.8, 2.5, 3], [10.4, 8.4, 6, 2.6, 0], [-9.4, 8.8, 6, 2.5, 2], [2.4, 10.6, 6, 2.6, 1], [13.8, -9.4, 7.4, 3, 1], [-13.6, -10, 7.4, 3, 0],
  ];
  for (const [x, z, h, s, pal] of ringTrees) {
    const g = plant(x, z, h, s, pal, 0.52, 88, "tree");
    if (pal !== 2) hangOrb(ctx, swayers, g, s * 0.75 * Math.sign(-x || 1), h * 0.46, 0.6, 0.2 + rng() * 0.09);
  }
  leafGeoBase.dispose();

  // Far woods: soft silhouettes that dissolve into the fog.
  const far = new THREE.InstancedMesh(stoneGeometry(4, 2, 0.2), withRim(new THREE.MeshStandardMaterial({ color: "#8c2a5c", roughness: 1 }), "#ff6a5a", 0.35), 110);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.34, 1, 6), mats.bark, 55);
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  const tones = ["#a8305a", "#d0492e", "#6a2a86", "#e0702a"];
  for (let i = 0; i < 55; i++) {
    const a = (i / 55) * TAU + rng() * 0.08;
    const r = 17 + rng() * 13;
    const x = Math.cos(a) * r * 1.15;
    const z = Math.sin(a) * r;
    const h = 5 + rng() * 4;
    const y = terrainHeight(x, z);
    trunks.setMatrixAt(i, m.makeScale(1, h, 1).setPosition(x, y + h * 0.5, z));
    for (let k = 0; k < 2; k++) {
      const s = 1.7 + rng() * 1.3;
      far.setMatrixAt(i * 2 + k, m.makeScale(s * 1.2, s * 0.85, s * 1.2).setPosition(x + (k - 0.5) * 2, y + h + k * 0.9 - 0.4, z + (rng() - 0.5) * 1.6));
      far.setColorAt(i * 2 + k, c.set(tones[Math.floor(rng() * 4)]));
    }
  }
  scene.add(far, trunks);
}

function buildLandmarks(ctx: EnvironmentContext, perimeter: PerimeterItem[]): void {
  const { rng, mats, scene } = ctx;
  // Broken arch and pillars around the rim.
  const ruin = (x: number, z: number, h: number, yaw: number) => {
    const g = new THREE.Group();
    g.position.set(x, terrainHeight(x, z), z);
    g.rotation.y = yaw;
    addContactShadow(g, mats, 1.35);
    addMesh(new RoundedBoxGeometry(0.9, 0.3, 0.9, 3, 0.08), mats.stone, g, 0, 0.12, 0);
    const n = Math.round(h / 0.52);
    for (let k = 0; k < n; k++) {
      const b = addMesh(new RoundedBoxGeometry(0.62 - k * 0.015, 0.5, 0.6 - k * 0.015, 3, 0.09), mats.stone, g, (rng() - 0.5) * 0.06, 0.5 + k * 0.51, (rng() - 0.5) * 0.06);
      b.rotation.y = (rng() - 0.5) * 0.2;
      if (k === n - 1) b.rotation.z = 0.14;
    }
    const cap = addMesh(stoneGeometry(rng() * 8, 2, 0.12), mats.moss, g, 0.02, 0.5 + n * 0.51 - 0.22, 0);
    cap.scale.set(0.34, 0.1, 0.33);
    scene.add(g);
    perimeter.push({ group: g, x, z });
    return g;
  };
  const left = ruin(-4.3, -6.1, 2.7, 0.1);
  ruin(-2.1, -6.3, 2.7, -0.1);
  for (let k = 0; k < 6; k++) {
    const a = Math.PI * (0.94 - k * 0.176);
    const s = addMesh(new RoundedBoxGeometry(0.62, 0.46, 0.56, 3, 0.08), mats.stone, left, 1.1 + Math.cos(a) * 1.14, 3.05 + Math.sin(a) * 0.86, -0.1);
    s.rotation.z = a - Math.PI / 2;
  }
  ruin(8.7, 0.2, 1.6, 0.4);
  ruin(-8.6, -2.6, 2.1, 0.2);
  ruin(3, 6.3, 1.1, 0.7);

  buildScarecrow(ctx);

  // Bioluminescent mushrooms in little families beside the path.
  const spots: { x: number; z: number; s: number }[] = [];
  for (let k = 0; k < 15; k++) {
    const x = -8.6 + k * 1.22;
    const z = pathZ(x) + (k % 2 ? 1 : -1) * (1.02 + rng() * 0.25);
    for (let j = 0; j < 3; j++) spots.push({ x: x + (rng() - 0.5) * 0.5, z: z + (rng() - 0.5) * 0.4, s: 1 + rng() * 0.9 });
  }
  const stems = new THREE.InstancedMesh(lathe([[0.05, 0], [0.036, 0.12], [0.032, 0.26]], 8), mats.stem, spots.length);
  const caps = new THREE.InstancedMesh(lathe([[0.001, 0.2], [0.1, 0.19], [0.15, 0.2], [0.14, 0.25], [0.09, 0.32], [0.001, 0.35]], 14), mats.capGlow, spots.length);
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  spots.forEach((s, i) => {
    m.makeScale(s.s, s.s, s.s).setPosition(s.x, terrainHeight(s.x, s.z), s.z);
    stems.setMatrixAt(i, m);
    caps.setMatrixAt(i, m);
    caps.setColorAt(i, c.set(["#ffffff", "#c9b8ff", "#8ffff0"][i % 3]));
  });
  scene.add(stems, caps);
}

function buildScarecrow(ctx: EnvironmentContext): void {
  const { mats, scene } = ctx;
  const g = new THREE.Group();
  g.position.set(7.5, terrainHeight(7.5, -3.2), -3.2);
  g.rotation.y = -0.55;
  g.scale.setScalar(1.08);
  addMesh(new THREE.CylinderGeometry(0.05, 0.065, 2.4, 7), mats.wood, g, 0, 1.1, 0);
  addMesh(new THREE.CylinderGeometry(0.04, 0.04, 1.9, 7).rotateZ(Math.PI / 2), mats.wood, g, 0, 1.86, 0);
  addMesh(lathe([[0.42, 0.86], [0.45, 0.9], [0.38, 1.2], [0.27, 1.6], [0.2, 1.94], [0.08, 2.02]], 18), mats.robe, g);
  for (const s of [-1, 1]) {
    addMesh(taperedTube([new THREE.Vector3(s * 0.1, 1.86, 0), new THREE.Vector3(s * 0.45, 1.88, 0), new THREE.Vector3(s * 0.8, 1.84, 0)], 0.13, 0.17, 10, 6), mats.robe, g);
    for (let k = 0; k < 7; k++) {
      const straw = addMesh(new THREE.ConeGeometry(0.022, 0.3, 4), mats.straw, g, s * 0.94, 1.85 + (k - 3) * 0.02, (k % 3) * 0.03 - 0.03);
      straw.rotation.z = -s * (Math.PI / 2 + (k - 3) * 0.17);
    }
  }
  const head = addMesh(stoneGeometry(2, 3, 0.03), mats.sack, g, 0, 2.24, 0.02);
  head.scale.set(0.24, 0.25, 0.23);
  for (const s of [-1, 1]) addMesh(new THREE.SphereGeometry(0.03, 10, 8), mats.shadowFace, g, s * 0.085, 2.28, 0.235);
  addMesh(new THREE.TorusGeometry(0.1, 0.014, 6, 14, Math.PI * 0.8).rotateZ(Math.PI * 1.1), mats.shadowFace, g, 0, 2.22, 0.235);
  const hat = new THREE.Group();
  hat.position.y = 2.41;
  hat.rotation.z = -0.1;
  addMesh(lathe([[0.001, 0.03], [0.44, 0], [0.45, 0.03], [0.24, 0.07], [0.001, 0.08]], 20), mats.hat, hat);
  addMesh(taperedTube([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.3, 0), new THREE.Vector3(0.05, 0.55, 0), new THREE.Vector3(0.17, 0.72, 0)], 0.24, 0.02, 14, 12), mats.hat, hat);
  const star = (parent: THREE.Object3D, x: number, y: number, z: number, r: number) => {
    const s = addMesh(starGeometry(r), mats.starGlow, parent, x, y, z, false);
    s.rotation.set(-0.12, x * 1.2, x * 3);
  };
  star(hat, 0, 0.24, 0.17, 0.075);
  ([[0, 1.62, 0.27, 0.075], [-0.15, 1.4, 0.3, 0.055], [0.17, 1.3, 0.31, 0.065], [-0.05, 1.12, 0.39, 0.06], [-0.24, 1.0, 0.34, 0.06], [0.26, 0.98, 0.34, 0.05], [0.55, 1.88, 0.16, 0.06], [-0.55, 1.88, 0.16, 0.06]] as const).forEach(([x, y, z, r]) => star(g, x, y, z, r));
  g.add(hat);
  scene.add(g);
}

function buildAtmosphere(ctx: EnvironmentContext): void {
  const { rng, mats, u, backdrop, scene, glowTex, pixelScale } = ctx;
  // Giant moon-orb and shafts turn with the camera so every layout keeps them in the frame.
  addMesh(new THREE.SphereGeometry(1.25, 48, 32), mats.bigMoon, backdrop, 0.7, 4.15, -8.4, false);
  const halo = createGlowSprite(glowTex, "#ff9f6a", 6.5, 0.42);
  halo.position.set(0.7, 4.15, -8.5);
  backdrop.add(halo);
  const shaft = createGodRayMaterial(u, "#c79bff", 0.17);
  const warm = createGodRayMaterial(u, "#ffb78a", 0.13);
  for (let i = 0; i < 7; i++) {
    const p = addMesh(new THREE.PlaneGeometry(1.5 + rng() * 1.3, 13), i % 2 ? shaft : warm, backdrop, -7 + i * 2.3, 4.6, -6.5 + (i % 3) * 2.1, false);
    p.rotation.z = 0.5;
    p.renderOrder = 3;
  }

  const leafCount = ctx.software ? 40 : 170;
  const leafGeo = mapleLeafGeometry();
  const seeds = new Float32Array(leafCount * 4);
  const tint = new Float32Array(leafCount * 3);
  const c = new THREE.Color();
  for (let i = 0; i < leafCount; i++) {
    seeds.set([(rng() * 2 - 1) * 11 - 1.5, (rng() * 2 - 1) * 8 - 0.5, rng(), rng()], i * 4);
    c.set(["#ff5a26", "#e6263a", "#ffa23a", "#ff7ab0"][i % 4]).toArray(tint, i * 3);
  }
  leafGeo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
  leafGeo.setAttribute("aTint", new THREE.InstancedBufferAttribute(tint, 3));
  const leaves = new THREE.InstancedMesh(leafGeo, createFallingLeafMaterial(u), leafCount);
  leaves.frustumCulled = false;
  scene.add(leaves);

  const flies = ctx.software ? 60 : 280;
  const pos = new Float32Array(flies * 3);
  const fs = new Float32Array(flies * 4);
  for (let i = 0; i < flies; i++) {
    pos.set([(rng() * 2 - 1) * 12, 0.35 + rng() ** 1.6 * 4.6, (rng() * 2 - 1) * 9 - 1], i * 3);
    fs.set([rng(), rng(), rng(), rng()], i * 4);
  }
  const flyGeo = new THREE.BufferGeometry();
  flyGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  flyGeo.setAttribute("aSeed", new THREE.BufferAttribute(fs, 4));
  const points = new THREE.Points(flyGeo, createFireflyMaterial(u, glowTex, pixelScale));
  points.frustumCulled = false;
  points.renderOrder = 6;
  scene.add(points);
}
