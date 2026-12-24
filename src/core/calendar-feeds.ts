import { randomUUID } from "node:crypto";
import { errorMessage } from "../shared/guards.ts";
import {
  exportCalendarIcs, fetchSubscribedIcs, normalizeSubscriptionUrl, type ParsedIcsCalendar, parseIcs, parseSubscriptionUrl,
} from "./calendar-ics.ts";
import { normalizeRRule } from "./calendar-recurrence.ts";
import {
  type Calendar, type CalendarHost, type IcsImportResult, MAX_NAME_LEN, MAX_REMINDERS, MAX_TITLE_LEN, type SyncCalendarOpts,
} from "./calendar-types.ts";
import { EtudeError } from "./errors.ts";

export function importIcs(host: CalendarHost, opts: { calendarId?: string; calendarName?: string; color?: string; ics: string }): IcsImportResult {
  if (typeof opts.ics !== "string" || !opts.ics.trim()) {
    throw new EtudeError("ics content cannot be empty", 400);
  }
  const parsed = parseIcs(opts.ics);
  let cal: Calendar;
  if (opts.calendarId) {
    cal = host.getCalendar(opts.calendarId);
  } else if (opts.calendarName?.trim()) {
    cal = host.createCalendar({
      name: opts.calendarName.trim(),
      color: opts.color,
      description: parsed.description ?? "",
    });
  } else {
    cal = host.ensureDefaultCalendar();
  }
  return upsertParsedIcs(host, cal, parsed);
}

function upsertParsedIcs(host: CalendarHost, cal: Calendar, parsed: ParsedIcsCalendar, opts: { pruneMissing?: boolean } = {}): IcsImportResult {
  let created = 0;
  let updated = 0;
  let skipped = 0;
  const ts = host.nowIso();
  const eventKey = (uid: string, recurrenceId: string | null) =>
    `${uid.length}:${uid}:${recurrenceId === null ? "M" : `O:${recurrenceId}`}`;
  const seenKeys = new Set<string>();

  host.db.tx(() => {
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
        ? host.db.get(
            "SELECT * FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id = ? LIMIT 1",
            cal.id,
            ev.uid,
            ev.recurrenceId,
          )
        : host.db.get(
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
        host.db.run(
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
        host.db.run(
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
      const rows = host.db.all<{ id: string; uid: string; recurrence_id: string | null; tracked: number }>(
        `SELECT e.id, e.uid, e.recurrence_id, f.event_id IS NOT NULL AS tracked
             FROM calendar_events e LEFT JOIN calendar_feed_events f ON f.event_id=e.id AND f.calendar_id=e.calendar_id
            WHERE e.calendar_id = ?`,
        cal.id,
      );
      for (const row of rows) {
        const seen = seenKeys.has(eventKey(row.uid, row.recurrence_id));
        if (seen && !row.tracked) {
          host.db.run("INSERT OR REPLACE INTO calendar_feed_events(event_id,calendar_id) VALUES(?,?)", row.id, cal.id);
        } else if (!seen && row.tracked) {
          host.db.run("DELETE FROM calendar_events WHERE id = ?", row.id);
        }
      }
    }
  });

  return { calendar: host.getCalendar(cal.id), created, updated, skipped };
}

export function exportCalendars(host: CalendarHost, opts: { calendarId?: string; calendarIds?: string[] } = {}): string {
  const ids = opts.calendarIds?.length ? opts.calendarIds : opts.calendarId ? [opts.calendarId] : null;
  const calendars = ids ? ids.map((id) => host.getCalendar(id)) : host.listCalendars();
  const events = host.listRawEvents({
    calendarIds: calendars.map((c) => c.id),
    includeCancelled: true,
  });
  return exportCalendarIcs(calendars, events, { now: host.getNow() });
}

export async function subscribeCalendar(host: CalendarHost,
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
  const cal = host.createCalendar({
    name: input.name?.trim() || fallbackName,
    color: input.color,
    description: input.description ?? "",
    source: "ics",
    sourceUrl: normalized,
  });
  if (opts.sync === false) {
    return { calendar: cal, created: 0, updated: 0, skipped: 0 };
  }
  const res = await host.syncSubscribedCalendar(cal.id, opts, !input.name?.trim());
  return res;
}

export async function syncSubscribedCalendar(host: CalendarHost,
  id: string,
  opts: SyncCalendarOpts = {},
  adoptFeedName = false,
): Promise<IcsImportResult> {
  const cal = host.getCalendar(id);
  if (cal.source !== "ics" || !cal.sourceUrl) {
    throw new EtudeError(`calendar "${cal.name}" is not an .ics subscription`, 400);
  }
  const refresh = Symbol();
  host.refreshes.set(id, refresh);
  try {
    const text = await fetchSubscribedIcs(cal.sourceUrl, opts);
    const superseded = () => {
      if (host.refreshes.get(id) !== refresh || host.getCalendar(id).sourceUrl !== cal.sourceUrl) {
        throw new EtudeError("calendar refresh superseded", 409);
      }
    };
    superseded();
    if (!text.trim()) throw new EtudeError("ics content cannot be empty", 400);
    const parsed = parseIcs(text, { requireComplete: true });
    return host.db.tx(() => {
      superseded();
      const current = host.getCalendar(id);
      const result = upsertParsedIcs(host, current, parsed, { pruneMissing: true });
      const ts = host.nowIso();
      const nextName = adoptFeedName && parsed.name && current.name === cal.name ? parsed.name.slice(0, MAX_NAME_LEN) : current.name;
      host.db.run(
        "UPDATE calendars SET name = ?, last_synced_at = ?, sync_error = NULL, updated_at = ? WHERE id = ?",
        nextName,
        ts,
        ts,
        cal.id,
      );
      return { ...result, calendar: host.getCalendar(cal.id) };
    });
  } catch (err) {
    const msg = errorMessage(err);
    if (host.refreshes.get(id) === refresh) {
      host.db.run("UPDATE calendars SET sync_error = ?, updated_at = ? WHERE id = ? AND source_url = ?", msg.slice(0, 500), host.nowIso(), cal.id, cal.sourceUrl);
    }
    throw err;
  } finally {
    if (host.refreshes.get(id) === refresh) host.refreshes.delete(id);
  }
}
