// Route chunks and hover/focus preloaders share the same import. Home stays eager.
import { createElement, useCallback, useEffect, useState, type ComponentProps, type ComponentType } from "react";

import { LazyBoundary, LazyFailure, reportMountError, type LazyMountKind } from "@/components/lazy-boundary";
import { isPhone } from "./device";
import { FEEDBACK_EVENT } from "./feedback-event";
import { recoverStalePage } from "./live-reload";
import { t } from "./i18n";
import { NOTE_GRAPH_EVENT } from "./note-graph-event";
import { ONBOARDING_TOUR_OPEN_EVENT } from "./onboarding-tour";
import { appPath } from "./router";
import { getWorkspaceHome } from "./sidebar-prefs";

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

type MountOptions = {
  /** What a failure looks like: a page or panel offers a retry in place, an optional host stays out of the way. */
  kind?: LazyMountKind;
  /** The window event that opens an optional host; it also starts the next attempt after a failure. */
  retryOn?: string;
};

const RETRY_STEPS_MS = [2_000, 8_000, 30_000, 60_000];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lazyNamed<T extends ComponentType<any>, K extends string, M extends Record<K, T>>(
  load: MemoLoader<M>,
  key: K,
  { kind = "page", retryOn }: MountOptions = {},
) {
  // The surrounding boundaries use a null fallback. Suspending on the import
  // can hold a ready screen behind React's fallback retry throttle (~300ms),
  // twice for a restored dock. Commit a normal update when the chunk arrives.
  function RouteChunk(props: ComponentProps<M[K]>) {
    const [module, setModule] = useState<M | undefined>(() => load.value);
    const [failure, setFailure] = useState<{ updating: boolean }>();
    const [attempt, setAttempt] = useState(0);
    const retry = useCallback(() => {
      setFailure(undefined);
      setAttempt((n) => n + 1);
    }, []);
    useEffect(() => {
      if (module) return;
      let active = true;
      void load().then((value) => {
        if (active) setModule(() => value);
      }, async (error) => {
        if (!active) return;
        const updating = await recoverStalePage(error);
        if (!active) return;
        if (!updating) reportMountError(error);
        setFailure({ updating });
      });
      return () => { active = false; };
    }, [module, attempt]);
    useEffect(() => {
      if (!failure || failure.updating || retryOn) return;
      window.addEventListener("online", retry);
      const timer = kind === "optional" ? setTimeout(retry, RETRY_STEPS_MS[Math.min(attempt, RETRY_STEPS_MS.length - 1)]) : undefined;
      return () => {
        window.removeEventListener("online", retry);
        clearTimeout(timer);
      };
    }, [failure, attempt, retry]);
    if (module) return createElement(module[key], props);
    if (!failure) return null;
    if (failure.updating) return kind === "optional" ? null : createElement("div", { role: "status", className: "p-4 text-sm" }, t("shell.update.notBackYetDesc"));
    return createElement(LazyFailure, { kind, retryOn, onRetry: retry });
  }
  return function LazyMount(props: ComponentProps<M[K]>) {
    return createElement(LazyBoundary, { kind, retryOn, mount: props, children: createElement(RouteChunk, props) });
  };
}

const OPTIONAL: MountOptions = { kind: "optional" };

const loadHomeShelf = memoLoad(() => import("@/components/home-shelf"));
export const LazyHomeShelf = lazyNamed(loadHomeShelf, "HomeShelf", OPTIONAL);
const loadDesktopNotes = memoLoad(() => import("@/components/desktop-notes"));
export const LazyDesktopNotes = lazyNamed(loadDesktopNotes, "DesktopNotes", OPTIONAL);
export const LazyDesktopActivity = lazyNamed(loadDesktopNotes, "DesktopActivity", OPTIONAL);

export const LazyLectureButton = lazyNamed(memoLoad(() => import("@/components/lecture")), "LectureButton", OPTIONAL);

const loadDecksPage = memoLoad(() => import("@/pages/decks"));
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
const loadCoursesPage = memoLoad(() => import("@/pages/courses"));
const loadCoursePage = memoLoad(() => import("@/pages/course"));
const loadGamesPage = memoLoad(() => import("@/pages/games"));
const loadEmbedStudy = memoLoad(() => import("@/pages/embed"));
const loadMorePage = memoLoad(() => import("@/pages/more"));
const loadPluginScreenPage = memoLoad(() => import("@/pages/plugin-screen"));
const loadNoteGraph = memoLoad(() => import("@/components/note-graph"));
const loadPhoneAsk = memoLoad(() => import("@/components/phone-ask"));
const loadAgentPanel = memoLoad(() => import("@/components/agent-panel"));
const loadMinimiChat = memoLoad(() => import("@/components/minimi-chat"));

export const LazyDecksPage = lazyNamed(loadDecksPage, "DecksPage");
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
export const LazyCoursesPage = lazyNamed(loadCoursesPage, "CoursesPage");
export const LazyCoursePage = lazyNamed(loadCoursePage, "CoursePage");
export const LazyGamesPage = lazyNamed(loadGamesPage, "GamesPage");
export const LazyEmbedStudy = lazyNamed(loadEmbedStudy, "EmbedStudy");
export const LazyMorePage = lazyNamed(loadMorePage, "MorePage");
export const LazyPluginScreenPage = lazyNamed(loadPluginScreenPage, "PluginScreenPage");
export const LazyNoteGraphHost = lazyNamed(loadNoteGraph, "NoteGraphHost", { kind: "optional", retryOn: NOTE_GRAPH_EVENT });
export const LazyPhoneAskPage = lazyNamed(loadPhoneAsk, "PhoneAskPage");
export const LazyAgentPanel = lazyNamed(loadAgentPanel, "AgentPanel", { kind: "panel" });
export const LazyDockHost = lazyNamed(loadAgentPanel, "DockHost", OPTIONAL);
export const LazyMinimiChat = lazyNamed(loadMinimiChat, "MinimiChat", OPTIONAL);

// Parts of the shell that wait for a click, a shortcut or an event.
export const loadAppContextMenu = memoLoad(() => import("@/components/app-context-menu"));
export const loadFinderPanel = memoLoad(() => import("@/components/deck-finder-panel"));
const loadSidebarChats = memoLoad(() => import("@/components/chat-sidebar"));
const loadGoldenTicket = memoLoad(() => import("@/components/golden-ticket"));
export const LazyAppContextMenu = lazyNamed(loadAppContextMenu, "AppContextMenu", OPTIONAL);
export const LazyFinderPanel = lazyNamed(loadFinderPanel, "FinderPanel", OPTIONAL);
export const LazySidebarChatsPanel = lazyNamed(loadSidebarChats, "SidebarChatsPanel", OPTIONAL);
export const LazyGoldenTicket = lazyNamed(loadGoldenTicket, "GoldenTicket", OPTIONAL);
export const LazyTour = lazyNamed(memoLoad(() => import("@/components/onboarding-tour")), "OnboardingTour", { kind: "optional", retryOn: ONBOARDING_TOUR_OPEN_EVENT });
export const LazyFeedbackDialog = lazyNamed(memoLoad(() => import("@/components/feedback-form")), "FeedbackDialog", { kind: "optional", retryOn: FEEDBACK_EVENT });
export const LazyAiConsentAtLaunch = lazyNamed(memoLoad(() => import("@/components/ai-consent")), "AiConsentAtLaunch", OPTIONAL);
export const LazyWinterGreetingHost = lazyNamed(memoLoad(() => import("@/components/winter-greeting")), "WinterGreetingHost", OPTIONAL);

// Phone shell: kept out of the desktop/web boot graph, but warmed on phones before the first
// render so Home, Decks, and the drawer commit as soon as the collection is ready.
const loadPhoneHome = memoLoad(() => import("@/components/phone-home"));
const loadPhoneDrawer = memoLoad(() => import("@/components/phone-drawer"));
const loadPhoneDecks = memoLoad(() => import("@/components/phone-decks"));
const loadPhoneSheets = memoLoad(() => import("@/components/phone-decks-sheets"));
export const LazyPhoneSheet = lazyNamed(loadPhoneSheets, "PhoneSheet", OPTIONAL);
export const LazyPhoneOptionList = lazyNamed(loadPhoneSheets, "PhoneOptionList", OPTIONAL);
export const LazyPhoneHome = lazyNamed(loadPhoneHome, "PhoneHome");
export const LazyPhoneDrawerHost = lazyNamed(loadPhoneDrawer, "PhoneDrawerHost", OPTIONAL);
export const LazyPhoneDecks = lazyNamed(loadPhoneDecks, "PhoneDecks");

function warm(load: () => Promise<unknown>): void {
  void load().catch(() => {});
}

if (isPhone()) {
  warm(loadPhoneHome);
  warm(loadPhoneDrawer);
  warm(loadPhoneDecks);
  warm(loadPhoneSheets);
  warm(loadDecksPage);
} else if (typeof location !== "undefined") {
  // Opened straight on one of these: its code starts loading with the app's, not after the first render.
  // Skip warming Decks on bare "/" when the workspace home redirects straight to /start (or another home).
  const launch = appPath();
  const bareRootRedirect = launch === "/" && !location.search && !location.hash && getWorkspaceHome() !== "/";
  if ((launch === "/" && !bareRootRedirect) || launch === "/decks" || launch === "/archive") warm(loadDecksPage);
  if (launch === "/agents" || launch === "/etudex") warm(loadSidebarChats);
}

/** Shell pieces nearly everyone opens, fetched once the first screen has settled. */
export function warmShellWhenIdle(): () => void {
  const run = () => {
    warm(loadAppContextMenu);
    warm(loadFinderPanel);
    warm(loadSidebarChats);
    warm(loadDecksPage);
  };
  let idleId: number | null = null;
  const timerId = setTimeout(() => {
    if (typeof requestIdleCallback === "function") {
      idleId = requestIdleCallback(run, { timeout: 3_000 });
    } else {
      run();
    }
  }, 3_000);
  return () => {
    clearTimeout(timerId);
    if (idleId !== null && typeof cancelIdleCallback === "function") cancelIdleCallback(idleId);
  };
}

export function preloadGoldenTicket(): void {
  warm(loadGoldenTicket);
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
  if (clean === "/" || clean === "/decks") {
    warm(loadDecksPage);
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
    warm(loadSidebarChats);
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
  if (clean === "/courses") {
    warm(loadCoursesPage);
    return;
  }
  if (clean === "/course") {
    warm(loadCoursePage);
    return;
  }
  if (clean === "/games" || clean.startsWith("/games/")) {
    warm(loadGamesPage);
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
