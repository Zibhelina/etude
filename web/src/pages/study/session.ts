export type Phase = "loading" | "answer" | "grading" | "result" | "done";

export const formatTimer = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

export const clip = (v: unknown, n: number) => {
  const s = typeof v === "string" ? v : JSON.stringify(v ?? null);
  return s.length > n ? s.slice(0, n) + "…" : s;
};

export function warmupLimit(limit: number, reviewedIds: ReadonlySet<number>) {
  return Math.max(0, limit - reviewedIds.size);
}

/** One saved review of this sitting. Rating 0 is a drill run, which has no right or wrong. */
export interface SessionReview { cardId: number; rating: number; ms: number }

export interface SessionTotals { reviews: number; correct: number | null; seconds: number }

export function sessionTotals(log: readonly SessionReview[]): SessionTotals | null {
  if (!log.length) return null;
  const rated = log.filter((r) => r.rating > 0);
  return {
    reviews: log.length,
    correct: rated.length ? rated.filter((r) => r.rating > 1).length / rated.length : null,
    seconds: Math.round(log.reduce((sum, r) => sum + r.ms, 0) / 1000),
  };
}
