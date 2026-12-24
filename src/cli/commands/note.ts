// etude note …: pages and files. Canvases, boards, databases and imports register from their own files, in the order help lists them.
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { agentError } from "../common.ts";
import { command, group, CliError } from "../registry.ts";
import { parseJson, textInput } from "../input.ts";
import { normalizeLook, type CanvasScene } from "../../core/notes.ts";
import { importDrawing, resolveNote, resolveParentId, resolvedPath, type NotePatch } from "../../core/note-operations.ts";
import { isFsId } from "../../core/folders.ts";
import { blockList, blocksFromMarkdown, checkBlocks, deleteBlocks, getBlock, insertBlocks, insertText, moveBlocks, notePaths, numberedText, patchDoc, patchText, setBlock, treeText } from "../../core/notes-edit.ts";
import { listElements } from "../../core/canvas-edit.ts";
import { changedBlocks, contentFlags, contentOf, docFlags, docOf, drawingOf, editable, lookFlags, lookOf, mdContext, pageOf, saveNote } from "./note-shared.ts";
import { registerNoteCanvas } from "./note-canvas.ts";
import { registerNoteDatabases } from "./note-db.ts";
import { registerNoteImport } from "./note-import.ts";
import { registerNoteKanban } from "./note-kanban.ts";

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
    const patch: NotePatch = { title: ctx.flags.title, icon: ctx.flags.icon, doc, look: look === undefined ? undefined : normalizeLook(look), kind: ctx.flags.kind as NotePatch["kind"], content };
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
  { name: "under", type: "string", description: "Pages: at the end of the section under this heading (before the next heading of its level or higher). Exact text, any case, or the start of it.", placeholder: "HEADING" },
  { name: "at", type: "number", description: "Pages: before top-level block N (0 = the very top; `note read --blocks` numbers them). Files: before line N (1 = the first; `note read --lines`).", placeholder: "N" },
  { name: "top", type: "boolean", description: "At the very top." },
] as const;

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
      const to = ctx.flags.to!;
      doc = moveBlocks(n.doc, i, to, count);
      around = to > i ? to - count : to;
    }
    const saved = saveNote(ctx, n, { doc });
    const from = Math.max(0, around - 1);
    const list = blockList(saved.doc, mc).slice(from, from + count + 2).map(({ n, type, markdown }) => ({ n, type, markdown }));
    return { id: saved.id, title: saved.title, path: resolvedPath(ctx.e, saved), blocks: list };
  },
});

registerNoteCanvas();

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
    const parent = ctx.flags.top ? null : ctx.e.notes.resolve(ctx.args.parent!).id;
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

registerNoteImport();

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

registerNoteKanban();
registerNoteDatabases();
