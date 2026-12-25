// GLSL for living things: kelp, anemones, fish, jellyfish, the manta, bubbles and plankton.

import * as THREE from "three";
import { WATER_GLSL, type WaterUniforms } from "./shaders";

const KELP_VERT = /* glsl */ `
attribute vec4 aFrond; // phase, stiffness, hue, height
varying vec2 vUv;
varying vec3 vWPos;
varying vec3 vNor;
varying float vHue;
uniform float uTime;
uniform vec4 uPush; // hero position, radius
void main() {
  vUv = uv;
  vHue = aFrond.z;
  float h = uv.y;
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  float bend = h * h * aFrond.y;
  float ph = aFrond.x + w.x * 0.21 + w.z * 0.17;
  vec2 current = vec2(sin(uTime * 0.62 + ph - h * 2.6) + 0.45 * sin(uTime * 1.31 + ph * 1.7 - h * 5.0),
                      cos(uTime * 0.51 + ph * 1.2 - h * 2.2) * 0.8);
  w.xz += current * bend * 0.62 + vec2(0.55, 0.18) * bend;
  vec2 away = w.xz - uPush.xz;
  float dist = length(away);
  w.xz += away / max(dist, 0.1) * smoothstep(uPush.w, 0.0, dist) * h * 1.1;
  w.y -= bend * 0.18;
  vNor = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal + vec3(current.x, 0.4, current.y) * 0.25);
  vWPos = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const KELP_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vWPos;
varying vec3 vNor;
varying float vHue;
${WATER_GLSL}
void main() {
  vec3 n = normalize(vNor);
  vec3 v = normalize(vWPos - cameraPosition);
  float wrap = abs(dot(n, uSunDir)) * 0.55 + 0.45;
  // Sunlight through the blade, strongest when the sun is behind it.
  float through = pow(max(dot(v, uSunDir), 0.0), 2.0) * 0.9;
  vec3 root = mix(vec3(0.004, 0.035, 0.04), vec3(0.01, 0.03, 0.055), vHue);
  vec3 tip = mix(vec3(0.025, 0.2, 0.13), vec3(0.015, 0.17, 0.21), vHue);
  tip = mix(tip, vec3(0.3, 0.3, 0.07), smoothstep(0.82, 1.0, vHue) * 0.6);
  vec3 c = mix(root, tip, smoothstep(0.0, 0.95, vUv.y)) * wrap;
  c += tip * through * vUv.y;
  float vein = smoothstep(0.09, 0.0, abs(vUv.x - 0.5));
  c *= 0.84 + vein * 0.45;
  c += tip * caustics(vWPos) * 0.45 * vUv.y;
  c += vec3(0.2, 0.95, 0.75) * smoothstep(0.9, 1.0, vUv.y) * (0.1 + uResonance * 0.5);
  gl_FragColor = vec4(applyWater(c, vWPos), 1.0);
}`;

export function createKelpMaterial(water: WaterUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...water, uPush: { value: new THREE.Vector4(0, 0, 0, 2.6) } },
    vertexShader: KELP_VERT,
    fragmentShader: KELP_FRAG,
    side: THREE.DoubleSide,
  });
}

const ANEMONE_VERT = /* glsl */ `
attribute vec3 aTint;
varying float vH;
varying vec3 vWPos;
varying vec3 vNor;
varying vec3 vTint;
uniform float uTime;
void main() {
  vH = uv.y;
  vTint = aTint;
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  float ph = w.x * 1.3 + w.z * 1.1;
  w.x += sin(uTime * 1.1 + ph + vH * 2.0) * 0.11 * vH * vH;
  w.z += cos(uTime * 0.9 + ph * 1.2 + vH * 2.0) * 0.1 * vH * vH;
  vNor = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vWPos = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const ANEMONE_FRAG = /* glsl */ `
varying float vH;
varying vec3 vWPos;
varying vec3 vNor;
varying vec3 vTint;
${WATER_GLSL}
void main() {
  vec3 n = normalize(vNor);
  vec3 v = normalize(cameraPosition - vWPos);
  float rim = pow(1.0 - abs(dot(n, v)), 2.0);
  float light = max(dot(n, uSunDir), 0.0) * 0.55 + 0.3;
  vec3 c = vTint * light * mix(0.3, 1.0, vH);
  float glow = smoothstep(0.72, 1.0, vH);
  c += vTint * (rim * 0.3 + glow * (0.75 + 0.2 * sin(uTime * 1.2 + vWPos.x * 2.0) + uResonance * 0.9));
  gl_FragColor = vec4(applyWater(c, vWPos), 1.0);
}`;

export function createAnemoneMaterial(water: WaterUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ uniforms: { ...water }, vertexShader: ANEMONE_VERT, fragmentShader: ANEMONE_FRAG });
}

const FISH_VERT = /* glsl */ `
attribute vec3 aFish; // phase, hue, beat speed
varying vec3 vWPos;
varying vec3 vNor;
varying vec3 vLocal;
varying float vHue;
uniform float uTime;
void main() {
  vLocal = position;
  vHue = aFish.y;
  vec3 p = position;
  // The body wave grows from a still head to a full tail stroke.
  float tail = clamp(0.55 - p.z, 0.0, 1.3);
  float wave = sin(uTime * aFish.z + aFish.x + p.z * 3.4);
  p.x += wave * tail * tail * 0.22;
  vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
  vec3 n = normal;
  n.z += wave * tail * 0.4;
  vNor = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * n);
  vWPos = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FISH_FRAG = /* glsl */ `
varying vec3 vWPos;
varying vec3 vNor;
varying vec3 vLocal;
varying float vHue;
uniform float uGlow;
${WATER_GLSL}
void main() {
  vec3 n = normalize(vNor);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(cameraPosition - vWPos);
  float ndv = max(dot(n, v), 0.0);
  vec3 cool = vec3(0.1, 0.62, 0.74);
  vec3 gold = vec3(1.0, 0.62, 0.22);
  vec3 body = mix(cool, gold, smoothstep(0.62, 0.7, vHue));
  float back = smoothstep(-0.12, 0.2, vLocal.y);
  vec3 c = mix(vec3(0.3, 0.56, 0.58), body * 0.55, back) * (0.28 + 0.75 * max(dot(n, uSunDir), 0.0));
  // Shimmering scales slide along the flank as the fish turns.
  float scales = pow(0.5 + 0.5 * sin(vLocal.z * 46.0 + ndv * 9.0) * sin(vLocal.y * 60.0), 3.0);
  c += body * scales * (0.05 + pow(ndv, 3.0) * 0.22);
  float stripe = smoothstep(0.05, 0.0, abs(vLocal.y - 0.03)) * smoothstep(-0.75, 0.3, vLocal.z);
  float tailGlow = smoothstep(-0.45, -0.95, vLocal.z);
  c += body * (stripe * 0.75 + tailGlow * 0.6) * (0.55 + uGlow * 2.1);
  c += body * pow(1.0 - ndv, 3.0) * (0.25 + uGlow * 0.5);
  gl_FragColor = vec4(applyWater(c, vWPos), 1.0);
}`;

export function createFishMaterial(water: WaterUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ uniforms: { ...water, uGlow: { value: 0 } }, vertexShader: FISH_VERT, fragmentShader: FISH_FRAG, side: THREE.DoubleSide });
}

const JELLY_VERT = /* glsl */ `
attribute float aPart; // 0 bell, 1 tentacle
attribute vec3 aJelly; // phase, hue, speed
varying vec3 vWPos;
varying vec3 vNor;
varying vec2 vUv;
varying float vPart;
varying float vHue;
varying float vPulse;
uniform float uTime;
void main() {
  vUv = uv;
  vPart = aPart;
  vHue = aJelly.y;
  float t = uTime * aJelly.z + aJelly.x;
  float pulse = pow(0.5 + 0.5 * sin(t), 2.0);
  vPulse = pulse;
  vec3 p = position;
  if (aPart < 0.5) {
    float skirt = smoothstep(0.75, -0.25, p.y);
    p.xz *= 1.0 + (0.16 - pulse * 0.34) * skirt;
    p.y *= 0.92 + pulse * 0.2;
  } else {
    float d = uv.y;
    p.xz *= 1.0 - pulse * 0.26 * (1.0 - d);
    p.x += sin(t * 0.8 - d * 5.0 + position.z * 4.0) * 0.34 * d;
    p.z += cos(t * 0.7 - d * 4.2 + position.x * 4.0) * 0.34 * d;
    p.y -= pulse * 0.2 * (1.0 - d);
  }
  vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
  vNor = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vWPos = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const JELLY_FRAG = /* glsl */ `
varying vec3 vWPos;
varying vec3 vNor;
varying vec2 vUv;
varying float vPart;
varying float vHue;
varying float vPulse;
${WATER_GLSL}
void main() {
  vec3 v = normalize(cameraPosition - vWPos);
  float ndv = abs(dot(normalize(vNor), v));
  vec3 tint = mix(vec3(0.24, 0.86, 1.0), vec3(1.0, 0.44, 0.66), vHue);
  float a;
  if (vPart < 0.5) {
    float rim = pow(1.0 - ndv, 2.4);
    float ribs = pow(0.5 + 0.5 * cos(vUv.x * 6.28318 * 12.0), 8.0) * smoothstep(0.05, 0.8, vUv.y);
    float hem = smoothstep(0.86, 1.0, vUv.y);
    float heart = pow(ndv, 5.0) * (1.0 - vUv.y);
    a = 0.035 + rim * 0.5 + ribs * 0.13 + hem * 0.2 + heart * (0.25 + vPulse * 0.35);
  } else {
    a = (1.0 - vUv.y) * 0.24 * (0.6 + 0.4 * sin(vUv.y * 22.0 - uTime * 3.0));
  }
  a *= 1.0 + uResonance * 0.7;
  float d = length(vWPos - cameraPosition);
  gl_FragColor = vec4(tint * a * exp(-pow(d * uFogDensity, 1.7)), 1.0);
}`;

export function createJellyMaterial(water: WaterUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...water },
    vertexShader: JELLY_VERT,
    fragmentShader: JELLY_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

const MANTA_VERT = /* glsl */ `
attribute vec3 aSkin; // span 0..1, chord 0..1, side (1 back, -1 belly)
varying vec3 vSkin;
varying vec3 vWPos;
varying vec3 vNor;
varying vec3 vLocal;
uniform float uSwim;
uniform float uFlap;
uniform float uTurn;
void main() {
  vSkin = aSkin;
  vLocal = position;
  vec3 p = position;
  float a = abs(p.x) / 2.4;
  // A travelling wave runs from the shoulders to the wingtips and from nose to tail.
  float ph = uSwim - a * 1.9 + p.z * 0.55;
  float amp = uFlap * a * a * 1.15 + uFlap * a * 0.12;
  p.y += sin(ph) * amp + a * a * 0.22;
  p.x *= 1.0 - a * uFlap * 0.12 * (0.5 + 0.5 * cos(ph));
  float tail = max(-0.75 - p.z, 0.0);
  p.x += (sin(uSwim * 0.7 - tail * 1.6) * 0.14 - uTurn * 0.3) * tail;
  p.y += sin(uSwim * 0.55 - tail * 1.3) * 0.1 * tail;
  float slope = cos(ph) * -1.9 / 2.4 * amp + sin(ph) * uFlap * a * 0.9;
  vec3 n = normalize(normal + vec3(-sign(p.x) * slope, 0.0, -cos(ph) * 0.55 * amp) * sign(normal.y + 0.0001));
  vec4 w = modelMatrix * vec4(p, 1.0);
  vWPos = w.xyz;
  vNor = normalize(mat3(modelMatrix) * n);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const MANTA_FRAG = /* glsl */ `
varying vec3 vSkin;
varying vec3 vWPos;
varying vec3 vNor;
varying vec3 vLocal;
uniform float uCharge;
${WATER_GLSL}
void main() {
  vec3 n = normalize(vNor);
  vec3 v = normalize(cameraPosition - vWPos);
  if (dot(n, v) < 0.0) n = -n;
  float ndv = max(dot(n, v), 0.0);
  float fres = pow(1.0 - ndv, 2.6);
  // Pearl: the hue slides with view angle and span.
  vec3 pearl = 0.5 + 0.5 * cos(6.28318 * (vec3(0.02, 0.18, 0.34) + ndv * 0.5 + vSkin.x * 0.32));
  vec3 base = vec3(0.62, 0.78, 0.82);
  if (vSkin.z > 0.0) {
    base = mix(vec3(0.02, 0.13, 0.22), vec3(0.2, 0.55, 0.64), smoothstep(0.25, 1.0, vSkin.x));
    // Pale shoulder chevrons, the way real mantas are told apart.
    float chevron = smoothstep(0.075, 0.03, abs(vSkin.y - 0.2 - vSkin.x * 0.75)) * smoothstep(0.05, 0.12, vSkin.x) * smoothstep(0.42, 0.28, vSkin.x);
    base = mix(base, vec3(0.75, 0.95, 0.95), chevron * 0.8);
  }
  vec3 c = base * (0.24 + 0.72 * max(dot(n, uSunDir), 0.0) + 0.24 * max(n.y, 0.0));
  c = mix(c, c * (0.45 + pearl), 0.6) * 0.8;
  c += base * caustics(vWPos) * 0.34 * max(n.y, 0.0);
  c += pow(max(dot(reflect(-v, n), uSunDir), 0.0), 34.0) * vec3(0.7, 0.95, 1.0) * 0.8;
  // Light travels outward along the rays of the wing.
  float rays = pow(0.5 + 0.5 * cos(vSkin.y * 6.28318 * 5.0 + vSkin.x * 2.0), 10.0) * smoothstep(0.12, 0.45, vSkin.x) * smoothstep(1.0, 0.75, vSkin.x);
  float travel = pow(0.5 + 0.5 * sin(vSkin.x * 9.0 - uTime * 2.4), 3.0);
  vec2 cell = vec2(vSkin.x * 13.0, vSkin.y * 9.0);
  vec2 id = floor(cell);
  float spot = smoothstep(0.24, 0.08, length(fract(cell) - 0.5 + (hash21(id) - 0.5) * 0.4)) * step(0.62, hash21(id + 3.0)) * step(0.0, vSkin.z);
  vec3 lum = mix(vec3(0.14, 0.92, 1.0), vec3(1.0, 0.76, 0.32), uResonance * 0.6);
  c += lum * (rays * (0.08 + travel * 0.5) + spot * 0.9) * (0.7 + uCharge);
  c += lum * smoothstep(0.86, 1.0, vSkin.x) * 0.35;
  c += mix(lum, vec3(0.9, 1.0, 1.0), 0.25) * fres * 0.4;
  gl_FragColor = vec4(applyWater(c, vWPos), 1.0);
}`;

export function createMantaMaterial(water: WaterUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...water, uSwim: { value: 0 }, uFlap: { value: 0.6 }, uTurn: { value: 0 }, uCharge: { value: 0 } },
    vertexShader: MANTA_VERT,
    fragmentShader: MANTA_FRAG,
    side: THREE.DoubleSide,
  });
}

const BUBBLE_VERT = /* glsl */ `
attribute vec4 aSeed; // phase, speed, size, wander
uniform float uTime;
uniform float uScale;
uniform float uTop;
varying float vFade;
void main() {
  float life = fract(aSeed.x + uTime * aSeed.y);
  vec3 p = position;
  p.y += life * uTop;
  p.x += sin(uTime * 1.3 + aSeed.x * 40.0 + p.y * 0.9) * aSeed.w;
  p.z += cos(uTime * 1.1 + aSeed.x * 31.0 + p.y * 0.8) * aSeed.w;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vFade = smoothstep(0.0, 0.06, life) * smoothstep(1.0, 0.85, life) * exp(mv.z * 0.022) * smoothstep(-1.5, -5.0, mv.z);
  gl_PointSize = clamp(aSeed.z * (0.6 + life * 0.7) * uScale / -mv.z, 1.0, 46.0);
  gl_Position = projectionMatrix * mv;
}`;

const BUBBLE_FRAG = /* glsl */ `
varying float vFade;
uniform vec3 uTint;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float shell = smoothstep(0.55, 0.92, r) * smoothstep(1.0, 0.92, r);
  float glint = smoothstep(0.3, 0.0, length(p - vec2(-0.34, -0.38)));
  gl_FragColor = vec4(uTint * (shell * 0.42 + glint * 0.8 + 0.03) * vFade, 1.0);
}`;

export function createBubbleMaterial(water: WaterUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: water.uTime, uScale: { value: 600 }, uTop: { value: 24 }, uTint: { value: new THREE.Color("#9ff0ee") } },
    vertexShader: BUBBLE_VERT,
    fragmentShader: BUBBLE_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

const PLANKTON_VERT = /* glsl */ `
attribute vec4 aSpark; // birth time, lifetime, size, hue
attribute vec3 aDrift;
uniform float uTime;
uniform float uScale;
varying float vLife;
varying float vHue;
void main() {
  float age = (uTime - aSpark.x) / max(aSpark.y, 0.001);
  vHue = aSpark.w;
  vLife = age >= 0.0 && age < 1.0 ? smoothstep(0.0, 0.08, age) * pow(1.0 - age, 1.5) : 0.0;
  float t = age * aSpark.y;
  vec3 p = position + aDrift * (1.0 - exp(-t * 1.6)) / 1.6;
  p += vec3(sin(t * 1.7 + aSpark.w * 30.0), cos(t * 1.3 + aSpark.w * 17.0), sin(t * 1.1 + aSpark.w * 23.0)) * 0.09 * t;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = vLife > 0.0 ? clamp(aSpark.z * (0.55 + 0.45 * sin(t * 7.0 + aSpark.w * 50.0)) * uScale / max(-mv.z, 0.1), 1.0, 60.0) : 0.0;
  gl_Position = vLife > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const PLANKTON_FRAG = /* glsl */ `
varying float vLife;
varying float vHue;
uniform sampler2D uGlowMap;
void main() {
  float g = texture2D(uGlowMap, gl_PointCoord).a;
  vec3 tint = mix(vec3(0.16, 0.95, 1.0), vec3(1.0, 0.74, 0.3), smoothstep(0.6, 0.75, vHue));
  gl_FragColor = vec4(tint * g * g * vLife * 1.35, 1.0);
}`;

export function createPlanktonMaterial(water: WaterUniforms, glow: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: water.uTime, uScale: { value: 600 }, uGlowMap: { value: glow } },
    vertexShader: PLANKTON_VERT,
    fragmentShader: PLANKTON_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}
