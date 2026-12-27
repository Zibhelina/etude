import { test, type TestContext } from "node:test";
import { once } from "node:events";
import { syncBuiltinESMExports } from "node:module";
import { Worker } from "node:worker_threads";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import assert from "node:assert/strict";
import fs, { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// Import telemetry first: loading it through the engine can mask a cycle through Market.
import { DEFAULT_PRIVACY, EVENT_NAMES, STREAM_EVENT_NAMES, fingerprint, osFromUserAgent, sanitizeProps, scrub, startTelemetry, telemetryAllowed, telemetryFor, usageEventFor } from "../src/core/telemetry.ts";
import { DEFAULT_SETTINGS, Etude } from "../src/core/engine.ts";
import { reconcileTelemetryPrivacy, withTelemetryQueueLock } from "../src/core/privacy-effects.ts";
import { createApp } from "../src/server/app.ts";
import { run } from "../src/cli/run.ts";

test("telemetry can load before the engine and shares its privacy defaults", () => {
  assert.strictEqual(DEFAULT_SETTINGS.privacy, DEFAULT_PRIVACY);
  assert.deepEqual(DEFAULT_PRIVACY, { errorReports: true, usageStats: true });
});

const home = () => mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-telemetry-"));
const open = (dir: string) => Etude.open(join(dir, "etude.db"), { home: dir });

/** Runs fn with ETUDE_TELEMETRY set (tests are under node --test, where telemetry is off unless it says 1). */
async function withEnv<T>(value: string | undefined, fn: () => Promise<T> | T): Promise<T> {
  const before = process.env.ETUDE_TELEMETRY;
  if (value === undefined) delete process.env.ETUDE_TELEMETRY;
  else process.env.ETUDE_TELEMETRY = value;
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.ETUDE_TELEMETRY;
    else process.env.ETUDE_TELEMETRY = before;
  }
}

/** A fake etude-cloud: records what it got, answers with `status`. */
function fakeServer(status: number | (() => number) = 200) {
  const got: { url: string; body: any }[] = [];
  const fetch = async (url: string, init: { body: string }) => {
    const s = typeof status === "function" ? status() : status;
    if (s === 0) throw new Error("offline");
    got.push({ url, body: JSON.parse(init.body) });
    return { status: s };
  };
  return { got, fetch };
}

test("telemetry: scrubs paths, emails, query strings, digits and quoted user text", () => {
  assert.equal(
    scrub('Error: no deck named "Spanish verbs" for alex.rivera@example.com at https://sync.etude.study/v1/x?token=SECRET (card 1234567)'),
    'Error: no deck named "…" for <email> at <url> (card <n>)',
  );
  assert.equal(scrub("at /Users/alex/.etude/x.js:1:2 / C:\\Users\\Alex\\AppData\\y / /home/ana/z"), "at <path>:1:2 / <path> / <path>");
  assert.equal(scrub("can't parse 'Kanji 漢字' or ‘x’ or “y” or `z`"), "can't parse '…' or ‘…’ or “…” or `…`");
  assert.equal(scrub("/var/mobile/Containers/Data/Application/1F2E3D4C-0000-1111-2222-333344445555/Documents/a"), "<path>");
});

test("telemetry: keep module locations and redact private paths, origins and bare filenames", () => {
  for (const location of ["src/core/engine.ts", "web/src/page.tsx", "desktop/app.ts", "runtime/runtime.js", "assets/app.js", "node_modules/@sample/lib/index.mjs", "node:internal/process/task_queues"]) {
    const frame = "at Object.load (" + location + ":1:2)";
    assert.equal(scrub(frame), frame);
  }
  for (const scheme of ["http", "https", "ws", "wss"]) {
    assert.equal(scrub(scheme + "://fixture.example.test:443/StudyPlan.md?query=private:2:4"), "<url>:2:4");
  }
  assert.equal(scrub("at load (C:\\Sample Class\\Plan (draft).md:1:2)"), "at load (<path>:1:2)");
  assert.equal(scrub("at load (file:///scratch/project/src/app.ts:1:2)"), "at load (<path>:1:2)");
  assert.doesNotMatch(scrub("ENOTFOUND fixture.example.test while reading StudyPlan.md"), /fixture|StudyPlan/);
});

const privateInputs = [
  "getaddrinfo ENOTFOUND lab-machine",
  "connect ECONNREFUSED 192.0.2.12:443",
  "/tmp/Example Team/src/PrivateClient/ProjectNotes.ts:12:3",
  "file:///scratch/src/PrivateClient/ProjectNotes.ts:2:4",
  "cannot open Course Notes — Week 1.pdf",
  "cannot open Course Notes @ Home.pdf",
  "cannot open Course Notes (1).mov",
  "cannot open Course Notes.pdf",
  "cannot open Course Notes (1).pdf",
  "cannot open Course Notes (Final).pdf",
  "cannot open Course Notes & Results.pdf",
  "cannot open Course's Notes, [#2] + A-B.pdf",
];
const filenameInputs = [
  "File: Sample Seminar — Week 1.mov", "cannot open Example Notes.資料",
  "Error reading Course Notes — Week 1.pdf", "Sample Seminar @ Home (1) & More.資料",
  "Lecture on Reading Notes — Week 1.mov", "Sample Seminar Team@Home.mov", "Example Notes.資料:1:2",
];
const filenameOutputs = ["File: <path>", "cannot open <path>", "Error reading <path>", "<path>", "<path>", "<path>", "<path>:1:2"];
const cleanInputs = [
  "getaddrinfo ENOTFOUND <host>",
  "connect ECONNREFUSED <host>",
  "<path>:12:3",
  "<path>:2:4",
  ...Array(8).fill("cannot open <path>"),
];

test("redaction keeps only rooted app modules and removes network identifiers", () => {
  assert.deepEqual(filenameInputs.map((text) => scrub(text)), filenameOutputs);
  for (const action of ["opening", "writing", "loading", "saving", "parsing", "removing", "deleting", "failed to export"]) {
    assert.equal(scrub(action + " Example Notes — (1) & @ Home.資料"), action + " <path>");
    assert.equal(scrub(action + " src/core/engine.ts:1:2"), action + " src/core/engine.ts:1:2");
  }
  assert.deepEqual(privateInputs.map((text) => scrub(text)), cleanInputs);
  const module = new URL("../src/core/engine.ts", import.meta.url);
  assert.equal(scrub(fileURLToPath(module) + ":1:2"), "src/core/engine.ts:1:2");
  for (const path of ["/scratch/src/core/example.ts", "file:///tmp/web/src/page.tsx", "src/PrivateClient/file.ts", "other/assets/app.js", "src/core/../app.js"]) {
    assert.equal(scrub(path), "<path>");
  }
  for (const host of ["[2001:db8::1]:443", "2001:db8::2", "::1", "192.0.2.12:443"]) assert.equal(scrub(host), "<host>");
  assert.equal(scrub("connect 192.0.2.12:443"), "connect <host>");
  for (const key of ["EAI_AGAIN", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "getaddrinfo", "connect", "host", "hostname"]) {
    assert.equal(scrub(key + " lab-machine:80"), key + " <host>");
  }
  for (const action of ["failed to read", "ENOENT:", "EACCES: permission denied, open"]) {
    for (const file of ["Course Notes – @ # & (1).a", "Course Notes — Week 1.1234567890", "'Course Notes @ Home.mov'", "Course Notes @ Home/Week 1.mov"]) {
      assert.doesNotMatch(scrub(action + " " + file), /Course|Notes|Home|Week/);
    }
  }
  for (const location of ["src/core/engine.ts", "web/src/page.tsx", "assets/index-abc123.js"]) {
    assert.equal(scrub("failed to read " + location), "failed to read " + location);
  }
  assert.equal(scrub("cannot open Cours privé.pdf"), "cannot open <path>");
  assert.equal(scrub("Course Notes (Final) & Results.pdf"), "<path>");
  assert.equal(scrub("Error: unlink Class [A] #1 - Review.zip"), "Error: unlink <path>");
  assert.equal(scrub(cleanInputs.join("\n")), cleanInputs.join("\n"));
});

test("telemetry: scrub stays linear on 64 KB adversarial inputs (no ReDoS blowup)", () => {
  const cases: Array<[string, string]> = [
    ["long url", "a://" + "x".repeat(64_000)],
    ["repeated dots", "a.".repeat(32_000)],
    ["repeated dots + digit", "a.".repeat(32_000) + "1"],
    ["repeated dots + scheme", "a.".repeat(32_000) + "://secret"],
    ["path + spaces", "/a" + " ".repeat(64_000)],
    ["unclosed tags", "<".repeat(64_000)],
    ["email dots", "a@" + "b.".repeat(32_000)],
    ["at frame dots", "at " + "a.".repeat(32_000)],
  ];
  for (const [label, input] of cases) {
    const t0 = performance.now();
    const out = scrub(input);
    const dt = performance.now() - t0;
    assert.ok(dt < 250, `${label} took ${dt.toFixed(1)} ms (possible ReDoS)`);
    if (label === "long url" || label === "repeated dots + scheme") {
      assert.equal(out, "<url>", label);
    }
  }
});

test("telemetry: fingerprints ignore line numbers, build hashes and numbers in the message", () => {
  const a = fingerprint("window.error", "TypeError: x[3] is undefined", "at f (http://127.0.0.1:4610/assets/index-AbC12345.js:10:20)\nat g (index.js:3:4)");
  const b = fingerprint("window.error", "TypeError: x[7] is undefined", "at f (http://127.0.0.1:4611/assets/index-ZZZ98765.js:99:1)\nat g (index.js:8:9)");
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.notEqual(a, fingerprint("react", "TypeError: x[3] is undefined", "at f (index.js:1:1)"));
});

test("telemetry: off under tests, with ETUDE_TELEMETRY=0, and in an automated browser unless forced", async ctx => {
  assert.equal(telemetryAllowed({ NODE_TEST_CONTEXT: "child" }), false);
  assert.equal(telemetryAllowed({ NODE_TEST_CONTEXT: "child", ETUDE_TELEMETRY: "1" }), true);
  assert.equal(telemetryAllowed({ ETUDE_TELEMETRY: "0" }), false);
  assert.equal(telemetryAllowed({ ETUDE_TELEMETRY: "off" }, false), false);
  assert.equal(telemetryAllowed({}), true);
  assert.equal(telemetryAllowed({}, true), false);
  assert.equal(telemetryAllowed({ ETUDE_TELEMETRY: "1" }, true), true);
  // The in-process runner does not set the test child environment.
  if (process.execArgv.includes("--test-isolation=none") && process.env.NODE_TEST_CONTEXT === undefined) {
    process.env.NODE_TEST_CONTEXT = "child";
    ctx.after(() => { delete process.env.NODE_TEST_CONTEXT; });
  }
  // In this test process nothing is active, started or not.
  const e = await open(home());
  assert.equal(telemetryFor(e).report({ kind: "x", message: "boom" }), false);
  startTelemetry(e, { fetch: fakeServer().fetch });
  assert.equal(telemetryFor(e).active, false);
  assert.equal(telemetryFor(e).report({ kind: "x", message: "boom" }), false);
  telemetryFor(e).stop();
  e.close();
});

test("telemetry: the etude command and agents never start it", async () => {
  await withEnv("1", async () => {
    const dir = home();
    const out: string[] = [];
    const code = await run(["deck", "create", "Spanish"], { stdout: (s) => out.push(s), stderr: () => {}, stdin: () => "", isTTY: false, env: { ETUDE_HOME: dir } });
    assert.equal(code, 0, out.join(""));
    assert.equal(existsSync(join(dir, "telemetry-queue.json")), false);
    // Opened like the CLI does (no startTelemetry): nothing is queued even with both switches on.
    const e = await open(dir);
    e.updateSettings({ privacy: { errorReports: true, usageStats: true } });
    assert.equal(telemetryFor(e).active, false);
    assert.equal(telemetryFor(e).count("deck.create"), false);
    assert.equal(telemetryFor(e).report({ kind: "x", message: "boom" }), false);
    e.close();
  });
});

test("telemetry: error reports and usage stats on by default, both sent anonymously in batches", async () => {
  await withEnv("1", async () => {
    const dir = home();
    const e = await open(dir);
    assert.deepEqual(e.settings().privacy, { errorReports: true, usageStats: true });
    // Turning usageStats off stops counters/events while keeping error reports active.
    e.updateSettings({ privacy: { errorReports: true, usageStats: false } });
    const srv = fakeServer();
    let clock = Date.parse("2026-11-04T08:00:00Z");
    const t = startTelemetry(e, { platform: "mac", os: "Darwin 25.1", fetch: srv.fetch, now: () => clock, server: "https://telemetry.test" });
    assert.equal(t.report({ kind: "window.error", message: 'TypeError: card "Hola" broke', stack: "at f (/Users/alex/x.js:1:2)" }), true);
    t.report({ kind: "window.error", message: 'TypeError: card "Hola" broke', stack: "at f (/Users/alex/x.js:1:2)" });
    assert.equal(t.count("card.reviewed"), false); // usage off
    assert.equal(t.record({ event: "screen.view", screen: "decks" }), false); // usage off
    const queued = readFileSync(join(dir, "telemetry-queue.json"), "utf8");
    assert.ok(!queued.includes("Hola") && !queued.includes("alex"), queued);
    let r = await t.flush();
    assert.deepEqual(r, { sentErrors: 1, sentCounters: 0, sentEvents: 0 });
    assert.equal(srv.got.length, 1);
    assert.equal(srv.got[0].url, "https://telemetry.test/v1/telemetry/errors");
    const body = srv.got[0].body;
    assert.deepEqual(Object.keys(body).sort(), ["errors", "os", "platform", "traffic", "version"]);
    assert.equal(body.platform, "mac");
    assert.equal(body.errors[0].message, 'TypeError: card "…" broke');
    assert.equal(body.errors[0].stack, "at f (<path>:1:2)");
    assert.equal(body.errors[0].count, 2);
    assert.deepEqual(Object.keys(body.errors[0]).sort(), ["count", "fingerprint", "kind", "message", "stack"]);
    assert.deepEqual(t.pending(), { errors: 0, counters: 0, events: 0 });

    // Usage turned on: daily counters, app.open once a day, unknown names refused.
    e.updateSettings({ privacy: { errorReports: true, usageStats: true } });
    for (let i = 0; i < 3; i++) t.count("card.reviewed");
    t.count("app.open");
    t.count("app.open");
    assert.equal(t.count("deck.renamed"), false);
    r = await t.flush();
    assert.equal(r.sentCounters, 2);
    const ev = srv.got[1].body;
    assert.equal(srv.got[1].url, "https://telemetry.test/v1/telemetry/events");
    assert.deepEqual(Object.keys(ev).sort(), ["counters", "platform", "traffic", "version"]);
    assert.deepEqual(ev.counters.sort((a: any, b: any) => a.name.localeCompare(b.name)), [
      { day: "2026-11-04", name: "app.open", count: 1 },
      { day: "2026-11-04", name: "card.reviewed", count: 3 },
    ]);
    // The next day app.open counts again.
    clock += 86400_000;
    t.count("app.open");
    t.count("app.open");
    await t.flush();
    assert.deepEqual(srv.got[2].body.counters, [{ day: "2026-11-05", name: "app.open", count: 1 }]);
    t.stop();
    e.close();
  });
});

test("telemetry: kept on network errors, 429 and 5xx; dropped on a refusal; dropped after 7 days", async () => {
  await withEnv("1", async () => {
    const e = await open(home());
    e.updateSettings({ privacy: { errorReports: true, usageStats: true } });
    let status = 0;
    const srv = fakeServer(() => status);
    let clock = Date.parse("2026-11-04T08:00:00Z");
    const t = startTelemetry(e, { platform: "linux", os: "Linux 7.2", fetch: srv.fetch, now: () => clock });
    t.report({ kind: "core.error", message: "boom" });
    t.count("deck.create");
    for (status of [0, 429, 503]) {
      assert.deepEqual(await t.flush(), { sentErrors: 0, sentCounters: 0, sentEvents: 0 });
      assert.deepEqual(t.pending(), { errors: 1, counters: 1, events: 0 });
    }
    status = 422;
    await t.flush();
    assert.deepEqual(t.pending(), { errors: 0, counters: 0, events: 0 });
    // A week offline: dropped unsent.
    status = 0;
    t.report({ kind: "core.error", message: "later" });
    t.count("deck.create");
    clock += 8 * 86400_000;
    status = 200;
    const before = srv.got.length;
    assert.deepEqual(await t.flush(), { sentErrors: 0, sentCounters: 0, sentEvents: 0 });
    assert.equal(srv.got.length, before);
    assert.deepEqual(t.pending(), { errors: 0, counters: 0, events: 0 });
    t.stop();
    e.close();
  });
});

test("telemetry: turning a switch off drops what was queued at once and stops sending", async () => {
  await withEnv("1", async () => {
    const dir = home();
    const e = await open(dir);
    e.updateSettings({ privacy: { errorReports: true, usageStats: true } });
    const srv = fakeServer();
    startTelemetry(e, { platform: "web", os: "Linux", fetch: srv.fetch });
    const app = createApp(e);
    const req = (method: string, path: string, body?: unknown) => app.request(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    // The window's report and event routes, and the route-based counters.
    assert.deepEqual(await (await req("POST", "/api/telemetry/report", { kind: "window.error", message: "TypeError: boom", stack: "at x" })).json(), { queued: true });
    assert.deepEqual(await (await req("POST", "/api/telemetry/event", { name: "market.open" })).json(), { counted: true });
    assert.equal((await req("POST", "/api/telemetry/event", { name: "nope" })).status, 400);
    assert.equal((await req("POST", "/api/decks", { name: "French" })).status < 300, true);
    const status = await (await req("GET", "/api/telemetry")).json();
    assert.equal(status.active, true);
    assert.deepEqual(status.pending, { errors: 1, counters: 2, events: 0 });
    // Off in Settings → Privacy: gone from the queue before anything is sent.
    await req("PATCH", "/api/settings", { privacy: { errorReports: false, usageStats: false } });
    assert.deepEqual((await (await req("GET", "/api/telemetry")).json()).pending, { errors: 0, counters: 0, events: 0 });
    assert.equal(JSON.parse(readFileSync(join(dir, "telemetry-queue.json"), "utf8")).errors.length, 0);
    assert.deepEqual(await (await req("POST", "/api/telemetry/report", { message: "again" })).json(), { queued: false });
    await req("POST", "/api/decks", { name: "German" });
    await req("POST", "/api/telemetry/flush");
    assert.equal(srv.got.length, 0);
    // Only true or false.
    assert.equal((await req("PATCH", "/api/settings", { privacy: { usageStats: "yes" } })).status, 400);
    telemetryFor(e).stop();
    e.close();
  });
});

test("telemetry: route counters and the event list", () => {
  assert.equal(usageEventFor("POST", "/api/study/submit"), "card.reviewed");
  assert.equal(usageEventFor("POST", "/api/anki/import"), "import.anki");
  assert.equal(usageEventFor("PUT", "/api/types/basic"), "type.edit");
  assert.equal(usageEventFor("PUT", "/api/types/basic/prefs"), null);
  assert.equal(usageEventFor("POST", "/api/agent/conversations/c1/messages"), "ask.message");
  assert.equal(usageEventFor("GET", "/api/decks"), null);
  assert.equal(new Set(EVENT_NAMES).size, EVENT_NAMES.length);
  assert.equal(osFromUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)"), "iOS 26.1");
  assert.equal(osFromUserAgent("Mozilla/5.0 (Linux; Android 16; Pixel 9)"), "Android 16");
});

test("browser crypto shim supports base64url digest and update", async () => {
  const nodeCrypto = await import("node:crypto");
  const shim = await import("../src/browser/shims/crypto.ts");
  assert.equal(
    shim.createHash("sha1").update("market-cover-bytes").digest("base64url"),
    nodeCrypto.createHash("sha1").update("market-cover-bytes").digest("base64url"),
  );
  const b64u = nodeCrypto.createHash("sha256").update("abc").digest("base64url");
  assert.equal(
    shim.createHash("sha256").update(b64u, "base64url").digest("hex"),
    nodeCrypto.createHash("sha256").update(b64u, "base64url").digest("hex"),
  );
});

test("telemetry: AcpError returns 409 without queueing a core.error crash report", async () => {
  await withEnv("1", async () => {
    const dir = home();
    const e = await open(dir);
    e.updateSettings({
      ai: {
        ...e.settings().ai,
        assistantEnabled: true,
        agents: [{ id: "missing-cli", name: "Missing", command: "etude-definitely-not-installed-cli-xyz", args: [] }],
      },
    });
    const prof = e.agentProfiles().profiles[0];
    e.updateSettings({
      agentProfiles: [{ ...prof, brain: { kind: "external", agent: "missing-cli" } }],
    });
    const srv = fakeServer();
    startTelemetry(e, { platform: "linux", os: "Linux 6.18", fetch: srv.fetch });
    const app = createApp(e);
    const res = await app.request(`/api/agent/controls?profile=${encodeURIComponent(prof.id)}&warm=1`);
    assert.equal(res.status, 409);
    const body = (await res.json()) as { error?: string };
    assert.match(body.error ?? "", /isn't installed or isn't on the PATH/);
    assert.deepEqual(telemetryFor(e).pending(), { errors: 0, counters: 0, events: 0 });
    telemetryFor(e).stop();
    e.close();
  });
});

test("telemetry v2: structured events, Market vs hashed private decks, props guardrails, resetId and /api/telemetry/track", async () => {
  await withEnv("1", async () => {
    const dir = home();
    const e = await open(dir);
    // Register a Market deck so resolveDeck maps it to its public slug.
    e.db.setSetting("market", {
      installed: {
        "hanzi-daoshi": { kind: "deck", name: "Hanzi Daoshi", version: "1.0.0", updated: "2026-12-01", at: "2026-12-01", ids: ["Hanzi Daoshi"] },
      },
    });
    const srv = fakeServer();
    let clock = Date.parse("2026-12-07T12:00:00Z");
    const t = startTelemetry(e, { platform: "ios", os: "iOS 26.1", fetch: srv.fetch, now: () => clock, server: "https://telemetry.test" });
    const app = createApp(e);
    const req = (method: string, path: string, body?: unknown) =>
      app.request(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

    // Sanitizer strips spaces/PII/URLs/long digits while keeping safe tokens, numbers and booleans.
    assert.deepEqual(
      sanitizeProps({
        ok_token: "lesson-3",
        rating: 3,
        used_hint: true,
        bad_prose: "my secret card text",
        bad_email: "ana@example.com",
        bad_url: "https://secret.example/a",
        bad_digits: "123456789",
        bad_obj: { a: 1 },
      }),
      { ok_token: "lesson-3", rating: 3, used_hint: true },
    );

    // Queue via HTTP routes: Market subdeck resolves to slug; private deck resolves to salted hash.
    assert.deepEqual(
      await (
        await req("POST", "/api/telemetry/track", {
          events: [
            { event: "session.start", screen: "decks", props: { trigger: "cold_launch" } },
            { event: "deck.open", screen: "decks", deckName: "Hanzi Daoshi::Unit 1" },
            { event: "study.start", screen: "study", deckName: "My Secret Therapy Notes::Session 4", props: { queue_size: 5, leak: "do not send spaces" } },
            { event: "deck.event", screen: "study", target: "stroke_replay", deckName: "Hanzi Daoshi", props: { stage: "lesson-1" } },
            { event: "unknown.future.event", screen: "study" },
          ],
        })
      ).json(),
      { queued: 4 },
    );
    clock += 10_000;
    assert.deepEqual(await (await req("POST", "/api/telemetry/session/end", { reason: "background", screen: "study", flush: false })).json(), { ended: true });

    // Private deck name must never appear in telemetry-queue.json on disk.
    const rawQueue = readFileSync(join(dir, "telemetry-queue.json"), "utf8");
    assert.ok(!rawQueue.includes("Therapy") && !rawQueue.includes("do not send"), rawQueue);
    assert.deepEqual(t.pending(), { errors: 0, counters: 0, events: 5 });

    const flushed = await t.flush();
    assert.deepEqual(flushed, { sentErrors: 0, sentCounters: 0, sentEvents: 5 });
    assert.equal(srv.got.length, 1);
    assert.equal(srv.got[0].url, "https://telemetry.test/v1/telemetry/batch");
    const batch = srv.got[0].body;
    assert.match(batch.install_id, /^[0-9a-f-]{36}$/);
    assert.equal(batch.platform, "ios");
    assert.equal(batch.events.length, 5);
    assert.deepEqual(batch.events.map((x: any) => x.seq), [0, 1, 2, 3, 4]);
    assert.equal(batch.events[1].deck_source, "market");
    assert.equal(batch.events[1].deck_id, "hanzi-daoshi");
    assert.equal(batch.events[2].deck_source, "custom");
    assert.match(batch.events[2].deck_id, /^h_[0-9a-f]{16}$/);
    assert.deepEqual(batch.events[2].props, { queue_size: 5 });
    assert.equal(batch.events[4].event, "session.end");
    assert.equal(batch.events[4].props.duration_ms, 10_000);
    assert.equal(batch.events[4].props.reason, "background");

    // Resetting the anonymous ID rotates both install_id and private deck hashes, and drops queued events.
    const firstInstallId = batch.install_id;
    const firstPrivateHash = batch.events[2].deck_id;
    t.record({ event: "screen.view", screen: "notes" });
    assert.equal(t.pending().events, 1);
    const resetRes = await (await req("POST", "/api/telemetry/reset-id")).json();
    assert.deepEqual(resetRes, { ok: true, reset: true, installId: resetRes.installId });
    assert.notEqual(resetRes.installId, firstInstallId);
    assert.equal(t.pending().events, 0);
    t.record({ event: "deck.open", screen: "decks", deckName: "My Secret Therapy Notes" });
    await t.flush();
    assert.equal(srv.got[1].body.install_id, resetRes.installId);
    assert.notEqual(srv.got[1].body.events[0].deck_id, firstPrivateHash);
    assert.equal(new Set(STREAM_EVENT_NAMES).size, STREAM_EVENT_NAMES.length);

    t.stop();
    e.close();
  });
});

async function queuedCollection(ctx: TestContext) {
  const dir = home();
  const file = join(dir, "telemetry-queue.json");
  let current: Etude | undefined = await open(dir);
  function close() {
    current?.close();
    current = undefined;
  }
  ctx.after(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { dir, file, e: current, close, reopen: async () => (current = await open(dir)) };
}

for (const live of [false, true]) {
  test(`CLI privacy opt-out purges the ${live ? "active" : "offline"} queue only after commit`, async (ctx) => {
    const { dir, file, e, close, reopen } = await queuedCollection(ctx);
    const srv = fakeServer();
    const settings = async (...args: string[]) => {
      let err = "";
      const code = await run(["settings", ...args], {
        stdout: () => {}, stderr: (s) => { err += s; }, stdin: () => "", isTTY: false, env: { ETUDE_HOME: dir },
      }, live ? { etude: e } : {});
      assert.equal(code, 0, err);
    };
    await withEnv("1", async () => {
      const t = startTelemetry(e, { fetch: srv.fetch });
      t.report({ kind: "error", message: "offline" });
      t.count("app.open");
      t.record({ event: "deck.open", deckName: "sample" });
      const before = readFileSync(file, "utf8");
      assert.ok(JSON.parse(before).installId && JSON.parse(before).deckSalt);
      assert.deepEqual(t.pending(), { errors: 1, counters: 1, events: 1 });
      if (!live) close();
      const off = ["set", "privacy.errorReports=false", "privacy.usageStats=false"];
      await settings(...off, "--dry-run");
      assert.equal(readFileSync(file, "utf8"), before);
      if (live) assert.deepEqual(t.pending(), { errors: 1, counters: 1, events: 1 });
      await settings(...off);
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { errors: [], counters: {}, events: [], reconciledRevocations: { errors: 1, usage: 1 } });
      if (live) assert.deepEqual(t.pending(), { errors: 0, counters: 0, events: 0 });
      await settings("unset", "privacy");
      const enabled = live ? e : await reopen();
      assert.deepEqual(enabled.settings().privacy, DEFAULT_PRIVACY);
      await startTelemetry(enabled, { fetch: srv.fetch }).flush();
      assert.deepEqual(srv.got, []);
    });
  });
}

test("three overlapping flushes submit two increments exactly once", async (ctx) => {
  const { e } = await queuedCollection(ctx);
  await withEnv("1", async () => {
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const counts: number[] = [];
    const t = startTelemetry(e, { fetch: async (_, init) => {
      counts.push(JSON.parse(init.body).counters[0].count);
      started.resolve();
      await release.promise;
      return { status: 200 };
    } });
    t.count("market.open");
    const first = t.flush();
    await started.promise;
    t.count("market.open");
    const joined = [t.flush(), t.flush()];
    release.resolve();
    await Promise.all([first, ...joined]);
    assert.deepEqual(counts, [1, 1]);
    assert.equal(t.pending().counters, 0);
  });
});

const operands = [
  ["cannot open Sample Seminar.📒", "cannot open <path>"],
  ["File: Course Notes._draft", "File: <path>"],
  ["File: Research Notes.研究_記録", "File: <path>"],
  ["Failed to upload Example Notes.資料 (too large)", "Failed to upload <path> (too large)"],
  ["Course Notes.資料 could not be loaded", "<path> could not be loaded"],
  ["Lecture on Reading Comprehension.pdf is missing", "<path> is missing"],
  ["Saving Report — Draft.📝 failed", "Saving <path> failed"],
  ["Notes._bak at src/core/notes.ts:42:3", "<path> at src/core/notes.ts:42:3"],
  ["Error opening Sample Seminar — permission denied", "Error opening <path> — permission denied"],
  ["ENOENT: Example Notes; File: Draft", "ENOENT: <path>; File: <path>"],
  ["cannot read Sample Seminar at assets/index-ab12.js:1:2", "cannot read <path> at assets/index-ab12.js:1:2"],
  ["File: Notes.📒 (web/src/view.tsx:8:9)", "File: <path> (web/src/view.tsx:8:9)"],
  ["ENOENT: no such file or directory, open Example Notes", "ENOENT: <path>, open <path>"],
  ["at load (Sample Seminar.資料:1:2)", "at load (<path>:1:2)"],
  ["Saving Draft — Week 1.📒 was interrupted at Object.save (desktop/app.ts:1:2)", "Saving <path> was interrupted at Object.save (desktop/app.ts:1:2)"],
  ["File:Course Notes.📒", "File:<path>"],
  ["EACCES:Sample Seminar", "EACCES:<path>"],
  ["Report: Course Notes.資料 could not be loaded", "<path> could not be loaded"],
  ["Error: Lecture on Host Names._draft is missing", "Error: <path> is missing"],
];
const punctuated = [
  ["Sample Draft, Reading Notes.📚 is missing", "<path> is missing"],
  ["Sample Draft; Winter.研究", "<path>"],
  ["Reading, Writing and Arithmetic.pdf", "<path>"],
  ["Sample Draft; Opening (Part 2) — Reading._記録:5:2", "<path>:5:2"],
  ["cannot open Sample Draft, Writing (Final); Opening.📚 at src/core/engine.ts:1:2", "cannot open <path> at src/core/engine.ts:1:2"],
  ["Reading; Writing, Opening — Notes._bak at render (web/src/view.tsx:3:9)", "<path> at render (web/src/view.tsx:3:9)"],
  ["at load (Sample Draft; Reading.資料:5:2)", "at load (<path>:5:2)"],
  ["File: Draft, Opening.🗂️ is missing at assets/index-ab12.js:1:2", "File: <path> is missing at assets/index-ab12.js:1:2"],
  ["at load (/scratch/Sample Draft; Winter.研究:1:2)", "at load (<path>:1:2)"],
  ["C:\\SampleClass\\Draft, Reading Notes.📚 is missing", "<path> is missing"],
];
const privateTitles = [
  ["Sample Draft; Winter (1.2.3.4).研究", "<path>"],
  ["File: Sample Draft; Winter <Final>.研究", "File: <path>"],
  ["Sample Draft/Reading Notes.研究", "<path>"],
  ["Sample Draft/Reading Notes", "<path>"],
  ["Sample Draft (1.2.3.4)/Reading Notes", "<path>"],
  ["at load (Sample Draft\\Reading Notes (1.2.3.4).📒:3:5)", "at load (<path>:3:5)"],
  ["Sample <Final>, Reading Notes (v1.2.3.4)._記録 at src/core/notes.ts:4:5", "<path> at src/core/notes.ts:4:5"],
  ["Saving Sample Folder/Opening <Final>; Winter.🗂️ at render (web/src/view.tsx:3:9)", "Saving <path> at render (web/src/view.tsx:3:9)"],
  ["File: Sample <host>; Draft (1.2.3.4).📒 at desktop/app.ts:1:2", "File: <path> at desktop/app.ts:1:2"],
  ["Sample Team/Reading, Writing <Final>._backup at assets/index-ab12.js:1:2", "<path> at assets/index-ab12.js:1:2"],
];
const dottedTitles = [
  ["File: Sample Folder/Reading Notes <Final> (1.2.3.4) Winter Project at src/core/engine.ts:1:2", "File: <path> at src/core/engine.ts:1:2"],
  ["Sample Draft/Reading v1.2 Final Notes", "<path>"],
  ["Saving Sample (1.2.3.4) — 冬の計画 at render (web/src/view.tsx:3:9)", "Saving <path> at render (web/src/view.tsx:3:9)"],
  ["Sample v1.2; Winter (Final) Notes at desktop/app.ts:1:2", "<path> at desktop/app.ts:1:2"],
  ["at load (Sample Draft\\Reading v1.2 (Final) Notes:3:5)", "at load (<path>:3:5)"],
  ["Sample Folder/Notes (1.2.3.4) Winter Project is missing", "<path> is missing"],
  ["File: Sample (Winter) <Final> Project at src/core/engine.ts:1:2", "File: <path> at src/core/engine.ts:1:2"],
  ["Saving <Final> Winter, Project — Part 1 (web/src/view.tsx:1:2)", "Saving <path> (web/src/view.tsx:1:2)"],
];
const redactionCases = [[privateInputs, cleanInputs], [filenameInputs, filenameOutputs],
  ...[operands.slice(0, 6), operands.slice(6, 11), operands.slice(11, 15), operands.slice(15), punctuated.slice(0, 4), punctuated.slice(4), privateTitles.slice(0, 6), privateTitles.slice(6), dottedTitles].map((cases) => [cases.map(([input]) => input), cases.map(([, output]) => output)]),
];

test("file operands and adjacent app frames survive repeated scrubbing", () => {
  for (const [input, output] of [...operands, ...punctuated, ...privateTitles, ...dottedTitles]) {
    assert.equal(scrub(input), output, input);
    assert.equal(scrub(output), output);
  }
});
for (const [inputs, outputs] of redactionCases) test(`serialized reports remove private locations from both new and previously queued messages and stacks (${inputs.length} cases)`, async (ctx) => {
  const { file, e } = await queuedCollection(ctx);
  await withEnv("1", async () => {
    const bodies: string[] = [];
    const message = ["read ~/Documents/SampleClass/StudyPlan.md:2:4 via https://fixture.example.test/app.js:2:4", ...inputs].join("\n");
    const stack = [
      "at open (file:///scratch/SampleClass/StudyPlan.md:2:4)",
      "at copy (C:\\SampleClass\\StudyPlan.md:1:2)",
      "at load (/SampleClass/StudyPlan.md:2:4)",
      "fetch@wss://fixture.example.test/app.js:2:4",
      "at render (web/src/view.tsx:8:9)",
      ...inputs,
    ].join("\n");
    writeFileSync(file, JSON.stringify({ errors: [{ kind: "legacy", message, stack, at: Date.now(), count: 1, version: "1", platform: "web", os: "Linux" }] }));
    const t = startTelemetry(e, { fetch: async (_, init) => {
      bodies.push(init.body);
      return { status: 200 };
    } });
    const migrated = JSON.parse(readFileSync(file, "utf8")).errors[0];
    for (const field of [migrated.message, migrated.stack]) assert.ok(field.endsWith(outputs.join("\n")), field);
    assert.ok(t.report({ kind: "error", message, stack }));
    assert.equal((await t.flush()).sentErrors, 2);
    assert.equal(bodies.length, 2);
    for (const body of bodies) {
      assert.doesNotMatch(body, /Sample Seminar|Example Notes|資料|Course Notes|Week 1|Documents|SampleClass|StudyPlan|fixture|example\.test|app\.js|scratch/i);
      assert.match(body, /<path>:2:4/);
      assert.match(body, /<url>:2:4/);
      const [report] = JSON.parse(body).errors;
      for (const field of [report.message, report.stack]) assert.ok(field.endsWith(outputs.join("\n")), field);
      assert.match(body, /render \(web\/src\/view\.tsx:8:9\)/);
    }
  });
});

test("a running app observes a separate CLI opt-out even if usage is re-enabled before its next flush", async (ctx) => {
  const { dir, file, e } = await queuedCollection(ctx);
  const cli = fileURLToPath(new URL("../src/cli/main.ts", import.meta.url));
  await withEnv("1", async () => {
    const srv = fakeServer();
    const t = startTelemetry(e, { fetch: srv.fetch });
    t.report({ kind: "error", message: "keep" });
    t.count("app.open");
    t.record({ event: "study.start" });
    const before = JSON.parse(readFileSync(file, "utf8"));
    for (const value of [false, true]) {
      execFileSync(process.execPath, [cli, "settings", "set", `privacy.usageStats=${value}`], {
        env: { ...process.env, ETUDE_HOME: dir, ETUDE_DB: e.path },
        stdio: ["ignore", "ignore", "inherit"],
      });
    }
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { errors: before.errors, counters: {}, events: [], reconciledRevocations: { errors: 0, usage: 1 } });
    assert.deepEqual(await t.flush(), { sentErrors: 1, sentCounters: 0, sentEvents: 0 });
    assert.equal(srv.got.length, 1);
    t.record({ event: "study.start" });
    const after = JSON.parse(readFileSync(file, "utf8"));
    assert.notEqual(after.installId, before.installId);
    assert.notEqual(after.deckSalt, before.deckSalt);
    assert.notEqual(after.events[0].session_id, before.events[0].session_id);
  });
});

for (const [inputs, outputs] of redactionCases) test(`browser reports are scrubbed before crossing the local API boundary (${inputs.length} cases)`, async () => {
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../web/src/lib/telemetry.ts", import.meta.url)),
    external: ["react", "@/lib/api"],
    transform: { define: { "import.meta.env.DEV": "false" } },
  });
  try {
    const { output } = await bundle.generate({ format: "cjs" });
    const sent = Promise.withResolvers<string>();
    const api = {
      telemetry: async () => ({ active: true, forced: true }),
      telemetryReport: async (body: unknown) => sent.resolve(JSON.stringify(body)),
    };
    const exports = {} as { reportError(kind: string, error: Error): void };
    new Function("exports", "require", "navigator", output[0].code)(exports, () => ({ api }), {});
    const error = new Error(["failed to load file:///SampleClass/StudyPlan.md", ...inputs].join("\n"));
    error.stack = ["at view (https://fixture.example.test/app.js:2:4)", ...inputs].join("\n");
    exports.reportError("window.error", error);
    const body = await sent.promise;
    for (const field of [JSON.parse(body).message, JSON.parse(body).stack]) assert.ok(field.endsWith(outputs.join("\n")), field);
    assert.doesNotMatch(body, /Sample Seminar|Example Notes|資料|Course Notes|Week 1|SampleClass|StudyPlan|fixture|example\.test|app\.js/);
    assert.match(body, /<url>:2:4/);
    assert.match(body, /<path>/);

    const headless = { webdriver: false, userAgent: "HeadlessChrome/130" };
    const reports: unknown[] = [];
    const unforced = {
      telemetry: async () => ({ active: true, forced: false }),
      telemetryReport: async (report: unknown) => { reports.push(report); },
    };
    new Function("exports", "require", "navigator", output[0].code)(exports, () => ({ api: unforced }), headless);
    exports.reportError("window.error", error);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual(reports, []);
  } finally {
    await bundle.close();
  }
});

test("engine privacy reconciliation skips open transactions and preserves enabled usage data after commit", async (ctx) => {
  const { file, e } = await queuedCollection(ctx);
  await withEnv("1", async () => {
    const srv = fakeServer();
    const t = startTelemetry(e, { fetch: srv.fetch });
    t.report({ kind: "error", message: "discard" });
    t.count("market.open");
    t.record({ event: "market.open" });
    const before = readFileSync(file, "utf8");
    const patch = { privacy: { errorReports: false, usageStats: true } };
    assert.throws(() => e.db.tx(() => {
      reconcileTelemetryPrivacy(e, e.updateSettings(patch));
      throw new Error("rollback");
    }), /rollback/);
    assert.equal(readFileSync(file, "utf8"), before);
    assert.deepEqual(t.pending(), { errors: 1, counters: 1, events: 1 });
    reconcileTelemetryPrivacy(e, e.updateSettings(patch));
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { ...JSON.parse(before), errors: [], reconciledRevocations: { errors: 1, usage: 0 } });
    assert.deepEqual(await t.flush(), { sentErrors: 0, sentCounters: 1, sentEvents: 1 });
  });
});

test("privacy follows the outer commit and ignores rolled-back settings", async (ctx) => {
  const { file, e } = await queuedCollection(ctx);
  await withEnv("1", () => {
    const t = startTelemetry(e, { fetch: fakeServer().fetch });
    t.report({ kind: "error", message: "queued" });
    t.count("app.open");
    t.record({ event: "screen.view" });
    const before = readFileSync(file, "utf8");
    assert.ok(JSON.parse(before).installId && JSON.parse(before).deckSalt);
    const disable = () => e.updateSettings({ privacy: { errorReports: false, usageStats: false } });
    assert.throws(() => e.db.tx(() => {
      e.db.tx(disable);
      throw new Error("rollback");
    }), /rollback/);
    e.db.tx(() => {});
    assert.equal(readFileSync(file, "utf8"), before);
    e.db.tx(() => {
      disable();
      assert.equal(readFileSync(file, "utf8"), before);
    });
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { errors: [], counters: {}, events: [], reconciledRevocations: { errors: 1, usage: 1 } });
    assert.equal(t.endSession(), false);
  });
});

test("direct and HTTP reset while opted out keep identity purged", async (ctx) => {
  const { file, e } = await queuedCollection(ctx);
  const t = telemetryFor(e);
  t.resetId();
  e.updateSettings({ privacy: { usageStats: false, errorReports: true } });
  const empty = { errors: [], counters: {}, events: [], reconciledRevocations: { errors: 0, usage: 1 } };
  assert.equal(t.resetId(), null);
  assert.deepEqual(t.resolveDeck("sample"), { deckSource: "", deckId: "" });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), empty);
  const res = await createApp(e).request("/api/telemetry/reset-id", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, reset: false, reason: "usage_stats_disabled" });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), empty);
});

for (const scenario of ["repeat", "disable usage", "disable errors during counters", "disable errors during events"]) {
  test(`in-flight acknowledgment handles ${scenario}`, async (ctx) => {
    const { e, file } = await queuedCollection(ctx);
    await withEnv("1", async () => {
      const started = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      const counts: number[] = [];
      const t = startTelemetry(e, { fetch: async (_, init) => {
        const { errors, counters, events } = JSON.parse(init.body);
        counts.push(errors?.[0].count ?? counters?.[0].count ?? events.length);
        started.resolve();
        await resume.promise;
        return { status: 200 };
      } });
      const report = () => t.report({ kind: "error", message: "repeat" });
      const usage = scenario.startsWith("disable errors");
      if (!usage) report();
      if (scenario === "disable usage" || scenario.endsWith("counters")) t.count("market.open");
      if (scenario === "disable usage" || scenario.endsWith("events")) t.record({ event: "screen.view" });
      const first = t.flush();
      await started.promise;
      if (scenario === "repeat") report();
      else {
        if (usage) report();
        e.updateSettings({ privacy: { errorReports: !usage, usageStats: usage } });
      }
      resume.resolve();
      await first;
      await t.flush();
      assert.deepEqual(counts, scenario === "repeat" ? [1, 1] : [1]);
      assert.deepEqual(t.pending(), { errors: 0, counters: 0, events: 0 });
      if (scenario === "disable usage") assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { errors: [], counters: {}, events: [], reconciledRevocations: { errors: 0, usage: 1 } });
    });
  });
}

test("a concurrent opt-out waits for the writer paused at queue replacement", async (ctx) => {
  const { dir, e, file } = await queuedCollection(ctx);
  const committed = new Int32Array(new SharedArrayBuffer(4));
  const source = `
    import { parentPort, workerData } from "node:worker_threads";
    const { Etude } = await import(workerData.engine);
    const collection = await Etude.open(workerData.path, { home: workerData.dir });
    parentPort.once("message", () => {
      try {
        collection.db.tx(() => {
          collection.db.afterCommit(() => {
            Atomics.store(workerData.committed, 0, 1);
            Atomics.notify(workerData.committed, 0);
          });
          collection.updateSettings({ privacy: { usageStats: false, errorReports: false } });
        });
      } finally {
        collection.close();
      }
    });
    parentPort.postMessage("ready");
  `;
  const worker = new Worker(new URL("data:text/javascript," + encodeURIComponent(source)), {
    workerData: { dir, path: e.path, engine: new URL("../src/core/engine.ts", import.meta.url).href, committed },
  });
  try {
    await once(worker, "message");
    const exited = once(worker, "exit");
    await withEnv("1", async () => {
      const t = startTelemetry(e, { fetch: fakeServer().fetch });
      t.report({ kind: "error", message: "pending" });
      t.record({ event: "screen.view" });
      const rename = fs.renameSync;
      const hook = ctx.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
        if (to === file) {
          worker.postMessage("commit");
          assert.notEqual(Atomics.wait(committed, 0, 0, 10_000), "timed-out");
          assert.throws(() => withTelemetryQueueLock(dir, () => {}, 0), /locked/);
        }
        rename(from, to);
      });
      try {
        syncBuiltinESMExports();
        assert.ok(t.count("market.open"));
      } finally {
        hook.mock.restore();
        syncBuiltinESMExports();
      }
      assert.equal(Atomics.load(committed, 0), 1);
      assert.deepEqual(await exited, [0]);
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { errors: [], counters: {}, events: [], reconciledRevocations: { errors: 1, usage: 1 } });
      assert.equal(t.record({ event: "screen.view" }), false);
    });
  } finally {
    await worker.terminate();
  }
});

test("privacy and category generations commit atomically, including repeated explicit opt-outs", async (ctx) => {
  const { e } = await queuedCollection(ctx);
  const write = e.db.setSetting.bind(e.db);
  const hook = ctx.mock.method(e.db, "setSetting", (key: string, value: unknown) => {
    write(key, value);
    if (key === "telemetry_revocations") throw new Error("failed generation write");
  });
  const disable = () => e.updateSettings({ privacy: { usageStats: false } });
  assert.throws(disable, /failed generation write/);
  hook.mock.restore();
  assert.deepEqual(e.settings().privacy, DEFAULT_PRIVACY);
  assert.equal(e.db.setting("telemetry_revocations", null), null);
  disable();
  disable();
  e.updateSettings({ privacy: { errorReports: false } });
  assert.deepEqual(e.db.setting("telemetry_revocations", null), { errors: 1, usage: 2 });
});

for (const scenario of ["delayed", "failed"]) {
  test(`re-enabling before a ${scenario} opt-out hook cannot restore revoked data`, async (ctx) => {
    const { e, file, close, reopen } = await queuedCollection(ctx);
    await withEnv("1", async () => {
      const srv = fakeServer();
      const t = startTelemetry(e, { fetch: srv.fetch });
      t.report({ kind: "error", message: "old" });
      t.count("app.open");
      t.record({ event: "deck.open", deckName: "sample" });
      const original = readFileSync(file, "utf8");
      const disable = () => e.updateSettings({ privacy: { errorReports: false, usageStats: false } });
      const enable = () => e.updateSettings({ privacy: DEFAULT_PRIVACY });
      if (scenario === "delayed") {
        e.db.tx(() => {
          e.db.afterCommit(() => {
            assert.equal(readFileSync(file, "utf8"), original);
            enable();
            assert.deepEqual(t.pending(), { errors: 0, counters: 0, events: 0 });
          });
          disable();
        });
      } else {
        const rename = fs.renameSync;
        const hook = ctx.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
          if (to === file) throw new Error("queue unavailable");
          rename(from, to);
        });
        try {
          syncBuiltinESMExports();
          assert.throws(() => e.db.tx(disable), /post-commit hook failed/);
        } finally {
          hook.mock.restore();
          syncBuiltinESMExports();
        }
        assert.equal(readFileSync(file, "utf8"), original);
        enable();
      }
      close();
      const fresh = startTelemetry(await reopen(), { fetch: srv.fetch });
      await fresh.flush();
      assert.deepEqual(srv.got, []);
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
        errors: [], counters: {}, events: [], reconciledRevocations: { errors: 1, usage: 1 },
      });
      fresh.record({ event: "deck.open", deckName: "sample" });
      const after = JSON.parse(readFileSync(file, "utf8"));
      assert.notEqual(after.installId, JSON.parse(original).installId);
      assert.notEqual(after.deckSalt, JSON.parse(original).deckSalt);
    });
  });
}

for (const category of ["errors", "counters", "events"]) {
  test(`a stale ${category} acknowledgment leaves the new generation intact`, async (ctx) => {
    const { e, file } = await queuedCollection(ctx);
    await withEnv("1", async () => {
      const started = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      const now = Date.now();
      const sent: number[] = [];
      const t = startTelemetry(e, { now: () => now, fetch: async (_, init) => {
        const batch = JSON.parse(init.body)[category];
        sent.push(batch[0].count ?? batch.length);
        started.resolve();
        await resume.promise;
        return { status: 200 };
      } });
      const record = (n: number) => {
        for (let i = 0; i < n; i++) {
          if (category === "errors") t.report({ kind: "error", message: "repeat" });
          else if (category === "counters") t.count("market.open");
          else t.record({ event: "screen.view" });
        }
      };
      record(3);
      const first = t.flush();
      await started.promise;
      const key = category === "errors" ? "errorReports" : "usageStats";
      e.updateSettings({ privacy: { [key]: false } });
      e.updateSettings({ privacy: { [key]: true } });
      record(2);
      resume.resolve();
      assert.deepEqual(await first, { sentErrors: 0, sentCounters: 0, sentEvents: 0 });
      assert.deepEqual(sent, [3]);
      const queue = JSON.parse(readFileSync(file, "utf8"));
      assert.equal(category === "errors" ? queue.errors[0]?.count : category === "counters" ? Object.values(queue.counters)[0] : queue.events.length, 2);
      await t.flush();
      assert.deepEqual(sent, [3, 2]);
    });
  });
}

test("two instances share one flush claim and recover an expired owner", async (ctx) => {
  const { dir, e, file } = await queuedCollection(ctx);
  const second = await open(dir);
  try {
    await withEnv("1", async () => {
      const started = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      let calls = 0;
      const fetch = async () => {
        if (++calls === 1) {
          started.resolve();
          await resume.promise;
        }
        return { status: 200 };
      };
      const a = startTelemetry(e, { fetch });
      const b = startTelemetry(second, { fetch });
      a.report({ kind: "error", message: "once" });
      const first = a.flush();
      await started.promise;
      const other = await b.flush();
      resume.resolve();
      await first;
      assert.equal(calls, 1);
      assert.equal(other.sentErrors, 0);
      assert.equal(b.pending().errors, 0);
      b.report({ kind: "error", message: "next" });
      const queue = JSON.parse(readFileSync(file, "utf8"));
      assert.equal(queue.flushClaim, undefined);
      writeFileSync(file, JSON.stringify({ ...queue, flushClaim: { ownerId: "expired", expiresAt: 1 } }));
      assert.equal((await b.flush()).sentErrors, 1);
      assert.equal(calls, 2);
    });
  } finally {
    second.close();
  }
});

test("a concurrent opt-out cannot stamp a stale write with the new generation", async (ctx) => {
  const { dir, e } = await queuedCollection(ctx);
  const other = await open(dir);
  try {
    await withEnv("1", async () => {
      const srv = fakeServer();
      const t = startTelemetry(e, { fetch: srv.fetch });
      const delayed: (() => void)[] = [];
      ctx.mock.method(other.db, "afterCommit", (hook: () => void) => { delayed.push(hook); });
      const settings = e.settings.bind(e);
      ctx.mock.method(e, "settings", () => {
        const stale = settings();
        other.updateSettings({ privacy: { usageStats: false } });
        return stale;
      }, { times: 1 });
      const counted = t.count("market.open");
      other.updateSettings({ privacy: { usageStats: true } });
      for (const hook of delayed) hook();
      await t.flush();
      assert.deepEqual(srv.got, []);
      assert.equal(counted, false);
    });
  } finally {
    other.close();
  }
});

test("telemetry: recordBatch and /api/telemetry/track write N events in a single queue lock and rename", async (ctx) => {
  const { file, e } = await queuedCollection(ctx);
  await withEnv("1", async () => {
    const srv = fakeServer();
    const t = startTelemetry(e, { platform: "linux", os: "Linux 6.18", fetch: srv.fetch });
    const app = createApp(e);
    const events = Array.from({ length: 15 }, (_, i) => ({ event: "ui.click", screen: "decks", target: `item-${i}` }));
    const rename = fs.renameSync;
    let renames = 0;
    const hook = ctx.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
      if (to === file) renames++;
      rename(from, to);
    });
    try {
      syncBuiltinESMExports();
      assert.equal(t.recordBatch(events), 15);
      assert.equal(renames, 1);

      const res = await app.request("/api/telemetry/track", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ events }),
      });
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { queued: 15 });
      assert.equal(renames, 2);
    } finally {
      hook.mock.restore();
      syncBuiltinESMExports();
    }
    const stored = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(stored.events.length, 30);
    assert.deepEqual(stored.events.slice(0, 5).map((ev: { seq: number }) => ev.seq), [0, 1, 2, 3, 4]);
    t.stop();
  });
});
