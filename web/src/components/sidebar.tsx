// The desktop and iPad sidebar ("Panel"): attached full height on the left, the wordmark and its toggle on top,
// the screens in a flat customizable list (reorderable, with optional user labels and spacing), and at the bottom
// the update button and who you are with Sync's state.
// Collapsed it folds to a rail of icons, in one motion (see Sidebar). Only desktops (the desktop app, browsers, iPad) get it, at any width; phones get the tab island.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronLeft, ChevronRight, ChevronsLeft, CloudAlert, ChevronsDownUp, Pin, Plus, Waypoints } from "lucide-react";
import { DrawerHeader } from "@/components/drawer";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useMoreTools } from "@/components/more-tools";
import { MoreIcon } from "@/components/nav-icons";
import { moreActive, shellDestination, shellSection } from "@/lib/shell-navigation";
import { useSyncProblem } from "@/lib/use-sync-problem";
import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { SidebarIcon } from "@/components/sidebar-icon";
import { Wordmark } from "@/components/logo";
import { SidebarUpdate } from "@/components/update-bar";
import { SidebarChatsPanel } from "@/components/chat-sidebar";
import { fmtDate, fmtNumber, t, useI18n } from "@/lib/i18n";
import { AgendaIcon, AgentsIcon, ArchiveIcon, BrowseIcon, HomeIcon, LibraryIcon, NotesIcon, MarketIcon, SettingsIcon, StatsIcon, TypesIcon } from "@/components/nav-icons";
import { refreshSidebarDueBadge, useSidebarDueBadge } from "@/lib/home";
import { openScreen, type ScreenOpen } from "@/lib/screen-tabs";
import { ACCOUNT_EVENT, account } from "@/lib/account";
import { useMyName } from "@/lib/avatar";
import { MyAvatar } from "@/components/avatar";
import { openNoteGraph } from "@/lib/note-graph-event";
import { preloadNoteGraph, preloadRoute } from "@/lib/lazy-pages";
import { etudeFetch, isLocal } from "@/lib/transport";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  SIDEBAR_LABEL_MAX_LENGTH,
  SIDEBAR_ROUTES,
  WORKSPACE_PRESETS,
  addSidebarLabel,
  addSidebarSpacer,
  applyWorkspacePreset,
  convertLabelToSpacer,
  convertSpacerToLabel,
  getVisibleSidebarEntries,
  isDefaultSidebarLayout,
  moveSidebarEntry,
  removeSidebarEntry,
  renameSidebarLabel,
  resetSidebarItems,
  resetSidebarLayout,
  setSidebarItemVisible,
  setShowAllTools,
  useCompactNavigation,
  useShowAllTools,
  sidebarEntryKey,
  toggleSidebarItem,
  useSidebarLayout,
  useSidebarPrefs,
  type SidebarLayoutEntry,
  type SidebarRoute,
} from "@/lib/sidebar-prefs";
import { SB_DEFAULT, SB_FOLD, SB_RAIL, SB_MAX, SB_MIN, NOTE_PICK_EVENT, SHOW_CHATS_EVENT, TOGGLE_DRAWER_EVENT, runNotesAction, setDockedDrawer, setNotesPagesOpen, setNotesSlot, setSidebarWidth, useDockedDrawer, useSidebarWidth, type NotesAction, type SidebarDrawerKind } from "@/lib/sidebar-slot";
import { pulseShellMotion } from "@/lib/shell-motion";
import { startDragResize } from "@/lib/drag-resize";
import { useWorkbenchStatus } from "@/lib/workbench-status";
import { drawerForPath, isEtudexPath, isNotesPath, planSidebarClick, visibleDockedDrawer, type SidebarClickIntent } from "@/lib/workbench-nav";

type Item = { to: string; label: string; labelKey?: string; beta?: boolean; icon: (p: { className?: string }) => React.ReactNode; match(p: string): boolean };

export const NAV_GROUPS: { label: string; labelKey: string; items: Item[] }[] = [
  {
    label: "Study",
    labelKey: "shell.nav.group.study",
    items: [
      { to: "/start", label: "Home", labelKey: "shell.nav.home", icon: HomeIcon, match: (p) => p === "/start" },
      { to: "/", label: "Decks", labelKey: "shell.nav.library", icon: LibraryIcon, match: (p) => shellSection(p) === "/" },
      { to: "/notes", label: "Notes", labelKey: "shell.nav.notebook", icon: NotesIcon, match: (p) => p === "/notes" },
      { to: "/agents", label: "Etudex", labelKey: "shell.nav.agents", icon: AgentsIcon, match: (p) => p === "/agents" || p === "/etudex" },
      { to: "/browse", label: "Browse", labelKey: "shell.nav.browse", icon: BrowseIcon, match: (p) => p === "/browse" },
      { to: "/stats", label: "Stats", labelKey: "shell.nav.stats", icon: StatsIcon, match: (p) => p === "/stats" },
      { to: "/agenda", label: "Agenda", labelKey: "shell.nav.agenda", icon: AgendaIcon, match: (p) => p === "/agenda" || p === "/calendar" },
      { to: "/archive", label: "Archive", labelKey: "shell.nav.archive", icon: ArchiveIcon, match: (p) => p === "/archive" },
    ],
  },
  {
    label: "Make",
    labelKey: "shell.nav.group.make",
    items: [
      { to: "/types", label: "Card types", labelKey: "shell.nav.cardTypes", icon: TypesIcon, match: (p) => p.startsWith("/types") },
      { to: "/market", label: "Market", icon: MarketIcon, match: (p) => p === "/market" },
    ],
  },
];

export const NAV_ITEMS: readonly Item[] = NAV_GROUPS.flatMap((g) => g.items);

const NAV_ITEM_BY_ROUTE: Readonly<Record<SidebarRoute, Item>> = Object.fromEntries(
  NAV_ITEMS.map((item) => [item.to, item]),
) as Record<SidebarRoute, Item>;

interface SidebarDragState {
  sourceKey: string;
  beforeKey: string | null;
  pointerY: number;
  offsetY: number;
  ghostLeft: number;
  ghostWidth: number;
  ghostLabel: string;
  ghostKind: "route" | "label" | "spacer";
  ghostRoute?: SidebarRoute;
}

function isEffectiveSidebarMove(
  entries: readonly SidebarLayoutEntry[],
  sourceKey: string,
  beforeKey: string | null,
): boolean {
  const idx = entries.findIndex((e) => sidebarEntryKey(e) === sourceKey);
  if (idx === -1) return false;
  if (beforeKey === sourceKey) return false;
  const nextEntry = entries[idx + 1];
  if (nextEntry && beforeKey === sidebarEntryKey(nextEntry)) return false;
  if (beforeKey === null && idx === entries.length - 1) return false;
  return true;
}

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

function NoteCreationItems({ run, context }: { run(action: NotesAction): void; context?: boolean }) {
  const { t } = useI18n();
  const Item = context ? ContextMenuItem : DropdownMenuItem;
  const Separator = context ? ContextMenuSeparator : DropdownMenuSeparator;
  return (
    <>
      <Item onSelect={() => run("new")}>
        {t("shell.sidebar.notes.newPage")} <span className="ml-auto text-[12px] text-muted-foreground">{mac ? "⌘⌥N" : "Ctrl+Alt+N"}</span>
      </Item>
      <Item onSelect={() => run("new-canvas")}>{t("shell.sidebar.notes.newCanvas")}</Item>
      <Item onSelect={() => run("new-web")}>{t("shell.sidebar.notes.newWebFile")}</Item>
      <Item onSelect={() => run("new-database")}>{t("notes.menu.newDatabase")}</Item>
      <Item onSelect={() => run("new-kanban")}>{t("shell.sidebar.notes.newKanban")}</Item>
      <Item onSelect={() => run("new-file")}>{t("shell.sidebar.notes.newFile")}</Item>
      <Item onSelect={() => run("new-folder")}>{t("shell.sidebar.notes.newFolder")}</Item>
      <Item onSelect={() => run("add-pdf")}>{t("shell.sidebar.notes.addPdf")}</Item>
      <Separator />
      <Item onSelect={() => run("import-md")}>{t("shell.sidebar.notes.importMd")}</Item>
      <Item onSelect={() => run("import-vault")}>{t("shell.sidebar.notes.importVault")}</Item>
      <Item onSelect={() => run("import-notion")}>{t("notes.notion.import")}</Item>
      {!isLocal() && <Item onSelect={() => run("open-folder")}>{t("shell.sidebar.notes.openFolder")}</Item>}
    </>
  );
}
export const SIDEBAR_KEY = mac ? "⌘[" : "Ctrl+[";
export const SIDEBAR_OPEN_KEY = mac ? "⌘]" : "Ctrl+]";
export const SIDEBAR_HIDE_KEY = mac ? "⌘<" : "Ctrl+<";

/**
 * Hover help in a rail, nothing when the label is already showing. The Tooltip stays mounted either way (only its
 * content comes and goes), so the button inside isn't remounted on toggle and its own transitions get to play.
 */
function Tip({ show, label, children }: { show: boolean; label: React.ReactNode; children: React.ReactElement }) {
  return (
    <Tooltip disabled={!show}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

const DRAWER_WIDTH_KEY = "etude.drawer.width";
const DRAWER_DEFAULT = 292;
const DRAWER_MIN = 220;
const DRAWER_MAX = 540;

function layoutWidth() {
  return Math.floor(window.innerWidth / (Number.parseFloat(document.documentElement.style.zoom) || 1));
}

function drawerLimit(viewport: number, sidebar: number, docked: boolean) {
  const room = viewport - sidebar - (docked ? 300 : 16);
  return Math.max(DRAWER_MIN, Math.min(DRAWER_MAX, room));
}

function readDrawerWidth(): number {
  try {
    const raw = Number(localStorage.getItem(DRAWER_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= DRAWER_MIN && raw <= DRAWER_MAX) return Math.round(raw);
  } catch {}
  return DRAWER_DEFAULT;
}

function pointInTriangle(px: number, py: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
  const cross = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => (x1 - x3) * (y2 - y3) - (x2 - x3) * (y1 - y3);
  const d1 = cross(px, py, ax, ay, bx, by);
  const d2 = cross(px, py, bx, by, cx, cy);
  const d3 = cross(px, py, cx, cy, ax, ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

// The open sidebar and the rail share one layout: icons sit at the same x in both (the rail's centre line), and
// the labels, wordmark, group titles and profile name stay mounted and fade, so folding is one motion with the width
// instead of things popping in and out. The timing lives in index.css (.shell-sb).
// The width is yours: drag the sidebar's right edge (200–480 px, remembered); let go narrower than 150 and it folds
// into the rail, drag the rail out and it opens again; double-click the edge for the usual width.
export const Sidebar = memo(function Sidebar({ path, mode, onMode }: { path: string; mode: "open" | "rail" | "none"; onMode(m: "open" | "rail" | "none"): void }) {
  const { t } = useI18n();
  const collapsed = mode !== "open";
  const none = mode === "none";
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const onModeRef = useRef(onMode);
  onModeRef.current = onMode;
  const autoFoldedForDockRef = useRef(false);
  const onToggle = useCallback(() => {
    autoFoldedForDockRef.current = false;
    pulseShellMotion(220);
    onModeRef.current(modeRef.current !== "open" ? "open" : "rail");
  }, []);
  const hide = collapsed ? { "aria-hidden": true, tabIndex: -1 } : {};
  const width = useSidebarWidth();
  const prefs = useSidebarPrefs();
  const layout = useSidebarLayout();
  const compact = useCompactNavigation();
  const showAll = useShowAllTools();
  const libraryBadge = useSidebarDueBadge();
  const wbStatus = useWorkbenchStatus();
  const onNotes = isNotesPath(path);
  const onEtudex = isEtudexPath(path);
  const needsBadge = !none && !prefs.hidden.includes("/") && path !== "/start";
  useEffect(() => {
    // Home publishes the count itself. Elsewhere let the screen's own requests go first.
    if (!needsBadge) return;
    const timer = window.setTimeout(refreshSidebarDueBadge, 800);
    const onFocus = () => refreshSidebarDueBadge();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [needsBadge]);
  const hiddenSet = useMemo(() => new Set<SidebarRoute>(prefs.hidden), [prefs.hidden]);
  const visibleEntries = useMemo(
    () => getVisibleSidebarEntries(layout, prefs.hidden),
    [layout, prefs.hidden],
  );
  const visibleEntriesRef = useRef(visibleEntries);
  visibleEntriesRef.current = visibleEntries;
  const shown = none ? 0 : collapsed ? SB_RAIL : width;
  const shownRef = useRef(shown);
  shownRef.current = shown;

  // Custom sidebar organization: inline label editing + pointer-based drag-to-reorder.
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState("");
  const editingLabelIdRef = useRef<string | null>(null);
  const editingDraftRef = useRef("");
  editingLabelIdRef.current = editingLabelId;
  editingDraftRef.current = editingDraft;
  const editingInitialRef = useRef<string>("");
  const editingRestoreSpacerRef = useRef<boolean>(false);
  const editingOpenedAtRef = useRef<number>(0);
  const editingCommittedRef = useRef(false);
  const labelInputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
  const isNavDraggingRef = useRef(false);
  const suppressClickUntilRef = useRef(0);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [dragState, setDragState] = useState<SidebarDragState | null>(null);

  useEffect(() => () => dragCleanupRef.current?.(), []);

  useEffect(() => {
    if (!editingLabelId) return;
    editingCommittedRef.current = false;
    const focusInput = () => {
      const el = labelInputRef.current;
      if (el && document.activeElement !== el) {
        el.focus();
        el.select();
      }
    };
    focusInput();
    const raf = requestAnimationFrame(focusInput);
    const timer = window.setTimeout(focusInput, 50);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [editingLabelId]);

  const commitLabelEdit = useCallback((id: string, draft: string) => {
    if (editingCommittedRef.current) return;
    editingCommittedRef.current = true;
    const trimmed = draft.replace(/\s+/g, " ").trim();
    if (!trimmed) {
      if (editingRestoreSpacerRef.current) convertLabelToSpacer(id);
      else removeSidebarEntry(id);
    } else {
      renameSidebarLabel(id, trimmed);
    }
    editingRestoreSpacerRef.current = false;
    setEditingLabelId(null);
  }, []);

  const cancelLabelEdit = useCallback((id: string) => {
    if (editingCommittedRef.current) return;
    editingCommittedRef.current = true;
    if (!editingInitialRef.current) {
      if (editingRestoreSpacerRef.current) convertLabelToSpacer(id);
      else removeSidebarEntry(id);
    }
    editingRestoreSpacerRef.current = false;
    setEditingLabelId(null);
  }, []);

  // Clear stale edit state if the edited label is removed/reset externally or if the sidebar folds mid-edit.
  useEffect(() => {
    if (!editingLabelId) return;
    const exists = layout.some((e) => e.type === "label" && e.id === editingLabelId);
    if (!exists) {
      editingRestoreSpacerRef.current = false;
      setEditingLabelId(null);
      return;
    }
    if (collapsed) {
      commitLabelEdit(editingLabelId, editingDraftRef.current);
    }
  }, [editingLabelId, layout, collapsed, commitLabelEdit]);

  const startLabelEdit = useCallback(
    (id: string, currentText: string, isNew: boolean, restoreSpacerOnEmpty = false) => {
      // Flush any previous active edit so blank labels can't linger when switching quickly.
      if (editingLabelIdRef.current && editingLabelIdRef.current !== id) {
        commitLabelEdit(editingLabelIdRef.current, editingDraftRef.current);
      }
      if (modeRef.current !== "open") {
        onModeRef.current("open");
      }
      editingOpenedAtRef.current = performance.now();
      editingInitialRef.current = isNew ? "" : currentText;
      editingRestoreSpacerRef.current = restoreSpacerOnEmpty;
      setEditingDraft(currentText);
      setEditingLabelId(id);
    },
    [commitLabelEdit],
  );

  const handleAddLabel = useCallback(
    (beforeKey: string | null = null) => {
      const id = addSidebarLabel("", beforeKey);
      startLabelEdit(id, "", true, false);
    },
    [startLabelEdit],
  );

  const handleAddSpace = useCallback((beforeKey: string | null = null) => {
    addSidebarSpacer(beforeKey);
  }, []);

  const handleConvertSpacerToLabel = useCallback(
    (spacerId: string) => {
      const id = convertSpacerToLabel(spacerId, "");
      if (id) startLabelEdit(id, "", true, true);
    },
    [startLabelEdit],
  );

  // Clear Notion-style two-mode drawer for Notebook and Agents:
  // - Hover (while nothing is docked): transient glass peek below the tab bar, protected by a geometric safe-triangle
  //   corridor so sweeping diagonally down-right toward a file at the bottom NEVER closes or hijacks the drawer;
  //   it only disappears once the pointer moves outside.
  // - Click on Notebook / Agents: navigates straight to that screen's main page (Notebook home / blank chat).
  // - Pin inside the peek header (or Ctrl+Shift+S): docks side-by-side beside the main sidebar without overlapping.
  type DrawerKind = SidebarDrawerKind;
  const docked = useDockedDrawer();
  const roomDrawer = drawerForPath(path);
  const visibleDocked = visibleDockedDrawer(docked, path);

  const [peek, setPeek] = useState<DrawerKind | null>(null);
  const [peekMounted, setPeekMounted] = useState<DrawerKind | null>(null);
  const [peekVisible, setPeekVisible] = useState(false);

  const [preferredDrawerWidth, setDrawerWidth] = useState<number>(readDrawerWidth);
  const [viewport, setViewport] = useState(layoutWidth);
  useEffect(() => {
    const resize = () => setViewport(layoutWidth());
    window.addEventListener("resize", resize);
    window.addEventListener("etude:zoom", resize);
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("etude:zoom", resize);
    };
  }, []);
  const maxDrawerWidth = drawerLimit(viewport, shown, !!visibleDocked);
  const drawerWidth = Math.min(preferredDrawerWidth, maxDrawerWidth);
  const drawerWidthRef = useRef<number>(drawerWidth);
  drawerWidthRef.current = drawerWidth;
  const isDrawerDraggingRef = useRef<boolean>(false);

  const commitDrawerWidth = useCallback((w: number) => {
    const clamped = Math.round(Math.max(DRAWER_MIN, Math.min(DRAWER_MAX, w)));
    setDrawerWidth(clamped);
    try {
      localStorage.setItem(DRAWER_WIDTH_KEY, String(clamped));
    } catch {}
  }, []);

  const resetDrawerWidth = useCallback(() => {
    commitDrawerWidth(DRAWER_DEFAULT);
  }, [commitDrawerWidth]);

  const dockSlotRef = useRef<HTMLDivElement>(null);
  const peekRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const triggerRefs = useRef<Record<DrawerKind, HTMLDivElement | null>>({ notes: null, agents: null });
  const peekRectsRef = useRef<{ panel: DOMRect | null; trig: DOMRect | null; otherTrig: DOMRect | null; dirty: boolean }>({
    panel: null,
    trig: null,
    otherTrig: null,
    dirty: true,
  });
  const anchorRef = useRef<{ x: number; y: number } | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const visibleDockedRef = useRef<DrawerKind | null>(null);
  const roomDrawerRef = useRef<DrawerKind | null>(roomDrawer);
  const roomDockRef = useRef<Record<DrawerKind, boolean>>({ notes: false, agents: false });
  const prevRoomRef = useRef<DrawerKind | null>(roomDrawer);
  const peekStateRef = useRef<DrawerKind | null>(null);
  visibleDockedRef.current = visibleDocked;
  roomDrawerRef.current = roomDrawer;
  peekStateRef.current = peek;

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const OVERLAY_SELECTOR =
    '[data-radix-popper-content-wrapper], [role="menu"][data-state="open"], [role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [data-slot="popover-content"][data-state="open"], [data-slot="dropdown-menu-content"][data-state="open"], [data-slot="dropdown-menu-sub-content"][data-state="open"], [data-slot="context-menu-content"][data-state="open"], [data-slot="context-menu-sub-content"][data-state="open"], [data-slot="select-content"][data-state="open"], [data-slot="dialog-content"][data-state="open"], [data-slot="dialog-overlay"][data-state="open"], [data-slot="alert-dialog-content"][data-state="open"], [data-slot="alert-dialog-overlay"][data-state="open"]';

  const hasOpenOverlay = useCallback(() => !!document.querySelector(OVERLAY_SELECTOR), []);

  const isInOverlay = useCallback((target: Node | null) => {
    const el = target instanceof Element ? target : target?.parentElement;
    return !!el?.closest(OVERLAY_SELECTOR);
  }, []);

  const closePeek = useCallback(() => {
    clearTimers();
    anchorRef.current = null;
    setPeek(null);
  }, [clearTimers]);

  const maybeRestoreAfterDock = useCallback(() => {
    if (autoFoldedForDockRef.current && modeRef.current === "rail" && window.innerWidth >= 740) {
      autoFoldedForDockRef.current = false;
      onModeRef.current("open");
      return;
    }
    autoFoldedForDockRef.current = false;
  }, []);

  const maybeFoldForNarrowDock = useCallback(() => {
    if (window.innerWidth < 1080 && modeRef.current === "open") {
      autoFoldedForDockRef.current = true;
      onModeRef.current("rail");
    }
  }, []);

  const closeDock = useCallback(() => {
    clearTimers();
    pulseShellMotion(220);
    const activeKind = visibleDockedRef.current ?? roomDrawerRef.current;
    if (activeKind) roomDockRef.current[activeKind] = false;
    setDockedDrawer(null);
  }, [clearTimers]);

  const dockDrawer = useCallback(
    (kind: DrawerKind) => {
      clearTimers();
      anchorRef.current = null;
      pulseShellMotion(180);
      setPeek(null);
      setPeekMounted(null);
      setPeekVisible(false);
      roomDockRef.current[kind] = true;
      setDockedDrawer(kind);
      // Docked Notebook/Etudex sidebars belong strictly to their own page; pinning from elsewhere opens that room.
      if (roomDrawerRef.current !== kind) {
        navigate(kind === "notes" ? "/notes" : "/agents", { top: true });
      }
    },
    [clearTimers],
  );

  const toggleDock = useCallback(
    (kind: DrawerKind) => {
      if (visibleDockedRef.current === kind) closeDock();
      else dockDrawer(kind);
    },
    [closeDock, dockDrawer],
  );

  const cancelPeekClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const cancelPeekOpen = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }, []);

  const schedulePeekClose = useCallback(
    (delay = 160) => {
      if (!peekStateRef.current) return;
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        if (isDrawerDraggingRef.current) return;
        if (hasOpenOverlay()) return;
        const active = document.activeElement;
        if (active && active !== document.body && peekRef.current?.contains(active) && (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)) return;
        anchorRef.current = null;
        setPeek(null);
      }, delay);
    },
    [hasOpenOverlay],
  );

  const schedulePeekOpen = useCallback((kind: DrawerKind, e: React.MouseEvent) => {
    // Never spawn a hover peek on top of an already-docked drawer or during sidebar drag-reorder.
    if (visibleDockedRef.current || isNavDraggingRef.current) return;
    cancelPeekClose();
    if (peekStateRef.current === kind) {
      cancelPeekOpen();
      anchorRef.current = { x: e.clientX, y: e.clientY };
      return;
    }
    cancelPeekOpen();
    const pt = { x: e.clientX, y: e.clientY };
    // Snappy initial hover (105ms); switching between an open Notebook <-> Agents peek is handled even faster (45ms)
    // when moving vertically in the sidebar, while protecting diagonal sweeps right into the open panel.
    const delay = peekStateRef.current ? 45 : 105;
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      if (visibleDockedRef.current) return;
      anchorRef.current = pt;
      cancelPeekClose();
      setPeek(kind);
    }, delay);
  }, [cancelPeekClose, cancelPeekOpen]);

  // Invalidate cached hover-peek geometry only when layout can actually change (zero reflows during mouse motion).
  useEffect(() => {
    if (!peek) {
      peekRectsRef.current = { panel: null, trig: null, otherTrig: null, dirty: true };
      return;
    }
    const invalidate = () => {
      peekRectsRef.current.dirty = true;
    };
    invalidate();
    const panel = peekRef.current;
    const nav = navRef.current;
    const sb = sidebarRef.current;
    let ro: ResizeObserver | null = null;
    if (panel && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(invalidate);
      ro.observe(panel);
    }
    window.addEventListener("resize", invalidate, { passive: true });
    nav?.addEventListener("scroll", invalidate, { passive: true });
    panel?.addEventListener("transitionend", invalidate);
    sb?.addEventListener("transitionend", invalidate);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", invalidate);
      nav?.removeEventListener("scroll", invalidate);
      panel?.removeEventListener("transitionend", invalidate);
      sb?.removeEventListener("transitionend", invalidate);
    };
  }, [peek, peekMounted, peekVisible, shown, drawerWidth]);

  // Continuous pointer-corridor tracking while hover-peek is open:
  // Keeps the peek rock-solid while inside the drawer, on its trigger, or moving diagonally toward any item in the drawer,
  // switches smoothly and rapidly between Notebook <-> Agents when hovering across them, and only closes once outside.
  useEffect(() => {
    if (!peek) return;
    let lastPtr: { x: number; y: number } | null = null;
    let switchTarget: DrawerKind | null = null;
    let switchTimer: number | null = null;
    const clearSwitch = () => {
      if (switchTimer !== null) {
        window.clearTimeout(switchTimer);
        switchTimer = null;
      }
      switchTarget = null;
    };
    const otherKind: DrawerKind = peek === "notes" ? "agents" : "notes";

    const onMove = (e: PointerEvent) => {
      if (isDrawerDraggingRef.current || hasOpenOverlay() || isInOverlay(e.target as Node | null)) {
        cancelPeekClose();
        clearSwitch();
        return;
      }
      const px = e.clientX;
      const py = e.clientY;
      const dx = lastPtr ? px - lastPtr.x : 0;
      lastPtr = { x: px, y: py };

      const panel = peekRef.current;

      // 1. Inside the flyout panel (with a generous left bridge spanning back to the sidebar).
      if (panel) {
        const cache = peekRectsRef.current;
        if (cache.dirty || !cache.panel) {
          const trig = triggerRefs.current[peek];
          const otherTrig = triggerRefs.current[otherKind];
          cache.panel = panel.getBoundingClientRect();
          cache.trig = trig ? trig.getBoundingClientRect() : null;
          cache.otherTrig = otherTrig ? otherTrig.getBoundingClientRect() : null;
          cache.dirty = false;
        }
        const r = cache.panel;
        if (px >= r.left - 16 && px <= r.right + 6 && py >= r.top - 6 && py <= r.bottom + 6) {
          cancelPeekClose();
          cancelPeekOpen();
          clearSwitch();
          return;
        }
        // 2. On the active trigger row in the sidebar: keep open and refresh the corridor origin.
        const tr = cache.trig;
        if (tr) {
          if (px >= tr.left - 4 && px <= tr.right + 10 && py >= tr.top - 2 && py <= tr.bottom + 2) {
            anchorRef.current = { x: px, y: py };
            cancelPeekClose();
            cancelPeekOpen();
            clearSwitch();
            return;
          }
        }
        // 3. On the OTHER drawer trigger (Notebook <-> Agents): never close! Switch cleanly & fast (45ms) unless
        //    the pointer is actively sweeping rightward diagonally into the currently open drawer.
        const or = cache.otherTrig;
        if (or) {
          if (px >= or.left - 4 && px <= or.right + 6 && py >= or.top - 2 && py <= or.bottom + 2) {
            cancelPeekClose();
            cancelPeekOpen();
            const a = anchorRef.current;
            const sweepingRightIntoPanel =
              !!a &&
              px > a.x + 8 &&
              dx > 1.2 &&
              pointInTriangle(px, py, a.x - 10, a.y, r.left + 4, r.top - 14, r.left + 4, r.bottom + 14);
            const delay = sweepingRightIntoPanel ? 165 : 45;
            if (switchTarget !== otherKind || !sweepingRightIntoPanel) {
              clearSwitch();
              switchTarget = otherKind;
              const snap = { x: px, y: py };
              switchTimer = window.setTimeout(() => {
                switchTimer = null;
                switchTarget = null;
                if (visibleDockedRef.current) return;
                anchorRef.current = snap;
                cancelPeekClose();
                setPeek(otherKind);
              }, delay);
            }
            return;
          }
        }
        clearSwitch();
        // 4. Inside the geometric safe triangle between the trigger anchor and the entire left edge of the flyout:
        //    keep open while traveling diagonally down/up toward files or chats inside the drawer!
        const a = anchorRef.current;
        if (a && px >= a.x - 10 && px <= r.left + 8 && pointInTriangle(px, py, a.x - 10, a.y, r.left + 4, r.top - 14, r.left + 4, r.bottom + 14)) {
          cancelPeekOpen();
          schedulePeekClose(420);
          return;
        }
      }

      clearSwitch();
      cancelPeekOpen();
      // 5. Moved outside the trigger, corridor, and flyout: close cleanly.
      schedulePeekClose(150);
    };
    const onDocLeave = () => {
      if (hasOpenOverlay()) return;
      clearSwitch();
      schedulePeekClose(150);
    };
    document.addEventListener("pointermove", onMove, true);
    document.addEventListener("mouseleave", onDocLeave);
    return () => {
      clearSwitch();
      document.removeEventListener("pointermove", onMove, true);
      document.removeEventListener("mouseleave", onDocLeave);
    };
  }, [peek, cancelPeekClose, cancelPeekOpen, schedulePeekClose, hasOpenOverlay, isInOverlay]);

  // Animated mount/unmount for floating hover peek.
  useEffect(() => {
    if (peek) {
      setPeekMounted(peek);
      const raf = requestAnimationFrame(() => setPeekVisible(true));
      return () => cancelAnimationFrame(raf);
    }
    setPeekVisible(false);
    const timer = window.setTimeout(() => setPeekMounted(null), 150);
    return () => window.clearTimeout(timer);
  }, [peek]);

  useEffect(() => () => clearTimers(), [clearTimers]);

  // Hiding a shortcut removes its hover anchor, not the independently docked room.
  useEffect(() => {
    if (peek && hiddenSet.has(peek === "notes" ? "/notes" : "/agents")) closePeek();
  }, [hiddenSet, peek, closePeek]);

  // Keep docked drawers strictly scoped to their own room (Notebook on /notes, Etudex on /agents|/etudex,
  // neither on other pages) while remembering each room's open/closed preference when returning.
  useLayoutEffect(() => {
    const prevRoom = prevRoomRef.current;
    prevRoomRef.current = roomDrawer;
    if (prevRoom !== roomDrawer) {
      closePeek();
      if (!roomDrawer) {
        if (docked !== null) setDockedDrawer(null);
      } else if (docked === roomDrawer) {
        roomDockRef.current[roomDrawer] = true;
      } else if (roomDockRef.current[roomDrawer]) {
        setDockedDrawer(roomDrawer);
      } else if (docked !== null) {
        setDockedDrawer(null);
      }
      return;
    }
    if (roomDrawer) {
      if (docked === roomDrawer) roomDockRef.current[roomDrawer] = true;
      else if (docked === null) roomDockRef.current[roomDrawer] = false;
      else {
        roomDockRef.current[docked] = true;
        setDockedDrawer(roomDockRef.current[roomDrawer] ? roomDrawer : null);
      }
    } else if (docked !== null) {
      roomDockRef.current[docked] = true;
      setDockedDrawer(null);
    }
  }, [roomDrawer, docked, closePeek]);

  // A remote pages command and a pin click both change the same dock.
  useLayoutEffect(() => {
    if (visibleDocked) {
      closePeek();
      maybeFoldForNarrowDock();
    } else if (!(roomDrawer && roomDockRef.current[roomDrawer])) {
      maybeRestoreAfterDock();
    }
  }, [visibleDocked, roomDrawer, closePeek, maybeFoldForNarrowDock, maybeRestoreAfterDock]);
  useEffect(() => () => setDockedDrawer(null), []);
  const updateShellOffset = useCallback((sbW: number, drawW: number) => {
    const root = sidebarRef.current?.closest<HTMLElement>("[data-shell-root]");
    if (!root) return;
    root.style.setProperty("--sb-offset", `${sbW + drawW}px`);
  }, []);

  useLayoutEffect(() => {
    updateShellOffset(shown, visibleDocked ? drawerWidth : 0);
  }, [shown, visibleDocked, drawerWidth, updateShellOffset]);

  // Ctrl+Shift+S from a docked chat or topbar drawer toggle toggles the corresponding docked drawer.
  useEffect(() => {
    const onShowChats = () => toggleDock("agents");
    const onToggleDrawer = (e: Event) => {
      const kind = (e as CustomEvent<DrawerKind>).detail;
      if (kind === "notes" || kind === "agents") toggleDock(kind);
    };
    window.addEventListener(SHOW_CHATS_EVENT, onShowChats);
    window.addEventListener(TOGGLE_DRAWER_EVENT, onToggleDrawer);
    return () => {
      window.removeEventListener(SHOW_CHATS_EVENT, onShowChats);
      window.removeEventListener(TOGGLE_DRAWER_EVENT, onToggleDrawer);
    };
  }, [toggleDock]);

  // Close peek immediately on Escape or outside click.
  useEffect(() => {
    if (!peek) return;
    const onPointerDown = (e: PointerEvent) => {
      if (isDrawerDraggingRef.current) return;
      const target = e.target as Node | null;
      if (!target) return;
      if (peekRef.current?.contains(target) || sidebarRef.current?.contains(target) || isInOverlay(target)) return;
      closePeek();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !hasOpenOverlay()) closePeek();
    };
    window.addEventListener(NOTE_PICK_EVENT, closePeek);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener(NOTE_PICK_EVENT, closePeek);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [peek, closePeek, hasOpenOverlay, isInOverlay]);

  const runNoteDrawerAction = (a: NotesAction, isDocked = false) => {
    if (!isDocked && a !== "new-folder" && a !== "fold-all") closePeek();
    if (!runNotesAction(a)) {
      setNotesPagesOpen(true);
      navigate("/notes", { top: true });
    }
  };

  // Mount ONLY the active drawer pane (Notebook OR Agents), never both simultaneously.
  // Register setNotesSlot exclusively when the Notebook drawer is active.
  const renderDrawerBody = (kind: DrawerKind, isDocked: boolean) => {
    if (kind === "notes") {
      return (
        <div className="sb-drawer-stage">
          <div className="sb-drawer-pane" data-pane="notes" data-active="true">
            <DrawerHeader title={t("notes.notebook")} label={isDocked ? t("shell.sidebar.notes.hidePages") : t("shell.sidebar.pinNotes")}
              icon={isDocked ? <ChevronsLeft size={16} /> : <Pin size={16} />} onToggle={isDocked ? closeDock : () => dockDrawer("notes")}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="drawer-icon" aria-label={t("editor.common.create")} title={t("editor.common.create")}><Plus size={18} /></button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
                  <NoteCreationItems run={(action) => runNoteDrawerAction(action, isDocked)} />
                </DropdownMenuContent>
              </DropdownMenu>
            </DrawerHeader>
            <div ref={setNotesSlot} data-notes-slot className="sb-pages-flyout flex min-h-0 flex-1 flex-col" />
            <div className="drawer-footer">
              <button type="button" title={t("shell.sidebar.notes.viewGraph")} onPointerEnter={preloadNoteGraph} onFocus={preloadNoteGraph}
                onClick={() => { closePeek(); openNoteGraph(); }}>
                <Waypoints size={15} />{t("notes.graph.title")}
              </button>
              <button type="button" className="drawer-icon" title={t("shell.sidebar.notes.foldAll")} aria-label={t("shell.sidebar.notes.foldAll")}
                onClick={() => runNoteDrawerAction("fold-all", isDocked)}><ChevronsDownUp size={16} /></button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="sb-drawer-stage">
        <div className="sb-drawer-pane" data-pane="agents" data-active="true">
          <SidebarChatsPanel
            visible
            onClose={isDocked ? closeDock : closePeek}
            onHeaderAction={isDocked ? closeDock : () => dockDrawer("agents")}
            headerIcon={isDocked ? <ChevronsLeft size={16} /> : <Pin size={16} />}
            headerActionLabel={isDocked ? t("agent.sidebar.closeSidebarAria") : t("shell.sidebar.pin")}
            closeOnPick={!isDocked}
          />
        </div>
      </div>
    );
  };

  const startEntryDrag = useCallback(
    (
      e: React.PointerEvent<HTMLElement>,
      entry: SidebarLayoutEntry,
      ghostLabel: string,
    ) => {
      if (e.button !== 0) return;
      if (modeRef.current !== "open" && entry.type !== "route") return;
      if (editingLabelId !== null) return;
      if ((e.target as HTMLElement | null)?.closest("input, textarea")) return;

      const sourceKey = sidebarEntryKey(entry);
      const rowEl = rowRefs.current.get(sourceKey);
      if (!rowEl) return;

      const pointerId = e.pointerId;
      const startX = e.clientX;
      const startY = e.clientY;
      const startRect = rowEl.getBoundingClientRect();
      const offsetY = startY - startRect.top;
      let active = false;
      let latestBeforeKey: string | null = null;

      const computeBeforeKey = (clientY: number): string | null => {
        const list = visibleEntriesRef.current;
        for (const item of list) {
          const k = sidebarEntryKey(item);
          const el = rowRefs.current.get(k);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (clientY < r.top + r.height / 2) {
            return k;
          }
        }
        return null;
      };

      const finish = (commitMove: boolean) => {
        dragCleanupRef.current = null;
        window.removeEventListener("pointermove", onMove, true);
        window.removeEventListener("pointerup", onUp, true);
        window.removeEventListener("pointercancel", onCancel, true);
        window.removeEventListener("blur", onCancel);
        window.removeEventListener("keydown", onKey, true);
        if (active) {
          document.body.style.cursor = "";
          document.body.style.userSelect = "";
          isNavDraggingRef.current = false;
          suppressClickUntilRef.current = performance.now() + 260;
          setDragState(null);
          if (commitMove && isEffectiveSidebarMove(visibleEntriesRef.current, sourceKey, latestBeforeKey)) {
            moveSidebarEntry(sourceKey, latestBeforeKey);
          }
        }
      };

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        if (ev.pointerType === "mouse" && (ev.buttons & 1) === 0) {
          finish(active);
          return;
        }
        if (!active) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
          active = true;
          isNavDraggingRef.current = true;
          closePeek();
          document.body.style.cursor = "grabbing";
          document.body.style.userSelect = "none";
        }
        ev.preventDefault();
        const nav = navRef.current;
        if (nav) {
          const nr = nav.getBoundingClientRect();
          if (ev.clientY < nr.top + 28) nav.scrollTop -= 8;
          else if (ev.clientY > nr.bottom - 28) nav.scrollTop += 8;
        }
        latestBeforeKey = computeBeforeKey(ev.clientY);
        setDragState({
          sourceKey,
          beforeKey: latestBeforeKey,
          pointerY: ev.clientY,
          offsetY,
          ghostLeft: startRect.left,
          ghostWidth: startRect.width,
          ghostLabel,
          ghostKind: entry.type,
          ghostRoute: entry.type === "route" ? entry.route : undefined,
        });
      };

      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        finish(true);
      };
      const onCancel = () => finish(false);
      const onKey = (ev: KeyboardEvent) => {
        if (active && ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          finish(false);
        }
      };

      dragCleanupRef.current?.();
      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", onUp, true);
      window.addEventListener("pointercancel", onCancel, true);
      window.addEventListener("blur", onCancel);
      window.addEventListener("keydown", onKey, true);
      dragCleanupRef.current = () => finish(false);
    },
    [editingLabelId, closePeek],
  );

  // Whether showing the drop line at `dragState.beforeKey` represents an actual visual move.
  const dropIndicatorTarget = useMemo(() => {
    if (!dragState) return null;
    if (!isEffectiveSidebarMove(visibleEntries, dragState.sourceKey, dragState.beforeKey)) return null;
    return { beforeKey: dragState.beforeKey };
  }, [dragState, visibleEntries]);

  const setRowRef = useCallback((key: string, el: HTMLElement | null) => {
    if (el) rowRefs.current.set(key, el);
    else rowRefs.current.delete(key);
  }, []);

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
      style={{ width: shown, ["--sbw" as string]: `${width}px` }}
      className="shell-sb sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden bg-sidebar px-2.5 py-3.5 desktop:flex"
    >
      {!none && (
        <ResizeGrip
          sidebarRef={sidebarRef}
          collapsed={collapsed}
          width={width}
          onToggle={onToggle}
          onLiveWidth={(w) => updateShellOffset(w, visibleDockedRef.current ? drawerWidthRef.current : 0)}
        />
      )}
      <div className="relative mb-3.5 h-10 shrink-0">
        <button {...hide} onClick={() => navigate(shellDestination(prefs.home), { top: true })} aria-label={t("shell.sidebar.homeAria")} className="sb-fade absolute inset-y-0 left-0 flex w-[144px] items-center rounded-[12px] pl-2.5 text-left outline-ring focus-visible:outline-2">
          <Wordmark withMark className="text-[1.35rem] leading-none whitespace-nowrap" markClassName="size-[26px] shrink-0" />
        </button>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={onToggle}
              aria-label={collapsed ? t("shell.sidebar.show") : t("shell.sidebar.fold")}
              aria-expanded={!collapsed}
              className="sb-toggle absolute top-0 left-0 flex size-10 items-center justify-center rounded-full text-muted-foreground transition-colors outline-ring hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-2"
            >
              <SidebarIcon className="size-5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">
            {collapsed ? <>{t("shell.sidebar.show")} <span className="opacity-60">{SIDEBAR_OPEN_KEY}</span></> : <>{t("shell.sidebar.fold")} <span className="opacity-60">{SIDEBAR_KEY}</span></>}
          </TooltipContent>
        </Tooltip>
      </div>

      <nav
        ref={navRef}
        data-nav-dragging={dragState ? "true" : undefined}
        className="sb-nav -mx-2.5 flex min-h-0 flex-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto px-2.5 pt-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {visibleEntries.map((entry, idx) => {
          const entryKey = sidebarEntryKey(entry);
          const isDraggingThis = dragState?.sourceKey === entryKey;
          const showDropBefore = dropIndicatorTarget !== null && dropIndicatorTarget.beforeKey === entryKey;
          const showDropAfter =
            dropIndicatorTarget !== null &&
            dropIndicatorTarget.beforeKey === null &&
            idx === visibleEntries.length - 1;

          if (entry.type === "label") {
            const isEditing = editingLabelId === entry.id;
            const isFirst = idx === 0;
            const labelRow = (
              <div
                ref={(el) => setRowRef(entryKey, el)}
                data-sidebar-label-id={entry.id}
                onPointerDown={(e) => startEntryDrag(e, entry, entry.text || "Section")}
                onDoubleClick={(e) => {
                  if (collapsed || isEditing) return;
                  e.stopPropagation();
                  startLabelEdit(entry.id, entry.text, false);
                }}
                className={cn(
                  "sb-group sb-custom-label relative shrink-0 select-none",
                  isFirst && "sb-group-first",
                  !collapsed && !isEditing && "cursor-grab",
                  isDraggingThis && "opacity-35",
                )}
              >
                {showDropBefore && <div aria-hidden className="sb-drop-line sb-drop-line-top" />}
                <div className="h-full overflow-hidden">
                  {isEditing ? (
                    <div className={cn("sb-fade px-4 pb-[6px]", isFirst ? "pt-[4px]" : "pt-[14px]")}>
                      <input
                        ref={labelInputRef}
                        type="text"
                        autoFocus
                        value={editingDraft}
                        maxLength={SIDEBAR_LABEL_MAX_LENGTH}
                        placeholder="Label"
                        aria-label="Section label"
                        onContextMenu={(e) => e.stopPropagation()}
                        onChange={(e) => setEditingDraft(e.target.value)}
                        onBlur={() => {
                          if (performance.now() - editingOpenedAtRef.current < 220) {
                            requestAnimationFrame(() => labelInputRef.current?.focus());
                            return;
                          }
                          commitLabelEdit(entry.id, editingDraft);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitLabelEdit(entry.id, editingDraft);
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            cancelLabelEdit(entry.id);
                          }
                        }}
                        className="shell-group-label block h-4 w-full border-0 bg-transparent p-0 leading-4 text-foreground/85! caret-primary outline-none selection:bg-primary/25 placeholder:text-muted-foreground/45"
                      />
                    </div>
                  ) : (
                    <div
                      aria-hidden={collapsed || undefined}
                      className={cn(
                        "sb-fade shell-group-label truncate px-4 pb-[6px] leading-4 whitespace-nowrap transition-colors hover:text-foreground/75",
                        isFirst ? "pt-[4px]" : "pt-[14px]",
                      )}
                    >
                      {entry.text}
                    </div>
                  )}
                </div>
                {showDropAfter && <div aria-hidden className="sb-drop-line sb-drop-line-bottom" />}
              </div>
            );

            return (
              <div key={entryKey} className="contents">
                <LabelMenu
                  id={entry.id}
                  layoutCustomized={layoutCustomized}
                  onOpenMenu={closePeek}
                  onRename={() => startLabelEdit(entry.id, entry.text, false)}
                  onAddLabelAbove={() => handleAddLabel(entryKey)}
                  onAddSpaceAbove={() => handleAddSpace(entryKey)}
                >
                  {labelRow}
                </LabelMenu>
              </div>
            );
          }

          if (entry.type === "spacer") {
            const spacerRow = (
              <div
                ref={(el) => setRowRef(entryKey, el)}
                data-sidebar-spacer-id={entry.id}
                onPointerDown={(e) => startEntryDrag(e, entry, "Spacing")}
                className={cn(
                  "sb-spacer group/sbspace relative flex w-full shrink-0 items-center justify-center rounded-[8px] transition-colors select-none",
                  !collapsed && !dragState && "cursor-grab hover:bg-sidebar-accent/45",
                  isDraggingThis && "opacity-35",
                )}
              >
                {showDropBefore && <div aria-hidden className="sb-drop-line sb-drop-line-top" />}
                {!collapsed && !dragState && (
                  <span
                    aria-hidden
                    className="pointer-events-none text-[10px] font-medium tracking-[0.08em] text-muted-foreground/55 uppercase opacity-0 transition-opacity group-hover/sbspace:opacity-100"
                  >
                    Spacing
                  </span>
                )}
                {showDropAfter && <div aria-hidden className="sb-drop-line sb-drop-line-bottom" />}
              </div>
            );

            return (
              <div key={entryKey} className="contents">
                <SpacerMenu
                  id={entry.id}
                  layoutCustomized={layoutCustomized}
                  onOpenMenu={closePeek}
                  onConvertToLabel={() => handleConvertSpacerToLabel(entry.id)}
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
          const drawerKind: DrawerKind | null = isNotes ? "notes" : isAgents ? "agents" : null;
          const drawerOn = drawerKind !== null && (visibleDocked === drawerKind || peek === drawerKind);
          const itemLabel = n.labelKey ? t(n.labelKey) : n.label;
          const tipLabel =
            isNotes && !onNotes && wbStatus.openDocs > 0
              ? `${itemLabel} · ${wbStatus.openDocs}`
              : isAgents && !onEtudex && wbStatus.busyChats > 0
                ? `${itemLabel} · ${t("agent.sidebar.writingReplyAria")}`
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
                // Once open, the triangle tracker owns switches between adjacent rooms.
                if (drawerKind && !peekStateRef.current && e.pointerType === "mouse" && !e.buttons) schedulePeekOpen(drawerKind, e);
              }}
              onPointerLeave={drawerKind ? cancelPeekOpen : undefined}
              onPointerDown={(e) => { cancelPeekOpen(); startEntryDrag(e, entry, itemLabel); }}
              className={cn(
                "group/sbrow relative flex w-full shrink-0 items-center",
                isDraggingThis && "opacity-35",
              )}
            >
              {showDropBefore && <div aria-hidden className="sb-drop-line sb-drop-line-top" />}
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
                aria-label={itemLabel}
                aria-current={on ? "page" : undefined}
                aria-expanded={drawerKind ? drawerOn : undefined}
                data-sidebar-flyout-trigger={drawerKind ?? undefined}
                data-track={`nav.${n.to === "/" ? "library" : n.to.slice(1)}`}
                className={cn(
                  "sb-item flex h-10 w-full shrink-0 items-center gap-3 rounded-[12px] px-4 text-[14.5px] whitespace-nowrap outline-ring hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-2",
                  on ? "bg-sidebar-accent font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                <span className="relative flex shrink-0">
                  <n.icon className="size-5 shrink-0" />
                  {isNotes && !onNotes && wbStatus.openDocs > 0 && (
                    <span
                      aria-hidden
                      data-sidebar-open-docs-rail
                      className="sb-rail-only absolute -top-0.5 -right-0.5 size-2 rounded-full bg-foreground/45 ring-2 ring-sidebar"
                    />
                  )}
                  {isAgents && !onEtudex && wbStatus.busyChats > 0 && (
                    <span
                      aria-hidden
                      data-sidebar-agents-busy-rail
                      className="sb-rail-only absolute -top-0.5 -right-0.5 size-2 rounded-full bg-primary ring-2 ring-sidebar"
                    />
                  )}
                  {isAgents && !onEtudex && wbStatus.busyChats === 0 && wbStatus.openChats > 0 && (
                    <span
                      aria-hidden
                      data-sidebar-open-chats-rail
                      className="sb-rail-only absolute -top-0.5 -right-0.5 size-2 rounded-full bg-foreground/45 ring-2 ring-sidebar"
                    />
                  )}
                </span>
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
                {isAgents && !onEtudex && wbStatus.busyChats > 0 && (
                  <span
                    className="sb-fade ml-auto size-2 shrink-0 rounded-full bg-primary"
                    data-sidebar-agents-busy
                    role="status"
                    aria-label={t("agent.sidebar.writingReplyAria")}
                    title={t("agent.sidebar.writingReplyAria")}
                  />
                )}
                {isAgents && !onEtudex && wbStatus.busyChats === 0 && wbStatus.openChats > 0 && (
                  <span className="sb-fade ml-auto text-[11.5px] font-medium text-muted-foreground tabular-nums" data-sidebar-open-chats>
                    {wbStatus.openChats}
                  </span>
                )}
                {drawerKind && (() => {
                  const hasBadge =
                    (isNotes && !onNotes && wbStatus.openDocs > 0) ||
                    (isAgents && !onEtudex && (wbStatus.busyChats > 0 || wbStatus.openChats > 0));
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
              {showDropAfter && <div aria-hidden className="sb-drop-line sb-drop-line-bottom" />}
            </div>
          );
          return (
            <div key={entryKey} className="contents">
              <Tip show={collapsed && !peek && !visibleDocked && !dragState} label={tipLabel}>
                {isNotes ? (
                  <NotesMenu
                    docked={visibleDocked === "notes"}
                    onToggleDock={() => toggleDock("notes")}
                    label={itemLabel}
                    onOpenMenu={closePeek}
                    onAddLabelAbove={() => handleAddLabel(entryKey)}
                    onAddSpaceAbove={() => handleAddSpace(entryKey)}
                  >
                    {button}
                  </NotesMenu>
                ) : (
                  <ScreenMenu
                    to={n.to as SidebarRoute}
                    label={itemLabel}
                    onOpenMenu={closePeek}
                    onAddLabelAbove={() => handleAddLabel(entryKey)}
                    onAddSpaceAbove={() => handleAddSpace(entryKey)}
                  >
                    {button}
                  </ScreenMenu>
                )}
              </Tip>
            </div>
          );
        })}
        {!none && (compact || showAll || hiddenSet.size > 0) && (
          <SidebarMore path={path} collapsed={collapsed} hidden={prefs.hidden} showAll={showAll} go={go} closePeek={closePeek} />
        )}
      </nav>

      <div className="flex shrink-0 flex-col gap-2 pt-4">
        <SidebarUpdate collapsed={collapsed} />
        {compact ? <CompactFooter collapsed={collapsed} settingsOn={path === "/settings"} />
          : <ProfileRow collapsed={collapsed} settingsOn={path === "/settings"} />}
      </div>
    </aside>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56" data-sidebar-items-menu onCloseAutoFocus={(e) => e.preventDefault()}>
        <SidebarItemsMenuBody
          showPresets
          onAddLabel={() => handleAddLabel(null)}
          onAddSpace={() => handleAddSpace(null)}
        />
      </ContextMenuContent>
    </ContextMenu>

    {/* Floating drag preview pill */}
    {dragState &&
      createPortal(
        <div
          aria-hidden
          style={{
            left: dragState.ghostLeft,
            top: 0,
            width: dragState.ghostWidth,
            transform: `translate3d(0, ${Math.round(dragState.pointerY - dragState.offsetY)}px, 0)`,
          }}
          className={cn(
            "pointer-events-none fixed z-[90] flex items-center rounded-[12px] bg-sidebar-accent/95 text-foreground shadow-lg ring-1 ring-border/75 backdrop-blur-sm",
            dragState.ghostKind === "route" && (collapsed ? "h-10 justify-center px-3" : "h-10 gap-3 px-4 text-[14.5px] font-medium"),
            dragState.ghostKind === "label" && "h-8 px-4 shell-group-label text-foreground!",
            dragState.ghostKind === "spacer" && "h-7 justify-center px-3 text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase",
          )}
        >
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
        </div>,
        document.body,
      )}

    {/* Docked (clicked/pinned) drawer: commits layout width synchronously on click so tabs shift immediately. */}
    {visibleDocked && (
      <div
        ref={dockSlotRef}
        data-sidebar-dock={visibleDocked}
        style={{ ["--drawer-w" as string]: `${drawerWidth}px` }}
        className="sb-dock-slot is-open hidden desktop:flex"
      >
        <div className="sb-dock-card">
          {renderDrawerBody(visibleDocked, true)}
        </div>
        <DrawerResizeGrip
          targetRef={dockSlotRef}
          draggingRef={isDrawerDraggingRef}
          width={drawerWidth}
          maxWidth={maxDrawerWidth}
          onLiveWidth={(w) => updateShellOffset(shownRef.current, w)}
          onCommit={commitDrawerWidth}
          onReset={resetDrawerWidth}
        />
      </div>
    )}

    {/* Hover-peek drawer: floats cleanly BELOW the top tab bar and stays open until cursor actually leaves. */}
    {peekMounted && !visibleDocked &&
      createPortal(
        <div
          ref={peekRef}
          data-sidebar-flyout={peekMounted}
          style={{ left: Math.max(10, shown + 8), ["--drawer-w" as string]: `${drawerWidth}px` }}
          className={cn("sb-flyout", peekVisible && "is-open")}
          onMouseEnter={cancelPeekClose}
        >
          {renderDrawerBody(peekMounted, false)}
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

function SidebarMore({ collapsed, path, hidden, showAll, go, closePeek }: {
  collapsed: boolean;
  path: string;
  hidden: readonly SidebarRoute[];
  showAll: boolean;
  go(route: SidebarRoute): void;
  closePeek(): void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const { tools, actions, invoker, help, dialog } = useMoreTools(hidden, go);
  const label = t("shell.more.title");
  const active = moreActive(path, hidden);
  useEffect(() => setOpen(false), [path]);
  return (
    <>
      <DropdownMenu open={open} onOpenChange={(next) => {
        if (next) closePeek();
        setOpen(next);
      }}>
        <Tip show={collapsed && !open} label={label}>
          <DropdownMenuTrigger asChild>
            <button
              type="button" ref={invoker} data-sidebar-more data-track="nav.more" aria-label={label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "sb-item sb-more flex h-11 w-full shrink-0 items-center gap-3 rounded-[12px] px-4 text-[14.5px] whitespace-nowrap outline-ring hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-2",
                active || open ? "bg-sidebar-accent font-medium text-foreground" : "text-muted-foreground",
              )}
            >
              <MoreIcon className="size-5 shrink-0" />
              <span className="sb-fade sb-slide flex-1 text-left">{label}</span>
              <ChevronRight aria-hidden className="sb-fade size-3.5 shrink-0" />
            </button>
          </DropdownMenuTrigger>
        </Tip>
        <DropdownMenuContent
          className="more-popover" side="right" sideOffset={10} align="start" collisionPadding={12} loop
          aria-label={label} onCloseAutoFocus={(e) => { if (help) e.preventDefault(); }}
        >
          {tools.map(({ id, label, icon, hint, select }) => (
            <DropdownMenuItem key={id} data-more-action={id} onSelect={select} textValue={label}
              aria-label={label} aria-description={hint ?? undefined} aria-current={shellSection(path) === id ? "page" : undefined}>
              {icon}<span>{label}{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          {actions.map(({ id, label, icon, select }) => (
            <DropdownMenuItem key={id} data-more-action={id} onSelect={select}>{icon}{label}</DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem checked={showAll} onCheckedChange={(v) => setShowAllTools(v === true)}>
            {t("shell.more.showAll")}
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog}
    </>
  );
}

function CompactFooter({ collapsed, settingsOn }: { collapsed: boolean; settingsOn: boolean }) {
  const { t } = useI18n();
  const problem = useSyncProblem();
  const label = t("shell.nav.settings");
  const row = "sb-item flex min-h-11 w-full shrink-0 items-center gap-3 rounded-[12px] px-4 text-left text-[14.5px] outline-ring hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-2";
  return (
    <>
      {problem && (
        <Tip show={collapsed} label={t(problem)}>
          <button type="button" className={cn(row, "text-warning")} aria-label={t(problem)} onClick={() => navigate("/settings#sync", { top: true })}>
            <CloudAlert className="size-5 shrink-0" />
            <span role="status" className="sb-fade sb-slide">{t(problem)}</span>
          </button>
        </Tip>
      )}
      <Tip show={collapsed} label={label}>
        <button type="button" aria-label={label} aria-current={settingsOn ? "page" : undefined}
          className={cn(row, "whitespace-nowrap", settingsOn ? "bg-sidebar-accent font-medium text-foreground" : "text-muted-foreground")}
          onPointerEnter={() => preloadRoute("/settings")} onFocus={() => preloadRoute("/settings")}
          onClick={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.shiftKey && openScreen("/settings", "side")) return;
            navigate("/settings", { top: true });
          }}>
          <SettingsIcon className="size-5 shrink-0" />
          <span className="sb-fade sb-slide">{label}</span>
        </button>
      </Tip>
    </>
  );
}

/** With no sidebar, the window's left edge: hover shows a sliver, a click brings the rail back. */
export function SidebarEdge({ onMode }: { onMode(m: "open" | "rail" | "none"): void }) {
  const { t } = useI18n();
  return (
    <button type="button" className="sb-edge" aria-label={t("shell.sidebar.showEdgeAria", { shortcut: SIDEBAR_HIDE_KEY })} title={t("shell.sidebar.showEdgeTitle", { shortcut: SIDEBAR_HIDE_KEY })} onClick={() => onMode("rail")} />
  );
}

function hideSidebarItemWithUndo(to: SidebarRoute, label: string) {
  if (!setSidebarItemVisible(to, false)) return;
  toast(`Hid ${label} from sidebar`, {
    description: "Right-click the sidebar anytime to bring it back.",
    action: {
      label: "Undo",
      onClick: () => void setSidebarItemVisible(to, true),
    },
  });
}

/** Multi-click checkbox list shared by the sidebar background context menu and per-item submenu. */
function SidebarItemsMenuBody({
  showHeader = true,
  showPresets = false,
  onAddLabel,
  onAddSpace,
}: {
  showHeader?: boolean;
  showPresets?: boolean;
  onAddLabel?: () => void;
  onAddSpace?: () => void;
}) {
  const { t } = useI18n();
  const prefs = useSidebarPrefs();
  const layout = useSidebarLayout();
  const hiddenSet = new Set<SidebarRoute>(prefs.hidden);
  const visibleCount = SIDEBAR_ROUTES.length - hiddenSet.size;
  const layoutCustomized = !isDefaultSidebarLayout(layout);
  const orderedItems = useMemo(() => {
    const out: Item[] = [];
    for (const entry of layout) {
      if (entry.type === "route") {
        const item = NAV_ITEM_BY_ROUTE[entry.route];
        if (item) out.push(item);
      }
    }
    return out;
  }, [layout]);
  return (
    <>
      {showHeader && <ContextMenuLabel>Sidebar items</ContextMenuLabel>}
      {orderedItems.map((n) => {
        const route = n.to as SidebarRoute;
        const checked = !hiddenSet.has(route);
        const locked = checked && visibleCount <= 1;
        const label = n.labelKey ? t(n.labelKey) : n.label;
        return (
          <ContextMenuCheckboxItem
            key={n.to}
            checked={checked}
            disabled={locked}
            title={locked ? "Keep at least one sidebar item visible" : undefined}
            onSelect={(e) => {
              // Keep menu open so multiple checkboxes can be toggled rapidly in one pass.
              e.preventDefault();
              if (!locked) toggleSidebarItem(route);
            }}
          >
            <n.icon className="size-4 shrink-0 text-muted-foreground group-data-[state=checked]/cb:text-foreground/80" />
            <span className="flex-1 truncate">{label}</span>
            {locked && <span className="ml-auto text-[11px] text-muted-foreground">Last</span>}
          </ContextMenuCheckboxItem>
        );
      })}
      {(onAddLabel || onAddSpace) && (
        <>
          <ContextMenuSeparator />
          {onAddLabel && (
            <ContextMenuItem className="text-[13.5px]" onSelect={onAddLabel}>
              Add label
            </ContextMenuItem>
          )}
          {onAddSpace && (
            <ContextMenuItem className="text-[13.5px]" onSelect={onAddSpace}>
              Add space
            </ContextMenuItem>
          )}
        </>
      )}
      <ContextMenuSeparator />
      {showPresets && (
        <ContextMenuSub>
          <ContextMenuSubTrigger className="text-[13.5px]">Workspace preset</ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-48">
            {WORKSPACE_PRESETS.map((preset) => (
              <ContextMenuItem key={preset.id} className="text-[13.5px]" onSelect={() => applyWorkspacePreset(preset.id)}>
                <span className="flex-1 truncate">{preset.shortLabel}</span>
                {prefs.mode === preset.id && <Check className="size-3.5 shrink-0 text-foreground!" strokeWidth={2.5} />}
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
      )}
      <ContextMenuItem
        className="text-[13.5px]"
        disabled={prefs.hidden.length === 0 && !layoutCustomized}
        onSelect={(e) => {
          e.preventDefault();
          resetSidebarItems();
        }}
      >
        {layoutCustomized ? "Reset sidebar" : "Show all"}
      </ContextMenuItem>
    </>
  );
}

function SidebarItemVisibilityActions({
  to,
  label,
  onAddLabelAbove,
  onAddSpaceAbove,
}: {
  to: SidebarRoute;
  label: string;
  onAddLabelAbove(): void;
  onAddSpaceAbove(): void;
}) {
  const prefs = useSidebarPrefs();
  const visibleCount = SIDEBAR_ROUTES.length - prefs.hidden.length;
  const locked = !prefs.hidden.includes(to) && visibleCount <= 1;
  return (
    <>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={onAddLabelAbove}>
        Add label above
      </ContextMenuItem>
      <ContextMenuItem onSelect={onAddSpaceAbove}>
        Add space above
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        disabled={locked}
        title={locked ? "Keep at least one sidebar item visible" : undefined}
        onSelect={() => hideSidebarItemWithUndo(to, label)}
      >
        Hide from sidebar
      </ContextMenuItem>
      <ContextMenuSub>
        <ContextMenuSubTrigger>Customize sidebar</ContextMenuSubTrigger>
        <ContextMenuSubContent className="w-56">
          <SidebarItemsMenuBody showHeader={false} />
        </ContextMenuSubContent>
      </ContextMenuSub>
    </>
  );
}

/** Right-click a custom section label: rename, remove, or add another divider above. */
function LabelMenu({
  id,
  layoutCustomized,
  onOpenMenu,
  onRename,
  onAddLabelAbove,
  onAddSpaceAbove,
  children,
}: {
  id: string;
  layoutCustomized: boolean;
  onOpenMenu(): void;
  onRename(): void;
  onAddLabelAbove(): void;
  onAddSpaceAbove(): void;
  children: React.ReactElement;
}) {
  return (
    <ContextMenu onOpenChange={(open) => open && onOpenMenu()}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-52" onCloseAutoFocus={(e) => e.preventDefault()}>
        <ContextMenuItem onSelect={onRename}>Rename label</ContextMenuItem>
        <ContextMenuItem onSelect={() => void removeSidebarEntry(id)}>Remove label</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={onAddLabelAbove}>Add label above</ContextMenuItem>
        <ContextMenuItem onSelect={onAddSpaceAbove}>Add space above</ContextMenuItem>
        {layoutCustomized && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={() => resetSidebarLayout()}>Reset sidebar layout</ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** Right-click a custom spacing block: turn it into a label or remove it. */
function SpacerMenu({
  id,
  layoutCustomized,
  onOpenMenu,
  onConvertToLabel,
  children,
}: {
  id: string;
  layoutCustomized: boolean;
  onOpenMenu(): void;
  onConvertToLabel(): void;
  children: React.ReactElement;
}) {
  return (
    <ContextMenu onOpenChange={(open) => open && onOpenMenu()}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-52" onCloseAutoFocus={(e) => e.preventDefault()}>
        <ContextMenuItem onSelect={onConvertToLabel}>Add label here</ContextMenuItem>
        <ContextMenuItem onSelect={() => void removeSidebarEntry(id)}>Remove space</ContextMenuItem>
        {layoutCustomized && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={() => resetSidebarLayout()}>Reset sidebar layout</ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** Right-click an App Room (or Agents): opt-in split in Workbench, plus sidebar visibility & grouping controls. */
function ScreenMenu({
  to,
  label,
  onOpenMenu,
  onAddLabelAbove,
  onAddSpaceAbove,
  children,
}: {
  to: SidebarRoute;
  label: string;
  onOpenMenu(): void;
  onAddLabelAbove(): void;
  onAddSpaceAbove(): void;
  children: React.ReactElement;
}) {
  const { t } = useI18n();
  const go = (how: ScreenOpen) => void (openScreen(to, how) || navigate(shellDestination(to), { top: true }));
  return (
    <ContextMenu onOpenChange={(open) => open && onOpenMenu()}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
        {to === "/agents" && (
          <ContextMenuItem onSelect={() => go("new")}>
            {t("agent.newChat")} <span className="ml-auto text-[12px] text-muted-foreground">{mac ? t("shell.sidebar.menu.modClickMac") : t("shell.sidebar.menu.modClick")}</span>
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={() => go("side")}>
          {t("shell.sidebar.menu.openToSide")} <span className="ml-auto text-[12px] text-muted-foreground">{mac ? t("shell.sidebar.menu.modShiftClickMac") : t("shell.sidebar.menu.modShiftClick")}</span>
        </ContextMenuItem>
        <SidebarItemVisibilityActions
          to={to}
          label={label}
          onAddLabelAbove={onAddLabelAbove}
          onAddSpaceAbove={onAddSpaceAbove}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** Right-click Notes: what used to be the buttons on its row. From another screen, Notes opens and then does it. */
function NotesMenu({
  docked,
  onToggleDock,
  label,
  onOpenMenu,
  onAddLabelAbove,
  onAddSpaceAbove,
  children,
}: {
  docked: boolean;
  onToggleDock(): void;
  label: string;
  onOpenMenu(): void;
  onAddLabelAbove(): void;
  onAddSpaceAbove(): void;
  children: React.ReactElement;
}) {
  const { t } = useI18n();
  const run = (a: NotesAction) => {
    if (!runNotesAction(a)) {
      setNotesPagesOpen(true);
      navigate("/notes", { top: true });
    }
  };
  return (
    <ContextMenu onOpenChange={(open) => open && onOpenMenu()}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
        <NoteCreationItems run={run} context />
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={onToggleDock}>
          {docked ? t("shell.sidebar.notes.hidePages") : t("shell.sidebar.notes.showPages")}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => run("fold-all")}>{t("shell.sidebar.notes.foldAll")}</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => openNoteGraph()}>{t("shell.sidebar.notes.viewGraph")}</ContextMenuItem>
        <ContextMenuItem onSelect={() => run("tutorial")}>{t("shell.sidebar.notes.tutorial")}</ContextMenuItem>
        <SidebarItemVisibilityActions
          to="/notes"
          label={label}
          onAddLabelAbove={onAddLabelAbove}
          onAddSpaceAbove={onAddSpaceAbove}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The sidebar's right edge. Drag it to resize directly via DOM + rAF; commit React state once on release. */
function ResizeGrip({
  sidebarRef,
  collapsed,
  width,
  onToggle,
  onLiveWidth,
}: {
  sidebarRef: React.RefObject<HTMLElement | null>;
  collapsed: boolean;
  width: number;
  onToggle(): void;
  onLiveWidth(w: number): void;
}) {
  const { t } = useI18n();
  const [hot, setHot] = useState(false);
  const dragCleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => dragCleanup.current?.(), []);

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragCleanup.current?.();
    const sb = sidebarRef.current;
    if (!sb) return;
    const w0 = collapsed ? SB_RAIL : width;
    const isRight = document.documentElement.getAttribute("data-etude-ui-sidebar") === "right";
    let moved = false;
    setHot(true);
    document.body.classList.add("sb-dragging");
    sb.setAttribute("data-resizing", "true");

    const applyVisual = (raw: number) => {
      const folded = raw < SB_FOLD;
      const visW = folded ? SB_RAIL : Math.max(SB_MIN, raw);
      sb.style.width = `${visW}px`;
      sb.style.setProperty("--sbw", `${Math.max(SB_MIN, visW)}px`);
      if (folded) sb.setAttribute("data-collapsed", "true");
      else sb.removeAttribute("data-collapsed");
      onLiveWidth(visW);
    };

    const restore = () => {
      sb.removeAttribute("data-resizing");
      document.body.classList.remove("sb-dragging");
      sb.style.width = `${w0}px`;
      sb.style.setProperty("--sbw", `${width}px`);
      if (collapsed) sb.setAttribute("data-collapsed", "true");
      else sb.removeAttribute("data-collapsed");
      onLiveWidth(w0);
      setHot(false);
    };

    dragCleanup.current = startDragResize({
      pointerId: e.pointerId,
      startCoord: e.clientX,
      startSize: w0,
      direction: isRight ? -1 : 1,
      cursor: "col-resize",
      clamp: (raw) => Math.min(SB_MAX, Math.max(0, Math.round(raw))),
      onFrame: (raw) => {
        if (!moved && Math.abs(raw - w0) < 3) return;
        moved = true;
        applyVisual(raw);
      },
      onCommit: (raw) => {
        dragCleanup.current = null;
        sb.removeAttribute("data-resizing");
        document.body.classList.remove("sb-dragging");
        setHot(false);
        if (!moved) {
          restore();
          return;
        }
        if (raw < SB_FOLD) {
          if (!collapsed) onToggle();
          else restore();
        } else {
          const finalW = Math.max(SB_MIN, raw);
          setSidebarWidth(finalW);
          if (collapsed) onToggle();
          else {
            sb.style.width = `${finalW}px`;
            sb.style.setProperty("--sbw", `${finalW}px`);
            onLiveWidth(finalW);
          }
        }
      },
      onCancel: () => {
        dragCleanup.current = null;
        restore();
      },
      onCleanup: () => {
        dragCleanup.current = null;
        sb.removeAttribute("data-resizing");
        document.body.classList.remove("sb-dragging");
      },
    });
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("shell.sidebar.resizeAria")}
      aria-valuenow={collapsed ? SB_RAIL : width}
      aria-valuemin={SB_MIN}
      aria-valuemax={SB_MAX}
      tabIndex={-1}
      title={t("shell.sidebar.resizeTitle")}
      data-on={hot || undefined}
      onPointerDown={down}
      onDoubleClick={() => {
        setSidebarWidth(SB_DEFAULT);
        if (collapsed) onToggle();
      }}
      className="sb-grip"
    />
  );
}

/** Right edge resize handle for the Notebook / Agents secondary drawer (rAF DOM updates, commit once on release). */
function DrawerResizeGrip({
  targetRef,
  draggingRef,
  width,
  maxWidth,
  onLiveWidth,
  onCommit,
  onReset,
}: {
  targetRef: React.RefObject<HTMLDivElement | null>;
  draggingRef: React.MutableRefObject<boolean>;
  width: number;
  maxWidth: number;
  onLiveWidth?(w: number): void;
  onCommit(w: number): void;
  onReset(): void;
}) {
  const [hot, setHot] = useState(false);
  const dragCleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => dragCleanup.current?.(), []);

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragCleanup.current?.();
    const host = targetRef.current;
    if (!host) return;
    const w0 = width;
    const isRight = document.documentElement.getAttribute("data-etude-ui-sidebar") === "right";
    let moved = false;
    setHot(true);
    draggingRef.current = true;
    document.body.classList.add("sb-dragging");
    host.setAttribute("data-resizing", "true");

    const finishDom = () => {
      draggingRef.current = false;
      host.removeAttribute("data-resizing");
      document.body.classList.remove("sb-dragging");
      setHot(false);
    };

    dragCleanup.current = startDragResize({
      pointerId: e.pointerId,
      startCoord: e.clientX,
      startSize: w0,
      direction: isRight ? -1 : 1,
      cursor: "col-resize",
      clamp: (raw) => Math.round(Math.max(DRAWER_MIN, Math.min(maxWidth, raw))),
      onFrame: (next) => {
        if (!moved && Math.abs(next - w0) < 2) return;
        moved = true;
        host.style.setProperty("--drawer-w", `${next}px`);
        onLiveWidth?.(next);
      },
      onCommit: (next) => {
        dragCleanup.current = null;
        finishDom();
        if (moved) onCommit(next);
      },
      onCancel: (startSize) => {
        dragCleanup.current = null;
        finishDom();
        host.style.setProperty("--drawer-w", `${startSize}px`);
        onLiveWidth?.(startSize);
      },
      onCleanup: () => {
        dragCleanup.current = null;
        draggingRef.current = false;
        host.removeAttribute("data-resizing");
        document.body.classList.remove("sb-dragging");
      },
    });
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panel"
      aria-valuenow={width}
      aria-valuemin={DRAWER_MIN}
      aria-valuemax={maxWidth}
      tabIndex={-1}
      title="Drag to resize · Double-click to reset"
      data-drawer-resize-grip
      data-on={hot || undefined}
      onPointerDown={down}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onReset();
      }}
      className="sb-drawer-grip"
    />
  );
}

// ---------------------------------------------------------------- who you are, and Sync

interface SyncState {
  configured: boolean;
  kind: "folder" | "cloud" | null;
  signedIn: boolean;
  account?: boolean;
  email?: string;
  unlocked: boolean;
  lastSync: string | null;
  error: string | null;
  busy: boolean;
}

const NAME_KEY = "etude.shell.name";

function sameSync(a: SyncState | null, b: SyncState): boolean {
  if (!a) return false;
  return (
    a.configured === b.configured &&
    a.kind === b.kind &&
    a.signedIn === b.signedIn &&
    a.account === b.account &&
    a.email === b.email &&
    a.unlocked === b.unlocked &&
    a.lastSync === b.lastSync &&
    a.error === b.error &&
    a.busy === b.busy
  );
}

/** The local Sync state (cheap, polled) and the account's display name (fetched once per sign-in, then remembered). */
function useWho() {
  const [sync, setSync] = useState<SyncState | null>(null);
  const [name, setName] = useState<string | null>(() => localStorage.getItem(NAME_KEY));
  useEffect(() => {
    let live = true;
    const load = () =>
      etudeFetch("/api/sync/status")
        .then((r) => (r.ok ? r.json() : null))
        .then((s: SyncState | null) => live && s && setSync((prev) => (sameSync(prev, s) ? prev : s)))
        .catch(() => {});
    const named = () =>
      account
        .status()
        .then((a) => {
          if (!live) return;
          const n = a.me?.displayName?.trim() || null;
          if (n) localStorage.setItem(NAME_KEY, n);
          else if (!a.signedIn) localStorage.removeItem(NAME_KEY);
          setName(n);
        })
        .catch(() => {});
    void load();
    const t = setInterval(() => document.visibilityState === "visible" && void load(), 15_000);
    const onAccount = () => {
      void load();
      void named();
    };
    window.addEventListener(ACCOUNT_EVENT, onAccount);
    window.addEventListener("focus", load);
    return () => {
      live = false;
      clearInterval(t);
      window.removeEventListener(ACCOUNT_EVENT, onAccount);
      window.removeEventListener("focus", load);
    };
  }, []);
  // Signed in but no name remembered yet: ask the account once.
  useEffect(() => {
    if (!sync?.signedIn || name) return;
    let live = true;
    account.status().then((a) => {
      const n = a.me?.displayName?.trim();
      if (live && n) {
        localStorage.setItem(NAME_KEY, n);
        setName(n);
      }
    }).catch(() => {});
    return () => {
      live = false;
    };
  }, [sync?.signedIn, name]);
  return { sync, name };
}

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!(s >= 0)) return t("shell.sync.synced");
  if (s < 60) return t("shell.sync.syncedJustNow");
  if (s < 3600) {
    const mins = Math.floor(s / 60);
    return t("shell.sync.syncedMinAgo", { count: mins, n: fmtNumber(mins) });
  }
  if (s < 86400) {
    const hours = Math.floor(s / 3600);
    return t("shell.sync.syncedHoursAgo", { count: hours, n: fmtNumber(hours) });
  }
  return t("shell.sync.syncedOnDate", { date: fmtDate(iso, { month: "short", day: "numeric" }) });
}

function describe(sync: SyncState | null, name: string | null) {
  const email = sync?.email ?? null;
  const who = name || (email ? email.split("@")[0] : null);
  const [line, tone]: [string, "ok" | "warn" | "off"] = !sync
    ? ["", "off"]
    : !sync.configured
      ? [t("shell.sync.off"), "off"]
      : sync.error
        ? [t("shell.sync.needsLook"), "warn"]
        : sync.kind === "cloud" && !sync.signedIn
          ? [t("shell.sync.signedOut"), "warn"]
          : !sync.unlocked
            ? [t("shell.sync.locked"), "warn"]
            : sync.busy
              ? [t("shell.sync.syncing"), "ok"]
              : [t("shell.sync.on"), "ok"];
  const when = sync?.lastSync ? ago(sync.lastSync) : null;
  return { who: who ?? (sync?.kind === "folder" ? t("shell.sync.thisDevice") : t("shell.sync.signIn")), initial: (who ?? "").trim().charAt(0).toUpperCase(), line, tone, email, when };
}

function ProfileRow({ collapsed, settingsOn }: { collapsed: boolean; settingsOn: boolean }) {
  const { t } = useI18n();
  const { sync, name } = useWho();
  const mine = useMyName();
  const d = describe(sync, mine || name);
  const label = d.line ? `${d.who} · ${d.line}` : d.who;
  const settingsLabel = t("shell.sidebar.settingsProfile", { label });
  // The whole row is one button to Settings: picture, name with Sync's state, and the gear light up together on
  // hover (the gear turns a little). Being on Settings doesn't keep it lit; only the mouse does. One box for both
  // shapes: open, picture · name · gear on one row; rail, only the picture. The picture keeps its place and the name
  // and gear fade, all on the sidebar's timing (index.css .sb-profile).
  return (
    <div data-shell-profile className="sb-profile relative shrink-0">
      <Tip show={collapsed} label={settingsLabel}>
        <button
          onPointerEnter={() => preloadRoute("/settings")}
          onFocus={() => preloadRoute("/settings")}
          onClick={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.shiftKey) {
              if (!openScreen("/settings", "side")) navigate("/settings", { top: true });
              return;
            }
            navigate("/settings", { top: true });
          }}
          onMouseDown={(e) => e.button === 1 && e.preventDefault()}
          onAuxClick={(e) => e.button === 1 && navigate("/settings", { top: true })}
          aria-label={settingsLabel}
          aria-current={settingsOn ? "page" : undefined}
          title={collapsed ? undefined : [d.email, d.when].filter(Boolean).join(" · ") || undefined}
          data-shell-profile-button
          className="group/prof absolute inset-0 rounded-[14px] text-left transition-colors duration-150 outline-ring hover:bg-sidebar-accent focus-visible:outline-2 motion-reduce:transition-none"
        >
          <span className="sb-avatar absolute top-0 left-1.5 flex">
            <MyAvatar size={40} initial={d.initial} />
            {d.tone === "warn" && <span aria-hidden className="sb-rail-only absolute -right-0.5 -bottom-0.5 size-3 rounded-full bg-warning ring-2 ring-sidebar" />}
          </span>
          <span aria-hidden={collapsed || undefined} className="sb-fade sb-slide sb-who absolute top-2 left-14 flex h-10 min-w-0 items-center whitespace-nowrap">
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[14px] font-semibold text-foreground">{d.who}</b>
              <small className={cn("block truncate text-[12px]", d.tone === "warn" ? "text-warning" : "text-muted-foreground")}>{d.line || "\u00a0"}</small>
            </span>
          </span>
          <span aria-hidden className="sb-gear absolute top-0 left-0 flex size-9 items-center justify-center text-muted-foreground transition-colors duration-150 group-hover/prof:text-foreground">
            <SettingsIcon className="size-[18px] will-change-transform transition-transform duration-[280ms] ease-[cubic-bezier(.34,1.4,.64,1)] group-hover/prof:rotate-45 motion-reduce:transition-none" />
          </span>
        </button>
      </Tip>
    </div>
  );
}
