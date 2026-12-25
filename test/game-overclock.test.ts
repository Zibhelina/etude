import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CAMPAIGN, dailyContract, dieMatrix, endlessContract, gradeDesign, paretoBars, parFor, parseSolved, placeNetlist, scoreDesign, synthesize,
} from "../web/src/pages/games/overclock/contracts.ts";
import {
  beginStroke, compile, connect, endStroke, eraseAt, evalGate, extendStroke, isPureNand, maxStableHz, measure, placeGate, simulate,
  stepsBetween, transitionTour, verify,
} from "../web/src/pages/games/overclock/sim.ts";
import {
  EMPTY_DIE, PERIOD, cellAt, inputPin, outputPin,
  type Bit, type Contract, type Die, type GateKind, type NetNode, type Netlist,
} from "../web/src/pages/games/overclock/types.ts";

/** Pads the fast side of every uneven gate (and output) with a one-tick stage until all paths match. */
function level(net: Netlist, filler: (net: { nodes: NetNode[] }, src: number) => number, always: boolean): Netlist {
  const nodes: NetNode[] = net.nodes.slice(0, net.inputCount);
  const work = { nodes };
  const depth: number[] = nodes.map(() => 0);
  const map = new Map<number, number>(nodes.map((_, i) => [i, i]));
  const chains = new Map<string, number>();
  const raise = (src: number, target: number): number => {
    let at = src;
    while (depth[at] < target) {
      const key = `${at}`;
      let next = chains.get(key);
      if (next === undefined) {
        next = filler(work, at);
        depth[next] = depth[at] + 1;
        chains.set(key, next);
      }
      at = next;
    }
    return at;
  };
  for (let i = net.inputCount; i < net.nodes.length; i++) {
    const srcs = net.nodes[i].inputs.map((k) => map.get(k) ?? 0);
    const top = Math.max(...srcs.map((s) => depth[s]));
    const inputs = srcs.map((s) => raise(s, top));
    nodes.push({ ...net.nodes[i], inputs });
    const gate = nodes.length - 1;
    // Pipelining latches after every gate; buffering only pads.
    depth[gate] = always ? top : top + 1;
    if (always) {
      const latch = filler(work, gate);
      depth[latch] = top + 1;
      map.set(i, latch);
    } else map.set(i, gate);
  }
  const outs = net.outs.map((o) => map.get(o) ?? -1);
  const top = Math.max(...outs.map((o) => depth[o]));
  return { nodes, inputCount: net.inputCount, outs: outs.map((o) => raise(o, top)) };
}
const add = (kind: GateKind) => (net: { nodes: NetNode[] }, src: number): number =>
  net.nodes.push({ kind, inputs: [src], cell: -1, wireLen: 0 }) - 1;

const row = (y: number, from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => cellAt(from + i, y));
const drag = (die: Die, c: Contract, cells: readonly number[]): Die => {
  let stroke = beginStroke(die, c, cells[0]);
  for (const cell of cells.slice(1)) {
    if (!stroke) break;
    const result = extendStroke(die, c, stroke, cell);
    die = result.die;
    stroke = result.stroke;
  }
  return stroke ? endStroke(die, c, stroke) : die;
};

describe("overclock gate logic", () => {
  it("matches the truth table of every gate", () => {
    const pairs: [Bit, Bit][] = [[0, 0], [1, 0], [0, 1], [1, 1]];
    const table = (kind: GateKind) => pairs.map(([a, b]) => evalGate(kind, a, b));
    assert.deepEqual(table("NAND"), [1, 1, 1, 0]);
    assert.deepEqual(table("AND"), [0, 0, 0, 1]);
    assert.deepEqual(table("OR"), [0, 1, 1, 1]);
    assert.deepEqual(table("XOR"), [0, 1, 1, 0]);
    assert.deepEqual([evalGate("NOT", 0, 0), evalGate("NOT", 1, 1)], [1, 0]);
  });

  it("latches D on the clock edge and holds Q otherwise", () => {
    for (const d of [0, 1] as const) for (const q of [0, 1] as const) {
      assert.equal(evalGate("LATCH", d, 1, q), d);
      assert.equal(evalGate("LATCH", d, 0, q), q);
    }
  });

  it("delays every gate by one sub-tick and every latch to the next edge", () => {
    const chain: Netlist = {
      inputCount: 1, outs: [3],
      nodes: [
        { kind: "IN", inputs: [], cell: -1, wireLen: 0 },
        { kind: "NOT", inputs: [0], cell: -1, wireLen: 0 },
        { kind: "NOT", inputs: [1], cell: -1, wireLen: 0 },
        { kind: "LATCH", inputs: [2], cell: -1, wireLen: 0 },
      ],
    };
    const sim = simulate(chain, [0, 1, 1], 4);
    const wave = (node: number) => Array.from({ length: 12 }, (_, t) => sim.states[t * sim.nodeCount + node]).join("");
    assert.equal(wave(0), "000011111111");
    assert.equal(wave(1), "111110000000");
    assert.equal(wave(2), "000000111111");
    assert.equal(wave(3), "000000001111");
    assert.equal(sim.latency, 4);
  });
});

describe("overclock timing", () => {
  it("tests every transition between input vectors", () => {
    const tour = transitionTour(3);
    const pairs = new Set(tour.slice(1).map((v, i) => `${tour[i]}>${v}`));
    assert.equal(pairs.size, 56);
  });

  it("passes a lopsided circuit slowly, then trips a hazard at speed", () => {
    const parity = CAMPAIGN[7];
    for (const hz of [1, 4, 16] as const) assert.equal(verify(parity.reference, parity.truth, hz).status, "pass");
    const fast = verify(parity.reference, parity.truth, 64);
    assert.equal(fast.status, "hazard");
    assert.ok(fast.skew > 0);
    assert.ok(fast.culprit >= parity.reference.inputCount);
    assert.equal(maxStableHz(parity.reference, parity.truth), 16);
  });

  it("clears 64 Hz once paths are balanced with buffers", () => {
    for (const c of CAMPAIGN) {
      if (!c.parts.includes("AND")) continue;
      const net = level(c.reference, add("AND"), false);
      assert.equal(maxStableHz(net, c.truth), 64, c.id);
    }
  });

  it("clears 64 Hz once every stage is pipelined with latches", () => {
    for (const c of CAMPAIGN.filter((k) => k.parts.includes("LATCH"))) {
      const net = level(c.reference, add("LATCH"), true);
      assert.equal(maxStableHz(net, c.truth), 64, c.id);
    }
  });

  it("reports wrong logic as a mismatch at any speed, never as a hazard", () => {
    const c = CAMPAIGN[1];
    const wrong: Netlist = { ...c.reference, outs: [2] };
    for (const hz of [1, 64] as const) assert.equal(verify(wrong, c.truth, hz).status, "mismatch");
    assert.equal(verify({ ...c.reference, outs: [-1] }, c.truth, 1).status, "open");
  });
});

describe("overclock board", () => {
  const c = CAMPAIGN[0];
  it("solves contract 01 with one drag and one tap", () => {
    let die = drag(EMPTY_DIE, c, row(3, -1, 10));
    assert.equal(die.traces.length, 1);
    die = placeGate(die, c, cellAt(4, 3), "NOT").die;
    assert.equal(die.traces.length, 2);
    assert.equal(verify(compile(die, c), c.truth, 64).status, "pass");
    // Lifting the gate heals the trace.
    const healed = eraseAt(die, c, cellAt(4, 3));
    assert.deepEqual(healed.traces.map((t) => t.path), [row(3, -1, 10)]);
  });

  it("draws through a gate, backwards from an output, and across stubs", () => {
    const placed = placeGate(EMPTY_DIE, c, cellAt(4, 3), "NAND").die;
    const through = compile(drag(placed, c, row(3, -1, 10)), c);
    assert.equal(verify(through, c.truth, 64).status, "pass");
    assert.ok(isPureNand(through));
    let die = drag(placed, c, row(3, 4, 10).toReversed());
    assert.deepEqual(die.traces[0].path, row(3, 4, 10));
    die = drag(die, c, row(3, -1, 1));
    die = drag(die, c, row(3, 1, 4));
    assert.equal(verify(compile(die, c), c.truth, 1).status, "pass");
  });

  it("refuses loops, shared segments, and overfull gates", () => {
    const and = CAMPAIGN[7];
    let die = placeGate(EMPTY_DIE, and, cellAt(2, 1), "AND").die;
    die = placeGate(die, and, cellAt(5, 1), "AND").die;
    die = connect(die, and, row(1, 2, 5)).die;
    const back = [cellAt(5, 1), cellAt(5, 0), cellAt(4, 0), cellAt(3, 0), cellAt(2, 0), cellAt(2, 1)];
    assert.equal(connect(die, and, back).error, "loop");
    assert.equal(connect(die, and, [inputPin(and, 1), cellAt(0, 3), cellAt(1, 3), cellAt(2, 3), cellAt(3, 3), cellAt(3, 2), cellAt(3, 1), cellAt(4, 1), cellAt(5, 1)]).error, "blocked");
    die = connect(die, and, [inputPin(and, 0), cellAt(0, 1), cellAt(1, 1), cellAt(2, 1)]).die;
    die = connect(die, and, [inputPin(and, 1), cellAt(0, 3), cellAt(1, 3), cellAt(2, 3), cellAt(2, 2), cellAt(2, 1)]).die;
    assert.equal(connect(die, and, [inputPin(and, 2), cellAt(0, 5), cellAt(0, 4), cellAt(0, 3), cellAt(0, 2), cellAt(0, 1), cellAt(0, 0), cellAt(1, 0), cellAt(2, 0), cellAt(2, 1)]).error, "full");
  });

  it("walks every pad between two pointer samples", () => {
    const steps = stepsBetween(cellAt(0, 0), cellAt(3, 2));
    assert.equal(steps.length, 5);
    assert.equal(steps.at(-1), cellAt(3, 2));
  });
});

describe("overclock contracts", () => {
  it("ships references that fit the board, use allowed parts, and pass at 1 Hz", () => {
    for (const c of [...CAMPAIGN, ...Array.from({ length: 12 }, (_, i) => endlessContract(9 + i))]) {
      assert.ok(c.reference.nodes.every((n) => n.kind === "IN" || c.parts.includes(n.kind)), c.id);
      const die = placeNetlist(c, c.reference);
      assert.ok(die, `${c.id} has no placement`);
      const net = compile(die, c);
      assert.equal(verify(net, c.truth, 1).status, "pass", c.id);
      assert.ok(outputPin(c, 0) > 0);
    }
  });

  it("tells pure NAND designs apart", () => {
    const c = CAMPAIGN[1];
    const pure = synthesize(c.truth[0], 2, ["NAND"]);
    assert.ok(pure && isPureNand(pure));
    assert.equal(verify(pure, c.truth, 64).status, "pass");
    assert.equal(isPureNand(c.reference), false);
    assert.equal(isPureNand({ nodes: [], inputCount: 0, outs: [] }), false);
    const nand = measure(pure, 64), mixed = { ...nand, pureNand: false };
    assert.ok(scoreDesign(c, nand, 0) >= 1.45 * scoreDesign(c, mixed, 0));
  });

  it("generates a deterministic, solvable daily contract", () => {
    const truths = new Set<string>();
    for (let day = 0; day < 60; day++) {
      const date = new Date(Date.UTC(2026, 11, 25 + day)).toISOString().slice(0, 10);
      const c = dailyContract(date);
      assert.deepEqual(c, dailyContract(date));
      assert.ok(c.inputs.length === 2 || c.inputs.length === 3);
      const die = placeNetlist(c, c.reference);
      assert.ok(die, date);
      assert.equal(verify(compile(die, c), c.truth, 1).status, "pass", date);
      assert.equal(maxStableHz(level(c.reference, add("LATCH"), true), c.truth), 64, date);
      truths.add(`${c.inputs.length}:${c.truth[0]}:${c.parts.join()}`);
    }
    assert.ok(truths.size > 40);
  });

  it("scores and ranks better designs higher", () => {
    const c = CAMPAIGN[4];
    const par = parFor(c);
    const quick = { ...par, hz: 64 as const };
    assert.ok(scoreDesign(c, quick, 0) > scoreDesign(c, par, 0));
    assert.ok(scoreDesign(c, par, 0) > scoreDesign(c, { ...par, gates: par.gates + 4 }, 0));
    assert.ok(scoreDesign(c, par, 0) > scoreDesign(c, par, 1));
    assert.equal(gradeDesign(c, quick), "S");
    assert.deepEqual(paretoBars(c, par), paretoBars(c, par));
    const beats = (m: typeof par) => paretoBars(c, m).map((b) => b.beats);
    assert.ok(beats(quick)[1] > beats(par)[1]);
    assert.ok(beats(par)[0] > beats({ ...par, gates: par.gates + 5 })[0]);
  });

  it("exports a spoiler-free die shot and tolerates a damaged ledger", () => {
    const die = placeNetlist(CAMPAIGN[2], CAMPAIGN[2].reference);
    assert.ok(die);
    const rows = dieMatrix(die);
    assert.deepEqual([rows.length, ...new Set(rows.map((r) => [...r].length))], [7, 10]);
    assert.equal([...rows.join("")].filter((ch) => ch === "◆").length, 4);
    assert.deepEqual(parseSolved({ a: null, b: { hz: 5 }, c: { hz: 4, gates: 1, power: 2, score: 3 } }), {
      c: { hz: 4, gates: 1, power: 2, score: 3, pureNand: false },
    });
    assert.equal(PERIOD[64], 2);
  });
});
