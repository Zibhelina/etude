// Ligne claire / Moebius foreground painting for Babel Express: sunlit editorial passengers,
// unified vermilion-and-cream Art-Deco express locomotive & coaches, volumetric steam, and croissants.

import { ART } from "./languages.ts";
import type { ArtId } from "./types.ts";

export const INK = "#2c221b";
export const PLATE_W = 1600;
/** Plate rows that matter: passengers' feet, rail tops, and the lowest row we ever show. */
export const FEET_Y = 714, RAIL_Y = 786, FLOOR_Y = 842;

export interface PassengerAnchor { readonly x: number; readonly top: number; readonly figure: number; }
export interface StageLayout {
  w: number; h: number; s: number; ox: number; oy: number; floorY: number; figure: number;
  xs: readonly number[]; cartX: number; lampX: number;
}

export function stageLayout(w: number, h: number): StageLayout {
  const narrow = w < 700;
  // Trim foreground margin below the tracks so desktop speech-bubble badges sit well clear of the gantry.
  const floorY = narrow ? FLOOR_Y - 12 : FLOOR_Y - 20;
  const s = Math.max(w / PLATE_W, h / floorY);
  const figure = Math.min(174 * s, w * 0.34, h * 0.34);
  const spread = Math.min(w * (narrow ? 0.255 : 0.21), 290);
  const mid = w * (narrow ? 0.495 : 0.5);
  return {
    w, h, s, ox: (w - PLATE_W * s) / 2, oy: h - floorY * s, floorY, figure,
    xs: [mid - spread, mid, mid + spread],
    cartX: narrow ? w - 26 : Math.min(w - 84, mid + spread + 250),
    lampX: narrow ? 17 : Math.max(74, mid - spread - 250),
  };
}

export function passengerAnchors(w: number, h: number): PassengerAnchor[] {
  const l = stageLayout(w, h);
  const feet = l.oy + FEET_Y * l.s;
  return l.xs.map((x) => ({ x, top: feet - l.figure * 1.02, figure: l.figure }));
}

export interface PassengerScene { readonly art: ArtId; readonly tint: string; }
export interface SteamPuff { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number; seed: number; }

export interface Outfit {
  readonly coatLight: string;
  readonly coat: string;
  readonly shade: string;
  readonly collar: string;
  readonly legs: string;
  readonly shoe: string;
  readonly skinLight: string;
  readonly skin: string;
  readonly skinShade: string;
  readonly hair: string;
  readonly hairHi: string;
  readonly hat: "beret" | "bowler" | "sun" | "cap";
  readonly hatLight: string;
  readonly hatColor: string;
  readonly hatShade: string;
  readonly long?: boolean;
  readonly scarf?: string;
  readonly scarfShade?: string;
  readonly waistcoat?: string;
  readonly moustache?: boolean;
  readonly skirt?: boolean;
}

export const CAST: readonly Outfit[] = [
  {
    coatLight: "#e6664f", coat: "#d34b37", shade: "#a53122", collar: "#fbf1da",
    legs: "#4d4140", shoe: "#3d2920", skinLight: "#fae0c3", skin: "#f0c7a0", skinShade: "#d9a379",
    hair: "#4d3024", hairHi: "#7a503a", hat: "beret", hatLight: "#de5442", hatColor: "#c2392b", hatShade: "#8f251b",
    long: true, scarf: "#fff7e5", scarfShade: "#e4d2b0", skirt: true,
  },
  {
    coatLight: "#ecc058", coat: "#d89c32", shade: "#a9731b", collar: "#f8ecd0",
    legs: "#5e5a42", shoe: "#422d1e", skinLight: "#f4d0ae", skin: "#e5b58a", skinShade: "#c88f64",
    hair: "#2f241f", hairHi: "#584438", hat: "bowler", hatLight: "#765a45", hatColor: "#584131", hatShade: "#3b2a1f",
    waistcoat: "#385b6a", moustache: true,
  },
  {
    coatLight: "#6eb6ce", coat: "#4a95af", shade: "#327087", collar: "#fdf5e4",
    legs: "#ede0c5", shoe: "#593b2a", skinLight: "#e8b48c", skin: "#d69a6e", skinShade: "#b4764c",
    hair: "#2d2320", hairHi: "#56433a", hat: "sun", hatLight: "#fae7ad", hatColor: "#edd184", hatShade: "#c9a555",
    long: true, skirt: true,
  },
];

export const CONDUCTOR: Outfit = {
  coatLight: "#45689e", coat: "#2f4b78", shade: "#1f3458", collar: "#f9f2e2",
  legs: "#25314a", shoe: "#282220", skinLight: "#f6d4b2", skin: "#e8ba92", skinShade: "#cc966c",
  hair: "#6a4a33", hairHi: "#956c4c", hat: "cap", hatLight: "#405f94", hatColor: "#2b4470", hatShade: "#1c2e4f",
  waistcoat: "#b83c2c",
};

const pathCache = new Map<string, Path2D>();
const pathOf = (d: string): Path2D => {
  let p = pathCache.get(d);
  if (!p) pathCache.set(d, (p = new Path2D(d)));
  return p;
};

export function drawArt(ctx: CanvasRenderingContext2D, art: ArtId, tint: string, cx: number, cy: number, size: number): void {
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.lineWidth = 1.3; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.strokeStyle = INK;
  for (const [kind, d] of ART[art]) {
    const p = pathOf(d);
    if (kind !== "l") { ctx.fillStyle = kind === "t" ? tint : kind === "w" ? "#fffaf0" : INK; ctx.fill(p); }
    if (kind !== "k") ctx.stroke(p);
  }
  ctx.restore();
}

function shape(ctx: CanvasRenderingContext2D, d: string, fill: string | CanvasGradient, lineW: number): void {
  const p = pathOf(d);
  ctx.fillStyle = fill; ctx.fill(p);
  ctx.strokeStyle = INK; ctx.lineWidth = lineW; ctx.stroke(p);
}

/** Tapered shaded sleeve or leg tube with crisp fine espresso ink. */
function drawSleeve(
  ctx: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number,
  wStart: number, wEnd: number, light: string, dark: string, inkW: number,
): void {
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const grad = ctx.createLinearGradient(ax + nx * wStart, ay + ny * wStart, ax - nx * wStart, ay - ny * wStart);
  grad.addColorStop(0, light); grad.addColorStop(1, dark);
  ctx.beginPath();
  ctx.moveTo(ax + nx * wStart, ay + ny * wStart);
  ctx.lineTo(bx + nx * wEnd, by + ny * wEnd);
  ctx.arc(bx, by, wEnd, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
  ctx.lineTo(ax - nx * wStart, ay - ny * wStart);
  ctx.arc(ax, ay, wStart, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
  ctx.closePath();
  ctx.fillStyle = grad; ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = inkW; ctx.stroke();
}

function drawHat(ctx: CanvasRenderingContext2D, o: Outfit, inkW: number): void {
  const hatGrad = ctx.createLinearGradient(-14, -101, 14, -85);
  hatGrad.addColorStop(0, o.hatLight); hatGrad.addColorStop(0.55, o.hatColor); hatGrad.addColorStop(1, o.hatShade);
  if (o.hat === "beret") {
    shape(ctx, "M-12.5-86C-15.5-98-1-103 9.5-97.5c6 3.2 5 8.2.8 9.2-6.2 1.8-15.3.2-22.8-2.2z", hatGrad, inkW);
    ctx.strokeStyle = "rgba(255, 246, 224, 0.45)"; ctx.lineWidth = inkW * 0.9;
    ctx.beginPath(); ctx.moveTo(-7, -95.5); ctx.quadraticCurveTo(0, -98.5, 6.5, -95.8); ctx.stroke();
    ctx.strokeStyle = INK; ctx.lineWidth = inkW;
    ctx.beginPath(); ctx.moveTo(-1, -100); ctx.lineTo(0.2, -103.5); ctx.stroke();
  } else if (o.hat === "bowler") {
    shape(ctx, "M-9.5-88C-10.5-103.5 10.5-103.5 9.5-88z", hatGrad, inkW);
    shape(ctx, "M-9.4-91h18.8v3.2H-9.4z", "#33241c", inkW * 0.85);
    shape(ctx, "M-15.5-88C-8-92.2 8-92.2 15.5-88 9-84.8-9-84.8-15.5-88z", hatGrad, inkW);
    ctx.strokeStyle = "rgba(255, 244, 220, 0.36)"; ctx.lineWidth = inkW * 0.85;
    ctx.beginPath(); ctx.arc(-2.5, -95, 4.5, Math.PI * 1.1, Math.PI * 1.7); ctx.stroke();
  } else if (o.hat === "sun") {
    shape(ctx, "M-9.5-89C-9.5-102 9.5-102 9.5-89z", hatGrad, inkW);
    shape(ctx, "M-9.4-91.8h18.8v3.4H-9.4z", "#cf4532", inkW * 0.85);
    const brimGrad = ctx.createLinearGradient(-21, -89, 21, -84);
    brimGrad.addColorStop(0, o.hatLight); brimGrad.addColorStop(0.6, o.hatColor); brimGrad.addColorStop(1, o.hatShade);
    shape(ctx, "M-21.5-86C-12-93.5 12-93.5 21.5-86 10-81.8-10-81.8-21.5-86z", brimGrad, inkW);
    shape(ctx, "M-12-87.2c-3.5 1.8-5.5 4.2-6.5 6.8l2.6.8c1.4-2.2 3-4.2 5.4-6.2z", "#cf4532", inkW * 0.8);
  } else {
    shape(ctx, "M-11.5-88C-14.5-98.5 14.5-98.5 11.5-88z", hatGrad, inkW);
    shape(ctx, "M-10.2-90.8h20.4v3.4h-20.4z", "#e3b64c", inkW * 0.85);
    shape(ctx, "M-3.5-87C4-88.2 12.5-87 15.8-84 9.5-82.8 2-84-3.5-87z", "#1f2329", inkW);
    ctx.fillStyle = "#f4d06b"; ctx.beginPath(); ctx.arc(0.5, -94, 1.9, 0, Math.PI * 2); ctx.fill();
  }
}

/** Draws one traveller in a 100-unit-tall space with feet at the origin. */
export function drawFigure(
  ctx: CanvasRenderingContext2D, o: Outfit, x: number, y: number, size: number,
  time: number, mood: number, shock: number, prop: PassengerScene | null, lift: number, still: boolean,
): void {
  const k = size / 100;
  const inkW = 1.35 / Math.max(0.85, k);
  const breathe = still ? 0 : Math.sin(time * 1.65 + x * 0.03) * 0.65;
  const headTilt = still ? 0 : Math.sin(time * 0.8 + x * 0.025) * 0.018;
  const hop = Math.abs(Math.sin(mood * Math.PI * 3)) * 9 * mood + shock * 4;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.lineJoin = "round"; ctx.lineCap = "round";

  // Soft two-layer travertine platform contact shadow (sunlight from upper-left).
  const castR = Math.max(12, 26 - hop * 0.5);
  const castGrad = ctx.createRadialGradient(8, 1.2, 2, 8, 1.2, castR);
  castGrad.addColorStop(0, "rgba(74, 48, 22, 0.28)");
  castGrad.addColorStop(0.55, "rgba(96, 62, 28, 0.14)");
  castGrad.addColorStop(1, "rgba(96, 62, 28, 0)");
  ctx.fillStyle = castGrad;
  ctx.beginPath(); ctx.ellipse(8, 1.2, castR, 4.8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(56, 36, 18, 0.24)";
  ctx.beginPath(); ctx.ellipse(-5.5, 0.4, 7.5, 2.2, 0, 0, Math.PI * 2); ctx.ellipse(7, 0.4, 7.8, 2.2, 0, 0, Math.PI * 2); ctx.fill();

  ctx.translate(0, -hop);
  // Legs and footwear.
  drawSleeve(ctx, -6, -27, -6.5, -3.5, 3.6, 2.8, o.legs, "#322925", inkW);
  drawSleeve(ctx, 6, -27, 6.5, -3.5, 3.6, 2.8, o.legs, "#322925", inkW);
  shape(ctx, "M-12.5-4.2h9.8V.9H-13.2C-14.5-1.4-14-3.6-12.5-4.2z", o.shoe, inkW);
  shape(ctx, "M1.8-4.2h7.6c4 .5 5.4 2.6 4.8 5.1H1.8z", o.shoe, inkW);
  ctx.strokeStyle = "rgba(255, 240, 214, 0.28)"; ctx.lineWidth = inkW * 0.7;
  ctx.beginPath(); ctx.moveTo(-10, -2.6); ctx.lineTo(-6, -2.6); ctx.moveTo(5.5, -2.6); ctx.lineTo(10.5, -2.6); ctx.stroke();

  ctx.translate(0, breathe);
  // Back arm.
  const bx = shock > 0 ? -24 : -18.5, by = shock > 0 ? -84 : -37;
  drawSleeve(ctx, -12.5, -59, bx, by, 3.4, 2.6, o.coat, o.shade, inkW);
  ctx.fillStyle = o.skin; ctx.beginPath(); ctx.arc(bx, shock > 0 ? -86.5 : -34.5, 3.1, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = inkW; ctx.stroke();

  // Back hair fall.
  if (o.long) {
    const hairGrad = ctx.createLinearGradient(-15, -84, 11, -60);
    hairGrad.addColorStop(0, o.hairHi); hairGrad.addColorStop(0.55, o.hair); hairGrad.addColorStop(1, "#1e1612");
    shape(ctx, "M-12.5-84C-16.5-70-14.5-61.5-8-60.5h14.5c6-2 6.5-13.5 5-23.5z", hairGrad, inkW);
  }

  // Layered editorial coat with sunlit-to-shaded directional gradient.
  const coatPath = o.skirt
    ? "M-8.5-66C-15.5-64-16.5-55.5-14.2-45.5L-20.5-20.5C-8-15.5 8-15.5 20.5-20.5L14.2-45.5C16.5-55.5 15.5-64 8.5-66z"
    : "M-9.5-66C-16.5-64-17.5-55.5-16.8-45.5L-17.5-23.5C-8-20.2 8-20.2 17.5-23.5L16.8-45.5C17.5-55.5 16.5-64 9.5-66z";
  const coatGrad = ctx.createLinearGradient(-18, -64, 19, -22);
  coatGrad.addColorStop(0, o.coatLight); coatGrad.addColorStop(0.52, o.coat); coatGrad.addColorStop(1, o.shade);
  shape(ctx, coatPath, coatGrad, inkW);

  // Subtle coat fold shadow & lapel/waistcoat tailoring inside clip.
  ctx.save();
  ctx.clip(pathOf(coatPath));
  ctx.fillStyle = "rgba(44, 24, 14, 0.14)";
  ctx.beginPath(); ctx.moveTo(7.5, -67); ctx.quadraticCurveTo(9, -42, 13, -15); ctx.lineTo(24, -15); ctx.lineTo(24, -67); ctx.fill();
  ctx.fillStyle = "rgba(255, 248, 226, 0.16)";
  ctx.beginPath(); ctx.moveTo(-19, -66); ctx.lineTo(-9, -66); ctx.quadraticCurveTo(-11, -43, -14, -16); ctx.lineTo(-22, -16); ctx.fill();
  if (o.skirt) {
    ctx.strokeStyle = "rgba(44, 24, 14, 0.18)"; ctx.lineWidth = inkW * 0.85;
    ctx.beginPath(); ctx.moveTo(-6, -42); ctx.lineTo(-10, -17); ctx.moveTo(7, -42); ctx.lineTo(10.5, -17); ctx.stroke();
  }
  // Collar V-neck & optional waistcoat/shirt.
  shape(ctx, "M-5.5-66.5L0-53.5L5.5-66.5z", o.waistcoat ?? o.collar, inkW * 0.85);
  shape(ctx, "M-8.5-66L-5-55.5L0-53.5L-4.2-65.5z", o.collar, inkW * 0.8);
  shape(ctx, "M8.5-66L5-55.5L0-53.5L4.2-65.5z", o.collar, inkW * 0.8);
  // Belted waist + brass buckle.
  shape(ctx, "M-16-45.8Q0-42.6 16-45.8L16-42.4Q0-39.2-16-42.4z", o.shade, inkW * 0.85);
  ctx.restore();

  // Centre placket, brass buckle, and coat buttons.
  ctx.strokeStyle = INK; ctx.lineWidth = inkW * 0.85;
  ctx.beginPath(); ctx.moveTo(0, -53.5); ctx.lineTo(0, -19.5); ctx.stroke();
  ctx.fillStyle = "#e8be57"; ctx.strokeStyle = INK; ctx.lineWidth = inkW * 0.7;
  ctx.beginPath(); ctx.roundRect(-2.4, -44.2, 4.8, 3.6, 0.9); ctx.fill(); ctx.stroke();
  for (const by of [-50, -36.5, -29.5]) { ctx.beginPath(); ctx.arc(3.4, by, 1.25, 0, Math.PI * 2); ctx.fill(); }

  // Head & expressive Ligne Claire face.
  ctx.save();
  ctx.translate(0, -68);
  ctx.rotate(headTilt);
  ctx.translate(0, 68);
  shape(ctx, "M-3.5-72h7v6.8c-2 1.8-5 1.8-7 0z", o.skinShade, inkW * 0.9);
  const faceGrad = ctx.createLinearGradient(-10, -89, 10, -70);
  faceGrad.addColorStop(0, o.skinLight); faceGrad.addColorStop(0.55, o.skin); faceGrad.addColorStop(1, o.skinShade);
  shape(ctx, "M-10.8-80.2a2.2 2.8 0 1 0 0 5.4", o.skin, inkW * 0.85);
  shape(ctx, "M-10-81C-10-92.2 10-93 10.6-81 10.6-72.8 5.2-68.2.5-68.2-5-68.2-10-72.8-10-81z", faceGrad, inkW);
  // Hair framing + sunlit crown highlight.
  ctx.fillStyle = o.hair;
  ctx.beginPath();
  ctx.moveTo(-10.4, -77.5); ctx.quadraticCurveTo(-11.2, -91.2, 1.2, -90.4);
  ctx.quadraticCurveTo(-3.5, -86.5, -6.5, -82.5); ctx.quadraticCurveTo(-8.2, -79.5, -7.2, -76.5);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = o.hairHi; ctx.lineWidth = inkW * 0.8;
  ctx.beginPath(); ctx.moveTo(-8.2, -84.5); ctx.quadraticCurveTo(-6, -88.8, -1.5, -89.2); ctx.stroke();

  // Warm soft cheek blush gradients.
  for (const [cx, cy, r] of [[-3.4, -75.4, 2.8], [7.8, -75.4, 2.4]] as const) {
    const blush = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    blush.addColorStop(0, "rgba(220, 94, 72, 0.34)"); blush.addColorStop(1, "rgba(220, 94, 72, 0)");
    ctx.fillStyle = blush; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  }

  // Expressive brows, eyes with catchlight spark, refined nose, and warm mouth.
  const blink = !still && Math.sin(time * 0.9 + x * 3) > 0.985;
  ctx.strokeStyle = o.hair; ctx.lineWidth = inkW * 0.85;
  for (const [bx0, bx1] of [[-2.8, 0.2], [4.1, 7.1]] as const) {
    const browLift = shock > 0 ? -1.4 : mood > 0.05 ? -0.6 : 0;
    ctx.beginPath(); ctx.moveTo(bx0, -83.1 + browLift); ctx.quadraticCurveTo((bx0 + bx1) / 2, -84.1 + browLift, bx1, -83 + browLift); ctx.stroke();
  }
  ctx.fillStyle = INK; ctx.strokeStyle = INK; ctx.lineWidth = inkW * 0.95;
  for (const ex of [-1.2, 5.6]) {
    ctx.beginPath();
    if (blink || mood > 0.05) { ctx.arc(ex, -79.3, 1.75, Math.PI * 1.08, -0.08); ctx.stroke(); }
    else {
      const er = shock > 0 ? 1.85 : 1.35;
      ctx.arc(ex, -79.8, er, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fffdf8"; ctx.beginPath(); ctx.arc(ex - 0.45, -80.35, 0.48, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = INK;
    }
  }
  ctx.strokeStyle = "#8a5a42"; ctx.lineWidth = inkW * 0.75;
  ctx.beginPath(); ctx.moveTo(2.9, -79); ctx.quadraticCurveTo(4.9, -76.5, 2.5, -76.1); ctx.stroke();
  if (o.moustache) {
    shape(ctx, "M2.3-74.6C-1.2-76.2-3.4-74-5-74.6-3.4-71.4-.2-71.8 2.3-73.2 4.8-71.8 8.2-71.4 9.5-74.6 7.8-74 5.6-76.2 2.3-74.6z", o.hair, inkW * 0.85);
  } else if (shock > 0) {
    ctx.fillStyle = "#92423a"; ctx.strokeStyle = INK; ctx.lineWidth = inkW * 0.85;
    ctx.beginPath(); ctx.ellipse(2.4, -72.2, 1.5, 2.1, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (mood > 0.12) {
    ctx.fillStyle = "#b55246"; ctx.strokeStyle = INK; ctx.lineWidth = inkW * 0.8;
    ctx.beginPath(); ctx.arc(2.2, -73.8, 2.4, 0.15, Math.PI - 0.15); ctx.closePath(); ctx.fill(); ctx.stroke();
  } else {
    ctx.strokeStyle = "#9c4d40"; ctx.lineWidth = inkW * 0.9;
    ctx.beginPath(); ctx.moveTo(0.2, -73); ctx.quadraticCurveTo(2.4, -71.8, 4.5, -73.2); ctx.stroke();
  }
  drawHat(ctx, o, inkW);
  ctx.restore();

  // Layered flowing knit scarf.
  if (o.scarf) {
    const scarfGrad = ctx.createLinearGradient(-10, -68, 12, -58);
    scarfGrad.addColorStop(0, o.scarf); scarfGrad.addColorStop(1, o.scarfShade ?? o.scarf);
    shape(ctx, "M-9.5-68C-3-62.5 5-62.5 10.5-68l1.6 4.6C6-57.5-5-57.5-11-62.8z", scarfGrad, inkW);
    const sway = Math.round(breathe * 3.5);
    shape(ctx, `M-9.5-64C-16.5-${62 + sway}-20.5-58-25.5-60L-23.5-52.8C-17-51.8-11-55-6-60z`, scarfGrad, inkW);
  }

  // Front arm & held prop.
  if (prop) {
    const py = -47 - lift * 14;
    drawSleeve(ctx, 12.5, -59, 23, py + 6.5, 3.4, 2.6, o.coatLight, o.coat, inkW);
    drawArt(ctx, prop.art, prop.tint, 30.5, py - 3, 27);
    ctx.fillStyle = o.skinLight; ctx.strokeStyle = INK; ctx.lineWidth = inkW;
    ctx.beginPath(); ctx.arc(23.2, py + 7.5, 3.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else {
    drawSleeve(ctx, 12.5, -59, 18.5, -37, 3.4, 2.6, o.coatLight, o.coat, inkW);
    ctx.fillStyle = o.skinLight; ctx.strokeStyle = INK; ctx.lineWidth = inkW;
    ctx.beginPath(); ctx.arc(18.5, -34.5, 3.1, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

/** Shared wheel radius ratio so locomotive driving wheels and coach bogies match at the coupling. */
export const TRAIN_WHEEL_RATIO = 0.106;

function gradV(ctx: CanvasRenderingContext2D, y0: number, y1: number, stops: readonly (readonly [number, string])[]): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  for (const [at, c] of stops) g.addColorStop(at, c);
  return g;
}

function drawRailShadow(ctx: CanvasRenderingContext2D, x: number, rail: number, w: number): void {
  ctx.fillStyle = gradV(ctx, rail - 6, rail + 7, [[0, "rgba(44, 26, 14, 0.42)"], [0.55, "rgba(44, 26, 14, 0.22)"], [1, "rgba(44, 26, 14, 0)"]]);
  ctx.beginPath(); ctx.roundRect(x - 4, rail - 6, w + 8, 13, 6); ctx.fill();
}

function drawWheel(ctx: CanvasRenderingContext2D, cx: number, wy: number, wr: number, angle: number): void {
  const tire = ctx.createRadialGradient(cx - wr * 0.25, wy - wr * 0.25, wr * 0.1, cx, wy, wr);
  tire.addColorStop(0, "#7c8088"); tire.addColorStop(0.75, "#42454c"); tire.addColorStop(1, "#24252a");
  ctx.fillStyle = tire; ctx.beginPath(); ctx.arc(cx, wy, wr, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 1.1; ctx.stroke();
  ctx.fillStyle = "#c43b27"; ctx.beginPath(); ctx.arc(cx, wy, wr * 0.68, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "rgba(255, 244, 224, 0.82)"; ctx.lineWidth = Math.max(0.9, wr * 0.12);
  for (let s = 0; s < 3; s++) {
    const a = (s * Math.PI) / 3 + angle;
    ctx.beginPath(); ctx.moveTo(cx - Math.cos(a) * wr * 0.64, wy - Math.sin(a) * wr * 0.64);
    ctx.lineTo(cx + Math.cos(a) * wr * 0.64, wy + Math.sin(a) * wr * 0.64); ctx.stroke();
  }
  ctx.fillStyle = "#e8bd55"; ctx.beginPath(); ctx.arc(cx, wy, wr * 0.28, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#7b5418"; ctx.lineWidth = 0.85; ctx.stroke();
}

function drawPinstripe(ctx: CanvasRenderingContext2D, x: number, yPos: number, len: number, thickness: number, taper = false): void {
  if (!taper) {
    ctx.fillStyle = "#f7df94"; ctx.fillRect(x, yPos, len, thickness * 0.45);
    ctx.fillStyle = "#c99232"; ctx.fillRect(x, yPos + thickness * 0.45, len, thickness * 0.55);
    ctx.fillStyle = "rgba(74, 46, 14, 0.45)"; ctx.fillRect(x, yPos + thickness, len, 0.9);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x, yPos); ctx.lineTo(x + len * 0.86, yPos); ctx.lineTo(x + len, yPos + thickness * 0.5);
  ctx.lineTo(x + len * 0.86, yPos + thickness); ctx.lineTo(x, yPos + thickness); ctx.closePath();
  ctx.fillStyle = gradV(ctx, yPos, yPos + thickness, [[0, "#fae49c"], [0.55, "#d29936"], [1, "#8e621c"]]);
  ctx.fill();
}

function drawLiveryCrest(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, livery: string): void {
  ctx.fillStyle = livery; ctx.strokeStyle = "#ebd07a"; ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 0.85, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r * 0.85, cy);
  ctx.closePath(); ctx.fill(); ctx.stroke();
}

function drawSteelChassis(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = gradV(ctx, y - 1, y + h, [[0, "#4c4e54"], [0.55, "#2d2f34"], [1, "#1e1f23"]]);
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 3); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 1.1; ctx.stroke();
}

/** Streamlined Art-Deco coach sharing exact wheel size, ink linework, and trim with the locomotive. */
export function drawCarriage(
  ctx: CanvasRenderingContext2D, x: number, rail: number, w: number, eh: number, livery: string, carIndex: number, wheelAngle = 0,
): void {
  const top = rail - eh * 0.905, h = eh * 0.67, belt = top + h * 0.57, roofH = h * 0.175;
  ctx.save(); ctx.lineJoin = "round"; ctx.lineCap = "round";
  drawRailShadow(ctx, x, rail, w);
  drawSteelChassis(ctx, x + 6, top + h - 3, w - 12, eh * 0.115);
  for (const [bx0, bx1] of [[0.09, 0.35], [0.65, 0.91]] as const) {
    ctx.fillStyle = "#383a40"; ctx.beginPath(); ctx.roundRect(x + w * bx0, rail - eh * 0.175, w * (bx1 - bx0), eh * 0.088, 3); ctx.fill();
    ctx.strokeStyle = "#222327"; ctx.lineWidth = 1; ctx.stroke();
  }
  const wr = eh * TRAIN_WHEEL_RATIO, wy = rail - wr * 0.9;
  for (const wx of [0.15, 0.29, 0.71, 0.85]) drawWheel(ctx, x + w * wx, wy, wr, wheelAngle + carIndex * 0.5);

  const body = new Path2D();
  body.roundRect(x, top, w, h, [h * 0.24, h * 0.24, 5, 5]);
  ctx.save(); ctx.clip(body);
  ctx.fillStyle = gradV(ctx, top + roofH, belt, [[0, "#fef7e6"], [0.65, "#f3e5c5"], [1, "#e2ce9f"]]);
  ctx.fillRect(x, top, w, belt - top + 2);
  ctx.fillStyle = gradV(ctx, belt, top + h, [[0, "#dd4f36"], [0.55, "#c33a25"], [1, "#8f2416"]]);
  ctx.fillRect(x, belt, w, top + h - belt);
  ctx.fillStyle = "rgba(255, 226, 182, 0.18)"; ctx.fillRect(x, top + h - 3.5, w, 3.5);
  ctx.fillStyle = gradV(ctx, top, top + roofH, [[0, "#ee7354"], [0.45, "#cf442c"], [1, "#9a2a19"]]);
  ctx.fillRect(x, top, w, roofH);
  ctx.fillStyle = "rgba(255, 246, 224, 0.42)"; ctx.fillRect(x + h * 0.16, top + 2.2, w - h * 0.32, Math.max(2, roofH * 0.22));
  const endShade = ctx.createLinearGradient(x, 0, x + w, 0);
  endShade.addColorStop(0, "rgba(62, 34, 18, 0.20)"); endShade.addColorStop(0.08, "rgba(62, 34, 18, 0)");
  endShade.addColorStop(0.92, "rgba(62, 34, 18, 0)"); endShade.addColorStop(1, "rgba(62, 34, 18, 0.22)");
  ctx.fillStyle = endShade; ctx.fillRect(x, top, w, h);

  drawPinstripe(ctx, x, top + roofH - 1, w, 2.2);
  drawPinstripe(ctx, x, belt - 2.6, w, 2.8);
  drawPinstripe(ctx, x, belt + 2.8, w, 2.1);
  drawPinstripe(ctx, x, belt + 7.2, w, 1.6);
  drawLiveryCrest(ctx, x + w * 0.91, belt + (top + h - belt) * 0.56, Math.min(7, h * 0.085), livery);

  const inset = w * 0.11, span = w - inset * 2;
  const count = Math.max(3, Math.min(5, Math.round(span / 36)));
  const step = span / count, winW = step * 0.66, winH = h * 0.31, winY = top + roofH + h * 0.065;
  for (let i = 0; i < count; i++) {
    const wx = x + inset + step * i + (step - winW) / 2, archR = Math.min(winW * 0.38, winH * 0.42);
    const winPath = new Path2D(); winPath.roundRect(wx, winY, winW, winH, [archR, archR, 2.5, 2.5]);
    ctx.fillStyle = gradV(ctx, winY, winY + winH, [[0, "#f9dfa0"], [0.45, "#df9f4f"], [1, "#7b4926"]]);
    ctx.fill(winPath);
    ctx.save(); ctx.clip(winPath);
    if ((carIndex * 5 + i) % 3 !== 1) {
      const sx = wx + winW * ((carIndex + i) % 2 ? 0.38 : 0.62), sy = winY + winH;
      ctx.fillStyle = "rgba(74, 40, 22, 0.38)";
      ctx.beginPath(); ctx.arc(sx, sy - winH * 0.48, winH * 0.18, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(sx, sy + winH * 0.04, winW * 0.34, winH * 0.36, 0, Math.PI, 0); ctx.fill();
    }
    ctx.fillStyle = "rgba(58, 30, 14, 0.32)"; ctx.fillRect(wx, winY, winW, winH * 0.14);
    ctx.fillStyle = "rgba(255, 252, 240, 0.34)";
    ctx.beginPath(); ctx.moveTo(wx + winW * 0.14, winY + winH); ctx.lineTo(wx + winW * 0.44, winY);
    ctx.lineTo(wx + winW * 0.60, winY); ctx.lineTo(wx + winW * 0.30, winY + winH); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "#d9a949"; ctx.lineWidth = 1.7; ctx.stroke(winPath);
    ctx.strokeStyle = "rgba(44, 34, 27, 0.62)"; ctx.lineWidth = 0.75; ctx.stroke(winPath);
  }
  for (const dx of [x + w * 0.032, x + w * 0.915]) {
    ctx.strokeStyle = "rgba(44, 34, 27, 0.42)"; ctx.lineWidth = 0.9;
    ctx.strokeRect(dx, top + roofH + 2, w * 0.052, h - roofH - 5);
    ctx.fillStyle = "#e8be57"; ctx.fillRect(dx + w * 0.041, belt - 10, 1.5, 16);
  }
  ctx.restore();
  ctx.strokeStyle = INK; ctx.lineWidth = 1.25; ctx.stroke(body);
  ctx.restore();
}

/** Unified Art-Deco streamlined vermilion-and-cream locomotive in the exact Ligne Claire style of the coaches. */
export function drawLocomotive(
  ctx: CanvasRenderingContext2D, x: number, rail: number, w: number, eh: number, livery: string, wheelAngle = 0, time = 0,
): void {
  const top = rail - eh * 0.905, h = eh * 0.67, belt = top + h * 0.57, roofH = h * 0.175;
  const wr = eh * TRAIN_WHEEL_RATIO, wy = rail - wr * 0.9;
  ctx.save(); ctx.lineJoin = "round"; ctx.lineCap = "round";
  drawRailShadow(ctx, x, rail, w);
  drawSteelChassis(ctx, x + 5, top + h - 3, w * 0.83, eh * 0.115);

  // Vermilion-and-brass slatted cowcatcher (pilot) at the front prow.
  const pilot = new Path2D();
  pilot.moveTo(x + w * 0.84, top + h - 2); pilot.lineTo(x + w * 0.91, top + h - 2);
  pilot.lineTo(x + w * 0.99, rail - 2); pilot.lineTo(x + w * 0.84, rail - 2); pilot.closePath();
  ctx.fillStyle = gradV(ctx, top + h, rail, [[0, "#d74931"], [1, "#9a2617"]]); ctx.fill(pilot);
  ctx.strokeStyle = "#ecc96d"; ctx.lineWidth = 1.5;
  for (let i = 1; i <= 3; i++) {
    const t = i / 4, py = top + h - 2 + (rail - top - h) * t;
    ctx.beginPath(); ctx.moveTo(x + w * 0.855, py); ctx.lineTo(x + w * (0.91 + 0.075 * t), py); ctx.stroke();
  }
  ctx.strokeStyle = INK; ctx.lineWidth = 1.15; ctx.stroke(pilot);

  // Three main driving wheels (exact coach diameter) + leading wheel + animated brass siderod.
  const drivers = [x + w * 0.17, x + w * 0.37, x + w * 0.57] as const;
  for (const cx of drivers) drawWheel(ctx, cx, wy, wr, wheelAngle);
  const leadR = wr * 0.84;
  drawWheel(ctx, x + w * 0.77, rail - leadR * 0.9, leadR, wheelAngle * (wr / leadR));
  const rodOffX = Math.cos(wheelAngle) * wr * 0.38, rodY = wy + Math.sin(wheelAngle) * wr * 0.38;
  const rodH = Math.max(3.6, wr * 0.25);
  ctx.fillStyle = gradV(ctx, rodY - rodH / 2, rodY + rodH / 2, [[0, "#fae59d"], [0.5, "#d29934"], [1, "#895c16"]]);
  ctx.beginPath(); ctx.roundRect(drivers[0] + rodOffX - rodH * 0.6, rodY - rodH / 2, drivers[2] - drivers[0] + rodH * 1.2, rodH, rodH / 2);
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 0.95; ctx.stroke();
  for (const cx of drivers) {
    ctx.fillStyle = "#f7df94"; ctx.beginPath(); ctx.arc(cx + rodOffX, rodY, rodH * 0.44, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 0.8; ctx.stroke();
  }

  // Streamlined boiler dorsal cowling, brass steam whistle, and flared brass smokestack (at x + 0.725w).
  ctx.fillStyle = gradV(ctx, top - eh * 0.055, top + 2, [[0, "#f07a5a"], [0.55, "#cf442c"], [1, "#9a2a19"]]);
  ctx.beginPath();
  ctx.moveTo(x + w * 0.22, top + 2); ctx.quadraticCurveTo(x + w * 0.25, top - eh * 0.052, x + w * 0.31, top - eh * 0.052);
  ctx.lineTo(x + w * 0.69, top - eh * 0.048); ctx.quadraticCurveTo(x + w * 0.74, top - eh * 0.04, x + w * 0.76, top + 4);
  ctx.closePath(); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.15; ctx.stroke();

  const whX = x + w * 0.365, whW = Math.max(4, w * 0.02), whH = eh * 0.068;
  ctx.fillStyle = "#e6bc57"; ctx.beginPath(); ctx.roundRect(whX - whW / 2, top - eh * 0.048 - whH, whW, whH + 2, 2);
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.stroke();

  const stX = x + w * 0.725, stTopY = rail - eh * 1.005, stNeckW = Math.max(10, w * 0.058), stLipW = stNeckW * 1.38;
  const stackGrad = ctx.createLinearGradient(stX - stLipW / 2, 0, stX + stLipW / 2, 0);
  stackGrad.addColorStop(0, "#b07a24"); stackGrad.addColorStop(0.32, "#fbe8a4"); stackGrad.addColorStop(0.7, "#d39c38"); stackGrad.addColorStop(1, "#7b5214");
  ctx.fillStyle = stackGrad;
  ctx.beginPath();
  ctx.moveTo(stX - stNeckW / 2, top + 3); ctx.lineTo(stX - stNeckW * 0.46, stTopY + 5); ctx.lineTo(stX - stLipW / 2, stTopY + 2);
  ctx.lineTo(stX + stLipW / 2, stTopY + 2); ctx.lineTo(stX + stNeckW * 0.46, stTopY + 5); ctx.lineTo(stX + stNeckW / 2, top + 3);
  ctx.closePath(); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.15; ctx.stroke();
  ctx.fillStyle = "#f9e39a"; ctx.beginPath(); ctx.roundRect(stX - stLipW / 2 - 1, stTopY, stLipW + 2, 4.2, 2);
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.05; ctx.stroke();

  // Streamlined Art-Deco body silhouette matching the coach seam on the left.
  const body = new Path2D();
  body.moveTo(x, top + h - 5); body.lineTo(x, top + h * 0.24); body.quadraticCurveTo(x, top, x + h * 0.24, top);
  body.lineTo(x + w * 0.65, top);
  body.bezierCurveTo(x + w * 0.85, top, x + w * 0.96, top + h * 0.26, x + w * 0.965, top + h * 0.57);
  body.bezierCurveTo(x + w * 0.965, top + h * 0.8, x + w * 0.92, top + h, x + w * 0.85, top + h);
  body.lineTo(x + 5, top + h); body.quadraticCurveTo(x, top + h, x, top + h - 5); body.closePath();

  ctx.save(); ctx.clip(body);
  ctx.fillStyle = gradV(ctx, top, top + h, [[0, "#ee7354"], [0.26, "#dc4d34"], [0.7, "#c33a25"], [1, "#8f2416"]]);
  ctx.fillRect(x, top, w, h);
  // Warm cream upper swoop band continuing seamlessly from the coaches.
  ctx.fillStyle = gradV(ctx, top + roofH, belt, [[0, "#fef7e6"], [0.65, "#f3e5c5"], [1, "#e2ce9f"]]);
  ctx.beginPath();
  ctx.moveTo(x, top + roofH); ctx.lineTo(x + w * 0.26, top + roofH);
  ctx.quadraticCurveTo(x + w * 0.34, top + roofH + h * 0.14, x + w * 0.46, top + roofH + h * 0.16);
  ctx.lineTo(x + w * 0.86, top + roofH + h * 0.2); ctx.lineTo(x + w * 0.91, belt - 3);
  ctx.lineTo(x + w * 0.86, belt + 1); ctx.lineTo(x, belt + 1); ctx.closePath(); ctx.fill();

  // Matching curved vermilion roof + sunlit roof highlight streak + nose shoulder highlight.
  ctx.fillStyle = gradV(ctx, top, top + roofH, [[0, "#ee7354"], [0.45, "#cf442c"], [1, "#9a2a19"]]);
  ctx.fillRect(x, top, w * 0.78, roofH);
  ctx.fillStyle = "rgba(255, 246, 224, 0.45)"; ctx.fillRect(x + h * 0.16, top + 2.2, w * 0.56, Math.max(2, roofH * 0.22));
  ctx.strokeStyle = "rgba(255, 248, 228, 0.42)"; ctx.lineWidth = Math.max(2.5, h * 0.04);
  ctx.beginPath(); ctx.moveTo(x + w * 0.72, top + roofH * 0.45); ctx.quadraticCurveTo(x + w * 0.87, top + h * 0.14, x + w * 0.92, top + h * 0.34); ctx.stroke();

  const seamShade = ctx.createLinearGradient(x, 0, x + w * 0.12, 0);
  seamShade.addColorStop(0, "rgba(62, 34, 18, 0.20)"); seamShade.addColorStop(1, "rgba(62, 34, 18, 0)");
  ctx.fillStyle = seamShade; ctx.fillRect(x, top, w * 0.14, h);
  ctx.fillStyle = "rgba(255, 226, 182, 0.18)"; ctx.fillRect(x, top + h - 3.5, w, 3.5);

  drawPinstripe(ctx, x, top + roofH - 1, w * 0.27, 2.2);
  drawPinstripe(ctx, x, belt - 2.6, w * 0.72, 2.8, true);
  drawPinstripe(ctx, x, belt + 2.8, w * 0.8, 2.1, true);
  drawPinstripe(ctx, x, belt + 7.2, w * 0.74, 1.6, true);
  drawLiveryCrest(ctx, x + w * 0.14, belt + (top + h - belt) * 0.58, Math.min(7, h * 0.085), livery);

  // Brass-framed engineer cab window aligned with coach windows.
  const winX = x + w * 0.058, winY = top + roofH + h * 0.065, winW = w * 0.155, winH = h * 0.31;
  const cabWin = new Path2D(); cabWin.roundRect(winX, winY, winW, winH, [4, 4, 2.5, 2.5]);
  ctx.fillStyle = gradV(ctx, winY, winY + winH, [[0, "#b8d7e6"], [0.45, "#5b89a6"], [1, "#33536b"]]);
  ctx.fill(cabWin);
  ctx.save(); ctx.clip(cabWin);
  ctx.fillStyle = "rgba(38, 30, 28, 0.45)";
  ctx.beginPath(); ctx.arc(winX + winW * 0.58, winY + winH * 0.56, winH * 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(winX + winW * 0.54, winY + winH * 1.02, winW * 0.34, winH * 0.36, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = "rgba(255, 252, 240, 0.38)";
  ctx.beginPath(); ctx.moveTo(winX + winW * 0.16, winY + winH); ctx.lineTo(winX + winW * 0.44, winY);
  ctx.lineTo(winX + winW * 0.62, winY); ctx.lineTo(winX + winW * 0.34, winY + winH); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "#d9a949"; ctx.lineWidth = 1.7; ctx.stroke(cabWin);
  ctx.strokeStyle = "rgba(44, 34, 27, 0.62)"; ctx.lineWidth = 0.75; ctx.stroke(cabWin);
  ctx.fillStyle = "#e8be57"; ctx.fillRect(x + w * 0.025, belt - 11, 1.8, 22);
  ctx.restore();
  ctx.strokeStyle = INK; ctx.lineWidth = 1.25; ctx.stroke(body);

  // Glowing brass headlamp with gentle warm light beam on the streamlined prow.
  const hx = x + w * 0.952, hy = top + h * 0.43, hr = Math.max(6, h * 0.115);
  const pulse = 0.88 + Math.sin(time * 3.2) * 0.12, beamLen = w * 0.42;
  const beam = ctx.createLinearGradient(hx, hy, hx + beamLen, hy);
  beam.addColorStop(0, `rgba(255, 240, 174, ${0.34 * pulse})`);
  beam.addColorStop(0.55, `rgba(255, 236, 162, ${0.12 * pulse})`);
  beam.addColorStop(1, "rgba(255, 236, 162, 0)");
  ctx.fillStyle = beam;
  ctx.beginPath(); ctx.moveTo(hx + hr * 0.2, hy - hr * 0.75); ctx.lineTo(hx + beamLen, hy - hr * 3.2);
  ctx.lineTo(hx + beamLen, hy + hr * 3.2); ctx.lineTo(hx + hr * 0.2, hy + hr * 0.75); ctx.closePath(); ctx.fill();

  ctx.fillStyle = gradV(ctx, hy - hr, hy + hr, [[0, "#fae7a4"], [0.55, "#d29934"], [1, "#865816"]]);
  ctx.beginPath(); ctx.ellipse(hx - hr * 0.25, hy, hr * 0.85, hr, 0, Math.PI * 0.5, Math.PI * 1.5);
  ctx.lineTo(hx + hr * 0.35, hy - hr * 0.92); ctx.lineTo(hx + hr * 0.35, hy + hr * 0.92); ctx.closePath();
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.15; ctx.stroke();
  ctx.fillStyle = "#fff8dc"; ctx.beginPath(); ctx.ellipse(hx + hr * 0.35, hy, hr * 0.42, hr * 0.88, 0, 0, Math.PI * 2);
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.05; ctx.stroke();
  const halo = ctx.createRadialGradient(hx + hr * 0.45, hy, 1, hx + hr * 0.45, hy, hr * 2.4);
  halo.addColorStop(0, `rgba(255, 246, 198, ${0.65 * pulse})`); halo.addColorStop(1, "rgba(255, 232, 148, 0)");
  ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(hx + hr * 0.45, hy, hr * 2.4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** Pleated vestibule bellows visually coupling two adjacent cars. */
export function drawCoupler(ctx: CanvasRenderingContext2D, x: number, rail: number, eh: number): void {
  const top = rail - eh * 0.77, h = eh * 0.49;
  ctx.save();
  ctx.fillStyle = "#3a312b";
  ctx.fillRect(x - 4, top, 9, h);
  ctx.strokeStyle = "rgba(255, 240, 214, 0.18)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x - 1, top + 2); ctx.lineTo(x - 1, top + h - 2); ctx.moveTo(x + 2, top + 2); ctx.lineTo(x + 2, top + h - 2); ctx.stroke();
  ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.strokeRect(x - 4, top, 9, h);
  ctx.restore();
}

/** Soft translucent radial-gradient vapor wisps drifting above the locomotive stack. */
export function drawSteamPuffs(ctx: CanvasRenderingContext2D, puffs: readonly SteamPuff[]): void {
  if (puffs.length === 0) return;
  ctx.save();
  for (const p of puffs) {
    const u = Math.min(1, p.life / p.max);
    const alpha = Math.min(1, u / 0.16) * Math.pow(1 - u, 1.35) * 0.42;
    if (alpha < 0.01) continue;
    const stretch = 1 + u * 0.32;
    const r = p.r * (0.78 + u * 0.68);
    // Warm-ivory sunlit primary wisp + gentle offset secondary lobe for volumetric depth.
    for (const [ox, oy, scale, tint] of [
      [-r * 0.18, -r * 0.12, 1.0, [255, 251, 242]],
      [r * 0.22, r * 0.14, 0.82, [242, 230, 208]],
    ] as const) {
      ctx.save();
      ctx.translate(p.x + ox * (p.seed > 0.5 ? 1 : -1), p.y + oy);
      ctx.scale(stretch, 1);
      const rad = r * scale;
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rad);
      g.addColorStop(0, `rgba(${tint[0]}, ${tint[1]}, ${tint[2]}, ${alpha})`);
      g.addColorStop(0.5, `rgba(${tint[0]}, ${tint[1]}, ${tint[2]}, ${alpha * 0.42})`);
      g.addColorStop(1, `rgba(${tint[0]}, ${tint[1]}, ${tint[2]}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, rad, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}

export function drawCroissant(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number): void {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot); ctx.scale(r / 10, r / 10);
  ctx.lineJoin = "round";
  const grad = ctx.createLinearGradient(-10, -8, 10, 6);
  grad.addColorStop(0, "#f5be54"); grad.addColorStop(0.6, "#e39832"); grad.addColorStop(1, "#be6f1c");
  shape(ctx, "M-13 6C-14-10 14-10 13 6 10 5.5 8 4 6.5 2.5 3 4-3 4-6.5 2.5-8 4-10 5.5-13 6z", grad, 1.15);
  ctx.strokeStyle = INK; ctx.lineWidth = 0.95; ctx.beginPath();
  for (const u of [-1, 0, 1]) { ctx.moveTo(u * 5.4 - 1, -4.6 + Math.abs(u)); ctx.quadraticCurveTo(u * 4 + 1.4, -1, u * 3.6, 2.8); }
  ctx.stroke();
  ctx.restore();
}
