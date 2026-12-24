// The docked Notebook or Etudex drawer beside the sidebar: its width, and which room it belongs to.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { isIOSApp } from "@/lib/platform";
import { navigate } from "@/lib/router";
import { pulseShellMotion } from "@/lib/shell-motion";
import { NOTE_PICK_EVENT, SHOW_CHATS_EVENT, TOGGLE_DRAWER_EVENT, setDockedDrawer, type SidebarDrawerKind as DrawerKind } from "@/lib/sidebar-slot";

const DRAWER_WIDTH_KEY = "etude.drawer.width";
const DRAWER_DEFAULT = 292;
export const DRAWER_MIN = 220;
const DRAWER_MAX = 540;
const PAGE_MIN = 300;

export function layoutWidth() {
  return Math.floor(window.innerWidth / (Number.parseFloat(document.documentElement.style.zoom) || 1));
}

export function canDockDrawer(viewport: number, sidebar: number) {
  return viewport - sidebar >= DRAWER_MIN + PAGE_MIN;
}

export function drawerLimit(viewport: number, sidebar: number, docked: boolean) {
  const room = viewport - sidebar - (docked ? PAGE_MIN : 16);
  return Math.max(DRAWER_MIN, Math.min(DRAWER_MAX, room));
}

function readDrawerWidth(): number {
  try {
    const raw = Number(localStorage.getItem(DRAWER_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= DRAWER_MIN && raw <= DRAWER_MAX) return Math.round(raw);
  } catch {}
  return DRAWER_DEFAULT;
}

/** The drawer's width: yours, remembered, and held to what the window has room for. */
export function useDrawerSize(shown: number, visibleDocked: DrawerKind | null) {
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
  const overlayNotes = visibleDocked === "notes" && !canDockDrawer(viewport, shown) && isIOSApp();
  const maxDrawerWidth = drawerLimit(viewport, shown, !!visibleDocked && !overlayNotes);
  const drawerWidth = Math.min(preferredDrawerWidth, maxDrawerWidth);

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

  return { overlayNotes, maxDrawerWidth, drawerWidth, commitDrawerWidth, resetDrawerWidth };
}

export function useDrawerDock({ docked, roomDrawer, visibleDocked, roomDrawerRef, visibleDockedRef, sidebarRef, shown, drawerWidth, overlayNotes, clearTimers, closePeek, dropPeek }: {
  docked: DrawerKind | null;
  roomDrawer: DrawerKind | null;
  visibleDocked: DrawerKind | null;
  roomDrawerRef: React.RefObject<DrawerKind | null>;
  visibleDockedRef: React.RefObject<DrawerKind | null>;
  sidebarRef: React.RefObject<HTMLElement | null>;
  shown: number;
  drawerWidth: number;
  overlayNotes: boolean;
  clearTimers(): void;
  closePeek(): void;
  dropPeek(): void;
}) {
  const roomDockRef = useRef<Record<DrawerKind, boolean>>({ notes: false, agents: false });
  const prevRoomRef = useRef<DrawerKind | null>(roomDrawer);

  const closeDock = useCallback(() => {
    clearTimers();
    pulseShellMotion(220);
    const activeKind = visibleDockedRef.current ?? roomDrawerRef.current;
    if (activeKind) roomDockRef.current[activeKind] = false;
    setDockedDrawer(null);
  }, [clearTimers, roomDrawerRef, visibleDockedRef]);

  const dockDrawer = useCallback(
    (kind: DrawerKind) => {
      clearTimers();
      pulseShellMotion(180);
      dropPeek();
      roomDockRef.current[kind] = true;
      setDockedDrawer(kind);
      // Docked Notebook/Etudex sidebars belong strictly to their own page; pinning from elsewhere opens that room.
      if (roomDrawerRef.current !== kind) {
        navigate(kind === "notes" ? "/notes" : "/agents", { top: true });
      }
    },
    [clearTimers, dropPeek],
  );

  const toggleDock = useCallback(
    (kind: DrawerKind) => {
      if (visibleDockedRef.current === kind) closeDock();
      else dockDrawer(kind);
    },
    [closeDock, dockDrawer],
  );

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
    if (visibleDocked) closePeek();
  }, [visibleDocked, closePeek]);
  useEffect(() => () => setDockedDrawer(null), []);
  const updateShellOffset = useCallback((sbW: number, drawW: number) => {
    const root = sidebarRef.current?.closest<HTMLElement>("[data-shell-root]");
    if (!root) return;
    root.style.setProperty("--sb-offset", `${sbW + drawW}px`);
  }, []);

  useLayoutEffect(() => {
    updateShellOffset(shown, visibleDocked && !overlayNotes ? drawerWidth : 0);
  }, [shown, visibleDocked, overlayNotes, drawerWidth, updateShellOffset]);

  useEffect(() => {
    if (!overlayNotes) return;
    window.addEventListener(NOTE_PICK_EVENT, closeDock);
    return () => window.removeEventListener(NOTE_PICK_EVENT, closeDock);
  }, [overlayNotes, closeDock]);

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

  return { closeDock, dockDrawer, toggleDock, updateShellOffset };
}
