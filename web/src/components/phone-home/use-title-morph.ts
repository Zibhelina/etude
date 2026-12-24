import { useEffect, useRef, useState } from "react";
import type { HomeSummary } from "@/lib/home";

interface TitleMorphInput {
  summary: HomeSummary | null;
  loading: boolean;
}

export function useTitleMorph({ summary, loading }: TitleMorphInput) {
  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const h1Ref = useRef<HTMLHeadingElement>(null);
  const navTitleRef = useRef<HTMLSpanElement>(null);
  const [folded, setFolded] = useState(false);
  const [morphReady, setMorphReady] = useState(false);

  const summaryState = summary?.state ?? null;

  useEffect(() => {
    const syncMorph = () => {
      const root = rootRef.current;
      const h1 = h1Ref.current;
      const navTitle = navTitleRef.current;
      const bar = navTitle?.parentElement;
      if (!root || !h1 || !bar) {
        setMorphReady(false);
        return;
      }
      const hR = h1.getBoundingClientRect();
      const bR = bar.getBoundingClientRect();
      if (!hR.width || !bR.width) return;
      const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
      const hCx0 = hR.left + hR.width / 2;
      const hCy0 = hR.top + scrollY + hR.height / 2;
      const navCx = bR.left + bR.width / 2;
      const navCy = bR.top + bR.height / 2;
      root.style.setProperty("--home-title-dx", `${(hCx0 - navCx).toFixed(2)}px`);
      root.style.setProperty("--home-title-dy", `${(hCy0 - navCy).toFixed(2)}px`);
      setMorphReady(true);
    };
    const update = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const c = Math.min(1, Math.max(0, y / 64));
      rootRef.current?.style.setProperty("--phone-collapse", String(c));
      rootRef.current?.style.setProperty("--phone-overscroll", `${Math.min(0, y)}px`);
      setFolded(c >= 0.85);
    };
    update();
    const raf = requestAnimationFrame(syncMorph);
    const ro = typeof ResizeObserver !== "undefined" && rootRef.current
      ? new ResizeObserver(syncMorph)
      : null;
    if (ro && rootRef.current) ro.observe(rootRef.current);
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener("scroll", update);
    };
  }, [loading, summaryState]);
  return { rootRef, morphReady, folded, navTitleRef, headerRef, h1Ref };
}
