// Shared server constants, options, and HTTP helpers used across route modules without circular imports.
import type { Context } from "hono";
import { existsSync, readFileSync, statSync } from "node:fs";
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
}

export interface RouteContext {
  etude: Etude;
  opts: AppOptions;
  appCsp: string;
}

export function sendFile(c: Context, path: string, opts: { cors?: boolean; cache?: string; mime?: string; headers?: Record<string, string> } = {}) {
  if (!existsSync(path) || !statSync(path).isFile()) return c.text("not found", 404);
  const headers: Record<string, string> = {
    "Content-Type": opts.mime ?? MIME[extname(path)] ?? "application/octet-stream",
    "Cache-Control": opts.cache ?? "no-cache",
    ...(opts.headers ?? {}),
  };
  // Card frames have an opaque origin, so everything they load is a cross-origin request.
  if (opts.cors) headers["Access-Control-Allow-Origin"] = "*";
  return c.body(readFileSync(path), 200, headers);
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
