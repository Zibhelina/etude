import { Action, SearchField } from "@/components/ui/workspace";
import { ChevronLeft, ChevronRight, ListTodo, PanelLeft, Plus, Search } from "lucide-react";
import { stepAnchor, type CalendarView } from "./calendar-utils";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { PresenceResult } from "@/lib/motion-presence";
import type { TranslateParams } from "@/lib/i18n";
import type { SearchHit } from "./use-calendar-search";

const VIEWS: { id: CalendarView; label: string; key: string }[] = [
  { id: "day", label: "Day", key: "D" },
  { id: "week", label: "Week", key: "W" },
  { id: "month", label: "Month", key: "M" },
  { id: "year", label: "Year", key: "Y" },
  { id: "agenda", label: "Agenda", key: "A" },
];

interface CalendarToolbarProps {
  t: (key: string, params?: TranslateParams) => string;
  isPhone: boolean;
  view: CalendarView;
  setAnchor: Dispatch<SetStateAction<Date>>;
  railOpen: boolean;
  plannerOpen: boolean;
  plannerRemaining: number;
  showWeekends: boolean;
  searchQuery: string;
  setSearchQuery: Dispatch<SetStateAction<string>>;
  setSearchOpen: Dispatch<SetStateAction<boolean>>;
  mobileSearchOpen: boolean;
  setMobileSearchOpen: Dispatch<SetStateAction<boolean>>;
  setSearchHits: Dispatch<SetStateAction<SearchHit[]>>;
  searchRef: RefObject<HTMLInputElement | null>;
  searchPresence: PresenceResult;
  shownSearch: { hits: SearchHit[]; query: string; busy: boolean; } | null | undefined;
  mainRef: RefObject<HTMLElement | null>;
  panelId: string;
  isCompactWeek: boolean;
  setView: (next: CalendarView) => void;
  toggleRail: () => void;
  togglePlanner: () => void;
  toggleWeekends: () => void;
  handleNewEvent: () => void;
  heading: string;
  selectSearchHit: (hit: SearchHit) => void;
}

export function CalendarToolbar({ t, isPhone, view, setAnchor, railOpen, plannerOpen, plannerRemaining, showWeekends, searchQuery, setSearchQuery, setSearchOpen, mobileSearchOpen, setMobileSearchOpen, setSearchHits, searchRef, searchPresence, shownSearch, mainRef, panelId, isCompactWeek, setView, toggleRail, togglePlanner, toggleWeekends, handleNewEvent, heading, selectSearchHit }: CalendarToolbarProps) {
  return (
    <header className="cal-toolbar">
          <div className="cal-toolbar-left">
            {!isPhone && (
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
            )}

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

            {/* Compact search trigger (shown via container query when pane is <= 880px) */}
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
                          onClick={() => selectSearchHit(hit)}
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

            {/* Daily Plan side panel toggle */}
            {!isPhone && (
              <button
                type="button"
                className="cal-planner-toggle"
                data-active={plannerOpen}
                aria-expanded={plannerOpen}
                aria-pressed={plannerOpen}
                aria-keyshortcuts="P"
                onClick={togglePlanner}
                aria-label={plannerOpen ? t("calendar.planner.hide") : t("calendar.planner.show")}
                title={`${plannerOpen ? t("calendar.planner.hide") : t("calendar.planner.show")} (P)`}
              >
                <ListTodo className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="cal-planner-toggle-label">{t("calendar.planner.shortTitle")}</span>
                {plannerRemaining > 0 && (
                  <span className="cal-planner-toggle-count cal-tabular" aria-hidden="true">
                    {plannerRemaining}
                  </span>
                )}
              </button>
            )}

            {/* Primary + New button */}
            <Action
              className="cal-new-btn"
              onClick={handleNewEvent}
              aria-keyshortcuts="C N"
              title={`${t("calendar.newEvent")} (C / N)`}
            >
              <Plus className="size-3.5" aria-hidden />
              <span>{t("calendar.newEvent")}</span>
            </Action>
          </div>
        </header>
  );
}
