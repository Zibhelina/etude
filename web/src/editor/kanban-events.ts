// Shared cross-view sync channel for Kanban boards (full page view + inline page portals).
// Kept separate from kanban-board.tsx so note-kanban.tsx doesn't depend on kanban-board's runtime cycle.
import type { KanbanBoard, Note } from "@/lib/api";

/** Sent with { id, board, from } whenever a board changes in this window, so every place showing it follows. */
export const KANBAN_CHANGED = "etude:kanban-changed";
export const KANBAN_DISCARDED = "etude:kanban-discarded";

interface LatestEntry {
  board: KanbanBoard;
  /** Server `updated` stamp this copy came from (or was edited on top of), if known. */
  updated: string | null;
  /** A broadcast becomes a guarded draft as soon as its writer queues the edit. */
  state: "saved" | "broadcast" | "queued";
  detached?: Set<(id: string) => boolean>;
  evicted?: boolean;
}

const LATEST = new Map<string, LatestEntry>();
// Only local edits supersede a debounce. A newer GET is never evidence of a successful write.
const superseded = new WeakSet<KanbanBoard>();
const revisions = new WeakMap<KanbanBoard, string>();
const writes = new Map<string, Promise<void>>();
const mounted = new Map<string, number>();
const CAPACITY = 32;

function inUse(id: string, entry: LatestEntry) {
  if (mounted.has(id) || writes.has(id)) return true;
  if (entry.detached) for (const pending of entry.detached) if (pending(id)) return true;
  return false;
}

function trimBoards(released?: string) {
  const current = released ? LATEST.get(released) : undefined;
  if (released && current?.evicted && current.state === "saved" && !inUse(released, current)) LATEST.delete(released);
  if (LATEST.size <= CAPACITY) return;
  const idle: string[] = [];
  for (const [id, entry] of LATEST) {
    if (entry.state === "saved" && !inUse(id, entry)) idle.push(id);
  }
  for (let i = 0; i < idle.length - CAPACITY; i++) LATEST.delete(idle[i]);
}

function remember(id: string, entry: LatestEntry) {
  entry.detached = LATEST.get(id)?.detached;
  LATEST.delete(id);
  LATEST.set(id, entry);
  trimBoards();
}

/** A detached writer may still need the latest board identity to reject a superseded patch. */
export function retainBoard(id: string, pending: (id: string) => boolean) {
  mounted.set(id, (mounted.get(id) ?? 0) + 1);
  return () => {
    const count = mounted.get(id)!;
    if (count > 1) mounted.set(id, count - 1);
    else mounted.delete(id);
    const entry = LATEST.get(id);
    if (entry && pending(id)) (entry.detached ??= new Set()).add(pending);
    trimBoards(id);
  };
}

export function queueBoard(id: string, board: KanbanBoard, base?: string) {
  const cur = LATEST.get(id);
  if (cur?.board === board) {
    cur.state = "queued";
    cur.updated ??= base ?? null;
  } else {
    if (cur && cur.state !== "saved") superseded.add(cur.board);
    remember(id, { board, updated: base ?? null, state: "queued" });
  }
  superseded.delete(board);
}

// A page PATCH can become metadata-only while waiting behind another writer.
// Keep its server ancestor off the wire and check it before releasing the board lock.
const origins = new WeakMap<object, { before: Note; matched?: boolean }>();
export function trackBoardPatch(patch: object, before: Note) {
  origins.set(patch, { before });
}

// Reuse the comparison from inside the lock when acknowledging a large board in the pane.
export function sameBoard(patch: object, before: Note, after: Pick<Note, "id" | "kind" | "board">) {
  const origin = origins.get(patch);
  if (origin?.before === before && origin.matched !== undefined) return origin.matched;
  const matched = before.id === after.id && before.kind === after.kind &&
    (before.board === after.board || JSON.stringify(before.board) === JSON.stringify(after.board));
  if (origin?.before === before) origin.matched = matched;
  return matched;
}

function advanceBoardMetadata(before: Note, updated: string) {
  if (before.board) revisions.set(before.board, updated);
  const cur = LATEST.get(before.id);
  if (cur?.updated !== before.updated) return;
  cur.updated = updated;
  revisions.set(cur.board, updated);
}

/** A portal and the page have independent debounce timers but write the same whole board. */
export async function saveBoardPatch<P extends { board?: KanbanBoard; base?: string }, T extends Pick<Note, "id" | "kind" | "updated" | "board">>(id: string, patch: P, save: (p: P) => Promise<T>): Promise<T | null> {
  const before = origins.get(patch)?.before;
  if (!patch.board && !before) return save(patch);
  const board = patch.board;
  const previous = writes.get(id);
  let release!: () => void;
  const done = new Promise<void>((resolve) => { release = resolve; });
  writes.set(id, done);
  try {
    if (previous) await previous;
    if (!board || superseded.has(board)) {
      delete patch.board;
      delete patch.base;
      if (!Object.keys(patch).length) return null;
      const note = await save(patch);
      if (before && sameBoard(patch, before, note)) advanceBoardMetadata(before, note.updated);
      return note;
    }
    const cur = LATEST.get(id);
    const base = cur?.board === board && cur.state === "queued" ? cur.updated : undefined;
    if (base) patch.base = base;
    const note = await save(patch);
    // Publish the acknowledgement before the sibling writer takes the lock.
    if (note?.updated) markBoardSaved(id, note.updated, note.board ?? board, board, base ?? patch.base);
    return note;
  } finally {
    if (writes.get(id) === done) writes.delete(id);
    release();
    trimBoards(id);
  }
}

/**
 * The newest version of a board this window has seen (a view opened again starts from it, not from an older copy).
 * A fresh server copy can supersede a cached snapshot, but never the writer's pending draft.
 */
export const latestBoard = (id: string, serverUpdated?: string): KanbanBoard | undefined => {
  const entry = LATEST.get(id);
  if (!entry) return undefined;
  if (serverUpdated && entry.state !== "queued") {
    if (id.startsWith("fs:")) {
      if (entry.state === "saved" && entry.updated !== serverUpdated) return undefined;
    } else {
      if (entry.state === "saved" && !entry.updated) return undefined;
      if (entry.updated && serverUpdated > entry.updated) return undefined;
    }
  }
  LATEST.delete(id);
  LATEST.set(id, entry);
  return entry.board;
};

/** Records a fresh board fetched from the server so stale cached boards in `LATEST` never clobber it. */
export const syncLatestBoard = (id: string, board: KanbanBoard, updated: string, opts?: { force?: boolean }): boolean => {
  const cur = LATEST.get(id);
  if (cur?.state === "queued") return false;
  if (!opts?.force) {
    // Restoring a file can move its mtime backwards. Keep pending edits in either direction.
    const local = id.startsWith("fs:");
    if (cur?.state === "broadcast" && (local || !cur.updated || updated <= cur.updated)) return false;
    if (!local && cur?.updated && updated < cur.updated) return false;
  }
  revisions.set(board, updated);
  remember(id, { board, updated, state: "saved" });
  return true;
};

/** Marks a board's local edits as persisted at server timestamp `updated`. */
export const markBoardSaved = (id: string, updated: string, board?: KanbanBoard, sent = board, base?: string) => {
  const cur = LATEST.get(id);
  if (cur?.updated && updated < cur.updated && !id.startsWith("fs:")) return false;
  if (sent) revisions.set(sent, updated);
  if (cur && cur.state !== "saved" && cur.board !== sent) {
    // Only a successor of the write we just acknowledged can inherit its revision.
    if (!base || cur.updated === base) cur.updated = updated;
    return false;
  }
  const saved = board ?? cur?.board;
  if (saved) {
    revisions.set(saved, updated);
    remember(id, { board: saved, updated, state: "saved" });
  }
  return true;
};

/** Ordinary cache eviction must never discard a draft. Explicit discard and test resets are separate. */
export const clearLatestBoard = (id?: string, mode?: "evict" | "discard") => {
  if (id === undefined) return LATEST.clear();
  const entry = LATEST.get(id);
  if (!entry || (mode === "evict" && entry.state !== "saved")) return;
  if (mode === "discard") {
    LATEST.delete(id);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(KANBAN_DISCARDED, { detail: id }));
  } else if (mode && inUse(id, entry)) entry.evicted = true;
  else LATEST.delete(id);
};

export const kanbanChanged = (
  id: string,
  board: KanbanBoard,
  from: string,
  opts?: { updated?: string | null; dirty?: boolean; origin?: KanbanBoard },
) => {
  const cur = LATEST.get(id);
  const dirty = opts?.dirty ?? from !== "outside";
  let updated: string | null;
  if (!dirty) {
    if (cur?.state === "queued") return;
    updated = opts?.updated ?? cur?.updated ?? null;
    if (updated && !syncLatestBoard(id, board, updated)) return;
  } else if (opts?.origin) {
    updated = cur?.board === opts.origin ? cur.updated : revisions.get(opts.origin) ?? opts.updated ?? null;
  } else {
    updated = opts?.updated ?? cur?.updated ?? null;
  }
  if (dirty && cur && cur.board !== board) superseded.add(cur.board);
  if (dirty || !updated) remember(id, { board, updated, state: dirty ? "broadcast" : "saved" });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(KANBAN_CHANGED, { detail: { id, board, from } }));
  }
};
