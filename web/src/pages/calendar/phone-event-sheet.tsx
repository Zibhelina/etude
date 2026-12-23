// Phone event detail: a bottom sheet with completion, linked deck and note, edit, duplicate and a confirmed delete.
import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, Copy, Trash2 } from "lucide-react";
import type { CalendarEditScope, CalendarInfo, CalendarOccurrence } from "@/lib/api";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useRetainedValue } from "@/lib/motion-presence";
import { addDaysKey, dayKey, formatClock24, formatDurationCompact, fromDayKey } from "./calendar-utils";
import { CalSheet, CheckBox, popCheck, reminderText, repeatText } from "./phone-ui";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="cal-p-row">
      <span>{label}</span>
      <span className="cal-p-row-value">{children}</span>
    </div>
  );
}

const minuteOfDay = (iso: string) => {
  const d = new Date(iso);
  return d.getHours() * 60 + d.getMinutes();
};

export function PhoneEventSheet({
  event,
  locale,
  calMap,
  noteTitle,
  done,
  onToggleDone,
  onClose,
  onEdit,
  onDuplicate,
  onDelete,
  onOpenNote,
  onOpenDeck,
}: {
  event: CalendarOccurrence | null;
  locale: string;
  calMap: Map<string, CalendarInfo>;
  noteTitle?: string | null;
  done: boolean;
  onToggleDone: () => void;
  onClose: () => void;
  onEdit: (ev: CalendarOccurrence) => void;
  onDuplicate: (ev: CalendarOccurrence) => void;
  onDelete: (ev: CalendarOccurrence, scope: CalendarEditScope) => Promise<void>;
  onOpenNote: (noteId: string) => void;
  onOpenDeck: (deck: string) => void;
}) {
  const { t } = useI18n();
  const ev = useRetainedValue(event);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setConfirming(false);
    setBusy(false);
    setError(null);
  }, [event]);

  if (!ev) return null;

  const cal = calMap.get(ev.calendarId);
  const dateFmt = new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric" });
  const startDay = ev.allDay ? ev.startAt : dayKey(new Date(ev.startAt));
  const endDay = ev.allDay ? addDaysKey(ev.endAt, -1) : dayKey(new Date(ev.endAt));
  const mins = ev.allDay ? 0 : Math.round((Date.parse(ev.endAt) - Date.parse(ev.startAt)) / 60_000);
  const spansDays = endDay > startDay && (ev.allDay || mins >= 1440);
  const dateText = dateFmt.format(fromDayKey(startDay)) + (spansDays ? ` – ${dateFmt.format(fromDayKey(endDay))}` : "");
  const repeat = repeatText(ev.rrule, startDay, locale, t) ?? (ev.isOverride ? t("calendar.event.modified") : null);
  const labels = [
    cal?.name,
    cal?.source === "ics" ? t("calendar.event.subscribed") : "",
    ev.status === "tentative" ? t("calendar.event.tentative") : "",
  ].filter(Boolean);

  const remove = async (scope: CalendarEditScope) => {
    if (busy) return;
    haptic("warning");
    setBusy(true);
    setError(null);
    try {
      await onDelete(ev, scope);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const scopes: [CalendarEditScope, string][] = ev.isRecurring
    ? [
        ["this", t("calendar.scope.this")],
        ["following", t("calendar.scope.following")],
        ["all", t("calendar.scope.all")],
      ]
    : [["all", t("editor.common.delete")]];

  return (
    <CalSheet
      open={event !== null}
      onClose={onClose}
      title={confirming ? t("calendar.event.delete") : t("calendar.event.details")}
      leading={
        confirming ? null : (
          <button type="button" className="cal-p-text-btn" onClick={() => { haptic("light"); onEdit(ev); }}>
            {t("editor.common.edit")}
          </button>
        )
      }
      trailing={
        <button type="button" className="cal-p-text-btn is-strong" onClick={onClose}>
          {t("editor.common.done")}
        </button>
      }
    >
      <h3 className="cal-p-detail-title">{ev.title}</h3>
      {confirming ? (
        <div className="cal-p-confirm" inert={busy} aria-busy={busy}>
          <p>{ev.isRecurring ? t("calendar.event.deleteRecurringBody") : t("calendar.event.deleteBody")}</p>
          {error && <p role="alert" className="cal-p-error">{error}</p>}
          {scopes.map(([scope, label]) => (
            <button key={scope} type="button" className="cal-p-btn is-danger" onClick={() => void remove(scope)}>
              {label}
            </button>
          ))}
          <button type="button" className="cal-p-btn" onClick={() => setConfirming(false)}>
            {t("editor.common.cancel")}
          </button>
        </div>
      ) : (
        <>
          {labels.length > 0 && <p className="cal-p-detail-label">{labels.join(" · ")}</p>}
          <button
            type="button"
            role="checkbox"
            aria-checked={done}
            className="cal-p-row is-check"
            data-check-row
            onClick={(e) => {
              haptic("medium");
              popCheck(e.currentTarget, !done);
              onToggleDone();
            }}
          >
            <span data-check-label>{done ? t("calendar.event.completed") : t("calendar.event.markComplete")}</span>
            <CheckBox />
          </button>
          <Row label={t("calendar.event.date")}>{dateText}</Row>
          <Row label={t("calendar.event.time")}>
            {ev.allDay
              ? t("calendar.allDay")
              : mins > 0
                ? `${formatClock24(minuteOfDay(ev.startAt))} – ${formatClock24(minuteOfDay(ev.endAt))} · ${formatDurationCompact(mins)}`
                : formatClock24(minuteOfDay(ev.startAt))}
          </Row>
          {repeat && <Row label={t("calendar.event.repeat")}>{repeat}</Row>}
          {ev.location && <Row label={t("calendar.event.location")}>{ev.location}</Row>}
          {ev.reminders.length > 0 && (
            <Row label={t("calendar.event.reminders")}>{ev.reminders.map((m) => reminderText(m, t)).join(", ")}</Row>
          )}
          {ev.linkedDeck && (
            <button type="button" className="cal-p-row" onClick={() => onOpenDeck(ev.linkedDeck!)}>
              <span>{t("calendar.event.linkedDeck")}</span>
              <span className="cal-p-row-value"><b>{ev.linkedDeck}</b><ChevronRight className="size-4" aria-hidden="true" /></span>
            </button>
          )}
          {ev.linkedNoteId && (
            <button type="button" className="cal-p-row" onClick={() => onOpenNote(ev.linkedNoteId!)}>
              <span>{t("calendar.event.linkedNote")}</span>
              <span className="cal-p-row-value"><b>{noteTitle || t("calendar.event.openNote")}</b><ChevronRight className="size-4" aria-hidden="true" /></span>
            </button>
          )}
          {ev.url && (
            <a className="cal-p-row" href={ev.url} target="_blank" rel="noopener noreferrer">
              <span>{t("calendar.event.link")}</span>
              <span className="cal-p-row-value"><b>{ev.url.replace(/^https?:\/\//i, "")}</b><ChevronRight className="size-4" aria-hidden="true" /></span>
            </a>
          )}
          {ev.description.trim() && <p className="cal-p-detail-notes">{ev.description}</p>}
          <div className="cal-p-actions">
            <button type="button" className="cal-p-btn" onClick={() => { haptic("light"); onDuplicate(ev); }}>
              <Copy className="size-4" aria-hidden="true" />
              {t("editor.common.duplicate")}
            </button>
            <button type="button" className="cal-p-btn is-danger" onClick={() => { haptic("light"); setConfirming(true); }}>
              <Trash2 className="size-4" aria-hidden="true" />
              {t("editor.common.delete")}
            </button>
          </div>
        </>
      )}
    </CalSheet>
  );
}
