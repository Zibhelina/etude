// Local-first Home summary engine, dwell-filtered visit tracking, and non-destructive FSRS backlog spreading.
// Pure over local SQLite: zero remote network or AI calls, browser/WASM compatible.
import type { Etude } from "./engine.ts";
import type { Db } from "./db.ts";
import { EtudeError } from "./errors.ts";
import { installedEntries } from "./market.ts";
import { accountFor } from "./account.ts";
import type { CardRow, PresetConfig } from "./model.ts";
import * as sched from "./scheduler.ts";
import { parse } from "./util.ts";
import { readHomeDecks, homeWarmup, untouchedDeck } from "./home-decks.ts";
import { HOME_MIN_DWELL_MS, readHomeRecent } from "./home-recent.ts";
import { dayDiff, readHomeTimeline } from "./home-timeline.ts";

export { HOME_MIN_DWELL_MS };

export type HomeState = "blank" | "early" | "seasoned" | "caught_up" | "returning";

export type HomeVisitKind = "deck" | "course" | "page" | "database" | "canvas" | "pdf" | "chat";

const VALID_VISIT_KINDS = new Set<HomeVisitKind>(["deck", "course", "page", "database", "canvas", "pdf", "chat"]);

/** Default daily review goal used to detect a returning-learner backlog (`> 2 * goal`). */
export const DEFAULT_DAILY_REVIEW_GOAL = 25;

/** Strict allowlist of 100% free Market decks surfaced in Home discovery (App Store / Play compliant). */
export const FREE_MARKET_ALLOWLIST = [
  {
    slug: "countries-of-the-world",
    title: "Countries of the World",
    hook: "Interactive map",
    artKey: "countries" as const,
    defaultDeckName: "Countries of the World",
  },
  {
    slug: "periodic-table",
    title: "Periodic Table",
    hook: "Symbols and groups",
    artKey: "periodic" as const,
    defaultDeckName: "Periodic Table",
  },
  {
    slug: "morse-code-letters",
    title: "Morse Code",
    hook: "Listen and tap",
    artKey: "morse" as const,
    defaultDeckName: "Morse Code",
  },
  {
    slug: "flippy-bit",
    title: "Flippy Bit",
    hook: "Binary, arcade style",
    artKey: "flippy" as const,
    defaultDeckName: "Flippy Bit",
  },
] as const;

export interface HomeDeckRow {
  id: string;
  name: string;
  leaf: string;
  icon: string | null;
  skin?: string | null;
  due: number;
  new: number;
  learning: number;
  review: number;
  cards: number;
  mode?: "study" | "watch";
}

export type HomeRecentItem =
  | {
      kind: "deck";
      id: string;
      name: string;
      leaf: string;
      icon: string | null;
      due: number;
      cards: number;
      progressPct: number;
      estimatedMinutes: number;
      mode?: "study" | "watch";
      updatedAt: string;
      createdToday?: boolean;
    }
  | {
      kind: "course";
      id: string;
      title: string;
      progressLabel: string;
      progressPct: number;
      updatedAt: string;
    }
  | {
      kind: "page" | "database";
      id: string;
      title: string;
      icon: string | null;
      heading?: string | null;
      excerpt: string;
      mathPreview?: string | null;
      updatedAt: string;
      createdToday?: boolean;
    }
  | {
      kind: "canvas";
      id: string;
      title: string;
      icon: string | null;
      itemCount: number;
      updatedAt: string;
      createdToday?: boolean;
    }
  | {
      kind: "pdf";
      id: string;
      title: string;
      currentPage: number;
      totalPages: number | null;
      updatedAt: string;
      createdToday?: boolean;
    }
  | {
      kind: "chat";
      id: string;
      title: string;
      preview: string;
      createdCardsCount?: number;
      updatedAt: string;
      createdToday?: boolean;
    };

export type HomeUpcomingItem =
  | { kind: "exam"; id: string; date: string; daysUntil: number; title: string; deck: string; unseen: number; cards: number }
  | { kind: "event"; id: string; date: string; daysUntil: number; timeLabel: string | null; title: string; calendarName: string }
  | { kind: "task"; id: string; date: string; daysUntil: number; title: string; noteId: string; boardTitle: string };

export interface HomeSummary {
  /** Collection origin, not an inference from the current contents. */
  isFreshInstall: boolean;
  writableEmptyDecks: { count: number; soleName: string | null };
  hasStudyCards: boolean;
  hasNotes: boolean;
  hasCalendarEvents: boolean;
  hasArchive: boolean;
  hasHistory: boolean;
  accountSignedIn: boolean;
  lead: "entry" | "study" | "notes" | "agenda" | "watch" | "course" | "archive";
  studyDeck: string | null;
  watchDeck: string | null;
  course: { id: string; name: string } | null;
  canStudyAhead: boolean;
  state: HomeState;
  generatedAt: string;
  greetingName: string | null;
  today: {
    day: string;
    done: number;
    dueReview: number;
    dueLearning: number;
    dueNew: number;
    dueTotal: number;
    overdueReview: number;
    overdueDeckCount: number;
    estimatedMinutes: number;
    dailyReviewGoal: number;
    daysSinceLastReview: number | null;
    tomorrowDue: number;
    topDecks: HomeDeckRow[];
    extraDueDecksCount: number;
    warmupDecks: HomeDeckRow[];
    warmupDeckCount: number;
    tomorrowDecks: HomeDeckRow[];
  };
  progress: {
    activeDays: number;
    activatedPillars: ("decks" | "notes" | "ask" | "calendar" | "types")[];
    totalDecks: number;
    totalCards: number;
    totalNotes: number;
    totalChats: number;
    hasUntouchedDeck: { name: string; leaf: string; mode?: "study" | "watch" } | null;
    latestNote: { id: string; title: string } | null;
  };
  jumpBackIn: HomeRecentItem[];
  upcoming: HomeUpcomingItem[];
  discovery: {
    unactivatedPillars: ("notes" | "calendar" | "ask" | "types")[];
    freeMarketDecks: {
      slug: string;
      title: string;
      hook: string;
      artKey: "countries" | "periodic" | "morse" | "flippy";
      coverUrl: string | null;
      installed: boolean;
      deckName?: string;
    }[];
  };
}

export interface SpreadBacklogResult {
  count: number;
  days: number;
  token: string;
  previous: { cardId: number; due: string; spreadDue?: string; syncDue?: string | null; syncDueAt?: string | null }[];
}

// Local-only Home storage: strictly excluded from `src/core/sync/log.ts` TABLES so older clients never see an unknown sync table.
const HOME_LOCAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS local_home_visits (
  kind       TEXT NOT NULL,
  id         TEXT NOT NULL,
  visited_at TEXT NOT NULL,
  dwell_ms   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (kind, id)
);
CREATE INDEX IF NOT EXISTS local_home_visits_at ON local_home_visits(visited_at DESC);
CREATE TABLE IF NOT EXISTS local_home_spread_undo (
  token      TEXT PRIMARY KEY,
  previous   TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS local_home_spread_undo_at ON local_home_spread_undo(created_at DESC);
`;

export function ensureHomeSchema(db: Db): void {
  db.sql.exec(HOME_LOCAL_SCHEMA);
}

function hasTable(db: Db, name: string): boolean {
  return !!db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name);
}

const UNDO_CAP = 12;
const spreadUndoStore = new WeakMap<Db, Map<string, SpreadBacklogResult["previous"]>>();

function undoMapFor(db: Db): Map<string, SpreadBacklogResult["previous"]> {
  let m = spreadUndoStore.get(db);
  if (!m) {
    m = new Map();
    spreadUndoStore.set(db, m);
  }
  return m;
}

/** Records a genuine visit to a deck, note, canvas, PDF, course, or chat. Ignores passive visits under 10 seconds. */
export function recordHomeVisit(
  etude: Etude,
  input: { kind: string; id: string; dwellMs?: number; mutated?: boolean; now?: Date },
): { recorded: boolean } {
  const kind = input.kind as HomeVisitKind;
  if (!VALID_VISIT_KINDS.has(kind)) throw new EtudeError(`invalid visit kind "${String(input.kind)}"`);
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!id || id.length > 256) throw new EtudeError("visit id must be 1 to 256 characters");
  const dwellMs = typeof input.dwellMs === "number" && Number.isFinite(input.dwellMs) ? Math.max(0, Math.round(input.dwellMs)) : 0;
  if (!input.mutated && dwellMs < HOME_MIN_DWELL_MS) return { recorded: false };

  ensureHomeSchema(etude.db);
  const ts = (input.now ?? new Date()).toISOString();
  etude.db.run(
    `INSERT INTO local_home_visits (kind, id, visited_at, dwell_ms)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(kind, id) DO UPDATE SET
       visited_at = excluded.visited_at,
       dwell_ms = CASE WHEN excluded.dwell_ms > local_home_visits.dwell_ms THEN excluded.dwell_ms ELSE local_home_visits.dwell_ms END`,
    kind,
    id,
    ts,
    Math.max(dwellMs, input.mutated ? HOME_MIN_DWELL_MS : dwellMs),
  );
  return { recorded: true };
}

/**
 * Non-destructively distributes due/overdue review cards' `due` timestamps across `[today, today + days)`
 * ordered by descending FSRS retrievability (easiest recoveries stay today; harder ones spread cleanly).
 * Leaves FSRS `stability`, `difficulty`, `reps`, and `lapses` strictly untouched.
 */
export function spreadBacklog(etude: Etude, opts: { days?: number; now?: Date; dryRun?: boolean } = {}): SpreadBacklogResult {
  const days = opts.days === undefined ? 7 : Math.floor(Number(opts.days));
  if (!Number.isInteger(days) || days < 2 || days > 30) {
    throw new EtudeError("days must be an integer between 2 and 30");
  }
  const t = opts.now ?? new Date();
  const hour = etude.settings().dayStartHour;
  const dayStartDate = etude.dayStart(t, hour);
  const tomorrowDate = etude.nextDayStart(t, hour);
  const tomorrowIso = tomorrowDate.toISOString();
  const nowIso = t.toISOString();

  const syncInstalled = hasTable(etude.db, "sync_control");
  const syncCols = syncInstalled ? ", c.sync_due, c.sync_due_at" : "";
  const rows = etude.db.all<CardRow & { deck: string; type: string; sync_due?: string | null; sync_due_at?: string | null }>(
    `SELECT c.*${syncCols}, i.type, d.name AS deck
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

  const watchCache = new Map<string, boolean>();
  const isWatch = (deck: string) => {
    if (!watchCache.has(deck)) watchCache.set(deck, etude.configFor(deck).mode === "watch");
    return watchCache.get(deck)!;
  };
  const cfgs = new Map<string, PresetConfig>();
  const cfgOf = (deck: string, type: string) => {
    const key = `${deck}\0${type}`;
    if (!cfgs.has(key)) cfgs.set(key, etude.cardConfig(deck, type));
    return cfgs.get(key)!;
  };
  const isScript = (cfg: PresetConfig) => {
    if (!cfg.scheduler || cfg.scheduler === "fsrs") return false;
    try {
      etude.scheduler(cfg.scheduler);
      return true;
    } catch {
      return false;
    }
  };
  const eligible = rows.filter((r) => !isWatch(r.deck) && !isScript(cfgOf(r.deck, r.type)));

  // Order by descending FSRS retrievability so easiest-to-recover cards stay in today's bucket.
  const ranked = eligible
    .map((c) => ({
      card: c,
      r: sched.retrievability(c, t, cfgOf(c.deck, c.type)) ?? 1,
    }))
    .sort((a, b) => b.r - a.r || a.card.due.localeCompare(b.card.due) || a.card.id - b.card.id);

  const previous: SpreadBacklogResult["previous"] = [];
  const total = ranked.length;
  const stampIso = t.toISOString();

  for (let idx = 0; idx < total; idx++) {
    const c = ranked[idx].card;
    // Bucket 0 stays due today; buckets 1..days-1 land on subsequent study days (DST-safe local calendar arithmetic).
    const bucket = Math.floor((idx * days) / total);
    const nextDue = new Date(
      dayStartDate.getFullYear(),
      dayStartDate.getMonth(),
      dayStartDate.getDate() + bucket,
      hour,
      1,
      0,
      0,
    ).toISOString();
    previous.push({
      cardId: c.id,
      due: c.due,
      spreadDue: nextDue,
      ...(syncInstalled ? { syncDue: c.sync_due ?? null, syncDueAt: c.sync_due_at ?? null } : {}),
    });
  }

  if (opts.dryRun || total === 0) {
    return { count: total, days, token: "", previous };
  }

  const token = globalThis.crypto.randomUUID();
  ensureHomeSchema(etude.db);
  etude.db.tx(() => {
    for (const item of previous) {
      etude.db.run("UPDATE cards SET due = ? WHERE id = ?", item.spreadDue!, item.cardId);
      if (syncInstalled) {
        etude.db.run("UPDATE cards SET sync_due = ?, sync_due_at = ? WHERE id = ?", item.spreadDue!, stampIso, item.cardId);
      }
    }
    etude.db.run(
      "INSERT OR REPLACE INTO local_home_spread_undo (token, previous, created_at) VALUES (?, ?, ?)",
      token,
      JSON.stringify(previous),
      stampIso,
    );
    etude.db.run(
      `DELETE FROM local_home_spread_undo WHERE token NOT IN (
         SELECT token FROM local_home_spread_undo ORDER BY created_at DESC, rowid DESC LIMIT ?
       )`,
      UNDO_CAP,
    );
  });

  const map = undoMapFor(etude.db);
  map.set(token, previous);
  while (map.size > UNDO_CAP) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  return { count: total, days, token, previous };
}

/** Restores exact previous `due` timestamps from a `spreadBacklog` token (or the most recent stored spread) or payload. */
export function undoSpreadBacklog(
  etude: Etude,
  input: { token?: string; previous?: SpreadBacklogResult["previous"] } = {},
): { restored: number } {
  const map = undoMapFor(etude.db);
  const hasUndoTable = hasTable(etude.db, "local_home_spread_undo");
  let resolvedToken = typeof input.token === "string" && input.token.trim() ? input.token.trim() : undefined;
  let list: SpreadBacklogResult["previous"] | null = null;

  if (resolvedToken) {
    list = map.get(resolvedToken) ?? null;
    if (!list && hasUndoTable) {
      const row = etude.db.get<{ previous: string }>("SELECT previous FROM local_home_spread_undo WHERE token = ?", resolvedToken);
      const parsed = row ? parse<SpreadBacklogResult["previous"] | null>(row.previous, null) : null;
      if (Array.isArray(parsed)) list = parsed;
    }
    if (!list && Array.isArray(input.previous)) list = input.previous;
  } else if (Array.isArray(input.previous)) {
    list = input.previous;
  } else {
    if (hasUndoTable) {
      const row = etude.db.get<{ token: string; previous: string }>(
        "SELECT token, previous FROM local_home_spread_undo ORDER BY created_at DESC, rowid DESC LIMIT 1",
      );
      const parsed = row ? parse<SpreadBacklogResult["previous"] | null>(row.previous, null) : null;
      if (row && Array.isArray(parsed)) {
        resolvedToken = row.token;
        list = parsed;
      }
    }
    if (!list && map.size > 0) {
      const latestKey = [...map.keys()].at(-1);
      if (latestKey !== undefined) {
        resolvedToken = latestKey;
        list = map.get(latestKey) ?? null;
      }
    }
  }
  if (!list) throw new EtudeError("unknown or expired spread undo token", 404);

  const syncInstalled = hasTable(etude.db, "sync_control");
  let restored = 0;
  etude.db.tx(() => {
    for (const item of list) {
      if (!item || !Number.isInteger(item.cardId) || typeof item.due !== "string" || !Number.isFinite(Date.parse(item.due))) continue;
      // A review or a manual reschedule since the spread wins over a late Undo.
      const res = etude.db.run("UPDATE cards SET due = ? WHERE id = ? AND due = coalesce(?,due)", item.due, item.cardId, item.spreadDue ?? null);
      if (!res.changes) continue;
      if (syncInstalled) {
        etude.db.run(
          "UPDATE cards SET sync_due = ?, sync_due_at = ? WHERE id = ?",
          item.syncDue ?? null,
          item.syncDueAt ?? null,
          item.cardId,
        );
      }
      restored++;
    }
    if (resolvedToken && hasUndoTable) {
      etude.db.run("DELETE FROM local_home_spread_undo WHERE token = ?", resolvedToken);
    }
  });
  if (resolvedToken) map.delete(resolvedToken);
  return { restored };
}

const HOME_CACHE_MS = 5000;
const homeSummaryCache = new WeakMap<Etude, { stamp: string; dayKey: string; at: number; summary: HomeSummary }>();

/** Empty-state checks for Study and Calendar must not build any study queues. */
export function collectionActivity(db: Db) {
  return {
    hasReviews: !!db.get("SELECT 1 FROM reviews WHERE practice = 0 LIMIT 1"),
    hasCalendarEvents: hasCalendarActivity(db),
  };
}

function hasCalendarActivity(db: Db): boolean {
  return hasTable(db, "calendar_events") && !!db.get("SELECT 1 FROM calendar_events WHERE status != 'cancelled' LIMIT 1");
}

type DueBadge = { dueTotal: number; returning: boolean };

export function libraryDueBadge(etude: Etude): DueBadge {
  return etude.withDeckRead(() => readHome(etude, new Date(), true, true));
}

export function buildHomeSummary(etude: Etude, opts: { now?: Date } = {}): HomeSummary {
  const t = opts.now ?? new Date();
  if (!opts.now) {
    const hit = homeSummaryCache.get(etude);
    const elapsed = t.getTime() - (hit?.at ?? 0);
    if (hit && elapsed >= 0 && elapsed < HOME_CACHE_MS && hit.stamp === etude.db.changeStamp() &&
        hit.dayKey === sched.studyDayKey(etude.dayStart(t))) {
      const accountSignedIn = !!accountFor(etude).token();
      return hit.summary.accountSignedIn === accountSignedIn ? hit.summary : { ...hit.summary, accountSignedIn };
    }
  }
  return etude.withDeckRead(() => readHome(etude, t, !opts.now, false));
}

function readHome(etude: Etude, t: Date, cacheable: boolean, badgeOnly: true): DueBadge;
function readHome(etude: Etude, t: Date, cacheable: boolean, badgeOnly: false): HomeSummary;
function readHome(etude: Etude, t: Date, cacheable: boolean, badgeOnly: boolean): HomeSummary | DueBadge {
  const db = etude.db;
  const stamp = cacheable && !badgeOnly ? db.changeStamp() : "";
  const nowIso = t.toISOString();
  const settings = etude.settings();
  const hour = settings.dayStartHour;
  const dayStartDate = etude.dayStart(t, hour);
  const dayStartIso = dayStartDate.toISOString();
  const tomorrowDate = etude.nextDayStart(t, hour);
  const tomorrowIso = tomorrowDate.toISOString();
  const dayAfterTomorrowIso = etude.nextDayStart(tomorrowDate, hour).toISOString();
  const aheadIso = new Date(t.getTime() + settings.learnAheadMinutes * 60_000).toISOString();
  const todayKey = sched.studyDayKey(dayStartDate);

  const decks = readHomeDecks(etude, { todayKey, nowIso, dayStartIso, tomorrowIso, dayAfterTomorrowIso, aheadIso, cacheable });
  const {
    roots, deckByName, live, empty, hasExamDeadline, hasStudyCards, studyDeck, watchDeck, dueTotal, dueReview, dueLearning,
    dueNew, overdueReview, overdueDeckCount, tomorrowDue, dueDeckRows, tomorrowDeckRows, totalStudyCards,
  } = decks;

  // Review history metrics: done today, days since last review, active days, speed estimate.
  const reviewStats = db.get<{ done_today: number; last_ts: string | null }>(
    `SELECT SUM(CASE WHEN ts >= ? THEN 1 ELSE 0 END) AS done_today,
            MAX(ts) AS last_ts
     FROM reviews
     WHERE practice = 0`,
    dayStartIso,
  );
  const doneToday = Number(reviewStats?.done_today ?? 0);
  const lastReviewTs = reviewStats?.last_ts ?? null;
  let daysSinceLastReview: number | null = null;
  if (lastReviewTs) {
    const lastDayKey = sched.studyDayKey(etude.dayStart(new Date(lastReviewTs), hour));
    daysSinceLastReview = Math.max(0, dayDiff(lastDayKey, todayKey));
  }

  // Keep the badge exact (including spent parent allowances) without loading
  // note previews, conversations, the agenda or discovery for every screen.
  const dailyReviewGoal = DEFAULT_DAILY_REVIEW_GOAL;
  const returning = dueReview >= 15 && (overdueReview > 2 * dailyReviewGoal ||
    (daysSinceLastReview !== null && daysSinceLastReview >= 4 && overdueReview >= 15));
  if (badgeOnly) return { dueTotal, returning };
  const accountSignedIn = !!accountFor(etude).token();

  // Distinct active study days (fast scan over indexed ts values; minute precision preserves half/quarter-hour UTC offsets).
  const activeDaySet = new Set<string>();
  for (const row of db.all<{ d: string }>(
    "SELECT DISTINCT substr(ts, 1, 16) AS d FROM reviews WHERE practice = 0",
  )) {
    const dt = new Date(row.d + ":00Z");
    if (!Number.isNaN(dt.getTime())) activeDaySet.add(sched.studyDayKey(etude.dayStart(dt, hour)));
  }
  const activeDays = activeDaySet.size;

  const speedRow = db.get<{ avg_ms: number | null; n: number }>(
    `SELECT AVG(duration_ms) AS avg_ms, COUNT(*) AS n
     FROM (SELECT duration_ms FROM reviews WHERE practice = 0 AND duration_ms IS NOT NULL AND duration_ms > 0 ORDER BY ts DESC LIMIT 200)`,
  );
  const secPerCard =
    speedRow && Number(speedRow.n) >= 15 && speedRow.avg_ms != null
      ? Math.min(45, Math.max(4, Number(speedRow.avg_ms) / 1000))
      : 12;
  const estimatedMinutes = dueTotal > 0 ? Math.max(1, Math.round((dueTotal * secPerCard) / 60)) : 0;

  // Notes & Ask chats counts + custom types + calendar signal.
  const hasNotesTable = hasTable(db, "notes");
  const totalNotes = hasNotesTable
    ? Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM notes WHERE archived = 0 AND kind != 'folder'")?.n ?? 0)
    : 0;

  const hasAgentTables = hasTable(db, "agent_conversations") && hasTable(db, "agent_messages");
  const totalChats = hasAgentTables
    ? Number(
        db.get<{ n: number }>(
          "SELECT COUNT(DISTINCT conversation_id) AS n FROM agent_messages WHERE undone = 0",
        )?.n ?? 0,
      )
    : 0;

  const hasCustomTypes = !!db.get("SELECT 1 FROM types WHERE builtin = 0 LIMIT 1");
  const hasCalendarEvents = hasCalendarActivity(db);

  const { jumpBackIn, latestNote, hasRecentVisits } = readHomeRecent(db, {
    roots, dayStartIso, secPerCard, hasNotesTable, hasAgentTables, hasVisits: hasTable(db, "local_home_visits"),
  });
  const userDecksCount = roots.size;
  const hasArchive = !!db.get("SELECT 1 FROM decks WHERE archived = 1 LIMIT 1");
  const hasHistory = hasArchive || lastReviewTs !== null || totalChats > 0 || hasRecentVisits ||
    !!db.get("SELECT 1 FROM attempts LIMIT 1") || !!db.get("SELECT 1 FROM items WHERE archived = 1 LIMIT 1") ||
    (hasNotesTable && !!db.get("SELECT 1 FROM notes WHERE archived = 1 LIMIT 1"));
  const hasNotes = totalNotes > 0 || (hasNotesTable && !!db.get("SELECT 1 FROM notes WHERE archived = 0 AND pinned IS NOT NULL LIMIT 1")) ||
    (hasTable(db, "local_marks") && !!db.get("SELECT 1 FROM local_marks WHERE pinned IS NOT NULL OR opened IS NOT NULL LIMIT 1"));
  const installed = hasTable(db, "courses") && db.get<{ id: string; manifest: string }>(
    "SELECT id, manifest FROM courses ORDER BY last_opened DESC, installed_at DESC LIMIT 1",
  );
  const course = installed ? { id: installed.id, name: parse<{ name?: string }>(installed.manifest, {}).name || installed.id } : null;
  // Keep these destinations independent of the due list, install age and the seven-day preview.
  const lead: HomeSummary["lead"] = hasStudyCards ? "study" : empty.length ? "entry" : hasNotes ? "notes"
    : hasCalendarEvents || hasExamDeadline ? "agenda" : watchDeck ? "watch" : course ? "course" : hasArchive ? "archive" : "entry";

  const activatedPillars: ("decks" | "notes" | "ask" | "calendar" | "types")[] = [];
  if (userDecksCount > 0) activatedPillars.push("decks");
  if (hasNotes) activatedPillars.push("notes");
  if (totalChats > 0) activatedPillars.push("ask");
  if (hasExamDeadline || hasCalendarEvents) activatedPillars.push("calendar");
  if (hasCustomTypes) activatedPillars.push("types");

  // Deterministic 5-state priority resolution (DESIGN-SPEC §5).
  let state: HomeState;
  if (lead === "entry" && !empty.length) {
    state = "blank";
  } else if (hasStudyCards && dueTotal === 0) {
    state = "caught_up";
  } else if (returning) {
    state = "returning";
  } else if (activeDays >= 7 || activatedPillars.length >= 3) {
    state = "seasoned";
  } else {
    state = "early";
  }

  const warmupDecks = state === "returning" ? homeWarmup(etude, t, tomorrowIso, decks) : [];
  const upcoming = readHomeTimeline(etude, t, hasCalendarEvents);
  const hasUntouchedDeck = untouchedDeck(roots);

  // Discovery: unactivated pillars (max 2) + strict 100% free Market allowlist.
  const allDiscoveryPillars = ["notes", "calendar", "ask", "types"] as const;
  const unactivatedPillars = allDiscoveryPillars.filter((p) => !activatedPillars.includes(p)).slice(0, 2);

  const installedMap = installedEntries(etude);
  const freeMarketDecks = FREE_MARKET_ALLOWLIST.map((entry) => {
    const rec = installedMap[entry.slug];
    const installedViaMarket = rec?.kind === "deck" && Array.isArray(rec.ids) && rec.ids.some((id) => deckByName.has(id));
    const directDeck = deckByName.has(entry.defaultDeckName) ? entry.defaultDeckName : undefined;
    const deckName = installedViaMarket ? rec!.ids.find((id) => deckByName.has(id)) : directDeck;
    return {
      slug: entry.slug,
      title: entry.title,
      hook: entry.hook,
      artKey: entry.artKey,
      coverUrl: null,
      installed: Boolean(deckName),
      ...(deckName ? { deckName } : {}),
    };
  });

  const greetingName = settings.name?.trim() ? settings.name.trim().slice(0, 40) : null;

  const summary: HomeSummary = {
    state,
    isFreshInstall: db.isFreshInstall,
    writableEmptyDecks: { count: empty.length, soleName: empty.length === 1 ? empty[0].name : null },
    hasStudyCards,
    hasNotes,
    lead,
    hasArchive,
    hasHistory,
    accountSignedIn,
    studyDeck,
    watchDeck,
    course,
    canStudyAhead: state === "caught_up" && [...live.values()].some((d) => d.mode === "study" && d.nextDue !== null),
    hasCalendarEvents,
    generatedAt: nowIso,
    greetingName,
    today: {
      day: todayKey,
      done: doneToday,
      dueReview,
      dueLearning,
      dueNew,
      dueTotal,
      overdueReview,
      overdueDeckCount,
      estimatedMinutes,
      dailyReviewGoal,
      daysSinceLastReview,
      tomorrowDue,
      topDecks: dueDeckRows.slice(0, 4),
      extraDueDecksCount: Math.max(0, dueDeckRows.length - 4),
      warmupDecks: warmupDecks.slice(0, 4),
      warmupDeckCount: warmupDecks.length,
      tomorrowDecks: tomorrowDeckRows.slice(0, 4),
    },
    progress: {
      activeDays,
      activatedPillars,
      totalDecks: userDecksCount,
      totalCards: totalStudyCards,
      totalNotes,
      totalChats,
      hasUntouchedDeck,
      latestNote,
    },
    jumpBackIn,
    upcoming,
    discovery: {
      unactivatedPillars,
      freeMarketDecks,
    },
  };
  if (cacheable) {
    homeSummaryCache.set(etude, { stamp, dayKey: todayKey, at: t.getTime(), summary });
  }
  return summary;
}
