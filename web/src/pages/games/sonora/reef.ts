// Everything that lives around the bells: open sea, kelp, coral gardens, the fish school, jellyfish and plankton.

import * as THREE from "three";
import { createGlowParticleTexture, createPainterlySurfaceTexture, createSeededRng } from "../shared3d/studio3d";
import { anemone, brainCoral, displace, fishGeometry, jellyGeometry, kelpFrond, rockSpire, seaFan, stagCoral, terrain, tubeSponge, type Rng } from "./geometry";
import { createCausticBake, createCeilingMaterial, createDomeMaterial, createGodRayMaterial, createStoneMaterial, type WaterUniforms } from "./shaders";
import { createAnemoneMaterial, createBubbleMaterial, createFishMaterial, createJellyMaterial, createKelpMaterial, createPlanktonMaterial } from "./shaders-life";

const FISH = 196;
const KELP_TALL = 760;
const KELP_LOW = 340;
const JELLIES = 9;
const SPARKS = 520;

const damp = THREE.MathUtils.damp;

/** Where the school should gather this frame, and what it should keep clear of. */
export interface SchoolGuide {
  readonly focus: THREE.Vector3;
  /** 0 keeps the wide orbit, 1 swirls tightly around the focus. */
  readonly pull: number;
  readonly swirl: number;
  readonly avoid: readonly (readonly [THREE.Vector3, number])[];
}

/** One tile of moving light web, painted once a frame and sampled by every surface. */
export class CausticMap {
  private readonly target: THREE.WebGLRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  constructor(water: WaterUniforms, software = false) {
    const size = software ? 128 : 512;
    this.target = new THREE.WebGLRenderTarget(size, size, {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      minFilter: software ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter,
      generateMipmaps: !software,
      depthBuffer: false,
      anisotropy: software ? 1 : 4,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), createCausticBake(water));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    water.uCausticMap.value = this.target.texture;
  }

  render(renderer: THREE.WebGLRenderer): void {
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(null);
  }

  dispose(): void {
    this.target.dispose();
    this.quad.geometry.dispose();
    this.quad.material.dispose();
  }
}

export class Reef {
  private readonly scene: THREE.Scene;
  private readonly water: WaterUniforms;
  private readonly software: boolean;
  private readonly fishCount: number;
  private readonly sparkCount: number;
  private readonly textures: THREE.Texture[] = [];
  private readonly kelp: THREE.ShaderMaterial;
  private readonly fish: THREE.InstancedMesh;
  private readonly fishMaterial: THREE.ShaderMaterial;
  private readonly fishPos: Float32Array;
  private readonly fishVel: Float32Array;
  private readonly fishSize: Float32Array;
  /** Flocking force per fish, refreshed for half the school each frame. */
  private readonly fishFlock: Float32Array;
  private readonly jellies: THREE.InstancedMesh;
  private readonly jellySeeds: { r: number; a: number; y: number; s: number; speed: number }[] = [];
  private readonly sparks: THREE.Points;
  private readonly pointMaterials: THREE.ShaderMaterial[] = [];
  private sparkCursor = 0;
  private frame = 0;
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();
  private readonly m1 = new THREE.Matrix4();
  private readonly q1 = new THREE.Quaternion();

  constructor(scene: THREE.Scene, water: WaterUniforms, software = false) {
    this.scene = scene;
    this.water = water;
    this.software = software;
    this.fishCount = software ? 32 : FISH;
    this.sparkCount = software ? 96 : SPARKS;
    this.fishPos = new Float32Array(this.fishCount * 3);
    this.fishVel = new Float32Array(this.fishCount * 3);
    this.fishSize = new Float32Array(this.fishCount);
    this.fishFlock = new Float32Array(this.fishCount * 3);
    const rng = createSeededRng(7741);
    const texSize = software ? 128 : 512;
    const sand = this.keep(createPainterlySurfaceTexture({ base: "#b0a88f", accentA: "#cfc4a4", accentB: "#93917f", size: texSize, seed: 23, strokes: software ? 80 : 700 }));
    const coral = this.keep(createPainterlySurfaceTexture({ base: "#a7a09c", accentA: "#efe0d8", accentB: "#736a72", size: texSize, seed: 37, strokes: software ? 80 : 1200 }));
    this.buildSea(sand);
    this.kelp = createKelpMaterial(water);
    this.buildKelp(rng);
    this.buildReef(coral, rng);
    this.fishMaterial = createFishMaterial(water);
    this.fish = this.buildFish(rng);
    this.jellies = this.buildJellies(rng);
    this.sparks = this.buildSparks(this.keep(createGlowParticleTexture(software ? 32 : 64)));
    this.buildBubbles(rng);
  }

  /** The kelp parts around the hero. */
  partKelp(at: THREE.Vector3): void {
    const push = this.kelp.uniforms["uPush"]?.value;
    if (push instanceof THREE.Vector4) push.set(at.x, at.y, at.z, 2.6);
  }

  /** Pixels per world unit at distance 1, so particles keep their size at any resolution. */
  setPointScale(scale: number): void {
    for (const m of this.pointMaterials) if (m.uniforms["uScale"]) m.uniforms["uScale"].value = scale;
  }

  dispose(): void {
    for (const t of this.textures) t.dispose();
  }

  private get time(): number {
    return this.water.uTime.value;
  }

  burst(at: THREE.Vector3, count: number, speed: number, hue: number): void {
    for (let i = 0; i < count; i++) {
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const s = speed * (0.35 + Math.random() * 0.65);
      this.spark(at.x, at.y, at.z, Math.cos(a) * r * s, Math.abs(u) * s * 0.9, Math.sin(a) * r * s, 1.3 + Math.random() * 1.6, 0.07 + Math.random() * 0.1, hue + (Math.random() - 0.5) * 0.3);
    }
  }

  spark(x: number, y: number, z: number, dx: number, dy: number, dz: number, life: number, size: number, hue: number): void {
    const i = this.sparkCursor;
    this.sparkCursor = (i + 1) % this.sparkCount;
    const g = this.sparks.geometry;
    for (const [name, values] of [["position", [x, y, z]], ["aDrift", [dx, dy, dz]], ["aSpark", [this.time, life, size, hue]]] as const) {
      const attr = g.getAttribute(name);
      if (!(attr instanceof THREE.BufferAttribute)) continue;
      attr.set(values, i * values.length);
      attr.needsUpdate = true;
    }
  }

  updateFish(dt: number, guide: SchoolGuide): void {
    this.frame += 1;
    const pos = this.fishPos;
    const vel = this.fishVel;
    const flock = this.fishFlock;
    const { focus, pull, swirl } = guide;
    const glow = this.fishMaterial.uniforms["uGlow"];
    if (glow) glow.value = damp(Number(glow.value), pull * (0.35 + this.water.uResonance.value), 2.5, dt);
    const lift = Math.sin(this.time * 0.13) * 1.1;

    for (let i = 0; i < this.fishCount; i++) {
      const o = i * 3;
      const x = pos[o]!;
      const y = pos[o + 1]!;
      const z = pos[o + 2]!;
      let vx = vel[o]!;
      let vy = vel[o + 1]!;
      let vz = vel[o + 2]!;
      if (((i + this.frame) & 1) === 0) this.flock(i);
      let fx = flock[o]!, fy = flock[o + 1]!, fz = flock[o + 2]!;
      // Three loose lanes keep the orbit a school rather than a ring.
      const lane = i % 3;
      const homeX = focus.x * pull;
      const homeZ = -5 + (focus.z + 5) * pull;
      const rx = x - homeX;
      const rz = z - homeZ;
      const r = Math.hypot(rx, rz) || 0.001;
      const wantR = (9.2 + lane * 0.9) * (1 - pull) + (swirl + lane * 0.75) * pull;
      const wantY = (6.6 + lift + lane * 0.8) * (1 - pull) + (focus.y + 0.7 + lane * 0.85 + Math.sin(this.time * 0.5 + i * 0.05) * 0.8) * pull;
      const cruise = 2.5 + pull * 1.1;
      const radial = (wantR - r) * 0.85;
      fx += ((-rz / r) * cruise - vx) * 0.9 + (rx / r) * radial;
      fz += ((rx / r) * cruise - vz) * 0.9 + (rz / r) * radial;
      fy += (wantY - y) * 0.75 - vy * 0.5;
      // Give the manta and the lens some room.
      for (const [p, room] of guide.avoid) {
        const dx = x - p.x;
        const dy = y - p.y;
        const dz = z - p.z;
        const d = Math.hypot(dx, dy, dz);
        if (d < room) {
          const s = ((room - d) / (d + 0.1)) * 7;
          fx += dx * s;
          fy += dy * s;
          fz += dz * s;
        }
      }
      if (y < 1.1) fy += (1.1 - y) * 6;
      vx += fx * dt;
      vy += fy * dt;
      vz += fz * dt;
      const speed = Math.hypot(vx, vy, vz) || 0.001;
      const clamped = THREE.MathUtils.clamp(speed, 1.5, 4.4) / speed;
      vx *= clamped;
      vy *= clamped;
      vz *= clamped;
      vel[o] = vx;
      vel[o + 1] = vy;
      vel[o + 2] = vz;
      pos[o] = x + vx * dt;
      pos[o + 1] = y + vy * dt;
      pos[o + 2] = z + vz * dt;

      const s = this.fishSize[i]!;
      const f = this.v2.set(vx, vy, vz).normalize();
      const side = this.v3.set(f.z, 0, -f.x).normalize();
      const ux = f.y * side.z - f.z * side.y;
      const uy = f.z * side.x - f.x * side.z;
      const uz = f.x * side.y - f.y * side.x;
      this.m1.set(side.x * s, ux * s, f.x * s, pos[o], side.y * s, uy * s, f.y * s, pos[o + 1], side.z * s, uz * s, f.z * s, pos[o + 2], 0, 0, 0, 1);
      this.fish.setMatrixAt(i, this.m1);
    }
    this.fish.instanceMatrix.needsUpdate = true;
  }

  updateJellies(): void {
    this.jellySeeds.forEach((j, i) => {
      const a = j.a + Math.sin(this.time * 0.04 * j.speed + i) * 0.3;
      const y = j.y + Math.sin(this.time * 0.21 * j.speed + i * 2) * 1.1;
      this.q1.setFromEuler(new THREE.Euler(Math.sin(this.time * 0.3 + i) * 0.16, i, Math.cos(this.time * 0.26 + i) * 0.16));
      this.m1.compose(this.v1.set(Math.sin(a) * j.r, y, -Math.cos(a) * j.r), this.q1, this.v2.setScalar(j.s));
      this.jellies.setMatrixAt(i, this.m1);
    });
    this.jellies.instanceMatrix.needsUpdate = true;
  }

  /** Separation, alignment and cohesion with every neighbour inside 1.9 units. */
  private flock(i: number): void {
    const pos = this.fishPos;
    const vel = this.fishVel;
    const o = i * 3;
    const x = pos[o]!;
    const y = pos[o + 1]!;
    const z = pos[o + 2]!;
    let sx = 0, sy = 0, sz = 0, ax = 0, ay = 0, az = 0, cx = 0, cy = 0, cz = 0, n = 0;
    for (let k = 0; k < pos.length; k += 3) {
      const dx = pos[k]! - x;
      if (dx > 1.9 || dx < -1.9 || k === o) continue;
      const dy = pos[k + 1]! - y;
      const dz = pos[k + 2]! - z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 3.6) continue;
      n++;
      ax += vel[k]!;
      ay += vel[k + 1]!;
      az += vel[k + 2]!;
      cx += dx;
      cy += dy;
      cz += dz;
      if (d2 < 0.62) {
        const s = 1.1 / (d2 + 0.05);
        sx -= dx * s;
        sy -= dy * s;
        sz -= dz * s;
      }
    }
    if (n) {
      sx += (ax / n - vel[o]!) * 1.25 + (cx / n) * 0.75;
      sy += (ay / n - vel[o + 1]!) * 1.25 + (cy / n) * 0.6;
      sz += (az / n - vel[o + 2]!) * 1.25 + (cz / n) * 0.75;
    }
    this.fishFlock[o] = sx;
    this.fishFlock[o + 1] = sy;
    this.fishFlock[o + 2] = sz;
  }

  private keep<T extends THREE.Texture>(t: T): T {
    this.textures.push(t);
    return t;
  }

  private buildSea(sandTexture: THREE.Texture): void {
    const dome = new THREE.Mesh(
      this.software ? new THREE.SphereGeometry(100, 20, 14) : new THREE.SphereGeometry(100, 48, 32),
      createDomeMaterial(this.water),
    );
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), createCeilingMaterial(this.water));
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 30;

    const segs = this.software ? 32 : 120;
    const floor = new THREE.PlaneGeometry(170, 170, segs, segs);
    floor.rotateX(-Math.PI / 2);
    displace(floor, (p) => {
      p.y = terrain(p.x, p.z);
    });
    floor.computeVertexNormals();
    const sand = new THREE.Mesh(
      floor,
      createStoneMaterial(this.water, { surface: sandTexture, tile: 9, low: "#b3a796", high: "#d8bf98", drift: "#e2c9a0", driftAmount: 0.5, causticStrength: 1.35, sandRipples: true, roughness: 0.94 }),
    );
    sand.receiveShadow = !this.software;

    const shafts = new THREE.InstancedBufferGeometry();
    const strip = new THREE.PlaneGeometry(1, 1, 1, this.software ? 6 : 24);
    shafts.setIndex(strip.getIndex());
    shafts.setAttribute("position", strip.getAttribute("position"));
    shafts.setAttribute("uv", strip.getAttribute("uv"));
    const spots = [-13, -9, 2.4, 0, -6, -2, 1.7, 0.2, 7, -9, 2.8, 0.55, 14, -4, 2, 0.35, 1, -16, 3.6, 0.7, -9, 1, 1.5, 0.85, 19, -15, 3.4, 0.12, -20, -18, 3.8, 0.48, 9, 2, 1.3, 0.92];
    shafts.setAttribute("aShaft", new THREE.InstancedBufferAttribute(new Float32Array(spots), 4));
    const rays = new THREE.Mesh(shafts, createGodRayMaterial(this.water));
    rays.frustumCulled = false;
    rays.renderOrder = 6;
    this.scene.add(dome, ceiling, sand, rays);
  }

  private buildKelp(rng: Rng): void {
    const tallCount = this.software ? 70 : KELP_TALL;
    const lowCount = this.software ? 30 : KELP_LOW;
    const count = tallCount + lowCount;
    const geometry = kelpFrond();
    const fronds = new Float32Array(count * 4);
    const mesh = new THREE.InstancedMesh(geometry, this.kelp, count);
    const groves = Array.from({ length: 34 }, () => {
      const a = (rng() * 2 - 1) * 2.3;
      const r = 17.5 + rng() * 22;
      return { x: Math.sin(a) * r, z: -Math.cos(a) * r, s: 1 + rng() * 2.4 };
    });
    for (let i = 0; i < count; i++) {
      const tall = i < tallCount;
      let x: number;
      let z: number;
      if (tall) {
        const g = groves[i % groves.length]!;
        const a = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * g.s * 1.5;
        x = g.x + Math.cos(a) * r;
        z = g.z + Math.sin(a) * r;
        // Keep the axis to the rose window open.
        if (Math.abs(x) < 9.5 && z < -9) x += Math.sign(x || 1) * 9.5;
      } else {
        const a = rng() * Math.PI * 2;
        const r = 10.4 + rng() ** 1.6 * 13;
        x = Math.cos(a) * r;
        z = Math.sin(a) * r;
      }
      const h = tall ? 4.2 + rng() ** 1.4 * 9.5 : 0.55 + rng() * 1;
      const w = tall ? 0.95 + rng() * 0.85 : 0.8 + rng() * 0.5;
      this.m1.compose(new THREE.Vector3(x, terrain(x, z) - 0.1, z), this.q1.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * 6.28), new THREE.Vector3(w, h, w));
      mesh.setMatrixAt(i, this.m1);
      fronds.set([rng() * 6.28, tall ? 0.7 + rng() * 0.9 : 0.16, rng(), h], i * 4);
    }
    geometry.setAttribute("aFrond", new THREE.InstancedBufferAttribute(fronds, 4));
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  private buildReef(texture: THREE.Texture, rng: Rng): void {
    const tint = (low: string, high: string, drift: string) => createStoneMaterial(this.water, { surface: texture, tile: 1.4, low, high, drift, driftAmount: 0.35, causticStrength: 0.7, roughness: 0.72 });
    const scatter = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number, near: number, far: number, size: [number, number], { back = false, shadow = false } = {}) => {
      const n = this.software ? Math.max(4, Math.round(count * 0.2)) : count;
      const mesh = new THREE.InstancedMesh(geometry, material, n);
      for (let i = 0; i < n; i++) {
        const a = back ? (rng() * 2 - 1) * 2.1 : (rng() * 2 - 1) * 2.75;
        const r = near + rng() * (far - near);
        const x = Math.sin(a) * r;
        const z = -Math.cos(a) * r;
        const s = size[0] + rng() * (size[1] - size[0]);
        // Fans face the dais so their lace reads against the light behind them.
        this.q1.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a + (rng() - 0.5) * 1.1);
        this.m1.compose(new THREE.Vector3(x, terrain(x, z) - 0.06, z), this.q1, new THREE.Vector3(s, s * (0.85 + rng() * 0.35), s));
        mesh.setMatrixAt(i, this.m1);
      }
      mesh.castShadow = !this.software && shadow;
      mesh.receiveShadow = !this.software;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
    };
    scatter(seaFan(rng), tint("#ff5f8f", "#ff9dbb", "#ffc0d0"), 26, 10.6, 19, [0.9, 1.9]);
    scatter(seaFan(rng), tint("#a274ff", "#cfaeff", "#e0ccff"), 20, 10.8, 22, [0.8, 1.7]);
    scatter(stagCoral(rng), tint("#d9643c", "#ffab6b", "#ffe0b0"), 34, 10.2, 21, [0.7, 1.6]);
    scatter(stagCoral(rng), tint("#2f9a94", "#7ee8d0", "#d5fff0"), 24, 10.4, 22, [0.6, 1.4]);
    scatter(tubeSponge(rng), tint("#7a3f9c", "#c77bd9", "#ffb3d9"), 24, 10.3, 20, [0.7, 1.5], { shadow: true });
    scatter(brainCoral(), tint("#a88436", "#e8c871", "#fff0b8"), 22, 10.4, 24, [0.35, 1.05], { shadow: true });
    scatter(rockSpire(), tint("#3d7f8c", "#7fbcbc", "#9fd0b4"), 26, 30, 56, [1.1, 3], { back: true });

    const count = this.software ? 16 : 74;
    const geometry = anemone(rng);
    const tints = new Float32Array(count * 3);
    const mesh = new THREE.InstancedMesh(geometry, createAnemoneMaterial(this.water), count);
    const choices = ["#ff6f91", "#ffa36c", "#5ff0d8", "#d68bff", "#ffd36e"].map((c) => new THREE.Color(c));
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = 9.95 + rng() ** 2 * 7;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const s = 0.75 + rng() * 1.1;
      this.m1.compose(new THREE.Vector3(x, terrain(x, z) - 0.02, z), this.q1.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * 6), new THREE.Vector3(s, s, s));
      mesh.setMatrixAt(i, this.m1);
      (choices[Math.floor(rng() * choices.length)] ?? new THREE.Color()).toArray(tints, i * 3);
    }
    geometry.setAttribute("aTint", new THREE.InstancedBufferAttribute(tints, 3));
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  private buildFish(rng: Rng): THREE.InstancedMesh {
    const count = this.fishCount;
    const geometry = fishGeometry();
    const data = new Float32Array(count * 3);
    const mesh = new THREE.InstancedMesh(geometry, this.fishMaterial, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = 7 + rng() * 4;
      this.fishPos.set([Math.cos(a) * r, 4 + rng() * 4, Math.sin(a) * r - 2], i * 3);
      this.fishVel.set([-Math.sin(a) * 2, 0, Math.cos(a) * 2], i * 3);
      this.fishSize[i] = 0.25 + rng() * 0.18;
      data.set([rng() * 6.28, rng(), 8 + rng() * 5], i * 3);
    }
    geometry.setAttribute("aFish", new THREE.InstancedBufferAttribute(data, 3));
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  private buildJellies(rng: Rng): THREE.InstancedMesh {
    const count = this.software ? 3 : JELLIES;
    const geometry = jellyGeometry(rng);
    const data = new Float32Array(count * 3);
    const mesh = new THREE.InstancedMesh(geometry, createJellyMaterial(this.water), count);
    for (let i = 0; i < count; i++) {
      this.jellySeeds.push({ r: 9.5 + rng() * 9, a: -1.6 + (i / Math.max(1, count - 1)) * 3.2, y: 6 + rng() * 6.5, s: 0.55 + rng() * 0.75, speed: 0.6 + rng() * 0.5 });
      data.set([rng() * 6.28, i % 3 === 1 ? 0.85 : rng() * 0.25, 1.1 + rng() * 0.5], i * 3);
    }
    geometry.setAttribute("aJelly", new THREE.InstancedBufferAttribute(data, 3));
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    this.scene.add(mesh);
    return mesh;
  }

  private buildSparks(glow: THREE.Texture): THREE.Points {
    const count = this.sparkCount;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aDrift", new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSpark", new THREE.BufferAttribute(new Float32Array(count * 4).fill(-100), 4).setUsage(THREE.DynamicDrawUsage));
    const material = createPlanktonMaterial(this.water, glow);
    this.pointMaterials.push(material);
    const points = new THREE.Points(g, material);
    points.frustumCulled = false;
    points.renderOrder = 8;
    this.scene.add(points);
    return points;
  }

  private buildBubbles(rng: Rng): void {
    const vents: [number, number][] = [[-6.8, -6.6], [8.8, -4.4], [-10.4, 1.4], [3.4, -11], [11.6, 2.4], [-3.2, -15], [6.4, 8.6]];
    const make = (count: number, at: (i: number) => [number, number, number], seed: () => [number, number, number, number], top: number) => {
      const g = new THREE.BufferGeometry();
      const pos = new Float32Array(count * 3);
      const seeds = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        pos.set(at(i), i * 3);
        seeds.set(seed(), i * 4);
      }
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
      const material = createBubbleMaterial(this.water);
      const top_ = material.uniforms["uTop"];
      if (top_) top_.value = top;
      this.pointMaterials.push(material);
      const points = new THREE.Points(g, material);
      points.frustumCulled = false;
      points.renderOrder = 7;
      this.scene.add(points);
    };
    make(
      vents.length * (this.software ? 8 : 34),
      (i) => {
        const [x, z] = vents[i % vents.length] ?? [0, 0];
        return [x + (rng() - 0.5) * 0.5, terrain(x, z), z + (rng() - 0.5) * 0.5];
      },
      () => [rng(), 0.045 + rng() * 0.05, 0.05 + rng() ** 3 * 0.2, 0.08 + rng() * 0.2],
      25,
    );
    // Marine snow: near-still motes that give the open water its depth.
    make(this.software ? 90 : 520, () => [(rng() - 0.5) * 44, rng() * 14, (rng() - 0.5) * 40 - 3], () => [rng(), 0.006 + rng() * 0.01, 0.018 + rng() * 0.03, 0.3 + rng() * 0.5], 6);
  }
}
