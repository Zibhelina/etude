// Environment GLSL for Aether Drift: sky, cloud sea, cumulus puffs, waterfalls, and streams.
// Everything writes linear HDR colour; the shared OutputPass does the ACES grade.

import * as THREE from "three";

/** Towards the sun: a low golden-hour sun off to the left of the opening view. */
export const SUN_DIRECTION = new THREE.Vector3(-0.78, 0.4, -0.42).normalize();

export const SKY = {
  zenith: new THREE.Color("#0f4fa8"),
  mid: new THREE.Color("#3f95d8"),
  horizon: new THREE.Color("#ffc48a"),
  haze: new THREE.Color("#f0cdb4"),
  sun: new THREE.Color("#ffd890"),
  cloudLit: new THREE.Color("#fff0d8"),
  cloudGold: new THREE.Color("#ffc98a"),
  cloudShade: new THREE.Color("#8d93d6"),
  cloudDeep: new THREE.Color("#4f8fc0"),
} as const;

/**
 * One tileable half-float texture feeds every shader: R and G are smooth fractal noise, B is cellular "cauliflower"
 * domes for cumulus, A is a second set of domes at a different scale.
 */
export const NOISE = /* glsl */ `
uniform sampler2D uNoise;
float streaks(vec2 p) {
  return texture2D(uNoise, p).g;
}
`;

/** Clear-sky colour along a view ray, shared with the cloud sea so the two meet without a seam. */
const SKY_COLOR = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uHaze;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
vec3 skyColor(vec3 dir) {
  float h = max(dir.y, 0.0);
  float toSun = max(dot(normalize(vec3(dir.x, 0.0, dir.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0);
  vec3 low = mix(uHaze, uHorizon * 1.08, 0.25 + 0.75 * toSun);
  vec3 col = mix(low, uMid, smoothstep(-0.02, 0.24, h));
  col = mix(col, uZenith, smoothstep(0.1, 0.62, h));
  float s = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * (0.10 * pow(s, 5.0) + 0.22 * pow(s, 28.0) + 0.5 * pow(s, 220.0));
  return col;
}
`;

export const skyUniforms = () => ({
  uZenith: { value: SKY.zenith },
  uMid: { value: SKY.mid },
  uHorizon: { value: SKY.horizon },
  uHaze: { value: SKY.haze },
  uSunColor: { value: SKY.sun },
  uSunDir: { value: SUN_DIRECTION },
});

export interface TimeUniform {
  value: number;
}

export function createSkyMaterial(noise: THREE.Texture, time: TimeUniform): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: { ...skyUniforms(), uTime: time, uNoise: { value: noise } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vDir;
      ${NOISE}
      ${SKY_COLOR}
      void main() {
        vec3 dir = normalize(vDir);
        vec3 col = skyColor(dir);
        // Brushed cirrus, stretched along one wind direction.
        if (dir.y > 0.02) {
          vec2 p = dir.xz / (dir.y + 0.22);
          p = mat2(0.86, 0.5, -0.5, 0.86) * p;
          vec2 warp = (texture2D(uNoise, p * 0.06).rg - 0.5) * 0.16;
          float wisps = texture2D(uNoise, vec2(p.x * 0.05 + uTime * 0.0003, p.y * 0.2) + warp).r;
          wisps = wisps * 0.7 + 0.3 * texture2D(uNoise, vec2(p.x * 0.13, p.y * 0.62) + warp * 2.0).g;
          float mask = smoothstep(0.4, 0.72, texture2D(uNoise, p * 0.035 + 0.4).g);
          float a = smoothstep(0.44, 0.84, wisps) * mask * smoothstep(0.03, 0.22, dir.y) * 0.75;
          float glow = pow(max(dot(dir, uSunDir), 0.0), 6.0);
          col = mix(col, mix(vec3(0.92, 0.88, 0.92), vec3(1.25, 0.92, 0.62), glow), a);
        }
        float disc = smoothstep(0.99925, 0.99965, dot(dir, uSunDir));
        col += vec3(9.0, 6.4, 3.4) * disc;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/** Rolling cumulus floor: cellular domes displace the mesh, and the same field shades each pixel. */
export function createCloudSeaMaterial(noise: THREE.Texture, time: TimeUniform, fine: boolean): THREE.ShaderMaterial {
  const height = /* glsl */ `
    uniform float uTime;
    // Metres above the mean deck. Each octave drifts at its own pace, so the billows keep reforming.
    float cloudBase(vec2 p) {
      p += vec2(uTime * 2.6, -uTime * 1.2);
      vec2 warp = (textureLod(uNoise, p * 0.00055, 0.0).rg - 0.5) * 0.06;
      float swell = textureLod(uNoise, p * 0.00028 + 0.37, 0.0).r;
      float big = textureLod(uNoise, p * 0.00062 + warp, 1.0).b;
      float mid = textureLod(uNoise, p * 0.00145 - warp + uTime * 0.0003, 1.0).a;
      float mass = smoothstep(0.2, 0.95, big * 0.7 + swell * 0.5);
      return mass * 78.0 + mid * (14.0 + 26.0 * mass) - 62.0;
    }
  `;
  const detail = /* glsl */ `
    float cloudDetail(vec2 p) {
      p += vec2(uTime * 2.6, -uTime * 1.2);
      float d = texture2D(uNoise, p * 0.0036 - uTime * 0.0005, 1.0).b * 13.0;
      ${fine ? "d += texture2D(uNoise, p * 0.0105 + uTime * 0.0009, 1.0).a * 3.6;" : ""}
      return d;
    }
  `;
  return new THREE.ShaderMaterial({
    uniforms: {
      ...skyUniforms(),
      uTime: time,
      uNoise: { value: noise },
      uLit: { value: SKY.cloudLit },
      uGold: { value: SKY.cloudGold },
      uShade: { value: SKY.cloudShade },
      uDeep: { value: SKY.cloudDeep },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vBase; // height, then its slope along x and z
      ${NOISE}
      ${height}
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        float d = distance(w.xz, cameraPosition.xz);
        float e = 5.0 + d * 0.01;
        float b0 = cloudBase(w.xz);
        // The big billows are smooth, so their slope is worked out here and only the detail per pixel.
        vBase = vec3(b0, (cloudBase(w.xz + vec2(e, 0.0)) - b0) / e, (cloudBase(w.xz + vec2(0.0, e)) - b0) / e);
        w.y += b0 * (1.0 - smoothstep(1500.0, 3800.0, d) * 0.85);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uLit;
      uniform vec3 uGold;
      uniform vec3 uShade;
      uniform vec3 uDeep;
      varying vec3 vWorld;
      varying vec3 vBase;
      uniform float uTime;
      ${NOISE}
      ${detail}
      ${SKY_COLOR}
      void main() {
        vec3 toEye = cameraPosition - vWorld;
        float d = length(toEye);
        vec3 view = toEye / d;
        float e = 2.2 + d * 0.008;
        float grain = 1.0 - smoothstep(250.0, 1600.0, d) * 0.6;
        float b0 = vBase.x;
        float f0 = cloudDetail(vWorld.xz);
        float fx = (cloudDetail(vWorld.xz + vec2(e, 0.0)) - f0) / e;
        float fz = (cloudDetail(vWorld.xz + vec2(0.0, e)) - f0) / e;
        vec3 n = normalize(vec3(-vBase.y - fx * grain, 1.05, -vBase.z - fz * grain));
        // Light wraps far round a cloud; the folds stay cool because little sky reaches them.
        float ndl = dot(n, uSunDir);
        float lit = smoothstep(-0.12, 0.98 + 0.3 * max(dot(view, uSunDir), 0.0), ndl);
        float crown = smoothstep(-44.0, 44.0, b0);
        float fold = smoothstep(2.0, 13.0, f0);
        float open = crown * 0.62 + fold * 0.38;
        vec3 shade = mix(uDeep * 0.82, uShade, open);
        vec3 col = mix(shade, uLit * 1.1, lit * (0.12 + 0.88 * open));
        col = mix(col, uGold, smoothstep(0.12, 0.42, lit) * (1.0 - smoothstep(0.42, 0.85, lit)) * 0.55 * open);
        float toSun = pow(max(dot(-view, uSunDir), 0.0), 3.0);
        float rim = pow(1.0 - max(dot(n, view), 0.0), 2.0);
        col += uGold * (toSun * 0.35 + rim * 0.08) * open;
        float far = 1.0 - exp(-pow(d * 0.00052, 1.7));
        vec3 dir = normalize(vec3(-view.x, max(-view.y, 0.0), -view.z));
        col = mix(col, skyColor(dir), clamp(far, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/** Billboard puffs, sorted back to front by the caller, lit as spheres eroded by noise. */
export function createCloudPuffMaterial(noise: THREE.Texture, time: TimeUniform): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      ...skyUniforms(),
      uTime: time,
      uNoise: { value: noise },
      uLit: { value: SKY.cloudLit },
      uGold: { value: SKY.cloudGold },
      uShade: { value: SKY.cloudShade },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aPuff;  // xyz centre, w radius
      attribute vec4 aLook;  // seed, height in cloud 0..1, side towards sun -1..1, opacity
      varying vec2 vUv;
      varying vec4 vLook;
      varying vec3 vWorld;
      varying vec3 vRight;
      varying vec3 vUp;
      varying float vNear;
      void main() {
        vUv = position.xy;
        vLook = aLook;
        vRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vWorld = aPuff.xyz + (vRight * position.x + vUp * position.y) * aPuff.w;
        vNear = smoothstep(aPuff.w * 0.35, aPuff.w * 1.5 + 6.0, distance(cameraPosition, aPuff.xyz));
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform vec3 uLit;
      uniform vec3 uGold;
      uniform vec3 uShade;
      varying vec2 vUv;
      varying vec4 vLook;
      varying vec3 vWorld;
      varying vec3 vRight;
      varying vec3 vUp;
      varying float vNear;
      ${SKY_COLOR}
      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        vec2 nuv = vUv * 0.13 + vec2(vLook.x * 7.31, vLook.x * 3.17) + uTime * 0.0008;
        vec4 n1 = texture2D(uNoise, nuv);
        vec4 n2 = texture2D(uNoise, nuv * 2.3 + 0.3);
        float lumps = n1.b * 0.6 + n2.a * 0.4;
        float wisp = texture2D(uNoise, nuv * 5.0 + 0.1).r;
        // Density always reaches zero inside the quad, so no puff ever shows its circle.
        float dens = (1.0 - r * r) * 1.25 - (1.0 - lumps) * 0.95 - (1.0 - wisp) * 0.3 * smoothstep(0.25, 0.9, r);
        float a = smoothstep(0.0, 0.42, dens) * smoothstep(1.0, 0.82, r);
        a *= vLook.w * vNear;
        if (a < 0.004) discard;
        vec2 dx = vec2(0.02, 0.0);
        vec2 slope = vec2(texture2D(uNoise, nuv + dx.xy).b, texture2D(uNoise, nuv + dx.yx).b) - n1.b;
        slope += (vec2(texture2D(uNoise, nuv * 2.3 + 0.3 + dx.xy).a, texture2D(uNoise, nuv * 2.3 + 0.3 + dx.yx).a) - n2.a) * 0.45;
        vec2 bump = -slope * 2.6;
        vec3 nl = normalize(vec3(vUv * 1.05 + bump, sqrt(max(0.0, 1.0 - r * r)) + 0.25));
        vec3 back = cross(vRight, vUp);
        vec3 n = normalize(vRight * nl.x + vUp * nl.y + back * nl.z);
        vec3 dir = normalize(vWorld - cameraPosition);
        // With the sun behind the viewer every face is lit, so the folds have to carry the shape.
        float front = max(-dot(dir, uSunDir), 0.0);
        float lit = smoothstep(-0.4, 1.3, dot(n, uSunDir) * 0.75 + vLook.z * 0.3 + (vLook.y - 0.4) * 0.7 + (lumps - 0.62) * (2.2 + 2.2 * front) - front * 0.5);
        vec3 col = mix(uShade * 0.86, uLit * 1.2, lit);
        col = mix(col, uGold, smoothstep(0.15, 0.45, lit) * (1.0 - smoothstep(0.45, 0.9, lit)) * 0.45);
        float s = pow(max(dot(dir, uSunDir), 0.0), 4.0);
        col += uGold * s * (1.0 - a) * 0.7;
        float d = distance(vWorld, cameraPosition);
        col = mix(col, skyColor(normalize(vec3(dir.x, max(dir.y, 0.0), dir.z))), 1.0 - exp(-pow(d * 0.00056, 1.6)));
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}

/** Falling water: streaks accelerate downwards, tear into foam and dissolve into the mist. */
export function createWaterfallMaterial(noise: THREE.Texture, time: TimeUniform): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: time, uNoise: { value: noise }, uHaze: { value: SKY.haze } },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      varying vec2 vUv;
      varying float vSeed;
      varying float vDist;
      void main() {
        vUv = uv;
        vSeed = aSeed;
        vec3 p = position;
        p.xz += sin(uTime * 1.7 + uv.y * 9.0 + aSeed * 5.0) * 0.35 * uv.y;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uHaze;
      varying vec2 vUv;
      varying float vSeed;
      varying float vDist;
      ${NOISE}
      void main() {
        float fall = sqrt(vUv.y + 0.02);
        vec2 p = vec2(vUv.x * 9.0 + vSeed * 13.0, fall * 7.0 - uTime * 1.5);
        float streak = streaks(vec2(p.x * 0.11, p.y * 0.05));
        float fine = streaks(vec2(p.x * 0.33 + 0.4, p.y * 0.14));
        float foam = smoothstep(0.38, 0.74, streak * 0.75 + fine * 0.35 + vUv.y * 0.12);
        float edge = min(vUv.x, 1.0 - vUv.x);
        float body = smoothstep(0.0, 0.16, edge + (streak - 0.5) * 0.22);
        float tear = smoothstep(1.02, 0.45, vUv.y + (fine - 0.5) * 0.5);
        vec3 col = mix(vec3(0.24, 0.62, 0.74), vec3(1.0, 0.98, 0.94), foam);
        col = mix(col, uHaze, 1.0 - exp(-pow(vDist * 0.0009, 1.6)));
        gl_FragColor = vec4(col, body * tear * (0.5 + 0.5 * foam));
      }
    `,
  });
}

/** Sunlit turquoise water in brooks and aqueduct channels, with foam drawn out along the flow. uv.y runs downstream. */
export function createStreamMaterial(noise: THREE.Texture, time: TimeUniform): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    uniforms: { ...skyUniforms(), uTime: time, uNoise: { value: noise } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorld;
      ${NOISE}
      ${SKY_COLOR}
      void main() {
        float x = vUv.x;
        float y = vUv.y - uTime * 0.8;
        float edge = min(x, 1.0 - x);
        // Broad slow swells carry the colour and tilt the surface.
        float swell = streaks(vec2(x * 0.22 + 0.13, y * 0.035));
        float ripple = streaks(vec2(x * 0.7 + 0.41, y * 0.11 - uTime * 0.02));
        vec3 n = normalize(vec3((ripple - 0.5) * 0.3, 1.0, (swell - 0.5) * 0.3));
        vec3 view = normalize(cameraPosition - vWorld);
        vec3 r = reflect(-view, n);
        r.y = abs(r.y);
        float fresnel = 0.06 + 0.5 * pow(1.0 - max(dot(view, n), 0.0), 4.0);
        vec3 col = mix(vec3(0.02, 0.36, 0.44), vec3(0.12, 0.66, 0.68), smoothstep(0.25, 0.75, swell * 0.6 + ripple * 0.4));
        // Sunlight reaches the pale bed in the shallows by the walls.
        col = mix(col, vec3(0.3, 0.8, 0.76), (1.0 - smoothstep(0.0, 0.3, edge)) * 0.5);
        col = mix(col, skyColor(r), fresnel);
        // Hair-fine foam, drawn out many metres along the flow.
        float hair = streaks(vec2(x * 1.7 + 0.2 + (swell - 0.5) * 0.12, y * 0.028));
        float hair2 = streaks(vec2(x * 2.9 + 0.6 + (swell - 0.5) * 0.16, y * 0.045 - uTime * 0.008));
        float foam = smoothstep(0.62, 0.72, hair) * 0.5 + smoothstep(0.64, 0.73, hair2) * 0.45;
        foam *= 0.45 + 0.55 * smoothstep(0.35, 0.65, ripple);
        foam = max(foam, (1.0 - smoothstep(0.015, 0.055, edge + (hair - 0.5) * 0.03)) * 0.7);
        col = mix(col, vec3(0.94, 1.0, 0.98), clamp(foam, 0.0, 0.85));
        float shimmer = pow(max(dot(r, uSunDir), 0.0), 24.0) + smoothstep(0.6, 0.85, ripple) * 0.16;
        col += uSunColor * shimmer * 0.5;
        gl_FragColor = vec4(col, smoothstep(0.0, 0.03, edge) * mix(0.84, 0.97, max(fresnel, foam)));
      }
    `,
  });
}
