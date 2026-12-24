// Reusable flexible resize, alignment, and horizontal column-width-sharing hook & attributes for
// non-image blocks (equations, code blocks, callouts) matching NoteImage's directional handles,
// 1:1 column divider tracking, soft preset snapping, live dimension pill, and double-click reset.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MutableRefObject, type RefObject } from "react";
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { cssZoom } from "@/lib/pane-zoom";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import {
  columnWeightsFromWidths,
  computeBlockResize,
  normalizeImageAlign,
  normalizeImageHeight,
  normalizeImageWidth,
  type BlockResizeEdge,
  type BlockResizeResult,
  type ImageAlign,
  type RowColumnsContext,
} from "./image-resize-math";

const BLOCK_LAYOUT_EVENT = "etude:note-img-layout";

export const RESIZABLE_BLOCK_TYPES = new Set(["mathBlock", "codeBlock", "callout"]);

const BLOCK_WIDTH_ATTR = {
  default: null,
  parseHTML: (el: HTMLElement) => normalizeImageWidth(el.getAttribute("data-width")),
  renderHTML: (attrs: Record<string, unknown>) => {
    const w = normalizeImageWidth(attrs.width);
    return w != null ? { "data-width": String(w) } : {};
  },
};

const BLOCK_ALIGN_ATTR = {
  default: null,
  parseHTML: (el: HTMLElement) => normalizeImageAlign(el.getAttribute("data-align")),
  renderHTML: (attrs: Record<string, unknown>) => {
    const a = normalizeImageAlign(attrs.align);
    return a ? { "data-align": a } : {};
  },
};

const BLOCK_HEIGHT_ATTR = {
  default: null,
  parseHTML: (el: HTMLElement) => normalizeImageHeight(el.getAttribute("data-height")),
  renderHTML: (attrs: Record<string, unknown>) => {
    const h = normalizeImageHeight(attrs.height);
    return h != null ? { "data-height": String(h) } : {};
  },
};

export const BLOCK_BOX_ATTRS = {
  width: BLOCK_WIDTH_ATTR,
  align: BLOCK_ALIGN_ATTR,
};

export const BLOCK_BOX_WITH_HEIGHT_ATTRS = {
  width: BLOCK_WIDTH_ATTR,
  height: BLOCK_HEIGHT_ATTR,
  align: BLOCK_ALIGN_ATTR,
};

export interface UseFlexibleBlockResizeOptions {
  editor: Editor;
  getPos: (() => number | undefined) | boolean;
  attrs: Record<string, unknown>;
  updateAttributes: (patch: Record<string, unknown>) => void;
  editable: boolean;
  minWidth?: number;
  allowHeight?: boolean;
  minHeight?: number;
  maxHeight?: number;
  /** Optional element measured when dragging the bottom height edge (defaults to frameRef). */
  heightTargetRef?: RefObject<HTMLElement | null>;
}

export interface FlexibleBlockResizeState {
  wrapRef: MutableRefObject<HTMLDivElement | null>;
  frameRef: MutableRefObject<HTMLDivElement | null>;
  align: ImageAlign;
  savedWidth: number | null;
  savedHeight: number | null;
  displayWidth: number | null;
  displayHeight: number | null;
  resizing: boolean;
  frameStyle: CSSProperties | undefined;
  sideHandles: React.ReactNode;
  bottomHandle: React.ReactNode;
  badge: React.ReactNode;
  handles: React.ReactNode;
}

export function useFlexibleBlockResize({
  editor,
  getPos,
  attrs,
  updateAttributes,
  editable,
  minWidth = 160,
  allowHeight = false,
  minHeight = 80,
  maxHeight,
  heightTargetRef,
}: UseFlexibleBlockResizeOptions): FlexibleBlockResizeState {
  const { t } = useI18n();
  const savedWidth = normalizeImageWidth(attrs.width);
  const savedHeight = allowHeight ? normalizeImageHeight(attrs.height) : null;
  const align: ImageAlign = normalizeImageAlign(attrs.align) ?? "left";

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [live, setLive] = useState<BlockResizeResult | null>(null);
  const [liveEdge, setLiveEdge] = useState<BlockResizeEdge | null>(null);

  useEffect(() => () => dragCleanupRef.current?.(), []);

  useLayoutEffect(() => {
    window.dispatchEvent(new Event(BLOCK_LAYOUT_EVENT));
  }, [align, savedWidth, savedHeight]);

  const displayWidth = live && liveEdge !== "bottom" ? live.width : savedWidth;
  const displayHeight = allowHeight ? (live && liveEdge === "bottom" ? live.height : savedHeight) : null;
  const resizing = Boolean(live);

  const widthTitle = t("notes.editor.resize.widthTitle");
  const heightTitle = t("notes.editor.resize.heightTitle");

  const startResize = (edge: BlockResizeEdge) => (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!editable || e.button !== 0) return;
    if (edge === "bottom" && !allowHeight) return;
    e.preventDefault();
    e.stopPropagation();
    dragCleanupRef.current?.();

    const frame = frameRef.current;
    const block = wrapRef.current;
    if (!frame || !block) return;

    const handle = e.currentTarget;
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {}

    const z = cssZoom(frame) || 1;
    const col = block.getBoundingClientRect().width / z || 720;
    const rect = frame.getBoundingClientRect();
    const w0 = rect.width / z;
    const hTarget = heightTargetRef?.current ?? frame;
    const h0 = hTarget.getBoundingClientRect().height / z || 120;
    const x0 = e.clientX;
    const y0 = e.clientY;

    const colCandidate = block.parentElement?.parentElement;
    const myColEl = colCandidate?.classList.contains("note-col") ? colCandidate : null;
    const rowEl = myColEl?.parentElement?.classList.contains("note-cols") ? myColEl.parentElement : null;
    const colEls = rowEl ? Array.from(rowEl.querySelectorAll<HTMLElement>(":scope > .note-col")) : [];
    const myColIndex = myColEl ? colEls.indexOf(myColEl) : -1;
    const isHorizontalRow =
      colEls.length >= 2 &&
      myColIndex >= 0 &&
      Math.abs(colEls[0].getBoundingClientRect().top - colEls[1].getBoundingClientRect().top) <= 12;

    const savedColInline = isHorizontalRow ? colEls.map((c) => c.style.getPropertyValue("--col-w")) : [];
    const rowColumns: RowColumnsContext | null = isHorizontalRow
      ? {
          widths: colEls.map((c) => c.getBoundingClientRect().width / z),
          index: myColIndex,
          contentWidths: colEls.map((c, idx) => {
            if (idx === myColIndex) return w0;
            const f = c.querySelector<HTMLElement>(".note-img-frame, .note-block-frame");
            return f ? f.getBoundingClientRect().width / z : null;
          }),
        }
      : null;

    const restoreColInline = () => {
      if (!isHorizontalRow) return;
      colEls.forEach((c, i) => {
        if (savedColInline[i]) c.style.setProperty("--col-w", savedColInline[i]);
        else c.style.removeProperty("--col-w");
      });
    };

    let moved = false;
    let cancelled = false;
    let latest: BlockResizeResult | null = null;
    let lastClientX = x0;
    let lastClientY = y0;
    const cursorClass = edge === "bottom" ? "note-resizing-y" : "note-resizing-x";
    setLiveEdge(edge);
    document.body.classList.add(cursorClass, "note-resizing-img");

    const applyAt = (clientX: number, clientY: number, altKey: boolean) => {
      lastClientX = clientX;
      lastClientY = clientY;
      if (Math.abs(clientX - x0) > 2 || Math.abs(clientY - y0) > 2) moved = true;
      const res = computeBlockResize({
        edge,
        align,
        startWidth: w0,
        startHeight: h0,
        dx: (clientX - x0) / z,
        dy: (clientY - y0) / z,
        columnWidth: col,
        rowColumns,
        minWidth,
        minHeight,
        maxHeight,
        snap: !altKey,
      });
      latest = res;
      if (isHorizontalRow && edge !== "bottom") {
        if (res.columnWidths) {
          const weights = columnWeightsFromWidths(res.columnWidths);
          colEls.forEach((c, i) => {
            const w = weights[i];
            if (w != null) c.style.setProperty("--col-w", String(w));
            else c.style.removeProperty("--col-w");
          });
        } else {
          restoreColInline();
        }
      }
      setLive(res);
    };

    let moveRaf = 0;
    let pendingMove: { x: number; y: number; altKey: boolean } | null = null;
    const flushMove = () => {
      moveRaf = 0;
      const pt = pendingMove;
      pendingMove = null;
      if (pt) applyAt(pt.x, pt.y, pt.altKey);
    };

    const move = (ev: PointerEvent) => {
      pendingMove = { x: ev.clientX, y: ev.clientY, altKey: ev.altKey };
      if (!moveRaf) moveRaf = requestAnimationFrame(flushMove);
    };

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        cancelled = true;
        finish();
        return;
      }
      if (ev.key === "Alt" && moved) {
        if (pendingMove) flushMove();
        applyAt(lastClientX, lastClientY, ev.altKey);
      }
    };

    const cleanup = () => {
      if (moveRaf) {
        cancelAnimationFrame(moveRaf);
        moveRaf = 0;
      }
      pendingMove = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
      document.body.classList.remove(cursorClass, "note-resizing-img");
      restoreColInline();
      try {
        if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
      } catch {}
      dragCleanupRef.current = null;
    };

    const cancel = () => {
      cancelled = true;
      finish();
    };

    const finish = () => {
      if (!cancelled && pendingMove) flushMove();
      cleanup();
      if (!cancelled && latest && moved && editor.isEditable && !editor.isDestroyed) {
        if (edge === "bottom") {
          updateAttributes({ height: latest.height });
        } else {
          const effCol = latest.effectiveColumnWidth;
          const fillsCol = latest.width >= Math.round(effCol) - 2;
          const nextWidth = fillsCol ? null : latest.width;
          const nodePos = typeof getPos === "function" ? getPos() : undefined;
          if (latest.columnWidths && isHorizontalRow && typeof nodePos === "number" && nodePos >= 0 && nodePos < editor.state.doc.content.size) {
            const { doc, selection } = editor.state;
            const targetNode = doc.nodeAt(nodePos);
            const $pos = doc.resolve(nodePos);
            const rowPos =
              $pos.parent.type.name === "column" && $pos.depth >= 2 && $pos.node($pos.depth - 1).type.name === "columns"
                ? $pos.before($pos.depth - 1)
                : -1;
            const rowNode = rowPos >= 0 ? doc.nodeAt(rowPos) : null;
            if (targetNode && rowNode && rowNode.type.name === "columns" && rowNode.childCount === latest.columnWidths.length) {
              const weights = columnWeightsFromWidths(latest.columnWidths);
              const tr = editor.state.tr;
              let cPos = rowPos + 1;
              rowNode.forEach((colNode, _offset, i) => {
                const nextColW = weights[i] ?? null;
                if ((colNode.attrs.width ?? null) !== nextColW) {
                  tr.setNodeMarkup(cPos, undefined, { ...colNode.attrs, width: nextColW });
                }
                cPos += colNode.nodeSize;
              });
              tr.setNodeMarkup(nodePos, undefined, { ...targetNode.attrs, width: nextWidth });
              if (selection instanceof NodeSelection && selection.from === nodePos) {
                try {
                  tr.setSelection(NodeSelection.create(tr.doc, nodePos));
                } catch {}
              }
              editor.view.dispatch(tr);
            } else {
              updateAttributes({ width: nextWidth });
            }
          } else {
            updateAttributes({ width: nextWidth });
          }
        }
      }
      setLive(null);
      setLiveEdge(null);
      window.dispatchEvent(new Event(BLOCK_LAYOUT_EVENT));
    };

    dragCleanupRef.current = cancel;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
  };

  const resetWidth = (e: React.MouseEvent) => {
    if (!editable) return;
    e.preventDefault();
    e.stopPropagation();
    updateAttributes({ width: null });
  };

  const resetHeight = (e: React.MouseEvent) => {
    if (!editable || !allowHeight) return;
    e.preventDefault();
    e.stopPropagation();
    updateAttributes({ height: null });
  };

  const stopMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const stopClick = (e: React.MouseEvent) => {
    e.stopPropagation();
  };

  const sideHandles = editable ? (
    <>
      <span
        contentEditable={false}
        draggable={false}
        role="separator"
        aria-orientation="vertical"
        aria-label={widthTitle}
        title={widthTitle}
        className={cn("note-block-rs note-block-rs-l", liveEdge === "left" && "is-active")}
        onMouseDown={stopMouseDown}
        onClick={stopClick}
        onPointerDown={startResize("left")}
        onDoubleClick={resetWidth}
      />
      <span
        contentEditable={false}
        draggable={false}
        role="separator"
        aria-orientation="vertical"
        aria-label={widthTitle}
        title={widthTitle}
        className={cn("note-block-rs note-block-rs-r", liveEdge === "right" && "is-active")}
        onMouseDown={stopMouseDown}
        onClick={stopClick}
        onPointerDown={startResize("right")}
        onDoubleClick={resetWidth}
      />
    </>
  ) : null;

  const bottomHandle =
    editable && allowHeight ? (
      <span
        contentEditable={false}
        draggable={false}
        role="separator"
        aria-orientation="horizontal"
        aria-label={heightTitle}
        title={heightTitle}
        className={cn("note-block-rs note-block-rs-b", liveEdge === "bottom" && "is-active")}
        onMouseDown={stopMouseDown}
        onClick={stopClick}
        onPointerDown={startResize("bottom")}
        onDoubleClick={resetHeight}
      />
    ) : null;

  const badge = live ? (
    <div className="note-block-badge" contentEditable={false} aria-live="polite">
      {liveEdge === "bottom" && live.height != null
        ? `${live.width} × ${live.height}`
        : `${live.width}px · ${live.percent}%`}
    </div>
  ) : null;

  const handles = (
    <>
      {sideHandles}
      {bottomHandle}
      {badge}
    </>
  );

  const frameStyle: CSSProperties | undefined = displayWidth != null ? { width: `${displayWidth}px` } : undefined;

  return {
    wrapRef,
    frameRef,
    align,
    savedWidth,
    savedHeight,
    displayWidth,
    displayHeight,
    resizing,
    frameStyle,
    sideHandles,
    bottomHandle,
    badge,
    handles,
  };
}
