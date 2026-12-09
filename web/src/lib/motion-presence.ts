import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AnimationEventHandler } from "react";

export const EXIT_MS = {
  tip: 160,
  pop: 215,
  bar: 175,
  modal: 225,
  drawer: 230,
  fold: 215,
  faces: 300,
} as const;

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface PresenceProps {
  "data-state": "open" | "closed";
  "data-closing"?: "";
  "aria-hidden"?: true;
  inert?: boolean;
  onAnimationEnd: AnimationEventHandler<HTMLElement>;
}

export interface PresenceResult {
  mounted: boolean;
  state: "open" | "closed";
  closing: boolean;
  onAnimationEnd: AnimationEventHandler<HTMLElement>;
  props: PresenceProps;
}

/**
 * Keeps an overlay mounted while its CSS exit animation plays, then unmounts on
 * `animationend` (with a deterministic `exitMs + 32` fallback timer).
 */
export function usePresence(open: boolean, exitMs: number = EXIT_MS.pop): PresenceResult {
  const [staying, setStaying] = useState(open);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  // Synchronously promote `staying` on open so reopening has zero 1-frame delay.
  if (open && !staying) {
    setStaying(true);
  }

  const mounted = open || staying;
  const closing = !open && mounted;
  const state: "open" | "closed" = open ? "open" : "closed";

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useIsomorphicLayoutEffect(() => {
    if (open) {
      clearTimer();
      return;
    }
    if (!staying) return;
    if (exitMs <= 0 || prefersReducedMotion()) {
      clearTimer();
      setStaying(false);
      return;
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setStaying(false);
    }, exitMs + 32);
    return clearTimer;
  }, [open, staying, exitMs, clearTimer]);

  const onAnimationEnd = useCallback<AnimationEventHandler<HTMLElement>>(
    (e) => {
      if (e.target !== e.currentTarget || openRef.current) return;
      clearTimer();
      setStaying(false);
    },
    [clearTimer],
  );

  const props = useMemo<PresenceProps>(
    () => ({
      "data-state": state,
      ...(closing ? { "data-closing": "" as const, "aria-hidden": true as const, inert: true } : {}),
      onAnimationEnd,
    }),
    [state, closing, onAnimationEnd],
  );

  return { mounted, state, closing, onAnimationEnd, props };
}

/**
 * Retains the last non-nullish value across a closing animation so exiting overlays
 * can keep rendering their content until unmount. Pass `keep = false` once unmounted
 * to release the cached reference.
 */
export function useRetainedValue<T>(value: T | null | undefined, keep?: boolean): T | null | undefined {
  const ref = useRef<T | null | undefined>(value);
  if (value != null) {
    ref.current = value;
  } else if (keep === false) {
    ref.current = undefined;
  }
  return value ?? ref.current;
}
