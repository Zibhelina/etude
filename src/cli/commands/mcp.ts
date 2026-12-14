// Stdio MCP server. Each CLI step opens and closes the collection so the app can stay open.
import { command } from "../registry.ts";
import { serveMcp } from "./mcp-protocol.ts";
import { createMcpTools } from "./mcp-tools.ts";

command({
  name: "mcp",
  summary: "Serve the collection to an AI agent over the Model Context Protocol (stdio): tools for Home, notes, calendars, read-only plugin info, widget_ui, and etudim, plus etude_help, etude_run, prompts, and skill resources.",
  description:
    "Add it to an agent's MCP servers as the command `etude mcp --db <collection>` (or with ETUDE_DB set). Each CLI step opens and closes the collection, so the app can stay open: a page open in it takes the change live. Also exposes the optional `etude-tutor` MCP prompt and Markdown resources (`etude://skills/etude-tutor`, `etude://skills/etude`, `etude://etudim/guide`). With --read-only, tools that write are left out, `etudim` refuses `save_note`, and etude_run refuses commands that write. With --slim (or ETUDE_MCP_PROFILE=slim), list only etude_help and etude_run. Run one argv or a batch of up to 8 steps; stops on failure without rollback. With --core (or ETUDE_MCP_PROFILE=core), everyday note tools, home_summary, calendar_read/calendar_write, plugins_info, widget_ui, etudim, and etude_help/etude_run are listed upfront while block, kanban, organize and view (incl. view sidebar-items, view workspace, and view home) stay reachable via etude_help + etude_run (or direct tool call). serve, update, agent, db restore, external calendar feed fetches, mutating plugin commands, `skill install`, disk writes via `etudim render --out`, key or sign-in commands and changes to agent profiles (`etude agents add`, `edit`…) aren't available.",
  flags: [
    { name: "read-only", type: "boolean", description: "Only tools that read." },
    { name: "core", type: "boolean", description: "List everyday note, home_summary, calendar, plugin-info, widget_ui, and etudim tools plus etude_help and etude_run." },
    { name: "slim", type: "boolean", description: "List only etude_help and etude_run; does not change permissions." },
  ],
  noDb: true,
  examples: ["etude mcp --db ~/Etude/etude.db", "claude mcp add etude -- etude mcp --db ~/Etude/etude.db"],
  output: "JSON-RPC messages on stdout until stdin closes",
  async run(ctx) {
    const tools = await createMcpTools(ctx);
    await serveMcp(tools, process.stdin.setEncoding("utf8"), (line) => process.stdout.write(line));
  },
});
