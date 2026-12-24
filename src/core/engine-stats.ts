// Read-only analytics and stats over the collection: archive recall summaries, study overview,
// streaks, heatmap, retention, forecast, scheduler breakdowns, and per-card practice time series.
import { date_diff } from "ts-fsrs";
import type { Db, Row } from "./db.ts";
import type { StudyScope } from "./engine-contracts.ts";
import { scriptReader, withResultDecks } from "./engine-config.ts";
import { deckAncestors, type QueueScope } from "./queue-source.ts";
import type { CardRow, CardTypeDef, Deck, Grade, MetricSpec, PresetConfig, SchedulerDef } from "./model.ts";
import * as sched from "./scheduler.ts";
import { FSRS, schedulerName } from "./schedulers.ts";
import { deckParts, parse } from "./util.ts";

/** What the read-only stats helpers read through the engine. */
export interface StatsHost {
  db: Db;
  dayStartHour(): number;
  dayStart(at?: Date, hour?: number): Date;
  nextDayStart(at?: Date, hour?: number): Date;
  orderedDecks(includeArchived?: boolean): Row[];
  deckFromRow(r: Row): Deck;
  configFor(deck: string): PresetConfig;
  cardConfig(deck: string, type: string): PresetConfig;
  scriptFor(cfg: PresetConfig): SchedulerDef | null;
  dueByDay(deck: string, type: string, cache?: Map<string, boolean>): boolean;
  type(id: string): CardTypeDef;
  titleOf(typeId: string, fields: Record<string, unknown>, opts?: { private?: boolean }): string;
  scopeWhere(scope: StudyScope): QueueScope;
}

const now = () => new Date();
const iso = (d = now()) => d.toISOString();

type StatsCard = Pick<CardRow, "id" | "item_id" | "state" | "due" | "stability" | "difficulty" | "reps" | "last_review" | "sched_state"> & {
  deck: string; type: string; tags: string;
};

type MemoryCard = { last: Date; stability: number; engine: ReturnType<typeof sched.engine> };

// Match ts-fsrs get_retrievability for non-new cards with a last review. Normalize stability
// once, not for every point on both charts. Elapsed days are whole 24h periods, not study days.
export function recallAt(card: MemoryCard, at: Date): number {
  return card.engine.forgetting_curve(Math.max(0, date_diff(at, card.last, "days")), card.stability);
}

function archiveRoots<T extends { name: string }>(archived: T[]) {
  const names = new Set(archived.map((r) => r.name));
  return archived.filter((r) => !names.has(deckParts(r.name).slice(0, -1).join("::")));
}

export function archiveCount(db: Db) {
  return archiveRoots(db.all<{ name: string }>("SELECT name FROM decks WHERE archived = 1")).length;
}

type ArchiveCard = Pick<CardRow, "state" | "due" | "suspended" | "last_review" | "stability"> & { deck: string; type: string };

/**
 * The archive, one entry per archived deck whose parent isn't archived, with its subdecks folded in:
 * how much of it FSRS predicts is still remembered now (`recall`, over studied cards), when it was
 * last studied, how many cards would be due if it came back, and the predicted recall from the last
 * review to some weeks ahead (`curve`, days relative to now, negative in the past).
 */
export function archiveSummary(host: StatsHost) {
  return host.scopeWhere({}).withDeckRead(() => readArchive(host));
}

function readArchive(host: StatsHost) {
  const t = now();
  const rows = host.orderedDecks(true);
  const archived = rows.filter((r): r is Row & { name: string } => !!r.archived);
  const roots = archiveRoots(archived);
  if (!roots.length) return [];
  // Include live descendants and preserve overlapping roots across missing or restored parents.
  type Bucket = { cards: ArchiveCard[]; children: Map<string, number> };
  const buckets = new Map<string, Bucket>(roots.map((r) => [r.name, { cards: [], children: new Map() }]));
  const membership = new Map<string, { bucket: Bucket; child: string }[]>();
  const ids: number[] = [];
  for (const row of rows) {
    const name: string = row.name;
    const matches = [];
    for (const parent of [...deckAncestors(name), name]) {
      const bucket = buckets.get(parent);
      if (!bucket) continue;
      const end = name.indexOf("::", parent.length + 2);
      const child = end < 0 ? name : name.slice(0, end);
      if (row.archived && name !== parent && child === name) bucket.children.set(child, 0);
      matches.push({ bucket, child });
    }
    if (matches.length) {
      membership.set(name, matches);
      ids.push(row.id);
    }
  }
  for (const card of host.db.all<ArchiveCard>(
    `SELECT c.state, c.due, c.suspended, c.last_review, c.stability, d.name AS deck, i.type
       FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id
      WHERE i.archived = 0 AND i.deck_id IN (SELECT value FROM json_each(?))`, JSON.stringify(ids),
  )) {
    for (const { bucket, child } of membership.get(card.deck) ?? []) {
      bucket.cards.push(card);
      const count = bucket.children.get(child);
      if (count !== undefined) bucket.children.set(child, count + 1);
    }
  }
  const cfgs = new Map<string, PresetConfig>();
  const cfgOf = (deck: string, type: string) => {
    const key = `${deck}\0${type}`;
    if (!cfgs.has(key)) cfgs.set(key, host.cardConfig(deck, type));
    return cfgs.get(key)!;
  };
  const engines = new Map<PresetConfig, ReturnType<typeof sched.engine>>();
  const engOf = (cfg: PresetConfig) => {
    if (!engines.has(cfg)) engines.set(cfg, sched.engine(cfg));
    return engines.get(cfg)!;
  };
  const DAY = 86400_000;
  const tomorrow = host.nextDayStart(t);
  const scriptOf = scriptReader(host);
  return roots.map((r) => {
    const { cards, children } = buckets.get(r.name)!;
    const studied: MemoryCard[] = [];
    let last = 0, due = 0;
    for (const c of cards) {
      if (c.state === 0 || !c.last_review) continue;
      const at = new Date(c.last_review);
      if (!Number.isFinite(at.getTime())) continue;
      last = Math.max(last, at.getTime());
      // Due today by the queue's rule: a review card on its day, a learning card at its time.
      const cfg = cfgOf(c.deck, c.type);
      const script = scriptOf(cfg);
      if (!c.suspended && (c.state === 2 && script?.ratings !== false ? new Date(c.due) < tomorrow : new Date(c.due) <= t)) due++;
      if (script || !Number.isFinite(c.stability) || c.stability <= 0) continue;
      studied.push({ last: at, stability: +c.stability.toFixed(8), engine: engOf(cfg) });
    }
    const meanRecall = (ms: number) => {
      const at = new Date(ms);
      let sum = 0;
      for (const s of studied) sum += ms <= s.last.getTime() ? 1 : recallAt(s, at);
      return sum / studied.length;
    };
    const since = last ? Math.max(0, (t.getTime() - last) / DAY) : 0;
    const ahead = Math.max(14, Math.round(since * 1.2));
    const curve = studied.length
      ? Array.from({ length: 25 }, (_, i) => -since + ((since + ahead) * i) / 24).map((days) => ({ days: Math.round(days * 100) / 100, recall: meanRecall(t.getTime() + days * DAY) }))
      : [];
    const subdecks = [...children].map(([name, cards]) => ({ name, cards }));
    return {
      ...host.deckFromRow(r),
      cards: cards.length,
      studied: studied.length,
      recall: studied.length ? meanRecall(t.getTime()) : null,
      lastReview: last ? new Date(last).toISOString() : null,
      due,
      subdecks,
      curve,
      at: iso(t),
    };
  });
}

/** The metrics a type declares, or null when it declares none. */
function typeMetrics(host: StatsHost, typeId: string): MetricSpec[] | null {
  try {
    const m = host.type(typeId).metrics;
    return m?.length ? m : null;
  } catch {
    return null;
  }
}

function valueAtPath(value: unknown, path: string): unknown {
  for (const key of path.split(".")) {
    if (value == null || !Object.hasOwn(Object(value), key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

/**
 * One row per scheduler in scope. A rated script gets its pass rate and due cards; a drill gets how
 * many cards are ready now; a scheduler that declares `stats.groupBy` gets its cards counted by that
 * value of their state (Leitner: cards per box).
 */
function schedulerSummary(
  cards: StatsCard[],
  rv: Row[],
  kindOf: (deck: string, type: string) => { kind: "fsrs" | "rated" | "drill"; def: SchedulerDef | null },
  t: Date,
  sinceIso: string,
  tomorrow: Date,
) {
  type Summary = {
    id: string;
    name: string;
    kind: "fsrs" | "rated" | "drill";
    decks: string[];
    cards: number;
    new: number;
    /** Rated: due before tomorrow starts (overdue included). Drill: ready today, by the same rule as the queue. */
    due: number;
    answers: number;
    rated: number;
    passed: number;
    passRate: number | null;
    groups: { label: string; bins: { key: string; cards: number }[]; other: number } | null;
  };
  const out = new Map<string, Summary & { values: Map<string, number>; deckSet: Set<string>; def: SchedulerDef | null }>();
  const idOf = (deck: string, type: string) => kindOf(deck, type).def?.id ?? FSRS;
  const nowMs = t.getTime(), tomorrowMs = tomorrow.getTime();
  for (const c of cards) {
    const { kind, def } = kindOf(c.deck, c.type);
    const id = idOf(c.deck, c.type);
    let e = out.get(id);
    if (!e) {
      e = { id, name: def ? schedulerName(id, def.name) : "FSRS", kind, decks: [], cards: 0, new: 0, due: 0, answers: 0, rated: 0, passed: 0, passRate: null, groups: null, values: new Map(), deckSet: new Set(), def };
      out.set(id, e);
    }
    e.cards++;
    e.deckSet.add(c.deck);
    const due = new Date(c.due).getTime();
    if (c.state === 0) e.new++;
    // The queue's rule: a review-state card is due on its study day, a learning one at its time.
    else if (c.state === 2 && kind !== "drill" ? due < tomorrowMs : due <= nowMs) e.due++;
    if (def?.stats && c.state !== 0) {
      const v = valueAtPath(parse(c.sched_state ?? null, null), def.stats.groupBy);
      const key = v == null || typeof v === "object" ? "" : String(v);
      e.values.set(key, (e.values.get(key) ?? 0) + 1);
    }
  }
  for (const r of rv) {
    if (r.ts < sinceIso) continue;
    const e = out.get(idOf(r.deck, r.type));
    if (!e) continue;
    e.answers++;
    if (r.rating >= 1) {
      e.rated++;
      if (r.rating > 1) e.passed++;
    }
  }
  return [...out.values()]
    .sort((a, b) => (a.id === FSRS ? -1 : b.id === FSRS ? 1 : b.cards - a.cards))
    .map(({ values, deckSet, def, ...e }) => {
      let groups: Summary["groups"] = null;
      if (def?.stats) {
        const other = values.get("") ?? 0;
        values.delete("");
        const keys = [...values.keys()];
        const numeric = keys.length > 0 && keys.every((k) => /^-?\d+$/.test(k));
        let bins: { key: string; cards: number }[];
        if (numeric) {
          // Whole numbers (boxes, levels) get every step between the lowest and highest, empty ones too.
          const ns = keys.map(Number);
          const lo = Math.min(...ns), hi = Math.max(...ns);
          bins = hi - lo <= 60 ? Array.from({ length: hi - lo + 1 }, (_, i) => ({ key: String(lo + i), cards: values.get(String(lo + i)) ?? 0 })) : ns.sort((a, b) => a - b).map((n) => ({ key: String(n), cards: values.get(String(n))! }));
        } else bins = keys.sort((a, b) => a.localeCompare(b)).map((k) => ({ key: k, cards: values.get(k)! }));
        groups = { label: def.stats.label ?? def.stats.groupBy, bins, other };
      }
      return { ...e, decks: [...deckSet].sort(), passRate: e.rated ? e.passed / e.rated : null, groups };
    });
}

/**
 * Per-card time series of the grader's numbers: what a drill is for. Each point is one graded
 * attempt (practice ones too: a result is a result). Metrics come from the type's `metrics`, or else
 * every top-level number the grader put in `details`, plus the score.
 */
function practiceStats(host: StatsHost, cards: StatsCard[], sinceIso: string, dayHour: number) {
  const out: {
    cardId: number;
    itemId: string;
    deck: string;
    type: string;
    title: string;
    scheduler: string;
    sessions: number;
    metrics: { key: string; label: string; unit: string; better: "higher" | "lower"; digits: number; first: number | null; last: number | null; best: number | null; mean: number | null; points: { at: string; value: number }[] }[];
    days: { day: string; sessions: number }[];
  }[] = [];
  const metricValue = (v: unknown): number | null => {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  for (const c of cards.slice(0, 60)) {
    const attempts = host.db.all<{ ts: string; grade: string }>("SELECT ts, grade FROM attempts WHERE card_id = ? AND ts >= ? ORDER BY ts", c.id, sinceIso);
    if (!attempts.length) continue;
    const grades = attempts.map((a) => ({ at: a.ts, g: parse<Grade>(a.grade, {} as Grade) })).filter((x) => x.g && x.g.verdict !== "ungraded");
    if (!grades.length) continue;
    let specs = typeMetrics(host, c.type);
    if (!specs) {
      const keys = new Set<string>();
      for (const { g } of grades) if (g.details && typeof g.details === "object" && !Array.isArray(g.details)) for (const [k, v] of Object.entries(g.details)) if (typeof v === "number") keys.add(k);
      specs = [...keys].slice(0, 6).map((key) => ({ key }));
      specs.push({ key: "score", label: "Score", unit: "%" });
    }
    const metrics = specs.map((m) => {
      const points = grades
        .map(({ at, g }) => ({ at, value: m.key === "score" ? (g.score == null ? null : g.score * (m.unit === "%" ? 100 : 1)) : metricValue(valueAtPath(g.details, m.key)) }))
        .filter((p): p is { at: string; value: number } => p.value != null);
      const vals = points.map((p) => p.value);
      const better = m.better ?? "higher";
      return {
        key: m.key,
        label: m.label ?? m.key,
        unit: m.unit ?? "",
        better,
        digits: m.digits ?? (vals.some((v) => !Number.isInteger(v)) ? 1 : 0),
        first: vals.length ? vals[0] : null,
        last: vals.length ? vals[vals.length - 1] : null,
        best: vals.length ? (better === "lower" ? Math.min(...vals) : Math.max(...vals)) : null,
        mean: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null,
        points,
      };
    }).filter((m) => m.points.length);
    const byDay = new Map<string, number>();
    for (const { at } of grades) {
      const dt = new Date(at);
      if (!Number.isFinite(dt.getTime())) continue;
      const ds = host.dayStart(dt, dayHour);
      const k = `${ds.getFullYear()}-${String(ds.getMonth() + 1).padStart(2, "0")}-${String(ds.getDate()).padStart(2, "0")}`;
      byDay.set(k, (byDay.get(k) ?? 0) + 1);
    }
    out.push({
      cardId: c.id,
      itemId: c.item_id,
      deck: c.deck,
      type: c.type,
      title: host.titleOf(c.type, parse<Record<string, unknown>>(host.db.get<{ fields: string }>("SELECT fields FROM items WHERE id = ?", c.item_id)?.fields, {}), { private: true }),
      scheduler: host.cardConfig(c.deck, c.type).scheduler,
      sessions: grades.length,
      metrics,
      days: [...byDay.entries()].sort().map(([day, sessions]) => ({ day, sessions })),
    });
  }
  return out.sort((a, b) => b.sessions - a.sessions);
}

export interface LibraryStats {
  today: { reviews: number; again: number; ms: number; new: number; runs: number; day: string };
  days: { day: string; reviews: number; again: number; runs: number; ms: number }[];
  streak: number;
  forecast: { day: string; due: number }[];
}

const reviewFrom = "FROM reviews r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id";

const clampMs = (ms: number | null | undefined) => (ms != null && Number.isFinite(ms) && ms > 0 ? ms : 0);

function makeDayKeyFn(host: StatsHost, today: Date, dayHour: number) {
  const sliceLen = today.getTimezoneOffset() % 60 === 0 ? 13 : 16;
  const cache = new Map<string, string>();
  const fromDate = (d: Date) => { const ds = host.dayStart(d, dayHour); return `${ds.getFullYear()}-${String(ds.getMonth() + 1).padStart(2, "0")}-${String(ds.getDate()).padStart(2, "0")}`; };
  return (ts: string | Date): string => {
    if (typeof ts !== "string") return fromDate(ts);
    if (ts.length < 20 || !ts.endsWith("Z")) return fromDate(new Date(ts));
    const p = ts.slice(0, sliceLen);
    let k = cache.get(p);
    if (k === undefined) cache.set(p, (k = fromDate(new Date(ts))));
    return k;
  };
}

/** Start yesterday if today is quiet. Only the first missing day can require older history. */
function currentStreak(
  db: Db, scope: QueueScope, active: Set<string>, loadedDays: number,
  dayAt: (offset: number) => Date, dayKey: (at: Date) => string,
) {
  const start = active.has(dayKey(dayAt(0))) ? 0 : -1;
  let offset = start;
  while (offset > -loadedDays) {
    if (!active.has(dayKey(dayAt(offset)))) return start - offset;
    offset--;
  }
  // Step by local calendar dates so the bounds follow DST and the study-day rollover.
  for (;;) {
    const first = offset - 29;
    for (const { m } of db.all<{ m: string }>(
      `SELECT DISTINCT substr(r.ts, 1, 16) AS m ${reviewFrom} WHERE r.ts >= ? AND r.ts < ? AND r.practice = 0 AND ${scope.where}`,
      iso(dayAt(first)), iso(dayAt(offset + 1)), ...scope.params,
    )) {
      const dt = new Date(m + ":00Z");
      if (!Number.isNaN(dt.getTime())) active.add(dayKey(dt));
    }
    while (offset >= first) {
      if (!active.has(dayKey(dayAt(offset)))) return start - offset;
      offset--;
    }
  }
}

type DayBucket = { reviews: number; again: number; runs: number; ms: number };
function tallyDay(byDay: Map<string, DayBucket>, k: string, rating: number, dur: number) {
  let e = byDay.get(k);
  if (!e) byDay.set(k, (e = { reviews: 0, again: 0, runs: 0, ms: 0 }));
  if (rating === 0) e.runs++; else e.reviews++;
  if (rating === 1) e.again++;
  e.ms += dur;
}

/**
 * Lightweight summary for the Library view: today's activity, recent study days, streak, and
 * `[today, tomorrow]` due forecast. Skips the 24-point forgetting curve, tag tree, per-deck
 * retrievability rollups, and full-collection card scans.
 */
export function computeLibraryStats(host: StatsHost, scope: StudyScope = {}, days = 14): LibraryStats {
  days = Math.max(1, Math.min(3660, Math.floor(Number(days) || 14)));
  const selection = host.scopeWhere(scope);
  const { where, params } = selection;
  const t = now();
  const dayHour = host.dayStartHour();
  const today = host.dayStart(t, dayHour);
  const dayKey = makeDayKeyFn(host, today, dayHour);
  const dayAt = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, dayHour);
  const since = dayAt(-(days - 1));
  const sinceIso = iso(since);
  const todayIso = iso(today);

  const rv = host.db.all<{ ts: string; rating: number; state: number; duration_ms: number | null }>(
    `SELECT r.ts, r.rating, r.state, r.duration_ms ${reviewFrom} WHERE r.ts >= ? AND r.practice = 0 AND ${where}`,
    sinceIso,
    ...params,
  );

  const byDay = new Map<string, DayBucket>();
  const todayStats = { reviews: 0, again: 0, ms: 0, new: 0 };
  let todayRuns = 0;

  for (const r of rv) {
    if (!Number.isFinite(Date.parse(r.ts))) continue;
    const dur = clampMs(r.duration_ms);
    if (r.ts >= todayIso) {
      if (r.rating === 0) todayRuns++; else todayStats.reviews++;
      if (r.rating === 1) todayStats.again++;
      if (r.state === 0 && r.rating >= 1) todayStats.new++;
      todayStats.ms += dur;
    }
    tallyDay(byDay, dayKey(r.ts), r.rating, dur);
  }

  const todayKeyStr = dayKey(today);
  const streak = currentStreak(host.db, selection, new Set(byDay.keys()), days, dayAt, dayKey);

  // 2-day forecast ([today, tomorrow]): bounded SQL seek on cards_due(state, due) with 1-day safety margin for any non-Z offsets.
  const b1 = dayAt(1).getTime();
  const b2 = dayAt(2).getTime();
  const upperIso = iso(new Date(b2 + 86400_000));
  const dueRows = host.db.all<{ due: string; deck: string; type: string }>(
    `SELECT c.due, d.name AS deck, i.type
       FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id
      WHERE c.state IN (1, 2, 3) AND c.due < ? AND ${where}`,
    upperIso,
    ...params,
  );
  const drillCache = new Map<string, boolean>();
  const scriptOf = scriptReader(host);
  const isDrill = (deck: string, type: string) => {
    const key = `${deck}\0${type}`;
    let v = drillCache.get(key);
    if (v === undefined) drillCache.set(key, (v = scriptOf(host.cardConfig(deck, type))?.ratings === false));
    return v;
  };
  let dueToday = 0, dueTomorrow = 0;
  withResultDecks(selection, dueRows, () => {
    for (const r of dueRows) {
      if (isDrill(r.deck, r.type)) continue;
      const ms = new Date(r.due).getTime();
      if (ms < b1) dueToday++; else if (ms < b2) dueTomorrow++;
    }
  });
  return {
    today: { ...todayStats, runs: todayRuns, day: todayKeyStr },
    days: [...byDay.entries()].sort().map(([day, v]) => ({ day, ...v })),
    streak,
    forecast: [{ day: todayKeyStr, due: dueToday }, { day: dayKey(dayAt(1)), due: dueTomorrow }],
  };
}

/**
 * Overview numbers for a deck or search. `days` sets the activity window (heatmap, ratings,
 * verdicts); true retention always looks at the last 30 days; the forecast covers 30 days.
 */
export function computeStats(host: StatsHost, scope: StudyScope = {}, days = 30) {
  days = Math.max(1, Math.min(3660, Math.floor(Number(days) || 30)));
  const selection = host.scopeWhere(scope);
  const read = () => readStats(host, scope, days, selection);
  return scope.deck ? read() : selection.withDeckRead(read);
}

function readStats(host: StatsHost, scope: StudyScope, days: number, selection: QueueScope) {
  const { where, params, cfg } = selection;
  const from = "FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id";
  const t = now();
  const dayHour = host.dayStartHour();
  const today = host.dayStart(t, dayHour);
  // Share FSRS engines across decks with identical scheduling parameters within this snapshot.
  const deckEngines = new Map<string, ReturnType<typeof sched.engine>>();
  const cfgEngines = new Map<string, ReturnType<typeof sched.engine>>();
  const engOf = (deck: string) => {
    let eng = deckEngines.get(deck);
    if (!eng) {
      const c = host.configFor(deck);
      const ck = JSON.stringify([c.desiredRetention, c.maximumInterval, c.enableFuzz, c.enableShortTerm, c.learningSteps, c.relearningSteps, c.weights ?? null]);
      eng = cfgEngines.get(ck) ?? (cfgEngines.set(ck, (eng = sched.engine(c))), eng);
      deckEngines.set(deck, eng);
    }
    return eng;
  };
  // A card's type can pick the scheduler when its deck doesn't, so the kind goes by deck and type.
  const scriptOf = scriptReader(host);
  const kinds = new Map<string, { kind: "fsrs" | "rated" | "drill"; def: SchedulerDef | null }>();
  const kindOf = (deck: string, type: string) => {
    const key = `${deck}\0${type}`;
    if (!kinds.has(key)) {
      const def = scriptOf(host.cardConfig(deck, type));
      kinds.set(key, { kind: !def ? "fsrs" : def.ratings === false ? "drill" : "rated", def });
    }
    return kinds.get(key)!;
  };
  const onScript = (deck: string, type: string) => kindOf(deck, type).kind !== "fsrs";
  const metricTypes = new Map<string, boolean>();
  const hasMetrics = (type: string) => {
    if (!metricTypes.has(type)) metricTypes.set(type, !!typeMetrics(host, type));
    return metricTypes.get(type)!;
  };
  const everything = host.db.all<StatsCard>(
    `SELECT c.id, c.item_id, c.state, c.due, c.stability, c.difficulty, c.reps, c.last_review, c.sched_state,
            d.name AS deck, i.tags, i.type ${from} WHERE ${where}`, ...params,
  );
  const all = everything.filter((c) => !onScript(c.deck, c.type));
  // Card states and maturity are FSRS's; a script scheduler's cards are counted in `schedulers`.
  const states = { total: all.length, new: 0, learning: 0, review: 0, mature: 0 };
  for (const c of all) {
    if (c.state === 0) states.new++;
    else if (c.state === 1 || c.state === 3) states.learning++;
    else if (c.state === 2) {
      states.review++;
      if (c.stability >= 21) states.mature++;
    }
  }
  const dayKey = makeDayKeyFn(host, today, dayHour);
  // Calendar days can be 23 or 25 hours long, so step by date, not by 24 h.
  const dayAt = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, dayHour);
  const since = dayAt(-(days - 1));
  const since30 = dayAt(-29);
  const windowStart = since < since30 ? since : since30;
  const streakDays = new Set<string>();
  const rv = host.db.all(`SELECT r.ts, r.rating, r.state, r.duration_ms, d.name AS deck, i.type ${reviewFrom} WHERE r.ts >= ? AND r.practice = 0 AND ${where}`, iso(windowStart), ...params);
  // A quiet window isn't a first visit. Imports may keep scheduling without a log;
  // resetting a card does the opposite. Count unrated runs, but not practice ratings.
  const hasStudyHistory = rv.length > 0 || everything.some((c) => c.reps > 0 || !!c.last_review)
    || !!host.db.get(`SELECT 1 ${reviewFrom} WHERE r.practice = 0 AND ${where} LIMIT 1`, ...params);
  // Pass rates only count rated reviews; a drill's answers (rating 0) are runs, measured in its own metrics.
  // Retention is FSRS's: a script scheduler's pass rate is reported per scheduler.
  const byDay = new Map<string, DayBucket>();
  const ratings = { again: 0, hard: 0, good: 0, easy: 0 };
  const RN = ["", "again", "hard", "good", "easy"] as const;
  const todayStats = { reviews: 0, again: 0, ms: 0, new: 0 };
  let reviewed = 0, passed = 0, reviewed30 = 0, passed30 = 0;
  const sinceIso = iso(since), since30Iso = iso(since30), todayIso = iso(today);
  const todayRuns = { runs: 0 };
  for (const r of rv) {
    if (!Number.isFinite(Date.parse(r.ts))) continue;
    const dur = clampMs(r.duration_ms);
    const fsrs = kindOf(r.deck, r.type).kind === "fsrs";
    if (fsrs && r.ts >= since30Iso && r.state === 2 && r.rating >= 1) {
      reviewed30++;
      if (r.rating > 1) passed30++;
    }
    if (r.ts >= todayIso) {
      if (r.rating === 0) todayRuns.runs++; else todayStats.reviews++;
      if (r.rating === 1) todayStats.again++;
      if (r.state === 0 && r.rating >= 1) todayStats.new++;
      todayStats.ms += dur;
    }
    const k = dayKey(r.ts);
    streakDays.add(k);
    if (r.ts < sinceIso) continue;
    tallyDay(byDay, k, r.rating, dur);
    if (r.rating >= 1 && r.rating <= 4) ratings[RN[r.rating] as keyof typeof ratings]++;
    if (fsrs && r.state === 2 && r.rating >= 1) {
      reviewed++;
      if (r.rating > 1) passed++;
    }
  }
  const streak = currentStreak(host.db, selection, streakDays, Math.max(days, 30), dayAt, dayKey);

  // Grading verdicts from answered attempts (practice included: a verdict is a verdict).
  const verdicts = { correct: 0, partial: 0, incorrect: 0, ungraded: 0 };
  const at = host.db.all(`SELECT a.grade FROM attempts a JOIN cards c ON c.id = a.card_id JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE a.ts >= ? AND ${where}`, sinceIso, ...params);
  for (const a of at) {
    const v = parse<Grade>(a.grade, {} as Grade).verdict;
    if (v && v in verdicts) verdicts[v as keyof typeof verdicts]++;
  }

  // Forecast: cards land on their study day, overdue ones (due on an earlier day) on today, as the queue
  // counts them. A drill is always ready by design, so it stays out:
  // it's counted as `ready` in its scheduler's summary instead.
  const forecast: { day: string; due: number }[] = [];
  const dueRows = everything.filter((c) => c.state !== 0 && kindOf(c.deck, c.type).kind !== "drill");
  const bounds = Array.from({ length: 31 }, (_, i) => dayAt(i).getTime());
  const buckets = new Array(30).fill(0);
  let overdue = 0;
  const dueByDeck = new Map<string, number>();
  for (const r of dueRows) {
    const ms = new Date(r.due).getTime();
    if (ms < bounds[0]) overdue++;
    if (ms < bounds[1]) {
      buckets[0]++;
      dueByDeck.set(r.deck, (dueByDeck.get(r.deck) ?? 0) + 1);
    }
    else for (let i = 1; i < 30; i++) if (ms < bounds[i + 1]) { buckets[i]++; break; }
  }
  // Per deck, each deck's own cards only (not its subdecks): a client adds subtrees up itself.
  const perDeck = new Map<string, { deck: string; cards: number; new: number; learning: number; review: number; mature: number; seen: number; recall: number | null; due: number; scripted: number }>();
  const deckRow = (deck: string) => {
    let e = perDeck.get(deck);
    if (!e) perDeck.set(deck, (e = { deck, cards: 0, new: 0, learning: 0, review: 0, mature: 0, seen: 0, recall: null, due: dueByDeck.get(deck) ?? 0, scripted: 0 }));
    return e;
  };
  for (const c of everything) if (onScript(c.deck, c.type)) deckRow(c.deck).scripted++;
  for (let i = 0; i < 30; i++) forecast.push({ day: dayKey(dayAt(i)), due: buckets[i] });

  // Predicted recall now, with each card's own deck settings (weights can differ per deck).
  // Recall, stability and the forgetting curve are FSRS's predictions; cards on another scheduler have none.
  const byTag = new Map<string, { n: number; r: number }>();
  const tree = new Map<string, { cards: number; seen: number; r: number; direct: boolean }>();
  const STAB = [1, 3, 7, 21, 60, 180, Infinity];
  const stability = STAB.map((upTo) => ({ upTo: Number.isFinite(upTo) ? upTo : null, cards: 0 }));
  const recallBins = new Array(10).fill(0);
  const difficulty = new Array(10).fill(0);
  const studied: MemoryCard[] = [];
  let rSum = 0, seenN = 0;
  for (const c of all) {
    // A non-new card without a review timestamp counts as zero in rollups, not in the curve.
    let r = c.state === 0 ? null : 0;
    if (c.state !== 0 && c.last_review) {
      const last = new Date(c.last_review);
      if (Number.isFinite(last.getTime()) && Number.isFinite(c.stability) && c.stability > 0) {
        const memory = { last, stability: +c.stability.toFixed(8), engine: engOf(c.deck) };
        studied.push(memory);
        const val = recallAt(memory, t);
        r = Number.isFinite(val) ? Math.min(1, Math.max(0, val)) : 0;
        const stabIdx = STAB.findIndex((u) => c.stability < u);
        stability[stabIdx >= 0 ? stabIdx : stability.length - 1].cards++;
        recallBins[Math.min(9, Math.max(0, Math.floor(r * 10)))]++;
        if (Number.isFinite(c.difficulty) && c.difficulty > 0) difficulty[Math.min(9, Math.max(0, Math.floor(c.difficulty) - 1))]++;
      }
    }
    if (r != null) {
      rSum += r;
      seenN++;
    }
    const dr = deckRow(c.deck);
    dr.cards++;
    if (c.state === 0) dr.new++;
    else if (c.state === 1 || c.state === 3) dr.learning++;
    else if (c.state === 2) {
      dr.review++;
      if (c.stability >= 21) dr.mature++;
    }
    if (r != null) {
      dr.seen++;
      dr.recall = (dr.recall ?? 0) + r;
    }
    const tags = parse<string[]>(c.tags, []);
    const credited = new Set<string>();
    for (const tag of tags) {
      if (r != null) {
        const e = byTag.get(tag) ?? { n: 0, r: 0 };
        e.n++;
        e.r += r;
        byTag.set(tag, e);
      }
      const parts = tag.split("::");
      for (let i = 1; i <= parts.length; i++) {
        const key = parts.slice(0, i).join("::");
        const node = tree.get(key) ?? { cards: 0, seen: 0, r: 0, direct: false };
        if (i === parts.length) node.direct = true;
        // A card tagged a::b and a::c counts once under a.
        if (!credited.has(key)) {
          credited.add(key);
          node.cards++;
          if (r != null) {
            node.seen++;
            node.r += r;
          }
        }
        tree.set(key, node);
      }
    }
  }
  const tagTree = [...tree.entries()]
    .map(([tag, v]) => ({ tag, depth: tag.split("::").length - 1, direct: v.direct, cards: v.cards, seen: v.seen, recall: v.seen ? v.r / v.seen : null }))
    .sort((a, b) => a.tag.localeCompare(b.tag));

  // Missing timestamps add zero to rSum but don't enter the curve's denominator.
  const CURVE = [0, 1, 2, 3, 4, 5, 6, 7, 9, 11, 13, 15, 18, 21, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90];
  const curve = studied.length
    ? CURVE.map((d) => {
        if (d === 0) return { days: d, recall: rSum / studied.length };
        const at = new Date(t.getTime() + d * 86400_000);
        let sum = 0;
        for (const card of studied) sum += recallAt(card, at);
        return { days: d, recall: sum / studied.length };
      })
    : [];

  // When the learner studies: reviews and pass rate per hour of the day, over the window.
  // `reviews` counts every answer; the pass rate is over `rated` ones (a drill run has no rating).
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, reviews: 0, rated: 0, passed: 0 }));
  // Weekly pass rate on review cards and weekly volume, oldest first.
  const weekCount = Math.ceil(days / 7);
  const weeks = Array.from({ length: weekCount }, () => ({ reviews: 0, reviewed: 0, passed: 0, ms: 0 }));
  const weekOf = new Map<string, number>();
  for (let i = 0; i < days; i++) weekOf.set(dayKey(dayAt(-i)), weekCount - 1 - Math.floor(i / 7));
  for (const r of rv) {
    if (r.ts < sinceIso) continue;
    const at = new Date(r.ts);
    if (!Number.isFinite(at.getTime())) continue;
    const h = hours[at.getHours()];
    h.reviews++;
    if (r.rating >= 1) {
      h.rated++;
      if (r.rating > 1) h.passed++;
    }
    const w = weekOf.get(dayKey(r.ts));
    if (w === undefined) continue;
    weeks[w].reviews++;
    weeks[w].ms += clampMs(r.duration_ms);
    if (kindOf(r.deck, r.type).kind === "fsrs" && r.state === 2 && r.rating >= 1) {
      weeks[w].reviewed++;
      if (r.rating > 1) weeks[w].passed++;
    }
  }
  // Longest run of consecutive study days inside the window.
  let bestStreak = 0;
  for (let i = -(days - 1), run = 0; i <= 0; i++) {
    run = byDay.has(dayKey(dayAt(i))) ? run + 1 : 0;
    bestStreak = Math.max(bestStreak, run);
  }

  const schedulers = schedulerSummary(everything, rv, kindOf, t, sinceIso, dayAt(1));

  return {
    /** Any study history in this scope, independent of the activity window. */
    hasStudyHistory,
    /** FSRS cards by state (a script scheduler's cards are in `schedulers`). */
    cards: states,
    /** Pass rate on review-state cards over the whole window. */
    retention: reviewed ? passed / reviewed : null,
    /** Pass rate on review-state cards over the last 30 days. */
    trueRetention: { days: 30, reviewed: reviewed30, passed: passed30, rate: reviewed30 ? passed30 / reviewed30 : null },
    recall: seenN ? rSum / seenN : null,
    days: [...byDay.entries()].sort().map(([day, v]) => ({ day, ...v })),
    forecast,
    overdue,
    tags: [...byTag.entries()].map(([tag, v]) => ({ tag, cards: v.n, recall: v.r / v.n })).sort((a, b) => a.tag.localeCompare(b.tag)),
    /** Every tag with its ancestors: a card under a::b also counts toward a. */
    tagTree,
    /** One row per deck with cards in scope, its own cards only: FSRS states, mean recall over seen cards,
     *  cards due before tomorrow, and how many cards follow a script scheduler instead. */
    decks: [...perDeck.values()].map((d) => ({ ...d, recall: d.seen ? d.recall! / d.seen : null })).sort((a, b) => a.deck.localeCompare(b.deck)),
    today: { ...todayStats, ...todayRuns, day: dayKey(today) },
    ratings,
    verdicts,
    streak,
    bestStreak,
    /** Studied cards by stability (days; `upTo` is the exclusive upper bound, null = no bound). */
    stability,
    /** Studied cards by predicted recall now, in tenths: [0-10%, 10-20%, ...]. */
    recallBins,
    /** Studied cards by FSRS difficulty 1..10, one bucket per point. */
    difficulty,
    /** Mean predicted recall of the studied cards if nothing were reviewed for `days` more days. */
    curve,
    desiredRetention: cfg.desiredRetention,
    hours,
    /** Weekly volume and pass rate on review cards, oldest week first; the last week ends today. */
    weeks: weeks.map((w) => ({ ...w, rate: w.reviewed ? w.passed / w.reviewed : null })),
    window: { days, from: dayKey(since), to: dayKey(today) },
    deadline: scope.deck ? (cfg.deadline ?? null) : null,
    deadlineMargin: cfg.deadlineMargin,
    /** The scope's own scheduler (a deck's, or the one all its cards follow), or null for "all decks". */
    scheduler: scope.deck ? (schedulers.length === 1 ? schedulers[0].id : cfg.scheduler) : null,
    /** Every scheduler with cards in scope, FSRS first: how many cards, what's due, and what its state says. */
    schedulers,
    /** Cards whose results are measurements: every graded attempt's numbers over time. */
    // Measured cards: drills, and any card whose type declares metrics. A rated script's cards (Leitner)
    // are reviews like FSRS's, not measurements, so they don't get a chart each.
    practice: practiceStats(host, everything.filter((c) => kindOf(c.deck, c.type).kind === "drill" || hasMetrics(c.type)), sinceIso, dayHour),
  };
}
