// Phones get their own layout (docs/mobile-design.md), not a squeezed desktop.
// Whether this is a phone is decided once, by the device (lib/device.ts), never by the window's width.
import { useEffect, useRef, useState } from "react";
import { haptic } from "@/lib/haptics";
export { usePhone } from "@/lib/device";

const isTextField = (el: Element | null) =>
  !!el &&
  (el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLInputElement && !["button", "checkbox", "radio", "range", "submit", "file", "color"].includes(el.type)) ||
    (el as HTMLElement).isContentEditable);

function observePhoneViewport(
  onUpdate?: (vp: { height: number; top: number; keyboardOpen: boolean }) => void,
): () => void {
  let baseline = Math.max(window.innerHeight, window.visualViewport?.height ?? 0);
  let raf = 0;
  let focusOutTimer = 0;

  const syncNow = () => {
    raf = 0;
    const vv = window.visualViewport;
    const h = vv ? vv.height : window.innerHeight;
    const top = vv ? vv.offsetTop : 0;
    const focused = isTextField(document.activeElement);
    if (!focused && h > baseline) baseline = h;
    const shrunk = baseline - h > 115;
    // On iOS Safari & Android Chrome, hide bottom tab chrome as soon as a text field is focused or viewport shrinks.
    const kb = shrunk || focused;
    const html = document.documentElement;
    if (kb) {
      if (html.dataset.keyboard !== "open") html.dataset.keyboard = "open";
    } else if (html.dataset.keyboard === "open") {
      delete html.dataset.keyboard;
    }
    onUpdate?.({ height: h, top, keyboardOpen: kb });
  };

  const scheduleSync = () => {
    if (!raf) raf = requestAnimationFrame(syncNow);
  };

  const onFocusOut = () => {
    window.clearTimeout(focusOutTimer);
    focusOutTimer = window.setTimeout(syncNow, 60);
  };

  syncNow();
  window.visualViewport?.addEventListener("resize", scheduleSync);
  window.visualViewport?.addEventListener("scroll", scheduleSync);
  window.addEventListener("resize", scheduleSync);
  document.addEventListener("focusin", syncNow);
  document.addEventListener("focusout", onFocusOut);
  return () => {
    if (raf) cancelAnimationFrame(raf);
    window.clearTimeout(focusOutTimer);
    window.visualViewport?.removeEventListener("resize", scheduleSync);
    window.visualViewport?.removeEventListener("scroll", scheduleSync);
    window.removeEventListener("resize", scheduleSync);
    document.removeEventListener("focusin", syncNow);
    document.removeEventListener("focusout", onFocusOut);
    delete document.documentElement.dataset.keyboard;
  };
}

/**
 * Zero-state phone keyboard sync: keeps `html[data-keyboard="open"]` up to date on visualViewport
 * resize/scroll and text-field focus WITHOUT triggering React re-renders in the caller (e.g. root <App />).
 */
export function usePhoneKeyboardEffect(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    return observePhoneViewport();
  }, [enabled]);
}

/**
 * Tracks the live visual viewport and on-screen keyboard state on phones (works in both iOS Safari / PWA
 * and native WebViews). Keeps `html[data-keyboard="open"]` synced so the floating bottom tab bar always
 * steps aside cleanly while typing.
 */
export function usePhoneViewport(enabled: boolean) {
  const [vp, setVp] = useState<{ height: number; top: number; keyboardOpen: boolean }>(() => ({
    height: typeof window !== "undefined" ? (window.visualViewport?.height ?? window.innerHeight) : 844,
    top: typeof window !== "undefined" ? (window.visualViewport?.offsetTop ?? 0) : 0,
    keyboardOpen: false,
  }));

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    return observePhoneViewport(({ height, top, keyboardOpen }) => {
      setVp((prev) =>
        Math.abs(prev.height - height) < 1 && Math.abs(prev.top - top) < 1 && prev.keyboardOpen === keyboardOpen
          ? prev
          : { height, top, keyboardOpen },
      );
    });
  }, [enabled]);

  return vp;
}

/**
 * Press and hold on touch: calls `onHold` after `ms` unless the finger moves (a scroll) or lifts.
 * Spread the returned handlers on the element; `held()` tells a click handler to skip the tap that ends a hold.
 */
export function useLongPress(onHold: () => void, ms = 450) {
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);
  return {
    held: () => {
      const f = fired.current;
      fired.current = false;
      return f;
    },
    handlers: {
      onPointerDown(e: React.PointerEvent) {
        if (e.pointerType === "mouse") return;
        fired.current = false;
        start.current = { x: e.clientX, y: e.clientY };
        clear();
        timer.current = window.setTimeout(() => {
          fired.current = true;
          haptic("medium");
          onHold();
        }, ms);
      },
      onPointerMove(e: React.PointerEvent) {
        if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 8) clear();
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onContextMenu(e: React.MouseEvent) {
        // Android fires contextmenu on a long press; the hold already handled it.
        if (fired.current || timer.current) e.preventDefault();
      },
    },
  };
}
