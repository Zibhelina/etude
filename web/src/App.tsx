import { autoSync, MEDIA_EVENT, setMediaPending, STATUS_EVENT, syncStatus, type SyncSeen } from "@/lib/sync";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { tabShortcut } from "@/lib/tab-keys";
import { TooltipProvider } from "@/components/ui/tooltip";
import { navigate, navScroll, useLocation } from "@/lib/router";
import { cn } from "@/lib/utils";
import { SidebarEdge, Sidebar } from "@/components/sidebar";
import { StartPage } from "@/pages/start";
import { DecksPage } from "@/pages/decks";
import { StudyPage } from "@/pages/study";
import { WatchPage } from "@/pages/watch";
import { DeckHomePage } from "@/pages/deck-home";
import { DeckPage } from "@/pages/deck";
import { BrowsePage } from "@/pages/browse";
import { TypesPage } from "@/pages/types";
import { StatsPage } from "@/pages/stats";
import { AgendaPage } from "@/pages/agenda";
import { CalendarReminders } from "@/pages/calendar/use-reminders";
import { SettingsPage } from "@/pages/settings";
import { EmbedStudy } from "@/pages/embed";
import { MarketPage } from "@/pages/market";
import { CoursePage } from "@/pages/course";
import { parsePluginScreenRoute, PluginScreenPage } from "@/pages/plugin-screen";
import { NotesPage } from "@/pages/notes";
import { EtudexPage } from "@/pages/etudex";
import { AGENT_SHORTCUT, AgentLauncher, AgentPanel, DockHost, WITH_KEY, announceDataChange, useAgentPanel } from "@/components/agent-panel";
import { MinimiCorner, placeMinimiAt } from "@/components/minimi";
import { AppContextMenu } from "@/components/app-context-menu";
import { setMinimiHidden, useMinimiHidden } from "@/lib/minimi-hidden";
import { MinimiChat } from "@/components/minimi-chat";
import { loadFunMode, useFunMode } from "@/lib/fun";
import { profileFrom, useAgentProfiles, type ProfileView } from "@/lib/agent-profiles";
import { loadHoliday } from "@/lib/holiday";
import { HolidaySnow } from "@/components/holiday";
import { loadMinimiFace } from "@/lib/minimi-face";
import { useUpdateDot } from "@/components/update-bar";
import { PhoneTabBar } from "@/components/phone-shell";
import { MorePage } from "@/pages/more";
import { usePhone } from "@/lib/phone";
import { Onboarding, ONBOARDING_EVENT } from "@/components/onboarding";
import { AiConsentAtLaunch } from "@/components/ai-consent";
import { FeedbackHost } from "@/components/feedback-dialog";
import { api } from "@/lib/api";
import { safeDecodeURIComponent } from "@/lib/http";
import { loadAvatar } from "@/lib/avatar";
import { AvatarDialogHost } from "@/components/avatar";
import { DeckFinder } from "@/components/deck-finder";
import { NoteGraphHost } from "@/components/note-graph";
import { PluginHost } from "@/components/plugin-host";
import { usePluginUiState } from "@/lib/plugin-ui";
import { isNativeApp } from "@/lib/platform";
import { TooSmall, useTooSmall } from "@/components/too-small";
import { reportShell, setShellHandler } from "@/lib/view-remote";
import { setNotesPagesOpen, SHOW_CHATS_EVENT, TOGGLE_DRAWER_EVENT, useNotesPagesOpen } from "@/lib/sidebar-slot";
import { applySidebarItemsPatch, applyWorkspacePreset, getSidebarPrefs, getWorkspaceHome, markDesktopHomeMigrationDone, migrateExistingDesktopHome, needsAsyncDesktopHomeMigration, setWorkspaceHome, useSidebarPrefs, WORKSPACE_HOME_CHOICES, WORKSPACE_PRESETS_BY_ID, type WorkspaceHomeChoice } from "@/lib/sidebar-prefs";
import { useHomeDwell } from "@/lib/dwell";
import { refreshSidebarDueBadge } from "@/lib/home";
import { isScreenTab } from "@/lib/screen-tabs";
import { isChatTab } from "@/lib/agent-dock";
import { isEtudexPath, isNotesPath, isStartTabId } from "@/lib/workbench-nav";
import { ScreenDataKey } from "@/components/screen-view";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { screenFromPath, trackScreen } from "@/lib/telemetry";

/** First-run setup: shown when the collection has no decks and setup wasn't finished or skipped, or on request. */
function useOnboarding(skip: boolean, phone: boolean) {
  const [open, setOpen] = useState(false);
  // Whether the collection answered whether setup shows: until then nothing else asks for attention at launch.
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (skip) return;
    let live = true;
    api
      .onboarding()
      .then((o) => {
        if (!live) return;
        if (!phone) {
          if (o.done && !o.show) migrateExistingDesktopHome({ phone: false, hasExistingData: true });
          else markDesktopHomeMigrationDone();
        }
        if (o.show) setOpen(true);
        setChecked(true);
      })
      .catch(() => live && setChecked(true));
    return () => {
      live = false;
    };
  }, [skip, phone]);
  useEffect(() => {
    const h = () => setOpen(true);
    window.addEventListener(ONBOARDING_EVENT, h);
    return () => window.removeEventListener(ONBOARDING_EVENT, h);
  }, []);
  return [open, setOpen, checked] as const;
}

const COLLAPSED_KEY = "etude.sidebar.collapsed";
/** Pages that only show the collection, so a sync that brought changes can reload them safely. */
const RELOAD_ON_SYNC = new Set(["/start", "/", "/archive", "/deck", "/home", "/stats", "/agenda", "/calendar", "/more"]);

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !!el.closest?.("[contenteditable=true], .cm-editor, iframe, .excalidraw"));
};

const NARROW = "(max-width: 1279px)";
/** A desktop window this narrow shows the icon rail, whatever the sidebar was left as (it's still a desktop). Just under the iPad mini's 744, so tablets keep the sidebar they had. */
const RAIL_ONLY = "(max-width: 739px)";
/** Which screen a path is, for the screen entrance animation: a deck and its Library are different screens, /types/x stays /types. */
const tabOf = (p: string) => (p.startsWith("/types") ? "/types" : p);
const isStudy = (s: string) => s === "/study" || s === "/watch";
const isFillRoom = (s: string) => s === "/browse" || s === "/agenda" || s === "/calendar" || s === "/course" || s.startsWith("/plugin/");

/**
 * Changing screens: swaps immediately with a crisp GPU-composited liquid spring entrance (no fade-out stall),
 * resetting scroll to top on screen change. On desktop, study/fill App Rooms fit 100dvh cleanly while normal
 * rooms scroll with the window.
 */
function ScreenSwap({ path, page, dataKey = 0, roomMode = "scroll" }: { path: string; page: React.ReactNode; dataKey?: number; roomMode?: "scroll" | "study" | "fill" }) {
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
  // For a moment after a screen opens, rows that arrive with its data fade in; later ones (a new search) don't.
  const [fresh, setFresh] = useState(true);
  useEffect(() => {
    setFresh(true);
    const t = setTimeout(() => setFresh(false), 2400);
    return () => clearTimeout(t);
  }, [screen]);
  const content = <Fragment key={screen === "/settings" ? screen : `${screen}:${dataKey}`}>{page}</Fragment>;
  if (roomMode === "study") {
    return (
      <div key={screen} className={cn("page-in et-screen-in screen-study is-room", fresh && "is-fresh")} data-app-room={screen}>
        <div className="screen-study-scroll" data-study-scroll>{content}</div>
      </div>
    );
  }
  if (roomMode === "fill") {
    return (
      <div key={screen} className={cn("page-in et-screen-in screen-fill is-room", fresh && "is-fresh")} data-app-room={screen}>
        {content}
      </div>
    );
  }
  return (
    <div key={screen} className={cn("page-in et-screen-in", fresh && "is-fresh")} data-app-room={screen}>
      {content}
    </div>
  );
}


/**
 * Three ways to have the sidebar: open (icons and words), the rail (icons only) or none at all. The choice is
 * remembered; `auto` (Ask Etude open on a window too narrow for both) shows the rail for the moment without changing
 * it, and opening it then only peeks the full sidebar.
 * Keys: Ctrl/⌘+[ folds to the rail, Ctrl/⌘+] opens it wide (from the rail or from none), Ctrl/⌘+< switches between
 * the rail and no sidebar. Bare [ and ] do the same as their Ctrl versions outside a text field.
 */
export type SidebarMode = "open" | "rail" | "none";
const MODE_KEY = "etude.sidebar.mode";
const readMode = (): SidebarMode => {
  const m = localStorage.getItem(MODE_KEY);
  if (m === "open" || m === "rail" || m === "none") return m;
  return localStorage.getItem(COLLAPSED_KEY) === "1" ? "rail" : "open";
};
function useSidebar(auto: boolean) {
  const [mode, setMode] = useState<SidebarMode>(readMode);
  const [peek, setPeek] = useState(false);
  useEffect(() => localStorage.setItem(MODE_KEY, mode), [mode]);
  useEffect(() => setPeek(false), [auto]);
  const set = useRef((_m: SidebarMode) => {});
  set.current = (m) => {
    if (!auto) return setMode(m);
    // Squeezed: open only peeks; the rail and none are real choices.
    if (m === "open") return setPeek(true);
    setPeek(false);
    setMode(m === "rail" && mode === "open" ? "open" : m);
  };
  const shownRef = useRef<SidebarMode>(mode);
  const shown: SidebarMode = auto ? (peek ? "open" : mode === "none" ? "none" : "rail") : mode;
  shownRef.current = shown;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      // Ctrl+T / Ctrl+W belong to the Notebook's and Ask's tabs (even in a canvas); never let the window close.
      if (tabShortcut(e)) e.preventDefault();
      // Not inside a canvas: Excalidraw uses Ctrl/⌘+[ and ] to move shapes back and forward.
      if (t?.closest?.(".excalidraw")) return;
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
      const bracket = e.code === "BracketLeft" ? "[" : e.code === "BracketRight" ? "]" : e.key === "[" || e.key === "]" ? e.key : null;
      // A bare [ or ] outside a text field, like Linear and Notion, only while the sidebar is on screen
      // (not in a study session, a dialog or on a phone).
      const bare = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !e.defaultPrevented && !typing(t) && !document.querySelector("[role=dialog]") && !!document.querySelector<HTMLElement>("[data-shell-sidebar]");
      if (bracket && !e.shiftKey && (mod || bare)) {
        e.preventDefault();
        set.current(bracket === "[" ? "rail" : "open");
      } else if (mod && (e.key === "<" || e.key === "," || e.code === "Comma" || e.code === "IntlBackslash")) {
        // The ,< key, with or without Shift (on ISO keyboards < has a key of its own). Ctrl+, first clears the
        // notifications on screen; with none showing it hides or brings back the sidebar.
        e.preventDefault();
        if (e.code === "Comma" && !e.shiftKey && document.querySelector("[data-sonner-toast]")) toast.dismiss();
        else set.current(shownRef.current === "none" ? "rail" : "none");
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  return [shown, (m: SidebarMode) => set.current(m)] as const;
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
// Snapshot pre-existing localStorage once on first render before mount effects write defaults like etude.sidebar.mode.
let syncHomeMigrationChecked = false;

export function App() {
  const { t } = useI18n();
  const { path, params, hash } = useLocation();
  const pluginUi = usePluginUiState();
  const [launchHref] = useState(() => path + (params.size ? `?${params}` : "") + (hash || ""));
  const fun = useFunMode();
  const phone = usePhone();
  const [onboarding, setOnboarding, onboardingChecked] = useOnboarding(path === "/embed", phone);
  if (!syncHomeMigrationChecked) {
    syncHomeMigrationChecked = true;
    migrateExistingDesktopHome({ phone });
  }
  const bareRoot = path === "/" && params.size === 0 && !hash;
  const awaitingDesktopMigration =
    !initialHomeDone && bareRoot && !onboardingChecked && needsAsyncDesktopHomeMigration({ phone });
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
    if (initialHomeDone || awaitingDesktopMigration) return;
    initialHomeDone = true;
    if (pendingHome) navigate(pendingHome, { replace: true, top: true });
  }, [awaitingDesktopMigration, pendingHome]);
  const small = useTooSmall();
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
  const seated = hasBody(lead);
  const funRef = useRef({ fun: seated, phone, minimiOff });
  funRef.current = { fun: seated, phone, minimiOff };
  // With Minimi put away, ⌘J opens the side panel: his mini chat would have nobody to sit beside.
  const agent = useAgentPanel(() => funRef.current.fun && !funRef.current.phone && !funRef.current.minimiOff && !studyingRef.current);
  const onNotes = !phone && isNotesPath(path);
  const onEtudex = !phone && isEtudexPath(path);
  const onWorkbench = onNotes || onEtudex;
  const showAgentPanel = agent.open && !onEtudex;
  const narrow = useMedia(NARROW);
  const railOnly = useMedia(RAIL_ONLY);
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
      agent.setOpen(true);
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
      if (typing(e.target)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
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
    if (path !== "/" || params.has("library")) return;
    const { pluginId, screenId } = pluginUi.homeScreen;
    const sum = pluginUi.summaries.find((s) => s.pluginId === pluginId);
    if (!sum || !sum.screens.some((s) => s.id === screenId)) return;
    navigate(`/plugin/${encodeURIComponent(pluginId)}/${encodeURIComponent(screenId)}`, { replace: true, top: true });
  }, [pendingHome, awaitingDesktopMigration, path, params, pluginUi.safeMode, pluginUi.homeScreen, pluginUi.summaries]);
  const studying = path === "/study" || path === "/watch";
  const fullStudy = studying && phone;
  const notesId = useRef<string | null>(null);
  if (path === "/notes") notesId.current = params.get("id");
  const desktopRoomMode: "scroll" | "study" | "fill" = !phone && !onWorkbench ? (studying ? "study" : isFillRoom(path) ? "fill" : "scroll") : "scroll";
  const studyingRef = useRef(studying);
  studyingRef.current = studying;
  useEffect(() => {
    if (!seated || phone || studying || minimiOff) agent.setMini(false);
  }, [seated, phone, studying, minimiOff]);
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
    const t = setInterval(() => void syncStatus().then(noteMedia), 2000);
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
      // Changes came in: reload the page's data where nothing is being edited.
      if (before !== null && st.received > before && RELOAD_ON_SYNC.has(pathRef.current)) setDataKey((k) => k + 1);
    };
    void run();
    const pull = setInterval(() => void run(), 30_000);
    const push = setInterval(() => void run({ pendingOnly: true }), 10_000);
    const wake = () => document.visibilityState === "visible" && void run();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    return () => {
      stop = true;
      clearInterval(pull);
      clearInterval(push);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
    };
  }, [studying]);
  const updateDot = useUpdateDot();
  // Bumped after the assistant changed something, so the page remounts and reloads its data.
  const [dataKey, setDataKey] = useState(0);
  useEffect(() => {
    if (dataKey > 0) refreshSidebarDueBadge();
  }, [dataKey]);
  const panelPresence = usePresence(showAgentPanel, EXIT_MS.drawer);
  const launcherVisible = !agent.open && !onEtudex && !phone && !minimiOff && path !== "/course" && !seated;
  const launcherPresence = usePresence(launcherVisible, 160);
  const shellRendered = !pendingHome && !awaitingDesktopMigration && path !== "/embed" && !fullStudy;
  const shellHydratedRef = useRef(false);
  useEffect(() => {
    if (shellRendered) shellHydratedRef.current = true;
  }, [shellRendered]);
  const miniPresence = usePresence(agent.mini && !onEtudex, 245);
  const onboardingPresence = usePresence(onboarding, EXIT_MS.modal);
  // A launch that showed first-run setup asked there already: no AI consent sheet after it.
  const sawOnboarding = useRef(false);
  if (onboarding) sawOnboarding.current = true;
  // Your picture: read once, and again when a sync brought changes (another device may have picked a new one).
  useEffect(() => void loadAvatar(), [dataKey]);
  // `etude view` (the CLI, an agent over MCP): the sidebar, Notes' pages, the Ask panel and which screen, like a person would.
  const pagesOpen = useNotesPagesOpen();
  const sidebarPrefs = useSidebarPrefs();
  const route = path + (params.size ? `?${params}` : "") + (hash || "");
  const shellRef = useRef({ setSbMode, setOpen: agent.setOpen, route, sidebar: phone ? ("none" as const) : sbMode, pages: pagesOpen, panel: agent.open });
  shellRef.current = { setSbMode, setOpen: agent.setOpen, route, sidebar: phone ? "none" : sbMode, pages: pagesOpen, panel: agent.open };
  useEffect(() => {
    const pushPrefs = (nextRoute?: string) => {
      const p = getSidebarPrefs();
      const s = shellRef.current;
      reportShell(nextRoute ?? s.route, {
        sidebar: s.sidebar,
        pages: s.pages,
        panel: s.panel,
        sidebarHidden: [...p.hidden],
        workspaceMode: p.mode,
        workspaceHome: p.home,
      });
    };
    setShellHandler((c) => {
      if (c.action === "sidebar") shellRef.current.setSbMode(c.mode);
      else if (c.action === "pages") setNotesPagesOpen(c.open);
      else if (c.action === "panel") shellRef.current.setOpen(c.open);
      else if (c.action === "go") navigate(c.route, { top: true });
      else if (c.action === "sidebar-items") {
        applySidebarItemsPatch({ show: c.show, hide: c.hide, only: c.only, reset: c.reset });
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
  // A chat or Workbench topbar toggle asked for a drawer while the sidebar was completely hidden: surface the rail.
  useEffect(() => {
    const h = () => {
      if (shellRef.current.sidebar === "none") shellRef.current.setSbMode("rail");
    };
    window.addEventListener(SHOW_CHATS_EVENT, h);
    window.addEventListener(TOGGLE_DRAWER_EVENT, h);
    return () => {
      window.removeEventListener(SHOW_CHATS_EVENT, h);
      window.removeEventListener(TOGGLE_DRAWER_EVENT, h);
    };
  }, []);
  useEffect(() => {
    if (path !== "/embed") {
      reportShell(route, {
        sidebar: phone ? "none" : sbMode,
        pages: pagesOpen,
        panel: agent.open,
        sidebarHidden: [...sidebarPrefs.hidden],
        workspaceMode: sidebarPrefs.mode,
        workspaceHome: sidebarPrefs.home,
      });
    }
  }, [route, sbMode, pagesOpen, agent.open, phone, sidebarPrefs]); // eslint-disable-line react-hooks/exhaustive-deps
  if (pendingHome || awaitingDesktopMigration) return null;
  if (path === "/embed") {
    const deck = params.get("deck") ?? undefined;
    const q = params.get("q") ?? undefined;
    const card = params.get("card") ? Number(params.get("card")) : undefined;
    const title = params.get("title") ?? (deck ? deck.split("::").pop()! : q ? q : "Etude");
    return (
      <TooltipProvider delayDuration={300}>
        <EmbedStudy scope={{ deck, q }} limit={Math.max(1, Number(params.get("n") ?? 10))} cardId={card} title={title} />
      </TooltipProvider>
    );
  }
  let page: React.ReactNode;
  if (onWorkbench) page = null;
  else if (path === "/watch") {
    const deck = params.get("deck") ?? undefined;
    const q = params.get("q") ?? undefined;
    page = <WatchPage key={`${deck}|${q}`} scope={{ deck, q }} title={deck ? deck.split("::").pop()! : q ? t("shell.study.searchTitle", { query: q }) : t("shell.study.allCards")} />;
  } else if (studying) {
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
    page = <StudyPage key={`${deck}|${q}|${card}|${ahead}|${placement}|${warmup}|${limit}|${noNew}|${order}`} scope={{ deck, q, ahead, placement, warmup, limit, noNew, order }} startCard={card} title={deck ? deck.split("::").pop()! : q ? t("shell.study.searchTitle", { query: q }) : t("shell.study.allCards")} />;
  } else if (path === "/start") page = <StartPage />;
  else if (path === "/deck") page = <DeckPage key={params.get("name")} name={params.get("name") ?? ""} />;
  else if (path === "/home") page = <DeckHomePage key={params.get("deck")} name={params.get("deck") ?? ""} />;
  else if (path === "/browse") page = <BrowsePage initialQuery={params.get("q") ?? ""} openItem={params.get("item")} />;
  else if (path.startsWith("/types")) page = <TypesPage id={path.split("/")[2] ? safeDecodeURIComponent(path.split("/")[2]) : null} />;
  else if (path === "/stats") page = <StatsPage key={params.get("deck") ?? "__all"} deck={params.get("deck") ?? undefined} />;
  else if (path === "/agenda" || path === "/calendar") page = <AgendaPage />;
  else if (path === "/settings") page = <SettingsPage />;
  else if (path === "/market") page = <MarketPage />;
  else if (path === "/course") page = <CoursePage key={params.get("id")} id={params.get("id") ?? ""} />;
  else if (path.startsWith("/plugin/")) {
    const ps = parsePluginScreenRoute(path);
    page = ps ? <PluginScreenPage key={`${ps.pluginId}:${ps.screenId}`} pluginId={ps.pluginId} screenId={ps.screenId} /> : <DecksPage key={path} archived={false} />;
  }
  // The Notebook stays mounted (hidden) on the other screens, so its pages keep showing in the sidebar.
  else if (path === "/notes") page = phone ? <NotesPage id={params.get("id")} deferTutorial={!onboardingChecked || onboarding} /> : null;
  else if (path === "/more") page = <MorePage />;
  else page = <DecksPage key={path} archived={path === "/archive"} />;

  return (
    <TooltipProvider delayDuration={300}>
      {small.on && path !== "/embed" && <TooSmall pose={small.pose} w={small.w} h={small.h} />}
      {/* Etude's right-click menu instead of the browser's (not in an embed, which lives inside someone else's page). */}
      {!phone && path !== "/embed" && (
        <AppContextMenu
          path={path}
          sidebar={fullStudy ? null : sbMode}
          onSidebar={setSbMode}
          extra={(x, y) =>
            !studying
              ? minimiOff
                ? [seated ? { label: t("shell.context.showAgent", { name: lead.name }), onSelect: () => (placeMinimiAt(x, y), setMinimiHidden(false)) } : { label: t("shell.context.showAskButton"), onSelect: () => setMinimiHidden(false) }]
                : [seated ? { label: t("shell.context.hideAgent", { name: lead.name }), onSelect: () => setMinimiHidden(true) } : { label: t("shell.context.hideAskButton"), onSelect: () => setMinimiHidden(true) }]
              : []
          }
        />
      )}
      {fullStudy ? (
        page
      ) : (
        <div
          data-shell-root
          className="flex min-h-dvh"
          data-agent-open={showAgentPanel}
          style={{ "--agent-offset": !onEtudex && panelPresence.mounted ? `${agent.width}px` : "0px" } as React.CSSProperties}
        >
          {!phone && <Sidebar path={path === "/etudex" ? "/agents" : path} mode={sbMode} onMode={setSbMode} />}
          {!phone && sbMode === "none" && <SidebarEdge onMode={setSbMode} />}
          {/* Room under the last row for the corner Minimi or ε, and on a phone for the tab island and its fade. */}
          <ScreenDataKey.Provider value={dataKey}>
          <main
            key={phone ? dataKey : 0}
            className={cn(
              "min-w-0 flex-1",
              phone
                ? path === "/course" || path === "/agenda" || path === "/calendar"
                  ? "pb-0 phone:overflow-x-clip"
                  : "pb-32 phone:overflow-x-clip phone:pb-[calc(var(--tabbar-h)+2.5rem)]"
                : onWorkbench || desktopRoomMode !== "scroll"
                  ? "pb-0"
                  : "pb-32",
            )}
          >
            {(phone || !onWorkbench) && <ScreenSwap path={path} page={page} dataKey={phone ? 0 : dataKey} roomMode={phone ? "scroll" : desktopRoomMode} />}
            {!phone && (
              <div
                data-workbench-layer="notes"
                className={cn("workbench-layer", onNotes ? "page-in et-screen-in" : "is-backgrounded")}
                aria-hidden={!onNotes || undefined}
                inert={!onNotes || undefined}
              >
                <NotesPage
                  id={onNotes ? notesId.current : null}
                  active={onNotes}
                  deferTutorial={!onboardingChecked || onboarding || !onNotes}
                />
              </div>
            )}
            {!phone && (
              <div
                data-workbench-layer="etudex"
                className={cn("workbench-layer", onEtudex ? "page-in et-screen-in" : "is-backgrounded")}
                aria-hidden={!onEtudex || undefined}
                inert={!onEtudex || undefined}
              >
                <EtudexPage active={onEtudex} />
              </div>
            )}
          </main>
          </ScreenDataKey.Provider>
          {!onEtudex && panelPresence.mounted && (
            <AgentPanel
              closing={panelPresence.closing}
              animateOpen={shellHydratedRef.current}
              presenceProps={panelPresence.props}
              onProfile={setChatWith}
              width={agent.width}
              setWidth={agent.setWidth}
              onClose={() => agent.setOpen(false)}
              onChanged={(final) => {
                announceDataChange();
                if (final) setDataKey((k) => k + 1);
              }}
            />
          )}
          {!onEtudex && !panelPresence.mounted && !phone && !minimiOff && path !== "/course" && seated && (
            <>
              <MinimiCorner key={lead.body === "minimi" ? "minimi" : lead.id} profile={lead} onOpen={() => agent.setMini((m) => !m)} shortcut={AGENT_SHORTCUT} talking={agent.mini} />
              {miniPresence.mounted && (
                <MinimiChat
                  presenceProps={miniPresence.props}
                  onProfile={setChatWith}
                  onClose={() => agent.setMini(false)}
                  onExpand={() => agent.setOpen(true)}
                  onChanged={(final) => {
                    announceDataChange();
                    if (final) setDataKey((k) => k + 1);
                  }}
                />
              )}
            </>
          )}
          {!onEtudex && launcherPresence.mounted && (
            <AgentLauncher
              profile={lead}
              closing={launcherPresence.closing}
              animateEnter={shellHydratedRef.current}
              presenceProps={launcherPresence.props}
              onOpen={() => agent.setOpen(true)}
            />
          )}
          {phone && <PhoneTabBar path={path} updateDot={updateDot} fun={fun && path !== "/start"} onAsk={() => agent.setOpen(true)} />}
        </div>
      )}
      {onboardingPresence.mounted && (
        <Onboarding
          initialHref={launchHref}
          presenceProps={onboardingPresence.props}
          onFinish={() => {
            setOnboarding(false);
            setDataKey((k) => k + 1);
          }}
        />
      )}
      {path !== "/embed" && (
        <DockHost
          onChanged={(final) => {
            announceDataChange();
            if (final) setDataKey((k) => k + 1);
          }}
        />
      )}
      {path !== "/embed" && <AvatarDialogHost />}
      {path !== "/embed" && <FeedbackHost />}
      {/* The iPhone app: AI set up before it asked for an OK gets asked once, after setup and once the collection is ready. */}
      <AiConsentAtLaunch enabled={onboardingChecked && !onboarding && !sawOnboarding.current && path !== "/embed"} />
      {/* Ctrl/⌘K: find a deck. Browse and a deck's page keep the key for their own card search. */}
      <DeckFinder enabled={!studying && path !== "/embed" && path !== "/browse" && path !== "/deck" && !onboarding} />
      {path !== "/embed" && !phone && <NoteGraphHost />}
      {path !== "/embed" && <CalendarReminders />}
      {path !== "/embed" && !isNativeApp() && <PluginHost />}
      <HolidaySnow hidden={studying} />
      <Toaster position={phone ? "bottom-center" : "top-center"} mobileOffset={phone ? { bottom: studying ? 104 : 92, left: 12, right: 12 } : undefined} />
    </TooltipProvider>
  );
}
