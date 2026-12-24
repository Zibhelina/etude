// Date formatting, grid math, interval column packing, multi-day lane packing,
// and RRULE preset helpers for the Calendar UI. Uses Intl.DateTimeFormat exclusively.
import type { AgendaItem, CalendarEventInput, CalendarInfo, CalendarOccurrence } from "@/lib/api";

export type CalendarView = "day" | "week" | "month" | "year" | "agenda";

export interface OverlayPrefs {
  exams: boolean;
  tasks: boolean;
  due: boolean;
}

export const CALENDAR_SWATCHES = [
  { hex: "#5b8fb9", name: "Slate blue" },
  { hex: "#5a9e9e", name: "Teal" },
  { hex: "#6ca389", name: "Sage" },
  { hex: "#c49a5a", name: "Ochre" },
  { hex: "#c27664", name: "Terracotta" },
  { hex: "#947eb0", name: "Plum" },
  { hex: "#b8768b", name: "Rose" },
  { hex: "#7e8a97", name: "Cool slate" },
] as const;

export const EXAM_COLOR = "#c49a5a";
export const TASK_COLOR = "#6ca389";

export const REMINDER_PRESETS = [
  { mins: 0, label: "At time of event" },
  { mins: 5, label: "5 min before" },
  { mins: 10, label: "10 min before" },
  { mins: 15, label: "15 min before" },
  { mins: 30, label: "30 min before" },
  { mins: 60, label: "1 hour before" },
  { mins: 120, label: "2 hours before" },
  { mins: 1440, label: "1 day before" },
] as const;

export const safeTag = (locale: string) => (locale === "en-XA" || !locale ? "en-US" : locale);

const pad2 = (n: number) => String(n).padStart(2, "0");

export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function fromDayKey(key: string, addDaysCount = 0): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d + addDaysCount, 0, 0, 0, 0);
}

export function addDaysKey(key: string, delta: number): string {
  return dayKey(fromDayKey(key, delta));
}

export function diffDaysKey(a: string, b: string): number {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

/** First day of the week containing `d` (Sunday = 0, Monday = 1). Defaults to Sunday like Apple Calendar. */
export function startOfWeek(d: Date, weekStartsOn = 0): Date {
  const diff = (d.getDay() - weekStartsOn + 7) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - diff, 0, 0, 0, 0);
}

export function weekDaysOf(anchor: Date, weekStartsOn = 0): Date[] {
  const start = startOfWeek(anchor, weekStartsOn);
  return Array.from({ length: 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

/** Rolling 3-day window starting on `anchor` for compact/narrow Week panes. */
export function threeDayWindowOf(anchor: Date): Date[] {
  const base = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 0, 0, 0, 0);
  return Array.from({ length: 3 }, (_, i) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + i));
}

/** Always returns 42 days (6 rows x 7 cols) for a crisp stable month grid. */
export function monthGridDays(year: number, monthIndex: number, weekStartsOn = 0): Date[] {
  const first = new Date(year, monthIndex, 1);
  const start = startOfWeek(first, weekStartsOn);
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

/** Dynamic month grid (4, 5, or 6 weeks) with zero dead trailing week outside the month (M3 Apple Pure). */
export function dynamicMonthWeeks(year: number, monthIndex: number, weekStartsOn = 1): { days: Date[]; rows: number } {
  const first = new Date(year, monthIndex, 1);
  const last = new Date(year, monthIndex + 1, 0);
  const start = startOfWeek(first, weekStartsOn);
  const totalSpan = diffDaysKey(dayKey(start), dayKey(last)) + 1;
  const rows = Math.max(4, Math.ceil(totalSpan / 7));
  const days = Array.from({ length: rows * 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  return { days, rows };
}

export function formatDurationCompact(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

export function formatClock24(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60) % 24;
  const m = clamped % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

export function dialPolar(cx: number, cy: number, deg: number, r: number): [number, number] {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

/**
 * Annular sector SVG path for the Q1 proportional day dial.
 * Uses a bulletproof 2-semicircle annulus when `a1 - a0 >= 359.5` so single-task days
 * never collapse into a degenerate 360° arc where start === end.
 */
export function dialSectorPath(cx: number, cy: number, rIn: number, rOut: number, a0: number, a1: number): string {
  if (a1 - a0 >= 359.5) {
    return (
      `M${cx} ${(cy - rOut).toFixed(2)} ` +
      `A${rOut} ${rOut} 0 1 1 ${cx} ${(cy + rOut).toFixed(2)} ` +
      `A${rOut} ${rOut} 0 1 1 ${cx} ${(cy - rOut).toFixed(2)} Z ` +
      `M${cx} ${(cy - rIn).toFixed(2)} ` +
      `A${rIn} ${rIn} 0 1 0 ${cx} ${(cy + rIn).toFixed(2)} ` +
      `A${rIn} ${rIn} 0 1 0 ${cx} ${(cy - rIn).toFixed(2)} Z`
    );
  }
  const [ox0, oy0] = dialPolar(cx, cy, a0, rOut);
  const [ox1, oy1] = dialPolar(cx, cy, a1, rOut);
  const [ix1, iy1] = dialPolar(cx, cy, a1, rIn);
  const [ix0, iy0] = dialPolar(cx, cy, a0, rIn);
  const large = a1 - a0 > 180 ? 1 : 0;
  return (
    `M${ox0.toFixed(2)} ${oy0.toFixed(2)} ` +
    `A${rOut} ${rOut} 0 ${large} 1 ${ox1.toFixed(2)} ${oy1.toFixed(2)} ` +
    `L${ix1.toFixed(2)} ${iy1.toFixed(2)} ` +
    `A${rIn} ${rIn} 0 ${large} 0 ${ix0.toFixed(2)} ${iy0.toFixed(2)} Z`
  );
}

export interface PhoneTimedEntry {
  key: string;
  event: CalendarOccurrence;
  startMin: number;
  endMin: number;
  isMoment: boolean;
  durationMin: number;
}

export interface PhoneDialSegment {
  key: string;
  entry: PhoneTimedEntry;
  mins: number;
  a0: number;
  a1: number;
  mid: number;
  done: boolean;
  isNext: boolean;
  pct: number;
}

/**
 * Computes proportional 360° Q1 Day Dial sectors for a day's timed events.
 * Single-task days occupy the full 360° ring with zero gap; multi-task days share
 * the ring proportionally by duration with a crisp 2.6° radial separation.
 */
export function computeDialSegments(timed: PhoneTimedEntry[], doneKeys: ReadonlySet<string>): PhoneDialSegment[] {
  if (!timed.length) return [];
  const weights = timed.map((item) => (item.isMoment ? 20 : Math.max(25, item.durationMin)));
  const sumW = weights.reduce((acc, w) => acc + w, 0) || 1;
  const gapDeg = timed.length === 1 ? 0 : 2.6;
  const firstPendingIdx = timed.findIndex((item) => !doneKeys.has(item.key));
  let cursor = 0;

  return timed.map((entry, idx) => {
    const mins = entry.isMoment ? 15 : Math.max(15, entry.durationMin);
    const span = (weights[idx] / sumW) * 360;
    const halfGap = Math.min(gapDeg / 2, span * 0.25);
    const a0 = cursor + halfGap;
    const a1 = cursor + span - halfGap;
    cursor += span;
    return {
      key: entry.key,
      entry,
      mins,
      a0,
      a1,
      mid: (a0 + a1) / 2,
      done: doneKeys.has(entry.key),
      isNext: idx === firstPendingIdx,
      pct: Math.round((weights[idx] / sumW) * 100),
    };
  });
}

export interface PhoneTimelineBlock {
  entry: PhoneTimedEntry;
  col: number;
  colCount: number;
  /** When the next entry in the same column starts, so short blocks can shrink instead of overlapping. */
  nextStart: number;
  /** A moment row is centred on its time and would cover the end of a block that finishes there. */
  coversPrevious: boolean;
}

/** Splits overlapping phone timeline entries (sorted by start) into columns. */
export function packPhoneTimeline(timed: PhoneTimedEntry[]): PhoneTimelineBlock[] {
  const out: PhoneTimelineBlock[] = [];
  let cluster: { entry: PhoneTimedEntry; col: number }[] = [];
  let colEnds: number[] = [];
  const flush = () => {
    for (const { entry, col } of cluster) {
      const next = timed.find((item) => item !== entry && item.startMin >= entry.startMin + 15 && item.startMin >= entry.endMin);
      out.push({
        entry,
        col,
        colCount: colEnds.length,
        nextStart: next ? next.startMin - (next.isMoment && next.startMin - entry.endMin >= 15 ? 14 : 0) : 1440,
        coversPrevious: timed.some((item) => !item.isMoment && item.endMin <= entry.startMin && item.endMin > entry.startMin - 15),
      });
    }
    cluster = [];
    colEnds = [];
  };
  for (const entry of timed) {
    const end = entry.isMoment ? entry.startMin + 15 : Math.max(entry.endMin, entry.startMin + 30);
    if (cluster.length && colEnds.every((e) => e <= entry.startMin)) flush();
    let col = colEnds.findIndex((e) => e <= entry.startMin);
    if (col < 0) col = colEnds.length;
    colEnds[col] = end;
    cluster.push({ entry, col });
  }
  flush();
  return out;
}

/** The phone shows whole Monday-first weeks, which can start before or end after the Sunday-first month window. */
export function phoneQueryWindow(anchor: Date): ReturnType<typeof viewQueryWindow> {
  const month = viewQueryWindow(anchor, "month");
  const { days } = dynamicMonthWeeks(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = days[0];
  const last = days[days.length - 1];
  const end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
  const early = dayKey(start) < month.startDay;
  const late = dayKey(end) > month.endDay;
  return {
    start: early ? start.toISOString() : month.start,
    startDay: early ? dayKey(start) : month.startDay,
    end: late ? end.toISOString() : month.end,
    endDay: late ? dayKey(end) : month.endDay,
  };
}

export function stepAnchor(anchor: Date, view: CalendarView, dir: -1 | 1, compactWeek = false): Date {
  if (view === "day") return new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + dir);
  if (view === "week") return new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + dir * (compactWeek ? 3 : 7));
  if (view === "month") return new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
  if (view === "year") return new Date(anchor.getFullYear() + dir, anchor.getMonth(), 1);
  return new Date(anchor.getFullYear(), anchor.getMonth() + dir, anchor.getDate());
}

/** Computes the exact `[start, end)` fetch window (local midnight ISOs) for the active view. */
export function viewQueryWindow(
  anchor: Date,
  view: CalendarView,
  includePastAgenda = false,
  compactWeek = false,
): { start: string; end: string; startDay: string; endDay: string } {
  if (view === "day") {
    const s = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 0, 0, 0, 0);
    const e = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + 1, 0, 0, 0, 0);
    return { start: s.toISOString(), end: e.toISOString(), startDay: dayKey(s), endDay: dayKey(e) };
  }
  if (view === "week") {
    if (compactWeek) {
      const s = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 0, 0, 0, 0);
      const e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 3, 0, 0, 0, 0);
      return { start: s.toISOString(), end: e.toISOString(), startDay: dayKey(s), endDay: dayKey(e) };
    }
    const s = startOfWeek(anchor, 0);
    const e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 7, 0, 0, 0, 0);
    return { start: s.toISOString(), end: e.toISOString(), startDay: dayKey(s), endDay: dayKey(e) };
  }
  if (view === "month") {
    const days = monthGridDays(anchor.getFullYear(), anchor.getMonth(), 0);
    const s = days[0];
    const last = days[days.length - 1];
    const e = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1, 0, 0, 0, 0);
    return { start: s.toISOString(), end: e.toISOString(), startDay: dayKey(s), endDay: dayKey(e) };
  }
  if (view === "year") {
    const s = new Date(anchor.getFullYear(), 0, 1, 0, 0, 0, 0);
    const e = new Date(anchor.getFullYear() + 1, 0, 1, 0, 0, 0, 0);
    return { start: s.toISOString(), end: e.toISOString(), startDay: dayKey(s), endDay: dayKey(e) };
  }
  const today = new Date();
  const s = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (includePastAgenda ? 60 : 0), 0, 0, 0, 0);
  const e = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 120, 0, 0, 0, 0);
  return { start: s.toISOString(), end: e.toISOString(), startDay: dayKey(s), endDay: dayKey(e) };
}

/** Formatted toolbar heading for the active view & anchor date. */
export function formatViewHeading(
  anchor: Date,
  view: CalendarView,
  locale: string,
  opts?: { compactWeek?: boolean; compactHeading?: boolean },
): string {
  const tag = safeTag(locale);
  const compactHeading = Boolean(opts?.compactHeading);
  if (view === "day") {
    if (compactHeading) {
      return dateFormat(tag, { weekday: "short", month: "short", day: "numeric" }).format(anchor);
    }
    return dateFormat(tag, { weekday: "short", month: "long", day: "numeric", year: "numeric" }).format(anchor);
  }
  if (view === "week") {
    if (opts?.compactWeek) {
      const days = threeDayWindowOf(anchor);
      const a = days[0];
      const b = days[2];
      if (a.getMonth() === b.getMonth()) {
        const mon = dateFormat(tag, { month: "short" }).format(a);
        return compactHeading ? `${mon} ${a.getDate()}–${b.getDate()}` : `${mon} ${a.getDate()}–${b.getDate()}, ${a.getFullYear()}`;
      }
      const f = dateFormat(tag, { month: "short", day: "numeric" });
      return `${f.format(a)} – ${f.format(b)}`;
    }
    const days = weekDaysOf(anchor, 0);
    const a = days[0];
    const b = days[6];
    if (a.getFullYear() !== b.getFullYear()) {
      const f = dateFormat(tag, { month: "short", year: "numeric" });
      return `${f.format(a)} – ${f.format(b)}`;
    }
    if (a.getMonth() !== b.getMonth()) {
      const ma = dateFormat(tag, { month: "short" }).format(a);
      const mb = dateFormat(tag, { month: "short", year: "numeric" }).format(b);
      return `${ma} – ${mb}`;
    }
    return dateFormat(tag, { month: compactHeading ? "short" : "long", year: "numeric" }).format(a);
  }
  if (view === "month") {
    return dateFormat(tag, { month: compactHeading ? "short" : "long", year: "numeric" }).format(anchor);
  }
  if (view === "year") {
    return dateFormat(tag, { year: "numeric" }).format(anchor);
  }
  return "Schedule";
}

const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** One formatter per locale and options: making one costs far more than using it. */
export function dateFormat(tag: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  // A formatter keeps the time zone it was made in, and the device can move to another.
  const key = `${tag}|${new Date(2026, 0, 1).getTimezoneOffset()}|${new Date(2026, 6, 1).getTimezoneOffset()}|${JSON.stringify(options)}`;
  let format = dateFormats.get(key);
  if (!format) dateFormats.set(key, (format = new Intl.DateTimeFormat(tag, options)));
  return format;
}

/** Calendars shown or hidden here, kept over loads that asked the server before the change was saved. */
export function createVisibilityEdits() {
  type Edit = { before: boolean; visible: boolean; savedAt: number };
  const edits = new Map<string, Edit>();
  let loads = 0;
  return {
    /** Call when a load starts, then pass its calendars through the result. */
    startLoad() {
      const mine = ++loads;
      return <T extends { id: string; visible: boolean }>(calendars: T[]): T[] => calendars.map((c) => {
        const edit = edits.get(c.id);
        if (!edit) return c;
        if (mine > edit.savedAt) {
          edits.delete(c.id);
          return c;
        }
        return { ...c, visible: edit.visible };
      });
    },
    edit(id: string, before: boolean, visible: boolean) {
      const edit: Edit = { before: edits.get(id)?.savedAt === Infinity ? edits.get(id)!.before : before, visible, savedAt: Infinity };
      edits.set(id, edit);
      return {
        saved() {
          const now = edits.get(id);
          if (now === edit) edit.savedAt = loads;
          else if (now) now.before = visible;
        },
        /** What to go back to, or null when a newer change is showing. */
        failed(): boolean | null {
          if (edits.get(id) !== edit) return null;
          edits.delete(id);
          return edit.before;
        },
      };
    },
  };
}

export function formatHourLabel(hour: number, locale: string): string {
  const d = new Date(2026, 0, 1, hour, 0, 0);
  return dateFormat(safeTag(locale), { hour: "numeric" }).format(d);
}

export function formatShortTime(d: Date | string, locale: string): string {
  const dt = typeof d === "string" ? new Date(d) : d;
  return dateFormat(safeTag(locale), { hour: "numeric", minute: "2-digit" }).format(dt);
}

export function formatMinutesTime(totalMinutes: number, locale: string): string {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60) % 24;
  const m = clamped % 60;
  return formatShortTime(new Date(2026, 0, 1, h, m, 0), locale);
}

export function formatEventWhen(ev: Pick<CalendarOccurrence, "allDay" | "startAt" | "endAt">, locale: string): string {
  const tag = safeTag(locale);
  const dateFmt = dateFormat(tag, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const shortDateFmt = dateFormat(tag, { weekday: "short", month: "short", day: "numeric" });
  if (ev.allDay) {
    const start = fromDayKey(ev.startAt);
    const incEndKey = addDaysKey(ev.endAt, -1);
    if (incEndKey <= ev.startAt) return `${dateFmt.format(start)} · All day`;
    const end = fromDayKey(incEndKey);
    if (start.getFullYear() === end.getFullYear()) {
      return `${shortDateFmt.format(start)} – ${dateFmt.format(end)} · All day`;
    }
    return `${dateFmt.format(start)} – ${dateFmt.format(end)} · All day`;
  }
  const s = new Date(ev.startAt);
  const e = new Date(ev.endAt);
  const sameDay = dayKey(s) === dayKey(e);
  if (sameDay) {
    if (s.getTime() === e.getTime()) return `${dateFmt.format(s)} · ${formatShortTime(s, tag)}`;
    return `${dateFmt.format(s)} · ${formatShortTime(s, tag)} – ${formatShortTime(e, tag)}`;
  }
  return `${shortDateFmt.format(s)}, ${formatShortTime(s, tag)} – ${shortDateFmt.format(e)}, ${formatShortTime(e, tag)}`;
}

export function formatSyncStamp(iso: string | null, locale: string): string {
  if (!iso) return "Never synced";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Never synced";
  const diffMin = Math.round((Date.now() - d.getTime()) / 60_000);
  if (diffMin < 1) return "Synced just now";
  if (diffMin < 60) return `Synced ${diffMin}m ago`;
  return `Synced ${dateFormat(safeTag(locale), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d)}`;
}

export function formatReminderLabel(mins: number): string {
  const hit = REMINDER_PRESETS.find((p) => p.mins === mins);
  if (hit) return hit.label;
  if (mins === 0) return "At time of event";
  if (mins % 10080 === 0) return `${mins / 10080} wk before`;
  if (mins % 1440 === 0) return `${mins / 1440} d before`;
  if (mins % 60 === 0) return `${mins / 60} hr before`;
  return `${mins} min before`;
}

export function localTimeInput(iso: string): string {
  const d = new Date(iso);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function combineLocalDateTime(dateStr: string, timeStr: string, original?: string): string {
  // The editor only displays minutes. Keep seconds and the side of a repeated DST hour on untouched fields.
  if (original && dayKey(new Date(original)) === dateStr && localTimeInput(original) === timeStr) return original;
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  return new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0).toISOString();
}

export function localTimezoneName(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

/** Short local timezone offset badge such as `GMT-8` or `GMT+1`, via Intl.DateTimeFormat. */
export function formatGmtOffset(d: Date, locale: string): string {
  try {
    const parts = dateFormat(safeTag(locale), { timeZoneName: "shortOffset" }).formatToParts(d);
    const tz = parts.find((p) => p.type === "timeZoneName")?.value;
    if (tz) return tz.replace(/^GMT([+-])0(\d)$/, "GMT$1$2");
  } catch {
    // Fallback to raw offset below.
  }
  const offMin = -d.getTimezoneOffset();
  const sign = offMin >= 0 ? "+" : "-";
  const abs = Math.abs(offMin);
  const hh = Math.floor(abs / 60);
  const mm = abs % 60;
  return mm ? `GMT${sign}${hh}:${pad2(mm)}` : `GMT${sign}${hh}`;
}

/** True when an event occurrence has already finished relative to `nowMs` / `todayKey`. */
export function isPastOccurrence(ev: Pick<CalendarOccurrence, "allDay" | "endAt" | "startAt">, nowMs: number, todayKey: string): boolean {
  if (ev.allDay) return ev.endAt <= todayKey;
  const end = Date.parse(ev.endAt);
  const start = Date.parse(ev.startAt);
  return (end > start ? end : start + 60_000) <= nowMs;
}

export {
  calendarClockKey,
  dateFromCalendarClockKey,
  dueBadgeDestination,
  dueBadgeTitle,
  formatRolloverHour,
  isPreRolloverWindow,
  normalizeDayStartHour,
  rolloverNoticeText,
  studyDayKey,
} from "./study-day.ts";

export interface QuickAddParsed {
  title: string;
  dateKey: string;
  allDay: boolean;
  startTime?: string; // HH:mm
  endTime?: string; // HH:mm
  matched: boolean;
}

const QUICK_DOW: Record<string, number> = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};

const QUICK_MONTH: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

function parseClockToken(hStr: string, mStr: string | undefined, mer: string | undefined): { h: number; m: number } | null {
  let h = Number(hStr);
  const m = mStr ? Number(mStr) : 0;
  if (!Number.isInteger(h) || !Number.isInteger(m) || m < 0 || m > 59) return null;
  if (mer) {
    const low = mer.toLowerCase();
    if (h < 1 || h > 12) return null;
    if (low === "pm" && h !== 12) h += 12;
    if (low === "am" && h === 12) h = 0;
  } else if (h < 0 || h > 23) {
    return null;
  }
  return { h, m };
}

/**
 * Lightweight natural-language quick-add parser (e.g. "Team sync Thu 2pm-3pm",
 * "Dentist tomorrow 10:30am", "Project demo Dec 15 14:00-15:30", "Holiday next mon").
 * Returns `matched: false` if no date or time phrase is detected.
 */
export function parseQuickAdd(raw: string, ref = new Date()): QuickAddParsed | null {
  let text = raw.trim();
  if (text.length < 3) return null;

  let dateKey: string | null = null;
  let startTime: string | undefined;
  let endTime: string | undefined;

  // Remove the date before looking for a time range so MM-DD cannot mask a later range.
  const im = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text);
  if (im && dayKey(fromDayKey(im[1])) === im[1]) {
    dateKey = im[1];
    text = `${text.slice(0, im.index)} ${text.slice(im.index + im[0].length)}`.trim();
  }

  // 1. Time range: "2pm-3pm", "2:30-4pm", "14:00 - 15:30", "from 9am to 10:30am"
  const rangeRe = /\b(?:at\s+|from\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i;
  const rm = rangeRe.exec(text);
  if (rm && (rm[3] || rm[6] || rm[2] || rm[5])) {
    const endMer = rm[6];
    const crossesNoon = Number(rm[1]) % 12 > Number(rm[4]) % 12;
    const startMer = rm[3] ?? (endMer && Number(rm[1]) <= 12 ? (crossesNoon ? (endMer.toLowerCase() === "pm" ? "am" : "pm") : endMer) : undefined);
    const s = parseClockToken(rm[1], rm[2], startMer);
    const e = parseClockToken(rm[4], rm[5], endMer);
    if (s && e && (e.h * 60 + e.m > s.h * 60 + s.m)) {
      startTime = `${pad2(s.h)}:${pad2(s.m)}`;
      endTime = `${pad2(e.h)}:${pad2(e.m)}`;
      text = `${text.slice(0, rm.index)} ${text.slice(rm.index + rm[0].length)}`.trim();
    }
  }

  // 2. Single time: "10am", "at 2:30pm", "14:00"
  if (!startTime) {
    const singleRe = /\b(?:at\s+)?(?:(\d{1,2})(?::(\d{2}))\s*(am|pm)?|(\d{1,2})\s*(am|pm))\b/i;
    const sm = singleRe.exec(text);
    if (sm) {
      const s = sm[1] ? parseClockToken(sm[1], sm[2], sm[3]) : parseClockToken(sm[4], undefined, sm[5]);
      if (s) {
        const endTotal = (s.h * 60 + s.m + 60) % 1440;
        startTime = `${pad2(s.h)}:${pad2(s.m)}`;
        endTime = `${pad2(Math.floor(endTotal / 60))}:${pad2(endTotal % 60)}`;
        text = `${text.slice(0, sm.index)} ${text.slice(sm.index + sm[0].length)}`.trim();
      }
    }
  }

  // 3. Date phrases: today/tomorrow/tmr, Month Day ("Dec 15"), weekday ("next Thu", "Thu")
  if (!dateKey) {
    const relRe = /\b(?:on\s+)?(today|tomorrow|tmr|tmrw)\b/i;
    const rel = relRe.exec(text);
    if (rel) {
      const add = rel[1].toLowerCase() === "today" ? 0 : 1;
      dateKey = dayKey(new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + add));
      text = `${text.slice(0, rel.index)} ${text.slice(rel.index + rel[0].length)}`.trim();
    }
  }

  if (!dateKey) {
    const mdRe = /\b(?:on\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i;
    const md = mdRe.exec(text);
    if (md) {
      const mo = QUICK_MONTH[md[1].toLowerCase()];
      const day = Number(md[2]);
      let yr = md[3] ? Number(md[3]) : ref.getFullYear();
      const cand = new Date(yr, mo, day);
      if (cand.getMonth() === mo && cand.getDate() === day) {
        if (!md[3] && dayKey(cand) < dayKey(ref)) yr++;
        dateKey = dayKey(new Date(yr, mo, day));
        text = `${text.slice(0, md.index)} ${text.slice(md.index + md[0].length)}`.trim();
      }
    }
  }

  if (!dateKey) {
    const dowRe = /\b(?:on\s+)?(next\s+)?(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)\b/i;
    const dm = dowRe.exec(text);
    if (dm) {
      const target = QUICK_DOW[dm[2].toLowerCase()];
      const isNext = Boolean(dm[1]);
      let delta = (target - ref.getDay() + 7) % 7;
      if (delta === 0 && isNext) delta = 7;
      else if (isNext && delta < 7) delta += 7;
      dateKey = dayKey(new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + delta));
      text = `${text.slice(0, dm.index)} ${text.slice(dm.index + dm[0].length)}`.trim();
    }
  }

  if (!dateKey && !startTime) return null;
  const title = text.replace(/\s+/g, " ").replace(/^[-–—,:;\s]+|[-–—,:;\s]+$/g, "").trim();
  if (!title) return null;
  return {
    title,
    dateKey: dateKey ?? dayKey(ref),
    allDay: !startTime,
    startTime,
    endTime,
    matched: true,
  };
}

export function eventColor(ev: Pick<CalendarOccurrence, "color" | "calendarId">, calMap: Map<string, CalendarInfo>): string {
  return ev.color || calMap.get(ev.calendarId)?.color || CALENDAR_SWATCHES[0].hex;
}

/** True when a timed event spans strictly across multiple local dates (rendered in all-day/spanning strip). */
export function isMultiDaySpan(ev: CalendarOccurrence): boolean {
  if (ev.allDay) return true;
  const s = new Date(ev.startAt);
  const e = new Date(ev.endAt);
  if (e.getTime() - s.getTime() >= 86_400_000) return true;
  const endAdjusted = new Date(e.getTime() - 1);
  return e.getTime() > s.getTime() && dayKey(s) !== dayKey(endAdjusted);
}

/** Exclusive local day span `[startDay, endDay)` for any event occurrence. */
export function eventDaySpan(ev: CalendarOccurrence): { startDay: string; endDay: string } {
  if (ev.allDay) return { startDay: ev.startAt, endDay: ev.endAt > ev.startAt ? ev.endAt : addDaysKey(ev.startAt, 1) };
  const s = new Date(ev.startAt);
  const e = new Date(ev.endAt);
  const sKey = dayKey(s);
  if (e.getTime() <= s.getTime()) return { startDay: sKey, endDay: addDaysKey(sKey, 1) };
  const lastMs = new Date(e.getTime() - 1);
  return { startDay: sKey, endDay: addDaysKey(dayKey(lastMs), 1) };
}

/** Enumerate only the part of a span in the visible grid, even when it began months earlier. */
export function* spanDaysInWindow(span: { startDay: string; endDay: string }, win: { startDay: string; endDay: string }) {
  const first = span.startDay < win.startDay ? win.startDay : span.startDay;
  const end = span.endDay > win.endDay ? win.endDay : span.endDay;
  for (let day = first; day < end; day = addDaysKey(day, 1)) yield day;
}

// ---------------------------------------------------------------------------
// Overlapping timed-event column packer (for Day & Week views)
// ---------------------------------------------------------------------------

export interface PackedTimedEvent {
  event: CalendarOccurrence;
  startMin: number; // 0..1440
  endMin: number; // visual end >= startMin + 15
  actualEndMin: number;
  col: number;
  colCount: number;
}

/** Converts an in-day timestamp to local wall-clock minutes (0..1440), preserving grid position across DST shifts. */
function wallClockMinutes(ms: number, dayStart: number, dayEnd: number): number {
  if (ms <= dayStart) return 0;
  if (ms >= dayEnd) return 1440;
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}

/** Converts a local day key and wall-clock minutes (0..1440) to an ISO timestamp, DST-safe. */
export function wallClockIsoOnDay(day: string, minutes: number): string {
  const d = fromDayKey(day);
  const clamped = Math.max(0, Math.min(1440, Math.round(minutes)));
  if (clamped === 1440) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).toISOString();
  }
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(clamped / 60), clamped % 60, 0, 0).toISOString();
}

/** A drag moves the start on the wall-clock grid but must preserve elapsed duration, including across DST. */
export function moveTimedEvent(ev: Pick<CalendarOccurrence, "startAt" | "endAt">, day: string, minutes: number) {
  const duration = Date.parse(ev.endAt) - Date.parse(ev.startAt);
  const startAt = wallClockIsoOnDay(day, minutes);
  return { startAt, endAt: new Date(Date.parse(startAt) + duration).toISOString() };
}

/**
 * Packs overlapping timed events on a single day into clean side-by-side columns.
 * Connected components of overlapping intervals are computed independently so isolated
 * events always span the full day column width.
 */
export function packTimedEvents(events: CalendarOccurrence[], day: string, minMinutes = 24): PackedTimedEvent[] {
  const dayStart = fromDayKey(day, 0).getTime();
  const dayEnd = fromDayKey(day, 1).getTime();

  const items: { event: CalendarOccurrence; startMin: number; endMin: number; actualEndMin: number }[] = [];
  for (const ev of events) {
    if (ev.allDay) continue;
    const s = Date.parse(ev.startAt);
    const e = Date.parse(ev.endAt);
    if (e === s) {
      if (s < dayStart || s >= dayEnd) continue;
    } else if (e <= dayStart || s >= dayEnd) {
      continue;
    }
    const startMin = Math.max(0, Math.min(1440 - 15, wallClockMinutes(s, dayStart, dayEnd)));
    const actualEndMin = Math.max(startMin, Math.min(1440, wallClockMinutes(e, dayStart, dayEnd)));
    // Reserve the visible height of short events when packing adjacent columns.
    const endMin = Math.min(1440, Math.max(actualEndMin, startMin + minMinutes));
    items.push({ event: ev, startMin, endMin, actualEndMin });
  }

  items.sort((a, b) => a.startMin - b.startMin || (b.endMin - b.startMin) - (a.endMin - a.startMin) || a.event.title.localeCompare(b.event.title, "en"));

  const result: PackedTimedEvent[] = [];
  let cluster: typeof items = [];
  let clusterEnd = -1;

  const flush = () => {
    if (!cluster.length) return;
    const colEnds: number[] = [];
    const assigned: { item: (typeof items)[number]; col: number }[] = [];
    for (const item of cluster) {
      let col = colEnds.findIndex((end) => end <= item.startMin + 0.01);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(item.endMin);
      } else {
        colEnds[col] = item.endMin;
      }
      assigned.push({ item, col });
    }
    const colCount = colEnds.length;
    for (const { item, col } of assigned) {
      result.push({ ...item, col, colCount });
    }
    cluster = [];
    clusterEnd = -1;
  };

  for (const item of items) {
    if (cluster.length && item.startMin >= clusterEnd - 0.01) flush();
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.endMin);
  }
  flush();

  return result;
}

// ---------------------------------------------------------------------------
// Multi-day spanning horizontal bar packer (for Week strip & Month rows)
// ---------------------------------------------------------------------------

export type SpanBarItem =
  | { kind: "event"; key: string; title: string; color: string; startDay: string; endDay: string; event: CalendarOccurrence }
  | { kind: "agenda"; key: string; title: string; color: string; startDay: string; endDay: string; item: AgendaItem };

export interface PlacedSpanBar {
  bar: SpanBarItem;
  startCol: number; // 0..(cols-1)
  span: number; // 1..cols
  lane: number; // 0..
  continuesLeft: boolean;
  continuesRight: boolean;
}

export function packSpanBars(items: SpanBarItem[], rowDays: string[]): PlacedSpanBar[] {
  if (!rowDays.length) return [];
  const rowStart = rowDays[0];
  const rowEndExcl = addDaysKey(rowDays[rowDays.length - 1], 1);
  const cols = rowDays.length;

  const clipped: { bar: SpanBarItem; startCol: number; endCol: number; continuesLeft: boolean; continuesRight: boolean }[] = [];
  for (const bar of items) {
    if (bar.endDay <= rowStart || bar.startDay >= rowEndExcl) continue;
    const continuesLeft = bar.startDay < rowStart;
    const continuesRight = bar.endDay > rowEndExcl;
    const startCol = continuesLeft ? 0 : Math.max(0, diffDaysKey(rowStart, bar.startDay));
    const endCol = continuesRight ? cols : Math.min(cols, Math.max(startCol + 1, diffDaysKey(rowStart, bar.endDay)));
    clipped.push({ bar, startCol, endCol, continuesLeft, continuesRight });
  }

  clipped.sort((a, b) => a.startCol - b.startCol || (b.endCol - b.startCol) - (a.endCol - a.startCol) || a.bar.title.localeCompare(b.bar.title, "en"));

  const lanes: boolean[][] = [];
  const placed: PlacedSpanBar[] = [];

  for (const c of clipped) {
    let laneIdx = -1;
    for (let l = 0; l < lanes.length; l++) {
      let free = true;
      for (let col = c.startCol; col < c.endCol; col++) {
        if (lanes[l][col]) {
          free = false;
          break;
        }
      }
      if (free) {
        laneIdx = l;
        break;
      }
    }
    if (laneIdx === -1) {
      laneIdx = lanes.length;
      lanes.push(new Array<boolean>(cols).fill(false));
    }
    for (let col = c.startCol; col < c.endCol; col++) lanes[laneIdx][col] = true;
    placed.push({
      bar: c.bar,
      startCol: c.startCol,
      span: c.endCol - c.startCol,
      lane: laneIdx,
      continuesLeft: c.continuesLeft,
      continuesRight: c.continuesRight,
    });
  }
  return placed;
}

// ---------------------------------------------------------------------------
// RRULE preset builder & human-readable formatter
// ---------------------------------------------------------------------------

export type RepeatPreset = "none" | "daily" | "weekdays" | "weekly" | "monthly" | "yearly" | "custom";
export type RepeatFreq = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
export type RepeatEndKind = "never" | "until" | "count";

export interface RepeatDraft {
  preset: RepeatPreset;
  freq: RepeatFreq;
  interval: number;
  byDay: string[]; // ["MO", "WE", ...]
  endKind: RepeatEndKind;
  untilDate: string; // YYYY-MM-DD
  count: number;
  rawFallback: string | null; // preserved if rule has advanced clauses like BYMONTHDAY=-1
}

export const WEEKDAY_TOKENS = [
  { code: "SU", short: "S", label: "Sun" },
  { code: "MO", short: "M", label: "Mon" },
  { code: "TU", short: "T", label: "Tue" },
  { code: "WE", short: "W", label: "Wed" },
  { code: "TH", short: "T", label: "Thu" },
  { code: "FR", short: "F", label: "Fri" },
  { code: "SA", short: "S", label: "Sat" },
] as const;

export function rruleToDraft(rrule: string | null | undefined, startDateKey: string): RepeatDraft {
  const defaultDow = WEEKDAY_TOKENS[fromDayKey(startDateKey).getDay()].code;
  const base: RepeatDraft = {
    preset: "none",
    freq: "WEEKLY",
    interval: 1,
    byDay: [defaultDow],
    endKind: "never",
    untilDate: addDaysKey(startDateKey, 90),
    count: 10,
    rawFallback: null,
  };
  if (!rrule || !rrule.trim()) return base;
  const parts = new Map<string, string>();
  for (const seg of rrule.trim().replace(/^RRULE:/i, "").split(";")) {
    const eq = seg.indexOf("=");
    if (eq > 0) parts.set(seg.slice(0, eq).toUpperCase(), seg.slice(eq + 1).toUpperCase());
  }
  const freq = parts.get("FREQ");
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY" && freq !== "YEARLY") {
    return { ...base, preset: "custom", rawFallback: rrule };
  }
  const interval = Math.max(1, Number(parts.get("INTERVAL") ?? 1) || 1);
  const byDayRaw = parts.get("BYDAY") ? parts.get("BYDAY")!.split(",").filter(Boolean) : [];
  const hasAdvanced = parts.has("BYMONTHDAY") || parts.has("BYMONTH") || parts.has("BYSETPOS") || byDayRaw.some((t) => /^[+-]?\d/.test(t));
  let endKind: RepeatEndKind = "never";
  let untilDate = base.untilDate;
  let count = base.count;
  if (parts.has("COUNT")) {
    endKind = "count";
    count = Math.max(1, Number(parts.get("COUNT")) || 10);
  } else if (parts.has("UNTIL")) {
    const u = parts.get("UNTIL")!;
    const utcMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(u);
    if (utcMatch) {
      endKind = "until";
      const ms = Date.UTC(
        Number(utcMatch[1]),
        Number(utcMatch[2]) - 1,
        Number(utcMatch[3]),
        Number(utcMatch[4]),
        Number(utcMatch[5]),
        Number(utcMatch[6]),
      );
      untilDate = dayKey(new Date(ms));
    } else if (/^\d{8}/.test(u)) {
      endKind = "until";
      untilDate = `${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}`;
    }
  }

  let preset: RepeatPreset = "custom";
  if (!hasAdvanced && interval === 1 && endKind === "never") {
    const sorted = [...byDayRaw].sort().join(",");
    if (freq === "DAILY" && !byDayRaw.length) preset = "daily";
    else if (freq === "WEEKLY" && sorted === "FR,MO,TH,TU,WE") preset = "weekdays";
    else if (freq === "WEEKLY" && (!byDayRaw.length || (byDayRaw.length === 1 && byDayRaw[0] === defaultDow))) preset = "weekly";
    else if (freq === "MONTHLY" && !byDayRaw.length) preset = "monthly";
    else if (freq === "YEARLY" && !byDayRaw.length) preset = "yearly";
  }

  return {
    preset,
    freq,
    interval,
    byDay: byDayRaw.length && !hasAdvanced ? byDayRaw : [defaultDow],
    endKind,
    untilDate,
    count,
    rawFallback: hasAdvanced ? rrule : null,
  };
}

export function draftToRRule(draft: RepeatDraft, allDay: boolean): string | null {
  if (draft.preset === "none") return null;
  if (draft.preset === "daily") return "FREQ=DAILY";
  if (draft.preset === "weekdays") return "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR";
  if (draft.preset === "weekly") return "FREQ=WEEKLY";
  if (draft.preset === "monthly") return "FREQ=MONTHLY";
  if (draft.preset === "yearly") return "FREQ=YEARLY";
  if (draft.rawFallback) return draft.rawFallback;

  const parts = [`FREQ=${draft.freq}`];
  const interval = Math.max(1, Math.min(999, Math.round(draft.interval || 1)));
  if (interval > 1) parts.push(`INTERVAL=${interval}`);
  if (draft.freq === "WEEKLY" && draft.byDay.length > 0) {
    parts.push(`BYDAY=${draft.byDay.join(",")}`);
  }
  if (draft.endKind === "count") {
    parts.push(`COUNT=${Math.max(1, Math.round(draft.count || 1))}`);
  } else if (draft.endKind === "until" && /^\d{4}-\d{2}-\d{2}$/.test(draft.untilDate)) {
    if (allDay) {
      parts.push(`UNTIL=${draft.untilDate.replace(/-/g, "")}`);
    } else {
      const [y, m, d] = draft.untilDate.split("-").map(Number);
      const endLocal = new Date(y, m - 1, d, 23, 59, 59);
      const utcStamp =
        `${String(endLocal.getUTCFullYear()).padStart(4, "0")}` +
        `${pad2(endLocal.getUTCMonth() + 1)}` +
        `${pad2(endLocal.getUTCDate())}T` +
        `${pad2(endLocal.getUTCHours())}` +
        `${pad2(endLocal.getUTCMinutes())}` +
        `${pad2(endLocal.getUTCSeconds())}Z`;
      parts.push(`UNTIL=${utcStamp}`);
    }
  }
  return parts.join(";");
}

/** Unchanged rule and start fields must be absent so scoped edits retain counts, skipped dates and overrides. */
export function calendarEditPatch(ev: CalendarOccurrence, input: CalendarEventInput): Partial<CalendarEventInput> {
  const patch: Partial<CalendarEventInput> = { ...input };
  for (const key of Object.keys(input) as (keyof CalendarEventInput)[]) {
    if (key !== "startAt" && key !== "endAt" && ev[key] === input[key]) delete patch[key];
  }
  if (ev.startAt === input.startAt && ev.endAt === input.endAt) {
    delete patch.startAt;
    delete patch.endAt;
  }
  // Some imported rules cannot be expressed exactly by the editor's controls.
  const originalDay = ev.allDay ? ev.startAt : dayKey(new Date(ev.startAt));
  if (ev.isOverride || input.rrule === draftToRRule(rruleToDraft(ev.rrule, originalDay), ev.allDay)) {
    delete patch.rrule;
  }
  return patch;
}

export function describeRRule(rrule: string | null | undefined, locale: string): string | null {
  if (!rrule) return null;
  const parts = new Map<string, string>();
  for (const seg of rrule.replace(/^RRULE:/i, "").split(";")) {
    const eq = seg.indexOf("=");
    if (eq > 0) parts.set(seg.slice(0, eq).toUpperCase(), seg.slice(eq + 1).toUpperCase());
  }
  const freq = parts.get("FREQ");
  const interval = Number(parts.get("INTERVAL") ?? 1) || 1;
  const byDay = parts.get("BYDAY")?.split(",").filter(Boolean) ?? [];
  const labelMap: Record<string, string> = { SU: "Sun", MO: "Mon", TU: "Tue", WE: "Wed", TH: "Thu", FR: "Fri", SA: "Sat" };

  let text = "";
  if (parts.has("BYSETPOS")) {
    const position = parts.get("BYSETPOS");
    const weekdays = [...byDay].sort().join(",") === "FR,MO,TH,TU,WE";
    if (freq !== "MONTHLY" || !weekdays || parts.has("BYMONTHDAY") || parts.has("BYMONTH") || (position !== "1" && position !== "-1")) return rrule;
    text = `${position === "1" ? "First" : "Last"} weekday of every ${interval === 1 ? "month" : `${interval} months`}`;
  } else if (freq === "DAILY") text = interval === 1 ? "Every day" : `Every ${interval} days`;
  else if (freq === "WEEKLY") {
    const sorted = [...byDay].sort().join(",");
    if (interval === 1 && sorted === "FR,MO,TH,TU,WE") text = "Every weekday";
    else {
      text = interval === 1 ? "Every week" : `Every ${interval} weeks`;
      if (byDay.length) text += ` on ${byDay.map((d) => labelMap[d] ?? d).join(", ")}`;
    }
  } else if (freq === "MONTHLY") {
    text = interval === 1 ? "Every month" : `Every ${interval} months`;
    if (byDay.length) text += ` (${byDay.join(", ")})`;
  } else if (freq === "YEARLY") {
    text = interval === 1 ? "Every year" : `Every ${interval} years`;
  } else {
    return rrule;
  }

  if (parts.has("COUNT")) text += `, ${parts.get("COUNT")} times`;
  else if (parts.has("UNTIL")) {
    const u = parts.get("UNTIL")!;
    const utcMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(u);
    if (utcMatch) {
      const d = new Date(
        Date.UTC(
          Number(utcMatch[1]),
          Number(utcMatch[2]) - 1,
          Number(utcMatch[3]),
          Number(utcMatch[4]),
          Number(utcMatch[5]),
          Number(utcMatch[6]),
        ),
      );
      text += `, until ${dateFormat(safeTag(locale), { month: "short", day: "numeric", year: "numeric" }).format(d)}`;
    } else if (/^\d{8}/.test(u)) {
      const d = fromDayKey(`${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}`);
      text += `, until ${dateFormat(safeTag(locale), { month: "short", day: "numeric", year: "numeric" }).format(d)}`;
    }
  }
  return text;
}
