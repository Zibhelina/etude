// The instruments: crystal bells on their plinths, the standing waves between them and the ripples they send out.

import * as THREE from "three";
import { bellSteps, isConsonantPair, readPair, type BellSpec, type Chamber } from "./acoustics";
import { collarGlow, crystalBell, flutedColumn, merge } from "./geometry";
import {
  createCollarMaterial,
  createCrystalMaterial,
  createCrystalUniforms,
  createFilamentMaterial,
  createFilamentUniforms,
  createPipMaterial,
  createShellMaterial,
  type CrystalUniforms,
  type FilamentUniforms,
  type ShellUniforms,
  type WaterUniforms,
} from "./shaders";

const SHELLS = 10;
const FILAMENTS = 6;

const PITCH_TINTS = ["#1fd6e6", "#5b8cff", "#26e0a8", "#7f7bff", "#ffb545", "#ff7a59", "#c86bff", "#3fe6c8", "#8f6dff", "#ff6f9c", "#6f9bff", "#d68bff"].map((c) => new THREE.Color(c));

export const pitchTint = (midi: number): THREE.Color => PITCH_TINTS[((midi % 12) + 12) % 12] ?? new THREE.Color("#1fd6e6");

const damp = THREE.MathUtils.damp;

export interface Bell {
  readonly spec: BellSpec;
  readonly group: THREE.Group;
  readonly crystal: THREE.Mesh;
  readonly pips: THREE.InstancedMesh | null;
  readonly steps: readonly number[];
  readonly uniforms: CrystalUniforms;
  readonly tint: THREE.Color;
  readonly mouth: THREE.Vector3;
  readonly baseY: number;
  midi: number;
  ring: number;
  size: number;
}

interface Filament {
  readonly mesh: THREE.Mesh;
  readonly u: FilamentUniforms;
  a: Bell | null;
  b: Bell | null;
  power: number;
}

interface Shell {
  readonly mesh: THREE.Mesh;
  readonly u: ShellUniforms;
  age: number;
  reach: number;
}

/** Lower pitches come from larger bells. */
export const bellScale = (midi: number) => THREE.MathUtils.clamp(1.2 - ((midi - 48) / 28) * 0.52, 0.66, 1.24);

export function lightPips(bell: Bell): void {
  const lit = bell.pips?.geometry.getAttribute("aLit");
  if (!lit) return;
  bell.steps.forEach((m, i) => lit.setX(i, m === bell.midi ? 1 : 0));
  lit.needsUpdate = true;
}

/** Builds bells from geometry shared by every chamber. */
export class BellFoundry {
  private readonly water: WaterUniforms;
  private readonly marble: THREE.Material;
  private readonly anchor = crystalBell(true);
  private readonly tunable = crystalBell(false);
  private readonly core = new THREE.SphereGeometry(0.17, 20, 16);
  private readonly pip = new THREE.OctahedronGeometry(0.062, 0);
  private readonly m1 = new THREE.Matrix4();

  constructor(water: WaterUniforms, marble: THREE.Material) {
    this.water = water;
    this.marble = marble;
  }

  owns(geometry: THREE.BufferGeometry): boolean {
    return geometry === this.anchor || geometry === this.tunable || geometry === this.core;
  }

  build(spec: BellSpec, chamber: Chamber, into: THREE.Group): Bell {
    const anchorShape = spec.role !== "tunable";
    const group = new THREE.Group();
    const height = 0.62 + spec.lift;
    const plinth: THREE.BufferGeometry[] = [];
    const shaft = flutedColumn(height, 0.5);
    plinth.push(shaft);
    const top = new THREE.CylinderGeometry(0.8, 0.72, 0.14, 40);
    top.translate(0, height + 0.02, 0);
    plinth.push(top);
    const foot = new THREE.CylinderGeometry(0.88, 1, 0.14, 40);
    foot.translate(0, 0.06, 0);
    plinth.push(foot);
    const stand = new THREE.Mesh(merge(plinth), this.marble);
    stand.castShadow = true;
    stand.receiveShadow = true;

    const tint = pitchTint(spec.midi).clone();
    const uniforms = createCrystalUniforms(tint);
    const crystal = new THREE.Mesh(anchorShape ? this.anchor : this.tunable, createCrystalMaterial(this.water, uniforms));
    crystal.position.y = height + 0.08;
    crystal.castShadow = true;
    crystal.renderOrder = 3;
    const core = new THREE.Mesh(this.core, crystal.material);
    core.scale.set(0.8, 3.1, 0.8);
    core.position.y = 0.95;
    core.renderOrder = 2;
    crystal.add(core);
    group.add(stand, crystal);

    if (spec.role === "anchor") {
      const collar = new THREE.Mesh(collarGlow(), createCollarMaterial(this.water, uniforms.uRing));
      collar.position.y = height + 0.09;
      collar.renderOrder = 4;
      group.add(collar);
    }

    const steps = spec.role === "tunable" ? bellSteps(chamber, spec) : [];
    let pips: THREE.InstancedMesh | null = null;
    if (steps.length) {
      // Each bell needs its own geometry instance because the lit state is per bell.
      const g = this.pip.clone();
      g.setAttribute("aLit", new THREE.InstancedBufferAttribute(new Float32Array(steps.length), 1));
      pips = new THREE.InstancedMesh(g, createPipMaterial(this.water, uniforms.uTint, uniforms.uFocus), steps.length);
      steps.forEach((_, i) => {
        const a = Math.PI * 0.5 + (0.5 - i / Math.max(1, steps.length - 1)) * 2.7;
        this.m1.makeTranslation(Math.cos(a) * 1.12, height + 0.02 + (i / steps.length) * 0.5, Math.sin(a) * 1.12);
        pips?.setMatrixAt(i, this.m1);
      });
      pips.frustumCulled = false;
      group.add(pips);
    }
    into.add(group);
    const bell: Bell = { spec, group, crystal, pips, steps, uniforms, tint, mouth: new THREE.Vector3(), baseY: height + 0.08, midi: spec.midi, ring: 0, size: bellScale(spec.midi) };
    lightPips(bell);
    return bell;
  }

  dispose(): void {
    for (const g of [this.anchor, this.tunable, this.core, this.pip]) g.dispose();
  }
}

/** One luminous Lissajous weave per sounding pair. */
export class FilamentWeb {
  private readonly water: WaterUniforms;
  private readonly pool: Filament[] = [];

  constructor(scene: THREE.Scene, water: WaterUniforms) {
    this.water = water;
    const rows = 260;
    const cols = 8;
    const strands = 3;
    const tube: number[] = [];
    const index: number[] = [];
    for (let k = 0; k < strands; k++) {
      const start = tube.length / 3;
      for (let i = 0; i <= rows; i++) {
        for (let j = 0; j < cols; j++) {
          tube.push(i / rows, (j / cols) * Math.PI * 2, k);
          if (i === rows) continue;
          const a = start + i * cols + j;
          const b = start + i * cols + ((j + 1) % cols);
          index.push(a, b, a + cols, b, b + cols, a + cols);
        }
      }
    }
    for (let i = 0; i < FILAMENTS; i++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(tube.length), 3));
      g.setAttribute("aTube", new THREE.Float32BufferAttribute(tube, 3));
      g.setIndex(index);
      const u = createFilamentUniforms();
      const mesh = new THREE.Mesh(g, createFilamentMaterial(water, u));
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 9;
      scene.add(mesh);
      this.pool.push({ mesh, u, a: null, b: null, power: 0 });
    }
  }

  update(dt: number, singing: readonly Bell[], tonic: number, calm: boolean, live: boolean): void {
    let slot = 0;
    for (let i = 0; i < singing.length; i++) {
      for (let j = i + 1; j < singing.length && slot < this.pool.length; j++) {
        const f = this.pool[slot++];
        const p = singing[i];
        const q = singing[j];
        if (!f || !p || !q) continue;
        const [a, b] = p.group.position.x <= q.group.position.x ? [p, q] : [q, p];
        if (f.a !== a || f.b !== b) {
          f.a = a;
          f.b = b;
          f.power = 0;
          f.u.uJitter.value = 1;
        }
        const pair = readPair(a.midi, b.midi, tonic);
        const still = isConsonantPair(a.midi, b.midi);
        // In play a fading bell keeps a readable wave, so the light dims late rather than straight away.
        const ring = Math.min(a.ring, b.ring);
        f.power = damp(f.power, live ? Math.sqrt(ring) : ring, 5, dt);
        f.u.uLive.value = live ? 1 : 0;
        f.u.uJitter.value = damp(f.u.uJitter.value, still ? 0 : calm ? 0.35 : 1, still ? 2.6 : 5, dt);
        f.u.uBeat.value = THREE.MathUtils.clamp(pair.beatHz * 0.16, 2.5, 9);
        // High-order ratios would alias into mush, so dissonance keeps a low knot and lets jitter speak.
        const cap = still ? 6 : 5;
        f.u.uRatio.value.set(Math.min(pair.ratio.n, cap), Math.min(pair.ratio.d, cap - 1));
        f.u.uA.value.copy(a.mouth);
        f.u.uB.value.copy(b.mouth);
        f.u.uColorA.value.copy(a.tint);
        f.u.uColorB.value.copy(b.tint);
      }
    }
    // Chords overlay several weaves, so share the light out before it burns to white.
    const share = live ? Math.max(1, slot) ** -0.75 : 1;
    this.pool.forEach((f, i) => {
      if (i >= slot) f.power = damp(f.power, 0, 4, dt);
      f.u.uPower.value = f.power * share * (1 + this.water.uResonance.value * (live ? 0 : 0.35));
      f.mesh.visible = f.power > 0.015;
      if (!f.mesh.visible) f.a = null;
    });
  }
}

/** Expanding acoustic ripples, recycled oldest first. */
export class RippleShells {
  private readonly pool: Shell[] = [];

  constructor(scene: THREE.Scene, water: WaterUniforms) {
    for (let i = 0; i < SHELLS; i++) {
      const u: ShellUniforms = { uAge: { value: 1 }, uGain: { value: 1 }, uTint: { value: new THREE.Color() } };
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 12), createShellMaterial(water, u));
      mesh.visible = false;
      mesh.renderOrder = 10;
      scene.add(mesh);
      this.pool.push({ mesh, u, age: 1, reach: 5 });
    }
  }

  emit(at: THREE.Vector3, tint: THREE.Color, strength: number): void {
    const free = this.pool.reduce((a, b) => (b.age > a.age ? b : a));
    free.age = 0;
    free.reach = 2.6 + strength * 2.4;
    free.mesh.position.copy(at);
    free.u.uTint.value.copy(tint);
  }

  update(dt: number): void {
    for (const shell of this.pool) {
      if (shell.age >= 1) {
        shell.mesh.visible = false;
        continue;
      }
      shell.age = Math.min(1, shell.age + dt / 2.6);
      shell.mesh.visible = true;
      shell.mesh.scale.setScalar(0.4 + shell.reach * (1 - (1 - shell.age) ** 2.2));
      shell.u.uAge.value = shell.age;
    }
  }
}
