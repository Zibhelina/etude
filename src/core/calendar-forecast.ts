import { normalizeDayKey } from "./calendar-normalize.ts";
import { diffDays, localDayKey, parseDay } from "./calendar-time.ts";
import type { CalendarHost } from "./calendar-types.ts";
import { EtudeError } from "./errors.ts";
import { studyDayStart } from "./scheduler.ts";
import { deckParts, parse } from "./util.ts";

/**
 * Bulk-resolves whether `(deck, type)` is due by study day (i.e. not using an unrated drill
 * scheduler) in ONE single SQL query instead of calling `cardConfig` per unique `(deck, type)`.
 */
function buildDueByDayLookup(host: CalendarHost): ((deck: string, type: string) => boolean) | null {
  if (!host.dueByDay) return null;
  let metaRows: { k: string; a: string; b: string | null; c: string | null }[];
  try {
    metaRows = host.db.all<{ k: string; a: string; b: string | null; c: string | null }>(
      `SELECT 's' AS k, id AS a, def AS b, NULL AS c FROM schedulers
       UNION ALL
       SELECT 'd', d.name, d.config, p.config FROM decks d LEFT JOIN presets p ON p.id = d.preset_id
       UNION ALL
       SELECT 't', id, def, NULL FROM types`,
    );
  } catch {
    const byDay = new Map<string, boolean>();
    return (deck, type) => host.dueByDay!(deck, type, byDay);
  }

  const unrated = new Set<string>();
  const deckRows = new Map<string, { presetSched?: string; ownSched?: string }>();
  const typeSched = new Map<string, string>();
  for (const r of metaRows) {
    if (r.k === "s") {
      if (r.b && parse<{ ratings?: unknown }>(r.b, {}).ratings === false) unrated.add(r.a);
    } else if (r.k === "d") {
      const pCfg = r.c ? parse<{ scheduler?: unknown }>(r.c, {}) : undefined;
      const dCfg = r.b ? parse<{ scheduler?: unknown }>(r.b, {}) : undefined;
      deckRows.set(r.a, {
        ...(pCfg && pCfg.scheduler !== undefined ? { presetSched: typeof pCfg.scheduler === "string" ? pCfg.scheduler : "" } : {}),
        ...(dCfg && dCfg.scheduler !== undefined ? { ownSched: typeof dCfg.scheduler === "string" ? dCfg.scheduler : "" } : {}),
      });
    } else if (r.k === "t" && r.b) {
      const raw = parse<{ scheduler?: unknown }>(r.b, {});
      if (typeof raw.scheduler === "string" && raw.scheduler) typeSched.set(r.a, raw.scheduler);
    }
  }
  if (unrated.size === 0) return () => true;

  const deckSchedCache = new Map<string, string | null>();
  const deckSchedOf = (deck: string): string | null => {
    const hit = deckSchedCache.get(deck);
    if (hit !== undefined) return hit;
    const parts = deckParts(deck);
    let found: string | null = null;
    for (let i = 1; i <= parts.length; i++) {
      const info = deckRows.get(parts.slice(0, i).join("::"));
      if (!info) continue;
      if (info.presetSched !== undefined) found = info.presetSched;
      if (info.ownSched !== undefined) found = info.ownSched;
    }
    deckSchedCache.set(deck, found);
    return found;
  };

  const byDay = new Map<string, boolean>();
  return (deck, type) => {
    const key = `${deck}\0${type}`;
    const hit = byDay.get(key);
    if (hit !== undefined) return hit;
    const resolved = deckSchedOf(deck) ?? typeSched.get(type) ?? "fsrs";
    const ok = !unrated.has(resolved);
    byDay.set(key, ok);
    return ok;
  };
}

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
  if (rows.length === 0) return {};

  const isDueByDay = buildDueByDayLookup(host);
  const counts: Record<string, number> = {};
  for (const r of rows) {
    if (isDueByDay && !isDueByDay(r.deck, r.type)) continue;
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
