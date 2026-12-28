// Air calligraphy: the strokes drawn on the pad, painted as ribbons of lacquer and liquid gold on an unseen scroll in
// front of the pavilion. Accepted strokes stay there until the whole character rises into its talisman. Strokes are traced
// in the valley's coordinates; `setOrigin` carries that whole space to wherever the active scenario writes.

import * as THREE from "three";
import { createGlowParticleTexture, createSeededRng } from "../shared3d/studio3d";
import { calmMotion } from "./motion";
import { resampleStroke, strokeLength } from "./strokes";
import type { Point2D, StrokeTemplate } from "./types";
import { SCROLL, SITE, TAU, scrollPoint } from "./world-architecture";
import { Embers } from "./world-fx";

const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** Samples along the inked body, and past each end so the glow can close around it. */
const BODY = 97;
const EXTRA = 3;
const ROWS = BODY + EXTRA * 2;
/** Half width of a stroke at rest, in metres. */
const NIB = 0.15;
/** How far the glow reaches past the ink. */
const GLOW = 0.24;
/** Strokes belly towards the viewer, so orbiting shows them as objects and not a decal. */
const BELLY = 0.18;

const PULSE_S = 1.1;
const REJECT_S = 0.35;
const CLEAR_S = 0.8;
const ASCEND_S = 1.4;
/** Where the rising character meets the seal of its talisman. */
const ASCENT = new THREE.Vector3(0.5, 6.7, -8.3);
const ASCENT_SCALE = 0.36;

const GHOST_S = 1.25;
const GHOST_REST_S = 0.55;

const GOLD = new THREE.Color("#ffc65a");
const CINNABAR = new THREE.Color("#ff5a36");

const VERTEX = /* glsl */ `
  attribute vec3 aTangent;
  attribute vec3 aRibbon; // side (-1 or 1), half width (negative past the ends), share of the length
  uniform vec3 uCenter;
  uniform vec3 uShift;
  uniform float uScale;
  uniform float uMist;
  uniform float uReach;
  uniform vec3 uHome;
  uniform vec4 uPlane; // where uHome sits in the active scenario, and its scale
  varying float vOff;
  varying float vHalf;
  varying float vAlong;
  varying vec2 vPaper;
  void main() {
    vAlong = aRibbon.z;
    vHalf = aRibbon.y;
    vPaper = position.xy;
    float reach = uReach * (1.0 + 1.6 * uMist);
    vOff = aRibbon.x * (max(aRibbon.y, 0.0) + reach);
    vec3 p = uCenter + (position - uCenter) * uScale + uShift;
    p.y -= uMist * (0.45 + 0.3 * sin(aRibbon.z * 19.0 + position.x * 3.0));
    p.x += uMist * 0.16 * sin(aRibbon.z * 13.0 + position.y * 4.0);
    vec4 mv = viewMatrix * vec4(uPlane.xyz + (p - uHome) * uPlane.w, 1.0);
    // Turned about its own path to face whichever camera is looking.
    vec3 across = cross(mat3(viewMatrix) * aTangent, normalize(mv.xyz));
    mv.xyz += across / max(length(across), 1e-4) * vOff * uScale * uPlane.w;
    gl_Position = projectionMatrix * mv;
  }
`;

const COMMON = /* glsl */ `
  uniform float uTime;
  uniform float uMist;
  uniform float uFade;
  uniform float uPulse;
  uniform float uRadiance;
  uniform vec2 uReveal;
  varying float vOff;
  varying float vHalf;
  varying float vAlong;
  varying vec2 vPaper;
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  /** What is left of the stroke here as it is drawn, eroded into mist, or faded. */
  float present() {
    vec2 grain = vec2(vAlong * 16.0 + vPaper.x * 0.7, vOff * 9.0 + vPaper.y * 0.7);
    float n = noise(grain + uTime * 0.6) * 0.6 + noise(grain * 2.7) * 0.4;
    float left = 1.0 - smoothstep(n - 0.2, n + 0.2, uMist * 1.4 - 0.2);
    float drawn = smoothstep(uReveal.x, uReveal.x + 0.45, vAlong) * (1.0 - smoothstep(uReveal.y - 0.01, uReveal.y + 0.01, vAlong));
    return left * drawn * uFade;
  }
  /** The shimmer that runs down a stroke once it is accepted. */
  float shimmer() {
    float d = (vAlong - uPulse * 1.5 + 0.2) / 0.11;
    return exp(-d * d) * step(uPulse, 0.999);
  }
`;

const CORE = /* glsl */ `
  ${COMMON}
  void main() {
    float d = abs(vOff) - vHalf;
    float soft = fwidth(d) + 0.12 * uMist;
    float y = clamp(vOff / max(vHalf, 1e-3), -1.0, 1.0);
    float hairs = noise(vec2(vAlong * 9.0, y * 7.0 + 3.0));
    vec3 col = mix(vec3(0.004, 0.003, 0.003), vec3(0.020, 0.008, 0.006), hairs);
    // Wet lacquer: a soft highlight off centre, and the rim's fire bleeding inwards.
    float gloss = (y + 0.35) / 0.13;
    col += vec3(0.075, 0.050, 0.032) * exp(-gloss * gloss) * (0.35 + 0.4 * noise(vec2(vAlong * 5.0 - uTime * 0.25, 1.0)));
    col += vec3(0.42, 0.05, 0.012) * pow(abs(y), 7.0);
    col += vec3(3.0, 1.45, 0.38) * shimmer();
    col = mix(col, vec3(2.3, 1.22, 0.30), uRadiance * (0.85 + 0.15 * hairs));
    gl_FragColor = vec4(col, (1.0 - smoothstep(-soft, soft * 0.4, d)) * present() * (1.0 - 0.45 * uMist));
  }
`;

const HALO = /* glsl */ `
  ${COMMON}
  uniform float uReach;
  uniform float uStrength;
  void main() {
    float d = max(abs(vOff) - vHalf, 0.0);
    float line = exp(-(d * d) / 0.0011);
    float wash = exp(-d / 0.065) * 0.5;
    float flow = 0.78 + 0.4 * noise(vec2(vAlong * 7.0 - uTime * 0.9, vPaper.y * 1.5));
    float wake = shimmer() + 0.35 * uRadiance;
    vec3 gold = vec3(1.75, 0.92, 0.22) * flow;
    vec3 cinnabar = vec3(1.15, 0.17, 0.05);
    vec3 col = mix(cinnabar, gold, clamp(line + 0.6 * uRadiance, 0.0, 1.0)) * (1.0 + 1.1 * wake);
    float edge = 1.0 - smoothstep(uReach * 0.55, uReach, d);
    gl_FragColor = vec4(col, clamp(max(line, wash * (1.0 + wake)), 0.0, 1.0) * edge * uStrength * present());
  }
`;

/** Uniforms every ribbon shares: the clock and the plane it is painted on. */
type InkStage = Readonly<{ uTime: { value: number }; uHome: { value: THREE.Vector3 }; uPlane: { value: THREE.Vector4 } }>;
type RibbonState = "live" | "held" | "mist" | "rising";

/** One brush stroke: a dark core drawn over its own halo, so crossing strokes read as a single body of ink. */
class InkRibbon {
  readonly root = new THREE.Group();
  readonly tip = new THREE.Vector3();
  state: RibbonState = "live";
  age = 0;
  life = Infinity;
  readonly shared = {
    uMist: { value: 0 },
    uFade: { value: 1 },
    uPulse: { value: 1 },
    uRadiance: { value: 0 },
    uReveal: { value: new THREE.Vector2(-1, 2) },
    uShift: { value: new THREE.Vector3() },
    uScale: { value: 1 },
    uCenter: { value: SCROLL.center },
  };
  private readonly geometry = new THREE.BufferGeometry();
  private readonly materials: THREE.ShaderMaterial[] = [];
  private readonly position = new Float32Array(ROWS * 6);
  private readonly tangent = new Float32Array(ROWS * 6);
  private readonly ribbon = new Float32Array(ROWS * 6);

  constructor(stage: InkStage, ghost = false) {
    const index: number[] = [];
    for (let i = 0; i < ROWS - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    this.geometry.setIndex(index);
    for (const [name, array] of [["position", this.position], ["aTangent", this.tangent], ["aRibbon", this.ribbon]] as const) {
      this.geometry.setAttribute(name, new THREE.BufferAttribute(array, 3).setUsage(THREE.DynamicDrawUsage));
    }
    const layer = (fragmentShader: string, reach: number, order: number): void => {
      const material = new THREE.ShaderMaterial({
        uniforms: { ...this.shared, ...stage, uReach: { value: reach }, uStrength: { value: ghost ? 0.3 : 0.9 } },
        vertexShader: VERTEX,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      this.materials.push(material);
      this.root.add(mesh);
    };
    layer(HALO, GLOW, 10);
    if (!ghost) layer(CORE, 0.02, 11);
  }

  /** Rebuilds the ribbon along `points`; the last one is where the bristles touch. */
  trace(points: readonly Point2D[], girth = 1): void {
    if (points.length === 0) return;
    const end = points[points.length - 1];
    // A tap still leaves a drop of ink.
    const drawn = strokeLength(points) < 0.03 ? [{ x: end.x - 0.03, y: end.y - 0.05 }, end] : points;
    const path = steady(resampleStroke(drawn, 128));
    const length = strokeLength(path) * SCROLL.size;
    const belly = BELLY * Math.min(1, length / 2);
    const at = Array.from({ length: BODY }, (_, i) => {
      const t = i / (BODY - 1);
      // Packs samples into both ends, where the outline curves most.
      const s = lerp(t, t * t * (3 - 2 * t), 0.75) * (path.length - 1);
      const [a, b] = [path[Math.floor(s)], path[Math.min(path.length - 1, Math.floor(s) + 1)]];
      const u = s / (path.length - 1);
      return { u, p: scrollPoint(lerp(a.x, b.x, s % 1), lerp(a.y, b.y, s % 1), belly * Math.sin(Math.PI * u)) };
    });
    this.tip.copy(at[BODY - 1].p);

    const cap = Math.min(NIB * 1.15, length * 0.3);
    const taper = Math.min(0.6, length * 0.3);
    const [before, after, dir, p] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let row = 0; row < ROWS; row++) {
      const k = clamp(row - EXTRA, 0, BODY - 1);
      const { u, p: here } = at[k];
      before.subVectors(here, at[Math.max(0, k - 3)].p).normalize();
      after.subVectors(at[Math.min(BODY - 1, k + 3)].p, here).normalize();
      const bend = k > 2 && k < BODY - 3 ? 1 - clamp(before.dot(after), 0, 1) : 0;
      dir.addVectors(before, after);
      if (dir.lengthSq() < 1e-6) dir.copy(before.lengthSq() > 0 ? before : after);
      dir.normalize();

      const past = row < EXTRA ? EXTRA - row : row >= EXTRA + BODY ? row - EXTRA - BODY + 1 : 0;
      const beyond = (past / EXTRA) * GLOW;
      let half = -beyond;
      if (past === 0) {
        const [s, left] = [u * length, (1 - u) * length];
        // Presses in at the entry, thins while travelling, settles through bends, and lifts to a point.
        const press = lerp(1.2, 0.84, smoothstep(u, 0, 0.35)) + 0.45 * Math.min(1, bend * 2.2);
        const entry = Math.sqrt(Math.max(0, 1 - (1 - Math.min(1, s / cap)) ** 2));
        const lift = 0.1 + 0.9 * Math.min(1, left / taper) ** 0.62;
        half = NIB * girth * press * entry * lift;
      }
      p.copy(here).addScaledVector(dir, row < EXTRA ? -beyond : beyond);
      for (const side of [0, 1]) {
        const j = (row * 2 + side) * 3;
        p.toArray(this.position, j);
        dir.toArray(this.tangent, j);
        this.ribbon.set([side * 2 - 1, half, u], j);
      }
    }
    for (const name of ["position", "aTangent", "aRibbon"]) this.geometry.getAttribute(name).needsUpdate = true;
  }

  enter(state: RibbonState, life = Infinity): void {
    this.state = state;
    this.age = 0;
    this.life = life;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.geometry.dispose();
    for (const m of this.materials) m.dispose();
  }
}

/** Irons hand tremor out of a stroke and leaves both ends where they were drawn. */
function steady(points: readonly Point2D[]): readonly Point2D[] {
  let out = points;
  for (let pass = 0; pass < 4; pass++) {
    const from = out;
    out = from.map((p, i) => {
      const [a, b] = [from[i - 1], from[i + 1]];
      return a && b ? { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 } : p;
    });
  }
  return out;
}

export interface ShanshuiAirInk {
  group: THREE.Group;
  /** Moves the writing plane, ink included, so that the brush rests at `origin`. The valley's is SITE.brush at scale 1. */
  setOrigin(origin: readonly [number, number, number], scale: number): void;
  /** Pad coordinates (0..1, y down) to the active scroll, `depthOffset` metres in front of it at scale 1. */
  normToWorld(nx: number, ny: number, depthOffset?: number): THREE.Vector3;
  setLiveStroke(points: readonly Point2D[]): void;
  commitStroke(points: readonly Point2D[]): void;
  rejectStroke(): void;
  clearAll(): void;
  ascendAndDissolve(): void;
  setGhostStroke(template: StrokeTemplate | null): void;
  /** Where the idle brush belongs: demonstrating the guide, or waiting beside unfinished work. Null sends it home. */
  getBrushTarget(elapsed: number): THREE.Vector3 | null;
  update(dt: number, elapsed: number): void;
  dispose(): void;
}

export function buildShanshuiAirInk(scene: THREE.Scene): ShanshuiAirInk {
  const group = new THREE.Group();
  group.name = "shanshui-air-ink";
  scene.add(group);
  const calm = calmMotion();
  const rng = createSeededRng(4242);
  const uTime = { value: 0 };
  const plane = new THREE.Vector4(SITE.brush.x, SITE.brush.y, SITE.brush.z, 1);
  const stage: InkStage = { uTime, uHome: { value: SITE.brush }, uPlane: { value: plane } };
  /** Valley coordinates to the active plane, in place. */
  const toStage = (p: THREE.Vector3): THREE.Vector3 => p.sub(SITE.brush).multiplyScalar(plane.w).add(new THREE.Vector3(plane.x, plane.y, plane.z));
  const setOrigin = ([x, y, z]: readonly [number, number, number], scale: number): void => void plane.set(x, y, z, scale);
  const normToWorld = (nx: number, ny: number, depthOffset = 0): THREE.Vector3 => toStage(scrollPoint(nx, ny, depthOffset));
  const glow = createGlowParticleTexture(64);
  const dust = new Embers(glow);
  const viewport = new THREE.Vector2();
  dust.points.renderOrder = 12;
  dust.points.onBeforeRender = (renderer) => {
    dust.points.material.uniforms.uViewport.value = renderer.getDrawingBufferSize(viewport).y * 0.5;
  };
  group.add(dust.points);

  /** Everything on the scroll except the stroke being drawn. */
  const strokes: InkRibbon[] = [];
  let live: InkRibbon | null = null;
  let pending: readonly Point2D[] | null = null;
  const lastTip = new THREE.Vector3();

  let ghost: { path: readonly Point2D[]; ribbon: InkRibbon; since: number | null } | null = null;

  const add = (): InkRibbon => {
    const ribbon = new InkRibbon(stage);
    group.add(ribbon.root);
    return ribbon;
  };
  /** `at` is in valley coordinates, like the strokes. */
  const scatter = (at: THREE.Vector3, tint: THREE.Color, speed: number, size: number, life: number, gravity: number): void => {
    const [a, z] = [rng() * TAU, rng() * 2 - 1];
    const v = new THREE.Vector3(Math.cos(a), z, Math.sin(a)).multiplyScalar(speed * plane.w * (0.4 + rng() * 0.6));
    dust.spawn(toStage(at.clone()), v, tint, size * plane.w * (0.6 + rng() * 0.7), life * (0.6 + rng() * 0.6), gravity);
  };

  const setLiveStroke = (points: readonly Point2D[]): void => {
    if (points.length === 0) return;
    if (!live) {
      live = add();
      const p = points[points.length - 1];
      lastTip.copy(scrollPoint(p.x, p.y));
    }
    // Pointer events can outpace frames, so the mesh is rebuilt once per update.
    pending = points;
  };

  const dropLive = (): void => {
    live?.dispose();
    live = null;
    pending = null;
  };

  const commitStroke = (points: readonly Point2D[]): void => {
    dropLive();
    if (points.length === 0) return;
    const ribbon = add();
    ribbon.trace(points);
    ribbon.enter("held");
    strokes.push(ribbon);
    if (ghost) ghost.since = null;
  };

  const rejectStroke = (): void => {
    if (!live) return;
    if (pending) live.trace(pending);
    live.enter("mist", REJECT_S);
    for (let k = 0; k < (calm ? 0 : 10); k++) scatter(live.tip, CINNABAR, 0.9, 0.2, 0.4, 3);
    strokes.push(live);
    live = null;
    pending = null;
    if (ghost) ghost.since = null;
  };

  const clearAll = (): void => {
    rejectStroke();
    for (const s of strokes) if (s.state === "held") s.enter("mist", CLEAR_S);
  };

  const ascendAndDissolve = (): void => {
    dropLive();
    for (const s of strokes) {
      if (s.state !== "held") continue;
      s.enter("rising", ASCEND_S);
      // The talisman is a render group of its own; the player's character stays in front of its seal.
      s.root.renderOrder = 8;
    }
  };

  const setGhostStroke = (template: StrokeTemplate | null): void => {
    ghost?.ribbon.dispose();
    ghost = null;
    if (!template || template.length === 0) return;
    const ribbon = new InkRibbon(stage, true);
    const path = steady(resampleStroke(template, 128));
    ribbon.trace(path, 0.5);
    ribbon.root.visible = false;
    group.add(ribbon.root);
    ghost = { path, ribbon, since: null };
  };

  /** Progress of the demonstration: `t` along the stroke, then `back` on the way to its start. */
  const ghostPhase = (elapsed: number): { t: number; back: number } => {
    if (!ghost || calm) return { t: 0, back: 0 };
    ghost.since ??= elapsed;
    const clock = (elapsed - ghost.since) % (GHOST_S + GHOST_REST_S);
    return { t: smoothstep(clock, 0, GHOST_S), back: smoothstep(clock, GHOST_S + 0.08, GHOST_S + GHOST_REST_S) };
  };

  /** The brush's place in valley coordinates. */
  const restingPoint = (elapsed: number): THREE.Vector3 | null => {
    if (ghost) {
      const { path } = ghost;
      const { t, back } = ghostPhase(elapsed);
      const s = t * (path.length - 1);
      const [a, b] = [path[Math.floor(s)], path[Math.min(path.length - 1, Math.floor(s) + 1)]];
      const [x, y] = [lerp(a.x, b.x, s % 1), lerp(a.y, b.y, s % 1)];
      return scrollPoint(lerp(x, path[0].x, back), lerp(y, path[0].y, back), 0.02 + 0.6 * Math.sin(Math.PI * back));
    }
    return strokes.some((s) => s.state === "held") ? scrollPoint(1.12, 0.72, 0.1) : null;
  };

  const getBrushTarget = (elapsed: number): THREE.Vector3 | null => {
    const at = restingPoint(elapsed);
    return at && toStage(at);
  };

  const updateGhost = (dt: number, elapsed: number): void => {
    if (!ghost) return;
    const { root, shared } = ghost.ribbon;
    root.visible = live === null;
    if (live) return;
    const { t, back } = ghostPhase(elapsed);
    shared.uReveal.value.set(calm ? -1 : -0.45, calm ? 2 : t);
    shared.uFade.value = 1 - back;
    if (calm || t <= 0.01 || t >= 0.995) return;
    const at = restingPoint(elapsed);
    if (at && rng() < dt * 18) scatter(at, GOLD, 0.35, 0.11, 1.0, 0.35);
  };

  const updateStroke = (s: InkRibbon, dt: number): void => {
    s.age += dt;
    const { shared: u } = s;
    const k = Math.min(1, s.age / s.life);
    if (s.state === "held") {
      u.uPulse.value = Math.min(1, s.age / PULSE_S);
    } else if (s.state === "mist") {
      u.uMist.value = k;
    } else if (s.state === "rising") {
      const rise = k * k * (3 - 2 * k);
      u.uShift.value.copy(ASCENT).multiplyScalar(rise);
      u.uScale.value = lerp(1, ASCENT_SCALE, rise);
      u.uRadiance.value = smoothstep(k, 0, 0.3);
      u.uPulse.value = 1;
      u.uFade.value = 1 - smoothstep(k, 0.78, 1);
      if (!calm && rng() < dt * 16) {
        const at = s.tip.clone().sub(SCROLL.center).multiplyScalar(u.uScale.value).add(SCROLL.center).add(u.uShift.value);
        scatter(at, GOLD, 0.7, 0.26, 0.9, 0.8);
      }
    }
  };

  const update = (dt: number, elapsed: number): void => {
    uTime.value = elapsed;
    if (live && pending) {
      live.trace(pending);
      pending = null;
      const moved = lastTip.distanceTo(live.tip);
      lastTip.copy(live.tip);
      const sparks = calm ? 0 : Math.min(7, Math.floor(moved * 9 + rng()));
      for (let k = 0; k < sparks; k++) scatter(live.tip, k % 3 ? GOLD : CINNABAR, 1.1, 0.17, 0.7, 1.7);
    }
    for (let i = strokes.length - 1; i >= 0; i--) {
      updateStroke(strokes[i], dt);
      if (strokes[i].age >= strokes[i].life) strokes.splice(i, 1)[0].dispose();
    }
    updateGhost(dt, elapsed);
    dust.update(dt);
  };

  const dispose = (): void => {
    dropLive();
    setGhostStroke(null);
    strokes.splice(0).forEach((s) => s.dispose());
    dust.points.geometry.dispose();
    dust.points.material.dispose();
    glow.dispose();
    group.removeFromParent();
  };

  return {
    group, setOrigin, normToWorld, setLiveStroke, commitStroke, rejectStroke, clearAll, ascendAndDissolve, setGhostStroke, getBrushTarget, update, dispose,
  };
}
