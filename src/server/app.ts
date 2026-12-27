// HTTP API, card frames, the card runtime and the web app.
import { Hono } from "hono";
import { existsSync } from "node:fs";
import { join } from "node:path";
import * as zlib from "node:zlib";
import { EtudeError, type Etude } from "../core/engine.ts";
import { ScriptError } from "../core/sandbox.ts";
import { AgentError } from "../core/agent.ts";
import { UpdateError } from "../core/update.ts";
import { streamEventFor, telemetryFor, usageEventFor } from "../core/telemetry.ts";
import { body, mimeEssence } from "./http.ts";
import { ROOT, type AppOptions } from "./route-ctx.ts";
import { syncRoutes } from "./sync.ts";
import { shareRoutes } from "./share.ts";
import { accountRoutes } from "./account.ts";
import { folderRoutes } from "./folders.ts";
import { collectionRoutes } from "./routes-collection.ts";
import { notificationRoutes } from "./routes-notifications.ts";
import { calendarRoutes } from "./routes-calendar.ts";
import { studyRoutes } from "./routes-study.ts";
import { settingsRoutes } from "./routes-settings.ts";
import { agentRoutes } from "./routes-agent.ts";
import { agentHubGuard, desktopClusterGraphOrigin } from "./routes-agent-hub.ts";
import { marketRoutes } from "./routes-market.ts";
import { desktopTerminalOrigin, terminalGuard, terminalRoutes } from "./routes-terminal.ts";
import { frameRoutes } from "./routes-frames.ts";

export type { AppOptions };

const BASE_APP_CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  // Notes can embed YouTube (privacy-enhanced) and Vimeo players; nothing else frames in the app page.
  "frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
];

/** Policy for /embed pages, which stay framable by notes and external widgets. */
export const EMBED_APP_CSP = BASE_APP_CSP_DIRECTIVES.join("; ");

/**
 * The app page's own policy. Only the app's bundled scripts run here; card code runs in sandboxed
 * frames loaded by URL (/frame/<type>, /frame-doc/<id>), which carry their own policy.
 * Disallows framing everywhere except /embed (which uses EMBED_APP_CSP).
 */
export const APP_CSP = [...BASE_APP_CSP_DIRECTIVES, "frame-ancestors 'none'"].join("; ");

/**
 * Native Capacitor shell origins allowed to reach this server cross-origin when the phone app uses it as its remote
 * host. `https://localhost` is Android's, but also any local HTTPS server's, so they only reach what the phone app
 * asks a remote host for (`nativeAppRoute`).
 */
const NATIVE_APP_ORIGINS = new Set(["capacitor://localhost", "ionic://localhost", "https://localhost"]);

export function isNativeAppOrigin(origin: string): boolean {
  return NATIVE_APP_ORIGINS.has(origin);
}

/** What the phone app asks a remote host for (web/src/lib/transport.ts): Ask, and the folders and files on that computer. */
export function nativeAppRoute(method: string, path: string): boolean {
  if (path.startsWith("/api/agent/")) return true;
  if (path === "/api/folders" || path.startsWith("/api/folders/")) return true;
  if (path === "/api/notes") return method === "POST";
  if (["/api/notes/previews", "/api/notes/search", "/api/notes/pinned", "/api/notes/recent"].includes(path)) return method === "GET";
  return /^\/api\/notes\/fs(?::|%3a)/i.test(path);
}

/** Hostnames always served: loopback, and Tailscale MagicDNS names, which only Tailscale can point anywhere. */
export function hostAllowed(hostHeader: string, extra: Set<string> = new Set()): boolean {
  let name = hostHeader.toLowerCase().trim();
  if (name.startsWith("[")) name = name.slice(0, name.indexOf("]") + 1);
  else name = name.replace(/:\d+$/, "");
  name = name.replace(/\.$/, "");
  if (name === "localhost" || name.endsWith(".localhost") || name === "[::1]" || /^127(\.\d{1,3}){3}$/.test(name)) return true;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(name)) return true;
  return extra.has(name);
}

const GZIP_MIN_BYTES = 4096;
const GZIP_MAX_BYTES = 16 * 1024 * 1024;
const GZIP_CACHE_MAX_ENTRIES = 64;
const GZIP_CACHE_MAX_BYTES = 12 * 1024 * 1024;
const COMPRESSIBLE_TYPE = /^(?:text\/(?!event-stream\b)|application\/(?:json|javascript|x-javascript|xml|wasm|calendar|problem\+json)|image\/svg\+xml)/i;
const CAN_GZIP = typeof process !== "undefined" && typeof process.versions?.node === "string" && typeof (zlib as { gzip?: unknown }).gzip === "function";

function acceptsGzip(header: string | undefined): boolean {
  if (!header) return false;
  for (const part of header.split(",")) {
    const [rawEnc, ...params] = part.trim().toLowerCase().split(";");
    if (rawEnc.trim() !== "gzip") continue;
    const qParam = params.find((p) => p.trim().startsWith("q="));
    if (!qParam) return true;
    const q = Number(qParam.trim().slice(2));
    if (Number.isFinite(q) && q > 0) return true;
  }
  return false;
}

function gzipAsync(buf: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    zlib.gzip(buf, { level: 4 }, (err, out) => {
      if (err) reject(err);
      else if (out.byteOffset === 0 && out.byteLength === out.buffer.byteLength && out.buffer instanceof ArrayBuffer) {
        resolve(new Uint8Array(out.buffer, 0, out.byteLength));
      } else {
        const copy = new Uint8Array(out.byteLength);
        copy.set(out);
        resolve(copy);
      }
    });
  });
}

/** The whole body when it's at most `max` bytes; else a stream of the same bytes, without holding more than `max`. */
export async function readUpTo(source: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array>> {
  const reader = source.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    bytes += value.byteLength;
    if (bytes > max) {
      return new ReadableStream<Uint8Array>(
        {
          async pull(controller) {
            const held = chunks.shift();
            if (held) return controller.enqueue(held);
            const next = await reader.read();
            if (next.done) controller.close();
            else controller.enqueue(next.value);
          },
          cancel: (reason) => reader.cancel(reason),
        },
        { highWaterMark: 0 },
      );
    }
  }
  const whole = new Uint8Array(bytes);
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.byteLength;
  }
  return whole;
}

export function createApp(etude: Etude, opts: AppOptions = {}) {
  const app = new Hono();
  opts = { ...opts, kitDir: opts.kitDir ?? [opts.webDist && join(opts.webDist, "kit"), join(ROOT, "web", "dist", "kit")].find((d) => d && existsSync(join(d, "kit.js"))) ?? null };

  // No Referer from any page or frame: a card frame, or a site a card or the app links to, never learns
  // the address it came from (an app page opened with ?token=… carries it until the app removes it).
  app.use("*", async (c, next) => {
    await next();
    try {
      c.res.headers.set("Referrer-Policy", "no-referrer");
    } catch {
      // A response with immutable headers (proxied as is) keeps its own.
    }
  });

  app.onError((err, c) => {
    if (err instanceof EtudeError) {
      // Account errors carry the Sync server's code (sync_required, not_owned…); the store apps reword those.
      const code = (err as { code?: unknown }).code;
      return c.json(typeof code === "string" ? { error: err.message, code } : { error: err.message }, err.status as 400);
    }
    if (err instanceof AgentError) return c.json({ error: err.message, ...(err.code ? { code: err.code, provider: err.provider } : {}) }, err.status as 400);
    // An external ACP agent failing to start (missing CLI on PATH, exited, timed out) is an environment problem,
    // not a bug in Etude: answer cleanly without sending a core.error crash report.
    if (err?.name === "AcpError") return c.json({ error: err.message }, 409);
    if (err instanceof UpdateError) return c.json({ error: err.message, details: err.details }, err.status as 400);
    // A card type's own script failing (prepare, a generator, a grader) is the deck's problem, not a bug in Etude, and
    // its message carries the card's ids and text: answered, never sent as an error report.
    if (err instanceof ScriptError) return c.json({ error: err.message }, 422);
    console.error(err);
    // A bug in the core (not a refusal): an anonymous error report, when they're on (src/core/telemetry.ts).
    try {
      telemetryFor(etude).report({ kind: "core.error", message: `${err?.name ?? "Error"}: ${String(err?.message ?? err)}`, stack: String(err?.stack ?? "") });
    } catch {}
    return c.json({ error: String(err?.message ?? err) }, 500);
  });

  terminalGuard(app, etude, opts);

  // DNS rebinding: a page on evil.example that re-resolves to 127.0.0.1 still sends Host: evil.example.
  // Only names that can't be rebound by a stranger are served without a token.
  const allowHosts = new Set((opts.allowHosts ?? []).map((h) => h.toLowerCase()));
  app.use("*", async (c, next) => {
    if (opts.token && !opts.localOnly) return next();
    const raw = (c.req.header("host") ?? "").toLowerCase();
    if (!raw) return next(); // HTTP/1.0 clients and in-process requests (tests, app.request) send none
    if (hostAllowed(raw, allowHosts)) return next();
    return c.json({ error: `host "${raw}" refused: Etude only answers on localhost. Run it with --allow-host ${raw.replace(/:\d+$/, "")} (or --token) to serve this name.` }, 421);
  });

  // Native Capacitor shells (iOS/Android) can route Ask and folder requests here while staying local for everything else.
  // Allow only exact native shell origins (never wildcard `*` or arbitrary websites).
  app.use("/api/*", async (c, next) => {
    const origin = c.req.header("origin")?.trim();
    if (!origin || !isNativeAppOrigin(origin)) return next();
    const preflight = c.req.method === "OPTIONS";
    const method = preflight ? (c.req.header("access-control-request-method") ?? "GET").toUpperCase() : c.req.method;
    const allowed = nativeAppRoute(method, c.req.path) || (preflight && c.req.path === "/api/notes");
    if (!allowed) {
      await next();
      // A newer phone app can tell that this host doesn't have a route; nothing else is readable.
      if (c.res.status === 404) {
        c.res.headers.set("Access-Control-Allow-Origin", origin);
        c.res.headers.append("Vary", "Origin");
      }
      return;
    }
    if (preflight) {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Etude-Cluster-UI",
          "Access-Control-Max-Age": "600",
          Vary: "Origin",
        },
      });
    }
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Vary", "Origin", { append: true });
    try {
      await next();
    } finally {
      try {
        if (c.res) {
          c.res.headers.set("Access-Control-Allow-Origin", origin);
          const vary = c.res.headers.get("Vary") ?? "";
          if (!vary.split(",").some((v) => v.trim().toLowerCase() === "origin")) {
            c.res.headers.append("Vary", "Origin");
          }
        }
      } catch {
        // A response with immutable headers keeps its own.
      }
    }
  });

  agentHubGuard(app, { appOptions: opts, isHostAllowed: (host) => hostAllowed(host, allowHosts) });

  // Lightweight async gzip compression on Node for compressible responses >= 4 KiB.
  // Runs outside telemetry (so telemetry still reads plain JSON) and skips SSE, ranges, media, and browser worker builds.
  // Immutable static responses (content-hashed `/assets/*`) are cached in a bounded LRU so repeat windows skip disk+zlib.
  if (CAN_GZIP) {
    const gzipCache = new Map<string, Uint8Array<ArrayBuffer>>();
    let gzipCacheBytes = 0;
    const cacheGet = (key: string): Uint8Array<ArrayBuffer> | undefined => {
      const hit = gzipCache.get(key);
      if (!hit) return undefined;
      gzipCache.delete(key);
      gzipCache.set(key, hit);
      return hit;
    };
    const cacheSet = (key: string, body: Uint8Array<ArrayBuffer>) => {
      if (body.byteLength > GZIP_CACHE_MAX_BYTES) return;
      const existing = gzipCache.get(key);
      if (existing) {
        gzipCacheBytes -= existing.byteLength;
        gzipCache.delete(key);
      }
      while (gzipCache.size >= GZIP_CACHE_MAX_ENTRIES || gzipCacheBytes + body.byteLength > GZIP_CACHE_MAX_BYTES) {
        const oldestKey = gzipCache.keys().next().value;
        if (oldestKey === undefined) break;
        gzipCacheBytes -= gzipCache.get(oldestKey)!.byteLength;
        gzipCache.delete(oldestKey);
      }
      gzipCache.set(key, body);
      gzipCacheBytes += body.byteLength;
    };
    const applyGzipResponse = (c: { res: Response | undefined }, res: Response, compressed: Uint8Array<ArrayBuffer>) => {
      const headers = new Headers(res.headers);
      headers.set("Content-Encoding", "gzip");
      headers.set("Content-Length", String(compressed.byteLength));
      const vary = headers.get("Vary") ?? "";
      if (!vary.split(",").some((v) => v.trim().toLowerCase() === "accept-encoding")) {
        headers.append("Vary", "Accept-Encoding");
      }
      c.res = undefined;
      c.res = new Response(compressed, { status: res.status, statusText: res.statusText, headers });
    };

    app.use("*", async (c, next) => {
      await next();
      if (c.req.method === "HEAD" || c.req.method === "OPTIONS") return;
      if (!acceptsGzip(c.req.header("accept-encoding"))) return;
      const res = c.res;
      if (!res || !res.body) return;
      if (res.status < 200 || res.status === 204 || res.status === 206 || res.status === 304) return;
      if (res.headers.has("content-encoding") || res.headers.has("content-range")) return;
      const ct = res.headers.get("content-type") ?? "";
      if (!COMPRESSIBLE_TYPE.test(ct)) return;
      const clHeader = res.headers.get("content-length");
      if (clHeader !== null) {
        const cl = Number(clHeader);
        if (Number.isFinite(cl) && (cl < GZIP_MIN_BYTES || cl > GZIP_MAX_BYTES)) return;
      }
      const cacheControl = res.headers.get("cache-control") ?? "";
      // A private response can depend on who asks and by which address (a card frame carries the server's own URL).
      const cacheKey =
        c.req.method === "GET" && res.status === 200 && cacheControl.includes("immutable") && !/\b(?:private|no-store)\b/i.test(cacheControl)
          ? `${c.req.path}${new URL(c.req.url).search}|${res.headers.get("etag") ?? ""}|${clHeader ?? ""}`
          : null;
      if (cacheKey) {
        const cached = cacheGet(cacheKey);
        if (cached) {
          void res.body.cancel().catch(() => {});
          applyGzipResponse(c, res, cached);
          return;
        }
      }
      const raw = await readUpTo(res.body, GZIP_MAX_BYTES);
      if (raw instanceof ReadableStream || raw.byteLength < GZIP_MIN_BYTES) {
        c.res = undefined;
        c.res = new Response(raw, { status: res.status, statusText: res.statusText, headers: new Headers(res.headers) });
        return;
      }
      const compressed = await gzipAsync(raw);
      if (compressed.byteLength >= raw.byteLength) {
        c.res = undefined;
        c.res = new Response(raw, { status: res.status, statusText: res.statusText, headers: new Headers(res.headers) });
        return;
      }
      if (cacheKey) cacheSet(cacheKey, compressed);
      applyGzipResponse(c, res, compressed);
    });
  }

  // Mutating requests must be JSON from this app: blocks other websites from driving a local server.
  app.use("/api/*", async (c, next) => {
    if (opts.token) {
      const auth = c.req.header("authorization") ?? "";
      const q = c.req.query("token");
      if (auth !== `Bearer ${opts.token}` && q !== opts.token) return c.json({ error: "unauthorized" }, 401);
    }
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      const essence = mimeEssence(c.req.header("content-type"));
      // Package and media uploads send bytes; other mutations must be JSON.
      const binary =
        c.req.method === "POST" &&
        (["/api/anki/import", "/api/media"].includes(c.req.path) || /^\/api\/agent\/conversations\/[\w-]+\/attachments$/.test(c.req.path)) &&
        essence === "application/octet-stream";
      const notion = c.req.method === "POST" && c.req.path === "/api/notes/import/notion";
      if (notion) {
        if (!["application/zip", "application/octet-stream", "multipart/form-data"].includes(essence))
          return c.json({ error: "expected ZIP bytes or a multipart file" }, 415);
        // A form can be posted by a browser without a CORS preflight.
        const site = c.req.header("sec-fetch-site");
        if (essence === "multipart/form-data" && site && !["same-origin", "none"].includes(site))
          return c.json({ error: "cross-origin write refused" }, 403);
      } else if (essence !== "application/json" && !binary) return c.json({ error: "expected application/json" }, 415);
      const origin = c.req.header("origin")?.trim();
      if (origin?.toLowerCase() === "null") return c.json({ error: "cross-origin write refused" }, 403);
      const native = !!origin && isNativeAppOrigin(origin);
      if (origin && !(native && nativeAppRoute(c.req.method, c.req.path)) && !desktopTerminalOrigin(c.req.path, origin) && !desktopClusterGraphOrigin(c.req.path, origin, opts.token)) {
        const host = c.req.header("host");
        try {
          const o = new URL(origin);
          if (native && o.host !== host) return c.json({ error: "cross-origin request refused" }, 403);
          if (o.host !== host && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(o.host)) return c.json({ error: "cross-origin request refused" }, 403);
        } catch {
          return c.json({ error: "bad origin" }, 403);
        }
      }
    }
    await next();
  });

  // Usage counts by feature, from the routes the app calls (only when the person turned them on; never the content).
  app.use("/api/*", async (c, next) => {
    await next();
    if (c.res.status >= 300) return;
    const name = usageEventFor(c.req.method, c.req.path);
    const streamEv = streamEventFor(c.req.method, c.req.path);
    if (!name && !streamEv) return;
    const t = telemetryFor(etude);
    if (!t.active || !t.prefs().usageStats) return;
    if (name) {
      t.count(name);
      if (c.req.path === "/api/study/submit") {
        const j = await c.res.clone().json().catch(() => null);
        if (j?.grade?.grader?.kind === "ai") t.count("ai.grade");
      }
    }
    if (streamEv) {
      let deckSource: "market" | undefined;
      let deckId: string | undefined;
      if (streamEv === "market.install") {
        const j = await c.res.clone().json().catch(() => null);
        if (typeof j?.id === "string") {
          deckSource = "market";
          deckId = j.id;
        }
      }
      t.record({ event: streamEv, deckSource, deckId });
    }
  });

  // Mount route modules. Order matters: folderRoutes precedes collectionRoutes (fs:* note ids),
  // and frameRoutes runs last so the SPA `*` fallback never shadows API or asset routes.
  terminalRoutes(app, etude, opts);
  syncRoutes(app, etude);
  shareRoutes(app, etude);
  accountRoutes(app, etude);
  folderRoutes(app, etude, body);
  collectionRoutes(app, etude);
  notificationRoutes(app, etude);
  calendarRoutes(app, etude);
  studyRoutes(app, etude);
  settingsRoutes(app, etude, opts);
  agentRoutes(app, etude, opts);
  marketRoutes(app, etude, opts);
  frameRoutes(app, { etude, opts, appCsp: APP_CSP, embedAppCsp: EMBED_APP_CSP });

  return app;
}
