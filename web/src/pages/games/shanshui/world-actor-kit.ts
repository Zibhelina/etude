// What every actor in the valley shares: painted labels and textures, sparks, shockwaves, lightning and one-shot effects.

import * as THREE from "three";
import { createGlowParticleTexture, createSeededRng } from "../shared3d/studio3d";
import { calmMotion } from "./motion";
import { TAU } from "./world-architecture";
import { Embers } from "./world-fx";

/** Overhead labels live on this layer, so the river's mirror pass never draws them upside down. */
export const LABEL_LAYER = 1;

export type Rows = ReadonlyArray<readonly [number, number, number]>;

export const vec = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const { clamp } = THREE.MathUtils;
const FONT = '"LXGW WenKai", "STKaiti", "KaiTi", "Noto Serif CJK SC", "Songti SC", "Source Han Serif SC", serif';

export const [GOLD, CINNABAR, JADE, WHITE, CYAN] = ["#ffc65a", "#ff4824", "#7dffce", "#fff4dc", "#7fe9ff"].map((h) => new THREE.Color(h));

export const curve = (rows: Rows, steps: number): THREE.Vector3[] => new THREE.CatmullRomCurve3(rows.map(([x, y, z]) => vec(x, y, z))).getPoints(steps);

export function painted(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  [c.width, c.height] = [w, h];
  const ctx = c.getContext("2d");
  if (ctx) paint(ctx);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Centres `text` by its ink box: CJK fonts disagree about their baselines. */
export function centred(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, weight = 600, maxWidth = 1000): void {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const m = ctx.measureText(text);
  ctx.fillText(text, x, y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2, maxWidth);
}

function paintRing(ctx: CanvasRenderingContext2D): void {
  const g = ctx.createRadialGradient(128, 128, 70, 128, 128, 126);
  for (const [at, a] of [[0, 0], [0.62, 0.16], [0.84, 1], [0.92, 0.5], [1, 0]]) g.addColorStop(at, `rgba(255,255,255,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
}

export const [PLAQUE_W, PLAQUE_H] = [512, 352];

export function paintBoard(ctx: CanvasRenderingContext2D, top: number, lit: boolean, urgent: boolean): void {
  ctx.shadowColor = lit ? "#ffb347" : "rgba(0,0,0,0.6)";
  ctx.shadowBlur = lit ? 26 : 12;
  ctx.fillStyle = "rgba(22,13,14,0.93)";
  ctx.beginPath();
  ctx.roundRect(34, top, PLAQUE_W - 68, PLAQUE_H - top - 26, 22);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = urgent ? "#ff5a36" : lit ? "#ffd884" : "#8d6a3c";
  ctx.lineWidth = lit ? 9 : 4;
  ctx.stroke();
}

/** Overhead label; it repaints only when its content does, and holds a readable size at any distance. */
export class Plaque {
  readonly material: THREE.SpriteMaterial;
  readonly sprite: THREE.Sprite;
  private readonly texture: THREE.CanvasTexture;
  private key = "";

  constructor() {
    this.texture = painted(PLAQUE_W, PLAQUE_H, () => undefined);
    this.material = new THREE.SpriteMaterial({ map: this.texture, color: "#dcdcdc", transparent: true, depthTest: false, depthWrite: false, fog: false });
    this.sprite = new THREE.Sprite(this.material);
    this.sprite.layers.set(LABEL_LAYER);
    this.sprite.center.set(0.5, 0);
  }

  paint(key: string, draw: (ctx: CanvasRenderingContext2D) => void): void {
    if (key === this.key) return;
    this.key = key;
    const canvas: HTMLCanvasElement = this.texture.image;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, PLAQUE_W, PLAQUE_H);
    draw(ctx);
    this.texture.needsUpdate = true;
  }

  pose(x: number, y: number, z: number, eye: THREE.Vector3, size: number, order: number): void {
    this.sprite.position.set(x, y, z);
    const s = size * clamp(this.sprite.position.distanceTo(eye) / 24, 0.62, 1.7);
    this.sprite.scale.set((s * PLAQUE_W) / PLAQUE_H, s, 1);
    this.sprite.renderOrder = order;
  }

  dispose(): void {
    this.sprite.removeFromParent();
    this.texture.dispose();
    this.material.dispose();
  }
}

/** Jagged ribbon between two points, with forks. `u` runs across it so a soft texture gives it a hot core. */
function boltGeometry(rng: () => number, from: THREE.Vector3, to: THREE.Vector3): (width: number) => THREE.BufferGeometry {
  const jag = (a: THREE.Vector3, b: THREE.Vector3, steps: number, wild: number): THREE.Vector3[] =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const p = a.clone().lerp(b, i / steps);
      const loose = i === 0 || i === steps ? 0 : wild;
      return p.add(vec((rng() - 0.5) * loose, (rng() - 0.5) * loose * 0.4, (rng() - 0.5) * loose * 0.5));
    });
  const trunk = jag(from, to, 17, 2.7);
  const paths = [{ line: trunk, girth: 1 }];
  for (const k of [5, 8, 11, 14]) {
    const side = rng() > 0.5 ? 1 : -1;
    paths.push({ line: jag(trunk[k], trunk[k].clone().add(vec(side * (1.6 + rng() * 3), -2 - rng() * 3.5, rng() - 0.5)), 6, 1), girth: 0.42 });
  }
  return (width) => {
    const [position, uv, index]: [number[], number[], number[]] = [[], [], []];
    for (const { line, girth } of paths) {
      line.forEach((p, i) => {
        const along = line[Math.min(i + 1, line.length - 1)].clone().sub(line[Math.max(i - 1, 0)]);
        const across = vec(-along.y, along.x, 0).normalize().multiplyScalar(width * girth * (1 - (0.6 * i) / line.length));
        const base = position.length / 3;
        position.push(p.x - across.x, p.y - across.y, p.z, p.x + across.x, p.y + across.y, p.z);
        uv.push(0, 0.5, 1, 0.5);
        if (i < line.length - 1) index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    return g;
  };
}

/** A one-shot animation. A negative `age` delays its start. */
interface Effect {
  age: number;
  readonly span: number;
  step?(u: number, dt: number): void;
  done?(): void;
  free?(): void;
}

export interface ActorKit {
  readonly group: THREE.Group;
  readonly software: boolean;
  readonly calm: boolean;
  readonly rng: () => number;
  /** Soft round spark, for sprites and points. */
  readonly glow: THREE.Texture;
  readonly embers: Embers;
  /** Where the camera is and how it is turned this frame. */
  readonly eye: THREE.Vector3;
  readonly facing: THREE.Quaternion;
  /** Hands a shared resource to the kit, which frees it on dispose. */
  own<T extends { dispose(): void }>(item: T): T;
  play(effect: Effect): void;
  /** Keeps a point material's size in step with the canvas. */
  sized(points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>): void;
  /** Random direction of length `k`. */
  spread(k: number): THREE.Vector3;
  burst(p: THREE.Vector3, count: number, speed: number, tint: THREE.Color, size: number, life: number, gravity: number): void;
  flash(level: number): void;
  flashLevel(): number;
  shockwave(p: THREE.Vector3, size: number, tint: THREE.Color, flat?: boolean): void;
  strike(from: THREE.Vector3, to: THREE.Vector3, tint: THREE.Color, delay: number, thick: number): void;
  /** Call before posing the actors, and `finish` after. */
  begin(dt: number, camera: THREE.Camera): void;
  finish(dt: number): void;
  dispose(): void;
}

export function createActorKit(scene: THREE.Scene, software: boolean): ActorKit {
  const group = new THREE.Group();
  group.name = "shanshui-actors";
  const rng = createSeededRng(4242);
  const calm = calmMotion();
  const shared: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(item: T): T => {
    shared.push(item);
    return item;
  };

  const glow = own(createGlowParticleTexture(128));
  const ringMap = own(painted(256, 256, paintRing));
  const quad = own(new THREE.PlaneGeometry(2, 2));

  const viewport = new THREE.Vector2();
  const sized = (o: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>): void => {
    o.onBeforeRender = (renderer) => {
      o.material.uniforms.uViewport.value = renderer.getDrawingBufferSize(viewport).y * 0.5;
    };
  };
  const embers = new Embers(glow);
  own(embers.points.geometry);
  own(embers.points.material);
  sized(embers.points);
  group.add(embers.points);

  const effects: Effect[] = [];
  let flashLevel = 0;
  const eye = vec(0, 7, 24);
  const facing = new THREE.Quaternion();

  const spread = (k: number): THREE.Vector3 => {
    const [a, z] = [rng() * TAU, rng() * 2 - 1];
    const r = Math.sqrt(1 - z * z);
    return vec(Math.cos(a) * r, z, Math.sin(a) * r).multiplyScalar(k);
  };
  const burst = (p: THREE.Vector3, count: number, speed: number, tint: THREE.Color, size: number, life: number, gravity: number): void => {
    for (let k = 0; k < count; k++) embers.spawn(p, spread(speed * (0.4 + rng() * 0.8)), tint.clone().lerp(rng() > 0.6 ? WHITE : GOLD, rng() * 0.6), size * (0.6 + rng() * 0.8), life * (0.6 + rng() * 0.6), gravity);
  };
  const flash = (level: number): void => {
    flashLevel = Math.max(flashLevel, calm ? level * 0.2 : level);
  };

  /** Expanding ring of light, turned to the viewer or lying on the water. */
  const shockwave = (p: THREE.Vector3, size: number, tint: THREE.Color, flat = false): void => {
    const material = new THREE.MeshBasicMaterial({ map: ringMap, color: tint.clone().multiplyScalar(2), transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const mesh = new THREE.Mesh(quad, material);
    mesh.position.copy(p);
    mesh.renderOrder = 10;
    mesh.scale.setScalar(0.01);
    if (flat) mesh.rotation.x = -Math.PI / 2;
    group.add(mesh);
    effects.push({
      age: 0,
      span: flat ? 1.1 : 0.55,
      step: (u) => {
        if (!flat) mesh.quaternion.copy(facing);
        mesh.scale.setScalar(size * (0.1 + 0.9 * (1 - (1 - u) ** 3)));
        material.opacity = (1 - u) ** 1.4;
      },
      free: () => {
        mesh.removeFromParent();
        material.dispose();
      },
    });
  };

  const strike = (from: THREE.Vector3, to: THREE.Vector3, tint: THREE.Color, delay: number, thick: number): void => {
    const ribbon = boltGeometry(rng, from, to);
    const layers = ([[0.2 * thick, WHITE.clone().lerp(tint, 0.35).multiplyScalar(4)], [1.25 * thick, tint.clone().multiplyScalar(0.9)]] as const).map(([width, color]) => {
      const material = new THREE.MeshBasicMaterial({ map: glow, color, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
      const mesh = new THREE.Mesh(ribbon(width), material);
      mesh.renderOrder = 11;
      mesh.visible = false;
      mesh.frustumCulled = false;
      group.add(mesh);
      return mesh;
    });
    let landed = false;
    effects.push({
      age: -delay,
      span: 0.45,
      step: (u) => {
        if (!landed) {
          landed = true;
          flash(1);
          burst(to, 34, 8, tint, 0.5, 1, 5);
          shockwave(vec(to.x, 0.3, to.z), 4.6, tint, true);
        }
        const flicker = calm ? 1 : 0.65 + 0.35 * Math.sign(Math.sin(u * 34));
        for (const mesh of layers) {
          mesh.visible = true;
          mesh.material.opacity = (1 - u) ** 1.3 * flicker;
        }
      },
      free: () => {
        for (const mesh of layers) {
          mesh.removeFromParent();
          mesh.geometry.dispose();
          mesh.material.dispose();
        }
      },
    });
  };

  scene.add(group);

  const begin = (dt: number, camera: THREE.Camera): void => {
    camera.getWorldPosition(eye);
    camera.getWorldQuaternion(facing);
    flashLevel = Math.max(0, flashLevel - dt / 0.45);
  };

  const finish = (dt: number): void => {
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i];
      e.age += dt;
      if (e.age < 0) continue;
      e.step?.(Math.min(1, e.age / e.span), dt);
      if (e.age < e.span) continue;
      effects.splice(i, 1);
      e.done?.();
      e.free?.();
    }
    embers.update(dt);
  };

  const dispose = (): void => {
    for (const e of effects.splice(0)) e.free?.();
    for (const item of shared.splice(0)) item.dispose();
    group.removeFromParent();
  };

  return {
    group, software, calm, rng, glow, embers, eye, facing, own, sized, spread, burst, flash, shockwave, strike, begin, finish, dispose,
    play: (effect) => void effects.push(effect),
    flashLevel: () => flashLevel,
  };
}
