import type { CoverAnalysis, EtudimOverlayVariant, EtudimPalette, PlateFrame } from "./types";
import { clamp, rgba } from "./color";

export function computeFrame(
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

export function drawClarityVeil(ctx: CanvasRenderingContext2D, f: PlateFrame, pal: EtudimPalette) {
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

export function arrow(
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

export function nodeRing(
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

export function label(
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
