// GLSL for the Shanshui valley: karst, river, mist, light ribbons, sky, and particles.
// Everything writes linear HDR colour; the shared OutputPass does the ACES grade.

import * as THREE from "three";

// ---------------------------------------------------------------------------
// Shared uniforms & time-of-day palette
// ---------------------------------------------------------------------------

export interface SharedUniforms {
  [name: string]: THREE.IUniform;
  uTime: { value: number };
  uWind: { value: number };
  uNight: { value: number };
  uLightDir: { value: THREE.Vector3 };
  uLightColor: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uMoonDir: { value: THREE.Vector3 };
  uSunGlow: { value: number };
  uMoonGlow: { value: number };
  uZenith: { value: THREE.Color };
  uHorizon: { value: THREE.Color };
  uHorizonCool: { value: THREE.Color };
  uNadir: { value: THREE.Color };
  uFogColor: { value: THREE.Color };
  uFogDensity: { value: number };
  uMountains: { value: number };
  uRiver: { value: number };
  uRain: { value: number };
  uRippleTime: { value: number };
  uRippleCenter: { value: THREE.Vector2 };
  uReflection: { value: THREE.Texture | null };
  uReflectionMatrix: { value: THREE.Matrix4 };
  uReflectionOn: { value: number };
}

/** Behind the distant peaks, right of centre in the hero framing. */
export const SUN_POSITION = new THREE.Vector3(20, 46, -118);
export const MOON_POSITION = new THREE.Vector3(-16, 45, -116);

export function createSharedUniforms(): SharedUniforms {
  const viewer = new THREE.Vector3(0, 7, 30);
  const tone = () => ({ value: new THREE.Color() });
  return {
    uTime: { value: 0 },
    uWind: { value: 0 },
    uNight: { value: 0 },
    uLightDir: { value: new THREE.Vector3(0.78, 0.56, 0.3).normalize() },
    uLightColor: tone(),
    uSunDir: { value: SUN_POSITION.clone().sub(viewer).normalize() },
    uMoonDir: { value: MOON_POSITION.clone().sub(viewer).normalize() },
    uSunGlow: { value: 0 },
    uMoonGlow: { value: 0 },
    uZenith: tone(),
    uHorizon: tone(),
    uHorizonCool: tone(),
    uNadir: tone(),
    uFogColor: tone(),
    uFogDensity: { value: 0.0105 },
    uMountains: { value: 0 },
    uRiver: { value: 0 },
    uRain: { value: 0 },
    uRippleTime: { value: 99 },
    uRippleCenter: { value: new THREE.Vector2(0, 4) },
    uReflection: { value: null },
    uReflectionMatrix: { value: new THREE.Matrix4() },
    uReflectionOn: { value: 0 },
  };
}

interface PaletteKey {
  at: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  /** Horizon away from the sun. */
  cool: THREE.Color;
  nadir: THREE.Color;
  fog: THREE.Color;
  light: THREE.Color;
  lightPower: number;
  sky: THREE.Color;
  ground: THREE.Color;
  fill: number;
  density: number;
}

const key = (at: number, hex: string, lightPower: number, fill: number, density: number): PaletteKey => {
  const [zenith, horizon, cool, nadir, fog, light, sky, ground] = hex.split(" ").map((h) => new THREE.Color(`#${h}`));
  return { at, zenith, horizon, cool, nadir, fog, light, lightPower, sky, ground, fill, density };
};

const GOLDEN = "3f8e8c e2ab60 7fb5a8 3b6962 b3b58f ffcb88 a9d3cc 5c6b42";
const PALETTE_KEYS: readonly PaletteKey[] = [
  key(0, "356672 a3b8a4 84aaa4 27484f 88aaa2 ffe2bc a4ccca 445a4c", 1.05, 0.9, 0.0128),
  key(0.42, GOLDEN, 2.15, 0.85, 0.0092),
  key(0.54, GOLDEN, 2.15, 0.85, 0.0092),
  key(0.78, "2a4d68 cf8f58 5d8390 243f4b 758887 ffa866 86a6b8 40504a", 1.45, 0.8, 0.0098),
  key(1, "0c1a30 2a4a60 223c52 0d1e2b 24404f c7def8 7298c4 1f343a", 0.95, 0.75, 0.0108),
];

export type ValleyPalette = Omit<PaletteKey, "at">;

const COLOR_FIELDS = ["zenith", "horizon", "cool", "nadir", "fog", "light", "sky", "ground"] as const;

export function createPalette(): ValleyPalette {
  const blank = Object.fromEntries(COLOR_FIELDS.map((f) => [f, new THREE.Color()])) as Record<(typeof COLOR_FIELDS)[number], THREE.Color>;
  return { ...blank, lightPower: 1, fill: 1, density: 0.01 };
}

/** Blend the valley palette for a time of day in 0..1 into `out`. */
export function samplePalette(timeOfDay: number, out: ValleyPalette): ValleyPalette {
  const t = THREE.MathUtils.clamp(timeOfDay, 0, 1);
  let i = 0;
  while (i < PALETTE_KEYS.length - 2 && t > PALETTE_KEYS[i + 1].at) i++;
  const [a, b] = [PALETTE_KEYS[i], PALETTE_KEYS[i + 1]];
  const k = THREE.MathUtils.smoothstep(t, a.at, b.at);
  for (const f of COLOR_FIELDS) out[f].lerpColors(a[f], b[f], k);
  out.lightPower = THREE.MathUtils.lerp(a.lightPower, b.lightPower, k);
  out.fill = THREE.MathUtils.lerp(a.fill, b.fill, k);
  out.density = THREE.MathUtils.lerp(a.density, b.density, k);
  return out;
}

// ---------------------------------------------------------------------------
// GLSL chunks
// ---------------------------------------------------------------------------

const NOISE = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + 1.0), f.x), f.y);
}
float vnoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0.0, 1.0);
  float a = mix(mix(hash31(i), hash31(i + e.yxx), f.x), mix(hash31(i + e.xyx), hash31(i + e.yyx), f.x), f.y);
  float b = mix(mix(hash31(i + e.xxy), hash31(i + e.yxy), f.x), mix(hash31(i + e.xyy), hash31(i + 1.0), f.x), f.y);
  return mix(a, b, f.z);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1;
    a *= 0.5;
  }
  return s;
}
float fbm3(vec3 p) {
  return 0.55 * vnoise3(p) + 0.29 * vnoise3(p * 2.1 + 3.7) + 0.16 * vnoise3(p * 4.3 + 9.1);
}
`;

/** Aerial perspective shared by every custom surface; warm towards the sun, cool away from it. */
const AIR = /* glsl */ `
uniform vec3 uFogColor;
uniform vec3 uHorizon;
uniform float uFogDensity;
uniform vec3 uSunDir;
uniform float uSunGlow;
vec3 airColor(vec3 dir) {
  float s = max(dot(normalize(vec3(dir.x, 0.02, dir.z)), normalize(vec3(uSunDir.x, 0.02, uSunDir.z))), 0.0);
  return mix(uFogColor, uHorizon, pow(s, 7.0) * (0.35 + 0.4 * uSunGlow));
}
float airAmount(float dist) {
  float d = dist * uFogDensity;
  return 1.0 - exp(-d * d);
}
`;

const WORLD_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

/** Transparent, double-sided shell shared by mist, falling water, and light ribbons. */
const veil = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string, blending: THREE.Blending = THREE.NormalBlending): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending, uniforms, vertexShader: WORLD_VERTEX, fragmentShader });

// ---------------------------------------------------------------------------
// Landscape materials
// ---------------------------------------------------------------------------

/** Ink-wash limestone. The geometry carries `aCrown`, 0 at the foot of a spire and 1 at its top. */
export function createKarstMountainMaterial(uniforms: SharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...uniforms,
      uOchre: { value: new THREE.Color("#d9a765") },
      uStone: { value: new THREE.Color("#6d8d82") },
      uInk: { value: new THREE.Color("#1d4a4c") },
      uMossLit: { value: new THREE.Color("#7c9a3c") },
      uMossDeep: { value: new THREE.Color("#1f5a45") },
    },
    vertexShader: /* glsl */ `
      attribute float aCrown;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vCrown;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vCrown = aCrown;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uOchre;
      uniform vec3 uStone;
      uniform vec3 uInk;
      uniform vec3 uMossLit;
      uniform vec3 uMossDeep;
      uniform vec3 uLightDir;
      uniform vec3 uLightColor;
      uniform vec3 uZenith;
      uniform float uMountains;
      uniform float uNight;
      uniform float uTime;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vCrown;
      ${NOISE}
      ${AIR}
      vec3 bump(vec3 n, float h, float amount) {
        vec3 dx = dFdx(vWorld);
        vec3 dy = dFdy(vWorld);
        vec3 r1 = cross(dy, n);
        vec3 r2 = cross(n, dx);
        float det = dot(dx, r1);
        vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
        return normalize(abs(det) * n - amount * g);
      }
      void main() {
        vec3 toEye = cameraPosition - vWorld;
        float dist = length(toEye);
        vec3 v = toEye / dist;
        float near = 1.0 - smoothstep(45.0, 110.0, dist);

        // Tall strokes: stretched down the face like a loaded brush dragged along the rock.
        float broad = fbm3(vec3(vWorld.xz * 0.42, vWorld.y * 0.1).xzy);
        float fine = fbm3(vec3(vWorld.x * 1.5, vWorld.y * 0.32, vWorld.z * 1.5));
        float grain = vnoise3(vWorld * vec3(3.4, 1.6, 3.4));
        float crack = pow(1.0 - abs(vnoise3(vec3(vWorld.x * 0.85, vWorld.y * 0.17, vWorld.z * 0.85)) * 2.0 - 1.0), 9.0);
        float relief = broad * 1.4 + fine * 0.75 + grain * 0.12 - crack * 0.5;
        vec3 n = bump(normalize(vNormalW), relief, 0.9 * near);

        float lit = smoothstep(-0.12, 0.85, dot(n, uLightDir));
        // Two soft steps keep the light painterly instead of plastic.
        lit = mix(lit, smoothstep(0.25, 0.45, lit) * 0.55 + smoothstep(0.62, 0.8, lit) * 0.45, 0.45);

        vec3 rock = mix(uStone, uOchre, smoothstep(0.36, 0.7, broad * 0.45 + fine * 0.25 + lit * 0.36));
        rock *= 0.78 + 0.42 * fine;
        rock = mix(rock, uInk, clamp(crack * 0.75 + smoothstep(0.52, 0.3, fine) * 0.34, 0.0, 0.85));

        float up = normalize(vNormalW).y;
        float mossField = up * 1.15 + (broad - 0.5) * 0.9 + (grain - 0.5) * 0.4 + smoothstep(0.72, 1.0, vCrown) * 0.55;
        float moss = smoothstep(0.42, 0.72, mossField + uMountains * 0.1);
        vec3 mossColor = mix(uMossDeep, uMossLit, clamp(lit * 0.8 + (grain - 0.4) * 0.6, 0.0, 1.0));
        mossColor = mix(mossColor * 0.72, mossColor, 0.4 + 0.6 * uMountains);
        vec3 base = mix(rock, mossColor, moss);

        vec3 ambient = mix(vec3(0.1, 0.19, 0.18), uZenith * 0.7 + 0.1, 0.5 + 0.5 * n.y);
        vec3 shade = mix(uInk, base, 0.5);
        vec3 col = shade * ambient * mix(1.15, 0.8, uNight) + base * uLightColor * lit * 0.42;

        float rim = pow(1.0 - clamp(dot(normalize(vNormalW), v), 0.0, 1.0), 3.2);
        col += rim * mix(uFogColor, uHorizon, 0.5) * (0.12 + 0.16 * uMountains) * (0.4 + lit);

        vec3 air = airColor(-v);
        float drift = fbm(vec2(vWorld.x * 0.07 + uTime * 0.012, vWorld.y * 0.13 - uTime * 0.006 + vWorld.z * 0.05));
        float valley = exp(-max(vWorld.y - 0.6, 0.0) / (3.4 + 7.5 * drift)) * smoothstep(24.0, 60.0, dist);
        float haze = 1.0 - (1.0 - airAmount(dist)) * (1.0 - valley * 0.9);
        gl_FragColor = vec4(mix(col, air, clamp(haze, 0.0, 1.0)), 1.0);
      }
    `,
  });
}

/** `shore` holds terrain height in metres (R) over `bounds` = min x, min z, size x, size z. */
export function createLotusRiverMaterial(uniforms: SharedUniforms, shore: THREE.Texture | null = null, bounds = new THREE.Vector4(-60, -60, 120, 90)): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      ...uniforms,
      uShore: { value: shore },
      uBounds: { value: bounds },
      uShallow: { value: new THREE.Color("#8fe0c0") },
      uJade: { value: new THREE.Color("#2cb39c") },
      uDeep: { value: new THREE.Color("#0f6f6c") },
    },
    vertexShader: /* glsl */ `
      uniform mat4 uReflectionMatrix;
      varying vec3 vWorld;
      varying vec4 vMirror;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vMirror = uReflectionMatrix * w;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uShore;
      uniform sampler2D uReflection;
      uniform vec4 uBounds;
      uniform vec3 uShallow;
      uniform vec3 uJade;
      uniform vec3 uDeep;
      uniform vec3 uZenith;
      uniform vec3 uLightColor;
      uniform vec3 uMoonDir;
      uniform vec2 uRippleCenter;
      uniform float uRippleTime;
      uniform float uReflectionOn;
      uniform float uMoonGlow;
      uniform float uNight;
      uniform float uRiver;
      uniform float uRain;
      uniform float uTime;
      varying vec3 vWorld;
      varying vec4 vMirror;
      ${NOISE}
      ${AIR}
      // Crossing wavelets, their fronts bent by slow noise so no direction dominates.
      float swell(vec2 p) {
        float t = uTime;
        p += 1.1 * vec2(vnoise(p * 0.21 + t * 0.03), vnoise(p * 0.21 + 9.0 - t * 0.03));
        float h = sin(dot(p, vec2(0.5, 1.4)) + t * 0.8) * 0.3 + sin(dot(p, vec2(-0.9, 1.9)) - t * 0.95) * 0.2;
        h += sin(dot(p, vec2(2.3, 1.7)) + t * 1.3) * 0.1 + sin(dot(p, vec2(-2.6, 3.4)) + t * 1.6) * 0.07 + sin(dot(p, vec2(1.2, 5.6)) - t * 1.9) * 0.05;
        return 0.5 + 0.5 * h;
      }
      // Lone rings that open and fade on the still water: one possible ring per cell and per cycle.
      float rings(vec2 p, float cell, float rate, float chance) {
        vec2 id = floor(p / cell);
        float clock = uTime * rate + hash21(id + 3.1);
        float turn = floor(clock);
        float age = fract(clock);
        vec2 c = (id + 0.35 + 0.3 * vec2(hash21(id + turn), hash21(id - turn + 8.0))) * cell;
        float d = distance(p, c);
        float reach = cell * 0.34 * age;
        float ring = exp(-pow((d - reach) / (0.045 * cell), 2.0)) + 0.55 * exp(-pow((d - reach * 0.62) / (0.035 * cell), 2.0));
        return ring * (1.0 - age) * smoothstep(0.0, 0.08, age) * step(hash21(id + turn * 1.7), chance);
      }
      float web(vec2 p, float t) {
        p += 0.55 * vec2(vnoise(p * 0.8 + t * 0.2), vnoise(p * 0.8 - t * 0.17 + 4.0));
        float a = 1.0 - abs(vnoise(p + t * 0.13) * 2.0 - 1.0);
        float b = 1.0 - abs(vnoise(mat2(0.5, 0.86, -0.86, 0.5) * p * 1.2 - t * 0.11 + 11.0) * 2.0 - 1.0);
        return pow(max(a, b) * (0.72 + 0.28 * min(a, b)), 13.0);
      }
      void main() {
        vec3 toEye = cameraPosition - vWorld;
        float dist = length(toEye);
        vec3 v = toEye / dist;
        vec2 p = vWorld.xz;
        float ground = texture2D(uShore, (p - uBounds.xy) / uBounds.zw).r;
        float depth = max(-ground, 0.0);
        float near = 1.0 - smoothstep(26.0, 80.0, dist);

        float e = 0.09 + dist * 0.004;
        float h0 = swell(p);
        vec2 slope = vec2(swell(p + vec2(e, 0.0)) - h0, swell(p + vec2(0.0, e)) - h0) / e;

        float wake = distance(p, uRippleCenter);
        float front = uRippleTime * 7.5;
        float fade = exp(-uRippleTime * 0.55) * step(0.0, uRippleTime);
        float awake = 0.0;
        for (int i = 0; i < 4; i++) {
          float r = front - float(i) * 2.1;
          awake += exp(-pow((wake - r) / 0.42, 2.0)) * step(0.0, r) * (1.0 - float(i) * 0.2);
        }
        awake *= fade;
        float still = rings(p, 5.6, 0.2, 0.5) + 0.8 * rings(p + 2.7, 3.7, 0.27, 0.32);
        float drops = uRain * (rings(p, 0.9, 1.3, 0.8) + rings(p + 0.4, 0.7, 1.7, 0.8));
        float ringLight = still * near + awake * 1.6 + drops * 0.5 * near;
        slope += (p - uRippleCenter) / max(wake, 0.3) * awake * 0.7;

        float chop = 0.06 + 0.08 * near;
        vec3 n = normalize(vec3(-slope.x * chop, 1.0, -slope.y * chop));
        float facing = clamp(dot(n, v), 0.0, 1.0);

        vec3 body = mix(uShallow, uJade, smoothstep(0.05, 1.0, depth));
        body = mix(body, uDeep, smoothstep(0.9, 2.6, depth) * 0.72);
        body *= (0.42 + 0.2 * uLightColor) * mix(0.86, 1.12, uRiver) * mix(1.0, 0.42, uNight);
        body *= 0.82 + 0.36 * h0;

        vec3 mirrored = reflect(-v, n);
        vec3 sky = mix(airColor(mirrored), uZenith, smoothstep(0.05, 0.75, mirrored.y));
        vec2 muv = vMirror.xy / vMirror.w + n.xz * vec2(0.22, 0.4);
        sky = mix(sky, texture2D(uReflection, clamp(muv, 0.002, 0.998)).rgb, uReflectionOn);
        float fresnel = 0.04 + 0.72 * pow(1.0 - facing, 3.6);
        sky *= mix(vec3(0.62, 0.96, 0.88), vec3(1.0), smoothstep(18.0, 60.0, dist));
        vec3 col = mix(body, sky, clamp(fresnel, 0.0, 0.9));

        float sun = uTime * 0.55;
        float glint = web(p * 0.62, sun) * 0.8 + web(p * 1.25 + 5.0, sun * 1.3) * 0.45;
        vec3 sparkle = mix(vec3(0.72, 1.0, 0.86), uLightColor * 0.45, 0.35);
        col += sparkle * glint * near * mix(0.2, 0.08, uNight) * (0.65 + 0.5 * uRiver);
        col += sparkle * ringLight * mix(0.3, 0.16, uNight);
        col += vec3(1.0, 0.72, 0.32) * awake * 0.55;

        vec3 rn = normalize(vec3(-slope.x * 0.3, 1.0, -slope.y * 0.3));
        vec3 bounce = reflect(-v, rn);
        float sunPath = pow(max(dot(bounce, uSunDir), 0.0), 90.0);
        float moonPath = pow(max(dot(bounce, uMoonDir), 0.0), 260.0);
        col += vec3(0.5, 0.33, 0.15) * sunPath * uSunGlow * (1.0 - uNight);
        col += vec3(0.8, 1.1, 1.5) * moonPath * uMoonGlow * uNight * 0.42;

        float lap = 0.16 + 0.1 * sin(uTime * 0.9 + vnoise(p * 0.7) * 9.0);
        float foam = smoothstep(lap + 0.1, lap - 0.05, depth) * smoothstep(0.36, 0.62, vnoise(p * 3.2 + uTime * 0.12));
        foam += exp(-pow((depth - lap - 0.32) / 0.05, 2.0)) * 0.35 * vnoise(p * 1.7);
        col = mix(col, vec3(0.86, 0.96, 0.88) * mix(0.85, 0.3, uNight), clamp(foam, 0.0, 0.8) * near);

        float air = airAmount(dist);
        air = 1.0 - (1.0 - air) * (1.0 - 0.75 * smoothstep(38.0, 78.0, dist));
        col = mix(col, airColor(-v), air);
        float alpha = mix(0.26, 0.66, smoothstep(0.0, 2.2, depth));
        alpha = max(max(alpha, fresnel), max(air, clamp(foam + ringLight * 0.3 + glint * 0.2, 0.0, 1.0)));
        gl_FragColor = vec4(col, max(alpha, smoothstep(45.0, 60.0, dist)));
      }
    `,
  });
}

/** Soft ribbons of valley mist, meant for wide upright planes with 0..1 uvs. */
export function createMistBandMaterial(uniforms: SharedUniforms, seed = 0, density = 0.8): THREE.ShaderMaterial {
  return veil(
    { ...uniforms, uSeed: { value: seed }, uDensity: { value: density } },
    /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      uniform float uDensity;
      uniform float uNight;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec2 vUv;
      ${NOISE}
      ${AIR}
      void main() {
        vec2 p = vec2(vWorld.x * 0.06 + uTime * 0.02 + uSeed * 7.3, vWorld.y * 0.16 - uTime * 0.008 + uSeed * 3.1);
        float curl = fbm(p + 1.4 * vec2(fbm(p * 0.8 + 2.0), fbm(p * 0.8 - 5.0)));
        float body = smoothstep(0.22, 0.72, curl + (0.42 - vUv.y) * 0.75);
        float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x) * smoothstep(1.0, 0.45, vUv.y) * smoothstep(0.0, 0.16, vUv.y);
        vec3 dir = normalize(vWorld - cameraPosition);
        vec3 col = mix(airColor(dir), vec3(0.82, 0.78, 0.62), 0.5 * (1.0 - uNight)) * mix(0.86 + 0.3 * curl, 0.9, uNight);
        gl_FragColor = vec4(col, body * edge * uDensity);
      }
    `,
  );
}

/** Falling water, uv.y = 1 at the lip. */
export function createWaterfallMaterial(uniforms: SharedUniforms): THREE.ShaderMaterial {
  return veil(
    { ...uniforms },
    /* glsl */ `
      uniform float uTime;
      uniform float uNight;
      uniform float uRiver;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec2 vUv;
      ${NOISE}
      ${AIR}
      void main() {
        float fall = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 0.7);
        float a = vnoise(vec2(vUv.x * 17.0, fall * 7.0 - uTime * 1.5));
        float b = vnoise(vec2(vUv.x * 41.0 + 3.0, fall * 11.0 - uTime * 2.3));
        float strands = a * 0.6 + b * 0.4;
        float wobble = (vnoise(vec2(fall * 9.0 - uTime * 1.2, 1.0)) - 0.5) * 0.1;
        float x = abs(vUv.x - 0.5 + wobble) * 2.0;
        float alpha = smoothstep(1.0, 0.62, x + (1.0 - strands) * 0.28) * smoothstep(0.0, 0.14, vUv.y);
        vec3 col = mix(vec3(0.2, 0.42, 0.42), vec3(0.72, 0.78, 0.72), smoothstep(0.22, 0.66, strands));
        col *= mix(0.98 + 0.12 * uRiver, 0.42, uNight);
        float air = airAmount(distance(vWorld, cameraPosition)) * 0.6;
        gl_FragColor = vec4(mix(col, airColor(normalize(vWorld - cameraPosition)), air), alpha * (0.72 + 0.28 * strands));
      }
    `,
  );
}

export interface RibbonUniforms extends SharedUniforms {
  /** How much of the ribbon has been drawn, 0..1. */
  uProgress: { value: number };
  uIntensity: { value: number };
  uGold: { value: THREE.Color };
  uCinnabar: { value: THREE.Color };
}

/** Calligraphic light: bright hairlines in a feathered wash. uv.x runs along the stroke, uv.y across. */
export function createToneRibbonMaterial(uniforms: SharedUniforms): THREE.ShaderMaterial & { uniforms: RibbonUniforms } {
  const own: RibbonUniforms = {
    ...uniforms,
    uProgress: { value: 1 },
    uIntensity: { value: 1 },
    uGold: { value: new THREE.Color("#ffbe4e") },
    uCinnabar: { value: new THREE.Color("#ff7a3a") },
  };
  const material = veil(
    own,
    /* glsl */ `
      uniform float uTime;
      uniform float uProgress;
      uniform float uIntensity;
      uniform vec3 uGold;
      uniform vec3 uCinnabar;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec2 vUv;
      ${NOISE}
      float strand(float y, float at, float w) {
        float d = (y - at) / w;
        return exp(-d * d);
      }
      void main() {
        float x = vUv.x;
        float y = vUv.y * 2.0 - 1.0;
        float t = uTime;
        float line = strand(y, 0.42 * sin(x * 9.0 - t * 0.5), 0.07);
        line += strand(y, 0.62 * sin(x * 7.0 + 1.9 + t * 0.35), 0.04) * 0.6;
        line += strand(y, 0.7 * sin(x * 12.0 + 4.1 - t * 0.28), 0.03) * 0.45;
        line += strand(y, 0.5 * sin(x * 5.0 - 2.2 + t * 0.22), 0.03) * 0.45;
        float wash = pow(max(1.0 - y * y, 0.0), 2.0) * (0.1 + 0.16 * vnoise(vec2(x * 22.0 - t * 0.7, y * 1.6)));
        float pulse = 0.72 + 0.75 * pow(0.5 + 0.5 * sin(x * 15.0 - t * 2.1), 6.0);
        vec2 grid = vec2(x * 150.0 - t * 0.6, y * 3.0);
        vec2 cell = floor(grid);
        float dust = smoothstep(0.34, 0.0, length((fract(grid) - 0.5) * vec2(1.0, 0.8)));
        float star = pow(hash21(cell), 14.0) * dust * dust * (0.5 + 0.5 * sin(t * 4.0 + hash21(cell + 4.0) * 40.0)) * (1.0 - y * y);
        float drawn = smoothstep(uProgress + 0.002, uProgress - 0.03, x);
        float head = exp(-pow((x - uProgress) * 26.0, 2.0)) * step(uProgress, 0.999);
        float ends = smoothstep(0.0, 0.1, x) * smoothstep(1.0, 0.9, max(x, 0.0));
        ends = mix(smoothstep(0.0, 0.05, x), ends, step(0.999, uProgress));
        vec3 col = mix(uGold, uCinnabar, clamp(0.25 + 0.5 * y * sin(x * 6.0), 0.0, 1.0) * 0.6);
        float glow = (wash + line * pulse) * ends + star * 5.0 * ends + head * pow(max(1.0 - y * y, 0.0), 1.5) * 2.4;
        col = mix(col, vec3(1.0, 0.86, 0.56), clamp(line * 0.3, 0.0, 0.5));
        gl_FragColor = vec4(col * glow * uIntensity * drawn, 1.0);
      }
    `,
    THREE.AdditiveBlending,
  );
  return Object.assign(material, { uniforms: own });
}

export function createSkyDomeMaterial(uniforms: SharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: { ...uniforms },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizonCool;
      uniform vec3 uNadir;
      uniform vec3 uMoonDir;
      uniform float uMoonGlow;
      uniform float uNight;
      uniform float uTime;
      varying vec3 vDir;
      ${NOISE}
      ${AIR}
      void main() {
        vec3 dir = normalize(vDir);
        float toSun = max(dot(dir, uSunDir), 0.0);
        float h = dir.y;
        float warm = smoothstep(-0.25, 0.95, dot(normalize(dir.xz + 1e-4), normalize(uSunDir.xz)) * 0.55 + dir.x * 1.35 + 0.42);
        vec3 low = mix(uHorizonCool, uHorizon, warm);
        vec3 col = mix(low, uZenith, smoothstep(0.06, 0.62 + 0.26 * warm, h));
        // The lowest band matches the haze on land and water, so the horizon has no seam.
        col = mix(airColor(dir), col, smoothstep(0.0, 0.2, h));
        col = mix(col, uNadir, smoothstep(-0.12, -0.5, h));

        // Washed cloud banks: wide, low contrast, lit on the sun side.
        vec2 p = dir.xz / (abs(h) + 0.3);
        float bank = fbm(p * vec2(1.1, 2.3) + vec2(uTime * 0.006, 0.0) + 0.7 * fbm(p * 1.7));
        float cloud = smoothstep(0.42, 0.78, bank) * smoothstep(0.02, 0.2, h) * smoothstep(0.85, 0.3, h);
        vec3 lit = mix(uHorizon, vec3(0.86, 0.76, 0.58), 0.45) * mix(1.0, 0.24, uNight);
        col = mix(col, lit, cloud * 0.42);

        float angle = atan(dir.y - uSunDir.y, dir.x - uSunDir.x);
        float rays = 0.55 + 0.45 * smoothstep(0.3, 0.75, vnoise(vec2(angle * 5.0, uTime * 0.05)));
        float day = uSunGlow * (1.0 - 0.85 * uNight);
        col += vec3(1.0, 0.66, 0.28) * day * (0.11 * pow(toSun, 9.0) * rays + 0.2 * pow(toSun, 90.0));

        float toMoon = max(dot(dir, uMoonDir), 0.0);
        col += vec3(0.42, 0.62, 0.9) * uMoonGlow * mix(0.25, 1.0, uNight) * (0.055 * pow(toMoon, 14.0) + 0.16 * pow(toMoon, 190.0));

        vec2 grid = vec2(atan(dir.z, dir.x) * 70.0, h * 90.0);
        vec2 id = floor(grid);
        float star = step(0.965, hash21(id)) * smoothstep(0.32, 0.0, length(fract(grid) - 0.3 - 0.4 * hash21(id + 9.0)));
        col += vec3(0.8, 0.9, 1.0) * star * uNight * uNight * smoothstep(0.08, 0.4, h) * (0.6 + 0.4 * sin(uTime * 1.6 + hash21(id) * 90.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// Particles
// ---------------------------------------------------------------------------

export type DriftKind = "petal" | "firefly" | "snow";

/** GPU-driven particles wrapping inside a box. Attributes: position in 0..1 and aSeed (vec4 of 0..1). */
export function createDriftMaterial(map: THREE.Texture, kind: DriftKind, box: { min: THREE.Vector3; size: THREE.Vector3 }, size: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: kind === "firefly" ? THREE.AdditiveBlending : THREE.NormalBlending,
    defines: { KIND: kind === "petal" ? 0 : kind === "firefly" ? 1 : 2 },
    uniforms: {
      uMap: { value: map },
      uMin: { value: box.min },
      uBox: { value: box.size },
      uSize: { value: size },
      uTime: { value: 0 },
      uWind: { value: 0 },
      uAmount: { value: 0 },
      uShade: { value: 1 },
      uViewport: { value: 800 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform vec3 uMin;
      uniform vec3 uBox;
      uniform float uSize;
      uniform float uTime;
      uniform float uWind;
      uniform float uAmount;
      uniform float uViewport;
      varying vec4 vSeed;
      varying float vAlpha;
      void main() {
        vSeed = aSeed;
        float t = uTime;
        vec3 p = position * uBox;
        #if KIND == 1
          p += vec3(sin(t * (0.3 + aSeed.x * 0.4) + aSeed.y * 40.0), 0.6 * sin(t * (0.4 + aSeed.y * 0.5) + aSeed.z * 40.0), cos(t * (0.25 + aSeed.z * 0.4) + aSeed.x * 40.0)) * 1.6;
        #else
          float sink = KIND == 0 ? 0.35 + 0.4 * aSeed.x : 0.9 + 0.8 * aSeed.x;
          p.y -= t * sink;
          p.x += t * (0.25 + 0.3 * aSeed.y) + uWind * 3.0 * aSeed.z + sin(t * (0.6 + aSeed.y) + aSeed.z * 30.0) * 0.7;
          p.z += cos(t * (0.5 + aSeed.x) + aSeed.w * 30.0) * 0.6;
        #endif
        p = mod(p, uBox);
        vec3 k = p / uBox;
        vec4 mv = viewMatrix * vec4(uMin + p, 1.0);
        float d = -mv.z;
        float inBox = smoothstep(0.0, 0.08, k.y) * smoothstep(1.0, 0.85, k.y);
        vAlpha = inBox * smoothstep(1.5, 5.0, d) * step(aSeed.w, uAmount);
        gl_PointSize = uSize * (0.6 + 0.8 * aSeed.x) * projectionMatrix[1][1] * uViewport / max(d, 0.1);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uShade;
      varying vec4 vSeed;
      varying float vAlpha;
      void main() {
        if (vAlpha < 0.01) discard;
        vec2 p = gl_PointCoord - 0.5;
        #if KIND == 0
          float a = uTime * (0.8 + vSeed.x) + vSeed.z * 40.0;
          p = mat2(cos(a), sin(a), -sin(a), cos(a)) * p;
          p.y /= 0.35 + 0.35 * abs(sin(uTime * (1.0 + vSeed.y) + vSeed.x * 20.0));
          float body = smoothstep(0.42, 0.34, length(p + vec2(0.08 * p.y * p.y, 0.0)) + 0.16 * p.x);
          vec3 col = mix(vec3(0.72, 0.16, 0.26), vec3(0.78, 0.42, 0.46), vSeed.y + p.x * 0.6) * uShade;
          gl_FragColor = vec4(col, body * vAlpha * 0.92);
        #elif KIND == 1
          float g = texture2D(uMap, p + 0.5).a;
          float blink = pow(0.5 + 0.5 * sin(uTime * (0.8 + vSeed.x * 1.4) + vSeed.y * 50.0), 3.0);
          gl_FragColor = vec4(vec3(1.0, 0.72, 0.26) * (0.5 + 2.6 * g * g) * g * (0.15 + blink) * vAlpha, 1.0);
        #else
          float g = texture2D(uMap, p + 0.5).a;
          gl_FragColor = vec4(vec3(0.95, 0.98, 1.0) * uShade, g * vAlpha * 0.9);
        #endif
      }
    `,
  });
}

/** Slanted rain streaks for LineSegments. Attributes: position in 0..1, aEnd (0 head, 1 tail), aSeed. */
export function createRainMaterial(box: { min: THREE.Vector3; size: THREE.Vector3 }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uMin: { value: box.min }, uBox: { value: box.size }, uTime: { value: 0 }, uWind: { value: 0 }, uAmount: { value: 0 }, uShade: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float aEnd;
      attribute float aSeed;
      uniform vec3 uMin;
      uniform vec3 uBox;
      uniform float uTime;
      uniform float uWind;
      uniform float uAmount;
      varying float vAlpha;
      void main() {
        vec3 fall = vec3(3.2 + 4.0 * uWind, -21.0 - 6.0 * aSeed, 0.0);
        vec3 p = mod(position * uBox + fall * uTime, uBox);
        p -= fall * aEnd * 0.038;
        vec4 mv = viewMatrix * vec4(uMin + p, 1.0);
        vAlpha = step(aSeed, uAmount) * (1.0 - aEnd) * smoothstep(1.0, 6.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uShade;
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(vec3(0.82, 0.94, 0.98) * uShade, vAlpha * 0.5);
      }
    `,
  });
}

/** CPU-pooled HDR embers. Attributes: position, aColor, aSize (0 hides the particle). */
export function createEmberMaterial(map: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uMap: { value: map }, uViewport: { value: 800 } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      uniform float uViewport;
      varying vec3 vColor;
      void main() {
        vColor = aColor;
        vec4 mv = viewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * projectionMatrix[1][1] * uViewport / max(-mv.z, 0.1);
        gl_Position = aSize > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec3 vColor;
      void main() {
        float g = texture2D(uMap, gl_PointCoord).a;
        gl_FragColor = vec4(vColor * g * (0.35 + 2.4 * g * g), 1.0);
      }
    `,
  });
}
