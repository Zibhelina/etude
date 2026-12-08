// Upgraded Agenda / Schedule view combining local calendar events, deck Exam deadlines,
// and Kanban Board tasks, with filter chips, past toggle, and .ics export.
import { useMemo, useState } from "react";
import { ChevronRight, Download, MapPin, Plus, Repeat } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { agendaDay } from "@/lib/agenda";
import type { AgendaItem, CalendarInfo, CalendarOccurrence } from "@/lib/api";
import {
  EXAM_COLOR,
  TASK_COLOR,
  addDaysKey,
  dayKey,
  eventColor,
  formatShortTime,
  isPastOccurrence,
  safeTag,
} from "./calendar-utils";

type Filter = "all" | "event" | "exam" | "task";
type GroupId = "overdue" | "today" | "week" | "later" | "past";

type UnifiedRow =
  | { kind: "event"; key: string; date: string; sortMs: number; title: string; color: string; event: CalendarOccurrence }
  | { kind: "exam"; key: string; date: string; sortMs: number; title: string; color: string; item: Extract<AgendaItem, { kind: "exam" }> }
  | { kind: "task"; key: string; date: string; sortMs: number; title: string; color: string; item: Extract<AgendaItem, { kind: "task" }> };

const GROUP_LABELS: [GroupId, string][] = [
  ["overdue", "Overdue"],
  ["today", "Today"],
  ["week", "Next 7 days"],
  ["later", "Later"],
  ["past", "Past"],
];

interface AgendaViewProps {
  locale: string;
  todayKey: string;
  events: CalendarOccurrence[];
  agendaItems: AgendaItem[];
  calMap: Map<string, CalendarInfo>;
  showPast: boolean;
  onTogglePast: (next: boolean) => void;
  onClickEvent: (ev: CalendarOccurrence, rect: DOMRect) => void;
  onOpenAgendaItem: (item: AgendaItem) => void;
  onExportCalendarIcs: () => void;
  onExportAgendaIcs: (kind?: "exam" | "task") => void;
  onNewEvent: () => void;
  isPhone: boolean;
}

export function AgendaView({
  locale,
  todayKey,
  events,
  agendaItems,
  calMap,
  showPast,
  onTogglePast,
  onClickEvent,
  onOpenAgendaItem,
  onExportCalendarIcs,
  onExportAgendaIcs,
  onNewEvent,
  isPhone,
}: AgendaViewProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const tag = safeTag(locale);
  const nowMs = Date.now();
  const weekEnd = addDaysKey(todayKey, 7);

  const groups = useMemo(() => {
    const rows: UnifiedRow[] = [];
    if (filter === "all" || filter === "event") {
      for (const ev of events) {
        const dKey = ev.allDay ? ev.startAt : dayKey(new Date(ev.startAt));
        const sortMs = ev.allDay ? Date.parse(`${ev.startAt}T00:00:00`) : Date.parse(ev.startAt);
        rows.push({
          kind: "event",
          key: `ev:${ev.id}:${ev.occurrenceKey}`,
          date: dKey,
          sortMs,
          title: ev.title,
          color: eventColor(ev, calMap),
          event: ev,
        });
      }
    }
    for (const item of agendaItems) {
      if (filter !== "all" && filter !== item.kind) continue;
      if (item.kind === "exam") {
        rows.push({
          kind: "exam",
          key: `exam:${item.deck}`,
          date: item.date,
          sortMs: Date.parse(item.at),
          title: item.title,
          color: EXAM_COLOR,
          item,
        });
      } else {
        rows.push({
          kind: "task",
          key: `task:${item.noteId}:${item.cardId}`,
          date: item.date,
          sortMs: Date.parse(`${item.date}T00:00:00`),
          title: item.title,
          color: TASK_COLOR,
          item,
        });
      }
    }

    rows.sort((a, b) => a.date.localeCompare(b.date) || a.sortMs - b.sortMs || a.title.localeCompare(b.title, "en"));

    const bucketOf = (r: UnifiedRow): GroupId => {
      if (r.kind === "task") {
        if (r.date < todayKey) return "overdue";
      } else if (r.kind === "exam") {
        if (Date.parse(r.item.at) <= nowMs) return "past";
      } else {
        if (isPastOccurrence(r.event, nowMs, todayKey)) return "past";
      }
      if (r.date <= todayKey) return "today";
      if (r.date <= weekEnd) return "week";
      return "later";
    };

    return GROUP_LABELS.filter(([id]) => id !== "past" || showPast)
      .map(([id, label]) => ({
        id,
        label,
        rows: rows.filter((r) => bucketOf(r) === id),
      }))
      .filter((g) => g.rows.length > 0);
  }, [events, agendaItems, filter, calMap, todayKey, weekEnd, nowMs, showPast]);

  const handleExport = () => {
    if (filter === "exam" || filter === "task") onExportAgendaIcs(filter);
    else onExportCalendarIcs();
  };

  return (
    <div className="cal-agenda-scroll">
      <div className="cal-agenda-inner">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter schedule items">
            {(
              [
                ["all", "All"],
                ["event", "Events"],
                ["exam", "Exams"],
                ["task", "Tasks"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className="cal-chip-btn"
                data-active={filter === id}
                onClick={() => setFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            {filter !== "task" && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <Switch checked={showPast} onCheckedChange={onTogglePast} />
                Show past
              </label>
            )}
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={handleExport}>
              <Download className="size-3.5" />
              Export .ics
            </Button>
          </div>
        </div>

        {groups.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-[var(--cal-hairline)] bg-card px-6 py-16 text-center">
            <p className="text-sm font-medium text-foreground">Nothing scheduled here</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              {filter === "exam"
                ? "Add a deadline in a deck's options to track upcoming exams."
                : filter === "task"
                  ? "Give a Kanban board card a due date to see it here."
                  : "Create an event, import an .ics file, or add exam deadlines and board due dates."}
            </p>
            {(filter === "all" || filter === "event") && (
              <Button size="sm" className="mt-2 h-8 gap-1.5 text-xs" onClick={onNewEvent}>
                <Plus className="size-3.5" />
                New event
              </Button>
            )}
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.id} className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-1">
                <h3
                  className="text-xs font-semibold uppercase tracking-[0.04em]"
                  style={{ color: g.id === "overdue" ? "var(--danger)" : "var(--muted-foreground)" }}
                >
                  {g.label}
                </h3>
                <span className="cal-tabular text-[11px] text-muted-foreground">{g.rows.length}</span>
              </div>
              <div className="cal-agenda-card">
                {g.rows.map((r) => {
                  const dayLabel = agendaDay(r.date, todayKey, tag);
                  if (r.kind === "event") {
                    const ev = r.event;
                    const calName = calMap.get(ev.calendarId)?.name ?? "Calendar";
                    const timeStr = ev.allDay ? "All day" : `${formatShortTime(ev.startAt, tag)} – ${formatShortTime(ev.endAt, tag)}`;
                    return (
                      <button
                        key={r.key}
                        type="button"
                        className="cal-agenda-row"
                        style={{ opacity: g.id === "past" ? 0.68 : 1 }}
                        onClick={(e) => onClickEvent(ev, e.currentTarget.getBoundingClientRect())}
                      >
                        <span className="cal-agenda-date cal-tabular">{dayLabel}</span>
                        <span className="cal-event-dot !h-2 !w-2" style={{ "--ev-color": r.color } as React.CSSProperties} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-[13.5px] font-medium">
                            <span className="truncate">{ev.title}</span>
                            {ev.status === "tentative" && (
                              <span className="rounded border border-dashed border-[var(--cal-hairline)] px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                                Tentative
                              </span>
                            )}
                            {ev.isRecurring && <Repeat className="size-3 shrink-0 text-muted-foreground" />}
                          </span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                            <span className="cal-tabular">{timeStr}</span>
                            <span>·</span>
                            <span>{calName}</span>
                            {ev.location && (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-0.5 truncate">
                                  <MapPin className="size-3" />
                                  {ev.location}
                                </span>
                              </>
                            )}
                          </span>
                        </span>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />
                      </button>
                    );
                  }

                  if (r.kind === "exam") {
                    return (
                      <button
                        key={r.key}
                        type="button"
                        className="cal-agenda-row"
                        style={{ opacity: g.id === "past" ? 0.68 : 1 }}
                        onClick={() => onOpenAgendaItem(r.item)}
                      >
                        <span className="cal-agenda-date cal-tabular">{dayLabel}</span>
                        <span className="cal-event-dot !h-2 !w-2" style={{ "--ev-color": r.color } as React.CSSProperties} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-[13.5px] font-medium">
                            <span className="truncate">{r.item.title}</span>
                            <span className="rounded border border-[var(--cal-hairline)] px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              Exam
                            </span>
                          </span>
                          <span className="cal-tabular mt-0.5 block truncate text-xs text-muted-foreground">
                            {formatShortTime(r.item.at, tag)} · {r.item.cards} cards · {r.item.unseen} new
                          </span>
                        </span>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />
                      </button>
                    );
                  }

                  const clickable = !isPhone;
                  const RowTag = clickable ? "button" : "div";
                  return (
                    <RowTag
                      key={r.key}
                      {...(clickable ? { type: "button" as const, onClick: () => onOpenAgendaItem(r.item) } : {})}
                      className="cal-agenda-row"
                    >
                      <span className="cal-agenda-date cal-tabular">{dayLabel}</span>
                      <span className="cal-event-dot !h-2 !w-2" style={{ "--ev-color": r.color } as React.CSSProperties} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-[13.5px] font-medium">
                          <span className="truncate">{r.item.title}</span>
                          <span className="rounded border border-[var(--cal-hairline)] px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            Task
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                          {r.item.board} · {r.item.column}
                        </span>
                      </span>
                      {clickable && <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />}
                    </RowTag>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
