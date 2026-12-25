// Deterministic daily-challenge seeding & zero-allocation PRNG for Etude Educational Games.
// Anchored to local calendar dates (`YYYY-MM-DD`, zero locale-dependent date formatting) so every
// player worldwide on the same local day receives the exact same puzzle or run sequence.

export type Rng = () => number;

export interface ParsedDateIso {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

export interface DailyChallengeInfo {
  readonly slug: string;
  readonly dateIso: string;
  readonly dayNumber: number;
  readonly seed: number;
}

/** Studio launch epoch (`dayNumber = 1` on `2026-12-25`). */
export const DAILY_EPOCH_ISO = "2026-12-25";

const MS_PER_DAY = 86_400_000;
const EPOCH_UTC_MS = Date.UTC(2026, 11, 25);
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Formats a Date into a local-calendar `YYYY-MM-DD` string without invoking `toLocale*`. */
export function toLocalDateIso(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  return `${year}-${month}-${day}`;
}

/** Parses a strict `YYYY-MM-DD` calendar string into validated numeric components. */
export function parseDateIso(dateIso: string): ParsedDateIso | null {
  const match = ISO_DATE_RE.exec(dateIso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

/** Normalizes a `Date`, valid `YYYY-MM-DD` string, or omitted date into `YYYY-MM-DD`. */
export function resolveDateIso(date?: Date | string): string {
  if (typeof date === "string") {
    const parsed = parseDateIso(date);
    if (parsed) {
      return `${parsed.year}-${pad2(parsed.month)}-${pad2(parsed.day)}`;
    }
  }
  if (date instanceof Date && Number.isFinite(date.getTime())) {
    return toLocalDateIso(date);
  }
  return toLocalDateIso(new Date());
}

/** Returns the previous calendar date (`YYYY-MM-DD`) using UTC arithmetic so DST never skips days. */
export function getPreviousDateIso(dateIso: string): string {
  const parsed = parseDateIso(dateIso);
  if (!parsed) return toLocalDateIso(new Date(Date.now() - MS_PER_DAY));
  const prev = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day) - MS_PER_DAY);
  return `${prev.getUTCFullYear()}-${pad2(prev.getUTCMonth() + 1)}-${pad2(prev.getUTCDate())}`;
}

/** Computes the 1-indexed studio day number relative to `2026-12-25` (`dayNumber = 1`). */
export function dayNumberForDate(date?: Date | string): number {
  const dateIso = resolveDateIso(date);
  const parsed = parseDateIso(dateIso);
  if (!parsed) return 1;
  const utcMs = Date.UTC(parsed.year, parsed.month - 1, parsed.day);
  const diffDays = Math.round((utcMs - EPOCH_UTC_MS) / MS_PER_DAY);
  return Math.max(1, diffDays + 1);
}

/** 32-bit FNV-1a hash followed by Murmur3 `fmix32` finalizer for uniform avalanche distribution. */
export function hashSeed(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Fast deterministic 32-bit Mulberry32 PRNG returning floats uniformly in `[0, 1)`. */
export function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Returns an integer in the inclusive range `[min, max]`. */
export function seededInt(rng: Rng, min: number, max: number): number {
  const lo = Math.floor(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  return lo + Math.floor(rng() * (hi - lo + 1));
}

/** Returns a floating-point value in `[min, max)`. */
export function seededFloat(rng: Rng, min = 0, max = 1): number {
  return min + rng() * (max - min);
}

/** Picks one deterministic element from a non-empty readonly array. */
export function seededPick<T>(rng: Rng, items: readonly T[]): T {
  if (items.length === 0) {
    throw new Error("seededPick requires a non-empty array");
  }
  return items[Math.floor(rng() * items.length)];
}

/** Returns a deterministically shuffled copy of `items` via Fisher-Yates without mutating input. */
export function seededShuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/** Computes the deterministic 32-bit daily seed for a game slug and calendar date. */
export function getDailySeed(slug: string, date?: Date | string): number {
  const dateIso = resolveDateIso(date);
  return hashSeed(`etude-daily-v1:${slug.trim().toLowerCase()}:${dateIso}`);
}

/** Creates a fresh deterministic PRNG seeded for a game's daily challenge. */
export function createDailyRng(slug: string, date?: Date | string): Rng {
  return mulberry32(getDailySeed(slug, date));
}

/** Returns normalized daily challenge metadata (`slug`, `dateIso`, `dayNumber`, `seed`). */
export function getDailyChallengeInfo(slug: string, date?: Date | string): DailyChallengeInfo {
  const normalizedSlug = slug.trim().toLowerCase();
  const dateIso = resolveDateIso(date);
  return {
    slug: normalizedSlug,
    dateIso,
    dayNumber: dayNumberForDate(dateIso),
    seed: hashSeed(`etude-daily-v1:${normalizedSlug}:${dateIso}`),
  };
}

/** Generates a fresh non-deterministic 32-bit seed for Endless or practice runs. */
export function createRandomSeed(): number {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return buf[0] >>> 0;
    }
  } catch {
    /* fallback below */
  }
  const perf = typeof performance !== "undefined" ? performance.now() : 0;
  return hashSeed(`rand:${Date.now()}:${perf}:${Math.random()}`);
}
