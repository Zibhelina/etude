// SQLite schema for local-first calendars and events.
//
// Canonical date/time conventions stored in `calendar_events`:
// - All-day events (`all_day = 1`): `start_at` is an inclusive local calendar day (`YYYY-MM-DD`),
//   and `end_at` is an EXCLUSIVE local calendar day (`YYYY-MM-DD`), matching RFC 5545 VALUE=DATE.
//   Example: a single-day event on 2026-12-08 has start_at='2026-12-08', end_at='2026-12-09'.
// - Timed events (`all_day = 0`): `start_at` and `end_at` are UTC ISO-8601 timestamps
//   (`YYYY-MM-DDTHH:mm:ss.sssZ`), with `end_at >= start_at`.
// - `exdates` is a JSON array of occurrence keys (`YYYY-MM-DD` for all-day, UTC ISO for timed).
// - `recurrence_id` (nullable) identifies a modified single-instance override sharing the master's
//   `(calendar_id, uid)` and pointing to the original occurrence key it replaces.
// - `reminders` is a JSON array of deduplicated, ascending non-negative integer minutes before start.
import type { Db } from "./db.ts";

export const CALENDAR_SCHEMA = `
CREATE TABLE IF NOT EXISTS calendars (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  color          TEXT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  visible        INTEGER NOT NULL DEFAULT 1,
  source         TEXT NOT NULL DEFAULT 'local',
  source_url     TEXT,
  last_synced_at TEXT,
  sync_error     TEXT,
  is_default     INTEGER NOT NULL DEFAULT 0,
  sort_order     INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS calendar_events (
  id             TEXT PRIMARY KEY,
  calendar_id    TEXT NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
  uid            TEXT NOT NULL,
  title          TEXT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  location       TEXT NOT NULL DEFAULT '',
  url            TEXT NOT NULL DEFAULT '',
  start_at       TEXT NOT NULL,
  end_at         TEXT NOT NULL,
  all_day        INTEGER NOT NULL DEFAULT 0,
  timezone       TEXT NOT NULL DEFAULT '',
  rrule          TEXT,
  exdates        TEXT NOT NULL DEFAULT '[]',
  recurrence_id  TEXT,
  status         TEXT NOT NULL DEFAULT 'confirmed',
  color          TEXT,
  reminders      TEXT NOT NULL DEFAULT '[]',
  linked_note_id TEXT,
  linked_deck    TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS calendar_events_calendar ON calendar_events(calendar_id);
CREATE INDEX IF NOT EXISTS calendar_events_uid ON calendar_events(uid);
CREATE INDEX IF NOT EXISTS calendar_events_range ON calendar_events(start_at, end_at);
CREATE INDEX IF NOT EXISTS calendar_events_lookup ON calendar_events(calendar_id, uid, recurrence_id);
CREATE INDEX IF NOT EXISTS calendar_events_recurring ON calendar_events(calendar_id) WHERE rrule IS NOT NULL OR recurrence_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS calendar_events_plain_range ON calendar_events(all_day, end_at, start_at) WHERE rrule IS NULL AND recurrence_id IS NULL;

-- Only rows seen in a successful feed refresh are eligible for subscription pruning.
CREATE TABLE IF NOT EXISTS calendar_feed_events (
  event_id TEXT PRIMARY KEY REFERENCES calendar_events(id) ON DELETE CASCADE,
  calendar_id TEXT NOT NULL REFERENCES calendars(id) ON DELETE CASCADE
);
`;

/** Creates the calendar tables and indexes idempotently (compatible with node:sqlite and sqlite-wasm). */
export function ensureCalendarSchema(db: Db) {
  db.sql.exec(CALENDAR_SCHEMA);
}
