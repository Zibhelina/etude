import { randomUUID } from "node:crypto";
import {
  defaultTimedStart, matchesQuery, normalizeDayKey, normalizeEventUrl, normalizeExdates, normalizeIsoTimestamp,
  normalizeOccurrenceKey, normalizeOptionalColor, normalizeRecurrenceId, normalizeReminders, normalizeTimezone, occurrenceSortMs,
  rowToEvent, VALID_SCOPE, VALID_STATUS,
} from "./calendar-normalize.ts";
import {
  exceptionShift, expandRRule, followingRule, normalizeRRule, precedingSeries, resolveQueryRange, shiftedOccurrence, shiftRRuleUntil,
} from "./calendar-recurrence.ts";
import { addDays, diffDays, formatDay, utcToWallClock } from "./calendar-time.ts";
import {
  type CalendarEvent, type CalendarEventInput, type CalendarEventPatch, type CalendarHost, type CalendarOccurrence,
  type EditScope, type EventStatus, type ListEventsOpts, MAX_TITLE_LEN,
} from "./calendar-types.ts";
import { EtudeError } from "./errors.ts";

export function listEvents(host: CalendarHost, opts: ListEventsOpts): CalendarOccurrence[] {
  host.ensureDefaultCalendar();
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
  const recurringRows = host.db.all(
    `SELECT * FROM calendar_events WHERE (rrule IS NOT NULL OR recurrence_id IS NOT NULL)${calClause}`,
    ...calParams,
  );
  const allDayRows = host.db.all(
    `SELECT * FROM calendar_events WHERE rrule IS NULL AND recurrence_id IS NULL AND all_day = 1 AND end_at > ? AND start_at < ?${statusClause}${calClause}`,
    bounds.startDay,
    bounds.endDay,
    ...calParams,
  );
  const timedRows = host.db.all(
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

function normalizeStartEnd(host: CalendarHost, startRaw: string, endRaw: string | undefined, allDay: boolean): { startAt: string; endAt: string } {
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

export function createEvent(host: CalendarHost, input: CalendarEventInput): CalendarEvent {
  const cal = input.calendarId ? host.getCalendar(input.calendarId) : host.ensureDefaultCalendar();
  const title = String(input.title ?? "").trim();
  if (!title || title.length > MAX_TITLE_LEN) {
    throw new EtudeError(`event title must be 1 to ${MAX_TITLE_LEN} characters`, 400);
  }
  const allDay = Boolean(input.allDay ?? (/^\d{4}-\d{2}-\d{2}$/.test(String(input.startAt ?? "").trim())));
  const { startAt, endAt } = normalizeStartEnd(host, input.startAt, input.endAt, allDay);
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
  const ts = host.nowIso();

  host.db.run(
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
  return host.getEvent(id);
}

function wallDayOf(iso: string, timezone: string): string {
  const w = utcToWallClock(Date.parse(iso), timezone);
  return formatDay(w.year, w.month, w.day);
}

function findMaster(host: CalendarHost, calendarId: string, uid: string): CalendarEvent | null {
  const row = host.db.get(
    "SELECT * FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id IS NULL LIMIT 1",
    calendarId,
    uid,
  );
  return row ? rowToEvent(row) : null;
}

function writeEventRow(host: CalendarHost, target: CalendarEvent, patch: CalendarEventPatch, opts: { allowRRule?: boolean } = {}): CalendarEvent {
  const calendarId = patch.calendarId !== undefined ? host.getCalendar(patch.calendarId).id : target.calendarId;
  const title = patch.title !== undefined ? String(patch.title).trim() : target.title;
  if (!title || title.length > MAX_TITLE_LEN) {
    throw new EtudeError(`event title must be 1 to ${MAX_TITLE_LEN} characters`, 400);
  }
  const allDay = patch.allDay !== undefined ? Boolean(patch.allDay) : target.allDay;
  let nextStartRaw = patch.startAt ?? target.startAt;
  let nextEndRaw = patch.endAt;
  if (patch.allDay !== undefined && patch.allDay !== target.allDay) {
    if (allDay) {
      if (patch.startAt === undefined) nextStartRaw = wallDayOf(target.startAt, target.timezone);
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
  const { startAt, endAt } = normalizeStartEnd(host, nextStartRaw, nextEndRaw, allDay);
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
  const ts = host.nowIso();

  host.db.run(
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
  return host.getEvent(target.id);
}

function moveExceptions(host: CalendarHost, source: CalendarEvent, next: CalendarEvent, patch: CalendarEventPatch, split?: string): CalendarEvent {
  if (!next.rrule) {
    host.db.run("DELETE FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id >= ?", source.calendarId, source.uid, split ?? "");
    return next;
  }
  if (split) {
    // Only the boundary override is replaced by the new master.
    host.db.run("DELETE FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id = ?", source.calendarId, source.uid, split);
  } else if (source.calendarId === next.calendarId && source.startAt === next.startAt && source.timezone === next.timezone) {
    return next;
  }

  const overrides = host.db.all(
    "SELECT * FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id > ?",
    source.calendarId, source.uid, split ?? "",
  ).map(rowToEvent);
  const { exdates, shift } = exceptionShift(source, next, overrides, patch, split);
  for (const override of overrides) {
    const key = shift(override.recurrenceId!);
    // Overrides with independent times retain them; metadata-only overrides follow the series.
    if (override.startAt === override.recurrenceId && key !== override.startAt) {
      writeEventRow(host, override, { startAt: key, allDay: next.allDay, timezone: next.timezone });
    }
    host.db.run(
      "UPDATE calendar_events SET calendar_id = ?, uid = ?, recurrence_id = ?, updated_at = ? WHERE id = ?",
      next.calendarId, next.uid, key, host.nowIso(), override.id,
    );
  }
  return exdates.length ? writeEventRow(host, next, { exdates: exdates.map(shift) }) : next;
}

export function editEvent(host: CalendarHost, id: string, patch: CalendarEventPatch, scope: EditScope, occurrenceKey?: string): CalendarEvent {
  if (!VALID_SCOPE.has(scope)) throw new EtudeError(`scope must be "this", "following", or "all"`, 400);
  const target = host.getEvent(id);

  // Editing an override row.
  if (target.recurrenceId) {
    const master = findMaster(host, target.calendarId, target.uid);
    if (scope === "this" || !master) {
      const destCalId = patch.calendarId !== undefined ? host.getCalendar(patch.calendarId).id : target.calendarId;
      if (destCalId !== target.calendarId) {
        return host.db.tx(() => {
          if (master && !master.exdates.includes(target.recurrenceId!)) {
            const nextEx = [...master.exdates, target.recurrenceId!].sort();
            host.db.run("UPDATE calendar_events SET exdates = ?, updated_at = ? WHERE id = ?", JSON.stringify(nextEx), host.nowIso(), master.id);
          }
          writeEventRow(host, target, patch, { allowRRule: false });
          const freshUid = `${randomUUID()}@etude.study`;
          host.db.run("UPDATE calendar_events SET uid = ?, recurrence_id = NULL, rrule = NULL WHERE id = ?", freshUid, target.id);
          return host.getEvent(target.id);
        });
      }
      return writeEventRow(host, target, patch, { allowRRule: false });
    }
    return editEvent(host, master.id, patch, scope, occurrenceKey ?? target.recurrenceId);
  }

  // Non-recurring event.
  if (!target.rrule) {
    return writeEventRow(host, target, patch);
  }

  // Recurring master event.
  if (scope === "all") {
    return host.db.tx(() => {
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
      if (patch.rrule === undefined && target.rrule) {
        const nextAllDay = effectivePatch.allDay !== undefined ? Boolean(effectivePatch.allDay) : target.allDay;
        const nextZone = effectivePatch.timezone !== undefined
          ? normalizeTimezone(effectivePatch.timezone, nextAllDay)
          : nextAllDay ? "" : target.timezone;
        let nextStartRaw = effectivePatch.startAt ?? target.startAt;
        if (effectivePatch.allDay !== undefined && effectivePatch.allDay !== target.allDay && effectivePatch.startAt === undefined) {
          nextStartRaw = nextAllDay ? wallDayOf(target.startAt, target.timezone) : defaultTimedStart(target.startAt, effectivePatch.timezone);
        }
        const nextStart = nextAllDay ? normalizeDayKey(nextStartRaw, "startAt") : normalizeIsoTimestamp(nextStartRaw, "startAt");
        if (nextStart !== target.startAt || nextAllDay !== target.allDay || nextZone !== target.timezone) {
          effectivePatch.rrule = shiftRRuleUntil(target.rrule, target.startAt, nextStart, target.allDay, nextAllDay, target.timezone, nextZone);
        }
      }
      const updated = writeEventRow(host, target, effectivePatch);
      return moveExceptions(host, target, updated, patch);
    });
  }

  if (!occurrenceKey) throw new EtudeError(`occurrenceKey is required when scope is "${scope}"`, 400);
  const occKey = normalizeOccurrenceKey(occurrenceKey, target.allDay);

  if (scope === "this") {
    return host.db.tx(() => {
      const destCalId = patch.calendarId !== undefined ? host.getCalendar(patch.calendarId).id : target.calendarId;
      const movingCalendar = destCalId !== target.calendarId;
      if (movingCalendar) {
        if (!target.exdates.includes(occKey)) {
          const nextEx = [...target.exdates, occKey].sort();
          host.db.run("UPDATE calendar_events SET exdates = ?, updated_at = ? WHERE id = ?", JSON.stringify(nextEx), host.nowIso(), target.id);
        }
      } else if (target.exdates.includes(occKey)) {
        // Remove from exdates if previously excluded so the new override becomes visible.
        const nextEx = target.exdates.filter((x) => x !== occKey);
        host.db.run("UPDATE calendar_events SET exdates = ?, updated_at = ? WHERE id = ?", JSON.stringify(nextEx), host.nowIso(), target.id);
      }
      const existingRow = host.db.get(
        "SELECT * FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id = ? LIMIT 1",
        target.calendarId,
        target.uid,
        occKey,
      );
      if (existingRow) {
        writeEventRow(host, rowToEvent(existingRow), patch, { allowRRule: false });
        if (movingCalendar) {
          const freshUid = `${randomUUID()}@etude.study`;
          host.db.run("UPDATE calendar_events SET uid = ?, recurrence_id = NULL, rrule = NULL WHERE id = ?", freshUid, existingRow.id);
        }
        return host.getEvent(existingRow.id);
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
            ? wallDayOf(occKey, target.timezone)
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
      return host.createEvent({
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
    return editEvent(host, target.id, patch, "all", occKey);
  }

  return host.db.tx(() => {
    const { truncated, keptExdates } = precedingSeries(target, occKey);
    const ts = host.nowIso();

    host.db.run(
      "UPDATE calendar_events SET rrule = ?, exdates = ?, updated_at = ? WHERE id = ?",
      truncated,
      JSON.stringify(keptExdates),
      ts,
      target.id,
    );
    const nextAllDay = patch.allDay !== undefined ? Boolean(patch.allDay) : target.allDay;
    const nextZone = patch.timezone !== undefined ? normalizeTimezone(patch.timezone, nextAllDay) : nextAllDay ? "" : target.timezone;
    const defaultStart = nextAllDay === target.allDay
      ? occKey
      : nextAllDay
        ? wallDayOf(occKey, target.timezone)
        : defaultTimedStart(occKey, patch.timezone);
    const nextStart = patch.startAt ?? defaultStart;
    const normalizedNextStart = nextAllDay ? normalizeDayKey(nextStart, "startAt") : normalizeIsoTimestamp(nextStart, "startAt");
    const nextRRule = followingRule(target, occKey, patch, normalizedNextStart, nextAllDay, nextZone);
    const nextEnd =
      patch.endAt ??
      (nextAllDay === target.allDay
        ? nextAllDay
          ? addDays(normalizedNextStart, Math.max(1, diffDays(target.startAt, target.endAt)))
          : new Date(Date.parse(normalizedNextStart) + Math.max(0, Date.parse(target.endAt) - Date.parse(target.startAt))).toISOString()
        : undefined);

    const next = host.createEvent({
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
    return moveExceptions(host, target, next, patch, occKey);
  });
}

export function removeEvent(host: CalendarHost, id: string, scope: EditScope, occurrenceKey?: string): { ok: true; deleted: number; scope: EditScope } {
  if (!VALID_SCOPE.has(scope)) throw new EtudeError(`scope must be "this", "following", or "all"`, 400);
  const target = host.getEvent(id);

  if (target.recurrenceId) {
    const master = findMaster(host, target.calendarId, target.uid);
    if (scope === "this" || !master) {
      return host.db.tx(() => {
        host.db.run("DELETE FROM calendar_events WHERE id = ?", target.id);
        // Also exclude the occurrence on the master so it does not reappear.
        if (master && !master.exdates.includes(target.recurrenceId!)) {
          const nextEx = [...master.exdates, target.recurrenceId!].sort();
          host.db.run("UPDATE calendar_events SET exdates = ?, updated_at = ? WHERE id = ?", JSON.stringify(nextEx), host.nowIso(), master.id);
        }
        return { ok: true, deleted: 1, scope };
      });
    }
    return removeEvent(host, master.id, scope, occurrenceKey ?? target.recurrenceId);
  }

  if (!target.rrule || scope === "all") {
    return host.db.tx(() => {
      const res = host.db.run("DELETE FROM calendar_events WHERE calendar_id = ? AND uid = ?", target.calendarId, target.uid);
      return { ok: true, deleted: Number(res.changes ?? 1), scope: target.rrule ? "all" : scope };
    });
  }

  if (!occurrenceKey) throw new EtudeError(`occurrenceKey is required when scope is "${scope}"`, 400);
  const occKey = normalizeOccurrenceKey(occurrenceKey, target.allDay);

  if (scope === "this") {
    return host.db.tx(() => {
      host.db.run(
        "DELETE FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id = ?",
        target.calendarId,
        target.uid,
        occKey,
      );
      const nextEx = [...new Set([...target.exdates, occKey])].sort();
      host.db.run("UPDATE calendar_events SET exdates = ?, updated_at = ? WHERE id = ?", JSON.stringify(nextEx), host.nowIso(), target.id);
      return { ok: true, deleted: 1, scope: "this" };
    });
  }

  // scope === "following"
  const isAtOrBeforeStart = target.allDay ? occKey <= target.startAt : Date.parse(occKey) <= Date.parse(target.startAt);
  if (isAtOrBeforeStart) {
    return removeEvent(host, target.id, "all");
  }
  return host.db.tx(() => {
    const { truncated, keptExdates: keptEx } = precedingSeries(target, occKey);
    host.db.run(
      "UPDATE calendar_events SET rrule = ?, exdates = ?, updated_at = ? WHERE id = ?",
      truncated,
      JSON.stringify(keptEx),
      host.nowIso(),
      target.id,
    );
    const removedOverrides = host.db.run(
      "DELETE FROM calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id IS NOT NULL AND recurrence_id >= ?",
      target.calendarId,
      target.uid,
      occKey,
    );
    return { ok: true, deleted: 1 + Number(removedOverrides.changes ?? 0), scope: "following" };
  });
}
