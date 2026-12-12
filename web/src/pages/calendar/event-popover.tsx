// Compact anchored detail popover shown near the clicked event while keeping the calendar visible.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
import { SmoothFold } from "@/components/ui/smooth-fold";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import type { CalendarEditScope, CalendarInfo, CalendarOccurrence } from "@/lib/api";
import {
  describeRRule,
  eventColor,
  formatEventWhen,
  formatReminderLabel,
} from "./calendar-utils";

interface EventPopoverProps {
  event: CalendarOccurrence | null;
  anchorRect: DOMRect | null;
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

function computePopoverPos(anchor: DOMRect, w: number, h: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pad = 12;
  const gap = 8;

  if (vw <= 600) {
    return {
      left: Math.max(pad, Math.round((vw - w) / 2)),
      top: Math.max(pad, Math.min(vh - h - 84, Math.round((vh - h) / 2))),
      origin: "center center",
    };
  }

  let left = anchor.left;
  let originX: "left" | "right" = "left";
  if (left + w > vw - pad) {
    left = anchor.right - w;
    originX = "right";
  }
  left = Math.max(pad, Math.min(vw - w - pad, Math.round(left)));

  const spaceBelow = vh - anchor.bottom - pad;
  const spaceAbove = anchor.top - pad;
  let top: number;
  let originY: "top" | "bottom" = "top";
  if (h + gap <= spaceBelow || spaceBelow >= spaceAbove) {
    top = Math.max(pad, Math.min(vh - h - pad, Math.round(anchor.bottom + gap)));
    originY = "top";
  } else {
    top = Math.max(pad, Math.round(anchor.top - h - gap));
    originY = "bottom";
  }

  return { left, top, origin: `${originY} ${originX}` };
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
  const open = Boolean(event && anchorRect);
  const presence = usePresence(open, EXIT_MS.pop);
  const shownEvent = useRetainedValue(event, presence.mounted);
  const shownAnchor = useRetainedValue(anchorRect, presence.mounted);
  const shownNoteTitle = useRetainedValue(open ? (noteTitle ?? null) : null, presence.mounted);
  const [confirmScope, setConfirmScope] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; origin: string }>(() =>
    anchorRect ? computePopoverPos(anchorRect, 332, 240) : { left: 12, top: 12, origin: "top left" },
  );

  useEffect(() => {
    if (open) setConfirmScope(false);
  }, [open, event?.id, event?.startAt]);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!open || !el || !shownAnchor) return;
    setPos(computePopoverPos(shownAnchor, el.offsetWidth, el.offsetHeight));
  }, [open, shownAnchor, shownEvent?.id, shownEvent?.startAt, shownNoteTitle, confirmScope]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  if (!presence.mounted || !shownEvent) return null;

  const color = eventColor(shownEvent, calMap);
  const cal = calMap.get(shownEvent.calendarId);
  const repeatText = describeRRule(shownEvent.rrule, locale);

  return createPortal(
    <>
      <div
        className="et-modal-scrim fixed inset-0 z-[65]"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={cardRef}
        className="cal-popover-card et-glass-popover"
        style={{ left: pos.left, top: pos.top, transformOrigin: pos.origin }}
        role="dialog"
        aria-label={shownEvent.title}
        {...presence.props}
      >
        {/* Top actions */}
        <div className="mb-2 flex items-start justify-between gap-3 phone:flex-col-reverse phone:gap-1">
          <div className="flex min-w-0 items-start gap-2.5 pt-0.5">
            <span
              className="mt-1.5 size-2.5 shrink-0 rounded-full"
              style={{ background: color }}
            />
            <div className="min-w-0">
              <h3 className="break-words text-base font-semibold leading-snug text-foreground">
                {shownEvent.title}
              </h3>
              {shownEvent.status === "tentative" && (
                <span className="cal-tag mt-1 inline-block">
                  Tentative
                </span>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-0.5 phone:self-end">
            <button
              type="button"
              className="cal-icon-btn"
              onClick={() => onEdit(shownEvent)}
              title="Edit event"
              aria-label="Edit event"
            >
              <Pencil className="size-3.5" />
            </button>
            <button
              type="button"
              className="cal-icon-btn"
              onClick={() => onDuplicate(shownEvent)}
              title="Duplicate event"
              aria-label="Duplicate event"
            >
              <Copy className="size-3.5" />
            </button>
            <button
              type="button"
              className="cal-icon-btn hover:!text-destructive"
              onClick={() => {
                if (shownEvent.isRecurring) setConfirmScope((v) => !v);
                else onDelete(shownEvent, "all");
              }}
              title="Delete event"
              aria-label="Delete event"
            >
              <Trash2 className="size-3.5" />
            </button>
            <button
              type="button"
              className="cal-icon-btn"
              onClick={onClose}
              title="Close"
              aria-label="Close"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>

        {/* Inline 3-option scope prompt when deleting a recurring event */}
        <SmoothFold open={confirmScope} unmountWhenClosed>
          <div className="pb-3">
            <div className="pt-1">
              <p className="mb-1 text-xs font-medium text-foreground">Delete recurring event</p>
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
                    onClick={() => onDelete(shownEvent, scope)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </SmoothFold>

        {/* Details */}
        <div className="flex flex-col gap-2 text-xs text-muted-foreground">
          <div className="cal-tabular pl-5 text-[12.5px] text-foreground/90">
            {formatEventWhen(shownEvent, locale)}
          </div>

          {repeatText && (
            <div className="flex items-center gap-2">
              <Repeat className="size-3.5 shrink-0 opacity-75" />
              <span>{repeatText}</span>
            </div>
          )}

          {shownEvent.isOverride && !repeatText && (
            <div className="flex items-center gap-2">
              <Repeat className="size-3.5 shrink-0 opacity-75" />
              <span>Modified occurrence</span>
            </div>
          )}

          {shownEvent.location && (
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 size-3.5 shrink-0 opacity-75" />
              <span className="break-words text-foreground/85">{shownEvent.location}</span>
            </div>
          )}

          {shownEvent.url && (
            <div className="flex items-center gap-2">
              <ExternalLink className="size-3.5 shrink-0 opacity-75" />
              <a
                href={shownEvent.url}
                target="_blank"
                rel="noopener noreferrer"
                className="truncate text-primary hover:underline"
              >
                {shownEvent.url.replace(/^https?:\/\//i, "")}
              </a>
            </div>
          )}

          {shownEvent.reminders.length > 0 && (
            <div className="flex items-start gap-2">
              <Bell className="mt-0.5 size-3.5 shrink-0 opacity-75" />
              <span>{shownEvent.reminders.map(formatReminderLabel).join(", ")}</span>
            </div>
          )}

          {cal && (
            <div className="flex items-center gap-2">
              <CalIcon className="size-3.5 shrink-0 opacity-75" />
              <span>{cal.name}</span>
              {cal.source === "ics" && (
                <span className="cal-tag">
                  Subscribed
                </span>
              )}
            </div>
          )}

          {(shownEvent.linkedDeck || (shownEvent.linkedNoteId && !isPhone)) && (
            <div className="mt-1 flex flex-wrap gap-1.5 pl-5">
              {shownEvent.linkedDeck && (
                <button
                  type="button"
                  className="cal-chip-btn inline-flex items-center gap-1.5"
                  onClick={() => onOpenDeck(shownEvent.linkedDeck!)}
                >
                  <BookOpen className="size-3 text-primary" />
                  <span className="max-w-[180px] truncate">{shownEvent.linkedDeck}</span>
                </button>
              )}
              {shownEvent.linkedNoteId && !isPhone && (
                <button
                  type="button"
                  className="cal-chip-btn inline-flex items-center gap-1.5"
                  onClick={() => onOpenNote(shownEvent.linkedNoteId!)}
                >
                  <FileText className="size-3 text-primary" />
                  <span className="max-w-[180px] truncate">{shownNoteTitle || "Open linked note"}</span>
                </button>
              )}
            </div>
          )}

          {shownEvent.description.trim() && (
            <p className="mt-1 max-h-28 overflow-y-auto whitespace-pre-wrap break-words pl-5 pt-1 text-[12px] leading-relaxed text-foreground/85">
              {shownEvent.description}
            </p>
          )}
        </div>
      </div>
    </>,
    document.body,
  );
}
