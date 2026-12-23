// The sheet frame used by the phone Ask history and attachment sheets.
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, Search, X } from "lucide-react";
import { useSheetDetent } from "@/components/phone-shell";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { cn } from "@/lib/utils";

export interface AskViewport {
  height: number;
  top: number;
  keyboardOpen: boolean;
}

export function PhoneAskSheet({ open, onClose, onBack, backLabel, title, tall, vp, children, ...rest }: {
  open: boolean;
  onClose(): void;
  /** Shows a back chevron on the left of the title bar. */
  onBack?(): void;
  backLabel?: string;
  title: string;
  tall?: boolean;
  vp: AskViewport;
  children: ReactNode;
} & Record<`data-${string}`, string | boolean | undefined>) {
  const { t } = useI18n();
  const presence = usePresence(open, EXIT_MS.drawer);
  const sheet = useSheetDetent({ open, onClose, expandable: !tall });
  const dialog = useRef<HTMLDivElement>(null);
  const escape = useRef(onClose);
  escape.current = onBack ?? onClose;
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    dialog.current?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [open]);
  if (!presence.mounted || typeof document === "undefined") return null;
  return createPortal(
    <div
      {...rest}
      ref={dialog}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
      className="m-ask-sheet-host fixed inset-x-0 z-50 outline-none"
      style={{ top: vp.top, height: vp.keyboardOpen ? vp.height : "100dvh" }}
      onKeyDown={(e) => {
        if (e.defaultPrevented || e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.preventDefault();
          escape.current();
        } else if (e.key === "Tab") {
          const stops = [...e.currentTarget.querySelectorAll<HTMLElement>("button:enabled, input:enabled")].filter((el) => el.tabIndex >= 0);
          const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
          if (stops.length && (e.target === e.currentTarget || e.target === edge)) {
            e.preventDefault();
            (e.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
          }
        }
      }}
    >
      <div
        className="m-scrim-in score-scrim absolute inset-0"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onClick={presence.closing ? undefined : onClose}
      />
      <div
        ref={sheet.ref}
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onAnimationEnd={presence.onAnimationEnd}
        style={presence.closing || tall ? undefined : sheet.style}
        {...sheet.handlers}
        className={cn("m-glass-sheet-in score-sheet m-ac-sheet m-ask-sheet", tall && "is-tall")}
      >
        <div data-grab className="shrink-0 cursor-grab touch-none pt-3 pb-1 active:cursor-grabbing">
          <div className="mb-2 flex justify-center">
            <span className="h-1 w-9 rounded-full bg-foreground/22" />
          </div>
          <header className="m-ac-bar">
            {onBack ? (
              <button type="button" aria-label={backLabel} onClick={onBack} className="m-ask-sheet-back">
                <ChevronLeft className="size-5" strokeWidth={2} />
              </button>
            ) : (
              <span />
            )}
            <h2>{title}</h2>
            <button
              type="button"
              className="m-ac-done"
              onClick={() => {
                haptic("light");
                onClose();
              }}
            >
              {t("decks.common.done")}
            </button>
          </header>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function PhoneAskSearch({ value, onChange, label, placeholder }: { value: string; onChange(v: string): void; label: string; placeholder: string }) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="m-ac-search-wrap shrink-0">
      <div className="m-ac-search">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          ref={input}
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          placeholder={placeholder}
          aria-label={label}
          enterKeyHint="search"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        {value && (
          <button
            type="button"
            aria-label={t("market.search.clear")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange("");
              input.current?.focus();
            }}
            className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground active:bg-foreground/10 active:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

export function PhoneAskSkeleton({ rows, label }: { rows: number; label: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-5 pt-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex flex-col gap-2">
          <span className="m-shimmer h-4 rounded-full" style={{ width: `${[74, 58, 82, 49, 66][i % 5]}%` }} />
          <span className="m-shimmer h-3 rounded-full" style={{ width: `${[32, 44, 27, 38, 30][i % 5]}%` }} />
        </div>
      ))}
    </div>
  );
}
