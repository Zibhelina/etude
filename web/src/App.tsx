import { shortcutBlocked, sidebarShortcut } from "@/lib/shortcut-blocked";
import { autoSync, MEDIA_EVENT, setMediaPending, STATUS_EVENT, syncStatus, type SyncSeen } from "@/lib/sync";
import { onWindowWake } from "@/lib/focus-wake";
import { Activity, Fragment, lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { tabShortcut } from "@/lib/tab-keys";
import { TooltipProvider } from "@/components/ui/tooltip";
import { navigate, navScroll, useLocation } from "@/lib/router";
import { cn } from "@/lib/utils";
import { InboxTrigger } from "@/components/notification-center";
import { NotificationToast } from "@/components/notification-toast";
import { SidebarEdge, Sidebar } from "@/components/sidebar";
import { StartPage } from "@/pages/start";
import { DecksPage } from "@/pages/decks";
import { CalendarReminders } from "@/pages/calendar/use-reminders";
import { parsePluginScreenRoute } from "@/lib/plugin-screen-route";
import { AGENT_SHORTCUT, WITH_KEY, announceDataChange, type AgentPanelSide } from "@/lib/agent-events";
import { agentPanelPageKey } from "@/lib/agent-panel-state";
import { AgentLauncher, useAgentLauncher, useAgentPanel } from "@/components/agent-launcher";
import { MinimiCorner, placeMinimiAt } from "@/components/minimi";
import { AppContextMenu } from "@/components/app-context-menu";
import { setMinimiHidden, useMinimiHidden } from "@/lib/minimi-hidden";
import { loadFunMode, useFunMode } from "@/lib/fun";
import { profileFrom, useAgentProfiles, type ProfileView } from "@/lib/agent-profiles";
import { loadHoliday } from "@/lib/holiday";
import { HolidaySnow } from "@/components/holiday";
import { loadMinimiFace } from "@/lib/minimi-face";
import { useUpdateDot } from "@/components/update-bar";
import { PhoneTabBar } from "@/components/phone-shell";
import { usePhone } from "@/lib/phone";
import { isLocal } from "@/lib/transport";
import { AiConsentAtLaunch } from "@/components/ai-consent";
import { isWinterGreetingLandingRoute, shouldShowWinterGreeting, WINTER_GREETING_OPEN_EVENT } from "@/lib/winter";
import { FeedbackHost } from "@/components/feedback-dialog";
import { OnboardingTour } from "@/components/onboarding-tour";
import { api } from "@/lib/api";
import { safeDecodeURIComponent } from "@/lib/http";
import { loadAvatar } from "@/lib/avatar";
import { AvatarDialogHost } from "@/components/avatar";
import { TerminalHost } from "@/components/terminal-host";
import { DeckFinder } from "@/components/deck-finder";
import { NOTE_GRAPH_EVENT } from "@/lib/note-graph-event";
import { PluginHost } from "@/components/plugin-host";
import { usePluginUiState } from "@/lib/plugin-ui";
import { isNativeApp } from "@/lib/platform";
import { TooSmallHost } from "@/components/too-small";
import { pulseShellMotion } from "@/lib/shell-motion";
import { reportShell, setShellHandler } from "@/lib/view-remote";
import { setNotesPagesOpen, SHOW_CHATS_EVENT, TOGGLE_DRAWER_EVENT, useDockedDrawer, useNotesPagesOpen, useNotesSlot } from "@/lib/sidebar-slot";
import { getCompactNavigation, getShowAllTools, seedCompactNavigation, useCompactNavigation, useShowAllTools, applySidebarItemsPatch, applyWorkspacePreset, getSidebarPrefs, getWorkspaceHome, markDesktopHomeMigrationDone, migrateExistingDesktopHome, needsAsyncDesktopHomeMigration, setWorkspaceHome, useSidebarPrefs, WORKSPACE_HOME_CHOICES, WORKSPACE_PRESETS_BY_ID, type WorkspaceHomeChoice } from "@/lib/sidebar-prefs";
import { useHomeDwell } from "@/lib/dwell";
import { refreshSidebarDueBadge } from "@/lib/home";
import { isScreenTab } from "@/lib/screen-tabs";
import { isChatTab, useDock } from "@/lib/agent-dock";
import { isEtudexPath, isNotesPath, isStartTabId } from "@/lib/workbench-nav";
import { ScreenDataKey, screenKey } from "@/lib/screen-refresh";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { screenFromPath, trackScreen } from "@/lib/telemetry";
import {
  LazyAgendaPage,
  LazyAgentPanel,
  LazyBrowsePage,
  LazyCoursePage,
  LazyDeckHomePage,
  LazyDeckPage,
  LazyDockHost,
  LazyEmbedStudy,
  LazyEtudexPage,
  LazyMarketPage,
  LazyMinimiChat,
  LazyMorePage,
  LazyNoteGraphHost,
  LazyNotesPage,
  LazyPluginScreenPage,
  LazySettingsPage,
  LazyStatsPage as StatsPage,
  LazyStudyPage,
  LazyTypesPage,
  LazyWatchPage,
} from "@/lib/lazy-pages";

/** Startup migration is independent of what Home displays and whether this device has AI consent. */
function useCollectionLaunch(skip: boolean, phone: boolean) {
  const [state, setState] = useState({ ready: false, isFreshInstall: false });
  useEffect(() => {
    if (skip) return;
    let live = true;
    async function launch() {
      // Preserve the historical desktop landing page, even after a browser storage reset.
      const migration = needsAsyncDesktopHomeMigration({ phone }) ? api.onboarding() : null;
      const [settings, legacy] = await Promise.allSettled([api.settings(), migration]);
      if (!live) return;
      if (legacy.status === "fulfilled" && legacy.value) {
        if (legacy.value.done && !legacy.value.show) migrateExistingDesktopHome({ hasExistingData: true });
        else markDesktopHomeMigrationDone();
      }
      const isFreshInstall = settings.status === "fulfilled" && settings.value.isFreshInstall === true;
      setState({ ready: true, isFreshInstall });
      if (phone || !isFreshInstall || settings.status !== "fulfilled" || settings.value.navigationPending !== true) return;
      if (!isLocal() && !/^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i.test(location.hostname)) return;
      // One atomic claim across windows. Recheck local customization *after* the server answers.
      const claim = await api.claimNavigationDefaults().catch(() => null);
      if (claim?.claimed) seedCompactNavigation(true);
    }
    void launch();
    return () => { live = false; };
  }, [skip, phone]);
  return state;
}

/** Pages that can refresh when sync brings in changes. */
const RELOAD_ON_SYNC = new Set(["/start", "/", "/deck", "/browse", "/home", "/stats", "/agenda", "/calendar", "/more"]);

const NARROW = "(max-width: 1279px)";
/** A desktop window this narrow shows the icon rail, whatever the sidebar was left as (it's still a desktop). Just under the iPad mini's 744, so tablets keep the sidebar they had. */
const RAIL_ONLY = "(max-width: 739px)";
/** Which screen a path is, for the screen entrance animation: a deck and its Library are different screens, /types/x stays /types. */
const tabOf = (p: string) => (p.startsWith("/types") ? "/types" : p);
const isStudy = (s: string) => s === "/study" || s === "/watch";
const isFillRoom = (s: string) => s === "/browse" || s === "/agenda" || s === "/calendar" || s === "/course" || s.startsWith("/plugin/");

/**
 * Changing screens: swaps immediately with a crisp opacity-only fade (no spring rise or fade-out stall),
 * resetting scroll to top on screen change. On desktop, study/fill App Rooms fit 100dvh cleanly while normal
 * rooms scroll with the window.
 */
const ScreenSwap = memo(function ScreenSwap({ path, page, dataKey = 0, roomMode = "scroll" }: { path: string; page: React.ReactNode; dataKey?: number; roomMode?: "scroll" | "study" | "fill" }) {
  const screen = tabOf(path);
  const screenRef = useRef(screen);
  screenRef.current = screen;
  useEffect(() => {
    navScroll.top = (to) => {
      const next = tabOf(new URL(to, location.origin).pathname);
      if (next === screenRef.current || isStudy(next)) window.scrollTo(0, 0);
    };
    return () => {
      navScroll.top = () => {};
    };
  }, []);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);
  const content = <Fragment key={screenKey(screen, dataKey)}>{page}</Fragment>;
  if (roomMode === "study") {
    return (
      <div key={screen} className="page-in et-screen-in screen-study is-room" data-app-room={screen}>
        <div className="screen-study-scroll" data-study-scroll>{content}</div>
      </div>
    );
  }
  if (roomMode === "fill") {
    return (
      <div key={screen} className="page-in et-screen-in screen-fill is-room" data-app-room={screen}>
        {content}
      </div>
    );
  }
  return (
    <div key={screen} className="page-in et-screen-in" data-app-room={screen}>
      {content}
    </div>
  );
});

/** Retain a pane-local, in-memory draft across detours without leaving its effects or shortcuts active. */
const HomeHost = memo(function HomeHost({ active, onEntry }: { active: boolean; onEntry(entry: boolean): void }) {
  const [visited, setVisited] = useState(active);
  if (active && !visited) setVisited(true);
  useLayoutEffect(() => {
    if (active) window.scrollTo(0, 0);
  }, [active]);
  if (!visited) return null;
  return (
    <Activity mode={active ? "visible" : "hidden"}>
      <div data-app-room="/start"><StartPage onEntry={onEntry} /></div>
    </Activity>
  );
});

/** Memoized workbench hosts so toggling sidebar/chrome state never re-renders mounted Notebook or Etudex trees.
 *  Each workbench mounts lazily on first visit (or Notebook drawer open) and stays mounted afterward so switching stays instant. */
const NotesWorkbenchHost = memo(function NotesWorkbenchHost({
  id,
  active,
}: {
  id: string | null;
  active: boolean;
}) {
  const dockedDrawer = useDockedDrawer();
  const notesSlot = useNotesSlot();
  const wantsNotes = active || dockedDrawer === "notes" || notesSlot !== null;
  const [mounted, setMounted] = useState(wantsNotes);
  if (wantsNotes && !mounted) setMounted(true);
  if (!mounted) return null;
  return (
    <div
      data-workbench-layer="notes"
      className={cn("workbench-layer", !active && "is-backgrounded")}
      aria-hidden={!active || undefined}
      inert={!active || undefined}
    >
      <Suspense fallback={null}>
        <LazyNotesPage id={id} active={active} />
      </Suspense>
    </div>
  );
});

const EtudexWorkbenchHost = memo(function EtudexWorkbenchHost({ active }: { active: boolean }) {
  const [mounted, setMounted] = useState(active);
  if (active && !mounted) setMounted(true);
  if (!mounted) return null;
  return (
    <div
      data-workbench-layer="etudex"
      className={cn("workbench-layer", !active && "is-backgrounded")}
      aria-hidden={!active || undefined}
      inert={!active || undefined}
    >
      <Suspense fallback={null}>
        <LazyEtudexPage active={active} />
      </Suspense>
    </div>
  );
});

const LazyWinterGreetingHost = lazy(() => import("@/components/winter-greeting").then((m) => ({ default: m.WinterGreetingHost })));

/** Loads the seasonal greeting chunk only when eligible to auto-open, previewed via query, or manually triggered. */
const LazyWinterGreetingGate = memo(function LazyWinterGreetingGate({
  enabled,
  autoOpen,
  onChanged,
}: {
  enabled: boolean;
  autoOpen: boolean;
  onChanged?: () => void;
}) {
  const [trigger, setTrigger] = useState<"none" | "auto" | "manual">(() => {
    if (!enabled) return "none";
    if (new URLSearchParams(location.search).get("winter-card") === "1") return "auto";
    if (autoOpen && shouldShowWinterGreeting()) return "auto";
    return "none";
  });

  useEffect(() => {
    if (!enabled || trigger !== "none") return;
    if (new URLSearchParams(location.search).get("winter-card") === "1" || (autoOpen && shouldShowWinterGreeting())) {
      setTrigger("auto");
      return;
    }
    const onOpen = () => setTrigger("manual");
    window.addEventListener(WINTER_GREETING_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(WINTER_GREETING_OPEN_EVENT, onOpen);
  }, [enabled, autoOpen, trigger]);

  if (trigger === "none") return null;
  return (
    <Suspense fallback={null}>
      <LazyWinterGreetingHost
        enabled={enabled}
        autoOpen={autoOpen}
        initialOpen={trigger === "manual"}
        onChanged={onChanged}
      />
    </Suspense>
  );
});

/** Mounts NoteGraphHost lazily only after the first NOTE_GRAPH_EVENT is dispatched. */
const LazyNoteGraphGate = memo(function LazyNoteGraphGate() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (mounted) return;
    const on = () => setMounted(true);
    window.addEventListener(NOTE_GRAPH_EVENT, on);
    return () => window.removeEventListener(NOTE_GRAPH_EVENT, on);
  }, [mounted]);
  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <LazyNoteGraphHost initialOpen />
    </Suspense>
  );
});

/** Mounts DockHost lazily once Notebook/Etudex is visited or any docked chat becomes active/shown. */
const LazyDockHostGate = memo(function LazyDockHostGate({
  workbenchActive,
  onChanged,
}: {
  workbenchActive: boolean;
  onChanged(final: boolean): void;
}) {
  const d = useDock();
  const hasActiveDock = d.chats.some((c) => d.shown[c.key] || d.metas[c.key]?.busy);
  const wantsDock = workbenchActive || hasActiveDock;
  const [mounted, setMounted] = useState(wantsDock);
  if (wantsDock && !mounted) setMounted(true);
  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <LazyDockHost onChanged={onChanged} />
    </Suspense>
  );
});

/** Memoized route host so sidebar mode/width or Ask panel toggles don't re-render the active screen. */
const RouteHost = memo(function RouteHost({
  path,
  search,
  dataKey,
  phone,
  roomMode,
}: {
  path: string;
  search: string;
  dataKey: number;
  phone: boolean;
  roomMode: "scroll" | "study" | "fill";
}) {
  const { t } = useI18n();
  const page = useMemo(() => {
    const params = new URLSearchParams(search);
    const studying = path === "/study" || path === "/watch";
    if (path === "/watch") {
      const deck = params.get("deck") ?? undefined;
      const q = params.get("q") ?? undefined;
      return <LazyWatchPage key={`${deck}|${q}`} scope={{ deck, q }} title={deck ? deck.split("::").pop()! : q ? t("shell.study.searchTitle", { query: q }) : t("shell.study.allCards")} />;
    }
    if (studying) {
      const deck = params.get("deck") ?? undefined;
      const q = params.get("q") ?? undefined;
      const card = params.get("card") ? Number(params.get("card")) : undefined;
      const ahead = params.get("ahead") === "1";
      const placement = (deck && params.get("placement")) || undefined;
      const warmup = params.get("mode") === "warmup" || undefined;
      const rawLimit = params.get("limit");
      const limit = rawLimit != null && rawLimit !== "" && Number.isFinite(Number(rawLimit)) ? Math.max(0, Math.floor(Number(rawLimit))) : undefined;
      const noNew = params.get("noNew") === "1" || warmup || undefined;
      const order = params.get("order") === "retrievability" ? ("retrievability" as const) : undefined;
      return <LazyStudyPage key={`${deck}|${q}|${card}|${ahead}|${placement}|${warmup}|${limit}|${noNew}|${order}`} scope={{ deck, q, ahead, placement, warmup, limit, noNew, order }} startCard={card} title={deck ? deck.split("::").pop()! : q ? t("shell.study.searchTitle", { query: q }) : t("shell.study.allCards")} />;
    }
    if (path === "/deck") return <LazyDeckPage key={params.get("name")} name={params.get("name") ?? ""} />;
    if (path === "/home") return <LazyDeckHomePage key={params.get("deck")} name={params.get("deck") ?? ""} />;
    if (path === "/browse") return <LazyBrowsePage initialQuery={params.get("q") ?? ""} openItem={params.get("item")} />;
    if (path.startsWith("/types")) return <LazyTypesPage id={path.split("/")[2] ? safeDecodeURIComponent(path.split("/")[2]) : null} />;
    if (path === "/stats") return <StatsPage key={params.get("deck") ?? "__all"} deck={params.get("deck") ?? undefined} />;
    if (path === "/agenda" || path === "/calendar") return <LazyAgendaPage />;
    if (path === "/settings") return <LazySettingsPage />;
    if (path === "/market") return <LazyMarketPage />;
    if (path === "/course") return <LazyCoursePage key={params.get("id")} id={params.get("id") ?? ""} />;
    if (path.startsWith("/plugin/")) {
      const ps = parsePluginScreenRoute(path);
      return ps ? <LazyPluginScreenPage key={`${ps.pluginId}:${ps.screenId}`} pluginId={ps.pluginId} screenId={ps.screenId} /> : <DecksPage key={path} archived={false} />;
    }
    if (path === "/notes") return phone ? <LazyNotesPage id={params.get("id")} /> : null;
    if (path === "/more") return <LazyMorePage />;
    return <DecksPage key={path} archived={params.get("archive") === "1"} />;
  }, [path, search, phone, t]);

  return (
    <Suspense fallback={null}>
      <ScreenSwap path={path} page={page} dataKey={dataKey} roomMode={roomMode} />
    </Suspense>
  );
});

/** Isolated remote shell reporter so sidebarPrefs/pagesOpen updates never re-render App root. */
const ShellReporter = memo(function ShellReporter({
  disabled,
  route,
  sidebar,
  panel,
  setSbMode,
  setPanelOpen,
}: {
  disabled: boolean;
  route: string;
  sidebar: SidebarMode;
  panel: boolean;
  setSbMode(m: SidebarMode): void;
  setPanelOpen(o: boolean): void;
}) {
  const pagesOpen = useNotesPagesOpen();
  const sidebarPrefs = useSidebarPrefs();
  const compactNavigation = useCompactNavigation();
  const showAllTools = useShowAllTools();
  const shellRef = useRef({ setSbMode, setPanelOpen, route, sidebar, pages: pagesOpen, panel });
  shellRef.current = { setSbMode, setPanelOpen, route, sidebar, pages: pagesOpen, panel };
  useEffect(() => {
    const pushPrefs = (nextRoute?: string) => {
      const p = getSidebarPrefs();
      const s = shellRef.current;
      reportShell(nextRoute ?? s.route, {
        sidebar: s.sidebar,
        pages: s.pages,
        panel: s.panel,
        sidebarHidden: [...p.hidden],
        compactNavigation: getCompactNavigation(),
        showAllTools: getShowAllTools(),
        workspaceMode: p.mode,
        workspaceHome: p.home,
      });
    };
    setShellHandler((c) => {
      if (c.action === "sidebar") shellRef.current.setSbMode(c.mode);
      else if (c.action === "pages") setNotesPagesOpen(c.open);
      else if (c.action === "panel") shellRef.current.setPanelOpen(c.open);
      else if (c.action === "go") navigate(c.route, { top: true });
      else if (c.action === "sidebar-items") {
        applySidebarItemsPatch(c);
        pushPrefs();
      } else if (c.action === "workspace") {
        if (!(c.preset in WORKSPACE_PRESETS_BY_ID)) throw new Error(`unknown workspace preset "${String(c.preset)}"`);
        applyWorkspacePreset(c.preset);
        const home = getWorkspaceHome();
        if (c.go) navigate(home, { top: true });
        pushPrefs(c.go ? home : undefined);
      } else if (c.action === "workspace-home") {
        if (!(WORKSPACE_HOME_CHOICES as readonly string[]).includes(c.home)) {
          throw new Error(`unknown startup home "${String(c.home)}"`);
        }
        const home = c.home as WorkspaceHomeChoice;
        if (getSidebarPrefs().hidden.includes(home)) {
          throw new Error(`cannot set startup home to hidden sidebar item "${home}" (show it first)`);
        }
        setWorkspaceHome(home);
        if (c.go) navigate(home, { top: true });
        pushPrefs(c.go ? home : undefined);
      }
    });
    return () => setShellHandler(null);
  }, []);
  useEffect(() => {
    if (!disabled) {
      reportShell(route, {
        sidebar,
        pages: pagesOpen,
        panel,
        sidebarHidden: [...sidebarPrefs.hidden],
        compactNavigation,
        showAllTools,
        workspaceMode: sidebarPrefs.mode,
        workspaceHome: sidebarPrefs.home,
      });
    }
  }, [disabled, route, sidebar, pagesOpen, panel, sidebarPrefs, compactNavigation, showAllTools]);
  return null;
});


/** Default to the Studio Rail. Keep an explicit expanded preference while a narrow window forces the rail. */
export type SidebarMode = "open" | "rail" | "none";
const MODE_KEY = "etude.sidebar.mode";
const readMode = (): SidebarMode => {
  const m = localStorage.getItem(MODE_KEY);
  return m === "open" || m === "none" ? m : "rail";
};
function useSidebar(auto: boolean) {
  const [mode, setMode] = useState<SidebarMode>(readMode);

  const set = useRef((_m: SidebarMode) => {});
  set.current = (next) => {
    if (next !== shownRef.current) pulseShellMotion(220);
    localStorage.setItem(MODE_KEY, next);
    setMode(next);
  };
  const setStable = useCallback((m: SidebarMode) => set.current(m), []);
  const shown: SidebarMode = auto && mode === "open" ? "rail" : mode;
  const shownRef = useRef<SidebarMode>(shown);
  shownRef.current = shown;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      // Ctrl+T / Ctrl+W belong to the Notebook's and Ask's tabs (even in a canvas); never let the window close.
      if (tabShortcut(e)) e.preventDefault();
      const action = sidebarShortcut(e);
      if (!action) return;
      e.preventDefault();
      if (action === "dismiss") toast.dismiss();
      else if (action === "toggle") set.current(shownRef.current === "none" ? "rail" : "none");
      else if (action === "rail") set.current(shownRef.current === "open" ? "rail" : "none");
      else set.current(shownRef.current === "none" ? "rail" : "open");
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  return [shown, setStable] as const;
}

function useMedia(q: string) {
  const [on, setOn] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const h = () => setOn(m.matches);
    m.addEventListener("change", h);
    return () => m.removeEventListener("change", h);
  }, [q]);
  return on;
}

// Redirect bare "/" to the configured workspace home at most once per app startup.
let initialHomeDone = false;
// Check pre-existing desktop preferences once, before any startup migration.
let syncHomeMigrationChecked = false;

export function App() {
  const { t } = useI18n();
  const { path, params, hash } = useLocation();
  const pluginUi = usePluginUiState();
  const fun = useFunMode();
  const phone = usePhone();
  const { ready: collectionReady, isFreshInstall } = useCollectionLaunch(path === "/embed", phone);
  if (path !== "/embed" && !syncHomeMigrationChecked) {
    syncHomeMigrationChecked = true;
    migrateExistingDesktopHome({ phone });
  }
  const bareRoot = path === "/" && params.size === 0 && !hash;
  const pluginLaunch = useRef(bareRoot);
  if (!bareRoot) pluginLaunch.current = false;
  const awaitingDesktopMigration =
    !initialHomeDone && bareRoot && !collectionReady && needsAsyncDesktopHomeMigration({ phone });
  const workspaceHome = getWorkspaceHome();
  const resolvedHome = phone && isEtudexPath(workspaceHome) ? "/ask" : workspaceHome;
  const pendingHome =
    !initialHomeDone &&
    !awaitingDesktopMigration &&
    bareRoot &&
    resolvedHome !== "/"
      ? resolvedHome
      : null;
  useLayoutEffect(() => {
    if (path === "/archive") navigate("/?library=1&archive=1", { replace: true, top: true });
    if (!phone && path === "/ask") navigate("/agents" + location.search + location.hash, { replace: true, top: true });
  }, [path, phone]);
  useLayoutEffect(() => {
    if (initialHomeDone || awaitingDesktopMigration) return;
    initialHomeDone = true;
    if (pendingHome) navigate(pendingHome, { replace: true, top: true });
  }, [awaitingDesktopMigration, pendingHome]);
  // Fun mode on desktop and iPad: ⌘J and a tap on Minimi open his mini chat; the side panel is one click away from it.
  const minimiOff = useMinimiHidden();
  // The corner follows the default agent profile: Minimi (in Fun mode), another profile's body, or a round button.
  // The corner shows whoever you last talked to, when that one has a body to sit there; it stays theirs after the chat closes.
  const profiles = useAgentProfiles();
  const [chatWith, setChatWithRaw] = useState<string | null>(() => localStorage.getItem(WITH_KEY));
  const setChatWith = useCallback((id: string | null) => {
    if (!id) return;
    localStorage.setItem(WITH_KEY, id);
    setChatWithRaw(id);
  }, []);
  const hasBody = (p: ProfileView) => (p.body === "minimi" ? fun : !!p.body);
  const byDefault = profileFrom(profiles, null);
  const talking = chatWith ? profileFrom(profiles, chatWith) : null;
  const lead = talking && hasBody(talking) ? talking : byDefault;
  const [entry, setEntry] = useState(true);
  const canLaunch = useAgentLauncher(lead.id) && !(path === "/start" && entry);
  const seated = canLaunch && hasBody(lead);
  const funRef = useRef({ fun: seated, phone, minimiOff, canLaunch });
  funRef.current = { fun: seated, phone, minimiOff, canLaunch };
  // With Minimi put away, ⌘J opens the side panel: his mini chat would have nobody to sit beside.
  const agentPath = pendingHome ?? path;
  const agentPageKey = agentPanelPageKey(agentPath);
  const lastAgentPageKeyRef = useRef(agentPageKey);
  const agentPageSwitched = lastAgentPageKeyRef.current !== agentPageKey;
  useEffect(() => {
    lastAgentPageKeyRef.current = agentPageKey;
  }, [agentPageKey]);
  const agent = useAgentPanel(
    agentPath,
    () => funRef.current.fun && !funRef.current.phone && !funRef.current.minimiOff && !studyingRef.current,
    () => funRef.current.canLaunch,
    { ready: !pendingHome && !awaitingDesktopMigration && path !== "/embed" },
  );
  const onNotes = !phone && isNotesPath(path);
  const onEtudex = !phone && isEtudexPath(path);
  const onWorkbench = onNotes || onEtudex;
  const showAgentPanel = agent.open && !onEtudex;
  const panelSide: AgentPanelSide = !phone ? agent.side : "right";
  const narrow = useMedia(NARROW);
  const railOnly = useMedia(RAIL_ONLY);
  const agentCramped = useMedia("(max-width: 719px)");
  const dockedDesktopPanel = !phone && !agentCramped;
  const prevShowAgentRef = useRef(showAgentPanel);
  const prevPanelSideRef = useRef(panelSide);
  useEffect(() => {
    const toggledOpen = prevShowAgentRef.current !== showAgentPanel;
    const toggledSide = prevPanelSideRef.current !== panelSide;
    if (toggledOpen) {
      prevShowAgentRef.current = showAgentPanel;
      if (showAgentPanel || !dockedDesktopPanel || narrow) pulseShellMotion(180);
    }
    if (toggledSide) {
      prevPanelSideRef.current = panelSide;
      if (showAgentPanel) pulseShellMotion(180);
    }
  }, [showAgentPanel, panelSide, dockedDesktopPanel, narrow]);
  const [sbMode, setSbMode] = useSidebar((showAgentPanel && narrow) || railOnly);
  useEffect(() => void loadFunMode(), []);
  useEffect(() => void loadHoliday(), []);
  useEffect(() => void loadMinimiFace(), []);
  // On phone layout, /agents and /etudex map cleanly to /ask so the Etudex preset never dead-ends.
  useEffect(() => {
    if (phone && isEtudexPath(path)) navigate("/ask", { replace: true });
  }, [phone, path]);
  // On phone layout, /ask opens the Ask sheet and normalizes the underlying route to "/".
  useEffect(() => {
    if (phone && path === "/ask") {
      agent.setOpen(true, "/");
      navigate("/", { replace: true });
    }
  }, [phone, path, agent.setOpen]);
  useEffect(() => {
    trackScreen(screenFromPath(path));
  }, [path]);
  // Readwise-style >=10s dwell tracking for decks and notes so accidental clicks never pollute Home.
  const dwellTarget = (() => {
    if (path === "/deck" || path === "/study" || path === "/watch") {
      const deckName = params.get("name") ?? params.get("deck");
      return deckName ? { kind: "deck" as const, id: deckName } : null;
    }
    if (path === "/notes") {
      const noteId = params.get("id");
      if (noteId && !noteId.startsWith("fs:") && !isChatTab(noteId) && !isStartTabId(noteId) && !isScreenTab(noteId)) {
        return { kind: "page" as const, id: noteId };
      }
    }
    return null;
  })();
  useHomeDwell(dwellTarget?.kind ?? null, dwellTarget?.id ?? null);
  // Global desktop `G` then `H` chord (600ms window) navigates to Home (`/start`). Never bound on native mobile.
  useEffect(() => {
    if (phone || isNativeApp()) return;
    let gAt = 0;
    const onChord = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (shortcutBlocked(e)) { gAt = 0; return; }
      const k = e.key.toLowerCase();
      const nowMs = Date.now();
      if (k === "g") {
        gAt = nowMs;
      } else if (k === "h" && gAt > 0 && nowMs - gAt <= 600) {
        gAt = 0;
        e.preventDefault();
        navigate("/start", { top: true });
      } else {
        gAt = 0;
      }
    };
    window.addEventListener("keydown", onChord);
    return () => window.removeEventListener("keydown", onChord);
  }, [phone]);
  // Optional user-opted-in plugin Home screen override (suspended immediately in Safe Mode or via ?library=1;
  // yields to an initial workspace-home redirect so startup doesn't double-redirect).
  useEffect(() => {
    if (pendingHome || awaitingDesktopMigration) return;
    if (isNativeApp() || pluginUi.safeMode || !pluginUi.homeScreen) return;
    if (!pluginLaunch.current || !bareRoot) return;
    const { pluginId, screenId } = pluginUi.homeScreen;
    const sum = pluginUi.summaries.find((s) => s.pluginId === pluginId);
    if (!sum || !sum.screens.some((s) => s.id === screenId)) return;
    navigate(`/plugin/${encodeURIComponent(pluginId)}/${encodeURIComponent(screenId)}`, { replace: true, top: true });
  }, [pendingHome, awaitingDesktopMigration, bareRoot, pluginUi.safeMode, pluginUi.homeScreen, pluginUi.summaries]);
  const studying = path === "/study" || path === "/watch";
  const fullStudy = studying && phone;
  const notesId = useRef<string | null>(null);
  if (path === "/notes") notesId.current = params.get("id");
  const desktopRoomMode: "scroll" | "study" | "fill" = !phone && !onWorkbench ? (studying ? "study" : isFillRoom(path) ? "fill" : "scroll") : "scroll";
  const studyingRef = useRef(studying);
  studyingRef.current = studying;
  useEffect(() => {
    if (!seated || phone || studying || minimiOff || agent.open) agent.setMini(false);
  }, [seated, phone, studying, minimiOff, agent.open]);
  // Sync on its own, so every device shows the same collection without anyone pressing Sync:
  // local changes go up within ~10 s, other devices' changes come down every 30 s and whenever
  // the app comes back to the front. Not during a study session, which syncs when it ends.
  const received = useRef<number | null>(null);
  const pathRef = useRef(path);
  pathRef.current = path;
  // Media files follow the collection in the background. While they come in, the status is read every few
  // seconds, also during a study session, and open cards and pages hear when files arrive.
  const mediaReceived = useRef<number | null>(null);
  const [mediaActive, setMediaActive] = useState(false);
  const noteMedia = useCallback((st: SyncSeen | null) => {
    const m = st?.media;
    if (!m) return;
    if (mediaReceived.current !== null && m.received > mediaReceived.current) window.dispatchEvent(new Event(MEDIA_EVENT));
    mediaReceived.current = m.received;
    setMediaActive(m.active);
    setMediaPending(m.active || !!m.error);
  }, []);
  useEffect(() => {
    if (!mediaActive) return;
    const t = setInterval(() => void syncStatus(true).then(noteMedia), 2000);
    return () => clearInterval(t);
  }, [mediaActive, noteMedia]);
  useEffect(() => {
    const h = (e: Event) => noteMedia((e as CustomEvent<SyncSeen>).detail);
    window.addEventListener(STATUS_EVENT, h);
    // Once on opening too: the app may open on a study session, which doesn't sync, while media still comes in.
    void syncStatus().then(noteMedia);
    return () => window.removeEventListener(STATUS_EVENT, h);
  }, [noteMedia]);
  useEffect(() => {
    if (studying) return;
    let stop = false;
    const run = async (o?: { pendingOnly?: boolean }) => {
      const st = await autoSync(o);
      if (stop || typeof st?.received !== "number") return;
      const before = received.current;
      received.current = st.received;
      // Deck and Browse refresh their open editors in place.
      if (before !== null && st.received > before && RELOAD_ON_SYNC.has(pathRef.current)) setDataKey((k) => k + 1);
    };
    void run();
    const pull = setInterval(() => void run(), 30_000);
    const push = setInterval(() => void run({ pendingOnly: true }), 10_000);
    const wake = () => document.visibilityState === "visible" && void run();
    const offWake = onWindowWake(wake, { visibility: true, cooldownMs: 1500 });
    window.addEventListener("online", wake);
    return () => {
      stop = true;
      clearInterval(pull);
      clearInterval(push);
      offWake();
      window.removeEventListener("online", wake);
    };
  }, [studying]);
  const updateDot = useUpdateDot();
  // Bumped after the assistant changed something, so the page remounts and reloads its data.
  const [dataKey, setDataKey] = useState(0);
  useEffect(() => {
    if (dataKey > 0) refreshSidebarDueBadge();
  }, [dataKey]);
  const panelPresence = usePresence(showAgentPanel, dockedDesktopPanel ? 0 : EXIT_MS.drawer);
  const panelMounted = dockedDesktopPanel ? showAgentPanel : panelPresence.mounted;
  const panelClosing = dockedDesktopPanel ? false : panelPresence.closing;
  const launcherVisible = canLaunch && !agent.open && !onEtudex && !phone && !minimiOff && path !== "/course" && !seated;
  const launcherPresence = usePresence(launcherVisible, 160);
  const shellRendered = !pendingHome && !awaitingDesktopMigration && path !== "/embed" && !fullStudy;
  const shellHydratedRef = useRef(false);
  useEffect(() => {
    if (shellRendered) shellHydratedRef.current = true;
  }, [shellRendered]);
  const miniPresence = usePresence(agent.mini && !onEtudex, 245);
  // Your picture: read once, and again when a sync brought changes (another device may have picked a new one).
  useEffect(() => void loadAvatar(), [dataKey]);
  const search = params.toString();
  const route = path + (search ? `?${search}` : "") + (hash || "");
  const sbModeRef = useRef<SidebarMode>(phone ? "none" : sbMode);
  sbModeRef.current = phone ? "none" : sbMode;
  // A chat or Workbench topbar toggle asked for a drawer while the sidebar was completely hidden: surface the rail.
  useEffect(() => {
    const h = () => {
      if (sbModeRef.current === "none") setSbMode("rail");
    };
    window.addEventListener(SHOW_CHATS_EVENT, h);
    window.addEventListener(TOGGLE_DRAWER_EVENT, h);
    return () => {
      window.removeEventListener(SHOW_CHATS_EVENT, h);
      window.removeEventListener(TOGGLE_DRAWER_EVENT, h);
    };
  }, [setSbMode]);
  const handleAgentClose = useCallback(() => agent.setOpen(false), [agent.setOpen]);
  const handleAgentOpen = useCallback(() => agent.setOpen(true), [agent.setOpen]);
  const handleEnsureSidebar = useCallback(() => setSbMode("rail"), [setSbMode]);
  const handleToggleMini = useCallback(() => agent.setMini((m) => !m), [agent.setMini]);
  const handleCloseMini = useCallback(() => agent.setMini(false), [agent.setMini]);
  const handleDataChanged = useCallback((final = true) => {
    announceDataChange();
    if (final) setDataKey((k) => k + 1);
  }, []);
  const contextExtraRef = useRef({ canLaunch, minimiOff, studying, seated, leadName: lead.name, t });
  contextExtraRef.current = { canLaunch, minimiOff, studying, seated, leadName: lead.name, t };
  const handleContextExtra = useCallback((x: number, y: number) => {
    const s = contextExtraRef.current;
    if (s.studying || !s.canLaunch) return [];
    return s.minimiOff
      ? [
          s.seated
            ? { label: s.t("shell.context.showAgent", { name: s.leadName }), shortLabel: "Show", iconKind: "show" as const, onSelect: () => (placeMinimiAt(x, y), setMinimiHidden(false)) }
            : { label: s.t("shell.context.showAskButton"), shortLabel: "Show Ask", iconKind: "show" as const, onSelect: () => setMinimiHidden(false) },
        ]
      : [
          s.seated
            ? { label: s.t("shell.context.hideAgent", { name: s.leadName }), shortLabel: "Hide", iconKind: "hide" as const, onSelect: () => setMinimiHidden(true) }
            : { label: s.t("shell.context.hideAskButton"), shortLabel: "Hide Ask", iconKind: "hide" as const, onSelect: () => setMinimiHidden(true) },
        ];
  }, []);
  if (pendingHome || awaitingDesktopMigration) return null;
  if (path === "/embed") {
    const deck = params.get("deck") ?? undefined;
    const q = params.get("q") ?? undefined;
    const card = params.get("card") ? Number(params.get("card")) : undefined;
    const title = params.get("title") ?? (deck ? deck.split("::").pop()! : q ? q : "Etude");
    return (
      <TooltipProvider delayDuration={300}>
        <Suspense fallback={null}>
          <LazyEmbedStudy scope={{ deck, q }} limit={Math.max(1, Number(params.get("n") ?? 10))} cardId={card} title={title} />
        </Suspense>
      </TooltipProvider>
    );
  }

  return (
    <TerminalHost enabled={!phone && !isNativeApp() && !isLocal() && path !== "/embed" && window.top === window} active={onEtudex}>
    <TooltipProvider delayDuration={300}>
      <TooSmallHost disabled={path === "/embed"} />
      <ShellReporter
        disabled={path === "/embed"}
        route={route}
        sidebar={phone ? "none" : sbMode}
        panel={agent.open}
        setSbMode={setSbMode}
        setPanelOpen={agent.setOpen}
      />
      {/* Etude's right-click menu instead of the browser's (not in an embed, which lives inside someone else's page). */}
      {!phone && path !== "/embed" && (
        <AppContextMenu
          path={path}
          sidebar={fullStudy ? null : sbMode}
          onSidebar={setSbMode}
          extra={handleContextExtra}
        />
      )}
      {fullStudy ? (
        <RouteHost
          path={path}
          search={search}
          dataKey={0}
          phone={phone}
          roomMode="scroll"
        />
      ) : (
        <div
          data-shell-root
          className="flex min-h-dvh"
          data-agent-open={showAgentPanel}
          data-agent-side={panelSide}
          style={{
            "--agent-offset": !onEtudex && panelMounted && panelSide === "right" ? `${agent.width}px` : "0px",
            "--agent-left-offset": !onEtudex && panelMounted && panelSide === "left" ? `${agent.width}px` : "0px",
          } as React.CSSProperties}
        >
          {!phone && <Sidebar path={path === "/etudex" ? "/agents" : path} mode={sbMode} onMode={setSbMode} />}
          {!phone && sbMode === "none" && <SidebarEdge onMode={setSbMode} />}
          <div
            data-shell-workspace
            className={cn("flex min-w-0 flex-1", dockedDesktopPanel && panelSide === "left" && "flex-row-reverse")}
          >
            {/* Room under the last row for the corner Minimi or ε, and on a phone for the tab island and its fade. */}
            <ScreenDataKey.Provider value={dataKey}>
            <main
              inert={(phone && showAgentPanel) || undefined}
              className={cn(
                "min-w-0 flex-1",
                phone
                  ? path === "/course" || path.startsWith("/plugin/") || path === "/agenda" || path === "/calendar"
                    ? "pb-0 phone:overflow-x-clip"
                    : "pb-32 phone:overflow-x-clip phone:pb-[calc(var(--tabbar-h)+2.5rem)]"
                  : onWorkbench || desktopRoomMode !== "scroll"
                    ? "pb-0"
                    : "pb-32",
              )}
            >
              <HomeHost active={path === "/start"} onEntry={setEntry} />
              {path !== "/start" && (phone || !onWorkbench) && (
                <RouteHost
                  path={path}
                  search={search}
                  dataKey={dataKey}
                  phone={phone}
                  roomMode={phone ? "scroll" : desktopRoomMode}
                />
              )}
              {!phone && (
                <NotesWorkbenchHost
                  id={onNotes ? notesId.current : null}
                  active={onNotes}
                />
              )}
              {!phone && <EtudexWorkbenchHost active={onEtudex} />}
            </main>
            </ScreenDataKey.Provider>
            {!onEtudex && panelMounted && (
              <Suspense fallback={null}>
                <LazyAgentPanel
                  closing={panelClosing}
                  animateOpen={shellHydratedRef.current && !agentPageSwitched}
                  presenceProps={panelPresence.props}
                  onProfile={setChatWith}
                  width={agent.width}
                  setWidth={agent.setWidth}
                  side={panelSide}
                  onToggleSide={agent.toggleSide}
                  onClose={handleAgentClose}
                  onChanged={handleDataChanged}
                />
              </Suspense>
            )}
          </div>
          {!onEtudex && !panelMounted && !phone && !minimiOff && path !== "/course" && seated && (
            <>
              <MinimiCorner key={lead.body === "minimi" ? "minimi" : lead.id} profile={lead} onOpen={handleToggleMini} shortcut={AGENT_SHORTCUT} talking={agent.mini} />
              {miniPresence.mounted && (
                <Suspense fallback={null}>
                  <LazyMinimiChat
                    presenceProps={miniPresence.props}
                    onProfile={setChatWith}
                    onClose={handleCloseMini}
                    onExpand={handleAgentOpen}
                    onChanged={handleDataChanged}
                  />
                </Suspense>
              )}
            </>
          )}
          {canLaunch && !onEtudex && launcherPresence.mounted && (
            <AgentLauncher
              profile={lead}
              closing={launcherPresence.closing}
              animateEnter={shellHydratedRef.current}
              presenceProps={launcherPresence.props}
              onOpen={handleAgentOpen}
            />
          )}
          {phone && (
            <div className="contents [&_.phone-nav]:ml-14">
              <PhoneTabBar path={path} updateDot={updateDot} />
              <div data-shell-tabs className="fixed bottom-[calc(max(12px,env(safe-area-inset-bottom))+5px)] left-[max(14px,env(safe-area-inset-left))] z-[31]">
                <InboxTrigger phone />
              </div>
            </div>
          )}
        </div>
      )}
      {path !== "/embed" && <LazyDockHostGate workbenchActive={onWorkbench} onChanged={handleDataChanged} />}
      {path !== "/embed" && <AvatarDialogHost />}
      {path !== "/embed" && <FeedbackHost />}
      {/* The iPhone app: AI set up before it asked for an OK gets asked once, once the collection is ready. */}
      <AiConsentAtLaunch enabled={collectionReady && path !== "/embed"} />
      <LazyWinterGreetingGate
        enabled={collectionReady && !studying && path !== "/embed"}
        autoOpen={isWinterGreetingLandingRoute(path, search)}
        onChanged={handleDataChanged}
      />
      {path !== "/embed" && !fullStudy && (
        <OnboardingTour
          ready={collectionReady}
          isFreshInstall={isFreshInstall}
          phone={phone}
          path={path}
          search={search}
          sidebarMode={sbMode}
          onEnsureSidebar={handleEnsureSidebar}
        />
      )}
      {/* Without a local terminal, Browse and Deck keep Ctrl/⌘K for their own search. */}
      <DeckFinder enabled={!studying && path !== "/embed" && path !== "/browse" && path !== "/deck"} />
      {path !== "/embed" && !phone && <LazyNoteGraphGate />}
      {path !== "/embed" && <CalendarReminders />}
      {path !== "/embed" && !isNativeApp() && <PluginHost />}
      <HolidaySnow hidden={studying} />
      {collectionReady && path !== "/embed" && <NotificationToast />}
      <Toaster position={phone ? "bottom-center" : "top-center"} mobileOffset={phone ? { bottom: studying ? 104 : 92, left: 12, right: 12 } : undefined} />
    </TooltipProvider>
    </TerminalHost>
  );
}
