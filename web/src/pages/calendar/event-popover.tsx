// Compact anchored detail popover shown near the clicked event while keeping the calendar visible.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Bell,
  BookOpen,
  Calendar as CalIcon,
  Copy,
  ExternalLink,
  FileText,
  MapPin,
  Pencil,
  Repeat,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CalendarEditScope, CalendarInfo, CalendarOccurrence } from "@/lib/api";
import {
  describeRRule,
  eventColor,
  formatEventWhen,
  formatReminderLabel,
} from "./calendar-utils";

interface EventPopoverProps {
  event: CalendarOccurrence;
  anchorRect: DOMRect;
  locale: string;
  calMap: Map<string, CalendarInfo>;
  noteTitle?: string | null;
  onClose: () => void;
  onEdit: (ev: CalendarOccurrence) => void;
  onDuplicate: (ev: CalendarOccurrence) => void;
  onDelete: (ev: CalendarOccurrence, scope: CalendarEditScope) => void;
  onOpenNote: (noteId: string) => void;
  onOpenDeck: (deck: string) => void;
  isPhone: boolean;
}

export function EventPopover({
  event,
  anchorRect,
  locale,
  calMap,
  noteTitle,
  onClose,
  onEdit,
  onDuplicate,
  onDelete,
  onOpenNote,
  onOpenDeck,
  isPhone,
}: EventPopoverProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [confirmScope, setConfirmScope] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({
    left: Math.max(12, Math.min(window.innerWidth - 344, anchorRect.right + 10)),
    top: Math.max(12, Math.min(window.innerHeight - 300, anchorRect.top)),
  }));

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    if (vw <= 600) {
      setPos({ left: Math.max(12, Math.round((vw - w) / 2)), top: Math.max(12, Math.min(vh - h - 84, Math.round((vh - h) / 2))) });
      return;
    }
    let left = anchorRect.right + 10;
    if (left + w > vw - 12) left = anchorRect.left - w - 10;
    if (left < 12) left = Math.max(12, Math.min(vw - w - 12, anchorRect.left));
    const top = Math.max(12, Math.min(vh - h - 12, anchorRect.top));
    setPos({ left, top });
  }, [anchorRect, confirmScope]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const color = eventColor(event, calMap);
  const cal = calMap.get(event.calendarId);
  const repeatText = describeRRule(event.rrule, locale);

  return (
    <>
      <div className="fixed inset-0 z-[65]" onClick={onClose} aria-hidden="true" />
      <div
        ref={cardRef}
        className="cal-popover-card"
        style={{ left: pos.left, top: pos.top }}
        role="dialog"
        aria-label={event.title}
      >
        {/* Top actions */}
        <div className="mb-2 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5 pt-0.5">
            <span
              className="mt-1.5 size-2.5 shrink-0 rounded-full"
              style={{ background: color }}
            />
            <div className="min-w-0">
              <h3 className="break-words text-[15px] font-semibold leading-snug text-foreground">
                {event.title}
              </h3>
              {event.status === "tentative" && (
                <span className="mt-1 inline-block rounded border border-dashed border-[var(--cal-hairline)] px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                  Tentative
                </span>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              className="cal-icon-btn !h-7 !w-7"
              onClick={() => onEdit(event)}
              title="Edit event"
              aria-label="Edit event"
            >
              <Pencil className="size-3.5" />
            </button>
            <button
              type="button"
              className="cal-icon-btn !h-7 !w-7"
              onClick={() => onDuplicate(event)}
              title="Duplicate event"
              aria-label="Duplicate event"
            >
              <Copy className="size-3.5" />
            </button>
            <button
              type="button"
              className="cal-icon-btn !h-7 !w-7 hover:!text-destructive"
              onClick={() => {
                if (event.isRecurring) setConfirmScope((v) => !v);
                else onDelete(event, "all");
              }}
              title="Delete event"
              aria-label="Delete event"
            >
              <Trash2 className="size-3.5" />
            </button>
            <button
              type="button"
              className="cal-icon-btn !h-7 !w-7"
              onClick={onClose}
              title="Close"
              aria-label="Close"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>

        {/* Inline 3-option scope prompt when deleting a recurring event */}
        {confirmScope && (
          <div className="mb-3 rounded-lg border border-[var(--cal-hairline)] bg-card p-2.5">
            <p className="mb-2 text-xs font-medium text-foreground">Delete recurring event</p>
            <div className="flex flex-col gap-1">
              {(
                [
                  ["this", "This event"],
                  ["following", "This and following"],
                  ["all", "All events"],
                ] as const
              ).map(([scope, label]) => (
                <Button
                  key={scope}
                  variant="ghost"
                  size="sm"
                  className="h-7 justify-start px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => onDelete(event, scope)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>
        )}

        {/* Details */}
        <div className="flex flex-col gap-2 text-xs text-muted-foreground">
          <div className="cal-tabular pl-5 text-[12.5px] text-foreground/90">
            {formatEventWhen(event, locale)}
          </div>

          {repeatText && (
            <div className="flex items-center gap-2">
              <Repeat className="size-3.5 shrink-0 opacity-75" />
              <span>{repeatText}</span>
            </div>
          )}

          {event.isOverride && !repeatText && (
            <div className="flex items-center gap-2">
              <Repeat className="size-3.5 shrink-0 opacity-75" />
              <span>Modified occurrence</span>
            </div>
          )}

          {event.location && (
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 size-3.5 shrink-0 opacity-75" />
              <span className="break-words text-foreground/85">{event.location}</span>
            </div>
          )}

          {event.url && (
            <div className="flex items-center gap-2">
              <ExternalLink className="size-3.5 shrink-0 opacity-75" />
              <a
                href={event.url}
                target="_blank"
                rel="noopener noreferrer"
                className="truncate text-primary hover:underline"
              >
                {event.url.replace(/^https?:\/\//i, "")}
              </a>
            </div>
          )}

          {event.reminders.length > 0 && (
            <div className="flex items-start gap-2">
              <Bell className="mt-0.5 size-3.5 shrink-0 opacity-75" />
              <span>{event.reminders.map(formatReminderLabel).join(", ")}</span>
            </div>
          )}

          {cal && (
            <div className="flex items-center gap-2">
              <CalIcon className="size-3.5 shrink-0 opacity-75" />
              <span>{cal.name}</span>
              {cal.source === "ics" && (
                <span className="rounded border border-[var(--cal-hairline)] px-1 py-0.2 text-[10px]">
                  Subscribed
                </span>
              )}
            </div>
          )}

          {(event.linkedDeck || (event.linkedNoteId && !isPhone)) && (
            <div className="mt-1 flex flex-wrap gap-1.5 pl-5">
              {event.linkedDeck && (
                <button
                  type="button"
                  className="inline-flex h-6 items-center gap-1.5 rounded-md border border-[var(--cal-hairline)] bg-card px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-[var(--cal-hover)]"
                  onClick={() => onOpenDeck(event.linkedDeck!)}
                >
                  <BookOpen className="size-3 text-primary" />
                  <span className="max-w-[180px] truncate">{event.linkedDeck}</span>
                </button>
              )}
              {event.linkedNoteId && !isPhone && (
                <button
                  type="button"
                  className="inline-flex h-6 items-center gap-1.5 rounded-md border border-[var(--cal-hairline)] bg-card px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-[var(--cal-hover)]"
                  onClick={() => onOpenNote(event.linkedNoteId!)}
                >
                  <FileText className="size-3 text-primary" />
                  <span className="max-w-[180px] truncate">{noteTitle || "Open linked note"}</span>
                </button>
              )}
            </div>
          )}

          {event.description.trim() && (
            <p className="mt-1 max-h-28 overflow-y-auto whitespace-pre-wrap break-words border-t border-[var(--cal-hairline)] pt-2 text-[12px] leading-relaxed text-foreground/85">
              {event.description}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
