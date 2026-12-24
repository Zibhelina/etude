// Lightweight Daily Planner: docked desktop side panel (and narrow overlay) +
// mobile bottom sheet, sharing a single calm editorial task & review bridge body.
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Layers,
  MoreHorizontal,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSheetDetent } from "@/components/phone-shell";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { dateFormat, fromDayKey } from "./calendar-utils";
import {
  isValidDayKey,
  type DailyPlanTask,
  type PlannerProgress,
  type PlannerScheduleDuration,
} from "./daily-planner-model";

export interface DailyPlannerCommonProps {
  selectedDay: string;
  todayKey: string;
  studyTodayKey: string;
  locale: string;
  tasks: DailyPlanTask[];
  progress: PlannerProgress;
  todayDueCount: number | null;
  onAddTask: (title: string) => void;
  onToggleTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onMoveToTomorrow: (task: DailyPlanTask) => void;
  onScheduleTask: (task: DailyPlanTask, durationMin: PlannerScheduleDuration) => void;
  onStepDay: (delta: -1 | 1) => void;
  onJumpToday: () => void;
  onOpenStudy: () => void;
  onOpenDecks: () => void;
}

interface DailyPlannerPanelProps extends DailyPlannerCommonProps {
  open: boolean;
  isOverlay: boolean;
  onClose: () => void;
}

interface DailyPlannerSheetProps extends DailyPlannerCommonProps {
  open: boolean;
  onClose: () => void;
}

function formatDurationLabel(
  durationMin: number | null | undefined,
  t: (key: string) => string,
): string {
  if (!durationMin || !Number.isFinite(durationMin) || durationMin <= 0) return "";
  if (durationMin === 30) return t("calendar.planner.duration30Short");
  if (durationMin === 60) return t("calendar.planner.duration60Short");
  const h = Math.floor(durationMin / 60);
  const m = durationMin % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function formatScheduledMeta(
  iso: string,
  durationMin: number | null | undefined,
  locale: string,
  durationLabel: string,
  allDayLabel: string,
): string {
  if (isValidDayKey(iso)) return allDayLabel;
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return durationMin ? durationLabel : "";
  const time = dateFormat(locale, { hour: "numeric", minute: "2-digit" }).format(date);
  return durationLabel ? `${time} · ${durationLabel}` : time;
}

function DailyPlannerBody({
  selectedDay,
  todayKey,
  studyTodayKey,
  locale,
  tasks,
  progress,
  todayDueCount,
  isPhone,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onMoveToTomorrow,
  onScheduleTask,
  onOpenStudy,
  onOpenDecks,
}: DailyPlannerCommonProps & { isPhone: boolean }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const isToday = selectedDay === todayKey || selectedDay === studyTodayKey;
  const showReviewsBridge = isToday && todayDueCount !== null;
  const rolloverDateNote = useMemo(() => {
    if (todayKey === studyTodayKey || selectedDay !== todayKey) return null;
    return dateFormat(locale, { month: "short", day: "numeric" }).format(fromDayKey(studyTodayKey));
  }, [todayKey, studyTodayKey, selectedDay, locale]);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (isPhone) haptic("light");
    onAddTask(trimmed);
    setDraft("");
    inputRef.current?.focus();
  };

  return (
    <div className="cal-planner-content">
      {/* Progress readout + hairline bar */}
      {progress.total > 0 && (
        <div className="cal-planner-progress">
          <div className="cal-planner-progress-row">
            <span className="cal-planner-progress-text cal-tabular">
              {t("calendar.planner.progress", { done: progress.done, total: progress.total })}
            </span>
            {progress.done === progress.total && (
              <span className="cal-planner-all-done">{t("calendar.planner.allDone")}</span>
            )}
          </div>
          <div
            className="cal-planner-progress-track"
            role="progressbar"
            aria-valuenow={progress.pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={t("calendar.planner.progress", { done: progress.done, total: progress.total })}
          >
            <div className="cal-planner-progress-fill" style={{ width: `${progress.pct}%` }} />
          </div>
        </div>
      )}

      {/* Due Reviews Bridge (Today only) */}
      {showReviewsBridge && (
        <div className="cal-planner-reviews" data-planner-reviews>
          <span className="cal-planner-reviews-label cal-tabular">
            <Layers className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="cal-planner-reviews-copy">
              <span>
                {todayDueCount > 0
                  ? t("calendar.planner.dueReviews", { count: todayDueCount })
                  : t("calendar.planner.reviewsCaughtUp")}
              </span>
              {rolloverDateNote && <span className="cal-planner-reviews-day">{rolloverDateNote}</span>}
            </span>
          </span>
          <button
            type="button"
            className="cal-planner-reviews-link"
            onClick={() => {
              if (isPhone) haptic("light");
              if (todayDueCount > 0) onOpenStudy();
              else onOpenDecks();
            }}
          >
            <span>{todayDueCount > 0 ? t("calendar.planner.study") : t("calendar.planner.decks")}</span>
            <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Single-line quick add */}
      <form className="cal-planner-form" onSubmit={handleSubmit}>
        <input
          ref={inputRef}
          type="text"
          className="cal-planner-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={isToday ? t("calendar.planner.addPlaceholderToday") : t("calendar.planner.addPlaceholderDay")}
          aria-label={t("calendar.planner.addLabel")}
          maxLength={200}
          enterKeyHint="done"
        />
        <button
          type="submit"
          className="cal-planner-add-btn"
          disabled={!draft.trim()}
          aria-label={t("calendar.planner.addButton")}
          title={t("calendar.planner.addButton")}
        >
          <Plus className="size-3.5" aria-hidden="true" />
        </button>
      </form>

      {/* Task list or calm editorial empty whisper */}
      {tasks.length === 0 ? (
        <div className="cal-planner-empty" data-planner-empty>
          <p className="cal-planner-empty-title">{t("calendar.planner.emptyTitle")}</p>
          <p className="cal-planner-empty-hint">{t("calendar.planner.emptyHint")}</p>
        </div>
      ) : (
        <ul className="cal-planner-list" aria-label={t("calendar.planner.taskListLabel")}>
          {tasks.map((task) => {
            const scheduled = Boolean(task.scheduledStartAt);
            const durLabel = formatDurationLabel(task.scheduledDurationMin, t);
            const metaText = task.scheduledStartAt
              ? formatScheduledMeta(task.scheduledStartAt, task.scheduledDurationMin, locale, durLabel, t("calendar.allDay"))
              : null;

            return (
              <li key={task.id} className="cal-planner-item" data-done={task.done} data-scheduled={scheduled}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={task.done}
                  className="cal-planner-check-hit"
                  onClick={() => {
                    if (isPhone) haptic("selection");
                    onToggleTask(task.id);
                  }}
                  aria-label={
                    task.done
                      ? t("calendar.planner.markIncomplete", { title: task.title })
                      : t("calendar.planner.markComplete", { title: task.title })
                  }
                >
                  <span className="cal-planner-check-box" data-checked={task.done}>
                    {task.done && <Check className="size-2.5 stroke-[3]" aria-hidden="true" />}
                  </span>
                </button>

                <div className="cal-planner-item-body">
                  <span className="cal-planner-title">{task.title}</span>
                  {metaText && (
                    <span className="cal-planner-meta cal-tabular">
                      <Clock className="size-3 shrink-0" aria-hidden="true" />
                      <span>{metaText}</span>
                    </span>
                  )}
                </div>

                <div className="cal-planner-actions">
                  {isPhone ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="cal-planner-act-btn"
                          aria-label={`${t("editor.common.moreActions")} · ${task.title}`}
                        >
                          <MoreHorizontal className="size-4" aria-hidden="true" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48 rounded-[var(--et-r-md)]">
                        {!task.done && (
                          <>
                            <DropdownMenuItem className="min-h-11" onSelect={() => onScheduleTask(task, 30)}>
                              <Clock className="mr-2 size-3.5" aria-hidden="true" />
                              {t("calendar.planner.schedule30")}
                            </DropdownMenuItem>
                            <DropdownMenuItem className="min-h-11" onSelect={() => onScheduleTask(task, 60)}>
                              <Clock className="mr-2 size-3.5" aria-hidden="true" />
                              {t("calendar.planner.schedule60")}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="min-h-11"
                              onSelect={() => {
                                haptic("light");
                                onMoveToTomorrow(task);
                              }}
                            >
                              <ArrowRight className="mr-2 size-3.5" aria-hidden="true" />
                              {t("calendar.planner.moveToTomorrow")}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                          </>
                        )}
                        <DropdownMenuItem
                          className="min-h-11 text-destructive focus:text-destructive"
                          onSelect={() => {
                            haptic("soft");
                            onDeleteTask(task.id);
                          }}
                        >
                          <Trash2 className="mr-2 size-3.5" aria-hidden="true" />
                          {t("calendar.planner.deleteTask")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <>
                      {!task.done && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              className="cal-planner-act-btn"
                              data-scheduled={scheduled}
                              aria-label={scheduled ? t("calendar.planner.reschedule") : t("calendar.planner.schedule")}
                              title={scheduled ? t("calendar.planner.reschedule") : t("calendar.planner.schedule")}
                            >
                              <Clock className="size-3.5" aria-hidden="true" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44 rounded-[var(--et-r-md)]">
                            <DropdownMenuItem onSelect={() => onScheduleTask(task, 30)}>
                              <Clock className="mr-2 size-3.5" aria-hidden="true" />
                              {t("calendar.planner.schedule30")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onScheduleTask(task, 60)}>
                              <Clock className="mr-2 size-3.5" aria-hidden="true" />
                              {t("calendar.planner.schedule60")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}

                      {!task.done && (
                        <button
                          type="button"
                          className="cal-planner-act-btn"
                          onClick={() => onMoveToTomorrow(task)}
                          aria-label={t("calendar.planner.moveToTomorrow")}
                          title={t("calendar.planner.moveToTomorrow")}
                        >
                          <ArrowRight className="size-3.5" aria-hidden="true" />
                        </button>
                      )}

                      <button
                        type="button"
                        className="cal-planner-act-btn is-delete"
                        onClick={() => onDeleteTask(task.id)}
                        aria-label={t("calendar.planner.deleteTask")}
                        title={t("calendar.planner.deleteTask")}
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export const DailyPlannerPanel = memo(function DailyPlannerPanel({
  open,
  isOverlay,
  onClose,
  ...common
}: DailyPlannerPanelProps) {
  const { t } = useI18n();
  const backdropPresence = usePresence(open && isOverlay, EXIT_MS.modal);
  const isToday = common.selectedDay === common.todayKey;

  const dayLabel = useMemo(
    () =>
      dateFormat(common.locale, { weekday: "short", month: "short", day: "numeric" }).format(
        fromDayKey(common.selectedDay),
      ),
    [common.locale, common.selectedDay],
  );

  return (
    <>
      {backdropPresence.mounted && (
        <div
          className="cal-planner-backdrop"
          onClick={onClose}
          {...backdropPresence.props}
          aria-hidden="true"
        />
      )}
      <aside
        className="cal-planner"
        data-open={open}
        data-overlay={isOverlay}
        data-daily-planner
        inert={!open}
        aria-hidden={!open || undefined}
        aria-label={t("calendar.planner.title")}
      >
        <header className="cal-planner-head">
          <div className="cal-planner-head-title">
            <h2>{isToday ? t("calendar.planner.todayTitle") : t("calendar.planner.title")}</h2>
            <div className="cal-planner-day-row">
              <span className="cal-planner-day-label cal-tabular">{dayLabel}</span>
              {!isToday && (
                <button
                  type="button"
                  className="cal-planner-today-chip"
                  onClick={common.onJumpToday}
                >
                  {t("home.upcoming.today")}
                </button>
              )}
            </div>
          </div>

          <div className="cal-planner-head-nav">
            <button
              type="button"
              className="cal-planner-icon-btn"
              onClick={() => common.onStepDay(-1)}
              aria-label={t("calendar.planner.prevDay")}
              title={t("calendar.planner.prevDay")}
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="cal-planner-icon-btn"
              onClick={() => common.onStepDay(1)}
              aria-label={t("calendar.planner.nextDay")}
              title={t("calendar.planner.nextDay")}
            >
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="cal-planner-icon-btn"
              onClick={onClose}
              aria-label={t("calendar.planner.hide")}
              title={t("calendar.planner.hide")}
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </header>

        <DailyPlannerBody {...common} isPhone={false} />
      </aside>
    </>
  );
});

export function DailyPlannerSheet({ open, onClose, ...common }: DailyPlannerSheetProps) {
  const { t } = useI18n();
  const presence = usePresence(open, EXIT_MS.drawer);
  const sheet = useSheetDetent({ open, onClose });
  const isToday = common.selectedDay === common.todayKey;

  const dayLabel = useMemo(
    () =>
      dateFormat(common.locale, { weekday: "short", month: "short", day: "numeric" }).format(
        fromDayKey(common.selectedDay),
      ),
    [common.locale, common.selectedDay],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const openMenuOrDialog = document.querySelector(
        '[role="menu"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"])',
      );
      if (openMenuOrDialog) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!presence.mounted || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="cal-phone-sheet fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-label={t("calendar.planner.title")}
      data-daily-planner-sheet
      data-state={presence.state}
      data-closing={presence.closing ? "" : undefined}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
    >
      <div
        className="m-scrim-in score-scrim absolute inset-0"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onClick={presence.closing ? undefined : onClose}
      />
      <div
        ref={sheet.ref}
        className="m-glass-sheet-in score-sheet cal-p-sheet cal-planner-sheet absolute inset-x-0 bottom-0"
        data-tall="true"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onAnimationEnd={presence.onAnimationEnd}
        style={presence.closing ? undefined : sheet.style}
        {...sheet.handlers}
      >
        <div data-grab className="cal-p-sheet-grab" aria-hidden="true" />
        <header data-grab className="cal-p-sheet-bar">
          <span className="cal-planner-sheet-steps">
            <button
              type="button"
              className="cal-planner-sheet-step"
              onClick={() => {
                haptic("selection");
                common.onStepDay(-1);
              }}
              aria-label={t("calendar.planner.prevDay")}
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="cal-planner-sheet-step"
              onClick={() => {
                haptic("selection");
                common.onStepDay(1);
              }}
              aria-label={t("calendar.planner.nextDay")}
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </span>
          <div className="cal-planner-sheet-heading">
            <h2>{isToday ? t("calendar.planner.todayTitle") : t("calendar.planner.title")}</h2>
            <span className="cal-planner-sheet-sub cal-tabular">{dayLabel}</span>
          </div>
          <span>
            <button
              type="button"
              className="cal-p-text-btn is-strong"
              onClick={() => {
                haptic("soft");
                onClose();
              }}
            >
              {t("editor.common.done")}
            </button>
          </span>
        </header>
        <div className="cal-p-sheet-body cal-planner-sheet-body">
          <DailyPlannerBody {...common} isPhone />
        </div>
      </div>
    </div>,
    document.body,
  );
}
