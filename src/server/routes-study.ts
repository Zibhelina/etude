// Study, watch, reschedule, optimize, stats, agenda, and activity routes.
import type { Hono } from "hono";
import { EtudeError, type Etude, type StudyScope } from "../core/engine.ts";
import type { Rating } from "../core/model.ts";
import { agentFor } from "../core/agent.ts";
import { activityFor } from "../core/activity.ts";
import { buildHomeSummary, collectionActivity, libraryDueBadge, recordHomeVisit, spreadBacklog, undoSpreadBacklog } from "../core/home.ts";
import { body, integerField, optionalFlag, positiveId } from "./http.ts";
import { scopeOf } from "./route-ctx.ts";

/** POST is for bounded batches. A missing list must never silently select the whole collection. */
function batchScope(b: StudyScope & { q?: string; mode?: string; exclude?: number }): StudyScope {
  if (b.allowedCardIds === undefined) throw new EtudeError("allowedCardIds is required");
  for (const key of ["deck", "q", "query"] as const) {
    if (b[key] !== undefined && typeof b[key] !== "string") throw new EtudeError(`${key} must be a string`);
  }
  for (const key of ["ahead", "warmup", "noNew"] as const) {
    if (b[key] !== undefined && typeof b[key] !== "boolean") throw new EtudeError(`${key} must be a boolean`);
  }
  if (b.placement !== undefined && typeof b.placement !== "string" && typeof b.placement !== "boolean") throw new EtudeError("invalid placement");
  if (b.limit !== undefined && (!Number.isFinite(b.limit) || b.limit < 0)) throw new EtudeError("invalid limit");
  if (b.exclude !== undefined && (!Number.isSafeInteger(b.exclude) || b.exclude <= 0)) throw new EtudeError("invalid exclude");
  return { ...b, query: b.q ?? b.query, warmup: b.warmup || b.mode === "warmup" };
}

export function studyRoutes(app: Hono, etude: Etude) {
  // --------------------------------------------------------------- home
  app.get("/api/home", (c) => c.json(buildHomeSummary(etude), 200, { "Cache-Control": "no-store" }));
  app.get("/api/collection/activity", (c) => c.json(collectionActivity(etude.db), 200, { "Cache-Control": "no-store" }));
  app.get("/api/study/due-badge", (c) => c.json(libraryDueBadge(etude), 200, { "Cache-Control": "no-store" }));
  app.post("/api/home/visit", async (c) => {
    const b = await body(c);
    return c.json(
      recordHomeVisit(etude, {
        kind: String(b.kind ?? ""),
        id: String(b.id ?? ""),
        dwellMs: typeof b.dwellMs === "number" ? b.dwellMs : Number(b.dwellMs ?? 0),
        mutated: !!b.mutated,
      }),
    );
  });
  app.post("/api/home/spread-backlog", async (c) => {
    const b = await body(c);
    const days = b.days !== undefined ? Number(b.days) : 7;
    return c.json(spreadBacklog(etude, { days }));
  });
  app.post("/api/home/spread-backlog/undo", async (c) => {
    const b = await body(c);
    return c.json(
      undoSpreadBacklog(etude, {
        token: typeof b.token === "string" ? b.token : undefined,
        previous: Array.isArray(b.previous) ? b.previous : undefined,
      }),
    );
  });

  // --------------------------------------------------------------- study
  app.get("/api/decks/:name/home", (c) => {
    let name: string;
    try {
      name = decodeURIComponent(new URL(c.req.url).pathname.split("/").at(-2)!);
    } catch {
      throw new EtudeError("invalid deck name encoding", 400);
    }
    return c.json(etude.deckHome(name), 200, { "Cache-Control": "no-store" });
  });
  app.post("/api/study/counts", async (c) => c.json(etude.counts(batchScope(await body(c)))));
  app.post("/api/study/next", async (c) => {
    const b = await body<StudyScope & { exclude?: number }>(c);
    return c.json(etude.next(batchScope(b), { exclude: b.exclude }));
  });
  app.get("/api/study/counts", (c) => c.json(etude.counts(scopeOf(c))));
  app.get("/api/study/next", (c) => c.json(etude.next(scopeOf(c), { exclude: c.req.query("exclude") ? Number(c.req.query("exclude")) : undefined })));
  app.get("/api/study/card/:cardId", (c) => c.json(etude.present(Number(c.req.param("cardId")), c.req.query("seed") ? integerField(c.req.query("seed"), "seed") : undefined)));
  app.post("/api/study/submit", async (c) => {
    const b = await body(c);
    return c.json(await etude.submit(positiveId(b.cardId, "cardId"), integerField(b.seed, "seed"), b.answer ?? null, { noAi: !!b.noAi, practice: !!b.practice, asOf: typeof b.asOf === "string" ? b.asOf : undefined, placement: typeof b.placement === "string" ? b.placement : !!b.placement }));
  });
  app.post("/api/study/record", async (c) => {
    const b = await body(c);
    const cardId = positiveId(b.cardId, "cardId");
    const seed = integerField(b.seed, "seed");
    const durationMs = typeof b.durationMs === "number" && Number.isFinite(b.durationMs) ? Math.max(0, Math.round(b.durationMs)) : undefined;
    return c.json(await etude.recordRun(cardId, seed, b.answer ?? null, { durationMs, noAi: !!b.noAi, practice: !!b.practice, asOf: typeof b.asOf === "string" ? b.asOf : undefined }));
  });
  app.post("/api/study/feedback", async (c) => {
    const b = await body(c);
    return c.json(await etude.feedback(positiveId(b.attemptId, "attemptId"), { noAi: !!b.noAi }));
  });
  app.post("/api/study/rate", async (c) => {
    const b = await body<Record<string, unknown> & { durationMs?: number }>(c);
    return c.json(etude.rate(positiveId(b.cardId, "cardId"), Number(b.rating ?? 0) as Rating | 0, { attemptId: b.attemptId ? positiveId(b.attemptId, "attemptId") : undefined, durationMs: b.durationMs, practice: !!b.practice }));
  });
  app.post("/api/study/undo", async (c) => {
    const b = await body<{ expectedReviewId?: number; deck?: string }>(c);
    if (b.expectedReviewId !== undefined && (!Number.isSafeInteger(b.expectedReviewId) || b.expectedReviewId <= 0)) {
      throw new EtudeError("expectedReviewId must be a positive integer");
    }
    if (b.deck !== undefined && typeof b.deck !== "string") throw new EtudeError("deck must be a string");
    const deck = b.deck?.trim();
    if (!deck) return c.json(etude.undo(b.expectedReviewId));
    return c.json(etude.db.tx(() => {
      const synced = !!etude.db.get("SELECT 1 FROM sqlite_master WHERE name='sync_control'");
      const latest = synced
        ? etude.db.get<{ id: number; deck: string }>(
            "SELECT r.id, d.name AS deck FROM reviews r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE NOT EXISTS (SELECT 1 FROM sync_registers g WHERE g.tbl='reviews' AND g.key=r.sync_id AND g.field='/card_id' AND json_extract(g.stamp,'$[2]')<>(SELECT device FROM sync_control WHERE id=1)) ORDER BY r.id DESC LIMIT 1",
          )
        : etude.db.get<{ id: number; deck: string }>(
            "SELECT r.id, d.name AS deck FROM reviews r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id ORDER BY r.id DESC LIMIT 1",
          );
      if (b.expectedReviewId !== undefined && latest?.id !== b.expectedReviewId) throw new EtudeError("The latest review has changed", 409);
      if (!latest) return null;
      const scope = deck.toLowerCase();
      const cardDeck = latest.deck.toLowerCase();
      if (cardDeck !== scope && !cardDeck.startsWith(scope + "::")) return null;
      return etude.undo(latest.id);
    }));
  });

  // ------------------------------------------- watch, reschedule, weights
  app.get("/api/watch/list", (c) => c.json({ cards: etude.watchList(scopeOf(c)) }));
  app.get("/api/watch/card/:cardId", (c) => c.json(etude.watchCard(Number(c.req.param("cardId")), c.req.query("seed") ? integerField(c.req.query("seed"), "seed") : undefined)));
  app.post("/api/watch/grade", async (c) => {
    const b = await body(c);
    return c.json(await etude.watchGrade(positiveId(b.cardId, "cardId"), integerField(b.seed, "seed"), b.answer, { ai: !!b.ai && !b.noAi }));
  });
  app.post("/api/reschedule", async (c) => c.json(etude.reschedule(await body(c))));
  app.post("/api/optimize", async (c) => {
    const b = await body(c);
    const target = b.preset ? { preset: String(b.preset) } : { deck: String(b.deck ?? "") };
    return c.json(await etude.optimizeWeights(target, { apply: optionalFlag(b.apply, "apply"), reschedule: optionalFlag(b.reschedule, "reschedule") }));
  });

  // ------------------------------------------------------- stats, agenda
  // Keep just the last snapshot for quick return visits. Searches can contain
  // relative dates, so don't cache them. Never straddle a study-day boundary.
  let lastStats: { key: string; at: number; value: ReturnType<Etude["stats"]> } | undefined;
  app.get("/api/stats", (c) => {
    const scope = scopeOf(c);
    const days = Number(c.req.query("days") ?? 30) || 30;
    const at = Date.now();
    const key = JSON.stringify([scope, days, etude.db.changeStamp(), etude.dayStart().getTime()]);
    if (!scope.query && lastStats?.key === key && at >= lastStats.at && at - lastStats.at < 5000) return c.json(lastStats.value);
    const value = etude.withDeckRead(() => etude.stats(scope, days));
    if (!scope.query) lastStats = { key, at, value };
    return c.json(value);
  });
  app.get("/api/stats/library", (c) => c.json(etude.libraryStats(scopeOf(c), Number(c.req.query("days") ?? 14) || 14)));
  app.get("/api/stats/skills", (c) => c.json(etude.learnerSummary(c.req.query("deck") ?? "")));
  app.get("/api/stats/concepts", (c) => c.json(etude.conceptMap(c.req.query("deck") ?? "")));
  app.get("/api/agenda", (c) => c.json(etude.agenda({ past: c.req.query("past") === "1" })));
  app.get("/api/agenda.ics", (c) => {
    const kind = c.req.query("kind") || undefined;
    if (kind !== undefined && kind !== "exam" && kind !== "task") throw new EtudeError("kind must be exam or task");
    return c.body(etude.agendaIcs({ past: c.req.query("past") === "1", kind }), 200, { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="etude-agenda.ics"' });
  });

  // ------------------------------------------------------------ activity
  // Your own activity, for Stats (Settings → Privacy → Activity; src/core/activity.ts): off unless turned on, kept in
  // this collection on this device, never synced or sent. Recording is refused while it's off.
  const chatTitle = () => {
    let map: Map<string, string> | null = null;
    return (id: string) => {
      map ??= new Map(agentFor(etude).listConversations().map((x) => [x.id, x.title ?? ""]));
      return map.has(id) ? map.get(id)! : null;
    };
  };
  app.get("/api/activity", (c) => c.json(activityFor(etude).status(), 200, { "Cache-Control": "no-store" }));
  app.patch("/api/activity", async (c) => c.json(activityFor(etude).setPrefs(await body(c))));
  app.post("/api/activity", async (c) => c.json(activityFor(etude).record(await body(c))));
  app.delete("/api/activity", (c) => c.json(activityFor(etude).clear()));
  app.get("/api/activity/summary", (c) => c.json(activityFor(etude).summary(Number(c.req.query("days") ?? 30) || 30, { chatTitle: chatTitle() }), 200, { "Cache-Control": "no-store" }));
}
