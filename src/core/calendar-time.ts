// Pure date, day-key, and DST-safe timezone wall-clock helpers shared by calendar.ts and calendar-ics.ts.

export interface WallClock {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Common Windows timezone names found in Outlook/Exchange .ics exports. */
const WINDOWS_TZ: Record<string, string> = {
  "UTC": "UTC",
  "Coordinated Universal Time": "UTC",
  "GMT Standard Time": "Europe/London",
  "Greenwich Standard Time": "Atlantic/Reykjavik",
  "W. Europe Standard Time": "Europe/Berlin",
  "Central Europe Standard Time": "Europe/Budapest",
  "Romance Standard Time": "Europe/Paris",
  "Central European Standard Time": "Europe/Warsaw",
  "E. Europe Standard Time": "Europe/Chisinau",
  "FLE Standard Time": "Europe/Kyiv",
  "GTB Standard Time": "Europe/Bucharest",
  "Russian Standard Time": "Europe/Moscow",
  "Eastern Standard Time": "America/New_York",
  "US Eastern Standard Time": "America/Indianapolis",
  "Central Standard Time": "America/Chicago",
  "Mountain Standard Time": "America/Denver",
  "US Mountain Standard Time": "America/Phoenix",
  "Pacific Standard Time": "America/Los_Angeles",
  "Alaskan Standard Time": "America/Anchorage",
  "Hawaiian Standard Time": "Pacific/Honolulu",
  "Atlantic Standard Time": "America/Halifax",
  "Newfoundland Standard Time": "America/St_Johns",
  "E. South America Standard Time": "America/Sao_Paulo",
  "Argentina Standard Time": "America/Buenos_Aires",
  "SA Pacific Standard Time": "America/Bogota",
  "Central Standard Time (Mexico)": "America/Mexico_City",
  "India Standard Time": "Asia/Kolkata",
  "China Standard Time": "Asia/Shanghai",
  "Singapore Standard Time": "Asia/Singapore",
  "Tokyo Standard Time": "Asia/Tokyo",
  "Korea Standard Time": "Asia/Seoul",
  "AUS Eastern Standard Time": "Australia/Sydney",
  "New Zealand Standard Time": "Pacific/Auckland",
  "Israel Standard Time": "Asia/Jerusalem",
  "Arabian Standard Time": "Asia/Dubai",
};

const pad2 = (n: number) => String(n).padStart(2, "0");
const pad4 = (n: number) => String(n).padStart(4, "0");

export function formatDay(year: number, month: number, day: number): string {
  return `${pad4(year)}-${pad2(month)}-${pad2(day)}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidDay(v: string): boolean {
  const m = DAY_RE.exec(v);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

export function parseDay(v: string): { year: number; month: number; day: number } {
  const m = DAY_RE.exec(v);
  if (!m) throw new Error(`invalid day: ${v}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

/** Adds `delta` whole calendar days to a YYYY-MM-DD key using UTC arithmetic (immune to DST). */
export function addDays(dayKey: string, delta: number): string {
  const { year, month, day } = parseDay(dayKey);
  const dt = new Date(Date.UTC(year, month - 1, day + delta));
  return formatDay(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** Whole calendar days from `a` to `b` (`b - a`). */
export function diffDays(a: string, b: string): number {
  const pa = parseDay(a);
  const pb = parseDay(b);
  const msA = Date.UTC(pa.year, pa.month - 1, pa.day);
  const msB = Date.UTC(pb.year, pb.month - 1, pb.day);
  return Math.round((msB - msA) / 86_400_000);
}

/** 0 = Sunday .. 6 = Saturday for a YYYY-MM-DD calendar day. */
export function dayOfWeek(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function localDayKey(d: Date): string {
  return formatDay(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

/** Resolves an IANA or common Windows timezone name; returns null if unsupported by the host Intl runtime. */
const tzFmtCache = new Map<string, Intl.DateTimeFormat | null>();

export function resolveTimezone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^["']|["']$/g, "").replace(/^\//, "");
  if (!cleaned) return null;
  const mapped = WINDOWS_TZ[cleaned] ?? cleaned;
  if (getTzFormatter(mapped)) return mapped;
  // Apple/Mozilla sometimes prefix zones with "/freeassociation.sourceforge.net/..."
  const tail = cleaned.split("/").slice(-2).join("/");
  if (tail && getTzFormatter(tail)) return tail;
  return null;
}

function getTzFormatter(tz: string): Intl.DateTimeFormat | null {
  if (tzFmtCache.has(tz)) return tzFmtCache.get(tz)!;
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    tzFmtCache.set(tz, fmt);
    return fmt;
  } catch {
    tzFmtCache.set(tz, null);
    return null;
  }
}

/** Reads wall-clock fields for a UTC epoch ms in an IANA zone (or host local time when `tz` is empty). */
export function utcToWallClock(ms: number, tz: string): WallClock {
  const d = new Date(ms);
  const resolved = tz ? resolveTimezone(tz) : null;
  if (!resolved) {
    if (tz) {
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds() };
    }
    return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes(), second: d.getSeconds() };
  }
  const fmt = getTzFormatter(resolved)!;
  const parts = fmt.formatToParts(d);
  let year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0;
  for (const p of parts) {
    if (p.type === "year") year = Number(p.value);
    else if (p.type === "month") month = Number(p.value);
    else if (p.type === "day") day = Number(p.value);
    else if (p.type === "hour") hour = Number(p.value) % 24;
    else if (p.type === "minute") minute = Number(p.value);
    else if (p.type === "second") second = Number(p.value);
  }
  return { year, month, day, hour, minute, second };
}

/**
 * Converts wall-clock fields in `tz` (or host local time when `tz` is empty) to UTC epoch ms.
 * Start with the earlier offset so a repeated time picks its first occurrence and a gap rolls forward.
 */
export function wallClockToUtc(w: WallClock, tz: string): number {
  const resolved = tz ? resolveTimezone(tz) : null;
  if (!resolved) {
    if (tz) return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
    return new Date(w.year, w.month - 1, w.day, w.hour, w.minute, w.second, 0).getTime();
  }
  const target = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  let guess = target - 36 * 3_600_000;
  let previous = NaN;
  for (let i = 0; i < 3; i++) {
    const got = utcToWallClock(guess, resolved);
    const gotMs = Date.UTC(got.year, got.month - 1, got.day, got.hour, got.minute, got.second);
    const diff = target - gotMs;
    if (diff === 0) break;
    if (guess + diff === previous) return Math.max(guess, previous);
    previous = guess;
    guess += diff;
  }
  return guess;
}

/** Converts a local calendar day start (`YYYY-MM-DD 00:00:00`) to UTC epoch ms. */
export function localDayStartMs(dayKey: string): number {
  const { year, month, day } = parseDay(dayKey);
  return new Date(year, month - 1, day, 0, 0, 0, 0).getTime();
}
