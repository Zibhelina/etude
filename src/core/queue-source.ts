import type { Db, Row } from "./db.ts";
import type { PresetConfig } from "./model.ts";
import * as sched from "./scheduler.ts";
import type { Compiled } from "./query.ts";
import type { QueueSourceCapabilities, QueueAnswer as Answer, QueueRow, QueueSource, QueueReader, StudyScope } from "./engine-contracts.ts";

export interface QueueSourceHost {
  engine: QueueSourceCapabilities;
  deckRow(nameOrId: string | number): Row;
}

const now = () => new Date();
const iso = (d = now()) => d.toISOString();

export type { QueueRow, QueueSource } from "./engine-contracts.ts";

export type QueueScope = { where: string; activityWhere: string; params: Compiled["params"]; cfg: PresetConfig; deck?: string };

/** `deck`: the deck's name as stored, which a name in another case resolves to. */
export function scopeWhere(host: QueueSourceHost, scope: StudyScope): QueueScope {
  const parts: string[] = ["i.archived = 0", "d.archived = 0"];
  const params: Compiled["params"] = [];
  let cfg: PresetConfig;
  let deck: string | undefined;
  if (scope.deck) {
    const d = host.deckRow(scope.deck);
    deck = d.name;
    const prefix = d.name + "::";
    parts.push("(d.name = ? OR substr(d.name, 1, length(?)) = ?)");
    params.push(d.name, prefix, prefix);
    cfg = host.engine.configFor(d.name);
  } else cfg = sched.resolveConfig({ newPerDay: 1e9, reviewsPerDay: 1e9 });
  if (scope.query?.trim()) {
    const c = host.engine.compileSearch(scope.query);
    parts.push(`(${c.where})`);
    params.push(...c.params);
  }
  // Suspending a card removes it from the queue without refunding a review already done.
  const activityWhere = parts.join(" AND ");
  return { where: activityWhere + " AND c.suspended = 0", activityWhere, params, cfg, deck };
}

/**
 * Every card a deck scope can study, read once, with today's answers, for building many decks' queues: the same
 * filter as `scopeWhere` for a deck (SQLite's LIKE ignores ASCII case, so a subdeck is matched the same way).
 */
export function queueSource(engine: QueueReader): QueueSource {
  const at = now();
  const base = "i.archived = 0 AND d.archived = 0";
  const from = "FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id";
  const byDeck = <T extends { deck: string }>(list: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of list) {
      const l = m.get(r.deck);
      if (l) l.push(r);
      else m.set(r.deck, [r]);
    }
    return m;
  };
  const cards = byDeck(engine.db.all<QueueRow>(`SELECT c.*, i.ord, i.type, d.name AS deck ${from} WHERE ${base} AND c.suspended = 0 AND (c.buried_until IS NULL OR c.buried_until <= ?)`, iso(at)));
  const answers = byDeck(engine.db.all<Answer & { deck: string }>(`SELECT c.id, c.face, r.state, d.name AS deck FROM reviews r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE r.practice = 0 AND r.ts >= ? AND ${base}`, iso(engine.dayStart(at))));
  const lower = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
  const names = [...new Set([...cards.keys(), ...answers.keys()])].map((n) => [n, lower(n)] as const);
  const within = (deck: string) => {
    const prefix = lower(deck) + "::";
    return names.filter(([n, l]) => n === deck || l.startsWith(prefix)).map(([n]) => n);
  };
  return { at, cards: (deck) => within(deck).flatMap((n) => cards.get(n) ?? []), answers: (deck) => within(deck).flatMap((n) => answers.get(n) ?? []), byDay: new Map() };
}

export function queueRows(db: Db, { where, params, deck }: QueueScope, t: Date, src?: QueueSource): QueueRow[] {
  const from = "FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id";
  return src
    ? src.cards(deck!)
    : db.all<QueueRow>(
        `SELECT c.*, i.ord, i.type, d.name AS deck ${from} WHERE ${where} AND (c.buried_until IS NULL OR c.buried_until <= ?)`,
        ...params,
        iso(t),
      );
}

/** Restricted card ids affect reported progress only. Daily limits charge every answer in scope. */
export function sessionProgress(db: Db, { deck, activityWhere, params }: QueueScope, dayStart: string, src?: QueueSource, reportIds?: Set<number>) {
  const done = src
    ? src.answers(deck!).reduce((n, r) => {
        if (!reportIds || reportIds.has(r.id)) {
          n.new += +(r.state === 0);
          n.rev += +(r.state === 2);
        }
        return n;
      }, { new: 0, rev: 0 })
    : db.get<{ new: number | null; rev: number | null }>(
        `SELECT SUM(r.state = 0) AS new, SUM(r.state = 2) AS rev FROM reviews r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE r.practice = 0 AND r.ts >= ? AND ${activityWhere}${reportIds ? " AND c.id IN (SELECT value FROM json_each(?))" : ""}`,
        dayStart,
        ...params,
        ...(reportIds ? [JSON.stringify([...reportIds])] : []),
      )!;
  return { doneNew: Number(done.new ?? 0), doneRev: Number(done.rev ?? 0) };
}

export function dailyAnswers(db: Db, limits: QueueScope, dayStart: string, src?: QueueSource): Answer[] {
  return src
    ? src.answers(limits.deck!).filter((r) => r.state === 0 || r.state === 2).map(({ id, face, state }) => ({ id, face, state }))
    : db.all<Answer>(
        `SELECT c.id, c.face, r.state FROM reviews r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE r.practice = 0 AND r.state IN (0, 2) AND r.ts >= ? AND ${limits.activityWhere}`,
        dayStart,
        ...limits.params,
      );
}
