// Pure camera math and input classification for the Agent Clusters graph canvas.
// Kept DOM-free so trackpad pinch/pan, mouse wheel, and keyboard shortcuts can be unit-tested directly.

export const GRAPH_MIN_SCALE = 0.15;
export const GRAPH_MAX_SCALE = 2.5;
export const KEY_PAN_SPEED_PX_PER_SEC = 560;
export const KEY_PAN_SHIFT_MULT = 2.4;
export const NODE_NUDGE_PX = 20;
export const NODE_NUDGE_SHIFT_PX = 60;
export const TOUCH_TAP_SLOP_PX = 10;
export const TOUCH_DOUBLE_TAP_MS = 320;
export const TOUCH_DOUBLE_TAP_SLOP_PX = 32;
export const TOUCH_INERTIA_MIN_SPEED = 0.025;
export const TOUCH_INERTIA_DECAY_PER_FRAME = 0.92;

export interface CameraState {
  x: number;
  y: number;
  scale: number;
  animate: boolean;
}

export interface WheelInput {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

export interface ShortcutKeyInput {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export type GraphShortcutAction =
  | { type: "zoom-in" }
  | { type: "zoom-out" }
  | { type: "zoom-100" }
  | { type: "fit-all" }
  | { type: "focus-selected" }
  | { type: "prev-cluster" }
  | { type: "next-cluster" }
  | { type: "focus-search" }
  | { type: "toggle-shortcuts" }
  | { type: "nudge-node"; dx: number; dy: number };

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Zooms `camera` to `targetScale` while keeping viewport point `(anchorX, anchorY)` stationary. */
export function zoomCameraAt(
  camera: CameraState,
  anchorX: number,
  anchorY: number,
  targetScale: number,
  animate = false,
): CameraState {
  const nextScale = clamp(targetScale, GRAPH_MIN_SCALE, GRAPH_MAX_SCALE);
  if (Math.abs(nextScale - camera.scale) < 1e-6) {
    return animate === camera.animate ? camera : { ...camera, animate };
  }
  const ratio = nextScale / camera.scale;
  return {
    x: anchorX - (anchorX - camera.x) * ratio,
    y: anchorY - (anchorY - camera.y) * ratio,
    scale: nextScale,
    animate,
  };
}

/**
 * Computes next camera for a 2-finger touch pinch+pan gesture while keeping the world point
 * under `startMid` locked beneath the live midpoint `curMid`.
 */
export function applyPinchToCamera(
  startCamX: number,
  startCamY: number,
  startScale: number,
  startMidX: number,
  startMidY: number,
  startDist: number,
  curMidX: number,
  curMidY: number,
  curDist: number,
): CameraState {
  const nextScale = clamp(startScale * (curDist / Math.max(10, startDist)), GRAPH_MIN_SCALE, GRAPH_MAX_SCALE);
  const ratio = nextScale / startScale;
  return {
    x: curMidX - (startMidX - startCamX) * ratio,
    y: curMidY - (startMidY - startCamY) * ratio,
    scale: nextScale,
    animate: false,
  };
}

/** Advances touch pan momentum by `dtMs` milliseconds using smooth frame-rate-independent decay. */
export function stepTouchInertia(
  camera: CameraState,
  vx: number,
  vy: number,
  dtMs: number,
): { camera: CameraState; vx: number; vy: number; active: boolean } {
  const clampedDt = clamp(dtMs, 0, 50);
  const speed = Math.hypot(vx, vy);
  if (speed < TOUCH_INERTIA_MIN_SPEED || clampedDt <= 0) {
    return { camera, vx: 0, vy: 0, active: false };
  }
  const decay = Math.pow(TOUCH_INERTIA_DECAY_PER_FRAME, clampedDt / 16.667);
  const nextVx = vx * decay;
  const nextVy = vy * decay;
  const nextCam: CameraState = {
    ...camera,
    x: camera.x + vx * clampedDt,
    y: camera.y + vy * clampedDt,
    animate: false,
  };
  const nextSpeed = Math.hypot(nextVx, nextVy);
  return {
    camera: nextCam,
    vx: nextSpeed < TOUCH_INERTIA_MIN_SPEED ? 0 : nextVx,
    vy: nextSpeed < TOUCH_INERTIA_MIN_SPEED ? 0 : nextVy,
    active: nextSpeed >= TOUCH_INERTIA_MIN_SPEED,
  };
}

/** Normalizes wheel deltas across pixel, line, and page delta modes. */
export function normalizeWheelDeltas(e: Pick<WheelInput, "deltaX" | "deltaY" | "deltaMode">): {
  dx: number;
  dy: number;
} {
  const mult = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
  return { dx: e.deltaX * mult, dy: e.deltaY * mult };
}

/**
 * Computes zoom multiplier for a Ctrl/Cmd+wheel or MacBook trackpad pinch event.
 * Trackpad pinch in Chromium/Electron emits `ctrlKey: true`, `deltaMode: 0`, and small/fractional `deltaY`
 * (~ -100 * ln(scale)); notched mouse wheels emit line mode or integer deltas >= 50.
 */
export function wheelZoomFactor(deltaY: number, deltaMode = 0): number {
  if (deltaY === 0) return 1;
  if (deltaMode === 0 && (!Number.isInteger(deltaY) || Math.abs(deltaY) < 50)) {
    return Math.exp(-clamp(deltaY, -80, 80) * 0.01);
  }
  return deltaY < 0 ? 1.16 : 1 / 1.16;
}

/**
 * Applies a wheel or trackpad event to the graph camera:
 * - Trackpad pinch (`ctrlKey`) or `Cmd/Ctrl + Scroll` → zoom anchored under cursor.
 * - Two-finger trackpad scroll or plain mouse wheel → smooth 2D pan (`Shift + vertical wheel` pans horizontally).
 */
export function applyWheelToCamera(
  camera: CameraState,
  e: WheelInput,
  anchorX: number,
  anchorY: number,
): CameraState {
  if (e.ctrlKey || e.metaKey) {
    const factor = wheelZoomFactor(e.deltaY, e.deltaMode);
    return zoomCameraAt(camera, anchorX, anchorY, camera.scale * factor, false);
  }

  const { dx: rawDx, dy: rawDy } = normalizeWheelDeltas(e);
  if (rawDx === 0 && rawDy === 0) return camera;

  // On desktop mice without a horizontal tilt wheel, Shift + vertical scroll pans horizontally.
  const panX = e.shiftKey && rawDx === 0 && rawDy !== 0 ? -rawDy : -rawDx;
  const panY = e.shiftKey && rawDx === 0 && rawDy !== 0 ? 0 : -rawDy;

  return {
    ...camera,
    x: camera.x + panX,
    y: camera.y + panY,
    animate: false,
  };
}

const PAN_KEY_CODES = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
]);

export function isPanKeyCode(code: string): boolean {
  return PAN_KEY_CODES.has(code);
}

/**
 * Computes camera translation `(dx, dy)` in viewport pixels for one animation frame of held pan keys.
 * Moving the viewport right (`ArrowRight` / `D`) shifts the world left (`dx < 0`).
 */
export function panDeltaFromHeldKeys(
  heldCodes: ReadonlySet<string>,
  dtSec: number,
  shiftHeld: boolean,
): { dx: number; dy: number } {
  let vx = 0;
  let vy = 0;
  if (heldCodes.has("ArrowLeft") || heldCodes.has("KeyA")) vx += 1;
  if (heldCodes.has("ArrowRight") || heldCodes.has("KeyD")) vx -= 1;
  if (heldCodes.has("ArrowUp") || heldCodes.has("KeyW")) vy += 1;
  if (heldCodes.has("ArrowDown") || heldCodes.has("KeyS")) vy -= 1;
  if (vx === 0 && vy === 0) return { dx: 0, dy: 0 };

  const len = Math.hypot(vx, vy);
  const speed = KEY_PAN_SPEED_PX_PER_SEC * (shiftHeld ? KEY_PAN_SHIFT_MULT : 1);
  const step = speed * clamp(dtSec, 0, 0.05);
  return { dx: (vx / len) * step, dy: (vy / len) * step };
}

/** Classifies single-press graph navigation keyboard shortcuts. */
export function classifyGraphShortcut(e: ShortcutKeyInput): GraphShortcutAction | null {
  const mod = e.ctrlKey || e.metaKey;

  // Cmd/Ctrl + +, -, 0 (matches pane-zoom.ts:zoomKey so non-US keyboard codes never misfire)
  if (mod && !e.altKey) {
    if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") {
      return { type: "zoom-in" };
    }
    if (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract") {
      return { type: "zoom-out" };
    }
    if (e.key === "0" || e.code === "Numpad0") {
      return { type: "zoom-100" };
    }
    return null;
  }

  // Alt/Option + Arrows nudges the currently selected node in world coordinates
  if (e.altKey && !mod) {
    const step = e.shiftKey ? NODE_NUDGE_SHIFT_PX : NODE_NUDGE_PX;
    if (e.code === "ArrowLeft" || e.key === "ArrowLeft") return { type: "nudge-node", dx: -step, dy: 0 };
    if (e.code === "ArrowRight" || e.key === "ArrowRight") return { type: "nudge-node", dx: step, dy: 0 };
    if (e.code === "ArrowUp" || e.key === "ArrowUp") return { type: "nudge-node", dx: 0, dy: -step };
    if (e.code === "ArrowDown" || e.key === "ArrowDown") return { type: "nudge-node", dx: 0, dy: step };
    return null;
  }

  if (e.altKey) return null;

  // Figma-style Shift+1 (Fit all), Shift+2 (Focus selected), Shift+0 (100%)
  if (e.shiftKey) {
    if (e.code === "Digit1") return { type: "fit-all" };
    if (e.code === "Digit2") return { type: "focus-selected" };
    if (e.code === "Digit0") return { type: "zoom-100" };
    if (e.key === "?") return { type: "toggle-shortcuts" };
    if (e.key === "+") return { type: "zoom-in" };
    if (e.key === "_") return { type: "zoom-out" };
    return null;
  }

  // Single-key shortcuts (no modifiers)
  if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") return { type: "zoom-in" };
  if (e.key === "-" || e.code === "NumpadSubtract") return { type: "zoom-out" };
  if (e.key === "0" || e.code === "Numpad0") return { type: "zoom-100" };
  if (e.key === "f" || e.key === "F") return { type: "fit-all" };
  if (e.key === "c" || e.key === "C") return { type: "focus-selected" };
  if (e.key === ",") return { type: "prev-cluster" };
  if (e.key === ".") return { type: "next-cluster" };
  if (e.key === "/") return { type: "focus-search" };
  if (e.key === "?") return { type: "toggle-shortcuts" };

  return null;
}
