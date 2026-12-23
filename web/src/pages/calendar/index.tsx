// Unified local-first Calendar screen served at both /calendar and /agenda.
// Supports Day, Week (7-day or 5-day workweek), Month, Year, and Agenda views,
// collapsible sidebar rail, .ics import/export & subscription sync, Etude overlays
// (Exams, Board tasks, FSRS Due cards), live search, and keyboard shortcuts.
import { useVisibleInterval } from "@/lib/use-visible-interval";
import { Action, SearchField } from "@/components/ui/workspace";
import { saveBlobFile } from "@/lib/local-url";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  Ellipsis,
  PanelLeft,
  Plus,
  Search,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { homeApi } from "@/lib/home";
import {
  api,
  peekSettings,
  type Agenda,
  type AgendaItem,
  type CalendarEditScope,
  type CalendarEventInput,
  type CalendarInfo,
  type CalendarOccurrence,
} from "@/lib/api";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import { prefersReducedMotion } from "@/lib/reduce-motion";
import { usePhone } from "@/lib/phone";
import { PhoneAskButton, PhoneGlassButton, PhoneMenuButton, useSheetDetent } from "@/components/phone-shell";
import { navigate, useLocation } from "@/lib/router";
import { pulseShellMotion } from "@/lib/shell-motion";
import { etudeFetch } from "@/lib/transport";
import { cn } from "@/lib/utils";
import { CalendarRail } from "./calendar-rail";
import { TimeGrid } from "./time-grid";
import { MonthView } from "./month-view";
import { YearView } from "./year-view";
import { AgendaView } from "./agenda-view";
import { EventPopover } from "./event-popover";
import { EventDialog, type EventEditorSeed } from "./event-dialog";
import { PhoneCalendars, type PhoneCalendarsProps } from "./phone-calendars";
import { PhoneEventSheet } from "./phone-event-sheet";
import { PhoneSearchSheet } from "./phone-search-sheet";
import { AgendaSweep, PhoneCheck } from "./phone-ui";
import {
  CalendarFormDialog,
  DeleteCalendarDialog,
  ScopeDialog,
  SubscribeDialog,
} from "./calendar-dialogs";
import {
  CALENDAR_SWATCHES,
  EXAM_COLOR,
  TASK_COLOR,
  addDaysKey,
  calendarClockKey,
  calendarEditPatch,
  computeDialSegments,
  dateFromCalendarClockKey,
  dayKey,
  dialPolar,
  dialSectorPath,
  diffDaysKey,
  dueBadgeDestination,
  dynamicMonthWeeks,
  eventColor,
  eventDaySpan,
  formatClock24,
  formatDurationCompact,
  formatEventWhen,
  formatRolloverHour,
  formatViewHeading,
  fromDayKey,
  isMultiDaySpan,
  isPreRolloverWindow,
  normalizeDayStartHour,
  packPhoneTimeline,
  phoneQueryWindow,
  rolloverNoticeText,
  safeTag,
  spanDaysInWindow,
  startOfWeek,
  stepAnchor,
  studyDayKey,
  threeDayWindowOf,
  viewQueryWindow,
  weekDaysOf,
  type CalendarView,
  type OverlayPrefs,
  type PhoneTimedEntry,
} from "./calendar-utils";
import "./calendar.css";

const VIEW_KEY = "etude.calendar.view";
const OVERLAY_KEY = "etude.calendar.overlays";
const WEEKENDS_KEY = "etude.calendar.weekends";
const RAIL_KEY = "etude.calendar.rail";
const PHONE_MODE_KEY = "etude.calendar.phoneMode";
const PHONE_DONE_KEY = "etude.calendar.phoneDone";

type PhoneAgendaMode = "dial" | "timeline" | "list";
type PhoneAgendaView = PhoneAgendaMode | "month";

const PHONE_VIEWS: PhoneAgendaView[] = ["dial", "timeline", "list", "month"];

function readPhoneMode(urlView: string | null): PhoneAgendaMode {
  if (urlView === "agenda") return "list";
  try {
    const raw = localStorage.getItem(PHONE_MODE_KEY);
    if (raw === "dial" || raw === "timeline" || raw === "list") return raw;
  } catch {}
  return "dial";
}

function readPhoneDoneKeys(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(PHONE_DONE_KEY) ?? "[]");
    if (Array.isArray(raw)) return new Set(raw.filter((v): v is string => typeof v === "string"));
  } catch {}
  return new Set();
}

function persistPhoneDoneKeys(keys: ReadonlySet<string>): void {
  try {
    const list = [...keys].slice(-400);
    localStorage.setItem(PHONE_DONE_KEY, JSON.stringify(list));
  } catch {}
}

const VIEWS: { id: CalendarView; label: string; key: string }[] = [
  { id: "day", label: "Day", key: "D" },
  { id: "week", label: "Week", key: "W" },
  { id: "month", label: "Month", key: "M" },
  { id: "year", label: "Year", key: "Y" },
  { id: "agenda", label: "Agenda", key: "A" },
];

function readInitialView(isPhone: boolean): CalendarView {
  if (isPhone || (typeof window !== "undefined" && window.innerWidth <= 680)) {
    return "day";
  }
  try {
    const raw = localStorage.getItem(VIEW_KEY);
    if (raw === "day" || raw === "week" || raw === "month" || raw === "year" || raw === "agenda") return raw;
  } catch {}
  return "week";
}

function readOverlays(): OverlayPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(OVERLAY_KEY) ?? "{}");
    return {
      exams: raw.exams !== false,
      tasks: raw.tasks !== false,
      due: raw.due !== false,
    };
  } catch {
    return { exams: true, tasks: true, due: true };
  }
}

function readWeekends(): boolean {
  try {
    return localStorage.getItem(WEEKENDS_KEY) !== "0";
  } catch {
    return true;
  }
}

function readRailOpen(isPhone: boolean): boolean {
  if (isPhone || (typeof window !== "undefined" && window.innerWidth <= 980)) return false;
  try {
    return localStorage.getItem(RAIL_KEY) !== "0";
  } catch {
    return true;
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ||
    Boolean(el.closest?.("[contenteditable=true], .cm-editor, iframe, .excalidraw, [data-agent-panel], [data-minimi-chat]"))
  );
}

async function downloadIcs(url: string, fallbackName: string) {
  const res = await etudeFetch(url);
  if (!res.ok) throw new Error(res.statusText || `HTTP ${res.status}`);
  await saveBlobFile(await res.blob(), fallbackName);
}

type PendingMove = {
  event: CalendarOccurrence;
  startAt: string;
  endAt: string;
  allDay?: boolean;
};

type SearchHit =
  | { kind: "event"; key: string; title: string; subtitle: string; color: string; date: Date; event: CalendarOccurrence }
  | { kind: "agenda"; key: string; title: string; subtitle: string; color: string; date: Date; item: AgendaItem };

function phoneEventWhen(ev: CalendarOccurrence, locale: string, allDay: string): string {
  const start = ev.allDay ? fromDayKey(ev.startAt) : new Date(ev.startAt);
  const day = new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric" }).format(start);
  if (ev.allDay) return `${day} · ${allDay}`;
  const end = new Date(ev.endAt);
  const clock = (d: Date) => formatClock24(d.getHours() * 60 + d.getMinutes());
  return end > start ? `${day} · ${clock(start)} – ${clock(end)}` : `${day} · ${clock(start)}`;
}

function CalendarPhoneSheet({
  open,
  moreMenu,
  onSearch,
  onClose,
  ...bodyProps
}: { open: boolean; moreMenu?: React.ReactNode; onSearch: () => void; onClose: () => void } & PhoneCalendarsProps) {
  const { t } = useI18n();
  const presence = usePresence(open, EXIT_MS.drawer);
  const sheet = useSheetDetent({ open, onClose });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const openMenuOrDialog = document.querySelector(
        '[role="menu"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"])',
      );
      if (openMenuOrDialog) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!presence.mounted || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="cal-phone-sheet fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-label={t("calendar.filters")}
      data-state={presence.state}
      data-closing={presence.closing ? "" : undefined}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
    >
      <div
        className="m-scrim-in score-scrim absolute inset-0"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onClick={presence.closing ? undefined : onClose}
      />
      <div
        ref={sheet.ref}
        className="m-glass-sheet-in score-sheet cal-p-sheet absolute inset-x-0 bottom-0"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onAnimationEnd={presence.onAnimationEnd}
        style={presence.closing ? undefined : sheet.style}
        {...sheet.handlers}
      >
        <div data-grab className="cal-p-sheet-grab" aria-hidden="true" />
        <header data-grab className="cal-p-sheet-bar">
          <span>{moreMenu}</span>
          <h2>{t("calendar.filters")}</h2>
          <span>
            <button
              type="button"
              className="cal-p-text-btn is-strong"
              onClick={() => {
                haptic("soft");
                onClose();
              }}
            >
              {t("editor.common.done")}
            </button>
          </span>
        </header>
        <div className="cal-p-sheet-body">
          <button type="button" className="cal-p-search is-button" onClick={onSearch}>
            <Search className="size-4" aria-hidden="true" />
            <span>{t("calendar.search.placeholder")}</span>
          </button>
          <PhoneCalendars {...bodyProps} />
        </div>
      </div>
    </div>,
    document.body,
  );
}

const DIAL_C = 138;
const DIAL_RIN = 94;
const DIAL_ROUT = 114;

const DIAL_TICKS = Array.from({ length: 60 }, (_, i) => {
  const deg = i * 6;
  const major = i % 5 === 0;
  const [x0, y0] = dialPolar(DIAL_C, DIAL_C, deg, 126);
  const [x1, y1] = dialPolar(DIAL_C, DIAL_C, deg, major ? 120 : 123);
  return { i, major, x0, y0, x1, y1 };
});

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

function PhoneViewPicker({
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

function PhoneMonthGrid({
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

interface PhoneAllDayRowItem {
  key: string;
  title: string;
  meta: string;
  emphasis?: boolean;
  done?: boolean;
  onClick: (rect: DOMRect) => void;
}

function PhoneAllDaySection({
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

function PhoneDayDial({
  timed,
  doneKeys,
  selectedKey,
  onSelectKey,
  onOpenEvent,
}: {
  timed: PhoneTimedEntry[];
  doneKeys: ReadonlySet<string>;
  selectedKey: string | null;
  onSelectKey: (key: string | null) => void;
  onOpenEvent: (ev: CalendarOccurrence, rect: DOMRect) => void;
}) {
  const { t } = useI18n();
  const svgRef = useRef<SVGSVGElement>(null);
  const scrubRef = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const segs = useMemo(() => computeDialSegments(timed, doneKeys), [timed, doneKeys]);
  const chosen = useMemo(() => segs.find((s) => s.key === selectedKey) ?? null, [segs, selectedKey]);
  const focus = chosen ?? segs.find((s) => s.isNext) ?? null;

  const totalM = useMemo(() => segs.reduce((sum, s) => sum + s.mins, 0), [segs]);
  const doneM = useMemo(() => segs.filter((s) => s.done).reduce((sum, s) => sum + s.mins, 0), [segs]);
  const pct = totalM ? Math.round((doneM / totalM) * 100) : 0;
  const nextSeg = segs.find((s) => !s.done);
  const shortNext = nextSeg
    ? nextSeg.entry.event.title.includes(":")
      ? nextSeg.entry.event.title.split(":")[1].trim()
      : nextSeg.entry.event.title.split(" ")[0]
    : t("calendar.dial.allDone");

  const segmentAt = (clientX: number, clientY: number) => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box) return null;
    const dx = clientX - (box.left + box.width / 2);
    const dy = clientY - (box.top + box.height / 2);
    const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 450) % 360;
    return segs.find((seg) => deg >= seg.a0 - 1.3 && deg <= seg.a1 + 1.3) ?? null;
  };
  const onScrubStart = (e: React.PointerEvent<SVGPathElement>) => {
    scrubRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  };
  const onScrubMove = (e: React.PointerEvent<SVGPathElement>) => {
    const scrub = scrubRef.current;
    if (!scrub || scrub.id !== e.pointerId) return;
    if (!scrub.moved) {
      if (Math.hypot(e.clientX - scrub.x, e.clientY - scrub.y) < 7) return;
      scrub.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const hit = segmentAt(e.clientX, e.clientY);
    if (hit && hit.key !== selectedKey) {
      haptic("selection");
      onSelectKey(hit.key);
    }
  };

  const pip = focus ? dialPolar(DIAL_C, DIAL_C, focus.mid, DIAL_RIN - 9) : null;

  return (
    <section
      className={cn("cal-p-dial", chosen && "has-selection")}
      aria-label={t("calendar.mode.dial.name")}
      data-phone-day-dial="q1"
    >
      <svg
        ref={svgRef}
        className="cal-p-dial-face"
        width={276}
        height={276}
        viewBox="0 0 276 276"
        role="group"
        aria-label={t("calendar.dial.ring")}
      >
        {DIAL_TICKS.map((tk) => (
          <line
            key={tk.i}
            x1={tk.x0.toFixed(1)}
            y1={tk.y0.toFixed(1)}
            x2={tk.x1.toFixed(1)}
            y2={tk.y1.toFixed(1)}
            stroke="currentColor"
            opacity={tk.major ? 0.22 : 0.08}
            strokeWidth={1}
          />
        ))}
        {!segs.length && (
          <circle
            cx={DIAL_C}
            cy={DIAL_C}
            r={(DIAL_RIN + DIAL_ROUT) / 2}
            fill="none"
            stroke="var(--cal-q1-slot-stroke)"
            strokeWidth={DIAL_ROUT - DIAL_RIN}
          />
        )}
        {segs.map((seg) => {
          const isSel = selectedKey === seg.key;
          const d = dialSectorPath(DIAL_C, DIAL_C, DIAL_RIN, DIAL_ROUT, seg.a0, seg.a1);
          const fill = seg.done
            ? "var(--cal-mono-ink)"
            : isSel || seg.isNext
              ? "var(--cal-q1-slot-next)"
              : "var(--cal-q1-slot)";
          const stroke = seg.done
            ? "none"
            : isSel || seg.isNext
              ? "var(--cal-q1-slot-next-stroke)"
              : "var(--cal-q1-slot-stroke)";
          const rangeText = seg.entry.isMoment
            ? formatClock24(seg.entry.startMin)
            : `${formatClock24(seg.entry.startMin)} – ${formatClock24(seg.entry.endMin)}`;
          return (
            <path
              key={seg.key}
              className="cal-p-dial-slice"
              d={d}
              fill={fill}
              fillRule="evenodd"
              stroke={stroke}
              strokeWidth={1}
              role="button"
              tabIndex={0}
              aria-pressed={isSel}
              aria-label={`${seg.entry.event.title}, ${rangeText}${seg.done ? `, ${t("calendar.event.completed")}` : ""}`}
              data-no-swipe=""
              onPointerDown={onScrubStart}
              onPointerMove={onScrubMove}
              onPointerCancel={() => { scrubRef.current = null; }}
              onClick={() => {
                const scrubbed = scrubRef.current?.moved;
                scrubRef.current = null;
                if (scrubbed) return;
                haptic("selection");
                onSelectKey(isSel ? null : seg.key);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectKey(isSel ? null : seg.key);
                }
              }}
            />
          );
        })}
        {pip && <circle cx={pip[0].toFixed(1)} cy={pip[1].toFixed(1)} r={2.7} fill="var(--cal-mono-ink)" />}
      </svg>

      <div className="cal-p-dial-center" aria-live="polite">
        {chosen ? (
          <>
            <button
              type="button"
              className="cal-p-dial-reset"
              title={t("calendar.dial.back")}
              onClick={() => {
                haptic("light");
                onSelectKey(null);
              }}
            >
              <time className="cal-tabular">
                {chosen.entry.isMoment
                  ? formatClock24(chosen.entry.startMin)
                  : `${formatClock24(chosen.entry.startMin)} – ${formatClock24(chosen.entry.endMin)}`}
              </time>
              <b>{chosen.entry.event.title}</b>
              <span className="truncate">
                {chosen.done
                  ? `${t("calendar.event.completed")} · ${formatDurationCompact(chosen.mins)}`
                  : `${formatDurationCompact(chosen.mins)} · ${t("calendar.dial.share", { pct: chosen.pct })}`}
              </span>
            </button>
            <button
              type="button"
              className="cal-p-dial-details"
              onClick={(e) => {
                haptic("light");
                onOpenEvent(chosen.entry.event, e.currentTarget.getBoundingClientRect());
              }}
            >
              {t("calendar.dial.details")} ›
            </button>
          </>
        ) : !segs.length ? (
          <>
            <div className="cal-p-dial-kicker is-muted">{t("calendar.dial.open")}</div>
            <strong className="cal-tabular">0m</strong>
            <span className="cal-p-dial-sub">{t("calendar.dial.openHint")}</span>
          </>
        ) : (
          <>
            <div className={cn("cal-p-dial-kicker cal-tabular", pct === 0 && "is-muted")}>{t("calendar.dial.done", { pct })}</div>
            <strong className="cal-tabular">{doneM ? formatDurationCompact(doneM) : formatDurationCompact(totalM)}</strong>
            <span className="cal-p-dial-sub">
              {doneM
                ? t("calendar.dial.progress", { total: formatDurationCompact(totalM), next: shortNext })
                : `${t("calendar.dial.blocks", { n: segs.length })} · ${t("calendar.dial.next", { title: shortNext })}`}
            </span>
          </>
        )}
      </div>
    </section>
  );
}

function PhoneScheduleRows({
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

function PhoneHourlyTimeline({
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

export function CalendarPage() {
  const { locale, t } = useI18n();
  const importRef = useRef<HTMLInputElement>(null);
  const chooseIcs = useCallback(() => importRef.current?.click(), []);
  const isPhone = usePhone();
  const tag = safeTag(locale);

  const { params } = useLocation();
  const [view, setViewState] = useState<CalendarView>(() => params.get("view") === "agenda" ? "agenda" : readInitialView(isPhone));
  const [anchor, setAnchor] = useState<Date>(() => {
    const key = isPhone ? params.get("day") : null;
    if (key && /^\d{4}-\d{2}-\d{2}$/.test(key)) {
      const date = fromDayKey(key);
      if (dayKey(date) === key) return date;
    }
    return new Date();
  });
  const [railOpen, setRailOpen] = useState<boolean>(() => readRailOpen(isPhone));
  const [overlays, setOverlays] = useState<OverlayPrefs>(readOverlays);
  const [showWeekends, setShowWeekends] = useState<boolean>(readWeekends);
  const [showPastAgenda, setShowPastAgenda] = useState(false);

  // Phone Pure-Monochrome Agenda state (Q1 Day Dial / T2 Hourly Grid / Compact List + M3 Month Grid)
  const [phoneMode, setPhoneModeState] = useState<PhoneAgendaMode>(() => readPhoneMode(params.get("view")));
  const [phoneMonthOpen, setPhoneMonthOpen] = useState(false);
  const [phoneDialKey, setPhoneDialKey] = useState<string | null>(null);
  const [phoneDoneKeys, setPhoneDoneKeys] = useState<Set<string>>(() => readPhoneDoneKeys());
  const phoneScrollRef = useRef<HTMLDivElement>(null);
  const phoneHeaderRef = useRef<HTMLElement>(null);

  const setPhoneMode = useCallback((next: PhoneAgendaMode) => {
    setPhoneModeState(next);
    setPhoneDialKey(null);
    try {
      localStorage.setItem(PHONE_MODE_KEY, next);
    } catch {}
  }, []);

  const togglePhoneDone = useCallback((key: string) => {
    setPhoneDoneKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      persistPhoneDoneKeys(next);
      return next;
    });
  }, []);

  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [events, setEvents] = useState<CalendarOccurrence[]>([]);
  const [forecast, setForecast] = useState<Record<string, number>>({});
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const [loadedDays, setLoadedDays] = useState<{ startDay: string; endDay: string } | null>(null);
  const [decks, setDecks] = useState<string[]>([]);
  const [notes, setNotes] = useState<{ id: string; title: string }[]>([]);
  const [syncingIds, setSyncingIds] = useState<Set<string>>(() => new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Interactive overlays & dialogs
  const [popover, setPopover] = useState<{ event: CalendarOccurrence; rect: DOMRect } | null>(null);
  const [editorSeed, setEditorSeed] = useState<EventEditorSeed | null>(null);
  const [calForm, setCalForm] = useState<{ open: boolean; editing: CalendarInfo | null }>({ open: false, editing: null });
  const [subOpen, setSubOpen] = useState(false);
  const [deletingCal, setDeletingCal] = useState<CalendarInfo | null>(null);
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null);

  // Live toolbar search
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchDropdownOpen = searchOpen && searchQuery.trim().length > 0;
  const searchPresence = usePresence(searchDropdownOpen, EXIT_MS.pop);
  const shownSearch = useRetainedValue(
    searchDropdownOpen ? { hits: searchHits, query: searchQuery.trim(), busy: searchBusy } : null,
    searchPresence.mounted,
  );

  // Semantic container breakpoint booleans so resizing never triggers pixel-by-pixel Calendar re-renders.
  const shellRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const panelId = useId();
  type CalBreakpoints = {
    narrowRail: boolean;
    compactSearch: boolean;
    compactHeading: boolean;
    compactWeek: boolean;
    compactMonth: boolean;
    wideEnoughToPersistView: boolean;
  };
  const computeBp = (sw: number, mw: number): CalBreakpoints => ({
    narrowRail: sw <= 900,
    compactSearch: sw <= 880,
    compactHeading: sw <= 460 || (sw > 740 && sw < 980),
    compactWeek: mw < 600,
    compactMonth: mw < 560,
    wideEnoughToPersistView: sw > 680,
  });
  const [bp, setBp] = useState<CalBreakpoints>(() => {
    const init = typeof window !== "undefined" ? window.innerWidth : 1200;
    return computeBp(init, init);
  });
  const prevOverlayRef = useRef<boolean | null>(null);

  useLayoutEffect(() => {
    const shell = shellRef.current;
    const main = mainRef.current;
    if (!shell) return;
    let sw = Math.round(shell.getBoundingClientRect().width);
    let mw = main ? Math.round(main.getBoundingClientRect().width) : sw;
    const commit = () => {
      if (sw <= 0 && mw <= 0) return;
      const next = computeBp(sw || 1200, (mw || sw) || 1200);
      setBp((prev) =>
        prev.narrowRail === next.narrowRail &&
        prev.compactSearch === next.compactSearch &&
        prev.compactHeading === next.compactHeading &&
        prev.compactWeek === next.compactWeek &&
        prev.compactMonth === next.compactMonth &&
        prev.wideEnoughToPersistView === next.wideEnoughToPersistView
          ? prev
          : next,
      );
    };
    commit();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const inlineSize = entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
        const w = Math.round(inlineSize);
        if (w <= 0) continue;
        if (entry.target === shell) sw = w;
        else if (entry.target === main) mw = w;
      }
      commit();
    });
    ro.observe(shell);
    if (main) ro.observe(main);
    return () => ro.disconnect();
  }, []);

  const isRailOverlay = bp.narrowRail;
  const isCompactSearch = bp.compactSearch;
  const isCompactHeading = isPhone || bp.compactHeading;
  const isCompactWeek = isPhone || bp.compactWeek;
  const isCompactMonth = isPhone || bp.compactMonth;

  // Automatically collapse an open docked rail when the pane starts narrow or shrinks into overlay mode.
  useEffect(() => {
    const prev = prevOverlayRef.current;
    prevOverlayRef.current = isRailOverlay;
    if (isRailOverlay && (prev === null || prev === false)) {
      setRailOpen(false);
    }
  }, [isRailOverlay]);

  const [clockKey, setClockKey] = useState(() => calendarClockKey(new Date()));
  useVisibleInterval(() => setClockKey(calendarClockKey(new Date())), 30_000);
  useEffect(() => {
    const checkDay = () => { if (!document.hidden) setClockKey(calendarClockKey(new Date())); };
    window.addEventListener("focus", checkDay);
    return () => window.removeEventListener("focus", checkDay);
  }, []);

  const todayKey = useMemo(() => clockKey.split("|")[0], [clockKey]);
  const clockDate = useMemo(() => dateFromCalendarClockKey(clockKey), [clockKey]);

  const [dayStartHour, setDayStartHour] = useState<number>(() => normalizeDayStartHour(peekSettings()?.dayStartHour));
  useEffect(() => {
    let alive = true;
    api.settings().then((s) => {
      if (alive && typeof s?.dayStartHour === "number") setDayStartHour(normalizeDayStartHour(s.dayStartHour));
    }).catch(() => {});
    return () => { alive = false; };
  }, [reloadTick]);

  const studyTodayKey = useMemo(() => studyDayKey(clockDate, dayStartHour), [clockDate, dayStartHour]);
  const rolloverHourLabel = useMemo(
    () => (isPreRolloverWindow(clockDate, dayStartHour) ? formatRolloverHour(dayStartHour, tag) : null),
    [clockDate, dayStartHour, tag],
  );
  const rolloverNotice = useMemo(() => {
    if (!rolloverHourLabel) return null;
    const studyDateStr = new Intl.DateTimeFormat(tag, { month: "short", day: "numeric" }).format(fromDayKey(studyTodayKey));
    return rolloverNoticeText(studyDateStr, rolloverHourLabel, t);
  }, [rolloverHourLabel, studyTodayKey, tag, t]);

  const setView = useCallback(
    (next: CalendarView) => {
      setViewState(next);
      if (bp.wideEnoughToPersistView) {
        try {
          localStorage.setItem(VIEW_KEY, next);
        } catch {}
      }
    },
    [bp.wideEnoughToPersistView],
  );

  const toggleRail = useCallback(() => {
    if (isPhone) {
      haptic("light");
    } else {
      pulseShellMotion(200);
    }
    setRailOpen((prev) => {
      const next = !prev;
      if (!isRailOverlay && !isPhone) {
        try {
          localStorage.setItem(RAIL_KEY, next ? "1" : "0");
        } catch {}
      }
      return next;
    });
  }, [isRailOverlay, isPhone]);

  const toggleOverlay = useCallback((key: keyof OverlayPrefs) => {
    setOverlays((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(OVERLAY_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const toggleWeekends = useCallback(() => {
    setShowWeekends((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(WEEKENDS_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  }, []);

  const refresh = useCallback(() => setReloadTick((n) => n + 1), []);

  const calMap = useMemo(() => new Map(calendars.map((c) => [c.id, c])), [calendars]);
  const noteTitleMap = useMemo(() => new Map(notes.map((n) => [n.id, n.title])), [notes]);
  const visibleCalIds = useMemo(() => calendars.filter((c) => c.visible).map((c) => c.id), [calendars]);
  const defaultColor = useMemo(
    () => calendars.find((c) => c.isDefault)?.color ?? calendars[0]?.color ?? CALENDAR_SWATCHES[0].hex,
    [calendars],
  );

  // Lazy-load deck & note lists only when the Event Editor dialog opens or a popover needs a linked note title.
  const pickerLoadedRef = useRef(false);
  const needPickerMeta = Boolean(editorSeed) || Boolean(popover?.event.linkedNoteId);
  useEffect(() => {
    if (!needPickerMeta) return;
    if (pickerLoadedRef.current && !editorSeed) return;
    let alive = true;
    pickerLoadedRef.current = true;
    if (editorSeed) {
      api
        .decks()
        .then((list) => alive && setDecks(list.map((d) => d.name)))
        .catch(() => {});
    }
    api
      .notes()
      .then((list) => alive && setNotes(list.filter((n) => n.kind !== "folder").map((n) => ({ id: n.id, title: n.title }))))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [needPickerMeta, editorSeed]);

  // Fetch calendars + active window events + due-card forecast + agenda overlays.
  const win = useMemo(
    () =>
      isPhone
        ? phoneQueryWindow(anchor)
        : viewQueryWindow(anchor, view, showPastAgenda, isCompactWeek),
    [anchor, isPhone, view, showPastAgenda, isCompactWeek, todayKey],
  );

  useEffect(() => {
    let alive = true;
    const needForecast = overlays.due && (isPhone || view === "day" || view === "week" || view === "month");
    const needPastAgenda = isPhone || view !== "agenda" || showPastAgenda;
    Promise.all([
      api.calendars(),
      api.calendarEvents({ start: win.start, end: win.end, forecast: needForecast }),
      api.agenda(needPastAgenda),
    ])
      .then(([cals, evRes, ag]) => {
        if (!alive) return;
        setCalendars(cals);
        setEvents(evRes.events);
        setForecast(evRes.forecast ?? {});
        setAgenda(ag);
        setLoadedDays({ startDay: win.startDay, endDay: win.endDay });
        setLoadError(null);
      })
      .catch((err) => {
        if (!alive) return;
        const msg = (err as Error).message;
        setLoadError(msg);
        // The phone shows the error in place of the day.
        if (!isPhone) toast.error(msg);
      });
    return () => {
      alive = false;
    };
  }, [win.start, win.end, win.startDay, win.endDay, isPhone, overlays.due, view, showPastAgenda, reloadTick, todayKey]);

  // Reload on window focus so CLI/MCP/other-tab changes appear immediately.
  useEffect(() => {
    const onFocus = () => setReloadTick((n) => n + 1);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  // Build visible events (instant optimistic filtering when toggling a calendar checkbox).
  const visibleIdSet = useMemo(() => new Set(visibleCalIds), [visibleCalIds]);
  const visibleEvents = useMemo(
    () => events.filter((ev) => visibleIdSet.has(ev.calendarId)),
    [events, visibleIdSet],
  );
  const agendaItems = useMemo(() => agenda?.items ?? [], [agenda]);

  // A quiet week (or a hidden calendar) doesn't mean the collection has never been used.
  // Home checks all dates. Only ask when the unfiltered calendar and overlays look empty.
  const maybeUnused = view !== "agenda" && !!agenda && !loadError && !events.length && !agendaItems.length &&
    calendars.length === 1 && calendars[0].isDefault && calendars[0].visible && calendars[0].source === "local";
  const [unusedAt, setUnusedAt] = useState<number | null>(null);
  useEffect(() => {
    if (!maybeUnused) {
      setUnusedAt(null);
      return;
    }
    let live = true;
    void homeApi.activity().then(({ hasCalendarEvents }) => {
      if (live && hasCalendarEvents === false) setUnusedAt(reloadTick);
    }).catch(() => {}); // Unknown: keep the ordinary grid.
    return () => { live = false; };
  }, [maybeUnused, reloadTick]);
  const showHint = maybeUnused && unusedAt === reloadTick;

  // Debounced live search across events (-180d..+365d) + exams + tasks.
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchHits([]);
      setSearchBusy(false);
      return;
    }
    let alive = true;
    setSearchBusy(true);
    const timer = window.setTimeout(async () => {
      try {
        const now = new Date();
        const start = new Date(now.getFullYear(), now.getMonth() - 6, 1).toISOString();
        const end = new Date(now.getFullYear(), now.getMonth() + 12, 1).toISOString();
        const res = await api.calendarEvents({ start, end, q });
        if (!alive) return;
        const low = q.toLowerCase();
        const hits: SearchHit[] = [];
        for (const ev of res.events.slice(0, 24)) {
          const dt = ev.allDay ? fromDayKey(ev.startAt) : new Date(ev.startAt);
          hits.push({
            kind: "event",
            key: `ev:${ev.id}:${ev.occurrenceKey}`,
            title: ev.title,
            subtitle: isPhone ? phoneEventWhen(ev, tag, t("calendar.allDay")) : formatEventWhen(ev, tag),
            color: eventColor(ev, calMap),
            date: dt,
            event: ev,
          });
        }
        for (const item of agendaItems) {
          const text = item.kind === "exam" ? `${item.title} ${item.deck}` : `${item.title} ${item.board} ${item.column}`;
          if (!text.toLowerCase().includes(low)) continue;
          hits.push({
            kind: "agenda",
            key: item.kind === "exam" ? `exam:${item.deck}` : `task:${item.noteId}:${item.cardId}:${item.propertyId ?? ""}`,
            title: item.kind === "exam" && !isPhone ? `Exam: ${item.title}` : item.title,
            subtitle: isPhone
              ? `${new Intl.DateTimeFormat(tag, { weekday: "short", month: "short", day: "numeric" }).format(fromDayKey(item.date))} · ${t(item.kind === "exam" ? "calendar.exam" : "home.upcoming.sourceTask")}`
              : item.date,
            color: item.kind === "exam" ? EXAM_COLOR : TASK_COLOR,
            date: fromDayKey(item.date),
            item,
          });
        }
        setSearchHits(hits.slice(0, 30));
      } catch {
        if (alive) setSearchHits([]);
      } finally {
        if (alive) setSearchBusy(false);
      }
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery, agendaItems, calMap, tag, isPhone, t]);

  const handleNewEvent = useCallback(() => {
    // The desktop agenda always starts from today, regardless of the last grid selection.
    if ((view === "agenda" && !isPhone) || dayKey(anchor) === dayKey(new Date())) {
      setEditorSeed({ mode: "create" });
      return;
    }
    const start = new Date(anchor);
    start.setHours(9, 0, 0, 0);
    setEditorSeed({ mode: "create", startAt: start.toISOString() });
  }, [anchor, view, isPhone]);

  // Keyboard shortcuts (inactive while typing, unfocused in split view, or when a dialog is open).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || e.isComposing) return;
      if (shellRef.current?.closest(".notes-split.is-multi .note-pane:not(.is-focus)")) return;
      const hasOverlay = !!document.querySelector('[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"]), [role="menu"]:not([data-state="closed"])');
      if (e.key === "Escape") {
        if (popover) {
          e.preventDefault();
          setPopover(null);
          return;
        }
        if (hasOverlay) return;
        if (searchOpen || mobileSearchOpen) {
          e.preventDefault();
          setSearchOpen(false);
          setMobileSearchOpen(false);
          searchRef.current?.blur();
          return;
        }
        if (isRailOverlay && railOpen) {
          e.preventDefault();
          setRailOpen(false);
        }
        return;
      }
      if (isTypingTarget(e.target)) return;
      if (hasOverlay) return;

      const low = e.key.toLowerCase();
      if (low === "d") {
        e.preventDefault();
        setView("day");
      } else if (low === "w") {
        e.preventDefault();
        setView("week");
      } else if (low === "m") {
        e.preventDefault();
        setView("month");
      } else if (low === "y") {
        e.preventDefault();
        setView("year");
      } else if (low === "a") {
        e.preventDefault();
        setView("agenda");
      } else if (low === "t") {
        e.preventDefault();
        setAnchor(new Date());
      } else if (e.key === "ArrowLeft" || low === "k") {
        e.preventDefault();
        setAnchor((prev) => stepAnchor(prev, view, -1, isCompactWeek));
      } else if (e.key === "ArrowRight" || low === "j") {
        e.preventDefault();
        setAnchor((prev) => stepAnchor(prev, view, 1, isCompactWeek));
      } else if (low === "c" || low === "n") {
        e.preventDefault();
        handleNewEvent();
      } else if (e.key === "/") {
        e.preventDefault();
        if (isCompactSearch) setMobileSearchOpen(true);
        window.setTimeout(() => {
          searchRef.current?.focus();
          setSearchOpen(true);
        }, 0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, popover, searchOpen, mobileSearchOpen, railOpen, setView, isRailOverlay, isCompactWeek, isCompactSearch, handleNewEvent]);

  // ---------------------------------------------------------------- Handlers

  const handleToggleCalendar = async (cal: CalendarInfo) => {
    const next = !cal.visible;
    setCalendars((prev) => prev.map((c) => (c.id === cal.id ? { ...c, visible: next } : c)));
    try {
      await api.updateCalendar(cal.id, { visible: next });
    } catch (err) {
      setCalendars((prev) => prev.map((c) => (c.id === cal.id ? { ...c, visible: cal.visible } : c)));
      toast.error((err as Error).message);
    }
  };

  const handleSubmitCalendarForm = async (data: { name: string; color: string; description: string; isDefault?: boolean }) => {
    if (calForm.editing) {
      await api.updateCalendar(calForm.editing.id, data);
      toast.success(`Updated “${data.name}”`);
    } else {
      await api.createCalendar(data);
      toast.success(`Created “${data.name}”`);
    }
    refresh();
  };

  const handleSubscribe = async (data: { url: string; name: string; color: string }) => {
    const fallbackName = (() => {
      try {
        return new URL(data.url.replace(/^webcals?:\/\//i, "https://")).hostname;
      } catch {
        return "Subscribed calendar";
      }
    })();
    const cal = await api.createCalendar({
      name: data.name || fallbackName,
      color: data.color,
      source: "ics",
      sourceUrl: data.url,
    });
    setSyncingIds((prev) => new Set(prev).add(cal.id));
    try {
      const res = await api.syncCalendar(cal.id);
      toast.success(`Subscribed to “${res.calendar.name}” (${res.created} imported)`);
    } catch (err) {
      toast.error(`Saved subscription, but sync failed: ${(err as Error).message}`);
    } finally {
      setSyncingIds((prev) => {
        const next = new Set(prev);
        next.delete(cal.id);
        return next;
      });
      refresh();
    }
  };

  const handleSyncCalendar = async (cal: CalendarInfo) => {
    setSyncingIds((prev) => new Set(prev).add(cal.id));
    try {
      const res = await api.syncCalendar(cal.id);
      toast.success(`Synced “${cal.name}”: ${res.created} added, ${res.updated} updated`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSyncingIds((prev) => {
        const next = new Set(prev);
        next.delete(cal.id);
        return next;
      });
      refresh();
    }
  };

  const handleDeleteCalendar = async (cal: CalendarInfo) => {
    await api.deleteCalendar(cal.id);
    toast.success(`Deleted “${cal.name}”`);
    setPopover(null);
    refresh();
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const targetId = calendars.find((c) => c.isDefault && c.source === "local")?.id ?? calendars.find((c) => c.source === "local")?.id;
      const res = await api.importCalendarIcs({ calendarId: targetId, ics: text });
      toast.success(`Imported into “${res.calendar.name}”: ${res.created} added, ${res.updated} updated, ${res.skipped} unchanged`);
      refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleExportCalendar = async (cal?: CalendarInfo) => {
    try {
      const name = cal ? `${cal.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "calendar"}.ics` : "etude-calendar.ics";
      await downloadIcs(api.calendarExportIcsUrl(cal?.id), name);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleExportAgendaIcs = async (kind?: "exam" | "task") => {
    try {
      await downloadIcs(api.agendaIcsUrl(showPastAgenda, kind), "etude-agenda.ics");
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleSaveEvent = async (input: CalendarEventInput, scope: CalendarEditScope) => {
    if (editorSeed?.mode === "edit" && editorSeed.event) {
      const ev = editorSeed.event;
      await api.updateCalendarEvent(ev.id, {
        ...calendarEditPatch(ev, input),
        scope,
        occurrenceKey: ev.occurrenceKey,
      });
      toast.success(t("calendar.event.updated"));
    } else {
      await api.createCalendarEvent(input);
      toast.success(t("calendar.event.created"));
    }
    setPopover(null);
    refresh();
  };

  const handleDeleteEvent = async (ev: CalendarOccurrence, scope: CalendarEditScope) => {
    await api.deleteCalendarEvent(ev.id, { scope, occurrenceKey: ev.occurrenceKey });
    toast.success(t("calendar.event.deleted"));
    setPopover(null);
    refresh();
  };

  const handleDuplicateEvent = async (ev: CalendarOccurrence) => {
    try {
      await api.createCalendarEvent({
        calendarId: ev.calendarId,
        title: `${ev.title} (copy)`,
        description: ev.description,
        location: ev.location,
        url: ev.url,
        startAt: ev.startAt,
        endAt: ev.endAt,
        allDay: ev.allDay,
        timezone: ev.timezone,
        rrule: null,
        status: ev.status,
        color: ev.color,
        reminders: ev.reminders,
        linkedNoteId: ev.linkedNoteId,
        linkedDeck: ev.linkedDeck,
      });
      toast.success(t("calendar.event.duplicated"));
      setPopover(null);
      refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const applyMove = useCallback(async (move: PendingMove, scope: CalendarEditScope) => {
    try {
      await api.updateCalendarEvent(move.event.id, {
        startAt: move.startAt,
        endAt: move.endAt,
        allDay: move.allDay,
        scope,
        occurrenceKey: move.event.occurrenceKey,
      });
      refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [refresh]);

  const handleMoveOrResizeTimed = useCallback((ev: CalendarOccurrence, startIso: string, endIso: string) => {
    const move: PendingMove = { event: ev, startAt: startIso, endAt: endIso };
    if (ev.isRecurring && !ev.isOverride) {
      setPendingMove(move);
    } else {
      void applyMove(move, ev.isOverride ? "this" : "all");
    }
  }, [applyMove]);

  const handleMoveEventToDay = useCallback((ev: CalendarOccurrence, targetDayKey: string) => {
    let startAt: string;
    let endAt: string;
    if (ev.allDay) {
      const span = Math.max(1, diffDaysKey(ev.startAt, ev.endAt));
      if (targetDayKey === ev.startAt) return;
      startAt = targetDayKey;
      endAt = addDaysKey(targetDayKey, span);
    } else {
      const oldStart = new Date(ev.startAt);
      const oldDay = dayKey(oldStart);
      if (targetDayKey === oldDay) return;
      const durMs = Math.max(0, Date.parse(ev.endAt) - Date.parse(ev.startAt));
      const targetDate = fromDayKey(targetDayKey);
      const nextStart = new Date(
        targetDate.getFullYear(),
        targetDate.getMonth(),
        targetDate.getDate(),
        oldStart.getHours(),
        oldStart.getMinutes(),
        oldStart.getSeconds(),
      );
      startAt = nextStart.toISOString();
      endAt = new Date(nextStart.getTime() + durMs).toISOString();
    }
    const move: PendingMove = { event: ev, startAt, endAt, allDay: ev.allDay };
    if (ev.isRecurring && !ev.isOverride) setPendingMove(move);
    else void applyMove(move, ev.isOverride ? "this" : "all");
  }, [applyMove]);

  const openAgendaItem = useCallback((item: AgendaItem) => {
    if (item.kind === "exam") navigate(`/deck?name=${encodeURIComponent(item.deck)}`);
    else navigate(`/notes?id=${encodeURIComponent(item.noteId)}${item.propertyId ? "&row=" + encodeURIComponent(item.cardId) : ""}`);
  }, []);

  const handleOpenStudy = useCallback((dk: string) => navigate(dueBadgeDestination(dk, studyTodayKey)), [studyTodayKey]);
  const handleClickEvent = useCallback((ev: CalendarOccurrence, rect: DOMRect) => setPopover({ event: ev, rect }), []);
  const handleCreateRange = useCallback((startAt: string, endAt: string) => setEditorSeed({ mode: "create", startAt, endAt, allDay: false }), []);
  const handleCreateAllDay = useCallback((dk: string) => setEditorSeed({ mode: "create", startAt: dk, allDay: true }), []);
  const handleSelectDayOnly = useCallback((d: Date) => setAnchor(d), []);
  const handleSelectDayAndZoom = useCallback((d: Date) => {
    setAnchor(d);
    setView("day");
  }, [setView]);
  const revealDate = (date: Date) => {
    setAnchor(date);
    const hiddenWeekend = view === "week" && !isCompactWeek && !showWeekends && (date.getDay() === 0 || date.getDay() === 6);
    if (view === "year" || view === "agenda" || hiddenWeekend) setView("day");
  };

  const dayViewDays = useMemo(
    () => [new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())],
    [anchor],
  );

  const weekDays = useMemo(() => {
    if (isCompactWeek) return threeDayWindowOf(anchor);
    const all = weekDaysOf(anchor, 0);
    return showWeekends ? all : all.filter((d) => d.getDay() !== 0 && d.getDay() !== 6);
  }, [anchor, showWeekends, isCompactWeek]);

  const heading = useMemo(
    () => formatViewHeading(anchor, view, tag, { compactWeek: isCompactWeek, compactHeading: isCompactHeading }),
    [anchor, view, tag, isCompactWeek, isCompactHeading],
  );
  const hasHiddenFilter = useMemo(
    () => calendars.some((c) => !c.visible) || !overlays.exams || !overlays.tasks || !overlays.due,
    [calendars, overlays],
  );

  const anchorDayKey = useMemo(() => dayKey(anchor), [anchor]);
  const phoneMonthHeading = useMemo(
    () => new Intl.DateTimeFormat(tag, { month: phoneMonthOpen ? "short" : "long", year: "numeric" }).format(anchor),
    [anchor, tag, phoneMonthOpen],
  );
  const phoneDayLoaded = !!loadedDays && anchorDayKey >= loadedDays.startDay && anchorDayKey < loadedDays.endDay;
  const goToPhoneDay = useCallback((d: Date) => {
    setAnchor(d);
    setPhoneDialKey(null);
  }, []);
  const stepPhoneMonth = useCallback((dir: -1 | 1) => {
    setAnchor((prev) => new Date(prev.getFullYear(), prev.getMonth() + dir, 1));
    setPhoneDialKey(null);
  }, []);
  const phoneBusyDays = useMemo(() => {
    const busy = new Set<string>();
    if (!isPhone) return busy;
    for (const ev of visibleEvents) {
      const span = eventDaySpan(ev);
      for (const dk of spanDaysInWindow(span, win)) busy.add(dk);
    }
    for (const item of agendaItems) {
      if (item.kind === "exam" && !overlays.exams) continue;
      if (item.kind === "task" && !overlays.tasks) continue;
      busy.add(item.date);
    }
    if (overlays.due) {
      for (const [dk, count] of Object.entries(forecast)) {
        if (count > 0) busy.add(dk);
      }
    }
    return busy;
  }, [isPhone, visibleEvents, win, agendaItems, overlays.exams, overlays.tasks, overlays.due, forecast]);

  const phoneTimedEntries = useMemo<PhoneTimedEntry[]>(() => {
    if (!isPhone) return [];
    const dayStart = fromDayKey(anchorDayKey, 0).getTime();
    const dayEnd = fromDayKey(anchorDayKey, 1).getTime();
    const out: PhoneTimedEntry[] = [];
    for (const ev of visibleEvents) {
      if (ev.allDay || isMultiDaySpan(ev)) continue;
      const sMs = Date.parse(ev.startAt);
      const eMs = Date.parse(ev.endAt);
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
    out.sort((a, b) => a.startMin - b.startMin || a.durationMin - b.durationMin || a.event.title.localeCompare(b.event.title, "en"));
    return out;
  }, [isPhone, visibleEvents, anchorDayKey]);

  useEffect(() => {
    if (phoneDialKey && !phoneTimedEntries.some((entry) => entry.key === phoneDialKey)) {
      setPhoneDialKey(null);
    }
  }, [phoneDialKey, phoneTimedEntries]);

  const phoneDueCount = overlays.due ? (forecast[anchorDayKey] ?? 0) : 0;

  const phoneAllDayItems = useMemo<PhoneAllDayRowItem[]>(() => {
    if (!isPhone) return [];
    const list: PhoneAllDayRowItem[] = [];
    for (const ev of visibleEvents) {
      if (!ev.allDay && !isMultiDaySpan(ev)) continue;
      const span = eventDaySpan(ev);
      if (anchorDayKey < span.startDay || anchorDayKey >= span.endDay) continue;
      const totalDays = Math.max(1, diffDaysKey(span.startDay, span.endDay));
      const dayIdx = Math.min(totalDays, Math.max(1, diffDaysKey(span.startDay, anchorDayKey) + 1));
      list.push({
        key: `ev:${ev.id}:${ev.occurrenceKey}`,
        title: ev.title,
        meta: totalDays > 1 ? t("calendar.dayOf", { day: dayIdx, total: totalDays }) : t("calendar.allDay"),
        done: phoneDoneKeys.has(`${ev.id}:${ev.occurrenceKey}`),
        onClick: (rect) => handleClickEvent(ev, rect),
      });
    }
    if (phoneDueCount > 0) {
      list.push({
        key: `due:${anchorDayKey}`,
        title: t("calendar.cardsDue", { n: phoneDueCount }),
        meta: t(anchorDayKey === studyTodayKey ? "calendar.study" : "calendar.scheduled"),
        onClick: () => handleOpenStudy(anchorDayKey),
      });
    }
    if (overlays.exams) {
      for (const item of agendaItems) {
        if (item.kind !== "exam") continue;
        const delta = diffDaysKey(anchorDayKey, item.date);
        if (delta < 0 || delta > 4) continue;
        list.push({
          key: `exam:${item.deck}:${item.date}`,
          title: item.title,
          meta: delta === 0
            ? t("calendar.exam")
            : anchorDayKey === todayKey && delta === 1
              ? t("home.upcoming.tomorrow")
              : t("calendar.inDays", { n: delta }),
          emphasis: true,
          onClick: () => openAgendaItem(item),
        });
      }
    }
    if (overlays.tasks) {
      for (const item of agendaItems) {
        if (item.kind !== "task" || item.date !== anchorDayKey) continue;
        list.push({
          key: `task:${item.noteId}:${item.cardId}:${item.propertyId ?? ""}`,
          title: item.title,
          meta: item.column || t("home.upcoming.sourceTask"),
          onClick: () => openAgendaItem(item),
        });
      }
    }
    return list;
  }, [isPhone, visibleEvents, anchorDayKey, todayKey, phoneDueCount, studyTodayKey, overlays.exams, overlays.tasks, agendaItems, phoneDoneKeys, handleClickEvent, handleOpenStudy, openAgendaItem, t]);

  // clockKey only changes on the hour. The now line needs the minute.
  const [phoneNowMin, setPhoneNowMin] = useState(() => new Date().getHours() * 60 + new Date().getMinutes());
  const syncPhoneNow = useCallback(() => {
    const now = new Date();
    setPhoneNowMin(now.getHours() * 60 + now.getMinutes());
  }, []);
  useVisibleInterval(syncPhoneNow, 15_000, isPhone);

  const syncPhoneFade = useCallback(() => {
    phoneHeaderRef.current?.toggleAttribute("data-scrolled", (phoneScrollRef.current?.scrollTop ?? 0) > 2);
  }, []);
  // A new day starts at the top. Today's timeline opens near the current time.
  useLayoutEffect(() => {
    const scroller = phoneScrollRef.current;
    if (!isPhone || !scroller) return;
    const line = phoneMode === "timeline" ? scroller.querySelector<HTMLElement>("[data-phone-now]") : null;
    const at = line ? line.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop : 0;
    scroller.scrollTop = at > scroller.clientHeight * 0.6 ? at - scroller.clientHeight * 0.35 : 0;
    syncPhoneFade();
  }, [isPhone, anchorDayKey, phoneMode, phoneDayLoaded, syncPhoneFade]);

  const selectSearchHit = (hit: SearchHit) => {
    setSearchOpen(false);
    setMobileSearchOpen(false);
    if (hit.kind === "agenda") {
      setAnchor(hit.date);
      openAgendaItem(hit.item);
    } else {
      revealDate(hit.date);
      if (isPhone) setPopover({ event: hit.event, rect: new DOMRect() });
      else setEditorSeed({ mode: "edit", event: hit.event });
    }
  };

  return (
    <div ref={shellRef} className="cal-shell" data-calendar-root>
      {/* Top Toolbar */}
      {isPhone ? (
        <header ref={phoneHeaderRef} className="cal-phone-toolbar" data-phone-agenda-header>
          <div className="cal-phone-nav-row">
            <div className="cal-phone-nav-left">
              {isPhone && <PhoneMenuButton />}
            </div>

            <div className="cal-phone-nav-right">
              <button
                type="button"
                className="cal-phone-new-btn"
                onClick={() => {
                  haptic("light");
                  handleNewEvent();
                }}
                aria-label={t("calendar.newEvent")}
              >
                <Plus className="size-[20px]" strokeWidth={2.2} />
              </button>

              <PhoneGlassButton
                label={t("calendar.filters")}
                aria-expanded={railOpen}
                data-active={railOpen || hasHiddenFilter ? "true" : undefined}
                onClick={() => {
                  setMobileSearchOpen(false);
                  setSearchOpen(false);
                  toggleRail();
                }}
                className="cal-phone-btn"
              >
                <SlidersHorizontal className="size-[18px]" strokeWidth={1.9} />
                {!railOpen && hasHiddenFilter && <span aria-hidden="true" className="cal-phone-filter-dot" />}
              </PhoneGlassButton>

              <PhoneAskButton />
            </div>
          </div>

          <div className="cal-p-mast">
            <div className="cal-p-mast-left">
              <h1 className="cal-p-mast-title">
                <button
                  type="button"
                  className="cal-p-month-toggle"
                  aria-expanded={phoneMonthOpen}
                  onClick={() => {
                    haptic("light");
                    setPhoneMonthOpen((v) => !v);
                  }}
                >
                  <span className="truncate">{phoneMonthHeading}</span>
                  <ChevronDown className="cal-p-month-chev size-4 shrink-0" strokeWidth={2.3} aria-hidden="true" />
                </button>
              </h1>
            </div>

            {anchorDayKey !== todayKey && (
              <button
                type="button"
                className="cal-p-today-btn"
                onClick={() => {
                  haptic("light");
                  goToPhoneDay(new Date());
                }}
              >
                {t("home.upcoming.today")}
              </button>
            )}

            {phoneMonthOpen && (
              <div className="cal-p-month-inline-steps">
                <button
                  type="button"
                  className="cal-p-month-step"
                  aria-label={t("home.calendar.previousMonth")}
                  onClick={() => {
                    haptic("selection");
                    stepPhoneMonth(-1);
                  }}
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  type="button"
                  className="cal-p-month-step"
                  aria-label={t("home.calendar.nextMonth")}
                  onClick={() => {
                    haptic("selection");
                    stepPhoneMonth(1);
                  }}
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>
            )}
            <PhoneViewPicker
              view={phoneMonthOpen ? "month" : phoneMode}
              iconOnly={phoneMonthOpen}
              onChange={(next) => {
                setPhoneMonthOpen(next === "month");
                if (next !== "month") setPhoneMode(next);
              }}
            />
          </div>

          <PhoneMonthGrid
            anchor={anchor}
            todayKey={todayKey}
            expanded={phoneMonthOpen}
            locale={tag}
            busyDays={phoneBusyDays}
            onSelectDay={goToPhoneDay}
            onStep={(dir) => {
              if (phoneMonthOpen) stepPhoneMonth(dir);
              else goToPhoneDay(new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + dir * 7));
            }}
          />
        </header>
      ) : (
        <header className="cal-toolbar">
          <div className="cal-toolbar-left">
            {!isPhone && (
              <button
                type="button"
                className="cal-icon-btn"
                data-active={railOpen}
                aria-expanded={railOpen}
                onClick={toggleRail}
                aria-label={railOpen ? "Hide calendar sidebar" : "Show calendar sidebar"}
                title={railOpen ? "Hide sidebar" : "Show sidebar"}
              >
                <PanelLeft className="size-4" />
              </button>
            )}

            {view !== "agenda" && (
              <div className="cal-nav-group">
                <button
                  type="button"
                  className="cal-nav-btn"
                  onClick={() => setAnchor((d) => stepAnchor(d, view, -1, isCompactWeek))}
                  aria-label="Previous period"
                  title="Previous (← / K)"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  type="button"
                  className="cal-nav-btn cal-nav-today"
                  onClick={() => setAnchor(new Date())}
                  title="Jump to today (T)"
                >
                  Today
                </button>
                <button
                  type="button"
                  className="cal-nav-btn"
                  onClick={() => setAnchor((d) => stepAnchor(d, view, 1, isCompactWeek))}
                  aria-label="Next period"
                  title="Next (→ / J)"
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>
            )}

            <h1 className="cal-heading cal-tabular" title={heading}>{heading}</h1>
          </div>

          <div className="cal-toolbar-right">
            {/* Quick 5d / 7d Weekends toggle when in full Week view */}
            {view === "week" && !isCompactWeek && !isPhone && (
              <button
                type="button"
                className="cal-chip-btn cal-weekends-btn cal-tabular"
                data-active={!showWeekends}
                onClick={toggleWeekends}
                title={showWeekends ? "Hide weekends (show Mon–Fri)" : "Show weekends (Sun–Sat)"}
                aria-pressed={showWeekends}
              >
                {showWeekends ? "Weekends" : "Mon–Fri"}
              </button>
            )}

            {/* Compact search trigger (shown via container query when pane is <= 880px) */}
            <button
              type="button"
              className="cal-icon-btn cal-mobile-search-btn"
              data-active={mobileSearchOpen}
              aria-expanded={mobileSearchOpen}
              onClick={() => {
                setMobileSearchOpen((v) => !v);
                window.setTimeout(() => searchRef.current?.focus(), 0);
              }}
              aria-label="Search events"
              title="Search events (/)"
            >
              <Search className="size-4" />
            </button>

            {/* Live search box */}
            <div className="cal-search-wrap" data-mobile-open={mobileSearchOpen}>
              <SearchField
                containerClassName="cal-search-field"
                ref={searchRef}
                className="cal-search-input"
                placeholder="Search"
                aria-keyshortcuts="/"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                aria-label="Search calendar events, exams, and tasks"
                clear={searchQuery ? {
                  label: t("editor.common.clearSearch"), run: () => { setSearchQuery(""); setSearchHits([]); },
                } : mobileSearchOpen ? {
                  label: t("editor.common.close"), restoreFocus: false, run: () => { setMobileSearchOpen(false); setSearchOpen(false); },
                } : undefined}
              />

              {searchPresence.mounted && shownSearch && (
                <>
                  <div
                    className="et-modal-scrim fixed inset-0 z-50"
                    data-state={searchPresence.state}
                    data-closing={searchPresence.closing ? "" : undefined}
                    onClick={() => {
                      setSearchOpen(false);
                      setMobileSearchOpen(false);
                    }}
                    aria-hidden="true"
                  />
                  <div className="cal-search-results et-glass-popover" role="group" aria-label="Search results" {...searchPresence.props}>
                    {shownSearch.busy && shownSearch.hits.length === 0 ? (
                      <div className="px-3 py-4 text-center text-xs text-muted-foreground">Searching…</div>
                    ) : shownSearch.hits.length === 0 ? (
                      <div className="px-3 py-4 text-center text-xs text-muted-foreground">
                        No matches for “{shownSearch.query}”
                      </div>
                    ) : (
                      shownSearch.hits.map((hit) => (
                        <button
                          key={hit.key}
                          type="button"
                          className="cal-search-row"
                          onClick={() => selectSearchHit(hit)}
                        >
                          <span
                            className="mt-1.5 size-2 shrink-0 rounded-full"
                            style={{ background: hit.color }}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-medium text-foreground">{hit.title}</span>
                            <span className="cal-tabular block truncate text-[11px] text-muted-foreground">{hit.subtitle}</span>
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>

            {/* View switcher */}
            <div className="cal-view-switch" role="tablist" aria-label="Calendar view">
              {VIEWS.map((v, index) => (
                <button
                  key={v.id}
                  id={`${panelId}-${v.id}`}
                  type="button"
                  role="tab"
                  aria-controls={panelId}
                  aria-label={v.label}
                  aria-keyshortcuts={v.key}
                  aria-selected={view === v.id}
                  tabIndex={view === v.id ? 0 : -1}
                  className="cal-view-tab"
                  data-active={view === v.id}
                  onClick={(e) => {
                    setView(v.id);
                    // After a pointer selection, arrow keys still step through dates.
                    if (e.detail) mainRef.current?.focus({ preventScroll: true });
                  }}
                  onKeyDown={(e) => {
                    if (e.altKey || e.ctrlKey || e.metaKey) return;
                    const next = {
                      ArrowLeft: (index + VIEWS.length - 1) % VIEWS.length,
                      ArrowRight: (index + 1) % VIEWS.length,
                      Home: 0,
                      End: VIEWS.length - 1,
                    }[e.key];
                    if (next === undefined) return;
                    e.preventDefault();
                    e.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
                    setView(VIEWS[next].id);
                  }}
                  title={`${v.label} (${v.key})`}
                >
                  <span className="cal-view-label-full">{v.label}</span>
                  <span className="cal-view-label-short">{v.key}</span>
                </button>
              ))}
            </div>

            {/* Primary + New button */}
            <Action
              className="cal-new-btn"
              onClick={handleNewEvent}
              aria-keyshortcuts="C N"
              title={`${t("calendar.newEvent")} (C / N)`}
            >
              <Plus className="size-3.5" aria-hidden />
              <span>{t("calendar.newEvent")}</span>
            </Action>
          </div>
        </header>
      )}

      <input ref={importRef} type="file" accept=".ics,text/calendar" hidden onChange={(e) => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = "";
        if (file) void handleImportFile(file);
      }} />

      {/* Main split body: collapsible left rail (desktop) + active calendar view */}
      <div className="cal-body">
        {!isPhone && (
          <CalendarRail
            open={railOpen}
            isOverlay={isRailOverlay}
            onCloseMobile={() => setRailOpen(false)}
            locale={tag}
            todayKey={todayKey}
            anchor={anchor}
            highlightedDays={view === "week" ? weekDays : undefined}
            calendars={calendars}
            overlays={overlays}
            showWeekends={showWeekends}
            events={visibleEvents}
            agendaItems={agendaItems}
            activeWindow={win}
            reloadTick={reloadTick}
            syncingIds={syncingIds}
            onSelectDay={revealDate}
            onToggleCalendar={(c) => void handleToggleCalendar(c)}
            onCreateCalendar={() => setCalForm({ open: true, editing: null })}
            onSubscribeCalendar={() => setSubOpen(true)}
            onEditCalendar={(c) => setCalForm({ open: true, editing: c })}
            onDeleteCalendar={(c) => setDeletingCal(c)}
            onSyncCalendar={(c) => void handleSyncCalendar(c)}
            onExportCalendar={(c) => void handleExportCalendar(c)}
            onImportFile={chooseIcs}
            showImport={!showHint}
            onToggleOverlay={toggleOverlay}
            onToggleWeekends={toggleWeekends}
          />
        )}

        <section
          ref={mainRef}
          id={panelId}
          className="cal-main"
          role="tabpanel"
          aria-labelledby={`${panelId}-${view}`}
          tabIndex={-1}
        >
          {showHint && (
            <div className="cal-first">
              <span>{t("calendar.firstHint")}</span>
              {!isPhone && (
                <button type="button" onClick={chooseIcs}>
                  <Upload className="size-4" aria-hidden />{t("calendar.importIcs")}
                </button>
              )}
            </div>
          )}
          {rolloverNotice && (
            <div className="cal-rollover-bar">
              <p className="cal-rollover-note" title={rolloverNotice.detail}>
                <Clock3 className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{rolloverNotice.label}</span>
              </p>
            </div>
          )}
          {isPhone && loadError && !phoneDayLoaded ? (
            <div className="cal-p-state" role="alert" data-phone-error>
              <strong>{t("calendar.loadError")}</strong>
              <p>{loadError}</p>
              <button
                type="button"
                className="cal-p-btn is-inline"
                onClick={() => {
                  haptic("light");
                  setLoadError(null);
                  refresh();
                }}
              >
                {t("sync.action.tryAgain")}
              </button>
            </div>
          ) : loadError && calendars.length === 0 && !isPhone ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
              <p className="text-sm text-muted-foreground">{loadError}</p>
              <Action variant="outline" onClick={refresh}>
                Retry
              </Action>
            </div>
          ) : isPhone ? (
            <div ref={phoneScrollRef} className="cal-p-scroll" data-phone-agenda-body={phoneMode} onScroll={syncPhoneFade}>
              {!phoneDayLoaded ? (
                <AgendaSweep mode={phoneMode} label={t("decks.common.loading")} />
              ) : phoneMode === "dial" ? (
                <div key={anchorDayKey} className="cal-p-day">
                  <PhoneDayDial
                    timed={phoneTimedEntries}
                    doneKeys={phoneDoneKeys}
                    selectedKey={phoneDialKey}
                    onSelectKey={setPhoneDialKey}
                    onOpenEvent={handleClickEvent}
                  />
                  <PhoneAllDaySection items={phoneAllDayItems} showHeading={!phoneMonthOpen} />
                  <PhoneScheduleRows
                    timed={phoneTimedEntries}
                    compact={false}
                    doneKeys={phoneDoneKeys}
                    selectedKey={phoneDialKey}
                    onToggleDone={togglePhoneDone}
                    onSelectKey={(key) => {
                      setPhoneDialKey((prev) => {
                        const next = prev === key ? null : key;
                        if (next && phoneScrollRef.current && phoneScrollRef.current.scrollTop > 0) {
                          phoneScrollRef.current.scrollTo({
                            top: 0,
                            behavior: prefersReducedMotion() ? "auto" : "smooth",
                          });
                        }
                        return next;
                      });
                    }}
                    onOpenEvent={handleClickEvent}
                  />
                </div>
              ) : phoneMode === "timeline" ? (
                <div key={anchorDayKey} className="cal-p-day">
                  <PhoneAllDaySection items={phoneAllDayItems} showHeading={false} />
                  <PhoneHourlyTimeline
                    timed={phoneTimedEntries}
                    isToday={anchorDayKey === todayKey}
                    nowMin={phoneNowMin}
                    dueCount={phoneDueCount}
                    doneKeys={phoneDoneKeys}
                    onToggleDone={togglePhoneDone}
                    onOpenEvent={handleClickEvent}
                    onOpenStudy={() => handleOpenStudy(anchorDayKey)}
                    onCreateAt={(min) => {
                      const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 0, min);
                      handleCreateRange(start.toISOString(), new Date(start.getTime() + 3_600_000).toISOString());
                    }}
                  />
                </div>
              ) : (
                <div key={anchorDayKey} className="cal-p-day">
                  <PhoneAllDaySection items={phoneAllDayItems} showHeading={!phoneMonthOpen} />
                  <PhoneScheduleRows
                    timed={phoneTimedEntries}
                    compact
                    doneKeys={phoneDoneKeys}
                    selectedKey={null}
                    onToggleDone={togglePhoneDone}
                    onSelectKey={() => {}}
                    onOpenEvent={handleClickEvent}
                  />
                </div>
              )}
            </div>
          ) : view === "day" ? (
            <TimeGrid
              mode="day"
              compact={isCompactWeek}
              days={dayViewDays}
              locale={tag}
              todayKey={todayKey}
              studyTodayKey={studyTodayKey}
              rolloverHourLabel={rolloverHourLabel}
              events={visibleEvents}
              agendaItems={agendaItems}
              forecast={forecast}
              overlays={overlays}
              calMap={calMap}
              defaultColor={defaultColor}
              onSelectDay={handleSelectDayOnly}
              onOpenStudy={handleOpenStudy}
              onOpenAgendaItem={openAgendaItem}
              onClickEvent={handleClickEvent}
              onCreateRange={handleCreateRange}
              onCreateAllDay={handleCreateAllDay}
              onMoveOrResizeEvent={handleMoveOrResizeTimed}
            />
          ) : view === "week" ? (
            <TimeGrid
              mode="week"
              compact={isCompactWeek}
              days={weekDays}
              locale={tag}
              todayKey={todayKey}
              studyTodayKey={studyTodayKey}
              rolloverHourLabel={rolloverHourLabel}
              events={visibleEvents}
              agendaItems={agendaItems}
              forecast={forecast}
              overlays={overlays}
              calMap={calMap}
              defaultColor={defaultColor}
              onSelectDay={handleSelectDayAndZoom}
              onOpenStudy={handleOpenStudy}
              onOpenAgendaItem={openAgendaItem}
              onClickEvent={handleClickEvent}
              onCreateRange={handleCreateRange}
              onCreateAllDay={handleCreateAllDay}
              onMoveOrResizeEvent={handleMoveOrResizeTimed}
            />
          ) : view === "month" ? (
            <MonthView
              anchor={anchor}
              onHighlightDay={handleSelectDayOnly}
              compact={isCompactMonth}
              locale={tag}
              todayKey={todayKey}
              studyTodayKey={studyTodayKey}
              rolloverHourLabel={rolloverHourLabel}
              events={visibleEvents}
              agendaItems={agendaItems}
              forecast={forecast}
              overlays={overlays}
              calMap={calMap}
              onSelectDay={handleSelectDayAndZoom}
              onCreateAllDay={handleCreateAllDay}
              onOpenStudy={handleOpenStudy}
              onOpenAgendaItem={openAgendaItem}
              onClickEvent={handleClickEvent}
              onMoveEventToDay={handleMoveEventToDay}
            />
          ) : view === "year" ? (
            <YearView
              year={anchor.getFullYear()}
              locale={tag}
              todayKey={todayKey}
              events={visibleEvents}
              agendaItems={agendaItems}
              overlays={overlays}
              onSelectMonth={(mo) => {
                setAnchor(new Date(anchor.getFullYear(), mo, 1));
                setView("month");
              }}
              onSelectDay={handleSelectDayAndZoom}
            />
          ) : (
            <AgendaView
              locale={tag}
              todayKey={todayKey}
              events={visibleEvents}
              agendaItems={agendaItems}
              calMap={calMap}
              showPast={showPastAgenda}
              onTogglePast={setShowPastAgenda}
              onClickEvent={handleClickEvent}
              onOpenAgendaItem={openAgendaItem}
              onExportCalendarIcs={() => void handleExportCalendar(undefined)}
              onExportAgendaIcs={(k) => void handleExportAgendaIcs(k)}
              loaded={!!agenda && !loadError}
              isPhone={false}
            />
          )}
        </section>
      </div>

      {/* Phone bottom sheet for Calendars / Mini-Month / Overlays / Import-Export */}
      {isPhone && (
        <CalendarPhoneSheet
          open={railOpen}
          onSearch={() => {
            setRailOpen(false);
            setMobileSearchOpen(true);
          }}
          moreMenu={
            isPhone && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <PhoneGlassButton label={t("editor.common.more")} className="cal-phone-btn">
                    <Ellipsis className="size-[18px]" strokeWidth={1.9} />
                  </PhoneGlassButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" collisionPadding={12} className="rounded-[var(--et-r-md)]">
                  <DropdownMenuItem className="min-h-11" onSelect={chooseIcs}>
                    <Upload />{t("calendar.importIcs")}
                  </DropdownMenuItem>
                  <DropdownMenuItem className="min-h-11" onSelect={() => void handleExportCalendar(undefined)}>
                    <Download />{t("calendar.exportAll")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )
          }
          onClose={() => setRailOpen(false)}
          locale={tag}
          calendars={calendars}
          overlays={overlays}
          syncingIds={syncingIds}
          onToggleCalendar={(c) => void handleToggleCalendar(c)}
          onCreateCalendar={() => {
            setRailOpen(false);
            setCalForm({ open: true, editing: null });
          }}
          onSubscribeCalendar={() => {
            setRailOpen(false);
            setSubOpen(true);
          }}
          onEditCalendar={(c) => {
            setRailOpen(false);
            setCalForm({ open: true, editing: c });
          }}
          onDeleteCalendar={(c) => {
            setRailOpen(false);
            setDeletingCal(c);
          }}
          onSyncCalendar={(c) => void handleSyncCalendar(c)}
          onExportCalendar={(c) => void handleExportCalendar(c)}
          onToggleOverlay={toggleOverlay}
        />
      )}

      {isPhone ? (
        <>
          <PhoneSearchSheet
            open={mobileSearchOpen}
            query={searchQuery}
            hits={searchHits}
            busy={searchBusy}
            inputRef={searchRef}
            onQuery={setSearchQuery}
            onPick={selectSearchHit}
            onClose={() => {
              setMobileSearchOpen(false);
              setSearchQuery("");
            }}
          />
          <PhoneEventSheet
            event={popover?.event ?? null}
            locale={tag}
            calMap={calMap}
            noteTitle={popover?.event.linkedNoteId ? noteTitleMap.get(popover.event.linkedNoteId) : null}
            done={!!popover && phoneDoneKeys.has(`${popover.event.id}:${popover.event.occurrenceKey}`)}
            onToggleDone={() => popover && togglePhoneDone(`${popover.event.id}:${popover.event.occurrenceKey}`)}
            onClose={() => setPopover(null)}
            onEdit={(ev) => {
              setPopover(null);
              setEditorSeed({ mode: "edit", event: ev });
            }}
            onDuplicate={(ev) => void handleDuplicateEvent(ev)}
            onDelete={handleDeleteEvent}
            onOpenNote={(id) => {
              setPopover(null);
              navigate(`/notes?id=${encodeURIComponent(id)}`);
            }}
            onOpenDeck={(deck) => {
              setPopover(null);
              navigate(`/deck?name=${encodeURIComponent(deck)}`);
            }}
          />
        </>
      ) : (
      <EventPopover
        event={popover?.event ?? null}
        anchorRect={popover?.rect ?? null}
        locale={tag}
        calMap={calMap}
        noteTitle={popover?.event.linkedNoteId ? noteTitleMap.get(popover.event.linkedNoteId) : null}
        onClose={() => setPopover(null)}
        onEdit={(ev) => {
          setPopover(null);
          setEditorSeed({ mode: "edit", event: ev });
        }}
        onDuplicate={(ev) => void handleDuplicateEvent(ev)}
        onDelete={(ev, scope) => void handleDeleteEvent(ev, scope).catch((err) => toast.error(err.message))}
        onOpenNote={(id) => {
          setPopover(null);
          navigate(`/notes?id=${encodeURIComponent(id)}`);
        }}
        onOpenDeck={(deck) => {
          setPopover(null);
          navigate(`/deck?name=${encodeURIComponent(deck)}`);
        }}
      />
      )}

      {/* Full Event Editor Dialog */}
      <EventDialog
        seed={editorSeed}
        calendars={calendars}
        decks={decks}
        notes={notes}
        locale={tag}
        onClose={() => setEditorSeed(null)}
        onSave={handleSaveEvent}
        onDelete={handleDeleteEvent}
        onDuplicate={async (input) => {
          await api.createCalendarEvent({ ...input, title: `${input.title} (copy)` });
          toast.success(t("calendar.event.duplicated"));
          refresh();
        }}
      />

      {/* Calendar Create / Edit Dialog */}
      <CalendarFormDialog
        open={calForm.open}
        editing={calForm.editing}
        onClose={() => setCalForm({ open: false, editing: null })}
        onSubmit={handleSubmitCalendarForm}
      />

      {/* Subscribe via .ics / webcal:// URL Dialog */}
      <SubscribeDialog
        open={subOpen}
        onClose={() => setSubOpen(false)}
        onSubscribe={handleSubscribe}
      />

      {/* Recurring Move / Resize Scope Dialog */}
      <ScopeDialog
        open={pendingMove !== null}
        title="Move recurring event"
        description={pendingMove ? `Apply the new time for “${pendingMove.event.title}” to:` : ""}
        onCancel={() => setPendingMove(null)}
        onChoose={(scope) => {
          if (pendingMove) void applyMove(pendingMove, scope);
          setPendingMove(null);
        }}
      />

      {/* Delete Calendar Confirmation */}
      <DeleteCalendarDialog
        calendar={deletingCal}
        onCancel={() => setDeletingCal(null)}
        onConfirm={handleDeleteCalendar}
      />
    </div>
  );
}
