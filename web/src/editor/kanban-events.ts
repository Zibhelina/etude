// Shared cross-view sync channel for Kanban boards (full page view + inline page portals).
// Kept separate from kanban-board.tsx so note-kanban.tsx doesn't depend on kanban-board's runtime cycle.
import type { KanbanBoard } from "@/lib/api";

/** Sent with { id, board, from } whenever a board changes in this window, so every place showing it follows. */
export const KANBAN_CHANGED = "etude:kanban-changed";

interface LatestEntry {
  board: KanbanBoard;
  /** Server `updated` stamp this copy came from (or was edited on top of), if known. */
  updated: string | null;
  /** True while this window holds unsaved local edits not yet acknowledged by the server. */
  dirty: boolean;
}

const LATEST = new Map<string, LatestEntry>();
const writes = new Map<string, Promise<void>>();

/** A portal and the page have independent debounce timers but write the same whole board. */
export async function saveBoardPatch<P extends { board?: KanbanBoard }, T>(id: string, patch: P, save: (p: P) => Promise<T>): Promise<T | null> {
  if (!patch.board) return save(patch);
  const previous = writes.get(id);
  let release!: () => void;
  const done = new Promise<void>((resolve) => { release = resolve; });
  writes.set(id, done);
  try {
    if (previous) await previous;
    const latest = LATEST.get(id);
    if (latest && latest.board !== patch.board) {
      patch = { ...patch };
      delete patch.board;
      if (!Object.keys(patch).length) return null;
    }
    return await save(patch);
  } finally {
    if (writes.get(id) === done) writes.delete(id);
    release();
  }
}

/**
 * The newest version of a board this window has seen (a view opened again starts from it, not from an older copy).
 * When `serverUpdated` is supplied and strictly newer than what `LATEST` was based on, returns `undefined` so fresh
 * server state is never overwritten by a stale cached entry.
 */
export const latestBoard = (id: string, serverUpdated?: string): KanbanBoard | undefined => {
  const entry = LATEST.get(id);
  if (!entry) return undefined;
  if (serverUpdated) {
    if (id.startsWith("fs:")) return entry.dirty || entry.updated === serverUpdated ? entry.board : undefined;
    if (!entry.dirty && (!entry.updated || serverUpdated > entry.updated)) return undefined;
    if (entry.dirty && entry.updated && serverUpdated > entry.updated) return undefined;
  }
  return entry.board;
};

/** Records a fresh board fetched from the server so stale cached boards in `LATEST` never clobber it. */
export const syncLatestBoard = (id: string, board: KanbanBoard, updated: string, opts?: { force?: boolean }): boolean => {
  const cur = LATEST.get(id);
  if (!opts?.force) {
    // Restoring a file can move its mtime backwards. Keep pending edits in either direction.
    const local = id.startsWith("fs:");
    if (cur?.dirty && (local || !cur.updated || updated <= cur.updated)) return false;
    if (!local && cur?.updated && updated < cur.updated) return false;
  }
  LATEST.set(id, { board, updated, dirty: false });
  return true;
};

/** Marks a board's local edits as persisted at server timestamp `updated`. */
export const markBoardSaved = (id: string, updated: string, board?: KanbanBoard, sent = board) => {
  const cur = LATEST.get(id);
  if (cur?.updated && updated < cur.updated && !id.startsWith("fs:")) return false;
  if (cur?.dirty && cur.board !== sent) {
    // Another view has already edited the board we sent.
    cur.updated = updated;
    return false;
  }
  if (cur) {
    LATEST.set(id, { board: board ?? cur.board, updated, dirty: false });
  } else if (board) {
    LATEST.set(id, { board, updated, dirty: false });
  }
  return true;
};

/** Drops one board (or all boards, for tests) from `LATEST`. */
export const clearLatestBoard = (id?: string) => {
  if (id === undefined) LATEST.clear();
  else LATEST.delete(id);
};

export const kanbanChanged = (
  id: string,
  board: KanbanBoard,
  from: string,
  opts?: { updated?: string | null; dirty?: boolean },
) => {
  const cur = LATEST.get(id);
  const dirty = opts?.dirty ?? from !== "outside";
  let updated: string | null;
  if (!dirty) {
    updated = opts?.updated ?? cur?.updated ?? null;
    if (updated && !syncLatestBoard(id, board, updated)) return;
  } else if (cur?.updated && opts?.updated) {
    updated = cur.updated > opts.updated ? cur.updated : opts.updated;
  } else {
    updated = opts?.updated ?? cur?.updated ?? null;
  }
  LATEST.set(id, { board, updated, dirty });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(KANBAN_CHANGED, { detail: { id, board, from } }));
  }
};
