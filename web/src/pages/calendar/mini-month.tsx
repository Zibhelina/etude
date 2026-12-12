// Compact interactive mini-month grid shared by the left sidebar rail and the Year view.
import { useMemo, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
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
  dotColors?: Record<string, string[]>;
  heatMode?: boolean;
  showNav?: boolean;
  onToday?: () => void;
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
  dotColors,
  heatMode = false,
  showNav = false,
  onToday,
  onPrevMonth,
  onNextMonth,
  onTitleClick,
  onSelectDay,
}: MiniMonthProps) {
  const { t } = useI18n();
  const grid = useRef<HTMLDivElement>(null);
  const tag = safeTag(locale);
  const dayLabel = useMemo(() => new Intl.DateTimeFormat(tag, { dateStyle: "full" }), [tag]);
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

  const navClass = onToday ? "cal-icon-btn" : "cal-icon-btn !h-6 !w-6";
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
            {onToday && <button type="button" className="cal-mini-today" onClick={onToday}>{t("home.upcoming.today")}</button>}
            <button type="button" className={navClass} onClick={onPrevMonth} aria-label={t("home.calendar.previousMonth")}>
              <ChevronLeft className="size-3.5" />
            </button>
            <button type="button" className={navClass} onClick={onNextMonth} aria-label={t("home.calendar.nextMonth")}>
              <ChevronRight className="size-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className="cal-mini-grid" ref={grid}>
        {dowLabels.map((lbl, i) => (
          <div key={i} className="cal-mini-dow">
            {lbl}
          </div>
        ))}
        {days.map((d) => {
          const key = dayKey(d);
          const outside = d.getMonth() !== month;
          const isToday = key === todayKey;
          const isSelected = selectedKey === key && (!isToday || !!dotColors);
          const inWeek = Boolean(weekKeys?.set.has(key) && !heatMode);
          const count = !outside || !heatMode ? density?.[key] ?? 0 : 0;
          const dots = heatMode ? (count >= 4 ? 3 : count >= 2 ? 2 : count >= 1 ? 1 : 0) : 0;

          return (
            <button
              key={key}
              type="button"
              className="cal-mini-day cal-tabular"
              data-outside={outside}
              data-day={key}
              aria-label={onToday ? dayLabel.format(d) : undefined}
              tabIndex={onToday && selectedKey && !isSelected ? -1 : undefined}
              aria-current={isToday ? "date" : undefined}
              aria-pressed={selectedKey ? selectedKey === key : undefined}
              data-today={isToday}
              data-selected={isSelected}
              data-in-week={inWeek}
              data-week-start={inWeek && weekKeys?.start === key}
              data-week-end={inWeek && weekKeys?.end === key}
              onClick={() => onSelectDay(d)}
              onKeyDown={onToday ? (e) => {
                const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
                if (!delta || e.metaKey || e.ctrlKey || e.altKey) return;
                e.preventDefault();
                const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta);
                onSelectDay(next);
                requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(`[data-day="${dayKey(next)}"]`)?.focus());
              } : undefined}
              title={count > 0 ? `${key} · ${count} item${count === 1 ? "" : "s"}` : key}
            >
              <span>{d.getDate()}</span>
              {!heatMode && !dotColors && count > 0 && <span className="cal-mini-dot" />}
              {!heatMode && dotColors?.[key] && (
                <span className="cal-mini-dots" aria-hidden="true">
                  {dotColors[key].map((color, i) => (
                    <span key={i} className="cal-mini-dot" style={{ backgroundColor: isSelected ? "currentColor" : color }} />
                  ))}
                </span>
              )}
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
