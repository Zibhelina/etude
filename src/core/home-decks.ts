import type { Etude } from "./engine.ts";
import type { CardRow, DeckSkinBundle } from "./model.ts";
import { withQueueSnapshot } from "./queue-source.ts";
import { recallAt } from "./engine-stats.ts";
import * as sched from "./scheduler.ts";
import { deckParts, parse } from "./util.ts";
import type { HomeDeckRow, HomeSummary } from "./home.ts";

export type RootAgg = {
  id: string;
  name: string;
  leaf: string;
  icon: string | null;
  skin: string | null;
  skinBundle: DeckSkinBundle | null;
  mode: "study" | "watch";
  cards: number;
  unseen: number;
  rawNew: number;
  dueLearning: number;
  rawReview: number;
  overdueReview: number;
  tomorrowDue: number;
  doneNew: number;
  doneRev: number;
  cappedDue: number;
  lastMutationAt: string | null;
  createdToday: boolean;
};

interface DeckWindow {
  todayKey: string;
  nowIso: string;
  dayStartIso: string;
  tomorrowIso: string;
  dayAfterTomorrowIso: string;
  aheadIso: string;
  cacheable: boolean;
}

export function readHomeDecks(etude: Etude, window: DeckWindow) {
  const { todayKey, nowIso, dayStartIso, tomorrowIso, dayAfterTomorrowIso, aheadIso, cacheable } = window;
  const db = etude.db;
  const deckRows = db.all<{ id: number; name: string; icon: string | null; config: string; preset_id: string | null }>(
    "SELECT id, name, icon, config, preset_id FROM decks WHERE archived = 0 ORDER BY position IS NULL, position, name COLLATE NOCASE",
  );
  const deckById = new Map<number, (typeof deckRows)[number]>();
  const deckByName = new Map<string, (typeof deckRows)[number]>();
  const deckMode = new Map<string, "study" | "watch">();
  let hasExamDeadline = false;
  for (const d of deckRows) {
    deckById.set(d.id, d);
    deckByName.set(d.name, d);
    const cfg = etude.configFor(d.name);
    deckMode.set(d.name, cfg.mode);
    if (cfg.deadline) hasExamDeadline = true;
  }

  // Single items JOIN cards scan computes both deck occupancy (including suspended/buried/locked cards)
  // and active due/unseen aggregates per deck.
  const cardAgg = db.all<{
    deck_id: number;
    total: number;
    unseen: number;
    due_new: number;
    due_learn: number;
    due_review: number;
    overdue_review: number;
    tomorrow_due: number;
    last_created: string | null;
    last_updated: string | null;
  }>(
    `SELECT i.deck_id,
            SUM(CASE WHEN c.suspended = 0 AND (c.buried_until IS NULL OR c.buried_until <= ?) THEN 1 ELSE 0 END) AS total,
            SUM(CASE WHEN c.suspended = 0 AND (c.buried_until IS NULL OR c.buried_until <= ?) AND c.state = 0 THEN 1 ELSE 0 END) AS unseen,
            SUM(CASE WHEN c.suspended = 0 AND (c.buried_until IS NULL OR c.buried_until <= ?) AND c.state = 0 AND c.due <= ? THEN 1 ELSE 0 END) AS due_new,
            SUM(CASE WHEN c.suspended = 0 AND (c.buried_until IS NULL OR c.buried_until <= ?) AND c.state IN (1, 3) AND c.due <= ? THEN 1 ELSE 0 END) AS due_learn,
            SUM(CASE WHEN c.suspended = 0 AND (c.buried_until IS NULL OR c.buried_until <= ?) AND c.state = 2 AND c.due < ? THEN 1 ELSE 0 END) AS due_review,
            SUM(CASE WHEN c.suspended = 0 AND (c.buried_until IS NULL OR c.buried_until <= ?) AND c.state = 2 AND c.due < ? THEN 1 ELSE 0 END) AS overdue_review,
            SUM(CASE WHEN c.suspended = 0 AND (c.buried_until IS NULL OR c.buried_until <= ?) AND c.state = 2 AND c.due >= ? AND c.due < ? THEN 1 ELSE 0 END) AS tomorrow_due,
            MAX(CASE WHEN c.suspended = 0 AND (c.buried_until IS NULL OR c.buried_until <= ?) THEN i.created END) AS last_created,
            MAX(CASE WHEN c.suspended = 0 AND (c.buried_until IS NULL OR c.buried_until <= ?) THEN i.updated END) AS last_updated
     FROM cards c
     JOIN items i ON i.id = c.item_id
     JOIN decks d ON d.id = i.deck_id
     WHERE i.archived = 0
       AND d.archived = 0
     GROUP BY i.deck_id`,
    nowIso,
    nowIso,
    nowIso, nowIso,
    nowIso, aheadIso,
    nowIso, tomorrowIso,
    nowIso, dayStartIso,
    nowIso, tomorrowIso, dayAfterTomorrowIso,
    nowIso,
    nowIso,
  );

  // A quiet queue is not an empty collection. Include suspended, buried and locked
  // cards here, and don't suggest a parent whose descendants already have content.
  const occupied = new Set<string>();
  const studyNames: string[] = [];
  let watchDeck: string | null = null;
  for (const { deck_id } of cardAgg) {
    const deck = deckById.get(deck_id);
    if (!deck) continue;
    if (deckMode.get(deck.name) === "study") studyNames.push(deck.name);
    else watchDeck ??= deck.name;
    let name = deck.name;
    while (name && !occupied.has(name)) {
      occupied.add(name);
      name = name.slice(0, Math.max(0, name.lastIndexOf("::")));
    }
  }
  const hasStudyCards = studyNames.length > 0;
  const studyDeck = studyNames.length === 1 ? studyNames[0] : null;
  // The live deck tree shares queue calculation with Study, including prerequisites,
  // per-face and adaptive limits. Historical projections use the supplied clock.
  const snapshot = cacheable ? withQueueSnapshot(etude, new Date(nowIso), () => etude.deckTree()) : undefined;
  const live = new Map((snapshot?.value ?? []).map((d) => [d.name, d]));
  const empty = deckRows.filter((d) => deckMode.get(d.name) === "study" && !occupied.has(d.name) && !live.get(d.name)?.examples);

  const todayRevByDeck = new Map<number, { doneNew: number; doneRev: number; lastTs: string | null }>();
  for (const r of db.all<{ deck_id: number; done_new: number; done_rev: number; last_ts: string | null }>(
    `SELECT i.deck_id,
            SUM(CASE WHEN r.state = 0 THEN 1 ELSE 0 END) AS done_new,
            SUM(CASE WHEN r.state = 2 THEN 1 ELSE 0 END) AS done_rev,
            MAX(r.ts) AS last_ts
     FROM reviews r
     JOIN cards c ON c.id = r.card_id
     JOIN items i ON i.id = c.item_id
     JOIN decks d ON d.id = i.deck_id
     WHERE r.practice = 0 AND r.ts >= ? AND i.archived = 0 AND d.archived = 0
     GROUP BY i.deck_id`,
    dayStartIso,
  )) {
    todayRevByDeck.set(r.deck_id, {
      doneNew: Number(r.done_new ?? 0),
      doneRev: Number(r.done_rev ?? 0),
      lastTs: r.last_ts ?? null,
    });
  }

  // Group into top-level decks so subdecks fold cleanly into their parent row without double-counting.
  const rootNameOf = (name: string): string => {
    const parts = deckParts(name);
    for (let i = 1; i <= parts.length; i++) {
      const candidate = parts.slice(0, i).join("::");
      if (deckByName.has(candidate) && deckMode.get(candidate) === deckMode.get(name)) return candidate;
    }
    return name;
  };

  const roots = new Map<string, RootAgg>();
  for (const d of deckRows) {
    const rootName = rootNameOf(d.name);
    if (!roots.has(rootName)) {
      const rootRow = deckByName.get(rootName) ?? d;
      const rootCfg = parse<Pick<HomeDeckRow, "skin" | "skinBundle">>(rootRow.config, {});
      roots.set(rootName, {
        id: String(rootRow.id),
        name: rootName,
        leaf: deckParts(rootName).at(-1) ?? rootName,
        icon: rootRow.icon ?? null,
        skin: rootCfg.skin ?? null,
        skinBundle: rootCfg.skinBundle ?? null,
        mode: deckMode.get(rootName) ?? "study",
        cards: 0,
        unseen: 0,
        rawNew: 0,
        dueLearning: 0,
        rawReview: 0,
        overdueReview: 0,
        tomorrowDue: 0,
        doneNew: 0,
        doneRev: 0,
        cappedDue: 0,
        lastMutationAt: null,
        createdToday: false,
      });
    }
  }

  for (const a of cardAgg) {
    const d = deckById.get(a.deck_id);
    if (!d) continue;
    const mode = deckMode.get(d.name) ?? "study";
    const root = roots.get(rootNameOf(d.name));
    if (!root) continue;
    root.cards += Number(a.total ?? 0);
    root.unseen += Number(a.unseen ?? 0);
    if (mode !== "watch") {
      root.rawNew += Number(a.due_new ?? 0);
      root.dueLearning += Number(a.due_learn ?? 0);
      root.rawReview += Number(a.due_review ?? 0);
      root.overdueReview += Number(a.overdue_review ?? 0);
      root.tomorrowDue += Number(a.tomorrow_due ?? 0);
    }
    if (a.last_updated && (!root.lastMutationAt || a.last_updated > root.lastMutationAt)) root.lastMutationAt = a.last_updated;
    if (a.last_created && a.last_created >= dayStartIso) root.createdToday = true;
  }

  for (const [deckId, rev] of todayRevByDeck.entries()) {
    const d = deckById.get(deckId);
    if (!d) continue;
    const root = roots.get(rootNameOf(d.name));
    if (!root) continue;
    root.doneNew += rev.doneNew;
    root.doneRev += rev.doneRev;
    if (rev.lastTs && (!root.lastMutationAt || rev.lastTs > root.lastMutationAt)) root.lastMutationAt = rev.lastTs;
  }

  let dueReview = 0;
  let dueLearning = 0;
  let dueNew = 0;
  let overdueReview = 0;
  let overdueDeckCount = 0;
  let tomorrowDue = 0;
  let totalStudyCards = 0;
  const dueDeckRows: HomeDeckRow[] = [];
  const tomorrowDeckRows: HomeDeckRow[] = [];

  for (const r of roots.values()) {
    if (r.mode === "watch") continue;
    totalStudyCards += r.cards;
    const cfg = etude.configFor(r.name);
    const activeLimits = cfg.todayLimits && cfg.todayLimits.day === todayKey ? cfg.todayLimits : null;
    const revLimit = activeLimits?.reviewsPerDay ?? cfg.reviewsPerDay;
    const newLimit = activeLimits?.newPerDay ?? cfg.newPerDay;

    const queue = live.get(r.name);
    if (queue) r.dueLearning = queue.learningSoon;
    // Live queues already account for spent limits, adaptive pace and placement checks.
    const revCap = queue?.review ?? Math.min(r.rawReview, Math.max(0, revLimit - r.doneRev));
    let newRoom = Math.max(0, newLimit - r.doneNew);
    if (!cfg.newCardsIgnoreReviewLimit) {
      newRoom = Math.min(newRoom, Math.max(0, revLimit - r.doneRev - revCap - r.doneNew));
    }
    const newCap = queue?.new ?? Math.min(r.rawNew, newRoom);
    const totalDue = revCap + r.dueLearning + newCap;
    r.cappedDue = totalDue;

    dueReview += revCap;
    dueLearning += r.dueLearning;
    dueNew += newCap;
    overdueReview += r.overdueReview;
    if (r.overdueReview > 0) overdueDeckCount++;
    tomorrowDue += r.tomorrowDue;

    if (totalDue > 0) {
      dueDeckRows.push({
        id: r.id,
        name: r.name,
        leaf: r.leaf,
        icon: r.icon,
        skin: r.skin,
        ...(r.skinBundle ? { skinBundle: r.skinBundle } : {}),
        due: totalDue,
        new: newCap,
        learning: r.dueLearning,
        review: revCap,
        cards: r.cards,
        mode: r.mode,
      });
    }
    if (r.tomorrowDue > 0) {
      tomorrowDeckRows.push({
        id: r.id,
        name: r.name,
        leaf: r.leaf,
        icon: r.icon,
        skin: r.skin,
        ...(r.skinBundle ? { skinBundle: r.skinBundle } : {}),
        due: r.tomorrowDue,
        new: 0,
        learning: 0,
        review: r.tomorrowDue,
        cards: r.cards,
        mode: r.mode,
      });
    }
  }

  dueDeckRows.sort((a, b) => b.due - a.due || a.name.localeCompare(b.name));
  tomorrowDeckRows.sort((a, b) => b.due - a.due || a.name.localeCompare(b.name));
  const dueTotal = dueReview + dueLearning + dueNew;

  return {
    queueRows: snapshot?.rows, roots, rootNameOf, deckMode, deckByName, live, empty, hasExamDeadline, hasStudyCards, studyDeck, watchDeck,
    dueTotal, dueReview, dueLearning, dueNew, overdueReview, overdueDeckCount, tomorrowDue,
    dueDeckRows, tomorrowDeckRows, totalStudyCards,
  };
}

/** Up to 15 due reviews ordered by descending retrievability. */
export function homeWarmup(etude: Etude, t: Date, tomorrowIso: string, decks: ReturnType<typeof readHomeDecks>) {
  const { roots, rootNameOf, deckMode } = decks;
  const db = etude.db;
  const nowIso = t.toISOString();
  type Review = Pick<CardRow, "id" | "state" | "due" | "stability" | "last_review"> & { deck: string; type: string };
  // Historical projections and an already cached deck tree have no live rows to borrow.
  const rows = decks.queueRows ?? db.all<Review>(
    `SELECT c.id, c.state, c.due, c.stability, c.last_review, i.type, d.name AS deck
     FROM cards c
     JOIN items i ON i.id = c.item_id
     JOIN decks d ON d.id = i.deck_id
     WHERE c.state = 2
       AND c.suspended = 0
       AND i.archived = 0
       AND d.archived = 0
       AND (c.buried_until IS NULL OR c.buried_until <= ?)
       AND c.due < ?`,
    nowIso,
    tomorrowIso,
  );
  const engines = new Map<string, ReturnType<typeof sched.engine>>();
  const top15: { c: Review; r: number }[] = [];
  for (const c of rows) {
    if (c.state !== 2 || c.due >= tomorrowIso || deckMode.get(c.deck) === "watch") continue;
    let r = 1;
    if (c.last_review) {
      const last = new Date(c.last_review);
      if (Number.isFinite(last.getTime()) && Number.isFinite(c.stability) && c.stability > 0) {
        const key = `${c.deck}\0${c.type}`;
        let engine = engines.get(key);
        if (!engine) {
          engine = sched.engine(etude.cardConfig(c.deck, c.type));
          engines.set(key, engine);
        }
        const val = recallAt({ last, stability: +c.stability.toFixed(8), engine }, t);
        r = Number.isFinite(val) ? val : 1;
      }
    }
    // The old cards_due scan broke ties by rowid. Keep at most 15 candidates in that order.
    let i = top15.length;
    while (i > 0) {
      const prev = top15[i - 1];
      if ((prev.r - r || c.due.localeCompare(prev.c.due) || c.id - prev.c.id) >= 0) break;
      i--;
    }
    if (i < 15) {
      top15.splice(i, 0, { c, r });
      if (top15.length > 15) top15.pop();
    }
  }
  const byRoot = new Map<string, number>();
  for (const { c } of top15) {
    const rootName = rootNameOf(c.deck);
    byRoot.set(rootName, (byRoot.get(rootName) ?? 0) + 1);
  }
  return [...byRoot.entries()]
    .map(([rootName, cnt]): HomeDeckRow => {
      const r = roots.get(rootName);
      return {
        id: r?.id ?? rootName,
        name: rootName,
        leaf: r?.leaf ?? deckParts(rootName).at(-1) ?? rootName,
        icon: r?.icon ?? null,
        skin: r?.skin ?? null,
        ...(r?.skinBundle ? { skinBundle: r.skinBundle } : {}),
        due: cnt,
        new: 0,
        learning: 0,
        review: cnt,
        cards: r?.cards ?? cnt,
        mode: "study",
      };
    })
    .sort((a, b) => b.due - a.due || a.name.localeCompare(b.name));
}

export function untouchedDeck(roots: Map<string, RootAgg>) {
  let hasUntouchedDeck: HomeSummary["progress"]["hasUntouchedDeck"] = null;
  for (const r of roots.values()) {
    if (r.mode === "watch" && r.cards > 0) {
      hasUntouchedDeck = { name: r.name, leaf: r.leaf, mode: "watch" };
      break;
    }
    if (r.unseen > 0) {
      hasUntouchedDeck ??= { name: r.name, leaf: r.leaf, mode: r.mode };
    }
  }
  return hasUntouchedDeck;
}
