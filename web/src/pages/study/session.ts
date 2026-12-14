export type Phase = "loading" | "answer" | "grading" | "result" | "done";

export const formatTimer = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

export const clip = (v: unknown, n: number) => {
  const s = typeof v === "string" ? v : JSON.stringify(v ?? null);
  return s.length > n ? s.slice(0, n) + "…" : s;
};

export function warmupLimit(limit: number, reviewedIds: ReadonlySet<number>) {
  return Math.max(0, limit - reviewedIds.size);
}
