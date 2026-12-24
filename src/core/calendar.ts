// Local-first Calendar store and RFC 5545 recurrence expander.
// See calendar-schema.ts for canonical date/time storage conventions.
import { randomUUID } from "node:crypto";
import type { Db, Row } from "./db.ts";
import { ensureCalendarSchema } from "./calendar-schema.ts";
import { EtudeError } from "./errors.ts";
import { studyDayStart } from "./scheduler.ts";
import {
  exportCalendarIcs,
  fetchSubscribedIcs,
  normalizeSubscriptionUrl,
  parseIcs,
  parseSubscriptionUrl,
  type DnsLookupFn,
  type ParsedIcsCalendar,
} from "./calendar-ics.ts";
import {
  addDays,
  diffDays,
  isValidDay,
  localDayKey,
  localDayStartMs,
  parseDay,
  resolveTimezone,
  wallClockToUtc,
} from "./calendar-time.ts";
import {
  exceptionShift, expandRRule, followingRule, normalizeRRule, parseIsoTimestamp, precedingSeries, resolveQueryRange, shiftedOccurrence,
} from "./calendar-recurrence.ts";

export {
  expandRRule, parseRRule, resolveQueryRange, serializeRRule,
  type ByDayRule, type ExpandedRangeBounds, type ExpandedSlot, type ParsedRRule, type RRuleFreq,
} from "./calendar-recurrence.ts";

export { CALENDAR_SCHEMA, ensureCalendarSchema } from "./calendar-schema.ts";
export {
  assertSafeSubscriptionUrl,
  exportCalendarIcs,
  fetchSubscribedIcs,
  isPrivateIp,
  normalizeSubscriptionUrl,
  parseIcs,
  parseIcsDuration,
  parseSubscriptionUrl,
  type DnsLookupFn,
  type ParsedIcsCalendar,
  type ParsedIcsEvent,
} from "./calendar-ics.ts";

export type CalendarSource = "local" | "ics";
export type EventStatus = "confirmed" | "tentative" | "cancelled";
export type EditScope = "this" | "following" | "all";

/** Calm, desaturated calendar color swatches matching Etude's matte themes. */
export const CALENDAR_COLORS = [
  "#5b8fb9", // slate blue (default)
  "#5a9e9e", // calm teal
  "#6ca389", // sage green
  "#c49a5a", // warm ochre
  "#c27664", // muted terracotta
  "#947eb0", // dusty plum
  "#b8768b", // soft rose
  "#7e8a97", // cool slate
] as const;

export const DEFAULT_CALENDAR_COLOR = CALENDAR_COLORS[0];

export interface Calendar {
  id: string;
  name: string;
  color: string;
  description: string;
  visible: boolean;
  source: CalendarSource;
  sourceUrl: string | null;
  lastSyncedAt: string | null;
  syncError: string | null;
  isDefault: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarEvent {
  id: string;
  calendarId: string;
  uid: string;
  title: string;
  description: string;
  location: string;
  url: string;
  /** UTC ISO string for timed events, or inclusive `YYYY-MM-DD` for all-day events. */
  startAt: string;
  /** UTC ISO string for timed events, or EXCLUSIVE `YYYY-MM-DD` for all-day events. */
  endAt: string;
  allDay: boolean;
  timezone: string;
  rrule: string | null;
  exdates: string[];
  recurrenceId: string | null;
  status: EventStatus;
  color: string | null;
  reminders: number[];
  linkedNoteId: string | null;
  linkedDeck: string | null;
  createdAt: string;
  updatedAt: string;
}

/** An expanded event occurrence returned by `listEvents`. */
export interface CalendarOccurrence extends CalendarEvent {
  /** ID of the recurring master row (same as `id` for non-recurring events and master occurrences). */
  masterId: string;
  /** Original occurrence key (`YYYY-MM-DD` for all-day, UTC ISO for timed), used with scoped edits/deletes. */
  occurrenceKey: string;
  isRecurring: boolean;
  isOverride: boolean;
}

export interface CreateCalendarInput {
  name: string;
  color?: string;
  description?: string;
  visible?: boolean;
  source?: CalendarSource;
  sourceUrl?: string | null;
  isDefault?: boolean;
  sortOrder?: number;
}

export interface UpdateCalendarPatch {
  name?: string;
  color?: string;
  description?: string;
  visible?: boolean;
  sourceUrl?: string | null;
  isDefault?: boolean;
  sortOrder?: number;
}

export interface CalendarEventInput {
  calendarId?: string;
  uid?: string;
  title: string;
  description?: string;
  location?: string;
  url?: string;
  startAt: string;
  endAt?: string;
  allDay?: boolean;
  timezone?: string;
  rrule?: string | null;
  exdates?: string[];
  recurrenceId?: string | null;
  status?: EventStatus;
  color?: string | null;
  reminders?: number[];
  linkedNoteId?: string | null;
  linkedDeck?: string | null;
}

export interface CalendarEventPatch {
  calendarId?: string;
  title?: string;
  description?: string;
  location?: string;
  url?: string;
  startAt?: string;
  endAt?: string;
  allDay?: boolean;
  timezone?: string;
  rrule?: string | null;
  exdates?: string[];
  status?: EventStatus;
  color?: string | null;
  reminders?: number[];
  linkedNoteId?: string | null;
  linkedDeck?: string | null;
}

export interface ListEventsOpts {
  start: string;
  end: string;
  calendarIds?: string[];
  query?: string;
  includeCancelled?: boolean;
  maxOccurrencesPerEvent?: number;
}

export interface IcsImportResult {
  calendar: Calendar;
  created: number;
  updated: number;
  skipped: number;
}

export interface SyncCalendarOpts {
  lookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const VALID_STATUS = new Set<EventStatus>(["confirmed", "tentative", "cancelled"]);
const VALID_SCOPE = new Set<EditScope>(["this", "following", "all"]);
const MAX_NAME_LEN = 120;
const MAX_TITLE_LEN = 500;
const MAX_REMINDERS = 16;

function normalizeColor(raw: unknown, fallback: string): string {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const s = String(raw).trim();
  if (!HEX_COLOR_RE.test(s)) throw new EtudeError(`color must be a #rrggbb hex value, got "${s.slice(0, 24)}"`, 400);
  return s.toLowerCase();
}

function normalizeOptionalColor(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  return normalizeColor(raw, DEFAULT_CALENDAR_COLOR);
}

function normalizeEventUrl(raw: unknown): string {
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

function normalizeReminders(raw: unknown): number[] {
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

function normalizeIsoTimestamp(raw: string, label: string): string {
  const s = String(raw ?? "").trim();
  if (!s) throw new EtudeError(`${label} is required`, 400);
  const ms = parseIsoTimestamp(s);
  if (!Number.isFinite(ms)) throw new EtudeError(`invalid ${label} timestamp: "${s.slice(0, 48)}"`, 400);
  return new Date(ms).toISOString();
}

function normalizeDayKey(raw: string, label: string): string {
  const s = String(raw ?? "").trim();
  const key = /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s;
  if (!isValidDay(key)) throw new EtudeError(`invalid ${label} date (expected YYYY-MM-DD): "${s.slice(0, 48)}"`, 400);
  return key;
}

function normalizeOccurrenceKey(raw: string, allDay: boolean): string {
  return allDay ? normalizeDayKey(raw, "occurrenceKey") : normalizeIsoTimestamp(raw, "occurrenceKey");
}

/** Preserves the master occurrence-key format (day key vs ISO timestamp) even when an override toggles `allDay`. */
function normalizeRecurrenceId(raw: string, fallbackAllDay: boolean): string {
  const s = String(raw ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return normalizeDayKey(s, "recurrenceId");
  if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(s)) return normalizeIsoTimestamp(s, "recurrenceId");
  return normalizeOccurrenceKey(s, fallbackAllDay);
}

function normalizeExdates(raw: unknown, allDay: boolean): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new EtudeError("exdates must be an array", 400);
  const out = new Set<string>();
  for (const x of raw) {
    if (typeof x !== "string" || !x.trim()) continue;
    out.add(normalizeOccurrenceKey(x, allDay));
  }
  return [...out].sort();
}

function defaultTimedStart(day: string, timezone?: string): string {
  const wall = { ...parseDay(day), hour: 9, minute: 0, second: 0 };
  return new Date(wallClockToUtc(wall, normalizeTimezone(timezone, false))).toISOString();
}

function normalizeTimezone(raw: unknown, allDay: boolean): string {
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

function rowToCalendar(r: Row): Calendar {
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

function rowToEvent(r: Row): CalendarEvent {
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

function occurrenceSortMs(occ: CalendarOccurrence): number {
  return occ.allDay ? localDayStartMs(occ.startAt) : Date.parse(occ.startAt);
}

function matchesQuery(ev: CalendarEvent, q: string): boolean {
  const hay = `${ev.title}\n${ev.description}\n${ev.location}\n${ev.url}\n${ev.linkedDeck ?? ""}`.toLowerCase();
  return hay.includes(q);
}

export interface CalendarStoreOpts {
  dayStartHour?: () => number;
  dueByDay?: (deck: string, type: string, cache: Map<string, boolean>) => boolean;
  now?: () => Date;
}

/** Local-first store for calendars, recurring events, `.ics` interop, subscriptions, and due-card forecasts. */
export class CalendarStore {
  private readonly refreshes = new Map<string, symbol>();
  private readonly db: Db;
  private readonly getDayStartHour: () => number;
  private readonly dueByDay: CalendarStoreOpts["dueByDay"];
  private readonly getNow: () => Date;

  constructor(db: Db, opts: CalendarStoreOpts = {}) {
    this.db = db;
    this.getDayStartHour = opts.dayStartHour ?? (() => 4);
    this.dueByDay = opts.dueByDay;
    this.getNow = opts.now ?? (() => new Date());
    ensureCalendarSchema(db);
  }

  private nowIso(): string {
    return this.getNow().toISOString();
  }

  /** Seeds a single default "Personal" calendar on first read/write only when the table is empty. */
  private ensureDefaultCalendar(): Calendar {
    const existing = this.db.get("SELECT * FROM calendars ORDER BY is_default DESC, sort_order ASC, created_at ASC LIMIT 1");
    if (existing) return rowToCalendar(existing);
    const ts = this.nowIso();
    const id = randomUUID();
    this.db.run(
      `INSERT INTO calendars (id, name, color, description, visible, source, source_url, last_synced_at, sync_error, is_default, sort_order, created_at, updated_at)
       VALUES (?, 'Personal', ?, '', 1, 'local', NULL, NULL, NULL, 1, 0, ?, ?)`,
      id,
      DEFAULT_CALENDAR_COLOR,
      ts,
      ts,
    );
    return rowToCalendar(this.db.get("SELECT * FROM calendars WHERE id = ?", id)!);
  }

  // ---------------------------------------------------------------- calendars

  listCalendars(): Calendar[] {
    this.ensureDefaultCalendar();
    return this.db
      .all("SELECT * FROM calendars ORDER BY is_default DESC, sort_order ASC, LOWER(name) ASC, created_at ASC")
      .map(rowToCalendar);
  }

  getCalendar(id: string): Calendar {
    this.ensureDefaultCalendar();
    const row = this.db.get("SELECT * FROM calendars WHERE id = ?", id);
    if (!row) throw new EtudeError(`calendar "${id}" not found`, 404);
    return rowToCalendar(row);
  }

  /** Finds a calendar by id or exact case-insensitive name (convenience for CLI verbs). */
  resolveCalendar(idOrName: string): Calendar {
    this.ensureDefaultCalendar();
    const key = String(idOrName ?? "").trim();
    if (!key) throw new EtudeError("calendar id or name is required", 400);
    const byId = this.db.get("SELECT * FROM calendars WHERE id = ?", key);
    if (byId) return rowToCalendar(byId);
    const byName = this.db.all("SELECT * FROM calendars WHERE LOWER(name) = LOWER(?)", key);
    if (byName.length === 1) return rowToCalendar(byName[0]);
    if (byName.length > 1) throw new EtudeError(`multiple calendars named "${key}"; pass its id instead`, 409);
    throw new EtudeError(`calendar "${key}" not found`, 404);
  }

  defaultCalendar(): Calendar {
    return this.ensureDefaultCalendar();
  }

  createCalendar(input: CreateCalendarInput): Calendar {
    this.ensureDefaultCalendar();
    const name = String(input.name ?? "").trim();
    if (!name || name.length > MAX_NAME_LEN) {
      throw new EtudeError(`calendar name must be 1 to ${MAX_NAME_LEN} characters`, 400);
    }
    const source: CalendarSource = input.source === "ics" ? "ics" : "local";
    let sourceUrl: string | null = null;
    if (source === "ics") {
      if (!input.sourceUrl || typeof input.sourceUrl !== "string") {
        throw new EtudeError("subscribed (.ics) calendar requires sourceUrl", 400);
      }
      sourceUrl = parseSubscriptionUrl(input.sourceUrl).toString();
    } else if (input.sourceUrl) {
      throw new EtudeError("local calendars cannot set sourceUrl", 400);
    }
    const color = normalizeColor(input.color, DEFAULT_CALENDAR_COLOR);
    const description = String(input.description ?? "").trim();
    const visible = input.visible === false ? 0 : 1;
    const isDefault = source === "local" && input.isDefault === true ? 1 : 0;
    const maxOrder = Number(this.db.get<{ m: number | null }>("SELECT MAX(sort_order) AS m FROM calendars")?.m ?? -1);
    const sortOrder = typeof input.sortOrder === "number" && Number.isFinite(input.sortOrder) ? Math.round(input.sortOrder) : maxOrder + 1;
    const ts = this.nowIso();
    const id = randomUUID();

    this.db.tx(() => {
      if (isDefault) this.db.run("UPDATE calendars SET is_default = 0 WHERE is_default = 1");
      this.db.run(
        `INSERT INTO calendars (id, name, color, description, visible, source, source_url, last_synced_at, sync_error, is_default, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?)`,
        id,
        name,
        color,
        description,
        visible,
        source,
        sourceUrl,
        isDefault,
        sortOrder,
        ts,
        ts,
      );
    });
    return this.getCalendar(id);
  }

  updateCalendar(id: string, patch: UpdateCalendarPatch): Calendar {
    // Read inside the transaction: each write below stores every column, also the ones only this read knows.
    return this.db.tx(() => this.writeCalendar(id, patch));
  }

  private writeCalendar(id: string, patch: UpdateCalendarPatch): Calendar {
    const cur = this.getCalendar(id);
    const name = patch.name !== undefined ? String(patch.name).trim() : cur.name;
    if (!name || name.length > MAX_NAME_LEN) {
      throw new EtudeError(`calendar name must be 1 to ${MAX_NAME_LEN} characters`, 400);
    }
    const color = patch.color !== undefined ? normalizeColor(patch.color, cur.color) : cur.color;
    const description = patch.description !== undefined ? String(patch.description).trim() : cur.description;
    const visible = patch.visible !== undefined ? (patch.visible ? 1 : 0) : cur.visible ? 1 : 0;
    const sortOrder = patch.sortOrder !== undefined && Number.isFinite(patch.sortOrder) ? Math.round(patch.sortOrder) : cur.sortOrder;
    let sourceUrl = cur.sourceUrl;
    if (patch.sourceUrl !== undefined) {
      if (cur.source !== "ics") throw new EtudeError("cannot set sourceUrl on a local calendar", 400);
      if (!patch.sourceUrl) throw new EtudeError("subscribed calendar sourceUrl cannot be empty", 400);
      sourceUrl = parseSubscriptionUrl(patch.sourceUrl).toString();
    }
    if (patch.isDefault === true && cur.source !== "local") {
      throw new EtudeError("a subscribed calendar cannot be the default calendar", 400);
    }
    const ts = this.nowIso();

    if (patch.isDefault === true) {
      this.db.run("UPDATE calendars SET is_default = 0 WHERE is_default = 1");
    }
    const nextDefault = patch.isDefault === true ? 1 : cur.isDefault ? 1 : 0;
    this.db.run(
      `UPDATE calendars
       SET name = ?, color = ?, description = ?, visible = ?, source_url = ?, is_default = ?, sort_order = ?, updated_at = ?
       WHERE id = ?`,
      name,
      color,
      description,
      visible,
      sourceUrl,
      nextDefault,
      sortOrder,
      ts,
      id,
    );
    return this.getCalendar(id);
  }

  deleteCalendar(id: string): { ok: true; id: string; deletedEvents: number } {
    return this.db.tx(() => this.removeCalendar(id));
  }

  private removeCalendar(id: string): { ok: true; id: string; deletedEvents: number } {
    const cur = this.getCalendar(id);
    if (cur.source === "local") {
      const locals = Number(this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM calendars WHERE source = 'local'")?.n ?? 0);
      if (locals <= 1) {
        throw new EtudeError("cannot delete the last local calendar", 409);
      }
    }
    const deletedEvents = Number(this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM calendar_events WHERE calendar_id = ?", id)?.n ?? 0);
    this.db.run("DELETE FROM calendars WHERE id = ?", id);
    if (cur.isDefault) {
      const next = this.db.get<{ id: string }>("SELECT id FROM calendars WHERE source = 'local' ORDER BY sort_order ASC, created_at ASC LIMIT 1");
      if (next) this.db.run("UPDATE calendars SET is_default = 1 WHERE id = ?", next.id);
    }
    return { ok: true, id, deletedEvents };
  }

  // ------------------------------------------------------------------- events

  getEvent(id: string): CalendarEvent {
    this.ensureDefaultCalendar();
    const row = this.db.get("SELECT * FROM calendar_events WHERE id = ?", id);
    if (!row) throw new EtudeError(`event "${id}" not found`, 404);
    return rowToEvent(row);
  }

  listRawEvents(opts: { calendarIds?: string[]; includeCancelled?: boolean } = {}): CalendarEvent[] {
    this.ensureDefaultCalendar();
    if (opts.calendarIds && opts.calendarIds.length === 0) return [];
    const clauses: string[] = [];
    const params: string[] = [];
    if (opts.calendarIds?.length) {
      clauses.push(`calendar_id IN (${opts.calendarIds.map(() => "?").join(",")})`);
      params.push(...opts.calendarIds);
    }
    if (!opts.includeCancelled) clauses.push("status != 'cancelled'");
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    return this.db.all(`SELECT * FROM calendar_events ${where} ORDER BY start_at ASC, title ASC`, ...params).map(rowToEvent);
  }

  /** Lists expanded event occurrences overlapping `[start, end)` with override merging and optional search query. */
  listEvents(opts: ListEventsOpts): CalendarOccurrence[] {
    this.ensureDefaultCalendar();
    const bounds = resolveQueryRange(opts.start, opts.end);
    if (opts.calendarIds && opts.calendarIds.length === 0) return [];

    const calClause = opts.calendarIds?.length
      ? ` AND calendar_id IN (${opts.calendarIds.map(() => "?").join(",")})`
      : "";
    const calParams = opts.calendarIds?.length ? opts.calendarIds : [];
    const statusClause = opts.includeCancelled ? "" : " AND status != 'cancelled'";
    const rangeStartIso = new Date(bounds.rangeStartMs).toISOString();
    const rangeEndIso = new Date(bounds.rangeEndMs).toISOString();

    // Load recurring masters + overrides (including cancelled/moved ones for suppression) via partial index,
    // and push date-window overlap filtering into indexed SQL queries for plain non-recurring events.
    const recurringRows = this.db.all(
      `SELECT * FROM calendar_events WHERE (rrule IS NOT NULL OR recurrence_id IS NOT NULL)${calClause}`,
      ...calParams,
    );
    const allDayRows = this.db.all(
      `SELECT * FROM calendar_events WHERE rrule IS NULL AND recurrence_id IS NULL AND all_day = 1 AND end_at > ? AND start_at < ?${statusClause}${calClause}`,
      bounds.startDay,
      bounds.endDay,
      ...calParams,
    );
    const timedRows = this.db.all(
      `SELECT * FROM calendar_events WHERE rrule IS NULL AND recurrence_id IS NULL AND all_day = 0 AND end_at >= ? AND start_at < ?${statusClause}${calClause}`,
      rangeStartIso,
      rangeEndIso,
      ...calParams,
    );
    const rows = [...recurringRows, ...allDayRows, ...timedRows].map(rowToEvent);

    const mastersByKey = new Map<string, CalendarEvent>();
    const overrideKeys = new Set<string>();
    for (const ev of rows) {
      if (ev.recurrenceId) {
        overrideKeys.add(`${ev.calendarId}\0${ev.uid}\0${ev.recurrenceId}`);
      } else if (ev.rrule) {
        mastersByKey.set(`${ev.calendarId}\0${ev.uid}`, ev);
      }
    }

    const q = opts.query ? opts.query.trim().toLowerCase() : "";
    const out: CalendarOccurrence[] = [];

    for (const ev of rows) {
      if (ev.status === "cancelled" && !opts.includeCancelled) continue;

      if (ev.recurrenceId) {
        // Override row replaces one occurrence of its master.
        const overlaps = ev.allDay
          ? ev.endAt > bounds.startDay && ev.startAt < bounds.endDay
          : (() => {
              const s = Date.parse(ev.startAt);
              const e = Date.parse(ev.endAt);
              return e === s ? s >= bounds.rangeStartMs && s < bounds.rangeEndMs : e > bounds.rangeStartMs && s < bounds.rangeEndMs;
            })();
        if (!overlaps) continue;
        if (q && !matchesQuery(ev, q)) continue;
        const master = mastersByKey.get(`${ev.calendarId}\0${ev.uid}`);
        out.push({
          ...ev,
          masterId: master ? master.id : ev.id,
          occurrenceKey: ev.recurrenceId,
          isRecurring: true,
          isOverride: true,
        });
        continue;
      }

      if (!ev.rrule) {
        const overlaps = ev.allDay
          ? ev.endAt > bounds.startDay && ev.startAt < bounds.endDay
          : (() => {
              const s = Date.parse(ev.startAt);
              const e = Date.parse(ev.endAt);
              return e === s ? s >= bounds.rangeStartMs && s < bounds.rangeEndMs : e > bounds.rangeStartMs && s < bounds.rangeEndMs;
            })();
        if (!overlaps) continue;
        if (q && !matchesQuery(ev, q)) continue;
        out.push({
          ...ev,
          masterId: ev.id,
          occurrenceKey: ev.startAt,
          isRecurring: false,
          isOverride: false,
        });
        continue;
      }

      if (q && !matchesQuery(ev, q)) continue;
      const slots = expandRRule(ev, opts.start, opts.end, { maxOccurrences: opts.maxOccurrencesPerEvent });
      for (const slot of slots) {
        if (overrideKeys.has(`${ev.calendarId}\0${ev.uid}\0${slot.occurrenceKey}`)) continue;
        out.push({
          ...ev,
          startAt: slot.startAt,
          endAt: slot.endAt,
          masterId: ev.id,
          occurrenceKey: slot.occurrenceKey,
          isRecurring: true,
          isOverride: false,
        });
      }
    }

    return out.sort((a, b) => {
      const diff = occurrenceSortMs(a) - occurrenceSortMs(b);
      if (diff !== 0) return diff;
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      const tc = a.title.localeCompare(b.title, "en");
      if (tc !== 0) return tc;
      return a.id.localeCompare(b.id, "en");
    });
  }

  private normalizeStartEnd(startRaw: string, endRaw: string | undefined, allDay: boolean): { startAt: string; endAt: string } {
    if (allDay) {
      const startAt = normalizeDayKey(startRaw, "startAt");
      if (endRaw === undefined || endRaw === "") {
        return { startAt, endAt: addDays(startAt, 1) };
      }
      const endAt = normalizeDayKey(endRaw, "endAt");
      if (endAt < startAt) throw new EtudeError("event endAt must be on or after startAt", 400);
      // Exclusive end convention: passing endAt === startAt yields a 1-day event ending on startAt + 1.
      return { startAt, endAt: endAt === startAt ? addDays(startAt, 1) : endAt };
    }
    const startAt = normalizeIsoTimestamp(startRaw, "startAt");
    if (endRaw === undefined || endRaw === "") {
      return { startAt, endAt: new Date(Date.parse(startAt) + 3_600_000).toISOString() };
    }
    const endAt = normalizeIsoTimestamp(endRaw, "endAt");
    if (Date.parse(endAt) < Date.parse(startAt)) {
      throw new EtudeError("event endAt must be on or after startAt", 400);
    }
    return { startAt, endAt };
  }

  createEvent(input: CalendarEventInput): CalendarEvent {
    const cal = input.calendarId ? this.getCalendar(input.calendarId) : this.ensureDefaultCalendar();
    const title = String(input.title ?? "").trim();
    if (!title || title.length > MAX_TITLE_LEN) {
      throw new EtudeError(`event title must be 1 to ${MAX_TITLE_LEN} characters`, 400);
    }
    const allDay = Boolean(input.allDay ?? (/^\d{4}-\d{2}-\d{2}$/.test(String(input.startAt ?? "").trim())));
    const { startAt, endAt } = this.normalizeStartEnd(input.startAt, input.endAt, allDay);
    const timezone = normalizeTimezone(input.timezone, allDay);
    const rrule = normalizeRRule(input.rrule);
    const exdates = normalizeExdates(input.exdates, allDay);
    const recurrenceId = input.recurrenceId ? normalizeRecurrenceId(input.recurrenceId, allDay) : null;
    if (recurrenceId && rrule) throw new EtudeError("an override event (recurrenceId) cannot carry an rrule", 400);
    const status: EventStatus = input.status ?? "confirmed";
    if (!VALID_STATUS.has(status)) throw new EtudeError(`invalid event status: "${status}"`, 400);
    const color = normalizeOptionalColor(input.color);
    const reminders = normalizeReminders(input.reminders);
    const description = String(input.description ?? "");
    const location = String(input.location ?? "").trim();
    const url = normalizeEventUrl(input.url);
    const linkedNoteId = input.linkedNoteId ? String(input.linkedNoteId).trim() : null;
    const linkedDeck = input.linkedDeck ? String(input.linkedDeck).trim() : null;

    const id = randomUUID();
    const uid = input.uid && String(input.uid).trim() ? String(input.uid).trim() : `${id}@etude.study`;
    const ts = this.nowIso();

    this.db.run(
      `INSERT INTO calendar_events (
        id, calendar_id, uid, title, description, location, url,
        start_at, end_at, all_day, timezone, rrule, exdates, recurrence_id,
        status, color, reminders, linked_note_id, linked_deck, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      cal.id,
      uid,
      title,
      description,
      location,
      url,
      startAt,
      endAt,
      allDay ? 1 : 0,
      timezone,
      rrule,
      JSON.stringify(exdates),
      recurrenceId,
      status,
      color,
      JSON.stringify(reminders),
      linkedNoteId,
      linkedDeck,
      ts,
      ts,
    );
    return this.getEvent(id);
  }

  private findMaster(calendarId: string, uid: string): CalendarEvent | null {
    const row = this.db.get(
      "SELECT * FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id IS NULL LIMIT 1",
      calendarId,
      uid,
    );
    return row ? rowToEvent(row) : null;
  }

  private writeEventRow(target: CalendarEvent, patch: CalendarEventPatch, opts: { allowRRule?: boolean } = {}): CalendarEvent {
    const calendarId = patch.calendarId !== undefined ? this.getCalendar(patch.calendarId).id : target.calendarId;
    const title = patch.title !== undefined ? String(patch.title).trim() : target.title;
    if (!title || title.length > MAX_TITLE_LEN) {
      throw new EtudeError(`event title must be 1 to ${MAX_TITLE_LEN} characters`, 400);
    }
    const allDay = patch.allDay !== undefined ? Boolean(patch.allDay) : target.allDay;
    let nextStartRaw = patch.startAt ?? target.startAt;
    let nextEndRaw = patch.endAt;
    if (patch.allDay !== undefined && patch.allDay !== target.allDay) {
      if (allDay) {
        if (patch.startAt === undefined) nextStartRaw = localDayKey(new Date(target.startAt));
        if (patch.endAt === undefined) nextEndRaw = addDays(nextStartRaw.slice(0, 10), 1);
      } else {
        if (patch.startAt === undefined) nextStartRaw = defaultTimedStart(target.startAt, patch.timezone);
      }
    } else if (nextEndRaw === undefined) {
      if (patch.startAt !== undefined) {
        // Keep existing duration when moving start without passing end.
        if (allDay) {
          const span = Math.max(1, diffDays(target.startAt, target.endAt));
          nextEndRaw = addDays(normalizeDayKey(nextStartRaw, "startAt"), span);
        } else {
          const spanMs = Math.max(0, Date.parse(target.endAt) - Date.parse(target.startAt));
          nextEndRaw = new Date(Date.parse(normalizeIsoTimestamp(nextStartRaw, "startAt")) + spanMs).toISOString();
        }
      } else {
        nextEndRaw = target.endAt;
      }
    }
    const { startAt, endAt } = this.normalizeStartEnd(nextStartRaw, nextEndRaw, allDay);
    const timezone = patch.timezone !== undefined ? normalizeTimezone(patch.timezone, allDay) : allDay ? "" : target.timezone;
    const rrule = opts.allowRRule === false ? null : patch.rrule !== undefined ? normalizeRRule(patch.rrule) : target.rrule;
    const exdates = patch.exdates !== undefined ? normalizeExdates(patch.exdates, allDay) : patch.allDay !== undefined && patch.allDay !== target.allDay ? [] : target.exdates;
    const status: EventStatus = patch.status !== undefined ? patch.status : target.status;
    if (!VALID_STATUS.has(status)) throw new EtudeError(`invalid event status: "${status}"`, 400);
    const color = patch.color !== undefined ? normalizeOptionalColor(patch.color) : target.color;
    const reminders = patch.reminders !== undefined ? normalizeReminders(patch.reminders) : target.reminders;
    const description = patch.description !== undefined ? String(patch.description) : target.description;
    const location = patch.location !== undefined ? String(patch.location).trim() : target.location;
    const url = patch.url !== undefined ? normalizeEventUrl(patch.url) : target.url;
    const linkedNoteId = patch.linkedNoteId !== undefined ? (patch.linkedNoteId ? String(patch.linkedNoteId).trim() : null) : target.linkedNoteId;
    const linkedDeck = patch.linkedDeck !== undefined ? (patch.linkedDeck ? String(patch.linkedDeck).trim() : null) : target.linkedDeck;
    const ts = this.nowIso();

    this.db.run(
      `UPDATE calendar_events
       SET calendar_id = ?, title = ?, description = ?, location = ?, url = ?,
           start_at = ?, end_at = ?, all_day = ?, timezone = ?, rrule = ?, exdates = ?,
           status = ?, color = ?, reminders = ?, linked_note_id = ?, linked_deck = ?, updated_at = ?
       WHERE id = ?`,
      calendarId,
      title,
      description,
      location,
      url,
      startAt,
      endAt,
      allDay ? 1 : 0,
      timezone,
      rrule,
      JSON.stringify(exdates),
      status,
      color,
      JSON.stringify(reminders),
      linkedNoteId,
      linkedDeck,
      ts,
      target.id,
    );
    return this.getEvent(target.id);
  }

  private moveExceptions(source: CalendarEvent, next: CalendarEvent, patch: CalendarEventPatch, split?: string): CalendarEvent {
    if (!next.rrule) {
      this.db.run("DELETE FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id >= ?", source.calendarId, source.uid, split ?? "");
      return next;
    }
    if (split) {
      // Only the boundary override is replaced by the new master.
      this.db.run("DELETE FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id = ?", source.calendarId, source.uid, split);
    } else if (source.calendarId === next.calendarId && source.startAt === next.startAt && source.timezone === next.timezone) {
      return next;
    }

    const overrides = this.db.all(
      "SELECT * FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id > ?",
      source.calendarId, source.uid, split ?? "",
    ).map(rowToEvent);
    const { exdates, shift } = exceptionShift(source, next, overrides, patch, split);
    for (const override of overrides) {
      const key = shift(override.recurrenceId!);
      // Overrides with independent times retain them; metadata-only overrides follow the series.
      if (override.startAt === override.recurrenceId && key !== override.startAt) {
        this.writeEventRow(override, { startAt: key, allDay: next.allDay, timezone: next.timezone });
      }
      this.db.run(
        "UPDATE calendar_events SET calendar_id = ?, uid = ?, recurrence_id = ?, updated_at = ? WHERE id = ?",
        next.calendarId, next.uid, key, this.nowIso(), override.id,
      );
    }
    return exdates.length ? this.writeEventRow(next, { exdates: exdates.map(shift) }) : next;
  }

  /**
   * Updates an event. On a recurring series, `scope` selects:
   * - `"all"`: update the master row (preserving past dates via delta shift when `occurrenceKey` is passed).
   * - `"this"`: create or update the single-instance override row for `occurrenceKey`.
   * - `"following"`: truncate the master before `occurrenceKey` with `UNTIL`, and start a new series at `occurrenceKey`.
   */
  updateEvent(id: string, patch: CalendarEventPatch, scope: EditScope = "all", occurrenceKey?: string): CalendarEvent {
    // Read inside the transaction: a write stores every column, so a stale read would undo someone else's edit.
    return this.db.tx(() => this.editEvent(id, patch, scope, occurrenceKey));
  }

  private editEvent(id: string, patch: CalendarEventPatch, scope: EditScope, occurrenceKey?: string): CalendarEvent {
    if (!VALID_SCOPE.has(scope)) throw new EtudeError(`scope must be "this", "following", or "all"`, 400);
    const target = this.getEvent(id);

    // Editing an override row.
    if (target.recurrenceId) {
      const master = this.findMaster(target.calendarId, target.uid);
      if (scope === "this" || !master) {
        const destCalId = patch.calendarId !== undefined ? this.getCalendar(patch.calendarId).id : target.calendarId;
        if (destCalId !== target.calendarId) {
          return this.db.tx(() => {
            if (master && !master.exdates.includes(target.recurrenceId!)) {
              const nextEx = [...master.exdates, target.recurrenceId!].sort();
              this.db.run("UPDATE calendar_events SET exdates = ?, updated_at = ? WHERE id = ?", JSON.stringify(nextEx), this.nowIso(), master.id);
            }
            this.writeEventRow(target, patch, { allowRRule: false });
            const freshUid = `${randomUUID()}@etude.study`;
            this.db.run("UPDATE calendar_events SET uid = ?, recurrence_id = NULL, rrule = NULL WHERE id = ?", freshUid, target.id);
            return this.getEvent(target.id);
          });
        }
        return this.writeEventRow(target, patch, { allowRRule: false });
      }
      return this.editEvent(master.id, patch, scope, occurrenceKey ?? target.recurrenceId);
    }

    // Non-recurring event.
    if (!target.rrule) {
      return this.writeEventRow(target, patch);
    }

    // Recurring master event.
    if (scope === "all") {
      return this.db.tx(() => {
        const effectivePatch: CalendarEventPatch = { ...patch };
        if (occurrenceKey && (patch.startAt !== undefined || patch.endAt !== undefined) && (patch.allDay === undefined || patch.allDay === target.allDay)) {
          const occKey = normalizeOccurrenceKey(occurrenceKey, target.allDay);
          if (target.allDay) {
            const masterSpan = Math.max(1, diffDays(target.startAt, target.endAt));
            const newOccStart = patch.startAt !== undefined ? normalizeDayKey(patch.startAt, "startAt") : occKey;
            const newOccEnd = patch.endAt !== undefined ? normalizeDayKey(patch.endAt, "endAt") : addDays(newOccStart, masterSpan);
            const deltaDays = diffDays(occKey, newOccStart);
            const newSpan = Math.max(1, diffDays(newOccStart, newOccEnd === newOccStart ? addDays(newOccStart, 1) : newOccEnd));
            effectivePatch.startAt = addDays(target.startAt, deltaDays);
            effectivePatch.endAt = addDays(effectivePatch.startAt, newSpan);
          } else {
            const masterStartMs = Date.parse(target.startAt);
            const masterSpanMs = Math.max(0, Date.parse(target.endAt) - masterStartMs);
            const newOccStart = patch.startAt !== undefined ? normalizeIsoTimestamp(patch.startAt, "startAt") : occKey;
            const newOccStartMs = Date.parse(newOccStart);
            const newOccEndMs = patch.endAt !== undefined ? Date.parse(normalizeIsoTimestamp(patch.endAt, "endAt")) : newOccStartMs + masterSpanMs;
            if (newOccEndMs < newOccStartMs) throw new EtudeError("event endAt must be on or after startAt", 400);
            const nextZone = patch.timezone !== undefined ? normalizeTimezone(patch.timezone, false) : target.timezone;
            effectivePatch.startAt = shiftedOccurrence(target.startAt, occKey, newOccStart, target.timezone, nextZone);
            effectivePatch.endAt = new Date(Date.parse(effectivePatch.startAt) + (newOccEndMs - newOccStartMs)).toISOString();
          }
        }
        const updated = this.writeEventRow(target, effectivePatch);
        return this.moveExceptions(target, updated, patch);
      });
    }

    if (!occurrenceKey) throw new EtudeError(`occurrenceKey is required when scope is "${scope}"`, 400);
    const occKey = normalizeOccurrenceKey(occurrenceKey, target.allDay);

    if (scope === "this") {
      return this.db.tx(() => {
        const destCalId = patch.calendarId !== undefined ? this.getCalendar(patch.calendarId).id : target.calendarId;
        const movingCalendar = destCalId !== target.calendarId;
        if (movingCalendar) {
          if (!target.exdates.includes(occKey)) {
            const nextEx = [...target.exdates, occKey].sort();
            this.db.run("UPDATE calendar_events SET exdates = ?, updated_at = ? WHERE id = ?", JSON.stringify(nextEx), this.nowIso(), target.id);
          }
        } else if (target.exdates.includes(occKey)) {
          // Remove from exdates if previously excluded so the new override becomes visible.
          const nextEx = target.exdates.filter((x) => x !== occKey);
          this.db.run("UPDATE calendar_events SET exdates = ?, updated_at = ? WHERE id = ?", JSON.stringify(nextEx), this.nowIso(), target.id);
        }
        const existingRow = this.db.get(
          "SELECT * FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id = ? LIMIT 1",
          target.calendarId,
          target.uid,
          occKey,
        );
        if (existingRow) {
          this.writeEventRow(rowToEvent(existingRow), patch, { allowRRule: false });
          if (movingCalendar) {
            const freshUid = `${randomUUID()}@etude.study`;
            this.db.run("UPDATE calendar_events SET uid = ?, recurrence_id = NULL, rrule = NULL WHERE id = ?", freshUid, existingRow.id);
          }
          return this.getEvent(existingRow.id);
        }
        const defaultEnd = target.allDay
          ? addDays(occKey, Math.max(1, diffDays(target.startAt, target.endAt)))
          : new Date(Date.parse(occKey) + Math.max(0, Date.parse(target.endAt) - Date.parse(target.startAt))).toISOString();
        const nextAllDay = patch.allDay !== undefined ? Boolean(patch.allDay) : target.allDay;
        let nextStart = patch.startAt;
        let nextEnd = patch.endAt;
        if (nextStart === undefined) {
          nextStart = nextAllDay === target.allDay
            ? occKey
            : nextAllDay
              ? localDayKey(new Date(occKey))
              : defaultTimedStart(occKey, patch.timezone);
        }
        if (nextEnd === undefined) {
          nextEnd = nextAllDay === target.allDay
            ? patch.startAt !== undefined
              ? nextAllDay
                ? addDays(normalizeDayKey(nextStart, "startAt"), Math.max(1, diffDays(target.startAt, target.endAt)))
                : new Date(Date.parse(normalizeIsoTimestamp(nextStart, "startAt")) + Math.max(0, Date.parse(target.endAt) - Date.parse(target.startAt))).toISOString()
              : defaultEnd
            : nextAllDay
              ? addDays(nextStart.slice(0, 10), 1)
              : undefined;
        }
        return this.createEvent({
          calendarId: destCalId,
          uid: movingCalendar ? undefined : target.uid,
          title: patch.title ?? target.title,
          description: patch.description ?? target.description,
          location: patch.location ?? target.location,
          url: patch.url ?? target.url,
          startAt: nextStart,
          endAt: nextEnd,
          allDay: nextAllDay,
          timezone: patch.timezone !== undefined ? patch.timezone : nextAllDay ? "" : target.timezone,
          rrule: null,
          exdates: [],
          recurrenceId: movingCalendar ? null : occKey,
          status: patch.status ?? target.status,
          color: patch.color !== undefined ? patch.color : target.color,
          reminders: patch.reminders ?? target.reminders,
          linkedNoteId: patch.linkedNoteId !== undefined ? patch.linkedNoteId : target.linkedNoteId,
          linkedDeck: patch.linkedDeck !== undefined ? patch.linkedDeck : target.linkedDeck,
        });
      });
    }

    // scope === "following"
    const isAtOrBeforeStart = target.allDay ? occKey <= target.startAt : Date.parse(occKey) <= Date.parse(target.startAt);
    if (isAtOrBeforeStart) {
      return this.editEvent(target.id, patch, "all", occKey);
    }

    return this.db.tx(() => {
      const { truncated, keptExdates } = precedingSeries(target, occKey);
      const ts = this.nowIso();

      this.db.run(
        "UPDATE calendar_events SET rrule = ?, exdates = ?, updated_at = ? WHERE id = ?",
        truncated,
        JSON.stringify(keptExdates),
        ts,
        target.id,
      );
      const nextRRule = followingRule(target, occKey, patch);

      const nextAllDay = patch.allDay !== undefined ? Boolean(patch.allDay) : target.allDay;
      const defaultStart = nextAllDay === target.allDay
        ? occKey
        : nextAllDay
          ? localDayKey(new Date(occKey))
          : defaultTimedStart(occKey, patch.timezone);
      const nextStart = patch.startAt ?? defaultStart;
      const nextEnd =
        patch.endAt ??
        (nextAllDay === target.allDay
          ? nextAllDay
            ? addDays(normalizeDayKey(nextStart, "startAt"), Math.max(1, diffDays(target.startAt, target.endAt)))
            : new Date(Date.parse(normalizeIsoTimestamp(nextStart, "startAt")) + Math.max(0, Date.parse(target.endAt) - Date.parse(target.startAt))).toISOString()
          : undefined);

      const next = this.createEvent({
        calendarId: patch.calendarId ?? target.calendarId,
        title: patch.title ?? target.title,
        description: patch.description ?? target.description,
        location: patch.location ?? target.location,
        url: patch.url ?? target.url,
        startAt: nextStart,
        endAt: nextEnd,
        allDay: nextAllDay,
        timezone: patch.timezone !== undefined ? patch.timezone : nextAllDay ? "" : target.timezone,
        rrule: nextRRule,
        exdates: patch.exdates,
        status: patch.status ?? target.status,
        color: patch.color !== undefined ? patch.color : target.color,
        reminders: patch.reminders ?? target.reminders,
        linkedNoteId: patch.linkedNoteId !== undefined ? patch.linkedNoteId : target.linkedNoteId,
        linkedDeck: patch.linkedDeck !== undefined ? patch.linkedDeck : target.linkedDeck,
      });
      return this.moveExceptions(target, next, patch, occKey);
    });
  }

  /** Deletes an event (or one/following occurrences of a recurring series). */
  deleteEvent(id: string, scope: EditScope = "all", occurrenceKey?: string): { ok: true; deleted: number; scope: EditScope } {
    return this.db.tx(() => this.removeEvent(id, scope, occurrenceKey));
  }

  private removeEvent(id: string, scope: EditScope, occurrenceKey?: string): { ok: true; deleted: number; scope: EditScope } {
    if (!VALID_SCOPE.has(scope)) throw new EtudeError(`scope must be "this", "following", or "all"`, 400);
    const target = this.getEvent(id);

    if (target.recurrenceId) {
      const master = this.findMaster(target.calendarId, target.uid);
      if (scope === "this" || !master) {
        return this.db.tx(() => {
          this.db.run("DELETE FROM calendar_events WHERE id = ?", target.id);
          // Also exclude the occurrence on the master so it does not reappear.
          if (master && !master.exdates.includes(target.recurrenceId!)) {
            const nextEx = [...master.exdates, target.recurrenceId!].sort();
            this.db.run("UPDATE calendar_events SET exdates = ?, updated_at = ? WHERE id = ?", JSON.stringify(nextEx), this.nowIso(), master.id);
          }
          return { ok: true, deleted: 1, scope };
        });
      }
      return this.removeEvent(master.id, scope, occurrenceKey ?? target.recurrenceId);
    }

    if (!target.rrule || scope === "all") {
      return this.db.tx(() => {
        const res = this.db.run("DELETE FROM calendar_events WHERE calendar_id = ? AND uid = ?", target.calendarId, target.uid);
        return { ok: true, deleted: Number(res.changes ?? 1), scope: target.rrule ? "all" : scope };
      });
    }

    if (!occurrenceKey) throw new EtudeError(`occurrenceKey is required when scope is "${scope}"`, 400);
    const occKey = normalizeOccurrenceKey(occurrenceKey, target.allDay);

    if (scope === "this") {
      return this.db.tx(() => {
        this.db.run(
          "DELETE FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id = ?",
          target.calendarId,
          target.uid,
          occKey,
        );
        const nextEx = [...new Set([...target.exdates, occKey])].sort();
        this.db.run("UPDATE calendar_events SET exdates = ?, updated_at = ? WHERE id = ?", JSON.stringify(nextEx), this.nowIso(), target.id);
        return { ok: true, deleted: 1, scope: "this" };
      });
    }

    // scope === "following"
    const isAtOrBeforeStart = target.allDay ? occKey <= target.startAt : Date.parse(occKey) <= Date.parse(target.startAt);
    if (isAtOrBeforeStart) {
      return this.removeEvent(target.id, "all");
    }
    return this.db.tx(() => {
      const { truncated, keptExdates: keptEx } = precedingSeries(target, occKey);
      this.db.run(
        "UPDATE calendar_events SET rrule = ?, exdates = ?, updated_at = ? WHERE id = ?",
        truncated,
        JSON.stringify(keptEx),
        this.nowIso(),
        target.id,
      );
      const removedOverrides = this.db.run(
        "DELETE FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id IS NOT NULL AND recurrence_id >= ?",
        target.calendarId,
        target.uid,
        occKey,
      );
      return { ok: true, deleted: 1 + Number(removedOverrides.changes ?? 0), scope: "following" };
    });
  }

  // ----------------------------------------------------------- .ics & sync

  /** Idempotently imports an RFC 5545 `.ics` document by upserting on `(calendar_id, uid, recurrence_id)`. */
  importIcs(opts: { calendarId?: string; calendarName?: string; color?: string; ics: string }): IcsImportResult {
    if (typeof opts.ics !== "string" || !opts.ics.trim()) {
      throw new EtudeError("ics content cannot be empty", 400);
    }
    const parsed = parseIcs(opts.ics);
    let cal: Calendar;
    if (opts.calendarId) {
      cal = this.getCalendar(opts.calendarId);
    } else if (opts.calendarName?.trim()) {
      cal = this.createCalendar({
        name: opts.calendarName.trim(),
        color: opts.color,
        description: parsed.description ?? "",
      });
    } else {
      cal = this.ensureDefaultCalendar();
    }
    return this.upsertParsedIcs(cal, parsed);
  }

  private upsertParsedIcs(cal: Calendar, parsed: ParsedIcsCalendar, opts: { pruneMissing?: boolean } = {}): IcsImportResult {
    let created = 0;
    let updated = 0;
    let skipped = 0;
    const ts = this.nowIso();
    const eventKey = (uid: string, recurrenceId: string | null) =>
      `${uid.length}:${uid}:${recurrenceId === null ? "M" : `O:${recurrenceId}`}`;
    const seenKeys = new Set<string>();

    this.db.tx(() => {
      for (const ev of parsed.events) {
        seenKeys.add(eventKey(ev.uid, ev.recurrenceId ?? null));
        let rrule: string | null = null;
        if (ev.rrule) {
          try {
            rrule = ev.recurrenceId ? null : normalizeRRule(ev.rrule);
          } catch {
            // Preserve the event as non-recurring if the feed carries an unsupported/malformed RRULE clause.
            rrule = null;
          }
        }
        const existing = ev.recurrenceId
          ? this.db.get(
              "SELECT * FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id = ? LIMIT 1",
              cal.id,
              ev.uid,
              ev.recurrenceId,
            )
          : this.db.get(
              "SELECT * FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id IS NULL LIMIT 1",
              cal.id,
              ev.uid,
            );

        const title = ev.title.slice(0, MAX_TITLE_LEN);
        const exJson = JSON.stringify(ev.exdates);
        const remJson = JSON.stringify(ev.reminders.slice(0, MAX_REMINDERS));
        const allDayInt = ev.allDay ? 1 : 0;

        if (existing) {
          // A UTC `Z` export of a floating/empty-timezone event round-trips without a spurious update.
          const nextTz = ev.timezone === "UTC" && existing.timezone === "" ? "" : ev.timezone;
          const same =
            existing.title === title &&
            existing.description === ev.description &&
            existing.location === ev.location &&
            existing.url === ev.url &&
            existing.start_at === ev.startAt &&
            existing.end_at === ev.endAt &&
            Number(existing.all_day) === allDayInt &&
            existing.timezone === nextTz &&
            (existing.rrule ?? null) === rrule &&
            existing.exdates === exJson &&
            existing.status === ev.status &&
            (existing.color ?? null) === ev.color &&
            existing.reminders === remJson;
          if (same) {
            skipped++;
            continue;
          }
          this.db.run(
            `UPDATE calendar_events
             SET title = ?, description = ?, location = ?, url = ?,
                 start_at = ?, end_at = ?, all_day = ?, timezone = ?,
                 rrule = ?, exdates = ?, status = ?, color = ?, reminders = ?, updated_at = ?
             WHERE id = ?`,
            title,
            ev.description,
            ev.location,
            ev.url,
            ev.startAt,
            ev.endAt,
            allDayInt,
            nextTz,
            rrule,
            exJson,
            ev.status,
            ev.color,
            remJson,
            ts,
            existing.id,
          );
          updated++;
        } else {
          this.db.run(
            `INSERT INTO calendar_events (
              id, calendar_id, uid, title, description, location, url,
              start_at, end_at, all_day, timezone, rrule, exdates, recurrence_id,
              status, color, reminders, linked_note_id, linked_deck, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
            randomUUID(),
            cal.id,
            ev.uid,
            title,
            ev.description,
            ev.location,
            ev.url,
            ev.startAt,
            ev.endAt,
            allDayInt,
            ev.timezone,
            rrule,
            exJson,
            ev.recurrenceId,
            ev.status,
            ev.color,
            remJson,
            ts,
            ts,
          );
          created++;
        }
      }
      if (opts.pruneMissing) {
        const rows = this.db.all<{ id: string; uid: string; recurrence_id: string | null; tracked: number }>(
          `SELECT e.id, e.uid, e.recurrence_id, f.event_id IS NOT NULL AS tracked
             FROM calendar_events e LEFT JOIN calendar_feed_events f ON f.event_id=e.id AND f.calendar_id=e.calendar_id
            WHERE e.calendar_id = ?`,
          cal.id,
        );
        for (const row of rows) {
          const seen = seenKeys.has(eventKey(row.uid, row.recurrence_id));
          if (seen && !row.tracked) {
            this.db.run("INSERT OR REPLACE INTO calendar_feed_events(event_id,calendar_id) VALUES(?,?)", row.id, cal.id);
          } else if (!seen && row.tracked) {
            this.db.run("DELETE FROM calendar_events WHERE id = ?", row.id);
          }
        }
      }
    });

    return { calendar: this.getCalendar(cal.id), created, updated, skipped };
  }

  exportIcs(opts: { calendarId?: string; calendarIds?: string[] } = {}): string {
    const ids = opts.calendarIds?.length ? opts.calendarIds : opts.calendarId ? [opts.calendarId] : null;
    const calendars = ids ? ids.map((id) => this.getCalendar(id)) : this.listCalendars();
    const events = this.listRawEvents({
      calendarIds: calendars.map((c) => c.id),
      includeCancelled: true,
    });
    return exportCalendarIcs(calendars, events, { now: this.getNow() });
  }

  /** Subscribes to an external `.ics` / `webcal://` URL and optionally fetches immediately. */
  async subscribe(
    input: { url: string; name?: string; color?: string; description?: string },
    opts: SyncCalendarOpts & { sync?: boolean } = {},
  ): Promise<{ calendar: Calendar; created: number; updated: number; skipped: number }> {
    const normalized = parseSubscriptionUrl(normalizeSubscriptionUrl(input.url)).toString();
    const fallbackName = (() => {
      try {
        return new URL(normalized).hostname;
      } catch {
        return "Subscribed calendar";
      }
    })();
    const cal = this.createCalendar({
      name: input.name?.trim() || fallbackName,
      color: input.color,
      description: input.description ?? "",
      source: "ics",
      sourceUrl: normalized,
    });
    if (opts.sync === false) {
      return { calendar: cal, created: 0, updated: 0, skipped: 0 };
    }
    const res = await this.syncSubscribedCalendar(cal.id, opts, !input.name?.trim());
    return res;
  }

  /** Fetches a subscribed `.ics` calendar feed with SSRF checks and upserts its events idempotently. */
  async syncSubscribedCalendar(
    id: string,
    opts: SyncCalendarOpts = {},
    adoptFeedName = false,
  ): Promise<IcsImportResult> {
    const cal = this.getCalendar(id);
    if (cal.source !== "ics" || !cal.sourceUrl) {
      throw new EtudeError(`calendar "${cal.name}" is not an .ics subscription`, 400);
    }
    const refresh = Symbol();
    this.refreshes.set(id, refresh);
    try {
      const text = await fetchSubscribedIcs(cal.sourceUrl, opts);
      const superseded = () => {
        if (this.refreshes.get(id) !== refresh || this.getCalendar(id).sourceUrl !== cal.sourceUrl) {
          throw new EtudeError("calendar refresh superseded", 409);
        }
      };
      superseded();
      if (!text.trim()) throw new EtudeError("ics content cannot be empty", 400);
      const parsed = parseIcs(text, { requireComplete: true });
      return this.db.tx(() => {
        superseded();
        const current = this.getCalendar(id);
        const result = this.upsertParsedIcs(current, parsed, { pruneMissing: true });
        const ts = this.nowIso();
        const nextName = adoptFeedName && parsed.name && current.name === cal.name ? parsed.name.slice(0, MAX_NAME_LEN) : current.name;
        this.db.run(
          "UPDATE calendars SET name = ?, last_synced_at = ?, sync_error = NULL, updated_at = ? WHERE id = ?",
          nextName,
          ts,
          ts,
          cal.id,
        );
        return { ...result, calendar: this.getCalendar(cal.id) };
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (this.refreshes.get(id) === refresh) {
        this.db.run("UPDATE calendars SET sync_error = ?, updated_at = ? WHERE id = ? AND source_url = ?", msg.slice(0, 500), this.nowIso(), cal.id, cal.sourceUrl);
      }
      throw err;
    } finally {
      if (this.refreshes.get(id) === refresh) this.refreshes.delete(id);
    }
  }

  // --------------------------------------------------------- review forecast

  /**
   * Counts active, non-suspended studied FSRS/scheduled cards (`state != 0`) due per local study day
   * across `[startDay, endDay]` (inclusive). Overdue cards roll onto today, matching Etude's study queue.
   */
  reviewForecast(startDay: string, endDay: string): Record<string, number> {
    const start = normalizeDayKey(startDay, "startDay");
    const end = normalizeDayKey(endDay, "endDay");
    if (end < start) throw new EtudeError("endDay must be on or after startDay", 400);
    const span = diffDays(start, end);
    if (span > 400) throw new EtudeError("forecast window cannot exceed 400 days", 400);

    const hour = Math.max(0, Math.min(23, Math.floor(this.getDayStartHour())));
    const studyDayOf = (d: Date) => localDayKey(studyDayStart(d, hour));

    const now = this.getNow();
    const todayKey = studyDayOf(now);
    // Overdue cards roll onto todayKey, so a window ending strictly before todayKey can never contain any card.
    if (end < todayKey) return {};

    // Bound SQL scan on cards_due(state, due) with a 1-day margin on each side for DST / timezone shifts.
    const endP = parseDay(end);
    const upperIso = new Date(endP.year, endP.month - 1, endP.day + 2, hour, 0, 0).toISOString();
    const startP = parseDay(start);
    const lowerIso = start > todayKey ? new Date(startP.year, startP.month - 1, startP.day - 1, hour).toISOString() : null;
    const rows = this.db.all<{ due: string; deck: string; type: string }>(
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
      if (this.dueByDay?.(r.deck, r.type, byDay) === false) continue;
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
}
