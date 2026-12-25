// Wind, atmospheric particle, ring, trail, and vertex-deformation GLSL for Aether Drift.
// Everything writes linear HDR colour; the shared OutputPass does the ACES grade.

import * as THREE from "three";
import { NOISE, type TimeUniform } from "./shaders";

/** Warm rising shaft. Bright where the view passes through the core, gone at the silhouette. */
export function createThermalShaftMaterial(noise: THREE.Texture, time: TimeUniform): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: time, uNoise: { value: noise } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vView;
      void main() {
        vUv = uv;
        vNormalV = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vView;
      ${NOISE}
      void main() {
        float face = abs(dot(normalize(vNormalV), normalize(vView)));
        float soft = pow(face, 1.6);
        float streak = streaks(vec2(vUv.x * 2.0 + vUv.y * 0.6, vUv.y * 0.55 - uTime * 0.035)) * 0.6 + streaks(vec2(vUv.x * 5.0 + vUv.y * 1.4, vUv.y * 1.3 - uTime * 0.09)) * 0.4;
        float ends = smoothstep(0.0, 0.2, vUv.y) * (1.0 - smoothstep(0.7, 1.0, vUv.y));
        float near = smoothstep(30.0, 110.0, length(vView));
        float a = soft * ends * near * (0.07 + 0.2 * smoothstep(0.36, 0.9, streak));
        gl_FragColor = vec4(vec3(1.42, 0.78, 0.24), a);
      }
    `,
  });
}

/** Silk ribbons of warm light climbing the shaft. Each one is a camera-facing strip along a slowly winding path. */
export function createThermalRibbonMaterial(time: TimeUniform): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: time },
    vertexShader: /* glsl */ `
      attribute vec4 aColumn; // x, z, y0, y1
      attribute vec4 aStrand; // angle, phase, radius, half width
      uniform float uTime;
      varying vec2 vUv;
      varying float vFade;
      vec3 path(float h) {
        float a = aStrand.x + h * 5.2 + 0.55 * sin(h * 8.0 + aStrand.x * 3.0 + uTime * 0.22);
        float r = aStrand.z * (0.72 + 0.5 * h + 0.16 * sin(h * 11.0 + aStrand.x * 5.0));
        return vec3(aColumn.x + cos(a) * r, mix(aColumn.z, aColumn.w, h), aColumn.y + sin(a) * r);
      }
      void main() {
        vUv = uv;
        float climb = fract(aStrand.y + uTime * 0.045);
        float h = mix(-0.2, 0.75, climb) + uv.y * 0.45;
        vec3 c = path(h);
        vec3 along = normalize(path(h + 0.01) - c);
        vec3 eye = cameraPosition - c;
        vec3 side = normalize(cross(along, normalize(eye)) + vec3(0.0001));
        vec3 p = c + side * position.x * 2.0 * aStrand.w * (0.35 + 0.65 * sin(uv.y * 3.14159));
        vFade = smoothstep(0.02, 0.28, h) * (1.0 - smoothstep(0.62, 1.0, h)) * smoothstep(12.0, 55.0, length(eye));
        vFade *= smoothstep(0.0, 0.12, climb) * (1.0 - smoothstep(0.88, 1.0, climb));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFade;
      void main() {
        float x = vUv.x * 2.0 - 1.0;
        float silk = (1.0 - x * x) * (1.0 - x * x);
        float core = exp(-x * x * 6.0);
        float taper = smoothstep(0.0, 0.45, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
        float a = (silk * 0.2 + core * 0.2) * taper * vFade;
        if (a < 0.004) discard;
        gl_FragColor = vec4(mix(vec3(1.4, 0.7, 0.16), vec3(1.55, 0.98, 0.36), core), a);
      }
    `,
  });
}

/** Sparse glowing motes drifting up a thermal; position is a pure function of time. */
export function createThermalMoteMaterial(time: TimeUniform): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: time },
    vertexShader: /* glsl */ `
      attribute vec4 aColumn; // x, z, y0, y1
      attribute vec4 aSeed;   // angle, phase, radius, size
      uniform float uTime;
      varying vec2 vUv;
      varying float vFade;
      void main() {
        vUv = position.xy;
        float u = fract(aSeed.y + uTime * (0.022 + 0.02 * aSeed.w));
        float ang = aSeed.x + u * 5.0 + 0.4 * sin(uTime * 0.5 + aSeed.x * 9.0);
        float rad = aSeed.z * (0.7 + 0.5 * u);
        vec3 c = vec3(aColumn.x + cos(ang) * rad, mix(aColumn.z, aColumn.w, u), aColumn.y + sin(ang) * rad);
        vec4 mv = viewMatrix * vec4(c, 1.0);
        mv.xy += position.xy * (0.3 + 0.5 * aSeed.w);
        float twinkle = 0.7 + 0.3 * sin(uTime * 1.3 + aSeed.x * 11.0);
        vFade = smoothstep(0.04, 0.2, u) * (1.0 - smoothstep(0.75, 1.0, u)) * smoothstep(5.0, 18.0, -mv.z) * twinkle;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFade;
      void main() {
        float r = length(vUv);
        float a = (exp(-r * r * 9.0) + 0.25 * (1.0 - smoothstep(0.2, 1.0, r))) * vFade;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(1.6, 0.95, 0.32), min(a, 0.9));
      }
    `,
  });
}

/** Light running along a wind filament or ribbon, tapering at both ends. uv.x runs downstream; aPhase offsets each strand. */
export function createWindStreamMaterial(
  time: TimeUniform,
  opts: { noise: THREE.Texture; color: THREE.Color; core: THREE.Color; speed: number; dashes: number; base: number; opacity: number; ribbon: boolean; /** Opacity left beyond 420 m. */ distant: number },
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: time,
      uNoise: { value: opts.noise },
      uColor: { value: opts.color },
      uCore: { value: opts.core },
      uSpeed: { value: opts.speed },
      uDashes: { value: opts.dashes },
      uBase: { value: opts.base },
      uOpacity: { value: opts.opacity },
      uDistant: { value: opts.distant },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      uniform float uDistant;
      varying vec2 vUv;
      varying float vPhase;
      varying float vNear;
      void main() {
        vUv = uv;
        vPhase = aPhase;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNear = smoothstep(1.5, 14.0, -mv.z) * mix(1.0, uDistant, smoothstep(110.0, 420.0, -mv.z));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uCore;
      uniform float uSpeed;
      uniform float uDashes;
      uniform float uBase;
      uniform float uOpacity;
      varying vec2 vUv;
      varying float vPhase;
      varying float vNear;
      ${NOISE}
      void main() {
        float s = fract(vUv.x * uDashes - uTime * uSpeed + vPhase);
        float comet = pow(s, 3.0) * (1.0 - smoothstep(0.78, 1.0, s)) * 1.7;
        float ends = smoothstep(0.0, 0.3, vUv.x) * (1.0 - smoothstep(0.68, 1.0, vUv.x));
        float across = 1.0;
        ${
          opts.ribbon
            ? /* glsl */ `
        float e = abs(vUv.y * 2.0 - 1.0);
        float silk = streaks(vec2(vUv.x * 2.2 - uTime * uSpeed * 0.35 + vPhase, vUv.y * 0.35 + vPhase * 1.7));
        across = (1.0 - smoothstep(0.35, 1.0, e)) * (0.45 + 0.75 * silk);`
            : ""
        }
        float a = ends * across * vNear * (uBase + comet) * uOpacity;
        if (a < 0.004) discard;
        gl_FragColor = vec4(mix(uColor, uCore, comet), min(a, 1.0));
      }
    `,
  });
}

/** Soft inner light of a checkpoint ring. `uFocus` adds the wide breathing halo that marks the next one to fly. */
export function createRingGlowMaterial(noise: THREE.Texture, time: TimeUniform): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: time, uNoise: { value: noise }, uColor: { value: new THREE.Color(1.75, 0.85, 0.16) }, uStrength: { value: 1 }, uFocus: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() {
        vP = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uStrength;
      uniform float uFocus;
      varying vec2 vP;
      ${NOISE}
      void main() {
        float r = length(vP);
        float ang = atan(vP.y, vP.x);
        float rim = smoothstep(0.62, 0.99, r) * (1.0 - smoothstep(1.0, 1.16, r));
        float rays = 0.65 + 0.5 * streaks(vec2(ang * 0.4775 + uTime * 0.03, r * 0.2 - uTime * 0.06));
        float film = (1.0 - smoothstep(0.0, 1.0, r)) * 0.05;
        float halo = pow(clamp(r, 0.0, 1.0), 3.5) * (1.0 - smoothstep(0.98, 1.12, r)) * 0.42;
        float a = (rim * rim * rays * 0.75 + film) * uStrength + halo * uFocus;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, min(a, 1.0));
      }
    `,
  });
}

export function createShockwaveMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uProgress: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      varying float vNear;
      void main() {
        vP = position.xy;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNear = smoothstep(4.0, 22.0, length(mv.xyz));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      varying vec2 vP;
      varying float vNear;
      void main() {
        float r = length(vP);
        float front = mix(0.25, 0.96, 1.0 - pow(1.0 - uProgress, 2.4));
        float w = mix(0.1, 0.02, uProgress);
        float a = smoothstep(front - w * 2.5, front, r) * (1.0 - smoothstep(front, front + w * 0.5, r));
        a *= (1.0 - uProgress) * 0.8 * vNear;
        if (a < 0.004) discard;
        gl_FragColor = vec4(mix(vec3(1.7, 1.0, 0.3), vec3(0.4, 1.5, 1.45), uProgress), a);
      }
    `,
  });
}

/** Wingtip vortex trail: aStrength carries lift and airspeed at the moment each point was shed. */
export function createTrailMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aStrength;
      varying vec2 vUv;
      varying float vStrength;
      void main() {
        vUv = uv;
        vStrength = aStrength;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vStrength;
      void main() {
        float e = abs(vUv.y * 2.0 - 1.0);
        float core = 1.0 - smoothstep(0.0, 0.38, e);
        float halo = pow(1.0 - e, 2.0);
        float age = 1.0 - vUv.x;
        float a = (halo * 0.42 + core * 0.7) * age * age * vStrength;
        if (a < 0.003) discard;
        gl_FragColor = vec4(mix(vec3(0.04, 0.85, 0.9), vec3(0.7, 2.3, 2.2), core * age), min(a, 1.0));
      }
    `,
  });
}

/** Drifting motes wrapped into a box around the camera; they streak into speed lines as the glider accelerates. */
export function createMoteMaterial(time: TimeUniform): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: time, uVelocity: { value: new THREE.Vector3() }, uStreak: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform vec3 uVelocity;
      uniform float uStreak;
      varying vec2 vUv;
      varying float vFade;
      const float BOX = 90.0;
      void main() {
        vUv = position.xy;
        vec3 drift = vec3(uTime * 1.2, sin(uTime * 0.4 + aSeed.x * 30.0) * 2.0, -uTime * 0.5);
        vec3 rel = mod(aSeed * BOX + drift - cameraPosition, BOX) - BOX * 0.5;
        vec3 c = cameraPosition + rel;
        vec3 along = length(uVelocity) > 0.1 ? normalize(uVelocity) : vec3(0.0, 0.0, 1.0);
        vec3 side = normalize(cross(along, normalize(rel)));
        float len = 0.07 + uStreak * 2.6;
        vec3 p = c + along * position.x * len + side * position.y * 0.06;
        float d = length(rel);
        vFade = smoothstep(4.0, 14.0, d) * (1.0 - smoothstep(26.0, 45.0, d)) * mix(0.75, 0.42, uStreak);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFade;
      void main() {
        float a = (1.0 - vUv.x * vUv.x) * (1.0 - abs(vUv.y)) * vFade;
        if (a < 0.01) discard;
        gl_FragColor = vec4(1.35, 1.22, 0.95, a);
      }
    `,
  });
}

/** Soft point sprites for sparks. */
export function createSpriteMaterial(map: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uMap: { value: map }, uPixels: { value: 900 } },
    vertexShader: /* glsl */ `
      attribute vec4 aColor;
      attribute float aSize;
      uniform float uPixels;
      varying vec4 vColor;
      void main() {
        vColor = aColor;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vColor.a *= smoothstep(3.0, 14.0, -mv.z);
        gl_PointSize = min(aSize * uPixels / max(1.0, -mv.z), 42.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec4 vColor;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a * vColor.a;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vColor.rgb, a);
      }
    `,
  });
}

/** Mist climbing out of the foot of a waterfall. */
export function createMistMaterial(map: THREE.Texture, time: TimeUniform): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uMap: { value: map }, uTime: time, uPixels: { value: 900 } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed; // spread x, spread z, phase, size
      uniform float uTime;
      uniform float uPixels;
      varying float vA;
      void main() {
        float u = fract(aSeed.z + uTime * (0.045 + aSeed.w * 0.05));
        vec3 p = position;
        p.x += aSeed.x * (0.35 + u * 1.3);
        p.z += aSeed.y * (0.35 + u * 1.3);
        p.y += u * (16.0 + 16.0 * aSeed.w);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vA = smoothstep(0.0, 0.2, u) * (1.0 - u) * 0.34 * smoothstep(8.0, 40.0, -mv.z);
        gl_PointSize = min((7.0 + 12.0 * aSeed.w) * (0.6 + u) * uPixels / max(1.0, -mv.z), 220.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vA;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a * vA;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vec3(1.0, 0.95, 0.9), a);
      }
    `,
  });
}

/** Bends foliage in the breeze, more with height above `stiffHeight`. */
export function applySway(material: THREE.MeshStandardMaterial, time: TimeUniform, amount: number, stiffHeight: number): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 swayAt = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
        #else
          vec2 swayAt = vec2(0.0);
        #endif
        float swayH = max(0.0, position.y - ${stiffHeight.toFixed(2)});
        float sway = sin(uTime * 1.5 + swayAt.x * 0.11 + swayAt.y * 0.07) + 0.4 * sin(uTime * 3.7 + swayAt.x * 0.6 + position.y);
        transformed.x += sway * swayH * ${amount.toFixed(4)};
        transformed.z += sway * swayH * ${(amount * 0.6).toFixed(4)};`,
      );
  };
  material.customProgramCacheKey = () => `aether-sway-${amount}-${stiffHeight}`;
}

/** Bows the wing upwards under load. */
export function applyWingFlex(material: THREE.MeshStandardMaterial, flex: { value: number }): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFlex = flex;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uFlex;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed.y += uFlex * pow(abs(position.x) / 5.6, 2.0);");
  };
  material.customProgramCacheKey = () => "aether-wing-flex";
}
