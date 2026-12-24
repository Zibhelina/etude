// REST routes for local-first calendars, recurring events, .ics import/export, and subscription sync.
// Runs in both the Node server and the browser SQLite-WASM Web Worker via createApp().
import type { Hono } from "hono";
import { EtudeError, type Etude } from "../core/engine.ts";
import { resolveQueryRange, type EditScope } from "../core/calendar.ts";
import type { CalendarEventInput, CalendarEventPatch, CreateCalendarInput, UpdateCalendarPatch } from "../core/calendar.ts";
import { addDays } from "../core/calendar-time.ts";
import { body, checkOptionalText } from "./http.ts";

const MAX_IMPORT_CHARS = 10 * 1024 * 1024;

function safeFilename(name: string): string {
  const cleaned = name.trim().replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  return cleaned || "etude-calendar";
}

function parseScope(raw: unknown): EditScope {
  if (raw === undefined || raw === null || raw === "") return "all";
  if (raw === "this" || raw === "following" || raw === "all") return raw;
  throw new EtudeError(`scope must be "this", "following", or "all"`, 400);
}

export function calendarRoutes(app: Hono, etude: Etude) {
  // ---------------------------------------------------------------- calendars
  app.get("/api/calendars", (c) => c.json(etude.calendar.listCalendars()));

  app.post("/api/calendars", async (c) => {
    const b = await body<CreateCalendarInput>(c);
    checkOptionalText({ name: b.name, color: b.color, description: b.description });
    const cal = etude.calendar.createCalendar({
      name: b.name,
      color: b.color,
      description: b.description,
      visible: b.visible,
      source: b.source,
      sourceUrl: b.sourceUrl,
      isDefault: b.isDefault,
      sortOrder: b.sortOrder,
    });
    return c.json(cal);
  });

  app.patch("/api/calendars/:id", async (c) => {
    const b = await body<UpdateCalendarPatch>(c);
    checkOptionalText({ name: b.name, color: b.color, description: b.description });
    return c.json(
      etude.calendar.updateCalendar(c.req.param("id"), {
        name: b.name,
        color: b.color,
        description: b.description,
        visible: b.visible,
        sourceUrl: b.sourceUrl,
        isDefault: b.isDefault,
        sortOrder: b.sortOrder,
      }),
    );
  });

  app.delete("/api/calendars/:id", (c) => c.json(etude.calendar.deleteCalendar(c.req.param("id"))));

  app.post("/api/calendars/:id/sync", async (c) => {
    if (typeof process !== "undefined" && (process.platform as string) === "browser") {
      throw new EtudeError(
        "External .ics calendar subscriptions require the desktop server because browsers block cross-origin feeds. Import and export .ics files work offline.",
        501,
      );
    }
    return c.json(await etude.calendar.syncSubscribedCalendar(c.req.param("id")));
  });

  // ------------------------------------------------------------------- events
  app.get("/api/calendar/events", (c) => {
    const start = c.req.query("start") ?? "";
    const end = c.req.query("end") ?? "";
    const rawCals = c.req.query("calendars");
    const calendarIds =
      rawCals === undefined
        ? undefined
        : rawCals.trim() === ""
          ? []
          : rawCals.split(",").map((s) => s.trim()).filter(Boolean);
    const query = c.req.query("q") || undefined;
    const includeCancelled = c.req.query("includeCancelled") === "1";
    const events = etude.calendar.listEvents({ start, end, calendarIds, query, includeCancelled });
    if (c.req.query("forecast") === "1") {
      const bounds = resolveQueryRange(start, end);
      const lastDay = bounds.endDay > bounds.startDay ? addDays(bounds.endDay, -1) : bounds.startDay;
      const forecast = etude.calendar.reviewForecast(bounds.startDay, lastDay);
      return c.json({ events, forecast });
    }
    return c.json({ events });
  });

  app.post("/api/calendar/events", async (c) => {
    const b = await body<CalendarEventInput>(c);
    checkOptionalText({ title: b.title, description: b.description, location: b.location });
    return c.json(
      etude.calendar.createEvent({
        calendarId: b.calendarId,
        uid: b.uid,
        title: b.title,
        description: b.description,
        location: b.location,
        url: b.url,
        startAt: b.startAt,
        endAt: b.endAt,
        allDay: b.allDay,
        timezone: b.timezone,
        rrule: b.rrule,
        exdates: b.exdates,
        recurrenceId: b.recurrenceId,
        status: b.status,
        color: b.color,
        reminders: b.reminders,
        linkedNoteId: b.linkedNoteId,
        linkedDeck: b.linkedDeck,
      }),
    );
  });

  app.get("/api/calendar/events/:id", (c) => c.json(etude.calendar.getEvent(c.req.param("id"))));

  app.patch("/api/calendar/events/:id", async (c) => {
    const b = await body<CalendarEventPatch & { scope?: unknown; occurrenceKey?: string }>(c);
    const scope = parseScope(b.scope ?? c.req.query("scope"));
    checkOptionalText({ title: b.title, description: b.description, location: b.location, occurrenceKey: b.occurrenceKey });
    const occurrenceKey = (b.occurrenceKey ?? c.req.query("occurrenceKey") ?? undefined) as string | undefined;
    return c.json(
      etude.calendar.updateEvent(
        c.req.param("id"),
        {
          calendarId: b.calendarId,
          title: b.title,
          description: b.description,
          location: b.location,
          url: b.url,
          startAt: b.startAt,
          endAt: b.endAt,
          allDay: b.allDay,
          timezone: b.timezone,
          rrule: b.rrule,
          exdates: b.exdates,
          status: b.status,
          color: b.color,
          reminders: b.reminders,
          linkedNoteId: b.linkedNoteId,
          linkedDeck: b.linkedDeck,
        },
        scope,
        occurrenceKey,
      ),
    );
  });

  app.delete("/api/calendar/events/:id", async (c) => {
    const b = await body(c);
    const scope = parseScope(b.scope ?? c.req.query("scope"));
    checkOptionalText({ occurrenceKey: b.occurrenceKey });
    const occurrenceKey = (b.occurrenceKey ?? c.req.query("occurrenceKey") ?? undefined) as string | undefined;
    return c.json(etude.calendar.deleteEvent(c.req.param("id"), scope, occurrenceKey));
  });

  // ----------------------------------------------------------- .ics interop
  app.post("/api/calendar/import", async (c) => {
    const b = await body(c);
    if (typeof b.ics !== "string" || !b.ics.trim()) {
      throw new EtudeError("provide iCalendar text in `ics`", 400);
    }
    if (b.ics.length > MAX_IMPORT_CHARS) {
      throw new EtudeError("iCalendar file is too large (limit 10 MB)", 413);
    }
    return c.json(
      etude.calendar.importIcs({
        calendarId: b.calendarId ? String(b.calendarId) : undefined,
        calendarName: b.calendarName ? String(b.calendarName) : undefined,
        color: b.color ? String(b.color) : undefined,
        ics: b.ics,
      }),
    );
  });

  app.get("/api/calendar/export.ics", (c) => {
    const calendarId = c.req.query("calendarId") || undefined;
    const filename = calendarId ? safeFilename(etude.calendar.getCalendar(calendarId).name) : "etude-calendar";
    const ics = etude.calendar.exportIcs({ calendarId });
    return c.body(ics, 200, {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}.ics`,
    });
  });
}
