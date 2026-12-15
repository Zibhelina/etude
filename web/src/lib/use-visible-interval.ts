import { useEffect, useEffectEvent } from "react";

/** Presentation only. Resume from the clock immediately after a hidden tab becomes visible. */
export function useVisibleInterval(callback: () => void, ms: number, enabled = true) {
  const tick = useEffectEvent(callback);
  useEffect(() => {
    if (!enabled) return;
    let timer: number | undefined;
    const start = () => { timer = window.setInterval(tick, ms); };
    const visibility = () => {
      if (document.hidden) {
        window.clearInterval(timer);
        timer = undefined;
      } else if (timer === undefined) {
        tick();
        start();
      }
    };
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [ms, enabled]);
}
