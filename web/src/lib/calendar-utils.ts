// Local-day arithmetic for calendars: YYYY-MM-DD keys, weeks, month grids and the days an event covers.
import type { CalendarOccurrence } from "./api";

export const pad2 = (n: number) => String(n).padStart(2, "0");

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
