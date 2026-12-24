// The Etude core in a Web Worker, loaded by worker.ts (the worker's entry). Two ways in:
//  - { id, method, args }: calls a method on the open collection (the test harness uses this).
//  - { id, http: { method, url, headers, body } }: runs the request through the same Hono app the
//    desktop server uses and answers { status, headers, body }. A text/event-stream answer comes
//    back in pieces ({ id, chunk }) and ends with { id, end }.
import "./shims/globals.ts";
import "./commands.ts";
import { checkWireValue } from "./client.ts";
import { allReady, existsSync, filesUnder, flush, mkdirSync, mountOpfs, readFileSync, ready as readyFiles, rmSync, takeMissed, writeFileSync } from "./shims/vfs.ts";
import { zipSync, type Zippable } from "fflate";
import { Buffer } from "buffer";
import { readBackup, safeBackupMediaPath } from "./backup-zip.ts";
import { isAutomatedBrowser } from "../core/traffic-core.ts";
import { keyNameProblem } from "../core/env-names.ts";
import { createRetryableBoot } from "./retryable-boot.ts";
import type { Etude } from "../core/engine.ts";
import { isBrowserEngineMethod, type BrowserRequest, type BrowserResult, type HttpRequest, type NativeOps, type WorkerRequest, type WorkerResponse } from "./protocol.ts";

const DATA = "/etude/data";
let etude: Etude | null = null;
let app: { fetch(req: Request): Response | Promise<Response> } | null = null;
let restored = false;

// Bytes lose their Buffer prototype crossing postMessage; the core reads them with Buffer methods.
const revive = (v: unknown) => (v instanceof Uint8Array && !Buffer.isBuffer(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : v);
const scope = self as typeof self & {
  postMessage(message: WorkerResponse, transfer: Transferable[]): void;
  __etudeEvals?: { entry: number; core: number };
};
const post = (msg: WorkerResponse, transfer: Transferable[] = []) => scope.postMessage(msg, transfer);

// API keys (OPENROUTER_API_KEY=…): the desktop reads ~/.etude/.env; here the same file lives in the
// app's private storage and is written from Settings → AI grading.
// Only API-key names, as on the desktop: never ETUDE_* or anything else the core reads as configuration.
const ENV_FILE = `${DATA}/home/.env`;

function loadEnv() {
  if (!existsSync(ENV_FILE)) return;
  for (const line of String(readFileSync(ENV_FILE, "utf8")).split("\n")) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !keyNameProblem(m[1])) process.env[m[1]] = m[2];
  }
}

function setEnv(name: string, value: string | null) {
  const problem = keyNameProblem(name);
  if (problem) throw new Error(problem);
  if (value != null && /[\r\n\0]/.test(value)) throw new Error("a key can't contain line breaks");
  const lines = existsSync(ENV_FILE) ? String(readFileSync(ENV_FILE, "utf8")).split("\n").filter((l) => l.trim() && !l.startsWith(`${name}=`)) : [];
  if (value) lines.push(`${name}=${value.trim()}`);
  mkdirSync(`${DATA}/home`);
  writeFileSync(ENV_FILE, lines.join("\n") + "\n");
  if (value) process.env[name] = value.trim();
  else delete process.env[name];
  return { name, set: !!value };
}

// A backup of the whole collection, for the browser edition where there's no file to copy: one zip
// with the SQLite database (cards, history, settings) and the media folder. API keys stay out.
const SQLITE_MAGIC = "SQLite format 3\u0000";

function backup(): Uint8Array {
  const zip: Zippable = {
    "etude-backup.json": new TextEncoder().encode(JSON.stringify({ etudeBackup: 1, created: new Date().toISOString() }) + "\n"),
    "etude.db": etude!.db.sql.serialize!(),
  };
  for (const [rel, data] of filesUnder(etude!.mediaDir)) zip[`media/${rel}`] = [data, { level: 0 }];
  return zipSync(zip, { level: 6 });
}

/** Replaces the collection with a backup. The page reloads afterwards. Sync starts over: set it up again. */
async function restore(bytes: Uint8Array): Promise<{ media: number }> {
  const files = readBackup(bytes);
  const metaBytes = files["etude-backup.json"];
  if (metaBytes) {
    let meta: unknown;
    try {
      meta = JSON.parse(new TextDecoder().decode(metaBytes));
    } catch {
      throw new Error("that backup has an unreadable etude-backup.json manifest");
    }
    if (!meta || typeof meta !== "object" || (meta as { etudeBackup?: unknown }).etudeBackup !== 1) {
      throw new Error("that backup version is not supported by this version of Etude");
    }
  }
  const image = files["etude.db"];
  if (!image || new TextDecoder().decode(image.subarray(0, 16)) !== SQLITE_MAGIC) throw new Error("that file isn't an Etude backup (no etude.db inside)");
  // Check it opens as a collection, passes integrity verification, and drop its sync state: this
  // device would otherwise reuse the identity of the one the backup came from.
  const { createWasmConnection, importOpfsImage } = await import("../core/sql-wasm.ts");
  const probe = await createWasmConnection({ bytes: image });
  let clean: Uint8Array;
  try {
    const checkRows = probe.prepare("PRAGMA quick_check").all() as Record<string, unknown>[];
    const checkValues = checkRows.map((r) => String(Object.values(r)[0] ?? "").toLowerCase());
    if (checkValues.length !== 1 || checkValues[0] !== "ok") {
      throw new Error(`that backup database is corrupted (${checkValues[0] || "quick_check failed"})`);
    }
    const tables = (probe.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
    if (!tables.includes("items") || !tables.includes("cards")) throw new Error("that backup has no Etude collection in it");
    const qId = (s: string) => `"${s.replaceAll('"', '""')}"`;
    const triggers = (probe.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'sync_%'").all() as { name: string }[]).map((r) => r.name);
    for (const tr of triggers) probe.exec(`DROP TRIGGER IF EXISTS ${qId(tr)}`);
    for (const t of tables) if (t.startsWith("sync_")) probe.exec(`DROP TABLE IF EXISTS ${qId(t)}`);
    clean = probe.serialize!();
  } finally {
    probe.close();
  }
  const dbPath = `${DATA}/etude.db`;
  const mediaDir = etude!.mediaDir;
  etude!.close();
  etude = null;
  app = null;
  restored = true;
  localFrameCache.clear();
  bootRunner.reset();
  await importOpfsImage(dbPath, clean);
  rmSync(mediaDir, { recursive: true, force: true });
  mkdirSync(mediaDir);
  let media = 0;
  for (const [name, data] of Object.entries(files)) {
    if (!name.startsWith("media/") || name.endsWith("/")) continue;
    const rel = name.slice("media/".length);
    if (!safeBackupMediaPath(rel)) continue;
    const at = `${mediaDir}/${rel}`;
    mkdirSync(at.replace(/\/[^/]*$/, ""));
    writeFileSync(at, data);
    media++;
  }
  await flush();
  return { media };
}

let requireAiConsent = false;
let pendingHello: { platform?: string; automated?: boolean } | null = null;
let telemetryDone = false;

async function boot() {
  const t0 = performance.now();
  // Media, answers, agent files: mirrored to OPFS. The media folder opens without waiting for each file's
  // size and time (a collection can have tens of thousands); see `http` for how requests deal with that.
  await mountOpfs(DATA, { later: (p) => p.startsWith(`${DATA}/media/`) });
  loadEnv();
  const { Etude } = await import("../core/engine.ts");
  const opened = await Etude.open(`${DATA}/etude.db`, { home: `${DATA}/home` });
  opened.requireAiConsent = requireAiConsent;
  const { createApp } = await import("../server/app.ts");
  etude = opened;
  app = createApp(etude);
  return { ms: Math.round(performance.now() - t0) };
}

/** Boots the collection once, clearing the cached promise on failure so the next request can retry cleanly. */
const bootRunner = createRetryableBoot(boot);
const ensureReady = () => bootRunner.ensure();

const counts = (scope.__etudeEvals ??= { entry: 0, core: 0 });
counts.core++;
// Start cold boot eagerly in parallel with the UI bundle loading; transient failures clear the cache for retry.
void ensureReady().catch(() => {});

// ------------------------------------------------- native host (phone apps)
// The main thread answers these with the EtudeAuth plugin (native-chatgpt.ts).
const nat = {
  nid: 0,
  waits: new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>(),
  // The page's first message says whether it brought a native host; every later message waits for it.
  ready: Promise.resolve(),
};
function nativeCall<K extends keyof NativeOps>(op: K, ...params: Parameters<NativeOps[K]>) {
  type Result = Awaited<ReturnType<NativeOps[K]>>;
  const n = ++nat.nid;
  const args = params[0] ?? {};
  return new Promise<Result>((resolve, reject) => {
    nat.waits.set(n, { resolve: (value) => resolve(value as Result), reject });
    post({ native: { nid: n, op, args } });
  });
}

/** "cancelled: …" from the plugin becomes a ChatGptError with that code. */
function nativeFailure(ChatGptError: typeof import("../core/chatgpt.ts").ChatGptError, e: unknown) {
  const m = /^([a-z_]+): (.*)$/s.exec((e as Error).message ?? String(e));
  return m ? new ChatGptError(m[2] || m[1], m[1]) : e;
}

const CREDENTIAL_FILES = ["chatgpt.json", "chatgpt-host-id"];

async function installNativeHost() {
  const { setChatGptNativeHost, ChatGptError } = await import("../core/chatgpt.ts");
  const cache = new Map<string, string | null>();
  for (const name of CREDENTIAL_FILES) cache.set(name, await nativeCall("store.get", { name }));
  // Writes reach the Keychain in order; the core reads the copy here right away.
  let writes = Promise.resolve();
  const wrap = <T>(p: Promise<T>) => p.catch((e) => Promise.reject(nativeFailure(ChatGptError, e)));
  setChatGptNativeHost({
    http: (req) => wrap(nativeCall("http", req)),
    store: {
      read: (name) => cache.get(name) ?? null,
      write: (name, text) => {
        cache.set(name, text);
        writes = writes.then(() => nativeCall("store.set", { name, value: text })).catch((e) => console.warn("Keychain write failed:", e));
      },
    },
    login: {
      listen: (port) => wrap(nativeCall("login.listen", { port })),
      next: () => wrap(nativeCall("login.next")),
      open: (url) => wrap(nativeCall("login.open", { url })),
      finish: () => wrap(nativeCall("login.finish")),
    },
  });
}


/** Active HTTP requests by message id, aborted when the page cancels a fetch or SSE stream. */
const inflight = new Map<number, AbortController>();

// Keep the embedded runtime and fonts off the boot path, even for concurrent first previews.
type FrameModule = typeof import("./frame-local.ts");

export function createFrameLoader(retry: () => Promise<FrameModule> = () => import("./frame-local.ts?retry" as "./frame-local.ts")) {
  let frames: Promise<FrameModule> | undefined;
  let failed = false;
  function reset(error: unknown): never {
    frames = undefined;
    failed = true;
    throw error;
  }
  return () => {
    // A browser can cache a rejected module by URL. Keep both imports visible to Vite.
    if (failed) return frames ??= retry().catch(reset);
    return frames ??= import("./frame-local.ts").catch(reset);
  };
}
const loadFrames = createFrameLoader();

// Versioned `/frame/:type?v=...` documents transformed by localFrame(), cached in a small LRU so
// even a main-thread cache miss avoids re-running SQLite + localFrame() regexes + UTF-8 re-encoding.
const LOCAL_FRAME_CACHE_MAX = 16;
const localFrameCache = new Map<string, { status: number; headers: Record<string, string>; bytes: Uint8Array }>();
let katexFontsBytes: Uint8Array | null = null;

function getLocalFrameCache(key: string) {
  const hit = localFrameCache.get(key);
  if (!hit) return undefined;
  localFrameCache.delete(key);
  localFrameCache.set(key, hit);
  return hit;
}

function setLocalFrameCache(key: string, entry: { status: number; headers: Record<string, string>; bytes: Uint8Array }) {
  localFrameCache.delete(key);
  localFrameCache.set(key, entry);
  while (localFrameCache.size > LOCAL_FRAME_CACHE_MAX) {
    localFrameCache.delete(localFrameCache.keys().next().value!);
  }
}

/** Null for a malformed escape, which names no file. */
function decoded(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

async function http(id: number, r: HttpRequest, signal: AbortSignal) {
  // Media files get their size and time after opening. A change waits for all of them, so it never runs twice. A
  // read goes now: a media file it serves is readied first, and one that met a file not ready yet is asked again.
  const read = r.method === "GET" || r.method === "HEAD";
  const reqUrl = new URL(r.url);
  const path = reqUrl.pathname;
  if (r.method === "GET" && path === "/runtime/katex-fonts.css") {
    katexFontsBytes ??= new TextEncoder().encode((await loadFrames()).KATEX_FONTS_CSS);
    const body = katexFontsBytes.slice().buffer as ArrayBuffer;
    post(
      {
        id,
        ok: true,
        value: {
          status: 200,
          headers: { "content-type": "text/css; charset=utf-8", "cache-control": "public, max-age=31536000, immutable" },
          body,
        },
      },
      [body],
    );
    return;
  }
  const cacheableFrame = r.method === "GET" && path.startsWith("/frame/") && !!reqUrl.searchParams.get("v");
  if (cacheableFrame) {
    const cached = getLocalFrameCache(r.url);
    if (cached) {
      const body = cached.bytes.slice().buffer as ArrayBuffer;
      post({ id, ok: true, value: { status: cached.status, headers: { ...cached.headers }, body } }, [body]);
      return;
    }
  }
  if (!read) await allReady();
  else if (path.startsWith("/media/")) {
    const name = decoded(path.slice("/media/".length));
    if (name !== null) await readyFiles([`${DATA}/media/${name}`]);
  }
  if (signal.aborted) return;
  let res: Response;
  for (let attempt = 1; ; attempt++) {
    takeMissed();
    res = await app!.fetch(new Request(r.url, { method: r.method, headers: r.headers, body: r.body && !read ? r.body : undefined, signal }));
    const missed = takeMissed();
    if (signal.aborted || !read || !missed.length || res.status < 500 || attempt >= 3) break;
    // The files it met, then (a read over many, like the cleanup report) all of them.
    await (attempt === 1 ? readyFiles(missed) : allReady());
    if (signal.aborted) return;
  }
  if (signal.aborted) {
    await res.body?.cancel().catch(() => {});
    return;
  }
  const headers = Object.fromEntries(res.headers.entries());
  if ((headers["content-type"] ?? "").includes("text/event-stream") && res.body) {
    // Handoff drains finite work, but an open event subscription may never finish.
    streams.add(id);
    if (draining) {
      await res.body.cancel();
      return;
    }
    post({ id, ok: true, value: { status: res.status, headers, stream: true } });
    const reader = res.body.getReader();
    const onAbort = () => void reader.cancel().catch(() => {});
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      for (;;) {
        if (signal.aborted) break;
        const { done, value } = await reader.read();
        if (done || signal.aborted) break;
        post({ id, chunk: value });
      }
    } finally {
      signal.removeEventListener("abort", onAbort);
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    if (signal.aborted) return;
    await flush();
    post({ id, end: true });
    return;
  }
  let body = await res.arrayBuffer();
  if (signal.aborted) return;
  // Card, deck-home, plugin and course frames: make them self-contained (see frame-local.ts).
  if (res.ok && r.method === "GET" && path.startsWith("/frame/")) {
    const bytes = new TextEncoder().encode((await loadFrames()).localFrame(new TextDecoder().decode(body)));
    delete headers["content-length"];
    if (cacheableFrame && (headers["cache-control"] ?? "").includes("immutable")) {
      setLocalFrameCache(r.url, { status: res.status, headers: { ...headers }, bytes });
      body = bytes.slice().buffer as ArrayBuffer;
    } else {
      body = bytes.buffer as ArrayBuffer;
    }
  } else if (res.ok && r.method === "GET" && path.startsWith("/frame-home/")) {
    body = new TextEncoder().encode((await loadFrames()).localFrame(new TextDecoder().decode(body), { inlineKatexFonts: true })).buffer as ArrayBuffer;
    delete headers["content-length"];
  } else if (res.ok && r.method === "GET" && path.startsWith("/frame-plugin/")) {
    body = new TextEncoder().encode((await loadFrames()).localPluginFrame(new TextDecoder().decode(body))).buffer as ArrayBuffer;
    delete headers["content-length"];
  } else if (res.ok && r.method === "GET" && path.startsWith("/frame-course/")) {
    body = new TextEncoder().encode((await loadFrames()).localCourseFrame(new TextDecoder().decode(body))).buffer as ArrayBuffer;
    delete headers["content-length"];
  } else if (res.ok && r.method === "POST" && path === "/api/frame") {
    const j = JSON.parse(new TextDecoder().decode(body));
    j.html = (await loadFrames()).localFrame(j.html);
    body = new TextEncoder().encode(JSON.stringify(j)).buffer as ArrayBuffer;
    delete headers["content-length"];
  }
  // A change is on disk before it's answered. A read only starts the writes: media files coming in from the sync
  // would otherwise hold every page until all of them were written.
  if (r.method === "GET" || r.method === "HEAD") flush().catch(() => {}); // a write that fails shows at the next change
  else await flush();
  if (signal.aborted) return;
  post({ id, ok: true, value: { status: res.status, headers, body } }, [body]);
}

const streams = new Set<number>();
const work = new Set<Promise<void>>();
let draining = 0;

async function persist() {
  draining++;
  try {
    for (const id of streams) inflight.get(id)?.abort();
    await Promise.all([...work]);
    await flush();
  } finally {
    draining--;
  }
}

async function dispatch(request: BrowserRequest, info: BrowserResult<"_boot">) {
  const { method, args } = request;
  switch (method) {
    case "_boot": return info;
    case "_flush": return flush();
    case "_release": return true;
    case "_setEnv": return setEnv(...args);
    case "_media": return existsSync(`${etude!.mediaDir}/${args[0]}`);
    case "_sql": return etude!.db.all(...args);
    case "_backup":
      await allReady();
      return backup();
    case "_restore": return restore(new Uint8Array(args[0]));
    case "_evals": return { ...counts };
    default: {
      if (!isBrowserEngineMethod(method)) throw new Error(`no such method: ${method}`);
      await allReady();
      // The discriminated request pairs the method and its tuple. Buffers need their prototype back.
      const invoke = etude![method] as (...values: unknown[]) => BrowserResult<typeof method> | Promise<BrowserResult<typeof method>>;
      return invoke.apply(etude!, args.map(revive));
    }
  }
}

function handle(ev: MessageEvent<WorkerRequest>) {
  if ("cancel" in ev.data) {
    inflight.get(ev.data.cancel)?.abort();
    return;
  }
  if ("nativeReply" in ev.data) {
    const w = nat.waits.get(ev.data.nativeReply);
    nat.waits.delete(ev.data.nativeReply);
    if (ev.data.ok) w?.resolve(ev.data.value);
    else w?.reject(new Error(ev.data.error));
    return;
  }
  if ("hello" in ev.data) {
    pendingHello = ev.data.hello;
    // The iPhone app sends cards to an AI provider only once the person agreed to it (App Review 5.1.2(i)).
    requireAiConsent = ev.data.hello.platform === "ios";
    if (etude) etude.requireAiConsent = requireAiConsent;
    if (ev.data.hello.native) nat.ready = installNativeHost().catch((e) => console.warn("native host:", e));
    // Before any request is answered, so the app's first look at /api/telemetry sees it running.
    telemetryStarted = startWorkerTelemetry(ev.data.hello);
    return;
  }
  const task = respond(ev.data);
  if ("method" in ev.data && (ev.data.method === "_flush" || ev.data.method === "_release")) return;
  work.add(task);
  void task.finally(() => work.delete(task));
}

async function respond(request: Extract<WorkerRequest, { id: number }>) {
  const { id } = request;
  const method = "method" in request ? request.method : null;
  const ac = "http" in request ? new AbortController() : null;
  if (ac) inflight.set(id, ac);
  try {
    if ("method" in request) {
      if (!Array.isArray(request.args)) throw new TypeError("Expected a worker argument tuple");
      if (request.args.length || Reflect.ownKeys(request.args).length > 1) checkWireValue(request.args);
      if (method === "_evals") return post({ id, ok: true, value: { ...counts } });
      // Release open DB & OPFS SyncAccessHandle locks before worker shutdown (pagehide / tab handoff).
      if (method === "_release") {
        try {
          if (etude) {
            etude.close();
            etude = null;
            app = null;
          }
          localFrameCache.clear();
          bootRunner.reset();
          telemetryDone = false;
          await flush().catch(() => {});
          const { releaseOpfsPool } = await import("../core/sql-wasm.ts");
          await releaseOpfsPool();
        } catch {
          // Best-effort release during teardown.
        }
        post({ id, ok: true, value: true });
        return;
      }
    }
    if (restored && method !== "_flush") throw new Error("Collection restored. Reload to reopen it.");
    const info = await ensureReady();
    if (etude) etude.requireAiConsent = requireAiConsent;
    await nat.ready;
    if (pendingHello && !telemetryDone) telemetryStarted = startWorkerTelemetry(pendingHello);
    await telemetryStarted;
    if (!app && method !== "_flush") throw new Error("Collection restored. Reload to reopen it.");
    if ("http" in request) {
      if (ac && !ac.signal.aborted) await http(id, request.http, ac.signal);
      return;
    }
    const value = method === "_flush" && "handoff" in request ? await persist() : await dispatch(request, info);
    if (method !== "_flush") await flush();
    post({ id, ok: true, value }, method === "_backup" && value instanceof Uint8Array ? [value.buffer] : []);
  } catch (e) {
    if (ac?.signal.aborted) return;
    post({ id, ok: false, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) });
  } finally {
    streams.delete(id);
    if (ac) inflight.delete(id);
  }
}

// ------------------------------------------------- telemetry
// Anonymous error reports and usage counts from the browser and phone apps (Settings → Privacy, src/core/telemetry.ts).
// The page says where it runs; a dev build or an automated browser sends nothing.
let telemetryStarted: Promise<void> = Promise.resolve();
async function startWorkerTelemetry(hello: { platform?: string; automated?: boolean }) {
  if (import.meta.env.DEV || telemetryDone) return;
  try {
    await ensureReady();
    if (!etude || telemetryDone) return;
    const { startTelemetry, osFromUserAgent } = await import("../core/telemetry.ts");
    const platform = hello.platform === "ios" || hello.platform === "android" ? hello.platform : "web";
    startTelemetry(etude, { platform, os: osFromUserAgent(navigator.userAgent), automated: !!hello.automated || isAutomatedBrowser(navigator) });
    telemetryDone = true;
  } catch (e) {
    console.warn("telemetry:", e);
  }
}
const reportWorker = (kind: string, err: unknown) => {
  if (!app || !etude) return;
  const current = etude;
  void import("../core/telemetry.ts").then(({ telemetryFor }) => {
    const e = err as { name?: string; message?: string; stack?: string } | undefined;
    telemetryFor(current).report({ kind, message: e?.message ? `${e.name ?? "Error"}: ${e.message}` : String(err), stack: e?.stack ?? "" });
  });
};
self.addEventListener("error", (ev) => reportWorker("worker.error", (ev as ErrorEvent).error ?? (ev as ErrorEvent).message));
self.addEventListener("unhandledrejection", (ev) => reportWorker("worker.rejection", (ev as PromiseRejectionEvent).reason));

/** Called once by worker.ts with the messages that came in while this module loaded, in order. */
export function start(queued: MessageEvent[]) {
  self.onmessage = handle;
  for (const ev of queued) void handle(ev);
}
