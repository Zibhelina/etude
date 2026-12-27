// The Three.js side of Aether Drift: scene assembly, rings, sparks, camera, hero framing, and render loop state.
// All geometry is placed from the data in flight.ts, so what you see is what the physics flies through.

import * as THREE from "three";
import {
  createGlowParticleTexture,
  createPainterlySurfaceTexture,
  createSeededRng,
  createStudioPipeline,
  createStylizedEnvMap,
  type StudioContext,
} from "../shared3d/studio3d";
import { ARCHIPELAGO_WIND, clamp, createGlider, sampleWind, vec, type Course, type GliderState, type Vec3 } from "./flight";
import { SUN_DIRECTION, createSkyMaterial, type TimeUniform } from "./shaders";
import { createRingGlowMaterial, createShockwaveMaterial, createSpriteMaterial, createTrailMaterial } from "./shaders-fx";
import { buildIslands, buildStonework, type KeepOut, type MillRotor } from "./world-archipelago";
import { PALETTE, Pieces, TAU, color, createLinenTexture, createNoiseTexture, damp, place, v3 } from "./world-geometry";
import { GliderModel, type FrameInput } from "./world-glider";
import {
  buildBirds,
  buildCloudSea,
  buildMotes,
  buildPlants,
  buildPuffs,
  buildThermals,
  buildWater,
  buildWind,
  sortPuffs,
  type BirdFlock,
  type PuffField,
} from "./world-nature";

export type { FrameInput } from "./world-glider";

/** `title` trails the glider and keeps it above the title set along the bottom of the screen. */
export type CameraMode = "chase" | "cinematic" | "title";

export interface WorldOptions {
  width: number;
  height: number;
  /** Phones and tablets: fewer instances, cheaper cloud shading, smaller shadows. */
  light: boolean;
  reducedMotion: boolean;
}

// ---------------------------------------------------------------------------
// Rings & Sparks
// ---------------------------------------------------------------------------

interface RingView {
  group: THREE.Group;
  outer: THREE.Mesh;
  inner: THREE.Mesh;
  /** Translucent antique gold, worn until the ring is next. */
  metal: THREE.MeshStandardMaterial;
  glow: THREE.Mesh;
  glowMaterial: THREE.ShaderMaterial;
  center: THREE.Vector3;
  radius: number;
  /** 0 waiting, 1 next in line, 2 done. */
  state: 0 | 1 | 2;
  /** Places after the next ring. */
  rank: number;
  level: number;
  spin: number;
}

function ringGeometries(): { outer: THREE.BufferGeometry; inner: THREE.BufferGeometry; glow: THREE.BufferGeometry } {
  const outer = new Pieces();
  const inner = new Pieces();
  outer.add(new THREE.TorusGeometry(1.06, 0.034, 12, 96), null, PALETTE.brass);
  outer.add(new THREE.TorusGeometry(1.13, 0.011, 8, 96), null, PALETTE.brass);
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * TAU;
    outer.add(new THREE.SphereGeometry(k % 3 ? 0.02 : 0.036, 8, 6), place(Math.cos(a) * 1.125, Math.sin(a) * 1.125, 0), PALETTE.brass);
  }
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU;
    // Finials alternate between a leaf and a turquoise stone.
    outer.add(new THREE.ConeGeometry(0.036, k % 2 ? 0.14 : 0.22, 4), place(Math.cos(a) * 1.21, Math.sin(a) * 1.21, 0, 0, 0, a - Math.PI / 2, 1, 1, 0.4), PALETTE.brass);
    if (k % 2 === 0) outer.add(new THREE.OctahedronGeometry(0.052), place(Math.cos(a) * 1.06, Math.sin(a) * 1.06, 0.03), PALETTE.patina);
  }
  inner.add(new THREE.TorusGeometry(0.965, 0.015, 8, 96), null, PALETTE.brass);
  for (let k = 0; k < 36; k++) {
    const a = (k / 36) * TAU;
    const long = k % 9 === 0;
    inner.add(new THREE.BoxGeometry(long ? 0.085 : 0.038, 0.01, 0.014), place(Math.cos(a) * (long ? 0.925 : 0.945), Math.sin(a) * (long ? 0.925 : 0.945), 0, 0, 0, a), PALETTE.brass);
  }
  return { outer: outer.merge(), inner: inner.merge(), glow: new THREE.RingGeometry(0.02, 1.18, 72, 4) };
}

/** Opacity of the rings that follow the next one, nearest first. */
const WAITING = [0.72, 0.46, 0.3];

const SPARKS = 420;

/** Pooled golden sparks. */
class Sparks {
  readonly points: THREE.Points;
  private readonly at = new Float32Array(SPARKS * 3);
  private readonly velocity = new Float32Array(SPARKS * 3);
  private readonly life = new Float32Array(SPARKS);
  private readonly tint = new Float32Array(SPARKS * 4);
  private readonly size = new Float32Array(SPARKS);
  private cursor = 0;

  constructor(readonly material: THREE.ShaderMaterial) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aColor", new THREE.BufferAttribute(this.tint, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
  }

  burst(center: THREE.Vector3, axes: [THREE.Vector3, THREE.Vector3, THREE.Vector3], radius: number, carry: THREE.Vector3, count: number): void {
    const p = new THREE.Vector3();
    const v = new THREE.Vector3();
    const [right, up, forward] = axes;
    for (let k = 0; k < count; k++) {
      const i = this.cursor++ % SPARKS;
      const a = Math.random() * TAU;
      const out = 5 + Math.random() * 20;
      p.copy(center).addScaledVector(right, Math.cos(a) * radius).addScaledVector(up, Math.sin(a) * radius);
      v.copy(carry).multiplyScalar(0.25 + Math.random() * 0.45);
      v.addScaledVector(right, Math.cos(a) * out).addScaledVector(up, Math.sin(a) * out + 4).addScaledVector(forward, Math.random() * 14);
      this.at.set([p.x, p.y, p.z], i * 3);
      this.velocity.set([v.x, v.y, v.z], i * 3);
      this.life[i] = 0.7 + Math.random() * 0.9;
      this.size[i] = 0.35 + Math.random() * 0.75;
      this.tint.set([1.8, 0.75 + Math.random() * 0.45, 0.1 + Math.random() * 0.25, 1], i * 4);
    }
  }

  update(dt: number): void {
    const drag = Math.exp(-1.7 * dt);
    for (let i = 0; i < SPARKS; i++) {
      if (this.life[i] <= 0) {
        this.tint[i * 4 + 3] = 0;
        continue;
      }
      this.life[i] -= dt;
      this.velocity[i * 3 + 1] -= 7 * dt;
      for (let c = 0; c < 3; c++) {
        this.velocity[i * 3 + c] *= drag;
        this.at[i * 3 + c] += this.velocity[i * 3 + c] * dt;
      }
      this.tint[i * 4 + 3] = clamp(this.life[i] * 1.6, 0, 1);
    }
    for (const name of ["position", "aColor", "aSize"]) this.points.geometry.getAttribute(name).needsUpdate = true;
  }
}

interface Shockwave {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  age: number;
}

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------

export class AetherWorld {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.3, 6000);
  cameraMode: CameraMode = "chase";

  private readonly studio: StudioContext;
  private readonly time: TimeUniform = { value: 0 };
  private readonly rng = createSeededRng(20260);
  private readonly glider: GliderModel;
  private readonly sun = new THREE.DirectionalLight(color("#ffd294"), 4.9);
  private readonly skyDome: THREE.Mesh;
  private readonly cloudSea: THREE.Mesh;
  private readonly rotors: MillRotor[] = [];
  private readonly vanes: THREE.Group[] = [];
  private readonly birds: BirdFlock[] = [];
  private readonly rings: RingView[] = [];
  private readonly ringGroup = new THREE.Group();
  private readonly ringParts = ringGeometries();
  private readonly brass: THREE.MeshStandardMaterial;
  private readonly ringBrass: THREE.MeshStandardMaterial;
  private readonly ringBrassNext: THREE.MeshStandardMaterial;
  private readonly waves: Shockwave[] = [];
  private readonly sparks: Sparks;
  private readonly motes: THREE.ShaderMaterial;
  private readonly sizedSprites: THREE.ShaderMaterial[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly noise = this.keep(createNoiseTexture(512, 5));
  private readonly keepOut: KeepOut[] = [];
  private readonly puffs: PuffField;

  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private camRoll = 0;
  private fov = 62;
  private shake = 0;
  private orbit = 0;
  private aspect = 1;
  private titleShift = 1;
  private frame = 0;
  private lastRender = 0;
  private pixelScale = 1;
  private slowTime = 0;
  private fastTime = 0;
  private size = { width: 1, height: 1 };
  private hero: { state: GliderState; ring: RingView } | null = null;

  constructor(canvas: HTMLCanvasElement, private readonly options: WorldOptions) {
    this.studio = createStudioPipeline(canvas, this.scene, this.camera, {
      width: options.width,
      height: options.height,
      exposure: 0.94,
      bloom: { strength: 0.36, radius: 0.55, threshold: 1.12 },
    });
    this.studio.renderer.shadowMap.autoUpdate = false;
    this.scene.environment = createStylizedEnvMap(this.studio.renderer, {
      zenith: "#4f8fd0",
      horizon: "#ffdcb4",
      nadir: "#b7b6dc",
      sunColor: "#fff0c8",
      sunDir: [0.3, 0.34],
    });
    this.scene.environmentIntensity = 0.62;
    this.scene.fog = new THREE.FogExp2(color("#ecc9b0"), 0.00066);

    const hemi = new THREE.HemisphereLight(color("#bcd8ff"), color("#d0a890"), 0.72);
    this.scene.add(hemi, this.sun, this.sun.target);
    const shadow = options.light ? 1024 : 2048;
    this.sun.castShadow = !this.studio.software;
    this.sun.shadow.mapSize.set(shadow, shadow);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 620;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.5;
    const reach = options.light ? 110 : 150;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    this.sun.shadow.camera.updateProjectionMatrix();

    this.brass = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.92, roughness: 0.27, envMapIntensity: 1.7 });
    this.ringBrass = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.88, roughness: 0.3, envMapIntensity: 1.6, emissive: color("#7a4710"), emissiveIntensity: 0.35 });
    this.ringBrassNext = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.62, roughness: 0.26, envMapIntensity: 1.9, emissive: color("#ff9a24"), emissiveIntensity: 0.95 });

    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), createSkyMaterial(this.noise, this.time));
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -10;
    this.scene.add(this.skyDome);

    const archCtx = {
      scene: this.scene,
      rng: this.rng,
      noise: this.noise,
      time: this.time,
      brass: this.brass,
      surface: (base: string, accentA: string, accentB: string, seed: number) => this.surface(base, accentA, accentB, seed),
      solid: (g: THREE.BufferGeometry, m: THREE.Material, cast?: boolean) => this.solid(g, m, cast),
      keepOut: this.keepOut,
      rotors: this.rotors,
      vanes: this.vanes,
    };
    const natureCtx = {
      scene: this.scene,
      rng: this.rng,
      noise: this.noise,
      time: this.time,
      light: options.light || this.studio.software,
      keep: <T extends THREE.Texture>(t: T) => this.keep(t),
      keepOut: this.keepOut,
      sizedSprites: this.sizedSprites,
      birds: this.birds,
    };

    this.cloudSea = buildCloudSea(natureCtx);
    buildIslands(archCtx);
    buildStonework(archCtx);
    buildPlants(natureCtx);
    buildWater(natureCtx);
    this.puffs = buildPuffs(natureCtx);
    buildThermals(natureCtx);
    buildWind(natureCtx);
    buildBirds(natureCtx);

    const glowMap = this.keep(createGlowParticleTexture(64));
    const sparkMaterial = createSpriteMaterial(glowMap);
    this.sizedSprites.push(sparkMaterial);
    this.sparks = new Sparks(sparkMaterial);
    this.scene.add(this.sparks.points, this.ringGroup);
    this.motes = buildMotes(natureCtx);
    for (let k = 0; k < 3; k++) {
      const material = createShockwaveMaterial();
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.05, 1, 80, 1), material);
      mesh.visible = false;
      mesh.renderOrder = 7;
      this.scene.add(mesh);
      this.waves.push({ mesh, material, age: 1 });
    }

    const linenMap = this.keep(createLinenTexture());
    this.glider = new GliderModel(
      {
        linen: new THREE.MeshStandardMaterial({ map: linenMap, side: THREE.DoubleSide, roughness: 0.82, emissive: color("#f0c890"), emissiveMap: linenMap, emissiveIntensity: 0.16 }),
        wood: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, envMapIntensity: 1.1 }),
        brass: this.brass,
        wingBrass: this.brass.clone(),
        scarf: new THREE.MeshStandardMaterial({ color: color("#d81f33"), emissive: color("#8c0f1e"), emissiveIntensity: 0.45, roughness: 0.75, side: THREE.DoubleSide }),
      },
      createTrailMaterial(),
    );
    this.scene.add(this.glider.root, this.glider.loose);
    this.resize(options.width, options.height);
  }

  private keep<T extends THREE.Texture>(t: T): T {
    this.textures.push(t);
    return t;
  }

  private surface(base: string, accentA: string, accentB: string, seed: number): THREE.CanvasTexture {
    const t = this.keep(createPainterlySurfaceTexture({ base, accentA, accentB, seed, size: 512, strokes: 900 }));
    t.anisotropy = 4;
    return t;
  }

  private solid(g: THREE.BufferGeometry, m: THREE.Material, cast = true): THREE.Mesh {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  // --- Runtime -------------------------------------------------------------

  setCourse(course: Course | null): void {
    for (const r of this.rings) {
      r.glowMaterial.dispose();
      if (r.metal !== this.ringBrass) r.metal.dispose();
    }
    this.rings.length = 0;
    this.ringGroup.clear();
    course?.rings.forEach((r, k) => this.rings.push(this.addRing(v3(r.center), v3(r.normal), r.radius, k, this.waitingBrass())));
  }

  private waitingBrass(): THREE.MeshStandardMaterial {
    const m = this.ringBrass.clone();
    m.color.set("#f0dcae");
    m.emissive.set("#8a6426");
    m.emissiveIntensity = 0.6;
    m.transparent = true;
    m.depthWrite = false;
    m.opacity = 0;
    return m;
  }

  private addRing(center: THREE.Vector3, normal: THREE.Vector3, radius: number, k: number, metal: THREE.MeshStandardMaterial): RingView {
    const group = new THREE.Group();
    group.position.copy(center);
    group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    // Keep the ornaments upright: remove the twist the shortest rotation leaves behind.
    group.up.set(0, 1, 0);
    group.lookAt(center.clone().add(normal));
    group.scale.setScalar(radius);
    const glowMaterial = createRingGlowMaterial(this.noise, this.time);
    const outer = new THREE.Mesh(this.ringParts.outer, metal);
    const inner = new THREE.Mesh(this.ringParts.inner, metal);
    const glow = new THREE.Mesh(this.ringParts.glow, glowMaterial);
    outer.castShadow = !metal.transparent;
    glow.renderOrder = 5;
    group.add(outer, inner, glow);
    this.ringGroup.add(group);
    return { group, outer, inner, metal, glow, glowMaterial, center, radius, state: 0, rank: k, level: 0, spin: k * 0.7 };
  }

  setNextRing(next: number): void {
    this.rings.forEach((r, k) => {
      r.state = k < next ? 2 : k === next ? 1 : 0;
      r.rank = k - next;
      r.outer.material = r.inner.material = r.state === 0 ? r.metal : this.ringBrassNext;
      r.outer.castShadow = r.state === 1;
      if (r.state !== 2) r.group.visible = true;
    });
  }

  /** Shockwave, sparks and a kick of the camera when a ring is threaded. */
  ringHit(index: number, velocity: Vec3): void {
    const r = this.rings[index];
    if (!r) return;
    const wave = this.waves.reduce((a, b) => (a.age > b.age ? a : b));
    wave.age = 0;
    wave.mesh.visible = true;
    wave.mesh.position.copy(r.center);
    wave.mesh.quaternion.copy(r.group.quaternion);
    wave.mesh.scale.setScalar(r.radius * 3.2);
    const axes: [THREE.Vector3, THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    r.group.matrixWorld.extractBasis(...axes);
    for (const a of axes) a.normalize();
    this.sparks.burst(r.center, axes, r.radius, v3(velocity), 120);
    this.kick(0.5);
  }

  kick(amount: number): void {
    if (!this.options.reducedMotion) this.shake = Math.min(1, this.shake + amount);
  }

  /** Cuts the camera and ribbons to a new flight. */
  snap(g: GliderState): void {
    this.glider.reset(g);
    const want = this.cameraMode === "title" ? this.titleTarget(g) : this.chaseTarget(g);
    this.eye.copy(want.eye);
    this.look.copy(want.look);
    this.camRoll = 0;
    this.shake = 0;
  }

  private chaseTarget(g: GliderState): { eye: THREE.Vector3; look: THREE.Vector3 } {
    const speed = Math.hypot(g.velocity.x, g.velocity.y, g.velocity.z) || 1;
    const dir = new THREE.Vector3(g.velocity.x / speed, (g.velocity.y / speed) * 0.62, g.velocity.z / speed).normalize();
    const portrait = this.aspect < 0.8;
    const dist = (portrait ? 17 : 13.2) + clamp(g.airspeed - 26, 0, 24) * 0.07;
    const at = v3(g.position);
    const eye = at.clone().addScaledVector(dir, -dist);
    eye.y += portrait ? 4.6 : 3.7;
    const look = at.clone().addScaledVector(dir, 16);
    look.y += portrait ? 0.6 : 1.5;
    return { eye, look };
  }

  private titleTarget(g: GliderState): { eye: THREE.Vector3; look: THREE.Vector3 } {
    const at = v3(g.position);
    const a = g.yaw + 0.42 + Math.sin(this.orbit) * 0.4;
    const eye = at.clone().add(new THREE.Vector3(-Math.sin(a) * 19, 5.2, Math.cos(a) * 19));
    const look = at.clone().add(new THREE.Vector3(Math.sin(g.yaw) * 6, 1, -Math.cos(g.yaw) * 6));
    return { eye, look };
  }

  private updateCamera(g: GliderState, dt: number): void {
    const calm = this.options.reducedMotion;
    let roll = 0;
    let fov = 60;
    if (this.cameraMode === "cinematic") {
      this.orbit += dt * 0.13;
      const at = v3(g.position);
      const a = -g.yaw + Math.PI * 0.5 + Math.sin(this.orbit) * 1.15 + Math.PI * 0.15;
      const want = at.clone().add(new THREE.Vector3(Math.cos(a) * 17, 3.4 + Math.sin(this.orbit * 0.7) * 3.2, Math.sin(a) * 17));
      // Travel with the glider and only spring the offset, or the subject would slide out of frame at speed.
      const carry = new THREE.Vector3(g.velocity.x, g.velocity.y, g.velocity.z).multiplyScalar(dt);
      this.eye.add(carry).lerp(want, damp(1.6, dt));
      this.look.add(carry).lerp(at, damp(5, dt));
      fov = 46;
    } else if (this.cameraMode === "title") {
      const want = this.titleTarget(g);
      const carry = new THREE.Vector3(g.velocity.x, g.velocity.y, g.velocity.z).multiplyScalar(dt);
      this.eye.add(carry).lerp(want.eye, damp(1.1, dt));
      this.look.add(carry).lerp(want.look, damp(2.5, dt));
      this.orbit += dt * 0.16;
      fov = 52;
    } else {
      const want = this.chaseTarget(g);
      const carry = new THREE.Vector3(g.velocity.x, g.velocity.y, g.velocity.z).multiplyScalar(dt * 0.72);
      this.eye.add(carry).lerp(want.eye, damp(4.6, dt));
      this.look.add(carry).lerp(want.look, damp(7, dt));
      roll = calm ? 0 : -g.roll * 0.24;
      fov = calm ? 62 : 60 + clamp(g.airspeed - 24, 0, 26) * 0.72;
    }
    this.camRoll += (roll - this.camRoll) * damp(4, dt);
    this.fov += (fov - this.fov) * damp(3, dt);
    this.shake = Math.max(0, this.shake - dt * 2.1);
    const rumble = this.shake * this.shake * 0.5 + (calm ? 0 : g.sample.curl * 0.05 + clamp(g.airspeed - 40, 0, 12) * 0.004);
    const t = this.time.value;
    this.camera.position.copy(this.eye);
    this.camera.position.x += Math.sin(t * 41) * rumble;
    this.camera.position.y += Math.sin(t * 53 + 1.3) * rumble;
    this.placeCamera(this.look, this.camRoll, this.fov);
  }

  private placeCamera(look: THREE.Vector3, roll: number, fov: number): void {
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(look);
    this.camera.rotateZ(roll);
    // Tall screens keep a usable horizontal field of view.
    const minHorizontal = THREE.MathUtils.degToRad(44);
    const vertical = THREE.MathUtils.degToRad(fov);
    const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * this.aspect);
    const fitted = horizontal < minHorizontal ? 2 * Math.atan(Math.tan(minHorizontal / 2) / this.aspect) : vertical;
    this.camera.fov = Math.min(84, THREE.MathUtils.radToDeg(fitted));
    // Slide the picture up, clear of the title along the bottom.
    const title = this.cameraMode === "title" && !this.hero;
    this.titleShift += ((title ? 1 : 0) - this.titleShift) * 0.08;
    const { width, height } = this.size;
    if (this.titleShift > 0.005) {
      this.camera.setViewOffset(width, height, 0, height * (this.aspect > 0.9 ? 0.2 : 0.24) * this.titleShift, width, height);
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
  }

  update(g: GliderState, input: FrameInput, dt: number, flying: boolean): void {
    this.time.value += dt;
    this.updateCamera(g, dt);
    this.glider.update(g, input, this.camera.position, dt, flying);
    this.animate(g.position, dt);
    const streak = clamp((g.airspeed - 27) / 22, 0, 1);
    this.motes.uniforms.uStreak.value = this.options.reducedMotion ? 0 : streak;
    this.motes.uniforms.uVelocity.value.set(g.velocity.x, g.velocity.y, g.velocity.z);
  }

  private animate(focus: Vec3, dt: number): void {
    const t = this.time.value;
    for (const r of this.rotors) r.group.rotation.z -= dt * r.speed;
    for (const v of this.vanes) {
      const w = sampleWind(ARCHIPELAGO_WIND, v.position).wind;
      v.rotation.y = Math.atan2(-w.x, -w.z) + Math.sin(t * 0.7 + v.position.x) * 0.22;
    }
    const m = new THREE.Matrix4();
    this.birds.forEach((flock, n) => {
      flock.seeds.forEach((seed, k) => {
        const a = t * (0.13 + n * 0.012) + seed * 1.5 + n;
        const r = flock.radius * (0.85 + 0.3 * ((k * 0.37) % 1));
        const flap = Math.sin(t * 7 + seed * 40) * (Math.sin(t * 0.6 + seed * 9) > -0.2 ? 1 : 0.1);
        m.copy(place(flock.center.x + Math.cos(a) * r, flock.center.y + Math.sin(a * 2 + seed * 6) * 5 + seed * 9, flock.center.z + Math.sin(a) * r, -a + Math.PI, 0, 0.35, 1, 0.5 + flap * 1.6, 1));
        flock.mesh.setMatrixAt(k, m);
      });
      flock.mesh.instanceMatrix.needsUpdate = true;
    });

    for (const r of this.rings) {
      r.spin += dt * (r.state === 1 ? 0.55 : 0.22);
      r.outer.rotation.z = r.spin;
      r.inner.rotation.z = -r.spin * 1.7;
      const target = this.hero ? 0.5 : r.state === 1 ? 1 : 0;
      r.level += (target - r.level) * damp(5, dt);
      const { uStrength, uFocus } = r.glowMaterial.uniforms;
      uStrength.value = r.level;
      uFocus.value = this.hero ? 0 : r.level * (this.options.reducedMotion ? 0.8 : 0.75 + 0.25 * Math.sin(t * 2.6));
      if (r.state === 0 && r.metal !== this.ringBrass) {
        const far = THREE.MathUtils.smoothstep(this.camera.position.distanceTo(r.center), 110, 420);
        const opacity = WAITING[Math.min(r.rank, WAITING.length) - 1] * (1 - 0.6 * far);
        r.metal.opacity += (opacity - r.metal.opacity) * damp(4, dt);
      }
      const scale = r.state === 2 ? r.group.scale.x * (1 - damp(3.2, dt)) : r.radius;
      r.group.scale.setScalar(Math.max(scale, 0.001));
      if (r.state === 2 && scale < 0.2) r.group.visible = false;
    }
    for (const w of this.waves) {
      if (w.age >= 1) continue;
      w.age = Math.min(1, w.age + dt / 0.75);
      w.material.uniforms.uProgress.value = w.age;
      w.mesh.visible = w.age < 1;
    }
    this.sparks.update(dt);

    this.cloudSea.position.x = this.camera.position.x;
    this.cloudSea.position.z = this.camera.position.z;
    // Shadows follow the glider in whole texels so edges don't crawl.
    const cam = this.sun.shadow.camera;
    const texel = (cam.right - cam.left) / this.sun.shadow.mapSize.x;
    const snapTo = (v: number) => Math.round(v / (texel * 8)) * texel * 8;
    this.sun.target.position.set(snapTo(focus.x), snapTo(focus.y - 20), snapTo(focus.z));
    this.sun.position.copy(this.sun.target.position).addScaledVector(SUN_DIRECTION, 300);
    this.sun.target.updateMatrixWorld();
  }

  // --- Hero frame ----------------------------------------------------------

  /** A composed three-quarter view for capsule art: the glider threads a ring off the launch aqueduct. */
  enterHero(): void {
    const position = vec(-20, 95, 138);
    const state = createGlider({ position, yaw: 0.02, speed: 38 });
    state.roll = -0.4;
    state.pitch = 0.05;
    state.airspeed = 38;
    state.load = 2.6;
    state.velocity.y = -1;
    this.setCourse(null);
    // A gentle left turn tips the wings towards the lens.
    const heading = new THREE.Vector3(Math.sin(state.yaw - 0.1), 0.04, -Math.cos(state.yaw - 0.1)).normalize();
    const ring = this.addRing(v3(position).addScaledVector(heading, -3.2), heading, 7.6, 0, this.ringBrass);
    this.rings.push(ring);
    ring.level = 0.5;
    this.hero = { state, ring };
    this.time.value = 41;
    this.glider.reset(state);
    this.glider.seedTrails(state, -0.5, 0.95);
    for (let k = 0; k < 90; k++) {
      this.placeHeroCamera(0);
      this.glider.update(state, { pitch: 0.4, bank: -0.7 }, this.camera.position, 1 / 60, false);
    }
  }

  private placeHeroCamera(sway: number): void {
    if (!this.hero) return;
    const at = v3(this.hero.state.position);
    const portrait = this.aspect < 0.8;
    this.camera.position.copy(at).add(new THREE.Vector3(-8.6 + sway * 1.2, 3.4, -13.4).multiplyScalar(portrait ? 1.7 : 1));
    this.eye.copy(this.camera.position);
    this.look.copy(at).add(new THREE.Vector3(portrait ? 0 : -2.6, portrait ? 1 : 0.5, 4));
    this.placeCamera(this.look, 0.03, 55);
  }

  updateHero(dt: number): void {
    if (!this.hero) return;
    this.time.value += dt;
    this.placeHeroCamera(Math.sin((this.time.value - 41) * 0.22));
    this.glider.update(this.hero.state, { pitch: 0.4, bank: -0.7 }, this.camera.position, dt, false);
    this.animate(this.hero.state.position, dt);
  }

  // --- Frame, size, teardown ----------------------------------------------

  render(): void {
    if (this.studio.software) {
      const now = performance.now();
      if (this.lastRender > 0 && now - this.lastRender < 120) return;
      this.lastRender = now;
    }
    this.skyDome.position.copy(this.camera.position);
    sortPuffs(this.puffs, this.camera);
    // The sun barely moves relative to the scene, so shadows can run at half the frame rate.
    if (!this.studio.software) this.studio.renderer.shadowMap.needsUpdate = this.frame++ % 2 === 0;
    this.studio.composer.render();
  }

  /** Screen position of a world point in 0..1, with `behind` set when it is out of view behind the camera. */
  project(p: Vec3): { x: number; y: number; behind: boolean } {
    const q = v3(p).applyMatrix4(this.camera.matrixWorldInverse);
    const behind = q.z > 0;
    q.applyMatrix4(this.camera.projectionMatrix);
    return { x: q.x * 0.5 + 0.5, y: 0.5 - q.y * 0.5, behind };
  }

  /** Trades resolution for frame rate when frames stay slow, and gives it back when there is headroom. */
  adapt(frameSeconds: number): void {
    if (frameSeconds > 0.25) return;
    this.slowTime = frameSeconds > 0.0215 ? this.slowTime + frameSeconds : Math.max(0, this.slowTime - frameSeconds);
    this.fastTime = frameSeconds < 0.0125 ? this.fastTime + frameSeconds : 0;
    if (this.slowTime > 1.4 && this.pixelScale > 0.6) this.setPixelScale(Math.max(0.6, this.pixelScale - 0.14));
    else if (this.fastTime > 12 && this.pixelScale < 1) this.setPixelScale(Math.min(1, this.pixelScale + 0.14));
  }

  private setPixelScale(scale: number): void {
    this.pixelScale = scale;
    this.slowTime = 0;
    this.fastTime = 0;
    this.resize(this.size.width, this.size.height);
  }

  resize(width: number, height: number): void {
    this.size = { width, height };
    this.aspect = Math.max(1, width) / Math.max(1, height);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    this.studio.resize(width, height);
    const limit = this.studio.software ? this.studio.maxPixelRatio : this.options.light ? 1.6 : 2;
    const ratio = Math.min(window.devicePixelRatio || 1, limit) * (this.studio.software ? 1 : this.pixelScale);
    this.studio.renderer.setPixelRatio(ratio);
    this.studio.composer.setPixelRatio(ratio);
    // Bloom is all blur: half resolution looks the same for a quarter of the cost.
    this.studio.bloomPass.setSize(Math.max(2, (width * ratio) / 2), Math.max(2, (height * ratio) / 2));
    for (const m of this.sizedSprites) m.uniforms.uPixels.value = height * ratio * 0.9;
  }

  dispose(): void {
    this.setCourse(null);
    for (const g of Object.values(this.ringParts)) g.dispose();
    this.ringBrass.dispose();
    this.ringBrassNext.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    this.sun.dispose();
    for (const t of this.textures) t.dispose();
    for (const pass of this.studio.composer.passes) pass.dispose();
    this.studio.dispose(this.scene);
  }
}
