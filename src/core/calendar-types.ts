import type { DnsLookupFn } from "./calendar-ics.ts";
import type { Db } from "./db.ts";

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

export const MAX_NAME_LEN = 120;

export const MAX_TITLE_LEN = 500;

export const MAX_REMINDERS = 16;

export interface CalendarStoreOpts {
  dayStartHour?: () => number;
  dueByDay?: (deck: string, type: string, cache: Map<string, boolean>) => boolean;
  now?: () => Date;
}

/** What the calendar modules need from the store. */
export interface CalendarHost {
  readonly db: Db;
  /** The newest refresh of each subscription; an older one that finishes later is dropped. */
  readonly refreshes: Map<string, symbol>;
  readonly dueByDay: CalendarStoreOpts["dueByDay"];
  getNow(): Date;
  getDayStartHour(): number;
  nowIso(): string;
  ensureDefaultCalendar(): Calendar;
  getCalendar(id: string): Calendar;
  listCalendars(): Calendar[];
  createCalendar(input: CreateCalendarInput): Calendar;
  getEvent(id: string): CalendarEvent;
  listRawEvents(opts?: { calendarIds?: string[]; includeCancelled?: boolean }): CalendarEvent[];
  createEvent(input: CalendarEventInput): CalendarEvent;
  syncSubscribedCalendar(id: string, opts?: SyncCalendarOpts, adoptFeedName?: boolean): Promise<IcsImportResult>;
}
