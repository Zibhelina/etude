import { useEffect, useState } from "react";
import { CalendarDays, Check, ChevronRight, Clock3 } from "lucide-react";
import { toast } from "sonner";
import { useHomeMonth } from "./home-calendar";
import { appointmentDoneKey, homeDayPlan, type Appointment } from "@/lib/home-calendar";
import type { HomeSummary } from "@/lib/home";
import { fmtNumber, t, useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { dayKey, fromDayKey, stepAnchor, weekDaysOf } from "@/pages/calendar/calendar-utils";
import { MiniMonth } from "@/pages/calendar/mini-month";
import "./desktop-agenda.css";

const doneKey = "etude.calendar.phoneDone";

function readDone() {
  try {
    const list = JSON.parse(localStorage.getItem(doneKey) ?? "[]");
    if (Array.isArray(list)) return new Set(list.filter((key): key is string => typeof key === "string").slice(-400));
  } catch {
    // Storage may be unavailable.
  }
  return new Set<string>();
}

function useDone() {
  const { t } = useI18n();
  const [done, setDone] = useState(readDone);
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === doneKey || event.key === null) setDone(readDone());
    };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);

  function toggle(key: string) {
    const next = readDone();
    if (!next.delete(key)) next.add(key);
    const list = [...next].slice(-400);
    try {
      localStorage.setItem(doneKey, JSON.stringify(list));
      setDone(new Set(list));
    } catch {
      toast.error(t("editor.common.couldNotSave"));
    }
  }
  return { done, toggle };
}

function duration(value: number) {
  const minutes = Math.round(value);
  return minutes < 60 ? t("decks.detail.countdownMinutes", { minutes: fmtNumber(minutes) })
    : t("decks.detail.countdownHoursMinutes", { hours: fmtNumber(Math.floor(minutes / 60)), minutes: fmtNumber(minutes % 60) });
}

function DayDial({ plan, label }: { plan: ReturnType<typeof homeDayPlan>; label: string }) {
  const { fmtPercent } = useI18n();
  const { total, completed, segments, timed } = plan;
  const pct = fmtPercent(total ? completed / total : 0, { maximumFractionDigits: 0 });
  let offset = 0;
  return <div className="dh-cal-dial" role="img" aria-label={`${pct} · ${label}`}>
    <svg viewBox="-68 -68 136 136" aria-hidden="true">
      <g stroke="currentColor" strokeWidth="1.15">
        {Array.from({ length: 60 }, (_, i) => <path key={i} transform={`rotate(${i * 6})`}
          d={i % 5 ? "M0 -67V-64" : "M0 -67V-61"} opacity={i % 5 ? 0.34 : 0.85} />)}
      </g>
      <g fill="none" strokeWidth="13" stroke="var(--dh-cal-track)" transform="rotate(-90)">
        {!total && <circle r="50.5" />}
        {segments.map(({ minutes, done }, i) => {
          const start = offset;
          offset += minutes;
          const gap = segments.length > 1 ? Math.min(minutes / 5, total * 0.004) : 0;
          return <circle key={i} r="50.5" pathLength={total} stroke={done ? "currentColor" : undefined}
            strokeDasharray={`${minutes - gap} ${total}`} strokeDashoffset={-start - gap / 2} />;
        })}
      </g>
    </svg>
    <div><b>{pct}</b>{timed && <small>{duration(completed)}</small>}</div>
  </div>;
}

function openItem(item: Appointment) {
  if (item.kind === "task") navigate(`/notes?id=${encodeURIComponent(item.noteId)}`);
  else if (item.kind === "exam") navigate(`/study?deck=${encodeURIComponent(item.deck)}`);
  else navigate("/agenda");
}

export function DesktopAgenda({ summary, view, onStudy, onProgress }: {
  summary: HomeSummary;
  view: "week" | "month" | "ring" | "schedule";
  onStudy(): void;
  onProgress(done: number, total: number): void;
}) {
  const { t, locale, fmtDate, fmtTime, fmtNumber } = useI18n();
  const today = dayKey(new Date());
  const [selection, setSelection] = useState<string | null>(null);
  const selected = view === "ring" || view === "schedule" ? today : selection ?? today;
  const date = fromDayKey(selected);
  const { days, loaded, startDay, endDay } = useHomeMonth(date, summary);
  const { done, toggle } = useDone();
  const rows = days.get(selected) ?? [];
  const isToday = selected === today;
  const todayRows = days.get(today) ?? [];
  const todayDone = todayRows.filter(item => done.has(appointmentDoneKey(item, today))).length;
  useEffect(() => {
    if (loaded && startDay <= today && today < endDay) onProgress(todayDone, todayRows.length);
  }, [onProgress, loaded, startDay, endDay, today, todayDone, todayRows.length]);

  const select = (key: string) => setSelection(key === today ? null : key);
  const next = rows.length ? null : [...days.keys()].filter(key => key > selected).sort()[0];
  const plan = homeDayPlan(rows, selected, done, Date.now());
  const blocks = t("home.desktop.blocks", { count: todayRows.length, done: fmtNumber(todayDone), total: fmtNumber(todayRows.length) });
  const study = isToday && summary.lead === "study" && summary.today.dueTotal > 0;
  const dots: Record<string, string[]> = {};
  if (view === "month") for (const key of days.keys()) dots[key] = ["currentColor"];

  return <div className={view === "month" ? "dh-cal home-calendar" : "dh-cal"} data-view={view}>
    {view === "month" ? <MiniMonth year={date.getFullYear()} month={date.getMonth()} locale={locale}
      todayKey={today} selectedKey={selected} dotColors={dots} showNav
      onToday={() => setSelection(null)} onTitleClick={() => navigate("/agenda")}
      onPrevMonth={() => select(dayKey(stepAnchor(date, "month", -1)))}
      onNextMonth={() => select(dayKey(stepAnchor(date, "month", 1)))}
      onSelectDay={d => select(dayKey(d))} /> : view !== "schedule" && (
      <div className="dh-cal-summary">
        <div>
          <h3>{isToday && `${t("home.upcoming.today")} · `}{fmtDate(date, { weekday: "short", day: "numeric", month: "short" })}</h3>
          {view === "ring" && loaded && <>
            {plan.timed && <strong>{duration(plan.total)}</strong>}
            <p>{blocks}</p>
          </>}
        </div>
        {view === "week" ? <div className="dh-cal-week">
          {weekDaysOf(date, 1).map(d => {
            const key = dayKey(d);
            return <button key={key} type="button" aria-pressed={key === selected} aria-current={key === today ? "date" : undefined}
              aria-label={fmtDate(d, { dateStyle: "full" })} onClick={() => select(key)}>
              <small>{fmtDate(d, { weekday: "narrow" })}</small>
              <b>{fmtNumber(d.getDate())}</b>
              <span aria-hidden="true">{days.get(key)?.slice(0, 3).map(item => <i key={item.id} />)}</span>
            </button>;
          })}
        </div> : loaded && <DayDial plan={plan} label={blocks} />}
      </div>
    )}
    <div className={view === "month" ? "dh-cal-list home-day-panel" : "dh-cal-list"} aria-live="polite" aria-busy={!loaded}>
      {!loaded ? [0, 1, 2].map(i => <div className="dh-cal-row" key={i} aria-hidden="true"><span className="et-shimmer" /></div>)
        : rows.length ? rows.map(item => {
          const key = appointmentDoneKey(item, selected);
          const checked = done.has(key);
          const time = item.kind === "task" ? t("home.upcoming.sourceTask")
            : item.at ? fmtTime(item.at, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
            : item.kind === "exam" ? t("decks.agenda.kindExam") : item.timeLabel;
          const detail = item.kind === "task" ? item.boardTitle : item.kind === "event" ? item.calendarName : item.deck;
          return <div className="dh-cal-row" key={item.id}>
            <button type="button" title={`${item.title} · ${detail}`} onClick={() => openItem(item)}>
              <span>{time ?? <CalendarDays size={15} aria-label={t("home.upcoming.sourceEvent")} />}</span>
              <span className="truncate">{item.title}</span>
            </button>
            <button type="button" role="checkbox" aria-label={item.title} aria-checked={checked} onClick={() => toggle(key)}>
              <i>{checked && <Check size={12} strokeWidth={2.6} />}</i>
            </button>
          </div>;
        }) : <div className="dh-cal-empty">
          <p>{t(loaded.agenda && loaded.calendar ? "home.calendar.nothing" : "home.calendar.unavailable")}</p>
          {next && (view === "week" || view === "month") && <button type="button" onClick={() => select(next)}>{t("home.calendar.jump")} <ChevronRight size={14} /></button>}
        </div>}
      {!isToday ? <button type="button" className="dh-cal-hint" onClick={() => setSelection(null)}>
        {t("home.calendar.back")} <ChevronRight size={14} />
      </button> : loaded && study && <button type="button" className="dh-cal-hint" onClick={onStudy}>
        <Clock3 size={15} />
        {plan.gap > 0 && <span>{t("home.calendar.freeWindow", {
          duration: duration(plan.gap),
        })} · </span>}
        {t("home.returning.studyDeck")} <ChevronRight size={14} />
      </button>}
    </div>
  </div>;
}
