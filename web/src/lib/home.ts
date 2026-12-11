// Client types, API helpers, discovery collapse preferences, and Library sidebar due-badge state for Home.
import { useSyncExternalStore } from "react";
import { jsonFetch } from "./http";
import { withBase } from "./router";

export type HomeState = "blank" | "early" | "seasoned" | "caught_up" | "returning";

export type HomeVisitKind = "deck" | "course" | "page" | "canvas" | "pdf" | "chat";

export interface HomeDeckRow {
  id: string;
  name: string;
  leaf: string;
  icon: string | null;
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
      kind: "page";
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
  previous: { cardId: number; due: string; syncDue?: string | null; syncDueAt?: string | null }[];
}

const EARLY_HIDE_KEY = "etude.home.hideEarlyDiscovery";
const SEASONED_SHOW_KEY = "etude.home.showSeasonedDiscovery";

async function callHome<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const { res, data } = await jsonFetch<T & { error?: string }>(method, withBase(path), body);
  if (!res.ok) {
    throw new Error((data && typeof data === "object" && "error" in data && typeof data.error === "string" ? data.error : null) || `${res.status} ${res.statusText}`);
  }
  return data as T;
}

export const homeApi = {
  summary: () => callHome<HomeSummary>("GET", "/api/home"),
  visit: (payload: { kind: HomeVisitKind; id: string; dwellMs: number; mutated?: boolean }) =>
    callHome<{ recorded: boolean }>("POST", "/api/home/visit", payload),
  spreadBacklog: (days = 7) =>
    callHome<SpreadBacklogResult>("POST", "/api/home/spread-backlog", { days }),
  undoSpreadBacklog: (token: string, previous?: SpreadBacklogResult["previous"]) =>
    callHome<{ restored: number }>("POST", "/api/home/spread-backlog/undo", { token, previous }),
};

export function readEarlyDiscoveryHidden(): boolean {
  try {
    return localStorage.getItem(EARLY_HIDE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeEarlyDiscoveryHidden(hidden: boolean): void {
  try {
    if (hidden) localStorage.setItem(EARLY_HIDE_KEY, "1");
    else localStorage.removeItem(EARLY_HIDE_KEY);
  } catch {}
}

export function readSeasonedDiscoveryShown(): boolean {
  try {
    return localStorage.getItem(SEASONED_SHOW_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeSeasonedDiscoveryShown(shown: boolean): void {
  try {
    if (shown) localStorage.setItem(SEASONED_SHOW_KEY, "1");
    else localStorage.removeItem(SEASONED_SHOW_KEY);
  } catch {}
}

// ------------------------------------------------------------------ sidebar Library badge store

let cachedBadge: string | null = null;
const badgeListeners = new Set<() => void>();

function emitBadge(): void {
  for (const fn of badgeListeners) fn();
}

/**
 * Computes the calm sidebar due badge for Library (`/`):
 * - `null` when `0` (omitted in `blank` / `caught_up`)
 * - `"15+"` when `returning` so a calm 15-card warm-up hero is never contradicted by a scary backlog count
 * - exact count otherwise
 */
export function badgeFromSummary(summary: HomeSummary): string | null {
  if (summary.state === "blank" || summary.state === "caught_up") return null;
  if (summary.state === "returning") return "15+";
  return summary.today.dueTotal > 0 ? String(summary.today.dueTotal) : null;
}

export function publishHomeSummary(summary: HomeSummary): void {
  const next = badgeFromSummary(summary);
  if (next !== cachedBadge) {
    cachedBadge = next;
    emitBadge();
  }
}

let inflightBadge: Promise<void> | null = null;

export function refreshSidebarDueBadge(): void {
  if (inflightBadge) return;
  inflightBadge = homeApi
    .summary()
    .then((s) => publishHomeSummary(s))
    .catch(() => {})
    .finally(() => {
      inflightBadge = null;
    });
}

export function useSidebarDueBadge(): string | null {
  return useSyncExternalStore(
    (cb) => {
      badgeListeners.add(cb);
      return () => {
        badgeListeners.delete(cb);
      };
    },
    () => cachedBadge,
    () => null,
  );
}
