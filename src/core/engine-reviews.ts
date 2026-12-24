import { EtudeError } from "./errors.ts";
import type { CardRow, Grade, PresetConfig, Rating } from "./model.ts";
import { parse } from "./util.ts";
import type { SchedulerHost } from "./engine-schedulers.ts";
import type { ReviewCapabilities } from "./engine-contracts.ts";

export interface ReviewHost extends Pick<SchedulerHost, "scriptFor" | "runScheduler" | "scheduleReview"> {
  engine: ReviewCapabilities;
  cardWithDeck(cardId: number): CardRow & { deck: string; type: string; tags: string; item_fields: string };
}

const now = () => new Date();
const iso = (d = now()) => d.toISOString();
const json = (v: unknown) => JSON.stringify(v ?? null);

type ReviewSnapshot = CardRow & {
  siblingBurial?: { until: string; previous: { face: string; buried_until: string | null }[] } | null;
  leechAdded?: boolean;
};

/**
 * Records a rating and reschedules the card. Practice ratings are logged but don't move the schedule.
 * A scheduler without ratings (a drill) takes `0`: the graded result is what's recorded.
 */
export function rate(host: ReviewHost, cardId: number, rating: Rating | 0, opts: { attemptId?: number | null; durationMs?: number; practice?: boolean; at?: Date } = {}) {
  const c = host.cardWithDeck(cardId);
  const t = opts.at ?? now();
  const cfg = host.engine.cardConfig(c.deck, c.type);
  const script = host.scriptFor(cfg);
  const rated = !script || script.ratings !== false;
  if (rated && ![1, 2, 3, 4].includes(rating)) throw new EtudeError("rating must be 1 (again), 2 (hard), 3 (good) or 4 (easy)");
  if (!rated) rating = 0;
  const { deck: _deck, type: _type, tags: _tags, item_fields: _fields, ...card } = c;
  const before: ReviewSnapshot = { ...card, siblingBurial: null };
  let grade: Grade | null = null;
  if (opts.attemptId) {
    const a = host.engine.db.get("SELECT grade, card_id, review_id FROM attempts WHERE id = ?", opts.attemptId);
    if (!a || a.card_id !== cardId) throw new EtudeError("attempt does not belong to this card");
    if (a.review_id) throw new EtudeError("this attempt was already rated", 409);
    grade = parse<Grade>(a.grade, {} as Grade);
  }
  const score = grade?.score ?? null;
  const durationMs =
    opts.durationMs == null
      ? null
      : cfg.maxAnswerSeconds > 0
        ? Math.min(opts.durationMs, cfg.maxAnswerSeconds * 1000)
        : opts.durationMs;
  let dueAfter = c.due;
  let nextLapses = c.lapses;
  if (!opts.practice && script) {
    const created = host.engine.db.get("SELECT created FROM items WHERE id = ?", c.item_id)?.created;
    const out = host.runScheduler(script, cfg, { ...c, created }, { rating: rating || null, score, verdict: grade?.verdict ?? null, details: grade?.details ?? null, ms: durationMs, at: iso(t) }, t);
    dueAfter = out.due;
    nextLapses = c.lapses + (rating === 1 ? 1 : 0);
    const days = (a: string | null, b: string) => (a ? Math.max(0, (new Date(b).getTime() - new Date(a).getTime()) / 86400_000) : 0);
    host.engine.db.run(
      "UPDATE cards SET state = 2, due = ?, elapsed_days = ?, scheduled_days = ?, reps = reps + 1, lapses = lapses + ?, last_review = ?, sched_state = ? WHERE id = ?",
      out.due, days(c.last_review, iso(t)), days(iso(t), out.due), rating === 1 ? 1 : 0, iso(t), json(out.state), cardId,
    );
  } else if (!opts.practice) {
    const next = host.scheduleReview(c, rating as Rating, t, cfg);
    dueAfter = next.due;
    nextLapses = next.lapses;
    host.engine.db.run(
      "UPDATE cards SET state = ?, due = ?, stability = ?, difficulty = ?, elapsed_days = ?, scheduled_days = ?, reps = ?, lapses = ?, learning_steps = ?, last_review = ?, sched_state = NULL WHERE id = ?",
      next.state, next.due, next.stability, next.difficulty, next.elapsed_days, next.scheduled_days, next.reps, next.lapses, next.learning_steps, next.last_review, cardId,
    );
  }
  let leech: { action: PresetConfig["leechAction"]; lapses: number } | undefined;
  if (!opts.practice && c.state === 2 && nextLapses > c.lapses && cfg.leechThreshold > 0) {
    const step = Math.max(1, Math.floor(cfg.leechThreshold / 2));
    if (nextLapses >= cfg.leechThreshold && (nextLapses - cfg.leechThreshold) % step === 0) {
      const itemRow = host.engine.db.get<{ tags: string }>("SELECT tags FROM items WHERE id = ?", c.item_id);
      if (itemRow) {
        const tags = parse<string[]>(itemRow.tags, []);
        if (!tags.includes("leech")) {
          tags.push("leech");
          host.engine.db.run("UPDATE items SET tags = ?, updated = ? WHERE id = ?", json(tags), iso(t), c.item_id);
          host.engine.db.run("INSERT OR IGNORE INTO item_tags (item_id, tag) VALUES (?, ?)", c.item_id, "leech");
          before.leechAdded = true;
        }
      }
      if (cfg.leechAction === "suspend") {
        host.engine.db.run("UPDATE cards SET suspended = 1 WHERE id = ?", cardId);
      }
      leech = { action: cfg.leechAction, lapses: nextLapses };
    }
  }
  if (!opts.practice) {
    // Learning siblings are never buried: their steps are under a day (a longer step makes the card a review).
    const states = [cfg.burySiblings && 0, cfg.buryReviewSiblings && 2].filter((s) => s !== false);
    if (states.length) {
      const until = iso(host.engine.nextDayStart(t));
      const matching = `item_id = ? AND id != ? AND state IN (${states.join(", ")}) AND (buried_until IS NULL OR buried_until < ?)`;
      const previous = host.engine.db.all<{ face: string; buried_until: string | null }>(
        `SELECT face, buried_until FROM cards WHERE ${matching}`, c.item_id, cardId, until,
      );
      if (previous.length) {
        before.siblingBurial = { until, previous };
        host.engine.db.run(`UPDATE cards SET buried_until = ? WHERE ${matching}`, until, c.item_id, cardId, until);
      }
    }
  }
  const rid = Number(
    host.engine.db.run(
      "INSERT INTO reviews (card_id, attempt_id, ts, rating, state, card_before, due_after, duration_ms, score, practice) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      cardId, opts.attemptId ?? null, iso(t), rating, c.state, json(before), dueAfter, durationMs, score, Number(!!opts.practice),
    ).lastInsertRowid,
  );
  if (opts.attemptId) host.engine.db.run("UPDATE attempts SET review_id = ? WHERE id = ?", rid, opts.attemptId);
  return {
    reviewId: rid,
    due: dueAfter,
    state: opts.practice ? c.state : host.engine.db.get("SELECT state FROM cards WHERE id = ?", cardId)!.state,
    ...(leech ? { leech } : {}),
  };
}

/**
 * Undoes the most recent review made on this device: the card returns to exactly its previous state. Reviews that came from
 * another device through sync are left alone, even when they arrived after this device's own.
 */
export function undo(host: ReviewHost, expectedReviewId?: number, deck?: string): { cardId: number; itemId: string } | null {
  // In a synced collection a review's `/card_id` register never changes, so its stamp names the device that made it. A review
  // without registers hasn't been synced yet, so it was made here.
  const synced = !!host.engine.db.get("SELECT 1 FROM sqlite_master WHERE name='sync_control'");
  const r = synced
    ? host.engine.db.get(
        "SELECT r.* FROM reviews r WHERE NOT EXISTS (SELECT 1 FROM sync_registers g WHERE g.tbl='reviews' AND g.key=r.sync_id AND g.field='/card_id' AND json_extract(g.stamp,'$[2]')<>(SELECT device FROM sync_control WHERE id=1)) ORDER BY r.id DESC LIMIT 1",
      )
    : host.engine.db.get("SELECT * FROM reviews ORDER BY id DESC LIMIT 1");
  if (expectedReviewId !== undefined && r?.id !== expectedReviewId) throw new EtudeError("The latest review has changed", 409);
  if (!r) return null;
  const cardMeta = host.engine.db.get<{ item_id: string; deck: string }>(
    "SELECT c.item_id, d.name AS deck FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE c.id = ?",
    r.card_id,
  )!;
  if (deck) {
    const scope = deck.toLowerCase();
    const cardDeck = cardMeta.deck.toLowerCase();
    if (cardDeck !== scope && !cardDeck.startsWith(scope + "::")) return null;
  }
  const itemId = cardMeta.item_id;
  // The graded answer goes with its rating: an undone answer didn't happen.
  host.engine.db.run("DELETE FROM attempts WHERE review_id = ? OR id = ?", r.id, r.attempt_id ?? -1);
  host.engine.db.run("DELETE FROM reviews WHERE id = ?", r.id);
  if (!r.practice) {
    const hasNewer =
      synced &&
      !!host.engine.db.get(
        "SELECT 1 FROM reviews WHERE card_id = ? AND practice = 0 AND (ts > ? OR (ts = ? AND id > ?))",
        r.card_id,
        r.ts,
        r.ts,
        r.id,
      );
    if (hasNewer) {
      host.engine.replaySyncedCards(new Map([[r.card_id, null]]));
    } else {
      const b = parse<ReviewSnapshot>(r.card_before, {} as ReviewSnapshot);
      host.engine.db.run(
        "UPDATE cards SET state = ?, due = ?, stability = ?, difficulty = ?, elapsed_days = ?, scheduled_days = ?, reps = ?, lapses = ?, learning_steps = ?, last_review = ?, sched_state = ?, suspended = ? WHERE id = ?",
        b.state, b.due, b.stability, b.difficulty, b.elapsed_days, b.scheduled_days, b.reps, b.lapses, b.learning_steps, b.last_review, b.sched_state ?? null, b.suspended ?? 0, r.card_id,
      );
      if (b.leechAdded) {
        const itemRow = host.engine.db.get<{ tags: string }>("SELECT tags FROM items WHERE id = ?", itemId);
        if (itemRow) {
          const tags = parse<string[]>(itemRow.tags, []).filter((tag) => tag !== "leech");
          host.engine.db.run("UPDATE items SET tags = ?, updated = ? WHERE id = ?", json(tags), iso(), itemId);
          host.engine.db.run("DELETE FROM item_tags WHERE item_id = ? AND tag = ?", itemId, "leech");
        }
      }
      if (b.siblingBurial) {
        for (const sibling of b.siblingBurial.previous) {
          host.engine.db.run("UPDATE cards SET buried_until = ? WHERE item_id = ? AND face = ? AND buried_until = ?",
            sibling.buried_until, itemId, sibling.face, b.siblingBurial.until);
        }
      } else if (b.siblingBurial === undefined) {
        // Older and replayed reviews lack a snapshot. Only undo the matching rollover.
        host.engine.db.run("UPDATE cards SET buried_until = NULL WHERE item_id = ? AND id != ? AND buried_until = ?",
          itemId, r.card_id, iso(host.engine.nextDayStart(new Date(r.ts))));
      }
    }
  }
  return { cardId: r.card_id, itemId };
}
