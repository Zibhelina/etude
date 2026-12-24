import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/lib/i18n";
import { haptic } from "@/lib/haptics";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { useSheetDetent } from "@/components/phone-shell";

/** Titled Home bottom sheet: heading and Done on one line, open content below. */
export function HomeSheet({ open, onClose, title, children }: {
  open: boolean;
  onClose(): void;
  title: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const presence = usePresence(open, EXIT_MS.drawer);
  const sheet = useSheetDetent({ open, onClose });
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prior = document.activeElement;
    dialogRef.current?.focus({ preventScroll: true });
    return () => {
      if (prior instanceof HTMLElement && prior.isConnected) prior.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);

  if (!presence.mounted || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 outline-none"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-state={presence.state}
      data-closing={presence.closing ? "" : undefined}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
    >
      <div
        className="m-scrim-in score-scrim absolute inset-0"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onClick={presence.closing ? undefined : onClose}
      />
      <div
        ref={sheet.ref}
        className="m-glass-sheet-in score-sheet home-phone-root absolute! inset-x-0 bottom-0 flex max-h-[82dvh] flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t px-5 pb-[max(34px,env(safe-area-inset-bottom))]"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onAnimationEnd={presence.onAnimationEnd}
        style={presence.closing ? undefined : sheet.style}
        {...sheet.handlers}
      >
        <div data-grab className="flex h-6 shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing">
          <span className="h-1 w-9 rounded-full bg-foreground/22" />
        </div>
        <header className="home-cust-bar is-start shrink-0">
          <h2 data-grab className="cursor-grab touch-none truncate active:cursor-grabbing">{title}</h2>
          <button
            type="button"
            className="home-cust-btn"
            onClick={() => {
              haptic("light");
              onClose();
            }}
          >
            {t("decks.common.done")}
          </button>
        </header>
        <div className="-mx-5 min-h-0 flex-1 overflow-y-auto overscroll-contain px-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
