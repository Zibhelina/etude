// Six handcrafted canyons plus seeded ones. Every ring is placed on the real trajectory of a
// reference track, so a run that earns all three medals is guaranteed to exist.

import { createDailyRng, hashSeed, mulberry32, seededFloat, seededInt, type Rng } from "../shared/daily.ts";
import { awardMedals, clayLeft, simulate } from "./physics.ts";
import { buildSpline, signedArea } from "./spline.ts";
import { G_LIMIT, HANDLE_MAX_Y, HANDLE_MIN_Y, SLUG, type BoostRing, type Course, type TrackNode, type Updraft } from "./types.ts";

interface Blueprint {
  readonly id: string;
  readonly nameIndex: number;
  readonly length: number;
  readonly startY: number;
  readonly finishY: number;
  /** Reference and opening heights of the draggable stones, evenly spaced. */
  readonly reference: readonly number[];
  readonly initial: readonly number[];
  readonly kinks?: readonly number[];
  readonly ringXs: readonly number[];
  readonly slack: number;
  readonly updraft?: Updraft;
}

/** Minimum horizontal separation (world units) between any boost ring and draggable stone handle. */
export const RING_STONE_CLEARANCE = 6;

const round2 = (v: number): number => Math.round(v * 100) / 100;

function hasRingClearance(nodes: readonly TrackNode[], rings: readonly BoostRing[]): boolean {
  const stones = nodes.slice(1, -1);
  return rings.every((r) => stones.every((s) => Math.abs(r.x - s.x) >= RING_STONE_CLEARANCE));
}

function layNodes(b: Blueprint, ys: readonly number[], kinks: readonly number[] = []): TrackNode[] {
  const step = b.length / (ys.length + 1);
  return [
    { x: 0, y: b.startY },
    ...ys.map((y, i): TrackNode => ({ x: round2(step * (i + 1)), y, kink: kinks.includes(i) })),
    { x: b.length, y: b.finishY },
  ];
}

/** Returns null when the reference track cannot clear its own canyon with every medal. */
function forge(b: Blueprint): Course | null {
  const reference = layNodes(b, b.reference, b.kinks);
  const initial = layNodes(b, b.initial);
  const spline = buildSpline(reference);
  const clayBudget = Math.max(500, Math.round(Math.max(signedArea(spline), signedArea(buildSpline(initial))) * b.slack));
  const base: Course = {
    id: b.id, nameIndex: b.nameIndex, length: b.length, startY: b.startY, finishY: b.finishY,
    rings: [], initial, reference, clayBudget, parTime: Infinity, parClay: -Infinity, updraft: b.updraft,
  };

  // Each boost changes everything downstream, so rings are placed one at a time.
  const rings: BoostRing[] = [];
  for (const x of b.ringXs) {
    const { run, trace } = simulate({ ...base, rings }, spline, 1);
    const at = trace.find((p) => p.x >= x);
    if (!at || run.phase !== "finished") return null;
    rings.push({ x: round2(at.x), y: round2(at.y), angle: Math.round(at.angle * 1000) / 1000 });
  }
  if (!hasRingClearance(reference, rings)) return null;
  const { run } = simulate({ ...base, rings }, spline);
  if (run.phase !== "finished") return null;
  const course: Course = {
    ...base, rings,
    parTime: Math.ceil(run.t * 1.05 * 100) / 100,
    parClay: Math.floor((clayLeft(base, spline) - 0.05) * 100) / 100,
  };
  const medals = awardMedals(course, run);
  return medals.speed && medals.clay && medals.chain ? course : null;
}

const BLUEPRINTS: readonly Blueprint[] = [
  { id: "mesa", nameIndex: 0, length: 108, startY: 28, finishY: 12, reference: [10, -2, -4, 2], initial: [25, 22, 18, 15], ringXs: [30, 74], slack: 1.15 },
  { id: "arch", nameIndex: 1, length: 114, startY: 30, finishY: 8, reference: [10, 4, 9, 8], initial: [25, 20, 16, 12], ringXs: [34, 56, 79], slack: 1.12 },
  { id: "valley", nameIndex: 2, length: 120, startY: 26, finishY: 18, reference: [7, -10, -15, -10, 4], initial: [14, 6, 3, 8, 13], ringXs: [30, 50, 90], slack: 1.05 },
  { id: "drop", nameIndex: 3, length: 126, startY: 34, finishY: 6, reference: [14, 13, 10, 3, 0], initial: [28, 23, 18, 14, 10], ringXs: [31, 53, 74, 115], slack: 1.08 },
  { id: "abyss", nameIndex: 4, length: 130, startY: 34, finishY: 14, reference: [8, 3, 11, -14, 8], initial: [28, 24, 20, 18, 16], kinks: [2], ringXs: [32, 75, 97, 119], slack: 1.08, updraft: { from: 68, to: 102, lift: 11 } },
  { id: "spire", nameIndex: 5, length: 136, startY: 36, finishY: 20, reference: [7, -7, -13, -13, -7, 5], initial: [30, 26, 23, 21, 20, 20], ringXs: [11, 48, 87, 126], slack: 1.05 },
];

function mustForge(b: Blueprint): Course {
  const course = forge(b);
  if (!course) throw new Error(`Canyon "${b.id}" is not clearable by its reference track`);
  return course;
}

let handcrafted: readonly Course[] | null = null;

export function canyons(): readonly Course[] {
  handcrafted ??= BLUEPRINTS.map(mustForge);
  return handcrafted;
}

function generate(id: string, rng: Rng): Course {
  for (let attempt = 0; attempt < 400; attempt++) {
    const stones = seededInt(rng, 4, 6);
    const length = 20 * stones + seededInt(rng, 16, 28);
    const startY = seededInt(rng, 26, 36);
    const finishY = seededInt(rng, 4, startY - 8);
    const reference: number[] = [];
    for (let i = 0; i < stones; i++) {
      const u = (i + 1) / (stones + 1);
      const line = startY + (finishY - startY) * u;
      const y = line - Math.sin(Math.PI * u) * seededFloat(rng, 12, 34) + seededFloat(rng, -7, 7);
      reference.push(Math.round(Math.max(HANDLE_MIN_Y + 4, Math.min(HANDLE_MAX_Y - 4, y))));
    }
    const initial = reference.map((_, i) => Math.round(startY + ((finishY - startY) * (i + 1)) / (stones + 1)));
    // Place each ring inside its own bay between stones so handles never sit behind rings.
    const step = length / (stones + 1);
    const count = seededInt(rng, 3, 4);
    const bays = Array.from({ length: stones + 1 }, (_, i) => i);
    for (let i = bays.length - 1; i > 0; i--) {
      const j = seededInt(rng, 0, i);
      [bays[i], bays[j]] = [bays[j], bays[i]];
    }
    const pad = RING_STONE_CLEARANCE + 0.7;
    const ringXs = bays.slice(0, count).sort((a, b) => a - b).map((b) => {
      const lo = b === 0 ? 10 : b * step + pad;
      const hi = b === stones ? length - 9 : (b + 1) * step - pad;
      return round2(lo < hi ? seededFloat(rng, lo, hi) : (b + 0.5) * step);
    });
    const course = forge({ id, nameIndex: -1, length, startY, finishY, reference, initial, ringXs, slack: 1.1 });
    if (!course) continue;
    const { run } = simulate(course, buildSpline(course.reference));
    const steepest = Math.max(...course.rings.map((r) => Math.abs(r.angle)));
    if (run.peakG > 1.2 && run.peakG < G_LIMIT * 0.8 && run.t < 8 && steepest < 1) return course;
  }
  return { ...canyons()[1], id, nameIndex: -1 };
}

export function dailyCanyon(date?: Date | string): Course {
  return generate("daily", createDailyRng(SLUG, date));
}

/** Endless canyons past the handcrafted six. The same number is the same canyon for everyone. */
export function wildCanyon(n: number): Course {
  return generate(`wild-${n}`, mulberry32(hashSeed(`slipstream-wild-v1:${n}`)));
}

export function courseForStage(stage: number): Course {
  const fixed = canyons();
  return fixed[stage] ?? wildCanyon(stage + 1);
}
