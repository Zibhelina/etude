import type { Db, Row } from "./db.ts";
import { EtudeError } from "./errors.ts";
import type { CardTypeDef, Grade, AdaptiveChoice, Prepared, RetrySpec, Verdict } from "./model.ts";
import { runScript } from "./sandbox.ts";
import { fieldDefaults, validateFields, validateType } from "./types.ts";
import type { Learner } from "./learner.ts";
import { annotateVariants, variantPrior, type AdaptContext } from "./adaptive.ts";
import { hashString, parse } from "./util.ts";
import { retryHint, retrySpec } from "./engine-retry.ts";
import type { FaceCapabilities, LeftoverCard, LeftoverReport } from "./engine-contracts.ts";
import { optionalType } from "./engine-types.ts";

export interface FaceHost {
  engine: FaceCapabilities;
  facesMade(def: CardTypeDef, fields: Record<string, unknown>): string[] | null;
  reviewsPerCard(): Map<number, number>;
  leftovers: { key: string; cards: LeftoverCard[] } | null;
  findLeftoverCards(): LeftoverCard[];
  facesKnown: Map<string, { key: string; faces: string[] | null }>;
  tx: Db["tx"];
  generate(fields: Record<string, unknown>, seed: number, where: string, learner?: Learner | null): Record<string, unknown>;
  scriptScore(value: unknown): number | null;
  verdictOf(score: number | null): Verdict;
  deckRow(nameOrId: string | number): Row;
}

const now = () => new Date();
const iso = (d = now()) => d.toISOString();

/**
 * An item's cards on faces its type no longer makes. None when those faces are unknown (`null`, a
 * failing `facesWhen`) or when the item would be left without a card.
 */
function leftoversOf<T extends { face: string }>(cards: T[], faces: string[] | null): T[] {
  if (!faces) return [];
  const gone = cards.filter((c) => !faces.includes(c.face));
  return gone.length === cards.length ? [] : gone;
}

/**
 * Creates the cards a type's items are missing, and counts the leftovers: cards on faces it no longer
 * makes, which stay until deleted (see `leftoverCards`).
 */
export function ensureCardsForType(host: FaceHost, typeId: string): { cards: number; reviews: number } {
  const def = host.engine.type(typeId);
  const ts = iso();
  const gone: number[] = [];
  for (const it of host.engine.db.all("SELECT id, fields, archived FROM items WHERE type = ?", typeId)) {
    const faces = host.facesMade(def, parse<Record<string, unknown>>(it.fields, {}));
    for (const face of faces ?? def.faces ?? ["main"]) host.engine.db.run("INSERT OR IGNORE INTO cards (item_id, face, due) VALUES (?, ?, ?)", it.id, face, ts);
    if (!it.archived) for (const c of leftoversOf(host.engine.db.all<{ id: number; face: string }>("SELECT id, face FROM cards WHERE item_id = ?", it.id), faces)) gone.push(c.id);
  }
  const reviews = gone.length ? host.reviewsPerCard() : new Map<number, number>();
  return { cards: gone.length, reviews: gone.reduce((n, id) => n + (reviews.get(id) ?? 0), 0) };
}

/**
 * The faces an item should have. Without `facesWhen` that's the type's `faces`; with it the script
 * is authoritative for the item, so it can leave faces out (an unused cloze) or add one (`c4` in a
 * note that gained a fourth cloze). Cards that already exist are never removed.
 */
export function facesFor(host: FaceHost, def: CardTypeDef, fields: Record<string, unknown>): string[] {
  // A broken script must not stop items from being saved; fall back to every face.
  return host.facesMade(def, fields) ?? def.faces ?? ["main"];
}

/** The faces a type makes for an item, or null when its `facesWhen` fails or doesn't return a list. */
export function facesMade(def: CardTypeDef, fields: Record<string, unknown>): string[] | null {
  if (!def.facesWhen) return def.faces ?? ["main"];
  try {
    const out = runScript<string[]>(def.facesWhen!, { params: ["fields"], args: { fields }, where: `${def.id}/facesWhen` });
    return Array.isArray(out) ? [...new Set(out.filter((f) => typeof f === "string" && /^[\w-]+$/.test(f)))] : null;
  } catch {
    return null;
  }
}

/**
 * Cards on faces their item's type no longer makes, after its `faces` or `facesWhen` changed. Saving a
 * type never removes them, so their history isn't lost by accident. An item keeps every card when its
 * faces can't be worked out (a failing `facesWhen`) or when it would be left with none. Archived items
 * are left alone, like everywhere else: their cards never come up anyway.
 */
export function leftoverCards(host: FaceHost, opts: { type?: string; face?: string } = {}): LeftoverCard[] {
  // Finding them runs facesWhen for every item, so the answer is kept until items, cards, reviews or types change.
  const key = host.engine.db.get<{ k: string }>(
    "SELECT total_changes() || ':' || (SELECT data_version FROM pragma_data_version) AS k",
  )!.k;
  if (host.leftovers?.key !== key) host.leftovers = { key, cards: host.findLeftoverCards() };
  return host.leftovers.cards.filter((c) => (!opts.type || c.type === opts.type) && (!opts.face || c.face === opts.face));
}

export function findLeftoverCards(host: FaceHost): LeftoverCard[] {
  const rows = host.engine.db.all<{ id: number; item_id: string; face: string; type: string; fields: string }>(
    "SELECT c.id, c.item_id, c.face, i.type, i.fields FROM cards c JOIN items i ON i.id = c.item_id WHERE i.archived = 0 ORDER BY i.ord, i.id, c.id",
  );
  const defs = new Map<string, CardTypeDef | null>();
  const defFor = (id: string) => {
    if (!defs.has(id)) {
      const def = optionalType(host.engine, id);
      defs.set(id, def);
    }
    return defs.get(id)!;
  };
  const out: LeftoverCard[] = [];
  for (let i = 0; i < rows.length; ) {
    let j = i;
    while (j < rows.length && rows[j].item_id === rows[i].item_id) j++;
    const cards = rows.slice(i, j);
    i = j;
    const def = defFor(cards[0].type);
    if (!def) continue;
    const { item_id: item, fields } = cards[0];
    const key = `${cards[0].type}|${(def as { updated?: string }).updated}|${fields.length}:${hashString(fields)}`;
    let known = host.facesKnown.get(item);
    if (known?.key !== key) host.facesKnown.set(item, (known = { key, faces: host.facesMade(def, parse<Record<string, unknown>>(fields, {})) }));
    for (const c of leftoversOf(cards, known.faces)) out.push({ cardId: c.id, itemId: c.item_id, type: c.type, face: c.face, reviews: 0 });
  }
  if (out.length) {
    const reviews = host.reviewsPerCard();
    for (const c of out) c.reviews = reviews.get(c.cardId) ?? 0;
  }
  return out;
}

export function reviewsPerCard(host: FaceHost): Map<number, number> {
  return new Map(host.engine.db.all<{ card_id: number; n: number }>("SELECT card_id, COUNT(*) AS n FROM reviews GROUP BY card_id").map((r) => [r.card_id, r.n]));
}

/** Leftover cards counted per type and face, with the history that would go with them. */
export function leftoverReport(host: FaceHost, opts: { type?: string; face?: string } = {}): LeftoverReport {
  const cards = host.engine.leftoverCards(opts);
  const faces = new Map<string, LeftoverReport["faces"][number]>();
  for (const c of cards) {
    const key = `${c.type}\u0000${c.face}`;
    let f = faces.get(key);
    if (!f) {
      const typeName = optionalType(host.engine, c.type)?.name ?? c.type;
      faces.set(key, (f = { type: c.type, typeName, face: c.face, cards: 0, reviews: 0 }));
    }
    f.cards++;
    f.reviews += c.reviews;
  }
  return { cards: cards.length, reviewed: cards.filter((c) => c.reviews).length, reviews: cards.reduce((n, c) => n + c.reviews, 0), faces: [...faces.values()] };
}

/** Deletes leftover cards (every one, one type's, or one face's) with their review history. */
export function deleteLeftoverCards(host: FaceHost, opts: { type?: string; face?: string } = {}): { cards: number; reviews: number } {
  const doomed = host.engine.leftoverCards(opts);
  host.tx(() => {
    for (const c of doomed) host.engine.db.run("DELETE FROM cards WHERE id = ?", c.cardId);
  });
  return { cards: doomed.length, reviews: doomed.reduce((n, c) => n + c.reviews, 0) };
}

export function ensureCards(host: FaceHost, itemId: string, def: CardTypeDef, fields: Record<string, unknown>) {
  const ts = iso();
  for (const face of host.engine.facesFor(def, fields)) {
    if (host.engine.db.get("SELECT 1 FROM cards WHERE item_id = ? AND face = ?", itemId, face)) continue;
    host.engine.db.run("INSERT INTO cards (item_id, face, due) VALUES (?, ?, ?)", itemId, face, ts);
  }
}

/** After a type change, moves cards on faces the new type lacks onto its unused faces, in order, so their history stays live. */
export function carryCards(host: FaceHost, itemId: string, faces: string[]) {
  const cards = host.engine.db.all<{ id: number; face: string }>("SELECT id, face FROM cards WHERE item_id = ? ORDER BY id", itemId);
  const open = faces.filter((f) => !cards.some((c) => c.face === f));
  for (const c of cards) {
    if (!open.length) break;
    if (!faces.includes(c.face)) host.engine.db.run("UPDATE cards SET face = ? WHERE id = ?", open.shift()!, c.id);
  }
}

// ------------------------------------------------------------ preparation
export function generate(fields: Record<string, unknown>, seed: number, where: string, learner: Learner | null = null): Record<string, unknown> {
  // An item's example answer for watch mode (`demo`, `demoGrade`) never reaches the card.
  if ("demo" in fields || "demoGrade" in fields) {
    fields = { ...fields };
    delete fields.demo;
    delete fields.demoGrade;
  }
  if (typeof fields.generator !== "string") return fields;
  const out = runScript<Record<string, unknown>>(fields.generator, { params: ["rng", "learner"], args: { learner }, seed, where: `${where}/generator` });
  if (!out || typeof out !== "object" || Array.isArray(out)) throw new EtudeError(`${where}: generator must return an object of fields`);
  const merged = { ...fields, ...out };
  delete merged.generator;
  return merged;
}

/**
 * Turns an item into what one face of its card shows (`view`) and what grading needs (`key`).
 * On adaptive decks `adapt` carries the learner estimates the scripts see; without it they get null.
 */
export function prepare(host: FaceHost, itemId: string, face: string, seed: number, adapt: AdaptContext | null = null): Prepared & { fields: Record<string, unknown> } {
  const r = host.engine.db.get("SELECT type, fields FROM items WHERE id = ?", itemId);
  if (!r) throw new EtudeError(`unknown item "${itemId}"`, 404);
  const def = host.engine.type(r.type);
  const learner = adapt?.challenge ? adapt.learner : null;
  let fields = host.generate({ ...fieldDefaults(def), ...parse(r.fields, {}) }, seed, itemId, learner);
  if (learner && def.variants) fields = annotateVariants(def, fields, adapt!);
  const adaptive: AdaptiveChoice | undefined = adapt
    ? { asOf: adapt.learner.asOf, skill: adapt.learner.skill, goal: adapt.learner.goal, ...(adapt.session ? { placement: adapt.session } : {}), ...(adapt.learner.quickCheck ? { quickCheck: true } : {}) }
    : undefined;
  if (def.prepare) {
    const out = runScript<{ view?: Record<string, unknown>; key?: Record<string, unknown>; grader?: string; retry?: unknown; variant?: unknown; reason?: unknown }>(def.prepare, {
      params: ["fields", "face", "rng", "learner"],
      args: { fields, face, learner },
      seed: hashString(`${seed}:${itemId}:${face}`),
      where: `${def.id}/prepare`,
    });
    const retry = out?.retry == null ? undefined : retrySpec(def, out.retry);
    if (adaptive && learner) {
      if (typeof out?.variant === "string" && out.variant) {
        adaptive.variant = out.variant.slice(0, 200);
        const prior = variantPrior(def, fields, adaptive.variant);
        if (prior !== undefined) adaptive.difficulty = prior;
      }
      if (typeof out?.reason === "string" && out.reason.trim()) adaptive.reason = out.reason.trim().slice(0, 200);
    }
    return {
      view: out?.view ?? {},
      key: out?.key ?? {},
      seed,
      fields,
      ...(out?.grader === "self" ? { selfGraded: true } : {}),
      ...(retry ? { retry } : {}),
      ...(adaptive ? { adaptive } : {}),
    };
  }
  const priv = new Set(def.fields.filter((f) => f.private).map((f) => f.name));
  const view: Record<string, unknown> = {};
  const key: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) (priv.has(k) ? key : view)[k] = v;
  return { view, key, seed, fields, ...(adaptive ? { adaptive } : {}) };
}

/**
 * Runs a type definition that may not be saved yet against sample fields: what the type editor
 * uses for its live preview. Nothing is stored.
 */
export async function previewType(host: FaceHost, def: CardTypeDef, fields: Record<string, unknown>, opts: { seed?: number; face?: string; answer?: unknown } = {}) {
  const errors = validateType(def);
  if (errors.length) return { errors };
  const seed = opts.seed ?? 1;
  const face = opts.face ?? def.faces?.[0] ?? "main";
  let merged: Record<string, unknown>;
  let view: Record<string, unknown> = {}, key: Record<string, unknown> = {};
  let selfGraded = false;
  let retry: RetrySpec | undefined;
  try {
    merged = host.generate({ ...fieldDefaults(def), ...fields }, seed, "preview");
    if (def.prepare) {
      // Previews have no learner: they show what a deck without adaptation shows.
      const out = runScript<{ view?: Record<string, unknown>; key?: Record<string, unknown>; grader?: string; retry?: unknown }>(def.prepare, { params: ["fields", "face", "rng", "learner"], args: { fields: merged, face, learner: null }, seed: hashString(`${seed}:preview:${face}`), where: `${def.id}/prepare` });
      view = out?.view ?? {};
      key = out?.key ?? {};
      if (out?.grader === "self") selfGraded = true;
      if (out?.retry != null) retry = retrySpec(def, out.retry);
    } else {
      const priv = new Set(def.fields.filter((f) => f.private).map((f) => f.name));
      for (const [k, v] of Object.entries(merged)) (priv.has(k) ? key : view)[k] = v;
    }
  } catch (e) {
    return { errors: [(e as Error).message] };
  }
  const fieldErrors = validateFields(def, merged);
  let grade: Grade | null = null;
  if (opts.answer !== undefined) {
    const g = def.grader;
    if ((g.kind === "script" || g.kind === "hybrid") && !selfGraded) {
      try {
        const out = runScript<{ score?: unknown; details?: unknown; feedback?: string; retry?: unknown }>((g as { code: string }).code, { params: ["answer", "view", "key", "fields"], args: { answer: opts.answer, view, key, fields: merged }, where: `${def.id}/grade`, timeoutMs: 1000 });
        const score = host.scriptScore(out?.score);
        grade = { score, verdict: host.verdictOf(score), details: out?.details, feedback: out?.feedback, suggested: null, grader: { kind: "script" } };
        if (typeof out?.retry === "string" && out.retry.trim()) grade = { score: null, verdict: "ungraded", suggested: null, grader: { kind: "script" }, retry: { hint: retryHint(out.retry, retry) } };
      } catch (e) {
        return { errors: [(e as Error).message], view, key };
      }
    } else grade = { score: null, verdict: "ungraded", suggested: null, grader: { kind: g.kind } };
  }
  return { errors: fieldErrors, view, key, grade, seed };
}

/**
 * The faces of the cards in a deck and its subdecks, with the types that make each and how many of
 * its cards are new and not suspended: what `newPerFace` can limit.
 */
export function deckFaces(host: FaceHost, name: string): { face: string; types: { id: string; name: string }[]; cards: number; new: number }[] {
  const d = host.deckRow(name);
  const prefix = d.name + "::";
  const rows = host.engine.db.all<{ face: string; type: string; cards: number; new: number }>(
    `SELECT c.face, i.type, COUNT(*) AS cards, SUM(c.state = 0 AND c.suspended = 0) AS new FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id
     WHERE i.archived = 0 AND (d.name = ? OR substr(d.name, 1, length(?)) = ?) GROUP BY c.face, i.type ORDER BY c.face, i.type`,
    d.name,
    prefix,
    prefix,
  );
  const out = new Map<string, { face: string; types: { id: string; name: string }[]; cards: number; new: number }>();
  for (const r of rows) {
    const f = out.get(r.face) ?? { face: r.face, types: [], cards: 0, new: 0 };
    const typeName = optionalType(host.engine, r.type)?.name ?? r.type;
    f.types.push({ id: r.type, name: typeName });
    f.cards += r.cards;
    f.new += r.new;
    out.set(r.face, f);
  }
  return [...out.values()];
}
