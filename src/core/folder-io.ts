import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { EtudeError } from "./errors.ts";
import { MAX_TEXT_BYTES } from "./folder-paths.ts";
import type { NativeKind } from "./folder-types.ts";

type PeekHead = { kind: NativeKind; pageTitle?: string };

const PEEK_HEAD_CACHE_MAX = 2000;

export const peekHeadCache = new Map<string, { mtimeMs: number; size: number; ino: number; ctimeMs: number; value: PeekHead }>();

/** Which kind a .etude file says it is, from its first bytes (the kind is written first), without reading it whole. */
export function peekHead(path: string, st?: fs.Stats | null): PeekHead {
  const stat = st ?? statOrNull(path);
  const ino = stat?.ino ?? 0;
  const ctimeMs = stat?.ctimeMs ?? 0;
  if (stat) {
    const hit = peekHeadCache.get(path);
    if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size && hit.ino === ino && hit.ctimeMs === ctimeMs) {
      peekHeadCache.delete(path);
      peekHeadCache.set(path, hit);
      return hit.value;
    }
  }
  let fd: number | null = null;
  try {
    fd = fs.openSync(path, "r");
    const buf = Buffer.alloc(512);
    const n = fs.readSync(fd, buf, 0, 512, 0);
    const raw = buf.toString("utf8", 0, n);
    const kind = (/"kind"\s*:\s*"(page|canvas|kanban|database)"/.exec(raw)?.[1] as NativeKind | undefined) ?? "page";
    // Only inspect header keys before the body ("doc" / "scene" / "board") so nested block/card titles never match.
    const bodyAt = raw.search(/"(?:doc|scene|board|database)"\s*:/);
    const head = bodyAt >= 0 ? raw.slice(0, bodyAt) : raw;
    const tm = /"title"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(head);
    let pageTitle: string | undefined;
    if (tm) {
      try {
        const parsed = JSON.parse(`"${tm[1]}"`);
        if (typeof parsed === "string" && parsed.trim()) pageTitle = parsed.trim();
      } catch {}
    }
    const value: PeekHead = pageTitle ? { kind, pageTitle } : { kind };
    if (stat) {
      if (peekHeadCache.has(path)) peekHeadCache.delete(path);
      else if (peekHeadCache.size >= PEEK_HEAD_CACHE_MAX) peekHeadCache.delete(peekHeadCache.keys().next().value!);
      peekHeadCache.set(path, { mtimeMs: stat.mtimeMs, size: stat.size, ino, ctimeMs, value });
    }
    return value;
  } catch {
    return { kind: "page" };
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

// ---------------------------------------------------------------- helpers

export function isLink(p: string): boolean {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

export function statOrNull(path: string): fs.Stats | null {
  try {
    return fs.statSync(path);
  } catch {
    return null;
  }
}

export const isDir = (path: string) => !!statOrNull(path)?.isDirectory();

export const reason = (e: unknown) => String((e as { code?: string })?.code ?? (e as Error)?.message ?? e);

export const entryExists = (path: string) => fs.lstatSync(path, { throwIfNoEntry: false }) !== undefined;

/** `name` if nothing in `dir` has it, else "name 1", "name 2"… before the extension. */
export function freeName(dir: string, name: string): string {
  if (!entryExists(join(dir, name))) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let i = 1; i < 10_000; i++) {
    const next = `${stem} ${i}${ext}`;
    if (!entryExists(join(dir, next))) return next;
  }
  throw new EtudeError(`too many files called "${name}"`, 409);
}

export function editableBytes(path: string, st: fs.Stats, maxBytes = MAX_TEXT_BYTES) {
  if (st.size > maxBytes) throw new EtudeError(`${basename(path)} is too big to edit here (${Math.round(maxBytes / (1024 * 1024))} MB at most)`, 413);
  return fs.readFileSync(path);
}

export function checkedText(text: string, maxBytes = MAX_TEXT_BYTES) {
  if (Buffer.byteLength(text) > maxBytes) throw new EtudeError(`that's too big for one file (${Math.round(maxBytes / (1024 * 1024))} MB at most)`, 413);
  return text;
}

/**
 * Replaces a file's contents in one step: written beside it and renamed over it, so a crash never leaves half a
 * file. A link keeps pointing where it did, and a file with hard links (or another owner) is written in place.
 */
export function writeWhole(path: string, text: string, st: fs.Stats) {
  peekHeadCache.delete(path);
  const real = fs.realpathSync(path);
  const mine = typeof process.getuid !== "function" || st.uid === process.getuid();
  // When the inode must stay put, only shorten the file after the entire write succeeds.
  const inPlace = () => {
    const fd = fs.openSync(real, "r+");
    try {
      fs.writeFileSync(fd, text);
      fs.ftruncateSync(fd, Buffer.byteLength(text));
    } finally {
      fs.closeSync(fd);
    }
  };
  if ((st.nlink ?? 1) > 1 || !mine) return inPlace();
  // A valid file name can already fill the filesystem's entire component limit.
  const tmp = join(dirname(real), `.${randomUUID()}.etude-tmp`);
  let written = false;
  try {
    fs.writeFileSync(tmp, text, { mode: st.mode & 0o777, flag: "wx", flush: true });
    written = true;
    fs.renameSync(tmp, real);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    if (!written && code === "EEXIST") throw e;
    try {
      fs.rmSync(tmp, { force: true });
    } catch {}
    // Some mounts (macOS WebDAV/FUSE, Windows indexers/SMB) refuse rename-over-existing.
    // A failed temp write must never touch the original, so only fall back after `written` succeeded.
    if (written && (code === "EINVAL" || code === "EXDEV" || code === "EPERM" || code === "EACCES" || code === "ENOTSUP" || code === "EOPNOTSUPP" || code === "EBUSY")) return inPlace();
    throw e;
  }
}
