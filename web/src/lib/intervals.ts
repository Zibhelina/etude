import type { Rating } from "./api/types/study";
import { fmtNumber, t } from "./i18n";

export const STATE_NAMES = ["New", "Learning", "Review", "Relearning"];
export const RATING_LABEL: Record<Rating, string> = { 1: "Again", 2: "Hard", 3: "Good", 4: "Easy" };

/** "3m", "2h", "4d", "1.5mo" until the given date. */
export function humanInterval(toIso: string, from = new Date()): string {
  const ms = new Date(toIso).getTime() - from.getTime();
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return t("time.interval.minutes", { n: fmtNumber(m) });
  const h = m / 60;
  if (h < 24) return t("time.interval.hours", { n: fmtNumber(Math.round(h)) });
  const d = h / 24;
  if (d < 30) return t("time.interval.days", { n: fmtNumber(d < 10 ? Math.round(d * 10) / 10 : Math.round(d)) });
  const mo = d / 30.4;
  if (mo < 12) return t("time.interval.months", { count: Math.round(mo * 10) / 10, n: fmtNumber(Math.round(mo * 10) / 10) });
  return t("time.interval.years", { count: Math.round((d / 365) * 10) / 10, n: fmtNumber(Math.round((d / 365) * 10) / 10) });
}

export function relative(iso: string, from = new Date()): string {
  const ms = new Date(iso).getTime() - from.getTime();
  const past = ms < 0;
  const s = humanInterval(new Date(from.getTime() + Math.abs(ms)).toISOString(), from);
  return t(past ? "time.relative.past" : "time.relative.future", { interval: s });
}
