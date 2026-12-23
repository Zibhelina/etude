import type { AgendaItem, CalendarInfo, CalendarOccurrence } from "./api";
import type { HomeUpcomingItem } from "./home";
import { addDaysKey, eventDaySpan } from "../pages/calendar/calendar-utils.ts";

type Appointment =
  | {
      kind: "event";
      id: string;
      title: string;
      calendarName: string;
      at?: string;
      endAt?: string;
      location?: string | null;
      allDay?: boolean;
      occurrence?: CalendarOccurrence;
      timeLabel?: string | null;
      color?: string;
    }
  | { kind: "exam"; id: string; title: string; deck: string; at?: string; cards: number; unseen: number }
  | { kind: "task"; id: string; title: string; noteId: string; boardTitle: string };

export type HomeMonth = {
  calendar?: { calendars: CalendarInfo[]; events: CalendarOccurrence[] };
  agenda?: AgendaItem[];
};

export function appointmentColor(item: Appointment) {
  if (item.kind === "exam") return "var(--warning)";
  if (item.kind === "task") return "var(--success)";
  return item.color || "var(--home-event-color)";
}

/** Keep the summary usable while either source is unavailable. Day spans are local and end-exclusive. */
export function homeCalendarDays(
  { startDay, endDay }: { startDay: string; endDay: string },
  { calendar, agenda }: HomeMonth,
  upcoming: HomeUpcomingItem[],
) {
  const days = new Map<string, Appointment[]>();
  function add(key: string, item: Appointment) {
    if (key < startDay || key >= endDay) return;
    const rows = days.get(key) ?? [];
    rows.push(item);
    days.set(key, rows);
  }
  for (const item of upcoming) {
    if (item.kind === "event" ? !calendar : !agenda) add(item.date, item);
  }
  if (calendar) {
    const calendars = new Map(calendar.calendars.map((c) => [c.id, c]));
    for (const event of calendar.events) {
      const cal = calendars.get(event.calendarId);
      if (event.status === "cancelled" || !cal?.visible) continue;
      const span = eventDaySpan(event);
      const first = span.startDay < startDay ? startDay : span.startDay;
      for (let key = first; key < endDay && key < span.endDay; key = addDaysKey(key, 1)) {
        add(key, {
          kind: "event", id: `event:${event.masterId}:${event.occurrenceKey}`, title: event.title,
          calendarName: cal.name, color: event.color || cal.color,
          at: !event.allDay && key === span.startDay ? event.startAt : undefined,
          endAt: !event.allDay && key === span.startDay ? event.endAt : undefined,
          location: event.location,
          allDay: event.allDay,
          occurrence: event,
        });
      }
    }
  }
  for (const item of agenda ?? []) {
    if (item.kind === "exam") add(item.date, { ...item, id: `exam:${item.deck}` });
    else add(item.date, { ...item, id: `task:${item.noteId}:${item.cardId}`, boardTitle: item.board });
  }
  const time = (item: Appointment) => item.kind === "task" ? Infinity : item.at ? Date.parse(item.at) : 0;
  for (const rows of days.values()) rows.sort((a, b) => time(a) - time(b) || a.title.localeCompare(b.title));
  return days;
}

export function nextScheduledDay(days: Map<string, Appointment[]>, selected: string) {
  return [...days.keys()].filter((key) => key > selected && key.slice(0, 7) === selected.slice(0, 7)).sort()[0];
}
