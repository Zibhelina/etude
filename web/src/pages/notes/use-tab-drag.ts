import { useEffect, useRef, useState } from "react";
import { t as tr } from "@/lib/i18n";
import { dropPage, moveGroup, moveTab, setRatio, type TabDrop, type TabGroup } from "@/lib/note-layout";
import { beginShellMotion } from "@/lib/shell-motion";
import { windowStore } from "@/lib/window-store";
import { tabDisplay, GROUP_DRAG, hitTabDrop, LAYOUT_KEY, type PanelDrop, type TabDragView } from "./helpers";
import { groupLabel } from "./note-tabs";
import type { NotebookTree } from "./use-notebook-tree";
import type { WorkspaceLayout } from "./use-workspace-layout";

export function useTabDrag(workspace: WorkspaceLayout, notebook: NotebookTree) {
  const { phone, layoutRef, setLayout, captureAllScrolls, splitResizingRef, writes } = workspace;
  const { listRef } = notebook;
  // Dragging a tab: to reorder it, to another pane's tabs or middle, or to a pane's edge to split it.
  const [tabDrag, setTabDrag] = useState<TabDragView | null>(null);
  const lastDropZoneRef = useRef<TabDragView["zone"]>(null);
  const lastDropLineRef = useRef<TabDragView["line"]>(null);
  if (!tabDrag) {
    lastDropZoneRef.current = null;
    lastDropLineRef.current = null;
  } else {
    if (tabDrag.zone) lastDropZoneRef.current = tabDrag.zone;
    if (tabDrag.line) lastDropLineRef.current = tabDrag.line;
  }
  const dragEnded = useRef(0);
  const tabDragCleanupRef = useRef<(() => void) | null>(null);
  const splitResizeCleanupRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      tabDragCleanupRef.current?.();
      splitResizeCleanupRef.current?.();
    },
    [],
  );
  /** Follows the pointer with a tab (one of a pane's, or a chat's from the side panel) until it's dropped. */
  const runTabDrag = (pane: string | null, note: string, label: string, e: { clientX: number; clientY: number }, apply: (drop: TabDrop | PanelDrop) => void) => {
    tabDragCleanupRef.current?.();
    const sx = e.clientX;
    const sy = e.clientY;
    let on = false;
    let moveRaf = 0;
    let pendingPt: { x: number; y: number } | null = null;
    let hit: Pick<TabDragView, "drop" | "zone" | "line" | "tint" | "into"> = { drop: null, zone: null, line: null };
    const flushMove = () => {
      if (moveRaf) {
        cancelAnimationFrame(moveRaf);
        moveRaf = 0;
      }
      const pt = pendingPt;
      pendingPt = null;
      if (!pt) return;
      hit = hitTabDrop(layoutRef.current, pane, note, pt.x, pt.y);
      setTabDrag({ pane: pane ?? "", note, label, x: pt.x, y: pt.y, tint: undefined, into: undefined, ...hit });
    };
    const detach = () => {
      if (moveRaf) {
        cancelAnimationFrame(moveRaf);
        moveRaf = 0;
      }
      pendingPt = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      document.body.classList.remove("note-tab-dragging");
      if (tabDragCleanupRef.current === detach) tabDragCleanupRef.current = null;
    };
    const move = (ev: PointerEvent) => {
      if (!on) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
        on = true;
        document.body.classList.add("note-tab-dragging");
      }
      pendingPt = { x: ev.clientX, y: ev.clientY };
      if (!moveRaf) moveRaf = requestAnimationFrame(flushMove);
    };
    const end = (ok: boolean) => {
      if (ok && on && pendingPt) {
        const pt = pendingPt;
        pendingPt = null;
        hit = hitTabDrop(layoutRef.current, pane, note, pt.x, pt.y);
      }
      detach();
      setTabDrag(null);
      if (!on) return;
      dragEnded.current = performance.now();
      const drop = hit.drop;
      if (ok && drop) apply(drop);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      end(false);
    };
    tabDragCleanupRef.current = detach;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
  };
  const startTabDrag = (pane: string, note: string, e: React.PointerEvent<HTMLElement>) => {
    if (phone || e.button !== 0) return;
    const n = listRef.current?.find((x) => x.id === note);
    const label = n ? tabDisplay(n) : tr("notes.kind.page");
    runTabDrag(pane, note, label, e, (drop) => {
      if (drop === "panel") return;
      captureAllScrolls();
      void writes.ready([note]).then((ok) => ok && setLayout((l) => moveTab(l, pane, note, drop) ?? l));
    });
  };
  /** A group dragged by its label: along the strip, or onto another pane's tabs or page. */
  const startGroupDrag = (pane: string, g: TabGroup, e: React.PointerEvent<HTMLElement>) => {
    if (phone || e.button !== 0) return;
    runTabDrag(pane, GROUP_DRAG + g.id, groupLabel(g), e, (drop) => {
      if (drop === "panel" || "side" in drop) return;
      captureAllScrolls();
      void writes.ready(g.tabs).then((ok) => ok && setLayout((l) => moveGroup(l, pane, g.id, drop) ?? l));
    });
  };

  // Dragging the line between two panes resizes them; double-click puts it back in the middle.
  const area = useRef<HTMLDivElement>(null);
  const startResize = (bar: { path: string; dir: "row" | "col"; x: number; y: number; w: number; h: number }, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !area.current) return;
    e.preventDefault();
    splitResizeCleanupRef.current?.();
    const endMotion = beginShellMotion();
    splitResizingRef.current = true;
    const C = area.current.getBoundingClientRect();
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Pointer capture may already have ended.
    }
    el.dataset.on = "";
    document.body.classList.add("note-split-resizing", bar.dir === "row" ? "is-row" : "is-col");
    const size = bar.dir === "row" ? bar.w * C.width : bar.h * C.height;
    const min = Math.min(0.45, 220 / Math.max(size, 1));
    let resizeRaf = 0;
    let pendingRatio: number | null = null;
    const commitRatio = () => {
      resizeRaf = 0;
      const next = pendingRatio;
      pendingRatio = null;
      if (next !== null) setLayout((l) => ({ ...l, root: setRatio(l.root, bar.path, next) }));
    };
    const move = (ev: PointerEvent) => {
      const f = bar.dir === "row" ? ((ev.clientX - C.left) / C.width - bar.x) / bar.w : ((ev.clientY - C.top) / C.height - bar.y) / bar.h;
      pendingRatio = Math.max(min, Math.min(1 - min, f));
      if (!resizeRaf) resizeRaf = requestAnimationFrame(commitRatio);
    };
    const up = () => {
      if (resizeRaf) {
        cancelAnimationFrame(resizeRaf);
        resizeRaf = 0;
      }
      splitResizingRef.current = false;
      if (pendingRatio !== null) {
        const next = pendingRatio;
        pendingRatio = null;
        setLayout((l) => {
          const updated = { ...l, root: setRatio(l.root, bar.path, next) };
          windowStore.set(LAYOUT_KEY, JSON.stringify(updated));
          return updated;
        });
      } else {
        windowStore.set(LAYOUT_KEY, JSON.stringify(layoutRef.current));
      }
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      delete el.dataset.on;
      document.body.classList.remove("note-split-resizing", "is-row", "is-col");
      endMotion();
      if (splitResizeCleanupRef.current === up) splitResizeCleanupRef.current = null;
    };
    splitResizeCleanupRef.current = up;
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  // A page dragged out of the sidebar onto the pages opens there: in a pane's tabs, its middle, or at an edge as a new pane.
  const outside = phone
    ? undefined
    : {
        hit: (nid: string, x: number, y: number) => {
          const h = hitTabDrop(layoutRef.current, null, nid, x, y);
          return h.drop ? h : null;
        },
        drop: (nid: string, d: TabDrop) => {
          captureAllScrolls();
          void writes.ready([nid]).then((ok) => ok && setLayout((l) => dropPage(l, nid, d) ?? l));
        },
      };

  return { tabDrag, lastDropZoneRef, lastDropLineRef, dragEnded, area, startTabDrag, startGroupDrag, startResize, outside };
}

export type TabDrag = ReturnType<typeof useTabDrag>;
