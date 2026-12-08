// Compact interactive mini-month grid shared by the left sidebar rail and the Year view.
import { useMemo } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { dayKey, monthGridDays, safeTag, startOfWeek } from "./calendar-utils";

interface MiniMonthProps {
  year: number;
  month: number; // 0..11
  locale: string;
  todayKey: string;
  selectedKey?: string;
  highlightWeek?: boolean;
  /** Optional map of YYYY-MM-DD -> count of items (renders a single dot in rail, 1-3 heat dots in heatMode). */
  density?: Record<string, number>;
  heatMode?: boolean;
  showNav?: boolean;
  onPrevMonth?: () => void;
  onNextMonth?: () => void;
  onTitleClick?: () => void;
  onSelectDay: (d: Date) => void;
}

export function MiniMonth({
  year,
  month,
  locale,
  todayKey,
  selectedKey,
  highlightWeek = false,
  density,
  heatMode = false,
  showNav = false,
  onPrevMonth,
  onNextMonth,
  onTitleClick,
  onSelectDay,
}: MiniMonthProps) {
  const tag = safeTag(locale);
  const days = useMemo(() => monthGridDays(year, month, 0), [year, month]);

  const dowLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(tag, { weekday: "narrow" });
    // 2026-02-01 is a Sunday
    return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2026, 1, 1 + i)));
  }, [tag]);

  const title = useMemo(() => {
    const d = new Date(year, month, 1);
    return new Intl.DateTimeFormat(tag, heatMode ? { month: "long" } : { month: "long", year: "numeric" }).format(d);
  }, [year, month, tag, heatMode]);

  const weekKeys = useMemo(() => {
    if (!highlightWeek || !selectedKey) return null;
    const [y, m, d] = selectedKey.split("-").map(Number);
    const start = startOfWeek(new Date(y, m - 1, d), 0);
    const set = new Set<string>();
    for (let i = 0; i < 7; i++) set.add(dayKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)));
    return { set, start: dayKey(start), end: dayKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6)) };
  }, [highlightWeek, selectedKey]);

  return (
    <div className="cal-mini">
      <div className="cal-mini-head">
        <button
          type="button"
          className="cal-mini-title"
          onClick={onTitleClick}
          title={heatMode ? `Open ${title}` : undefined}
        >
          {title}
        </button>
        {showNav && (
          <div className="flex items-center gap-0.5">
            <button type="button" className="cal-icon-btn !h-6 !w-6" onClick={onPrevMonth} aria-label="Previous month">
              <ChevronLeft className="size-3.5" />
            </button>
            <button type="button" className="cal-icon-btn !h-6 !w-6" onClick={onNextMonth} aria-label="Next month">
              <ChevronRight className="size-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className="cal-mini-grid">
        {dowLabels.map((lbl, i) => (
          <div key={i} className="cal-mini-dow">
            {lbl}
          </div>
        ))}
        {days.map((d) => {
          const key = dayKey(d);
          const outside = d.getMonth() !== month;
          const isToday = key === todayKey;
          const isSelected = selectedKey === key && !isToday;
          const inWeek = Boolean(weekKeys?.set.has(key) && !heatMode);
          const count = !outside || !heatMode ? density?.[key] ?? 0 : 0;
          const dots = heatMode ? (count >= 4 ? 3 : count >= 2 ? 2 : count >= 1 ? 1 : 0) : 0;

          return (
            <button
              key={key}
              type="button"
              className="cal-mini-day cal-tabular"
              data-outside={outside}
              data-today={isToday}
              data-selected={isSelected}
              data-in-week={inWeek}
              data-week-start={inWeek && weekKeys?.start === key}
              data-week-end={inWeek && weekKeys?.end === key}
              onClick={() => onSelectDay(d)}
              title={count > 0 ? `${key} · ${count} item${count === 1 ? "" : "s"}` : key}
            >
              <span>{d.getDate()}</span>
              {!heatMode && count > 0 && <span className="cal-mini-dot" />}
              {heatMode && dots > 0 && (
                <span className="cal-year-heat" aria-hidden="true">
                  {Array.from({ length: dots }, (_, k) => (
                    <span
                      key={k}
                      className="cal-year-heat-dot"
                      style={isToday ? { background: "var(--primary-foreground)" } : { opacity: 0.45 + dots * 0.18 }}
                    />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
