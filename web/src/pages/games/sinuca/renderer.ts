// HDPI Canvas 2D renderer for Etude Sinuca.
// Caches the static felt/wood/pocket table surface offscreen for locked 60fps on iPad Safari,
// renders 3D-rolling phenolic balls using each ball's quaternion, ghost-ball aim guides, and tapered cue stick.

import { drawSinucaFx, type SinucaFxState } from "./fx";
import {
  BALL_R,
  BALL_STYLES,
  CORNER_MOUTH_GAP,
  FELT_PALETTES,
  FOOT_SPOT_X,
  FOOT_SPOT_Y,
  HEAD_STRING_X,
  POCKETS,
  RAIL_THICKNESS,
  SIDE_MOUTH_GAP,
  TABLE_H,
  TABLE_W,
  type AimPreview,
  type Ball,
  type FeltTheme,
  type Quat,
  type TurnPhase,
  type Vec2,
} from "./types";

export const FULL_W = TABLE_W + RAIL_THICKNESS * 2;
export const FULL_H = TABLE_H + RAIL_THICKNESS * 2;

export interface RenderOptions {
  balls: readonly Ball[];
  felt: FeltTheme;
  portrait: boolean;
  phase: TurnPhase;
  kitchenOnly: boolean;
  aim: AimPreview | null;
  cueAngle: number;
  pullback: number; // 0..1
  legalTargetIds: readonly number[];
  showCue: boolean;
  ballInHandPos?: Vec2 | null;
  /** Offset in CSS pixels where the table outer frame starts inside the canvas. */
  offsetX: number;
  offsetY: number;
  scale: number;
  /** Strike recoil progress (0 = idle, >0 = brief forward thrust after shooting). */
  strikeFlash: number;
  fx?: SinucaFxState | null;
  /** Optional custom cue stick length (shorter on hub thumbnail previews so it stays cleanly inside the frame). */
  cueLength?: number;
}

const tableCache = new Map<string, HTMLCanvasElement>();

/** Rotates local unit vector (vx, vy, vz) by unit quaternion q. */
function rotateVecByQuat(q: Quat, vx: number, vy: number, vz: number): [number, number, number] {
  const tx = 2 * (q.y * vz - q.z * vy);
  const ty = 2 * (q.z * vx - q.x * vz);
  const tz = 2 * (q.x * vy - q.y * vx);
  return [
    vx + q.w * tx + (q.y * tz - q.z * ty),
    vy + q.w * ty + (q.z * tx - q.x * tz),
    vz + q.w * tz + (q.x * ty - q.y * tx),
  ];
}

/** Builds and caches the static hardwood rails, brass inlays, woven felt, lines, and pockets. */
function getCachedTableCanvas(felt: FeltTheme, dpr: number): HTMLCanvasElement {
  const bucketDpr = Math.min(2.5, Math.max(1, Math.round(dpr * 2) / 2));
  const key = `${felt}@${bucketDpr}`;
  const hit = tableCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(FULL_W * bucketDpr);
  canvas.height = Math.round(FULL_H * bucketDpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  ctx.scale(bucketDpr, bucketDpr);
  const pal = FELT_PALETTES[felt];

  // 1. Outer hardwood frame with rounded corners and subtle bevel.
  ctx.save();
  roundRectPath(ctx, 0, 0, FULL_W, FULL_H, 28);
  const woodGrad = ctx.createLinearGradient(0, 0, 0, FULL_H);
  woodGrad.addColorStop(0, pal.woodHighlight);
  woodGrad.addColorStop(0.18, pal.woodInner);
  woodGrad.addColorStop(0.84, pal.woodOuter);
  woodGrad.addColorStop(1, "#1e130c");
  ctx.fillStyle = woodGrad;
  ctx.fill();

  // Subtle wood grain lines along the rails.
  ctx.clip();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.035)";
  ctx.lineWidth = 1;
  for (let i = 6; i < FULL_H; i += 7) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(FULL_W, i);
    ctx.stroke();
  }
  ctx.restore();

  // Outer brass-tinted frame edge highlight.
  ctx.save();
  roundRectPath(ctx, 1.5, 1.5, FULL_W - 3, FULL_H - 3, 27);
  ctx.strokeStyle = "rgba(255, 236, 200, 0.14)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // Corner metallic brass plates.
  const corners = [
    { x: 0, y: 0, sx: 1, sy: 1 },
    { x: FULL_W, y: 0, sx: -1, sy: 1 },
    { x: 0, y: FULL_H, sx: 1, sy: -1 },
    { x: FULL_W, y: FULL_H, sx: -1, sy: -1 },
  ];
  for (const c of corners) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(c.sx, c.sy);
    ctx.beginPath();
    ctx.moveTo(0, 26);
    ctx.arcTo(0, 0, 26, 0, 26);
    ctx.lineTo(68, 0);
    ctx.lineTo(54, 16);
    ctx.lineTo(16, 16);
    ctx.lineTo(16, 54);
    ctx.lineTo(0, 68);
    ctx.closePath();
    const brass = ctx.createLinearGradient(0, 0, 62, 62);
    brass.addColorStop(0, "#b99a67");
    brass.addColorStop(0.5, "#8a6d42");
    brass.addColorStop(1, "#5d4628");
    ctx.fillStyle = brass;
    ctx.fill();
    ctx.restore();
  }

  // Side pocket brass plates.
  for (const py of [0, FULL_H - 15]) {
    const brassSide = ctx.createLinearGradient(FULL_W / 2 - 36, py, FULL_W / 2 + 36, py + 15);
    brassSide.addColorStop(0, "#6d5533");
    brassSide.addColorStop(0.5, "#b39463");
    brassSide.addColorStop(1, "#6d5533");
    ctx.fillStyle = brassSide;
    roundRectPath(ctx, FULL_W / 2 - 34, py, 68, 15, 4);
    ctx.fill();
  }

  // 2. Recessed cushion trough & baize felt playfield.
  ctx.save();
  ctx.translate(RAIL_THICKNESS, RAIL_THICKNESS);

  // Outer pocket recess dark surround.
  roundRectPath(ctx, -12, -12, TABLE_W + 24, TABLE_H + 24, 14);
  ctx.fillStyle = pal.cushionInner;
  ctx.fill();

  // Cushion banks (beveled green/slate/navy rubber along all 6 rail segments).
  drawCushionBanks(ctx, pal.cushion, pal.cushionInner);

  // Main felt surface with overhead lamp vignette gradient.
  ctx.save();
  roundRectPath(ctx, 0, 0, TABLE_W, TABLE_H, 6);
  const feltGrad = ctx.createRadialGradient(
    TABLE_W * 0.5,
    TABLE_H * 0.48,
    40,
    TABLE_W * 0.5,
    TABLE_H * 0.5,
    TABLE_W * 0.62,
  );
  feltGrad.addColorStop(0, pal.feltCenter);
  feltGrad.addColorStop(0.68, pal.feltBase);
  feltGrad.addColorStop(1, pal.feltEdge);
  ctx.fillStyle = feltGrad;
  ctx.fill();

  // Deterministic woven baize micro-grain (subtle organic texture, never noisy).
  ctx.clip();
  ctx.fillStyle = "rgba(255, 255, 255, 0.018)";
  let seed = 1337;
  for (let i = 0; i < 2400; i++) {
    seed = (seed * 16807) % 2147483647;
    const gx = (seed % 1000);
    seed = (seed * 16807) % 2147483647;
    const gy = (seed % 500);
    ctx.fillRect(gx, gy, 1.5, 1.5);
  }

  // Soft inset rail shadow cast onto felt edges.
  const topShadow = ctx.createLinearGradient(0, 0, 0, 18);
  topShadow.addColorStop(0, "rgba(0,0,0,0.34)");
  topShadow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = topShadow;
  ctx.fillRect(0, 0, TABLE_W, 18);

  const botShadow = ctx.createLinearGradient(0, TABLE_H, 0, TABLE_H - 16);
  botShadow.addColorStop(0, "rgba(0,0,0,0.28)");
  botShadow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = botShadow;
  ctx.fillRect(0, TABLE_H - 16, TABLE_W, 16);

  const leftShadow = ctx.createLinearGradient(0, 0, 18, 0);
  leftShadow.addColorStop(0, "rgba(0,0,0,0.3)");
  leftShadow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = leftShadow;
  ctx.fillRect(0, 0, 18, TABLE_H);

  const rightShadow = ctx.createLinearGradient(TABLE_W, 0, TABLE_W - 18, 0);
  rightShadow.addColorStop(0, "rgba(0,0,0,0.3)");
  rightShadow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = rightShadow;
  ctx.fillRect(TABLE_W - 18, 0, 18, TABLE_H);

  // Head string (baulk line) & foot/head spots.
  ctx.strokeStyle = pal.lineColor;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(HEAD_STRING_X, 14);
  ctx.lineTo(HEAD_STRING_X, TABLE_H - 14);
  ctx.stroke();

  // Subtle head-string D arc (classic snooker/sinuca touch).
  ctx.beginPath();
  ctx.arc(HEAD_STRING_X, TABLE_H * 0.5, 68, Math.PI * 0.5, Math.PI * 1.5);
  ctx.stroke();

  ctx.fillStyle = pal.lineColor;
  for (const sx of [HEAD_STRING_X, FOOT_SPOT_X]) {
    ctx.beginPath();
    ctx.arc(sx, FOOT_SPOT_Y, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 3. Six deep leather-lined pockets.
  for (const p of POCKETS) {
    // Leather collar lip.
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r + 4.5, 0, Math.PI * 2);
    ctx.fillStyle = "#16110e";
    ctx.fill();

    // Deep dark pocket hole.
    const hole = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, p.r);
    hole.addColorStop(0, "#050506");
    hole.addColorStop(0.75, "#0b0b0d");
    hole.addColorStop(1, "#1e1a17");
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = hole;
    ctx.fill();

    // Subtle rim bevel.
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r + 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255, 240, 210, 0.12)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // 4. Mother-of-pearl diamond sights embedded on the wooden rails.
  ctx.fillStyle = "rgba(235, 224, 198, 0.72)";
  const longSights = [1 / 8, 2 / 8, 3 / 8, 5 / 8, 6 / 8, 7 / 8];
  for (const f of longSights) {
    drawDiamond(ctx, TABLE_W * f, -RAIL_THICKNESS * 0.52, 4.2);
    drawDiamond(ctx, TABLE_W * f, TABLE_H + RAIL_THICKNESS * 0.52, 4.2);
  }
  const shortSights = [1 / 4, 2 / 4, 3 / 4];
  for (const f of shortSights) {
    drawDiamond(ctx, -RAIL_THICKNESS * 0.52, TABLE_H * f, 4.2);
    drawDiamond(ctx, TABLE_W + RAIL_THICKNESS * 0.52, TABLE_H * f, 4.2);
  }

  ctx.restore();

  tableCache.set(key, canvas);
  return canvas;
}

function drawCushionBanks(ctx: CanvasRenderingContext2D, fill: string, edge: string): void {
  const c = 11;
  const g = CORNER_MOUTH_GAP;
  const s = SIDE_MOUTH_GAP;
  const half = TABLE_W / 2;

  const polys: Vec2[][] = [
    // Top-left segment
    [{ x: g - 2, y: -c }, { x: half - s + 2, y: -c }, { x: half - s - 5, y: 0 }, { x: g + 5, y: 0 }],
    // Top-right segment
    [{ x: half + s - 2, y: -c }, { x: TABLE_W - g + 2, y: -c }, { x: TABLE_W - g - 5, y: 0 }, { x: half + s + 5, y: 0 }],
    // Bottom-left segment
    [{ x: g - 2, y: TABLE_H + c }, { x: half - s + 2, y: TABLE_H + c }, { x: half - s - 5, y: TABLE_H }, { x: g + 5, y: TABLE_H }],
    // Bottom-right segment
    [{ x: half + s - 2, y: TABLE_H + c }, { x: TABLE_W - g + 2, y: TABLE_H + c }, { x: TABLE_W - g - 5, y: TABLE_H }, { x: half + s + 5, y: TABLE_H }],
    // Left segment
    [{ x: -c, y: g - 2 }, { x: -c, y: TABLE_H - g + 2 }, { x: 0, y: TABLE_H - g - 5 }, { x: 0, y: g + 5 }],
    // Right segment
    [{ x: TABLE_W + c, y: g - 2 }, { x: TABLE_W + c, y: TABLE_H - g + 2 }, { x: TABLE_W, y: TABLE_H - g - 5 }, { x: TABLE_W, y: g + 5 }],
  ];

  for (const poly of polys) {
    ctx.beginPath();
    ctx.moveTo(poly[0].x, poly[0].y);
    for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

function drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 0.72, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r * 0.72, y);
  ctx.closePath();
  ctx.fill();
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Draws a single 3D-shaded, quaternion-rolling billiard ball on the playfield. */
export function drawBall(
  ctx: CanvasRenderingContext2D,
  ball: Ball,
  portrait: boolean,
  isTargetHighlight: boolean,
): void {
  if (ball.potted && ball.sinkProgress >= 1) return;
  const style = BALL_STYLES[ball.id] ?? BALL_STYLES[1];
  const shrink = ball.potted ? Math.max(0.28, 1 - ball.sinkProgress * 0.68) : 1;
  const alpha = ball.potted ? Math.max(0, 1 - ball.sinkProgress * 0.95) : 1;
  const r = BALL_R * shrink;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Ground contact shadow.
  if (!ball.potted) {
    ctx.beginPath();
    ctx.ellipse(ball.x + 2.4, ball.y + 3.4, r * 1.04, r * 0.96, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.38)";
    ctx.fill();
  }

  // Subtle legal-target ring when aiming (quiet, tasteful, never neon).
  if (isTargetHighlight && !ball.potted) {
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, r + 3.2, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(246, 243, 235, 0.36)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  ctx.translate(ball.x, ball.y);

  // Clip sphere body.
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.clip();

  if (style.stripe) {
    // Ivory base + 3D-projected colored equatorial stripe band.
    ctx.fillStyle = "#f4f1e6";
    ctx.fillRect(-r, -r, r * 2, r * 2);

    const [ax, ay, az] = rotateVecByQuat(ball.quat, 0, 1, 0);
    const bandAngle = Math.atan2(ay, ax);
    const tilt = Math.min(0.95, Math.abs(az));
    ctx.save();
    ctx.rotate(bandAngle);
    ctx.fillStyle = style.color;
    // As the pole tilts toward camera, the stripe curves smoothly across the sphere.
    const bandWidth = r * (1.06 - tilt * 0.25);
    const offset = az * r * 0.42;
    ctx.fillRect(-r * 1.4, offset - bandWidth * 0.5, r * 2.8, bandWidth);
    ctx.restore();
  } else {
    ctx.fillStyle = style.color;
    ctx.fillRect(-r, -r, r * 2, r * 2);
  }

  // Numbered white medallion projected via the ball's quaternion Z axis.
  if (ball.id > 0) {
    let [nx, ny, nz] = rotateVecByQuat(ball.quat, 0, 0, 1);
    // Use opposite pole when front medallion rolls to the underside (like real two-sided pool balls!).
    if (nz < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    if (nz > 0.16) {
      const mx = nx * r * 0.86;
      const my = ny * r * 0.86;
      const mr = r * 0.45 * (0.62 + 0.38 * nz);
      ctx.save();
      ctx.translate(mx, my);
      ctx.beginPath();
      ctx.arc(0, 0, mr, 0, Math.PI * 2);
      ctx.fillStyle = "#f8f6ef";
      ctx.fill();

      // Keep numeral readable upright in both landscape and portrait.
      if (portrait) ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = "#16171a";
      ctx.font = `700 ${Math.max(7.5, mr * 1.24)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(ball.id), 0, 0.5);
      ctx.restore();
    }
  } else {
    // Cue ball training red dot (subtle pro cue dot showing real roll!).
    const [dx, dy, dz] = rotateVecByQuat(ball.quat, 0, 0, 1);
    if (dz > 0.1) {
      ctx.beginPath();
      ctx.arc(dx * r * 0.84, dy * r * 0.84, r * 0.14 * (0.6 + 0.4 * dz), 0, Math.PI * 2);
      ctx.fillStyle = "rgba(196, 52, 46, 0.82)";
      ctx.fill();
    }
  }

  // Spherical ambient shading & top-left overhead lamp specular highlight.
  const lx = portrait ? 0.34 : -0.34;
  const ly = portrait ? -0.34 : -0.34;
  const shade = ctx.createRadialGradient(lx * r, ly * r, r * 0.08, 0, 0, r * 1.06);
  shade.addColorStop(0, "rgba(255, 255, 255, 0.32)");
  shade.addColorStop(0.28, "rgba(255, 255, 255, 0.04)");
  shade.addColorStop(0.75, "rgba(0, 0, 0, 0.16)");
  shade.addColorStop(1, "rgba(0, 0, 0, 0.44)");
  ctx.fillStyle = shade;
  ctx.fillRect(-r, -r, r * 2, r * 2);

  // Crisp glossy pinpoint highlight.
  ctx.beginPath();
  ctx.ellipse(lx * r * 1.05, ly * r * 1.05, r * 0.24, r * 0.14, portrait ? 0.7 : -0.7, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
  ctx.fill();

  ctx.restore(); // end clip
  ctx.restore();
}

/** Draws the ghost-ball trajectory, object-ball predicted path, and cue deflection guide. */
function drawAimGuides(ctx: CanvasRenderingContext2D, aim: AimPreview, isLegalTarget: boolean): void {
  ctx.save();

  // Main dashed cue trajectory.
  ctx.beginPath();
  ctx.setLineDash([7, 7]);
  ctx.moveTo(aim.cueStart.x, aim.cueStart.y);
  ctx.lineTo(aim.ghost.x, aim.ghost.y);
  ctx.strokeStyle = "rgba(248, 246, 238, 0.78)";
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.setLineDash([]);

  // Ghost ball circle at impact point.
  ctx.beginPath();
  ctx.arc(aim.ghost.x, aim.ghost.y, BALL_R, 0, Math.PI * 2);
  ctx.strokeStyle = isLegalTarget ? "rgba(248, 246, 238, 0.85)" : "rgba(239, 107, 92, 0.82)";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  if (aim.hitKind === "ball" && aim.objectEnd) {
    // Predicted object-ball line.
    ctx.beginPath();
    ctx.moveTo(aim.ghost.x + (aim.objectEnd.x - aim.ghost.x) * 0.1, aim.ghost.y + (aim.objectEnd.y - aim.ghost.y) * 0.1);
    ctx.lineTo(aim.objectEnd.x, aim.objectEnd.y);
    ctx.strokeStyle = isLegalTarget ? "rgba(248, 246, 238, 0.92)" : "rgba(239, 107, 92, 0.82)";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.stroke();

    // Subtle cue deflection line.
    if (aim.deflectEnd) {
      ctx.beginPath();
      ctx.setLineDash([4, 5]);
      ctx.moveTo(aim.ghost.x, aim.ghost.y);
      ctx.lineTo(aim.deflectEnd.x, aim.deflectEnd.y);
      ctx.strokeStyle = "rgba(248, 246, 238, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  } else if (aim.hitKind === "rail" && aim.bankEnd) {
    // Bank shot reflection line.
    ctx.beginPath();
    ctx.setLineDash([5, 6]);
    ctx.moveTo(aim.ghost.x, aim.ghost.y);
    ctx.lineTo(aim.bankEnd.x, aim.bankEnd.y);
    ctx.strokeStyle = "rgba(248, 246, 238, 0.5)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.restore();
}

/** Draws the tapered maple & ebony billiard cue stick with brass ferrule and chalked tip. */
function drawCueStick(
  ctx: CanvasRenderingContext2D,
  cue: Vec2,
  angle: number,
  pullback: number,
  strikeFlash: number,
  cueLen = 285,
): void {
  const tipGap = BALL_R + 7 + pullback * 98 - strikeFlash * 16;

  ctx.save();
  ctx.translate(cue.x, cue.y);
  ctx.rotate(angle + Math.PI); // Stick extends behind the cue ball

  // Drop shadow under cue stick.
  ctx.save();
  ctx.translate(0, 6);
  ctx.beginPath();
  ctx.moveTo(tipGap, -2.5);
  ctx.lineTo(tipGap + cueLen, -6.5);
  ctx.lineTo(tipGap + cueLen, 6.5);
  ctx.lineTo(tipGap, 2.5);
  ctx.closePath();
  ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
  ctx.fill();
  ctx.restore();

  // Blue chalk tip.
  ctx.fillStyle = "#3f7ca6";
  ctx.beginPath();
  ctx.roundRect(tipGap, -2.6, 5, 5.2, 1.5);
  ctx.fill();

  // Ivory ferrule.
  ctx.fillStyle = "#f2eee4";
  ctx.fillRect(tipGap + 4.5, -2.7, 9, 5.4);

  // Maple shaft (tapered).
  const mapleGrad = ctx.createLinearGradient(0, -4, 0, 4);
  mapleGrad.addColorStop(0, "#f2d8b2");
  mapleGrad.addColorStop(0.5, "#dfc091");
  mapleGrad.addColorStop(1, "#b99362");
  ctx.beginPath();
  ctx.moveTo(tipGap + 13.5, -2.8);
  ctx.lineTo(tipGap + 200, -4.7);
  ctx.lineTo(tipGap + 200, 4.7);
  ctx.lineTo(tipGap + 13.5, 2.8);
  ctx.closePath();
  ctx.fillStyle = mapleGrad;
  ctx.fill();

  // Brass joint ring.
  ctx.fillStyle = "#c9a86a";
  ctx.fillRect(tipGap + 199, -4.8, 6, 9.6);

  // Ebony butt grip.
  const buttGrad = ctx.createLinearGradient(0, -6.5, 0, 6.5);
  buttGrad.addColorStop(0, "#3b3532");
  buttGrad.addColorStop(0.45, "#221e1c");
  buttGrad.addColorStop(1, "#12100f");
  ctx.beginPath();
  ctx.moveTo(tipGap + 205, -4.8);
  ctx.lineTo(tipGap + cueLen, -6.4);
  ctx.lineTo(tipGap + cueLen, 6.4);
  ctx.lineTo(tipGap + 205, 4.8);
  ctx.closePath();
  ctx.fillStyle = buttGrad;
  ctx.fill();

  // Subtle decorative cream inlay ring at butt cap.
  ctx.fillStyle = "#e8dfc8";
  ctx.fillRect(tipGap + cueLen - 12, -6.1, 4, 12.2);

  ctx.restore();
}

/** Renders the complete Sinuca frame onto the given canvas 2D context. */
export function renderSinucaFrame(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  dpr: number,
  opts: RenderOptions,
): void {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  const tableCanvas = getCachedTableCanvas(opts.felt, dpr);

  // Apply table viewport transform (landscape or auto-rotated 90° portrait).
  const shakeAmt = opts.fx?.shake ?? 0;
  const sx = shakeAmt > 0.1 ? (Math.random() - 0.5) * shakeAmt * 2 : 0;
  const sy = shakeAmt > 0.1 ? (Math.random() - 0.5) * shakeAmt * 2 : 0;
  ctx.save();
  ctx.translate(sx, sy);
  if (opts.portrait) {
    const drawW = FULL_H * opts.scale;
    const drawH = FULL_W * opts.scale;
    ctx.translate(opts.offsetX + drawW / 2, opts.offsetY + drawH / 2);
    ctx.rotate(Math.PI / 2);
    ctx.scale(opts.scale, opts.scale);
    ctx.translate(-FULL_W / 2, -FULL_H / 2);
  } else {
    ctx.translate(opts.offsetX, opts.offsetY);
    ctx.scale(opts.scale, opts.scale);
  }

  // Soft table elevation shadow.
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.42)";
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  ctx.drawImage(tableCanvas, 0, 0, FULL_W, FULL_H);
  ctx.restore();

  // Playfield coordinate origin (0,0) = top-left of felt.
  ctx.translate(RAIL_THICKNESS, RAIL_THICKNESS);

  // Ball-in-hand zone cue.
  if (opts.phase === "ball-in-hand") {
    ctx.save();
    const zoneW = opts.kitchenOnly ? HEAD_STRING_X : TABLE_W;
    ctx.fillStyle = "rgba(248, 246, 238, 0.06)";
    ctx.fillRect(4, 4, zoneW - 8, TABLE_H - 8);
    ctx.strokeStyle = "rgba(248, 246, 238, 0.32)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(4, 4, zoneW - 8, TABLE_H - 8);
    ctx.restore();
  }

  // Aiming trajectory guides (drawn beneath balls so contacts stay crystal clear).
  const cueBall = opts.balls.find((b) => b.id === 0 && !b.potted);
  if (opts.showCue && opts.aim && cueBall) {
    const isLegal =
      opts.aim.targetBallId === null || opts.legalTargetIds.includes(opts.aim.targetBallId);
    drawAimGuides(ctx, opts.aim, isLegal);
  }

  // Render potted sinking balls first, then active balls.
  const targetSet = opts.showCue && opts.legalTargetIds.length <= 7 ? new Set(opts.legalTargetIds) : null;
  const lockedId = opts.showCue && opts.aim?.hitKind === "ball" ? opts.aim.targetBallId : null;
  for (const b of opts.balls) {
    if (b.potted && b.sinkProgress < 1) drawBall(ctx, b, opts.portrait, false);
  }
  for (const b of opts.balls) {
    if (!b.potted) {
      drawBall(ctx, b, opts.portrait, Boolean(targetSet?.has(b.id)) || b.id === lockedId);
    }
  }

  // Celebratory pocket particles & floating callouts.
  if (opts.fx) {
    drawSinucaFx(ctx, opts.fx, opts.portrait);
  }

  // Pulsing grab ring around cue ball when placing ball-in-hand.
  if (opts.phase === "ball-in-hand" && cueBall) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cueBall.x, cueBall.y, BALL_R + 9, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(248, 246, 238, 0.78)";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.restore();
  }

  // Tapered cue stick.
  if (opts.showCue && cueBall) {
    drawCueStick(ctx, cueBall, opts.cueAngle, opts.pullback, opts.strikeFlash, opts.cueLength);
  }

  ctx.restore();
  ctx.restore();
}

/** Computes responsive table fit geometry for any container size (auto-portrait on tall screens). */
export function computeTableLayout(cssW: number, cssH: number): {
  portrait: boolean;
  scale: number;
  offsetX: number;
  offsetY: number;
} {
  const pad = Math.min(26, Math.max(12, Math.min(cssW, cssH) * 0.032));
  const availW = Math.max(120, cssW - pad * 2);
  const availH = Math.max(120, cssH - pad * 2);
  const portrait = cssH > cssW * 1.06;

  if (portrait) {
    const scale = Math.min(availW / FULL_H, availH / FULL_W);
    const drawW = FULL_H * scale;
    const drawH = FULL_W * scale;
    return {
      portrait: true,
      scale,
      offsetX: (cssW - drawW) * 0.5,
      offsetY: (cssH - drawH) * 0.5,
    };
  }
  const scale = Math.min(availW / FULL_W, availH / FULL_H);
  const drawW = FULL_W * scale;
  const drawH = FULL_H * scale;
  return {
    portrait: false,
    scale,
    offsetX: (cssW - drawW) * 0.5,
    offsetY: (cssH - drawH) * 0.5,
  };
}

/** Converts CSS coordinates inside the canvas to canonical playfield coordinates (0..TABLE_W, 0..TABLE_H). */
export function screenToTable(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  layout: { portrait: boolean; scale: number; offsetX: number; offsetY: number },
): Vec2 {
  const lx = clientX - rect.left;
  const ly = clientY - rect.top;
  if (layout.portrait) {
    const drawW = FULL_H * layout.scale;
    const drawH = FULL_W * layout.scale;
    const cx = layout.offsetX + drawW * 0.5;
    const cy = layout.offsetY + drawH * 0.5;
    // Inverse of rotate(+90deg): (dx, dy) -> (dy, -dx)
    const dx = (lx - cx) / layout.scale;
    const dy = (ly - cy) / layout.scale;
    const fullX = dy + FULL_W * 0.5;
    const fullY = -dx + FULL_H * 0.5;
    return { x: fullX - RAIL_THICKNESS, y: fullY - RAIL_THICKNESS };
  }
  const fullX = (lx - layout.offsetX) / layout.scale;
  const fullY = (ly - layout.offsetY) / layout.scale;
  return { x: fullX - RAIL_THICKNESS, y: fullY - RAIL_THICKNESS };
}
