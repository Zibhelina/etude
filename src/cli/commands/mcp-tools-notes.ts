// The Notebook's MCP tools (notes_*).
import { CliError } from "../registry.ts";
import { DATABASE_READS, DATABASE_WRITES } from "../../core/agent-guard.ts";
import { bool, flag, isPlainObj, type Json, NOTE, num, pos, str, type Tool } from "./mcp-tools-core.ts";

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

function checkReplacement(a: Json): asserts a is Json & { old: string; new: string } {
  if (typeof a.old !== "string" || typeof a.new !== "string") throw new CliError('old and new must be strings (use "" to delete)');
}

/** The Notebook's tools, in the order they are listed. */
export const NOTES_TOOLS: Tool[] = [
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
];
