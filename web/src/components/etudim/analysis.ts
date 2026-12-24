import type { EditorialArtProfile, RgbTriplet } from "@/lib/deck-skins";
import { type CoverAnalysis, type CoverScrimMetrics, type EtudimOverlayVariant, GH, GW, type ImgFraming } from "./types";
import { clamp, hslToRgb, hueDiff, rgbToHsl } from "./color";

const ANALYSIS_CACHE = new Map<string, CoverAnalysis>();
const MAX_CACHE = 96;
let sharedSampleCanvas: HTMLCanvasElement | null = null;

export function analysisFromProfile(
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

export function fallbackAnalysis(variant: EtudimOverlayVariant): CoverAnalysis {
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

export const IDENTITY_FRAMING: ImgFraming = { zoom: 1, txFrac: 0, tyFrac: 0 };

/** Downsamples a loaded image with exact object-fit: cover + optional subtle framing pan, and computes
 *  calm negative-space placement, ink polarity, studio palette, and per-pixel luminance map. */
export function analyzeCoverImage(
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

export function scrimMetricsFrom(analysis: CoverAnalysis): CoverScrimMetrics {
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
export function detectTitleFocalAvoidance(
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
