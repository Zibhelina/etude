// Waits for the first right-click while Etude's own menu (app-context-menu.tsx) loads in the background. A click
// that comes before it's ready opens the menu as soon as it is, never the browser's.
import { useEffect, useRef, useState } from "react";
import type { AppContextMenuProps } from "@/components/app-context-menu";
import { LazyAppContextMenu, loadAppContextMenu } from "@/lib/lazy-pages";

export const IGNORED_CONTEXT_SELECTOR = [
  ".excalidraw",
  "iframe",
  "[data-point-menu]",
  "[data-radial-menu]",
  "[data-radix-popper-content-wrapper]",
].join(", ");

export type ContextPress = { target: Element; x: number; y: number };

export function AppContextMenuHost(props: AppContextMenuProps) {
  const [ready, setReady] = useState(() => !!loadAppContextMenu.value);
  const first = useRef<ContextPress | null>(null);
  useEffect(() => {
    if (ready) return;
    let live = true;
    let failed = false;
    const load = () => loadAppContextMenu().then(
      () => live && setReady(true),
      () => {
        failed = true;
        first.current = null;
      },
    );
    const onContextMenu = (e: MouseEvent) => {
      first.current = null;
      // The same exceptions as the menu itself: someone closer handled it, or Shift asks for the browser's.
      if (e.defaultPrevented || e.shiftKey) return;
      if (!(e.target instanceof Element) || e.target.closest(IGNORED_CONTEXT_SELECTOR)) return;
      // It couldn't be loaded (offline, a new deploy): the browser's menu is better than none while it tries again.
      if (failed) {
        failed = false;
        void load();
        return;
      }
      e.preventDefault();
      first.current = { target: e.target, x: e.clientX, y: e.clientY };
      void load();
    };
    // A press or Escape after it means the person moved on.
    const forget = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : (e as PointerEvent).button !== 2) first.current = null;
    };
    window.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("pointerdown", forget, true);
    window.addEventListener("keydown", forget, true);
    return () => {
      live = false;
      window.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("pointerdown", forget, true);
      window.removeEventListener("keydown", forget, true);
    };
  }, [ready]);
  return ready ? <LazyAppContextMenu {...props} first={first.current} /> : null;
}
