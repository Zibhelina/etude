// The Timeline's header labels. One far date can make the range span decades, so only labels near the viewport are built.
import type { TimelineZoom } from "../../../../src/core/database.ts";

const DAY = 86_400_000;
const at = (day: string) => Date.parse(day.slice(0, 10));
const plus = (day: string, n: number) => new Date(at(day) + n * DAY).toISOString().slice(0, 10);
const between = (a: string, b: string) => Math.round((at(b) - at(a)) / DAY);

/** The first day of the month or quarter holding `day`, moved by `n` of them. */
function periodStart(day: string, months: 1 | 3, n = 0) {
  const [year, month] = day.split("-").map(Number);
  const first = Math.floor((month - 1) / months) * months + n * months;
  const start = new Date(0);
  start.setUTCFullYear(year, first, 1);
  return start.toISOString().slice(0, 10);
}

export interface TimelineLabel {
  /** Days from the start of the range. */
  offset: number;
  day: string;
  days: number;
}

/**
 * The labels that touch days `from` to `to` of a range starting at `first`, with the widths in days skipped on each side.
 * Labels start and end exactly where they would if the whole range were built.
 */
export function timelineLabels(first: string, days: number, zoom: TimelineZoom, from: number, to: number) {
  const months = zoom === "5_years" ? 3 : zoom === "quarter" || zoom === "year" ? 1 : 0;
  const step = zoom === "month" ? 7 : zoom === "bi_week" ? 2 : 1;
  // Label boundaries fall on the range start and then on every step or period start.
  const boundary = (n: number) =>
    months ? Math.max(0, between(first, periodStart(plus(first, n), months))) : Math.floor(n / step) * step;
  const next = (n: number) =>
    months ? between(first, periodStart(plus(first, n), months, 1)) : n + step;
  const last = days - 1;
  const total = next(boundary(last));
  const labels: TimelineLabel[] = [];
  const end = Math.min(last, Math.ceil(to));
  const start = boundary(Math.max(0, Math.min(last, Math.floor(from))));
  let i = start;
  while (i <= end) {
    const until = next(i);
    labels.push({ offset: i, day: plus(first, i), days: until - i });
    i = until;
  }
  return { before: start, labels, after: Math.max(0, total - i) };
}
