import type fs from "node:fs";
import type { databaseTasks } from "./agenda.ts";
import { type MirrorDatabase, movedDatabaseReferences } from "./database-relations.ts";
import { checkDatabase, type DatabaseDoc, emptyDatabase } from "./database.ts";
import type { Db } from "./db.ts";
import { EtudeError } from "./errors.ts";
import { checkBoard, emptyBoard, type KanbanBoard } from "./kanban.ts";
import {
  type CanvasScene, checkDoc, checkScene, type DocNode, emptyScene, normalizeLook, type Note, type NoteLook, type NoteSummary,
} from "./notes.ts";

export const FS_PREFIX = "fs:";

export const isFsId = (id: unknown): id is string => typeof id === "string" && id.startsWith(FS_PREFIX);

export const fsId = (folder: string, rel = ""): string => (rel ? `${FS_PREFIX}${folder}/${rel}` : `${FS_PREFIX}${folder}`);

export function parseFsId(id: string): { folder: string; rel: string } {
  const s = id.slice(FS_PREFIX.length);
  const i = s.indexOf("/");
  return i < 0 ? { folder: s, rel: "" } : { folder: s.slice(0, i), rel: s.slice(i + 1) };
}

/** A file or folder that went from one id to another. */
export type FileMove = readonly [from: string, to: string];

/** What to save on a note whose links, embeds or relations point at something that moved, or nothing. */
export function followMoves(n: Parameters<typeof movedDatabaseReferences>[0], moves: readonly FileMove[]) {
  let patch: ReturnType<typeof movedDatabaseReferences>;
  for (const [from, to] of moves) patch = movedDatabaseReferences(n, from, to) ?? patch;
  return patch;
}

/** A folder on this computer that the Notebook shows. */
export interface LocalFolder {
  id: string;
  /** What the Notebook calls it (the folder's own name unless changed). */
  name: string;
  path: string;
  /** Where removed files go, inside the folder (".trash" unless changed). */
  trash: string;
  /** Show names that start with a dot. */
  hidden: boolean;
  created: string;
  /** The path isn't a folder right now (a drive not plugged in, or it was moved). */
  missing: boolean;
  /** It was opened on another computer (a backup restored here): shown, never read. */
  elsewhere: boolean;
}

export type LocalType = "dir" | "markdown" | "etude" | "web" | "text" | "pdf" | "image" | "audio" | "video" | "other";

/**
 * One of Etude's own kinds as a file: its name is the title, and inside is JSON that says which kind it is and
 * holds its body (a page's document tree, a canvas's drawing, a board's columns and cards).
 */
export const PAGE_EXT = ".etude";

export const PAGE = /\.etude$/i;

/** The file's format number, so a later Etude can still read what this one wrote. */
const PAGE_FORMAT = 1;

/** Extensions a title leaves out, and a new name keeps. */
export const TITLED = /\.(md|markdown|etude)$/i;

export type NativeKind = "page" | "canvas" | "kanban" | "database";

export const NATIVE: NativeKind[] = ["page", "canvas", "kanban", "database"];

export interface PageFile {
  /** The title the user gave the page (its name on disk is apart; null when none was given). */
  title?: string | null;
  icon: string | null;
  look: NoteLook;
  doc: DocNode;
}

export interface NativeFile {
  kind: NativeKind;
  /** The title the user gave it. Its name on disk is apart, and the app only suggests that name as a title. */
  title?: string | null;
  icon: string | null;
  look: NoteLook;
  /** A page's. */
  doc?: DocNode;
  /** A canvas's. */
  scene?: CanvasScene;
  /** A kanban board's. */
  board?: KanbanBoard;
  database?: DatabaseDoc;
}

/** What goes in the file: readable, the kind said first, the same bytes for the same note. */
export function nativeToText(f: NativeFile): string {
  const body = f.kind === "database" ? { database: f.database ?? emptyDatabase() } : f.kind === "canvas" ? { scene: f.scene ?? emptyScene() } : f.kind === "kanban" ? { board: f.board ?? emptyBoard() } : { doc: f.doc ?? { type: "doc", content: [] } };
  return `${JSON.stringify({ etude: PAGE_FORMAT, kind: f.kind, ...(f.title ? { title: f.title } : {}), ...(f.icon ? { icon: f.icon } : {}), ...(Object.keys(f.look).length ? { look: f.look } : {}), ...body }, null, 1)}\n`;
}

/** Reads a .etude file. Throws when it isn't one this Etude can read. */
export function nativeFromText(text: string): NativeFile {
  let v: Record<string, unknown> | null;
  try {
    v = JSON.parse(text.trim() || `{"etude":${PAGE_FORMAT},"kind":"page","doc":{"type":"doc","content":[]}}`);
  } catch {
    throw new EtudeError("this isn't an Etude page: its file isn't JSON");
  }
  if (!v || typeof v !== "object" || typeof v.etude !== "number") throw new EtudeError("this isn't an Etude page: its file doesn't say so");
  if (v.etude > PAGE_FORMAT) throw new EtudeError("this page was written by a newer Etude: update Etude to open it");
  const kind: NativeKind = v.kind === undefined ? "page" : (v.kind as NativeKind);
  if (!NATIVE.includes(kind)) throw new EtudeError(`this Etude can't open a "${String(v.kind).slice(0, 20)}" kept as a file yet`);
  const head = { kind, title: cleanTitle(v.title), icon: typeof v.icon === "string" && v.icon ? v.icon : null, look: normalizeLook(v.look ?? {}) };
  if (kind === "canvas") return { ...head, scene: checkScene(v.scene ?? emptyScene()) };
  if (kind === "database") return { ...head, database: checkDatabase(v.database, checkDoc) };
  if (kind === "kanban") return { ...head, board: checkBoard(v.board ?? emptyBoard(), checkDoc) };
  return { ...head, doc: checkDoc(v.doc ?? { type: "doc", content: [] }) };
}

export const pageToText = (p: PageFile): string => nativeToText({ kind: "page", ...p });

/** Reads a page's file. Throws when it isn't a page this Etude can read. */
export function pageFromText(text: string): PageFile {
  const f = nativeFromText(text);
  if (f.kind !== "page") throw new EtudeError(`this is a ${f.kind === "kanban" ? "kanban board" : f.kind}, not a page`);
  return { title: f.title ?? null, icon: f.icon, look: f.look, doc: f.doc! };
}

/** A page's own title: one line, at most 500 characters, null when there's none. */
export function cleanTitle(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\r\n]+/g, " ").trim().slice(0, 500);
  return t || null;
}

/** Where a note that is a file on disk lives. */
export interface LocalInfo {
  folder: string;
  /** Its path inside the folder, with forward slashes ("" for the folder itself). */
  path: string;
  /** Its name on disk (a Markdown file's title leaves the extension out). */
  name: string;
  type: LocalType;
  size: number;
  /** On the folder's own row: where it is on disk, and whether it's there. */
  root?: { path: string; missing: boolean; hidden: boolean };
  /** Text that can only be read here: too big to edit, or not UTF-8. */
  locked?: "large" | "encoding";
  /** A .etude file that couldn't be read as a page (why); it opens as its text. */
  broken?: string;
  /** A .etude file's own title, when the user gave it one (read with the file, not in the tree's rows). */
  pageTitle?: string;
  /** Sync carries it to the other devices: "root" on the folder that was marked, "inside" on what's in it. */
  synced?: "root" | "inside";
  /** On a folder: what's in it was put in an order by hand (it lists by name otherwise). */
  arranged?: true;
}

export interface LocalSummary extends NoteSummary {
  local: LocalInfo;
}

export interface LocalNote extends Note {
  local: LocalInfo;
  /** Where the file's bytes are served from (null for a folder). */
  src: string | null;
}

export interface FoldersCtx {
  all: LocalFolder[];
  byId: Map<string, LocalFolder>;
  realRoots: Map<string, string>;
  arranged?: Set<string>;
  dirStats?: Map<string, fs.Stats | null>;
  resolved?: Map<string, string>;
}

/** Full paths a batch of moves has emptied and filled so far. */
export interface MovePlan { gone: Set<string>; taken: Set<string> }

/** What the folder modules need from `Folders`. Paths only come from here: `at` checks an id, `listedPath` places a listed name, `linkedFile` checks a link, `childPath` names something inside a folder `at` returned. */
export interface FoldersHost {
  readonly db: Db;
  readonly agendaFiles: Map<string, { at: number; files: Map<string, { mtime: number; items: ReturnType<typeof databaseTasks> }> }>;
  readonly agendaGen: Map<string, number>;
  readonly pendingAgendaRefresh: Set<string>;
  at(id: string, inner?: boolean, ctx?: FoldersCtx): { folder: LocalFolder; rel: string; full: string };
  listedPath(folder: LocalFolder, rel: string): string;
  linkedFile(folder: LocalFolder): (rel: string) => boolean;
  childPath(dir: string, name: string): string;
  schema(): void;
  makeCtx(): FoldersCtx;
  list(): LocalFolder[];
  files(folder: LocalFolder): Promise<string[]>;
  row(folder: LocalFolder, rel: string, st: fs.Stats, position: number, childCount?: number): LocalSummary;
  withMarks<T extends LocalSummary>(rows: T[], ctx?: FoldersCtx): T[];
  orderOf(dirId: string): string[] | null;
  dropNames(folderId: string): void;
  summary(id: string): LocalSummary;
  get(id: string): LocalNote;
  edit(id: string, patch: { name?: string }): LocalFolder;
  arrange(dirId: string, names: string[], index: number): void;
  writePage(id: string, patch: NonNullable<ReturnType<typeof followMoves>>, opts: { base?: string; relocating?: boolean }): LocalNote;
  place(items: { id: string; parentId: string; index?: number }[]): { from: string; id: string }[];
  relocate(id: string, toDirId: string, name: string, opts?: { dryRun?: boolean; moves?: FileMove[] }): LocalNote;
  beforeMove(from: string, toDir: string): void;
  afterMove(from: string, to: string | null): void;
  databaseMoved(moves: readonly FileMove[]): void;
  /** Set by the collection, after `Folders` is made. */
  mirror(): MirrorDatabase | undefined;
}
