// Scene orchestration, shrine lifecycle, input, camera, and frame loop for Lumina Grove.

import * as THREE from "three";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { createGlowParticleTexture, createSeededRng, createStudioPipeline, createStylizedEnvMap, type StudioContext } from "../shared3d/studio3d";
import {
  angleDelta,
  clonePieces,
  findFreeSpot,
  magnetize,
  notchesFor,
  placePiece,
  symmetryOf,
  traceScene,
  type Level,
  type OpticalScene,
  type Piece,
  type PieceKind,
  type TraceResult,
} from "./optics";
import { GRADE_SHADER, createGroveUniforms, type GroveUniforms } from "./shaders";
import { BEAM_Y, buildMaterials, closestPointOnAxis, type GroveMaterials } from "./geometry";
import { buildEnvironment, type PerimeterItem } from "./environment";
import { HeroController } from "./hero";
import {
  RING_R,
  RING_Y,
  animateTarget,
  buildBeams,
  buildEmitter,
  buildMonolith,
  buildPiece,
  buildRing,
  buildSparks,
  buildTarget,
  poseRing,
  uploadBeams,
  type Disposable,
  type PieceView,
  type PropContext,
  type TargetView,
} from "./props";

const FOG = "#21104c";

export interface WorldCallbacks {
  /** Selection, angle or beams changed. */
  onOptics: (trace: TraceResult, selected: Piece | null, held: boolean) => void;
  onTurn: (angle: number, held: boolean) => void;
  onIgnite: (index: number) => void;
  onSolved: () => void;
  onStep: () => void;
}

export interface WorldOptions {
  width: number;
  height: number;
  hero: boolean;
  phone: boolean;
  reducedMotion: boolean;
  callbacks: WorldCallbacks;
}

type Drag =
  | { mode: "turn"; view: PieceView; last: number; moved: boolean }
  | { mode: "move"; view: PieceView }
  | { mode: "walk" }
  | null;

export class LuminaWorld {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(34, 1, 0.5, 140);
  private readonly studio: StudioContext;
  private readonly grade: ShaderPass;
  private readonly u: GroveUniforms;
  private readonly fog: THREE.FogExp2;
  private readonly glowTex = createGlowParticleTexture(128);
  private readonly pixelScale = { value: 800 };
  private readonly opts: WorldOptions;
  private readonly rng = createSeededRng(20261224);
  private readonly mats: GroveMaterials;
  private readonly env: THREE.Texture;

  private readonly levelGroup = new THREE.Group();
  private readonly backdrop = new THREE.Group();
  private readonly perimeter: PerimeterItem[];
  private readonly swayers: THREE.Object3D[];
  private levelTrash: Disposable[] = [];
  private level: Level | null = null;
  private pieces: PieceView[] = [];
  private targets: TargetView[] = [];
  private emitterOrbs: THREE.Mesh[] = [];
  private trace: TraceResult = { segments: [], interactions: [], targets: [], solved: false };
  private traceDirty = true;
  private solvedFor = 0;
  private solvedSent = false;

  private readonly beamGeo: THREE.InstancedBufferGeometry;
  private readonly sparkGeo: THREE.BufferGeometry;
  private readonly targetLights: THREE.PointLight[] = [];
  private readonly altarLight: THREE.PointLight;
  private readonly heroLight: THREE.PointLight;
  private readonly moonLight: THREE.DirectionalLight;

  private readonly hero: HeroController;

  private readonly ring: THREE.Group;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private selected: PieceView | null = null;
  private selectedByHand = false;
  private readonly keys = new Set<string>();
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private drag: Drag = null;
  private readonly raycaster = new THREE.Raycaster();

  private width: number;
  private height: number;
  private zoom = 1;
  private zoomGoal = 1;
  private fitDistance = 18;
  private azimuth = 0;
  private pitch = 0.58;
  private readonly look = new THREE.Vector3();
  private readonly parallax = new THREE.Vector2();
  private readonly parallaxGoal = new THREE.Vector2();
  private raf = 0;
  private last = 0;
  private lastRender = 0;
  private time = 0;
  private paused = false;
  /** Title screen: the beam plays by itself and the frame slides up to clear the type. */
  private attract = false;
  private attractHome = 0;
  private lift = 0;
  private hovered: PieceView | null = null;
  private detent = 0;
  private renderScale = 1;
  private frameMs = 16;
  private sinceScale = 0;
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, opts: WorldOptions) {
    this.opts = opts;
    this.width = opts.width;
    this.height = opts.height;
    // Phones shade a 4x multisampled HDR target; start a little under native density.
    if (opts.phone && !opts.hero) this.renderScale = 0.8;
    this.u = createGroveUniforms(FOG, 0.03);
    this.fog = new THREE.FogExp2(FOG, 0.03);
    this.scene.fog = this.fog;
    this.studio = createStudioPipeline(canvas, this.scene, this.camera, {
      width: opts.width,
      height: opts.height,
      exposure: 1.06,
      bloom: { strength: 0.36, radius: 0.6, threshold: 0.9 },
    });
    this.studio.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.grade = new ShaderPass(GRADE_SHADER);
    if (this.studio.software) this.grade.enabled = false;
    // Grade before the output pass so tone mapping still runs last.
    this.studio.composer.insertPass(this.grade, this.studio.composer.passes.length - 1);
    this.env = createStylizedEnvMap(this.studio.renderer, { zenith: "#1a1050", horizon: "#b04a86", nadir: "#2a0f3e", sunColor: "#ffe2b0", sunDir: [0.3, 0.3] });
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.42;
    this.mats = buildMaterials(this.u, this.glowTex);

    // Moon behind the grove: long shadows run toward the viewer and every canopy gets a lit edge.
    this.moonLight = new THREE.DirectionalLight("#c9b2ff", 2.5);
    this.moonLight.position.copy(this.u.uMoonDir.value).multiplyScalar(24);
    this.moonLight.castShadow = !this.studio.software;
    this.moonLight.shadow.mapSize.setScalar(opts.phone ? 1024 : 2048);
    const sc = this.moonLight.shadow.camera;
    sc.left = -13;
    sc.right = 13;
    sc.top = 12;
    sc.bottom = -12;
    sc.near = 4;
    sc.far = 48;
    this.moonLight.shadow.bias = -0.0006;
    this.moonLight.shadow.normalBias = 0.04;
    this.moonLight.shadow.radius = 4;
    const fill = new THREE.DirectionalLight("#ff9a7c", 0.95);
    fill.position.set(7, 6, 10);
    this.scene.add(this.moonLight, new THREE.HemisphereLight("#9a7cf0", "#5a2c62", 1.7), fill);
    this.altarLight = new THREE.PointLight("#ffc890", 2.6, 6, 2);
    this.heroLight = new THREE.PointLight("#ffae52", 7, 5.5, 2);
    this.scene.add(this.altarLight, this.heroLight);
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight("#ffffff", 0, 5, 2);
      this.targetLights.push(l);
      this.scene.add(l);
    }

    const envRes = buildEnvironment({
      scene: this.scene,
      backdrop: this.backdrop,
      u: this.u,
      mats: this.mats,
      glowTex: this.glowTex,
      pixelScale: this.pixelScale,
      rng: this.rng,
      phone: opts.phone,
      software: this.studio.software,
    });
    this.perimeter = envRes.perimeter;
    this.swayers = envRes.swayers;
    this.scene.add(this.backdrop, this.levelGroup);

    this.beamGeo = buildBeams(this.scene, this.u);
    this.sparkGeo = buildSparks(this.scene, this.u, this.glowTex, this.pixelScale, this.rng);
    this.hero = new HeroController(this.mats, this.glowTex);
    this.scene.add(this.hero.rig.root);
    this.ringMat = new THREE.MeshBasicMaterial({ color: "#ffd48a", transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending });
    this.ring = buildRing(this.ringMat);
    this.scene.add(this.ring);
    this.applyScale();
    this.layout();
  }

  // -------------------------------------------------------------- shrine lifecycle

  private propContext(): PropContext {
    return {
      levelGroup: this.levelGroup,
      mats: this.mats,
      glowTex: this.glowTex,
      u: this.u,
      rng: this.rng,
      trash: this.levelTrash,
      emitterOrbs: this.emitterOrbs,
    };
  }

  loadLevel(level: Level, angles?: Readonly<Record<string, number>>): void {
    this.clearLevel();
    this.level = level;
    const ctx = this.propContext();
    const pieces = clonePieces(level).map((p) => ({ ...p, angle: angles?.[p.id] ?? p.angle }));
    level.emitters.forEach((e) => buildEmitter(ctx, e.x, e.z, e.angle));
    level.blockers.forEach((b, i) => buildMonolith(ctx, b.x, b.z, b.r, i));
    this.pieces = pieces.map((p) => buildPiece(ctx, p));
    this.targets = level.targets.map((t) => buildTarget(ctx, t));
    this.altarLight.position.set(level.emitters[0].x, 1.5, level.emitters[0].z);
    this.targetLights.forEach((l, i) => {
      const t = this.targets[i];
      l.intensity = 0;
      if (t) {
        l.color.copy(t.color);
        l.position.set(t.target.x, 1.35, t.target.z);
      }
    });
    this.hero.reset(level.hero.x, level.hero.z);
    this.solvedFor = 0;
    this.solvedSent = false;
    this.u.uReveal.value = this.opts.hero || this.attract ? 99 : 0;
    this.attractHome = this.pieces[0]?.goal ?? 0;
    this.traceDirty = true;
    this.retrace();
  }

  private clearLevel(): void {
    this.select(null);
    this.hovered = null;
    this.drag = null;
    this.levelGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose();
    });
    this.levelGroup.clear();
    for (const t of this.levelTrash) t.dispose();
    this.levelTrash = [];
    this.pieces = [];
    this.targets = [];
    this.emitterOrbs = [];
  }

  private opticalScene(): OpticalScene {
    const l = this.level;
    return { emitters: l?.emitters ?? [], targets: l?.targets ?? [], blockers: l?.blockers ?? [], pieces: this.pieces.map((v) => v.piece) };
  }

  private retrace(): void {
    this.trace = traceScene(this.opticalScene());
    this.traceDirty = false;
    uploadBeams(this.beamGeo, this.sparkGeo, this.trace);
    this.notify();
  }

  private notify(): void {
    this.opts.callbacks.onOptics(this.trace, this.selected?.piece ?? null, this.selected?.held ?? false);
  }

  /** Sandbox: drop a new optic on the first free patch. Returns false when the clearing is full. */
  addPiece(kind: PieceKind, id: string, mask?: number): boolean {
    const spot = findFreeSpot(this.opticalScene());
    if (!spot) return false;
    const view = buildPiece(this.propContext(), { id, kind, ...spot, angle: Math.PI / 3, mask, focal: kind === "lens" ? 3 : undefined });
    this.pieces.push(view);
    this.traceDirty = true;
    this.select(view, true);
    return true;
  }

  removeSelected(): void {
    const view = this.selected;
    if (!view) return;
    this.select(null);
    this.hovered = null;
    this.pieces = this.pieces.filter((v) => v !== view);
    view.group.traverse((o) => {
      if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose();
    });
    view.group.removeFromParent();
    this.traceDirty = true;
  }

  get pieceCount(): number {
    return this.pieces.length;
  }

  // -------------------------------------------------------------- selection and turning

  private select(view: PieceView | null, byHand = false): void {
    if (view === this.selected) {
      this.selectedByHand = this.selectedByHand || byHand;
      return;
    }
    this.selected = view;
    this.selectedByHand = byHand;
    this.notify();
  }

  private turnBy(view: PieceView, delta: number): void {
    const level = this.level;
    if (!level) return;
    view.raw += delta;
    const m = magnetize(view.raw, notchesFor(level, view.piece.id), symmetryOf(view.piece.kind));
    const clicked = m.held && !view.held;
    view.goal = m.angle;
    view.held = m.held;
    if (clicked) this.detent = 0.55;
    this.opts.callbacks.onTurn(view.goal, clicked);
  }

  /** Buttons and keys: continuous turn in radians. */
  nudge(delta: number): void {
    if (this.selected) this.turnBy(this.selected, delta);
  }

  setKey(name: string, down: boolean): void {
    if (down) this.keys.add(name);
    else this.keys.delete(name);
  }

  clearKeys(): void {
    this.keys.clear();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.keys.clear();
  }

  setAttract(on: boolean): void {
    if (on === this.attract) return;
    this.attract = on;
    const first = this.pieces[0];
    if (on || !first) return;
    first.goal = first.raw = this.attractHome;
    // Hand the player one piece with its ring already showing.
    const near = (v: PieceView) => Math.hypot(v.piece.x - this.hero.pos.x, v.piece.z - this.hero.pos.z);
    this.select(this.pieces.reduce((a, b) => (near(b) < near(a) ? b : a)), true);
  }

  // -------------------------------------------------------------- pointer

  private castPlane(x: number, y: number, height: number): THREE.Vector3 | null {
    this.raycaster.setFromCamera(new THREE.Vector2((x / this.width) * 2 - 1, 1 - (y / this.height) * 2), this.camera);
    return closestPointOnAxis(this.raycaster.ray, height, new THREE.Vector3());
  }

  /** Screen-space pick: forgiving on touch, exact enough on mouse. */
  private pick(x: number, y: number): { view: PieceView; onRing: boolean } | null {
    if (this.selected) {
      const p = this.castPlane(x, y, RING_Y);
      if (p) {
        const d = Math.hypot(p.x - this.selected.piece.x, p.z - this.selected.piece.z);
        if (Math.abs(d - RING_R) < 0.24) return { view: this.selected, onRing: true };
      }
    }
    let best: PieceView | null = null;
    let bestD = 1;
    for (const v of this.pieces) {
      this.v1.set(v.piece.x, 0.95, v.piece.z).project(this.camera);
      const sx = (this.v1.x * 0.5 + 0.5) * this.width;
      const sy = (0.5 - this.v1.y * 0.5) * this.height;
      this.v2.set(v.piece.x, 1.75, v.piece.z).project(this.camera);
      const r = Math.max(26, Math.abs((0.5 - this.v2.y * 0.5) * this.height - sy) * 1.15);
      const d = Math.hypot(x - sx, y - sy) / r;
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best ? { view: best, onRing: false } : null;
  }

  pointerDown(id: number, x: number, y: number): void {
    this.pointers.set(id, { x, y });
    if (this.pointers.size === 2) {
      this.drag = null;
      this.hero.walkGoal = null;
      this.pinch = this.pinchDistance();
      return;
    }
    if (this.pointers.size > 2 || this.paused) return;
    const hit = this.pick(x, y);
    if (hit) {
      this.select(hit.view, true);
      const p = this.castPlane(x, y, BEAM_Y);
      const sandbox = this.level?.id === "sandbox";
      if (sandbox && !hit.onRing) this.drag = { mode: "move", view: hit.view };
      else this.drag = { mode: "turn", view: hit.view, last: p ? Math.atan2(p.z - hit.view.piece.z, p.x - hit.view.piece.x) : 0, moved: false };
      this.hero.approach(hit.view.piece);
      return;
    }
    this.drag = { mode: "walk" };
    this.selectedByHand = false;
    this.walkTo(x, y);
  }

  private walkTo(x: number, y: number): void {
    const p = this.castPlane(x, y, 0);
    if (p) this.hero.walkGoal = p;
  }

  pointerMove(id: number, x: number, y: number): void {
    this.parallaxGoal.set((x / this.width) * 2 - 1, (y / this.height) * 2 - 1);
    const known = this.pointers.get(id);
    if (!known) {
      this.hovered = this.paused ? null : (this.pick(x, y)?.view ?? null);
      return;
    }
    known.x = x;
    known.y = y;
    if (this.pointers.size === 2) {
      const d = this.pinchDistance();
      if (this.pinch > 0) this.zoomBy(this.pinch / Math.max(1, d));
      this.pinch = d;
      return;
    }
    const drag = this.drag;
    if (!drag) return;
    if (drag.mode === "walk") {
      this.walkTo(x, y);
      return;
    }
    const p = this.castPlane(x, y, BEAM_Y);
    if (!p) return;
    const piece = drag.view.piece;
    if (drag.mode === "move") {
      const spot = placePiece(this.opticalScene(), piece.id, p.x, p.z);
      if (spot) {
        piece.x = spot.x;
        piece.z = spot.z;
        drag.view.group.position.set(spot.x, 0, spot.z);
        this.traceDirty = true;
      }
      return;
    }
    if (Math.hypot(p.x - piece.x, p.z - piece.z) < 0.22) return;
    const a = Math.atan2(p.z - piece.z, p.x - piece.x);
    if (drag.moved) this.turnBy(drag.view, angleDelta(a, drag.last));
    drag.moved = true;
    drag.last = a;
  }

  pointerUp(id: number): void {
    this.pointers.delete(id);
    this.hovered = null;
    this.pinch = 0;
    if (this.pointers.size === 0) {
      // Forget the unsnapped remainder so the next grab starts from what the player sees.
      if (this.drag?.mode === "turn") this.drag.view.raw = this.drag.view.goal;
      this.drag = null;
    }
  }

  private pinchDistance(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  zoomBy(f: number): void {
    this.zoomGoal = THREE.MathUtils.clamp(this.zoomGoal * f, 0.42, 1.12);
  }

  // -------------------------------------------------------------- camera

  resize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.studio.resize(this.width, this.height);
    this.applyScale();
    this.layout();
  }

  /** Trade pixels for frame rate on GPUs that cannot hold the full resolution. */
  private applyScale(): void {
    const base = Math.min(window.devicePixelRatio || 1, this.studio.maxPixelRatio);
    const ratio = this.studio.software ? base : base * this.renderScale;
    this.studio.renderer.setPixelRatio(ratio);
    this.studio.composer.setPixelRatio(ratio);
  }

  private watchFrameTime(ms: number): void {
    // Long gaps are tab switches or loading, not a slow GPU.
    if (this.opts.hero || ms > 250 || this.time < 3) return;
    this.frameMs += (ms - this.frameMs) * 0.03;
    this.sinceScale += ms;
    if (this.frameMs > 25 && this.sinceScale > 2500 && this.renderScale * Math.min(window.devicePixelRatio || 1, 2) > 0.98) {
      this.renderScale *= 0.82;
      this.sinceScale = 0;
      this.applyScale();
      this.layout();
    }
  }

  /** Portrait screens look down the long axis so the clearing fills the frame. */
  private layout(): void {
    const aspect = this.width / this.height;
    const portrait = aspect < 0.95;
    this.azimuth = portrait ? -Math.PI / 2 : 0;
    this.pitch = portrait ? 0.68 : 0.52;
    this.camera.clearViewOffset();
    this.camera.fov = portrait ? 44 : 34;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.backdrop.rotation.y = this.azimuth;

    // Smallest distance at which the whole board, with headroom for HUD bars, stays inside the frame.
    const corners: THREE.Vector3[] = [];
    for (const x of [-6.9, 6.9]) for (const z of [-4.2, 4.3]) corners.push(new THREE.Vector3(x, 0.2, z), new THREE.Vector3(x, 1.7, z));
    let lo = 6;
    let hi = 60;
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      this.placeCamera(mid, new THREE.Vector3(0, 0.6, portrait ? 0 : -0.35));
      this.camera.updateMatrixWorld();
      const ok = corners.every((c) => {
        const p = this.v1.copy(c).project(this.camera);
        return Math.abs(p.x) < 0.96 && p.y < 0.8 && p.y > -0.84;
      });
      if (ok) hi = mid;
      else lo = mid;
    }
    this.fitDistance = hi;
    const density = 0.52 / hi;
    this.fog.density = density;
    this.u.uFogDensity.value = density;
    const dpr = this.studio.renderer.getPixelRatio();
    this.pixelScale.value = (this.height * dpr) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    const grade = this.grade.uniforms;
    grade.uTexel.value.set(1 / (this.width * dpr), 1 / (this.height * dpr));
    grade.uBlur.value = Math.min(9, this.height * dpr * 0.0062);
    grade.uFocus.value = portrait ? 0.48 : 0.44;
    grade.uBand.value = portrait ? 0.4 : 0.33;

    // Nothing tall may stand between the lens and the board.
    const cx = Math.sin(this.azimuth);
    const cz = Math.cos(this.azimuth);
    for (const p of this.perimeter) {
      const toward = p.x * cx + p.z * cz;
      const across = Math.abs(p.x * cz - p.z * cx);
      p.group.visible = !(toward > 2 && across < 11);
    }
    if (this.opts.hero) for (const p of this.perimeter) p.group.visible = p.z < 3;
  }

  private placeCamera(distance: number, look: THREE.Vector3, yaw = 0, lift = 0): void {
    const a = this.azimuth + yaw;
    const p = this.pitch + lift;
    this.camera.position.set(look.x + Math.sin(a) * Math.cos(p) * distance, look.y + Math.sin(p) * distance, look.z + Math.cos(a) * Math.cos(p) * distance);
    this.camera.lookAt(look);
  }

  private updateCamera(dt: number): void {
    if (this.opts.hero) {
      this.heroCamera();
      return;
    }
    this.zoom += (this.zoomGoal - this.zoom) * (1 - Math.exp(-dt * 8));
    // The closer the player zooms, the more the camera belongs to the hero.
    const follow = THREE.MathUtils.clamp(0.1 + (1 - this.zoom) * 1.7, 0.1, 1);
    const portrait = this.azimuth !== 0;
    const goal = this.v1.set(this.hero.pos.x * follow, 0.6, (portrait ? 0 : -0.35) * (1 - follow) + this.hero.pos.z * follow);
    if (this.time < 0.1) this.look.copy(goal);
    this.look.lerp(goal, 1 - Math.exp(-dt * 2.6));
    this.parallax.lerp(this.parallaxGoal, 1 - Math.exp(-dt * 2.5));
    const k = this.opts.reducedMotion ? 0 : 1;
    const drift = Math.sin(this.time * 0.22) * 0.012 * k;
    // Slow push-in while a shrine wakes.
    const intro = this.opts.reducedMotion ? 0 : Math.exp(-this.u.uReveal.value * 0.16) * 0.07;
    this.placeCamera(this.fitDistance * this.zoom * (1 + intro), this.look, this.parallax.x * 0.035 * k + drift, this.parallax.y * 0.018 * k);
    this.lift += ((this.attract ? 1 : 0) - this.lift) * (this.time < 0.1 ? 1 : 1 - Math.exp(-dt * 5));
    // Portrait always rides a little low, so maple crowns close the top of the frame.
    const rise = (portrait ? 0.1 : 0) + this.lift * (portrait ? 0.025 : 0.075);
    if (rise > 0.0005) this.camera.setViewOffset(this.width, this.height, 0, this.height * rise, this.width, this.height);
    else if (this.camera.view?.enabled) this.camera.clearViewOffset();
  }

  private heroCamera(): void {
    const aspect = this.width / this.height;
    this.camera.fov = aspect < 1 ? 52 : 36;
    this.camera.updateProjectionMatrix();
    const sway = this.opts.reducedMotion ? 0 : Math.sin(this.time * 0.3) * 0.12;
    this.camera.position.set(0.7 + sway, 5.3, 9.3);
    this.camera.lookAt(-0.15, 1.2, -1.2);
    this.fog.density = 0.034;
    this.u.uFogDensity.value = 0.034;
  }

  // -------------------------------------------------------------- frame

  start(): void {
    this.last = performance.now();
    this.lastRender = 0;
    const tick = (now: number) => {
      this.raf = requestAnimationFrame(tick);
      if (this.studio.software && this.lastRender > 0 && now - this.lastRender < 120) return;
      this.lastRender = now;
      this.watchFrameTime(now - this.last);
      // The first frame's timestamp can predate start(), and a negative step would fling the camera out.
      const dt = THREE.MathUtils.clamp((now - this.last) / 1000, 0, 0.05);
      this.last = now;
      this.update(dt);
      this.studio.composer.render(dt);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private update(dt: number): void {
    this.time += dt;
    this.u.uTime.value = this.time;
    if (!this.paused) this.u.uReveal.value = Math.min(99, this.u.uReveal.value + dt * 13);

    if (!this.paused) {
      const spin = (this.keys.has("ccw") ? -1 : 0) + (this.keys.has("cw") ? 1 : 0);
      // Rest in the notch for a moment, so a held key can be released on the alignment.
      this.detent = spin ? Math.max(0, this.detent - dt) : 0;
      if (spin && this.selected && this.detent === 0) this.turnBy(this.selected, spin * dt * 0.7);
      this.autoSelect();
    }
    this.hero.update({
      dt,
      time: this.time,
      azimuth: this.azimuth,
      keys: this.keys,
      heroMode: this.opts.hero,
      selectedPiece: this.selected?.piece ?? null,
      pieces: this.pieces,
      targets: this.targets,
      level: this.level,
      heroLight: this.heroLight,
      playerPosUniform: this.u.uPlayerPos.value,
      onStep: this.opts.callbacks.onStep,
    });

    if (this.attract && this.pieces[0] && !this.opts.reducedMotion) this.pieces[0].goal = this.attractHome + Math.sin(this.time * 0.45) * 0.09;
    for (const v of this.pieces) {
      const d = v.goal - v.piece.angle;
      if (d === 0) continue;
      const settle = Math.abs(d) < 0.0004;
      v.piece.angle = settle ? v.goal : v.piece.angle + d * (1 - Math.exp(-dt * 18));
      v.turner.rotation.y = -v.piece.angle;
      this.traceDirty = true;
    }
    if (this.traceDirty) this.retrace();
    this.updateTargets(dt);
    poseRing(this.ring, this.ringMat, this.paused || this.opts.hero ? null : (this.selected ?? this.hovered), this.selected !== null, this.time);

    for (const s of this.swayers) {
      const p = s.userData.sway as number;
      s.rotation.z = Math.sin(this.time * 0.9 + p) * 0.05;
      s.rotation.x = Math.cos(this.time * 0.7 + p) * 0.04;
    }
    for (const o of this.emitterOrbs) o.rotation.y = this.time * 0.25;
    this.mats.capGlow.emissiveIntensity = 0.4 + Math.sin(this.time * 1.4) * 0.1;
    this.updateCamera(dt);
  }

  private autoSelect(): void {
    if (this.drag) return;
    if (this.hero.vel.lengthSq() < 0.4) return;
    // A piece chosen by hand stays chosen until the player steers somewhere else.
    if (this.selectedByHand && !["up", "down", "left", "right"].some((k) => this.keys.has(k))) return;
    let best: PieceView | null = null;
    let bestD = 1.75;
    for (const v of this.pieces) {
      const d = Math.hypot(v.piece.x - this.hero.pos.x, v.piece.z - this.hero.pos.z);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    this.select(best);
  }

  private updateTargets(dt: number): void {
    const revealed = this.u.uReveal.value > 22 || this.solvedSent;
    this.targets.forEach((t, i) => {
      const state = this.trace.targets[i];
      const want = revealed && state ? state.charge : 0;
      t.charge += (want - t.charge) * (1 - Math.exp(-dt * 5));
      const lit = revealed && !!state?.lit;
      if (lit && !t.lit) {
        // Capture mode opens on the settled glow, with no ignition flash to wash out the shot.
        t.litAt = this.opts.hero ? -99 : this.time;
        if (!this.opts.hero && !this.attract) this.opts.callbacks.onIgnite(i);
      }
      t.lit = lit;
      animateTarget(t, i, this.time, this.targetLights[i]);
    });
    if (this.level?.id === "sandbox" || this.opts.hero || this.attract) return;
    this.solvedFor = revealed && this.trace.solved ? this.solvedFor + dt : 0;
    if (this.solvedFor > 0.55 && !this.solvedSent) {
      this.solvedSent = true;
      this.opts.callbacks.onSolved();
    }
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.clearLevel();
    this.scene.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      if (o instanceof THREE.Sprite) o.material.dispose();
    });
    for (const m of Object.values(this.mats)) {
      if (m instanceof THREE.MeshStandardMaterial) m.map?.dispose();
      m.dispose();
    }
    this.moonLight.shadow.dispose();
    this.glowTex.dispose();
    this.grade.dispose();
    this.studio.dispose(this.scene);
  }
}
