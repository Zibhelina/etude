// Interactive 24-hour time grid powering both Week (5-day or 7-day) and Day views.
// Supports drag-to-create (15-min snap), drag-to-move across times & days, bottom-edge resize,
// overlapping column packing, multi-day spanning strip, past-event dimming, GMT badge, and live time pill.
import { useVisibleInterval } from "@/lib/use-visible-interval";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, FileText, MapPin, Repeat } from "lucide-react";
import type { AgendaItem, CalendarInfo, CalendarOccurrence } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { usePhone } from "@/lib/phone";
import {
  EXAM_COLOR,
  TASK_COLOR,
  addDaysKey,
  dayKey,
  dueBadgeTitle,
  eventColor,
  eventDaySpan,
  formatGmtOffset,
  formatHourLabel,
  formatMinutesTime,
  formatShortTime,
  isMultiDaySpan,
  isPastOccurrence,
  moveTimedEvent,
  packSpanBars,
  packTimedEvents,
  safeTag,
  wallClockIsoOnDay,
  type OverlayPrefs,
  type SpanBarItem,
} from "./calendar-utils";

interface TimeGridProps {
  mode: "day" | "week";
  compact?: boolean;
  days: Date[];
  locale: string;
  todayKey: string;
  studyTodayKey?: string;
  rolloverHourLabel?: string | null;
  events: CalendarOccurrence[];
  agendaItems: AgendaItem[];
  forecast: Record<string, number>;
  overlays: OverlayPrefs;
  calMap: Map<string, CalendarInfo>;
  defaultColor: string;
  onSelectDay: (d: Date) => void;
  onOpenStudy: (dayKey: string) => void;
  onOpenAgendaItem: (item: AgendaItem) => void;
  onClickEvent: (ev: CalendarOccurrence, anchorRect: DOMRect) => void;
  onCreateRange: (startIso: string, endIso: string) => void;
  onCreateAllDay: (dateKey: string) => void;
  onMoveOrResizeEvent: (ev: CalendarOccurrence, startIso: string, endIso: string) => void;
}

type DragState =
  | {
      kind: "create";
      pointerId: number;
      col: number;
      originMin: number;
      currentMin: number;
      startX: number;
      startY: number;
      moved: boolean;
    }
  | {
      kind: "move";
      pointerId: number;
      event: CalendarOccurrence;
      color: string;
      durationMin: number;
      grabOffsetMin: number;
      col: number;
      startMin: number;
      startX: number;
      startY: number;
      moved: boolean;
    }
  | {
      kind: "resize";
      pointerId: number;
      event: CalendarOccurrence;
      color: string;
      col: number;
      startMin: number;
      endMin: number;
      startY: number;
      moved: boolean;
    };

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const SNAP_MIN = 15;
const MIN_DURATION_MIN = 15;
const MAX_COLLAPSED_LANES = 3;

const snap = (min: number) => Math.max(0, Math.min(24 * 60, Math.round(min / SNAP_MIN) * SNAP_MIN));

function createRange(origin: number, current: number) {
  const start = Math.min(origin, current, 1440 - MIN_DURATION_MIN);
  return [start, Math.max(origin, current, start + MIN_DURATION_MIN)];
}

export const TimeGrid = memo(function TimeGrid({
  mode,
  compact = false,
  days,
  locale,
  todayKey,
  studyTodayKey = todayKey,
  rolloverHourLabel = null,
  events,
  agendaItems,
  forecast,
  overlays,
  calMap,
  defaultColor,
  onSelectDay,
  onOpenStudy,
  onOpenAgendaItem,
  onClickEvent,
  onCreateRange,
  onCreateAllDay,
  onMoveOrResizeEvent,
}: TimeGridProps) {
  const tag = safeTag(locale);
  const { t } = useI18n();
  const phone = usePhone();
  const laneHeight = phone ? 44 : 24;
  // Half an hour at the phone's 84px/hour leaves 40px between the two gutters.
  const minEventMinutes = phone ? 30 : 24;
  const timeRange = useMemo(() => new Intl.DateTimeFormat(tag, { hour: "numeric", minute: "2-digit" }), [tag]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const scrolledOnce = useRef(false);
  const [drag, renderDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const didDrag = useRef(false);
  const setDrag = (next: DragState | null) => {
    // Pointerup can precede React's render of the final pointermove.
    dragRef.current = next;
    renderDrag(next);
  };
  const [allDayExpanded, setAllDayExpanded] = useState(false);

  // Live current-time tick every 30 s for the horizontal line, dot, gutter pill, and past-event dimming.
  const [now, setNow] = useState(() => new Date());
  useVisibleInterval(() => setNow(new Date()), 30_000);

  // Auto-scroll to ~07:30 (or slightly before current time when earlier) once on mount.
  useEffect(() => {
    if (scrolledOnce.current) return;
    const el = scrollRef.current;
    if (!el) return;
    scrolledOnce.current = true;
    const hourH = parseFloat(getComputedStyle(el).getPropertyValue("--cal-hour-h")) || 56;
    const initNow = new Date();
    const curHour = initNow.getHours() + initNow.getMinutes() / 60;
    const visibleHours = Math.max(1, el.clientHeight / hourH);
    let targetHour = 7.25;
    if (curHour >= 4 && curHour < 7.5) targetHour = Math.max(0, curHour - 1);
    else if (curHour + 0.75 > targetHour + visibleHours) {
      targetHour = Math.max(0, Math.min(24 - visibleHours, curHour - visibleHours + 1.25));
    }
    el.scrollTop = Math.round(targetHour * hourH);
  }, []);

  const dayKeys = useMemo(() => days.map(dayKey), [days]);
  const cols = days.length;
  const gmtAnchor = days[0];
  const gmtLabel = useMemo(() => formatGmtOffset(gmtAnchor ?? new Date(), tag), [gmtAnchor, tag]);
  const dowFmt = useMemo(() => new Intl.DateTimeFormat(tag, { weekday: mode === "day" ? "long" : "short" }), [tag, mode]);

  const todayColIdx = dayKeys.indexOf(todayKey);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const nowTopPct = (nowMinutes / 1440) * 100;
  const nowLabel = formatShortTime(now, tag);
  const nowMs = now.getTime();

  // Separate spanning/all-day events from same-day timed events.
  const { spanBars, timedEvents } = useMemo(() => {
    const spans: SpanBarItem[] = [];
    const timed: CalendarOccurrence[] = [];
    for (const ev of events) {
      if (isMultiDaySpan(ev)) {
        const { startDay, endDay } = eventDaySpan(ev);
        spans.push({
          kind: "event",
          key: `ev:${ev.id}:${ev.occurrenceKey}`,
          title: ev.title,
          color: eventColor(ev, calMap),
          startDay,
          endDay,
          event: ev,
        });
      } else {
        timed.push(ev);
      }
    }
    for (const item of agendaItems) {
      if (item.kind === "exam" && !overlays.exams) continue;
      if (item.kind === "task" && !overlays.tasks) continue;
      spans.push({
        kind: "agenda",
        key: item.kind === "exam" ? `exam:${item.deck}` : `task:${item.noteId}:${item.cardId}:${item.propertyId ?? ""}`,
        title: item.kind === "exam" ? `Exam: ${item.title}` : item.title,
        color: item.kind === "exam" ? EXAM_COLOR : TASK_COLOR,
        startDay: item.date,
        endDay: addDaysKey(item.date, 1),
        item,
      });
    }
    return { spanBars: packSpanBars(spans, dayKeys), timedEvents: timed };
  }, [events, agendaItems, overlays.exams, overlays.tasks, calMap, dayKeys]);

  const totalLanes = useMemo(() => (spanBars.length ? Math.max(...spanBars.map((b) => b.lane)) + 1 : 0), [spanBars]);
  const visibleLanes = allDayExpanded ? totalLanes : Math.min(totalLanes, MAX_COLLAPSED_LANES);
  const hiddenCount = allDayExpanded ? 0 : spanBars.filter((b) => b.lane >= MAX_COLLAPSED_LANES).length;
  const visibleBars = allDayExpanded ? spanBars : spanBars.filter((b) => b.lane < MAX_COLLAPSED_LANES);

  const packedByCol = useMemo(
    () => dayKeys.map((dk) => packTimedEvents(timedEvents, dk, minEventMinutes)),
    [dayKeys, timedEvents, minEventMinutes],
  );

  // Convert pointer client coords to column index & snapped minutes on stage.
  const pointerToSlot = (clientX: number, clientY: number, cachedRect?: DOMRect | null) => {
    const rect = cachedRect ?? stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return { col: 0, min: 0 };
    const relX = Math.max(0, Math.min(rect.width - 1, clientX - rect.left));
    const relY = Math.max(0, Math.min(rect.height, clientY - rect.top));
    const col = Math.max(0, Math.min(cols - 1, Math.floor((relX / rect.width) * cols)));
    const min = (relY / rect.height) * 1440;
    return { col, min };
  };

  const toIsoOnCol = (colIdx: number, minutes: number) => wallClockIsoOnDay(dayKeys[colIdx], minutes);

  // Global pointer move/up listeners only while a drag is active (rAF-coalesced, cached stage rect, snapped-change guarded).
  useEffect(() => {
    if (!drag) return;
    let stageRect: DOMRect | null = stageRef.current?.getBoundingClientRect() ?? null;
    let dragRaf = 0;
    let pending: { pointerId: number; clientX: number; clientY: number } | null = null;
    const invalidateRect = () => { stageRect = null; };
    const getStageRect = () => (stageRect ??= stageRef.current?.getBoundingClientRect() ?? null);

    const applyMove = (pointerId: number, clientX: number, clientY: number) => {
      const cur = dragRef.current;
      if (!cur || pointerId !== cur.pointerId) return;
      const { col, min } = pointerToSlot(clientX, clientY, getStageRect());
      if (cur.kind === "create") {
        const dist = Math.hypot(clientX - cur.startX, clientY - cur.startY);
        const moved = cur.moved || dist >= 6;
        const nextMin = snap(min);
        if (cur.currentMin === nextMin && cur.moved === moved) return;
        setDrag({ ...cur, currentMin: nextMin, moved });
      } else if (cur.kind === "move") {
        const dist = Math.hypot(clientX - cur.startX, clientY - cur.startY);
        const moved = cur.moved || dist >= 6;
        const nextStart = Math.max(0, Math.min(1440 - Math.max(MIN_DURATION_MIN, cur.durationMin), snap(min - cur.grabOffsetMin)));
        if (cur.col === col && cur.startMin === nextStart && cur.moved === moved) return;
        setDrag({ ...cur, col, startMin: nextStart, moved });
      } else {
        const dist = Math.abs(clientY - cur.startY);
        const moved = cur.moved || dist >= 4;
        const nextEnd = Math.max(cur.startMin + MIN_DURATION_MIN, Math.min(1440, snap(min)));
        if (cur.endMin === nextEnd && cur.moved === moved) return;
        setDrag({ ...cur, endMin: nextEnd, moved });
      }
    };

    const onMove = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      pending = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY };
      if (!dragRaf) {
        dragRaf = requestAnimationFrame(() => {
          dragRaf = 0;
          const p = pending;
          pending = null;
          if (p) applyMove(p.pointerId, p.clientX, p.clientY);
        });
      }
    };
    const onUp = (e: PointerEvent) => {
      if (dragRaf) {
        cancelAnimationFrame(dragRaf);
        dragRaf = 0;
      }
      pending = null;
      applyMove(e.pointerId, e.clientX, e.clientY);
      const cur = dragRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      didDrag.current = cur.moved;
      setDrag(null);
      if (cur.kind === "create") {
        if (cur.moved) {
          const [a, b] = createRange(cur.originMin, cur.currentMin);
          onCreateRange(toIsoOnCol(cur.col, a), toIsoOnCol(cur.col, b));
        } else if (e.pointerType !== "touch") {
          const startMin = Math.min(1440 - 30, Math.floor(cur.originMin / 30) * 30);
          onCreateRange(toIsoOnCol(cur.col, startMin), toIsoOnCol(cur.col, Math.min(1440, startMin + 60)));
        }
      } else if (cur.kind === "move" && cur.moved) {
        const { startAt: newStart, endAt: newEnd } = moveTimedEvent(cur.event, dayKeys[cur.col], cur.startMin);
        if (newStart !== cur.event.startAt || newEnd !== cur.event.endAt) {
          onMoveOrResizeEvent(cur.event, newStart, newEnd);
        }
      } else if (cur.kind === "resize" && cur.moved) {
        const newEnd = toIsoOnCol(cur.col, cur.endMin);
        if (newEnd !== cur.event.endAt && Date.parse(newEnd) >= Date.parse(cur.event.startAt)) {
          onMoveOrResizeEvent(cur.event, cur.event.startAt, newEnd);
        }
      }
    };
    const onCancel = () => {
      if (dragRaf) {
        cancelAnimationFrame(dragRaf);
        dragRaf = 0;
      }
      pending = null;
      setDrag(null);
    };
    const scroller = scrollRef.current;
    scroller?.addEventListener("scroll", invalidateRect, { passive: true });
    window.addEventListener("resize", invalidateRect, { passive: true });
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      if (dragRaf) cancelAnimationFrame(dragRaf);
      scroller?.removeEventListener("scroll", invalidateRect);
      window.removeEventListener("resize", invalidateRect);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [Boolean(drag)]); // eslint-disable-line react-hooks/exhaustive-deps

  const gridTemplate = `repeat(${cols}, minmax(0, 1fr))`;

  return (
    <div className="cal-time-wrap" data-mode={mode}>
      {/* Sticky day header row */}
      <div className="cal-time-head">
        <div className="cal-tz-label cal-tabular" title="Local timezone offset">
          {gmtLabel}
        </div>
        <div className="cal-time-head-cols" style={{ gridTemplateColumns: gridTemplate }}>
          {days.map((d, i) => {
            const dk = dayKeys[i];
            const isToday = dk === todayKey;
            const dueCount = overlays.due ? forecast[dk] ?? 0 : 0;
            return (
              <div key={dk} className="cal-day-col-head" data-today={isToday}>
                <span className="cal-day-dow">{dowFmt.format(d)}</span>
                <button
                  type="button"
                  className="cal-day-num cal-tabular"
                  data-today={isToday}
                  aria-current={isToday ? "date" : undefined}
                  onClick={() => onSelectDay(d)}
                  title={`Open ${dk}`}
                >
                  {d.getDate()}
                </button>
                {dueCount > 0 && (
                  <button
                    type="button"
                    className="cal-due-badge cal-tabular"
                    onClick={() => onOpenStudy(dk)}
                    title={dueBadgeTitle(dueCount, dk, studyTodayKey, rolloverHourLabel, t)}
                  >
                    {compact ? dueCount : `${dueCount} due`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Sticky all-day & multi-day spanning strip */}
      <div className="cal-allday-row">
        <div className="cal-allday-gutter">
          <span>All day</span>
          {totalLanes > MAX_COLLAPSED_LANES && (
            <button
              type="button"
              className="mt-1 text-[10px] font-medium text-primary hover:underline phone:min-h-10 phone:min-w-10"
              aria-expanded={allDayExpanded}
              onClick={() => setAllDayExpanded((v) => !v)}
            >
              {allDayExpanded ? "Less" : `+${hiddenCount}`}
            </button>
          )}
        </div>
        <div
          className="cal-allday-grid"
          style={{ height: Math.max(laneHeight + 6, visibleLanes * laneHeight + 8) }}
          onDoubleClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const col = Math.max(0, Math.min(cols - 1, Math.floor(((e.clientX - rect.left) / rect.width) * cols)));
            onCreateAllDay(dayKeys[col]);
          }}
        >
          <div className="cal-allday-bg" style={{ gridTemplateColumns: gridTemplate }}>
            {dayKeys.map((dk) => (
              <div key={dk} className="cal-allday-bg-cell" data-today={dk === todayKey} />
            ))}
          </div>
          {visibleBars.map((p) => {
            const leftPct = (p.startCol / cols) * 100;
            const widthPct = (p.span / cols) * 100;
            const isPast =
              p.bar.kind === "event"
                ? isPastOccurrence(p.bar.event, nowMs, todayKey)
                : p.bar.item.kind === "exam"
                  ? Date.parse(p.bar.item.at) <= nowMs
                  : p.bar.item.date < todayKey;
            const isTentative = p.bar.kind === "event" && p.bar.event.status === "tentative";
            return (
              <button
                key={p.bar.key}
                type="button"
                className="cal-span-bar"
                data-cont-left={p.continuesLeft}
                data-cont-right={p.continuesRight}
                data-tentative={isTentative}
                data-past={isPast}
                style={{
                  "--ev-color": p.bar.color,
                  top: 4 + p.lane * laneHeight,
                  height: laneHeight - 3,
                  left: `calc(${leftPct}% + ${p.continuesLeft ? 0 : 3}px)`,
                  width: `calc(${widthPct}% - ${(p.continuesLeft ? 0 : 3) + (p.continuesRight ? 0 : 3)}px)`,
                } as React.CSSProperties}
                onClick={(e) => {
                  e.stopPropagation();
                  if (p.bar.kind === "event") {
                    onClickEvent(p.bar.event, e.currentTarget.getBoundingClientRect());
                  } else {
                    onOpenAgendaItem(p.bar.item);
                  }
                }}
                title={p.bar.title}
              >
                <span className="cal-event-dot" />
                <span className="truncate">{p.bar.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable 24-hour body */}
      <div ref={scrollRef} className="cal-time-scroll">
        <div className="cal-time-body">
          {/* Left hour gutter + live current-time pill */}
          <div className="cal-hour-gutter">
            {HOURS.slice(1).map((h) => {
              const hourMin = h * 60;
              // Hide static hour label when the live current-time pill overlaps it vertically.
              const nearNow = todayColIdx >= 0 && Math.abs(nowMinutes - hourMin) < 24;
              return (
                <div
                  key={h}
                  className="cal-hour-label cal-tabular"
                  style={{ top: `${(h / 24) * 100}%`, opacity: nearNow ? 0 : 1 }}
                >
                  {formatHourLabel(h, tag)}
                </div>
              );
            })}
            {todayColIdx >= 0 && (
              <div className="cal-now-badge cal-tabular" style={{ top: `${nowTopPct}%` }} aria-label={`Current time ${nowLabel}`}>
                {nowLabel}
              </div>
            )}
          </div>

          {/* Interactive day columns */}
          <div
            ref={stageRef}
            className="cal-cols-stage"
            style={{ gridTemplateColumns: gridTemplate }}
            onPointerDownCapture={() => { didDrag.current = false; }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              if ((e.target as HTMLElement).closest(".cal-event-card")) return;
              const { col, min } = pointerToSlot(e.clientX, e.clientY);
              const snapped = snap(min);
              setDrag({
                kind: "create",
                pointerId: e.pointerId,
                col,
                originMin: snapped,
                currentMin: snapped,
                startX: e.clientX,
                startY: e.clientY,
                moved: false,
              });
            }}
          >
            {/* Subtle hour & half-hour hairlines across full stage */}
            <div className="cal-hour-lines">
              {HOURS.map((h) => (
                <div key={h}>
                  {h > 0 && <div className="cal-hour-line" style={{ top: `${(h / 24) * 100}%` }} />}
                  <div className="cal-half-line" style={{ top: `${((h + 0.5) / 24) * 100}%` }} />
                </div>
              ))}
            </div>

            {days.map((d, colIdx) => {
              const dk = dayKeys[colIdx];
              const isToday = dk === todayKey;
              const dow = d.getDay();
              const isWeekend = dow === 0 || dow === 6;
              const packed = packedByCol[colIdx];
              const showGhostCreate = drag?.kind === "create" && drag.moved && drag.col === colIdx;
              const moveGhost = drag?.kind === "move" && drag.moved && drag.col === colIdx
                ? packTimedEvents([{ ...drag.event, ...moveTimedEvent(drag.event, dk, drag.startMin) }], dk, minEventMinutes)[0]
                : null;
              const showGhostResize = drag?.kind === "resize" && drag.moved && drag.col === colIdx;

              return (
                <div key={dk} className="cal-day-col" data-today={isToday} data-weekend={isWeekend} data-day={dk}>
                  {/* Live current-time line + dot */}
                  {isToday && (
                    <div className="cal-now-line" style={{ top: `${nowTopPct}%` }}>
                      <span className="cal-now-dot" />
                    </div>
                  )}

                  {/* Timed event blocks */}
                  {packed.map((p) => {
                    const ev = p.event;
                    const color = eventColor(ev, calMap);
                    const topPct = (p.startMin / 1440) * 100;
                    const heightPct = (Math.max(p.actualEndMin - p.startMin, minEventMinutes) / 1440) * 100;
                    const durMin = Math.max(0, p.actualEndMin - p.startMin);
                    const isCompact = durMin < 38;
                    const isTall = durMin >= 70;
                    const showDayPills = mode === "day" && durMin >= (ev.location ? 105 : 85);
                    const isNarrow = mode === "week" && (p.colCount >= 2 || compact);
                    const isCrowded = mode === "week" && (p.colCount >= 3 || (compact && p.colCount >= 2));
                    const isPast = isPastOccurrence(ev, nowMs, todayKey);
                    const isBeingDragged =
                      (drag?.kind === "move" || drag?.kind === "resize") &&
                      drag.moved &&
                      drag.event.id === ev.id &&
                      drag.event.occurrenceKey === ev.occurrenceKey;
                    const widthPct = 100 / p.colCount;
                    const leftPct = p.col * widthPct;
                    const calName = calMap.get(ev.calendarId)?.name;

                    return (
                      <div
                        key={`${ev.id}:${ev.occurrenceKey}`}
                        role="button"
                        tabIndex={0}
                        className="cal-event-card"
                        data-compact={isCompact}
                        data-tentative={ev.status === "tentative"}
                        data-past={isPast}
                        data-narrow={isNarrow}
                        data-crowded={isCrowded}
                        data-dragging={isBeingDragged}
                        style={{
                          "--ev-color": color,
                          top: `calc(${topPct}% + 1px)`,
                          height: `calc(${heightPct}% - 2px)`,
                          left: `calc(${leftPct}% + 2px)`,
                          width: `calc(${widthPct}% - 4px)`,
                        } as React.CSSProperties}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          if ((e.target as HTMLElement).closest(".cal-resize-handle")) return;
                          e.stopPropagation();
                          const { min } = pointerToSlot(e.clientX, e.clientY);
                          const durationMin = Math.max(0, (Date.parse(ev.endAt) - Date.parse(ev.startAt)) / 60_000);
                          setDrag({
                            kind: "move",
                            pointerId: e.pointerId,
                            event: ev,
                            color,
                            durationMin,
                            grabOffsetMin: Math.max(0, Math.min(durationMin, min - p.startMin)),
                            col: colIdx,
                            startMin: p.startMin,
                            startX: e.clientX,
                            startY: e.clientY,
                            moved: false,
                          });
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (e.detail && didDrag.current) return;
                          onClickEvent(ev, e.currentTarget.getBoundingClientRect());
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onClickEvent(ev, e.currentTarget.getBoundingClientRect());
                          }
                        }}
                        title={`${ev.title} · ${formatShortTime(ev.startAt, tag)} – ${formatShortTime(ev.endAt, tag)}`}
                      >
                        {isCompact ? (
                          <div className="flex min-w-0 items-center gap-1.5">
                            {!isCrowded && <span className="cal-event-dot" />}
                            <span className="cal-event-title flex-1">{ev.title}</span>
                            {mode === "day" && (
                              <span className="cal-event-meta cal-tabular shrink-0">{formatShortTime(ev.startAt, tag)}</span>
                            )}
                          </div>
                        ) : (
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <div className="flex min-w-0 items-center gap-1.5">
                              {!isCrowded && <span className="cal-event-dot" />}
                              <span className="cal-event-title flex-1">{ev.title}</span>
                              {ev.isRecurring && !isNarrow && <Repeat className="size-2.5 shrink-0 opacity-60" />}
                            </div>
                            <div className={`cal-event-meta cal-tabular ${isNarrow ? "" : "pl-3"}`}>
                              {isNarrow
                                ? formatShortTime(ev.startAt, tag)
                                : timeRange.formatRange(new Date(ev.startAt), new Date(ev.endAt))}
                            </div>
                            {isTall && ev.location && !isNarrow && (
                              <div className="cal-event-meta flex items-center gap-1 pl-3">
                                <MapPin className="size-2.5 shrink-0 opacity-75" />
                                <span className="truncate">{ev.location}</span>
                              </div>
                            )}
                            {showDayPills && (calName || ev.linkedNoteId || ev.linkedDeck) && (
                              <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-3">
                                {calName && (
                                  <span className="inline-flex items-center rounded-full bg-background/45 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                    {calName}
                                  </span>
                                )}
                                {ev.linkedDeck && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-background/45 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                    <BookOpen className="size-2.5" />
                                    {ev.linkedDeck.split("::").pop()}
                                  </span>
                                )}
                                {ev.linkedNoteId && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-background/45 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                    <FileText className="size-2.5" />
                                    Linked note
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        <div
                          className="cal-resize-handle"
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            setDrag({
                              kind: "resize",
                              pointerId: e.pointerId,
                              event: ev,
                              color,
                              col: colIdx,
                              startMin: p.startMin,
                              endMin: Math.max(p.startMin + MIN_DURATION_MIN, p.actualEndMin),
                              startY: e.clientY,
                              moved: false,
                            });
                          }}
                        />
                      </div>
                    );
                  })}

                  {/* Drag-to-create ghost */}
                  {showGhostCreate && drag.kind === "create" && (() => {
                    const [a, b] = createRange(drag.originMin, drag.currentMin);
                    return (
                      <div
                        className="cal-ghost"
                        style={{
                          "--ev-color": defaultColor,
                          top: `${(a / 1440) * 100}%`,
                          height: `${((b - a) / 1440) * 100}%`,
                          left: 2,
                          right: 2,
                        } as React.CSSProperties}
                      >
                        <div className="cal-event-title">New event</div>
                        <div className="cal-event-meta cal-tabular">
                          {formatMinutesTime(a, tag)} – {formatMinutesTime(b, tag)}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Drag-to-move ghost */}
                  {moveGhost && drag?.kind === "move" && (
                    <div
                      className="cal-ghost"
                      style={{
                        "--ev-color": drag.color,
                        top: `${(moveGhost.startMin / 1440) * 100}%`,
                        height: `${((moveGhost.endMin - moveGhost.startMin) / 1440) * 100}%`,
                        left: 2,
                        right: 2,
                      } as React.CSSProperties}
                    >
                      <div className="cal-event-title">{drag.event.title}</div>
                      <div className="cal-event-meta cal-tabular">
                        {formatShortTime(moveGhost.event.startAt, tag)} – {formatShortTime(moveGhost.event.endAt, tag)}
                      </div>
                    </div>
                  )}

                  {/* Resize ghost */}
                  {showGhostResize && drag.kind === "resize" && (
                    <div
                      className="cal-ghost"
                      style={{
                        "--ev-color": drag.color,
                        top: `${(drag.startMin / 1440) * 100}%`,
                        height: `${(Math.max(drag.endMin - drag.startMin, minEventMinutes) / 1440) * 100}%`,
                        left: 2,
                        right: 2,
                      } as React.CSSProperties}
                    >
                      <div className="cal-event-title">{drag.event.title}</div>
                      <div className="cal-event-meta cal-tabular">
                        {formatMinutesTime(drag.startMin, tag)} – {formatMinutesTime(drag.endMin, tag)}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
});
