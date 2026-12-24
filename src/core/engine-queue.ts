import { EtudeError } from "./errors.ts";
import { scriptReader, type DeckReadAccess } from "./engine-config.ts";
import type { SchedulerDef, PresetConfig } from "./model.ts";
import * as sched from "./scheduler.ts";
import { type Adaptive, placementSession } from "./adaptive.ts";
import type { Prereqs } from "./prereqs.ts";
import { hashString, interleave, parse } from "./util.ts";
import type { QueueCapabilities, QueueResult, StudyScope, StudyCard } from "./engine-contracts.ts";
import { queueRows, sessionProgress, dailyAnswers, type Candidate, type QueueScope, type QueueSource, type QueueRow } from "./queue-source.ts";
import { optionalType } from "./engine-types.ts";

export interface QueueHost {
  engine: QueueCapabilities & DeckReadAccess;
  scheduledQueue(scope: StudyScope, src?: QueueSource, reportIds?: Set<number>, countsOnly?: boolean): ReturnType<typeof scheduledQueue>;
  scopeWhere(scope: StudyScope): QueueScope;
  adaptive: Pick<Adaptive, "adaptiveRoot" | "placementPick" | "newCards">;
  prereqs: Pick<Prereqs, "root" | "credited" | "plan">;
  leadFirst<T extends { id: number; item_id: string; face: string; type: string }>(news: T[]): T[];
  dueByDay(deck: string, type: string, cache?: Map<string, boolean>): boolean;
  scriptFor(cfg: PresetConfig): SchedulerDef | null;
  countsOf(q: QueueResult): ReturnType<typeof countsOf>;
}

const now = () => new Date();
const iso = (d = now()) => d.toISOString();

export function scopedQueue(host: QueueHost, scope: StudyScope, src?: QueueSource) {
  const ids = scope.allowedCardIds;
  if (ids === undefined) return host.scheduledQueue(scope, src);
  if (!Array.isArray(ids) || ids.length > 1000 || !ids.every((id) => Number.isSafeInteger(id) && id > 0)) {
    throw new EtudeError("allowedCardIds must be an array of at most 1000 positive integer card ids");
  }
  const allowed = new Set(ids);
  // Intersect the finished piles, including placement and study-ahead, so even next's fallback stays in scope.
  const q = host.scheduledQueue(scope, src, allowed);
  const included = (card: QueueRow) => allowed.has(card.id);
  return { ...q, learning: q.learning.filter(included), reviews: q.reviews.filter(included), news: q.news.filter(included) };
}

function requireFull<T extends Candidate>(rows: T[]): asserts rows is (T & QueueRow)[] {
  if (rows.length && !("stability" in rows[0])) throw new Error("Full scheduling state required");
}

function orderReviews(host: QueueHost, reviews: Candidate[], scope: StudyScope, cfg: PresetConfig, t: Date, dayStart: string) {
  const orderByRetrievabilityDesc = scope.warmup || scope.order === "retrievability" || cfg.reviewOrder === "retrievability-desc";
  if (orderByRetrievabilityDesc || cfg.reviewOrder === "retrievability") {
    requireFull(reviews);
    // Cards on a script scheduler have no predicted recall; they sort after FSRS cards, by due.
    const cfgs = new Map<string, PresetConfig>();
    const cfgOf = (c: QueueRow) => {
      const key = `${c.deck}\0${c.type}`;
      if (!cfgs.has(key)) cfgs.set(key, host.engine.cardConfig(c.deck, c.type));
      return cfgs.get(key)!;
    };
    const desc = orderByRetrievabilityDesc;
    const scriptOf = scriptReader(host);
    const R = new Map(reviews.map((c) => [c.id, scriptOf(cfgOf(c)) ? null : (sched.retrievability(c, t, cfgOf(c)) ?? 1)]));
    reviews.sort((a, b) => {
      const ra = R.get(a.id)!, rb = R.get(b.id)!;
      if (ra === null && rb === null) return a.due.localeCompare(b.due);
      if (ra === null) return 1;
      if (rb === null) return -1;
      return (desc ? rb - ra : ra - rb) || a.due.localeCompare(b.due);
    });
  } else if (cfg.reviewOrder === "random") {
    const day = dayStart.slice(0, 10);
    reviews.sort((a, b) => hashString(day + a.id) - hashString(day + b.id));
  } else reviews.sort((a, b) => a.due.localeCompare(b.due));
}

function limitNew<T extends Candidate>(news: T[], cfg: PresetConfig, firsts: { face: string }[], reviewCount: number) {
  let room = Math.max(0, cfg.newPerDay - firsts.length);
  if (!cfg.newCardsIgnoreReviewLimit) {
    room = Math.min(room, Math.max(0, cfg.reviewsPerDay - reviewCount - firsts.length));
  }
  if (Object.keys(cfg.newPerFace).length) {
    // Faces with their own limit take what's left of it today, in the same order; the rest share newPerDay.
    const left = new Map(Object.entries(cfg.newPerFace).map(([face, n]) => [face, n ?? Infinity]));
    for (const r of firsts) if (left.has(r.face)) left.set(r.face, left.get(r.face)! - 1);
    return news.filter((c) => {
      if (room <= 0) return false;
      const n = left.get(c.face);
      if (n !== undefined) {
        if (n <= 0) return false;
        left.set(c.face, n - 1);
      }
      room--;
      return true;
    });
  }
  return news.slice(0, room);
}

/** `reportIds` scopes only the summary, never the candidates or daily-limit accounting. */
export function scheduledQueue(host: QueueHost, scope: StudyScope, src?: QueueSource, reportIds?: Set<number>, countsOnly = false) {
  if (src && (!scope.deck || scope.query || scope.placement || scope.ahead || scope.warmup || scope.noNew || scope.limit != null || scope.order)) src = undefined;
  const t = src?.at ?? now();
  const selection = host.scopeWhere(scope);
  const deck = selection.deck;
  const rows = src ? src.cards(deck!) : queueRows(host.engine.db, selection, t, watchIds(host, deck));
  if (src) {
    const watching = new Map<string, boolean>();
    let kept = 0;
    for (const row of rows) {
      if (!watching.has(row.deck)) watching.set(row.deck, host.engine.configFor(row.deck).mode === "watch");
      if (!watching.get(row.deck)) rows[kept++] = row;
    }
    rows.length = kept;
  }
  return scheduleRows(host, scope, selection, t, rows, src, reportIds, countsOnly);
}

// Exclude inherited Watch modes only from candidates. Progress and daily allowances still count past answers.
function watchIds(host: QueueHost, deck?: string) {
  // Under binary collation ":;" is the exclusive upper bound for the literal "::" prefix.
  const within = deck ? " AND (name = ? OR (name >= ? AND name < ?))" : "";
  const ids: number[] = [];
  for (const d of host.engine.db.all<{ id: number; name: string }>(
    `SELECT id, name FROM decks WHERE archived = 0${within}`, ...(deck ? [deck, deck + "::", deck + ":;"] : []),
  )) {
    if (host.engine.configFor(d.name).mode === "watch") ids.push(d.id);
  }
  return ids;
}

function scheduleRows<T extends Candidate>(host: QueueHost, scope: StudyScope, selection: QueueScope, t: Date, rows: T[], src?: QueueSource, reportIds?: Set<number>, countsOnly = false) {
  const { deck } = selection;
  let cfg = selection.cfg;
  // Review cards are due by study day, like Anki's: one due at any time today (or earlier) is in today's queue
  // from the start of the day. Learning cards keep their exact time (minutes), and new cards their set date.
  const hour = host.engine.settings().dayStartHour;
  const dayStartDate = host.engine.dayStart(t, hour);
  const dayStart = iso(dayStartDate);
  const todayKey = sched.studyDayKey(dayStartDate);
  const tomorrowIso = iso(host.engine.nextDayStart(t, hour));
  const activeTodayLimits = cfg.todayLimits && cfg.todayLimits.day === todayKey ? cfg.todayLimits : null;
  if (activeTodayLimits) {
    cfg = {
      ...cfg,
      ...(activeTodayLimits.newPerDay != null ? { newPerDay: activeTodayLimits.newPerDay } : {}),
      ...(activeTodayLimits.reviewsPerDay != null ? { reviewsPerDay: activeTodayLimits.reviewsPerDay } : {}),
    };
  }
  const { doneNew, doneRev } = sessionProgress(host.engine.db, selection, dayStart, src, reportIds);
  const nowIso = iso(t);
  const aheadIso = iso(new Date(t.getTime() + host.engine.settings().learnAheadMinutes * 60_000));

  const root = deck ? host.adaptive.adaptiveRoot(deck) : null;
  if (scope.placement) {
    requireFull(rows);
    const pick = host.adaptive.placementPick(root, rows, dayStart, placementSession(scope.placement));
    return { learning: [] as typeof rows, reviews: [] as typeof rows, news: pick ? [pick] : [], doneNew, doneRev, cfg, nowIso, nextLater: null as string | null, ahead: false, locked: 0, credited: 0, unlockWith: [] as string[] };
  }

  // Prerequisites: new cards whose needed concepts aren't mastered wait; see prereqs.ts.
  const prereqOn = new Map<string, boolean>();
  const onDeck = (deck: string) => {
    if (!prereqOn.has(deck)) prereqOn.set(deck, host.engine.configFor(deck).prerequisites);
    return prereqOn.get(deck)!;
  };
  const gated = rows.some((c) => onDeck(c.deck));
  const gateRoot = gated && cfg.prerequisites && deck ? host.prereqs.root(deck) : null;
  // Tree counts don't depend on order unless a frontier or per-face limit selects among new cards.
  // A mixed subtree takes its mastery threshold from the first gated card.
  const orderNew = !countsOnly || !!root || (gated && !gateRoot) || Object.keys(cfg.newPerFace).length > 0;
  let locked = 0, credited = 0, unlockWith: string[] = [];
  const gate = (news: T[]): T[] => {
    if (!gated || !news.length) return news;
    const plan = host.prereqs.plan(news, onDeck, gateRoot, gateRoot ? cfg : host.engine.configFor(news.find((c) => onDeck(c.deck))?.deck ?? news[0].deck));
    locked = reportIds ? [...plan.locked].filter((id) => reportIds.has(id)).length : plan.locked.size;
    // The plan's reasons are ranked across the whole deck. Don't suggest unrelated concepts.
    if (locked === plan.locked.size) unlockWith = plan.lockedBy.slice(0, 3);
    const open = news.filter((c) => !plan.locked.has(c.id) && !plan.held.has(c.id));
    return gateRoot && orderNew ? plan.sortNew(open) : open;
  };

  if (scope.ahead) {
    // Study ahead: everything in scope, soonest due first, no daily limits. FSRS scales the gain for an early review.
    const byDue = (a: Candidate, b: Candidate) => a.due.localeCompare(b.due);
    const learning = rows.filter((c) => c.state === 1 || c.state === 3).sort(byDue);
    let reviews = rows.filter((c) => c.state === 2);
    if (!countsOnly && scope.order) orderReviews(host, reviews, scope, cfg, t, dayStart);
    else reviews.sort(byDue);
    if (scope.limit != null && Number.isFinite(scope.limit)) {
      reviews = reviews.slice(0, Math.max(0, Math.floor(scope.limit)));
    }
    const news = scope.noNew || scope.warmup
      ? []
      : host.leadFirst(gate(rows.filter((c) => c.state === 0).sort((a, b) => a.ord - b.ord || a.id - b.id)));
    return { learning, reviews, news, doneNew, doneRev, cfg, nowIso, nextLater: null as string | null, ahead: true, locked, credited, unlockWith };
  }
  const learning = rows.filter((c) => (c.state === 1 || c.state === 3) && c.due <= aheadIso).sort((a, b) => a.due.localeCompare(b.due));
  const byDay = src?.byDay ?? new Map<string, boolean>();
  const reviewDue = (c: Candidate) => (host.dueByDay(c.deck, c.type, byDay) ? c.due < tomorrowIso : c.due <= nowIso);
  let reviews = rows.filter((c) => c.state === 2 && reviewDue(c));
  if (gated && cfg.implicitReviews) {
    // A passing answer to a card that needs this card's concept, after it fell due, stands in for its review.
    const skip = host.prereqs.credited(reviews, onDeck, cfg, nowIso);
    credited = reportIds ? [...skip].filter((id) => reportIds.has(id)).length : skip.size;
    if (skip.size) reviews = reviews.filter((c) => !skip.has(c.id));
  }
  if (!countsOnly) orderReviews(host, reviews, scope, cfg, t, dayStart);
  // Today's answers against the limits. An adaptive deck's limits are for all of it, whichever subdeck is open.
  const limits = root ? host.scopeWhere({ deck: root }) : selection;
  const answered = dailyAnswers(host.engine.db, limits, dayStart, src);
  const doneRevToday = answered.filter((r) => r.state === 2).length;
  if (scope.limit != null && Number.isFinite(scope.limit)) {
    const cap = Math.max(0, Math.floor(scope.limit));
    reviews = reviews.slice(0, scope.warmup ? cap : Math.min(cap, Math.max(0, cfg.reviewsPerDay - doneRevToday)));
  } else {
    reviews = reviews.slice(0, Math.max(0, cfg.reviewsPerDay - doneRevToday));
  }

  // A new card given a later due date (setDue) waits until then.
  let news = scope.warmup || scope.noNew ? [] : rows.filter((c) => c.state === 0 && c.due <= nowIso);
  if (orderNew) {
    if (cfg.newOrder === "random") {
      const day = dayStart.slice(0, 10);
      news.sort((a, b) => hashString(day + a.id) - hashString(day + b.id));
    } else if (cfg.newOrder === "deck") news.sort((a, b) => a.deck.localeCompare(b.deck) || a.ord - b.ord || a.id - b.id);
    else if (cfg.newOrder === "added-desc") news.sort((a, b) => b.ord - a.ord || b.id - a.id);
    else news.sort((a, b) => a.ord - b.ord || a.id - b.id);
  }
  news = gate(news);
  // Adaptive decks: the day's pace, quick checks after a placement (on top of the limits), and the level frontier.
  let firsts = answered.filter((r) => r.state === 0);
  let quick: typeof news = [];
  if (root) {
    requireFull(news);
    ({ cfg, news, quick, firsts } = host.adaptive.newCards(root, cfg, news, firsts));
  }
  if (activeTodayLimits?.newPerDay != null) cfg = { ...cfg, newPerDay: activeTodayLimits.newPerDay };
  news = host.leadFirst(news);
  news = limitNew(news, cfg, firsts, doneRevToday + reviews.length);
  // Quick checks mix in so both piles run out together: a short session still gets new cards.
  if (quick.length) news = interleave(quick, news, answered.filter((r) => r.state === 0).length - firsts.length, firsts.length);

  // A review card due on a later day comes up when that day starts.
  const dueDays = new Map<string, string>();
  let nextLater: string | null = null;
  for (const c of rows) {
    if (reportIds && !reportIds.has(c.id)) continue;
    let due = c.due;
    if (c.state === 2 && host.dueByDay(c.deck, c.type, byDay)) {
      if (due < tomorrowIso) continue;
      const cached = dueDays.get(due);
      if (cached) due = cached;
      else {
        due = iso(host.engine.dayStart(new Date(c.due), hour));
        if (dueDays.size >= 256) dueDays.clear();
        dueDays.set(c.due, due);
      }
    } else if (due <= (c.state === 0 || c.state === 2 ? nowIso : aheadIso)) continue;
    if (nextLater === null || due < nextLater) nextLater = due;
  }
  return { learning, reviews, news, doneNew, doneRev, cfg, nowIso, nextLater, ahead: false, locked, credited, unlockWith };
}

/**
 * New cards less those waiting for their item's lead face (the type's `leadFaces`): while the item has a card
 * on one of those faces that is new and not suspended (buried or not), its other faces' new cards wait.
 */
export function leadFirst<T extends { id: number; item_id: string; face: string; type: string }>(host: QueueHost, news: T[]): T[] {
  const leads = new Map<string, string[]>();
  const leadOf = (type: string) => {
    if (!leads.has(type)) {
      leads.set(type, optionalType(host.engine, type)?.leadFaces ?? []);
    }
    return leads.get(type)!;
  };
  const waiting = news.filter((c) => { const f = leadOf(c.type); return f.length > 0 && !f.includes(c.face); });
  if (!waiting.length) return news;
  const items = [...new Set(waiting.map((c) => c.item_id))], open = new Set<string>();
  for (let k = 0; k < items.length; k += 500) {
    const chunk = items.slice(k, k + 500);
    const rows = host.engine.db.all<{ item_id: string; face: string; type: string }>(
      `SELECT c.item_id, c.face, i.type FROM cards c JOIN items i ON i.id = c.item_id WHERE c.state = 0 AND c.suspended = 0 AND c.item_id IN (${chunk.map(() => "?").join(",")})`,
      ...chunk,
    );
    for (const r of rows) if (leadOf(r.type).includes(r.face)) open.add(r.item_id);
  }
  return open.size ? news.filter((c) => !(open.has(c.item_id) && !leadOf(c.type).includes(c.face))) : news;
}

export function counts(host: QueueHost, scope: StudyScope, src?: QueueSource) {
  if (src && scope.allowedCardIds === undefined) return host.countsOf(host.scheduledQueue(scope, src, undefined, true));
  const read = () => host.countsOf(host.engine.queue(scope, src));
  return scope.deck ? read() : host.engine.withDeckRead(read);
}

export function countsOf(q: ReturnType<typeof scheduleRows>) {
  return {
    new: q.news.length,
    learning: q.ahead ? q.learning.length : q.learning.filter((c) => c.due <= q.nowIso).length,
    learningSoon: q.learning.length,
    review: q.reviews.length,
    doneToday: q.doneNew + q.doneRev,
    nextDue: q.nextLater,
    /** New cards waiting for a needed concept to be mastered (prerequisites on). */
    locked: q.locked,
    /** Due reviews left out today because a dependent card's correct answer exercised them. */
    credited: q.credited,
    /** The unmet concepts holding back the most locked cards, up to three. */
    ...(q.locked ? { unlockWith: q.unlockWith } : {}),
  };
}

/** Chooses the next card. `exclude` avoids showing the card that was just answered twice in a row. */
export function next(host: QueueHost, scope: StudyScope, opts: { exclude?: number } = {}): { card: StudyCard | null; counts: ReturnType<typeof countsOf> } {
  const read = () => pickNext(host, scope, opts);
  return scope.deck ? read() : host.engine.withDeckRead(read);
}

function nextQueue(host: QueueHost, scope: StudyScope) {
  // Deck queues may run adaptive placement. Recall ordering needs the full FSRS state.
  if (scope.deck || scope.placement || scope.warmup || scope.order || scope.allowedCardIds !== undefined) return host.engine.queue(scope);
  const t = now();
  const selection = host.scopeWhere(scope);
  const narrow = selection.cfg.reviewOrder !== "retrievability" && selection.cfg.reviewOrder !== "retrievability-desc";
  const rows = narrow
    ? queueRows(host.engine.db, selection, t, watchIds(host), true)
    : queueRows(host.engine.db, selection, t, watchIds(host), false);
  return scheduleRows(host, scope, selection, t, rows);
}

function pickNext(host: QueueHost, scope: StudyScope, opts: { exclude?: number }) {
  const q = nextQueue(host, scope);
  const counts = countsOf(q);
  const not = (list: Candidate[]) => opts.exclude === undefined ? list : list.filter((c) => c.id !== opts.exclude);
  const learningNow = not(q.ahead ? q.learning : q.learning.filter((c) => c.due <= q.nowIso));
  const reviews = not(q.reviews);
  const news = not(q.news);
  let pick: Candidate | undefined = learningNow[0];
  if (!pick && (reviews.length || news.length)) {
    if (!news.length) pick = reviews[0];
    else if (!reviews.length) pick = news[0];
    else if (q.cfg.newMix === "first") pick = news[0];
    else if (q.cfg.newMix === "last") pick = reviews[0];
    else {
      // Interleave so both piles finish together.
      const newProgress = q.doneNew / (q.doneNew + news.length);
      const revProgress = q.doneRev / (q.doneRev + reviews.length);
      pick = newProgress < revProgress ? news[0] : reviews[0];
    }
  }
  pick ??= not(q.learning)[0];
  // Only the excluded card is left: show it rather than nothing.
  pick ??= q.learning[0] ?? q.reviews[0] ?? q.news[0];
  if (!pick) return { card: null, counts };
  return { card: host.engine.present(pick.id, undefined, { placement: scope.placement }), counts };
}

// ----------------------------------------------------------------- watch

/**
 * The cards a watch session shows, in deck order: one per item (its first face), skipping
 * suspended and archived ones. Watching records nothing.
 */
export function watchList(host: QueueHost, scope: StudyScope): { cardId: number; itemId: string; type: string; deck: string; title: string }[] {
  const { where, params } = host.scopeWhere(scope);
  const rows = host.engine.db.all<{ id: number; item_id: string; type: string; fields: string; deck: string }>(
    `SELECT c.id, c.item_id, i.type, i.fields, d.name AS deck FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE ${where} ORDER BY d.name, i.ord, c.id`,
    ...params,
  );
  return host.engine.withDeckRead(() => {
    const seen = new Set<string>();
    const out: { cardId: number; itemId: string; type: string; deck: string; title: string }[] = [];
    for (const r of rows) {
      if (seen.has(r.item_id)) continue;
      seen.add(r.item_id);
      out.push({ cardId: r.id, itemId: r.item_id, type: r.type, deck: r.deck, title: host.engine.titleOf(r.type, parse(r.fields, {})) });
    }
    return out;
  });
}
