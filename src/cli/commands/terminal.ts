import { CliError, command, group, type Ctx, type FlagSpec } from "../registry.ts";

group({ name: "terminal", summary: "Manage shell sessions on the local Etude server", defaultVerb: "list" });

const port: FlagSpec = { name: "port", type: "number", description: "Loopback server port. Defaults to $ETUDE_PORT or 4610." };

async function request(ctx: Ctx, method: string, suffix = "", body?: object) {
  if (ctx.agent || ctx.mcp) throw new CliError("Only the user can control a terminal.");
  const port = Number(ctx.flags.port ?? ctx.env.ETUDE_PORT ?? 4610);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new CliError("Invalid server port", "validation");
  const origin = "http://127.0.0.1:" + port;
  const headers = new Headers({ "Content-Type": "application/json", origin });
  if (ctx.env.ETUDE_TOKEN) headers.set("Authorization", "Bearer " + ctx.env.ETUDE_TOKEN);
  try {
    const res = await fetch(origin + "/api/terminal/sessions" + suffix, {
      method, headers, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(10000),
    });
    const data = await res.json();
    if (!res.ok) throw new CliError(data.error || "Terminal unavailable",
      res.status === 400 ? "validation" : res.status === 404 ? "not_found" : res.status === 429 ? "conflict" : "external");
    return data;
  } catch (err) {
    if (err instanceof CliError) throw err;
    throw new CliError("Could not reach the local Etude terminal server.", "external");
  }
}

command({
  name: "terminal list", summary: "List local terminals, including exited tabs.", noDb: true,
  flags: [port], examples: ["etude terminal list"],
  output: "{ sessions: [{ id, title, cwd, shell, cols, rows, alive, created, code? }] }",
  run: (ctx) => request(ctx, "GET"),
});

command({
  name: "terminal new", summary: "Start a shell on the local Etude server. Open Terminal in Etudex to use it.",
  description: "For a server started with a token, set ETUDE_TOKEN. Only the user can manage terminals.",
  noDb: true, writes: true, dryRun: "self",
  flags: [
    port,
    { name: "cwd", type: "string", description: "Absolute working directory. Defaults to your home directory." },
    { name: "title", type: "string", description: "Tab title." },
    { name: "cols", type: "number", description: "Columns, 10 to 500." },
    { name: "rows", type: "number", description: "Rows, 4 to 200." },
  ],
  examples: ["etude terminal new --title Build --cols 100 --rows 30"],
  output: "{ session } or { dryRun, cwd, shell, title, cols, rows }",
  run(ctx) {
    const { cwd, title, cols, rows } = ctx.flags;
    return request(ctx, "POST", ctx.dry ? "/preview" : "", { cwd, title, cols, rows });
  },
});

command({
  name: "terminal close", summary: "Stop a shell and remove its tab and scrollback.",
  args: [{ name: "id", required: true, description: "Session ID from terminal list." }],
  noDb: true, writes: true, confirm: true, dryRun: "self", flags: [port],
  examples: ["etude terminal close <id> --dry-run", "etude terminal close <id> --yes"],
  output: "{ ok: true } or { dryRun, session }",
  async run(ctx) {
    if (!/^[a-f0-9-]{36}$/.test(ctx.args.id)) throw new CliError("Invalid terminal ID", "validation");
    const suffix = "/" + ctx.args.id;
    if (ctx.dry) return { dryRun: true, ...await request(ctx, "GET", suffix) };
    return request(ctx, "DELETE", suffix, {});
  },
});
