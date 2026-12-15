import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Horizontally scrollable session status rail below the composer, with edge fade when overflowing. */
export function ComposerControlsBar({
  left,
  right,
  hasLeft,
  onBlankClick,
  dimmed,
}: {
  left: React.ReactNode;
  right: React.ReactNode;
  hasLeft: boolean;
  onBlankClick: (e: React.MouseEvent) => void;
  dimmed?: boolean;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<{ l: boolean; r: boolean }>({ l: false, r: false });

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    let raf = 0;
    const measure = () => {
      const realOverflow = el.scrollWidth - el.clientWidth > 4;
      const l = realOverflow && el.scrollLeft > 3;
      const r = realOverflow && el.scrollLeft + el.clientWidth < el.scrollWidth - 3;
      setOver((prev) => (prev.l === l && prev.r === r ? prev : { l, r }));
    };
    const scheduleMeasure = () => {
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          measure();
        });
      }
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || el.scrollWidth <= el.clientWidth + 4) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        el.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    };
    measure();
    el.addEventListener("scroll", scheduleMeasure, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: false });
    const ro = new ResizeObserver(scheduleMeasure);
    ro.observe(el);
    for (const c of el.children) ro.observe(c);
    const mo = new MutationObserver(() => {
      ro.disconnect();
      ro.observe(el);
      for (const c of el.children) ro.observe(c);
      scheduleMeasure();
    });
    mo.observe(el, { childList: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      el.removeEventListener("scroll", scheduleMeasure);
      el.removeEventListener("wheel", onWheel);
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  return (
    <div className={cn("achat-ctl is-below", dimmed && "pointer-events-none opacity-45")} onClick={onBlankClick}>
      <div
        ref={stripRef}
        data-agent-ctl-scroll
        className={cn("achat-ctl-scroll", over.l && "fade-l", over.r && "fade-r")}
        onClick={onBlankClick}
      >
        {left}
      </div>
      {hasLeft && <span aria-hidden className="achat-ctl-sep" />}
      <div className="achat-ctl-meta">{right}</div>
    </div>
  );
}

