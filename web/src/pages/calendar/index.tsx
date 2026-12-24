// Unified local-first Calendar screen served at both /calendar and /agenda.
// Supports Day, Week (7-day or 5-day workweek), Month, Year, and Agenda views,
// collapsible sidebar rail, .ics import/export & subscription sync, Etude overlays
// (Exams, Board tasks, FSRS Due cards), live search, and keyboard shortcuts.
import { useVisibleInterval } from "@/lib/use-visible-interval";
import { Action } from "@/components/ui/workspace";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clock3, Download, Ellipsis, Upload } from "lucide-react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api, peekSettings, type Agenda, type AgendaItem, type CalendarInfo, type CalendarOccurrence } from "@/lib/api";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import { usePhone } from "@/lib/phone";
import { useScreenRefresh } from "@/lib/screen-refresh";
import { PhoneGlassButton } from "@/components/phone-shell";
import { navigate, useLocation } from "@/lib/router";
import { pulseShellMotion } from "@/lib/shell-motion";
import { CalendarRail } from "./calendar-rail";
import { TimeGrid } from "./time-grid";
import { MonthView } from "./month-view";
import { YearView } from "./year-view";
import { AgendaView } from "./agenda-view";
import { EventPopover } from "./event-popover";
import { EventDialog, type EventEditorSeed } from "./event-dialog";
import { PhoneEventSheet } from "./phone-event-sheet";
import { PhoneSearchSheet } from "./phone-search-sheet";
import { usePhoneCalendarDone } from "./calendar-done";
import {
  CalendarFormDialog,
  DeleteCalendarDialog,
  ScopeDialog,
  SubscribeDialog,
} from "./calendar-dialogs";
import { CALENDAR_SWATCHES, calendarClockKey, dateFormat, dateFromCalendarClockKey, dayKey, dueBadgeDestination, formatRolloverHour, formatViewHeading, fromDayKey, isPreRolloverWindow, normalizeDayStartHour, rolloverNoticeText, safeTag, studyDayKey, threeDayWindowOf, weekDaysOf, type CalendarView, type OverlayPrefs } from "./calendar-utils";
import "./calendar.css";
import { OVERLAY_KEY, PHONE_MODE_KEY, type PhoneAgendaMode, RAIL_KEY, VIEW_KEY, WEEKENDS_KEY, readInitialView, readOverlays, readPhoneMode, readRailOpen, readWeekends } from "./calendar-prefs";
import { CalendarPhoneSheet } from "./phone-calendar-sheet";
import { DailyPlannerPanel, DailyPlannerSheet } from "./daily-planner-panel";
import { useCalendarPlannerBridge } from "./use-daily-planner";
import { useCalendarLayout } from "./use-calendar-layout";
import { useCalendarData, usePickerMeta } from "./use-calendar-data";
import { type SearchHit, useCalendarSearch } from "./use-calendar-search";
import { useCalendarKeys } from "./use-calendar-keys";
import { type PendingMove, useCalendarActions } from "./use-calendar-actions";
import { usePhoneDay } from "./use-phone-day";
import { PhoneCalendarHeader } from "./phone-header";
import { PhoneCalendarBody } from "./phone-body";
import { CalendarToolbar } from "./calendar-toolbar";

export function CalendarPage() {
  const { locale, t } = useI18n();
  const importRef = useRef<HTMLInputElement>(null);
  const chooseIcs = useCallback(() => importRef.current?.click(), []);
  const isPhone = usePhone();
  const tag = safeTag(locale);

  const { params } = useLocation();
  const [view, setViewState] = useState<CalendarView>(() => params.get("view") === "agenda" ? "agenda" : readInitialView(isPhone));
  const [anchor, setAnchor] = useState<Date>(() => {
    const key = isPhone ? params.get("day") : null;
    if (key && /^\d{4}-\d{2}-\d{2}$/.test(key)) {
      const date = fromDayKey(key);
      if (dayKey(date) === key) return date;
    }
    return new Date();
  });
  const [railOpen, setRailOpen] = useState<boolean>(() => readRailOpen(isPhone));
  const [overlays, setOverlays] = useState<OverlayPrefs>(readOverlays);
  const [showWeekends, setShowWeekends] = useState<boolean>(readWeekends);
  const [showPastAgenda, setShowPastAgenda] = useState(false);

  // Phone Pure-Monochrome Agenda state (Q1 Day Dial / T2 Hourly Grid / Compact List + M3 Month Grid)
  const [phoneMode, setPhoneModeState] = useState<PhoneAgendaMode>(() => readPhoneMode(params.get("view")));
  const [phoneMonthOpen, setPhoneMonthOpen] = useState(false);
  const [phoneDialKey, setPhoneDialKey] = useState<string | null>(null);
  const { keys: phoneDoneKeys, toggle: togglePhoneDone } = usePhoneCalendarDone();
  const phoneScrollRef = useRef<HTMLDivElement>(null);
  const phoneHeaderRef = useRef<HTMLElement>(null);

  const setPhoneMode = useCallback((next: PhoneAgendaMode) => {
    setPhoneModeState(next);
    setPhoneDialKey(null);
    try {
      localStorage.setItem(PHONE_MODE_KEY, next);
    } catch {}
  }, []);

  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [events, setEvents] = useState<CalendarOccurrence[]>([]);
  const [forecast, setForecast] = useState<Record<string, number>>({});
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const [loadedDays, setLoadedDays] = useState<{ startDay: string; endDay: string } | null>(null);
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

  const { prevOverlayRef, prevPlannerOverlayRef, isRailOverlay, isPlannerOverlay, bp, isCompactWeek, shellRef, isCompactSearch, isCompactHeading, panelId, mainRef, isCompactMonth } = useCalendarLayout({ isPhone });

  // Automatically collapse docked rail when the pane starts narrow or shrinks into overlay mode.
  useEffect(() => {
    const prev = prevOverlayRef.current;
    prevOverlayRef.current = isRailOverlay;
    if (isRailOverlay && (prev === null || prev === false)) setRailOpen(false);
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
    const studyDateStr = dateFormat(tag, { month: "short", day: "numeric" }).format(fromDayKey(studyTodayKey));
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

  const openAgendaItem = useCallback((item: AgendaItem) => {
    if (item.kind === "exam") navigate(`/deck?name=${encodeURIComponent(item.deck)}`);
    else navigate(`/notes?id=${encodeURIComponent(item.noteId)}${item.propertyId ? "&row=" + encodeURIComponent(item.cardId) : ""}`);
  }, []);
  const handleOpenStudy = useCallback((dk: string) => navigate(dueBadgeDestination(dk, studyTodayKey)), [studyTodayKey]);
  const planner = useCalendarPlannerBridge({
    isPhone, isPlannerOverlay, prevPlannerOverlayRef, anchor, setAnchor, todayKey, studyTodayKey,
    locale: tag, t, setRailOpen, setEditorSeed, handleOpenStudy,
  });

  const toggleRail = useCallback(() => {
    if (isPhone) haptic("light");
    else pulseShellMotion(200);
    setRailOpen((prev) => {
      const next = !prev;
      if (isPhone && next) planner.setOpen(false);
      if (!isRailOverlay && !isPhone) {
        try { localStorage.setItem(RAIL_KEY, next ? "1" : "0"); } catch {}
      }
      return next;
    });
  }, [isRailOverlay, isPhone, planner]);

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
  useScreenRefresh(refresh);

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
  usePickerMeta({ setDecks, setNotes, editorSeed, pickerLoadedRef, needPickerMeta });

  const { agendaItems, visibility, visibleEvents, win, showHint, todayDueCount } = useCalendarData({ isPhone, view, anchor, overlays, plannerOpen: planner.open, showPastAgenda, calendars, setCalendars, events, setEvents, setForecast, agenda, setAgenda, setLoadedDays, loadError, setLoadError, reloadTick, setReloadTick, isCompactWeek, todayKey, studyTodayKey, visibleCalIds });

  useCalendarSearch({ t, isPhone, tag, searchQuery, setSearchHits, setSearchBusy, calMap, agendaItems });

  const handleNewEvent = useCallback(() => {
    planner.clearPendingSchedule();
    // The desktop agenda always starts from today, regardless of the last grid selection.
    if ((view === "agenda" && !isPhone) || dayKey(anchor) === dayKey(new Date())) {
      setEditorSeed({ mode: "create" });
      return;
    }
    const start = new Date(anchor);
    start.setHours(9, 0, 0, 0);
    setEditorSeed({ mode: "create", startAt: start.toISOString() });
  }, [anchor, view, isPhone, planner]);

  useCalendarKeys({ view, setAnchor, railOpen, setRailOpen, plannerOpen: planner.open, setPlannerOpen: planner.setOpen, popover, setPopover, searchOpen, setSearchOpen, mobileSearchOpen, setMobileSearchOpen, searchRef, shellRef, isRailOverlay, isPlannerOverlay, isCompactSearch, isCompactWeek, setView, togglePlanner: planner.toggle, handleNewEvent });

  const { handleImportFile, handleToggleCalendar, handleSyncCalendar, handleExportCalendar, handleMoveOrResizeTimed, handleMoveEventToDay, handleExportAgendaIcs, handleDuplicateEvent, handleDeleteEvent, handleSaveEvent, handleSubmitCalendarForm, handleSubscribe, applyMove, handleDeleteCalendar } = useCalendarActions({
    t, showPastAgenda, calendars, setCalendars, setSyncingIds, setPopover, editorSeed, calForm, setPendingMove, refresh, visibility,
    onEventCreated: planner.onEventCreated,
    onEventUpdated: planner.onEventUpdated,
    onEventDeleted: planner.onEventDeleted,
    onCalendarDeleted: (calId) => planner.onCalendarDeleted(calId, events),
  });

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
  const hasHiddenFilter = useMemo(
    () => calendars.some((c) => !c.visible) || !overlays.exams || !overlays.tasks || !overlays.due,
    [calendars, overlays],
  );

  const { phoneMonthHeading, anchorDayKey, goToPhoneDay, stepPhoneMonth, phoneBusyDays, phoneDayLoaded, syncPhoneFade, phoneTimedEntries, phoneAllDayItems, phoneNowMin, phoneDueCount } = usePhoneDay({ t, isPhone, tag, anchor, setAnchor, overlays, phoneMode, phoneMonthOpen, phoneDialKey, setPhoneDialKey, phoneDoneKeys, phoneScrollRef, phoneHeaderRef, forecast, loadedDays, todayKey, studyTodayKey, win, visibleEvents, agendaItems, openAgendaItem, handleOpenStudy, handleClickEvent });

  const selectSearchHit = (hit: SearchHit) => {
    setSearchOpen(false);
    setMobileSearchOpen(false);
    if (hit.kind === "agenda") {
      setAnchor(hit.date);
      openAgendaItem(hit.item);
    } else {
      revealDate(hit.date);
      if (isPhone) setPopover({ event: hit.event, rect: new DOMRect() });
      else setEditorSeed({ mode: "edit", event: hit.event });
    }
  };

  const plannerCommonProps = planner.buildProps(todayDueCount, visibleEvents, events);

  return (
    <div ref={shellRef} className="cal-shell" data-calendar-root>
      {/* Top Toolbar */}
      {isPhone ? (
        <PhoneCalendarHeader
          t={t}
          isPhone={isPhone}
          tag={tag}
          anchor={anchor}
          railOpen={railOpen}
          plannerOpen={planner.open}
          plannerRemaining={planner.remaining}
          phoneMode={phoneMode}
          phoneMonthOpen={phoneMonthOpen}
          setPhoneMonthOpen={setPhoneMonthOpen}
          phoneHeaderRef={phoneHeaderRef}
          setPhoneMode={setPhoneMode}
          setSearchOpen={setSearchOpen}
          setMobileSearchOpen={setMobileSearchOpen}
          todayKey={todayKey}
          toggleRail={toggleRail}
          togglePlanner={planner.toggle}
          handleNewEvent={handleNewEvent}
          hasHiddenFilter={hasHiddenFilter}
          anchorDayKey={anchorDayKey}
          phoneMonthHeading={phoneMonthHeading}
          goToPhoneDay={goToPhoneDay}
          stepPhoneMonth={stepPhoneMonth}
          phoneBusyDays={phoneBusyDays}
        />
      ) : (
        <CalendarToolbar
          t={t}
          isPhone={isPhone}
          view={view}
          setAnchor={setAnchor}
          railOpen={railOpen}
          plannerOpen={planner.open}
          plannerRemaining={planner.remaining}
          showWeekends={showWeekends}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          setSearchOpen={setSearchOpen}
          mobileSearchOpen={mobileSearchOpen}
          setMobileSearchOpen={setMobileSearchOpen}
          setSearchHits={setSearchHits}
          searchRef={searchRef}
          searchPresence={searchPresence}
          shownSearch={shownSearch}
          mainRef={mainRef}
          panelId={panelId}
          isCompactWeek={isCompactWeek}
          setView={setView}
          toggleRail={toggleRail}
          togglePlanner={planner.toggle}
          toggleWeekends={toggleWeekends}
          handleNewEvent={handleNewEvent}
          heading={heading}
          selectSearchHit={selectSearchHit}
        />
      )}

      <input ref={importRef} type="file" accept=".ics,text/calendar" hidden onChange={(e) => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = "";
        if (file) void handleImportFile(file);
      }} />

      {/* Main split body: collapsible left rail (desktop) + active calendar view */}
      <div className="cal-body">
        {!isPhone && (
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
            showImport={!showHint}
            onToggleOverlay={toggleOverlay}
            onToggleWeekends={toggleWeekends}
          />
        )}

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
          {isPhone && loadError && !phoneDayLoaded ? (
            <div className="cal-p-state" role="alert" data-phone-error>
              <strong>{t("calendar.loadError")}</strong>
              <p>{loadError}</p>
              <button
                type="button"
                className="cal-p-btn is-inline"
                onClick={() => {
                  haptic("light");
                  setLoadError(null);
                  refresh();
                }}
              >
                {t("sync.action.tryAgain")}
              </button>
            </div>
          ) : loadError && calendars.length === 0 && !isPhone ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
              <p className="text-sm text-muted-foreground">{loadError}</p>
              <Action variant="outline" onClick={refresh}>
                Retry
              </Action>
            </div>
          ) : isPhone ? (
            <PhoneCalendarBody
              t={t}
              anchor={anchor}
              phoneMode={phoneMode}
              phoneMonthOpen={phoneMonthOpen}
              phoneDialKey={phoneDialKey}
              setPhoneDialKey={setPhoneDialKey}
              phoneDoneKeys={phoneDoneKeys}
              togglePhoneDone={togglePhoneDone}
              phoneScrollRef={phoneScrollRef}
              todayKey={todayKey}
              handleOpenStudy={handleOpenStudy}
              handleClickEvent={handleClickEvent}
              handleCreateRange={handleCreateRange}
              anchorDayKey={anchorDayKey}
              phoneDayLoaded={phoneDayLoaded}
              phoneTimedEntries={phoneTimedEntries}
              phoneDueCount={phoneDueCount}
              phoneAllDayItems={phoneAllDayItems}
              phoneNowMin={phoneNowMin}
              syncPhoneFade={syncPhoneFade}
            />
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
              isPhone={false}
            />
          )}
        </section>

        {!isPhone && (
          <DailyPlannerPanel
            open={planner.open}
            isOverlay={isPlannerOverlay}
            onClose={() => planner.setOpen(false)}
            {...plannerCommonProps}
          />
        )}
      </div>

      {/* Phone bottom sheet for Daily Planner */}
      {isPhone && (
        <DailyPlannerSheet
          open={planner.open}
          onClose={() => planner.setOpen(false)}
          {...plannerCommonProps}
        />
      )}

      {/* Phone bottom sheet for Calendars / Mini-Month / Overlays / Import-Export */}
      {isPhone && (
        <CalendarPhoneSheet
          open={railOpen}
          onSearch={() => {
            setRailOpen(false);
            setMobileSearchOpen(true);
          }}
          moreMenu={
            isPhone && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <PhoneGlassButton label={t("editor.common.more")} className="cal-phone-btn">
                    <Ellipsis className="size-[18px]" strokeWidth={1.9} />
                  </PhoneGlassButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" collisionPadding={12} className="rounded-[var(--et-r-md)]">
                  <DropdownMenuItem className="min-h-11" onSelect={chooseIcs}>
                    <Upload />{t("calendar.importIcs")}
                  </DropdownMenuItem>
                  <DropdownMenuItem className="min-h-11" onSelect={() => void handleExportCalendar(undefined)}>
                    <Download />{t("calendar.exportAll")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )
          }
          onClose={() => setRailOpen(false)}
          locale={tag}
          calendars={calendars}
          overlays={overlays}
          syncingIds={syncingIds}
          onToggleCalendar={(c) => void handleToggleCalendar(c)}
          onCreateCalendar={() => {
            setRailOpen(false);
            setCalForm({ open: true, editing: null });
          }}
          onSubscribeCalendar={() => {
            setRailOpen(false);
            setSubOpen(true);
          }}
          onEditCalendar={(c) => {
            setRailOpen(false);
            setCalForm({ open: true, editing: c });
          }}
          onDeleteCalendar={(c) => {
            setRailOpen(false);
            setDeletingCal(c);
          }}
          onSyncCalendar={(c) => void handleSyncCalendar(c)}
          onExportCalendar={(c) => void handleExportCalendar(c)}
          onToggleOverlay={toggleOverlay}
        />
      )}

      {isPhone ? (
        <>
          <PhoneSearchSheet
            open={mobileSearchOpen}
            query={searchQuery}
            hits={searchHits}
            busy={searchBusy}
            inputRef={searchRef}
            onQuery={setSearchQuery}
            onPick={selectSearchHit}
            onClose={() => {
              setMobileSearchOpen(false);
              setSearchQuery("");
            }}
          />
          <PhoneEventSheet
            event={popover?.event ?? null}
            locale={tag}
            calMap={calMap}
            noteTitle={popover?.event.linkedNoteId ? noteTitleMap.get(popover.event.linkedNoteId) : null}
            done={!!popover && phoneDoneKeys.has(`${popover.event.id}:${popover.event.occurrenceKey}`)}
            onToggleDone={() => popover && togglePhoneDone(`${popover.event.id}:${popover.event.occurrenceKey}`)}
            onClose={() => setPopover(null)}
            onEdit={(ev) => {
              setPopover(null);
              setEditorSeed({ mode: "edit", event: ev });
            }}
            onDuplicate={(ev) => void handleDuplicateEvent(ev)}
            onDelete={handleDeleteEvent}
            onOpenNote={(id) => {
              setPopover(null);
              navigate(`/notes?id=${encodeURIComponent(id)}`);
            }}
            onOpenDeck={(deck) => {
              setPopover(null);
              navigate(`/deck?name=${encodeURIComponent(deck)}`);
            }}
          />
        </>
      ) : (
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
      />
      )}

      {/* Full Event Editor Dialog */}
      <EventDialog
        seed={editorSeed}
        calendars={calendars}
        decks={decks}
        notes={notes}
        locale={tag}
        onClose={() => {
          planner.clearPendingSchedule();
          setEditorSeed(null);
        }}
        onSave={handleSaveEvent}
        onDelete={handleDeleteEvent}
        onDuplicate={async (input) => {
          await api.createCalendarEvent({ ...input, title: `${input.title} (copy)` });
          toast.success(t("calendar.event.duplicated"));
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
