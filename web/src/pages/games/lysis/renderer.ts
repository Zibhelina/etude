// Dark-field microscopy renderer: Blender sprites and pre-baked cell art composited with additive luminescence.

import { FloatingTextPool, ParticlePool, TraumaShake, prefersReducedMotion } from "../shared/juice.ts";
import { clamp, elongation, feverBand } from "./biology.ts";
import { PLAYER_R, beamRange, haloPosition } from "./sim.ts";
import {
  EPITOPES, EPITOPE_COLORS, FEVER_MIN, HEX_R, WORLD_H, WORLD_W,
  type Epitope, type HexCell, type LysisState, type Pathogen, type SimEvent,
} from "./types.ts";

export interface LysisImages {
  readonly backdrop: HTMLImageElement | null; readonly macrophage: HTMLImageElement | null;
  readonly antibody: HTMLImageElement | null; readonly virion: HTMLImageElement | null; readonly phage: HTMLImageElement | null;
}
export interface Joystick { ox: number; oy: number; x: number; y: number }

interface Ring { life: number; max: number; x: number; y: number; r: number; color: string; width: number }
interface Arc { life: number; max: number; x: number; y: number; x2: number; y2: number; color: string }
interface Mote { x: number; y: number; r: number; depth: number; phase: number; alpha: number }
interface Bakes {
  px: number; hex: Record<HexCell["state"], HTMLCanvasElement[]>; rods: HTMLCanvasElement[]; capsules: HTMLCanvasElement[];
  virion: HTMLCanvasElement; boss: HTMLCanvasElement; phage: HTMLCanvasElement; macrophage: HTMLCanvasElement;
  antibodies: HTMLCanvasElement[]; crests: HTMLCanvasElement[]; bCells: HTMLCanvasElement[]; tCell: HTMLCanvasElement;
  plasmid: HTMLCanvasElement; glows: Map<string, HTMLCanvasElement>;
}

const TAU = Math.PI * 2;
const CYAN = "#9de9ee", GOLD = "#f4c767", CRIMSON = "#f0607a", VIOLET = "#c3b2ff", EMERALD = "#6fdcaa";
const ROD_FRAMES = 9;
const MAX_RINGS = 28, MAX_ARCS = 48;
const FONT = "'Inter Tight', 'Inter', ui-sans-serif, system-ui, sans-serif";

function surface(w: number, h: number): { cv: HTMLCanvasElement; c: CanvasRenderingContext2D } {
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.ceil(w)); cv.height = Math.max(1, Math.ceil(h));
  const c = cv.getContext("2d");
  if (!c) throw new Error("2D canvas is unavailable");
  return { cv, c };
}

/** Square bake in world units, origin at the centre. */
function bake(units: number, px: number, paint: (c: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const { cv, c } = surface(units * px, units * px);
  c.setTransform(px, 0, 0, px, cv.width / 2, cv.height / 2); c.imageSmoothingQuality = "high";
  paint(c);
  return cv;
}

function radial(c: CanvasRenderingContext2D, x: number, y: number, r: number, stops: readonly (readonly [number, string])[]): CanvasGradient {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  for (const [at, color] of stops) g.addColorStop(at, color);
  return g;
}

function hexPath(c: CanvasRenderingContext2D, r: number): void {
  c.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU - Math.PI / 2;
    c[i === 0 ? "moveTo" : "lineTo"](Math.cos(a) * r, Math.sin(a) * r);
  }
  c.closePath();
}

/** Epitope silhouettes: barbed triangle, hooked crescent, crowned hexagon. */
export function crestPath(c: CanvasRenderingContext2D, e: Epitope, r: number): void {
  if (e === 0) {
    c.beginPath(); c.moveTo(0, -r); c.lineTo(r * 0.95, r * 0.72); c.lineTo(0, r * 0.3); c.lineTo(-r * 0.95, r * 0.72);
    c.closePath();
  } else if (e === 1) {
    c.beginPath(); c.arc(0, 0, r * 0.94, Math.PI * 0.28, Math.PI * 1.72);
    c.quadraticCurveTo(-r * 0.38, 0, Math.cos(Math.PI * 0.28) * r * 0.94, Math.sin(Math.PI * 0.28) * r * 0.94);
    c.closePath();
  } else hexPath(c, r * 0.98);
}

function sphere(c: CanvasRenderingContext2D, r: number, core: string, rim: string): void {
  c.fillStyle = radial(c, 0, 0, r, [[0, core], [0.72, core], [0.9, rim], [1, "rgba(255,255,255,0.10)"]]);
  c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
  c.fillStyle = radial(c, -r * 0.35, -r * 0.42, r * 0.55, [[0, "rgba(255,255,255,0.72)"], [1, "rgba(255,255,255,0)"]]);
  c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
}

function drawSprite(c: CanvasRenderingContext2D, img: HTMLImageElement | null, size: number, fallback: readonly [string, string]): void {
  if (!img || !img.naturalWidth) { sphere(c, size * 0.36, fallback[0], fallback[1]); return; }
  const k = size / Math.max(img.naturalWidth, img.naturalHeight);
  c.drawImage(img, (-img.naturalWidth * k) / 2, (-img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
}

function tint(c: CanvasRenderingContext2D, color: string, alpha: number): void {
  c.save(); c.globalCompositeOperation = "source-atop"; c.globalAlpha = alpha; c.fillStyle = color;
  c.fillRect(-500, -500, 1000, 1000); c.restore();
}

/** Radial grade confined to the pixels already painted. */
function shade(c: CanvasRenderingContext2D, r: number, core: string, rim: string): void {
  c.save();
  c.globalCompositeOperation = "source-atop";
  c.fillStyle = radial(c, 0, 0, r, [[0, core], [0.5, core], [1, rim]]);
  c.fillRect(-r * 2, -r * 2, r * 4, r * 4);
  c.restore();
}

function paintHex(c: CanvasRenderingContext2D, state: HexCell["state"], variant: number): void {
  const palettes = {
    healthy: { mid: "rgba(18,80,96,0.20)", edge: "rgba(84,196,190,0.42)", line: "rgba(126,214,206,0.50)", nucleus: "rgba(98,92,184,0.34)" },
    infected: { mid: "rgba(150,22,66,0.72)", edge: "rgba(238,72,112,0.62)", line: "rgba(255,150,170,0.90)", nucleus: "rgba(92,10,52,0.90)" },
    cleared: { mid: "rgba(96,196,190,0.20)", edge: "rgba(186,244,232,0.40)", line: "rgba(214,250,240,0.70)", nucleus: "rgba(160,220,214,0.16)" },
    dead: { mid: "rgba(3,7,12,0.72)", edge: "rgba(26,30,42,0.62)", line: "rgba(110,84,104,0.40)", nucleus: "rgba(40,24,40,0.50)" },
  } as const;
  const p = palettes[state];
  hexPath(c, HEX_R - 2.2);
  c.fillStyle = radial(c, 0, 0, HEX_R, [[0, p.mid], [0.62, p.mid], [1, p.edge]]); c.fill(); c.save(); c.clip();
  const seed = variant * 2.1 + 0.7;
  const nx = Math.cos(seed) * 9, ny = Math.sin(seed * 1.7) * 8;
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4 + seed, d = 14 + ((i * 17 + variant * 7) % 36);
    c.fillStyle = state === "infected" ? "rgba(255,170,186,0.42)" : state === "dead" ? "rgba(130,110,130,0.14)" : "rgba(160,236,226,0.24)";
    c.beginPath(); c.arc(Math.cos(a) * d, Math.sin(a) * d, 0.8 + (i % 3) * 0.55, 0, TAU); c.fill();
  }
  c.translate(nx, ny); c.rotate(seed * 1.9); c.scale(1.24 - variant * 0.1, 0.9);
  c.fillStyle = radial(c, -3, -4, 19, [[0, p.nucleus], [0.7, p.nucleus], [1, "rgba(0,0,0,0)"]]);
  c.beginPath(); c.arc(0, 0, 19, 0, TAU); c.fill();
  if (state !== "dead") {
    c.fillStyle = radial(c, -5, -6, 8, [[0, "rgba(255,255,255,0.20)"], [1, "rgba(255,255,255,0)"]]);
    c.beginPath(); c.arc(-5, -6, 8, 0, TAU); c.fill();
  }
  c.restore();
  // Double membrane: soft body, then a fine lit edge.
  c.lineJoin = "round";
  hexPath(c, HEX_R - 2);
  c.strokeStyle = p.line; c.globalAlpha = 0.3; c.lineWidth = 4.4; c.stroke(); c.globalAlpha = 0.85; c.lineWidth = 1.1;
  if (state === "dead") c.setLineDash([9, 6]);
  c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
}

/** Rod with a waist that tightens as division approaches. `t` runs 0 (resting) to 1 (about to split). */
function paintRod(c: CanvasRenderingContext2D, t: number, capsule: boolean): void {
  const r = 11.5, half = 10 + t * 15, waist = r * (1 - 0.72 * Math.max(0, (t - 0.35) / 0.65));
  const outline = (grow: number) => {
    const R = r + grow, W = waist + grow;
    c.beginPath(); c.arc(-half, 0, R, Math.PI / 2, Math.PI * 1.5);
    c.bezierCurveTo(-half * 0.35, -R, -half * 0.3, -W, 0, -W);
    c.bezierCurveTo(half * 0.3, -W, half * 0.35, -R, half, -R); c.arc(half, 0, R, -Math.PI / 2, Math.PI / 2);
    c.bezierCurveTo(half * 0.35, R, half * 0.3, W, 0, W); c.bezierCurveTo(-half * 0.3, W, -half * 0.35, R, -half, R);
    c.closePath();
  };
  c.lineCap = "round"; c.strokeStyle = capsule ? "rgba(248,210,130,0.42)" : "rgba(196,176,255,0.36)";
  c.lineWidth = 0.8;
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * TAU, cx = Math.cos(a) >= 0 ? half : -half;
    const len = 5 + ((i * 7) % 5);
    const bx = cx * (Math.abs(Math.cos(a)) > 0.25 ? 1 : ((i % 5) - 2) / 2.4) + Math.cos(a) * r, by = Math.sin(a) * r;
    c.beginPath(); c.moveTo(bx, by);
    c.quadraticCurveTo(bx + Math.cos(a + 0.4) * len * 0.6, by + Math.sin(a + 0.4) * len * 0.6, bx + Math.cos(a) * len, by + Math.sin(a) * len);
    c.stroke();
  }
  if (capsule) {
    outline(5);
    c.fillStyle = "rgba(244,199,103,0.20)"; c.fill();
    c.strokeStyle = "rgba(255,224,150,0.75)"; c.lineWidth = 1.2; c.stroke();
  }
  outline(0);
  const g = c.createLinearGradient(0, -r, 0, r);
  g.addColorStop(0, "#c7b4ff"); g.addColorStop(0.28, "#8468d6"); g.addColorStop(0.72, "#4b3596"); g.addColorStop(1, "#8a74dc");
  c.fillStyle = g; c.fill(); c.save(); c.clip();
  for (let i = 0; i < 22; i++) {
    const gx = (((i * 37) % 100) / 50 - 1) * (half + 6), gy = (((i * 61) % 100) / 50 - 1) * 7.5;
    c.fillStyle = i % 3 === 0 ? "rgba(255,206,120,0.85)" : "rgba(232,220,255,0.35)";
    c.beginPath(); c.arc(gx, gy, 0.7 + (i % 4) * 0.35, 0, TAU); c.fill();
  }
  c.fillStyle = "rgba(255,255,255,0.34)"; c.beginPath(); c.ellipse(0, -r * 0.58, half + 5, 2.1, 0, 0, TAU); c.fill();
  c.restore();
  outline(-0.4);
  c.strokeStyle = "rgba(222,210,255,0.85)"; c.lineWidth = 1; c.stroke();
}

function paintCrest(c: CanvasRenderingContext2D, e: Epitope): void {
  c.fillStyle = "rgba(8,14,24,0.86)"; c.beginPath(); c.arc(0, 0, 10.6, 0, TAU); c.fill();
  c.strokeStyle = EPITOPE_COLORS[e]; c.lineWidth = 1.2; c.globalAlpha = 0.7; c.stroke(); c.globalAlpha = 1;
  if (e === 1) c.translate(1.2, 0);
  crestPath(c, e, 6.7);
  const g = c.createLinearGradient(0, -7, 0, 7);
  g.addColorStop(0, "#ffffff"); g.addColorStop(0.45, EPITOPE_COLORS[e]); g.addColorStop(1, EPITOPE_COLORS[e]);
  c.fillStyle = g; c.fill();
}

function paintPlasmid(c: CanvasRenderingContext2D): void {
  for (const phase of [0, Math.PI]) {
    c.beginPath();
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * TAU, r = 25 + Math.sin(a * 11 + phase) * 2.1;
      c[i === 0 ? "moveTo" : "lineTo"](Math.cos(a) * r, Math.sin(a) * r);
    }
    c.strokeStyle = "rgba(244,199,103,0.28)"; c.lineWidth = 4; c.stroke();
    c.strokeStyle = phase ? "#fff0c4" : GOLD; c.lineWidth = 1.3; c.stroke();
  }
}

export class LysisRenderer {
  readonly particles = new ParticlePool(420);
  readonly texts = new FloatingTextPool(36);
  readonly shake = new TraumaShake({ maxOffsetPx: 8 });
  private readonly ctx: CanvasRenderingContext2D;
  private readonly images: LysisImages;
  private readonly rings: Ring[] = []; private readonly arcs: Arc[] = [];
  private readonly motes: Mote[];
  private readonly wobbleA = surface(8, 8); private readonly wobbleB = surface(8, 8);
  private bakes: Bakes | null = null;
  private lens: { edge: HTMLCanvasElement; fever: HTMLCanvasElement; storm: HTMLCanvasElement } | null = null;
  private w = 1; private h = 1; private dpr = 1; private scale = 1;
  private camX = WORLD_W / 2; private camY = WORLD_H / 2;
  private clock = 0; private heat = 0; private storm = 0; private flash = 0;

  constructor(canvas: HTMLCanvasElement, images: LysisImages) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("2D canvas is unavailable");
    this.ctx = ctx; this.images = images;
    this.motes = Array.from({ length: 46 }, (_, i) => ({
      x: Math.random(), y: Math.random(), r: i < 9 ? 16 + Math.random() * 30 : 1 + Math.random() * 2.6,
      depth: 0.2 + Math.random() * 1.1, phase: Math.random() * TAU, alpha: i < 9 ? 0.05 + Math.random() * 0.05 : 0.2 + Math.random() * 0.35,
    }));
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.w = Math.max(1, cssW); this.h = Math.max(1, cssH); this.dpr = clamp(dpr, 0.6, 2);
    const cv = this.ctx.canvas;
    cv.width = Math.round(this.w * this.dpr); cv.height = Math.round(this.h * this.dpr);
    this.scale = Math.max(this.w / WORLD_W, this.h / WORLD_H, 0.74);
    const px = this.scale * this.dpr;
    if (!this.bakes || Math.abs(this.bakes.px / px - 1) > 0.04) this.bakes = this.bakeAll(px);
    this.lens = this.bakeLens();
  }

  reset(): void {
    this.rings.length = 0; this.arcs.length = 0;
    this.particles.clear(); this.texts.clear();
    this.shake.reset();
    this.camX = WORLD_W / 2; this.camY = WORLD_H / 2; this.flash = 0;
  }

  toWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: (sx - this.w / 2) / this.scale + this.camX, y: (sy - this.h / 2) / this.scale + this.camY };
  }

  private bakeAll(px: number): Bakes {
    const im = this.images;
    const hexes = (state: HexCell["state"]) => [0, 1, 2].map((v) => bake(HEX_R * 2.1, px, (c) => paintHex(c, state, v)));
    const rods = (capsule: boolean) => Array.from({ length: ROD_FRAMES }, (_, i) => bake(100, px, (c) => {
      c.scale(1.12, 1.12);
      paintRod(c, i / (ROD_FRAMES - 1), capsule);
    }));
    return {
      px,
      hex: { healthy: hexes("healthy"), infected: hexes("infected"), cleared: hexes("cleared"), dead: hexes("dead") },
      rods: rods(false), capsules: rods(true),
      virion: bake(44, px, (c) => drawSprite(c, im.virion, 43, ["#c23a4c", "#ff8f8f"])),
      boss: bake(200, px, (c) => { drawSprite(c, im.virion, 196, ["#8c2a4c", "#ff8f8f"]); shade(c, 92, "rgba(150,40,120,0.30)", "rgba(34,8,60,0.78)"); }),
      phage: bake(50, px, (c) => drawSprite(c, im.phage, 49, ["#2f9e72", GOLD])),
      macrophage: bake(156, px, (c) => {
        drawSprite(c, im.macrophage, 138, ["rgba(120,200,214,0.55)", "rgba(220,250,250,0.8)"]);
        // Dark-field grade: deep translucent cytoplasm, violet nucleus, light gathered at the membrane.
        shade(c, 70, "rgba(8,52,84,0.74)", "rgba(196,250,246,0.10)");
        c.globalCompositeOperation = "source-atop";
        c.fillStyle = radial(c, 4, 4, 27, [[0, "rgba(146,112,236,0.78)"], [0.6, "rgba(120,92,216,0.50)"], [1, "rgba(120,92,216,0)"]]);
        c.beginPath(); c.ellipse(4, 4, 27, 19, 0.7, 0, TAU); c.fill();
      }),
      antibodies: EPITOPES.map((e) => bake(30, px, (c) => { drawSprite(c, im.antibody, 28, ["#6fd6e4", "#e6ffff"]); tint(c, EPITOPE_COLORS[e], 0.38); })),
      crests: EPITOPES.map((e) => bake(24, px, (c) => paintCrest(c, e))),
      bCells: EPITOPES.map((e) => bake(44, px, (c) => {
        sphere(c, 17, "rgba(34,92,116,0.92)", "rgba(170,236,240,0.85)");
        for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; c.fillStyle = EPITOPE_COLORS[e]; c.beginPath(); c.arc(Math.cos(a) * 18.4, Math.sin(a) * 18.4, 1.5, 0, TAU); c.fill(); }
        c.scale(1.1, 1.1); paintCrest(c, e);
      })),
      tCell: bake(40, px, (c) => {
        sphere(c, 14, "rgba(62,108,170,0.92)", "rgba(200,226,255,0.9)");
        c.fillStyle = radial(c, 2, 3, 8, [[0, "rgba(28,44,104,0.9)"], [1, "rgba(28,44,104,0)"]]);
        c.beginPath(); c.arc(2, 3, 8, 0, TAU); c.fill();
      }),
      plasmid: bake(66, px, paintPlasmid),
      glows: new Map([CYAN, GOLD, CRIMSON, VIOLET, EMERALD, ...EPITOPES.map((e) => EPITOPE_COLORS[e])].map((color) => [color, bake(64, 1.5, (c) => {
        c.globalAlpha = 0.9;
        c.fillStyle = radial(c, 0, 0, 32, [[0, color], [0.25, `${color}8c`], [0.6, `${color}22`], [1, `${color}00`]]);
        c.fillRect(-32, -32, 64, 64);
      })])),
    };
  }

  private bakeLens(): { edge: HTMLCanvasElement; fever: HTMLCanvasElement; storm: HTMLCanvasElement } {
    const w = Math.ceil(this.w / 2), h = Math.ceil(this.h / 2), diag = Math.hypot(w, h) / 2;
    const layer = (paint: (c: CanvasRenderingContext2D) => void) => {
      const { cv, c } = surface(w, h);
      c.translate(w / 2, h / 2);
      paint(c);
      return cv;
    };
    const rim = (inner: string, outer: string) => layer((c) => {
      c.fillStyle = radial(c, 0, 0, diag, [[0, "rgba(0,0,0,0)"], [0.66, "rgba(0,0,0,0)"], [0.86, inner], [1, outer]]);
      c.fillRect(-w, -h, w * 2, h * 2);
    });
    return {
      edge: layer((c) => {
        c.fillStyle = radial(c, 0, 0, diag, [[0, "rgba(2,8,16,0)"], [0.6, "rgba(2,8,16,0.04)"], [0.86, "rgba(2,7,14,0.42)"], [1, "rgba(1,4,9,0.80)"]]);
        c.fillRect(-w, -h, w * 2, h * 2);
        // Lateral chromatic aberration: warm and cool light separate gently at the field edge.
        c.globalCompositeOperation = "lighter";
        for (const [color, at] of [["196,84,72", 0.86], ["70,150,140", 0.91], ["72,92,214", 0.965]] as const) {
          c.fillStyle = radial(c, 0, 0, diag, [[0, `rgba(${color},0)`], [at - 0.07, `rgba(${color},0)`], [at, `rgba(${color},0.10)`], [Math.min(1, at + 0.06), `rgba(${color},0)`]]);
          c.fillRect(-w, -h, w * 2, h * 2);
        }
      }),
      fever: rim("rgba(255,140,30,0.12)", "rgba(255,164,48,0.58)"),
      storm: rim("rgba(150,120,255,0.20)", "rgba(214,200,255,0.62)"),
    };
  }

  private ring(x: number, y: number, r: number, color: string, max = 0.45, width = 5): void {
    if (this.rings.length >= MAX_RINGS) this.rings.shift();
    this.rings.push({ x, y, r, color, max, life: 0, width });
  }

  private arc(x: number, y: number, x2: number, y2: number, color: string, max = 0.26): void {
    if (this.arcs.length >= MAX_ARCS) this.arcs.shift();
    this.arcs.push({ x, y, x2, y2, color, max, life: 0 });
  }

  /** Turns simulation events into particles, rings and arcs. */
  consume(events: readonly SimEvent[]): void {
    for (const e of events) {
      const crest = EPITOPE_COLORS[e.epitope];
      switch (e.type) {
        case "pop":
          this.ring(e.x, e.y, 58 + Math.min(12, e.value) * 5, CYAN, 0.42, 4);
          this.particles.burst({ x: e.x, y: e.y, count: 9, colors: [CYAN, crest, "#ffffff"], speedMin: 60, speedMax: 260, sizeMin: 1.4, sizeMax: 3.4 });
          if (e.value >= 3) {
            this.texts.spawn({ x: e.x, y: e.y - 16, text: `×${e.value}`, color: "#e8feff", scale: 0.9 + Math.min(0.9, e.value * 0.06) });
            this.shake.add(Math.min(0.45, 0.08 + e.value * 0.025), 0.2);
          }
          break;
        case "tag":
          if (e.value > 0) this.arc(e.x, e.y, e.x2, e.y2, CYAN);
          else this.particles.burst({ x: e.x, y: e.y, count: 3, color: crest, speedMin: 30, speedMax: 90, sizeMin: 1, sizeMax: 2, lifeMax: 0.35 });
          break;
        case "digest": this.particles.burst({ x: e.x, y: e.y, count: 5, colors: [crest, "#dff7f4"], speedMin: 30, speedMax: 130, sizeMin: 1.2, sizeMax: 2.8 }); break;
        case "harvest":
          this.ring(e.x, e.y, 150, crest, 0.7, 7);
          this.particles.burst({ x: e.x, y: e.y, count: 22, colors: [crest, "#ffffff"], speedMin: 120, speedMax: 320, lifeMax: 0.8 });
          break;
        case "capped": this.texts.spawn({ x: e.x, y: e.y - 50, text: `+${e.value}`, color: crest }); break;
        case "fission": this.particles.burst({ x: (e.x + e.x2) / 2, y: (e.y + e.y2) / 2, count: 5, color: VIOLET, speedMin: 20, speedMax: 90, sizeMax: 2.4 }); break;
        case "transfer": this.arc(e.x, e.y, e.x2, e.y2, GOLD, 0.8); this.ring(e.x2, e.y2, 40, GOLD, 0.6, 3); break;
        case "superbug": this.ring(e.x, e.y, 66, GOLD, 0.8, 5); break;
        case "infect": this.ring(e.x, e.y, 70, CRIMSON, 0.5, 4); break;
        case "rupture":
          this.ring(e.x, e.y, 170, CRIMSON, 0.7, 9);
          this.particles.burst({ x: e.x, y: e.y, count: 26, colors: [CRIMSON, "#ffb3bf", "#8d2748"], speedMin: 80, speedMax: 340, sizeMax: 5, lifeMax: 0.9 });
          this.shake.add(0.6, 0.34);
          break;
        case "beam-clear":
          this.ring(e.x, e.y, 90, "#dcecff", 0.5, 5);
          this.particles.burst({ x: e.x, y: e.y, count: 14, colors: ["#dcecff", CYAN], speedMin: 60, speedMax: 200 });
          this.texts.spawn({ x: e.x, y: e.y - 20, text: `+${e.value}`, color: "#e6f2ff" });
          break;
        case "blocked": this.ring(e.x, e.y, 56, EMERALD, 0.45, 4); break;
        case "antibiotic": this.ring(e.x, e.y, 1100, GOLD, 0.95, 26); this.flash = 0.55; this.shake.add(0.7, 0.4); break;
        case "phage":
          this.ring(e.x, e.y, 80, EMERALD, 0.5, 5);
          this.particles.burst({ x: e.x, y: e.y, count: 14, colors: [EMERALD, GOLD], speedMin: 60, speedMax: 240 });
          break;
        case "hurt": this.particles.burst({ x: e.x, y: e.y, count: 10, colors: [CRIMSON, "#ffd8d8"], speedMin: 60, speedMax: 200 }); this.shake.add(0.42, 0.24); break;
        case "storm-start": this.flash = 0.8; this.shake.add(0.8, 0.5); break;
        case "storm-wave": this.ring(e.x, e.y, e.value, VIOLET, 0.7, 20); this.ring(e.x, e.y, e.value * 0.8, "#ffffff", 0.55, 6); this.shake.add(0.4, 0.3); break;
        case "mutate": this.ring(e.x, e.y, 210, crest, 0.8, 12); this.particles.burst({ x: e.x, y: e.y, count: 34, colors: [crest, VIOLET], speedMin: 120, speedMax: 380, lifeMax: 0.9 }); this.shake.add(0.5, 0.3); break;
        case "boss-dead": this.ring(e.x, e.y, 900, CYAN, 1.2, 26); this.ring(e.x, e.y, 520, "#ffffff", 0.9, 12); this.flash = 0.9; this.shake.add(1, 0.7); break;
        default: break;
      }
    }
  }

  draw(s: LysisState, dt: number, joystick: Joystick | null): void {
    const b = this.bakes, lens = this.lens;
    if (!b || !lens) return;
    const c = this.ctx;
    this.clock += dt;
    this.particles.step(dt); this.texts.step(dt);
    const sh = this.shake.step(dt);
    this.flash = Math.max(0, this.flash - dt * 1.9);
    const ease = 1 - Math.exp(-3 * dt);
    this.heat += (clamp((s.temp - FEVER_MIN + 0.3) / 2, 0, 1) - this.heat) * ease;
    this.storm += ((s.storming ? 1 : 0) - this.storm) * ease;
    this.moveCamera(s, dt);

    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = "source-over";
    this.drawBackdrop(c);
    const ox = this.w / 2 - this.camX * this.scale + sh.x, oy = this.h / 2 - this.camY * this.scale + sh.y;
    c.setTransform(this.dpr * this.scale, 0, 0, this.dpr * this.scale, ox * this.dpr, oy * this.dpr);

    this.drawTissue(c, s, b);
    this.drawBeams(c, s, b);
    for (const p of s.pathogens) if (p.active && p.engulf < 0) this.drawPathogen(c, s, p, b);
    this.drawPhages(c, s, b);
    this.drawMacrophage(c, s, b);
    this.drawHalo(c, s, b);
    this.drawFx(c, dt);

    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawMotes(c);
    c.drawImage(lens.edge, 0, 0, this.w, this.h); c.globalCompositeOperation = "lighter";
    const throb = 0.8 + 0.2 * Math.sin(this.clock * (3 + this.heat * 4));
    if (this.heat > 0.01) { c.globalAlpha = this.heat * throb * (1 - this.storm * 0.7); c.drawImage(lens.fever, 0, 0, this.w, this.h); }
    if (this.storm > 0.01) { c.globalAlpha = this.storm * throb; c.drawImage(lens.storm, 0, 0, this.w, this.h); }
    if (this.flash > 0 && !prefersReducedMotion()) { c.globalAlpha = this.flash * 0.22; c.fillStyle = s.storming ? "#cfc2ff" : "#ffe6b0"; c.fillRect(0, 0, this.w, this.h); }
    c.globalCompositeOperation = "source-over"; c.globalAlpha = 1;
    this.drawInfectionMarkers(c, s);
    if (joystick) this.drawJoystick(c, joystick);
  }

  private moveCamera(s: LysisState, dt: number): void {
    const halfW = this.w / 2 / this.scale, halfH = this.h / 2 / this.scale, over = 46;
    const fit = (v: number, half: number, size: number) => (half * 2 >= size + over * 2 ? size / 2 : clamp(v, half - over, size - half + over));
    const k = 1 - Math.exp(-5 * dt);
    this.camX += (fit(s.player.x + s.player.vx * 0.12, halfW, WORLD_W) - this.camX) * k;
    this.camY += (fit(s.player.y + s.player.vy * 0.12, halfH, WORLD_H) - this.camY) * k;
  }

  private drawBackdrop(c: CanvasRenderingContext2D): void {
    c.fillStyle = "#050d17"; c.fillRect(0, 0, this.w, this.h);
    const img = this.images.backdrop;
    if (!img || !img.naturalWidth) return;
    const k = Math.max(this.w / img.naturalWidth, this.h / img.naturalHeight) * 1.08;
    const w = img.naturalWidth * k, h = img.naturalHeight * k;
    const px = (this.camX / WORLD_W - 0.5) * (w - this.w), py = (this.camY / WORLD_H - 0.5) * (h - this.h);
    c.drawImage(img, (this.w - w) / 2 - px * 0.9, (this.h - h) / 2 - py * 0.9, w, h);
  }

  /** Draws a square bake centred at a world point. */
  private put(c: CanvasRenderingContext2D, img: HTMLCanvasElement, x: number, y: number, size: number, angle = 0): void {
    if (angle === 0) { c.drawImage(img, x - size / 2, y - size / 2, size, size); return; }
    c.save(); c.translate(x, y); c.rotate(angle); c.drawImage(img, -size / 2, -size / 2, size, size); c.restore();
  }

  private glow(c: CanvasRenderingContext2D, color: string, x: number, y: number, size: number, alpha: number): void {
    const img = this.bakes?.glows.get(color);
    if (!img || alpha <= 0) return;
    c.globalCompositeOperation = "lighter"; c.globalAlpha = Math.min(1, alpha);
    c.drawImage(img, x - size / 2, y - size / 2, size, size); c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
  }

  private drawTissue(c: CanvasRenderingContext2D, s: LysisState, b: Bakes): void {
    const t = this.clock, size = HEX_R * 2.1, pl = s.player;
    for (let i = 0; i < 5; i++) {
      const x = WORLD_W * (0.5 + 0.44 * Math.sin(t * 0.045 + i * 2.4)), y = WORLD_H * (0.5 + 0.44 * Math.cos(t * 0.06 + i * 1.7));
      this.glow(c, i % 2 ? VIOLET : CYAN, x, y, 760, 0.17);
    }
    this.glow(c, CYAN, pl.x, pl.y, 620, 0.2);
    for (const h of s.hexes) {
      if (!this.visible(h.x, h.y, HEX_R)) continue;
      const v = (h.index * 7 + (h.index >> 3)) % 3;
      if (h.state === "infected") {
        const k = h.clock / h.duration, beat = Math.sin(t * (4 + k * 12)) * 0.5 + 0.5;
        this.glow(c, CRIMSON, h.x, h.y, 150 + k * 90, 0.3 + beat * 0.4);
        this.put(c, b.hex.infected[v], h.x, h.y, size * (1 + k * 0.12 + beat * 0.035 * (1 + k)));
        const brood = 1 + Math.floor(k * 5.99);
        for (let i = 0; i < brood; i++) {
          const a = (i / 6) * TAU + t * 0.6, d = 17 + 9 * k;
          this.put(c, b.virion, h.x + Math.cos(a) * d, h.y + Math.sin(a) * d, 15 + k * 9, a);
        }
        this.put(c, b.crests[h.epitope], h.x, h.y, 24);
        c.strokeStyle = "rgba(255,220,226,0.9)"; c.lineWidth = 3; c.lineCap = "round";
        c.beginPath(); c.arc(h.x, h.y, 36, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - k)); c.stroke();
        continue;
      }
      const wave = 0.5 + 0.5 * Math.sin(h.x * 0.008 + h.y * 0.011 - t * 0.9);
      const near = clamp(1 - Math.hypot(h.x - pl.x, h.y - pl.y) / 420, 0, 1);
      if (h.state === "healthy") {
        c.globalAlpha = 0.3 + wave * 0.24 + near * 0.46;
        this.put(c, b.hex.healthy[v], h.x, h.y, size);
        if (h.hp < 0.9) { c.globalAlpha = (1 - h.hp) * 0.9; this.put(c, b.hex.dead[v], h.x, h.y, size); }
      } else {
        const back = clamp((h.clock / h.duration - 0.7) / 0.3, 0, 1);
        c.globalAlpha = back;
        if (back > 0) this.put(c, b.hex.healthy[v], h.x, h.y, size);
        c.globalAlpha = 1 - back;
        this.put(c, b.hex[h.state][v], h.x, h.y, size);
      }
      c.globalAlpha = 1;
    }
  }

  private visible(x: number, y: number, r: number): boolean {
    return Math.abs(x - this.camX) * this.scale < this.w / 2 + r * this.scale + 24 && Math.abs(y - this.camY) * this.scale < this.h / 2 + r * this.scale + 24;
  }

  private drawBeams(c: CanvasRenderingContext2D, s: LysisState, b: Bakes): void {
    const pl = s.player, range = beamRange(s);
    let guards = 0;
    for (const h of s.hexes) {
      if (h.state !== "infected" || Math.hypot(h.x - pl.x, h.y - pl.y) > range) continue;
      const a = Math.atan2(h.y - pl.y, h.x - pl.x), tx = pl.x + Math.cos(a) * 62, ty = pl.y + Math.sin(a) * 62;
      if (h.beam > 0) {
        c.globalCompositeOperation = "lighter"; c.lineCap = "round";
        for (const [width, color] of [[13, "rgba(120,170,255,0.16)"], [6, "rgba(170,206,255,0.36)"], [2, "rgba(244,250,255,0.95)"]] as const) {
          c.strokeStyle = color; c.lineWidth = width * (0.9 + 0.15 * Math.sin(this.clock * 40));
          c.beginPath(); c.moveTo(tx, ty); c.lineTo(h.x, h.y); c.stroke();
        }
        c.globalCompositeOperation = "source-over"; c.strokeStyle = "#eaf3ff"; c.lineWidth = 3.4;
        c.beginPath(); c.arc(h.x, h.y, 45, -Math.PI / 2, -Math.PI / 2 + TAU * h.beam); c.stroke();
      }
      this.put(c, b.tCell, tx, ty, 40);
      guards++;
    }
    if (guards > 0) return;
    const a = -s.haloAngle * 0.7;
    this.put(c, b.tCell, pl.x + Math.cos(a) * 98, pl.y + Math.sin(a) * 98, 32);
  }

  private drawPathogen(c: CanvasRenderingContext2D, s: LysisState, p: Pathogen, b: Bakes): void {
    if (!this.visible(p.x, p.y, p.r * 2)) return;
    const charge = p.detonateAt >= 0 ? 1.18 : 1;
    if (p.kind === "bacterium") {
      if (p.plasmid) {
        this.glow(c, GOLD, p.x, p.y, 92, 0.5);
        this.put(c, b.plasmid, p.x, p.y, (p.superbug ? 82 : 66) * charge, this.clock * 1.4 + p.seed * 6);
      } else this.glow(c, VIOLET, p.x, p.y, 74, 0.2);
      const frame = Math.round(elongation(p) * (ROD_FRAMES - 1));
      const born = 1 - 0.25 * Math.max(0, 1 - p.fission / 0.5) * (p.generation > 0 ? 1 : 0);
      this.put(c, p.superbug ? b.capsules[frame] : b.rods[frame], p.x, p.y, (p.superbug ? 124 : 100) * charge * born, p.angle + Math.sin(this.clock * 5 + p.seed * 20) * 0.07);
    } else if (p.kind === "virion") {
      this.glow(c, CRIMSON, p.x, p.y, 66, 0.34);
      this.put(c, b.virion, p.x, p.y, 44 * charge, p.angle);
    } else {
      this.glow(c, CRIMSON, p.x, p.y, 380, 0.6);
      this.put(c, b.boss, p.x, p.y, 200 * (1 + 0.025 * Math.sin(this.clock * 3)), p.angle);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU - this.clock * 0.5; this.put(c, b.crests[p.epitope], p.x + Math.cos(a) * 92, p.y + Math.sin(a) * 92, 32); }
      this.put(c, b.crests[p.epitope], p.x, p.y, 74);
      c.lineCap = "round"; c.lineWidth = 6;
      c.strokeStyle = "rgba(8,14,24,0.7)"; c.beginPath(); c.arc(p.x, p.y, 116, 0, TAU); c.stroke();
      c.strokeStyle = EPITOPE_COLORS[p.epitope]; c.beginPath(); c.arc(p.x, p.y, 116, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(p.hp / p.maxHp, 0, 1)); c.stroke();
    }
    if (p.flash > 0.05) this.glow(c, CYAN, p.x, p.y, p.r * 5, p.flash * 0.6);
    if (p.kind !== "boss") this.put(c, b.crests[p.epitope], p.x, p.y, p.superbug ? 28 : 24);
    for (let i = 0; i < Math.min(5, p.tags); i++) {
      const a = p.seed * 6 + i * 1.27, d = p.r + 7;
      this.put(c, b.antibodies[p.epitope], p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 17, a - Math.PI / 2);
    }
  }

  private drawPhages(c: CanvasRenderingContext2D, s: LysisState, b: Bakes): void {
    for (const f of s.phages) {
      if (!f.active) continue;
      this.glow(c, EMERALD, f.x, f.y, 84, 0.42);
      const size = 50 * (f.inject > 0 ? 1 - 0.12 * Math.sin(f.inject * Math.PI * 4) : 1);
      c.globalAlpha = Math.min(1, f.life);
      this.put(c, b.phage, f.x, f.y, size, Math.sin(f.angle) * 0.35);
      c.globalAlpha = 1;
    }
  }

  /** Two strip-displacement passes give the rigid render a soft, breathing membrane. */
  private wobble(src: HTMLCanvasElement, agitation: number): HTMLCanvasElement {
    const { width: w, height: h } = src, t = this.clock * 2.2;
    const amp = w * (prefersReducedMotion() ? 0.004 : 0.016 + agitation * 0.012);
    for (const buf of [this.wobbleA, this.wobbleB]) {
      if (buf.cv.width !== w || buf.cv.height !== h) { buf.cv.width = w; buf.cv.height = h; } else buf.c.clearRect(0, 0, w, h);
    }
    const strip = Math.max(2, Math.floor(h / 56));
    for (let y = 0; y < h; y += strip) {
      const n = Math.min(strip, h - y);
      this.wobbleA.c.drawImage(src, 0, y, w, n, Math.sin(t + (y / h) * 8.5) * amp, y, w, n);
    }
    for (let x = 0; x < w; x += strip) {
      const n = Math.min(strip, w - x);
      this.wobbleB.c.drawImage(this.wobbleA.cv, x, 0, n, h, x, Math.cos(t * 0.83 + (x / w) * 7.4) * amp, n, h);
    }
    return this.wobbleB.cv;
  }

  private drawMacrophage(c: CanvasRenderingContext2D, s: LysisState, b: Bakes): void {
    const pl = s.player, speed = Math.hypot(pl.vx, pl.vy) / 315, heading = Math.atan2(pl.vy, pl.vx);
    const band = feverBand(s.temp, s.storming);
    this.glow(c, band === "storm" ? VIOLET : band === "normal" ? CYAN : GOLD, pl.x, pl.y, 290 + Math.sin(this.clock * 2) * 14, 0.34);
    if (pl.hurt > 0) this.glow(c, CRIMSON, pl.x, pl.y, 230, pl.hurt);
    const img = this.wobble(b.macrophage, speed + pl.held * 0.2);
    const breathe = 1 + 0.02 * Math.sin(this.clock * 2.6) + pl.held * 0.018, stretch = Math.min(0.1, speed * 0.09);
    c.save(); c.translate(pl.x, pl.y); c.rotate(heading);
    c.scale(breathe * (1 + stretch), breathe * (1 - stretch * 0.7)); c.rotate(-heading);
    c.drawImage(img, -78, -78, 156, 156); c.restore();
    for (const p of s.pathogens) {
      if (!p.active || p.engulf < 0) continue;
      const k = 1 - p.engulf * 0.62;
      c.globalAlpha = 0.35 + k * 0.6;
      c.fillStyle = "rgba(206,246,246,0.16)"; c.strokeStyle = "rgba(226,252,250,0.7)"; c.lineWidth = 1.2;
      c.beginPath(); c.arc(p.x, p.y, 17 * k + 3, 0, TAU); c.fill(); c.stroke();
      if (p.kind === "virion") this.put(c, b.virion, p.x, p.y, 40 * k, p.angle);
      else this.put(c, b.rods[0], p.x, p.y, 84 * k, p.angle);
      this.put(c, b.crests[p.epitope], p.x, p.y, 22 * k);
      c.globalAlpha = 1;
    }
  }

  private drawHalo(c: CanvasRenderingContext2D, s: LysisState, b: Bakes): void {
    for (const e of EPITOPES) {
      const level = s.cellLevels[e];
      if (level === 0) continue;
      const at = haloPosition(s, e);
      this.glow(c, EPITOPE_COLORS[e], at.x, at.y, 78 + level * 9, 0.4);
      this.put(c, b.bCells[e], at.x, at.y, 36 + level * 2.4);
      for (let i = 0; i < level; i++) {
        const a = -Math.PI / 2 + (i - (level - 1) / 2) * 0.42;
        c.fillStyle = "#f6fffd";
        c.beginPath(); c.arc(at.x + Math.cos(a) * 25, at.y + Math.sin(a) * 25, 1.8, 0, TAU); c.fill();
      }
    }
    for (const a of s.antibodies) {
      if (!a.active) continue;
      this.glow(c, EPITOPE_COLORS[a.epitope], a.x - a.vx * 0.018, a.y - a.vy * 0.018, 40, 0.42);
      this.put(c, b.antibodies[a.epitope], a.x, a.y, 28, Math.atan2(a.vy, a.vx) + Math.PI / 2);
    }
  }

  private drawFx(c: CanvasRenderingContext2D, dt: number): void {
    c.globalCompositeOperation = "lighter"; c.lineCap = "round";
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      const t = r.life / r.max;
      if (t >= 1) { this.rings.splice(i, 1); continue; }
      const grow = 1 - (1 - t) ** 3, fade = (1 - t) ** 1.5;
      c.strokeStyle = r.color;
      for (const [w, alpha] of [[3.2, 0.12], [1.5, 0.28], [0.45, 0.8]] as const) {
        c.globalAlpha = alpha * fade; c.lineWidth = Math.max(0.6, r.width * w * (1 - t * 0.5));
        c.beginPath(); c.arc(r.x, r.y, r.r * grow, 0, TAU); c.stroke();
      }
    }
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const a = this.arcs[i];
      a.life += dt;
      const t = a.life / a.max;
      if (t >= 1) { this.arcs.splice(i, 1); continue; }
      const mx = (a.x + a.x2) / 2 - (a.y2 - a.y) * 0.16, my = (a.y + a.y2) / 2 + (a.x2 - a.x) * 0.16;
      c.strokeStyle = a.color;
      for (const [w, alpha] of [[7, 0.18], [1.8, 0.95]] as const) {
        c.globalAlpha = alpha * (1 - t); c.lineWidth = w;
        c.beginPath(); c.moveTo(a.x, a.y); c.quadraticCurveTo(mx, my, a.x2, a.y2); c.stroke();
      }
    }
    this.particles.forEachActive((p, alpha) => {
      c.globalAlpha = alpha; c.fillStyle = p.color;
      c.beginPath(); c.arc(p.x, p.y, p.size * (0.5 + alpha * 0.5), 0, TAU); c.fill();
    });
    c.globalCompositeOperation = "source-over";
    c.textAlign = "center"; c.textBaseline = "middle"; c.lineJoin = "round";
    this.texts.forEachActive((it, alpha) => {
      c.globalAlpha = alpha; c.font = `700 ${Math.round(21 * it.scale)}px ${FONT}`;
      c.strokeStyle = "rgba(4,10,20,0.75)"; c.lineWidth = 4; c.strokeText(it.text, it.x, it.y);
      c.fillStyle = it.color; c.fillText(it.text, it.x, it.y);
    });
    c.globalAlpha = 1;
  }

  private drawMotes(c: CanvasRenderingContext2D): void {
    c.globalCompositeOperation = "lighter";
    const spanW = this.w + 120, spanH = this.h + 120;
    for (const m of this.motes) {
      const x = ((m.x * spanW - this.camX * this.scale * m.depth * 0.5 + this.clock * 5 * m.depth) % spanW + spanW) % spanW - 60;
      const y = ((m.y * spanH - this.camY * this.scale * m.depth * 0.5 + Math.sin(this.clock * 0.3 + m.phase) * 16) % spanH + spanH) % spanH - 60;
      c.globalAlpha = m.alpha * (0.7 + 0.3 * Math.sin(this.clock * 0.8 + m.phase)); c.fillStyle = "#a8dfe0";
      c.beginPath(); c.arc(x, y, m.r, 0, TAU); c.fill();
      if (m.r > 10) { c.strokeStyle = "#c9f2f0"; c.lineWidth = 1; c.stroke(); }
    }
    c.globalAlpha = 1; c.globalCompositeOperation = "source-over";
  }

  /** Edge chevrons for infected cells outside the field of view, reddening as the burst nears. */
  private drawInfectionMarkers(c: CanvasRenderingContext2D, s: LysisState): void {
    for (const h of s.hexes) {
      if (h.state !== "infected") continue;
      const sx = (h.x - this.camX) * this.scale, sy = (h.y - this.camY) * this.scale;
      const mx = this.w / 2 - 26, my = this.h / 2 - 30;
      if (Math.abs(sx) < mx && Math.abs(sy) < my) continue;
      const k = Math.min(mx / (Math.abs(sx) || 1), my / (Math.abs(sy) || 1));
      c.save(); c.translate(this.w / 2 + sx * k, this.h / 2 + sy * k); c.rotate(Math.atan2(sy, sx));
      const u = h.clock / h.duration, z = 9 + u * 5 + Math.sin(this.clock * (5 + u * 10)) * 1.5;
      c.fillStyle = CRIMSON; c.strokeStyle = "rgba(255,226,230,0.9)"; c.lineWidth = 1.4; c.lineJoin = "round";
      c.beginPath(); c.moveTo(z, 0); c.lineTo(-z * 0.7, z * 0.85); c.lineTo(-z * 0.25, 0); c.lineTo(-z * 0.7, -z * 0.85); c.closePath(); c.fill(); c.stroke();
      c.restore();
    }
  }

  private drawJoystick(c: CanvasRenderingContext2D, j: Joystick): void {
    c.fillStyle = "rgba(190,236,236,0.08)"; c.strokeStyle = "rgba(214,246,244,0.42)"; c.lineWidth = 1.5;
    c.beginPath(); c.arc(j.ox, j.oy, 56, 0, TAU); c.fill(); c.stroke();
    c.fillStyle = radial(c, j.x - 7, j.y - 8, 34, [[0, "rgba(240,255,253,0.85)"], [1, "rgba(120,200,204,0.42)"]]);
    c.beginPath(); c.arc(j.x, j.y, 24, 0, TAU); c.fill();
  }
}

/** World-unit distance inside which mouse-follow stops, so the cell can rest under the cursor. */
export const POINTER_DEAD_ZONE = PLAYER_R * 0.35;
