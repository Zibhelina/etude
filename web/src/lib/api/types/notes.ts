import type { DatabaseDoc } from "../../../../../src/core/database.ts";
import type { NoteShare } from "../../share";

/** A canvas's drawing: Excalidraw's elements, with pictures named by their media file. */
export interface CanvasScene {
  type: "excalidraw";
  version: 2;
  elements: Record<string, unknown>[];
  appState: { viewBackgroundColor?: string; gridSize?: number | null; gridModeEnabled?: boolean };
  files: Record<string, { mimeType: string; media: string; created?: number }>;
}

export interface NoteSummary {
  /** A page you write in, a canvas you draw on, or a folder of pages. */
  id: string;
  /** A folder only holds pages; it has no body of its own. */
  kind?: "page" | "folder" | "canvas" | "pdf" | "file" | "web" | "kanban" | "database";
  parentId: string | null;
  title: string;
  icon: string | null;
  look: NoteLook;
  position: number;
  archived: boolean;
  created: string;
  updated: string;
  children: number;
  empty?: boolean;
  /** When it was pinned to the start page (null: not pinned). */
  pinned?: string | null;
  /** When the app last opened it (null: never). */
  opened?: string | null;
  /** Set for every note inside a shared folder or page. */
  share?: NoteShare;
  /** Set when it's a file or folder on this computer, in a folder open in the Notebook (its id starts "fs:"). */
  local?: LocalInfo;
}

/** Where a note that is a file on disk lives. Same shape as src/core/folders.ts. */
export interface LocalInfo {
  folder: string;
  /** Its path inside the open folder, with forward slashes ("" for the folder itself). */
  path: string;
  /** Its name on disk (a Markdown file's title leaves the extension out). */
  name: string;
  type: "dir" | "markdown" | "etude" | "web" | "text" | "pdf" | "image" | "audio" | "video" | "other";
  size: number;
  /** On the open folder's own row. */
  root?: { path: string; missing: boolean; /** Names that start with a dot show. */ hidden?: boolean };
  /** Text that can only be read here: too big to edit, or not UTF-8. */
  locked?: "large" | "encoding";
  /** A .etude file that couldn't be read as a page (why); it opens as its text. */
  broken?: string;
  /** A .etude file's own title, when the user gave it one (its name on disk is apart). Only on a note that was read whole. */
  pageTitle?: string;
  /** Sync carries it to the other devices: "root" on the folder that was marked, "inside" on what's in it. */
  synced?: "root" | "inside";
  /** On a folder: what's in it was put in an order by hand (it lists by name otherwise). */
  arranged?: true;
}

/** A folder Sync carries to the other devices, file by file. */
export interface SyncedFolder { syncId: string; name: string; home: string; created: string; files: number; bytes: number }

/** A synced folder that has a place on this computer. */
export interface FolderLink extends SyncedFolder { id: string; path: string; isHome: boolean; missing: boolean; paused: string | null }

/** A folder on this computer that the Notebook shows. */
export interface LocalFolder { id: string; name: string; path: string; trash: string; hidden: boolean; created: string; missing: boolean; elsewhere: boolean }

export interface FolderStamps { roots: string; dirs: Record<string, string>; /** Changes when a folder's own order does. */ order?: string; /** The synced folders here, as ids. */ synced?: string; /** Removals Sync is holding back, with why. */ held?: { syncId: string; name: string; why: string }[] }

/** What a start-page card shows: a page's first blocks or a file's first lines (canvases and PDFs draw themselves). */
export interface NotePreview { id: string; kind: NonNullable<NoteSummary["kind"]>; blocks: NoteDoc[]; head: string | null }

export interface NoteLook {
  cover?: { kind: "preset"; id: string } | { kind: "image"; media: string; y: number };
  width?: "normal" | "wide" | "full";
  font?: "sans" | "serif" | "mono";
  size?: "small" | "normal" | "large";
  /** Show the icon in the sidebar list (off by default, like Obsidian). */
  showIcon?: boolean;
}

export interface NoteDoc { type: string; attrs?: Record<string, unknown>; content?: NoteDoc[]; text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[] }

/** Notes as a graph: pages (and ghosts for links to pages that don't exist yet) and the lines between them. */
export interface NoteGraph {
  nodes: { id: string; kind: "page" | "folder" | "canvas" | "pdf" | "file" | "web" | "kanban" | "database" | "ghost"; title: string; icon: string | null; parentId: string | null; links: number; created: string | null; tags: string[] }[];
  links: { from: string; to: string; kind: "link" | "parent" }[];
}

export interface Note extends NoteSummary { /** A file on this computer: where its bytes are served from. */ src?: string | null; doc: NoteDoc; text: string; scene: CanvasScene | null; /** A PDF note's file in the media (files/<sha>.pdf). */ file: string | null; content: string | null; /** A kanban board's columns and cards. */ database?: DatabaseDoc; board?: KanbanBoard | null }

export type KanbanColor = "grey" | "red" | "orange" | "gold" | "green" | "teal" | "blue" | "purple" | "pink";

export interface KanbanLabel { id: string; name: string; color: KanbanColor }

export interface KanbanColumn { id: string; name: string; color: KanbanColor; limit: number | null; done: boolean; cards: string[] }

export interface KanbanCard { id: string; title: string; labels: string[]; due: string | null; cover: KanbanColor | null; doc: NoteDoc; created: string; updated: string }

export interface KanbanBoard { type: "kanban"; version: 1; columns: KanbanColumn[]; cards: Record<string, KanbanCard>; labels: KanbanLabel[]; archived: string[] }
