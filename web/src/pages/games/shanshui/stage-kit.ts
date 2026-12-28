// What the three scenario stages share or draw their dressing from: canvas textures, joinery, lanterns, and the flame,
// ember, rain and vapour that keep them alive. Each stage file owns its own architecture and layout.

import * as THREE from "three";
import { createPainterlySurfaceTexture, createSeededRng } from "../shared3d/studio3d";
import { createRainMaterial } from "./shaders";
import { Pieces, TAU, noise3, pick, place, taperedTube, type Tint } from "./world-architecture";

const hue = (hex: string): THREE.Color => new THREE.Color(hex);
const [WHITE, TIMBER_DARK] = [hue("#ffffff"), hue("#4a2f21")];

export const lathe = (outline: readonly (readonly [number, number])[], sides = 24): THREE.LatheGeometry =>
  new THREE.LatheGeometry(outline.map(([r, y]) => new THREE.Vector2(r, y)), sides);

/** Buffer geometry from plain number lists, each with its item size. */
export function geometry(attributes: Readonly<Record<string, readonly [number[], number]>>, index?: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, [values, size]] of Object.entries(attributes)) g.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
  if (index) g.setIndex(index).computeVertexNormals();
  return g;
}

/** Canvas painted once with its own random stream; `tiled` textures repeat in both directions. */
export function paintTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, rng: () => number) => void, tiled = true, seed = 0): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [w, h];
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx, createSeededRng(seed));
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  if (tiled) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// ---------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------

/** Painterly mottling with long brushed grain along u; `planks` cuts it into floorboards. */
export function woodTexture(seed: number, planks = 0): THREE.CanvasTexture {
  const under = createPainterlySurfaceTexture({ base: "#d9cbbb", accentA: "#9a7c66", accentB: "#fff0dc", seed, strokes: 260 });
  const t = paintTexture(512, 512, (ctx, rng) => {
    ctx.drawImage(under.image, 0, 0);
    for (let i = 0; i < 190; i++) {
      const [y, bend, phase] = [rng() * 512, 2 + rng() * 7, rng() * TAU];
      ctx.globalAlpha = 0.07 + rng() * 0.2;
      ctx.strokeStyle = rng() > 0.28 ? "#3a1f12" : "#fff2dc";
      ctx.lineWidth = 0.6 + rng() * 2.2;
      ctx.beginPath();
      // Whole periods keep the grain seamless where the texture repeats.
      for (let x = 0; x <= 512; x += 16) ctx.lineTo(x, y + bend * Math.sin((x / 512) * TAU + phase) + 1.4 * Math.sin((x / 512) * TAU * 3 + phase));
      ctx.stroke();
    }
    const h = planks ? 512 / planks : 0;
    for (let k = 0; k < planks; k++) {
      ctx.globalAlpha = 0.1 + rng() * 0.26;
      ctx.fillStyle = k % 2 ? "#2a150c" : "#f3d6b0";
      ctx.fillRect(0, k * h, 512, h);
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = "#170c07";
      ctx.fillRect(0, k * h, 512, 3.4);
      ctx.fillRect(((k * 197) % 512) + 4, k * h, 3, h);
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = "#fff0d8";
      ctx.fillRect(0, k * h + 4, 512, 1.6);
    }
  }, true, seed + 1);
  under.dispose();
  return t;
}

export const weaveTexture = (): THREE.CanvasTexture =>
  paintTexture(256, 256, (ctx, rng) => {
    ctx.fillStyle = "#cfc4a4";
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 4) {
      for (let x = 0; x < 256; x += 16) {
        ctx.fillStyle = `rgba(${rng() > 0.5 ? "255,246,214" : "84,66,34"},${0.12 + rng() * 0.25})`;
        ctx.fillRect(x + ((y / 4) % 2) * 8, y, 14, 3);
      }
      ctx.fillStyle = "rgba(60,44,20,0.35)";
      ctx.fillRect(0, y + 3, 256, 1);
    }
  }, true, 5);

export function moonTexture(): THREE.CanvasTexture {
  return paintTexture(256, 256, (ctx, rng) => {
    const g = ctx.createRadialGradient(118, 112, 20, 128, 128, 128);
    g.addColorStop(0, "#fffbe6");
    g.addColorStop(0.75, "#f6ebc4");
    g.addColorStop(1, "#d8cfae");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    // Maria first, then a dusting of craters.
    for (const [x, y, r] of [[92, 84, 34], [138, 72, 24], [166, 112, 28], [84, 134, 26], [120, 160, 18], [178, 158, 14]]) {
      for (let i = 0; i < 9; i++) {
        ctx.fillStyle = "rgba(150,146,124,0.1)";
        ctx.beginPath();
        ctx.ellipse(x + (rng() - 0.5) * r, y + (rng() - 0.5) * r, r * (0.4 + rng() * 0.5), r * (0.3 + rng() * 0.4), rng() * 3, 0, TAU);
        ctx.fill();
      }
    }
    for (let i = 0; i < 46; i++) {
      ctx.fillStyle = rng() > 0.5 ? "rgba(255,255,240,0.28)" : "rgba(140,134,110,0.2)";
      ctx.beginPath();
      ctx.arc(rng() * 256, rng() * 256, 1.5 + rng() * 5, 0, TAU);
      ctx.fill();
    }
  }, false, 21);
}

/** Paints a layer and blurs it once: a filter left on the context runs again for every fill, which takes minutes here. */
function blurred(ctx: CanvasRenderingContext2D, px: number, draw: (layer: CanvasRenderingContext2D) => void): void {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [ctx.canvas.width, ctx.canvas.height];
  const layer = canvas.getContext("2d");
  if (!layer) return;
  draw(layer);
  ctx.filter = `blur(${px}px)`;
  ctx.drawImage(canvas, 0, 0);
  ctx.filter = "none";
}

/** Night sky, hills and the deepest bamboo, washed together in mist. */
export function courtyardTexture(): THREE.CanvasTexture {
  return paintTexture(1536, 1024, (ctx, rng) => {
    const sky = ctx.createLinearGradient(0, 0, 0, 1024);
    [["#142a40", 0], ["#26465c", 0.4], ["#3a6070", 0.64], ["#30525c", 0.8], ["#162a30", 1]].forEach(([c, at]) => sky.addColorStop(Number(at), String(c)));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 1536, 1024);
    blurred(ctx, 16, (layer) => {
      for (let i = 0; i < 46; i++) {
        layer.fillStyle = rng() > 0.45 ? "rgba(98,134,150,0.13)" : "rgba(12,26,42,0.2)";
        layer.beginPath();
        layer.ellipse(rng() * 1536, 80 + rng() * 480, 90 + rng() * 240, 12 + rng() * 34, -0.08, 0, TAU);
        layer.fill();
      }
    });
    blurred(ctx, 3, (layer) => {
      [["#2c4c5e", 610, 80, 0.011], ["#25444f", 670, 58, 0.017]].forEach(([c, y, h, f]) => {
        layer.fillStyle = String(c);
        layer.beginPath();
        layer.moveTo(0, 1024);
        for (let x = 0; x <= 1536; x += 12) layer.lineTo(x, Number(y) - Number(h) * (0.5 + 0.5 * noise3(x * Number(f), Number(y), 0.5)) - Math.abs(x - 790) * 0.12);
        layer.lineTo(1536, 1024);
        layer.fill();
      });
    });
    for (const [tone, blur, count, gap] of [["42,84,86", 4, 80, 190], ["28,70,68", 2, 80, 260]] as const) {
      blurred(ctx, blur, (layer) => {
        for (let i = 0; i < count; i++) {
          const side = i % 2 ? 1 : -1;
          const x = 790 + side * (gap + rng() * 620);
          const top = 90 + rng() * 260;
          layer.strokeStyle = layer.fillStyle = `rgba(${tone},${0.45 + rng() * 0.4})`;
          layer.lineWidth = 3 + rng() * 6;
          layer.beginPath();
          layer.moveTo(x, 1024);
          layer.quadraticCurveTo(x, 500, x - side * (20 + rng() * 60), top);
          layer.stroke();
          for (let k = 0; k < 24; k++) {
            layer.beginPath();
            layer.ellipse(x + (rng() - 0.6) * 130, top + rng() * 420, 10 + rng() * 22, 2 + rng() * 4, 0.3 + rng() * 2.2, 0, TAU);
            layer.fill();
          }
        }
      });
    }
    const mist = ctx.createLinearGradient(0, 560, 0, 900);
    [["rgba(130,168,176,0)", 0], ["rgba(130,168,176,0.42)", 0.5], ["rgba(90,130,140,0)", 1]].forEach(([c, at]) => mist.addColorStop(Number(at), String(c)));
    ctx.fillStyle = mist;
    ctx.fillRect(0, 560, 1536, 340);
  }, false, 33);
}

/** Horizontally seamless bank of fog on transparent ground. */
export function mistTexture(): THREE.CanvasTexture {
  const t = paintTexture(512, 128, (ctx, rng) => {
    for (let i = 0; i < 60; i++) {
      const [x, y, r] = [rng() * 512, 46 + rng() * 44, 18 + rng() * 26];
      for (const wrap of [-512, 0, 512]) {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, "rgba(255,255,255,0.17)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.setTransform(2.4, 0, 0, 1, x + wrap, y);
        ctx.fillStyle = g;
        ctx.fillRect(-r, -r, r * 2, r * 2);
      }
    }
  }, false, 51);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Oiled paper lit from within, behind a stepped lattice. */
export const latticeTexture = (): THREE.CanvasTexture => paintTexture(256, 256, (ctx) => {
  const glow = ctx.createRadialGradient(128, 150, 10, 128, 140, 190);
  glow.addColorStop(0, "#ffe3a0");
  glow.addColorStop(0.5, "#f7b65a");
  glow.addColorStop(1, "#b8642a");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = "#3a1c0e";
  const bar = (width: number, x0: number, y0: number, x1: number, y1: number): void => {
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };
  for (let k = 1; k < 6; k++) bar(8, (k * 256) / 6, 0, (k * 256) / 6, 256);
  for (const y of [34, 62, 128, 194, 222]) bar(6, 0, y, 256, y);
  ctx.lineWidth = 18;
  ctx.strokeRect(0, 0, 256, 256);
});

export const masonryTexture = (): THREE.CanvasTexture => paintTexture(512, 512, (ctx, rng) => {
  ctx.fillStyle = "#3c3f45";
  ctx.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 6; row++) {
    for (let col = -1; col < 4; col++) {
      const [x, y, v] = [col * 128 + (row % 2) * 64, (row * 512) / 6, 142 + rng() * 56];
      ctx.fillStyle = `rgb(${v},${v - 1},${v - 4})`;
      ctx.beginPath();
      ctx.roundRect(x + 2, y + 2, 124, 512 / 6 - 4, 7);
      ctx.fill();
      for (let k = 0; k < 12; k++) {
        ctx.globalAlpha = 0.12;
        ctx.fillStyle = pick(rng, ["#5f7060", "#d8d2c4", "#3a3d44"]);
        ctx.beginPath();
        ctx.ellipse(x + 14 + rng() * 98, y + 12 + rng() * 60, 4 + rng() * 24, 2 + rng() * 8, rng() * 3, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }
}, true, 12);

// ---------------------------------------------------------------------------
// Joinery
// ---------------------------------------------------------------------------

/** Grid surface through `at(u, v)`, both 0..1; it faces up when u runs along +x and v along +z. */
export function sheet(at: (u: number, v: number) => THREE.Vector3, nu: number, nv: number): THREE.BufferGeometry {
  const [position, uv, index]: number[][] = [[], [], []];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      position.push(...at(i / nu, j / nv).toArray());
      uv.push(i / nu, j / nv);
      if (i === nu || j === nv) continue;
      const a = j * (nu + 1) + i;
      index.push(a, a + nu + 1, a + 1, a + 1, a + nu + 1, a + nu + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Adds boxes and turned pieces with a slightly different tint each, so no two timbers match. */
export class Joinery {
  readonly solid = new Pieces();
  readonly glass = new Pieces();
  constructor(readonly rng: () => number) {}

  tone(c: THREE.Color, spread = 0.22): THREE.Color {
    return c.clone().multiplyScalar(1 - spread / 2 + this.rng() * spread);
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, tint: THREE.Color, yaw = 0, pitch = 0, roll = 0): void {
    this.solid.add(new THREE.BoxGeometry(w, h, d), place(x, y, z, yaw, pitch, roll), this.tone(tint));
  }

  post(top: number, bottom: number, h: number, x: number, y: number, z: number, tint: THREE.Color, sides = 8): void {
    this.solid.add(new THREE.CylinderGeometry(top, bottom, h, sides), place(x, y, z, sides === 4 ? Math.PI / 4 : 0), this.tone(tint));
  }

  tube(points: readonly THREE.Vector3[], r: number | ((t: number) => number), tint: Tint, sides = 5, at: THREE.Matrix4 | null = null): void {
    this.solid.add(taperedTube(points, typeof r === "number" ? () => r : r, sides), at, tint);
  }

  /** A lit paper lattice panel in its frame. */
  window(w: number, h: number, x: number, y: number, z: number, glow = 1): void {
    this.glass.add(new THREE.PlaneGeometry(w, h), place(x, y, z), WHITE.clone().multiplyScalar(glow * (0.78 + 0.34 * this.rng())));
    for (const s of [-1, 1]) this.box(0.07, h, 0.1, x + (s * w) / 2, y, z + 0.02, TIMBER_DARK);
  }
}

/** Oblate paper lantern hung from its own cord; paper is pure white so the shader can tell it from the trim. */
export function sculptLantern(segments: number): THREE.BufferGeometry {
  const outline = [[0.17, -0.42], [0.3, -0.34], [0.375, -0.16], [0.385, 0.06], [0.33, 0.28], [0.17, 0.4]] as const;
  const p = new Pieces().add(lathe(outline, segments), null, WHITE);
  for (const y of [-0.44, 0.42]) p.add(new THREE.CylinderGeometry(0.17, 0.17, 0.09, 8), place(0, y, 0), hue("#a8702c"));
  p.add(new THREE.CylinderGeometry(0.05, 0.075, 0.42, 5), place(0, -0.7, 0), hue("#a3231a"));
  return p.add(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 3), place(0, 0.66, 0), hue("#2a1710")).merge();
}

/** Sky lantern: a paper bag, widest near the top, open to its flame. */
export const sculptSkyLantern = (): THREE.BufferGeometry =>
  new Pieces().add(lathe([[0.3, -0.55], [0.44, 0.1], [0.42, 0.42], [0.2, 0.6], [0.001, 0.63]], 8), null, WHITE).merge();

// ---------------------------------------------------------------------------
// Fire, rain and air
// ---------------------------------------------------------------------------

export const NOISE = /* glsl */ `
  float hash(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1; a *= 0.5; }
    return s;
  }
`;

/** Uniforms shared by every material; `uStorm` is the drama of the moment, 0..1. */
export type Live = Readonly<Record<"uTime" | "uStorm", { value: number }>>;

/** Upright cards that turn to the viewer: x, y, z of the foot, width, height. */
export type Card = readonly [number, number, number, number, number];

export function buildCards(cards: readonly Card[], live: Live, fragment: string, premultipliedAlpha = false): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  g.setIndex(quad.index).setAttribute("position", quad.getAttribute("position")).setAttribute("uv", quad.getAttribute("uv"));
  g.setAttribute("aAt", new THREE.InstancedBufferAttribute(new Float32Array(cards.flatMap(([x, y, z], k) => [x, y, z, k * 7.31])), 4));
  g.setAttribute("aSize", new THREE.InstancedBufferAttribute(new Float32Array(cards.flatMap((c) => [c[3], c[4]])), 2));
  g.instanceCount = cards.length;
  const vertexShader = /* glsl */ `
    attribute vec4 aAt;
    attribute vec2 aSize;
    varying vec2 vUv;
    varying float vPhase, vAspect;
    void main() {
      vUv = uv;
      vPhase = aAt.w;
      vAspect = aSize.y / aSize.x;
      vec3 right = normalize(vec3(cameraPosition.z - aAt.z, 0.0, aAt.x - cameraPosition.x));
      gl_Position = projectionMatrix * viewMatrix * vec4(aAt.xyz + right * position.x * aSize.x + vec3(0.0, position.y * aSize.y, 0.0), 1.0);
    }
  `;
  const fragmentShader = `uniform float uTime, uStorm;\nvarying vec2 vUv;\nvarying float vPhase, vAspect;\n${NOISE}\nvoid main() {\n${fragment}\n}`;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, premultipliedAlpha, side: THREE.DoubleSide, uniforms: { ...live }, vertexShader, fragmentShader }));
  mesh.frustumCulled = false;
  return mesh;
}

export const FLAME = /* glsl */ `
  float t = uTime * (1.0 + 0.25 * uStorm), y = vUv.y;
  float x = (vUv.x * 2.0 - 1.0) - 0.28 * y * y;
  vec2 p = vec2(x * 1.5 + vPhase, y * 1.5 * vAspect - t * 1.5);
  x += (fbm(p) - 0.47) * 1.5 * smoothstep(0.02, 0.6, y);
  float lick = fbm(vec2(vUv.x * 4.2 + vPhase * 1.7, y * 1.3 * vAspect - t * 2.1));
  float body = 0.78 * pow(max(1.0 - y, 0.0), 0.62) * smoothstep(-0.12, 0.2, y);
  float heat = (body - abs(x)) * 1.7 + (lick - 0.5) * (0.5 + 1.5 * y) - 0.28 * y;
  heat -= smoothstep(0.55, 1.0, abs(vUv.x * 2.0 - 1.0)) + smoothstep(0.7, 1.0, y) + 1.0 - smoothstep(0.0, 0.1, y);
  // Painted in three flat washes: red skirt, orange body, yellow heart.
  float a = smoothstep(0.03, 0.13, heat);
  vec3 col = mix(vec3(0.6, 0.07, 0.012), vec3(1.15, 0.27, 0.022), smoothstep(0.14, 0.27, heat));
  col = mix(col, vec3(1.45, 0.66, 0.1), smoothstep(0.42, 0.62, heat));
  gl_FragColor = vec4(col * a, a * 0.85);
`;

export const SMOKE = /* glsl */ `
  float y = vUv.y, x = (vUv.x * 2.0 - 1.0) - 0.5 * y * y;
  float puff = fbm(vec2(x * 1.6 + vPhase, y * 1.8 * vAspect - uTime * 0.32) + 1.2 * vnoise(vec2(x * 2.0, y * 3.0 - uTime * 0.2)));
  float edge = smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(0.45, 1.0, y)) * (1.0 - smoothstep(0.7, 1.0, abs(vUv.x * 2.0 - 1.0)));
  vec3 col = mix(vec3(0.02, 0.015, 0.02), vec3(0.3, 0.075, 0.03), (1.0 - smoothstep(0.35, 0.75, puff)) * (1.0 - smoothstep(0.0, 0.75, y)));
  gl_FragColor = vec4(col, edge * smoothstep(0.22, 0.52, puff + 0.12 - abs(x) * (0.95 - 0.45 * y)) * (0.85 + 0.15 * uStorm));
`;

export const MIST = /* glsl */ `
  float roll = fbm(vec2(vUv.x * 4.0 / max(vAspect * 3.0, 0.4) + vPhase - uTime * 0.05, vUv.y * 2.2 + vPhase - uTime * 0.03));
  float edge = smoothstep(0.0, 0.28, vUv.x) * (1.0 - smoothstep(0.72, 1.0, vUv.x)) * smoothstep(0.0, 0.2, vUv.y) * (1.0 - smoothstep(0.25, 1.0, vUv.y));
  gl_FragColor = vec4(mix(vec3(0.13, 0.105, 0.115), vec3(0.24, 0.15, 0.12), roll), smoothstep(0.28, 0.75, roll) * edge * 0.62);
`;

/** Embers swirl up from a fire: x, y, z, spread, rise, share of the whole. */
export type EmberSource = readonly [number, number, number, number, number, number];

export function buildEmbers(live: Live, glow: THREE.Texture, sources: readonly EmberSource[], count: number): THREE.Points {
  const rng = createSeededRng(909);
  const total = sources.reduce((sum, s) => sum + s[5], 0);
  const [position, seed, rise]: [number[], number[], number[]] = [[], [], []];
  for (const [x, y, z, spread, high, share] of sources) {
    for (let k = 0; k < (count * share) / total; k++) {
      position.push(x + (rng() - 0.5) * 2 * spread, y, z + (rng() - 0.5) * spread);
      seed.push(rng(), rng(), rng(), rng());
      rise.push(high * (0.5 + 0.7 * rng()));
    }
  }
  const viewport = { value: 800 };
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { ...live, uMap: { value: glow }, uViewport: viewport },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      attribute float aRise;
      uniform float uTime, uStorm, uViewport;
      varying vec3 vColor;
      void main() {
        float life = fract(uTime * (0.1 + 0.16 * aSeed.y) + aSeed.x);
        float turn = uTime * (1.2 + aSeed.z * 2.0) + aSeed.w * 40.0;
        vec3 p = position + vec3(0.0, aRise * pow(life, 0.85), 0.0);
        p += vec3(cos(turn), 0.3 * sin(turn * 1.7), sin(turn)) * (0.12 + 0.5 * life) + vec3(0.09, 0.0, 0.02) * aRise * (1.0 + uStorm) * life * life * 2.0;
        float fade = smoothstep(0.0, 0.08, life) * smoothstep(1.0, 0.55, life) * (0.6 + 0.4 * sin(turn * 4.0));
        vColor = mix(vec3(3.2, 1.5, 0.36), vec3(1.8, 0.36, 0.06), life) * fade;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp((0.05 + 0.085 * aSeed.z) * projectionMatrix[1][1] * uViewport / max(-mv.z, 0.1), 1.5, 22.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec3 vColor;
      void main() { float g = texture2D(uMap, gl_PointCoord).a; gl_FragColor = vec4(vColor * g * g, 1.0); }
    `,
  });
  const points = new THREE.Points(geometry({ position: [position, 3], aSeed: [seed, 4], aRise: [rise, 1] }), material);
  points.frustumCulled = false;
  const size = new THREE.Vector2();
  points.onBeforeRender = (renderer) => {
    viewport.value = renderer.getDrawingBufferSize(size).y / 2;
  };
  return points;
}

/** Streaks falling through `box`, sized by its uniforms: uAmount, uWind and uShade. */
export function buildRain(count: number, seed: number, box: { min: THREE.Vector3; size: THREE.Vector3 }): THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const rng = createSeededRng(seed);
  const [position, end, order]: [number[], number[], number[]] = [[], [], []];
  for (let k = 0; k < count; k++) {
    const [x, y, z, s] = [rng(), rng(), rng(), rng()];
    position.push(x, y, z, x, y, z);
    end.push(0, 1);
    order.push(s, s);
  }
  const rain = new THREE.LineSegments(geometry({ position: [position, 3], aEnd: [end, 1], aSeed: [order, 1] }), createRainMaterial(box));
  rain.frustumCulled = false;
  return rain;
}

/** Two threads of vapour curling up an upright plane. */
export const wispMaterial = (uTime: THREE.IUniform, seed: number, opacity: number, tint: string): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime, uSeed: { value: seed }, uOpacity: { value: opacity }, uTint: { value: hue(tint) } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      uniform float uOpacity;
      uniform vec3 uTint;
      varying vec2 vUv;
      float thread(float phase, float width) {
        float y = vUv.y;
        float sway = y * (0.24 * sin(y * 6.0 - uTime * 0.9 + phase) + 0.11 * sin(y * 13.0 - uTime * 1.4 + phase * 2.3));
        float d = (vUv.x - 0.5 - sway) / (width * (0.3 + y));
        return exp(-d * d);
      }
      void main() {
        float body = thread(uSeed, 0.13) * 0.5 + thread(uSeed + 2.4, 0.05) * 0.7 + thread(uSeed + 4.1, 0.03) * 0.5;
        float fade = smoothstep(0.0, 0.1, vUv.y) * pow(1.0 - vUv.y, 1.2) * smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
        gl_FragColor = vec4(uTint, clamp(body * fade * uOpacity, 0.0, 1.0));
      }
    `,
  });

/** Round additive sprites sized in metres: halos and stars. `twinkle` is how far they dim. */
export function glintMaterial(shared: Readonly<Record<"uTime" | "uGlow", { value: number }>>, map: THREE.Texture, twinkle: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
    uniforms: { uTime: shared.uTime, uGlow: shared.uGlow, uMap: { value: map }, uViewport: { value: 800 }, uTwinkle: { value: twinkle } },
    vertexShader: /* glsl */ `
      attribute float aSize; uniform float uTime, uGlow, uViewport, uTwinkle; varying vec3 vTint;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vTint = color * (1.0 - uTwinkle * (0.5 + 0.5 * sin(uTime * 1.7 + dot(position, vec3(3.1, 7.7, 5.3)))));
        gl_PointSize = aSize * projectionMatrix[1][1] * uViewport * 0.5 / max(-mv.z, 0.1); gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; varying vec3 vTint;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a; gl_FragColor = vec4(vTint * a * a, 1.0);
      }
    `,
  });
}
