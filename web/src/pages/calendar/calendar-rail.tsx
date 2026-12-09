// Collapsible left calendar rail: mini-month picker, My calendars, Etude overlays, .ics import/export.
import { useEffect, useRef, useState } from "react";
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
import type { CalendarInfo } from "@/lib/api";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { MiniMonth } from "./mini-month";
import {
  EXAM_COLOR,
  TASK_COLOR,
  formatSyncStamp,
  type CalendarView,
  type OverlayPrefs,
} from "./calendar-utils";

interface CalendarRailProps {
  open: boolean;
  isOverlay?: boolean;
  onCloseMobile: () => void;
  locale: string;
  todayKey: string;
  anchor: Date;
  view: CalendarView;
  calendars: CalendarInfo[];
  overlays: OverlayPrefs;
  showWeekends: boolean;
  density: Record<string, number>;
  syncingIds: Set<string>;
  onSelectDay: (d: Date) => void;
  onToggleCalendar: (cal: CalendarInfo) => void;
  onCreateCalendar: () => void;
  onSubscribeCalendar: () => void;
  onEditCalendar: (cal: CalendarInfo) => void;
  onDeleteCalendar: (cal: CalendarInfo) => void;
  onSyncCalendar: (cal: CalendarInfo) => void;
  onExportCalendar: (cal?: CalendarInfo) => void;
  onImportFile: (file: File) => void;
  onToggleOverlay: (key: keyof OverlayPrefs) => void;
  onToggleWeekends: () => void;
}

export function CalendarRail({
  open,
  isOverlay = false,
  onCloseMobile,
  locale,
  todayKey,
  anchor,
  view,
  calendars,
  overlays,
  showWeekends,
  density,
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
  onToggleOverlay,
  onToggleWeekends,
}: CalendarRailProps) {
  const [miniYear, setMiniYear] = useState(anchor.getFullYear());
  const [miniMonth, setMiniMonth] = useState(anchor.getMonth());
  const fileRef = useRef<HTMLInputElement>(null);
  const backdropPresence = usePresence(open, EXIT_MS.modal);

  useEffect(() => {
    setMiniYear(anchor.getFullYear());
    setMiniMonth(anchor.getMonth());
  }, [anchor]);

  const localCount = calendars.filter((c) => c.source === "local").length;
  const selectedKey = `${anchor.getFullYear()}-${String(anchor.getMonth() + 1).padStart(2, "0")}-${String(anchor.getDate()).padStart(2, "0")}`;

  const stepMini = (delta: -1 | 1) => {
    const next = new Date(miniYear, miniMonth + delta, 1);
    setMiniYear(next.getFullYear());
    setMiniMonth(next.getMonth());
  };

  return (
    <>
      {backdropPresence.mounted && (
        <div
          className="cal-rail-backdrop"
          onClick={onCloseMobile}
          {...backdropPresence.props}
          aria-hidden="true"
        />
      )}
      <aside className="cal-rail" data-open={open} aria-label="Calendars sidebar">
        <MiniMonth
          year={miniYear}
          month={miniMonth}
          locale={locale}
          todayKey={todayKey}
          selectedKey={selectedKey}
          highlightWeek={view === "week"}
          density={density}
          showNav
          onPrevMonth={() => stepMini(-1)}
          onNextMonth={() => stepMini(1)}
          onTitleClick={() => onSelectDay(new Date(miniYear, miniMonth, 1))}
          onSelectDay={(d) => {
            onSelectDay(d);
            if (isOverlay) onCloseMobile();
          }}
        />

        {/* My calendars */}
        <div className="cal-rail-section">
          <div className="cal-rail-head">
            <span>My calendars</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="cal-icon-btn !h-5 !w-5" aria-label="Add calendar" title="Add calendar or subscribe">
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
                <DropdownMenuItem onSelect={() => fileRef.current?.click()}>
                  <Upload className="mr-2 size-3.5" />
                  Import .ics file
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
                    {on && <Check className="size-2.5 stroke-[3] text-white" />}
                  </span>
                  <span className="truncate font-[450]">{label}</span>
                </button>
              </div>
            );
          })}
        </div>

        {/* Display preference: Weekends toggle (PMC13010615 / Notion Calendar pattern) */}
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
        <div className="mt-auto flex flex-col gap-1.5 border-t border-[var(--cal-hairline)] pt-3">
          <input
            ref={fileRef}
            type="file"
            accept=".ics,text/calendar"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportFile(f);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="flex h-8 w-full items-center gap-2 rounded-lg border border-[var(--cal-hairline)] bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-[var(--cal-hover)]"
            onClick={() => fileRef.current?.click()}
          >
            <Upload className="size-3.5 text-muted-foreground" />
            Import .ics
          </button>
          <button
            type="button"
            className="flex h-8 w-full items-center gap-2 rounded-lg border border-transparent px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-[var(--cal-hover)] hover:text-foreground"
            onClick={() => onExportCalendar(undefined)}
          >
            <Download className="size-3.5" />
            Export all .ics
          </button>
        </div>
      </aside>
    </>
  );
}
