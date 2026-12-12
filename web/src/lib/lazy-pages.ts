// Shared React.lazy registry and memoized hover/focus preloaders for all secondary routes & heavy hosts.
// Keeps Home (/start) and Library (/) eager so cold launch renders immediately with zero suspense flash.
import { lazy, type ComponentType } from "react";

function memoLoad<T>(loader: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    if (!pending) {
      pending = loader().catch((err) => {
        pending = null;
        throw err;
      });
    }
    return pending;
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lazyNamed<T extends ComponentType<any>, K extends string, M extends Record<K, T>>(
  load: () => Promise<M>,
  key: K,
) {
  return lazy(() => load().then((m) => ({ default: m[key] })));
}

const loadNotesPage = memoLoad(() => import("@/pages/notes"));
const loadEtudexPage = memoLoad(() => import("@/pages/etudex"));
const loadAgendaPage = memoLoad(() => import("@/pages/agenda"));
const loadStatsPage = memoLoad(() => import("@/pages/stats"));
const loadSettingsPage = memoLoad(() => import("@/pages/settings"));
const loadMarketPage = memoLoad(() => import("@/pages/market"));
const loadBrowsePage = memoLoad(() => import("@/pages/browse"));
const loadStudyPage = memoLoad(() => import("@/pages/study"));
const loadWatchPage = memoLoad(() => import("@/pages/watch"));
const loadDeckPage = memoLoad(() => import("@/pages/deck"));
const loadDeckHomePage = memoLoad(() => import("@/pages/deck-home"));
const loadTypesPage = memoLoad(() => import("@/pages/types"));
const loadCoursePage = memoLoad(() => import("@/pages/course"));
const loadEmbedStudy = memoLoad(() => import("@/pages/embed"));
const loadMorePage = memoLoad(() => import("@/pages/more"));
const loadPluginScreenPage = memoLoad(() => import("@/pages/plugin-screen"));
const loadOnboarding = memoLoad(() => import("@/components/onboarding"));
const loadNoteGraph = memoLoad(() => import("@/components/note-graph"));
const loadAgentPanel = memoLoad(() => import("@/components/agent-panel"));
const loadMinimiChat = memoLoad(() => import("@/components/minimi-chat"));

export const LazyNotesPage = lazyNamed(loadNotesPage, "NotesPage");
export const LazyEtudexPage = lazyNamed(loadEtudexPage, "EtudexPage");
export const LazyAgendaPage = lazyNamed(loadAgendaPage, "AgendaPage");
export const LazyStatsPage = lazyNamed(loadStatsPage, "StatsPage");
export const LazySettingsPage = lazyNamed(loadSettingsPage, "SettingsPage");
export const LazyMarketPage = lazyNamed(loadMarketPage, "MarketPage");
export const LazyBrowsePage = lazyNamed(loadBrowsePage, "BrowsePage");
export const LazyStudyPage = lazyNamed(loadStudyPage, "StudyPage");
export const LazyWatchPage = lazyNamed(loadWatchPage, "WatchPage");
export const LazyDeckPage = lazyNamed(loadDeckPage, "DeckPage");
export const LazyDeckHomePage = lazyNamed(loadDeckHomePage, "DeckHomePage");
export const LazyTypesPage = lazyNamed(loadTypesPage, "TypesPage");
export const LazyCoursePage = lazyNamed(loadCoursePage, "CoursePage");
export const LazyEmbedStudy = lazyNamed(loadEmbedStudy, "EmbedStudy");
export const LazyMorePage = lazyNamed(loadMorePage, "MorePage");
export const LazyPluginScreenPage = lazyNamed(loadPluginScreenPage, "PluginScreenPage");
export const LazyOnboarding = lazyNamed(loadOnboarding, "Onboarding");
export const LazyNoteGraphHost = lazyNamed(loadNoteGraph, "NoteGraphHost");
export const LazyAgentPanel = lazyNamed(loadAgentPanel, "AgentPanel");
export const LazyDockHost = lazyNamed(loadAgentPanel, "DockHost");
export const LazyMinimiChat = lazyNamed(loadMinimiChat, "MinimiChat");

function warm(load: () => Promise<unknown>): void {
  void load().catch(() => {});
}

export function preloadAgentPanel(): void {
  warm(loadAgentPanel);
}

export function preloadMinimiChat(): void {
  warm(loadAgentPanel);
  warm(loadMinimiChat);
}

export function preloadNoteGraph(): void {
  warm(loadNoteGraph);
}

export function preloadRoute(path: string): void {
  const clean = path.split(/[?#]/, 1)[0] || "/";
  if (clean === "/notes") {
    warm(loadNotesPage);
    return;
  }
  if (clean === "/agents" || clean === "/etudex") {
    warm(loadEtudexPage);
    warm(loadAgentPanel);
    return;
  }
  if (clean === "/agenda" || clean === "/calendar") {
    warm(loadAgendaPage);
    return;
  }
  if (clean === "/stats") {
    warm(loadStatsPage);
    return;
  }
  if (clean === "/settings") {
    warm(loadSettingsPage);
    return;
  }
  if (clean === "/market") {
    warm(loadMarketPage);
    return;
  }
  if (clean === "/browse") {
    warm(loadBrowsePage);
    return;
  }
  if (clean === "/study") {
    warm(loadStudyPage);
    return;
  }
  if (clean === "/watch") {
    warm(loadWatchPage);
    return;
  }
  if (clean === "/deck") {
    warm(loadDeckPage);
    return;
  }
  if (clean === "/home") {
    warm(loadDeckHomePage);
    return;
  }
  if (clean === "/types" || clean.startsWith("/types/")) {
    warm(loadTypesPage);
    return;
  }
  if (clean === "/course") {
    warm(loadCoursePage);
    return;
  }
  if (clean === "/embed") {
    warm(loadEmbedStudy);
    return;
  }
  if (clean === "/more") {
    warm(loadMorePage);
    return;
  }
  if (clean.startsWith("/plugin/")) {
    warm(loadPluginScreenPage);
  }
}
