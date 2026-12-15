// Pure study-day rollover and due-badge destination helpers for Calendar/Agenda.
// Kept free of `@/` path aliases so Node unit tests and root `tsc` can import them directly.

export type StudyDayTranslateFn = (key: string, params?: Record<string, string | number>) => string;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseLocalDayKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function translateWithFallback(
  t: StudyDayTranslateFn | undefined,
  key: string,
  params: Record<string, string | number>,
  fallback: string,
): string {
  if (!t) return fallback;
  const translated = t(key, params);
  return !translated || translated === key ? fallback : translated;
}

/**
 * Compact primitive clock key (`YYYY-MM-DD|H`) so a 30s interval bails out via `Object.is`
 * until the local calendar day or hour actually changes.
 */
export function calendarClockKey(d: Date): string {
  return `${localDayKey(d)}|${d.getHours()}`;
}

/** Reconstructs a local Date at the start of the hour encoded by `calendarClockKey`. */
export function dateFromCalendarClockKey(key: string): Date {
  const [dk, hourStr] = key.split("|");
  const d = parseLocalDayKey(dk);
  const h = Number(hourStr);
  if (Number.isFinite(h)) d.setHours(h, 0, 0, 0);
  return d;
}

/** Clamps a study-day rollover hour to an integer in [0, 23]. */
export function normalizeDayStartHour(hour: unknown): number {
  return typeof hour === "number" && Number.isFinite(hour) ? Math.max(0, Math.min(23, Math.floor(hour))) : 4;
}

/**
 * Local `YYYY-MM-DD` study day matching `CalendarStore.reviewForecast`:
 * before `dayStartHour` (default 4:00 AM), the active study day is still yesterday's calendar date.
 */
export function studyDayKey(now: Date, dayStartHour: number): string {
  const hour = normalizeDayStartHour(dayStartHour);
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (now.getHours() < hour) d.setDate(d.getDate() - 1);
  return localDayKey(d);
}

/** True when local time sits between midnight and the study-day rollover hour (e.g. 00:00–03:59 when rollover is 4:00 AM). */
export function isPreRolloverWindow(now: Date, dayStartHour: number): boolean {
  const hour = normalizeDayStartHour(dayStartHour);
  return hour > 0 && now.getHours() < hour;
}

/** Formats the study-day rollover hour (e.g. "4:00 AM" or "04:00") using the active locale. */
export function formatRolloverHour(dayStartHour: number, locale: string): string {
  const hour = normalizeDayStartHour(dayStartHour);
  try {
    const tag = locale && locale !== "pseudo" ? locale : "en";
    return new Intl.DateTimeFormat(tag, { hour: "numeric", minute: "2-digit" }).format(new Date(2000, 0, 1, hour, 0));
  } catch {
    return `${pad2(hour)}:00`;
  }
}

/**
 * Destination route when clicking a Calendar due-card badge (`N due`):
 * - Today's study day (or earlier): opens Study with `noNew=1` so only due/learning cards are studied, never unseen new cards.
 * - Future days: opens Browse filtered to scheduled non-new cards due through the end of target study day `dk`.
 *   Because `prop:due<=N` evaluates `c.due <= now + N * 86400s`, adding 1 day ensures cards due later on `dk`
 *   (evening or pre-rollover tail) are never dropped.
 */
export function dueBadgeDestination(dk: string, studyToday: string): string {
  if (!dk || dk <= studyToday) return "/study?noNew=1";
  const [ay, am, ad] = studyToday.split("-").map(Number);
  const [by, bm, bd] = dk.split("-").map(Number);
  const diffDays = Math.max(
    1,
    Math.round((Date.UTC(by, (bm || 1) - 1, bd || 1) - Date.UTC(ay, (am || 1) - 1, ad || 1)) / 86_400_000),
  );
  return `/browse?q=${encodeURIComponent(`-is:new prop:due<=${diffDays + 1}`)}`;
}

/** Localized label and hover detail for the pre-rollover Calendar banner pill. */
export function rolloverNoticeText(
  studyDateStr: string,
  rolloverHourLabel: string,
  t?: StudyDayTranslateFn,
): { label: string; detail: string } {
  const params = { date: studyDateStr, hour: rolloverHourLabel };
  return {
    label: translateWithFallback(
      t,
      "calendar.rollover.label",
      params,
      `Study day stays on ${studyDateStr} until ${rolloverHourLabel}`,
    ),
    detail: translateWithFallback(
      t,
      "calendar.rollover.detail",
      params,
      `Your study day rolls over at ${rolloverHourLabel}, so cards due right now count toward ${studyDateStr}. You can change this in Settings → Study.`,
    ),
  };
}

/** Accessible hover tooltip for a Calendar due-card badge. */
export function dueBadgeTitle(
  count: number,
  dk: string,
  studyToday: string,
  rolloverHourLabel?: string | null,
  t?: StudyDayTranslateFn,
): string {
  const noun = `${count} card${count === 1 ? "" : "s"} due`;
  if (dk > studyToday) {
    return translateWithFallback(
      t,
      "calendar.dueBadge.futureTitle",
      { count },
      `${noun} on ${dk} — click to view scheduled cards`,
    );
  }
  if (rolloverHourLabel && dk === studyToday) {
    return translateWithFallback(
      t,
      "calendar.dueBadge.studyRolloverTitle",
      { count, hour: rolloverHourLabel },
      `${noun} — click to study due cards only. Study day rolls over at ${rolloverHourLabel}, so cards due before then appear on yesterday's date.`,
    );
  }
  return translateWithFallback(
    t,
    "calendar.dueBadge.studyTitle",
    { count },
    `${noun} — click to study due cards only`,
  );
}
