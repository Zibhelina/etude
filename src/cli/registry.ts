// Command definitions. Help, `etude commands` and docs/cli.md are all generated from this table.
import { registerCommandAdapter } from "../core/agent-command-adapter.ts";
import type { ArgDescriptor as ArgSpec, CommandDescriptor, FlagDescriptor as FlagSpec } from "../core/command-contract.ts";
import type { Etude } from "../core/engine.ts";
import { registerTelemetry } from "./commands/telemetry.ts";
import { registerSpeech } from "./commands/speech.ts";

export type { ArgDescriptor as ArgSpec, FlagDescriptor as FlagSpec, FlagType } from "../core/command-contract.ts";

/** Parsed values by name, for code that serves any command. A command's own `run` gets exact types from its `args` and `flags`. */
export type CliValues = Record<string, unknown>;

type ReadonlyDeep<T> = T extends readonly (infer I)[] ? readonly ReadonlyDeep<I>[] : T extends object ? { readonly [K in keyof T]: ReadonlyDeep<T[K]> } : T;
type Args = readonly ReadonlyDeep<ArgSpec>[];
type Flags = readonly ReadonlyDeep<FlagSpec>[];
type Simplify<T> = { [K in keyof T]: T[K] };

type FlagScalar<F> = F extends { type: "boolean" } ? boolean
  : F extends { type: "number" } ? number
  : F extends { values: readonly (infer V extends string)[] } ? V
  : string;
type FlagValue<F> = F extends { type: "boolean" } ? boolean | undefined
  : F extends { multiple: true } ? FlagScalar<F>[]
  : F extends { default: string | number } ? FlagScalar<F>
  : FlagScalar<F> | undefined;
type ArgValue<A> = A extends { variadic: true } ? string[] : A extends { required: true } ? string : string | undefined;

/** What the parser hands `run` for these flag declarations (declare shared lists `as const`). */
export type FlagsOf<F extends Flags> = string extends F[number]["name"] ? CliValues : Simplify<{ [S in F[number] as S["name"]]: FlagValue<S> }>;
export type ArgsOf<A extends Args> = Simplify<{ [S in A[number] as S["name"]]: ArgValue<S> }>;

interface SharedFlags {
  db: string | undefined;
  json: boolean | undefined;
  pretty: boolean | undefined;
  compact: boolean | undefined;
  format: string | undefined;
  help: boolean | undefined;
  "dry-run": boolean | undefined;
  yes: boolean | undefined;
}

export interface Ctx<A = CliValues, F = CliValues> {
  args: A;
  flags: F;
  dbPath: string;
  home: string;
  /** The environment the runner was given (process.env, or a test's). */
  env: Record<string, string | undefined>;
  dry: boolean;
  /** True when Ask Etude runs the command in-process rather than the user. */
  agent?: boolean;
  /** True when `etude mcp` runs it for an outside agent. */
  mcp?: boolean;
  /** For Ask Etude: the attachment folder it is allowed to read local files from. */
  attachmentDir?: string;
  /** Undeclared `--name value` pairs, for commands with `dynamicFlags`. */
  extra: [string, string][];
  /** The open collection. Throws for commands marked `noDb`. */
  readonly e: Etude;
  /** Whole stdin as text. Only one input per command may read it. */
  stdin(): string;
  /** Progress or notes for humans; goes to stderr, never stdout. */
  note(msg: string): void;
}

export interface CommandSpec extends CommandDescriptor {
  run(ctx: Ctx): unknown;
}

interface TypedCommand<A extends Args, F extends Flags> extends Omit<CommandDescriptor, "args" | "flags"> {
  args?: A;
  flags?: F;
  run(ctx: Ctx<ArgsOf<A>, FlagsOf<F> & Omit<SharedFlags, F[number]["name"]>>): unknown;
}

export interface GroupSpec {
  name: string;
  summary: string;
  /** Verb run by `etude <group>` alone. */
  defaultVerb?: string;
}

export const GLOBAL_FLAGS: FlagSpec[] = [
  { name: "db", type: "string", description: "Database file. Defaults to $ETUDE_DB, then $ETUDE_HOME/etude.db, then ~/.etude/etude.db.", placeholder: "PATH" },
  { name: "json", type: "boolean", description: "Use JSON output (also the default)." },
  { name: "pretty", type: "boolean", description: "Indent JSON output (the default when stdout is a terminal)." },
  { name: "compact", type: "boolean", description: "One-line JSON output (the default when stdout is not a terminal)." },
  { name: "format", type: "string", description: "Output format. `table` renders lists for humans.", values: ["json", "table"], default: "json" },
  { name: "help", type: "boolean", short: "h", description: "Show help for the command." },
];

export const DRY_RUN_FLAG: FlagSpec = { name: "dry-run", type: "boolean", description: "Show what would change without writing anything." };
export const YES_FLAG: FlagSpec = { name: "yes", type: "boolean", short: "y", description: "Confirm a destructive operation." };

export const EXIT_CODES = [
  { exit: 0, code: "ok", meaning: "Success." },
  { exit: 1, code: "internal", meaning: "Unexpected failure (a bug, or the database is unreadable)." },
  { exit: 2, code: "usage", meaning: "Bad arguments, unknown command, or a destructive command without --yes." },
  { exit: 3, code: "not_found", meaning: "A deck, item, card, type, preset or attempt doesn't exist." },
  { exit: 4, code: "validation", meaning: "Input was rejected (fields, settings, search syntax, a failing pack or type check)." },
  { exit: 5, code: "conflict", meaning: "The operation clashes with existing state (id taken, preset or type in use, already rated)." },
  { exit: 6, code: "external", meaning: "An AI provider or the network failed." },
  { exit: 7, code: "sync_required", meaning: "Etude Sync isn't active on the signed-in account (no subscription, or the payment failed). Local data is untouched." },
] as const;

export type ErrorCode = (typeof EXIT_CODES)[number]["code"];

export class CliError extends Error {
  code: ErrorCode;
  details?: unknown;
  constructor(message: string, code: ErrorCode = "usage", details?: unknown) {
    super(message);
    this.code = code;
    this.details = details;
  }
  get exit(): number {
    return EXIT_CODES.find((c) => c.code === this.code)?.exit ?? 1;
  }
}

/** A result to print on stdout while still failing with this error (e.g. `pack check`). */
export class Failed {
  output: unknown;
  error: CliError;
  constructor(output: unknown, error: CliError) {
    this.output = output;
    this.error = error;
  }
}

/** Returned by long-running commands (serve) so the runner leaves the collection open. */
export const KEEP_OPEN = Symbol("keep-open");

export const GROUPS: GroupSpec[] = [];
export const COMMANDS: CommandSpec[] = [];

export function group(g: GroupSpec) {
  GROUPS.push(g);
}

/** Registers a command. `run` sees each argument and flag with the type its declaration gives it. */
export function command<const A extends Args = [], const F extends Flags = []>(c: TypedCommand<A, F>) {
  // The table holds every command, so there its values are only known by name.
  add(c as unknown as CommandSpec);
}

function add(c: CommandSpec) {
  if (COMMANDS.some((o) => o.name === c.name)) throw new Error(`command ${c.name} defined twice`);
  COMMANDS.push(c);
}

/** Every flag a command accepts, including the shared ones. */
export function flagsOf(c: CommandSpec): FlagSpec[] {
  return [...(c.flags ?? []), ...(c.dryRun ? [DRY_RUN_FLAG] : []), ...(c.confirm ? [YES_FLAG] : [])];
}

export function catalog(version: string) {
  return {
    etude: "cli/1",
    version,
    usage: "etude <group> <verb> [args] [flags]",
    globalFlags: GLOBAL_FLAGS.map(flagJson),
    exitCodes: EXIT_CODES,
    groups: GROUPS.map((g) => ({ ...g, commands: COMMANDS.filter((c) => c.name.startsWith(g.name + " ") && !c.legacy).map((c) => c.name) })),
    commands: COMMANDS.map((c) => ({
      name: c.name,
      summary: c.summary,
      ...(c.description ? { description: c.description } : {}),
      args: (c.args ?? []).map((a) => ({ name: a.name, description: a.description, required: !!a.required, variadic: !!a.variadic })),
      flags: flagsOf(c).map(flagJson),
      examples: c.examples ?? [],
      writes: !!c.writes,
      dryRun: !!c.dryRun,
      confirm: !!c.confirm,
      ...(c.output ? { output: c.output } : {}),
      ...(c.legacy ? { legacy: true, aliasOf: c.aliasOf } : {}),
    })),
  };
}

function flagJson(f: FlagSpec) {
  return {
    name: `--${f.name}`,
    type: f.type,
    description: f.description,
    ...(f.short ? { short: `-${f.short}` } : {}),
    ...(f.alias ? { alias: f.alias.map((a) => `--${a}`) } : {}),
    ...(f.multiple ? { multiple: true } : {}),
    ...(f.default !== undefined ? { default: f.default } : {}),
    ...(f.values ? { values: f.values } : {}),
  };
}

/** Registers another spelling of a command: same args, flags and handler, hidden from help. */
export function alias(name: string, target: string, opts: { summary?: string; visible?: boolean } = {}) {
  const t = COMMANDS.find((c) => c.name === target);
  if (!t) throw new Error(`alias ${name}: no command ${target}`);
  if (opts.visible) add({ ...t, name, summary: opts.summary ?? t.summary, examples: (t.examples ?? []).map((x) => x.replace(`etude ${target}`, `etude ${name}`)) });
  else add({ ...t, name, summary: opts.summary ?? `Same as \`etude ${target}\`.`, legacy: true, aliasOf: target, examples: [] });
}

registerTelemetry({ group, command, CliError });
registerSpeech({ group, command, CliError });

// Keep CLI command modules lazy in hosts that only use the HTTP API.
registerCommandAdapter(async () => (await import("./commands/index.ts")).commandAdapter());
