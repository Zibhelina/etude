// Unified local-first Calendar screen served at both /calendar and /agenda.
// Supports Day, Week (7-day or 5-day workweek), Month, Year, and Agenda views,
// collapsible sidebar rail, .ics import/export & subscription sync, Etude overlays
// (Exams, Board tasks, FSRS Due cards), live search, and keyboard shortcuts.
import { useVisibleInterval } from "@/lib/use-visible-interval";
import { Action, SearchField } from "@/components/ui/workspace";
import { saveBlobFile } from "@/lib/local-url";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  Ellipsis,
  PanelLeft,
  Plus,
  Search,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { homeApi } from "@/lib/home";
import {
  api,
  peekSettings,
  type Agenda,
  type AgendaItem,
  type CalendarEditScope,
  type CalendarEventInput,
  type CalendarInfo,
  type CalendarOccurrence,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import { usePhone } from "@/lib/phone";
import { navigate, useLocation } from "@/lib/router";
import { pulseShellMotion } from "@/lib/shell-motion";
import { etudeFetch } from "@/lib/transport";
import { CalendarRail } from "./calendar-rail";
import { TimeGrid } from "./time-grid";
import { MonthView } from "./month-view";
import { YearView } from "./year-view";
import { AgendaView } from "./agenda-view";
import { EventPopover } from "./event-popover";
import { EventDialog, type EventEditorSeed } from "./event-dialog";
import {
  CalendarFormDialog,
  DeleteCalendarDialog,
  ScopeDialog,
  SubscribeDialog,
} from "./calendar-dialogs";
import {
  CALENDAR_SWATCHES,
  EXAM_COLOR,
  TASK_COLOR,
  addDaysKey,
  calendarClockKey,
  calendarEditPatch,
  dateFromCalendarClockKey,
  dayKey,
  diffDaysKey,
  dueBadgeDestination,
  eventColor,
  formatEventWhen,
  formatRolloverHour,
  formatViewHeading,
  fromDayKey,
  isPreRolloverWindow,
  normalizeDayStartHour,
  rolloverNoticeText,
  safeTag,
  stepAnchor,
  studyDayKey,
  threeDayWindowOf,
  viewQueryWindow,
  weekDaysOf,
  type CalendarView,
  type OverlayPrefs,
} from "./calendar-utils";
import "./calendar.css";

const VIEW_KEY = "etude.calendar.view";
const OVERLAY_KEY = "etude.calendar.overlays";
const WEEKENDS_KEY = "etude.calendar.weekends";
const RAIL_KEY = "etude.calendar.rail";

const VIEWS: { id: CalendarView; label: string; key: string }[] = [
  { id: "day", label: "Day", key: "D" },
  { id: "week", label: "Week", key: "W" },
  { id: "month", label: "Month", key: "M" },
  { id: "year", label: "Year", key: "Y" },
  { id: "agenda", label: "Agenda", key: "A" },
];

function readInitialView(isPhone: boolean): CalendarView {
  if (isPhone || (typeof window !== "undefined" && window.innerWidth <= 680)) {
    return "day";
  }
  try {
    const raw = localStorage.getItem(VIEW_KEY);
    if (raw === "day" || raw === "week" || raw === "month" || raw === "year" || raw === "agenda") return raw;
  } catch {}
  return "week";
}

function readOverlays(): OverlayPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(OVERLAY_KEY) ?? "{}");
    return {
      exams: raw.exams !== false,
      tasks: raw.tasks !== false,
      due: raw.due !== false,
    };
  } catch {
    return { exams: true, tasks: true, due: true };
  }
}

function readWeekends(): boolean {
  try {
    return localStorage.getItem(WEEKENDS_KEY) !== "0";
  } catch {
    return true;
  }
}

function readRailOpen(): boolean {
  if (typeof window !== "undefined" && window.innerWidth <= 980) return false;
  try {
    return localStorage.getItem(RAIL_KEY) !== "0";
  } catch {
    return true;
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ||
    Boolean(el.closest?.("[contenteditable=true], .cm-editor, iframe, .excalidraw, [data-agent-panel], [data-minimi-chat]"))
  );
}

async function downloadIcs(url: string, fallbackName: string) {
  const res = await etudeFetch(url);
  if (!res.ok) throw new Error(res.statusText || `HTTP ${res.status}`);
  await saveBlobFile(await res.blob(), fallbackName);
}

type PendingMove = {
  event: CalendarOccurrence;
  startAt: string;
  endAt: string;
  allDay?: boolean;
};

type SearchHit =
  | { kind: "event"; key: string; title: string; subtitle: string; color: string; date: Date; event: CalendarOccurrence }
  | { kind: "agenda"; key: string; title: string; subtitle: string; color: string; date: Date; item: AgendaItem };

export function CalendarPage() {
  const { locale, t } = useI18n();
  const importRef = useRef<HTMLInputElement>(null);
  const chooseIcs = useCallback(() => importRef.current?.click(), []);
  const isPhone = usePhone();
  const tag = safeTag(locale);

  const { params } = useLocation();
  const [view, setViewState] = useState<CalendarView>(() => params.get("view") === "agenda" ? "agenda" : readInitialView(isPhone));
  const [anchor, setAnchor] = useState<Date>(() => new Date());
  const [railOpen, setRailOpen] = useState<boolean>(readRailOpen);
  const [overlays, setOverlays] = useState<OverlayPrefs>(readOverlays);
  const [showWeekends, setShowWeekends] = useState<boolean>(readWeekends);
  const [showPastAgenda, setShowPastAgenda] = useState(false);

  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [events, setEvents] = useState<CalendarOccurrence[]>([]);
  const [forecast, setForecast] = useState<Record<string, number>>({});
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const [decks, setDecks] = useState<string[]>([]);
  const [notes, setNotes] = useState<{ id: string; title: string }[]>([]);
  const [syncingIds, setSyncingIds] = useState<Set<string>>(() => new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Interactive overlays & dialogs
  const [popover, setPopover] = useState<{ event: CalendarOccurrence; rect: DOMRect } | null>(null);
  const [editorSeed, setEditorSeed] = useState<EventEditorSeed | null>(null);
  const [calForm, setCalForm] = useState<{ open: boolean; editing: CalendarInfo | null }>({ open: false, editing: null });
  const [subOpen, setSubOpen] = useState(false);
  const [deletingCal, setDeletingCal] = useState<CalendarInfo | null>(null);
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null);

  // Live toolbar search
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchDropdownOpen = searchOpen && searchQuery.trim().length > 0;
  const searchPresence = usePresence(searchDropdownOpen, EXIT_MS.pop);
  const shownSearch = useRetainedValue(
    searchDropdownOpen ? { hits: searchHits, query: searchQuery.trim(), busy: searchBusy } : null,
    searchPresence.mounted,
  );

  // Semantic container breakpoint booleans so resizing never triggers pixel-by-pixel Calendar re-renders.
  const shellRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const panelId = useId();
  type CalBreakpoints = {
    narrowRail: boolean;
    compactSearch: boolean;
    compactHeading: boolean;
    compactWeek: boolean;
    compactMonth: boolean;
    wideEnoughToPersistView: boolean;
  };
  const computeBp = (sw: number, mw: number): CalBreakpoints => ({
    narrowRail: sw <= 900,
    compactSearch: sw <= 880,
    compactHeading: sw <= 460 || (sw > 740 && sw < 980),
    compactWeek: mw < 600,
    compactMonth: mw < 560,
    wideEnoughToPersistView: sw > 680,
  });
  const [bp, setBp] = useState<CalBreakpoints>(() => {
    const init = typeof window !== "undefined" ? window.innerWidth : 1200;
    return computeBp(init, init);
  });
  const prevOverlayRef = useRef<boolean | null>(null);

  useLayoutEffect(() => {
    const shell = shellRef.current;
    const main = mainRef.current;
    if (!shell) return;
    let sw = Math.round(shell.getBoundingClientRect().width);
    let mw = main ? Math.round(main.getBoundingClientRect().width) : sw;
    const commit = () => {
      if (sw <= 0 && mw <= 0) return;
      const next = computeBp(sw || 1200, (mw || sw) || 1200);
      setBp((prev) =>
        prev.narrowRail === next.narrowRail &&
        prev.compactSearch === next.compactSearch &&
        prev.compactHeading === next.compactHeading &&
        prev.compactWeek === next.compactWeek &&
        prev.compactMonth === next.compactMonth &&
        prev.wideEnoughToPersistView === next.wideEnoughToPersistView
          ? prev
          : next,
      );
    };
    commit();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const inlineSize = entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
        const w = Math.round(inlineSize);
        if (w <= 0) continue;
        if (entry.target === shell) sw = w;
        else if (entry.target === main) mw = w;
      }
      commit();
    });
    ro.observe(shell);
    if (main) ro.observe(main);
    return () => ro.disconnect();
  }, []);

  const isRailOverlay = bp.narrowRail;
  const isCompactSearch = bp.compactSearch;
  const isCompactHeading = bp.compactHeading;
  const isCompactWeek = isPhone || bp.compactWeek;
  const isCompactMonth = isPhone || bp.compactMonth;

  // Automatically collapse an open docked rail when the pane starts narrow or shrinks into overlay mode.
  useEffect(() => {
    const prev = prevOverlayRef.current;
    prevOverlayRef.current = isRailOverlay;
    if (isRailOverlay && (prev === null || prev === false)) {
      setRailOpen(false);
    }
  }, [isRailOverlay]);

  const [clockKey, setClockKey] = useState(() => calendarClockKey(new Date()));
  useVisibleInterval(() => setClockKey(calendarClockKey(new Date())), 30_000);
  useEffect(() => {
    const checkDay = () => { if (!document.hidden) setClockKey(calendarClockKey(new Date())); };
    window.addEventListener("focus", checkDay);
    return () => window.removeEventListener("focus", checkDay);
  }, []);

  const todayKey = useMemo(() => clockKey.split("|")[0], [clockKey]);
  const clockDate = useMemo(() => dateFromCalendarClockKey(clockKey), [clockKey]);

  const [dayStartHour, setDayStartHour] = useState<number>(() => normalizeDayStartHour(peekSettings()?.dayStartHour));
  useEffect(() => {
    let alive = true;
    api.settings().then((s) => {
      if (alive && typeof s?.dayStartHour === "number") setDayStartHour(normalizeDayStartHour(s.dayStartHour));
    }).catch(() => {});
    return () => { alive = false; };
  }, [reloadTick]);

  const studyTodayKey = useMemo(() => studyDayKey(clockDate, dayStartHour), [clockDate, dayStartHour]);
  const rolloverHourLabel = useMemo(
    () => (isPreRolloverWindow(clockDate, dayStartHour) ? formatRolloverHour(dayStartHour, tag) : null),
    [clockDate, dayStartHour, tag],
  );
  const rolloverNotice = useMemo(() => {
    if (!rolloverHourLabel) return null;
    const studyDateStr = new Intl.DateTimeFormat(tag, { month: "short", day: "numeric" }).format(fromDayKey(studyTodayKey));
    return rolloverNoticeText(studyDateStr, rolloverHourLabel, t);
  }, [rolloverHourLabel, studyTodayKey, tag, t]);

  const setView = useCallback(
    (next: CalendarView) => {
      setViewState(next);
      if (bp.wideEnoughToPersistView) {
        try {
          localStorage.setItem(VIEW_KEY, next);
        } catch {}
      }
    },
    [bp.wideEnoughToPersistView],
  );

  const toggleRail = useCallback(() => {
    pulseShellMotion(200);
    setRailOpen((prev) => {
      const next = !prev;
      if (!isRailOverlay) {
        try {
          localStorage.setItem(RAIL_KEY, next ? "1" : "0");
        } catch {}
      }
      return next;
    });
  }, [isRailOverlay]);

  const toggleOverlay = useCallback((key: keyof OverlayPrefs) => {
    setOverlays((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(OVERLAY_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const toggleWeekends = useCallback(() => {
    setShowWeekends((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(WEEKENDS_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  }, []);

  const refresh = useCallback(() => setReloadTick((n) => n + 1), []);

  const calMap = useMemo(() => new Map(calendars.map((c) => [c.id, c])), [calendars]);
  const noteTitleMap = useMemo(() => new Map(notes.map((n) => [n.id, n.title])), [notes]);
  const visibleCalIds = useMemo(() => calendars.filter((c) => c.visible).map((c) => c.id), [calendars]);
  const defaultColor = useMemo(
    () => calendars.find((c) => c.isDefault)?.color ?? calendars[0]?.color ?? CALENDAR_SWATCHES[0].hex,
    [calendars],
  );

  // Lazy-load deck & note lists only when the Event Editor dialog opens or a popover needs a linked note title.
  const pickerLoadedRef = useRef(false);
  const needPickerMeta = Boolean(editorSeed) || Boolean(popover?.event.linkedNoteId);
  useEffect(() => {
    if (!needPickerMeta) return;
    if (pickerLoadedRef.current && !editorSeed) return;
    let alive = true;
    pickerLoadedRef.current = true;
    if (editorSeed) {
      api
        .decks()
        .then((list) => alive && setDecks(list.map((d) => d.name)))
        .catch(() => {});
    }
    api
      .notes()
      .then((list) => alive && setNotes(list.filter((n) => n.kind !== "folder").map((n) => ({ id: n.id, title: n.title }))))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [needPickerMeta, editorSeed]);

  // Fetch calendars + active window events + due-card forecast + agenda overlays.
  const win = useMemo(
    () => viewQueryWindow(anchor, view, showPastAgenda, isCompactWeek),
    [anchor, view, showPastAgenda, isCompactWeek, todayKey],
  );

  useEffect(() => {
    let alive = true;
    const needForecast = overlays.due && (view === "day" || view === "week" || view === "month");
    const needPastAgenda = view !== "agenda" || showPastAgenda;
    Promise.all([
      api.calendars(),
      api.calendarEvents({ start: win.start, end: win.end, forecast: needForecast }),
      api.agenda(needPastAgenda),
    ])
      .then(([cals, evRes, ag]) => {
        if (!alive) return;
        setCalendars(cals);
        setEvents(evRes.events);
        setForecast(evRes.forecast ?? {});
        setAgenda(ag);
        setLoadError(null);
      })
      .catch((err) => {
        if (!alive) return;
        const msg = (err as Error).message;
        setLoadError(msg);
        toast.error(msg);
      });
    return () => {
      alive = false;
    };
  }, [win.start, win.end, overlays.due, view, showPastAgenda, reloadTick, todayKey]);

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

  // Debounced live search across events (-180d..+365d) + exams + tasks.
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchHits([]);
      setSearchBusy(false);
      return;
    }
    let alive = true;
    setSearchBusy(true);
    const timer = window.setTimeout(async () => {
      try {
        const now = new Date();
        const start = new Date(now.getFullYear(), now.getMonth() - 6, 1).toISOString();
        const end = new Date(now.getFullYear(), now.getMonth() + 12, 1).toISOString();
        const res = await api.calendarEvents({ start, end, q });
        if (!alive) return;
        const low = q.toLowerCase();
        const hits: SearchHit[] = [];
        for (const ev of res.events.slice(0, 24)) {
          const dt = ev.allDay ? fromDayKey(ev.startAt) : new Date(ev.startAt);
          hits.push({
            kind: "event",
            key: `ev:${ev.id}:${ev.occurrenceKey}`,
            title: ev.title,
            subtitle: formatEventWhen(ev, tag),
            color: eventColor(ev, calMap),
            date: dt,
            event: ev,
          });
        }
        for (const item of agendaItems) {
          const text = item.kind === "exam" ? `${item.title} ${item.deck}` : `${item.title} ${item.board} ${item.column}`;
          if (!text.toLowerCase().includes(low)) continue;
          hits.push({
            kind: "agenda",
            key: item.kind === "exam" ? `exam:${item.deck}` : `task:${item.noteId}:${item.cardId}:${item.propertyId ?? ""}`,
            title: item.kind === "exam" ? `Exam: ${item.title}` : item.title,
            subtitle: item.date,
            color: item.kind === "exam" ? EXAM_COLOR : TASK_COLOR,
            date: fromDayKey(item.date),
            item,
          });
        }
        setSearchHits(hits.slice(0, 30));
      } catch {
        if (alive) setSearchHits([]);
      } finally {
        if (alive) setSearchBusy(false);
      }
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery, agendaItems, calMap, tag]);

  const handleNewEvent = useCallback(() => {
    // The agenda always starts from today, regardless of the last grid selection.
    if (view === "agenda" || dayKey(anchor) === dayKey(new Date())) {
      setEditorSeed({ mode: "create" });
      return;
    }
    const start = new Date(anchor);
    start.setHours(9, 0, 0, 0);
    setEditorSeed({ mode: "create", startAt: start.toISOString() });
  }, [anchor, view]);

  // Keyboard shortcuts (inactive while typing, unfocused in split view, or when a dialog is open).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || e.isComposing) return;
      if (shellRef.current?.closest(".notes-split.is-multi .note-pane:not(.is-focus)")) return;
      const hasOverlay = !!document.querySelector('[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"]), [role="menu"]:not([data-state="closed"])');
      if (e.key === "Escape") {
        if (popover) {
          e.preventDefault();
          setPopover(null);
          return;
        }
        if (hasOverlay) return;
        if (searchOpen || mobileSearchOpen) {
          e.preventDefault();
          setSearchOpen(false);
          setMobileSearchOpen(false);
          searchRef.current?.blur();
          return;
        }
        if (isRailOverlay && railOpen) {
          e.preventDefault();
          setRailOpen(false);
        }
        return;
      }
      if (isTypingTarget(e.target)) return;
      if (hasOverlay) return;

      const low = e.key.toLowerCase();
      if (low === "d") {
        e.preventDefault();
        setView("day");
      } else if (low === "w") {
        e.preventDefault();
        setView("week");
      } else if (low === "m") {
        e.preventDefault();
        setView("month");
      } else if (low === "y") {
        e.preventDefault();
        setView("year");
      } else if (low === "a") {
        e.preventDefault();
        setView("agenda");
      } else if (low === "t") {
        e.preventDefault();
        setAnchor(new Date());
      } else if (e.key === "ArrowLeft" || low === "k") {
        e.preventDefault();
        setAnchor((prev) => stepAnchor(prev, view, -1, isCompactWeek));
      } else if (e.key === "ArrowRight" || low === "j") {
        e.preventDefault();
        setAnchor((prev) => stepAnchor(prev, view, 1, isCompactWeek));
      } else if (low === "c" || low === "n") {
        e.preventDefault();
        handleNewEvent();
      } else if (e.key === "/") {
        e.preventDefault();
        if (isCompactSearch) setMobileSearchOpen(true);
        window.setTimeout(() => {
          searchRef.current?.focus();
          setSearchOpen(true);
        }, 0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, popover, searchOpen, mobileSearchOpen, railOpen, setView, isRailOverlay, isCompactWeek, isCompactSearch, handleNewEvent]);

  // ---------------------------------------------------------------- Handlers

  const handleToggleCalendar = async (cal: CalendarInfo) => {
    const next = !cal.visible;
    setCalendars((prev) => prev.map((c) => (c.id === cal.id ? { ...c, visible: next } : c)));
    try {
      await api.updateCalendar(cal.id, { visible: next });
    } catch (err) {
      setCalendars((prev) => prev.map((c) => (c.id === cal.id ? { ...c, visible: cal.visible } : c)));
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
      await api.updateCalendarEvent(ev.id, {
        ...calendarEditPatch(ev, input),
        scope,
        occurrenceKey: ev.occurrenceKey,
      });
      toast.success("Event updated");
    } else {
      await api.createCalendarEvent(input);
      toast.success("Event created");
    }
    setPopover(null);
    refresh();
  };

  const handleDeleteEvent = async (ev: CalendarOccurrence, scope: CalendarEditScope) => {
    await api.deleteCalendarEvent(ev.id, { scope, occurrenceKey: ev.occurrenceKey });
    toast.success("Event deleted");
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
      toast.success("Event duplicated");
      setPopover(null);
      refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const applyMove = useCallback(async (move: PendingMove, scope: CalendarEditScope) => {
    try {
      await api.updateCalendarEvent(move.event.id, {
        startAt: move.startAt,
        endAt: move.endAt,
        allDay: move.allDay,
        scope,
        occurrenceKey: move.event.occurrenceKey,
      });
      refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [refresh]);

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

  const openAgendaItem = useCallback((item: AgendaItem) => {
    if (item.kind === "exam") navigate(`/deck?name=${encodeURIComponent(item.deck)}`);
    else if (!isPhone) navigate(`/notes?id=${encodeURIComponent(item.noteId)}${item.propertyId ? "&row=" + encodeURIComponent(item.cardId) : ""}`);
  }, [isPhone]);

  const handleOpenStudy = useCallback((dk: string) => navigate(dueBadgeDestination(dk, studyTodayKey)), [studyTodayKey]);
  const handleClickEvent = useCallback((ev: CalendarOccurrence, rect: DOMRect) => setPopover({ event: ev, rect }), []);
  const handleCreateRange = useCallback((startAt: string, endAt: string) => setEditorSeed({ mode: "create", startAt, endAt, allDay: false }), []);
  const handleCreateAllDay = useCallback((dk: string) => setEditorSeed({ mode: "create", startAt: dk, allDay: true }), []);
  const handleSelectDayOnly = useCallback((d: Date) => setAnchor(d), []);
  const handleSelectDayAndZoom = useCallback((d: Date) => {
    setAnchor(d);
    setView("day");
  }, [setView]);
  const revealDate = (date: Date) => {
    setAnchor(date);
    const hiddenWeekend = view === "week" && !isCompactWeek && !showWeekends && (date.getDay() === 0 || date.getDay() === 6);
    if (view === "year" || view === "agenda" || hiddenWeekend) setView("day");
  };

  const dayViewDays = useMemo(
    () => [new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())],
    [anchor],
  );

  const weekDays = useMemo(() => {
    if (isCompactWeek) return threeDayWindowOf(anchor);
    const all = weekDaysOf(anchor, 0);
    return showWeekends ? all : all.filter((d) => d.getDay() !== 0 && d.getDay() !== 6);
  }, [anchor, showWeekends, isCompactWeek]);

  const heading = useMemo(
    () => formatViewHeading(anchor, view, tag, { compactWeek: isCompactWeek, compactHeading: isCompactHeading }),
    [anchor, view, tag, isCompactWeek, isCompactHeading],
  );

  return (
    <div ref={shellRef} className="cal-shell" data-calendar-root>
      {/* Top Toolbar */}
      <header className="cal-toolbar">
        <div className="cal-toolbar-left">
          <button
            type="button"
            className="cal-icon-btn"
            data-active={railOpen}
            aria-expanded={railOpen}
            onClick={toggleRail}
            aria-label={railOpen ? "Hide calendar sidebar" : "Show calendar sidebar"}
            title={railOpen ? "Hide sidebar" : "Show sidebar"}
          >
            <PanelLeft className="size-4" />
          </button>

          {view !== "agenda" && (
            <div className="cal-nav-group">
              <button
                type="button"
                className="cal-nav-btn"
                onClick={() => setAnchor((d) => stepAnchor(d, view, -1, isCompactWeek))}
                aria-label="Previous period"
                title="Previous (← / K)"
              >
                <ChevronLeft className="size-4" />
              </button>
              <button
                type="button"
                className="cal-nav-btn cal-nav-today"
                onClick={() => setAnchor(new Date())}
                title="Jump to today (T)"
              >
                Today
              </button>
              <button
                type="button"
                className="cal-nav-btn"
                onClick={() => setAnchor((d) => stepAnchor(d, view, 1, isCompactWeek))}
                aria-label="Next period"
                title="Next (→ / J)"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          )}

          <h1 className="cal-heading cal-tabular" title={heading}>{heading}</h1>

          <button
            type="button"
            className="cal-icon-btn cal-mobile-search-btn"
            data-active={mobileSearchOpen}
            aria-expanded={mobileSearchOpen}
            onClick={() => {
              setMobileSearchOpen((v) => !v);
              window.setTimeout(() => searchRef.current?.focus(), 0);
            }}
            aria-label="Search events"
            title="Search events (/)"
          >
            <Search className="size-4" />
          </button>
          {isPhone && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="cal-icon-btn cal-more" aria-label={t("editor.common.more")}>
                  <Ellipsis className="size-5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem className="min-h-11" onSelect={chooseIcs}>
                  <Upload />{t("calendar.importIcs")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        <div className="cal-toolbar-right">
          {/* Quick 5d / 7d Weekends toggle when in full Week view */}
          {view === "week" && !isCompactWeek && !isPhone && (
            <button
              type="button"
              className="cal-chip-btn cal-weekends-btn cal-tabular"
              data-active={!showWeekends}
              onClick={toggleWeekends}
              title={showWeekends ? "Hide weekends (show Mon–Fri)" : "Show weekends (Sun–Sat)"}
              aria-pressed={showWeekends}
            >
              {showWeekends ? "Weekends" : "Mon–Fri"}
            </button>
          )}

          {/* Live search box */}
          <div className="cal-search-wrap" data-mobile-open={mobileSearchOpen}>
            <SearchField
              containerClassName="cal-search-field"
              ref={searchRef}
              className="cal-search-input"
              placeholder="Search"
              aria-keyshortcuts="/"
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              aria-label="Search calendar events, exams, and tasks"
              clear={searchQuery ? {
                label: t("editor.common.clearSearch"), run: () => { setSearchQuery(""); setSearchHits([]); },
              } : mobileSearchOpen ? {
                label: t("editor.common.close"), restoreFocus: false, run: () => { setMobileSearchOpen(false); setSearchOpen(false); },
              } : undefined}
            />

            {searchPresence.mounted && shownSearch && (
              <>
                <div
                  className="et-modal-scrim fixed inset-0 z-50"
                  data-state={searchPresence.state}
                  data-closing={searchPresence.closing ? "" : undefined}
                  onClick={() => {
                    setSearchOpen(false);
                    setMobileSearchOpen(false);
                  }}
                  aria-hidden="true"
                />
                <div className="cal-search-results et-glass-popover" role="group" aria-label="Search results" {...searchPresence.props}>
                  {shownSearch.busy && shownSearch.hits.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-muted-foreground">Searching…</div>
                  ) : shownSearch.hits.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-muted-foreground">
                      No matches for “{shownSearch.query}”
                    </div>
                  ) : (
                    shownSearch.hits.map((hit) => (
                      <button
                        key={hit.key}
                        type="button"
                        className="cal-search-row"
                        onClick={() => {
                          setSearchOpen(false);
                          setMobileSearchOpen(false);
                          if (hit.kind === "agenda") {
                            setAnchor(hit.date);
                            openAgendaItem(hit.item);
                          } else {
                            revealDate(hit.date);
                            setEditorSeed({ mode: "edit", event: hit.event });
                          }
                        }}
                      >
                        <span
                          className="mt-1.5 size-2 shrink-0 rounded-full"
                          style={{ background: hit.color }}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-medium text-foreground">{hit.title}</span>
                          <span className="cal-tabular block truncate text-[11px] text-muted-foreground">{hit.subtitle}</span>
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </>
            )}
          </div>

          {/* View switcher */}
          <div className="cal-view-switch" role="tablist" aria-label="Calendar view">
            {VIEWS.map((v, index) => (
              <button
                key={v.id}
                id={`${panelId}-${v.id}`}
                type="button"
                role="tab"
                aria-controls={panelId}
                aria-label={v.label}
                aria-keyshortcuts={v.key}
                aria-selected={view === v.id}
                tabIndex={view === v.id ? 0 : -1}
                className="cal-view-tab"
                data-active={view === v.id}
                onClick={(e) => {
                  setView(v.id);
                  // After a pointer selection, arrow keys still step through dates.
                  if (e.detail) mainRef.current?.focus({ preventScroll: true });
                }}
                onKeyDown={(e) => {
                  if (e.altKey || e.ctrlKey || e.metaKey) return;
                  const next = {
                    ArrowLeft: (index + VIEWS.length - 1) % VIEWS.length,
                    ArrowRight: (index + 1) % VIEWS.length,
                    Home: 0,
                    End: VIEWS.length - 1,
                  }[e.key];
                  if (next === undefined) return;
                  e.preventDefault();
                  e.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
                  setView(VIEWS[next].id);
                }}
                title={`${v.label} (${v.key})`}
              >
                <span className="cal-view-label-full">{v.label}</span>
                <span className="cal-view-label-short">{v.key}</span>
              </button>
            ))}
          </div>

          <Action
            className="cal-new-btn"
            onClick={handleNewEvent}
            aria-keyshortcuts="C N"
            title={isPhone ? undefined : `${t("calendar.newEvent")} (C / N)`}
          >
            <Plus className="size-3.5" aria-hidden />
            <span>{t("calendar.newEvent")}</span>
          </Action>
        </div>
      </header>

      <input ref={importRef} type="file" accept=".ics,text/calendar" hidden onChange={(e) => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = "";
        if (file) void handleImportFile(file);
      }} />

      {/* Main split body: collapsible left rail + active calendar view */}
      <div className="cal-body">
        <CalendarRail
          open={railOpen}
          isOverlay={isRailOverlay}
          onCloseMobile={() => setRailOpen(false)}
          locale={tag}
          todayKey={todayKey}
          anchor={anchor}
          highlightedDays={view === "week" ? weekDays : undefined}
          calendars={calendars}
          overlays={overlays}
          showWeekends={showWeekends}
          events={visibleEvents}
          agendaItems={agendaItems}
          activeWindow={win}
          reloadTick={reloadTick}
          syncingIds={syncingIds}
          onSelectDay={revealDate}
          onToggleCalendar={(c) => void handleToggleCalendar(c)}
          onCreateCalendar={() => setCalForm({ open: true, editing: null })}
          onSubscribeCalendar={() => setSubOpen(true)}
          onEditCalendar={(c) => setCalForm({ open: true, editing: c })}
          onDeleteCalendar={(c) => setDeletingCal(c)}
          onSyncCalendar={(c) => void handleSyncCalendar(c)}
          onExportCalendar={(c) => void handleExportCalendar(c)}
          onImportFile={chooseIcs}
          showImport={!isPhone && !showHint}
          onToggleOverlay={toggleOverlay}
          onToggleWeekends={toggleWeekends}
        />

        <section
          ref={mainRef}
          id={panelId}
          className="cal-main"
          role="tabpanel"
          aria-labelledby={`${panelId}-${view}`}
          tabIndex={-1}
        >
          {showHint && (
            <div className="cal-first">
              <span>{t("calendar.firstHint")}</span>
              {!isPhone && (
                <button type="button" onClick={chooseIcs}>
                  <Upload className="size-4" aria-hidden />{t("calendar.importIcs")}
                </button>
              )}
            </div>
          )}
          {rolloverNotice && (
            <div className="cal-rollover-bar">
              <p className="cal-rollover-note" title={rolloverNotice.detail}>
                <Clock3 className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{rolloverNotice.label}</span>
              </p>
            </div>
          )}
          {loadError && calendars.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
              <p className="text-sm text-muted-foreground">{loadError}</p>
              <Action variant="outline" onClick={refresh}>
                Retry
              </Action>
            </div>
          ) : view === "day" ? (
            <TimeGrid
              mode="day"
              compact={isCompactWeek}
              days={dayViewDays}
              locale={tag}
              todayKey={todayKey}
              studyTodayKey={studyTodayKey}
              rolloverHourLabel={rolloverHourLabel}
              events={visibleEvents}
              agendaItems={agendaItems}
              forecast={forecast}
              overlays={overlays}
              calMap={calMap}
              defaultColor={defaultColor}
              onSelectDay={handleSelectDayOnly}
              onOpenStudy={handleOpenStudy}
              onOpenAgendaItem={openAgendaItem}
              onClickEvent={handleClickEvent}
              onCreateRange={handleCreateRange}
              onCreateAllDay={handleCreateAllDay}
              onMoveOrResizeEvent={handleMoveOrResizeTimed}
            />
          ) : view === "week" ? (
            <TimeGrid
              mode="week"
              compact={isCompactWeek}
              days={weekDays}
              locale={tag}
              todayKey={todayKey}
              studyTodayKey={studyTodayKey}
              rolloverHourLabel={rolloverHourLabel}
              events={visibleEvents}
              agendaItems={agendaItems}
              forecast={forecast}
              overlays={overlays}
              calMap={calMap}
              defaultColor={defaultColor}
              onSelectDay={handleSelectDayAndZoom}
              onOpenStudy={handleOpenStudy}
              onOpenAgendaItem={openAgendaItem}
              onClickEvent={handleClickEvent}
              onCreateRange={handleCreateRange}
              onCreateAllDay={handleCreateAllDay}
              onMoveOrResizeEvent={handleMoveOrResizeTimed}
            />
          ) : view === "month" ? (
            <MonthView
              anchor={anchor}
              onHighlightDay={handleSelectDayOnly}
              compact={isCompactMonth}
              locale={tag}
              todayKey={todayKey}
              studyTodayKey={studyTodayKey}
              rolloverHourLabel={rolloverHourLabel}
              events={visibleEvents}
              agendaItems={agendaItems}
              forecast={forecast}
              overlays={overlays}
              calMap={calMap}
              onSelectDay={handleSelectDayAndZoom}
              onCreateAllDay={handleCreateAllDay}
              onOpenStudy={handleOpenStudy}
              onOpenAgendaItem={openAgendaItem}
              onClickEvent={handleClickEvent}
              onMoveEventToDay={handleMoveEventToDay}
            />
          ) : view === "year" ? (
            <YearView
              year={anchor.getFullYear()}
              locale={tag}
              todayKey={todayKey}
              events={visibleEvents}
              agendaItems={agendaItems}
              overlays={overlays}
              onSelectMonth={(mo) => {
                setAnchor(new Date(anchor.getFullYear(), mo, 1));
                setView("month");
              }}
              onSelectDay={handleSelectDayAndZoom}
            />
          ) : (
            <AgendaView
              locale={tag}
              todayKey={todayKey}
              events={visibleEvents}
              agendaItems={agendaItems}
              calMap={calMap}
              showPast={showPastAgenda}
              onTogglePast={setShowPastAgenda}
              onClickEvent={handleClickEvent}
              onOpenAgendaItem={openAgendaItem}
              onExportCalendarIcs={() => void handleExportCalendar(undefined)}
              onExportAgendaIcs={(k) => void handleExportAgendaIcs(k)}
              loaded={!!agenda && !loadError}
              isPhone={isPhone}
            />
          )}
        </section>
      </div>

      {/* Anchored inline Event Detail Popover */}
      <EventPopover
        event={popover?.event ?? null}
        anchorRect={popover?.rect ?? null}
        locale={tag}
        calMap={calMap}
        noteTitle={popover?.event.linkedNoteId ? noteTitleMap.get(popover.event.linkedNoteId) : null}
        onClose={() => setPopover(null)}
        onEdit={(ev) => {
          setPopover(null);
          setEditorSeed({ mode: "edit", event: ev });
        }}
        onDuplicate={(ev) => void handleDuplicateEvent(ev)}
        onDelete={(ev, scope) => void handleDeleteEvent(ev, scope).catch((err) => toast.error(err.message))}
        onOpenNote={(id) => {
          setPopover(null);
          navigate(`/notes?id=${encodeURIComponent(id)}`);
        }}
        onOpenDeck={(deck) => {
          setPopover(null);
          navigate(`/deck?name=${encodeURIComponent(deck)}`);
        }}
        isPhone={isPhone}
      />

      {/* Full Event Editor Dialog */}
      <EventDialog
        seed={editorSeed}
        calendars={calendars}
        decks={decks}
        notes={notes}
        locale={tag}
        onClose={() => setEditorSeed(null)}
        onSave={handleSaveEvent}
        onDelete={handleDeleteEvent}
        onDuplicate={async (input) => {
          await api.createCalendarEvent({ ...input, title: `${input.title} (copy)` });
          toast.success("Event duplicated");
          refresh();
        }}
      />

      {/* Calendar Create / Edit Dialog */}
      <CalendarFormDialog
        open={calForm.open}
        editing={calForm.editing}
        onClose={() => setCalForm({ open: false, editing: null })}
        onSubmit={handleSubmitCalendarForm}
      />

      {/* Subscribe via .ics / webcal:// URL Dialog */}
      <SubscribeDialog
        open={subOpen}
        onClose={() => setSubOpen(false)}
        onSubscribe={handleSubscribe}
      />

      {/* Recurring Move / Resize Scope Dialog */}
      <ScopeDialog
        open={pendingMove !== null}
        title="Move recurring event"
        description={pendingMove ? `Apply the new time for “${pendingMove.event.title}” to:` : ""}
        onCancel={() => setPendingMove(null)}
        onChoose={(scope) => {
          if (pendingMove) void applyMove(pendingMove, scope);
          setPendingMove(null);
        }}
      />

      {/* Delete Calendar Confirmation */}
      <DeleteCalendarDialog
        calendar={deletingCal}
        onCancel={() => setDeletingCal(null)}
        onConfirm={handleDeleteCalendar}
      />
    </div>
  );
}
