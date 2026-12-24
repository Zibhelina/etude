// The drawer's hover preview: it opens from its sidebar row, survives the diagonal trip into the panel,
// and closes once the pointer has really left.
import { useCallback, useEffect, useRef, useState } from "react";
import { NOTE_PICK_EVENT, type SidebarDrawerKind as DrawerKind } from "@/lib/sidebar-slot";
import type { SidebarRoute } from "@/lib/sidebar-prefs";

const OVERLAY_SELECTOR =
  '[data-radix-popper-content-wrapper]:not(:has([data-slot="tooltip-content"])), [role="menu"][data-state="open"], [role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [data-slot="popover-content"][data-state="open"], [data-slot="dropdown-menu-content"][data-state="open"], [data-slot="dropdown-menu-sub-content"][data-state="open"], [data-slot="context-menu-content"][data-state="open"], [data-slot="context-menu-sub-content"][data-state="open"], [data-slot="select-content"][data-state="open"], [data-slot="dialog-content"][data-state="open"], [data-slot="dialog-overlay"][data-state="open"], [data-slot="alert-dialog-content"][data-state="open"], [data-slot="alert-dialog-overlay"][data-state="open"]';

function pointInTriangle(px: number, py: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
  const cross = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => (x1 - x3) * (y2 - y3) - (x2 - x3) * (y1 - y3);
  const d1 = cross(px, py, ax, ay, bx, by);
  const d2 = cross(px, py, bx, by, cx, cy);
  const d3 = cross(px, py, cx, cy, ax, ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

export function useDrawerPeek({ roomDrawerRef, visibleDockedRef, navRef, sidebarRef, isNavDraggingRef, isDrawerDraggingRef, hiddenSet, shown, drawerWidth }: {
  roomDrawerRef: React.RefObject<DrawerKind | null>;
  visibleDockedRef: React.RefObject<DrawerKind | null>;
  navRef: React.RefObject<HTMLElement | null>;
  sidebarRef: React.RefObject<HTMLElement | null>;
  isNavDraggingRef: React.RefObject<boolean>;
  isDrawerDraggingRef: React.RefObject<boolean>;
  hiddenSet: ReadonlySet<SidebarRoute>;
  shown: number;
  drawerWidth: number;
}) {
  const [peek, setPeek] = useState<DrawerKind | null>(null);
  const [peekMounted, setPeekMounted] = useState<DrawerKind | null>(null);
  const [peekVisible, setPeekVisible] = useState(false);

  const peekRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef<Record<DrawerKind, HTMLDivElement | null>>({ notes: null, agents: null });
  const peekRectsRef = useRef<{ panel: DOMRect | null; trig: DOMRect | null; dirty: boolean }>({
    panel: null,
    trig: null,
    dirty: true,
  });
  const anchorRef = useRef<{ x: number; y: number } | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const peekStateRef = useRef<DrawerKind | null>(null);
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

  /** Takes the preview away at once, without its closing fade (it's being docked). */
  const dropPeek = useCallback(() => {
    anchorRef.current = null;
    setPeek(null);
    setPeekMounted(null);
    setPeekVisible(false);
  }, []);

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
    // Hover preview belongs strictly to the active room (Notebook on /notes, Etudex on /agents|/etudex),
    // and never spawns over a docked drawer or during sidebar drag-reorder.
    if (roomDrawerRef.current !== kind || visibleDockedRef.current || isNavDraggingRef.current) return;
    cancelPeekClose();
    if (peekStateRef.current === kind) {
      cancelPeekOpen();
      anchorRef.current = { x: e.clientX, y: e.clientY };
      return;
    }
    cancelPeekOpen();
    const pt = { x: e.clientX, y: e.clientY };
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      if (roomDrawerRef.current !== kind || visibleDockedRef.current) return;
      anchorRef.current = pt;
      cancelPeekClose();
      setPeek(kind);
    }, 105);
  }, [cancelPeekClose, cancelPeekOpen]);

  // Invalidate cached hover-peek geometry only when layout can actually change (zero reflows during mouse motion).
  useEffect(() => {
    if (!peek) {
      peekRectsRef.current = { panel: null, trig: null, dirty: true };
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
  // and closes cleanly once the pointer moves onto another sidebar item or outside.
  useEffect(() => {
    if (!peek) return;
    let lastPtr: { x: number; y: number } | null = null;
    // The overlay query walks the whole page, and a fast mouse sends several moves a frame: ask once per frame.
    let overlayFrame = 0;
    let overlayOpen = false;
    const overlayNow = () => {
      if (!overlayFrame) {
        overlayOpen = hasOpenOverlay();
        overlayFrame = requestAnimationFrame(() => { overlayFrame = 0; });
      }
      return overlayOpen;
    };

    const onMove = (e: PointerEvent) => {
      if (isDrawerDraggingRef.current || overlayNow() || isInOverlay(e.target as Node | null)) {
        cancelPeekClose();
        return;
      }
      const px = e.clientX;
      const py = e.clientY;
      const dx = lastPtr ? px - lastPtr.x : 0;
      lastPtr = { x: px, y: py };

      const panel = peekRef.current;

      // 1. Inside the flyout panel (with a generous left bridge spanning back to the sidebar).
      //    Never treat pointers physically inside the sidebar (or over another sidebar control) as inside
      //    the flyout bridge — during the 170ms slide-in transform, r.left - 16 briefly overlaps the rail edge.
      if (panel) {
        const hoveredEl = e.target instanceof Element ? e.target : null;
        const inSidebar = !!hoveredEl?.closest("[data-shell-sidebar]");
        const hoveredControl = inSidebar ? hoveredEl?.closest("button, [data-nav-route]") : null;
        const onOtherSidebarControl = !!hoveredControl && !triggerRefs.current[peek]?.contains(hoveredControl);

        const cache = peekRectsRef.current;
        if (cache.dirty || !cache.panel) {
          const trig = triggerRefs.current[peek];
          cache.panel = panel.getBoundingClientRect();
          cache.trig = trig ? trig.getBoundingClientRect() : null;
          cache.dirty = false;
        }
        const r = cache.panel;
        if (!inSidebar && !onOtherSidebarControl && px >= r.left - 16 && px <= r.right + 6 && py >= r.top - 6 && py <= r.bottom + 6) {
          cancelPeekClose();
          cancelPeekOpen();
          return;
        }
        // 2. On the active trigger row in the sidebar: keep open and refresh the corridor origin.
        const tr = cache.trig;
        if (tr) {
          if (px >= tr.left - 4 && px <= tr.right + 10 && py >= tr.top - 2 && py <= tr.bottom + 2) {
            anchorRef.current = { x: px, y: py };
            cancelPeekClose();
            cancelPeekOpen();
            return;
          }
        }
        // 3. Moving onto another sidebar icon/control (not actively sweeping diagonally right into the flyout):
        //    close the preview immediately so hovering any other icon dismisses it cleanly.
        const a = anchorRef.current;
        const sweepingRightIntoPanel =
          !!a &&
          px > a.x + 2 &&
          dx > 1.5 &&
          pointInTriangle(px, py, a.x - 10, a.y, r.left + 4, r.top - 14, r.left + 4, r.bottom + 14);
        if (onOtherSidebarControl && !sweepingRightIntoPanel) {
          closePeek();
          return;
        }
        // 4. Inside the geometric safe triangle between the trigger anchor and the entire left edge of the flyout:
        //    keep open while traveling diagonally down/up toward files or chats inside the drawer!
        if (a && px >= a.x - 10 && px <= r.left + 8 && pointInTriangle(px, py, a.x - 10, a.y, r.left + 4, r.top - 14, r.left + 4, r.bottom + 14)) {
          cancelPeekOpen();
          schedulePeekClose(onOtherSidebarControl ? 120 : 420);
          return;
        }
      }

      cancelPeekOpen();
      // 5. Moved outside the trigger, corridor, and flyout: close cleanly.
      schedulePeekClose(150);
    };
    const onDocLeave = () => {
      if (hasOpenOverlay()) return;
      schedulePeekClose(150);
    };
    document.addEventListener("pointermove", onMove, true);
    document.addEventListener("mouseleave", onDocLeave);
    return () => {
      cancelAnimationFrame(overlayFrame);
      document.removeEventListener("pointermove", onMove, true);
      document.removeEventListener("mouseleave", onDocLeave);
    };
  }, [peek, closePeek, cancelPeekClose, cancelPeekOpen, schedulePeekClose, hasOpenOverlay, isInOverlay]);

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

  return { peek, peekMounted, peekVisible, peekRef, peekStateRef, triggerRefs, clearTimers, closePeek, dropPeek, cancelPeekClose, cancelPeekOpen, schedulePeekOpen };
}
