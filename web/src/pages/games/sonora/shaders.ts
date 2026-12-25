// GLSL for SONORA. Every surface shares one water model (fog, sun glow, caustics), so stone, kelp,
// fish and the open sea stay one continuous volume. Output is linear HDR; the studio OutputPass tone maps.

import * as THREE from "three";

/** Uniform objects shared by reference across every material, so one write per frame updates the world. */
export interface WaterUniforms {
  [name: string]: THREE.IUniform;
  uTime: THREE.IUniform<number>;
  uResonance: THREE.IUniform<number>;
  uFogDeep: THREE.IUniform<THREE.Color>;
  uFogMid: THREE.IUniform<THREE.Color>;
  uFogLight: THREE.IUniform<THREE.Color>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uFogDensity: THREE.IUniform<number>;
  uCausticGain: THREE.IUniform<number>;
  uCausticMap: THREE.IUniform<THREE.Texture | null>;
}

export function createWaterUniforms(): WaterUniforms {
  return {
    uTime: { value: 0 },
    uResonance: { value: 0 },
    uFogDeep: { value: new THREE.Color("#062033") },
    uFogMid: { value: new THREE.Color("#0c5a70") },
    uFogLight: { value: new THREE.Color("#5fd6d2") },
    uSunDir: { value: new THREE.Vector3(-0.34, 0.66, -0.67).normalize() },
    uFogDensity: { value: 0.0165 },
    uCausticGain: { value: 1 },
    uCausticMap: { value: null },
  };
}

export const WATER_GLSL = /* glsl */ `
uniform float uTime;
uniform float uResonance;
uniform vec3 uFogDeep;
uniform vec3 uFogMid;
uniform vec3 uFogLight;
uniform vec3 uSunDir;
uniform float uFogDensity;
uniform float uCausticGain;
uniform sampler2D uCausticMap;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  return vnoise(p) * 0.55 + vnoise(p * 2.13 + 7.1) * 0.29 + vnoise(p * 4.31 + 3.7) * 0.16;
}

// Colour of open water looking along dir: abyss below, turquoise above, a soft bloom toward the sun.
vec3 waterColor(vec3 dir) {
  vec3 c = mix(uFogDeep * 0.72, uFogDeep, smoothstep(-0.6, -0.05, dir.y));
  c = mix(c, uFogMid, smoothstep(-0.12, 0.42, dir.y));
  c = mix(c, uFogLight * 0.62, smoothstep(0.35, 1.0, dir.y));
  float s = max(dot(dir, uSunDir), 0.0);
  c += uFogLight * (pow(s, 5.0) * 0.26 + pow(s, 26.0) * 0.4);
  c = mix(c, c * vec3(1.2, 1.04, 0.9) + vec3(0.012, 0.006, 0.0), uResonance * 0.5);
  return c;
}

vec3 applyWater(vec3 col, vec3 wpos) {
  vec3 ray = wpos - cameraPosition;
  float d = length(ray);
  float f = 1.0 - exp(-pow(d * uFogDensity, 1.7));
  col *= exp(-d * vec3(0.0065, 0.0026, 0.0012));
  return mix(col, waterColor(ray / max(d, 0.001)), f);
}

// Caustics are baked once per frame into a tileable map (see createCausticBake); surfaces just sample it.
float causticLayer(vec2 uv) {
  return texture2D(uCausticMap, uv).r * 3.0;
}

// World-space light web, sheared along the sun so it wraps down columns and steps.
vec3 caustics(vec3 wpos) {
  vec2 uv = wpos.xz - uSunDir.xz / uSunDir.y * wpos.y * 0.6;
  uv += vec2(sin(uv.y * 0.21 + uTime * 0.13), cos(uv.x * 0.19 - uTime * 0.11)) * 0.7;
  float a = causticLayer(uv * 0.105);
  float b = causticLayer(mat2(0.8, 0.6, -0.6, 0.8) * uv * 0.063 + vec2(0.37, 0.11) - uTime * 0.004);
  float web = a * 0.85 + b * 0.5 + a * b * 0.6;
  float patches = 0.4 + 0.9 * vnoise(uv * 0.075 + uTime * 0.02);
  vec3 tint = mix(vec3(0.42, 0.95, 1.0), vec3(1.0, 0.86, 0.6), clamp(web * 0.42 + uResonance * 0.3, 0.0, 1.0));
  return tint * web * patches * uCausticGain;
}
`;

const BAKE_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
// Interference caustics: four warped wavefronts folding into bright filaments.
float interference(vec2 uv, float t) {
  vec2 p = mod(uv * 6.28318, 6.28318) - 250.0;
  vec2 i = p;
  float c = 1.0;
  for (int n = 0; n < 4; n++) {
    float tt = t * (1.0 - 3.5 / float(n + 1));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    vec2 denom = vec2(sin(i.x + tt), cos(i.y + tt)) / 0.005;
    denom += vec2(denom.x >= 0.0 ? 1e-4 : -1e-4, denom.y >= 0.0 ? 1e-4 : -1e-4);
    c += 1.0 / max(length(p / denom), 1e-4);
  }
  c = 1.17 - pow(c / 4.0, 1.4);
  // Expand the soft interference field into dark water with bright, thin filaments.
  return min(pow(pow(abs(c), 8.0) * 1.75, 1.7) * 2.4, 3.0);
}
void main() {
  gl_FragColor = vec4(vec3(interference(vUv, uTime * 0.42 + 23.0) / 3.0), 1.0);
}`;

/** Full-screen material that paints one tile of the moving light web. */
export function createCausticBake(water: WaterUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: water.uTime },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: BAKE_FRAG,
    depthTest: false,
    depthWrite: false,
  });
}

export interface StoneOptions {
  readonly surface: THREE.Texture;
  /** World units per texture tile. */
  readonly tile: number;
  readonly low: THREE.ColorRepresentation;
  readonly high: THREE.ColorRepresentation;
  /** Colour that settles on upward faces: sand on ruins, algae on rock. */
  readonly drift: THREE.ColorRepresentation;
  readonly driftAmount: number;
  readonly causticStrength: number;
  readonly sandRipples?: boolean;
  readonly roughness?: number;
}

/**
 * Lit, shadowed stone or coral with triplanar painterly paint, settled drift and projected caustics.
 * Caustics scale the material's own direct sunlight, so they vanish in shadow the way real ones do.
 */
export function createStoneMaterial(water: WaterUniforms, opts: StoneOptions): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: opts.roughness ?? 0.82, metalness: 0, fog: false, vertexColors: false });
  const uniforms: Record<string, THREE.IUniform> = {
    ...water,
    uSurface: { value: opts.surface },
    uTile: { value: 1 / opts.tile },
    uLow: { value: new THREE.Color(opts.low) },
    uHigh: { value: new THREE.Color(opts.high) },
    uDrift: { value: new THREE.Color(opts.drift) },
    uDriftAmount: { value: opts.driftAmount },
    uCausticStrength: { value: opts.causticStrength },
  };
  mat.defines = { ...mat.defines, ...(opts.sandRipples ? { SAND_RIPPLES: "" } : {}) };
  mat.customProgramCacheKey = () => `sonora-stone-${opts.sandRipples ? "sand" : "solid"}`;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNor;")
      .replace(
        "#include <project_vertex>",
        /* glsl */ `#include <project_vertex>
        vec4 sWorld = vec4(transformed, 1.0);
        vec3 sNormal = objectNormal;
        #ifdef USE_INSTANCING
          sWorld = instanceMatrix * sWorld;
          sNormal = mat3(instanceMatrix) * sNormal;
        #endif
        vWPos = (modelMatrix * sWorld).xyz;
        vWNor = normalize(mat3(modelMatrix) * sNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNor;
        uniform sampler2D uSurface;
        uniform float uTile;
        uniform vec3 uLow;
        uniform vec3 uHigh;
        uniform vec3 uDrift;
        uniform float uDriftAmount;
        uniform float uCausticStrength;
        ${WATER_GLSL}
        float sandHeight(vec2 p) {
          float warp = fbm(p * 0.16) * 5.0;
          float ridge = sin(p.y * 3.1 + warp + sin(p.x * 0.42) * 1.6);
          return ridge * 0.5 * (0.35 + 0.65 * vnoise(p * 0.12 + 9.0)) + fbm(p * 1.7) * 0.35;
        }`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        vec3 sN = normalize(vWNor);
        vec3 bw = pow(abs(sN), vec3(4.0));
        bw /= bw.x + bw.y + bw.z;
        vec3 paint = texture2D(uSurface, vWPos.zy * uTile).rgb * bw.x
                   + texture2D(uSurface, vWPos.xz * uTile).rgb * bw.y
                   + texture2D(uSurface, vWPos.xy * uTile).rgb * bw.z;
        float broad = fbm(vWPos.xz * 0.35 + vWPos.y * 0.27);
        float heightMix = smoothstep(-0.5, 9.0, vWPos.y + (broad - 0.5) * 5.0);
        vec3 stone = mix(uLow, uHigh, heightMix) * paint * 1.55;
        float settled = smoothstep(0.35, 0.95, sN.y + (broad - 0.5) * 0.7) * uDriftAmount;
        diffuseColor.rgb = mix(stone, uDrift * (0.72 + 0.5 * paint.g), settled);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `#include <normal_fragment_maps>
        #ifdef SAND_RIPPLES
          // Screen-space bump from a single height sample.
          float sandH = sandHeight(vWPos.xz) * 0.13 * exp(-length(vWPos - cameraPosition) * 0.03);
          vec3 sx = dFdx(-vViewPosition);
          vec3 sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal);
          vec3 r2 = cross(normal, sx);
          float det = dot(sx, r1) * faceDirection;
          vec3 grad = sign(det) * (dFdx(sandH) * r1 + dFdy(sandH) * r2);
          normal = normalize(abs(det) * normal - grad);
        #endif`,
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `vec3 web = caustics(vWPos) * uCausticStrength;
        outgoingLight += reflectedLight.directDiffuse * (web * 2.5 - 0.42);
        outgoingLight += diffuseColor.rgb * web * 0.13 * smoothstep(-0.4, 0.8, vWNor.y);
        outgoingLight += diffuseColor.rgb * vec3(1.0, 0.66, 0.34) * uResonance * 0.07 * exp(-length(vWPos.xz) * 0.09);
        #include <opaque_fragment>`,
      )
      .replace("#include <fog_fragment>", "gl_FragColor.rgb = applyWater(gl_FragColor.rgb, vWPos);");
  };
  return mat;
}

const DOME_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const DOME_FRAG = /* glsl */ `
varying vec3 vDir;
${WATER_GLSL}
void main() {
  vec3 dir = normalize(vDir);
  vec3 c = waterColor(dir);
  // Broad light curtains radiating from the sun, so the distance is never a flat gradient.
  vec3 side = normalize(cross(uSunDir, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(side, uSunDir);
  vec3 rel = dir - uSunDir * dot(dir, uSunDir);
  float ang = atan(dot(rel, up), dot(rel, side));
  float shafts = vnoise(vec2(ang * 7.0, uTime * 0.09)) * vnoise(vec2(ang * 17.0 + 4.0, uTime * 0.13 + 3.0));
  float near = pow(max(dot(dir, uSunDir), 0.0), 3.0);
  c += uFogLight * shafts * near * 0.5;
  gl_FragColor = vec4(c, 1.0);
}`;

export function createDomeMaterial(water: WaterUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ uniforms: { ...water }, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: THREE.BackSide, depthWrite: false });
}

const WORLD_VERT = /* glsl */ `
varying vec3 vWPos;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWPos = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const CEILING_FRAG = /* glsl */ `
varying vec3 vWPos;
varying vec2 vUv;
${WATER_GLSL}
float swell(vec2 p) {
  return fbm(p * 0.11 + uTime * 0.05) + 0.5 * fbm(p * 0.29 - uTime * 0.08) + 0.22 * sin(p.x * 0.35 + p.y * 0.21 + uTime * 0.8);
}
void main() {
  vec2 p = vWPos.xz;
  float e = 0.6;
  float h = swell(p);
  vec3 n = normalize(vec3((h - swell(p + vec2(e, 0.0))) * 1.5, -1.0, (h - swell(p + vec2(0.0, e))) * 1.5));
  vec3 v = normalize(vWPos - cameraPosition);
  // Snell's window: steep rays see the bright sky, shallow rays see the sea reflected back.
  vec3 r = refract(v, n, 1.333);
  float window = dot(r, r) > 0.0 ? smoothstep(0.0, 0.5, r.y) : 0.0;
  float sun = pow(max(dot(normalize(r + vec3(0.0, 0.001, 0.0)), uSunDir), 0.0), 30.0);
  vec3 c = mix(uFogMid * 0.8, uFogLight * 1.25, window);
  c += vec3(0.85, 1.0, 0.86) * sun * 2.0;
  c += uFogLight * causticLayer(p * 0.03) * 0.45;
  float d = length(vWPos - cameraPosition);
  float f = 1.0 - exp(-pow(d * uFogDensity * 0.8, 1.7));
  gl_FragColor = vec4(mix(c, waterColor(v), f), 1.0);
}`;

export function createCeilingMaterial(water: WaterUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ uniforms: { ...water }, vertexShader: WORLD_VERT, fragmentShader: CEILING_FRAG, side: THREE.DoubleSide });
}

const RAY_VERT = /* glsl */ `
attribute vec4 aShaft; // foot x, foot z, half width, phase
varying vec2 vUv;
varying float vPhase;
varying vec3 vWPos;
uniform vec3 uSunDir;
void main() {
  vUv = uv;
  vPhase = aShaft.w;
  vec3 axis = uSunDir;
  vec3 foot = vec3(aShaft.x, -1.0, aShaft.y);
  vec3 center = foot + axis * (uv.y * 44.0);
  vec3 side = normalize(cross(axis, cameraPosition - center));
  vWPos = center + side * (uv.x - 0.5) * 2.0 * aShaft.z * mix(1.35, 0.75, uv.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWPos, 1.0);
}`;

const RAY_FRAG = /* glsl */ `
varying vec2 vUv;
varying float vPhase;
varying vec3 vWPos;
${WATER_GLSL}
void main() {
  float x = vUv.x * 2.0 - 1.0;
  float edge = pow(max(1.0 - x * x, 0.0), 1.6);
  float streaks = vnoise(vec2(vUv.x * 7.0 + vPhase * 13.0, uTime * 0.17 + vPhase)) * 0.65
                + vnoise(vec2(vUv.x * 19.0 - vPhase * 5.0, uTime * 0.23)) * 0.35;
  float breathe = 0.6 + 0.4 * sin(uTime * 0.27 + vPhase * 6.28318);
  float fall = smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.72, vUv.y) * mix(0.55, 1.0, vUv.y);
  float d = length(vWPos - cameraPosition);
  float air = smoothstep(4.0, 15.0, d) * exp(-d * 0.013);
  vec3 tint = mix(uFogLight, vec3(1.0, 0.83, 0.5), uResonance * 0.55);
  gl_FragColor = vec4(tint * edge * smoothstep(0.22, 0.85, streaks) * breathe * fall * air * 0.46, 1.0);
}`;

export function createGodRayMaterial(water: WaterUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...water },
    vertexShader: RAY_VERT,
    fragmentShader: RAY_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

const CRYSTAL_VERT = /* glsl */ `
varying vec3 vWPos;
varying vec3 vNor;
varying vec3 vLocal;
varying vec2 vUv;
uniform float uTime;
uniform float uRing;
uniform float uPartial;
void main() {
  vLocal = position;
  vUv = uv;
  // The struck rim flexes in the lobes of a real bell's vibration mode.
  float ang = atan(position.z, position.x);
  float flex = sin(ang * uPartial) * sin(uTime * 26.0) * uRing * 0.045 * smoothstep(0.2, 1.0, uv.y);
  vec4 w = modelMatrix * vec4(position + normal * flex, 1.0);
  vWPos = w.xyz;
  vNor = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const CRYSTAL_FRAG = /* glsl */ `
varying vec3 vWPos;
varying vec3 vNor;
varying vec3 vLocal;
varying vec2 vUv;
uniform vec3 uTint;
uniform float uRing;
uniform float uFocus;
uniform float uPulse;
uniform float uGold;
${WATER_GLSL}
void main() {
  vec3 n = normalize(vNor);
  vec3 v = normalize(cameraPosition - vWPos);
  if (dot(n, v) < 0.0) n = -n;
  float ndv = max(dot(n, v), 0.0);
  float fres = pow(1.0 - ndv, 2.2);
  vec3 tint = uTint;
  vec3 gold = vec3(1.0, 0.62, 0.16);
  // Refracted interior: look up the water behind, bent by the facet, with a per-channel split.
  vec3 back = vec3(waterColor(refract(-v, n, 0.72)).r, waterColor(refract(-v, n, 0.70)).g, waterColor(refract(-v, n, 0.67)).b);
  vec3 c = back * mix(vec3(1.0), tint * 1.7, 0.6) * 0.8;
  // Growth bands and internal fractures carry light up from the core.
  float bands = pow(0.5 + 0.5 * sin(vUv.y * 38.0 + sin(vUv.x * 18.85) * 1.2), 3.0);
  float crack = smoothstep(0.62, 0.86, fbm(vec2(vUv.x * 15.0, vUv.y * 6.0) + n.xz * 0.8));
  float climb = pow(0.5 + 0.5 * sin(vUv.y * 9.0 - uTime * (1.4 + uRing * 5.0)), 4.0);
  float energy = 0.26 + uPulse * 0.38 + uFocus * 0.2 + uRing * 0.95;
  // Lit from the core: hottest near the foot, clearing toward the lip.
  float heart = pow(ndv, 1.6) * mix(1.0, 0.16, smoothstep(0.0, 0.8, vUv.y));
  c += tint * (bands * 0.05 + crack * 0.12 + climb * 0.14 + heart * 0.95) * energy;
  c += mix(mix(tint, vec3(1.0), 0.15), gold, uGold * 0.75) * fres * (0.34 + energy * 0.5);
  c += pow(max(dot(reflect(-v, n), uSunDir), 0.0), 60.0) * 1.6;
  c += mix(tint, gold, uGold * 0.8) * smoothstep(0.95, 1.0, vUv.y) * energy * 1.1;
  gl_FragColor = vec4(applyWater(c, vWPos), clamp(0.62 + fres * 0.38 + heart * 0.3, 0.0, 1.0));
}`;

export interface CrystalUniforms {
  [name: string]: THREE.IUniform;
  uTint: THREE.IUniform<THREE.Color>;
  uRing: THREE.IUniform<number>;
  uFocus: THREE.IUniform<number>;
  uPulse: THREE.IUniform<number>;
  uGold: THREE.IUniform<number>;
  uPartial: THREE.IUniform<number>;
}

export function createCrystalUniforms(tint: THREE.Color): CrystalUniforms {
  return { uTint: { value: tint }, uRing: { value: 0 }, uFocus: { value: 0 }, uPulse: { value: 0 }, uGold: { value: 0 }, uPartial: { value: 4 } };
}

export function createCrystalMaterial(water: WaterUniforms, own: CrystalUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...water, ...own },
    vertexShader: CRYSTAL_VERT,
    fragmentShader: CRYSTAL_FRAG,
    transparent: true,
    side: THREE.DoubleSide,
  });
}

const FILAMENT_VERT = /* glsl */ `
attribute vec3 aTube; // along 0..1, around 0..2pi, strand
uniform float uTime;
uniform vec3 uA;
uniform vec3 uB;
uniform vec2 uRatio; // upper and lower terms of the interval
uniform float uJitter;
uniform float uBeat;
uniform float uPower;
uniform float uLive;
varying float vAlong;
varying float vStrand;
varying float vSwell;
varying vec3 vWPos;
varying vec3 vNor;
varying vec3 vTan;

vec3 path(float s, float strand) {
  vec3 axis = uB - uA;
  float span = length(axis);
  vec3 dir = axis / max(span, 0.001);
  vec3 side = normalize(cross(dir, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(side, dir);
  float env = sin(3.14159 * s);
  float turn = uTime * 0.5 + strand * 2.0944;
  // A Lissajous figure drawn along the span: one axis swings n times, the other d times.
  float breathing = mix(1.0, 0.55 + 0.45 * sin(uTime * uBeat), uJitter);
  float amp = (0.34 + span * 0.045) * env * breathing * (1.0 + 0.3 * uLive);
  float x = sin(6.28318 * uRatio.x * s + turn);
  float y = sin(6.28318 * uRatio.y * s + turn * 0.5 + 1.5708);
  float rough = uJitter * env * (sin(s * 71.0 + uTime * 17.0 + strand * 3.0) * 0.1
              + sin(s * 43.0 - uTime * 23.0 + strand) * 0.13 + sin(s * 127.0 + uTime * 9.0) * 0.05);
  return mix(uA, uB, s) + vec3(0.0, env * span * 0.1, 0.0) + side * (x * amp + rough) + up * (y * amp * 0.85 + rough * 0.8);
}

void main() {
  float s = aTube.x;
  vAlong = s;
  vStrand = aTube.z;
  vec3 p = path(s, aTube.z);
  vec3 q = path(min(s + 0.004, 1.004), aTube.z);
  vec3 tangent = normalize(q - p);
  vec3 b1 = normalize(cross(tangent, vec3(0.13, 0.98, 0.11)));
  vec3 b2 = cross(tangent, b1);
  vSwell = 0.5 + 0.5 * sin(6.28318 * uRatio.x * s - uTime * 2.2 + aTube.z);
  float radius = (0.014 + 0.02 * vSwell) * (0.5 + 0.8 * uPower) * (0.35 + 0.65 * sin(3.14159 * s));
  // In play the tube is wider: a bright core inside a soft glow, both shaped by the fragment shader.
  radius = mix(radius, (0.075 + 0.05 * vSwell) * (0.55 + 0.45 * uPower) * (0.45 + 0.55 * sin(3.14159 * s)) * clamp(length(uB - uA) / 6.0, 0.4, 1.0), uLive);
  vTan = tangent;
  vNor = b1 * cos(aTube.y) + b2 * sin(aTube.y);
  p += vNor * radius;
  vWPos = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FILAMENT_FRAG = /* glsl */ `
varying float vAlong;
varying float vStrand;
varying float vSwell;
varying vec3 vWPos;
varying vec3 vNor;
varying vec3 vTan;
uniform float uLive;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uPower;
uniform float uJitter;
void main() {
  vec3 pure = mix(uColorA, uColorB, smoothstep(0.1, 0.9, vAlong));
  pure = mix(pure, vec3(1.0, 0.64, 0.2), 0.35 + 0.3 * vStrand / 2.0);
  vec3 harsh = mix(vec3(1.0, 0.42, 0.08), vec3(0.95, 0.08, 0.16), 0.5 + 0.5 * sin(vAlong * 40.0 + vStrand * 2.0));
  vec3 c = mix(pure, harsh, uJitter) * (0.4 + vSwell * 0.95);
  // Measured across the strand only, so it stays lit where it runs toward the camera.
  vec3 t = normalize(vTan);
  vec3 v = normalize(cameraPosition - vWPos);
  v -= t * dot(v, t);
  float facing = clamp(dot(normalize(vNor), v / max(length(v), 0.001)), 0.0, 1.0);
  float core = smoothstep(0.8, 0.97, facing);
  float glow = facing * facing * facing;
  // Calm waves burn white-hot at the core; rough ones stay ember red so the two never look alike.
  vec3 heart = mix(mix(c, vec3(1.0, 0.93, 0.76), 0.6), vec3(1.0, 0.36, 0.14), uJitter);
  vec3 live = c * glow * 0.75 + heart * core * (1.7 + vSwell * 1.7);
  c = mix(c, live, uLive);
  float d = length(vWPos - cameraPosition);
  gl_FragColor = vec4(c * uPower * exp(-d * 0.012), 1.0);
}`;

export interface FilamentUniforms {
  [name: string]: THREE.IUniform;
  uA: THREE.IUniform<THREE.Vector3>;
  uB: THREE.IUniform<THREE.Vector3>;
  uRatio: THREE.IUniform<THREE.Vector2>;
  uJitter: THREE.IUniform<number>;
  uBeat: THREE.IUniform<number>;
  uPower: THREE.IUniform<number>;
  /** 0 for the capture pose, 1 in play, where the wave has to read against the sunlit reef. */
  uLive: THREE.IUniform<number>;
  uColorA: THREE.IUniform<THREE.Color>;
  uColorB: THREE.IUniform<THREE.Color>;
}

export function createFilamentUniforms(): FilamentUniforms {
  return {
    uA: { value: new THREE.Vector3() },
    uB: { value: new THREE.Vector3() },
    uRatio: { value: new THREE.Vector2(3, 2) },
    uJitter: { value: 0 },
    uBeat: { value: 3 },
    uPower: { value: 0 },
    uLive: { value: 0 },
    uColorA: { value: new THREE.Color() },
    uColorB: { value: new THREE.Color() },
  };
}

export function createFilamentMaterial(water: WaterUniforms, own: FilamentUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: water.uTime, ...own },
    vertexShader: FILAMENT_VERT,
    fragmentShader: FILAMENT_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

const SHELL_VERT = /* glsl */ `
varying vec3 vWPos;
varying vec3 vNor;
uniform float uTime;
uniform float uAge;
void main() {
  float wob = sin(position.y * 9.0 + uTime * 3.0) * 0.012 + sin(position.x * 7.0 - uTime * 2.4) * 0.012;
  vec4 w = modelMatrix * vec4(position * (1.0 + wob), 1.0);
  vWPos = w.xyz;
  vNor = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const SHELL_FRAG = /* glsl */ `
varying vec3 vWPos;
varying vec3 vNor;
uniform float uAge;
uniform float uGain;
uniform vec3 uTint;
uniform float uTime;
void main() {
  vec3 v = normalize(cameraPosition - vWPos);
  float ndv = abs(dot(normalize(vNor), v));
  float rim = pow(1.0 - ndv, 3.2);
  float rings = pow(0.5 + 0.5 * cos((1.0 - ndv) * 30.0 - uTime * 5.0), 6.0) * pow(1.0 - ndv, 1.4);
  float fade = pow(1.0 - uAge, 1.8) * smoothstep(0.0, 0.05, uAge);
  // Dissolve well above the dais, so the sphere never draws a hard ring on the floor.
  fade *= smoothstep(0.05, 2.4, vWPos.y);
  gl_FragColor = vec4(uTint * (rim * 0.3 + rings * 0.07 + 0.003) * fade * uGain, 1.0);
}`;

export interface ShellUniforms {
  [name: string]: THREE.IUniform;
  uAge: THREE.IUniform<number>;
  uGain: THREE.IUniform<number>;
  uTint: THREE.IUniform<THREE.Color>;
}

export function createShellMaterial(water: WaterUniforms, own: ShellUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: water.uTime, ...own },
    vertexShader: SHELL_VERT,
    fragmentShader: SHELL_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

const GLASS_VERT = /* glsl */ `
varying vec3 vWPos;
varying vec3 vPos;
void main() {
  vPos = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWPos = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** Glowing inlay: arch seams, window tracery and dais rings that wake with the harmony. */
const GLASS_FRAG = /* glsl */ `
varying vec3 vWPos;
varying vec3 vPos;
uniform vec3 uTint;
uniform float uBase;
${WATER_GLSL}
void main() {
  float flow = pow(0.5 + 0.5 * sin(vWPos.y * 1.1 + vWPos.x * 0.35 - uTime * 1.3), 3.0);
  vec3 tint = mix(uTint, vec3(1.0, 0.7, 0.3), uResonance * 0.75);
  vec3 c = tint * (uBase * (0.55 + flow * 0.6) + uResonance * (0.3 + flow * 0.5));
  gl_FragColor = vec4(applyWater(c, vWPos), 1.0);
}`;

export function createSeamMaterial(water: WaterUniforms, tint: THREE.ColorRepresentation, base: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...water, uTint: { value: new THREE.Color(tint) }, uBase: { value: base } },
    vertexShader: GLASS_VERT,
    fragmentShader: GLASS_FRAG,
  });
}

const COLLAR_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vPos;
void main() {
  vUv = uv;
  vPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const COLLAR_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vPos;
uniform float uRing;
uniform float uTime;
void main() {
  float fall = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 2.2);
  float drift = 0.86 + 0.14 * sin(atan(vPos.z, vPos.x) * 3.0 + uTime * 0.7);
  float breath = 0.9 + 0.1 * sin(uTime * 1.1);
  gl_FragColor = vec4(mix(vec3(1.0, 0.68, 0.3), vec3(1.0, 0.86, 0.6), fall) * fall * drift * breath * (0.42 + uRing * 0.5), 1.0);
}`;

/** The anchor's mark: warm light resting on its plinth, brighter while the bell sings. */
export function createCollarMaterial(water: WaterUniforms, ring: THREE.IUniform<number>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: water.uTime, uRing: ring },
    vertexShader: COLLAR_VERT,
    fragmentShader: COLLAR_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

const ROSE_VERT = WORLD_VERT;

const ROSE_FRAG = /* glsl */ `
varying vec3 vWPos;
varying vec2 vUv;
${WATER_GLSL}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float ring = floor(r * 4.0);
  float seg = mix(6.0, 12.0, step(0.5, r));
  float cell = floor((a / 6.28318 + 0.5) * seg + ring * 0.5);
  float pick = hash21(vec2(cell, ring + 2.0));
  vec3 pane = mix(vec3(0.01, 0.34, 0.5), vec3(0.85, 0.1, 0.2), smoothstep(0.55, 0.62, pick));
  pane = mix(pane, vec3(1.0, 0.45, 0.06), smoothstep(0.8, 0.84, pick));
  float shimmer = 0.6 + 0.6 * causticLayer(vWPos.xy * 0.11);
  vec3 c = pane * shimmer * (0.75 + uResonance * 0.75) * (1.15 - r * 0.5);
  gl_FragColor = vec4(applyWater(c, vWPos), 1.0);
}`;

export function createRoseGlassMaterial(water: WaterUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ uniforms: { ...water }, vertexShader: ROSE_VERT, fragmentShader: ROSE_FRAG, side: THREE.DoubleSide });
}

const PIP_VERT = /* glsl */ `
attribute float aLit;
varying float vLit;
varying vec3 vWPos;
void main() {
  vLit = aLit;
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWPos = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const PIP_FRAG = /* glsl */ `
varying float vLit;
varying vec3 vWPos;
uniform vec3 uTint;
uniform float uShow;
${WATER_GLSL}
void main() {
  vec3 c = mix(vec3(0.05, 0.16, 0.2), uTint * 0.4, uShow) + uTint * vLit * (0.7 + uShow * 1.1);
  gl_FragColor = vec4(applyWater(c, vWPos), 1.0);
}`;

/** The pitch ladder around a tunable bell: one bead per step, the current step lit. */
export function createPipMaterial(water: WaterUniforms, tint: THREE.IUniform<THREE.Color>, show: THREE.IUniform<number>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ uniforms: { ...water, uTint: tint, uShow: show }, vertexShader: PIP_VERT, fragmentShader: PIP_FRAG });
}

/** Final grade in linear light, before tone mapping: richer mid-tones and a soft fall-off to the abyss. */
export const GRADE_SHADER = {
  uniforms: { tDiffuse: { value: null }, uSaturation: { value: 1.24 }, uVignette: { value: 0.42 } },
  vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform float uSaturation;
uniform float uVignette;
void main() {
  vec3 c = max(texture2D(tDiffuse, vUv).rgb, 0.0);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(l), c, uSaturation), 0.0);
  c *= mix(vec3(0.86, 0.98, 1.06), vec3(1.05, 1.0, 0.94), smoothstep(0.02, 0.7, l));
  vec2 p = (vUv - vec2(0.5, 0.54)) * vec2(1.0, 0.92);
  c *= 1.0 - uVignette * smoothstep(0.28, 0.8, length(p));
  gl_FragColor = vec4(c, 1.0);
}`,
};
