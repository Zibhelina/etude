import type { GuardInput } from "./agent-guard.ts";
import type { ArgDescriptor, CommandDescriptor, FlagDescriptor } from "./command-contract.ts";
import type { Etude } from "./engine.ts";
import { widgetUiGuide } from "./widget-ui-guide.ts";

/** Commands the agent may never run: they restart or replace things, or touch credentials (sign-in steps, two-step sign-in). */
// `media prune` deletes files, which an undo (a database snapshot) can't bring back.
export const AGENT_DENY = ["serve", "terminal", "update", "mcp", "settings chatgpt login", "settings chatgpt logout", "settings chatgpt import", "settings key set", "settings key unset", "db restore", "market publish", "sync unlock", "sync verify", "sync second-factor", "sync protect", "sync unprotect", "sync password", "account second-factor", "account authenticator", "account authenticator-confirm", "account authenticator-remove", "account two-factor-on", "account two-factor-off", "account recovery-codes", "media prune", "agent"];

export function deniedCommand(name: string) {
  return AGENT_DENY.some((d) => name === d || name.startsWith(d + " "));
}

type Description = CommandDescriptor & { flags: FlagDescriptor[] };
interface Catalog {
  commands: Description[];
  groups: { name: string; summary: string }[];
}

export interface CommandAdapter {
  catalog(): Catalog;
  resolveCommand(argv: string[]): CommandDescriptor | undefined;
  parseInvocation(argv: string[]): Omit<GuardInput, "attachmentDir"> | null;
  wantsHelp(argv: string[], cmd?: CommandDescriptor): boolean;
  execute(argv: string[], stdin: string, etude: Etude, attachmentDir: string): Promise<{ code: number; out: string; err: string }>;
}

type CommandLoader = () => Promise<CommandAdapter>;
let registered: CommandLoader | undefined;

export function registerCommandAdapter(adapter: CommandAdapter | CommandLoader) {
  registered = typeof adapter === "function" ? adapter : async () => adapter;
}

export async function loadCommands(): Promise<CommandAdapter> {
  if (!registered) throw new Error("This host hasn't registered Etude commands.");
  return registered();
}

export async function commandCatalog(): Promise<Catalog> {
  if (!registered) return { commands: [], groups: [] };
  const { commands, groups } = (await registered()).catalog();
  return { commands: commands.filter((c) => !c.legacy && !deniedCommand(c.name)), groups };
}

export function argUsage(a: Pick<ArgDescriptor, "name" | "required" | "variadic">) {
  return a.required ? `<${a.name}${a.variadic ? "..." : ""}>` : `[${a.name}${a.variadic ? "..." : ""}]`;
}

/** The catalog search behind etude_help. */
const WIDGET_UI_QUERY = /^(?:widgets?|widget[-_ ]?ui|ui[-_ ]?kit|ew-[a-z-]*|ew-)(?:\s+(specs|tokens|components|examples|all))?$/i;

export async function helpText(query: string): Promise<string> {
  const q = query.trim().toLowerCase().replace(/^etude\s+/, "");
  const widgetMatch = WIDGET_UI_QUERY.exec(q);
  if (widgetMatch) return widgetUiGuide(widgetMatch[1] ?? "all");
  const { commands: visible, groups: GROUPS } = await commandCatalog();
  if (!q) {
    return [
      "Command groups (run etude_help with a group or words to see commands):",
      ...GROUPS.filter((g) => g.name !== "agent").map((g) => `- ${g.name}: ${g.summary}. Commands: ${visible.filter((c) => c.name.startsWith(g.name + " ")).map((c) => c.name.slice(g.name.length + 1)).join(", ")}`),
      `- widget-ui: Built-in Etude Widget UI Kit (declarative kinds: tree | graph | plane | trace | plot | surface3d | equation | manim, classes, tokens, Computer Modern math typography & templates). Run etude_help("widget").`,
      `Other: ${visible.filter((c) => !c.name.includes(" ")).map((c) => c.name).join(", ")}`,
    ].join("\n");
  }
  const spec = (c: Description, full: boolean) => {
    const args = (c.args ?? []).map(argUsage).join(" ");
    const lines = [`## etude ${c.name} ${args}`.trim(), c.summary];
    if (full && c.description) lines.push(c.description);
    for (const a of c.args ?? []) lines.push(`  <${a.name}>: ${a.description}`);
    for (const f of c.flags) lines.push(`  --${f.name}${f.short ? ` (-${f.short})` : ""} ${f.type}${f.multiple ? "[]" : ""}${f.values ? ` {${f.values.join("|")}}` : ""}: ${full ? f.description : f.description.slice(0, 140)}`);
    const tags = [c.writes && "writes", c.dryRun && "supports --dry-run", c.confirm && "asks the user to confirm"].filter(Boolean);
    if (tags.length) lines.push(`  (${tags.join(", ")})`);
    if (c.output) lines.push(`  output: ${c.output}`);
    for (const ex of (c.examples ?? []).slice(0, full ? 4 : 2)) lines.push(`  e.g. ${ex}`);
    return lines.join("\n");
  };
  const exact = visible.find((c) => c.name === q);
  if (exact) return spec(exact, true);
  const group = GROUPS.find((g) => g.name === q);
  if (group) return [`${group.name}: ${group.summary}`, ...visible.filter((c) => c.name.startsWith(q + " ")).map((c) => spec(c, false))].join("\n\n");
  const words = q.split(/\s+/).filter(Boolean);
  const scored = visible
    .map((c) => {
      const name = c.name.toLowerCase();
      const hay = `${c.summary} ${c.description ?? ""} ${c.flags.map((f) => f.name).join(" ")}`.toLowerCase();
      let s = 0;
      for (const w of words) {
        if (name.split(" ").includes(w)) s += 5;
        else if (name.includes(w)) s += 3;
        if (hay.includes(w)) s += 1;
      }
      return { c, s };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 8);
  if (!scored.length) return `No command matches "${query}". Run etude_help with no query to see the groups.`;
  return scored.map((x, i) => spec(x.c, i === 0 && scored.length < 3)).join("\n\n");
}
