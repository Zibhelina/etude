import { type Budget, Diagnostic, isDateRange, type RuntimeValue } from "./formula-types.ts";
import { text } from "./formula-values.ts";

const dayMs = 86_400_000;

const durations = new Map([["millisecond", 1], ["second", 1000], ["minute", 60_000], ["hour", 3_600_000], ["day", dayMs], ["week", dayMs * 7]]);

const months = new Map([["month", 1], ["quarter", 3], ["year", 12]]);

function extractDateString(value: RuntimeValue, pos: number): string {
  if (isDateRange(value)) return value.start;
  if (typeof value === "string") return value;
  throw new Diagnostic("Expected an ISO date", pos);
}

function asDate(value: RuntimeValue, pos: number): Date {
  const s = extractDateString(value, pos);
  if (!/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?)?$/.test(s)) throw new Diagnostic("Expected an ISO date", pos);
  const day = s.slice(0, 10);
  const date = new Date(s.includes("T") && !/(Z|[+-]\d\d:\d\d)$/.test(s) ? s + "Z" : s);
  if (!Number.isFinite(date.getTime()) || new Date(day).toISOString().slice(0, 10) !== day || s.slice(11, 13) === "24") throw new Diagnostic("Invalid date", pos);
  return date;
}

function isoWeek(d: Date): number {
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNr = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNr + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstDayNr = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNr + 3);
  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * dayMs));
}

/** Moving one month forward from January 31 lands on the last day of February. */
function shiftMonths(date: Date, count: number): Date {
  const d = new Date(date);
  d.setUTCMonth(d.getUTCMonth() + count, 1);
  const end = new Date(d);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  d.setUTCDate(Math.min(date.getUTCDate(), end.getUTCDate()));
  return d;
}

export function dateOperation(name: string, args: RuntimeValue[], pos: number, budget: Budget): RuntimeValue {
  const [a, b, c] = args;
  if (name === "parseDate") {
    if (typeof a !== "string") throw new Diagnostic("Expected a date string", pos);
    const trimmed = a.trim().replace(/^(\d{4}-\d\d-\d\d)\s+(\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?)$/, "$1T$2");
    const parsed = asDate(trimmed, pos);
    return trimmed.length === 10 ? trimmed : parsed.toISOString();
  }
  if (name === "fromTimestamp") {
    if (typeof a !== "number" || !Number.isFinite(a)) throw new Diagnostic("Expected a finite timestamp", pos);
    const d = new Date(a);
    if (!Number.isFinite(d.getTime()) || d.getUTCFullYear() < 0 || d.getUTCFullYear() > 9999) throw new Diagnostic("Date out of range", pos);
    return d.toISOString();
  }
  if (name === "dateRange") {
    const startStr = extractDateString(a, pos);
    const endStr = extractDateString(b, pos);
    const startDate = asDate(startStr, pos);
    const endDate = asDate(endStr, pos);
    if (endDate.getTime() < startDate.getTime()) throw new Diagnostic("Date range ends before it starts", pos);
    return { start: startStr, end: endStr };
  }
  if (name === "dateStart") {
    if (a == null) return null;
    const s = extractDateString(a, pos);
    asDate(s, pos);
    return s;
  }
  if (name === "dateEnd") {
    if (a == null) return null;
    if (isDateRange(a)) {
      const target = a.end ?? a.start;
      asDate(target, pos);
      return target;
    }
    const s = extractDateString(a, pos);
    asDate(s, pos);
    return s;
  }

  const d = asDate(a, pos);
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate();
  switch (name) {
    case "year": return y;
    case "month": return m;
    case "day":
    case "date": return day;
    case "weekday":
    case "dayOfWeek": {
      const wd = d.getUTCDay();
      return wd === 0 ? 7 : wd;
    }
    case "week": return isoWeek(d);
    case "hour": return d.getUTCHours();
    case "minute": return d.getUTCMinutes();
    case "timestamp": return d.getTime();
    case "formatDate": {
      if (typeof b !== "string" || b.length > 256) throw new Diagnostic("Expected a short date format", pos);
      const iso = d.toISOString();
      const h24 = d.getUTCHours();
      const h12 = h24 % 12 || 12;
      const fields: Record<string, string> = {
        YYYY: iso.slice(0, 4), YY: iso.slice(2, 4), MM: iso.slice(5, 7), M: String(m), DD: iso.slice(8, 10), D: String(day),
        HH: iso.slice(11, 13), H: String(h24), hh: String(h12).padStart(2, "0"), h: String(h12),
        mm: iso.slice(14, 16), ss: iso.slice(17, 19), A: h24 >= 12 ? "PM" : "AM", a: h24 >= 12 ? "pm" : "am",
      };
      return b.replace(/\[[^\]]*\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|ss|A|a/g, token => {
        if (token.startsWith("[")) return token.slice(1, -1);
        if (Object.hasOwn(fields, token)) return fields[token];
        const width = token.length === 3 ? "short" : "long";
        return d.toLocaleString("en", { timeZone: "UTC", ...(token[0] === "M" ? { month: width } : { weekday: width }) });
      });
    }
  }
  const unit = text(c, budget, pos).trim().toLowerCase().replace(/s$/, "");
  const scale = durations.get(unit), stride = months.get(unit);
  if (!scale && !stride) throw new Diagnostic("Unknown date unit " + unit, pos);
  if (name === "dateBetween") {
    const other = asDate(b, pos);
    if (scale) return Math.trunc((d.getTime() - other.getTime()) / scale) || 0;
    const [later, earlier] = d >= other ? [d, other] : [other, d];
    let n = (later.getUTCFullYear() - earlier.getUTCFullYear()) * 12 + later.getUTCMonth() - earlier.getUTCMonth();
    if (shiftMonths(earlier, n) > later) n--;
    return Math.trunc(n / stride!) * (d >= other ? 1 : -1) || 0;
  }
  if (typeof b !== "number" || !Number.isInteger(b)) throw new Diagnostic("Expected a whole number of date units", pos);
  const n = name === "dateAdd" ? b : -b;
  const result = stride ? shiftMonths(d, stride * n) : new Date(d.getTime() + n * scale!);
  if (!(result.getUTCFullYear() >= 0 && result.getUTCFullYear() <= 9999)) throw new Diagnostic("Date out of range", pos);
  const iso = result.toISOString();
  const baseStr = extractDateString(a, pos);
  return baseStr.length === 10 && (!scale || scale >= dayMs) ? iso.slice(0, 10) : iso;
}
