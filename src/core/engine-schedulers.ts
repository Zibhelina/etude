import type { Db } from "./db.ts";
import { EtudeError } from "./errors.ts";
import type { CardRow, CardTypeDef, SchedulerDef, PresetConfig, Rating } from "./model.ts";
import { ScriptError } from "./sandbox.ts";
import * as sched from "./scheduler.ts";
import {
  DAY_HORIZON,
  FSRS,
  FSRS_SUMMARY,
  loadBuiltinSchedulers,
  resolveOptions,
  runSchedule,
  SchedulerError,
  validateScheduler,
  type ScriptAttempt,
  type ScriptCard,
  type ScriptCtx,
} from "./schedulers.ts";
import { parse } from "./util.ts";
import type { SchedulerCapabilities, StudyCard } from "./engine-contracts.ts";

export interface SchedulerHost {
  engine: SchedulerCapabilities;
  scriptFor(cfg: PresetConfig): SchedulerDef | null;
  tx: Db["tx"];
  schedulerCache: Map<string, SchedulerDef & { builtin: boolean; updated: string }>;
  builtinSchedulersDir: string;
  dayStarts(at: Date): string[];
  scheduleReview(c: CardRow, rating: Rating, t: Date, cfg: PresetConfig): sched.ScheduleResult["next"];
  runScheduler(
    def: SchedulerDef,
    cfg: PresetConfig,
    card: CardRow & { created?: string; sync_reset?: string | null },
    attempt: ScriptAttempt,
    t: Date,
    historyOverride?: { at: string; rating: number | null; score: number | null }[],
    countOverride?: number,
  ): ReturnType<typeof runSchedule>;
}

const now = () => new Date();
const iso = (d = now()) => d.toISOString();
const json = (v: unknown) => JSON.stringify(v ?? null);

/**
 * Whether a deck's cards of a type are due by study day once in review, like Anki's: FSRS and rated
 * scripts (Leitner) are; a drill (a script without ratings) keeps the exact time its script returned.
 * `cache` keeps the answer per deck and type for a caller that asks for many cards.
 */
export function dueByDay(host: SchedulerHost, deck: string, type: string, cache?: Map<string, boolean>): boolean {
  const key = `${deck}\0${type}`;
  const hit = cache?.get(key);
  if (hit !== undefined) return hit;
  const v = host.scriptFor(host.engine.cardConfig(deck, type))?.ratings !== false;
  cache?.set(key, v);
  return v;
}

// -------------------------------------------------------------- schedulers
// FSRS lives in scheduler.ts. Every other scheduler is a script stored here, like a card type.
export function syncBuiltinSchedulers(host: SchedulerHost, dir: string) {
  const defs = loadBuiltinSchedulers(dir);
  const stale = defs.filter((def) => {
    const row = host.engine.db.get("SELECT def, builtin FROM schedulers WHERE id = ?", def.id);
    return !row || (row.builtin !== 0 && row.def !== json(def));
  });
  if (stale.length) host.tx(() => {
    for (const def of stale) {
      const row = host.engine.db.get("SELECT builtin FROM schedulers WHERE id = ?", def.id);
      if (row && row.builtin === 0) continue;
      host.engine.db.run(
        "INSERT INTO schedulers (id, def, builtin, updated) VALUES (?, ?, 1, ?) ON CONFLICT(id) DO UPDATE SET def = excluded.def, updated = excluded.updated",
        def.id,
        json(def),
        iso(),
      );
    }
  });
  host.schedulerCache.clear();
  host.builtinSchedulersDir = dir;
}

/** FSRS first, then every stored scheduler, with how many decks set each one. */
export function listSchedulers(host: SchedulerHost) {
  const uses = new Map<string, number>();
  for (const d of host.engine.db.all("SELECT name FROM decks WHERE archived = 0")) {
    const id = host.engine.configFor(d.name).scheduler;
    uses.set(id, (uses.get(id) ?? 0) + 1);
  }
  let shipped: Set<string>;
  try {
    shipped = new Set(loadBuiltinSchedulers(host.builtinSchedulersDir).map((s) => s.id));
  } catch {
    shipped = new Set();
  }
  const stored = host.engine.db.all("SELECT id, def, builtin, updated FROM schedulers ORDER BY builtin DESC, id").map((r) => {
    const def = parse<SchedulerDef>(r.def, {} as SchedulerDef);
    return {
      id: r.id as string,
      name: def.name,
      description: def.description ?? "",
      ratings: def.ratings !== false,
      options: def.options ?? [],
      stats: def.stats ?? null,
      builtin: !!r.builtin,
      shipped: shipped.has(r.id),
      edited: shipped.has(r.id) && !r.builtin,
      script: true,
      updated: r.updated as string,
      decks: uses.get(r.id) ?? 0,
    };
  });
  return [{ ...FSRS_SUMMARY, shipped: true, edited: false, updated: null as string | null, decks: uses.get(FSRS) ?? 0 }, ...stored];
}

/** A script scheduler's definition. FSRS has no script; asking for it is an error. */
export function scheduler(host: SchedulerHost, id: string): SchedulerDef & { builtin: boolean; updated: string } {
  const row = host.engine.db.get("SELECT def, updated, builtin FROM schedulers WHERE id = ?", id);
  if (!row) throw new EtudeError(id === FSRS ? "FSRS is built in and has no script" : `unknown scheduler "${id}"`, 404);
  const cached = host.schedulerCache.get(id);
  if (cached && cached.updated === row.updated) return cached;
  const def = { ...parse<SchedulerDef>(row.def, {} as SchedulerDef), builtin: !!row.builtin, updated: row.updated as string };
  host.schedulerCache.set(id, def);
  return def;
}

export function saveScheduler(host: SchedulerHost, def: SchedulerDef): { result: "created" | "updated" | "unchanged"; scheduler: SchedulerDef } {
  const errors = validateScheduler(def);
  if (errors.length) throw new EtudeError(`invalid scheduler: ${errors.join("; ")}`);
  const clean: SchedulerDef = {
    id: def.id,
    name: def.name,
    ...(def.description ? { description: def.description } : {}),
    ratings: def.ratings !== false,
    ...(def.options?.length ? { options: def.options } : {}),
    ...(def.stats ? { stats: { groupBy: def.stats.groupBy, ...(def.stats.label ? { label: def.stats.label } : {}) } } : {}),
    schedule: def.schedule,
  };
  const old = host.engine.db.get("SELECT def FROM schedulers WHERE id = ?", def.id);
  if (old && old.def === json(clean)) return { result: "unchanged", scheduler: clean };
  host.engine.db.run(
    "INSERT INTO schedulers (id, def, builtin, updated) VALUES (?, ?, 0, ?) ON CONFLICT(id) DO UPDATE SET def = excluded.def, builtin = 0, updated = excluded.updated",
    clean.id,
    json(clean),
    iso(),
  );
  host.schedulerCache.delete(def.id);
  return { result: old ? "updated" : "created", scheduler: clean };
}

/** Puts an edited built-in scheduler back to the shipped version. */
export function resetScheduler(host: SchedulerHost, id: string) {
  const shipped = loadBuiltinSchedulers(host.builtinSchedulersDir).find((s) => s.id === id);
  if (!shipped) throw new EtudeError(`"${id}" is not a built-in scheduler`);
  host.engine.db.run("UPDATE schedulers SET def = ?, builtin = 1, updated = ? WHERE id = ?", json(shipped), iso(), id);
  host.schedulerCache.delete(id);
}

export function deleteScheduler(host: SchedulerHost, id: string) {
  const row = host.engine.db.get("SELECT builtin FROM schedulers WHERE id = ?", id);
  if (!row) throw new EtudeError(`unknown scheduler "${id}"`, 404);
  if (row.builtin) throw new EtudeError("built-in schedulers can't be deleted");
  const users = [
    ...host.engine.db.all("SELECT name, config FROM decks").filter((d) => parse<Partial<PresetConfig>>(d.config, {}).scheduler === id).map((d) => `deck ${d.name}`),
    ...host.engine.db.all("SELECT id, config FROM presets").filter((p) => parse<Partial<PresetConfig>>(p.config, {}).scheduler === id).map((p) => `preset ${p.id}`),
    ...host.engine.db.all("SELECT id, def FROM types").filter((t) => parse<Partial<CardTypeDef>>(t.def, {}).scheduler === id).map((t) => `type ${t.id}`),
  ];
  if (users.length) throw new EtudeError(`scheduler "${id}" is used by ${users.slice(0, 5).join(", ")}${users.length > 5 ? ", …" : ""}`, 409);
  host.engine.db.run("DELETE FROM schedulers WHERE id = ?", id);
  host.schedulerCache.delete(id);
}

/** The script scheduler a config uses, or null for FSRS (and for a scheduler that no longer exists). */
export function scriptFor(host: SchedulerHost, cfg: PresetConfig): SchedulerDef | null {
  if (!cfg.scheduler || cfg.scheduler === FSRS) return null;
  try {
    return host.engine.scheduler(cfg.scheduler);
  } catch {
    return null;
  }
}

export function checkSchedulerRef(host: SchedulerHost, config: Partial<PresetConfig> | undefined) {
  const id = config?.scheduler;
  if (!id || id === FSRS) return;
  if (!host.engine.db.get("SELECT 1 AS x FROM schedulers WHERE id = ?", id)) throw new EtudeError(`unknown scheduler "${id}" (see \`etude scheduler list\`)`);
}

/** Day starts from `at`'s study day onward: what a scheduler script gets as `ctx.day`. */
export function dayStarts(host: SchedulerHost, at: Date): string[] {
  const hour = host.engine.settings().dayStartHour;
  const first = host.engine.dayStart(at, hour);
  const out: string[] = [];
  for (let i = 0; i <= DAY_HORIZON; i++) {
    const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i, hour);
    out.push(d.toISOString());
  }
  return out;
}

/** Runs a card's script scheduler for one answer. */
export function runScheduler(
  host: SchedulerHost,
  def: SchedulerDef,
  cfg: PresetConfig,
  card: CardRow & { created?: string; sync_reset?: string | null },
  attempt: ScriptAttempt,
  t: Date,
  historyOverride?: { at: string; rating: number | null; score: number | null }[],
  countOverride?: number,
) {
  const dayStart = iso(host.engine.dayStart(t));
  const history =
    historyOverride !== undefined
      ? historyOverride.slice(-50)
      : host.engine.db
          .all<{ ts: string; rating: number; score: number | null }>(
            "SELECT ts, rating, score FROM reviews WHERE card_id = ? AND practice = 0 AND (? IS NULL OR ts > ?) AND ts <= ? ORDER BY ts DESC LIMIT 50",
            card.id,
            card.sync_reset ?? null,
            card.sync_reset ?? null,
            iso(t),
          )
          .reverse()
          .map((h) => ({ at: h.ts, rating: h.rating || null, score: h.score }));
  // Only the history exposed to a script is capped. A drill can ask for up to 100 runs.
  const doneToday = countOverride ?? (history.length === 50 && history[0].at >= dayStart
    ? host.engine.db.get("SELECT count(*) AS n FROM reviews WHERE card_id=? AND practice=0 AND ts>=? AND ts<=? AND (? IS NULL OR ts>?)",
        card.id, dayStart, iso(t), card.sync_reset ?? null, card.sync_reset ?? null)!.n
    : history.filter((h) => h.at >= dayStart).length);
  const sc: ScriptCard = { state: parse(card.sched_state ?? null, null), reps: card.reps, due: card.due, lastReview: card.last_review, created: card.created ?? card.due };
  const ctx: ScriptCtx = { now: iso(t), day: host.dayStarts(t), doneToday, history };
  try {
    return runSchedule(def, sc, attempt, resolveOptions(def, cfg.schedulerOptions), ctx, sched.cardKey(card));
  } catch (e) {
    if (e instanceof SchedulerError || e instanceof ScriptError) throw new EtudeError(`scheduler "${def.id}": ${e.message}`);
    throw e;
  }
}

export function scheduleReview(host: SchedulerHost, c: CardRow, rating: Rating, t: Date, cfg: PresetConfig) {
  const { next, dueUncapped } = sched.schedule(c, rating, t, cfg);
  const hasEasyDays = Array.isArray(cfg.easyDays) && cfg.easyDays.length === 7 && cfg.easyDays.some((w) => w < 1);
  if (next.state === 2 && next.scheduled_days >= 2 && (cfg.enableLoadBalance || hasEasyDays) && next.due === dueUncapped) {
    const dayStartHour = host.engine.settings().dayStartHour;
    const countsByDay = new Map<string, number>();
    if (cfg.enableLoadBalance) {
      const baseDay = host.engine.dayStart(t, dayStartHour);
      const baseDays = Math.round(next.scheduled_days);
      const delta = Math.max(
        baseDays < 3 ? 0 : baseDays < 7 ? 1 : Math.max(1, Math.min(Math.round(baseDays * 0.05), 14)),
        hasEasyDays ? 2 : 0,
      );
      const boundary = (offset: number) => new Date(baseDay.getFullYear(), baseDay.getMonth(), baseDay.getDate() + offset, dayStartHour);
      const winStart = boundary(Math.max(1, baseDays - delta));
      const winEnd = boundary(Math.min(Math.max(1, Math.floor(cfg.maximumInterval)), baseDays + delta) + 1);
      const dueRows = host.engine.db.all<{ due: string }>(
        `SELECT c.due FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id
         WHERE c.state = 2 AND c.suspended = 0 AND i.archived = 0 AND d.archived = 0
           AND c.id != ? AND c.due >= ? AND c.due < ?`,
        c.id,
        iso(winStart),
        iso(winEnd),
      );
      for (const r of dueRows) {
        const k = sched.studyDayKey(host.engine.dayStart(new Date(r.due), dayStartHour));
        countsByDay.set(k, (countsByDay.get(k) ?? 0) + 1);
      }
    }
    const chosen = sched.pickBalancedInterval(
      next.scheduled_days,
      t,
      cfg.maximumInterval,
      cfg.deadline,
      cfg.deadlineMargin,
      dayStartHour,
      countsByDay,
      cfg.easyDays,
      cfg.enableLoadBalance,
    );
    if (chosen !== next.scheduled_days) {
      const shifted = new Date(t);
      shifted.setDate(shifted.getDate() + chosen);
      next.due = sched.capToDeadline(shifted, t, cfg).toISOString();
      next.scheduled_days = chosen;
    }
  }
  return next;
}

/** What the rating buttons (or the single Next) would do for a card right now. */
export function previewFor(host: SchedulerHost, c: CardRow & { deck: string; created?: string }, cfg: PresetConfig, t: Date): { intervals: Record<Rating, string>; scheduler: StudyCard["scheduler"] } {
  const def = host.scriptFor(cfg);
  const out = {} as Record<Rating, string>;
  if (!def) {
    const scheduler = { id: FSRS, name: "FSRS", ratings: true, next: null };
    if (!cfg.enableLoadBalance && !cfg.easyDays?.some((w) => w < 1)) return { intervals: sched.preview(c, t, cfg), scheduler };
    for (const r of [1, 2, 3, 4] as const) out[r] = host.scheduleReview(c, r, t, cfg).due;
    return { intervals: out, scheduler };
  }
  let next: string | null = null;
  try {
    if (def.ratings !== false) for (const r of [1, 2, 3, 4] as Rating[]) out[r] = host.runScheduler(def, cfg, c, { rating: r, score: null, verdict: null, details: null, ms: null, at: iso(t) }, t).due;
    else {
      next = host.runScheduler(def, cfg, c, { rating: null, score: null, verdict: null, details: null, ms: null, at: iso(t) }, t).due;
      for (const r of [1, 2, 3, 4] as Rating[]) out[r] = next;
    }
  } catch {
    for (const r of [1, 2, 3, 4] as Rating[]) out[r] ??= iso(t);
  }
  return { intervals: out, scheduler: { id: def.id, name: def.name, ratings: def.ratings !== false, next } };
}
