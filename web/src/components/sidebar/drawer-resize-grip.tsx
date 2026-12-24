import { useEffect, useRef, useState } from "react";
import { startDragResize } from "@/lib/drag-resize";
import { DRAWER_MIN } from "./use-drawer-dock";

/** Right edge resize handle for the Notebook / Agents secondary drawer (rAF DOM updates, commit once on release). */
export function DrawerResizeGrip({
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
