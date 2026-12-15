import { rmSync } from "node:fs";
import type { Etude } from "./engine.ts";
import { EtudeError } from "./errors.ts";
import { isFsId, type LocalNote } from "./folders.ts";
import { sceneFromExcalidraw, type CanvasScene, type Note } from "./notes.ts";
import { notePaths } from "./notes-edit.ts";

export type ResolvedNote = (Note & { local?: never }) | LocalNote;
type NoteStore = Pick<Etude, "notes" | "folders">;
export type NotePatch = Partial<Pick<Note, "title" | "icon" | "doc" | "kind" | "look">> & {
  scene?: NonNullable<Note["scene"]>;
  board?: NonNullable<Note["board"]>;
  content?: string;
};

/** Resolve a collection note or a file inside an open local folder (fs: id, path on disk, or "Folder/path"). */
export function resolveNote(store: NoteStore, ref: string): ResolvedNote {
  const s = String(ref ?? "").trim();
  if (isFsId(s) || /^(~|\/|[A-Za-z]:[\\/])/.test(s)) return store.folders.get(store.folders.ref(s));
  try {
    return store.notes.resolve(s);
  } catch (e) {
    try {
      return store.folders.get(store.folders.ref(s));
    } catch {
      throw e;
    }
  }
}

/** Resolve an optional parent (folder or page) for `note new`: collection note or open local folder/file. */
export function resolveParentId(store: NoteStore, ref: string | undefined): string | null {
  if (!ref) return null;
  const s = String(ref).trim();
  if (isFsId(s) || /^(~|\/|[A-Za-z]:[\\/])/.test(s)) return store.folders.ref(s);
  try {
    return store.notes.resolve(s).id;
  } catch (e) {
    try {
      return store.folders.ref(s);
    } catch {
      throw e;
    }
  }
}

/** Roll back only the files this import created. Existing content-addressed files may have other owners. */
export function importDrawing<T>(store: Pick<Etude, "storeMedia">, raw: unknown, dryRun: boolean, save: (scene: CanvasScene) => T): T {
  const created: string[] = [];
  try {
    const scene = sceneFromExcalidraw(raw, (name, data) => {
      const media = store.storeMedia(name, data, { dryRun });
      if (!dryRun && media.created) created.push(media.path);
      return media;
    });
    return save(scene);
  } catch (error) {
    const failures: unknown[] = [];
    for (const path of created) {
      try {
        rmSync(path, { force: true });
      } catch (cleanup) {
        failures.push(cleanup);
      }
    }
    if (failures.length) throw new AggregateError([error, ...failures], "Canvas import and media cleanup failed");
    throw error;
  }
}

/** Update a collection note or a local-folder file (.etude page/canvas/kanban or text/web file). */
export function updateNote(store: NoteStore & Pick<Etude, "db">, n: ResolvedNote, patch: NotePatch, dryRun = false): ResolvedNote {
  if (!isFsId(n.id)) {
    const update = () => store.notes.update(n.id, { ...patch, base: n.updated });
    return dryRun ? store.db.dryRunTx(update) : update();
  }
  if (patch.kind !== undefined) throw new EtudeError("a file on this computer can't change kind in place");
  if (patch.scene !== undefined && n.kind !== "canvas") throw new EtudeError("only a canvas has a scene");
  const native = n.kind === "page" || n.kind === "canvas" || n.kind === "kanban" || n.kind === "database";
  const writePage = native && (patch.doc !== undefined || patch.scene !== undefined || patch.board !== undefined || patch.icon !== undefined || patch.look !== undefined);
  const writeText = !native && patch.content !== undefined;
  // Check a combined edit's destination before changing the file.
  if (patch.title !== undefined && (dryRun || writePage || writeText)) store.folders.rename(n.id, patch.title, { dryRun: true });
  const opts = { base: n.updated, dryRun };
  let cur = n;
  if (writePage) {
    cur = store.folders.writePage(n.id, { doc: patch.doc, scene: patch.scene, board: patch.board, icon: patch.icon, look: patch.look }, opts);
  } else if (writeText) {
    cur = store.folders.write(n.id, patch.content, opts);
  }
  if (dryRun) {
    const preview = { ...cur };
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined) Object.assign(preview, { [key]: value });
    }
    return preview;
  }
  if (patch.title !== undefined) cur = store.folders.rename(cur.id, patch.title);
  return cur;
}

export function resolvedPath(store: NoteStore, n: ResolvedNote): string {
  if (isFsId(n.id)) return n.local?.path || n.title;
  return notePaths(store.notes.list()).get(n.id) ?? n.title;
}
