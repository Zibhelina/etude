import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import { api } from "@/lib/api";
import type { HomeSummary } from "@/lib/home";
import { appointmentColor, homeCalendarDays, nextScheduledDay, type HomeMonth } from "@/lib/home-calendar";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { dayKey, fromDayKey, stepAnchor, viewQueryWindow } from "@/pages/calendar/calendar-utils";
import { MiniMonth } from "@/pages/calendar/mini-month";
import "@/pages/calendar/mini-month.css";

function DayRow({ title, detail, color, onOpen }: {
  title: string;
  detail: string;
  color: string;
  onOpen(): void;
}) {
  return (
    <button type="button" className="home-appointment" onClick={onOpen}>
      <span className="home-dot" aria-hidden="true" style={{ backgroundColor: color }} />
      <span className="home-appointment-body">
        <strong className="truncate" title={title}>{title}</strong>
        <small className="truncate" title={detail}>{detail}</small>
      </span>
      <ChevronRight size={15} aria-hidden="true" />
    </button>
  );
}

export function useHomeMonth(date: Date, summary: HomeSummary, enabled = true) {
  const { start, end, startDay, endDay } = viewQueryWindow(date, "month");
  const [month, setMonth] = useState<(HomeMonth & { start: string }) | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void Promise.allSettled([
      Promise.all([api.calendars(), api.calendarEvents({ start, end, forecast: false })]),
      api.agenda(true),
    ]).then(([calendar, agenda]) => {
      if (!live) return;
      setMonth({
        start,
        calendar: calendar.status === "fulfilled"
          ? { calendars: calendar.value[0], events: calendar.value[1].events } : undefined,
        agenda: agenda.status === "fulfilled" ? agenda.value.items : undefined,
      });
    });
    return () => { live = false; };
  }, [start, end, summary, enabled]);

  const loaded = month?.start === start ? month : null;
  const days = useMemo(() => homeCalendarDays({ startDay, endDay }, loaded ?? {}, summary.upcoming),
    [startDay, endDay, loaded, summary.upcoming]);
  return { loaded, days, startDay, endDay };
}

export function HomeCalendar({ summary, studyTitle, duration, onStudy, compact = false, onOpenCalendar }: {
  summary: HomeSummary;
  studyTitle?: string;
  duration?: string;
  onStudy?(): void;
  compact?: boolean;
  onOpenCalendar?(day: string): void;
}) {
  const { t, locale, fmtDate, fmtTime, fmtNumber } = useI18n();
  const today = dayKey(new Date());
  const [selection, setSelection] = useState<string | null>(null);
  const selected = selection ?? today;
  const date = fromDayKey(selected);
  const [expanded, setExpanded] = useState(false);
  const showMonth = !compact || expanded;
  const { loaded, days } = useHomeMonth(date, summary, showMonth);
  const dots: Record<string, string[]> = {};
  for (const [key, rows] of days) {
    dots[key] = [...new Set(rows.map(appointmentColor))].slice(0, 3);
  }
  const rows = days.get(selected) ?? [];
  const isToday = selected === today;
  const next = nextScheduledDay(days, selected);
  const select = (d: Date) => setSelection(dayKey(d) === today ? null : dayKey(d));
  const openAgenda = () => onOpenCalendar ? onOpenCalendar(selected) : navigate("/agenda");
  const upcoming = compact && !expanded ? summary.upcoming.filter((item) => item.date > today).slice(0, 3) : [];

  return (
    <section className="home-calendar" aria-label={t("shell.nav.agenda")}>
      <MiniMonth expanded={compact ? expanded : undefined} year={date.getFullYear()} month={date.getMonth()} locale={locale}
        todayKey={today} selectedKey={selected} dotColors={dots} showNav
        onToday={() => setSelection(null)} onTitleClick={compact ? () => {
          if (expanded) setSelection(null);
          setExpanded(!expanded);
        } : openAgenda}
        onPrevMonth={() => select(stepAnchor(date, "month", -1))}
        onNextMonth={() => select(stepAnchor(date, "month", 1))}
        onSelectDay={select} />
      <div className="home-day-panel">
        <div className="home-label">
          <h2>{upcoming.length ? t("home.upcoming.title") : isToday ? t("home.upcoming.today") : fmtDate(date, { weekday: "short", month: "short", day: "numeric" })}</h2>
          <button type="button" className="home-link" onClick={openAgenda}>
            {t("shell.nav.agenda")}<ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
        <div className="home-day-list" aria-live="polite">
          {isToday && studyTitle && onStudy && (
            <DayRow title={studyTitle} detail={[t(compact ? "home.upcoming.today" : "home.calendar.dueCards"), duration].filter(Boolean).join(" · ")}
              color="var(--primary)" onOpen={onStudy} />
          )}
          {rows.map((item) => {
            const time = item.kind !== "task" && item.at
              ? fmtTime(item.at, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : null;
            const detail = item.kind === "task" ? t("home.upcoming.boardMeta", { board: item.boardTitle })
              : item.kind === "event" ? [time ?? item.timeLabel, item.calendarName].filter(Boolean).join(" · ")
              : [t("decks.agenda.kindExam"), time, item.unseen
                ? t("home.upcoming.unseenCards", { count: item.unseen, n: fmtNumber(item.unseen) })
                : t("home.upcoming.cardsTotal", { count: item.cards, n: fmtNumber(item.cards) })].filter(Boolean).join(" · ");
            return (
              <DayRow key={item.id} title={item.title} detail={detail} color={appointmentColor(item)}
                onOpen={() => {
                  if (item.kind === "exam") navigate(`/study?deck=${encodeURIComponent(item.deck)}`);
                  else if (item.kind === "task") navigate(`/notes?id=${encodeURIComponent(item.noteId)}`);
                  else openAgenda();
                }} />
            );
          })}
          {upcoming.map((item) => (
            <DayRow key={item.id} title={item.title} color={appointmentColor(item)} onOpen={() => onOpenCalendar?.(item.date)}
              detail={[fmtDate(fromDayKey(item.date), { weekday: "short", month: "short", day: "numeric" }),
                item.kind === "exam" ? t("decks.agenda.kindExam") : item.kind === "event" ? item.calendarName : item.boardTitle].join(" · ")} />
          ))}
          {!rows.length && !upcoming.length && !(isToday && studyTitle && onStudy) && (
            <div className="home-day-empty">
              <p>{!showMonth ? t("home.calendar.empty") : !loaded ? t("decks.common.loading") : !loaded.agenda || !loaded.calendar
                ? t("home.calendar.unavailable") : t("home.calendar.empty")}</p>
              {loaded && (next || !isToday) && (
                <button type="button" className="home-link" onClick={() => {
                  if (compact) setExpanded(true);
                  setSelection(next === today ? null : next ?? null);
                }}>
                  {next ? t("home.calendar.next", { date: fmtDate(fromDayKey(next), { month: "short", day: "numeric" }) })
                    : t("home.calendar.back")}<ArrowRight size={14} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
