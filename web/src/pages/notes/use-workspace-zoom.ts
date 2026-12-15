import { useCallback, useEffect, useRef } from "react";
import { isWebTab } from "@/lib/web-tabs";
import { findPane, nextZoom, paneZoom, setPaneZoom } from "@/lib/note-layout";
import { createWheelZoom, createZoomEchoGuard, ownZoom, registerPaneZoom, trackZoomSurface, zoomKey, zoomPanel, type ZoomBy } from "@/lib/pane-zoom";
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
    const echo = createZoomEchoGuard();
    const settle = (by: ZoomBy) => pinch.settle(el => by === 0 && el.dataset.pane === layoutRef.current.focus);
    const key = (e: KeyboardEvent) => {
      if (!e.isTrusted || !activeRef.current) return;
      const by = zoomKey(e);
      if (by === null || e.defaultPrevented) return;
      if (zoomPanel() || (e.target as HTMLElement | null)?.closest?.("[data-terminal]")) return;
      if (echo("key", by)) return void e.preventDefault();
      const p = findPane(layoutRef.current.root, layoutRef.current.focus);
      const canvas = !!p?.active && byIdRef?.current.get(p.active)?.kind === "canvas";
      if (canvas) return; // the whiteboard takes them itself
      settle(by);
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
      trackZoomSurface(e);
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
      if (!activeRef.current || zoomPanel() || document.activeElement?.closest?.("[data-terminal]")) return false;
      if (echo("menu", by)) return !phone;
      settle(by);
      return zoomFocused.current(by, "menu");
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
