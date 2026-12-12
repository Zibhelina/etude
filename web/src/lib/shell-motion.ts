/**
 * Lightweight external signal (no React context) for transient shell geometry changes
 * (sidebar toggles, panel opens, split/panel drags). Heavy visual consumers like PDF
 * rasterization or Excalidraw can defer expensive re-renders until shell motion settles.
 */
type Listener = (moving: boolean) => void;

let holdCount = 0;
let settleTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<Listener>();

function emit(moving: boolean) {
  for (const fn of listeners) {
    try {
      fn(moving);
    } catch {
      // Keep other subscribers unaffected.
    }
  }
}

export function isShellMoving(): boolean {
  return holdCount > 0 || settleTimer !== null;
}

export function beginShellMotion(): () => void {
  const wasMoving = isShellMoving();
  holdCount += 1;
  if (!wasMoving) emit(true);
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    holdCount = Math.max(0, holdCount - 1);
    if (!isShellMoving()) emit(false);
  };
}

/** Marks shell motion active for `ms` milliseconds (coalescing repeated bursts). */
export function pulseShellMotion(ms = 260): void {
  const wasMoving = isShellMoving();
  if (settleTimer !== null) {
    clearTimeout(settleTimer);
  }
  settleTimer = setTimeout(() => {
    settleTimer = null;
    if (!isShellMoving()) emit(false);
  }, ms);
  if (!wasMoving) emit(true);
}

export function onShellMotion(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
