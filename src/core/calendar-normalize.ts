import { parseIsoTimestamp } from "./calendar-recurrence.ts";
import { isValidDay, localDayStartMs, parseDay, resolveTimezone, wallClockToUtc } from "./calendar-time.ts";
import {
  type Calendar, type CalendarEvent, type CalendarOccurrence, DEFAULT_CALENDAR_COLOR, type EditScope, type EventStatus,
  MAX_REMINDERS,
} from "./calendar-types.ts";
import type { Row } from "./db.ts";
import { EtudeError } from "./errors.ts";

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

export const VALID_STATUS = new Set<EventStatus>(["confirmed", "tentative", "cancelled"]);

export const VALID_SCOPE = new Set<EditScope>(["this", "following", "all"]);

export function normalizeColor(raw: unknown, fallback: string): string {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const s = String(raw).trim();
  if (!HEX_COLOR_RE.test(s)) throw new EtudeError(`color must be a #rrggbb hex value, got "${s.slice(0, 24)}"`, 400);
  return s.toLowerCase();
}

export function normalizeOptionalColor(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  return normalizeColor(raw, DEFAULT_CALENDAR_COLOR);
}

export function normalizeEventUrl(raw: unknown): string {
  if (raw === undefined || raw === null) return "";
  const s = String(raw).trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:" && u.protocol !== "mailto:") {
      throw new EtudeError("event url must use http:, https:, or mailto:", 400);
    }
    return u.toString();
  } catch (err) {
    if (err instanceof EtudeError) throw err;
    throw new EtudeError(`invalid event url: "${s.slice(0, 80)}"`, 400);
  }
}

export function normalizeReminders(raw: unknown): number[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new EtudeError("reminders must be an array of non-negative integer minutes", 400);
  const out = new Set<number>();
  for (const item of raw) {
    const n = Number(item);
    if (!Number.isInteger(n) || n < 0 || n > 60 * 24 * 365) {
      throw new EtudeError("each reminder must be an integer between 0 and 525600 minutes", 400);
    }
    out.add(n);
    if (out.size > MAX_REMINDERS) throw new EtudeError(`at most ${MAX_REMINDERS} reminders per event`, 400);
  }
  return [...out].sort((a, b) => a - b);
}

export function normalizeIsoTimestamp(raw: string, label: string): string {
  const s = String(raw ?? "").trim();
  if (!s) throw new EtudeError(`${label} is required`, 400);
  const ms = parseIsoTimestamp(s);
  if (!Number.isFinite(ms)) throw new EtudeError(`invalid ${label} timestamp: "${s.slice(0, 48)}"`, 400);
  return new Date(ms).toISOString();
}

export function normalizeDayKey(raw: string, label: string): string {
  const s = String(raw ?? "").trim();
  const key = /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s;
  if (!isValidDay(key)) throw new EtudeError(`invalid ${label} date (expected YYYY-MM-DD): "${s.slice(0, 48)}"`, 400);
  return key;
}

export function normalizeOccurrenceKey(raw: string, allDay: boolean): string {
  return allDay ? normalizeDayKey(raw, "occurrenceKey") : normalizeIsoTimestamp(raw, "occurrenceKey");
}

/** Preserves the master occurrence-key format (day key vs ISO timestamp) even when an override toggles `allDay`. */
export function normalizeRecurrenceId(raw: string, fallbackAllDay: boolean): string {
  const s = String(raw ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return normalizeDayKey(s, "recurrenceId");
  if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(s)) return normalizeIsoTimestamp(s, "recurrenceId");
  return normalizeOccurrenceKey(s, fallbackAllDay);
}

export function normalizeExdates(raw: unknown, allDay: boolean): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new EtudeError("exdates must be an array", 400);
  const out = new Set<string>();
  for (const x of raw) {
    if (typeof x !== "string" || !x.trim()) continue;
    out.add(normalizeOccurrenceKey(x, allDay));
  }
  return [...out].sort();
}

export function defaultTimedStart(day: string, timezone?: string): string {
  const wall = { ...parseDay(day), hour: 9, minute: 0, second: 0 };
  return new Date(wallClockToUtc(wall, normalizeTimezone(timezone, false))).toISOString();
}

export function normalizeTimezone(raw: unknown, allDay: boolean): string {
  if (allDay || raw === undefined || raw === null) return "";
  const s = String(raw).trim();
  if (!s) return "";
  const resolved = resolveTimezone(s);
  if (!resolved) throw new EtudeError(`unsupported timezone: "${s.slice(0, 64)}"`, 400);
  return resolved;
}

function parseJsonArray<T>(raw: unknown): T[] {
  if (typeof raw !== "string" || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function rowToCalendar(r: Row): Calendar {
  return {
    id: String(r.id),
    name: String(r.name),
    color: String(r.color),
    description: String(r.description ?? ""),
    visible: Number(r.visible) !== 0,
    source: r.source === "ics" ? "ics" : "local",
    sourceUrl: r.source_url ? String(r.source_url) : null,
    lastSyncedAt: r.last_synced_at ? String(r.last_synced_at) : null,
    syncError: r.sync_error ? String(r.sync_error) : null,
    isDefault: Number(r.is_default) !== 0,
    sortOrder: Number(r.sort_order ?? 0),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function rowToEvent(r: Row): CalendarEvent {
  return {
    id: String(r.id),
    calendarId: String(r.calendar_id),
    uid: String(r.uid),
    title: String(r.title),
    description: String(r.description ?? ""),
    location: String(r.location ?? ""),
    url: String(r.url ?? ""),
    startAt: String(r.start_at),
    endAt: String(r.end_at),
    allDay: Number(r.all_day) !== 0,
    timezone: String(r.timezone ?? ""),
    rrule: r.rrule ? String(r.rrule) : null,
    exdates: parseJsonArray<string>(r.exdates),
    recurrenceId: r.recurrence_id ? String(r.recurrence_id) : null,
    status: VALID_STATUS.has(r.status) ? (r.status as EventStatus) : "confirmed",
    color: r.color ? String(r.color) : null,
    reminders: parseJsonArray<number>(r.reminders).filter((n) => typeof n === "number" && Number.isFinite(n) && n >= 0),
    linkedNoteId: r.linked_note_id ? String(r.linked_note_id) : null,
    linkedDeck: r.linked_deck ? String(r.linked_deck) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function occurrenceSortMs(occ: CalendarOccurrence): number {
  return occ.allDay ? localDayStartMs(occ.startAt) : Date.parse(occ.startAt);
}

export function matchesQuery(ev: CalendarEvent, q: string): boolean {
  const hay = `${ev.title}\n${ev.description}\n${ev.location}\n${ev.url}\n${ev.linkedDeck ?? ""}`.toLowerCase();
  return hay.includes(q);
}
