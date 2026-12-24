import { useEffect, useState, type ReactNode, type RefObject } from "react";
import type { ItemRowData } from "@/components/item-editor";

export const DESKTOP_ROW = 66;
export const PHONE_ROW = 94;
export const VIRTUALIZE_THRESHOLD = 100;
const VIRTUAL_OVERSCAN = 12;

/** The table's rows. Long lists draw only what's in view, so scrolling re-renders the rows and not the page around them. */
export function BrowseRows({ scroller: scrollerRef, items, rowHeight, children }: { scroller: RefObject<HTMLElement | null>; items: ItemRowData[]; rowHeight: number; children(row: ItemRowData): ReactNode }) {
  const virtualize = items.length > VIRTUALIZE_THRESHOLD;
  const [virtScroll, setVirtScroll] = useState({ top: 0, height: 800 });
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!virtualize || !scroller) return;
    let raf = 0;
    const sync = () => {
      raf = 0;
      const top = scroller.scrollTop;
      const height = scroller.clientHeight || 800;
      setVirtScroll((prev) =>
        Math.abs(prev.top - top) < rowHeight / 2 && prev.height === height ? prev : { top, height },
      );
    };
    const schedule = () => {
      if (raf === 0) raf = requestAnimationFrame(sync);
    };
    sync();
    scroller.addEventListener("scroll", schedule, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    ro?.observe(scroller);
    return () => {
      if (raf !== 0) cancelAnimationFrame(raf);
      scroller.removeEventListener("scroll", schedule);
      ro?.disconnect();
    };
  }, [scrollerRef, virtualize, rowHeight]);
  const start = virtualize ? Math.max(0, Math.floor(virtScroll.top / rowHeight) - VIRTUAL_OVERSCAN) : 0;
  const end = virtualize ? Math.min(items.length, Math.ceil((virtScroll.top + virtScroll.height) / rowHeight) + VIRTUAL_OVERSCAN) : items.length;
  const above = start * rowHeight, below = Math.max(0, (items.length - end) * rowHeight);
  // Spacers only set height. A colSpan would recreate columns hidden by container queries.
  return (
    <>
      {above > 0 && <tr aria-hidden><td style={{ height: above }} /></tr>}
      {(virtualize ? items.slice(start, end) : items).map(children)}
      {below > 0 && <tr aria-hidden><td style={{ height: below }} /></tr>}
    </>
  );
}
