import { useCallback, useEffect, useRef } from "react";
import { isWebTab } from "@/lib/web-tabs";
import { findPane, nextZoom, paneZoom, setPaneZoom } from "@/lib/note-layout";
import { anchorAt, keepAnchor, ownZoom, wheelFactor, zoomKey, type ZoomBy } from "@/lib/pane-zoom";
import type { NotebookTree } from "./use-notebook-tree";
import type { WorkspaceLayout, WorkspaceNavigation } from "./use-workspace-layout";

export function useWorkspaceZoom(workspace: WorkspaceLayout, notebook: NotebookTree, navigation: WorkspaceNavigation) {
  const { phone, activeRef, layoutRef, setLayout } = workspace;
  const { byIdRef } = notebook;
  const { focusPane } = navigation;
  // Zoom just the focused pane (Ctrl/⌘ + − 0), apart from the rest of the window. The desktop app's View menu asks
  // through globalThis.etudePaneZoom and zooms the whole window when it answers false (another screen, a phone).
  const zoomPane = useCallback((pane: string, by: ZoomBy) => setLayout((l) => (findPane(l.root, pane) ? setPaneZoom(l, pane, nextZoom(paneZoom(findPane(l.root, pane)), by)) : l)), []);
  const zoomFocused = useRef<(by: ZoomBy, from: "key" | "menu") => boolean>(() => false);
  zoomFocused.current = (by, from) => {
    if (phone || !activeRef.current) return false;
    const p = findPane(layoutRef.current.root, layoutRef.current.focus);
    if (!p) return false;
    const kind = p.active ? byIdRef.current.get(p.active)?.kind : undefined;
    const own = ownZoom(p.id);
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
      // In the Ask side panel the keys are the window's.
      if ((e.target as HTMLElement | null)?.closest?.("[data-agent-panel]")) return;
      const p = findPane(layoutRef.current.root, layoutRef.current.focus);
      const canvas = !!p?.active && byIdRef.current.get(p.active)?.kind === "canvas";
      keyAt = performance.now();
      if (canvas) return; // the whiteboard takes them itself
      if (zoomFocused.current(by, "key")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", key, true);
    // A pinch on a trackpad (Ctrl + scroll to the page) zooms the pane under the fingers, smoothly: the size changes
    // on the pane at once and goes into the layout when the fingers rest. A whiteboard pinches itself.
    let pinch: { pane: string; el: HTMLElement; start: number; scale: number; own: boolean; timer: number; x: number; y: number } | null = null;
    const settle = () => {
      if (!pinch) return;
      const { pane, start, scale, own, x, y } = pinch;
      pinch = null;
      if (own) ownZoom(pane)?.({ scale, end: true, x, y });
      else setLayout((l) => setPaneZoom(l, pane, start * scale));
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey || e.metaKey || phone || !activeRef.current) return;
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("section[data-pane]");
      if (!el) return;
      const pane = el.dataset.pane!;
      const p = findPane(layoutRef.current.root, pane);
      if (!p || (p.active && byIdRef.current.get(p.active)?.kind === "canvas")) return;
      e.preventDefault();
      if (pinch && pinch.pane !== pane) settle();
      if (!pinch) {
        if (layoutRef.current.focus !== pane) focusPane(pane);
        pinch = { pane, el, start: paneZoom(p), scale: 1, own: !!ownZoom(pane), timer: 0, x: e.clientX, y: e.clientY };
      }
      const g = pinch;
      g.x = e.clientX;
      g.y = e.clientY;
      g.scale = Math.min(3 / g.start, Math.max(0.5 / g.start, g.scale * wheelFactor(e.deltaY, e.deltaMode)));
      if (g.own) ownZoom(pane)?.({ scale: g.scale, end: false, x: g.x, y: g.y });
      else if (!(p.active && isWebTab(p.active))) {
        // The size changes around the pointer: what's under it stays under it, as in a browser.
        const a = anchorAt(g.x, g.y);
        const z = g.start * g.scale;
        if (Math.abs(z - 1) < 0.005) g.el.removeAttribute("data-zoom");
        else g.el.setAttribute("data-zoom", "");
        g.el.style.setProperty("--pane-zoom", String(z));
        keepAnchor(a);
      }
      clearTimeout(g.timer);
      g.timer = window.setTimeout(settle, 160);
    };
    window.addEventListener("wheel", wheel, { passive: false, capture: true });
    // The menu's Zoom In/Out/Actual Size; a key press this page already took counts as done.
    const g = globalThis as { etudePaneZoom?: (by: ZoomBy) => boolean };
    g.etudePaneZoom = (by) => {
      if (!activeRef.current || document.activeElement?.closest?.("[data-agent-panel]")) return false;
      if (performance.now() - keyAt < 400) return !phone;
      const done = zoomFocused.current(by, "menu");
      if (done) menuAt = performance.now();
      return done;
    };
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("wheel", wheel, { capture: true });
      if (pinch) clearTimeout(pinch.timer), settle();
      delete g.etudePaneZoom;
    };
  }, [phone]);

  return zoomPane;
}
