// Route chunks and hover/focus preloaders share the same import. Home and Library stay eager.
import { createElement, useEffect, useState, type ComponentProps, type ComponentType } from "react";

import { isPhone } from "./device";
import { recoverStalePage } from "./live-reload";
import { t } from "./i18n";

type MemoLoader<T> = (() => Promise<T>) & { value?: T };

function memoLoad<T>(loader: () => Promise<T>): MemoLoader<T> {
  let pending: Promise<T> | null = null;
  const load: MemoLoader<T> = () => {
    if (!pending) {
      pending = loader().then((value) => {
        load.value = value;
        return value;
      }, (err) => {
        pending = null;
        throw err;
      });
    }
    return pending;
  };
  return load;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lazyNamed<T extends ComponentType<any>, K extends string, M extends Record<K, T>>(
  load: MemoLoader<M>,
  key: K,
) {
  // The surrounding boundaries use a null fallback. Suspending on the import
  // can hold a ready screen behind React's fallback retry throttle (~300ms),
  // twice for a restored dock. Commit a normal update when the chunk arrives.
  return function RouteChunk(props: ComponentProps<M[K]>) {
    const [module, setModule] = useState<M | undefined>(() => load.value);
    const [failure, setFailure] = useState<{ error: unknown; updating: boolean }>();
    useEffect(() => {
      if (module) return;
      let active = true;
      void load().then((value) => {
        if (active) setModule(value);
      }, async (error) => {
        if (!active) return;
        const updating = await recoverStalePage(error);
        if (active) setFailure({ error, updating });
      });
      return () => { active = false; };
    }, [module]);
    if (failure?.updating) return createElement("div", { role: "status", className: "p-4 text-sm" }, t("shell.update.notBackYetDesc"));
    if (failure) throw failure.error;
    return module ? createElement(module[key], props) : null;
  };
}

const loadHomeShelf = memoLoad(() => import("@/components/home-shelf"));
export const LazyHomeShelf = lazyNamed(loadHomeShelf, "HomeShelf");
const loadDesktopNotes = memoLoad(() => import("@/components/desktop-notes"));
export const LazyDesktopNotes = lazyNamed(loadDesktopNotes, "DesktopNotes");
export const LazyDesktopActivity = lazyNamed(loadDesktopNotes, "DesktopActivity");

export const LazyLectureButton = lazyNamed(memoLoad(() => import("@/components/lecture")), "LectureButton");

const loadNotesPage = memoLoad(() => import("@/pages/notes"));
const loadEtudexPage = memoLoad(() => import("@/pages/etudex"));
const loadAgentGraphPage = memoLoad(() => import("@/pages/agent-graph"));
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
const loadNoteGraph = memoLoad(() => import("@/components/note-graph"));
const loadPhoneAsk = memoLoad(() => import("@/components/phone-ask"));
const loadAgentPanel = memoLoad(() => import("@/components/agent-panel"));
const loadMinimiChat = memoLoad(() => import("@/components/minimi-chat"));

export const LazyNotesPage = lazyNamed(loadNotesPage, "NotesPage");
export const LazyEtudexPage = lazyNamed(loadEtudexPage, "EtudexPage");
export const LazyAgentGraphPage = lazyNamed(loadAgentGraphPage, "AgentGraphPage");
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
export const LazyNoteGraphHost = lazyNamed(loadNoteGraph, "NoteGraphHost");
export const LazyPhoneAskPage = lazyNamed(loadPhoneAsk, "PhoneAskPage");
export const LazyAgentPanel = lazyNamed(loadAgentPanel, "AgentPanel");
export const LazyDockHost = lazyNamed(loadAgentPanel, "DockHost");
export const LazyMinimiChat = lazyNamed(loadMinimiChat, "MinimiChat");

// Phone shell: kept out of the desktop/web boot graph, but warmed on phones before the first
// render so Home, Decks, and the drawer commit as soon as the collection is ready.
const loadPhoneHome = memoLoad(() => import("@/components/phone-home"));
const loadPhoneDrawer = memoLoad(() => import("@/components/phone-drawer"));
const loadPhoneDecks = memoLoad(() => import("@/components/phone-decks"));
export const LazyPhoneHome = lazyNamed(loadPhoneHome, "PhoneHome");
export const LazyPhoneDrawerHost = lazyNamed(loadPhoneDrawer, "PhoneDrawerHost");
export const LazyPhoneDecks = lazyNamed(loadPhoneDecks, "PhoneDecks");

function warm(load: () => Promise<unknown>): void {
  void load().catch(() => {});
}

if (isPhone()) {
  warm(loadPhoneHome);
  warm(loadPhoneDrawer);
  warm(loadPhoneDecks);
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
  if (clean === "/ask") {
    warm(loadPhoneAsk);
    return;
  }
  if (clean === "/notes") {
    warm(loadNotesPage);
    return;
  }
  if (clean === "/agents/graph") {
    warm(loadAgentGraphPage);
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
