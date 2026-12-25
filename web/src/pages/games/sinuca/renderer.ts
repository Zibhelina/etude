// Photorealistic HDPI Sinuca renderer combining:
// 1) Procedural walnut/brass/leather/baize table bake (`table-bake.ts`);
// 2) WebGL2 per-pixel ray-traced 3D Aramith phenolic balls (`pbr-balls.ts`, with Canvas2D fallback) + dual-lamp felt shadows;
// 3) Spliced ebony-and-maple billiard cue with Irish linen grip wrap and cast cloth shadow.

import { drawSinucaFx, type SinucaFxState } from "./fx";
import { getWebGLBallRenderer } from "./pbr-balls";
import { FULL_H, FULL_W, getCachedTableCanvas } from "./table-bake";
import {
  BALL_R,
  BALL_STYLES,
  HEAD_STRING_X,
  RAIL_THICKNESS,
  TABLE_H,
  TABLE_W,
  type AimPreview,
  type Ball,
  type FeltTheme,
  type Quat,
  type TurnPhase,
  type Vec2,
} from "./types";

export { FULL_H, FULL_W };

export interface RenderOptions {
  balls: readonly Ball[];
  felt: FeltTheme;
  portrait: boolean;
  phase: TurnPhase;
  kitchenOnly: boolean;
  aim: AimPreview | null;
  cueAngle: number;
  pullback: number;
  legalTargetIds: readonly number[];
  showCue: boolean;
  ballInHandPos?: Vec2 | null;
  offsetX: number;
  offsetY: number;
  scale: number;
  strikeFlash: number;
  fx?: SinucaFxState | null;
  cueLength?: number;
}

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

/** Draws physically accurate dual-lamp soft shadows & tight felt contact occlusion beneath every ball. */
function drawBallShadows(
  ctx: CanvasRenderingContext2D,
  balls: readonly Ball[],
  legalSet: Set<number> | null,
  lockedId: number | null,
): void {
  const lamps: readonly [number, number][] = [
    [300, 250],
    [700, 250],
  ];

  for (const b of balls) {
    if (b.potted) continue;

    for (const [lx, ly] of lamps) {
      const dx = (b.x - lx) * 0.022;
      const dy = (b.y - ly) * 0.022;
      const offX = Math.max(-7, Math.min(7, dx));
      const offY = Math.max(-6, Math.min(6, dy)) + 1.5;
      const grad = ctx.createRadialGradient(b.x + offX, b.y + offY, BALL_R * 0.25, b.x + offX, b.y + offY, BALL_R * 1.38);
      grad.addColorStop(0, "rgba(0, 0, 0, 0.24)");
      grad.addColorStop(0.6, "rgba(0, 0, 0, 0.10)");
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(b.x + offX, b.y + offY, BALL_R * 1.38, 0, Math.PI * 2);
      ctx.fill();
    }

    const ao = ctx.createRadialGradient(b.x, b.y + 1.2, BALL_R * 0.15, b.x, b.y + 1.2, BALL_R * 1.06);
    ao.addColorStop(0, "rgba(0, 0, 0, 0.56)");
    ao.addColorStop(0.68, "rgba(0, 0, 0, 0.24)");
    ao.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = ao;
    ctx.beginPath();
    ctx.arc(b.x, b.y + 1.2, BALL_R * 1.06, 0, Math.PI * 2);
    ctx.fill();

    if ((legalSet?.has(b.id) || b.id === lockedId) && b.id !== 0) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, BALL_R + 3.4, 0, Math.PI * 2);
      ctx.strokeStyle = b.id === lockedId ? "rgba(255, 252, 240, 0.62)" : "rgba(255, 252, 240, 0.26)";
      ctx.lineWidth = b.id === lockedId ? 1.8 : 1.2;
      ctx.stroke();
    }
  }
}

/** Graceful Canvas2D PBR fallback for environments where WebGL2 is unavailable. */
export function drawBallFallback(ctx: CanvasRenderingContext2D, ball: Ball, portrait: boolean): void {
  if (ball.potted && ball.sinkProgress >= 1) return;
  const style = BALL_STYLES[ball.id] ?? BALL_STYLES[1];
  const shrink = ball.potted ? Math.max(0.28, 1 - ball.sinkProgress * 0.68) : 1;
  const alpha = ball.potted ? Math.max(0, 1 - ball.sinkProgress * 0.95) : 1;
  const r = BALL_R * shrink;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(ball.x, ball.y);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.clip();

  if (style.stripe) {
    ctx.fillStyle = "#f7f3e8";
    ctx.fillRect(-r, -r, r * 2, r * 2);
    const [ax, ay, az] = rotateVecByQuat(ball.quat, 0, 1, 0);
    ctx.save();
    ctx.rotate(Math.atan2(ay, ax));
    ctx.fillStyle = style.color;
    const bandWidth = r * (1.06 - Math.min(0.95, Math.abs(az)) * 0.25);
    ctx.fillRect(-r * 1.4, az * r * 0.42 - bandWidth * 0.5, r * 2.8, bandWidth);
    ctx.restore();
  } else {
    ctx.fillStyle = style.color;
    ctx.fillRect(-r, -r, r * 2, r * 2);
  }

  if (ball.id > 0) {
    let [nx, ny, nz] = rotateVecByQuat(ball.quat, 0, 0, 1);
    if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    if (nz > 0.16) {
      const mr = r * 0.45 * (0.62 + 0.38 * nz);
      ctx.save();
      ctx.translate(nx * r * 0.86, ny * r * 0.86);
      ctx.beginPath();
      ctx.arc(0, 0, mr, 0, Math.PI * 2);
      ctx.fillStyle = "#f7f3e8";
      ctx.fill();
      if (portrait) ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = "#141416";
      ctx.font = `800 ${Math.max(7.5, mr * 1.24)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(ball.id), 0, 0.5);
      ctx.restore();
    }
  } else {
    const [dx, dy, dz] = rotateVecByQuat(ball.quat, 0, 0, 1);
    if (dz > 0.1) {
      ctx.beginPath();
      ctx.arc(dx * r * 0.84, dy * r * 0.84, r * 0.14, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(196, 40, 36, 0.86)";
      ctx.fill();
    }
  }

  const shade = ctx.createRadialGradient(-0.32 * r, -0.32 * r, r * 0.06, 0, 0, r * 1.06);
  shade.addColorStop(0, "rgba(255, 255, 255, 0.42)");
  shade.addColorStop(0.28, "rgba(255, 255, 255, 0.05)");
  shade.addColorStop(0.76, "rgba(0, 0, 0, 0.22)");
  shade.addColorStop(1, "rgba(0, 0, 0, 0.54)");
  ctx.fillStyle = shade;
  ctx.fillRect(-r, -r, r * 2, r * 2);

  ctx.fillStyle = "rgba(255, 252, 240, 0.68)";
  ctx.beginPath();
  ctx.ellipse(-0.32 * r, -0.30 * r, r * 0.24, r * 0.11, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawAimGuides(ctx: CanvasRenderingContext2D, aim: AimPreview, isLegalTarget: boolean): void {
  ctx.save();
  ctx.beginPath();
  ctx.setLineDash([7, 7]);
  ctx.moveTo(aim.cueStart.x, aim.cueStart.y);
  ctx.lineTo(aim.ghost.x, aim.ghost.y);
  ctx.strokeStyle = "rgba(250, 248, 240, 0.78)";
  ctx.lineWidth = 1.7;
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.arc(aim.ghost.x, aim.ghost.y, BALL_R, 0, Math.PI * 2);
  ctx.strokeStyle = isLegalTarget ? "rgba(250, 248, 240, 0.86)" : "rgba(239, 107, 92, 0.86)";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  if (aim.hitKind === "ball" && aim.objectEnd) {
    ctx.beginPath();
    ctx.moveTo(aim.ghost.x + (aim.objectEnd.x - aim.ghost.x) * 0.1, aim.ghost.y + (aim.objectEnd.y - aim.ghost.y) * 0.1);
    ctx.lineTo(aim.objectEnd.x, aim.objectEnd.y);
    ctx.strokeStyle = isLegalTarget ? "rgba(250, 248, 240, 0.92)" : "rgba(239, 107, 92, 0.86)";
    ctx.lineWidth = 2.1;
    ctx.lineCap = "round";
    ctx.stroke();

    if (aim.deflectEnd) {
      ctx.beginPath();
      ctx.setLineDash([4, 5]);
      ctx.moveTo(aim.ghost.x, aim.ghost.y);
      ctx.lineTo(aim.deflectEnd.x, aim.deflectEnd.y);
      ctx.strokeStyle = "rgba(250, 248, 240, 0.44)";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  } else if (aim.hitKind === "rail" && aim.bankEnd) {
    ctx.beginPath();
    ctx.setLineDash([5, 6]);
    ctx.moveTo(aim.ghost.x, aim.ghost.y);
    ctx.lineTo(aim.bankEnd.x, aim.bankEnd.y);
    ctx.strokeStyle = "rgba(250, 248, 240, 0.52)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

/** Draws a photorealistic spliced Canadian-maple & ebony billiard cue with cast felt shadow. */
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
  ctx.rotate(angle + Math.PI);

  ctx.save();
  ctx.translate(2, 9);
  ctx.filter = "blur(2.5px)";
  ctx.beginPath();
  ctx.moveTo(tipGap, -2.8);
  ctx.lineTo(tipGap + cueLen, -7.2);
  ctx.lineTo(tipGap + cueLen, 7.2);
  ctx.lineTo(tipGap, 2.8);
  ctx.closePath();
  ctx.fillStyle = "rgba(0, 0, 0, 0.34)";
  ctx.fill();
  ctx.restore();

  const tipGrad = ctx.createLinearGradient(0, -3, 0, 3);
  tipGrad.addColorStop(0, "#6ba4cc");
  tipGrad.addColorStop(0.5, "#3a739c");
  tipGrad.addColorStop(1, "#1e425c");
  ctx.fillStyle = tipGrad;
  ctx.beginPath();
  ctx.roundRect(tipGap, -2.7, 5.5, 5.4, [2.2, 0.5, 0.5, 2.2]);
  ctx.fill();

  const ferruleGrad = ctx.createLinearGradient(0, -3, 0, 3);
  ferruleGrad.addColorStop(0, "#ffffff");
  ferruleGrad.addColorStop(0.35, "#f3eee2");
  ferruleGrad.addColorStop(1, "#beb6a2");
  ctx.fillStyle = ferruleGrad;
  ctx.fillRect(tipGap + 5, -2.8, 10, 5.6);

  const jointX = tipGap + Math.min(182, cueLen * 0.62);
  const mapleGrad = ctx.createLinearGradient(0, -5, 0, 5);
  mapleGrad.addColorStop(0, "#f9e8cc");
  mapleGrad.addColorStop(0.24, "#fff2db");
  mapleGrad.addColorStop(0.55, "#d8b482");
  mapleGrad.addColorStop(1, "#8d6a3f");
  ctx.beginPath();
  ctx.moveTo(tipGap + 15, -2.9);
  ctx.lineTo(jointX, -4.8);
  ctx.lineTo(jointX, 4.8);
  ctx.lineTo(tipGap + 15, 2.9);
  ctx.closePath();
  ctx.fillStyle = mapleGrad;
  ctx.fill();

  ctx.fillStyle = "#161413";
  ctx.fillRect(jointX - 2, -4.9, 10, 9.8);
  const brassJoint = ctx.createLinearGradient(0, -5, 0, 5);
  brassJoint.addColorStop(0, "#eed59e");
  brassJoint.addColorStop(0.35, "#fff1c7");
  brassJoint.addColorStop(0.75, "#9c7b41");
  brassJoint.addColorStop(1, "#59431d");
  ctx.fillStyle = brassJoint;
  ctx.fillRect(jointX, -4.9, 6, 9.8);

  const buttStart = jointX + 8;
  const buttGrad = ctx.createLinearGradient(0, -7, 0, 7);
  buttGrad.addColorStop(0, "#4c4440");
  buttGrad.addColorStop(0.22, "#635953");
  buttGrad.addColorStop(0.5, "#1f1b19");
  buttGrad.addColorStop(1, "#0b0908");
  ctx.beginPath();
  ctx.moveTo(buttStart, -4.9);
  ctx.lineTo(tipGap + cueLen, -6.5);
  ctx.lineTo(tipGap + cueLen, 6.5);
  ctx.lineTo(buttStart, 4.9);
  ctx.closePath();
  ctx.fillStyle = buttGrad;
  ctx.fill();

  if (cueLen > 200) {
    ctx.fillStyle = "rgba(238, 214, 174, 0.85)";
    ctx.beginPath();
    ctx.moveTo(buttStart + 4, -2.6);
    ctx.lineTo(buttStart + 34, -0.6);
    ctx.lineTo(buttStart + 4, 2.6);
    ctx.closePath();
    ctx.fill();

    const wrapX = buttStart + 42;
    const wrapW = Math.max(20, cueLen - (wrapX - tipGap) - 22);
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    for (let x = wrapX; x < wrapX + wrapW; x += 2.5) {
      ctx.fillRect(x, -5.6, 1, 11.2);
    }
  }

  ctx.fillStyle = "#efe6d0";
  ctx.fillRect(tipGap + cueLen - 12, -6.2, 4.5, 12.4);
  ctx.fillStyle = "#161618";
  ctx.beginPath();
  ctx.roundRect(tipGap + cueLen - 5, -6.1, 5.5, 12.2, [0, 3, 3, 0]);
  ctx.fill();
  ctx.restore();
}

export function renderSinucaFrame(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  dpr: number,
  opts: RenderOptions,
): void {
  const pixelW = Math.round(cssW * dpr);
  const pixelH = Math.round(cssH * dpr);

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  const tableCanvas = getCachedTableCanvas(opts.felt, dpr);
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

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.52)";
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 12;
  ctx.drawImage(tableCanvas, 0, 0, FULL_W, FULL_H);
  ctx.restore();

  ctx.translate(RAIL_THICKNESS, RAIL_THICKNESS);

  if (opts.phase === "ball-in-hand") {
    ctx.save();
    const zoneW = opts.kitchenOnly ? HEAD_STRING_X : TABLE_W;
    ctx.fillStyle = "rgba(248, 246, 238, 0.06)";
    ctx.fillRect(4, 4, zoneW - 8, TABLE_H - 8);
    ctx.strokeStyle = "rgba(248, 246, 238, 0.34)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(4, 4, zoneW - 8, TABLE_H - 8);
    ctx.restore();
  }

  const cueBall = opts.balls.find((b) => b.id === 0 && !b.potted);
  if (opts.showCue && opts.aim && cueBall) {
    const isLegal =
      opts.aim.targetBallId === null || opts.legalTargetIds.includes(opts.aim.targetBallId);
    drawAimGuides(ctx, opts.aim, isLegal);
  }

  const targetSet = opts.showCue && opts.legalTargetIds.length <= 7 ? new Set(opts.legalTargetIds) : null;
  const lockedId = opts.showCue && opts.aim?.hitKind === "ball" ? opts.aim.targetBallId : null;
  drawBallShadows(ctx, opts.balls, targetSet, lockedId);

  ctx.restore();

  const glBalls = getWebGLBallRenderer();
  const glCanvas = glBalls?.renderBalls({
    pixelW,
    pixelH,
    dpr,
    scale: opts.scale,
    offsetX: opts.offsetX + sx,
    offsetY: opts.offsetY + sy,
    railThickness: RAIL_THICKNESS,
    portrait: opts.portrait,
    felt: opts.felt,
    balls: opts.balls,
  });

  if (glCanvas) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(glCanvas, 0, 0);
    ctx.restore();
  }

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
  ctx.translate(RAIL_THICKNESS, RAIL_THICKNESS);

  if (!glCanvas) {
    for (const b of opts.balls) {
      if (b.potted && b.sinkProgress < 1) drawBallFallback(ctx, b, opts.portrait);
    }
    for (const b of opts.balls) {
      if (!b.potted) drawBallFallback(ctx, b, opts.portrait);
    }
  }

  if (opts.fx) {
    drawSinucaFx(ctx, opts.fx, opts.portrait);
  }

  if (opts.phase === "ball-in-hand" && cueBall) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cueBall.x, cueBall.y, BALL_R + 9, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(248, 246, 238, 0.8)";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.restore();
  }

  if (opts.showCue && cueBall) {
    drawCueStick(ctx, cueBall, opts.cueAngle, opts.pullback, opts.strikeFlash, opts.cueLength);
  }

  ctx.restore();
  ctx.restore();
}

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
