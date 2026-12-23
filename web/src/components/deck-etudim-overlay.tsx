// Art-directed Etudim mathematical & subject plates for full-size mobile deck covers
// (Home S1 carousel & Deck Detail H1/H2 heroes).
//
// Coordinates every painting with its vector diagram via:
//  1. Curated Editorial Art Profiles for bundled editorial-* paintings, AND
//  2. A fast, cached 48x64 offscreen-canvas analyzer (simulating exact object-fit: cover crop)
//     for arbitrary user-uploaded covers — locating the calmest negative-space expanse,
//     selecting light-vs-dark ink polarity, extracting a restrained studio palette directly from
//     the artwork, and protecting local mixed-horizon labels without crude black drop-shadows.
import { useEffect, useRef, type RefObject } from "react";
import {
  getEditorialArtProfile,
  supportsEtudimOverlay,
  type EditorialArtProfile,
  type RgbTriplet,
} from "@/lib/deck-skins";
import { prefersReducedMotion } from "@/lib/reduce-motion";
import { cn } from "@/lib/utils";

export const ETUDIM_SCENES = [
  "linalg-svd",
  "linalg-eigen",
  "algo-dijkstra",
  "network-wave",
  "em-dipole",
  "music-overtone",
  "music-fifths",
  "chem-orbital",
  "bio-branching",
  "geo-geodesic",
  "chess-tactics",
  "signal-morse",
  "lang-script",
  "oru-golden",
] as const;

export type EtudimScene = (typeof ETUDIM_SCENES)[number];
export type EtudimOverlayVariant = "card" | "hero-bleed" | "hero-card";

export interface CoverScrimMetrics {
  scrimRgb: RgbTriplet;
  topBoost: number;
  botBoost: number;
  polarity: "light" | "dark";
}

const SCENE_RULES: readonly { scene: EtudimScene; pattern: RegExp }[] = [
  { scene: "linalg-svd", pattern: /\b(linear|algebra|matrix|matrices|svd|tensor|graphics|vision|geometry|math|mathematics|361)\b/i },
  { scene: "linalg-eigen", pattern: /\b(eigen|calc|calculus|stat|stats|statistics|prob|probability|vector|diff|differential|integral)\b/i },
  { scene: "algo-dijkstra", pattern: /\b(algo|algorithm|algorithms|graph|graphs|tree|trees|sort|sorting|struct|structures|cs|307)\b/i },
  { scene: "network-wave", pattern: /\b(network|networking|networks|http|https|tcp|udp|dns|socket|sockets|web|protocol|routing|371)\b/i },
  { scene: "music-fifths", pattern: /\b(hero|fifth|fifths|scale|scales|theory|rhythm|tempo|melody|guitar|violin|interval)\b/i },
  { scene: "music-overtone", pattern: /\b(piano|music|chord|chords|harmony|audio|acoustic|sound)\b/i },
  { scene: "em-dipole", pattern: /\b(physics|electro|electromagnetism|magnet|magnetism|circuit|circuits|eng|engineering|optic|optics|quantum|mechanics)\b/i },
  { scene: "chem-orbital", pattern: /\b(chem|chemistry|molec|molecule|molecules|atom|atomic|organic|periodic|element|elements)\b/i },
  { scene: "bio-branching", pattern: /\b(anatomy|bio|biology|med|medicine|neuro|physiology|organ|organs|muscle|muscles|bone|bones|heart|botany|cell|cells)\b/i },
  { scene: "geo-geodesic", pattern: /\b(geo|geography|world|countr\w*|capital\w*|map|maps|earth|history|icbc|road|drive|driving|flag|flags)\b/i },
  { scene: "chess-tactics", pattern: /\b(chess|tactic|tactics|strategy|opening|endgame|game|games)\b/i },
  { scene: "signal-morse", pattern: /\b(morse|binary|bit|bits|flippy|code|coding|signal|signals|logic)\b/i },
  { scene: "lang-script", pattern: /\b(vocab|vocabulary|german|english|ingl[eê]s|hanzi|kanji|chinese|japanese|spanish|french|korean|portuguese|language|languages|conversa|hsk)\b/i },
  { scene: "oru-golden", pattern: /\b(notes|showcase|etude|origami|design|art|architecture)\b/i },
  { scene: "linalg-svd", pattern: /\buniversity\b/i },
];

const SCENE_FORMULA: Record<EtudimScene, string> = {
  "linalg-svd": "A = U Σ Vᵀ",
  "linalg-eigen": "A v = λ v",
  "algo-dijkstra": "d(s, t) = min Σ w(e)",
  "network-wave": "RTT = 2 d / c",
  "em-dipole": "∇ · E = ρ / ε₀",
  "music-overtone": "fₙ = (n / 2L) √(T / μ)",
  "music-fifths": "fₖ = f₀ · (3 / 2)ᵏ",
  "chem-orbital": "Ĥ ψ = E ψ",
  "bio-branching": "r₀³ = r₁³ + r₂³",
  "geo-geodesic": "cos θ = u · v",
  "chess-tactics": "Δr² + Δc² = 5",
  "signal-morse": "H(X) = −Σ p log₂ p",
  "lang-script": "f(r) ∝ 1 / r",
  "oru-golden": "φ = (1 + √5) / 2",
};

/** Deterministic 32-bit FNV-1a hash for stable subject-scene fallback on arbitrary deck names. */
function fnv1a(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Picks one of 14 curated Etudim mathematical/subject plates, checking the leaf deck name first
 *  so subdecks like "University::Algorithms" match their own discipline before ancestor context. */
export function pickEtudimScene(deckName: string): EtudimScene {
  const parts = deckName.split("::");
  const leaf = (parts[parts.length - 1] ?? deckName).replace(/[_/-]+/g, " ").trim();
  for (const rule of SCENE_RULES) {
    if (rule.pattern.test(leaf)) return rule.scene;
  }
  const full = deckName.replace(/::|[_/-]+/g, " ").trim();
  for (const rule of SCENE_RULES) {
    if (rule.pattern.test(full)) return rule.scene;
  }
  return ETUDIM_SCENES[fnv1a(full.toLowerCase()) % ETUDIM_SCENES.length];
}

// ============================================================================
// Color & Image-Analysis Engine (48x64 cached offscreen canvas, <1.5ms/image)
// ============================================================================

const GW = 48;
const GH = 64;

interface CoverAnalysis {
  cx: number;
  cy: number;
  scale: number;
  perspectiveY: number;
  tilt: number;
  polarity: "light" | "dark";
  zoneLuma: number;
  zoneMaxLuma: number;
  zoneStd: number;
  primaryRgb: RgbTriplet;
  accentRgb: RgbTriplet;
  secondaryRgb: RgbTriplet;
  haloRgb: RgbTriplet;
  haloAlpha: number;
  scrimRgb: RgbTriplet;
  topLuma: number;
  botLuma: number;
  /** Per-cell perceptual luminance map (GW x GH) for per-label/node mixed-horizon protection. */
  lumaGrid: Float32Array | null;
}

interface EtudimPalette {
  polarity: "light" | "dark";
  primary: (a: number) => string;
  hairline: (a: number) => string;
  accent: (a: number) => string;
  secondary: (a: number) => string;
  darkInk: (a: number) => string;
  lightInk: (a: number) => string;
  haloRgb: RgbTriplet;
  haloAlpha: number;
  scrimRgb: RgbTriplet;
  lumaAt: (nx: number, ny: number) => number;
}

interface PlateFrame {
  cx: number;
  cy: number;
  unit: number;
  rx: number;
  ry: number;
  perspectiveY: number;
  tilt: number;
}

const ANALYSIS_CACHE = new Map<string, CoverAnalysis>();
const MAX_CACHE = 96;
let sharedSampleCanvas: HTMLCanvasElement | null = null;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function rgba(rgb: RgbTriplet, a: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamp(a, 0, 1).toFixed(3)})`;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) * 0.5;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  else if (max === gn) h = ((bn - rn) / d + 2) * 60;
  else h = ((rn - gn) / d + 4) * 60;
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): RgbTriplet {
  const hn = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = l - c * 0.5;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hn < 60) [r, g, b] = [c, x, 0];
  else if (hn < 120) [r, g, b] = [x, c, 0];
  else if (hn < 180) [r, g, b] = [0, c, x];
  else if (hn < 240) [r, g, b] = [0, x, c];
  else if (hn < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

function hueDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function analysisFromProfile(
  profile: EditorialArtProfile,
  variant: EtudimOverlayVariant,
  lumaGrid: Float32Array | null = null,
): CoverAnalysis {
  const cy = variant === "hero-bleed" && profile.heroCy !== undefined ? profile.heroCy : profile.cy;
  const zoneLuma = profile.polarity === "dark" ? 0.68 : 0.34;
  return {
    cx: profile.cx,
    cy,
    scale: variant === "hero-bleed" ? Math.min(profile.scale, 0.82) : profile.scale,
    perspectiveY: profile.perspectiveY ?? 1,
    tilt: profile.tilt ?? 0,
    polarity: profile.polarity,
    zoneLuma,
    zoneMaxLuma: profile.polarity === "dark" ? 0.82 : 0.50,
    zoneStd: 0.06,
    primaryRgb: profile.primaryRgb,
    accentRgb: profile.accentRgb,
    secondaryRgb: profile.secondaryRgb,
    haloRgb: profile.haloRgb,
    haloAlpha: profile.haloAlpha,
    scrimRgb: profile.scrimRgb,
    topLuma: profile.topLuma,
    botLuma: profile.botLuma,
    lumaGrid,
  };
}

function fallbackAnalysis(variant: EtudimOverlayVariant): CoverAnalysis {
  return {
    cx: 0.5,
    cy: variant === "hero-bleed" ? 0.49 : 0.51,
    scale: variant === "hero-bleed" ? 0.78 : 0.84,
    perspectiveY: 1,
    tilt: 0,
    polarity: "light",
    zoneLuma: 0.36,
    zoneMaxLuma: 0.52,
    zoneStd: 0.08,
    primaryRgb: [252, 248, 240],
    accentRgb: [246, 214, 162],
    secondaryRgb: [192, 224, 246],
    haloRgb: [16, 24, 38],
    haloAlpha: 0.16,
    scrimRgb: [14, 20, 32],
    topLuma: 0.52,
    botLuma: 0.44,
    lumaGrid: null,
  };
}

function getSampleCanvas(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (!sharedSampleCanvas) {
    sharedSampleCanvas = document.createElement("canvas");
    sharedSampleCanvas.width = GW;
    sharedSampleCanvas.height = GH;
  }
  return sharedSampleCanvas;
}

interface ImgFraming {
  zoom: number;
  txFrac: number;
  tyFrac: number;
}

const IDENTITY_FRAMING: ImgFraming = { zoom: 1, txFrac: 0, tyFrac: 0 };

/** Downsamples a loaded image with exact object-fit: cover + optional subtle framing pan, and computes
 *  calm negative-space placement, ink polarity, studio palette, and per-pixel luminance map. */
function analyzeCoverImage(
  img: HTMLImageElement,
  srcKey: string,
  targetAspect: number,
  objectPosY: number,
  variant: EtudimOverlayVariant,
  topFloorNorm: number,
  profile?: EditorialArtProfile,
  framing: ImgFraming = IDENTITY_FRAMING,
): CoverAnalysis {
  const arBucket = Math.round(targetAspect * 20);
  const posBucket = Math.round(objectPosY * 100);
  const floorBucket = Math.round(topFloorNorm * 100);
  const frameBucket = `${Math.round(framing.zoom * 100)}_${Math.round(framing.txFrac * 100)}_${Math.round(framing.tyFrac * 100)}`;
  const cacheKey = `${srcKey}|${variant}|${arBucket}|${posBucket}|${floorBucket}|${frameBucket}|${profile ? "p" : "a"}`;
  const hit = ANALYSIS_CACHE.get(cacheKey);
  if (hit) return hit;

  const sampleCanvas = getSampleCanvas();
  const sctx = sampleCanvas?.getContext("2d", { willReadFrequently: true });
  if (!sampleCanvas || !sctx || !img.naturalWidth || !img.naturalHeight) {
    return profile ? analysisFromProfile(profile, variant) : fallbackAnalysis(variant);
  }

  let data: Uint8ClampedArray;
  try {
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const imgAR = iw / ih;
    let sx = 0;
    let sy = 0;
    let sw = iw;
    let sh = ih;
    if (imgAR > targetAspect) {
      sw = ih * targetAspect;
      sx = (iw - sw) * 0.5;
    } else {
      sh = iw / targetAspect;
      sy = (ih - sh) * objectPosY;
    }
    // Account for CSS transform: scale(zoom) translate(txFrac, tyFrac) so sampled pixels match screen 1:1.
    if (framing.zoom > 1.001) {
      const zSw = sw / framing.zoom;
      const zSh = sh / framing.zoom;
      sx += (sw - zSw) * 0.5 - framing.txFrac * sw;
      sy += (sh - zSh) * 0.5 - framing.tyFrac * sh;
      sx = clamp(sx, 0, Math.max(0, iw - zSw));
      sy = clamp(sy, 0, Math.max(0, ih - zSh));
      sw = zSw;
      sh = zSh;
    }
    sctx.clearRect(0, 0, GW, GH);
    sctx.drawImage(img, sx, sy, sw, sh, 0, 0, GW, GH);
    data = sctx.getImageData(0, 0, GW, GH).data;
  } catch {
    return profile ? analysisFromProfile(profile, variant) : fallbackAnalysis(variant);
  }

  const total = GW * GH;
  const luma = new Float32Array(total);
  const edge = new Float32Array(total);
  const localContrast = new Float32Array(total);

  for (let i = 0; i < total; i++) {
    const o = i * 4;
    luma[i] = (0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2]) / 255;
  }

  // Combined Sobel luminance + RGB color edge magnitude to detect cabins, cars, cranes, trains, foam.
  for (let y = 1; y < GH - 1; y++) {
    for (let x = 1; x < GW - 1; x++) {
      const idx = y * GW + x;
      const gx =
        -luma[idx - GW - 1] + luma[idx - GW + 1] -
        2 * luma[idx - 1] + 2 * luma[idx + 1] -
        luma[idx + GW - 1] + luma[idx + GW + 1];
      const gy =
        -luma[idx - GW - 1] - 2 * luma[idx - GW] - luma[idx - GW + 1] +
        luma[idx + GW - 1] + 2 * luma[idx + GW] + luma[idx + GW + 1];
      const sobel = Math.hypot(gx, gy) * 0.36;

      const oL = (idx - 1) * 4;
      const oR = (idx + 1) * 4;
      const oU = (idx - GW) * 4;
      const oD = (idx + GW) * 4;
      const rgbGrad =
        (Math.abs(data[oR] - data[oL]) +
          Math.abs(data[oR + 1] - data[oL + 1]) +
          Math.abs(data[oR + 2] - data[oL + 2]) +
          Math.abs(data[oD] - data[oU]) +
          Math.abs(data[oD + 1] - data[oU + 1]) +
          Math.abs(data[oD + 2] - data[oU + 2])) /
        (255 * 3.6);
      edge[idx] = Math.min(1, Math.max(sobel, rgbGrad));
    }
  }

  // 5x5 luminance + chromatic local-contrast field catches BOTH brightness landmarks (white car,
  // glowing moon, airplane, white cranes) AND isoluminant chromatic landmarks (red winter tree twigs
  // on cobalt sky, dark catenary power lines against blue sea).
  for (let y = 2; y < GH - 2; y++) {
    for (let x = 2; x < GW - 2; x++) {
      const idx = y * GW + x;
      const c = luma[idx];
      const oC = idx * 4;
      const rC = data[oC];
      const gC = data[oC + 1];
      const bC = data[oC + 2];
      let maxDiff = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const row = (y + dy) * GW;
        for (let dx = -2; dx <= 2; dx++) {
          const nIdx = row + x + dx;
          const lDiff = Math.abs(luma[nIdx] - c);
          const oN = nIdx * 4;
          const rgbDiff =
            (Math.abs(data[oN] - rC) + Math.abs(data[oN + 1] - gC) + Math.abs(data[oN + 2] - bC)) /
            (255 * 2.15);
          const d = Math.max(lDiff, rgbDiff);
          if (d > maxDiff) maxDiff = d;
        }
      }
      localContrast[idx] = Math.min(1, maxDiff);
    }
  }

  // Measure real top/bottom band brightness for protective typography scrim coordination.
  const measureBandLuma = (y0: number, y1: number, x0: number, x1: number, pct = 0.85, meanW = 0.5): number => {
    const vals: number[] = [];
    const iy0 = clamp(Math.floor(y0 * GH), 0, GH - 1);
    const iy1 = clamp(Math.ceil(y1 * GH), iy0 + 1, GH);
    const ix0 = clamp(Math.floor(x0 * GW), 0, GW - 1);
    const ix1 = clamp(Math.ceil(x1 * GW), ix0 + 1, GW);
    for (let y = iy0; y < iy1; y++) {
      for (let x = ix0; x < ix1; x++) vals.push(luma[y * GW + x]);
    }
    if (!vals.length) return 0.45;
    vals.sort((a, b) => a - b);
    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    const pHi = vals[Math.min(vals.length - 1, Math.floor(vals.length * pct))];
    return mean * meanW + pHi * (1 - meanW);
  };

  const realTopLuma = measureBandLuma(0.03, 0.27, 0.05, 0.86, 0.85, 0.50);
  // Protect both the full bottom strip and specifically narrow bright streaks (footpath, foam, hydrangeas)
  // behind the bottom-left formula and due count using p94.
  const realBotLuma = Math.max(
    measureBandLuma(0.79, 0.96, 0.04, 0.94, 0.88, 0.45),
    measureBandLuma(0.80, 0.95, 0.03, 0.52, 0.94, 0.35),
  );

  // If this is a curated editorial skin, use its handcrafted art-direction profile enriched
  // with live lumaGrid + real zone/top/bottom luminance readings.
  if (profile) {
    const out = analysisFromProfile(profile, variant, luma);
    const ix0 = clamp(Math.floor((out.cx - 0.24) * GW), 0, GW - 1);
    const ix1 = clamp(Math.ceil((out.cx + 0.24) * GW), ix0 + 1, GW);
    const iy0 = clamp(Math.floor((out.cy - 0.13) * GH), 0, GH - 1);
    const iy1 = clamp(Math.ceil((out.cy + 0.13) * GH), iy0 + 1, GH);
    let zSum = 0;
    let zMax = 0;
    let zN = 0;
    for (let y = iy0; y < iy1; y++) {
      for (let x = ix0; x < ix1; x++) {
        const lv = luma[y * GW + x];
        zSum += lv;
        if (lv > zMax) zMax = lv;
        zN++;
      }
    }
    if (zN) {
      out.zoneLuma = zSum / zN;
      out.zoneMaxLuma = zMax;
    }
    out.topLuma = Math.max(profile.topLuma, realTopLuma);
    out.botLuma = Math.max(profile.botLuma, realBotLuma);
    if (ANALYSIS_CACHE.size >= MAX_CACHE) ANALYSIS_CACHE.clear();
    ANALYSIS_CACHE.set(cacheKey, out);
    return out;
  }

  // Multi-scale negative-space search strictly within actual title-to-footer safe bounds
  // using a padded superellipse (|dx|^4 + |dy|^4 <= 1.35) so rectangular grid corners, Bézier
  // control handles, and outer labels stay completely clear of adjacent landmarks.
  const safeTop = clamp(topFloorNorm, variant === "hero-bleed" ? 0.34 : 0.205, 0.40);
  const safeBot = variant === "hero-bleed" ? 0.725 : variant === "hero-card" ? 0.85 : 0.795;
  const candidateScales = variant === "hero-bleed" ? [0.62, 0.70, 0.76] : [0.64, 0.72, 0.82];

  let bestCost = Infinity;
  let bestCx = 0.5;
  let bestCy = (safeTop + safeBot) * 0.5;
  let bestScale = candidateScales[1];
  let bestMeanL = 0.42;
  let bestMaxL = 0.56;
  let bestStdL = 0.08;
  let bestZoneH = 215;

  for (const candScale of candidateScales) {
    // Generous padded bounding footprint covering grid corners, tangent handles, and labels.
    const winRx = clamp(candScale * 0.345, 0.19, 0.34);
    const winRy = clamp(candScale * 0.165, 0.095, 0.165);
    const cyMin = safeTop + winRy * 0.88;
    const cyMax = safeBot - winRy * 0.88;
    const cxMin = Math.max(0.30, 0.07 + winRx * 0.86);
    const cxMax = Math.min(0.70, 0.93 - winRx * 0.86);
    if (cyMax < cyMin || cxMax < cxMin) continue;

    for (let cy = cyMin; cy <= cyMax + 0.001; cy += 0.022) {
      for (let cx = cxMin; cx <= cxMax + 0.001; cx += 0.030) {
        let sumL = 0;
        let sumL2 = 0;
        let sumE = 0;
        let busy = 0;
        let spikeE = 0;
        let maxE = 0;
        let maxLC = 0;
        let highLC = 0;
        let maxL = 0;
        let minL = 1;
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let count = 0;

        const x0 = clamp(Math.floor((cx - winRx) * GW), 1, GW - 2);
        const x1 = clamp(Math.ceil((cx + winRx) * GW), 1, GW - 2);
        const y0 = clamp(Math.floor((cy - winRy) * GH), 1, GH - 2);
        const y1 = clamp(Math.ceil((cy + winRy) * GH), 1, GH - 2);

        for (let y = y0; y <= y1; y++) {
          const dy = (y / GH - cy) / winRy;
          const dy4 = dy * dy * dy * dy;
          for (let x = x0; x <= x1; x++) {
            const dx = (x / GW - cx) / winRx;
            const dx4 = dx * dx * dx * dx;
            if (dx4 + dy4 > 1.35) continue;
            const idx = y * GW + x;
            const lv = luma[idx];
            const ev = edge[idx];
            const lc = localContrast[idx];
            sumL += lv;
            sumL2 += lv * lv;
            sumE += ev;
            if (ev > 0.17) busy++;
            if (ev > 0.28) spikeE++;
            if (ev > maxE) maxE = ev;
            if (lc > maxLC) maxLC = lc;
            if (lc > 0.22) highLC++;
            if (lv > maxL) maxL = lv;
            if (lv < minL) minL = lv;
            const o = idx * 4;
            sumR += data[o];
            sumG += data[o + 1];
            sumB += data[o + 2];
            count++;
          }
        }

        if (!count) continue;
        const meanL = sumL / count;
        const stdL = Math.sqrt(Math.max(0, sumL2 / count - meanL * meanL));
        const meanE = sumE / count;
        const busyFrac = busy / count;
        const spikeFrac = spikeE / count;
        const highLCFrac = highLC / count;
        const rangeSpan = maxL - minL;

        // Strong localized landmark avoidance: prevents grazing moons, white cars, red twigs,
        // bridge railings, Fuji crater, catenary wires, or cranes.
        const landmarkPenalty =
          Math.max(0, maxLC - 0.21) * 6.0 +
          highLCFrac * 5.2 +
          Math.max(0, maxE - 0.28) * 3.4 +
          spikeFrac * 6.4;

        const midPenalty = Math.max(0, 1 - Math.abs(meanL - 0.53) / 0.11);
        const centerDist = Math.hypot((cx - 0.5) * 0.85, (cy - 0.49) * 0.45);
        const sizeBonus = -candScale * 0.26;
        const cost =
          meanE * 2.6 +
          busyFrac * 2.1 +
          stdL * 2.3 +
          landmarkPenalty +
          Math.max(0, rangeSpan - 0.30) * 1.2 +
          midPenalty * 0.18 +
          centerDist * 0.12 +
          sizeBonus;

        if (cost < bestCost) {
          bestCost = cost;
          bestCx = cx;
          bestCy = cy;
          bestScale = candScale;
          bestMeanL = meanL;
          bestMaxL = maxL;
          bestStdL = stdL;
          const [zh] = rgbToHsl(sumR / count, sumG / count, sumB / count);
          bestZoneH = zh;
        }
      }
    }
  }

  // Extract painting shadow hue (darkest 18% of pixels) & harmonious focal accent hue.
  const sortedL = Array.from(luma).sort((a, b) => a - b);
  const darkCut = sortedL[Math.floor(sortedL.length * 0.18)] ?? 0.25;
  let shR = 0;
  let shG = 0;
  let shB = 0;
  let shN = 0;

  const hueBuckets = new Float32Array(24);
  const satBuckets = new Float32Array(24);
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    if (luma[i] <= darkCut + 0.02) {
      shR += r;
      shG += g;
      shB += b;
      shN++;
    }
    const [h, s, l] = rgbToHsl(r, g, b);
    if (s > 0.18 && l > 0.12 && l < 0.88) {
      const bin = Math.floor(((h + 7.5) % 360) / 15) % 24;
      const distBonus = hueDiff(h, bestZoneH) >= 32 ? 1.55 : 0.72;
      const w = s * s * (1 - Math.abs(l - 0.5) * 1.35) * distBonus;
      hueBuckets[bin] += w;
      satBuckets[bin] += s * w;
    }
  }

  const [shadowH, shadowS] = shN
    ? rgbToHsl(shR / shN, shG / shN, shB / shN)
    : [bestZoneH, 0.25];
  const scrimRgb = hslToRgb(shadowH, clamp(shadowS * 0.75, 0.12, 0.42), 0.10);

  let bestBin = -1;
  let bestWeight = 0;
  for (let b = 0; b < 24; b++) {
    if (hueBuckets[b] > bestWeight) {
      bestWeight = hueBuckets[b];
      bestBin = b;
    }
  }

  const hasChromaAccent = bestBin >= 0 && bestWeight > 6.5;
  const accentH = hasChromaAccent ? bestBin * 15 : 36; // Warm antique brass fallback for monochrome art
  const accentSrcSat = hasChromaAccent ? satBuckets[bestBin] / Math.max(1e-6, hueBuckets[bestBin]) : 0.44;
  const secondaryH = (bestZoneH + (hueDiff(bestZoneH, accentH) > 90 ? 18 : 170)) % 360;

  // Dual-polarity decision: genuinely bright/sunlit/golden expanses use refined deep engraved ink;
  // dark/twilight/mid-deep expanses use luminous parchment hairlines.
  const polarity: "light" | "dark" = bestMeanL >= 0.55 ? "dark" : "light";

  let primaryRgb: RgbTriplet;
  let accentRgb: RgbTriplet;
  let secondaryRgb: RgbTriplet;
  let haloRgb: RgbTriplet;
  let haloAlpha: number;

  if (polarity === "dark") {
    // Deep architectural pigment ink harmonized to the painting's shadow hue (e.g. olive-umber, Prussian navy).
    primaryRgb = hslToRgb(shadowH, clamp(shadowS * 0.78, 0.18, 0.36), 0.13);
    accentRgb = hslToRgb(accentH, clamp(accentSrcSat * 0.92, 0.44, 0.66), 0.32);
    secondaryRgb = hslToRgb(secondaryH, clamp(accentSrcSat * 0.65, 0.28, 0.48), 0.26);
    haloRgb = hslToRgb(bestZoneH, 0.24, 0.92);
    haloAlpha = bestStdL > 0.08 || bestMeanL < 0.66 ? 0.18 : 0.08;
  } else {
    // Luminous warm parchment / sea-pearl ink softly warmed to the painting.
    primaryRgb = hslToRgb(bestZoneH, 0.14, 0.96);
    accentRgb = hslToRgb(accentH, clamp(accentSrcSat * 0.95, 0.48, 0.72), 0.77);
    secondaryRgb = hslToRgb(secondaryH, clamp(accentSrcSat * 0.72, 0.34, 0.56), 0.82);
    haloRgb = hslToRgb(shadowH, clamp(shadowS * 0.8, 0.16, 0.44), 0.12);
    haloAlpha =
      bestMeanL > 0.40 || bestStdL > 0.09
        ? clamp(0.10 + (bestMeanL - 0.30) * 0.35 + bestStdL * 0.35, 0.10, 0.22)
        : 0.06;
  }

  const scale = bestScale;

  const result: CoverAnalysis = {
    cx: bestCx,
    cy: bestCy,
    scale,
    perspectiveY: 1,
    tilt: 0,
    polarity,
    zoneLuma: bestMeanL,
    zoneMaxLuma: bestMaxL,
    zoneStd: bestStdL,
    primaryRgb,
    accentRgb,
    secondaryRgb,
    haloRgb,
    haloAlpha,
    scrimRgb,
    topLuma: realTopLuma,
    botLuma: realBotLuma,
    lumaGrid: luma,
  };

  if (ANALYSIS_CACHE.size >= MAX_CACHE) ANALYSIS_CACHE.clear();
  ANALYSIS_CACHE.set(cacheKey, result);
  return result;
}

function buildPalette(analysis: CoverAnalysis): EtudimPalette {
  const darkBase: RgbTriplet = [
    Math.min(44, analysis.scrimRgb[0] + 10),
    Math.min(54, analysis.scrimRgb[1] + 14),
    Math.min(68, analysis.scrimRgb[2] + 18),
  ];
  const lightBase: RgbTriplet = [252, 249, 243];
  const grid = analysis.lumaGrid;

  const lumaAt = (nx: number, ny: number): number => {
    if (!grid) return analysis.zoneLuma;
    const cx = clamp(Math.round(nx * (GW - 1)), 0, GW - 1);
    const cy = clamp(Math.round(ny * (GH - 1)), 0, GH - 1);
    let sum = 0;
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = cy + dy;
      if (yy < 0 || yy >= GH) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = cx + dx;
        if (xx < 0 || xx >= GW) continue;
        sum += grid[yy * GW + xx];
        n++;
      }
    }
    return n ? sum / n : analysis.zoneLuma;
  };

  return {
    polarity: analysis.polarity,
    primary: (a) => rgba(analysis.primaryRgb, a),
    hairline: (a) => rgba(analysis.primaryRgb, a * (analysis.polarity === "dark" ? 0.85 : 0.92)),
    accent: (a) => rgba(analysis.accentRgb, a),
    secondary: (a) => rgba(analysis.secondaryRgb, a),
    darkInk: (a) => rgba(darkBase, a),
    lightInk: (a) => rgba(lightBase, a),
    haloRgb: analysis.haloRgb,
    haloAlpha: analysis.haloAlpha,
    scrimRgb: analysis.scrimRgb,
    lumaAt,
  };
}

function computeFrame(
  w: number,
  h: number,
  analysis: CoverAnalysis,
  variant: EtudimOverlayVariant,
  topFloorNorm: number,
): PlateFrame {
  const topFloor = h * clamp(topFloorNorm, variant === "hero-bleed" ? 0.34 : 0.20, 0.40);
  const botCeil = variant === "hero-bleed" ? h * 0.725 : variant === "hero-card" ? h * 0.85 : h * 0.79;
  const availH = Math.max(84, botCeil - topFloor);
  const baseUnit = Math.min(w * 0.38, availH * 0.42) * analysis.scale;
  const hh = Math.min(baseUnit * 0.64, availH * 0.44);
  const hw = Math.min(baseUnit * 0.96, w * 0.38);
  const cx = clamp(analysis.cx * w, w * 0.08 + hw, w * 0.92 - hw);
  const cy = clamp(analysis.cy * h, topFloor + hh, botCeil - hh);
  return {
    cx,
    cy,
    unit: baseUnit,
    rx: hw,
    ry: hh,
    perspectiveY: analysis.perspectiveY,
    tilt: analysis.tilt,
  };
}

// ============================================================================
// Museum-Grade Primitives (Optical Hairlines, Slender Arrowheads, Smart Labels)
// ============================================================================

function drawClarityVeil(ctx: CanvasRenderingContext2D, f: PlateFrame, pal: EtudimPalette) {
  if (pal.haloAlpha <= 0.02) return;
  const rad = Math.max(f.rx, f.ry) * 1.48;
  const g = ctx.createRadialGradient(f.cx, f.cy, rad * 0.08, f.cx, f.cy, rad);
  g.addColorStop(0, rgba(pal.haloRgb, pal.haloAlpha));
  g.addColorStop(0.45, rgba(pal.haloRgb, pal.haloAlpha * 0.52));
  g.addColorStop(0.78, rgba(pal.haloRgb, pal.haloAlpha * 0.14));
  g.addColorStop(1, rgba(pal.haloRgb, 0));
  ctx.save();
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(f.cx, f.cy, rad, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function arrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  lineWidth: number,
  head = 6.2,
) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(ang - 0.34), y2 - head * Math.sin(ang - 0.34));
  ctx.lineTo(x2 - head * 0.72 * Math.cos(ang), y2 - head * 0.72 * Math.sin(ang));
  ctx.lineTo(x2 - head * Math.cos(ang + 0.34), y2 - head * Math.sin(ang + 0.34));
  ctx.closePath();
  ctx.fill();
}

function nodeRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rCore: number,
  coreColor: string,
  ringColor?: string,
  rRing?: number,
) {
  if (ringColor && rRing) {
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.arc(x, y, rRing, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = coreColor;
  ctx.beginPath();
  ctx.arc(x, y, rCore, 0, Math.PI * 2);
  ctx.fill();
}

function label(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  pal: EtudimPalette,
  tone: "primary" | "accent" | "secondary" = "primary",
  opts?: { italic?: boolean; size?: number; align?: CanvasTextAlign; alpha?: number },
) {
  const size = opts?.size ?? 11.5;
  const italic = opts?.italic !== false;
  const alpha = opts?.alpha ?? 0.94;
  const localL = pal.lumaAt(x / Math.max(1, w), y / Math.max(1, h));

  // Keep 100% unified ink voice across EVERY label on a plate (never flip one label dark charcoal
  // while its sibling stays cream); instead adapt subtle painting-shadow halo strength to local luminance.
  const fill =
    tone === "accent"
      ? pal.accent(alpha)
      : tone === "secondary"
        ? pal.secondary(alpha)
        : pal.primary(alpha);
  const brightOnLight = pal.polarity === "light" && localL > 0.50;
  const darkOnDark = pal.polarity === "dark" && localL < 0.46;
  const lift =
    pal.polarity === "dark"
      ? darkOnDark
        ? "rgba(255, 252, 246, 0.70)"
        : "rgba(255, 252, 246, 0.34)"
      : rgba(pal.scrimRgb, brightOnLight ? clamp(0.54 + (localL - 0.5) * 0.65, 0.54, 0.80) : 0.34);
  const blur = brightOnLight || darkOnDark ? 4.8 : 2.6;

  ctx.save();
  ctx.font = italic
    ? `italic 400 ${size}px "STIX Two Math", Georgia, "Times New Roman", serif`
    : `520 ${size}px "Inter", -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
  ctx.fillStyle = fill;
  ctx.shadowColor = lift;
  ctx.shadowBlur = blur;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0.5;
  ctx.textAlign = opts?.align ?? "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y);
  ctx.restore();
}

// ============================================================================
// 14 Curated Museum-Grade Mathematical & Subject Plates
// ============================================================================

function drawLinalgSvd(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  const sc = Math.min(f.rx * 0.66, f.ry * 0.84);
  const perspY = f.perspectiveY < 0.95 ? f.perspectiveY : 0.82;
  const s1 = 1.44 + 0.08 * Math.sin(time * 0.48);
  const s2 = 0.64 + 0.05 * Math.cos(time * 0.56);
  const phi = -0.26 + f.tilt + 0.04 * Math.sin(time * 0.36);
  const c = Math.cos(phi);
  const sn = Math.sin(phi);
  const map = (u: number, v: number): [number, number] => [
    f.cx + (u * s1 * c - v * s2 * sn) * sc,
    f.cy - (u * s1 * sn + v * s2 * c) * sc * perspY,
  ];

  // Delicate transformed basis grid
  ctx.strokeStyle = pal.hairline(0.18);
  ctx.lineWidth = 0.72;
  for (let k = -2; k <= 2; k++) {
    if (!k) continue;
    let [x0, y0] = map(k * 0.52, -1.18);
    let [x1, y1] = map(k * 0.52, 1.18);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    [x0, y0] = map(-1.18, k * 0.52);
    [x1, y1] = map(1.18, k * 0.52);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  // Subtle unit-square parallelogram sheen
  const [p00x, p00y] = map(0, 0);
  const [p10x, p10y] = map(1, 0);
  const [p11x, p11y] = map(1, 1);
  const [p01x, p01y] = map(0, 1);
  ctx.fillStyle = pal.accent(0.08);
  ctx.beginPath();
  ctx.moveTo(p00x, p00y);
  ctx.lineTo(p10x, p10y);
  ctx.lineTo(p11x, p11y);
  ctx.lineTo(p01x, p01y);
  ctx.closePath();
  ctx.fill();

  // Foreshortened dashed unit circle
  ctx.save();
  ctx.setLineDash([2.5, 4]);
  ctx.strokeStyle = pal.hairline(0.38);
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.ellipse(f.cx, f.cy, sc, sc * perspY, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Primary SVD ellipse
  ctx.strokeStyle = pal.primary(0.88);
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  for (let i = 0; i <= 96; i++) {
    const th = (i / 96) * Math.PI * 2;
    const [px, py] = map(Math.cos(th), Math.sin(th));
    if (i) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();

  // Slender singular vectors
  arrow(ctx, f.cx, f.cy, p10x, p10y, pal.accent(0.95), 1.65, 6.4);
  arrow(ctx, f.cx, f.cy, p01x, p01y, pal.secondary(0.92), 1.55, 6.0);
  nodeRing(ctx, f.cx, f.cy, 2.2, pal.primary(0.94));

  label(ctx, "σ₁u₁", p10x + 8, p10y + 13, w, h, pal, "accent", { size: 11.5 });
  label(ctx, "σ₂u₂", p01x - 4, p01y - 13, w, h, pal, "secondary", { size: 11.5 });
}

function drawLinalgEigen(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  const sc = Math.min(f.rx * 0.72, f.ry * 0.86);
  const s = 0.5 + 0.5 * Math.sin(time * 0.55);
  const a1 = 0.28 + f.tilt;
  const a2 = 1.92 + f.tilt;
  const e1 = [Math.cos(a1), Math.sin(a1)] as const;
  const e2 = [Math.cos(a2), Math.sin(a2)] as const;

  // Smooth phase-portrait hyperbolas curving gracefully between the two invariant eigenspaces
  ctx.strokeStyle = pal.hairline(0.24);
  ctx.lineWidth = 0.78;
  for (const sign1 of [-1, 1]) {
    for (const sign2 of [-1, 1]) {
      for (const k of [0.22, 0.48]) {
        ctx.beginPath();
        for (let i = 0; i <= 26; i++) {
          const u = -1.15 + (i / 26) * 2.3;
          const c1 = sign1 * Math.exp(u * 0.65) * k;
          const c2 = sign2 * Math.exp(-u * 0.65) * k;
          const px = f.cx + (c1 * e1[0] + c2 * e2[0]) * sc * 1.15;
          const py = f.cy - (c1 * e1[1] + c2 * e2[1]) * sc * 1.05;
          if (i) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        }
        ctx.stroke();
      }
    }
  }

  // Two dashed invariant eigenlines
  for (const [e, col] of [[e1, pal.accent(0.46)], [e2, pal.secondary(0.46)]] as const) {
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = col;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(f.cx - e[0] * sc * 1.28, f.cy + e[1] * sc * 1.15);
    ctx.lineTo(f.cx + e[0] * sc * 1.28, f.cy - e[1] * sc * 1.15);
    ctx.stroke();
    ctx.restore();
  }

  const l1 = 0.74 + 0.44 * s;
  const l2 = 0.56 + 0.30 * (1 - s);
  const x1 = f.cx + e1[0] * sc * l1;
  const y1 = f.cy - e1[1] * sc * l1;
  const x2 = f.cx + e2[0] * sc * l2;
  const y2 = f.cy - e2[1] * sc * l2;

  // Original unit ticks on invariant lines
  nodeRing(ctx, f.cx + e1[0] * sc * 0.74, f.cy - e1[1] * sc * 0.74, 2.0, pal.primary(0.55));
  nodeRing(ctx, f.cx + e2[0] * sc * 0.56, f.cy - e2[1] * sc * 0.56, 2.0, pal.primary(0.55));

  arrow(ctx, f.cx, f.cy, x1, y1, pal.accent(0.95), 1.65, 6.4);
  arrow(ctx, f.cx, f.cy, x2, y2, pal.secondary(0.94), 1.60, 6.2);
  nodeRing(ctx, f.cx, f.cy, 2.3, pal.primary(0.95));

  label(ctx, "λ₁v₁", x1 + 4, y1 - 14, w, h, pal, "accent", { size: 11.5 });
  label(ctx, "λ₂v₂", x2 - 16, y2 - 6, w, h, pal, "secondary", { size: 11.5 });
}

function drawAlgoDijkstra(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Arched celestial constellation spanning cleanly inside the calm zone
  const raw = [
    { u: -0.92, v: 0.14, path: true },
    { u: -0.34, v: -0.52, path: true },
    { u: -0.14, v: 0.36, path: false },
    { u: 0.28, v: -0.24, path: true },
    { u: 0.46, v: 0.38, path: false },
    { u: 0.90, v: 0.04, path: true },
  ];
  const pts = raw.map((n, i) => ({
    ...n,
    px: f.cx + n.u * f.rx + Math.sin(time * 0.45 + i * 1.4) * 1.6,
    py: f.cy + n.v * f.ry + Math.cos(time * 0.42 + i * 1.1) * 1.6,
  }));

  const candidateEdges: readonly [number, number][] = [
    [0, 2], [1, 2], [2, 3], [2, 4], [3, 4], [4, 5],
  ];

  // Delicate dashed non-optimal edges with local mixed-horizon awareness
  for (const [i, j] of candidateEdges) {
    const a = pts[i];
    const b = pts[j];
    const midL = pal.lumaAt((a.px + b.px) * 0.5 / w, (a.py + b.py) * 0.5 / h);
    ctx.save();
    ctx.setLineDash([2.5, 4]);
    ctx.strokeStyle =
      pal.polarity === "light" && midL > 0.65
        ? pal.darkInk(0.36)
        : pal.polarity === "dark" && midL < 0.30
          ? pal.lightInk(0.38)
          : pal.hairline(0.34);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(a.px, a.py);
    ctx.lineTo(b.px, b.py);
    ctx.stroke();
    ctx.restore();
  }

  // Crisp optimal shortest-path geodesic
  const chain = [pts[0], pts[1], pts[3], pts[5]];
  ctx.strokeStyle = pal.accent(0.94);
  ctx.lineWidth = 1.65;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  chain.forEach((p, idx) => (idx ? ctx.lineTo(p.px, p.py) : ctx.moveTo(p.px, p.py)));
  ctx.stroke();

  // Gentle traveling spark along shortest path
  const segPos = ((time * 0.36) % 3 + 3) % 3;
  const segIdx = Math.floor(segPos);
  const segT = segPos - segIdx;
  const aNode = chain[segIdx];
  const bNode = chain[segIdx + 1];
  if (aNode && bNode) {
    const sx = aNode.px + (bNode.px - aNode.px) * segT;
    const sy = aNode.py + (bNode.py - aNode.py) * segT;
    nodeRing(ctx, sx, sy, 2.3, pal.primary(0.96), pal.accent(0.42), 5.6);
  }

  for (const n of pts) {
    const localL = pal.lumaAt(n.px / w, n.py / h);
    const inactiveCol =
      pal.polarity === "light" && localL > 0.65
        ? pal.darkInk(0.55)
        : pal.hairline(0.52);
    if (n.path) {
      nodeRing(ctx, n.px, n.py, 3.2, pal.primary(0.96), pal.accent(0.46), 7.2);
    } else {
      nodeRing(ctx, n.px, n.py, 2.4, inactiveCol);
    }
  }

  // Position s and t cleanly ABOVE their terminal nodes so they never dip onto snow crests or foliage.
  label(ctx, "s", pts[0].px - 2, pts[0].py - 14, w, h, pal, "accent", { size: 12 });
  label(ctx, "t", pts[5].px + 2, pts[5].py - 14, w, h, pal, "accent", { size: 12 });
}

function drawNetworkWave(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Poetic tilted isometric carrier & orthogonal phase wave (honoring the twilight Fuji aesthetic)
  const angle = -0.18 + f.tilt * 0.5;
  const halfLen = f.rx * 0.96;
  const x0 = f.cx - Math.cos(angle) * halfLen;
  const y0 = f.cy - Math.sin(angle) * halfLen;
  const x1 = f.cx + Math.cos(angle) * halfLen;
  const y1 = f.cy + Math.sin(angle) * halfLen;
  const dx = x1 - x0;
  const dy = y1 - y0;

  // Hairline propagation axis
  arrow(ctx, x0, y0, x1, y1, pal.hairline(0.44), 0.9, 5.6);

  const N = 84;
  const phase = time * 1.15;
  const eAmp = f.ry * 0.72;
  const bAmp = f.ry * 0.44;

  // Delicate orthogonal phase comb lines
  ctx.lineWidth = 0.7;
  for (let i = 7; i < N; i += 7) {
    const u = i / N;
    const s = Math.sin(u * Math.PI * 3 - phase) * Math.sin(u * Math.PI);
    if (Math.abs(s) < 0.14) continue;
    const ax = x0 + dx * u;
    const ay = y0 + dy * u;
    ctx.strokeStyle = pal.accent(0.32);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax, ay - s * eAmp);
    ctx.stroke();

    ctx.strokeStyle = pal.secondary(0.28);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax + s * bAmp * 0.68, ay + s * bAmp * 0.52);
    ctx.stroke();
  }

  // Orthogonal secondary wave ribbon
  ctx.strokeStyle = pal.secondary(0.76);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const s = Math.sin(u * Math.PI * 3 - phase) * Math.sin(u * Math.PI);
    const bx = x0 + dx * u + s * bAmp * 0.68;
    const by = y0 + dy * u + s * bAmp * 0.52;
    if (i) ctx.lineTo(bx, by);
    else ctx.moveTo(bx, by);
  }
  ctx.stroke();

  // Primary luminous carrier wave
  ctx.strokeStyle = pal.accent(0.92);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const s = Math.sin(u * Math.PI * 3 - phase) * Math.sin(u * Math.PI);
    const ex = x0 + dx * u;
    const ey = y0 + dy * u - s * eAmp;
    if (i) ctx.lineTo(ex, ey);
    else ctx.moveTo(ex, ey);
  }
  ctx.stroke();

  // Traveling photon/packet spark riding axis
  const uPulse = ((time * 0.28) % 1 + 1) % 1;
  const px = x0 + dx * uPulse;
  const py = y0 + dy * uPulse;
  nodeRing(ctx, px, py, 2.5, pal.primary(0.96), pal.accent(0.45), 6.2);

  // Place E, B, k strictly outside wave envelopes so no curve or comb ever slices through a glyph.
  label(ctx, "E", x0 + dx * 0.26, y0 + dy * 0.26 - eAmp * 1.04 - 10, w, h, pal, "accent", { size: 11.5 });
  label(ctx, "B", x0 + dx * 0.62, y0 + dy * 0.62 + eAmp * 0.94 + 12, w, h, pal, "secondary", { size: 11.5 });
  label(ctx, "k", x1 + 9, y1 - 4, w, h, pal, "primary", { size: 11 });
}

function drawEmDipole(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  const sep = f.rx * 0.54;
  const q1 = { x: f.cx - sep, y: f.cy - f.ry * 0.06, q: 1 };
  const q2 = { x: f.cx + sep, y: f.cy + f.ry * 0.06, q: -1 };
  const soft = sep * sep * 0.09;

  const fieldAt = (x: number, y: number): [number, number] => {
    let fx = 0;
    let fy = 0;
    for (const s of [q1, q2]) {
      const dx = x - s.x;
      const dy = y - s.y;
      const r3 = Math.pow(dx * dx + dy * dy + soft, 1.38);
      fx += (s.q * dx) / r3;
      fy += (s.q * dy) / r3;
    }
    return [fx, fy];
  };

  // Dashed equipotential rings around each pole
  ctx.save();
  ctx.setLineDash([2.5, 4]);
  ctx.lineWidth = 0.72;
  for (const [p, col] of [[q1, pal.accent(0.26)], [q2, pal.secondary(0.26)]] as const) {
    ctx.strokeStyle = col;
    for (const r of [sep * 0.38, sep * 0.66]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Symmetrical Maxwell field lines
  const breath = 1 + 0.03 * Math.sin(time * 0.65);
  for (let k = -3; k <= 3; k++) {
    const ang = (k / 3.4) * Math.PI * 0.76;
    let x = q1.x + Math.cos(ang) * 9;
    let y = q1.y + Math.sin(ang) * 9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let step = 0; step < 64; step++) {
      const [fx, fy] = fieldAt(x, y);
      const m = Math.hypot(fx, fy) || 1;
      x += (fx / m) * 3.4 * breath;
      y += (fy / m) * 3.4 * breath;
      if (Math.abs(x - f.cx) > f.rx * 1.15 || Math.abs(y - f.cy) > f.ry * 1.05) break;
      ctx.lineTo(x, y);
      if (Math.hypot(x - q2.x, y - q2.y) < 9) break;
    }
    ctx.strokeStyle = k === 0 ? pal.primary(0.76) : pal.hairline(0.36);
    ctx.lineWidth = k === 0 ? 1.25 : 0.85;
    ctx.stroke();
  }

  for (const [p, stroke, fill] of [
    [q1, pal.accent(0.95), pal.accent(0.18)],
    [q2, pal.secondary(0.95), pal.secondary(0.18)],
  ] as const) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5.4, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.35;
    ctx.stroke();
  }

  label(ctx, "+q", q1.x, q1.y - 14, w, h, pal, "accent", { size: 11.5 });
  label(ctx, "−q", q2.x, q2.y - 14, w, h, pal, "secondary", { size: 11.5 });
}

function drawMusicOvertone(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  const xL = f.cx - f.rx * 0.96;
  const xR = f.cx + f.rx * 0.96;
  const span = xR - xL;
  const amp = f.ry * 0.78;

  // Equilibrium string hairline
  ctx.strokeStyle = pal.hairline(0.28);
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(xL, f.cy);
  ctx.lineTo(xR, f.cy);
  ctx.stroke();

  // Fundamental f0
  ctx.strokeStyle = pal.secondary(0.62);
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  for (let i = 0; i <= 108; i++) {
    const u = i / 108;
    const env = Math.sin(u * Math.PI);
    const y = f.cy - Math.sin(u * Math.PI * 2 + time * 0.72) * amp * 0.74 * env;
    if (i) ctx.lineTo(xL + u * span, y);
    else ctx.moveTo(xL + u * span, y);
  }
  ctx.stroke();

  // 3:2 overtone dashed harmonic
  ctx.save();
  ctx.setLineDash([3, 3.5]);
  ctx.strokeStyle = pal.accent(0.76);
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  for (let i = 0; i <= 108; i++) {
    const u = i / 108;
    const env = Math.sin(u * Math.PI);
    const y = f.cy - Math.sin(u * Math.PI * 3 - time * 0.88) * amp * 0.58 * env;
    if (i) ctx.lineTo(xL + u * span, y);
    else ctx.moveTo(xL + u * span, y);
  }
  ctx.stroke();
  ctx.restore();

  // Primary standing superposition curve
  ctx.strokeStyle = pal.primary(0.92);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i <= 128; i++) {
    const u = i / 128;
    const env = Math.sin(u * Math.PI);
    const y =
      f.cy -
      (Math.sin(u * Math.PI * 2 + time * 0.72) * 0.56 +
        Math.sin(u * Math.PI * 3 - time * 0.88) * 0.44) *
        amp *
        env;
    if (i) ctx.lineTo(xL + u * span, y);
    else ctx.moveTo(xL + u * span, y);
  }
  ctx.stroke();

  for (const u of [0, 0.5, 1]) {
    nodeRing(ctx, xL + u * span, f.cy, 2.4, pal.primary(0.92), pal.accent(0.38), 5.6);
  }

  label(ctx, "f₀", xL + span * 0.28, f.cy - amp * 0.90, w, h, pal, "secondary", { size: 11.5 });
  label(ctx, "3:2", xL + span * 0.74, f.cy + amp * 0.86, w, h, pal, "accent", { italic: false, size: 10 });
}

function drawMusicFifths(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  const R = Math.min(f.rx * 0.74, f.ry * 0.86);

  // Twin concentric astrolabe rings
  ctx.strokeStyle = pal.hairline(0.40);
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.arc(f.cx, f.cy, R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = pal.hairline(0.20);
  ctx.lineWidth = 0.72;
  ctx.beginPath();
  ctx.arc(f.cx, f.cy, R * 0.74, 0, Math.PI * 2);
  ctx.stroke();

  // 12 radial horological ticks (refined — no chunky dots)
  const nodes: [number, number][] = [];
  ctx.strokeStyle = pal.hairline(0.48);
  ctx.lineWidth = 0.8;
  for (let k = 0; k < 12; k++) {
    const ang = -Math.PI / 2 + (k / 12) * Math.PI * 2;
    const x = f.cx + Math.cos(ang) * R;
    const y = f.cy + Math.sin(ang) * R;
    nodes.push([x, y]);
    ctx.beginPath();
    ctx.moveTo(f.cx + Math.cos(ang) * (R - 3.2), f.cy + Math.sin(ang) * (R - 3.2));
    ctx.lineTo(f.cx + Math.cos(ang) * (R + 2.2), f.cy + Math.sin(ang) * (R + 2.2));
    ctx.stroke();
  }

  const rot = Math.sin(time * 0.36) * 0.065;
  const chord = [0, 1, 4, 5];
  ctx.fillStyle = pal.accent(0.10);
  ctx.strokeStyle = pal.accent(0.90);
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  chord.forEach((k, j) => {
    const ang = -Math.PI / 2 + (k / 12) * Math.PI * 2 + rot;
    const x = f.cx + Math.cos(ang) * R;
    const y = f.cy + Math.sin(ang) * R;
    if (j) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  for (const k of chord) {
    const ang = -Math.PI / 2 + (k / 12) * Math.PI * 2 + rot;
    nodeRing(ctx, f.cx + Math.cos(ang) * R, f.cy + Math.sin(ang) * R, 2.8, pal.primary(0.95));
  }

  label(ctx, "C", nodes[0][0], nodes[0][1] - 13, w, h, pal, "accent", { italic: false, size: 10.5 });
  label(ctx, "G", nodes[1][0] + 13, nodes[1][1] - 7, w, h, pal, "primary", { italic: false, size: 10.5 });
  label(ctx, "E", nodes[4][0] + 13, nodes[4][1] + 6, w, h, pal, "secondary", { italic: false, size: 10.5 });
  label(ctx, "B", nodes[5][0] + 8, nodes[5][1] + 13, w, h, pal, "primary", { italic: false, size: 10.5 });
}

function drawChemOrbital(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Museum-grade quantum probability nodal iso-contours + minimal aromatic resonance ring
  const R = Math.min(f.rx * 0.82, f.ry * 0.90);
  const rHex = R * 0.36;
  const breath = 1 + 0.035 * Math.sin(time * 0.55);

  const hexPath = () => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ang = -Math.PI / 2 + (i / 6) * Math.PI * 2;
      const x = f.cx + Math.cos(ang) * rHex;
      const y = f.cy + Math.sin(ang) * rHex;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.closePath();
  };

  // Clip outer quantum axes & 4-lobed probability contours strictly OUTSIDE the aromatic hexagon
  // so the inner benzene center holds ONLY the pure dashed π-resonance circle (zero crisscrossing spokes).
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  for (let i = 5; i >= 0; i--) {
    const ang = -Math.PI / 2 + (i / 6) * Math.PI * 2;
    const x = f.cx + Math.cos(ang) * rHex;
    const y = f.cy + Math.sin(ang) * rHex;
    if (i === 5) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.clip("evenodd");

  // Subtle nodal coordinate axes
  ctx.save();
  ctx.setLineDash([2, 4]);
  ctx.strokeStyle = pal.hairline(0.24);
  ctx.lineWidth = 0.72;
  ctx.beginPath();
  ctx.moveTo(f.cx - R * 1.08, f.cy);
  ctx.lineTo(f.cx + R * 1.08, f.cy);
  ctx.moveTo(f.cx, f.cy - R * 0.92);
  ctx.lineTo(f.cx, f.cy + R * 0.92);
  ctx.stroke();
  ctx.restore();

  // Four-lobed 3d / 2p quantum probability iso-contours (r = R * |sin(2θ)|^0.78)
  for (const [scaleF, col, lw] of [
    [1.0 * breath, pal.secondary(0.54), 0.95],
    [0.72 * breath, pal.accent(0.76), 1.2],
  ] as const) {
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (let i = 0; i <= 140; i++) {
      const th = (i / 140) * Math.PI * 2;
      const rad = R * scaleF * Math.pow(Math.abs(Math.sin(2 * th)), 0.78);
      const px = f.cx + Math.cos(th) * rad * 1.12;
      const py = f.cy + Math.sin(th) * rad * 0.92;
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();

  // Minimal aromatic hexagonal resonance plate with pure dashed inner ring
  ctx.fillStyle = pal.primary(0.08);
  ctx.strokeStyle = pal.primary(0.94);
  ctx.lineWidth = 1.35;
  hexPath();
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([2.5, 3]);
  ctx.strokeStyle = pal.accent(0.86);
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.arc(f.cx, f.cy, rHex * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Single poised orbiting electron phase point on outer contour
  const th0 = time * 0.52 + 0.65;
  const r0 = R * breath * Math.pow(Math.abs(Math.sin(2 * th0)), 0.78);
  nodeRing(
    ctx,
    f.cx + Math.cos(th0) * r0 * 1.12,
    f.cy + Math.sin(th0) * r0 * 0.92,
    2.4,
    pal.primary(0.95),
    pal.accent(0.42),
    5.6,
  );

  // Keep geometric resonance center pure and uncluttered (no tiny center π colliding with axes).
  label(ctx, "ψ", f.cx + R * 0.78, f.cy - R * 0.56, w, h, pal, "secondary", { size: 12 });
}

function drawBioBranching(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Murray's Law organic vascular / neural branching plate (r0^3 = r1^3 + r2^3)
  const baseX = f.cx;
  const baseY = f.cy + f.ry * 0.86;
  const trunk = f.ry * 0.62;
  const sway = Math.sin(time * 0.45) * 0.032;

  // Faint botanical drafting meridian & arc caliper
  ctx.save();
  ctx.setLineDash([2.5, 4]);
  ctx.strokeStyle = pal.hairline(0.24);
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.arc(baseX, baseY - trunk * 0.95, f.ry * 0.88, -Math.PI * 0.82, -Math.PI * 0.18);
  ctx.stroke();
  ctx.restore();

  const branch = (x: number, y: number, len: number, ang: number, depth: number, lw: number) => {
    const x2 = x + Math.cos(ang) * len;
    const y2 = y + Math.sin(ang) * len;
    const mx = (x + x2) * 0.5 + Math.cos(ang + Math.PI * 0.5) * len * 0.08 * (depth % 2 ? 1 : -1);
    const my = (y + y2) * 0.5 + Math.sin(ang + Math.PI * 0.5) * len * 0.08 * (depth % 2 ? 1 : -1);

    ctx.strokeStyle = depth === 0 ? pal.primary(0.90) : depth === 1 ? pal.accent(0.84) : pal.secondary(0.68);
    ctx.lineWidth = lw;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx, my, x2, y2);
    ctx.stroke();

    if (depth >= 3) {
      nodeRing(ctx, x2, y2, 1.8, pal.accent(0.85));
      return;
    }
    const nextLen = len * 0.70;
    const nextLw = Math.max(0.75, lw * 0.74);
    const spread = 0.44 - depth * 0.04;
    branch(x2, y2, nextLen, ang - spread + sway, depth + 1, nextLw);
    branch(x2, y2, nextLen, ang + spread * 0.94 + sway, depth + 1, nextLw);
  };

  branch(baseX, baseY, trunk, -Math.PI * 0.5 + f.tilt * 0.4, 0, 1.8);
  nodeRing(ctx, baseX, baseY, 2.5, pal.primary(0.92), pal.accent(0.40), 6.0);

  label(ctx, "r₀", baseX + 13, baseY - trunk * 0.45, w, h, pal, "primary", { size: 11 });
  label(ctx, "r₁", baseX - trunk * 0.46, baseY - trunk * 1.24, w, h, pal, "accent", { size: 11 });
}

function drawGeoGeodesic(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Open armillary astrolabe arcs + great-circle geodesic trajectory (never a chunky ball)
  const R = Math.min(f.rx * 0.78, f.ry * 0.88);

  // Delicate outer celestial ring
  ctx.strokeStyle = pal.hairline(0.42);
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.arc(f.cx, f.cy, R, 0, Math.PI * 2);
  ctx.stroke();

  // Equator + tropic ellipses
  ctx.strokeStyle = pal.hairline(0.22);
  ctx.lineWidth = 0.75;
  for (const frac of [-0.46, 0, 0.46]) {
    const ry = R * Math.sqrt(1 - frac * frac);
    ctx.beginPath();
    ctx.ellipse(f.cx, f.cy + frac * R, ry, ry * 0.26, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Gently drifting meridians
  const drift = (time * 0.12) % 1;
  ctx.strokeStyle = pal.secondary(0.26);
  for (const frac of [-0.55, 0.02, 0.58]) {
    const rx = Math.max(4, Math.abs(Math.sin((frac + drift) * Math.PI)) * R);
    ctx.beginPath();
    ctx.ellipse(f.cx, f.cy, rx, R, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Crisp luminous great-circle navigation arc
  const ax = f.cx - R * 0.64;
  const ay = f.cy + R * 0.24;
  const bx = f.cx + R * 0.60;
  const by = f.cy - R * 0.30;
  const mx = f.cx - R * 0.08;
  const my = f.cy - R * 0.56;

  ctx.save();
  ctx.setLineDash([2.5, 4]);
  ctx.strokeStyle = pal.hairline(0.34);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(f.cx, f.cy);
  ctx.lineTo(bx, by);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = pal.accent(0.95);
  ctx.lineWidth = 1.65;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.quadraticCurveTo(mx, my, bx, by);
  ctx.stroke();

  // Moving traveler along great circle
  const u = 0.5 + 0.40 * Math.sin(time * 0.52);
  const inv = 1 - u;
  const tx = inv * inv * ax + 2 * inv * u * mx + u * u * bx;
  const ty = inv * inv * ay + 2 * inv * u * my + u * u * by;
  nodeRing(ctx, tx, ty, 2.3, pal.primary(0.96));

  for (const [px, py] of [[ax, ay], [bx, by]] as const) {
    nodeRing(ctx, px, py, 3.0, pal.accent(0.96), pal.accent(0.40), 6.8);
  }

  label(ctx, "θ", f.cx + 7, f.cy + 11, w, h, pal, "accent", { size: 11.5 });
}

function drawChessTactics(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Airy isometric coordinate lattice of fine corner cross-ticks (NO heavy checkered slab!)
  const topY = f.cy - f.ry * 0.78;
  const botY = f.cy + f.ry * 0.78;
  const topHalf = f.rx * 0.64;
  const botHalf = f.rx * 0.92;

  const gridPt = (col: number, row: number): [number, number] => {
    const v = row / 4;
    const u = col / 4 - 0.5;
    const half = topHalf + (botHalf - topHalf) * v;
    return [f.cx + u * 2 * half, topY + (botY - topY) * v];
  };
  const cellCenter = (col: number, row: number): [number, number] => gridPt(col + 0.5, row + 0.5);

  // Outer foreshortened frame + hairline grid
  ctx.strokeStyle = pal.hairline(0.35);
  ctx.lineWidth = 0.8;
  for (let i = 0; i <= 4; i++) {
    const [a0, a1] = gridPt(i, 0);
    const [b0, b1] = gridPt(i, 4);
    ctx.beginPath();
    ctx.moveTo(a0, a1);
    ctx.lineTo(b0, b1);
    ctx.stroke();

    const [c0, c1] = gridPt(0, i);
    const [d0, d1] = gridPt(4, i);
    ctx.beginPath();
    ctx.moveTo(c0, c1);
    ctx.lineTo(d0, d1);
    ctx.stroke();
  }

  // Diagonal bishop ray cleanly separated on the left diagonal so it never crosses the Nf7 square
  const [dx0, dy0] = cellCenter(0, 2);
  const [dx1, dy1] = cellCenter(2, 0);
  ctx.save();
  ctx.setLineDash([3, 3.5]);
  arrow(ctx, dx0, dy0, dx1, dy1, pal.secondary(0.76), 1.15, 5.6);
  ctx.restore();

  // Poised L-shaped knight fork vector
  const [kx0, ky0] = cellCenter(1, 3);
  const [kmx, kmy] = cellCenter(1, 1);
  const [kx1, ky1] = cellCenter(2, 1);

  ctx.strokeStyle = pal.accent(0.94);
  ctx.lineWidth = 1.65;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(kx0, ky0);
  ctx.lineTo(kmx, kmy);
  ctx.stroke();
  arrow(ctx, kmx, kmy, kx1, ky1, pal.accent(0.95), 1.65, 6.4);

  nodeRing(ctx, kx0, ky0, 2.8, pal.primary(0.94));
  const pulse = 6.2 + Math.sin(time * 1.1) * 1.2;
  nodeRing(ctx, kx1, ky1, 2.2, pal.accent(0.96), pal.accent(0.46), pulse);

  // Place Nf7 cleanly in the open cell right of the landing square, zero grid/arrow overlap.
  const [lblX, lblY] = cellCenter(3, 1);
  label(ctx, "Nf7", lblX + 2, lblY, w, h, pal, "accent", { italic: false, size: 10.5 });
}

function drawSignalMorse(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Refined Braun/Bell-Labs harmonic Morse pulse-train + impulse stem cadence (ZERO ugly UI boxes!)
  const xL = f.cx - f.rx * 0.94;
  const xR = f.cx + f.rx * 0.94;
  const span = xR - xL;
  const baseY = f.cy + f.ry * 0.04;
  const amp = f.ry * 0.56;

  // Hairline time axis
  ctx.strokeStyle = pal.hairline(0.32);
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(xL, baseY);
  ctx.lineTo(xR, baseY);
  ctx.stroke();

  // Smooth raised-cosine pulse envelope for · — · (dot - dash - dot)
  const envAt = (u: number): number => {
    const smoothBox = (a: number, b: number, edge = 0.025) => {
      if (u <= a - edge || u >= b + edge) return 0;
      if (u >= a + edge && u <= b - edge) return 1;
      if (u < a + edge) return 0.5 - 0.5 * Math.cos(((u - (a - edge)) / (2 * edge)) * Math.PI);
      return 0.5 + 0.5 * Math.cos(((u - (b - edge)) / (2 * edge)) * Math.PI);
    };
    return Math.max(smoothBox(0.11, 0.20), smoothBox(0.34, 0.64), smoothBox(0.78, 0.87));
  };

  // Subtle modulated carrier inside pulses
  ctx.strokeStyle = pal.secondary(0.64);
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  for (let i = 0; i <= 140; i++) {
    const u = i / 140;
    const e = envAt(u);
    const y = baseY - e * (amp * 0.52 + Math.sin(u * 42 - time * 2.0) * amp * 0.34);
    if (i) ctx.lineTo(xL + u * span, y);
    else ctx.moveTo(xL + u * span, y);
  }
  ctx.stroke();

  // Primary luminous envelope curve
  ctx.strokeStyle = pal.accent(0.94);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i <= 140; i++) {
    const u = i / 140;
    const y = baseY - envAt(u) * amp;
    if (i) ctx.lineTo(xL + u * span, y);
    else ctx.moveTo(xL + u * span, y);
  }
  ctx.stroke();

  // Minimal discrete stem-plot impulse ticks below baseline (architectural oscilloscope cadence)
  const bits = [1, 0, 1, 1, 1, 0, 1, 0, 1];
  const stemBase = baseY + f.ry * 0.58;
  const stemH = f.ry * 0.34;
  const activeIdx = Math.floor(((time * 0.9) % bits.length + bits.length) % bits.length);

  ctx.strokeStyle = pal.hairline(0.24);
  ctx.lineWidth = 0.72;
  ctx.beginPath();
  ctx.moveTo(xL + span * 0.08, stemBase);
  ctx.lineTo(xR - span * 0.08, stemBase);
  ctx.stroke();

  for (let i = 0; i < bits.length; i++) {
    const sx = xL + span * (0.12 + (i / (bits.length - 1)) * 0.76);
    const on = bits[i] === 1;
    const hot = i === activeIdx;
    const topY = on ? stemBase - stemH : stemBase - stemH * 0.22;
    ctx.strokeStyle = hot ? pal.accent(0.94) : on ? pal.primary(0.58) : pal.hairline(0.32);
    ctx.lineWidth = hot ? 1.35 : 0.9;
    ctx.beginPath();
    ctx.moveTo(sx, stemBase);
    ctx.lineTo(sx, topY);
    ctx.stroke();
    nodeRing(ctx, sx, topY, hot ? 2.6 : on ? 2.0 : 1.4, hot ? pal.accent(0.98) : pal.primary(on ? 0.85 : 0.40));
  }

  label(ctx, "·  —  ·", f.cx, baseY - amp - 13, w, h, pal, "primary", { italic: false, size: 11.5 });
}

function drawLangScript(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Dürer-inspired typographic proportion geometry + calligraphic Bézier stroke & Zipf decay curve
  const xL = f.cx - f.rx * 0.86;
  const xR = f.cx + f.rx * 0.86;
  const span = xR - xL;
  const ascY = f.cy - f.ry * 0.58;
  const xhY = f.cy - f.ry * 0.14;
  const baseY = f.cy + f.ry * 0.42;

  // Hairline typographic proportion guides (ascender, x-height, baseline)
  ctx.strokeStyle = pal.hairline(0.24);
  ctx.lineWidth = 0.72;
  for (const y of [ascY, xhY, baseY]) {
    ctx.beginPath();
    ctx.moveTo(xL, y);
    ctx.lineTo(xR, y);
    ctx.stroke();
  }

  // Delicate compass construction circle tangent to x-height & baseline
  const compR = (baseY - xhY) * 0.92;
  ctx.save();
  ctx.setLineDash([2.5, 4]);
  ctx.strokeStyle = pal.hairline(0.30);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.arc(f.cx - span * 0.16, (xhY + baseY) * 0.5, compR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Graceful sweeping calligraphic cubic Bézier curve with live subtle control-handle poise
  const drift = Math.sin(time * 0.52) * 5;
  const p0: [number, number] = [xL + span * 0.10, baseY - 2];
  const c1: [number, number] = [xL + span * 0.30, ascY - 4 + drift];
  const c2: [number, number] = [xL + span * 0.62, baseY + 12 - drift];
  const p3: [number, number] = [xR - span * 0.08, ascY + (xhY - ascY) * 0.45];

  // Tangent control handles harmonized in muted primary pigment (zero clashing cool-blue)
  ctx.strokeStyle = pal.primary(0.48);
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.lineTo(c1[0], c1[1]);
  ctx.moveTo(p3[0], p3[1]);
  ctx.lineTo(c2[0], c2[1]);
  ctx.stroke();

  // Primary calligraphic curve
  ctx.strokeStyle = pal.primary(0.95);
  ctx.lineWidth = 1.65;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], p3[0], p3[1]);
  ctx.stroke();

  // Subtle Zipf frequency decay curve gliding softly in accent ink
  ctx.strokeStyle = pal.accent(0.84);
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  for (let i = 0; i <= 56; i++) {
    const u = i / 56;
    const x = xL + span * (0.14 + u * 0.72);
    const y = baseY - (baseY - xhY) * (0.95 / (1 + u * 4.2));
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.stroke();

  // Anchors & open control-point rings
  nodeRing(ctx, p0[0], p0[1], 2.6, pal.accent(0.96), pal.accent(0.42), 5.8);
  nodeRing(ctx, p3[0], p3[1], 2.6, pal.accent(0.96), pal.accent(0.42), 5.8);
  for (const [cxp, cyp] of [c1, c2]) {
    ctx.strokeStyle = pal.primary(0.76);
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.arc(cxp, cyp, 2.6, 0, Math.PI * 2);
    ctx.stroke();
  }

  label(ctx, "α", p0[0] - 12, p0[1] - 4, w, h, pal, "primary", { size: 12, alpha: 0.98 });
  label(ctx, "ω", p3[0] + 12, p3[1] - 6, w, h, pal, "primary", { size: 12, alpha: 0.98 });
}

function drawOruGolden(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: PlateFrame,
  pal: EtudimPalette,
  time: number,
) {
  // Etude signature Oru origami crease-pattern & golden spiral plate
  const phi = 1.61803398875;
  const rectW = Math.min(f.rx * 1.56, f.ry * 1.48 * phi);
  const rectH = rectW / phi;
  const x0 = f.cx - rectW * 0.5;
  const y0 = f.cy - rectH * 0.5;
  const sq = rectH;

  // Golden rectangle + nested subdivision hairlines
  ctx.strokeStyle = pal.hairline(0.34);
  ctx.lineWidth = 0.82;
  ctx.strokeRect(x0, y0, rectW, rectH);

  // Subdivision lines (sq1, sq2, sq3)
  const x1 = x0 + sq;
  const s2 = rectW - sq;
  const y2 = y0 + s2;
  const s3 = rectH - s2;
  const x3 = x0 + rectW - s3;

  ctx.beginPath();
  ctx.moveTo(x1, y0);
  ctx.lineTo(x1, y0 + rectH);
  ctx.moveTo(x1, y2);
  ctx.lineTo(x0 + rectW, y2);
  ctx.moveTo(x3, y2);
  ctx.lineTo(x3, y0 + rectH);
  ctx.stroke();

  // Origami valley-fold diagonal creases
  ctx.save();
  ctx.setLineDash([2.5, 4]);
  ctx.strokeStyle = pal.secondary(0.40);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + rectH);
  ctx.lineTo(x0 + rectW, y0);
  ctx.moveTo(x1, y0);
  ctx.lineTo(x0 + rectW, y0 + rectH);
  ctx.stroke();
  ctx.restore();

  // Luminous golden spiral quarter-arcs
  ctx.strokeStyle = pal.accent(0.94);
  ctx.lineWidth = 1.55;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(x1, y0 + sq, sq, Math.PI, Math.PI * 1.5);
  ctx.arc(x1, y2, s2, Math.PI * 1.5, Math.PI * 2);
  ctx.arc(x3, y2, s3, 0, Math.PI * 0.5);
  ctx.stroke();

  // Subtle gliding vertex along the golden diagonal
  const u = 0.5 + 0.34 * Math.sin(time * 0.48);
  nodeRing(
    ctx,
    x0 + rectW * u,
    y0 + rectH * (1 - u),
    2.4,
    pal.primary(0.95),
    pal.accent(0.45),
    6.0,
  );

  label(ctx, "φ", x0 + sq * 0.48, y0 + sq * 0.44, w, h, pal, "accent", { size: 12.5 });
}

function drawEtudimScene(
  scene: EtudimScene,
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number,
  analysis: CoverAnalysis,
  variant: EtudimOverlayVariant,
  topFloorNorm: number,
  showFormula: boolean,
) {
  ctx.clearRect(0, 0, w, h);
  const pal = buildPalette(analysis);
  const frame = computeFrame(w, h, analysis, variant, topFloorNorm);

  ctx.save();
  // Quiet radial atmospheric veil only when local mid-tone contrast calls for separation (zero grey box!).
  drawClarityVeil(ctx, frame, pal);

  switch (scene) {
    case "linalg-svd":
      drawLinalgSvd(ctx, w, h, frame, pal, time);
      break;
    case "linalg-eigen":
      drawLinalgEigen(ctx, w, h, frame, pal, time);
      break;
    case "algo-dijkstra":
      drawAlgoDijkstra(ctx, w, h, frame, pal, time);
      break;
    case "network-wave":
      drawNetworkWave(ctx, w, h, frame, pal, time);
      break;
    case "em-dipole":
      drawEmDipole(ctx, w, h, frame, pal, time);
      break;
    case "music-overtone":
      drawMusicOvertone(ctx, w, h, frame, pal, time);
      break;
    case "music-fifths":
      drawMusicFifths(ctx, w, h, frame, pal, time);
      break;
    case "chem-orbital":
      drawChemOrbital(ctx, w, h, frame, pal, time);
      break;
    case "bio-branching":
      drawBioBranching(ctx, w, h, frame, pal, time);
      break;
    case "geo-geodesic":
      drawGeoGeodesic(ctx, w, h, frame, pal, time);
      break;
    case "chess-tactics":
      drawChessTactics(ctx, w, h, frame, pal, time);
      break;
    case "signal-morse":
      drawSignalMorse(ctx, w, h, frame, pal, time);
      break;
    case "lang-script":
      drawLangScript(ctx, w, h, frame, pal, time);
      break;
    case "oru-golden":
      drawOruGolden(ctx, w, h, frame, pal, time);
      break;
  }

  // Optically aligned bottom-left editorial formula (exact 22px left margin matching card metadata).
  if (showFormula && h >= 220) {
    const botBoost = clamp((analysis.botLuma - 0.40) / 0.44, 0, 1);
    const brightBottom = botBoost > 0.25 || pal.lumaAt(0.18, 0.89) > 0.56;
    ctx.save();
    ctx.font = 'italic 400 12px "STIX Two Math", Georgia, "Times New Roman", serif';
    ctx.fillStyle = brightBottom ? "rgba(255, 253, 248, 0.96)" : "rgba(255, 252, 246, 0.90)";
    ctx.shadowColor = rgba(analysis.scrimRgb, brightBottom ? 0.82 : 0.58);
    ctx.shadowBlur = brightBottom ? 6.5 : 4;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 1;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(SCENE_FORMULA[scene], 22, h - 43);
    ctx.restore();
  }
  ctx.restore();
}

function scrimMetricsFrom(analysis: CoverAnalysis): CoverScrimMetrics {
  const topBoost = clamp((analysis.topLuma - 0.40) / 0.44, 0, 1);
  const botBoost = clamp((analysis.botLuma - 0.40) / 0.44, 0, 1);
  return {
    scrimRgb: analysis.scrimRgb,
    topBoost,
    botBoost,
    polarity: analysis.polarity,
  };
}

/** Detects a tiny high-contrast bright orb or plane directly colliding with the top title block
 *  (e.g. a full moon sitting behind a narrow H2 title, or a tiny Cessna kissing a subtitle)
 *  and returns a gentle bleed-safe framing pan so the subject sits cleanly beside/below the text. */
function detectTitleFocalAvoidance(
  grid: Float32Array | null,
  titleTopNorm: number,
  titleBotNorm: number,
  variant: EtudimOverlayVariant,
): ImgFraming {
  if (!grid || variant === "hero-bleed") return IDENTITY_FRAMING;
  const y0 = clamp(Math.floor(Math.max(0.05, titleTopNorm) * GH), 2, GH - 4);
  const y1 = clamp(Math.ceil(Math.min(0.32, titleBotNorm + 0.025) * GH), y0 + 2, GH - 3);
  const x0 = Math.floor(0.14 * GW);
  const x1 = Math.ceil(0.58 * GW);

  // Measure background median around title strip so we only catch isolated bright focal objects,
  // never uniformly bright skies or snowfields.
  const vals: number[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = 2; x < GW - 2; x++) vals.push(grid[y * GW + x]);
  }
  if (!vals.length) return IDENTITY_FRAMING;
  vals.sort((a, b) => a - b);
  const bgMed = vals[Math.floor(vals.length * 0.5)];
  if (bgMed > 0.64) return IDENTITY_FRAMING;

  let hitCount = 0;
  let sumX = 0;
  let sumY = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const lv = grid[y * GW + x];
      if (lv > Math.max(0.72, bgMed + 0.24)) {
        hitCount++;
        sumX += x / GW;
        sumY += y / GH;
      }
    }
  }
  const frac = hitCount / Math.max(1, (y1 - y0 + 1) * (x1 - x0 + 1));
  // Isolated bright focal orb/plane covers ~0.4%..11% of the title strip (not a whole bright cloud bank).
  if (hitCount < 2 || frac < 0.004 || frac > 0.11) return IDENTITY_FRAMING;

  const orbX = sumX / hitCount;
  const orbY = sumY / hitCount;
  // If the bright object sits near the lower subtitle edge (e.g. Cessna plane), drop it gently downward.
  if (orbY >= titleBotNorm - 0.035) {
    return { zoom: 1.09, txFrac: 0, tyFrac: 0.036 };
  }
  // If the bright orb sits inside the title body (e.g. full moon behind H2 title), pan it gently right.
  if (orbX >= 0.34 && orbX <= 0.56) {
    return { zoom: 1.24, txFrac: 0.086, tyFrac: 0 };
  }
  return IDENTITY_FRAMING;
}

/**
 * Art-directed Etudim plate overlay for full-size deck covers (Home S1 & Deck Detail H1/H2).
 * Synchronizes negative-space placement, ink polarity, studio palette, and protective scrim tint
 * directly with the underlying painting, animating gently only while visible.
 */
export function DeckEtudimOverlay({
  deckName,
  artSrc,
  skin,
  imgRef,
  variant = "card",
  objectPosY,
  showFormula = true,
  onMetrics,
  className,
}: {
  deckName: string;
  artSrc?: string;
  skin?: string | null;
  imgRef?: RefObject<HTMLImageElement | null>;
  variant?: EtudimOverlayVariant;
  objectPosY?: number;
  showFormula?: boolean;
  onMetrics?: (metrics: CoverScrimMetrics) => void;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onMetricsRef = useRef(onMetrics);
  onMetricsRef.current = onMetrics;
  const enabled = supportsEtudimOverlay(skin);
  const scene = pickEtudimScene(deckName);
  const posY = objectPosY ?? (variant === "hero-bleed" ? 0.44 : 0.5);

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const profile = getEditorialArtProfile(skin);
    let analysis: CoverAnalysis = profile
      ? analysisFromProfile(profile, variant)
      : fallbackAnalysis(variant);
    let ready = !!profile;
    let width = 0;
    let height = 0;
    let topFloorNorm = variant === "hero-bleed" ? 0.36 : variant === "hero-card" ? 0.29 : 0.25;
    let titleTopNorm = 0.05;
    let titleBotNorm = 0.22;
    let t = 0.65;
    let last = performance.now();
    let raf = 0;
    let inView = true;
    let disposed = false;

    const measureTopFloor = () => {
      const cRect = canvas.getBoundingClientRect();
      if (!cRect.height) return;
      const head =
        canvas.parentElement?.querySelector(".home-s1-head, .pdr-h2-card-head") ??
        canvas.parentElement?.parentElement?.querySelector(".pdr-h1-top") ??
        null;
      if (head) {
        const hRect = head.getBoundingClientRect();
        if (hRect.height > 0) {
          titleTopNorm = clamp((hRect.top - cRect.top) / cRect.height, 0.02, 0.20);
          titleBotNorm = clamp((hRect.bottom - cRect.top) / cRect.height, 0.14, 0.38);
          const pad = variant === "hero-bleed" ? 16 : 14;
          topFloorNorm = clamp((hRect.bottom - cRect.top + pad) / cRect.height, 0.20, 0.42);
        }
      }
    };

    const applyHostHarmony = (next: CoverAnalysis) => {
      const metrics = scrimMetricsFrom(next);
      onMetricsRef.current?.(metrics);
      const host = canvas.parentElement;
      if (host && variant === "card") {
        host.style.setProperty("--s1-scrim-rgb", `${metrics.scrimRgb[0]} ${metrics.scrimRgb[1]} ${metrics.scrimRgb[2]}`);
        host.style.setProperty("--s1-top-boost", metrics.topBoost.toFixed(3));
        host.style.setProperty("--s1-bot-boost", metrics.botBoost.toFixed(3));
      }
      // Pure screen blend only on uniformly dark zones where no local bright-patch dark ink can trigger.
      const useScreen = next.polarity === "light" && next.zoneLuma < 0.34 && next.zoneMaxLuma < 0.52;
      canvas.style.mixBlendMode = useScreen ? "screen" : "normal";
      canvas.dataset.etudimPolarity = next.polarity;
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (!w || !h) return false;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      width = w;
      height = h;
      measureTopFloor();
      return true;
    };

    const paint = () => {
      if (!ready) return;
      if (!width || !height) {
        if (!resize()) return;
      }
      drawEtudimScene(scene, ctx, width, height, t, analysis, variant, topFloorNorm, showFormula);
    };

    const runAnalysisOnImg = (img: HTMLImageElement) => {
      if (disposed || !img.naturalWidth || !img.naturalHeight) return;
      measureTopFloor();
      const aspect = width > 0 && height > 0 ? width / height : variant === "hero-card" ? 278 / 344 : 336 / 434;
      const srcKey = artSrc || img.currentSrc || img.src || deckName;
      let next = analyzeCoverImage(img, srcKey, aspect, posY, variant, topFloorNorm, profile, IDENTITY_FRAMING);

      // Gentle bleed-safe framing shift if an isolated bright orb/plane collides directly with the title block.
      const framing = detectTitleFocalAvoidance(next.lumaGrid, titleTopNorm, titleBotNorm, variant);
      if (img.parentElement === canvas.parentElement) {
        if (framing.zoom > 1.001) {
          img.style.transform = `scale(${framing.zoom.toFixed(3)}) translate(${(framing.txFrac * 100).toFixed(2)}%, ${(framing.tyFrac * 100).toFixed(2)}%)`;
          next = analyzeCoverImage(img, srcKey, aspect, posY, variant, topFloorNorm, profile, framing);
        } else if (img.style.transform) {
          img.style.transform = "";
        }
      }

      analysis = next;
      ready = true;
      applyHostHarmony(analysis);
      canvas.style.opacity = "1";
      paint();
    };

    // Locate the sibling cover <img> (either passed via ref or directly inside the cover container).
    const siblingImg = imgRef?.current ?? canvas.parentElement?.querySelector("img") ?? null;
    let attachedImg: HTMLImageElement | null = null;
    const onImgLoad = () => {
      if (attachedImg) runAnalysisOnImg(attachedImg);
    };
    const onImgError = () => {
      if (disposed) return;
      ready = true;
      applyHostHarmony(analysis);
      canvas.style.opacity = "1";
      paint();
    };

    if (resize() && ready) {
      applyHostHarmony(analysis);
      canvas.style.opacity = "1";
      paint();
    } else {
      canvas.style.opacity = "0";
    }

    if (siblingImg) {
      attachedImg = siblingImg;
      // Keep listening for subsequent load events so async blob: cover swaps on mobile re-analyze cleanly.
      siblingImg.addEventListener("load", onImgLoad);
      siblingImg.addEventListener("error", onImgError);
      if (siblingImg.complete && siblingImg.naturalWidth > 0) {
        runAnalysisOnImg(siblingImg);
      }
    } else if (artSrc) {
      const probe = new Image();
      attachedImg = probe;
      probe.addEventListener("load", onImgLoad, { once: true });
      probe.addEventListener("error", onImgError, { once: true });
      probe.src = artSrc;
    } else {
      ready = true;
      applyHostHarmony(analysis);
      canvas.style.opacity = "1";
      paint();
    }

    const stopLoop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const canAnimate = () => ready && inView && !document.hidden && !prefersReducedMotion();

    const tick = (now: number) => {
      raf = 0;
      if (!canAnimate()) return;
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now;
      t += dt;
      paint();
      raf = requestAnimationFrame(tick);
    };

    const syncLoop = () => {
      if (canAnimate()) {
        if (!raf) {
          last = performance.now();
          raf = requestAnimationFrame(tick);
        }
      } else {
        stopLoop();
      }
    };

    const ro = new ResizeObserver(() => {
      if (resize()) {
        if (attachedImg && attachedImg.complete && attachedImg.naturalWidth > 0) {
          runAnalysisOnImg(attachedImg);
        } else {
          paint();
        }
      }
    });
    ro.observe(canvas);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          inView = entries.some((entry) => entry.isIntersecting);
          if (inView) paint();
          syncLoop();
        },
        { threshold: 0.05 },
      );
      io.observe(canvas);
    }

    const onVisibility = () => {
      if (!document.hidden) paint();
      syncLoop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    syncLoop();

    return () => {
      disposed = true;
      stopLoop();
      ro.disconnect();
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      if (attachedImg) {
        attachedImg.removeEventListener("load", onImgLoad);
        attachedImg.removeEventListener("error", onImgError);
      }
    };
  }, [enabled, scene, skin, artSrc, imgRef, variant, posY, showFormula, deckName]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-etudim-scene={scene}
      className={cn(
        "pointer-events-none absolute inset-0 z-[2] h-full w-full transition-opacity duration-200 ease-out",
        className,
      )}
    />
  );
}
