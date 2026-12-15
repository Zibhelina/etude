// Zoom for one Notebook pane at a time: Ctrl/⌘ + and − (and 0 for 100%) make the focused pane's contents bigger
// or smaller and leave the rest of the window as it is. Most views just get CSS zoom; a view that draws itself
// at a size (a PDF re-renders its pages) takes the keys for its pane instead, through useOwnZoom.
import { createContext, useContext, useEffect, useRef } from "react";
import { suppressScrollbar } from "./scrollbar.ts";

export type ZoomBy = 1 | -1 | 0;

// A pinch or a click on empty space needn't move the caret. Route keyboard
// and desktop menu zoom to the same surface without stealing editor focus.
let zoomSurface: HTMLElement | null = null;
export function trackZoomSurface(event: Event) {
  const el = event.target;
  zoomSurface = el instanceof Element ? el.closest<HTMLElement>("[data-agent-panel], section[data-pane]") : null;
}

export function zoomPanel() {
  const el = zoomSurface?.isConnected && !zoomSurface.closest("[inert]") ? zoomSurface : document.activeElement;
  return el?.closest("[data-agent-panel]") ?? null;
}

export function watchZoomSurface() {
  window.addEventListener("pointerdown", trackZoomSurface, true);
  window.addEventListener("focusin", trackZoomSurface, true);
  return () => {
    window.removeEventListener("pointerdown", trackZoomSurface, true);
    window.removeEventListener("focusin", trackZoomSurface, true);
    zoomSurface = null;
  };
}

/** Electron can deliver one shortcut via both the keyboard and the View menu.
 * Only pair matching commands; a reset right after a zoom is a new action. */
export function createZoomEchoGuard() {
  let last: { source: "key" | "menu"; by: ZoomBy; at: number } | undefined;
  return (source: "key" | "menu", by: ZoomBy) => {
    const at = performance.now();
    // Reset is idempotent, and another pinch can happen between two resets.
    if (by !== 0 && last && last.source !== source && last.by === by && at - last.at < 400) {
      last = undefined;
      return true;
    }
    last = { source, by, at };
    return false;
  };
}
/** A pinch (or Ctrl + scroll) going on: the size so far, relative to where it started; `end` when the fingers lift; where the pointer is. */
export type Pinch = { scale: number; end: boolean; x: number; y: number };

/** The pane a view sits in; null outside the Notebook's panes. */
export const PaneIdCtx = createContext<string | null>(null);

type Own = (by: ZoomBy | Pinch) => void;
const own = new Map<string, Own>();

/** For a view that zooms itself: its pane's zoom keys come here. Rapid pinch frames are rAF-coalesced. */
export function useOwnZoom(fn: Own): boolean {
  const pane = useContext(PaneIdCtx);
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!pane) return;
    let raf = 0;
    let pendingPinch: Pinch | null = null;
    const f: Own = (by) => {
      if (typeof by === "object" && !by.end) {
        pendingPinch = by;
        if (raf === 0) {
          raf = requestAnimationFrame(() => {
            raf = 0;
            const p = pendingPinch;
            pendingPinch = null;
            if (p) ref.current(p);
          });
        }
        return;
      }
      if (raf !== 0) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      pendingPinch = null;
      ref.current(by);
    };
    own.set(pane, f);
    return () => {
      if (raf !== 0) cancelAnimationFrame(raf);
      if (own.get(pane) === f) own.delete(pane);
    };
  }, [pane]);
  return !!pane;
}
export const ownZoom = (pane: string): Own | undefined => own.get(pane);

type PaneZoomHandler = (by: ZoomBy) => boolean;
const paneZoomHandlers = new Set<PaneZoomHandler>();

/**
 * Registers a handler for the desktop View menu's Zoom In / Zoom Out / Actual Size (`globalThis.etudePaneZoom`).
 * Multiple workspaces (Notebook, Etudex, Ask side panel) can stay mounted at once without overwriting each other:
 * the first registered handler that owns the active focus returns true.
 */
export function registerPaneZoom(fn: PaneZoomHandler): () => void {
  const g = globalThis as { etudePaneZoom?: (by: ZoomBy) => boolean };
  paneZoomHandlers.add(fn);
  if (!g.etudePaneZoom) {
    g.etudePaneZoom = (by: ZoomBy) => {
      for (const h of paneZoomHandlers) {
        if (h(by)) return true;
      }
      return false;
    };
  }
  return () => {
    paneZoomHandlers.delete(fn);
    if (paneZoomHandlers.size === 0) delete g.etudePaneZoom;
  };
}

/**
 * How much one wheel event zooms. A trackpad pinch comes as ctrl+wheel with deltaY = −100·ln(scale), so this gives
 * back the fingers' own scale; a mouse wheel's notch (50 and up, or a line) is one 10% step. Up (negative) is in.
 */
export function wheelFactor(deltaY: number, deltaMode = 0) {
  if (deltaMode === 1 || Math.abs(deltaY) >= 50) return deltaY < 0 ? 1.1 : 1 / 1.1;
  return Math.exp(-deltaY / 100);
}

/** A point on the screen tied to what's under it (a spot in a line of text, or in an element), to keep it under the pointer while the size changes. */
export type Anchor = { x: number; y: number; at: Range | Element; fx: number; fy: number };

export function anchorAt(x: number, y: number): Anchor | null {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  // In text, the line under the pointer (it reflows when the size changes, so an element's box would drift).
  const r = (document as Document & { caretRangeFromPoint?(x: number, y: number): Range | null }).caretRangeFromPoint?.(x, y);
  if (r && r.startContainer.nodeType === Node.TEXT_NODE && el.contains(r.startContainer)) {
    const b = r.getBoundingClientRect();
    if (b.height > 0 && y >= b.top - 2 && y <= b.bottom + 2) return { x, y, at: r, fx: 0, fy: (y - b.top) / b.height };
  }
  const b = el.getBoundingClientRect();
  return { x, y, at: el, fx: (x - b.left) / (b.width || 1), fy: (y - b.top) / (b.height || 1) };
}

function applyKeepAnchor(a: Anchor, boundary?: Element | null) {
  const node = a.at instanceof Range ? a.at.startContainer : a.at;
  if (!node.isConnected) return;
  if (boundary && !boundary.contains(node)) return;
  const b = a.at.getBoundingClientRect();
  let dy = b.top + a.fy * b.height - a.y;
  let dx = a.at instanceof Range ? 0 : b.left + a.fx * b.width - a.x;
  const start: Element | null = node instanceof Element ? node : node.parentElement;
  for (let p = start; p && (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5); p = p.parentElement) {
    const canY = p.scrollHeight > p.clientHeight;
    const canX = p.scrollWidth > p.clientWidth;
    if (canX || canY) {
      const cs = getComputedStyle(p);
      const sy = canY && /auto|scroll/.test(cs.overflowY);
      const sx = canX && /auto|scroll/.test(cs.overflowX);
      if (sx || sy) {
        suppressScrollbar(p);
        const t = p.scrollTop;
        const l = p.scrollLeft;
        if (sy) p.scrollTop += dy;
        if (sx) p.scrollLeft += dx;
        dy -= p.scrollTop - t;
        dx -= p.scrollLeft - l;
      }
    }
    if (p === boundary) return;
  }
  if (!boundary && (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)) {
    suppressScrollbar(document.documentElement);
    window.scrollBy(dx, dy);
  }
}

type ZoomTarget = {
  el: HTMLElement;
  start: number;
  property?: "--pane-zoom" | "--panel-zoom";
  contained?(): boolean;
  current(): boolean;
  own?: Own;
  commit(zoom: number): void;
};

/** One gesture per workbench. Capture before the CSS write, then measure the
 * reflowed anchor on the next frame so the write never forces a layout read. */
export function createWheelZoom() {
  let target: ZoomTarget | undefined;
  let scale = 1, x = 0, y = 0;
  let paint: number | undefined;
  let restore: number | undefined;
  let timer: number | undefined;
  function cancel() {
    if (paint !== undefined) cancelAnimationFrame(paint);
    if (restore !== undefined) cancelAnimationFrame(restore);
    window.clearTimeout(timer);
    paint = restore = timer = undefined;
    target = undefined;
  }
  function render() {
    paint = undefined;
    const g = target;
    if (!g?.property || !g.el.isConnected || !g.current()) return;
    const anchor = anchorAt(x, y);
    const boundary = g.contained?.() ? g.el : undefined;
    const z = g.start * scale;
    g.el.toggleAttribute("data-zoom", Math.abs(z - 1) >= 0.005);
    g.el.style.setProperty(g.property, String(z));
    if (anchor) restore = requestAnimationFrame(() => {
      restore = undefined;
      if (g.el.isConnected && g.current()) applyKeepAnchor(anchor, boundary);
    });
  }
  function settle(resetTarget?: (el: HTMLElement) => boolean) {
    const g = target;
    cancel();
    if (!g?.el.isConnected || !g.current()) return;
    if (g.own) g.own({ scale, end: true, x, y });
    else {
      // A pinch paints outside React. If a reset batches with the commit, React
      // can see 100% both before and after and skip clearing the preview.
      const z = resetTarget?.(g.el) ? 1 : g.start * scale;
      if (g.property && Math.round(z * 100) === 100) {
        g.el.style.removeProperty(g.property);
        g.el.removeAttribute("data-zoom");
      }
      g.commit(z);
    }
  }
  function move(e: WheelEvent, el: HTMLElement, begin: () => ZoomTarget) {
    if (target && (target.el !== el || !target.current())) settle();
    if (!target) {
      target = begin();
      scale = 1;
    }
    const { start, own, property } = target;
    x = e.clientX;
    y = e.clientY;
    scale = Math.min(3 / start, Math.max(0.5 / start, scale * wheelFactor(e.deltaY, e.deltaMode)));
    if (own) own({ scale, end: false, x, y });
    else if (property && paint === undefined) paint = requestAnimationFrame(render);
    window.clearTimeout(timer);
    timer = window.setTimeout(settle, 160);
  }
  return { move, settle, cancel };
}

/** What a key press asks for: Ctrl/⌘ with + or = (in), − (out), 0 (back to 100%). */
export function zoomKey(e: { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): ZoomBy | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  if (e.key === "=" || e.key === "+" || e.code === "NumpadAdd") return 1;
  if (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract") return -1;
  if (e.key === "0" || e.code === "Numpad0") return 0;
  return null;
}

/** The CSS zoom an element is drawn at (a Notebook pane can have its own). Rects come zoomed, while lengths from
 * computed styles and the translate of an overlay inside the zoom are not, so they have to be scaled between. */
export function cssZoom(el: Element): number {
  const z = (el as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom;
  if (z) return z;
  const w = (el as HTMLElement).offsetWidth;
  return w ? el.getBoundingClientRect().width / w : 1;
}
