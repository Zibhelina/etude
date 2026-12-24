// etude note import and note import-notion.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { command, CliError } from "../registry.ts";
import { parseJson } from "../input.ts";
import { isTextFile } from "../../core/notes.ts";
import { importDrawing } from "../../core/note-operations.ts";
import { NOTION_MAX_UPLOAD } from "../../core/notion-types.ts";

const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;

export function registerNoteImport() {
  command({
    name: "note import",
    summary: "Import markdown files or a whole folder (an Obsidian vault) as pages, PDFs as PDF notes, code and text files (.py, .tex, …) as files, and .excalidraw drawings as canvases.",
    description:
      "Each markdown file becomes a page and each folder a page holding its files, so a vault keeps its shape. [[Links]] (with |alias and #heading), relative .md links and ![[image]] embeds are understood; images found in the folder are stored in the collection's media. A folder note (Folder/Folder.md) becomes the folder's own page. Hidden folders (.obsidian, .trash) are skipped. A .excalidraw file given on its own becomes a canvas, with its pictures stored in the media. Each PDF (on its own or in a folder) becomes a PDF note that opens as the document. Code, LaTeX and other text files (.py, .tex, .js, .json, …) become files: kept exactly as written and opened in a plain editor.",
    args: [{ name: "paths", description: "Markdown files or folders.", required: true, variadic: true }],
    flags: [{ name: "parent", type: "string", description: "Put the imported pages inside this page (id or exact title)." }],
    writes: true,
    dryRun: true,
    examples: ["etude note import ~/vault", 'etude note import week1.md week2.md --parent "Algorithms"', "etude note import board.excalidraw"],
    output: "{ pages, folders, files, links, unresolved, pdfs, root, ids, media, canvases }",
    run(ctx) {
      const files: { path: string; text: string }[] = [];
      const images: { rel: string; abs: string }[] = [];
      const pdfFiles: { rel: string; abs: string }[] = [];
      const all = (Array.isArray(ctx.args.paths) ? ctx.args.paths : [ctx.args.paths]).map((p: string) => resolve(p));
      const drawings = all.filter((p: string) => /\.excalidraw(\.json)?$/i.test(p));
      const paths = all.filter((p: string) => !drawings.includes(p));
      const parentFor = () => (ctx.flags.parent ? ctx.e.notes.resolve(ctx.flags.parent).id : null);
      const canvases: string[] = [];
      for (const d of drawings) {
        if (!existsSync(d)) throw new CliError(`no such file: ${d}`, "not_found");
        const raw = parseJson(readFileSync(d, "utf8"), basename(d));
        const title = basename(d).replace(/\.excalidraw(\.json)?$/i, "");
        canvases.push(importDrawing(ctx.e, raw, ctx.dry, scene => ctx.e.notes.create({ title, parentId: parentFor(), kind: "canvas", scene }).id));
      }
      if (!paths.length) return { pages: 0, folders: 0, files: 0, links: 0, unresolved: 0, pdfs: 0, root: null, ids: [], media: 0, canvases };
      for (const p of paths) {
        if (!existsSync(p)) throw new CliError(`no such file or folder: ${p}`, "not_found");
        if (statSync(p).isDirectory()) {
          const base = basename(p);
          const root = realpathSync(p);
          const ancestors = new Set<string>();
          const walk = (dir: string) => {
            const canonical = realpathSync(dir);
            if (ancestors.has(canonical)) return;
            ancestors.add(canonical);
            for (const name of readdirSync(dir)) {
              if (name.startsWith(".")) continue;
              const abs = join(dir, name);
              const rel = join(base, relative(p, abs)).replace(/\\/g, "/");
              let stat = lstatSync(abs);
              if (stat.isSymbolicLink()) {
                if (!existsSync(abs)) continue;
                const target = relative(root, realpathSync(abs));
                if (target === ".." || target.startsWith(".." + sep) || isAbsolute(target)) continue;
                stat = statSync(abs);
              }
              if (stat.isDirectory()) walk(abs);
              else if (!stat.isFile()) continue;
              else if (/\.(md|markdown)$/i.test(name) || isTextFile(name)) files.push({ path: rel, text: readFileSync(abs, "utf8") });
              else if (IMAGE.test(name)) images.push({ rel: relative(p, abs).replace(/\\/g, "/"), abs });
              else if (/\.pdf$/i.test(name)) pdfFiles.push({ rel, abs });
            }
            ancestors.delete(canonical);
          };
          walk(p);
        } else if (/\.pdf$/i.test(p)) pdfFiles.push({ rel: basename(p), abs: p });
        else files.push({ path: basename(p), text: readFileSync(p, "utf8") });
      }
      const media: Record<string, string> = {};
      let stored = 0;
      for (const im of images) {
        const m = ctx.e.storeMedia(basename(im.abs), readFileSync(im.abs), { dryRun: ctx.dry });
        media[im.rel] = m.url;
        media[basename(im.abs)] ??= m.url;
        stored++;
      }
      const pdfs = pdfFiles.map((f) => ({ path: f.rel, file: ctx.e.storeMedia(basename(f.abs), readFileSync(f.abs), { dryRun: ctx.dry }).url }));
      const parentId = parentFor();
      return { ...ctx.e.notes.importMarkdown(files, { parentId, media, pdfs }), media: stored, canvases };
    },
  });

  command({
    name: "note import-notion",
    summary: "Import a Notion Markdown & CSV ZIP into the Notebook.",
    description: "In Notion, export as Markdown & CSV with subpages and all files included. Etude rebuilds pages, databases, row bodies, relations and media. Use --dry-run to preview the contents and warnings without adding notes or files.",
    args: [{ name: "file", description: "The exported .zip file, or - for base64-encoded ZIP bytes on stdin.", required: true }],
    flags: [{ name: "parent", type: "string", description: "Destination in the collection (note id, title or path)." }],
    writes: true,
    dryRun: "self",
    examples: ["etude note import-notion workspace.zip --dry-run --json", 'etude note import-notion workspace.zip --parent "Research"'],
    output: "{ rootId, createdIds, stats, warnings } (with dryRun: true for a preview)",
    async run(ctx) {
      const file = ctx.args.file;
      const tooLarge = `Notion exports must be ${NOTION_MAX_UPLOAD / 1024 ** 2} MiB or smaller`;
      let bytes: Buffer;
      if (file === "-") {
        const encoded = ctx.stdin().replace(/\s/g, "");
        if (Buffer.byteLength(encoded, "base64") > NOTION_MAX_UPLOAD) throw new CliError(tooLarge, "validation");
        if (encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
          throw new CliError("pass the Notion ZIP as base64 on stdin", "validation");
        bytes = Buffer.from(encoded, "base64");
      } else {
        const { statSync, readFileSync } = await import("node:fs");
        const stat = statSync(file, { throwIfNoEntry: false });
        if (!stat) throw new CliError(`no such file: ${file}`, "not_found");
        if (!stat.isFile()) throw new CliError("choose a Notion ZIP file", "validation");
        if (stat.size > NOTION_MAX_UPLOAD) throw new CliError(tooLarge, "validation");
        bytes = readFileSync(file);
      }
      const parentId = ctx.flags.parent ? ctx.e.notes.resolve(ctx.flags.parent).id : null;
      const result = ctx.e.importNotionZip(bytes, { parentId, dryRun: ctx.dry });
      return ctx.dry ? { ...result, dryRun: true } : result;
    },
  });
}
