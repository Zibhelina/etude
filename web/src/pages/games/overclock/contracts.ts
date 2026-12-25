// OVERCLOCK contracts: the eight campaign chips, solvable-by-construction daily and endless chips,
// a reference placer, scoring, and simulated Pareto distributions.

import { createDailyRng, hashSeed, mulberry32, seededInt, seededPick, seededShuffle, type Rng } from "../shared/daily.ts";
import { compile, connect, measure } from "./sim.ts";
import {
  COLS, EMPTY_DIE, HZ_STEPS, ROWS, areAdjacent, cellAt, cellX, cellY, edgeKey, inputPin, isOutputPin, isPad, outputPin,
  type Contract, type DesignMetrics, type Die, type GateKind, type Hz, type NetNode, type Netlist, type StringKey, type Trace,
} from "./types.ts";

// ── Truth tables & synthesis ─────────────────────────────────────────────────

type GateSpec = readonly [kind: GateKind, a: number, b?: number];

const netFrom = (inputCount: number, gates: readonly GateSpec[], outs: readonly number[]): Netlist => ({
  nodes: [
    ...Array.from({ length: inputCount }, (): NetNode => ({ kind: "IN", inputs: [], cell: -1, wireLen: 0 })),
    ...gates.map(([kind, a, b]): NetNode => ({ kind, inputs: b === undefined ? [a] : [a, b], cell: -1, wireLen: 0 })),
  ],
  inputCount,
  outs,
});

const tableOf = (inputCount: number, fn: (bits: readonly number[]) => boolean | number): number => {
  let mask = 0;
  for (let v = 0; v < 1 << inputCount; v++) {
    if (fn(Array.from({ length: inputCount }, (_, i) => (v >> i) & 1))) mask |= 1 << v;
  }
  return mask;
};
const inputTable = (inputCount: number, i: number): number => tableOf(inputCount, (bits) => bits[i]);

interface Recipe { readonly cost: number; readonly kind: GateKind | "IN"; readonly a: number; readonly b?: number; }
const MAX_COST = 7;
const recipeCache = new Map<string, ReadonlyMap<number, Recipe>>();

/** Cheapest gate tree for every reachable Boolean function, built cost level by cost level. */
function recipes(inputCount: number, parts: readonly GateKind[]): ReadonlyMap<number, Recipe> {
  const key = `${inputCount}:${parts.join()}`;
  const cached = recipeCache.get(key);
  if (cached) return cached;
  const full = (1 << (1 << inputCount)) - 1;
  const found = new Map<number, Recipe>();
  const levels: number[][] = [[]];
  const add = (level: number, fn: number, recipe: Recipe): void => {
    if (!found.has(fn)) { found.set(fn, recipe); levels[level].push(fn); }
  };
  for (let i = 0; i < inputCount; i++) add(0, inputTable(inputCount, i), { cost: 0, kind: "IN", a: i });
  for (let cost = 1; cost <= MAX_COST; cost++) {
    levels.push([]);
    const inverter = parts.includes("NOT") ? "NOT" : "NAND";
    for (const a of levels[cost - 1]) add(cost, full & ~a, { cost, kind: inverter, a });
    for (let left = 0; left < cost; left++) {
      const right = cost - 1 - left;
      if (right < left) break;
      for (const a of levels[left]) {
        for (const b of levels[right]) {
          if (parts.includes("NAND")) add(cost, full & ~(a & b), { cost, kind: "NAND", a, b });
          if (parts.includes("AND")) add(cost, a & b, { cost, kind: "AND", a, b });
          if (parts.includes("OR")) add(cost, a | b, { cost, kind: "OR", a, b });
          if (parts.includes("XOR")) add(cost, a ^ b, { cost, kind: "XOR", a, b });
        }
      }
    }
  }
  recipeCache.set(key, found);
  return found;
}

/** Small netlist computing `truth` from `parts`, sharing repeated subcircuits. Null when out of reach. */
export function synthesize(truth: number, inputCount: number, parts: readonly GateKind[]): Netlist | null {
  const table = recipes(inputCount, parts);
  const gates: GateSpec[] = [];
  const built = new Map<number, number>();
  const build = (fn: number): number => {
    const known = built.get(fn);
    if (known !== undefined) return known;
    const recipe = table.get(fn);
    if (!recipe) return -1;
    if (recipe.kind === "IN") return recipe.a;
    const a = build(recipe.a);
    const b = recipe.b === undefined ? undefined : build(recipe.b);
    gates.push([recipe.kind, a, b]);
    built.set(fn, inputCount + gates.length - 1);
    return inputCount + gates.length - 1;
  };
  const out = build(truth);
  return out < 0 ? null : netFrom(inputCount, gates, [out]);
}

// ── Contracts ────────────────────────────────────────────────────────────────

const PIN_ROWS: readonly (readonly number[])[] = [[], [3], [1, 5], [1, 3, 5]];

function makeContract(o: {
  id: string; index: number; titleKey: StringKey; outputs: readonly string[]; parts: readonly GateKind[]; reference: Netlist; truth: readonly number[];
}): Contract {
  const inputs = ["A", "B", "C"].slice(0, o.reference.inputCount);
  return { ...o, inputs, inputRows: PIN_ROWS[inputs.length], outputRows: PIN_ROWS[o.outputs.length] };
}

export const CAMPAIGN: readonly Contract[] = [
  makeContract({
    id: "01", index: 1, titleKey: "c1", outputs: ["Q"], parts: ["NOT", "NAND"],
    truth: [tableOf(1, ([a]) => !a)],
    reference: netFrom(1, [["NOT", 0]], [1]),
  }),
  makeContract({
    id: "02", index: 2, titleKey: "c2", outputs: ["Q"], parts: ["NOT", "NAND"],
    truth: [tableOf(2, ([a, b]) => a & b)],
    reference: netFrom(2, [["NAND", 0, 1], ["NOT", 2]], [3]),
  }),
  makeContract({
    id: "03", index: 3, titleKey: "c3", outputs: ["Q", "/Q"], parts: ["NOT", "NAND", "AND", "OR"],
    truth: [tableOf(2, ([a, b]) => a ^ b), tableOf(2, ([a, b]) => a === b)],
    reference: netFrom(2, [["NAND", 0, 1], ["OR", 0, 1], ["AND", 2, 3], ["NAND", 2, 3]], [4, 5]),
  }),
  makeContract({
    id: "04", index: 4, titleKey: "c4", outputs: ["Q"], parts: ["NOT", "NAND", "AND", "LATCH"],
    truth: [tableOf(3, ([a, b, c]) => (!a && !b) || c)],
    reference: netFrom(3, [["NOT", 0], ["NOT", 1], ["NAND", 3, 4], ["NOT", 2], ["NAND", 5, 6]], [7]),
  }),
  makeContract({
    id: "05", index: 5, titleKey: "c5", outputs: ["Q"], parts: ["NOT", "NAND", "AND", "OR", "LATCH"],
    truth: [tableOf(3, ([a, b, c]) => a + b + c >= 2)],
    reference: netFrom(3, [["AND", 0, 1], ["OR", 0, 1], ["AND", 2, 4], ["OR", 3, 5]], [6]),
  }),
  makeContract({
    id: "06", index: 6, titleKey: "c6", outputs: ["S", "C"], parts: ["NOT", "NAND", "LATCH"],
    truth: [tableOf(2, ([a, b]) => a ^ b), tableOf(2, ([a, b]) => a & b)],
    reference: netFrom(2, [["NAND", 0, 1], ["NAND", 0, 2], ["NAND", 1, 2], ["NAND", 3, 4], ["NOT", 2]], [5, 6]),
  }),
  makeContract({
    id: "07", index: 7, titleKey: "c7", outputs: ["Q"], parts: ["NOT", "NAND", "AND", "OR", "LATCH"],
    truth: [tableOf(3, ([a, b, s]) => (s ? b : a))],
    reference: netFrom(3, [["NOT", 2], ["NAND", 0, 3], ["NAND", 1, 2], ["NAND", 4, 5]], [6]),
  }),
  makeContract({
    id: "08", index: 8, titleKey: "c8", outputs: ["P", "M"], parts: ["NOT", "NAND", "AND", "OR", "XOR", "LATCH"],
    truth: [tableOf(3, ([a, b, c]) => a ^ b ^ c), tableOf(3, ([a, b, c]) => a + b + c >= 2)],
    reference: netFrom(3, [["XOR", 0, 1], ["XOR", 3, 2], ["AND", 0, 1], ["AND", 3, 2], ["OR", 5, 6]], [4, 7]),
  }),
];

const PART_KITS: readonly (readonly GateKind[])[] = [
  ["NOT", "NAND", "LATCH"],
  ["NOT", "NAND", "AND", "OR", "LATCH"],
  ["NOT", "NAND", "AND", "LATCH"],
  ["NOT", "NAND", "OR", "LATCH"],
  ["NOT", "NAND", "XOR", "LATCH"],
];

const usesInput = (truth: number, inputCount: number, i: number): boolean => {
  for (let v = 0; v < 1 << inputCount; v++) if (((truth >> v) & 1) !== ((truth >> (v ^ (1 << i))) & 1)) return true;
  return false;
};

/** Draws a random function that needs every input and three to six gates. */
function generateContract(rng: Rng, id: string, index: number, titleKey: StringKey): Contract {
  for (let attempt = 0; attempt < 600; attempt++) {
    const inputCount = rng() < 0.2 ? 2 : 3;
    const parts = seededPick(rng, PART_KITS);
    const truth = seededInt(rng, 1, (1 << (1 << inputCount)) - 2);
    if (!Array.from({ length: inputCount }, (_, i) => usesInput(truth, inputCount, i)).every(Boolean)) continue;
    const reference = synthesize(truth, inputCount, parts);
    const size = reference ? reference.nodes.length - inputCount : 0;
    if (!reference || size < 3 || size > 6) continue;
    return makeContract({ id, index, titleKey, outputs: ["Q"], parts, truth: [truth], reference });
  }
  return { ...CAMPAIGN[4], id, index, titleKey };
}

export const dailyContract = (date?: Date | string): Contract =>
  generateContract(createDailyRng("overclock", date), `daily-${hashSeed(String(createDailyRng("overclock", date)()))}`, 0, "dailyContract");

/** Contracts 1–8 are hand-made; everything after is generated from its number. */
export const endlessContract = (index: number): Contract =>
  CAMPAIGN[index - 1] ?? generateContract(mulberry32(hashSeed(`overclock-endless:${index}`)), String(index).padStart(2, "0"), index, "endlessContract");

// ── Reference placement ──────────────────────────────────────────────────────

function route(die: Die, c: Contract, src: number, dst: number, reserved: ReadonlySet<number>): number[] | null {
  const owners = new Map<number, number>();
  for (const { path } of die.traces) for (let i = 1; i < path.length; i++) owners.set(edgeKey(path[i - 1], path[i]), path[0]);
  const from = new Map<number, number>([[src, src]]);
  const queue = [src];
  for (const cell of queue) {
    if (cell === dst) {
      const path = [dst];
      while (path[0] !== src) path.unshift(from.get(path[0]) ?? src);
      return path;
    }
    for (const [dx, dy] of [[1, 0], [0, 1], [0, -1], [-1, 0]]) {
      const x = cellX(cell) + dx, y = cellY(cell) + dy;
      if (y < 0 || y >= ROWS || x < -1 || x > COLS) continue;
      const next = cellAt(x, y);
      if (from.has(next) || !areAdjacent(cell, next)) continue;
      if (next !== dst && (!isPad(next) || reserved.has(next) || isOutputPin(c, next))) continue;
      const owner = owners.get(edgeKey(cell, next));
      if (owner !== undefined && owner !== src) continue;
      from.set(next, cell);
      queue.push(next);
    }
  }
  return null;
}

/** Lays a netlist out on the real board under the same rules players follow. */
export function placeNetlist(c: Contract, net: Netlist): Die | null {
  const depth: number[] = [];
  net.nodes.forEach((n, i) => { depth[i] = i < net.inputCount ? 0 : 1 + Math.max(0, ...n.inputs.map((k) => depth[k])); });
  const deepest = Math.max(1, ...depth);
  const rng = mulberry32(hashSeed(`overclock-place:${c.id}:${net.nodes.length}`));
  attempt: for (let attempt = 0; attempt < 400; attempt++) {
    const cellOf: number[] = c.inputs.map((_, i) => inputPin(c, i));
    const used = new Set<number>();
    for (let i = net.inputCount; i < net.nodes.length; i++) {
      const x = Math.min(COLS - 1, Math.round(((depth[i] - 0.4) / deepest) * (COLS - 1)));
      const free = seededShuffle(rng, Array.from({ length: ROWS }, (_, y) => cellAt(x, y))).filter((cell) => !used.has(cell));
      if (free.length === 0) continue attempt;
      cellOf[i] = free[0];
      used.add(free[0]);
    }
    const gates = new Map<number, GateKind>();
    net.nodes.forEach((n, i) => { if (n.kind !== "IN") gates.set(cellOf[i], n.kind); });
    let die: Die = { ...EMPTY_DIE, gates };
    const links = [
      ...net.nodes.flatMap((n, i) => n.inputs.map((k) => [cellOf[k], cellOf[i]])),
      ...net.outs.map((k, i) => [cellOf[k], outputPin(c, i)]),
    ];
    for (const [src, dst] of links) {
      const path = route(die, c, src, dst, used);
      const result = path && connect(die, c, path);
      if (!result || result.error) continue attempt;
      die = result.die;
    }
    return die;
  }
  return null;
}

// ── Scoring & Pareto ─────────────────────────────────────────────────────────

const parCache = new Map<string, DesignMetrics>();
/** The reference design's metrics, measured on its real placement. */
export function parFor(c: Contract): DesignMetrics {
  const cached = parCache.get(c.id);
  if (cached) return cached;
  const die = placeNetlist(c, c.reference);
  const par = measure(die ? compile(die, c) : c.reference, 1);
  parCache.set(c.id, par);
  return par;
}

export const PURE_NAND_MULTIPLIER = 1.5;

export function scoreDesign(c: Contract, m: DesignMetrics, blownFuses: number): number {
  const par = parFor(c);
  const speed = 200 * HZ_STEPS.indexOf(m.hz);
  const density = 600 * Math.min(1.25, par.gates / Math.max(1, m.gates));
  const thrift = 400 * Math.min(1.25, par.power / Math.max(1, m.power));
  const total = (400 + speed + density + thrift) * (m.pureNand ? PURE_NAND_MULTIPLIER : 1) * (blownFuses === 0 ? 1.1 : 1);
  return Math.round(total / 10) * 10;
}

export function gradeDesign(c: Contract, m: DesignMetrics): "S" | "A" | "B" | "C" {
  const ratio = m.gates / parFor(c).gates;
  const points = HZ_STEPS.indexOf(m.hz) + (ratio <= 1 ? 3 : ratio <= 1.35 ? 2 : ratio <= 1.8 ? 1 : 0);
  return points >= 6 ? "S" : points >= 4 ? "A" : points >= 2 ? "B" : "C";
}

export interface ParetoBar {
  readonly metric: "gates" | "hz" | "power";
  /** Share of simulated designs per bin, normalised so the tallest is 1. */
  readonly bins: readonly number[];
  readonly labels: readonly [first: string, last: string];
  readonly you: number;
  readonly beats: number;
}

const BIN_COUNT = 10;

/** Seeded, simulated spread of designs around the reference. These are not real player results. */
export function paretoBars(c: Contract, m: DesignMetrics): ParetoBar[] {
  const par = parFor(c);
  const rng = mulberry32(hashSeed(`overclock-pareto:${c.id}`));
  const skewed = Array.from({ length: BIN_COUNT }, (_, i) => Math.pow(i + 0.5, 1.5) * Math.exp(-i / 1.6) * (0.75 + rng() * 0.5));
  const thirsty = Array.from({ length: BIN_COUNT }, (_, i) => Math.pow(i + 0.4, 1.7) * Math.exp(-i / 1.8) * (0.75 + rng() * 0.5));
  const speeds = [0.5, 0.9, 1, 0.6, 0.22].map((w) => w * (0.8 + rng() * 0.4));
  const clampBin = (v: number): number => Math.max(0, Math.min(BIN_COUNT - 1, v));
  const firstGate = Math.max(1, par.gates - 1);
  const powerLow = Math.max(1, Math.round(par.power * 0.6)), powerStep = Math.max(1, Math.round(par.power * 0.25));

  const bar = (metric: ParetoBar["metric"], raw: readonly number[], you: number, higherWins: boolean, labels: readonly [string, string]): ParetoBar => {
    const total = raw.reduce((a, b) => a + b, 0), peak = Math.max(...raw);
    const worse = raw.reduce((sum, w, i) => sum + (i === you ? w / 2 : (higherWins ? i < you : i > you) ? w : 0), 0);
    return { metric, bins: raw.map((w) => w / peak), labels, you, beats: Math.max(1, Math.min(99, Math.round((worse / total) * 100))) };
  };
  return [
    bar("gates", skewed, clampBin(m.gates - firstGate), false, [String(firstGate), `${firstGate + BIN_COUNT - 1}+`]),
    bar("hz", speeds, HZ_STEPS.indexOf(m.hz), true, ["1", "64"]),
    bar("power", thirsty, clampBin(Math.floor((m.power - powerLow) / powerStep)), false, [String(powerLow), `${powerLow + powerStep * (BIN_COUNT - 1)}+`]),
  ];
}

/** Die shot for the share card: footprint only, never gate types. */
export function dieMatrix(die: Die): string[] {
  const traced = new Set(die.traces.flatMap((t: Trace) => t.path));
  return Array.from({ length: ROWS }, (_, y) =>
    Array.from({ length: COLS }, (_, x) => (die.gates.has(cellAt(x, y)) ? "◆" : traced.has(cellAt(x, y)) ? "▣" : "□")).join(""),
  );
}

export interface SolvedRecord { readonly hz: Hz; readonly gates: number; readonly power: number; readonly pureNand: boolean; readonly score: number; }

/** Reads the solved-contract ledger out of the shared score store's free-form meta. */
export function parseSolved(raw: unknown): Record<string, SolvedRecord> {
  const out: Record<string, SolvedRecord> = {};
  if (typeof raw !== "object" || raw === null) return out;
  for (const [id, value] of Object.entries(raw)) {
    if (typeof value !== "object" || value === null) continue;
    const v: Partial<Record<keyof SolvedRecord, unknown>> = value;
    const hz = HZ_STEPS.find((step) => step === v.hz);
    if (!hz || typeof v.gates !== "number" || typeof v.power !== "number" || typeof v.score !== "number") continue;
    out[id] = { hz, gates: v.gates, power: v.power, pureNand: v.pureNand === true, score: v.score };
  }
  return out;
}

