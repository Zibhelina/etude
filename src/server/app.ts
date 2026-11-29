// HTTP API, card frames, the card runtime and the web app.
import { syncRoutes } from "./sync.ts";
import { shareRoutes } from "./share.ts";
import { accountRoutes } from "./account.ts";
import { pingFreeInstall } from "../core/account.ts";
import { syncFor } from "../core/sync/client.ts";
import { Hono, type Context } from "hono";
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { viewCommandsAfter, viewDir, viewQueueStamp, writeViewState, type ViewPane, type ViewShell } from "../core/view-remote.ts";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { DEFAULT_SETTINGS, Etude, EtudeError, type StudyScope } from "../core/engine.ts";
import { HARNESS_PRESETS, type HarnessPresetId } from "../core/agent-profiles.ts";
import { isFsId } from "../core/folders.ts";
import { folderRoutes } from "./folders.ts";
import { ScriptError } from "../core/sandbox.ts";
import { chatProviderKeyEnv } from "../core/ai.ts";
import { chatGptNativeHost, readChatGptHostId } from "../core/chatgpt.ts";
import { DEFAULT_PRESET, type Rating } from "../core/model.ts";
import { MAX_MEDIA_BYTES, mediaType } from "../core/media.ts";
import { cardFrame, courseFrame, deckHomeFrame, pluginControllerFrame, pluginViewFrame } from "./frame.ts";
import { bundledPlugin, bundledPlugins, describePermission, pluginsFor, type PluginPackage } from "../core/plugins.ts";
import { coursesFor, packageFromHtml, type CoursePackage } from "../core/courses.ts";
import { runFrameHtml } from "../core/run-frame.ts";
import { pyodideFile } from "./pyodide.ts";
import { ASSET_NAME, assetMime } from "../core/assets.ts";
import { agentFor, AgentError, AGENT_MAX_ATTACHMENT_BYTES, cleanView, type AgentEvent } from "../core/agent.ts";
import { streamSSE } from "hono/streaming";
import { applyUpdate, updateStatus, UpdateError } from "../core/update.ts";
import { isEventName, telemetryAllowed, telemetryFor, usageEventFor } from "../core/telemetry.ts";
import { activityFor } from "../core/activity.ts";
import { buildSubmission, fetchPaidMedia, fetchComingSoon, fetchComingSoonAsset, fetchMarketMedia, fetchCover, fetchEntry, fetchIndex, ghStatus, installEntry, installState, installedEntries, manualPublishUrl, marketSettings, publishFile, summarize, entryPath, entryJson, forgetInstall, type MarketKind } from "../core/market.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);
const VERSION: string = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;

const MIME: Record<string, string> = {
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

/** Third-party files the card runtime imports, served from node_modules so nothing is vendored. */
function vendorPath(name: string): string | null {
  const katexDist = dirname(require.resolve("katex/package.json")) + "/dist";
  if (name === "marked.js") return join(dirname(require.resolve("marked/package.json")), "lib", "marked.esm.js");
  if (name === "katex.js") return join(katexDist, "katex.mjs");
  if (name === "katex.css") return join(katexDist, "katex.min.css");
  if (name.startsWith("fonts/") && /^fonts\/[\w.-]+$/.test(name)) return join(katexDist, name);
  return null;
}

/**
 * Card documents run a type's own code. `sandbox allow-scripts` gives them an opaque origin even
 * when opened as a top-level page (a link to /frame/<type>), so that code can never act as the app.
 */
const FRAME_HEADERS = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache", "Access-Control-Allow-Origin": "*", "Content-Security-Policy": "sandbox allow-scripts" };

/**
 * The app page's own policy. Only the app's bundled scripts run here; card code runs in sandboxed
 * frames loaded by URL (/frame/<type>, /frame-doc/<id>), which carry their own policy. Embeds stay
 * framable by other apps, so there is no frame-ancestors.
 */
export const APP_CSP = [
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
].join("; ");

function withAppCsp(res: Response, path: string): Response {
  if (path.endsWith(".html")) res.headers.set("Content-Security-Policy", APP_CSP);
  return res;
}

function sendFile(c: Context, path: string, opts: { cors?: boolean; cache?: string; mime?: string; headers?: Record<string, string> } = {}) {
  if (!existsSync(path) || !statSync(path).isFile()) return c.text("not found", 404);
  const headers: Record<string, string> = { "Content-Type": opts.mime ?? MIME[extname(path)] ?? "application/octet-stream", "Cache-Control": opts.cache ?? "no-cache", ...(opts.headers ?? {}) };
  // Card frames have an opaque origin, so everything they load is a cross-origin request.
  if (opts.cors) headers["Access-Control-Allow-Origin"] = "*";
  return c.body(readFileSync(path), 200, headers);
}

/** The app's public root. Behind a TLS proxy (Tailscale serve) the request arrives as http, so trust X-Forwarded-Proto/Host or card frames load their runtime over http and get blocked as mixed content. */
function publicBase(c: Context): string {
  const u = new URL("/", c.req.url);
  const proto = c.req.header("x-forwarded-proto")?.split(",")[0].trim();
  const host = c.req.header("x-forwarded-host")?.split(",")[0].trim();
  if (proto === "https" || proto === "http") u.protocol = proto + ":";
  if (host) u.host = host;
  return u.toString();
}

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

/** Largest .apkg upload accepted. */
const MAX_ANKI_UPLOAD = 2 * 1024 ** 3;

/** The request body as bytes, refusing it as soon as it passes `max` (Content-Length is checked first). */
async function readBody(c: Context, max: number, message: string): Promise<Buffer> {
  const declared = Number(c.req.header("content-length") ?? NaN);
  if (declared > max) throw new EtudeError(message, 413);
  const reader = c.req.raw.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > max) {
        await reader.cancel();
        throw new EtudeError(message, 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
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

  // Mutating requests must be JSON from this app: blocks other websites from driving a local server.
  app.use("/api/*", async (c, next) => {
    if (opts.token) {
      const auth = c.req.header("authorization") ?? "";
      const q = c.req.query("token");
      if (auth !== `Bearer ${opts.token}` && q !== opts.token) return c.json({ error: "unauthorized" }, 401);
    }
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      const ct = c.req.header("content-type") ?? "";
      // Package and media uploads send bytes; other mutations must be JSON.
      const binary = c.req.method === "POST" && (["/api/anki/import", "/api/media"].includes(c.req.path) || /^\/api\/agent\/conversations\/[\w-]+\/attachments$/.test(c.req.path)) && ct.includes("application/octet-stream");
      if (!ct.includes("application/json") && !binary) return c.json({ error: "expected application/json" }, 415);
      const origin = c.req.header("origin");
      if (origin && origin !== "null") {
        const host = c.req.header("host");
        try {
          const o = new URL(origin);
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
    const t = telemetryFor(etude);
    if (c.res.status >= 300 || !t.active || !t.prefs().usageStats) return;
    const name = usageEventFor(c.req.method, c.req.path);
    if (!name) return;
    t.count(name);
    if (c.req.path === "/api/study/submit") {
      const j = await c.res.clone().json().catch(() => null);
      if (j?.grade?.grader?.kind === "ai") t.count("ai.grade");
    }
  });

  const body = async <T = any>(c: Context): Promise<T> => {
    try {
      return (await c.req.json()) as T;
    } catch {
      throw new EtudeError("request body must be JSON");
    }
  };
  const scopeOf = (c: Context): StudyScope => ({ deck: c.req.query("deck") || undefined, query: c.req.query("q") || undefined, ahead: c.req.query("ahead") === "1" || undefined, placement: c.req.query("placement") || undefined });

  syncRoutes(app, etude);
  shareRoutes(app as any, etude);
  accountRoutes(app as any, etude);

  app.post("/api/media", async (c) => {
    if (!c.req.header("content-type")?.includes("application/octet-stream")) return c.json({ error: "expected application/octet-stream" }, 415);
    const name = c.req.query("name") ?? "";
    if (!mediaType(name)) throw new EtudeError("unsupported media type; choose an image, audio, video or PDF file");
    const reader = c.req.raw.body?.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    if (reader) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > MAX_MEDIA_BYTES) {
            await reader.cancel();
            throw new EtudeError("media files must be 100 MiB or smaller", 413);
          }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
    }
    return c.json(etude.storeMedia(name, Buffer.concat(chunks)));
  });
  app.post("/api/media/import", async (c) => c.json(etude.importMedia((await body(c)).path)));

  // ------------------------------------------------------------- clean up
  app.get("/api/cleanup", (c) => {
    const media = etude.unusedMedia();
    return c.json({ leftover: etude.leftoverReport(), media: { count: media.length, bytes: media.reduce((n, f) => n + f.bytes, 0), files: media.slice(0, 200) } });
  });
  app.post("/api/cleanup/cards", async (c) => {
    const b = await body(c);
    return c.json(etude.deleteLeftoverCards({ type: b.type || undefined, face: b.face || undefined }));
  });
  app.post("/api/cleanup/media", (c) => c.json(etude.deleteUnusedMedia()));
  app.post("/api/occlusion", async (c) => {
    const b = await body(c);
    return c.json(etude.addOcclusion(b, { dryRun: !!b.dryRun || c.req.query("dryRun") === "1" }));
  });

  // ------------------------------------------------------------- decks
  // Notes (beta): pages with a document body.
  // The Notebook's panes, for `etude view` (the CLI, `etude mcp`): the page says what it shows, and waits here
  // for commands to open, close or focus a note. No `after`: just the newest number, to start from.
  // Of all the windows showing this collection (several on one computer, or on several computers through one
  // engine), the one used last carries out the commands; it says so here and renews it while it's open.
  let viewOwner: { who: string; at: number } | null = null;
  const owner = () => (viewOwner && Date.now() - viewOwner.at < 60_000 ? viewOwner.who : null);
  app.put("/api/view/owner", async (c) => {
    const b = await body(c);
    const who = typeof b.who === "string" ? b.who.slice(0, 40) : "";
    if (!who) return c.json({ error: "who is a window id" }, 400);
    viewOwner = { who, at: Date.now() };
    return c.json({ owner: who });
  });
  app.get("/api/view/commands", async (c) => {
    const dir = viewDir(etude.home, etude.path);
    const raw = c.req.query("after");
    if (raw === undefined) return c.json({ seq: viewCommandsAfter(dir, Infinity).seq, commands: [], owner: owner() });
    const after = Number(raw) || 0;
    const until = Date.now() + 20_000;
    let stamp = -1;
    while (true) {
      const now = viewQueueStamp(dir);
      if (now !== stamp) {
        stamp = now;
        const r = viewCommandsAfter(dir, after);
        if (r.commands.length || Date.now() >= until) return c.json({ ...r, owner: owner() }, 200, { "Cache-Control": "no-store" });
      }
      if (Date.now() >= until || c.req.raw.signal?.aborted) return c.json({ seq: after, commands: [], owner: owner() }, 200, { "Cache-Control": "no-store" });
      await new Promise((r) => setTimeout(r, 200));
    }
  });
  app.put("/api/view/state", async (c) => {
    const b = (await c.req.json()) as { route?: unknown; panes?: unknown; applied?: unknown; shell?: unknown; failed?: unknown };
    if (!Array.isArray(b.panes)) return c.json({ error: "panes is a list" }, 400);
    const f = b.failed as { seq?: unknown; error?: unknown } | undefined;
    writeViewState(viewDir(etude.home, etude.path), {
      route: String(b.route ?? ""),
      panes: b.panes as ViewPane[],
      applied: typeof b.applied === "number" ? b.applied : undefined,
      shell: b.shell && typeof b.shell === "object" ? (b.shell as ViewShell) : undefined,
      failed: f && typeof f.seq === "number" ? { seq: f.seq, error: String(f.error ?? "") } : undefined,
    });
    return c.json({ ok: true });
  });

  folderRoutes(app, etude, body);
  app.get("/api/notes", (c) => c.json(etude.notes.list({ archived: c.req.query("archived") === "1" })));
  app.get("/api/notes/graph", (c) => c.json(etude.notes.graph()));
  app.get("/api/notes/tree-stamp", (c) => c.json({ stamp: etude.notes.treeStamp() }, 200, { "Cache-Control": "no-store" }));
  // Pins, Jump back in and search take in the files of folders open on this computer, beside the collection's notes.
  app.get("/api/notes/pinned", (c) => c.json([...etude.notes.pinnedList(), ...etude.folders.marked("pinned")].sort((a, b) => String(a.pinned).localeCompare(String(b.pinned)))));
  app.get("/api/notes/recent", (c) => {
    const limit = Number(c.req.query("limit") ?? 10) || 10;
    return c.json([...etude.notes.recent(limit), ...etude.folders.marked("opened", limit)].sort((a, b) => String(b.opened).localeCompare(String(a.opened))).slice(0, Math.max(1, Math.min(200, limit))));
  });
  app.get("/api/notes/previews", (c) => {
    const ids = String(c.req.query("ids") ?? "").split(",").filter(Boolean);
    return c.json([...etude.notes.previews(ids.filter((i) => !isFsId(i))), ...etude.folders.previews(ids.filter(isFsId))]);
  });
  app.get("/api/notes/search", async (c) => {
    const q = c.req.query("q") ?? "";
    const limit = Number(c.req.query("limit") ?? 20) || 20;
    const own = etude.notes.search(q, limit);
    return c.json([...own, ...(await etude.folders.search(q, Math.max(5, limit - Math.min(own.length, Math.floor(limit / 2)))))].slice(0, Math.max(limit, own.length)));
  });
  app.post("/api/notes", async (c) => {
    const b = await body(c);
    // Made inside a folder on this computer: a file or folder on disk.
    if (isFsId(b.parentId)) return c.json(etude.folders.create(b.parentId, { title: b.title, kind: b.kind, content: b.content, doc: b.doc, scene: b.scene, board: b.board, template: b.template, icon: b.icon, look: b.look, unique: !b.title || b.unique === true || b.title === "New folder" }));
    return c.json(etude.notes.create({ title: b.title, parentId: b.parentId ?? null, doc: b.doc, icon: b.icon, look: b.look, after: b.after ?? null, kind: b.kind, scene: b.scene, file: b.file, content: b.content, board: b.board, template: b.template }));
  });
  // A .excalidraw file as a canvas (its inline pictures go into the media).
  app.post("/api/notes/import-excalidraw", async (c) => {
    const b = await body(c);
    const { sceneFromExcalidraw } = await import("../core/notes.ts");
    if (typeof b.data !== "string" || b.data.length > 60 * 1024 * 1024) throw new EtudeError("give the drawing as data (the .excalidraw file's text, 60 MB at most)", b.data ? 413 : 400);
    let raw: unknown;
    try {
      raw = JSON.parse(b.data);
    } catch {
      throw new EtudeError("that file isn't an Excalidraw drawing (not JSON)");
    }
    const scene = sceneFromExcalidraw(raw, (name, data) => etude.storeMedia(name, data));
    const title = String(b.title ?? "").replace(/\.excalidraw(\.json)?$/i, "") || "Canvas";
    return c.json(etude.notes.create({ title, parentId: b.parentId ?? null, kind: "canvas", scene }));
  });
  app.post("/api/notes/import", async (c) => {
    const b = await body(c);
    const files = Array.isArray(b.files) ? b.files.map((f: any) => ({ path: String(f?.path ?? ""), text: String(f?.text ?? "") })) : [];
    if (files.reduce((n: number, f: { text: string }) => n + f.text.length, 0) > 50 * 1024 * 1024) throw new EtudeError("that's too much markdown at once (50 MB at most)", 413);
    const media = b.media && typeof b.media === "object" ? Object.fromEntries(Object.entries(b.media).filter(([, v]) => typeof v === "string" && /^\/media\/files\/[0-9a-f]{64}\.[a-z0-9]+$/.test(v as string))) as Record<string, string> : {};
    const pdfs = Array.isArray(b.pdfs) ? b.pdfs.filter((f: any) => typeof f?.path === "string" && typeof f?.file === "string").map((f: any) => ({ path: String(f.path), file: String(f.file) })) : [];
    return c.json(etude.notes.importMarkdown(files, { parentId: b.parentId ?? null, media, pdfs }));
  });
  // The Notes tutorial: { ifNew: true } when Notes opens (added once per collection), {} from the menu (a fresh copy).
  app.post("/api/notes/tutorial", async (c) => {
    const b = await c.req.json().catch(() => ({}));
    const { addNotesTutorial } = await import("../core/notes-tutorial.ts");
    return c.json(await addNotesTutorial(etude, { ifNew: b?.ifNew === true }));
  });
  app.get("/api/notes/:id", (c) => c.json(etude.notes.get(c.req.param("id"))));
  // When the page last changed, so an open editor can notice a save made somewhere else without reading the whole page.
  app.get("/api/notes/:id/stamp", (c) => c.json({ updated: etude.notes.get(c.req.param("id")).updated }));
  app.get("/api/notes/:id/backlinks", (c) => c.json(etude.notes.backlinks(c.req.param("id"))));
  app.get("/api/notes/:id/export", async (c) => {
    const { docToHtml, docToMarkdown } = await import("../core/notes-md.ts");
    const n = etude.notes.get(c.req.param("id"));
    const html = c.req.query("format") === "html";
    const name = (n.title.trim() || "Untitled").replace(/[\\/:*?"<>|]+/g, " ").trim();
    if (n.kind === "pdf") {
      const data = n.file ? etude.readMediaFile(n.file) : null;
      if (!data) throw new EtudeError("this PDF's file is missing from the media", 404);
      return new Response(new Uint8Array(data), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name.replace(/\.pdf$/i, ""))}.pdf` } });
    }
    // A web file downloads as the HTML page it is.
    if (n.kind === "web") {
      return new Response(n.content ?? "", { headers: { "content-type": "text/html; charset=utf-8", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name.replace(/\.html?$/i, ""))}.html` } });
    }
    // A file downloads as itself, under its own name (it already has its extension).
    if (n.kind === "file") {
      const file = (n.title.trim() || "untitled.txt").replace(/[\\/:*?"<>|]+/g, " ").trim();
      return new Response(n.content ?? "", { headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file)}` } });
    }
    // A board downloads as Markdown that Obsidian's Kanban plugin opens.
    if (n.kind === "kanban") {
      const { boardToMarkdown } = await import("../core/kanban.ts");
      return new Response(boardToMarkdown(n.board!, (d) => docToMarkdown(d)), { headers: { "content-type": "text/markdown; charset=utf-8", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}.md` } });
    }
    if (n.kind === "canvas") {
      const { sceneToExcalidraw } = await import("../core/notes.ts");
      return new Response(JSON.stringify(sceneToExcalidraw(n.scene!, (m) => etude.readMediaFile(m)), null, 2), {
        headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}.excalidraw` },
      });
    }
    return new Response(html ? docToHtml(n.doc, n.title) : docToMarkdown(n.doc, n.title), {
      headers: { "content-type": html ? "text/html; charset=utf-8" : "text/markdown; charset=utf-8", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}.${html ? "html" : "md"}` },
    });
  });
  app.patch("/api/notes/:id", async (c) => {
    const b = await body(c);
    return c.json(etude.notes.update(c.req.param("id"), { title: b.title, doc: b.doc, icon: b.icon, look: b.look, kind: b.kind, scene: b.scene, content: b.content, board: b.board, base: b.base }));
  });
  app.post("/api/notes/:id/portal", async (c) => {
    const b = await body(c);
    return c.json(etude.notes.portal(c.req.param("id"), String(b.note ?? ""), { at: b.at, height: b.height }));
  });
  app.post("/api/notes/:id/pin", async (c) => {
    const b = await c.req.json().catch(() => ({}));
    return c.json(b.pinned === false ? etude.notes.unpin(c.req.param("id")) : etude.notes.pin(c.req.param("id")));
  });
  // The app tells the server when it opens a note (not on every read), for the start page's Jump back in.
  app.post("/api/notes/:id/opened", (c) => c.json(etude.notes.markOpened(c.req.param("id"))));
  app.post("/api/notes/:id/move", async (c) => {
    const b = await body(c);
    const index = b.index === undefined || b.index === null ? undefined : Number(b.index);
    return c.json(etude.notes.move(c.req.param("id"), b.parentId ?? null, index));
  });
  app.post("/api/notes/:id/archive", async (c) => {
    const b = await body(c);
    if (typeof b.archived !== "boolean") throw new EtudeError("archived must be a boolean");
    return c.json(etude.notes.setArchived(c.req.param("id"), b.archived));
  });
  app.delete("/api/notes/:id", (c) => c.json(etude.notes.delete(c.req.param("id"))));
  app.get("/api/decks", (c) => c.json(etude.deckTree({ archived: c.req.query("archived") === "1" })));
  app.get("/api/decks/archive", (c) => c.json(etude.archiveSummary()));
  app.post("/api/decks", async (c) => {
    const b = await body(c);
    etude.ensureDeck(String(b.name ?? ""));
    return c.json(etude.deck(String(b.name)));
  });
  app.post("/api/decks/order", async (c) => {
    const b = await body(c);
    return c.json({ order: etude.reorderDecks(String(b.parent ?? ""), Array.isArray(b.order) ? b.order.map(String) : []) });
  });
  app.post("/api/decks/move", async (c) => {
    const b = await body(c);
    const index = b.index === undefined || b.index === null ? undefined : Number(b.index);
    return c.json(etude.moveDeck(String(b.name ?? ""), String(b.parent ?? ""), index));
  });
  app.get("/api/deck", (c) => {
    const name = c.req.query("name") ?? "";
    return c.json({ ...etude.deck(name), typeSchedulers: etude.typeSchedulers(name) });
  });
  app.get("/api/deck/usage", (c) => c.json(etude.deckUsage(c.req.query("name") ?? "")));
  app.post("/api/deck/archive", async (c) => {
    const b = await body(c);
    if (typeof b.archived !== "boolean") throw new EtudeError("archived must be a boolean");
    return c.json(etude.setDeckArchived(c.req.query("name") ?? "", b.archived, { subdecks: b.subdecks === true }));
  });
  app.get("/api/deck/faces", (c) => c.json(etude.deckFaces(c.req.query("name") ?? "")));
  app.patch("/api/deck", async (c) => c.json(etude.updateDeck(c.req.query("name") ?? "", await body(c))));
  app.delete("/api/deck", async (c) => {
    const b = await body(c);
    etude.deleteDeck(c.req.query("name") ?? "", { items: b.items === true });
    return c.json({ ok: true });
  });

  // ----------------------------------------------------------- presets
  app.get("/api/presets", (c) => c.json(etude.listPresets()));
  app.put("/api/presets/:id", async (c) => c.json(etude.savePreset({ ...(await body(c)), id: c.req.param("id") })));
  app.delete("/api/presets/:id", (c) => {
    etude.deletePreset(c.req.param("id"));
    return c.json({ ok: true });
  });

  // ------------------------------------------------------------- types
  app.get("/api/types", (c) => c.json(etude.listTypes()));
  // The definition without asset bytes; `assetFiles` lists them (name, size, hash).
  app.get("/api/types/:id", (c) => c.json({ ...etude.type(c.req.param("id")), assetFiles: etude.typeAssets(c.req.param("id")) }));
  app.put("/api/types/:id", async (c) => {
    const r = etude.saveTypeReport({ ...(await body(c)), id: c.req.param("id") });
    return c.json({ ...r.type, leftover: r.leftover });
  });
  // What a type's cards saved for themselves (etude.setPref): read when a card opens, written by the card frame.
  app.get("/api/types/:id/prefs", (c) => c.json(etude.typePrefs(c.req.param("id"))));
  app.put("/api/types/:id/prefs", async (c) => {
    const b = await body(c);
    return c.json(etude.setTypePref(c.req.param("id"), b.key, b.value ?? null));
  });
  app.delete("/api/types/:id/prefs", (c) => c.json(etude.resetTypePrefs(c.req.param("id"))));
  app.get("/api/types/:id/leftover", (c) => c.json(etude.leftoverReport({ type: c.req.param("id") })));
  app.get("/api/types/:id/usage", (c) => c.json(etude.typeUsage(c.req.param("id"))));
  app.get("/api/types/:id/decks", (c) => c.json(etude.typeDecks(c.req.param("id"))));
  app.delete("/api/types/:id", async (c) => {
    const r = etude.deleteType(c.req.param("id"), { items: !!(await body(c)).items });
    return c.json({ ok: true, ...r });
  });
  app.post("/api/types/:id/reset", (c) => {
    etude.resetType(c.req.param("id"));
    return c.json(etude.type(c.req.param("id")));
  });
  app.get("/api/type-folders", (c) => c.json(etude.listTypeFolders()));
  app.post("/api/type-folders", async (c) => c.json({ path: etude.createTypeFolder((await body(c)).path ?? "") }));
  app.post("/api/type-folders/rename", async (c) => {
    const b = await body(c);
    return c.json(etude.renameTypeFolder(b.from ?? "", b.to ?? ""));
  });
  app.post("/api/type-folders/delete", async (c) => c.json(etude.deleteTypeFolder((await body(c)).path ?? "")));
  app.post("/api/types/:id/move", async (c) => c.json({ id: c.req.param("id"), folder: etude.moveType(c.req.param("id"), (await body(c)).folder ?? "") }));
  app.post("/api/types-preview", async (c) => {
    const b = await body(c);
    return c.json(await etude.previewType(b.def, b.fields ?? {}, { seed: b.seed, face: b.face, answer: b.answer }));
  });

  // ------------------------------------------------------------- items
  app.get("/api/items", (c) =>
    c.json(etude.search(c.req.query("q") ?? "", { limit: Math.min(Number(c.req.query("limit") ?? 100), 1000), offset: Number(c.req.query("offset") ?? 0), order: c.req.query("order"), reverse: c.req.query("reverse") === "1" })),
  );
  app.get("/api/items/:id", (c) => c.json(etude.item(c.req.param("id"))));
  app.put("/api/items/:id", async (c) => {
    const b = await body(c);
    const result = etude.upsertItem({ ...b, id: c.req.param("id") });
    return c.json({ result, item: etude.item(c.req.param("id")) });
  });
  app.post("/api/items/:id/preview", async (c) => {
    const b = await body(c);
    return c.json(etude.prepare(c.req.param("id"), b.face ?? "main", Number(b.seed ?? 1)));
  });
  app.post("/api/items/:id/ai-edit", async (c) => {
    const b = await body(c);
    return c.json(await etude.suggestItemEdit(c.req.param("id"), b.instruction, { fields: b.fields }));
  });
  app.post("/api/items-bulk", async (c) => {
    const b = await body(c);
    const ids: string[] = b.ids ?? [];
    switch (b.action) {
      case "archive": etude.setArchived(ids, true); break;
      case "unarchive": etude.setArchived(ids, false); break;
      case "move": etude.moveItems(ids, String(b.deck)); break;
      case "tag": etude.tagItems(ids, b.add ?? [], b.remove ?? []); break;
      case "delete": etude.deleteItems(ids); break;
      default: throw new EtudeError(`unknown action ${b.action}`);
    }
    return c.json({ ok: true, count: ids.length });
  });
  app.post("/api/cards-bulk", async (c) => {
    const b = await body(c);
    let ids: number[] = (b.cardIds ?? []).map(Number);
    switch (b.action) {
      case "suspend": ids = etude.setSuspended(ids, true); break;
      case "suspend-note": ids = etude.setSuspended(etude.noteCards(ids), true); break;
      case "unsuspend": etude.setSuspended(ids, false); break;
      case "reset": etude.resetCards(ids); break;
      case "bury": ids = etude.setBuried(ids, undefined, { preserveExisting: true }); break;
      case "bury-note": ids = etude.setBuried(etude.noteCards(ids), undefined, { preserveExisting: true }); break;
      case "unbury": etude.setBuried(ids, null); break;
      default: throw new EtudeError(`unknown action ${b.action}`);
    }
    return c.json({ ok: true, count: ids.length, cardIds: ids });
  });

  // ------------------------------------------------------------- study
  app.get("/api/decks/:name/home", (c) => c.json(etude.deckHome(decodeURIComponent(c.req.param("name"))), 200, { "Cache-Control": "no-store" }));
  app.get("/api/study/counts", (c) => c.json(etude.counts(scopeOf(c))));
  app.get("/api/study/next", (c) => c.json(etude.next(scopeOf(c), { exclude: c.req.query("exclude") ? Number(c.req.query("exclude")) : undefined })));
  app.get("/api/study/card/:cardId", (c) => c.json(etude.present(Number(c.req.param("cardId")), c.req.query("seed") ? Number(c.req.query("seed")) : undefined)));
  app.post("/api/study/submit", async (c) => {
    const b = await body(c);
    return c.json(await etude.submit(Number(b.cardId), Number(b.seed), b.answer ?? null, { practice: !!b.practice, asOf: typeof b.asOf === "string" ? b.asOf : undefined, placement: typeof b.placement === "string" ? b.placement : !!b.placement }));
  });
  app.post("/api/study/record", async (c) => {
    const b = await body(c);
    const cardId = Number(b.cardId);
    const seed = Number(b.seed);
    if (!Number.isInteger(cardId) || cardId <= 0) throw new EtudeError("cardId must be a positive integer");
    if (!Number.isInteger(seed)) throw new EtudeError("seed must be an integer");
    const durationMs = typeof b.durationMs === "number" && Number.isFinite(b.durationMs) ? Math.max(0, Math.round(b.durationMs)) : undefined;
    return c.json(await etude.recordRun(cardId, seed, b.answer ?? null, { durationMs, practice: !!b.practice, asOf: typeof b.asOf === "string" ? b.asOf : undefined }));
  });
  app.post("/api/study/feedback", async (c) => c.json(await etude.feedback(Number((await body(c)).attemptId))));
  app.post("/api/study/rate", async (c) => {
    const b = await body(c);
    return c.json(etude.rate(Number(b.cardId), Number(b.rating ?? 0) as Rating | 0, { attemptId: b.attemptId ? Number(b.attemptId) : undefined, durationMs: b.durationMs, practice: !!b.practice }));
  });
  app.get("/api/schedulers", (c) => c.json(etude.listSchedulers()));
  app.get("/api/schedulers/:id", (c) => c.json(etude.scheduler(c.req.param("id"))));
  app.put("/api/schedulers/:id", async (c) => c.json(etude.saveScheduler({ ...(await body(c)), id: c.req.param("id") })));
  app.delete("/api/schedulers/:id", (c) => {
    etude.deleteScheduler(c.req.param("id"));
    return c.json({ deleted: c.req.param("id") });
  });
  app.post("/api/schedulers/:id/reset", (c) => {
    etude.resetScheduler(c.req.param("id"));
    return c.json({ reset: c.req.param("id") });
  });
  app.post("/api/study/undo", (c) => c.json(etude.undo()));
  app.get("/api/watch/list", (c) => c.json({ cards: etude.watchList(scopeOf(c)) }));
  app.get("/api/watch/card/:cardId", (c) => c.json(etude.watchCard(Number(c.req.param("cardId")), c.req.query("seed") ? Number(c.req.query("seed")) : undefined)));
  app.post("/api/watch/grade", async (c) => {
    const b = await body(c);
    return c.json(await etude.watchGrade(Number(b.cardId), Number(b.seed), b.answer, { ai: !!b.ai }));
  });
  app.post("/api/reschedule", async (c) => c.json(etude.reschedule(await body(c))));
  app.post("/api/optimize", async (c) => {
    const b = await body(c);
    const target = b.preset ? { preset: String(b.preset) } : { deck: String(b.deck ?? "") };
    return c.json(await etude.optimizeWeights(target, { apply: !!b.apply, reschedule: !!b.reschedule }));
  });

  // ------------------------------------------------- stats, tags, packs
  app.get("/api/stats", (c) => c.json(etude.stats(scopeOf(c), Number(c.req.query("days") ?? 30) || 30)));
  app.get("/api/stats/skills", (c) => c.json(etude.learnerSummary(c.req.query("deck") ?? "")));
  app.get("/api/stats/concepts", (c) => c.json(etude.conceptMap(c.req.query("deck") ?? "")));
  app.get("/api/agenda", (c) => c.json(etude.agenda({ past: c.req.query("past") === "1" })));
  app.get("/api/tags", (c) => c.json(etude.listTags()));
  app.put("/api/tags", async (c) => {
    const b = await body(c);
    etude.setTagMeta(String(b.tag), b);
    return c.json({ ok: true });
  });
  app.post("/api/tags/rename", async (c) => {
    const b = await body(c);
    etude.renameTag(String(b.from), String(b.to));
    return c.json({ ok: true });
  });
  app.post("/api/import", async (c) => c.json(etude.importPack(await body(c), { dryRun: c.req.query("dryRun") === "1" })));
  // The package arrives as the raw body; flags are query parameters.
  app.post("/api/anki/import", async (c) => {
    const data = await readBody(c, MAX_ANKI_UPLOAD, "Anki packages must be 2 GiB or smaller");
    if (!data.length) throw new EtudeError("the Anki package is empty");
    return c.json(
      etude.importAnki(data, {
        dryRun: ["1", "true"].includes(c.req.query("dryRun") ?? ""),
        scheduling: !["0", "false"].includes(c.req.query("scheduling") ?? ""),
        deckPrefix: c.req.query("deckPrefix") || undefined,
      }),
    );
  });
  app.get("/api/export", (c) => c.json(etude.exportPack({ ...scopeOf(c), name: c.req.query("name") || undefined })));
  app.get("/api/settings", (c) => {
    const s = etude.settings();
    // OpenRouter's key is also asked for by Settings → AI → Providers (agents' models), used for grading or not.
    const keys = [...new Set([s.ai.decision?.apiKeyEnv, chatProviderKeyEnv(s.ai.feedback), chatProviderKeyEnv(s.ai.vision), "OPENROUTER_API_KEY"].filter(Boolean) as string[])];
    return c.json({
      ...s,
      keyStatus: Object.fromEntries(keys.map((k) => [k, !!process.env[k]])),
      dbPath: etude.path,
      mediaDir: etude.mediaDir,
      version: VERSION,
      defaults: DEFAULT_SETTINGS,
    });
  });
  app.get("/api/defaults", (c) => c.json(DEFAULT_PRESET));
  app.post("/api/ai/test", async (c) => c.json(await etude.testAi()));
  // Your OK for each AI provider, for grading and Ask: in the iPhone app nothing goes to one you haven't agreed to.
  const askProviders = () => [agentFor(etude).askProvider()];
  // `ready` per provider (a key set, ChatGPT signed in) lets the iPhone app ask at launch only where AI is set up.
  app.get("/api/ai/consent", (c) => c.json(etude.aiConsentStatus(askProviders())));
  app.post("/api/ai/consent", async (c) => (etude.agreeToAi((await body(c)).provider), c.json(etude.aiConsentStatus(askProviders()))));
  app.post("/api/ai/consent/withdraw", async (c) => (etude.withdrawAiConsent((await body(c)).provider), c.json(etude.aiConsentStatus(askProviders()))));
  app.patch("/api/settings", async (c) => {
    const next = etude.updateSettings(await body(c));
    // A Privacy toggle turned off drops what was waiting to be sent, at once.
    telemetryFor(etude).applyPrefs();
    return c.json(next);
  });
  // Anonymous error reports and usage counts from the app's window (Settings → Privacy; src/core/telemetry.ts).
  app.get("/api/telemetry", (c) => {
    const t = telemetryFor(etude);
    return c.json({ active: t.active, allowed: telemetryAllowed(), forced: /^(1|on|true|yes)$/i.test(process.env.ETUDE_TELEMETRY ?? ""), prefs: t.prefs(), pending: t.pending() });
  });
  app.post("/api/telemetry/report", async (c) => {
    const b = await body<{ kind?: unknown; message?: unknown; stack?: unknown }>(c);
    const kind = typeof b.kind === "string" ? b.kind : "window.error";
    return c.json({ queued: telemetryFor(etude).report({ kind, message: String(b.message ?? "").slice(0, 2000), stack: String(b.stack ?? "").slice(0, 16_000) }) });
  });
  app.post("/api/telemetry/event", async (c) => {
    const b = await body<{ name?: unknown }>(c);
    if (!isEventName(b.name)) throw new EtudeError(`unknown event "${String(b.name)}"`);
    return c.json({ counted: telemetryFor(etude).count(b.name) });
  });
  app.post("/api/telemetry/flush", async (c) => c.json(await telemetryFor(etude).flush()));
  // Your own activity, for Stats (Settings → Privacy → Activity; src/core/activity.ts): off unless turned on, kept in
  // this collection on this device, never synced or sent. Recording is refused while it's off.
  const chatTitle = () => {
    let map: Map<string, string> | null = null;
    return (id: string) => {
      map ??= new Map(agentFor(etude).listConversations().map((x) => [x.id, x.title ?? ""]));
      return map.has(id) ? map.get(id)! : null;
    };
  };
  app.get("/api/activity", (c) => c.json(activityFor(etude).status(), 200, { "Cache-Control": "no-store" }));
  app.patch("/api/activity", async (c) => c.json(activityFor(etude).setPrefs(await body(c))));
  app.post("/api/activity", async (c) => c.json(activityFor(etude).record(await body(c))));
  app.delete("/api/activity", (c) => c.json(activityFor(etude).clear()));
  app.get("/api/activity/summary", (c) => c.json(activityFor(etude).summary(Number(c.req.query("days") ?? 30) || 30, { chatTitle: chatTitle() }), 200, { "Cache-Control": "no-store" }));
  // One API key into $ETUDE_HOME/.env. The answer says whether it is set, never what it is.
  app.post("/api/settings/key", async (c) => {
    const b = await body<{ name?: unknown; value?: unknown }>(c);
    if (b.value != null && typeof b.value !== "string") throw new EtudeError("value must be text");
    return c.json(etude.setApiKey(String(b.name ?? ""), (b.value as string | null | undefined) ?? null));
  });
  app.get("/api/onboarding", (c) => c.json(etude.onboardingStatus()));

  // ------------------------------------------------------- ChatGPT plan
  // The sign-in listener runs here, so its 127.0.0.1 callback only reaches a browser on this machine.
  let login: { url: string; started: number; opened?: boolean; error?: string } | null = null;
  let models: { at: number; rows: { slug: string; displayName: string }[] } | null = null;
  const loginState = () => (login ? (login.error ? { state: "error", error: login.error } : { state: "pending", url: login.url }) : null);
  const requestHost = (c: Context) => (c.req.header("x-forwarded-host") ?? c.req.header("host") ?? "").split(",")[0].trim();
  const localBrowser = (c: Context) => /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?)$/i.test(requestHost(c).replace(/:\d+$/, ""));

  app.post("/api/chatgpt/login", async (c) => {
    const host = requestHost(c);
    // The phone apps run this app in the page's worker with their own listener and browser sheet.
    const nativeApp = !!chatGptNativeHost();
    if (!nativeApp && !localBrowser(c))
      return c.json({
        remote: true,
        host,
        cli: "etude settings chatgpt login",
        message:
          "Sign-in finishes on 127.0.0.1, which this browser can't reach. Run `etude settings chatgpt login` on the machine running Etude; if that machine has no browser, sign in here and run `etude settings chatgpt import <file>` there with the copied ~/.etude/chatgpt.json.",
      });
    if (login && !login.error) return c.json({ pending: true, url: login.url, host, opened: login.opened });
    const session = await etude.chatgptLogin().catch((e) => {
      throw new EtudeError(`couldn't start ChatGPT sign-in: ${(e as Error).message}`, 502);
    });
    const current: { url: string; started: number; opened?: boolean; error?: string } = { url: session.url, started: Date.now(), opened: session.opened };
    login = current;
    session.wait.then(
      () => {
        if (login === current) login = null;
      },
      (e: Error) => {
        if (login === current) current.error = e.message;
      },
    );
    return c.json({ pending: true, url: session.url, host, opened: session.opened });
  });

  app.get("/api/chatgpt/status", async (c) => {
    const status = etude.chatgptStatus();
    if (status.signedIn && status.plan === "enabled" && (!models || Date.now() - models.at > 5 * 60 * 1000)) {
      const rows = await etude.chatgptModels().catch(() => []);
      models = { at: Date.now(), rows };
    }
    return c.json({
      ...status,
      hostId: readChatGptHostId(etude.home),
      models: status.signedIn ? (models?.rows ?? []) : [],
      login: loginState(),
    });
  });

  app.post("/api/chatgpt/logout", async (c) => {
    login = null;
    models = null;
    return c.json({ ...(await etude.chatgptLogout()), ...etude.chatgptStatus() });
  });
  app.get("/api/themes", (c) => c.json({ selected: etude.currentTheme().id, themes: etude.listThemes() }));
  app.put("/api/themes/:id", async (c) => c.json(etude.saveTheme({ ...(await body(c)), id: c.req.param("id") })));
  app.delete("/api/themes/:id", (c) => c.json(etude.deleteTheme(c.req.param("id"))));
  app.put("/api/theme", async (c) => c.json(etude.selectTheme(String((await body(c)).id ?? ""))));

  // ------------------------------------------------------------- agent
  const agent = agentFor(etude);
  app.get("/api/agent/models", async (c) => c.json(await agent.models(c.req.query("force") === "1")));
  app.get("/api/agent/conversations/search", (c) => c.json({ results: agent.searchConversations(c.req.query("q") ?? "") }));
  app.get("/api/agent/conversations", (c) => {
    const conversations = agent.listConversations();
    return c.json({
      conversations,
      running: conversations.filter((x) => agent.runningTurn(x.id)).map((x) => x.id),
      background: conversations.filter((x) => agent.backgroundTasks(x.id).length > 0).map((x) => x.id),
    });
  });
  app.post("/api/agent/conversations", async (c) => {
    const b = await body(c);
    return c.json(agent.createConversation(b.model ?? null, typeof b.profile === "string" ? b.profile : null));
  });
  // Agent profiles (who you talk to). The server is the user's own app; the assistant goes through the CLI guard.
  app.get("/api/agent/profiles", async (c) => c.json(agent.profiles()));
  app.post("/api/agent/profiles", async (c) => {
    const b = await body(c);
    const p = b.duplicate ? etude.duplicateAgentProfile(String(b.duplicate), b.name) : etude.addAgentProfile(b, { makeDefault: !!b.makeDefault });
    return c.json({ ...(agent.profiles()), created: p.id });
  });
  app.patch("/api/agent/profiles/:id", async (c) => {
    etude.editAgentProfile(c.req.param("id"), await body(c));
    return c.json(agent.profiles());
  });
  app.delete("/api/agent/profiles/:id", async (c) => {
    etude.removeAgentProfile(c.req.param("id"));
    return c.json(agent.profiles());
  });
  app.post("/api/agent/profiles/:id/default", async (c) => {
    etude.setDefaultAgentProfile(c.req.param("id"));
    return c.json(agent.profiles());
  });
  // The brain picked on an agent's card; Hermes and other agents get the card's own entry in this device's ai.agents.
  app.put("/api/agent/profiles/:id/brain", async (c) => {
    etude.setAgentBrain(c.req.param("id"), await body(c));
    return c.json(agent.profiles());
  });
  // Harnesses an external profile can switch between in the chat message box (Hermes, Antigravity, Claude Code, Codex, Gemini CLI).
  app.put("/api/agent/profiles/:id/harnesses", async (c) => {
    const b = await body(c);
    if (typeof b.default === "string" && (HARNESS_PRESETS as readonly string[]).includes(b.default)) {
      etude.setDefaultAgentHarness(c.req.param("id"), b.default as HarnessPresetId, { hermesProfile: typeof b.hermesProfile === "string" ? b.hermesProfile : undefined });
    } else if (typeof b.toggle === "string" && (HARNESS_PRESETS as readonly string[]).includes(b.toggle)) {
      etude.toggleAgentHarness(c.req.param("id"), b.toggle as HarnessPresetId, { enabled: !!b.enabled, hermesProfile: typeof b.hermesProfile === "string" ? b.hermesProfile : undefined });
    } else if (Array.isArray(b.harnesses)) {
      etude.setAgentHarnesses(c.req.param("id"), b.harnesses);
    } else {
      throw new EtudeError(`give { toggle: '${HARNESS_PRESETS.join("'|'")}', enabled }, { default: '...' } or { harnesses: [...] }`, 400);
    }
    return c.json(agent.profiles());
  });
  app.get("/api/agent/hermes", (c) => c.json(agent.hermes()));
  app.get("/api/agent/conversations/:id", (c) => {
    const id = c.req.param("id");
    return c.json({ ...agent.conversation(id), running: agent.runningTurn(id), tasks: agent.backgroundTasks(id) });
  });
  app.get("/api/agent/conversations/:id/tasks", (c) => {
    const id = c.req.param("id");
    agent.conversation(id);
    return c.json({ tasks: agent.backgroundTasks(id) });
  });
  app.get("/api/agent/conversations/:id/tasks/events", (c) => {
    const id = c.req.param("id");
    agent.conversation(id);
    return streamSSE(c, async (sse) => {
      const queue: unknown[] = [];
      let wake: (() => void) | null = null;
      let gone = false;
      const stop = agent.followTasks(id, (tasks) => {
        queue.push({ type: "tasks", tasks });
        wake?.();
      });
      sse.onAbort(() => {
        gone = true;
        wake?.();
      });
      try {
        while (!gone) {
          while (queue.length && !gone) {
            const ev = queue.shift()!;
            await sse.writeSSE({ event: "tasks", data: JSON.stringify(ev) });
          }
          if (gone) break;
          const woke = await new Promise<boolean>((r) => {
            const t = setTimeout(() => r(false), 25_000);
            t.unref?.();
            wake = () => (clearTimeout(t), r(true));
          });
          wake = null;
          if (!woke && !gone) await sse.write(": ping\n\n");
        }
      } catch {
        // Window closed.
      } finally {
        stop();
      }
    });
  });
  app.delete("/api/agent/conversations/:id", async (c) => c.json(await agent.deleteConversation(c.req.param("id"))));
  app.patch("/api/agent/conversations/:id", async (c) => {
    const b = await body(c);
    if (typeof b.model === "string") agent.setConversationModel(c.req.param("id"), b.model);
    if (typeof b.title === "string") agent.renameConversation(c.req.param("id"), b.title);
    if (typeof b.pinned === "boolean") agent.pinConversation(c.req.param("id"), b.pinned);
    return c.json(agent.conversation(c.req.param("id")));
  });
  // A chat's pickers besides who it's with (model, effort, speed) and how full its context is. `warm=1` may start the agent to ask.
  app.post("/api/agent/controls/refresh", async (c) => c.json(await agent.refreshControls(c.req.query("conv") || null, c.req.query("profile") || null)));
  app.get("/api/agent/controls", async (c) => c.json(await agent.controls(c.req.query("conv") || null, c.req.query("profile") || null, c.req.query("warm") === "1", c.req.query("harness") || null)));
  app.put("/api/agent/conversations/:id/controls/:control", async (c) => {
    const b = await body(c);
    return c.json(await agent.setControl(c.req.param("id"), c.req.param("control"), String(b.value ?? ""), b.confirmed === true));
  });
  app.post("/api/agent/conversations/:id/attachments", async (c) => {
    const id = c.req.param("id");
    const name = c.req.query("name") ?? "file";
    const reader = c.req.raw.body?.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    if (reader) {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > AGENT_MAX_ATTACHMENT_BYTES) {
            await reader.cancel();
            throw new AgentError("attachments must be 50 MB or smaller", 413);
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
    }
    const meta = agent.addAttachment(id, name, Buffer.concat(chunks));
    return c.json(await agent.prepareAttachment(id, meta.id));
  });
  app.get("/api/agent/conversations/:id/attachments/:att", (c) => {
    const m = agent.attachment(c.req.param("id"), c.req.param("att"));
    return sendFile(c, m.path, { mime: m.mime, headers: { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" } });
  });
  // A file on this computer that a reply pointed at. Served as data only: `sandbox` keeps an SVG or anything
  // else opened on its own from running as the app.
  app.get("/api/agent/conversations/:id/shown", (c) => {
    const m = agent.shownFile(c.req.param("id"), c.req.query("path") ?? "", Number(c.req.query("m")) || undefined);
    const size = statSync(m.path).size;
    const headers: Record<string, string> = { "Content-Type": m.mime, "Cache-Control": "private, max-age=3600", "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'", "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes" };
    // Audio and video ask for ranges to seek.
    const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header("range") ?? "");
    if (range && (range[1] || range[2]) && size > 0) {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
      if (start > end || start >= size) return c.body(null, 416, { "Content-Range": `bytes */${size}` });
      const buf = Buffer.alloc(end - start + 1);
      const fd = openSync(m.path, "r");
      try {
        readSync(fd, buf, 0, buf.length, start);
      } finally {
        closeSync(fd);
      }
      return c.body(buf, 206, { ...headers, "Content-Range": `bytes ${start}-${end}/${size}` });
    }
    return c.body(readFileSync(m.path), 200, headers);
  });
  app.post("/api/agent/conversations/:id/messages", async (c) => {
    const id = c.req.param("id");
    const b = await body(c);
    agent.conversation(id);
    if (agent.runningTurn(id)) throw new AgentError("the agent is still working on this conversation", 409);
    // The iPhone app: a provider not agreed to yet gets nothing; the app asks and sends the same message again.
    const need = agent.consentNeeded(id, typeof b.model === "string" ? b.model : null);
    if (need) return c.json({ error: need.message, code: "ai_consent", provider: need.provider }, 409);
    return streamSSE(c, async (sse) => {
      const queue: AgentEvent[] = [];
      let wake: (() => void) | null = null;
      let finished = false;
      const push = (e: AgentEvent) => {
        queue.push(e);
        wake?.();
      };
      const turn = agent
        .send(id, { text: String(b.text ?? ""), attachments: Array.isArray(b.attachments) ? b.attachments.map(String) : [], model: b.model ?? undefined, effort: typeof b.effort === "string" ? b.effort : undefined, controls: b.controls && typeof b.controls === "object" ? Object.fromEntries(Object.entries(b.controls).filter(([, v]) => typeof v === "string").slice(0, 8)) as Record<string, string> : undefined, page: typeof b.page === "string" ? b.page : undefined, view: cleanView(b.view) }, push)
        .catch((e) => push({ type: "error", error: (e as Error).message }))
        .finally(() => {
          finished = true;
          wake?.();
        });
      // A closed tab doesn't stop the turn; the reply is saved and shows up when the panel reloads.
      sse.onAbort(() => {});
      while (!finished || queue.length) {
        if (!queue.length) await new Promise<void>((r) => (wake = r));
        wake = null;
        while (queue.length) {
          const e = queue.shift()!;
          await sse.writeSSE({ event: e.type, data: JSON.stringify(e) }).catch(() => {});
        }
      }
      await turn;
    });
  });
  app.post("/api/agent/turns/:turn/confirm", async (c) => {
    const b = await body(c);
    if (!agent.confirm(c.req.param("turn"), String(b.callId ?? ""), !!b.allow, typeof b.optionId === "string" ? b.optionId : undefined)) throw new AgentError("nothing is waiting for that confirmation", 404);
    return c.json({ ok: true });
  });
  // The app's answer when the model asked to see the screen (read_screen, screenshot).
  app.post("/api/agent/turns/:turn/look", async (c) => {
    const b = await body(c);
    const r = { text: typeof b.text === "string" ? b.text : undefined, image: typeof b.image === "string" ? b.image : undefined, width: Number(b.width) || undefined, height: Number(b.height) || undefined, error: typeof b.error === "string" ? b.error.slice(0, 300) : undefined };
    if (!agent.look(c.req.param("turn"), String(b.callId ?? ""), r)) throw new AgentError("nothing is waiting for that look", 404);
    return c.json({ ok: true });
  });
  app.post("/api/agent/turns/:turn/stop", (c) => c.json({ stopped: agent.stop(c.req.param("turn")) }));
  // A turn that's still going, from another connection (the window reloaded): what it did so far, then the rest live.
  app.get("/api/agent/turns/:turn/events", (c) => {
    const id = c.req.param("turn");
    const queue: { e: AgentEvent; replay: boolean }[] = [];
    let wake: (() => void) | null = null;
    const stopFollowing = agent.follow(id, (e, replay) => {
      queue.push({ e, replay });
      wake?.();
    });
    if (!stopFollowing) throw new AgentError("that turn is over", 404);
    return streamSSE(c, async (sse) => {
      let gone = false;
      sse.onAbort(() => {
        gone = true;
        wake?.();
      });
      let idle = 0;
      try {
        for (;;) {
          while (queue.length) {
            const { e, replay } = queue.shift()!;
            await sse.writeSSE({ event: e.type, data: JSON.stringify(replay ? { ...e, replay } : e) });
            if (e.type === "done") return;
          }
          if (gone) return;
          // A ping every 15 s; a turn that died without `done` ends the stream on the second quiet one.
          const woke = await new Promise<boolean>((r) => {
            const t = setTimeout(() => r(false), 15_000);
            wake = () => (clearTimeout(t), r(true));
          });
          wake = null;
          if (woke) idle = 0;
          else {
            await sse.write(": ping\n\n");
            if (!agent.turnOpen(id) && ++idle >= 2) return;
          }
        }
      } catch {
        // The window went away.
      } finally {
        stopFollowing();
      }
    });
  });
  // Steer: words for the reply being written; the model reads them after the step it's on.
  app.post("/api/agent/turns/:turn/steer", async (c) => {
    const b = await body(c);
    return c.json({ steered: await agent.steer(c.req.param("turn"), String(b.text ?? ""), Array.isArray(b.attachments) ? b.attachments.map(String) : []) });
  });
  // How much Ask asks before acting: ask (every change), dangerous (only what could do harm), allow (never).
  app.get("/api/agent/permission", (c) => c.json({ permission: agent.permission() }));
  app.put("/api/agent/permission", async (c) => c.json({ permission: agent.setPermission(String((await body(c)).permission ?? "")) }));
  app.post("/api/agent/conversations/:id/undo", async (c) => {
    const b = await body(c);
    return c.json(agent.undo(c.req.param("id"), b.messageId ? Number(b.messageId) : undefined));
  });

  // ------------------------------------------------------------- update
  // Which web app this server is handing out right now: the entry script index.html loads (its name carries a hash of
  // the build). An open window compares it with its own and reloads itself on a new build (web/src/lib/live-reload.ts).
  let built: { at: number; entry: string | null } = { at: 0, entry: null };
  app.get("/api/app-build", (c) => {
    if (!opts.webDist) return c.json({ entry: null }, 200, { "Cache-Control": "no-store" });
    const index = join(opts.webDist, "index.html");
    try {
      const at = statSync(index).mtimeMs;
      if (at !== built.at) built = { at, entry: /<script[^>]+src="([^"]*\/assets\/[^"]+\.js)"/.exec(readFileSync(index, "utf8"))?.[1] ?? null };
    } catch {
      built = { at: 0, entry: null };
    }
    return c.json({ entry: built.entry }, 200, { "Cache-Control": "no-store" });
  });
  // `?check=1` asks the remote (at most every 10 min unless `force=1`); without it, the last known state.
  app.get("/api/update", async (c) =>
    c.json({ ...(await updateStatus({ fetch: c.req.query("check") === "1", force: c.req.query("force") === "1" })), canRestart: !!opts.onRestart }),
  );
  app.post("/api/update", async (c) => {
    const out = await applyUpdate();
    const restarting = out.result === "updated" && !!opts.onRestart;
    // Answer first, then restart on the new code.
    if (restarting) setTimeout(() => opts.onRestart!(), 250);
    return c.json({ ...out, restarting });
  });

  // ------------------------------------------------------------- market
  app.get("/api/market", async (c) => {
    const cfg = marketSettings(etude);
    const refresh = c.req.query("refresh") === "1";
    const [index, soon] = await Promise.all([fetchIndex(cfg.url, { refresh }), fetchComingSoon(cfg.url, { refresh })]);
    const installed = installedEntries(etude);
    // Every entry, with the authors you hid: the lists leave theirs out, Yours and a direct link still reach them.
    return c.json({ ...cfg, generated: index.generated, comingSoon: soon.entries, entries: index.entries.map((x) => ({ ...x, installed: installState(etude, x, installed), installedIds: installed[x.id]?.kind === x.kind ? installed[x.id].ids : [] })), selectedTheme: etude.currentTheme().id, hiddenAuthors: etude.hiddenAuthors().map((h) => h.author) });
  });
  app.get("/api/market/hidden-authors", (c) => c.json({ hiddenAuthors: etude.hiddenAuthors() }));
  app.post("/api/market/hide-author", async (c) => c.json(etude.hideAuthor((await body(c)).author)));
  app.post("/api/market/show-author", async (c) => c.json(etude.showAuthor((await body(c)).author)));
  app.get("/api/market/entry/:kind/:id", async (c) => {
    const kind = c.req.param("kind") as MarketKind;
    const file = await fetchEntry(marketSettings(etude).url, { kind, id: c.req.param("id"), path: entryPath(kind, c.req.param("id")) });
    return c.json(file);
  });
  app.get("/api/market/cover/:kind/:id", async (c) => {
    const url = marketSettings(etude).url;
    const hit = (await fetchIndex(url)).entries.find((x) => x.kind === c.req.param("kind") && x.id === c.req.param("id"));
    if (!hit?.cover) return c.json({ error: "no cover" }, 404);
    const { body, type } = await fetchCover(url, hit.cover);
    // A cover keeps its path when it's redrawn, so the client asks again each time and gets a 304 when nothing changed.
    const etag = `"${createHash("sha1").update(body).digest("hex")}"`;
    const headers = { "Cache-Control": "no-cache", ETag: etag, "X-Content-Type-Options": "nosniff" };
    if (c.req.header("if-none-match") === etag) return c.body(null, 304, headers);
    return c.body(new Uint8Array(body), 200, { ...headers, "Content-Type": type });
  });
  app.get("/api/market/media/:kind/:id/:index", async (c) => {
    const url = marketSettings(etude).url;
    const hit = (await fetchIndex(url)).entries.find((x) => x.kind === c.req.param("kind") && x.id === c.req.param("id"));
    const slot = c.req.param("index");
    const path = /^\d+$/.test(slot) ? hit?.media?.[Number(slot)] : undefined;
    if (!path) return c.json({ error: "no media" }, 404);
    const { body, type } = await fetchMarketMedia(url, path);
    return c.body(new Uint8Array(body), 200, { "Content-Type": type, "Cache-Control": "max-age=600", "X-Content-Type-Options": "nosniff" });
  });
  // Coming soon: decks being made, listed in the catalog's coming-soon.json. Pictures only by slot, never by path.
  app.get("/api/market/coming-soon", async (c) => c.json(await fetchComingSoon(marketSettings(etude).url, { refresh: c.req.query("refresh") === "1" })));
  app.get("/api/market/coming-soon/:id/:slot{cover|[0-9]+}", async (c) => {
    const url = marketSettings(etude).url;
    const hit = (await fetchComingSoon(url)).entries.find((x) => x.id === c.req.param("id"));
    const slot = c.req.param("slot");
    const path = slot === "cover" ? hit?.cover : hit?.media[Number(slot)];
    if (!path) return c.json({ error: slot === "cover" ? "no cover" : "no media" }, 404);
    const { body, type } = await fetchComingSoonAsset(url, path);
    return c.body(new Uint8Array(body), 200, { "Content-Type": type, "Cache-Control": "max-age=600", "X-Content-Type-Options": "nosniff" });
  });
  // A paid deck's gallery, from the public catalog's media/paid/<slug>/ (its pack stays on the sync server).
  app.get("/api/market/paid-media/:slug", async (c) => c.json({ media: await fetchPaidMedia(marketSettings(etude).url, c.req.param("slug")) }));
  app.get("/api/market/paid-media/:slug/:i{[0-9]+}", async (c) => {
    const url = marketSettings(etude).url;
    const path = (await fetchPaidMedia(url, c.req.param("slug")))[Number(c.req.param("i"))];
    if (!path) return c.json({ error: "no media" }, 404);
    const { body, type } = await fetchMarketMedia(url, path);
    return c.body(new Uint8Array(body), 200, { "Content-Type": type, "Cache-Control": "max-age=600", "X-Content-Type-Options": "nosniff" });
  });
  app.post("/api/market/install", async (c) => {
    const b = await body(c);
    const out = await installEntry(etude, String(b.id ?? ""), { kind: b.kind, dryRun: !!b.dryRun });
    if (b.use && out.entry.kind === "theme" && !b.dryRun) etude.selectTheme(out.ids[0]);
    // The anonymous download count: not awaited, and a server that's down never fails the install.
    void pingFreeInstall(etude, out, marketSettings(etude).url);
    return c.json(out);
  });
  app.post("/api/market/forget", async (c) => c.json({ forgot: forgetInstall(etude, String((await body(c)).id ?? "")) }));
  app.get("/api/market/publish/status", (c) => c.json({ ...ghStatus(), repo: marketSettings(etude).repo }));
  app.post("/api/market/publish", async (c) => {
    const b = await body(c);
    const repo = marketSettings(etude).repo;
    const gh = b.dryRun ? null : ghStatus();
    const file = buildSubmission(etude, { ...b, author: b.author || (gh?.ok ? gh.login : undefined) });
    const preview = { path: entryPath(file.kind, file.id), bytes: Buffer.byteLength(entryJson(file)), entry: { ...file, content: undefined }, summary: summarize(file), manualUrl: manualPublishUrl(repo, file), repo };
    if (b.dryRun) return c.json({ dryRun: true, ...preview, ...(b.full ? { file } : {}) });
    if (!gh?.ok) return c.json({ error: gh?.reason ?? "gh isn't available", ...preview }, 424);
    return c.json({ ...publishFile(file, { repo }), ...preview });
  });

  // --------------------------------------------- card frames and runtime
  const frameAssets = (id: string) => ({ type: id, files: etude.typeAssets(id) });
  // Runs code from a note's code blocks (src/core/run-frame.ts): sandboxed, no access to the app.
  app.get("/frame/run", (c) => c.body(runFrameHtml(publicBase(c)), 200, FRAME_HEADERS));
  app.get("/frame/:type", (c) => {
    const def = etude.type(c.req.param("type"));
    const base = publicBase(c);
    return c.body(cardFrame(def, base, frameAssets(def.id)), 200, FRAME_HEADERS);
  });
  app.get("/frame-home/:name", (c) => {
    const deckName = decodeURIComponent(c.req.param("name"));
    const tpl = etude.deckHomeTemplate(deckName);
    if (!tpl) return c.text("this deck has no custom home", 404);
    const base = publicBase(c);
    return c.body(deckHomeFrame(tpl.template, base, tpl.typeId ? frameAssets(tpl.typeId) : undefined), 200, FRAME_HEADERS);
  });

  // ------------------------------------------------------------- plugins
  const plugins = pluginsFor(etude);
  app.get("/api/plugins", (c) => {
    const installed = plugins.list();
    const installedIds = new Set(installed.map((p) => p.id));
    const bundled = bundledPlugins().map((b) => ({
      id: b.manifest.id,
      manifest: b.manifest,
      hash: b.hash,
      installed: installedIds.has(b.manifest.id),
      permissionLabels: Object.fromEntries(b.manifest.permissions.map((p) => [p, describePermission(p)])),
    }));
    return c.json({
      plugins: installed.map((p) => ({
        ...p,
        permissionLabels: Object.fromEntries(p.manifest.permissions.map((perm) => [perm, describePermission(perm)])),
      })),
      bundled,
    });
  });
  app.post("/api/plugins/install-bundled", async (c) => {
    const b = await body(c);
    const id = String(b.id ?? "");
    const found = bundledPlugin(id);
    if (!found) throw new EtudeError(`unknown bundled plugin "${id}"`, 404);
    const grant = Array.isArray(b.grant) ? b.grant.map(String) : found.manifest.permissions;
    const res = plugins.install({ manifest: found.manifest, files: found.files }, { source: "bundled", expectedHash: found.hash, enable: b.enable !== false, grant });
    return c.json(res);
  });
  app.post("/api/plugins/install", async (c) => {
    const b = await body(c);
    const pkg = b.package as PluginPackage | undefined;
    if (!pkg || typeof pkg !== "object") throw new EtudeError("package is required", 400);
    const grant = Array.isArray(b.grant) ? b.grant.map(String) : undefined;
    const res = plugins.install(pkg, {
      source: b.source === "market" ? "market" : "local",
      expectedHash: typeof b.expectedHash === "string" ? b.expectedHash : undefined,
      enable: b.enable !== false,
      grant,
    });
    return c.json(res);
  });
  app.patch("/api/plugins/:id", async (c) => {
    const id = c.req.param("id");
    const b = await body(c);
    let out = plugins.get(id);
    if (!out) throw new EtudeError(`unknown plugin "${id}"`, 404);
    if (Array.isArray(b.granted)) out = plugins.setPermissions(id, b.granted.map(String));
    if (typeof b.enabled === "boolean") out = plugins.setEnabled(id, b.enabled);
    return c.json(out);
  });
  app.delete("/api/plugins/:id", (c) => c.json(plugins.uninstall(c.req.param("id"))));
  app.get("/api/plugins/:id/kv", (c) => c.json({ kv: plugins.kvGetAll(c.req.param("id")) }));
  app.get("/api/plugins/:id/kv/:key", (c) => c.json({ key: c.req.param("key"), value: plugins.kvGet(c.req.param("id"), c.req.param("key")) }));
  app.put("/api/plugins/:id/kv/:key", async (c) => {
    const b = await body(c);
    return c.json(plugins.kvSet(c.req.param("id"), c.req.param("key"), b.value));
  });
  app.get("/api/plugins/:id/events", (c) => {
    const kind = c.req.query("kind") || undefined;
    const after = c.req.query("after") ? Number(c.req.query("after")) : undefined;
    const limit = c.req.query("limit") ? Number(c.req.query("limit")) : undefined;
    return c.json({ events: plugins.listEvents(c.req.param("id"), { kind, after, limit }) });
  });
  app.post("/api/plugins/:id/events", async (c) => {
    const b = await body(c);
    return c.json(plugins.appendEvent(c.req.param("id"), String(b.kind ?? ""), b.payload));
  });
  app.get("/frame-plugin/:id/main", (c) => {
    const pkg = plugins.packageOf(c.req.param("id"));
    if (!pkg || !pkg.enabled) return c.text("plugin not enabled", 404);
    const mainJs = pkg.files[pkg.manifest.main];
    if (typeof mainJs !== "string") return c.text("plugin entry missing", 404);
    return c.body(pluginControllerFrame(pkg.manifest.id, mainJs, pkg.granted), 200, FRAME_HEADERS);
  });
  app.get("/frame-plugin/:id/view/:view", (c) => {
    const pkg = plugins.packageOf(c.req.param("id"));
    if (!pkg || !pkg.enabled) return c.text("plugin not enabled", 404);
    const viewId = c.req.param("view");
    const rel = pkg.manifest.views?.[viewId];
    if (!rel || typeof pkg.files[rel] !== "string") return c.text("plugin view not found", 404);
    return c.body(pluginViewFrame(pkg.manifest.id, viewId, pkg.files[rel], pkg.granted), 200, FRAME_HEADERS);
  });

  // ------------------------------------------------------------- courses
  const courses = coursesFor(etude);
  app.get("/api/courses", (c) => c.json({ courses: courses.list() }));
  app.get("/api/courses/:id", (c) => {
    const found = courses.get(c.req.param("id"));
    if (!found) throw new EtudeError(`unknown course "${c.req.param("id")}"`, 404);
    return c.json(found);
  });
  app.post("/api/courses/import", async (c) => {
    const b = await body(c);
    let pkg: CoursePackage;
    if (b.package && typeof b.package === "object" && b.package.manifest && typeof b.package.html === "string") {
      pkg = b.package as CoursePackage;
    } else if (b.etudeMarket === 1 && b.kind === "course" && b.content?.manifest && typeof b.content?.html === "string") {
      pkg = b.content as CoursePackage;
    } else if (b.manifest && typeof b.html === "string") {
      pkg = { manifest: b.manifest, html: b.html };
    } else if (typeof b.html === "string") {
      pkg = packageFromHtml(b.html, {
        id: typeof b.id === "string" ? b.id : undefined,
        name: typeof b.name === "string" ? b.name : undefined,
        subtitle: typeof b.subtitle === "string" ? b.subtitle : undefined,
        description: typeof b.description === "string" ? b.description : undefined,
        author: typeof b.author === "string" ? b.author : undefined,
        version: typeof b.version === "string" ? b.version : undefined,
        icon: typeof b.icon === "string" ? b.icon : undefined,
        fallbackName: typeof b.filename === "string" ? b.filename.replace(/\.html?$/i, "") : undefined,
      });
    } else {
      throw new EtudeError("expected a course/1 package ({ manifest, html }) or { html }", 400);
    }
    return c.json(courses.install(pkg, { source: b.source === "market" ? "market" : "local" }));
  });
  app.get("/api/courses/:id/export", (c) => {
    const pkg = courses.packageOf(c.req.param("id"));
    if (!pkg) throw new EtudeError(`unknown course "${c.req.param("id")}"`, 404);
    return c.json({ manifest: pkg.manifest, html: pkg.html });
  });
  app.delete("/api/courses/:id", (c) => c.json(courses.remove(c.req.param("id"))));
  app.get("/api/courses/:id/progress", (c) => c.json(courses.getProgress(c.req.param("id"))));
  app.put("/api/courses/:id/progress", async (c) => {
    const b = await body(c);
    return c.json(courses.saveProgress(c.req.param("id"), b));
  });
  app.delete("/api/courses/:id/progress", (c) => c.json(courses.resetProgress(c.req.param("id"))));
  app.get("/frame-course/:id", (c) => {
    const id = c.req.param("id");
    const pkg = courses.packageOf(id);
    if (!pkg) return c.text("course not found", 404);
    courses.touchOpened(id);
    const origin = new URL(publicBase(c)).origin;
    return c.body(courseFrame(pkg.manifest.id, pkg.html, origin), 200, FRAME_HEADERS);
  });
  // Unsaved previews (type editor, Market) as a served document: a srcdoc frame would inherit the
  // app page's Content-Security-Policy, which doesn't allow a card's inline scripts.
  const docs = new Map<string, string>();
  app.post("/api/frame-doc", async (c) => {
    const b = await body(c);
    if (typeof b.html !== "string" || b.html.length > 8 * 1024 * 1024) throw new EtudeError("html must be text under 8 MiB");
    const id = globalThis.crypto.randomUUID();
    docs.set(id, b.html);
    while (docs.size > 64) docs.delete(docs.keys().next().value!);
    return c.json({ url: `/frame-doc/${id}` });
  });
  app.get("/frame-doc/:id", (c) => {
    const html = docs.get(c.req.param("id"));
    return html === undefined ? c.text("not found", 404) : c.body(html, 200, FRAME_HEADERS);
  });
  // The type editor previews unsaved code: it posts the definition and gets a frame back.
  app.post("/api/frame", async (c) => {
    const b = await body(c);
    const base = publicBase(c);
    // An unsaved edit of a stored type still reaches the stored assets.
    const id = typeof b.def?.id === "string" ? b.def.id : "";
    return c.json({ html: cardFrame(b.def, base, frameAssets(id)) });
  });
  // Python for code blocks. Pyodide's own files come with Etude; packages (numpy, matplotlib…) are fetched the
  // first time a block imports them, checked against Pyodide's list of hashes, and kept in $ETUDE_HOME.
  // pdf.js's fonts, character maps and decoders, for PDFs in Notes (the app loads pdf.js itself).
  app.get("/runtime/pdfjs/:dir/:file", (c) => {
    const dir = c.req.param("dir");
    const f = c.req.param("file");
    if (!["standard_fonts", "cmaps", "wasm"].includes(dir) || !/^[\w.-]+$/.test(f)) return c.text("not found", 404);
    let root: string;
    try {
      root = dirname(require.resolve("pdfjs-dist/package.json"));
    } catch {
      return c.text("not found", 404);
    }
    return sendFile(c, join(root, dir, f), { cache: "public, max-age=604800" });
  });
  app.get("/runtime/pyodide/:file", async (c) => {
    const f = await pyodideFile(c.req.param("file"), etude.home);
    if (!f) return c.text("not found", 404, { "Access-Control-Allow-Origin": "*" });
    return sendFile(c, f, { cors: true, cache: "public, max-age=604800" });
  });
  app.get("/runtime/vendor/*", (c) => {
    const name = c.req.path.slice("/runtime/vendor/".length);
    const p = vendorPath(name);
    return p ? sendFile(c, p, { cors: true, cache: "public, max-age=86400" }) : c.text("not found", 404);
  });
  // The editor kit is built with the web app (web/dist/kit) and loaded by card frames on demand.
  app.get("/runtime/kit/:file", (c) => {
    const f = c.req.param("file");
    if (!/^[\w.-]+\.js$/.test(f) || !opts.kitDir) return c.text("not found", 404);
    return sendFile(c, join(opts.kitDir, f), { cors: true, cache: f === "kit.js" ? "no-cache" : "public, max-age=31536000, immutable" });
  });
  app.get("/runtime/:file", (c) => {
    const f = c.req.param("file");
    if (!/^[\w.-]+$/.test(f)) return c.text("not found", 404);
    return sendFile(c, join(ROOT, "runtime", f), { cors: true });
  });
  // A type's asset files. `?h=` is the content hash `etude.asset()` puts in the URL: when it matches,
  // the file can be cached for good, and a changed asset gets a new URL.
  app.get("/type-assets/:type/:name", (c) => {
    const name = c.req.param("name");
    const asset = ASSET_NAME.test(name) ? etude.typeAsset(c.req.param("type"), name) : undefined;
    const headers: Record<string, string> = {
      "Access-Control-Allow-Origin": "*",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
    };
    if (!asset) return c.text("not found", 404, headers);
    headers["Content-Type"] = assetMime(name);
    headers["Cache-Control"] = c.req.query("h") === asset.hash ? "public, max-age=31536000, immutable" : "no-cache";
    headers["ETag"] = `"${asset.hash}"`;
    if (c.req.header("if-none-match") === headers.ETag) return c.body(null, 304, headers);
    return c.body(new Uint8Array(asset.bytes), 200, headers);
  });
  app.get("/media/*", (c) => {
    const rel = normalize(c.req.path.slice("/media/".length));
    const full = resolve(etude.mediaDir, rel);
    if (!full.startsWith(resolve(etude.mediaDir) + sep)) return c.text("not found", 404);
    c.header("Content-Security-Policy", "default-src 'none'; sandbox");
    c.header("X-Content-Type-Options", "nosniff");
    // A file that isn't here may still be on its way from another device: never keep the miss.
    if (!existsSync(full) || !statSync(full).isFile()) return c.text("not found", 404, { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
    // Card frames have an opaque origin, and @font-face needs CORS even for same-origin paths.
    return sendFile(c, full, { cors: true, mime: mediaType(full)?.mime, cache: rel.startsWith(`files${sep}`) ? "public, max-age=31536000, immutable" : undefined });
  });

  // ----------------------------------------------------------- web app
  if (opts.webDist) {
    const dist = opts.webDist;
    app.get("*", (c) => {
      const rel = normalize(c.req.path).replace(/^[\\/]+/, "");
      const full = resolve(dist, rel);
      if (rel && full.startsWith(resolve(dist) + sep) && existsSync(full) && statSync(full).isFile())
        return withAppCsp(sendFile(c, full, { cache: rel.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache" }), full);
      return withAppCsp(sendFile(c, join(dist, "index.html")), "index.html");
    });
  }
  return app;
}
