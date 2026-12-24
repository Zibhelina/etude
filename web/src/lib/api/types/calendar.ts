export type AgendaItem =
  | { kind: "exam"; /** Local day, YYYY-MM-DD. */ date: string; at: string; title: string; deck: string; cards: number; unseen: number }
  | { kind: "task"; date: string; title: string; noteId: string; board: string; column: string; cardId: string; propertyId?: string };

export interface Agenda {
  today: string;
  items: AgendaItem[];
}

export type CalendarSource = "local" | "ics";

export type CalendarEventStatus = "confirmed" | "tentative" | "cancelled";

export type CalendarEditScope = "this" | "following" | "all";

export interface CalendarInfo {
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
  startAt: string;
  endAt: string;
  allDay: boolean;
  timezone: string;
  rrule: string | null;
  exdates: string[];
  recurrenceId: string | null;
  status: CalendarEventStatus;
  color: string | null;
  reminders: number[];
  linkedNoteId: string | null;
  linkedDeck: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarOccurrence extends CalendarEvent {
  masterId: string;
  occurrenceKey: string;
  isRecurring: boolean;
  isOverride: boolean;
}

export interface CalendarEventInput {
  calendarId?: string;
  title: string;
  description?: string;
  location?: string;
  url?: string;
  startAt: string;
  endAt?: string;
  allDay?: boolean;
  timezone?: string;
  rrule?: string | null;
  status?: CalendarEventStatus;
  color?: string | null;
  reminders?: number[];
  linkedNoteId?: string | null;
  linkedDeck?: string | null;
}

export interface CalendarImportResult {
  calendar: CalendarInfo;
  created: number;
  updated: number;
  skipped: number;
}
