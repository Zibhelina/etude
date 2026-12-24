import os from "node:os";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, dirname, join, resolve, sep } from "node:path";
import type { databaseTasks } from "./agenda.ts";
import type { MirrorDatabase } from "./database-relations.ts";
import type { Db } from "./db.ts";
import { EtudeError } from "./errors.ts";
import { createFile, filePreviews, readLocal, writePage, writeText } from "./folder-files.ts";
import { isDir, isLink, peekHead, reason, statOrNull } from "./folder-io.ts";
import { moveFile, placeFiles, relocateFile, renameFile, restoreFile, trashFile } from "./folder-moves.ts";
import { extOf, HERE, iso, likePrefix, localType, MAX_ENTRIES, MIME, NAME_COLLATOR, parentRel, SKIP_NAMES } from "./folder-paths.ts";
import { listFiles } from "./folder-scan.ts";
import {
  followDatabaseMove, localDatabases, localDatabaseTasks, markedFiles, mediaMentions, referringFiles, resolveLink, searchFiles,
} from "./folder-search.ts";
import {
  type FileMove, type FoldersCtx, type FoldersHost, FS_PREFIX, fsId, isFsId, type LocalFolder, type LocalNote, type LocalSummary,
  type LocalType, PAGE, parseFsId, TITLED,
} from "./folder-types.ts";
import type { NoteSummary } from "./notes.ts";

export {
  cleanTitle, type FileMove, followMoves, FS_PREFIX, fsId, isFsId, type LocalFolder, type LocalInfo, type LocalNote,
  type LocalSummary, type LocalType, type NativeFile, nativeFromText, type NativeKind, nativeToText, PAGE_EXT, type PageFile,
  pageFromText, pageToText, parseFsId,
} from "./folder-types.ts";
export { decodeText, diskName, HEAVY, localType, MAX_NATIVE_BYTES, MAX_TEXT_BYTES } from "./folder-paths.ts";
export { freeName } from "./folder-io.ts";

export class Folders {
  mirrorDatabase?: MirrorDatabase;
  databaseMoved?: (moves: readonly FileMove[]) => void;
  private readonly db: Db;
  private readonly mediaDir: string;
  private ready = false;
  private cachedOrderStamp: { dbStamp: string; stamp: string } | null = null;
  /** Set by the collection: how Sync stands for a path (src/core/sync/folder-files.ts), and guards before close or move. */
  syncState: ((id: string) => "root" | "inside" | null) | null = null;
  beforeClose: ((folderId: string) => void) | null = null;
  beforeMove: ((from: string, toDir: string) => void) | null = null;
  /** Told when a file or folder was renamed or moved from here (`to` null: to the trash), so a synced folder's place follows it. */
  afterMove: ((from: string, to: string | null) => void) | null = null;
  private names = new Map<string, { at: number; files: string[]; partial: boolean; building?: Promise<void>; drop?: ReturnType<typeof setTimeout> }>();

  private agendaFiles = new Map<string, { at: number; files: Map<string, { mtime: number; items: ReturnType<typeof databaseTasks> }> }>();
  private pendingAgendaRefresh = new Set<string>();
  private agendaGen = new Map<string, number>();
  private readonly host: FoldersHost;

  /** Also called after folder take writes native files directly. */
  dropNames(folderId: string) {
    this.agendaFiles.delete(folderId);
    this.agendaGen.set(folderId, (this.agendaGen.get(folderId) ?? 0) + 1);
    const c = this.names.get(folderId);
    if (c?.drop) clearTimeout(c.drop);
    this.names.delete(folderId);
  }

  constructor(db: Db, opts: { mediaDir: string }) {
    this.db = db;
    this.mediaDir = opts.mediaDir;
    this.host = {
      db,
      agendaFiles: this.agendaFiles,
      agendaGen: this.agendaGen,
      pendingAgendaRefresh: this.pendingAgendaRefresh,
      at: (id, inner, ctx) => this.at(id, inner, ctx),
      listedPath: (folder, rel) => this.listedPath(folder, rel),
      linkedFile: (folder) => this.linkedFile(folder),
      childPath: (dir, name) => join(dir, name),
      schema: () => this.schema(),
      makeCtx: () => this.makeCtx(),
      list: () => this.list(),
      files: (folder) => this.files(folder),
      row: (folder, rel, st, position, childCount) => this.row(folder, rel, st, position, childCount),
      withMarks: (rows, ctx) => this.withMarks(rows, ctx),
      orderOf: (dirId) => this.orderOf(dirId),
      dropNames: (folderId) => this.dropNames(folderId),
      summary: (id) => this.summary(id),
      get: (id) => this.get(id),
      edit: (id, patch) => this.edit(id, patch),
      arrange: (dirId, names, index) => this.arrange(dirId, names, index),
      writePage: (id, patch, opts) => this.writePage(id, patch, opts),
      place: (items) => this.place(items),
      relocate: (id, toDirId, name, opts) => this.relocate(id, toDirId, name, opts),
      beforeMove: (from, toDir) => this.beforeMove?.(from, toDir),
      afterMove: (from, to) => this.afterMove?.(from, to),
      databaseMoved: (moves) => this.databaseMoved?.(moves),
      mirror: () => this.mirrorDatabase,
    };
  }

  /** False where there's no disk to open (the web edition, the phone apps). */
  get available(): boolean {
    return HERE;
  }

  private schema() {
    if (this.ready) return;
    this.db.sql.exec(`CREATE TABLE IF NOT EXISTS local_folders (id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL, host TEXT NOT NULL DEFAULT '', trash TEXT NOT NULL DEFAULT '.trash', hidden INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS local_marks (id TEXT PRIMARY KEY, pinned TEXT, opened TEXT);
      CREATE TABLE IF NOT EXISTS local_order (dir TEXT PRIMARY KEY, names TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS local_trash (id TEXT PRIMARY KEY, marks TEXT NOT NULL, orders TEXT NOT NULL);`);
    this.db.afterCommit(() => { this.ready = true; }, this);
  }

  // ---------------------------------------------------------------- the folders

  list(): LocalFolder[] {
    if (!HERE) return [];
    this.schema();
    const host = os.hostname();
    return this.db.all("SELECT * FROM local_folders ORDER BY position, created").map((r) => {
      const elsewhere = !!r.host && r.host !== host;
      return { id: String(r.id), name: String(r.name), path: String(r.path), trash: String(r.trash), hidden: !!r.hidden, created: String(r.created), elsewhere, missing: elsewhere || !isDir(String(r.path)) };
    });
  }

  folder(ref: string): LocalFolder {
    const all = this.list();
    const f = all.find((x) => x.id === ref) ?? all.find((x) => x.name === ref) ?? all.find((x) => x.name.toLowerCase() === ref.toLowerCase());
    if (!f) throw new EtudeError(`no folder "${ref}" is open in the Notebook`, 404);
    return f;
  }

  /** Opens a folder on this computer in the Notebook. Nothing in it is read until it's looked at. */
  open(path: string, opts: { name?: string; trash?: string; hidden?: boolean } = {}): LocalFolder {
    if (!HERE) throw new EtudeError("a folder can only be opened in the desktop app or `etude serve`");
    this.schema();
    let p = String(path ?? "").trim();
    if (!p) throw new EtudeError("give the folder's path");
    if (p === "~" || p.startsWith("~/") || p.startsWith("~\\")) p = join(os.homedir(), p.slice(2));
    p = resolve(p);
    if (!isDir(p)) throw new EtudeError(`${p} isn't a folder on this computer`, 404);
    p = fs.realpathSync(p);
    const media = resolve(this.mediaDir);
    if (p === media || p.startsWith(media + sep)) throw new EtudeError("that's where Etude keeps the collection's own media");
    const all = this.list();
    const same = all.find((f) => !f.elsewhere && f.path === p);
    if (same) throw new EtudeError(`${p} is already open as "${same.name}"`, 409);
    const base = (opts.name ?? "").trim() || basename(p) || p;
    if (/[/\\\0]/.test(base)) throw new EtudeError("a folder's name can't contain /");
    let name = base;
    for (let i = 2; all.some((f) => f.name.toLowerCase() === name.toLowerCase()); i++) name = `${base} ${i}`;
    const trash = this.cleanTrash(opts.trash);
    const id = randomUUID().replace(/-/g, "").slice(0, 10);
    this.db.run("INSERT INTO local_folders (id, name, path, host, trash, hidden, position, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, name, p, os.hostname(), trash, opts.hidden ? 1 : 0, all.length, new Date().toISOString());
    return this.folder(id);
  }

  private cleanTrash(raw: unknown): string {
    const t = String(raw ?? "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "") || ".trash";
    if (t.split("/").some((part) => part === "" || part === "." || part === "..")) throw new EtudeError("the trash is a folder inside the folder, like .trash or trash");
    return t;
  }

  /** Changes what the Notebook calls a folder, where its removed files go, or whether dot-names show. */
  edit(ref: string, patch: { name?: string; trash?: string; hidden?: boolean }): LocalFolder {
    const f = this.folder(ref);
    if (patch.name !== undefined) {
      const name = String(patch.name).trim();
      if (!name) throw new EtudeError("give a name");
      if (/[/\\\0]/.test(name)) throw new EtudeError("a folder's name can't contain /");
      if (this.list().some((x) => x.id !== f.id && x.name.toLowerCase() === name.toLowerCase())) throw new EtudeError(`another folder is already called "${name}"`, 409);
      this.db.run("UPDATE local_folders SET name = ? WHERE id = ?", name, f.id);
    }
    if (patch.trash !== undefined) this.db.run("UPDATE local_folders SET trash = ? WHERE id = ?", this.cleanTrash(patch.trash), f.id);
    if (patch.hidden !== undefined) this.db.run("UPDATE local_folders SET hidden = ? WHERE id = ?", patch.hidden ? 1 : 0, f.id);
    this.dropNames(f.id);
    return this.folder(f.id);
  }

  /** Takes a folder out of the Notebook. The folder and everything in it stay on disk as they are. */
  close(ref: string): LocalFolder {
    const f = this.folder(ref);
    this.beforeClose?.(f.id);
    this.db.tx(() => {
      this.db.run("DELETE FROM local_folders WHERE id = ?", f.id);
      this.db.run("DELETE FROM local_marks WHERE id = ? OR id LIKE ? ESCAPE '\\'", fsId(f.id), likePrefix(fsId(f.id) + "/"));
      this.db.run("DELETE FROM local_order WHERE dir = ? OR dir LIKE ? ESCAPE '\\'", fsId(f.id), likePrefix(fsId(f.id) + "/"));
      this.db.run("DELETE FROM local_trash WHERE id LIKE ? ESCAPE '\\'", likePrefix(fsId(f.id) + "/"));
    });
    this.dropNames(f.id);
    return f;
  }

  // ---------------------------------------------------------------- where things are

  private makeCtx(): FoldersCtx {
    const all = this.list();
    return { all, byId: new Map(all.map((f) => [f.id, f])), realRoots: new Map() };
  }

  private arrangedSet(ctx?: Pick<FoldersCtx, "arranged">): Set<string> {
    if (ctx?.arranged) return ctx.arranged;
    const set = new Set(this.db.all("SELECT dir FROM local_order").map((r) => String(r.dir)));
    if (ctx) ctx.arranged = set;
    return set;
  }

  /**
   * A note id as a place on disk. Refuses anything that would leave the folder, and anything under a name that
   * starts with a dot unless the folder shows those (so .git or .env can't be read or written through an id made
   * up by hand). `inner` is for the app's own moves into and out of the trash.
   */
  private at(
    id: string,
    inner = false,
    ctx?: FoldersCtx,
  ): { folder: LocalFolder; rel: string; full: string } {
    if (!isFsId(id)) throw new EtudeError(`"${id}" isn't a file in a folder`, 404);
    const { folder: fid, rel: raw } = parseFsId(id);
    const folder = ctx ? ctx.byId.get(fid) : this.folder(fid);
    if (!folder) throw new EtudeError(`no folder "${fid}" is open in the Notebook`, 404);
    if (folder.elsewhere) throw new EtudeError(`"${folder.name}" was opened on another computer`, 404);
    const parts = raw.split("/").filter((p) => p !== "" && p !== ".");
    if (parts.some((p) => p === ".." || p.includes("\0") || (sep === "\\" && p.includes("\\")))) throw new EtudeError("that path leaves the folder", 400);
    if (!inner && !folder.hidden && parts.some((p) => p.startsWith("."))) throw new EtudeError(`"${folder.name}" doesn't show names that start with a dot`, 404);
    const root = resolve(folder.path);
    const full = resolve(root, ...parts);
    const realRoot = this.realRootOf(folder, ctx);
    const insideDir = (p: string, r: string) => p === r || p.startsWith(r.endsWith(sep) ? r : r + sep);
    if (!insideDir(full, root)) throw new EtudeError("that path leaves the folder", 400);
    // Symlink containment: resolve the deepest existing ancestor (and full itself if present) to ensure symlinks cannot escape root.
    let probe = full;
    for (;;) {
      try {
        const realProbe = fs.realpathSync(probe);
        if (!insideDir(realProbe, realRoot)) throw new EtudeError("that path leaves the folder", 400);
        break;
      } catch (e) {
        if (e instanceof EtudeError) throw e;
        // A link to something that isn't there resolves to nothing, but a write or a rename would still follow it.
        if (probe !== root && isLink(probe)) throw new EtudeError("that path leaves the folder", 400);
        const parent = dirname(probe);
        if (parent === probe) break;
        probe = parent;
      }
    }
    return { folder, rel: parts.join("/"), full };
  }

  /** Where a file is on disk. */
  pathOf(id: string): string {
    return this.at(id).full;
  }

  /** The id of a path on disk that sits in an open folder, or null. */
  idOf(path: string): string | null {
    const p = resolve(path);
    for (const f of this.list()) {
      if (f.elsewhere) continue;
      const root = resolve(f.path);
      if (p === root) return fsId(f.id);
      if (p.startsWith(root + sep)) return fsId(f.id, p.slice(root.length + 1).split(sep).join("/"));
    }
    return null;
  }

  /** A file named the ways a person or an agent would: its id, "Folder name/path/inside", or its path on disk. */
  ref(ref: string): string {
    const r = String(ref ?? "").trim();
    if (!r) throw new EtudeError("give a file: \"Folder/path/inside\", a path on disk, or an fs: id");
    if (r.startsWith(FS_PREFIX)) return fsId(this.at(r).folder.id, this.at(r).rel);
    const onDisk = /^(~|\/|[A-Za-z]:[\\/])/.test(r) ? this.idOf(r === "~" || r.startsWith("~/") ? join(os.homedir(), r.slice(2)) : r) : null;
    if (onDisk) return onDisk;
    const parts = r.replace(/\\/g, "/").split("/").filter(Boolean);
    const all = this.list();
    // The longest folder name that starts the path wins ("Notes 2/x" is in "Notes 2", not in "Notes").
    const f = all.filter((x) => parts[0]?.toLowerCase() === x.name.toLowerCase())[0];
    if (!f) throw new EtudeError(`no folder "${parts[0] ?? r}" is open in the Notebook${all.length ? ` (open: ${all.map((x) => x.name).join(", ")})` : ""}`, 404);
    const id = fsId(f.id, parts.slice(1).join("/"));
    this.at(id);
    return id;
  }

  private marks(ids: string[]): Map<string, { pinned: string | null; opened: string | null }> {
    const out = new Map<string, { pinned: string | null; opened: string | null }>();
    if (!ids.length) return out;
    for (let i = 0; i < ids.length; i += 400) {
      const part = ids.slice(i, i + 400);
      for (const r of this.db.all(`SELECT id, pinned, opened FROM local_marks WHERE id IN (${part.map(() => "?").join(",")})`, ...part)) out.set(String(r.id), { pinned: (r.pinned as string) ?? null, opened: (r.opened as string) ?? null });
    }
    return out;
  }

  private row(folder: LocalFolder, rel: string, st: fs.Stats | null, position: number, children = 0): LocalSummary {
    const name = rel ? rel.slice(rel.lastIndexOf("/") + 1) : folder.name;
    const dir = !rel || !!st?.isDirectory();
    const type: LocalType = dir ? "dir" : localType(name);
    const at = st ? st.mtimeMs : 0;
    const head = !dir && type === "etude" && st ? peekHead(rel ? join(resolve(folder.path), ...rel.split("/")) : folder.path, st) : null;
    return {
      id: fsId(folder.id, rel),
      kind: dir ? "folder" : type === "pdf" ? "pdf" : type === "web" ? "web" : type === "etude" ? (head?.kind ?? "page") : "file",
      parentId: rel ? fsId(folder.id, parentRel(rel)) : null,
      title: type === "markdown" || type === "etude" ? name.replace(TITLED, "") : name,
      icon: null,
      look: {},
      position,
      archived: false,
      created: iso(st ? st.birthtimeMs || st.ctimeMs || at : 0),
      updated: iso(at),
      children,
      ...(dir ? {} : { empty: st?.size === 0 }),
      pinned: null,
      opened: null,
      local: {
        folder: folder.id,
        path: rel,
        name: rel ? name : basename(folder.path) || folder.path,
        type,
        size: dir || !st ? 0 : st.size,
        ...(head?.pageTitle ? { pageTitle: head.pageTitle } : {}),
        ...(rel ? {} : { root: { path: folder.path, missing: folder.missing, hidden: folder.hidden } }),
      },
    };
  }

  private withMarks<T extends LocalSummary>(rows: T[], ctx?: { arranged?: Set<string> }): T[] {
    const m = this.marks(rows.map((r) => r.id));
    for (const r of rows) {
      const k = m.get(r.id);
      if (k) (r.pinned = k.pinned), (r.opened = k.opened);
      const synced = this.syncState?.(r.id);
      if (synced) r.local.synced = synced;
    }
    if (rows.some((r) => r.local.type === "dir")) {
      const arranged = this.arrangedSet(ctx);
      for (const r of rows) if (r.local.type === "dir" && arranged.has(r.id)) r.local.arranged = true;
    }
    return rows;
  }

  /** Whether a name shows in the Notebook: not the system's own droppings, and not a dot-name unless the folder shows those. */
  shown(folder: LocalFolder, name: string): boolean {
    if (SKIP_NAMES.has(name) || name.endsWith(".etude-tmp")) return false;
    return folder.hidden || !name.startsWith(".");
  }

  /** The open folders as the tree's top rows. */
  roots(ctx?: FoldersCtx): LocalSummary[] {
    const all = ctx?.all ?? this.list();
    return this.withMarks(
      all.map((f, i) => {
        const st = f.missing ? null : statOrNull(f.path);
        return this.row(f, "", st, 1_000_000 + i, st ? this.count(f, f.path, this.realRootOf(f, ctx)) : 0);
      }),
      ctx,
    );
  }

  private realRootOf(folder: LocalFolder, ctx?: { realRoots: Map<string, string> }): string {
    const cached = ctx?.realRoots.get(folder.id);
    if (cached !== undefined) return cached;
    const root = resolve(folder.path);
    let real: string;
    try {
      real = fs.realpathSync(root);
    } catch {
      real = root;
    }
    ctx?.realRoots.set(folder.id, real);
    return real;
  }

  private withinRoot(entryPath: string, realRoot: string): boolean {
    try {
      const real = fs.realpathSync(entryPath);
      return real === realRoot || real.startsWith(realRoot.endsWith(sep) ? realRoot : realRoot + sep);
    } catch {
      return false;
    }
  }

  private count(folder: LocalFolder, full: string, realRoot?: string): number {
    try {
      const resolvedRoot = realRoot ?? this.realRootOf(folder);
      let n = 0;
      for (const d of fs.readdirSync(full, { withFileTypes: true })) {
        const name = String(d.name);
        if (!this.shown(folder, name)) continue;
        if (d.isSymbolicLink() && !this.withinRoot(join(full, name), resolvedRoot)) continue;
        n++;
      }
      return n;
    } catch {
      return 0;
    }
  }

  /** What's right inside a folder: folders first, then files, by name. */
  children(
    dirId: string,
    opts?: { countChildren?: boolean; forMove?: boolean; ctx?: FoldersCtx },
  ): LocalSummary[] {
    const ctx = opts?.ctx;
    const { folder, rel, full } = this.at(dirId, false, ctx);
    ctx?.resolved?.set(dirId, full);
    const listed = this.listed(folder, rel, full, ctx);
    const kept = opts?.forMove ? listed : listed.slice(0, MAX_ENTRIES);
    if (opts?.forMove) {
      // A move trashes the entire directory, including anything absent from the sidebar.
      const included = new Set(listed.map((x) => x.name));
      if (fs.readdirSync(full).some((name) => !SKIP_NAMES.has(name) && !included.has(name))) {
        throw new EtudeError(`"${rel}" contains hidden or unlisted files: move its visible files separately`);
      }
    }
    const realRoot = this.realRootOf(folder, ctx);
    // Counting what's inside each folder costs a read apiece: skipped in batch tree fetches or very large folders (-1 = not counted).
    const counted = opts?.countChildren !== false && kept.filter((x) => x.dir).length <= 300;
    return this.withMarks(
      kept.map((x, i) => this.row(folder, rel ? `${rel}/${x.name}` : x.name, x.st, i, x.dir ? (counted ? this.count(folder, join(full, x.name), realRoot) : -1) : 0)),
      ctx,
    );
  }

  /**
   * Batch listing for the Notebook tree: resolves registered roots and realpaths once across all requested directories,
   * roots, and stamps, and skips eager child-directory readdirs for unexpanded subdirectories.
   */
  entries(dirs: string[]): { roots: LocalSummary[]; dirs: Record<string, LocalSummary[] | null>; stamps: { roots: string; dirs: Record<string, string> } } {
    const capped = dirs.slice(0, 500);
    const ctx = this.makeCtx();
    ctx.dirStats = new Map();
    ctx.resolved = new Map();
    const out: Record<string, LocalSummary[] | null> = {};
    for (const d of capped) {
      try {
        out[d] = this.children(d, { countChildren: false, ctx });
      } catch {
        out[d] = null;
      }
    }
    const roots = this.withMarks(
      ctx.all.map((f, i) => {
        const id = fsId(f.id);
        const already = out[id];
        const st = f.missing ? null : statOrNull(f.path);
        ctx.dirStats!.set(id, st);
        const children = already ? already.length : st ? this.count(f, f.path, this.realRootOf(f, ctx)) : 0;
        return this.row(f, "", st, 1_000_000 + i, children);
      }),
      ctx,
    );
    // Fill exact child counts for any subdirectory that was already expanded in this same batch.
    for (const list of Object.values(out)) {
      if (!list) continue;
      for (const r of list) {
        if (r.local.type === "dir" && Array.isArray(out[r.id])) r.children = out[r.id]!.length;
      }
    }
    return { roots, dirs: out, stamps: this.stamps(capped, ctx) };
  }

  /**
   * What's right inside a folder, in the order it shows: folders first and by name, unless the folder was put in an
   * order by hand (`arrange`). Then the names in that order come first, and anything it doesn't know (a file made
   * since) follows, by name.
   */
  private listed(
    folder: LocalFolder,
    rel: string,
    full: string,
    ctx?: Pick<FoldersCtx, "realRoots" | "dirStats">,
  ): { name: string; st: fs.Stats; dir: boolean }[] {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(full, { withFileTypes: true });
    } catch (e) {
      throw new EtudeError(`can't read ${rel || folder.name}: ${reason(e)}`, 404);
    }
    const realRoot = this.realRootOf(folder, ctx);
    const found: { name: string; st: fs.Stats; dir: boolean }[] = [];
    for (const d of entries) {
      const name = String(d.name);
      if (!this.shown(folder, name)) continue;
      const entryPath = join(full, name);
      if (d.isSymbolicLink() && !this.withinRoot(entryPath, realRoot)) continue;
      const st = statOrNull(entryPath);
      if (st) {
        const dir = st.isDirectory();
        if (dir && ctx?.dirStats) ctx.dirStats.set(fsId(folder.id, rel ? `${rel}/${name}` : name), st);
        found.push({ name, st, dir });
      }
    }
    found.sort((a, b) => Number(b.dir) - Number(a.dir) || NAME_COLLATOR.compare(a.name, b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const order = this.orderOf(fsId(folder.id, rel));
    if (!order) return found;
    const place = new Map(order.map((n, i) => [n, i]));
    const at = (name: string) => place.get(name) ?? order.length;
    // The sort keeps what ties as it was, so the ones the order doesn't know stay by name.
    return found.sort((a, b) => at(a.name) - at(b.name));
  }
  private orderOf(dirId: string): string[] | null {
    this.schema();
    const r = this.db.get("SELECT names FROM local_order WHERE dir = ?", dirId);
    if (!r) return null;
    try {
      const v = JSON.parse(String(r.names));
      return Array.isArray(v) ? v.map(String) : null;
    } catch {
      return null;
    }
  }

  /**
   * Puts things of one folder in an order of your own: `names` go at `index` among the rest (left out: the end),
   * in the order given. A disk has no order, so it's kept in the collection, per folder, on this computer.
   */
  arrange(dirId: string, names: string[], index?: number): void {
    const { folder, rel, full } = this.at(dirId);
    if (!isDir(full)) throw new EtudeError(`${rel || folder.name} isn't a folder`, 404);
    const moving = new Set(names);
    const rest = this.listed(folder, rel, full).map((x) => x.name).filter((n) => !moving.has(n));
    const here = names.filter((n, i) => names.indexOf(n) === i && fs.existsSync(join(full, n)));
    const at = index === undefined || !Number.isFinite(index) ? rest.length : Math.max(0, Math.min(rest.length, Math.trunc(index)));
    rest.splice(at, 0, ...here);
    this.db.run("INSERT INTO local_order (dir, names) VALUES (?, ?) ON CONFLICT(dir) DO UPDATE SET names = excluded.names", fsId(folder.id, rel), JSON.stringify(rest));
  }
  /** Whether a folder's files were put in an order by hand. */
  isArranged(dirId: string): boolean {
    return !!this.orderOf(dirId);
  }
  /** One value that changes when any folder's own order does, for the tree's poll. */
  orderStamp(): string {
    if (!HERE) return "";
    this.schema();
    const dbStamp = this.db.changeStamp();
    if (this.cachedOrderStamp && this.cachedOrderStamp.dbStamp === dbStamp) return this.cachedOrderStamp.stamp;
    let h = 5381;
    for (const r of this.db.all("SELECT dir, names FROM local_order ORDER BY dir")) for (const ch of `${r.dir}\n${r.names}\n`) h = ((h << 5) + h + ch.charCodeAt(0)) | 0;
    const stamp = String(h >>> 0);
    this.cachedOrderStamp = { dbStamp, stamp };
    return stamp;
  }
  /** Back to the order of the names. */
  sortByName(dirId: string): LocalSummary {
    const { folder, rel, full } = this.at(dirId);
    if (!isDir(full)) throw new EtudeError(`${rel || folder.name} isn't a folder`, 404);
    this.db.run("DELETE FROM local_order WHERE dir = ?", fsId(folder.id, rel));
    return this.summary(fsId(folder.id, rel));
  }
  /**
   * Puts several files and folders where they go in one step: each into its folder (moved on disk when that's
   * another one), and at its place there when it has one. `index` counts among what's in the folder without the
   * ones being placed. Returns where each one is now.
   */
  place(items: { id: string; parentId: string; index?: number }[]): { from: string; id: string }[] {
    return placeFiles(this.host, items);
  }

  /** One row, for a tab whose folder isn't unfolded. */
  summary(id: string): LocalSummary {
    const { folder, rel, full } = this.at(id);
    if (!rel) return this.roots().find((r) => r.id === id)!;
    const st = statOrNull(full);
    if (!st) throw new EtudeError(`no file at ${rel} in "${folder.name}"`, 404);
    return this.withMarks([this.row(folder, rel, st, 0, st.isDirectory() ? this.count(folder, full) : 0)])[0];
  }

  /** A file with its text (when it's text Etude can show), or a folder. */
  get(id: string): LocalNote {
    return readLocal(this.host, id);
  }

  /** When a file last changed on disk, and each folder's own stamp (it moves when something right inside is added, removed or renamed). */
  stamp(id: string): { updated: string } {
    const st = statOrNull(this.at(id).full);
    if (!st) throw new EtudeError("that file is gone", 404);
    return { updated: iso(st.mtimeMs) };
  }
  stamps(
    dirs: string[],
    ctx?: FoldersCtx,
  ): { roots: string; dirs: Record<string, string> } {
    const c = ctx ?? this.makeCtx();
    const out: Record<string, string> = {};
    for (const d of dirs.slice(0, 2000)) {
      if (c.dirStats?.has(d)) {
        const st = c.dirStats.get(d);
        out[d] = st ? String(st.mtimeMs) : "gone";
        continue;
      }
      try {
        const full = c.resolved?.get(d) ?? this.at(d, false, c).full;
        const st = statOrNull(full);
        out[d] = st ? String(st.mtimeMs) : "gone";
      } catch {
        out[d] = "gone";
      }
    }
    return { roots: c.all.map((f) => `${f.id}|${f.name}|${f.path}|${f.hidden}|${f.missing}`).join("\n"), dirs: out };
  }

  // ---------------------------------------------------------------- changing what's on disk

  /**
   * Saves a file's text. With `base` (the `updated` the editor read), a file that changed on disk since is
   * refused with 409, so nothing written there by another program is lost. Line ends and a BOM stay as they were.
   */
  write(id: string, content: unknown, opts: { base?: unknown; dryRun?: boolean } = {}): LocalNote {
    return writeText(this.host, id, content, opts);
  }

  /**
   * A new page (a .etude file), file or folder inside a folder. A name already taken gets a number when `unique` is
   * set (or no name was given), else it's refused.
   */
  create(parentId: string, input: { title?: unknown; kind?: unknown; content?: unknown; doc?: unknown; scene?: unknown; board?: unknown; database?: unknown; template?: unknown; icon?: unknown; look?: unknown; unique?: boolean }): LocalNote {
    return createFile(this.host, parentId, input);
  }

  /**
   * Saves one of Etude's own kinds kept as a file: its body (a page's document, a canvas's drawing, a board), title,
   * icon or look, whichever is given. The title is the page's own; renaming the file is `rename`. With `base` (the `updated` the editor read), a body written over a file that changed
   * on disk since is refused with 409, and the editor puts the two together.
   */
  writePage(id: string, patch: { doc?: unknown; scene?: unknown; board?: unknown; database?: unknown; title?: unknown; icon?: unknown; look?: unknown }, opts: { base?: unknown; relocating?: boolean; mirrored?: boolean; dryRun?: boolean } = {}): LocalNote {
    return writePage(this.host, id, patch, opts);
  }

  /** A new name in the same folder. Markdown and .etude files keep their own extension family when omitted. */
  rename(id: string, title: unknown, opts: { dryRun?: boolean } = {}): LocalNote {
    return renameFile(this.host, id, title, opts);
  }

  /**
   * Into another folder (of the same open folder or another one), keeping its name. With `index`, at that place
   * among what's there (0 first), which also works inside the folder it's already in: that's how things are put
   * in an order of your own.
   */
  move(id: string, toDirId: string, index?: number): LocalNote {
    return moveFile(this.host, id, toDirId, index);
  }


  /** To another folder and another name in one move. With `moves`, the caller follows the references itself, for all at once. */
  relocate(id: string, toDirId: string, name: string, opts: { dryRun?: boolean; moves?: FileMove[] } = {}): LocalNote {
    return relocateFile(this.host, id, toDirId, name, opts);
  }





  /** Moves a file or folder to the folder's trash (never deletes). Returns where it went, for Undo. */
  trash(id: string): { ids: string[]; archived: true; trashed: string } {
    return trashFile(this.host, id);
  }

  /** Puts something back from the trash where it was (Undo). */
  restore(id: string, trashed: string): LocalSummary {
    return restoreFile(this.host, id, trashed);
  }

  // ---------------------------------------------------------------- pins and Jump back in

  pin(id: string, on: boolean): LocalSummary {
    this.summary(id);
    if (on) this.db.run("INSERT INTO local_marks (id, pinned) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET pinned = COALESCE(local_marks.pinned, excluded.pinned)", id, new Date().toISOString());
    else this.db.run("UPDATE local_marks SET pinned = NULL WHERE id = ?", id);
    return this.summary(id);
  }
  markOpened(id: string): LocalSummary {
    const s = this.summary(id);
    if (s.kind !== "folder") this.db.run("INSERT INTO local_marks (id, opened) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET opened = excluded.opened", id, new Date().toISOString());
    return this.summary(id);
  }
  /** Pinned or lately opened files that are still there. */
  marked(which: "pinned" | "opened", limit = 50): LocalSummary[] {
    return markedFiles(this.host, which, limit);
  }

  /** What the start page's cards show: a text file's first lines (nothing for the rest, which draw themselves). */
  previews(ids: string[]): { id: string; kind: NoteSummary["kind"]; blocks: never[]; head: string | null }[] {
    return filePreviews(this.host, ids);
  }

  // ---------------------------------------------------------------- the file itself

  /** What the server needs to send a file's bytes. */
  raw(id: string): { path: string; size: number; mime: string; name: string; mtime: number } {
    const { full } = this.at(id);
    const st = statOrNull(full);
    if (!st || st.isDirectory()) throw new EtudeError("no file there", 404);
    const name = basename(full);
    return { path: full, size: st.size, mime: MIME[extOf(name)] ?? (PAGE.test(name) ? "application/json; charset=utf-8" : ["markdown", "text", "web"].includes(localType(name)) ? "text/plain; charset=utf-8" : "application/octet-stream"), name, mtime: st.mtimeMs };
  }

  // ---------------------------------------------------------------- finding files

  /**
   * Every file in a folder, as paths inside it. Listed with ripgrep when it's installed, by walking otherwise.
   * Kept for half a minute (the old list answers while a new one is made) and dropped after ten minutes without
   * a search, so a very large folder doesn't sit in memory.
   */
  private async files(folder: LocalFolder): Promise<string[]> {
    let c = this.names.get(folder.id);
    if (!c) this.names.set(folder.id, (c = { at: 0, files: [], partial: false }));
    const cache = c;
    clearTimeout(cache.drop);
    cache.drop = setTimeout(() => this.names.get(folder.id) === cache && this.names.delete(folder.id), 10 * 60_000);
    (cache.drop as { unref?: () => void }).unref?.();
    if (!cache.building && Date.now() - cache.at >= 30_000)
      cache.building = listFiles(folder).then(
        (r) => void Object.assign(cache, { at: Date.now(), files: r.files, partial: r.partial, building: undefined }),
        () => void (cache.building = undefined),
      );
    if (!cache.at && cache.building) await cache.building;
    return cache.files;
  }

  /** Where a file found by listing `folder` is. For names read from the disk, never for a path someone passed in: that's `at`. */
  private listedPath(folder: LocalFolder, rel: string): string {
    return resolve(folder.path, ...rel.split("/"));
  }

  /** Says whether a path a link names is a file that really lies inside `folder`. */
  private linkedFile(folder: LocalFolder): (rel: string) => boolean {
    const root = resolve(folder.path);
    const realRoot = (() => {
      try {
        return fs.realpathSync(root);
      } catch {
        return root;
      }
    })();
    const insideDir = (p: string, r: string) => p === r || p.startsWith(r.endsWith(sep) ? r : r + sep);
    return (rel) => {
      const segs = rel.split("/");
      if (!folder.hidden && segs.some((s) => s.startsWith("."))) return false;
      const cand = resolve(root, ...segs);
      const st = statOrNull(cand);
      if (!st || st.isDirectory()) return false;
      try {
        return insideDir(fs.realpathSync(cand), realRoot);
      } catch {
        return false;
      }
    };
  }

  /**
   * What a link in a Markdown file points at: a path beside the file, a path from the folder's top, or (as Obsidian
   * does for [[links]]) a file of that name anywhere in the folder, the nearest one first. Null when nothing fits.
   */
  resolveLink(fromId: string, target: string): Promise<string | null> {
    return resolveLink(this.host, fromId, target);
  }

  /**
   * Hands `read` the text of every page, Markdown and web file in the open folders that has one of `needles` in it
   * (the collection's media URLs, `/media/<top folder>`), so `media prune` counts what they show as used: a page on
   * disk shows pictures from the collection's media folder, and once it left the collection (`folder take`) or was
   * made on disk, nothing in the database names them. Each folder's trash is read too, since a page can come back
   * from it. False when a folder on this computer isn't there right now (a drive not plugged in) or couldn't be read
   * in time: its pages are unknown, so nothing may count as unused.
   */
  mediaMentions(needles: string[], read: (text: string) => void): boolean {
    return mediaMentions(this.host, needles, read);
  }

  /** The .etude files of the open folders that have any of these strings in them (a note's id, to follow it where it moved). */
  referring(needles: string[]): Promise<string[]> {
    return referringFiles(this.host, needles);
  }


  /** Agenda is synchronous. Cache the native file list as for search, and refresh warm entries asynchronously. */
  databaseTasks(): ReturnType<typeof databaseTasks> {
    return localDatabaseTasks(this.host);
  }

  /** Follow a path stored by an embed or a relation in another local file. */
  followDatabaseMove(moves: readonly FileMove[]) {
    return followDatabaseMove(this.host, moves);
  }

  /** List databases for relation and embed pickers without parsing every native document in the vault. */
  databases(): Promise<LocalSummary[]> {
    return localDatabases(this.host);
  }

  /** Files by name, then Markdown and text files by the words in them. */
  search(q: string, limit = 20): Promise<(LocalSummary & { snippet: string })[]> {
    return searchFiles(this.host, q, limit);
  }
}
