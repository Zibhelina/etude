// WebGL2 real-time per-pixel ray-traced 3D Aramith phenolic billiard ball renderer.
// Renders all 16 balls in a single GPU pass with:
// - True 3D spherical normals & quaternion rotation (exact curved stripes + 2-sided medallions + 6-dot Pro-Cup cue ball)
// - Twin overhead billiard-hall softbox specular reflections sliding dynamically across each ball
// - Fresnel clear-coat reflection + hemispherical felt bounce lighting along the bottom rim
// - Graceful null fallback if WebGL2 is unavailable.

import {
  BALL_R,
  BALL_STYLES,
  FELT_PALETTES,
  TABLE_H,
  TABLE_W,
  type Ball,
  type FeltTheme,
} from "./types";

const MAX_BALLS = 16;

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[6] = vec2[](
  vec2(-1.0, -1.0), vec2( 1.0, -1.0), vec2( 1.0,  1.0),
  vec2(-1.0, -1.0), vec2( 1.0,  1.0), vec2(-1.0,  1.0)
);
uniform vec4 uRect; // (cx, cy, radiusPxX, radiusPxY) in clip space? No: (cx, cy, r, aspect) in canvas pixel coords
uniform vec2 uRes;
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p;
  vec2 px = uRect.xy + p * uRect.z;
  vec2 ndc = (px / uRes) * 2.0 - 1.0;
  ndc.y = -ndc.y;
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform int uBallId;
uniform vec3 uColor;
uniform float uStripe;
uniform vec4 uQuat;     // (x, y, z, w)
uniform vec2 uTablePos; // canonical (x, y) in 0..1000, 0..500
uniform vec3 uFeltBounce;
uniform float uAlpha;
uniform float uPortrait;
uniform sampler2D uAtlas;

vec3 rotByQuatInv(vec4 q, vec3 v) {
  // Inverse unit quaternion is (-q.xyz, q.w)
  vec3 u = -q.xyz;
  float s = q.w;
  return 2.0 * dot(u, v) * u + (s * s - dot(u, u)) * v + 2.0 * s * cross(u, v);
}

// Soft rectangular overhead billiard hall softbox reflection
float softboxSpec(vec3 R, vec3 ballPos3D, vec3 lampPos, vec2 halfSize) {
  if (R.z <= 0.02) return 0.0;
  float t = (lampPos.z - ballPos3D.z) / R.z;
  if (t <= 0.0) return 0.0;
  vec2 hit = ballPos3D.xy + R.xy * t;
  vec2 d = abs(hit - lampPos.xy) - halfSize;
  float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  // Crisp glossy clearcoat reflection with subtle soft penumbra
  return smoothstep(42.0, -8.0, dist);
}

void main() {
  float r2 = dot(vUv, vUv);
  if (r2 > 1.04) discard;
  float edge = smoothstep(1.0, 0.945, sqrt(r2));
  float clampedR2 = min(0.9995, r2);
  float nz = sqrt(1.0 - clampedR2);

  // World-space surface normal on table plane (account for 90deg portrait rotation)
  vec2 screenN = vUv;
  vec3 N = uPortrait > 0.5
    ? normalize(vec3(screenN.y, -screenN.x, nz))
    : normalize(vec3(screenN.x, screenN.y, nz));

  // Local ball-space normal via inverse quaternion
  vec3 L = normalize(rotByQuatInv(uQuat, N));

  // Base ivory phenolic cream tone
  vec3 ivory = vec3(0.968, 0.949, 0.894);
  vec3 albedo = uColor;

  if (uBallId == 0) {
    // Aramith Pro-Cup 6-red-dot cue ball so spin/english is visibly legible!
    albedo = ivory;
    float dMax = max(max(abs(L.x), abs(L.y)), abs(L.z));
    float dotMask = smoothstep(0.978, 0.986, dMax);
    albedo = mix(albedo, vec3(0.76, 0.14, 0.12), dotMask * 0.92);
  } else {
    if (uStripe > 0.5) {
      // Exact 3D spherical equatorial stripe band
      float band = smoothstep(0.59, 0.565, abs(L.y));
      albedo = mix(ivory, uColor, band);
    }

    // Two-sided white number medallion centered at +/- Z poles
    float absZ = abs(L.z);
    if (absZ > 0.84) {
      float signZ = L.z >= 0.0 ? 1.0 : -1.0;
      vec2 discUv = vec2(L.x * signZ, L.y) / 0.43;
      float discR = length(discUv);
      if (discR < 1.0) {
        float medEdge = smoothstep(1.0, 0.92, discR);
        // Sample crisp number glyph from 16-slot atlas
        vec2 texUv = discUv * 0.5 + 0.5;
        float slot = float(uBallId);
        vec2 atlasUv = vec2((slot + clamp(texUv.x, 0.02, 0.98)) / 16.0, clamp(texUv.y, 0.02, 0.98));
        vec4 glyph = texture(uAtlas, atlasUv);
        albedo = mix(albedo, glyph.rgb, medEdge);
      }
    }
  }

  // Convert sRGB albedo to linear space for physically accurate glossy phenolic shading!
  vec3 linAlbedo = pow(max(albedo, vec3(0.0)), vec3(2.2));
  vec3 linFelt = pow(max(uFeltBounce, vec3(0.0)), vec3(2.2));

  // Twin overhead billiard hall softbox lamps in canonical table space
  vec3 ballPos3D = vec3(uTablePos.x, uTablePos.y, 14.5);
  vec3 lamp1 = vec3(300.0, 250.0, 420.0);
  vec3 lamp2 = vec3(700.0, 250.0, 420.0);

  vec3 lDir1 = normalize(lamp1 - ballPos3D);
  vec3 lDir2 = normalize(lamp2 - ballPos3D);

  // Rich Lambertian diffuse from both lamps with deep natural core falloff toward the felt
  float diff1 = max(dot(N, lDir1), 0.0);
  float diff2 = max(dot(N, lDir2), 0.0);
  float diff = 0.62 * diff1 + 0.62 * diff2;

  float hemisphere = mix(0.14, 1.0, smoothstep(-0.05, 0.72, N.z));
  vec3 lit = linAlbedo * (0.12 + 0.96 * diff) * hemisphere;

  // Subtle emerald/slate/navy felt bounce reflection strictly along the lower rim
  float rim = pow(1.0 - clamp(N.z, 0.0, 1.0), 3.0);
  lit += linFelt * rim * 0.24;

  // Sharp glossy phenolic clear-coat reflection of twin overhead rectangular softboxes
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 R = reflect(-V, N);
  float fresnel = 0.04 + 0.28 * pow(1.0 - clamp(N.z, 0.0, 1.0), 4.5);

  float sb1 = softboxSpec(R, ballPos3D, lamp1, vec2(96.0, 38.0));
  float sb2 = softboxSpec(R, ballPos3D, lamp2, vec2(96.0, 38.0));
  float softbox = max(sb1, sb2);

  // Tight glossy clear-coat highlight (high shininess = wet/polished Aramith sheen)
  vec3 H1 = normalize(lDir1 + V);
  vec3 H2 = normalize(lDir2 + V);
  float specTight = pow(max(dot(N, H1), 0.0), 96.0) * 0.55 + pow(max(dot(N, H2), 0.0), 96.0) * 0.55;

  vec3 lampCol = vec3(1.0, 0.985, 0.94);
  vec3 colLin = lit + lampCol * (softbox * 0.85 + specTight * 0.65) + lampCol * fresnel * 0.14;

  // Filmic Reinhard tone map in linear space, then encode to sRGB
  colLin = colLin / (colLin + vec3(0.85)) * 1.48;
  vec3 col = pow(clamp(colLin, 0.0, 1.0), vec3(1.0 / 2.2));

  fragColor = vec4(col, edge * uAlpha);
}
`;

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

/** Builds a crisp 16-slot 128×128 per-slot white medallion & number atlas texture. */
function buildNumberAtlasCanvas(): HTMLCanvasElement {
  const cell = 128;
  const c = document.createElement("canvas");
  c.width = cell * MAX_BALLS;
  c.height = cell;
  const ctx = c.getContext("2d");
  if (!ctx) return c;

  for (let id = 0; id < MAX_BALLS; id++) {
    const ox = id * cell;
    // Slightly warm Aramith ivory medallion background
    ctx.fillStyle = "#f7f3e8";
    ctx.fillRect(ox, 0, cell, cell);
    if (id === 0) continue;

    // Subtle crisp inner ring on numbered medallions
    ctx.strokeStyle = "rgba(22, 22, 24, 0.14)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(ox + cell / 2, cell / 2, cell * 0.44, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#141416";
    ctx.font = `800 ${id >= 10 ? 64 : 72}px Inter, system-ui, -apple-system, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(id), ox + cell / 2, cell / 2 + 2);

    // Classic underline under 6 and 9!
    if (id === 6 || id === 9) {
      ctx.fillRect(ox + cell * 0.34, cell * 0.78, cell * 0.32, 6);
    }
  }
  return c;
}

class WebGLBallRenderer {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private atlasTex: WebGLTexture;
  private locRect: WebGLUniformLocation | null;
  private locRes: WebGLUniformLocation | null;
  private locBallId: WebGLUniformLocation | null;
  private locColor: WebGLUniformLocation | null;
  private locStripe: WebGLUniformLocation | null;
  private locQuat: WebGLUniformLocation | null;
  private locTablePos: WebGLUniformLocation | null;
  private locFeltBounce: WebGLUniformLocation | null;
  private locAlpha: WebGLUniformLocation | null;
  private locPortrait: WebGLUniformLocation | null;
  private locAtlas: WebGLUniformLocation | null;

  constructor(gl: WebGL2RenderingContext, canvas: HTMLCanvasElement, prog: WebGLProgram, atlasTex: WebGLTexture) {
    this.gl = gl;
    this.canvas = canvas;
    this.prog = prog;
    this.atlasTex = atlasTex;
    this.locRect = gl.getUniformLocation(prog, "uRect");
    this.locRes = gl.getUniformLocation(prog, "uRes");
    this.locBallId = gl.getUniformLocation(prog, "uBallId");
    this.locColor = gl.getUniformLocation(prog, "uColor");
    this.locStripe = gl.getUniformLocation(prog, "uStripe");
    this.locQuat = gl.getUniformLocation(prog, "uQuat");
    this.locTablePos = gl.getUniformLocation(prog, "uTablePos");
    this.locFeltBounce = gl.getUniformLocation(prog, "uFeltBounce");
    this.locAlpha = gl.getUniformLocation(prog, "uAlpha");
    this.locPortrait = gl.getUniformLocation(prog, "uPortrait");
    this.locAtlas = gl.getUniformLocation(prog, "uAtlas");
  }

  renderBalls(opts: {
    pixelW: number;
    pixelH: number;
    dpr: number;
    scale: number;
    offsetX: number;
    offsetY: number;
    railThickness: number;
    portrait: boolean;
    felt: FeltTheme;
    balls: readonly Ball[];
  }): HTMLCanvasElement | null {
    const { gl, canvas } = this;
    if (gl.isContextLost()) return null;

    if (canvas.width !== opts.pixelW || canvas.height !== opts.pixelH) {
      canvas.width = opts.pixelW;
      canvas.height = opts.pixelH;
    }

    gl.viewport(0, 0, opts.pixelW, opts.pixelH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(this.prog);
    gl.uniform2f(this.locRes, opts.pixelW, opts.pixelH);
    gl.uniform1f(this.locPortrait, opts.portrait ? 1.0 : 0.0);

    const bounce = hexToRgb01(FELT_PALETTES[opts.felt].feltCenter);
    gl.uniform3f(this.locFeltBounce, bounce[0], bounce[1], bounce[2]);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.uniform1i(this.locAtlas, 0);

    const fullW = TABLE_W + opts.railThickness * 2;
    const fullH = TABLE_H + opts.railThickness * 2;

    // Draw sinking balls first, then active balls
    const drawOne = (b: Ball) => {
      if (b.potted && b.sinkProgress >= 1) return;
      const shrink = b.potted ? Math.max(0.28, 1 - b.sinkProgress * 0.68) : 1;
      const alpha = b.potted ? Math.max(0, 1 - b.sinkProgress * 0.95) : 1;
      const fx = b.x + opts.railThickness;
      const fy = b.y + opts.railThickness;

      let cssX: number;
      let cssY: number;
      if (opts.portrait) {
        const drawW = fullH * opts.scale;
        const drawH = fullW * opts.scale;
        const cx = opts.offsetX + drawW * 0.5;
        const cy = opts.offsetY + drawH * 0.5;
        const lx = fx - fullW * 0.5;
        const ly = fy - fullH * 0.5;
        cssX = cx - ly * opts.scale;
        cssY = cy + lx * opts.scale;
      } else {
        cssX = opts.offsetX + fx * opts.scale;
        cssY = opts.offsetY + fy * opts.scale;
      }

      const pxX = cssX * opts.dpr;
      const pxY = cssY * opts.dpr;
      const pxR = BALL_R * shrink * opts.scale * opts.dpr;

      const style = BALL_STYLES[b.id] ?? BALL_STYLES[1];
      const rgb = hexToRgb01(style.color);

      gl.uniform4f(this.locRect, pxX, pxY, pxR, 1);
      gl.uniform1i(this.locBallId, b.id);
      gl.uniform3f(this.locColor, rgb[0], rgb[1], rgb[2]);
      gl.uniform1f(this.locStripe, style.stripe ? 1.0 : 0.0);
      gl.uniform4f(this.locQuat, b.quat.x, b.quat.y, b.quat.z, b.quat.w);
      gl.uniform2f(this.locTablePos, b.x, b.y);
      gl.uniform1f(this.locAlpha, alpha);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    for (const b of opts.balls) {
      if (b.potted && b.sinkProgress < 1) drawOne(b);
    }
    for (const b of opts.balls) {
      if (!b.potted) drawOne(b);
    }

    return canvas;
  }
}

let sharedRenderer: WebGLBallRenderer | null | undefined;

export function getWebGLBallRenderer(): WebGLBallRenderer | null {
  if (sharedRenderer !== undefined) return sharedRenderer;
  if (typeof document === "undefined") {
    sharedRenderer = null;
    return null;
  }
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: false, antialias: true });
  if (!gl) {
    sharedRenderer = null;
    return null;
  }

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) {
    sharedRenderer = null;
    return null;
  }

  const prog = gl.createProgram();
  if (!prog) {
    sharedRenderer = null;
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    sharedRenderer = null;
    return null;
  }

  const tex = gl.createTexture();
  if (!tex) {
    sharedRenderer = null;
    return null;
  }
  const atlas = buildNumberAtlasCanvas();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  sharedRenderer = new WebGLBallRenderer(gl, canvas, prog, tex);
  return sharedRenderer;
}
