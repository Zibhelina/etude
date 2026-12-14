import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isShellMoving, onShellMotion } from "@/lib/shell-motion";
import { panelWidth } from "./helpers";

/** The room the panel shares with the page beside it, including main & secondary sidebars.
 *  Updates React state only when the effective clamped panel width actually changes so sidebar animations don't re-render Ask on every pixel. */
export function usePanelRoom(panel: React.RefObject<HTMLElement | null>, desiredWidth: number): { room: number; roomRef: React.MutableRefObject<number> } {
  const [room, setRoom] = useState(() => window.innerWidth);
  const roomRef = useRef(room);
  const desiredRef = useRef(desiredWidth);
  desiredRef.current = desiredWidth;

  useLayoutEffect(() => {
    const host = panel.current?.parentElement;
    if (!host) return;
    let raf = 0;
    let committedRoom = roomRef.current;

    const sideChildren = () =>
      [...host.children].filter(
        (c): c is HTMLElement =>
          c !== panel.current &&
          (c.tagName === "ASIDE" || c.hasAttribute("data-sidebar-dock")),
      );

    const measureNow = (forceCommit = false) => {
      const side = sideChildren().reduce((n, c) => n + c.offsetWidth, 0);
      const next = Math.max(320, host.clientWidth - side);
      roomRef.current = next;
      const curClamped = panelWidth(desiredRef.current, committedRoom);
      const nextClamped = panelWidth(desiredRef.current, next);
      if (nextClamped !== curClamped || (forceCommit && !isShellMoving() && next !== committedRoom)) {
        committedRoom = next;
        setRoom(next);
      }
    };

    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        measureNow(false);
      });
    };

    measureNow(true);
    const observed = new Set<Element>();
    const ro = new ResizeObserver(schedule);
    ro.observe(host);
    const syncObserved = () => {
      for (const c of sideChildren()) {
        if (!observed.has(c)) {
          observed.add(c);
          ro.observe(c);
        }
      }
    };
    syncObserved();
    const mo = new MutationObserver(() => {
      syncObserved();
      schedule();
    });
    mo.observe(host, { childList: true });
    const offMotion = onShellMotion((moving) => {
      if (!moving) measureNow(true);
    });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      offMotion();
    };
  }, [panel]);
  return { room, roomRef };
}

/** Phones: the sheet follows the visual viewport, so the composer stays above the on-screen keyboard. */
export function useVisualViewport(enabled: boolean) {
  const [vv, setVv] = useState<{ h: number; top: number } | null>(null);
  useEffect(() => {
    const v = window.visualViewport;
    if (!enabled || !v) return setVv(null);
    const h = () => setVv({ h: v.height, top: v.offsetTop });
    h();
    v.addEventListener("resize", h);
    v.addEventListener("scroll", h);
    return () => {
      v.removeEventListener("resize", h);
      v.removeEventListener("scroll", h);
    };
  }, [enabled]);
  return vv;
}
