import { useId, useLayoutEffect, useRef, useState } from "react";

interface CalendarLayoutInput {
  isPhone: boolean;
}

export function useCalendarLayout({ isPhone }: CalendarLayoutInput) {
  // Semantic container breakpoint booleans so resizing never triggers pixel-by-pixel Calendar re-renders.
  const shellRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const panelId = useId();
  type CalBreakpoints = {
    narrowRail: boolean;
    narrowPlanner: boolean;
    compactSearch: boolean;
    compactHeading: boolean;
    compactWeek: boolean;
    compactMonth: boolean;
    wideEnoughToPersistView: boolean;
  };
  const computeBp = (sw: number, mw: number): CalBreakpoints => ({
    narrowRail: sw <= 900,
    narrowPlanner: sw <= 1080,
    compactSearch: sw <= 880,
    compactHeading: sw <= 460 || (sw > 740 && sw < 980),
    compactWeek: mw < 600,
    compactMonth: mw < 560,
    wideEnoughToPersistView: sw > 680,
  });
  const [bp, setBp] = useState<CalBreakpoints>(() => {
    const init = typeof window !== "undefined" ? window.innerWidth : 1200;
    return computeBp(init, init);
  });
  const prevOverlayRef = useRef<boolean | null>(null);
  const prevPlannerOverlayRef = useRef<boolean | null>(null);

  useLayoutEffect(() => {
    const shell = shellRef.current;
    const main = mainRef.current;
    if (!shell) return;
    let sw = Math.round(shell.getBoundingClientRect().width);
    let mw = main ? Math.round(main.getBoundingClientRect().width) : sw;
    const commit = () => {
      if (sw <= 0 && mw <= 0) return;
      const next = computeBp(sw || 1200, (mw || sw) || 1200);
      setBp((prev) =>
        prev.narrowRail === next.narrowRail &&
        prev.narrowPlanner === next.narrowPlanner &&
        prev.compactSearch === next.compactSearch &&
        prev.compactHeading === next.compactHeading &&
        prev.compactWeek === next.compactWeek &&
        prev.compactMonth === next.compactMonth &&
        prev.wideEnoughToPersistView === next.wideEnoughToPersistView
          ? prev
          : next,
      );
    };
    commit();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const inlineSize = entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
        const w = Math.round(inlineSize);
        if (w <= 0) continue;
        if (entry.target === shell) sw = w;
        else if (entry.target === main) mw = w;
      }
      commit();
    });
    ro.observe(shell);
    if (main) ro.observe(main);
    return () => ro.disconnect();
  }, []);

  const isRailOverlay = bp.narrowRail;
  const isPlannerOverlay = bp.narrowPlanner;
  const isCompactSearch = bp.compactSearch;
  const isCompactHeading = isPhone || bp.compactHeading;
  const isCompactWeek = isPhone || bp.compactWeek;
  const isCompactMonth = isPhone || bp.compactMonth;
  return { prevOverlayRef, prevPlannerOverlayRef, isRailOverlay, isPlannerOverlay, bp, isCompactWeek, shellRef, isCompactSearch, isCompactHeading, panelId, mainRef, isCompactMonth };
}
