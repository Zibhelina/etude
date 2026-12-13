import { unzipSync } from "fflate";
import { EtudeError } from "./errors.ts";
import { MAX_MEDIA_BYTES } from "./media.ts";
import { NOTION_MAX_UPLOAD } from "./notion-types.ts";

export const dir = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
export const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export const stem = (path: string) => path.replace(/\.(?:md|csv|pdf)$/i, "").replace(/([a-f\d]{32})_all$/i, "$1");
const suffix = /(?:^|\s+)([a-f\d]{32})$/i;
export const sourceId = (name: string) => suffix.exec(base(name))?.[1].toLowerCase();
export const clean = (name: string) => base(name).replace(suffix, "").trim() || "Untitled";

export function decode(path: string) {
  try { return decodeURIComponent(path).normalize("NFC"); } catch { return path.normalize("NFC"); }
}

export function linkId(href: string) {
  if (/^https?:\/\//i.test(href)) {
    try {
      const url = new URL(href);
      if (!/(^|\.)notion\.(so|site|com)$/i.test(url.hostname)) return;
      const value = url.searchParams.get("p") || url.pathname;
      return /([\da-f]{32})\/?$/i.exec(value.replaceAll("-", ""))?.[1].toLowerCase();
    } catch { return; }
  }
  return sourceId(stem(decode(href.split(/[?#]/)[0])));
}

// ../ is common in exported links. It can move within the archive, never above its root.
export function relativePath(from: string, reference: string): string | undefined {
  const path = decode(reference.split(/[?#]/)[0]);
  if (!path || /^(?:[a-z][\w+.-]*:|\/)|[\\\0]/i.test(path)) return;
  const pieces = from.split("/").slice(0, -1);
  for (const part of path.split("/")) {
    if (part === "..") {
      if (!pieces.pop()) return;
    } else if (part && part !== ".") pieces.push(part);
  }
  return pieces.join("/");
}

function archivePath(name: string) {
  const path = name.normalize("NFC").replace(/^(?:\.\/)+/, "");
  if (!path || /^(?:[a-z]:|\/)|[\\\0]/i.test(path) || path.split("/").includes("..") || path === "__proto__") {
    throw new EtudeError("Unsafe path in Notion ZIP. Use an export with relative file names only.");
  }
  const decoded = decode(path);
  if (/^(?:[a-z]:|\/)|[\\\0]/i.test(decoded) || decoded.split("/").includes("..")) throw new EtudeError("Unsafe encoded path in Notion ZIP");
  if (path.length > 4096 || path.split("/").length > 128) throw new EtudeError("Notion ZIP path too long or deeply nested", 413);
  return path.replace(/\/(?:\.\/|\/)+/g, "/");
}

/** The wrapper and all its parts share one budget. fflate bounds inflation to the declared output size. */
export function readNotionZip(bytes: Uint8Array) {
  if (bytes.byteLength > NOTION_MAX_UPLOAD) throw new EtudeError("Notion ZIP exceeds the 128 MiB upload limit", 413);
  let count = 0, total = 0;
  const files = new Map<string, Uint8Array>();
  const directories = new Set<string>();
  function unpack(data: Uint8Array, prefix: string, depth: number) {
    const names = new Map<string, string>();
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(data, { filter(entry) {
        if (++count > 20_000) throw new EtudeError("Notion ZIP has too many entries (20,000 maximum)", 413);
        const size = Math.max(entry.size, entry.originalSize);
        if (!Number.isSafeInteger(size) || size > MAX_MEDIA_BYTES) throw new EtudeError("Notion ZIP entry too large (100 MiB maximum per file)", 413);
        if ((total += size) > 512 * 1024 ** 2) throw new EtudeError("Notion ZIP exceeds the 512 MiB uncompressed size limit", 413);
        if (entry.name === "./") return false;
        const path = archivePath(prefix + archivePath(entry.name));
        if (path.split("/").some((p) => p === "__MACOSX" || p === ".DS_Store")) return false;
        if (path.endsWith("/")) {
          directories.add(path.slice(0, -1));
          return false;
        }
        if (names.has(entry.name)) throw new EtudeError("Duplicate file in Notion ZIP: " + path);
        names.set(entry.name, path);
        return true;
      } });
    } catch (error) {
      if (error instanceof EtudeError) throw error;
      throw new EtudeError("Could not read the Notion ZIP. Try exporting it again as Markdown & CSV.");
    }
    for (const [name, contents] of Object.entries(entries)) {
      const path = names.get(name)!;
      if (/\.zip$/i.test(name) && (/^Export(?:Block)?[-_ ]/i.test(base(name)) || names.size === 1)) {
        if (depth >= 2) throw new EtudeError("Notion ZIP is nested too deeply (two levels maximum)");
        unpack(contents, dir(path) ? dir(path) + "/" : "", depth + 1);
      } else {
        if (files.has(path)) throw new EtudeError("Duplicate file in Notion ZIP: " + path);
        files.set(path, contents);
      }
    }
  }
  unpack(bytes, "", 0);
  return { files, directories };
}
