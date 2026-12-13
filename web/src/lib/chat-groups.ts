// Dynamic time-window chunking and Active/Pinned grouping for the Etudex chat drawer.
// Pure module (zero DOM/React imports) so Node unit tests can verify every edge case directly.

export const CHAT_CHUNK_MIN = 4;
export const CHAT_CHUNK_MAX = 12;
const CHAT_CHUNK_MERGE_CEIL = CHAT_CHUNK_MAX + 2;

const DAY_STEPS_MIN = [360, 180, 60, 30, 15] as const;

export interface ChatGroupItem {
  id: string;
  updated: string;
}

export interface ChatGroup<T extends ChatGroupItem> {
  key: string;
  label: string;
  items: T[];
  kind: "active" | "pinned" | "time";
}

export interface ChatGroupLabels {
  active: string;
  pinned: string;
  today: string;
  yesterday: string;
  prev7Days: string;
  older: string;
}

export interface ChatGroupFormatters {
  weekday(d: Date): string;
  monthDay(d: Date): string;
  month(d: Date, includeYear: boolean): string;
}

interface DaySlot<T> {
  startMin: number;
  endMin: number;
  items: T[];
}

interface DayRun<T> {
  startDay: Date;
  endDay: Date;
  items: T[];
}

interface MonthRun<T> {
  startMonth: Date;
  endMonth: Date;
  items: T[];
}

const pad2 = (n: number) => String(n).padStart(2, "0");

function fmtClock(minutes: number): string {
  const clamped = Math.max(0, Math.min(1440, minutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function dayDiff(now: Date, d: Date): number {
  return Math.round((startOfLocalDay(now) - startOfLocalDay(d)) / 86_400_000);
}

function minuteOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

/** Recursively splits a single day's items along clean clock boundaries (6h -> 3h -> 1h -> 30m -> 15m). */
function splitDaySlots<T extends ChatGroupItem>(items: T[], stepIndex = 0): DaySlot<T>[] {
  const step = DAY_STEPS_MIN[stepIndex];
  const bySlot = new Map<number, T[]>();
  for (const item of items) {
    const d = new Date(item.updated);
    const slot = Math.floor(minuteOfDay(d) / step);
    const bucket = bySlot.get(slot);
    if (bucket) bucket.push(item);
    else bySlot.set(slot, [item]);
  }
  const orderedSlots = [...bySlot.entries()].sort((a, b) => b[0] - a[0]);
  const out: DaySlot<T>[] = [];
  for (const [slot, slotItems] of orderedSlots) {
    // The repeated hour on a fall-back day is chronological only as a single bucket.
    const repeated = step === 60 && new Date(slotItems[0].updated).getTimezoneOffset() !== new Date(slotItems[slotItems.length - 1].updated).getTimezoneOffset();
    if (!repeated && slotItems.length > CHAT_CHUNK_MAX && stepIndex + 1 < DAY_STEPS_MIN.length) {
      out.push(...splitDaySlots(slotItems, stepIndex + 1));
    } else {
      out.push({ startMin: slot * step, endMin: Math.min(1440, (slot + 1) * step), items: slotItems });
    }
  }
  return out;
}

/** Merges adjacent small chunks (< CHAT_CHUNK_MIN) into their best neighbor without creating giant monoliths. */
function mergeSmallChunks<C extends { items: T[] }, T>(
  chunks: C[],
  combine: (newer: C, older: C) => C,
  allowSingleOverMax = false,
): C[] {
  const list = [...chunks];
  while (list.length > 1) {
    let pick = -1;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].items.length < CHAT_CHUNK_MIN) {
        if (pick === -1 || list[i].items.length < list[pick].items.length) pick = i;
      }
    }
    if (pick === -1) break;
    const left = pick > 0 ? list[pick - 1] : null;
    const right = pick + 1 < list.length ? list[pick + 1] : null;
    const leftSize = left ? left.items.length + list[pick].items.length : Infinity;
    const rightSize = right ? right.items.length + list[pick].items.length : Infinity;
    const pickLeft = left !== null && (right === null || leftSize <= rightSize);
    const mergedSize = pickLeft ? leftSize : rightSize;
    if (list.length === 2 && !allowSingleOverMax && mergedSize > CHAT_CHUNK_MERGE_CEIL) break;
    if (pickLeft) {
      list.splice(pick - 1, 2, combine(list[pick - 1], list[pick]));
    } else {
      list.splice(pick, 2, combine(list[pick], list[pick + 1]));
    }
  }
  return list;
}

function chunkSingleDay<T extends ChatGroupItem>(
  dayKey: string,
  dayLabel: string,
  items: T[],
): ChatGroup<T>[] {
  if (items.length <= CHAT_CHUNK_MAX) {
    return [{ key: dayKey, label: dayLabel, items, kind: "time" }];
  }
  const raw = splitDaySlots(items, 0);
  const merged = mergeSmallChunks(
    raw,
    (newer, older) => ({
      startMin: Math.min(newer.startMin, older.startMin),
      endMin: Math.max(newer.endMin, older.endMin),
      items: [...newer.items, ...older.items],
    }),
    false,
  );
  if (merged.length === 1) {
    return [{ key: dayKey, label: dayLabel, items, kind: "time" }];
  }
  return merged.map((slot) => {
    const fullDay = slot.startMin === 0 && slot.endMin === 1440;
    const range = `${fmtClock(slot.startMin)}–${fmtClock(slot.endMin)}`;
    return {
      key: `${dayKey}:${slot.startMin}-${slot.endMin}`,
      label: fullDay ? dayLabel : `${dayLabel} · ${range}`,
      items: slot.items,
      kind: "time",
    };
  });
}

function chunkPrevious7Days<T extends ChatGroupItem>(
  items: T[],
  labels: ChatGroupLabels,
  fmt: ChatGroupFormatters,
): ChatGroup<T>[] {
  if (items.length <= CHAT_CHUNK_MAX) {
    return [{ key: "prev7", label: labels.prev7Days, items, kind: "time" }];
  }
  // Group by local calendar day (newest first).
  const byDay: DayRun<T>[] = [];
  for (const item of items) {
    const d = new Date(item.updated);
    const key = startOfLocalDay(d);
    const prev = byDay[byDay.length - 1];
    if (prev && startOfLocalDay(prev.startDay) === key) {
      prev.items.push(item);
    } else {
      byDay.push({ startDay: d, endDay: d, items: [item] });
    }
  }
  const out: ChatGroup<T>[] = [];
  let quietRun: DayRun<T>[] = [];
  const flushQuiet = () => {
    if (!quietRun.length) return;
    const merged = mergeSmallChunks(
      quietRun,
      (newer, older) => ({
        startDay: older.startDay,
        endDay: newer.endDay,
        items: [...newer.items, ...older.items],
      }),
      true,
    );
    for (const run of merged) {
      const sameDay = startOfLocalDay(run.startDay) === startOfLocalDay(run.endDay);
      const label = sameDay ? fmt.weekday(run.endDay) : `${fmt.weekday(run.startDay)}–${fmt.weekday(run.endDay)}`;
      out.push({
        key: `prev7:${startOfLocalDay(run.startDay)}-${startOfLocalDay(run.endDay)}`,
        label,
        items: run.items,
        kind: "time",
      });
    }
    quietRun = [];
  };
  for (const day of byDay) {
    if (day.items.length > CHAT_CHUNK_MAX) {
      flushQuiet();
      const dayKey = `prev7:${startOfLocalDay(day.endDay)}`;
      out.push(...chunkSingleDay(dayKey, fmt.weekday(day.endDay), day.items));
    } else {
      quietRun.push(day);
    }
  }
  flushQuiet();
  return out;
}

function chunkMonth<T extends ChatGroupItem>(
  monthDate: Date,
  items: T[],
  now: Date,
  fmt: ChatGroupFormatters,
): ChatGroup<T>[] {
  const includeYear = monthDate.getFullYear() !== now.getFullYear();
  const monthKey = `older:${monthDate.getFullYear()}-${monthDate.getMonth()}`;
  const monthLabel = fmt.month(monthDate, includeYear);
  if (items.length <= CHAT_CHUNK_MAX) {
    return [{ key: monthKey, label: monthLabel, items, kind: "time" }];
  }
  // Subdivide into 7-day spans inside the month (days 22-31, 15-21, 8-14, 1-7), then by day if still > MAX.
  const byWeek = new Map<number, T[]>();
  for (const item of items) {
    const d = new Date(item.updated);
    const week = Math.min(3, Math.floor((d.getDate() - 1) / 7));
    const bucket = byWeek.get(week);
    if (bucket) bucket.push(item);
    else byWeek.set(week, [item]);
  }
  const weeks = [...byWeek.entries()].sort((a, b) => b[0] - a[0]);
  const runs: DayRun<T>[] = [];
  for (const [, weekItems] of weeks) {
    if (weekItems.length > CHAT_CHUNK_MAX) {
      const byDay = new Map<number, T[]>();
      for (const item of weekItems) {
        const d = new Date(item.updated);
        const day = startOfLocalDay(d);
        const bucket = byDay.get(day);
        if (bucket) bucket.push(item);
        else byDay.set(day, [item]);
      }
      for (const [, dayItems] of [...byDay.entries()].sort((a, b) => b[0] - a[0])) {
        const d = new Date(dayItems[0].updated);
        runs.push({ startDay: d, endDay: d, items: dayItems });
      }
    } else {
      const newest = new Date(weekItems[0].updated);
      const oldest = new Date(weekItems[weekItems.length - 1].updated);
      runs.push({ startDay: oldest, endDay: newest, items: weekItems });
    }
  }
  const merged = mergeSmallChunks(
    runs,
    (newer, older) => ({
      startDay: older.startDay,
      endDay: newer.endDay,
      items: [...newer.items, ...older.items],
    }),
    false,
  );
  if (merged.length === 1) {
    return [{ key: monthKey, label: monthLabel, items, kind: "time" }];
  }
  return merged.map((run) => {
    const sameDay = startOfLocalDay(run.startDay) === startOfLocalDay(run.endDay);
    const label = sameDay ? fmt.monthDay(run.endDay) : `${fmt.monthDay(run.startDay)}–${fmt.monthDay(run.endDay)}`;
    return {
      key: `${monthKey}:${startOfLocalDay(run.startDay)}-${startOfLocalDay(run.endDay)}`,
      label,
      items: run.items,
      kind: "time",
    };
  });
}

function chunkOlder<T extends ChatGroupItem>(
  items: T[],
  now: Date,
  labels: ChatGroupLabels,
  fmt: ChatGroupFormatters,
): ChatGroup<T>[] {
  if (items.length <= CHAT_CHUNK_MAX) {
    return [{ key: "older", label: labels.older, items, kind: "time" }];
  }
  const byMonth: MonthRun<T>[] = [];
  for (const item of items) {
    const d = new Date(item.updated);
    const key = d.getFullYear() * 12 + d.getMonth();
    const prev = byMonth[byMonth.length - 1];
    if (prev && prev.endMonth.getFullYear() * 12 + prev.endMonth.getMonth() === key) {
      prev.items.push(item);
    } else {
      byMonth.push({ startMonth: d, endMonth: d, items: [item] });
    }
  }
  const out: ChatGroup<T>[] = [];
  let quietMonths: MonthRun<T>[] = [];
  const flushQuiet = () => {
    if (!quietMonths.length) return;
    const merged = mergeSmallChunks(
      quietMonths,
      (newer, older) => ({
        startMonth: older.startMonth,
        endMonth: newer.endMonth,
        items: [...newer.items, ...older.items],
      }),
      true,
    );
    for (const run of merged) {
      const sameMonth =
        run.startMonth.getFullYear() === run.endMonth.getFullYear() &&
        run.startMonth.getMonth() === run.endMonth.getMonth();
      const startYear = run.startMonth.getFullYear() !== now.getFullYear();
      const endYear = run.endMonth.getFullYear() !== now.getFullYear();
      const label = sameMonth
        ? fmt.month(run.endMonth, endYear)
        : `${fmt.month(run.startMonth, startYear && run.startMonth.getFullYear() !== run.endMonth.getFullYear())}–${fmt.month(run.endMonth, endYear)}`;
      out.push({
        key: `older:${run.startMonth.getFullYear()}-${run.startMonth.getMonth()}:${run.endMonth.getFullYear()}-${run.endMonth.getMonth()}`,
        label,
        items: run.items,
        kind: "time",
      });
    }
    quietMonths = [];
  };
  for (const month of byMonth) {
    if (month.items.length > CHAT_CHUNK_MAX) {
      flushQuiet();
      out.push(...chunkMonth(month.endMonth, month.items, now, fmt));
    } else {
      quietMonths.push(month);
    }
  }
  flushQuiet();
  return out;
}

/**
 * Builds drawer chat groups:
 * 1. `Active` (chats currently streaming/running or open in Etudex tabs; running chats first)
 * 2. `Pinned` (pinned chats not already in Active)
 * 3. Adaptive time chunks (Today, Yesterday, Previous 7 days, Older) dynamically subdivided when a window grows
 *    past CHAT_CHUNK_MAX (12) and merged when neighbors fall below CHAT_CHUNK_MIN (4).
 */
export function buildDrawerChatGroups<T extends ChatGroupItem>(opts: {
  items: T[];
  now: Date;
  activeIds: ReadonlySet<string>;
  runningIds: ReadonlySet<string>;
  isPinned(item: T): boolean;
  visibleLimit: number;
  labels: ChatGroupLabels;
  fmt: ChatGroupFormatters;
}): { groups: ChatGroup<T>[]; remaining: number } {
  const { items, now, activeIds, runningIds, isPinned, visibleLimit, labels, fmt } = opts;
  const activeRunning: T[] = [];
  const activeOpen: T[] = [];
  const pinned: T[] = [];
  const rest: T[] = [];

  for (const item of items) {
    if (runningIds.has(item.id)) activeRunning.push(item);
    else if (activeIds.has(item.id)) activeOpen.push(item);
    else if (isPinned(item)) pinned.push(item);
    else rest.push(item);
  }
  const active = [...activeRunning, ...activeOpen];
  const ordered = [...active, ...pinned, ...rest];
  const windowed = ordered.length > visibleLimit ? ordered.slice(0, visibleLimit) : ordered;
  const remaining = Math.max(0, ordered.length - windowed.length);

  const out: ChatGroup<T>[] = [];
  const winActive = windowed.filter((c) => runningIds.has(c.id) || activeIds.has(c.id));
  const winPinned = windowed.filter((c) => !runningIds.has(c.id) && !activeIds.has(c.id) && isPinned(c));
  const winRest = windowed.filter((c) => !runningIds.has(c.id) && !activeIds.has(c.id) && !isPinned(c));

  if (winActive.length) out.push({ key: "active", label: labels.active, items: winActive, kind: "active" });
  if (winPinned.length) out.push({ key: "pinned", label: labels.pinned, items: winPinned, kind: "pinned" });

  const today: T[] = [];
  const yesterday: T[] = [];
  const prev7: T[] = [];
  const older: T[] = [];
  for (const item of winRest) {
    const days = dayDiff(now, new Date(item.updated));
    if (days <= 0) today.push(item);
    else if (days === 1) yesterday.push(item);
    else if (days < 7) prev7.push(item);
    else older.push(item);
  }

  if (today.length) out.push(...chunkSingleDay("today", labels.today, today));
  if (yesterday.length) out.push(...chunkSingleDay("yesterday", labels.yesterday, yesterday));
  if (prev7.length) out.push(...chunkPrevious7Days(prev7, labels, fmt));
  if (older.length) out.push(...chunkOlder(older, now, labels, fmt));

  return { groups: out, remaining };
}
