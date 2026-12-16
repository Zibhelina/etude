import type { ToolSpec } from "./agent-llm.ts";

const TOOLS: ToolSpec[] = [
  {
    name: "etude_help",
    description:
      "Search Etude's command catalog. Without a query, lists the command groups. With a query (words, or an exact command like 'deck move'), returns matching commands with their arguments, flags and examples. Look a command up here before running it.",
    parameters: { type: "object", properties: { query: { type: "string", description: "Words to search for, or a command name." } }, additionalProperties: false },
  },
  {
    name: "etude_run",
    description:
      "Run one Etude CLI command against the open collection and get its JSON output. Pass the words after `etude` as separate argv strings, e.g. [\"deck\",\"create\",\"Spanish::Verbs\"]. Use `-` as a file argument with `stdin` to pass a pack or other JSON inline. Add --dry-run to preview a write. Destructive commands ask the user first.",
    parameters: {
      type: "object",
      properties: {
        argv: { type: "array", items: { type: "string" }, description: "Command words, arguments and flags, without the leading `etude`." },
        json: { type: "object", description: "JSON given to the command as stdin (for `-` arguments), as an object: a pack for pack import, fields for item add. Prefer this over stdin for JSON.", additionalProperties: true },
        stdin: { type: "string", description: "Plain text given to the command as stdin (for `-` arguments), when it isn't JSON." },
      },
      required: ["argv"],
      additionalProperties: false,
    },
  },
  {
    name: "read_attachment",
    description: "Read a file the user attached, by its id. PDFs are read by page (page: 1, or a range like '2-4'); other text files in chunks of 12000 characters (offset).",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string" },
        page: { type: "string", description: "PDF page or range, e.g. '1' or '3-5'." },
        offset: { type: "number", description: "Character offset for text files." },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "plan",
    description:
      "Show the user your plan for a request with several steps, as a checklist, and keep it current: send the whole list each time, with one step in_progress at a time and each finished one completed. Skip it for a request of one or two steps.",
    parameters: {
      type: "object",
      properties: {
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: { content: { type: "string", description: "The step, in a few words, in the user's language." }, status: { type: "string", enum: ["pending", "in_progress", "completed"] } },
            required: ["content", "status"],
            additionalProperties: false,
          },
        },
      },
      required: ["steps"],
      additionalProperties: false,
    },
  },
  {
    name: "ui",
    description:
      "Change what the user sees in the app. `navigate` opens a path: /start (Home), / (decks / library), /deck?name=<deck>, /browse?q=<search>, /types, /types/<id>, /market, /stats, /calendar, /agenda, /agents, /settings, /study?deck=<deck>, /study?mode=warmup, /notes?id=<note id> (a Notebook page). `refresh` reloads the current page.",
    parameters: {
      type: "object",
      properties: { action: { type: "string", enum: ["navigate", "refresh"] }, path: { type: "string" } },
      required: ["action"],
      additionalProperties: false,
    },
  },
];

/** The screen tools, offered only when the message came from the app (it has to answer them). */
const SCREEN_SPECS: ToolSpec[] = [
  {
    name: "read_screen",
    description:
      "Read the text visible in the Etude window right now: the open page, its tabs and panes, the card on screen, dialogs. Fresh on every call, so it also shows a page you just opened with ui navigate. Answers and private fields of a card being answered are left out.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "screenshot",
    description:
      "A picture of the Etude window as the user sees it (without this chat panel). Use it when layout, a drawing, a canvas, a PDF page or an image matters; read_screen is cheaper for text. Only Etude's own window, never the rest of the computer.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "ask_question",
    description:
      "Ask the user one or more structured questions with clickable options directly in the chat. Prefer this over listing numbered choices in plain text whenever you need the user to pick between concrete options, approaches, or preferences.",
    parameters: {
      type: "object",
      properties: {
        questions: {
          type: "array",
          minItems: 1,
          maxItems: 8,
          items: {
            type: "object",
            properties: {
              question: { type: "string", description: "The question to ask, in the user's language. Use distinct question text for each field." },
              header: { type: "string", description: "Optional short label (1-3 words) for this question." },
              multiSelect: { type: "boolean", description: "Allow selecting multiple options. Defaults to false." },
              allowOther: { type: "boolean", description: "Include a free-text 'Other' option. Defaults to true." },
              options: {
                type: "array",
                minItems: 1,
                maxItems: 12,
                items: {
                  type: "object",
                  properties: {
                    label: { type: "string", description: "Concise choice label." },
                    description: { type: "string", description: "Optional brief explanation of this choice." },
                    recommended: { type: "boolean", description: "Mark this choice as recommended." },
                  },
                  required: ["label"],
                  additionalProperties: false,
                },
              },
            },
            required: ["question", "options"],
            additionalProperties: false,
          },
        },
      },
      required: ["questions"],
      additionalProperties: false,
    },
  },
];

export function toolSpecsFor(screen: boolean, provider: { vision?: boolean } | null): ToolSpec[] {
  return screen ? [...TOOLS, ...SCREEN_SPECS.filter((t) => t.name !== "screenshot" || provider?.vision !== false)] : TOOLS;
}
