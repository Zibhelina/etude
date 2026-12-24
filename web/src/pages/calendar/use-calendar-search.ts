import { useEffect } from "react";
import { api, type AgendaItem, type CalendarInfo, type CalendarOccurrence } from "@/lib/api";
import { EXAM_COLOR, TASK_COLOR, dateFormat, eventColor, formatEventWhen, fromDayKey } from "./calendar-utils";
import { phoneEventWhen } from "./phone-calendar-sheet";
import type { Dispatch, SetStateAction } from "react";
import type { TranslateParams } from "@/lib/i18n";

export type SearchHit =
  | { kind: "event"; key: string; title: string; subtitle: string; color: string; date: Date; event: CalendarOccurrence }
  | { kind: "agenda"; key: string; title: string; subtitle: string; color: string; date: Date; item: AgendaItem };

interface CalendarSearchInput {
  t: (key: string, params?: TranslateParams) => string;
  isPhone: boolean;
  tag: string;
  searchQuery: string;
  setSearchHits: Dispatch<SetStateAction<SearchHit[]>>;
  setSearchBusy: Dispatch<SetStateAction<boolean>>;
  calMap: Map<string, CalendarInfo>;
  agendaItems: AgendaItem[];
}

export function useCalendarSearch({ t, isPhone, tag, searchQuery, setSearchHits, setSearchBusy, calMap, agendaItems }: CalendarSearchInput) {
  // Debounced live search across events (-180d..+365d) + exams + tasks.
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchHits([]);
      setSearchBusy(false);
      return;
    }
    let alive = true;
    setSearchBusy(true);
    const timer = window.setTimeout(async () => {
      try {
        const now = new Date();
        const start = new Date(now.getFullYear(), now.getMonth() - 6, 1).toISOString();
        const end = new Date(now.getFullYear(), now.getMonth() + 12, 1).toISOString();
        const res = await api.calendarEvents({ start, end, q });
        if (!alive) return;
        const low = q.toLowerCase();
        const hits: SearchHit[] = [];
        for (const ev of res.events.slice(0, 24)) {
          const dt = ev.allDay ? fromDayKey(ev.startAt) : new Date(ev.startAt);
          hits.push({
            kind: "event",
            key: `ev:${ev.id}:${ev.occurrenceKey}`,
            title: ev.title,
            subtitle: isPhone ? phoneEventWhen(ev, tag, t("calendar.allDay")) : formatEventWhen(ev, tag),
            color: eventColor(ev, calMap),
            date: dt,
            event: ev,
          });
        }
        for (const item of agendaItems) {
          const text = item.kind === "exam" ? `${item.title} ${item.deck}` : `${item.title} ${item.board} ${item.column}`;
          if (!text.toLowerCase().includes(low)) continue;
          hits.push({
            kind: "agenda",
            key: item.kind === "exam" ? `exam:${item.deck}` : `task:${item.noteId}:${item.cardId}:${item.propertyId ?? ""}`,
            title: item.kind === "exam" && !isPhone ? `Exam: ${item.title}` : item.title,
            subtitle: isPhone
              ? `${dateFormat(tag, { weekday: "short", month: "short", day: "numeric" }).format(fromDayKey(item.date))} · ${t(item.kind === "exam" ? "calendar.exam" : "home.upcoming.sourceTask")}`
              : item.date,
            color: item.kind === "exam" ? EXAM_COLOR : TASK_COLOR,
            date: fromDayKey(item.date),
            item,
          });
        }
        setSearchHits(hits.slice(0, 30));
      } catch {
        if (alive) setSearchHits([]);
      } finally {
        if (alive) setSearchBusy(false);
      }
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery, agendaItems, calMap, tag, isPhone, t]);
}
