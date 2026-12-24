// Media storage, image occlusion import, unused media discovery/pruning, and drawing answer files.
// Uses only VFS-supported node:fs operations so the browser/WASM bundle shares the exact same code.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "./db.ts";
import { EtudeError } from "./errors.ts";
import { collectFileNames, MAX_MEDIA_BYTES, mediaType } from "./media.ts";
import { imagePixels, normalizeBoxes, OcclusionError } from "./occlusion.ts";
import { mediaDeleted } from "./sync/log.ts";
import { deckParts } from "./util.ts";

/** What the media helpers need from the engine. */
export interface MediaHost {
  db: Db;
  mediaDir: string;
  writeItem(input: { id: string; type: string; deck: string; fields: Record<string, unknown>; tags?: string[]; source?: string }, opts: { createOnly: boolean }): "created" | "updated" | "unchanged";
  mediaMentions(needles: string[], look: (text: string) => void): boolean;
}

/** A media file's bytes ("files/<sha>.<ext>"), or null when it isn't here or the path leaves the media folder. */
export function readMediaFile(mediaDir: string, file: string): Uint8Array | null {
  const full = resolve(mediaDir, file);
  if (!full.startsWith(resolve(mediaDir) + sep) || !existsSync(full)) return null;
  return readFileSync(full);
}

/** Validate and address bytes without touching the filesystem. */
export function planMedia(name: string, data: Uint8Array, opts: { attachment?: boolean } = {}) {
  if (typeof name !== "string" || !name.trim()) throw new EtudeError("a media filename is required");
  const type = mediaType(name) ?? (opts.attachment ? {
    mime: "application/octet-stream", kind: "document" as const,
    extension: /\.[a-z0-9]{1,10}$/i.exec(name)?.[0].toLowerCase() ?? ".bin",
  } : null);
  if (!type) throw new EtudeError("unsupported media type; choose an image, audio, video or PDF file");
  if (!data.byteLength) throw new EtudeError("the media file is empty");
  if (data.byteLength > MAX_MEDIA_BYTES) throw new EtudeError("media files must be 100 MiB or smaller");
  const hash = createHash("sha256").update(data).digest("hex");
  const file = `files/${hash}${type.extension}`;
  return { type, hash, file };
}

/** Copies media into the collection. Identical content shares one file. */
export function storeMedia(mediaDir: string, name: string, data: Uint8Array, opts: { dryRun?: boolean; attachment?: boolean } = {}) {
  const { type, hash, file } = planMedia(name, data, opts);
  const path = join(mediaDir, file);
  const created = !existsSync(path);
  if (created && !opts.dryRun) {
    mkdirSync(dirname(path), { recursive: true });
    const temp = join(dirname(path), `.${hash}-${randomUUID()}.tmp`);
    try {
      writeFileSync(temp, data, { flag: "wx" });
      renameSync(temp, path);
    } finally {
      rmSync(temp, { force: true });
    }
  }
  return { name: basename(name), file, path, url: `/media/${file}`, mime: type.mime, kind: type.kind, bytes: data.byteLength, created, dryRun: !!opts.dryRun };
}

/** Reads a local media file path or file:// URL, validating type and size. */
export function readLocalMedia(input: string): { path: string; data: Buffer } {
  if (typeof input !== "string" || !input.trim()) throw new EtudeError("a media file path is required");
  let path = input.trim();
  if (path.startsWith("file:")) {
    try { path = fileURLToPath(path); } catch { throw new EtudeError("invalid local file URL"); }
  }
  if (path.startsWith("~/")) path = join(homedir(), path.slice(2));
  path = resolve(path);
  if (!mediaType(path)) throw new EtudeError("unsupported media type; choose an image, audio, video or PDF file");
  let data: Buffer;
  try {
    const stat = statSync(path);
    if (!stat.isFile()) throw new EtudeError("the media path must point to a file");
    if (stat.size > MAX_MEDIA_BYTES) throw new EtudeError("media files must be 100 MiB or smaller");
    data = readFileSync(path);
  } catch (e) {
    if (e instanceof EtudeError) throw e;
    const code = (e as NodeJS.ErrnoException).code;
    throw new EtudeError(code === "ENOENT" ? `media file not found: ${path}` : `couldn't read media file: ${path}`, code === "ENOENT" ? 404 : 400);
  }
  return { path, data };
}

/** Imports a local file or file URL; the source is left intact. */
export function importMedia(mediaDir: string, input: string, opts: { dryRun?: boolean } = {}) {
  const { path, data } = readLocalMedia(input);
  return storeMedia(mediaDir, basename(path), data, opts);
}

/**
 * Creates (or updates) an image occlusion item in one step: copies the image into media when it's
 * a local path, converts pixel boxes to fractions, then saves the item. `image` may also be an
 * existing `/media/...` URL. Dry runs store nothing.
 */
export function addOcclusion(
  host: MediaHost,
  input: { image: string; boxes: unknown[]; deck: string; id?: string; px?: boolean; mode?: string; header?: string; extra?: string; tags?: string[]; source?: string; upsert?: boolean },
  opts: { dryRun?: boolean } = {},
) {
  if (!input || typeof input !== "object") throw new EtudeError("expected an object");
  if (typeof input.deck !== "string" || !input.deck.trim()) throw new EtudeError("a deck is required");
  if (!Array.isArray(input.boxes) || !input.boxes.length) throw new EtudeError("at least one box is required");
  if (input.mode !== undefined && input.mode !== "hide-all" && input.mode !== "hide-one") throw new EtudeError('mode must be "hide-all" or "hide-one"');
  const image = String(input.image ?? "").trim();
  if (!image) throw new EtudeError("an image is required");
  let url: string;
  let bytes: Buffer;
  let media: ReturnType<typeof storeMedia> | null = null;
  if (image.startsWith("/media/")) {
    const full = resolve(host.mediaDir, image.slice("/media/".length));
    if (!full.startsWith(resolve(host.mediaDir) + sep) || !existsSync(full)) throw new EtudeError(`no media file at ${image}`, 404);
    url = image;
    bytes = readFileSync(full);
  } else {
    const local = readLocalMedia(image);
    if (mediaType(local.path)?.kind !== "image") throw new EtudeError("the occlusion image must be an image file");
    media = storeMedia(host.mediaDir, basename(local.path), local.data, { dryRun: true });
    url = media.url;
    bytes = local.data;
  }
  let boxes;
  try {
    boxes = normalizeBoxes(input.boxes, input.px ? { px: imagePixels(bytes, image) } : {});
  } catch (e) {
    if (e instanceof OcclusionError) throw new EtudeError(e.message);
    throw e;
  }
  const fields: Record<string, unknown> = { image: url, boxes };
  if (input.mode && input.mode !== "hide-all") fields.mode = input.mode;
  if (input.header) fields.header = input.header;
  if (input.extra) fields.extra = input.extra;
  const id = input.id || `${deckParts(input.deck).map((p) => p.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")).filter(Boolean).join(".") || "occlusion"}.io-${createHash("sha256").update(url).digest("hex").slice(0, 8)}`;
  const item = { id, type: "occlusion", deck: input.deck, fields, tags: input.tags ?? [], source: input.source ?? "" };
  const run = () => {
    // ensureDeck runs before the item comparison. A conflict must not create a different destination.
    if (!input.upsert && host.db.get(
      "SELECT 1 FROM items i JOIN decks d ON d.id=i.deck_id WHERE i.id=? AND d.name <> ? COLLATE NOCASE",
      id, deckParts(input.deck).join("::"),
    )) throw new EtudeError(`item "${id}" already exists with different content; pass upsert to update it`, 409);
    const result = host.writeItem(item, { createOnly: !input.upsert });
    const cards = host.db.all<{ face: string }>("SELECT face FROM cards WHERE item_id = ? ORDER BY id", id).map((c) => ({ face: c.face, label: boxes.filter((b) => (b.group || b.id) === c.face).map((b) => b.label).filter(Boolean).join(" / ") }));
    if (media && !opts.dryRun) media = storeMedia(host.mediaDir, media.name, bytes);
    return { result, cards };
  };
  const { result, cards } = opts.dryRun ? host.db.dryRunTx(run) : host.db.savepoint(run);
  return { result, id, image: url, media: media ? { file: media.file, bytes: media.bytes, created: media.created } : null, boxes, cards, selfGraded: cards.filter((c) => !c.label).map((c) => c.face), dryRun: !!opts.dryRun };
}

/**
 * Which of these media files (paths inside the media folder) something here names: any row of the collection,
 * or a page, Markdown or web file in a folder the Notebook opens (its trash too). Null while one of those
 * folders can't be read (a drive not plugged in): its pages are unknown, so nothing may count as unused.
 */
export function mediaInUse(host: MediaHost, files: string[]): ((file: string) => boolean) | null {
  const exts = new Set(files.map((f) => extname(f).slice(1).toLowerCase()).filter(Boolean));
  const named = new Set<string>();
  // A file in a folder of its own also counts when something names that folder, one above it, or a file in it: the
  // literal path after `media/`, up to where a template or script goes on building it (`img/${piece}.webp`), gives
  // the folder. Not `files/` or `anki/`, where every page or card names its files one by one.
  const FLAT = new Set(["files", "anki"]);
  const above = (file: string) => {
    const parts = file.split(/[\\/]/).slice(0, -1);
    if (!parts.length || FLAT.has(parts[0])) return [];
    return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
  };
  const deep = files.some((f) => above(f).length);
  const namedFolders = new Set<string>();
  const PATH = /media\/([^"'`<>()\s$\\{}|?#*]+)/g;
  const look = (text: string) => {
    collectFileNames(text, exts, named);
    if (!deep || !text.includes("media/")) return;
    for (const m of text.matchAll(PATH)) {
      let p = m[1];
      try { p = decodeURIComponent(p); } catch {}
      const folder = p.slice(0, p.lastIndexOf("/") + 1).replace(/\/+$/, "");
      if (folder && !FLAT.has(folder.split("/")[0])) namedFolders.add(folder);
    }
  };
  const tables = host.db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map((t) => t.name);
  // Sync's own tables are most of a synced collection and say nothing new: its registers hold the same values
  // as the rows above, its events are the change history, and its media copies are encrypted; its lists of
  // media files (hashes on disk, the version last in step, the keys a sync still has to look at) name every
  // file it knows. The names of the media files it keeps still count.
  const skip = new Set(["sync_registers", "sync_events", "sync_media_hashes", "sync_media_seen", "sync_dirty", "sync_blobs.bytes"]);
  for (const t of tables) {
    if (skip.has(t)) continue;
    const cols = host.db.all<{ name: string }>(`SELECT name FROM pragma_table_info(?)`, t).map((c) => c.name).filter((c) => !skip.has(`${t}.${c}`));
    if (!cols.length) continue;
    const list = cols.map((c) => `"${c.replace(/"/g, '""')}"`).join(", ");
    for (const row of host.db.sql.prepare(`SELECT ${list} FROM "${t.replace(/"/g, '""')}"`).all() as Record<string, unknown>[])
      for (const v of Object.values(row)) {
        if (typeof v === "string") look(v);
        else if (v instanceof Uint8Array) look(Buffer.from(v).toString("latin1"));
      }
  }
  // Pages, Markdown and web files in the folders the Notebook opens show the collection's media too, by its URLs
  // (`/media/<top folder or file>/…`, maybe URL-encoded).
  const tops = [...new Set(files.map((f) => f.split(/[\\/]/)[0]))];
  const needles = tops.length > 200 ? ["/media/"] : [...new Set(tops.flatMap((t) => [`/media/${t}`, `/media/${encodeURIComponent(t)}`]))];
  if (!host.mediaMentions(needles, look)) return null;
  return (file) => named.has(basename(file).toLowerCase()) || above(file).some((d) => namedFolders.has(d));
}

/**
 * Files in the media folder that nothing in the collection names: no field, template, deck or tag
 * text, setting, past attempt or conversation, and no page in a folder the Notebook opens. Hidden files,
 * files without an extension, names starting with `_` (Anki's mark for files a template loads itself) and
 * files changed in the last hour (a paste whose card isn't saved yet) are always kept.
 */
export function unusedMedia(host: MediaHost): { path: string; bytes: number }[] {
  if (!existsSync(host.mediaDir)) return [];
  const files = readdirSync(host.mediaDir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => relative(host.mediaDir, join(d.parentPath, d.name)))
    .filter((rel) => !rel.split(/[\\/]/).some((part) => part.startsWith(".")) && extname(rel).length > 1 && !basename(rel).startsWith("_"));
  if (!files.length) return [];
  const used = mediaInUse(host, files);
  if (!used) return [];
  const recent = Date.now() - 3600_000;
  const out: { path: string; bytes: number }[] = [];
  for (const f of files) {
    if (used(f)) continue;
    let stat: ReturnType<typeof statSync>;
    try {
      stat = statSync(join(host.mediaDir, f));
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === "ENOENT") continue;
      throw e;
    }
    if (stat.mtimeMs < recent) out.push({ path: f.split("\\").join("/"), bytes: stat.size });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Deletes the media files `unusedMedia` finds. Nothing can bring them back: they aren't in database backups. On a
 * synced collection each one is also marked deleted for the other devices, which delete their copy unless they
 * still use it (then it comes back here).
 */
export function deleteUnusedMedia(host: MediaHost): { files: number; bytes: number } {
  const doomed = unusedMedia(host);
  for (const f of doomed) rmSync(join(host.mediaDir, f.path), { force: true });
  // The files go first: a deletion recorded for a file still on disk would read as this device adding it again.
  if (doomed.length) mediaDeleted(host.db, doomed.map((f) => f.path));
  return { files: doomed.length, bytes: doomed.reduce((n, f) => n + f.bytes, 0) };
}

function hasImage(value: unknown): value is { image: string } {
  return value !== null && typeof value === "object" && "image" in value && typeof value.image === "string";
}

/** Drawings go to disk next to the database, not into it. */
export function storeAnswerMedia(mediaDir: string, answer: unknown, cardId: number): unknown {
  if (hasImage(answer)) {
    const img = answer.image;
    if (img.startsWith("data:image/png;base64,")) {
      const b64 = img.slice("data:image/png;base64,".length);
      const buf = Buffer.from(b64, "base64");
      if (buf.length > 8 * 1024 * 1024) throw new EtudeError("drawing is too large");
      if (buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new EtudeError("drawing is not a PNG");
      mkdirSync(join(mediaDir, "answers"), { recursive: true });
      const name = `answers/${cardId}-${Date.now()}-${randomBytes(4).toString("hex")}.png`;
      writeFileSync(join(mediaDir, name), buf);
      return { ...answer, image: `media:${name}` };
    }
    if (img.startsWith("media:")) {
      const rel = img.slice(6);
      if (!/^answers\/[A-Za-z0-9_-]+\.png$/.test(rel) || !readMediaFile(mediaDir, rel)) {
        throw new EtudeError("invalid answer media reference");
      }
      return answer;
    }
    if (img && !img.startsWith("data:image/")) {
      throw new EtudeError("answer image must be a data:image/ URL or a stored answer reference");
    }
  }
  return answer;
}

/** Restores a stored drawing answer back into a data URL, stripping the field if missing or invalid. */
export function loadAnswerMedia(mediaDir: string, stored: unknown): unknown {
  if (hasImage(stored) && stored.image.startsWith("media:")) {
    const rel = stored.image.slice(6);
    const buf = /^answers\/[A-Za-z0-9_-]+\.png$/.test(rel) ? readMediaFile(mediaDir, rel) : null;
    if (!buf) {
      const { image: _image, ...rest } = stored;
      return rest;
    }
    return { ...stored, image: "data:image/png;base64," + Buffer.from(buf).toString("base64") };
  }
  return stored;
}
