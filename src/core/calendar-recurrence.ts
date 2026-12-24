import type { CalendarEvent, CalendarEventPatch } from "./calendar-types.ts";
import { EtudeError } from "./errors.ts";
import {
  addDays,
  dayOfWeek,
  daysInMonth,
  diffDays,
  formatDay,
  isValidDay,
  localDayKey,
  localDayStartMs,
  parseDay,
  utcToWallClock,
  wallClockToUtc,
} from "./calendar-time.ts";

export type RRuleFreq = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
export interface ByDayRule {
  ord: number | null;
  dow: number; // 0=SU .. 6=SA
}

export interface ParsedRRule {
  freq: RRuleFreq;
  interval: number;
  count: number | null;
  until: string | null; // YYYYMMDD or YYYYMMDDTHHMMSS with optional UTC suffix
  byDay: ByDayRule[] | null;
  byMonthDay: number[] | null;
  byMonth: number[] | null;
  bySetPos: number[] | null;
  wkst: number; // 0=SU .. 6=SA (default 1=MO)
}

const DOW_NAMES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
const DOW_MAP: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const RRULE_PARTS = new Set(["FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "BYMONTHDAY", "BYMONTH", "BYSETPOS", "WKST"]);
const DEFAULT_MAX_OCCURRENCES = 2000;
const MAX_OCCURRENCES = 10_000;
const LAST_CALENDAR_DAY = "9999-12-31";
const MAX_ITERATIONS = 50_000;

export function parseIsoTimestamp(s: string): number {
  // Date.parse rolls some impossible dates into the next month. Validate before applying any UTC offset.
  return isValidDay(s.slice(0, 10)) ? Date.parse(s) : NaN;
}

/** Keep the offset in calendar days and use the new wall clock, even across a DST boundary. */
export function shiftedOccurrence(key: string, from: string, to: string, oldZone: string, newZone: string): string {
  if (from === to && oldZone === newZone) return key;
  if (key === from) return to;
  const day = (stamp: string, zone: string) => {
    if (isValidDay(stamp)) return stamp;
    const w = utcToWallClock(Date.parse(stamp), zone);
    return formatDay(w.year, w.month, w.day);
  };
  const offset = diffDays(day(from, oldZone), day(key, oldZone));
  const next = addDays(day(to, newZone), offset);
  if (isValidDay(to)) return next;
  const wall = utcToWallClock(Date.parse(to), newZone);
  return new Date(wallClockToUtc({ ...wall, ...parseDay(next) }, newZone) + new Date(to).getUTCMilliseconds()).toISOString();
}

/** Parses and validates an RFC 5545 RRULE string (with or without leading `RRULE:`). */
export function parseRRule(raw: string): ParsedRRule {
  const cleaned = raw.trim().replace(/^RRULE:/i, "");
  if (!cleaned) throw new EtudeError("rrule cannot be empty", 400);
  const parts = new Map<string, string>();
  for (const segment of cleaned.split(";")) {
    const seg = segment.trim();
    if (!seg) continue;
    const eq = seg.indexOf("=");
    if (eq <= 0) throw new EtudeError(`invalid rrule clause: "${seg}"`, 400);
    const k = seg.slice(0, eq).trim().toUpperCase();
    const v = seg.slice(eq + 1).trim().toUpperCase();
    if (!RRULE_PARTS.has(k)) throw new EtudeError(`unsupported rrule clause: ${k}`, 400);
    if (parts.has(k)) throw new EtudeError(`duplicate rrule clause: ${k}`, 400);
    if (!v) throw new EtudeError(`empty rrule value for ${k}`, 400);
    parts.set(k, v);
  }
  const freq = parts.get("FREQ");
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY" && freq !== "YEARLY") {
    throw new EtudeError(`rrule FREQ must be DAILY, WEEKLY, MONTHLY, or YEARLY`, 400);
  }
  let interval = 1;
  if (parts.has("INTERVAL")) {
    const n = Number(parts.get("INTERVAL"));
    if (!Number.isInteger(n) || n < 1 || n > 1000) throw new EtudeError("rrule INTERVAL must be an integer 1..1000", 400);
    interval = n;
  }
  let count: number | null = null;
  if (parts.has("COUNT")) {
    const n = Number(parts.get("COUNT"));
    if (!Number.isInteger(n) || n < 1 || n > 100_000) throw new EtudeError("rrule COUNT must be a positive integer", 400);
    count = n;
  }
  let until: string | null = null;
  if (parts.has("UNTIL")) {
    if (count !== null) throw new EtudeError("rrule cannot combine COUNT and UNTIL", 400);
    const u = parts.get("UNTIL")!;
    if (/^\d{8}$/.test(u)) {
      const day = `${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}`;
      if (!isValidDay(day)) throw new EtudeError(`invalid rrule UNTIL date: "${u}"`, 400);
      until = u;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(u)) {
      if (!isValidDay(u)) throw new EtudeError(`invalid rrule UNTIL date: "${u}"`, 400);
      until = u.replace(/-/g, "");
    } else if (/^\d{8}T\d{6}Z?$/.test(u)) {
      if (!isValidDay(`${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}`) ||
          Number(u.slice(9, 11)) > 23 || Number(u.slice(11, 13)) > 59 || Number(u.slice(13, 15)) > 59) {
        throw new EtudeError(`invalid rrule UNTIL value: "${u}"`, 400);
      }
      until = u;
    } else {
      const ms = parseIsoTimestamp(u);
      if (!Number.isFinite(ms)) throw new EtudeError(`invalid rrule UNTIL value: "${u}"`, 400);
      until = new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");
    }
  }
  let byDay: ByDayRule[] | null = null;
  if (parts.has("BYDAY")) {
    const list: ByDayRule[] = [];
    for (const tok of parts.get("BYDAY")!.split(",")) {
      const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(tok.trim());
      if (!m) throw new EtudeError(`invalid rrule BYDAY token: "${tok}"`, 400);
      const ord = m[1] !== undefined ? Number(m[1]) : null;
      if (ord !== null && freq !== "MONTHLY" && freq !== "YEARLY") throw new EtudeError("rrule BYDAY ordinals require MONTHLY or YEARLY", 400);
      if (ord !== null && (ord === 0 || ord < -53 || ord > 53)) throw new EtudeError(`invalid rrule BYDAY ordinal: "${tok}"`, 400);
      list.push({ ord, dow: DOW_MAP[m[2]] });
    }
    if (!list.length) throw new EtudeError("rrule BYDAY cannot be empty", 400);
    byDay = list;
  }
  let byMonthDay: number[] | null = null;
  if (parts.has("BYMONTHDAY")) {
    const list: number[] = [];
    for (const tok of parts.get("BYMONTHDAY")!.split(",")) {
      const n = Number(tok.trim());
      if (!Number.isInteger(n) || n === 0 || n < -31 || n > 31) throw new EtudeError(`invalid rrule BYMONTHDAY value: "${tok}"`, 400);
      list.push(n);
    }
    byMonthDay = [...new Set(list)];
  }
  let byMonth: number[] | null = null;
  if (parts.has("BYMONTH")) {
    const list: number[] = [];
    for (const tok of parts.get("BYMONTH")!.split(",")) {
      const n = Number(tok.trim());
      if (!Number.isInteger(n) || n < 1 || n > 12) throw new EtudeError(`invalid rrule BYMONTH value: "${tok}"`, 400);
      list.push(n);
    }
    byMonth = [...new Set(list)].sort((a, b) => a - b);
  }
  let bySetPos: number[] | null = null;
  if (parts.has("BYSETPOS")) {
    if (!byDay && !byMonthDay && !byMonth) throw new EtudeError("rrule BYSETPOS requires another BY clause", 400);
    const positions = parts.get("BYSETPOS")!.split(",").map((tok) => {
      const n = Number(tok);
      if (!/^[+-]?\d+$/.test(tok.trim()) || n === 0 || Math.abs(n) > 366) {
        throw new EtudeError(`invalid rrule BYSETPOS value: "${tok}"`, 400);
      }
      return n;
    });
    bySetPos = [...new Set(positions)];
  }
  let wkst = 1; // MO
  if (parts.has("WKST")) {
    const w = parts.get("WKST")!;
    if (!(w in DOW_MAP)) throw new EtudeError(`invalid rrule WKST: "${w}"`, 400);
    wkst = DOW_MAP[w];
  }
  return { freq, interval, count, until, byDay, byMonthDay, byMonth, bySetPos, wkst };
}

/** Serializes a parsed RRULE back into canonical RFC 5545 form. */
export function serializeRRule(r: ParsedRRule): string {
  const parts = [`FREQ=${r.freq}`];
  if (r.interval > 1) parts.push(`INTERVAL=${r.interval}`);
  if (r.byMonth?.length) parts.push(`BYMONTH=${r.byMonth.join(",")}`);
  if (r.byMonthDay?.length) parts.push(`BYMONTHDAY=${r.byMonthDay.join(",")}`);
  if (r.byDay?.length) parts.push(`BYDAY=${r.byDay.map((b) => `${b.ord ?? ""}${DOW_NAMES[b.dow]}`).join(",")}`);
  if (r.bySetPos?.length) parts.push(`BYSETPOS=${r.bySetPos.join(",")}`);
  if (r.count !== null) parts.push(`COUNT=${r.count}`);
  else if (r.until) parts.push(`UNTIL=${r.until}`);
  if (r.wkst !== 1) parts.push(`WKST=${DOW_NAMES[r.wkst]}`);
  return parts.join(";");
}

export function normalizeRRule(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  return serializeRRule(parseRRule(s));
}

function untilLimit(until: string | null, timezone: string): { day: string | null; ms: number | null } {
  if (!until) return { day: null, ms: null };
  if (/^\d{8}$/.test(until)) {
    const day = `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`;
    return { day, ms: null };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/.exec(until);
  if (!m) return { day: null, ms: null };
  const [, year, month, day, hour, minute, second] = m.map(Number);
  const ms = until.endsWith("Z") ? Date.UTC(year, month - 1, day, hour, minute, second)
    : wallClockToUtc({ year, month, day, hour, minute, second }, timezone);
  return { day: `${m[1]}-${m[2]}-${m[3]}`, ms };
}

function monthDayCandidates(year: number, month: number, rule: ParsedRRule, defaultDay: number): number[] {
  const dim = daysInMonth(year, month);
  let days: number[] | null = null;

  if (rule.byMonthDay) {
    const set = new Set<number>();
    for (const d of rule.byMonthDay) {
      const actual = d > 0 ? d : dim + 1 + d;
      if (actual >= 1 && actual <= dim) set.add(actual);
    }
    days = [...set].sort((a, b) => a - b);
  }

  if (rule.byDay) {
    const byDaySet = new Set<number>();
    for (const b of rule.byDay) {
      const matches: number[] = [];
      for (let d = 1; d <= dim; d++) {
        if (dayOfWeek(year, month, d) === b.dow) matches.push(d);
      }
      if (b.ord === null) {
        for (const d of matches) byDaySet.add(d);
      } else if (b.ord > 0) {
        const hit = matches[b.ord - 1];
        if (hit !== undefined) byDaySet.add(hit);
      } else {
        const hit = matches[matches.length + b.ord];
        if (hit !== undefined) byDaySet.add(hit);
      }
    }
    days = days ? days.filter((d) => byDaySet.has(d)) : [...byDaySet].sort((a, b) => a - b);
  }

  if (!days) {
    days = defaultDay <= dim ? [defaultDay] : [];
  }
  return days;
}

function yearByDayCandidates(year: number, byDay: ByDayRule[]): string[] {
  const out = new Set<string>();
  const isLeap = daysInMonth(year, 2) === 29;
  const totalDays = isLeap ? 366 : 365;
  const byDow: string[][] = [[], [], [], [], [], [], []];
  for (let i = 0; i < totalDays; i++) {
    const dt = new Date(Date.UTC(year, 0, 1 + i));
    const key = formatDay(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    byDow[dt.getUTCDay()].push(key);
  }
  for (const b of byDay) {
    const matches = byDow[b.dow];
    if (b.ord === null) {
      for (const k of matches) out.add(k);
    } else if (b.ord > 0) {
      const hit = matches[b.ord - 1];
      if (hit) out.add(hit);
    } else {
      const hit = matches[matches.length + b.ord];
      if (hit) out.add(hit);
    }
  }
  return [...out].sort();
}

export interface ExpandedRangeBounds {
  rangeStartMs: number;
  rangeEndMs: number;
  startDay: string;
  endDay: string;
}

/** Normalizes query `[start, end)` bounds whether given as `YYYY-MM-DD` or ISO-8601 timestamps. */
export function resolveQueryRange(start: string, end: string): ExpandedRangeBounds {
  const s = String(start ?? "").trim();
  const e = String(end ?? "").trim();
  if (!s || !e) throw new EtudeError("start and end query parameters are required", 400);

  const startIsDay = /^\d{4}-\d{2}-\d{2}$/.test(s);
  const endIsDay = /^\d{4}-\d{2}-\d{2}$/.test(e);
  if (startIsDay && !isValidDay(s)) throw new EtudeError(`invalid start date: "${s}"`, 400);
  if (endIsDay && !isValidDay(e)) throw new EtudeError(`invalid end date: "${e}"`, 400);

  const rangeStartMs = startIsDay ? localDayStartMs(s) : parseIsoTimestamp(s);
  if (!Number.isFinite(rangeStartMs)) throw new EtudeError(`invalid start timestamp: "${s}"`, 400);

  let startDay: string;
  let endDay: string;
  let rangeEndMs: number;

  if (startIsDay && endIsDay) {
    if (e < s) throw new EtudeError("end must be on or after start", 400);
    startDay = s;
    endDay = e === s ? addDays(e, 1) : e;
    rangeEndMs = localDayStartMs(endDay);
  } else if (endIsDay) {
    startDay = localDayKey(new Date(rangeStartMs));
    endDay = e;
    rangeEndMs = localDayStartMs(e);
    if (rangeEndMs < rangeStartMs) throw new EtudeError("end must be on or after start", 400);
  } else {
    rangeEndMs = parseIsoTimestamp(e);
    if (!Number.isFinite(rangeEndMs)) throw new EtudeError(`invalid end timestamp: "${e}"`, 400);
    if (rangeEndMs < rangeStartMs) throw new EtudeError("end must be on or after start", 400);
    startDay = startIsDay ? s : localDayKey(new Date(rangeStartMs));
    const endDate = new Date(rangeEndMs);
    const midnight = endDate.getHours() === 0 && endDate.getMinutes() === 0 && endDate.getSeconds() === 0 && endDate.getMilliseconds() === 0;
    endDay = midnight && rangeEndMs > rangeStartMs ? localDayKey(endDate) : addDays(localDayKey(endDate), 1);
  }
  return { rangeStartMs, rangeEndMs, startDay, endDay };
}

export interface ExpandedSlot {
  occurrenceKey: string;
  startAt: string;
  endAt: string;
}

/**
 * The last slot of each COUNT rule, so a view far from the start needn't count its way there. Null when the rule
 * outruns the expansion limits and only a full scan is right. A slot depends on nothing but these four values.
 */
const lastSlots = new Map<string, string | null>();
const MAX_LAST_SLOTS = 2000;

function lastSlotOf(event: Pick<CalendarEvent, "startAt" | "endAt" | "allDay" | "timezone" | "rrule">, count: number): string | null {
  // An empty zone is this computer's own, which can change while the app runs.
  const zone = event.allDay ? "day" : event.timezone || `local:${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
  const key = `${event.startAt}|${zone}|${event.rrule}`;
  let last = lastSlots.get(key);
  if (last === undefined) {
    last = null;
    // A shorter event has the same slots, and a length of its own would only cost more to work out.
    const slots = count > MAX_OCCURRENCES ? [] : expandRRule(
      { ...event, endAt: event.allDay ? addDays(event.startAt, 1) : event.startAt, exdates: [] },
      event.startAt, LAST_CALENDAR_DAY, { maxOccurrences: count, skipExdates: true, includeBeforeRangeForCount: true },
    );
    if (slots.length === count) last = slots[slots.length - 1].occurrenceKey;
  } else lastSlots.delete(key);
  lastSlots.set(key, last);
  if (lastSlots.size > MAX_LAST_SLOTS) lastSlots.delete(lastSlots.keys().next().value!);
  return last;
}

/**
 * Pure RFC 5545 recurrence expander. Preserves wall-clock times across DST transitions when
 * `event.timezone` is an IANA zone (or in host local time when `event.timezone` is empty).
 * Bounded by `maxOccurrences` and `MAX_ITERATIONS` so malformed rules never infinite-loop.
 */
export function expandRRule(
  event: Pick<CalendarEvent, "startAt" | "endAt" | "allDay" | "timezone" | "rrule" | "exdates">,
  rangeStart: string,
  rangeEnd: string,
  opts: { maxOccurrences?: number; skipExdates?: boolean; includeBeforeRangeForCount?: boolean } = {},
): ExpandedSlot[] {
  const bounds = resolveQueryRange(rangeStart, rangeEnd);
  const maxOcc = Math.max(1, Math.min(MAX_OCCURRENCES, opts.maxOccurrences ?? DEFAULT_MAX_OCCURRENCES));
  const exSet = opts.skipExdates ? new Set<string>() : new Set(event.exdates);

  if (!event.rrule) {
    if (event.allDay) {
      if (event.endAt > bounds.startDay && event.startAt < bounds.endDay && !exSet.has(event.startAt)) {
        return [{ occurrenceKey: event.startAt, startAt: event.startAt, endAt: event.endAt }];
      }
      return [];
    }
    const sMs = Date.parse(event.startAt);
    const eMs = Date.parse(event.endAt);
    const overlaps = eMs === sMs ? sMs >= bounds.rangeStartMs && sMs < bounds.rangeEndMs : eMs > bounds.rangeStartMs && sMs < bounds.rangeEndMs;
    if (overlaps && !exSet.has(event.startAt)) {
      return [{ occurrenceKey: event.startAt, startAt: event.startAt, endAt: event.endAt }];
    }
    return [];
  }

  let rule: ParsedRRule;
  try {
    rule = parseRRule(event.rrule);
  } catch {
    return [];
  }

  let until = untilLimit(rule.until, event.timezone);
  // Bounded by its last slot, a COUNT rule can start near the range like any other.
  const last = rule.count !== null && !opts.includeBeforeRangeForCount ? lastSlotOf(event, rule.count) : null;
  if (last !== null) {
    rule.count = null;
    until = event.allDay ? { day: last, ms: null } : { day: last.slice(0, 10), ms: Date.parse(last) };
  }
  const out: ExpandedSlot[] = [];
  let generatedCount = 0;
  let iterations = 0;

  const durationDays = event.allDay ? Math.max(1, diffDays(event.startAt, event.endAt)) : 0;
  const masterStartMs = event.allDay ? 0 : Date.parse(event.startAt);
  const masterEndMs = event.allDay ? 0 : Date.parse(event.endAt);
  const durationMs = event.allDay ? 0 : Math.max(0, masterEndMs - masterStartMs);
  const masterStartSubSecMs = event.allDay ? 0 : ((masterStartMs % 1000) + 1000) % 1000;
  const tz = event.allDay ? "" : event.timezone;

  const startWall = event.allDay
    ? { ...parseDay(event.startAt), hour: 0, minute: 0, second: 0 }
    : utcToWallClock(masterStartMs, tz);
  const masterStartDay = formatDay(startWall.year, startWall.month, startWall.day);

  // Wall-clock date cushion so timezone differences never clip occurrences right on query boundaries.
  const scanStartDay = event.allDay
    ? addDays(bounds.startDay, -durationDays)
    : (() => {
        const w = utcToWallClock(bounds.rangeStartMs - durationMs - 86_400_000, tz);
        return formatDay(w.year, w.month, w.day);
      })();
  const scanEndDay = event.allDay || bounds.endDay === LAST_CALENDAR_DAY
    ? bounds.endDay
    : (() => {
        const w = utcToWallClock(bounds.rangeEndMs + 86_400_000, tz);
        return formatDay(w.year, w.month, w.day);
      })();

  // Convert UTC UNTIL timestamp to wall-clock day in the event's timezone so day-key guards
  // never cut off timed occurrences ahead of UTC; considerDay() enforces the exact occStartMs <= until.ms bound.
  const untilWallDay =
    !event.allDay && until.ms !== null
      ? (() => {
          const w = utcToWallClock(until.ms, tz);
          const wall = formatDay(w.year, w.month, w.day);
          return tz ? wall : addDays(wall, 1);
        })()
      : until.day;

  if (untilWallDay && untilWallDay < masterStartDay) return [];
  if (masterStartDay > scanEndDay) return [];

  const timedStart = (dayKey: string): number | null => {
    // The original instant can be the second occurrence of a repeated local time.
    if (dayKey === masterStartDay) return masterStartMs;
    const p = parseDay(dayKey);
    const ms = wallClockToUtc({ ...startWall, ...p }, tz) + masterStartSubSecMs;
    // A spring-forward gap contributes neither a position nor an occurrence.
    const wall = utcToWallClock(ms, tz);
    return wall.day === p.day && wall.hour === startWall.hour && wall.minute === startWall.minute ? ms : null;
  };

  /** Returns `false` when iteration should stop completely (COUNT, UNTIL, range end, or maxOcc reached). */
  const considerDay = (dayKey: string): boolean => {
    if (dayKey < masterStartDay) return true;
    if (until.ms === null && until.day && dayKey > until.day) return false;
    if (event.allDay) {
      if (until.day && dayKey > until.day) return false;
      if (dayKey >= bounds.endDay) return false;
      generatedCount++;
      const endKey = addDays(dayKey, durationDays);
      if (endKey > bounds.startDay && dayKey < bounds.endDay && !exSet.has(dayKey)) {
        out.push({ occurrenceKey: dayKey, startAt: dayKey, endAt: endKey });
        if (out.length >= maxOcc) return false;
      }
      if (rule.count !== null && generatedCount >= rule.count) return false;
      return true;
    }

    const occStartMs = timedStart(dayKey);
    if (occStartMs === null || occStartMs < masterStartMs) return true;
    if (until.ms !== null && occStartMs > until.ms) return false;
    if (occStartMs >= bounds.rangeEndMs && dayKey > scanEndDay) return false;
    generatedCount++;
    const occEndMs = occStartMs + durationMs;
    const occKey = new Date(occStartMs).toISOString();
    const overlaps =
      durationMs === 0
        ? occStartMs >= bounds.rangeStartMs && occStartMs < bounds.rangeEndMs
        : occEndMs > bounds.rangeStartMs && occStartMs < bounds.rangeEndMs;
    if (overlaps && !exSet.has(occKey)) {
      out.push({ occurrenceKey: occKey, startAt: occKey, endAt: new Date(occEndMs).toISOString() });
      if (out.length >= maxOcc) return false;
    }
    if (rule.count !== null && generatedCount >= rule.count) return false;
    return true;
  };

  // Positions refer to the full frequency period, before clipping to DTSTART, UNTIL or the query.
  const positions = rule.bySetPos && new Set(rule.bySetPos);
  const considerPeriod = (days: string[]) => {
    if (positions) {
      if (!event.allDay) days = days.filter((day) => timedStart(day) !== null);
      days = days.filter((_, i) => positions.has(i + 1) || positions.has(i - days.length));
    }
    return days.every((day) => day <= scanEndDay && considerDay(day));
  };
  const canFastForward = rule.count === null && !opts.includeBeforeRangeForCount;

  if (rule.freq === "DAILY") {
    if (positions && !positions.has(1) && !positions.has(-1)) return [];
    let step = 0;
    if (canFastForward && scanStartDay > masterStartDay) {
      const gap = diffDays(masterStartDay, scanStartDay);
      step = Math.max(0, Math.floor(gap / rule.interval) - 1);
    }
    const byMonthSet = rule.byMonth ? new Set(rule.byMonth) : null;
    const byDowSet = rule.byDay ? new Set(rule.byDay.map((b) => b.dow)) : null;
    while (iterations++ < MAX_ITERATIONS) {
      const dayKey = addDays(masterStartDay, step * rule.interval);
      step++;
      if (dayKey.length > 10 || dayKey > scanEndDay) break;
      if (untilWallDay && dayKey > untilWallDay) break;
      const p = parseDay(dayKey);
      if (byMonthSet && !byMonthSet.has(p.month)) continue;
      if (byDowSet && !byDowSet.has(dayOfWeek(p.year, p.month, p.day))) continue;
      if (rule.byMonthDay) {
        const dim = daysInMonth(p.year, p.month);
        if (!rule.byMonthDay.some((d) => (d > 0 ? d : dim + 1 + d) === p.day)) continue;
      }
      if (!considerDay(dayKey)) break;
    }
  } else if (rule.freq === "WEEKLY") {
    const startDow = dayOfWeek(startWall.year, startWall.month, startWall.day);
    const offsetFromWkst = (startDow - rule.wkst + 7) % 7;
    const firstWeekStart = addDays(masterStartDay, -offsetFromWkst);
    const targetDows = (rule.byDay ? [...new Set(rule.byDay.map((b) => b.dow))] : [startDow]).sort(
      (a, b) => ((a - rule.wkst + 7) % 7) - ((b - rule.wkst + 7) % 7),
    );
    const byMonthSet = rule.byMonth ? new Set(rule.byMonth) : null;

    let weekIdx = 0;
    if (canFastForward && scanStartDay > firstWeekStart) {
      const weeksGap = Math.floor(diffDays(firstWeekStart, scanStartDay) / 7);
      weekIdx = Math.max(0, Math.floor(weeksGap / rule.interval) - 1);
    }
    while (iterations++ < MAX_ITERATIONS) {
      const weekStart = addDays(firstWeekStart, weekIdx * rule.interval * 7);
      weekIdx++;
      if (weekStart.length > 10 || weekStart > scanEndDay) break;
      if (untilWallDay && weekStart > untilWallDay) break;
      const days: string[] = [];
      for (const dow of targetDows) {
        const dayKey = addDays(weekStart, (dow - rule.wkst + 7) % 7);
        if (dayKey.length > 10) break;
        const p = parseDay(dayKey);
        if (byMonthSet && !byMonthSet.has(p.month)) continue;
        if (rule.byMonthDay) {
          const dim = daysInMonth(p.year, p.month);
          if (!rule.byMonthDay.some((d) => (d > 0 ? d : dim + 1 + d) === p.day)) continue;
        }
        days.push(dayKey);
      }
      if (!considerPeriod(days)) break;
    }
  } else if (rule.freq === "MONTHLY") {
    const byMonthSet = rule.byMonth ? new Set(rule.byMonth) : null;
    const startTotalMonths = startWall.year * 12 + (startWall.month - 1);
    let mIdx = 0;
    if (canFastForward && scanStartDay > masterStartDay) {
      const sp = parseDay(scanStartDay);
      const scanTotalMonths = sp.year * 12 + (sp.month - 1);
      mIdx = Math.max(0, Math.floor((scanTotalMonths - startTotalMonths) / rule.interval) - 1);
    }
    while (iterations++ < MAX_ITERATIONS) {
      const total = startTotalMonths + mIdx * rule.interval;
      mIdx++;
      const year = Math.floor(total / 12);
      const month = (total % 12) + 1;
      const monthFirst = formatDay(year, month, 1);
      if (year > 9999 || monthFirst > scanEndDay) break;
      if (untilWallDay && monthFirst > untilWallDay) break;
      if (byMonthSet && !byMonthSet.has(month)) continue;
      const days = monthDayCandidates(year, month, rule, startWall.day).map((d) => formatDay(year, month, d));
      if (!considerPeriod(days)) break;
    }
  } else {
    // YEARLY
    let yIdx = 0;
    if (canFastForward && scanStartDay > masterStartDay) {
      const sp = parseDay(scanStartDay);
      yIdx = Math.max(0, Math.floor((sp.year - startWall.year) / rule.interval) - 1);
    }
    while (iterations++ < MAX_ITERATIONS) {
      const year = startWall.year + yIdx * rule.interval;
      yIdx++;
      const yearFirst = formatDay(year, 1, 1);
      if (year > 9999 || yearFirst > scanEndDay) break;
      if (untilWallDay && yearFirst > untilWallDay) break;

      const days: string[] = [];
      if (!rule.byMonth && rule.byDay) {
        for (const dayKey of yearByDayCandidates(year, rule.byDay)) {
          if (rule.byMonthDay) {
            const p = parseDay(dayKey);
            const dim = daysInMonth(year, p.month);
            if (!rule.byMonthDay.some((d) => (d > 0 ? d : dim + 1 + d) === p.day)) continue;
          }
          days.push(dayKey);
        }
      } else {
        const months = rule.byMonth ?? (rule.byMonthDay ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [startWall.month]);
        for (const month of months) {
          for (const d of monthDayCandidates(year, month, rule, startWall.day)) days.push(formatDay(year, month, d));
        }
      }
      if (!considerPeriod(days)) break;
    }
  }

  return out;
}

/** Counts how many rule-generated occurrences strictly precede `beforeKey` (for splitting `COUNT` rules). */
function countOccurrencesBefore(event: CalendarEvent, beforeKey: string): number {
  if (!event.rrule) return 0;
  const rule = parseRRule(event.rrule);
  if (rule.count === null) return 0;
  const slots = expandRRule(event, event.startAt, beforeKey, {
    maxOccurrences: Math.min(rule.count, MAX_OCCURRENCES),
    skipExdates: true,
    includeBeforeRangeForCount: true,
  });
  return slots.filter((s) => s.occurrenceKey < beforeKey).length;
}

/** Sets `UNTIL` right before `occurrenceKey` and drops `COUNT` (RFC 5545 forbids both together). */
function truncateRRuleBefore(rrule: string, occurrenceKey: string, allDay: boolean): string {
  const rule = parseRRule(rrule);
  rule.count = null;
  if (allDay) {
    rule.until = addDays(occurrenceKey, -1).replace(/-/g, "");
  } else {
    const prevMs = Date.parse(occurrenceKey) - 1000;
    rule.until = new Date(prevMs).toISOString().replace(/[-:]|\.\d{3}/g, "");
  }
  return serializeRRule(rule);
}

export function precedingSeries(target: CalendarEvent, occKey: string) {
  const truncated = truncateRRuleBefore(target.rrule!, occKey, target.allDay);
  const keptExdates = target.exdates.filter((x) => (target.allDay ? x < occKey : Date.parse(x) < Date.parse(occKey)));
  return { truncated, keptExdates };
}

/**
 * Shifts an RRULE's `UNTIL` bound by the same wall-clock delta as a moved recurring series
 * (or clears `UNTIL` if shifting would still leave it before `toStart` or out of range) so
 * moving a bounded recurring event never causes it to vanish.
 */
export function shiftRRuleUntil(
  rrule: string,
  fromStart: string,
  toStart: string,
  oldAllDay: boolean,
  newAllDay: boolean,
  oldZone: string,
  newZone: string,
): string {
  const rule = parseRRule(rrule);
  if (!rule.until) return rrule;

  const dayOf = (stamp: string, allDay: boolean, zone: string): string => {
    if (allDay || isValidDay(stamp)) return stamp.slice(0, 10);
    const w = utcToWallClock(Date.parse(stamp), zone);
    return formatDay(w.year, w.month, w.day);
  };

  const fromDay = dayOf(fromStart, oldAllDay, oldZone);
  const toDay = dayOf(toStart, newAllDay, newZone);

  if (newAllDay || /^\d{8}$/.test(rule.until)) {
    const lim = untilLimit(rule.until, oldZone);
    const untilDay = lim.ms !== null
      ? (() => {
          const w = utcToWallClock(lim.ms, oldZone);
          return formatDay(w.year, w.month, w.day);
        })()
      : lim.day;
    if (!untilDay) return rrule;
    const shifted = addDays(untilDay, diffDays(fromDay, toDay));
    rule.until = shifted.length === 10 && isValidDay(shifted) && shifted >= toDay
      ? shifted.replace(/-/g, "")
      : null;
    return serializeRRule(rule);
  }

  const lim = untilLimit(rule.until, oldZone);
  if (lim.ms === null) return rrule;
  const isUtc = rule.until.endsWith("Z");
  const dayDelta = diffDays(fromDay, toDay);
  let timeDeltaSec = 0;
  if (!oldAllDay) {
    const fw = utcToWallClock(Date.parse(fromStart), oldZone);
    const tw = utcToWallClock(Date.parse(toStart), newZone);
    timeDeltaSec = (tw.hour * 3600 + tw.minute * 60 + tw.second) - (fw.hour * 3600 + fw.minute * 60 + fw.second);
  }
  const uw = utcToWallClock(lim.ms, oldZone);
  const sw = new Date(Date.UTC(uw.year, uw.month - 1, uw.day + dayDelta, uw.hour, uw.minute, uw.second + timeDeltaSec));
  const nextWall = {
    year: sw.getUTCFullYear(),
    month: sw.getUTCMonth() + 1,
    day: sw.getUTCDate(),
    hour: sw.getUTCHours(),
    minute: sw.getUTCMinutes(),
    second: sw.getUTCSeconds(),
  };
  const nextUntilMs = wallClockToUtc(nextWall, newZone);
  const toMs = Date.parse(toStart);
  if (!Number.isFinite(nextUntilMs) || nextWall.year < 1 || nextWall.year > 9999 || nextUntilMs < toMs) {
    rule.until = null;
  } else if (isUtc) {
    rule.until = new Date(nextUntilMs).toISOString().replace(/[-:]|\.\d{3}/g, "");
  } else {
    const p2 = (n: number) => String(n).padStart(2, "0");
    rule.until = `${String(nextWall.year).padStart(4, "0")}${p2(nextWall.month)}${p2(nextWall.day)}T${p2(nextWall.hour)}${p2(nextWall.minute)}${p2(nextWall.second)}`;
  }
  return serializeRRule(rule);
}

export function followingRule(
  target: CalendarEvent,
  occKey: string,
  patch: CalendarEventPatch,
  nextStart?: string,
  nextAllDay?: boolean,
  nextZone?: string,
) {
  if (patch.rrule !== undefined) return normalizeRRule(patch.rrule);
  if (!target.rrule) return null;
  const rule = parseRRule(target.rrule);
  if (rule.count !== null) {
    const remaining = Math.max(1, rule.count - countOccurrencesBefore(target, occKey));
    return remaining === 1 ? null : serializeRRule({ ...rule, count: remaining });
  }
  if (rule.until !== null) {
    const toStart = nextStart ?? occKey;
    const toAllDay = nextAllDay ?? target.allDay;
    const toZone = nextZone ?? target.timezone;
    if (toStart !== occKey || toAllDay !== target.allDay || toZone !== target.timezone) {
      return shiftRRuleUntil(target.rrule, occKey, toStart, target.allDay, toAllDay, target.timezone, toZone);
    }
  }
  return target.rrule;
}

export function exceptionShift(source: CalendarEvent, next: CalendarEvent, overrides: CalendarEvent[], patch: CalendarEventPatch, split?: string) {
  const exdates = patch.exdates !== undefined ? [] : source.exdates.filter((key) => !split || key > split);
  const from = split ?? source.startAt;
  const keys = [...exdates, ...overrides.map((o) => o.recurrenceId!)];
  const last = keys.reduce((a, b) => a > b ? a : b, from);
  const moved = new Map<string, string>();
  if (last > from && (from !== next.startAt || source.timezone !== next.timezone)) {
    // A series can skip short months or nonexistent times. Pair its generated slots before applying exceptions.
    const end = source.allDay ? addDays(last, 1) : new Date(Date.parse(last) + 1).toISOString();
    const before = expandRRule(source, from, end, { skipExdates: true, maxOccurrences: MAX_OCCURRENCES })
      .filter((slot) => slot.occurrenceKey >= from);
    const after = before.length ? expandRRule(next, next.startAt, LAST_CALENDAR_DAY, { skipExdates: true, maxOccurrences: before.length }) : [];
    for (let i = 0; i < Math.min(before.length, after.length); i++) moved.set(before[i].occurrenceKey, after[i].occurrenceKey);
  }
  // Keep unmatched imported keys and keys outside the bounded expansion in the new wall clock.
  const shift = (key: string) => moved.get(key) ?? shiftedOccurrence(key, from, next.startAt, source.timezone, next.timezone);
  return { exdates, shift };
}
