// Score settlement, persistent canyon records, resume stage selection, and share-card skyline.

import { loadGameProgress, recordGameRun } from "../shared/scores.ts";
import { canyons } from "./courses.ts";
import { awardMedals, clayLeft, scoreRun } from "./physics.ts";
import { SLUG, type Course, type Medals, type RunState, type TrailPoint } from "./types.ts";

export interface RunResult {
  readonly medals: Medals;
  readonly count: number;
  readonly score: number;
  readonly best: boolean;
  readonly time: number;
  readonly peakG: number;
  readonly streak: number;
  readonly clay: number;
  readonly rows: readonly string[];
}

interface CanyonRecord { readonly score: number; readonly medals: number }

export const gradeFor = (medals: number): string => ["C", "B", "A", "S"][medals] ?? "C";

/** Margin below which the 2-decimal display rounds to 0.00 s, so treat it as a tie with the golden ghost. */
export const GHOST_TIE_EPSILON = 0.005;

export function ghostVerdict(delta: number): "result.ghostTie" | "result.ghostWon" | "result.ghostLost" {
  if (Math.abs(delta) < GHOST_TIE_EPSILON) return "result.ghostTie";
  return delta > 0 ? "result.ghostWon" : "result.ghostLost";
}

/** Shows the clay-carving hint only during the initial sculpt before the player has met the clay target. */
export function shouldShowClayHint(editing: boolean, attempts: number, clay: number, parClay: number): boolean {
  return editing && attempts === 0 && clay < parClay;
}

/** Ten-column speed skyline for the share card. Shows how the run felt, never the track shape. */
export function speedSkyline(course: Course, trail: readonly TrailPoint[], run: RunState | null): string[] {
  const cols = 10;
  const rows = 4;
  const top = trail.reduce((m, p) => Math.max(m, p.v), 1);
  const ringCols = course.rings.map((r) => Math.min(cols - 1, Math.floor((r.x / course.length) * cols)));
  const levels = Array.from({ length: cols }, (_, c) => {
    const v = trail[Math.min(trail.length - 1, Math.floor(((c + 0.5) / cols) * trail.length))]?.v ?? 0;
    return Math.max(1, Math.round((v / top) * rows));
  });
  return Array.from({ length: rows }, (_, r) => levels.map((level, c) => {
    const height = rows - r;
    if (height > level) return "□";
    const ring = ringCols.indexOf(c);
    if (height === level && ring >= 0) return run?.rings[ring] === "perfect" ? "◆" : "▣";
    return "■";
  }).join(""));
}

function readRecords(): Record<string, CanyonRecord> {
  const raw = loadGameProgress(SLUG).meta?.canyons;
  const out: Record<string, CanyonRecord> = {};
  if (typeof raw !== "object" || raw === null) return out;
  for (const [id, value] of Object.entries(raw)) {
    if (typeof value !== "object" || value === null) continue;
    const { score, medals } = value as { score?: unknown; medals?: unknown };
    if (typeof score === "number" && typeof medals === "number") out[id] = { score, medals };
  }
  return out;
}

export function settleRun(
  course: Course,
  run: RunState | null,
  trail: readonly TrailPoint[],
  attempts: number,
  mode: "daily" | "endless",
  dateIso: string,
): RunResult | null {
  if (!run) return null;
  const medals = awardMedals(course, run);
  const count = Number(medals.speed) + Number(medals.clay) + Number(medals.chain);
  const score = scoreRun(course, run);
  const records = readRecords();
  const recordId = mode === "daily" ? `daily-${dateIso}` : course.id;
  const prev = records[recordId];
  // Only today's daily record matters; older ones already live in the shared daily history.
  const kept = Object.fromEntries(Object.entries(records).filter(([id]) => !id.startsWith("daily-") || id === recordId));
  const canyonsMeta = { ...kept, [recordId]: { score: Math.max(score, prev?.score ?? 0), medals: Math.max(count, prev?.medals ?? 0) } };
  recordGameRun(SLUG, {
    score, streak: run.bestChain, mode, grade: gradeFor(count), moves: attempts, durationMs: Math.round(run.t * 1000),
    ...(mode === "daily" ? { dateIso } : {}), metaPatch: { canyons: canyonsMeta },
  });
  return {
    medals, count, score, best: !prev || score > prev.score, time: run.t, peakG: run.peakG, streak: run.bestChain,
    clay: clayLeft(course, run.spline), rows: speedSkyline(course, trail, run),
  };
}

/** First handcrafted canyon without a clear, so returning players resume where they left off. */
export function firstOpenStage(): number {
  const records = readRecords();
  const open = canyons().findIndex((c) => !records[c.id]);
  return open < 0 ? 0 : open;
}
