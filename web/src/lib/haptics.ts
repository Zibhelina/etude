// Native Taptic Engine haptics on iOS (via EtudeHaptics Capacitor plugin) with Android vibration fallback.
// Desktop browsers are a silent no-op; never throws even when blocked or unsupported.
export type HapticKind =
  | "selection"
  | "soft"
  | "light"
  | "medium"
  | "rigid"
  | "heavy"
  | "success"
  | "warning"
  | "error";

interface NativeHapticsBridge {
  trigger(opts: { kind: HapticKind }): Promise<void>;
}

const FALLBACK_MS: Record<HapticKind, number | number[]> = {
  selection: 5,
  soft: 6,
  light: 8,
  medium: 14,
  rigid: 10,
  heavy: 20,
  success: [8, 35, 12],
  warning: [12, 40, 12],
  error: [18, 45, 18],
};

let lastAt = 0;

/** Fires a subtle tactile haptic synced to a mobile gesture or Liquid Glass transition. */
export function haptic(kind: HapticKind = "light") {
  if (typeof window === "undefined") return;
  const now = performance.now();
  // Guard against accidental double-triggers in the same frame while allowing fast slider detents.
  if (now - lastAt < 18 && kind === "selection") return;
  lastAt = now;

  const native = (globalThis as { __etudeHaptics?: NativeHapticsBridge }).__etudeHaptics;
  if (native?.trigger) {
    void native.trigger({ kind }).catch(() => {});
    return;
  }
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(FALLBACK_MS[kind]);
    }
  } catch {
    /* ignore */
  }
}
