// Circular radial right-click menu with SVG sector geometry, GPU-rotated directional hub tick,
// infinite-radius marking-menu flick gesture, submenu stack + pagination, and full keyboard support.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import "./radial-menu.css";

export type RadialIconComponent = ComponentType<{ className?: string; strokeWidth?: number }>;

export interface RadialMenuItem {
  id: string;
  label: string;
  shortLabel: string;
  icon: RadialIconComponent;
  hint?: string;
  group?: string;
  disabled?: boolean;
  danger?: boolean;
  onSelect?: () => void;
  children?: RadialMenuItem[];
}

export interface RadialMenuProps {
  open: boolean;
  sessionId: number;
  x: number;
  y: number;
  contextLabel: string;
  items: RadialMenuItem[];
  initialRightHeld?: boolean;
  openedAt?: number;
  initialPointer?: { x: number; y: number } | null;
  onClose(): void;
}

interface StackEntry {
  title: string;
  items: RadialMenuItem[];
  parentPage: number;
  parentActiveIndex: number | null;
}

interface Placement {
  cx: number;
  cy: number;
  scale: number;
  wasClamped: boolean;
}

const DIAMETER = 236;
const CENTER = 118;
const R_OUT = 118;
const R_IN = 42;
const R_RIM = 115.5;
const VIEWPORT_MARGIN = 10;
const CLICK_OVERSHOOT = 18;
const CLAMP_UNLOCK_PX = 8;
const CLAMP_COMMIT_PX = 22;
const PAGE_SIZE = 7;
const PAGER_ID = "__etude_radial_pager__";

function polar(r: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [CENTER + r * Math.cos(rad), CENTER + r * Math.sin(rad)];
}

function fmt(n: number): string {
  return Number(n.toFixed(3)).toString();
}

function wedgePath(index: number, count: number): string {
  if (count <= 1) {
    return [
      `M ${CENTER} ${CENTER - R_OUT}`,
      `A ${R_OUT} ${R_OUT} 0 1 1 ${CENTER} ${CENTER + R_OUT}`,
      `A ${R_OUT} ${R_OUT} 0 1 1 ${CENTER} ${CENTER - R_OUT}`,
      `M ${CENTER} ${CENTER - R_IN}`,
      `A ${R_IN} ${R_IN} 0 1 0 ${CENTER} ${CENTER + R_IN}`,
      `A ${R_IN} ${R_IN} 0 1 0 ${CENTER} ${CENTER - R_IN}`,
      "Z",
    ].join(" ");
  }
  const step = 360 / count;
  const startDeg = -90 + index * step - step / 2;
  const endDeg = startDeg + step;
  const largeArc = step > 180 ? 1 : 0;
  const [ox1, oy1] = polar(R_OUT, startDeg);
  const [ox2, oy2] = polar(R_OUT, endDeg);
  const [ix2, iy2] = polar(R_IN, endDeg);
  const [ix1, iy1] = polar(R_IN, startDeg);
  return `M ${fmt(ox1)} ${fmt(oy1)} A ${R_OUT} ${R_OUT} 0 ${largeArc} 1 ${fmt(ox2)} ${fmt(oy2)} L ${fmt(ix2)} ${fmt(iy2)} A ${R_IN} ${R_IN} 0 ${largeArc} 0 ${fmt(ix1)} ${fmt(iy1)} Z`;
}

function rimArcPath(index: number, count: number): string {
  if (count <= 1) {
    return `M ${CENTER} ${fmt(CENTER - R_RIM)} A ${R_RIM} ${R_RIM} 0 1 1 ${CENTER} ${fmt(CENTER + R_RIM)} A ${R_RIM} ${R_RIM} 0 1 1 ${CENTER} ${fmt(CENTER - R_RIM)}`;
  }
  const step = 360 / count;
  const inset = count <= 2 ? 8 : 5;
  const a1 = -90 + index * step - step / 2 + inset;
  const a2 = -90 + index * step + step / 2 - inset;
  const largeArc = a2 - a1 > 180 ? 1 : 0;
  const [x1, y1] = polar(R_RIM, a1);
  const [x2, y2] = polar(R_RIM, a2);
  return `M ${fmt(x1)} ${fmt(y1)} A ${R_RIM} ${R_RIM} 0 ${largeArc} 1 ${fmt(x2)} ${fmt(y2)}`;
}

function angleToCompassDeg(dx: number, dy: number): number {
  return ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
}

function angleToIndex(dx: number, dy: number, count: number): number | null {
  if (count <= 0) return null;
  const deg = angleToCompassDeg(dx, dy);
  const step = 360 / count;
  return Math.floor(((deg + step / 2) % 360) / step) % count;
}

function computePlacement(rawX: number, rawY: number): Placement {
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = document.documentElement.clientHeight || window.innerHeight;
  const scale = Math.max(0.55, Math.min(1, (vw - VIEWPORT_MARGIN * 2) / DIAMETER, (vh - VIEWPORT_MARGIN * 2) / DIAMETER));
  const r = R_OUT * scale;
  const minX = r + VIEWPORT_MARGIN;
  const maxX = Math.max(minX, vw - r - VIEWPORT_MARGIN);
  const minY = r + VIEWPORT_MARGIN;
  const maxY = Math.max(minY, vh - r - VIEWPORT_MARGIN);
  const cx = Math.min(maxX, Math.max(minX, rawX));
  const cy = Math.min(maxY, Math.max(minY, rawY));
  const wasClamped = Math.hypot(cx - rawX, cy - rawY) > 4;
  return { cx, cy, scale, wasClamped };
}

function paginateItems(items: RadialMenuItem[], page: number): { slices: RadialMenuItem[]; totalPages: number; safePage: number } {
  if (items.length <= 8) return { slices: items, totalPages: 1, safePage: 0 };
  const totalPages = Math.ceil(items.length / PAGE_SIZE);
  const safePage = ((page % totalPages) + totalPages) % totalPages;
  const chunk = items.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const pager: RadialMenuItem = {
    id: PAGER_ID,
    label: "More items",
    shortLabel: "More ›",
    icon: ChevronRight,
    hint: `${safePage + 1} / ${totalPages}`,
  };
  const southIndex = Math.floor((chunk.length + 1) / 2);
  const slices = [...chunk.slice(0, southIndex), pager, ...chunk.slice(southIndex)];
  return { slices, totalPages, safePage };
}

function suppressNextClick() {
  const kill = (ce: MouseEvent) => {
    ce.preventDefault();
    ce.stopPropagation();
  };
  window.addEventListener("click", kill, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", kill, { capture: true }), 350);
}

export function RadialMenu({
  open,
  sessionId,
  x,
  y,
  contextLabel,
  items,
  initialRightHeld = false,
  openedAt,
  initialPointer = null,
  onClose,
}: RadialMenuProps) {
  const presence = usePresence(open, EXIT_MS.pop);
  const shown = useRetainedValue(
    open ? { sessionId, x, y, contextLabel, items, initialRightHeld, openedAt: openedAt ?? performance.now(), initialPointer } : null,
    presence.mounted,
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const ptrRef = useRef<HTMLDivElement>(null);
  const hubBackRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [stack, setStack] = useState<StackEntry[]>([]);
  const [page, setPage] = useState(0);
  const [subAnimGen, setSubAnimGen] = useState(0);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [inputMode, setInputMode] = useState<"pointer" | "keyboard">("pointer");
  const [placement, setPlacement] = useState<Placement>(() => computePlacement(x, y));

  const rightHeldRef = useRef(initialRightHeld);
  const hadDraggedOutRef = useRef(false);
  const targetingUnlockedRef = useRef(true);
  const activeIndexRef = useRef<number | null>(null);
  const inputModeRef = useRef<"pointer" | "keyboard">("pointer");
  const ptrRafRef = useRef<number | null>(null);
  const pendingDegRef = useRef<number | null>(null);
  const wheelCooldownRef = useRef(0);
  activeIndexRef.current = activeIndex;
  inputModeRef.current = inputMode;

  const updateInputMode = useCallback((mode: "pointer" | "keyboard") => {
    if (inputModeRef.current === mode) return;
    inputModeRef.current = mode;
    setInputMode(mode);
  }, []);

  const currentItems = stack.length > 0 ? stack[stack.length - 1].items : (shown?.items ?? []);
  const { slices, totalPages, safePage } = useMemo(() => paginateItems(currentItems, page), [currentItems, page]);
  const count = slices.length;
  const dense = count >= 7;
  const rContent = dense ? 83 : 80;
  const geometry = useMemo(() => {
    const step = 360 / Math.max(1, count);
    const wedges = Array.from({ length: count }, (_, i) => wedgePath(i, count));
    const dividers =
      count >= 2
        ? Array.from({ length: count }, (_, i) => {
            const bDeg = -90 + (i - 0.5) * step;
            const [x1, y1] = polar(R_IN, bDeg);
            const [x2, y2] = polar(R_OUT, bDeg);
            return { x1: fmt(x1), y1: fmt(y1), x2: fmt(x2), y2: fmt(y2) };
          })
        : [];
    const sliceCenters = Array.from({ length: count }, (_, i) => {
      const centerDeg = -90 + i * step;
      const [sx, sy] = polar(rContent, centerDeg);
      return { left: sx, top: sy };
    });
    const rimArcs = Array.from({ length: count }, (_, i) => rimArcPath(i, count));
    return { wedges, dividers, sliceCenters, rimArcs };
  }, [count, rContent]);

  const slicesRef = useRef(slices);
  slicesRef.current = slices;
  const totalPagesRef = useRef(totalPages);
  totalPagesRef.current = totalPages;
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const placementRef = useRef(placement);
  placementRef.current = placement;
  const shownRef = useRef(shown);
  shownRef.current = shown;

  const cancelPointerDegRaf = useCallback(() => {
    if (ptrRafRef.current !== null) {
      cancelAnimationFrame(ptrRafRef.current);
      ptrRafRef.current = null;
    }
    pendingDegRef.current = null;
  }, []);

  const setPointerDeg = useCallback((deg: number) => {
    cancelPointerDegRaf();
    ptrRef.current?.style.setProperty("--radial-ptr-deg", `${deg.toFixed(2)}deg`);
  }, [cancelPointerDegRaf]);

  const schedulePointerDeg = useCallback((deg: number) => {
    pendingDegRef.current = deg;
    if (ptrRafRef.current !== null) return;
    ptrRafRef.current = requestAnimationFrame(() => {
      ptrRafRef.current = null;
      const next = pendingDegRef.current;
      pendingDegRef.current = null;
      if (next !== null) {
        ptrRef.current?.style.setProperty("--radial-ptr-deg", `${next.toFixed(2)}deg`);
      }
    });
  }, []);

  const dismiss = useCallback(
    (restoreFocus: boolean) => {
      onClose();
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (restoreFocus && prev && prev.isConnected) {
        queueMicrotask(() => prev.focus({ preventScroll: true }));
      }
    },
    [onClose],
  );

  const pushSubmenu = useCallback(
    (item: RadialMenuItem, fromKeyboard: boolean) => {
      if (!item.children || item.children.length === 0) return;
      setStack((prev) => [
        ...prev,
        {
          title: item.shortLabel || item.label,
          items: item.children!,
          parentPage: safePage,
          parentActiveIndex: activeIndexRef.current,
        },
      ]);
      setPage(0);
      setSubAnimGen((g) => g + 1);
      setActiveIndex(fromKeyboard ? 0 : null);
      if (fromKeyboard) setPointerDeg(0);
    },
    [safePage, setPointerDeg],
  );

  const popSubmenu = useCallback(
    (fromKeyboard: boolean) => {
      const prev = stackRef.current;
      if (prev.length === 0) return;
      const popped = prev[prev.length - 1];
      const nextStack = prev.slice(0, -1);
      stackRef.current = nextStack;
      setStack(nextStack);
      setPage(popped.parentPage);
      setSubAnimGen((g) => g + 1);
      const nextIdx = fromKeyboard ? (popped.parentActiveIndex ?? 0) : null;
      setActiveIndex(nextIdx);
      if (fromKeyboard && nextIdx !== null) {
        const parentItems = nextStack.length > 0 ? nextStack[nextStack.length - 1].items : (shownRef.current?.items ?? []);
        const parentSlices = paginateItems(parentItems, popped.parentPage).slices;
        if (parentSlices.length > 0) setPointerDeg((nextIdx * (360 / parentSlices.length)) % 360);
      }
    },
    [setPointerDeg],
  );

  const activateSlice = useCallback(
    (item: RadialMenuItem | undefined, fromKeyboard: boolean) => {
      if (!item || item.disabled) return;
      if (item.id === PAGER_ID) {
        setPage((p) => (p + 1) % Math.max(1, totalPagesRef.current));
        setSubAnimGen((g) => g + 1);
        setActiveIndex(fromKeyboard ? 0 : null);
        if (fromKeyboard) setPointerDeg(0);
        return;
      }
      if (item.children && item.children.length > 0) {
        pushSubmenu(item, fromKeyboard);
        return;
      }
      previousFocusRef.current = null;
      onClose();
      item.onSelect?.();
    },
    [onClose, pushSubmenu, setPointerDeg],
  );

  // Capture previous focus and reset state whenever a new radial menu session opens.
  useLayoutEffect(() => {
    if (!open) {
      previousFocusRef.current = null;
      return;
    }
    const cur = shownRef.current;
    if (!cur) return;
    if (!previousFocusRef.current) {
      const ae = document.activeElement;
      previousFocusRef.current = ae instanceof HTMLElement && !rootRef.current?.contains(ae) ? ae : null;
    }
    const nextPlacement = computePlacement(cur.x, cur.y);
    setPlacement(nextPlacement);
    placementRef.current = nextPlacement;
    stackRef.current = [];
    setStack([]);
    setPage(0);
    setSubAnimGen(0);
    updateInputMode("pointer");
    rightHeldRef.current = cur.initialRightHeld;
    hadDraggedOutRef.current = false;

    let initialIdx: number | null = null;
    let unlocked = !nextPlacement.wasClamped;
    if (cur.initialPointer) {
      const moveFromRaw = Math.hypot(cur.initialPointer.x - cur.x, cur.initialPointer.y - cur.y);
      if (moveFromRaw >= CLAMP_UNLOCK_PX) unlocked = true;
      if (unlocked) {
        const dx = (cur.initialPointer.x - nextPlacement.cx) / nextPlacement.scale;
        const dy = (cur.initialPointer.y - nextPlacement.cy) / nextPlacement.scale;
        const r = Math.hypot(dx, dy);
        if (r >= R_IN) {
          hadDraggedOutRef.current = true;
          const deg = angleToCompassDeg(dx, dy);
          setPointerDeg(deg);
          const rootPaginated = paginateItems(cur.items, 0);
          initialIdx = angleToIndex(dx, dy, rootPaginated.slices.length);
        }
      }
    }
    targetingUnlockedRef.current = unlocked;
    setActiveIndex(initialIdx);
    activeIndexRef.current = initialIdx;

    rootRef.current?.focus({ preventScroll: true });
  }, [open, sessionId, setPointerDeg, updateInputMode]);

  // Global pointer, wheel, keyboard, and dismiss listeners while open.
  useEffect(() => {
    if (!open) return;

    const handlePointerMove = (e: PointerEvent) => {
      const cur = shownRef.current;
      const pl = placementRef.current;
      if (!cur) return;

      if (!targetingUnlockedRef.current) {
        if (Math.hypot(e.clientX - cur.x, e.clientY - cur.y) < CLAMP_UNLOCK_PX) return;
        targetingUnlockedRef.current = true;
      }

      const dx = (e.clientX - pl.cx) / pl.scale;
      const dy = (e.clientY - pl.cy) / pl.scale;
      const r = Math.hypot(dx, dy);
      const maxR = rightHeldRef.current ? Number.POSITIVE_INFINITY : R_OUT + CLICK_OVERSHOOT;

      updateInputMode("pointer");
      if (r >= R_IN && r <= maxR) {
        if (rightHeldRef.current) hadDraggedOutRef.current = true;
        const deg = angleToCompassDeg(dx, dy);
        schedulePointerDeg(deg);
        const nextIdx = angleToIndex(dx, dy, slicesRef.current.length);
        if (nextIdx !== activeIndexRef.current) {
          activeIndexRef.current = nextIdx;
          setActiveIndex(nextIdx);
        }
      } else if (activeIndexRef.current !== null) {
        activeIndexRef.current = null;
        setActiveIndex(null);
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (e.button !== 2 || !rightHeldRef.current) return;
      const cur = shownRef.current;
      const pl = placementRef.current;
      rightHeldRef.current = false;
      if (!cur) return;

      const dragDist = Math.hypot(e.clientX - cur.x, e.clientY - cur.y);
      const dx = (e.clientX - pl.cx) / pl.scale;
      const dy = (e.clientY - pl.cy) / pl.scale;
      const r = Math.hypot(dx, dy);

      // Never dismiss on a normal/slow right-click release if the pointer never dragged out of the dead-zone.
      if (!hadDraggedOutRef.current && r < R_IN) {
        return;
      }
      if (pl.wasClamped && dragDist < CLAMP_COMMIT_PX) {
        return;
      }

      // User intentionally dragged out to a slice and returned to the center hub to cancel.
      if (r < R_IN) {
        dismiss(true);
        return;
      }

      const idx = angleToIndex(dx, dy, slicesRef.current.length);
      const target = idx !== null ? slicesRef.current[idx] : undefined;
      // Keep the menu open if released over a disabled slice so the user can choose another action.
      if (!target || target.disabled) {
        return;
      }
      activateSlice(target, false);
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button === 2) {
        if (rootRef.current?.contains(e.target as Node)) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      if (e.button !== 0) {
        dismiss(false);
        return;
      }
      if (rightHeldRef.current) return;

      // Let the submenu hub back button handle its own click natively.
      if (hubBackRef.current?.contains(e.target as Node)) return;

      const pl = placementRef.current;
      const dx = (e.clientX - pl.cx) / pl.scale;
      const dy = (e.clientY - pl.cy) / pl.scale;
      const r = Math.hypot(dx, dy);

      if (r < R_IN) {
        e.preventDefault();
        e.stopPropagation();
        suppressNextClick();
        if (stackRef.current.length > 0) popSubmenu(false);
        else dismiss(true);
        return;
      }

      if (r <= R_OUT + CLICK_OVERSHOOT) {
        e.preventDefault();
        e.stopPropagation();
        suppressNextClick();
        const idx = angleToIndex(dx, dy, slicesRef.current.length);
        if (idx !== null) activateSlice(slicesRef.current[idx], false);
        return;
      }

      dismiss(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const count = slicesRef.current.length;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        dismiss(true);
        return;
      }
      if (e.key === "Backspace") {
        e.preventDefault();
        e.stopPropagation();
        if (stackRef.current.length > 0) popSubmenu(true);
        else dismiss(true);
        return;
      }
      if (e.key === "ArrowRight" || e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        if (count === 0) return;
        const next = activeIndexRef.current === null ? 0 : (activeIndexRef.current + 1) % count;
        updateInputMode("keyboard");
        setActiveIndex(next);
        setPointerDeg((next * (360 / count)) % 360);
        return;
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        if (count === 0) return;
        const next = activeIndexRef.current === null ? count - 1 : (activeIndexRef.current - 1 + count) % count;
        updateInputMode("keyboard");
        setActiveIndex(next);
        setPointerDeg((next * (360 / count)) % 360);
        return;
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key >= "1" && e.key <= "8") {
        const idx = Number(e.key) - 1;
        if (idx < count) {
          e.preventDefault();
          e.stopPropagation();
          updateInputMode("keyboard");
          setActiveIndex(idx);
          setPointerDeg((idx * (360 / count)) % 360);
          activateSlice(slicesRef.current[idx], true);
        }
        return;
      }
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        if (activeIndexRef.current !== null) {
          activateSlice(slicesRef.current[activeIndexRef.current], true);
        } else if (stackRef.current.length > 0) {
          popSubmenu(true);
        }
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (totalPagesRef.current <= 1) return;
      e.preventDefault();
      const now = performance.now();
      if (now - wheelCooldownRef.current < 140) return;
      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(delta) < 4) return;
      wheelCooldownRef.current = now;
      const dir = delta > 0 ? 1 : -1;
      setPage((p) => (p + dir + totalPagesRef.current) % totalPagesRef.current);
      setSubAnimGen((g) => g + 1);
      setActiveIndex(null);
    };

    const handleAway = () => dismiss(false);

    window.addEventListener("pointermove", handlePointerMove, true);
    window.addEventListener("pointerup", handlePointerUp, true);
    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("wheel", handleWheel, { passive: false });
    window.addEventListener("resize", handleAway);
    window.addEventListener("blur", handleAway);
    return () => {
      cancelPointerDegRaf();
      window.removeEventListener("pointermove", handlePointerMove, true);
      window.removeEventListener("pointerup", handlePointerUp, true);
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("wheel", handleWheel);
      window.removeEventListener("resize", handleAway);
      window.removeEventListener("blur", handleAway);
    };
  }, [open, activateSlice, cancelPointerDegRaf, dismiss, popSubmenu, schedulePointerDeg, setPointerDeg, updateInputMode]);

  if (!presence.mounted || !shown) return null;

  const activeItem = activeIndex !== null ? slices[activeIndex] : undefined;
  const showPtr = Boolean(activeItem && !activeItem.disabled);
  const currentSubmenu = stack.length > 0 ? stack[stack.length - 1] : null;
  const activeDescendantId = activeItem ? `et-radial-item-${activeItem.id}` : undefined;

  return createPortal(
    <>
      {placement.wasClamped && open && (
        <div
          aria-hidden="true"
          className="et-radial-anchor"
          style={{ left: shown.x, top: shown.y }}
        />
      )}
      <div
        ref={rootRef}
        role="menu"
        tabIndex={-1}
        aria-label={currentSubmenu ? currentSubmenu.title : shown.contextLabel}
        aria-activedescendant={activeDescendantId}
        data-radial-menu={open ? "" : undefined}
        className="et-radial-root"
        style={{
          left: placement.cx,
          top: placement.cy,
          pointerEvents: open ? undefined : "none",
          "--radial-scale": placement.scale,
        } as CSSProperties}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div className="et-radial-shell" {...presence.props}>
          <div
            key={`${stack.length}-${safePage}-${subAnimGen}`}
            className="et-radial-ring"
            data-sub-enter={subAnimGen > 0 ? "true" : undefined}
          >
            <svg viewBox="0 0 236 236" className="et-radial-svg" aria-hidden="true">
              {slices.map((item, i) => {
                const isActive = activeIndex === i;
                const d = geometry.wedges[i];
                return (
                  <g key={item.id}>
                    <path
                      d={d}
                      className="et-radial-wedge"
                      data-active={isActive && !item.disabled ? "true" : undefined}
                      data-danger={item.danger ? "true" : undefined}
                      data-disabled={item.disabled ? "true" : undefined}
                    />
                    {isActive && !item.disabled && inputMode === "keyboard" && (
                      <path d={d} className="et-radial-wedge-focus" />
                    )}
                  </g>
                );
              })}

              {count >= 2 &&
                slices.map((item, i) => {
                  const div = geometry.dividers[i];
                  return (
                    <line
                      key={`div-${item.id}`}
                      x1={div.x1}
                      y1={div.y1}
                      x2={div.x2}
                      y2={div.y2}
                      className="et-radial-hairline"
                    />
                  );
                })}

              {activeIndex !== null && activeItem && !activeItem.disabled && (
                <path
                  d={geometry.rimArcs[activeIndex]}
                  className="et-radial-rim"
                  data-danger={activeItem.danger ? "true" : undefined}
                />
              )}
            </svg>

            {slices.map((item, i) => {
              const center = geometry.sliceCenters[i];
              const Icon = item.icon;
              const isActive = activeIndex === i;
              const childCount = item.children?.length ?? 0;
              return (
                <div
                  key={item.id}
                  id={`et-radial-item-${item.id}`}
                  role="menuitem"
                  aria-label={item.label}
                  aria-disabled={item.disabled || undefined}
                  aria-haspopup={childCount > 0 ? "menu" : undefined}
                  className="et-radial-slice"
                  data-active={isActive ? "true" : undefined}
                  data-danger={item.danger ? "true" : undefined}
                  data-disabled={item.disabled ? "true" : undefined}
                  data-dense={dense ? "true" : undefined}
                  data-submenu={currentSubmenu ? "true" : undefined}
                  style={center}
                >
                  <span className="et-radial-icon-wrap">
                    <Icon className="et-radial-icon" strokeWidth={1.75} />
                    {childCount > 0 && <span className="et-radial-badge">{childCount}</span>}
                  </span>
                  <span className="et-radial-label">{item.shortLabel}</span>
                </div>
              );
            })}
          </div>

          <div className="et-radial-hub">
            {activeItem ? (
              <div
                className="et-radial-hub-readout"
                data-disabled={activeItem.disabled ? "true" : undefined}
              >
                {activeItem.group && <span className="et-radial-hub-kicker">{activeItem.group}</span>}
                <span
                  className="et-radial-hub-title"
                  data-danger={activeItem.danger ? "true" : undefined}
                >
                  {activeItem.label}
                </span>
                {activeItem.children && activeItem.children.length > 0 ? (
                  <span className="et-radial-hub-hint">{activeItem.children.length} items ›</span>
                ) : activeItem.hint ? (
                  <span className="et-radial-hub-hint">{activeItem.hint}</span>
                ) : null}
              </div>
            ) : currentSubmenu ? (
              <button
                ref={hubBackRef}
                type="button"
                className="et-radial-hub-back"
                aria-label={`Back from ${currentSubmenu.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  popSubmenu(false);
                }}
              >
                <ArrowLeft className="et-radial-hub-back-icon" strokeWidth={1.9} />
                <span className="et-radial-hub-back-title">{currentSubmenu.title}</span>
                {totalPages > 1 && (
                  <span className="et-radial-hub-page">
                    {safePage + 1} / {totalPages}
                  </span>
                )}
              </button>
            ) : (
              <>
                <span className="et-radial-hub-dot" aria-hidden="true" />
                <span className="et-radial-hub-context">{shown.contextLabel}</span>
                {totalPages > 1 && (
                  <span className="et-radial-hub-page">
                    {safePage + 1} / {totalPages}
                  </span>
                )}
              </>
            )}
          </div>

          <div
            ref={ptrRef}
            aria-hidden="true"
            className="et-radial-ptr"
            data-visible={showPtr ? "true" : undefined}
            data-danger={activeItem?.danger ? "true" : undefined}
          >
            <svg viewBox="0 0 236 236" width="236" height="236">
              <polygon points="118,70.5 115.2,75.2 120.8,75.2" className="et-radial-ptr-tri" />
            </svg>
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}
