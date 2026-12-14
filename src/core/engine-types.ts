import type { Db, Row } from "./db.ts";
import { EtudeError } from "./errors.ts";
import type { CardTypeDef, PresetConfig } from "./model.ts";
import { loadBuiltinTypes, validateType } from "./types.ts";
import { deckParts, parse } from "./util.ts";
import type { AssetInfo } from "./assets.ts";
import { TYPE_PREF_KEY } from "./engine-settings.ts";
import {
  assetsChanged,
  assetsDiffer as typeAssetsDiffer,
  splitAssets,
  typeAsset as readTypeAsset,
  typeAssetData as readTypeAssetData,
  typeAssets as listTypeAssets,
  unchangedDelta as unchangedAssetDelta,
  writeAssets as writeTypeAssets,
  type AssetDelta,
} from "./engine-packs.ts";
import type { TypeCapabilities, StoredType, TypeReader } from "./engine-contracts.ts";
import { normDeck, type DeckRead } from "./engine-config.ts";

export interface TypeHost {
  engine: TypeCapabilities;
  assetsDiffer(id: string, assets: Record<string, string>): boolean;
  tx: Db["tx"];
  writeAssets(id: string, assets: Record<string, string>): AssetDelta;
  reindexItems(scope?: { type?: CardTypeDef; blank?: boolean; ids?: Iterable<string> }): void;
  typeCache: Map<string, StoredType>;
  builtinDir: string;
  underFolder(path: string): { eq: string; like: string };
  deckRead(): DeckRead | undefined;
  readType(id: string): StoredType;
  checkSchedulerRef(config: Partial<PresetConfig> | undefined): void;
  unchangedDelta(id: string): AssetDelta;
  ensureCardsForType(typeId: string): { cards: number; reviews: number };
  configLayers(deckName: string, opts?: { excludeOwn?: boolean; excludePreset?: boolean }): Partial<PresetConfig>[];
  replayCards(cards: Row[]): { rescheduled: number };
}

const now = () => new Date();
const iso = (d = now()) => d.toISOString();
const json = (v: unknown) => JSON.stringify(v ?? null);

// ---------------------------------------------------------------- card preferences

/** What a card type saved for itself (a game's chosen character, a sound switch): read by its cards as `etude.prefs`. */
export function typePrefs(host: TypeHost, typeId: string): Record<string, unknown> {
  host.engine.type(typeId);
  return { ...(host.engine.settings().typePrefs[typeId] ?? {}) };
}

/** Saves one of a card type's preferences; `null` removes it. */
export function setTypePref(host: TypeHost, typeId: string, key: string, value: unknown): Record<string, unknown> {
  host.engine.type(typeId);
  if (typeof key !== "string" || !TYPE_PREF_KEY.test(key)) throw new EtudeError("a preference key is 1 to 64 letters, digits, '_', '.' or '-'");
  const all = host.engine.settings().typePrefs;
  const prefs = { ...(all[typeId] ?? {}) };
  if (value === null || value === undefined) delete prefs[key];
  else prefs[key] = value;
  host.engine.updateSettings({ typePrefs: { ...all, [typeId]: prefs } });
  return prefs;
}

/** Forgets everything a card type saved. */
export function resetTypePrefs(host: TypeHost, typeId: string): Record<string, unknown> {
  const all = { ...host.engine.settings().typePrefs };
  if (!(typeId in all)) return {};
  delete all[typeId];
  host.engine.updateSettings({ typePrefs: all });
  return {};
}

// ------------------------------------------------------------------- types
export function syncBuiltinTypes(host: TypeHost, dir: string) {
  const ts = iso();
  const defs = loadBuiltinTypes(dir).map(splitAssets);
  // Most opens change nothing; skip the write lock then.
  const stale = defs.filter(({ def, assets }) => {
    const row = host.engine.db.get("SELECT def, builtin FROM types WHERE id = ?", def.id);
    return !row || (row.builtin !== 0 && (row.def !== json(def) || host.assetsDiffer(def.id, assets ?? {})));
  });
  if (stale.length) host.tx(() => {
    for (const { def, assets } of stale) {
      const row = host.engine.db.get("SELECT builtin FROM types WHERE id = ?", def.id);
      // A built-in the user has edited (builtin = 0) is theirs now; leave it alone.
      if (row && row.builtin === 0) continue;
      const delta = host.writeAssets(def.id, assets ?? {});
      host.engine.db.run(
        "INSERT INTO types (id, def, builtin, updated) VALUES (?, ?, 1, ?) ON CONFLICT(id) DO UPDATE SET def = excluded.def, updated = CASE WHEN types.def = excluded.def AND ? = 0 THEN types.updated ELSE excluded.updated END",
        def.id,
        json(def),
        ts,
        Number(assetsChanged(delta)),
      );
      host.reindexItems({ type: def });
    }
  });
  host.typeCache.clear();
  host.builtinDir = dir;
}

/**
 * Every stored type. `shipped`: a type with this id ships in the built-in types directory.
 * `edited`: shipped, but the user saved their own version (builtin = 0), so it can be reset.
 */
export function listTypes(host: TypeHost) {
  let shipped: Set<string>;
  try {
    shipped = new Set(loadBuiltinTypes(host.builtinDir, { assets: false }).map((t) => t.id));
  } catch {
    shipped = new Set();
  }
  const files = new Map<string, { name: string; size: number }[]>();
  for (const a of host.engine.db.all("SELECT type_id, name, size FROM type_assets ORDER BY type_id, name")) {
    const list = files.get(a.type_id) ?? [];
    list.push({ name: a.name, size: a.size });
    files.set(a.type_id, list);
  }
  // One pass over the items for every type's counts (a count per type read the whole table each time).
  const counts = new Map(host.engine.db.all<{ type: string; items: number; archived: number }>("SELECT type, TOTAL(archived = 0) AS items, TOTAL(archived = 1) AS archived FROM items GROUP BY type").map((r) => [r.type, r]));
  return host.engine.db
    .all<{ id: string; def: string; builtin: number; updated: string; folder: string }>("SELECT t.id, t.def, t.builtin, t.updated, COALESCE(p.folder, '') AS folder FROM types t LEFT JOIN type_placement p ON p.type_id = t.id ORDER BY t.builtin DESC, t.id")
    .map((r) => ({ ...r, items: counts.get(r.id)?.items ?? 0, archived: counts.get(r.id)?.archived ?? 0 }))
    .map((r) => {
      const def = parse<CardTypeDef>(r.def, {} as CardTypeDef);
      const isShipped = shipped.has(r.id);
      return {
        id: r.id,
        name: def.name,
        description: def.description ?? "",
        builtin: !!r.builtin,
        shipped: isShipped,
        edited: isShipped && !r.builtin,
        updated: r.updated,
        items: r.items,
        archived: r.archived,
        grader: def.grader?.kind,
        folder: r.folder as string,
        assetFiles: files.get(r.id) ?? [],
        faces: def.faces?.length ? def.faces : ["main"],
        scheduler: def.scheduler ?? null,
        showVerdict: def.showVerdict !== false,
      };
    });
}

// ------------------------------------------------------------ type folders
// Folders only organize the Types page; they never change a type or its items.

/** Every folder path, sorted, including the parents of nested ones. */
export function listTypeFolders(host: TypeHost): string[] {
  const paths = new Set<string>();
  const add = (p: string) => {
    const parts = deckParts(p);
    for (let i = 1; i <= parts.length; i++) paths.add(parts.slice(0, i).join("::"));
  };
  for (const r of host.engine.db.all("SELECT path FROM type_folders")) add(r.path);
  for (const r of host.engine.db.all("SELECT folder FROM type_placement")) add(r.folder);
  return [...paths].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

/** Creates a folder (and its parents). Returns the normalized path. */
export function createTypeFolder(host: TypeHost, path: string): string {
  const p = normDeck(path);
  if (!p) throw new EtudeError("folder name can't be empty");
  const parts = deckParts(p);
  host.tx(() => {
    for (let i = 1; i <= parts.length; i++) host.engine.db.run("INSERT OR IGNORE INTO type_folders (path) VALUES (?)", parts.slice(0, i).join("::"));
  });
  return p;
}

/** Puts a type in a folder ("" takes it out of every folder). The folder is created if needed. */
export function moveType(host: TypeHost, id: string, folder: string): string {
  if (!host.engine.db.get("SELECT 1 AS x FROM types WHERE id = ?", id)) throw new EtudeError(`unknown type "${id}"`, 404);
  const f = normDeck(folder ?? "");
  host.tx(() => {
    if (!f) host.engine.db.run("DELETE FROM type_placement WHERE type_id = ?", id);
    else {
      host.engine.createTypeFolder(f);
      host.engine.db.run("INSERT INTO type_placement (type_id, folder) VALUES (?, ?) ON CONFLICT(type_id) DO UPDATE SET folder = excluded.folder", id, f);
    }
  });
  return f;
}

export function underFolder(path: string) {
  return { eq: path, like: path.replace(/[\\%_]/g, "\\$&") + "::%" };
}

/** Renames or moves a folder with everything inside it (A::B → C::B). */
export function renameTypeFolder(host: TypeHost, from: string, to: string): { from: string; to: string; folders: number; types: number } {
  const src = normDeck(from), dst = normDeck(to);
  if (!src || !dst) throw new EtudeError("folder names can't be empty");
  if (!host.engine.listTypeFolders().includes(src)) throw new EtudeError(`no folder "${src}"`, 404);
  if (dst === src) return { from: src, to: dst, folders: 0, types: 0 };
  if (dst.startsWith(src + "::")) throw new EtudeError("a folder can't move inside itself");
  const { eq, like } = host.underFolder(src);
  let folders = 0, types = 0;
  host.tx(() => {
    // Implied folders (only parents of placements) become real rows so they survive the move.
    for (const p of host.engine.listTypeFolders()) if (p === src || p.startsWith(src + "::")) host.engine.db.run("INSERT OR IGNORE INTO type_folders (path) VALUES (?)", p);
    for (const r of host.engine.db.all("SELECT path FROM type_folders WHERE path = ? OR path LIKE ? ESCAPE '\\'", eq, like)) {
      host.engine.db.run("DELETE FROM type_folders WHERE path = ?", r.path);
      host.engine.db.run("INSERT OR IGNORE INTO type_folders (path) VALUES (?)", dst + r.path.slice(src.length));
      folders++;
    }
    for (const r of host.engine.db.all("SELECT type_id, folder FROM type_placement WHERE folder = ? OR folder LIKE ? ESCAPE '\\'", eq, like)) {
      host.engine.db.run("UPDATE type_placement SET folder = ? WHERE type_id = ?", dst + r.folder.slice(src.length), r.type_id);
      types++;
    }
    host.engine.createTypeFolder(dst);
  });
  return { from: src, to: dst, folders, types };
}

/**
 * Deletes a folder and the folders inside it. Types are never deleted: everything that was
 * inside moves up to the deleted folder's parent.
 */
export function deleteTypeFolder(host: TypeHost, path: string): { deleted: string; folders: number; moved: string[] } {
  const p = normDeck(path);
  if (!host.engine.listTypeFolders().includes(p)) throw new EtudeError(`no folder "${p}"`, 404);
  const parent = deckParts(p).slice(0, -1).join("::");
  const { eq, like } = host.underFolder(p);
  const moved: string[] = [];
  let folders = 0;
  host.tx(() => {
    folders = host.engine.listTypeFolders().filter((f) => f === p || f.startsWith(p + "::")).length;
    host.engine.db.run("DELETE FROM type_folders WHERE path = ? OR path LIKE ? ESCAPE '\\'", eq, like);
    for (const r of host.engine.db.all("SELECT type_id FROM type_placement WHERE folder = ? OR folder LIKE ? ESCAPE '\\'", eq, like)) {
      moved.push(r.type_id);
      if (parent) host.engine.db.run("UPDATE type_placement SET folder = ? WHERE type_id = ?", parent, r.type_id);
      else host.engine.db.run("DELETE FROM type_placement WHERE type_id = ?", r.type_id);
    }
    if (parent) host.engine.createTypeFolder(parent);
  });
  return { deleted: p, folders, moved };
}

/** Lists and indexes can still describe an item whose type is unavailable. */
export function optionalType(engine: TypeReader, id: string): CardTypeDef | null {
  try {
    return engine.type(id);
  } catch {
    return null;
  }
}

export function type(host: TypeHost, id: string): CardTypeDef & { updated: string; builtin: boolean } {
  const read = host.deckRead();
  const hit = read?.types.get(id);
  if (hit) return hit;
  const def = host.readType(id);
  read?.types.set(id, def);
  return def;
}

export function readType(host: TypeHost, id: string) {
  // Called for every card in a queue or the stats: the definition (templates, scripts) is big, so
  // it's read only when the type changed since it was cached.
  const row = host.engine.db.get<{ updated: string; builtin: number }>("SELECT updated, builtin FROM types WHERE id = ?", id);
  if (!row) throw new EtudeError(`unknown type "${id}"`, 404);
  const cached = host.typeCache.get(id);
  if (cached && cached.updated === row.updated && cached.builtin === !!row.builtin) return cached;
  const text = host.engine.db.get<{ def: string }>("SELECT def FROM types WHERE id = ?", id)!.def;
  const def = { ...parse<CardTypeDef>(text, {} as CardTypeDef), updated: row.updated, builtin: !!row.builtin };
  host.typeCache.set(id, def);
  return def;
}

export function saveType(host: TypeHost, def: CardTypeDef): CardTypeDef {
  return host.engine.saveTypeReport(def).type;
}

/**
 * Saves a type and says what changed. `def.assets` replaces the type's asset set (names left out
 * are removed); without `assets` the stored assets stay as they are.
 */
export function saveTypeReport(host: TypeHost, def: CardTypeDef): { type: CardTypeDef; result: "created" | "updated" | "unchanged"; assets: AssetDelta | null; leftover: { cards: number; reviews: number } | null } {
  const errors = validateType(def);
  if (errors.length) throw new EtudeError(`invalid type: ${errors.join("; ")}`);
  const clean: CardTypeDef = {
    id: def.id,
    name: def.name,
    description: def.description ?? "",
    ...(def.faces ? { faces: def.faces } : {}),
    ...(def.facesWhen ? { facesWhen: def.facesWhen } : {}),
    fields: def.fields,
    ...(def.titleField ? { titleField: def.titleField } : {}),
    ...(def.prepare ? { prepare: def.prepare } : {}),
    template: { html: def.template.html, css: def.template.css ?? "", js: def.template.js ?? "" },
    ...(def.home !== undefined ? { home: def.home === "catalog" ? "catalog" : { html: def.home.html, css: def.home.css ?? "", js: def.home.js ?? "" } } : {}),
    grader: def.grader,
    ...(def.instructions ? { instructions: def.instructions } : {}),
    ...(def.demo ? { demo: def.demo } : {}),
    ...(def.metrics?.length ? { metrics: def.metrics } : {}),
    ...(def.showVerdict === false ? { showVerdict: false } : {}),
    ...(def.fitScreen ? { fitScreen: true } : {}),
    ...(def.leadFaces?.length ? { leadFaces: def.leadFaces } : {}),
    ...(def.scheduler ? { scheduler: def.scheduler } : {}),
    ...(def.scheduler && def.schedulerOptions && Object.keys(def.schedulerOptions).length ? { schedulerOptions: def.schedulerOptions } : {}),
    ...(def.skills && Object.keys(def.skills).length ? { skills: def.skills } : {}),
    ...(def.variants ? { variants: def.variants } : {}),
    ...(def.passAt !== undefined ? { passAt: def.passAt } : {}),
  };
  host.checkSchedulerRef({ scheduler: clean.scheduler });
  const old = host.engine.db.get("SELECT def FROM types WHERE id = ?", def.id);
  const sameDef = !!old && old.def === json(clean);
  if (sameDef && (def.assets === undefined || !host.assetsDiffer(def.id, def.assets))) {
    return { type: clean, result: "unchanged", assets: def.assets === undefined ? null : host.unchangedDelta(def.id), leftover: null };
  }
  let assets: AssetDelta | null = null;
  let leftover: { cards: number; reviews: number } | null = null;
  host.tx(() => {
    host.engine.db.run(
      "INSERT INTO types (id, def, builtin, updated) VALUES (?, ?, 0, ?) ON CONFLICT(id) DO UPDATE SET def = excluded.def, builtin = 0, updated = excluded.updated",
      clean.id,
      json(clean),
      iso(),
    );
    if (def.assets !== undefined) assets = host.writeAssets(clean.id, def.assets);
    if (!sameDef) {
      leftover = host.ensureCardsForType(clean.id);
      host.reindexItems({ type: clean });
    }
    // A new preferred scheduler: replay the history of the cards it now schedules (or stopped scheduling).
    const was = parse<Partial<CardTypeDef>>(old?.def, {});
    if (old && json([was.scheduler ?? null, was.schedulerOptions ?? null]) !== json([clean.scheduler ?? null, clean.schedulerOptions ?? null])) {
      host.typeCache.delete(clean.id);
      const decks = new Map<string, boolean>();
      const follows = (deck: string) => {
        if (!decks.has(deck)) decks.set(deck, !host.configLayers(deck).some((l) => l.scheduler !== undefined));
        return decks.get(deck)!;
      };
      host.replayCards(
        host.engine.db
          .all(`SELECT c.*, d.name AS deck, i.type, i.created FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE i.type = ?`, clean.id)
          .filter((c) => follows(c.deck)),
      );
    }
  });
  host.typeCache.delete(def.id);
  return { type: clean, result: old ? "updated" : "created", assets, leftover };
}

// ------------------------------------------------------------ type assets

/** A type's asset files: name, size and content hash (never the bytes). */
export function typeAssets(host: TypeHost, id: string): AssetInfo[] {
  return listTypeAssets(host.engine.db, id);
}

/** One asset's bytes, or undefined. */
export function typeAsset(host: TypeHost, id: string, name: string): { bytes: Uint8Array; hash: string; size: number } | undefined {
  return readTypeAsset(host.engine.db, id, name);
}

/** The type's assets in their JSON form, `{ name: base64 }`. */
export function typeAssetData(host: TypeHost, id: string): Record<string, string> {
  return readTypeAssetData(host.engine.db, id);
}

/** The stored definition plus its assets as base64, the way packs, exports and the market carry it. */
export function typeWithAssets(host: TypeHost, id: string): CardTypeDef {
  const { updated: _u, builtin: _b, ...def } = host.engine.type(id) as CardTypeDef & { updated?: string; builtin?: boolean };
  const assets = host.engine.typeAssetData(id);
  return Object.keys(assets).length ? { ...def, assets } : def;
}

export function assetsDiffer(host: TypeHost, id: string, assets: Record<string, string>): boolean {
  return typeAssetsDiffer(host.engine.db, id, assets);
}

export function unchangedDelta(host: TypeHost, id: string): AssetDelta {
  return unchangedAssetDelta(host.engine.db, id);
}

/** Replaces a type's asset set with `assets`. */
export function writeAssets(host: TypeHost, id: string, assets: Record<string, string>): AssetDelta {
  return writeTypeAssets(host.engine.db, id, assets);
}

/** Restores a built-in type that was edited back to the shipped version. */
export function resetType(host: TypeHost, id: string) {
  const found = loadBuiltinTypes(host.builtinDir).find((t) => t.id === id);
  if (!found) throw new EtudeError(`"${id}" is not a built-in type`);
  const { def: shipped, assets } = splitAssets(found);
  host.tx(() => {
    host.engine.db.run("UPDATE types SET def = ?, builtin = 1, updated = ? WHERE id = ?", json(shipped), iso(), id);
    host.writeAssets(id, assets ?? {});
    host.reindexItems({ type: shipped });
  });
  host.typeCache.delete(id);
}

/** The items using a type (archived ones among them), with their cards and reviews: what deleting it with its items takes. */
export function typeUsage(host: TypeHost, id: string): { items: number; archived: number; cards: number; reviews: number } {
  const r = host.engine.db.get<{ items: number; archived: number; cards: number; reviews: number }>(
    `SELECT COUNT(*) AS items, COALESCE(SUM(i.archived), 0) AS archived,
       (SELECT COUNT(*) FROM cards c JOIN items j ON j.id = c.item_id WHERE j.type = ?) AS cards,
       (SELECT COUNT(*) FROM reviews r JOIN cards c ON c.id = r.card_id JOIN items j ON j.id = c.item_id WHERE j.type = ?) AS reviews
     FROM items i WHERE i.type = ?`,
    id,
    id,
    id,
  )!;
  return { items: r.items, archived: r.archived, cards: r.cards, reviews: r.reviews };
}

/** The decks holding a type's items (archived ones left out), most cards first. */
export function typeDecks(host: TypeHost, id: string): { deck: string; items: number; cards: number }[] {
  return host.engine.db
    .all<{ deck: string; items: number; cards: number }>(
      `SELECT d.name AS deck, COUNT(DISTINCT i.id) AS items, COUNT(c.id) AS cards
     FROM items i JOIN decks d ON d.id = i.deck_id LEFT JOIN cards c ON c.item_id = i.id
     WHERE i.type = ? AND i.archived = 0 GROUP BY d.name ORDER BY cards DESC, d.name`,
      id,
    )
    .map((r) => ({ deck: r.deck, items: r.items, cards: r.cards }));
}

/**
 * Deletes a custom type. Items using it (archived ones count) stop it, unless `items` deletes them
 * too, with their cards and review history. Returns what went with it.
 */
export function deleteType(host: TypeHost, id: string, opts: { items?: boolean } = {}): { items: number; cards: number; reviews: number } {
  const row = host.engine.db.get("SELECT builtin FROM types WHERE id = ?", id);
  if (row?.builtin) throw new EtudeError("built-in types can't be deleted");
  const used = host.engine.typeUsage(id);
  if (used.items && !opts.items)
    throw new EtudeError(`type "${id}" is used by ${used.items} item(s)${used.archived === used.items ? ", all archived" : used.archived ? `, ${used.archived} of them archived` : ""}`);
  host.tx(() => {
    // Cards, their attempts and reviews, and tags go with the items.
    if (opts.items) host.engine.db.run("DELETE FROM items WHERE type = ?", id);
    host.engine.db.run("DELETE FROM types WHERE id = ?", id);
    host.engine.db.run("DELETE FROM type_placement WHERE type_id = ?", id);
    host.engine.db.run("DELETE FROM type_assets WHERE type_id = ?", id);
  });
  host.typeCache.delete(id);
  host.engine.resetTypePrefs(id);
  return opts.items ? { items: used.items, cards: used.cards, reviews: used.reviews } : { items: 0, cards: 0, reviews: 0 };
}
