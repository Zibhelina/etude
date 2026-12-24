import fs from "node:fs";
import { basename, dirname, sep } from "node:path";
import { EtudeError } from "./errors.ts";
import { freeName, isDir, peekHeadCache, reason, statOrNull } from "./folder-io.ts";
import { cleanName, MARKDOWN, parentRel, pathKey } from "./folder-paths.ts";
import { type FileMove, type FoldersHost, fsId, isFsId, type LocalNote, type LocalSummary, type MovePlan, PAGE, parseFsId } from "./folder-types.ts";

export function placeFiles(host: FoldersHost, items: { id: string; parentId: string; index?: number }[]): { from: string; id: string }[] {
  const out: { from: string; id: string }[] = [];
  const spots = new Map<string, { name: string; index: number }[]>();
  // Every destination is checked before anything moves, so a name already taken leaves all of them where they were.
  const plan: MovePlan = { gone: new Set(), taken: new Set() };
  const steps = items.map((it) => {
    const { folder, rel, full } = host.at(it.id);
    if (!rel) throw new EtudeError("an open folder stays at the top level");
    if (!isFsId(it.parentId)) throw new EtudeError("a file on this computer moves between folders on this computer; a page in the collection can't hold it");
    const to = host.at(it.parentId);
    const dir = fsId(to.folder.id, to.rel);
    const stays = fsId(folder.id, parentRel(rel)) === dir;
    if (!stays) {
      const { from, target } = checkMove(host, it.id, it.parentId, basename(full), plan);
      plan.gone.add(from.full);
      plan.taken.add(pathKey(target));
    }
    return { ...it, dir, name: basename(full), at: stays ? fsId(folder.id, rel) : null };
  });
  const moves: FileMove[] = [];
  try {
    for (const it of steps) {
      const id = it.at ?? host.relocate(it.id, it.parentId, it.name, { moves }).id;
      out.push({ from: it.id, id });
      if (it.index !== undefined && Number.isFinite(it.index)) spots.set(it.dir, [...(spots.get(it.dir) ?? []), { name: it.name, index: Math.trunc(it.index) }]);
    }
  } finally {
    // One look through the open folders for all of them, also for those already moved when the disk refuses one.
    if (moves.length) host.databaseMoved(moves);
  }
  // Lowest place first, so each lands where it was asked among the ones already put down.
  for (const [dir, list] of spots) {
    const sorted = [...list].sort((a, b) => a.index - b.index);
    const run: string[] = [];
    let start = sorted[0].index;
    const flush = () => run.length && (host.arrange(dir, [...run], start), (run.length = 0));
    for (const s of sorted) {
      if (run.length && s.index !== start + run.length) flush();
      if (!run.length) start = s.index;
      run.push(s.name);
    }
    flush();
  }
  return out;
}

export function renameFile(host: FoldersHost, id: string, title: unknown, opts: { dryRun?: boolean } = {}): LocalNote {
  const { folder, rel, full } = host.at(id);
  if (!rel) {
    const rename = () => host.get(fsId(host.edit(folder.id, { name: String(title ?? "") }).id));
    return opts.dryRun ? host.db.dryRunTx(rename) : rename();
  }
  const old = basename(full);
  let name = cleanName(title);
  const st = statOrNull(full);
  if (st && !st.isDirectory()) {
    if (PAGE.test(old) && !PAGE.test(name)) name += PAGE.exec(old)![0];
    else if (MARKDOWN.test(old) && !MARKDOWN.test(name)) name += MARKDOWN.exec(old)![0];
  }
  if (name === old) return host.get(id);
  return host.relocate(id, fsId(folder.id, parentRel(rel)), name, opts);
}

export function moveFile(host: FoldersHost, id: string, toDirId: string, index?: number): LocalNote {
  return host.get(host.place([{ id, parentId: toDirId, index }])[0].id);
}

/** Whether something can go there under that name. `plan`: what earlier moves of the same batch will have changed. */
function checkMove(host: FoldersHost, id: string, toDirId: string, name: string, plan?: MovePlan) {
  const from = host.at(id);
  const to = host.at(toDirId);
  const left = (p: string) => !!plan && [...plan.gone].some((g) => p === g || p.startsWith(g + sep));
  if (!fs.existsSync(from.full) || left(from.full)) throw new EtudeError("that file is gone", 404);
  if (!isDir(to.full) || left(to.full)) throw new EtudeError(`${to.rel || to.folder.name} isn't a folder`, 404);
  const safeName = cleanName(name);
  if (!to.folder.hidden && safeName.startsWith(".")) throw new EtudeError(`"${to.folder.name}" doesn't show names that start with a dot`, 400);
  const next = fsId(to.folder.id, to.rel ? `${to.rel}/${safeName}` : safeName);
  const target = host.at(next).full;
  if (target === from.full) return { from, to, next, target };
  if (target.startsWith(from.full + sep)) throw new EtudeError("a folder can't go inside itself");
  const there = statOrNull(target);
  // On a disk that ignores case, a new capital in the name is the same file: let it through.
  if (plan?.taken.has(pathKey(target))) throw new EtudeError(`"${safeName}" is already there`, 409);
  if (there && !left(target) && !(there.ino && there.ino === statOrNull(from.full)?.ino && target.toLowerCase() === from.full.toLowerCase())) throw new EtudeError(`"${safeName}" is already there`, 409);
  host.beforeMove(id, toDirId);
  return { from, to, next, target };
}

export function relocateFile(host: FoldersHost, id: string, toDirId: string, name: string, opts: { dryRun?: boolean; moves?: FileMove[] } = {}): LocalNote {
  const { from, to, next, target } = checkMove(host, id, toDirId, name);
  if (target === from.full) return host.get(id);
  if (opts.dryRun) return host.get(id);
  try {
    fs.renameSync(from.full, target);
  } catch (e) {
    throw new EtudeError(`couldn't move it: ${reason(e)}`);
  }
  peekHeadCache.delete(from.full);
  peekHeadCache.delete(target);
  moveMarks(host, id, next);
  host.dropNames(from.folder.id);
  host.dropNames(to.folder.id);
  if (opts.moves) opts.moves.push([id, next]);
  else host.databaseMoved([[id, next]]);
  return host.get(next);
}

/** Pins and Jump back in follow a file to its new place (and everything inside a folder that moved). */
function moveMarks(host: FoldersHost, from: string, to: string | null) {
  host.afterMove(from, to);
  if (to !== null) {
    host.db.tx(() => {
      // A folder's own order goes where the folder goes.
      for (const r of host.db.all("SELECT dir, names FROM local_order WHERE dir = ? OR instr(dir, ?) = 1", from, from + "/")) {
        host.db.run("DELETE FROM local_order WHERE dir = ?", r.dir);
        host.db.run("INSERT OR REPLACE INTO local_order (dir, names) VALUES (?, ?)", to + String(r.dir).slice(from.length), r.names);
      }
      // Renamed where it is: it keeps its place.
      const a = parseFsId(from), b = parseFsId(to);
      if (a.folder === b.folder && parentRel(a.rel) === parentRel(b.rel)) {
        const dir = fsId(a.folder, parentRel(a.rel));
        const order = host.orderOf(dir);
        const was = a.rel.slice(a.rel.lastIndexOf("/") + 1), now = b.rel.slice(b.rel.lastIndexOf("/") + 1);
        if (order?.includes(was)) host.db.run("UPDATE local_order SET names = ? WHERE dir = ?", JSON.stringify(order.map((n) => (n === was ? now : n))), dir);
      }
    });
  }
  host.db.tx(() => {
    const rows = host.db.all("SELECT id, pinned, opened FROM local_marks WHERE id = ? OR instr(id, ?) = 1", from, from + "/");
    for (const r of rows) {
      host.db.run("DELETE FROM local_marks WHERE id = ?", r.id);
      if (to !== null) host.db.run("INSERT OR REPLACE INTO local_marks (id, pinned, opened) VALUES (?, ?, ?)", to + String(r.id).slice(from.length), r.pinned ?? null, r.opened ?? null);
    }
  });
}

/** Keeps the pins, Jump back in and hand-made order of what goes to the trash, for Undo. A new folder of that name starts without them. */
function setAside(host: FoldersHost, id: string, trashed: string) {
  host.schema();
  host.db.tx(() => {
    const inside = (column: string) => `${column} = ? OR instr(${column}, ?) = 1`;
    const rel = (x: unknown) => String(x).slice(id.length);
    const marks = host.db.all(`SELECT id, pinned, opened FROM local_marks WHERE ${inside("id")}`, id, id + "/").map((r) => [rel(r.id), r.pinned, r.opened]);
    const orders = host.db.all(`SELECT dir, names FROM local_order WHERE ${inside("dir")}`, id, id + "/").map((r) => [rel(r.dir), r.names]);
    host.db.run(`DELETE FROM local_order WHERE ${inside("dir")}`, id, id + "/");
    // Whatever was emptied from the trash since can't come back.
    const root = fsId(parseFsId(id).folder) + "/";
    for (const { id: old } of host.db.all<{ id: string }>("SELECT id FROM local_trash WHERE instr(id, ?) = 1", root)) {
      if (old === trashed || !inTrash(host, old)) host.db.run("DELETE FROM local_trash WHERE id = ?", old);
    }
    if (marks.length || orders.length) host.db.run("INSERT INTO local_trash (id, marks, orders) VALUES (?, ?, ?)", trashed, JSON.stringify(marks), JSON.stringify(orders));
  });
}

function inTrash(host: FoldersHost, id: string): boolean {
  try {
    return fs.existsSync(host.at(id, true).full);
  } catch {
    return false;
  }
}

function takeBack(host: FoldersHost, id: string, trashed: string) {
  host.schema();
  host.db.tx(() => {
    const kept = host.db.get<{ marks: string; orders: string }>("SELECT marks, orders FROM local_trash WHERE id = ?", trashed);
    if (!kept) return;
    for (const [rel, pinned, opened] of JSON.parse(kept.marks) as [string, string | null, string | null][]) host.db.run("INSERT OR REPLACE INTO local_marks (id, pinned, opened) VALUES (?, ?, ?)", id + rel, pinned, opened);
    for (const [rel, names] of JSON.parse(kept.orders) as [string, string][]) host.db.run("INSERT OR REPLACE INTO local_order (dir, names) VALUES (?, ?)", id + rel, names);
    host.db.run("DELETE FROM local_trash WHERE id = ?", trashed);
  });
}

export function trashFile(host: FoldersHost, id: string): { ids: string[]; archived: true; trashed: string } {
  const { folder, rel, full } = host.at(id);
  if (!rel) throw new EtudeError("that's the open folder itself: close it instead (it stays on disk)");
  if (!fs.existsSync(full)) throw new EtudeError("that file is gone", 404);
  const bin = host.at(fsId(folder.id, folder.trash), true).full;
  if (full === bin) throw new EtudeError("that's the trash itself");
  if (full.startsWith(bin + sep)) throw new EtudeError("it's already in the trash");
  if (bin.startsWith(full + sep)) throw new EtudeError("the trash is inside that folder");
  fs.mkdirSync(bin, { recursive: true });
  const name = freeName(bin, basename(full));
  try {
    fs.renameSync(full, host.childPath(bin, name));
  } catch (e) {
    throw new EtudeError(`couldn't move it to the trash: ${reason(e)}`);
  }
  peekHeadCache.delete(full);
  setAside(host, fsId(folder.id, rel), fsId(folder.id, `${folder.trash}/${name}`));
  moveMarks(host, id, null);
  host.dropNames(folder.id);
  return { ids: [id], archived: true, trashed: `${folder.trash}/${name}` };
}

export function restoreFile(host: FoldersHost, id: string, trashed: string): LocalSummary {
  const { folder, rel, full } = host.at(id);
  const bin = folder.trash.split("/");
  const parts = String(trashed ?? "").split("/").filter(Boolean);
  if (parts.length <= bin.length || bin.some((b, i) => parts[i] !== b)) throw new EtudeError("that isn't in this folder's trash");
  const from = host.at(fsId(folder.id, parts.join("/")), true);
  if (!fs.existsSync(from.full)) throw new EtudeError("it isn't in the trash any more", 404);
  if (fs.existsSync(full)) throw new EtudeError(`something else is at ${rel} now`, 409);
  fs.mkdirSync(dirname(full), { recursive: true });
  fs.renameSync(from.full, full);
  peekHeadCache.delete(full);
  takeBack(host, fsId(folder.id, rel), fsId(folder.id, parts.join("/")));
  host.dropNames(folder.id);
  return host.summary(id);
}
