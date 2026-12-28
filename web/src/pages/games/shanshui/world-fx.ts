// Everything that moves through the valley: koi, cranes, light ribbons, sky lanterns, petals, weather, and the
// celebrations the lesson fires (talismans, tone arcs, ink sparks).

import * as THREE from "three";
import { createGlowParticleTexture, createSeededRng } from "../shared3d/studio3d";
import {
  createDriftMaterial,
  createEmberMaterial,
  createRainMaterial,
  createSharedUniforms,
  createToneRibbonMaterial,
  type DriftKind,
} from "./shaders";
import type { AwakeningKey, ToneId, WorldAwakening, WorldTriggerEvent } from "./types";
import { Pieces, SITE, TAU, place, scrollPoint, taperedTube } from "./world-architecture";

const vec = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const { lerp, smoothstep, clamp } = THREE.MathUtils;

const GOLD = new THREE.Color("#ffc65a");
const CINNABAR = new THREE.Color("#ff5a36");
const JADE = new THREE.Color("#7dffce");
const WHITE = new THREE.Color("#fff4dc");

// ---------------------------------------------------------------------------
// Light ribbons
// ---------------------------------------------------------------------------

/** The long S across the golden sky, left spire to right cliff. */
const SKY_CURVE = new THREE.CatmullRomCurve3(
  [
    [-13.5, 16.6, -20], [-7.8, 17.9, -19], [-3.4, 18.9, -18], [-1.5, 17.6, -17], [-3.8, 15.5, -16.4], [-1.4, 14.2, -16], [3.6, 15.1, -16.6],
    [8.8, 17.6, -18], [14.2, 18.9, -19], [17.2, 17.5, -18], [15.6, 15.3, -16.6], [13.4, 13.4, -15.6], [15.8, 12.7, -15.4], [20.2, 14, -16], [25.5, 15.2, -17],
  ].map(([x, y, z]) => vec(x, y, z)),
);

/** Flat brush held at a constant slant to the viewer, so the stroke swells and thins like calligraphy. */
function ribbonGeometry(curve: THREE.Curve<THREE.Vector3>, width: number, steps: number): THREE.BufferGeometry {
  const position = new Float32Array((steps + 1) * 6);
  const uv = new Float32Array((steps + 1) * 4);
  const index: number[] = [];
  const nib = vec(0.42, 0.9, 0.12).normalize();
  const [p, t, across] = [vec(0, 0, 0), vec(0, 0, 0), vec(0, 0, 0)];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    curve.getPointAt(u, p);
    curve.getTangentAt(u, t);
    across.set(-t.y, t.x, 0).normalize();
    if (across.dot(nib) < 0) across.negate();
    across.lerp(nib, 0.55).normalize();
    const w = width * (0.35 + 0.65 * Math.sin(Math.PI * clamp(u, 0.02, 0.98)) ** 0.6);
    position.set([p.x - across.x * w, p.y - across.y * w, p.z - across.z * w, p.x + across.x * w, p.y + across.y * w, p.z + across.z * w], i * 6);
    uv.set([u, 0, u, 1], i * 4);
    if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(position.length).fill(0.577), 3));
  g.setIndex(index);
  return g;
}

/** Relative pitch 1..5 (Chao tone letters) along the syllable. */
const CONTOURS: Readonly<Record<ToneId, readonly number[]>> = {
  1: [5, 5, 5, 5, 5],
  2: [3, 3.05, 3.5, 4.2, 5],
  3: [2, 1.35, 1, 1.25, 2.4, 4],
  4: [5, 4.7, 3.7, 2.3, 1],
  5: [3, 2.85, 2.5],
};

function toneCurve(tone: ToneId): THREE.CatmullRomCurve3 {
  const levels = CONTOURS[tone];
  const half = tone === 5 ? 3.2 : 10.5;
  return new THREE.CatmullRomCurve3(
    levels.map((level, i) => {
      const u = i / (levels.length - 1);
      return vec(lerp(-half, half, u) + 0.6, 9.4 + level * 1.75, -11 - 1.6 * Math.sin(u * Math.PI));
    }),
    false,
    "centripetal",
  );
}

/** A shaft of light, soft on both sides and dissolving towards the ground. */
function createBeamTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d");
  if (ctx) {
    const across = ctx.createLinearGradient(0, 0, 128, 0);
    for (const [at, a] of [[0, 0], [0.3, 0.55], [0.5, 1], [0.62, 0.6], [1, 0]]) across.addColorStop(at, `rgba(255,255,255,${a})`);
    ctx.fillStyle = across;
    ctx.fillRect(0, 0, 128, 128);
    ctx.globalCompositeOperation = "destination-in";
    const down = ctx.createLinearGradient(0, 0, 0, 128);
    for (const [at, a] of [[0, 0], [0.2, 1], [0.55, 0.6], [1, 0]]) down.addColorStop(at, `rgba(255,255,255,${a})`);
    ctx.fillStyle = down;
    ctx.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
}

// ---------------------------------------------------------------------------
// Creatures
// ---------------------------------------------------------------------------

function koiGeometry(): THREE.BufferGeometry {
  const parts = new Pieces();
  const [gold, pale, red] = ["#ffb02e", "#fff0c4", "#ff6a1c"].map((h) => new THREE.Color(h));
  const spine = Array.from({ length: 15 }, (_, i) => vec(0.62 - (i / 14) * 1.5, 0, 0));
  const body = taperedTube(spine, (t) => 0.004 + 0.185 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.1)), 0.85) * (1 - 0.35 * t), 12);
  body.scale(1, 0.92, 1);
  parts.add(body, null, (p) => gold.clone().lerp(red, smoothstep(Math.sin(p.x * 6.5 + 1) + p.y * 3, 0.45, 0.9)).lerp(pale, smoothstep(-p.y, 0.02, 0.14)));
  const fin = (points: Array<[number, number]>, m: THREE.Matrix4): void => {
    const s = new THREE.Shape();
    s.moveTo(...points[0]);
    for (let i = 1; i < points.length - 1; i += 2) s.quadraticCurveTo(...points[i], ...points[i + 1]);
    parts.add(new THREE.ShapeGeometry(s, 6), m, (p) => gold.clone().lerp(pale, clamp(p.length() * 0.45, 0, 0.85)));
  };
  const tail: Array<[number, number]> = [[0, 0], [-0.2, 0.32], [-0.72, 0.36], [-0.42, 0.1], [-0.36, 0], [-0.42, -0.1], [-0.72, -0.36], [-0.2, -0.32], [0, 0]];
  fin(tail, place(-0.82, 0, 0, 0, -Math.PI / 2 + 0.25));
  const pectoral: Array<[number, number]> = [[0, 0], [-0.05, 0.3], [-0.34, 0.36], [-0.26, 0.08], [0, 0]];
  fin(pectoral, place(0.26, -0.04, 0.12, 0, Math.PI / 2 - 0.3));
  fin(pectoral, place(0.26, -0.04, -0.12, 0, -Math.PI / 2 + 0.3));
  fin([[0.24, 0], [0.05, 0.26], [-0.34, 0.12], [-0.2, 0.02], [0.24, 0]], place(-0.02, 0.13, 0));
  return parts.merge();
}

interface Crane {
  root: THREE.Group;
  inner: THREE.Group[];
  outer: THREE.Group[];
  offset: THREE.Vector3;
  at: number;
  phase: number;
}

function craneParts(): { body: THREE.BufferGeometry; near: THREE.BufferGeometry; far: THREE.BufferGeometry } {
  const [white, ink, crown] = ["#e9e6da", "#2c3438", "#e8432e"].map((h) => new THREE.Color(h));
  const body = new Pieces();
  const spine = [vec(0.98, 0.16, 0), vec(0.82, 0.15, 0), vec(0.62, 0.05, 0), vec(0.42, 0.03, 0), vec(0.2, 0, 0), vec(-0.1, -0.02, 0), vec(-0.42, 0, 0), vec(-0.7, 0.03, 0)];
  const girth = [0.012, 0.05, 0.034, 0.05, 0.115, 0.135, 0.085, 0.012];
  body.add(
    taperedTube(new THREE.CatmullRomCurve3(spine).getPoints(28), (t) => {
      const k = Math.min(6.999, t * 7);
      return lerp(girth[Math.floor(k)], girth[Math.floor(k) + 1], k % 1);
    }, 9),
    null,
    (p) => (p.x > 0.78 && p.y > 0.17 ? crown : white),
  );
  body.add(new THREE.ConeGeometry(0.018, 0.24, 5), place(1.08, 0.155, 0, 0, 0, -Math.PI / 2), new THREE.Color("#c9a24a"));
  for (const z of [-0.035, 0.035]) body.add(new THREE.CylinderGeometry(0.01, 0.01, 0.75, 4), place(-0.98, 0.0, z, 0, 0, Math.PI / 2 - 0.06), ink);
  // Wing panels lie in the xz plane and hinge at z = 0; feather tips are separate slivers.
  const panel = (outline: Array<[number, number]>, feathers: number, from: number, to: number, long: number): THREE.BufferGeometry => {
    const parts = new Pieces();
    const s = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    parts.add(new THREE.ShapeGeometry(s), place(0, 0, 0, 0, Math.PI / 2), white);
    for (let k = 0; k < feathers; k++) {
      const u = k / (feathers - 1);
      const f = new THREE.CircleGeometry(0.5, 8);
      const splay = lerp(0.12, long > 0.5 ? 1.15 : 0.3, u);
      parts.add(f, place(lerp(-0.18, -0.02, u) - Math.cos(splay) * long * 0.36, -0.004 * k, lerp(from, to, u) + Math.sin(splay) * long * 0.36, splay, Math.PI / 2, 0, long, 0.13, 1), long > 0.5 && u > 0.35 ? white.clone().lerp(ink, 0.55) : white);
    }
    return parts.merge();
  };
  return {
    body: body.merge(),
    near: panel([[0.2, 0], [0.26, 0.4], [0.2, 0.78], [-0.2, 0.78], [-0.3, 0.3], [-0.26, 0]], 6, 0.08, 0.74, 0.42),
    far: panel([[0.2, 0], [0.12, 0.42], [-0.06, 0.78], [-0.16, 0.6], [-0.2, 0]], 8, 0.04, 0.72, 0.62),
  };
}

// ---------------------------------------------------------------------------
// Embers
// ---------------------------------------------------------------------------

const EMBERS = 640;

/** Pooled HDR sparks with gravity, drag, and a cooling tint. */
export class Embers {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly at = new Float32Array(EMBERS * 3);
  private readonly speed = new Float32Array(EMBERS * 3);
  private readonly tint = new Float32Array(EMBERS * 3);
  private readonly hue = new Float32Array(EMBERS * 3);
  private readonly size = new Float32Array(EMBERS);
  private readonly full = new Float32Array(EMBERS);
  private readonly life = new Float32Array(EMBERS);
  private readonly span = new Float32Array(EMBERS).fill(1);
  private readonly pull = new Float32Array(EMBERS);
  private cursor = 0;
  private alive = 0;

  constructor(map: THREE.Texture) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aColor", new THREE.BufferAttribute(this.tint, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, createEmberMaterial(map));
    this.points.frustumCulled = false;
    this.points.renderOrder = 9;
    this.points.visible = false;
  }

  spawn(p: THREE.Vector3, v: THREE.Vector3, color: THREE.Color, size: number, life: number, gravity: number): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % EMBERS;
    p.toArray(this.at, i * 3);
    v.toArray(this.speed, i * 3);
    color.toArray(this.hue, i * 3);
    this.full[i] = size;
    this.life[i] = this.span[i] = life;
    this.pull[i] = gravity;
    this.alive = Math.max(this.alive, life);
  }

  update(dt: number): void {
    this.alive -= dt;
    this.points.visible = this.alive > -0.1;
    if (!this.points.visible) return;
    const drag = Math.exp(-1.5 * dt);
    for (let i = 0; i < EMBERS; i++) {
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.span[i]);
      this.size[i] = k > 0 ? this.full[i] * Math.min(1, k * 1.8) : 0;
      if (k <= 0) continue;
      const j = i * 3;
      this.speed[j + 1] -= this.pull[i] * dt;
      for (let c = 0; c < 3; c++) {
        this.speed[j + c] *= drag;
        this.at[j + c] += this.speed[j + c] * dt;
        this.tint[j + c] = this.hue[j + c] * (0.4 + 2.1 * k);
      }
    }
    for (const name of ["position", "aColor", "aSize"]) this.points.geometry.getAttribute(name).needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Talisman
// ---------------------------------------------------------------------------

function createSealTexture(char: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const ctx = c.getContext("2d");
  if (ctx) {
    const wash = ctx.createRadialGradient(256, 230, 30, 256, 256, 246);
    wash.addColorStop(0, "#d8442e");
    wash.addColorStop(0.75, "#b32a1c");
    wash.addColorStop(1, "#7c1710");
    ctx.fillStyle = wash;
    ctx.beginPath();
    ctx.arc(256, 256, 246, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "#ffd98a";
    for (const [r, w] of [[236, 9], [214, 3]]) {
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.arc(256, 256, r, 0, TAU);
      ctx.stroke();
    }
    for (let k = 0; k < 24; k++) {
      ctx.save();
      ctx.translate(256, 256);
      ctx.rotate((k / 24) * TAU);
      ctx.lineWidth = 3;
      ctx.strokeRect(-7, -231, 14, 11);
      ctx.restore();
    }
    ctx.fillStyle = "#ffe7ab";
    ctx.shadowColor = "#ffb545";
    ctx.shadowBlur = 16;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = `600 ${[...char].length > 1 ? 168 : 296}px "LXGW WenKai", "STKaiti", "KaiTi", "Noto Serif CJK SC", "Songti SC", "Source Han Serif SC", serif`;
    // Centre by ink box: CJK fonts disagree about their baselines.
    const m = ctx.measureText(char);
    ctx.fillText(char, 256, 256 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

interface Talisman {
  root: THREE.Group;
  materials: THREE.Material[];
  texture: THREE.Texture;
  age: number;
  tint: THREE.Color;
}

interface Arc {
  mesh: THREE.Mesh<THREE.BufferGeometry, ReturnType<typeof createToneRibbonMaterial>>;
  curve: THREE.CatmullRomCurve3;
  bird: Crane;
  tint: THREE.Color;
  age: number;
  span: number;
}

const TALISMAN_LIFE = 2.9;

/** Where each awakening shows itself, so its burst lands on the thing that wakes. */
const LANDMARKS: Readonly<Record<AwakeningKey, readonly [number, number, number]>> = {
  mountains: [-8, 14, -26],
  river: [-1.5, 0.6, 3.5],
  sun: [18, 17, -40],
  moon: [-7, 22, -40],
  lanterns: [5.6, 5, 1.6],
  bamboo: [-15.5, 7, 7],
  braziers: [5.6, 2.6, 2.4],
  blossoms: [0.6, 5, -4.6],
  bridgeGlow: [-5, 4, 3.4],
  rain: [0, 13, -6],
  wind: [-6, 9, -2],
  snow: [0, 13, -6],
  cranes: [2, 15, -15],
  koi: [1, 0.4, 8.5],
  skyLanterns: [2, 11, -12],
};

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

export interface ShanshuiFX {
  group: THREE.Group;
  update(dt: number, elapsed: number, awakening: WorldAwakening): void;
  triggerEvent(ev: WorldTriggerEvent): void;
  dispose(): void;
}

export function buildShanshuiFX(scene: THREE.Scene, software: boolean): ShanshuiFX {
  const group = new THREE.Group();
  group.name = "shanshui-fx";
  const rng = createSeededRng(777);
  const glow = createGlowParticleTexture(128);
  const uniforms = createSharedUniforms();
  const viewport = new THREE.Vector2();
  const sized = (o: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>): void => {
    o.onBeforeRender = (renderer) => {
      o.material.uniforms.uViewport.value = renderer.getDrawingBufferSize(viewport).y * 0.5;
    };
  };
  const spread = (k: number): THREE.Vector3 => {
    const [a, z] = [rng() * TAU, rng() * 2 - 1];
    const r = Math.sqrt(1 - z * z);
    return vec(Math.cos(a) * r, z, Math.sin(a) * r).multiplyScalar(k);
  };

  const embers = new Embers(glow);
  sized(embers.points);
  group.add(embers.points);

  // Sky ribbon ---------------------------------------------------------------
  const skyMaterial = createToneRibbonMaterial(uniforms);
  const skyRibbon = new THREE.Mesh(ribbonGeometry(SKY_CURVE, 1.05, 420), skyMaterial);
  skyRibbon.renderOrder = 6;
  skyRibbon.frustumCulled = false;
  group.add(skyRibbon);

  // Sunbeams slanting down from behind the right-hand spire -----------------
  const beamTexture = createBeamTexture();
  const beamMaterial = new THREE.MeshBasicMaterial({ map: beamTexture, color: "#ffc870", transparent: true, opacity: 0, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const beams = [[17, -27, 5.5, -0.62], [20, -25, 3, -0.7], [12, -28, 3.6, -0.5], [24, -14, 4.6, -0.78], [6, -29, 2.6, -0.36]].map(([x, z, w, tilt]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 40), beamMaterial);
    m.position.set(x, 11, z);
    m.rotation.z = tilt;
    m.renderOrder = 5;
    group.add(m);
    return m;
  });

  // Koi ----------------------------------------------------------------------
  const koiMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.32, metalness: 0.15, emissive: "#ff9a2a", emissiveIntensity: 0.62 });
  koiMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace("#include <begin_vertex>", "vec3 transformed = position;\nfloat stroke = uTime * 4.6 + modelMatrix[3].y * 90.0;\ntransformed.z += sin(stroke + position.x * 3.4) * 0.13 * smoothstep(0.55, -1.2, position.x);");
  };
  const koiShape = koiGeometry();
  const koi = [
    [-1.2, 10.4, 3.2, 1.5, 0.95], [2.8, 10.2, 2.7, 1.7, 1.1], [4.6, 9.2, 3.4, 1.6, 1.15], [6.8, 8.2, 2.2, 1.4, 0.85], [-4.4, 8, 2.4, 1.3, 0.8],
    [-5.4, 2.6, 2.2, 1.4, 0.75], [9.6, 9, 2, 1.7, 0.8], [0.6, 8, 3.6, 2, 0.9], [-9, -5, 3.4, 2, 0.95],
  ].map(([x, z, rx, rz, size], k) => {
    const mesh = new THREE.Mesh(koiShape, koiMaterial);
    group.add(mesh);
    return { mesh, x, z, rx, rz, size, turn: k % 2 ? -1 : 1, phase: rng() * TAU, pace: 0.16 + rng() * 0.1, deep: -0.3 - rng() * 0.2 };
  });

  // Cranes -------------------------------------------------------------------
  const shapes = craneParts();
  const feather = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8, emissive: "#fff0d0", emissiveIntensity: 0.2 });
  const hatch = (at: number, offset: THREE.Vector3, size: number): Crane => {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(shapes.body, feather));
    const [inner, outer]: [THREE.Group[], THREE.Group[]] = [[], []];
    for (const side of [1, -1]) {
      const flip = new THREE.Group();
      flip.scale.z = side;
      const [shoulder, wrist] = [new THREE.Group(), new THREE.Group()];
      shoulder.position.set(0.02, 0.06, 0.06);
      wrist.position.set(0.02, 0, 0.76);
      wrist.add(new THREE.Mesh(shapes.far, feather));
      shoulder.add(new THREE.Mesh(shapes.near, feather), wrist);
      flip.add(shoulder);
      root.add(flip);
      inner.push(shoulder);
      outer.push(wrist);
    }
    root.scale.setScalar(size);
    root.visible = false;
    group.add(root);
    return { root, inner, outer, offset, at, phase: rng() * TAU };
  };
  const flock = [
    hatch(0.06, vec(0, 1.1, 0.8), 1.15), hatch(0.18, vec(0.4, 2.3, 0.4), 1.45), hatch(0.24, vec(1.6, -0.6, 1.4), 1.2),
    hatch(0.46, vec(-0.4, 2.1, 0.6), 1.7), hatch(0.52, vec(-0.4, 3.1, 0), 1.95), hatch(0.42, vec(0.8, 1.2, 1.6), 1.65), hatch(0.58, vec(1.6, -1.9, 1.2), 1.35),
  ];
  const [here, ahead] = [vec(0, 0, 0), vec(0, 0, 0)];
  /** Poses a crane on `curve` at u, banking into the turn. */
  const fly = (c: Crane, curve: THREE.Curve<THREE.Vector3>, u: number, elapsed: number, pace: number): void => {
    curve.getPointAt(clamp(u, 0, 0.995), here);
    curve.getPointAt(clamp(u + 0.005, 0.005, 1), ahead).sub(here).normalize();
    const bob = Math.sin(elapsed * 0.8 + c.phase);
    c.root.position.copy(here).add(c.offset);
    c.root.position.y += bob * 0.22;
    // Mostly side-on: only part of the ribbon's climb shows in the pose.
    c.root.rotation.set(0.42 + bob * 0.1, Math.atan2(-ahead.z, Math.max(0.25, Math.abs(ahead.x))) + 0.25, clamp(ahead.y, -0.7, 0.7) * 0.45, "YZX");
    const beat = elapsed * pace + c.phase;
    const lift = Math.sin(beat) * 0.62 + 0.24;
    c.inner.forEach((w) => (w.rotation.x = -lift));
    c.outer.forEach((w) => (w.rotation.x = -0.75 * Math.sin(beat - 0.9) + 0.12));
  };

  // Sky lanterns -------------------------------------------------------------
  const LANTERNS = software ? 16 : 42;
  const profile = [[0.24, -0.5], [0.36, -0.22], [0.44, 0.12], [0.4, 0.36], [0.22, 0.52], [0, 0.56]].map(([r, y]) => new THREE.Vector2(r, y));
  const shell = new THREE.LatheGeometry(profile, 14);
  const shellPos = shell.getAttribute("position");
  const shellTint = new Float32Array(shellPos.count * 3);
  for (let i = 0; i < shellPos.count; i++) new THREE.Color(2.5, 1.15, 0.36).lerp(new THREE.Color(1.1, 0.26, 0.07), smoothstep(shellPos.getY(i), -0.5, 0.5)).toArray(shellTint, i * 3);
  shell.setAttribute("color", new THREE.BufferAttribute(shellTint, 3));
  const lanternMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false });
  const lanterns = new THREE.InstancedMesh(shell, lanternMaterial, LANTERNS);
  lanterns.frustumCulled = false;
  lanterns.visible = false;
  group.add(lanterns);
  const paths = Array.from({ length: LANTERNS }, (_, k) => ({
    x: (rng() - 0.5) * 46,
    z: -4 - rng() * 38,
    pace: 0.45 + rng() * 0.4,
    start: (k + rng()) / LANTERNS,
    size: 0.8 + rng() * 0.75,
    turn: rng() * TAU,
  }));
  const pose = new THREE.Matrix4();

  // Drifting particles -------------------------------------------------------
  const drifts: Array<{ points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>; amount: (a: WorldAwakening) => number }> = [];
  const drift = (kind: DriftKind, count: number, size: number, min: THREE.Vector3, box: THREE.Vector3, amount: (a: WorldAwakening) => number): void => {
    const n = Math.round(count * (software ? 0.35 : 1));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, rng), 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(Float32Array.from({ length: n * 4 }, rng), 4));
    const points = new THREE.Points(g, createDriftMaterial(glow, kind, { min, size: box }, size));
    points.frustumCulled = false;
    points.renderOrder = 8;
    sized(points);
    group.add(points);
    drifts.push({ points, amount });
  };
  const dusk = (a: WorldAwakening): number => smoothstep(a.timeOfDay, 0.5, 0.95);
  drift("petal", 260, 0.2, vec(-19, 0.1, -9), vec(38, 13, 27), (a) => 0.05 + 0.95 * a.elements.blossoms);
  drift("firefly", 220, 0.24, vec(-20, 0.4, -10), vec(40, 7, 26), (a) => 0.12 + 0.3 * a.overall + 0.58 * dusk(a));
  drift("snow", 1500, 0.13, vec(-24, 0, -20), vec(48, 22, 42), (a) => a.elements.snow);

  const rainCount = software ? 350 : 1300;
  const rainGeometry = new THREE.BufferGeometry();
  const [drops, ends, seeds] = [new Float32Array(rainCount * 6), new Float32Array(rainCount * 2), new Float32Array(rainCount * 2)];
  for (let i = 0; i < rainCount; i++) {
    const p = [rng(), rng(), rng()];
    drops.set([...p, ...p], i * 6);
    ends[i * 2 + 1] = 1;
    seeds.fill(rng(), i * 2, i * 2 + 2);
  }
  rainGeometry.setAttribute("position", new THREE.BufferAttribute(drops, 3));
  rainGeometry.setAttribute("aEnd", new THREE.BufferAttribute(ends, 1));
  rainGeometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  const rainMaterial = createRainMaterial({ min: vec(-26, 0, -18), size: vec(52, 22, 42) });
  const rain = new THREE.LineSegments(rainGeometry, rainMaterial);
  rain.frustumCulled = false;
  rain.renderOrder = 8;
  group.add(rain);

  // Celebrations -------------------------------------------------------------
  const talismans: Talisman[] = [];
  const arcs: Arc[] = [];
  const disc = new THREE.CircleGeometry(1.35, 48);
  const rim = new THREE.TorusGeometry(1.37, 0.07, 10, 64);

  const burst = (at: THREE.Vector3, count: number, speed: number, tint: THREE.Color, size: number, life: number, gravity = 0.8): void => {
    for (let k = 0; k < count; k++) {
      const hue = tint.clone().lerp(rng() > 0.5 ? GOLD : WHITE, rng() * 0.6);
      embers.spawn(at, spread(speed * (0.45 + rng() * 0.75)), hue, size * (0.6 + rng() * 0.8), life * (0.6 + rng() * 0.6), gravity);
    }
  };

  const dropTalisman = (t: Talisman): void => {
    group.remove(t.root);
    for (const m of t.materials) m.dispose();
    t.texture.dispose();
  };

  const launchTalisman = (char: string, awaken: AwakeningKey): void => {
    const texture = createSealTexture(char);
    const face = new THREE.MeshBasicMaterial({ map: texture, transparent: true, fog: false, color: new THREE.Color(1.25, 1.2, 1.1) });
    const edge = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.5, 0.5), transparent: true, fog: false });
    const halo = new THREE.SpriteMaterial({ map: glow, color: "#ffa040", transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
    const root = new THREE.Group();
    // Two faces, so the character never reads mirrored mid-spin.
    const [front, back] = [new THREE.Mesh(disc, face), new THREE.Mesh(disc, face)];
    front.position.z = 0.03;
    back.position.z = -0.03;
    back.rotation.y = Math.PI;
    const aura = new THREE.Sprite(halo);
    aura.scale.setScalar(6.4);
    root.add(front, back, new THREE.Mesh(rim, edge), aura);
    root.traverse((o) => (o.renderOrder = 7));
    group.add(root);
    talismans.push({ root, materials: [face, edge, halo], texture, age: 0, tint: awaken === "koi" || awaken === "river" || awaken === "bamboo" ? JADE : GOLD });
    if (talismans.length > 3) dropTalisman(talismans.splice(0, 1)[0]);
  };

  const dropArc = (a: Arc): void => {
    group.remove(a.mesh, a.bird.root);
    a.mesh.geometry.dispose();
    a.mesh.material.dispose();
  };

  const launchToneArc = (tone: ToneId, success: boolean): void => {
    const curve = toneCurve(tone);
    const material = createToneRibbonMaterial(uniforms);
    if (success) {
      material.uniforms.uGold.value.set("#ffc14d");
      material.uniforms.uCinnabar.value.set("#2fe0a0");
    } else {
      material.uniforms.uGold.value.set("#ff5a30");
      material.uniforms.uCinnabar.value.set("#d01810");
    }
    const mesh = new THREE.Mesh(ribbonGeometry(curve, tone === 5 ? 0.6 : 0.95, 220), material);
    mesh.renderOrder = 7;
    mesh.frustumCulled = false;
    group.add(mesh);
    const bird = hatch(0, vec(0, 0, 0.3), 1.5);
    bird.root.visible = true;
    arcs.push({ mesh, curve, bird, tint: success ? GOLD : CINNABAR, age: 0, span: tone === 5 ? 0.7 : tone === 4 ? 1.15 : 1.6 });
    if (arcs.length > 3) dropArc(arcs.splice(0, 1)[0]);
  };

  const spawnStrokeSpark = (normX: number, normY: number): void => {
    const at = scrollPoint(normX, normY);
    burst(at, 12, 2.2, GOLD, 0.34, 0.75, 2.4);
    burst(at, 4, 1.2, CINNABAR, 0.6, 0.5, 0.6);
  };

  const triggerEvent = (ev: WorldTriggerEvent): void => {
    switch (ev.kind) {
      case "stroke-spark":
        spawnStrokeSpark(ev.normX, ev.normY);
        break;
      case "forge-flash":
        burst(SITE.brush, 40, 5, GOLD, 0.5, 1.1);
        burst(SITE.brush, 10, 2, JADE, 0.9, 0.7, 0);
        break;
      case "talisman-launch":
        launchTalisman(ev.char, ev.awaken);
        break;
      case "tone-arc":
        launchToneArc(ev.tone, ev.success);
        break;
      case "awaken":
        burst(vec(...LANDMARKS[ev.element]), Math.round(18 + 34 * clamp(ev.intensity, 0, 1)), 4.4, ev.element === "moon" || ev.element === "snow" || ev.element === "rain" ? WHITE : GOLD, 0.36, 1.7, 0.3);
        break;
      case "mist-ripple":
        // The rings themselves are drawn by the river shader.
        for (let k = 0; k < 26; k++) {
          const a = (k / 26) * TAU;
          embers.spawn(vec(Math.cos(a) * 1.2, 0.3, 7 + Math.sin(a) * 1.2), vec(Math.cos(a) * 5, 0.9 + rng(), Math.sin(a) * 4), JADE, 0.3, 1.1, 0.6);
        }
        break;
    }
  };

  scene.add(group);

  const updateTalismans = (dt: number, elapsed: number): void => {
    for (let i = talismans.length - 1; i >= 0; i--) {
      const t = talismans[i];
      t.age += dt;
      const u = t.age / TALISMAN_LIFE;
      const rise = 1 - (1 - Math.min(1, u)) ** 2.4;
      t.root.position.set(lerp(SITE.brush.x, 0.8, rise) + Math.sin(u * 5) * 0.4, lerp(5.2, 14.4, rise), lerp(3, -7, rise));
      // It spins away, then settles face-on before it bursts.
      t.root.rotation.y = (1 - smoothstep(u, 0.1, 0.72)) * -TAU * 1.5 + 0.1 * Math.sin(elapsed * 2);
      const pop = smoothstep(u, 0, 0.12) * (1 + 0.14 * smoothstep(u, 0.86, 1));
      t.root.scale.setScalar(Math.max(0.001, pop * 1.25));
      for (const m of t.materials) m.opacity = (m instanceof THREE.SpriteMaterial ? 0.3 + 0.5 * smoothstep(u, 0.7, 1) : 1) * (1 - smoothstep(u, 0.95, 1));
      if (rng() < dt * 34) embers.spawn(t.root.position.clone().add(spread(1.2)), vec(0, -1.1, 0), GOLD, 0.26, 0.9, 0.3);
      if (u >= 1) {
        burst(t.root.position, 48, 7.2, t.tint, 0.62, 2, 1.1);
        dropTalisman(t);
        talismans.splice(i, 1);
      }
    }
  };

  const updateArcs = (dt: number, elapsed: number): void => {
    for (let i = arcs.length - 1; i >= 0; i--) {
      const a = arcs[i];
      a.age += dt;
      const u = a.age / a.span;
      const out = smoothstep(a.age, a.span + 1.1, a.span + 2.3);
      a.mesh.material.uniforms.uProgress.value = Math.min(1, u);
      a.mesh.material.uniforms.uIntensity.value = 1.15 * (1 - out);
      fly(a.bird, a.curve, Math.min(1, u), elapsed, 9);
      if (u >= 1) a.bird.root.position.addScaledVector(ahead, (a.age - a.span) * 5);
      a.bird.root.scale.setScalar(1.6 * (1 - out) + 0.001);
      if (u < 1) {
        a.curve.getPointAt(Math.min(0.999, u), here);
        for (let k = 0; k < 2; k++) embers.spawn(here.clone().add(spread(0.3)), spread(0.9), a.tint, 0.42, 0.9, 0.5);
      }
      if (out >= 1) {
        dropArc(a);
        arcs.splice(i, 1);
      }
    }
  };

  const update = (dt: number, elapsed: number, awakening: WorldAwakening): void => {
    const e = awakening.elements;
    const night = dusk(awakening);
    uniforms.uTime.value = elapsed;
    skyMaterial.uniforms.uIntensity.value = 0.14 + 0.72 * Math.max(awakening.overall, e.cranes * 0.8);

    beamMaterial.opacity = (0.11 + 0.025 * Math.sin(elapsed * 0.37)) * e.sun * (1 - night) * (1 - 0.8 * e.rain);
    beams.forEach((b, i) => (b.visible = beamMaterial.opacity > 0.002 && (i < 3 || !software)));

    for (const k of koi) {
      const a = elapsed * k.pace * k.turn + k.phase;
      const size = k.size * smoothstep(e.koi, 0, 0.5);
      k.mesh.visible = size > 0.01;
      k.mesh.position.set(k.x + Math.cos(a) * k.rx + 0.4 * Math.sin(a * 2.3), k.deep + 0.06 * Math.sin(a * 3), k.z + Math.sin(a) * k.rz);
      const [vx, vz] = [-Math.sin(a) * k.rx * k.turn + 0.92 * Math.cos(a * 2.3) * k.turn, Math.cos(a) * k.rz * k.turn];
      k.mesh.rotation.y = Math.atan2(-vz, vx);
      k.mesh.scale.setScalar(Math.max(0.001, size));
    }

    flock.forEach((c, i) => {
      const shown = smoothstep(e.cranes, i * 0.08, i * 0.08 + 0.4);
      c.root.visible = shown > 0.01;
      if (!c.root.visible) return;
      const u = c.at + 0.035 * Math.sin(elapsed * 0.11 + c.phase);
      fly(c, SKY_CURVE, u, elapsed, 3.1 + (i % 3) * 0.4);
    });
    feather.emissiveIntensity = 0.34 - 0.04 * night;

    lanterns.visible = e.skyLanterns > 0.01;
    if (lanterns.visible) {
      paths.forEach((p, i) => {
        const u = (p.start + elapsed * p.pace * 0.018) % 1;
        const size = p.size * smoothstep(e.skyLanterns * LANTERNS, i, i + 2) * smoothstep(u, 0, 0.06) * (1 - smoothstep(u, 0.9, 1));
        pose.makeRotationY(p.turn + elapsed * 0.12).scale(here.setScalar(Math.max(0.0001, size)));
        pose.setPosition(p.x + Math.sin(elapsed * 0.24 + p.turn) * 0.9 + e.wind * u * 7, 2.5 + u * 27, p.z);
        lanterns.setMatrixAt(i, pose);
      });
      lanterns.instanceMatrix.needsUpdate = true;
      lanternMaterial.color.setScalar(0.5 + 0.28 * night);
    }

    for (const { points, amount } of drifts) {
      const level = clamp(amount(awakening), 0, 1);
      points.visible = level > 0.005;
      const u = points.material.uniforms;
      u.uTime.value = elapsed;
      u.uWind.value = e.wind;
      u.uAmount.value = level;
      u.uShade.value = lerp(1, 0.42, night);
    }
    rain.visible = e.rain > 0.01;
    rainMaterial.uniforms.uTime.value = elapsed;
    rainMaterial.uniforms.uWind.value = e.wind;
    rainMaterial.uniforms.uAmount.value = e.rain;
    rainMaterial.uniforms.uShade.value = lerp(1, 0.5, night);

    updateTalismans(dt, elapsed);
    updateArcs(dt, elapsed);
    embers.update(dt);
  };

  const dispose = (): void => {
    talismans.splice(0).forEach(dropTalisman);
    arcs.splice(0).forEach(dropArc);
    for (const g of [disc, rim, ...Object.values(shapes)]) g.dispose();
    lanterns.dispose();
    glow.dispose();
    beamTexture.dispose();
  };

  return { group, update, triggerEvent, dispose };
}
