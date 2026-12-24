// FSRS-6 scheduling with per-deck presets, exam deadlines and replayable history.
import { fsrs, generatorParameters, StrategyMode, type AbstractScheduler, type Card as FsrsCard, type Grade as FsrsGrade, type FSRS } from "ts-fsrs";
import { DEFAULT_PRESET, type CardRow, type PresetConfig, type Rating } from "./model.ts";

/** A card's identity: its sync key, or the [item, face] pair a sync key is made from (the same text as SQLite's json_array). */
export function cardKey(row: { item_id: string; face: string; sync_id?: string | null }): string {
  return row.sync_id ?? JSON.stringify([row.item_id, row.face]);
}

/** A ts-fsrs card that carries its card's key to the fuzz seed. */
type KeyedCard = FsrsCard & { key?: string };

/**
 * The fuzz seed: the card's key and the number of the review being scheduled. No review time and no
 * floating point, so every device, the rating buttons and the review itself draw the same fuzz.
 */
export function fuzzSeed(key: string, review: number): string {
  return `${key}:${review}`;
}

// ts-fsrs has already counted the review being scheduled in `reps` when it asks.
function seedStrategy(this: AbstractScheduler): string {
  return fuzzSeed((this.current as KeyedCard).key ?? "", this.current.reps);
}

// The scheduler parses the numeric part as an integer. Convert fractional steps before handing them off.
function stepMinutes(step: string): `${number}m` {
  const unit = step.endsWith("d") ? 1440 : step.endsWith("h") ? 60 : 1;
  return `${Math.max(1, Math.round(Number(step.slice(0, -1)) * unit))}m`;
}

export function engine(cfg: PresetConfig): FSRS {
  return fsrs(
    generatorParameters({
      request_retention: cfg.desiredRetention,
      maximum_interval: cfg.maximumInterval,
      enable_fuzz: cfg.enableFuzz,
      enable_short_term: cfg.enableShortTerm,
      learning_steps: cfg.learningSteps.map(stepMinutes),
      relearning_steps: cfg.relearningSteps.map(stepMinutes),
      ...(cfg.weights?.length ? { w: cfg.weights } : {}),
    }),
  ).useStrategy(StrategyMode.SEED, seedStrategy);
}

export function toFsrs(row: CardRow & { sync_id?: string | null }): KeyedCard {
  return {
    key: cardKey(row),
    due: new Date(row.due),
    stability: row.stability,
    difficulty: row.difficulty,
    elapsed_days: row.elapsed_days,
    scheduled_days: row.scheduled_days,
    reps: row.reps,
    lapses: row.lapses,
    learning_steps: row.learning_steps,
    state: row.state,
    last_review: row.last_review ? new Date(row.last_review) : undefined,
  };
}

export function fromFsrs(card: FsrsCard): Pick<
  CardRow,
  "state" | "due" | "stability" | "difficulty" | "elapsed_days" | "scheduled_days" | "reps" | "lapses" | "learning_steps" | "last_review"
> {
  return {
    state: card.state,
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    reps: card.reps,
    lapses: card.lapses,
    learning_steps: card.learning_steps,
    last_review: card.last_review ? card.last_review.toISOString() : null,
  };
}

/**
 * Exam mode: nothing may come back after the deadline. A card that would be due later is pulled
 * in to `deadline - margin`, but never earlier than its next learning step would put it.
 */
export function capToDeadline(due: Date, now: Date, cfg: PresetConfig): Date {
  if (!cfg.deadline) return due;
  const deadline = new Date(cfg.deadline);
  if (Number.isNaN(deadline.getTime()) || deadline <= now) return due;
  const latest = new Date(deadline.getTime() - cfg.deadlineMargin * 3600_000);
  if (due <= latest) return due;
  // Split the time left in half so a well-known card still gets one more look before the exam.
  const half = new Date(now.getTime() + (deadline.getTime() - now.getTime()) / 2);
  const target = latest > now ? (half < latest ? half : latest) : half;
  return due < target ? due : target;
}

export interface ScheduleResult {
  next: ReturnType<typeof fromFsrs>;
  dueUncapped: string;
}

export function schedule(row: CardRow, rating: Rating, now: Date, cfg: PresetConfig): ScheduleResult {
  const f = engine(cfg);
  const out = f.next(toFsrs(row), now, rating as FsrsGrade);
  const dueUncapped = out.card.due;
  out.card.due = capToDeadline(out.card.due, now, cfg);
  return { next: fromFsrs(out.card), dueUncapped: dueUncapped.toISOString() };
}

/** What each rating would do right now, for the rating buttons. */
export function preview(row: CardRow, now: Date, cfg: PresetConfig): Record<Rating, string> {
  const f = engine(cfg);
  const all = f.repeat(toFsrs(row), now);
  const out = {} as Record<Rating, string>;
  for (const r of [1, 2, 3, 4] as Rating[]) out[r] = capToDeadline(all[r].card.due, now, cfg).toISOString();
  return out;
}

export function retrievability(row: CardRow, now: Date, cfg: PresetConfig): number | null {
  if (row.state === 0 || !row.last_review) return null;
  return engine(cfg).get_retrievability(toFsrs(row), now, false) as number;
}

export function emptyCard(now: Date) {
  return {
    state: 0,
    due: now.toISOString(),
    stability: 0,
    difficulty: 0,
    elapsed_days: 0,
    scheduled_days: 0,
    reps: 0,
    lapses: 0,
    learning_steps: 0,
    last_review: null,
  };
}

/** Rebuilds a card's state from its review log, e.g. after changing a preset. `key` is the card's (`cardKey`). */
export function replay(
  reviews: { ts: string; rating: number }[],
  created: Date,
  cfg: PresetConfig,
  key: string,
  opts?: { dayStartHour?: number; utc?: boolean },
) {
  let card: KeyedCard = { ...toFsrs({ ...emptyCard(created), id: 0, item_id: "", face: "", suspended: 0, buried_until: null }), key };
  const f = engine(cfg);
  for (const r of [...reviews].sort((a, b) => a.ts.localeCompare(b.ts))) {
    const at = new Date(r.ts);
    card = { ...f.next(card, at, r.rating as FsrsGrade).card, key };
    const dueUncapped = card.due.toISOString();
    card.due = capToDeadline(card.due, at, cfg);
    if (opts?.dayStartHour !== undefined) {
      const shifted = applyEasyDays(
        { state: card.state, scheduled_days: card.scheduled_days, due: card.due.toISOString() },
        dueUncapped,
        at,
        cfg,
        opts.dayStartHour,
        opts.utc,
      );
      if (shifted.scheduled_days !== card.scheduled_days) {
        card.due = new Date(shifted.due);
        card.scheduled_days = shifted.scheduled_days;
      }
    }
  }
  return fromFsrs(card);
}

export function resolveConfig(...layers: (Partial<PresetConfig> | undefined | null)[]): PresetConfig {
  const out: PresetConfig = { ...DEFAULT_PRESET, autoRate: { ...DEFAULT_PRESET.autoRate }, schedulerOptions: {}, newPerFace: {} };
  const merged = out as unknown as Record<string, unknown>;
  for (const l of layers) {
    if (!l) continue;
    for (const [k, v] of Object.entries(l)) {
      // A cover belongs only to its deck, never to a preset or a child deck.
      if (v === undefined || k === "skin" || k === "skinBundle") continue;
      // Scheduler options and face limits merge key by key, so a subdeck can change one and inherit the rest.
      if ((k === "schedulerOptions" || k === "newPerFace") && v && typeof v === "object") merged[k] = { ...(merged[k] as object), ...(v as Record<string, unknown>) };
      else merged[k] = v;
    }
  }
  // A null face limit drops an inherited one.
  out.newPerFace = Object.fromEntries(Object.entries(out.newPerFace).filter(([, n]) => n != null));
  return out;
}

export function suggestRating(score: number | null, cfg: PresetConfig): Rating | null {
  if (score == null) return null;
  if (score >= cfg.autoRate.good) return 3;
  if (score >= cfg.autoRate.hard) return 2;
  return 1;
}

/** Start of the study day containing `at`, in local time (or UTC when `utc` is true). */
export function studyDayStart(at: Date, dayStartHour: number, utc = false): Date {
  const d = new Date(at);
  if (utc) {
    d.setUTCHours(dayStartHour, 0, 0, 0);
    if (d > at) d.setUTCDate(d.getUTCDate() - 1);
  } else {
    d.setHours(dayStartHour, 0, 0, 0);
    if (d > at) return new Date(at.getFullYear(), at.getMonth(), at.getDate() - 1, dayStartHour);
  }
  return d;
}

/** YYYY-MM-DD key for a Date (typically a `studyDayStart`), in local time (or UTC when `utc` is true). */
export function studyDayKey(d: Date, utc = false): string {
  if (utc) return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Picks an integer review interval (in days) around `scheduledDays` within FSRS-style fuzz bounds,
 * shifting away from easy days (lower weekday weight) and/or balancing due counts across lighter days.
 */
export function pickBalancedInterval(
  scheduledDays: number,
  nowDate: Date,
  maxInterval: number,
  deadlineIso: string | null | undefined,
  deadlineMarginHours: number,
  dayStartHour: number,
  countsByDay: Map<string, number>,
  easyDays: number[] | null | undefined,
  loadBalance: boolean,
  utc = false,
): number {
  const base = Math.round(scheduledDays);
  const hasEasyDays = Array.isArray(easyDays) && easyDays.length === 7 && easyDays.some((w) => w < 1);
  if (base < 2 || (!loadBalance && !hasEasyDays)) return scheduledDays;

  let delta = base < 3 ? 0 : base < 7 ? 1 : Math.max(1, Math.min(Math.round(base * 0.05), 14));
  if (hasEasyDays) delta = Math.max(delta, 2);
  if (delta <= 0) return scheduledDays;

  const maxInt = Math.max(1, Math.floor(maxInterval));
  const lo = Math.max(1, base - delta);
  let hi = Math.min(maxInt, base + delta);

  if (deadlineIso) {
    const deadline = new Date(deadlineIso);
    if (!Number.isNaN(deadline.getTime()) && deadline > nowDate) {
      const latest = new Date(deadline.getTime() - deadlineMarginHours * 3600_000);
      if (latest <= nowDate) return scheduledDays;
      const maxByDeadline = Math.floor((latest.getTime() - nowDate.getTime()) / 86400_000);
      if (maxByDeadline < 1) return scheduledDays;
      hi = Math.min(hi, maxByDeadline);
    }
  }
  if (hi < lo) return Math.min(base, Math.max(1, hi));

  const baseDay = studyDayStart(nowDate, dayStartHour, utc);
  const candidates: { d: number; w: number; count: number; dist: number }[] = [];
  for (let d = lo; d <= hi; d++) {
    const target = new Date(baseDay);
    if (utc) target.setUTCDate(target.getUTCDate() + d);
    else target.setDate(target.getDate() + d);
    const dayKey = studyDayKey(target, utc);
    const dow = utc ? target.getUTCDay() : target.getDay();
    const w = hasEasyDays ? easyDays![dow] : 1;
    candidates.push({ d, w, count: countsByDay.get(dayKey) ?? 0, dist: Math.abs(d - base) });
  }
  const allZero = candidates.every((c) => c.w === 0);

  let best = candidates[0];
  let bestScore = Infinity;
  for (const c of candidates) {
    const penalty = !allZero && c.w === 0 ? 1e9 : 0;
    const score = loadBalance ? penalty + (c.count + 1) / Math.max(c.w, 0.01) : penalty + (1 - c.w);
    if (score < bestScore - 1e-12 || (Math.abs(score - bestScore) <= 1e-12 && c.dist < best.dist)) {
      best = c;
      bestScore = score;
    }
  }
  return best.d;
}

/**
 * Deterministic `easyDays` shifting (no live collection counts, `loadBalance = false`) for replay paths.
 * Canonical sync replay passes `utc = true`; local `reschedule()` passes `utc = false`.
 */
export function applyEasyDays<T extends { state: number; scheduled_days: number; due: string }>(
  next: T,
  dueUncapped: string,
  at: Date,
  cfg: PresetConfig,
  dayStartHour: number,
  utc = false,
): T {
  const hasEasyDays = Array.isArray(cfg.easyDays) && cfg.easyDays.length === 7 && cfg.easyDays.some((w) => w < 1);
  if (next.state !== 2 || next.scheduled_days < 2 || !hasEasyDays || next.due !== dueUncapped) return next;
  const chosen = pickBalancedInterval(
    next.scheduled_days,
    at,
    cfg.maximumInterval,
    cfg.deadline,
    cfg.deadlineMargin,
    dayStartHour,
    new Map(),
    cfg.easyDays,
    false,
    utc,
  );
  if (chosen === next.scheduled_days) return next;
  const shifted = new Date(at);
  if (utc) shifted.setUTCDate(shifted.getUTCDate() + chosen);
  else shifted.setDate(shifted.getDate() + chosen);
  return { ...next, due: capToDeadline(shifted, at, cfg).toISOString(), scheduled_days: chosen };
}

export function validateConfig(c: Partial<PresetConfig>): string[] {
  const e: string[] = [];
  if (c.desiredRetention !== undefined && !(typeof c.desiredRetention === "number" && Number.isFinite(c.desiredRetention) && c.desiredRetention > 0.5 && c.desiredRetention < 1)) e.push("desiredRetention must be between 0.5 and 1");
  for (const k of ["learningSteps", "relearningSteps"] as const)
    if (c[k] !== undefined && (!Array.isArray(c[k]) || !c[k]!.every((s) => typeof s === "string" && /^\d+(\.\d+)?[mhd]$/.test(s)))) e.push(`${k} must look like ["1m", "10m", "1d"]`);
  for (const k of ["newPerDay", "reviewsPerDay", "maximumInterval", "deadlineMargin"] as const)
    if (c[k] !== undefined && !(typeof c[k] === "number" && Number.isFinite(c[k]) && (c[k] as number) >= 0)) e.push(`${k} must be a non-negative number`);
  if (c.weights != null && (!Array.isArray(c.weights) || ![17, 19, 21].includes(c.weights.length) || !c.weights.every(Number.isFinite)))
    e.push("weights must have 17, 19 or 21 numbers");
  if (c.newOrder !== undefined && !["added", "added-desc", "random", "deck"].includes(c.newOrder))
    e.push('newOrder must be "added", "added-desc", "random" or "deck"');
  if (c.reviewOrder !== undefined && !["due", "retrievability", "retrievability-desc", "random"].includes(c.reviewOrder))
    e.push('reviewOrder must be "due", "retrievability", "retrievability-desc" or "random"');
  if (c.newMix !== undefined && !["mix", "first", "last"].includes(c.newMix))
    e.push('newMix must be "mix", "first" or "last"');
  for (const k of ["leechThreshold", "maxAnswerSeconds"] as const)
    if (c[k] !== undefined && !(typeof c[k] === "number" && Number.isInteger(c[k]) && (c[k] as number) >= 0)) e.push(`${k} must be a non-negative integer`);
  if (c.leechAction !== undefined && c.leechAction !== "tag" && c.leechAction !== "suspend")
    e.push('leechAction must be "tag" or "suspend"');
  if (c.optimizeIgnoreBefore !== undefined && c.optimizeIgnoreBefore !== null && (typeof c.optimizeIgnoreBefore !== "string" || Number.isNaN(new Date(c.optimizeIgnoreBefore).getTime())))
    e.push("optimizeIgnoreBefore must be null or a valid ISO date");
  if (
    c.easyDays !== undefined &&
    c.easyDays !== null &&
    (!Array.isArray(c.easyDays) ||
      c.easyDays.length !== 7 ||
      !c.easyDays.every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1) ||
      !c.easyDays.some((v) => v > 0))
  )
    e.push("easyDays must be null or 7 numbers between 0 and 1 (Sun..Sat) with at least one above 0");
  if (c.todayLimits !== undefined && c.todayLimits !== null) {
    const tl = c.todayLimits as Record<string, unknown>;
    const validLimit = (v: unknown) => v === undefined || v === null || (typeof v === "number" && Number.isInteger(v) && v >= 0);
    const validDay = typeof tl?.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(tl.day) && !Number.isNaN(new Date(`${tl.day}T00:00:00Z`).getTime());
    if (!tl || typeof tl !== "object" || Array.isArray(tl) || !validDay || !validLimit(tl.newPerDay) || !validLimit(tl.reviewsPerDay)) {
      e.push("todayLimits must be null or { day: YYYY-MM-DD, newPerDay?, reviewsPerDay? } with non-negative integers");
    }
  }
  if (c.deadline && Number.isNaN(new Date(c.deadline).getTime())) e.push("deadline must be an ISO date");
  if (c.mode !== undefined && c.mode !== "study" && c.mode !== "watch") e.push('mode must be "study" or "watch"');
  if (c.home !== undefined && c.home !== "queue" && c.home !== "catalog") {
    const h = c.home as { type?: unknown; html?: unknown; css?: string; js?: string } | null;
    const isTypeRef = h && typeof h === "object" && !Array.isArray(h) && typeof h.type === "string" && /^[a-z0-9][a-z0-9-]{0,63}$/.test(h.type) && h.html === undefined;
    const isTpl =
      h &&
      typeof h === "object" &&
      !Array.isArray(h) &&
      typeof h.html === "string" &&
      (h.css === undefined || typeof h.css === "string") &&
      (h.js === undefined || typeof h.js === "string") &&
      h.html.length + (h.css?.length ?? 0) + (h.js?.length ?? 0) <= 512 * 1024;
    if (!isTypeRef && !isTpl) e.push('home must be "queue", "catalog", {"type": "<id>"}, or {"html": "...", "css"?, "js"?}');
  }
  if (c.scheduler !== undefined && (typeof c.scheduler !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(c.scheduler))) e.push('scheduler must be "fsrs" or a scheduler id');
  if (c.schedulerOptions !== undefined && (c.schedulerOptions === null || typeof c.schedulerOptions !== "object" || Array.isArray(c.schedulerOptions))) e.push("schedulerOptions must be an object");
  if (
    c.newPerFace !== undefined &&
    (c.newPerFace === null || typeof c.newPerFace !== "object" || Array.isArray(c.newPerFace) ||
      Object.entries(c.newPerFace).some(([face, n]) => !/^[\w-]+$/.test(face) || (n !== null && !(typeof n === "number" && Number.isFinite(n) && n >= 0))))
  )
    e.push("newPerFace must map face names to non-negative numbers (null drops an inherited limit)");
  for (const k of ["adaptiveChallenge", "adaptivePace", "prerequisites", "implicitReviews", "burySiblings", "buryReviewSiblings", "newCardsIgnoreReviewLimit", "audioAutoplay", "enableLoadBalance"] as const)
    if (c[k] !== undefined && typeof c[k] !== "boolean") e.push(`${k} must be true or false`);
  if (c.targetSuccess !== undefined && c.targetSuccess !== null && !(typeof c.targetSuccess === "number" && c.targetSuccess >= 0.5 && c.targetSuccess <= 0.99)) e.push("targetSuccess must be between 0.5 and 0.99, or null to follow desiredRetention");
  for (const k of ["minutesPerDay", "newPerDayMin", "newPerDayMax", "quickChecksPerDay"] as const)
    if (c[k] !== undefined && !(typeof c[k] === "number" && Number.isFinite(c[k]) && (c[k] as number) >= 0)) e.push(`${k} must be a non-negative number`);
  if (typeof c.newPerDayMin === "number" && typeof c.newPerDayMax === "number" && c.newPerDayMin > c.newPerDayMax) e.push("newPerDayMin can't be above newPerDayMax");
  for (const k of ["levelAdvanceAt", "levelMix"] as const)
    if (c[k] !== undefined && !(typeof c[k] === "number" && (c[k] as number) >= 0 && (c[k] as number) <= 1)) e.push(`${k} must be between 0 and 1`);
  if (c.masteryStreak !== undefined && !(Number.isInteger(c.masteryStreak) && c.masteryStreak >= 1 && c.masteryStreak <= 20)) e.push("masteryStreak must be a whole number from 1 to 20");
  if (c.masteryShare !== undefined && !(typeof c.masteryShare === "number" && c.masteryShare > 0 && c.masteryShare <= 1)) e.push("masteryShare must be above 0 and at most 1");
  if (c.conceptsInProgress !== undefined && !(Number.isInteger(c.conceptsInProgress) && c.conceptsInProgress >= 0)) e.push("conceptsInProgress must be a whole number, 0 for no limit");
  if (
    c.levels !== undefined &&
    (!Array.isArray(c.levels) ||
      !c.levels.every((l) => l && typeof l === "object" && typeof l.tag === "string" && l.tag.trim() && (l.check === undefined || (typeof l.check === "string" && l.check.trim()))) ||
      new Set(c.levels.map((l) => l.tag)).size !== c.levels.length)
  )
    e.push('levels must be a list like [{"tag":"level::1","check":"check::1"}] with distinct tags');
  return e;
}
