import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { homeApi } from "@/lib/home";
import { api, type Agenda, type CalendarInfo, type CalendarOccurrence } from "@/lib/api";
import type { EventEditorSeed } from "./event-dialog";
import { createVisibilityEdits, phoneQueryWindow, viewQueryWindow, type CalendarView, type OverlayPrefs } from "./calendar-utils";
import type { Dispatch, RefObject, SetStateAction } from "react";

interface PickerMetaInput {
  setDecks: Dispatch<SetStateAction<string[]>>;
  setNotes: Dispatch<SetStateAction<{ id: string; title: string; }[]>>;
  editorSeed: EventEditorSeed | null;
  pickerLoadedRef: RefObject<boolean>;
  needPickerMeta: boolean;
}

export function usePickerMeta({ setDecks, setNotes, editorSeed, pickerLoadedRef, needPickerMeta }: PickerMetaInput) {
  useEffect(() => {
    if (!needPickerMeta) return;
    if (pickerLoadedRef.current && !editorSeed) return;
    let alive = true;
    if (editorSeed) {
      api
        .decks()
        .then((list) => alive && setDecks(list.map((d) => d.name)))
        .catch(() => {});
    }
    api
      .notes()
      .then((list) => {
        if (!alive) return;
        pickerLoadedRef.current = true;
        setNotes(list.filter((n) => n.kind !== "folder").map((n) => ({ id: n.id, title: n.title })));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [needPickerMeta, editorSeed]);
}

interface CalendarDataInput {
  isPhone: boolean;
  view: CalendarView;
  anchor: Date;
  overlays: OverlayPrefs;
  plannerOpen: boolean;
  showPastAgenda: boolean;
  calendars: CalendarInfo[];
  setCalendars: Dispatch<SetStateAction<CalendarInfo[]>>;
  events: CalendarOccurrence[];
  setEvents: Dispatch<SetStateAction<CalendarOccurrence[]>>;
  setForecast: Dispatch<SetStateAction<Record<string, number>>>;
  agenda: Agenda | null;
  setAgenda: Dispatch<SetStateAction<Agenda | null>>;
  setLoadedDays: Dispatch<SetStateAction<{ startDay: string; endDay: string; } | null>>;
  loadError: string | null;
  setLoadError: Dispatch<SetStateAction<string | null>>;
  reloadTick: number;
  setReloadTick: Dispatch<SetStateAction<number>>;
  isCompactWeek: boolean;
  todayKey: string;
  studyTodayKey: string;
  visibleCalIds: string[];
}

export function useCalendarData({ isPhone, view, anchor, overlays, plannerOpen, showPastAgenda, calendars, setCalendars, events, setEvents, setForecast, agenda, setAgenda, setLoadedDays, loadError, setLoadError, reloadTick, setReloadTick, isCompactWeek, todayKey, studyTodayKey, visibleCalIds }: CalendarDataInput) {
  // Fetch calendars + active window events + due-card forecast + agenda overlays.
  const win = useMemo(
    () =>
      isPhone
        ? phoneQueryWindow(anchor)
        : viewQueryWindow(anchor, view, showPastAgenda, isCompactWeek),
    [anchor, isPhone, view, showPastAgenda, isCompactWeek, todayKey],
  );
  const [todayDueCount, setTodayDueCount] = useState<number | null>(null);
  const winCoversStudyToday = win.startDay <= studyTodayKey && win.endDay >= studyTodayKey;

  const visibility = useRef(createVisibilityEdits()).current;
  useEffect(() => {
    let alive = true;
    const merge = visibility.startLoad();
    const needForecast = (overlays.due || (plannerOpen && winCoversStudyToday)) && (isPhone || view === "day" || view === "week" || view === "month");
    const needPastAgenda = isPhone || view !== "agenda" || showPastAgenda;
    Promise.all([
      api.calendars(),
      api.calendarEvents({ start: win.start, end: win.end, forecast: needForecast }),
      api.agenda(needPastAgenda),
    ])
      .then(([cals, evRes, ag]) => {
        if (!alive) return;
        setCalendars(merge(cals));
        setEvents(evRes.events);
        const fc = evRes.forecast ?? {};
        setForecast(fc);
        if (needForecast && winCoversStudyToday) {
          setTodayDueCount(fc[studyTodayKey] ?? 0);
        }
        setAgenda(ag);
        setLoadedDays({ startDay: win.startDay, endDay: win.endDay });
        setLoadError(null);
      })
      .catch((err) => {
        if (!alive) return;
        const msg = (err as Error).message;
        setLoadError(msg);
        // The phone shows the error in place of the day.
        if (!isPhone) toast.error(msg);
      });
    return () => {
      alive = false;
    };
  }, [win.start, win.end, win.startDay, win.endDay, isPhone, overlays.due, plannerOpen, winCoversStudyToday, studyTodayKey, view, showPastAgenda, reloadTick, todayKey, visibility]);

  // Ensure the Daily Planner Due Reviews Bridge has today's due count even on Year/Agenda views or off-today windows.
  useEffect(() => {
    const coveredByMainFetch = winCoversStudyToday && (isPhone || view === "day" || view === "week" || view === "month");
    if (!plannerOpen || coveredByMainFetch) return;
    let alive = true;
    void api
      .calendarEvents({ start: studyTodayKey, end: studyTodayKey, forecast: true })
      .then((res) => {
        if (alive) setTodayDueCount(res.forecast?.[studyTodayKey] ?? 0);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [plannerOpen, winCoversStudyToday, isPhone, view, studyTodayKey, reloadTick]);

  // Reload on window focus so CLI/MCP/other-tab changes appear immediately.
  useEffect(() => {
    const onFocus = () => setReloadTick((n) => n + 1);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  // Build visible events (instant optimistic filtering when toggling a calendar checkbox).
  const visibleIdSet = useMemo(() => new Set(visibleCalIds), [visibleCalIds]);
  const visibleEvents = useMemo(
    () => events.filter((ev) => visibleIdSet.has(ev.calendarId)),
    [events, visibleIdSet],
  );
  const agendaItems = useMemo(() => agenda?.items ?? [], [agenda]);

  // A quiet week (or a hidden calendar) doesn't mean the collection has never been used.
  // Home checks all dates. Only ask when the unfiltered calendar and overlays look empty.
  const maybeUnused = view !== "agenda" && !!agenda && !loadError && !events.length && !agendaItems.length &&
    calendars.length === 1 && calendars[0].isDefault && calendars[0].visible && calendars[0].source === "local";
  const [unusedAt, setUnusedAt] = useState<number | null>(null);
  useEffect(() => {
    if (!maybeUnused) {
      setUnusedAt(null);
      return;
    }
    let live = true;
    void homeApi.activity().then(({ hasCalendarEvents }) => {
      if (live && hasCalendarEvents === false) setUnusedAt(reloadTick);
    }).catch(() => {}); // Unknown: keep the ordinary grid.
    return () => { live = false; };
  }, [maybeUnused, reloadTick]);
  const showHint = maybeUnused && unusedAt === reloadTick;
  return { agendaItems, visibility, visibleEvents, win, showHint, todayDueCount };
}
