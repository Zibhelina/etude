import type { CanvasScene, KanbanBoard, Note, NoteDoc, NoteLook } from "@/lib/api";

type LazyNoteDoc = NoteDoc | (() => NoteDoc);
export const resolveDoc = (d: LazyNoteDoc | undefined): NoteDoc | undefined => (typeof d === "function" ? d() : d);
export type SavePatch = { title?: string; pageTitle?: string | null; doc?: LazyNoteDoc; scene?: CanvasScene; content?: string; board?: KanbanBoard; icon?: string | null; look?: NoteLook };
export type ResolvedSavePatch = Omit<SavePatch, "doc"> & { doc?: NoteDoc };
export type CachePatch = SavePatch & { updated?: string; local?: Note["local"] };

export function applyNotePatch(cur: Note, patch: CachePatch, nextDoc: NoteDoc | undefined): Note {
  let nextLocal = patch.local !== undefined ? patch.local : cur.local;
  if (patch.pageTitle !== undefined && nextLocal) {
    const local = { ...nextLocal };
    const trimmed = patch.pageTitle?.trim() ?? "";
    if (trimmed) local.pageTitle = trimmed;
    else delete local.pageTitle;
    nextLocal = local;
  }
  return {
    ...cur,
    ...(patch.updated !== undefined ? { updated: patch.updated } : {}),
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
    ...(patch.look !== undefined ? { look: patch.look } : {}),
    ...(nextDoc !== undefined ? { doc: nextDoc } : {}),
    ...(patch.scene !== undefined ? { scene: patch.scene } : {}),
    ...(patch.content !== undefined ? { content: patch.content } : {}),
    ...(patch.board !== undefined ? { board: patch.board } : {}),
    ...(nextLocal !== cur.local ? { local: nextLocal } : {}),
  };
}

// A single entry owns the snapshot and any deferred editor read. Never serialize a document on each keystroke.
type Entry = { note: Note; readDoc?: () => NoteDoc };
const CAPACITY = 32;
type CacheKey = (id: string) => Note | undefined;
const liveCaches = new Set<WeakRef<CacheKey>>();
const invalidateEntry = new WeakMap<CacheKey, (id: string) => void>();

/** Evict one or more notes from every live Notebook cache that currently holds them. */
export function invalidateCachedNotes(ids: Iterable<string>) {
  const list = Array.isArray(ids) ? ids : [...ids];
  if (!list.length) return;
  for (const ref of liveCaches) {
    const key = ref.deref();
    if (!key) {
      liveCaches.delete(ref);
      continue;
    }
    const evict = invalidateEntry.get(key);
    if (evict) for (const id of list) evict(id);
  }
}

export function invalidateCachedNote(id: string) {
  invalidateCachedNotes([id]);
}

export function createNoteCache(clearBoard: (id: string, mode: "evict" | "discard") => void) {
  const entries = new Map<string, Entry>();

  function getCachedNote(id: string) {
    const entry = entries.get(id);
    if (!entry) return undefined;
    const readDoc = entry.readDoc;
    if (readDoc) {
      delete entry.readDoc;
      entry.note = { ...entry.note, doc: readDoc() };
    }
    return entry.note;
  }

  function drop(id: string) {
    const entry = entries.get(id);
    entries.delete(id);
    if (entry?.note.kind === "kanban") clearBoard(id, "evict");
  }

  // Writes, not reads, promote an entry. Replacing a snapshot also discards its pending read.
  function store(id: string, entry: Entry) {
    entries.delete(id);
    entries.set(id, entry);
    if (entries.size > CAPACITY) {
      const oldest = entries.keys().next().value;
      if (oldest !== undefined) drop(oldest);
    }
  }

  function cacheNote(note: Note) {
    store(note.id, { note });
  }

  function patchCache(id: string, patch: CachePatch) {
    const entry = entries.get(id);
    if (!entry) return;
    const cur = entry.note;
    let { readDoc } = entry;
    let nextDoc: NoteDoc | undefined;
    if (typeof patch.doc === "function") readDoc = patch.doc;
    else if (patch.doc !== undefined) {
      readDoc = undefined;
      nextDoc = patch.doc;
    }
    const next = applyNotePatch(cur, patch, nextDoc);
    store(id, { note: next, readDoc });
  }

  function evictNote(id: string, mode: "evict" | "discard" = "evict") {
    entries.delete(id);
    clearBoard(id, mode);
    for (const key of entries.keys()) if (key.startsWith(`${id}/`)) drop(key);
  }

  invalidateEntry.set(getCachedNote, (id: string) => {
    if (entries.has(id)) drop(id);
    for (const key of entries.keys()) if (key.startsWith(`${id}/`)) drop(key);
  });
  liveCaches.add(new WeakRef(getCachedNote));

  return { getCachedNote, cacheNote, patchCache, evictNote };
}
