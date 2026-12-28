// The cast of the Burning Pagoda: ink demons and the mountain boss, and the talismans and thunder that seal them. Callers
// sync plain visual state every frame. The lanterns, fireworks and ambient life beside them live in world-lanterns.ts.

import * as THREE from "three";
import {
  CINNABAR, CYAN, GOLD, LABEL_LAYER, Plaque, centred, createActorKit, curve, paintBoard, painted, vec, type Rows,
} from "./world-actor-kit";
import { Pieces, TAU, blob, damp, noise3, place, taperedTube } from "./world-architecture";
import type { GameMode } from "./modes";
import { buildShanshuiLanterns, type ShanshuiLanterns } from "./world-lanterns";

export interface DemonVisual {
  readonly id: number;
  readonly kind: "imp" | "elite" | "boss";
  readonly lane: 0 | 1 | 2;
  /** 0 behind the demon gate, 1 at the seal altar. */
  readonly progress: number;
  readonly remainingSeals: number;
  readonly maxSeals: number;
  readonly stunned: boolean;
  /** Above 0 the demon flashes and recoils. */
  readonly flinch: number;
  readonly charLabel: string;
  /** Empty when the difficulty hides the reading. */
  readonly pinyin: string;
  readonly meaning: string;
}

export interface ShanshuiActors extends Omit<ShanshuiLanterns, "update" | "cast"> {
  group: THREE.Group;
  /** Lightning in the air, 0..1, for the caller to feed into light and bloom. */
  flash(): number;
  syncDemons(demons: readonly DemonVisual[], lockedId: number | null): void;
  /** Throws a sealing talisman from `from`, the brush tip. */
  fireProjectile(demonId: number, char: string, destroyed: boolean, from: THREE.Vector3): void;
  /** Leaves only the actors of `mode` on stage; a paused run waits out of sight while another scenario is previewed. */
  showCast(mode: GameMode): void;
  triggerQiThunder(): void;
  update(dt: number, elapsed: number, camera: THREE.Camera): void;
}

type Kind = DemonVisual["kind"];

const { lerp, smoothstep, clamp } = THREE.MathUtils;
const [INK, OBSIDIAN, ROCK, BONE, BLOOD] = ["#14151c", "#2c2836", "#262a33", "#cdbb92", "#5c120e"].map((h) => new THREE.Color(h));

// ---------------------------------------------------------------------------
// Sculpting
// ---------------------------------------------------------------------------

const mirrored = (rows: Rows, side: number): Rows => rows.map(([x, y, z]) => [x * side, y, z] as const);

/** Reads evenly spaced stops at t. */
function profile(stops: readonly number[], t: number): number {
  const k = Math.min(stops.length - 1.001, t * (stops.length - 1));
  return lerp(stops[Math.floor(k)], stops[Math.floor(k) + 1], k % 1);
}

/** A curved horn with growth rings. */
const horn = (rows: Rows, girth: number): THREE.BufferGeometry => taperedTube(curve(rows, 30), (t) => girth * (1 - t) ** 0.8 * (1 + 0.1 * Math.sin(t * 46)) + 0.003, 10);

const hornTint = (p: THREE.Vector3): THREE.Color => OBSIDIAN.clone().lerp(BLOOD, smoothstep(p.y, 1.25, 1.95));

/** Wraith robe: a hunched, folded column of ink whose hem the shader tears away. */
function robe(girth: number): THREE.BufferGeometry {
  const spine = curve([[0, -1.35, -0.5], [0, -0.8, -0.24], [0, -0.2, -0.04], [0, 0.34, 0.03], [0, 0.72, 0.14]], 34);
  const g = taperedTube(spine, (t) => girth * profile([0.62, 0.52, 0.4, 0.35, 0.37, 0.36, 0.13], t), 40);
  const pos = g.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const loose = 1 - smoothstep(y, -0.9, 0.45);
    const k = 1 + loose * (0.13 * Math.sin(Math.atan2(x, z + 0.1) * 8 + y * 2.4) + 0.2 * noise3(x * 2.2, y * 1.6, z * 2.2));
    pos.setXYZ(i, x * k, y, z * k * 0.86);
  }
  g.computeVertexNormals();
  return g;
}

/** Demons face +z, stand about 2.8 units tall, and pivot at the chest. */
function sculptBody(kind: Kind): THREE.BufferGeometry {
  const parts = new Pieces();
  const boss = kind === "boss";
  const heavy = kind !== "imp";
  parts.add(robe(heavy ? 1.2 : 1), null, (p) => INK.clone().lerp(BLOOD, 0.4 * smoothstep(noise3(p.x * 3, p.y * 1.2, p.z * 3), 0.25, 0.7)));

  // Oni mask: skull, muzzle, scowling brow.
  parts.add(blob(0.31, 18, 0.1, 2.4, 3), place(0, 0.86, 0.2, 0, 0, 0, 0.98, 1.08, 1), INK);
  parts.add(blob(0.18, 12, 0.14, 2, 8), place(0, 0.71, 0.4, 0, 0, 0, 1.2, 0.72, 0.8), OBSIDIAN);
  parts.add(blob(0.05, 8, 0.1, 2, 5), place(0, 0.79, 0.53), OBSIDIAN);
  for (const side of [-1, 1]) {
    parts.add(taperedTube(curve(mirrored([[0.02, 0.85, 0.53], [0.13, 0.94, 0.52], [0.29, 1.07, 0.36]], side), 12), (t) => 0.055 * (1 - 0.55 * t), 8), null, OBSIDIAN);
    parts.add(horn(mirrored([[0.24, 0.84, 0.16], [0.4, 0.92, 0.04], [0.58, 1.06, -0.1]], side), 0.09), null, INK);
    parts.add(new THREE.ConeGeometry(0.026, 0.17, 7), place(side * 0.125, 0.71, 0.52, 0, 0.15, side * -0.12), BONE);
    parts.add(new THREE.ConeGeometry(0.017, 0.09, 6), place(side * 0.05, 0.605, 0.555, 0, Math.PI), BONE);
    parts.add(horn(mirrored(heavy
      ? [[0.17, 1.06, 0.18], [0.44, 1.24, 0.12], [0.62, 1.56, 0.16], [0.5, 1.98, 0.36]]
      : [[0.15, 1.06, 0.2], [0.32, 1.26, 0.16], [0.36, 1.48, 0.24], [0.26, 1.7, 0.42]], side), heavy ? 0.12 : 0.085), null, hornTint);
    if (heavy) parts.add(horn(mirrored([[0.1, 1.12, 0.3], [0.17, 1.32, 0.42], [0.16, 1.48, 0.6]], side), 0.055), null, hornTint);

    // Drooping sleeves reach for the pavilion and end in claws.
    const reach = heavy ? 1.22 : 1;
    const arm = curve(mirrored([[0.24 * reach, 0.46, 0.08], [0.58 * reach, 0.24, 0.2], [0.68 * reach, -0.04, 0.5], [0.5 * reach, -0.02, 0.86]], side), 18);
    parts.add(taperedTube(arm, (t) => reach * profile([0.17, 0.12, 0.11, 0.16, 0.2], t), 14), null, INK);
    const wrist = arm[17];
    for (let k = 0; k < 4; k++) {
      const [dx, dy] = [(k - 1.5) * 0.075, k === 0 ? -0.08 : 0];
      parts.add(taperedTube(curve([[wrist.x, wrist.y, wrist.z - 0.05], [wrist.x + dx, wrist.y + 0.07 + dy, wrist.z + 0.16], [wrist.x + dx * 1.7, wrist.y - 0.02 + dy, wrist.z + 0.34], [wrist.x + dx * 1.8, wrist.y - 0.17 + dy, wrist.z + 0.4]], 9), (t) => 0.036 * (1 - t) + 0.003, 6), null, (p) => INK.clone().lerp(BONE, smoothstep(p.z, wrist.z + 0.22, wrist.z + 0.42)));
    }
  }

  if (heavy) {
    // Shoulder mantle: two courses of ink feathers, widest over the arms.
    for (const [count, r, y, long] of [[17, 0.5, 0.4, 0.62], [13, 0.36, 0.56, 0.5]]) {
      for (let k = 0; k < count; k++) {
        const a = (k / count) * TAU;
        const wide = r * (1 + 0.5 * Math.abs(Math.sin(a)));
        const quill = new THREE.ConeGeometry(0.115, long, 5);
        quill.scale(1, 1, 0.35);
        quill.rotateX(Math.PI * 0.68);
        parts.add(quill, place(Math.sin(a) * wide, y, Math.cos(a) * wide * 0.72 + 0.04, a), k % 2 ? OBSIDIAN : BLOOD.clone().lerp(INK, 0.45));
      }
    }
    // Crest down the back of the skull.
    for (let k = 0; k < 7; k++) parts.add(horn([[0, 1.14 - k * 0.09, 0.2 - k * 0.075], [0, 1.4 - k * 0.09, 0.08 - k * 0.1], [0, 1.6 - k * 0.12, -0.16 - k * 0.11]], 0.06), null, k % 2 ? BLOOD : OBSIDIAN);
  }
  if (boss) {
    // It carries its mountain: karst spires rise from the shoulders.
    for (const [x, z, h, r, seed] of [[0.62, 0, 1.05, 0.25, 1], [0.92, 0.04, 0.72, 0.2, 2], [0.44, -0.26, 1.3, 0.2, 3], [1.1, -0.1, 0.42, 0.16, 4]]) {
      for (const side of [-1, 1]) {
        const spire = taperedTube(curve([[0, -0.22, 0], [side * 0.03, h * 0.5, 0], [side * 0.1, h, -0.04]], 18), (t) => r * (1 - t ** 1.7) * (1 + 0.32 * noise3(t * 9, seed, side)) + 0.004, 9);
        parts.add(spire, place(side * x, 0.42, z), (p, n) => ROCK.clone().lerp(OBSIDIAN, 0.5 + 0.5 * noise3(p.x * 5, p.y * 7, p.z * 5)).multiplyScalar(1 + 0.7 * Math.max(0, n.y)));
      }
    }
  }
  return parts.merge();
}

/** Slanted eyes and a thin burning grin; the boss opens a third eye. */
function sculptEyes(kind: Kind): THREE.BufferGeometry {
  const parts = new Pieces();
  const big = kind === "imp" ? 1 : 1.18;
  const hot = (p: THREE.Vector3, n: THREE.Vector3): THREE.Color => new THREE.Color(1, 0.2, 0.06).lerp(new THREE.Color(1.15, 0.52, 0.16), smoothstep(n.z, 0.75, 1) * (p.y > 0.7 ? 1 : 0));
  for (const side of [-1, 1]) parts.add(new THREE.SphereGeometry(0.078, 16, 10), place(side * 0.135, 0.865, 0.475, side * 0.28, 0, side * 0.42, 1.3 * big, 0.56 * big, 0.55), hot);
  if (kind === "boss") parts.add(new THREE.SphereGeometry(0.06, 14, 10), place(0, 1.03, 0.49, 0, -0.25, 0, 0.5, 1.35, 0.5), hot);
  parts.add(taperedTube(curve([[-0.17, 0.7, 0.5], [-0.07, 0.645, 0.555], [0, 0.66, 0.565], [0.07, 0.645, 0.555], [0.17, 0.7, 0.5]], 20), (t) => 0.004 + 0.013 * Math.sin(t * Math.PI), 6), null, new THREE.Color(0.8, 0.2, 0.07));
  return parts.merge();
}

function sculptCrown(): THREE.BufferGeometry {
  const parts = new Pieces();
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * TAU;
    const [s, c, h] = [Math.sin(a), Math.cos(a), k % 2 ? 0.34 : 0.56];
    parts.add(horn([[s * 0.5, -0.12, c * 0.5], [s * 0.6, h * 0.4, c * 0.6], [s * 0.52, h, c * 0.52]], 0.062), null, (p) => OBSIDIAN.clone().lerp(CINNABAR, 0.45 * smoothstep(p.y, 0.3, 0.6)));
  }
  return parts.merge();
}

/** Living ink: torn at the hem, lit at the rim, burning away as `uDissolve` climbs. */
function createWraithMaterial(seed: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    side: THREE.DoubleSide,
    vertexColors: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: { value: 0 }, uSeed: { value: seed }, uDissolve: { value: 1 }, uFlash: { value: 0 }, uStun: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float uTime, uSeed;
      varying vec3 vAt, vNormalV, vEye, vTint;
      varying float vUp;
      #include <fog_pars_vertex>
      void main() {
        vAt = position;
        vTint = color;
        vec3 p = position;
        float loose = 1.0 - smoothstep(-1.2, 0.3, p.y);
        p.x += sin(uTime * 1.9 + p.y * 3.6 + uSeed) * 0.17 * loose;
        p.z += cos(uTime * 1.5 + p.y * 3.1 + uSeed * 2.0) * 0.13 * loose;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        vNormalV = normalMatrix * normal;
        vUp = normalize(mat3(modelMatrix) * normal).y;
        vEye = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uSeed, uDissolve, uFlash, uStun;
      varying vec3 vAt, vNormalV, vEye, vTint;
      varying float vUp;
      #include <fog_pars_fragment>
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) {
        vec3 i = floor(x), f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      void main() {
        float strand = noise(vAt * vec3(9.0, 1.7, 9.0) + vec3(0.0, uTime * 0.55, uSeed));
        float tear = 1.0 - smoothstep(-1.3, -0.35, vAt.y);
        if (strand < tear * 1.05 - 0.12) discard;
        float ash = noise(vAt * 4.2 + uSeed) * 0.75 + noise(vAt * 11.0) * 0.25;
        float burn = ash - (uDissolve * 1.15 - 0.08);
        if (burn < 0.0) discard;
        vec3 n = normalize(vNormalV) * (gl_FrontFacing ? 1.0 : -1.0);
        float rim = pow(1.0 - clamp(dot(n, normalize(vEye)), 0.0, 1.0), 2.4) * (gl_FrontFacing ? 1.0 : 0.15);
        vec3 col = vTint * (0.45 + 0.75 * max(0.0, vUp * 0.5 + 0.5)) * (0.7 + 0.6 * strand);
        vec3 edge = mix(vec3(0.62, 0.2, 0.13), vec3(0.22, 0.34, 0.5), smoothstep(-0.2, 0.8, vUp));
        col += edge * rim * 0.7;
        float vein = smoothstep(0.026, 0.0, abs(noise(vAt * 4.6 + vec3(uTime * 1.4, 0.0, uSeed)) - 0.5));
        col = mix(col, col * 0.6 + vec3(0.12, 0.5, 0.62) * rim + vec3(0.25, 1.1, 1.35) * vein, uStun);
        col = mix(col, vec3(2.3, 0.95, 0.42) * (0.35 + rim), uFlash * 0.85);
        col += vec3(3.0, 0.9, 0.22) * smoothstep(0.1, 0.0, burn) * step(0.01, uDissolve);
        gl_FragColor = vec4(col, 1.0);
        // Half the valley's haze: a demon stays an ink stroke even far out.
        gl_FragColor.rgb = mix(col, fogColor, 0.5 * (1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth)));
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// Painted textures
// ---------------------------------------------------------------------------

const paintSeal = (char: string) => (ctx: CanvasRenderingContext2D): void => {
  const wash = ctx.createRadialGradient(128, 118, 10, 128, 128, 124);
  for (const [at, c] of [[0, "#e24a30"], [0.75, "#b52a1c"], [1, "#7c1710"]] as const) wash.addColorStop(at, c);
  ctx.fillStyle = wash;
  ctx.strokeStyle = "#ffd98a";
  for (const [r, w] of [[122, 6], [106, 2]]) {
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, TAU);
    if (w > 2) ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = "#ffe9b4";
  centred(ctx, char, 128, 128, [...char].length > 1 ? 84 : 148, 600, 196);
};

/** Talisman band: gilt borders and seal script on cinnabar, wrapped around each demon. */
function paintBand(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = "rgba(168,26,14,0.62)";
  ctx.fillRect(0, 6, 1024, 84);
  ctx.fillStyle = "#ffd07a";
  for (const y of [4, 84]) ctx.fillRect(0, y, 1024, 7);
  [..."敕令封妖鎮邪山水"].forEach((char, k) => {
    centred(ctx, char, 64 + k * 128, 48, 58);
    ctx.fillRect(k * 128 - 2, 26, 4, 44);
  });
}

function paintReticle(ctx: CanvasRenderingContext2D): void {
  ctx.translate(128, 128);
  ctx.strokeStyle = ctx.fillStyle = "#ffffff";
  for (let k = 0; k < 4; k++) {
    ctx.rotate(Math.PI / 2);
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(0, 0, 108, -0.56, 0.56);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 92, -0.7, 0.7);
    ctx.stroke();
    ctx.beginPath();
    for (const [x, y] of [[84, 0], [112, -13], [112, 13]]) ctx.lineTo(x, y);
    ctx.fill();
  }
}

function paintDemonPlaque(ctx: CanvasRenderingContext2D, v: DemonVisual, locked: boolean, threat: number): void {
  paintBoard(ctx, 74, locked, false);
  // Urgency arc: it fills and reddens as the demon closes in.
  const arch = (to: number, width: number, style: string): void => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let k = 0; k <= 40; k++) {
      const u = (k / 40) * to;
      ctx.lineTo(46 + u * 420, 62 - 44 * Math.sin(u * Math.PI));
    }
    ctx.stroke();
  };
  arch(1, 18, "rgba(22,13,14,0.9)");
  if (threat > 0) arch(threat, 11, `#${GOLD.clone().lerp(CINNABAR, smoothstep(threat, 0.3, 0.8)).getHexString()}`);
  ctx.fillStyle = "#fff3d6";
  centred(ctx, v.charLabel, 256, 156, 122, 600, 400);
  if (v.pinyin) {
    ctx.fillStyle = "#ffca6b";
    centred(ctx, v.pinyin, 256, 242, 42, 500, 410);
  }
  ctx.fillStyle = "#e6dcc6";
  centred(ctx, v.meaning, 256, v.pinyin ? 292 : 262, 36, 500, 410);
  for (let k = 0; v.maxSeals > 1 && k < v.maxSeals; k++) {
    ctx.fillStyle = k < v.remainingSeals ? "#ff5a36" : "#4a3a34";
    ctx.beginPath();
    ctx.arc(256 + (k - (v.maxSeals - 1) / 2) * 28, 326, 9, 0, TAU);
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

const LANE_X = [-3.8, 0, 3.8] as const;
/** Share of a lane's spread left where it passes between the gate's inner columns. */
const GATE_SQUEEZE = 0.6;
const SIZE: Readonly<Record<Kind, number>> = { imp: 1.28, elite: 1.66, boss: 3.6 };
/** Height of the horn tips above the pivot, in body units. */
const CROWN_TOP: Readonly<Record<Kind, number>> = { imp: 1.78, elite: 2.05, boss: 2.2 };

/** Where a demon hovers at `progress`: out through the demon gate, then straight down its lane of the causeway. */
function lanePoint(kind: Kind, lane: 0 | 1 | 2, progress: number, out: THREE.Vector3): THREE.Vector3 {
  if (kind === "boss") return out.set(0, 4.6, lerp(-11, -3.2, progress));
  const z = lerp(-12.5, 4.8, progress);
  return out.set(LANE_X[lane] * lerp(GATE_SQUEEZE, 1, smoothstep(z, -11.5, -7)), 2.6, z);
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

interface DemonActor {
  view: DemonVisual;
  readonly root: THREE.Group;
  readonly ink: THREE.ShaderMaterial;
  readonly fire: THREE.MeshBasicMaterial;
  readonly smoke: THREE.SpriteMaterial;
  readonly wisps: THREE.Sprite[];
  readonly rings: THREE.Mesh[];
  readonly crown: THREE.Mesh | null;
  readonly plaque: Plaque;
  readonly phase: number;
  progress: number;
  risen: number;
  hit: number;
  stun: number;
  /** Talismans still in the air; rings and the body wait for them to land. */
  incoming: number;
  /** Seconds since it left the field, once nothing is on its way to it. */
  gone: number;
}

export function buildShanshuiActors(scene: THREE.Scene, software: boolean): ShanshuiActors {
  const kit = createActorKit(scene, software);
  const { group, calm, rng, glow, embers, eye, facing, own, play, spread, burst, flash, shockwave, strike } = kit;
  const lanterns = buildShanshuiLanterns(kit);
  const cast = new THREE.Group();
  group.add(cast);
  const [reticleMap, bandMap] = [own(painted(256, 256, paintReticle)), own(painted(1024, 96, paintBand))];
  bandMap.wrapS = THREE.RepeatWrapping;
  const forms = Object.fromEntries((["imp", "elite", "boss"] as const).map((k) => [k, { body: own(sculptBody(k)), eyes: own(sculptEyes(k)) }])) as Record<Kind, { body: THREE.BufferGeometry; eyes: THREE.BufferGeometry }>;
  const crownForm = own(sculptCrown());
  const bandForm = own(new THREE.CylinderGeometry(1, 1, 0.19, 72, 1, true));
  const bandMaterial = own(new THREE.MeshBasicMaterial({ map: bandMap, color: new THREE.Color(1.05, 0.86, 0.72), transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false }));
  const crownMaterial = own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.4, emissive: "#ff4824", emissiveIntensity: 0.16 }));
  const disc = own(new THREE.CircleGeometry(0.8, 40));

  const reticleMaterial = own(new THREE.SpriteMaterial({ map: reticleMap, color: new THREE.Color(1, 0.72, 0.3), transparent: true, opacity: 0.62, depthTest: false, depthWrite: false, fog: false }));
  const reticle = new THREE.Sprite(reticleMaterial);
  reticle.layers.set(LABEL_LAYER);
  reticle.renderOrder = 13;
  reticle.visible = false;
  cast.add(reticle);

  const demons = new Map<number, DemonActor>();
  /** Already off the field, still playing their exit. */
  const leaving: DemonActor[] = [];
  let lockedId: number | null = null;
  const [at, turn] = [vec(0, 0, 0), new THREE.Quaternion()];

  const trimRings = (a: DemonActor): void => {
    const want = clamp(Math.round(a.view.remainingSeals), 0, 8);
    while (a.rings.length > want) {
      const ring = a.rings.pop();
      if (!ring) break;
      ring.updateWorldMatrix(true, false);
      for (let k = 0; k < 26; k++) {
        const [s, c] = [Math.sin((k / 26) * TAU), Math.cos((k / 26) * TAU)];
        const p = vec(s, 0, c).applyMatrix4(ring.matrixWorld);
        embers.spawn(p, p.clone().sub(a.root.position).normalize().multiplyScalar(3 + rng() * 3), k % 2 ? CINNABAR : GOLD, 0.42, 0.9, 2.4);
      }
      ring.removeFromParent();
    }
    while (a.rings.length < want) {
      const ring = new THREE.Mesh(bandForm, bandMaterial);
      ring.renderOrder = 5;
      a.rings.push(ring);
      a.root.add(ring);
    }
  };

  const hatchDemon = (view: DemonVisual): DemonActor => {
    const { kind } = view;
    const phase = rng() * TAU;
    const root = new THREE.Group();
    const ink = createWraithMaterial(phase * 3);
    const fire = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    const smoke = new THREE.SpriteMaterial({ map: glow, color: "#15121c", transparent: true, opacity: 0, depthWrite: false });
    const body = new THREE.Mesh(forms[kind].body, ink);
    body.castShadow = !software;
    root.add(body, new THREE.Mesh(forms[kind].eyes, fire));
    const crown = kind === "boss" ? new THREE.Mesh(crownForm, crownMaterial) : null;
    if (crown) root.add(crown);
    const wisps = Array.from({ length: (kind === "boss" ? 9 : 4) - (software ? 2 : 0) }, () => new THREE.Sprite(smoke));
    wisps.forEach((w) => (w.renderOrder = 4));
    root.add(...wisps);
    const plaque = new Plaque();
    cast.add(root, plaque.sprite);
    root.scale.setScalar(SIZE[kind]);
    lanePoint(kind, view.lane, view.progress, root.position);
    if (kind === "boss") shockwave(root.position.clone().setY(0.25), 9, CINNABAR, true);
    return { view, root, ink, fire, smoke, wisps, rings: [], crown, plaque, phase, progress: view.progress, risen: 0, hit: 0, stun: 0, incoming: 0, gone: 0 };
  };

  const dropDemon = (a: DemonActor): void => {
    a.root.removeFromParent();
    for (const m of [a.ink, a.fire, a.smoke, a.plaque]) m.dispose();
  };

  const poseDemon = (a: DemonActor, dt: number, elapsed: number): void => {
    const { view, root, phase } = a;
    const boss = view.kind === "boss";
    const size = SIZE[view.kind];
    const fading = clamp((a.gone - 0.1) / (boss ? 1.4 : 0.6), 0, 1);
    a.progress += (view.progress - a.progress) * damp(5, dt);
    a.risen = Math.min(1, a.risen + dt / (boss ? 2.4 : 1.1));
    a.hit = Math.max(0, a.hit - dt * 2.6);
    a.stun += ((view.stunned ? 1 : 0) - a.stun) * damp(8, dt);
    const recoil = Math.max(a.hit, clamp(view.flinch / 0.45, 0, 1));
    const rise = 1 - (1 - a.risen) ** 3;
    const drift = elapsed * (1 - 0.8 * a.stun) + phase;

    lanePoint(view.kind, view.lane, a.progress, root.position);
    root.position.x += Math.sin(drift * 0.7) * 0.22;
    root.position.y += Math.sin(drift * (boss ? 0.9 : 1.8)) * (boss ? 0.3 : 0.2) - (1 - rise) * (boss ? 7 : 2.2) + fading * 0.8 - a.stun * 0.25;
    root.position.z -= recoil * (boss ? 0.6 : 0.9);
    root.rotation.set(-0.38 * recoil + 0.05 * Math.sin(drift * 1.3), Math.atan2(eye.x - root.position.x, eye.z - root.position.z) * 0.7 + 0.1 * Math.sin(drift * 0.6), 0.07 * Math.sin(drift * 0.9) + 0.2 * a.stun * Math.sin(elapsed * 2.2 + phase));

    const u = a.ink.uniforms;
    u.uTime.value = elapsed;
    u.uDissolve.value = Math.max(1 - rise, fading);
    u.uFlash.value = recoil * (calm ? 0.35 : 0.8);
    u.uStun.value = a.stun;
    const blaze = (2.1 + 0.4 * Math.sin(elapsed * 6.1 + phase) + 2 * recoil) * (1 - fading) * smoothstep(rise, 0.3, 0.8) * (1 - 0.65 * a.stun);
    a.fire.color.setScalar(Math.max(0.02, blaze));
    root.children[1].visible = fading < 0.6 && rise > 0.35;

    a.wisps.forEach((w, k) => {
      const spin = elapsed * (0.35 + 0.05 * k) + k * 2.4 + phase;
      const wide = boss ? 0.75 + 0.35 * (k % 3) : 0.42;
      w.position.set(Math.sin(spin) * wide, -0.95 + 0.2 * Math.sin(spin * 1.7) + (boss ? (k % 3) * 0.3 : 0), Math.cos(spin) * wide * 0.6 - 0.25);
      w.scale.setScalar((boss ? 2 : 1.35) + 0.25 * Math.sin(spin * 1.3));
    });
    a.smoke.opacity = (boss ? 0.6 : 0.5) * rise * (1 - fading);

    if (!a.incoming) trimRings(a);
    a.rings.forEach((ring, k) => {
      const way = k % 2 ? -1 : 1;
      const lift = boss ? lerp(-0.55, 0.62, a.rings.length > 1 ? k / (a.rings.length - 1) : 0.5) : k * 0.42 - 0.16;
      ring.position.y = lift;
      ring.rotation.set(way * (0.2 + 0.05 * Math.sin(elapsed + k)), elapsed * way * (boss ? 0.45 : 0.9) + k, way * 0.16);
      ring.scale.setScalar(Math.max(0.001, (boss ? 1.3 + 0.1 * (k % 2) : 0.92 + k * 0.16) * rise * (1 - fading)));
    });
    if (a.crown) {
      a.crown.position.y = 1.55 + 0.05 * Math.sin(elapsed * 1.2);
      a.crown.rotation.y = elapsed * 0.35;
      a.crown.scale.setScalar(Math.max(0.001, 0.8 * rise * (1 - fading)));
    }

    const locked = view.id === lockedId && a.gone === 0;
    const threat = Math.round(clamp(view.progress, 0, 1) * 24) / 24;
    a.plaque.paint(JSON.stringify([view.charLabel, view.pinyin, view.meaning, view.remainingSeals, view.maxSeals, threat, locked]), (ctx) => paintDemonPlaque(ctx, view, locked, threat));
    a.plaque.material.opacity = smoothstep(rise, 0.5, 1) * (1 - smoothstep(fading, 0, 0.4));
    // The boss outgrows the picture as it nears, so its label slides down over the horns to stay in view.
    const ceiling = eye.y + 0.33 * root.position.distanceTo(eye) - 3;
    a.plaque.pose(root.position.x, Math.min(root.position.y + size * CROWN_TOP[view.kind], ceiling), root.position.z, eye, (locked ? 2.5 : 2.1) * (boss ? 1.2 : 1), 20 + a.progress + (locked ? 2 : 0));
    if (locked) {
      reticle.visible = true;
      reticle.position.copy(root.position);
      reticle.position.y += size * 0.2;
      reticle.scale.setScalar((boss ? 10.5 : 3.9 * size) * (1 + 0.03 * Math.sin(elapsed * 4)));
      reticleMaterial.rotation = elapsed * 0.5;
    }
  };

  const syncDemons = (views: readonly DemonVisual[], locked: number | null): void => {
    lockedId = locked;
    const seen = new Set<number>();
    for (const view of views) {
      seen.add(view.id);
      const known = demons.get(view.id);
      if (known && known.view.kind === view.kind) known.view = view;
      else {
        if (known) leaving.push(known);
        demons.set(view.id, hatchDemon(view));
      }
    }
    for (const [id, a] of demons) {
      if (seen.has(id)) continue;
      demons.delete(id);
      leaving.push(a);
    }
  };

  const fireProjectile = (demonId: number, char: string, destroyed: boolean, from: THREE.Vector3): void => {
    // The caller may already have taken a sealed demon off the field.
    const foe = demons.get(demonId) ?? leaving.findLast((a) => a.view.id === demonId);
    const aim = foe ? foe.root.position : vec(0, 3.4, -4);
    const start = from.clone();
    const texture = painted(256, 256, paintSeal(char));
    const face = new THREE.MeshBasicMaterial({ map: texture, color: new THREE.Color(1.7, 1.45, 1.2), transparent: true, fog: false, depthWrite: false });
    const halo = new THREE.SpriteMaterial({ map: glow, color: "#ff9a3c", transparent: true, opacity: 0.85, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
    const root = new THREE.Group();
    const aura = new THREE.Sprite(halo);
    aura.scale.setScalar(4.2);
    root.add(aura, new THREE.Mesh(disc, face));
    root.children.forEach((o, k) => (o.renderOrder = 14 + k));
    root.position.copy(start);
    group.add(root);
    if (foe) foe.incoming++;
    const bow = vec(rng() > 0.5 ? 1.6 : -1.6, 2.4, 0.8);
    const last = start.clone();
    play({
      age: 0,
      span: 0.32,
      step: (u) => {
        const k = u ** 1.2;
        root.position.lerpVectors(start, aim, k).addScaledVector(bow, Math.sin(k * Math.PI));
        root.quaternion.copy(facing).multiply(turn.setFromAxisAngle(at.set(0, 0, 1), (1 - k) * -4));
        root.scale.setScalar(1.15 - 0.3 * k);
        for (let s = 0; s < 5; s++) embers.spawn(last.clone().lerp(root.position, s / 5).add(spread(0.16)), spread(0.7), s % 2 ? CINNABAR : GOLD, 0.5, 0.5, 0.4);
        last.copy(root.position);
      },
      done: () => {
        const big = foe?.view.kind === "boss";
        burst(root.position, destroyed ? 70 : 48, destroyed ? 9 : 6.5, CINNABAR, 0.58, 1.2, 2.6);
        shockwave(root.position, (destroyed ? 4.6 : 3) * (big ? 1.6 : 1), GOLD);
        if (destroyed) shockwave(root.position, big ? 10 : 6.6, CINNABAR);
        flash(destroyed ? 0.22 : 0.1);
        if (!foe) return;
        foe.incoming--;
        foe.hit = 1;
      },
      free: () => {
        root.removeFromParent();
        for (const m of [texture, face, halo]) m.dispose();
      },
    });
  };

  const triggerQiThunder = (): void => {
    const targets = [...demons.values()].map((a) => a.root.position.clone());
    const causeway = [vec(LANE_X[0], 0.1, -5), vec(LANE_X[1], 0.1, 1.5), vec(LANE_X[2], 0.1, -8)];
    for (let k = 0; k < 3; k++) {
      const to = targets[k] ?? causeway[k];
      strike(vec(to.x + (rng() - 0.5) * 9, 26, to.z - 3), to, k === 1 ? GOLD : CYAN, k * 0.07, 1);
    }
  };

  const update = (dt: number, elapsed: number, camera: THREE.Camera): void => {
    kit.begin(dt, camera);
    reticle.visible = false;
    for (const a of demons.values()) poseDemon(a, dt, elapsed);
    for (let i = leaving.length - 1; i >= 0; i--) {
      const a = leaving[i];
      if (!a.incoming) a.gone += dt;
      poseDemon(a, dt, elapsed);
      if (a.gone > 0.1 && rng() < dt * 60) embers.spawn(a.root.position.clone().add(spread(SIZE[a.view.kind] * 0.8)), vec(0, 1.6, 0), CINNABAR, 0.4, 1, -0.4);
      if (a.gone > (a.view.kind === "boss" ? 1.5 : 0.7)) dropDemon(leaving.splice(i, 1)[0]);
    }
    lanterns.update(dt, elapsed);
    kit.finish(dt);
  };

  const dispose = (): void => {
    for (const a of [...demons.values(), ...leaving.splice(0)]) dropDemon(a);
    demons.clear();
    lanterns.dispose();
    kit.dispose();
  };

  const showCast = (mode: GameMode): void => {
    cast.visible = mode === "demons";
    lanterns.cast.visible = mode === "lanterns";
  };

  return { ...lanterns, group, flash: kit.flashLevel, syncDemons, fireProjectile, showCast, triggerQiThunder, update, dispose };
}
