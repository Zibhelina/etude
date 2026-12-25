// OVERCLOCK board renderer: baked ceramic die, gold traces, Blender sprites, scopes, arcs, and the clocked synth.

import backdropUrl from "@/assets/games/overclock/backdrop.webp";
import capacitorUrl from "@/assets/games/overclock/capacitor-node.webp";
import relayUrl from "@/assets/games/overclock/relay-housing.webp";
import { FloatingTextPool, ParticlePool, Spring1D, TraumaShake, prefersReducedMotion } from "../shared/juice";
import { gameAudio } from "../shared/sound";
import { COLS, ROWS, STRIDE, cellAt, cellX, cellY, inputPin, isPad, outputPin, type Contract, type Die, type GateKind, type Hz, type Tool } from "./types";

export { backdropUrl };

const INK = "#f1ead8", GOLD = "#dcb66c", GOLD_DARK = "#6f5526", GOLD_LIGHT = "#fbe7b2", AMBER = "#ffb24a", HOT = "#fff0cf";
const ARC = "#8cc4ff", ARC_HOT = "#eef7ff", FAULT = "#ff8a6b";
const SANS = "'Inter', ui-sans-serif, system-ui, sans-serif", MONO = "'JetBrains Mono', ui-monospace, monospace";

// ── Layout ───────────────────────────────────────────────────────────────────

export interface Layout {
  readonly w: number; readonly h: number; readonly cell: number;
  readonly ox: number; readonly oy: number;
  /** Tall stages turn the die so signals flow downwards and pads stay finger-sized. */
  readonly portrait: boolean;
  readonly scopeW: number; readonly scopeH: number;
}

export function computeLayout(w: number, h: number): Layout {
  const wide = Math.min(w / 15.9, h / 7.7, 86), tall = Math.min(w / 7.6, h / 13.7, 64);
  const portrait = tall > wide;
  const cell = Math.max(18, portrait ? tall : wide);
  const long = 9 * cell, short = (ROWS - 1) * cell;
  return {
    w, h, cell, portrait,
    ox: (w - (portrait ? short : long)) / 2,
    oy: (h - (portrait ? long : short)) / 2,
    scopeW: portrait ? cell * 1.72 : Math.min(cell * 2.9, (w - long) / 2 - cell * 1.8),
    scopeH: cell * (portrait ? 0.72 : 0.92),
  };
}

export const centerOf = (l: Layout, cell: number): { x: number; y: number } =>
  l.portrait ? { x: l.ox + cellY(cell) * l.cell, y: l.oy + cellX(cell) * l.cell } : { x: l.ox + cellX(cell) * l.cell, y: l.oy + cellY(cell) * l.cell };

/** Nearest pad or pin slot under a point, or -1 off the board. */
export function cellFromPoint(l: Layout, px: number, py: number): number {
  const a = Math.round((px - l.ox) / l.cell), b = Math.round((py - l.oy) / l.cell);
  const x = l.portrait ? b : a, y = l.portrait ? a : b;
  return x < -1 || x > COLS || y < 0 || y >= ROWS ? -1 : cellAt(x, y);
}

// ── Gate symbols ─────────────────────────────────────────────────────────────

/** SVG path data on a 24 x 24 grid, shared by the parts tray and the die. */
export const SYMBOLS: Readonly<Record<Tool, string>> = {
  WIRE: "M2 17h6a3 3 0 0 0 3-3v-4a3 3 0 0 1 3-3h8",
  NOT: "M1 12h4M5 5v14l11-7zM16 12a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M20.4 12H23",
  NAND: "M1 8.5h4M1 15.5h4M5 5v14h5a7 7 0 0 0 0-14zM17 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0M21 12h2",
  AND: "M1 8.5h4M1 15.5h4M5 5v14h6a7 7 0 0 0 0-14zM18 12h5",
  OR: "M1 8.5h5M1 15.5h5M4 5c3 4.5 3 9.500 0 14c7 .3 12-2 15-7c-3-5-8-7.300-15-7zM19 12h4",
  XOR: "M1 8.500h4M1 15.500h4M3.500 5c3 4.500 3 9.500 0 14M6.500 5c3 4.500 3 9.500 0 14c6.500 .3 10.500-2 13-7c-2.500-5-6.500-7.300-13-7zM19.500 12h3.500",
  LATCH: "M1 8.500h4M5 4.500h14v15H5zM5 13.500l4 2.250l-4 2.250M19 8.500h4",
  ERASE: "M8 19h12M5 14.500l8-9a1.800 1.800 0 0 1 2.600-.1l3.800 3.600a1.800 1.800 0 0 1 .1 2.500L12.500 19H8.500l-3.500-3a1.200 1.200 0 0 1 0-1.500M9.500 9.500l6.500 6",
};
const symbolPaths = new Map<GateKind, Path2D>();
const symbolPath = (kind: GateKind): Path2D => {
  const path = symbolPaths.get(kind) ?? new Path2D(SYMBOLS[kind]);
  symbolPaths.set(kind, path);
  return path;
};

// ── Baking ───────────────────────────────────────────────────────────────────

const roundRect = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void => {
  g.beginPath(); g.roundRect(x, y, w, h, r);
};

function speckle(g: CanvasRenderingContext2D): CanvasPattern | null {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 160;
  const t = tile.getContext("2d");
  if (!t) return null;
  const img = t.createImageData(160, 160);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() - 0.5;
    img.data[i] = img.data[i + 1] = v > 0 ? 255 : 0;
    img.data[i + 2] = v > 0 ? 225 : 0;
    img.data[i + 3] = Math.abs(v) * (Math.random() < 0.06 ? 64 : 22);
  }
  t.putImageData(img, 0, 0);
  return g.createPattern(tile, "repeat");
}

function drawScrew(g: CanvasRenderingContext2D, x: number, y: number, r: number, angle: number): void {
  g.save(); g.translate(x, y);
  g.fillStyle = "rgba(0,0,0,.5)"; g.beginPath(); g.arc(0, r * 0.18, r * 1.24, 0, Math.PI * 2); g.fill();
  const metal = g.createLinearGradient(-r, -r, r, r);
  metal.addColorStop(0, "#f3dca2"); metal.addColorStop(0.5, "#a98645"); metal.addColorStop(1, "#5a4420");
  g.fillStyle = metal; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
  g.rotate(angle); g.fillStyle = "rgba(24,17,6,.86)"; g.fillRect(-r * 0.74, -r * 0.13, r * 1.48, r * 0.26);
  g.restore();
}

function drawPad(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.fillStyle = "rgba(0,0,0,.42)"; g.beginPath(); g.arc(x, y + r * 0.2, r * 1.2, 0, Math.PI * 2); g.fill();
  const ring = g.createLinearGradient(x - r, y - r, x + r, y + r);
  ring.addColorStop(0, "#e9cb8b"); ring.addColorStop(0.55, "#9c7a3c"); ring.addColorStop(1, "#5b4521");
  g.fillStyle = ring; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#14150f"; g.beginPath(); g.arc(x, y, r * 0.5, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "rgba(255,240,205,.28)"; g.lineWidth = Math.max(0.6, r * 0.1);
  g.beginPath(); g.arc(x, y, r * 0.55, 0.3, Math.PI - 0.3); g.stroke();
}

function drawPin(g: CanvasRenderingContext2D, l: Layout, cell: number): void {
  const { x, y } = centerOf(l, cell), s = l.cell;
  g.save(); g.translate(x, y);
  if (l.portrait) g.rotate(Math.PI / 2);
  const w = s * 0.92, h = s * 0.46;
  g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = s * 0.16; g.shadowOffsetY = s * 0.06;
  const gold = g.createLinearGradient(0, -h / 2, 0, h / 2);
  gold.addColorStop(0, "#fae6b0"); gold.addColorStop(0.35, "#d9b066"); gold.addColorStop(0.7, "#a17b38"); gold.addColorStop(1, "#6a4f22");
  g.fillStyle = gold; roundRect(g, -w / 2, -h / 2, w, h, s * 0.08); g.fill();
  g.shadowColor = "transparent";
  g.strokeStyle = "rgba(255,248,222,.5)"; g.lineWidth = 1; roundRect(g, -w / 2 + 1, -h / 2 + 1, w - 2, h - 2, s * 0.07); g.stroke();
  g.restore();
  g.fillStyle = "#1b160b"; g.beginPath(); g.arc(x, y, s * 0.17, 0, Math.PI * 2); g.fill();
}

function scopeRect(l: Layout, cell: number): { x: number; y: number; w: number; h: number } {
  const { x, y } = centerOf(l, cell), before = cellX(cell) < 0;
  if (l.portrait) return { x: x - l.scopeW / 2, y: before ? y - l.cell * 0.56 - l.scopeH : y + l.cell * 0.56, w: l.scopeW, h: l.scopeH };
  return { x: before ? x - l.cell * 0.58 - l.scopeW : x + l.cell * 0.58, y: y - l.scopeH / 2, w: l.scopeW, h: l.scopeH };
}

/** Paints everything that never moves onto its own layer, so frames only touch what is live. */
function bakeBoard(canvas: HTMLCanvasElement, l: Layout, c: Contract, dpr: number): void {
  canvas.width = Math.round(l.w * dpr); canvas.height = Math.round(l.h * dpr);
  const g = canvas.getContext("2d");
  if (!g) return;
  g.scale(dpr, dpr);
  const s = l.cell, m = s * 0.66;
  const x = l.ox - m, y = l.oy - m;
  const w = (l.portrait ? ROWS - 1 : COLS - 1) * s + m * 2, h = (l.portrait ? COLS - 1 : ROWS - 1) * s + m * 2;
  const r = s * 0.24;

  g.save();
  g.shadowColor = "rgba(0,0,0,.72)"; g.shadowBlur = s * 0.7; g.shadowOffsetY = s * 0.26;
  g.fillStyle = "#101109"; roundRect(g, x - 3, y - 2, w + 6, h + s * 0.14, r); g.fill();
  g.restore();
  const slab = g.createLinearGradient(x, y, x + w * 0.7, y + h);
  slab.addColorStop(0, "#4a4d3d"); slab.addColorStop(0.42, "#363930"); slab.addColorStop(1, "#24261f");
  g.fillStyle = slab; roundRect(g, x, y, w, h, r); g.fill();
  g.save(); g.clip();
  const grain = speckle(g);
  if (grain) { g.fillStyle = grain; g.fillRect(x, y, w, h); }
  const lamp = g.createRadialGradient(x + w * 0.18, y, s * 0.4, x + w * 0.18, y, Math.max(w, h) * 0.8);
  lamp.addColorStop(0, "rgba(255,206,128,.2)"); lamp.addColorStop(1, "rgba(255,206,128,0)");
  g.fillStyle = lamp; g.fillRect(x, y, w, h);
  g.restore();
  // Chamfered lip: lit along the top, shaded beneath.
  const lip = g.createLinearGradient(x, y, x, y + h);
  lip.addColorStop(0, "rgba(255,246,216,.42)"); lip.addColorStop(0.16, "rgba(255,246,216,.08)"); lip.addColorStop(1, "rgba(0,0,0,.55)");
  g.strokeStyle = lip; g.lineWidth = 1.5; roundRect(g, x + 0.75, y + 0.75, w - 1.5, h - 1.5, r - 1); g.stroke();
  g.strokeStyle = "rgba(220,182,108,.24)"; g.lineWidth = 1;
  roundRect(g, x + s * 0.17, y + s * 0.17, w - s * 0.34, h - s * 0.34, r * 0.6); g.stroke();
  const inset = s * 0.3;
  [[x + inset, y + inset, 0.5], [x + w - inset, y + inset, 1.9], [x + inset, y + h - inset, 2.6], [x + w - inset, y + h - inset, 0.1]]
    .forEach(([sx, sy, a]) => drawScrew(g, sx, sy, s * 0.095, a));

  for (let cell = 0; cell < STRIDE * ROWS; cell++) {
    if (!isPad(cell)) continue;
    const p = centerOf(l, cell);
    drawPad(g, p.x, p.y, s * 0.125);
  }
  const pins = [...c.inputs.map((name, i) => ({ name, cell: inputPin(c, i) })), ...c.outputs.map((name, i) => ({ name, cell: outputPin(c, i) }))];
  for (const { name, cell } of pins) {
    drawPin(g, l, cell);
    const b = scopeRect(l, cell);
    g.save();
    g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = s * 0.2; g.shadowOffsetY = s * 0.07;
    const rim = g.createLinearGradient(0, b.y, 0, b.y + b.h);
    rim.addColorStop(0, "#cda65c"); rim.addColorStop(0.5, "#806233"); rim.addColorStop(1, "#4d3a1c");
    g.fillStyle = rim; roundRect(g, b.x - 2.5, b.y - 2.5, b.w + 5, b.h + 5, 8); g.fill();
    g.restore();
    const glass = g.createLinearGradient(0, b.y, 0, b.y + b.h);
    glass.addColorStop(0, "#0b0b07"); glass.addColorStop(1, "#1d170b");
    g.fillStyle = glass; roundRect(g, b.x, b.y, b.w, b.h, 6); g.fill();
    g.fillStyle = "rgba(255,255,255,.05)"; roundRect(g, b.x + 2, b.y + 2, b.w - 4, b.h * 0.32, 5); g.fill();
    g.fillStyle = INK; g.textBaseline = "middle"; g.textAlign = "left";
    g.font = `700 ${Math.max(11, Math.round(s * 0.23))}px ${MONO}`;
    g.fillText(name, b.x + 6, b.y + b.h / 2);
  }
}

/** Darkens the pale render to smoked glass so ivory symbols read at phone size. */
function smoke(img: HTMLImageElement, strength: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const g = canvas.getContext("2d");
  if (!g) return canvas;
  const k = 256 / Math.max(img.naturalWidth, img.naturalHeight);
  const w = img.naturalWidth * k, h = img.naturalHeight * k;
  g.drawImage(img, (256 - w) / 2, (256 - h) / 2, w, h);
  g.globalCompositeOperation = "source-atop";
  const shade = g.createRadialGradient(128, 128, 20, 128, 128, 150);
  shade.addColorStop(0, `rgba(20,17,10,${strength})`); shade.addColorStop(0.62, `rgba(20,17,10,${strength * 0.86})`); shade.addColorStop(0.72, "rgba(20,17,10,.08)");
  g.fillStyle = shade; g.fillRect(0, 0, 256, 256);
  return canvas;
}

// ── Frame ────────────────────────────────────────────────────────────────────

export type ReadMark = "ok" | "bad" | undefined;
export interface FrameState {
  readonly contract: Contract;
  readonly die: Die;
  readonly strokePath: readonly number[] | null;
  readonly hover: number;
  /** Keyboard cursor, -1 while the pointer is in charge. */
  readonly cursor: number;
  readonly tool: Tool;
  /** Whether the pin or gate at a cell is currently driving high. */
  readonly high: (cell: number) => boolean;
  readonly vector: number;
  readonly marks: readonly (readonly ReadMark[])[];
  readonly fault: { readonly cell: number; readonly skew: number } | null;
  readonly demo: boolean;
}

export class BoardRenderer {
  layout: Layout = computeLayout(800, 500);
  readonly particles = new ParticlePool(220);
  readonly texts = new FloatingTextPool(12);
  readonly shake = new TraumaShake({ maxOffsetPx: 6 });
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly canvas: HTMLCanvasElement;
  private dpr = 1;
  private time = 0;
  private arcLife = 0;
  private arcSeed: number[] = [];
  private arcClock = 0;
  private readonly board: HTMLCanvasElement;
  private baked = "";
  private jolted = false;
  private relay: HTMLCanvasElement | null = null;
  private capacitor: HTMLCanvasElement | null = null;
  private readonly pops = new Map<number, Spring1D>();

  constructor(canvas: HTMLCanvasElement, board: HTMLCanvasElement) {
    this.canvas = canvas;
    this.board = board;
    this.ctx = canvas.getContext("2d");
    const load = (url: string, done: (img: HTMLImageElement) => void): void => {
      const img = new Image();
      img.onload = () => done(img);
      img.src = url;
    };
    load(relayUrl, (img) => { this.relay = smoke(img, 0.74); });
    load(capacitorUrl, (img) => { this.capacitor = smoke(img, 0.5); });
  }

  resize(w: number, h: number): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.layout = computeLayout(w, h);
    this.baked = "";
  }

  pop(cell: number): void {
    if (prefersReducedMotion()) return;
    const spring = new Spring1D(0.62, 420, 20);
    spring.setTarget(1);
    this.pops.set(cell, spring);
    const { x, y } = centerOf(this.layout, cell);
    this.particles.burst({ x, y, count: 9, colors: [GOLD, GOLD_LIGHT], speedMin: 30, speedMax: 110, sizeMin: 1, sizeMax: 2.4, lifeMin: 0.18, lifeMax: 0.4 });
  }

  spark(cell: number): void {
    const { x, y } = centerOf(this.layout, cell);
    this.arcLife = 1.5;
    this.shake.add(0.9, 0.34);
    this.particles.burst({ x, y, count: 46, colors: [ARC, ARC_HOT, "#ffd9a0"], speedMin: 90, speedMax: 420, sizeMin: 1.2, sizeMax: 3.2, gravity: 260, lifeMin: 0.3, lifeMax: 0.85, shape: "spark" });
  }

  celebrate(c: Contract): void {
    for (let i = 0; i < c.outputs.length; i++) {
      const { x, y } = centerOf(this.layout, outputPin(c, i));
      this.particles.burst({ x, y, count: 34, colors: [AMBER, GOLD_LIGHT, GOLD], speedMin: 50, speedMax: 260, sizeMin: 1.4, sizeMax: 3.4, lifeMin: 0.4, lifeMax: 0.95 });
    }
  }

  private tracePath(path: readonly number[]): Path2D {
    const p = new Path2D(), l = this.layout;
    const pts = path.map((cell) => centerOf(l, cell));
    p.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) p.arcTo(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, l.cell * 0.34);
    const end = pts[pts.length - 1];
    p.lineTo(end.x, end.y);
    return p;
  }

  private drawTrace(g: CanvasRenderingContext2D, path: readonly number[], live: boolean, dull: boolean): void {
    const p = this.tracePath(path), s = this.layout.cell;
    const line = (width: number, style: string): void => { g.lineWidth = width; g.strokeStyle = style; g.stroke(p); };
    g.lineCap = "round"; g.lineJoin = "round";
    g.save(); g.translate(0, s * 0.045); line(s * 0.24, "rgba(0,0,0,.44)"); g.restore();
    if (live) {
      g.save(); g.globalCompositeOperation = "lighter";
      line(s * 0.56, "rgba(255,140,30,.09)"); line(s * 0.36, "rgba(255,150,40,.2)");
      g.restore();
    }
    line(s * 0.19, dull ? "#3d3220" : live ? "#a8590f" : GOLD_DARK);
    line(s * 0.135, live ? "#ffa733" : dull ? "#8d7547" : GOLD);
    g.save(); g.translate(-s * 0.012, -s * 0.026); line(Math.max(1, s * 0.035), dull ? "rgba(255,240,205,.2)" : "rgba(255,244,212,.8)"); g.restore();
    if (!live) return;
    g.save();
    g.setLineDash([s * 0.14, s * 0.86]);
    g.lineDashOffset = prefersReducedMotion() ? 0 : -this.time * s * 2.6;
    line(s * 0.2, "rgba(255,220,150,.45)"); line(s * 0.1, "#fffaf0");
    g.restore();
  }

  private drawGate(g: CanvasRenderingContext2D, cell: number, kind: GateKind, on: boolean, ghost: boolean): void {
    const { x, y } = centerOf(this.layout, cell), s = this.layout.cell;
    const sprite = kind === "LATCH" ? this.capacitor : this.relay;
    const size = s * 1.1 * (this.pops.get(cell)?.value ?? 1);
    g.save(); g.translate(x, y);
    if (ghost) g.globalAlpha = 0.45;
    else {
      const shadow = g.createRadialGradient(0, s * 0.1, s * 0.1, 0, s * 0.1, s * 0.62);
      shadow.addColorStop(0, "rgba(0,0,0,.7)"); shadow.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = shadow; g.fillRect(-s * 0.7, -s * 0.6, s * 1.4, s * 1.4);
    }
    if (this.layout.portrait) g.rotate(Math.PI / 2);
    if (sprite) g.drawImage(sprite, -size / 2, -size / 2, size, size);
    if (on) {
      g.save(); g.globalCompositeOperation = "lighter";
      const glow = g.createRadialGradient(0, size * 0.1, 0, 0, size * 0.1, size * 0.52);
      glow.addColorStop(0, "rgba(255,166,56,.62)"); glow.addColorStop(0.5, "rgba(255,138,30,.24)"); glow.addColorStop(1, "rgba(255,130,20,0)");
      g.fillStyle = glow; g.fillRect(-size * 0.6, -size * 0.6, size * 1.2, size * 1.2);
      g.restore();
    }
    const k = (size * 0.5) / 24;
    g.scale(k, k); g.translate(-12, -12);
    g.lineCap = "round"; g.lineJoin = "round";
    g.strokeStyle = "rgba(0,0,0,.6)"; g.lineWidth = 4.6; g.stroke(symbolPath(kind));
    g.strokeStyle = on ? HOT : INK; g.lineWidth = 2.3; g.stroke(symbolPath(kind));
    g.restore();
  }

  private drawScope(g: CanvasRenderingContext2D, cell: number, bits: readonly number[], vector: number, marks: readonly ReadMark[] | null): void {
    const b = scopeRect(this.layout, cell);
    const left = b.x + Math.max(20, this.layout.cell * 0.4), w = b.x + b.w - 5 - left;
    const step = w / bits.length, hi = b.y + b.h * 0.24, lo = b.y + b.h * 0.76;
    const level = (i: number): number => (bits[i] ? hi : lo);
    g.fillStyle = "rgba(255,178,74,.16)"; g.fillRect(left + vector * step, b.y + 2, step, b.h - 4);
    const wave = new Path2D();
    bits.forEach((_, i) => {
      if (i === 0) wave.moveTo(left, level(0)); else wave.lineTo(left + i * step, level(i));
      wave.lineTo(left + (i + 1) * step, level(i));
    });
    g.lineJoin = "round"; g.lineCap = "butt";
    if (!marks) {
      g.strokeStyle = "rgba(255,170,60,.25)"; g.lineWidth = 5; g.stroke(wave);
      g.strokeStyle = AMBER; g.lineWidth = 1.8; g.stroke(wave);
      return;
    }
    // Target stays a quiet ivory guide; verified slots light up over it, wrong ones show the actual level.
    g.strokeStyle = "rgba(241,234,216,.5)"; g.lineWidth = 1.6; g.stroke(wave);
    bits.forEach((bit, i) => {
      const mark = marks[i];
      if (!mark) return;
      const at = mark === "ok" ? level(i) : bit ? lo : hi, x0 = left + i * step;
      g.strokeStyle = mark === "ok" ? "rgba(255,170,60,.32)" : "rgba(255,110,80,.3)"; g.lineWidth = 6;
      g.beginPath(); g.moveTo(x0, at); g.lineTo(x0 + step, at); g.stroke();
      g.strokeStyle = mark === "ok" ? AMBER : FAULT; g.lineWidth = 2.6;
      if (mark === "bad") g.setLineDash([3, 2.5]);
      g.stroke(); g.setLineDash([]);
    });
  }

  private drawArc(g: CanvasRenderingContext2D, state: FrameState, dt: number): void {
    const fault = state.fault;
    if (!fault) { this.arcLife = 0; return; }
    const s = this.layout.cell, hub = centerOf(this.layout, fault.cell);
    this.arcLife = Math.max(0, this.arcLife - dt);
    this.arcClock -= dt;
    if (this.arcClock <= 0 && !prefersReducedMotion()) {
      this.arcClock = 0.05;
      this.arcSeed = Array.from({ length: 48 }, () => Math.random() - 0.5);
    }
    const ends = state.die.traces.filter((t) => t.path[t.path.length - 1] === fault.cell).map((t) => t.path[Math.max(0, t.path.length - 3)]);
    // The big discharge fades to an occasional crackle, so the fault stays findable.
    const strength = this.arcLife > 0 ? Math.min(1, this.arcLife) : prefersReducedMotion() || Math.sin(this.time * 5) > 0.82 ? 0.5 : 0;
    g.save(); g.lineCap = "round"; g.lineJoin = "round";
    if (strength > 0) {
      g.globalCompositeOperation = "lighter";
      const halo = g.createRadialGradient(hub.x, hub.y, 0, hub.x, hub.y, s * 1.5);
      halo.addColorStop(0, `rgba(110,170,255,${0.42 * strength})`); halo.addColorStop(1, "rgba(110,170,255,0)");
      g.fillStyle = halo; g.fillRect(hub.x - s * 1.5, hub.y - s * 1.5, s * 3, s * 3);
      ends.forEach((cell, e) => {
        const from = centerOf(this.layout, cell);
        const bolt = new Path2D();
        bolt.moveTo(from.x, from.y);
        for (let i = 1; i < 8; i++) {
          const u = i / 8, j = (e * 16 + i * 2) % 46;
          bolt.lineTo(from.x + (hub.x - from.x) * u + (this.arcSeed[j] ?? 0) * s * 0.5, from.y + (hub.y - from.y) * u + (this.arcSeed[j + 1] ?? 0) * s * 0.5);
        }
        bolt.lineTo(hub.x, hub.y);
        g.strokeStyle = `rgba(90,150,255,${0.4 * strength})`; g.lineWidth = s * 0.17; g.stroke(bolt);
        g.strokeStyle = `rgba(238,247,255,${strength})`; g.lineWidth = Math.max(1.4, s * 0.035); g.stroke(bolt);
      });
    }
    g.restore();
    if (fault.skew > 0) {
      const label = `Δ${fault.skew}`, size = Math.max(12, s * 0.24);
      g.font = `700 ${size}px ${MONO}`;
      const w = g.measureText(label).width + size, x = hub.x - w / 2, y = hub.y - s * 0.92;
      g.fillStyle = "#101620"; roundRect(g, x, y, w, size * 1.55, size * 0.78); g.fill();
      g.strokeStyle = ARC; g.lineWidth = 1.2; g.stroke();
      g.fillStyle = ARC_HOT; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(label, hub.x, y + size * 0.8);
    }
  }

  draw(state: FrameState, dt: number): void {
    const g = this.ctx, l = this.layout, c = state.contract, s = l.cell;
    if (!g) return;
    this.time += dt;
    this.particles.step(dt); this.texts.step(dt);
    for (const [cell, spring] of this.pops) { spring.step(dt); if (spring.isSettled(0.004)) this.pops.delete(cell); }
    const key = `${c.id}:${l.w}x${l.h}:${this.dpr}`;
    if (this.baked !== key) { this.baked = key; bakeBoard(this.board, l, c, this.dpr); }

    const jolt = this.shake.step(dt);
    if (jolt.intensity > 0 || this.jolted) {
      this.jolted = jolt.intensity > 0;
      this.canvas.style.transform = this.board.style.transform = this.jolted ? `translate(${jolt.x}px, ${jolt.y}px)` : "";
    }
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, l.w, l.h);

    for (const { path } of state.die.traces) {
      const end = path[path.length - 1];
      const joined = state.die.gates.has(end) || cellX(end) === COLS;
      this.drawTrace(g, path, state.high(path[0]), !joined);
    }
    if (state.strokePath && state.strokePath.length > 1) this.drawTrace(g, state.strokePath, true, false);

    c.inputs.forEach((_, i) => {
      const cell = inputPin(c, i), p = centerOf(l, cell);
      if (state.high(cell)) this.lamp(g, p.x, p.y, s * (0.62 + Math.sin(this.time * 4) * 0.05));
      this.drawScope(g, cell, Array.from({ length: 1 << c.inputs.length }, (_u, v) => (v >> i) & 1), state.vector, null);
    });
    c.outputs.forEach((_, o) => {
      const cell = outputPin(c, o), p = centerOf(l, cell);
      if (state.high(cell)) this.lamp(g, p.x, p.y, s * 0.62);
      this.drawScope(g, cell, Array.from({ length: 1 << c.inputs.length }, (_u, v) => (c.truth[o] >> v) & 1), state.vector, state.marks[o] ?? []);
    });

    for (const [cell, kind] of state.die.gates) this.drawGate(g, cell, kind, state.high(cell), false);
    this.drawFocus(g, state);
    if (state.demo) this.drawDemo(g, c, state.die.gates.size === 0);
    this.drawArc(g, state, dt);

    this.particles.forEachActive((p, alpha) => {
      g.globalAlpha = alpha; g.fillStyle = p.color; g.strokeStyle = p.color;
      if (p.shape === "spark") {
        g.lineWidth = p.size * 0.7; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); g.stroke();
      } else { g.beginPath(); g.arc(p.x, p.y, p.size, 0, Math.PI * 2); g.fill(); }
    });
    this.texts.forEachActive((t, alpha) => {
      g.globalAlpha = alpha; g.fillStyle = t.color; g.textAlign = "center"; g.textBaseline = "middle";
      g.font = `700 ${16 * t.scale}px ${SANS}`; g.fillText(t.text, t.x, t.y);
    });
    g.globalAlpha = 1;
  }

  private lamp(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    g.save(); g.globalCompositeOperation = "lighter";
    const glow = g.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, "rgba(255,226,160,1)"); glow.addColorStop(0.24, "rgba(255,168,58,.72)"); glow.addColorStop(1, "rgba(255,140,30,0)");
    g.fillStyle = glow; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  private drawFocus(g: CanvasRenderingContext2D, state: FrameState): void {
    const cell = state.cursor >= 0 ? state.cursor : state.hover;
    if (cell < 0) return;
    const { x, y } = centerOf(this.layout, cell), s = this.layout.cell;
    const { tool, die } = state;
    if (tool !== "WIRE" && tool !== "ERASE" && isPad(cell) && !die.gates.has(cell) && !state.strokePath) this.drawGate(g, cell, tool, false, true);
    g.strokeStyle = tool === "ERASE" ? FAULT : state.cursor >= 0 ? INK : "rgba(241,234,216,.6)";
    g.lineWidth = state.cursor >= 0 ? 2.4 : 1.5;
    roundRect(g, x - s * 0.47, y - s * 0.47, s * 0.94, s * 0.94, s * 0.16); g.stroke();
  }

  /** First-run cue: pulses the center pad until NOT is placed, and animates a light bead from A to Q. */
  private drawDemo(g: CanvasRenderingContext2D, c: Contract, highlightPad: boolean): void {
    const a = centerOf(this.layout, inputPin(c, 0)), b = centerOf(this.layout, outputPin(c, 0));
    const u = prefersReducedMotion() ? 0.5 : Math.min(1, (this.time * 0.5) % 1.35);
    const x = a.x + (b.x - a.x) * u, y = a.y + (b.y - a.y) * u;
    g.save(); g.lineCap = "round"; g.strokeStyle = "rgba(255,196,104,.55)"; g.lineWidth = this.layout.cell * 0.09;
    g.setLineDash([1, this.layout.cell * 0.25]);
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(x, y); g.stroke(); g.restore();
    if (highlightPad) {
      const target = centerOf(this.layout, cellAt(4, c.inputRows[0] ?? 3));
      const pulse = prefersReducedMotion() ? 0.85 : 0.65 + 0.35 * Math.sin(this.time * 4.5);
      this.lamp(g, target.x, target.y, this.layout.cell * (0.48 + 0.08 * pulse));
      g.save();
      g.strokeStyle = `rgba(255,214,128,${0.5 + 0.45 * pulse})`;
      g.lineWidth = Math.max(1.5, this.layout.cell * 0.055);
      g.beginPath(); g.arc(target.x, target.y, this.layout.cell * (0.24 + 0.05 * pulse), 0, Math.PI * 2); g.stroke();
      g.restore();
    }
    if (u < 1) this.lamp(g, x, y, this.layout.cell * 0.42);
  }
}

// ── Sound ────────────────────────────────────────────────────────────────────

interface Voice { type: OscillatorType; from: number; to: number; gain: number; length: number; cutoff: number; pan?: number; delay?: number; }

function voice(v: Voice): void {
  const ctx = gameAudio.getContext(), bus = gameAudio.getSfxBus();
  if (!ctx || !bus || ctx.state !== "running" || gameAudio.isMuted()) return;
  const t = ctx.currentTime + (v.delay ?? 0);
  const osc = ctx.createOscillator(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
  osc.type = v.type;
  osc.frequency.setValueAtTime(v.from, t); osc.frequency.exponentialRampToValueAtTime(v.to, t + v.length);
  filter.type = "lowpass"; filter.Q.value = 5;
  filter.frequency.setValueAtTime(v.cutoff, t); filter.frequency.exponentialRampToValueAtTime(Math.max(120, v.cutoff * 0.22), t + v.length);
  gain.gain.setValueAtTime(0.0001, t); gain.gain.linearRampToValueAtTime(v.gain, t + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + v.length);
  pan.pan.value = v.pan ?? 0;
  osc.connect(filter).connect(gain).connect(pan).connect(bus);
  osc.onended = () => pan.disconnect();
  osc.start(t); osc.stop(t + v.length + 0.02);
}

const ARPEGGIO = [0, 7, 10, 14, 15, 14, 10, 7, -2, 5, 10, 12, 17, 12, 10, 5];

export const sfx = {
  /** Two-stage mechanical switch: a bright click, then the bottoming-out thock. */
  key(): void {
    voice({ type: "square", from: 2300, to: 1500, gain: 0.05, length: 0.012, cutoff: 5200 });
    voice({ type: "triangle", from: 320, to: 120, gain: 0.24, length: 0.05, cutoff: 1500, delay: 0.014 });
  },
  trace(length: number): void {
    voice({ type: "triangle", from: 880 + Math.min(14, length) * 46, to: 820 + Math.min(14, length) * 46, gain: 0.07, length: 0.045, cutoff: 5200 });
  },
  link(): void { gameAudio.playUiTick("brass"); },
  erase(): void { voice({ type: "triangle", from: 420, to: 150, gain: 0.15, length: 0.07, cutoff: 1600 }); },
  detent(step: number): void { voice({ type: "square", from: 900 + step * 130, to: 420, gain: 0.06, length: 0.022, cutoff: 3600 }); },
  /** One verified clock tick. Faster clocks open the filter, so 64 Hz audibly strains. */
  clock(tick: number, hz: Hz): void {
    const note = 130.81 * Math.pow(2, ARPEGGIO[tick % ARPEGGIO.length] / 12);
    const heat = Math.log2(hz) / 6;
    voice({ type: "sawtooth", from: note, to: note, gain: 0.085, length: 0.26 - heat * 0.12, cutoff: 900 + heat * 2300, pan: Math.sin(tick) * 0.3 });
    if (tick % 4 === 0) voice({ type: "sine", from: note / 2, to: note / 2, gain: 0.14, length: 0.24, cutoff: 700 });
  },
  arc(): void {
    for (let i = 0; i < 5; i++) voice({ type: "sawtooth", from: 118 + (i % 2) * 63, to: 58, gain: 0.17 - i * 0.022, length: 0.09, cutoff: 4200, delay: i * 0.055, pan: i % 2 ? 0.25 : -0.25 });
    gameAudio.playShatter();
  },
} as const;
