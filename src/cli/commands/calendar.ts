import { command, group } from "../registry.ts";
import { readSource } from "../input.ts";
import { EtudeError } from "../../core/errors.ts";
import { resolveQueryRange, type EditScope, type EventStatus } from "../../core/calendar.ts";
import { addDays, localDayKey } from "../../core/calendar-time.ts";

group({ name: "calendar", summary: "Local-first calendars, recurring events, and .ics import/export/subscriptions", defaultVerb: "list" });

function parseReminderFlags(raw: unknown): number[] | undefined {
  if (raw === undefined || (Array.isArray(raw) && !raw.length)) return undefined;
  const list = Array.isArray(raw) ? raw : [raw];
  const out: number[] = [];
  for (const item of list) {
    for (const part of String(item).split(",")) {
      const s = part.trim();
      if (!s) continue;
      const n = Number(s);
      if (!Number.isInteger(n) || n < 0) throw new EtudeError(`invalid reminder minutes: "${s}"`, 400);
      out.push(n);
    }
  }
  return out;
}

command({
  name: "calendar list",
  summary: "List all calendars (seeds a default Personal calendar on first access).",
  examples: ["etude calendar", "etude calendar list"],
  output: "[{ id, name, color, description, visible, source, sourceUrl, lastSyncedAt, syncError, isDefault, sortOrder, createdAt, updatedAt }]",
  run(ctx) {
    return ctx.e.calendar.listCalendars();
  },
});

command({
  name: "calendar create",
  summary: "Create a new local calendar.",
  args: [{ name: "name", required: true, description: "Display name of the calendar." }],
  flags: [
    { name: "color", type: "string", description: "Hex color (#rrggbb).", placeholder: "HEX" },
    { name: "description", type: "string", description: "Optional calendar description." },
    { name: "hidden", type: "boolean", description: "Create the calendar hidden initially." },
    { name: "default", type: "boolean", description: "Make this the default calendar." },
  ],
  writes: true,
  dryRun: true,
  examples: ['etude calendar create "Classes" --color "#6ca389"', 'etude calendar create "Work" --default'],
  output: "the created calendar object",
  run(ctx) {
    return ctx.e.calendar.createCalendar({
      name: String(ctx.args.name),
      color: ctx.flags.color,
      description: ctx.flags.description,
      visible: ctx.flags.hidden ? false : true,
      isDefault: !!ctx.flags.default,
    });
  },
});

command({
  name: "calendar edit",
  summary: "Update a calendar's name, color, description, visibility, or default status.",
  args: [{ name: "calendar", required: true, description: "Calendar ID or unique name." }],
  flags: [
    { name: "name", type: "string", description: "New display name." },
    { name: "color", type: "string", description: "New hex color (#rrggbb).", placeholder: "HEX" },
    { name: "description", type: "string", description: "New description." },
    { name: "visible", type: "boolean", description: "Show this calendar." },
    { name: "hidden", type: "boolean", description: "Hide this calendar." },
    { name: "default", type: "boolean", description: "Make this the default local calendar." },
    { name: "order", type: "number", description: "Sort order integer." },
  ],
  writes: true,
  dryRun: true,
  examples: ['etude calendar edit Classes --color "#c49a5a"', "etude calendar edit Work --hidden"],
  output: "the updated calendar object",
  run(ctx) {
    const cal = ctx.e.calendar.resolveCalendar(String(ctx.args.calendar));
    const visible = ctx.flags.visible ? true : ctx.flags.hidden ? false : undefined;
    return ctx.e.calendar.updateCalendar(cal.id, {
      name: ctx.flags.name,
      color: ctx.flags.color,
      description: ctx.flags.description,
      visible,
      isDefault: ctx.flags.default ? true : undefined,
      sortOrder: ctx.flags.order,
    });
  },
});

command({
  name: "calendar delete",
  summary: "Delete a calendar and all of its events (the last local calendar cannot be deleted).",
  args: [{ name: "calendar", required: true, description: "Calendar ID or unique name." }],
  writes: true,
  dryRun: true,
  confirm: true,
  examples: ["etude calendar delete Work --yes"],
  output: "{ ok: true, id, deletedEvents }",
  run(ctx) {
    const cal = ctx.e.calendar.resolveCalendar(String(ctx.args.calendar));
    return ctx.e.calendar.deleteCalendar(cal.id);
  },
});

command({
  name: "calendar events",
  summary: "List expanded event occurrences in a date or timestamp range.",
  description:
    "Defaults to the 30-day window starting today. All-day events use inclusive `startAt` and exclusive `endAt` (`YYYY-MM-DD`). Timed events use UTC ISO-8601 timestamps.",
  flags: [
    { name: "start", type: "string", description: "Range start (YYYY-MM-DD or ISO-8601). Defaults to today.", placeholder: "DATE" },
    { name: "end", type: "string", description: "Range end (YYYY-MM-DD or ISO-8601). Defaults to 30 days after start.", placeholder: "DATE" },
    { name: "calendar", short: "c", type: "string", multiple: true, description: "Limit to one or more calendar IDs or names." },
    { name: "query", short: "q", type: "string", description: "Filter by substring in title, description, location, URL, or linked deck." },
    { name: "include-cancelled", type: "boolean", description: "Include cancelled events." },
    { name: "forecast", type: "boolean", description: "Include daily FSRS due-card counts for the window." },
  ],
  examples: [
    "etude calendar events --start 2026-12-01 --end 2026-12-31",
    'etude calendar events --calendar Classes --query "lecture" --forecast',
  ],
  output: "{ events: [occurrence], forecast?: { 'YYYY-MM-DD': number } }",
  run(ctx) {
    const start = ctx.flags.start ? String(ctx.flags.start) : localDayKey(new Date());
    let end = ctx.flags.end;
    if (!end) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(start)) end = addDays(start, 30);
      else {
        const limit = new Date(Date.parse(start) + 30 * 86_400_000);
        if (!Number.isFinite(limit.getTime())) throw new EtudeError(`invalid start timestamp: "${start}"`, 400);
        end = limit.toISOString();
      }
    }
    const rawCals: string[] | undefined = ctx.flags.calendar?.length
      ? (Array.isArray(ctx.flags.calendar) ? ctx.flags.calendar : [ctx.flags.calendar]).map(String)
      : undefined;
    const calendarIds = rawCals?.length ? rawCals.map((ref) => ctx.e.calendar.resolveCalendar(ref).id) : undefined;
    const events = ctx.e.calendar.listEvents({
      start,
      end,
      calendarIds,
      query: ctx.flags.query,
      includeCancelled: !!ctx.flags["include-cancelled"],
    });
    if (ctx.flags.forecast) {
      const bounds = resolveQueryRange(start, end);
      const lastDay = bounds.endDay > bounds.startDay ? addDays(bounds.endDay, -1) : bounds.startDay;
      return { events, forecast: ctx.e.calendar.reviewForecast(bounds.startDay, lastDay) };
    }
    return { events };
  },
});

command({
  name: "calendar get",
  summary: "Read a single raw calendar event by ID (master or recurring override).",
  args: [{ name: "id", required: true, description: "Event ID." }],
  examples: ["etude calendar get <id>"],
  output: "the event object",
  run(ctx) {
    return ctx.e.calendar.getEvent(String(ctx.args.id));
  },
});

command({
  name: "calendar add",
  summary: "Create a new calendar event.",
  args: [{ name: "title", required: true, description: "Event title." }],
  flags: [
    { name: "calendar", short: "c", type: "string", description: "Target calendar ID or name (defaults to default calendar)." },
    { name: "start", type: "string", description: "Start timestamp (ISO-8601) or date (YYYY-MM-DD for all-day).", placeholder: "WHEN" },
    { name: "end", type: "string", description: "End timestamp (ISO-8601) or exclusive date (YYYY-MM-DD).", placeholder: "WHEN" },
    { name: "all-day", type: "boolean", description: "Mark as an all-day event." },
    { name: "timezone", type: "string", description: "IANA timezone for recurring timed events (e.g. America/Vancouver)." },
    { name: "rrule", type: "string", description: "RFC 5545 recurrence rule (e.g. FREQ=WEEKLY;BYDAY=MO,WE,FR)." },
    { name: "location", type: "string", description: "Event location." },
    { name: "url", type: "string", description: "Related link (http, https, or mailto)." },
    { name: "description", type: "string", description: "Event notes/description." },
    { name: "status", type: "string", values: ["confirmed", "tentative", "cancelled"], description: "Event status." },
    { name: "color", type: "string", description: "Optional event color override (#rrggbb).", placeholder: "HEX" },
    { name: "reminder", type: "string", multiple: true, description: "Reminder minutes before start (repeatable or comma-separated)." },
    { name: "note", type: "string", description: "Linked Etude note ID." },
    { name: "deck", type: "string", description: "Linked Etude deck name." },
  ],
  writes: true,
  dryRun: true,
  examples: [
    'etude calendar add "Linear Algebra" --start 2026-12-08T17:00:00Z --end 2026-12-08T18:15:00Z --rrule "FREQ=WEEKLY;BYDAY=TU,TH"',
    'etude calendar add "Reading Week" --all-day --start 2026-12-14 --end 2026-12-19',
  ],
  output: "the created event object",
  run(ctx) {
    if (!ctx.flags.start) throw new EtudeError("--start is required", 400);
    const calendarId = ctx.flags.calendar ? ctx.e.calendar.resolveCalendar(String(ctx.flags.calendar)).id : undefined;
    return ctx.e.calendar.createEvent({
      calendarId,
      title: String(ctx.args.title),
      startAt: String(ctx.flags.start),
      endAt: ctx.flags.end !== undefined ? String(ctx.flags.end) : undefined,
      allDay: ctx.flags["all-day"] ? true : undefined,
      timezone: ctx.flags.timezone,
      rrule: ctx.flags.rrule ?? null,
      location: ctx.flags.location,
      url: ctx.flags.url,
      description: ctx.flags.description,
      status: ctx.flags.status as EventStatus | undefined,
      color: ctx.flags.color ?? null,
      reminders: parseReminderFlags(ctx.flags.reminder) ?? [],
      linkedNoteId: ctx.flags.note ?? null,
      linkedDeck: ctx.flags.deck ?? null,
    });
  },
});

command({
  name: "calendar update",
  summary: "Edit an event, or one/following occurrences of a recurring series.",
  args: [{ name: "id", required: true, description: "Event ID (master or override)." }],
  flags: [
    { name: "scope", type: "string", values: ["this", "following", "all"], default: "all", description: "Recurring edit scope." },
    { name: "occurrence", type: "string", description: "Original occurrence key (required for --scope this or following)." },
    { name: "calendar", short: "c", type: "string", description: "Move to another calendar ID or name." },
    { name: "title", type: "string", description: "New title." },
    { name: "start", type: "string", description: "New start timestamp or date." },
    { name: "end", type: "string", description: "New end timestamp or exclusive date." },
    { name: "all-day", type: "boolean", description: "Convert to all-day." },
    { name: "timed", type: "boolean", description: "Convert to timed." },
    { name: "timezone", type: "string", description: "New IANA timezone." },
    { name: "rrule", type: "string", description: "New RRULE (empty string clears recurrence)." },
    { name: "location", type: "string", description: "New location." },
    { name: "url", type: "string", description: "New URL (empty clears)." },
    { name: "description", type: "string", description: "New description." },
    { name: "status", type: "string", values: ["confirmed", "tentative", "cancelled"], description: "New status." },
    { name: "color", type: "string", description: "New hex color override (empty clears)." },
    { name: "reminder", type: "string", multiple: true, description: "Replace reminders (minutes before start; pass empty to clear)." },
    { name: "note", type: "string", description: "Linked note ID (empty clears)." },
    { name: "deck", type: "string", description: "Linked deck name (empty clears)." },
  ],
  writes: true,
  dryRun: true,
  examples: [
    'etude calendar update <id> --title "Review Session" --scope this --occurrence 2026-12-10T17:00:00.000Z',
    'etude calendar update <id> --location "Room 204" --scope following --occurrence 2026-12-15T17:00:00.000Z',
  ],
  output: "the updated (or newly created override/split) event object",
  run(ctx) {
    const calendarId = ctx.flags.calendar ? ctx.e.calendar.resolveCalendar(String(ctx.flags.calendar)).id : undefined;
    const allDay = ctx.flags["all-day"] ? true : ctx.flags.timed ? false : undefined;
    return ctx.e.calendar.updateEvent(
      String(ctx.args.id),
      {
        calendarId,
        title: ctx.flags.title,
        startAt: ctx.flags.start,
        endAt: ctx.flags.end,
        allDay,
        timezone: ctx.flags.timezone,
        rrule: ctx.flags.rrule !== undefined ? (ctx.flags.rrule ? String(ctx.flags.rrule) : null) : undefined,
        location: ctx.flags.location,
        url: ctx.flags.url,
        description: ctx.flags.description,
        status: ctx.flags.status as EventStatus | undefined,
        color: ctx.flags.color !== undefined ? (ctx.flags.color ? String(ctx.flags.color) : null) : undefined,
        reminders: parseReminderFlags(ctx.flags.reminder),
        linkedNoteId: ctx.flags.note !== undefined ? (ctx.flags.note ? String(ctx.flags.note) : null) : undefined,
        linkedDeck: ctx.flags.deck !== undefined ? (ctx.flags.deck ? String(ctx.flags.deck) : null) : undefined,
      },
      (ctx.flags.scope ?? "all") as EditScope,
      ctx.flags.occurrence ? String(ctx.flags.occurrence) : undefined,
    );
  },
});

command({
  name: "calendar remove",
  summary: "Delete an event, or one/following occurrences of a recurring series.",
  args: [{ name: "id", required: true, description: "Event ID." }],
  flags: [
    { name: "scope", type: "string", values: ["this", "following", "all"], default: "all", description: "Recurring deletion scope." },
    { name: "occurrence", type: "string", description: "Original occurrence key (required for --scope this or following)." },
  ],
  writes: true,
  dryRun: true,
  confirm: true,
  examples: [
    "etude calendar remove <id> --yes",
    "etude calendar remove <id> --scope this --occurrence 2026-12-10 --yes",
  ],
  output: "{ ok: true, deleted, scope }",
  run(ctx) {
    return ctx.e.calendar.deleteEvent(
      String(ctx.args.id),
      (ctx.flags.scope ?? "all") as EditScope,
      ctx.flags.occurrence ? String(ctx.flags.occurrence) : undefined,
    );
  },
});

command({
  name: "calendar import",
  summary: "Import an RFC 5545 .ics file (idempotent upsert by UID and RECURRENCE-ID).",
  args: [{ name: "file", required: true, description: "Path to the .ics file, or `-` to read from stdin." }],
  flags: [
    { name: "calendar", short: "c", type: "string", description: "Existing calendar ID or name to import into." },
    { name: "name", type: "string", description: "Create a new calendar with this name for the import." },
    { name: "color", type: "string", description: "Hex color (#rrggbb) when creating a new calendar.", placeholder: "HEX" },
  ],
  writes: true,
  dryRun: true,
  examples: ['etude calendar import schedule.ics --name "Term"', "cat export.ics | etude calendar import - --calendar Personal"],
  output: "{ calendar, created, updated, skipped }",
  run(ctx) {
    const ics = readSource(ctx, ctx.args.file);
    const calendarId = ctx.flags.calendar ? ctx.e.calendar.resolveCalendar(String(ctx.flags.calendar)).id : undefined;
    return ctx.e.calendar.importIcs({
      calendarId,
      calendarName: ctx.flags.name,
      color: ctx.flags.color,
      ics,
    });
  },
});

command({
  name: "calendar export",
  summary: "Export one, several, or all calendars as an RFC 5545 .ics file.",
  flags: [
    { name: "calendar", short: "c", type: "string", multiple: true, description: "Export only one or more calendar IDs or names (default: all calendars)." },
    { name: "output", short: "o", type: "string", description: "Write to this file instead of stdout.", placeholder: "PATH" },
  ],
  writes: true,
  examples: ["etude calendar export -o calendar.ics", "etude calendar export --calendar Personal"],
  output: "the .ics text (or { file } with -o)",
  async run(ctx) {
    const rawCals: string[] | undefined = ctx.flags.calendar?.length
      ? (Array.isArray(ctx.flags.calendar) ? ctx.flags.calendar : [ctx.flags.calendar]).map(String)
      : undefined;
    const calendarIds = rawCals?.length ? rawCals.map((ref) => ctx.e.calendar.resolveCalendar(ref).id) : undefined;
    const out = ctx.e.calendar.exportIcs({ calendarIds });
    if (ctx.flags.output) {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(ctx.flags.output, out);
      return { file: ctx.flags.output };
    }
    return out;
  },
});

command({
  name: "calendar subscribe",
  summary: "Subscribe to an external .ics or webcal:// feed URL (SSRF-checked).",
  args: [{ name: "url", required: true, description: "Feed URL (https://, http://, or webcal://)." }],
  flags: [
    { name: "name", type: "string", description: "Display name (defaults to feed title or hostname)." },
    { name: "color", type: "string", description: "Hex color (#rrggbb).", placeholder: "HEX" },
    { name: "description", type: "string", description: "Optional description." },
    { name: "no-sync", type: "boolean", description: "Create the subscription without fetching immediately." },
  ],
  writes: true,
  examples: ['etude calendar subscribe "https://example.org/holidays.ics" --name "Holidays"'],
  output: "{ calendar, created, updated, skipped }",
  async run(ctx) {
    return ctx.e.calendar.subscribe(
      {
        url: String(ctx.args.url),
        name: ctx.flags.name,
        color: ctx.flags.color,
        description: ctx.flags.description,
      },
      { sync: !ctx.flags["no-sync"] },
    );
  },
});

command({
  name: "calendar sync",
  summary: "Refresh one subscribed .ics calendar or all subscriptions.",
  args: [{ name: "calendar", required: false, description: "Subscribed calendar ID or name (omit with --all)." }],
  flags: [{ name: "all", type: "boolean", description: "Sync every subscribed .ics calendar." }],
  writes: true,
  examples: ["etude calendar sync Holidays", "etude calendar sync --all"],
  output: "{ calendar, created, updated, skipped } (or { results: [...] } with --all)",
  async run(ctx) {
    if (ctx.flags.all) {
      const subs = ctx.e.calendar.listCalendars().filter((c) => c.source === "ics");
      const results = [];
      for (const s of subs) {
        try {
          const r = await ctx.e.calendar.syncSubscribedCalendar(s.id);
          results.push({ id: s.id, name: r.calendar.name, ok: true, created: r.created, updated: r.updated, skipped: r.skipped });
        } catch (err) {
          results.push({ id: s.id, name: s.name, ok: false, error: (err as Error).message });
        }
      }
      return { results };
    }
    if (!ctx.args.calendar) throw new EtudeError("pass a calendar id/name or --all", 400);
    const cal = ctx.e.calendar.resolveCalendar(String(ctx.args.calendar));
    return ctx.e.calendar.syncSubscribedCalendar(cal.id);
  },
});
