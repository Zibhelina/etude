import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RING_STONE_CLEARANCE, canyons, dailyCanyon, wildCanyon } from "../web/src/pages/games/slipstream/courses.ts";
import {
  awardMedals, clayLeft, createDebris, createRun, cuspLoad, cycloidAt, fitView, scoreRun, simulate, solveCycloid, stepDebris, stepRun,
} from "../web/src/pages/games/slipstream/physics.ts";
import { GHOST_TIE_EPSILON, ghostVerdict, shouldShowClayHint } from "../web/src/pages/games/slipstream/records.ts";
import { buildSpline, curvatureAt, evalTrack, signedArea, signedCurvature } from "../web/src/pages/games/slipstream/spline.ts";
import {
  AIR_DRAG, COPY, G_LIMIT, GRAVITY, HANDLE_MAX_Y, HANDLE_MIN_Y, ROLL_FRICTION, START_SPEED,
  type Course, type TrackNode,
} from "../web/src/pages/games/slipstream/types.ts";

const near = (actual: number, expected: number, eps: number, label = "") =>
  assert.ok(Math.abs(actual - expected) <= eps, `${label} expected ${expected}, got ${actual}`);

const nodes = (...pts: readonly (readonly [number, number, boolean?])[]): TrackNode[] => pts.map(([x, y, kink]) => ({ x, y, kink }));

function testCourse(track: readonly TrackNode[], extra: Partial<Course> = {}): Course {
  const last = track[track.length - 1];
  return {
    id: "test", nameIndex: -1, length: last.x, startY: track[0].y, finishY: last.y, rings: [], initial: track, reference: track,
    clayBudget: 1000, parTime: 100, parClay: 0, ...extra,
  };
}

const ride = (track: readonly TrackNode[], extra: Partial<Course> = {}) => simulate(testCourse(track, extra), buildSpline(track), 1);

describe("slipstream spline", () => {
  it("reproduces a parabola with exact f, f', f'' and curvature between interior stones", () => {
    const f = (x: number) => 0.05 * x * x - 2 * x + 30;
    const spline = buildSpline([0, 7, 20, 26, 40].map((x) => ({ x, y: f(x) })));
    for (let x = 7; x < 26; x += 0.37) {
      const p = evalTrack(spline, x);
      near(p.y, f(x), 1e-9, `f(${x})`);
      near(p.d1, 0.1 * x - 2, 1e-9, `f'(${x})`);
      near(p.d2, 0.1, 1e-9, `f''(${x})`);
      near(curvatureAt(spline, x), 0.1 / (1 + (0.1 * x - 2) ** 2) ** 1.5, 1e-9, `kappa(${x})`);
    }
  });

  it("meets both terraces without bending (natural ends, f'' = 0)", () => {
    const spline = buildSpline(nodes([0, 28], [20, 10], [40, 14], [60, -6]));
    near(evalTrack(spline, 0).d2, 0, 1e-12);
    near(evalTrack(spline, 60).d2, 0, 1e-12);
  });

  it("matches finite differences of itself and stays C1 across smooth stones", () => {
    const spline = buildSpline(nodes([0, 28], [20, 10], [40, 14], [60, -6], [80, 5]));
    const h = 1e-4;
    for (const x of [3, 17, 25, 38, 47, 66, 79]) {
      const p = evalTrack(spline, x);
      near(p.d1, (evalTrack(spline, x + h).y - evalTrack(spline, x - h).y) / (2 * h), 1e-6, "f'");
      near(p.d2, (evalTrack(spline, x + h).d1 - evalTrack(spline, x - h).d1) / (2 * h), 1e-6, "f''");
    }
    for (const x of [20, 40, 60]) near(evalTrack(spline, x - 1e-9).d1, evalTrack(spline, x + 1e-9).d1, 1e-7, "C1");
    assert.equal(spline.cusps.length, 0);
  });

  it("reports a circle's curvature as 1/r with the right sign", () => {
    // y = -sqrt(r^2 - x^2) at x = r/2: valley, so curvature is +1/r.
    const r = 10, x = 5, root = Math.sqrt(r * r - x * x);
    near(signedCurvature(x / root, (r * r) / root ** 3), 1 / r, 1e-12);
    near(signedCurvature(-x / root, -(r * r) / root ** 3), -1 / r, 1e-12);
  });

  it("breaks C1 at a cornered stone and when stones are pulled past the fracture turn", () => {
    const smooth = nodes([0, 20], [20, 10], [40, 14], [60, 8]);
    const kinked = buildSpline(smooth.map((n, i) => (i === 1 ? { ...n, kink: true } : n)));
    assert.equal(kinked.cusps.length, 1);
    near(kinked.cusps[0].slopeLeft, -0.5, 1e-12);
    near(kinked.cusps[0].slopeRight, 0.2, 1e-12);
    assert.ok(kinked.cusps[0].turn > 0);
    near(evalTrack(kinked, 20 - 1e-9).d1, -0.5, 1e-6);
    near(evalTrack(kinked, 20 + 1e-9).d1, 0.2, 1e-6);

    const fractured = buildSpline(nodes([0, 34], [20, -10], [40, 34], [60, 20]));
    assert.ok(fractured.cusps.some((c) => c.index === 1 && c.turn > 1.45));
  });

  it("keeps a cornered stone smooth when both secants agree", () => {
    assert.equal(buildSpline(nodes([0, 20], [20, 10, true], [40, 0])).cusps.length, 0);
  });

  it("rejects tracks that are not functions of x", () => {
    assert.throws(() => buildSpline(nodes([0, 0], [10, 1], [10, 2])));
    assert.throws(() => buildSpline(nodes([0, 0])));
  });
});

describe("slipstream clay integral", () => {
  const track = nodes([0, 26], [20, 6], [40, -14], [60, -9], [80, 18]);
  const spline = buildSpline(track);

  it("integrates cubics exactly and agrees with a fine Riemann sum", () => {
    const parabola = buildSpline([0, 5, 12, 20].map((x) => ({ x, y: 0.05 * (x * x - 10 * x) })));
    // Antiderivative 0.05 * (x^3/3 - 5x^2) between the interior stones.
    near(signedArea(parabola, 5, 12), 0.05 * ((12 ** 3 - 5 ** 3) / 3 - 5 * (12 ** 2 - 5 ** 2)), 1e-9);
    let sum = 0;
    const n = 80_000;
    for (let i = 0; i < n; i++) sum += evalTrack(spline, (80 * (i + 0.5)) / n).y * (80 / n);
    near(signedArea(spline), sum, 1e-4);
  });

  it("is additive, orientation-aware, and signed", () => {
    near(signedArea(spline, 0, 33) + signedArea(spline, 33, 80), signedArea(spline), 1e-9);
    near(signedArea(spline, 50, 10), -signedArea(spline, 10, 50), 1e-12);
    assert.ok(signedArea(spline, 0, 15) > 0);
    assert.ok(signedArea(spline, 35, 55) < 0);
  });

  it("conserves clay: raising then lowering a stone returns the silo exactly, and valleys refill it", () => {
    const course = testCourse(track);
    const move = (dy: number) => buildSpline(track.map((n, i) => (i === 2 ? { ...n, y: n.y + dy } : n)));
    const start = clayLeft(course, spline);
    const raised = clayLeft(course, move(5));
    const dug = clayLeft(course, move(-5));
    assert.ok(raised < start && dug > start);
    near(start - raised, dug - start, 1e-12);
    const deep = buildSpline(nodes([0, 5], [40, -20], [80, 0]));
    assert.ok(clayLeft(course, deep) > 1, "a net valley leaves more clay than the opening budget");
  });
});

describe("slipstream physics", () => {
  it("obeys the work-energy balance while sliding", () => {
    const track = nodes([0, 20], [20, 12], [40, 7], [60, 4]);
    const { run, trace } = ride(track);
    assert.equal(run.phase, "finished");
    assert.ok(trace.every((p) => !p.air));
    const gain = (run.v ** 2 - START_SPEED ** 2) / 2;
    const potential = GRAVITY * (track[0].y - run.y);
    // Losses stay below friction at the largest normal force plus drag at top speed.
    const top = Math.max(...trace.map((p) => p.v));
    const bound = (ROLL_FRICTION * GRAVITY * (1 + run.peakG) + AIR_DRAG * top * top) * 70;
    assert.ok(gain < potential, "friction only removes energy");
    assert.ok(potential - gain < bound, `lost ${potential - gain}, bound ${bound}`);
  });

  it("follows a ballistic parabola off a downward corner", () => {
    const track = nodes([0, 30], [20, 28], [40, 30, true], [60, -20], [100, -24]);
    const { trace } = ride(track);
    const air = trace.filter((p) => p.air);
    assert.ok(air.length > 40);
    const a = air[2], b = air[30];
    const dt = b.t - a.t;
    const vy = a.v * Math.sin(a.angle);
    near(b.x, a.x + a.v * Math.cos(a.angle) * dt, 1e-6, "x");
    near(b.y, a.y + vy * dt - 0.5 * GRAVITY * dt * dt, 1e-6, "y");
  });

  it("shears the skis when v^2 * kappa passes the G limit, at the point it happens", () => {
    const { run } = ride(nodes([0, 38], [16, 2], [32, 0], [48, 2]));
    assert.equal(run.crash, "gforce");
    assert.ok(run.g > G_LIMIT);
    const p = evalTrack(run.spline, run.x);
    near(run.g, (run.v ** 2 * signedCurvature(p.d1, p.d2)) / GRAVITY, 1e-9);
  });

  it("rides a gentle corner but shears on a sharp upward cusp at speed", () => {
    const gentle = ride(nodes([0, 30], [30, 12], [60, -4, true], [90, -8]));
    assert.equal(gentle.run.phase, "finished");
    const sharp = ride(nodes([0, 34], [30, 14], [60, -6, true], [90, 10]));
    assert.equal(sharp.run.crash, "cusp");
    near(sharp.run.x, 60, 1e-9);
    assert.ok(sharp.run.g > G_LIMIT);
    assert.equal(cuspLoad(40, -0.6), 0, "downward corners launch instead of slamming");
    assert.ok(cuspLoad(30, 0.4) > cuspLoad(20, 0.4));
  });

  it("breaks on a hard flat landing", () => {
    const { run } = ride(nodes([0, 38], [20, 34, true], [24, -20], [80, -20], [100, -20]));
    assert.equal(run.crash, "landing");
    assert.ok(run.g > G_LIMIT);
  });

  it("stalls when the track climbs above the available energy and emits a stalled crash event", () => {
    const { run } = ride(nodes([0, 10], [30, 6], [60, 30], [90, 8]));
    assert.equal(run.crash, "stalled");
    assert.ok(run.t < 30);
    assert.ok(run.events.some((e) => e.kind === "crash" && e.reason === "stalled"));
  });

  it("scores ring alignment: perfect inside tolerance, plain hit off-angle, miss outside", () => {
    const track = nodes([0, 20], [30, 10], [60, 4]);
    const p = evalTrack(buildSpline(track), 30);
    const angle = Math.atan(p.d1);
    const at = (dy: number, da: number) => ride(track, { rings: [{ x: 30, y: p.y + dy, angle: angle + da }] }).run;
    assert.equal(at(0, 0).rings[0], "perfect");
    assert.equal(at(0, 0.4).rings[0], "hit");
    assert.equal(at(12, 0).rings[0], "missed");
    assert.ok(at(0, 0).t < at(0, 0.4).t && at(0, 0.4).t < at(12, 0).t, "better passes boost harder");
  });

  it("is deterministic and stops stepping once finished", () => {
    const course = canyons()[0];
    const spline = buildSpline(course.reference);
    const a = simulate(course, spline).run, b = simulate(course, spline).run;
    assert.deepEqual([a.t, a.v, a.peakG, a.rings], [b.t, b.v, b.peakG, b.rings]);
    const t = a.t;
    stepRun(a);
    assert.equal(a.t, t);
  });

  it("keeps wreckage finite and above the track", () => {
    const track = nodes([0, 30], [40, 0], [80, 10]);
    const spline = buildSpline(track);
    const run = createRun(testCourse(track), spline);
    Object.assign(run, { x: 30, y: evalTrack(spline, 30).y, vx: 30, vy: -10, angle: -0.3 });
    const debris = createDebris(run, () => 0.5);
    for (let i = 0; i < 600; i++) stepDebris(debris, spline, 1 / 60);
    for (const d of debris) {
      assert.ok(Number.isFinite(d.x) && Number.isFinite(d.y));
      if (d.x > 0 && d.x < 80) assert.ok(d.y >= evalTrack(spline, d.x).y - 0.01);
    }
  });
});

describe("slipstream brachistochrone ghost", () => {
  it("starts and ends on the course and beats the straight ramp", () => {
    for (const c of canyons()) {
      const cy = solveCycloid(c.length, c.startY, c.finishY);
      near(cycloidAt(cy, 0).x, 0, 1e-9);
      near(cycloidAt(cy, cy.time).x, c.length, 1e-6);
      near(cycloidAt(cy, cy.time).y, c.finishY, 1e-6);
      const drop = c.startY - c.finishY;
      const straight = Math.sqrt((2 * (c.length ** 2 + drop ** 2)) / (GRAVITY * drop));
      assert.ok(cy.time < straight, `${c.id}: cycloid ${cy.time} vs straight ${straight}`);
    }
  });

  it("moves at the energy speed sqrt(2 g h) along the curve", () => {
    const cy = solveCycloid(120, 30, 10);
    const h = 1e-5;
    const t = cy.time * 0.4;
    const a = cycloidAt(cy, t - h), b = cycloidAt(cy, t + h);
    near(Math.hypot(b.x - a.x, b.y - a.y) / (2 * h), Math.sqrt(2 * GRAVITY * (30 - cycloidAt(cy, t).y)), 1e-4);
  });
});

describe("slipstream canyons", () => {
  const dates = Array.from({ length: 28 }, (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`);
  const all = [...canyons(), ...dates.map((d) => dailyCanyon(d)), ...[7, 8, 9, 10, 11, 12].map((n) => wildCanyon(n))];

  it("ships six handcrafted canyons in order", () => {
    assert.deepEqual(canyons().map((c) => c.id), ["mesa", "arch", "valley", "drop", "abyss", "spire"]);
  });

  it("can always be cleared with all three medals", () => {
    for (const c of all) {
      const { run } = simulate(c, buildSpline(c.reference));
      assert.deepEqual(awardMedals(c, run), { speed: true, clay: true, chain: true }, c.id);
      assert.ok(scoreRun(c, run) > 0);
    }
  });

  it("opens with a legal but unsolved track inside the draggable range", () => {
    for (const c of all) {
      const spline = buildSpline(c.initial);
      assert.ok(clayLeft(c, spline) >= 0, `${c.id} opens overdrawn`);
      const medals = awardMedals(c, simulate(c, spline).run);
      assert.ok(!(medals.speed && medals.clay && medals.chain), `${c.id} opens solved`);
      const stones = c.initial.length - 2;
      assert.ok(stones >= 4 && stones <= 6);
      assert.ok(c.finishY < c.startY && c.rings.length >= 2);
      for (const n of c.reference) assert.ok(n.y >= HANDLE_MIN_Y && n.y <= HANDLE_MAX_Y);
    }
  });

  it("needs a net valley in Signed Valley and real airtime in Updraft Abyss", () => {
    const valley = canyons()[2];
    assert.ok(valley.parClay > 1);
    const abyss = canyons()[4];
    const { trace } = simulate(abyss, buildSpline(abyss.reference), 1);
    assert.ok(trace.filter((p) => p.air).length / 240 > 1);
  });

  it("enforces >= 6.0 world-unit horizontal clearance between every ring and draggable stone", () => {
    const extended = [...all, ...[13, 14, 15, 16, 17, 18, 19, 20].map((n) => wildCanyon(n))];
    for (const c of extended) {
      const stones = c.reference.slice(1, -1);
      for (const r of c.rings) {
        for (const s of stones) {
          const gap = Math.abs(r.x - s.x);
          assert.ok(gap >= RING_STONE_CLEARANCE, `${c.id}: ring@${r.x} too close to stone@${s.x} (${gap.toFixed(2)} < ${RING_STONE_CLEARANCE})`);
        }
      }
    }
  });

  it("frames start monolith, full sled, and finish spire cleanly on phone (390px) and desktop", () => {
    for (const c of canyons()) {
      const phone = fitView(c, 390, 788, { left: 0, right: 0, top: 58, bottom: 100 });
      const sledW = Math.max(46, 10.5 * phone.scale);
      const sledLeft = phone.ox - sledW * 0.52;
      const monoLeft = phone.ox - (6.8 + 5.1) * phone.scale;
      const spireRight = phone.ox + (c.length + 6.3 + 4.8) * phone.scale;
      assert.ok(sledLeft >= 0, `${c.id} phone sledLeft=${sledLeft.toFixed(1)}`);
      assert.ok(monoLeft >= 0, `${c.id} phone monoLeft=${monoLeft.toFixed(1)}`);
      assert.ok(spireRight <= 390, `${c.id} phone spireRight=${spireRight.toFixed(1)}`);
      // Portrait framing sits higher than naive 50/50 vertical centering to trim wasted upper sky.
      const naiveOy = 58 + (788 - 158) / 2 + ((Math.max(c.startY + 14, 42) - 28) / 2) * phone.scale;
      assert.ok(phone.oy < naiveOy - 40, `${c.id} portrait oy=${phone.oy.toFixed(1)} not raised vs ${naiveOy.toFixed(1)}`);

      const desk = fitView(c, 1440, 844, { left: 84, right: 20, top: 52, bottom: 88 });
      const deskSpireRight = desk.ox + (c.length + 6.3 + 4.8) * desk.scale;
      assert.ok(deskSpireRight <= 1440, `${c.id} desktop spireRight=${deskSpireRight.toFixed(1)}`);
    }
  });

  it("builds the same daily canyon for the same date and a different one the next day", () => {
    assert.deepEqual(dailyCanyon("2027-01-05"), dailyCanyon("2027-01-05"));
    assert.deepEqual(wildCanyon(9), wildCanyon(9));
    const unique = new Set(dates.map((d) => JSON.stringify(dailyCanyon(d).rings)));
    assert.equal(unique.size, dates.length);
  });

  it("treats ghost deltas within 0.005 s as a tie and hides the clay hint once par clay is reached or launched", () => {
    assert.equal(GHOST_TIE_EPSILON, 0.005);
    assert.equal(ghostVerdict(0), "result.ghostTie");
    assert.equal(ghostVerdict(0.0049), "result.ghostTie");
    assert.equal(ghostVerdict(-0.0049), "result.ghostTie");
    assert.equal(ghostVerdict(0.005), "result.ghostWon");
    assert.equal(ghostVerdict(-0.005), "result.ghostLost");
    assert.equal(COPY["result.ghostTie"], "Tied with the golden ghost");

    assert.equal(shouldShowClayHint(true, 0, 0.4, 0.8), true);
    assert.equal(shouldShowClayHint(true, 0, 0.8, 0.8), false);
    assert.equal(shouldShowClayHint(true, 0, 1.2, 0.8), false);
    assert.equal(shouldShowClayHint(true, 1, 0.4, 0.8), false);
    assert.equal(shouldShowClayHint(false, 0, 0.4, 0.8), false);
  });
});
