import {
  useEffect,
  useRef,
  type Dispatch,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type SetStateAction,
} from "react";
import { createZoomEchoGuard, registerPaneZoom, type ZoomBy } from "@/lib/pane-zoom";
import { shortcutBlocked } from "@/lib/shortcut-blocked";
import { prefersReducedMotion } from "@/lib/motion-presence";
import {
  applyWheelToCamera,
  classifyGraphShortcut,
  GRAPH_MAX_SCALE,
  GRAPH_MIN_SCALE,
  isPanKeyCode,
  panDeltaFromHeldKeys,
  zoomCameraAt,
  type CameraState,
} from "@/lib/agent-graph-nav";

interface Point {
  x: number;
  y: number;
}

interface HullRef {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  nodeIds: string[];
}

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
  cycleCluster(dir: -1 | 1): void;
  nudgeSelectedNode(dx: number, dy: number): void;
}

const MODAL_OVERLAY_SELECTOR =
  "[role=dialog]:not(.ag-comm-popover), [role=alertdialog], [role=menu], [role=listbox], dialog[open]";

function hasBlockingOverlay(): boolean {
  return Boolean(document.querySelector(MODAL_OVERLAY_SELECTOR));
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Owns all Agent Clusters canvas input handling:
 * - MacBook trackpad two-finger pan + pinch-to-zoom (`ctrl+wheel` & Safari `gesture*`)
 * - Mouse wheel pan (`Shift+wheel` horizontal), `Cmd/Ctrl+wheel` zoom, middle-click & Spacebar hand pan
 * - Double-click empty canvas Fit / Zoom, cluster hull header drag, node drag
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
    setIsPanning,
    setDraggingNodeId,
    setDraggingHullId,
    manualOffsets,
    setManualOffsets,
    viewMode,
    setSelectedNodeId,
    setPinnedEdgeId,
    setFocusedEdgeId,
    setShortcutsOpen,
    lastFocusedClusterRef,
    computeSmartFitCamera,
    fitBox,
  } = opts;

  const optsRef = useRef(opts);
  optsRef.current = opts;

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
      gestureStartScale = cameraRef.current.scale;
    };
    const onGestureChange = (ev: Event) => {
      ev.preventDefault();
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
  }, [canvasEl, viewMode, cameraRef, setCamera]);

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

      // Escape: yield to open Radix selects/menus/modals; blur search/steer inputs; else dismiss graph UI.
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

      // Cmd/Ctrl + +, -, 0 zooms the Cluster Graph canvas (yielding to terminals, text inputs, and modals).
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

  // 3. Pointer panning (background drag, Space+drag, middle-click drag, 2-finger touch pinch/pan).
  const panStateRef = useRef<{
    active: boolean;
    moved: boolean;
    pointers: Map<number, Point>;
    startX: number;
    startY: number;
    camX: number;
    camY: number;
    pinchDist: number | null;
    pinchScale: number;
    pinchMid: Point | null;
  }>({
    active: false,
    moved: false,
    pointers: new Map(),
    startX: 0,
    startY: 0,
    camX: 0,
    camY: 0,
    pinchDist: null,
    pinchScale: 1,
    pinchMid: null,
  });

  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const isMiddle = e.pointerType === "mouse" && e.button === 1;
    const isHandPan = spacePanRef.current || isMiddle;
    if (e.pointerType === "mouse" && e.button !== 0 && !isMiddle) return;
    const target = e.target as Element;
    if (target.closest(".ag-zoom-hud, .ag-canvas-hud, .ag-shortcuts-pop, input")) return;
    if (
      !isHandPan &&
      target.closest(".ag-node, .ag-hull-head, .ag-edge-badge, .ag-edge-hit, .ag-comm-popover, button")
    ) {
      return;
    }
    if (isMiddle) e.preventDefault();
    const ps = panStateRef.current;
    ps.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);

    if (ps.pointers.size === 1) {
      ps.active = true;
      ps.moved = false;
      ps.startX = e.clientX;
      ps.startY = e.clientY;
      ps.camX = cameraRef.current.x;
      ps.camY = cameraRef.current.y;
      ps.pinchDist = null;
      setIsPanning(true);
    } else if (ps.pointers.size === 2) {
      ps.moved = true;
      const [p1, p2] = [...ps.pointers.values()];
      ps.pinchDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      ps.pinchScale = cameraRef.current.scale;
      ps.pinchMid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      ps.camX = cameraRef.current.x;
      ps.camY = cameraRef.current.y;
    }
  };

  const handleCanvasPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const ps = panStateRef.current;
    if (!ps.pointers.has(e.pointerId)) return;
    ps.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (ps.pointers.size === 2 && ps.pinchDist && ps.pinchMid && canvasRef.current) {
      const [p1, p2] = [...ps.pointers.values()];
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const rect = canvasRef.current.getBoundingClientRect();
      const midX = (p1.x + p2.x) / 2 - rect.left;
      const midY = (p1.y + p2.y) / 2 - rect.top;
      const startMidX = ps.pinchMid.x - rect.left;
      const startMidY = ps.pinchMid.y - rect.top;
      const nextScale = clamp(ps.pinchScale * (dist / Math.max(10, ps.pinchDist)), GRAPH_MIN_SCALE, GRAPH_MAX_SCALE);
      const ratio = nextScale / ps.pinchScale;
      setCamera({
        x: midX - (startMidX - ps.camX) * ratio,
        y: midY - (startMidY - ps.camY) * ratio,
        scale: nextScale,
        animate: false,
      });
      return;
    }

    if (ps.active && ps.pointers.size === 1) {
      const dx = e.clientX - ps.startX;
      const dy = e.clientY - ps.startY;
      if (!ps.moved && Math.hypot(dx, dy) >= 4) ps.moved = true;
      setCamera((prev) => ({ ...prev, x: ps.camX + dx, y: ps.camY + dy, animate: false }));
    }
  };

  const handleCanvasPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const ps = panStateRef.current;
    if (!ps.pointers.delete(e.pointerId)) return;
    const wasTap = ps.active && !ps.moved;
    if (ps.pointers.size === 2) {
      const [p1, p2] = [...ps.pointers.values()];
      ps.moved = true;
      ps.pinchDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      ps.pinchScale = cameraRef.current.scale;
      ps.pinchMid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      ps.camX = cameraRef.current.x;
      ps.camY = cameraRef.current.y;
    } else if (ps.pointers.size === 1) {
      const [remaining] = ps.pointers.values();
      ps.active = true;
      ps.moved = true;
      ps.pinchDist = null;
      ps.pinchMid = null;
      ps.startX = remaining.x;
      ps.startY = remaining.y;
      ps.camX = cameraRef.current.x;
      ps.camY = cameraRef.current.y;
    } else if (ps.pointers.size === 0) {
      ps.active = false;
      ps.moved = false;
      ps.pinchDist = null;
      ps.pinchMid = null;
      setIsPanning(false);
      if (wasTap) {
        setPinnedEdgeId(null);
        setFocusedEdgeId(null);
        setShortcutsOpen(false);
      }
    }
  };

  const handleCanvasDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (spacePanRef.current) return;
    if (
      (e.target as Element).closest(
        ".ag-node, .ag-hull-head, .ag-zoom-hud, .ag-canvas-hud, .ag-edge-badge, .ag-edge-hit, .ag-comm-popover, .ag-shortcuts-pop, button, input",
      )
    ) {
      return;
    }
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const anim = !prefersReducedMotion();

    if (e.altKey) {
      setCamera((prev) => zoomCameraAt(prev, px, py, prev.scale / 1.5, anim));
      return;
    }

    const fitCam = computeSmartFitCamera(true);
    const cur = cameraRef.current;
    const isAlreadyFitted =
      fitCam !== null &&
      Math.hypot(cur.x - fitCam.x, cur.y - fitCam.y) < 32 &&
      Math.abs(cur.scale - fitCam.scale) < 0.06;

    if (isAlreadyFitted) {
      setCamera((prev) => zoomCameraAt(prev, px, py, prev.scale * 1.5, anim));
    } else if (fitCam) {
      setCamera(fitCam);
    }
  };

  // 4. Cluster hull header drag (moves whole cluster) + single click (focuses cluster).
  const hullDragRef = useRef<{
    hullId: string;
    hullIdx: number;
    hull: HullRef;
    pointerId: number;
    startX: number;
    startY: number;
    baseOffsets: Record<string, Point>;
    moved: boolean;
  } | null>(null);

  const handleHullPointerDown = (
    hull: HullRef,
    hullIdx: number,
    e: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (spacePanRef.current || (e.pointerType === "mouse" && e.button === 1)) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.stopPropagation();
    const baseOffsets: Record<string, Point> = {};
    for (const id of hull.nodeIds) {
      baseOffsets[id] = manualOffsets[id] ?? { x: 0, y: 0 };
    }
    hullDragRef.current = {
      hullId: hull.id,
      hullIdx,
      hull,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      baseOffsets,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleHullPointerMove = (hullId: string, e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = hullDragRef.current;
    if (!drag || drag.hullId !== hullId || drag.pointerId !== e.pointerId) return;
    const rawDx = e.clientX - drag.startX;
    const rawDy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(rawDx, rawDy) < 6) return;
    if (!drag.moved) {
      drag.moved = true;
      setDraggingHullId(hullId);
    }
    const sc = cameraRef.current.scale;
    const wx = rawDx / sc;
    const wy = rawDy / sc;
    setManualOffsets((prev) => {
      const next = { ...prev };
      for (const id of drag.hull.nodeIds) {
        const base = drag.baseOffsets[id] ?? { x: 0, y: 0 };
        next[id] = { x: base.x + wx, y: base.y + wy };
      }
      return next;
    });
  };

  const handleHullPointerUp = (hullId: string, e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = hullDragRef.current;
    if (!drag || drag.hullId !== hullId || drag.pointerId !== e.pointerId) return;
    const wasMoved = drag.moved;
    const { hull, hullIdx } = drag;
    hullDragRef.current = null;
    setDraggingHullId(null);
    if (!wasMoved) {
      lastFocusedClusterRef.current = hullIdx;
      fitBox(hull, true);
    }
  };

  // 5. Individual node drag + click selection.
  const nodeDragRef = useRef<{
    id: string;
    pointerId: number;
    startX: number;
    startY: number;
    baseOff: Point;
    moved: boolean;
  } | null>(null);

  const handleNodePointerDown = (nodeId: string, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (spacePanRef.current || (e.pointerType === "mouse" && e.button === 1)) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.stopPropagation();
    const baseOff = manualOffsets[nodeId] ?? { x: 0, y: 0 };
    nodeDragRef.current = {
      id: nodeId,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      baseOff,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleNodePointerMove = (nodeId: string, e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = nodeDragRef.current;
    if (!drag || drag.id !== nodeId || drag.pointerId !== e.pointerId) return;
    const rawDx = e.clientX - drag.startX;
    const rawDy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(rawDx, rawDy) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      setDraggingNodeId(nodeId);
    }
    const sc = cameraRef.current.scale;
    setManualOffsets((prev) => ({
      ...prev,
      [nodeId]: { x: drag.baseOff.x + rawDx / sc, y: drag.baseOff.y + rawDy / sc },
    }));
  };

  const handleNodePointerUp = (nodeId: string, e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = nodeDragRef.current;
    if (!drag || drag.id !== nodeId || drag.pointerId !== e.pointerId) return;
    const wasMoved = drag.moved;
    nodeDragRef.current = null;
    setDraggingNodeId(null);
    if (!wasMoved) {
      setFocusedEdgeId(null);
      setPinnedEdgeId(null);
      setSelectedNodeId((prev) => (prev === nodeId ? null : nodeId));
    }
  };

  return {
    handleCanvasPointerDown,
    handleCanvasPointerMove,
    handleCanvasPointerUp,
    handleCanvasDoubleClick,
    handleHullPointerDown,
    handleHullPointerMove,
    handleHullPointerUp,
    handleNodePointerDown,
    handleNodePointerMove,
    handleNodePointerUp,
  };
}
