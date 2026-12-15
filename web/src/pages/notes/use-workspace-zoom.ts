import { useCallback, useEffect, useRef } from "react";
import { isWebTab } from "@/lib/web-tabs";
import { findPane, nextZoom, paneZoom, setPaneZoom } from "@/lib/note-layout";
import { createWheelZoom, ownZoom, registerPaneZoom, zoomKey, type ZoomBy } from "@/lib/pane-zoom";
import type { NotebookTree } from "./use-notebook-tree";
import type { WorkspaceLayout, WorkspaceNavigation } from "./use-workspace-layout";

export function useWorkspaceZoom(
  workspace: Pick<WorkspaceLayout, "phone" | "activeRef" | "layoutRef" | "setLayout">,
  notebook: Pick<NotebookTree, "byIdRef"> | null,
  navigation: Pick<WorkspaceNavigation, "focusPane">,
) {
  const { phone, activeRef, layoutRef, setLayout } = workspace;
  const byIdRef = notebook?.byIdRef;
  const etudex = notebook === null;
  const { focusPane } = navigation;
  // Zoom just the focused pane (Ctrl/⌘ + − 0), apart from the rest of the window. The desktop app's View menu asks
  // through globalThis.etudePaneZoom and zooms the whole window when it answers false (another screen, a phone).
  const zoomPane = useCallback((pane: string, by: ZoomBy) => setLayout((l) => (findPane(l.root, pane) ? setPaneZoom(l, pane, nextZoom(paneZoom(findPane(l.root, pane)), by)) : l)), []);
  const zoomFocused = useRef<(by: ZoomBy, from: "key" | "menu") => boolean>(() => false);
  zoomFocused.current = (by, from) => {
    if (phone || !activeRef.current) return false;
    const p = findPane(layoutRef.current.root, layoutRef.current.focus);
    if (!p) return false;
    const kind = p.active ? byIdRef?.current.get(p.active)?.kind : undefined;
    const own = byIdRef && ownZoom(p.id);
    if (own) return own(by), true;
    if (kind === "canvas") {
      // The whiteboard zooms itself on these keys; from the menu, they're pressed for it.
      if (from === "menu") {
        const mac = /Mac|iPhone|iPad/.test(navigator.platform);
        const code = by === 1 ? "Equal" : by === -1 ? "Minus" : "Digit0";
        const key = by === 1 ? "=" : by === -1 ? "-" : "0";
        document.dispatchEvent(new KeyboardEvent("keydown", { key, code, ctrlKey: !mac, metaKey: mac, bubbles: true, cancelable: true }));
      }
      return true;
    }
    zoomPane(p.id, by);
    return true;
  };
  useEffect(() => {
    let keyAt = 0;
    let menuAt = 0;
    const key = (e: KeyboardEvent) => {
      if (!e.isTrusted || !activeRef.current) return;
      const by = zoomKey(e);
      if (by === null || e.defaultPrevented) return;
      if (performance.now() - menuAt < 400) return void e.preventDefault(); // the menu just did it
      if ((e.target as HTMLElement | null)?.closest?.("[data-agent-panel], [data-terminal]")) return;
      const p = findPane(layoutRef.current.root, layoutRef.current.focus);
      const canvas = !!p?.active && byIdRef?.current.get(p.active)?.kind === "canvas";
      keyAt = performance.now();
      if (canvas) return; // the whiteboard takes them itself
      pinch.settle();
      if (zoomFocused.current(by, "key")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", key, true);
    // A pinch on a trackpad (Ctrl + scroll to the page) zooms the pane under the fingers, smoothly: the size changes
    // on the pane at once and goes into the layout when the fingers rest. A whiteboard pinches itself.
    const pinch = createWheelZoom();
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey || e.metaKey || phone || !activeRef.current) return;
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("section[data-pane]");
      if (!el || !!el.closest("[data-etudex-room]") !== etudex) return;
      const pane = el.dataset.pane!;
      const p = findPane(layoutRef.current.root, pane);
      if (!p || (p.active && byIdRef?.current.get(p.active)?.kind === "canvas")) return;
      e.preventDefault();
      e.stopPropagation();
      pinch.move(e, el, () => {
        if (layoutRef.current.focus !== pane) focusPane(pane);
        const own = byIdRef ? ownZoom(pane) : undefined;
        return {
          el, start: paneZoom(p), own,
          property: p.active && isWebTab(p.active) ? undefined : "--pane-zoom",
          contained: () => etudex || !!el.closest(".notes-split.is-multi") || !!el.querySelector(":scope > .note-canvas-page:not(.is-hidden)"),
          current: () => activeRef.current && findPane(layoutRef.current.root, pane)?.active === p.active && (!own || ownZoom(pane) === own),
          commit: z => setLayout(l => setPaneZoom(l, pane, z)),
        };
      });
    };
    window.addEventListener("wheel", wheel, { passive: false, capture: true });
    // The menu's Zoom In/Out/Actual Size; a key press this page already took counts as done.
    const unregisterZoom = registerPaneZoom((by) => {
      if (!activeRef.current || document.activeElement?.closest?.("[data-agent-panel], [data-terminal]")) return false;
      if (performance.now() - keyAt < 400) return !phone;
      pinch.settle();
      const done = zoomFocused.current(by, "menu");
      if (done) menuAt = performance.now();
      return done;
    });
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("wheel", wheel, { capture: true });
      pinch.cancel();
      unregisterZoom();
    };
  }, [phone, etudex]);

  return zoomPane;
}
