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
import { prefersReducedMotion } from "@/lib/motion-presence";
import {
  applyPinchToCamera,
  stepTouchInertia,
  TOUCH_DOUBLE_TAP_MS,
  TOUCH_DOUBLE_TAP_SLOP_PX,
  TOUCH_INERTIA_MIN_SPEED,
  TOUCH_TAP_SLOP_PX,
  zoomCameraAt,
  type CameraState,
} from "@/lib/agent-graph-nav";

export interface Point {
  x: number;
  y: number;
}

export interface HullRef {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  nodeIds: string[];
}

export interface UseAgentGraphPointersOptions {
  canvasRef: RefObject<HTMLDivElement | null>;
  cameraRef: MutableRefObject<CameraState>;
  setCamera: Dispatch<SetStateAction<CameraState>>;
  spacePanRef: MutableRefObject<boolean>;
  setIsPanning: Dispatch<SetStateAction<boolean>>;
  setDraggingNodeId: Dispatch<SetStateAction<string | null>>;
  setDraggingHullId: Dispatch<SetStateAction<string | null>>;
  manualOffsets: Record<string, Point>;
  setManualOffsets: Dispatch<SetStateAction<Record<string, Point>>>;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  setPinnedEdgeId: Dispatch<SetStateAction<string | null>>;
  setFocusedEdgeId: Dispatch<SetStateAction<string | null>>;
  setShortcutsOpen: Dispatch<SetStateAction<boolean>>;
  lastFocusedClusterRef: MutableRefObject<number>;
  computeSmartFitCamera(animate?: boolean): CameraState | null;
  fitBox(box: { x: number; y: number; w: number; h: number }, animate?: boolean): void;
  focusHullByIndex(hullIdx: number): void;
}

type TouchTapTarget =
  | { kind: "node"; nodeId: string }
  | { kind: "hull"; hullIdx: number }
  | { kind: "edge"; edgeId: string }
  | { kind: "canvas"; clientX: number; clientY: number };

/**
 * Owns pointer, touch, and drag interactions on the Agent Clusters canvas:
 * - Touch-first navigation: 1-finger pan anywhere (even over cards/hulls) with momentum glide,
 *   2-finger pinch+pan anywhere, crisp single-tap selection, and double-tap Fit/Zoom.
 * - Mouse/pen desktop navigation: background/Space/middle-click pan, node & cluster hull drag.
 */
export function useAgentGraphPointers(opts: UseAgentGraphPointersOptions) {
  const {
    canvasRef,
    cameraRef,
    setCamera,
    spacePanRef,
    setIsPanning,
    setDraggingNodeId,
    setDraggingHullId,
    manualOffsets,
    setManualOffsets,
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

  const panStateRef = useRef<{
    active: boolean;
    moved: boolean;
    isTouch: boolean;
    hadPinch: boolean;
    tapTarget: TouchTapTarget | null;
    pointers: Map<number, Point>;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    lastTs: number;
    vx: number;
    vy: number;
    camX: number;
    camY: number;
    pinchDist: number | null;
    pinchScale: number;
    pinchMid: Point | null;
  }>({
    active: false,
    moved: false,
    isTouch: false,
    hadPinch: false,
    tapTarget: null,
    pointers: new Map(),
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    lastTs: 0,
    vx: 0,
    vy: 0,
    camX: 0,
    camY: 0,
    pinchDist: null,
    pinchScale: 1,
    pinchMid: null,
  });

  const activePointerCountRef = useRef(0);
  const inertiaRafRef = useRef(0);
  const lastTouchTapRef = useRef<{ ts: number; x: number; y: number } | null>(null);
  const lastTouchActionTsRef = useRef(0);

  const stopInertia = () => {
    if (inertiaRafRef.current) {
      window.cancelAnimationFrame(inertiaRafRef.current);
      inertiaRafRef.current = 0;
    }
  };

  useEffect(() => stopInertia, []);

  const startInertia = (initVx: number, initVy: number) => {
    stopInertia();
    if (prefersReducedMotion()) return;
    let vx = Math.max(-2.6, Math.min(2.6, initVx));
    let vy = Math.max(-2.6, Math.min(2.6, initVy));
    if (Math.hypot(vx, vy) < TOUCH_INERTIA_MIN_SPEED * 2.5) return;
    let prevTs = 0;
    const tick = (ts: number) => {
      const dt = prevTs > 0 ? ts - prevTs : 16.667;
      prevTs = ts;
      if (dt <= 0) {
        inertiaRafRef.current = window.requestAnimationFrame(tick);
        return;
      }
      const step = stepTouchInertia(cameraRef.current, vx, vy, dt);
      vx = step.vx;
      vy = step.vy;
      if (step.camera !== cameraRef.current) setCamera(step.camera);
      if (step.active) inertiaRafRef.current = window.requestAnimationFrame(tick);
      else inertiaRafRef.current = 0;
    };
    inertiaRafRef.current = window.requestAnimationFrame(tick);
  };

  const toggleFitOrZoomAt = (clientX: number, clientY: number) => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const anim = !prefersReducedMotion();
    const fitCam = computeSmartFitCamera(true);
    const cur = cameraRef.current;
    const isAlreadyFitted =
      fitCam !== null &&
      Math.hypot(cur.x - fitCam.x, cur.y - fitCam.y) < 36 &&
      Math.abs(cur.scale - fitCam.scale) < 0.08;
    if (isAlreadyFitted) {
      setCamera((prev) => zoomCameraAt(prev, px, py, prev.scale * 1.5, anim));
    } else if (fitCam) {
      setCamera(fitCam);
    }
  };

  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    stopInertia();
    const isTouch = e.pointerType === "touch";
    const isMiddle = e.pointerType === "mouse" && e.button === 1;
    const isHandPan = spacePanRef.current || isMiddle;
    if (e.pointerType === "mouse" && e.button !== 0 && !isMiddle) return;
    const target = e.target as Element;
    if (target.closest(".ag-zoom-hud, .ag-canvas-hud, .ag-shortcuts-pop, .ag-comm-popover, input")) return;
    if (
      !isTouch &&
      !isHandPan &&
      target.closest(".ag-node, .ag-hull-head, .ag-edge-badge, .ag-edge-hit, button")
    ) {
      return;
    }
    if (isMiddle) e.preventDefault();
    const ps = panStateRef.current;
    ps.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    activePointerCountRef.current = ps.pointers.size;
    try { (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId); } catch {}

    if (ps.pointers.size === 1) {
      const nodeEl = isTouch ? target.closest<HTMLElement>("[data-node-id]") : null;
      const hullEl = isTouch && !nodeEl ? target.closest<HTMLElement>("[data-hull-idx]") : null;
      const edgeEl = isTouch && !nodeEl && !hullEl ? target.closest<HTMLElement>("[data-edge-id]") : null;
      ps.active = true;
      ps.moved = false;
      ps.isTouch = isTouch;
      ps.hadPinch = false;
      ps.tapTarget = !isTouch
        ? null
        : nodeEl?.dataset.nodeId
          ? { kind: "node", nodeId: nodeEl.dataset.nodeId }
          : hullEl?.dataset.hullIdx !== undefined
            ? { kind: "hull", hullIdx: Number(hullEl.dataset.hullIdx) }
            : edgeEl?.dataset.edgeId
              ? { kind: "edge", edgeId: edgeEl.dataset.edgeId }
              : { kind: "canvas", clientX: e.clientX, clientY: e.clientY };
      ps.startX = ps.lastX = e.clientX;
      ps.startY = ps.lastY = e.clientY;
      ps.lastTs = performance.now();
      ps.vx = 0;
      ps.vy = 0;
      ps.camX = cameraRef.current.x;
      ps.camY = cameraRef.current.y;
      ps.pinchDist = null;
      ps.pinchMid = null;
      setIsPanning(true);
    } else if (ps.pointers.size === 2) {
      ps.moved = true;
      ps.hadPinch = true;
      ps.tapTarget = null;
      ps.vx = 0;
      ps.vy = 0;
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
      setCamera(
        applyPinchToCamera(
          ps.camX,
          ps.camY,
          ps.pinchScale,
          ps.pinchMid.x - rect.left,
          ps.pinchMid.y - rect.top,
          ps.pinchDist,
          (p1.x + p2.x) / 2 - rect.left,
          (p1.y + p2.y) / 2 - rect.top,
          dist,
        ),
      );
      return;
    }

    if (ps.active && ps.pointers.size === 1) {
      const dx = e.clientX - ps.startX;
      const dy = e.clientY - ps.startY;
      const slop = ps.isTouch ? TOUCH_TAP_SLOP_PX : 4;
      if (!ps.moved && Math.hypot(dx, dy) >= slop) ps.moved = true;
      if (ps.isTouch) {
        const nowTs = performance.now();
        const dt = nowTs - ps.lastTs;
        if (dt > 0) {
          const ivx = (e.clientX - ps.lastX) / dt;
          const ivy = (e.clientY - ps.lastY) / dt;
          ps.vx = ps.vx * 0.45 + ivx * 0.55;
          ps.vy = ps.vy * 0.45 + ivy * 0.55;
        }
        ps.lastX = e.clientX;
        ps.lastY = e.clientY;
        ps.lastTs = nowTs;
      }
      if (ps.moved) {
        setCamera((prev) => ({ ...prev, x: ps.camX + dx, y: ps.camY + dy, animate: false }));
      }
    }
  };

  const handleCanvasPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const ps = panStateRef.current;
    if (!ps.pointers.delete(e.pointerId)) return;
    const cancelled = e.type === "pointercancel";
    activePointerCountRef.current = ps.pointers.size;
    const wasTap = ps.active && !ps.moved;
    const wasTouch = ps.isTouch;
    const tapTarget = ps.tapTarget;
    const hadPinch = ps.hadPinch;
    const vx = ps.vx;
    const vy = ps.vy;
    const sinceMove = performance.now() - ps.lastTs;

    if (ps.pointers.size === 2) {
      const [p1, p2] = [...ps.pointers.values()];
      ps.moved = true;
      ps.hadPinch = true;
      ps.tapTarget = null;
      ps.pinchDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      ps.pinchScale = cameraRef.current.scale;
      ps.pinchMid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      ps.camX = cameraRef.current.x;
      ps.camY = cameraRef.current.y;
    } else if (ps.pointers.size === 1) {
      const [remaining] = ps.pointers.values();
      ps.active = true;
      ps.moved = true;
      ps.tapTarget = null;
      ps.pinchDist = null;
      ps.pinchMid = null;
      ps.startX = ps.lastX = remaining.x;
      ps.startY = ps.lastY = remaining.y;
      ps.lastTs = performance.now();
      ps.vx = 0;
      ps.vy = 0;
      ps.camX = cameraRef.current.x;
      ps.camY = cameraRef.current.y;
    } else if (ps.pointers.size === 0) {
      ps.active = false;
      ps.moved = false;
      ps.isTouch = false;
      ps.hadPinch = false;
      ps.tapTarget = null;
      ps.pinchDist = null;
      ps.pinchMid = null;
      setIsPanning(false);

      if (!cancelled && wasTap) {
        if (wasTouch && tapTarget) {
          lastTouchActionTsRef.current = performance.now();
          if (tapTarget.kind === "node") {
            setFocusedEdgeId(null);
            setPinnedEdgeId(null);
            setSelectedNodeId((prev) => (prev === tapTarget.nodeId ? null : tapTarget.nodeId));
          } else if (tapTarget.kind === "hull") {
            if (Number.isFinite(tapTarget.hullIdx)) optsRef.current.focusHullByIndex(tapTarget.hullIdx);
          } else if (tapTarget.kind === "edge") {
            setFocusedEdgeId(null);
            setPinnedEdgeId((prev) => (prev === tapTarget.edgeId ? null : tapTarget.edgeId));
          } else {
            const nowTs = performance.now();
            const prevTap = lastTouchTapRef.current;
            if (
              prevTap &&
              nowTs - prevTap.ts <= TOUCH_DOUBLE_TAP_MS &&
              Math.hypot(tapTarget.clientX - prevTap.x, tapTarget.clientY - prevTap.y) <= TOUCH_DOUBLE_TAP_SLOP_PX
            ) {
              lastTouchTapRef.current = null;
              toggleFitOrZoomAt(tapTarget.clientX, tapTarget.clientY);
            } else {
              lastTouchTapRef.current = { ts: nowTs, x: tapTarget.clientX, y: tapTarget.clientY };
              setPinnedEdgeId(null);
              setFocusedEdgeId(null);
              setShortcutsOpen(false);
            }
          }
        } else {
          setPinnedEdgeId(null);
          setFocusedEdgeId(null);
          setShortcutsOpen(false);
        }
      } else if (!cancelled && wasTouch && !hadPinch && sinceMove <= 80) {
        lastTouchActionTsRef.current = performance.now();
        startInertia(vx, vy);
      }
    }
  };

  const handleCanvasDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (spacePanRef.current || isRecentTouchAction()) return;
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
    if (e.altKey) {
      setCamera((prev) => zoomCameraAt(prev, px, py, prev.scale / 1.5, !prefersReducedMotion()));
      return;
    }
    toggleFitOrZoomAt(e.clientX, e.clientY);
  };

  // Cluster hull header drag (desktop mouse/pen) + single click (focuses cluster).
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
    if (e.pointerType === "touch" || spacePanRef.current || (e.pointerType === "mouse" && e.button === 1)) return;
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
    if (e.type !== "pointercancel" && !wasMoved) {
      lastFocusedClusterRef.current = hullIdx;
      fitBox(hull, true);
    }
  };

  // Individual node drag (desktop mouse/pen) + click selection.
  const nodeDragRef = useRef<{
    id: string;
    pointerId: number;
    startX: number;
    startY: number;
    baseOff: Point;
    moved: boolean;
  } | null>(null);

  const handleNodePointerDown = (nodeId: string, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === "touch" || spacePanRef.current || (e.pointerType === "mouse" && e.button === 1)) return;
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
    if (e.type !== "pointercancel" && !wasMoved) {
      setFocusedEdgeId(null);
      setPinnedEdgeId(null);
      setSelectedNodeId((prev) => (prev === nodeId ? null : nodeId));
    }
  };

  const isRecentTouchAction = () => performance.now() - lastTouchActionTsRef.current < 450;

  return {
    activePointerCountRef,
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
    isRecentTouchAction,
  };
}
