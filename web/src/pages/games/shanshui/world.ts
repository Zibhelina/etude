// The worlds of Shanshui: the living valley of Journey and the dedicated stages of the other modes. Scene assembly, light,
// mirror pass, camera, and the awakening that ties the valley together.

import * as THREE from "three";
import { createStudioPipeline, createStylizedEnvMap, type StudioContext } from "../shared3d/studio3d";
import type { GameMode } from "./modes";
import { calmMotion } from "./motion";
import { createPalette, createSharedUniforms, createSkyDomeMaterial, samplePalette, type SharedUniforms } from "./shaders";
import { AWAKENING_KEYS, createEmptyAwakening, type AwakeningKey, type ChapterId, type Point2D, type StrokeTemplate, type WorldAwakening, type WorldTriggerEvent } from "./types";
import { buildDemonArenaStage } from "./stage-demons";
import { buildMarketStage } from "./stage-market";
import { buildStudyStage } from "./stage-study";
import { SITE, buildShanshuiArchitecture, damp, type ShanshuiArchitecture } from "./world-architecture";
import { LABEL_LAYER } from "./world-actor-kit";
import { buildShanshuiActors, type DemonVisual, type ShanshuiActors } from "./world-demons";
import { buildShanshuiFX, type ShanshuiFX } from "./world-fx";
import { buildShanshuiAirInk, type ShanshuiAirInk } from "./world-ink";
import { buildShanshuiLandscape, type ShanshuiLandscape } from "./world-landscape";
import type { AmbientMoment, LanternVisual } from "./world-lanterns";
import type { ScenarioStage } from "./world-stage";

export type CameraPreset = "hero" | "calligraphy" | "tone" | "panorama";

const { clamp, lerp } = THREE.MathUtils;
const FOV = 42;
/** Aspect the shots are composed for; narrower windows widen the lens to keep both landmarks in view. */
const COMPOSED_ASPECT = 1.5;

interface Shot {
  eye: THREE.Vector3;
  target: THREE.Vector3;
}

const shot = (eye: [number, number, number], target: [number, number, number]): Shot => ({ eye: new THREE.Vector3(...eye), target: new THREE.Vector3(...target) });

const SHOTS: Readonly<Record<CameraPreset, Shot>> = {
  hero: shot([0, 7.6, 30.5], [0, 7.5, 0]),
  calligraphy: shot([-1.6, 6.3, 19], [1.6, 5.3, -1]),
  tone: shot([-0.6, 6.6, 25], [0.6, 11.6, -8]),
  panorama: shot([-7, 15.5, 42], [1, 6.5, -8]),
};

type StageMode = Exclude<GameMode, "journey">;

const STAGES: Readonly<Record<StageMode, (software: boolean) => ScenarioStage>> = { demons: buildDemonArenaStage, listen: buildStudyStage, lanterns: buildMarketStage };
/** The drama of a stage nobody is playing on yet, as the entry screen shows it. */
const RESTING_DRAMA: Readonly<Record<StageMode, number>> = { demons: 0.3, listen: 0.6, lanterns: 1 };
/** The views a player can pick by hand, as a change to a stage's own framing: share of the distance, and metres the gaze lifts. */
const STAGE_VIEWS: Partial<Readonly<Record<CameraPreset, { reach: number; lift: number }>>> = {
  calligraphy: { reach: 0.82, lift: 0 }, tone: { reach: 1, lift: 1.7 }, panorama: { reach: 1.14, lift: 0.5 },
};
/** Metres the eye may swing sideways on a stage before it runs into walls, shopfronts or crags. */
const STAGE_SWING = 4.6;
/** What a gust of petals swirls about in the study: the courtyard beyond the moon window. */
const COURTYARD = new THREE.Vector3(-0.8, 0, -13);

/** A chapter's own corner of the valley and the light it is seen in. */
interface Biome {
  /** Replaces the hero shot. */
  vista: Shot;
  /** Added to every working shot, small enough to keep the scroll readable. */
  offset: Shot;
  tint: THREE.Color;
  /** Multiplies the fog density. */
  haze: number;
}

const biome = (vista: Shot, offset: Shot, tint: string, haze: number): Biome => ({ vista, offset, tint: new THREE.Color(tint), haze });

const BIOMES: Readonly<Record<ChapterId, Biome>> = {
  dawn: biome(shot([-5, 6.2, 31], [3, 8, -4]), shot([-1.6, 0.4, 1], [0.6, 0.3, 0]), "#ffe9d6", 1.25),
  grove: biome(shot([-3.5, 4.2, 21], [-12.5, 5.4, 4]), shot([5.6, -0.9, -1.4], [-2.6, 0.2, 0]), "#e6ffd8", 1.05),
  bond: biome(shot([3.4, 2.5, 18.5], [-4.6, 3.1, 1]), shot([3.2, -3.4, -0.6], [-1.9, -0.5, 0]), "#ffe0e0", 0.9),
  sky: biome(shot([-1.5, 6.5, 12], [-12.6, 10.4, -31]), shot([6.4, 1.6, 0.6], [-2.4, 1.3, -2]), "#cfe2f4", 1.2),
  echo: biome(shot([-3.5, 4.4, 19.5], [5.2, 7.6, -3]), shot([-5.4, -1.6, -0.4], [2, 0.8, 0]), "#ffdcb8", 0.95),
  verse: biome(shot([-13, 23, 35], [1.5, 9.5, -16]), shot([-2.6, 5.4, 3.2], [0.7, 0.2, 0]), "#dde4ff", 0.72),
};

const BLOOM = 0.56;
const BLOOM_THRESHOLD = 0.72;
/** Metres from the middle of the scene to the sun or moon that casts its shadows. */
const KEY_DISTANCE = 60;
const NEUTRAL = new THREE.Color("#ffffff");

/** The cover: golden hour with the festival awake and the weather held back. */
const HERO_AWAKENING: WorldAwakening = {
  elements: {
    mountains: 1, river: 1, sun: 1, moon: 0, lanterns: 1, bamboo: 1, braziers: 0.8, blossoms: 1, bridgeGlow: 0.3,
    rain: 0, wind: 0.18, snow: 0, cranes: 1, koi: 1, skyLanterns: 0,
  },
  overall: 1,
  timeOfDay: 0.47,
};

interface LiveAwakening extends WorldAwakening {
  elements: Record<AwakeningKey, number>;
  overall: number;
  timeOfDay: number;
}

const liveCopy = (a: WorldAwakening): LiveAwakening => ({ elements: { ...a.elements }, overall: a.overall, timeOfDay: a.timeOfDay });

export class ShanshuiWorld {
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly studio: StudioContext;
  private readonly uniforms: SharedUniforms = createSharedUniforms();
  private readonly palette = createPalette();
  private readonly landscape: ShanshuiLandscape;
  private readonly architecture: ShanshuiArchitecture;
  private readonly fx: ShanshuiFX;
  private readonly airInk: ShanshuiAirInk;
  private readonly actors: ShanshuiActors;
  private readonly key: THREE.DirectionalLight;
  private readonly fill: THREE.HemisphereLight;
  private readonly fog: THREE.FogExp2;
  private readonly environments: readonly [THREE.Texture, THREE.Texture];
  private readonly mirror: THREE.WebGLRenderTarget | null;
  private readonly mirrorCamera = new THREE.PerspectiveCamera();
  private readonly heroCapture: boolean;
  private readonly calm: boolean;
  /** A touch device with a real GPU: same scene, fewer pixels. */
  private readonly mobile: boolean;

  /** Built the first time their mode is chosen, and kept until the world goes. */
  private readonly stages = new Map<StageMode, ScenarioStage>();
  private scenario: GameMode = "journey";
  /** The stage on show, or null in the valley. */
  private stage: ScenarioStage | null = null;
  private stageIntensity = 0;
  private stageExtraCount = 0;
  /** Where the brush rests in this scenario, and the one its ink belongs to. */
  private readonly brushRest = SITE.brush.clone();
  private inkOwner: GameMode = "journey";

  private readonly live: LiveAwakening;
  private goal: WorldAwakening;
  private preset: CameraPreset = "hero";
  private biome: ChapterId | null = null;
  private readonly mood = { tint: new THREE.Color("#ffffff"), haze: 1 };
  private readonly eye = SHOTS.hero.eye.clone();
  private readonly target = SHOTS.hero.target.clone();
  private readonly orbit = { yaw: 0, pitch: 0, wantYaw: 0, wantPitch: 0 };
  /** Share of the picture the view is shifted by, right and down, to clear the interface. */
  private readonly frame = { x: 0, y: 0, wantX: 0, wantY: 0 };
  private readonly size = { w: 1, h: 1 };
  private elapsed = 0;
  private brushActivity = 0;
  private readonly brushGoal = SITE.brush.clone();
  /** The player's pointer over the pad. `since` counts the seconds the brush has been following the same thing. */
  private readonly pen = { x: 0.5, y: 0.5, over: false, down: false, since: 0 };
  private guided = false;
  private readonly pose = { activity: 0, paint: 0, leanX: 0, leanY: 0 };
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, width: number, height: number, opts: { heroCapture?: boolean } = {}) {
    this.heroCapture = opts.heroCapture ?? false;
    this.calm = calmMotion();
    const coarse = !this.heroCapture && typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
    this.camera = new THREE.PerspectiveCamera(FOV, width / Math.max(1, height), 0.2, 260);
    this.studio = createStudioPipeline(canvas, this.scene, this.camera, {
      width,
      height,
      exposure: 1.12,
      bloom: { strength: BLOOM, radius: 0.52, threshold: BLOOM_THRESHOLD },
      ...(coarse ? { maxPixelRatio: 1.5, bloomResolutionScale: 0.5 } : {}),
    });
    const { renderer, software } = this.studio;
    this.mobile = coarse && !software;

    this.fog = new THREE.FogExp2("#d3d2ae", 0.0098);
    this.scene.fog = this.fog;
    this.environments = [
      createStylizedEnvMap(renderer, { zenith: "#5f9f9c", horizon: "#f4d7a0", nadir: "#4f6f58", sunColor: "#ffe0a0", sunDir: [0.68, 0.3] }),
      createStylizedEnvMap(renderer, { zenith: "#0f2038", horizon: "#2d4a63", nadir: "#0d1e2b", sunColor: "#9cc0ea", sunDir: [0.4, 0.22] }),
    ];
    this.scene.environment = this.environments[0];

    const sky = new THREE.Mesh(new THREE.SphereGeometry(200, 48, 32), createSkyDomeMaterial(this.uniforms));
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    this.scene.add(sky);

    this.key = new THREE.DirectionalLight("#ffd092", 3);
    this.key.target.position.set(0, 0, 2);
    this.key.castShadow = !software;
    this.key.shadow.mapSize.setScalar(this.mobile ? 1024 : 2048);
    this.key.shadow.radius = 4;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.05;
    const lens = this.key.shadow.camera;
    [lens.left, lens.right, lens.top, lens.bottom, lens.near, lens.far] = [-27, 27, 24, -20, 10, 110];
    this.fill = new THREE.HemisphereLight("#cfe9dc", "#6f7f4e", 1.2);
    this.scene.add(this.key, this.key.target, this.fill);

    this.landscape = buildShanshuiLandscape(this.scene, this.uniforms, software);
    this.architecture = buildShanshuiArchitecture(this.scene, software);
    // The brush serves more than the valley, so it hangs from the scene itself.
    this.scene.add(this.architecture.brushGroup);
    this.fx = buildShanshuiFX(this.scene, software);
    this.airInk = buildShanshuiAirInk(this.scene);
    this.actors = buildShanshuiActors(this.scene, software);
    this.actors.showCast("journey");
    this.camera.layers.enable(LABEL_LAYER);

    // CPU rasterizers cannot afford a second scene pass; the river falls back to reflecting the sky gradient.
    this.mirror = software ? null : new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: this.mobile ? 0 : 2 });
    if (this.mirror) {
      this.uniforms.uReflection.value = this.mirror.texture;
      this.uniforms.uReflectionOn.value = 1;
    }

    this.goal = this.heroCapture ? HERO_AWAKENING : createEmptyAwakening();
    this.live = liveCopy(this.goal);
    this.resize(width, height);
    this.applyLight();
  }

  /** Whether a mode's world is already built, so that showing it costs nothing. */
  hasScenario(mode: GameMode): boolean {
    return mode === "journey" || this.heroCapture || this.stages.has(mode);
  }

  /** Cuts to a mode's own world. The cover always shows the valley. */
  setScenario(mode: GameMode): void {
    if (this.disposed || this.heroCapture || mode === this.scenario) return;
    this.scenario = mode;
    this.stageExtraCount = 0;
    if (mode === "journey") this.stage = null;
    else {
      this.stage = this.stages.get(mode) ?? this.raiseStage(mode);
      this.stageIntensity = RESTING_DRAMA[mode];
    }
    for (const [of, stage] of this.stages) stage.group.visible = of === mode;
    const valley = mode === "journey";
    this.landscape.group.visible = this.architecture.group.visible = this.fx.group.visible = valley;
    this.actors.showCast(mode);

    const origin = this.stage?.inkOrigin ?? [SITE.brush.x, SITE.brush.y, SITE.brush.z] as const;
    const scale = this.stage?.inkScale ?? 1;
    const { brushGroup } = this.architecture;
    this.airInk.setOrigin(origin, scale);
    this.airInk.group.visible = this.inkOwner === mode;
    this.brushRest.set(...origin);
    this.brushGoal.copy(this.brushRest);
    this.brushActivity = 0;
    brushGroup.position.copy(this.brushRest);
    brushGroup.scale.setScalar(scale);
    brushGroup.visible = mode !== "lanterns";

    // A cut: gliding from one world's camera to another's would fly through walls.
    const o = this.orbit;
    o.yaw = o.pitch = o.wantYaw = o.wantPitch = 0;
    const framing = this.framing();
    this.eye.copy(framing.eye);
    this.target.copy(framing.target);
    this.studio.bloomPass.threshold = this.stage?.lighting.bloomThreshold ?? BLOOM_THRESHOLD;
    this.applyLight();
  }

  /** How tense the stage is, 0..1, and a count it may show: the canal lights one stone lamp for each. */
  setStageProgress(intensity: number, extraCount = 0): void {
    this.stageIntensity = clamp(intensity, 0, 1);
    this.stageExtraCount = extraCount;
  }

  /** Eases towards `next`, or jumps when `instant`. The cover shot keeps its own fixed light. */
  setAwakening(next: WorldAwakening, instant = false): void {
    if (this.heroCapture) return;
    this.goal = next;
    if (!instant) return;
    Object.assign(this.live, liveCopy(next));
    this.applyLight();
  }

  setCameraPreset(preset: CameraPreset): void {
    if (this.heroCapture) return;
    this.preset = preset;
    this.orbit.wantYaw = this.orbit.wantPitch = 0;
  }

  /** Moves the camera to a chapter's part of the valley, or back to the shared view with null. */
  setBiome(biome: ChapterId | null): void {
    if (this.heroCapture || biome === this.biome) return;
    this.biome = biome;
    this.orbit.wantYaw = this.orbit.wantPitch = 0;
  }

  syncDemons(demons: readonly DemonVisual[], lockedId: number | null): void {
    if (!this.disposed) this.actors.syncDemons(demons, lockedId);
  }

  /** Throws the finished character at a demon. `destroyed` marks the blow that seals it for good. */
  fireDemonProjectile(demonId: number, char: string, destroyed: boolean): void {
    if (this.disposed) return;
    this.brushActivity = 1;
    this.actors.fireProjectile(demonId, char, destroyed, this.architecture.brushGroup.position);
  }

  triggerQiThunder(): void {
    if (!this.disposed) this.actors.triggerQiThunder();
  }

  syncLanterns(lanterns: readonly LanternVisual[], activeId: number | null): void {
    if (!this.disposed) this.actors.syncLanterns(lanterns, activeId);
  }

  triggerFireworks(count = 3): void {
    if (!this.disposed) this.actors.triggerFireworks(count);
  }

  triggerAmbientLife(kind: AmbientMoment): void {
    if (!this.disposed) this.actors.triggerAmbientLife(kind, this.scenario === "listen" ? COURTYARD : undefined);
  }

  /** Drag distance in CSS pixels. */
  orbitBy(dx: number, dy: number): void {
    if (this.heroCapture) return;
    const wide = this.stage ? Math.min(0.62, STAGE_SWING / this.eye.distanceTo(this.target)) : 0.62;
    this.orbit.wantYaw = clamp(this.orbit.wantYaw - dx * 0.0032, -wide, wide);
    this.orbit.wantPitch = clamp(this.orbit.wantPitch + dy * 0.0022, -0.12, 0.34);
  }

  /** Fractions of the width and height covered on the right and at the bottom; the valley recentres in what is left. */
  setCovered(right: number, bottom: number): void {
    if (this.heroCapture) return;
    this.frame.wantX = clamp(right, 0, 0.8) / 2;
    this.frame.wantY = clamp(bottom, 0, 0.8) / 2;
  }

  triggerEvent(ev: WorldTriggerEvent): void {
    if (this.disposed) return;
    // The valley's own effects would pile up unseen behind a stage.
    if (!this.stage) this.fx.triggerEvent(ev);
    if (ev.kind === "stroke-spark") {
      this.brushActivity = 1;
      this.brushGoal.copy(this.airInk.normToWorld(ev.normX, ev.normY, 0.3));
    } else if (ev.kind === "forge-flash" || ev.kind === "talisman-launch") {
      this.brushActivity = 1;
    } else if (ev.kind === "mist-ripple" || ev.kind === "awaken") {
      this.uniforms.uRippleTime.value = 0;
      const at = ev.kind === "awaken" && ev.element === "bridgeGlow" ? [-5, 2.4] : [1, 6.5];
      this.uniforms.uRippleCenter.value.set(at[0], at[1]);
    }
  }

  /** The pointer over the pad, in pad coordinates. While `down`, `livePoints` is the stroke so far. */
  setBrushInput(normX: number, normY: number, down: boolean, livePoints?: readonly Point2D[]): void {
    if (this.disposed || this.heroCapture) return;
    const { pen } = this;
    if (down !== pen.down) pen.since = 0;
    [pen.x, pen.y, pen.over, pen.down] = [normX, normY, true, down];
    if (down && livePoints) {
      this.claimInk();
      this.airInk.setLiveStroke(livePoints);
    }
    // Accepted ink is already committed by now; whatever is left was abandoned.
    else if (!down) this.airInk.rejectStroke();
  }

  /** The pointer left the pad, or its stroke was taken away. */
  releaseBrush(): void {
    this.setBrushInput(this.pen.x, this.pen.y, false);
    this.pen.over = false;
  }

  commitAirStroke(points: readonly Point2D[]): void {
    if (this.disposed) return;
    this.claimInk();
    this.airInk.commitStroke(points);
  }

  rejectAirStroke(): void {
    if (!this.disposed) this.airInk.rejectStroke();
  }

  clearAirInk(): void {
    if (!this.disposed) this.airInk.clearAll();
  }

  ascendAirInk(): void {
    if (!this.disposed) this.airInk.ascendAndDissolve();
  }

  /** The guide the idle brush demonstrates, or null to leave it at rest. */
  setGhostStroke(template: StrokeTemplate | null): void {
    if (this.disposed || this.heroCapture) return;
    if (template) this.claimInk();
    this.airInk.setGhostStroke(template);
    this.guided = template !== null;
    this.pen.since = 0;
  }

  step(dt: number): void {
    if (this.disposed) return;
    const h = clamp(dt, 0, 0.1);
    this.elapsed += h;
    this.uniforms.uTime.value = this.elapsed;
    this.uniforms.uRippleTime.value += h;

    const ease = damp(1.5, h);
    for (const k of AWAKENING_KEYS) this.live.elements[k] += (this.goal.elements[k] - this.live.elements[k]) * ease;
    this.live.overall += (this.goal.overall - this.live.overall) * ease;
    this.live.timeOfDay += (this.goal.timeOfDay - this.live.timeOfDay) * damp(0.7, h);
    const mood = this.biome ? BIOMES[this.biome] : null;
    this.mood.tint.lerp(mood?.tint ?? NEUTRAL, damp(1.7, h));
    this.mood.haze += ((mood?.haze ?? 1) - this.mood.haze) * damp(1.7, h);
    this.applyLight();

    this.airInk.update(h, this.elapsed);
    this.moveBrush(h);
    // Drives the brush as well, wherever it is.
    this.architecture.update(h, this.elapsed, this.live, this.pose);
    if (this.stage) this.stage.update(h, this.elapsed, this.stageIntensity, this.stageExtraCount);
    else {
      this.landscape.update(h, this.elapsed, this.live);
      this.fx.update(h, this.elapsed, this.live);
    }
    this.moveCamera(h);
    this.actors.update(h, this.elapsed, this.camera);
    this.studio.bloomPass.strength = (this.stage?.lighting.bloomStrength ?? BLOOM) + 0.75 * this.actors.flash();
    if (!this.stage) this.renderMirror();
    this.studio.composer.render(h);
  }

  resize(width: number, height: number): void {
    if (this.disposed) return;
    const [w, h] = [Math.max(1, width), Math.max(1, height)];
    this.size.w = w;
    this.size.h = h;
    this.camera.aspect = w / h;
    const narrow = Math.max(1, COMPOSED_ASPECT / this.camera.aspect);
    const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * Math.min(narrow, 1.9));
    this.camera.fov = THREE.MathUtils.radToDeg(half * 2);
    this.applyFrame();
    this.studio.resize(w, h);
    const scale = Math.min(1, 1100 / w) * (this.mobile ? 0.28 : 0.85);
    this.mirror?.setSize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const stage of this.stages.values()) stage.dispose();
    this.stages.clear();
    this.stage = null;
    // Its owner frees what hangs from its group.
    this.architecture.group.add(this.architecture.brushGroup);
    this.landscape.dispose();
    this.architecture.dispose();
    this.fx.dispose();
    this.airInk.dispose();
    this.actors.dispose();
    this.mirror?.dispose();
    this.key.dispose();
    this.fill.dispose();
    for (const t of this.environments) t.dispose();
    this.studio.dispose(this.scene);
    this.scene.clear();
  }

  private raiseStage(mode: StageMode): ScenarioStage {
    const stage = STAGES[mode](this.studio.software);
    this.scene.add(stage.group);
    this.stages.set(mode, stage);
    return stage;
  }

  /** Ink stays with the scenario it was written in, out of sight while another one is previewed. */
  private claimInk(): void {
    this.inkOwner = this.scenario;
    this.airInk.group.visible = true;
  }

  /** Carries the bristle tip to what it is painting, demonstrating or hovering over, and leans the shaft into the motion. */
  private moveBrush(h: number): void {
    const { pen, pose, guided } = this;
    this.brushActivity *= Math.exp(-2.6 * h);
    if (this.brushActivity < 0.12) this.brushGoal.copy(this.brushRest);
    const idle = this.airInk.group.visible ? this.airInk.getBrushTarget(this.elapsed) : null;
    const waiting = !pen.down && !guided && !pen.over;
    const goal = pen.down ? this.airInk.normToWorld(pen.x, pen.y)
      : guided && idle ? idle
      : pen.over ? this.airInk.normToWorld(pen.x, pen.y, 0.4)
      : this.brushActivity >= 0.12 ? this.brushGoal.clone()
      : idle ?? this.brushGoal.clone();
    if (waiting) goal.y += 0.22 * Math.sin(this.elapsed * 1.15);

    // It flies in, then holds on exactly: a brush that trails its own ink looks broken.
    pen.since += h;
    const hold = pen.down ? THREE.MathUtils.smoothstep(pen.since, 0, 0.12) : guided ? THREE.MathUtils.smoothstep(pen.since, 0.1, 0.7) : 0;
    const brush = this.architecture.brushGroup.position;
    const from = brush.clone();
    brush.lerp(goal, Math.max(hold, damp(pen.down ? 30 : 9, h)));

    const speed = h > 0 ? 1 / h : 0;
    const ease = damp(9, h);
    pose.leanX += (clamp((brush.x - from.x) * speed * 0.07, -0.5, 0.5) - pose.leanX) * ease;
    pose.leanY += (clamp((brush.y - from.y) * speed * 0.06, -0.4, 0.4) - pose.leanY) * ease;
    pose.paint += ((waiting && !idle ? 0 : 1) - pose.paint) * damp(7, h);
    pose.activity = Math.max(this.brushActivity, pen.down ? 0.42 : guided ? 0.16 : 0);
  }

  /** A stage brings its own fixed light; the brush, ink and actors are lit by it too. */
  private applyStageLight({ lighting: l }: ScenarioStage): void {
    const { uniforms: u, key, fill, fog } = this;
    u.uNight.value = l.night;
    u.uSunGlow.value = u.uMoonGlow.value = u.uRain.value = 0;
    u.uZenith.value.set(l.zenith);
    u.uHorizon.value.set(l.horizon);
    u.uHorizonCool.value.set(l.coolHorizon);
    u.uNadir.value.set(l.nadir);
    u.uFogColor.value.set(l.fogColor);
    u.uFogDensity.value = l.fogDensity;
    key.color.set(l.keyColor);
    key.intensity = l.keyIntensity;
    u.uLightColor.value.copy(key.color).multiplyScalar(l.keyIntensity);
    // Pushed out along its direction, so the whole stage falls between the shadow camera's planes.
    key.position.set(...l.keyPos).setLength(KEY_DISTANCE);
    fill.color.set(l.fillSky);
    fill.groundColor.set(l.fillGround);
    fill.intensity = l.fillIntensity + 2.6 * this.actors.flash();
    fog.color.copy(u.uFogColor.value);
    fog.density = l.fogDensity;
    this.applyEnvironment(l.night);
  }

  private applyEnvironment(night: number): void {
    this.scene.environment = this.environments[night > 0.5 ? 1 : 0];
    // Dips to nothing at the swap so the change of environment never pops.
    this.scene.environmentIntensity = 0.1 + 0.32 * Math.abs(night - 0.5) * 2;
  }

  private applyLight(): void {
    if (this.stage) return this.applyStageLight(this.stage);
    const { palette: p, uniforms: u, live, mood } = this;
    const e = live.elements;
    samplePalette(live.timeOfDay, p);
    const night = THREE.MathUtils.smoothstep(live.timeOfDay, 0.55, 0.95);
    // Weather greys the light, snow lifts the fill.
    const gloom = 1 - 0.28 * e.rain - 0.12 * e.snow;
    u.uNight.value = night;
    u.uWind.value = e.wind;
    u.uRain.value = e.rain;
    u.uMountains.value = e.mountains;
    u.uRiver.value = e.river;
    u.uSunGlow.value = (0.3 + 0.7 * e.sun) * gloom;
    u.uMoonGlow.value = e.moon;
    u.uZenith.value.copy(p.zenith).multiplyScalar(gloom);
    u.uHorizon.value.copy(p.horizon).multiplyScalar(gloom);
    u.uHorizonCool.value.copy(p.cool).multiplyScalar(gloom);
    u.uNadir.value.copy(p.nadir);
    u.uFogColor.value.copy(p.fog).multiply(mood.tint).multiplyScalar(gloom);
    u.uFogDensity.value = mood.haze * p.density * (1 + 0.35 * e.rain + 0.25 * e.snow);
    const power = p.lightPower * gloom * lerp(0.82 + 0.18 * e.sun, 0.7 + 0.5 * e.moon, night);
    u.uLightColor.value.copy(p.light).multiply(mood.tint).multiplyScalar(power);
    this.key.color.copy(p.light).multiply(mood.tint);
    this.key.intensity = power;
    this.key.position.copy(u.uLightDir.value).multiplyScalar(KEY_DISTANCE);
    this.fill.color.copy(p.sky);
    this.fill.groundColor.copy(p.ground);
    // Lightning lights the whole valley for a moment.
    this.fill.intensity = p.fill + 2.6 * this.actors.flash();
    this.fog.color.copy(u.uFogColor.value);
    this.fog.density = u.uFogDensity.value;
    this.applyEnvironment(night);
  }

  private applyFrame(): void {
    const { w, h } = this.size;
    this.camera.setViewOffset(w, h, this.frame.x * w, this.frame.y * h, w, h);
  }

  /** Where the camera wants to be: the stage's own shot, or the valley's for this chapter and step. */
  private framing(): Shot {
    if (this.stage) {
      const { cameraEye, cameraTarget } = this.stage;
      const { reach, lift } = STAGE_VIEWS[this.preset] ?? { reach: 1, lift: 0 };
      const target = new THREE.Vector3(...cameraTarget);
      const eye = new THREE.Vector3(...cameraEye).sub(target).multiplyScalar(reach).add(target);
      target.y += lift;
      return { eye, target };
    }
    const place = this.biome ? BIOMES[this.biome] : null;
    if (!place) return SHOTS[this.preset];
    if (this.preset === "hero") return place.vista;
    const s = SHOTS[this.preset];
    return { eye: s.eye.clone().add(place.offset.eye), target: s.target.clone().add(place.offset.target) };
  }

  private moveCamera(dt: number): void {
    const f = this.frame;
    if (Math.abs(f.wantX - f.x) + Math.abs(f.wantY - f.y) > 1e-4) {
      f.x += (f.wantX - f.x) * damp(2.4, dt);
      f.y += (f.wantY - f.y) * damp(2.4, dt);
      this.applyFrame();
    }
    const framing = this.framing();
    const glide = damp(1.7, dt);
    this.eye.lerp(framing.eye, glide);
    this.target.lerp(framing.target, glide);
    const o = this.orbit;
    o.yaw += (o.wantYaw - o.yaw) * damp(6, dt);
    o.pitch += (o.wantPitch - o.pitch) * damp(6, dt);

    const breath = this.heroCapture || this.calm ? 0 : 1;
    const arm = this.eye.clone().sub(this.target);
    const swing = o.yaw + breath * 0.022 * Math.sin(this.elapsed * 0.13);
    arm.applyAxisAngle(THREE.Object3D.DEFAULT_UP, swing);
    const side = new THREE.Vector3().crossVectors(THREE.Object3D.DEFAULT_UP, arm).normalize();
    arm.applyAxisAngle(side, -o.pitch);
    this.camera.position.copy(this.target).add(arm);
    this.camera.position.y = Math.max(1.6, this.camera.position.y + breath * 0.18 * Math.sin(this.elapsed * 0.21));
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  /** Renders the scene mirrored in the plane y = 0, clipped at the surface, for the river to sample. */
  private renderMirror(): void {
    if (!this.mirror) return;
    const { camera, mirrorCamera: m } = this;
    const { renderer } = this.studio;
    const look = camera.getWorldDirection(new THREE.Vector3());
    m.position.set(camera.position.x, -camera.position.y, camera.position.z);
    m.lookAt(m.position.x + look.x, m.position.y - look.y, m.position.z + look.z);
    m.far = camera.far;
    m.updateMatrixWorld();
    m.projectionMatrix.copy(camera.projectionMatrix);
    // The mirrored view is upside down, so its vertical shift is too.
    m.projectionMatrix.elements[9] *= -1;
    this.uniforms.uReflectionMatrix.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(m.projectionMatrix)
      .multiply(m.matrixWorldInverse);

    // Oblique near plane (Lengyel): everything under the water line falls outside the mirror frustum.
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.02).applyMatrix4(m.matrixWorldInverse);
    const clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const pe = m.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(clip.x) + pe[8]) / pe[0], (Math.sign(clip.y) + pe[9]) / pe[5], -1, (1 + pe[10]) / pe[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    [pe[2], pe[6], pe[10], pe[14]] = [clip.x, clip.y, clip.z + 1, clip.w];
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();

    this.landscape.river.visible = false;
    const [target, autoShadow] = [renderer.getRenderTarget(), renderer.shadowMap.autoUpdate];
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.mirror);
    renderer.clear();
    renderer.render(this.scene, m);
    renderer.setRenderTarget(target);
    renderer.shadowMap.autoUpdate = autoShadow;
    this.landscape.river.visible = true;
  }
}
