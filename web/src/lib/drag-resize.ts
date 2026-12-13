import { beginShellMotion } from "./shell-motion.ts";

export interface DragResizeOptions {
  pointerId?: number;
  /** Initial pointer clientX (or clientY for vertical drags). */
  startCoord: number;
  /** Initial size in px. */
  startSize: number;
  /** Direction multiplier: +1 when dragging right/down grows, -1 when dragging left/up grows. */
  direction?: 1 | -1;
  /** Axis to read from pointer events. Defaults to "x". */
  axis?: "x" | "y";
  /** Clamp raw size to valid px bounds. */
  clamp: (raw: number) => number;
  /** Called at most once per animation frame with the latest clamped size. Should apply directly to DOM/CSS vars. */
  onFrame: (size: number) => void;
  /** Called once on pointerup with the final clamped size. Commit React state and persistence here. */
  onCommit: (size: number) => void;
  /** Called if drag is cancelled (pointercancel / Escape). */
  onCancel?: (startSize: number) => void;
  /** Called unconditionally when the drag ends, cancels, or is aborted (e.g. unmount). */
  onCleanup?: () => void;
  /** Optional cursor to apply to documentElement during drag. */
  cursor?: string;
}

/**
 * Coalesces high-frequency pointermove events into one requestAnimationFrame update
 * so live panel/sidebar/split dragging never triggers per-pixel React commits or localStorage writes.
 */
export function startDragResize(opts: DragResizeOptions): () => void {
  const dir = opts.direction ?? 1;
  const axis = opts.axis ?? "x";
  const endMotion = beginShellMotion();
  const root = document.documentElement;
  // Client coordinates include CSS zoom, panel sizes use unscaled layout pixels.
  const zoom = parseFloat(root.style.zoom) || 1;
  const owns = (ev: PointerEvent) => opts.pointerId == null || opts.pointerId === ev.pointerId;
  const prevCursor = root.style.cursor;
  const prevUserSelect = root.style.userSelect;
  if (opts.cursor) root.style.cursor = opts.cursor;
  root.style.userSelect = "none";

  let latestSize = opts.startSize;
  let rafId: number | null = null;
  let finished = false;

  const flushFrame = () => {
    rafId = null;
    if (finished) return;
    opts.onFrame(latestSize);
  };

  const cleanup = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onPointerCancel);
    window.removeEventListener("blur", onCancel);
    window.removeEventListener("keydown", onKeyDown);
    root.style.cursor = prevCursor;
    root.style.userSelect = prevUserSelect;
    endMotion();
    opts.onCleanup?.();
  };

  const onMove = (ev: PointerEvent) => {
    if (finished || !owns(ev)) return;
    const coord = axis === "x" ? ev.clientX : ev.clientY;
    latestSize = opts.clamp(opts.startSize + dir * (coord - opts.startCoord) / zoom);
    if (rafId === null) {
      rafId = requestAnimationFrame(flushFrame);
    }
  };

  const onUp = (ev: PointerEvent) => {
    if (finished || !owns(ev)) return;
    finished = true;
    cleanup();
    opts.onFrame(latestSize);
    opts.onCommit(latestSize);
  };

  const onCancel = () => {
    if (finished) return;
    finished = true;
    cleanup();
    if (opts.onCancel) {
      opts.onCancel(opts.startSize);
    } else {
      opts.onFrame(opts.startSize);
      opts.onCommit(opts.startSize);
    }
  };

  const onPointerCancel = (ev: PointerEvent) => {
    if (owns(ev)) onCancel();
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === "Escape") {
      ev.preventDefault();
      onCancel();
    }
  };

  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onPointerCancel);
  window.addEventListener("blur", onCancel);
  window.addEventListener("keydown", onKeyDown);

  return () => {
    if (finished) return;
    finished = true;
    cleanup();
  };
}
