import type { Etude } from "./engine.ts";
import { EtudeError } from "./errors.ts";
import { isFsId, type LocalNote } from "./folders.ts";
import type { Note } from "./notes.ts";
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

/** Update a collection note or a local-folder file (.etude page/canvas/kanban or text/web file). */
export function updateNote(store: NoteStore, n: ResolvedNote, patch: NotePatch, dryRun = false): ResolvedNote {
  if (dryRun) {
    const preview = { ...n };
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined) Object.assign(preview, { [key]: value });
    }
    return preview;
  }
  if (!isFsId(n.id)) return store.notes.update(n.id, { ...patch, base: n.updated });
  if (patch.kind !== undefined) throw new EtudeError("a file on this computer can't change kind in place");
  let cur: ResolvedNote = n;
  const isEtude = cur.kind === "page" || cur.kind === "canvas" || cur.kind === "kanban" || cur.kind === "database";
  if (isEtude) {
    if (patch.doc !== undefined || patch.scene !== undefined || patch.board !== undefined || patch.icon !== undefined || patch.look !== undefined) {
      cur = store.folders.writePage(cur.id, { doc: patch.doc, scene: patch.scene, board: patch.board, icon: patch.icon, look: patch.look }, { base: n.updated });
    }
  } else if (patch.content !== undefined) {
    cur = store.folders.write(cur.id, patch.content, { base: n.updated });
  }
  if (patch.title !== undefined) cur = store.folders.rename(cur.id, patch.title);
  return cur;
}

export function resolvedPath(store: NoteStore, n: ResolvedNote): string {
  if (isFsId(n.id)) return n.local?.path || n.title;
  return notePaths(store.notes.list()).get(n.id) ?? n.title;
}
