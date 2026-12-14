import { mergeItemEdit, type ItemEdit, type ItemEditBase } from "./item-edit.ts";
import type { Db, Row } from "./db.ts";
import { EtudeError } from "./errors.ts";
import type { CardRow, CardTypeDef, SchedulerDef, Item, PresetConfig, Rating } from "./model.ts";
import { fieldDefaults, validateFields, ITEM_ID } from "./types.ts";
import * as sched from "./scheduler.ts";
import { FSRS } from "./schedulers.ts";
import type { Learner } from "./learner.ts";
import { canonicalJson, parse } from "./util.ts";
import { itemSearchText } from "./query.ts";
import { aiEditFields, AiError, type AiRunOptions, type ChatProvider } from "./ai.ts";
import { itemTitle } from "./engine-labels.ts";
import type { ItemCapabilities, ItemInput, StudyCard } from "./engine-contracts.ts";
import { normDeck } from "./engine-config.ts";

export interface ItemHost {
  engine: ItemCapabilities;
  tx: Db["tx"];
  itemFromRow(r: Row): Item;
  scriptFor(cfg: PresetConfig): SchedulerDef | null;
  generate(fields: Record<string, unknown>, seed: number, where: string, learner?: Learner | null): Record<string, unknown>;
  requireGradingProvider(p: ChatProvider | null, images?: boolean): void;
  aiRun(extra?: { vision?: boolean }): AiRunOptions;
  checkItemFields(id: string, def: CardTypeDef, fields: Record<string, unknown>): void;
  checkDestination(name: string, expected: number | null, retry?: string): void;
  writeItem(input: ItemInput, opts: { ord?: number; createOnly?: boolean }): "created" | "updated" | "unchanged";
  carryCards(itemId: string, faces: string[]): void;
  ensureCards(itemId: string, def: CardTypeDef, fields: Record<string, unknown>): void;
  cardWithDeck(cardId: number): CardRow & { deck: string; type: string; tags: string; item_fields: string };
  previewFor(c: CardRow & { deck: string; created?: string }, cfg: PresetConfig, t: Date): { intervals: Record<Rating, string>; scheduler: StudyCard["scheduler"] };
}

const now = () => new Date();
const iso = (d = now()) => d.toISOString();
const json = (v: unknown) => JSON.stringify(v ?? null);

export const normTag = (t: string) => t.trim().replace(/\s+/g, "-").split("::").filter(Boolean).join("::");

export type { ItemInput } from "./engine-contracts.ts";

// ---------------------------------------------------------------- tags
export function listTags(host: ItemHost) {
  return host.engine.db.all(
    "SELECT t.tag, COUNT(*) AS items, m.instructions, m.description FROM item_tags t JOIN items i ON i.id = t.item_id AND i.archived = 0 LEFT JOIN tag_meta m ON m.tag = t.tag GROUP BY t.tag ORDER BY t.tag",
  );
}

/** Distinct tags used by non-archived items in a deck and its subdecks, sorted alphabetically. */
export function deckTags(host: ItemHost, deck: string): string[] {
  const norm = normDeck(deck);
  if (!norm) return [];
  const row = host.engine.db.get<{ name: string }>(
    "SELECT name FROM decks WHERE name = ? COLLATE NOCASE ORDER BY (name = ?) DESC, id LIMIT 1",
    norm,
    norm,
  );
  const resolved = row?.name ?? norm;
  const prefix = resolved + "::";
  return host.engine.db
    .all<{ tag: string }>(
      `SELECT DISTINCT t.tag
         FROM item_tags t
         JOIN items i ON i.id = t.item_id
         JOIN decks d ON d.id = i.deck_id
        WHERE i.archived = 0 AND (d.name = ? OR substr(d.name, 1, length(?)) = ?)
        ORDER BY t.tag`,
      resolved,
      prefix,
      prefix,
    )
    .map((r) => r.tag);
}

export function setTagMeta(host: ItemHost, tag: string, meta: { instructions?: string; description?: string }) {
  const t = normTag(tag);
  host.engine.db.run(
    "INSERT INTO tag_meta (tag, instructions, description) VALUES (?, ?, ?) ON CONFLICT(tag) DO UPDATE SET instructions = excluded.instructions, description = excluded.description",
    t,
    meta.instructions ?? "",
    meta.description ?? "",
  );
}

/** Renames a tag and every tag below it. */
export function renameTag(host: ItemHost, from: string, to: string) {
  const src = normTag(from), dst = normTag(to);
  if (!src || !dst) throw new EtudeError("tag names can't be empty");
  if (src === dst) return;
  const prefix = src + "::";
  const rename = (tag: string) => tag === src || tag.startsWith(prefix) ? dst + tag.slice(src.length) : tag;
  host.tx(() => {
    const match = "tag = ? OR substr(tag, 1, length(?)) = ?";
    const rows = host.engine.db.all(`SELECT id, tags FROM items WHERE id IN (SELECT item_id FROM item_tags WHERE ${match})`, src, prefix, prefix);
    for (const r of rows) {
      const tags = [...new Set(parse<string[]>(r.tags, []).map(rename))];
      host.engine.db.run("UPDATE items SET tags = ?, updated = ? WHERE id = ?", json(tags), iso(), r.id);
      host.engine.db.run("DELETE FROM item_tags WHERE item_id = ?", r.id);
      for (const tag of tags) host.engine.db.run("INSERT INTO item_tags (item_id, tag) VALUES (?, ?)", r.id, tag);
    }
    const meta = host.engine.db.all(`SELECT * FROM tag_meta WHERE ${match}`, src, prefix, prefix);
    host.engine.db.run(`DELETE FROM tag_meta WHERE ${match}`, src, prefix, prefix);
    for (const r of meta) {
      host.engine.db.run("INSERT OR IGNORE INTO tag_meta (tag, instructions, description) VALUES (?, ?, ?)", rename(r.tag), r.instructions, r.description);
    }
  });
}

// ------------------------------------------------------------------ items
export function itemFromRow(r: Row): Item {
  return {
    id: r.id,
    type: r.type,
    deck: r.deck,
    fields: parse(r.fields, {}),
    tags: parse(r.tags, []),
    source: r.source,
    notes: r.notes,
    archived: !!r.archived,
    created: r.created,
    updated: r.updated,
  };
}

export function item(host: ItemHost, id: string) {
  const r = host.engine.db.get("SELECT i.*, d.name AS deck FROM items i JOIN decks d ON d.id = i.deck_id WHERE i.id = ?", id);
  if (!r) throw new EtudeError(`unknown item "${id}"`, 404);
  const cards = host.engine.db.all<CardRow>("SELECT * FROM cards WHERE item_id = ? ORDER BY id", id);
  const cfg = host.engine.cardConfig(r.deck, r.type);
  const t = now();
  return {
    ...host.itemFromRow(r),
    cards: cards.map((c) => ({ ...c, retrievability: host.scriptFor(cfg) ? null : sched.retrievability(c, t, cfg) })),
    reviews: host.engine.db.all(
      "SELECT r.id, r.card_id, r.ts, r.rating, r.state, r.due_after, r.duration_ms, r.score, r.practice FROM reviews r JOIN cards c ON c.id = r.card_id WHERE c.item_id = ? ORDER BY r.ts DESC LIMIT 200",
      id,
    ),
    attempts: host.engine.db
      .all("SELECT a.id, a.card_id, a.ts, a.answer, a.grade, a.practice FROM attempts a JOIN cards c ON c.id = a.card_id WHERE c.item_id = ? ORDER BY a.ts DESC LIMIT 50", id)
      .map((a) => ({ ...a, answer: parse(a.answer, null), grade: parse(a.grade, null) })),
  };
}

export function checkItemFields(host: ItemHost, id: string, def: CardTypeDef, fields: Record<string, unknown>) {
  const errs = validateFields(def, fields);
  if (errs.length && typeof fields.generator !== "string") throw new EtudeError(`${id}: ${errs.join("; ")}`);
  if (typeof fields.generator === "string") {
    // A generated item must produce valid fields; try a few seeds now so mistakes surface at import.
    for (const seed of [1, 2, 3]) {
      const gen = host.generate(fields, seed, id);
      const e = validateFields(def, gen);
      if (e.length) throw new EtudeError(`${id}: generator output (seed ${seed}): ${e.join("; ")}`);
    }
  }
}

/** Returns a validated edit proposal without saving or changing scheduling. */
export async function suggestItemEdit(host: ItemHost, id: string, instruction: string, opts: { fields?: Record<string, unknown> } = {}) {
  const item = host.engine.item(id);
  if (typeof instruction !== "string" || !instruction.trim()) throw new EtudeError("describe how you want to change the card");
  const input = opts.fields === undefined ? item.fields : opts.fields;
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new EtudeError("fields must be an object");
  const before = structuredClone(input);
  const def = host.engine.type(item.type);
  try {
    const ai = host.engine.settings().ai;
    if (ai.assistantEnabled === false) throw new EtudeError("AI assistant is off", 403);
    host.requireGradingProvider(ai.feedback);
    const proposal = await aiEditFields(ai, def, before, instruction.trim(), host.aiRun());
    const allowed = new Set([...def.fields.map((f) => f.name), ...Object.keys(before), "generator"]);
    const fields = { ...before, ...proposal.changes };
    for (const [name, value] of Object.entries(proposal.changes)) {
      if (!allowed.has(name)) throw new AiError(`language model returned an unknown field "${name}"`);
      if (value === null) delete fields[name];
    }
    try {
      if (fields.generator !== undefined && typeof fields.generator !== "string") throw new EtudeError("generator should be code");
      host.checkItemFields(id, def, { ...fieldDefaults(def), ...fields });
    } catch (e) {
      throw new AiError(`proposed edit is invalid: ${(e as Error).message}`);
    }
    const changed = [...new Set([...Object.keys(before), ...Object.keys(fields)])].filter((name) => JSON.stringify(before[name]) !== JSON.stringify(fields[name]));
    return { itemId: id, fields, changed, model: proposal.model, ms: proposal.ms, ...(proposal.cost != null ? { cost: proposal.cost } : {}) };
  } catch (e) {
    if (e instanceof AiError) throw new EtudeError(`couldn't edit the card: ${e.message}`, 502);
    throw e;
  }
}

/** The draft ID doubles as a retry key. Acquire the write lock before checking ownership or creating deck paths. */
export function createItem(host: ItemHost, input: ItemInput & { createOnly?: boolean; expectedDeckId?: number | null }): { itemId: string; deck: string; deckId?: number; cardIds: number[]; created: boolean; cardsCreated: number } {
  if (input.createOnly !== undefined && input.createOnly !== true) throw new EtudeError("createOnly must be true; use item edit to update");
  if (typeof input.id !== "string" || !ITEM_ID.test(input.id)) throw new EtudeError("invalid item id");
  if (typeof input.type !== "string" || typeof input.deck !== "string") throw new EtudeError("type and deck must be strings");
  if (!input.fields || typeof input.fields !== "object" || Array.isArray(input.fields)) throw new EtudeError("fields must be an object");
  if (input.tags !== undefined && (!Array.isArray(input.tags) || !input.tags.every((t) => typeof t === "string"))) throw new EtudeError("tags must be an array of strings");
  if ((input.source !== undefined && typeof input.source !== "string") || (input.notes !== undefined && typeof input.notes !== "string")) throw new EtudeError("source and notes must be strings");
  if (input.archived !== undefined && typeof input.archived !== "boolean") throw new EtudeError("archived must be a boolean");
  return host.tx(() => {
    if (input.expectedDeckId !== undefined) host.checkDestination(input.deck, input.expectedDeckId, input.id);
    const result = host.writeItem(input, { createOnly: true });
    const { deck, deckId } = host.engine.db.get<{ deck: string; deckId: number }>("SELECT d.name AS deck, d.id AS deckId FROM items i JOIN decks d ON d.id = i.deck_id WHERE i.id = ?", input.id)!;
    const cardIds = host.engine.db.all<{ id: number }>("SELECT id FROM cards WHERE item_id = ? ORDER BY id", input.id).map((c) => c.id);
    const created = result === "created";
    const receipt = { itemId: input.id, deck, ...(input.expectedDeckId !== undefined ? { deckId } : {}), cardIds, created, cardsCreated: created ? cardIds.length : 0 };
    // Preserve the exact retry receipt on the wire. Its created flag and cardIds carry the same information.
    return Object.defineProperty(receipt, "cardsCreated", { enumerable: false });
  });
}

/** Creates or updates one item. Returns what happened. */
/** Only update the item the editor opened. A sync or a second window may have changed it. */
export function editItem(host: ItemHost, input: ItemEdit & { id: string; type: string; editBase: ItemEditBase }) {
  const base = input.editBase;
  for (const part of [base, input]) {
    if (!part || !part.fields || typeof part.fields !== "object" || Array.isArray(part.fields)
      || !Array.isArray(part.tags) || !part.tags.every((tag) => typeof tag === "string")
      || typeof part.source !== "string" || typeof part.notes !== "string" || typeof part.deck !== "string") {
      throw new EtudeError("Invalid item edit");
    }
  }
  return host.tx(() => {
    const row = host.engine.db.get("SELECT i.*, d.name AS deck FROM items i JOIN decks d ON d.id = i.deck_id WHERE i.id = ?", input.id);
    const current = row && host.itemFromRow(row);
    const merged = current && current.type === input.type && current.type === base.type && current.created === base.created
      ? mergeItemEdit(base, input, current) : null;
    if (!current || !merged) throw new EtudeError("This changed somewhere else. Reload and try again.", 409);
    return host.writeItem({ ...current, ...merged }, {});
  });
}

export function upsertItem(host: ItemHost, input: ItemInput, opts: { ord?: number } = {}): "created" | "updated" | "unchanged" {
  return host.writeItem(input, { ord: opts.ord });
}

export function writeItem(host: ItemHost, input: ItemInput, opts: { ord?: number; createOnly?: boolean }): "created" | "updated" | "unchanged" {
  if (!input.id || !ITEM_ID.test(input.id)) throw new EtudeError(`invalid item id "${input.id}"`);
  const def = host.engine.type(input.type);
  const fields = { ...fieldDefaults(def), ...(input.fields ?? {}) };
  host.checkItemFields(input.id, def, fields);
  const deckId = host.engine.ensureDeck(input.deck);
  const tags = [...new Set((input.tags ?? []).map(normTag).filter(Boolean))];
  const old = host.engine.db.get("SELECT * FROM items WHERE id = ?", input.id);
  const ts = iso();
  const next = { type: input.type, deck_id: deckId, fields: json(fields), tags: json(tags), source: input.source ?? "", notes: input.notes ?? "", archived: Number(input.archived ?? false) };
  const title = itemTitle(def, fields, true);
  const search = itemSearchText(fields);
  let result: "created" | "updated" | "unchanged";
  host.tx(() => {
    if (!old) {
      const ord = opts.ord ?? (host.engine.db.get("SELECT COALESCE(MAX(ord), 0) + 1 AS n FROM items")!.n as number);
      host.engine.db.run(
        "INSERT INTO items (id, type, deck_id, fields, tags, source, notes, archived, created, updated, ord, title, search) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        input.id, next.type, next.deck_id, next.fields, next.tags, next.source, next.notes, next.archived, ts, ts, ord, title, search,
      );
      result = "created";
    } else {
      const sameFields = old.fields === next.fields || (opts.createOnly && canonicalJson(JSON.parse(old.fields)) === canonicalJson(fields));
      const same = old.type === next.type && old.deck_id === next.deck_id && sameFields && old.tags === next.tags && old.source === next.source && old.notes === next.notes && old.archived === next.archived;
      if (same) {
        result = "unchanged";
        return;
      }
      if (opts.createOnly) throw new EtudeError(`item "${input.id}" already exists with different content`, 409);
      host.engine.db.run(
        "UPDATE items SET type = ?, deck_id = ?, fields = ?, tags = ?, source = ?, notes = ?, archived = ?, updated = ?, title = ?, search = ? WHERE id = ?",
        next.type, next.deck_id, next.fields, next.tags, next.source, next.notes, next.archived, ts, title, search, input.id,
      );
      result = "updated";
    }
    host.engine.db.run("DELETE FROM item_tags WHERE item_id = ?", input.id);
    for (const t of tags) host.engine.db.run("INSERT INTO item_tags (item_id, tag) VALUES (?, ?)", input.id, t);
    if (old && old.type !== next.type) host.carryCards(input.id, host.engine.facesFor(def, fields));
    host.ensureCards(input.id, def, fields);
  });
  return result!;
}

export function setArchived(host: ItemHost, ids: string[], archived: boolean) {
  for (const id of ids) host.engine.db.run("UPDATE items SET archived = ?, updated = ? WHERE id = ?", Number(archived), iso(), id);
}

/** Permanently deletes items with their cards and history. Prefer archiving for real content. */
export function deleteItems(host: ItemHost, ids: string[]) {
  for (const id of ids) host.engine.db.run("DELETE FROM items WHERE id = ?", id);
}

export function moveItems(host: ItemHost, ids: string[], deck: string) {
  const deckId = host.engine.ensureDeck(deck);
  host.tx(() => {
    for (const id of ids) host.engine.db.run("UPDATE items SET deck_id = ?, updated = ? WHERE id = ?", deckId, iso(), id);
  });
}

export function tagItems(host: ItemHost, ids: string[], add: string[], remove: string[] = []) {
  const addN = add.map(normTag).filter(Boolean);
  const rmN = new Set(remove.map(normTag));
  host.tx(() => {
    for (const id of ids) {
      const r = host.engine.db.get("SELECT tags FROM items WHERE id = ?", id);
      if (!r) continue;
      const tags = [...new Set([...parse<string[]>(r.tags, []).filter((t) => !rmN.has(t)), ...addN])];
      host.engine.db.run("UPDATE items SET tags = ?, updated = ? WHERE id = ?", json(tags), iso(), id);
      host.engine.db.run("DELETE FROM item_tags WHERE item_id = ?", id);
      for (const t of tags) host.engine.db.run("INSERT INTO item_tags (item_id, tag) VALUES (?, ?)", id, t);
    }
  });
}

/** Suspends or unsuspends cards. Returns the ids that changed, so an undo leaves the others as they were. */
export function setSuspended(host: ItemHost, cardIds: number[], suspended: boolean): number[] {
  const changed: number[] = [];
  host.tx(() => {
    for (const id of new Set(cardIds)) if (host.engine.db.run("UPDATE cards SET suspended = ? WHERE id = ? AND suspended != ?", Number(suspended), id, Number(suspended)).changes) changed.push(id);
  });
  return changed;
}

/** Forgets scheduling for cards (they become new again). History stays. */
export function resetCards(host: ItemHost, cardIds: number[]) {
  const ts = iso();
  host.tx(() => {
    for (const id of cardIds)
      host.engine.db.run(
        "UPDATE cards SET state = 0, due = ?, stability = 0, difficulty = 0, elapsed_days = 0, scheduled_days = 0, reps = 0, lapses = 0, learning_steps = 0, last_review = NULL, buried_until = NULL, sched_state = NULL WHERE id = ?",
        ts,
        id,
      );
    if (host.engine.db.get("SELECT 1 FROM sqlite_master WHERE name='sync_control'")) for (const id of cardIds) host.engine.db.run("UPDATE cards SET sync_reset=?,sync_due=NULL,sync_due_at=NULL WHERE id=?",ts,id);
  });
}

/** Moves cards' due date without recording a review. New cards stay new and wait until then. */
export function setDue(host: ItemHost, cardIds: number[], due: Date) {
  if (Number.isNaN(due.getTime())) throw new EtudeError("invalid due date");
  const ts = iso(due);
  host.tx(() => {
    for (const id of cardIds) {
      const c = host.engine.db.get<CardRow>("SELECT * FROM cards WHERE id = ?", id);
      if (!c) throw new EtudeError(`unknown card ${id}`, 404);
      // Keep stability and difficulty; only the planned interval changes.
      const scheduled = c.last_review ? Math.max(0, Math.round((due.getTime() - new Date(c.last_review).getTime()) / 86400_000)) : c.scheduled_days;
      host.engine.db.run("UPDATE cards SET due = ?, scheduled_days = ?, buried_until = NULL WHERE id = ?", ts, scheduled, id);
      if (host.engine.db.get("SELECT 1 FROM sqlite_master WHERE name='sync_control'")) host.engine.db.run("UPDATE cards SET sync_due=?,sync_due_at=? WHERE id=?",ts,iso(),id);
    }
  });
}

/**
 * Hides cards until the next study day, or `until`; `null` unburies. Returns changed ids. Burying also
 * discards an answer given but not yet rated (bury instead of rating: it doesn't count); rated answers stay.
 */
export function setBuried(host: ItemHost, cardIds: number[], until: Date | null = host.engine.nextDayStart(), opts: { preserveExisting?: boolean } = {}) {
  const changed: number[] = [];
  const ts = iso();
  host.tx(() => {
    for (const id of new Set(cardIds)) {
      const r = host.engine.db.run("UPDATE cards SET buried_until = ? WHERE id = ? AND (? = 0 OR buried_until IS NULL OR buried_until <= ?)", until ? iso(until) : null, id, Number(!!opts.preserveExisting), ts);
      if (r.changes) changed.push(id);
      if (until) host.engine.db.run("DELETE FROM attempts WHERE card_id = ? AND review_id IS NULL", id);
    }
  });
  return changed;
}

/** All cards belonging to the same items as the selected cards. */
export function noteCards(host: ItemHost, cardIds: number[]): number[] {
  if (!cardIds.length) return [];
  return host.engine.db.all<{ id: number }>(`SELECT id FROM cards WHERE item_id IN (SELECT item_id FROM cards WHERE id IN (${cardIds.map(() => "?").join(", ")})) ORDER BY id`, ...cardIds).map((r) => r.id);
}

/** A card's scheduling right now, with what each rating would do. */
export function cardSchedule(host: ItemHost, cardId: number) {
  const c = host.cardWithDeck(cardId);
  const cfg = host.engine.cardConfig(c.deck, c.type);
  const t = now();
  const row: CardRow = { ...c };
  return {
    cardId: c.id,
    itemId: c.item_id,
    face: c.face,
    deck: c.deck,
    state: c.state,
    due: c.due,
    stability: c.stability,
    difficulty: c.difficulty,
    reps: c.reps,
    lapses: c.lapses,
    lastReview: c.last_review,
    suspended: !!c.suspended,
    buriedUntil: c.buried_until && c.buried_until > iso(t) ? c.buried_until : null,
    ...(() => {
      const p = host.previewFor({ ...row, deck: c.deck }, cfg, t);
      return { scheduler: p.scheduler, retrievability: p.scheduler.id === FSRS ? sched.retrievability(row, t, cfg) : null, intervals: p.intervals, schedulerState: parse(c.sched_state ?? null, null) };
    })(),
    deadline: host.scriptFor(cfg) ? null : (cfg.deadline ?? null),
  };
}

/** Copies an item's content (not its scheduling) under a new id. */
export function duplicateItem(host: ItemHost, id: string, newId?: string): string {
  const it = host.engine.item(id);
  let target = newId;
  if (!target) {
    let n = 2;
    do {
      const suffix = `-${n++}`;
      target = id.slice(0, 200 - suffix.length) + suffix;
    } while (host.engine.db.get("SELECT 1 FROM items WHERE id = ?", target));
  } else if (host.engine.db.get("SELECT 1 FROM items WHERE id = ?", target)) throw new EtudeError(`item "${target}" already exists`, 409);
  host.engine.upsertItem({ id: target, type: it.type, deck: it.deck, fields: it.fields, tags: it.tags, source: it.source, notes: it.notes });
  return target;
}
