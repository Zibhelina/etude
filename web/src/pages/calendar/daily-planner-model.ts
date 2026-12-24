// Pure data model, storage codec, and time-block slot suggestions for Agenda's
// Lightweight Daily Planner. Kept free of `@/` path aliases so Node unit tests
// and root `tsc` can import it directly.

export const DAILY_PLANNER_STORAGE_KEY = "etude.calendar.dailyPlan.v1";
export const DAILY_PLANNER_MAX_DAYS = 180;
export const DAILY_PLANNER_MAX_TITLE = 200;

export type PlannerScheduleDuration = 30 | 60;

export interface DailyPlanTask {
  id: string;
  title: string;
  done: boolean;
  createdAt: string;
  scheduledEventId?: string | null;
  scheduledStartAt?: string | null;
  scheduledDurationMin?: number | null;
}

export type DailyPlanStore = Record<string, DailyPlanTask[]>;

export interface PlannerProgress {
  done: number;
  total: number;
  remaining: number;
  pct: number;
}

export interface PlannerExistingEvent {
  startAt: string;
  endAt: string;
  allDay: boolean;
}

export interface PlannerTimeSlot {
  startAt: string;
  endAt: string;
}

const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Strict calendar-date check for `YYYY-MM-DD` (rejects impossible dates like `2026-02-31`). */
export function isValidDayKey(day: string): boolean {
  const m = DAY_KEY_RE.exec(day);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const date = Number(m[3]);
  if (month < 1 || month > 12 || date < 1 || date > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, date));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === date
  );
}

/** Shifts a valid `YYYY-MM-DD` key by `deltaDays` calendar days using UTC math (DST-safe). */
export function shiftDayKey(day: string, deltaDays: number): string {
  if (!isValidDayKey(day)) return day;
  const [y, m, d] = day.split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

export function nextDayKey(day: string): string {
  return shiftDayKey(day, 1);
}

export function prevDayKey(day: string): string {
  return shiftDayKey(day, -1);
}

export function localDayKeyFromDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function generateTaskId(now: Date): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `dp_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeTitle(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, DAILY_PLANNER_MAX_TITLE);
}

const MAX_SCHEDULE_DURATION_MIN = 7 * 24 * 60;

function normalizeDuration(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const mins = Math.round(raw);
  return mins >= 1 && mins <= MAX_SCHEDULE_DURATION_MIN ? mins : null;
}

/** Computes positive rounded minute duration from an event's start/end, or null for all-day/invalid ranges. */
export function computeEventDurationMin(startAt: string, endAt: string, allDay: boolean): number | null {
  if (allDay) return null;
  const startMs = Date.parse(startAt);
  const endMs = Date.parse(endAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;
  return normalizeDuration((endMs - startMs) / 60_000);
}

function normalizeTask(raw: unknown): DailyPlanTask | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.id !== "string" || !rec.id.trim()) return null;
  if (typeof rec.title !== "string") return null;
  const title = normalizeTitle(rec.title);
  if (!title) return null;
  const createdAt =
    typeof rec.createdAt === "string" && Number.isFinite(Date.parse(rec.createdAt))
      ? rec.createdAt
      : new Date(0).toISOString();
  const scheduledEventId =
    typeof rec.scheduledEventId === "string" && rec.scheduledEventId.trim()
      ? rec.scheduledEventId
      : null;
  const scheduledStartAt =
    typeof rec.scheduledStartAt === "string" && Number.isFinite(Date.parse(rec.scheduledStartAt))
      ? rec.scheduledStartAt
      : null;
  const scheduledDurationMin = normalizeDuration(rec.scheduledDurationMin);

  const task: DailyPlanTask = {
    id: rec.id,
    title,
    done: Boolean(rec.done),
    createdAt,
  };
  if (scheduledEventId) task.scheduledEventId = scheduledEventId;
  if (scheduledStartAt) task.scheduledStartAt = scheduledStartAt;
  if (scheduledDurationMin) task.scheduledDurationMin = scheduledDurationMin;
  return task;
}

/** Sanitizes an arbitrary parsed payload into a clean `DailyPlanStore`. */
export function normalizeDailyPlanStore(raw: unknown): DailyPlanStore {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: DailyPlanStore = {};
  for (const [day, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!isValidDayKey(day) || !Array.isArray(list)) continue;
    const seen = new Set<string>();
    const clean: DailyPlanTask[] = [];
    for (const item of list) {
      const task = normalizeTask(item);
      if (!task || seen.has(task.id)) continue;
      seen.add(task.id);
      clean.push(task);
    }
    if (clean.length > 0) out[day] = clean;
  }
  return out;
}

export function parseDailyPlanStore(rawJson: string | null | undefined): DailyPlanStore {
  if (!rawJson) return {};
  try {
    return normalizeDailyPlanStore(JSON.parse(rawJson));
  } catch {
    return {};
  }
}

/** Drops empty days and retains at most `maxDays` most-recent day keys to keep storage bounded. */
export function pruneDailyPlanStore(store: DailyPlanStore, maxDays = DAILY_PLANNER_MAX_DAYS): DailyPlanStore {
  const keys = Object.keys(store)
    .filter((k) => isValidDayKey(k) && (store[k]?.length ?? 0) > 0)
    .sort();
  const kept = keys.length > maxDays ? keys.slice(keys.length - maxDays) : keys;
  const out: DailyPlanStore = {};
  for (const k of kept) out[k] = store[k];
  return out;
}

export function serializeDailyPlanStore(store: DailyPlanStore, maxDays = DAILY_PLANNER_MAX_DAYS): string {
  return JSON.stringify(pruneDailyPlanStore(store, maxDays));
}

export function getTasksForDay(store: DailyPlanStore, day: string): DailyPlanTask[] {
  return store[day] ?? [];
}

export function addTask(
  store: DailyPlanStore,
  day: string,
  rawTitle: string,
  opts: { id?: string; now?: Date } = {},
): { store: DailyPlanStore; task: DailyPlanTask | null } {
  if (!isValidDayKey(day)) return { store, task: null };
  const title = normalizeTitle(rawTitle);
  if (!title) return { store, task: null };
  const now = opts.now ?? new Date();
  const task: DailyPlanTask = {
    id: opts.id?.trim() || generateTaskId(now),
    title,
    done: false,
    createdAt: now.toISOString(),
  };
  const existing = store[day] ?? [];
  return {
    store: { ...store, [day]: [...existing, task] },
    task,
  };
}

export function toggleTask(store: DailyPlanStore, day: string, taskId: string): DailyPlanStore {
  const existing = store[day];
  if (!existing) return store;
  let changed = false;
  const next = existing.map((task) => {
    if (task.id !== taskId) return task;
    changed = true;
    return { ...task, done: !task.done };
  });
  return changed ? { ...store, [day]: next } : store;
}

export function updateTaskTitle(
  store: DailyPlanStore,
  day: string,
  taskId: string,
  rawTitle: string,
): DailyPlanStore {
  const existing = store[day];
  if (!existing) return store;
  const title = normalizeTitle(rawTitle);
  if (!title) return store;
  let changed = false;
  const next = existing.map((task) => {
    if (task.id !== taskId || task.title === title) return task;
    changed = true;
    return { ...task, title };
  });
  return changed ? { ...store, [day]: next } : store;
}

export function deleteTask(store: DailyPlanStore, day: string, taskId: string): DailyPlanStore {
  const existing = store[day];
  if (!existing) return store;
  const next = existing.filter((task) => task.id !== taskId);
  if (next.length === existing.length) return store;
  const copy = { ...store };
  if (next.length === 0) delete copy[day];
  else copy[day] = next;
  return copy;
}

export function moveTaskToDay(
  store: DailyPlanStore,
  fromDay: string,
  taskId: string,
  toDay: string,
): { store: DailyPlanStore; moved: boolean } {
  if (!isValidDayKey(fromDay) || !isValidDayKey(toDay) || fromDay === toDay) {
    return { store, moved: false };
  }
  const source = store[fromDay];
  if (!source) return { store, moved: false };
  const targetTask = source.find((t) => t.id === taskId);
  if (!targetTask) return { store, moved: false };

  const remaining = source.filter((t) => t.id !== taskId);
  // Clear time-block binding when moving a task to another day so it can be cleanly re-scheduled.
  const movedTask: DailyPlanTask = {
    id: targetTask.id,
    title: targetTask.title,
    done: targetTask.done,
    createdAt: targetTask.createdAt,
  };
  const copy = { ...store };
  if (remaining.length === 0) delete copy[fromDay];
  else copy[fromDay] = remaining;
  copy[toDay] = [...(copy[toDay] ?? []), movedTask];
  return { store: copy, moved: true };
}

export function moveTaskToTomorrow(
  store: DailyPlanStore,
  day: string,
  taskId: string,
): { store: DailyPlanStore; moved: boolean; targetDay: string } {
  const targetDay = nextDayKey(day);
  const res = moveTaskToDay(store, day, taskId, targetDay);
  return { ...res, targetDay };
}

export function markTaskScheduled(
  store: DailyPlanStore,
  day: string,
  taskId: string,
  schedule: { eventId?: string | null; startAt: string; durationMin?: number | null },
): DailyPlanStore {
  const existing = store[day];
  if (!existing) return store;
  const durationMin = normalizeDuration(schedule.durationMin);
  let changed = false;
  const next = existing.map((task) => {
    if (task.id !== taskId) return task;
    changed = true;
    const updated: DailyPlanTask = {
      ...task,
      scheduledStartAt: schedule.startAt,
    };
    if (durationMin) updated.scheduledDurationMin = durationMin;
    else delete updated.scheduledDurationMin;
    if (schedule.eventId) updated.scheduledEventId = schedule.eventId;
    else delete updated.scheduledEventId;
    return updated;
  });
  return changed ? { ...store, [day]: next } : store;
}

/** Updates time-block metadata across all days when a backing calendar event is edited, dragged, or resized. */
export function updateScheduledByEventId(
  store: DailyPlanStore,
  eventId: string,
  schedule: { eventId?: string | null; startAt: string; durationMin?: number | null },
): DailyPlanStore {
  if (!eventId) return store;
  const durationMin = normalizeDuration(schedule.durationMin);
  const nextEventId = schedule.eventId ?? eventId;
  let changed = false;
  const next: DailyPlanStore = {};
  for (const [day, list] of Object.entries(store)) {
    let dayChanged = false;
    const updated = list.map((task) => {
      if (task.scheduledEventId !== eventId) return task;
      const sameStart = task.scheduledStartAt === schedule.startAt;
      const sameDur = (task.scheduledDurationMin ?? null) === durationMin;
      const sameId = task.scheduledEventId === nextEventId;
      if (sameStart && sameDur && sameId) return task;
      dayChanged = true;
      const out: DailyPlanTask = {
        ...task,
        scheduledEventId: nextEventId,
        scheduledStartAt: schedule.startAt,
      };
      if (durationMin) out.scheduledDurationMin = durationMin;
      else delete out.scheduledDurationMin;
      return out;
    });
    if (dayChanged) changed = true;
    next[day] = dayChanged ? updated : list;
  }
  return changed ? next : store;
}

/** Clears stale time-block linkage across all days for any event ID in `eventIds`. */
export function clearScheduledByEventIds(store: DailyPlanStore, eventIds: Iterable<string>): DailyPlanStore {
  const ids = new Set<string>();
  for (const id of eventIds) if (id) ids.add(id);
  if (ids.size === 0) return store;
  let changed = false;
  const next: DailyPlanStore = {};
  for (const [day, list] of Object.entries(store)) {
    let dayChanged = false;
    const updated = list.map((task) => {
      if (!task.scheduledEventId || !ids.has(task.scheduledEventId)) return task;
      dayChanged = true;
      return {
        id: task.id,
        title: task.title,
        done: task.done,
        createdAt: task.createdAt,
      };
    });
    if (dayChanged) changed = true;
    next[day] = dayChanged ? updated : list;
  }
  return changed ? next : store;
}

export function clearTaskScheduled(store: DailyPlanStore, day: string, taskId: string): DailyPlanStore {
  const existing = store[day];
  if (!existing) return store;
  let changed = false;
  const next = existing.map((task) => {
    if (task.id !== taskId) return task;
    if (!task.scheduledEventId && !task.scheduledStartAt && !task.scheduledDurationMin) return task;
    changed = true;
    return {
      id: task.id,
      title: task.title,
      done: task.done,
      createdAt: task.createdAt,
    };
  });
  return changed ? { ...store, [day]: next } : store;
}

/** Clears stale time-block linkage across all days when a backing calendar event is deleted. */
export function clearScheduledByEventId(store: DailyPlanStore, eventId: string): DailyPlanStore {
  if (!eventId) return store;
  let changed = false;
  const next: DailyPlanStore = {};
  for (const [day, list] of Object.entries(store)) {
    let dayChanged = false;
    const updated = list.map((task) => {
      if (task.scheduledEventId !== eventId) return task;
      dayChanged = true;
      return {
        id: task.id,
        title: task.title,
        done: task.done,
        createdAt: task.createdAt,
      };
    });
    if (dayChanged) changed = true;
    next[day] = dayChanged ? updated : list;
  }
  return changed ? next : store;
}

export function getDayProgress(tasks: readonly DailyPlanTask[]): PlannerProgress {
  const total = tasks.length;
  if (total === 0) return { done: 0, total: 0, remaining: 0, pct: 0 };
  let done = 0;
  for (const task of tasks) {
    if (task.done) done++;
  }
  return {
    done,
    total,
    remaining: total - done,
    pct: Math.round((done / total) * 100),
  };
}

/**
 * Picks the earliest clean non-overlapping `durationMin` (30 or 60 min) slot on `day`.
 * - Today: starts from the next 30-min boundary after `now` (at least 08:00).
 * - Other days: starts from 09:00 local time.
 * - Searches in 30-min steps up to 22:00, avoiding overlaps with timed events on that day.
 */
export function suggestTimeBlockSlot(
  day: string,
  existingEvents: readonly PlannerExistingEvent[],
  durationMin: PlannerScheduleDuration,
  now: Date = new Date(),
): PlannerTimeSlot {
  const [year, month, date] = isValidDayKey(day)
    ? day.split("-").map(Number)
    : [now.getFullYear(), now.getMonth() + 1, now.getDate()];
  const dayStartMs = new Date(year, month - 1, date, 0, 0, 0, 0).getTime();
  const dayEndMs = new Date(year, month - 1, date + 1, 0, 0, 0, 0).getTime();
  const durationMs = durationMin * 60_000;

  const busy: Array<{ start: number; end: number }> = [];
  for (const ev of existingEvents) {
    if (ev.allDay) continue;
    const s = Date.parse(ev.startAt);
    const e = Date.parse(ev.endAt);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue;
    if (e <= dayStartMs || s >= dayEndMs + 24 * 3_600_000) continue;
    busy.push({ start: s, end: e });
  }

  const isToday = localDayKeyFromDate(now) === day;
  let searchStartMin = 9 * 60;
  if (isToday) {
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const rounded = Math.ceil((nowMin + 1) / 30) * 30;
    searchStartMin = Math.max(8 * 60, rounded);
  }

  const fits = (startMin: number): PlannerTimeSlot | null => {
    const candStart = new Date(year, month - 1, date, 0, startMin, 0, 0).getTime();
    const candEnd = candStart + durationMs;
    const overlaps = busy.some((b) => candStart < b.end && candEnd > b.start);
    if (overlaps) return null;
    return { startAt: new Date(candStart).toISOString(), endAt: new Date(candEnd).toISOString() };
  };

  // Search up to midnight of `day` (allowing late-night slots after 22:00 without jumping backwards).
  const latestTodayStartMin = 24 * 60 - durationMin;
  for (let startMin = searchStartMin; startMin <= latestTodayStartMin; startMin += 30) {
    const slot = fits(startMin);
    if (slot) return slot;
  }

  // Late at night on today (e.g. 23:30+ or remaining slots tonight are busy): search forward into the next day
  // so we never jump backwards into the past or overlap a busy event.
  if (isToday) {
    const nextStartMin = Math.max(searchStartMin, latestTodayStartMin + 30);
    for (let startMin = nextStartMin; startMin <= nextStartMin + 24 * 60; startMin += 30) {
      const slot = fits(startMin);
      if (slot) return slot;
    }
    const start = new Date(year, month - 1, date, 0, searchStartMin, 0, 0);
    return { startAt: start.toISOString(), endAt: new Date(start.getTime() + durationMs).toISOString() };
  }

  // Fallback for a non-today day where every slot 09:00..24:00 is taken: use 09:00 on that day.
  const fallbackMin = Math.max(0, Math.min(latestTodayStartMin, searchStartMin));
  const start = new Date(year, month - 1, date, 0, fallbackMin, 0, 0);
  return {
    startAt: start.toISOString(),
    endAt: new Date(start.getTime() + durationMs).toISOString(),
  };
}
