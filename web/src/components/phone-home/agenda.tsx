import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api, type CalendarOccurrence } from "@/lib/api";
import { haptic } from "@/lib/haptics";
import { homeCalendarDays, type HomeMonth } from "@/lib/home-calendar";
import { useI18n } from "@/lib/i18n";
import { prefersReducedMotion } from "@/lib/motion-presence";
import { playSound, primeSounds } from "@/lib/sounds";
import {
  addDaysKey,
  computeDialSegments,
  dayKey,
  dialPolar,
  dialSectorPath,
  dynamicMonthWeeks,
  formatClock24,
  formatDurationCompact,
  fromDayKey,
  startOfWeek,
  type PhoneTimedEntry,
} from "@/pages/calendar/calendar-utils";
import { usePhoneCalendarDone } from "@/pages/calendar/calendar-done";
import type { HomeSummary } from "@/lib/home";
import { cn } from "@/lib/utils";
import { PHONE_HOME_VIEW_OPTIONS, type PhoneHomeAgendaView } from "./layout";
import { PhoneSectionViewPicker } from "./view-picker";
import { AgendaPlaceholderRows } from "./shared";

const HOME_DIAL_C = 118;
const HOME_DIAL_RIN = 78;
const HOME_DIAL_ROUT = 96;
const HOME_DIAL_TICKS = Array.from({ length: 60 }, (_, i) => {
  const deg = i * 6;
  const major = i % 5 === 0;
  const [x0, y0] = dialPolar(HOME_DIAL_C, HOME_DIAL_C, deg, 108);
  const [x1, y1] = dialPolar(HOME_DIAL_C, HOME_DIAL_C, deg, major ? 102 : 105);
  return { i, major, x0, y0, x1, y1 };
});

function buildHomeTimedEntries(events: CalendarOccurrence[], targetDayKey: string): PhoneTimedEntry[] {
  const base = fromDayKey(targetDayKey);
  const dayStart = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 0, 0, 0, 0).getTime();
  const dayEnd = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, 0, 0, 0, 0).getTime();
  const out: PhoneTimedEntry[] = [];
  for (const ev of events) {
    if (ev.allDay || ev.status === "cancelled") continue;
    const sMs = Date.parse(ev.startAt);
    const eMs = Date.parse(ev.endAt);
    if (!Number.isFinite(sMs) || !Number.isFinite(eMs)) continue;
    const isMoment = eMs <= sMs;
    if (isMoment) {
      if (sMs < dayStart || sMs >= dayEnd) continue;
    } else if (eMs <= dayStart || sMs >= dayEnd) {
      continue;
    }
    const sDate = new Date(Math.max(sMs, dayStart));
    const startMin = sMs <= dayStart ? 0 : sDate.getHours() * 60 + sDate.getMinutes();
    const endMin = isMoment
      ? startMin
      : eMs >= dayEnd
        ? 24 * 60
        : (() => {
            const eDate = new Date(eMs);
            return Math.max(startMin + 15, eDate.getHours() * 60 + eDate.getMinutes());
          })();
    out.push({
      key: `${ev.id}:${ev.occurrenceKey}`,
      event: ev,
      startMin,
      endMin,
      isMoment,
      durationMin: isMoment ? 0 : Math.max(15, endMin - startMin),
    });
  }
  out.sort((a, b) => a.startMin - b.startMin || a.durationMin - b.durationMin || a.event.title.localeCompare(b.event.title));
  return out;
}

/** Monochrome customizable Agenda module: Week strip, Day Dial Ring, Full Month, or Today's Activities. */
export function PhoneAgendaModule({
  summary,
  view,
  onChangeView,
  onOpenAgenda,
  onOpenNote,
  onStudyDeck,
}: {
  summary: HomeSummary;
  view: PhoneHomeAgendaView;
  onChangeView(next: PhoneHomeAgendaView): void;
  onOpenAgenda(day: string): void;
  onOpenNote(id: string): void;
  onStudyDeck(deck: string): void;
}) {
  const { t, fmtDate, fmtTime, fmtNumber } = useI18n();
  const today = dayKey(new Date());
  const [selected, setSelected] = useState<string>(today);
  const [monthAnchor, setMonthAnchor] = useState<Date>(() => fromDayKey(today));
  // Home can stay open past midnight; a selection on today moves with it.
  const [shownToday, setShownToday] = useState(today);
  if (shownToday !== today) {
    setShownToday(today);
    if (selected === shownToday) {
      setSelected(today);
      setMonthAnchor(fromDayKey(today));
    }
  }
  const { keys: doneKeys, toggle: markDone } = usePhoneCalendarDone();
  const [dialSelectedKey, setDialSelectedKey] = useState<string | null>(null);

  const playTodoPop = (box: HTMLElement | null, row: HTMLElement | null, checked: boolean) => {
    primeSounds();
    playSound("tick", checked ? { step: 0 } : { step: -5, gain: 0.45 });
    if (!box || prefersReducedMotion() || document.documentElement.dataset.reduceMotion === "on") return;
    const SPRING = "cubic-bezier(.3,1.6,.5,1)";
    const EOUT = "cubic-bezier(.2,.75,.25,1)";
    const mark = box.querySelector<HTMLElement>(".home-p-event-check-mark");
    if (checked) {
      box.animate(
        [{ transform: "scale(1)" }, { transform: "scale(.75)", offset: 0.3 }, { transform: "scale(1.18)", offset: 0.65 }, { transform: "scale(1)" }],
        { duration: 420, easing: "ease-out" },
      );
      box.animate([{ transform: "scale(0)" }, { transform: "scale(1)" }], {
        duration: 300,
        easing: SPRING,
        pseudoElement: "::before",
      });
      mark?.animate(
        [
          { transform: "translateY(-1px) rotate(-45deg) scale(0)", opacity: 0 },
          { transform: "translateY(-1px) rotate(-45deg) scale(1)", opacity: 1 },
        ],
        { duration: 220, delay: 110, easing: SPRING, fill: "backwards" },
      );
      const r = box.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const spawn = (cls: string, w: number, h: number) => {
        const s = document.createElement("span");
        s.className = "todo-fx " + cls;
        Object.assign(s.style, { left: `${x - w / 2}px`, top: `${y - h / 2}px`, width: `${w}px`, height: `${h}px` });
        document.body.appendChild(s);
        return s;
      };
      const ring = spawn("todo-ring", r.width, r.height);
      ring.animate(
        [{ transform: "scale(1)", opacity: 0.7 }, { transform: "scale(2.4)", opacity: 0 }],
        { duration: 520, easing: "ease-out" },
      ).onfinish = () => ring.remove();
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
        const dist = 20 + Math.random() * 9;
        const from = r.width / 2 + 1;
        const sp = spawn(`todo-spark s${i % 3}`, 5, 5);
        const at = (d: number) => `translate(${Math.cos(ang) * d}px,${Math.sin(ang) * d}px)`;
        sp.animate(
          [{ transform: `${at(from)} scale(1.2)`, opacity: 1 }, { transform: `${at(dist)} scale(0)`, opacity: 0.9 }],
          { duration: 520 + Math.random() * 120, easing: EOUT },
        ).onfinish = () => sp.remove();
      }
      const label = row?.querySelector<HTMLElement>(".home-p-event > span");
      label?.animate(
        [{ transform: "translateX(0)" }, { transform: "translateX(3px)" }, { transform: "translateX(0)" }],
        { duration: 320, easing: "ease-out" },
      );
    } else {
      box.animate([{ transform: "scale(1)" }, { transform: "scale(.9)" }, { transform: "scale(1)" }], { duration: 200 });
      box.animate([{ transform: "scale(1)" }, { transform: "scale(0)" }], {
        duration: 180,
        easing: "ease-in",
        pseudoElement: "::before",
      });
      mark?.animate(
        [
          { transform: "translateY(-1px) rotate(-45deg) scale(1)", opacity: 1 },
          { transform: "translateY(-1px) rotate(-45deg) scale(0)", opacity: 0 },
        ],
        { duration: 140, easing: "ease-in" },
      );
    }
  };

  const toggleDone = (doneKey: string, box?: HTMLElement | null) => {
    haptic("selection");
    const willCheck = markDone(doneKey);
    playTodoPop(box ?? null, box?.closest<HTMLElement>(".home-p-event-row") ?? null, willCheck);
  };

  const weekDays = useMemo(() => {
    const start = startOfWeek(fromDayKey(today), 1);
    return Array.from({ length: 7 }, (_, i) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      return { date, key: dayKey(date) };
    });
  }, [today]);

  const monthDays = useMemo(
    () => dynamicMonthWeeks(monthAnchor.getFullYear(), monthAnchor.getMonth(), 1).days,
    [monthAnchor],
  );

  const { startDay, endDay } = useMemo(() => {
    if (view === "month" && monthDays.length > 0) {
      const first = monthDays[0];
      const last = monthDays[monthDays.length - 1];
      return { startDay: dayKey(first), endDay: addDaysKey(dayKey(last), 1) };
    }
    return { startDay: weekDays[0].key, endDay: addDaysKey(weekDays[6].key, 1) };
  }, [view, monthDays, weekDays]);

  const [snapshot, setSnapshot] = useState<(HomeMonth & { startDay: string; endDay: string }) | null>(null);
  const loaded = snapshot?.startDay === startDay && snapshot.endDay === endDay ? snapshot : null;
  useEffect(() => {
    let live = true;
    const start = fromDayKey(startDay).toISOString();
    const end = fromDayKey(endDay).toISOString();
    void Promise.allSettled([
      Promise.all([api.calendars(), api.calendarEvents({ start, end, forecast: false })]),
      api.agenda(true),
    ]).then(([calendar, agenda]) => {
      if (!live) return;
      setSnapshot({
        startDay, endDay,
        calendar: calendar.status === "fulfilled"
          ? { calendars: calendar.value[0], events: calendar.value[1].events }
          : undefined,
        agenda: agenda.status === "fulfilled" ? agenda.value.items : undefined,
      });
    });
    return () => {
      live = false;
    };
  }, [startDay, endDay, summary]);

  const days = useMemo(
    () => homeCalendarDays({ startDay, endDay }, loaded ?? {}, summary.upcoming),
    [startDay, endDay, loaded, summary.upcoming],
  );
  const activeDay = view === "ring" || view === "activities" ? today : selected;
  const rows = days.get(activeDay) ?? [];

  const visibleEvents = useMemo(() => {
    if (!loaded?.calendar) return [];
    const vis = new Set(loaded.calendar.calendars.filter((c) => c.visible).map((c) => c.id));
    return loaded.calendar.events.filter((e) => vis.has(e.calendarId));
  }, [loaded]);

  const todayTimed = useMemo(
    () => buildHomeTimedEntries(visibleEvents, today),
    [visibleEvents, today],
  );
  const dialSegs = useMemo(() => computeDialSegments(todayTimed, doneKeys), [todayTimed, doneKeys]);
  const dialChosen = useMemo(
    () => dialSegs.find((s) => s.key === dialSelectedKey) ?? null,
    [dialSegs, dialSelectedKey],
  );
  const dialFocus = dialChosen ?? dialSegs.find((s) => s.isNext) ?? null;
  const dialPip = dialFocus ? dialPolar(HOME_DIAL_C, HOME_DIAL_C, dialFocus.mid, HOME_DIAL_RIN - 6) : null;
  const dialTotalM = useMemo(() => dialSegs.reduce((acc, s) => acc + s.mins, 0), [dialSegs]);
  const dialDoneM = useMemo(
    () => dialSegs.filter((s) => s.done).reduce((acc, s) => acc + s.mins, 0),
    [dialSegs],
  );
  const dialPct = dialTotalM ? Math.round((dialDoneM / dialTotalM) * 100) : 0;
  const dialNextSeg = dialSegs.find((s) => !s.done) ?? null;
  const dialShortNext = dialNextSeg
    ? dialNextSeg.entry.event.title.includes(":")
      ? dialNextSeg.entry.event.title.split(":")[1].trim()
      : dialNextSeg.entry.event.title.split(" ")[0]
    : t("home.phone.ringAllDone");

  const timeOf = (item: (typeof rows)[number]): string => {
    if (item.kind !== "task" && item.at) {
      return fmtTime(item.at, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    }
    if (item.kind === "event" && item.timeLabel) return item.timeLabel;
    if (item.kind === "exam") return t("decks.agenda.kindExam");
    if (item.kind === "task") return t("home.upcoming.sourceTask");
    return t("home.phone.allDay");
  };

  // The calendar's name only helps when more than one is on screen.
  const manyCalendars = (loaded?.calendar?.calendars.filter((c) => c.visible).length ?? 0) > 1;
  const subtitleOf = (item: (typeof rows)[number]): string | null => {
    if (item.kind === "event") return item.location || (manyCalendars ? item.calendarName : null) || null;
    if (item.kind === "task") return item.boardTitle || null;
    return item.unseen
      ? t("home.upcoming.unseenCards", { count: item.unseen, n: fmtNumber(item.unseen) })
      : t("home.upcoming.cardsTotal", { count: item.cards, n: fmtNumber(item.cards) });
  };

  const openItem = (item: (typeof rows)[number], day: string) => {
    haptic("light");
    if (item.kind === "exam") onStudyDeck(item.deck);
    else if (item.kind === "task") onOpenNote(item.noteId);
    else onOpenAgenda(day);
  };

  const renderRows = (list: typeof rows, dayForList: string) => (
    <div className="home-p-agenda-list" aria-live="polite" aria-busy={!loaded && !list.length}>
      {list.length > 0 ? (
        list.map((item) => {
          const sub = subtitleOf(item);
          const occ = item.kind === "event" && !item.allDay && item.at ? item.occurrence : undefined;
          const doneKey = occ ? `${occ.id}:${occ.occurrenceKey}` : null;
          const isDone = doneKey ? doneKeys.has(doneKey) : false;
          return (
            <div key={item.id} className={cn("home-p-event-row", isDone && "is-done")}>
              <button
                type="button"
                className="home-p-event"
                onClick={() => openItem(item, dayForList)}
              >
                <time className="tabular-nums">{timeOf(item)}</time>
                <i className="home-p-event-slot" aria-hidden="true">{!doneKey && <i className="home-p-event-dot" />}</i>
                <span>
                  <strong className="block truncate font-[500] text-foreground">{item.title}</strong>
                  {sub && <small className="truncate">{sub}</small>}
                </span>
              </button>
              {doneKey && (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isDone}
                  aria-label={t(isDone ? "home.phone.markUndoneAria" : "home.phone.markDoneAria", { title: item.title })}
                  className={cn("home-p-event-check", isDone && "is-checked")}
                  onClick={(e) => toggleDone(doneKey, e.currentTarget)}
                >
                  <span className="home-p-event-check-mark" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })
      ) : !loaded ? (
        <AgendaPlaceholderRows />
      ) : (
        <p className="home-p-agenda-empty">
          {loaded.calendar ? t("home.calendar.empty") : t("home.calendar.unavailable")}
        </p>
      )}
    </div>
  );

  const monthHeading = useMemo(() => {
    const raw = fmtDate(monthAnchor, { month: "long", year: "numeric" });
    return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "";
  }, [fmtDate, monthAnchor]);

  const monthWeekdayLabels = useMemo(
    () =>
      weekDays.map(({ date }) =>
        fmtDate(date, { weekday: "narrow" }).toUpperCase(),
      ),
    [fmtDate, weekDays],
  );

  // The list below the grid always belongs to the month on screen.
  const stepMonth = (delta: number) => {
    haptic("selection");
    const next = new Date(monthAnchor.getFullYear(), monthAnchor.getMonth() + delta, 1);
    const now = fromDayKey(today);
    const isCurrent = next.getFullYear() === now.getFullYear() && next.getMonth() === now.getMonth();
    setMonthAnchor(next);
    setSelected(isCurrent ? today : dayKey(next));
  };

  return (
    <section className="home-p-mod" aria-label={t("shell.nav.agenda")} data-home-agenda-view={view}>
      <div className="home-p-mod-head">
        <h2>{t("shell.nav.agenda")}</h2>
        <div className="home-p-head-right">
          <PhoneSectionViewPicker
            sectionLabel={t("shell.nav.agenda")}
            value={view}
            options={PHONE_HOME_VIEW_OPTIONS.agenda}
            onChange={onChangeView}
          />
          <button type="button" className="home-p-mod-link" onClick={() => onOpenAgenda(activeDay)}>
            {t("home.market.seeAll")}
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {view === "week" && (
        <>
          <div className="home-p-week" role="group" aria-label={t("shell.nav.agenda")}>
            {weekDays.map(({ date, key }) => {
              const busy = (days.get(key)?.length ?? 0) > 0;
              const isToday = key === today;
              const isSelected = key === selected;
              const weekday = fmtDate(date, { weekday: "short" }).replace(/\.$/, "");
              return (
                <button
                  key={key}
                  type="button"
                  className={cn("home-p-day", busy && "is-busy")}
                  aria-current={isToday ? "date" : undefined}
                  aria-pressed={isSelected}
                  onClick={() => {
                    haptic("selection");
                    setSelected(key);
                  }}
                >
                  <span>{weekday}</span>
                  <b className="tabular-nums">{fmtNumber(date.getDate())}</b>
                  <i aria-hidden="true" />
                </button>
              );
            })}
          </div>
          {renderRows(rows, selected)}
        </>
      )}

      {view === "ring" && (
        <>
          <div className="home-p-dial" data-home-day-dial>
            <svg
              className="home-p-dial-face"
              width={236}
              height={236}
              viewBox="0 0 236 236"
              role="group"
              aria-label={t("home.phone.ringAria")}
            >
              {HOME_DIAL_TICKS.map((tk) => (
                <line
                  key={tk.i}
                  x1={tk.x0.toFixed(1)}
                  y1={tk.y0.toFixed(1)}
                  x2={tk.x1.toFixed(1)}
                  y2={tk.y1.toFixed(1)}
                  stroke="currentColor"
                  opacity={tk.major ? 0.2 : 0.08}
                  strokeWidth={1}
                />
              ))}
              {!dialSegs.length && (
                <circle
                  cx={HOME_DIAL_C}
                  cy={HOME_DIAL_C}
                  r={(HOME_DIAL_RIN + HOME_DIAL_ROUT) / 2}
                  fill="none"
                  stroke="var(--phone-rule, var(--et-hairline))"
                  strokeWidth={HOME_DIAL_ROUT - HOME_DIAL_RIN}
                />
              )}
              {dialSegs.map((seg) => {
                const isSel = dialSelectedKey === seg.key;
                const d = dialSectorPath(HOME_DIAL_C, HOME_DIAL_C, HOME_DIAL_RIN, HOME_DIAL_ROUT, seg.a0, seg.a1);
                const fill = seg.done
                  ? "var(--foreground)"
                  : isSel || seg.isNext
                    ? "var(--home-dial-next)"
                    : "var(--home-dial-slot)";
                const stroke = seg.done
                  ? "none"
                  : isSel || seg.isNext
                    ? "var(--home-dial-next-stroke)"
                    : "var(--home-dial-slot-stroke)";
                return (
                  <path
                    key={seg.key}
                    className="home-p-dial-slice"
                    d={d}
                    fill={fill}
                    fillRule="evenodd"
                    stroke={stroke}
                    strokeWidth={1}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSel}
                    aria-label={`${seg.entry.event.title}${seg.done ? `, ${t("decks.common.done")}` : ""}`}
                    onClick={() => {
                      haptic("selection");
                      setDialSelectedKey(isSel ? null : seg.key);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setDialSelectedKey(isSel ? null : seg.key);
                      }
                    }}
                  />
                );
              })}
              {dialPip && (
                <circle cx={dialPip[0].toFixed(1)} cy={dialPip[1].toFixed(1)} r={2.5} fill="var(--foreground)" />
              )}
            </svg>
            <div className="home-p-dial-center" aria-live="polite">
              {!loaded ? (
                <span className="m-shimmer h-5 w-24 rounded-[5px]" role="status" aria-label={t("decks.common.loading")} />
              ) : !loaded.calendar ? (
                <span className="text-sm text-muted-foreground">{t("home.calendar.unavailable")}</span>
              ) : dialChosen ? (
                <button
                  type="button"
                  className="home-p-dial-readout"
                  onClick={() => onOpenAgenda(today)}
                >
                  <time className="tabular-nums">
                    {dialChosen.entry.isMoment
                      ? formatClock24(dialChosen.entry.startMin)
                      : `${formatClock24(dialChosen.entry.startMin)} – ${formatClock24(dialChosen.entry.endMin)}`}
                  </time>
                  <strong>{dialChosen.entry.event.title}</strong>
                  <span>{dialChosen.done ? t("decks.common.done") : t("home.phone.ringShare", { percent: fmtNumber(dialChosen.pct) })}</span>
                </button>
              ) : (
                <div className="home-p-dial-readout">
                  <small className="tabular-nums">{t("home.phone.ringPercent", { percent: fmtNumber(dialPct) })}</small>
                  <strong className="is-metric tabular-nums">
                    {dialTotalM === 0
                      ? t("home.phone.ringOpen")
                      : dialDoneM > 0
                        ? formatDurationCompact(dialDoneM)
                        : formatDurationCompact(dialTotalM)}
                  </strong>
                  <span>
                    {dialTotalM === 0
                      ? t("home.phone.ringNoBlocks")
                      : dialDoneM > 0
                        ? t("home.phone.ringOf", { total: formatDurationCompact(dialTotalM), next: dialShortNext })
                        : t("home.phone.ringBlocks", { count: dialSegs.length, n: fmtNumber(dialSegs.length), next: dialShortNext })}
                  </span>
                </div>
              )}
            </div>
          </div>
          {renderRows(rows, today)}
        </>
      )}

      {view === "month" && (
        <>
          <div className="home-p-month-bar">
            <span className="home-p-month-label">{monthHeading}</span>
            <div className="home-p-month-nav">
              <button
                type="button"
                className="home-p-month-today"
                onClick={() => {
                  haptic("light");
                  setSelected(today);
                  setMonthAnchor(fromDayKey(today));
                }}
              >
                {t("home.upcoming.today")}
              </button>
              <button
                type="button"
                className="home-p-month-step"
                aria-label={t("home.calendar.previousMonth")}
                onClick={() => stepMonth(-1)}
              >
                <ChevronLeft className="size-[18px]" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="home-p-month-step"
                aria-label={t("home.calendar.nextMonth")}
                onClick={() => stepMonth(1)}
              >
                <ChevronRight className="size-[18px]" strokeWidth={1.75} />
              </button>
            </div>
          </div>
          <div className="home-p-month-wk" aria-hidden="true">
            {monthWeekdayLabels.map((lbl, idx) => (
              <span key={idx}>{lbl}</span>
            ))}
          </div>
          <div className="home-p-month-grid" role="grid" aria-label={monthHeading}>
            {monthDays.map((date) => {
              const key = dayKey(date);
              if (date.getMonth() !== monthAnchor.getMonth()) return <span key={key} aria-hidden="true" />;
              const busy = (days.get(key)?.length ?? 0) > 0;
              const isToday = key === today;
              const isSelected = key === selected;
              return (
                <button
                  key={key}
                  type="button"
                  className={cn("home-p-month-cell", busy && "is-busy")}
                  aria-current={isToday ? "date" : undefined}
                  aria-pressed={isSelected}
                  onClick={() => {
                    haptic("selection");
                    setSelected(key);
                  }}
                >
                  <b className="tabular-nums">{fmtNumber(date.getDate())}</b>
                  <i aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <div className="home-p-month-divider" />
          {renderRows(rows, selected)}
        </>
      )}

      {view === "activities" && renderRows(rows, today)}
    </section>
  );
}
