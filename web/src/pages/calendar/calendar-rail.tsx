// Collapsible left calendar rail: mini-month picker, My calendars, Etude overlays, .ics import/export.
import { memo, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
  AlertCircle,
  Check,
  Download,
  Globe,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api, type AgendaItem, type CalendarInfo, type CalendarOccurrence } from "@/lib/api";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { MiniMonth } from "./mini-month";
import {
  EXAM_COLOR,
  TASK_COLOR,
  eventDaySpan,
  formatSyncStamp,
  spanDaysInWindow,
  viewQueryWindow,
  type OverlayPrefs,
} from "./calendar-utils";

export interface CalendarRailBodyProps {
  open?: boolean;
  closeOnSelectDay?: boolean;
  onCloseMobile: () => void;
  locale: string;
  todayKey: string;
  anchor: Date;
  highlightedDays?: Date[];
  calendars: CalendarInfo[];
  overlays: OverlayPrefs;
  showWeekends: boolean;
  events: CalendarOccurrence[];
  agendaItems: AgendaItem[];
  activeWindow: { start: string; end: string };
  reloadTick: number;
  syncingIds: Set<string>;
  onSelectDay: (d: Date) => void;
  onToggleCalendar: (cal: CalendarInfo) => void;
  onCreateCalendar: () => void;
  onSubscribeCalendar: () => void;
  onEditCalendar: (cal: CalendarInfo) => void;
  onDeleteCalendar: (cal: CalendarInfo) => void;
  onSyncCalendar: (cal: CalendarInfo) => void;
  onExportCalendar: (cal?: CalendarInfo) => void;
  onImportFile: () => void;
  showImport: boolean;
  onToggleOverlay: (key: keyof OverlayPrefs) => void;
  onToggleWeekends: () => void;
}

interface CalendarRailProps extends Omit<CalendarRailBodyProps, "closeOnSelectDay"> {
  open: boolean;
  isOverlay?: boolean;
}

export const CalendarRailBody = memo(function CalendarRailBody({
  open = true,
  closeOnSelectDay = false,
  onCloseMobile,
  locale,
  todayKey,
  anchor,
  highlightedDays,
  calendars,
  overlays,
  showWeekends,
  events,
  agendaItems,
  activeWindow,
  reloadTick,
  syncingIds,
  onSelectDay,
  onToggleCalendar,
  onCreateCalendar,
  onSubscribeCalendar,
  onEditCalendar,
  onDeleteCalendar,
  onSyncCalendar,
  onExportCalendar,
  onImportFile,
  showImport,
  onToggleOverlay,
  onToggleWeekends,
}: CalendarRailBodyProps) {
  const { t } = useI18n();
  const [miniYear, setMiniYear] = useState(anchor.getFullYear());
  const [miniMonth, setMiniMonth] = useState(anchor.getMonth());

  useEffect(() => {
    setMiniYear(anchor.getFullYear());
    setMiniMonth(anchor.getMonth());
  }, [anchor]);

  // The grid can show just one day, and the rail can browse a different month.
  const mini = useMemo(() => viewQueryWindow(new Date(miniYear, miniMonth, 1), "month"), [miniYear, miniMonth]);
  const covered = activeWindow.start <= mini.start && activeWindow.end >= mini.end;
  const [extra, setExtra] = useState<CalendarOccurrence[] | null>(null);
  useEffect(() => {
    setExtra(null);
    if (!open || covered) return;
    let live = true;
    void api.calendarEvents({ start: mini.start, end: mini.end }).then((res) => {
      if (live) setExtra(res.events);
    }).catch(() => {}); // Keep the active view's dots if the extra window is unavailable.
    return () => { live = false; };
  }, [open, covered, mini, reloadTick]);

  const density = useMemo(() => {
    const map: Record<string, number> = {};
    const visible = new Set(calendars.filter((c) => c.visible).map((c) => c.id));
    for (const ev of extra ?? events) {
      if (!visible.has(ev.calendarId)) continue;
      for (const day of spanDaysInWindow(eventDaySpan(ev), mini)) map[day] = (map[day] ?? 0) + 1;
    }
    for (const item of agendaItems) {
      if (item.kind === "exam" ? !overlays.exams : !overlays.tasks) continue;
      map[item.date] = (map[item.date] ?? 0) + 1;
    }
    return map;
  }, [extra, events, calendars, mini, agendaItems, overlays.exams, overlays.tasks]);

  const localCount = calendars.filter((c) => c.source === "local").length;
  const selectedKey = `${anchor.getFullYear()}-${String(anchor.getMonth() + 1).padStart(2, "0")}-${String(anchor.getDate()).padStart(2, "0")}`;

  const stepMini = (delta: -1 | 1) => {
    const next = new Date(miniYear, miniMonth + delta, 1);
    setMiniYear(next.getFullYear());
    setMiniMonth(next.getMonth());
  };

  return (
    <>
      <MiniMonth
        year={miniYear}
        month={miniMonth}
        locale={locale}
        todayKey={todayKey}
        selectedKey={selectedKey}
        highlightedDays={highlightedDays}
        density={density}
        showNav
        onPrevMonth={() => stepMini(-1)}
        onNextMonth={() => stepMini(1)}
        onTitleClick={() => onSelectDay(new Date(miniYear, miniMonth, 1))}
        onSelectDay={(d) => {
          onSelectDay(d);
          if (closeOnSelectDay) onCloseMobile();
        }}
      />

      {/* My calendars */}
      <div className="cal-rail-section">
        <div className="cal-rail-head">
          <span>My calendars</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="cal-icon-btn" aria-label="Add calendar" title="Add calendar or subscribe">
                <Plus className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onSelect={onCreateCalendar}>
                <Plus className="mr-2 size-3.5" />
                New calendar
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onSubscribeCalendar}>
                <Globe className="mr-2 size-3.5" />
                Subscribe via URL
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onImportFile}>
                <Upload className="mr-2 size-3.5" />
                {t("calendar.importIcs")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {calendars.map((cal) => {
          const syncing = syncingIds.has(cal.id);
          const canDelete = cal.source === "ics" || localCount > 1;
          return (
            <div key={cal.id} className="cal-rail-row group">
              <button
                type="button"
                className="cal-rail-toggle"
                onClick={() => onToggleCalendar(cal)}
                aria-pressed={cal.visible}
                title={
                  cal.source === "ics"
                    ? `${cal.name} · ${cal.syncError ? `Sync error: ${cal.syncError}` : formatSyncStamp(cal.lastSyncedAt, locale)}`
                    : cal.description || cal.name
                }
              >
                <span
                  className="cal-check-dot"
                  data-checked={cal.visible}
                  style={{ "--swatch": cal.color } as React.CSSProperties}
                >
                  {cal.visible && <Check className="size-2.5 stroke-[3] text-white" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate font-[450]">{cal.name}</span>
                    {cal.source === "ics" && (
                      <Globe className="size-3 shrink-0 text-muted-foreground" aria-label="Subscribed feed" />
                    )}
                    {cal.syncError && (
                      <AlertCircle className="size-3 shrink-0 text-[var(--danger)]" aria-label="Sync error" />
                    )}
                  </span>
                  {cal.source === "ics" && (
                    <span className="block truncate text-[10.5px] text-muted-foreground">
                      {syncing ? "Syncing…" : cal.syncError ? "Sync failed" : formatSyncStamp(cal.lastSyncedAt, locale)}
                    </span>
                  )}
                </span>
              </button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="cal-rail-more" aria-label={`Options for ${cal.name}`}>
                    <MoreHorizontal className="size-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  <DropdownMenuItem onSelect={() => onEditCalendar(cal)}>
                    <Pencil className="mr-2 size-3.5" />
                    Edit calendar
                  </DropdownMenuItem>
                  {cal.source === "ics" && (
                    <DropdownMenuItem onSelect={() => onSyncCalendar(cal)} disabled={syncing}>
                      <RefreshCw className={`mr-2 size-3.5 ${syncing ? "animate-spin" : ""}`} />
                      Sync now
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => onExportCalendar(cal)}>
                    <Download className="mr-2 size-3.5" />
                    Export .ics
                  </DropdownMenuItem>
                  {canDelete && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onSelect={() => onDeleteCalendar(cal)}
                      >
                        <Trash2 className="mr-2 size-3.5" />
                        Delete
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        })}
      </div>

      {/* Etude built-in overlays */}
      <div className="cal-rail-section">
        <div className="cal-rail-head">
          <span>Etude overlays</span>
        </div>
        {(
          [
            ["exams", "Exams", EXAM_COLOR, "Deck deadline dates"],
            ["tasks", "Board tasks", TASK_COLOR, "Open Kanban due dates"],
            ["due", "Due cards", "var(--primary)", "Daily FSRS review counts"],
          ] as const
        ).map(([key, label, color, hint]) => {
          const on = overlays[key];
          return (
            <div key={key} className="cal-rail-row">
              <button
                type="button"
                className="cal-rail-toggle"
                onClick={() => onToggleOverlay(key)}
                aria-pressed={on}
                title={hint}
              >
                <span
                  className="cal-check-dot"
                  data-checked={on}
                  style={{ "--swatch": color } as React.CSSProperties}
                >
                  {on && <Check className={`size-2.5 stroke-[3] ${key === "due" ? "text-primary-foreground" : "text-white"}`} />}
                </span>
                <span className="truncate font-[450]">{label}</span>
              </button>
            </div>
          );
        })}
      </div>

      {/* Display preference: Weekends toggle (desktop 7-day Week view only) */}
      <div className="cal-rail-section">
        <div className="cal-rail-head">
          <span>Display</span>
        </div>
        <div className="cal-rail-row">
          <button
            type="button"
            className="cal-rail-toggle"
            onClick={onToggleWeekends}
            aria-pressed={showWeekends}
            title="Show or hide Saturday and Sunday in Week view"
          >
            <span
              className="cal-check-dot"
              data-checked={showWeekends}
              style={{ "--swatch": "var(--muted-foreground)" } as React.CSSProperties}
            >
              {showWeekends && <Check className="size-2.5 stroke-[3] text-[var(--background)]" />}
            </span>
            <span className="truncate font-[450]">Show weekends</span>
          </button>
        </div>
      </div>

      {/* Footer actions */}
      <div className="cal-rail-footer">
        {showImport && (
          <button type="button" className="cal-rail-action" onClick={onImportFile}>
            <Upload className="size-3.5" />
            {t("calendar.importIcs")}
          </button>
        )}
        <button
          type="button"
          className="cal-rail-action"
          onClick={() => onExportCalendar(undefined)}
        >
          <Download className="size-3.5" />
          Export all .ics
        </button>
      </div>
    </>
  );
});

export const CalendarRail = memo(function CalendarRail({
  open,
  isOverlay = false,
  ...bodyProps
}: CalendarRailProps) {
  const backdropPresence = usePresence(open, EXIT_MS.modal);

  return (
    <>
      {backdropPresence.mounted && (
        <div
          className="cal-rail-backdrop"
          onClick={bodyProps.onCloseMobile}
          {...backdropPresence.props}
          aria-hidden="true"
        />
      )}
      <aside className="cal-rail" data-open={open} inert={!open} aria-hidden={!open || undefined} aria-label="Calendars sidebar">
        <CalendarRailBody {...bodyProps} open={open} closeOnSelectDay={isOverlay} />
      </aside>
    </>
  );
});
