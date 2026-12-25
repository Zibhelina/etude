import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import { rolldown } from "rolldown";
import { unzipSync, zipSync } from "fflate";
import { Etude } from "../src/core/engine.ts";
import { coursesFor, type CourseV2Manifest } from "../src/core/courses.ts";
import { accountFor } from "../src/core/account.ts";
import { syncFor } from "../src/core/sync/client.ts";
import { CloudTransport } from "../src/core/sync/transport.ts";
import { storageProblem } from "../src/browser/storage-check.ts";
import { collectPrecacheAssets, renderServiceWorker } from "../src/browser/vite.config.ts";
import * as vfs from "../src/browser/shims/vfs.ts";

function makeTempDir(prefix = "etude-lh-pwa-"): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return {
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

describe("launch hardening: PWA, offline SW, OPFS, backup restore, sync & perf", () => {
  it("P0: ownPath strips /app base prefix for serverless course media, media, and type-assets URLs", async () => {
    const src = readFileSync(new URL("../web/src/lib/local-url.tsx", import.meta.url), "utf8");
    const bundled = await rolldown({
      input: fileURLToPath(new URL("../web/src/lib/local-url.tsx", import.meta.url)),
      external: () => true,
    });
    const { output } = await bundled.generate({ format: "cjs" });
    await bundled.close();

    assert.match(src, /from ["']@\/lib\/router["']/);

    const mod: { exports: { ownPath?: (url: string | null | undefined, base?: string) => string | null } } = { exports: {} };
    const ctx = vm.createContext({
      exports: mod.exports,
      module: mod,
      URL,
      location: { href: "https://etude.study/app/courses", origin: "https://etude.study", protocol: "https:", host: "etude.study" },
      require: (id: string) => {
        if (id === "@/lib/router") return { BASE: "/app" };
        if (id === "react") return { useEffect: () => {}, useState: () => [null, () => {}], useSyncExternalStore: () => 0 };
        if (id === "sonner") return { toast: { error: () => {} } };
        if (id === "lucide-react") return { ArrowDownToLine: () => null };
        if (id === "@/lib/transport") return { etudeFetch: async () => new Response(), isLocal: () => true, withApiToken: (u: string) => u };
        if (id === "@/lib/platform") return { isNativeApp: () => false };
        if (id === "@/lib/sync") return { MEDIA_EVENT: "m", MEDIA_STATE_EVENT: "ms", mediaPending: () => false };
        if (id === "@/lib/utils") return { cn: (...xs: string[]) => xs.join(" ") };
        if (id === "@/lib/i18n") return { t: (k: string) => k, useI18n: () => ({ t: (k: string) => k }) };
        return {};
      },
    });
    new vm.Script(output[0].code).runInContext(ctx);
    const ownPath = mod.exports.ownPath!;
    assert.equal(typeof ownPath, "function");

    assert.equal(ownPath("/app/api/courses/calc-1/media/cover.webp?v=abc"), "/api/courses/calc-1/media/cover.webp?v=abc");
    assert.equal(ownPath("/api/courses/calc-1/media/cover.webp"), "/api/courses/calc-1/media/cover.webp");
    assert.equal(ownPath("/app/media/files/photo.png"), "/media/files/photo.png");
    assert.equal(ownPath("/app/type-assets/basic/style.css"), "/type-assets/basic/style.css");
    assert.equal(ownPath("https://etude.study/app/api/courses/calc-1/media/cover.webp?v=1"), "/api/courses/calc-1/media/cover.webp?v=1");
    assert.equal(ownPath("https://other.example/app/api/courses/calc-1/media/cover.webp"), null);
    assert.equal(ownPath("/application/api/courses/calc-1/media/cover.webp"), null);
    assert.equal(ownPath("/app/courses"), null);
    assert.equal(ownPath(null), null);
  });

  it("P1: SW precaches kit/kit.js (folding its bytes into buildId) plus offline-first Notebook viewers/fonts, and runtime-caches /kit/, /etude-widgets/, and /assets/", async () => {
    const bundle: Record<string, any> = {
      "index.html": { type: "asset", source: '<script type="module" src="/app/assets/index-aaa.js"></script>' },
      "assets/index-aaa.js": { type: "chunk", isEntry: true, facadeModuleId: "/repo/src/browser/index.html", imports: ["assets/shared-bbb.js"] },
      "assets/shared-bbb.js": { type: "chunk" },
      "assets/main-ccc.js": { type: "chunk", facadeModuleId: "/repo/web/src/main.tsx" },
      "assets/note-editor-ddd.js": {
        type: "chunk",
        facadeModuleId: "/repo/web/src/editor/note-editor.tsx",
        viteMetadata: { importedAssets: new Set(["assets/KaTeX_Main-Regular-xxx.woff2"]) },
      },
      "assets/canvas-excalidraw-eee.js": { type: "chunk", facadeModuleId: "/repo/web/src/editor/canvas-excalidraw.tsx" },
      "assets/pdf-fff.js": { type: "chunk", facadeModuleId: "/repo/node_modules/pdfjs-dist/build/pdf.mjs" },
      "assets/lang-py-ppp.js": { type: "chunk", facadeModuleId: "/repo/node_modules/@codemirror/lang-python/dist/index.js" },
      "assets/optional-mermaid-zzz.js": { type: "chunk", facadeModuleId: "/repo/node_modules/mermaid/dist/mermaid.js" },
      "assets/deck-skin-ggg.webp": { type: "asset", originalFileNames: ["web/src/assets/deck-skins/night-sky.webp"], source: new Uint8Array([1]) },
      "assets/deck-icon-hhh.webp": { type: "asset", originalFileNames: ["web/src/assets/deck-icons/math.webp"], source: new Uint8Array([2]) },
      "assets/worker-iii.js": {
        type: "asset",
        source: 'import("./worker-core-jjj.js");new URL("./emscripten-module-lll.wasm", import.meta.url);',
      },
      "assets/worker-core-jjj.js": { type: "asset", source: 'new URL("./sqlite3-mmm.wasm", import.meta.url);' },
      "assets/emscripten-module-lll.wasm": { type: "asset", source: new Uint8Array([0, 97, 115, 109]) },
      "assets/sqlite3-mmm.wasm": { type: "asset", source: new Uint8Array([0, 97, 115, 109]) },
      "kit/kit.js": { type: "asset", source: "export const kitV = 1;" },
    };

    const precache = collectPrecacheAssets(bundle, "/app");
    assert.ok(precache.includes("/app/assets/index-aaa.js"));
    assert.ok(precache.includes("/app/assets/main-ccc.js"));
    assert.ok(precache.includes("/app/assets/deck-icon-hhh.webp"));
    assert.ok(precache.includes("/app/assets/sqlite3-mmm.wasm"));
    assert.ok(precache.includes("/app/assets/deck-skin-ggg.webp"), "deck-skins remain precached for offline Covers view");
    assert.ok(precache.includes("/app/assets/emscripten-module-lll.wasm"), "QuickJS WASM remains precached for offline programmable card types");
    assert.ok(precache.includes("/app/assets/note-editor-ddd.js"), "note-editor stays precached for first-time offline Notebook opens");
    assert.ok(precache.includes("/app/assets/KaTeX_Main-Regular-xxx.woff2"), "KaTeX woff2 fonts stay precached for offline math");
    assert.ok(precache.includes("/app/assets/canvas-excalidraw-eee.js"), "excalidraw stays precached for offline canvas opens");
    assert.ok(precache.includes("/app/assets/pdf-fff.js"), "pdfjs stays precached for offline PDF opens");
    assert.ok(precache.includes("/app/assets/lang-py-ppp.js"), "CodeMirror language parsers stay precached for offline code blocks");
    assert.equal(precache.includes("/app/assets/optional-mermaid-zzz.js"), false, "optional diagram tools stay out of blocking PRECACHE");

    const template = readFileSync(new URL("../src/browser/sw.js", import.meta.url), "utf8");
    const sw1 = renderServiceWorker(template, "/app", bundle);
    const sw2 = renderServiceWorker(template, "/app", {
      ...bundle,
      "kit/kit.js": { type: "asset", source: "export const kitV = 2;" },
    });

    assert.ok(sw1.includes('"/app/kit/kit.js"'), "rendered SW must precache /app/kit/kit.js");
    assert.notEqual(
      sw1.match(/const CACHE = "([^"]+)"/)?.[1],
      sw2.match(/const CACHE = "([^"]+)"/)?.[1],
      "changing kit/kit.js must change buildId",
    );

    // Run rendered SW in VM and verify install caches kit/kit.js + built() caches /kit/, /etude-widgets/, and runtime /assets/.
    const store = new Map<string, Map<string, Response>>();
    const listeners = new Map<string, (ev: any) => void>();
    const addAllRequests: (string | Request)[] = [];
    let online = true;

    const makeCache = (name: string) => {
      if (!store.has(name)) store.set(name, new Map());
      const map = store.get(name)!;
      return {
        async addAll(urls: (string | Request)[]) {
          for (const entry of urls) {
            addAllRequests.push(entry);
            const u = typeof entry === "string" ? entry : new URL(entry.url).pathname;
            map.set(u, new Response(`cached:${u}`, { headers: { "content-type": "text/javascript" } }));
          }
        },
        async match(req: string | Request) {
          const key = typeof req === "string" ? req : new URL(req.url).pathname;
          return map.get(key) ?? undefined;
        },
        async put(req: string | Request, res: Response) {
          const key = typeof req === "string" ? req : new URL(req.url).pathname;
          map.set(key, res);
        },
        async delete(req: string | Request) {
          const key = typeof req === "string" ? req : new URL(req.url).pathname;
          return map.delete(key);
        },
      };
    };

    const swGlobal: any = {
      location: { origin: "https://etude.study", href: "https://etude.study/app/sw.js" },
      fetch: async (req: string | Request) => {
        if (!online) throw new TypeError("offline");
        const pathname = typeof req === "string" ? req : new URL(req.url).pathname;
        if (pathname === "/app/") return new Response('<script type="module" src="/app/assets/index-aaa.js"></script>');
        return new Response(`net:${pathname}`, { status: 200, headers: { "content-type": "text/javascript" } });
      },
      Request,
      URL,
      Response,
      addEventListener: (name: string, fn: (ev: any) => void) => listeners.set(name, fn),
      skipWaiting: () => {},
      clients: { matchAll: async () => [], claim: async () => {} },
      caches: {
        open: async (name: string) => makeCache(name),
        keys: async () => [...store.keys()],
        delete: async (name: string) => store.delete(name),
        match: async (req: string | Request) => {
          const key = typeof req === "string" ? req : new URL(req.url).pathname;
          for (const m of store.values()) if (m.has(key)) return m.get(key);
          return undefined;
        },
      },
    };
    swGlobal.self = swGlobal;
    vm.runInNewContext(sw1, swGlobal);

    let installP: Promise<void> = Promise.resolve();
    listeners.get("install")!({ waitUntil: (p: Promise<void>) => (installP = p) });
    await installP;

    const kitAddReq = addAllRequests.find((r) => typeof r !== "string" && new URL(r.url).pathname === "/app/kit/kit.js") as Request | undefined;
    assert.ok(kitAddReq, "kit/kit.js should be fetched as a reload Request during install");
    assert.equal(kitAddReq.cache, "reload");

    const fetchFromSw = async (url: string) => {
      let respP: Promise<Response> | undefined;
      listeners.get("fetch")!({
        request: new Request(url, { method: "GET" }),
        respondWith: (p: Promise<Response>) => (respP = p),
      });
      assert.ok(respP, `SW should handle ${url}`);
      return respP!;
    };

    // Runtime-cached optional assets (/assets/optional-mermaid-zzz.js and /etude-widgets/manim-runtime.js) cache on first fetch.
    const optionalOnline = await fetchFromSw("https://etude.study/app/assets/optional-mermaid-zzz.js");
    assert.equal(await optionalOnline.text(), "net:/app/assets/optional-mermaid-zzz.js");
    const widgetOnline = await fetchFromSw("https://etude.study/app/etude-widgets/manim-runtime.js");
    assert.equal(await widgetOnline.text(), "net:/app/etude-widgets/manim-runtime.js");

    // Go offline: kit/kit.js + pdfjs (precached) AND runtime-cached optional assets + etude-widgets all serve from cache.
    online = false;
    assert.equal(await (await fetchFromSw("https://etude.study/app/kit/kit.js")).text(), "cached:/app/kit/kit.js");
    assert.equal(await (await fetchFromSw("https://etude.study/app/assets/pdf-fff.js")).text(), "cached:/app/assets/pdf-fff.js");
    assert.equal(await (await fetchFromSw("https://etude.study/app/assets/optional-mermaid-zzz.js")).text(), "net:/app/assets/optional-mermaid-zzz.js");
    assert.equal(await (await fetchFromSw("https://etude.study/app/etude-widgets/manim-runtime.js")).text(), "net:/app/etude-widgets/manim-runtime.js");
  });

  it("P1: OPFS VFS falls back to createSyncAccessHandle when createWritable is unavailable (Safari < 26)", async () => {
    const ops: string[] = [];
    let writtenBytes: Uint8Array | null = null;
    // withFolder() retries once with a reopened root on failure, so fail twice to reject the first flush().
    let failWrites = 2;
    const fakeRoot = {
      kind: "directory",
      entries: async function* () {},
      getDirectoryHandle: async () => fakeRoot,
      getFileHandle: async () => ({
        kind: "file",
        // Deliberately omit createWritable to simulate Safari 16-18 Web Worker OPFS handle.
        createSyncAccessHandle: async () => ({
          truncate(size: number) {
            ops.push(`truncate:${size}`);
          },
          write(buf: ArrayBufferView, opts?: { at?: number }) {
            ops.push(`write:${opts?.at ?? -1}`);
            if (failWrites > 0) {
              failWrites--;
              throw new Error("transient io error");
            }
            writtenBytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength).slice();
            return buf.byteLength;
          },
          flush() {
            ops.push("flush");
          },
          close() {
            ops.push("close");
          },
        }),
      }),
    } as unknown as FileSystemDirectoryHandle;

    const mountPrefix = `/safari-vfs-test-${Date.now()}`;
    await vfs.mountOpfs(mountPrefix, { root: async () => fakeRoot });
    vfs.writeFileSync(`${mountPrefix}/hello.txt`, "safari-ok");

    // First flush fails inside write() (initial + reopen retry) — must close SyncAccessHandle every time and retain dirty entry.
    await assert.rejects(() => vfs.flush(), /transient io error/);
    assert.deepEqual(ops, ["truncate:0", "write:0", "close", "truncate:0", "write:0", "close"]);

    // Second flush succeeds cleanly.
    ops.length = 0;
    await vfs.flush();
    assert.deepEqual(ops, ["truncate:0", "write:0", "flush", "close"]);
    assert.equal(new TextDecoder().decode(writtenBytes!), "safari-ok");
  });

  it("P1 & P2: worker-core restore validates etude-backup.json + PRAGMA quick_check before touching OPFS, and persist releases OPFS pool", async () => {
    const tmp = makeTempDir("etude-worker-restore-");
    try {
      // Build a real valid Etude SQLite DB bytes image + a corrupted image.
      const validEtude = await Etude.open(join(tmp.dir, "valid.db"), { home: tmp.dir });
      for (let i = 0; i < 20; i++) {
        validEtude.upsertItem({ id: `bk-${i}`, type: "basic", deck: "Backup", fields: { front: `Q${i} ${"z".repeat(200)}`, back: `A${i}` } });
      }
      validEtude.db.sql.exec("PRAGMA journal_mode = DELETE;");
      validEtude.close();
      const validDbBytes = readFileSync(join(tmp.dir, "valid.db"));

      // Corrupt a page inside the valid SQLite image so header stays SQLite magic 3 but PRAGMA quick_check fails.
      const corruptDbBytes = new Uint8Array(validDbBytes);
      assert.ok(corruptDbBytes.length > 8192);
      for (let i = 4096; i < 8192; i++) corruptDbBytes[i] = 0xff;

      const bundled = await rolldown({
        input: fileURLToPath(new URL("../src/browser/worker-core.ts", import.meta.url)),
        transform: { define: { "import.meta.env.DEV": "true" } },
        plugins: [{
          name: "test-worker-shims",
          resolveId(id) {
            if (id === "../core/engine.ts" || id === "../server/app.ts" || id === "../core/sql-wasm.ts") return "\0" + id;
          },
          load(id) {
            if (id === "\0../core/engine.ts") return "export const Etude = { open: async () => globalThis.__mockEtude };";
            if (id === "\0../server/app.ts") return "export const createApp = () => ({ fetch: async () => new Response('ok') });";
            if (id === "\0../core/sql-wasm.ts") return "export const createWasmConnection = (...a) => globalThis.__sqlWasm.createWasmConnection(...a); export const importOpfsImage = (...a) => globalThis.__sqlWasm.importOpfsImage(...a); export const releaseOpfsPool = (...a) => globalThis.__sqlWasm.releaseOpfsPool(...a);";
          },
        }],
        external: (id) =>
          !id.startsWith("\0") &&
          !id.endsWith("worker-core.ts") &&
          !id.endsWith("protocol.ts") &&
          !id.endsWith("retryable-boot.ts") &&
          !id.endsWith("backup-zip.ts") &&
          !["../core/engine.ts", "../server/app.ts", "../core/sql-wasm.ts"].includes(id),
      });
      const { output } = await bundled.generate({ format: "cjs", codeSplitting: false });
      await bundled.close();

      let closedCount = 0;
      let importOpfsCalls = 0;
      let releasePoolCalls = 0;
      const posted: any[] = [];
      const selfObj: any = {
        postMessage: (m: any) => posted.push(m),
        addEventListener: () => {},
        onmessage: null,
      };
      const workerExports: any = {};

      const { createWasmConnection } = await import("../src/core/sql-wasm.ts");
      const mockEtude = {
        mediaDir: "/etude/data/media",
        requireAiConsent: false,
        close: () => { closedCount++; },
        db: { sql: { serialize: () => validDbBytes } },
      };

      const ctx = vm.createContext({
        self: selfObj,
        __mockEtude: mockEtude,
        __sqlWasm: {
          createWasmConnection,
          importOpfsImage: async () => { importOpfsCalls++; },
          releaseOpfsPool: async () => { releasePoolCalls++; },
        },
        performance,
        TextDecoder,
        TextEncoder,
        Uint8Array,
        ArrayBuffer,
        AbortController,
        URL,
        Request,
        Response,
        Promise,
        Buffer,
        setTimeout,
        clearTimeout,
        console,
        navigator: { userAgent: "node" },
        exports: workerExports,
        require: (id: string) => {
          if (id.includes("shims/globals") || id.includes("commands")) return {};
          if (id.includes("client.ts")) return { checkWireValue: () => {} };
          if (id.includes("shims/vfs")) {
            return {
              allReady: async () => {},
              existsSync: () => false,
              filesUnder: () => [],
              flush: async () => {},
              mkdirSync: () => {},
              mountOpfs: async () => {},
              readFileSync: () => "",
              ready: async () => {},
              rmSync: () => {},
              takeMissed: () => [],
              writeFileSync: () => {},
            };
          }
          if (id === "fflate") return { zipSync, unzipSync };
          if (id === "buffer") return { Buffer };
          if (id.includes("traffic-core")) return { isAutomatedBrowser: () => true };
          if (id.includes("env-names")) return { keyNameProblem: () => null };
          return {};
        },
      });
      new vm.Script(output[0].code).runInContext(ctx);
      workerExports.start([]);

      const rpc = (msg: any) =>
        new Promise<any>((resolve) => {
          const before = posted.length;
          selfObj.onmessage({ data: msg });
          const poll = () => {
            const hit = posted.slice(before).find((m) => m.id === msg.id);
            if (hit) resolve(hit);
            else setTimeout(poll, 5);
          };
          poll();
        });

      // Wait for boot
      const bootRes = await rpc({ id: 1, method: "_boot", args: [] });
      assert.equal(bootRes.ok, true);

      // 1. Unsupported backup version rejected BEFORE closing or overwriting OPFS DB
      const badVersionZip = zipSync({
        "etude-backup.json": new TextEncoder().encode(JSON.stringify({ etudeBackup: 2 })),
        "etude.db": validDbBytes,
      });
      const rBadVer = await rpc({ id: 2, method: "_restore", args: [badVersionZip] });
      assert.equal(rBadVer.ok, false);
      assert.match(rBadVer.error, /backup version is not supported/i);
      assert.equal(closedCount, 0);
      assert.equal(importOpfsCalls, 0);

      // 2. Corrupt JSON manifest rejected BEFORE closing or overwriting OPFS DB
      const badJsonZip = zipSync({
        "etude-backup.json": new TextEncoder().encode("{broken json"),
        "etude.db": validDbBytes,
      });
      const rBadJson = await rpc({ id: 3, method: "_restore", args: [badJsonZip] });
      assert.equal(rBadJson.ok, false);
      assert.match(rBadJson.error, /unreadable etude-backup\.json/i);
      assert.equal(closedCount, 0);
      assert.equal(importOpfsCalls, 0);

      // 3. Corrupted SQLite database fails PRAGMA quick_check BEFORE closing or overwriting OPFS DB
      const corruptZip = zipSync({
        "etude-backup.json": new TextEncoder().encode(JSON.stringify({ etudeBackup: 1 })),
        "etude.db": corruptDbBytes,
      });
      const rCorrupt = await rpc({ id: 4, method: "_restore", args: [corruptZip] });
      assert.equal(rCorrupt.ok, false);
      assert.match(rCorrupt.error, /corrupted|malformed|quick_check/i);
      assert.equal(closedCount, 0);
      assert.equal(importOpfsCalls, 0);

      // 4. Handoff persist() keeps DB open in case checkDrafts() blocks transfer; _release closes DB and releases OPFS pool
      const rHandoff = await rpc({ id: 5, method: "_flush", args: [], handoff: true });
      assert.equal(rHandoff.ok, true);
      assert.equal(closedCount, 0);
      const rRelease = await rpc({ id: 55, method: "_release", args: [] });
      assert.equal(rRelease.ok, true);
      assert.equal(closedCount, 1);
      assert.equal(releasePoolCalls, 1);

      // 5. Reboot cleanly after persist() and verify valid backup restores
      const rValid = await rpc({
        id: 6,
        method: "_restore",
        args: [
          zipSync({
            "etude-backup.json": new TextEncoder().encode(JSON.stringify({ etudeBackup: 1 })),
            "etude.db": validDbBytes,
          }),
        ],
      });
      assert.equal(rValid.ok, true);
      assert.equal(importOpfsCalls, 1);
    } finally {
      tmp.cleanup();
    }
  });

  it("P1: CloudTransport retries transient 502/503/504, and SyncClient breaks 401 token deadlocks/shadowing while keeping vk and wrapping protect/unprotect in tx", async () => {
    const tmp = makeTempDir("etude-sync-401-");
    let hits = 0;
    let mode: "503-then-ok" | "401-expired" | "401-shadow" | "401-second-factor" | "ok" = "503-then-ok";
    const seenTokens: string[] = [];

    const server = createServer((req, res) => {
      hits++;
      const auth = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
      if (auth) seenTokens.push(auth);
      if (mode === "503-then-ok" && hits <= 2) {
        res.writeHead(503, { "Content-Type": "text/plain", "Retry-After": "0" });
        res.end("upstream unavailable");
        return;
      }
      if (mode === "401-expired") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { code: "token_expired", message: "session expired" } }));
        return;
      }
      if (mode === "401-shadow") {
        if (auth === "dead-sync-tok") {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { code: "invalid_token", message: "revoked" } }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ hasKeys: false, mode: null }));
        return;
      }
      if (mode === "401-second-factor") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { code: "second_factor_required", message: "2fa", ticket: "t1", methods: ["totp"] } }));
        return;
      }
      if (req.url === "/v1/server") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ sync: { withoutPassword: true } }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, hasKeys: false }));
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const baseUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;

    try {
      // 1. CloudTransport retries transient 503 and succeeds
      const ct = new CloudTransport(baseUrl, "tok-retry");
      const r = await ct.request("/v1/vault");
      assert.equal(r.status, 200);
      assert.equal(hits, 3);

      // 2. SyncClient with shared account token + vk: 401 token_expired clears shared token & keeps vk
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      try {
        const s = syncFor(e);
        s.setup({ server: baseUrl });
        accountFor(e).adopt(baseUrl, "shared-tok", { id: "acc-1", email: "user@example.test", device: { id: "dev-1" } });
        const dev = e.db.get<{ device: string }>("SELECT device FROM sync_control WHERE id=1")!.device;
        mkdirSync(join(tmp.dir, "sync"), { recursive: true });
        const secPath = join(tmp.dir, "sync", `${dev}.json`);
        writeFileSync(secPath, JSON.stringify({ vk: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" }), { mode: 0o600 });

        assert.equal(s.status().signedIn, true);
        assert.equal(s.status().unlocked, true);

        mode = "401-expired";
        await s.probe();
        assert.equal(s.status().signedIn, false, "401 token_expired must clear shared account token");
        assert.equal(s.status().unlocked, true, "vk MUST be preserved across 401 token clear");
        assert.equal(accountFor(e).tokenFor(baseUrl), undefined);

        // auto() must not keep hammering the server once signedIn is false
        const hitsBeforeAuto = hits;
        await s.auto();
        assert.equal(hits, hitsBeforeAuto);

        // 3. Token shadowing: stale sync/<device>.json token shadows newer account token -> 401 strips dead sync token and falls through to fresh account token
        accountFor(e).adopt(baseUrl, "fresh-acct-tok", { id: "acc-1", email: "user@example.test", device: { id: "dev-1" } });
        writeFileSync(secPath, JSON.stringify({ token: "dead-sync-tok", vk: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" }), { mode: 0o600 });
        mode = "401-shadow";
        await s.probe();
        assert.equal(s.status().signedIn, true, "fresh account token must remain active after dead sync token is stripped");
        assert.equal(s.status().unlocked, true, "vk must stay intact");
        assert.equal(accountFor(e).tokenFor(baseUrl), "fresh-acct-tok");
        const savedSec = JSON.parse(readFileSync(secPath, "utf8")) as Record<string, unknown>;
        assert.equal("token" in savedSec, false);
        assert.equal(savedSec.vk, "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=");

        // Subsequent probe succeeds with the fresh account token
        await s.probe();
        assert.equal(seenTokens.at(-1), "fresh-acct-tok");

        // 4. Non-auth 401 (second_factor_required) must NOT clear token
        mode = "401-second-factor";
        await s.probe();
        assert.equal(s.status().signedIn, true);
        assert.equal(accountFor(e).tokenFor(baseUrl), "fresh-acct-tok");
      } finally {
        e.close();
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      tmp.cleanup();
    }
  });

  it("P1 Perf: CourseStore.list() strips heavy blocks & deck items while preserving get(id), migrates bytes column, and courseFallbackGlyph handles nullish names", async () => {
    const tmp = makeTempDir("etude-courses-perf-");
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      try {
        const store = coursesFor(e);
        const hugeMarkdown = "x".repeat(60_000);
        const manifest: CourseV2Manifest = {
          etude: "course/2",
          id: "perf-course",
          name: "Perf Course",
          version: "1.0.0",
          subject: "Physics",
          level: "Intro",
          estimatedMinutes: 45,
          units: [
            {
              id: "u1",
              number: 1,
              title: "Unit 1",
              summary: "Summary",
              lessons: [
                {
                  id: "l1",
                  title: "Lesson 1",
                  minutes: 20,
                  blocks: [{ type: "markdown", body: hugeMarkdown }],
                },
                {
                  id: "l2",
                  title: "Lesson 2",
                  minutes: 25,
                  blocks: [{ type: "markdown", body: hugeMarkdown }],
                },
              ],
            },
          ],
          decks: [
            {
              id: "d1",
              deckName: "Perf::Unit 1",
              title: "Unit 1 Quiz",
              description: "Quiz cards",
              pack: {
                etude: "pack/1",
                decks: [{ name: "Perf::Unit 1" }],
                items: Array.from({ length: 40 }, (_, i) => ({
                  id: `item-${i}`,
                  type: "basic",
                  deck: "Perf::Unit 1",
                  fields: { front: `Question ${i} ${"y".repeat(500)}`, back: `Answer ${i}` },
                })),
              },
            },
          ],
        };
        const mediaBytes = new Uint8Array(1024).fill(7);
        store.install({
          manifest,
          html: "",
          media: [{ name: "cover.webp", mime: "image/webp", data: mediaBytes }],
        });

        const listed = store.list();
        assert.equal(listed.length, 1);
        const summary = listed[0];
        assert.equal(summary.bytes, 1024);
        assert.equal(summary.manifest.etude, "course/2");
        if (summary.manifest.etude === "course/2") {
          assert.equal(summary.manifest.units.length, 1);
          assert.equal(summary.manifest.units[0].lessons.length, 2);
          assert.equal(summary.manifest.units[0].lessons[0].title, "Lesson 1");
          assert.deepEqual(summary.manifest.units[0].lessons[0].blocks, []);
          assert.equal(summary.manifest.decks?.length, 1);
          assert.deepEqual(summary.manifest.decks?.[0].pack.items, []);
        }
        assert.ok(JSON.stringify(summary).length < 4_000, "list() summary payload should be tiny");

        const full = store.get("perf-course")!;
        assert.ok(full);
        assert.equal(full.bytes, 1024);
        if (full.manifest.etude === "course/2") {
          assert.equal(full.manifest.units[0].lessons[0].blocks.length, 1);
          assert.equal(full.manifest.decks?.[0].pack.items.length, 40);
        }
        assert.ok(JSON.stringify(full).length > 120_000);

        // Null-guard check on courseFallbackGlyph
        const cardsSrc = readFileSync(new URL("../web/src/pages/courses-cards.tsx", import.meta.url), "utf8");
        const fnMatch = cardsSrc.match(/export function courseFallbackGlyph[\s\S]*?\n\}/);
        assert.ok(fnMatch);
        const glyph = new Function(
          fnMatch[0].replace(/^export function courseFallbackGlyph\([^)]*\): string/, "return function courseFallbackGlyph(icon, name)"),
        )() as (icon: string | undefined, name: string | null | undefined) => string;
        assert.equal(glyph(undefined, null), "C");
        assert.equal(glyph(undefined, undefined), "C");
        assert.equal(glyph("", "   "), "C");
        assert.equal(glyph(undefined, "calculus"), "C");
        assert.equal(glyph("∑", null), "∑");
      } finally {
        e.close();
      }
    } finally {
      tmp.cleanup();
    }
  });

  it("P1 Perf: cold /start boot modules keep heavy libs lazy and background pollers/SSE pause when document.hidden", () => {
    const desktopNotes = readFileSync(new URL("../web/src/components/desktop-notes.tsx", import.meta.url), "utf8");
    const homeShelf = readFileSync(new URL("../web/src/components/home-shelf.tsx", import.meta.url), "utf8");
    const noteStart = readFileSync(new URL("../web/src/components/note-start.tsx", import.meta.url), "utf8");
    const holidaySnow = readFileSync(new URL("../web/src/components/holiday-snow.tsx", import.meta.url), "utf8");
    const appSrc = readFileSync(new URL("../web/src/App.tsx", import.meta.url), "utf8");
    const mainSrc = readFileSync(new URL("../web/src/main.tsx", import.meta.url), "utf8");
    const lazyPages = readFileSync(new URL("../web/src/lib/lazy-pages.ts", import.meta.url), "utf8");
    const liveReload = readFileSync(new URL("../web/src/lib/live-reload.ts", import.meta.url), "utf8");
    const syncCoord = readFileSync(new URL("../web/src/components/sync-coordinator.tsx", import.meta.url), "utf8");
    const agentGraphApi = readFileSync(new URL("../web/src/lib/agent-graph-api.ts", import.meta.url), "utf8");
    const agentGraphStream = readFileSync(new URL("../web/src/lib/agent-graph-stream.ts", import.meta.url), "utf8");

    assert.doesNotMatch(desktopNotes, /from ["']\.\/note-start["']|from ["']@\/pages\/notes\/helpers["']/);
    assert.match(desktopNotes, /from ["']@\/components\/note-preview-utils["']/);
    assert.match(homeShelf, /from ["']@\/components\/note-preview-utils["']/);
    assert.doesNotMatch(noteStart, /^import\s+katex\b|^import\s+["']katex\/dist\/katex\.min\.css["']|^import\s+\{[^}]*highlight[^}]*\}\s+from\s+["']@\/editor\/highlight["']|^import\s+\{[^}]*fileLanguage[^}]*\}\s+from\s+["']@\/editor\/file-editor["']|^import\s+\{[^}]*CanvasPreview[^}]*\}\s+from\s+["']@\/editor\/note-canvas["']|^import\s+\{[^}]*pdfFirstPage[^}]*\}\s+from\s+["']@\/editor\/note-embed["']/m);
    assert.doesNotMatch(holidaySnow, /from ["'][^"']*(?:settings-ui|toggle-group|radix|sonner)/);
    assert.match(appSrc, /import\s+\{\s*HolidaySnow\s*\}\s+from\s+["']@\/components\/holiday-snow["']/);
    assert.doesNotMatch(mainSrc, /^import\s+\{\s*startStoreKit\s*\}\s+from\s+["']@\/lib\/storekit["']/m);
    assert.match(mainSrc, /import\(["']@\/lib\/storekit["']\)/);
    assert.match(lazyPages, /3_000/);
    assert.match(liveReload, /document\.hidden/);
    assert.match(syncCoord, /document\.hidden/);
    assert.match(agentGraphApi, /from\s+["']@\/lib\/agent-graph-stream["']/);
    assert.match(agentGraphStream, /if\s*\(document\.hidden\)/);
  });

  it("P2: storageProblem handles NotAllowedError & QuotaExceededError, and client.ts broadcasts handoff-blocked to waiting tab cover", async (t) => {
    const errWith = (name: string) => Object.assign(new Error(name), { name });
    assert.equal(await storageProblem({ getDirectory: async () => { throw errWith("NotAllowedError"); } }), "blocked");
    assert.equal(await storageProblem({ getDirectory: async () => { throw errWith("QuotaExceededError"); } }), "unavailable");

    // Two-tab handoff-blocked BroadcastChannel feedback test on real client.ts
    const bundle = await rolldown({
      input: fileURLToPath(new URL("../src/browser/client.ts", import.meta.url)),
      external: ["./native-chatgpt.ts"],
      transform: { define: { "import.meta.url": '"https://example.test/"', "import.meta.env.BASE_URL": '"/"' } },
    });
    const { output } = await bundle.generate({ format: "cjs" });
    await bundle.close();
    const startScript = new vm.Script(output[0].code + "\nexports.startCore()");

    const channels = new Set<any>();
    class Channel {
      onmessage?: (ev: { data: string }) => void;
      constructor() { channels.add(this); }
      postMessage(data: string) {
        for (const other of channels) if (other !== this) other.onmessage?.({ data });
      }
      close() { channels.delete(this); }
    }
    let held = false;
    const queue: (() => void)[] = [];
    const locks = {
      request(_name: string, options: any, grant?: any) {
        const take = typeof options === "function" ? options : grant;
        if (held && typeof options !== "function" && options.ifAvailable) return Promise.resolve(take(null));
        return new Promise<void>((resolve, reject) => {
          const acq = () => {
            held = true;
            Promise.resolve(take({ name: "etude-collection" })).then(resolve, reject).finally(() => {
              held = false;
              queue.shift()?.();
            });
          };
          if (held) queue.push(acq);
          else acq();
        });
      },
    };
    class MockWorker {
      onmessage?: (ev: any) => void;
      postMessage() {}
      terminate() {}
    }
    const mkTab = () => {
      const dom = new JSDOM("<body/>", { url: "https://example.test/" });
      t.after(() => dom.window.close());
      const ctx = vm.createContext({
        document: dom.window.document,
        navigator: { locks },
        location: dom.window.location,
        Blob,
        Uint8Array,
        ArrayBuffer,
        Date,
        Worker: MockWorker,
        BroadcastChannel: Channel,
        URL,
        Request,
        Response,
        ReadableStream,
        setTimeout,
        clearTimeout,
        DOMException,
        AbortController,
        console: { warn: () => {} },
        exports: {},
        require: () => ({ nativeError: String }),
      });
      return { core: startScript.runInContext(ctx), doc: dom.window.document };
    };

    const tick = () => new Promise<void>((r) => setImmediate(r));
    const a = mkTab();
    await tick();
    const b = mkTab();
    await tick();

    // Register a dirty draft barrier on Tab A that blocks handoff
    a.core.registerBeforeHandoff(() => ({ ok: false, status: "pending", error: new Error("unsaved draft") }));

    // Tab B clicks "Use it here"
    b.doc.querySelector("button")!.click();
    await tick();
    await tick();

    assert.equal(a.core.state, "blocked");
    const statusEl = b.doc.querySelector<HTMLElement>("[data-etude-handoff-status]");
    assert.ok(statusEl, "waiting tab cover must render a handoff status element");
    assert.match(statusEl.textContent ?? "", /unsaved changes/i);
  });
});
