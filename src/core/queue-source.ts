import type { Db, Row } from "./db.ts";
import type { DeckReadAccess } from "./engine-config.ts";
import type { PresetConfig } from "./model.ts";
import * as sched from "./scheduler.ts";
import type { Compiled } from "./query.ts";
import type { QueueSourceCapabilities, QueueAnswer as Answer, QueueRow, QueueSource, QueueReader, StudyScope } from "./engine-contracts.ts";

export interface QueueSourceHost {
  engine: QueueSourceCapabilities & DeckReadAccess & { defaultPreset(): PresetConfig };
  deckRow(nameOrId: string | number): Row;
}

const now = () => new Date();
const iso = (d = now()) => d.toISOString();

export type { QueueRow, QueueSource } from "./engine-contracts.ts";

export type QueueScope = DeckReadAccess & { where: string; activityWhere: string; params: Compiled["params"]; cfg: PresetConfig; deck?: string };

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
  } else cfg = sched.resolveConfig(host.engine.defaultPreset(), { newPerDay: 1e9, reviewsPerDay: 1e9 });
  if (scope.query?.trim()) {
    const c = host.engine.compileSearch(scope.query);
    parts.push(`(${c.where})`);
    params.push(...c.params);
  }
  // Suspending a card removes it from the queue without refunding a review already done.
  const activityWhere = parts.join(" AND ");
  return { withDeckRead: (fn) => host.engine.withDeckRead(fn), where: activityWhere + " AND c.suspended = 0", activityWhere, params, cfg, deck };
}

/** All literal prefixes, even if an intermediate deck is missing. */
export function* deckAncestors(name: string) {
  for (let i = name.indexOf("::"); i >= 0; i = name.indexOf("::", i + 1)) yield name.slice(0, i);
}

// Borrow the tree's rows only while its caller builds a snapshot. A tree cache hit reads no rows.
type QueueCapture = { at: Date; rows?: QueueRow[] };
const captures = new WeakMap<QueueReader, QueueCapture>();

export function withQueueSnapshot<T>(engine: QueueReader, at: Date, read: () => T) {
  const previous = captures.get(engine);
  const capture: QueueCapture = { at };
  captures.set(engine, capture);
  try {
    return { value: read(), rows: capture.rows };
  } finally {
    if (previous) captures.set(engine, previous);
    else captures.delete(engine);
  }
}

/** Group cards and answers once, preserving the encounter order of their decks. */
export function queueSource(engine: QueueReader): QueueSource {
  const capture = captures.get(engine);
  const at = capture?.at ?? now();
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
  const rows = engine.db.all<QueueRow>(`SELECT c.*, i.ord, i.type, d.name AS deck ${from} WHERE ${base} AND c.suspended = 0 AND (c.buried_until IS NULL OR c.buried_until <= ?)`, iso(at));
  if (capture) capture.rows = rows;
  const cards = byDeck(rows);
  const answers = byDeck(engine.db.all<Answer & { deck: string }>(`SELECT c.id, c.face, r.state, d.name AS deck FROM reviews r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE r.practice = 0 AND r.ts >= ? AND ${base}`, iso(engine.dayStart(at))));
  const lower = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
  // Only descendant matching folds ASCII. The deck itself must match exactly.
  const ownIndex = new Map<string, number>();
  const descendants = new Map<string, string[]>();
  for (const name of new Set([...cards.keys(), ...answers.keys()])) {
    const folded = lower(name);
    // The deck may have been encountered after some of its descendants.
    ownIndex.set(name, descendants.get(folded)?.length ?? 0);
    for (const parent of deckAncestors(folded)) {
      const list = descendants.get(parent);
      if (list) list.push(name);
      else descendants.set(parent, [name]);
    }
  }
  const within = (deck: string) => {
    const children = descendants.get(lower(deck)) ?? [];
    const i = ownIndex.get(deck);
    if (i === undefined) return children;
    return children.length ? [...children.slice(0, i), deck, ...children.slice(i)] : [deck];
  };
  return { at, cards: (deck) => within(deck).flatMap((n) => cards.get(n) ?? []), answers: (deck) => within(deck).flatMap((n) => answers.get(n) ?? []), byDay: new Map() };
}

export type Candidate = Pick<QueueRow, "id" | "item_id" | "face" | "state" | "due" | "last_review" | "ord" | "type" | "deck">;

export function queueRows(db: Db, selection: QueueScope, t: Date, watch: number[], narrow: true): Candidate[];
export function queueRows(db: Db, selection: QueueScope, t: Date, watch: number[], narrow?: false): QueueRow[];
export function queueRows(db: Db, { where, params }: QueueScope, t: Date, watch: number[], narrow = false): Candidate[] {
  const exclude = watch.length ? " AND i.deck_id NOT IN (SELECT value FROM json_each(?))" : "";
  const from = `FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id
      WHERE ${where} AND (c.buried_until IS NULL OR c.buried_until <= ?)${exclude}`;
  const args = [...params, iso(t), ...(watch.length ? [JSON.stringify(watch)] : [])];
  if (!narrow) return db.all<QueueRow>(`SELECT c.*, i.ord, i.type, d.name AS deck ${from}`, ...args);
  // One value per candidate cuts WASM boundary crossings without building a collection-sized JSON blob.
  const rows = db.all<{ candidate: string }>(
    `SELECT json_object('id', c.id, 'item_id', c.item_id, 'face', c.face, 'state', c.state,
       'due', c.due, 'last_review', c.last_review, 'ord', i.ord, 'type', i.type, 'deck', d.name) AS candidate ${from}`,
    ...args,
  );
  return rows.map(({ candidate }) => JSON.parse(candidate) as Candidate);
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
