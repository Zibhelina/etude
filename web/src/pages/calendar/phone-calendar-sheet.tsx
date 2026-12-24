import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Search } from "lucide-react";
import type { CalendarOccurrence } from "@/lib/api";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { useSheetDetent } from "@/components/phone-shell";
import { PhoneCalendars, type PhoneCalendarsProps } from "./phone-calendars";
import { dateFormat, formatClock24, fromDayKey } from "./calendar-utils";

export function phoneEventWhen(ev: CalendarOccurrence, locale: string, allDay: string): string {
  const start = ev.allDay ? fromDayKey(ev.startAt) : new Date(ev.startAt);
  const day = dateFormat(locale, { weekday: "short", month: "short", day: "numeric" }).format(start);
  if (ev.allDay) return `${day} · ${allDay}`;
  const end = new Date(ev.endAt);
  const clock = (d: Date) => formatClock24(d.getHours() * 60 + d.getMinutes());
  return end > start ? `${day} · ${clock(start)} – ${clock(end)}` : `${day} · ${clock(start)}`;
}

export function CalendarPhoneSheet({
  open,
  moreMenu,
  onSearch,
  onClose,
  ...bodyProps
}: { open: boolean; moreMenu?: React.ReactNode; onSearch: () => void; onClose: () => void } & PhoneCalendarsProps) {
  const { t } = useI18n();
  const presence = usePresence(open, EXIT_MS.drawer);
  const sheet = useSheetDetent({ open, onClose });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const openMenuOrDialog = document.querySelector(
        '[role="menu"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"])',
      );
      if (openMenuOrDialog) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!presence.mounted || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="cal-phone-sheet fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-label={t("calendar.filters")}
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
        className="m-glass-sheet-in score-sheet cal-p-sheet absolute inset-x-0 bottom-0"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onAnimationEnd={presence.onAnimationEnd}
        style={presence.closing ? undefined : sheet.style}
        {...sheet.handlers}
      >
        <div data-grab className="cal-p-sheet-grab" aria-hidden="true" />
        <header data-grab className="cal-p-sheet-bar">
          <span>{moreMenu}</span>
          <h2>{t("calendar.filters")}</h2>
          <span>
            <button
              type="button"
              className="cal-p-text-btn is-strong"
              onClick={() => {
                haptic("soft");
                onClose();
              }}
            >
              {t("editor.common.done")}
            </button>
          </span>
        </header>
        <div className="cal-p-sheet-body">
          <button type="button" className="cal-p-search is-button" onClick={onSearch}>
            <Search className="size-4" aria-hidden="true" />
            <span>{t("calendar.search.placeholder")}</span>
          </button>
          <PhoneCalendars {...bodyProps} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
