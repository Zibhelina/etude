// Reactive localStorage-backed state hook for Agenda's Lightweight Daily Planner.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { CalendarEvent, CalendarOccurrence } from "@/lib/api";
import { haptic } from "@/lib/haptics";
import type { TranslateParams } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { pulseShellMotion } from "@/lib/shell-motion";
import { PLANNER_KEY, readPlannerOpen } from "./calendar-prefs";
import { dayKey } from "./calendar-utils";
import type { EventEditorSeed } from "./event-dialog";
import {
  DAILY_PLANNER_STORAGE_KEY,
  addTask,
  clearScheduledByEventId,
  clearTaskScheduled,
  deleteTask,
  getDayProgress,
  getTasksForDay,
  markTaskScheduled,
  moveTaskToTomorrow,
  parseDailyPlanStore,
  serializeDailyPlanStore,
  suggestTimeBlockSlot,
  toggleTask,
  type DailyPlanStore,
  type DailyPlanTask,
  type PlannerProgress,
  type PlannerScheduleDuration,
} from "./daily-planner-model";

const EMPTY_STORE: DailyPlanStore = {};
const listeners = new Set<() => void>();

let cachedRaw: string | null | undefined;
let cachedStore: DailyPlanStore = EMPTY_STORE;
let memoryFallback: DailyPlanStore | null = null;

function notify(): void {
  for (const fn of listeners) fn();
}

function readSnapshot(): DailyPlanStore {
  if (memoryFallback !== null) return memoryFallback;
  if (typeof window === "undefined") return EMPTY_STORE;
  try {
    const raw = window.localStorage.getItem(DAILY_PLANNER_STORAGE_KEY);
    if (raw === cachedRaw) return cachedStore;
    cachedRaw = raw;
    cachedStore = parseDailyPlanStore(raw);
    return cachedStore;
  } catch {
    return cachedStore;
  }
}

function writeSnapshot(next: DailyPlanStore): void {
  const serialized = serializeDailyPlanStore(next);
  const normalized = parseDailyPlanStore(serialized);
  cachedStore = normalized;
  try {
    window.localStorage.setItem(DAILY_PLANNER_STORAGE_KEY, serialized);
    cachedRaw = serialized;
    memoryFallback = null;
  } catch {
    memoryFallback = normalized;
  }
  notify();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export interface DailyPlannerController {
  tasks: DailyPlanTask[];
  progress: PlannerProgress;
  add: (title: string) => DailyPlanTask | null;
  toggle: (taskId: string) => void;
  remove: (taskId: string) => void;
  moveToTomorrow: (taskId: string) => { moved: boolean; targetDay: string };
  markScheduled: (
    day: string,
    taskId: string,
    schedule: { eventId?: string | null; startAt: string; durationMin?: PlannerScheduleDuration | null },
  ) => void;
  clearScheduled: (day: string, taskId: string) => void;
  clearScheduledByEvent: (eventId: string) => void;
}

export function useDailyPlanner(day: string): DailyPlannerController {
  const store = useSyncExternalStore(subscribe, readSnapshot, () => EMPTY_STORE);

  // Sync updates made in other tabs or while the screen was hidden.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key && e.key !== DAILY_PLANNER_STORAGE_KEY) return;
      cachedRaw = undefined;
      notify();
    };
    const onVisible = () => {
      if (document.hidden) return;
      const before = cachedStore;
      cachedRaw = undefined;
      const after = readSnapshot();
      if (before !== after) notify();
    };
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const tasks = useMemo(() => getTasksForDay(store, day), [store, day]);
  const progress = useMemo(() => getDayProgress(tasks), [tasks]);

  const add = useCallback(
    (title: string) => {
      const current = readSnapshot();
      const res = addTask(current, day, title);
      if (res.task) writeSnapshot(res.store);
      return res.task;
    },
    [day],
  );

  const toggle = useCallback(
    (taskId: string) => {
      const current = readSnapshot();
      const next = toggleTask(current, day, taskId);
      if (next !== current) writeSnapshot(next);
    },
    [day],
  );

  const remove = useCallback(
    (taskId: string) => {
      const current = readSnapshot();
      const next = deleteTask(current, day, taskId);
      if (next !== current) writeSnapshot(next);
    },
    [day],
  );

  const moveToTomorrow = useCallback(
    (taskId: string) => {
      const current = readSnapshot();
      const res = moveTaskToTomorrow(current, day, taskId);
      if (res.moved) writeSnapshot(res.store);
      return { moved: res.moved, targetDay: res.targetDay };
    },
    [day],
  );

  const markScheduled = useCallback(
    (
      targetDay: string,
      taskId: string,
      schedule: { eventId?: string | null; startAt: string; durationMin?: PlannerScheduleDuration | null },
    ) => {
      const current = readSnapshot();
      const next = markTaskScheduled(current, targetDay, taskId, schedule);
      if (next !== current) writeSnapshot(next);
    },
    [],
  );

  const clearScheduled = useCallback((targetDay: string, taskId: string) => {
    const current = readSnapshot();
    const next = clearTaskScheduled(current, targetDay, taskId);
    if (next !== current) writeSnapshot(next);
  }, []);

  const clearScheduledByEvent = useCallback((eventId: string) => {
    const current = readSnapshot();
    const next = clearScheduledByEventId(current, eventId);
    if (next !== current) writeSnapshot(next);
  }, []);

  return {
    tasks,
    progress,
    add,
    toggle,
    remove,
    moveToTomorrow,
    markScheduled,
    clearScheduled,
    clearScheduledByEvent,
  };
}

interface CalendarPlannerBridgeInput {
  isPhone: boolean;
  isPlannerOverlay: boolean;
  prevPlannerOverlayRef: React.MutableRefObject<boolean | null>;
  anchor: Date;
  setAnchor: React.Dispatch<React.SetStateAction<Date>>;
  todayKey: string;
  studyTodayKey: string;
  locale: string;
  t: (key: string, params?: TranslateParams) => string;
  setRailOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setEditorSeed: React.Dispatch<React.SetStateAction<EventEditorSeed | null>>;
  handleOpenStudy: (dk: string) => void;
}

export function useCalendarPlannerBridge({
  isPhone,
  isPlannerOverlay,
  prevPlannerOverlayRef,
  anchor,
  setAnchor,
  todayKey,
  studyTodayKey,
  locale,
  t,
  setRailOpen,
  setEditorSeed,
  handleOpenStudy,
}: CalendarPlannerBridgeInput) {
  const [open, setOpen] = useState<boolean>(() => readPlannerOpen(isPhone));
  const selectedDay = useMemo(() => dayKey(anchor), [anchor]);
  const planner = useDailyPlanner(selectedDay);
  const pendingScheduleRef = useRef<{ day: string; taskId: string; durationMin: PlannerScheduleDuration } | null>(null);

  useEffect(() => {
    const prev = prevPlannerOverlayRef.current;
    prevPlannerOverlayRef.current = isPlannerOverlay;
    if (isPlannerOverlay && (prev === null || prev === false)) setOpen(false);
  }, [isPlannerOverlay, prevPlannerOverlayRef]);

  const toggle = useCallback(() => {
    if (isPhone) haptic("light");
    else pulseShellMotion(200);
    setOpen((prev) => {
      const next = !prev;
      if (isPhone && next) setRailOpen(false);
      if (!isPlannerOverlay && !isPhone) {
        try { localStorage.setItem(PLANNER_KEY, next ? "1" : "0"); } catch {}
      }
      return next;
    });
  }, [isPlannerOverlay, isPhone, setRailOpen]);

  const onEventCreated = useCallback(
    (ev: CalendarEvent) => {
      const pending = pendingScheduleRef.current;
      if (!pending) return;
      pendingScheduleRef.current = null;
      planner.markScheduled(pending.day, pending.taskId, {
        eventId: ev.id,
        startAt: ev.startAt,
        durationMin: ev.allDay ? null : pending.durationMin,
      });
    },
    [planner],
  );

  const onEventDeleted = useCallback(
    (eventId: string) => {
      planner.clearScheduledByEvent(eventId);
    },
    [planner],
  );

  const clearPendingSchedule = useCallback(() => {
    pendingScheduleRef.current = null;
  }, []);

  const scheduleTask = useCallback(
    (task: DailyPlanTask, durationMin: PlannerScheduleDuration, visibleEvents: readonly CalendarOccurrence[]) => {
      const slot = suggestTimeBlockSlot(selectedDay, visibleEvents, durationMin, new Date());
      pendingScheduleRef.current = { day: selectedDay, taskId: task.id, durationMin };
      if (isPhone) setOpen(false);
      setEditorSeed({ mode: "create", title: task.title, startAt: slot.startAt, endAt: slot.endAt, allDay: false });
    },
    [selectedDay, isPhone, setEditorSeed],
  );

  const moveTomorrow = useCallback(
    (task: DailyPlanTask) => {
      if (planner.moveToTomorrow(task.id).moved) toast.success(t("calendar.planner.movedTomorrow"));
    },
    [planner, t],
  );

  const buildProps = (todayDueCount: number | null, visibleEvents: readonly CalendarOccurrence[]) => ({
    selectedDay,
    todayKey,
    studyTodayKey,
    locale,
    tasks: planner.tasks,
    progress: planner.progress,
    todayDueCount,
    onAddTask: planner.add,
    onToggleTask: planner.toggle,
    onDeleteTask: planner.remove,
    onMoveToTomorrow: moveTomorrow,
    onScheduleTask: (task: DailyPlanTask, durationMin: PlannerScheduleDuration) =>
      scheduleTask(task, durationMin, visibleEvents),
    onStepDay: (delta: -1 | 1) => setAnchor((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta)),
    onJumpToday: () => setAnchor(new Date()),
    onOpenStudy: () => handleOpenStudy(studyTodayKey),
    onOpenDecks: () => navigate("/?library=1"),
  });

  return {
    open,
    setOpen,
    toggle,
    remaining: planner.progress.remaining,
    onEventCreated,
    onEventDeleted,
    clearPendingSchedule,
    buildProps,
  };
}
