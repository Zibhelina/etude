// Readwise-style dwell tracker: records a genuine visit only after >= 10s of continuous active visibility
// or an explicit mutation (edit, card rating, sent chat message). Accidental < 10s clicks never pollute Home.
import { useEffect } from "react";
import { homeApi, type HomeVisitKind } from "./home";

export const MIN_DWELL_MS = 10_000;

/** Immediately records a mutation visit (e.g., card rated, note edited, chat message sent). */
export function recordHomeMutation(kind: HomeVisitKind, id: string): void {
  const cleanId = id.trim();
  if (!cleanId) return;
  void homeApi.visit({ kind, id: cleanId, dwellMs: MIN_DWELL_MS, mutated: true }).catch(() => {});
}

/**
 * Tracks active dwell time on `(kind, id)` while the tab is visible.
 * Fires a single `POST /api/home/visit` once continuous active dwell reaches `MIN_DWELL_MS` (10s).
 */
export function useHomeDwell(kind: HomeVisitKind | null, id: string | null): void {
  useEffect(() => {
    const cleanId = id?.trim() ?? "";
    if (!kind || !cleanId) return;

    let activeMs = 0;
    let startedAt: number | null = document.visibilityState === "visible" ? Date.now() : null;
    let timer: number | null = null;
    let sent = false;

    const clear = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
    };

    const schedule = () => {
      clear();
      if (sent || startedAt === null) return;
      const remaining = Math.max(0, MIN_DWELL_MS - activeMs);
      timer = window.setTimeout(() => {
        timer = null;
        if (sent || document.visibilityState !== "visible") return;
        const total = activeMs + (startedAt !== null ? Date.now() - startedAt : 0);
        if (total >= MIN_DWELL_MS) {
          sent = true;
          void homeApi.visit({ kind, id: cleanId, dwellMs: Math.round(total) }).catch(() => {});
        }
      }, remaining);
    };

    const onVisibility = () => {
      if (sent) return;
      if (document.visibilityState === "visible") {
        startedAt = Date.now();
        schedule();
      } else {
        if (startedAt !== null) {
          activeMs += Math.max(0, Date.now() - startedAt);
          startedAt = null;
        }
        clear();
      }
    };

    schedule();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clear();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [kind, id]);
}
