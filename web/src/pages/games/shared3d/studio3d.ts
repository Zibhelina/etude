// Shared Three.js r188 WebGL2 Studio Pipeline for Etude 3D Living-World Games.
// Provides ACES Filmic tone mapping, HDR UnrealBloomPass, procedural PMREM IBL,
// painterly procedural CanvasTextures, Web Audio synthesis helpers, and strict GPU disposal.

import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

export interface StudioBloomOptions {
  strength?: number;
  radius?: number;
  threshold?: number;
}

export interface StudioContext {
  renderer: THREE.WebGLRenderer;
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  /** True when WebGL runs on a CPU rasterizer (SwiftShader / llvmpipe / software fallback). */
  software: boolean;
  maxPixelRatio: number;
  resize: (width: number, height: number) => void;
  dispose: (scene: THREE.Scene) => void;
}

const SOFTWARE_RENDERER_RE = /swiftshader|llvmpipe|softpipe|mesa offscreen|basic render driver|software/i;

/** Detect CPU/software WebGL renderers so 3D scenes degrade gracefully instead of stalling the main thread. */
export function isSoftwareWebGLRenderer(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String((dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "") || gl.getParameter(gl.RENDERER) || "");
    return SOFTWARE_RENDERER_RE.test(name);
  } catch {
    // WebGL context may already be lost or restrict renderer strings.
    return false;
  }
}

/** True when `?capture=hero` is set so automated hero capsule shots show the pure 3D world with zero HUD. */
export function isHeroCaptureMode(): boolean {
  try {
    return new URLSearchParams(window.location.search).get("capture") === "hero";
  } catch {
    return false;
  }
}

/** Create a high-craft WebGL2 renderer + HDR ACES Filmic + UnrealBloomPass composer. */
export function createStudioPipeline(
  canvas: HTMLCanvasElement,
  scene: THREE.Scene,
  camera: THREE.Camera,
  opts: {
    width: number;
    height: number;
    exposure?: number;
    shadows?: boolean;
    bloom?: StudioBloomOptions;
    /** Device pixel ratio ceiling, 2 by default. Software rasterizers always stay at 0.5. */
    maxPixelRatio?: number;
    /** Share of the drawing buffer's resolution the bloom works at, in (0, 1]. */
    bloomResolutionScale?: number;
  },
): StudioContext {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
    alpha: false,
    preserveDrawingBuffer: false,
  });

  const software = !isHeroCaptureMode() && isSoftwareWebGLRenderer(renderer);
  const maxPixelRatio = software ? 0.5 : (opts.maxPixelRatio ?? 2);
  const bloomScale = Math.min(1, Math.max(0.05, opts.bloomResolutionScale ?? 1));
  const dpr = Math.min(window.devicePixelRatio || 1, maxPixelRatio);
  renderer.setPixelRatio(dpr);
  renderer.setSize(Math.max(1, opts.width), Math.max(1, opts.height), false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = opts.exposure ?? 1.12;

  if (!software && opts.shadows !== false) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  const renderTarget = new THREE.WebGLRenderTarget(
    Math.max(1, Math.floor(opts.width * dpr)),
    Math.max(1, Math.floor(opts.height * dpr)),
    {
      type: software ? THREE.UnsignedByteType : THREE.HalfFloatType,
      samples: software ? 0 : 4,
    },
  );

  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(dpr);
  composer.setSize(Math.max(1, opts.width), Math.max(1, opts.height));

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, opts.width * bloomScale), Math.max(1, opts.height * bloomScale)),
    opts.bloom?.strength ?? 0.62,
    opts.bloom?.radius ?? 0.55,
    opts.bloom?.threshold ?? 0.72,
  );
  if (software) bloomPass.enabled = false;
  composer.addPass(bloomPass);

  // The composer sizes every pass to the full drawing buffer, so a reduced bloom is set again after it.
  const scaleBloom = (w: number, h: number, ratio: number) => {
    if (bloomScale < 1) bloomPass.setSize(Math.max(2, w * ratio * bloomScale), Math.max(2, h * ratio * bloomScale));
  };
  scaleBloom(opts.width, opts.height, dpr);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const resize = (w: number, h: number) => {
    const safeW = Math.max(1, Math.floor(w));
    const safeH = Math.max(1, Math.floor(h));
    const nextDpr = Math.min(window.devicePixelRatio || 1, maxPixelRatio);
    renderer.setPixelRatio(nextDpr);
    renderer.setSize(safeW, safeH, false);
    composer.setPixelRatio(nextDpr);
    composer.setSize(safeW, safeH);
    bloomPass.resolution.set(safeW * bloomScale, safeH * bloomScale);
    scaleBloom(safeW, safeH, nextDpr);
  };

  const dispose = (targetScene: THREE.Scene) => {
    targetScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line) {
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          for (const val of Object.values(m)) {
            if (val instanceof THREE.Texture) val.dispose();
          }
          m.dispose();
        }
      }
    });
    if (targetScene.environment instanceof THREE.Texture) {
      targetScene.environment.dispose();
    }
    outputPass.dispose();
    renderPass.dispose();
    bloomPass.dispose();
    renderTarget.dispose();
    composer.dispose();
    renderer.dispose();
  };

  return { renderer, composer, bloomPass, software, maxPixelRatio, resize, dispose };
}

/** Generate a stylized equirectangular gradient IBL environment texture via PMREMGenerator. */
export function createStylizedEnvMap(
  renderer: THREE.WebGLRenderer,
  stops: { zenith: string; horizon: string; nadir: string; sunColor?: string; sunDir?: [number, number] },
): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, c.height);
    grad.addColorStop(0, stops.zenith);
    grad.addColorStop(0.52, stops.horizon);
    grad.addColorStop(1, stops.nadir);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, c.width, c.height);

    if (stops.sunColor) {
      const sx = (stops.sunDir?.[0] ?? 0.65) * c.width;
      const sy = (stops.sunDir?.[1] ?? 0.32) * c.height;
      const sunGrad = ctx.createRadialGradient(sx, sy, 2, sx, sy, 44);
      sunGrad.addColorStop(0, stops.sunColor);
      sunGrad.addColorStop(0.4, stops.sunColor + "88");
      sunGrad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, c.width, c.height);
    }
  }

  const equirect = new THREE.CanvasTexture(c);
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(equirect);
  equirect.dispose();
  pmrem.dispose();
  return envRT.texture;
}

/** Soft radial glow texture for fireflies, spores, sparkles, and volumetric dust. */
export function createGlowParticleTexture(size = 128): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  if (ctx) {
    const half = size / 2;
    const g = ctx.createRadialGradient(half, half, 0, half, half, half);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.24, "rgba(255,255,255,0.85)");
    g.addColorStop(0.55, "rgba(255,255,255,0.22)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Deterministic seeded PRNG (Mulberry32) so worlds & procedural art look rich and reproducible. */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Painterly mottled surface texture (for stylized grass ground, stone cobbles, coral, or limestone). */
export function createPainterlySurfaceTexture(opts: {
  base: string;
  accentA: string;
  accentB: string;
  size?: number;
  seed?: number;
  strokes?: number;
  repeat?: number;
}): THREE.CanvasTexture {
  const size = opts.size ?? 512;
  const rng = createSeededRng(opts.seed ?? 1337);
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.fillStyle = opts.base;
    ctx.fillRect(0, 0, size, size);

    const strokes = opts.strokes ?? 420;
    for (let i = 0; i < strokes; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const rx = 8 + rng() * 34;
      const ry = 4 + rng() * 14;
      const rot = rng() * Math.PI;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = 0.08 + rng() * 0.16;
      ctx.fillStyle = rng() > 0.5 ? opts.accentA : opts.accentB;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  const rep = opts.repeat ?? 1;
  tex.repeat.set(rep, rep);
  return tex;
}

/** Save/load lightweight per-game progress in localStorage cleanly. */
export function loadGameProgress<T>(key: string, fallback: T): T {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    return fallback;
  }
}

export function saveGameProgress<T>(key: string, value: T): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore storage quota / private mode */
  }
}
