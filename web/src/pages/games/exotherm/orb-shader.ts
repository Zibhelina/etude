// WebGL2 glass-and-plasma orb renderer for EXOTHERM, with a Canvas2D fallback.
// Also bakes the static borosilicate and hammered-copper layers the orbs sit between.
// Follows Sinuca's pbr-balls approach: one quad per orb, analytic sphere normals, softbox reflections,
// and a clear-coat Fresnel shell. Adds a volumetric plasma core, a liquid cell, metal, crystal, and soot.

import {
  BASE_HALF, BASE_Y, CX, NECK_HALF, RIM_Y, SHOULDER_Y, WORLD_W, halfWidthAt, type OrbMaterial, type Species,
} from "./types.ts";

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[6] = vec2[](
  vec2(-1.0, -1.0), vec2( 1.0, -1.0), vec2( 1.0,  1.0),
  vec2(-1.0, -1.0), vec2( 1.0,  1.0), vec2(-1.0,  1.0)
);
uniform vec3 uRect;
uniform vec2 uRes;
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID] * 1.06;
  vUv = p;
  vec2 ndc = ((uRect.xy + p * uRect.z) / uRes) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform int uMat;        // 0 gas, 1 liquid, 2 metal, 3 crystal, 4 soot
uniform vec3 uCore;
uniform vec3 uGlow;
uniform float uTime;
uniform float uSeed;
uniform float uAngle;
uniform float uHot;
uniform float uFlame;    // burner strength 0..1, tints the lower rim
uniform float uAlpha;
uniform float uPx;       // radius in device pixels

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  return noise(p) * 0.55 + noise(p * 2.1 + 3.7) * 0.3 + noise(p * 4.3 + 9.1) * 0.15;
}
vec3 voro(vec3 x) {
  vec3 n = floor(x), f = fract(x);
  float d1 = 8.0, d2 = 8.0, id = 0.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec3 g = vec3(float(i), float(j), float(k));
    vec3 o = vec3(hash(n + g), hash(n + g + 31.7), hash(n + g + 71.3));
    vec3 r = g + o - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = hash(n + g + 5.1); } else if (d < d2) d2 = d;
  }
  return vec3(sqrt(d1), sqrt(d2), id);
}
float box(vec2 p, vec2 c, vec2 h, float soft) {
  vec2 d = abs(p - c) - h;
  return smoothstep(soft, -soft, length(max(d, 0.0)) + min(max(d.x, d.y), 0.0));
}
vec2 spin(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }

void main() {
  float r = length(vUv);
  float aa = 1.5 / max(uPx, 4.0);
  if (r > 1.0 + aa) discard;
  float edge = smoothstep(1.0 + aa * 0.4, 1.0 - aa, r);
  float nz = sqrt(max(0.0, 1.0 - min(r * r, 0.9995)));
  vec3 N = vec3(vUv.x, -vUv.y, nz);
  vec3 L = vec3(spin(N.xy, uAngle), N.z);
  float fres = pow(1.0 - nz, 3.0);

  vec3 core = pow(uCore, vec3(2.2));
  vec3 glow = pow(uGlow, vec3(2.2));
  vec3 key = normalize(vec3(-0.5, 0.72, 0.62));
  float diff = max(dot(N, key), 0.0);
  float warm = max(0.0, -N.y) * uFlame;
  vec3 ember = vec3(1.0, 0.42, 0.12);

  // Light refracted through the sphere pools opposite the key light.
  float caustic = smoothstep(0.62, 0.0, length(vUv - vec2(0.34, 0.42))) * (0.35 + 0.65 * nz);
  vec3 col = vec3(0.0);
  float alpha = 1.0;
  float gloss = 1.0;

  if (uMat == 0) {
    vec3 q = vec3(L.xy * 1.5, L.z * 1.1) + vec3(uSeed, uTime * 0.16, uSeed * 0.7);
    float warp = fbm(q * 1.2 + uTime * 0.1);
    float plasma = fbm(q * 1.7 + warp * 1.9);
    float wisps = smoothstep(0.42, 0.78, plasma);
    float heart = exp(-r * r * 3.4);
    float shell = smoothstep(0.5, 0.88, r);
    col = core * (0.2 + 0.55 * wisps + 0.3 * diff * nz) * (1.0 - 0.55 * shell);
    col += glow * (heart * (0.5 + 0.7 * plasma) + wisps * 0.34);
    col += mix(glow, vec3(1.0), 0.45) * smoothstep(0.7, 0.92, plasma) * heart * 1.3;
    col += glow * caustic * 0.75;
    col += mix(glow, vec3(1.0), 0.12) * fres * 0.95;
    alpha = clamp(0.72 + wisps * 0.2 + heart * 0.35 + fres * 0.6, 0.0, 0.97);
  } else if (uMat == 1) {
    float wave = sin(vUv.x * 5.0 + uTime * 2.1 + uSeed) * 0.035 + sin(vUv.x * 9.0 - uTime * 1.6) * 0.015;
    float level = -0.3 + wave;
    float wet = smoothstep(-0.02, 0.02, vUv.y - level);
    float depth = clamp((vUv.y - level) * 0.7, 0.0, 1.0);
    float ripple = fbm(vec3(vUv * 2.6 + uSeed, uTime * 0.35));
    vec3 body = mix(glow * 0.75, core * 0.42, depth) * (0.65 + 0.55 * ripple);
    col = mix(core * 0.1 + glow * 0.05, body, wet);
    col += glow * caustic * 0.95 * wet;
    col += vec3(0.75, 0.92, 1.0) * smoothstep(0.035, 0.0, abs(vUv.y - level)) * 0.5 * nz;
    col += mix(glow, vec3(1.0), 0.35) * fres * 0.7;
    alpha = mix(0.55, 0.95, wet);
    alpha = max(alpha, fres * 0.95);
  } else if (uMat == 2) {
    vec3 R = reflect(vec3(0.0, 0.0, -1.0), N);
    float brush = noise(vec3(L.x * 26.0, L.y * 3.0, uSeed)) * 0.16;
    float env = smoothstep(-0.55, 0.95, R.y + brush) ;
    float horizon = smoothstep(0.16, 0.0, abs(R.y + 0.12));
    col = core * (0.1 + 0.95 * env) + vec3(0.5, 0.36, 0.24) * horizon * 0.35;
    float patina = smoothstep(0.55, 0.72, fbm(L * 2.3 + uSeed));
    col = mix(col, core * vec3(0.42, 0.38, 0.34) * (0.4 + env), patina * 0.55);
    col += glow * fres * 0.5;
  } else if (uMat == 3) {
    vec3 v = voro(L * 2.0 + uSeed);
    float seam = smoothstep(0.1, 0.0, v.y - v.x);
    float facet = 0.32 + 0.68 * v.z;
    float glint = pow(max(0.0, sin(v.z * 40.0 + uAngle * 3.0 + uTime * 0.5)), 24.0);
    col = core * (0.16 + 0.62 * diff) * facet + glow * (0.1 + caustic * 0.55);
    col += vec3(1.0) * seam * (0.1 + 0.22 * diff) + vec3(1.0) * glint * 0.3 * diff;
    col += mix(glow, vec3(1.0), 0.4) * fres * 0.45;
    alpha = 0.97;
  } else {
    float rough = fbm(L * 5.5 + uSeed);
    float crack = smoothstep(0.06, 0.0, abs(fbm(L * 2.4 + uSeed * 2.0) - 0.5));
    col = core * (0.3 + 1.1 * diff) * (0.45 + 0.9 * rough);
    col += ember * crack * (0.1 + 0.5 * uFlame + 0.12 * sin(uTime * 2.0 + uSeed * 9.0));
    col += vec3(0.3, 0.26, 0.24) * fres * 0.4;
    gloss = 0.16;
  }

  // A curved overhead softbox and a small lamp mirrored in the clear coat.
  float arc = atan(-vUv.y, -vUv.x);
  float pane = box(vec2((arc - 0.86) * 0.62, r - 0.66), vec2(0.0), vec2(0.27, 0.075), 0.045);
  pane *= 0.55 + 0.45 * smoothstep(0.55, 0.76, r);
  pane = max(pane, 0.55 * box(vec2((arc - 0.2) * 0.62, r - 0.67), vec2(0.0), vec2(0.035, 0.05), 0.035));
  float lamp = smoothstep(0.075, 0.02, length(vUv - vec2(0.44, -0.4)));
  float under = smoothstep(0.16, 0.0, abs(r - 0.86)) * smoothstep(0.2, 0.95, vUv.y);
  col += vec3(0.95, 0.98, 1.0) * pane * 0.85 * gloss;
  col += vec3(1.0, 0.8, 0.55) * lamp * 0.5 * gloss;
  col += ember * under * uFlame * 0.75 * max(gloss, 0.4) + ember * warm * 0.1;

  col += (glow * 0.35 + ember * 0.65) * uHot * (0.12 + fres * 1.5);

  col = col / (col + vec3(0.72)) * 1.55;
  col = max(mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.28), 0.0);
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  float a = clamp(max(alpha, max(pane * gloss, lamp * gloss)), 0.0, 1.0) * edge * uAlpha;
  fragColor = vec4(col * a, a);
}
`;

const MATERIAL_INDEX: Record<OrbMaterial, number> = { gas: 0, liquid: 1, metal: 2, crystal: 3, soot: 4 };

export type Rgb = readonly [number, number, number];
const rgbCache = new Map<string, Rgb>();

export function hexRgb(hex: string): Rgb {
  const hit = rgbCache.get(hex);
  if (hit) return hit;
  const n = Number.parseInt(hex.slice(1), 16);
  const rgb: Rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  rgbCache.set(hex, rgb);
  return rgb;
}

export const rgbaOf = (hex: string, a: number): string => {
  const [r, g, b] = hexRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};

/** One orb in device pixels. */
export interface OrbInstance {
  readonly species: Species;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly angle: number;
  readonly seed: number;
  readonly hot: number;
  readonly alpha: number;
}

export interface OrbFrame {
  readonly width: number;
  readonly height: number;
  readonly time: number;
  readonly flame: number;
  readonly orbs: readonly OrbInstance[];
}

const UNIFORMS = ["uRect", "uRes", "uMat", "uCore", "uGlow", "uTime", "uSeed", "uAngle", "uHot", "uFlame", "uAlpha", "uPx"] as const;
type UniformName = (typeof UNIFORMS)[number];

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return sh;
  gl.deleteShader(sh);
  return null;
}

/** Owns one offscreen WebGL2 surface; dispose it when the game unmounts. */
export class OrbShader {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly prog: WebGLProgram;
  private readonly loc: Record<UniformName, WebGLUniformLocation | null>;

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, prog: WebGLProgram) {
    this.canvas = canvas;
    this.gl = gl;
    this.prog = prog;
    this.loc = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(prog, n)])) as Record<UniformName, WebGLUniformLocation | null>;
  }

  static create(): OrbShader | null {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) return null;
    const vs = compile(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) return null;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return gl.getProgramParameter(prog, gl.LINK_STATUS) ? new OrbShader(canvas, gl, prog) : null;
  }

  /** Returns the rendered surface, or null when the context is lost and the caller must fall back. */
  render(frame: OrbFrame): HTMLCanvasElement | null {
    const { gl, canvas, loc } = this;
    if (gl.isContextLost()) return null;
    if (canvas.width !== frame.width || canvas.height !== frame.height) {
      canvas.width = frame.width;
      canvas.height = frame.height;
    }
    gl.viewport(0, 0, frame.width, frame.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.prog);
    gl.uniform2f(loc.uRes, frame.width, frame.height);
    gl.uniform1f(loc.uTime, frame.time);
    gl.uniform1f(loc.uFlame, frame.flame);
    for (const o of frame.orbs) {
      const [cr, cg, cb] = hexRgb(o.species.core);
      const [gr, gg, gb] = hexRgb(o.species.glow);
      gl.uniform3f(loc.uRect, o.x, o.y, o.r);
      gl.uniform1i(loc.uMat, MATERIAL_INDEX[o.species.material]);
      gl.uniform3f(loc.uCore, cr / 255, cg / 255, cb / 255);
      gl.uniform3f(loc.uGlow, gr / 255, gg / 255, gb / 255);
      gl.uniform1f(loc.uSeed, o.seed);
      gl.uniform1f(loc.uAngle, o.angle);
      gl.uniform1f(loc.uHot, o.hot);
      gl.uniform1f(loc.uAlpha, o.alpha);
      gl.uniform1f(loc.uPx, o.r);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    return canvas;
  }

  dispose(): void {
    this.gl.deleteProgram(this.prog);
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

function fillCircle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string | CanvasGradient): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Layered-gradient orb used when WebGL2 is unavailable or its context is lost. */
export function paintOrb2D(ctx: CanvasRenderingContext2D, o: OrbInstance, time: number, flame: number): void {
  const { species: s, x, y, r } = o;
  const opaque = s.material === "metal" || s.material === "crystal" || s.material === "soot";
  ctx.save();
  ctx.globalAlpha *= o.alpha;

  const body = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.08, x, y, r);
  if (opaque) {
    body.addColorStop(0, s.material === "soot" ? "#5a514c" : "#ffffff");
    body.addColorStop(0.35, s.core);
    body.addColorStop(1, s.material === "soot" ? "#0d0b0a" : "#3a322c");
  } else {
    body.addColorStop(0, rgbaOf(s.glow, 0.95));
    body.addColorStop(0.55, rgbaOf(s.core, 0.62));
    body.addColorStop(1, rgbaOf(s.glow, 0.85));
  }
  fillCircle(ctx, x, y, r, body);

  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  if (!opaque) {
    const px = x + Math.cos(time * 0.7 + o.seed) * r * 0.2, py = y + Math.sin(time * 0.9 + o.seed) * r * 0.18;
    const heart = ctx.createRadialGradient(px, py, 0, px, py, r * 0.72);
    heart.addColorStop(0, "rgba(255, 255, 255, 0.5)");
    heart.addColorStop(0.4, rgbaOf(s.glow, 0.42));
    heart.addColorStop(1, rgbaOf(s.glow, 0));
    fillCircle(ctx, px, py, r * 0.72, heart);
  }
  const caustic = ctx.createRadialGradient(x + r * 0.34, y + r * 0.44, 0, x + r * 0.34, y + r * 0.44, r * 0.6);
  caustic.addColorStop(0, rgbaOf(s.glow, 0.5));
  caustic.addColorStop(1, rgbaOf(s.glow, 0));
  fillCircle(ctx, x, y, r, caustic);
  const under = ctx.createLinearGradient(0, y + r * 0.35, 0, y + r);
  under.addColorStop(0, "rgba(255, 130, 50, 0)");
  under.addColorStop(1, `rgba(255, 130, 50, ${0.4 * flame + 0.5 * o.hot})`);
  fillCircle(ctx, x, y, r, under);
  ctx.restore();

  if (s.material !== "soot") {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
    ctx.lineWidth = r * 0.15;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(x, y, r * 0.66, Math.PI * 1.17, Math.PI * 1.4);
    ctx.stroke();
  }
  ctx.restore();
}

// ── Baked glass and copper ──────────────────────────────────────────────────

const TAU = Math.PI * 2;
const FONT = "'Inter', ui-sans-serif, system-ui, sans-serif";
/** Heights of the tripod plate and the burner mouth in world units. */
export const PLATE_Y = 784;
export const BURNER_Y = 900;

type Ctx = CanvasRenderingContext2D;

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Closed flask silhouette, `out` units outside the interior wall. */
export function flaskPath(ctx: Ctx, out: number, top: number): void {
  const n = NECK_HALF + out, b = BASE_HALF + out, base = BASE_Y + out;
  const side = (s: 1 | -1, down: boolean) => {
    const x = (v: number) => CX + s * v;
    const kx = halfWidthAt(SHOULDER_Y + 52) + out;
    if (down) {
      ctx.lineTo(x(n), SHOULDER_Y - 34);
      ctx.quadraticCurveTo(x(n), SHOULDER_Y + 12, x(kx), SHOULDER_Y + 52);
      ctx.lineTo(x(b - 6), 676);
      ctx.bezierCurveTo(x(b + 10), 724, x(b - 6), base, x(b - 52), base);
    } else {
      ctx.lineTo(x(b - 52), base);
      ctx.bezierCurveTo(x(b - 6), base, x(b + 10), 724, x(b - 6), 676);
      ctx.lineTo(x(kx), SHOULDER_Y + 52);
      ctx.quadraticCurveTo(x(n), SHOULDER_Y + 12, x(n), SHOULDER_Y - 34);
      ctx.lineTo(x(n), top);
    }
  };
  ctx.beginPath();
  ctx.moveTo(CX - n, top);
  side(-1, true);
  side(1, false);
  ctx.closePath();
}

export function copper(ctx: Ctx, x0: number, y0: number, x1: number, y1: number): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  const stops: [number, string][] = [[0, "#2c150b"], [0.16, "#8a4a26"], [0.32, "#e39a63"], [0.42, "#ffd9ac"], [0.52, "#c47443"], [0.78, "#6b3519"], [0.92, "#3a1c0e"], [1, "#9a5a30"]];
  for (const [t, c] of stops) g.addColorStop(t, c);
  return g;
}

/** Hammered dimples over the current clip region. */
function hammer(ctx: Ctx, x: number, y: number, w: number, h: number, size: number): void {
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < (w * h) / (size * size * 1.6); i++) {
    const px = x + rnd() * w, py = y + rnd() * h, r = size * (0.5 + rnd() * 0.6);
    const g = ctx.createRadialGradient(px - r * 0.3, py - r * 0.3, 0, px, py, r);
    g.addColorStop(0, "rgba(255, 226, 188, 0.13)");
    g.addColorStop(0.75, "rgba(60, 26, 10, 0.07)");
    g.addColorStop(1, "rgba(60, 26, 10, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(px - r, py - r, r * 2, r * 2);
  }
}

function copperShape(ctx: Ctx, path: () => void, grad: CanvasGradient, box: readonly [number, number, number, number], size = 9): void {
  ctx.save();
  ctx.beginPath();
  path();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.clip();
  hammer(ctx, box[0], box[1], box[2], box[3], size);
  ctx.restore();
  ctx.beginPath();
  path();
  ctx.strokeStyle = "rgba(20, 8, 3, 0.65)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

/** Tripod, burner, and drop rail: everything that survives a shattered flask. */
export function bakeStand(ctx: Ctx): void {
  const shade = ctx.createRadialGradient(CX, 962, 20, CX, 962, 300);
  shade.addColorStop(0, "rgba(0, 0, 0, 0.55)");
  shade.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.save();
  ctx.translate(0, 962 * 0.86);
  ctx.scale(1, 0.14);
  ctx.fillStyle = shade;
  ctx.fillRect(0, 660, WORLD_W, 620);
  ctx.restore();

  for (const s of [-1, 1]) {
    copperShape(ctx, () => {
      ctx.moveTo(CX + s * 236, PLATE_Y + 8); ctx.lineTo(CX + s * 262, PLATE_Y + 8);
      ctx.lineTo(CX + s * 292, 974); ctx.lineTo(CX + s * 270, 974); ctx.closePath();
    }, copper(ctx, CX + s * 236, 0, CX + s * 292, 0), [CX + (s < 0 ? -296 : 232), PLATE_Y, 64, 190], 8);
  }
  copperShape(ctx, () => ctx.roundRect(CX - 96, 950, 192, 24, 10), copper(ctx, 0, 948, 0, 976), [CX - 96, 950, 192, 24], 9);
  copperShape(ctx, () => ctx.roundRect(CX - 27, BURNER_Y + 4, 54, 50, 4), copper(ctx, CX - 27, 0, CX + 27, 0), [CX - 27, BURNER_Y, 54, 54], 7);
  copperShape(ctx, () => ctx.roundRect(CX - 36, BURNER_Y - 4, 72, 14, 5), copper(ctx, CX - 36, 0, CX + 36, 0), [CX - 36, BURNER_Y - 4, 72, 14], 7);
  copperShape(ctx, () => { ctx.roundRect(CX + 27, 924, 26, 9, 3); ctx.roundRect(CX + 52, 915, 10, 27, 4); }, copper(ctx, 0, 914, 0, 942), [CX + 27, 912, 38, 32], 6);
  copperShape(ctx, () => ctx.roundRect(CX - 304, PLATE_Y - 6, 608, 19, 7), copper(ctx, 0, PLATE_Y - 8, 0, PLATE_Y + 15), [CX - 304, PLATE_Y - 6, 608, 19], 9);
  copperShape(ctx, () => ctx.roundRect(CX - 192, 10, 384, 9, 4), copper(ctx, 0, 8, 0, 20), [CX - 192, 10, 384, 9], 7);
  for (const s of [-1, 1]) copperShape(ctx, () => ctx.arc(CX + s * 192, 14.5, 9, 0, TAU), copper(ctx, 0, 5, 0, 24), [CX + s * 192 - 9, 5, 18, 18], 6);
}

export function bakeBack(ctx: Ctx): void {
  flaskPath(ctx, 11, RIM_Y);
  const body = ctx.createLinearGradient(CX - BASE_HALF, 0, CX + BASE_HALF, 0);
  body.addColorStop(0, "rgba(164, 208, 224, 0.17)");
  body.addColorStop(0.16, "rgba(90, 130, 150, 0.05)");
  body.addColorStop(0.5, "rgba(10, 18, 26, 0.24)");
  body.addColorStop(0.86, "rgba(90, 130, 150, 0.05)");
  body.addColorStop(1, "rgba(164, 208, 224, 0.15)");
  ctx.fillStyle = body;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(CX, RIM_Y, NECK_HALF + 17, 13, 0, Math.PI, TAU);
  ctx.strokeStyle = "rgba(200, 230, 240, 0.4)";
  ctx.lineWidth = 3;
  ctx.stroke();
}

export function bakeFront(ctx: Ctx): void {
  // Wall thickness: a dark refraction band between two bright edges.
  flaskPath(ctx, 6, RIM_Y);
  ctx.strokeStyle = "rgba(150, 200, 220, 0.2)";
  ctx.lineWidth = 11;
  ctx.stroke();
  flaskPath(ctx, 11.5, RIM_Y);
  const rim = ctx.createLinearGradient(0, RIM_Y, 0, BASE_Y);
  rim.addColorStop(0, "rgba(226, 244, 250, 0.72)");
  rim.addColorStop(0.55, "rgba(188, 222, 236, 0.42)");
  rim.addColorStop(1, "rgba(255, 196, 130, 0.85)");
  ctx.strokeStyle = rim;
  ctx.lineWidth = 2;
  ctx.stroke();
  flaskPath(ctx, 1, RIM_Y);
  ctx.strokeStyle = "rgba(215, 238, 246, 0.24)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.save();
  flaskPath(ctx, 10, RIM_Y);
  ctx.clip();
  const streak = (pts: readonly (readonly [number, number])[], alpha: number) => {
    const g = ctx.createLinearGradient(0, pts[0][1], 0, pts[1][1]);
    g.addColorStop(0, "rgba(255, 255, 255, 0)");
    g.addColorStop(0.3, `rgba(244, 251, 255, ${alpha})`);
    g.addColorStop(0.75, `rgba(244, 251, 255, ${alpha * 0.55})`);
    g.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
  };
  streak([[134, 392], [64, 662], [88, 662], [150, 392]], 0.36);
  streak([[156, 392], [98, 662], [104, 662], [161, 392]], 0.22);
  streak([[497, 392], [563, 640], [571, 640], [503, 392]], 0.26);
  streak([[158, 196], [158, 316], [167, 316], [167, 196]], 0.4);
  streak([[472, 196], [472, 316], [477, 316], [477, 196]], 0.28);
  ctx.restore();

  ctx.strokeStyle = "rgba(236, 246, 250, 0.5)";
  ctx.fillStyle = "rgba(236, 246, 250, 0.6)";
  ctx.font = `500 11px ${FONT}`;
  ctx.textAlign = "right";
  ctx.lineWidth = 1.3;
  for (let i = 0; i < 9; i++) {
    const y = 700 - i * 36, x = CX + halfWidthAt(y) - 12;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - (i % 2 ? 10 : 20), y);
    ctx.stroke();
    if (i % 4 === 0) ctx.fillText(String(200 + i * 50), x - 25, y + 4);
  }

  const lip = ctx.createLinearGradient(CX - 190, 0, CX + 190, 0);
  lip.addColorStop(0, "rgba(240, 250, 255, 0.9)");
  lip.addColorStop(0.3, "rgba(190, 220, 232, 0.4)");
  lip.addColorStop(0.7, "rgba(190, 220, 232, 0.35)");
  lip.addColorStop(1, "rgba(240, 250, 255, 0.85)");
  ctx.strokeStyle = lip;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(CX, RIM_Y, NECK_HALF + 16, 13, 0, 0, Math.PI);
  ctx.stroke();

  for (const s of [-1, 1]) {
    copperShape(ctx, () => ctx.roundRect(CX + s * (NECK_HALF + 20) - 11, RIM_Y + 26, 22, 30, 5), copper(ctx, 0, RIM_Y + 24, 0, RIM_Y + 58), [CX + s * (NECK_HALF + 20) - 11, RIM_Y + 26, 22, 30], 7);
  }
  copperShape(ctx, () => {
    ctx.moveTo(CX - NECK_HALF - 13, RIM_Y + 32);
    ctx.quadraticCurveTo(CX, RIM_Y + 50, CX + NECK_HALF + 13, RIM_Y + 32);
    ctx.lineTo(CX + NECK_HALF + 13, RIM_Y + 48);
    ctx.quadraticCurveTo(CX, RIM_Y + 66, CX - NECK_HALF - 13, RIM_Y + 48);
    ctx.closePath();
  }, copper(ctx, 0, RIM_Y + 30, 0, RIM_Y + 64), [CX - 190, RIM_Y + 28, 380, 40], 9);
}

const glowCache = new Map<string, HTMLCanvasElement>();
export function glowSprite(hex: string): HTMLCanvasElement {
  const hit = glowCache.get(hex);
  if (hit) return hit;
  const c = makeCanvas(96, 96);
  const g = c.getContext("2d");
  if (g) {
    const grad = g.createRadialGradient(48, 48, 0, 48, 48, 48);
    grad.addColorStop(0, rgbaOf(hex, 0.85));
    grad.addColorStop(0.35, rgbaOf(hex, 0.28));
    grad.addColorStop(1, rgbaOf(hex, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, 96, 96);
  }
  glowCache.set(hex, c);
  return c;
}
