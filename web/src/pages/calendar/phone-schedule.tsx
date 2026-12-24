import { useMemo } from "react";
import { Check, ChevronRight } from "lucide-react";
import type { CalendarOccurrence } from "@/lib/api";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { PhoneCheck } from "./phone-ui";
import { formatClock24, formatDurationCompact, packPhoneTimeline, type PhoneTimedEntry } from "./calendar-utils";

export interface PhoneAllDayRowItem {
  key: string;
  title: string;
  meta: string;
  emphasis?: boolean;
  done?: boolean;
  onClick: (rect: DOMRect) => void;
}

export function PhoneAllDaySection({
  items,
  showHeading = true,
}: {
  items: PhoneAllDayRowItem[];
  showHeading?: boolean;
}) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <section
      aria-label={t("calendar.allDayGoals")}
      className={cn("cal-ad-section", !showHeading && "is-compact")}
      data-phone-allday
    >
      {showHeading && <div className="cal-ad-head">{t("calendar.allDayGoals")}</div>}
      <div className="cal-ad-list">
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            className={cn("cal-ad-row", item.emphasis && "is-emphasis", item.done && "is-done")}
            onClick={(e) => {
              haptic("light");
              item.onClick(e.currentTarget.getBoundingClientRect());
            }}
          >
            <i className="cal-ad-bar" aria-hidden="true" />
            <span className="cal-ad-title">{item.title}</span>
            {item.meta && <span className="cal-ad-meta cal-tabular">{item.meta}</span>}
            {item.done ? (
              <Check className="cal-ad-chev size-3.5" strokeWidth={2.4} aria-label={t("calendar.event.completed")} />
            ) : (
              <ChevronRight className="cal-ad-chev size-3.5" aria-hidden="true" />
            )}
          </button>
        ))}
      </div>
    </section>
  );
}

export function PhoneScheduleRows({
  timed,
  compact,
  doneKeys,
  selectedKey,
  onToggleDone,
  onSelectKey,
  onOpenEvent,
}: {
  timed: PhoneTimedEntry[];
  compact: boolean;
  doneKeys: ReadonlySet<string>;
  selectedKey: string | null;
  onToggleDone: (key: string) => void;
  onSelectKey: (key: string) => void;
  onOpenEvent: (ev: CalendarOccurrence, rect: DOMRect) => void;
}) {
  const { t } = useI18n();
  return (
    <section className={cn("cal-p-rows", compact && "is-compact")} data-phone-schedule>
      <h3>{t(compact ? "calendar.timed" : "calendar.schedule")}</h3>
      {!timed.length ? (
        <p className="cal-p-empty">{t("calendar.noTimed")}</p>
      ) : (
        timed.map((item) => {
          const isDone = doneKeys.has(item.key);
          const isSelected = !compact && selectedKey === item.key;
          const rangeText = item.isMoment
            ? formatClock24(item.startMin)
            : `${formatClock24(item.startMin)} – ${formatClock24(item.endMin)}`;
          const durText = item.isMoment ? "" : formatDurationCompact(item.durationMin);
          const extra = item.event.location || item.event.linkedDeck || "";
          const meta = compact
            ? [durText, extra].filter(Boolean).join(" · ")
            : [rangeText, durText, extra].filter(Boolean).join(" · ");

          return (
            <div
              key={item.key}
              className={cn("cal-p-entry", isDone && "is-done", isSelected && "is-selected")}
              data-check-row
            >
              <button
                type="button"
                className="cal-p-event-hit"
                aria-pressed={compact ? undefined : isSelected}
                onClick={(e) => {
                  haptic("light");
                  if (compact) onOpenEvent(item.event, e.currentTarget.getBoundingClientRect());
                  else onSelectKey(item.key);
                }}
              >
                {compact && <time className="cal-p-rail cal-tabular">{formatClock24(item.startMin)}</time>}
                <i className={cn("cal-p-marker", item.isMoment && "is-moment")} aria-hidden="true" />
                <span className="cal-p-event-copy" data-check-label>
                  <strong className="truncate">{item.event.title}</strong>
                  {meta && <small className="cal-tabular truncate">{meta}</small>}
                </span>
              </button>
              <PhoneCheck
                checked={isDone}
                label={t("calendar.event.completeNamed", { title: item.event.title })}
                onToggle={() => onToggleDone(item.key)}
              />
            </div>
          );
        })
      )}
    </section>
  );
}

const PX_PER_HR = 58;

export function PhoneHourlyTimeline({
  timed,
  isToday,
  nowMin,
  dueCount,
  doneKeys,
  onToggleDone,
  onOpenEvent,
  onOpenStudy,
  onCreateAt,
}: {
  timed: PhoneTimedEntry[];
  isToday: boolean;
  nowMin: number;
  dueCount: number;
  doneKeys: ReadonlySet<string>;
  onToggleDone: (key: string) => void;
  onOpenEvent: (ev: CalendarOccurrence, rect: DOMRect) => void;
  onOpenStudy: () => void;
  onCreateAt: (startMin: number) => void;
}) {
  const { t } = useI18n();
  const packed = useMemo(() => packPhoneTimeline(timed), [timed]);

  const startHr = useMemo(() => {
    const earliest = timed.reduce((min, item) => Math.min(min, Math.floor(item.startMin / 60)), 8);
    return Math.max(0, Math.min(8, earliest));
  }, [timed]);

  const endHr = useMemo(() => {
    const latest = timed.reduce(
      (max, item) => Math.max(max, Math.ceil((item.isMoment ? item.startMin + 45 : item.endMin) / 60)),
      20,
    );
    return Math.min(24, Math.max(20, latest));
  }, [timed]);

  const yOf = (m: number) => ((m - startHr * 60) / 60) * PX_PER_HR;
  const totalH = (endHr - startHr) * PX_PER_HR + 26;
  const firstPendingKey = useMemo(
    () => timed.find((item) => !item.isMoment && !doneKeys.has(item.key))?.key ?? "",
    [timed, doneKeys],
  );

  const freeWindow = useMemo(() => {
    if (!isToday || dueCount <= 0 || !timed.length) return null;
    let prevEnd: number | null = null;
    for (const ev of timed) {
      if (prevEnd !== null && ev.startMin - prevEnd >= 90 && prevEnd <= nowMin && ev.startMin > nowMin) {
        // Leave room for the now line above and the next block below.
        if (ev.startMin - nowMin < 60) return null;
        return { duration: ev.startMin - prevEnd, midMin: Math.min(ev.startMin - 25, Math.max(nowMin + 45, (prevEnd + ev.startMin) / 2)) };
      }
      prevEnd = Math.max(prevEnd ?? 0, ev.isMoment ? ev.startMin + 15 : ev.endMin);
    }
    return null;
  }, [isToday, dueCount, timed, nowMin]);

  return (
    <section className="cal-t2-wrap" aria-label={t("calendar.mode.timeline.name")} data-phone-timeline="t2">
      <div
        className="cal-t2-grid"
        style={{ height: `${totalH}px` }}
        onClick={(e) => {
          if (e.target !== e.currentTarget) return;
          const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
          const min = startHr * 60 + Math.floor(((y / PX_PER_HR) * 60) / 30) * 30;
          if (min < 0 || min > 23 * 60 + 30) return;
          haptic("light");
          onCreateAt(min);
        }}
      >
        {Array.from({ length: endHr - startHr + 1 }, (_, idx) => {
          const hr = startHr + idx;
          const nowDelta = isToday ? Math.abs(nowMin - hr * 60) : Infinity;
          const hideLabel = nowDelta < 16;
          const hideRule = nowDelta < 6;
          return (
            <div key={hr} className="cal-t2-hour" style={{ top: `${(idx * PX_PER_HR).toFixed(1)}px` }}>
              <time
                className="cal-tabular"
                aria-hidden={hideLabel || undefined}
                style={hideLabel ? { visibility: "hidden" } : undefined}
              >
                {hr === 24 ? "24:00" : formatClock24(hr * 60)}
              </time>
              <i aria-hidden="true" style={hideRule ? { opacity: 0 } : undefined} />
            </div>
          );
        })}

        {!timed.length && (
          <p className="cal-t2-open" style={{ top: `${yOf((startHr + 2) * 60 + 30).toFixed(1)}px` }}>
            {t("calendar.timelineEmpty")}
          </p>
        )}

        {packed.map(({ entry, col, colCount, nextStart, coversPrevious }) => {
          const { key, event: ev } = entry;
          const checked = doneKeys.has(key);
          const column: React.CSSProperties =
            colCount > 1
              ? {
                  left: `calc(48px + ((100% - 48px) * ${col} / ${colCount}))`,
                  width: `calc(((100% - 48px) / ${colCount}) - ${col < colCount - 1 ? 4 : 0}px)`,
                  right: "auto",
                }
              : {};
          const check = (
            <PhoneCheck
              small
              checked={checked}
              label={t("calendar.event.completeNamed", { title: ev.title })}
              onToggle={() => onToggleDone(key)}
            />
          );
          const open = (e: React.MouseEvent<HTMLButtonElement>) => {
            haptic("light");
            onOpenEvent(ev, e.currentTarget.getBoundingClientRect());
          };

          if (entry.isMoment) {
            const top = coversPrevious ? yOf(entry.startMin) + 1 : Math.max(2, yOf(entry.startMin) - 14);
            return (
              <div
                key={key}
                className={cn("cal-t2-moment", checked && "is-done")}
                style={{ ...column, top: `${top.toFixed(1)}px` }}
                data-check-row
              >
                <button type="button" className="cal-t2-mhit" onClick={open}>
                  <i className="cal-t2-mdot" aria-hidden="true" />
                  <span className="truncate" data-check-label>{ev.title}</span>
                  {entry.startMin % 60 !== 0 && <small className="cal-tabular">{formatClock24(entry.startMin)}</small>}
                </button>
                {check}
              </div>
            );
          }

          const natural = (entry.durationMin / 60) * PX_PER_HR - 4;
          const room = ((nextStart - entry.startMin) / 60) * PX_PER_HR - 4;
          const height = natural >= 44 ? natural : Math.max(25, Math.min(44, room));
          const compact = height < 38;
          const tag = ev.linkedDeck || ev.location || "";
          const range = `${formatClock24(entry.startMin)} – ${entry.endMin === 1440 ? "24:00" : formatClock24(entry.endMin)}`;
          return (
            <div
              key={key}
              className={cn("cal-t2-ev", checked && "is-done", key === firstPendingKey && "is-active", compact && "is-compact")}
              style={{ ...column, top: `${(yOf(entry.startMin) + 2).toFixed(1)}px`, height: `${height.toFixed(1)}px` }}
              data-check-row
            >
              <i className="cal-t2-bar" aria-hidden="true" />
              <button type="button" className="cal-t2-ehit" onClick={open}>
                <span className="cal-t2-ev-copy" data-check-label>
                  <b className="truncate">{ev.title}</b>
                  <small className="cal-tabular truncate">{!compact && tag ? `${range} · ${tag}` : range}</small>
                </span>
              </button>
              {check}
            </div>
          );
        })}

        {freeWindow && (
          <div className="cal-t2-free-hint" style={{ top: `${yOf(freeWindow.midMin).toFixed(1)}px` }}>
            <span>{t("calendar.freeWindow", { time: formatDurationCompact(freeWindow.duration) })}</span>
            <button
              type="button"
              className="cal-t2-free-cta"
              onClick={() => {
                haptic("light");
                onOpenStudy();
              }}
            >
              {t("calendar.studyCards", { n: dueCount })} ›
            </button>
          </div>
        )}

        {isToday && nowMin >= startHr * 60 && nowMin <= endHr * 60 && (
          <div className="cal-t2-now" style={{ top: `${yOf(nowMin).toFixed(1)}px` }} data-phone-now>
            <time className="cal-tabular">{formatClock24(nowMin)}</time>
            <i aria-hidden="true" />
            <span aria-hidden="true" />
          </div>
        )}
      </div>
    </section>
  );
}
