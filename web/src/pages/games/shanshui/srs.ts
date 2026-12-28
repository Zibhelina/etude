// Shanshui's study planner: the three difficulty tiers, spaced repetition per character and skill, and the daily path.
// Pure functions over saved progress. Dates are local `YYYY-MM-DD` strings supplied by the caller.

import { parseDateIso } from "../shared/daily.ts";
import { CURRICULUM, entryById } from "./engine.ts";
import type { GameMode } from "./modes.ts";
import type { HanziEntry, ShanshuiProgress } from "./types.ts";

// == Difficulty ==

export type DifficultyTier = "calm" | "steady" | "storm";

export interface DifficultyTuning {
  readonly hearts: number;
  readonly strictStrokes: boolean;
  readonly demons: {
    readonly maxActive: number;
    /** Progress per second of an imp carrying a five-stroke character. */
    readonly baseSpeed: number;
    readonly spawnGap: number;
    /** Share of the regular demons that are elites, rounded up so a run's length never depends on luck. */
    readonly eliteChance: number;
    readonly showPinyin: boolean;
    readonly showMeaning: boolean;
    readonly bossSeals: number;
  };
  readonly listen: {
    readonly patienceSeconds: number;
    readonly showMeaning: boolean;
    readonly wordsPerLetter: number;
  };
  readonly lanterns: {
    readonly maxActive: number;
    /** Height per second. */
    readonly baseSpeed: number;
    readonly spawnGap: number;
    readonly showMeaning: boolean;
  };
}

export const DIFFICULTY_TUNING: Readonly<Record<DifficultyTier, DifficultyTuning>> = {
  calm: {
    hearts: 4,
    strictStrokes: false,
    demons: { maxActive: 2, baseSpeed: 0.036, spawnGap: 4.8, eliteChance: 0, showPinyin: true, showMeaning: true, bossSeals: 3 },
    listen: { patienceSeconds: 32, showMeaning: true, wordsPerLetter: 3 },
    lanterns: { maxActive: 2, baseSpeed: 0.04, spawnGap: 4.4, showMeaning: true },
  },
  steady: {
    hearts: 3,
    strictStrokes: false,
    demons: { maxActive: 3, baseSpeed: 0.054, spawnGap: 3.4, eliteChance: 0.16, showPinyin: true, showMeaning: true, bossSeals: 4 },
    listen: { patienceSeconds: 22, showMeaning: true, wordsPerLetter: 3 },
    lanterns: { maxActive: 3, baseSpeed: 0.06, spawnGap: 3.1, showMeaning: true },
  },
  storm: {
    hearts: 3,
    strictStrokes: true,
    demons: { maxActive: 3, baseSpeed: 0.08, spawnGap: 2.3, eliteChance: 0.35, showPinyin: false, showMeaning: true, bossSeals: 4 },
    listen: { patienceSeconds: 14, showMeaning: false, wordsPerLetter: 3 },
    lanterns: { maxActive: 4, baseSpeed: 0.088, spawnGap: 2.1, showMeaning: false },
  },
};

const STEADY_MASTERED = 12;
const STORM_MASTERED = 36;
/** Finished steps in a mode before it leaves the calm tier. */
const CALM_RUNS = 2;
/** Highest share of lapsed reviews that still counts as a low lapse rate. */
const LOW_LAPSE_RATE = 0.15;

/** A tier the player chose always wins. Otherwise it follows what they have mastered and played. */
export function recommendedDifficulty(progress: ShanshuiProgress, mode: GameMode): DifficultyTier {
  const chosen = progress.difficulty;
  if (chosen && Object.hasOwn(DIFFICULTY_TUNING, chosen)) return chosen;

  const mastered = CURRICULUM.filter((e) => isMastered(progress, e.id)).length;
  if (mastered < STEADY_MASTERED || (progress.runs?.[mode] ?? 0) < CALM_RUNS) return "calm";
  if (mastered < STORM_MASTERED) return "steady";

  let reps = 0;
  let lapses = 0;
  for (const cards of Object.values(progress.srs ?? {})) {
    reps += cards[SKILL_OF[mode]]?.reps ?? 0;
    lapses += cards[SKILL_OF[mode]]?.lapses ?? 0;
  }
  return reps > 0 && lapses / (reps + lapses) <= LOW_LAPSE_RATE ? "storm" : "steady";
}

// == Memory ==

export type SkillKey = "learn" | "read" | "listen" | "demons";
export type ReviewGrade = "clean" | "slip" | "miss";

export interface SkillCard {
  reps: number;
  lapses: number;
  intervalDays: number;
  dueIso: string;
  lastIso: string;
}

/** Keyed by `HanziEntry.id`. */
export type SrsBank = Record<string, Partial<Record<SkillKey, SkillCard>>>;

const SKILL_OF: Readonly<Record<GameMode, SkillKey>> = {
  journey: "learn", lanterns: "read", listen: "listen", demons: "demons",
};
const MAX_INTERVAL_DAYS = 30;

/** Calendar arithmetic in UTC, so daylight saving never skips or repeats a day. */
export function addDaysIso(dateIso: string, days: number): string {
  const date = parseDateIso(dateIso);
  if (!date) throw new RangeError(`Invalid date: ${dateIso}`);
  return new Date(Date.UTC(date.year, date.month - 1, date.day + days)).toISOString().slice(0, 10);
}

function gradeCard(prev: SkillCard | undefined, grade: ReviewGrade, todayIso: string): SkillCard {
  const { reps, lapses, intervalDays } = prev ?? { reps: 0, lapses: 0, intervalDays: 0 };
  if (grade === "miss") return { reps, lapses: lapses + 1, intervalDays: 1, dueIso: todayIso, lastIso: todayIso };
  let next = 1;
  if (grade === "slip") next = Math.max(1, Math.round(intervalDays * 0.8));
  else if (reps > 0) next = Math.min(MAX_INTERVAL_DAYS, Math.max(2, Math.round(intervalDays * 2.2)));
  return { reps: reps + 1, lapses, intervalDays: next, dueIso: addDaysIso(todayIso, next), lastIso: todayIso };
}

/** Returns a new bank. A miss leaves the card due today. */
export function recordSkillReview(
  bank: SrsBank, entryId: string, skill: SkillKey, grade: ReviewGrade, todayIso: string,
): SrsBank {
  const cards = bank[entryId];
  return { ...bank, [entryId]: { ...cards, [skill]: gradeCard(cards?.[skill], grade, todayIso) } };
}

// == Daily path ==

export interface DailyStats {
  dateIso: string;
  newLearnedToday: number;
  stepsDoneToday: number;
  completedDay: boolean;
  /** Days in a row with a finished plan. */
  streak: number;
  lastCompletedIso: string;
}

export interface DailyStep {
  readonly id: string;
  readonly mode: GameMode;
  readonly entryIds: readonly string[];
  readonly difficulty: DifficultyTier;
  readonly reasonEn: string;
  readonly reasonPt: string;
  readonly targetCount: number;
  readonly isNewLesson?: boolean;
}

export interface DailyPlan {
  readonly dateIso: string;
  readonly steps: readonly DailyStep[];
  readonly newCount: number;
  /** Characters met on an earlier day or lesson that come back in this plan. */
  readonly reviewCount: number;
  readonly alreadyCompletedToday: boolean;
  readonly bonusMode: boolean;
}

export interface ReviewResult {
  readonly entryId: string;
  readonly grade: ReviewGrade;
}

export const DAILY_NEW_LIMIT = 4;
const READ_LIMIT = 8;
const LISTEN_LIMIT = 6;
const DEMON_LIMIT = 6;
const BONUS_LIMIT = 6;
const LETTER_WORDS = 3;
/** Practice places kept for characters a skill has not met, so a review backlog cannot shut them out. */
const FRESH_PLACES = 3;

const isMastered = (progress: ShanshuiProgress, id: string): boolean => (progress.mastery[id]?.mastered ?? 0) > 0;
const isLearned = (progress: ShanshuiProgress, id: string): boolean =>
  isMastered(progress, id) || (progress.srs?.[id]?.learn?.reps ?? 0) > 0;
const isDue = (card: SkillCard | undefined, todayIso: string): boolean => !card || card.dueIso <= todayIso;
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const idsOf = (entries: readonly HanziEntry[]): string[] => entries.map((e) => e.id);

/** Today's counters. A new day starts from zero, and a missed day ends the streak. */
export function dailyStatsFor(progress: ShanshuiProgress, todayIso: string): DailyStats {
  const saved = progress.daily;
  if (saved?.dateIso === todayIso) return saved;
  const lastCompletedIso = saved?.lastCompletedIso ?? "";
  return {
    dateIso: todayIso, newLearnedToday: 0, stepsDoneToday: 0, completedDay: false,
    streak: saved && lastCompletedIso >= addDaysIso(todayIso, -1) ? saved.streak : 0,
    lastCompletedIso,
  };
}

/** Longest overdue first, then most lapsed. Characters the skill has not met follow in curriculum order. */
function pickDue(
  progress: ShanshuiProgress, pool: readonly HanziEntry[], skill: SkillKey, todayIso: string, limit: number, freshPlaces = 0,
): HanziEntry[] {
  const reviews: { entry: HanziEntry; card: SkillCard }[] = [];
  const fresh: HanziEntry[] = [];
  for (const entry of pool) {
    const card = progress.srs?.[entry.id]?.[skill];
    if (!card) fresh.push(entry);
    else if (isDue(card, todayIso)) reviews.push({ entry, card });
  }
  reviews.sort((a, b) => compare(a.card.dueIso, b.card.dueIso) || b.card.lapses - a.card.lapses);
  const kept = reviews.slice(0, limit - Math.min(freshPlaces, fresh.length)).map((r) => r.entry);
  return [...kept, ...fresh].slice(0, limit);
}

/** Most lapsed first across every skill, then the longest unseen. */
function weakest(progress: ShanshuiProgress, pool: readonly HanziEntry[]): HanziEntry[] {
  const ranked = pool.map((entry) => {
    const cards = Object.values(progress.srs?.[entry.id] ?? {});
    return {
      entry,
      lapses: cards.reduce((sum, card) => sum + card.lapses, 0),
      lastIso: cards.reduce((last, card) => (card.lastIso > last ? card.lastIso : last), ""),
    };
  });
  return ranked.sort((a, b) => b.lapses - a.lapses || compare(a.lastIso, b.lastIso)).map((r) => r.entry);
}

const lanternTarget = (count: number): number => Math.min(8, Math.max(4, count * 2));
const demonTarget = (count: number): number => Math.min(8, Math.max(4, count + 2));

export function buildDailyPlan(
  progress: ShanshuiProgress, todayIso: string, overrideDifficulty?: DifficultyTier,
): DailyPlan {
  const step = (mode: GameMode, entries: readonly HanziEntry[], targetCount: number, reasonEn: string, reasonPt: string): DailyStep => ({
    id: `${todayIso}-${mode}`, mode, entryIds: idsOf(entries), targetCount, reasonEn, reasonPt,
    difficulty: overrideDifficulty ?? recommendedDifficulty(progress, mode),
  });

  const learned = CURRICULUM.filter((e) => isLearned(progress, e.id));
  const daily = dailyStatsFor(progress, todayIso);
  const steps: DailyStep[] = [];
  let fresh: HanziEntry[] = [];

  if (!daily.completedDay) {
    const remainingNew = Math.max(0, DAILY_NEW_LIMIT - daily.newLearnedToday);
    fresh = CURRICULUM.filter((e) => !isLearned(progress, e.id)).slice(0, remainingNew);
    if (fresh.length > 0) {
      const n = fresh.length;
      steps.push({
        ...step("journey", fresh, n,
          n === 1 ? "Learn 1 new character in the valley" : `Learn ${n} new characters in the valley`,
          n === 1 ? "Aprenda 1 novo caractere no vale" : `Aprenda ${n} novos caracteres no vale`),
        isNewLesson: true,
      });
    }

    // Practice only ever asks for characters already learned or taught by the lesson above.
    const pool = [...learned, ...fresh];

    const read = pickDue(progress, pool, "read", todayIso, READ_LIMIT);
    if (read.length >= 2) {
      steps.push(step("lanterns", read, lanternTarget(read.length),
        `Read ${read.length} characters on rising festival lanterns`,
        `Leia ${read.length} caracteres nas lanternas do festival`));
    }

    const heard = pickDue(progress, pool, "listen", todayIso, LISTEN_LIMIT, FRESH_PLACES);
    if (heard.length > 0 && pool.length >= LETTER_WORDS) {
      // A letter needs three different words, so a short list borrows the weakest characters.
      const borrowed = weakest(progress, pool.filter((e) => !heard.includes(e)));
      const words = [...heard, ...borrowed.slice(0, Math.max(0, LETTER_WORDS - heard.length))];
      const target = Math.ceil(words.length / LETTER_WORDS) * LETTER_WORDS;
      steps.push(step("listen", words, target,
        `Write ${target} spoken words from listening`, `Escreva ${target} palavras faladas pela escuta`));
    }

    const sealed = pickDue(progress, pool, "demons", todayIso, DEMON_LIMIT, FRESH_PLACES);
    if (sealed.length > 0) {
      steps.push(step("demons", sealed, demonTarget(sealed.length),
        "Seal advancing ink-demons to lock in today's Hanzi", "Sele demônios de tinta para fixar os Hanzi de hoje"));
    }
  }

  const bonusMode = steps.length === 0;
  if (bonusMode) {
    const old = weakest(progress, learned).slice(0, BONUS_LIMIT);
    if (old.length > 0) {
      const bonus = [
        step("lanterns", old, lanternTarget(old.length),
          "Bonus: read your weakest characters again", "Bônus: releia seus caracteres mais fracos"),
        step("demons", old, demonTarget(old.length),
          "Bonus: seal your weakest characters again", "Bônus: sele de novo seus caracteres mais fracos"),
      ];
      steps.push(...bonus.map((s) => ({ ...s, id: `${todayIso}-bonus-${s.mode}` })));
    }
  }

  const freshIds = new Set(idsOf(fresh));
  const reviewed = new Set(steps.flatMap((s) => s.entryIds).filter((id) => !freshIds.has(id)));
  return {
    dateIso: todayIso, steps, newCount: fresh.length, reviewCount: reviewed.size,
    alreadyCompletedToday: bonusMode, bonusMode,
  };
}

const SEVERITY: Readonly<Record<ReviewGrade, number>> = { clean: 0, slip: 1, miss: 2 };

/**
 * Records a finished step. A character asked several times counts once, by its worst grade.
 * Practice ahead of schedule only counts when it is missed, so bonus rounds cannot stretch the intervals.
 */
export function advanceDailyProgress(
  progress: ShanshuiProgress, step: DailyStep, results: readonly ReviewResult[], isFinalStep: boolean, todayIso: string,
): Partial<ShanshuiProgress> {
  const worst = new Map<string, ReviewGrade>();
  for (const { entryId, grade } of results) {
    const known = worst.get(entryId);
    if (entryById(entryId) && (!known || SEVERITY[grade] > SEVERITY[known])) worst.set(entryId, grade);
  }

  const skill = SKILL_OF[step.mode];
  let srs = progress.srs ?? {};
  let learnedNow = 0;
  for (const [id, grade] of worst) {
    const card = srs[id]?.[skill];
    if (grade !== "miss" && !isDue(card, todayIso)) continue;
    if (step.isNewLesson && grade !== "miss" && !card?.reps) learnedNow++;
    srs = recordSkillReview(srs, id, skill, grade, todayIso);
  }

  const before = dailyStatsFor(progress, todayIso);
  const completesDay = isFinalStep && !before.completedDay;
  // Travelling west can replay a date that already counted.
  const counted = before.lastCompletedIso >= todayIso;
  const daily: DailyStats = {
    ...before,
    newLearnedToday: before.newLearnedToday + learnedNow,
    stepsDoneToday: before.stepsDoneToday + 1,
    completedDay: before.completedDay || isFinalStep,
    streak: completesDay && !counted ? before.streak + 1 : before.streak,
    lastCompletedIso: completesDay && !counted ? todayIso : before.lastCompletedIso,
  };
  return { srs, daily, runs: { ...progress.runs, [step.mode]: (progress.runs?.[step.mode] ?? 0) + 1 } };
}
