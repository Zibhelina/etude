import type { AgendaItem, Agenda, CalendarSource, CalendarEditScope, CalendarInfo, CalendarEvent, CalendarOccurrence, CalendarEventInput, CalendarImportResult } from "./types/calendar";
import { call, qs } from "./client";

export const calendarApi = {
  agenda: (past = false) => call<Agenda>("GET", `/api/agenda${qs({ past: past ? 1 : undefined })}`),
  agendaIcsUrl: (past: boolean, kind?: AgendaItem["kind"]) => `/api/agenda.ics${qs({ past: past ? 1 : undefined, kind })}`,
  calendars: () => call<CalendarInfo[]>("GET", "/api/calendars"),
  createCalendar: (input: { name: string; color?: string; description?: string; visible?: boolean; source?: CalendarSource; sourceUrl?: string | null; isDefault?: boolean }) =>
    call<CalendarInfo>("POST", "/api/calendars", input),
  updateCalendar: (id: string, patch: { name?: string; color?: string; description?: string; visible?: boolean; sourceUrl?: string | null; isDefault?: boolean; sortOrder?: number }) =>
    call<CalendarInfo>("PATCH", `/api/calendars/${encodeURIComponent(id)}`, patch),
  deleteCalendar: (id: string) => call<{ ok: true; id: string; deletedEvents: number }>("DELETE", `/api/calendars/${encodeURIComponent(id)}`, {}),
  syncCalendar: (id: string) => call<CalendarImportResult>("POST", `/api/calendars/${encodeURIComponent(id)}/sync`, {}),
  calendarEvents: (opts: { start: string; end: string; calendarIds?: string[]; q?: string; forecast?: boolean; includeCancelled?: boolean }) => {
    const p = new URLSearchParams({ start: opts.start, end: opts.end });
    if (opts.calendarIds !== undefined) p.set("calendars", opts.calendarIds.join(","));
    if (opts.q) p.set("q", opts.q);
    if (opts.forecast) p.set("forecast", "1");
    if (opts.includeCancelled) p.set("includeCancelled", "1");
    return call<{ events: CalendarOccurrence[]; forecast?: Record<string, number> }>("GET", `/api/calendar/events?${p.toString()}`);
  },
  calendarEvent: (id: string) => call<CalendarEvent>("GET", `/api/calendar/events/${encodeURIComponent(id)}`),
  createCalendarEvent: (input: CalendarEventInput) => call<CalendarEvent>("POST", "/api/calendar/events", input),
  updateCalendarEvent: (id: string, patch: Partial<CalendarEventInput> & { scope?: CalendarEditScope; occurrenceKey?: string }) =>
    call<CalendarEvent>("PATCH", `/api/calendar/events/${encodeURIComponent(id)}`, patch),
  deleteCalendarEvent: (id: string, opts: { scope?: CalendarEditScope; occurrenceKey?: string } = {}) =>
    call<{ ok: true; deleted: number; scope: CalendarEditScope }>("DELETE", `/api/calendar/events/${encodeURIComponent(id)}`, opts),
  importCalendarIcs: (input: { calendarId?: string; calendarName?: string; color?: string; ics: string }) =>
    call<CalendarImportResult>("POST", "/api/calendar/import", input),
  calendarExportIcsUrl: (calendarId?: string) => `/api/calendar/export.ics${qs({ calendarId })}`,
};
