import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { sideNote, truncate } from "./agent-labels.ts";
import { AgentError, type AttachmentMeta, type UserContent } from "./agent-types.ts";
import type { Etude } from "./engine.ts";

export const AGENT_MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;
const CHUNK = 12000;
/** Characters of attached text put straight into the user's message. */
const INLINE_BUDGET = 24000;

const TEXT_EXT = new Set([".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".yaml", ".yml", ".xml", ".html", ".htm", ".tex", ".js", ".ts", ".tsx", ".jsx", ".py", ".c", ".h", ".cpp", ".hpp", ".java", ".go", ".rs", ".rb", ".sh", ".css", ".sql", ".m", ".r", ".kt", ".swift", ".lua", ".toml", ".ini", ".srt", ".vtt"]);
const IMAGE_MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };

export function attachmentKind(name: string, data?: Uint8Array): AttachmentMeta["kind"] {
  const ext = extname(name).toLowerCase();
  if (IMAGE_MIME[ext]) return "image";
  if (ext === ".pdf") return "pdf";
  if (ext === ".apkg" || ext === ".colpkg") return "anki";
  if (TEXT_EXT.has(ext)) return "text";
  if (data && !data.subarray(0, 4096).includes(0)) return "text";
  return "file";
}

async function pdfPages(data: Uint8Array): Promise<string[]> {
  const { getDocumentProxy, extractText } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const { text } = await extractText(pdf, { mergePages: false });
  return (text as string[]).map((t) => t.replace(/[ \t]+\n/g, "\n").trim());
}

export function copyAttachment(src: string, dest: string) {
  copyFileSync(src, dest);
}

export function publicMeta(m: AttachmentMeta): Omit<AttachmentMeta, "path"> {
  const { path: _p, ...rest } = m;
  return rest;
}

interface AttachmentHost {
  attachmentDir: string;
  conversationMeta(id: string): unknown;
  etude: Pick<Etude, "storeMedia">;
}

export class AgentAttachments {
  private readonly host: AttachmentHost;

  constructor(host: AttachmentHost) {
    this.host = host;
  }

  /** The attachments a message names. A promise only when a PDF has to be read first, so its pages are known. */
  ready(convId: string, ids: string[]): AttachmentMeta[] | Promise<AttachmentMeta[]> {
    const atts = ids.map((id) => this.attachment(convId, String(id)));
    const unread = atts.filter((a) => a.kind === "pdf" && a.pages === undefined);
    if (!unread.length) return atts;
    return (async () => {
      for (const a of unread) await this.prepareAttachment(convId, a.id);
      return atts.map((a) => this.attachment(convId, a.id));
    })();
  }

  addAttachment(convId: string, name: string, data: Uint8Array): Omit<AttachmentMeta, "path"> {
    this.host.conversationMeta(convId);
    if (!data.byteLength) throw new AgentError("the file is empty");
    if (data.byteLength > AGENT_MAX_ATTACHMENT_BYTES) throw new AgentError("attachments must be 50 MB or smaller", 413);
    const safe = basename(name).replace(/[^\w.\- ()]+/g, "_").slice(0, 120) || "file";
    const id = `a${randomUUID().slice(0, 6)}`;
    const dir = join(this.host.attachmentDir, convId);
    mkdirSync(dir, { recursive: true });
    const path = join(dir, `${id}-${safe}`);
    writeFileSync(path, data);
    const kind = attachmentKind(safe, data);
    const ext = extname(safe).toLowerCase();
    const meta: AttachmentMeta = { id, name: safe, kind, mime: IMAGE_MIME[ext] ?? (kind === "pdf" ? "application/pdf" : kind === "text" ? "text/plain" : "application/octet-stream"), bytes: data.byteLength, path };
    if (kind === "image") {
      try {
        meta.url = this.host.etude.storeMedia(safe, data).url;
      } catch {
        // The attachment still works without a media URL.
      }
    }
    writeFileSync(join(dir, `${id}.json`), JSON.stringify(meta));
    return publicMeta(meta);
  }

  /** Extracts PDF text once, in the background of the first read. */
  private async pages(meta: AttachmentMeta): Promise<string[]> {
    const cache = join(dirname(meta.path), `${meta.id}.pages.json`);
    if (existsSync(cache)) return JSON.parse(readFileSync(cache, "utf8"));
    const pages = await pdfPages(readFileSync(meta.path));
    writeFileSync(cache, JSON.stringify(pages));
    return pages;
  }

  async addAttachmentFile(convId: string, file: string) {
    if (!existsSync(file) || !statSync(file).isFile()) throw new AgentError(`no such file: ${file}`, 404);
    if (statSync(file).size > AGENT_MAX_ATTACHMENT_BYTES) throw new AgentError("attachments must be 50 MB or smaller", 413);
    return this.prepareAttachment(convId, this.addAttachment(convId, basename(file), readFileSync(file)).id);
  }

  /** Counts PDF pages right after upload, so the chip can show them. */
  async prepareAttachment(convId: string, id: string): Promise<Omit<AttachmentMeta, "path">> {
    const meta = this.attachment(convId, id);
    if (meta.kind === "pdf" && meta.pages === undefined) {
      try {
        meta.pages = (await this.pages(meta)).length;
      } catch (e) {
        throw new AgentError(`couldn't read the PDF: ${(e as Error).message}`);
      }
      writeFileSync(join(dirname(meta.path), `${id}.json`), JSON.stringify(meta));
    }
    return publicMeta(meta);
  }

  attachment(convId: string, id: string): AttachmentMeta {
    if (!/^[A-Za-z0-9_-]+$/.test(convId) || !/^a[\w-]+$/.test(id)) throw new AgentError(`no attachment "${id}"`, 404);
    this.host.conversationMeta(convId);
    const root = resolve(this.host.attachmentDir);
    const metaPath = resolve(root, convId, `${id}.json`);
    if (!metaPath.startsWith(root.endsWith(sep) ? root : root + sep) || !existsSync(metaPath)) throw new AgentError(`no attachment "${id}"`, 404);
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as AttachmentMeta;
    // A moved collection may still have a valid absolute path to its old copy.
    if (meta.id !== id || typeof meta.name !== "string" || /[\\/]/.test(meta.name)) throw new AgentError(`no attachment "${id}"`, 404);
    meta.path = join(dirname(metaPath), `${id}-${meta.name}`);
    if (!existsSync(meta.path)) throw new AgentError(`no attachment "${id}"`, 404);
    return meta;
  }

  async readAttachment(convId: string, args: Record<string, unknown>): Promise<string> {
    const m = this.attachment(convId, String(args.id ?? ""));
    if (m.kind === "image") return `Image ${m.name} (${m.mime}). It is in the collection's media as ${m.url ?? "(not stored)"}; put it on a card with <img src="${m.url}">. The original file is ${m.path}.`;
    if (m.kind === "anki") return `Anki package ${m.name} at ${m.path}. Import it with etude_run ["anki","import","${m.path}"] (add --dry-run first to see what it contains).`;
    if (m.kind === "pdf") {
      const pages = await this.pages(m);
      const spec = String(args.page ?? "1");
      const mm = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(spec.trim());
      if (!mm) return `page must be a number or a range like 2-4; the PDF has ${pages.length} pages`;
      const a = Math.max(1, Number(mm[1]));
      const b = Math.min(pages.length, Number(mm[2] ?? mm[1]));
      if (a > pages.length) return `the PDF has ${pages.length} pages`;
      const out = [];
      for (let p = a; p <= b; p++) out.push(`--- page ${p} of ${pages.length} ---\n${pages[p - 1] || "(no text on this page; it may be a scan)"}`);
      return truncate(out.join("\n\n"), CHUNK * 2);
    }
    if (m.kind === "text") {
      const text = readFileSync(m.path, "utf8");
      const off = Math.max(0, Math.trunc(Number(args.offset ?? 0)) || 0);
      const chunk = text.slice(off, off + CHUNK);
      return off + CHUNK < text.length ? `${chunk}\n… (characters ${off}-${off + CHUNK} of ${text.length}; read more with offset ${off + CHUNK})` : chunk || "(end of file)";
    }
    return `${m.name} is a binary file (${m.bytes} bytes) at ${m.path}; it can't be read as text.`;
  }

  /** The user's message for the model. Small text files and short PDFs go inline, so no read step is needed. */
  userText(c: UserContent, convId?: string): string {
    if (c.btw) return `${sideNote(c.btw)}\n\n${this.userText({ text: c.text, attachments: c.attachments }, convId)}`;
    if (!c.attachments?.length) return c.text;
    let budget = INLINE_BUDGET;
    const lines: string[] = [];
    const inline: string[] = [];
    for (const a of c.attachments) {
      lines.push(`- ${a.id}: ${a.name} (${a.kind}${a.pages ? `, ${a.pages} pages` : ""}, ${a.bytes} bytes)${a.url ? `, media URL ${a.url}` : ""}`);
      if (!convId || (a.kind !== "text" && a.kind !== "pdf")) continue;
      try {
        const m = this.attachment(convId, a.id);
        let text: string | null = null;
        if (m.kind === "text" && m.bytes <= budget * 4) text = readFileSync(m.path, "utf8");
        else if (m.kind === "pdf") {
          const cache = join(dirname(m.path), `${m.id}.pages.json`);
          if (existsSync(cache)) text = (JSON.parse(readFileSync(cache, "utf8")) as string[]).map((t, i) => `--- page ${i + 1} ---\n${t}`).join("\n\n");
        }
        if (text !== null && text.length <= budget) {
          inline.push(`<file id="${a.id}" name="${a.name}">\n${text}\n</file>`);
          budget -= text.length;
        }
      } catch {
        // Leave unavailable files in the list without inline text.
      }
    }
    const rest = lines.length - inline.length;
    return `${c.text}\n\nAttached files${rest ? " (read the ones not shown below with read_attachment)" : ""}:\n${lines.join("\n")}${inline.length ? `\n\n${inline.join("\n\n")}` : ""}`;
  }
}
