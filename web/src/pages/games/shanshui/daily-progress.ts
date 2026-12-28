// The daily path as the interface sees it: saved study data read back safely, today's strip of steps, and a run in progress.
// Pure functions. srs.ts decides what to study and when it comes back.

import { parseDateIso } from "../shared/daily.ts";
import { entryById } from "./engine.ts";
import type { GameMode } from "./modes.ts";
import {
  DIFFICULTY_TUNING, advanceDailyProgress, dailyStatsFor,
  type DailyPlan, type DailyStats, type DailyStep, type DifficultyTier, type ReviewGrade, type SkillCard, type SkillKey, type SrsBank,
} from "./srs.ts";
import type { ShanshuiProgress } from "./types.ts";

// == Saved data ==

/** In the order a plan teaches them, with the memory each one trains. */
const PATH: readonly (readonly [GameMode, SkillKey])[] = [
  ["journey", "learn"], ["lanterns", "read"], ["listen", "listen"], ["demons", "demons"],
];
const LONGEST_INTERVAL = 30;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
const isDate = (value: unknown): value is string => typeof value === "string" && parseDateIso(value) !== null && value === value.trim();
const countOf = (value: unknown): number => (isCount(value) ? value : 0);

function readCard(value: unknown): SkillCard | null {
  if (!isRecord(value) || !isDate(value.dueIso) || !isDate(value.lastIso)) return null;
  const { reps, lapses, intervalDays, dueIso, lastIso } = value;
  if (!isCount(reps) || !isCount(lapses) || !isCount(intervalDays)) return null;
  return { reps, lapses, intervalDays: Math.min(LONGEST_INTERVAL, Math.max(1, intervalDays)), dueIso, lastIso };
}

function readBank(value: unknown): SrsBank {
  const bank: SrsBank = {};
  if (!isRecord(value)) return bank;
  for (const [id, cards] of Object.entries(value)) {
    if (!entryById(id) || !isRecord(cards)) continue;
    const kept: SrsBank[string] = {};
    for (const [, skill] of PATH) {
      const card = readCard(cards[skill]);
      if (card) kept[skill] = card;
    }
    if (Object.keys(kept).length > 0) bank[id] = kept;
  }
  return bank;
}

function readStats(value: unknown): DailyStats | undefined {
  if (!isRecord(value) || !isDate(value.dateIso)) return undefined;
  return {
    dateIso: value.dateIso,
    newLearnedToday: countOf(value.newLearnedToday),
    stepsDoneToday: countOf(value.stepsDoneToday),
    completedDay: value.completedDay === true,
    streak: countOf(value.streak),
    lastCompletedIso: isDate(value.lastCompletedIso) ? value.lastCompletedIso : "",
  };
}

export const isTier = (value: unknown): value is DifficultyTier => typeof value === "string" && Object.hasOwn(DIFFICULTY_TUNING, value);

/** Keeps what is sound of the study fields. Saves from before the daily path have none of them. */
export function readStudy(saved: object): Pick<ShanshuiProgress, "srs" | "daily" | "difficulty" | "runs"> {
  const raw: Record<string, unknown> = { ...saved };
  const played = isRecord(raw.runs) ? raw.runs : {};
  return {
    srs: readBank(raw.srs),
    daily: readStats(raw.daily),
    difficulty: isTier(raw.difficulty) ? raw.difficulty : undefined,
    runs: Object.fromEntries(PATH.map(([mode]) => [mode, countOf(played[mode])])),
  };
}

// == A run of today's plan ==

export interface DailyRun {
  readonly plan: DailyPlan;
  readonly stepIndex: number;
  /** Worst grade of each character asked in this step, failed attempts included. */
  readonly grades: Readonly<Record<string, ReviewGrade>>;
  /** The step is finished and saved. */
  readonly settled: boolean;
}

const SEVERITY: Readonly<Record<ReviewGrade, number>> = { clean: 0, slip: 1, miss: 2 };

export const beginRun = (plan: DailyPlan): DailyRun => ({ plan, stepIndex: 0, grades: {}, settled: false });
export const stepOf = (run: DailyRun): DailyStep => run.plan.steps[run.stepIndex];
export const nextStepOf = (run: DailyRun): DailyStep | undefined => run.plan.steps[run.stepIndex + 1];

export function gradeRun(run: DailyRun, entryId: string, grade: ReviewGrade): DailyRun {
  const known = run.grades[entryId];
  if (known && SEVERITY[known] >= SEVERITY[grade]) return run;
  return { ...run, grades: { ...run.grades, [entryId]: grade } };
}

/** The next step, or the same run on its last one. */
export const advanceRun = (run: DailyRun): DailyRun =>
  nextStepOf(run) ? { ...run, stepIndex: run.stepIndex + 1, grades: {}, settled: false } : run;

/** Slows down the step in play. The rest of the plan keeps its pace. */
export const easeRun = (run: DailyRun): DailyRun => ({
  ...run,
  plan: { ...run.plan, steps: run.plan.steps.map((step, k) => (k === run.stepIndex ? { ...step, difficulty: "calm" } : step)) },
});

/** What finishing the current step changes in the save. The plan's own date counts, even past midnight. */
export function settleStep(progress: ShanshuiProgress, run: DailyRun): Partial<ShanshuiProgress> {
  const results = Object.entries(run.grades).map(([entryId, grade]) => ({ entryId, grade }));
  return advanceDailyProgress(progress, stepOf(run), results, !nextStepOf(run), run.plan.dateIso);
}

/** Banks a character of a lesson as soon as it is learned, so leaving halfway neither loses it nor unlocks extra ones today. */
export function bankLearned(progress: ShanshuiProgress, run: DailyRun, entryId: string, grade: ReviewGrade): Partial<ShanshuiProgress> {
  const { srs, daily } = advanceDailyProgress(progress, stepOf(run), [{ entryId, grade }], false, run.plan.dateIso);
  return { srs, daily: daily && { ...daily, stepsDoneToday: daily.stepsDoneToday - 1 } };
}

// == What to show ==

export interface PathStop {
  readonly mode: GameMode;
  /** Characters to learn or items to finish. Zero once done. */
  readonly count: number;
  readonly state: "done" | "current" | "ahead";
}

/** Characters of `skill` reviewed on `todayIso`. Only the daily path writes reviews. */
const reviewedOn = (progress: ShanshuiProgress, skill: SkillKey, todayIso: string): number =>
  Object.values(progress.srs ?? {}).filter((cards) => cards[skill]?.lastIso === todayIso).length;

/** Today's whole path. A plan only holds what is left, so the steps finished earlier come back from memory. */
export function pathStops(progress: ShanshuiProgress, plan: DailyPlan, run: DailyRun | null): PathStop[] {
  const steps = run?.plan.steps ?? (plan.alreadyCompletedToday ? [] : plan.steps);
  const at = run ? run.stepIndex + (run.settled ? 1 : 0) : 0;
  return PATH.flatMap(([mode, skill]): PathStop[] => {
    const k = steps.findIndex((s) => s.mode === mode);
    if (k < 0) return reviewedOn(progress, skill, plan.dateIso) > 0 ? [{ mode, count: 0, state: "done" }] : [];
    if (k < at) return [{ mode, count: 0, state: "done" }];
    return [{ mode, count: steps[k].targetCount, state: k === at ? "current" : "ahead" }];
  });
}

export interface DailyView {
  readonly stops: readonly PathStop[];
  readonly complete: boolean;
  /** Something of today's plan is already done. */
  readonly started: boolean;
  readonly streak: number;
}

export function dailyView(progress: ShanshuiProgress, plan: DailyPlan, run: DailyRun | null): DailyView {
  const { streak, stepsDoneToday, newLearnedToday } = dailyStatsFor(progress, plan.dateIso);
  return {
    stops: pathStops(progress, plan, run), complete: plan.alreadyCompletedToday && !run, started: stepsDoneToday + newLearnedToday > 0, streak,
  };
}

/** Practice reviews of the day, over reading, listening and sealing. */
export const reviewsOn = (progress: ShanshuiProgress, todayIso: string): number =>
  PATH.filter(([, skill]) => skill !== "learn").reduce((sum, [, skill]) => sum + reviewedOn(progress, skill, todayIso), 0);
