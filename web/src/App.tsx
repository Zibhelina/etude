import { shortcutBlocked } from "@/lib/shortcut-blocked";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { navigate, useLocation } from "@/lib/router";
import { cn } from "@/lib/utils";
import { NotificationToast } from "@/components/notification-toast";
import { SidebarEdge, Sidebar } from "@/components/sidebar";
import { CalendarReminders } from "@/pages/calendar/use-reminders";
import { AGENT_SHORTCUT, WITH_KEY, announceDataChange, type AgentPanelSide } from "@/lib/agent-events";
import { agentPanelPageKey } from "@/lib/agent-panel-state";
import { AgentLauncher, useAgentLauncher, useAgentPanel } from "@/components/agent-launcher";
import { AppContextMenuHost } from "@/components/app-context-menu-host";
import { MinimiCorner, placeMinimiAt } from "@/components/minimi";
import { setMinimiHidden, useMinimiHidden } from "@/lib/minimi-hidden";
import { loadFunMode, useFunMode } from "@/lib/fun";
import { profileFrom, useAgentProfiles, type ProfileView } from "@/lib/agent-profiles";
import { loadHoliday } from "@/lib/holiday";
import { HolidaySnow } from "@/components/holiday-snow";
import { loadMinimiFace } from "@/lib/minimi-face";
import { useResolvedUpdateNotice, useUpdateDot, WebUpdatePrompt } from "@/components/update-bar";
const LazyUpdatePopup = lazy(() => import("@/components/update-popup").then((m) => ({ default: m.UpdatePopup })));
import { LAST_NOTES_KEY } from "@/lib/phone-nav";
import { usePhone, usePhoneKeyboardEffect } from "@/lib/phone";
import { isLocal } from "@/lib/transport";
import { SyncCoordinator } from "@/components/sync-coordinator";
import { isWinterGreetingLandingRoute } from "@/lib/winter";
import { FeedbackHost } from "@/components/feedback-dialog";
import { loadAvatar } from "@/lib/avatar";
import { AvatarDialogHost } from "@/components/avatar";
import { TerminalHost } from "@/components/terminal-host";
import { DeckFinder } from "@/components/deck-finder";
import { PluginHost } from "@/components/plugin-host";
import { usePluginUiState } from "@/lib/plugin-ui";
import { isIOSApp, isNativeApp } from "@/lib/platform";
import { TooSmallHost } from "@/components/too-small";
import { pulseShellMotion } from "@/lib/shell-motion";
import { SHOW_CHATS_EVENT, TOGGLE_DRAWER_EVENT } from "@/lib/sidebar-slot";
import { useHomeDwell } from "@/lib/dwell";
import { refreshSidebarDueBadge } from "@/lib/home";
import { isScreenTab } from "@/lib/screen-tabs";
import { isChatTab } from "@/lib/agent-dock";
import { isEtudexPath, isNotesPath, isStartTabId } from "@/lib/workbench-nav";
import { ScreenDataKey } from "@/lib/screen-refresh";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { screenFromPath, trackScreen } from "@/lib/telemetry";
import { LazyAiConsentAtLaunch as AiConsentAtLaunch, LazyAgentPanel, LazyEmbedStudy, LazyMinimiChat, LazyPhoneDrawerHost as PhoneDrawerHost, warmShellWhenIdle } from "@/lib/lazy-pages";
import { LazyDockHostGate, LazyNoteGraphGate, LazyWinterGreetingGate, OnboardingTourGate } from "@/app/lazy-gates";
import { HomeHost, RouteHost } from "@/app/route-host";
import { isFillRoom, type RoomMode } from "@/app/screen-swap";
import { ShellReporter } from "@/app/shell-reporter";
import { useCollectionLaunch } from "@/app/use-collection-launch";
import { useHomeRedirect } from "@/app/use-home-redirect";
import { useSidebar, type SidebarMode } from "@/app/use-sidebar-mode";
import { EtudexWorkbenchHost, NotesWorkbenchHost } from "@/app/workbench-hosts";

const NARROW = "(max-width: 1279px)";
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

export function App() {
  const { t } = useI18n();
  const { path, params, hash } = useLocation();
  const pluginUi = usePluginUiState();
  const fun = useFunMode();
  const phone = usePhone();
  // Capacitor reports the actual keyboard state. Android can keep the input
  // focused after Back hides the keyboard, so focus alone would reopen the flag.
  usePhoneKeyboardEffect(phone && !isNativeApp());
  const { ready: collectionReady, isFreshInstall } = useCollectionLaunch(path === "/embed", phone);
  const { bareRoot, pluginLaunch, awaitingDesktopMigration, pendingHome } = useHomeRedirect({ path, params, hash, phone, collectionReady });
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
  const showAgentPanel = agent.open && !onEtudex && path !== "/agents/graph";
  const panelSide: AgentPanelSide = !phone ? agent.side : "right";
  const narrow = useMedia(NARROW);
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
  const [sbMode, setSbMode] = useSidebar();
  useEffect(() => void loadFunMode(), []);
  useEffect(() => void loadHoliday(), []);
  useEffect(() => void loadMinimiFace(), []);
  // Phones remember the last open Notebook route and map /agents & /etudex to /ask; desktop redirects /ask to its side panel.
  useEffect(() => {
    if (phone && path === "/notes") {
      try {
        sessionStorage.setItem(LAST_NOTES_KEY, `/notes${params.size ? `?${params}` : ""}`);
      } catch {
        /* ignore */
      }
    }
    if (phone && isEtudexPath(path)) navigate("/ask", { replace: true });
  }, [phone, path, params]);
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
  const inActiveGame = path.startsWith("/games/");
  const fullStudy = studying && phone;
  const notesId = useRef<string | null>(null);
  if (path === "/notes") notesId.current = params.get("id");
  const desktopRoomMode: RoomMode = !phone && !onWorkbench ? (studying ? "study" : isFillRoom(path) ? "fill" : "scroll") : "scroll";
  const studyingRef = useRef(studying);
  studyingRef.current = studying;
  useEffect(() => {
    if (!seated || phone || studying || minimiOff || agent.open) agent.setMini(false);
  }, [seated, phone, studying, minimiOff, agent.open]);
  const updateDot = useUpdateDot();
  const { notice: updateNotice } = useResolvedUpdateNotice();
  // Bumped after the assistant changed something, so the page remounts and reloads its data.
  const [dataKey, setDataKey] = useState(0);
  useEffect(() => {
    if (dataKey > 0) refreshSidebarDueBadge();
  }, [dataKey]);
  const handleRemoteData = useCallback(() => setDataKey((k) => k + 1), []);
  useEffect(() => (phone || path === "/embed" ? undefined : warmShellWhenIdle()), [phone, path === "/embed"]);
  const panelPresence = usePresence(showAgentPanel, dockedDesktopPanel ? 0 : EXIT_MS.drawer);
  const panelMounted = dockedDesktopPanel ? showAgentPanel : panelPresence.mounted;
  const panelClosing = dockedDesktopPanel ? false : panelPresence.closing;
  const launcherVisible =
    canLaunch && !agent.open && !onEtudex && !phone && !minimiOff && path !== "/course" && !path.startsWith("/games/") && path !== "/agents/graph" && !seated;
  const launcherPresence = usePresence(launcherVisible, 160);
  const shellRendered = !pendingHome && !awaitingDesktopMigration && path !== "/embed" && !fullStudy;
  const shellHydratedRef = useRef(false);
  useEffect(() => {
    if (shellRendered) shellHydratedRef.current = true;
  }, [shellRendered]);
  const miniPresence = usePresence(agent.mini && !onEtudex && path !== "/agents/graph", 245);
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
        <SyncCoordinator onRemoteData={handleRemoteData} />
        <Suspense fallback={null}>
          <LazyEmbedStudy scope={{ deck, q }} limit={Math.max(1, Number(params.get("n") ?? 10))} cardId={card} title={title} />
        </Suspense>
      </TooltipProvider>
    );
  }

  return (
    <TerminalHost enabled={!phone && !isNativeApp() && !isLocal() && path !== "/embed" && window.top === window} active={onEtudex}>
    <TooltipProvider delayDuration={300}>
      <SyncCoordinator onRemoteData={handleRemoteData} />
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
        <AppContextMenuHost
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
          onProfile={setChatWith}
          onChanged={handleDataChanged}
        />
      ) : (
        <>
        <div
          data-shell-root
          className={cn("flex min-h-dvh", phone && "m-stage")}
          data-agent-open={showAgentPanel}
          data-agent-side={panelSide}
          style={{
            "--agent-offset": dockedDesktopPanel && !onEtudex && panelMounted && panelSide === "right" ? `${agent.width}px` : "0px",
            "--agent-left-offset": dockedDesktopPanel && !onEtudex && panelMounted && panelSide === "left" ? `${agent.width}px` : "0px",
          } as React.CSSProperties}
        >
          {!phone && !inActiveGame && <Sidebar path={path === "/etudex" || path === "/agents/graph" ? "/agents" : path} mode={sbMode} onMode={setSbMode} />}
          {!phone && !inActiveGame && sbMode === "none" && <SidebarEdge onMode={setSbMode} />}
          <div
            data-shell-workspace
            className={cn("flex min-w-0 flex-1", dockedDesktopPanel && panelSide === "left" && "flex-row-reverse")}
          >
            {/* Room under the last row for the corner Minimi or ε, and on a phone for the home indicator. */}
            <ScreenDataKey.Provider value={dataKey}>
            <main
              inert={(phone && showAgentPanel) || undefined}
              className={cn(
                "min-w-0 flex-1",
                phone
                  ? path === "/course" || path.startsWith("/games/") || path.startsWith("/plugin/") || path === "/ask" || path === "/agents/graph" || path === "/more" || path === "/notes" || path === "/agenda" || path === "/calendar"
                    ? "pb-0 phone:overflow-x-clip"
                    : "pb-32 phone:overflow-x-clip phone:pb-[calc(env(safe-area-inset-bottom)+1.5rem)]"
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
                  onProfile={setChatWith}
                  onChanged={handleDataChanged}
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
            {!phone && !onEtudex && panelMounted && (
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
          {!onEtudex && !panelMounted && !phone && !minimiOff && path !== "/course" && !path.startsWith("/games/") && path !== "/agents/graph" && seated && (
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
          {!phone && canLaunch && !onEtudex && path !== "/agents/graph" && launcherPresence.mounted && (
            <AgentLauncher
              profile={lead}
              closing={launcherPresence.closing}
              animateEnter={shellHydratedRef.current}
              presenceProps={launcherPresence.props}
              onOpen={handleAgentOpen}
            />
          )}
        </div>
        {phone && <PhoneDrawerHost path={path} updateDot={updateDot} lead={lead} fun={fun} />}
        </>
      )}
      {path !== "/embed" && !phone && <LazyDockHostGate workbenchActive={onWorkbench} onChanged={handleDataChanged} />}
      {path !== "/embed" && <AvatarDialogHost />}
      {path !== "/embed" && <FeedbackHost />}
      {/* The iPhone app: AI set up before it asked for an OK gets asked once, once the collection is ready. */}
      {isIOSApp() && <AiConsentAtLaunch enabled={collectionReady && path !== "/embed"} />}
      <LazyWinterGreetingGate
        enabled={collectionReady && !studying && path !== "/embed"}
        autoOpen={isWinterGreetingLandingRoute(path, search)}
        onChanged={handleDataChanged}
      />
      {path !== "/embed" && !fullStudy && (
        <OnboardingTourGate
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
      {!phone && <DeckFinder enabled={!studying && path !== "/embed" && path !== "/browse" && path !== "/deck"} />}
      {path !== "/embed" && !phone && <LazyNoteGraphGate />}
      {path !== "/embed" && <CalendarReminders />}
      {path !== "/embed" && !isNativeApp() && <PluginHost />}
      <HolidaySnow hidden={studying} />
      {collectionReady && path !== "/embed" && <NotificationToast />}
      {path !== "/embed" && <WebUpdatePrompt />}
      {path !== "/embed" && updateNotice.popup && (updateNotice.reopened || (!studying && !inActiveGame)) && (
        <Suspense fallback={null}>
          <LazyUpdatePopup />
        </Suspense>
      )}
      <Toaster
        position="top-center"
        duration={phone ? 2200 : undefined}
        swipeDirections={phone ? ["top", "left", "right"] : undefined}
        mobileOffset={phone ? { top: "calc(env(safe-area-inset-top) + 10px)", left: 16, right: 16 } : undefined}
      />
    </TooltipProvider>
    </TerminalHost>
  );
}
