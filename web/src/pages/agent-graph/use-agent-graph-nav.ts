import {
  useEffect,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from "react";
import { createZoomEchoGuard, registerPaneZoom, type ZoomBy } from "@/lib/pane-zoom";
import { shortcutBlocked } from "@/lib/shortcut-blocked";
import {
  applyWheelToCamera,
  classifyGraphShortcut,
  isPanKeyCode,
  panDeltaFromHeldKeys,
  zoomCameraAt,
  type CameraState,
} from "@/lib/agent-graph-nav";
import { useAgentGraphPointers, type Point } from "./use-agent-graph-pointers";

export interface UseAgentGraphNavOptions {
  pageRef: RefObject<HTMLDivElement | null>;
  canvasRef: RefObject<HTMLDivElement | null>;
  canvasEl: HTMLDivElement | null;
  cameraRef: MutableRefObject<CameraState>;
  setCamera: Dispatch<SetStateAction<CameraState>>;
  spacePanRef: MutableRefObject<boolean>;
  setSpacePan: Dispatch<SetStateAction<boolean>>;
  setIsPanning: Dispatch<SetStateAction<boolean>>;
  setDraggingNodeId: Dispatch<SetStateAction<string | null>>;
  setDraggingHullId: Dispatch<SetStateAction<string | null>>;
  manualOffsets: Record<string, Point>;
  setManualOffsets: Dispatch<SetStateAction<Record<string, Point>>>;
  viewMode: "graph" | "list";
  selectedNodeId: string | null;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  pinnedEdgeId: string | null;
  setPinnedEdgeId: Dispatch<SetStateAction<string | null>>;
  focusedEdgeId: string | null;
  setFocusedEdgeId: Dispatch<SetStateAction<string | null>>;
  shortcutsOpen: boolean;
  setShortcutsOpen: Dispatch<SetStateAction<boolean>>;
  lastFocusedClusterRef: MutableRefObject<number>;
  zoomBy(factor: number): void;
  resetZoom100(): void;
  computeSmartFitCamera(animate?: boolean): CameraState | null;
  fitSmart(animate?: boolean): void;
  fitBox(box: { x: number; y: number; w: number; h: number }, animate?: boolean): void;
  focusNode(nodeId: string, animate?: boolean): void;
  focusHullByIndex(hullIdx: number): void;
  cycleCluster(dir: -1 | 1): void;
  nudgeSelectedNode(dx: number, dy: number): void;
}

const MODAL_OVERLAY_SELECTOR =
  "[role=dialog]:not(.ag-comm-popover), [role=alertdialog], [role=menu], [role=listbox], dialog[open]";

function hasBlockingOverlay(): boolean {
  return Boolean(document.querySelector(MODAL_OVERLAY_SELECTOR));
}

/**
 * Owns all Agent Clusters canvas input handling:
 * - MacBook trackpad two-finger pan + pinch-to-zoom (`ctrl+wheel` & Safari `gesture*`)
 * - Touch-first mobile pan/pinch/inertia/double-tap via `useAgentGraphPointers`
 * - Mouse wheel pan (`Shift+wheel` horizontal), `Cmd/Ctrl+wheel` zoom, middle-click & Spacebar hand pan
 * - Smooth 60fps Arrow/WASD keyboard pan, Electron `registerPaneZoom`, and single-key shortcuts
 */
export function useAgentGraphNav(opts: UseAgentGraphNavOptions) {
  const {
    pageRef,
    canvasRef,
    canvasEl,
    cameraRef,
    setCamera,
    spacePanRef,
    setSpacePan,
    viewMode,
    setSelectedNodeId,
    setPinnedEdgeId,
    setFocusedEdgeId,
    setShortcutsOpen,
  } = opts;

  const optsRef = useRef(opts);
  optsRef.current = opts;

  const pointerHandlers = useAgentGraphPointers(opts);
  const { activePointerCountRef } = pointerHandlers;

  // 1. Wheel (trackpad 2-finger pan + pinch zoom + mouse wheel) & Safari gesture* listeners.
  useEffect(() => {
    const el = canvasEl;
    if (!el || viewMode !== "graph") return;

    const onWheel = (e: WheelEvent) => {
      // Allow scrolling inside floating popovers (e.g. shortcuts cheatsheet on short viewports).
      if (!e.ctrlKey && !e.metaKey && (e.target as Element | null)?.closest(".ag-shortcuts-pop, .ag-comm-popover")) {
        return;
      }
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) e.stopPropagation();
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      setCamera((prev) => applyWheelToCamera(prev, e, px, py));
    };

    interface SafariGestureEvent extends Event {
      scale: number;
      clientX?: number;
      clientY?: number;
    }
    let gestureStartScale: number | null = null;
    const onGestureStart = (ev: Event) => {
      ev.preventDefault();
      // On iOS WKWebView/Safari, 2-finger touch pinch fires BOTH PointerEvents and gesture*.
      // Yield to PointerEvents whenever touch pointers are active so they never fight each other.
      if (activePointerCountRef.current > 0) {
        gestureStartScale = null;
        return;
      }
      gestureStartScale = cameraRef.current.scale;
    };
    const onGestureChange = (ev: Event) => {
      ev.preventDefault();
      if (activePointerCountRef.current > 0) return;
      const ge = ev as SafariGestureEvent;
      if (gestureStartScale === null || typeof ge.scale !== "number") return;
      const rect = el.getBoundingClientRect();
      const px = typeof ge.clientX === "number" ? ge.clientX - rect.left : rect.width / 2;
      const py = typeof ge.clientY === "number" ? ge.clientY - rect.top : rect.height / 2;
      const targetScale = gestureStartScale * ge.scale;
      setCamera((prev) => zoomCameraAt(prev, px, py, targetScale, false));
    };
    const onGestureEnd = (ev: Event) => {
      ev.preventDefault();
      gestureStartScale = null;
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", onGestureStart, { passive: false });
    el.addEventListener("gesturechange", onGestureChange, { passive: false });
    el.addEventListener("gestureend", onGestureEnd, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", onGestureStart);
      el.removeEventListener("gesturechange", onGestureChange);
      el.removeEventListener("gestureend", onGestureEnd);
    };
  }, [canvasEl, viewMode, cameraRef, setCamera, activePointerCountRef]);

  // 2. Unified keyboard shortcuts, Electron View-menu zoom, Spacebar hand-pan, and 60fps Arrow/WASD pan.
  useEffect(() => {
    const echo = createZoomEchoGuard();
    const heldPanKeys = new Set<string>();
    let shiftHeld = false;
    let panRaf = 0;
    let lastTs = 0;

    const stopKeyPan = () => {
      heldPanKeys.clear();
      if (panRaf) {
        window.cancelAnimationFrame(panRaf);
        panRaf = 0;
      }
      lastTs = 0;
    };

    const releaseSpacePan = () => {
      if (spacePanRef.current) {
        spacePanRef.current = false;
        setSpacePan(false);
      }
    };

    const tickKeyPan = (ts: number) => {
      if (heldPanKeys.size === 0 || optsRef.current.viewMode !== "graph") {
        panRaf = 0;
        lastTs = 0;
        return;
      }
      const dt = lastTs > 0 ? (ts - lastTs) / 1000 : 1 / 60;
      lastTs = ts;
      const { dx, dy } = panDeltaFromHeldKeys(heldPanKeys, dt, shiftHeld);
      if (dx !== 0 || dy !== 0) {
        setCamera((prev) => ({ ...prev, x: prev.x + dx, y: prev.y + dy, animate: false }));
      }
      panRaf = window.requestAnimationFrame(tickKeyPan);
    };

    const startKeyPan = () => {
      if (!panRaf) {
        lastTs = performance.now();
        panRaf = window.requestAnimationFrame(tickKeyPan);
      }
    };

    const applyZoomBy = (by: ZoomBy) => {
      const h = optsRef.current;
      if (by === 1) h.zoomBy(1.19);
      else if (by === -1) h.zoomBy(0.84);
      else h.resetZoom100();
    };

    const unregisterPaneZoom = registerPaneZoom((by) => {
      if (
        optsRef.current.viewMode !== "graph" ||
        !canvasRef.current ||
        document.activeElement?.closest?.("[data-terminal]") ||
        hasBlockingOverlay()
      ) {
        return false;
      }
      if (echo("menu", by)) return true;
      applyZoomBy(by);
      return true;
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
      shiftHeld = e.shiftKey;
      const h = optsRef.current;
      const target = e.target instanceof HTMLElement ? e.target : null;

      if (e.key === "Escape") {
        if (hasBlockingOverlay()) return;
        if (target?.closest(".ag-search, .ag-steer-input")) {
          e.preventDefault();
          target.blur();
          return;
        }
        if (h.shortcutsOpen) {
          e.preventDefault();
          setShortcutsOpen(false);
          return;
        }
        if (h.pinnedEdgeId) {
          e.preventDefault();
          setPinnedEdgeId(null);
          return;
        }
        if (h.selectedNodeId || h.focusedEdgeId) {
          e.preventDefault();
          setSelectedNodeId(null);
          setFocusedEdgeId(null);
        }
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        h.viewMode === "graph" &&
        canvasRef.current &&
        !target?.closest("[data-terminal]") &&
        !hasBlockingOverlay()
      ) {
        const modAction = classifyGraphShortcut(e);
        if (
          modAction &&
          (modAction.type === "zoom-in" || modAction.type === "zoom-out" || modAction.type === "zoom-100")
        ) {
          const inTextInput = Boolean(
            target &&
              (target.isContentEditable ||
                target.closest('input, textarea, select, [role="textbox"], [contenteditable="true"]')),
          );
          if (!inTextInput) {
            const by: ZoomBy = modAction.type === "zoom-in" ? 1 : modAction.type === "zoom-out" ? -1 : 0;
            e.preventDefault();
            e.stopPropagation();
            if (!echo("key", by)) applyZoomBy(by);
            return;
          }
        }
      }

      if (shortcutBlocked(e)) return;

      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const searchInput = pageRef.current?.querySelector<HTMLInputElement>(".ag-search input");
        if (searchInput) {
          e.preventDefault();
          searchInput.focus();
          searchInput.select();
        }
        return;
      }

      if (h.viewMode !== "graph") return;

      if (e.code === "Space" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (target?.closest(".ag-bar, .ag-inspector, .ag-zoom-hud, .ag-canvas-hud, .ag-shortcuts-pop")) {
          return;
        }
        e.preventDefault();
        if (!spacePanRef.current) {
          spacePanRef.current = true;
          setSpacePan(true);
        }
        return;
      }

      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        isPanKeyCode(e.code) &&
        !target?.closest(".ag-bar, .ag-inspector")
      ) {
        e.preventDefault();
        if (!heldPanKeys.has(e.code)) {
          heldPanKeys.add(e.code);
          const { dx, dy } = panDeltaFromHeldKeys(heldPanKeys, 1 / 24, e.shiftKey);
          if (dx !== 0 || dy !== 0) {
            setCamera((prev) => ({ ...prev, x: prev.x + dx, y: prev.y + dy, animate: false }));
          }
        }
        startKeyPan();
        return;
      }

      const action = classifyGraphShortcut(e);
      if (!action) return;

      if (action.type === "nudge-node") {
        if (!h.selectedNodeId) return;
        e.preventDefault();
        h.nudgeSelectedNode(action.dx, action.dy);
        return;
      }

      e.preventDefault();
      switch (action.type) {
        case "zoom-in":
          h.zoomBy(1.19);
          break;
        case "zoom-out":
          h.zoomBy(0.84);
          break;
        case "zoom-100":
          h.resetZoom100();
          break;
        case "fit-all":
          h.fitSmart(true);
          break;
        case "focus-selected":
          if (h.selectedNodeId) h.focusNode(h.selectedNodeId, true);
          else h.fitSmart(true);
          break;
        case "prev-cluster":
          h.cycleCluster(-1);
          break;
        case "next-cluster":
          h.cycleCluster(1);
          break;
        case "toggle-shortcuts":
          setShortcutsOpen((v) => !v);
          break;
        case "focus-search":
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      shiftHeld = e.shiftKey;
      if (e.code === "Space") releaseSpacePan();
      if (heldPanKeys.delete(e.code) && heldPanKeys.size === 0) stopKeyPan();
    };

    const onResetTransient = () => {
      stopKeyPan();
      releaseSpacePan();
    };

    const onVisibility = () => {
      if (document.hidden) onResetTransient();
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onResetTransient);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      unregisterPaneZoom();
      stopKeyPan();
      releaseSpacePan();
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onResetTransient);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [pageRef, canvasRef, spacePanRef, setSpacePan, setCamera, setSelectedNodeId, setPinnedEdgeId, setFocusedEdgeId, setShortcutsOpen]);

  return {
    handleCanvasPointerDown: pointerHandlers.handleCanvasPointerDown,
    handleCanvasPointerMove: pointerHandlers.handleCanvasPointerMove,
    handleCanvasPointerUp: pointerHandlers.handleCanvasPointerUp,
    handleCanvasDoubleClick: pointerHandlers.handleCanvasDoubleClick,
    handleHullPointerDown: pointerHandlers.handleHullPointerDown,
    handleHullPointerMove: pointerHandlers.handleHullPointerMove,
    handleHullPointerUp: pointerHandlers.handleHullPointerUp,
    handleNodePointerDown: pointerHandlers.handleNodePointerDown,
    handleNodePointerMove: pointerHandlers.handleNodePointerMove,
    handleNodePointerUp: pointerHandlers.handleNodePointerUp,
    isRecentTouchAction: pointerHandlers.isRecentTouchAction,
  };
}
