// Resizing a block in a page (cards, decks): drag a side edge for the width (the block stays centred) and the
// bottom edge for the height (taller content scrolls inside). Both are kept on the block; double-click an edge
// to go back to automatic. Sizes are px; the width never goes past the page column.
import { useEffect, useRef, useState } from "react";
import { cssZoom } from "@/lib/pane-zoom";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { followPointer, type PointerSpot } from "./database/pointer-drag.ts";

export const RESIZE_ATTRS = {
  width: { default: null, parseHTML: (el: HTMLElement) => Number(el.dataset.width) || null, renderHTML: (a: Record<string, unknown>) => (a.width ? { "data-width": String(a.width) } : {}) },
  height: { default: null, parseHTML: (el: HTMLElement) => Number(el.dataset.height) || null, renderHTML: (a: Record<string, unknown>) => (a.height ? { "data-height": String(a.height) } : {}) },
};

const MIN_W = 280;
const MIN_H = 110;

/** The box's style: its width (centred) and, when set, a fixed height for the frame inside. */
export function useResizable(attrs: { width?: number | null; height?: number | null }, update: (a: { width?: number | null; height?: number | null }) => void) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<{ width?: number | null; height?: number | null } | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanupRef.current?.(), []);
  const width = live?.width !== undefined ? live.width : attrs.width ?? null;
  const height = live?.height !== undefined ? live.height : attrs.height ?? null;

  const start = (edge: "left" | "right" | "bottom") => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = box.current;
    if (!el) return;
    cleanupRef.current?.();
    const z = cssZoom(el) || 1;
    const column = ((el.parentElement?.getBoundingClientRect().width ?? 720 * z) / z) || 720;
    const r = el.getBoundingClientRect();
    const frameH = el.querySelector<HTMLElement>(".note-cards-frame")?.getBoundingClientRect().height ?? r.height;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const w0 = r.width / z;
    const h0 = frameH / z;
    const cursor = edge === "bottom" ? "note-resizing-y" : "note-resizing-x";
    document.body.classList.add(cursor);
    const sizeAt = (spot: PointerSpot): { width?: number | null; height?: number | null } => {
      if (edge === "bottom") return { height: Math.round(Math.max(MIN_H, Math.min(2000, h0 + (spot.y - y0) / z))) };
      // Centred, so each side moves by the drag and the width changes by twice that.
      const d = ((edge === "right" ? spot.x - x0 : x0 - spot.x) / z) * 2;
      const w = Math.round(Math.max(MIN_W, Math.min(column, w0 + d)));
      return { width: w >= column - 4 ? null : w };
    };
    let moved = false;
    const finish = () => {
      document.body.classList.remove(cursor);
      cleanupRef.current = null;
    };
    const stop = followPointer(window, e, (spot) => {
      moved = true;
      setLive(sizeAt(spot));
    }, (spot) => {
      finish();
      if (spot && (moved || spot.x !== x0 || spot.y !== y0)) update(sizeAt(spot));
      setLive(null);
    });
    cleanupRef.current = () => {
      stop();
      finish();
    };
  };

  const handles = (
    <>
      <span contentEditable={false} className="note-rs note-rs-l" onPointerDown={start("left")} onDoubleClick={() => update({ width: null })} title={t("notes.editor.resize.widthTitle")} />
      <span contentEditable={false} className="note-rs note-rs-r" onPointerDown={start("right")} onDoubleClick={() => update({ width: null })} title={t("notes.editor.resize.widthTitle")} />
      <span contentEditable={false} className={cn("note-rs note-rs-b", height && "is-set")} onPointerDown={start("bottom")} onDoubleClick={() => update({ height: null })} title={t("notes.editor.resize.heightTitle")} />
    </>
  );
  return { box, width, height, handles, resizing: !!live };
}
