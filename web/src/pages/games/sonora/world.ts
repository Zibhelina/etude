// The SONORA sanctuary: architecture, reef life, the manta, the bells and the play session around them.

import * as THREE from "three";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { createPainterlySurfaceTexture, createSeededRng, createStudioPipeline, createStylizedEnvMap, type StudioContext } from "../shared3d/studio3d";
import {
  CHAMBERS,
  composerChamber,
  frequencyOf,
  goalMet,
  isConsonantPair,
  noteName,
  stepPitch,
  type Chamber,
  type ComposerPreset,
} from "./acoustics";
import { PALETTES, buildArchitecture, buildDais, growCollars, type Build } from "./architecture";
import type { SonoraAudio } from "./audio";
import { BellFoundry, FilamentWeb, RippleShells, bellScale, lightPips, pitchTint, type Bell } from "./bells";
import { keepClear, perchBeside } from "./clearance";
import { Controls } from "./controls";
import { Framing } from "./framing";
import { merge } from "./geometry";
import { readGuidance, type Guidance } from "./guidance";
import { Manta } from "./manta";
import { CausticMap, Reef } from "./reef";
import { GRADE_SHADER, createRoseGlassMaterial, createSeamMaterial, createStoneMaterial, createWaterUniforms, type WaterUniforms } from "./shaders";

const EXPOSURE = 1.08;
const REACH = 3.6;
const RING_FADE = 0.3;
const RING_AUDIBLE = 0.12;

export interface ActiveBell {
  readonly index: number;
  readonly note: string;
  readonly hz: number;
  readonly tunable: boolean;
  readonly canLower: boolean;
  readonly canRaise: boolean;
}

export interface HudState {
  readonly stage: number;
  readonly guidance: Guidance | null;
  readonly active: ActiveBell | null;
}

export interface WorldCallbacks {
  onHud(state: HudState): void;
  onStage(stage: number): void;
  onComplete(chamber: number): void;
  /** Screen position of the active bell's crown for the tuning petals, or null while no tunable bell is in reach. */
  onPetals(at: { x: number; y: number } | null): void;
}

export interface WorldOptions extends WorldCallbacks {
  readonly canvas: HTMLCanvasElement;
  readonly width: number;
  readonly height: number;
  readonly hero: boolean;
  readonly reducedMotion: boolean;
  readonly audio: SonoraAudio;
}

const damp = THREE.MathUtils.damp;

interface Pending {
  at: number;
  run: () => void;
}

/* ---------- world ---------- */

export class SonoraWorld {
  private readonly opts: WorldOptions;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(44, 1, 0.1, 220);
  private readonly studio: StudioContext;
  private readonly water: WaterUniforms = createWaterUniforms();
  private readonly audio: SonoraAudio;
  private readonly caustics: CausticMap;
  private readonly grade = new ShaderPass(GRADE_SHADER);
  private readonly textures: THREE.Texture[] = [];
  private readonly marble: THREE.MeshStandardMaterial;
  private readonly coralCrust: THREE.MeshStandardMaterial;
  private readonly sun = new THREE.DirectionalLight("#ffe8d0", 3.1);
  private readonly ambient = new THREE.HemisphereLight("#58b9d6", "#3d8a94", 0.85);
  private readonly glowLight = new THREE.PointLight("#ffc36b", 0, 26, 1.6);

  private readonly chamberGroup = new THREE.Group();
  private bells: Bell[] = [];

  private readonly foundry: BellFoundry;
  private readonly reef: Reef;
  private readonly manta: Manta;
  private readonly filaments: FilamentWeb;
  private readonly shells: RippleShells;
  /** Absent in capture mode, which takes no input. */
  private readonly controls: Controls | null;

  private chamber: Chamber = CHAMBERS[0]!;
  private chamberIndex = 0;
  private composing = false;
  private stage = 0;
  private dwell = 0;
  private solved = false;
  private enabled = false;
  /** True behind the title, where the scene sits higher to leave room for type. */
  private attract = true;
  private hudKey = "";
  private petalsShown = false;
  private active = -1;
  private pinned = -1;
  private rungOrder: number[] = [];

  private time = 0;
  private last = 0;
  private frame = 0;
  private raf = 0;
  private width: number;
  private height: number;
  /** Phones and tablets start at a lighter render scale; adapt() can still lower it further. */
  private readonly touch = window.matchMedia("(pointer: coarse)").matches;
  private quality = Math.min(window.devicePixelRatio || 1, this.touch ? 1.5 : 2);
  private slowFrames = 0;
  private resonance = 0;
  private flash = 0;
  private fade = 0;
  private fadeTarget = 1;
  private nextChamber: (() => void) | null = null;
  private queue: Pending[] = [];
  private nextPulse = 2;
  private quietPulses = 0;

  private glide: { to: THREE.Vector3; bell: number; until: number; since: number } | null = null;

  private readonly framing = new Framing(this.camera);

  private readonly palette = { deep: new THREE.Color(), mid: new THREE.Color(), light: new THREE.Color(), caustic: 1, sun: 1 };
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private readonly ray = new THREE.Raycaster();

  constructor(opts: WorldOptions) {
    this.opts = opts;
    this.audio = opts.audio;
    this.width = opts.width;
    this.height = opts.height;
    this.studio = createStudioPipeline(opts.canvas, this.scene, this.camera, { width: opts.width, height: opts.height, exposure: EXPOSURE, bloom: { strength: 0.5, radius: 0.62, threshold: 0.92 } });
    const { renderer, software } = this.studio;
    this.studio.composer.insertPass(this.grade, 2);
    if (software) this.grade.enabled = false;
    this.caustics = new CausticMap(this.water, software);
    // PCFSoftShadowMap was removed from Three; the plain filter is what it now falls back to.
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;

    this.scene.environment = createStylizedEnvMap(renderer, { zenith: "#8ff0ea", horizon: "#1b6a80", nadir: "#08202f", sunColor: "#fff3cf", sunDir: [0.4, 0.18] });
    this.scene.environmentIntensity = 0.3;

    const stoneTexture = this.keep(createPainterlySurfaceTexture({ base: "#a9a59b", accentA: "#d8d0bd", accentB: "#7d8a8c", size: software ? 128 : 512, seed: 11, strokes: software ? 80 : 900 }));
    const coralTexture = this.keep(createPainterlySurfaceTexture({ base: "#a7a09c", accentA: "#efe0d8", accentB: "#736a72", size: software ? 128 : 512, seed: 37, strokes: software ? 80 : 1200 }));
    this.marble = createStoneMaterial(this.water, { surface: stoneTexture, tile: 5, low: "#9aa6b4", high: "#f6dfc6", drift: "#e6cba8", driftAmount: 0.34, causticStrength: 1 });
    this.coralCrust = createStoneMaterial(this.water, { surface: coralTexture, tile: 1.6, low: "#e2506e", high: "#ff9385", drift: "#ffb9a0", driftAmount: 0.4, causticStrength: 0.6, roughness: 0.7 });

    this.buildLights();
    this.reef = new Reef(this.scene, this.water, software);
    this.manta = new Manta(this.scene, this.water);
    this.foundry = new BellFoundry(this.water, this.marble);
    this.filaments = new FilamentWeb(this.scene, this.water);
    this.shells = new RippleShells(this.scene, this.water);
    this.scene.add(this.chamberGroup);

    this.controls = opts.hero
      ? null
      : new Controls(opts.canvas, {
          unlock: () => this.audio.unlock(),
          tap: this.tap,
          tune: (dir) => this.tuneActive(dir),
          ping: () => this.pingActive(),
          reference: () => this.playReference(),
        });
    this.resize(opts.width, opts.height);
  }

  /* ----- public API ----- */

  start(): void {
    this.last = performance.now();
    let lastRender = 0;
    const tick = (now: number) => {
      this.raf = requestAnimationFrame(tick);
      if (this.studio.software && lastRender > 0 && now - lastRender < 120) return;
      const firstFrame = lastRender === 0;
      lastRender = now;
      const raw = (now - this.last) / 1000;
      this.last = now;
      this.adapt(raw);
      // The first frame can carry a timestamp from before the scene was built.
      this.update(THREE.MathUtils.clamp(raw, 0, 0.05));
      if (!this.studio.software || firstFrame) this.caustics.render(this.studio.renderer);
      if (this.studio.software) this.studio.renderer.render(this.scene, this.camera);
      else this.studio.composer.render();
    };
    this.raf = requestAnimationFrame(tick);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (on) this.attract = false;
    this.controls?.setEnabled(on);
  }

  loadChamber(index: number): void {
    const chamber = CHAMBERS[index];
    if (chamber) this.transition(() => this.enter(chamber, index, false));
  }

  loadComposer(preset: ComposerPreset): void {
    this.transition(() => this.enter(composerChamber(preset), -1, true));
  }

  tuneActive(dir: 1 | -1): void {
    if (this.enabled && this.active >= 0) this.tune(this.active, dir);
  }

  pingActive(): void {
    if (this.enabled) this.ping(this.active >= 0 ? this.active : this.nearest(Infinity));
  }

  /** Play the harmony the chamber is asking for, note by note and then together. */
  playReference(): void {
    const reference = this.chamber.stages[Math.min(this.stage, this.chamber.stages.length - 1)]?.reference;
    if (!reference) {
      this.bells.forEach((bell, i) => this.later(i * 0.22, () => {
        this.remember(i);
        this.ring(bell, 0.7, true);
      }));
      return;
    }
    this.queue = [];
    reference.forEach((midi, i) => this.later(i * 0.34, () => this.audio.strike(`ref-${i}`, frequencyOf(midi, this.chamber.tonic), 0.55, 0)));
    this.later(reference.length * 0.34 + 0.25, () => {
      reference.forEach((midi, i) => this.audio.strike(`ref-${i}`, frequencyOf(midi, this.chamber.tonic), 0.5, 0));
    });
    // The bells answer with light only, so the ear does the work of matching.
    for (const bell of this.bells) bell.uniforms.uPulse.value = 1;
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.studio.resize(this.width, this.height);
    this.applyQuality();
    this.framing.resize(this.width / this.height);
    this.layoutBells();
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.queue = [];
    this.controls?.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    this.sun.shadow.dispose();
    this.grade.dispose();
    this.caustics.dispose();
    this.studio.dispose(this.scene);
    this.foundry.dispose();
    this.reef.dispose();
    this.marble.dispose();
    this.coralCrust.dispose();
    for (const t of this.textures) t.dispose();
  }

  /* ----- construction ----- */

  private keep<T extends THREE.Texture>(t: T): T {
    this.textures.push(t);
    return t;
  }

  private buildLights(): void {
    this.sun.position.set(-10, 24, 9);
    this.sun.target.position.set(0, 0, -3);
    this.sun.castShadow = !this.studio.software;
    this.sun.shadow.mapSize.setScalar(this.touch ? 1024 : 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    const cam = this.sun.shadow.camera;
    cam.left = -21;
    cam.right = 21;
    cam.top = 21;
    cam.bottom = -21;
    cam.near = 1;
    cam.far = 64;
    const rim = new THREE.DirectionalLight("#54dff0", 1.5);
    rim.position.copy(this.water.uSunDir.value).multiplyScalar(30);
    this.glowLight.position.set(0, 3, 0);
    this.scene.add(this.sun, this.sun.target, this.ambient, rim, this.glowLight);
  }

  /* ----- chambers ----- */

  private transition(run: () => void): void {
    if (this.fade < 0.05) {
      this.nextChamber = null;
      run();
      this.fadeTarget = 1;
      return;
    }
    this.nextChamber = run;
    this.fadeTarget = 0;
  }

  private clearChamber(): void {
    for (const bell of this.bells) {
      if (bell.pips) bell.pips.dispose();
    }
    this.chamberGroup.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const mesh = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      if (!this.foundry.owns(mesh.geometry)) mesh.geometry.dispose();
      if (mesh.material !== this.marble && mesh.material !== this.coralCrust) mesh.material.dispose();
    });
    this.chamberGroup.clear();
    this.bells = [];
  }

  private enter(chamber: Chamber, index: number, composing: boolean): void {
    this.clearChamber();
    this.chamber = chamber;
    this.chamberIndex = index;
    this.composing = composing;
    this.stage = 0;
    this.dwell = 0;
    this.solved = false;
    this.active = -1;
    this.pinned = -1;
    this.rungOrder = [];
    this.queue = [];
    this.glide = null;
    this.quietPulses = composing ? 0 : 2;
    this.nextPulse = this.time + 1.4;
    this.audio.release();

    const build: Build = { marble: [], coral: [], seam: [], glass: [], feet: [], rng: createSeededRng(101 + (index + 1) * 977) };
    buildDais(build);
    buildArchitecture(chamber.architecture, build);
    growCollars(build);
    const add = (parts: THREE.BufferGeometry[], material: THREE.Material, shadows: boolean) => {
      if (!parts.length) return;
      const mesh = new THREE.Mesh(merge(parts), material);
      mesh.castShadow = !this.studio.software && shadows;
      mesh.receiveShadow = !this.studio.software && shadows;
      this.chamberGroup.add(mesh);
    };
    add(build.marble, this.marble, true);
    add(build.coral, this.coralCrust, true);
    add(build.seam, createSeamMaterial(this.water, "#27cfd8", 0.42), false);
    add(build.glass, createRoseGlassMaterial(this.water), false);

    chamber.bells.forEach((spec) => this.bells.push(this.foundry.build(spec, chamber, this.chamberGroup)));
    this.layoutBells();

    const p = PALETTES[chamber.architecture];
    this.palette.deep.set(p.deep);
    this.palette.mid.set(p.mid);
    this.palette.light.set(p.light);
    this.palette.caustic = p.caustic;
    this.palette.sun = p.sun;
    this.water.uFogDeep.value.copy(this.palette.deep);
    this.water.uFogMid.value.copy(this.palette.mid);
    this.water.uFogLight.value.copy(this.palette.light);
    this.water.uCausticGain.value = p.caustic;
    this.resonance = 0;
    this.flash = 0;

    this.manta.reset(this.bells);
    this.controls?.resetView();
    if (this.opts.hero) this.stageHero();
    this.updateCamera(0, true);
    this.hudKey = "";
  }

  /** Portrait screens trade width for depth so every bell stays in frame. */
  private layoutBells(): void {
    const narrow = 1 - THREE.MathUtils.clamp((1.15 - this.width / this.height) / 0.6, 0, 1);
    const sx = 0.62 + 0.38 * narrow;
    const sz = 1.5 - 0.5 * narrow;
    for (const bell of this.bells) bell.group.position.set(bell.spec.x * sx, 0, bell.spec.z * sz);
  }

  /** The capture pose: Sunlit Third already singing, the manta banking through the front of frame. */
  private stageHero(): void {
    const reference = this.chamber.stages[0]?.reference ?? [];
    this.bells.forEach((bell, i) => {
      bell.midi = reference[i] ?? bell.midi;
      bell.ring = 1;
      bell.size = bellScale(bell.midi);
      bell.tint.copy(pitchTint(bell.midi));
      lightPips(bell);
      this.rungOrder.push(i);
    });
    this.solved = true;
    this.stage = this.chamber.stages.length;
    this.resonance = 0.62;
    // Run the sanctuary ahead so the first captured frame is already settled.
    for (let i = 0; i < 150; i++) this.update(0.04);
  }

  /* ----- play ----- */

  private later(delay: number, run: () => void): void {
    this.queue.push({ at: this.time + delay, run });
  }

  private ring(bell: Bell, strength: number, shell = false): void {
    bell.ring = Math.max(bell.ring, strength);
    const pan = THREE.MathUtils.clamp(this.v2.copy(bell.mouth).project(this.camera).x, -1, 1) * 0.7;
    this.audio.strike(`bell-${this.bells.indexOf(bell)}`, frequencyOf(bell.midi, this.chamber.tonic), strength, pan);
    if (!shell) return;
    this.shells.emit(bell.mouth, bell.tint, strength);
    this.reef.burst(bell.mouth, 14, 1.7, bell.midi % 2 ? 0.2 : 0.7);
  }

  private ping(index: number): void {
    const bell = this.bells[index];
    if (!bell) return;
    this.quietPulses = 0;
    this.pinned = index;
    this.manta.charge = 1;
    this.ring(bell, 1, true);
    this.remember(index);
    if (this.composing) return;
    // The other bells answer in sympathy, so an interval is always heard, never a lone note.
    this.bells.forEach((other, i) => {
      if (i !== index) this.later(0.16 + i * 0.05, () => this.ring(other, 0.5));
    });
  }

  private remember(index: number): void {
    this.rungOrder = [...this.rungOrder.filter((i) => i !== index), index].slice(-4);
  }

  private tune(index: number, dir: 1 | -1): void {
    const bell = this.bells[index];
    if (!bell || this.solved) return;
    const next = stepPitch(this.chamber, bell.spec, bell.midi, dir);
    if (next === bell.midi) {
      this.audio.thud();
      return;
    }
    this.quietPulses = 0;
    this.pinned = index;
    bell.midi = next;
    bell.tint.copy(pitchTint(next));
    lightPips(bell);
    this.dwell = 0;
    this.ring(bell, 0.9, true);
    this.remember(index);
    if (this.composing) return;
    this.bells.forEach((other, i) => {
      if (other !== bell && other.ring < 0.55) this.ring(other, 0.5);
      else if (other !== bell) other.ring = Math.max(other.ring, 0.6);
      if (i !== index) this.remember(i);
    });
  }

  private judge(dt: number): void {
    const stage = this.chamber.stages[this.stage];
    if (!stage || this.solved) return;
    if (!goalMet(stage.goal, this.bells.map((b) => b.midi), this.chamber.tonic)) {
      this.dwell = 0;
      return;
    }
    // A short hold lets the filaments settle, so passing through a chord does not count.
    this.dwell += dt;
    if (this.dwell < 0.85) return;
    this.dwell = 0;
    this.stage += 1;
    this.flash = 1;
    const freqs = this.bells.map((b) => frequencyOf(b.midi, this.chamber.tonic));
    this.bells.forEach((bell, i) => this.later(i * 0.07, () => this.ring(bell, 0.95, true)));
    const last = this.stage >= this.chamber.stages.length;
    this.audio.swell(freqs, last ? 7 : 3.4);
    if (!last) {
      this.opts.onStage(this.stage);
      return;
    }
    this.solved = true;
    for (const bell of this.bells) this.reef.burst(bell.mouth, 34, 3.4, 0.75);
    this.opts.onComplete(this.chamberIndex);
  }

  private nearest(within: number): number {
    let best = -1;
    let bestD = within;
    this.bells.forEach((bell, i) => {
      const d = Math.hypot(bell.group.position.x - this.manta.pos.x, bell.group.position.z - this.manta.pos.z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  private glideTo(index: number): void {
    const bell = this.bells[index];
    if (!bell) return;
    const { pos } = this.manta;
    const near = Math.hypot(pos.x - bell.group.position.x, pos.z - bell.group.position.z) < 4.2;
    const rest = perchBeside(index, pos, this.bells.map((b) => b.group.position));
    this.pinned = index;
    if (near) this.ping(index);
    this.glide = { to: new THREE.Vector3(rest.x, 0, rest.z), bell: near ? -1 : index, until: this.time + 3, since: this.time };
    bell.uniforms.uPulse.value = 1;
  }

  /* ----- frame ----- */

  private update(dt: number): void {
    this.time += dt;
    this.frame += 1;
    this.water.uTime.value = this.time;

    this.fade = damp(this.fade, this.fadeTarget, this.fadeTarget ? 2.6 : 9, dt);
    if (this.nextChamber && this.fade < 0.05) {
      const run = this.nextChamber;
      this.nextChamber = null;
      this.fadeTarget = 1;
      run();
    }
    if (this.opts.hero) this.fade = 1;
    this.studio.renderer.toneMappingExposure = EXPOSURE * this.fade * (1 - this.resonance * 0.16);

    const due = this.queue.filter((p) => p.at <= this.time);
    if (due.length) {
      this.queue = this.queue.filter((p) => p.at > this.time);
      for (const p of due) p.run();
    }

    this.updateHero(dt);
    this.updateBells(dt);
    const singing = (this.composing ? this.rungOrder : this.bells.map((_, i) => i)).flatMap((i) => {
      const bell = this.bells[i];
      return bell && bell.ring > RING_AUDIBLE ? [bell] : [];
    });
    this.filaments.update(dt, singing, this.chamber.tonic, this.opts.reducedMotion, !this.opts.hero);
    this.judge(dt);
    this.updateMood(dt);
    this.updateSchool(dt);
    this.reef.updateJellies();
    this.shells.update(dt);
    this.updateCamera(dt, false);
    this.updateHud();
    if (!this.studio.software && this.frame % 3 === 0) this.studio.renderer.shadowMap.needsUpdate = true;
  }

  private updateBells(dt: number): void {
    const near = this.nearest(REACH);
    const pinnedBell = this.bells[this.pinned];
    // A tapped bell stays selected until the player swims off, even while another is closer.
    this.active = pinnedBell ? this.pinned : near;

    if (!this.solved && !this.composing && this.time > this.nextPulse) {
      this.nextPulse = this.time + 4.6;
      const anchorBell = this.bells.find((b) => b.spec.role === "anchor");
      if (anchorBell) {
        anchorBell.uniforms.uPulse.value = 1;
        if (this.enabled && this.quietPulses > 0) {
          this.quietPulses -= 1;
          this.ring(anchorBell, 0.4);
        }
      }
    }

    this.bells.forEach((bell, i) => {
      const hold = this.opts.hero ? 1 : this.solved ? 0.62 : 0;
      bell.ring = Math.max(hold, bell.ring * Math.exp(-RING_FADE * dt) - dt * 0.02);
      const u = bell.uniforms;
      u.uRing.value = damp(u.uRing.value, bell.ring, 9, dt);
      u.uFocus.value = damp(u.uFocus.value, i === this.active && !this.opts.hero ? 1 : 0, 6, dt);
      u.uPulse.value = damp(u.uPulse.value, 0, 1.3, dt);
      u.uGold.value = damp(u.uGold.value, this.solved ? 1 : 0, 1.6, dt);
      u.uPartial.value = 4 + (bell.midi % 3) * 2;
      bell.size = damp(bell.size, bellScale(bell.midi), 7, dt);
      const breath = 1 + Math.sin(this.time * 1.3 + i) * 0.008;
      bell.crystal.scale.set(bell.size * breath, bell.size, bell.size * breath);
      bell.crystal.rotation.y = this.time * 0.1 + i;
      bell.mouth.copy(bell.group.position);
      bell.mouth.y = bell.baseY + 2.2 * bell.size;
    });
  }

  private updateMood(dt: number): void {
    this.flash = damp(this.flash, 0, 0.55, dt);
    let target = this.solved ? 0.72 : this.dwell > 0 ? 0.4 : 0;
    if (this.composing) {
      const rung = this.rungOrder.flatMap((i) => (this.bells[i] && this.bells[i].ring > 0.2 ? [this.bells[i]] : []));
      const pure = rung.every((a) => rung.every((b) => isConsonantPair(a.midi, b.midi)));
      if (rung.length > 1 && pure) target = 0.2 + rung.length * 0.1;
    }
    if (this.opts.hero) target = 0.62;
    this.resonance = damp(this.resonance, Math.min(1, target + this.flash * 0.4), target > this.resonance ? 1.8 : 0.7, dt);
    this.water.uResonance.value = this.resonance;
    this.glowLight.intensity = this.resonance * 6;
    this.sun.intensity = 3.5 * this.palette.sun;
    this.ambient.intensity = 0.62 + 0.25 * this.palette.sun;
    this.studio.bloomPass.strength = 0.4 + this.resonance * 0.04;
  }

  private updateCamera(dt: number, snap: boolean): void {
    if (this.opts.hero) {
      this.framing.hero(this.time);
      return;
    }
    this.framing.update(dt, snap, {
      bells: this.bells,
      active: this.bells[this.active],
      manta: this.manta.pos,
      controls: this.controls,
      time: this.time,
      solved: this.solved,
      attract: this.attract,
      calm: this.opts.reducedMotion,
    });
  }

  private updateHud(): void {
    if (this.opts.hero) return;
    const singing = (this.composing ? this.rungOrder.map((i) => this.bells[i]) : this.bells).flatMap((b) => (b && b.ring > RING_AUDIBLE ? [b.midi] : []));
    const bell = this.bells[this.active];
    const tunable = bell?.spec.role === "tunable" && !this.solved;
    const key = `${this.stage}|${singing.join()}|${this.active}|${bell?.midi ?? ""}|${tunable}`;
    if (key !== this.hudKey) {
      this.hudKey = key;
      this.opts.onHud({
        stage: this.stage,
        guidance: readGuidance(this.chamber, this.stage, this.bells.map((b) => b.midi), singing),
        active: bell
          ? {
              index: this.active,
              note: noteName(bell.midi),
              hz: frequencyOf(bell.midi, this.chamber.tonic),
              tunable,
              canLower: tunable && stepPitch(this.chamber, bell.spec, bell.midi, -1) !== bell.midi,
              canRaise: tunable && stepPitch(this.chamber, bell.spec, bell.midi, 1) !== bell.midi,
            }
          : null,
      });
    }
    if (bell && tunable && this.enabled) {
      this.camera.updateMatrixWorld();
      // The petals sit over the crown, which clears both the plinth and the bar at the foot of the screen.
      this.v1.copy(bell.group.position).setY(bell.baseY + 2.6 * bell.size).project(this.camera);
      this.petalsShown = true;
      this.opts.onPetals({ x: (this.v1.x * 0.5 + 0.5) * this.width, y: (0.5 - this.v1.y * 0.5) * this.height });
    } else if (this.petalsShown) {
      this.petalsShown = false;
      this.opts.onPetals(null);
    }
  }

  /* ----- quality ----- */

  /** Step the render scale down when frames run long. It never climbs back, which avoids visible hunting. */
  private adapt(raw: number): void {
    if (raw > 0.25 || this.time < 2.5) return;
    this.slowFrames = raw > 0.0225 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 1.5);
    if (this.slowFrames < 50 || this.quality <= 0.9) return;
    this.slowFrames = 0;
    this.quality = Math.max(0.9, this.quality * 0.8);
    this.applyQuality();
  }

  private applyQuality(): void {
    const { renderer, composer, maxPixelRatio } = this.studio;
    const ratio = Math.min(this.quality, window.devicePixelRatio || 1, maxPixelRatio);
    renderer.setPixelRatio(ratio);
    composer.setPixelRatio(ratio);
    const scale = (this.height * ratio) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.reef.setPointScale(scale);
  }

  /* ----- hero ----- */

  private updateHero(dt: number): void {
    const { manta, opts } = this;
    if (opts.hero) {
      manta.poseHero(this.time);
    } else {
      const near = this.bells[this.nearest(REACH)];
      manta.steer(dt, this.wish(), 2.3 + (near?.spec.lift ?? 0), this.bells, this.bells[this.pinned]);
    }
    manta.animate(dt, this.time, opts.reducedMotion, this.reef);
    this.reef.partKelp(manta.pos);
  }

  /** Velocity the player is asking for, from held keys or the current glide. */
  private wish(): THREE.Vector3 {
    const wish = this.v1.set(0, 0, 0);
    if (this.controls?.direction(wish)) {
      this.glide = null;
      this.pinned = -1;
      return wish.multiplyScalar(5.4);
    }
    if (!this.glide) return this.settle(wish);
    const { to, until, since } = this.glide;
    // Ring as soon as the bell is in reach, or when its neighbours block the way in.
    const goal = this.bells[this.glide.bell];
    const stalled = this.time - since > 0.6 && Math.hypot(this.manta.vel.x, this.manta.vel.z) < 0.4;
    if (goal && (stalled || Math.hypot(goal.group.position.x - this.manta.pos.x, goal.group.position.z - this.manta.pos.z) < REACH)) {
      const { bell } = this.glide;
      this.glide.bell = -1;
      this.ping(bell);
    }
    wish.set(to.x - this.manta.pos.x, 0, to.z - this.manta.pos.z);
    const d = wish.length();
    if (d >= 0.35 && !stalled && this.time <= until) return wish.multiplyScalar(Math.min(7.2, 1 + d * 2.1) / d);
    this.glide = null;
    return this.v1.set(0, 0, 0);
  }

  /** At rest, drift out from in front of the nearest bell so it is never hidden. */
  private settle(wish: THREE.Vector3): THREE.Vector3 {
    const { pos } = this.manta;
    const index = this.nearest(REACH);
    const bell = this.bells[index];
    if (!bell || Math.abs(pos.x - bell.group.position.x) > 2.3) return wish;
    const rest = perchBeside(index, pos, this.bells.map((b) => b.group.position));
    wish.set(rest.x - pos.x, 0, rest.z - pos.z);
    const d = wish.length();
    return d < 0.3 ? wish.set(0, 0, 0) : wish.multiplyScalar(Math.min(2.2, d * 1.6) / d);
  }

  private updateSchool(dt: number): void {
    const { hero } = this.opts;
    // The school leaves its orbit for whichever bells are singing in tune.
    let pull = 0;
    const focus = this.focus.set(0, 0, 0);
    let weight = 0;
    for (const bell of this.bells) {
      const w = Math.max(0, bell.ring - 0.25);
      focus.addScaledVector(bell.mouth, w);
      weight += w;
    }
    if (weight > 0) {
      focus.divideScalar(weight);
      pull = Math.min(1, weight * 0.45 + this.resonance);
    }
    if (hero) {
      focus.set(0.4, 5.2, -4.6);
      pull = 0.8;
    }
    this.reef.updateFish(dt, {
      focus,
      pull,
      swirl: hero ? 3.9 : 3.2 + this.bells.length * 0.45,
      avoid: [[this.manta.pos, hero ? 3 : 1.9], [this.framing.pos, hero ? 9 : 6.5]],
    });
  }

  private readonly tap = (ndc: THREE.Vector2) => {
    this.ray.setFromCamera(ndc, this.camera);
    let hit = -1;
    let best = Infinity;
    this.bells.forEach((bell, i) => {
      // Targets are bells plus their plinths, padded so they stay finger-sized at a distance.
      const center = this.v1.copy(bell.group.position).setY(bell.baseY + 0.9 * bell.size);
      const d = this.ray.ray.distanceToPoint(center);
      const reach = Math.max(1.3, this.camera.position.distanceTo(center) * 0.055);
      if (d < reach && d < best) {
        best = d;
        hit = i;
      }
    });
    if (hit >= 0) {
      this.glideTo(hit);
      return;
    }
    const ground = this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), this.v1);
    if (!ground) return;
    const r = Math.hypot(ground.x, ground.z);
    if (r > 8.4) ground.multiplyScalar(8.4 / r);
    this.pinned = -1;
    const to = ground.clone().setY(0);
    keepClear(to, this.bells.map((b) => b.group.position));
    this.glide = { to, bell: -1, until: this.time + 4, since: this.time };
  };
}
