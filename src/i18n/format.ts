// Locale-aware date, time, number, currency and list formatting helpers.

import { intlLocale } from "./locales.ts";

function toDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value);
}

export function formatNumber(locale: string, value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(intlLocale(locale), options).format(value);
}

/** Fixed precision for displayed numbers; preserve the existing English rounding and spelling. */
export function formatFixed(locale: string, value: number, digits: number): string {
  if (intlLocale(locale) === "en") return value.toFixed(digits);
  return formatNumber(locale, value, { useGrouping: false, minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatPercent(locale: string, ratio: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(intlLocale(locale), { style: "percent", ...options }).format(ratio);
}

/** Percentage with fixed precision, preserving the existing English display. */
export function formatFixedPercent(locale: string, ratio: number, digits: number): string {
  if (intlLocale(locale) === "en") return `${(ratio * 100).toFixed(digits)}%`;
  return formatPercent(locale, ratio, { useGrouping: false, minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatCurrency(locale: string, amount: number, currency = "USD", options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(intlLocale(locale), {
    style: "currency",
    currency: currency.toUpperCase(),
    ...options,
  }).format(amount);
}

/** Format a USD price while preserving established English price labels. */
export function formatUsd(locale: string, amount: number, digits: number, englishPrefix = "US$"): string {
  if (intlLocale(locale) === "en") return `${englishPrefix}${amount.toFixed(digits)}`;
  return formatCurrency(locale, amount, "USD", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatDate(locale: string, value: Date | string | number, options?: Intl.DateTimeFormatOptions): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return typeof value === "string" ? value : "";
  return new Intl.DateTimeFormat(intlLocale(locale), options).format(d);
}

export function formatTime(locale: string, value: Date | string | number, options?: Intl.DateTimeFormatOptions): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return typeof value === "string" ? value : "";
  return new Intl.DateTimeFormat(intlLocale(locale), options ?? { hour: "numeric", minute: "2-digit" }).format(d);
}

export function formatDateTime(locale: string, value: Date | string | number, options?: Intl.DateTimeFormatOptions): string {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return typeof value === "string" ? value : "";
  return new Intl.DateTimeFormat(intlLocale(locale), options).format(d);
}

export function formatRelativeTime(
  locale: string,
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
  options?: Intl.RelativeTimeFormatOptions,
): string {
  return new Intl.RelativeTimeFormat(intlLocale(locale), options).format(value, unit);
}

/** Formats an hour of day (0..23) cleanly in the target locale (e.g. "12 AM" / "00:00"). */
export function formatHour(locale: string, hour: number): string {
  const h = ((Math.trunc(hour) % 24) + 24) % 24;
  const d = new Date(2000, 0, 1, h, 0, 0, 0);
  return new Intl.DateTimeFormat(intlLocale(locale), { hour: "numeric" }).format(d);
}

export function formatList(locale: string, items: readonly string[], options?: Intl.ListFormatOptions): string {
  return new Intl.ListFormat(intlLocale(locale), options).format(items);
}
