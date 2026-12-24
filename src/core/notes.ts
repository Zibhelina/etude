// Notes (beta): pages you write in, in a tree of their own beside the decks.
// A page's body is a document tree (ProseMirror JSON, what the editor works in), never raw HTML, so it can be
// rendered safely, searched and later merged across devices. `text` is the plain text, for search and previews.
// Sync carries notes between one account's devices (sync/log.ts TABLES); shared spaces carry their own.
import { createHash, randomUUID } from "node:crypto";
import { isTextFile } from "./text-files.ts";
export { isTextFile, TEXT_FILE_EXTENSIONS } from "./text-files.ts";
import type { Db, Row } from "./db.ts";
import type { SqlValue } from "./sql-types.ts";
import { planMedia } from "./engine-media.ts";
import { ensureNotesSchema } from "./notes-schema.ts";
export { NOTES_SCHEMA } from "./notes-schema.ts";
import { EtudeError, deckIcon, isValidEmojiIcon } from "./errors.ts";
import { markdownToDoc, resolveLinks, frontMatter } from "./notes-md.ts";
import { BANNER_PRESETS } from "./banner.ts";
import { dropEmptyText } from "./doc-clean.ts";
import { findByPath } from "./notes-edit.ts";
import { boardDocs, boardText, checkBoard, emptyBoard, type KanbanBoard, type KanbanTemplate } from "./kanban.ts";
import type { DocNode } from "./notes-md.ts";
import { databaseDocs, databaseText, checkDatabase, emptyDatabase, rowTitle, type DatabaseDoc, type DatabaseStarter } from "./database.ts";
import { prepareDatabase, projectRelations, type MirrorDatabase } from "./database-relations.ts";
export type { DocNode };

/** A page you write in, or a folder that only holds pages (it has no body of its own). */
export type NoteKind = "page" | "folder" | "canvas" | "pdf" | "file" | "web" | "kanban" | "database";

export interface NoteSummary {
  id: string;
  kind: NoteKind;
  parentId: string | null;
  title: string;
  icon: string | null;
  /** How the page looks: cover, width, font and text size. */
  look: NoteLook;
  position: number;
  archived: boolean;
  created: string;
  updated: string;
  /** How many pages sit right under it (archived ones left out). */
  children: number;
  /** Nothing written in it yet (only an empty page can become a folder). */
  empty?: boolean;
  /** When it was pinned to the start page (null when it isn't); pinned pages show in pin order. */
  pinned: string | null;
  /** When the app last opened it (null if never); the start page's Jump back in. Folders don't count. */
  opened: string | null;
  /** Set on every note inside a shared space (docs/sharing.md): which, your role there, whether this note is its root. */
  share?: NoteShare;
}
/** A shared note: `readonly` when you can only view it, or your access was removed. */
export interface NoteShare {
  space: string;
  role: "owner" | "edit" | "view";
  root: boolean;
  readonly: boolean;
  /** Your access was removed: this is a read-only copy, no longer syncing. */
  removed?: boolean;
  /** Who changed it last and when: a member's email and name, or `you` for this account's own change. */
  lastEdit?: { email: string | null; name: string | null; at: string; you?: boolean } | null;
}
/** What a write does to the notes it names, for the share guard. */
export type WriteOp = "write" | "archive" | "delete";
export interface Note extends NoteSummary {
  doc: DocNode;
  text: string;
  /** A canvas's drawing (null on a page). */
  scene: CanvasScene | null;
  /** A PDF note's file in the collection's media (files/<sha256>.pdf); null on everything else. */
  file: string | null;
  /** A file's text, exactly as written, or a web file's HTML (null on everything else). */
  content: string | null;
  /** A kanban board's columns and cards (null on everything else). */
  board: KanbanBoard | null;
  database: DatabaseDoc | null;
}

/**
 * A canvas's drawing, in Excalidraw's own element format so nothing is lost going in and out of it.
 * Pictures aren't kept inline: each file points at the collection's media (files/<sha>.<ext>).
 */
export interface CanvasScene {
  type: "excalidraw";
  version: 2;
  elements: Record<string, unknown>[];
  appState: { viewBackgroundColor?: string; gridSize?: number | null; gridModeEnabled?: boolean };
  files: Record<string, { mimeType: string; media: string; created?: number }>;
}
export const emptyScene = (): CanvasScene => ({ type: "excalidraw", version: 2, elements: [], appState: {}, files: {} });

const MEDIA_FILE = /^files\/[0-9a-f]{64}\.(?:png|jpg|gif|webp|avif|bmp|svg)$/;

/** Checks a canvas's drawing from outside (API, CLI). Pictures must already be in the media. */
export function checkScene(v: unknown): CanvasScene {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new EtudeError("a canvas's scene must be an object: { elements: [...], appState, files }");
  const o = v as Record<string, unknown>;
  const json = JSON.stringify(o);
  if (Buffer.byteLength(json) > MAX_DOC_BYTES) throw new EtudeError("that canvas is too big (5 MB at most; pictures go in the media, not inline)", 413);
  if (!Array.isArray(o.elements) || o.elements.some((e) => !e || typeof e !== "object" || typeof e.type !== "string" || typeof e.id !== "string")) throw new EtudeError("a canvas's elements must be a list of Excalidraw elements");
  const files: CanvasScene["files"] = Object.create(null);
  if (o.files != null) {
    if (typeof o.files !== "object" || Array.isArray(o.files)) throw new EtudeError("a canvas's files must be an object");
    for (const [id, f] of Object.entries(o.files as Record<string, { media?: unknown; mimeType?: unknown; created?: number }>)) {
      const media = String(f?.media ?? "").replace(/^\/?media\//, "");
      if (!MEDIA_FILE.test(media)) throw new EtudeError(`canvas file ${id.slice(0, 40)}: a picture is a file in the collection's media (files/<sha256>.<ext>), not inline data`);
      files[id] = { mimeType: String(f.mimeType ?? "image/png").slice(0, 60), media, ...(Number.isFinite(f.created) ? { created: f.created } : {}) };
    }
  }
  const a = (o.appState && typeof o.appState === "object" ? o.appState : {}) as Record<string, unknown>;
  const appState: CanvasScene["appState"] = {};
  if (typeof a.viewBackgroundColor === "string" && a.viewBackgroundColor.length <= 40) appState.viewBackgroundColor = a.viewBackgroundColor;
  if (typeof a.gridSize === "number" && a.gridSize > 0 && a.gridSize < 1000) appState.gridSize = a.gridSize;
  if (typeof a.gridModeEnabled === "boolean") appState.gridModeEnabled = a.gridModeEnabled;
  const elements = (o.elements as Record<string, unknown>[]).filter((e) => !e.isDeleted);
  for (const { type, fileId } of elements) {
    if (type !== "image" || fileId == null || fileId === "") continue;
    if (typeof fileId !== "string") throw new EtudeError("canvas image fileId must be text");
    if (!Object.hasOwn(files, fileId)) throw new EtudeError(`canvas image references missing file "${fileId.slice(0, 40)}"`);
  }
  return { type: "excalidraw", version: 2, elements: JSON.parse(JSON.stringify(elements)), appState, files: { ...files } };
}

/** A canvas's words (its text elements), for search and previews. */
export function sceneText(s: CanvasScene): string {
  return s.elements
    .filter((e) => e.type === "text" && typeof e.text === "string" && !e.containerId)
    .concat(s.elements.filter((e) => e.type === "text" && typeof e.text === "string" && e.containerId))
    .map((e) => String(e.text).trim())
    .filter(Boolean)
    .join("\n");
}

/** A canvas as a standalone .excalidraw file (pictures inline as data: URLs, so it opens on excalidraw.com). */
export function sceneToExcalidraw(s: CanvasScene, read: (media: string) => Uint8Array | null): Record<string, unknown> {
  const files: Record<string, unknown> = {};
  for (const [id, f] of Object.entries(s.files)) {
    const data = read(f.media);
    if (data) files[id] = { id, mimeType: f.mimeType, dataURL: `data:${f.mimeType};base64,${Buffer.from(data).toString("base64")}`, created: f.created ?? Date.now() };
  }
  return { type: "excalidraw", version: 2, source: "https://etude.study", elements: s.elements, appState: s.appState, files };
}

/**
 * A .excalidraw file (what excalidraw.com and Obsidian's Excalidraw plugin save) as a canvas. Inline pictures
 * (data: URLs) go into the media through `store`; pictures it can't read are left out.
 */
export function sceneFromExcalidraw(raw: unknown, store: (name: string, data: Uint8Array) => { file: string }): CanvasScene {
  const o = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown>;
  if (!o || typeof o !== "object" || !Array.isArray(o.elements)) throw new EtudeError("that isn't an Excalidraw drawing (no elements)");
  if (o.files != null && (typeof o.files !== "object" || Array.isArray(o.files))) throw new EtudeError("a canvas's files must be an object");
  const files: Record<string, unknown> = Object.create(null);
  const pictures = new Map<string, { name: string; data: Uint8Array }>();
  for (const [id, f] of Object.entries((o.files ?? {}) as Record<string, { media?: unknown; dataURL?: unknown; created?: unknown }>)) {
    if (typeof f?.media === "string") files[id] = f;
    const m = /^data:([\w/+.-]+);base64,(.*)$/s.exec(String(f?.dataURL ?? ""));
    if (!m) continue;
    const ext = ({ "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg", "image/avif": "avif", "image/bmp": "bmp" } as Record<string, string>)[m[1]];
    if (!ext) continue;
    const name = `${id.slice(0, 24)}.${ext}`;
    const data = Buffer.from(m[2], "base64");
    const { file } = planMedia(name, data);
    pictures.set(file, { name, data });
    files[id] = { mimeType: m[1], media: file, created: f.created };
  }
  const scene = checkScene({ elements: o.elements, appState: o.appState ?? {}, files });
  for (const [file, { name, data }] of pictures) {
    if (store(name, data).file !== file) throw new EtudeError("canvas picture did not match the planned media file");
  }
  return scene;
}

/** A page's look. Every field is optional; a missing one is the default (no cover, normal width, the app font, normal size). */
export interface NoteLook {
  cover?: { kind: "preset"; id: string } | { kind: "image"; media: string; y: number };
  width?: "normal" | "wide" | "full";
  font?: "sans" | "serif" | "mono";
  size?: "small" | "normal" | "large";
  /** Show the page's icon in the sidebar list. Off by default, so the list reads like Obsidian's: names only. */
  showIcon?: boolean;
}
const WIDTHS = ["normal", "wide", "full"];
const FONTS = ["sans", "serif", "mono"];
const SIZES = ["small", "normal", "large"];
const COVER_IMAGE = /^files\/[0-9a-f]{64}\.(?:png|jpg|gif|webp|avif|bmp)$/;

/** Checks a page's look from outside. Unknown keys are an error, so a typo doesn't silently do nothing. */
export function normalizeLook(v: unknown): NoteLook {
  if (v == null || v === "") return {};
  if (typeof v !== "object" || Array.isArray(v)) throw new EtudeError("a note's look must be an object like { width: \"wide\", font: \"serif\" }");
  const o = v as Record<string, unknown>;
  const out: NoteLook = {};
  for (const k of Object.keys(o)) if (!["cover", "width", "font", "size", "showIcon"].includes(k)) throw new EtudeError(`a note's look has no "${k.slice(0, 20)}" (it has cover, width, font, size, showIcon)`);
  const pick = (k: "width" | "font" | "size", allowed: string[]) => {
    const x = o[k];
    if (x == null || x === "" || x === "default") return;
    if (typeof x !== "string" || !allowed.includes(x)) throw new EtudeError(`look.${k} is one of ${allowed.join(", ")}`);
    if (!(k === "width" && x === "normal") && !(k === "size" && x === "normal") && !(k === "font" && x === "sans")) (out as Record<string, unknown>)[k] = x;
  };
  pick("width", WIDTHS);
  pick("font", FONTS);
  pick("size", SIZES);
  const si = o.showIcon;
  if (si != null && si !== "") {
    if (si === true || si === "show" || si === "true") out.showIcon = true;
    else if (!(si === false || si === "hide" || si === "false")) throw new EtudeError("look.showIcon is true or false (show or hide)");
  }
  const c = o.cover;
  if (c != null && c !== "" && c !== "none") {
    if (typeof c === "string") {
      if (c.startsWith("image:")) {
        const m = /^image:(?:media:)?(.+?)(?::(-?\d+(?:\.\d+)?))?$/.exec(c);
        if (!m) throw new EtudeError("a cover image is a picture in the collection's media, files/<sha256>.<ext>");
        out.cover = normalizeLook({ cover: { kind: "image", media: m[1], y: m[2] === undefined ? 50 : Number(m[2]) } }).cover;
      } else out.cover = normalizeLook({ cover: { kind: "preset", id: c.replace(/^preset:/, "") } }).cover;
    } else if (typeof c === "object" && !Array.isArray(c)) {
      const x = c as Record<string, unknown>;
      if (x.kind === "preset") {
        const id = String(x.id ?? "").trim().toLowerCase();
        if (!BANNER_PRESETS.some((p) => p.id === id)) throw new EtudeError(`no cover "${id.slice(0, 30)}" (covers: ${BANNER_PRESETS.map((p) => p.id).join(", ")})`);
        out.cover = { kind: "preset", id };
      } else if (x.kind === "image") {
        const media = String(x.media ?? "").trim().replace(/^media:/, "");
        if (!COVER_IMAGE.test(media)) throw new EtudeError("a cover image is a picture in the collection's media, files/<sha256>.<ext>");
        const y = x.y == null ? 50 : Number(x.y);
        if (!Number.isFinite(y) || y < 0 || y > 100) throw new EtudeError("a cover image's y is 0 (top) to 100 (bottom)");
        out.cover = { kind: "image", media, y: Math.round(y * 10) / 10 };
      } else throw new EtudeError("a cover is { kind: \"preset\", id } or { kind: \"image\", media, y }");
    } else throw new EtudeError("a cover is { kind: \"preset\", id } or { kind: \"image\", media, y }");
  }
  return out;
}
const lookOf = (s: unknown): NoteLook => {
  try {
    return typeof s === "string" && s ? normalizeLook(JSON.parse(s)) : {};
  } catch {
    return {};
  }
};

const MAX_DOC_BYTES = 5 * 1024 * 1024;
const MAX_TITLE = 300;

/** What a new web file starts as: a small thing that shows how one works (the app's colours, a script). */
export const WEB_STARTER = `<div class="box">
  <p>Clicks: <b id="n">0</b></p>
  <button id="b">Click me</button>
</div>

<style>
  .box { padding: 18px; text-align: center; font-family: var(--font-sans); }
  button { padding: 8px 16px; border-radius: 8px; border: 1px solid var(--border); background: var(--card); color: var(--foreground); cursor: pointer; }
</style>

<script>
  let clicks = 0;
  document.getElementById("b").onclick = () => {
    document.getElementById("n").textContent = ++clicks;
  };
</script>
`;
const BLOCKS = new Set(["image", "mathBlock", "detailsSummary", "tableCell", "tableHeader", "paragraph", "heading", "blockquote", "codeBlock", "bulletList", "orderedList", "listItem", "taskList", "taskItem", "horizontalRule"]);

/** The plain text of a document: blocks on their own lines. */
export function docText(doc: DocNode): string {
  const out: string[] = [];
  const walk = (n: DocNode, line: string[]): void => {
    if (n.type === "text") return void line.push(n.text ?? "");
    if (n.type === "hardBreak") return void line.push("\n");
    if (n.type === "noteLink") return void line.push(String(n.attrs?.label || n.attrs?.title || ""));
    if (n.type === "mathInline") return void line.push(String(n.attrs?.latex ?? ""));
    if (n.type === "mathBlock") return void out.push(String(n.attrs?.latex ?? ""));
    if (n.type === "canvasEmbed" || n.type === "portal" || n.type === "kanbanEmbed" || n.type === "databaseEmbed") return void (n.attrs?.title && out.push(String(n.attrs.title)));
    const kids = n.content ?? [];
    if (BLOCKS.has(n.type) && kids.every((k) => k.type === "text" || k.type === "hardBreak" || !BLOCKS.has(k.type))) {
      const l: string[] = [];
      for (const k of kids) walk(k, l);
      const s = l.join("");
      if (s.trim()) out.push(s);
      return;
    }
    for (const k of kids) walk(k, line);
  };
  walk(doc, []);
  return out.join("\n");
}

/** Checks the shape of a document from outside (API, CLI): a tree of typed nodes, not too big. */
export function checkDoc(doc: unknown): DocNode {
  if (!doc || typeof doc !== "object" || (doc as DocNode).type !== "doc") throw new EtudeError("a note's doc must be a document: { type: \"doc\", content: [...] }");
  const json = JSON.stringify(doc);
  if (Buffer.byteLength(json) > MAX_DOC_BYTES) throw new EtudeError("that note is too big (5 MB at most)", 413);
  const bad = (n: unknown, depth: number): boolean => {
    if (depth > 200 || !n || typeof n !== "object") return true;
    const x = n as DocNode;
    if (typeof x.type !== "string" || !/^[A-Za-z][\w-]{0,40}$/.test(x.type)) return true;
    if (x.text !== undefined && typeof x.text !== "string") return true;
    if (x.content !== undefined && (!Array.isArray(x.content) || x.content.some((k) => bad(k, depth + 1)))) return true;
    return false;
  };
  if (bad(doc, 0)) throw new EtudeError("that note's doc isn't a valid document tree");
  // An empty text node would make the editor drop the whole page.
  return dropEmptyText(JSON.parse(json) as DocNode);
}

/** Plain text (one paragraph per line, `# ` headings, `- ` bullets, `[ ]` tasks) as a document. For the CLI and quick notes. */
export function docFromText(text: string): DocNode {
  const content: DocNode[] = [];
  const para = (s: string): DocNode => ({ type: "paragraph", content: s ? [{ type: "text", text: s }] : [] });
  let list: DocNode | null = null;
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const h = /^(#{1,3})\s+(.*)$/.exec(raw);
    const task = /^\s*[-*]\s+\[( |\/|x|X)\](?:\s+(.*)|$)/.exec(raw);
    const bullet = !task && /^\s*[-*]\s+(.*)$/.exec(raw);
    if (task) {
      if (list?.type !== "taskList") content.push((list = { type: "taskList", content: [] }));
      const checked = task[1] === "x" || task[1] === "X";
      const partial = task[1] === "/";
      list.content!.push({ type: "taskItem", attrs: partial ? { checked: false, partial: true } : { checked }, content: [para(task[2] ?? "")] });
      continue;
    }
    if (bullet) {
      if (list?.type !== "bulletList") content.push((list = { type: "bulletList", content: [] }));
      list.content!.push({ type: "listItem", content: [para(bullet[1])] });
      continue;
    }
    list = null;
    if (h) content.push({ type: "heading", attrs: { level: h[1].length }, content: h[2] ? [{ type: "text", text: h[2] }] : [] });
    else if (raw.trim() || content.length) content.push(para(raw));
  }
  while (content.length && content[content.length - 1].type === "paragraph" && !content[content.length - 1].content?.length) content.pop();
  return { type: "doc", content };
}

const now = () => new Date().toISOString();

// A note's updated stamp also serves as the optimistic concurrency token.
function nextRevision(previous: string): string {
  const last = Date.parse(previous);
  const time = Date.now();
  return new Date(last >= time ? last + 1 : time).toISOString();
}

// Bulk writes advance the same ISO token in SQLite without loading each previous body.
const BUMP_REVISION = "strftime('%Y-%m-%dT%H:%M:%fZ', notes.updated, '+0.001 seconds')";
const CONTENT_CHANGED = ["kind", "title", "icon", "look", "doc", "scene", "file", "text", "archived"]
  .map((key) => `notes.${key} IS NOT excluded.${key}`).join(" OR ");

function emptyPage(doc: DocNode): boolean {
  return (doc.content ?? []).every((b) => b.type === "paragraph" &&
    (b.content ?? []).every((n) => n.type === "hardBreak" || (n.type === "text" && !n.text?.trim())));
}

/** A block cut down for a preview: long text shortened, long lists, tables and nested content capped. */
function trimBlock(n: DocNode, depth: number): DocNode {
  const out: DocNode = { type: n.type };
  if (n.attrs) {
    const a: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(n.attrs)) a[k] = typeof v === "string" && v.length > 2000 ? v.slice(0, 2000) : v;
    out.attrs = a;
  }
  if (n.marks) out.marks = n.marks;
  if (typeof n.text === "string") out.text = n.text.length > 600 ? n.text.slice(0, 600) : n.text;
  if (n.content && depth < 8) out.content = n.content.slice(0, n.type === "codeBlock" ? 1 : 12).map((k) => trimBlock(k, depth + 1));
  return out;
}

function checkKind(k: unknown): NoteKind {
  if (k === undefined || k === null || k === "page") return "page";
  if (k === "folder") return "folder";
  if (k === "canvas") return "canvas";
  if (k === "pdf") return "pdf";
  if (k === "file") return "file";
  if (k === "web") return "web";
  if (k === "kanban") return "kanban";
  if (k === "database") return "database";
  throw new EtudeError('a note is a "page", a "folder", a "canvas", a "pdf", a "file", a "web", a "kanban" or a "database"');
}
function checkKindChange(from: NoteKind, to: NoteKind, empty: boolean) {
  if (from === to) return;
  if ((from === "database") !== (to === "database")) throw new EtudeError("a database stays a database");
  if ((from === "canvas") !== (to === "canvas")) throw new EtudeError("a canvas stays a canvas");
  if ((from === "pdf") !== (to === "pdf")) throw new EtudeError("a PDF note stays a PDF");
  if ((from === "file") !== (to === "file")) throw new EtudeError("a file stays a file");
  if ((from === "web") !== (to === "web")) throw new EtudeError("a web file stays a web file");
  if ((from === "kanban") !== (to === "kanban")) throw new EtudeError("a kanban board stays a kanban board");
  if (to === "folder" && !empty) throw new EtudeError("only an empty page can become a folder");
}

const kindOf = (k: unknown): NoteKind => (k === "folder" ? "folder" : k === "canvas" ? "canvas" : k === "pdf" ? "pdf" : k === "file" ? "file" : k === "web" ? "web" : k === "kanban" ? "kanban" : k === "database" ? "database" : "page");
/** Notes whose body is text kept exactly as written: a file (code, LaTeX) and a web file (its HTML). */
const hasContent = (k: NoteKind) => k === "file" || k === "web";
const PDF_FILE = /^files\/[0-9a-f]{64}\.pdf$/;
/** A PDF note's file: a PDF already in the collection's media ("files/<sha>.pdf" or its "/media/…" URL). */
function checkPdfFile(f: unknown): string {
  const s = String(f ?? "").replace(/^\/?media\//, "");
  if (!PDF_FILE.test(s)) throw new EtudeError("a PDF note's file is a PDF in the collection's media (files/<sha256>.pdf): upload it first");
  return s;
}
/** A code or text file's contents: plain text, kept as it is (5 MB at most). */
function checkContent(v: unknown): string {
  if (typeof v !== "string") throw new EtudeError("a file's content is text");
  if (Buffer.byteLength(v) > MAX_DOC_BYTES) throw new EtudeError("that file is too big (5 MB at most)", 413);
  if (v.includes("\u0000")) throw new EtudeError("that looks like a binary file; files hold text (code, LaTeX, notes)");
  return v;
}
const SUMMARY_COLUMNS = "id, kind, parent_id, title, icon, look, position, archived, created, updated, pinned, opened, text";

const row = (r: Row): NoteSummary => ({
  id: r.id,
  kind: kindOf(r.kind),
  parentId: r.parent_id ?? null,
  title: r.title,
  icon: r.icon ?? null,
  look: lookOf(r.look),
  position: r.position,
  archived: !!r.archived,
  created: r.created,
  updated: r.updated,
  children: r.children ?? 0,
  pinned: r.pinned ?? null,
  opened: r.opened ?? null,
  ...(r.empty !== undefined ? { empty: !!r.empty } : typeof r.text === "string" ? { empty: !r.text.trim() } : {}),
});

export class Notes {
  private readonly db: Db;
  /** Runs before the user's own writes with the notes they touch; throws to refuse (sharing installs it: view-only spaces). */
  writeGuard: ((ids: string[], op: WriteOp) => void) | null = null;
  /** Runs before `move(id, parentId)` with the moved subtree and target parent; throws to refuse (sharing prevents nesting spaces). */
  moveGuard: ((id: string, parentId: string | null, subtree: string[]) => void) | null = null;
  /** Which notes sit in a shared space (all of them with null). */
  shareOf: ((ids: string[] | null) => Map<string, NoteShare>) | null = null;
  mirrorDatabase?: MirrorDatabase;
  private cachedTreeStamp: { dbStamp: string; stamp: string } | null = null;
  constructor(db: Db) {
    this.db = db;
    ensureNotesSchema(db);
  }

  private treeIndexed = false;
  /** Indexes the tree's columns apart from the bodies the first time the tree is read. A row stores its whole document ahead of most of them. */
  private indexTree() {
    if (this.treeIndexed) return;
    this.db.sql.exec(`CREATE INDEX IF NOT EXISTS notes_tree ON notes(id, parent_id, kind, title, icon, look, position, archived, created, updated, pinned, opened);
      CREATE INDEX IF NOT EXISTS notes_blank ON notes(id) WHERE trim(text) = ''`);
    this.treeIndexed = true;
  }

  /**
   * A fingerprint of the tree as the sidebar draws it (which notes, where, their titles, icons and pins), so an open
   * window can notice a note made, moved, renamed or deleted somewhere else (the CLI, an agent) without refetching the
   * list. Edits to a page's body don't change it.
   */
  treeStamp(): string {
    this.indexTree();
    const dbStamp = this.db.changeStamp();
    if (this.cachedTreeStamp && this.cachedTreeStamp.dbStamp === dbStamp) return this.cachedTreeStamp.stamp;
    const r = this.db.get(
      `SELECT COUNT(*) AS n, COALESCE(group_concat(id || '|' || IFNULL(parent_id,'') || '|' || title || '|' || IFNULL(icon,'') || '|' || kind || '|' || position || '|' || archived || '|' || IFNULL(pinned,'') || '|' || IFNULL(look,''), '\n'), '') AS t
         FROM (SELECT id, parent_id, title, icon, kind, position, archived, pinned, look FROM notes ORDER BY id)`,
    );
    const stamp = `${r?.n ?? 0}:${createHash("sha1").update(String(r?.t ?? "")).digest("hex").slice(0, 16)}`;
    this.cachedTreeStamp = { dbStamp, stamp };
    return stamp;
  }

  /** Every page, in tree order (parents before children, siblings by position). */
  list(opts: { archived?: boolean; kind?: "database" } = {}): NoteSummary[] {
    this.indexTree();
    // The bare + keeps the full scans on notes_tree: by any other index, each row would be read past its body.
    const rows = this.db.all(
      `WITH kids AS MATERIALIZED (SELECT parent_id, COUNT(*) AS n FROM notes WHERE +archived = 0 AND +parent_id IS NOT NULL GROUP BY +parent_id),
            blank AS MATERIALIZED (SELECT id FROM notes WHERE trim(text) = '')
       SELECT n.id, n.kind, n.parent_id, n.title, n.icon, n.look, n.position, n.archived, n.created, n.updated, n.pinned, n.opened,
              COALESCE((SELECT k.n FROM kids k WHERE k.parent_id = n.id), 0) AS children, n.id IN blank AS empty,
              CASE WHEN n.kind = 'page' AND n.id IN blank THEN (SELECT doc FROM notes b WHERE b.id = n.id) END AS blank_doc
         FROM notes n WHERE ${opts.kind ? "n.archived = ? AND n.kind = 'database'" : "+n.archived = ?"} ORDER BY n.position, n.created`,
      opts.archived ? 1 : 0,
    ).map((r) => r.blank_doc ? { ...row(r), empty: emptyPage(JSON.parse(r.blank_doc)) } : row(r));
    this.annotate(rows, opts.kind ? undefined : null);
    if (opts.archived) return rows;
    const by = new Map<string | null, NoteSummary[]>();
    const ids = new Set(rows.map((r) => r.id));
    for (const r of rows) {
      const p = r.parentId && ids.has(r.parentId) ? r.parentId : null;
      if (!by.has(p)) by.set(p, []);
      by.get(p)!.push(r);
    }
    const out: NoteSummary[] = [];
    const seen = new Set<string>();
    const walk = (p: string | null) => {
      for (const r of by.get(p) ?? []) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        out.push(r);
        walk(r.id);
      }
    };
    walk(null);
    for (const r of rows) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push(r);
      walk(r.id);
    }
    return out;
  }

  /** Every kanban board or database that's neither archived nor under an archived note, with its board as stored (unchecked). */
  liveBoards(): { id: string; title: string; scene: string | null }[] {
    return this.db.all<{ id: string; title: string; scene: string | null }>(
      `WITH RECURSIVE gone(id) AS (SELECT id FROM notes WHERE archived = 1 UNION SELECT n.id FROM notes n JOIN gone g ON n.parent_id = g.id)
       SELECT id, title, scene FROM notes WHERE kind IN ('kanban', 'database') AND id NOT IN (SELECT id FROM gone)`,
    );
  }

  get(id: string): Note {
    const r = this.db.get(
      "SELECT n.*, (SELECT COUNT(*) FROM notes c WHERE c.parent_id = n.id AND c.archived = 0) AS children FROM notes n WHERE n.id = ?",
      id,
    );
    if (!r) throw new EtudeError(`no note "${id}"`, 404);
    const doc = JSON.parse(r.doc);
    const summary = row(r);
    if (summary.kind === "page" && summary.empty) summary.empty = emptyPage(doc);
    return { ...this.annotate([summary])[0], doc, text: r.text, scene: r.kind === "canvas" ? (r.scene ? JSON.parse(r.scene) : emptyScene()) : null, file: r.kind === "pdf" ? (r.file ?? null) : null, content: hasContent(kindOf(r.kind)) ? String(r.text ?? "") : null, board: r.kind === "kanban" ? (r.scene ? JSON.parse(r.scene) : emptyBoard()) : null, database: r.kind === "database" ? JSON.parse(r.scene) : null };
  }

  /** Lightweight timestamp lookup without loading or JSON-parsing the note body or canvas scene. */
  stamp(id: string): { updated: string } {
    const r = this.db.get<{ updated: string }>("SELECT updated FROM notes WHERE id = ?", id);
    if (!r) throw new EtudeError(`no note "${id}"`, 404);
    return { updated: String(r.updated) };
  }

  /** Pins a page (or canvas, PDF, file, folder) to the start page. Pinning it again keeps its place. */
  pin(id: string): NoteSummary {
    this.db.run("UPDATE notes SET pinned = ? WHERE id = ? AND pinned IS NULL", now(), id);
    return this.summary(id);
  }

  unpin(id: string): NoteSummary {
    this.db.run("UPDATE notes SET pinned = NULL WHERE id = ?", id);
    return this.summary(id);
  }

  /** The pinned pages in the order they were pinned. Archived ones are left out (their pin comes back with them). */
  pinnedList(): NoteSummary[] {
    return this.annotate(this.db.all(`SELECT ${SUMMARY_COLUMNS} FROM notes WHERE pinned IS NOT NULL AND archived = 0 ORDER BY pinned, created`).map(row));
  }

  /** Marks that the app opened it, for the start page's Jump back in. Folders don't count; nothing else changes (not even its updated time). */
  markOpened(id: string): NoteSummary {
    this.db.run("UPDATE notes SET opened = ? WHERE id = ? AND kind != 'folder'", now(), id);
    return this.summary(id);
  }

  /** What was opened last, newest first (folders and archived ones left out). */
  recent(limit = 10): NoteSummary[] {
    const n = Math.max(1, Math.min(200, Math.floor(Number(limit) || 10)));
    return this.annotate(this.db.all(`SELECT ${SUMMARY_COLUMNS} FROM notes WHERE opened IS NOT NULL AND archived = 0 AND kind != 'folder' ORDER BY opened DESC, id LIMIT ?`, n).map(row));
  }

  /**
   * What the start page's cards show of each note, cheap: a page's first few top-level blocks (big blocks trimmed),
   * a file's first lines. Canvases and PDFs have no head here; the card draws them from the note itself, lazily.
   */
  previews(ids: string[]): { id: string; kind: NoteKind; blocks: DocNode[]; head: string | null }[] {
    const out: { id: string; kind: NoteKind; blocks: DocNode[]; head: string | null }[] = [];
    for (const id of ids.slice(0, 40)) {
      const r = this.db.get("SELECT id, kind, doc, text FROM notes WHERE id = ?", id);
      if (!r) continue;
      const kind = kindOf(r.kind);
      if (hasContent(kind)) {
        out.push({ id, kind, blocks: [], head: String(r.text ?? "").split("\n").slice(0, 10).map((l: string) => l.slice(0, 160)).join("\n") });
        continue;
      }
      if (kind === "database") {
        const d = this.get(id).database!;
        out.push({ id, kind, blocks: [], head: d.rows.filter((r) => !r.archived).slice(0, 8).map((r) => rowTitle(d, r).slice(0, 160)).join("\n") });
        continue;
      }
      if (kind === "kanban") {
        const r2 = this.db.get("SELECT scene FROM notes WHERE id = ?", id);
        let head = "";
        try {
          const b = JSON.parse(r2?.scene ?? "null") as KanbanBoard | null;
          head = (b?.columns ?? []).slice(0, 8).map((c) => `${c.name} · ${c.cards.length}`).join("\n");
        } catch {
          head = "";
        }
        out.push({ id, kind, blocks: [], head });
        continue;
      }
      let blocks: DocNode[] = [];
      if (kind === "page") {
        try {
          blocks = ((JSON.parse(r.doc) as DocNode).content ?? []).slice(0, 6).map((b) => trimBlock(b, 0));
        } catch {
          blocks = [];
        }
      }
      out.push({ id, kind, blocks, head: null });
    }
    return out;
  }

  private summary(id: string): NoteSummary {
    const r = this.db.get(`SELECT ${SUMMARY_COLUMNS}, (SELECT COUNT(*) FROM notes c WHERE c.parent_id = n.id AND c.archived = 0) AS children FROM notes n WHERE n.id = ?`, id);
    if (!r) throw new EtudeError(`no note "${id}"`, 404);
    return this.annotate([row(r)])[0];
  }

  /** Adds `share` to the notes inside a shared space. `ids` null: look the whole tree up once (a list). */
  private annotate<T extends NoteSummary>(rows: T[], ids: string[] | null = rows.map((r) => r.id)): T[] {
    if (!this.shareOf || !rows.length) return rows;
    const m = this.shareOf(ids);
    if (m.size) for (const r of rows) {
      const s = m.get(r.id);
      if (s) r.share = s;
    }
    return rows;
  }
  private guard(ids: (string | null | undefined)[], op: WriteOp = "write") {
    const x = ids.filter((i): i is string => !!i);
    if (this.writeGuard && x.length) this.writeGuard(x, op);
  }

  /** Finds a page by id, or by exact title when exactly one page has it. */
  resolve(ref: string): Note {
    if (this.db.get("SELECT 1 FROM notes WHERE id = ?", ref)) return this.get(ref);
    const hits = this.db.all("SELECT id FROM notes WHERE title = ? AND archived = 0", ref);
    if (hits.length === 1) return this.get(hits[0].id);
    if (hits.length > 1) throw new EtudeError(`${hits.length} notes are called "${ref}": use the id or its path (Folder/Page)`, 409);
    // A path through the tree ("Journal/2026-11-08"), or the start of an id.
    const live = this.list();
    const byPath = findByPath(live, ref);
    if (byPath.length === 1) return this.get(byPath[0].id);
    if (byPath.length > 1) throw new EtudeError(`${byPath.length} notes have the path "${ref}": use the id`, 409);
    if (/^[0-9a-f-]{6,}$/i.test(ref)) {
      const pre = live.filter((n) => n.id.startsWith(ref.toLowerCase()));
      if (pre.length === 1) return this.get(pre[0].id);
    }
    throw new EtudeError(`no note "${ref}"`, 404);
  }

  private checkParent(id: string) {
    const parent = this.db.get("SELECT archived FROM notes WHERE id = ?", id);
    if (!parent) throw new EtudeError(`no note "${id}"`, 404);
    if (parent.archived) throw new EtudeError("restore the parent from the archive first", 409);
  }

  create(input: { title?: string; parentId?: string | null; doc?: unknown; icon?: string | null; look?: unknown; after?: string | null; kind?: NoteKind; scene?: unknown; file?: unknown; content?: unknown; board?: unknown; database?: unknown; template?: KanbanTemplate | DatabaseStarter | string[] } = {}, opts: { relocating?: boolean; id?: string } = {}): Note {
    return this.db.tx(() => {
      const parent = input.parentId || null;
      if (parent) this.checkParent(parent);
      this.guard([parent]);
      const kind = checkKind(input.kind);
      if (kind === "folder" && input.doc !== undefined) throw new EtudeError("a folder holds pages; it has no body of its own");
      if (kind === "canvas" && input.doc !== undefined) throw new EtudeError("a canvas has a scene, not a doc");
      if (kind !== "canvas" && input.scene !== undefined) throw new EtudeError("only a canvas has a scene (make it with kind \"canvas\")");
      if (kind === "pdf" && input.doc !== undefined) throw new EtudeError("a PDF note is its file; it has no body of its own");
      if (kind !== "pdf" && input.file !== undefined) throw new EtudeError('only a PDF note has a file (make it with kind "pdf")');
      const file = kind === "pdf" ? checkPdfFile(input.file) : null;
      if (kind === "file" && input.doc !== undefined) throw new EtudeError("a file has text content, not a doc");
      if (kind === "web" && input.doc !== undefined) throw new EtudeError("a web file is its HTML (content), not a doc");
      if (!hasContent(kind) && input.content !== undefined) throw new EtudeError('only a file or a web file has content (make it with kind "file" or "web")');
      const content = hasContent(kind) ? (input.content === undefined ? (kind === "web" ? WEB_STARTER : "") : checkContent(input.content)) : null;
      const scene = kind === "canvas" ? (input.scene === undefined ? emptyScene() : checkScene(input.scene)) : null;
      if (kind === "kanban" && input.doc !== undefined) throw new EtudeError("a kanban board has a board (columns and cards), not a doc");
      if (kind !== "kanban" && input.board !== undefined) throw new EtudeError('only a kanban board has a board (make it with kind "kanban")');
      const board = kind === "kanban" ? (input.board === undefined ? emptyBoard(input.template as KanbanTemplate | string[] | undefined) : checkBoard(input.board, checkDoc)) : null;
      if (kind === "database" && input.doc !== undefined) throw new EtudeError("a database holds its pages in rows");
      if (kind !== "database" && input.database !== undefined) throw new EtudeError("only a database has rows");
      const database = kind === "database" ? checkDatabase(input.database === undefined ? emptyDatabase(input.template as DatabaseStarter | undefined) : input.database, checkDoc) : null;
      const doc = input.doc === undefined ? { type: "doc", content: [] } : checkDoc(input.doc);
      // Bulk imports reserve ids before resolving forward references.
      const id = opts.id ?? randomUUID();
      if (database) prepareDatabase(database, null);
      const t = now();
      let position: number;
      const after = input.after ? this.db.get("SELECT position FROM notes WHERE id = ? AND parent_id IS ?", input.after, parent) : null;
      if (after) {
        this.db.run("UPDATE notes SET position = position + 1 WHERE parent_id IS ? AND position > ?", parent, after.position);
        position = after.position + 1;
      } else position = (this.db.get("SELECT MAX(position) AS p FROM notes WHERE parent_id IS ?", parent)?.p ?? -1) + 1;
      this.db.run(
        "INSERT INTO notes (id, kind, parent_id, title, icon, look, doc, scene, file, text, position, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id, kind, parent, cleanTitle(input.title ?? ""), cleanIcon(input.icon ?? null), lookJson(input.look), JSON.stringify(doc), scene || board || database ? JSON.stringify(scene ?? board ?? database) : null, file, content !== null ? content : scene ? sceneText(scene) : board ? boardText(board, docText) : database ? databaseText(database, docText) : docText(doc as DocNode), position, t, t,
      );
      this.writeLinks(id, board ? boardDocs(board) : database ? databaseDocs(database) : (doc as DocNode));
      this.claimLinks(id);
      if (database && !opts.relocating) this.mirrorDatabase?.(id, null, database);
      return this.get(id);
    });
  }

  /**
   * `base` is the `updated` time the writer last read. With a body change, a page that was saved by
   * someone else since (the CLI, an agent, another window) refuses with 409, so the open editor can
   * merge instead of writing over it. Without `base` the change always goes in, as before.
   */
  update(id: string, patch: { title?: string; doc?: unknown; icon?: string | null; look?: unknown; kind?: NoteKind; scene?: unknown; content?: unknown; board?: unknown; database?: unknown; base?: unknown }, opts: { relocating?: boolean; mirrored?: boolean } = {}): Note {
    return this.db.tx(() => {
      const cur = this.get(id);
      this.guard([id]);
      if (patch.base !== undefined && patch.base !== null && typeof patch.base !== "string") throw new EtudeError("base must be the page's updated time");
      if (typeof patch.base === "string" && (patch.doc !== undefined || patch.scene !== undefined || patch.content !== undefined || patch.board !== undefined || patch.database !== undefined) && patch.base !== cur.updated) {
        throw Object.assign(new EtudeError("this page was changed somewhere else since it was opened", 409), { code: "changed" });
      }
      if (patch.database !== undefined && cur.kind !== "database") throw new EtudeError("only a database has rows");
      if (patch.doc !== undefined && cur.kind === "database") throw new EtudeError("a database holds its pages in rows");
      if (patch.scene !== undefined && cur.kind !== "canvas") throw new EtudeError("only a canvas has a scene");
      if (patch.doc !== undefined && cur.kind === "canvas") throw new EtudeError("a canvas has a scene, not a doc");
      if (patch.doc !== undefined && cur.kind === "pdf") throw new EtudeError("a PDF note is its file; it has no body of its own");
      if (patch.content !== undefined && !hasContent(cur.kind)) throw new EtudeError("only a file or a web file has content");
      if (patch.board !== undefined && cur.kind !== "kanban") throw new EtudeError("only a kanban board has a board");
      if (patch.doc !== undefined && cur.kind === "kanban") throw new EtudeError("a kanban board has a board (columns and cards), not a doc");
      if (patch.doc !== undefined && cur.kind === "file") throw new EtudeError("a file has text content, not a doc");
      if (patch.doc !== undefined && cur.kind === "web") throw new EtudeError("a web file is its HTML (content), not a doc");
      const sets: string[] = [];
      const vals: SqlValue[] = [];
      if (patch.kind !== undefined) {
        const kind = checkKind(patch.kind);
        checkKindChange(cur.kind, kind, !!cur.empty && patch.doc === undefined);
        if (kind !== cur.kind) sets.push("kind = ?"), vals.push(kind);
      }
      if (patch.doc !== undefined && (patch.kind ?? cur.kind) === "folder") throw new EtudeError("a folder holds pages; it has no body of its own");
      if (patch.title !== undefined) sets.push("title = ?"), vals.push(cleanTitle(patch.title));
      if (patch.icon !== undefined) sets.push("icon = ?"), vals.push(cleanIcon(patch.icon));
      if (patch.look !== undefined) sets.push("look = ?"), vals.push(lookJson(patch.look));
      let validatedDoc: DocNode | null = null;
      if (patch.doc !== undefined) {
        validatedDoc = checkDoc(patch.doc);
        sets.push("doc = ?", "text = ?");
        vals.push(JSON.stringify(validatedDoc), docText(validatedDoc));
      }
      if (patch.content !== undefined) {
        sets.push("text = ?");
        vals.push(checkContent(patch.content));
      }
      if (patch.scene !== undefined) {
        const scene = checkScene(patch.scene);
        sets.push("scene = ?", "text = ?");
        vals.push(JSON.stringify(scene), sceneText(scene));
      }
      let board: KanbanBoard | null = null;
      if (patch.board !== undefined) {
        board = checkBoard(patch.board, checkDoc);
        sets.push("scene = ?", "text = ?");
        vals.push(JSON.stringify(board), boardText(board, docText));
      }
      const database = patch.database === undefined ? null : checkDatabase(patch.database, checkDoc);
      if (database) {
        prepareDatabase(database, cur.database, opts.relocating);
        sets.push("scene = ?", "text = ?");
        vals.push(JSON.stringify(database), databaseText(database, docText));
      }
      if (!sets.length) return this.get(id);
      sets.push("updated = ?");
      vals.push(nextRevision(cur.updated));
      this.db.run(`UPDATE notes SET ${sets.join(", ")} WHERE id = ?`, ...vals, id);
      if (validatedDoc) this.writeLinks(id, validatedDoc);
      if (board) this.writeLinks(id, boardDocs(board));
      if (database) this.writeLinks(id, databaseDocs(database));
      if (patch.title !== undefined) this.claimLinks(id);
      if (database && !opts.mirrored && !opts.relocating) this.mirrorDatabase?.(id, cur.database, database);
      return this.get(id);
    });
  }

  /** Puts a page under `parentId` (null: top level) at `index` among its new siblings (default last). */
  move(id: string, parentId: string | null, index?: number): Note {
    return this.db.tx(() => {
      const n = this.get(id);
      const parent = parentId || null;
      if (parent) this.checkParent(parent);
      this.guard([id, parent]);
      if (parent) {
        const seen = new Set<string>();
        for (let p: string | null = parent; p && !seen.has(p); p = this.db.get("SELECT parent_id FROM notes WHERE id = ?", p)?.parent_id ?? null) {
          seen.add(p);
          if (p === id) throw new EtudeError("a page can't go inside itself");
        }
        if (this.moveGuard) this.moveGuard(id, parent, [id, ...this.descendants(id)]);
      }
      const sibs = this.db.all<{ id: string }>("SELECT id FROM notes WHERE parent_id IS ? AND id != ? AND archived = 0 ORDER BY position, created", parent, id).map((r) => r.id);
      const at = index === undefined || !Number.isFinite(index) ? sibs.length : Math.max(0, Math.min(sibs.length, Math.trunc(index)));
      sibs.splice(at, 0, id);
      this.db.run("UPDATE notes SET parent_id = ? WHERE id = ?", parent, id);
      sibs.forEach((s, i) => this.db.run("UPDATE notes SET position = ? WHERE id = ?", i, s));
      if (n.parentId !== parent) this.db.run("UPDATE notes SET updated = ? WHERE id = ?", nextRevision(n.updated), id);
      return this.get(id);
    });
  }

  /** Archives (or brings back) a page and every page under it. Nothing is deleted. */
  setArchived(id: string, archived: boolean): { ids: string[]; archived: boolean } {
    return this.db.tx(() => {
      const n = this.get(id);
      const ids = [id, ...this.descendants(id)];
      this.guard(ids, "archive");
      const time = now();
      for (const x of ids) this.db.run(
        `UPDATE notes SET archived = ?, updated = max(?, coalesce(${BUMP_REVISION}, ?)) WHERE id = ? AND archived != ?`,
        Number(archived), time, time, x, Number(archived),
      );
      // Back from the archive under a parent that's still archived: it comes back at the top level.
      if (!archived && n.parentId && this.db.get("SELECT archived FROM notes WHERE id = ?", n.parentId)?.archived) this.db.run("UPDATE notes SET parent_id = NULL WHERE id = ?", id);
      return { ids, archived };
    });
  }

  /** Deletes a page for good, with every page under it. */
  delete(id: string): { ids: string[] } {
    return this.db.tx(() => {
      this.get(id);
      const ids = [id, ...this.descendants(id)];
      this.guard(ids, "delete");
      this.db.run("DELETE FROM notes WHERE id = ?", id);
      return { ids };
    });
  }

  /**
   * Opens a portal inside a page: a window onto another note, a web file (live, sandboxed) or a canvas (a picture
   * of the drawing, live when clicked). It goes at the end, or right after the top-level block number `at` says (0 = first).
   */
  portal(pageId: string, targetId: string, opts: { at?: number; height?: number | null } = {}): Note {
    return this.db.tx(() => {
      const page = this.get(pageId);
      this.guard([pageId]);
      const target = this.get(targetId);
      if (page.kind !== "page") throw new EtudeError("only a page can hold a portal");
      if (target.kind !== "web" && target.kind !== "canvas" && target.kind !== "kanban" && target.kind !== "database") throw new EtudeError("a portal opens onto a web file, a canvas, a kanban board or a database (pages are linked with [[links]])");
      if (target.archived) throw new EtudeError(`"${target.title}" is archived`);
      if (target.id === page.id) throw new EtudeError("a page can't hold a portal to itself");
      const attrs: Record<string, unknown> = { id: target.id, title: target.title };
      if (opts.height != null) {
        const h = Math.round(Number(opts.height));
        if (!(h >= 80 && h <= 4000)) throw new EtudeError("height is 80 to 4000 px");
        attrs.height = h;
      }
      const block: DocNode = { type: target.kind === "web" ? "portal" : target.kind === "kanban" ? "kanbanEmbed" : target.kind === "database" ? "databaseEmbed" : "canvasEmbed", attrs };
      const content = [...(page.doc.content ?? [])];
      const at = opts.at === undefined ? content.length : Math.max(0, Math.min(content.length, Math.floor(opts.at)));
      content.splice(at, 0, block);
      return this.update(page.id, { doc: { ...page.doc, content } });
    });
  }

  /** Pages whose title or text has every word of `q`, best (title) matches first. */
  search(q: string, limit = 20): (NoteSummary & { snippet: string })[] {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const like = (w: string) => `%${w.replace(/[\\%_]/g, "\\$&")}%`;
    const cond = words.map(() => "(lower(title) LIKE ? ESCAPE '\\' OR lower(text) LIKE ? ESCAPE '\\')").join(" AND ");
    const rows = this.db.all(`SELECT ${SUMMARY_COLUMNS} FROM notes WHERE archived = 0 AND kind != 'folder' AND ${cond}`, ...words.flatMap((w) => [like(w), like(w)]));
    const score = (r: Row) => words.filter((w) => r.title.toLowerCase().includes(w)).length;
    return this.annotate(
      rows
        .sort((a, b) => score(b) - score(a) || b.updated.localeCompare(a.updated))
        .slice(0, limit)
        .map((r) => {
          const t = String(r.text);
          const at = Math.max(0, t.toLowerCase().indexOf(words[0]) - 40);
          return { ...row(r), snippet: (at ? "…" : "") + t.slice(at, at + 140).replace(/\s+/g, " ") };
        }),
    );
  }

  /** Records the [[links]] a page's document holds. */
  private writeLinks(id: string, doc: DocNode) {
    this.db.run("DELETE FROM note_links WHERE from_id = ?", id);
    const walk = (n: DocNode) => {
      if (n.type === "noteLink") this.db.run("INSERT INTO note_links (from_id, to_id, to_title) VALUES (?, ?, ?)", id, (n.attrs?.id as string) || null, String(n.attrs?.title ?? ""));
      // A portal counts as a link, so a web file or canvas lists the pages it shows in.
      if ((n.type === "canvasEmbed" || n.type === "portal" || n.type === "kanbanEmbed" || n.type === "databaseEmbed") && typeof n.attrs?.id === "string" && n.attrs.id) this.db.run("INSERT INTO note_links (from_id, to_id, to_title) VALUES (?, ?, ?)", id, n.attrs.id, String(n.attrs?.title ?? ""));
      n.content?.forEach(walk);
    };
    walk(doc);
  }

  /** A page got its title: unresolved links elsewhere that name it now point at it, in their documents too. */
  private claimLinks(id: string) {
    const title = this.db.get("SELECT title FROM notes WHERE id = ?", id)?.title;
    if (!title) return;
    const from = this.db.all<{ from_id: string }>("SELECT DISTINCT from_id FROM note_links WHERE to_id IS NULL AND to_title = ? COLLATE NOCASE", title);
    // A shared page only takes links to notes in its own space: this collection's other ids mean nothing to its members.
    const shared = this.shareOf?.([...from.map((f) => f.from_id), id]) ?? new Map<string, NoteShare>();
    for (const { from_id } of from) {
      const s = shared.get(from_id);
      if (s && (s.readonly || shared.get(id)?.space !== s.space)) continue;
      const r = this.db.get("SELECT kind, doc, scene, updated FROM notes WHERE id = ?", from_id);
      if (!r) continue;
      if (r.kind === "database" && r.scene) {
        const database = JSON.parse(r.scene) as DatabaseDoc;
        const docs = databaseDocs(database);
        if (resolveLinks(docs, (t) => (t.toLowerCase() === title.toLowerCase() ? id : null))) {
          this.db.run("UPDATE notes SET scene = ?, updated = ? WHERE id = ?", JSON.stringify(database), nextRevision(r.updated), from_id);
          this.writeLinks(from_id, docs);
        }
        continue;
      }
      // A board's links are on its cards' pages.
      if (r.kind === "kanban" && r.scene) {
        const board = JSON.parse(r.scene) as KanbanBoard;
        let changed = false;
        for (const c of Object.values(board.cards)) if (resolveLinks(c.doc, (t) => (t.toLowerCase() === title.toLowerCase() ? id : null))) changed = true;
        if (changed) {
          this.db.run("UPDATE notes SET scene = ?, updated = ? WHERE id = ?", JSON.stringify(board), nextRevision(r.updated), from_id);
          this.writeLinks(from_id, boardDocs(board));
        }
        continue;
      }
      const doc = JSON.parse(r.doc) as DocNode;
      if (resolveLinks(doc, (t) => (t.toLowerCase() === title.toLowerCase() ? id : null))) {
        this.db.run("UPDATE notes SET doc = ?, updated = ? WHERE id = ?", JSON.stringify(doc), nextRevision(r.updated), from_id);
        this.writeLinks(from_id, doc);
      }
    }
  }

  /**
   * Every page as a point and every [[link]] as a line, for the graph view. A link to a page that doesn't exist yet
   * becomes a ghost point named by its title; `parent` lines show the page tree.
   */
  graph(): { nodes: { id: string; kind: NoteKind | "ghost"; title: string; icon: string | null; parentId: string | null; links: number; created: string | null; tags: string[] }[]; links: { from: string; to: string; kind: "link" | "parent" }[] } {
    const pages = this.db.all("SELECT id, kind, parent_id, title, icon, created, text FROM notes WHERE archived = 0");
    // #tags written in a page, like Obsidian's: a word that starts with # (letters, digits, - _ /), not a heading or a number.
    const tagsOf = (t: string) => [...new Set([...String(t).matchAll(/(?:^|[\s(])#([\p{L}_][\p{L}\p{N}_\-/]*)/gu)].map((m) => m[1].toLowerCase()))].slice(0, 20);
    const ids = new Set(pages.map((p) => p.id as string));
    const byTitle = new Map(pages.filter((p) => p.title).map((p) => [String(p.title).toLowerCase(), p.id as string]));
    const ghosts = new Map<string, string>();
    const seen = new Set<string>();
    const links: { from: string; to: string; kind: "link" | "parent" }[] = [];
    for (const l of this.db.all<{ from_id: string; to_id: string | null; to_title: string }>("SELECT from_id, to_id, to_title FROM note_links")) {
      if (!ids.has(l.from_id)) continue;
      let to = l.to_id && ids.has(l.to_id) ? l.to_id : byTitle.get(l.to_title.toLowerCase()) ?? null;
      if (!to) {
        const t = l.to_title.trim();
        if (!t) continue;
        const key = t.toLowerCase();
        if (!ghosts.has(key)) ghosts.set(key, `ghost:${t}`);
        to = ghosts.get(key)!;
      }
      if (to === l.from_id) continue;
      const k = `${l.from_id}>${to}`;
      if (seen.has(k)) continue;
      seen.add(k);
      links.push({ from: l.from_id, to, kind: "link" });
    }
    for (const p of pages) if (p.parent_id && ids.has(p.parent_id)) links.push({ from: p.parent_id, to: p.id, kind: "parent" });
    const degree = new Map<string, number>();
    for (const l of links) if (l.kind === "link") for (const e of [l.from, l.to]) degree.set(e, (degree.get(e) ?? 0) + 1);
    const nodes = [
      ...pages.map((p) => ({ id: p.id as string, kind: kindOf(p.kind), title: String(p.title), icon: (p.icon as string) ?? null, parentId: p.parent_id && ids.has(p.parent_id) ? (p.parent_id as string) : null, links: degree.get(p.id) ?? 0, created: (p.created as string) ?? null, tags: hasContent(kindOf(p.kind)) ? [] : tagsOf(p.text as string) })),
      ...[...ghosts.values()].map((id) => ({ id, kind: "ghost" as const, title: id.slice(6), icon: null, parentId: null, links: degree.get(id) ?? 0, created: null, tags: [] as string[] })),
    ];
    return { nodes, links };
  }

  /** Pages that link here, with the line around the link. */
  backlinks(id: string): (NoteSummary & { snippet: string })[] {
    const n = this.get(id);
    const rows = this.db.all(
      `SELECT ${SUMMARY_COLUMNS} FROM notes
        WHERE id IN (SELECT from_id FROM note_links WHERE to_id = ?
                     UNION SELECT from_id FROM note_links WHERE to_id IS NULL AND to_title = ? COLLATE NOCASE)
          AND +archived = 0 AND id != ?
        ORDER BY updated DESC`,
      id, n.title, id,
    );
    return rows.map((r) => {
      const line = String(r.text).split("\n").find((l) => l.toLowerCase().includes(n.title.toLowerCase())) ?? String(r.text).split("\n")[0] ?? "";
      return { ...row(r), snippet: line.slice(0, 160) };
    });
  }

  /** Page ids by title (case-insensitive), first one when several share it. */
  private byTitle(): Map<string, string> {
    const m = new Map<string, string>();
    for (const r of this.db.all<{ id: string; title: string }>("SELECT id, title FROM notes WHERE archived = 0 ORDER BY created")) if (!m.has(r.title.toLowerCase())) m.set(r.title.toLowerCase(), r.id);
    return m;
  }

  /**
   * Imports markdown files as pages: one page per file, folders become pages that hold their files (an Obsidian
   * vault keeps its shape). [[Links]] between the files, and to pages you already have, become page links.
   * `media` maps an image path as the files write it (or its file name) to a served URL.
   */
  importMarkdown(files: { path: string; text: string }[], opts: { parentId?: string | null; media?: Record<string, string>; pdfs?: { path: string; file: string }[] } = {}): { pages: number; folders: number; links: number; unresolved: number; pdfs: number; root: string | null; ids: string[]; files: number } {
    return this.db.tx(() => {
      const parent = opts.parentId || null;
      if (parent) this.get(parent);
      this.guard([parent]);
      const md = files.filter((f) => (/\.(md|markdown|txt)$/i.test(f.path) || isTextFile(f.path)) && !f.path.split("/").some((p) => p.startsWith(".")));
      const pdfs = (opts.pdfs ?? []).filter((f) => /\.pdf$/i.test(f.path) && !f.path.split("/").some((p) => p.startsWith(".")));
      if (!md.length && !pdfs.length) throw new EtudeError("no markdown or code files to import");
      // Drop a common top folder (the vault's own name) only when there's more than one file.
      const split = (p: string) => p.replace(/\\/g, "/").split("/").filter(Boolean);
      const parts = [...md, ...pdfs].map((f) => split(f.path));
      let common = 0;
      if (parts.length > 1) while (parts.every((p) => p.length > common + 1 && p[common] === parts[0][common])) common++;
      const root = common ? parts[0].slice(0, common).join("/") : null;
      const folders = new Map<string, string>();
      const ids: string[] = [];
      let rootId = parent;
      if (root) {
        rootId = this.create({ title: root.split("/").pop()!, parentId: parent, kind: "folder" }).id;
        ids.push(rootId);
      }
      const folder = (segs: string[]): string | null => {
        if (!segs.length) return rootId;
        const key = segs.join("/");
        let fid = folders.get(key);
        if (!fid) {
          fid = this.create({ title: segs[segs.length - 1], parentId: folder(segs.slice(0, -1)), kind: "folder" }).id;
          folders.set(key, fid);
          ids.push(fid);
        }
        return fid;
      };
      const made: { id: string; text: string; where: string[] }[] = [];
      const paths = new Map<string, string>();
      const remember = (segs: string[], id: string) => {
        const path = segs.join("/").toLowerCase();
        paths.set(path, id);
        const stem = path.replace(/\.(md|markdown|txt|pdf)$/, "");
        if (!paths.has(stem)) paths.set(stem, id);
      };
      const pageIds = new Set<string>();
      const sorted = md.map((f, i) => ({ f, segs: parts[i].slice(common) })).sort((a, b) => a.segs.join("/").localeCompare(b.segs.join("/"), undefined, { numeric: true }));
      let codeFiles = 0;
      for (const { f, segs } of sorted) {
        // Code and other text files (.py, .tex, …) come in as files, kept exactly as written, under their own name.
        if (isTextFile(f.path) && !/\.(md|markdown|txt)$/i.test(f.path)) {
          ids.push(this.create({ title: segs[segs.length - 1], parentId: folder(segs.slice(0, -1)), kind: "file", content: f.text }).id);
          codeFiles++;
          continue;
        }
        const name = segs[segs.length - 1].replace(/\.(md|markdown|txt)$/i, "");
        const where = segs.slice(0, -1);
        const key = [...where, name].join("/");
        const title = frontMatter(f.text).meta.title || name;
        // A folder note (Folder/Folder.md) fills the folder's own page; a page next to a folder of its name
        // (A.md beside A/) holds that folder's pages, because it's registered under the folder's path.
        let id: string;
        if (where.length && where[where.length - 1] === name) id = folder(where)!;
        else if (folders.has(key)) id = folders.get(key)!;
        else {
          id = this.create({ title, parentId: folder(where) }).id;
          folders.set(key, id);
          ids.push(id);
        }
        // A second file with the same stem must not replace a queued page's body.
        if (pageIds.has(id)) {
          id = this.create({ title: segs[segs.length - 1], parentId: folder(where) }).id;
          ids.push(id);
        }
        pageIds.add(id);
        // A folder that got its own note (Folder/Folder.md, or A.md beside A/) is a page that holds pages.
        this.db.run("UPDATE notes SET kind = 'page' WHERE id = ?", id);
        remember(segs, id);
        made.push({ id, text: f.text, where });
      }
      // PDFs in the folders become PDF notes where they sit, so [[links]] to them resolve too.
      pdfs.forEach((f, i) => {
        const segs = parts[md.length + i].slice(common);
        const n = this.create({ title: segs[segs.length - 1].replace(/\.pdf$/i, ""), parentId: folder(segs.slice(0, -1)), kind: "pdf", file: f.file });
        ids.push(n.id);
        pageIds.add(n.id);
        remember(segs, n.id);
      });
      const titles = this.byTitle();
      const media = opts.media ?? {};
      const mediaFor = (p: string) => media[p] ?? media[p.split("/").pop()!] ?? null;
      let links = 0, unresolved = 0;
      for (const m of made) {
        const doc = markdownToDoc(m.text, {
          page: (t, path = t) => {
            const parts = split(path.toLowerCase());
            const relative = path.startsWith("/") ? [] : [...m.where];
            for (const part of parts) {
              if (part === "..") relative.pop();
              else if (part !== ".") relative.push(part);
            }
            const last = t.split("/").pop()!.toLowerCase();
            const id = paths.get(relative.join("/").toLowerCase()) ?? paths.get(parts.join("/")) ??
              titles.get(last) ?? titles.get(last.replace(/\.pdf$/, "")) ?? null;
            id ? links++ : unresolved++;
            return id;
          },
          media: mediaFor,
        });
        // A file that opens with its own name as a heading: the page title already says it.
        const first = doc.content?.[0];
        const own = this.db.get("SELECT title FROM notes WHERE id = ?", m.id)?.title ?? "";
        if (first?.type === "heading" && docText({ type: "doc", content: [first] }).trim().toLowerCase() === own.trim().toLowerCase()) doc.content!.shift();
        this.update(m.id, { doc });
      }
      return { pages: made.length, folders: ids.length - pageIds.size - codeFiles, links, unresolved, pdfs: pdfs.length, root: root ? rootId : null, ids, files: codeFiles };
    });
  }

  /**
   * Writes a note as it arrived from a shared space: made when missing, checked like any input, its links redone and
   * `updated` bumped (so an open editor's stamp poll merges it). Skips the share guard, which is for the user's own
   * writes. `parentId` or `position` undefined keep the note's own (a space root sits where each member put it).
   */
  writeSynced(id: string, s: { kind: NoteKind; parentId?: string | null; position?: number; title: string; icon: string | null; look: unknown; archived: boolean; doc: unknown; scene: unknown; content: string | null; file: string | null }): void {
    const kind = checkKind(s.kind);
    const doc = kind === "page" && s.doc != null ? checkDoc(s.doc) : { type: "doc", content: [] };
    const scene = kind === "canvas" ? (s.scene == null ? emptyScene() : checkScene(s.scene)) : null;
    const board = kind === "kanban" ? (s.scene == null ? emptyBoard() : checkBoard(s.scene, checkDoc)) : null;
    const database = kind === "database" ? checkDatabase(s.scene, checkDoc) : null;
    const content = hasContent(kind) ? checkContent(s.content ?? "") : null;
    const file = kind === "pdf" ? checkPdfFile(s.file) : null;
    const text = content !== null ? content : scene ? sceneText(scene) : board ? boardText(board, docText) : database ? databaseText(database, docText) : docText(doc as DocNode);
    const cols = { kind, title: cleanTitle(s.title), icon: cleanIcon(s.icon, { lenient: true }), look: lookJson(s.look), archived: s.archived ? 1 : 0, doc: JSON.stringify(doc), scene: scene || board || database ? JSON.stringify(scene ?? board ?? database) : null, file, text, updated: now() };
    const previous = this.db.get("SELECT updated FROM notes WHERE id = ?", id);
    if (previous) {
      cols.updated = nextRevision(previous.updated);
      const set: Record<string, string | number | null> = { ...cols, ...(s.parentId !== undefined ? { parent_id: s.parentId } : {}), ...(s.position !== undefined ? { position: Math.trunc(s.position) || 0 } : {}) };
      this.db.run(`UPDATE notes SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")} WHERE id = ?`, ...Object.values(set), id);
    } else {
      const parent = s.parentId ?? null;
      const position = s.position ?? (this.db.get("SELECT MAX(position) AS p FROM notes WHERE parent_id IS ?", parent)?.p ?? -1) + 1;
      this.db.run(
        "INSERT INTO notes (id, kind, parent_id, title, icon, look, doc, scene, file, text, position, archived, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id, kind, parent, cols.title, cols.icon, cols.look, cols.doc, cols.scene, file, text, Math.trunc(position) || 0, cols.archived, cols.updated, cols.updated,
      );
    }
    this.writeLinks(id, board ? boardDocs(board) : database ? databaseDocs(database) : (doc as DocNode));
  }

  /**
   * Projects a validated note from Sync. Search text, links, revision bumps and last-opened time stay local.
   * A body that fails the checks leaves the note as it was and returns false.
   */
  writeFromSync(id: string, r: Row, onInvalid?: (reason: string) => void): boolean {
    let cols: Record<string, string | number | null>, links: DocNode;
    try {
      const prior = this.db.get<{ kind: NoteKind; created: string }>("SELECT kind, created FROM notes WHERE id=?", id);
      if (prior && prior.kind !== "page" && r.kind == null) throw new EtudeError(`missing kind for ${prior.kind} note`);
      let kind = checkKind(r.kind);
      // Kind and document merge independently. A concurrent document wins over an empty-folder conversion.
      const doc = (kind === "page" || kind === "folder") && r.doc !== undefined
        ? checkDoc(typeof r.doc === "string" ? JSON.parse(r.doc) : r.doc) : { type: "doc", content: [] };
      if (kind === "folder" && !emptyPage(doc)) kind = "page";
      if (prior && kind !== prior.kind) {
        // The merged document says whether the page was emptied. The one here may still be from before that.
        // A record without a document can't say, so then the local text has to be gone already.
        const empty = prior.kind === "page" && kind === "folder" &&
          (r.doc !== undefined || emptyPage(JSON.parse(this.db.get("SELECT doc FROM notes WHERE id=?", id)!.doc)));
        checkKindChange(prior.kind, kind, empty);
      }
      const body = kind === "page" ? "doc" : hasContent(kind) ? "text" :
        kind === "canvas" || kind === "kanban" || kind === "database" ? "scene" : null;
      // A removed field is absent from the assembled row, but still has a register.
      const missing = body && r[body] == null;
      if (missing && (Object.hasOwn(r, body) ||
          (this.db.get("SELECT 1 FROM sqlite_master WHERE name='sync_registers'") &&
           this.db.get("SELECT 1 FROM sync_registers WHERE tbl='notes' AND key=? AND field=?", id, "/" + body)))) {
        throw new EtudeError(`missing ${kind} body (${body})`);
      }
      const raw = typeof r.scene === "string" ? JSON.parse(r.scene) : r.scene;
      const scene = kind === "canvas" ? (raw === undefined ? emptyScene() : checkScene(raw)) : null;
      const board = kind === "kanban" ? (raw === undefined ? emptyBoard() : checkBoard(raw, checkDoc)) : null;
      if (kind === "database" && r.databaseRelations) projectRelations(raw, r.databaseRelations);
      const database = kind === "database" ? checkDatabase(raw, checkDoc) : null;
      const content = hasContent(kind) ? checkContent(r.text ?? "") : null;
      const file = kind === "pdf" ? checkPdfFile(r.file) : null;
      const text = content !== null ? content : scene ? sceneText(scene) : board ? boardText(board, docText) : database ? databaseText(database, docText) : docText(doc as DocNode);
      const stamp = (v: unknown) => (typeof v === "string" && v ? v : now());
      cols = { kind, parent_id: typeof r.parent_id === "string" && r.parent_id !== id ? r.parent_id : null, title: cleanTitle(r.title), icon: cleanIcon(r.icon, { lenient: true }), look: lookJson(typeof r.look === "string" ? (r.look.trim() ? JSON.parse(r.look) : {}) : r.look), doc: JSON.stringify(doc), scene: scene || board || database ? JSON.stringify(scene ?? board ?? database) : null, file, text, position: Math.trunc(Number(r.position)) || 0, archived: r.archived ? 1 : 0, created: stamp(r.created ?? prior?.created), updated: stamp(r.updated), pinned: typeof r.pinned === "string" ? r.pinned : null };
      if (missing && prior) {
        // Replaying a bodyless legacy record is a no-op only while its metadata is unchanged.
        // Never replace a body from the local row with a freshly generated default.
        const keys = Object.keys(cols).filter(k => k !== "updated" && k !== "scene" && k !== "doc" && k !== "text");
        const old = this.db.get(`SELECT ${keys.join(",")} FROM notes WHERE id=?`, id)!;
        if (keys.every(k => old[k] === cols[k])) return true;
        throw new EtudeError(`missing ${kind} body (${body})`);
      }
      links = board ? boardDocs(board) : database ? databaseDocs(database) : (doc as DocNode);
    } catch (error) {
      onInvalid?.(error instanceof EtudeError ? error.message : "invalid note data");
      return false;
    }
    const names = Object.keys(cols);
    // A winning register can carry an older clock. Keep the bump local under muted capture,
    // and never reset it to the wire timestamp on a later replay of the same content.
    const updates = names.filter((k) => k !== "updated").map((k) => `${k} = excluded.${k}`);
    this.db.run(
      `INSERT INTO notes (id, ${names.join(", ")}) VALUES (?, ${names.map(() => "?").join(", ")})
       ON CONFLICT(id) DO UPDATE SET ${updates.join(", ")}, updated = CASE
         WHEN NOT (${CONTENT_CHANGED}) THEN notes.updated
         WHEN excluded.updated > notes.updated THEN excluded.updated
         ELSE coalesce(${BUMP_REVISION}, ?) END`,
      id, ...Object.values(cols), now(),
    );
    this.writeLinks(id, links);
    return true;
  }

  private descendants(id: string): string[] {
    const out: string[] = [];
    const seen = new Set<string>([id]);
    const walk = (p: string) => {
      for (const r of this.db.all<{ id: string }>("SELECT id FROM notes WHERE parent_id = ?", p)) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        out.push(r.id);
        walk(r.id);
      }
    };
    walk(id);
    return out;
  }
}

function lookJson(l: unknown): string | null {
  const n = normalizeLook(l);
  return Object.keys(n).length ? JSON.stringify(n) : null;
}
function cleanTitle(t: unknown): string {
  const title = String(t ?? "").replace(/[\r\n\t]+/g, " ").trim();
  return title.slice(0, (title.codePointAt(MAX_TITLE - 1) ?? 0) > 0xffff ? MAX_TITLE - 1 : MAX_TITLE);
}
/** A page icon: the same kinds as a deck's picture (art:<id>, emoji:<emoji>, media:files/<image>), or a bare emoji
 * (how the first pages stored it; kept as is). Empty clears it. */
export function cleanIcon(i: unknown, opts: { lenient?: boolean } = {}): string | null {
  if (i == null) return null;
  const s = String(i).trim();
  if (!s || s === "none" || s === "default") return null;
  if (/^(art|emoji|media):/.test(s)) {
    try {
      return deckIcon(s);
    } catch (err) {
      if (opts.lenient) return null;
      throw err;
    }
  }
  if (!isValidEmojiIcon(s)) {
    // Legacy synced notes may carry invalid icons (bare ASCII words, long slugs, whitespace);
    // fall back cleanly instead of rejecting sync.
    if (opts.lenient) return null;
    throw new EtudeError("a note icon is an emoji, art:<id>, emoji:<emoji> or media:files/<image>");
  }
  return s;
}
