import { useEffect, useState, type ReactNode } from "react";
import { EXIT_MS, prefersReducedMotion, usePresence } from "@/lib/motion-presence";
import { cn } from "@/lib/utils";

export interface SmoothFoldProps {
  open: boolean;
  unmountWhenClosed?: boolean;
  className?: string;
  innerClassName?: string;
  children: ReactNode;
}

export function SmoothFold({
  open,
  unmountWhenClosed = false,
  className,
  innerClassName,
  children,
}: SmoothFoldProps) {
  const presence = usePresence(open, EXIT_MS.fold);
  const [revealed, setRevealed] = useState(open);

  if (unmountWhenClosed && !presence.mounted && revealed) {
    setRevealed(false);
  }

  useEffect(() => {
    if (!unmountWhenClosed || !open || revealed) return;
    if (prefersReducedMotion()) {
      setRevealed(true);
      return;
    }
    let raf2 = 0;
    // Double-rAF guarantees the browser commits the initial 0fr layout before transitioning to 1fr.
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setRevealed(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [open, unmountWhenClosed, revealed]);

  if (unmountWhenClosed && !presence.mounted) return null;

  const visualOpen = unmountWhenClosed ? open && revealed : open;

  return (
    <div
      className={cn("et-fold", visualOpen && "is-open", className)}
      data-state={visualOpen ? "open" : "closed"}
    >
      <div
        className={cn("et-fold-inner", innerClassName)}
        aria-hidden={!visualOpen || undefined}
        inert={!visualOpen}
      >
        {children}
      </div>
    </div>
  );
}
