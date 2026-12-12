// 6-row Month view with multi-day spanning horizontal bars, timed event dot rows,
// FSRS due-card count badges, "+N more" day overflow popover, and drag-to-move between days.
import { memo, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, MapPin, Plus, Repeat, X } from "lucide-react";
import type { AgendaItem, CalendarInfo, CalendarOccurrence } from "@/lib/api";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import {
  EXAM_COLOR,
  TASK_COLOR,
  addDaysKey,
  dayKey,
  diffDaysKey,
  eventColor,
  eventDaySpan,
  formatShortTime,
  fromDayKey,
  isMultiDaySpan,
  isPastOccurrence,
  monthGridDays,
  packSpanBars,
  safeTag,
  type OverlayPrefs,
  type SpanBarItem,
} from "./calendar-utils";

interface MonthViewProps {
  anchor: Date;
  compact?: boolean;
  locale: string;
  todayKey: string;
  events: CalendarOccurrence[];
  agendaItems: AgendaItem[];
  forecast: Record<string, number>;
  overlays: OverlayPrefs;
  calMap: Map<string, CalendarInfo>;
  onSelectDay: (d: Date) => void;
  onCreateAllDay: (dateKey: string) => void;
  onOpenStudy: () => void;
  onOpenAgendaItem: (item: AgendaItem) => void;
  onClickEvent: (ev: CalendarOccurrence, anchorRect: DOMRect) => void;
  onMoveEventToDay: (ev: CalendarOccurrence, targetDayKey: string) => void;
}

const MAX_ROWS_PER_CELL = 3;
const BAR_H = 22;

export const MonthView = memo(function MonthView({
  anchor,
  compact = false,
  locale,
  todayKey,
  events,
  agendaItems,
  forecast,
  overlays,
  calMap,
  onSelectDay,
  onCreateAllDay,
  onOpenStudy,
  onOpenAgendaItem,
  onClickEvent,
  onMoveEventToDay,
}: MonthViewProps) {
  const tag = safeTag(locale);
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  const [dropDay, setDropDay] = useState<string | null>(null);
  const [draggingEv, setDraggingEv] = useState<CalendarOccurrence | null>(null);
  const [overflow, setOverflow] = useState<{ day: string; rect: DOMRect } | null>(null);
  const [selectedDay, setSelectedDay] = useState<string>(() => dayKey(anchor));
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const nextKey = dayKey(anchor);
    setSelectedDay((prev) => {
      // Keep user's tapped day if it belongs to the same visible month; otherwise snap to anchor/today.
      const [py, pm] = prev.split("-").map(Number);
      if (py === year && pm - 1 === month) return prev;
      const [ty, tm] = todayKey.split("-").map(Number);
      if (ty === year && tm - 1 === month) return todayKey;
      return nextKey;
    });
  }, [anchor, year, month, todayKey]);

  const weeks = useMemo(() => {
    const all = monthGridDays(year, month, 0);
    return Array.from({ length: 6 }, (_, r) => all.slice(r * 7, r * 7 + 7));
  }, [year, month]);

  const dowLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(tag, { weekday: compact ? "narrow" : "short" });
    return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2026, 1, 1 + i)));
  }, [tag, compact]);

  // Split spanning/all-day bars vs single-day timed events.
  const { spanItems, timedByDay, allByDay } = useMemo(() => {
    const spans: SpanBarItem[] = [];
    const timed = new Map<string, CalendarOccurrence[]>();
    const all = new Map<string, (SpanBarItem | { kind: "timed"; key: string; event: CalendarOccurrence; color: string })[]>();
    const pushAll = (dk: string, entry: SpanBarItem | { kind: "timed"; key: string; event: CalendarOccurrence; color: string }) => {
      const list = all.get(dk);
      if (list) list.push(entry);
      else all.set(dk, [entry]);
    };

    for (const ev of events) {
      const color = eventColor(ev, calMap);
      if (isMultiDaySpan(ev)) {
        const { startDay, endDay } = eventDaySpan(ev);
        const bar: SpanBarItem = {
          kind: "event",
          key: `ev:${ev.id}:${ev.occurrenceKey}`,
          title: ev.title,
          color,
          startDay,
          endDay,
          event: ev,
        };
        spans.push(bar);
        const spanDays = Math.min(45, Math.max(1, diffDaysKey(startDay, endDay)));
        for (let i = 0; i < spanDays; i++) pushAll(addDaysKey(startDay, i), bar);
      } else {
        const dk = dayKey(new Date(ev.startAt));
        const list = timed.get(dk);
        if (list) list.push(ev);
        else timed.set(dk, [ev]);
        pushAll(dk, { kind: "timed", key: `t:${ev.id}:${ev.occurrenceKey}`, event: ev, color });
      }
    }

    for (const item of agendaItems) {
      if (item.kind === "exam" && !overlays.exams) continue;
      if (item.kind === "task" && !overlays.tasks) continue;
      const bar: SpanBarItem = {
        kind: "agenda",
        key: item.kind === "exam" ? `exam:${item.deck}` : `task:${item.noteId}:${item.cardId}`,
        title: item.kind === "exam" ? `Exam: ${item.title}` : item.title,
        color: item.kind === "exam" ? EXAM_COLOR : TASK_COLOR,
        startDay: item.date,
        endDay: addDaysKey(item.date, 1),
        item,
      };
      spans.push(bar);
      pushAll(item.date, bar);
    }

    return { spanItems: spans, timedByDay: timed, allByDay: all };
  }, [events, agendaItems, overlays.exams, overlays.tasks, calMap]);

  // Pre-pack multi-day spanning bars for all 6 week rows once per data/month change.
  const packedWeeks = useMemo(
    () =>
      weeks.map((week) => {
        const rowKeys = week.map(dayKey);
        const placed = packSpanBars(spanItems, rowKeys);
        const visibleBars = placed.filter((b) => b.lane < MAX_ROWS_PER_CELL);
        const laneDepthByCol = new Array<number>(7).fill(0);
        const hiddenBarsByCol = new Array<number>(7).fill(0);
        for (const b of placed) {
          for (let c = b.startCol; c < b.startCol + b.span; c++) {
            if (b.lane < MAX_ROWS_PER_CELL) {
              laneDepthByCol[c] = Math.max(laneDepthByCol[c], b.lane + 1);
            } else {
              hiddenBarsByCol[c]++;
            }
          }
        }
        return { week, rowKeys, visibleBars, laneDepthByCol, hiddenBarsByCol };
      }),
    [weeks, spanItems],
  );

  const overflowPresence = usePresence(Boolean(overflow), EXIT_MS.pop);
  const shownOverflow = useRetainedValue(overflow, overflowPresence.mounted);
  useEffect(() => {
    if (compact) setOverflow(null);
  }, [compact]);
  useEffect(() => {
    if (!overflow || compact) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      setOverflow(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [overflow, compact]);
  const overflowItems = shownOverflow ? allByDay.get(shownOverflow.day) ?? [] : [];
  const overflowPos = shownOverflow
    ? (() => {
        const w = 268;
        const estH = Math.min(288, 60 + overflowItems.length * 36);
        const pad = 12;
        const gap = 6;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        let left = shownOverflow.rect.left;
        let originX: "left" | "right" = "left";
        if (left + w > vw - pad) {
          left = shownOverflow.rect.right - w;
          originX = "right";
        }
        left = Math.max(pad, Math.min(vw - w - pad, Math.round(left)));
        const spaceBelow = vh - shownOverflow.rect.bottom - pad;
        const spaceAbove = shownOverflow.rect.top - pad;
        let top: number;
        let originY: "top" | "bottom" = "top";
        if (estH + gap <= spaceBelow || spaceBelow >= spaceAbove) {
          top = Math.max(pad, Math.min(vh - estH - pad, Math.round(shownOverflow.rect.bottom + gap)));
          originY = "top";
        } else {
          top = Math.max(pad, Math.round(shownOverflow.rect.top - estH - gap));
          originY = "bottom";
        }
        return { left, top, origin: `${originY} ${originX}` };
      })()
    : null;

  // Compact Month layout (Apple Calendar / Fantastical pattern) for narrow panes:
  // clean 7-column dot grid on top + scrollable selected-day event list underneath.
  if (compact) {
    const selDate = fromDayKey(selectedDay);
    const selItems = allByDay.get(selectedDay) ?? [];
    const selDue = overlays.due ? forecast[selectedDay] ?? 0 : 0;
    const selHeading = new Intl.DateTimeFormat(tag, {
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(selDate);

    return (
      <div className="cal-month-compact">
        <div className="cal-month-compact-grid-wrap">
          <div className="cal-month-dow-row cal-month-dow-row-compact">
            {dowLabels.map((lbl, i) => (
              <div key={i} className="cal-month-dow cal-month-dow-compact">
                {lbl}
              </div>
            ))}
          </div>
          <div className="cal-month-compact-weeks">
            {weeks.map((week, wIdx) => (
              <div key={wIdx} className="cal-month-compact-week">
                {week.map((d) => {
                  const dk = dayKey(d);
                  const outside = d.getMonth() !== month;
                  const isToday = dk === todayKey;
                  const isSelected = dk === selectedDay;
                  const entries = allByDay.get(dk) ?? [];
                  const dotColors = entries.slice(0, 3).map((entry) => entry.color);
                  const extra = Math.max(0, entries.length - 3);
                  const due = overlays.due ? forecast[dk] ?? 0 : 0;

                  return (
                    <button
                      key={dk}
                      type="button"
                      className="cal-month-compact-cell cal-tabular"
                      data-outside={outside}
                      data-today={isToday}
                      data-selected={isSelected}
                      aria-pressed={isSelected}
                      aria-current={isToday ? "date" : undefined}
                      onClick={() => setSelectedDay(dk)}
                      onDoubleClick={() => onSelectDay(d)}
                      title={
                        entries.length > 0
                          ? `${dk} · ${entries.length} item${entries.length === 1 ? "" : "s"}`
                          : dk
                      }
                    >
                      <span className="cal-month-compact-num" data-today={isToday} data-selected={isSelected}>
                        {d.getDate()}
                      </span>
                      <span className="cal-month-compact-dots" aria-hidden="true">
                        {dotColors.map((col, idx) => (
                          <span key={idx} className="cal-month-compact-dot" style={{ background: col }} />
                        ))}
                        {extra === 0 && dotColors.length === 0 && due > 0 && (
                          <span className="cal-month-compact-dot" style={{ background: "var(--primary)", opacity: 0.6 }} />
                        )}
                        {extra > 0 && <span className="cal-month-compact-plus">+</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <div className="cal-month-day-panel">
          <div className="cal-month-day-panel-head">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                className="truncate text-xs font-semibold text-foreground hover:underline"
                onClick={() => onSelectDay(selDate)}
                title="Open in Day view"
              >
                {selHeading}
              </button>
              {selDue > 0 && (
                <button
                  type="button"
                  className="cal-due-badge cal-tabular !h-4 !px-1.5 !text-[9.5px]"
                  onClick={onOpenStudy}
                  title={`${selDue} FSRS cards due`}
                >
                  {selDue} due
                </button>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                className="cal-month-panel-action"
                onClick={() => onSelectDay(selDate)}
              >
                Day view
              </button>
              <button
                type="button"
                className="cal-icon-btn"
                onClick={() => onCreateAllDay(selectedDay)}
                aria-label={`Add event on ${selHeading}`}
                title="Add event on this day"
              >
                <Plus className="size-3.5" />
              </button>
            </div>
          </div>

          <div className="cal-month-day-panel-list">
            {selItems.length === 0 ? (
              <div className="cal-month-day-empty">
                <span>No events on {selHeading}</span>
                <button
                  type="button"
                  className="cal-month-panel-action"
                  onClick={() => onCreateAllDay(selectedDay)}
                >
                  + Add event
                </button>
              </div>
            ) : (
              selItems.map((entry) => {
                if (entry.kind === "timed") {
                  const ev = entry.event;
                  const calName = calMap.get(ev.calendarId)?.name;
                  const isPast = isPastOccurrence(ev, nowMs, todayKey);
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      className="cal-month-day-row"
                      style={{ opacity: isPast ? 0.66 : 1 }}
                      onClick={(e) => onClickEvent(ev, e.currentTarget.getBoundingClientRect())}
                    >
                      <span className="cal-event-dot !h-2 !w-2" style={{ "--ev-color": entry.color } as React.CSSProperties} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                          <span className="truncate">{ev.title}</span>
                          {ev.isRecurring && <Repeat className="size-3 shrink-0 text-muted-foreground" />}
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-muted-foreground">
                          <span className="cal-tabular">
                            {formatShortTime(ev.startAt, tag)} – {formatShortTime(ev.endAt, tag)}
                          </span>
                          {calName && (
                            <>
                              <span>·</span>
                              <span className="truncate">{calName}</span>
                            </>
                          )}
                          {ev.location && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-0.5 truncate">
                                <MapPin className="size-2.5 shrink-0" />
                                {ev.location}
                              </span>
                            </>
                          )}
                        </span>
                      </span>
                      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" />
                    </button>
                  );
                }
                const isEvent = entry.kind === "event";
                const isPast = isEvent
                  ? isPastOccurrence(entry.event, nowMs, todayKey)
                  : entry.item.kind === "exam"
                    ? Date.parse(entry.item.at) <= nowMs
                    : entry.item.date < todayKey;
                const meta = isEvent
                  ? `All day${calMap.get(entry.event.calendarId)?.name ? ` · ${calMap.get(entry.event.calendarId)?.name}` : ""}`
                  : entry.item.kind === "exam"
                    ? `Exam · ${formatShortTime(entry.item.at, tag)} · ${entry.item.cards} cards`
                    : `Task · ${entry.item.board}`;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    className="cal-month-day-row"
                    style={{ opacity: isPast ? 0.66 : 1 }}
                    onClick={(e) => {
                      if (isEvent) onClickEvent(entry.event, e.currentTarget.getBoundingClientRect());
                      else onOpenAgendaItem(entry.item);
                    }}
                  >
                    <span className="cal-event-dot !h-2 !w-2" style={{ "--ev-color": entry.color } as React.CSSProperties} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-foreground">{entry.title}</span>
                      <span className="cal-tabular mt-0.5 block truncate text-[11.5px] text-muted-foreground">{meta}</span>
                    </span>
                    <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" />
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="cal-month-wrap">
      <div className="cal-month-dow-row">
        {dowLabels.map((lbl, i) => (
          <div key={i} className="cal-month-dow">
            {lbl}
          </div>
        ))}
      </div>

      <div className="cal-month-rows">
        {packedWeeks.map(({ week, rowKeys, visibleBars, laneDepthByCol, hiddenBarsByCol }, wIdx) => {
          return (
            <div key={wIdx} className="cal-month-week">
              {week.map((d, cIdx) => {
                const dk = rowKeys[cIdx];
                const outside = d.getMonth() !== month;
                const isToday = dk === todayKey;
                const dueCount = overlays.due ? forecast[dk] ?? 0 : 0;
                const usedLanes = laneDepthByCol[cIdx];
                const dayTimed = timedByDay.get(dk) ?? [];
                const slotsLeft = Math.max(0, MAX_ROWS_PER_CELL - usedLanes);
                const shownTimed = dayTimed.slice(0, slotsLeft);
                const hiddenCount = hiddenBarsByCol[cIdx] + Math.max(0, dayTimed.length - shownTimed.length);

                return (
                  <div
                    key={dk}
                    className="cal-month-cell"
                    data-outside={outside}
                    data-today={isToday}
                    data-drop={dropDay === dk}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("button")) return;
                      onCreateAllDay(dk);
                    }}
                    onDragOver={(e) => {
                      if (!draggingEv) return;
                      e.preventDefault();
                      if (dropDay !== dk) setDropDay(dk);
                    }}
                    onDragLeave={() => {
                      if (dropDay === dk) setDropDay(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDropDay(null);
                      if (draggingEv) {
                        onMoveEventToDay(draggingEv, dk);
                        setDraggingEv(null);
                      }
                    }}
                  >
                    <div className="cal-month-cell-head">
                      <button
                        type="button"
                        className="cal-month-day-btn cal-tabular"
                        data-outside={outside}
                        data-today={isToday}
                        aria-current={isToday ? "date" : undefined}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectDay(d);
                        }}
                        title={`Zoom to ${dk}`}
                      >
                        {d.getDate() === 1 && !isToday
                          ? new Intl.DateTimeFormat(tag, { month: "short", day: "numeric" }).format(d)
                          : d.getDate()}
                      </button>
                      {dueCount > 0 && (
                        <button
                          type="button"
                          className="cal-due-badge cal-tabular !h-4 !px-1.5 !text-[9.5px]"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenStudy();
                          }}
                          title={`${dueCount} FSRS cards due`}
                        >
                          {dueCount}
                        </button>
                      )}
                    </div>

                    {/* Spacer reserving room for spanning horizontal bars overlapping this column */}
                    {usedLanes > 0 && <div style={{ height: usedLanes * BAR_H, flexShrink: 0 }} />}

                    <div className="flex min-h-0 flex-col gap-0.5 overflow-hidden">
                      {shownTimed.map((ev) => {
                        const color = eventColor(ev, calMap);
                        return (
                          <button
                            key={`${ev.id}:${ev.occurrenceKey}`}
                            type="button"
                            draggable
                            onDragStart={() => setDraggingEv(ev)}
                            onDragEnd={() => {
                              setDraggingEv(null);
                              setDropDay(null);
                            }}
                            className="cal-month-timed-item"
                            data-past={isPastOccurrence(ev, nowMs, todayKey)}
                            style={{ "--ev-color": color } as React.CSSProperties}
                            onClick={(e) => {
                              e.stopPropagation();
                              onClickEvent(ev, e.currentTarget.getBoundingClientRect());
                            }}
                            title={`${formatShortTime(ev.startAt, tag)} ${ev.title}`}
                          >
                            <span className="cal-event-dot" />
                            <span className="cal-month-timed-time cal-tabular shrink-0 text-[10px] text-muted-foreground">
                              {formatShortTime(ev.startAt, tag)}
                            </span>
                            <span className="truncate font-[480]">{ev.title}</span>
                          </button>
                        );
                      })}
                      {hiddenCount > 0 && (
                        <button
                          type="button"
                          className="cal-month-more cal-tabular"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOverflow({ day: dk, rect: e.currentTarget.getBoundingClientRect() });
                          }}
                        >
                          +{hiddenCount} more
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Absolute overlay layer for multi-day / all-day spanning bars across this 7-day row */}
              {visibleBars.map((p) => {
                const { bar } = p;
                const leftPct = (p.startCol / 7) * 100;
                const widthPct = (p.span / 7) * 100;
                const isPast =
                  bar.kind === "event"
                    ? isPastOccurrence(bar.event, nowMs, todayKey)
                    : bar.item.kind === "exam"
                      ? Date.parse(bar.item.at) <= nowMs
                      : bar.item.date < todayKey;
                const isTentative = bar.kind === "event" && bar.event.status === "tentative";
                return (
                  <button
                    key={bar.key}
                    type="button"
                    draggable={bar.kind === "event"}
                    onDragStart={() => {
                      if (bar.kind === "event") setDraggingEv(bar.event);
                    }}
                    onDragEnd={() => {
                      setDraggingEv(null);
                      setDropDay(null);
                    }}
                    className="cal-span-bar !h-[19px]"
                    data-cont-left={p.continuesLeft}
                    data-cont-right={p.continuesRight}
                    data-tentative={isTentative}
                    data-past={isPast}
                    style={{
                      "--ev-color": bar.color,
                      top: 29 + p.lane * BAR_H,
                      left: `calc(${leftPct}% + ${p.continuesLeft ? 0 : 4}px)`,
                      width: `calc(${widthPct}% - ${(p.continuesLeft ? 0 : 4) + (p.continuesRight ? 0 : 4)}px)`,
                    } as React.CSSProperties}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (bar.kind === "event") {
                        onClickEvent(bar.event, e.currentTarget.getBoundingClientRect());
                      } else {
                        onOpenAgendaItem(bar.item);
                      }
                    }}
                    title={bar.title}
                  >
                    <span className="cal-event-dot" />
                    <span className="truncate">{bar.title}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>

      {/* Overflow popover for "+N more" */}
      {overflowPresence.mounted && shownOverflow && overflowPos &&
        createPortal(
          <>
            <div
              className="et-modal-scrim fixed inset-0 z-[65]"
              data-state={overflowPresence.state}
              data-closing={overflowPresence.closing ? "" : undefined}
              onClick={() => setOverflow(null)}
              aria-hidden="true"
            />
            <div
              className="cal-popover-card et-glass-popover !w-[268px] !p-3"
              style={{ left: overflowPos.left, top: overflowPos.top, transformOrigin: overflowPos.origin }}
              role="dialog"
              aria-label={`Events on ${shownOverflow.day}`}
              {...overflowPresence.props}
              data-state={overflow ? "open" : overflowPresence.state}
            >
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                className="text-xs font-semibold text-foreground hover:underline"
                onClick={() => {
                  const target = fromDayKey(shownOverflow.day);
                  setOverflow(null);
                  onSelectDay(target);
                }}
              >
                {new Intl.DateTimeFormat(tag, { weekday: "short", month: "short", day: "numeric" }).format(fromDayKey(shownOverflow.day))}
              </button>
              <button type="button" className="cal-icon-btn" onClick={() => setOverflow(null)} aria-label="Close">
                <X className="size-3.5" />
              </button>
            </div>
            <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
              {overflowItems.map((entry) => {
                if (entry.kind === "timed") {
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      className="cal-month-timed-item !h-8 !px-2"
                      style={{ "--ev-color": entry.color } as React.CSSProperties}
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        setOverflow(null);
                        onClickEvent(entry.event, r);
                      }}
                    >
                      <span className="cal-event-dot" />
                      <span className="cal-tabular shrink-0 text-[10.5px] text-muted-foreground">
                        {formatShortTime(entry.event.startAt, tag)}
                      </span>
                      <span className="truncate font-[480]">{entry.event.title}</span>
                    </button>
                  );
                }
                return (
                  <button
                    key={entry.key}
                    type="button"
                    className="cal-month-timed-item !h-8 !px-2 font-medium"
                    style={{ "--ev-color": entry.color } as React.CSSProperties}
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setOverflow(null);
                      if (entry.kind === "event") onClickEvent(entry.event, r);
                      else onOpenAgendaItem(entry.item);
                    }}
                  >
                    <span className="cal-event-dot" />
                    <span className="truncate">{entry.title}</span>
                  </button>
                );
              })}
            </div>
          </div>
          </>,
          document.body,
        )}
    </div>
  );
});
