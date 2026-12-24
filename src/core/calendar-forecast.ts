import { normalizeDayKey } from "./calendar-normalize.ts";
import { diffDays, localDayKey, parseDay } from "./calendar-time.ts";
import type { CalendarHost } from "./calendar-types.ts";
import { EtudeError } from "./errors.ts";
import { studyDayStart } from "./scheduler.ts";

export function reviewForecast(host: CalendarHost, startDay: string, endDay: string): Record<string, number> {
  const start = normalizeDayKey(startDay, "startDay");
  const end = normalizeDayKey(endDay, "endDay");
  if (end < start) throw new EtudeError("endDay must be on or after startDay", 400);
  const span = diffDays(start, end);
  if (span > 400) throw new EtudeError("forecast window cannot exceed 400 days", 400);

  const hour = Math.max(0, Math.min(23, Math.floor(host.getDayStartHour())));
  const studyDayOf = (d: Date) => localDayKey(studyDayStart(d, hour));

  const now = host.getNow();
  const todayKey = studyDayOf(now);
  // Overdue cards roll onto todayKey, so a window ending strictly before todayKey can never contain any card.
  if (end < todayKey) return {};

  // Bound SQL scan on cards_due(state, due) with a 1-day margin on each side for DST / timezone shifts.
  const endP = parseDay(end);
  const upperIso = new Date(endP.year, endP.month - 1, endP.day + 2, hour, 0, 0).toISOString();
  const startP = parseDay(start);
  const lowerIso = start > todayKey ? new Date(startP.year, startP.month - 1, startP.day - 1, hour).toISOString() : null;
  const rows = host.db.all<{ due: string; deck: string; type: string }>(
    `SELECT c.due, d.name AS deck, i.type
       FROM cards c
       JOIN items i ON i.id = c.item_id
       JOIN decks d ON d.id = i.deck_id
       WHERE i.archived = 0 AND d.archived = 0 AND c.suspended = 0 AND c.state IN (1, 2, 3)
         AND c.due < ?${lowerIso ? " AND c.due >= ?" : ""}`,
    upperIso,
    ...(lowerIso ? [lowerIso] : []),
  );

  const counts: Record<string, number> = {};
  const byDay = new Map<string, boolean>();
  for (const r of rows) {
    if (host.dueByDay?.(r.deck, r.type, byDay) === false) continue;
    const ms = Date.parse(r.due);
    if (!Number.isFinite(ms)) continue;
    let day = studyDayOf(new Date(ms));
    if (day < todayKey) day = todayKey;
    if (day >= start && day <= end) {
      counts[day] = (counts[day] ?? 0) + 1;
    }
  }
  return counts;
}
