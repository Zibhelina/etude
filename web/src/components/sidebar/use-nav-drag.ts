// Dragging a sidebar row to a new place. Row positions are read once per drag; the ghost moves by itself.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragGhostHandle } from "@/components/sidebar-drag-ghost";
import { rowBelow, rowMiddles, type RowMiddles } from "@/lib/drag-rows";
import { cssZoom } from "@/lib/pane-zoom";
import { moveSidebarEntry, sidebarEntryKey, type SidebarLayoutEntry, type SidebarRoute } from "@/lib/sidebar-prefs";

interface SidebarDragState {
  sourceKey: string;
  beforeKey: string | null;
  ghostTop: number;
  ghostLeft: number;
  ghostWidth: number;
  ghostLabel: string;
  ghostKind: "route" | "label" | "spacer";
  ghostRoute?: SidebarRoute;
}

function isEffectiveSidebarMove(
  entries: readonly SidebarLayoutEntry[],
  sourceKey: string,
  beforeKey: string | null,
): boolean {
  const idx = entries.findIndex((e) => sidebarEntryKey(e) === sourceKey);
  if (idx === -1) return false;
  if (beforeKey === sourceKey) return false;
  const nextEntry = entries[idx + 1];
  if (nextEntry && beforeKey === sidebarEntryKey(nextEntry)) return false;
  if (beforeKey === null && idx === entries.length - 1) return false;
  return true;
}

export function useNavDrag({ visibleEntries, navRef, isNavDraggingRef, closePeek }: {
  visibleEntries: SidebarLayoutEntry[];
  navRef: React.RefObject<HTMLElement | null>;
  isNavDraggingRef: React.RefObject<boolean>;
  closePeek(): void;
}) {
  const visibleEntriesRef = useRef(visibleEntries);
  visibleEntriesRef.current = visibleEntries;
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
  const suppressClickUntilRef = useRef(0);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [dragState, setDragState] = useState<SidebarDragState | null>(null);
  const ghostRef = useRef<DragGhostHandle>(null);

  useEffect(() => () => dragCleanupRef.current?.(), []);

  const startEntryDrag = useCallback(
    (
      e: React.PointerEvent<HTMLElement>,
      entry: SidebarLayoutEntry,
      ghostLabel: string,
    ) => {
      if (e.button !== 0) return;
      if (entry.type !== "route") return;
      if ((e.target as HTMLElement | null)?.closest("input, textarea")) return;

      const sourceKey = sidebarEntryKey(entry);
      const rowEl = rowRefs.current.get(sourceKey);
      if (!rowEl) return;
      const anchorEl = rowEl.querySelector<HTMLElement>("button") ?? rowEl;

      const pointerId = e.pointerId;
      const startX = e.clientX;
      const startY = e.clientY;
      const startRect = anchorEl.getBoundingClientRect();
      const offsetY = startY - startRect.top;
      let active = false;
      let latestBeforeKey: string | null = null;
      let navRect: DOMRect | null = null;
      let dragRaf = 0;
      let pendingY = startY;
      let hasPendingMove = false;

      // Row positions are read once per drag. Scrolling the list only shifts them; a change to the list or the
      // window measures again.
      let rows: RowMiddles | null = null;
      let measuredFor: readonly SidebarLayoutEntry[] | null = null;
      const remeasure = () => { rows = null; };
      const scrolled = () => {
        const nav = navRef.current;
        return nav ? nav.scrollTop * cssZoom(nav) : 0;
      };

      const computeBeforeKey = (clientY: number): string | null => {
        const list = visibleEntriesRef.current;
        const scroll = scrolled();
        if (!rows || measuredFor !== list) {
          measuredFor = list;
          rows = rowMiddles(list.flatMap((item) => {
            const key = sidebarEntryKey(item);
            const el = rowRefs.current.get(key);
            return el ? [{ key, rect: el.getBoundingClientRect() }] : [];
          }), scroll);
        }
        return rowBelow(rows, clientY, scroll);
      };

      const applyDragY = (clientY: number) => {
        const nav = navRef.current;
        if (nav && navRect) {
          if (clientY < navRect.top + 28) nav.scrollTop -= 8;
          else if (clientY > navRect.bottom - 28) nav.scrollTop += 8;
        }
        latestBeforeKey = computeBeforeKey(clientY);
        const ghostTop = clientY - offsetY;
        ghostRef.current?.move(ghostTop);
        setDragState((prev) =>
          prev && prev.beforeKey === latestBeforeKey
            ? prev
            : {
                sourceKey,
                beforeKey: latestBeforeKey,
                ghostTop,
                ghostLeft: startRect.left,
                ghostWidth: startRect.width,
                ghostLabel,
                ghostKind: entry.type,
                ghostRoute: entry.type === "route" ? entry.route : undefined,
              },
        );
      };

      const finish = (commitMove: boolean) => {
        if (dragRaf) {
          cancelAnimationFrame(dragRaf);
          dragRaf = 0;
        }
        hasPendingMove = false;
        navRect = null;
        dragCleanupRef.current = null;
        window.removeEventListener("pointermove", onMove, true);
        window.removeEventListener("pointerup", onUp, true);
        window.removeEventListener("pointercancel", onCancel, true);
        window.removeEventListener("blur", onCancel);
        window.removeEventListener("resize", remeasure);
        window.removeEventListener("keydown", onKey, true);
        if (active) {
          document.body.style.cursor = "";
          document.body.style.userSelect = "";
          isNavDraggingRef.current = false;
          suppressClickUntilRef.current = performance.now() + 260;
          setDragState(null);
          if (commitMove && isEffectiveSidebarMove(visibleEntriesRef.current, sourceKey, latestBeforeKey)) {
            moveSidebarEntry(sourceKey, latestBeforeKey);
          }
        }
      };

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        if (ev.pointerType === "mouse" && (ev.buttons & 1) === 0) {
          finish(active);
          return;
        }
        if (!active) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
          active = true;
          isNavDraggingRef.current = true;
          navRect = navRef.current?.getBoundingClientRect() ?? null;
          closePeek();
          document.body.style.cursor = "grabbing";
          document.body.style.userSelect = "none";
        }
        ev.preventDefault();
        pendingY = ev.clientY;
        hasPendingMove = true;
        if (!dragRaf) {
          dragRaf = requestAnimationFrame(() => {
            dragRaf = 0;
            if (!active || !hasPendingMove) return;
            hasPendingMove = false;
            applyDragY(pendingY);
          });
        }
      };

      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        if (active) latestBeforeKey = computeBeforeKey(ev.clientY);
        finish(true);
      };
      const onCancel = () => finish(false);
      const onKey = (ev: KeyboardEvent) => {
        if (active && ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          finish(false);
        }
      };

      dragCleanupRef.current?.();
      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", onUp, true);
      window.addEventListener("pointercancel", onCancel, true);
      window.addEventListener("blur", onCancel);
      window.addEventListener("resize", remeasure);
      window.addEventListener("keydown", onKey, true);
      dragCleanupRef.current = () => finish(false);
    },
    [closePeek],
  );

  // Whether showing the drop line at `dragState.beforeKey` represents an actual visual move.
  const dropIndicatorTarget = useMemo(() => {
    if (!dragState) return null;
    if (!isEffectiveSidebarMove(visibleEntries, dragState.sourceKey, dragState.beforeKey)) return null;
    return { beforeKey: dragState.beforeKey };
  }, [dragState, visibleEntries]);

  const setRowRef = useCallback((key: string, el: HTMLElement | null) => {
    if (el) rowRefs.current.set(key, el);
    else rowRefs.current.delete(key);
  }, []);

  return { dragState, ghostRef, suppressClickUntilRef, startEntryDrag, dropIndicatorTarget, setRowRef };
}
