import type { RgbTriplet } from "@/lib/deck-skins";
import { type CoverAnalysis, type EtudimPalette, GH, GW } from "./types";

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function rgba(rgb: RgbTriplet, a: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamp(a, 0, 1).toFixed(3)})`;
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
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

export function hslToRgb(h: number, s: number, l: number): RgbTriplet {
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

export function hueDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

export function buildPalette(analysis: CoverAnalysis): EtudimPalette {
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
