// The command runner: finds the command, parses flags, opens the collection, prints JSON.
import { existsSync, readSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Etude, EtudeError } from "../core/engine.ts";
import { ScriptError } from "../core/sandbox.ts";
import { AiError } from "../core/ai.ts";
import { CliError, COMMANDS, Failed, GLOBAL_FLAGS, GROUPS, KEEP_OPEN, flagsOf, type CommandSpec, type Ctx, type FlagSpec } from "./registry.ts";
import { commandHelp, groupHelp, topHelp } from "./help.ts";
import { renderTable } from "./table.ts";
import "./commands/index.ts";
import { VERSION } from "./version.ts";

export { VERSION };

export interface Io {
  stdout(s: string, format?: "json"): void;
  stderr(s: string): void;
  /** Reads all of stdin. */
  stdin(): string;
  isTTY: boolean;
  env: Record<string, string | undefined>;
}

class DryRunRollback extends Error {}

const findCommand = (name: string) => COMMANDS.find((c) => c.name === name);

/** Splits argv into global flags, the command words and the rest. */
function locate(argv: string[]): { cmd?: CommandSpec; group?: string; rest: string[]; pre: string[]; unknown?: string } {
  const pre: string[] = [];
  let i = 0;
  // Global flags may come before the command.
  while (i < argv.length && argv[i].startsWith("-") && argv[i] !== "-") {
    const name = argv[i].replace(/^-+/, "").split("=")[0];
    const spec = GLOBAL_FLAGS.find((f) => f.name === name || f.short === name);
    pre.push(argv[i]);
    if (spec && spec.type !== "boolean" && !argv[i].includes("=") && i + 1 < argv.length) pre.push(argv[++i]);
    i++;
  }
  const w1 = argv[i];
  if (w1 === undefined) return { rest: [], pre };
  const w2 = argv[i + 1];
  const w3 = argv[i + 2];
  const word = (w: string | undefined) => w !== undefined && !w.startsWith("-");
  // Three-word commands: `settings chatgpt login`.
  if (word(w1) && word(w2) && word(w3)) {
    const three = findCommand(`${w1} ${w2} ${w3}`);
    if (three) return { cmd: three, rest: argv.slice(i + 3), pre };
  }
  if (word(w2)) {
    const two = findCommand(`${w1} ${w2}`);
    if (two) return { cmd: two, rest: argv.slice(i + 2), pre };
  }
  const isGroup = GROUPS.some((g) => g.name === w1);
  const one = findCommand(w1);
  if (isGroup) {
    const g = GROUPS.find((x) => x.name === w1)!;
    if (w2 !== undefined && !w2.startsWith("-") && !one) return { group: w1, rest: argv.slice(i + 1), pre, unknown: `${w1} ${w2}` };
    if (one && (w2 === undefined || w2.startsWith("-"))) return { cmd: one, rest: argv.slice(i + 1), pre };
    const def = g.defaultVerb ? findCommand(`${w1} ${g.defaultVerb}`) : undefined;
    const rest = argv.slice(i + 1);
    if (def && !rest.some((a) => a === "--help" || a === "-h")) return { cmd: def, rest, pre, group: w1 };
    return { group: w1, rest, pre };
  }
  if (one) return { cmd: one, rest: argv.slice(i + 1), pre };
  return { rest: argv.slice(i + 1), pre, unknown: w1 };
}

/** Rewrites `--flag value` as `--flag=value` for value flags, so values may start with "-". */
function normalize(args: string[], flags: FlagSpec[], dynamic: boolean): { args: string[]; extra: [string, string][] } {
  const out: string[] = [];
  const extra: [string, string][] = [];
  const byName = new Map<string, FlagSpec>();
  for (const f of flags) {
    byName.set(f.name, f);
    for (const a of f.alias ?? []) byName.set(a, f);
  }
  let positionalOnly = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (positionalOnly || a === "-" || !a.startsWith("-")) {
      out.push(a);
      continue;
    }
    if (a === "--") {
      positionalOnly = true;
      out.push(a);
      continue;
    }
    if (a.startsWith("--")) {
      const [rawName, ...v] = a.slice(2).split("=");
      const inline = v.length ? v.join("=") : undefined;
      const spec = byName.get(rawName);
      if (spec) {
        if (spec.type === "boolean") {
          if (inline !== undefined) throw new CliError(`--${rawName} doesn't take a value`);
          out.push(`--${spec.name}`);
        } else {
          const value = inline ?? args[++i];
          if (value === undefined) throw new CliError(`--${rawName} needs a value`);
          out.push(`--${spec.name}=${value}`);
        }
        continue;
      }
      if (dynamic) {
        const value = inline ?? args[++i];
        if (value === undefined) throw new CliError(`--${rawName} needs a value`);
        extra.push([rawName, value]);
        continue;
      }
      throw new CliError(`unknown flag --${rawName}`);
    }
    // Short flags: -n 5, -y, -o file.
    const short = a.slice(1, 2);
    const spec = flags.find((f) => f.short === short);
    if (!spec) throw new CliError(`unknown flag ${a}`);
    if (spec.type === "boolean") {
      if (a.length > 2) throw new CliError(`unknown flag ${a}`);
      out.push(`--${spec.name}`);
    } else {
      const value = a.length > 2 ? a.slice(2).replace(/^=/, "") : args[++i];
      if (value === undefined) throw new CliError(`-${short} needs a value`);
      out.push(`--${spec.name}=${value}`);
    }
  }
  return { args: out, extra };
}

function convert(spec: FlagSpec, raw: string): unknown {
  if (spec.type === "number") {
    const n = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(n)) throw new CliError(`--${spec.name} needs a number, got "${raw}"`);
    return n;
  }
  if (spec.values && !spec.values.includes(raw)) throw new CliError(`--${spec.name} must be one of ${spec.values.join(", ")} (got "${raw}")`);
  return raw;
}

function parse(cmd: CommandSpec, rest: string[], pre: string[]) {
  // After the command, --json can carry note blocks and --format can select an export format.
  const local = flagsOf(cmd);
  const flags = [...local, ...GLOBAL_FLAGS.filter((g) => !local.some((f) => f.name === g.name))];
  const prefix = normalize(pre, [...local, ...GLOBAL_FLAGS], !!cmd.dynamicFlags);
  const leading = prefix.args.filter((a) =>
    !(a === "--json" && local.some((f) => f.name === "json" && f.type !== "boolean")) &&
    !(a.startsWith("--format=") && local.some((f) => f.name === "format")));
  const tail = normalize(rest, flags, !!cmd.dynamicFlags);
  const args = [...leading, ...tail.args];
  const extra = [...prefix.extra, ...tail.extra];
  const options: Record<string, { type: "string" | "boolean"; multiple?: boolean }> = Object.create(null);
  for (const f of flags) options[f.name] = { type: f.type === "boolean" ? "boolean" : "string", ...(f.multiple ? { multiple: true } : {}) };
  let parsed;
  try {
    parsed = parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (e) {
    throw new CliError((e as Error).message.split("\n")[0]);
  }
  const values: Record<string, any> = {};
  const parsedValues = parsed.values as Record<string, any>;
  for (const f of flags) {
    const v = Object.hasOwn(parsedValues, f.name) ? parsedValues[f.name] : undefined;
    if (v === undefined) {
      if (f.default !== undefined) values[f.name] = f.default;
      else if (f.multiple) values[f.name] = [];
      continue;
    }
    values[f.name] = f.type === "boolean" ? v : f.multiple ? (v as string[]).map((x) => convert(f, x)) : convert(f, v);
  }
  // Positionals to named args.
  const pos = parsed.positionals;
  const named: Record<string, any> = {};
  const specs = cmd.args ?? [];
  let k = 0;
  for (const a of specs) {
    if (a.variadic) {
      named[a.name] = pos.slice(k);
      k = pos.length;
    } else named[a.name] = pos[k++];
    if (a.required && (named[a.name] === undefined || (Array.isArray(named[a.name]) && !named[a.name].length)))
      throw new CliError(`missing <${a.name}>. Usage: ${usageLine(cmd)}`);
  }
  if (k < pos.length) throw new CliError(`unexpected argument "${pos[k]}". Usage: ${usageLine(cmd)}`);
  return { values, named, extra };
}

export function usageLine(c: CommandSpec): string {
  const args = (c.args ?? []).map((a) => (a.required ? `<${a.name}${a.variadic ? "..." : ""}>` : `[${a.name}${a.variadic ? "..." : ""}]`));
  return ["etude", c.name, ...args, flagsOf(c).length ? "[flags]" : ""].filter(Boolean).join(" ");
}

export function errorCode(e: unknown): CliError {
  if (e instanceof CliError) return e;
  // The Sync server's 402: not a bug, the account has no active Sync.
  if ((e as { code?: unknown })?.code === "sync_required") {
    const m = (e as Error).message || "Etude Sync isn't active on this account. Your local data is untouched.";
    return new CliError(`${m} See \`etude account status\` for the plan.`, "sync_required");
  }
  if (e instanceof EtudeError) {
    const m = e.message;
    if (e.status === 404) return new CliError(m, "not_found");
    // 403: a view-only shared note (docs/sharing.md), which clashes with what's there rather than being bad input.
    if (e.status === 409 || e.status === 403 || /is used by|already (exists|rated)|holds \d+ item|can't be deleted|inside itself/.test(m)) return new CliError(m, "conflict");
    if (e.status === 502 || /^feedback failed/.test(m)) return new CliError(m, "external");
    return new CliError(m, "validation");
  }
  if (e instanceof ScriptError) return new CliError(e.message, "validation");
  if (e instanceof AiError) return new CliError(e.message, "external");
  return new CliError((e as Error)?.message ?? String(e), "internal");
}

/** All of stdin. A pipe can be non-blocking and empty for a moment (EAGAIN) while the writer starts. */
function readStdin(): string {
  const chunks: Buffer[] = [];
  const buf = Buffer.alloc(1 << 16);
  const nap = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    let n: number;
    try {
      n = readSync(0, buf, 0, buf.length, null);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "EAGAIN") {
        Atomics.wait(nap, 0, 0, 5);
        continue;
      }
      if (code === "EOF") break;
      throw e;
    }
    if (n === 0) break;
    chunks.push(Buffer.from(buf.subarray(0, n)));
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function defaultIo(): Io {
  let cached: string | undefined;
  return {
    stdout: (s) => process.stdout.write(s),
    stderr: (s) => process.stderr.write(s),
    stdin: () => (cached ??= process.stdin.isTTY ? "" : readStdin()),
    isTTY: !!process.stdout.isTTY,
    env: process.env,
  };
}

/** The command an argv names, without running it. */
export function resolveCommand(argv: string[]): CommandSpec | undefined {
  try {
    return locate(argv).cmd;
  } catch {
    return undefined;
  }
}

export interface RunOptions {
  /** Run against this open collection instead of opening one; it is left open. */
  etude?: Etude;
  /** Ask Etude is running the command, not the user: commands that weigh trust (settings set) see `ctx.agent`. */
  agent?: boolean;
  /** `etude mcp` is running the command for an outside agent: it may not change what Etude runs (`ai.agents`). */
  mcp?: boolean;
  /** For Ask Etude: the attachment folder it may read local files from. */
  attachmentDir?: string;
}

/**
 * True when argv asks for help (`--help` / `-h` as an actual flag, never after `--` and never as the
 * value of another flag like `--title --help`).
 */
export function wantsHelp(argv: string[], cmd?: CommandSpec): boolean {
  const allFlags = [...GLOBAL_FLAGS, ...(cmd?.flags ?? [])];
  const byName = new Map<string, FlagSpec>();
  const byShort = new Map<string, FlagSpec>();
  for (const f of allFlags) {
    byName.set(f.name, f);
    for (const a of f.alias ?? []) byName.set(a, f);
    if (f.short) byShort.set(f.short, f);
  }
  const dynamic = !!cmd?.dynamicFlags;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") return false;
    if (a === "--help" || a === "-h") return true;
    if (!a.startsWith("-") || a === "-") continue;
    if (a.startsWith("--")) {
      if (a.includes("=")) continue;
      const name = a.slice(2);
      const spec = byName.get(name);
      if ((spec && spec.type !== "boolean") || (!spec && dynamic)) i++;
    } else if (a.length === 2) {
      const spec = byShort.get(a[1]);
      if (spec && spec.type !== "boolean") i++;
    }
  }
  return false;
}

/** The command an argv names with its parsed flags and arguments, exactly as `run` would parse them. Throws CliError on bad arguments. */
export function parseInvocation(argv: string[]): { cmd: CommandSpec; values: Record<string, any>; named: Record<string, any>; extra: [string, string][] } | null {
  const loc = locate(argv);
  if (!loc.cmd) return null;
  const { values, named, extra } = parse(loc.cmd, loc.rest, loc.pre);
  return { cmd: loc.cmd, values, named, extra };
}

/** Runs one invocation. Returns the exit code; the collection stays open only for `serve`. */
export async function run(argv: string[], io: Io = defaultIo(), opts: RunOptions = {}): Promise<number> {
  let etude: Etude | null = null;
  const shared = opts.etude ?? null;
  let keepOpen = false;
  let pretty = io.isTTY;
  try {
    const loc = locate(argv);
    if (loc.unknown) throw new CliError(`unknown command "${loc.unknown}". Run \`etude --help\` or \`etude commands\`.`);
    if (!loc.cmd) {
      normalize([...loc.pre, ...loc.rest], GLOBAL_FLAGS, false);
      io.stdout(loc.group ? groupHelp(loc.group) : topHelp(VERSION));
      return 0;
    }
    const cmd = loc.cmd;
    if (wantsHelp(argv, cmd)) {
      io.stdout(commandHelp(cmd));
      return 0;
    }
    const { values, named, extra } = parse(cmd, loc.rest, loc.pre);
    const ownVal = (k: string) => (Object.hasOwn(values, k) ? values[k] : undefined);
    const outputFormat = ownVal("json") === true ? "json" : ownVal("format");
    if (ownVal("pretty")) pretty = true;
    if (ownVal("compact")) pretty = false;
    if (cmd.confirm && !ownVal("yes") && !ownVal("dry-run")) throw new CliError(`\`etude ${cmd.name}\` is destructive; add --yes to confirm (or --dry-run to preview)`);

    const home = shared ? shared.home : resolve(io.env.ETUDE_HOME ?? join(homedir(), ".etude"));
    const envFile = join(home, ".env");
    if (!shared && existsSync(envFile) && io.env === process.env) process.loadEnvFile(envFile);
    const dbPath = shared ? shared.path : resolve(ownVal("db") ?? io.env.ETUDE_DB ?? join(home, "etude.db"));
    if (shared) etude = shared;
    else if (!cmd.noDb) etude = await Etude.open(dbPath, { home });

    let stdinUsed = false;
    const ctx: Ctx = {
      args: named,
      flags: values,
      extra,
      dbPath,
      home,
      env: io.env,
      dry: !!ownVal("dry-run"),
      agent: !!opts.agent,
      mcp: !!opts.mcp,
      attachmentDir: opts.attachmentDir,
      get e() {
        if (!etude) throw new Error(`${cmd.name} has no database open`);
        return etude;
      },
      stdin() {
        if (stdinUsed) throw new CliError("stdin (-) can only be used for one input per command");
        stdinUsed = true;
        return io.stdin();
      },
      note: (msg) => io.stderr(msg + "\n"),
    };

    let result: unknown;
    if (ctx.dry && Object.hasOwn(cmd, "dryRun") && cmd.dryRun === true && etude) {
      const e = etude;
      // Shared stores cache schema initialization. Rolling it back would leave them pointing at missing tables.
      if (shared) {
        const notes = cmd.name.startsWith("note ") || (cmd.name === "etudim render" && values.note);
        if (notes) void e.notes;
        if (notes || cmd.name.startsWith("folder ")) e.folders.orderStamp();
        if (cmd.name.startsWith("calendar ")) void e.calendar;
      }
      try {
        e.db.tx(() => {
          const r = cmd.run(ctx);
          if (r instanceof Promise) throw new Error(`${cmd.name}: async commands can't use the generic dry run`);
          result = r;
          throw new DryRunRollback();
        });
      } catch (err) {
        if (!(err instanceof DryRunRollback)) throw err;
      }
      result = withDryRun(result);
    } else result = await cmd.run(ctx);

    if (result === KEEP_OPEN) {
      keepOpen = true;
      return 0;
    }
    if (result instanceof Failed) {
      if (result.output !== undefined) print(io, result.output, outputFormat, pretty);
      throw result.error;
    }
    if (result !== undefined) print(io, result, outputFormat, pretty);
    return 0;
  } catch (e) {
    const err = errorCode(e);
    const body: Record<string, unknown> = { error: err.message, code: err.code };
    if (err.details !== undefined) body.details = err.details;
    if (err.code === "internal" && io.env.ETUDE_DEBUG) body.stack = (e as Error)?.stack;
    io.stderr(JSON.stringify(body) + "\n");
    return err.exit;
  } finally {
    if (etude && !keepOpen && etude !== shared) etude.close();
  }
}

function withDryRun(r: unknown) {
  if (r && typeof r === "object" && !Array.isArray(r)) return { dryRun: true, ...(r as object) };
  return { dryRun: true, result: r };
}

function print(io: Io, v: unknown, format: string | undefined, pretty: boolean) {
  // Commands return a string when their output is plain text (id lists, scaffolds printed raw).
  if (typeof v === "string") {
    io.stdout(v.endsWith("\n") ? v : v + "\n");
    return;
  }
  if (format === "table") {
    const t = renderTable(v);
    if (t !== null) {
      io.stdout(t);
      return;
    }
  }
  io.stdout(JSON.stringify(v, null, pretty ? 2 : undefined) + "\n", "json");
}
