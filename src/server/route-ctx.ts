// Shared server constants, options, and HTTP helpers used across route modules without circular imports.
import type { Context } from "hono";
import fs, { readFileSync, statSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Etude, StudyScope } from "../core/engine.ts";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const VERSION: string = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;

export const MIME: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".mp3": "audio/mpeg",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".zip": "application/zip",
  ".whl": "application/zip",
  ".tar": "application/x-tar",
  ".bcmap": "application/octet-stream",
  ".pfb": "application/octet-stream",
};

/**
 * Card documents run a type's own code. `sandbox allow-scripts` gives them an opaque origin even
 * when opened as a top-level page (a link to /frame/<type>), so that code can never act as the app.
 */
export const FRAME_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-cache",
  "Access-Control-Allow-Origin": "*",
  "Content-Security-Policy": "sandbox allow-scripts",
};

export interface AppOptions {
  /** Require this bearer token on every API call (for access from other devices). */
  token?: string;
  /** Serve the built web app from here; omit in dev (Vite serves it). */
  webDist?: string | null;
  /** The card editor kit (default: `kit/` inside the web build, else web/dist/kit in the repo). */
  kitDir?: string | null;
  /** Restarts the server on the new code after a successful update. Without it, the update tells the user to restart. */
  onRestart?: () => void;
  /** Extra Host names (no port) to answer for without a token, besides localhost and Tailscale's *.ts.net. */
  allowHosts?: string[];
  /** Listening on this computer only: keep the Host check even with a token, so a rebound name can't reach the pages outside /api. */
  localOnly?: boolean;
  /** Per-launch secret used to prove local engine ownership on GET /api/settings?handshake=<nonce>. */
  handshakeSecret?: string;
}

export interface RouteContext {
  etude: Etude;
  opts: AppOptions;
  appCsp: string;
  embedAppCsp?: string;
}

/**
 * Wraps a Node `fs.createReadStream` in a Web `ReadableStream<Uint8Array>` with backpressure.
 * Uses `{ highWaterMark: 0 }` so creating a Response never opens an fd until a consumer actually reads the body
 * (prevents fd leaks / Windows EPERM when callers only inspect headers). Falls back to sync read under the browser VFS shim.
 */
export function fileReadableStream(path: string, opts?: { start?: number; end?: number }): ReadableStream<Uint8Array<ArrayBuffer>> {
  const create = (fs as unknown as { createReadStream?: typeof fs.createReadStream }).createReadStream;
  if (typeof create !== "function") {
    return new ReadableStream<Uint8Array<ArrayBuffer>>(
      {
        pull(controller) {
          const buf = readFileSync(path);
          const start = opts?.start ?? 0;
          const end = opts?.end !== undefined ? Math.min(opts.end + 1, buf.byteLength) : buf.byteLength;
          const slice = new Uint8Array(Math.max(0, end - start));
          if (slice.byteLength > 0) slice.set(buf.subarray(start, end));
          if (slice.byteLength > 0) controller.enqueue(slice);
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
  }
  let stream: fs.ReadStream | null = null;
  let started = false;
  let finished = false;
  return new ReadableStream<Uint8Array<ArrayBuffer>>(
    {
      pull(controller) {
        if (finished) return;
        if (!started) {
          started = true;
          stream = create(path, opts);
          stream.on("data", (chunk: Buffer | string) => {
            if (finished) return;
            let bytes: Uint8Array<ArrayBuffer>;
            if (typeof chunk === "string") {
              bytes = new TextEncoder().encode(chunk);
            } else {
              bytes = new Uint8Array(chunk.byteLength);
              bytes.set(chunk);
            }
            controller.enqueue(bytes);
            if ((controller.desiredSize ?? 1) <= 0) stream?.pause();
          });
          stream.once("end", () => {
            if (finished) return;
            finished = true;
            stream = null;
            controller.close();
          });
          stream.once("error", (err) => {
            if (finished) return;
            finished = true;
            stream = null;
            controller.error(err);
          });
        } else {
          stream?.resume();
        }
      },
      cancel() {
        finished = true;
        stream?.destroy();
        stream = null;
      },
    },
    { highWaterMark: 0 },
  );
}

function stripWeakTag(tag: string): string {
  const trimmed = tag.trim();
  return trimmed.startsWith("W/") ? trimmed.slice(2).trim() : trimmed;
}

function etagMatches(ifNoneMatch: string, etag: string): boolean {
  const target = stripWeakTag(etag);
  for (const part of ifNoneMatch.split(",")) {
    const candidate = part.trim();
    if (candidate === "*" || stripWeakTag(candidate) === target) return true;
  }
  return false;
}

export function sendFile(
  c: Context,
  path: string,
  opts: { cors?: boolean; cache?: string; mime?: string; headers?: Record<string, string>; stat?: fs.Stats; etag?: boolean } = {},
) {
  let st: fs.Stats;
  if (opts.stat) {
    st = opts.stat;
  } else {
    try {
      st = statSync(path);
    } catch {
      return c.text("not found", 404);
    }
  }
  if (!st.isFile()) return c.text("not found", 404);
  const headers: Record<string, string> = {
    "Content-Type": opts.mime ?? MIME[extname(path)] ?? "application/octet-stream",
    "Cache-Control": opts.cache ?? "no-cache",
    "Content-Length": String(st.size),
    ...(opts.headers ?? {}),
  };
  // Card frames have an opaque origin, so everything they load is a cross-origin request.
  if (opts.cors) headers["Access-Control-Allow-Origin"] = "*";
  if (opts.etag !== false) {
    const existingEtag = Object.entries(headers).find(([k]) => k.toLowerCase() === "etag")?.[1];
    const etag = existingEtag ?? `W/"${st.size}-${Math.trunc(st.mtimeMs)}"`;
    if (!existingEtag) headers["ETag"] = etag;
    const inm = c.req.header("if-none-match");
    if (inm && etagMatches(inm, etag)) {
      const notModHeaders: Record<string, string> = {
        "Cache-Control": headers["Cache-Control"],
        ETag: etag,
      };
      if (opts.cors) notModHeaders["Access-Control-Allow-Origin"] = "*";
      if (headers["Content-Security-Policy"]) notModHeaders["Content-Security-Policy"] = headers["Content-Security-Policy"];
      if (headers["X-Content-Type-Options"]) notModHeaders["X-Content-Type-Options"] = headers["X-Content-Type-Options"];
      return c.body(null, 304, notModHeaders);
    }
  }
  if (st.size === 0) return c.body(new Uint8Array(0), 200, headers);
  return c.body(fileReadableStream(path), 200, headers);
}

/** Hostnames trusted in X-Forwarded-Host: loopback, Tailscale MagicDNS (*.ts.net), and any explicitly allowed hosts. */
export function isAllowedForwardedHost(hostHeader: string, extra: Set<string> = new Set()): boolean {
  let name = hostHeader.toLowerCase().trim();
  if (!name || /[\s/@\\?#"<>]/.test(name)) return false;
  if (name.startsWith("[")) {
    const end = name.indexOf("]");
    if (end === -1) return false;
    const rest = name.slice(end + 1);
    if (rest && !/^:\d{1,5}$/.test(rest)) return false;
    name = name.slice(0, end + 1);
  } else {
    const colon = name.indexOf(":");
    if (colon !== -1) {
      if (!/^\d{1,5}$/.test(name.slice(colon + 1))) return false;
      name = name.slice(0, colon);
    }
  }
  name = name.replace(/\.$/, "");
  if (name === "localhost" || name.endsWith(".localhost") || name === "[::1]" || /^127(\.\d{1,3}){3}$/.test(name)) return true;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(name)) return true;
  return extra.has(name);
}

/**
 * Parses the rightmost X-Forwarded-Host entry and validates it against allowed hosts,
 * falling back to the Host header when absent or untrusted.
 */
export function forwardedHost(c: Context, allowHosts?: Iterable<string>): string {
  const extra = new Set([...(allowHosts ?? [])].map((h) => h.toLowerCase()));
  const rawFwdList = (c.req.header("x-forwarded-host") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const rawFwd = rawFwdList.length ? rawFwdList[rawFwdList.length - 1] : "";
  if (rawFwd && isAllowedForwardedHost(rawFwd, extra)) return rawFwd;
  return (c.req.header("host") ?? "").split(",")[0].trim();
}

/** The app's public root. Behind a TLS proxy (Tailscale serve) the request arrives as http, so trust rightmost validated X-Forwarded-Proto/Host or card frames load their runtime over http and get blocked as mixed content. */
export function publicBase(c: Context, allowHosts?: Iterable<string>): string {
  const u = new URL("/", c.req.url);
  const rawProtoList = (c.req.header("x-forwarded-proto") ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const proto = rawProtoList.length ? rawProtoList[rawProtoList.length - 1] : "";
  if (proto === "https" || proto === "http") u.protocol = proto + ":";
  const host = forwardedHost(c, allowHosts);
  if (host) {
    try {
      const check = new URL(`${u.protocol}//${host}/`);
      if (check.host) u.host = check.host;
    } catch {
      // Malformed Host header: keep c.req.url's host.
    }
  }
  return u.toString();
}

export function scopeOf(c: Context): StudyScope {
  const mode = c.req.query("mode");
  const rawLimit = c.req.query("limit");
  const parsedLimit = rawLimit !== undefined && rawLimit !== "" ? Number(rawLimit) : undefined;
  const order = c.req.query("order");
  return {
    deck: c.req.query("deck") || undefined,
    query: c.req.query("q") || undefined,
    ahead: c.req.query("ahead") === "1" || undefined,
    placement: c.req.query("placement") || undefined,
    warmup: mode === "warmup" || undefined,
    limit: parsedLimit !== undefined && Number.isFinite(parsedLimit) && parsedLimit >= 0 ? Math.floor(parsedLimit) : undefined,
    noNew: c.req.query("noNew") === "1" || mode === "warmup" || undefined,
    order: order === "retrievability" ? "retrievability" : undefined,
  };
}
