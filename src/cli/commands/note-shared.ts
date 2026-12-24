// What several `etude note` command files share: flags, input parsing and finding the note a command names.
import { CliError, type CliValues, type Ctx, type FlagsOf } from "../registry.ts";
import { parseJson, readSource, textInput } from "../input.ts";
import { isInsideAttachmentDir } from "../../core/agent-guard.ts";
import { checkDoc, docFromText, type DocNode, type NoteLook } from "../../core/notes.ts";
import { resolveNote, updateNote, type NotePatch, type ResolvedNote } from "../../core/note-operations.ts";
import { blockList, blocksFromMarkdown, type MdContext } from "../../core/notes-edit.ts";

export function saveNote(ctx: Ctx, note: ResolvedNote, patch: NotePatch) {
  return updateNote(ctx.e, note, patch, ctx.dry);
}

export const docFlags = [
  { name: "md", type: "string", description: "Body as Markdown: headings, lists, `- [ ]` to-dos, tables, code, `$math$`, callouts, [[links]]. `-` reads stdin.", placeholder: "MARKDOWN" },
  { name: "md-file", type: "string", description: "Read the Markdown body from a file.", placeholder: "PATH" },
  { name: "text", type: "string", description: "Body as plain text: one paragraph per line, `# ` headings, `- ` bullets, `- [ ] ` tasks. `-` reads stdin." },
  { name: "text-file", type: "string", description: "Read the plain-text body from a file.", placeholder: "PATH" },
  { name: "doc", type: "string", description: "Body as a document tree (ProseMirror JSON, as `note show` prints it). `-` reads stdin." },
  { name: "doc-file", type: "string", description: "Read the document tree from a file.", placeholder: "PATH" },
] as const;

export const lookFlags = [
  { name: "cover", type: "string", description: "Cover across the top: a preset (sky, teal, plum, mustard, brick, moss, rose, night, dawn, sea, paper, ink), a picture file on disk (copied into the media), image:files/<sha>.<ext>[:y], or none." },
  { name: "width", type: "string", description: "Page width: normal, wide or full." },
  { name: "font", type: "string", description: "Page font: sans, serif or mono." },
  { name: "size", type: "string", description: "Text size: small, normal or large." },
  { name: "list-icon", type: "string", description: "Show the page's icon in the sidebar list: show or hide. Hidden by default, so the list shows names only, like Obsidian." },
] as const;

/** The look flags given, merged over the page's current look (undefined when none were given). */
export function lookOf(ctx: Ctx<CliValues, FlagsOf<typeof lookFlags>>, current: NoteLook = {}): Record<string, unknown> | undefined {
  const given = (["cover", "width", "font", "size"] as const).filter((k) => ctx.flags[k] !== undefined);
  const icon = ctx.flags["list-icon"];
  if (!given.length && icon === undefined) return undefined;
  const out: Record<string, unknown> = { ...current };
  for (const k of given) out[k] = ctx.flags[k] === "none" || ctx.flags[k] === "" ? undefined : ctx.flags[k];
  // A cover from a picture on disk: copied into the media, like dropping it on the page.
  const cv = ctx.flags.cover;
  if (typeof cv === "string" && /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i.test(cv) && !cv.startsWith("image:")) {
    const m = ctx.e.importMedia(cv, { dryRun: ctx.dry });
    out.cover = `image:${m.file}`;
  }
  if (icon !== undefined) out.showIcon = icon;
  return out;
}

/** Read the drawing without importing pictures until the note is ready to save. */
export function drawingOf(ctx: Ctx<CliValues, { scene: string | undefined; "scene-file": string | undefined }>): unknown {
  const raw = ctx.flags.scene === "-" ? ctx.stdin() : ctx.flags.scene ?? (ctx.flags["scene-file"] !== undefined ? readSource(ctx, ctx.flags["scene-file"]) : undefined);
  if (raw === undefined) return undefined;
  return parseJson(raw, "--scene");
}

export const contentFlags = [
  { name: "content", type: "string", description: "A file's text exactly as written, or a web file's HTML. `-` reads stdin.", placeholder: "TEXT" },
  { name: "content-file", type: "string", description: "Read a file's text (or a web file's HTML) from this file on disk.", placeholder: "PATH" },
] as const;
/** --content / --content-file, for a file note. */
export const contentOf = (ctx: Ctx<CliValues, FlagsOf<typeof contentFlags>>): string | undefined => textInput(ctx, ctx.flags.content, ctx.flags["content-file"]);

export function docOf(ctx: Ctx<CliValues, FlagsOf<typeof docFlags>>): DocNode | undefined {
  const text = textInput(ctx, ctx.flags.text, ctx.flags["text-file"]);
  const md = textInput(ctx, ctx.flags.md, ctx.flags["md-file"]);
  const docRaw = ctx.flags.doc === "-" ? ctx.stdin() : ctx.flags.doc ?? (ctx.flags["doc-file"] !== undefined ? readSource(ctx, ctx.flags["doc-file"]) : undefined);
  if ([text, md, docRaw].filter((x) => x !== undefined).length > 1) throw new CliError("give one of --md, --text or --doc");
  if (docRaw !== undefined) return checkDoc(parseJson(docRaw, "--doc"));
  if (md !== undefined) return { type: "doc", content: md.trim() ? blocksFromMarkdown(md, mdContext(ctx)) : [{ type: "paragraph" }] };
  if (text !== undefined) return docFromText(text);
  return undefined;
}

/**
 * How Markdown from outside resolves: [[Title]] → the live note with that title (any case) when exactly one has it;
 * a picture at a local path → copied into the collection's media; one already in the media or on the web → kept.
 */
export function mdContext(ctx: Ctx): MdContext {
  const by = new Map<string, string | null>();
  for (const n of ctx.e.notes.list()) {
    const k = n.title.toLowerCase();
    by.set(k, by.has(k) ? null : n.id);
  }
  return {
    page: (t) => by.get(t.toLowerCase()) ?? null,
    media: (p) => {
      if (/^\/?media\//.test(p)) return p.startsWith("/") ? p : "/" + p;
      if (/^(data|blob):/i.test(p)) return null;
      if (ctx.agent && !isInsideAttachmentDir(p, ctx.attachmentDir)) {
        throw new CliError(`picture ${p}: the assistant can only import files the user attached to this chat`);
      }
      try {
        return ctx.e.importMedia(p, { dryRun: ctx.dry }).url;
      } catch (e) {
        throw new CliError(`picture ${p}: ${(e as Error).message}`);
      }
    },
  };
}

/** What changed, to check without reading the whole page again. */
export function changedBlocks(doc: DocNode, from: number, count: number, md: MdContext) {
  return blockList({ type: "doc", content: (doc.content ?? []).slice(from, from + count) }, md).map((b) => b.markdown).join("\n\n");
}

/** A page or a text file (file, web file) to change in place. */
export const editable = (ctx: Ctx<{ note: string }>) => {
  const n = resolveNote(ctx.e, ctx.args.note);
  if (n.kind === "page" || n.kind === "file" || n.kind === "web") return n;
  const hint = n.kind === "database" ? "use note db …" : n.kind === "kanban" ? "use note kanban …" : n.kind === "canvas" ? "use note canvas …" : n.kind === "folder" ? "a folder has no body; make a page in it" : "a PDF is its file";
  throw new CliError(`"${n.title}" is a ${n.kind}: ${hint}`);
};
export const pageOf = (ctx: Ctx<{ note: string }>) => {
  const n = resolveNote(ctx.e, ctx.args.note);
  if (n.kind !== "page") throw new CliError(`"${n.title}" is a ${n.kind}; blocks are what pages are made of`);
  return n;
};
