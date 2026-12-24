// The desktop and iPad sidebar ("Panel"): attached full height on the left, the wordmark and its toggle on top,
// the screens in a flat customizable list (reorderable, with optional user labels and spacing), and at the bottom
// the update button and who you are with Sync's state.
// Collapsed it folds to a rail of icons, in one motion (see Sidebar). Only desktops (the desktop app, browsers, iPad) get it, at any width; phones get the tab island.
import { memo, useCallback, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { OruNavIcon } from "@/components/nav-icons";
import { countBadge, InboxTrigger, railBadge } from "@/components/notification-center";
import { SidebarDragGhost } from "@/components/sidebar-drag-ghost";
import { SidebarUpdate } from "@/components/update-bar";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import { onWindowWake } from "@/lib/focus-wake";
import { refreshSidebarDueBadge, useSidebarDueBadge } from "@/lib/home";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { preloadRoute } from "@/lib/lazy-pages";
import { navigate } from "@/lib/router";
import { openScreen } from "@/lib/screen-tabs";
import { shellDestination } from "@/lib/shell-navigation";
import {
  addSidebarSpacer,
  getVisibleSidebarEntries,
  isDefaultSidebarLayout,
  sidebarEntryKey,
  useCompactNavigation,
  useShowAllTools,
  useSidebarLayout,
  useSidebarPrefs,
  type SidebarRoute,
} from "@/lib/sidebar-prefs";
import { SB_RAIL, useDockedDrawer, type SidebarDrawerKind } from "@/lib/sidebar-slot";
import { cn } from "@/lib/utils";
import { canPeekDrawer, drawerForPath, isEtudexPath, isNotesPath, planSidebarClick, visibleDockedDrawer, type SidebarClickIntent } from "@/lib/workbench-nav";
import { badgeNumber, useWorkbenchStatus } from "@/lib/workbench-status";
import { DrawerBody } from "./sidebar/drawer-body";
import { DrawerResizeGrip } from "./sidebar/drawer-resize-grip";
import { NotesMenu, ScreenMenu, SidebarItemsMenuBody, SidebarMore, SpacerMenu } from "./sidebar/menus";
import { NAV_ITEM_BY_ROUTE, SIDEBAR_HIDE_KEY, TOUR_ID_BY_ROUTE } from "./sidebar/nav-items";
import { CompactFooter, ProfileRow } from "./sidebar/profile-row";
import { Tip } from "./sidebar/tip";
import { useDrawerDock, useDrawerSize } from "./sidebar/use-drawer-dock";
import { useDrawerPeek } from "./sidebar/use-drawer-peek";
import { useNavDrag } from "./sidebar/use-nav-drag";

export { NAV_GROUPS, NAV_ITEMS, SIDEBAR_HIDE_KEY, SIDEBAR_KEY, SIDEBAR_OPEN_KEY } from "./sidebar/nav-items";

// The open sidebar and the rail share one layout: icons sit at the same x in both (the rail's centre line), and
// the labels, wordmark, group titles and profile name stay mounted and fade, so folding is one motion with the width
// instead of things popping in and out. The timing lives in index.css (.shell-sb).
// The width is yours: drag the sidebar's right edge (200–480 px, remembered); let go narrower than 150 and it folds
// into the rail, drag the rail out and it opens again; double-click the edge for the usual width.
export const Sidebar = memo(function Sidebar({ path, mode }: { path: string; mode: "open" | "rail" | "none"; onMode(m: "open" | "rail" | "none"): void }) {
  const { t } = useI18n();
  const collapsed = true;
  const none = mode === "none";
  const prefs = useSidebarPrefs();
  const layout = useSidebarLayout();
  const compact = useCompactNavigation();
  const showAll = useShowAllTools();
  const libraryBadge = useSidebarDueBadge();
  const wbStatus = useWorkbenchStatus();
  const agentActivity = [
    wbStatus.finishedChats > 0 && t("inbox.finished", { n: fmtNumber(wbStatus.finishedChats) }),
    wbStatus.busyChats > 0 && t("inbox.running", { n: fmtNumber(wbStatus.busyChats) }),
  ].filter(Boolean).join(" · ");
  const onNotes = isNotesPath(path);
  const onEtudex = isEtudexPath(path);
  const needsBadge = !none && !prefs.hidden.includes("/") && path !== "/start";
  useEffect(() => {
    // Home publishes the count itself. Elsewhere let the screen's own requests go first.
    if (!needsBadge) return;
    const timer = window.setTimeout(refreshSidebarDueBadge, 800);
    const offWake = onWindowWake(refreshSidebarDueBadge, { cooldownMs: 1500 });
    return () => {
      window.clearTimeout(timer);
      offWake();
    };
  }, [needsBadge]);
  const hiddenSet = useMemo(() => new Set<SidebarRoute>(prefs.hidden), [prefs.hidden]);
  const visibleEntries = useMemo(
    () => getVisibleSidebarEntries(layout, prefs.hidden),
    [layout, prefs.hidden],
  );
  const shown = none ? 0 : SB_RAIL;
  const shownRef = useRef(shown);
  shownRef.current = shown;

  const handleAddSpace = useCallback((beforeKey: string | null = null) => {
    addSidebarSpacer(beforeKey);
  }, []);

  // Clear Notion-style two-mode drawer for Notebook and Agents:
  // - Hover (while nothing is docked): transient glass peek below the tab bar, protected by a geometric safe-triangle
  //   corridor so sweeping diagonally down-right toward a file at the bottom NEVER closes or hijacks the drawer;
  //   it only disappears once the pointer moves outside.
  // - Click on Notebook / Agents: navigates straight to that screen's main page (Notebook home / blank chat).
  // - Pin inside the peek header (or Ctrl+Shift+S): docks side-by-side beside the main sidebar without overlapping.
  const docked = useDockedDrawer();
  const roomDrawer = drawerForPath(path);
  const visibleDocked = visibleDockedDrawer(docked, path);

  const roomDrawerRef = useRef(roomDrawer);
  const visibleDockedRef = useRef(visibleDocked);
  roomDrawerRef.current = roomDrawer;
  visibleDockedRef.current = visibleDocked;

  const dockSlotRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const isDrawerDraggingRef = useRef(false);
  const isNavDraggingRef = useRef(false);

  const { overlayNotes, maxDrawerWidth, drawerWidth, commitDrawerWidth, resetDrawerWidth } = useDrawerSize(shown, visibleDocked);
  const { peek, peekMounted, peekVisible, peekRef, peekStateRef, triggerRefs, clearTimers, closePeek, dropPeek, cancelPeekClose, cancelPeekOpen, schedulePeekOpen } = useDrawerPeek({
    roomDrawerRef, visibleDockedRef, navRef, sidebarRef, isNavDraggingRef, isDrawerDraggingRef, hiddenSet, shown, drawerWidth,
  });
  const { closeDock, dockDrawer, toggleDock, updateShellOffset } = useDrawerDock({
    docked, roomDrawer, visibleDocked, roomDrawerRef, visibleDockedRef, sidebarRef, shown, drawerWidth, overlayNotes, clearTimers, closePeek, dropPeek,
  });
  const { dragState, ghostRef, suppressClickUntilRef, startEntryDrag, dropIndicatorTarget, setRowRef } = useNavDrag({ visibleEntries, navRef, isNavDraggingRef, closePeek });
  const drawer = { overlayNotes, closePeek, closeDock, dockDrawer };

  const layoutCustomized = !isDefaultSidebarLayout(layout);
  const go = (route: SidebarRoute, intent: SidebarClickIntent = "plain") => {
    closePeek();
    const action = planSidebarClick({ route, intent, currentPath: path });
    if (action.kind === "toggle-drawer") return toggleDock(action.drawer);
    if (action.kind === "open-screen-side" && openScreen(action.route, "side")) return;
    if ((action.kind === "open-start" || action.kind === "open-new-chat") && openScreen(route, action.mode)) return;
    navigate(shellDestination(route), { top: true });
  };

  return (
    <>
    <ContextMenu onOpenChange={(open) => open && closePeek()}>
      <ContextMenuTrigger asChild>
    <aside
      ref={sidebarRef}
      aria-label={t("shell.nav.mainAria")}
      data-shell-sidebar
      data-compact-nav={compact || undefined}
      data-collapsed={collapsed || undefined}
      data-none={none || undefined}
      inert={none || undefined}
      style={{ width: shown }}
      className="shell-sb sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden bg-sidebar px-0 py-2 desktop:flex"
    >
      <div
        aria-hidden
        data-sidebar-brand
        className="pointer-events-none mb-4 flex size-9 shrink-0 items-center justify-center self-center text-muted-foreground select-none"
      >
        <OruNavIcon className="size-6 shrink-0" />
      </div>
      <nav
        ref={navRef}
        data-nav-dragging={dragState ? "true" : undefined}
        className="sb-nav flex min-h-0 flex-1 flex-col items-center gap-1 overflow-x-hidden overflow-y-auto px-0 py-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {visibleEntries.map((entry, idx) => {
          const entryKey = sidebarEntryKey(entry);
          const isDraggingThis = dragState?.sourceKey === entryKey;
          const showDropBefore = dropIndicatorTarget !== null && dropIndicatorTarget.beforeKey === entryKey;
          const showDropAfter =
            dropIndicatorTarget !== null &&
            dropIndicatorTarget.beforeKey === null &&
            idx === visibleEntries.length - 1;

          if (entry.type === "label" || entry.type === "spacer") {
            if (entry.type === "label" && idx === 0) return null;
            const spacerRow = (
              <div
                ref={(el) => setRowRef(entryKey, el)}
                data-sidebar-spacer-id={entry.id}
                className={cn(
                  "sb-spacer relative flex w-full shrink-0 items-center justify-center select-none",
                  isDraggingThis && "opacity-35",
                )}
              >
                {showDropBefore && <div aria-hidden className="sb-drop-line sb-drop-line-top" />}
                {showDropAfter && <div aria-hidden className="sb-drop-line sb-drop-line-bottom" />}
              </div>
            );

            return (
              <div key={entryKey} className="contents">
                <SpacerMenu
                  id={entry.id}
                  layoutCustomized={layoutCustomized}
                  onOpenMenu={closePeek}
                >
                  {spacerRow}
                </SpacerMenu>
              </div>
            );
          }

          const n = NAV_ITEM_BY_ROUTE[entry.route];
          if (!n) return null;
          const on = n.match(path);
          const isNotes = n.to === "/notes";
          const isAgents = n.to === "/agents";
          const drawerKind: SidebarDrawerKind | null = isNotes ? "notes" : isAgents ? "agents" : null;
          const canPeek = canPeekDrawer(drawerKind, path);
          const showTip = collapsed && !dragState && !(canPeek && !visibleDocked);
          const drawerOn = drawerKind !== null && (visibleDocked === drawerKind || peek === drawerKind);
          const itemLabel = n.labelKey ? t(n.labelKey) : n.label;
          const tipLabel =
            n.to === "/" && libraryBadge
              ? `${itemLabel} · ${libraryBadge}`
              : isNotes && !onNotes && wbStatus.openDocs > 0
                ? `${itemLabel} · ${wbStatus.openDocs}`
                : isAgents && agentActivity
                  ? `${itemLabel} · ${agentActivity}`
                  : isAgents && !onEtudex && wbStatus.openChats > 0
                    ? `${itemLabel} · ${wbStatus.openChats}`
                    : itemLabel;
          const runNav = (intent: SidebarClickIntent) => go(entry.route, intent);
          const button = (
            <div
              ref={(el) => {
                setRowRef(entryKey, el);
                if (drawerKind) triggerRefs.current[drawerKind] = el;
              }}
              data-nav-route={n.to}
              onPointerEnter={(e) => {
                if (canPeek && drawerKind && !peekStateRef.current && e.pointerType === "mouse" && !e.buttons) schedulePeekOpen(drawerKind, e);
              }}
              onPointerLeave={canPeek ? cancelPeekOpen : undefined}
              onPointerDown={(e) => { cancelPeekOpen(); startEntryDrag(e, entry, itemLabel); }}
              className={cn(
                "group/sbrow relative flex w-full shrink-0 flex-col items-center",
                isDraggingThis && "opacity-35",
              )}
            >
              {showDropBefore && <div aria-hidden className="sb-drop-line sb-drop-line-top" />}
              <Tip show={showTip} label={tipLabel}>
                <button
                  onPointerEnter={() => !dragState && preloadRoute(n.to)}
                  onFocus={() => preloadRoute(n.to)}
                  onClick={(e) => {
                    if (performance.now() < suppressClickUntilRef.current) {
                      e.preventDefault();
                      return;
                    }
                    const mod = e.metaKey || e.ctrlKey;
                    const intent: SidebarClickIntent = mod && e.shiftKey ? "side" : mod ? "new" : "plain";
                    runNav(intent);
                  }}
                  onMouseDown={(e) => e.button === 1 && e.preventDefault()}
                  onAuxClick={(e) => {
                    if (e.button !== 1) return;
                    runNav("new");
                  }}
                  aria-label={isAgents ? tipLabel : itemLabel}
                  title={isAgents && !showTip ? tipLabel : undefined}
                  aria-current={on ? "page" : undefined}
                  aria-expanded={drawerKind ? drawerOn : undefined}
                  data-sidebar-flyout-trigger={drawerKind ?? undefined}
                  data-tour={TOUR_ID_BY_ROUTE[n.to as SidebarRoute]}
                  data-track={`nav.${n.to === "/" ? "library" : n.to.slice(1)}`}
                  className={cn(
                    "group/nav sb-item relative flex size-9 shrink-0 items-center justify-center rounded-[8px] whitespace-nowrap outline-ring hover:bg-sidebar-accent/65 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1",
                    on ? "bg-sidebar-accent font-medium text-foreground" : "text-muted-foreground",
                  )}
                >
                  <n.icon className="size-5 shrink-0" />
                  {n.to === "/" && libraryBadge && (
                    <span
                      aria-hidden
                      data-sidebar-due-badge-rail
                      className="sb-rail-only pointer-events-none absolute top-[6px] right-[6px] size-[5px] rounded-full bg-primary"
                    />
                  )}
                  {isAgents && wbStatus.finishedChats > 0 && (
                    <span aria-hidden data-sidebar-agents-finished-rail className={cn("sb-rail-only", railBadge)}>{badgeNumber(wbStatus.finishedChats)}</span>
                  )}
                  {isAgents && wbStatus.finishedChats === 0 && wbStatus.busyChats > 0 && (
                    <span
                      aria-hidden
                      data-sidebar-agents-busy-rail
                      className="sb-rail-only pointer-events-none absolute top-[6px] right-[6px] size-[5px] rounded-full bg-primary"
                    />
                  )}
                  <span className="sb-fade sb-slide flex-1 text-left">{itemLabel}</span>
                  {n.to === "/" && libraryBadge && (
                    <span className="sb-fade ml-auto text-[11.5px] font-medium text-muted-foreground tabular-nums" data-sidebar-due-badge>
                      {libraryBadge}
                    </span>
                  )}
                  {isNotes && !onNotes && wbStatus.openDocs > 0 && (
                    <span className="sb-fade ml-auto text-[11.5px] font-medium text-muted-foreground tabular-nums" data-sidebar-open-docs>
                      {wbStatus.openDocs}
                    </span>
                  )}
                  {isAgents && wbStatus.finishedChats > 0 && (
                    <span aria-hidden data-sidebar-agents-finished className={cn("sb-fade ml-auto", countBadge)}>{badgeNumber(wbStatus.finishedChats)}</span>
                  )}
                  {isAgents && wbStatus.finishedChats === 0 && wbStatus.busyChats > 0 && (
                    <span
                      className="sb-fade ml-auto size-2 shrink-0 rounded-full bg-primary"
                      data-sidebar-agents-busy
                      role="status"
                      aria-label={t("agent.sidebar.writingReplyAria")}
                      title={t("agent.sidebar.writingReplyAria")}
                    />
                  )}
                  {isAgents && !onEtudex && !agentActivity && wbStatus.openChats > 0 && (
                    <span className="sb-fade ml-auto text-[11.5px] font-medium text-muted-foreground tabular-nums" data-sidebar-open-chats>
                      {wbStatus.openChats}
                    </span>
                  )}
                  {drawerKind && (() => {
                    const hasBadge =
                      (isNotes && !onNotes && wbStatus.openDocs > 0) ||
                      (isAgents && (!!agentActivity || (!onEtudex && wbStatus.openChats > 0)));
                    return visibleDocked === drawerKind ? (
                      <ChevronLeft
                        aria-hidden
                        data-sidebar-drawer-chevron={drawerKind}
                        className={cn(
                          "sb-fade size-3.5 shrink-0 text-muted-foreground/70 transition-colors group-hover/sbrow:text-foreground",
                          !hasBadge && "ml-auto",
                        )}
                        strokeWidth={2}
                      />
                    ) : (
                      <ChevronRight
                        aria-hidden
                        data-sidebar-drawer-chevron={drawerKind}
                        className={cn(
                          "sb-fade size-3.5 shrink-0 text-muted-foreground/50 transition-colors group-hover/sbrow:text-muted-foreground",
                          !hasBadge && "ml-auto",
                        )}
                        strokeWidth={2}
                      />
                    );
                  })()}
                  {n.beta && <span className="sb-fade sb-beta">{t("shell.sidebar.beta")}</span>}
                </button>
              </Tip>
              {showDropAfter && <div aria-hidden className="sb-drop-line sb-drop-line-bottom" />}
            </div>
          );
          return (
            <div key={entryKey} className="contents">
              {isNotes ? (
                <NotesMenu
                  docked={visibleDocked === "notes"}
                  onToggleDock={() => toggleDock("notes")}
                  label={itemLabel}
                  onOpenMenu={closePeek}
                  onAddSpaceAbove={() => handleAddSpace(entryKey)}
                >
                  {button}
                </NotesMenu>
              ) : (
                <ScreenMenu
                  to={n.to as SidebarRoute}
                  label={itemLabel}
                  onOpenMenu={closePeek}
                  onAddSpaceAbove={() => handleAddSpace(entryKey)}
                >
                  {button}
                </ScreenMenu>
              )}
            </div>
          );
        })}
        {!none && (compact || showAll || hiddenSet.size > 0) && (
          <SidebarMore path={path} collapsed={collapsed} hidden={prefs.hidden} showAll={showAll} go={go} closePeek={closePeek} />
        )}
      </nav>

      <div className="flex shrink-0 flex-col items-center gap-1.5 pt-2">
        <InboxTrigger />
        <SidebarUpdate collapsed={collapsed} />
        {compact ? <CompactFooter collapsed={collapsed} settingsOn={path === "/settings"} />
          : <ProfileRow collapsed={collapsed} settingsOn={path === "/settings"} />}
      </div>
    </aside>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56" data-sidebar-items-menu onCloseAutoFocus={(e) => e.preventDefault()}>
        <SidebarItemsMenuBody
          showPresets
          onAddSpace={() => handleAddSpace(null)}
        />
      </ContextMenuContent>
    </ContextMenu>

    {/* Floating drag preview pill */}
    {dragState && (
      <SidebarDragGhost ref={ghostRef} left={dragState.ghostLeft} top={dragState.ghostTop} width={dragState.ghostWidth} kind={dragState.ghostKind}>
          {dragState.ghostKind === "route" && dragState.ghostRoute && (() => {
            const Icon = NAV_ITEM_BY_ROUTE[dragState.ghostRoute].icon;
            return (
              <>
                <Icon className="size-5 shrink-0" />
                {!collapsed && <span className="truncate">{dragState.ghostLabel}</span>}
              </>
            );
          })()}
          {dragState.ghostKind !== "route" && <span className="truncate">{dragState.ghostLabel}</span>}
      </SidebarDragGhost>
    )}

    {/* Docked (clicked/pinned) drawer: commits layout width synchronously on click so tabs shift immediately. */}
    {visibleDocked && (
      <div
        ref={dockSlotRef}
        data-sidebar-dock={visibleDocked}
        data-overlay-notes={overlayNotes || undefined}
        style={{ ["--drawer-w" as string]: `${drawerWidth}px` }}
        className="sb-dock-slot is-open hidden desktop:flex"
      >
        <div className="sb-dock-card">
          <DrawerBody kind={visibleDocked} isDocked {...drawer} />
        </div>
        <DrawerResizeGrip
          targetRef={dockSlotRef}
          draggingRef={isDrawerDraggingRef}
          width={drawerWidth}
          maxWidth={maxDrawerWidth}
          onLiveWidth={(w) => updateShellOffset(shownRef.current, overlayNotes ? 0 : w)}
          onCommit={commitDrawerWidth}
          onReset={resetDrawerWidth}
        />
      </div>
    )}

    {/* Hover-peek drawer: floats cleanly BELOW the top tab bar and stays open until cursor actually leaves. */}
    {peekMounted && peekMounted === roomDrawer && !visibleDocked &&
      createPortal(
        <div
          ref={peekRef}
          data-sidebar-flyout={peekMounted}
          style={{ left: Math.max(10, shown + 8), ["--drawer-w" as string]: `${drawerWidth}px` }}
          className={cn("sb-flyout", peekVisible && "is-open")}
          onMouseEnter={cancelPeekClose}
        >
          <DrawerBody kind={peekMounted} isDocked={false} {...drawer} />
          <DrawerResizeGrip
            targetRef={peekRef}
            draggingRef={isDrawerDraggingRef}
            width={drawerWidth}
            maxWidth={maxDrawerWidth}
            onCommit={commitDrawerWidth}
            onReset={resetDrawerWidth}
          />
        </div>,
        document.body,
      )}
    </>
  );
});

/** With no sidebar, the window's left edge: hover shows a sliver, a click brings the rail back. */
export function SidebarEdge({ onMode }: { onMode(m: "open" | "rail" | "none"): void }) {
  const { t } = useI18n();
  return (
    <button type="button" className="sb-edge" aria-label={t("shell.sidebar.showEdgeAria", { shortcut: SIDEBAR_HIDE_KEY })} title={t("shell.sidebar.showEdgeTitle", { shortcut: SIDEBAR_HIDE_KEY })} onClick={() => onMode("rail")} />
  );
}
