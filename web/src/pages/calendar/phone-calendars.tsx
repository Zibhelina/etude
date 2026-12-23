// Body of the phone "Calendars and filters" sheet: overlay and calendar switches, per-calendar actions, new and subscribed calendars.
import type { ReactNode } from "react";
import { Download, Globe, MoreHorizontal, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import type { CalendarInfo } from "@/lib/api";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import type { OverlayPrefs } from "./calendar-utils";

export interface PhoneCalendarsProps {
  locale: string;
  calendars: CalendarInfo[];
  overlays: OverlayPrefs;
  syncingIds: Set<string>;
  onToggleCalendar: (cal: CalendarInfo) => void;
  onCreateCalendar: () => void;
  onSubscribeCalendar: () => void;
  onEditCalendar: (cal: CalendarInfo) => void;
  onDeleteCalendar: (cal: CalendarInfo) => void;
  onSyncCalendar: (cal: CalendarInfo) => void;
  onExportCalendar: (cal: CalendarInfo) => void;
  onToggleOverlay: (key: keyof OverlayPrefs) => void;
}

function SwitchRow({ label, detail, alert, checked, onChange, children }: {
  label: string;
  detail?: string;
  alert?: boolean;
  checked: boolean;
  onChange: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="cal-p-row is-switch">
      <label>
        <span>
          <span className="truncate">{label}</span>
          {detail && <small data-alert={alert || undefined}>{detail}</small>}
        </span>
        <Switch
          checked={checked}
          aria-label={label}
          onCheckedChange={() => {
            haptic("selection");
            onChange();
          }}
        />
      </label>
      {children}
    </div>
  );
}

export function PhoneCalendars({
  locale,
  calendars,
  overlays,
  syncingIds,
  onToggleCalendar,
  onCreateCalendar,
  onSubscribeCalendar,
  onEditCalendar,
  onDeleteCalendar,
  onSyncCalendar,
  onExportCalendar,
  onToggleOverlay,
}: PhoneCalendarsProps) {
  const { t } = useI18n();
  const localCount = calendars.filter((c) => c.source === "local").length;
  const syncedAt = (iso: string | null) =>
    iso
      ? t("calendar.sync.last", {
          date: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)),
        })
      : t("calendar.sync.never");

  return (
    <>
      <section aria-label={t("calendar.overlays.title")}>
        <h3 className="cal-p-caption">{t("calendar.overlays.title")}</h3>
        <SwitchRow
          label={t("calendar.overlays.exams")}
          checked={overlays.exams}
          onChange={() => onToggleOverlay("exams")}
        />
        <SwitchRow label={t("home.calendar.dueCards")} checked={overlays.due} onChange={() => onToggleOverlay("due")} />
        <SwitchRow label={t("calendar.overlays.tasks")} checked={overlays.tasks} onChange={() => onToggleOverlay("tasks")} />
      </section>

      <section aria-label={t("calendar.list.title")}>
        <h3 className="cal-p-caption">{t("calendar.list.title")}</h3>
        {calendars.map((cal) => {
          const feed = cal.source === "ics";
          const syncing = syncingIds.has(cal.id);
          return (
            <SwitchRow
              key={cal.id}
              label={cal.name}
              detail={!feed ? undefined : syncing ? t("calendar.sync.busy") : cal.syncError ? t("calendar.sync.failed") : syncedAt(cal.lastSyncedAt)}
              alert={feed && !syncing && !!cal.syncError}
              checked={cal.visible}
              onChange={() => onToggleCalendar(cal)}
            >
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="cal-p-more" aria-label={t("calendar.list.options", { name: cal.name })}>
                    <MoreHorizontal className="size-4" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" collisionPadding={12} className="rounded-[var(--et-r-md)]">
                  <DropdownMenuItem className="min-h-11" onSelect={() => onEditCalendar(cal)}>
                    <Pencil />{t("editor.common.edit")}
                  </DropdownMenuItem>
                  {feed && (
                    <DropdownMenuItem className="min-h-11" disabled={syncing} onSelect={() => onSyncCalendar(cal)}>
                      <RefreshCw />{t("calendar.sync.now")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem className="min-h-11" onSelect={() => onExportCalendar(cal)}>
                    <Download />{t("calendar.exportIcs")}
                  </DropdownMenuItem>
                  {(feed || localCount > 1) && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="min-h-11 text-destructive focus:text-destructive" onSelect={() => onDeleteCalendar(cal)}>
                        <Trash2 />{t("editor.common.delete")}
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </SwitchRow>
          );
        })}
      </section>

      <section className="cal-p-links">
        <button type="button" className="cal-p-row" onClick={onCreateCalendar}>
          <span>{t("calendar.list.new")}</span><Plus className="size-4" aria-hidden="true" />
        </button>
        <button type="button" className="cal-p-row" onClick={onSubscribeCalendar}>
          <span>{t("calendar.list.subscribe")}</span><Globe className="size-4" aria-hidden="true" />
        </button>
      </section>
    </>
  );
}
