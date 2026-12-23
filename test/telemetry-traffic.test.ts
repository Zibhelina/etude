import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import { test, type TestContext } from "node:test";
import { JSDOM } from "jsdom";
import { run } from "../src/cli/run.ts";
import { accountFor } from "../src/core/account.ts";
import { Etude } from "../src/core/engine.ts";
import { sendFeedback } from "../src/core/feedback.ts";
import { syncFor } from "../src/core/sync/client.ts";
import { CloudTransport } from "../src/core/sync/cloud.ts";
import { isAutomatedBrowser } from "../src/core/traffic-core.ts";
import { startTelemetry } from "../src/core/telemetry.ts";
import {
  CLIENT_TRAFFIC_CLASSES, TRAFFIC_FILE, TRAFFIC_HEADER, isClientTrafficClass, isTrafficClass, parseTrafficClass,
  readTrafficConfig, resolveTraffic, resolveTrafficMode, trafficHeaders, writeTrafficConfig,
} from "../src/core/traffic.ts";
import { createApp } from "../src/server/app.ts";
import { browserTrafficHeaders, decorateCloudUrl, getBrowserTraffic, setBrowserTraffic, syncBrowserTrafficFromUrl } from "../web/src/lib/traffic.ts";

function installation(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-traffic-"));
  const opened = new Set<Etude>();
  t.after(() => {
    for (const e of opened) e.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    home,
    async open() {
      const e = await Etude.open(join(home, "etude.db"), { home });
      opened.add(e);
      return e;
    },
    close(e: Etude) {
      e.close();
      opened.delete(e);
    },
  };
}

// Exercise the device preference even under node --test or CI.
function deviceEnv(t: TestContext, telemetry = "0") {
  for (const key of ["NODE_TEST_CONTEXT", "CI", "VITEST", "PLAYWRIGHT_TEST", "ETUDE_TEST", "ETUDE_TRAFFIC", "ETUDE_TELEMETRY_MODE", "ETUDE_TELEMETRY"]) {
    const previous = process.env[key];
    delete process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  process.env.ETUDE_TELEMETRY = telemetry;
}

test("client modes exclude unknown and resolve override, environment, automation, installation, default in order", (t) => {
  const { home } = installation(t);
  assert.equal(isTrafficClass("unknown"), true);
  assert.equal(isClientTrafficClass("unknown"), false);
  assert.equal(parseTrafficClass(" Internal "), "internal");
  assert.equal(parseTrafficClass("invalid"), null);
  assert.deepEqual(resolveTraffic(home, { env: {} }), { traffic: "production", source: "default", persisted: null });
  const path = join(home, TRAFFIC_FILE);
  for (const bad of ["{", "null", '{"mode":"unknown"}', '{"mode":true}']) {
    writeFileSync(path, bad);
    assert.equal(readTrafficConfig(home), null);
    assert.equal(resolveTrafficMode(home, { env: {} }), "production");
  }
  writeTrafficConfig(home, "internal");
  assert.deepEqual(readdirSync(home), ["telemetry-mode.json"]);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(path, "utf8"))).sort(), ["mode", "updatedAt"]);
  const device = { traffic: "internal", source: "device", persisted: "internal" };
  assert.deepEqual(resolveTraffic(home, { env: { CI: "false" }, traffic: "unknown" }), device);
  for (const key of ["NODE_TEST_CONTEXT", "CI", "VITEST", "PLAYWRIGHT_TEST", "ETUDE_TEST"]) {
    assert.deepEqual(resolveTraffic(home, { env: { [key]: "1" } }), { ...device, traffic: "test", source: "automated" });
  }
  assert.equal(resolveTrafficMode(home, { env: {}, automated: true }), "test");
  const env = { ETUDE_TRAFFIC: "production", ETUDE_TELEMETRY_MODE: "internal", CI: "1" };
  assert.deepEqual(resolveTraffic(home, { env, automated: true }), { ...device, traffic: "production", source: "env" });
  assert.deepEqual(resolveTraffic(home, { env: { ...env, ETUDE_TRAFFIC: "unknown" } }), { ...device, source: "env" });
  assert.deepEqual(resolveTraffic(home, { env, traffic: "test" }), { ...device, traffic: "test", source: "override" });
});

test("the browser virtual filesystem supports atomic mode replacement", async () => {
  const source = new URL("../src/core/traffic.ts?virtual", import.meta.url);
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (context.parentURL === source.href) {
        if (id === "node:fs") return next(new URL("../src/browser/shims/vfs.ts", import.meta.url).href);
        if (id === "node:crypto") return next(new URL("../src/browser/shims/crypto.ts", import.meta.url).href);
        if (id === "node:path") return next("pathe");
      }
      return next(id);
    },
  });
  const home = "/etude/data/home";
  const vfs = await import("../src/browser/shims/vfs.ts");
  try {
    const core: typeof import("../src/core/traffic.ts") = await import(source.href);
    for (const mode of CLIENT_TRAFFIC_CLASSES) {
      core.writeTrafficConfig(home, mode);
      assert.equal(core.resolveTrafficMode(home, { env: {} }), mode);
      assert.deepEqual(vfs.readdirSync(home), [TRAFFIC_FILE]);
    }
  } finally {
    hooks.deregister();
    vfs.rmSync(`${home}/${TRAFFIC_FILE}`, { force: true });
  }
});

async function cli(home: string, args: string[], env: Record<string, string> = {}, expected = 0) {
  let out = "", err = "";
  const code = await run(["telemetry", ...args], {
    stdout: (s) => { out += s; }, stderr: (s) => { err += s; }, stdin: () => "", isTTY: false, env: { ETUDE_HOME: home, ...env },
  });
  assert.equal(code, expected, err);
  assert.equal(code ? out : err, "");
  return JSON.parse(code ? err : out);
}

test("CLI previews without creating files, validates on/off and persists across fresh collections", async (t) => {
  const db = installation(t);
  const { home } = db;
  const mode = { traffic: "internal", source: "device", persisted: "internal" };
  assert.deepEqual(await cli(home, ["internal", "on", "--dry-run"]), { ...mode, dryRun: true });
  for (const args of [["internal"], ["internal", "test"], ["internal", "on", "extra"]]) {
    assert.equal((await cli(home, args, {}, 2)).code, "usage");
  }
  assert.deepEqual(readdirSync(home), []);
  assert.deepEqual(await cli(home, []), { traffic: "production", source: "default", persisted: null, allowed: true, errorReports: true, usageStats: true });
  const first = await db.open();
  first.updateSettings({ privacy: { errorReports: false, usageStats: true } });
  const settings = first.settings();
  db.close(first);
  assert.deepEqual(await cli(home, ["internal", "on"]), { ...mode, dryRun: false });
  assert.deepEqual(await cli(home, ["status"]), { ...mode, allowed: true, errorReports: false, usageStats: true });
  assert.deepEqual(await cli(home, ["status"], { CI: "1", ETUDE_TELEMETRY: "0" }), {
    ...mode, traffic: "test", source: "automated", allowed: false, errorReports: false, usageStats: true,
  });
  await cli(home, ["internal", "off", "--dry-run"]);
  const reopened = await db.open();
  assert.equal(resolveTrafficMode(reopened.home, { env: {} }), "internal");
  assert.deepEqual(reopened.settings(), settings);
  assert.deepEqual(await cli(home, ["internal", "off"]), { traffic: "production", source: "device", persisted: "production", dryRun: false });
  assert.equal(readTrafficConfig(home)?.mode, "production");
  assert.equal(existsSync(join(home, "telemetry-queue.json")), false);
});

test("GET and PUT share the CLI mode and never write settings or Sync", async (t) => {
  deviceEnv(t);
  const db = installation(t);
  const e = await db.open();
  const sync = syncFor(e);
  sync.setup({ folder: join(db.home, "shared") });
  const before = { settings: e.settings(), sync: sync.status() };
  const app = createApp(e);
  const path = "/api/telemetry/mode";
  const get = async () => (await app.request(path)).json();
  const put = (body: unknown) => app.request(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  assert.deepEqual(await get(), await cli(db.home, ["status"], { ETUDE_TELEMETRY: "0" }));
  const saved = { traffic: "internal", source: "device", persisted: "internal", allowed: false, errorReports: true, usageStats: true };
  assert.deepEqual(await (await put({ internal: true })).json(), saved);
  assert.deepEqual(await get(), saved);
  for (const invalid of [{}, null, { internal: 1 }, { mode: "unknown" }, { mode: "test" }, { mode: "production", internal: true }]) {
    assert.equal((await put(invalid)).status, 400);
  }
  assert.deepEqual(await get(), saved);
  assert.equal((await (await put({ mode: "production" })).json()).traffic, "production");
  assert.equal((await (await put({ mode: "internal" })).json()).traffic, "internal");
  assert.equal((await (await put({ internal: false })).json()).traffic, "production");
  await cli(db.home, ["internal", "on"]);
  assert.deepEqual(await get(), saved);
  assert.deepEqual({ settings: e.settings(), sync: sync.status() }, before);
  assert.equal(existsSync(join(db.home, "shared", TRAFFIC_FILE)), false);
});

test("offline errors, counters and batches keep their collection-time class through restart and retry", async (t) => {
  deviceEnv(t, "1");
  const db = installation(t);
  writeTrafficConfig(db.home, "internal");
  const first = await db.open();
  const offline = startTelemetry(first, { fetch: async () => ({ status: 503 }) });
  offline.report({ kind: "core.error", message: "retry" });
  offline.count("deck.create");
  offline.record({ event: "screen.view" });
  assert.deepEqual(await offline.flush(), { sentErrors: 0, sentCounters: 0, sentEvents: 0 });
  db.close(first);

  writeTrafficConfig(db.home, "production");
  const seen: string[] = [];
  const e = await db.open();
  const service = startTelemetry(e, {
    fetch: async (url, init) => {
      const body = JSON.parse(init.body);
      seen.push([new URL(url).pathname, init.headers[TRAFFIC_HEADER], body.traffic].join(" "));
      return { status: 200 };
    },
  });
  service.report({ kind: "core.error", message: "retry" });
  service.count("deck.create");
  service.record({ event: "screen.view" });
  assert.deepEqual(await service.flush(), { sentErrors: 2, sentCounters: 2, sentEvents: 2 });
  assert.deepEqual(seen.sort(), ["errors", "events", "batch"].flatMap((path) =>
    ["internal", "production"].map((mode) => `/v1/telemetry/${path} ${mode} ${mode}`)).sort());
  assert.deepEqual(service.pending(), { errors: 0, counters: 0, events: 0 });
});

test("upgrading an unclassified queue stamps it once, even if the next send fails", async (t) => {
  deviceEnv(t, "1");
  const db = installation(t);
  const file = join(db.home, "telemetry-queue.json");
  const day = new Date().toISOString().slice(0, 10);
  writeFileSync(file, JSON.stringify({ counters: { [`${day}|market.open|1|web`]: 2 } }));
  writeTrafficConfig(db.home, "internal");
  const first = await db.open();
  await startTelemetry(first, { fetch: async () => ({ status: 503 }) }).flush();
  db.close(first);
  writeTrafficConfig(db.home, "production");
  const received: string[] = [];
  const service = startTelemetry(await db.open(), { fetch: async (_, init) => {
    received.push(init.headers[TRAFFIC_HEADER]);
    return { status: 200 };
  } });
  assert.equal((await service.flush()).sentCounters, 1);
  assert.deepEqual(received, ["internal"]);
});

test("host overrides classify forced telemetry without bypassing opt-outs", async (t) => {
  deviceEnv(t);
  const e = await installation(t).open();
  const seen: string[] = [];
  const service = startTelemetry(e, { automated: true, traffic: "internal", fetch: async (_, init) => {
    seen.push(init.headers[TRAFFIC_HEADER]);
    return { status: 200 };
  } });
  assert.equal(service.count("market.open"), false);
  assert.equal(service.modeStatus().source, "override");
  process.env.ETUDE_TELEMETRY = "1";
  service.count("market.open");
  await service.flush();
  assert.deepEqual(seen, ["internal"]);
  e.updateSettings({ privacy: { usageStats: false, errorReports: false } });
  assert.equal(service.count("market.open"), false);
  assert.equal(service.report({ kind: "error", message: "ignored" }), false);
});

test("internal classification reaches account, anonymous downloads, checkouts, Sync and feedback with telemetry off", async (t) => {
  deviceEnv(t);
  const e = await installation(t).open();
  writeTrafficConfig(e.home, "internal");
  const server = "https://cloud.test";
  const requests: { path: string; headers: Headers }[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const path = new URL(input).pathname;
    requests.push({ path, headers: new Headers(init.headers) });
    if (path === "/v1/market/downloads") return Response.json({ counted: true });
    if (path === "/v1/feedback") return Response.json({ id: "ok" }, { status: 201 });
    if (path === "/v1/auth/email/verify") return Response.json({ token: "fixture", account: {} });
    return Response.json({ counted: true, hasKeys: false, sync: { withoutPassword: true }, cursor: 0, events: [] });
  });
  const account = accountFor(e);
  account.setServer(server);
  await account.passkeyLoginOptions();
  assert.deepEqual(await account.marketDownload("deck/example"), { counted: true });
  const sync = syncFor(e);
  sync.setup({ server });
  await sync.signin("fixture");
  assert.equal((await sync.verify("fixture")).signedIn, true);
  await account.syncCheckout();
  await account.checkout("listing");
  const cloud = new CloudTransport(e, server, "fixture");
  await cloud.pull("0");
  await sendFeedback(e, { kind: "idea", message: "example" }, { server });
  assert.deepEqual(requests.map((r) => r.path), [
    "/v1/auth/passkey/login/options", "/v1/market/downloads", "/v1/auth/email/start", "/v1/auth/email/verify",
    "/v1/vault", "/v1/server", "/v1/billing/sync/checkout", "/v1/market/checkout", "/v1/sync/events", "/v1/feedback",
  ]);
  for (const { path, headers } of requests) {
    assert.equal(headers.get(TRAFFIC_HEADER), "internal", path);
    assert.equal(headers.has("authorization"), ["/v1/vault", "/v1/billing/sync/checkout", "/v1/market/checkout", "/v1/sync/events"].includes(path), path);
  }
  writeTrafficConfig(e.home, "production");
  await cloud.pull("0");
  assert.equal(requests.at(-1)?.headers.get(TRAFFIC_HEADER), "production");
});

test("browser boot preserves history state, classifies automation and decorates only cloud links", async (t) => {
  const link = "https://sync.etude.study/signup?plan=basic#next";
  assert.equal(getBrowserTraffic(), "production");
  await syncBrowserTrafficFromUrl();
  deviceEnv(t);
  const db = installation(t);
  const app = createApp(await db.open());
  const { window } = new JSDOM("", { url: "https://app.test/start" });
  Object.assign(globalThis, { window, __etudeTransport: (path: string, init: RequestInit) => app.request(path, init) });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "__etudeTransport");
    Reflect.deleteProperty(globalThis, "window");
    window.close();
  });
  const { history, location, localStorage, navigator } = window;
  const sync = async (flag: string) => {
    history.replaceState({ page: 1 }, "", "/start?keep=1&etude_internal=" + flag + "#next");
    if (flag === "1") await syncBrowserTrafficFromUrl();
    else await syncBrowserTrafficFromUrl(location, history);
    assert.equal(readTrafficConfig(db.home)?.mode, getBrowserTraffic());
    assert.deepEqual(history.state, { page: 1 });
    assert.equal(location.href, "https://app.test/start?keep=1#next");
  };
  Object.defineProperty(navigator, "webdriver", { value: true, configurable: true });
  setBrowserTraffic("internal");
  writeTrafficConfig(db.home, "internal");
  assert.equal(getBrowserTraffic(), resolveTrafficMode(db.home, { automated: true, env: {} }));
  assert.equal(getBrowserTraffic(), "test");
  assert.equal(decorateCloudUrl(link), "https://sync.etude.study/signup?plan=basic&traffic=test#next");
  Object.defineProperty(navigator, "webdriver", { value: false });
  for (const flag of ["1", "true", "on"]) {
    await sync(flag);
    assert.equal(localStorage.getItem("etude.traffic"), "internal");
    assert.equal(getBrowserTraffic(), "internal");
    assert.equal(decorateCloudUrl(link), "https://sync.etude.study/signup?plan=basic&traffic=internal#next");
    for (const other of ["https://sync.etude.study.example.test/", "https://example.test/", "/signup"]) assert.equal(decorateCloudUrl(other), other);
  }
  for (const flag of ["0", "false", "off"]) {
    await sync(flag);
    assert.equal(getBrowserTraffic(), "production");
    assert.equal(decorateCloudUrl(link), link);
  }
  for (const mode of CLIENT_TRAFFIC_CLASSES) {
    setBrowserTraffic(mode);
    assert.deepEqual(browserTrafficHeaders(), trafficHeaders(mode));
  }
});

test("both telemetry status routes respect the automated host unless explicitly forced", async (t) => {
  deviceEnv(t);
  delete process.env.ETUDE_TELEMETRY;
  const e = await installation(t).open();
  startTelemetry(e, { automated: true, fetch: async () => ({ status: 200 }) });
  const app = createApp(e);
  for (const allowed of [false, true]) {
    if (allowed) process.env.ETUDE_TELEMETRY = "1";
    for (const path of ["/api/telemetry", "/api/telemetry/mode"]) {
      assert.equal((await (await app.request(path)).json()).allowed, allowed, path);
    }
  }
});

test("HeadlessChrome without webdriver overrides internal traffic in the window and worker", async (t) => {
  deviceEnv(t);
  delete process.env.ETUDE_TELEMETRY;
  const db = installation(t);
  const { window } = new JSDOM("", { url: "https://app.test/" });
  Object.assign(globalThis, { window });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "window");
    window.close();
  });
  const nav = window.navigator;
  Object.defineProperties(nav, { webdriver: { value: false }, userAgent: { value: "Mozilla/5.0 HeadlessChrome/130.0" } });
  setBrowserTraffic("internal");
  writeTrafficConfig(db.home, "internal");
  assert.equal(getBrowserTraffic(), "test");
  assert.deepEqual(browserTrafficHeaders(), trafficHeaders("test"));
  assert.equal(decorateCloudUrl("https://sync.etude.study/signup"), "https://sync.etude.study/signup?traffic=test");
  assert.equal(isAutomatedBrowser(undefined), false);
  assert.equal(isAutomatedBrowser({ userAgent: "headlesschrome/130" }), true);
  assert.equal(isAutomatedBrowser({ userAgent: "NotHeadlessChrome" }), false);

  const client = await rolldown({
    input: fileURLToPath(new URL("../src/browser/client.ts", import.meta.url)),
    external: ["./native-chatgpt.ts"],
    transform: { define: { "import.meta.url": '"https://app.test/"', "import.meta.env.BASE_URL": '"/"' } },
  });
  try {
    const { output } = await client.generate({ format: "cjs" });
    const message = Promise.withResolvers<boolean>();
    class Worker {
      postMessage({ hello }: { hello: { automated: boolean } }) { message.resolve(hello.automated); }
    }
    const exports = {} as { startCore(): void };
    new Function("exports", "require", "navigator", "Worker", output[0].code)(exports, () => ({}), nav, Worker);
    exports.startCore();
    const automated = await message.promise;
    assert.equal(automated, true);
    const worker = startTelemetry(await db.open(), { platform: "web", automated });
    assert.equal(worker.traffic, "test");
    assert.equal(worker.active, false);
  } finally {
    await client.close();
  }
});

test("the collection worker independently detects headless traffic and purges the browser VFS queue", async () => {
  const vfs = await import("../src/browser/shims/vfs.ts");
  const crypto = await import("../src/browser/shims/crypto.ts");
  const home = "/etude/data/worker-test";
  const file = home + "/telemetry-queue.json";
  const privacy = { errorReports: true, usageStats: true };
  const generations = { errors: 0, usage: 0 };
  const collection = { home, db: { sql: { isTransaction: false }, setting: () => generations }, settings: () => ({ privacy }), onClose() {} };
  const boot = Promise.withResolvers<{ ok: boolean; error?: string }>();
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../src/browser/worker-core.ts", import.meta.url)),
    transform: { define: { "import.meta.env.DEV": "false" } },
    external: (id) => !["engine.ts", "app.ts", "worker-core.ts", "protocol.ts", "retryable-boot.ts", "telemetry.ts", "traffic-core.ts", "traffic.ts", "privacy-effects.ts"].some((name) => id.endsWith(name)),
    plugins: [{
      name: "observe-worker-telemetry",
      resolveId(id) {
        if (id === "../core/engine.ts" || id === "../server/app.ts") return "\0" + id;
      },
      load(id) {
        if (id === "\0../core/engine.ts") return "export const Etude = { open: () => collection }";
        if (id === "\0../server/app.ts") return "export const createApp = () => ({})";
      },
      transform(code, id) {
        if (id.endsWith("worker-core.ts")) return code + '\nexport { telemetryFor } from "../core/telemetry.ts";';
      },
    }],
  });
  try {
    const { output } = await bundle.generate({ format: "cjs", codeSplitting: false });
    const exports = {} as { start(messages: object[]): void; telemetryFor(e: object): ReturnType<typeof startTelemetry> };
    const require = (id: string) => {
      if (id === "node:fs") return vfs;
      if (id === "node:crypto") return crypto;
      if (id === "node:path") return { join: (...parts: string[]) => parts.join("/") };
      return { mountOpfs() {}, flush() {}, existsSync: () => false };
    };
    vfs.mkdirSync(home, { recursive: true });
    vfs.writeFileSync(home + "/" + TRAFFIC_FILE, JSON.stringify({ mode: "internal" }));
    const nav = { webdriver: false, userAgent: "HeadlessChrome/130" };
    new Function("exports", "require", "navigator", "self", "process", "collection", output[0].code)(
      exports, require, nav, { addEventListener() {}, postMessage: boot.resolve }, { env: {}, versions: {} }, collection,
    );
    exports.start([{ data: { hello: { platform: "web", automated: false } } }, { data: { id: 1, method: "_boot", args: [] } }]);
    const reply = await boot.promise;
    assert.ok(reply.ok, reply.error ?? "worker boot failed");
    const worker = exports.telemetryFor(collection);
    assert.equal(worker.traffic, "test");
    assert.equal(worker.active, false);
    assert.ok(worker.resetId()?.installId);
    privacy.usageStats = false;
    assert.equal(worker.resetId(), null);
    assert.deepEqual(JSON.parse(vfs.readFileSync(file, "utf8")), { errors: [], counters: {}, events: [], reconciledRevocations: { errors: 0, usage: 0 } });
    const peer = exports.telemetryFor({ ...collection });
    try {
      let requests = 0;
      const fetch = async () => {
        requests++;
        return { status: 200 };
      };
      worker.host = peer.host = { platform: "web", os: "Linux", fetch };
      privacy.usageStats = true;
      worker.count("app.open");
      generations.usage++;
      assert.equal(peer.pending().counters, 0);
      assert.ok(worker.report({ kind: "error", message: "once" }));
      await Promise.all([worker.flush(), peer.flush()]);
      assert.equal(requests, 1);
      const stored = JSON.parse(vfs.readFileSync(file, "utf8"));
      assert.deepEqual(stored.reconciledRevocations, generations);
      assert.equal(stored.flushClaim, undefined);
    } finally {
      worker.stop();
      peer.stop();
    }
    assert.deepEqual(vfs.readdirSync(home).sort(), [TRAFFIC_FILE, "telemetry-queue.json"].sort());
  } finally {
    await bundle.close();
    vfs.rmSync(home, { recursive: true, force: true });
  }
});

test("CLI reset-id rotates local identity only when enabled and never in a preview", async (t) => {
  const db = installation(t);
  const file = join(db.home, "telemetry-queue.json");
  const first = await cli(db.home, ["reset-id"]);
  assert.deepEqual(first, { ok: true, reset: true, installId: first.installId });
  const before = readFileSync(file, "utf8");
  assert.equal(JSON.parse(before).installId, first.installId);
  assert.deepEqual(await cli(db.home, ["reset-id", "--dry-run"]), { dryRun: true, ok: true, wouldReset: true });
  assert.equal(readFileSync(file, "utf8"), before);
  const second = await cli(db.home, ["reset-id"]);
  assert.notEqual(second.installId, first.installId);
  const after = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(after.installId, second.installId);
  assert.notEqual(after.deckSalt, JSON.parse(before).deckSalt);
  const e = await db.open();
  e.updateSettings({ privacy: { usageStats: false } });
  db.close(e);
  const disabled = readFileSync(file, "utf8");
  assert.deepEqual(await cli(db.home, ["reset-id"]), { ok: true, reset: false, reason: "usage_stats_disabled" });
  assert.deepEqual(await cli(db.home, ["reset-id", "--dry-run"]), { dryRun: true, ok: true, wouldReset: false, reason: "usage_stats_disabled" });
  assert.equal(readFileSync(file, "utf8"), disabled);
});

test("mounted privacy switches preserve a CLI opt-out, reconcile a refused reset and serialize edits", async (t) => {
  const db = installation(t);
  const e = await db.open();
  const app = createApp(e);
  const { window } = new JSDOM("<main></main>", { url: "https://example.org/settings" });
  const globals = { window, HTMLFormElement: window.HTMLFormElement, document: window.document, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : Reflect.deleteProperty(globalThis, key));
  }
  const { createElement, act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(window.document.querySelector("main")!);
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../web/src/components/settings-privacy.tsx", import.meta.url)),
    resolve: { alias: { "@": fileURLToPath(new URL("../web/src", import.meta.url)) } },
    external: (id) => !id.startsWith(".") && !isAbsolute(id) && !/^@\/(components\/(settings-ui|ui\/(button|input|switch|workspace))|lib\/utils)$/.test(id),
    transform: { jsx: { runtime: "automatic" } },
    onLog(level, log, forward) {
      if (log.code !== "MODULE_LEVEL_DIRECTIVE") forward(level, log);
    },
  });
  try {
    const { output } = await bundle.generate({ format: "cjs" });
    const successes: string[] = [];
    const patches: unknown[] = [];
    const gate = Promise.withResolvers<void>();
    const request = async (path: string, method: string, body: unknown) => {
      const res = await app.request("/api/" + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      assert.equal(res.status, 200);
      return res.json();
    };
    const api = {
      telemetry: async () => ({ active: true, prefs: e.settings().privacy }),
      telemetryResetId: () => request("telemetry/reset-id", "POST", {}),
      saveSettings: async (patch: unknown) => {
        patches.push(patch);
        if (patches.length === 2) await gate.promise;
        return request("settings", "PATCH", patch);
      },
    };
    const require = createRequire(import.meta.url);
    const exports = {} as { PrivacySection: () => import("react").ReactNode };
    new Function("exports", "require", output[0].code)(exports, (id: string) => {
      if (id === "sonner") return { toast: { success: (msg: string) => successes.push(msg), info() {}, error: assert.fail } };
      if (id.startsWith("@/")) return { api, useI18n: () => ({ t: String }) };
      return require(id);
    });
    const mount = (key: number) => act(async () => { root.render(createElement(exports.PrivacySection, { key })); });
    const button = (selector: string) => window.document.querySelector<HTMLButtonElement>(selector)!;
    const click = (selector: string) => act(async () => { button(selector).click(); });
    const disableUsage = async () => {
      const code = await run(["settings", "set", "privacy.usageStats=false"], {
        env: { ETUDE_HOME: db.home }, stdin: () => "", stdout() {}, stderr: assert.fail, isTTY: false,
      });
      assert.equal(code, 0);
    };
    await mount(1);
    await disableUsage();
    await click("#privacy-errors");
    assert.deepEqual(e.settings().privacy, { errorReports: false, usageStats: false });
    assert.deepEqual(patches, [{ privacy: { errorReports: false } }]);
    assert.equal(button("#privacy-usage").getAttribute("aria-checked"), "false");

    e.updateSettings({ privacy: { usageStats: true } });
    await mount(2);
    await disableUsage();
    await click("[data-telemetry-reset-id]");
    assert.deepEqual(successes, []);
    assert.equal(button("#privacy-usage").getAttribute("aria-checked"), "false");
    assert.equal(button("[data-telemetry-reset-id]"), null);

    await click("#privacy-errors");
    await click("#privacy-usage");
    assert.equal(patches.length, 2);
    assert.equal(button("#privacy-usage").getAttribute("aria-checked"), "true");
    await act(async () => { gate.resolve(); });
    assert.deepEqual(patches.slice(1), [{ privacy: { errorReports: true } }, { privacy: { usageStats: true } }]);
    assert.deepEqual(e.settings().privacy, { errorReports: true, usageStats: true });
    await click("[data-telemetry-reset-id]");
    assert.deepEqual(successes, ["settings.privacy.resetIdToast"]);
  } finally {
    await act(async () => root.unmount());
    await bundle.close();
    window.close();
  }
});
