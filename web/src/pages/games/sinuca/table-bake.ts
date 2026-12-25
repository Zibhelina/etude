// Offscreen procedural PBR table texture bake for Sinuca:
// Burled walnut/mahogany wood grain, satin rail highlights, brushed antique brass castings with rivets,
// Simonis worsted diagonal baize wool cloth, twin billiard-hall light pools, and stitched leather pockets.

import {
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
  type FeltTheme,
  type Vec2,
} from "./types";

export const FULL_W = TABLE_W + RAIL_THICKNESS * 2;
export const FULL_H = TABLE_H + RAIL_THICKNESS * 2;

const tableCache = new Map<string, HTMLCanvasElement>();

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function noise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function createBaizePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const sz = 128;
  const c = document.createElement("canvas");
  c.width = sz;
  c.height = sz;
  const g = c.getContext("2d");
  if (!g) return null;
  const img = g.createImageData(sz, sz);
  const data = img.data;
  for (let y = 0; y < sz; y++) {
    for (let x = 0; x < sz; x++) {
      const twill = Math.sin((x + y * 0.9) * 1.85) * 0.5 + 0.5;
      const micro = hash2(x, y);
      const fiber = noise2(x * 0.14, y * 0.14);
      const v = twill * 0.35 + micro * 0.35 + fiber * 0.3 - 0.5;
      const idx = (y * sz + x) * 4;
      if (v > 0) {
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 248;
        data[idx + 3] = Math.round(v * 22);
      } else {
        data[idx] = 0;
        data[idx + 1] = 10;
        data[idx + 2] = 6;
        data[idx + 3] = Math.round(-v * 26);
      }
    }
  }
  g.putImageData(img, 0, 0);
  return ctx.createPattern(c, "repeat");
}

function createWoodGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const w = 256;
  const h = 64;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (!g) return null;
  const img = g.createImageData(w, h);
  const data = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const warp = noise2(x * 0.025, y * 0.12) * 3.8 + noise2(x * 0.07, y * 0.28) * 1.2;
      const ring = Math.sin((y * 0.55 + warp) * Math.PI);
      const pore = hash2(x * 0.7, y * 1.4);
      const streak = ring * 0.65 + (pore - 0.5) * 0.35;
      const idx = (y * w + x) * 4;
      if (streak > 0) {
        data[idx] = 235;
        data[idx + 1] = 188;
        data[idx + 2] = 132;
        data[idx + 3] = Math.round(streak * 24);
      } else {
        data[idx] = 18;
        data[idx + 1] = 8;
        data[idx + 2] = 4;
        data[idx + 3] = Math.round(-streak * 44);
      }
    }
  }
  g.putImageData(img, 0, 0);
  return ctx.createPattern(c, "repeat");
}

function drawCushionBanks(ctx: CanvasRenderingContext2D, fill: string, edge: string): void {
  const c = 12;
  const g = CORNER_MOUTH_GAP;
  const s = SIDE_MOUTH_GAP;
  const half = TABLE_W / 2;

  const polys: Vec2[][] = [
    [{ x: g - 2, y: -c }, { x: half - s + 2, y: -c }, { x: half - s - 6, y: 0 }, { x: g + 6, y: 0 }],
    [{ x: half + s - 2, y: -c }, { x: TABLE_W - g + 2, y: -c }, { x: TABLE_W - g - 6, y: 0 }, { x: half + s + 6, y: 0 }],
    [{ x: g - 2, y: TABLE_H + c }, { x: half - s + 2, y: TABLE_H + c }, { x: half - s - 6, y: TABLE_H }, { x: g + 6, y: TABLE_H }],
    [{ x: half + s - 2, y: TABLE_H + c }, { x: TABLE_W - g + 2, y: TABLE_H + c }, { x: TABLE_W - g - 6, y: TABLE_H }, { x: half + s + 6, y: TABLE_H }],
    [{ x: -c, y: g - 2 }, { x: -c, y: TABLE_H - g + 2 }, { x: 0, y: TABLE_H - g - 6 }, { x: 0, y: g + 6 }],
    [{ x: TABLE_W + c, y: g - 2 }, { x: TABLE_W + c, y: TABLE_H - g + 2 }, { x: TABLE_W, y: TABLE_H - g - 6 }, { x: TABLE_W, y: g + 6 }],
  ];

  for (const poly of polys) {
    ctx.beginPath();
    ctx.moveTo(poly[0].x, poly[0].y);
    for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(poly[3].x, poly[3].y);
    ctx.lineTo(poly[2].x, poly[2].y);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawPearlDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 0.72, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r * 0.72, y);
  ctx.closePath();
  const pearl = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
  pearl.addColorStop(0, "#fffdf6");
  pearl.addColorStop(0.5, "#e6dec9");
  pearl.addColorStop(1, "#b8a98a");
  ctx.fillStyle = pearl;
  ctx.fill();
  ctx.strokeStyle = "rgba(74, 54, 28, 0.7)";
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.restore();
}

export function getCachedTableCanvas(felt: FeltTheme, dpr: number): HTMLCanvasElement {
  const bucketDpr = Math.min(2.5, Math.max(1, Math.round(dpr * 2) / 2));
  const key = `pbr2-${felt}@${bucketDpr}`;
  const hit = tableCache.get(key);
  if (hit) return hit;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(FULL_W * bucketDpr);
  canvas.height = Math.round(FULL_H * bucketDpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  ctx.scale(bucketDpr, bucketDpr);
  const pal = FELT_PALETTES[felt];
  const woodPat = createWoodGrainPattern(ctx);
  const baizePat = createBaizePattern(ctx);

  // 1. Sculpted hardwood outer cabinet & satin rail highlights.
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, FULL_W, FULL_H, 30);
  const woodGrad = ctx.createLinearGradient(0, 0, 0, FULL_H);
  woodGrad.addColorStop(0, pal.woodHighlight);
  woodGrad.addColorStop(0.12, pal.woodInner);
  woodGrad.addColorStop(0.5, pal.woodOuter);
  woodGrad.addColorStop(0.88, pal.woodInner);
  woodGrad.addColorStop(1, "#180f0a");
  ctx.fillStyle = woodGrad;
  ctx.fill();

  ctx.clip();
  if (woodPat) {
    ctx.fillStyle = woodPat;
    ctx.fillRect(0, 0, FULL_W, FULL_H);
  }

  for (const lx of [FULL_W * 0.3, FULL_W * 0.7]) {
    const railSheenTop = ctx.createRadialGradient(lx, 18, 10, lx, 18, 190);
    railSheenTop.addColorStop(0, "rgba(255, 236, 206, 0.19)");
    railSheenTop.addColorStop(1, "rgba(255, 236, 206, 0)");
    ctx.fillStyle = railSheenTop;
    ctx.fillRect(0, 0, FULL_W, RAIL_THICKNESS);

    const railSheenBot = ctx.createRadialGradient(lx, FULL_H - 18, 10, lx, FULL_H - 18, 190);
    railSheenBot.addColorStop(0, "rgba(255, 236, 206, 0.13)");
    railSheenBot.addColorStop(1, "rgba(255, 236, 206, 0)");
    ctx.fillStyle = railSheenBot;
    ctx.fillRect(0, FULL_H - RAIL_THICKNESS, FULL_W, RAIL_THICKNESS);
  }

  ctx.strokeStyle = "rgba(0, 0, 0, 0.42)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(10, 10, FULL_W - 20, FULL_H - 20, 23);
  ctx.stroke();

  ctx.strokeStyle = "rgba(255, 228, 190, 0.14)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(12, 12, FULL_W - 24, FULL_H - 24, 21);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(1.5, 1.5, FULL_W - 3, FULL_H - 3, 29);
  ctx.strokeStyle = "rgba(255, 232, 196, 0.18)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // 2. Brushed antique brass corner castings & side pocket plates with flush rivets.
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
    ctx.moveTo(0, 29);
    ctx.arcTo(0, 0, 29, 0, 29);
    ctx.lineTo(74, 0);
    ctx.lineTo(60, 16);
    ctx.lineTo(16, 16);
    ctx.lineTo(16, 60);
    ctx.lineTo(0, 74);
    ctx.closePath();

    const brass = ctx.createLinearGradient(0, 0, 68, 68);
    brass.addColorStop(0, "#d2b47c");
    brass.addColorStop(0.28, "#a8874f");
    brass.addColorStop(0.55, "#e0c796");
    brass.addColorStop(0.8, "#7e6136");
    brass.addColorStop(1, "#4f3b1f");
    ctx.fillStyle = brass;
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 245, 220, 0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();

    for (const [rx, ry] of [[50, 8], [8, 50]]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 2.3, 0, Math.PI * 2);
      ctx.fillStyle = "#4b381d";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(rx - 0.6, ry - 0.6, 1.1, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 242, 210, 0.55)";
      ctx.fill();
    }
    ctx.restore();
  }

  for (const py of [0, FULL_H - 16]) {
    const brassSide = ctx.createLinearGradient(FULL_W / 2 - 42, py, FULL_W / 2 + 42, py + 16);
    brassSide.addColorStop(0, "#5e4727");
    brassSide.addColorStop(0.25, "#c9aa73");
    brassSide.addColorStop(0.5, "#e2c997");
    brassSide.addColorStop(0.75, "#9c7c48");
    brassSide.addColorStop(1, "#543e21");
    ctx.fillStyle = brassSide;
    ctx.beginPath();
    ctx.roundRect(FULL_W / 2 - 40, py, 80, 16, 4);
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 245, 220, 0.25)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // 3. Cushions & Simonis worsted wool baize cloth.
  ctx.save();
  ctx.translate(RAIL_THICKNESS, RAIL_THICKNESS);

  ctx.beginPath();
  ctx.roundRect(-13, -13, TABLE_W + 26, TABLE_H + 26, 14);
  ctx.fillStyle = pal.cushionInner;
  ctx.fill();

  drawCushionBanks(ctx, pal.cushion, pal.cushionInner);

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, TABLE_W, TABLE_H, 5);
  ctx.fillStyle = pal.feltEdge;
  ctx.fill();
  ctx.clip();

  const baseGrad = ctx.createRadialGradient(TABLE_W * 0.5, TABLE_H * 0.5, 60, TABLE_W * 0.5, TABLE_H * 0.5, TABLE_W * 0.65);
  baseGrad.addColorStop(0, pal.feltBase);
  baseGrad.addColorStop(1, pal.feltEdge);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, TABLE_W, TABLE_H);

  for (const lx of [TABLE_W * 0.3, TABLE_W * 0.7]) {
    const pool = ctx.createRadialGradient(lx, TABLE_H * 0.5, 20, lx, TABLE_H * 0.5, 340);
    pool.addColorStop(0, "rgba(255, 250, 232, 0.15)");
    pool.addColorStop(0.5, "rgba(255, 250, 232, 0.05)");
    pool.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = pool;
    ctx.fillRect(0, 0, TABLE_W, TABLE_H);
  }

  if (baizePat) {
    ctx.fillStyle = baizePat;
    ctx.fillRect(0, 0, TABLE_W, TABLE_H);
  }

  for (const [cx, cy, rad, alpha] of [
    [HEAD_STRING_X * 0.72, FOOT_SPOT_Y, 44, 0.045],
    [FOOT_SPOT_X + 26, FOOT_SPOT_Y, 64, 0.038],
    [TABLE_W * 0.48, TABLE_H * 0.44, 80, 0.022],
  ]) {
    const wear = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    wear.addColorStop(0, `rgba(218, 236, 240, ${alpha})`);
    wear.addColorStop(1, "rgba(218, 236, 240, 0)");
    ctx.fillStyle = wear;
    ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }

  const shadows: [number, number, number, number, number, number, number, number][] = [
    [0, 0, 0, 22, 0, 0, TABLE_W, 22],
    [0, TABLE_H, 0, TABLE_H - 22, 0, TABLE_H - 22, TABLE_W, 22],
    [0, 0, 22, 0, 0, 0, 22, TABLE_H],
    [TABLE_W, 0, TABLE_W - 22, 0, TABLE_W - 22, 0, 22, TABLE_H],
  ];
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of shadows) {
    const sg = ctx.createLinearGradient(x0, y0, x1, y1);
    sg.addColorStop(0, "rgba(0, 0, 0, 0.46)");
    sg.addColorStop(0.35, "rgba(0, 0, 0, 0.16)");
    sg.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = sg;
    ctx.fillRect(rx, ry, rw, rh);
  }

  ctx.strokeStyle = pal.lineColor;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(HEAD_STRING_X, 12);
  ctx.lineTo(HEAD_STRING_X, TABLE_H - 12);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(HEAD_STRING_X, TABLE_H * 0.5, 68, Math.PI * 0.5, Math.PI * 1.5);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(FOOT_SPOT_X, FOOT_SPOT_Y, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(12, 14, 15, 0.65)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(FOOT_SPOT_X, FOOT_SPOT_Y, 1.8, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(244, 240, 228, 0.72)";
  ctx.fill();

  ctx.beginPath();
  ctx.arc(HEAD_STRING_X, FOOT_SPOT_Y, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = pal.lineColor;
  ctx.fill();
  ctx.restore();

  // 4. Stitched pebbled-leather pockets with recessed drop nets.
  for (const p of POCKETS) {
    const leather = ctx.createRadialGradient(p.x - 4, p.y - 4, p.r * 0.6, p.x, p.y, p.r + 7);
    leather.addColorStop(0, "#2c221c");
    leather.addColorStop(0.7, "#1a130f");
    leather.addColorStop(1, "#0d0907");
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r + 6, 0, Math.PI * 2);
    ctx.fillStyle = leather;
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r + 3.4, 0, Math.PI * 2);
    ctx.setLineDash([3, 3.5]);
    ctx.strokeStyle = "rgba(204, 178, 138, 0.24)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    const hole = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, p.r);
    hole.addColorStop(0, "#020203");
    hole.addColorStop(0.72, "#070709");
    hole.addColorStop(0.92, "#191512");
    hole.addColorStop(1, "#2a231e");
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = hole;
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r - 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = "rgba(255, 232, 200, 0.05)";
    ctx.lineWidth = 1;
    for (let k = -24; k <= 24; k += 8) {
      ctx.beginPath();
      ctx.moveTo(p.x + k, p.y - p.r);
      ctx.lineTo(p.x + k + 14, p.y + p.r);
      ctx.moveTo(p.x + k, p.y - p.r);
      ctx.lineTo(p.x + k - 14, p.y + p.r);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5. Mother-of-pearl rail diamond sights.
  for (const f of [1 / 8, 2 / 8, 3 / 8, 5 / 8, 6 / 8, 7 / 8]) {
    drawPearlDiamond(ctx, TABLE_W * f, -RAIL_THICKNESS * 0.52, 4.8);
    drawPearlDiamond(ctx, TABLE_W * f, TABLE_H + RAIL_THICKNESS * 0.52, 4.8);
  }
  for (const f of [1 / 4, 2 / 4, 3 / 4]) {
    drawPearlDiamond(ctx, -RAIL_THICKNESS * 0.52, TABLE_H * f, 4.8);
    drawPearlDiamond(ctx, TABLE_W + RAIL_THICKNESS * 0.52, TABLE_H * f, 4.8);
  }

  ctx.restore();
  tableCache.set(key, canvas);
  return canvas;
}
