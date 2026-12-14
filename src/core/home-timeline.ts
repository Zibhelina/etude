import type { Etude } from "./engine.ts";
import { localDay } from "./agenda.ts";
import type { HomeUpcomingItem } from "./home.ts";

export function dayDiff(fromDay: string, toDay: string): number {
  const [fy, fm, fd] = fromDay.split("-").map(Number);
  const [ty, tm, td] = toDay.split("-").map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / 86_400_000);
}

export function readHomeTimeline(etude: Etude, t: Date, hasCalendarEvents: boolean): HomeUpcomingItem[] {
  const todayCalDay = localDay(t);
  // Upcoming timeline (next 7 days only: exams, calendar events, kanban due tasks; max 5).
  const upcoming: HomeUpcomingItem[] = [];
  const agenda = etude.agenda({ past: false, now: t });
  for (const item of agenda.items) {
    const d = dayDiff(todayCalDay, item.date);
    if (d < 0 || d > 7) continue;
    if (item.kind === "exam") {
      upcoming.push({
        kind: "exam",
        id: `exam:${item.deck}:${item.date}`,
        date: item.date,
        daysUntil: d,
        title: item.title,
        deck: item.deck,
        unseen: item.unseen,
        cards: item.cards,
      });
    } else if (item.kind === "task") {
      upcoming.push({
        kind: "task",
        id: `task:${item.noteId}:${item.cardId}${item.propertyId ? ":" + item.propertyId : ""}`,
        date: item.date,
        daysUntil: d,
        title: item.title,
        noteId: item.noteId,
        boardTitle: item.board,
      });
    }
  }

  if (hasCalendarEvents) {
    const calMap = new Map(etude.calendar.listCalendars().map((c) => [c.id, c]));
    const rangeStart = new Date(t.getFullYear(), t.getMonth(), t.getDate(), 0, 0, 0, 0).toISOString();
    const rangeEnd = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 8, 0, 0, 0, 0).toISOString();
    const occs = etude.calendar.listEvents({ start: rangeStart, end: rangeEnd });
    for (const ev of occs) {
      if (ev.status === "cancelled") continue;
      const cal = calMap.get(ev.calendarId);
      if (cal && !cal.visible) continue;
      let evDay: string;
      let timeLabel: string | null = null;
      if (ev.allDay) {
        evDay = ev.startAt.slice(0, 10);
      } else {
        const dt = new Date(ev.startAt);
        if (Number.isNaN(dt.getTime())) continue;
        evDay = localDay(dt);
        timeLabel = `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
      }
      const d = dayDiff(todayCalDay, evDay);
      if (d < 0 || d > 7) continue;
      upcoming.push({
        kind: "event",
        id: `event:${ev.masterId}:${ev.occurrenceKey}`,
        date: evDay,
        daysUntil: d,
        timeLabel,
        title: ev.title,
        calendarName: cal?.name ?? "Calendar",
      });
    }
  }

  const kindOrder: Record<HomeUpcomingItem["kind"], number> = { exam: 0, event: 1, task: 2 };
  upcoming.sort((a, b) => a.daysUntil - b.daysUntil || kindOrder[a.kind] - kindOrder[b.kind] || a.title.localeCompare(b.title));
  if (upcoming.length > 5) upcoming.length = 5;
  return upcoming;
}
