import { useEffect, useRef, useState } from "react";
import { startDragResize } from "@/lib/drag-resize";

interface DrawerWidthInput {
  tablet: boolean;
}

export function useDrawerWidth({ tablet }: DrawerWidthInput) {
  // The card drawer's width: dragged by its left edge via rAF DOM updates, remembered per device size, double-click resets.
  const drawerRef = useRef<HTMLElement>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [pageWidth, setPageWidth] = useState(() => (typeof window !== "undefined" ? window.innerWidth : 0));
  const widthKey = `etude.browse.drawer.${tablet ? "tablet" : "desktop"}`;
  const readSavedW = (key: string) => {
    try { return Number(localStorage.getItem(key)) || null; } catch { return null; }
  };
  const [savedW, setSavedW] = useState<number | null>(() => readSavedW(widthKey));
  useEffect(() => setSavedW(readSavedW(widthKey)), [widthKey]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const sync = () => setPageWidth(root.clientWidth);
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(root);
    return () => ro.disconnect();
  }, []);
  const minW = 372;
  const maxW = Math.max(minW, pageWidth - 400);
  const split = pageWidth >= 860;
  const clampDrawerW = (w: number) => Math.round(Math.min(maxW, Math.max(minW, w)));
  const drawerW = split ? clampDrawerW(savedW ?? (pageWidth < 1140 ? minW : 432)) : pageWidth;
  const setDrawerW = (w: number | null) => {
    const clamped = w == null ? null : clampDrawerW(w);
    setSavedW(clamped);
    try { clamped == null ? localStorage.removeItem(widthKey) : localStorage.setItem(widthKey, String(clamped)); } catch {}
  };
  const resizeCleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => resizeCleanup.current?.(), []);
  const startResize = (e: React.PointerEvent) => {
    if (e.button > 0) return;
    e.preventDefault();
    resizeCleanup.current?.();
    const drawer = drawerRef.current;
    const startW = drawer?.offsetWidth || drawerW;
    document.body.classList.add("browse-resizing");
    const applyDom = (w: number) => {
      if (drawer) drawer.style.width = `${w}px`;
    };
    resizeCleanup.current = startDragResize({
      pointerId: e.pointerId,
      startCoord: e.clientX,
      startSize: startW,
      direction: -1,
      cursor: "col-resize",
      clamp: clampDrawerW,
      onFrame: applyDom,
      onCommit: (w) => {
        resizeCleanup.current = null;
        document.body.classList.remove("browse-resizing");
        setDrawerW(w);
      },
      onCancel: () => {
        resizeCleanup.current = null;
        document.body.classList.remove("browse-resizing");
        if (drawer) drawer.style.width = `${drawerW}px`;
      },
      onCleanup: () => {
        resizeCleanup.current = null;
        document.body.classList.remove("browse-resizing");
      },
    });
  };
  return { resizeCleanup, rootRef, split, drawerRef, drawerW, minW, maxW, startResize, setDrawerW };
}
