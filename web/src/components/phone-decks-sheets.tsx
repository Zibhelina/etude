// Shared phone pieces for Decks, Browse and Stats: one bottom sheet, one picker, one error state and
// the loading rows, so every screen in the section behaves the same way.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, RotateCcw, Search, X } from "lucide-react";
import { useSheetDetent } from "@/components/phone-shell";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { cn } from "@/lib/utils";
import "@/pages/phone-decks-rework.css";

const FOCUSABLE = "button:enabled, a[href], input:enabled, textarea:enabled, select:enabled";

export function PhoneSheet({ open, onClose, title, description, action, tall, busy, children }: {
  open: boolean;
  onClose(): void;
  title: string;
  description?: ReactNode;
  /** Replaces the Done button. */
  action?: ReactNode;
  /** Keeps one height while a list inside it is filtered. */
  tall?: boolean;
  /** Holds the sheet open while a change is being saved. */
  busy?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const close = () => { if (!busy) onClose(); };
  const presence = usePresence(open, EXIT_MS.drawer);
  const sheet = useSheetDetent({ open, onClose: close });
  const dialog = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    dialog.current?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [open]);
  if (!presence.mounted || typeof document === "undefined") return null;
  const closing = presence.closing ? "" : undefined;
  return createPortal(
    <div
      ref={dialog}
      tabIndex={-1}
      className="fixed inset-0 z-50 outline-none"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
      onKeyDown={(e) => {
        if (e.defaultPrevented || e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        } else if (e.key === "Tab") {
          const all = e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE);
          const first = all[0], last = all[all.length - 1];
          if (!first || e.target === e.currentTarget || e.target === (e.shiftKey ? first : last)) {
            e.preventDefault();
            (e.shiftKey ? last : first)?.focus();
          }
        }
      }}
    >
      <div className="m-scrim-in score-scrim absolute inset-0" data-state={presence.state} data-closing={closing} onClick={close} />
      <div
        ref={sheet.ref}
        className={cn("m-glass-sheet-in score-sheet pdr-sheet", tall && "is-tall")}
        data-state={presence.state}
        data-closing={closing}
        onAnimationEnd={presence.onAnimationEnd}
        style={presence.closing ? undefined : sheet.style}
        {...sheet.handlers}
      >
        <div data-grab className="pdr-sheet-grab"><span /></div>
        <div data-grab className="pdr-sheet-head">
          <div className="min-w-0">
            <h2>{title}</h2>
            {description && <p>{description}</p>}
          </div>
          {action ?? <button type="button" disabled={busy} onClick={close}>{t("decks.common.done")}</button>}
        </div>
        <div className="pdr-sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function PhoneSearch({ value, onChange, label, clearLabel }: { value: string; onChange(v: string): void; label: string; clearLabel: string }) {
  return (
    <div className="pdr-search">
      <Search className="size-[17px] shrink-0" aria-hidden />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} autoComplete="off" spellCheck={false} enterKeyHint="search" />
      {value && <button type="button" aria-label={clearLabel} onClick={() => onChange("")}><X className="size-4" /></button>}
    </div>
  );
}

export type PickOption = { value: string; label: string; depth?: number; note?: string; muted?: boolean };

/** One choice from a list. Long lists get a search field. */
export function PhonePickSheet({ open, onClose, title, options, value, onPick, searchLabel }: {
  open: boolean;
  onClose(): void;
  title: string;
  options: PickOption[];
  value: string;
  onPick(value: string): void;
  searchLabel?: string;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  useEffect(() => { if (!open) setQ(""); }, [open]);
  const words = q.trim().toLowerCase();
  const shown = useMemo(
    () => words ? options.filter((o) => o.label.toLowerCase().includes(words) || o.value.toLowerCase().includes(words)) : options,
    [options, words],
  );
  const searchable = Boolean(searchLabel) && options.length > 8;
  return (
    <PhoneSheet open={open} onClose={onClose} title={title} tall={searchable}>
      {searchable && <PhoneSearch value={q} onChange={setQ} label={searchLabel!} clearLabel={t("editor.common.clearSearch")} />}
      <PhoneOptionList
        label={title}
        options={shown}
        value={value}
        onPick={(v) => {
          onPick(v);
          onClose();
        }}
      />
      {!shown.length && <p className="pdr-sheet-empty">{t("decks.detail.noMatchesTitle")}</p>}
    </PhoneSheet>
  );
}

export function PhoneOptionList({ label, options, value, onPick }: { label: string; options: PickOption[]; value: string; onPick(value: string): void }) {
  return (
    <div className="pdr-options" role="listbox" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="option"
          aria-selected={o.value === value}
          data-muted={o.muted || undefined}
          style={{ paddingInlineStart: `${10 + Math.min(6, o.depth ?? 0) * 16}px` }}
          onClick={() => {
            haptic("selection");
            onPick(o.value);
          }}
        >
          <span>{o.label}</span>
          {o.note && <small>{o.note}</small>}
          {o.value === value && <Check className="size-4 shrink-0" aria-hidden />}
        </button>
      ))}
    </div>
  );
}

/** A screen or section that failed to load, with a way to try again. */
export function PhoneLoadError({ title, message, onRetry, children }: { title: string; message?: string | null; onRetry(): void; children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="pdr-state" role="alert">
      <h2>{title}</h2>
      {message && <p>{message}</p>}
      <div className="pdr-state-actions">
        <button type="button" className="pdr-btn is-primary" onClick={() => { haptic("light"); onRetry(); }}>
          <RotateCcw className="size-4" aria-hidden />{t("settings.common.tryAgain")}
        </button>
        {children}
      </div>
    </div>
  );
}

const WIDTHS = [72, 54, 83, 61, 76, 58, 68];

/** Loading rows that match the list they stand in for: with a cover for decks, without one for cards. */
export function PhoneListSkeleton({ rows = 6, thumb, label }: { rows?: number; thumb?: boolean; label: string }) {
  return (
    <div className="pdr-skeleton" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i}>
          {thumb && <span className="m-shimmer size-12 shrink-0 rounded-[var(--et-r-control)]" />}
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="m-shimmer h-[15px] rounded-[var(--et-r-micro)]" style={{ width: `${WIDTHS[i % WIDTHS.length]}%` }} />
            <span className="m-shimmer h-[11px] w-28 rounded-[var(--et-r-micro)]" />
          </span>
          <span className="m-shimmer h-[13px] w-9 shrink-0 rounded-[var(--et-r-micro)]" />
        </div>
      ))}
    </div>
  );
}
