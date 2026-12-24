import type { RgbTriplet } from "@/lib/deck-skins";

export type EtudimOverlayVariant = "card" | "hero-bleed" | "hero-card";

export interface CoverScrimMetrics {
  scrimRgb: RgbTriplet;
  topBoost: number;
  botBoost: number;
  polarity: "light" | "dark";
}

// ============================================================================
// Color & Image-Analysis Engine (48x64 cached offscreen canvas, <1.5ms/image)
// ============================================================================

export const GW = 48;
export const GH = 64;

export interface CoverAnalysis {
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

export interface EtudimPalette {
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

export interface PlateFrame {
  cx: number;
  cy: number;
  unit: number;
  rx: number;
  ry: number;
  perspectiveY: number;
  tilt: number;
}

export interface ImgFraming {
  zoom: number;
  txFrac: number;
  tyFrac: number;
}
