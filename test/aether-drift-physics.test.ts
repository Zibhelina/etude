// Aether Drift: glider aerodynamics, the analytical wind field, and the geometry of the six courses.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AERO,
  ARCHIPELAGO_WIND,
  CLOUD_LEVEL,
  COLLIDERS,
  COURSES,
  EMPTY_WIND,
  ISLANDS,
  MISS_PENALTY,
  NEUTRAL_INPUT,
  PHYSICS_STEP,
  WORLD_CENTER,
  WORLD_RADIUS,
  autopilot,
  bodyAxes,
  courseById,
  createGlider,
  createRun,
  crossesRing,
  curl,
  divergence,
  dragCoefficient,
  islandCap,
  islandRim,
  liftCoefficient,
  mechanicalEnergy,
  runTime,
  sampleWind,
  starsFor,
  stepGlider,
  stepRun,
  traceStreamline,
  trimAlpha,
  vec,
  wrapAngle,
  type Course,
  type FlightInput,
  type GliderState,
  type RunEvent,
  type StepOptions,
  type Vec3,
  type WindField,
} from "../web/src/pages/games/aether-drift/flight.ts";

const STILL: StepOptions = { field: EMPTY_WIND, terrain: false };
const HIGH = { position: vec(0, 1000, 0), yaw: 0, speed: 28 };
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const speedOf = (g: GliderState) => Math.hypot(g.velocity.x, g.velocity.y, g.velocity.z);
const headingOf = (g: GliderState) => Math.atan2(g.velocity.x, -g.velocity.z);

function fly(g: GliderState, input: Partial<FlightInput>, seconds: number, opts: StepOptions = STILL): GliderState {
  for (let k = 0; k < Math.round(seconds / PHYSICS_STEP); k++) stepGlider(g, { ...NEUTRAL_INPUT, ...input }, PHYSICS_STEP, opts);
  return g;
}

describe("Aether Drift aerodynamics", () => {
  it("lift grows with angle of attack, then collapses past the stall", () => {
    assert.ok(liftCoefficient(0.1) > liftCoefficient(0.02));
    assert.ok(liftCoefficient(AERO.stallAlpha + 0.25) < liftCoefficient(AERO.stallAlpha) * 0.6);
  });

  it("induced drag rises with lift and flutter drag rises with speed", () => {
    assert.ok(dragCoefficient(1.2, 25) > dragCoefficient(0.3, 25));
    assert.ok(dragCoefficient(0.3, 60) > dragCoefficient(0.3, 30));
  });

  it("trim lift balances weight, and needs more angle in a bank", () => {
    const q = (0.5 * AERO.airDensity * AERO.wingArea) / AERO.mass;
    assert.ok(Math.abs(q * 28 * 28 * liftCoefficient(trimAlpha(28)) - AERO.gravity) < 1e-6);
    assert.ok(trimAlpha(28, 0.8) > trimAlpha(28));
  });

  it("body axes are orthonormal and a right bank tilts lift to the right", () => {
    const { nose, up, right } = bodyAxes(0.7, 0.3, 0.5);
    for (const a of [nose, up, right]) assert.ok(Math.abs(dot(a, a) - 1) < 1e-9);
    for (const [a, b] of [[nose, up], [up, right], [right, nose]]) assert.ok(Math.abs(dot(a, b)) < 1e-9);
    assert.ok(bodyAxes(0, 0, 0.5).up.x > 0);
  });

  it("a dive trades height for speed", () => {
    const g = createGlider(HIGH);
    const before = mechanicalEnergy(g);
    fly(g, { pitch: -1 }, 2.5);
    const lostHeight = AERO.gravity * (1000 - g.position.y);
    const gainedSpeed = 0.5 * (speedOf(g) ** 2 - 28 ** 2);
    assert.ok(lostHeight > 0 && gainedSpeed > 0);
    // Drag takes a share; nothing may be created.
    assert.ok(gainedSpeed < lostHeight && gainedSpeed > lostHeight * 0.6, `${gainedSpeed} of ${lostHeight}`);
    assert.ok(mechanicalEnergy(g) < before);
  });

  it("a climb trades speed for height", () => {
    const g = createGlider({ ...HIGH, speed: 42 });
    fly(g, { pitch: 1 }, 1.8);
    const gainedHeight = AERO.gravity * (g.position.y - 1000);
    const lostSpeed = 0.5 * (42 ** 2 - speedOf(g) ** 2);
    assert.ok(gainedHeight > 0 && lostSpeed > 0);
    assert.ok(gainedHeight < lostSpeed, `${gainedHeight} from ${lostSpeed}`);
  });

  it("never gains energy in still air, whatever the pilot does", () => {
    const g = createGlider(HIGH);
    let last = mechanicalEnergy(g);
    for (let k = 0; k < 30 / PHYSICS_STEP; k++) {
      const t = k * PHYSICS_STEP;
      stepGlider(g, { pitch: Math.sin(t * 0.9), bank: Math.sin(t * 0.6), tuck: Math.sin(t * 0.37) > 0.5 }, PHYSICS_STEP, STILL);
      const now = mechanicalEnergy(g);
      assert.ok(now <= last + 0.5, `gained ${now - last} J/kg at ${t.toFixed(2)} s`);
      last = now;
    }
  });

  it("hands off, it settles into a shallow, level-winged glide", () => {
    const g = createGlider(HIGH);
    g.roll = 0.9;
    fly(g, {}, 8);
    assert.ok(Math.abs(g.roll) < 0.01);
    const slope = -g.velocity.y / Math.hypot(g.velocity.x, g.velocity.z);
    assert.ok(slope > 0.01 && slope < 0.2, `slope ${slope}`);
  });

  it("banking curves the heading at close to g tan φ / V", () => {
    const right = fly(createGlider(HIGH), { bank: 1 }, 1);
    const left = fly(createGlider(HIGH), { bank: -1 }, 1);
    assert.ok(headingOf(right) > 0.2 && headingOf(left) < -0.2);
    const h = headingOf(right);
    const expected = (AERO.gravity * Math.tan(right.roll)) / speedOf(right);
    fly(right, { bank: 1 }, 0.5);
    const rate = wrapAngle(headingOf(right) - h) / 0.5;
    assert.ok(rate > expected * 0.7 && rate < expected * 1.4, `${rate} against ${expected}`);
  });

  it("stalls when held nose-up too slowly, then recovers hands off", () => {
    const g = createGlider({ ...HIGH, speed: 20 });
    let worst = 0;
    for (let k = 0; k < 6 / PHYSICS_STEP; k++) {
      stepGlider(g, { pitch: 1, bank: 0, tuck: false }, PHYSICS_STEP, STILL);
      worst = Math.max(worst, g.stall);
    }
    assert.ok(worst > 0.4, `stall ${worst}`);
    fly(g, {}, 6);
    assert.ok(g.stall < 0.05 && g.airspeed > 20 && g.alpha < AERO.stallAlpha);
  });

  it("tucked wings fall faster and a release flares them", () => {
    const open = fly(createGlider(HIGH), { pitch: -0.6 }, 2);
    const tucked = fly(createGlider(HIGH), { pitch: -0.6, tuck: true }, 2);
    assert.ok(speedOf(tucked) > speedOf(open));
    fly(tucked, {}, PHYSICS_STEP);
    assert.ok(tucked.flare > 0);
  });
});

describe("Aether Drift wind field", () => {
  const thermal: WindField = { ...EMPTY_WIND, thermals: [{ x: 0, z: 0, y0: 0, y1: 200, radius: 36, strength: 15 }] };
  const vortex: WindField = { ...EMPTY_WIND, vortices: [{ path: [vec(0, 0, 100), vec(0, 0, -100)], radius: 18, swirl: 8, axial: 17 }] };

  it("a thermal lifts, diverges, and fades with distance", () => {
    const core = vec(0, 90, 0);
    assert.ok(sampleWind(thermal, core).wind.y > 8);
    assert.ok(divergence(thermal, core) > 0);
    assert.ok(sampleWind(thermal, vec(30, 90, 0)).wind.y < sampleWind(thermal, core).wind.y);
    assert.equal(sampleWind(thermal, vec(200, 90, 0)).wind.y, 0);
  });

  it("flying through a thermal adds energy that still air cannot", () => {
    const start = { position: vec(0, 90, 70), yaw: 0, speed: 28 };
    const lifted = fly(createGlider(start), {}, 5, { field: thermal, terrain: false });
    const still = fly(createGlider(start), {}, 5);
    assert.ok(lifted.position.y > still.position.y + 15, `${lifted.position.y} against ${still.position.y}`);
    assert.ok(mechanicalEnergy(lifted) > mechanicalEnergy(still));
  });

  it("a vortex swirls tangentially around its axis", () => {
    const [right, left, top] = [vec(10, 0, 0), vec(-10, 0, 0), vec(0, 10, 0)].map((p) => sampleWind(vortex, p).wind);
    // Tangential: perpendicular to the radius, opposite on opposite sides.
    assert.ok(Math.abs(right.x) < 1e-9 && Math.abs(right.y) > 3);
    assert.ok(right.y * left.y < 0);
    assert.ok(Math.abs(top.y) < 1e-9 && Math.abs(top.x) > 3);
    const w = curl(vortex, vec(0, 0, 0));
    assert.ok(Math.abs(w.z) > 0.5 && Math.abs(w.z) > 10 * Math.hypot(w.x, w.y), JSON.stringify(w));
    assert.ok(Math.abs(curl(thermal, vec(0, 90, 0)).y) < 1e-6);
  });

  it("a vortex slings the glider along its axis and pulls it to the core", () => {
    const start = { position: vec(7, 0, 80), yaw: 0, speed: 26 };
    const slung = fly(createGlider(start), {}, 1.5, { field: vortex, terrain: false });
    const still = fly(createGlider(start), {}, 1.5);
    assert.ok(speedOf(slung) > speedOf(still) + 6);
    const s = sampleWind(vortex, vec(7, 0, 0)).suction;
    assert.ok(s.x < 0);
  });

  it("shear strengthens with height", () => {
    const field: WindField = { ...EMPTY_WIND, shears: [{ x: 0, y: 100, z: 0, radius: 100, height: 40, wind: vec(9, 0, 0) }] };
    assert.ok(sampleWind(field, vec(0, 150, 0)).wind.x > sampleWind(field, vec(0, 60, 0)).wind.x + 4);
  });

  it("mist cuts drag and pushes along the flight path", () => {
    const field: WindField = { ...EMPTY_WIND, mists: [{ x: 0, y: 1000, z: -40, radius: 40 }] };
    assert.ok(speedOf(fly(createGlider(HIGH), {}, 2, { field, terrain: false })) > speedOf(fly(createGlider(HIGH), {}, 2)) + 3);
  });

  it("streamlines follow the local wind", () => {
    const line = traceStreamline(ARCHIPELAGO_WIND, vec(-60, 165, -380), 40, 3);
    assert.equal(line.length, 41);
    for (let k = 1; k < line.length; k++) {
      const step = vec(line[k].x - line[k - 1].x, line[k].y - line[k - 1].y, line[k].z - line[k - 1].z);
      const wind = sampleWind(ARCHIPELAGO_WIND, line[k - 1]).wind;
      assert.ok(dot(step, wind) / (Math.hypot(step.x, step.y, step.z) * Math.hypot(wind.x, wind.y, wind.z)) > 0.9);
    }
  });
});

describe("Aether Drift world", () => {
  it("cushions a dive into an island instead of ending the flight", () => {
    const i = ISLANDS[1];
    const g = createGlider({ position: vec(i.x - 30, i.y + 60, i.z + 30), yaw: 0.8, speed: 30 });
    for (let k = 0; k < 6 / PHYSICS_STEP; k++) {
      stepGlider(g, { pitch: -1, bank: 0, tuck: true }, PHYSICS_STEP);
      const [dx, dz] = [g.position.x - i.x, g.position.z - i.z];
      if (Math.hypot(dx, dz) < islandRim(i, Math.atan2(dz, dx)) * 0.9) {
        assert.ok(g.position.y > i.y + islandCap(i, g.position.x, g.position.z), "sank into the meadow");
      }
    }
    assert.ok(Object.values(g.position).every(Number.isFinite) && speedOf(g) > 5);
  });

  it("the cloud sea throws a sinking glider back up, and the edge turns it home", () => {
    const low = createGlider({ position: vec(-100, CLOUD_LEVEL + 40, 420), yaw: 0, speed: 12 });
    fly(low, { pitch: -1 }, 1, { field: ARCHIPELAGO_WIND, terrain: true });
    let top = -Infinity;
    for (let k = 0; k < 6 / PHYSICS_STEP; k++) {
      stepGlider(low, NEUTRAL_INPUT, PHYSICS_STEP);
      top = Math.max(top, low.position.y);
      assert.ok(low.position.y > CLOUD_LEVEL - 20);
    }
    assert.ok(top > CLOUD_LEVEL + 60, `rose to ${top}`);

    const away = createGlider({ position: vec(WORLD_CENTER.x + WORLD_RADIUS, 160, WORLD_CENTER.z), yaw: Math.PI / 2, speed: 40 });
    fly(away, {}, 20, { field: ARCHIPELAGO_WIND, terrain: true });
    assert.ok(Math.hypot(away.position.x - WORLD_CENTER.x, away.position.z - WORLD_CENTER.z) < WORLD_RADIUS + 200);
  });
});

/** Shortest distance from a point to the stonework. */
function stoneClearance(p: Vec3): number {
  return Math.min(
    ...COLLIDERS.map((c) => {
      const ab = vec(c.b.x - c.a.x, c.b.y - c.a.y, c.b.z - c.a.z);
      const ap = vec(p.x - c.a.x, p.y - c.a.y, p.z - c.a.z);
      const s = Math.min(1, Math.max(0, dot(ap, ab) / (dot(ab, ab) || 1)));
      return Math.hypot(ap.x - ab.x * s, ap.y - ab.y * s, ap.z - ab.z * s) - c.radius;
    }),
  );
}

function demo(course: Course): { run: ReturnType<typeof createRun>; bumps: number } {
  const run = createRun(course);
  let bumps = 0;
  while (!run.finished && run.clock < 240) {
    const events: RunEvent[] = [];
    stepRun(run, autopilot(run), PHYSICS_STEP, events);
    bumps += events.filter((e) => e.type === "bump").length;
  }
  return { run, bumps };
}

describe("Aether Drift courses", () => {
  it("has six distinct courses", () => {
    assert.deepEqual(COURSES.map((c) => c.id), ["crossing", "millstone", "spiral", "canyon", "gale", "grand"]);
  });

  for (const course of COURSES) {
    describe(course.id, () => {
      it("starts in clear air facing the first ring", () => {
        const { position, yaw, speed } = course.start;
        assert.ok([position.x, position.y, position.z, yaw, speed].every(Number.isFinite));
        assert.ok(speed > 20 && stoneClearance(position) > 5);
        const first = course.rings[0].center;
        assert.ok(Math.abs(wrapAngle(Math.atan2(first.x - position.x, position.z - first.z) - yaw)) < 0.01);
      });

      it("has finite, reachable rings clear of rock and stone", () => {
        assert.ok(course.rings.length >= 6);
        course.rings.forEach((r, k) => {
          const { center: c, normal: n } = r;
          assert.ok([c.x, c.y, c.z, n.x, n.y, n.z, r.radius].every(Number.isFinite));
          assert.ok(Math.abs(Math.hypot(n.x, n.y, n.z) - 1) < 1e-9);
          assert.ok(r.radius >= 10, "generous opening");
          assert.ok(Math.hypot(c.x - WORLD_CENTER.x, c.z - WORLD_CENTER.z) < WORLD_RADIUS);
          assert.ok(stoneClearance(c) > 5, `ring ${k} is ${stoneClearance(c).toFixed(1)} m from stone`);
          for (const i of ISLANDS) {
            const [dx, dz] = [c.x - i.x, c.z - i.z];
            const inside = Math.hypot(dx, dz) < islandRim(i, Math.atan2(dz, dx));
            if (inside && c.y > i.y - i.depth) assert.ok(c.y - r.radius > i.y + islandCap(i, c.x, c.z), `ring ${k} cuts into ${i.id}`);
          }
          const from = k ? course.rings[k - 1].center : course.start.position;
          const gap = Math.hypot(c.x - from.x, c.y - from.y, c.z - from.z);
          assert.ok(gap > 45 && gap < 190, `ring ${k} gap ${gap.toFixed(0)}`);
        });
      });

      it("can be flown clean, inside the three-star time, without touching anything", () => {
        const { run, bumps } = demo(course);
        assert.ok(run.finished, `stuck before ring ${run.next}`);
        assert.equal(run.missed, 0);
        assert.equal(run.combo, course.rings.length);
        assert.equal(bumps, 0);
        assert.equal(starsFor(course, runTime(run)), 3, `took ${runTime(run).toFixed(1)} s`);
      });

      it("orders its star times", () => {
        const [one, two, three] = course.stars;
        assert.ok(one > two && two > three && three > 0);
        assert.equal(starsFor(course, one + 1), 0);
      });
    });
  }
});

describe("Aether Drift ring rules", () => {
  const ring = { center: vec(0, 0, 0), normal: vec(0, 0, -1), radius: 10 };

  it("counts a pass in the right direction only, with a little grace", () => {
    assert.ok(crossesRing(ring, vec(0, 0, 1), vec(0, 0, -1)));
    assert.ok(crossesRing(ring, vec(11.5, 0, 1), vec(11.5, 0, -1)));
    assert.ok(!crossesRing(ring, vec(0, 0, -1), vec(0, 0, 1)));
    assert.ok(!crossesRing(ring, vec(20, 0, 1), vec(20, 0, -1)));
    assert.ok(!crossesRing(ring, vec(0, 0, 3), vec(0, 0, 1)));
  });

  const beside = (offset: number) => {
    const run = createRun(courseById("crossing"));
    const { center: c, normal: n } = run.course!.rings[0];
    const side = Math.hypot(n.x, n.z);
    const at = vec(c.x - n.x + (-n.z / side) * offset, c.y - n.y, c.z - n.z + (n.x / side) * offset);
    run.glider = createGlider({ position: at, yaw: Math.atan2(n.x, -n.z), speed: 30 });
    const events: RunEvent[] = [];
    for (let k = 0; k < 12; k++) stepRun(run, NEUTRAL_INPUT, PHYSICS_STEP, events);
    return { run, events };
  };

  it("threading a ring builds the combo and surges", () => {
    const { run, events } = beside(0);
    assert.deepEqual(events, [{ type: "ring", index: 0, combo: 1, missed: 0 }]);
    assert.ok(speedOf(run.glider) > 33);
  });

  it("flying past a ring costs time, not the run", () => {
    const { run, events } = beside(25);
    assert.deepEqual(events, [{ type: "miss", index: 0 }]);
    assert.equal(run.next, 1);
    assert.ok(Math.abs(runTime(run) - run.clock - MISS_PENALTY) < 1e-9);
  });

  it("free flight has no rings, clock or finish", () => {
    const run = createRun(null);
    const events: RunEvent[] = [];
    for (let k = 0; k < 5 / PHYSICS_STEP; k++) stepRun(run, NEUTRAL_INPUT, PHYSICS_STEP, events);
    assert.equal(run.finished, false);
    assert.ok(events.every((e) => e.type === "bump"));
  });
});
