import { useEffect, useLayoutEffect, useRef, type PointerEvent } from "react";
import { useDb, type DatabaseProperty } from "../shared";
import { followPointer } from "../pointer-drag";

/** Draws a column's new width while its edge is dragged, and saves it on release. */
export function useColumnResize(p: DatabaseProperty) {
  const { view, setView } = useDb();
  const live = useDb("cells");
  const head = useRef<HTMLDivElement>(null);
  const stopResize = useRef<(() => void) | undefined>(undefined);
  const savedWidth = view.widths?.[p.id];
  // The width drawn during a drag gives way as soon as the saved one renders, so undo and resets show through.
  const clearDrawnWidth = () => {
    head.current?.closest<HTMLElement>(".db-grid")?.style.removeProperty("--col-" + p.id);
  };
  useLayoutEffect(clearDrawnWidth, [savedWidth, p.id]);
  useEffect(() => () => stopResize.current?.(), []);

  const startResize = (e: PointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget,
      el = handle.parentElement!,
      grid = el.closest<HTMLElement>(".db-grid")!;
    const start = e.clientX,
      before = el.offsetWidth,
      ratio = before / el.getBoundingClientRect().width;
    const widthAt = (x: number) => Math.min(720, Math.max(96, Math.round(before + (x - start) * ratio)));
    const draw = (width: number) => grid.style.setProperty("--col-" + p.id, width + "px");
    handle.setPointerCapture(e.pointerId);
    stopResize.current?.();
    stopResize.current = followPointer(
      handle,
      e,
      (spot) => draw(widthAt(spot.x)),
      (spot) => {
        const width = spot && spot.reach > 0 ? widthAt(spot.x) : before;
        if (width === before) return clearDrawnWidth();
        draw(width);
        setView({ widths: { ...live.view.widths, [p.id]: width } });
        // A refused change never renders a new width, so drop the drawn one shortly after.
        requestAnimationFrame(() => requestAnimationFrame(clearDrawnWidth));
      },
    );
  };

  return { head, startResize };
}
