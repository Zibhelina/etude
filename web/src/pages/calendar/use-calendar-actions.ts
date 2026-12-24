import { useCallback } from "react";
import { toast } from "sonner";
import { api, type CalendarEditScope, type CalendarEvent, type CalendarEventInput, type CalendarInfo, type CalendarOccurrence } from "@/lib/api";
import type { EventEditorSeed } from "./event-dialog";
import { addDaysKey, calendarEditPatch, createVisibilityEdits, dayKey, diffDaysKey, fromDayKey } from "./calendar-utils";
import { downloadIcs } from "./calendar-prefs";
import type { Dispatch, SetStateAction } from "react";
import type { TranslateParams } from "@/lib/i18n";

export type PendingMove = {
  event: CalendarOccurrence;
  startAt: string;
  endAt: string;
  allDay?: boolean;
};

interface CalendarActionsInput {
  t: (key: string, params?: TranslateParams) => string;
  showPastAgenda: boolean;
  calendars: CalendarInfo[];
  setCalendars: Dispatch<SetStateAction<CalendarInfo[]>>;
  setSyncingIds: Dispatch<SetStateAction<Set<string>>>;
  setPopover: Dispatch<SetStateAction<{ event: CalendarOccurrence; rect: DOMRect; } | null>>;
  editorSeed: EventEditorSeed | null;
  calForm: { open: boolean; editing: CalendarInfo | null; };
  setPendingMove: Dispatch<SetStateAction<PendingMove | null>>;
  refresh: () => void;
  visibility: ReturnType<typeof createVisibilityEdits>;
  onEventCreated?: (ev: CalendarEvent) => void;
  onEventUpdated?: (ev: CalendarEvent, previousEventId?: string) => void;
  onEventDeleted?: (eventId: string) => void;
  onCalendarDeleted?: (calendarId: string) => void;
}

export function useCalendarActions({ t, showPastAgenda, calendars, setCalendars, setSyncingIds, setPopover, editorSeed, calForm, setPendingMove, refresh, visibility, onEventCreated, onEventUpdated, onEventDeleted, onCalendarDeleted }: CalendarActionsInput) {
  // ---------------------------------------------------------------- Handlers

  const handleToggleCalendar = async (cal: CalendarInfo) => {
    const next = !cal.visible;
    const edit = visibility.edit(cal.id, cal.visible, next);
    setCalendars((prev) => prev.map((c) => (c.id === cal.id ? { ...c, visible: next } : c)));
    try {
      await api.updateCalendar(cal.id, { visible: next });
      edit.saved();
    } catch (err) {
      const back = edit.failed();
      if (back !== null) setCalendars((prev) => prev.map((c) => (c.id === cal.id ? { ...c, visible: back } : c)));
      toast.error((err as Error).message);
    }
  };

  const handleSubmitCalendarForm = async (data: { name: string; color: string; description: string; isDefault?: boolean }) => {
    if (calForm.editing) {
      await api.updateCalendar(calForm.editing.id, data);
      toast.success(`Updated “${data.name}”`);
    } else {
      await api.createCalendar(data);
      toast.success(`Created “${data.name}”`);
    }
    refresh();
  };

  const handleSubscribe = async (data: { url: string; name: string; color: string }) => {
    const fallbackName = (() => {
      try {
        return new URL(data.url.replace(/^webcals?:\/\//i, "https://")).hostname;
      } catch {
        return "Subscribed calendar";
      }
    })();
    const cal = await api.createCalendar({
      name: data.name || fallbackName,
      color: data.color,
      source: "ics",
      sourceUrl: data.url,
    });
    setSyncingIds((prev) => new Set(prev).add(cal.id));
    try {
      const res = await api.syncCalendar(cal.id);
      toast.success(`Subscribed to “${res.calendar.name}” (${res.created} imported)`);
    } catch (err) {
      toast.error(`Saved subscription, but sync failed: ${(err as Error).message}`);
    } finally {
      setSyncingIds((prev) => {
        const next = new Set(prev);
        next.delete(cal.id);
        return next;
      });
      refresh();
    }
  };

  const handleSyncCalendar = async (cal: CalendarInfo) => {
    setSyncingIds((prev) => new Set(prev).add(cal.id));
    try {
      const res = await api.syncCalendar(cal.id);
      toast.success(`Synced “${cal.name}”: ${res.created} added, ${res.updated} updated`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSyncingIds((prev) => {
        const next = new Set(prev);
        next.delete(cal.id);
        return next;
      });
      refresh();
    }
  };

  const handleDeleteCalendar = async (cal: CalendarInfo) => {
    await api.deleteCalendar(cal.id);
    onCalendarDeleted?.(cal.id);
    toast.success(`Deleted “${cal.name}”`);
    setPopover(null);
    refresh();
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const targetId = calendars.find((c) => c.isDefault && c.source === "local")?.id ?? calendars.find((c) => c.source === "local")?.id;
      const res = await api.importCalendarIcs({ calendarId: targetId, ics: text });
      toast.success(`Imported into “${res.calendar.name}”: ${res.created} added, ${res.updated} updated, ${res.skipped} unchanged`);
      refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleExportCalendar = async (cal?: CalendarInfo) => {
    try {
      const name = cal ? `${cal.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "calendar"}.ics` : "etude-calendar.ics";
      await downloadIcs(api.calendarExportIcsUrl(cal?.id), name);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleExportAgendaIcs = async (kind?: "exam" | "task") => {
    try {
      await downloadIcs(api.agendaIcsUrl(showPastAgenda, kind), "etude-agenda.ics");
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleSaveEvent = async (input: CalendarEventInput, scope: CalendarEditScope) => {
    if (editorSeed?.mode === "edit" && editorSeed.event) {
      const ev = editorSeed.event;
      const updated = await api.updateCalendarEvent(ev.id, {
        ...calendarEditPatch(ev, input),
        scope,
        occurrenceKey: ev.occurrenceKey,
      });
      onEventUpdated?.(updated, ev.id);
      toast.success(t("calendar.event.updated"));
    } else {
      const created = await api.createCalendarEvent(input);
      onEventCreated?.(created);
      toast.success(t("calendar.event.created"));
    }
    setPopover(null);
    refresh();
  };

  const handleDeleteEvent = async (ev: CalendarOccurrence, scope: CalendarEditScope) => {
    await api.deleteCalendarEvent(ev.id, { scope, occurrenceKey: ev.occurrenceKey });
    onEventDeleted?.(ev.id);
    if (scope === "all" && ev.masterId && ev.masterId !== ev.id) onEventDeleted?.(ev.masterId);
    toast.success(t("calendar.event.deleted"));
    setPopover(null);
    refresh();
  };

  const handleDuplicateEvent = async (ev: CalendarOccurrence) => {
    try {
      await api.createCalendarEvent({
        calendarId: ev.calendarId,
        title: `${ev.title} (copy)`,
        description: ev.description,
        location: ev.location,
        url: ev.url,
        startAt: ev.startAt,
        endAt: ev.endAt,
        allDay: ev.allDay,
        timezone: ev.timezone,
        rrule: null,
        status: ev.status,
        color: ev.color,
        reminders: ev.reminders,
        linkedNoteId: ev.linkedNoteId,
        linkedDeck: ev.linkedDeck,
      });
      toast.success(t("calendar.event.duplicated"));
      setPopover(null);
      refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const applyMove = useCallback(async (move: PendingMove, scope: CalendarEditScope) => {
    try {
      const updated = await api.updateCalendarEvent(move.event.id, {
        startAt: move.startAt,
        endAt: move.endAt,
        allDay: move.allDay,
        scope,
        occurrenceKey: move.event.occurrenceKey,
      });
      onEventUpdated?.(updated, move.event.id);
      refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [onEventUpdated, refresh]);

  const handleMoveOrResizeTimed = useCallback((ev: CalendarOccurrence, startIso: string, endIso: string) => {
    const move: PendingMove = { event: ev, startAt: startIso, endAt: endIso };
    if (ev.isRecurring && !ev.isOverride) {
      setPendingMove(move);
    } else {
      void applyMove(move, ev.isOverride ? "this" : "all");
    }
  }, [applyMove]);

  const handleMoveEventToDay = useCallback((ev: CalendarOccurrence, targetDayKey: string) => {
    let startAt: string;
    let endAt: string;
    if (ev.allDay) {
      const span = Math.max(1, diffDaysKey(ev.startAt, ev.endAt));
      if (targetDayKey === ev.startAt) return;
      startAt = targetDayKey;
      endAt = addDaysKey(targetDayKey, span);
    } else {
      const oldStart = new Date(ev.startAt);
      const oldDay = dayKey(oldStart);
      if (targetDayKey === oldDay) return;
      const durMs = Math.max(0, Date.parse(ev.endAt) - Date.parse(ev.startAt));
      const targetDate = fromDayKey(targetDayKey);
      const nextStart = new Date(
        targetDate.getFullYear(),
        targetDate.getMonth(),
        targetDate.getDate(),
        oldStart.getHours(),
        oldStart.getMinutes(),
        oldStart.getSeconds(),
      );
      startAt = nextStart.toISOString();
      endAt = new Date(nextStart.getTime() + durMs).toISOString();
    }
    const move: PendingMove = { event: ev, startAt, endAt, allDay: ev.allDay };
    if (ev.isRecurring && !ev.isOverride) setPendingMove(move);
    else void applyMove(move, ev.isOverride ? "this" : "all");
  }, [applyMove]);
  return { handleImportFile, handleToggleCalendar, handleSyncCalendar, handleExportCalendar, handleMoveOrResizeTimed, handleMoveEventToDay, handleExportAgendaIcs, handleDuplicateEvent, handleDeleteEvent, handleSaveEvent, handleSubmitCalendarForm, handleSubscribe, applyMove, handleDeleteCalendar };
}
