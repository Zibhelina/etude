// `etude mcp`: the collection as a Model Context Protocol server over stdio, for agents (Claude Code, Codex,
// Claude Desktop, Cursor). Notes get their own tools; everything else goes through etude_help and etude_run, the
// same pair Ask Etude uses. Each call opens the collection, runs one CLI command and closes it, so the app can stay
// open beside it: an open page takes outside edits live.
import { command, CliError } from "../registry.ts";
import { mcpRefusal, PROFILE_WRITES } from "../../core/agent-guard.ts";
import { widgetUiGuide } from "../../core/widget-ui-guide.ts";
import { validateWidgetSpec } from "../../core/widget-spec-schema.ts";
import { etudimGuide, renderEtudimHtml, validateEtudimSpec } from "../../core/etudim.ts";
import { readBundledSkill, tutorPromptText } from "../../core/skills.ts";

const DENY = ["serve", "update", "mcp", "agent", "db restore", "settings chatgpt login", "settings chatgpt logout", "settings chatgpt import", "settings key set", "settings key unset", "market publish", "media prune", ...PROFILE_WRITES];

type Json = Record<string, any>;
interface Tool {
  name: string;
  description: string;
  inputSchema: Json;
  /** The CLI argv for a call, plus what goes on stdin. */
  argv(a: Json): { argv: string[]; stdin?: string };
  writes?: boolean;
}

const str = (description: string) => ({ type: "string", description });
const num = (description: string) => ({ type: "number", description });
const bool = (description: string) => ({ type: "boolean", description });
const NOTE = str('The note: its id (or first 8 chars), title, path ("Journal/2026-11-08"), or a local-folder fs: id / path on disk inside an open folder.');
/** `--name=value`, so a value starting with "-" (a Markdown list) isn't read as a flag. */
const flag = (name: string, v: unknown) => (v === undefined || v === null || v === false ? [] : v === true ? [`--${name}`] : [`--${name}=${v}`]);
const pos = (v: unknown, name: string): string => {
  if (v === undefined || v === null || v === "") throw new CliError(`${name} is required`);
  return String(v);
};
const VALID_NOTE_KINDS = new Set(["page", "folder", "file", "web", "kanban", "canvas", "pdf"]);

const ELEMENT_PROPS: Record<string, Json> = {
  x: num("Left edge."),
  y: num("Top edge."),
  width: num("Width."),
  height: num("Height."),
  dx: num("edit: move right by this much."),
  dy: num("edit: move down by this much."),
  text: str("A text element's words, or the label in a shape or on an arrow (a frame's name)."),
  color: str("Line and text colour: #rrggbb or black, gray, red, pink, grape, violet, indigo, blue, cyan, teal, green, lime, yellow, orange."),
  background: str("Fill: #rrggbb, transparent, or a colour name (its light shade)."),
  fill: { type: "string", enum: ["solid", "hachure", "cross-hatch", "zigzag"] },
  stroke_width: num("Line width: 1, 2 or 4."),
  stroke_style: { type: "string", enum: ["solid", "dashed", "dotted"] },
  roughness: num("0 clean, 1 hand-drawn, 2 sketchy."),
  opacity: num("0 to 100."),
  font_size: num("Text size (20)."),
  font: { type: "string", enum: ["hand", "normal", "code"] },
  align: { type: "string", enum: ["left", "center", "right"] },
  from: str("Arrow/line: start at this element id (it stays attached)."),
  to: str("Arrow/line: end at this element id."),
  points: { type: "array", items: { type: "array", items: { type: "number" } }, description: "Arrow/line: points relative to x,y, e.g. [[0,0],[120,40]]." },
  head: { type: "string", enum: ["arrow", "triangle", "dot", "bar", "none"] },
  link: str("A URL it opens."),
  frame: str("Put it in this frame (id)."),
  file: str("add image: a picture file on disk (copied into the collection's media)."),
  order: { type: "string", enum: ["front", "back"], description: "edit: bring to the front or send to the back." },
};

const TOOLS: Tool[] = [
  {
    name: "notes_tree",
    description: "The Notes tree as indented lines: each note's title, its kind (folders end in /; canvas, pdf, file, web, kanban are marked) and the first 8 characters of its id, which any other tool accepts. Start here to find where things are.",
    inputSchema: { type: "object", properties: { under: str("Only this folder or page and what's inside it (id, title or path)."), depth: num("At most this many levels."), paths: bool("Return [{ path, id, kind, updated }] with full paths instead of the indented tree.") } },
    argv: (a) => ({ argv: ["note", "tree", ...flag("depth", a.depth), ...flag("paths", a.paths), ...(a.under !== undefined && a.under !== null && a.under !== "" ? ["--", String(a.under)] : [])] }),
  },
  {
    name: "notes_search",
    description: "Notes whose title or text has every word (pages, files, canvases, boards), title matches first, each with a snippet.",
    inputSchema: { type: "object", properties: { query: str("Words to look for."), limit: num("At most this many (20).") }, required: ["query"] },
    argv: (a) => ({ argv: ["note", "search", ...flag("limit", a.limit), "--", ...String(a.query ?? "").split(/\s+/).filter(Boolean)] }),
  },
  {
    name: "notes_read",
    description:
      "Read a note: a header line (path, kind, id, last change), then a page as Markdown, a file's or web file's text, a kanban board as Markdown, a canvas's elements as JSON, or a folder's contents. blocks: true numbers a page's top-level blocks (for notes_block and notes_append's at) and marks with * and their type the ones Markdown can't hold whole (columns, portals, toggles, coloured text). lines: true numbers a file's lines.",
    inputSchema: { type: "object", properties: { note: NOTE, blocks: bool("Number the page's top-level blocks."), lines: bool("Number a file's lines.") }, required: ["note"] },
    argv: (a) => ({ argv: ["note", "read", ...flag("blocks", a.blocks), ...flag("lines", a.lines), "--", pos(a.note, "note")] }),
  },
  {
    name: "notes_create",
    description: "Make a note: a page (with a Markdown body; pictures at local paths are copied in), a folder, a file (code or text kept exactly, highlighted by the extension in its title), a web file (HTML/CSS/JS, live in portals), a kanban board, a canvas, or a PDF note from a file on disk. Returns the new note.",
    inputSchema: {
      type: "object",
      properties: {
        title: str("Its title (for a file, a name with an extension: main.py)."),
        parent: str("The folder or page to put it in (id, title or path). Top level when left out."),
        kind: { type: "string", enum: ["page", "folder", "file", "web", "kanban", "canvas", "pdf"], description: "page by default." },
        markdown: str("A page's body as Markdown: headings, lists, tri-state to-dos (- [ ] open, - [/] partial/in-progress, - [x] done), tables, code, $math$, > [!note] callouts, images with optional width (![alt|320](picture path) or ![[img.png|320]]), [[links]] to other notes."),
        content: str("A file's text or a web file's HTML."),
        columns: str('A kanban board\'s columns, comma separated ("Backlog,This week,Done").'),
        pdf: str("kind pdf: the PDF file on disk."),
        icon: str("One emoji."),
      },
      required: ["title"],
    },
    argv: (a) => {
      const kind = String(a.kind ?? (a.pdf ? "pdf" : a.content !== undefined ? "file" : "page"));
      if (!VALID_NOTE_KINDS.has(kind)) throw new CliError(`no kind ${kind}`);
      const k = kind === "page" ? [] : kind === "file" ? ["--file"] : kind === "pdf" ? [`--pdf=${a.pdf ?? ""}`] : [`--${kind}`];
      const body = kind === "page" && a.markdown !== undefined ? { argv: ["--md=-"], stdin: String(a.markdown) } : (kind === "file" || kind === "web") && a.content !== undefined ? { argv: ["--content=-"], stdin: String(a.content) } : { argv: [] as string[] };
      return { argv: ["note", "new", ...k, ...flag("parent", a.parent), ...flag("icon", a.icon), ...flag("columns", a.columns), ...body.argv, "--", pos(a.title, "title")], stdin: body.stdin };
    },
    writes: true,
  },
  {
    name: "notes_append",
    description: "Add to a note without touching anything already there. A page takes Markdown (including tri-state to-dos - [ ] / - [/] / - [x] and sized images ![alt|320](src) / ![[img.png|320]]) or block JSON (for side-by-side columns blocks, toggles, image align/width, and other rich nodes) at the end (default), at the top, at the end of the section under a heading, or before top-level block N; a file or web file takes text at the end, the top, or before line N. Returns what was added.",
    inputSchema: {
      type: "object",
      properties: { note: NOTE, markdown: str("What to add: Markdown for a page, plain text for a file."), json: str("Pages: blocks as JSON (one node, a list, or a doc), like notes_block prints."), under: str("Pages: a heading; add at the end of its section."), at: num("Before top-level block N (pages, 0 = top) or line N (files, 1 = first)."), top: bool("At the very top.") },
      required: ["note"],
    },
    argv: (a) => {
      if ((a.markdown === undefined) === (a.json === undefined)) throw new CliError("give markdown or json");
      const body = a.json !== undefined ? ["--json=-"] : ["--md=-"];
      return { argv: ["note", "append", ...body, ...flag("under", a.under), ...flag("at", a.at), ...flag("top", a.top), "--", pos(a.note, "note")], stdin: String(a.json !== undefined ? (typeof a.json === "string" ? a.json : JSON.stringify(a.json)) : a.markdown) };
    },
    writes: true,
  },
  {
    name: "notes_patch",
    description:
      "Replace a piece of a page or file, like find-and-replace. On a page it works on the Markdown notes_read shows and only rewrites the blocks it touches; on a file or web file on the exact text. old must appear exactly once (or set all); on a page it may span several blocks. Update a tri-state to-do with old \"- [ ] Lab 2\" and new \"- [/] Lab 2\" (partial) or \"- [x] Lab 2\" (done), or resize an image with ![alt|320](src) / ![[img.png|320]]; an empty new deletes. Blocks marked * in notes_read keep their formatting when old sits inside one run of their text; otherwise use notes_block (or force, which loses what Markdown can't say).",
    inputSchema: { type: "object", properties: { note: NOTE, old: str("The text to replace, as it reads in notes_read."), new: str("What goes in its place (empty to delete)."), all: bool("Every place it appears."), force: bool("Pages: rewrite blocks Markdown can't hold whole anyway.") }, required: ["note", "old", "new"] },
    argv: (a) => {
      if (a.old === undefined || a.old === null) throw new CliError("old is required");
      return { argv: ["note", "patch", `--old=${String(a.old)}`, "--new=-", ...flag("all", a.all), ...flag("force", a.force), "--", pos(a.note, "note")], stdin: String(a.new ?? "") };
    },
    writes: true,
  },
  {
    name: "notes_block",
    description:
      "One top-level block of a page as the editor's own JSON node, for anything Markdown can't say: side-by-side columns blocks, toggles (details), callouts, portals and embeds, flashcards, images with width and align (left/center/right), coloured or resized text, and block alignment. get prints it (copy a real one to learn the shape); set replaces it with JSON (one node or a list) or Markdown; move puts it (and count-1 after it) before block to; delete removes it. Numbers come from notes_read with blocks: true.",
    inputSchema: {
      type: "object",
      properties: { note: NOTE, n: num("The block's number (0 = first)."), action: { type: "string", enum: ["get", "set", "move", "delete"] }, json: { description: "set: the new block(s) as JSON (object, list, or a JSON string)." }, markdown: str("set: the new block(s) as Markdown."), to: num("move: before this block (the page's length = the end)."), count: num("move/delete: this many blocks from n.") },
      required: ["note", "n"],
    },
    argv: (a) => {
      const act = a.action ?? "get";
      const tail = ["--", pos(a.note, "note"), pos(a.n, "n")];
      if (act === "get") return { argv: ["note", "block", ...tail] };
      if (act === "delete") return { argv: ["note", "block", "--delete", ...flag("count", a.count), ...tail] };
      if (act === "move") return { argv: ["note", "block", `--to=${pos(a.to, "to")}`, ...flag("count", a.count), ...tail] };
      if (act === "set") {
        if (a.json !== undefined) return { argv: ["note", "block", "--set=-", ...tail], stdin: typeof a.json === "string" ? a.json : JSON.stringify(a.json) };
        if (a.markdown !== undefined) return { argv: ["note", "block", "--md=-", ...tail], stdin: String(a.markdown) };
        throw new CliError("set needs json or markdown");
      }
      throw new CliError(`no action ${act}`);
    },
    writes: true,
  },
  {
    name: "notes_canvas",
    description:
      "Draw on a canvas (an Excalidraw whiteboard in the collection or an open local folder), element by element or in one batch. list: every element (id, type, box, words, what arrows connect). add: a rectangle, ellipse, diamond, text, arrow, line, image or frame; shapes take a label with text, arrows tie two elements together with from/to and follow them when they move. edit: change an element's words, colours, size or place (x/y or dx/dy), or order it front/back; a shape's label and its arrows follow. delete: remove elements (their labels go too). batch: apply a list of add/edit/delete ops in one save (`as` on add sets a local alias usable in from/to/element).",
    inputSchema: {
      type: "object",
      properties: {
        canvas: str("The canvas: id (or its start), title, path, or fs: id / local path in an open folder."),
        action: { type: "string", enum: ["list", "add", "edit", "delete", "batch"] },
        type: { type: "string", enum: ["rectangle", "ellipse", "diamond", "text", "arrow", "line", "image", "frame"], description: "add: what to draw." },
        element: str("edit: the element's id (or its first 4+ characters)."),
        elements: { type: "array", items: { type: "string" }, description: "delete: element ids." },
        ops: { type: "array", items: { type: "object" }, description: "batch: array of { action: 'add'|'edit'|'delete', ... } operations applied in one atomic save." },
        ...ELEMENT_PROPS,
      },
      required: ["canvas"],
    },
    argv: (a) => {
      const canvas = pos(a.canvas, "canvas");
      const act = a.action ?? (Array.isArray(a.ops) ? "batch" : "list");
      if (act === "list") return { argv: ["note", "canvas", "--", canvas] };
      if (act === "delete") {
        const els = Array.isArray(a.elements) ? a.elements.map(String) : a.element !== undefined && a.element !== null ? [String(a.element)] : [];
        return { argv: ["note", "canvas", "delete", "--", canvas, ...els] };
      }
      if (act === "batch") {
        if (!Array.isArray(a.ops) || !a.ops.length) throw new CliError("batch needs a non-empty ops array");
        return { argv: ["note", "canvas", "batch", "--ops=-", "--", canvas], stdin: JSON.stringify(a.ops) };
      }
      const props: string[] = [];
      let stdin: string | undefined;
      for (const k of Object.keys(ELEMENT_PROPS)) {
        if (a[k] === undefined || k === "order") continue;
        const name = k.replace(/_/g, "-");
        if (k === "points") props.push(`--points=${JSON.stringify(a[k])}`);
        else if (k === "text") (props.push("--text=-"), (stdin = String(a.text)));
        else props.push(...flag(name, a[k]));
      }
      if (act === "add") {
        if (!a.type) throw new CliError("add needs type");
        return { argv: ["note", "canvas", "add", ...props, "--", canvas, String(a.type)], stdin };
      }
      if (act !== "edit") throw new CliError(`no action ${act}`);
      if (!a.element) throw new CliError("edit needs element");
      return { argv: ["note", "canvas", "edit", ...props, ...(a.order === "front" ? ["--front"] : a.order === "back" ? ["--back"] : []), "--", canvas, String(a.element)], stdin };
    },
    writes: true,
  },
  {
    name: "notes_kanban",
    description:
      "Work a kanban board like in the app. show: the columns and their cards (id, title, due, labels, to-dos done). card: one card with its page as Markdown. add: a card in a column (first by default) with due day, labels, cover colour and a Markdown page. move: a card to a column (and a place in it). edit: a card's title, due, labels (replace) or cover, its whole page (markdown), or part of it (old/new find-and-replace, append). archive / restore: a card. column: add a column (a new name) or change one (rename, color, limit, done, at, remove).",
    inputSchema: {
      type: "object",
      properties: {
        board: str("The board: id (or its start), title or path."),
        action: { type: "string", enum: ["show", "card", "add", "move", "edit", "archive", "restore", "column"] },
        card: str("card/move/edit/archive/restore: the card's id or exact title. add: the new card's title."),
        column: str("add/move: the column (name, id or number, 1 = first). column: the column to change, or a new name to add one."),
        at: num("add/move: place in the column (0 = top). column: move the column to this place (0 = first)."),
        title: str("edit: new title."),
        due: str("YYYY-MM-DD, today, tomorrow, or none."),
        labels: { type: "array", items: { type: "string" }, description: "Labels by name (name:colour picks a colour; new ones are made). On edit they replace the card's labels; [] removes all." },
        cover: { type: "string", enum: ["grey", "red", "orange", "gold", "green", "teal", "blue", "purple", "pink", "none"] },
        markdown: str("add/edit: the card's whole page as Markdown."),
        old: str("edit: text in the card's page to replace (as action card shows it)."),
        new: str("edit: what goes in place of old (empty deletes)."),
        append: str("edit: Markdown to add at the end of the card's page."),
        rename: str("column: new name."),
        color: { type: "string", enum: ["grey", "red", "orange", "gold", "green", "teal", "blue", "purple", "pink"] },
        limit: num("column: at most this many cards (0 = none)."),
        done: bool("column: its cards count as done (false: they don't)."),
        remove: bool("column: remove it (its cards go to the archive)."),
        full: bool("show: the whole board as JSON, with every card's page."),
      },
      required: ["board"],
    },
    argv: (a) => {
      const act = a.action ?? "show";
      const b = pos(a.board, "board");
      const need = (k: string) => {
        if (a[k] === undefined || a[k] === null) throw new CliError(`${act} needs ${k}`);
        return String(a[k]);
      };
      const meta = [...flag("due", a.due), ...flag("cover", a.cover), ...(Array.isArray(a.labels) ? a.labels.map((l: unknown) => `--label=${String(l)}`) : [])];
      switch (act) {
        case "show":
          return { argv: ["note", "kanban", ...flag("full", a.full), "--", b] };
        case "card":
          return { argv: ["note", "kanban", "card", "--", b, need("card")] };
        case "add":
          return { argv: ["note", "kanban", "add", ...flag("column", a.column), ...flag("at", a.at), ...meta, ...(a.markdown !== undefined ? ["--md=-"] : []), "--", b, need("card")], stdin: a.markdown !== undefined ? String(a.markdown) : undefined };
        case "move":
          return { argv: ["note", "kanban", "move", ...flag("at", a.at), "--", b, need("card"), need("column")] };
        case "edit": {
          const labels = Array.isArray(a.labels) && !a.labels.length ? ["--no-labels"] : [];
          const body = a.markdown !== undefined ? { argv: ["--md=-"], stdin: String(a.markdown) } : a.append !== undefined ? { argv: ["--append=-"], stdin: String(a.append) } : { argv: [] as string[], stdin: undefined };
          if (a.markdown !== undefined && a.append !== undefined) throw new CliError("markdown replaces the page and append adds to it: pick one");
          return { argv: ["note", "kanban", "edit", ...flag("title", a.title), ...meta, ...labels, ...(a.old !== undefined ? [`--old=${String(a.old)}`, `--new=${String(a.new ?? "")}`] : []), ...body.argv, "--", b, need("card")], stdin: body.stdin };
        }
        case "archive":
          return { argv: ["note", "kanban", "archive", "--", b, need("card")] };
        case "restore":
          return { argv: ["note", "kanban", "archive", "--restore", "--", b, need("card")] };
        case "column":
          return {
            argv: ["note", "kanban", "column", ...flag("rename", a.rename), ...flag("color", a.color), ...flag("limit", a.limit), ...flag("at", a.at), ...(a.done === true ? ["--done"] : a.done === false ? ["--not-done"] : []), ...flag("remove", a.remove), "--", b, need("column")],
          };
        default:
          throw new CliError(`no action ${act}`);
      }
    },
    writes: true,
  },
  {
    name: "notes_edit",
    description: "Change a note's title, icon or look (cover preset or a picture on disk, page width, font, text size), or replace a page's whole body with Markdown or a file's whole text (for parts use notes_patch, notes_append or notes_block: a whole rewrite of a page drops what Markdown can't say).",
    inputSchema: {
      type: "object",
      properties: {
        note: NOTE,
        title: str("New title."),
        icon: str("One emoji; empty removes it."),
        markdown: str("The page's whole new body."),
        content: str("A file's or web file's whole new text."),
        cover: str("sky, teal, plum, mustard, brick, moss, rose, night, dawn, sea, paper, ink, a picture file on disk, or none."),
        width: { type: "string", enum: ["normal", "wide", "full"] },
        font: { type: "string", enum: ["sans", "serif", "mono"] },
        size: { type: "string", enum: ["small", "normal", "large"] },
      },
      required: ["note"],
    },
    argv: (a) => {
      const body = a.markdown !== undefined ? { argv: ["--md=-"], stdin: String(a.markdown) } : a.content !== undefined ? { argv: ["--content=-"], stdin: String(a.content) } : { argv: [] as string[] };
      return { argv: ["note", "edit", ...flag("title", a.title), ...(a.icon !== undefined ? [`--icon=${String(a.icon)}`] : []), ...flag("cover", a.cover), ...flag("width", a.width), ...flag("font", a.font), ...flag("size", a.size), ...body.argv, "--", pos(a.note, "note")], stdin: body.stdin };
    },
    writes: true,
  },
  {
    name: "notes_organize",
    description: "Where a note lives and how it's kept: move it into another folder or page (or the top level, at a place among its siblings), archive or unarchive it (with what's inside), delete it for good (confirm: true), pin it to the start page or unpin it, or open a portal to it (a web file, canvas or kanban board) inside a page.",
    inputSchema: {
      type: "object",
      properties: {
        note: NOTE,
        action: { type: "string", enum: ["move", "archive", "unarchive", "delete", "pin", "unpin", "portal"] },
        parent: str("move: the new folder or page (id, title or path)."),
        top: bool("move: to the top level."),
        index: num("move: place among its new siblings, 0 first."),
        page: str("portal: the page it opens in."),
        at: num("portal: before this top-level block of the page (the end by default)."),
        confirm: bool("delete: yes, delete it and everything inside it for good."),
      },
      required: ["note", "action"],
    },
    argv: (a) => {
      const note = pos(a.note, "note");
      switch (a.action) {
        case "move":
          return { argv: ["note", "move", ...(a.top ? ["--top"] : []), ...flag("index", a.index), "--", note, ...(!a.top && a.parent ? [String(a.parent)] : [])] };
        case "delete":
          if (!a.confirm) throw new CliError("deleting is for good: set confirm: true (archive keeps it)");
          return { argv: ["note", "delete", "--yes", "--", note] };
        case "portal":
          if (!a.page) throw new CliError("portal needs page");
          return { argv: ["note", "portal", ...flag("at", a.at), "--", note, String(a.page)] };
        case "archive":
        case "unarchive":
        case "pin":
        case "unpin":
          return { argv: ["note", a.action, "--", note] };
        default:
          throw new CliError(`no action ${a.action}`);
      }
    },
    writes: true,
  },
  {
    name: "notes_view",
    description:
      "What the open Etude app shows, and changing it the way the person could with the mouse. show: the screen, the Notebook's panes (numbered from 1, each with its tabs, tab groups, pins and size), the sidebar mode, hidden sidebar items, workspace preset and default home, Notes' pages and the Ask panel. open: a note (or, with no note, a New tab) as a tab, in place of the front page, or in a pane of its own on a side (right, left, top, bottom) of another. close: a tab, or a whole pane. close-others: every other unpinned tab in that tab's pane. focus: a tab or a pane. pin / unpin a tab; icon: a pinned tab's icon (an emoji; clear for the page's own). move: a tab into a pane's tabs (before a tab) or, with side, to a side of a pane. group: tabs into a new group (name, color) or an existing one (group). group-edit: rename, recolour, fold or unfold a group. ungroup: a whole group, or one tab out of its group. group-close: a group and its tabs. group-move: a whole group along its strip (before) or into another pane. resize: a pane's share of its split (size 0.05–0.95). zoom: a pane's own zoom (in, out, reset, or a size like 1.25), the rest of the window as it is. sidebar: open, rail or none. sidebar-items: inspect or toggle visible desktop sidebar items (all 10 items including /start; show, hide, only, or reset; keeps at least one item visible). workspace: inspect or switch workspace focus preset (study, agents, calendar, flashcards, or notes; optional go navigates straight to its home route). home: inspect or set the default startup home screen (home/start -> /start, library -> /, notes -> /notes, agents -> /agents, agenda/calendar -> /agenda; optional go navigates there right now). pages: show or hide Notes' page tree. panel: open or close the Ask side panel. go: another screen (home/start -> /start, library -> /, notes, agents, calendar, agenda, study, browse, stats, archive, types, market, settings, or a path). Tabs are notes (id, its start, title or path) or the chat:… / new:… ids show lists; panes are a number, an open tab or \"chat\". Needs the app open on this computer.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["show", "open", "close", "close-others", "focus", "pin", "unpin", "icon", "move", "group", "group-edit", "ungroup", "group-close", "group-move", "resize", "zoom", "sidebar", "sidebar-items", "workspace", "home", "pages", "panel", "go"] },
        note: str("The tab or note it acts on (open: leave out for a New tab)."),
        tabs: { type: "array", items: { type: "string" }, description: "group: the tabs to put in it." },
        where: { type: "string", enum: ["right", "left", "top", "bottom", "tab", "replace"], description: "open: a pane on that side, a new tab (default), or in place of the front page." },
        beside: str("open: the pane it goes beside or into: its number, a tab open there, or chat. The focused pane by default."),
        pane: str("close: the whole pane. focus, resize, zoom: a pane (number, a tab in it, or chat). move, group-move: the pane it goes to (move: \"panel\" sends an Ask chat back to the side panel)."),
        before: str("move, group-move: the tab it goes in front of (the end when left out). open as a tab: the tab it goes in front of, or \"end\" (next to the front page when left out)."),
        side: { type: "string", enum: ["right", "left", "top", "bottom"], description: "move: a pane of its own on that side of pane." },
        group: str("group: an existing group to add to; group-edit, ungroup, group-close: the group (id or name)."),
        name: str("group, group-edit: the group's name."),
        color: str("group, group-edit: gray, blue, red, yellow, green, pink, purple, orange, or #rrggbb."),
        fold: { type: "boolean", description: "group-edit: true folds the group into its label, false shows its tabs." },
        icon: str("icon: an emoji (or emoji:…, art:…, media:…); \"clear\" for the page's own."),
        size: { type: "number", description: "resize: the pane's share of its split, 0.05 to 0.95." },
        zoom: str("zoom: in, out, reset, or a size (1.25 or 125%, from 50% to 300%)."),
        mode: { type: "string", enum: ["open", "rail", "none"], description: "sidebar: open wide, folded to icons, or hidden." },
        show: { type: "array", items: { type: "string" }, description: "sidebar-items: routes or screen names to show in the sidebar (e.g. [\"/start\", \"/agents\", \"/notes\"])." },
        hide: { type: "array", items: { type: "string" }, description: "sidebar-items: routes or screen names to hide from the sidebar (e.g. [\"/start\", \"/market\"]; keeps at least one item visible)." },
        only: { type: "array", items: { type: "string" }, description: "sidebar-items: keep only these sidebar routes or screen names visible and hide the rest (e.g. [\"/start\", \"/notes\"])." },
        reset: bool("sidebar-items: true shows all 10 sidebar items (including /start) and resets workspace mode to study."),
        preset: { type: "string", enum: ["study", "agents", "calendar", "flashcards", "notes"], description: "workspace: focus preset to apply (leave out to inspect the current workspace)." },
        go: bool("workspace, home: true also navigates the open window to that home route right now."),
        open: { type: "boolean", description: "pages, panel: show (true) or hide (false)." },
        route: str("go: a screen name (home/start -> /start, library -> /, notes, agents, calendar, agenda, browse, stats, archive, types, market, settings) or path. home: startup home screen (home/start -> /start, library -> /, notes -> /notes, agents -> /agents, agenda/calendar -> /agenda; leave out to inspect)."),
      },
      required: ["action"],
    },
    argv: (a) => {
      const need = (k: string) => {
        if (a[k] === undefined || a[k] === null || a[k] === "") throw new CliError(`${a.action} needs ${k}`);
        return String(a[k]);
      };
      switch (a.action) {
        case "show":
          return { argv: ["view", "show"] };
        case "open":
          return { argv: ["view", "open", ...flag("where", a.where), ...flag("beside", a.beside), ...flag("before", a.before), ...(a.note ? ["--", String(a.note)] : [])] };
        case "close":
          return { argv: ["view", "close", ...flag("pane", a.pane), ...(a.note ? ["--", String(a.note)] : [])] };
        case "close-others":
          return { argv: ["view", "close-others", "--", need("note")] };
        case "focus":
          if (!a.note && !a.pane) throw new CliError("focus needs note or pane");
          return { argv: ["view", "focus", "--", String(a.note ?? a.pane)] };
        case "pin":
        case "unpin":
          return { argv: ["view", "pin", ...(a.action === "unpin" ? ["--off"] : []), "--", need("note")] };
        case "icon":
          return { argv: ["view", "icon", ...(a.icon && a.icon !== "clear" ? ["--", need("note"), String(a.icon)] : ["--clear", "--", need("note")])] };
        case "move":
          return { argv: ["view", "move", ...flag("to", a.pane), ...flag("before", a.before), ...flag("side", a.side), "--", need("note")] };
        case "group": {
          const tabs = Array.isArray(a.tabs) && a.tabs.length ? a.tabs.map(String) : a.note ? [String(a.note)] : [];
          if (!tabs.length) throw new CliError("group needs tabs");
          return { argv: ["view", "group", ...flag("into", a.group), ...flag("name", a.name), ...flag("color", a.color), "--", ...tabs] };
        }
        case "group-edit":
          return { argv: ["view", "group-edit", ...(a.name !== undefined ? [`--name=${String(a.name)}`] : []), ...flag("color", a.color), ...(a.fold === true ? ["--fold"] : a.fold === false ? ["--unfold"] : []), "--", need("group")] };
        case "ungroup":
          if (!a.group && !a.note) throw new CliError("ungroup needs group or note");
          return { argv: ["view", "ungroup", ...flag("tab", a.group ? undefined : a.note), ...(a.group ? ["--", String(a.group)] : [])] };
        case "group-close":
          return { argv: ["view", "group-close", "--", need("group")] };
        case "group-move":
          return { argv: ["view", "group-move", ...flag("to", a.pane), ...flag("before", a.before), "--", need("group")] };
        case "resize":
          return { argv: ["view", "resize", "--", String(a.pane ?? a.note ?? need("pane")), need("size")] };
        case "zoom":
          return { argv: ["view", "zoom", "--", String(a.pane ?? a.note ?? need("pane")), need("zoom")] };
        case "sidebar":
          return { argv: ["view", "sidebar", "--", need("mode")] };
        case "sidebar-items": {
          const show = Array.isArray(a.show) ? a.show.map((x: unknown) => `--show=${String(x)}`) : [];
          const hide = Array.isArray(a.hide) ? a.hide.map((x: unknown) => `--hide=${String(x)}`) : [];
          const only = Array.isArray(a.only) ? [`--only=${a.only.map(String).join(",")}`] : typeof a.only === "string" ? [`--only=${a.only}`] : [];
          return { argv: ["view", "sidebar-items", ...show, ...hide, ...only, ...(a.reset === true ? ["--reset"] : [])] };
        }
        case "workspace":
          return { argv: ["view", "workspace", ...(a.go === true ? ["--go"] : []), ...(a.preset ? ["--", String(a.preset)] : [])] };
        case "home":
          return { argv: ["view", "home", ...(a.go === true ? ["--go"] : []), ...(a.route ? ["--", String(a.route)] : [])] };
        case "pages":
        case "panel":
          if (typeof a.open !== "boolean") throw new CliError(`${a.action} needs open`);
          return { argv: ["view", a.action, "--", a.action === "pages" ? (a.open ? "show" : "hide") : a.open ? "open" : "close"] };
        case "go":
          return { argv: ["view", "go", "--", need("route")] };
        default:
          throw new CliError(`no action ${a.action}`);
      }
    },
    writes: true,
  },
  {
    name: "home_summary",
    description:
      "Morning Desk daily snapshot (read-only): state (blank|early|seasoned|caught_up|returning), today's due/overdue/warmup counts and decks, Jump Back In recent notes/decks/chats, upcoming 7-day exams/events/tasks, and progress.",
    inputSchema: { type: "object", properties: {} },
    argv: () => ({ argv: ["home", "summary"] }),
  },
  {
    name: "calendar_read",
    description:
      "Read Etude's local-first calendar and agenda (read-only). calendars: list calendars. events: list expanded recurring & single event occurrences across [start, end) with optional calendar/calendars filter, include_cancelled, text query, and daily FSRS due-card forecast. get: fetch one raw event by id. agenda: list deck exam deadlines and open kanban board due dates. export_ics: export one, several, or all calendars as raw RFC 5545 iCalendar text.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["calendars", "events", "get", "agenda", "export_ics"], description: "Operation to perform (default: events)." },
        start: str("events: range start (YYYY-MM-DD or ISO-8601). Defaults to today."),
        end: str("events: range end (YYYY-MM-DD or ISO-8601). Defaults to 30 days after start."),
        calendar: str("events, export_ics: filter to one calendar (id or exact name)."),
        calendars: { type: "array", items: { type: "string" }, description: "events, export_ics: filter to one or more calendars (ids or exact names)." },
        include_cancelled: bool("events: include cancelled events."),
        query: str("events: case-insensitive substring search across title, description, location, URL, and linked deck."),
        id: str("get: event id."),
        past: bool("agenda: also include past exam deadlines."),
        forecast: bool("events: include daily FSRS due-card counts across the requested window."),
      },
    },
    argv: (a) => {
      const act = a.action ?? "events";
      const calFlags = [
        ...flag("calendar", a.calendar),
        ...(Array.isArray(a.calendars) ? a.calendars.map((c: unknown) => `--calendar=${String(c)}`) : []),
      ];
      switch (act) {
        case "calendars":
          return { argv: ["calendar", "list"] };
        case "events":
          return {
            argv: [
              "calendar",
              "events",
              ...flag("start", a.start),
              ...flag("end", a.end),
              ...calFlags,
              ...flag("query", a.query),
              ...flag("include-cancelled", a.include_cancelled),
              ...flag("forecast", a.forecast),
            ],
          };
        case "get":
          if (!a.id) throw new CliError("get needs id");
          return { argv: ["calendar", "get", "--", String(a.id)] };
        case "agenda":
          return { argv: ["agenda", "list", ...flag("past", a.past)] };
        case "export_ics":
          return { argv: ["calendar", "export", ...calFlags] };
        default:
          throw new CliError(`no action ${act}`);
      }
    },
  },
  {
    name: "calendar_write",
    description:
      "Create, update, delete, or import local calendars and events (all-day events use inclusive start and exclusive end YYYY-MM-DD; timed events use ISO-8601 with optional IANA timezone). Actions: add_event, update_event, remove_event (use scope: this|following|all and occurrence for recurring series), create_calendar, edit_calendar, delete_calendar (requires confirm: true), import_ics (raw RFC 5545 text via `ics`, idempotent upsert). External URL subscriptions/sync remain user-only via CLI or UI.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["add_event", "update_event", "remove_event", "create_calendar", "edit_calendar", "delete_calendar", "import_ics"],
          description: "Write operation to perform.",
        },
        id: str("update_event / remove_event: event id."),
        calendar: str("Calendar id or exact name (target for add_event / update_event / import_ics, or subject for edit_calendar / delete_calendar)."),
        name: str("create_calendar / edit_calendar / import_ics (new calendar name): display name."),
        title: str("add_event / update_event: event title."),
        start: str("add_event / update_event: start ISO-8601 timestamp or YYYY-MM-DD (all-day)."),
        end: str("add_event / update_event: end ISO-8601 timestamp or exclusive YYYY-MM-DD (all-day)."),
        all_day: bool("add_event / update_event: true for all-day, false for timed."),
        timezone: str("add_event / update_event: IANA timezone for recurring timed events (e.g. America/Vancouver). Empty string clears on update."),
        rrule: str("add_event / update_event: RFC 5545 recurrence rule (e.g. FREQ=WEEKLY;BYDAY=TU,TH). Empty string clears on update."),
        scope: { type: "string", enum: ["this", "following", "all"], description: "update_event / remove_event: recurring edit scope (default: all)." },
        occurrence: str("update_event / remove_event: original occurrenceKey (required for scope this or following)."),
        location: str("add_event / update_event: location."),
        url: str("add_event / update_event: related link (http, https, or mailto). Empty string clears on update."),
        description: str("Event or calendar description."),
        color: str("Hex color (#rrggbb). Empty string clears event color override on update."),
        visible: bool("create_calendar / edit_calendar: show (true) or hide (false) the calendar."),
        default: bool("create_calendar / edit_calendar: true makes this the default local calendar."),
        order: num("edit_calendar: sort order integer."),
        reminders: { type: "array", items: { type: "number" }, description: "add_event / update_event: reminder minutes before start (e.g. [15, 60]; [] clears on update)." },
        status: { type: "string", enum: ["confirmed", "tentative", "cancelled"], description: "add_event / update_event: event status." },
        linked_note: str("add_event / update_event: linked Etude note id (empty string clears on update)."),
        linked_deck: str("add_event / update_event: linked Etude deck name (empty string clears on update)."),
        ics: str("import_ics: raw RFC 5545 iCalendar text (never a disk path)."),
        confirm: bool("delete_calendar: required true to delete a calendar and all of its events."),
      },
      required: ["action"],
    },
    argv: (a) => {
      const act = String(a.action ?? "");
      const need = (k: string) => {
        if (a[k] === undefined || a[k] === null || a[k] === "") throw new CliError(`${act} needs ${k}`);
        return String(a[k]);
      };
      const optClear = (flagName: string, v: unknown) => (v === undefined ? [] : [`--${flagName}=${v ?? ""}`]);
      const reminderArgs = Array.isArray(a.reminders)
        ? a.reminders.length
          ? [`--reminder=${a.reminders.map(String).join(",")}`]
          : ["--reminder="]
        : [];
      switch (act) {
        case "add_event":
          return {
            argv: [
              "calendar",
              "add",
              ...flag("calendar", a.calendar),
              `--start=${need("start")}`,
              ...flag("end", a.end),
              ...(a.all_day === true ? ["--all-day"] : []),
              ...flag("timezone", a.timezone),
              ...flag("rrule", a.rrule),
              ...flag("location", a.location),
              ...flag("url", a.url),
              ...flag("description", a.description),
              ...flag("color", a.color),
              ...flag("status", a.status),
              ...flag("note", a.linked_note),
              ...flag("deck", a.linked_deck),
              ...reminderArgs,
              "--",
              need("title"),
            ],
          };
        case "update_event":
          return {
            argv: [
              "calendar",
              "update",
              ...flag("scope", a.scope),
              ...flag("occurrence", a.occurrence),
              ...flag("calendar", a.calendar),
              ...flag("title", a.title),
              ...flag("start", a.start),
              ...flag("end", a.end),
              ...(a.all_day === true ? ["--all-day"] : a.all_day === false ? ["--timed"] : []),
              ...optClear("timezone", a.timezone),
              ...optClear("rrule", a.rrule),
              ...(a.location !== undefined ? [`--location=${a.location ?? ""}`] : []),
              ...optClear("url", a.url),
              ...(a.description !== undefined ? [`--description=${a.description ?? ""}`] : []),
              ...optClear("color", a.color),
              ...flag("status", a.status),
              ...optClear("note", a.linked_note),
              ...optClear("deck", a.linked_deck),
              ...reminderArgs,
              "--",
              need("id"),
            ],
          };
        case "remove_event":
          return {
            argv: [
              "calendar",
              "remove",
              ...flag("scope", a.scope),
              ...flag("occurrence", a.occurrence),
              "--yes",
              "--",
              need("id"),
            ],
          };
        case "create_calendar":
          return {
            argv: [
              "calendar",
              "create",
              ...flag("color", a.color),
              ...flag("description", a.description),
              ...(a.visible === false ? ["--hidden"] : []),
              ...(a.default === true ? ["--default"] : []),
              "--",
              need("name"),
            ],
          };
        case "edit_calendar":
          return {
            argv: [
              "calendar",
              "edit",
              ...flag("name", a.name),
              ...flag("color", a.color),
              ...(a.description !== undefined ? [`--description=${a.description ?? ""}`] : []),
              ...(a.visible === true ? ["--visible"] : a.visible === false ? ["--hidden"] : []),
              ...(a.default === true ? ["--default"] : []),
              ...flag("order", a.order),
              "--",
              need("calendar"),
            ],
          };
        case "delete_calendar":
          if (!a.confirm) throw new CliError("deleting a calendar removes all its events: set confirm: true");
          return { argv: ["calendar", "delete", "--yes", "--", need("calendar")] };
        case "import_ics": {
          const text = need("ics");
          return {
            argv: ["calendar", "import", ...flag("calendar", a.calendar), ...flag("name", a.name), ...flag("color", a.color), "--", "-"],
            stdin: text,
          };
        }
        default:
          throw new CliError(`no action ${act}`);
      }
    },
    writes: true,
  },
  {
    name: "plugins_info",
    description:
      "Read-only plugin inspection and UI customization validator (never modifies plugins or reads arbitrary disk paths). list: installed and bundled starter plugins (including Interface Studio) with permissions and declared UI surfaces. show: one installed plugin's manifest, granted/pending permissions, styles, layout, and screens. validate_ui: run Etude's safe CSS sanitizer (`ui.style`) and/or layout validator (`ui.layout`) on inline CSS or layout JSON. Installing, enabling, disabling, changing permissions, scaffolding, or uninstalling plugins is user-only in Settings → Plugins or the CLI; Safe Mode shortcut is Ctrl+Shift+Alt+0 (or ?safe-ui=1).",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "show", "validate_ui"], description: "list by default." },
        id: str("show: installed plugin id (e.g. interface-studio, pomodoro)."),
        css: str("validate_ui: raw CSS text to sanitize against Etude's ui.style rules (remote url(), data:, @import, expression(), [data-plugin-safe-mode] are blocked)."),
        layout: { description: "validate_ui: declarative PluginLayoutConfig object (or JSON string) to validate against ui.layout rules." },
      },
    },
    argv: (a) => {
      const act = a.action ?? (a.css !== undefined || a.layout !== undefined ? "validate_ui" : a.id ? "show" : "list");
      if (act === "list") return { argv: ["plugin", "list"] };
      if (act === "show") {
        if (!a.id) throw new CliError("show needs id");
        return { argv: ["plugin", "show", "--", String(a.id)] };
      }
      if (act === "validate_ui") {
        const hasCss = a.css !== undefined;
        const hasLayout = a.layout !== undefined;
        if (!hasCss && !hasLayout) throw new CliError("validate_ui needs css or layout");
        const layoutStr = hasLayout ? (typeof a.layout === "string" ? a.layout : JSON.stringify(a.layout)) : undefined;
        if (hasCss && hasLayout) {
          return { argv: ["plugin", "validate-ui", "--css=-", `--layout=${layoutStr}`], stdin: String(a.css) };
        }
        if (hasCss) return { argv: ["plugin", "validate-ui", "--css=-"], stdin: String(a.css) };
        return { argv: ["plugin", "validate-ui", "--layout=-"], stdin: layoutStr };
      }
      throw new CliError(`no action ${act}`);
    },
  },
  {
    name: "widget_ui",
    description:
      "Etude's built-in Widget UI library (zero setup, model-agnostic; also see `etudim` for full Manim-TS scene guides and HTML/Notebook rendering). Call with section='specs'|'tokens'|'components'|'examples'|'all' for declarative JSON widget schemas (`kind: tree | graph | plane | trace | plot | surface3d | equation | manim` — rendered natively with collision-free layout, Manim-TS WebGL2 math & Notion × 3Blue1Brown polish) and frameless `.ew-*` HTML classes. Pass `validate` (a JSON widget spec object) to validate your spec before emitting it in a ```widget fence.",
    inputSchema: {
      type: "object",
      properties: {
        section: {
          type: "string",
          enum: ["all", "specs", "tokens", "components", "examples"],
          description: "Which part of the Widget UI Kit guide to return (default: all).",
        },
        validate: {
          type: "object",
          description:
            "Optional declarative JSON widget spec (kind: tree | graph | plane | trace | plot | surface3d | equation | manim) to validate before sending.",
        },
      },
    },
    argv: () => ({ argv: [] }),
  },
  {
    name: "etudim",
    description:
      "Etude's built-in Etudim visual engine (Manim-TS WebGL2 + declarative widgets + frameless `.ew-*` HTML). Actions: `guide` (schemas, tokens, components, examples, or custom `scene` scripting), `validate` (check a declarative JSON spec and report its `kind` and `engine: manim|base`), `render` (compile a declarative `spec` or custom JS `script` into compact `etude-hosted` or offline `standalone` HTML, optionally saving directly to the Notebook as a web file via `save_note: { title, parent? }`; `save_note` is refused under --read-only). For inline Ask chat visuals, validate and emit a declarative ```widget JSON fence directly.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["guide", "validate", "render"],
          description: "Operation to perform (defaults to validate when `validate` is given, render when `script`/`save_note`/`mode`/`engine` is given, validate when only `spec` is given, else guide).",
        },
        section: {
          type: "string",
          enum: ["all", "specs", "tokens", "components", "examples", "scene"],
          description: "guide: which section of the Etudim reference to return (default: all).",
        },
        spec: {
          type: "object",
          description: "validate / render: declarative JSON widget spec (kind: tree | graph | plane | trace | plot | surface3d | equation | manim).",
        },
        validate: {
          type: "object",
          description: "Shorthand for action='validate' with this declarative JSON widget spec.",
        },
        script: str("render: custom JS scene code executed with (root, EtudeWidgets, EtudeManimWidgets, spec) and live Etude theme sync."),
        title: str("render: HTML document title."),
        mode: {
          type: "string",
          enum: ["etude-hosted", "standalone"],
          description: "render: 'etude-hosted' (compact ~2-4 KB using /etude-widgets/manim-runtime.js, default) or 'standalone' (self-contained offline HTML).",
        },
        engine: {
          type: "string",
          enum: ["auto", "manim", "base"],
          description: "render: runtime engine ('auto' picks manim for plane/surface3d/equation/manim or custom scripts, base for tree/graph/trace/plot).",
        },
        save_note: {
          type: "object",
          properties: {
            title: str("Notebook web file title."),
            parent: str("Optional parent folder or page (id, title, or path)."),
          },
          required: ["title"],
          description: "render: save rendered HTML directly as a Notebook web file (kind: web) in the collection. Refused under --read-only.",
        },
      },
    },
    argv: () => ({ argv: [] }),
  },
  {
    name: "etude_help",
    description:
      "Look up Etude CLI commands (home, decks, cards, calendar, agenda, practice/warmup, stats, settings, themes, plugins, etudim, skill, view/sidebar/workspace/home presets, Market…) or the built-in Widget UI Kit (query: \"widget\"): with no query the command groups, with words the matching commands with their arguments, flags and examples. Use it before etude_run. For Home's daily snapshot use home_summary; for direct calendar access prefer calendar_read and calendar_write; for interactive Manim/declarative visuals and HTML rendering prefer etudim or widget_ui. Note: plugin mutations (install/enable/disable/permissions/uninstall/new) and `skill install` are user-only; read-only inspection and ui.style/ui.layout validation are available via plugins_info or `plugin list|show|validate-ui`.",
    inputSchema: { type: "object", properties: { query: str("A group name, words, or \"widget\" for the built-in Widget UI Kit.") } },
    argv: () => ({ argv: [] }),
  },
  {
    name: "etude_run",
    description: "Run one Etude CLI command on the collection and get its JSON output, e.g. [\"deck\",\"list\"], [\"stats\",\"overview\"], [\"search\",\"deck:Networking is:due\"]. Leave out the leading \"etude\". Write flags as --name=value. Destructive commands need --yes; try --dry-run first.",
    inputSchema: { type: "object", properties: { argv: { type: "array", items: { type: "string" }, description: "The command and its arguments." }, stdin: str("Text for an argument given as -.") }, required: ["argv"] },
    argv: (a) => {
      if (!Array.isArray(a.argv)) throw new CliError("argv must be an array of strings");
      return { argv: a.argv.map(String).filter((x: string, i: number) => !(i === 0 && x === "etude")), stdin: a.stdin !== undefined && a.stdin !== null ? String(a.stdin) : undefined };
    },
  },
];

const DEFERRED_TOOLS = new Set(["notes_block", "notes_kanban", "notes_organize", "notes_view"]);
const CORE_HELP_DESCRIPTION =
  "Look up Etude CLI commands (home, decks, cards, calendar, agenda, practice/warmup, stats, settings, themes, plugins, etudim, skill, Market, plus note block/canvas/kanban/move/archive/pin/portal and view panes/tabs/sidebar-items/workspace/home) or the built-in Widget UI Kit (query: \"widget\"): with no query the command groups, with words the matching commands with their arguments, flags and examples. Use it before etude_run. For Home's daily snapshot use home_summary; for direct calendar access prefer calendar_read and calendar_write; for read-only plugin inspection and ui.style/ui.layout validation prefer plugins_info; for interactive Manim/declarative visuals and HTML/Notebook rendering prefer etudim or widget_ui.";

command({
  name: "mcp",
  summary: "Serve the collection to an AI agent over the Model Context Protocol (stdio): tools for Home, notes, calendars, read-only plugin info, widget_ui, and etudim, plus etude_help, etude_run, prompts, and skill resources.",
  description:
    "Add it to an agent's MCP servers as the command `etude mcp --db <collection>` (or with ETUDE_DB set). Each tool call opens the collection, runs one command and closes it, so the app can stay open: a page open in it takes the change live. Also exposes the optional `etude-tutor` MCP prompt and Markdown resources (`etude://skills/etude-tutor`, `etude://skills/etude`, `etude://etudim/guide`). With --read-only, tools that write are left out, `etudim` refuses `save_note`, and etude_run refuses commands that write. With --core (or ETUDE_MCP_PROFILE=core), everyday note tools, home_summary, calendar_read/calendar_write, plugins_info, widget_ui, etudim, and etude_help/etude_run are listed upfront while block, kanban, organize and view (incl. view sidebar-items, view workspace, and view home) stay reachable via etude_help + etude_run (or direct tool call). serve, update, agent, db restore, external calendar feed fetches, mutating plugin commands, `skill install`, disk writes via `etudim render --out`, key or sign-in commands and changes to agent profiles (`etude agents add`, `edit`…) aren't available.",
  flags: [
    { name: "read-only", type: "boolean", description: "Only tools that read." },
    { name: "core", type: "boolean", description: "List everyday note, home_summary, calendar, plugin-info, widget_ui, and etudim tools plus etude_help and etude_run." },
  ],
  noDb: true,
  examples: ["etude mcp --db ~/Etude/etude.db", "claude mcp add etude -- etude mcp --db ~/Etude/etude.db"],
  output: "JSON-RPC messages on stdout until stdin closes",
  async run(ctx) {
    const { run, resolveCommand, parseInvocation, wantsHelp, VERSION } = await import("../run.ts");
    const { helpText } = await import("../../core/agent.ts");
    const readOnly = !!ctx.flags["read-only"];
    const coreOnly = !!ctx.flags["core"] || process.env.ETUDE_MCP_PROFILE === "core";
    const tools = TOOLS.filter((t) => !(readOnly && t.writes));
    const listedTools = coreOnly
      ? tools
          .filter((t) => !DEFERRED_TOOLS.has(t.name))
          .map((t) => (t.name === "etude_help" ? { ...t, description: CORE_HELP_DESCRIPTION } : t))
      : tools;
    const send = (m: Json) => process.stdout.write(JSON.stringify(m) + "\n");
    const exec = async (argv: string[], stdin = "") => {
      let out = "", err = "";
      const code = await run(["--db", ctx.dbPath, ...argv], { stdout: (s) => (out += s), stderr: (s) => (err += s), stdin: () => stdin, isTTY: false, env: process.env }, { mcp: true });
      return { code, out, err };
    };
    const call = async (name: string, a: Json): Promise<{ text: string; isError: boolean }> => {
      const t = tools.find((x) => x.name === name);
      if (!t) return { text: `unknown tool "${name}"`, isError: true };
      if (name === "widget_ui") {
        if (a && typeof a === "object" && "validate" in a && a.validate !== undefined) {
          const res = validateWidgetSpec(a.validate);
          return { text: JSON.stringify(res.ok ? { ok: true, kind: res.spec.kind } : { ok: false, errors: res.errors }, null, 2), isError: false };
        }
        return { text: widgetUiGuide(a.section ? String(a.section) : "all"), isError: false };
      }
      if (name === "etudim") {
        if (a && ("out" in a || "output" in a)) {
          return { text: "Not allowed: `etudim` over MCP cannot write files on disk; use `save_note` to save into the Notebook instead.", isError: true };
        }
        const rawAction = typeof a.action === "string" && a.action.trim() ? a.action.trim().toLowerCase() : "";
        const act =
          rawAction ||
          (a.validate !== undefined
            ? "validate"
            : a.script !== undefined || a.save_note !== undefined || a.mode !== undefined || a.engine !== undefined
            ? "render"
            : a.spec !== undefined
            ? "validate"
            : "guide");
        if (act === "guide") {
          return { text: etudimGuide(a.section ? String(a.section) : "all"), isError: false };
        }
        if (act === "validate") {
          const target = a.validate !== undefined ? a.validate : a.spec;
          if (target === undefined) return { text: "validate requires `spec` or `validate`", isError: true };
          return { text: JSON.stringify(validateEtudimSpec(target), null, 2), isError: false };
        }
        if (act === "render") {
          const saveNote = a.save_note;
          if (saveNote !== undefined && saveNote !== null) {
            if (readOnly) {
              return { text: "`etudim` with `save_note` writes, and this server is read-only", isError: true };
            }
            if (!isPlainObj(saveNote) || typeof saveNote.title !== "string" || !saveNote.title.trim()) {
              return { text: "save_note must be an object with a non-empty `title`", isError: true };
            }
          }
          let rendered;
          try {
            rendered = renderEtudimHtml({
              spec: a.spec,
              script: typeof a.script === "string" ? a.script : undefined,
              title: typeof a.title === "string" ? a.title : undefined,
              mode: typeof a.mode === "string" ? (a.mode as "etude-hosted" | "standalone") : undefined,
              engine: typeof a.engine === "string" ? (a.engine as "auto" | "manim" | "base") : undefined,
            });
          } catch (e) {
            return { text: (e as Error).message, isError: true };
          }
          if (saveNote !== undefined && saveNote !== null) {
            const noteTitle = String(saveNote.title).trim();
            const parent = typeof saveNote.parent === "string" && saveNote.parent.trim() ? saveNote.parent.trim() : undefined;
            const r = await exec(["note", "new", "--web", ...flag("parent", parent), "--content=-", "--", noteTitle], rendered.html);
            if (r.code !== 0) {
              return { text: (r.err || r.out || `exit ${r.code}`).trim(), isError: true };
            }
            let created: Json = {};
            try {
              created = JSON.parse(r.out);
            } catch {}
            return {
              text: JSON.stringify(
                {
                  saved: true,
                  note: {
                    id: created.id ?? null,
                    title: created.title ?? noteTitle,
                    kind: created.kind ?? "web",
                    parentId: created.parentId ?? null,
                  },
                  mode: rendered.mode,
                  engine: rendered.engine,
                  kind: rendered.kind,
                  title: rendered.title,
                  bytes: rendered.bytes,
                },
                null,
                2,
              ),
              isError: false,
            };
          }
          return { text: JSON.stringify(rendered, null, 2), isError: false };
        }
        return { text: `unknown etudim action "${act}" (use guide, validate, or render)`, isError: true };
      }
      if (name === "etude_help") return { text: await helpText(String(a.query ?? "")), isError: false };
      let inv: { argv: string[]; stdin?: string };
      try {
        inv = t.argv(a ?? {});
      } catch (e) {
        return { text: (e as Error).message, isError: true };
      }
      const ddIdx = inv.argv.indexOf("--");
      const flagPart = ddIdx === -1 ? inv.argv : inv.argv.slice(0, ddIdx);
      if (flagPart.some((x) => x === "--db" || x.startsWith("--db="))) return { text: "--db can't be used here: the server works on its own collection", isError: true };
      const cmd = resolveCommand(inv.argv);
      // Only the non-secret local capability check is safe here, never nested chat or agent control.
      if (cmd && cmd.name !== "agent readiness" && DENY.some((d) => cmd.name === d || cmd.name.startsWith(d + " "))) return { text: `\`etude ${cmd.name}\` isn't available over MCP`, isError: true };
      const isHelp = wantsHelp(inv.argv, cmd ?? undefined);
      let parsed: ReturnType<typeof parseInvocation> = null;
      if (cmd && !isHelp) {
        let refused: string | null = null;
        try {
          parsed = parseInvocation(inv.argv);
          refused = parsed ? mcpRefusal(parsed.cmd, parsed.values, parsed.named) : mcpRefusal(cmd);
        } catch (e) {
          let baseRefusal: string | null = null;
          try {
            baseRefusal = mcpRefusal(cmd);
          } catch {
            return { text: "Not allowed: command could not be validated", isError: true };
          }
          if (baseRefusal) return { text: `Not allowed: ${baseRefusal}`, isError: true };
          return { text: `Invalid arguments: ${(e as Error)?.message || "could not parse invocation"}`, isError: true };
        }
        if (refused) return { text: `Not allowed: ${refused}`, isError: true };
      }
      const ownVal = (obj: Record<string, any> | undefined, k: string) => (obj && Object.hasOwn(obj, k) ? obj[k] : undefined);
      const isDry = !!(cmd && Object.hasOwn(cmd, "dryRun") && cmd.dryRun) && !!ownVal(parsed?.values, "dry-run");
      const writesFile = !!(
        (parsed && (ownVal(parsed.values, "out") || ownVal(parsed.values, "output"))) ||
        (!parsed && flagPart.some((a) => a === "-o" || a === "--out" || a === "--output" || a.startsWith("--out=") || a.startsWith("--output=")))
      );
      const readOnlySafeTool = name === "calendar_read" && !writesFile;
      if (readOnly && !readOnlySafeTool && ((cmd && Object.hasOwn(cmd, "writes") && cmd.writes) || writesFile) && !isDry && !isHelp)
        return { text: `\`etude ${cmd?.name ?? inv.argv.join(" ")}\` writes, and this server is read-only`, isError: true };
      const r = await exec(inv.argv, inv.stdin ?? "");
      const text = (r.out || "").trim() + (r.code !== 0 ? (r.out ? "\n" : "") + (r.err || `exit ${r.code}`).trim() : "");
      return { text: text || "(done)", isError: r.code !== 0 };
    };

    const isPlainObj = (v: unknown): v is Json => v !== null && typeof v === "object" && !Array.isArray(v);
    let chain = Promise.resolve();
    const handle = async (line: string) => {
      let parsedMsg: unknown;
      try {
        parsedMsg = JSON.parse(line);
      } catch {
        return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } });
      }
      if (!isPlainObj(parsedMsg)) {
        return send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "invalid request" } });
      }
      const m = parsedMsg;
      const { id, method, params } = m;
      const reply = (result: Json) => id !== undefined && send({ jsonrpc: "2.0", id, result });
      const fail = (code: number, message: string) => id !== undefined && send({ jsonrpc: "2.0", id, error: { code, message } });
      if (typeof method !== "string" || !method) {
        return send({ jsonrpc: "2.0", id: id ?? null, error: { code: -32600, message: "invalid request" } });
      }
      if (params !== undefined && !isPlainObj(params)) {
        return fail(-32602, "invalid params");
      }
      const p: Json = params ?? {};
      if (method === "initialize") {
        return reply({
          protocolVersion: typeof p.protocolVersion === "string" ? p.protocolVersion : "2025-06-18",
          capabilities: {
            tools: { listChanged: false },
            prompts: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: { name: "etude", version: VERSION },
          instructions: coreOnly
            ? 'Etude\'s Home, notes, calendar and practice collection. Core tools listed: notes_tree, notes_search, notes_read, notes_create, notes_append, notes_patch, notes_canvas, notes_edit, home_summary, calendar_read, calendar_write, plugins_info, widget_ui, etudim. Check today\'s Morning Desk snapshot (state, due/overdue/warmup counts, Jump Back In, 7-day upcoming) with home_summary; spread backlogs via etude_run(["home","spread-backlog"]) or run warm-up queues with study next --warmup. Read calendars, expanded recurring events, due-card forecasts, exam/task agenda and RFC 5545 export_ics with calendar_read; add, edit (including IANA timezone), delete or import local events and calendars with calendar_write (external URL subscribe/sync is user-only). Inspect installed/bundled plugins and validate ui.style CSS or ui.layout JSON read-only with plugins_info (plugin install/enable/disable/permissions/uninstall is user-only in Settings → Plugins or the CLI; Safe Mode recovery is Ctrl+Shift+Alt+0 or ?safe-ui=1). Call etudim or widget_ui (or etude_help("widget")) before authoring ```widget blocks: prefer declarative JSON widgets (kind: tree | graph | plane | trace | plot | surface3d | equation | manim) validated via etudim(action="validate") or widget_ui(validate=...), or render/save interactive web files to the Notebook with etudim(action="render", save_note={title, parent?}). Optional tutoring mode: load the `etude-tutor` MCP prompt (or resource `etude://skills/etude-tutor`) when teaching first-principles visually. For raw page blocks, kanban boards, moving/archiving/pinning/portals, open panes/tabs, the 10 sidebar items including /start (`view sidebar-items`), workspace focus presets (`view workspace`), default startup home (`view home`), decks, cards, practice and everything else: call etude_help, then etude_run. In Ask replies, when asking the user to answer questions with math, symbols, code or structured Markdown, include an ```answer fence (starter Markdown or JSON {"title"?, "prompt"?, "placeholder"?, "initial"?, "submit"?, "minLines"?}) or ::answer{...} to show an inline live-preview Markdown/LaTeX editor card with Submit.'
            : 'Etude\'s Home, notes, calendar and practice collection. Check today\'s Morning Desk snapshot (state, due/overdue/warmup counts, Jump Back In, 7-day upcoming) with home_summary; spread backlogs via etude_run(["home","spread-backlog"]) or run warm-up queues with study next --warmup. Find notes with notes_tree or notes_search and read them with notes_read. Change pages and files with notes_patch (find-and-replace, incl. tri-state to-dos - [/] and image widths ![alt|320](src)) and notes_append, and anything Markdown can\'t say (columns, toggles, image align/width) with notes_block. Draw on canvases with notes_canvas and work kanban boards with notes_kanban. notes_edit changes titles, icons, looks or a whole body; notes_organize moves, archives, deletes, pins and opens portals. notes_view shows what the open app has on screen, opens, splits, closes or focuses notes (or switches screens including /start Home and /agenda Calendar), customizes the 10 visible sidebar items including /start (sidebar-items), sets the default startup screen (home), and switches workspace focus presets (workspace: study, agents, calendar, flashcards, notes). Read calendars, expanded recurring events, due-card forecasts, exam/task agenda and RFC 5545 export_ics with calendar_read; add, edit (including IANA timezone), delete or import local events and calendars with calendar_write. Interface plugins (ui.style safe CSS, ui.layout declarative shell overrides, ui.screen sandboxed full-screen views): inspect installed/bundled plugins and validate CSS or layout JSON read-only with plugins_info (or plugin list/show/validate-ui); installing, enabling, disabling, changing permissions, or uninstalling plugins is user-only (ask the user to do it in Settings → Plugins or the CLI; Safe Mode recovery is Ctrl+Shift+Alt+0 or ?safe-ui=1). Call etudim or widget_ui (or etude_help("widget")) before authoring ```widget blocks: prefer declarative JSON widgets (kind: tree | graph | plane | trace | plot | surface3d | equation | manim) validated via etudim(action="validate") or widget_ui(validate=...), or render/save interactive web files to the Notebook with etudim(action="render", save_note={title, parent?}). Optional tutoring mode: load the `etude-tutor` MCP prompt (or resource `etude://skills/etude-tutor`) when teaching first-principles visually. Decks, cards, practice and everything else: etude_help, then etude_run. In Ask replies, when asking the user to answer questions with math, symbols, code or structured Markdown, include an ```answer fence (starter Markdown or JSON {"title"?, "prompt"?, "placeholder"?, "initial"?, "submit"?, "minLines"?}) or ::answer{...} to show an inline live-preview Markdown/LaTeX editor card with Submit.',
        });
      }
      if (method === "ping") return reply({});
      if (method === "tools/list") return reply({ tools: listedTools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
      if (method === "tools/call") {
        if (typeof p.name !== "string" || !p.name) return fail(-32602, "missing tool name");
        if (p.arguments !== undefined && p.arguments !== null && !isPlainObj(p.arguments)) return fail(-32602, "arguments must be an object");
        const argsObj: Json = isPlainObj(p.arguments) ? p.arguments : {};
        try {
          const r = await call(p.name, argsObj);
          return reply({ content: [{ type: "text", text: r.text }], isError: r.isError });
        } catch (e) {
          return reply({ content: [{ type: "text", text: `error: ${(e as Error).message}` }], isError: true });
        }
      }
      if (method === "resources/list") {
        const tutorSkill = readBundledSkill("etude-tutor");
        const etudeSkill = readBundledSkill("etude");
        return reply({
          resources: [
            {
              uri: "etude://skills/etude-tutor",
              name: "etude-tutor",
              description: tutorSkill?.description || "Etude first-principles, visual-first tutoring playbook.",
              mimeType: "text/markdown",
            },
            {
              uri: "etude://skills/etude",
              name: "etude",
              description: etudeSkill?.description || "Etude CLI, spaced-repetition, and Notebook skill reference.",
              mimeType: "text/markdown",
            },
            {
              uri: "etude://etudim/guide",
              name: "etudim-guide",
              description: "Etudim visual engine reference: declarative JSON specs, Manim-TS WebGL2 scenes, tokens, and frameless .ew-* HTML components.",
              mimeType: "text/markdown",
            },
          ],
        });
      }
      if (method === "resources/read") {
        if (typeof p.uri !== "string" || !p.uri) return fail(-32602, "missing resource uri");
        if (p.uri === "etude://skills/etude-tutor") {
          const skill = readBundledSkill("etude-tutor");
          if (!skill) return fail(-32602, `unknown resource "${p.uri}"`);
          return reply({ contents: [{ uri: p.uri, mimeType: "text/markdown", text: skill.raw }] });
        }
        if (p.uri === "etude://skills/etude") {
          const skill = readBundledSkill("etude");
          if (!skill) return fail(-32602, `unknown resource "${p.uri}"`);
          return reply({ contents: [{ uri: p.uri, mimeType: "text/markdown", text: skill.raw }] });
        }
        if (p.uri === "etude://etudim/guide") {
          return reply({ contents: [{ uri: p.uri, mimeType: "text/markdown", text: etudimGuide("all") }] });
        }
        return fail(-32602, `unknown resource "${p.uri}"`);
      }
      if (method === "prompts/list") {
        return reply({
          prompts: [
            {
              name: "etude-tutor",
              description: "Activate Etude's first-principles, visual-first tutoring mode using Etudim widgets, active checks, Notebook notes, and spaced-repetition decks.",
              arguments: [
                { name: "topic", description: "Optional topic or concept to study.", required: false },
                { name: "level", description: "Optional learner background or starting depth.", required: false },
                { name: "deck", description: "Optional Etude deck name to connect practice cards to.", required: false },
              ],
            },
          ],
        });
      }
      if (method === "prompts/get") {
        if (typeof p.name !== "string" || !p.name) return fail(-32602, "missing prompt name");
        if (p.name !== "etude-tutor") return fail(-32602, `unknown prompt "${p.name}"`);
        if (p.arguments !== undefined && p.arguments !== null && !isPlainObj(p.arguments)) {
          return fail(-32602, "arguments must be an object");
        }
        const argsObj: Json = isPlainObj(p.arguments) ? p.arguments : {};
        const focus: string[] = [];
        if (typeof argsObj.topic === "string" && argsObj.topic.trim()) focus.push(`Topic: ${argsObj.topic.trim()}`);
        if (typeof argsObj.level === "string" && argsObj.level.trim()) focus.push(`Level: ${argsObj.level.trim()}`);
        if (typeof argsObj.deck === "string" && argsObj.deck.trim()) focus.push(`Deck: ${argsObj.deck.trim()}`);
        const text = focus.length ? `${tutorPromptText()}\n\n## Session focus\n\n${focus.join("\n")}` : tutorPromptText();
        return reply({
          description: "Activate Etude's first-principles, visual-first tutoring mode using Etudim widgets, active checks, Notebook notes, and spaced-repetition decks.",
          messages: [{ role: "user", content: { type: "text", text } }],
        });
      }
      if (method.startsWith("notifications/")) return;
      return fail(-32601, `no method ${method}`);
    };

    await new Promise<void>((done) => {
      let buf = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (chunk: string) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (line)
            chain = chain
              .then(async () => {
                await handle(line);
              })
              .catch((e) => {
                let reqId: unknown = null;
                try {
                  const raw = JSON.parse(line);
                  if (isPlainObj(raw) && raw.id !== undefined) reqId = raw.id;
                } catch {}
                try {
                  send({ jsonrpc: "2.0", id: reqId, error: { code: -32603, message: (e as Error)?.message || "internal error" } });
                } catch {}
              });
        }
      });
      process.stdin.on("end", () => void chain.finally(() => done()));
    });
    return undefined;
  },
});
