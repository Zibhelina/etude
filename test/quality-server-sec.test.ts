import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { gunzipSync } from "node:zlib";
import { Hono } from "hono";
import { JSDOM } from "jsdom";
import { rolldown } from "rolldown";
import { AcpConnection } from "../src/core/acp.ts";
import { agentFor } from "../src/core/agent.ts";
import { agentRefusal, mcpRefusal } from "../src/core/agent-guard.ts";
import { Etude } from "../src/core/engine.ts";
import { transcribeGemini, transcribeMultipart, transcribeOpenRouter, transcribeVoxtype } from "../src/core/speech-providers.ts";
import { createSpeech } from "../src/core/speech.ts";
import { createApp, nativeAppRoute, readUpTo } from "../src/server/app.ts";
import { cardFrame } from "../src/server/frame.ts";
import { body, MAX_JSON_BYTES } from "../src/server/http.ts";
import { COMMANDS } from "../src/cli/registry.ts";
import "../src/cli/commands/index.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const load = (path: string): Promise<any> => import(new URL(`../${path}`, import.meta.url).href);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function scratch(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "etude-server-sec-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function server(t: TestContext, opts: Parameters<typeof createApp>[1] = {}) {
  const dir = mkdtempSync(join(tmpdir(), "etude-server-sec-"));
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const app = createApp(e, opts);
  const send = async (method: string, path: string, data?: unknown, headers: Record<string, string> = {}) =>
    app.request(path, { method, headers: { "content-type": "application/json", ...headers }, body: data === undefined ? undefined : JSON.stringify(data) });
  return { dir, e, app, send };
}

/** A symlink, or false where this account can't make one (Windows without developer mode). */
function link(target: string, path: string, type: "file" | "dir" = "file") {
  try {
    symlinkSync(target, path, type);
    return true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------ gzip (P1-1, P2-2)

test("the gzip cache never keeps a private response for someone else", async (t) => {
  const { e, app } = await server(t);
  const basic = e.type("basic");
  e.saveType({ ...basic, id: "mine", name: "Mine", template: { ...basic.template, css: "p { color: red }\n".repeat(1000) } });
  const version = encodeURIComponent(e.type("mine").updated!);
  const frame = async (host: string) => {
    const res = await app.request(`http://${host}/frame/mine?v=${version}`, { headers: { host, "accept-encoding": "gzip" } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("cache-control") ?? "", /private/);
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.equal(res.headers.get("content-encoding"), "gzip");
    return gunzipSync(bytes).toString();
  };
  assert.match(await frame("localhost:4001"), /localhost:4001/);
  const second = await frame("127.0.0.1:4002");
  assert.match(second, /127\.0\.0\.1:4002/);
  assert.doesNotMatch(second, /localhost:4001/);
});

test("a body over the gzip limit streams through without being held in memory", async () => {
  const chunk = new Uint8Array(1000).fill(7);
  let pulled = 0;
  let cancelled = false;
  const source = () => new ReadableStream<Uint8Array>({
    pull(c) {
      if (pulled++ < 100) c.enqueue(chunk);
      else c.close();
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  const big = await readUpTo(source(), 5000);
  assert.ok(big instanceof ReadableStream);
  assert.ok(pulled <= 7, `read ${pulled} chunks before giving up`);
  assert.equal((await new Response(big).arrayBuffer()).byteLength, 100_000);
  pulled = 95;
  const small = await readUpTo(source(), 5000);
  assert.ok(small instanceof Uint8Array);
  assert.deepEqual([small.byteLength, small[4999]], [5000, 7]);
  pulled = 0;
  await ((await readUpTo(source(), 5000)) as ReadableStream).cancel();
  assert.ok(cancelled);
});

// ------------------------------------------------------------------ files (P1-2)

test("media, web and kit files never leave their folders through a symlink", async (t) => {
  const outside = scratch(t);
  writeFileSync(join(outside, "secret.js"), "secret");
  const web = scratch(t), kit = scratch(t);
  writeFileSync(join(web, "index.html"), "<!doctype html><title>app</title>");
  writeFileSync(join(web, "ok.js"), "ok()");
  writeFileSync(join(kit, "kit.js"), "kit()");
  const { e, app } = await server(t, { webDist: web, kitDir: kit });
  mkdirSync(e.mediaDir, { recursive: true });
  writeFileSync(join(e.mediaDir, "real.txt"), "real");
  if (!link(join(outside, "secret.js"), join(e.mediaDir, "out.js")) || !link(outside, join(e.mediaDir, "dir"), "dir")) return t.skip("no symlinks here");
  link(join(outside, "secret.js"), join(web, "out.js"));
  link(join(outside, "secret.js"), join(kit, "out.js"));
  link(join(e.mediaDir, "real.txt"), join(e.mediaDir, "alias.txt"));
  for (const path of ["/media/out.js", "/media/dir/secret.js", "/runtime/kit/out.js"]) assert.equal((await app.request(path)).status, 404, path);
  assert.doesNotMatch(await (await app.request("/out.js")).text(), /secret/);
  assert.equal(await (await app.request("/media/real.txt")).text(), "real");
  assert.equal(await (await app.request("/media/alias.txt")).text(), "real", "a link that stays inside still works");
  assert.equal(await (await app.request("/ok.js")).text(), "ok()");
  assert.equal(await (await app.request("/runtime/kit/kit.js")).text(), "kit()");
});

// ------------------------------------------------------------------ guard (P1-3, P1-4, P1-9)

test("every command that names an output is refused to Ask and to MCP", (t) => {
  const attachmentDir = scratch(t);
  const target = join(scratch(t), "out.json");
  const both = (name: string, values: Record<string, any>, named: Record<string, any> = {}) => {
    const cmd = COMMANDS.find((c) => c.name === name);
    assert.ok(cmd, name);
    return [agentRefusal({ cmd, values, named, attachmentDir }), mcpRefusal(cmd, values, named)];
  };
  let checked = 0;
  for (const cmd of COMMANDS) {
    for (const flag of cmd.flags ?? []) {
      if (!["out", "output"].includes(flag.name) || flag.type === "boolean") continue;
      checked++;
      for (const why of both(cmd.name, { [flag.name]: target })) assert.ok(why, `${cmd.name} --${flag.name}`);
    }
    if (cmd.name.startsWith("folder ")) continue;
    for (const arg of cmd.args ?? []) {
      if (arg.name !== "dest") continue;
      checked++;
      for (const why of both(cmd.name, {}, { dest: target })) assert.ok(why, `${cmd.name} <dest>`);
    }
  }
  assert.ok(checked >= 10, `only ${checked} outputs found`);
  for (const name of ["db backup", "type new", "type export", "scheduler export", "market index", "feedback send", "telemetry internal", "telemetry reset-id"]) {
    for (const why of both(name, {})) assert.ok(why, name);
  }
  for (const why of both("pack new", {}, { file: target })) assert.ok(why);
  // Printing the result and reading the state stay allowed.
  assert.deepEqual(both("pack export", {}), [null, null]);
  assert.deepEqual(both("type export", { json: true }, { id: "basic" }), [null, null]);
  assert.deepEqual(both("telemetry status", {}), [null, null]);
});

test("a media: prefix doesn't hide a local picture from the guard", (t) => {
  const attachmentDir = scratch(t);
  const picture = join(scratch(t), "private.png");
  writeFileSync(picture, "x");
  const attached = join(attachmentDir, "mine.png");
  writeFileSync(attached, "x");
  const refusals = (name: string, value: string) => {
    const cmd = COMMANDS.find((c) => c.name === name)!;
    return { ask: agentRefusal({ cmd, values: {}, named: { value }, attachmentDir }), mcp: mcpRefusal(cmd, {}, { value }) };
  };
  for (const value of [`image:media:${picture}`, `image:${picture}`]) {
    const r = refusals("settings banner set", value);
    assert.ok(r.ask && r.mcp, value);
  }
  const avatar = refusals("settings avatar set", `photo:${picture}`);
  assert.ok(avatar.ask && avatar.mcp);
  assert.equal(refusals("settings banner set", `image:media:${attached}`).ask, null);
  assert.deepEqual(refusals("settings banner set", "image:media:files/abc.png"), { ask: null, mcp: null });
});

// ------------------------------------------------------------------ Electron (P1-5, P2-4, P2-6)

test("the engine is recognized under every name for this computer, but only its own address is trusted", async () => {
  const { Engine } = await load("desktop/engine.ts");
  const engine = new Engine("http://127.0.0.1:4999", "t", "db", "1", null);
  for (const url of [
    "http://127.0.0.1:4999", "http://127.0.0.1:4999/api/x", "http://localhost:4999/", "HTTP://LOCALHOST:4999/", "http://localhost.:4999/",
    "http://[::1]:4999/", "http://app.localhost:4999/", "http://127.1:4999/", "http://2130706433:4999/", "http://127.9.9.9:4999/",
    "http://0.0.0.0:4999/", "http://[::ffff:127.0.0.1]:4999/", "ws://localhost:4999/api/ws",
  ]) assert.equal(engine.contains(url), true, url);
  for (const url of ["http://localhost:4998/", "http://localhost/", "http://example.com:4999/", "http://localhost.example.com:4999/", "file:///x", "nonsense", ""]) assert.equal(engine.contains(url), false, url);
  assert.equal(engine.owns("http://127.0.0.1:4999/notes"), true);
  for (const url of ["http://localhost:4999/", "http://[::1]:4999/", "http://127.0.0.1:49990/", "http://127.0.0.1:4999.example.com/"]) assert.equal(engine.owns(url), false, url);
  const remote = new Engine("https://host.example.ts.net", null, "db", "1", null);
  assert.equal(remote.contains("https://host.example.ts.net:443/api"), true);
  assert.equal(remote.contains("https://localhost/"), false);
});

test("stopping the engine waits for it to exit, but not forever", async () => {
  const { Engine } = await load("desktop/engine.ts");
  const child = Object.assign(new EventEmitter(), { killed: 0, kill() { this.killed++; } });
  const engine = new Engine("http://127.0.0.1:4999", "t", "db", "1", child);
  let stopped = false;
  const stopping = engine.stop().then(() => (stopped = true));
  await pause(5);
  assert.deepEqual([child.killed, stopped], [1, false]);
  child.emit("exit", 0);
  await stopping;
  await engine.stop();
  assert.equal(child.killed, 1, "an exited engine isn't killed again");
  await new Engine("http://127.0.0.1:4999", "t", "db", "1", Object.assign(new EventEmitter(), { kill() {} })).stop(10);
  assert.match(read("desktop/app.ts"), /\.then\(\(\) => stopEngine\(\)\)\s*\.finally\(\(\) => app\.quit\(\)\)/);
});

test("web tabs can't reach the engine with any request, and reload once for the color hint", async (t) => {
  const dir = scratch(t);
  const g = globalThis as any;
  const rules: any = {};
  g.testElectron = {
    app: { getPath: () => dir }, clipboard: {}, Menu: {}, nativeTheme: {}, shell: {}, webContents: { getAllWebContents: () => [] },
    session: { fromPartition: () => ({
      setPermissionRequestHandler() {}, setPermissionCheckHandler() {},
      webRequest: { onBeforeRequest: (f: any) => (rules.before = f), onHeadersReceived: (_: any, f: any) => (rules.headers = f) },
    }) },
  };
  const names = Object.keys(g.testElectron);
  const hooks = registerHooks({
    resolve: (specifier, context, next) => specifier === "electron" && context.parentURL?.includes("/desktop/")
      ? { url: `data:text/javascript,${names.map((n) => `export const ${n} = globalThis.testElectron.${n};`).join("")}`, shortCircuit: true }
      : next(specifier, context),
  });
  t.after(() => { hooks.deregister(); delete g.testElectron; });
  writeFileSync(join(dir, "web-color-hint.json"), JSON.stringify(Array.from({ length: 700 }, (_, i) => `https://s${i}.example`)));
  const { protectWeb } = await load("desktop/web.ts");
  protectWeb((url: string) => url.includes("localhost:4999"));
  for (const resourceType of ["mainFrame", "subFrame", "image", "script", "xhr", "webSocket", "ping", "media"]) {
    for (const [url, cancel] of [["http://localhost:4999/api/x", true], ["https://example.com/", false]] as const) {
      let got: any;
      rules.before({ resourceType, url }, (r: any) => (got = r));
      assert.deepEqual(got, { cancel }, `${resourceType} ${url}`);
    }
  }
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const wc = Object.assign(new EventEmitter(), { reloads: 0, isDestroyed: () => false, reload() { this.reloads++; } });
  for (const url of ["https://one.example/", "https://two.example/"]) {
    rules.headers({ resourceType: "mainFrame", url, webContents: wc, responseHeaders: { "Accept-CH": ["Sec-CH-Prefers-Color-Scheme"] } }, () => {});
  }
  assert.equal(wc.listenerCount("did-stop-loading"), 1);
  wc.emit("did-stop-loading");
  t.mock.timers.tick(2000);
  assert.equal(wc.reloads, 1);
  const kept = JSON.parse(readFileSync(join(dir, "web-color-hint.json"), "utf8"));
  assert.equal(kept.length, 500);
  assert.equal(kept.at(-1), "https://two.example");
});

test("chat files, Market media and encoded paths to them are never app pages", () => {
  const block = /const UNTRUSTED_ENGINE_PREFIXES = \[[\s\S]*?function isUntrustedEnginePath\(url: string\): boolean \{[\s\S]*?\n\}/.exec(read("desktop/app.ts"));
  assert.ok(block);
  const js = block[0].replace("(url: string): boolean", "(url)").replace("let path: string;", "let path;");
  const untrusted = new Function(`${js}\nreturn isUntrustedEnginePath;`)() as (url: string) => boolean;
  const at = (path: string) => untrusted("http://127.0.0.1:4999" + path);
  for (const path of [
    "/api/agent/conversations/c1/shown/3", "/api/agent/conversations/c1/attachments/a/raw", "/api/market/cover/x", "/api/market/media/x",
    "/api/market/coming-soon/x", "/api/market/paid-media/x", "/notes/..%2fmedia%2fx.html", "/notes/%2e%2e/media/x.html", "/notes%5c..%5cmedia%5cx", "/%E0%A4%A",
  ]) assert.equal(at(path), true, path);
  for (const path of ["/", "/notes/abc", "/market", "/api/agent/conversations/c1", "/api/export", "/media/..%2fnotes"]) assert.equal(at(path), false, path);
});

test("Market media is served as data, not as a page", () => {
  const routes = read("src/server/routes-market.ts");
  assert.match(routes, /MEDIA_HEADERS = \{ "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" \}/);
  assert.equal(routes.match(/\.\.\.MEDIA_HEADERS/g)?.length, 4);
});

// ------------------------------------------------------------------ event streams (P1-6)

test("HEAD on an event stream answers without subscribing", async (t) => {
  const { e, app } = await server(t);
  const agent = agentFor(e);
  const conv = agent.createConversation();
  const res = await app.request(`/api/agent/conversations/${conv.id}/tasks/events`, { method: "HEAD" });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /event-stream/);
  assert.equal((await app.request("/api/agent/turns/none/events", { method: "HEAD" })).status, 404);
  t.mock.method(agent, "turnOpen", () => true);
  const subscribe = t.mock.method(agent, "follow", () => () => {});
  assert.equal((await app.request("/api/agent/turns/open/events", { method: "HEAD" })).status, 200);
  await pause(5);
  assert.equal(subscribe.mock.callCount(), 0);
});

// ------------------------------------------------------------------ bad input (P1-7, P2-1, P2-2)

test("a seed that isn't a whole number is refused on every study route", async (t) => {
  const { e, send } = await server(t);
  e.upsertItem({ id: "one", type: "basic", deck: "Sample", fields: { front: "Q", back: "A" } });
  const cardId = e.next({}).card!.cardId;
  for (const seed of [1.5, "x", {}, [], true, 1e30]) {
    for (const path of ["/api/study/submit", "/api/study/record", "/api/watch/grade"]) {
      assert.equal((await send("POST", path, { cardId, seed, answer: "A", rating: 3 })).status, 400, `${path} ${JSON.stringify(seed)}`);
    }
  }
  for (const path of [`/api/study/card/${cardId}`, `/api/watch/card/${cardId}`]) {
    assert.equal((await send("GET", `${path}?seed=NaN`)).status, 400);
    assert.equal((await send("GET", `${path}?seed=7`)).status, 200);
  }
  assert.equal((await send("POST", "/api/study/submit", { cardId, seed: 7, answer: "A" })).status, 200);
});

test("values of the wrong kind get a 400, never a 500 or a saved [object Object]", async (t) => {
  const { e, send } = await server(t);
  e.upsertItem({ id: "one", type: "basic", deck: "Sample", fields: { front: "Q", back: "A" }, tags: ["a"] });
  const note = e.notes.create({ title: "Note" });
  const cases: [string, string, Record<string, unknown>][] = [
    ["PUT", "/api/tags", { tag: {} }], ["PUT", "/api/tags", { tag: "" }], ["PUT", "/api/tags", { tag: "a", instructions: {} }], ["PUT", "/api/tags", { tag: "a", description: 3 }],
    ["POST", "/api/tags/rename", { from: "a" }], ["POST", "/api/tags/rename", { from: [], to: "b" }],
    ["POST", "/api/decks/move", { name: "Sample", index: "NaN" }], ["POST", "/api/decks/move", { name: {}, index: 0 }], ["POST", "/api/decks/move", { name: "Sample", index: 1.5 }],
    ["POST", `/api/notes/${note.id}/move`, { index: "x" }], ["POST", `/api/notes/${note.id}/move`, { index: -1 }], ["POST", `/api/notes/${note.id}/move`, { parentId: {} }],
    ["PATCH", `/api/notes/${note.id}`, { title: {} }], ["POST", "/api/notes", { title: 3 }],
    ["POST", "/api/items/one/preview", { seed: "x" }], ["PUT", "/api/items/one", { type: [{}] }], ["PUT", "/api/presets/one", { name: {} }],
    ["POST", "/api/calendars", { name: {} }], ["POST", "/api/calendar/events", { title: {} }],
  ];
  for (const [method, path, data] of cases) assert.equal((await send(method, path, data)).status, 400, `${method} ${path} ${JSON.stringify(data)}`);
  assert.equal(e.notes.get(note.id).title, "Note");
  assert.equal((await send("PUT", "/api/tags", { tag: "a", instructions: "Be strict" })).status, 200);
  assert.equal((await send("POST", "/api/tags/rename", { from: "a", to: "b" })).status, 200);
  assert.equal((await send("POST", `/api/notes/${note.id}/move`, { parentId: null, index: 0 })).status, 200);
});

test("a JSON body over the limit stops being read and answers 413", async (t) => {
  const { app } = await server(t);
  assert.equal(MAX_JSON_BYTES, 64 * 1024 * 1024);
  let sent = 0;
  const chunk = new Uint8Array(1024 * 1024).fill(32);
  const endless = new ReadableStream<Uint8Array>({ pull(c) { sent++; c.enqueue(chunk); } });
  const res = await app.request("/api/tags", { method: "PUT", headers: { "content-type": "application/json" }, body: endless, duplex: "half" } as RequestInit);
  assert.equal(res.status, 413);
  assert.ok(sent <= 70, `${sent} MiB read`);
  const small = new Hono();
  small.onError((err: any, c) => c.text(err.message, err.status ?? 500));
  small.post("/", async (c) => c.json(await body(c, 20)));
  assert.equal((await small.request("/", { method: "POST", body: JSON.stringify({ a: "x".repeat(40) }) })).status, 413);
  assert.deepEqual(await (await small.request("/", { method: "POST", body: '{"a":"é"}' })).json(), { a: "é" });
});

test("a speech provider that can't be reached is a 502 with a reason", async (t) => {
  const { e } = await server(t);
  const clip = { data: "AAAA", format: "wav" };
  let failure: Error = new TypeError("fetch failed");
  const mocked = t.mock.method(globalThis, "fetch", async () => { throw failure; });
  for (failure of [new DOMException("late", "TimeoutError"), new TypeError("fetch failed")]) {
    for (const result of [
      await transcribeMultipart(clip, "https://api.example/v1", "m", "key"),
      await transcribeGemini(clip, "https://api.example/v1", "key"),
      await transcribeOpenRouter(clip, "https://api.example/v1", "m", "key"),
    ]) assert.ok("error" in result && result.status === 502 && result.error.length > 10);
  }
  const old = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "test";
  t.after(() => { if (old === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = old; });
  const speech = createSpeech(e);
  const spoken: any = await speech.speak({ text: "Hello" });
  assert.equal(spoken.status, 502);
  const local: any = await speech.transcribe({ ...clip, model: "local/custom", localUrl: "http://127.0.0.1:9/v1" });
  assert.equal(local.status, 502);
  assert.match(local.error, /local server at http:\/\/127\.0\.0\.1:9/, "the local server's own message stays");
  // The connection can also drop in the middle of the answer.
  mocked.mock.mockImplementation((async () => new Response(new ReadableStream({ start: (c) => c.error(new Error("reset")) }))) as any);
  const cut = await transcribeGemini(clip, "https://api.example/v1", "key");
  assert.ok("error" in cut && cut.status === 502);
});

test("a recording is only readable by this account while it's transcribed", { skip: process.platform === "win32" }, async (t) => {
  const mask = process.umask(0o022);
  t.after(() => process.umask(mask));
  let mode = 0, file = "";
  await transcribeVoxtype({ data: "AAAA", format: "wav" }, async (path) => {
    file = path;
    mode = statSync(path).mode & 0o777;
    return "hello";
  });
  assert.equal(mode, 0o600);
  assert.equal(existsSync(file), false);
});

// ------------------------------------------------------------------ native origins, previews, caches (P2-4, P2-5)

test("the phone app's origin reaches what it uses on a remote host and nothing else", async (t) => {
  const { send } = await server(t);
  for (const origin of ["capacitor://localhost", "https://localhost"]) {
    const h = { origin, host: "computer.example.ts.net" };
    const ask = await send("GET", "/api/agent/conversations", undefined, h);
    assert.equal(ask.headers.get("access-control-allow-origin"), origin);
    const settings = await send("GET", "/api/settings", undefined, h);
    assert.equal(settings.headers.get("access-control-allow-origin"), null);
    assert.equal((await send("PATCH", "/api/settings", {}, h)).status, 403);
    assert.equal((await send("POST", "/api/import", {}, h)).status, 403);
    assert.equal((await send("POST", "/api/notes", { title: "From the phone" }, h)).status, 200);
  }
  for (const [method, path, ok] of [
    ["GET", "/api/notes/search", true], ["PATCH", "/api/notes/fs:x", true], ["POST", "/api/folders", true], ["GET", "/api/notes", false],
    ["GET", "/api/notes/abc", false], ["PUT", "/api/tags", false], ["GET", "/api/export", false], ["GET", "/api/foldersx", false],
  ] as const) assert.equal(nativeAppRoute(method, path), ok, `${method} ${path}`);
});

test("unsaved previews are bounded by size and drop the least recently used", async (t) => {
  const { app, send } = await server(t);
  const add = async (html: string) => ((await (await send("POST", "/api/frame-doc", { html })).json()) as { url: string }).url;
  const has = async (url: string) => (await app.request(url)).status === 200;
  const first = await add("<p>first</p>");
  const second = await add("<p>second</p>");
  assert.ok(await has(first));
  for (let i = 0; i < 63; i++) await add(`<p>${i}</p>`);
  assert.ok(await has(first), "the one that was just shown stays");
  assert.equal(await has(second), false);
  const big = "x".repeat(1024 * 1024);
  const bigs: string[] = [];
  for (let i = 0; i < 40; i++) bigs.push(await add(big + i));
  assert.equal(await has(bigs[0]), false, "over 64 MiB in all");
  assert.ok(await has(bigs[39]));
});

test("a media change shows in the next cleanup report", async (t) => {
  const { e, app, send } = await server(t);
  const report = async () => JSON.stringify(await (await send("GET", "/api/cleanup")).json());
  const before = await report();
  mkdirSync(e.mediaDir, { recursive: true });
  const old = join(e.mediaDir, "old.png");
  writeFileSync(old, "unused");
  utimesSync(old, 1, 1);
  const added = await app.request("/api/media?name=a.png", { method: "POST", headers: { "content-type": "application/octet-stream" }, body: Buffer.from("unused file") });
  assert.equal(added.status, 200);
  assert.notEqual(await report(), before);
});

test("a shown file that's gone is a 404", async (t) => {
  const { dir, e, app } = await server(t);
  const agent = agentFor(e);
  t.mock.method(agent, "shownFile", () => ({ path: join(dir, "gone.png"), mime: "image/png" }) as any);
  assert.equal((await app.request("/api/agent/conversations/one/shown?path=gone.png")).status, 404);
});

// ------------------------------------------------------------------ ACP (P2-5)

const agentScript = `
import { createInterface } from "node:readline";
const send = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
let hung = null, n = 0;
const say = (sessionId, text) => send({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } } });
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  const ok = (result) => send({ jsonrpc: "2.0", id: m.id, result });
  if (m.method === "initialize") ok({ protocolVersion: 1, agentCapabilities: { loadSession: true } });
  else if (m.method === "session/new") ok({ sessionId: "s" + ++n });
  else if (m.method === "session/load") ok({});
  else if (m.method === "flood") { const x = "x".repeat(1024 * 1024); for (let i = 0; i < 100; i++) process.stdout.write(x); }
  else if (m.method === "finish") { say("s1", "late"); send({ jsonrpc: "2.0", id: hung, result: { stopReason: "cancelled" } }); ok({}); }
  else if (m.method === "session/prompt") {
    if (m.params.sessionId === "s1") return void (hung = m.id);
    say("s1", "late");
    say(m.params.sessionId, "new");
    ok({ stopReason: "end_turn" });
  }
});`;

function agentProcess(t: TestContext) {
  const dir = scratch(t);
  const script = join(dir, "agent.mjs");
  writeFileSync(script, agentScript);
  const conn = new AcpConnection({ id: "fake", name: "Fake", command: process.execPath, args: [script] });
  t.after(() => conn.close());
  return { conn, dir };
}

test("a stopped reply that never ends can't write into the next one", async (t) => {
  const { conn, dir } = agentProcess(t);
  await conn.start();
  const said: string[] = [];
  const hooks = { onUpdate: (u: any) => void said.push(u.content?.text), onPermission: async () => ({ outcome: "cancelled" as const }) };
  const s1 = await conn.newSession(dir, []);
  const hung = conn.prompt(s1, [{ type: "text", text: "a" }], { ...hooks, onUpdate: () => {} });
  conn.abandonSession(s1, hung);
  assert.equal(conn.sessions.has(s1), false);
  await assert.rejects(conn.loadSession(s1, dir, []), /still busy/);
  const s2 = await conn.newSession(dir, []);
  await conn.prompt(s2, [{ type: "text", text: "b" }], hooks);
  assert.deepEqual(said, ["new"]);
  await conn.request("finish", {});
  await hung;
  await conn.loadSession(s1, dir, []);
  assert.ok(conn.sessions.has(s1), "usable again once the old reply ended");
  assert.match(read("src/core/agent-acp-turn.ts"), /conn\.abandonSession\(sid, promptRun\);\s*host\.guideSent\.delete\(sid\);\s*host\.tutorSent\.delete\(sid\);/);
});

test("an agent that never ends its line is stopped, and a request to a stopped agent fails at once", async (t) => {
  const { conn } = agentProcess(t);
  await conn.start();
  await assert.rejects(conn.request("flood", {}), /too long/);
  assert.equal(conn.alive, false);
  await assert.rejects(conn.request("anything", {}), /isn't running/);
});

test("an agent that can't start rejects once and leaves nothing unhandled", async (t) => {
  const unhandled: unknown[] = [];
  const note = (e: unknown) => unhandled.push(e);
  process.on("unhandledRejection", note);
  t.after(() => process.off("unhandledRejection", note));
  const conn = new AcpConnection({ id: "none", name: "None", command: "etude-no-such-command", args: [] });
  t.after(() => conn.close());
  await assert.rejects(conn.start(), /isn't installed|couldn't start/);
  await pause(20);
  assert.deepEqual(unhandled, []);
});

test("deleting a chat or replacing its session forgets what the session was told", () => {
  const agent = read("src/core/agent.ts");
  assert.match(agent, /if \(row\.acp_session\) \{\s*this\.tutorSent\.delete\(row\.acp_session\);\s*this\.guideSent\.delete\(row\.acp_session\);/);
  assert.match(agent, /forgetSession\(sessionId\);\s*this\.tutorSent\.delete\(sessionId\);\s*this\.guideSent\.delete\(sessionId\);/);
});

// ------------------------------------------------------------------ terminal, Pyodide (P2-5)

test("closing a terminal survives jobs it may not signal", { skip: process.platform === "win32" }, (t) => {
  if (spawnSync("python3", ["--version"]).error) return t.skip("no python3");
  const source = read("src/server/terminal-pty.py");
  const cleanup = /^def cleanup\(\):[\s\S]*?(?=^\S)/m.exec(source)?.[0];
  const members = /^def session_members\(\):[\s\S]*?(?=^\S)/m.exec(source)?.[0];
  assert.ok(cleanup && members);
  const run = spawnSync("python3", ["-I", "-c", `
import os, select, signal, time, types
pid = 10
subreaper = False
master, wake = os.pipe()
shell_status = 0
def exit_code(status): return status
def reap(block=False): pass
class subprocess:
    PIPE = 0
    def run(*a, **k): return types.SimpleNamespace(stdout="10\\n11\\n12\\n")
def getsid(p):
    if p == 12: raise PermissionError(1, "no")
    return 10
def kill(p, s): raise PermissionError(1, "no")
os.getsid, os.kill = getsid, kill
${members}
${cleanup}
assert session_members() == {10, 11}
assert cleanup() == 0
print("ok")
`], { encoding: "utf8", timeout: 10_000 });
  assert.equal(run.stdout.trim(), "ok", run.stderr);
});

test("two collections downloading the same Python package each get their own copy", async (t) => {
  const { pyodideFile } = await load("src/server/pyodide.ts");
  const lock = JSON.parse(read("node_modules/pyodide/pyodide-lock.json")) as { packages: Record<string, { file_name: string }> };
  const name = Object.values(lock.packages)[0].file_name;
  let fetches = 0;
  t.mock.method(globalThis, "fetch", async () => {
    fetches++;
    await pause(5);
    return new Response(null, { status: 404 });
  });
  const a = scratch(t), b = scratch(t);
  await Promise.all([pyodideFile(name, a), pyodideFile(name, a), pyodideFile(name, b)]);
  assert.equal(fetches, 2);
});

// ------------------------------------------------------------------ browser build (P2-3, P2-5)

test("only scripts Etude stamps get the page's nonce, whatever the content says", async (t) => {
  const hooks = registerHooks({
    resolve: (specifier, context, next) => specifier.endsWith("?raw")
      ? { url: 'data:text/javascript,export default "/* asset */"', shortCircuit: true }
      : next(specifier, context),
  });
  t.after(() => hooks.deregister());
  const mod = await load("src/browser/frame-local.ts");
  for (const frame of [mod.localPluginFrame, mod.localCourseFrame] as ((html: string) => string)[]) {
    const out = frame('<script nonce="%ETUDE_NONCE%">evil()</script><p>%ETUDE_NONCE%</p><script nonce="kept">k()</script>');
    assert.doesNotMatch(out, /%ETUDE_NONCE%/);
    assert.match(out, /nonce="kept"/);
    assert.match(frame("<script>ok()</script>"), /<script nonce="%ETUDE_NONCE%">/);
  }
  const base = "http://127.0.0.1:4999/";
  const decoy = `/* <script type="module"> import { boot } from "${base}runtime/runtime.js"; </head> */ p { color: red }`;
  const html = cardFrame({ id: "probe", name: "Probe", fields: [{ name: "front", kind: "text" }], template: { html: "<p></p>", css: decoy, js: "" }, grader: { kind: "self" } } as any, base);
  const card: string = mod.localFrame(html);
  const end = card.indexOf("</style>\n</head>");
  assert.ok(end > 0);
  assert.doesNotMatch(card.slice(0, end), /%ETUDE_NONCE%/, "the comment in the stylesheet stays a comment");
  assert.match(card.slice(end), /<script type="module" nonce="%ETUDE_NONCE%">/);
  assert.match(card.slice(end), /const \{ boot \} = globalThis\.EtudeRuntime;/);
  for (const file of ["web/src/pages/course.tsx", "web/src/components/plugin-host.tsx"]) {
    assert.ok(read(file).includes("html.replaceAll('nonce=\"%ETUDE_NONCE%\"', () => `nonce=\"${nonce}\"`)"), file);
  }
});

test("a malformed media address doesn't break the browser worker", () => {
  const source = read("src/browser/worker-core.ts");
  const fn = /function decoded\(part: string\): string \| null (\{[\s\S]*?\n\})/.exec(source);
  assert.ok(fn);
  const decoded = new Function("part", fn[1]) as (part: string) => string | null;
  assert.equal(decoded("%E0%A4%A"), null);
  assert.equal(decoded("a%20b"), "a b");
  assert.equal(source.match(/decodeURIComponent\(/g)?.length, 1);
});

const clientBundle = await rolldown({
  input: fileURLToPath(new URL("../src/browser/client.ts", import.meta.url)),
  external: ["./native-chatgpt.ts"],
  transform: { define: { "import.meta.url": '"https://example.test/"', "import.meta.env.BASE_URL": '"/"' } },
});
const clientCode = (await clientBundle.generate({ format: "cjs" })).output[0].code;
await clientBundle.close();

function page(t: TestContext) {
  const dom = new JSDOM("<body/>", { url: "https://example.test/" });
  t.after(() => dom.window.close());
  const workers: any[] = [];
  class FakeWorker {
    sent: any[] = [];
    stopped = false;
    onmessage: any;
    constructor() { workers.push(this); }
    postMessage(m: any) { this.sent.push(m); }
    terminate() { this.stopped = true; }
  }
  const timers: (() => void)[] = [];
  const core = vm.runInContext(clientCode + "\nexports.startCore()", vm.createContext({
    window: dom.window, document: dom.window.document, navigator: {}, location: dom.window.location, Worker: FakeWorker, URL, Request, Response, ReadableStream,
    Blob, Uint8Array, ArrayBuffer, Date, DOMException, AbortController, console,
    setTimeout: (f: () => void) => timers.push(f), clearTimeout: (id?: number) => { if (id) timers[id - 1] = () => {}; },
    exports: {}, require: () => ({ nativeError: String }),
  }));
  const fire = (type: string, persisted: boolean) => dom.window.dispatchEvent(Object.assign(new dom.window.Event(type), { persisted }));
  return { core, workers, timers, fire, dom };
}

test("a page going away lets its worker finish saving before another starts", async (t) => {
  const { core, workers, fire } = page(t);
  await pause(0);
  const [first] = workers;
  fire("pagehide", false);
  const release = first.sent.at(-1);
  assert.equal(release.method, "_release");
  assert.equal(first.stopped, false, "not cut off while it saves");
  void core.call("_boot").catch(() => {});
  assert.equal(workers.length, 1, "two workers never hold the files at once");
  first.onmessage({ data: { id: release.id, ok: true, value: true } });
  assert.equal(first.stopped, true);
  assert.equal(workers.length, 2);
  assert.equal(workers[1].sent.at(-1).method, "_boot");
});

test("a worker that never answers is stopped, and a kept page starts a fresh one", async (t) => {
  const { workers, timers, fire, dom } = page(t);
  await pause(0);
  Object.defineProperty(dom.window.document, "visibilityState", { value: "hidden" });
  dom.window.document.dispatchEvent(new dom.window.Event("visibilitychange"));
  assert.equal(workers[0].sent.at(-1).method, "_flush", "saved as the page is hidden");
  fire("pagehide", true);
  assert.equal(workers[0].stopped, true, "a frozen page can't keep the files open");
  fire("pageshow", true);
  assert.equal(workers.length, 2);
  fire("pagehide", false);
  assert.equal(workers[1].stopped, false);
  timers.at(-1)!();
  assert.equal(workers[1].stopped, true);
});

// ------------------------------------------------------------------ docs

test("the security guide covers the terminal, pointer lock and the guard's refusals", () => {
  const docs = read("site/docs/security.md");
  for (const text of ["/api/terminal/*", "ETUDE_ALLOW_PROXIED_TERMINAL", "terminal-pty.py", "allow-pointer-lock", "feedback send", "telemetry reset-id"]) assert.ok(docs.includes(text), text);
});
