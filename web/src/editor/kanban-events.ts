// Shared cross-view sync channel for Kanban boards (full page view + inline page portals).
// Kept separate from kanban-board.tsx so note-kanban.tsx doesn't depend on kanban-board's runtime cycle.
import type { KanbanBoard } from "@/lib/api";

/** Sent with { id, board, from } whenever a board changes in this window, so every place showing it follows. */
export const KANBAN_CHANGED = "etude:kanban-changed";

const LATEST = new Map<string, KanbanBoard>();

/** The newest version of a board this window has seen (a view opened again starts from it, not from an older copy). */
export const latestBoard = (id: string): KanbanBoard | undefined => LATEST.get(id);

export const kanbanChanged = (id: string, board: KanbanBoard, from: string) => {
  LATEST.set(id, board);
  window.dispatchEvent(new CustomEvent(KANBAN_CHANGED, { detail: { id, board, from } }));
};
