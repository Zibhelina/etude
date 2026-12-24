// What an MCP tool is, the helpers that build one, and the tools outside the Notebook.
import { CliError } from "../registry.ts";
import { NOTIFICATION_KINDS } from "../../core/notifications.ts";

export type Json = Record<string, unknown>;
export interface Tool {
  name: string;
  description: string;
  inputSchema: Json;
  /** The CLI argv for a call, plus what goes on stdin. */
  argv(a: Json): { argv: string[]; stdin?: string };
  writes?: boolean;
}

export const str = (description?: string) => ({ type: "string", description });
export const num = (description?: string) => ({ type: "number", description });
export const bool = (description?: string) => ({ type: "boolean", description });
export const NOTE = str("ID/prefix (8+), title, path or open-folder fs: ID/path.");
/** `--name=value`, so a value starting with "-" (a Markdown list) isn't read as a flag. */
export const flag = (name: string, v: unknown) => (v === undefined || v === null || v === false ? [] : v === true ? [`--${name}`] : [`--${name}=${v}`]);
export const pos = (v: unknown, name: string): string => {
  if (v === undefined || v === null || v === "") throw new CliError(`${name} is required`);
  return String(v);
};

export const BATCH_LIMIT = 8;
const stepProperties = {
  argv: { type: "array", items: { type: "string" } },
  stdin: str("Text for -"),
};

export function validStep(step: Json): step is Json & { argv: string[]; stdin?: string } {
  return Array.isArray(step.argv) && step.argv.every((x: unknown) => typeof x === "string") &&
    !!step.argv[step.argv[0] === "etude" ? 1 : 0]?.trim() && (step.stdin === undefined || typeof step.stdin === "string");
}

/** Listed before the Notebook's tools. */
export const NOTIFY_TOOL: Tool = {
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
};

/** Home, Calendar, plugins, visuals and the CLI itself: listed after the Notebook's tools. */
export const APP_TOOLS: Tool[] = [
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
export const isPlainObj = (v: unknown): v is Json => v !== null && typeof v === "object" && !Array.isArray(v);
