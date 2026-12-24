import os from "node:os";
import { sep } from "node:path";
import { EtudeError } from "./errors.ts";
import { type LocalType, PAGE } from "./folder-types.ts";
import { isTextFile } from "./text-files.ts";

/** A web file: its HTML is the file. */
export const WEB = /\.html?$/i;

// The browser build stands in for node:os and says so.
export const HERE = (os.platform() as string) !== "browser";

export const MARKDOWN = /\.(md|markdown)$/i;

const TYPES: [LocalType, RegExp][] = [
  ["markdown", MARKDOWN],
  ["etude", PAGE],
  ["web", WEB],
  ["pdf", /\.pdf$/i],
  ["image", /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i],
  ["audio", /\.(mp3|wav|m4a|ogg|oga|flac|opus|aac)$/i],
  ["video", /\.(mp4|webm|mov|mkv|ogv|m4v)$/i],
];

export function localType(name: string): LocalType {
  for (const [t, re] of TYPES) if (re.test(name)) return t;
  return isTextFile(name) || /\.(mdx|canvas|excalidraw|base|gitignore|editorconfig|lock)$/i.test(name) ? "text" : "other";
}

export const MIME: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", avif: "image/avif", bmp: "image/bmp", ico: "image/x-icon",
  mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg", oga: "audio/ogg", flac: "audio/flac", opus: "audio/ogg", aac: "audio/aac",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska", ogv: "video/ogg", m4v: "video/mp4",
};

export const extOf = (name: string) => /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";

/** The most text the editor takes in one file. */
export const MAX_TEXT_BYTES = 5 * 1024 * 1024;

/** The most bytes an Etude native file (.etude) takes on disk, matching database validation (16 MB). */
export const MAX_NATIVE_BYTES = 16 * 1024 * 1024;

/** A file with no known extension is read as text when it's small and reads as text. */
export const SNIFF_BYTES = 1024 * 1024;

export const MAX_ENTRIES = 5000;

export const SKIP_NAMES = new Set(["Thumbs.db", "desktop.ini", ".DS_Store"]);

/** Never walked when looking for a file by name or by its words. */
export const HEAVY = ["node_modules", "__pycache__"];

export const EMPTY_DOC = { type: "doc", content: [] };

export const NAME_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export const iso = (ms: number) => new Date(Math.round(ms)).toISOString();

export const parentRel = (rel: string) => (rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "");

export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Text as it's matched: lowercase, accents off (most paths are plain ASCII and only need the first). */
export const key = (s: string) => (/[^\x00-\x7f]/.test(s) ? fold(s) : s.toLowerCase());

/** UTF-8 text, or null for bytes that aren't (a NUL counts as binary). A leading BOM is dropped. */
export function decodeText(bytes: Uint8Array): string | null {
  const head = bytes.subarray(0, 8000);
  if (head.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export const hasBom = (b: Uint8Array) => b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf;

/** Windows line ends throughout: kept that way on a save. */
export const isCrlf = (text: string) => text.includes("\r\n") && !/(^|[^\r])\n/.test(text);

/** A title as a name every disk (and Obsidian) takes: no slashes, colons or control characters, no leading dot. */
export function diskName(title: string, fallback = "Untitled"): string {
  const n = String(title ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s*:\s+/g, " - ")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "_");
  // encodeInto stops at a whole code point, even when an emoji straddles the byte limit.
  const { read } = new TextEncoder().encodeInto(n, new Uint8Array(180));
  return n.slice(0, read).replace(/[. ]+$/, "") || fallback;
}

/** A file or folder name the disk takes. */
export function cleanName(raw: unknown, what = "name"): string {
  const name = String(raw ?? "").trim();
  if (!name) throw new EtudeError(`give a ${what}`);
  if (name === "." || name === ".." || /[/\0]/.test(name) || (sep === "\\" && /[\\:*?"<>|]/.test(name))) throw new EtudeError(`"${name.slice(0, 60)}" can't be a file name`);
  if (new TextEncoder().encode(name).length > 255) throw new EtudeError("that name is too long for a file");
  return name;
}

/** Two names that differ only in case are one file on most macOS and Windows disks. */
export const pathKey = (path: string) => (process.platform === "linux" ? path : path.toLowerCase());

export const likePrefix = (s: string) => `${s.replace(/[\\%_]/g, "\\$&")}%`;

/** True when `path` is `want` or ends with "/" + `want`, ignoring case and accents (`want` already is a key). */
export function endsWithName(path: string, want: string): boolean {
  // Accents can change a name's length ("é" as two code points), so a path that isn't plain ASCII is folded whole.
  if (/[^\x00-\x7f]/.test(path)) {
    const k = fold(path);
    return k === want || k.endsWith(`/${want}`);
  }
  const at = path.length - want.length;
  if (at < 0 || (at > 0 && path.charCodeAt(at - 1) !== 47)) return false;
  return (at ? path.slice(at) : path).toLowerCase() === want;
}

/** How many folders apart two places are. */
export function distance(a: string, b: string): number {
  const x = a ? a.split("/") : [];
  const y = b ? b.split("/") : [];
  let same = 0;
  while (same < x.length && same < y.length && x[same] === y[same]) same++;
  return x.length - same + (y.length - same);
}
