import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { prefersReducedMotion } from "@/lib/reduce-motion";
import { cn } from "@/lib/utils";
import { dayKey, dynamicMonthWeeks, startOfWeek } from "./calendar-utils";
import type { PhoneAgendaView } from "./calendar-prefs";

const PHONE_VIEWS: PhoneAgendaView[] = ["dial", "timeline", "list", "month"];

function PhoneAgendaModeIcon({ mode, size = 16 }: { mode: PhoneAgendaView; size?: number }) {
  const d =
    mode === "dial"
      ? "M12 3a9 9 0 1 0 9 9M12 7v5l4 2M16 4a9 9 0 0 1 4 4"
      : mode === "timeline"
        ? "M4 4v16M8 6h11a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H8V6Zm0 8h8a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H8v-5Z"
        : mode === "month"
          ? "M5 5h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM8 3v4m8-4v4M3 10h18M8 14h.01M12 14h.01M16 14h.01"
          : "M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11";
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d={d} />
    </svg>
  );
}

export function PhoneViewPicker({
  view,
  iconOnly,
  onChange,
}: {
  view: PhoneAgendaView;
  iconOnly?: boolean;
  onChange: (next: PhoneAgendaView) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const options = () => [...(wrapRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitemradio]") ?? [])];

  useEffect(() => {
    if (!open) return;
    wrapRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  return (
    <div
      ref={wrapRef}
      className="cal-p-view-picker"
      onKeyDown={(e) => {
        if (!open) return;
        if (e.key === "Escape") {
          e.preventDefault();
          close();
          return;
        }
        if (e.key === "Tab") {
          setOpen(false);
          return;
        }
        const list = options();
        const at = list.indexOf(document.activeElement as HTMLButtonElement);
        const next = {
          ArrowDown: (at + 1) % list.length,
          ArrowUp: (at - 1 + list.length) % list.length,
          Home: 0,
          End: list.length - 1,
        }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        list[next]?.focus();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="cal-p-view-trigger"
        aria-label={t("calendar.mode.trigger", { view: t(`calendar.mode.${view}.name`) })}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          haptic("light");
          setOpen((v) => !v);
        }}
      >
        <PhoneAgendaModeIcon mode={view} size={16} />
        {!iconOnly && <span>{t(`calendar.mode.${view}.short`)}</span>}
        <ChevronDown className="size-3.5 opacity-60" strokeWidth={2.2} aria-hidden="true" />
      </button>
      {open && (
        <div className="cal-p-view-menu" role="menu" aria-label={t("calendar.mode.label")}>
          {PHONE_VIEWS.map((id) => {
            const active = id === view;
            return (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className="cal-p-view-option"
                onClick={() => {
                  haptic("selection");
                  close();
                  if (!active) onChange(id);
                }}
              >
                <PhoneAgendaModeIcon mode={id} size={19} />
                <span>
                  <span className="block leading-tight">{t(`calendar.mode.${id}.name`)}</span>
                  <small>{t(`calendar.mode.${id}.hint`)}</small>
                </span>
                {active ? <Check className="size-4" strokeWidth={2.4} aria-hidden="true" /> : <span />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function PhoneMonthGrid({
  anchor,
  todayKey,
  expanded,
  locale,
  busyDays,
  onSelectDay,
  onStep,
}: {
  anchor: Date;
  todayKey: string;
  expanded: boolean;
  locale: string;
  busyDays: ReadonlySet<string>;
  onSelectDay: (d: Date) => void;
  /** Steps one week, or one month while the grid is open. */
  onStep: (dir: -1 | 1) => void;
}) {
  const { t } = useI18n();
  const anchorKey = dayKey(anchor);
  const activeMonth = anchor.getMonth();
  const { days, rows } = useMemo(
    () => dynamicMonthWeeks(anchor.getFullYear(), activeMonth, 1),
    [anchor, activeMonth],
  );
  const activeWeekStartKey = useMemo(() => dayKey(startOfWeek(anchor, 1)), [anchor]);
  const weekRowIndex = useMemo(() => {
    const idx = days.findIndex((d) => dayKey(d) === activeWeekStartKey);
    return idx >= 0 ? Math.floor(idx / 7) : 0;
  }, [days, activeWeekStartKey]);

  const weekdayLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
    // 2026-01-05 is a Monday.
    return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2026, 0, 5 + i)));
  }, [locale]);

  const fullFmt = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric", year: "numeric" }),
    [locale],
  );

  const pagerRef = useRef<HTMLDivElement>(null);
  const swipeRef = useRef<{ id: number; x: number; y: number; dx: number; locked: boolean } | null>(null);
  const enterRef = useRef<-1 | 0 | 1>(0);

  // The swiped-in week or month arrives from the side it was pulled from.
  useLayoutEffect(() => {
    const dir = enterRef.current;
    const pager = pagerRef.current;
    enterRef.current = 0;
    if (!dir || !pager || prefersReducedMotion()) return;
    pager.animate(
      [{ transform: `translateX(${dir * 56}px)`, opacity: 0 }, { transform: "translateX(0)", opacity: 1 }],
      { duration: 260, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
    );
  }, [anchorKey]);

  const endSwipe = (cancelled: boolean) => {
    const swipe = swipeRef.current;
    const pager = pagerRef.current;
    swipeRef.current = null;
    if (!swipe?.locked || !pager) return;
    pager.style.transform = "";
    if (cancelled || Math.abs(swipe.dx) < 44) {
      if (!prefersReducedMotion()) {
        pager.animate([{ transform: `translateX(${swipe.dx * 0.6}px)` }, { transform: "translateX(0)" }], { duration: 220, easing: "ease-out" });
      }
      return;
    }
    const dir = swipe.dx < 0 ? 1 : -1;
    haptic("selection");
    enterRef.current = dir;
    onStep(dir);
  };

  return (
    <div className={cn("cal-p-cal-wrap", expanded && "is-expanded")} data-phone-month-grid="m3">
      <div className="cal-p-weekdays" aria-hidden="true">
        {weekdayLabels.map((lbl, idx) => (
          <span key={idx}>{lbl}</span>
        ))}
      </div>
      <div
        className="cal-p-calendar"
        role="group"
        aria-label={t(expanded ? "calendar.monthGrid" : "calendar.weekStrip")}
        data-no-swipe=""
        style={{ "--cal-p-rows": rows } as React.CSSProperties}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return;
          swipeRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, locked: false };
        }}
        onPointerMove={(e) => {
          const swipe = swipeRef.current;
          if (!swipe || swipe.id !== e.pointerId) return;
          swipe.dx = e.clientX - swipe.x;
          if (!swipe.locked) {
            const dy = Math.abs(e.clientY - swipe.y);
            if (Math.abs(swipe.dx) < 10 || Math.abs(swipe.dx) <= dy * 1.35) return;
            swipe.locked = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          if (pagerRef.current) pagerRef.current.style.transform = `translateX(${(swipe.dx * 0.6).toFixed(1)}px)`;
        }}
        onPointerUp={() => endSwipe(false)}
        onPointerCancel={() => endSwipe(true)}
      >
        <div ref={pagerRef}>
          <div
            className="cal-p-date-grid"
            style={{ "--cal-p-week": weekRowIndex } as React.CSSProperties}
          >
            {days.map((d, idx) => {
              const dk = dayKey(d);
              const inMonth = d.getMonth() === activeMonth;
              const inCurrentWeek = Math.floor(idx / 7) === weekRowIndex;
              const isSelected = dk === anchorKey;
              const isToday = dk === todayKey;
              const hasDot = (inMonth || !expanded) && busyDays.has(dk);
              return (
                <button
                  key={dk}
                  type="button"
                  className={cn(
                    "cal-p-date-cell cal-tabular",
                    !inMonth && "is-outside",
                    inCurrentWeek && "is-current-week",
                  )}
                  aria-label={hasDot ? `${fullFmt.format(d)}, ${t("calendar.hasItems")}` : fullFmt.format(d)}
                  aria-pressed={isSelected}
                  aria-current={isToday ? "date" : undefined}
                  tabIndex={expanded || inCurrentWeek ? 0 : -1}
                  onClick={() => {
                    haptic("selection");
                    onSelectDay(d);
                  }}
                >
                  <b>{d.getDate()}</b>
                  <span className="cal-p-indicators" aria-hidden="true">
                    {hasDot && <i className="cal-p-dot" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
