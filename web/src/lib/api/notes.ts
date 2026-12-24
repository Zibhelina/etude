import type { DatabaseDoc, DatabaseStarter } from "../../../../src/core/database.ts";
import type { NotionImportResult, NotionPreview } from "../../../../src/core/notion-types.ts";
import type { CanvasScene, KanbanColor, NoteSummary, NotePreview, NoteLook, NoteDoc, NoteGraph, Note, KanbanBoard } from "./types/notes";
import { call, qs } from "./client";
import { withApiToken } from "../transport";
import { t } from "@/lib/i18n";
import { localizedKanbanBoard } from "../kanban-template";

export const KANBAN_COLORS: KanbanColor[] = ["grey", "red", "orange", "gold", "green", "teal", "blue", "purple", "pink"];

export const notesApi = {
  notes: (archived = false, opts?: { signal?: AbortSignal }) => call<NoteSummary[]>("GET", `/api/notes${qs({ archived: archived ? 1 : undefined })}`, undefined, undefined, opts?.signal),
  note: (id: string, opts?: { signal?: AbortSignal }) => call<Note>("GET", `/api/notes/${encodeURIComponent(id)}`, undefined, undefined, opts?.signal),
  searchNotes: (q: string, limit = 20, scope?: "files") => call<(NoteSummary & { snippet: string })[]>("GET", `/api/notes/search${qs({ q, limit, scope })}`),
  createNote: (input: { /** In a folder on this computer: a name already taken gets a number instead of an error. */ unique?: boolean; title?: string; parentId?: string | null; doc?: NoteDoc; icon?: string | null; after?: string | null; kind?: "page" | "folder" | "canvas" | "pdf" | "file" | "web" | "kanban" | "database"; scene?: CanvasScene; file?: string; content?: string; database?: DatabaseDoc; board?: KanbanBoard; template?: DatabaseStarter | "basic" | "week" | "empty" }) => call<Note>("POST", "/api/notes", input.kind === "kanban" && input.board === undefined ? { ...input, board: localizedKanbanBoard(input.template === "week" || input.template === "empty" ? input.template : "basic", t) } : input),
  /** With `base` (the `updated` it last read), a body change refuses with 409 when the page was saved somewhere else since. */
  updateNote: (id: string, patch: { title?: string; pageTitle?: string | null; doc?: NoteDoc; icon?: string | null; look?: NoteLook; kind?: "page" | "folder"; scene?: CanvasScene; content?: string; database?: DatabaseDoc; board?: KanbanBoard; base?: string }) => call<Note>("PATCH", `/api/notes/${encodeURIComponent(id)}`, patch),
  noteStamp: (id: string) => call<{ updated: string }>("GET", `/api/notes/${encodeURIComponent(id)}/stamp`),
  notesTreeStamp: () => call<{ stamp: string }>("GET", "/api/notes/tree-stamp"),
  /** Opens a portal to a web file or canvas in a page (at the end, or before top-level block `at`). */
  addPortal: (pageId: string, note: string, opts: { at?: number; height?: number } = {}) => call<Note>("POST", `/api/notes/${encodeURIComponent(pageId)}/portal`, { note, ...opts }),
  /** A .excalidraw file (its text) as a new canvas. */
  importExcalidraw: (data: string, title: string, parentId: string | null = null) => call<Note>("POST", "/api/notes/import-excalidraw", { data, title, parentId }),
  moveNote: (id: string, parentId: string | null, index?: number) => call<Note>("POST", `/api/notes/${encodeURIComponent(id)}/move`, { parentId, index }),
  setNoteArchived: (id: string, archived: boolean) => call<{ ids: string[]; archived: boolean; /** A file on this computer: where it went in its folder's trash. */ trashed?: string }>("POST", `/api/notes/${encodeURIComponent(id)}/archive`, { archived }),
  noteGraph: () => call<NoteGraph>("GET", "/api/notes/graph"),
  noteBacklinks: (id: string) => call<(NoteSummary & { snippet: string })[]>("GET", `/api/notes/${encodeURIComponent(id)}/backlinks`),
  importNotes: (files: { path: string; text: string }[], media: Record<string, string>, parentId: string | null = null, pdfs: { path: string; file: string }[] = []) =>
    call<{ pages: number; folders: number; files?: number; links: number; unresolved: number; pdfs: number; root: string | null; ids: string[] }>("POST", "/api/notes/import", { files, media, parentId, pdfs }),
  previewNotionZip: (file: File) => call<NotionPreview>("POST", "/api/notes/import/notion?preview=1", undefined, file),
  importNotionZip: (file: File, parentId?: string | null) => call<NotionImportResult>("POST", `/api/notes/import/notion${qs({ parentId })}`, undefined, file),
  noteExportUrl: (id: string, format: "md" | "html") => withApiToken(`/api/notes/${encodeURIComponent(id)}/export?format=${format}`),
  pinNote: (id: string, pinned: boolean) => call<NoteSummary>("POST", `/api/notes/${encodeURIComponent(id)}/pin`, { pinned }),
  noteOpened: (id: string) => call<NoteSummary>("POST", `/api/notes/${encodeURIComponent(id)}/opened`),
  /** What's pinned and what was opened last: the collection's notes and the files of folders on this computer. */
  pinnedNotes: () => call<NoteSummary[]>("GET", "/api/notes/pinned"),
  recentNotes: (limit = 10) => call<NoteSummary[]>("GET", `/api/notes/recent${qs({ limit })}`),
  notePreviews: (ids: string[]) => call<NotePreview[]>("GET", `/api/notes/previews?${new URLSearchParams(ids.map((id) => ["id", id]))}`),
  notesTutorial: () => call<{ added: boolean; reason?: "exists"; root: string | null; start: string | null; notes: number; items: number }>("POST", "/api/notes/tutorial", {}),
  deleteNote: (id: string) => call<{ ids: string[] }>("DELETE", `/api/notes/${encodeURIComponent(id)}`),
};
