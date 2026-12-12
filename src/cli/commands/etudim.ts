// `etude etudim`: built-in Etudim visual engine (guide, validate specs, render HTML, or save web files to Notebook).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { command, group, CliError, Failed, type Ctx } from "../registry.ts";
import { parseJson, readSource } from "../input.ts";
import { isInsideAttachmentDir } from "../../core/agent-guard.ts";
import { isFsId } from "../../core/folders.ts";
import { etudimGuide, renderEtudimHtml, validateEtudimSpec, type EtudimEngine, type EtudimRenderMode } from "../../core/etudim.ts";

group({
  name: "etudim",
  summary: "Etudim visual engine (Manim-TS WebGL2 + declarative widgets): guide, validate specs, render HTML or save to Notebook",
  defaultVerb: "guide",
});

/** Reads inline JSON (`{...}`), stdin (`-`), or a JSON file on disk. */
function readSpecInput(ctx: Ctx, source: string): unknown {
  const trimmed = source.trim();
  if (trimmed === "-") return parseJson(ctx.stdin(), "spec");
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return parseJson(trimmed, "spec");
  if (ctx.mcp) {
    throw new CliError("etudim over MCP cannot read local files from disk; pass inline JSON or `-` with stdin.", "validation");
  }
  if (ctx.agent && !isInsideAttachmentDir(source, ctx.attachmentDir)) {
    throw new CliError(`the assistant can only read files the user attached to this chat; "${source}" isn't one.`, "validation");
  }
  const raw = readSource(ctx, source);
  return parseJson(raw, source);
}

/** Resolves `--script` (inline JS, `-`, or existing JS file) or `--script-file`. */
function readScriptInput(ctx: Ctx): string | undefined {
  const inline = ctx.flags.script as string | undefined;
  const file = ctx.flags["script-file"] as string | undefined;
  if (inline !== undefined && file !== undefined) {
    throw new CliError("give --script or --script-file, not both", "usage");
  }
  if (file !== undefined) {
    if (ctx.mcp && file.trim() !== "-") {
      throw new CliError("etudim over MCP cannot read local files from disk (--script-file); pass inline JS via --script or `-` with stdin.", "validation");
    }
    if (ctx.agent && file.trim() !== "-" && !isInsideAttachmentDir(file, ctx.attachmentDir)) {
      throw new CliError(`the assistant can only read files the user attached to this chat; "${file}" isn't one.`, "validation");
    }
    return readSource(ctx, file);
  }
  if (inline === undefined) return undefined;
  if (inline === "-") return ctx.stdin();
  // Over MCP, never interpret `--script` as a disk file path.
  if (ctx.mcp) return inline;
  // Treat as a file path when it does not contain newlines and points to an existing regular file.
  if (!inline.includes("\n") && existsSync(inline) && statSync(inline).isFile()) {
    if (ctx.agent && !isInsideAttachmentDir(inline, ctx.attachmentDir)) {
      throw new CliError(`the assistant can only read files the user attached to this chat; "${inline}" isn't one.`, "validation");
    }
    return readFileSync(inline, "utf8");
  }
  return inline;
}

function resolveParentId(ctx: Ctx, ref: string | undefined): string | null {
  if (!ref) return null;
  const s = String(ref).trim();
  if (!s) return null;
  if (isFsId(s) || /^(~|\/|[A-Za-z]:[\\/])/.test(s)) return ctx.e.folders.ref(s);
  try {
    return ctx.e.notes.resolve(s).id;
  } catch (e) {
    try {
      return ctx.e.folders.ref(s);
    } catch {
      throw e;
    }
  }
}

command({
  name: "etudim guide",
  summary: "Print the Etudim visual engine reference (declarative JSON specs, Manim-TS scenes, tokens, components, examples).",
  flags: [
    {
      name: "section",
      type: "string",
      description: "Which section of the guide to print.",
      values: ["all", "specs", "tokens", "components", "examples", "scene"],
      default: "all",
    },
    { name: "raw", type: "boolean", description: "Print raw Markdown instead of JSON." },
  ],
  noDb: true,
  examples: ["etude etudim guide", "etude etudim guide --section specs --raw", "etude etudim guide --section scene --raw"],
  output: "{ section, guide } (or raw Markdown with --raw)",
  run(ctx) {
    const section = String(ctx.flags.section ?? "all");
    const guide = etudimGuide(section);
    return ctx.flags.raw ? guide : { section, guide };
  },
});

command({
  name: "etudim validate",
  summary: "Validate a declarative Etudim widget JSON spec and report its kind and runtime engine (manim or base).",
  args: [{ name: "source", description: "Path to a JSON spec file, inline JSON string, or `-` for stdin.", required: true }],
  noDb: true,
  examples: [
    'etude etudim validate \'{"kind":"tree","title":"BST","root":{"label":"8"}}\'',
    "etude etudim validate scene.json",
    "cat scene.json | etude etudim validate -",
  ],
  output: "{ ok, kind, engine, errors }",
  run(ctx) {
    const spec = readSpecInput(ctx, String(ctx.args.source));
    const res = validateEtudimSpec(spec);
    if (!res.ok) {
      return new Failed(res, new CliError(res.errors.join("; "), "validation"));
    }
    return res;
  },
});

command({
  name: "etudim render",
  summary: "Render a declarative Etudim spec or custom scene script to compact etude-hosted HTML, standalone HTML, a file, or a Notebook web note.",
  description:
    "Pass a declarative JSON spec (file path, inline JSON, or `-`), `--script` / `--script-file` for custom interactive scenes, or both. By default emits compact `etude-hosted` HTML; use `--mode standalone` for an offline single-file HTML artifact. Save directly to the collection with `--note <title> [--parent <note>]`, or write to disk with `--out <file>`.",
  args: [{ name: "source", description: "Optional JSON spec file path, inline JSON string, or `-` for stdin." }],
  flags: [
    { name: "script", type: "string", description: "Custom scene JS code, path to a JS file, or `-` for stdin.", placeholder: "JS_OR_FILE" },
    { name: "script-file", type: "string", description: "Read custom scene JS code from a file (`-` for stdin).", placeholder: "PATH" },
    { name: "title", type: "string", description: "HTML document title.", placeholder: "TITLE" },
    { name: "mode", type: "string", description: "Output mode: compact etude-hosted (default) or self-contained standalone HTML.", values: ["etude-hosted", "standalone"], default: "etude-hosted" },
    { name: "engine", type: "string", description: "Runtime engine: auto (default), manim, or base.", values: ["auto", "manim", "base"], default: "auto" },
    { name: "out", short: "o", type: "string", description: "Write rendered HTML to this file on disk (not permitted over MCP or Ask Etude).", placeholder: "FILE" },
    { name: "note", type: "string", description: "Save rendered HTML directly as a Notebook web file (`kind: web`) with this title.", placeholder: "TITLE" },
    { name: "parent", type: "string", description: "When using `--note`, put the web file inside this folder or page (id, title, or path).", placeholder: "NOTE" },
    { name: "raw", type: "boolean", description: "When returning HTML directly (no `--out` or `--note`), print raw HTML instead of JSON." },
  ],
  writes: true,
  dryRun: true,
  examples: [
    'etude etudim render \'{"kind":"equation","title":"Euler","steps":[{"latex":"e^{i\\\\pi}+1=0"}]}\' --note "Euler Identity"',
    "etude etudim render scene.json --mode standalone --out scene.html",
    'etude etudim render --script "root.innerHTML = \'<div class=ew-frame>Hello</div>\'" --engine base --raw',
  ],
  output: "{ html, mode, engine, kind, title, bytes } (or { out, ... } / { note, ... })",
  run(ctx) {
    const rawOutFlag = ctx.flags.out as string | undefined;
    if (rawOutFlag !== undefined) {
      if (ctx.agent || ctx.mcp) {
        throw new CliError("the assistant can't write files on disk (`etude etudim render --out`): use `--note <title>` or the `etudim` tool's `save_note` to save into the Notebook instead.", "validation");
      }
      const trimmedOut = rawOutFlag.trim();
      if (!trimmedOut) {
        throw new CliError("--out needs a non-empty file path", "usage");
      }
      if (trimmedOut === "-") {
        throw new CliError('--out cannot be "-"; omit --out (with optional --raw) to write HTML to stdout', "usage");
      }
    }

    const source = ctx.args.source as string | undefined;
    const spec = source !== undefined ? readSpecInput(ctx, source) : undefined;
    const script = readScriptInput(ctx);
    if (spec === undefined && script === undefined) {
      throw new CliError("give a spec (positional argument) and/or --script / --script-file", "usage");
    }

    let rendered;
    try {
      rendered = renderEtudimHtml({
        spec,
        script,
        title: ctx.flags.title,
        mode: ctx.flags.mode as EtudimRenderMode,
        engine: ctx.flags.engine as "auto" | EtudimEngine,
      });
    } catch (e) {
      throw new CliError((e as Error).message, "validation");
    }

    const outPath = rawOutFlag !== undefined ? rawOutFlag.trim() : undefined;
    const noteTitle = ctx.flags.note as string | undefined;
    if (!outPath && !noteTitle) {
      return ctx.flags.raw ? rendered.html : rendered;
    }

    const result: Record<string, unknown> = {
      mode: rendered.mode,
      engine: rendered.engine,
      kind: rendered.kind,
      title: rendered.title,
      bytes: rendered.bytes,
    };

    if (outPath) {
      const dest = resolve(outPath);
      if (!ctx.dry) {
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, rendered.html, "utf8");
      }
      result.out = dest;
    }

    if (noteTitle) {
      const parentId = resolveParentId(ctx, ctx.flags.parent);
      if (isFsId(parentId)) {
        if (ctx.dry) {
          result.note = { dryRun: true, title: noteTitle, kind: "web", parentId };
        } else {
          const created = ctx.e.folders.create(parentId!, { title: noteTitle, kind: "web", content: rendered.html, unique: true });
          result.note = { id: created.id, title: created.title, kind: created.kind, parentId: created.parentId ?? null };
        }
      } else {
        const created = ctx.e.notes.create({ title: noteTitle, parentId, kind: "web", content: rendered.html });
        result.note = { id: created.id, title: created.title, kind: created.kind, parentId: created.parentId ?? null };
      }
    }

    return result;
  },
});
