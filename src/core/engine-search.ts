import type { Db } from "./db.ts";
import { EtudeError } from "./errors.ts";
import type { CardRow, CardTypeDef, SchedulerDef, PresetConfig } from "./model.ts";
import * as sched from "./scheduler.ts";
import { parse } from "./util.ts";
import { compile, itemSearchText, QueryError, type Compiled } from "./query.ts";
import { itemTitle } from "./engine-labels.ts";
import { scriptReader, withResultDecks, type DeckReadAccess } from "./engine-config.ts";
import type { SearchCapabilities } from "./engine-contracts.ts";
import { optionalType } from "./engine-types.ts";

export interface SearchHost {
  engine: SearchCapabilities & DeckReadAccess;
  tx: Db["tx"];
  dueByDay(deck: string, type: string, cache?: Map<string, boolean>): boolean;
  scriptFor(cfg: PresetConfig): SchedulerDef | null;
}

const now = () => new Date();
const iso = (d = now()) => d.toISOString();

/** Bump when `itemTitle` or `itemSearchText` change, so collections rebuild the stored columns on open. */
export const ITEM_INDEX_VERSION = "2";

/**
 * Rewrites the stored title and search text of every item (or only `type`'s items, only blank ones,
 * or only `ids`), for when what they derive from changed: a type's definition, or the derivation itself.
 */
export function reindexItems(host: SearchHost, scope: { type?: CardTypeDef; blank?: boolean; ids?: Iterable<string> } = {}) {
  const only = scope.type;
  const defs = new Map<string, CardTypeDef | null>(only ? [[only.id, only]] : []);
  const defFor = (id: string) => {
    if (!defs.has(id)) {
      const def = optionalType(host.engine, id);
      defs.set(id, def);
    }
    return defs.get(id)!;
  };
  const rows = scope.ids
    ? [...scope.ids].flatMap((id) => host.engine.db.all("SELECT id, type, fields, title, search FROM items WHERE id = ?", id))
    : only
      ? host.engine.db.all("SELECT id, type, fields, title, search FROM items WHERE type = ?", only.id)
      : host.engine.db.all(`SELECT id, type, fields, title, search FROM items${scope.blank ? " WHERE title = '' AND search = ''" : ""}`);
  const changed: [string, string, string][] = [];
  for (const r of rows) {
    const fields = parse<Record<string, unknown>>(r.fields, {});
    const title = itemTitle(defFor(r.type), fields, true);
    const search = itemSearchText(fields);
    if (title !== r.title || search !== r.search) changed.push([title, search, r.id]);
  }
  const all = !only && !scope.blank && !scope.ids;
  // Most opens change nothing; skip the write lock then.
  if (!changed.length && !all) return;
  host.tx(() => {
    for (const [title, search, id] of changed) host.engine.db.run("UPDATE items SET title = ?, search = ? WHERE id = ?", title, search, id);
    if (all) host.engine.db.run("INSERT INTO meta (key, value) VALUES ('item_index', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", ITEM_INDEX_VERSION);
  });
}

/**
 * Compiles a search for SQL over `cards c JOIN items i JOIN decks d`. `key:` terms can name any
 * type's field, matched without case.
 */
export function compileSearch(host: SearchHost, query: string): Compiled {
  const fieldNames = (key: string) => {
    const names = new Set<string>();
    for (const r of host.engine.db.all("SELECT def FROM types")) for (const f of parse<CardTypeDef>(r.def, {} as CardTypeDef).fields ?? []) if (f.name.toLowerCase() === key.toLowerCase()) names.add(f.name);
    return [...names];
  };
  try {
    const at = new Date();
    const tomorrow = host.engine.nextDayStart(at);
    const laterTimedReviews = () => {
      const byDay = new Map<string, boolean>();
      const rows = host.engine.db.all<{ id: number; deck: string; type: string }>(
        `SELECT c.id, d.name AS deck, i.type FROM cards c JOIN items i ON i.id=c.item_id JOIN decks d ON d.id=i.deck_id
         WHERE c.state=2 AND c.due>? AND c.due<?`, iso(at), iso(tomorrow),
      );
      const timed = () => rows.filter((c) => !host.dueByDay(c.deck, c.type, byDay)).map((c) => c.id);
      return withResultDecks(host.engine, rows, timed);
    };
    return compile(query, at, { fieldNames, leftoverCards: () => host.engine.leftoverCards().map((c) => c.cardId), tomorrow, laterTimedReviews });
  } catch (e) {
    if (e instanceof QueryError) throw new EtudeError(`search: ${e.message}`);
    throw e;
  }
}

/** Items (not cards) matching a search. "relevance" (the default) is collection order unless there's free text. */
export function searchItems(host: SearchHost, query: string, opts: { limit?: number; offset?: number; order?: string } = {}) {
  const c = host.engine.compileSearch(query);
  const orders: Record<string, string> = { deck: "d.name, i.ord", updated: "i.updated DESC", created: "i.created DESC", due: "MIN(CASE WHEN c.state = 0 THEN '9999' ELSE c.due END), i.ord", lapses: "MAX(c.lapses) DESC, i.ord", id: "i.id" };
  const ranked = (opts.order ?? "relevance") === "relevance" && c.rank;
  const order = ranked ? `${c.rank!.sql}, i.ord` : opts.order && Object.hasOwn(orders, opts.order) ? orders[opts.order] : "i.ord";
  const from = "FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id";
  const total = host.engine.db.get(`SELECT COUNT(DISTINCT i.id) AS n ${from} WHERE ${c.where}`, ...c.params)!.n;
  const rows = host.engine.db.all(
    `SELECT i.id, i.type, i.fields, i.tags, i.source, i.archived, i.updated, i.title, d.name AS deck, COUNT(c.id) AS cards, SUM(c.suspended) AS suspended ${from} WHERE ${c.where} GROUP BY i.id ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...c.params,
    ...(ranked ? c.rank!.params : []),
    opts.limit ?? 100,
    opts.offset ?? 0,
  );
  return {
    total,
    rows: rows.map((r) => {
      const fields = parse<Record<string, unknown>>(r.fields, {});
      return {
        id: r.id,
        type: r.type,
        deck: r.deck,
        tags: parse<string[]>(r.tags, []),
        title: r.title,
        source: r.source,
        cards: r.cards,
        suspended: Number(r.suspended ?? 0),
        archived: !!r.archived,
        generated: typeof fields.generator === "string",
        updated: r.updated,
      };
    }),
  };
}

/** Browse: cards matching a search, with their item. "relevance" (the default) is the order added unless there's free text. */
export function search(host: SearchHost, query: string, opts: { limit?: number; offset?: number; order?: string; reverse?: boolean } = {}) {
  const c = host.engine.compileSearch(query);
  // Each order is a list of [expression, direction]; `reverse` flips every direction except the terms
  // marked fixed, so cards without a value (new, learning, untitled) stay last either way.
  type Term = [string, "ASC" | "DESC", fixed?: true];
  const newLast: Term = ["CASE WHEN c.state = 0 THEN 1 ELSE 0 END", "ASC", true];
  const orders: Record<string, Term[]> = {
    added: [["i.ord", "ASC"], ["c.id", "ASC"]],
    due: [newLast, ["c.due", "ASC"], ["c.id", "ASC", true]],
    deck: [["d.name", "ASC"], ["i.ord", "ASC"], ["c.id", "ASC", true]],
    lapses: [["c.lapses", "DESC"], ["i.ord", "ASC", true], ["c.id", "ASC", true]],
    difficulty: [["c.difficulty", "DESC"], ["i.ord", "ASC", true], ["c.id", "ASC", true]],
    updated: [["i.updated", "DESC"], ["c.id", "ASC", true]],
    title: [["CASE WHEN i.title = '' THEN 1 ELSE 0 END", "ASC", true], ["i.title COLLATE NOCASE", "ASC"], ["i.ord", "ASC", true], ["c.id", "ASC", true]],
    type: [["i.type", "ASC"], ["i.ord", "ASC", true], ["c.id", "ASC", true]],
    interval: [["CASE WHEN c.state = 2 AND c.scheduled_days > 0 THEN 0 ELSE 1 END", "ASC", true], ["c.scheduled_days", "ASC"], ["i.ord", "ASC", true], ["c.id", "ASC", true]],
    // Time since the last review over stability: recall falls as it grows, so the weakest come first.
    recall: [["CASE WHEN c.state = 0 OR c.stability <= 0 THEN 1 ELSE 0 END", "ASC", true], ["CASE WHEN c.state = 0 OR c.stability <= 0 THEN 0 ELSE (julianday('now') - julianday(COALESCE(c.last_review, c.due))) / c.stability END", "DESC"], ["i.ord", "ASC", true], ["c.id", "ASC", true]],
  };
  const sql = (terms: Term[]) => terms.map(([e, d, fixed]) => `${e} ${opts.reverse && !fixed ? (d === "ASC" ? "DESC" : "ASC") : d}`).join(", ");
  const ranked = (opts.order ?? "relevance") === "relevance" && c.rank;
  const order = ranked ? `${c.rank!.sql}, ${sql(orders.added)}` : sql(opts.order && Object.hasOwn(orders, opts.order) ? orders[opts.order] : orders.added);
  const limit = opts.limit === undefined ? 100 : Math.max(0, Math.floor(Number(opts.limit) || 0));
  const offset = opts.offset === undefined ? 0 : Math.max(0, Math.floor(Number(opts.offset) || 0));
  const from = "FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id";
  const total = host.engine.db.get(`SELECT COUNT(*) AS n ${from} WHERE ${c.where}`, ...c.params)!.n;
  const rows = host.engine.db.all<CardRow & { type: string; fields: string; tags: string; source: string; archived: number; title: string; updated: string; deck: string }>(
    `SELECT c.*, i.type, i.fields, i.tags, i.source, i.archived, i.title, i.updated, d.name AS deck ${from} WHERE ${c.where} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...c.params,
    ...(ranked ? c.rank!.params : []),
    limit,
    offset,
  );
  const t = now();
  const cfgs = new Map<string, PresetConfig>();
  const script = scriptReader(host);
  const resolve = () => rows.map((r) => {
    const key = `${r.deck}\0${r.type}`;
    if (!cfgs.has(key)) cfgs.set(key, host.engine.cardConfig(r.deck, r.type));
    const cfg = cfgs.get(key)!;
    const fields = parse<Record<string, unknown>>(r.fields, {});
    return {
      cardId: r.id,
      itemId: r.item_id,
      face: r.face,
      type: r.type,
      deck: r.deck,
      tags: parse(r.tags, []),
      title: r.title,
      state: r.state,
      due: r.due,
      reps: r.reps,
      lapses: r.lapses,
      stability: r.stability,
      difficulty: r.difficulty,
      interval: r.state === 2 ? r.scheduled_days : null,
      updated: r.updated,
      suspended: !!r.suspended,
      archived: !!r.archived,
      generated: typeof fields.generator === "string",
      retrievability: script(cfg) ? null : sched.retrievability(r, t, cfg),
    };
  });
  return { total, rows: withResultDecks(host.engine, rows, resolve) };
}

/** A one-line label for an item (see `itemTitle`). Public fields only unless `private` is set. */
export function titleOf(host: SearchHost, typeId: string, fields: Record<string, unknown>, opts: { private?: boolean } = {}): string {
  const def = optionalType(host.engine, typeId);
  return itemTitle(def, fields, !!opts.private);
}
