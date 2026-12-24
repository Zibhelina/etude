import { currentLocale, intlLocale } from "@/lib/i18n";
import { Bell } from "lucide-react";
import { isDatabaseDate, type DatabaseDate, type DatabaseDateRemind } from "../../../../../src/core/database.ts";
import { formatDateValue, formatValue } from "../../../../../src/core/database-query.ts";
import { dayKey, dt, type DatabaseProperty } from "../shared";

export const COMMON_TIMEZONES = [
  "UTC",
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Australia/Sydney",
] as const;

export const REMIND_KEYS: Record<DatabaseDateRemind, string> = {
  none: "remindNone",
  at_time: "remindAtTime",
  "5m": "remind5m",
  "15m": "remind15m",
  "30m": "remind30m",
  "1h": "remind1h",
  "1d": "remind1d",
  "2d": "remind2d",
  "1w": "remind1w",
};

let zone = { name: "UTC", until: 0 };

/** Asking Intl is slow enough to notice across a table, so the answer is kept for a minute in case the device moves. */
export function localTimeZone(): string {
  const now = Date.now();
  if (now < zone.until && zone.until - now <= 60_000) return zone.name;
  let name = "UTC";
  try {
    name = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    // Keep the fallback.
  }
  zone = { name, until: now + 60_000 };
  return name;
}

export function activeLocale(): string {
  return intlLocale(currentLocale());
}

export function dateValue(value: unknown): DatabaseDate | undefined {
  if (typeof value === "string" && isDatabaseDate(value)) return { start: value };
  if (value && typeof value === "object" && !Array.isArray(value) && !("state" in value) && !("__rich" in value) && "start" in value && typeof value.start === "string") {
    return value as DatabaseDate;
  }
}

export function DateText({ date, done, p }: { date: DatabaseDate; done: boolean; p?: DatabaseProperty }) {
  const today = dayKey();
  const tz = date.timeZone ?? p?.timeZone ?? (date.start.includes("T") ? localTimeZone() : undefined);
  const propCfg: Partial<DatabaseProperty> = {
    type: "date",
    dateFormat: p?.dateFormat ?? "short",
    timeFormat: p?.timeFormat,
    ...(tz ? { timeZone: tz } : {}),
  };
  const formatted = formatDateValue(date, propCfg, activeLocale());
  const rawTitle = date.start + (date.end ? " → " + date.end : "");
  const overdue = !done && (date.end ?? date.start).slice(0, 10) < today;
  const hasRemind = Boolean(date.remind && date.remind !== "none");
  return (
    <span className={overdue ? "db-overdue" : ""} title={rawTitle}>
      {formatted}
      {hasRemind && <Bell className="db-date-remind" size={11} aria-label={dt("remind")} />}
    </span>
  );
}

export function formatIsoSafe(value: unknown, p: DatabaseProperty, locale: string): { text: string; title: string } {
  if (typeof value === "string" && isDatabaseDate(value)) {
    const formatted = formatDateValue(
      value,
      { type: "date", dateFormat: p.dateFormat ?? "short", timeFormat: p.timeFormat, timeZone: p.timeZone ?? (value.includes("T") ? localTimeZone() : undefined) },
      locale,
    );
    return { text: formatted, title: value };
  }
  const range = dateValue(value);
  if (range) {
    const formatted = formatDateValue(
      range,
      { type: "date", dateFormat: p.dateFormat ?? "short", timeFormat: p.timeFormat, timeZone: range.timeZone ?? p.timeZone ?? (range.start.includes("T") ? localTimeZone() : undefined) },
      locale,
    );
    return { text: formatted, title: range.start + (range.end ? " → " + range.end : "") };
  }
  if (Array.isArray(value)) {
    const formatted = value.map((item) => {
      if (typeof item === "string" && isDatabaseDate(item)) {
        return formatDateValue(item, { type: "date", dateFormat: "short", timeZone: item.includes("T") ? localTimeZone() : undefined }, locale);
      }
      const d = dateValue(item);
      if (d) return formatDateValue(d, { type: "date", dateFormat: "short", timeZone: d.start.includes("T") ? localTimeZone() : undefined }, locale);
      return formatValue(p, item, locale);
    });
    const text = formatted.join(", ");
    return { text, title: text };
  }
  const text = formatValue(p, value, locale);
  return { text, title: text };
}
