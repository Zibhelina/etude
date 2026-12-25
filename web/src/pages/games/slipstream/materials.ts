// Procedural limestone/rock/spire/mesa material baking, sprite trimming, and Canvas2D helpers.

import { PALETTE } from "./types.ts";

export type Ctx = CanvasRenderingContext2D;
export type Stop = readonly [offset: number, color: string];

export function ramp(gradient: CanvasGradient, stops: readonly Stop[]): CanvasGradient {
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

export function path(ctx: Ctx, points: readonly (readonly [number, number])[]): void {
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y);
}

export function stroke(ctx: Ctx, color: string, width: number): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

export function box(ctx: Ctx, style: string | CanvasGradient | CanvasPattern, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = style;
  ctx.fillRect(x, y, w, h);
}

export function fill(ctx: Ctx, style: string | CanvasGradient | CanvasPattern): void {
  ctx.fillStyle = style;
  ctx.fill();
}

// ── Art ─────────────────────────────────────────────────────────────────────

export interface Sprite { readonly img: HTMLImageElement; readonly sx: number; readonly sy: number; readonly sw: number; readonly sh: number }
export interface ArtUrls { readonly backdrop: string; readonly sled: string; readonly ring: string; readonly monolith: string }
export interface Art { readonly backdrop: HTMLImageElement; readonly sled: Sprite; readonly ring: Sprite; readonly monolith: Sprite }

export function surface(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

/** Trims transparent margins so placement never depends on how a sprite was padded. */
async function loadSprite(url: string): Promise<Sprite> {
  const img = await loadImage(url);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const c = surface(w, h);
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return { img, sx: 0, sy: 0, sw: w, sh: h };
  g.drawImage(img, 0, 0);
  const { data } = g.getImageData(0, 0, w, h);
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] < 24) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 > x0 && y1 > y0 ? { img, sx: x0, sy: y0, sw: x1 - x0 + 1, sh: y1 - y0 + 1 } : { img, sx: 0, sy: 0, sw: w, sh: h };
}

export async function loadArt(urls: ArtUrls): Promise<Art> {
  const [backdrop, sled, ring, monolith] = await Promise.all([
    loadImage(urls.backdrop), loadSprite(urls.sled), loadSprite(urls.ring), loadSprite(urls.monolith),
  ]);
  return { backdrop, sled, ring, monolith };
}

// ── Baked materials ─────────────────────────────────────────────────────────

export const TEX = 256;
/** World units covered by one texture tile. */
export const TEX_SPAN = 26;

export function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

/** Value noise that wraps every `period` cells, so baked tiles have no seams. */
function tileNoise(x: number, y: number, period: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const at = (a: number, b: number) => hash2(((a % period) + period) % period, ((b % period) + period) % period);
  const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * ux;
  const low = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * ux;
  return top + (low - top) * uy;
}

function bakeTile(shade: (x: number, y: number) => readonly [number, number, number]): HTMLCanvasElement {
  const c = surface(TEX, TEX);
  const g = c.getContext("2d");
  if (!g) return c;
  const img = g.createImageData(TEX, TEX);
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      const [r, gr, b] = shade(x, y);
      const i = (y * TEX + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = gr;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Bone-white travertine: thin wavy strata, soft mottling, and small pits. */
export function bakeLimestone(): HTMLCanvasElement {
  return bakeTile((x, y) => {
    const warp = tileNoise(x / 32, y / 32, 8) * 9;
    const strata = Math.sin(((y + warp) / TEX) * Math.PI * 2 * 14) * 0.5 + 0.5;
    const mottle = tileNoise(x / 16, y / 8, 16);
    const pit = tileNoise(x / 4, y / 2, 64) > 0.86 && strata > 0.45 ? 24 : 0;
    const v = 236 - strata * 13 - mottle * 15 - pit + (hash2(x, y) - 0.5) * 7;
    return [v + 4, v - 5, v - 23];
  });
}

/** Red canyon rock: broad sediment beds split by thin, darker ledge lines. */
export function bakeCanyonRock(): HTMLCanvasElement {
  return bakeTile((x, y) => {
    const v = (y + tileNoise(x / 32, y / 32, 8) * 10) / TEX;
    const bed = Math.sin(v * Math.PI * 2 * 4) * 9 + Math.sin(v * Math.PI * 2 * 11) * 5;
    const ledge = Math.sin(v * Math.PI * 2 * 7 + 1) > 0.93 ? -24 : 0;
    const grain = (tileNoise(x / 4, y / 2, 64) - 0.5) * 12 + (hash2(x, y) - 0.5) * 8;
    const t = bed + ledge + grain;
    return [208 + t, 126 + t * 0.85, 92 + t * 0.7];
  });
}

/** Finish spire in the same limestone: stepped tiers, arches, dome, and a terracotta banner. */
export function bakeSpire(stone: HTMLCanvasElement): HTMLCanvasElement {
  const c = surface(320, 640);
  const g = c.getContext("2d");
  if (!g) return c;
  const pattern = g.createPattern(stone, "repeat") ?? "#ece2cd";
  const block = (x: number, y: number, w: number, h: number) => {
    box(g, pattern, x, y, w, h);
    const lit = ramp(g.createLinearGradient(x, 0, x + w, 0), [
      [0, "rgba(255, 250, 235, 0.5)"],
      [0.58, "rgba(255, 246, 228, 0)"],
      [0.6, "rgba(84, 98, 124, 0.3)"],
      [1, "rgba(76, 90, 118, 0.46)"],
    ]);
    box(g, lit, x, y, w, h);
    box(g, "rgba(255, 252, 242, 0.85)", x - 5, y - 5, w + 10, 6);
    box(g, "rgba(78, 90, 114, 0.35)", x - 5, y + 1, w + 10, 5);
  };
  const arch = (cx: number, base: number, w: number, h: number) => {
    const shape = (dx: number) => {
      path(g, [[cx - w / 2 + dx, base], [cx - w / 2 + dx, base - h + w / 2]]);
      g.arc(cx + dx, base - h + w / 2, w / 2, Math.PI, 0);
      g.lineTo(cx + w / 2 + dx, base);
      g.closePath();
    };
    shape(0);
    const deep = ramp(g.createLinearGradient(0, base - h, 0, base), [[0, "#5a6880"], [1, "#93899a"]]);
    fill(g, deep);
    g.save();
    g.clip();
    shape(w * 0.3);
    fill(g, "#f0b98c");
    g.restore();
  };
  block(30, 560, 260, 80);
  block(62, 360, 196, 200);
  block(94, 200, 132, 160);
  block(118, 118, 84, 82);
  const dome = ramp(g.createLinearGradient(118, 0, 202, 0), [[0, "#fff6e4"], [0.55, "#e8dbc3"], [1, "#97a0b2"]]);
  g.fillStyle = dome;
  g.beginPath();
  g.arc(160, 114, 38, Math.PI, 0);
  g.fill();
  path(g, [[160, 78], [160, 34]]);
  stroke(g, PALETTE.brass, 5);
  g.fillStyle = PALETTE.gold;
  g.beginPath();
  g.arc(160, 32, 8, 0, Math.PI * 2);
  g.fill();
  arch(160, 196, 34, 60);
  arch(134, 352, 34, 90);
  arch(188, 352, 34, 90);
  arch(105, 556, 40, 112);
  arch(216, 556, 40, 112);
  g.fillStyle = PALETTE.terracotta;
  path(g, [[142, 372], [178, 372], [178, 510], [160, 490], [142, 510]]);
  g.fill();
  box(g, "rgba(92, 34, 24, 0.3)", 166, 372, 12, 124);
  return c;
}

/** Seeded buttes between the painted backdrop and the gorge: lit cap, fluted walls, talus skirt. */
export function bakeMesas(w: number, h: number, seed: number): HTMLCanvasElement {
  const c = surface(w * 1.25, h);
  const g = c.getContext("2d");
  if (!g) return c;
  const floor = h * 0.93;
  for (let i = 0; i < 5; i++) {
    const r1 = hash2(seed + i, 3), r2 = hash2(seed + i, 5);
    const mw = Math.min(h * 0.24, c.width * (0.05 + r1 * 0.09));
    const mh = h * (0.09 + r2 * 0.13);
    const x0 = ((i + 0.1 + r2 * 0.6) / 5) * c.width;
    const top = floor - mh;
    const flutes = 12;
    for (let n = 0; n < flutes; n++) {
      const u = n / flutes;
      const jag = hash2(seed + n, i + 20);
      // Sun sits upper left, so faces darken and cool toward the right.
      const light = 72 - u * 26 - jag * 7;
      const x = x0 + u * mw, fw = mw / flutes + 1;
      box(g, `hsl(${17 - u * 12}, ${48 - u * 16}%, ${light}%)`, x, top + jag * mh * 0.05, fw, mh * 0.62);
      path(g, [[x, top + mh * 0.6], [x + fw, top + mh * 0.6], [x0 + mw / 2 + (u + 1 / flutes - 0.5) * mw * 2 + 1, floor], [x0 + mw / 2 + (u - 0.5) * mw * 2, floor]]);
      fill(g, `hsl(${18 - u * 10}, ${50 - u * 14}%, ${light + 3 - jag * 3}%)`);
    }
    for (const v of [0.14, 0.3, 0.47]) box(g, "rgba(120, 58, 56, 0.16)", x0, top + mh * v, mw, mh * 0.035);
    box(g, "rgba(255, 240, 214, 0.55)", x0, top - 1, mw * 0.7, Math.max(2, h * 0.003));
  }
  path(g, [[c.width, h], [0, h]]);
  for (let x = 0; x <= c.width; x += 24) g.lineTo(x, floor - Math.sin((x / c.width) * 19 + seed) * h * 0.012);
  fill(g, "#dc9f7c");
  const haze = ramp(g.createLinearGradient(0, floor - h * 0.22, 0, h), [[0, "rgba(252, 226, 194, 0.12)"], [1, "rgba(252, 226, 194, 0.8)"]]);
  g.globalCompositeOperation = "source-atop";
  box(g, haze, 0, 0, c.width, h);
  return c;
}
