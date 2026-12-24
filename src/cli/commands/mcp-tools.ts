// The tools `etude mcp` serves: which are listed, what each call may do, and running it.
import { CliError, type Ctx } from "../registry.ts";
import { DATABASE_READS, mcpRefusal, PROFILE_WRITES } from "../../core/agent-guard.ts";
import { widgetUiGuide } from "../../core/widget-ui-guide.ts";
import { validateWidgetSpec } from "../../core/widget-spec-schema.ts";
import { etudimGuide, renderEtudimHtml, validateEtudimSpec } from "../../core/etudim.ts";
import { APP_TOOLS, BATCH_LIMIT, flag, isPlainObj, type Json, NOTIFY_TOOL, type Tool, validStep } from "./mcp-tools-core.ts";
import { NOTES_TOOLS } from "./mcp-tools-notes.ts";

export { isPlainObj } from "./mcp-tools-core.ts";

const DENY = ["serve", "terminal", "update", "mcp", "agent", "db restore", "settings chatgpt login", "settings chatgpt logout", "settings chatgpt import", "settings key set", "settings key unset", "market publish", "media prune", ...PROFILE_WRITES];

const TOOLS: Tool[] = [NOTIFY_TOOL, ...NOTES_TOOLS, ...APP_TOOLS];

const DEFERRED_TOOLS = new Set(["notes_block", "notes_kanban", "notes_database", "notes_organize", "notes_view"]);
type ToolResult = { text: string; isError: boolean; data?: unknown };

function jsonResult(data: object, isError = false): ToolResult {
  return { text: JSON.stringify(data), isError, data };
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
