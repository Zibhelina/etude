// Pure OVERCLOCK engine: die editing, netlist compilation, and the discrete-event timing simulator.
//
// Timing model: every gate output lags its inputs by one sub-tick, and inputs launch a new vector each
// clock period. Outputs are read once the slowest path has arrived, for SETUP_WINDOW sub-ticks. A fast
// clock therefore launches the next vector while the previous one is still in flight, and any difference
// between the longest and shortest path eats into the time the correct value is held.

import {
  HZ_STEPS, PERIOD, SETUP_WINDOW, areAdjacent, arity, cellX, cellY, cellAt, edgeKey, inputPin, isInputPin, isOutputPin, isPad, outputPin,
  type Bit, type Contract, type DesignMetrics, type Die, type GateKind, type Hz, type NetNode, type Netlist, type Trace,
} from "./types.ts";

// ── Gate logic ───────────────────────────────────────────────────────────────

/** `a`/`b` are inputs; for LATCH `b` is the clock edge and `q` the stored bit. */
export function evalGate(kind: GateKind, a: Bit, b: Bit, q: Bit = 0): Bit {
  switch (kind) {
    case "NOT": return a ? 0 : 1;
    case "NAND": return a && b ? 0 : 1;
    case "AND": return a && b ? 1 : 0;
    case "OR": return a || b ? 1 : 0;
    case "XOR": return a === b ? 0 : 1;
    case "LATCH": return b ? a : q;
  }
}

// ── Die editing ──────────────────────────────────────────────────────────────

export type EditError = "loop" | "full" | "blocked";
export interface EditResult { readonly die: Die; readonly error?: EditError; }

const last = (path: readonly number[]): number => path[path.length - 1];
const isSink = (die: Die, c: Contract, cell: number): boolean => die.gates.has(cell) || isOutputPin(c, cell);
export const isStub = (die: Die, c: Contract, trace: Trace): boolean => !isSink(die, c, last(trace.path));

/** Drops any loop a merged path makes through the same pad. */
function simplify(path: readonly number[]): number[] {
  const out: number[] = [];
  for (const cell of path) {
    const seen = out.indexOf(cell);
    if (seen >= 0) out.length = seen + 1;
    else out.push(cell);
  }
  return out;
}

function edgeOwners(traces: readonly Trace[]): Map<number, number> {
  const owners = new Map<number, number>();
  for (const { path } of traces) for (let i = 1; i < path.length; i++) owners.set(edgeKey(path[i - 1], path[i]), path[0]);
  return owners;
}

function hasConflict(traces: readonly Trace[]): boolean {
  const owners = new Map<number, number>();
  for (const { path } of traces) {
    for (let i = 1; i < path.length; i++) {
      const key = edgeKey(path[i - 1], path[i]);
      const owner = owners.get(key);
      if (owner !== undefined && owner !== path[0]) return true;
      owners.set(key, path[0]);
    }
  }
  return false;
}

function hasLoop(die: Die): boolean {
  const next = new Map<number, number[]>();
  for (const { path } of die.traces) {
    if (!die.gates.has(last(path)) || !die.gates.has(path[0])) continue;
    next.set(path[0], [...(next.get(path[0]) ?? []), last(path)]);
  }
  const state = new Map<number, 1 | 2>();
  const visit = (cell: number): boolean => {
    if (state.get(cell) === 1) return true;
    if (state.get(cell) === 2) return false;
    state.set(cell, 1);
    const looped = (next.get(cell) ?? []).some(visit);
    state.set(cell, 2);
    return looped;
  };
  return [...die.gates.keys()].some(visit);
}

const startsWith = (path: readonly number[], prefix: readonly number[]): boolean =>
  prefix.length <= path.length && prefix.every((cell, i) => cell === path[i]);

/** Adds a source-first trace, enforcing pin capacity, one net per segment, and no feedback loops. */
export function connect(die: Die, c: Contract, rawPath: readonly number[]): EditResult {
  const path = simplify(rawPath);
  if (path.length < 2) return { die };
  const src = path[0], end = last(path);
  if (isOutputPin(c, src) || isInputPin(c, end)) return { die, error: "blocked" };
  // The new trace replaces same-net stubs it extends.
  let traces = die.traces.filter((t) => !(t.path[0] === src && isStub(die, c, t) && startsWith(path, t.path)));
  const kind = die.gates.get(end);
  if (kind || isOutputPin(c, end)) {
    traces = traces.filter((t) => !(t.path[0] === src && last(t.path) === end));
    const incoming = traces.filter((t) => last(t.path) === end);
    const capacity = kind ? arity(kind) : 1;
    if (incoming.length >= capacity) {
      if (capacity > 1) return { die, error: "full" };
      traces = traces.filter((t) => last(t.path) !== end);
    }
  } else if (traces.some((t) => t.path[0] === src && startsWith(t.path, path))) {
    return { die };
  }
  const next: Die = { gates: die.gates, traces: [...traces, { path }] };
  if (hasConflict(next.traces)) return { die, error: "blocked" };
  if (hasLoop(next)) return { die, error: "loop" };
  return { die: next };
}

/** Places or swaps a gate. Dropped onto a live trace, it splices itself in line. */
export function placeGate(die: Die, c: Contract, cell: number, kind: GateKind): EditResult {
  if (!isPad(cell) || !c.parts.includes(kind) || die.gates.get(cell) === kind) return { die };
  const gates = new Map(die.gates).set(cell, kind);
  let traces: Trace[] = [];
  if (die.gates.has(cell)) {
    let room = arity(kind);
    traces = die.traces.filter((t) => last(t.path) !== cell || room-- > 0);
    return { die: { gates, traces } };
  }
  const inbound = new Map<number, Trace>();
  const passing = new Set<number>();
  for (const trace of die.traces) {
    const at = trace.path.indexOf(cell);
    if (at < 0) { traces.push(trace); continue; }
    const src = trace.path[0];
    if (!inbound.has(src)) inbound.set(src, { path: trace.path.slice(0, at + 1) });
    if (at < trace.path.length - 1) {
      passing.add(src);
      traces.push({ path: trace.path.slice(at) });
    }
  }
  if (passing.size > 1) return { die, error: "blocked" };
  if (inbound.size > arity(kind)) return { die, error: "full" };
  const next: Die = { gates, traces: [...traces, ...inbound.values()] };
  if (hasConflict(next.traces)) return { die, error: "blocked" };
  if (hasLoop(next)) return { die, error: "loop" };
  return { die: next };
}

/** Removes the gate on a pad (healing a single-input splice) or every trace crossing it. */
export function eraseAt(die: Die, c: Contract, cell: number): Die {
  if (!die.gates.has(cell)) {
    const traces = die.traces.filter((t) => !t.path.includes(cell));
    return traces.length === die.traces.length ? die : { gates: die.gates, traces };
  }
  const gates = new Map(die.gates);
  gates.delete(cell);
  const incoming = die.traces.filter((t) => last(t.path) === cell);
  const outgoing = die.traces.filter((t) => t.path[0] === cell);
  const rest = die.traces.filter((t) => last(t.path) !== cell && t.path[0] !== cell);
  if (incoming.length === 1 && outgoing.length > 0) {
    let healed: Die = { gates, traces: rest };
    for (const out of outgoing) healed = connect(healed, c, [...incoming[0].path, ...out.path.slice(1)]).die;
    return healed;
  }
  return { gates, traces: [...rest, ...incoming] };
}

// ── Drag strokes ─────────────────────────────────────────────────────────────

export interface Stroke {
  readonly path: readonly number[];
  /** Cells inherited from an existing trace; dragging back never eats past them. */
  readonly base: number;
  /** No driver yet: the drag began on an empty pad or an output pin. */
  readonly floating: boolean;
  /** Started automatically after passing through a gate. */
  readonly chained: boolean;
}
export type StrokeEvent = "step" | "back" | "link" | "blocked" | "none";
export interface StrokeResult { readonly die: Die; readonly stroke: Stroke | null; readonly event: StrokeEvent; readonly error?: EditError; }

function traceThrough(die: Die, c: Contract, cell: number): Trace | undefined {
  const through = die.traces.filter((t) => t.path.includes(cell));
  return through.findLast((t) => last(t.path) === cell && isStub(die, c, t)) ?? through.at(-1);
}

export function beginStroke(die: Die, c: Contract, cell: number): Stroke | null {
  if (!isPad(cell) && !isInputPin(c, cell) && !isOutputPin(c, cell)) return null;
  if (isInputPin(c, cell) || die.gates.has(cell)) return { path: [cell], base: 1, floating: false, chained: false };
  const trace = isPad(cell) ? traceThrough(die, c, cell) : undefined;
  if (!trace) return { path: [cell], base: 1, floating: true, chained: false };
  const path = trace.path.slice(0, trace.path.indexOf(cell) + 1);
  return { path, base: path.length, floating: false, chained: false };
}

/** Advances a stroke by one adjacent pad, linking whenever it reaches a pin, gate, or foreign net. */
export function extendStroke(die: Die, c: Contract, stroke: Stroke, cell: number): StrokeResult {
  const { path, floating } = stroke;
  const from = last(path);
  const keep = (event: StrokeEvent, error?: EditError): StrokeResult => ({ die, stroke, event, error });
  if (cell === from || !areAdjacent(from, cell)) return keep("none");
  if (!isPad(cell) && !isInputPin(c, cell) && !isOutputPin(c, cell)) return keep("none");
  const seen = path.indexOf(cell);
  if (seen >= 0) {
    return seen + 1 < stroke.base ? keep("none") : { die, stroke: { ...stroke, path: path.slice(0, seen + 1) }, event: "back" };
  }
  const owner = edgeOwners(die.traces).get(edgeKey(from, cell));
  if (owner !== undefined && owner !== path[0]) return keep("blocked", "blocked");

  const link = (full: readonly number[], next: Stroke | null): StrokeResult => {
    const result = connect(die, c, full);
    return result.error ? keep("blocked", result.error) : { die: result.die, stroke: next, event: "link" };
  };
  const reversed = [cell, ...path.toReversed()];
  if (isInputPin(c, cell)) {
    return floating || (stroke.base === 1 && die.gates.has(path[0])) ? link(reversed, null) : keep("blocked", "blocked");
  }
  if (isOutputPin(c, cell)) return floating ? keep("blocked", "blocked") : link([...path, cell], null);
  if (die.gates.has(cell)) {
    if (floating) return link(reversed, null);
    return link([...path, cell], { path: [cell], base: 1, floating: false, chained: true });
  }
  if (floating) {
    const met = traceThrough(die, c, cell);
    if (met) return link([...met.path.slice(0, met.path.indexOf(cell)), ...reversed], null);
  }
  return { die, stroke: { ...stroke, path: [...path, cell] }, event: "step" };
}

/** Commits what is left of a stroke when the pointer lifts. Never fails; unusable ends just vanish. */
export function endStroke(die: Die, c: Contract, stroke: Stroke): Die {
  const { path, floating, chained, base } = stroke;
  if (floating || path.length < 2 || path.length === base || (chained && path.length === 2)) return die;
  const end = last(path);
  // A gate dragged back onto another net means "feed this gate from that net".
  const met = base === 1 && die.gates.has(path[0]) ? die.traces.find((t) => t.path[0] !== path[0] && t.path.includes(end)) : undefined;
  if (met) {
    const joined = connect(die, c, [...met.path.slice(0, met.path.indexOf(end)), ...path.toReversed()]);
    if (!joined.error) return joined.die;
  }
  return connect(die, c, path).die;
}

/** Orthogonal pads between two cells, so fast pointer moves never skip a pad. */
export function stepsBetween(from: number, to: number): number[] {
  const out: number[] = [];
  let x = cellX(from), y = cellY(from);
  const tx = cellX(to), ty = cellY(to);
  while (x !== tx || y !== ty) {
    if (Math.abs(tx - x) >= Math.abs(ty - y)) x += Math.sign(tx - x);
    else y += Math.sign(ty - y);
    out.push(cellAt(x, y));
  }
  return out;
}

// ── Netlist ──────────────────────────────────────────────────────────────────

export function compile(die: Die, c: Contract): Netlist {
  const cells = [...c.inputs.map((_, i) => inputPin(c, i)), ...die.gates.keys()];
  const indexOf = new Map(cells.map((cell, i) => [cell, i]));
  const segments = new Map<number, Set<number>>();
  const incoming = new Map<number, number[]>();
  for (const { path } of die.traces) {
    const src = indexOf.get(path[0]);
    if (src === undefined) continue;
    const set = segments.get(path[0]) ?? new Set<number>();
    for (let i = 1; i < path.length; i++) set.add(edgeKey(path[i - 1], path[i]));
    segments.set(path[0], set);
    const end = last(path);
    if (isSink(die, c, end)) incoming.set(end, [...(incoming.get(end) ?? []), src]);
  }
  const nodes = cells.map((cell, i): NetNode => ({
    kind: i < c.inputs.length ? "IN" : die.gates.get(cell) ?? "NOT",
    inputs: i < c.inputs.length ? [] : incoming.get(cell) ?? [],
    cell,
    wireLen: segments.get(cell)?.size ?? 0,
  }));
  return { nodes, inputCount: c.inputs.length, outs: c.outputs.map((_, i) => incoming.get(outputPin(c, i))?.[0] ?? -1) };
}

/** Gate nodes in dependency order. Edits forbid loops, so this always covers the whole die. */
export function topoOrder(net: Netlist): number[] {
  const order: number[] = [];
  const seen = new Set<number>();
  const visit = (i: number): void => {
    if (i < net.inputCount || seen.has(i)) return;
    seen.add(i);
    net.nodes[i].inputs.forEach(visit);
    order.push(i);
  };
  net.nodes.forEach((_, i) => visit(i));
  return order;
}

export interface Arrival { readonly min: number; readonly max: number; }

/** Earliest and latest sub-tick at which each node settles for a vector launched at 0. */
export function arrivals(net: Netlist, period: number): Arrival[] {
  const out: Arrival[] = net.nodes.map(() => ({ min: 0, max: 0 }));
  for (const i of topoOrder(net)) {
    const { kind, inputs } = net.nodes[i];
    if (inputs.length === 0) continue;
    const min = Math.min(...inputs.map((k) => out[k].min));
    const max = Math.max(...inputs.map((k) => out[k].max));
    if (kind === "LATCH") {
      // The register samples just before an edge, so data must be there one sub-tick early.
      const edge = Math.ceil((max + 1) / period) * period;
      out[i] = { min: edge, max: edge };
    } else out[i] = { min: min + 1, max: max + 1 };
  }
  return out;
}

export interface SimResult {
  readonly period: number;
  readonly latency: number;
  readonly frames: number;
  readonly nodeCount: number;
  /** `states[t * nodeCount + node]` */
  readonly states: Uint8Array;
}

/** Plays `vectors` through the netlist, one every `period` sub-ticks. */
export function simulate(net: Netlist, vectors: readonly number[], period: number): SimResult {
  const n = net.nodes.length;
  const arrival = arrivals(net, period);
  const latency = Math.max(0, ...net.outs.map((o) => (o < 0 ? 0 : arrival[o].max)));
  const frames = vectors.length * period + latency + SETUP_WINDOW;
  const states = new Uint8Array(frames * n);
  const inputBit = (t: number, i: number): Bit =>
    ((vectors[Math.min(vectors.length - 1, Math.floor(t / period))] >> i) & 1) as Bit;
  const next = (i: number, read: (k: number) => Bit, edge: Bit, q: Bit): Bit => {
    const { kind, inputs } = net.nodes[i];
    if (kind === "IN" || inputs.length === 0) return 0;
    const a = read(inputs[0]);
    return evalGate(kind, a, kind === "LATCH" ? edge : read(inputs[1] ?? inputs[0]), q);
  };
  // Start fully settled on the first vector so power-up noise is never scored.
  for (let i = 0; i < net.inputCount; i++) states[i] = inputBit(0, i);
  for (const i of topoOrder(net)) states[i] = next(i, (k) => states[k] as Bit, 1, 0);
  for (let t = 1; t < frames; t++) {
    const row = t * n, prev = row - n;
    const edge: Bit = t % period === 0 ? 1 : 0;
    for (let i = 0; i < n; i++) {
      states[row + i] = i < net.inputCount ? inputBit(t, i) : next(i, (k) => states[prev + k] as Bit, edge, states[prev + i] as Bit);
    }
  }
  return { period, latency, frames, nodeCount: n, states };
}

// ── Verification ─────────────────────────────────────────────────────────────

/** Visits every ordered pair of distinct input vectors, so no transition goes untested. */
export function transitionTour(inputCount: number): number[] {
  const n = 1 << inputCount;
  const seq: number[] = [];
  for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) seq.push(i, j);
  seq.push(0);
  return seq;
}

/** Repeats of the counting sequence shown on the scopes before the burn-in tour. */
export function visibleCycles(inputCount: number, hz: Hz): number {
  const n = 1 << inputCount;
  const wanted = hz === 64 ? 24 : hz === 32 ? 16 : hz === 16 ? 12 : 4;
  return n * Math.ceil(wanted / n);
}

export interface Verdict {
  readonly status: "pass" | "open" | "mismatch" | "hazard";
  readonly hz: Hz;
  readonly vectors: readonly number[];
  readonly visible: number;
  readonly sim: SimResult;
  /** First wrong read, when there is one. */
  readonly cycle: number;
  readonly output: number;
  /** Gate whose inputs arrive furthest apart, for the arc. -1 when nothing is to blame. */
  readonly culprit: number;
  readonly skew: number;
}

/** Whether output `o` holds its target for the whole read window of clock cycle `k`. */
export function readsCorrectly(net: Netlist, sim: SimResult, truth: readonly number[], vectors: readonly number[], k: number, o: number): boolean {
  const node = net.outs[o];
  if (node < 0) return false;
  const want = (truth[o] >> vectors[k]) & 1;
  const at = k * sim.period + sim.latency;
  for (let w = 0; w < SETUP_WINDOW; w++) if (sim.states[(at + w) * sim.nodeCount + node] !== want) return false;
  return true;
}

function firstFailure(net: Netlist, sim: SimResult, truth: readonly number[], vectors: readonly number[]): { cycle: number; output: number } | null {
  for (let cycle = 0; cycle < vectors.length; cycle++) {
    for (let output = 0; output < truth.length; output++) {
      if (!readsCorrectly(net, sim, truth, vectors, cycle, output)) return { cycle, output };
    }
  }
  return null;
}

function worstSkew(net: Netlist, output: number): { culprit: number; skew: number } {
  // A latch-free view of depth: how unevenly do signals reach each gate behind the failing output?
  const arrival = arrivals(net, 1);
  let culprit = net.outs[output], skew = 0;
  const seen = new Set<number>();
  const visit = (i: number): void => {
    if (i < net.inputCount || seen.has(i)) return;
    seen.add(i);
    const { inputs } = net.nodes[i];
    inputs.forEach(visit);
    if (inputs.length < 2) return;
    const gap = Math.abs(arrival[inputs[0]].max - arrival[inputs[1]].max);
    if (gap > skew) { skew = gap; culprit = i; }
  };
  visit(net.outs[output]);
  return { culprit, skew };
}

/** Logic is judged with an unhurried clock, so a wrong circuit never masquerades as a timing hazard. */
export function verify(net: Netlist, truth: readonly number[], hz: Hz): Verdict {
  const visible = visibleCycles(net.inputCount, hz);
  const counting = Array.from({ length: visible }, (_, i) => i % (1 << net.inputCount));
  const vectors = [...counting, ...transitionTour(net.inputCount)];
  const sim = simulate(net, vectors, PERIOD[hz]);
  const base = { hz, vectors, visible, sim, culprit: -1, skew: 0 };
  const open = net.outs.findIndex((o) => o < 0);
  if (open >= 0) return { ...base, status: "open", cycle: 0, output: open };
  const settled = simulate(net, vectors, Math.max(PERIOD[1], net.nodes.length + SETUP_WINDOW + 1));
  const wrong = firstFailure(net, settled, truth, vectors);
  if (wrong) return { ...base, ...wrong, status: "mismatch" };
  const late = firstFailure(net, sim, truth, vectors);
  if (!late) return { ...base, status: "pass", cycle: -1, output: -1 };
  return { ...base, ...late, ...worstSkew(net, late.output), status: "hazard" };
}

/** Fastest dial position that passes along with every slower one, or 0 when none do. */
export function maxStableHz(net: Netlist, truth: readonly number[]): Hz | 0 {
  let best: Hz | 0 = 0;
  for (const hz of HZ_STEPS) {
    if (verify(net, truth, hz).status !== "pass") break;
    best = hz;
  }
  return best;
}

export const gateCount = (net: Netlist): number => net.nodes.length - net.inputCount;
export const isPureNand = (net: Netlist): boolean =>
  gateCount(net) > 0 && net.nodes.every((n) => n.kind === "IN" || n.kind === "NAND");

/** Average switching power: each toggle costs a fixed gate charge plus the trace it drives. */
export function switchingPower(net: Netlist, period: number): number {
  const vectors = transitionTour(net.inputCount);
  const { states, nodeCount, frames } = simulate(net, vectors, period);
  let charge = 0;
  for (let i = 0; i < nodeCount; i++) {
    const load = (i < net.inputCount ? 0 : 2) + net.nodes[i].wireLen * 0.15;
    for (let t = 1; t < frames; t++) if (states[t * nodeCount + i] !== states[(t - 1) * nodeCount + i]) charge += load;
  }
  return Math.max(1, Math.round((charge / vectors.length) * 10));
}

export function measure(net: Netlist, hz: Hz): DesignMetrics {
  return { gates: gateCount(net), hz, power: switchingPower(net, PERIOD[hz]), pureNand: isPureNand(net) };
}
