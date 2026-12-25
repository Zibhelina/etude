// Custom GLSL for Lumina Grove. Factories return ready materials; every one shares the same clock and wind uniforms.

import * as THREE from "three";

export interface GroveUniforms {
  uTime: { value: number };
  uPlayerPos: { value: THREE.Vector3 };
  uFogColor: { value: THREE.Color };
  uFogDensity: { value: number };
  uMoonDir: { value: THREE.Vector3 };
  /** Beams are visible up to this path length, so they sweep out when a shrine wakes. */
  uReveal: { value: number };
}

export function createGroveUniforms(fog: string, density: number): GroveUniforms {
  return {
    uTime: { value: 0 },
    uPlayerPos: { value: new THREE.Vector3() },
    uFogColor: { value: new THREE.Color(fog) },
    uFogDensity: { value: density },
    uMoonDir: { value: new THREE.Vector3(-0.45, 0.62, -0.64).normalize() },
    uReveal: { value: 0 },
  };
}

const NOISE = /* glsl */ `
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { return vnoise(p) * 0.55 + vnoise(p * 2.1 + 7.3) * 0.3 + vnoise(p * 4.3 + 1.7) * 0.15; }
`;

const FOG = /* glsl */ `
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  float fogAmount(float depth) { return 1.0 - exp(-uFogDensity * uFogDensity * depth * depth); }
`;

const WIND = /* glsl */ `
  uniform float uTime;
  float windAt(vec2 p) {
    float gust = sin(p.x * 0.42 + p.y * 0.27 - uTime * 1.25) * 0.5 + 0.5;
    return gust * 0.75 + sin(p.x * 1.7 - p.y * 1.3 + uTime * 2.6) * 0.18 + 0.1;
  }
`;

// ---------------------------------------------------------------- grass

/**
 * Lit by the real scene lights and shadows, but bent in world space. Instances carry translation only;
 * yaw, height and width live in `aBlade` so the shader can push tips away from the player.
 */
export function createGrassMaterial(u: GroveUniforms): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, color: 0xffffff });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: u.uTime, uPlayerPos: u.uPlayerPos });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        attribute vec4 aBlade;
        attribute vec3 aRoot;
        attribute vec3 aTip;
        varying vec3 vBladeColor;
        uniform vec3 uPlayerPos;
        ${WIND}`,
      )
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = normalize(vec3(sin(aBlade.x) * 0.25, 1.0, cos(aBlade.x) * 0.25));")
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `
        float hUp = position.y;
        float c = cos(aBlade.x), s = sin(aBlade.x);
        vec3 local = vec3(position.x * aBlade.z, position.y * aBlade.y, position.z * aBlade.z);
        vec3 transformed = vec3(local.x * c + local.z * s, local.y, -local.x * s + local.z * c);
        vec2 rootXZ = instanceMatrix[3].xz;
        float curve = hUp * hUp;
        float wind = windAt(rootXZ);
        vec2 push = vec2(0.82, 0.38) * wind * 0.42 * aBlade.y * curve;
        vec2 away = rootXZ - uPlayerPos.xz;
        float dist = length(away);
        float press = smoothstep(1.15, 0.15, dist);
        push += (away / max(dist, 0.05)) * press * 0.62 * curve * min(aBlade.y * 1.6, 1.0);
        transformed.xz += push;
        transformed.y *= 1.0 - press * 0.55 * hUp - wind * 0.08 * hUp;
        vBladeColor = mix(aRoot, aTip, smoothstep(0.05, 0.95, hUp)) * (0.62 + 0.38 * hUp + wind * 0.32 * curve);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBladeColor;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= vBladeColor;")
      // Both faces of a blade share the upward normal, otherwise half the meadow goes black.
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;");
  };
  return mat;
}

// ---------------------------------------------------------------- maple canopy

export function createLeafMaterial(u: GroveUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uTime: u.uTime, uFogColor: u.uFogColor, uFogDensity: u.uFogDensity, uMoonDir: u.uMoonDir },
    vertexShader: /* glsl */ `
      attribute vec3 aCanopyN;
      attribute vec3 aTint;
      attribute float aPhase;
      varying vec3 vN;
      varying vec3 vTint;
      varying vec3 vWorld;
      varying float vDepth;
      varying vec2 vLeaf;
      ${WIND}
      void main() {
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        float wind = windAt(w.xz);
        w.xyz += vec3(0.09, 0.03, 0.05) * (wind - 0.4) + vec3(0.0, sin(uTime * 2.3 + aPhase * 6.28) * 0.028, 0.0) * (0.4 + length(position.xy));
        vWorld = w.xyz;
        vLeaf = position.xy;
        vN = normalize(aCanopyN);
        vTint = aTint;
        vec4 mv = viewMatrix * w;
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uMoonDir;
      varying vec3 vN;
      varying vec3 vTint;
      varying vec3 vWorld;
      varying float vDepth;
      varying vec2 vLeaf;
      ${FOG}
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(cameraPosition - vWorld);
        float wrap = dot(n, uMoonDir) * 0.5 + 0.5;
        float key = smoothstep(0.28, 0.92, wrap);
        vec3 shade = vTint * vec3(0.24, 0.13, 0.34) + vec3(0.035, 0.006, 0.07);
        vec3 col = mix(shade, vTint * 0.95, key);
        col += vTint * vec3(1.0, 0.72, 0.5) * smoothstep(0.75, 1.0, wrap) * 0.55;
        // Moonlight leaking through the thin edge of the canopy toward the viewer.
        float edge = pow(1.0 - abs(dot(n, v)), 2.2);
        float back = pow(clamp(dot(-v, uMoonDir) * 0.5 + 0.5, 0.0, 1.0), 2.0);
        col += vec3(1.0, 0.34, 0.2) * edge * back * 0.55;
        // Warm bounce from the lanterns below.
        col += vec3(0.7, 0.2, 0.08) * max(-n.y, 0.0) * 0.22;
        col *= 0.86 + 0.26 * smoothstep(-0.1, 0.5, length(vLeaf));
        gl_FragColor = vec4(mix(col, uFogColor, fogAmount(vDepth)), 1.0);
      }`,
  });
}

/** Leaves that drift down forever; the whole path is computed from the seed. */
export function createFallingLeafMaterial(u: GroveUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uTime: u.uTime, uFogColor: u.uFogColor, uFogDensity: u.uFogDensity },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      attribute vec3 aTint;
      uniform float uTime;
      varying vec3 vTint;
      varying float vDepth;
      varying float vFace;
      mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1, 0, 0, 0, c, s, 0, -s, c); }
      mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0, -s, 0, 1, 0, s, 0, c); }
      void main() {
        float life = fract(uTime * (0.035 + aSeed.w * 0.03) + aSeed.z);
        float t = uTime * (0.9 + aSeed.w) + aSeed.z * 40.0;
        vec3 p = vec3(aSeed.x + life * 3.2 + sin(t) * 0.55, mix(6.4, 0.06, life), aSeed.y + life * 1.2 + cos(t * 0.8) * 0.45);
        mat3 r = rotY(t * 0.9) * rotX(t * 1.3);
        float size = (0.12 + aSeed.w * 0.1) * smoothstep(0.0, 0.06, life) * smoothstep(1.0, 0.95, life);
        vec3 w = p + r * (position * size);
        vFace = abs((r * vec3(0, 0, 1)).y);
        vTint = aTint;
        vec4 mv = viewMatrix * vec4(w, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vTint;
      varying float vDepth;
      varying float vFace;
      ${FOG}
      void main() {
        gl_FragColor = vec4(mix(vTint * (0.5 + 0.9 * vFace), uFogColor, fogAmount(vDepth)), 1.0);
      }`,
  });
}

// ---------------------------------------------------------------- props

/** Adds a moonlit fresnel rim to any standard material so silhouettes separate from the dusk. */
export function withRim<T extends THREE.MeshStandardMaterial>(mat: T, color = "#8f6bff", strength = 0.55, power = 2.6): T {
  const rim = { value: new THREE.Color(color).multiplyScalar(strength) };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = rim;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uRim;")
      .replace(
        "#include <opaque_fragment>",
        `float rimF = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), ${power.toFixed(2)});
        outgoingLight += uRim * rimF * (0.35 + 0.65 * clamp(normal.y * 0.5 + 0.6, 0.0, 1.0));
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => `rim-${power.toFixed(2)}`;
  return mat;
}

// ---------------------------------------------------------------- sky

export function createSkyMaterial(u: GroveUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uTime: u.uTime, uFogColor: u.uFogColor },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform float uTime;
      uniform vec3 uFogColor;
      ${NOISE}
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uFogColor, vec3(0.055, 0.022, 0.21), smoothstep(0.0, 0.32, h));
        col = mix(col, vec3(0.012, 0.008, 0.07), smoothstep(0.25, 0.9, h));
        vec2 uv = vec2(atan(d.z, d.x) * 2.2, d.y * 4.0);
        float cloud = fbm(uv * 1.3 + vec2(uTime * 0.008, 0.0));
        col += vec3(0.24, 0.05, 0.3) * smoothstep(0.45, 0.85, cloud) * smoothstep(0.75, 0.05, h);
        vec2 cell = floor(uv * 26.0);
        float star = hash21(cell);
        vec2 off = fract(uv * 26.0) - 0.5;
        float tw = 0.6 + 0.4 * sin(uTime * 1.7 + star * 90.0);
        col += vec3(0.85, 0.82, 1.0) * step(0.975, star) * smoothstep(0.22, 0.0, length(off)) * tw * smoothstep(0.08, 0.3, h);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

/** Painted moon: warm body, soft craters and a peach terminator. Also used by the hanging lantern orbs. */
export function createMoonMaterial(u: GroveUniforms, intensity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: u.uTime, uGain: { value: intensity } },
    vertexShader: /* glsl */ `
      varying vec3 vP;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        vP = normalize(position);
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
        #endif
        vec4 w = m * vec4(position, 1.0);
        vN = normalize(mat3(m) * normal);
        vView = cameraPosition - w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP;
      varying vec3 vN;
      varying vec3 vView;
      uniform float uGain;
      float crater(vec3 c, float r) {
        float d = distance(vP, normalize(c));
        return smoothstep(r, r * 0.78, d) - 0.45 * smoothstep(r * 0.8, r * 0.3, d);
      }
      void main() {
        vec3 n = normalize(vN);
        float f = clamp(dot(n, normalize(vView)), 0.0, 1.0);
        float k = 0.0;
        k += crater(vec3(0.3, 0.5, 0.8), 0.3) + crater(vec3(-0.5, 0.15, 0.85), 0.24) + crater(vec3(0.1, -0.35, 0.93), 0.34);
        k += crater(vec3(0.72, -0.05, 0.68), 0.2) + crater(vec3(-0.25, 0.75, 0.6), 0.17) + crater(vec3(-0.6, -0.5, 0.6), 0.22);
        k += crater(vec3(-0.9, 0.2, 0.2), 0.3) + crater(vec3(-0.8, -0.1, -0.5), 0.26) + crater(vec3(0.9, 0.3, -0.2), 0.28);
        k += crater(vec3(0.55, -0.7, 0.45), 0.2) + crater(vec3(-0.75, 0.55, 0.35), 0.16);
        vec3 col = mix(vec3(1.0, 0.79, 0.47), vec3(0.72, 0.36, 0.27), clamp(k, 0.0, 1.0) * 0.75);
        col = mix(vec3(0.62, 0.25, 0.45), col, smoothstep(0.0, 0.55, f));
        gl_FragColor = vec4(col * uGain, 1.0);
      }`,
  });
}

// ---------------------------------------------------------------- light shafts

export function createGodRayMaterial(u: GroveUniforms, color: string, strength: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uTime: u.uTime, uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vSeed;
      varying float vDepth;
      void main() {
        vUv = uv;
        vSeed = modelMatrix[3].x * 1.7 + modelMatrix[3].z;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vSeed;
      varying float vDepth;
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uStrength;
      ${NOISE}
      void main() {
        float side = pow(sin(clamp(vUv.x, 0.0, 1.0) * 3.14159), 1.6);
        float along = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.6, vUv.y);
        float streak = 0.55 + 0.6 * vnoise(vec2(vUv.x * 9.0 + vSeed, uTime * 0.12));
        float dust = 0.85 + 0.3 * vnoise(vec2(vUv.x * 14.0, vUv.y * 9.0 + uTime * 0.25));
        float a = side * along * streak * dust * smoothstep(1.5, 6.0, vDepth);
        gl_FragColor = vec4(uColor * a * uStrength, 1.0);
      }`,
  });
}

/** Soft cone with a view-dependent falloff, so the silhouette never shows a hard edge. */
export function createMoonConeMaterial(u: GroveUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uTime: u.uTime },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      uniform float uTime;
      ${NOISE}
      void main() {
        float body = pow(abs(dot(normalize(vN), normalize(vV))), 2.4);
        float fade = smoothstep(1.0, 0.35, vUv.y) * smoothstep(0.0, 0.06, vUv.y);
        float dust = 0.7 + 0.5 * vnoise(vec2(vUv.x * 22.0, vUv.y * 7.0 + uTime * 0.35));
        gl_FragColor = vec4(vec3(1.0, 0.8, 0.62) * body * fade * dust * 0.15, 1.0);
      }`,
  });
}

// ---------------------------------------------------------------- energy beams

/**
 * One instanced quad per ray segment. `flat` lays the ribbon on the meadow as spilled light;
 * otherwise it turns around its own axis to face the camera.
 */
export function createBeamMaterial(u: GroveUniforms, flat: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uTime: u.uTime, uReveal: u.uReveal, uHalf: { value: flat ? 1.05 : 0.62 } },
    defines: flat ? { FLAT: 1 } : {},
    vertexShader: /* glsl */ `
      attribute vec3 aStart;
      attribute vec3 aEnd;
      attribute vec3 aColor;
      attribute vec4 aInfo;
      uniform float uHalf;
      varying vec3 vColor;
      varying float vAcross;
      varying float vAlong;
      varying float vLen;
      varying vec4 vInfo;
      void main() {
        vColor = aColor;
        vAcross = position.y;
        vInfo = aInfo;
        vLen = distance(aStart, aEnd);
        float pad = uHalf * 0.3;
        vAlong = mix(-pad, vLen + pad, position.x);
        vec3 axis = (aEnd - aStart) / max(vLen, 0.0001);
        vec3 p = aStart + axis * vAlong;
        #ifdef FLAT
          p.y = 0.3;
          vec3 side = normalize(cross(axis, vec3(0.0, 1.0, 0.0)));
        #else
          vec3 side = normalize(cross(axis, cameraPosition - p));
        #endif
        p += side * position.y * uHalf;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAcross;
      varying float vAlong;
      varying float vLen;
      varying vec4 vInfo; // path distance, power, phase, open end
      uniform float uTime;
      uniform float uReveal;
      uniform float uHalf;
      ${NOISE}
      void main() {
        float path = vInfo.x + vAlong;
        #ifdef FLAT
          float cap = 0.3;
        #else
          float cap = 0.09;
        #endif
        float ends = smoothstep(-cap, cap * 0.4, vAlong) * smoothstep(vLen + cap, vLen - cap * 0.4, vAlong);
        float fade = vInfo.w > 0.5 ? 1.0 - smoothstep(0.25, 1.0, vAlong / vLen) : 1.0;
        float shown = smoothstep(uReveal, uReveal - 0.8, path);
        float a2 = vAcross * vAcross;
        float tinted = 1.0 - min(vColor.r, min(vColor.g, vColor.b));
        // White light spills as violet dusk; warm white at low strength would turn khaki on the dark grass.
        vec3 dusk = mix(vec3(0.62, 0.44, 1.0), vColor, smoothstep(0.35, 0.8, tinted));
        #ifdef FLAT
          float glow = exp(-a2 * 4.5) - exp(-4.5);
          gl_FragColor = vec4(dusk * glow * ends * fade * shown * vInfo.y * 0.13, 1.0);
        #else
          // Outer rays of the bundle stay soft so three strands read as one beam.
          float core = exp(-a2 * 720.0) * (abs(vInfo.z) < 0.5 ? 1.0 : 0.08);
          float inner = exp(-a2 * 64.0);
          float halo = max(exp(-a2 * 5.0) - exp(-5.0), 0.0);
          // Moonlit dust hanging around the beam, drifting slower than the light inside it.
          halo *= 0.65 + 0.7 * vnoise(vec2(path * 1.6 - uTime * 0.5, vAcross * 2.2 + uTime * 0.2));
          float pulse = pow(0.5 + 0.5 * sin(path * 3.4 - uTime * 7.5), 6.0);
          float shimmer = 0.78 + 0.44 * vnoise(vec2(path * 5.0 - uTime * 6.0, vInfo.z * 9.0 + vAcross * 3.0));
          vec3 hot = mix(vColor, vec3(1.0), 0.6 - 0.5 * tinted);
          vec3 col = hot * core * (2.3 + pulse * 1.5) * (1.0 - 0.5 * tinted) + vColor * inner * (0.5 + pulse * 0.42) * shimmer + dusk * halo * 0.17;
          float front = smoothstep(1.2, 0.0, abs(uReveal - 0.8 - path));
          gl_FragColor = vec4(col * ends * fade * (shown + front * shown) * vInfo.y * (1.0 - 0.3 * tinted), 1.0);
        #endif
      }`,
  });
}

// ---------------------------------------------------------------- particles

export function createFireflyMaterial(u: GroveUniforms, map: THREE.Texture, pixelScale: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: u.uTime, uMap: { value: map }, uScale: pixelScale },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uScale;
      varying float vGlow;
      varying float vWarm;
      void main() {
        float t = uTime * (0.25 + aSeed.w * 0.35) + aSeed.z * 50.0;
        vec3 p = position + vec3(sin(t) + sin(t * 2.3) * 0.4, sin(t * 1.4) * 0.35, cos(t * 0.9) + cos(t * 1.9) * 0.4) * 0.8;
        vGlow = pow(0.5 + 0.5 * sin(uTime * (1.2 + aSeed.w * 2.0) + aSeed.z * 80.0), 2.0) * 0.9 + 0.12;
        vWarm = aSeed.w;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_PointSize = (0.13 + aSeed.x * 0.12) * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vGlow;
      varying float vWarm;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a;
        vec3 c = mix(vec3(1.0, 0.5, 0.1), vec3(1.0, 0.72, 0.28), vWarm);
        gl_FragColor = vec4(c * a * a * vGlow * 1.5, 1.0);
      }`,
  });
}

/** Sparks thrown from each bounce, refraction and focus. Position comes from `aHit`; motion from the seed. */
export function createSparkMaterial(u: GroveUniforms, map: THREE.Texture, pixelScale: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: u.uTime, uReveal: u.uReveal, uMap: { value: map }, uScale: pixelScale },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uScale;
      varying vec3 vColor;
      varying float vA;
      void main() {
        bool still = aSeed.w > 1.5;
        float life = fract(uTime * (0.6 + aSeed.z * 0.8) + aSeed.x);
        float ang = aSeed.x * 6.283 + floor(uTime * (0.6 + aSeed.z * 0.8) + aSeed.x) * 2.4;
        vec3 dir = vec3(cos(ang), 0.35 + aSeed.y * 1.3, sin(ang));
        vec3 p = still ? position : position + dir * life * 0.55 - vec3(0.0, life * life * 0.4, 0.0);
        vA = still ? 0.62 + 0.1 * sin(uTime * 9.0 + aSeed.x * 40.0) : (1.0 - life) * 1.3;
        vColor = aColor;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_PointSize = (still ? 0.62 : 0.1 * (1.0 - life * 0.6)) * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec3 vColor;
      varying float vA;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a;
        gl_FragColor = vec4((vColor + 0.06) * a * a * vA, 1.0);
      }`,
  });
}

// ---------------------------------------------------------------- final grade

/** Miniature-lens blur outside the focus band, a violet lift in the shadows and a soft vignette. Runs in linear HDR. */
export const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uFocus: { value: 0.46 },
    uBand: { value: 0.24 },
    uBlur: { value: 5 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uTexel;
    uniform float uFocus;
    uniform float uBand;
    uniform float uBlur;
    varying vec2 vUv;
    void main() {
      float away = max(abs(vUv.y - uFocus) - uBand, 0.0) / (0.5 - uBand * 0.5);
      float radius = uBlur * smoothstep(0.0, 1.0, away);
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      if (radius > 0.25) {
        vec3 sum = min(col, vec3(4.0));
        float total = 1.0;
        for (int i = 1; i <= 16; i++) {
          float fi = float(i);
          float a = fi * 2.399963;
          vec2 o = vec2(cos(a), sin(a)) * sqrt(fi / 16.0) * radius;
          sum += min(texture2D(tDiffuse, vUv + o * uTexel).rgb, vec3(4.0));
          total += 1.0;
        }
        col = sum / total;
      }
      vec2 q = vUv - 0.5;
      float vig = 1.0 - smoothstep(0.32, 0.86, length(q * vec2(1.0, 0.9)));
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.08);
      col += vec3(0.010, 0.002, 0.026) * (1.0 - smoothstep(0.0, 0.25, luma));
      col *= mix(0.42, 1.0, vig);
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};
