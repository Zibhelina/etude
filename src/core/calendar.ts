import { randomUUID } from "node:crypto";
import { createEvent, editEvent, listEvents, removeEvent } from "./calendar-events.ts";
import { exportCalendars, importIcs, subscribeCalendar, syncSubscribedCalendar } from "./calendar-feeds.ts";
import { reviewForecast } from "./calendar-forecast.ts";
import { parseSubscriptionUrl } from "./calendar-ics.ts";
import { normalizeColor, rowToCalendar, rowToEvent } from "./calendar-normalize.ts";
import { ensureCalendarSchema } from "./calendar-schema.ts";
import {
  type Calendar, type CalendarEvent, type CalendarEventInput, type CalendarEventPatch, type CalendarHost,
  type CalendarOccurrence, type CalendarSource, type CalendarStoreOpts, type CreateCalendarInput, DEFAULT_CALENDAR_COLOR,
  type EditScope, type IcsImportResult, type ListEventsOpts, MAX_NAME_LEN, type SyncCalendarOpts, type UpdateCalendarPatch,
} from "./calendar-types.ts";
import type { Db } from "./db.ts";
import { EtudeError } from "./errors.ts";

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
export {
  type Calendar, CALENDAR_COLORS, type CalendarEvent, type CalendarEventInput, type CalendarEventPatch, type CalendarOccurrence,
  type CalendarSource, type CalendarStoreOpts, type CreateCalendarInput, DEFAULT_CALENDAR_COLOR, type EditScope,
  type EventStatus, type IcsImportResult, type ListEventsOpts, type SyncCalendarOpts, type UpdateCalendarPatch,
} from "./calendar-types.ts";

/** Local-first store for calendars, recurring events, `.ics` interop, subscriptions, and due-card forecasts. */
export class CalendarStore {
  private readonly refreshes = new Map<string, symbol>();
  private readonly db: Db;
  private readonly getDayStartHour: () => number;
  private readonly dueByDay: CalendarStoreOpts["dueByDay"];
  private readonly getNow: () => Date;
  private readonly host: CalendarHost;

  constructor(db: Db, opts: CalendarStoreOpts = {}) {
    this.db = db;
    this.getDayStartHour = opts.dayStartHour ?? (() => 4);
    this.dueByDay = opts.dueByDay;
    this.getNow = opts.now ?? (() => new Date());
    this.host = {
      db,
      refreshes: this.refreshes,
      dueByDay: this.dueByDay,
      getNow: this.getNow,
      getDayStartHour: this.getDayStartHour,
      nowIso: () => this.nowIso(),
      ensureDefaultCalendar: () => this.ensureDefaultCalendar(),
      getCalendar: (id) => this.getCalendar(id),
      listCalendars: () => this.listCalendars(),
      createCalendar: (input) => this.createCalendar(input),
      getEvent: (id) => this.getEvent(id),
      listRawEvents: (opts) => this.listRawEvents(opts),
      createEvent: (input) => this.createEvent(input),
      syncSubscribedCalendar: (id, opts, adoptFeedName) => this.syncSubscribedCalendar(id, opts, adoptFeedName),
    };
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
    return listEvents(this.host, opts);
  }


  createEvent(input: CalendarEventInput): CalendarEvent {
    return createEvent(this.host, input);
  }




  /**
   * Updates an event. On a recurring series, `scope` selects:
   * - `"all"`: update the master row (preserving past dates via delta shift when `occurrenceKey` is passed).
   * - `"this"`: create or update the single-instance override row for `occurrenceKey`.
   * - `"following"`: truncate the master before `occurrenceKey` with `UNTIL`, and start a new series at `occurrenceKey`.
   */
  updateEvent(id: string, patch: CalendarEventPatch, scope: EditScope = "all", occurrenceKey?: string): CalendarEvent {
    // Read inside the transaction: a write stores every column, so a stale read would undo someone else's edit.
    return this.db.tx(() => editEvent(this.host, id, patch, scope, occurrenceKey));
  }


  /** Deletes an event (or one/following occurrences of a recurring series). */
  deleteEvent(id: string, scope: EditScope = "all", occurrenceKey?: string): { ok: true; deleted: number; scope: EditScope } {
    return this.db.tx(() => removeEvent(this.host, id, scope, occurrenceKey));
  }


  // ----------------------------------------------------------- .ics & sync

  /** Idempotently imports an RFC 5545 `.ics` document by upserting on `(calendar_id, uid, recurrence_id)`. */
  importIcs(opts: { calendarId?: string; calendarName?: string; color?: string; ics: string }): IcsImportResult {
    return importIcs(this.host, opts);
  }


  exportIcs(opts: { calendarId?: string; calendarIds?: string[] } = {}): string {
    return exportCalendars(this.host, opts);
  }

  /** Subscribes to an external `.ics` / `webcal://` URL and optionally fetches immediately. */
  subscribe(
    input: { url: string; name?: string; color?: string; description?: string },
    opts: SyncCalendarOpts & { sync?: boolean } = {},
  ): Promise<{ calendar: Calendar; created: number; updated: number; skipped: number }> {
    return subscribeCalendar(this.host, input, opts);
  }

  /** Fetches a subscribed `.ics` calendar feed with SSRF checks and upserts its events idempotently. */
  syncSubscribedCalendar(
    id: string,
    opts: SyncCalendarOpts = {},
    adoptFeedName = false,
  ): Promise<IcsImportResult> {
    return syncSubscribedCalendar(this.host, id, opts, adoptFeedName);
  }

  // --------------------------------------------------------- review forecast

  /**
   * Counts active, non-suspended studied FSRS/scheduled cards (`state != 0`) due per local study day
   * across `[startDay, endDay]` (inclusive). Overdue cards roll onto today, matching Etude's study queue.
   */
  reviewForecast(startDay: string, endDay: string): Record<string, number> {
    return reviewForecast(this.host, startDay, endDay);
  }
}
