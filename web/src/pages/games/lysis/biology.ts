// Pure immunology rules: lock-and-key binding, fission, plasmid transfer, phage targeting, fever, and tissue geometry.

import {
  ANTIBIOTIC_KILL_RATIO, BASE_TEMP, FEVER_MIN, FEVER_MAX, HEX_R, MAX_TEMP, STORM_EXIT_TEMP, STORM_TEMP,
  WORLD_H, WORLD_W,
  type Epitope, type EvolutionLevels, type FeverBand, type HexCell, type Pathogen,
} from "./types.ts";

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

// ── Lock-and-key ────────────────────────────────────────────────────────────

/** An antibody binds only the epitope shape its B-cell was trained on. */
export function epitopeMatches(antibody: Epitope, surface: Epitope): boolean {
  return antibody === surface;
}

/** Nearest free pathogen displaying the matching epitope. Lightly tagged targets are preferred so salvos spread. */
export function pickAntibodyTarget(
  epitope: Epitope, x: number, y: number, range: number, pathogens: readonly Pathogen[],
): Pathogen | null {
  let best: Pathogen | null = null;
  let bestCost = range * range;
  for (const p of pathogens) {
    if (!p.active || p.engulf >= 0 || p.detonateAt >= 0 || !epitopeMatches(epitope, p.epitope)) continue;
    const d2 = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d2 > range * range) continue;
    const cost = d2 * (p.kind === "boss" ? 1 : 1 + p.tags * 0.35);
    if (!best || cost < bestCost) { best = p; bestCost = cost; }
  }
  return best;
}

export function mutateEpitope(current: Epitope, rng: () => number): Epitope {
  const step = rng() < 0.5 ? 1 : 2;
  const next = (current + step) % 3;
  return next === 0 ? 0 : next === 1 ? 1 : 2;
}

// ── Binary fission ──────────────────────────────────────────────────────────

export const MAX_GENERATION = 2;
const ELONGATE_FROM = 0.55;

/** 0 while the rod is resting, rising to 1 as it elongates and pinches just before division. */
export function elongation(p: Pick<Pathogen, "kind" | "fission" | "fissionAt" | "generation">): number {
  if (p.kind !== "bacterium" || p.generation >= MAX_GENERATION) return 0;
  return clamp((p.fission / p.fissionAt - ELONGATE_FROM) / (1 - ELONGATE_FROM), 0, 1);
}

/** Advances the division clock; returns true on the step in which the cell splits. */
export function advanceFission(p: Pathogen, dt: number): boolean {
  if (p.kind !== "bacterium" || p.engulf >= 0 || p.generation >= MAX_GENERATION) return false;
  p.fission += dt;
  return p.fission >= p.fissionAt;
}

/** Copies every heritable trait (epitope, plasmid) and separates the daughters along the mother's long axis. */
export function divide(mother: Pathogen, daughter: Pathogen): void {
  const generation = mother.generation + 1;
  const dx = Math.cos(mother.angle) * mother.r * 0.8;
  const dy = Math.sin(mother.angle) * mother.r * 0.8;
  daughter.epitope = mother.epitope;
  daughter.plasmid = mother.plasmid;
  daughter.plasmidAge = mother.plasmidAge;
  daughter.superbug = mother.superbug;
  daughter.r = mother.r;
  daughter.maxHp = mother.maxHp;
  daughter.hp = mother.hp;
  daughter.angle = mother.angle;
  daughter.x = mother.x + dx;
  daughter.y = mother.y + dy;
  mother.x -= dx;
  mother.y -= dy;
  daughter.vx = mother.vx + dx * 2;
  daughter.vy = mother.vy + dy * 2;
  mother.vx -= dx * 2;
  mother.vy -= dy * 2;
  mother.generation = generation;
  daughter.generation = generation;
  mother.fission = 0;
  daughter.fission = 0;
}

// ── Antibiotics and horizontal gene transfer ────────────────────────────────

/** Splits susceptible cells into the vaporized majority and the survivors that evolve resistance. */
export function antibioticOutcome(susceptible: number): { killed: number; survivors: number } {
  const n = Math.max(0, Math.floor(susceptible));
  const killed = Math.round(n * ANTIBIOTIC_KILL_RATIO);
  return { killed, survivors: n - killed };
}

export function isSusceptible(p: Pathogen): boolean {
  return p.active && p.kind === "bacterium" && !p.plasmid;
}

/** Conjugation: a carrier in contact with a plasmid-free bacterium copies the plasmid across. */
export function tryConjugate(a: Pathogen, b: Pathogen): boolean {
  if (a.kind !== "bacterium" || b.kind !== "bacterium" || a.plasmid === b.plasmid) return false;
  if (a.engulf >= 0 || b.engulf >= 0) return false;
  const donor = a.plasmid ? a : b;
  const recipient = a.plasmid ? b : a;
  if (donor.conjugateCd > 0) return false;
  const reach = a.r + b.r + 8;
  if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 > reach * reach) return false;
  recipient.plasmid = true;
  recipient.plasmidAge = 0;
  recipient.conjugateCd = 2.6;
  donor.conjugateCd = 2.6;
  return true;
}

/** Phages are strain specialists here: they hunt plasmid carriers only, superbugs first. */
export function pickPhageTarget(
  x: number, y: number, pathogens: readonly Pathogen[], claimed?: ReadonlySet<number>,
): Pathogen | null {
  let best: Pathogen | null = null;
  let bestCost = Infinity;
  for (const p of pathogens) {
    if (!p.active || p.kind !== "bacterium" || !p.plasmid || p.engulf >= 0 || p.detonateAt >= 0) continue;
    const cost = Math.hypot(p.x - x, p.y - y) - (p.superbug ? 400 : 0) + (claimed?.has(p.id) ? 900 : 0);
    if (cost < bestCost) { best = p; bestCost = cost; }
  }
  return best;
}

/** An encapsulated superbug slips off the membrane unless antibodies have opsonized it first. */
export function canEngulf(p: Pathogen): boolean {
  if (p.kind === "boss" || p.engulf >= 0 || p.detonateAt >= 0) return false;
  return !p.superbug || p.tags > 0;
}

// ── Fever ───────────────────────────────────────────────────────────────────

export function feverBand(temp: number, storming = false): FeverBand {
  if (temp >= STORM_TEMP || (storming && temp > STORM_EXIT_TEMP)) return "storm";
  if (temp > FEVER_MAX) return "high";
  return temp >= FEVER_MIN ? "fever" : "normal";
}

/** Fever slows replication and motility of pathogens and speeds up the adaptive response. */
export function feverEffects(band: FeverBand): { pathogenSpeed: number; fireRate: number } {
  if (band === "normal") return { pathogenSpeed: 1, fireRate: 1 };
  if (band === "fever") return { pathogenSpeed: 0.76, fireRate: 1.4 };
  return { pathogenSpeed: 0.7, fireRate: 1.5 };
}

export function addHeat(temp: number, amount: number, storming: boolean): number {
  return clamp(temp + amount * (storming ? 0.25 : 1), BASE_TEMP, MAX_TEMP);
}

/** Exponential cooling toward 37 °C. */
export function coolBody(temp: number, dt: number, storming: boolean): number {
  const rate = storming ? 0.05 : 0.034;
  return BASE_TEMP + (temp - BASE_TEMP) * Math.exp(-rate * dt);
}

export function stormDrain(evolutions: EvolutionLevels): number {
  return 2.4 * Math.pow(0.5, evolutions.cryo);
}

// ── Epithelial tissue grid (pointy-top hexagons) ────────────────────────────

const HEX_W = Math.sqrt(3) * HEX_R;
const HEX_ROW = HEX_R * 1.5;
export const HEX_COLS = Math.ceil(WORLD_W / HEX_W) + 1;
export const HEX_ROWS = Math.ceil(WORLD_H / HEX_ROW) + 1;

export function createTissue(): HexCell[] {
  const cells: HexCell[] = [];
  for (let row = 0; row < HEX_ROWS; row++) {
    for (let col = 0; col < HEX_COLS; col++) {
      cells.push({
        index: cells.length, x: (col + (row % 2) * 0.5) * HEX_W, y: row * HEX_ROW,
        state: "healthy", hp: 1, clock: 0, duration: 0, beam: 0, epitope: 0,
      });
    }
  }
  return cells;
}

/** Index of the hexagon containing a world point (nearest centre, which is exact for a regular lattice). */
export function hexIndexAt(x: number, y: number): number {
  const approx = Math.round(y / HEX_ROW);
  let best = 0;
  let bestD = Infinity;
  for (let row = Math.max(0, approx - 1); row <= Math.min(HEX_ROWS - 1, approx + 1); row++) {
    const shift = (row % 2) * 0.5;
    const col = clamp(Math.round(x / HEX_W - shift), 0, HEX_COLS - 1);
    const d = ((col + shift) * HEX_W - x) ** 2 + (row * HEX_ROW - y) ** 2;
    if (d < bestD) { bestD = d; best = row * HEX_COLS + col; }
  }
  return best;
}

// ── Broad phase ─────────────────────────────────────────────────────────────

/** Allocation-free uniform grid over the arena; rebuilt every step. */
export class SpatialHash {
  private readonly cell: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly head: Int32Array;
  private readonly next: Int32Array;

  constructor(capacity: number, cell = 72) {
    this.cell = cell;
    this.cols = Math.ceil(WORLD_W / cell) + 2;
    this.rows = Math.ceil(WORLD_H / cell) + 2;
    this.head = new Int32Array(this.cols * this.rows).fill(-1);
    this.next = new Int32Array(capacity).fill(-1);
  }
  private col(x: number): number { return clamp(Math.floor(x / this.cell) + 1, 0, this.cols - 1); }
  private row(y: number): number { return clamp(Math.floor(y / this.cell) + 1, 0, this.rows - 1); }

  rebuild(items: readonly { active: boolean; x: number; y: number }[]): void {
    this.head.fill(-1);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it.active) continue;
      const slot = this.row(it.y) * this.cols + this.col(it.x);
      this.next[i] = this.head[slot];
      this.head[slot] = i;
    }
  }

  /** Visits every indexed item whose bucket overlaps the query circle's bounds. */
  query(x: number, y: number, radius: number, visit: (index: number) => void): void {
    const c0 = this.col(x - radius), c1 = this.col(x + radius);
    const r0 = this.row(y - radius), r1 = this.row(y + radius);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        for (let i = this.head[r * this.cols + c]; i >= 0; i = this.next[i]) visit(i);
      }
    }
  }
}
