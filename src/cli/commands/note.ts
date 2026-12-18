import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { agentError } from "../common.ts";
import { command, group, CliError, type Ctx, type FlagSpec } from "../registry.ts";
import { parseJson, readSource, textInput } from "../input.ts";
import { isInsideAttachmentDir } from "../../core/agent-guard.ts";
import { checkDoc, docFromText, isTextFile, normalizeLook, type CanvasScene, type DocNode, type Note, type NoteLook } from "../../core/notes.ts";
import { importDrawing, resolveNote, resolveParentId, resolvedPath, updateNote, type NotePatch, type ResolvedNote } from "../../core/note-operations.ts";
import { emptyDatabase, LAYOUTS, PROPERTY_TYPES, STARTERS } from "../../core/database.ts";
import type { DatabaseAction } from "../../core/database-store.ts";
import { NOTION_MAX_UPLOAD } from "../../core/notion-types.ts";
import { markdownToDoc } from "../../core/notes-md.ts";
import { isFsId } from "../../core/folders.ts";
import { blockList, blocksFromMarkdown, checkBlocks, deleteBlocks, getBlock, insertBlocks, insertText, moveBlocks, notePaths, numberedText, patchDoc, patchText, setBlock, treeText, type MdContext } from "../../core/notes-edit.ts";
import { addElement, applyCanvasOps, deleteElements, editElement, imageSize, listElements, type ElementSpec, type ElementPatch } from "../../core/canvas-edit.ts";
import { addCard, archiveCard, editCard, editColumn, findCard, moveCard } from "../../core/kanban.ts";
import { addDays, isValidDay, localDayKey } from "../../core/calendar-time.ts";

function saveNote(ctx: Ctx, note: ResolvedNote, patch: NotePatch) {
  return updateNote(ctx.e, note, patch, ctx.dry);
}

group({ name: "note", summary: "Notes (beta): pages you write in, in a tree of their own", defaultVerb: "list" });

command({
  name: "note list",
  summary: "Every page, in tree order (parents before their pages).",
  flags: [{ name: "archived", type: "boolean", description: "The archived pages instead." }],
  output: "array of { id, kind, parentId, title, icon, look, position, archived, created, updated, children, empty, pinned, opened }",
  run(ctx) {
    return ctx.e.notes.list({ archived: !!ctx.flags.archived });
  },
});

command({
  name: "note show",
  summary: "A page (its title, plain text and document tree) or a canvas (its title, text and Excalidraw scene).",
  args: [{ name: "note", description: "Id (or its start), exact title, or path (Folder/Page).", required: true }],
  flags: [{ name: "text", type: "boolean", description: "Print only the plain text." }],
  output: "{ id, kind, parentId, title, icon, look, …, text, doc, scene } (or the text with --text)",
  run(ctx) {
    const n = resolveNote(ctx.e, ctx.args.note);
    return ctx.flags.text ? n.text : n;
  },
});

const docFlags = [
  { name: "md", type: "string" as const, description: "Body as Markdown: headings, lists, `- [ ]` to-dos, tables, code, `$math$`, callouts, [[links]]. `-` reads stdin.", placeholder: "MARKDOWN" },
  { name: "md-file", type: "string" as const, description: "Read the Markdown body from a file.", placeholder: "PATH" },
  { name: "text", type: "string" as const, description: "Body as plain text: one paragraph per line, `# ` headings, `- ` bullets, `- [ ] ` tasks. `-` reads stdin." },
  { name: "text-file", type: "string" as const, description: "Read the plain-text body from a file.", placeholder: "PATH" },
  { name: "doc", type: "string" as const, description: "Body as a document tree (ProseMirror JSON, as `note show` prints it). `-` reads stdin." },
  { name: "doc-file", type: "string" as const, description: "Read the document tree from a file.", placeholder: "PATH" },
];

const lookFlags = [
  { name: "cover", type: "string" as const, description: "Cover across the top: a preset (sky, teal, plum, mustard, brick, moss, rose, night, dawn, sea, paper, ink), a picture file on disk (copied into the media), image:files/<sha>.<ext>[:y], or none." },
  { name: "width", type: "string" as const, description: "Page width: normal, wide or full." },
  { name: "font", type: "string" as const, description: "Page font: sans, serif or mono." },
  { name: "size", type: "string" as const, description: "Text size: small, normal or large." },
  { name: "list-icon", type: "string" as const, description: "Show the page's icon in the sidebar list: show or hide. Hidden by default, so the list shows names only, like Obsidian." },
];

/** The look flags given, merged over the page's current look (undefined when none were given). */
function lookOf(ctx: Ctx, current: NoteLook = {}): Record<string, unknown> | undefined {
  const given = ["cover", "width", "font", "size"].filter((k) => ctx.flags[k] !== undefined);
  const icon = ctx.flags["list-icon"];
  if (!given.length && icon === undefined) return undefined;
  const out: Record<string, unknown> = { ...current };
  for (const k of given) out[k] = ctx.flags[k] === "none" || ctx.flags[k] === "" ? undefined : ctx.flags[k];
  // A cover from a picture on disk: copied into the media, like dropping it on the page.
  const cv = ctx.flags.cover;
  if (typeof cv === "string" && /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i.test(cv) && !cv.startsWith("image:")) {
    const m = ctx.e.importMedia(cv, { dryRun: ctx.dry });
    out.cover = `image:${m.file}`;
  }
  if (icon !== undefined) out.showIcon = icon;
  return out;
}

/** Read the drawing without importing pictures until the note is ready to save. */
function drawingOf(ctx: Ctx): unknown {
  const raw = ctx.flags.scene === "-" ? ctx.stdin() : ctx.flags.scene ?? (ctx.flags["scene-file"] !== undefined ? readSource(ctx, ctx.flags["scene-file"]) : undefined);
  if (raw === undefined) return undefined;
  return parseJson(raw, "--scene");
}

const contentFlags = [
  { name: "content", type: "string" as const, description: "A file's text exactly as written, or a web file's HTML. `-` reads stdin.", placeholder: "TEXT" },
  { name: "content-file", type: "string" as const, description: "Read a file's text (or a web file's HTML) from this file on disk.", placeholder: "PATH" },
];
/** --content / --content-file, for a file note. */
const contentOf = (ctx: Ctx): string | undefined => textInput(ctx, ctx.flags.content, ctx.flags["content-file"]);

function docOf(ctx: Ctx): DocNode | undefined {
  const text = textInput(ctx, ctx.flags.text, ctx.flags["text-file"]);
  const md = textInput(ctx, ctx.flags.md, ctx.flags["md-file"]);
  const docRaw = ctx.flags.doc === "-" ? ctx.stdin() : ctx.flags.doc ?? (ctx.flags["doc-file"] !== undefined ? readSource(ctx, ctx.flags["doc-file"]) : undefined);
  if ([text, md, docRaw].filter((x) => x !== undefined).length > 1) throw new CliError("give one of --md, --text or --doc");
  if (docRaw !== undefined) return checkDoc(parseJson(docRaw, "--doc"));
  if (md !== undefined) return { type: "doc", content: md.trim() ? blocksFromMarkdown(md, mdContext(ctx)) : [{ type: "paragraph" }] };
  if (text !== undefined) return docFromText(text);
  return undefined;
}

/**
 * How Markdown from outside resolves: [[Title]] → the live note with that title (any case) when exactly one has it;
 * a picture at a local path → copied into the collection's media; one already in the media or on the web → kept.
 */
function mdContext(ctx: Ctx): MdContext {
  const by = new Map<string, string | null>();
  for (const n of ctx.e.notes.list()) {
    const k = n.title.toLowerCase();
    by.set(k, by.has(k) ? null : n.id);
  }
  return {
    page: (t) => by.get(t.toLowerCase()) ?? null,
    media: (p) => {
      if (/^\/?media\//.test(p)) return p.startsWith("/") ? p : "/" + p;
      if (/^(data|blob):/i.test(p)) return null;
      if (ctx.agent && !isInsideAttachmentDir(p, ctx.attachmentDir)) {
        throw new CliError(`picture ${p}: the assistant can only import files the user attached to this chat`);
      }
      try {
        return ctx.e.importMedia(p, { dryRun: ctx.dry }).url;
      } catch (e) {
        throw new CliError(`picture ${p}: ${(e as Error).message}`);
      }
    },
  };
}

command({
  name: "note new",
  summary: "Make a page, or with --folder a folder that only holds pages, with --file a code or text file (main.py, notes.tex) opened in a plain editor, or with --web a web file (HTML, CSS and JavaScript) you can open through a portal in any page.",
  args: [{ name: "title", description: "Its title.", required: true }],
  flags: [{ name: "parent", type: "string", description: "Put it inside this page or folder (id, title or path)." }, { name: "folder", type: "boolean", description: "Make a folder: it holds pages and has no body of its own." }, { name: "icon", type: "string", description: "One emoji." }, { name: "canvas", type: "boolean", description: "Make a canvas (a whiteboard you draw on) instead of a page." }, { name: "pdf", type: "string", description: "Make a PDF note from this file: it opens as the document itself. The file goes into the collection's media.", placeholder: "PATH" }, { name: "scene", type: "string", description: "A canvas's drawing as Excalidraw JSON ({ elements, appState, files }, or a whole .excalidraw file). `-` reads stdin.", placeholder: "JSON" }, { name: "scene-file", type: "string", description: "Read the canvas's drawing from a .excalidraw file.", placeholder: "PATH" }, { name: "file", type: "boolean", description: "Make a file: plain text kept exactly as written, highlighted by the extension in its title (main.py, report.tex)." }, { name: "web", type: "boolean", description: "Make a web file: your own HTML, CSS and JavaScript, run sandboxed. It opens on its own, and live inside any page through a portal (`--content` is its HTML)." }, { name: "database", type: "boolean", description: "Make a database. Use note db create to choose a starter." }, { name: "kanban", type: "boolean", description: "Make a kanban board (columns of cards, like Trello). It opens on its own, and live inside any page through a portal. Starts with To do · Doing · Done unless --columns says otherwise." }, { name: "columns", type: "string", description: "A new board's columns, comma separated (\"Backlog,This week,Done\"); \"week\" for Mon to Weekend, \"none\" for no columns.", placeholder: "LIST" }, ...contentFlags, ...docFlags, ...lookFlags],
  writes: true,
  dryRun: true,
  examples: ['etude note new "Algorithms" --icon 📘', 'etude note new "Week 1" --parent "Fall 2026/Algorithms" --md "# Greedy\\n\\n- exchange argument\\n- [ ] problem set 1"', 'etude note new "Term timeline" --web --content-file timeline.html', 'etude note new "Fall 2026" --folder', 'etude note new main.py --file --content-file ./main.py'],
  output: "the new page, as `note show` prints it",
  run(ctx) {
    const parentId = resolveParentId(ctx.e, ctx.flags.parent);
    const inFolder = isFsId(parentId);
    const makeInFolder = (kind: string, extra: Record<string, unknown> = {}) => {
      if (ctx.dry) return { dryRun: true, parentId, kind, title: ctx.args.title };
      return ctx.e.folders.create(parentId!, { title: ctx.args.title, kind, icon: ctx.flags.icon ?? null, look: lookOf(ctx), unique: true, ...extra });
    };
    if (ctx.flags.database) {
      if (ctx.flags.pdf || ctx.flags.file || ctx.flags.web || ctx.flags.kanban || ctx.flags.canvas || ctx.flags.folder || docOf(ctx) !== undefined || contentOf(ctx) !== undefined) throw new CliError("a database holds its content in rows");
      if (inFolder) return makeInFolder("database");
      return ctx.e.notes.create({ title: ctx.args.title, parentId, icon: ctx.flags.icon ?? null, kind: "database", look: lookOf(ctx) });
    }
    if (ctx.flags.pdf !== undefined) {
      if (inFolder) throw new CliError("a PDF can't be created inside a local folder via note new: copy the PDF file into the folder directly");
      if (docOf(ctx) !== undefined || ctx.flags.canvas) throw new CliError("a PDF note is its file: drop --text/--doc/--canvas");
      if (!existsSync(ctx.flags.pdf)) throw new CliError(`no such file: ${ctx.flags.pdf}`, "not_found");
      const m = ctx.e.storeMedia(basename(ctx.flags.pdf), readFileSync(ctx.flags.pdf), { dryRun: ctx.dry });
      if (m.kind !== "document") throw new CliError(`${ctx.flags.pdf} isn't a PDF`);
      return ctx.e.notes.create({ title: ctx.args.title, parentId, icon: ctx.flags.icon ?? null, kind: "pdf", file: m.url, look: lookOf(ctx) });
    }
    if (ctx.flags.kanban || ctx.flags.columns !== undefined) {
      if (docOf(ctx) !== undefined || ctx.flags.file || ctx.flags.canvas || ctx.flags.web) throw new CliError("a kanban board has columns and cards: drop --text/--doc/--file/--canvas/--web");
      const cols = ctx.flags.columns;
      const template = cols === undefined ? "basic" : cols === "week" ? "week" : cols === "none" ? "empty" : String(cols).split(",").map((x: string) => x.trim()).filter(Boolean);
      if (inFolder) return makeInFolder("kanban", { template });
      return ctx.e.notes.create({ title: ctx.args.title, parentId, icon: ctx.flags.icon ?? null, kind: "kanban", template, look: lookOf(ctx) });
    }
    const content = contentOf(ctx);
    if (ctx.flags.web) {
      if (docOf(ctx) !== undefined || ctx.flags.file || ctx.flags.canvas) throw new CliError("a web file is its HTML: use --content or --content-file");
      if (inFolder) return makeInFolder("web", { content: content ?? "" });
      return ctx.e.notes.create({ title: ctx.args.title, parentId, icon: ctx.flags.icon ?? null, kind: "web", content, look: lookOf(ctx) });
    }
    if (content !== undefined || ctx.flags.file) {
      if (docOf(ctx) !== undefined) throw new CliError("a file has text content, not a body: use --content or --content-file");
      if (inFolder) return makeInFolder("file", { content: content ?? "" });
      return ctx.e.notes.create({ title: ctx.args.title, parentId, icon: ctx.flags.icon ?? null, kind: "file", content: content ?? "", look: lookOf(ctx) });
    }
    const drawing = drawingOf(ctx);
    if (drawing !== undefined || ctx.flags.canvas) {
      if (docOf(ctx) !== undefined) throw new CliError("a canvas has a drawing, not a body: drop --text/--doc");
      const create = (scene?: CanvasScene) => inFolder ? makeInFolder("canvas", { scene })
        : ctx.e.notes.create({ title: ctx.args.title, parentId, icon: ctx.flags.icon ?? null, kind: "canvas", scene, look: lookOf(ctx) });
      return drawing === undefined ? create() : importDrawing(ctx.e, drawing, ctx.dry, create);
    }
    if (inFolder) return makeInFolder(ctx.flags.folder ? "folder" : "page", ctx.flags.folder ? {} : { doc: docOf(ctx) });
    return ctx.e.notes.create({ title: ctx.args.title, parentId, icon: ctx.flags.icon ?? null, doc: docOf(ctx), look: lookOf(ctx), kind: ctx.flags.folder ? "folder" : "page" });
  },
});

command({
  name: "note edit",
  summary: "Change a note's title, icon, look (cover, width, font, text size) or whole body, or turn a page into a folder and back. For part of a page use note patch or note append.",
  args: [{ name: "note", description: "Id (or its start), exact title, or path (Folder/Page).", required: true }],
  flags: [{ name: "title", type: "string", description: "New title." }, { name: "kind", type: "string", description: "page or folder. Only an empty page can become a folder." }, { name: "icon", type: "string", description: "One emoji; empty to remove." }, { name: "scene", type: "string", description: "A canvas's new drawing as Excalidraw JSON. `-` reads stdin.", placeholder: "JSON" }, { name: "scene-file", type: "string", description: "Read a canvas's new drawing from a .excalidraw file.", placeholder: "PATH" }, ...contentFlags, ...docFlags, ...lookFlags],
  writes: true,
  dryRun: true,
  examples: ['etude note edit main.py --content-file ./main.py', 'etude note edit "Week 1" --title "Week 1 · Greedy"', 'etude note edit "Week 1" --md-file week1.md', 'etude note edit "Week 1" --cover dawn --font serif --width wide'],
  output: "the page after the change",
  run(ctx) {
    const n = resolveNote(ctx.e, ctx.args.note);
    const doc = docOf(ctx);
    const look = lookOf(ctx, n.look);
    const drawing = drawingOf(ctx);
    const content = contentOf(ctx);
    if (ctx.flags.title === undefined && ctx.flags.icon === undefined && ctx.flags.kind === undefined && doc === undefined && look === undefined && drawing === undefined && content === undefined) throw new CliError("nothing to change: give --title, --icon, --kind, --md, --text, --doc, --scene, --content, --cover, --width, --font or --size");
    const patch = { title: ctx.flags.title, icon: ctx.flags.icon, doc, look: look === undefined ? undefined : normalizeLook(look), kind: ctx.flags.kind, content };
    if (drawing === undefined) return saveNote(ctx, n, patch);
    // A later disk rename can fail independently. Keep the pictures once the file references them.
    if (isFsId(n.id) && patch.title !== undefined && !ctx.dry) {
      ctx.e.folders.rename(n.id, patch.title, { dryRun: true });
      importDrawing(ctx.e, drawing, false, scene => saveNote(ctx, n, { ...patch, title: undefined, scene }));
      return ctx.e.folders.rename(n.id, patch.title);
    }
    return importDrawing(ctx.e, drawing, ctx.dry, scene => saveNote(ctx, n, { ...patch, scene }));
  },
});

command({
  name: "note tree",
  summary: "The notes as an indented tree, one per line: title, a mark for its kind (folders end in /) and the start of its id. Any id start, title or path works wherever a command takes a note.",
  args: [{ name: "note", description: "Only this folder or page and what's inside it: id, title or path." }],
  flags: [
    { name: "depth", type: "number", description: "Show at most this many levels.", placeholder: "N" },
    { name: "paths", type: "boolean", description: "A list of { path, id, kind } instead, with each note's full path (Folder/Page)." },
  ],
  examples: ["etude note tree", 'etude note tree Main --depth 2', "etude note tree --paths"],
  output: "the tree as text (or array of { path, id, kind, updated } with --paths)",
  run(ctx) {
    const list = ctx.e.notes.list();
    const root = ctx.args.note ? ctx.e.notes.resolve(ctx.args.note).id : null;
    if (ctx.flags.paths) {
      const paths = notePaths(list);
      const inside = (id: string | null): boolean => !root || id === root || (!!id && inside(list.find((n) => n.id === id)?.parentId ?? null));
      return list.filter((n) => inside(n.id)).map((n) => ({ path: paths.get(n.id), id: n.id, kind: n.kind, updated: n.updated }));
    }
    return treeText(list, { root, depth: ctx.flags.depth });
  },
});

command({
  name: "note read",
  summary: "A note to read: a line with its path, kind, id and last change, then a page as Markdown, a file's or web file's text, a kanban board, a canvas's elements, a PDF's place in the media, or what's in a folder.",
  args: [{ name: "note", description: "Id (or its start), exact title, or path (Folder/Page).", required: true }],
  flags: [
    { name: "blocks", type: "boolean", description: "A page's top-level blocks numbered, each as Markdown, marked * when Markdown can't hold it whole (what `note block`, `note append --at` and `note patch` work with)." },
    { name: "lines", type: "boolean", description: "A file's or web file's text with line numbers (for `note append --at`)." },
  ],
  examples: ['etude note read "Journal/2026-11-08"', "etude note read 31259d4a --blocks", "etude note read main.py --lines"],
  output: "text",
  async run(ctx) {
    const { docToMarkdown } = await import("../../core/notes-md.ts");
    const { boardToMarkdown } = await import("../../core/kanban.ts");
    const n = resolveNote(ctx.e, ctx.args.note);
    const path = resolvedPath(ctx.e, n);
    const head = `<!-- ${path} · ${n.kind} · ${n.id} · updated ${n.updated} -->\n`;
    if (n.kind === "page" && ctx.flags.blocks) {
      return head + blockList(n.doc, mdContext(ctx)).map((b) => `[${b.n}${b.exact ? "" : "*"}] ${b.exact ? "" : `(${b.type}) `}${b.markdown || "(empty line)"}`.replace(/\n/g, "\n    ")).join("\n");
    }
    if (n.kind === "file" || n.kind === "web") return head + (ctx.flags.lines ? numberedText(n.content ?? "") : n.content ?? "");
    if (n.kind === "database") return head + ctx.e.databases.export(n.id, "md");
    if (n.kind === "kanban") return head + boardToMarkdown(n.board!, (d) => docToMarkdown(d));
    if (n.kind === "folder") {
      if (isFsId(n.id)) return head + ctx.e.folders.children(n.id).map((c) => `${c.kind === "folder" ? `${c.title}/` : c.title} (${c.kind}) · ${c.id}`).join("\n");
      return head + treeText(ctx.e.notes.list(), { root: n.id, depth: 2 });
    }
    if (n.kind === "page") return head + docToMarkdown(n.doc, n.local?.pageTitle || n.title);
    if (n.kind === "canvas") return head + JSON.stringify(listElements(n.scene!), null, 1);
    if (n.kind === "pdf") return head + (isFsId(n.id) ? `PDF on disk: ${n.local?.path ?? n.id}` : `PDF in the media: ${n.file}`);
    return head + (n.text ?? "");
  },
});

const editWhere = [
  { name: "under", type: "string" as const, description: "Pages: at the end of the section under this heading (before the next heading of its level or higher). Exact text, any case, or the start of it.", placeholder: "HEADING" },
  { name: "at", type: "number" as const, description: "Pages: before top-level block N (0 = the very top; `note read --blocks` numbers them). Files: before line N (1 = the first; `note read --lines`).", placeholder: "N" },
  { name: "top", type: "boolean" as const, description: "At the very top." },
];

/** What changed, to check without reading the whole page again. */
function changedBlocks(doc: DocNode, from: number, count: number, md: MdContext) {
  return blockList({ type: "doc", content: (doc.content ?? []).slice(from, from + count) }, md).map((b) => b.markdown).join("\n\n");
}

const pathOf = (ctx: Ctx, id: string) => notePaths(ctx.e.notes.list()).get(id);

/** A page or a text file (file, web file) to change in place. */
const editable = (ctx: Ctx) => {
  const n = resolveNote(ctx.e, ctx.args.note);
  if (n.kind === "page" || n.kind === "file" || n.kind === "web") return n;
  const hint = n.kind === "database" ? "use note db …" : n.kind === "kanban" ? "use note kanban …" : n.kind === "canvas" ? "use note canvas …" : n.kind === "folder" ? "a folder has no body; make a page in it" : "a PDF is its file";
  throw new CliError(`"${n.title}" is a ${n.kind}: ${hint}`);
};
const pageOf = (ctx: Ctx) => {
  const n = resolveNote(ctx.e, ctx.args.note);
  if (n.kind !== "page") throw new CliError(`"${n.title}" is a ${n.kind}; blocks are what pages are made of`);
  return n;
};

command({
  name: "note lecture",
  summary: "Send a transcript on stdin to the configured AI model and return editable lecture blocks for note append --json.",
  flags: [
    { name: "visuals", type: "boolean", description: "Include an Etudim diagram where useful." },
    { name: "visuals-only", type: "boolean", description: "Request a diagram without written notes." },
  ],
  examples: ["etude note lecture --visuals < transcript.txt"],
  output: "{ blocks, warnings }",
  async run(ctx) {
    const { agentFor } = await import("../../core/agent.ts");
    const visualsOnly = !!ctx.flags["visuals-only"];
    try {
      return await agentFor(ctx.e).lecture(ctx.stdin(), { summary: !visualsOnly, visuals: visualsOnly || !!ctx.flags.visuals });
    } catch (error) {
      throw agentError(error);
    }
  },
});

command({
  name: "note append",
  summary: "Add to a page or file without touching what's there: Markdown (or block JSON) to a page, text to a file or web file. At the end, at the top, under a heading or before a block or line.",
  description: "Pictures in the Markdown (`![a cat](~/Pictures/cat.png)`) are copied into the collection's media; [[Title]] links to the note of that title. For a block Markdown can't say (columns, a portal, coloured text), give its JSON with --json (`note block` prints real ones to copy).",
  args: [{ name: "note", description: "The page or file: id (or its start), exact title, or path (Folder/Page).", required: true }],
  flags: [
    { name: "md", type: "string", description: "What to add, as Markdown (a page) or plain text (a file). `-` reads stdin.", placeholder: "MARKDOWN" },
    { name: "md-file", type: "string", description: "Read what to add from a file.", placeholder: "PATH" },
    { name: "json", type: "string", description: "Pages: blocks to add as JSON (one node, a list of them or a doc). `-` reads stdin.", placeholder: "JSON" },
    ...editWhere,
  ],
  writes: true,
  dryRun: true,
  examples: ['etude note append "Journal/2026-11-08" --md "- [ ] Lab 2 · Q7"', 'etude note append Journal --under "TODO" --md-file todo.md', 'etude note append Journal --top --md "> [!note] read me first"', 'etude note append main.py --md "print(\'done\')"', 'etude note append Journal --json \'{"type":"callout","attrs":{"kind":"tip"},"content":[{"type":"paragraph","content":[{"type":"text","text":"hi"}]}]}\''],
  output: "{ id, title, path, at, added, markdown } for a page (markdown: the blocks added); { id, title, path, line } for a file",
  run(ctx) {
    const n = editable(ctx);
    const md = textInput(ctx, ctx.flags.md, ctx.flags["md-file"]);
    const json = ctx.flags.json === "-" ? ctx.stdin() : ctx.flags.json;
    if ((md === undefined) === (json === undefined)) throw new CliError("give --md (or --md-file) or --json");
    if ([ctx.flags.under !== undefined, ctx.flags.at !== undefined, !!ctx.flags.top].filter(Boolean).length > 1) throw new CliError("give one of --under, --at or --top");
    if (n.kind !== "page") {
      if (json !== undefined || ctx.flags.under !== undefined) throw new CliError(`"${n.title}" is a ${n.kind}: it takes plain text with --md, at the end, --top or --at LINE`);
      const r = insertText(n.content ?? "", md!, { at: ctx.flags.at, top: !!ctx.flags.top });
      const saved = saveNote(ctx, n, { content: r.content });
      return { id: saved.id, title: saved.title, path: resolvedPath(ctx.e, saved), line: r.line };
    }
    const mc = mdContext(ctx);
    const add = json !== undefined ? checkBlocks(parseJson(json, "--json")) : blocksFromMarkdown(md!, mc);
    const { doc, at } = insertBlocks(n.doc, add, { under: ctx.flags.under, at: ctx.flags.at, top: !!ctx.flags.top });
    const saved = saveNote(ctx, n, { doc });
    return { id: saved.id, title: saved.title, path: resolvedPath(ctx.e, saved), at, added: add.length, markdown: changedBlocks(saved.doc, at, add.length, mc) };
  },
});

command({
  name: "note patch",
  summary: "Replace a piece of a page or file, like find-and-replace: on a page's Markdown (what `note read` shows), only the blocks it touches change; on a file or web file, the exact text.",
  description:
    "`--old` must appear exactly once unless `--all`. On a page it can span several blocks (a heading and the list under it). Ticking a to-do is `--old \"- [ ] Lab 2\" --new \"- [x] Lab 2\"`; an empty `--new` removes the text. A block Markdown can't hold whole (a portal, columns, coloured text, a toggle) isn't rewritten: when the text sits inside one run of its text, it's swapped in place and the formatting stays; otherwise the change is refused unless `--force` (or change that block with `note block`).",
  args: [{ name: "note", description: "The page or file: id (or its start), exact title, or path (Folder/Page).", required: true }],
  flags: [
    { name: "old", type: "string", description: "The text to replace, as it reads in the page's Markdown or the file.", placeholder: "TEXT" },
    { name: "old-file", type: "string", description: "Read the text to replace from a file.", placeholder: "PATH" },
    { name: "new", type: "string", description: "What goes in its place (Markdown on a page). Empty to remove. `-` reads stdin.", placeholder: "TEXT" },
    { name: "new-file", type: "string", description: "Read what goes in its place from a file.", placeholder: "PATH" },
    { name: "all", type: "boolean", description: "Replace every place it appears." },
    { name: "force", type: "boolean", description: "Pages: rewrite blocks Markdown can't hold whole, losing what Markdown can't say." },
  ],
  writes: true,
  dryRun: true,
  examples: ['etude note patch Journal --old "- [ ] Networking - Lab 2" --new "- [x] Networking - Lab 2"', 'etude note patch "Main/Ideas" --old "teh" --new "the" --all', 'etude note patch main.py --old "range(10)" --new "range(n)"'],
  output: "page: { id, title, path, replaced, blocks, mode: markdown|text|mixed, notice?, markdown } (markdown: the blocks after the change; notice: when a block changed kind); file: { id, title, path, replaced, lines }",
  run(ctx) {
    const n = editable(ctx);
    const old = textInput(ctx, ctx.flags.old, ctx.flags["old-file"]);
    const neu = textInput(ctx, ctx.flags.new, ctx.flags["new-file"]);
    if (old === undefined) throw new CliError("give --old (the text to replace)");
    if (neu === undefined) throw new CliError('give --new (what goes in its place; "" removes it)');
    if (n.kind !== "page") {
      const r = patchText(n.content ?? "", old, neu, { all: !!ctx.flags.all });
      const saved = saveNote(ctx, n, { content: r.content });
      return { id: saved.id, title: saved.title, path: resolvedPath(ctx.e, saved), replaced: r.replaced, lines: r.lines };
    }
    const mc = mdContext(ctx);
    const r = patchDoc(n.doc, old, neu, { all: !!ctx.flags.all, force: !!ctx.flags.force, ctx: mc });
    const saved = saveNote(ctx, n, { doc: r.doc });
    const first = Math.min(...r.blocks);
    const grown = (saved.doc.content?.length ?? 0) - (n.doc.content?.length ?? 0);
    const span = Math.max(0, Math.max(...r.blocks) - first + 1 + grown);
    return { id: saved.id, title: saved.title, path: resolvedPath(ctx.e, saved), replaced: r.replaced, blocks: r.blocks, mode: r.mode, ...(r.notice ? { notice: r.notice } : {}), markdown: changedBlocks(saved.doc, first, span, mc) };
  },
});

command({
  name: "note block",
  summary: "One top-level block of a page as JSON (the editor's own node: columns, toggles, portals, colours and all), or change it: replace it with JSON or Markdown, move it, or delete it.",
  description:
    "Blocks are numbered from 0 as `note read --blocks` shows them. Without a change it prints the block, which is the way to see how a column layout, a callout, a coloured run or an embed is written before making one. `--to N` moves it (with `--count` the blocks after it too) to sit before block N of the page as it is now.",
  args: [
    { name: "note", description: "The page: id (or its start), exact title, or path (Folder/Page).", required: true },
    { name: "n", description: "The block's number (0 = first).", required: true },
  ],
  flags: [
    { name: "set", type: "string", description: "Replace it with this JSON (one node, or a list to put several in its place). `-` reads stdin.", placeholder: "JSON" },
    { name: "md", type: "string", description: "Replace it with this Markdown. `-` reads stdin.", placeholder: "MARKDOWN" },
    { name: "to", type: "number", description: "Move it before block N (the page's length moves it to the end).", placeholder: "N" },
    { name: "delete", type: "boolean", description: "Delete it." },
    { name: "count", type: "number", description: "With --to or --delete: this many blocks from N.", placeholder: "K" },
  ],
  writes: true,
  dryRun: true,
  examples: ['etude note block Journal 3', 'etude note block Journal 3 --to 0', 'etude note block Journal 5 --delete --count 2', "etude note block Journal 2 --set -  < block.json"],
  output: "the block's JSON; after a change { id, title, path, blocks: [{ n, type, markdown }] } (the page's blocks around it)",
  run(ctx) {
    const n = pageOf(ctx);
    const i = Number(ctx.args.n);
    if (!Number.isInteger(i)) throw new CliError("<n> is a block number");
    const set = ctx.flags.set === "-" ? ctx.stdin() : ctx.flags.set;
    const md = ctx.flags.md === "-" ? ctx.stdin() : ctx.flags.md;
    const ops = [set !== undefined, md !== undefined, ctx.flags.to !== undefined, !!ctx.flags.delete].filter(Boolean).length;
    if (!ops) return getBlock(n.doc, i);
    if (ops > 1) throw new CliError("give one of --set, --md, --to or --delete");
    const mc = mdContext(ctx);
    const count = ctx.flags.count ?? 1;
    let doc;
    let around = i;
    if (set !== undefined) doc = setBlock(n.doc, i, checkBlocks(parseJson(set, "--set")));
    else if (md !== undefined) doc = setBlock(n.doc, i, md.trim() ? blocksFromMarkdown(md, mc) : [{ type: "paragraph" }]);
    else if (ctx.flags.delete) doc = deleteBlocks(n.doc, i, count);
    else {
      doc = moveBlocks(n.doc, i, ctx.flags.to, count);
      around = ctx.flags.to > i ? ctx.flags.to - count : ctx.flags.to;
    }
    const saved = saveNote(ctx, n, { doc });
    const from = Math.max(0, around - 1);
    const list = blockList(saved.doc, mc).slice(from, from + count + 2).map(({ n, type, markdown }) => ({ n, type, markdown }));
    return { id: saved.id, title: saved.title, path: resolvedPath(ctx.e, saved), blocks: list };
  },
});

// ---------------------------------------------------------------- canvas elements

const canvasOf = (ctx: Ctx, ref = ctx.args.canvas) => {
  const n = resolveNote(ctx.e, ref);
  if (n.kind !== "canvas") throw new CliError(`"${n.title}" is a ${n.kind}, not a canvas`);
  return n;
};

const elementFlags = [
  { name: "x", type: "number" as const, description: "Left edge (canvas units; the canvas grows to fit).", placeholder: "N" },
  { name: "y", type: "number" as const, description: "Top edge.", placeholder: "N" },
  { name: "width", type: "number" as const, description: "Width.", placeholder: "N" },
  { name: "height", type: "number" as const, description: "Height.", placeholder: "N" },
  { name: "text", type: "string" as const, description: "A text element's words, or the label inside a shape or on an arrow (a frame's name). `-` reads stdin." },
  { name: "color", type: "string" as const, description: "Line and text colour: #rrggbb or black, gray, red, pink, grape, violet, indigo, blue, cyan, teal, green, lime, yellow, orange." },
  { name: "background", type: "string" as const, description: "Fill: #rrggbb, transparent, or a name (the toolbar's light shade of it)." },
  { name: "fill", type: "string" as const, description: "solid, hachure, cross-hatch or zigzag." },
  { name: "stroke-width", type: "number" as const, description: "Line width (1 thin, 2, 4 bold).", placeholder: "N" },
  { name: "stroke-style", type: "string" as const, description: "solid, dashed or dotted." },
  { name: "roughness", type: "number" as const, description: "0 clean lines, 1 hand-drawn, 2 sketchy.", placeholder: "N" },
  { name: "opacity", type: "number" as const, description: "0 to 100.", placeholder: "N" },
  { name: "font-size", type: "number" as const, description: "Text size (20 by default).", placeholder: "N" },
  { name: "font", type: "string" as const, description: "hand, normal or code." },
  { name: "align", type: "string" as const, description: "left, center or right." },
  { name: "from", type: "string" as const, description: "Arrows and lines: start at this element (it follows when the element moves).", placeholder: "ID" },
  { name: "to", type: "string" as const, description: "Arrows and lines: end at this element.", placeholder: "ID" },
  { name: "points", type: "string" as const, description: "Arrows and lines: the points it runs through, relative to x,y, as JSON ([[0,0],[120,40],[200,0]]).", placeholder: "JSON" },
  { name: "head", type: "string" as const, description: "Arrows: arrow, triangle, dot, bar, or none." },
  { name: "link", type: "string" as const, description: "A link it opens (a URL)." },
  { name: "frame", type: "string" as const, description: "Put it inside this frame (id); empty to take it out.", placeholder: "ID" },
];

function specOf(ctx: Ctx): ElementSpec {
  const f = ctx.flags;
  const text = f.text === "-" ? ctx.stdin() : f.text;
  const raw: unknown = f.points !== undefined ? parseJson(f.points, "--points") : undefined;
  const pair = (p: unknown): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  if (raw !== undefined && (!Array.isArray(raw) || !raw.every(pair))) throw new CliError("points is a list of [x, y] pairs, two or more", "validation");
  const points: ElementSpec["points"] = raw;
  return {
    x: f.x, y: f.y, width: f.width, height: f.height, text, color: f.color, background: f.background, fill: f.fill, strokeWidth: f["stroke-width"], strokeStyle: f["stroke-style"],
    roughness: f.roughness, opacity: f.opacity, fontSize: f["font-size"], font: f.font, align: f.align, from: f.from, to: f.to, points, head: f.head, link: f.link, frame: f.frame,
  };
}
function clean<T extends object>(o: T): T {
  for (const key in o) if (o[key] === undefined) delete o[key];
  return o;
}

command({
  name: "note canvas",
  summary: "Every element on a canvas, back to front: id, type, box (x, y, width, height), its words (or its label), what an arrow connects, colours.",
  args: [{ name: "canvas", description: "The canvas: id (or its start), exact title, or path.", required: true }],
  examples: ['etude note canvas "Study loop · canvas"'],
  output: "array of { id, type, x, y, width, height, text?, from?, to?, color?, background?, frame?, link? }",
  run: (ctx) => listElements(canvasOf(ctx).scene!),
});

command({
  name: "note canvas add",
  summary: "Draw on a canvas: a rectangle, ellipse, diamond, text, arrow, line, picture or frame. Shapes take a label with --text; arrows connect two elements with --from and --to.",
  args: [
    { name: "canvas", description: "The canvas: id (or its start), exact title, or path.", required: true },
    { name: "type", description: "rectangle, ellipse, diamond, text, arrow, line, image or frame.", required: true },
  ],
  flags: [...elementFlags, { name: "file", type: "string", description: "A picture (image): this file, copied into the collection's media.", placeholder: "PATH" }],
  writes: true,
  dryRun: true,
  examples: ['etude note canvas add Board rectangle --x 0 --y 0 --text "Encode" --background blue', 'etude note canvas add Board arrow --from k3Fh2 --to Qp81a --text "retrieve"', 'etude note canvas add Board text --x 0 --y -60 --text "The study loop" --font-size 28', "etude note canvas add Board image --file diagram.png --x 300 --y 0"],
  output: "{ id, label?, element } (element: the new one, as `note canvas list` shows it)",
  run(ctx) {
    const n = canvasOf(ctx);
    const spec = specOf(ctx);
    if (ctx.flags.file !== undefined) {
      if (ctx.args.type !== "image") throw new CliError("--file is for a picture (type image)");
      const m = ctx.e.importMedia(ctx.flags.file, { dryRun: ctx.dry });
      if (m.kind !== "image") throw new CliError(`${ctx.flags.file} isn't a picture`);
      let size = null;
      try {
        size = imageSize(readFileSync(ctx.flags.file.replace(/^~(?=\/)/, process.env.HOME ?? "~")));
      } catch {}
      spec.image = { media: m.file, mimeType: m.mime, ...(size ?? {}) };
    }
    const r = addElement(n.scene!, ctx.args.type, clean(spec));
    const saved = saveNote(ctx, n, { scene: r.scene });
    return { id: r.id, ...(r.label ? { label: r.label } : {}), element: listElements(saved.scene!).find((e) => e.id === r.id) };
  },
});

command({
  name: "note canvas edit",
  summary: "Change an element: its words, colours, size, place (--x/--y, or --dx/--dy to nudge), ends (arrows), or bring it to the front or send it to the back. A shape's label and the arrows tied to it follow.",
  args: [
    { name: "canvas", description: "The canvas: id (or its start), exact title, or path.", required: true },
    { name: "element", description: "The element's id (or its first 4+ characters), from `note canvas list`.", required: true },
  ],
  flags: [...elementFlags, { name: "dx", type: "number", description: "Move it right by this much (negative: left).", placeholder: "N" }, { name: "dy", type: "number", description: "Move it down by this much.", placeholder: "N" }, { name: "front", type: "boolean", description: "Bring it in front of everything." }, { name: "back", type: "boolean", description: "Send it behind everything." }],
  writes: true,
  dryRun: true,
  examples: ['etude note canvas edit Board k3Fh2 --text "Encode (week 1)"', "etude note canvas edit Board k3Fh2 --dx 120 --background green", "etude note canvas edit Board Qp81a --front"],
  output: "{ id, element }",
  run(ctx) {
    const n = canvasOf(ctx);
    if (ctx.flags.front && ctx.flags.back) throw new CliError("--front or --back, not both");
    const patch = clean<ElementPatch>({ ...specOf(ctx), dx: ctx.flags.dx, dy: ctx.flags.dy, order: ctx.flags.front ? "front" : ctx.flags.back ? "back" : undefined });
    if (!Object.keys(patch).length) throw new CliError("nothing to change: give --text, --x, --dx, --color, --background, --front … (see --help)");
    const r = editElement(n.scene!, ctx.args.element, patch);
    const saved = saveNote(ctx, n, { scene: r.scene });
    return { id: r.id, element: listElements(saved.scene!).find((e) => e.id === r.id) };
  },
});

command({
  name: "note canvas delete",
  summary: "Remove elements from a canvas, with their labels; arrows that pointed at them stay, let go.",
  args: [
    { name: "canvas", description: "The canvas: id (or its start), exact title, or path.", required: true },
    { name: "elements", description: "Element ids (or their first 4+ characters).", required: true, variadic: true },
  ],
  writes: true,
  dryRun: true,
  examples: ["etude note canvas delete Board k3Fh2 Qp81a"],
  output: "{ removed: [ids] }",
  run(ctx) {
    const n = canvasOf(ctx);
    const r = deleteElements(n.scene!, ctx.args.elements);
    saveNote(ctx, n, { scene: r.scene });
    return { removed: r.removed };
  },
});

command({
  name: "note canvas batch",
  summary: "Apply a JSON list of add, edit and delete operations to a canvas in one save (`as` on add sets a local alias usable in from/to/element).",
  args: [{ name: "canvas", description: "The canvas: id (or its start), exact title, or path (collection or fs:).", required: true }],
  flags: [{ name: "ops", type: "string", description: "JSON array of { action: 'add' | 'edit' | 'delete', ... }. `-` reads stdin.", placeholder: "JSON" }],
  writes: true,
  dryRun: true,
  examples: ['etude note canvas batch Board --ops \'[{"action":"add","type":"ellipse","as":"a","x":0,"y":0,"text":"A"},{"action":"add","type":"ellipse","as":"b","x":200,"y":0,"text":"B"},{"action":"add","type":"line","from":"a","to":"b"}]\''],
  output: "{ results, elements }",
  run(ctx) {
    const n = canvasOf(ctx);
    const raw = ctx.flags.ops === "-" ? ctx.stdin() : ctx.flags.ops;
    if (raw === undefined) throw new CliError("give --ops (JSON array, or `-` for stdin)");
    const ops = parseJson(raw, "--ops");
    const r = applyCanvasOps(n.scene!, ops);
    const saved = saveNote(ctx, n, { scene: r.scene });
    return { results: r.results, elements: listElements(saved.scene!) };
  },
});

command({
  name: "note portal",
  summary: "Open a portal in a page: a window onto a web file (live), a canvas, a kanban board or a database, at the end of the page or at --at. Edits to the note show through every portal to it.",
  args: [
    { name: "note", description: "The web file, canvas, kanban board or database: id (or its start), exact title, or path.", required: true },
    { name: "page", description: "The page the portal goes in: id (or its start), exact title, or path.", required: true },
  ],
  flags: [
    { name: "at", type: "string", description: "Put the portal before the page's top-level block number N (0 = at the very top). The end by default.", placeholder: "N" },
    { name: "height", type: "string", description: "The portal's height in px (80 to 4000). A web file sizes itself to its content by default.", placeholder: "PX" },
  ],
  writes: true,
  dryRun: true,
  examples: ['etude note portal "Term timeline" "Journal"', 'etude note portal "Term timeline" "Journal" --at 0'],
  output: "the page after the change, as `note show` prints it",
  run(ctx) {
    const target = resolveNote(ctx.e, ctx.args.note);
    const page = resolveNote(ctx.e, ctx.args.page);
    const at = ctx.flags.at === undefined ? undefined : Number(ctx.flags.at);
    if (at !== undefined && !Number.isInteger(at)) throw new CliError("--at is a whole number");
    const height = ctx.flags.height === undefined ? undefined : Number(ctx.flags.height);
    if (!isFsId(page.id) && !isFsId(target.id)) return ctx.e.notes.portal(page.id, target.id, { at, height });
    if (page.kind !== "page") throw new CliError("only a page can hold a portal");
    if (target.kind !== "web" && target.kind !== "canvas" && target.kind !== "kanban" && target.kind !== "database") throw new CliError("a portal opens onto a web file, a canvas, a kanban board or a database (pages are linked with [[links]])");
    if (target.archived) throw new CliError(`"${target.title}" is archived`);
    if (target.id === page.id) throw new CliError("a page can't hold a portal to itself");
    const attrs: Record<string, unknown> = { id: target.id, title: target.title };
    if (height !== undefined) {
      const h = Math.round(height);
      if (!(h >= 80 && h <= 4000)) throw new CliError("height is 80 to 4000 px");
      attrs.height = h;
    }
    const block = { type: target.kind === "web" ? "portal" : target.kind === "kanban" ? "kanbanEmbed" : target.kind === "database" ? "databaseEmbed" : "canvasEmbed", attrs };
    const content = [...(page.doc?.content ?? [])];
    const pos = at === undefined ? content.length : Math.max(0, Math.min(content.length, Math.floor(at)));
    content.splice(pos, 0, block);
    return saveNote(ctx, page, { doc: { ...page.doc, content } });
  },
});

command({
  name: "note move",
  summary: "Put a page inside another page, or at the top level with --top.",
  args: [
    { name: "note", description: "The note to move: id (or its start), exact title, or path.", required: true },
    { name: "parent", description: "The folder or page it goes into (id, title or path). Leave out with --top." },
  ],
  flags: [{ name: "top", type: "boolean", description: "Make it a top-level page." }, { name: "index", type: "number", description: "Place among its new siblings, 0 first. Default: last." }],
  writes: true,
  dryRun: true,
  output: "the moved page",
  run(ctx) {
    if (!ctx.flags.top && !ctx.args.parent) throw new CliError("give a parent page, or --top");
    if (ctx.flags.top && ctx.args.parent) throw new CliError("give a parent or --top, not both");
    const n = ctx.e.notes.resolve(ctx.args.note);
    const parent = ctx.flags.top ? null : ctx.e.notes.resolve(ctx.args.parent).id;
    return ctx.e.notes.move(n.id, parent, ctx.flags.index ?? undefined);
  },
});

for (const archived of [true, false]) {
  command({
    name: archived ? "note archive" : "note unarchive",
    summary: archived ? "Archive a page and the pages inside it. Nothing is deleted." : "Bring an archived page back, with the pages inside it.",
    args: [{ name: "note", description: "Id (or its start), exact title, or path (Folder/Page).", required: true }],
    writes: true,
    dryRun: true,
    output: "{ ids, archived }",
    run(ctx) {
      const id = archived ? ctx.e.notes.resolve(ctx.args.note).id : ctx.args.note;
      return ctx.e.notes.setArchived(id, archived);
    },
  });
}

command({
  name: "note delete",
  summary: "Delete a page for good, with every page inside it.",
  args: [{ name: "note", description: "Id (or its start), exact title, or path (Folder/Page).", required: true }],
  writes: true,
  dryRun: true,
  confirm: true,
  output: "{ ids }",
  run(ctx) {
    const n = resolveNote(ctx.e, ctx.args.note);
    if (isFsId(n.id)) return ctx.dry ? { ids: [n.id], archived: true } : ctx.e.folders.trash(n.id);
    return ctx.e.notes.delete(n.id);
  },
});

command({
  name: "note search",
  summary: "Pages whose title or text has every word, title matches first.",
  args: [{ name: "query", description: "Words to look for.", required: true, variadic: true }],
  flags: [{ name: "limit", type: "number", description: "At most this many.", default: 20 }],
  output: "array of { id, title, …, snippet }",
  run(ctx) {
    const q = Array.isArray(ctx.args.query) ? ctx.args.query.join(" ") : String(ctx.args.query);
    return ctx.e.notes.search(q, ctx.flags.limit ?? 20);
  },
});

const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;

command({
  name: "note import",
  summary: "Import markdown files or a whole folder (an Obsidian vault) as pages, PDFs as PDF notes, code and text files (.py, .tex, …) as files, and .excalidraw drawings as canvases.",
  description:
    "Each markdown file becomes a page and each folder a page holding its files, so a vault keeps its shape. [[Links]] (with |alias and #heading), relative .md links and ![[image]] embeds are understood; images found in the folder are stored in the collection's media. A folder note (Folder/Folder.md) becomes the folder's own page. Hidden folders (.obsidian, .trash) are skipped. A .excalidraw file given on its own becomes a canvas, with its pictures stored in the media. Each PDF (on its own or in a folder) becomes a PDF note that opens as the document. Code, LaTeX and other text files (.py, .tex, .js, .json, …) become files: kept exactly as written and opened in a plain editor.",
  args: [{ name: "paths", description: "Markdown files or folders.", required: true, variadic: true }],
  flags: [{ name: "parent", type: "string", description: "Put the imported pages inside this page (id or exact title)." }],
  writes: true,
  dryRun: true,
  examples: ["etude note import ~/vault", 'etude note import week1.md week2.md --parent "Algorithms"', "etude note import board.excalidraw"],
  output: "{ pages, folders, files, links, unresolved, pdfs, root, ids, media, canvases }",
  run(ctx) {
    const files: { path: string; text: string }[] = [];
    const images: { rel: string; abs: string }[] = [];
    const pdfFiles: { rel: string; abs: string }[] = [];
    const all = (Array.isArray(ctx.args.paths) ? ctx.args.paths : [ctx.args.paths]).map((p: string) => resolve(p));
    const drawings = all.filter((p: string) => /\.excalidraw(\.json)?$/i.test(p));
    const paths = all.filter((p: string) => !drawings.includes(p));
    const parentFor = () => (ctx.flags.parent ? ctx.e.notes.resolve(ctx.flags.parent).id : null);
    const canvases: string[] = [];
    for (const d of drawings) {
      if (!existsSync(d)) throw new CliError(`no such file: ${d}`, "not_found");
      const raw = parseJson(readFileSync(d, "utf8"), basename(d));
      const title = basename(d).replace(/\.excalidraw(\.json)?$/i, "");
      canvases.push(importDrawing(ctx.e, raw, ctx.dry, scene => ctx.e.notes.create({ title, parentId: parentFor(), kind: "canvas", scene }).id));
    }
    if (!paths.length) return { pages: 0, folders: 0, files: 0, links: 0, unresolved: 0, pdfs: 0, root: null, ids: [], media: 0, canvases };
    for (const p of paths) {
      if (!existsSync(p)) throw new CliError(`no such file or folder: ${p}`, "not_found");
      if (statSync(p).isDirectory()) {
        const base = basename(p);
        const root = realpathSync(p);
        const ancestors = new Set<string>();
        const walk = (dir: string) => {
          const canonical = realpathSync(dir);
          if (ancestors.has(canonical)) return;
          ancestors.add(canonical);
          for (const name of readdirSync(dir)) {
            if (name.startsWith(".")) continue;
            const abs = join(dir, name);
            const rel = join(base, relative(p, abs)).replace(/\\/g, "/");
            let stat = lstatSync(abs);
            if (stat.isSymbolicLink()) {
              if (!existsSync(abs)) continue;
              const target = relative(root, realpathSync(abs));
              if (target === ".." || target.startsWith(".." + sep) || isAbsolute(target)) continue;
              stat = statSync(abs);
            }
            if (stat.isDirectory()) walk(abs);
            else if (!stat.isFile()) continue;
            else if (/\.(md|markdown)$/i.test(name) || isTextFile(name)) files.push({ path: rel, text: readFileSync(abs, "utf8") });
            else if (IMAGE.test(name)) images.push({ rel: relative(p, abs).replace(/\\/g, "/"), abs });
            else if (/\.pdf$/i.test(name)) pdfFiles.push({ rel, abs });
          }
          ancestors.delete(canonical);
        };
        walk(p);
      } else if (/\.pdf$/i.test(p)) pdfFiles.push({ rel: basename(p), abs: p });
      else files.push({ path: basename(p), text: readFileSync(p, "utf8") });
    }
    const media: Record<string, string> = {};
    let stored = 0;
    for (const im of images) {
      const m = ctx.e.storeMedia(basename(im.abs), readFileSync(im.abs), { dryRun: ctx.dry });
      media[im.rel] = m.url;
      media[basename(im.abs)] ??= m.url;
      stored++;
    }
    const pdfs = pdfFiles.map((f) => ({ path: f.rel, file: ctx.e.storeMedia(basename(f.abs), readFileSync(f.abs), { dryRun: ctx.dry }).url }));
    const parentId = parentFor();
    return { ...ctx.e.notes.importMarkdown(files, { parentId, media, pdfs }), media: stored, canvases };
  },
});

command({
  name: "note import-notion",
  summary: "Import a Notion Markdown & CSV ZIP into the Notebook.",
  description: "In Notion, export as Markdown & CSV with subpages and all files included. Etude rebuilds pages, databases, row bodies, relations and media. Use --dry-run to preview the contents and warnings without adding notes or files.",
  args: [{ name: "file", description: "The exported .zip file, or - for base64-encoded ZIP bytes on stdin.", required: true }],
  flags: [{ name: "parent", type: "string", description: "Destination in the collection (note id, title or path)." }],
  writes: true,
  dryRun: "self",
  examples: ["etude note import-notion workspace.zip --dry-run --json", 'etude note import-notion workspace.zip --parent "Research"'],
  output: "{ rootId, createdIds, stats, warnings } (with dryRun: true for a preview)",
  async run(ctx) {
    const file = ctx.args.file;
    const tooLarge = `Notion exports must be ${NOTION_MAX_UPLOAD / 1024 ** 2} MiB or smaller`;
    let bytes: Buffer;
    if (file === "-") {
      const encoded = ctx.stdin().replace(/\s/g, "");
      if (Buffer.byteLength(encoded, "base64") > NOTION_MAX_UPLOAD) throw new CliError(tooLarge, "validation");
      if (encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
        throw new CliError("pass the Notion ZIP as base64 on stdin", "validation");
      bytes = Buffer.from(encoded, "base64");
    } else {
      const { statSync, readFileSync } = await import("node:fs");
      const stat = statSync(file, { throwIfNoEntry: false });
      if (!stat) throw new CliError(`no such file: ${file}`, "not_found");
      if (!stat.isFile()) throw new CliError("choose a Notion ZIP file", "validation");
      if (stat.size > NOTION_MAX_UPLOAD) throw new CliError(tooLarge, "validation");
      bytes = readFileSync(file);
    }
    const parentId = ctx.flags.parent ? ctx.e.notes.resolve(ctx.flags.parent).id : null;
    const result = ctx.e.importNotionZip(bytes, { parentId, dryRun: ctx.dry });
    return ctx.dry ? { ...result, dryRun: true } : result;
  },
});

command({
  name: "note tutorial",
  summary: "Add the Notes tutorial: a folder of pages that shows what Notes can do, each with a short Try it yourself, and the deck Notes::Notes showcase with its cards.",
  description:
    "Adds the examples on request or returns the existing tutorial's folder and start page. Opening Notes never imports examples.",
  flags: [{ name: "if-new", type: "boolean", description: "Legacy automatic request; does nothing. Omit this flag to add examples." }],
  writes: true,
  dryRun: "self",
  examples: ["etude note tutorial", "etude note tutorial --if-new"],
  output: "{ added, reason?: seen|exists, root, start, notes, items }",
  async run(ctx) {
    const { addNotesTutorial } = await import("../../core/notes-tutorial.ts");
    return addNotesTutorial(ctx.e, { ifNew: !!ctx.flags["if-new"], dryRun: ctx.dry });
  },
});

command({
  name: "note export",
  summary: "A page as Markdown (with [[links]]) or as a standalone HTML file; a canvas as a .excalidraw file; a kanban board as Markdown Obsidian's Kanban plugin opens; a file as its own text.",
  args: [{ name: "note", description: "Id (or its start), exact title, or path (Folder/Page).", required: true }],
  flags: [
    { name: "format", type: "string", values: ["md", "html"], default: "md", description: "md or html (a canvas is always .excalidraw)." },
    { name: "output", short: "o", type: "string", description: "Write to this file instead of stdout.", placeholder: "PATH" },
  ],
  writes: true,
  output: "the page's text (or { file } with -o)",
  async run(ctx) {
    const { docToHtml, docToMarkdown } = await import("../../core/notes-md.ts");
    const n = ctx.e.notes.resolve(ctx.args.note);
    const { sceneToExcalidraw } = await import("../../core/notes.ts");
    const { boardToMarkdown } = await import("../../core/kanban.ts");
    const out = n.kind === "database" ? ctx.e.databases.export(n.id, "md") : n.kind === "file" || n.kind === "web" ? (n.content ?? "") : n.kind === "kanban" ? boardToMarkdown(n.board!, (d) => docToMarkdown(d)) : n.kind === "canvas" ? JSON.stringify(sceneToExcalidraw(n.scene!, (m) => ctx.e.readMediaFile(m)), null, 2) : ctx.flags.format === "html" ? docToHtml(n.doc, n.title) : docToMarkdown(n.doc, n.title);
    if (ctx.flags.output) {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(ctx.flags.output, out);
      return { file: ctx.flags.output };
    }
    return out;
  },
});

command({
  name: "note pin",
  summary: "Pin a page to the start page (a New tab in Notes). Pins show in the order they were made.",
  args: [{ name: "note", description: "Id (or its start), exact title, or path (Folder/Page).", required: true }],
  writes: true,
  examples: ['etude note pin "Graphics"'],
  output: "{ id, title, …, pinned }",
  run(ctx) {
    return ctx.e.notes.pin(ctx.e.notes.resolve(ctx.args.note).id);
  },
});

command({
  name: "note unpin",
  summary: "Take a page off the start page.",
  args: [{ name: "note", description: "Id (or its start), exact title, or path (Folder/Page).", required: true }],
  writes: true,
  output: "{ id, title, …, pinned: null }",
  run(ctx) {
    return ctx.e.notes.unpin(ctx.e.notes.resolve(ctx.args.note).id);
  },
});

command({
  name: "note pinned",
  summary: "The pages pinned to the start page, in pin order (archived ones left out).",
  output: "array of { id, title, …, pinned }",
  run(ctx) {
    return ctx.e.notes.pinnedList();
  },
});

command({
  name: "note recent",
  summary: "What the app opened last, newest first: the start page's Jump back in (folders left out).",
  flags: [{ name: "limit", type: "number", description: "At most this many.", default: 10 }],
  output: "array of { id, title, …, opened }",
  run(ctx) {
    return ctx.e.notes.recent(ctx.flags.limit ?? 10);
  },
});

command({
  name: "note graph",
  summary: "Every page as a point and every [[link]] between pages as a line (what the graph view draws).",
  output: "{ nodes: [{ id, kind, title, icon, parentId, links, created, tags }], links: [{ from, to, kind: link|parent }] }",
  run(ctx) {
    return ctx.e.notes.graph();
  },
});

command({
  name: "note backlinks",
  summary: "The pages that link to a page.",
  args: [{ name: "note", description: "Id (or its start), exact title, or path (Folder/Page).", required: true }],
  output: "array of { id, title, …, snippet }",
  run(ctx) {
    return ctx.e.notes.backlinks(ctx.e.notes.resolve(ctx.args.note).id);
  },
});

// ---------------------------------------------------------------- kanban boards

const boardOf = (ctx: Ctx) => {
  const n = resolveNote(ctx.e, ctx.args.board);
  if (n.kind !== "kanban" || !n.board) throw new CliError(`"${n.title}" isn't a kanban board`);
  return { ...n, board: n.board };
};
const dueOf = (v: unknown): string | null | undefined => {
  if (v === undefined) return undefined;
  const s = String(v).trim().toLowerCase();
  if (s === "" || s === "none") return null;
  if (s === "today") return localDayKey(new Date());
  if (s === "tomorrow") return addDays(localDayKey(new Date()), 1);
  if (!isValidDay(s)) throw new CliError("--due is a day: YYYY-MM-DD, today, tomorrow or none");
  return s;
};
const cardFlags = [
  { name: "due", type: "string" as const, description: "Due day: YYYY-MM-DD, today, tomorrow, or none to clear it.", placeholder: "DAY" },
  { name: "label", type: "string" as const, multiple: true, description: "A label by name (made if the board doesn't have it; name:colour picks its colour). Repeat for more.", placeholder: "NAME" },
  { name: "cover", type: "string" as const, description: "A colour across the top: grey, red, orange, gold, green, teal, blue, purple, pink, or none.", placeholder: "COLOUR" },
  { name: "text", type: "string" as const, description: "The card's page as plain text: one paragraph per line, `# ` headings, `- ` bullets, `- [ ] ` to-dos (they show as n/m on the card). `-` reads stdin." },
  { name: "md", type: "string" as const, description: "The card's page as Markdown (headings, - [ ] to-dos, tables, pictures, [[links]]). `-` reads stdin.", placeholder: "MARKDOWN" },
  { name: "doc", type: "string" as const, description: "The card's page as a document tree (ProseMirror JSON). `-` reads stdin." },
];
const cardDoc = (ctx: Ctx): DocNode | undefined => {
  const text = textInput(ctx, ctx.flags.text, undefined);
  const md = textInput(ctx, ctx.flags.md, undefined);
  const raw = ctx.flags.doc === "-" ? ctx.stdin() : ctx.flags.doc;
  if ([text, md, raw].filter((x) => x !== undefined).length > 1) throw new CliError("give one of --md, --text or --doc");
  if (md !== undefined) return { type: "doc", content: md.trim() ? blocksFromMarkdown(md, mdContext(ctx)) : [{ type: "paragraph" }] };
  return raw !== undefined ? checkDoc(parseJson(raw, "--doc")) : text !== undefined ? docFromText(text) : undefined;
};
const coverOf = (v: unknown) => (v === undefined ? undefined : String(v) === "none" ? null : String(v));
/** The board in short: each column with its cards, for reading at a glance. */
function boardBrief(n: Note) {
  const b = n.board;
  if (!b) throw new CliError(`"${n.title}" isn't a kanban board`);
  const label = new Map(b.labels.map((l) => [l.id, l.name]));
  const doneOf = (doc: DocNode) => {
    let all = 0, done = 0;
    const walk = (x: DocNode) => {
      if (x.type === "taskItem") {
        all++;
        if (x.attrs?.checked) done++;
      }
      x.content?.forEach(walk);
    };
    walk(doc);
    return all ? `${done}/${all}` : undefined;
  };
  return {
    id: n.id,
    title: n.title,
    columns: b.columns.map((c) => ({
      id: c.id, name: c.name, ...(c.limit ? { limit: c.limit } : {}), ...(c.done ? { done: true } : {}),
      cards: c.cards.map((k: string) => { const x = b.cards[k]; return { id: x.id, title: x.title, ...(x.due ? { due: x.due } : {}), ...(x.labels.length ? { labels: x.labels.map((l: string) => label.get(l)) } : {}), ...(doneOf(x.doc) ? { todos: doneOf(x.doc) } : {}) }; }),
    })),
    ...(b.archived.length ? { archived: b.archived.length } : {}),
  };
}

command({
  name: "note kanban",
  summary: "A kanban board at a glance: each column with its cards (id, title, due day, labels, to-dos done).",
  args: [{ name: "board", description: "The board: id (or its start), exact title, or path.", required: true }],
  flags: [{ name: "full", type: "boolean", description: "The whole board: every card's page, labels, colours, archived cards." }],
  examples: ['etude note kanban "Sprint"', 'etude note kanban "Sprint" --full'],
  output: "{ id, title, columns: [{ id, name, limit?, done?, cards: [{ id, title, due?, labels?, todos? }] }], archived? } (or the note with its board, with --full)",
  run(ctx) {
    const n = boardOf(ctx);
    return ctx.flags.full ? n : boardBrief(n);
  },
});

command({
  name: "note kanban add",
  summary: "Add a card to a board: at the end of a column (the first by default), with a due day, labels, a cover and a page.",
  args: [
    { name: "board", description: "The board: id (or its start), exact title, or path.", required: true },
    { name: "title", description: "The card's title.", required: true },
  ],
  flags: [{ name: "column", type: "string", description: "The column: its name, id or number (1 = first).", placeholder: "COLUMN" }, { name: "at", type: "number", description: "Its place in the column (0 = top). The bottom by default.", placeholder: "N" }, ...cardFlags],
  writes: true,
  dryRun: true,
  examples: ['etude note kanban add "Sprint" "Lab 2 · DNS" --column Doing --due 2026-11-08 --label "Networking:blue" --text "- [ ] traces\\n- [ ] Q1–Q9"'],
  output: "{ card, column, board } (the board in short)",
  run(ctx) {
    const n = boardOf(ctx);
    const { board, card } = addCard(n.board, ctx.flags.column, { title: ctx.args.title, due: dueOf(ctx.flags.due) ?? null, labels: ctx.flags.label, cover: coverOf(ctx.flags.cover) ?? null, doc: cardDoc(ctx), at: ctx.flags.at });
    if (ctx.dry) return { card, column: board.columns.find((c) => c.cards.includes(card.id))!.name, board: boardBrief({ ...n, board }) };
    const saved = saveNote(ctx, n, { board });
    return { card: saved.board!.cards[card.id], column: saved.board!.columns.find((c) => c.cards.includes(card.id))!.name, board: boardBrief(saved) };
  },
});

command({
  name: "note kanban move",
  summary: "Move a card to a column (and a place in it); an archived card comes back this way too.",
  args: [
    { name: "board", description: "The board: id (or its start), exact title, or path.", required: true },
    { name: "card", description: "The card: id, or its exact title.", required: true },
    { name: "column", description: "The column: its name, id or number (1 = first).", required: true },
  ],
  flags: [{ name: "at", type: "number", description: "Its place in the column (0 = top). The bottom by default.", placeholder: "N" }],
  writes: true,
  dryRun: true,
  examples: ['etude note kanban move "Sprint" "Lab 2 · DNS" Done', 'etude note kanban move "Sprint" a1b2c3d4 2 --at 0'],
  output: "the board in short, as `note kanban` prints it",
  run(ctx) {
    const n = boardOf(ctx);
    const board = moveCard(n.board, ctx.args.card, ctx.args.column, ctx.flags.at);
    return boardBrief(saveNote(ctx, n, { board }));
  },
});

command({
  name: "note kanban edit",
  summary: "Change a card: its title, due day, labels, cover or page.",
  args: [
    { name: "board", description: "The board: id (or its start), exact title, or path.", required: true },
    { name: "card", description: "The card: id, or its exact title.", required: true },
  ],
  flags: [
    { name: "title", type: "string", description: "New title." },
    { name: "no-labels", type: "boolean", description: "Take every label off." },
    ...cardFlags,
    { name: "old", type: "string", description: "Find-and-replace in the card's page: the text to replace, as `note kanban card` shows it (with --new).", placeholder: "TEXT" },
    { name: "new", type: "string", description: "What goes in place of --old (Markdown; empty removes it).", placeholder: "TEXT" },
    { name: "all", type: "boolean", description: "With --old: every place it appears." },
    { name: "append", type: "string", description: "Add Markdown at the end of the card's page. `-` reads stdin.", placeholder: "MARKDOWN" },
  ],
  writes: true,
  dryRun: true,
  examples: ['etude note kanban edit "Sprint" "Lab 2 · DNS" --due tomorrow --label Urgent', 'etude note kanban edit "Sprint" "Lab 2 · DNS" --old "- [ ] Q1–Q9" --new "- [x] Q1–Q9"', 'etude note kanban edit "Sprint" "Lab 2 · DNS" --append "- [ ] write-up"'],
  output: "{ card, board } (the board in short)",
  run(ctx) {
    const n = boardOf(ctx);
    const card = findCard(n.board, ctx.args.card);
    const id = card.id;
    let doc = cardDoc(ctx);
    if (ctx.flags.old !== undefined || ctx.flags.append !== undefined) {
      if (doc !== undefined) throw new CliError("--old/--append change part of the page; --md, --text and --doc replace all of it: pick one");
      const mc = mdContext(ctx);
      doc = card.doc;
      if (ctx.flags.old !== undefined) {
        if (ctx.flags.new === undefined) throw new CliError('give --new with --old ("" removes it)');
        doc = patchDoc(doc, ctx.flags.old, ctx.flags.new, { all: !!ctx.flags.all, ctx: mc }).doc;
      }
      const add = ctx.flags.append === "-" ? ctx.stdin() : ctx.flags.append;
      if (add !== undefined) doc = insertBlocks(doc, blocksFromMarkdown(add, mc)).doc;
    }
    const board = editCard(n.board, id, { title: ctx.flags.title, due: dueOf(ctx.flags.due), labels: ctx.flags["no-labels"] ? [] : ctx.flags.label?.length ? ctx.flags.label : undefined, cover: coverOf(ctx.flags.cover), doc });
    const out = saveNote(ctx, n, { board });
    return { card: out.board!.cards[id], board: boardBrief(out) };
  },
});

command({
  name: "note kanban card",
  summary: "One card: its column, due day, labels, cover, and its page as Markdown.",
  args: [
    { name: "board", description: "The board: id (or its start), exact title, or path.", required: true },
    { name: "card", description: "The card: id, or its exact title.", required: true },
  ],
  examples: ['etude note kanban card "Sprint" "Lab 2 · DNS"'],
  output: "{ id, title, column, due, labels, cover, archived, markdown }",
  async run(ctx) {
    const { docToMarkdown } = await import("../../core/notes-md.ts");
    const n = boardOf(ctx);
    const c = findCard(n.board, ctx.args.card);
    const b = n.board!;
    const col = b.columns.find((x) => x.cards.includes(c.id));
    const label = new Map(b.labels.map((l) => [l.id, l.name]));
    return { id: c.id, title: c.title, column: col?.name ?? null, due: c.due, labels: c.labels.map((l) => label.get(l) ?? l), cover: c.cover, archived: !col, markdown: docToMarkdown(c.doc).trimEnd() };
  },
});

command({
  name: "note kanban archive",
  summary: "Archive a card (it keeps its page, out of every column), or with --restore bring it back to the first column.",
  args: [
    { name: "board", description: "The board: id (or its start), exact title, or path.", required: true },
    { name: "card", description: "The card: id, or its exact title.", required: true },
  ],
  flags: [{ name: "restore", type: "boolean", description: "Bring an archived card back." }],
  writes: true,
  dryRun: true,
  output: "the board in short, as `note kanban` prints it",
  run(ctx) {
    const n = boardOf(ctx);
    const board = archiveCard(n.board, ctx.args.card, !ctx.flags.restore);
    return boardBrief(saveNote(ctx, n, { board }));
  },
});

command({
  name: "note kanban column",
  summary: "Add a column (when no column has this name) or change one: rename it, colour it, give it a limit, make its cards count as done, move it, or remove it (its cards go to the archive).",
  args: [
    { name: "board", description: "The board: id (or its start), exact title, or path.", required: true },
    { name: "column", description: "The column's name or id (a new name adds a column).", required: true },
  ],
  flags: [
    { name: "rename", type: "string", description: "New name.", placeholder: "NAME" },
    { name: "color", type: "string", description: "grey, red, orange, gold, green, teal, blue, purple or pink.", placeholder: "COLOUR" },
    { name: "limit", type: "number", description: "How many cards it should hold at most (shown, not enforced); 0 for none.", placeholder: "N" },
    { name: "done", type: "boolean", description: "Its cards count as done." },
    { name: "not-done", type: "boolean", description: "Its cards don't count as done." },
    { name: "at", type: "number", description: "Move it to this place (0 = first).", placeholder: "N" },
    { name: "remove", type: "boolean", description: "Remove the column; its cards go to the archive." },
  ],
  writes: true,
  dryRun: true,
  examples: ['etude note kanban column "Sprint" Review --at 2 --color purple', 'etude note kanban column "Sprint" Doing --limit 3', 'etude note kanban column "Sprint" Done --done'],
  output: "the board in short, as `note kanban` prints it",
  run(ctx) {
    const n = boardOf(ctx);
    if (ctx.flags.done && ctx.flags["not-done"]) throw new CliError("--done or --not-done, not both");
    const board = editColumn(n.board, ctx.args.column, { name: ctx.flags.rename, color: ctx.flags.color, limit: ctx.flags.limit === undefined ? undefined : ctx.flags.limit === 0 ? null : ctx.flags.limit, done: ctx.flags.done ? true : ctx.flags["not-done"] ? false : undefined, at: ctx.flags.at, remove: !!ctx.flags.remove });
    return boardBrief(saveNote(ctx, n, { board }));
  },
});

// ---------------------------------------------------------------- databases

const dbArg = { name: "database", description: "Database note id, title, path or open folder file.", required: true };
const dbKey = { name: "id", description: "Row, property, view or template id from note db show.", required: true };
const dbData: FlagSpec = { name: "data", type: "string", description: "JSON object. A dash reads stdin.", placeholder: "JSON" };
const dbOut = "the saved note, including database with properties, rows, views, templates and nextUniqueId";
function dbInput(ctx: Ctx): Record<string, unknown> {
  const raw = textInput(ctx, ctx.flags.data, undefined);
  if (raw === undefined) return {};
  const data: unknown = parseJson(raw, "--data");
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new CliError("--data must be a JSON object");
  return data as Record<string, unknown>;
}
function databaseNote(ctx: Ctx) {
  const n = resolveNote(ctx.e, ctx.args.database);
  if (!n.database) throw new CliError(`"${n.title}" is not a database`, "validation");
  return { ...n, database: n.database };
}

command({
  name: "note db create",
  summary: "Create a database from a starter or a complete version 1 JSON document.",
  args: [{ name: "title", description: "New database title.", required: true }],
  flags: [dbData,
    { name: "parent", type: "string", description: "Parent note or open folder." },
    { name: "icon", type: "string", description: "Note icon." },
    { name: "template", type: "string", values: [...STARTERS], description: "Starter schema and views. Defaults to blank." },
  ],
  examples: ['etude note db create "Projects" --template tasks', 'etude note db create "Library" --parent Reading --data -'],
  writes: true, dryRun: "self", output: dbOut,
  run(ctx) {
    const parentId = resolveParentId(ctx.e, ctx.flags.parent);
    if (ctx.flags.data !== undefined && ctx.flags.template !== undefined) throw new CliError("choose --template or --data");
    const space = parentId && !isFsId(parentId) ? ctx.e.notes.get(parentId).share?.space : undefined;
    const database = ctx.flags.data === undefined
      ? emptyDatabase(ctx.flags.template)
      : ctx.e.databases.prepareImportedDatabase(dbInput(ctx), { space });
    const input = { kind: "database" as const, title: ctx.args.title, icon: ctx.flags.icon, database };
    if (ctx.dry) return { dryRun: true, parentId, ...input };
    return isFsId(parentId) ? ctx.e.folders.create(parentId, input) : ctx.e.notes.create({ parentId, ...input });
  },
});

command({
  name: "note db show", summary: "Read a complete database, including archived rows and their pages.",
  args: [dbArg], examples: ['etude note db show "Projects"'], output: "DatabaseDoc version 1",
  run: (ctx) => databaseNote(ctx).database,
});
command({
  name: "note db schema", summary: "Read the column definitions, saved views and row templates.",
  args: [dbArg], examples: ['etude note db schema "Projects"'], output: "{ properties, views, activeViewId, templates, locked, description, people?, subitems?, dependencies?, automations?, pageLayout?, deletedProperties? }",
  run(ctx) {
    const {
      properties, views, activeViewId, templates, locked, description,
      people, subitems, dependencies, automations, pageLayout, deletedProperties,
    } = databaseNote(ctx).database;
    return {
      properties, views, activeViewId, templates, locked: !!locked, description,
      ...(people && { people }),
      ...(subitems && { subitems }),
      ...(dependencies && { dependencies }),
      ...(automations && { automations }),
      ...(pageLayout && { pageLayout }),
      ...(deletedProperties && { deletedProperties }),
    };
  },
});
command({
  name: "note db row-show", summary: "Read one row, including its rich page.",
  args: [dbArg, dbKey], examples: ['etude note db row-show "Projects" r1'], output: "{ id, icon, cover, props, doc, archived, created, updated, order, uniqueId }",
  run(ctx) {
    const row = databaseNote(ctx).database.rows.find((r) => r.id === ctx.args.id);
    if (!row) throw new CliError("unknown database row", "not_found");
    return row;
  },
});
command({
  name: "note db query", summary: "Search and evaluate rows, computed values, groups and calculations.",
  args: [dbArg],
  flags: [dbData,
    { name: "view", type: "string", description: "Saved view id. Defaults to the active view." },
    { name: "all", type: "boolean", description: "Ignore saved view filters and ordering." },
    { name: "search", type: "string", description: "Find text in any property or the row page." },
    { name: "archived", type: "boolean", description: "Only archived rows." },
    { name: "filter", type: "string", description: "JSON rule {propertyId,operator,value} or nested group {op,rules}." },
    { name: "sorts", type: "string", description: "JSON list of {propertyId,direction}." },
  ],
  description: "Pass view overrides as --data JSON. Use group, subgroup and calculations for per-group totals. Relation and rollup values use the current linked notes.",
  examples: ['etude note db query Projects --view table --search draft', 'etude note db query Projects --filter \'{"propertyId":"estimate","operator":">","value":3}\''],
  output: "{ rows, values, errors, groups, calculations }",
  run(ctx) {
    const input = dbInput(ctx);
    for (const k of ["search", "archived", "all", "view"]) if (ctx.flags[k] !== undefined) input[k] = ctx.flags[k];
    for (const k of ["filter", "sorts"]) if (ctx.flags[k] !== undefined) input[k] = parseJson(ctx.flags[k], "--" + k);
    return ctx.e.databases.query(databaseNote(ctx).id, input);
  },
});

const dbEdits: Record<DatabaseAction, [string, string]> = {
  edit: ["Change the description, activeViewId, locked, people, pageLayout, subitems, dependencies or automations setting.", `--data '{"description":"This quarter"}'`],
  "row-add": ["Add a row and its page. Use templateId in --data, null for blank.", `--title "First draft" --props '{"estimate":2}' --md "Check [[Outline]]"`],
  "row-edit": ["Change a row. Merge props by property name or id, set archived to archive or restore.", `r1 --props '{"estimate":4}'`],
  "row-rm": ["Permanently remove the row and page.", "r1 --yes"],
  "prop-add": ["Add a property. Set options, formats, formulas and relation targets in --data.", "--name Budget --type number"],
  "prop-edit": ["Rename or reconfigure a property.", "estimate --name Hours"],
  "prop-rm": ["Remove a non-title property and move its definition to deletedProperties.", "estimate --yes"],
  "prop-restore": ["Restore a soft-deleted property from deletedProperties.", "estimate"],
  "prop-purge": ["Permanently remove a soft-deleted property from deletedProperties.", "estimate --yes"],
  "view-add": ["Add and activate a view.", '--name Schedule --layout calendar'],
  "view-edit": ["Change a view, including its filters, ordering, grouping or layout.", `table --data '{"calculations":{"estimate":"sum"}}'`],
  "view-rm": ["Remove one view, keeping its rows.", "gallery --yes"],
  "template-add": ["Save a reusable row page, optionally the default.", `--name Review --data '{"isDefault":true}' --md "## Checklist"`],
  "template-edit": ["Edit a row template.", 'review --name Checklist'],
  "template-rm": ["Remove a template. Existing rows are unchanged.", "review --yes"],
  "automation-add": ["Add a local automation rule.", `--name "Auto-tag" --data '{"triggers":[{"type":"page_added"}],"actions":[{"type":"notify","message":"Added"}]}'`],
  "automation-edit": ["Edit a local automation rule.", `a1 --data '{"enabled":false}'`],
  "automation-rm": ["Remove a local automation rule.", "a1 --yes"],
  "import-csv": ["Append CSV data, matching header names and inferring new properties.", "--csv -"],
  "import-json": ["Import a full-fidelity DatabaseDoc JSON (replace or merge), preserving views, templates, relations, subitems, dependencies, automations and row pages.", "--json -"],
  "button-run": ["Run a button property's configured actions on a row.", "r1 --prop action"],
  "verify-row": ["Mark a row verified or unverified on a verification property.", "r1 --prop verified --state verified --days 90"],
  "subitems-enable": ["Enable sub-items (Parent item / Sub-item self-relations).", ""],
  "subitems-disable": ["Disable sub-items while keeping existing links.", ""],
  "dependencies-enable": ["Enable dependencies (Blocking / Blocked by self-relations).", "--shift-mode shift_overlapping"],
  "dependencies-disable": ["Disable dependencies while keeping existing links.", ""],
};
for (const action of Object.keys(dbEdits) as DatabaseAction[]) {
  const [summary, sample] = dbEdits[action];
  const remove = action.endsWith("-rm") || action === "prop-purge";
  const needsKey = remove || action.endsWith("-edit") || action === "prop-restore" || action === "verify-row";
  const optionalKey = action === "button-run";
  const flags: FlagSpec[] = [];
  if (action === "import-csv") {
    flags.push({ name: "csv", type: "string", description: "CSV text, or a dash for stdin." }, { name: "csv-file", type: "string", description: "CSV file to import." });
  } else if (action === "import-json") {
    flags.push(
      dbData,
      { name: "json", type: "string", description: "DatabaseDoc JSON text, or a dash for stdin." },
      { name: "json-file", type: "string", description: "JSON file to import." },
      { name: "mode", type: "string", values: ["replace", "merge"], description: "replace (default) or merge." },
    );
  } else if (action === "button-run") {
    flags.push(
      dbData,
      { name: "prop", type: "string", description: "Button property id or name." },
      { name: "confirm", type: "boolean", description: "Confirm a button that has a confirmation step." },
      { name: "actor", type: "string", description: "Person id or name for @me and audit metadata." },
    );
  } else if (action === "verify-row") {
    flags.push(
      dbData,
      { name: "prop", type: "string", description: "Verification property id." },
      { name: "state", type: "string", values: ["verified", "unverified"], description: "Verification state." },
      { name: "days", type: "number", description: "Days until verification expires." },
      { name: "end", type: "string", description: "Explicit ISO expiration date." },
      { name: "by", type: "string", description: "Verifier person id or name." },
    );
  } else if (action === "subitems-enable") {
    flags.push(
      dbData,
      { name: "parent", type: "string", description: "Parent relation property name." },
      { name: "child", type: "string", description: "Child relation property name." },
    );
  } else if (action === "dependencies-enable") {
    flags.push(
      dbData,
      { name: "blocking", type: "string", description: "Blocking relation property name." },
      { name: "blocked-by", type: "string", description: "Blocked-by relation property name." },
      { name: "shift-mode", type: "string", values: ["shift_overlapping", "shift_maintain_gap", "no_shift"], description: "Date auto-shift mode." },
      { name: "avoid-weekends", type: "boolean", description: "Skip weekends when shifting dependent dates." },
    );
  } else if (!remove) {
    flags.push(dbData);
    if (action.startsWith("row-") || action.startsWith("template-")) {
      flags.push({ name: "props", type: "string", description: "JSON cells by property id or name." }, { name: "md", type: "string", description: "Page as Markdown. A dash reads stdin." });
    }
    if (action.startsWith("row-")) flags.push({ name: "title", type: "string", description: "Row title." });
    else if (action !== "edit" && action !== "prop-restore" && action !== "subitems-disable" && action !== "dependencies-disable") {
      flags.push({ name: "name", type: "string", description: "Display name." });
    }
    if (action === "prop-add" || action === "prop-edit") flags.push({ name: "type", type: "string", values: [...PROPERTY_TYPES], description: "Property type." });
    if (action.startsWith("view-")) flags.push({ name: "layout", type: "string", values: [...LAYOUTS], description: "View layout." });
  }
  const args = needsKey ? [dbArg, dbKey] : optionalKey ? [dbArg, { ...dbKey, required: false }] : [dbArg];
  command({
    name: "note db " + action, summary,
    args, flags,
    writes: true, dryRun: true, confirm: remove,
    examples: [`etude note db ${action} Projects${sample ? " " + sample : ""}`],
    output: action === "button-run" ? "{ note, result }" : dbOut,
    run(ctx) {
      const n = databaseNote(ctx);
      const input = dbInput(ctx);
      for (const k of ["type", "name", "layout", "mode", "parent", "child", "blocking", "state", "end", "actor"]) {
        if (ctx.flags[k] !== undefined) input[k] = ctx.flags[k];
      }
      if (ctx.flags.prop !== undefined) input.propId = ctx.flags.prop;
      if (ctx.flags.confirm) input.confirmed = true;
      if (ctx.flags.days !== undefined) input.days = ctx.flags.days;
      if (ctx.flags.by !== undefined) input.verifiedBy = ctx.flags.by;
      if (ctx.flags["blocked-by"] !== undefined) input.blockedBy = ctx.flags["blocked-by"];
      if (ctx.flags["shift-mode"] !== undefined) input.shiftMode = ctx.flags["shift-mode"];
      if (ctx.flags["avoid-weekends"]) input.avoidWeekends = true;
      if (ctx.flags.props !== undefined) input.props = parseJson(ctx.flags.props, "--props");
      if (ctx.flags.title !== undefined) {
        if (input.props !== undefined && (!input.props || Array.isArray(input.props) || typeof input.props !== "object")) throw new CliError("--props must be a JSON object");
        input.props = { ...input.props, [n.database.properties.find((p) => p.type === "title")!.id]: ctx.flags.title };
      }
      const md = textInput(ctx, ctx.flags.md, undefined);
      if (md !== undefined) input.doc = markdownToDoc(md, { page: mdContext(ctx).page });
      if (action === "import-csv") input.csv = textInput(ctx, ctx.flags.csv, ctx.flags["csv-file"]) ?? ctx.stdin();
      if (action === "import-json") {
        const rawJson = textInput(ctx, ctx.flags.json, ctx.flags["json-file"]);
        if (rawJson !== undefined) input.database = rawJson;
        else if (input.database === undefined && input.json === undefined && input.type !== "database") input.database = ctx.stdin();
      }
      return ctx.e.databases.change(n.id, action, input, ctx.args.id ?? "", ctx.dry);
    },
  });
}

command({
  name: "note db export", summary: "Export active rows as CSV or Markdown, or the entire database as JSON.",
  args: [dbArg], flags: [
    { name: "as", type: "string", values: ["csv", "json", "md"], default: "csv", description: "Export format." },
    { name: "view", type: "string", description: "Export only rows and visible columns from this saved view id (CSV)." },
    { name: "output", short: "o", type: "string", description: "Write to a file instead of stdout." },
  ],
  writes: true, examples: ["etude note db export Projects -o projects.csv", "etude note db export Projects --as md", "etude note db export Projects --view table"],
  output: "CSV, Markdown or JSON text, or { file } with -o",
  async run(ctx) {
    const text = ctx.e.databases.export(databaseNote(ctx).id, ctx.flags.as, ctx.flags.view ? { viewId: ctx.flags.view } : undefined);
    if (ctx.flags.output) {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(ctx.flags.output, text);
      return { file: ctx.flags.output };
    }
    return text;
  },
});
