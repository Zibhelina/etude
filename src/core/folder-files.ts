import fs from "node:fs";
import { basename, dirname } from "node:path";
import { prepareDatabase } from "./database-relations.ts";
import { checkDatabase, type DatabaseStarter, databaseText, emptyDatabase, rowTitle } from "./database.ts";
import { EtudeError } from "./errors.ts";
import { checkedText, editableBytes, entryExists, freeName, isDir, peekHeadCache, reason, statOrNull, writeWhole } from "./folder-io.ts";
import {
  cleanName, decodeText, diskName, EMPTY_DOC, hasBom, isCrlf, iso, MAX_NATIVE_BYTES, MAX_TEXT_BYTES, parentRel, SNIFF_BYTES, WEB,
} from "./folder-paths.ts";
import {
  cleanTitle, type FoldersHost, fsId, type LocalNote, NATIVE, type NativeFile, nativeFromText, type NativeKind, nativeToText,
  PAGE, PAGE_EXT,
} from "./folder-types.ts";
import { boardText, checkBoard, emptyBoard } from "./kanban.ts";
import { checkDoc, checkScene, docText, emptyScene, normalizeLook, type NoteSummary } from "./notes.ts";

export function readLocal(host: FoldersHost, id: string): LocalNote {
  const { full } = host.at(id);
  const row = host.summary(id);
  const base = { ...row, doc: EMPTY_DOC, text: "", scene: null, file: null, board: null, database: null };
  if (row.kind === "folder") return { ...base, content: null, src: null };
  const src = `/api/folders/raw?id=${encodeURIComponent(id)}`;
  const local = { ...row.local };
  let content: string | null = null;
  if (local.type === "etude") {
    // A page kept as a file. One that can't be read as a page opens as its text, so it can be seen and mended.
    const raw = local.size > MAX_NATIVE_BYTES ? null : decodeText(fs.readFileSync(full));
    try {
      if (raw === null) throw new EtudeError(local.size > MAX_NATIVE_BYTES ? "it's bigger than a page here can be (16 MB)" : "it isn't UTF-8 text");
      const f = nativeFromText(raw);
      if (f.title) local.pageTitle = f.title;
      const head = { ...base, kind: f.kind, local, icon: f.icon, look: f.look, content: null, src };
      if (f.kind === "canvas") return { ...head, scene: f.scene!, empty: !f.scene!.elements.length };
      if (f.kind === "database") return { ...head, database: f.database!, text: databaseText(f.database!, docText), empty: !f.database!.rows.length };
      if (f.kind === "kanban") return { ...head, board: f.board!, text: boardText(f.board!, docText), empty: !Object.keys(f.board!.cards).length };
      return { ...head, doc: f.doc!, text: docText(f.doc!), empty: !(f.doc!.content ?? []).length };
    } catch (e) {
      local.broken = (e as Error).message;
      local.type = "text";
      if (raw === null) local.locked = local.size > MAX_NATIVE_BYTES ? "large" : "encoding";
      return { ...base, kind: "file", title: local.name, local, content: raw, src };
    }
  }
  if (local.type === "markdown" || local.type === "text" || local.type === "web") {
    if (local.size > MAX_TEXT_BYTES) local.locked = "large";
    else {
      content = decodeText(fs.readFileSync(full));
      if (content === null) local.locked = "encoding";
    }
  } else if (local.type === "other" && local.size <= SNIFF_BYTES) {
    content = decodeText(fs.readFileSync(full));
    if (content !== null) local.type = "text";
  }
  return { ...base, local, content, src };
}

/** Two writes can finish inside the same millisecond; advancing mtime guarantees stale base checks catch conflicts. */
function advanceMtime(full: string, before: fs.Stats) {
  const saved = fs.statSync(full);
  if (Math.round(saved.mtimeMs) <= Math.round(before.mtimeMs)) {
    try {
      fs.utimesSync(full, saved.atime, new Date(Math.round(before.mtimeMs) + 1));
    } catch (error) {
      // Remote mounts may support writing the file but disallow setting its modification time.
      if (!["EACCES", "EPERM", "ENOSYS", "ENOTSUP", "EOPNOTSUPP", "EINVAL"].includes(reason(error))) throw error;
    }
  }
}

export function writeText(host: FoldersHost, id: string, content: unknown, opts: { base?: unknown; dryRun?: boolean } = {}): LocalNote {
  const { folder, rel, full } = host.at(id);
  if (typeof content !== "string") throw new EtudeError("a file's text is a string");
  const st = statOrNull(full);
  if (!st) throw new EtudeError(`no file at ${rel} in "${folder.name}"`, 404);
  if (st.isDirectory()) throw new EtudeError(`${rel || folder.name} is a folder`);
  const maxBytes = PAGE.test(full) ? MAX_NATIVE_BYTES : MAX_TEXT_BYTES;
  const bytes = editableBytes(full, st, maxBytes);
  const current = decodeText(bytes);
  if (current === null) throw new EtudeError(`${basename(full)} isn't text Etude can edit`);
  let next = content.replace(/\r\n/g, "\n");
  if (isCrlf(current)) next = next.replace(/\n/g, "\r\n");
  if (next === current) return host.get(id);
  const text = checkedText((hasBom(bytes) ? "\uFEFF" : "") + next, maxBytes);
  // A page's file is written as a page (writePage), unless it's one that couldn't be read and is being mended as text.
  if (PAGE.test(full)) {
    let readable = true;
    try {
      nativeFromText(current);
    } catch {
      readable = false;
    }
    if (readable) {
      try {
        nativeFromText(next);
      } catch (e) {
        throw new EtudeError(`${basename(full)} is an Etude page: that text isn't one (${(e as Error).message})`);
      }
    }
  }
  if (opts.base !== undefined && opts.base !== null && String(opts.base) !== iso(st.mtimeMs)) throw new EtudeError("the file changed on disk since it was opened", 409);
  if (opts.dryRun) return host.get(id);
  writeWhole(full, text, st);
  advanceMtime(full, st);
  peekHeadCache.delete(full);
  return host.get(id);
}

export function createFile(host: FoldersHost, parentId: string, input: { title?: unknown; kind?: unknown; content?: unknown; doc?: unknown; scene?: unknown; board?: unknown; database?: unknown; template?: unknown; icon?: unknown; look?: unknown; unique?: boolean }): LocalNote {
  let { folder, rel, full } = host.at(parentId);
  // Asked for inside a page that is a file (a canvas drawn from the page, a page linked from it): it goes beside it.
  if (rel && statOrNull(full)?.isFile()) {
    rel = parentRel(rel);
    full = dirname(full);
  }
  if (!isDir(full)) throw new EtudeError(`${rel || folder.name} isn't a folder`, 404);
  const kind = String(input.kind ?? "page");
  if (!["page", "canvas", "kanban", "database", "web", "file", "folder"].includes(kind)) throw new EtudeError(`a ${kind} can't be made in a folder on this computer: make a page, a canvas, a kanban board, a database, a web file, a file or a folder`);
  const native = NATIVE.includes(kind as NativeKind);
  if (kind !== "database" && input.database !== undefined) throw new EtudeError("only a database has rows");
  if (kind === "database" && (input.doc !== undefined || input.board !== undefined || input.scene !== undefined)) throw new EtudeError("a database holds its pages in rows");
  const given = String(input.title ?? "").trim();
  const fallback = { folder: "New folder", page: "Untitled", canvas: "Untitled canvas", kanban: "Untitled board", database: "Untitled database", web: "Untitled.html", file: "untitled.txt" }[kind]!;
  let name = given || fallback;
  let pageTitle: string | null = null;
  if (native) {
    const rawStem = PAGE.test(name) ? name.replace(PAGE, "") : name;
    const safeStem = diskName(rawStem, fallback);
    if (given && kind !== "canvas" && safeStem !== rawStem) pageTitle = cleanTitle(rawStem);
    name = `${safeStem}${PAGE_EXT}`;
  } else if (kind === "web") {
    const ext = WEB.exec(name)?.[0] ?? ".html";
    const rawStem = WEB.test(name) ? name.slice(0, -ext.length) : name;
    name = `${diskName(rawStem, "Untitled")}${ext}`;
  }
  name = cleanName(name);
  if (!folder.hidden && name.startsWith(".")) throw new EtudeError(`"${folder.name}" doesn't show names that start with a dot`, 400);
  if (input.unique || !given) name = freeName(full, name);
  const target = host.childPath(full, name);
  if (entryExists(target)) throw new EtudeError(`"${name}" is already there`, 409);
  if (kind === "folder") fs.mkdirSync(target);
  else if (native) {
    if (input.content !== undefined && input.content !== null) throw new EtudeError(`a ${kind === "kanban" ? "kanban board" : kind} isn't text: make a file for text (name.md, name.txt)`);
    const head = { ...(pageTitle ? { title: pageTitle } : {}), icon: typeof input.icon === "string" && input.icon ? input.icon : null, look: normalizeLook(input.look ?? {}) };
    const file: NativeFile =
      kind === "database"
        ? { kind, ...head, database: checkDatabase(input.database === undefined ? emptyDatabase(input.template as DatabaseStarter | undefined) : input.database, checkDoc) }
        : kind === "canvas"
        ? { kind, ...head, scene: input.scene === undefined || input.scene === null ? emptyScene() : checkScene(input.scene) }
        : kind === "kanban"
          ? { kind, ...head, board: input.board === undefined || input.board === null ? emptyBoard(input.template as never) : checkBoard(input.board, checkDoc) }
          : { kind: "page", ...head, doc: checkDoc(input.doc ?? { type: "doc", content: [] }) };
    if (file.database) prepareDatabase(file.database, null);
    const text = checkedText(nativeToText(file), MAX_NATIVE_BYTES);
    fs.writeFileSync(target, text, { flag: "wx" });
    if (file.database && host.mirror()) {
      try {
        host.mirror()?.(fsId(folder.id, rel ? `${rel}/${name}` : name), null, file.database);
      } catch (error) {
        if (fs.readFileSync(target, "utf8") === text) fs.unlinkSync(target);
        throw error;
      }
    }
  } else {
    if (input.content !== undefined && input.content !== null && typeof input.content !== "string") throw new EtudeError("a file's text is a string");
    fs.writeFileSync(target, checkedText((input.content as string | undefined) ?? ""), { flag: "wx" });
  }
  host.dropNames(folder.id);
  return host.get(fsId(folder.id, rel ? `${rel}/${name}` : name));
}

export function writePage(host: FoldersHost, id: string, patch: { doc?: unknown; scene?: unknown; board?: unknown; database?: unknown; title?: unknown; icon?: unknown; look?: unknown }, opts: { base?: unknown; relocating?: boolean; mirrored?: boolean; dryRun?: boolean } = {}): LocalNote {
  const { folder, rel, full } = host.at(id);
  const st = statOrNull(full);
  if (!st || st.isDirectory()) throw new EtudeError(`no page at ${rel} in "${folder.name}"`, 404);
  if (!PAGE.test(full)) throw new EtudeError(`${basename(full)} isn't an Etude page: its text is what's saved`);
  const before = decodeText(editableBytes(full, st, MAX_NATIVE_BYTES));
  if (before === null) throw new EtudeError(`${basename(full)} isn't text`);
  const was = nativeFromText(before);
  if (patch.database !== undefined && was.kind !== "database") throw new EtudeError("only a database has rows");
  if (patch.doc !== undefined && was.kind === "database") throw new EtudeError("a database holds its pages in rows");
  if (patch.doc !== undefined && was.kind !== "page") throw new EtudeError(was.kind === "kanban" ? "a kanban board has a board (columns and cards), not a doc" : "a canvas has a scene, not a doc");
  if (patch.scene !== undefined && was.kind !== "canvas") throw new EtudeError("only a canvas has a scene");
  if (patch.board !== undefined && was.kind !== "kanban") throw new EtudeError("only a kanban board has a board");
  const next: NativeFile = {
    kind: was.kind,
    title: patch.title === undefined ? was.title : cleanTitle(patch.title),
    icon: patch.icon === undefined ? was.icon : typeof patch.icon === "string" && patch.icon ? patch.icon : null,
    look: patch.look === undefined ? was.look : normalizeLook(patch.look ?? {}),
    ...(was.kind === "database" ? { database: patch.database === undefined ? was.database : checkDatabase(patch.database, checkDoc) } : was.kind === "canvas" ? { scene: patch.scene === undefined ? was.scene : checkScene(patch.scene) } : was.kind === "kanban" ? { board: patch.board === undefined ? was.board : checkBoard(patch.board, checkDoc) } : { doc: patch.doc === undefined ? was.doc : checkDoc(patch.doc) }),
  };
  if (patch.database !== undefined) prepareDatabase(next.database!, was.database!, opts.relocating);
  const text = checkedText(nativeToText(next), MAX_NATIVE_BYTES);
  if (text === before) return host.get(id);
  // Only a body is put together with what's on disk; a title, an icon or a look is one value, and the last one wins.
  const body = patch.doc !== undefined || patch.scene !== undefined || patch.board !== undefined || patch.database !== undefined;
  if (body && opts.base !== undefined && opts.base !== null && String(opts.base) !== iso(st.mtimeMs)) throw Object.assign(new EtudeError("this page was changed somewhere else since it was opened", 409), { code: "changed" });
  if (opts.dryRun) return host.get(id);
  writeWhole(full, text, st);
  advanceMtime(full, st);
  peekHeadCache.delete(full);
  if (was.kind === "database") {
    const cached = host.agendaFiles.get(folder.id)?.files.get(id);
    if (cached) cached.mtime = -1;
  }
  if (patch.database !== undefined && !opts.mirrored && !opts.relocating && host.mirror()) {
    try {
      host.mirror()?.(id, was.database!, next.database!);
    } catch (error) {
      if (fs.readFileSync(full, "utf8") === text) writeWhole(full, before, st);
      throw error;
    }
  }
  return host.get(id);
}

export function filePreviews(host: FoldersHost, ids: string[]): { id: string; kind: NoteSummary["kind"]; blocks: never[]; head: string | null }[] {
  const out: { id: string; kind: NoteSummary["kind"]; blocks: never[]; head: string | null }[] = [];
  for (const id of ids.slice(0, 40)) {
    try {
      const { full } = host.at(id);
      const row = host.summary(id);
      let head: string | null = null;
      if (row.local.type === "etude") {
        try {
          const n = host.get(id);
          if (n.kind === "page") {
            out.push({ id, kind: "page", blocks: ((n.doc.content ?? []) as never[]).slice(0, 6), head: null });
            continue;
          }
          if (n.kind === "database" && n.database) {
            const d = n.database;
            out.push({ id, kind: n.kind, blocks: [], head: d.rows.filter((r) => !r.archived).slice(0, 8).map((r) => rowTitle(d, r).slice(0, 160)).join("\n") });
            continue;
          }
          if (n.kind === "canvas" || n.kind === "kanban") {
            out.push({ id, kind: n.kind, blocks: [], head: null });
            continue;
          }
        } catch {}
      }
      if (row.local.type === "markdown" || row.local.type === "text") {
        const buf = new Uint8Array(Math.min(row.local.size, 4096));
        const fd = fs.openSync(full, "r");
        try {
          fs.readSync(fd, buf, 0, buf.length, 0);
        } finally {
          fs.closeSync(fd);
        }
        // A cut in the middle of a character at the end is dropped, not shown as a broken one.
        head = new TextDecoder("utf-8").decode(buf).replace(/\uFFFD+$/, "").split("\n").slice(0, 10).map((l) => l.slice(0, 160)).join("\n");
      }
      out.push({ id, kind: row.kind, blocks: [], head });
    } catch {
      // Gone: no card.
    }
  }
  return out;
}
