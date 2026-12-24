// Pack import/export, Anki package import, paid content filtering, and card-type asset storage helpers.
// Uses only VFS-supported node:fs operations and canonicalJson from ./util.ts.
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AnkiFormatError, openPackage } from "./anki/package.ts";
import { readCollection } from "./anki/collection.ts";
import { convertCollection, isSafeAnkiMediaName, type PlannedCard } from "./anki/convert.ts";
import { decodeAssets, hashBytes, type AssetInfo } from "./assets.ts";
import type { Db, Row } from "./db.ts";
import type { StudyScope } from "./engine-contracts.ts";
import type { QueueScope } from "./queue-source.ts";
import { EtudeError } from "./errors.ts";
import type { CardTypeDef, Deck, Item, Preset, PresetConfig, SchedulerDef } from "./model.ts";
import { MAX_MEDIA_BYTES, mediaType } from "./media.ts";
import { FSRS } from "./schedulers.ts";
import { validateTypeShape } from "./types.ts";
import { canonicalJson, deckParts, parse } from "./util.ts";

/** What saving a type's assets did. `files`/`bytes` describe the set that was saved. */
export interface AssetDelta {
  files: number;
  bytes: number;
  created: number;
  updated: number;
  unchanged: number;
  removed: number;
}

/** What the pack/import/export helpers need from the engine. */
export interface PackHost {
  db: Db;
  mediaDir: string;
  dayStartHour(): number;
  storeMedia(name: string, data: Uint8Array, opts?: { dryRun?: boolean; attachment?: boolean }): { url: string; path: string; created: boolean };
  saveScheduler(def: SchedulerDef): { result: "created" | "updated" | "unchanged"; scheduler: SchedulerDef };
  savePreset(p: Preset): Preset;
  preset(id: string): Preset;
  saveType(def: CardTypeDef): CardTypeDef;
  saveTypeReport(def: CardTypeDef): { type: CardTypeDef; result: "created" | "updated" | "unchanged"; assets: AssetDelta | null; leftover: { cards: number; reviews: number } | null };
  typeWithAssets(id: string): CardTypeDef;
  typeSchedulerLayer(typeId: string): Partial<PresetConfig> | null;
  ensureDeck(name: string): number;
  deckRow(nameOrId: string | number): Row;
  deckFromRow(r: Row): Deck;
  updateDeck(nameOrId: string | number, patch: Partial<Pick<Deck, "presetId" | "config" | "description" | "instructions" | "archived" | "icon">> & { name?: string }): unknown;
  setTagMeta(tag: string, meta: { instructions?: string; description?: string }): void;
  upsertItem(input: Partial<Item> & { id: string; type: string; deck: string; fields: Record<string, unknown> }, opts?: { ord?: number }): "created" | "updated" | "unchanged";
  scopeWhere(scope: StudyScope): QueueScope;
}

const iso = (d = new Date()) => d.toISOString();
const json = (v: unknown) => JSON.stringify(v ?? null);
const canonical = (value: unknown) => canonicalJson((typeof value === "string" ? JSON.parse(value) : value) ?? {});

// ------------------------------------------------------------ type assets

export const assetsChanged = (d: AssetDelta | null) => !!d && d.created + d.updated + d.removed > 0;

/** A loaded type split into the definition that's stored as JSON and its assets. */
export function splitAssets(t: CardTypeDef): { def: CardTypeDef; assets?: Record<string, string> } {
  const { assets, ...def } = t;
  return { def, assets };
}

/** A type's asset files: name, size and content hash (never the bytes). */
export function typeAssets(db: Db, id: string): AssetInfo[] {
  return db.all("SELECT name, size, hash FROM type_assets WHERE type_id = ? ORDER BY name", id).map((r) => ({ name: r.name, size: r.size, hash: r.hash }));
}

/** One asset's bytes, or undefined. */
export function typeAsset(db: Db, id: string, name: string): { bytes: Uint8Array; hash: string; size: number } | undefined {
  return db.get<{ bytes: Uint8Array; hash: string; size: number }>("SELECT bytes, hash, size FROM type_assets WHERE type_id = ? AND name = ?", id, name);
}

/** The type's assets in their JSON form, `{ name: base64 }`. */
export function typeAssetData(db: Db, id: string): Record<string, string> {
  return Object.fromEntries(db.all("SELECT name, bytes FROM type_assets WHERE type_id = ? ORDER BY name", id).map((r) => [r.name, Buffer.from(r.bytes).toString("base64")]));
}

export function assetsDiffer(db: Db, id: string, assets: Record<string, string>): boolean {
  const stored = new Map(db.all("SELECT name, hash FROM type_assets WHERE type_id = ?", id).map((r) => [r.name as string, r.hash as string]));
  const names = Object.keys(assets);
  if (names.length !== stored.size) return true;
  return names.some((n) => stored.get(n) !== hashBytes(Buffer.from(assets[n], "base64")));
}

export function unchangedDelta(db: Db, id: string): AssetDelta {
  const rows = typeAssets(db, id);
  return { files: rows.length, bytes: rows.reduce((n, r) => n + r.size, 0), created: 0, updated: 0, unchanged: rows.length, removed: 0 };
}

/** Replaces a type's asset set with `assets`. */
export function writeAssets(db: Db, id: string, assets: Record<string, string>): AssetDelta {
  const stored = new Map(db.all("SELECT name, hash FROM type_assets WHERE type_id = ?", id).map((r) => [r.name as string, r.hash as string]));
  const delta: AssetDelta = { files: 0, bytes: 0, created: 0, updated: 0, unchanged: 0, removed: 0 };
  for (const [name, bytes] of decodeAssets(assets)) {
    const hash = hashBytes(bytes);
    delta.files++;
    delta.bytes += bytes.length;
    const prev = stored.get(name);
    stored.delete(name);
    if (prev === hash) {
      delta.unchanged++;
      continue;
    }
    db.run(
      "INSERT INTO type_assets (type_id, name, hash, size, bytes) VALUES (?, ?, ?, ?, ?) ON CONFLICT(type_id, name) DO UPDATE SET hash = excluded.hash, size = excluded.size, bytes = excluded.bytes",
      id,
      name,
      hash,
      bytes.length,
      bytes,
    );
    if (prev === undefined) delta.created++;
    else delta.updated++;
  }
  for (const name of stored.keys()) {
    db.run("DELETE FROM type_assets WHERE type_id = ? AND name = ?", id, name);
    delta.removed++;
  }
  return delta;
}

// ------------------------------------------------------------- packs

/**
 * A pack can carry its own images: a field whose whole value is a base64 `data:` URL of a media
 * type is copied into the collection's media and replaced by its `/media/...` URL.
 */
function unpackMedia(
  storeMedia: PackHost["storeMedia"],
  fields: Record<string, unknown>,
  dryRun: boolean,
): Record<string, unknown> {
  let out = fields;
  for (const [k, v] of Object.entries(fields)) {
    const m = typeof v === "string" ? /^data:([\w.+-]+\/[\w.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(v) : null;
    if (!m) continue;
    const ext = Object.entries({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg", "image/avif": "avif", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav", "video/mp4": "mp4", "video/webm": "webm" }).find(([mime]) => mime === m[1])?.[1];
    if (!ext) continue;
    if (out === fields) out = { ...fields };
    out[k] = storeMedia(`${k}.${ext}`, Buffer.from(m[2], "base64"), { dryRun }).url;
  }
  return out;
}

// Anki templates can also point to fonts that arrived alongside their images.
function packExtension(name: string) {
  return mediaType(name)?.extension ?? /\.(?:ttf|otf|woff2?)$/i.exec(name)?.[0].toLowerCase();
}

// Attach each referenced local file once. Anki filenames are collection-specific,
// so the exported copy uses content-addressed URLs even for those files.
function packMedia(mediaDir: string, include: boolean) {
  const files: Record<string, string> = {};
  const urls = new Map<string, string>();
  function resolveUrl(url: string, dir: string, encoded: string) {
    const cached = urls.get(url);
    if (cached) return cached;
    let name: string;
    try {
      name = decodeURIComponent(encoded);
    } catch {
      return url;
    }
    if (!isSafeAnkiMediaName(name) || name.includes(":")) return url;
    const extension = packExtension(name);
    if (!extension) return url;
    const parent = join(mediaDir, dir);
    const path = join(parent, name);
    if (!existsSync(parent) || !lstatSync(parent).isDirectory() || !existsSync(path) || !lstatSync(path).isFile()) return url;
    const data = readFileSync(path);
    if (!data.byteLength || data.byteLength > MAX_MEDIA_BYTES) throw new EtudeError("invalid media size for " + name);
    const key = hashBytes(data) + extension;
    if (dir === "files" && name !== key) throw new EtudeError("media content does not match " + name);
    files[key] ??= data.toString("base64");
    const local = "/media/files/" + key;
    urls.set(url, local);
    return local;
  }
  function attach(text: string): string {
    if (!include || !text.includes("/media/")) return text;
    return text.replace(/(^|[\s"'(=])(\/media\/(files|anki)\/([A-Za-z0-9_~%!*'().-]+\.[a-zA-Z0-9]+))(?![\w./-])/g, (match, before, url, dir, name) => {
      if (dir === "files" && !/^[a-f0-9]{64}\.[a-z0-9]+$/.test(name)) return match;
      return before + resolveUrl(url, dir, name);
    });
  }
  function attachRef(ref: unknown): void {
    if (!include || typeof ref !== "string") return;
    const m = /^media:files\/([a-f0-9]{64}\.[a-z0-9]+)$/.exec(ref);
    if (!m) return;
    resolveUrl("/media/files/" + m[1], "files", m[1]);
  }
  return { files, attach, attachRef };
}

function importPackMedia(store: PackHost["storeMedia"], files: Record<string, string> | undefined, dryRun: boolean) {
  if (files === undefined) return;
  for (const [name, encoded] of Object.entries(files)) {
    const extension = packExtension(name);
    if (!/^[a-f0-9]{64}\.[a-z0-9]+$/.test(name) || !extension) throw new EtudeError("invalid pack media name");
    if (!encoded || encoded.length % 4 || encoded.length > Math.ceil(MAX_MEDIA_BYTES / 3) * 4 || !/^[a-zA-Z0-9+/]*={0,2}$/.test(encoded)) {
      throw new EtudeError("invalid pack media data for " + name);
    }
    const data = Buffer.from(encoded, "base64");
    if (hashBytes(data) + extension !== name) throw new EtudeError("media content does not match " + name);
    store(name, data, { dryRun, attachment: true });
  }
}

type PackMetadata = { name: string; description?: string; instructions?: string };
interface PackEnvelope {
  etude: "pack/1";
  presets?: (Pick<Preset, "id"> & Partial<Preset>)[];
  decks?: (PackMetadata & { preset?: string | null; config?: Deck["config"] })[];
  schedulers?: SchedulerDef[];
  types?: CardTypeDef[];
  items?: (Pick<Item, "id" | "type" | "deck"> & Partial<Item>)[];
  tags?: (string | PackMetadata)[];
  assets?: Record<string, unknown>[];
  mediaFiles?: Record<string, string>;
}

function plainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// Check wire shapes before opening a transaction. Domain validators still own definitions and field values.
function checkPackEnvelope(pack: unknown): asserts pack is PackEnvelope {
  if (!plainObject(pack) || pack.etude !== "pack/1") throw new EtudeError('not an Etude pack (expected "etude": "pack/1")');
  const optionalText = (v: unknown) => v === undefined || typeof v === "string";
  const strings = (v: unknown) => Array.isArray(v) && v.every((s) => typeof s === "string");
  if (pack.mediaFiles !== undefined && (!plainObject(pack.mediaFiles) || !strings(Object.values(pack.mediaFiles)))) {
    throw new EtudeError("mediaFiles must map names to data");
  }
  for (const key of ["presets", "decks", "schedulers", "types", "assets", "items", "tags"] as const) {
    const list = pack[key];
    if (list === undefined) continue;
    if (!Array.isArray(list)) throw new EtudeError(`${key} must be an array`);
    for (const [i, value] of (list as unknown[]).entries()) {
      if (key === "tags" && typeof value === "string") continue;
      if (!plainObject(value)) throw new EtudeError(`${key}[${i}] must be an object`);
      if (key === "types") {
        const errors = validateTypeShape(value);
        if (errors.length) throw new EtudeError(`invalid type at types[${i}]: ${errors.join("; ")}`);
      }
      if ((key === "tags" || key === "decks") &&
          (typeof value.name !== "string" || !optionalText(value.description) || !optionalText(value.instructions))) {
        throw new EtudeError(`${key}[${i}] must have a name and optional text description and instructions`);
      }
      if ((key === "presets" || key === "decks") && value.config !== undefined && !plainObject(value.config)) {
        throw new EtudeError(`${key}[${i}].config must be an object`);
      }
      if (key === "presets" && (typeof value.id !== "string" || !optionalText(value.name))) throw new EtudeError(`invalid presets[${i}]`);
      if (key === "decks" && value.preset !== null && !optionalText(value.preset)) throw new EtudeError(`invalid decks[${i}].preset`);
      if (key === "items" && (typeof value.id !== "string" || typeof value.type !== "string" || typeof value.deck !== "string" ||
          (value.fields !== undefined && !plainObject(value.fields)) || (value.tags !== undefined && !strings(value.tags)) ||
          !optionalText(value.source) || !optionalText(value.notes) || (value.archived !== undefined && typeof value.archived !== "boolean"))) {
        throw new EtudeError(`import failed: invalid items[${i}]`);
      }
    }
  }
}

/** `ids` imports some of the pack's items under another id (pack id → id here); the Market uses it for ids Sync deleted. */
export function importPack(host: PackHost, pack: unknown, opts: { dryRun?: boolean; ids?: Record<string, string> } = {}) {
  checkPackEnvelope(pack);
  const idOf = (id: string) => (opts.ids && typeof id === "string" && Object.hasOwn(opts.ids, id) ? opts.ids[id] : id);
  const addedMedia: string[] = [];
  const store: PackHost["storeMedia"] = (name, data, options) => {
    const file = host.storeMedia(name, data, options);
    if (file.created && !options?.dryRun) addedMedia.push(file.path);
    return file;
  };
  const report = {
    presets: 0,
    decks: 0,
    schedulers: { created: 0, updated: 0, unchanged: 0 },
    types: { created: 0, updated: 0, unchanged: 0 },
    /** Asset files the pack's types carry, and what importing did with them. */
    assets: { files: 0, bytes: 0, created: 0, updated: 0, unchanged: 0, removed: 0 } as AssetDelta,
    items: { created: 0, updated: 0, unchanged: 0 },
    cardsCreated: 0,
    tags: 0,
    errors: [] as string[],
  };
  const run = () => {
    importPackMedia(store, pack.mediaFiles, !!opts.dryRun);
    // Schedulers first: presets and decks may name them.
    for (const sc of pack.schedulers ?? []) report.schedulers[host.saveScheduler(sc).result]++;
    for (const p of pack.presets ?? []) {
      host.savePreset({ id: p.id, name: p.name ?? p.id, config: p.config ?? {} });
      report.presets++;
    }
    for (const t of pack.types ?? []) {
      const r = host.saveTypeReport(t);
      report.types[r.result]++;
      if (r.assets) for (const k of Object.keys(report.assets) as (keyof AssetDelta)[]) report.assets[k] += r.assets[k];
    }
    for (const d of pack.decks ?? []) {
      host.ensureDeck(d.name);
      const patch: Parameters<PackHost["updateDeck"]>[1] = {};
      if (d.preset !== undefined) patch.presetId = d.preset;
      if (d.config !== undefined) patch.config = d.config;
      if (d.description !== undefined) patch.description = d.description;
      if (d.instructions !== undefined) patch.instructions = d.instructions;
      host.updateDeck(d.name, patch);
      report.decks++;
    }
    for (const t of pack.tags ?? []) {
      if (typeof t === "string") host.setTagMeta(t, {});
      else host.setTagMeta(t.name, t);
      report.tags++;
    }
    const base = (host.db.get("SELECT COALESCE(MAX(ord), 0) AS n FROM items")!.n as number) + 1;
    (pack.items ?? []).forEach((it, i) => {
      try {
        const fields = unpackMedia(store, it.fields ?? {}, !!opts.dryRun);
        const r = host.upsertItem({ id: idOf(it.id), type: it.type, deck: it.deck, fields, tags: it.tags ?? [], source: it.source ?? "", notes: it.notes ?? "", archived: !!it.archived }, { ord: base + i });
        report.items[r]++;
      } catch (e) {
        report.errors.push(`${it.id}: ${(e as Error).message}`);
      }
    });
    if (report.errors.length) throw new EtudeError(`import failed:\n${report.errors.join("\n")}`);
  };
  try {
    if (opts.dryRun) host.db.dryRunTx(run);
    else host.db.savepoint(() => {
      // Pack writes only append or carry existing card rows. Count the new rowids once, including type changes.
      const last = host.db.get<{ id: number }>("SELECT COALESCE(MAX(id), 0) AS id FROM cards")!.id;
      run();
      report.cardsCreated = host.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM cards WHERE id > ?", last)!.n;
    });
  } catch (e) {
    for (const path of addedMedia) rmSync(path, { force: true });
    throw e;
  }
  return report;
}

function ankiImportError(e: unknown, label = "invalid Anki package"): EtudeError {
  if (e instanceof EtudeError) return e;
  if (e instanceof AnkiFormatError) return new EtudeError(`${label}: ${e.message}`, 400);
  if (e instanceof SyntaxError) return new EtudeError(`${label}: corrupt collection metadata`, 400);
  const err = e as { code?: unknown; errcode?: unknown; message?: unknown } | null;
  const code = typeof err?.code === "string" ? err.code : "";
  const msg = String(err?.message ?? "");
  if (code.startsWith("ERR_SQLITE") || typeof err?.errcode === "number" || /sqlite|no such (table|column)|malformed|not a database/i.test(msg)) {
    return new EtudeError(`${label}: unreadable SQLite collection`, 400);
  }
  if (/^E[A-Z0-9]+$/.test(code)) return new EtudeError(`failed to write Anki media (${code})`, 400);
  const safe = msg.replace(/(?:\/[^\s'"]+|[A-Za-z]:\\[^\s'"]+)/g, "<path>").trim();
  return new EtudeError(safe ? `${label}: ${safe}` : label, 400);
}

/**
 * Imports an Anki package (.apkg/.colpkg, current or legacy format). Items are keyed by note guid,
 * so importing the same file again updates content instead of duplicating it; cards that already
 * have history keep their scheduling.
 */
export function importAnki(host: PackHost, source: string | Buffer, opts: { dryRun?: boolean; scheduling?: boolean; deckPrefix?: string } = {}) {
  let buf: Buffer;
  if (typeof source === "string") {
    try {
      buf = readFileSync(source);
    } catch (e) {
      const code = typeof (e as { code?: unknown } | null)?.code === "string" ? (e as { code: string }).code : "";
      throw new EtudeError(code ? `could not read Anki package (${code})` : "could not read Anki package", 400);
    }
  } else {
    buf = source;
  }
  if (!buf?.length) throw new EtudeError("the Anki package is empty");
  let pkg;
  try {
    pkg = openPackage(buf);
  } catch (e) {
    throw ankiImportError(e, "not an Anki package");
  }
  let collection;
  try {
    collection = readCollection(pkg.collection);
  } catch (e) {
    throw ankiImportError(e);
  }
  const scheduling = opts.scheduling !== false;
  let prefix: string | undefined;
  if (opts.deckPrefix !== undefined && opts.deckPrefix.trim() !== "") {
    if (opts.deckPrefix.includes("\u0000")) throw new EtudeError("deck prefix cannot contain NUL bytes");
    const parts = deckParts(opts.deckPrefix);
    if (!parts.length) throw new EtudeError(`invalid deck prefix "${opts.deckPrefix.trim()}"`);
    prefix = parts.join("::");
    if (prefix.length > 500) throw new EtudeError("deck prefix is too long (at most 500 characters)");
  }
  let plan;
  try {
    plan = convertCollection(collection, { deckPrefix: prefix, scheduling, media: pkg.media, dayStartHour: host.dayStartHour() });
  } catch (e) {
    throw ankiImportError(e);
  }

  const report = {
    format: pkg.format,
    dryRun: !!opts.dryRun,
    scheduling,
    types: { created: 0, updated: 0, unchanged: 0 },
    presets: { created: 0, updated: 0, unchanged: 0 },
    decks: 0,
    items: { created: 0, updated: 0, unchanged: 0 },
    cards: 0,
    reviews: 0,
    /** What the package held, before de-duplication (useful in a dry run). */
    read: { notes: plan.notes, cards: plan.cardsRead, reviews: plan.reviewsRead },
    media: { files: plan.media.length, bytes: 0 },
    skipped: plan.skipped,
  };

  const cardsByItem = new Map<string, PlannedCard[]>();
  for (const c of plan.cards) {
    const list = cardsByItem.get(c.itemId) ?? [];
    list.push(c);
    cardsByItem.set(c.itemId, list);
  }

  const run = () => {
    for (const p of plan.presets) {
      const existed = host.db.get<{ name: string; config: string }>("SELECT name, config FROM presets WHERE id = ?", p.id);
      if (existed && existed.name === p.name && canonical(existed.config) === canonical(p.config)) {
        report.presets.unchanged++;
        continue;
      }
      host.savePreset({ id: p.id, name: p.name, config: p.config });
      if (existed) report.presets.updated++;
      else report.presets.created++;
    }
    for (const t of plan.types) {
      const existed = host.db.get("SELECT def FROM types WHERE id = ?", t.id);
      const saved = host.saveType(t);
      if (!existed) report.types.created++;
      else if (existed.def === json(saved)) report.types.unchanged++;
      else report.types.updated++;
    }
    for (const d of plan.decks) {
      host.ensureDeck(d.name);
      const patch: { presetId?: string; description?: string } = {};
      if (d.presetId) patch.presetId = d.presetId;
      if (d.description) patch.description = d.description;
      host.updateDeck(d.name, patch);
      report.decks++;
    }
    const base = (host.db.get("SELECT COALESCE(MAX(ord), 0) AS n FROM items")!.n as number) + 1;
    plan.items.forEach((it, i) => {
      const r = host.upsertItem({ id: it.id, type: it.type, deck: it.deck, fields: it.fields, tags: it.tags, source: it.source }, { ord: base + i });
      report.items[r]++;
      for (const card of cardsByItem.get(it.id) ?? []) {
        const row = host.db.get<{ id: number; reviewed: number }>(
          "SELECT id, (SELECT COUNT(*) FROM reviews WHERE card_id = cards.id) AS reviewed FROM cards WHERE item_id = ? AND face = ?",
          it.id,
          card.face,
        );
        // A face the note no longer qualifies for (an unused cloze, an unfilled optional reverse).
        if (!row) continue;
        report.cards++;
        // Already studied here: keep the learner's progress rather than Anki's old state.
        if (row.reviewed > 0) continue;
        host.db.run(
          "UPDATE cards SET state = ?, due = ?, stability = ?, difficulty = ?, elapsed_days = ?, scheduled_days = ?, reps = ?, lapses = ?, learning_steps = ?, last_review = ?, suspended = ?, buried_until = ? WHERE id = ?",
          card.state,
          card.due,
          card.stability,
          card.difficulty,
          card.elapsedDays,
          card.scheduledDays,
          card.reps,
          card.lapses,
          card.learningSteps,
          card.lastReview,
          Number(card.suspended),
          card.buriedUntil,
          row.id,
        );
        for (const rev of card.reviews) {
          const res = host.db.run(
            "INSERT INTO reviews (card_id, ts, rating, state, card_before, due_after, duration_ms, practice) SELECT ?, ?, ?, ?, ?, ?, ?, 0 WHERE NOT EXISTS (SELECT 1 FROM reviews WHERE card_id = ? AND ts = ?)",
            row.id,
            rev.ts,
            rev.rating,
            rev.stateBefore,
            rev.cardBefore,
            rev.dueAfter,
            rev.durationMs,
            row.id,
            rev.ts,
          );
          report.reviews += Number(res.changes);
        }
      }
    });
  };

  // SQLite can't roll files back. Keep replaced files beside the import until the database commits.
  let staging: string | undefined;
  const undo: (() => void)[] = [];
  try {
    host.db[opts.dryRun ? "dryRunTx" : "savepoint"](() => {
      run();
      if (!opts.dryRun && plan.media.length) {
        const dir = join(host.mediaDir, "anki");
        mkdirSync(dir, { recursive: true });
        if (!lstatSync(dir).isDirectory()) throw new EtudeError("the Anki media folder must be a directory");
        staging = mkdtempSync(join(dir, ".import-"));
      }
      for (const m of plan.media) {
        if (!isSafeAnkiMediaName(m.name)) throw new EtudeError("unsafe Anki media file name");
        const data = m.load();
        report.media.bytes += data.length;
        if (!staging) continue;
        const file = join(host.mediaDir, m.target);
        const temp = join(staging, "next");
        writeFileSync(temp, data);
        let existed = false;
        if (existsSync(file)) {
          if (!lstatSync(file).isFile()) throw new EtudeError(`can't replace Anki media "${m.name}"`);
          const backup = join(staging, String(undo.length));
          renameSync(file, backup);
          undo.push(() => renameSync(backup, file));
          existed = true;
        }
        renameSync(temp, file);
        if (!existed) undo.push(() => rmSync(file, { force: true }));
      }
    });
    undo.length = 0;
  } catch (e) {
    for (const restore of undo.reverse()) {
      try { restore(); } catch {}
    }
    undo.length = 0;
    throw ankiImportError(e);
  } finally {
    if (staging) {
      try { rmSync(staging, { recursive: true, force: true }); } catch {}
    }
  }
  return report;
}

/**
 * What bought decks put in this collection (the Market's install records): their item ids, and the card types that
 * came only with them. Paid content stays out of exports, publishing and sharing; it reaches the buyer's other
 * devices through Sync. Records from before item ids were kept fall back to the decks they installed.
 */
export function paidContent(db: Db): { items: Set<string>; types: Set<string> } {
  type Installed = { kind: string; items?: string[]; ids?: string[]; types?: string[] };
  const installed = db.setting<{ installed?: Record<string, Installed> }>("market", {}).installed ?? {};
  const items = new Set<string>();
  const types = new Set<string>();
  for (const [id, rec] of Object.entries(installed)) {
    if (!id.startsWith("paid-") || rec?.kind !== "deck") continue;
    if (Array.isArray(rec.items)) for (const x of rec.items) items.add(String(x));
    else
      for (const top of rec.ids ?? []) {
        const name = String(top);
        const prefix = `${name}::`;
        for (const r of db.all("SELECT i.id FROM items i JOIN decks d ON d.id = i.deck_id WHERE d.name = ? OR substr(d.name, 1, length(?)) = ?", name, prefix, prefix)) items.add(r.id as string);
      }
    for (const t of rec.types ?? []) types.add(String(t));
  }
  // A type the person also uses for their own items stays exportable.
  for (const t of [...types]) if (db.all("SELECT id FROM items WHERE type = ?", t).some((r) => !items.has(r.id as string))) types.delete(t);
  return { items, types };
}

export function exportPack(host: PackHost, scope: StudyScope & { name?: string; includeMedia?: boolean } = {}) {
  const { where, params } = host.scopeWhere(scope);
  const paid = paidContent(host.db);
  // A type can currently generate zero faces. Only a card search requires a matching card.
  const cardJoin = scope.query?.trim() ? "JOIN" : "LEFT JOIN";
  const all = host.db.all(
    `SELECT DISTINCT i.*, d.name AS deck FROM items i JOIN decks d ON d.id = i.deck_id ${cardJoin} cards c ON i.id = c.item_id WHERE ${where.replace("c.suspended = 0", "1")} ORDER BY i.ord`,
    ...params,
  );
  const items = all.filter((i) => !paid.items.has(i.id));
  const withheld = all.length - items.length;
  const deckNames = new Set<string>();
  for (const it of items) {
    const p = deckParts(it.deck);
    for (let i = 1; i <= p.length; i++) deckNames.add(p.slice(0, i).join("::"));
  }
  const decks = [...deckNames].sort().map((n) => host.deckFromRow(host.deckRow(n)));
  const presetIds = new Set(decks.map((d) => d.presetId).filter(Boolean) as string[]);
  const typeIds = new Set(items.map((i) => i.type));
  const custom = host.db.all("SELECT id FROM types WHERE builtin = 0").filter((t) => typeIds.has(t.id) && !paid.types.has(t.id)).map((t) => host.typeWithAssets(t.id));
  // Script schedulers the exported decks, presets or types use, unless they ship with Etude unchanged.
  const schedulerIds = new Set(
    [...decks.map((d) => d.config.scheduler), ...[...presetIds].map((id) => host.preset(id).config.scheduler), ...[...typeIds].map((id) => host.typeSchedulerLayer(id)?.scheduler)].filter(
      (x): x is string => !!x && x !== FSRS,
    ),
  );
  const schedulers = host.db.all("SELECT id, def FROM schedulers WHERE builtin = 0").filter((r) => schedulerIds.has(r.id)).map((r) => parse(r.def, {}));
  const { files, attach, attachRef } = packMedia(host.mediaDir, scope.includeMedia !== false);
  for (const d of decks) {
    attachRef(d.config.skin);
    attachRef(d.config.skinBundle?.card);
    attachRef(d.config.skinBundle?.square);
    attachRef(d.config.skinBundle?.banner);
  }
  const tagSet = new Set(items.flatMap((i) => parse<string[]>(i.tags, [])));
  const tags = host.db.all("SELECT * FROM tag_meta").filter((t) => tagSet.has(t.tag) && (t.instructions || t.description));
  return {
    etude: "pack/1",
    name: scope.name ?? scope.deck ?? "Etude export",
    exported: iso(),
    presets: [...presetIds].map((id) => host.preset(id)),
    decks: decks.map((d) => ({ name: d.name, ...(d.presetId ? { preset: d.presetId } : {}), ...(Object.keys(d.config).length ? { config: d.config } : {}), description: attach(d.description), instructions: d.instructions })),
    tags: tags.map((t) => ({ name: t.tag, instructions: t.instructions, description: t.description })),
    ...(schedulers.length ? { schedulers } : {}),
    types: custom.map((type) => ({
      ...type,
      ...(type.prepare && { prepare: attach(type.prepare) }),
      template: {
        ...type.template,
        html: attach(type.template.html),
        ...(type.template.css && { css: attach(type.template.css) }),
        ...(type.template.js && { js: attach(type.template.js) }),
      },
    })),
    // Items of decks bought on the Market are left out; the count says so.
    ...(withheld ? { meta: { withheld: { paidItems: withheld } } } : {}),
    items: items.map((i) => ({ id: i.id, type: i.type, deck: i.deck, tags: parse(i.tags, []), fields: parse(attach(i.fields), {}), source: attach(i.source), notes: attach(i.notes), ...(i.archived ? { archived: true } : {}) })),
    ...(Object.keys(files).length ? { mediaFiles: files } : {}),
  };
}
