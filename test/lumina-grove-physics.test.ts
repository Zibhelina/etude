// Lumina Grove optics: reflection, Snell refraction, dispersion, lens focus, and proof that every shrine is solvable.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BANDS,
  BLUE,
  BOARD,
  GREEN,
  LEVELS,
  MAX_INTERACTIONS,
  RED,
  SANDBOX,
  WHITE,
  angleDelta,
  applySolution,
  clonePieces,
  findFreeSpot,
  magnetize,
  mirrorAngleBetween,
  notchesFor,
  placePiece,
  prismDeviation,
  reflect,
  refract,
  symmetryOf,
  traceScene,
  type Level,
  type OpticalScene,
  type Piece,
} from "../web/src/pages/games/lumina-grove/optics.ts";

const deg = (d: number) => (d * Math.PI) / 180;
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);
const scene = (over: Partial<OpticalScene>): OpticalScene => ({
  emitters: [{ x: -5, z: 0, angle: 0 }],
  pieces: [],
  targets: [],
  blockers: [],
  ...over,
});
const sceneOf = (level: Level, pieces: Piece[]): OpticalScene => ({ ...level, pieces });

describe("Lumina Grove laws", () => {
  it("reflects with equal angles at every mirror orientation", () => {
    for (let a = 5; a < 180; a += 7) {
      const n = { x: -Math.sin(deg(a)), z: Math.cos(deg(a)) };
      const out = reflect({ x: 1, z: 0 }, n);
      near(Math.hypot(out.x, out.z), 1);
      near(Math.abs(out.x * n.x + out.z * n.z), Math.abs(n.x));
      const hit = traceScene(scene({ pieces: [{ id: "m", kind: "mirror", x: 0, z: 0, angle: deg(a) }] })).interactions.find((i) => i.kind === "reflect");
      if (hit) near(hit.thetaIn, hit.thetaOut);
    }
  });

  it("obeys n1 sin(i) = n2 sin(t) and reports total internal reflection", () => {
    const n = { x: 0, z: 1 };
    for (const band of BANDS) {
      for (let i = 0; i < 90; i += 5) {
        const out = refract({ x: Math.sin(deg(i)), z: -Math.cos(deg(i)) }, n, 1, band.n);
        assert.ok(out);
        near(Math.hypot(out.x, out.z), 1);
        near(Math.sin(deg(i)), band.n * out.x);
      }
      const critical = Math.asin(1 / band.n);
      const at = (t: number) => refract({ x: Math.sin(t), z: -Math.cos(t) }, n, band.n, 1);
      assert.ok(at(critical - 0.001));
      assert.equal(at(critical + 0.001), null);
    }
  });

  it("bends blue more than green, and green more than red", () => {
    for (let i = 36; i <= 80; i += 4) {
      const [r, g, b] = BANDS.map((band) => prismDeviation(deg(i), band.n));
      assert.ok(r !== null && g !== null && b !== null);
      assert.ok(r < g && g < b, `order broke at ${i} degrees`);
    }
    // Minimum deviation: 2 asin(n sin 30) - 60.
    const iMin = Math.asin(1.53 / 2);
    near(prismDeviation(iMin, 1.53) ?? 0, 2 * iMin - Math.PI / 3);
  });

  it("splits one white beam into three rays that match the closed-form deviation", () => {
    const prism: Piece = { id: "p", kind: "prism", x: 0, z: 0, angle: deg(180 + 40 - 60) };
    const result = traceScene(scene({ pieces: [prism] }));
    const entry = result.interactions.find((i) => i.kind === "refract-in");
    assert.ok(entry);
    near(entry.thetaIn, deg(40));
    const out = BANDS.map((b) => result.segments.find((s) => s.open && s.sub === 0 && s.mask === b.mask));
    BANDS.forEach((b, i) => {
      const s = out[i];
      assert.ok(s);
      near(Math.abs(Math.atan2(s.z1 - s.z0, s.x1 - s.x0)), prismDeviation(deg(40), b.n) ?? -1);
    });
  });

  it("converges a parallel bundle at the focal length", () => {
    for (const focal of [2, 3.2, 4.5]) {
      const { segments } = traceScene(scene({ pieces: [{ id: "l", kind: "lens", x: 0, z: 0, angle: Math.PI / 2, focal }] }));
      const after = segments.filter((s) => s.x0 >= 0);
      assert.equal(after.length, 3);
      const zAt = (d: number) => after.map((s) => s.z0 + ((s.z1 - s.z0) * (d - s.x0)) / (s.x1 - s.x0));
      for (const z of zAt(focal)) near(z, 0, 1e-4);
      assert.ok(Math.max(...zAt(focal / 2)) - Math.min(...zAt(focal / 2)) > 0.1);
    }
  });

  it("lights an ancient hearth only at the focus", () => {
    const lens: Piece = { id: "l", kind: "lens", x: 0, z: 0, angle: Math.PI / 2, focal: 3 };
    const lit = (x: number, pieces: Piece[]) => traceScene(scene({ pieces, targets: [{ id: "h", x, z: 0, mask: WHITE, focus: 5 }] })).solved;
    assert.equal(lit(3, [lens]), true);
    assert.equal(lit(3, []), false);
    assert.equal(lit(6, [lens]), false);
  });

  it("dichroic gates pass their own band and reflect the rest, and bands recombine to white", () => {
    const gate: Piece = { id: "g", kind: "gate", x: 0, z: 0, angle: deg(45), mask: RED };
    const split = traceScene(scene({ pieces: [gate] })).segments.filter((s) => s.open);
    assert.ok(split.some((s) => s.mask === RED && Math.abs(s.z1) < 0.2));
    assert.ok(split.some((s) => s.mask === (GREEN | BLUE) && s.z1 > 5));
    const merged = traceScene(scene({
      emitters: [{ x: -5, z: 0, angle: 0, mask: RED }, { x: 0, z: -4, angle: Math.PI / 2, mask: GREEN | BLUE }],
      pieces: [gate],
      targets: [{ id: "t", x: 4, z: 0, mask: WHITE }],
    }));
    assert.equal(merged.solved, true);
  });

  it("rejects impure light on a single-colour lantern", () => {
    assert.equal(traceScene(scene({ targets: [{ id: "t", x: 2, z: 0, mask: RED }] })).solved, false);
    assert.equal(traceScene(scene({ emitters: [{ x: -5, z: 0, angle: 0, mask: RED }], targets: [{ id: "t", x: 2, z: 0, mask: RED }] })).solved, true);
  });

  it("always terminates between facing mirrors and never exceeds the interaction cap", () => {
    const { interactions, segments } = traceScene(scene({
      emitters: [{ x: -0.5, z: 0, angle: deg(89.9) }],
      pieces: [
        { id: "a", kind: "mirror", x: -0.5, z: 1, angle: 0 },
        { id: "b", kind: "mirror", x: -0.5, z: -1, angle: 0 },
      ],
    }));
    // Each of the three rays logs its first event plus one per bounce it was allowed.
    assert.ok(interactions.length <= 3 * (MAX_INTERACTIONS + 1));
    assert.ok(segments.length <= 3 * (MAX_INTERACTIONS + 1));
  });

  it("never creates energy while a prism spins", () => {
    for (let a = 0; a < 360; a += 1) {
      const pieces: Piece[] = [{ id: "p", kind: "prism", x: 0, z: 0.1, angle: deg(a) }];
      const total = traceScene(scene({ pieces })).segments.filter((s) => s.open).reduce((sum, s) => sum + s.power * BANDS.filter((b) => s.mask & b.mask).length, 0);
      assert.ok(total <= 3 + 1e-9);
      assert.ok(Number.isFinite(total));
    }
  });
});

describe("Lumina Grove shrines", () => {
  it("ships eight shrines with unique ids", () => {
    assert.equal(LEVELS.length, 8);
    assert.equal(new Set(LEVELS.map((l) => l.id)).size, 8);
  });

  for (const level of LEVELS) {
    it(`${level.id}: opens unsolved with nothing lit, and its solution lights every lantern`, () => {
      const start = traceScene(sceneOf(level, clonePieces(level)));
      assert.ok(start.targets.every((t) => !t.lit), "a lantern is already lit at the start");
      const end = traceScene(sceneOf(level, applySolution(level)));
      assert.deepEqual(end.targets.filter((t) => !t.lit), []);
      assert.equal(end.solved, true);
      for (const p of level.pieces) assert.ok(p.id in level.solution, `${p.id} has no solution angle`);
    });

    it(`${level.id}: every movable optic matters`, () => {
      for (const piece of level.pieces) {
        const without = applySolution(level).filter((p) => p.id !== piece.id);
        assert.equal(traceScene(sceneOf(level, without)).solved, false, `${piece.id} is decoration`);
      }
    });

    it(`${level.id}: turning the pieces one at a time through the magnet reaches the solution`, () => {
      const pieces = clonePieces(level);
      const step = deg(0.75);
      for (const p of pieces) {
        const period = symmetryOf(p.kind);
        let raw = p.angle;
        let held = false;
        for (let i = 0; i < period / step && !held; i++) {
          raw += step;
          const snapped = magnetize(raw, notchesFor(level, p.id), period);
          p.angle = snapped.angle;
          held = snapped.held;
        }
        assert.ok(held, `${p.id} never settled`);
        near(angleDelta(p.angle, level.solution[p.id], period), 0);
      }
      assert.equal(traceScene(sceneOf(level, pieces)).solved, true);
    });

    it(`${level.id}: fits the clearing without overlapping props`, () => {
      const spots = [...level.pieces, ...level.targets, ...level.blockers, ...level.emitters];
      for (const s of spots) assert.ok(Math.abs(s.x) <= BOARD.x && Math.abs(s.z) <= BOARD.z);
      for (let i = 0; i < spots.length; i++)
        for (let j = 0; j < i; j++) assert.ok(Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z) > 0.95, `props ${i} and ${j} overlap`);
    });
  }

  it("magnet is continuous and leaves distant angles alone", () => {
    const notch = [deg(30)];
    assert.equal(magnetize(deg(60), notch, Math.PI).angle, deg(60));
    let prev = magnetize(deg(20), notch, Math.PI).angle;
    for (let d = 20; d <= 40; d += 0.05) {
      const now = magnetize(deg(d), notch, Math.PI).angle;
      assert.ok(now - prev < deg(0.2) && now - prev > -1e-9);
      prev = now;
    }
  });

  it("computes the bisecting mirror angle", () => {
    near(mirrorAngleBetween({ x: -1, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 1 }), Math.PI / 4);
  });

  it("sandbox placement stays on the board and refuses overlaps", () => {
    assert.equal(placePiece(SANDBOX, "m1", SANDBOX.targets[0].x, SANDBOX.targets[0].z), null);
    const edge = placePiece(SANDBOX, "m1", 99, -99);
    assert.ok(edge && edge.x < BOARD.x && edge.z > -BOARD.z);
    const pieces = clonePieces(SANDBOX);
    for (let i = 0; i < 10; i++) {
      const spot = findFreeSpot({ ...SANDBOX, pieces });
      assert.ok(spot);
      pieces.push({ id: `n${i}`, kind: "mirror", ...spot, angle: 0 });
    }
  });
});
