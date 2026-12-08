// 12-month Year overview with subtle busy-day heat dots and direct Month/Day zoom.
import { useMemo } from "react";
import type { AgendaItem, CalendarOccurrence } from "@/lib/api";
import { MiniMonth } from "./mini-month";
import { addDaysKey, diffDaysKey, eventDaySpan, type OverlayPrefs } from "./calendar-utils";

interface YearViewProps {
  year: number;
  locale: string;
  todayKey: string;
  events: CalendarOccurrence[];
  agendaItems: AgendaItem[];
  overlays: OverlayPrefs;
  onSelectMonth: (monthIndex: number) => void;
  onSelectDay: (d: Date) => void;
}

const MONTHS = Array.from({ length: 12 }, (_, i) => i);

export function YearView({
  year,
  locale,
  todayKey,
  events,
  agendaItems,
  overlays,
  onSelectMonth,
  onSelectDay,
}: YearViewProps) {
  const density = useMemo(() => {
    const map: Record<string, number> = {};
    const bump = (dk: string) => {
      map[dk] = (map[dk] ?? 0) + 1;
    };
    const yearStart = `${year}-01-01`;
    const yearEnd = `${year + 1}-01-01`;
    for (const ev of events) {
      const { startDay, endDay } = eventDaySpan(ev);
      const from = startDay < yearStart ? yearStart : startDay;
      const to = endDay > yearEnd ? yearEnd : endDay;
      const span = Math.min(366, Math.max(0, diffDaysKey(from, to)));
      for (let i = 0; i < span; i++) bump(addDaysKey(from, i));
    }
    for (const item of agendaItems) {
      if (item.kind === "exam" && !overlays.exams) continue;
      if (item.kind === "task" && !overlays.tasks) continue;
      if (item.date >= yearStart && item.date < yearEnd) bump(item.date);
    }
    return map;
  }, [year, events, agendaItems, overlays.exams, overlays.tasks]);

  return (
    <div className="cal-year-scroll">
      <div className="cal-year-grid">
        {MONTHS.map((m) => (
          <div key={m} className="cal-year-card">
            <MiniMonth
              year={year}
              month={m}
              locale={locale}
              todayKey={todayKey}
              density={density}
              heatMode
              onTitleClick={() => onSelectMonth(m)}
              onSelectDay={onSelectDay}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
