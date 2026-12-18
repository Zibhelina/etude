import { CliError, type Ctx } from "../registry.ts";
import { DATABASE_READS, DATABASE_WRITES, mcpRefusal, PROFILE_WRITES } from "../../core/agent-guard.ts";
import { NOTIFICATION_KINDS } from "../../core/notifications.ts";
import { widgetUiGuide } from "../../core/widget-ui-guide.ts";
import { validateWidgetSpec } from "../../core/widget-spec-schema.ts";
import { etudimGuide, renderEtudimHtml, validateEtudimSpec } from "../../core/etudim.ts";

const DENY = ["serve", "terminal", "update", "mcp", "agent", "db restore", "settings chatgpt login", "settings chatgpt logout", "settings chatgpt import", "settings key set", "settings key unset", "market publish", "media prune", ...PROFILE_WRITES];

type Json = Record<string, unknown>;
interface Tool {
  name: string;
  description: string;
  inputSchema: Json;
  /** The CLI argv for a call, plus what goes on stdin. */
  argv(a: Json): { argv: string[]; stdin?: string };
  writes?: boolean;
}

const str = (description?: string) => ({ type: "string", description });
const num = (description?: string) => ({ type: "number", description });
const bool = (description?: string) => ({ type: "boolean", description });
const NOTE = str("ID/prefix (8+), title, path or open-folder fs: ID/path.");
/** `--name=value`, so a value starting with "-" (a Markdown list) isn't read as a flag. */
const flag = (name: string, v: unknown) => (v === undefined || v === null || v === false ? [] : v === true ? [`--${name}`] : [`--${name}=${v}`]);
const pos = (v: unknown, name: string): string => {
  if (v === undefined || v === null || v === "") throw new CliError(`${name} is required`);
  return String(v);
};
const VALID_NOTE_KINDS = new Set(["page", "folder", "file", "web", "kanban", "database", "canvas", "pdf"]);

const ELEMENT_PROPS: Record<string, Json> = {
  x: num("Left"),
  y: num("Top"),
  width: num(),
  height: num(),
  dx: num("Move right"),
  dy: num("Move down"),
  text: str(),
  color: str("Stroke/text: #rrggbb or color name"),
  background: str("Fill color or transparent"),
  fill: { type: "string", enum: ["solid", "hachure", "cross-hatch", "zigzag"] },
  stroke_width: num("1, 2 or 4"),
  stroke_style: { type: "string", enum: ["solid", "dashed", "dotted"] },
  roughness: num("0 clean, 1 hand-drawn, 2 sketchy."),
  opacity: num("0–100"),
  font_size: num("Default 20"),
  font: { type: "string", enum: ["hand", "normal", "code"] },
  align: { type: "string", enum: ["left", "center", "right"] },
  from: str("Start element ID"),
  to: str("End element ID"),
  points: { type: "array", items: { type: "array", items: { type: "number" } }, description: "Relative to x,y" },
  head: { type: "string", enum: ["arrow", "triangle", "dot", "bar", "none"] },
  link: str(),
  frame: str(),
  file: str("Image path to copy"),
  order: { type: "string", enum: ["front", "back"] },
};

const BATCH_LIMIT = 8;
const stepProperties = {
  argv: { type: "array", items: { type: "string" } },
  stdin: str("Text for -"),
};

const TOOLS: Tool[] = [
  {
    name: "notify",
    description: "Manage the local inbox. Send requires title. Read and dismiss require id.",
    inputSchema: {
      type: "object", required: ["action"], additionalProperties: false,
      properties: {
        action: { type: "string", enum: ["send", "list", "read", "read_all", "dismiss", "clear"] },
        title: str(), body: str(), chat_id: str(), note_id: str(), route: str(), kind: { type: "string", enum: NOTIFICATION_KINDS },
        silent: bool(), id: str(), unread: bool(), limit: { type: "integer", minimum: 1, maximum: 200 },
      },
    },
    argv(a) {
      const fields = this.inputSchema.properties as Record<string, Json>;
      for (const [key, value] of Object.entries(a)) {
        const type = fields[key]?.type;
        if (!type || (type === "integer" ? !Number.isInteger(value) : typeof value !== type)) throw new CliError("Invalid notification field " + key);
      }
      switch (a.action) {
        case "send": return { argv: ["notify", "send", ...flag("title", a.title), ...flag("body", a.body), ...flag("chat", a.chat_id),
          ...flag("note", a.note_id), ...flag("route", a.route), ...flag("kind", a.kind), ...flag("silent", a.silent)] };
        case "list": return { argv: ["notify", "list", ...flag("unread", a.unread), ...flag("limit", a.limit)] };
        case "read_all": return { argv: ["notify", "read", "--all"] };
        case "clear": return { argv: ["notify", "clear"] };
        case "read":
        case "dismiss": return { argv: ["notify", a.action, "--", pos(a.id, "id")] };
        default: throw new CliError("Unknown notification action");
      }
    },
  },
  {
    name: "notes_tree",
    description: "List the Notes tree with kinds and short IDs, or full paths as JSON.",
    inputSchema: { type: "object", properties: { under: str("Folder or page"), depth: num("Max levels"), paths: bool("Full paths as JSON") } },
    argv: (a) => ({ argv: ["note", "tree", ...flag("depth", a.depth), ...flag("paths", a.paths), ...(a.under !== undefined && a.under !== null && a.under !== "" ? ["--", String(a.under)] : [])] }),
  },
  {
    name: "notes_search",
    description: "Match every word in title or body; title matches first, with snippets.",
    inputSchema: { type: "object", properties: { query: str(), limit: num("Default 20") }, required: ["query"] },
    argv: (a) => ({ argv: ["note", "search", ...flag("limit", a.limit), "--", ...String(a.query ?? "").split(/\s+/).filter(Boolean)] }),
  },
  {
    name: "notes_read",
    description: "Read note metadata and body (Markdown, file, board, canvas JSON or folder). Use blocks for pages (* = rich), lines for files.",
    inputSchema: { type: "object", properties: { note: NOTE, blocks: bool("Number page blocks"), lines: bool("Number file lines") }, required: ["note"] },
    argv: (a) => ({ argv: ["note", "read", ...flag("blocks", a.blocks), ...flag("lines", a.lines), "--", pos(a.note, "note")] }),
  },
  {
    name: "notes_create",
    description: "Create a page (default), folder, file, HTML web note, board, database, canvas or PDF. Markdown copies local images.",
    inputSchema: {
      type: "object",
      properties: {
        title: str("Include extension for files"),
        parent: str("Folder/page; default root"),
        kind: { type: "string", enum: ["page", "folder", "file", "web", "kanban", "database", "canvas", "pdf"] },
        markdown: str("Page body; tasks - [ ] / - [/] / - [x], images ![alt|320](src)"),
        content: str("File text or HTML"),
        columns: str("Comma-separated column names"),
        template: str(),
        pdf: str(),
        icon: str(),
      },
      required: ["title"],
    },
    argv: (a) => {
      const kind = String(a.kind ?? (a.pdf ? "pdf" : a.content !== undefined ? "file" : "page"));
      if (!VALID_NOTE_KINDS.has(kind)) throw new CliError(`no kind ${kind}`);
      if (kind === "database") return { argv: ["note", "db", "create", ...flag("template", a.template), ...flag("parent", a.parent), ...flag("icon", a.icon), "--", pos(a.title, "title")] };
      const k = kind === "page" ? [] : kind === "file" ? ["--file"] : kind === "pdf" ? [`--pdf=${a.pdf ?? ""}`] : [`--${kind}`];
      const body = kind === "page" && a.markdown !== undefined ? { argv: ["--md=-"], stdin: String(a.markdown) } : (kind === "file" || kind === "web") && a.content !== undefined ? { argv: ["--content=-"], stdin: String(a.content) } : { argv: [] as string[] };
      return { argv: ["note", "new", ...k, ...flag("parent", a.parent), ...flag("icon", a.icon), ...flag("columns", a.columns), ...body.argv, "--", pos(a.title, "title")], stdin: body.stdin };
    },
    writes: true,
  },
  {
    name: "notes_append",
    description: "Insert Markdown, rich JSON blocks or file text without replacing existing content. Default: append.",
    inputSchema: {
      type: "object",
      properties: { note: NOTE, markdown: str("Or plain file text"), json: str("Node, list or doc JSON"), under: str(), at: num("Before block (0-based) or line (1-based)"), top: bool() },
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
    description: "Replace exact text from notes_read once (or all). Empty new deletes. For rich blocks (*) prefer notes_block over lossy force.",
    inputSchema: { type: "object", properties: { note: NOTE, old: str(), new: str(), all: bool(), force: bool("Allow lossy Markdown rewrite") }, required: ["note", "old", "new"] },
    argv: (a) => {
      checkReplacement(a);
      return { argv: ["note", "patch", `--old=${a.old}`, "--new=-", ...flag("all", a.all), ...flag("force", a.force), "--", pos(a.note, "note")], stdin: a.new };
    },
    writes: true,
  },
  {
    name: "notes_block",
    description: "Get or edit rich page blocks by index from notes_read with blocks=true. Get a node first to learn its JSON shape.",
    inputSchema: {
      type: "object",
      properties: { note: NOTE, n: num("Zero-based"), action: { type: "string", enum: ["get", "set", "move", "delete"] }, json: { description: "Node, list or JSON string" }, markdown: str(), to: num("Insert before"), count: num("Move/delete count") },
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
    description: "List or edit Excalidraw elements. Bind arrows with from/to. Atomic batch ops can reference an earlier add by its as alias.",
    inputSchema: {
      type: "object",
      properties: {
        canvas: str("Canvas ID, title, path or fs: ID"),
        action: { type: "string", enum: ["list", "add", "edit", "delete", "batch"] },
        type: { type: "string", enum: ["rectangle", "ellipse", "diamond", "text", "arrow", "line", "image", "frame"] },
        element: str("Edit: ID or 4+ prefix"),
        elements: { type: "array", items: { type: "string" }, description: "Delete: IDs" },
        ops: { type: "array", items: { type: "object" }, description: "Ordered add/edit/delete objects" },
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
    description: "Manage a kanban board: show cards, read a card, add/move/edit/archive cards, or edit columns.",
    inputSchema: {
      type: "object",
      properties: {
        board: str("ID, title or path"),
        action: { type: "string", enum: ["show", "card", "add", "move", "edit", "archive", "restore", "column"] },
        card: str("ID or exact title; add: new title"),
        column: str("Name, ID or 1-based number"),
        at: num("Zero-based position"),
        title: str(),
        due: str("YYYY-MM-DD, today, tomorrow, or none."),
        labels: { type: "array", items: { type: "string" }, description: "name[:color]; replaces on edit" },
        cover: { type: "string", enum: ["grey", "red", "orange", "gold", "green", "teal", "blue", "purple", "pink", "none"] },
        markdown: str("Whole card body"),
        old: str("Exact text to replace"),
        new: str("Replacement; empty deletes"),
        append: str(),
        rename: str(),
        color: { type: "string", enum: ["grey", "red", "orange", "gold", "green", "teal", "blue", "purple", "pink"] },
        limit: num("Column limit; 0 unlimits"),
        done: bool("Done column"),
        remove: bool("Remove column and archive cards"),
        full: bool("Include pages as JSON"),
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
          if (a.old !== undefined || a.new !== undefined) checkReplacement(a);
          const labels = Array.isArray(a.labels) && !a.labels.length ? ["--no-labels"] : [];
          const body = a.markdown !== undefined ? { argv: ["--md=-"], stdin: String(a.markdown) } : a.append !== undefined ? { argv: ["--append=-"], stdin: String(a.append) } : { argv: [] as string[], stdin: undefined };
          if (a.markdown !== undefined && a.append !== undefined) throw new CliError("markdown replaces the page and append adds to it: pick one");
          return { argv: ["note", "kanban", "edit", ...flag("title", a.title), ...meta, ...labels, ...(a.old !== undefined ? [`--old=${a.old}`, `--new=${a.new}`] : []), ...body.argv, "--", b, need("card")], stdin: body.stdin };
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
    name: "notes_database",
    description: "Notebook database by id/title. Pass row, property, view, automation or query as data. Use data.csv/data.database to import, data.format/view to export. Confirm removals.",
    inputSchema: {
      type: "object",
      properties: {
        database: str(), action: { type: "string", enum: [...DATABASE_READS, ...DATABASE_WRITES] },
        id: str("Row, prop, template, view or automation id"), data: { type: "object" }, confirm: bool(),
      },
      required: ["database"],
    },
    argv: (a) => {
      const rawAction = String(a.action ?? "show");
      const action = rawAction === "restore-prop" ? "prop-restore" : rawAction;
      if (!DATABASE_READS.includes(action) && !DATABASE_WRITES.includes(action)) throw new CliError("unknown database action");
      const db = pos(a.database, "database");
      const argv = ["note", "db", action];
      const data = a.data ?? {};
      if (!isPlainObj(data)) throw new CliError("data must be an object");
      if (action === "create") {
        const dbPayload = data.database ?? data.data ?? (data.type === "database" ? data : undefined);
        if (dbPayload !== undefined) {
          const jsonStr = typeof dbPayload === "string" ? dbPayload : JSON.stringify(dbPayload);
          return { argv: [...argv, ...flag("parent", data.parent), ...flag("icon", data.icon), "--data=-", "--", db], stdin: jsonStr };
        }
        return { argv: [...argv, ...flag("template", data.template), ...flag("parent", data.parent), ...flag("icon", data.icon), "--", db] };
      }
      if (action === "export") return { argv: [...argv, ...flag("as", data.format), ...flag("view", data.view ?? data.viewId), "--", db] };
      if (action === "import-csv") return { argv: [...argv, "--csv=-", "--", db], stdin: pos(data.csv, "data.csv") };
      if (action === "import-json") {
        const payload = data.database ?? data.json ?? (data.type === "database" ? data : undefined);
        if (payload === undefined) throw new CliError("data.database is required");
        const jsonStr = typeof payload === "string" ? payload : JSON.stringify(payload);
        return { argv: [...argv, ...flag("mode", data.mode), "--json=-", "--", db], stdin: jsonStr };
      }
      if (action.endsWith("-rm") || action === "prop-purge") {
        if (a.confirm !== true) throw new CliError("permanent removal needs confirm: true");
        argv.push("--yes");
      } else if (!["show", "row-show", "schema"].includes(action)) {
        const payload = action === "button-run" && a.confirm !== undefined && data.confirmed === undefined
          ? { ...data, confirmed: a.confirm }
          : data;
        argv.push("--data=" + JSON.stringify(payload));
      }
      argv.push("--", db);
      if (action.endsWith("-edit") || action.endsWith("-rm") || action === "row-show" || action === "prop-restore" || action === "prop-purge" || action === "verify-row") {
        argv.push(pos(a.id, "id"));
      } else if (action === "button-run" && a.id !== undefined && a.id !== null && a.id !== "") {
        argv.push(String(a.id));
      }
      return { argv };
    },
  },
  {
    name: "notes_edit",
    description: "Change metadata or replace the entire page/file. Prefer notes_patch to preserve rich blocks.",
    inputSchema: {
      type: "object",
      properties: {
        note: NOTE,
        title: str(),
        icon: str("Emoji; empty removes"),
        markdown: str("Whole page"),
        content: str("Whole file"),
        cover: str("Preset, image path or none"),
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
    description: "Move, pin, archive, delete a note and descendants, or embed it as a portal.",
    inputSchema: {
      type: "object",
      properties: {
        note: NOTE,
        action: { type: "string", enum: ["move", "archive", "unarchive", "delete", "pin", "unpin", "portal"] },
        parent: str("Destination folder/page"),
        top: bool("Move to root"),
        index: num("Zero-based position"),
        page: str(),
        at: num("Before block; default end"),
        confirm: bool("Required for permanent deletion"),
      },
      required: ["note", "action"],
    },
    argv: (a) => {
      const note = pos(a.note, "note");
      switch (a.action) {
        case "move":
          return { argv: ["note", "move", ...(a.top ? ["--top"] : []), ...flag("index", a.index), "--", note, ...(!a.top && a.parent ? [String(a.parent)] : [])] };
        case "delete":
          if (a.confirm !== true) throw new CliError("deleting is for good: set confirm: true (archive keeps it)");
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
    description: "Control the open app: show tabs/groups/panes, sidebar-items, workspace presets, home startup, go to navigate.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["show", "open", "close", "close-others", "focus", "pin", "unpin", "icon", "move", "group", "group-edit", "ungroup", "group-close", "group-move", "resize", "zoom", "sidebar", "sidebar-items", "workspace", "home", "pages", "panel", "go"] },
        note: str("Note or tab ID; omit to open blank"),
        tabs: { type: "array", items: { type: "string" } },
        where: { type: "string", enum: ["right", "left", "top", "bottom", "tab", "replace"] },
        beside: str("Pane to open beside/in; default focused"),
        pane: str("Number (1-based), tab or chat; move also accepts panel"),
        before: str(),
        side: { type: "string", enum: ["right", "left", "top", "bottom"] },
        group: str("Group ID or name"),
        name: str(),
        color: str(),
        fold: { type: "boolean", description: "Collapse group" },
        icon: str("Pinned emoji or clear"),
        size: { type: "number", description: "Split share 0.05–0.95" },
        zoom: str("in/out/reset or 50%–300%"),
        mode: { type: "string", enum: ["open", "rail", "none"] },
        show: { type: "array", items: { type: "string" }, description: "Sidebar routes/screens" },
        hide: { type: "array", items: { type: "string" }, description: "Sidebar routes/screens" },
        only: { type: "array", items: { type: "string" }, description: "Keep only these routes" },
        reset: bool("Restore default sidebar"),
        preset: { type: "string", enum: ["study", "agents", "calendar", "flashcards", "notes"] },
        go: bool("Navigate now"),
        open: { type: "boolean", description: "Pages or panel visibility" },
        route: str("Screen or path; home=/start, library=/"),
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
    description: "Morning Desk: due, overdue, warmup, recent work, progress and upcoming week.",
    inputSchema: { type: "object", properties: {} },
    argv: () => ({ argv: ["home", "summary"] }),
  },
  {
    name: "calendar_read",
    description: "Read calendars, expanded events in [start,end), raw event by ID, exam/task agenda or raw ICS export.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["calendars", "events", "get", "agenda", "export_ics"] },
        start: str("Date or ISO time; default today"),
        end: str("Exclusive; default +30 days"),
        calendar: str("Calendar ID or name"),
        calendars: { type: "array", items: { type: "string" }, description: "IDs or names" },
        include_cancelled: bool(),
        query: str("Event substring"),
        id: str(),
        past: bool("Include past exams"),
        forecast: bool("Include daily due counts"),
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
    description: "Write local calendars/events or upsert ICS. Recurring edits need scope and occurrence. Delete calendar needs confirm.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["add_event", "update_event", "remove_event", "create_calendar", "edit_calendar", "delete_calendar", "import_ics"],
        },
        id: str(),
        calendar: str("Calendar ID or name"),
        name: str(),
        title: str(),
        start: str("ISO time or YYYY-MM-DD"),
        end: str("Exclusive ISO time or date"),
        all_day: bool(),
        timezone: str("IANA zone; empty clears"),
        rrule: str("RFC 5545; empty clears"),
        scope: { type: "string", enum: ["this", "following", "all"] },
        occurrence: str("Original occurrenceKey for this/following"),
        location: str(),
        url: str("http(s) or mailto; empty clears"),
        description: str(),
        color: str("#rrggbb; empty clears"),
        visible: bool(),
        default: bool("Default calendar"),
        order: num("Calendar sort index"),
        reminders: { type: "array", items: { type: "number" }, description: "Minutes before; [] clears" },
        status: { type: "string", enum: ["confirmed", "tentative", "cancelled"] },
        linked_note: str("Note ID; empty clears"),
        linked_deck: str("Deck name; empty clears"),
        ics: str("Raw iCalendar text, not a path"),
        confirm: bool("Required to delete calendar"),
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
          if (a.confirm !== true) throw new CliError("deleting a calendar removes all its events: set confirm: true");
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
    description: "Inspect plugin permissions and UI, or validate inline CSS/layout without installing or changing anything.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "show", "validate_ui"] },
        id: str(),
        css: str(),
        layout: { description: "Layout object or JSON string" },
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
    description: "Widget guide or spec validation. For HTML rendering use etudim.",
    inputSchema: {
      type: "object",
      properties: {
        section: {
          type: "string",
          enum: ["all", "specs", "tokens", "components", "examples"],
        },
        validate: {
          type: "object",
          description: "Widget JSON to check",
        },
      },
    },
    argv: () => ({ argv: [] }),
  },
  {
    name: "etudim",
    description: "Guide, validate a widget spec, or render spec/script to HTML. Optional save_note writes a web note; no disk output.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["guide", "validate", "render"],
          description: "Default guide; specify render for HTML",
        },
        section: {
          type: "string",
          enum: ["all", "specs", "tokens", "components", "examples", "scene"],
        },
        spec: {
          type: "object",
          description: "Widget JSON (see guide)",
        },
        validate: {
          type: "object",
          description: "Spec to validate",
        },
        script: str("JS with root, EtudeWidgets, EtudeManimWidgets, spec"),
        title: str(),
        mode: {
          type: "string",
          enum: ["etude-hosted", "standalone"],
          description: "Hosted by default; standalone works offline",
        },
        engine: {
          type: "string",
          enum: ["auto", "manim", "base"],
        },
        save_note: {
          type: "object",
          properties: {
            title: str(),
            parent: str("Folder or page"),
          },
          required: ["title"],
          description: "Save to Notebook unless read-only",
        },
      },
    },
    argv: () => ({ argv: [] }),
  },
  {
    name: "etude_help",
    description: "Discover CLI groups, search commands with syntax and examples, or query widget for UI specs. Use before etude_run.",
    inputSchema: { type: "object", properties: { query: str("Group, keywords or widget") } },
    argv: () => ({ argv: [] }),
  },
  {
    name: "etude_run",
    description: "Run Etude argv (e.g. [\"deck\",\"list\"]) OR a batch of 1–8 {argv,stdin?} steps. Sequential; stops on error, no rollback. Use --dry-run before confirming with --yes.",
    inputSchema: {
      type: "object",
      properties: {
        ...stepProperties,
        batch: {
          type: "array", minItems: 1, maxItems: BATCH_LIMIT,
          items: {
            type: "object", additionalProperties: false, required: ["argv"],
            properties: { ...stepProperties, argv: { ...stepProperties.argv, minItems: 1 } },
          },
        },
      },
    },
    argv: (a) => {
      if (!validStep(a)) throw new CliError("expected nonempty argv (string array) and optional stdin (string)");
      return { argv: a.argv[0] === "etude" ? a.argv.slice(1) : a.argv, stdin: a.stdin };
    },
  },
];

const DEFERRED_TOOLS = new Set(["notes_block", "notes_kanban", "notes_database", "notes_organize", "notes_view"]);
type ToolResult = { text: string; isError: boolean; data?: unknown };
export const isPlainObj = (v: unknown): v is Json => v !== null && typeof v === "object" && !Array.isArray(v);

function jsonResult(data: object, isError = false): ToolResult {
  return { text: JSON.stringify(data), isError, data };
}

function checkReplacement(a: Json): asserts a is Json & { old: string; new: string } {
  if (typeof a.old !== "string" || typeof a.new !== "string") throw new CliError('old and new must be strings (use "" to delete)');
}

function validStep(step: Json): step is Json & { argv: string[]; stdin?: string } {
  return Array.isArray(step.argv) && step.argv.every((x: unknown) => typeof x === "string") &&
    !!step.argv[step.argv[0] === "etude" ? 1 : 0]?.trim() && (step.stdin === undefined || typeof step.stdin === "string");
}

function batchSteps(a: Json): Json[] {
  if (Object.keys(a).some((k) => k !== "batch")) throw new CliError("Use batch alone, not with argv or stdin");
  if (!Array.isArray(a.batch) || !a.batch.length || a.batch.length > BATCH_LIMIT) throw new CliError(`batch requires 1–${BATCH_LIMIT} steps`);
  for (const [i, step] of a.batch.entries()) {
    if (!isPlainObj(step) || Object.keys(step).some((k) => k !== "argv" && k !== "stdin") || !validStep(step)) {
      throw new CliError(`batch[${i}] must contain nonempty argv (string array) and optional stdin (string) only`);
    }
  }
  return a.batch;
}

export async function createMcpTools(ctx: Pick<Ctx, "flags" | "dbPath">) {
  const { run, resolveCommand, parseInvocation, wantsHelp, VERSION } = await import("../run.ts");
  const { helpText } = await import("../../core/agent.ts");
  const readOnly = !!ctx.flags["read-only"];
  const profile = ctx.flags.slim ? "slim" : ctx.flags.core ? "core" : process.env.ETUDE_MCP_PROFILE;
  const tools = TOOLS.filter((t) => !(readOnly && t.writes)).map((t) => {
    if (!readOnly || (t.name !== "notes_database" && t.name !== "notify")) return t;
    const inputSchema = structuredClone(t.inputSchema);
    if (!isPlainObj(inputSchema.properties) || !isPlainObj(inputSchema.properties.action)) throw new Error("Missing database action schema");
    inputSchema.properties.action.enum = t.name === "notify" ? ["list"] : DATABASE_READS;
    return { ...t, inputSchema };
  });
  const listedTools = tools.filter(({ name }) => {
    if (profile === "slim") return name === "etude_help" || name === "etude_run";
    return profile !== "core" || !DEFERRED_TOOLS.has(name);
  });
  const exec = async (argv: string[], stdin = "") => {
    let out = "", err = "", json = false;
    const code = await run(["--db", ctx.dbPath, ...argv], {
      stdout: (s, format) => { out += s; json = format === "json"; },
      stderr: (s) => (err += s), stdin: () => stdin, isTTY: false, env: process.env,
    }, { mcp: true });
    return { code, out, err, json };
  };
  const call = async (name: string, a: Json): Promise<ToolResult> => {
    const t = tools.find((x) => x.name === name);
    if (!t) return { text: `unknown tool "${name}"`, isError: true };
    if (name === "widget_ui") {
      if (a && typeof a === "object" && "validate" in a && a.validate !== undefined) {
        const res = validateWidgetSpec(a.validate);
        return jsonResult(res.ok ? { ok: true, kind: res.spec.kind } : { ok: false, errors: res.errors });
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
        return jsonResult(validateEtudimSpec(target));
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
          } catch {
            // Keep the title fallback for non-JSON CLI output.
          }
          return jsonResult({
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
          });
        }
        return jsonResult(rendered);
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
        if (parsed && Object.hasOwn(parsed.values, "db")) return { text: "--db can't be used here: the server works on its own collection", isError: true };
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
    const ownVal = (obj: Record<string, unknown> | undefined, k: string) => (obj && Object.hasOwn(obj, k) ? obj[k] : undefined);
    const isDry = !!(cmd && Object.hasOwn(cmd, "dryRun") && cmd.dryRun) && !!ownVal(parsed?.values, "dry-run");
    const writesFile = !!(
      (parsed && (ownVal(parsed.values, "out") || ownVal(parsed.values, "output"))) ||
      (!parsed && flagPart.some((a) => a === "-o" || a === "--out" || a === "--output" || a.startsWith("--out=") || a.startsWith("--output=")))
    );
    const readOnlySafeTool = (name === "calendar_read" || name === "notes_database" && cmd?.name === "note db export") && !writesFile;
    if (readOnly && !readOnlySafeTool && ((cmd && Object.hasOwn(cmd, "writes") && cmd.writes) || writesFile) && !isDry && !isHelp)
      return { text: `\`etude ${cmd?.name ?? inv.argv.join(" ")}\` writes, and this server is read-only`, isError: true };
    const r = await exec(inv.argv, inv.stdin ?? "");
    const text = (r.out || "").trim() + (r.code !== 0 ? (r.out ? "\n" : "") + (r.err || `exit ${r.code}`).trim() : "");
    return { text: text || "(done)", isError: r.code !== 0, data: r.json && !r.code ? JSON.parse(r.out) : undefined };
  };

  // Validate the entire envelope before writes. Each step uses exactly the single-call policy.
  const batch = async (args: Json): Promise<ToolResult> => {
    const results = [];
    for (const step of batchSteps(args)) {
      let r: ToolResult;
      try {
        r = await call("etude_run", step);
      } catch (e) {
        r = { text: (e as Error).message, isError: true };
      }
      if (r.isError) {
        results.push({ ok: false, error: r.text });
        return jsonResult({ results }, true);
      }
      results.push({ ok: true, result: r.data === undefined ? r.text : r.data });
    }
    return jsonResult({ results });
  };

  const dispatch = (name: string, args: Json) =>
    name === "etude_run" && Object.hasOwn(args, "batch") ? batch(args) : call(name, args);
  return { version: VERSION, readOnly, profile, listedTools, dispatch };
}
