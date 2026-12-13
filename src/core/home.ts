// Local-first Home summary engine, dwell-filtered visit tracking, and non-destructive FSRS backlog spreading.
// Pure over local SQLite: zero remote network or AI calls, browser/WASM compatible.
import type { Etude } from "./engine.ts";
import type { Db } from "./db.ts";
import { EtudeError } from "./errors.ts";
import { installedEntries } from "./market.ts";
import { accountFor } from "./account.ts";
import type { CardRow, PresetConfig } from "./model.ts";
import * as sched from "./scheduler.ts";
import { deckParts, parse } from "./util.ts";
import { localDay } from "./agenda.ts";

export type HomeState = "blank" | "early" | "seasoned" | "caught_up" | "returning";

export type HomeVisitKind = "deck" | "course" | "page" | "database" | "canvas" | "pdf" | "chat";

const VALID_VISIT_KINDS = new Set<HomeVisitKind>(["deck", "course", "page", "database", "canvas", "pdf", "chat"]);

/** Minimum continuous dwell duration (ms) before a passive view counts as a genuine visit. */
export const HOME_MIN_DWELL_MS = 10_000;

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

function dayDiff(fromDay: string, toDay: string): number {
  const [fy, fm, fd] = fromDay.split("-").map(Number);
  const [ty, tm, td] = toDay.split("-").map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / 86_400_000);
}

/** Extracts a concise heading, plain excerpt, and optional inline math preview from a ProseMirror note doc or text. */
function extractNotePreview(docRaw: string | null, textRaw: string | null): { heading: string | null; excerpt: string; mathPreview: string | null } {
  let heading: string | null = null;
  let mathPreview: string | null = null;
  const paragraphs: string[] = [];

  const textOf = (node: any): string => {
    if (!node || typeof node !== "object") return "";
    if (node.type === "text" && typeof node.text === "string") return node.text;
    if ((node.type === "mathInline" || node.type === "mathBlock" || node.type === "math") && typeof node.attrs?.latex === "string") {
      if (!mathPreview) mathPreview = node.attrs.latex.trim().slice(0, 64);
      return "";
    }
    if (Array.isArray(node.content)) return node.content.map(textOf).join("");
    return "";
  };

  const doc = parse<any>(docRaw, null);
  if (doc && Array.isArray(doc.content)) {
    for (const block of doc.content) {
      if (!block || typeof block !== "object") continue;
      if (block.type === "heading" && !heading) {
        const h = textOf(block).replace(/\s+/g, " ").trim();
        if (h) heading = h.slice(0, 72);
      } else if (block.type === "mathBlock" && typeof block.attrs?.latex === "string") {
        if (!mathPreview) mathPreview = block.attrs.latex.trim().slice(0, 64);
      } else {
        const p = textOf(block).replace(/\s+/g, " ").trim();
        if (p) paragraphs.push(p);
      }
      if (paragraphs.length >= 2 && heading && mathPreview) break;
    }
  }

  let excerpt = paragraphs.join(" ").trim();
  if (!excerpt && textRaw) {
    const lines = textRaw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!heading && lines[0]?.startsWith("#")) {
      heading = lines.shift()!.replace(/^#+\s*/, "").slice(0, 72);
    }
    excerpt = lines.join(" ").replace(/[#*_`>]/g, "").replace(/\s+/g, " ").trim();
  }
  if (excerpt.length > 150) excerpt = excerpt.slice(0, 147).replace(/\s+\S*$/, "") + "…";
  return { heading, excerpt, mathPreview };
}

function countCanvasItems(sceneRaw: string | null): number {
  const scene = parse<any>(sceneRaw, null);
  if (!scene || !Array.isArray(scene.elements)) return 0;
  let count = 0;
  for (const el of scene.elements) {
    if (el && typeof el === "object" && !el.isDeleted) count++;
  }
  return count;
}

function extractChatPromptPreview(contentRaw: string): string {
  const parsed = parse<any>(contentRaw, null);
  if (typeof parsed === "string") return parsed.replace(/\s+/g, " ").trim();
  if (parsed && typeof parsed === "object") {
    if (typeof parsed.text === "string") return parsed.text.replace(/\s+/g, " ").trim();
    if (Array.isArray(parsed.items)) {
      const txt = parsed.items
        .map((it: any) => (it?.type === "text" && typeof it.text === "string" ? it.text : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (txt) return txt;
    }
  }
  return contentRaw.replace(/\s+/g, " ").trim();
}

function countChatCreatedCardsToday(db: Db, convId: string, dayStartIso: string): number | undefined {
  const rows = db.all<{ content: string }>(
    `SELECT content FROM agent_messages
     WHERE conversation_id = ? AND role = 'assistant' AND undone = 0 AND created >= ?
     ORDER BY id DESC LIMIT 20`,
    convId,
    dayStartIso,
  );
  let created = 0;
  for (const r of rows) {
    const parsed = parse<any>(r.content, null);
    if (!parsed || !Array.isArray(parsed.items)) continue;
    for (const item of parsed.items) {
      if (item?.type !== "tool" || item.status !== "done") continue;
      const out = typeof item.output === "string" ? item.output : "";
      const cmd = Array.isArray(item.argv) ? item.argv.join(" ") : String(item.name ?? "");
      if (/\b(item\s+add|pack\s+import|card\s+add)\b/i.test(cmd)) {
        const m = /\b(\d+)\s+(?:cards?|items?)\b/i.exec(out);
        created += m ? Number(m[1]) : 1;
      }
    }
  }
  return created > 0 ? created : undefined;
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
  const todayCalDay = localDay(t);

  const hasVisits = !badgeOnly && hasTable(db, "local_home_visits");
  const visits = new Map<string, { visitedAt: string; dwellMs: number }>();
  if (hasVisits) {
    for (const row of db.all<{ kind: string; id: string; visited_at: string; dwell_ms: number }>(
      "SELECT kind, id, visited_at, dwell_ms FROM local_home_visits WHERE dwell_ms >= ?",
      HOME_MIN_DWELL_MS,
    )) {
      visits.set(`${row.kind}:${row.id}`, { visitedAt: row.visited_at, dwellMs: Number(row.dwell_ms) || 0 });
    }
  }

  // 1. Active decks & per-deck aggregated card/review stats.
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

  // A quiet queue is not an empty collection. Include suspended, buried and locked
  // cards here, and don't suggest a parent whose descendants already have content.
  const occupied = new Set<string>();
  const studyNames: string[] = [];
  let watchDeck: string | null = null;
  for (const { deck_id } of db.all<{ deck_id: number }>(
    `SELECT DISTINCT i.deck_id FROM items i WHERE i.archived = 0
       AND EXISTS (SELECT 1 FROM cards c WHERE c.item_id = i.id)`,
  )) {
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
  const live = new Map((cacheable ? etude.deckTree() : []).map((d) => [d.name, d]));
  const empty = deckRows.filter((d) => deckMode.get(d.name) === "study" && !occupied.has(d.name) && !live.get(d.name)?.examples);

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
            COUNT(*) AS total,
            SUM(CASE WHEN c.state = 0 THEN 1 ELSE 0 END) AS unseen,
            SUM(CASE WHEN c.state = 0 AND c.due <= ? THEN 1 ELSE 0 END) AS due_new,
            SUM(CASE WHEN c.state IN (1, 3) AND c.due <= ? THEN 1 ELSE 0 END) AS due_learn,
            SUM(CASE WHEN c.state = 2 AND c.due < ? THEN 1 ELSE 0 END) AS due_review,
            SUM(CASE WHEN c.state = 2 AND c.due < ? THEN 1 ELSE 0 END) AS overdue_review,
            SUM(CASE WHEN c.state = 2 AND c.due >= ? AND c.due < ? THEN 1 ELSE 0 END) AS tomorrow_due,
            MAX(i.created) AS last_created,
            MAX(i.updated) AS last_updated
     FROM cards c
     JOIN items i ON i.id = c.item_id
     JOIN decks d ON d.id = i.deck_id
     WHERE i.archived = 0
       AND d.archived = 0
       AND c.suspended = 0
       AND (c.buried_until IS NULL OR c.buried_until <= ?)
     GROUP BY i.deck_id`,
    nowIso,
    aheadIso,
    tomorrowIso,
    dayStartIso,
    tomorrowIso,
    dayAfterTomorrowIso,
    nowIso,
  );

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

  type RootAgg = {
    id: string;
    name: string;
    leaf: string;
    icon: string | null;
    skin: string | null;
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

  const roots = new Map<string, RootAgg>();
  for (const d of deckRows) {
    const rootName = rootNameOf(d.name);
    if (!roots.has(rootName)) {
      const rootRow = deckByName.get(rootName) ?? d;
      roots.set(rootName, {
        id: String(rootRow.id),
        name: rootName,
        leaf: deckParts(rootName).at(-1) ?? rootName,
        icon: rootRow.icon ?? null,
        skin: parse<Pick<HomeDeckRow, "skin">>(rootRow.config, {}).skin ?? null,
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

  // 2. Review history metrics: done today, days since last review, active days, speed estimate.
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

  // 3. Notes & Ask chats counts + custom types + calendar signal.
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

  const userDecksCount = roots.size;
  const hasArchive = !!db.get("SELECT 1 FROM decks WHERE archived = 1 LIMIT 1");
  const hasHistory = hasArchive || lastReviewTs !== null || totalChats > 0 || visits.size > 0 ||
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

  // 4. Deterministic 5-state priority resolution (DESIGN-SPEC §5).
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

  // 5. Warm-up composition (strictly <= 15 overdue/due reviews ordered by descending retrievability).
  let warmupDecks: HomeDeckRow[] = [];
  if (state === "returning") {
    const overdueRows = db.all<CardRow & { deck: string; type: string }>(
      `SELECT c.*, i.type, d.name AS deck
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
    const cfgs = new Map<string, PresetConfig>();
    const cfgOf = (deck: string, type: string) => {
      const k = `${deck}\0${type}`;
      if (!cfgs.has(k)) cfgs.set(k, etude.cardConfig(deck, type));
      return cfgs.get(k)!;
    };
    const top15 = overdueRows
      .filter((c) => (deckMode.get(c.deck) ?? "study") !== "watch")
      .map((c) => ({ c, r: sched.retrievability(c, t, cfgOf(c.deck, c.type)) ?? 1 }))
      .sort((a, b) => b.r - a.r || a.c.due.localeCompare(b.c.due))
      .slice(0, 15);
    const byRoot = new Map<string, number>();
    for (const { c } of top15) {
      const rootName = rootNameOf(c.deck);
      byRoot.set(rootName, (byRoot.get(rootName) ?? 0) + 1);
    }
    warmupDecks = [...byRoot.entries()]
      .map(([rootName, cnt]): HomeDeckRow => {
        const r = roots.get(rootName);
        return {
          id: r?.id ?? rootName,
          name: rootName,
          leaf: r?.leaf ?? deckParts(rootName).at(-1) ?? rootName,
          icon: r?.icon ?? null,
          skin: r?.skin ?? null,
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

  // 6. Jump Back In (dwell-filtered recent items: notes, canvases, PDFs, Ask chats, decks; max 4).
  const jumpBackIn: HomeRecentItem[] = [];
  let latestNote: { id: string; title: string } | null = null;

  if (hasNotesTable) {
    type NoteMetaRow = {
      id: string;
      kind: string;
      title: string;
      icon: string | null;
      created: string;
      updated: string;
    };
    type NoteBodyRow = {
      id: string;
      doc: string | null;
      text: string | null;
      scene: string | null;
      file: string | null;
    };
    // Rank lightweight metadata first so full note docs/scenes are only loaded for the chosen preview candidates.
    const noteRows = hasVisits
      ? db.all<NoteMetaRow>(
          `SELECT n.id, n.kind, n.title, n.icon, n.created, n.updated
           FROM notes n
           LEFT JOIN local_home_visits v1 ON v1.kind = n.kind AND v1.id = n.id AND v1.dwell_ms >= ?
           LEFT JOIN local_home_visits v2 ON v2.kind = 'page' AND v2.id = n.id AND v2.dwell_ms >= ?
           WHERE n.archived = 0 AND n.kind IN ('page', 'database', 'canvas', 'pdf')
           ORDER BY MAX(COALESCE(n.updated, ''), COALESCE(v1.visited_at, ''), COALESCE(v2.visited_at, '')) DESC
           LIMIT 32`,
          HOME_MIN_DWELL_MS,
          HOME_MIN_DWELL_MS,
        )
      : db.all<NoteMetaRow>(
          `SELECT id, kind, title, icon, created, updated
           FROM notes
           WHERE archived = 0 AND kind IN ('page', 'database', 'canvas', 'pdf')
           ORDER BY updated DESC
           LIMIT 32`,
        );

    const rankedNotes = noteRows
      .map((n) => {
        const v = visits.get(`${n.kind}:${n.id}`) ?? visits.get(`page:${n.id}`);
        const rankTs = v && v.visitedAt > n.updated ? v.visitedAt : n.updated;
        return { n, rankTs, createdToday: n.created >= dayStartIso };
      })
      .sort((a, b) => b.rankTs.localeCompare(a.rankTs));

    if (rankedNotes.length > 0) {
      const top = rankedNotes[0].n;
      latestNote = { id: top.id, title: top.title };
    }

    // Prefer up to 1 page/pdf sheet + 1 canvas sketch (matching the v2 Notebook pair grammar).
    const firstSheet = rankedNotes.find((x) => x.n.kind === "page" || x.n.kind === "pdf" || x.n.kind === "database");
    const firstCanvas = rankedNotes.find((x) => x.n.kind === "canvas");
    const pickedNotes = [firstSheet, firstCanvas].filter((x): x is NonNullable<typeof x> => !!x);
    if (pickedNotes.length < 2) {
      for (const cand of rankedNotes) {
        if (pickedNotes.length >= 2) break;
        if (!pickedNotes.some((p) => p.n.id === cand.n.id)) pickedNotes.push(cand);
      }
    }

    const bodies = new Map<string, NoteBodyRow>();
    if (pickedNotes.length > 0) {
      const ids = pickedNotes.map((p) => p.n.id);
      for (const r of db.all<NoteBodyRow>(
        `SELECT id, doc, text, scene, file FROM notes WHERE id IN (${ids.map(() => "?").join(",")})`,
        ...ids,
      )) {
        bodies.set(r.id, r);
      }
    }

    for (const { n, rankTs, createdToday } of pickedNotes) {
      const body = bodies.get(n.id);
      if (n.kind === "page" || n.kind === "database") {
        const prev = extractNotePreview(body?.doc ?? null, body?.text ?? null);
        jumpBackIn.push({
          kind: n.kind,
          id: n.id,
          title: n.title || prev.heading || "Untitled",
          icon: n.icon ?? null,
          heading: prev.heading,
          excerpt: prev.excerpt,
          mathPreview: prev.mathPreview,
          updatedAt: rankTs,
          ...(createdToday ? { createdToday: true } : {}),
        });
      } else if (n.kind === "canvas") {
        jumpBackIn.push({
          kind: "canvas",
          id: n.id,
          title: n.title || "Untitled canvas",
          icon: n.icon ?? null,
          itemCount: countCanvasItems(body?.scene ?? null),
          updatedAt: rankTs,
          ...(createdToday ? { createdToday: true } : {}),
        });
      } else if (n.kind === "pdf") {
        const meta = parse<any>(body?.scene ?? null, null);
        const currentPage = Number(meta?.page ?? meta?.currentPage ?? 1) || 1;
        const totalPages = typeof meta?.totalPages === "number" && meta.totalPages > 0 ? meta.totalPages : null;
        jumpBackIn.push({
          kind: "pdf",
          id: n.id,
          title: n.title || "PDF document",
          currentPage,
          totalPages,
          updatedAt: rankTs,
          ...(createdToday ? { createdToday: true } : {}),
        });
      }
    }
  }

  if (hasAgentTables) {
    type ConvRow = { id: string; title: string; created: string; updated: string };
    const convRows = hasVisits
      ? db.all<ConvRow>(
          `SELECT c.id, c.title, c.created, c.updated
           FROM agent_conversations c
           LEFT JOIN local_home_visits v ON v.kind = 'chat' AND v.id = c.id AND v.dwell_ms >= ?
           WHERE EXISTS (SELECT 1 FROM agent_messages m WHERE m.conversation_id = c.id AND m.undone = 0)
           ORDER BY MAX(COALESCE(c.updated, ''), COALESCE(v.visited_at, '')) DESC
           LIMIT 8`,
          HOME_MIN_DWELL_MS,
        )
      : db.all<ConvRow>(
          `SELECT c.id, c.title, c.created, c.updated
           FROM agent_conversations c
           WHERE EXISTS (SELECT 1 FROM agent_messages m WHERE m.conversation_id = c.id AND m.undone = 0)
           ORDER BY c.updated DESC
           LIMIT 8`,
        );
    const rankedChats = convRows
      .map((c) => {
        const v = visits.get(`chat:${c.id}`);
        const rankTs = v && v.visitedAt > c.updated ? v.visitedAt : c.updated;
        return { c, rankTs };
      })
      .sort((a, b) => b.rankTs.localeCompare(a.rankTs));

    if (rankedChats.length > 0) {
      const { c, rankTs } = rankedChats[0];
      const lastUserMsg = db.get<{ content: string }>(
        `SELECT content FROM agent_messages
         WHERE conversation_id = ? AND role = 'user' AND undone = 0
         ORDER BY id DESC LIMIT 1`,
        c.id,
      );
      const rawPreview = lastUserMsg ? extractChatPromptPreview(lastUserMsg.content) : c.title;
      const preview = rawPreview.length > 140 ? rawPreview.slice(0, 137).replace(/\s+\S*$/, "") + "…" : rawPreview;
      const createdCardsCount = countChatCreatedCardsToday(db, c.id, dayStartIso);
      jumpBackIn.push({
        kind: "chat",
        id: c.id,
        title: c.title || "Ask conversation",
        preview,
        ...(createdCardsCount ? { createdCardsCount } : {}),
        updatedAt: rankTs,
        ...(c.created >= dayStartIso ? { createdToday: true } : {}),
      });
    }
  }

  // Fill remaining Jump Back In slots (up to 4) with dwell-visited / recently mutated decks if space remains.
  if (jumpBackIn.length < 4) {
    const rankedDecks = [...roots.values()]
      .map((r) => {
        const v = visits.get(`deck:${r.name}`) ?? visits.get(`deck:${r.id}`);
        const ts =
          v && (!r.lastMutationAt || v.visitedAt > r.lastMutationAt)
            ? v.visitedAt
            : r.lastMutationAt;
        return { r, ts };
      })
      .filter((x): x is { r: RootAgg; ts: string } => !!x.ts)
      .sort((a, b) => b.ts.localeCompare(a.ts));

    for (const { r, ts } of rankedDecks) {
      if (jumpBackIn.length >= 4) break;
      const due = r.cappedDue;
      const studied = Math.max(0, r.cards - r.unseen);
      const progressPct = r.cards > 0 ? Math.round((studied / r.cards) * 100) : 0;
      jumpBackIn.push({
        kind: "deck",
        id: r.id,
        name: r.name,
        leaf: r.leaf,
        icon: r.icon,
        due,
        cards: r.cards,
        progressPct,
        estimatedMinutes: due > 0 ? Math.max(1, Math.round((due * secPerCard) / 60)) : 0,
        mode: r.mode,
        updatedAt: ts,
        ...(r.createdToday ? { createdToday: true } : {}),
      });
    }
  }

  // 7. Upcoming timeline (next 7 days only: exams, calendar events, kanban due tasks; max 5).
  const upcoming: HomeUpcomingItem[] = [];
  const agenda = etude.agenda({ past: false, now: t });
  for (const item of agenda.items) {
    const d = dayDiff(todayCalDay, item.date);
    if (d < 0 || d > 7) continue;
    if (item.kind === "exam") {
      upcoming.push({
        kind: "exam",
        id: `exam:${item.deck}:${item.date}`,
        date: item.date,
        daysUntil: d,
        title: item.title,
        deck: item.deck,
        unseen: item.unseen,
        cards: item.cards,
      });
    } else if (item.kind === "task") {
      upcoming.push({
        kind: "task",
        id: `task:${item.noteId}:${item.cardId}${item.propertyId ? ":" + item.propertyId : ""}`,
        date: item.date,
        daysUntil: d,
        title: item.title,
        noteId: item.noteId,
        boardTitle: item.board,
      });
    }
  }

  if (hasCalendarEvents) {
    const calMap = new Map(etude.calendar.listCalendars().map((c) => [c.id, c]));
    const rangeStart = new Date(t.getFullYear(), t.getMonth(), t.getDate(), 0, 0, 0, 0).toISOString();
    const rangeEnd = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 8, 0, 0, 0, 0).toISOString();
    const occs = etude.calendar.listEvents({ start: rangeStart, end: rangeEnd });
    for (const ev of occs) {
      if (ev.status === "cancelled") continue;
      const cal = calMap.get(ev.calendarId);
      if (cal && !cal.visible) continue;
      let evDay: string;
      let timeLabel: string | null = null;
      if (ev.allDay) {
        evDay = ev.startAt.slice(0, 10);
      } else {
        const dt = new Date(ev.startAt);
        if (Number.isNaN(dt.getTime())) continue;
        evDay = localDay(dt);
        timeLabel = `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
      }
      const d = dayDiff(todayCalDay, evDay);
      if (d < 0 || d > 7) continue;
      upcoming.push({
        kind: "event",
        id: `event:${ev.masterId}:${ev.occurrenceKey}`,
        date: evDay,
        daysUntil: d,
        timeLabel,
        title: ev.title,
        calendarName: cal?.name ?? "Calendar",
      });
    }
  }

  const kindOrder: Record<HomeUpcomingItem["kind"], number> = { exam: 0, event: 1, task: 2 };
  upcoming.sort((a, b) => a.daysUntil - b.daysUntil || kindOrder[a.kind] - kindOrder[b.kind] || a.title.localeCompare(b.title));
  if (upcoming.length > 5) upcoming.length = 5;

  // 8. Untouched deck for caught_up quick action.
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

  // 9. Discovery: unactivated pillars (max 2) + strict 100% free Market allowlist.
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
