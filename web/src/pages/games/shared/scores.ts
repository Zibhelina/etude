// Unified local score, daily streak, and discovery store for Etude Educational Games.
// Persists strictly under `"etude.games.scores.v1"` without touching Sinuca's legacy stats key.

import { getPreviousDateIso, parseDateIso, resolveDateIso, toLocalDateIso } from "./daily.ts";

export const GAMES_SCORES_STORAGE_KEY = "etude.games.scores.v1";
export const GAMES_SCORES_EVENT = "etude:games-scores";
const MAX_DAILY_HISTORY_ENTRIES = 60;

export type GameRunMode = "daily" | "endless" | "stage";
export interface DailyRunEntry { score: number; grade: string; moves?: number; durationMs?: number; completedAt?: number; }
export interface GameProgressRecord {
  bestScore: number; bestStreak: number; runsPlayed: number;
  dailyStreak: number; maxDailyStreak: number; lastDailyDate: string | null;
  dailyHistory: Record<string, DailyRunEntry>;
  meta?: Record<string, unknown>;
}
export interface RecordGameRunInput {
  score: number; streak?: number; mode: GameRunMode; grade?: string;
  moves?: number; durationMs?: number; dateIso?: string; metaPatch?: Record<string, unknown>;
}
type ProgressStore = Record<string, GameProgressRecord>;

const emptyRecord = (): GameProgressRecord => ({
  bestScore: 0, bestStreak: 0, runsPlayed: 0, dailyStreak: 0, maxDailyStreak: 0, lastDailyDate: null, dailyHistory: {},
});
const finiteNonNeg = (v: unknown, integer = false): number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? (integer ? Math.floor(v) : v) : 0;
const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const optInt = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : undefined;

function sanitizeDailyEntry(raw: unknown): DailyRunEntry | null {
  if (!isPlainObject(raw)) return null;
  const entry: DailyRunEntry = {
    score: finiteNonNeg(raw.score),
    grade: typeof raw.grade === "string" && raw.grade.length <= 16 ? raw.grade : "",
  };
  const moves = optInt(raw.moves);
  const durationMs = optInt(raw.durationMs);
  const completedAt = optInt(raw.completedAt);
  if (moves !== undefined) entry.moves = moves;
  if (durationMs !== undefined) entry.durationMs = durationMs;
  if (completedAt !== undefined && completedAt > 0) entry.completedAt = completedAt;
  return entry;
}

function pruneDailyHistory(history: Record<string, DailyRunEntry>): Record<string, DailyRunEntry> {
  const keys = Object.keys(history).filter((k) => parseDateIso(k) !== null).sort();
  const kept = keys.length > MAX_DAILY_HISTORY_ENTRIES ? keys.slice(keys.length - MAX_DAILY_HISTORY_ENTRIES) : keys;
  const out: Record<string, DailyRunEntry> = {};
  for (const k of kept) out[k] = history[k];
  return out;
}

function sanitizeRecord(raw: unknown): GameProgressRecord {
  if (!isPlainObject(raw)) return emptyRecord();
  const history: Record<string, DailyRunEntry> = {};
  if (isPlainObject(raw.dailyHistory)) {
    for (const [dateKey, entryRaw] of Object.entries(raw.dailyHistory)) {
      if (!parseDateIso(dateKey)) continue;
      const clean = sanitizeDailyEntry(entryRaw);
      if (clean) history[dateKey] = clean;
    }
  }
  const lastDate = typeof raw.lastDailyDate === "string" && parseDateIso(raw.lastDailyDate) ? raw.lastDailyDate : null;
  const rec: GameProgressRecord = {
    bestScore: finiteNonNeg(raw.bestScore),
    bestStreak: finiteNonNeg(raw.bestStreak, true),
    runsPlayed: finiteNonNeg(raw.runsPlayed, true),
    dailyStreak: finiteNonNeg(raw.dailyStreak, true),
    maxDailyStreak: finiteNonNeg(raw.maxDailyStreak, true),
    lastDailyDate: lastDate,
    dailyHistory: pruneDailyHistory(history),
  };
  if (isPlainObject(raw.meta)) rec.meta = { ...raw.meta };
  return rec;
}

function readStore(): ProgressStore {
  try {
    const raw = globalThis.localStorage?.getItem(GAMES_SCORES_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return {};
    const store: ProgressStore = {};
    for (const [slug, rec] of Object.entries(parsed)) {
      if (slug.length > 0 && slug.length <= 64) store[slug] = sanitizeRecord(rec);
    }
    return store;
  } catch {
    return {};
  }
}

function writeStore(store: ProgressStore): void {
  try { globalThis.localStorage?.setItem(GAMES_SCORES_STORAGE_KEY, JSON.stringify(store)); } catch { /* private mode */ }
}

function emitScoreUpdate(slug: string, record: GameProgressRecord): void {
  try {
    if (typeof window !== "undefined" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent(GAMES_SCORES_EVENT, { detail: { slug, record } }));
    }
  } catch { /* non-DOM */ }
}

export function loadGameProgress(slug: string): GameProgressRecord {
  const key = slug.trim().toLowerCase();
  return key ? (readStore()[key] ?? emptyRecord()) : emptyRecord();
}

export function loadAllGameProgress(): Record<string, GameProgressRecord> {
  return readStore();
}

export function recordGameRun(slug: string, result: RecordGameRunInput): GameProgressRecord {
  const key = slug.trim().toLowerCase();
  if (!key) return emptyRecord();
  const store = readStore();
  const prev = store[key] ?? emptyRecord();
  const score = finiteNonNeg(result.score);
  const streak = finiteNonNeg(result.streak ?? 0, true);
  let { dailyStreak, maxDailyStreak, lastDailyDate } = prev;
  const dailyHistory: Record<string, DailyRunEntry> = { ...prev.dailyHistory };

  if (result.mode === "daily") {
    const dateIso = result.dateIso ? resolveDateIso(result.dateIso) : toLocalDateIso();
    if (lastDailyDate === dateIso) {
      dailyStreak = Math.max(1, dailyStreak);
    } else if (lastDailyDate === getPreviousDateIso(dateIso)) {
      dailyStreak += 1;
      lastDailyDate = dateIso;
    } else if (!lastDailyDate || dateIso > lastDailyDate) {
      dailyStreak = 1;
      lastDailyDate = dateIso;
    }
    maxDailyStreak = Math.max(maxDailyStreak, dailyStreak);

    const existing = dailyHistory[dateIso];
    if (!existing || score >= existing.score) {
      const entry: DailyRunEntry = {
        score,
        grade: typeof result.grade === "string" ? result.grade.slice(0, 16) : "",
        completedAt: Date.now(),
      };
      const moves = optInt(result.moves);
      const durationMs = optInt(result.durationMs);
      if (moves !== undefined) entry.moves = moves;
      if (durationMs !== undefined) entry.durationMs = durationMs;
      dailyHistory[dateIso] = entry;
    }
  }

  const next: GameProgressRecord = {
    bestScore: Math.max(prev.bestScore, score),
    bestStreak: Math.max(prev.bestStreak, streak),
    runsPlayed: prev.runsPlayed + 1,
    dailyStreak,
    maxDailyStreak,
    lastDailyDate,
    dailyHistory: pruneDailyHistory(dailyHistory),
  };
  if (prev.meta || result.metaPatch) next.meta = { ...(prev.meta ?? {}), ...(result.metaPatch ?? {}) };

  store[key] = next;
  writeStore(store);
  emitScoreUpdate(key, next);
  return next;
}

export function getTodayResult(slug: string, date?: Date | string): DailyRunEntry | null {
  return loadGameProgress(slug).dailyHistory[resolveDateIso(date)] ?? null;
}

export function hasCompletedToday(slug: string, date?: Date | string): boolean {
  return getTodayResult(slug, date) !== null;
}
