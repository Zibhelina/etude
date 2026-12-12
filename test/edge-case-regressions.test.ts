import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { initSandbox, runScript } from "../src/core/sandbox.ts";
import { drain, install, localEvent, rowFor, rows } from "../src/core/sync/log.ts";
import { project, projectDirty } from "../src/core/sync/project.ts";
import { createApp } from "../src/server/app.ts";
import { AcpConnection } from "../src/core/acp.ts";
import { docToMarkdown, markdownToDoc } from "../src/core/notes-md.ts";
import math from "../runtime/mathexpr.js";

const importWeb = (p: string): Promise<any> => import(p);

async function open(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "collection-"));
  let e: Etude;
  try {
    e = await Etude.open(join(home, "etude.db"), { home });
  } catch (err) {
    rmSync(home, { recursive: true, force: true });
    throw err;
  }
  t.after(() => {
    try {
      e.close();
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
  return e;
}

test("incremental sync reconnects a late folder and restores the edge when a move cycle clears", async (t) => {
  const e = await open(t);
  install(e.db);
  localEvent(e.db, "notes", "a", { "/title": "Child", "/parent_id": "b" });
  projectDirty(e);
  assert.equal(e.notes.get("a").parentId, null);
  localEvent(e.db, "notes", "b", { "/title": "Parent", "/kind": "folder" });
  projectDirty(e);
  assert.equal(e.notes.get("a").parentId, "b");
  localEvent(e.db, "notes", "b", { "/parent_id": "a" });
  projectDirty(e);
  assert.equal(e.notes.get("a").parentId, null);
  localEvent(e.db, "notes", "b", { "/parent_id": null });
  projectDirty(e);
  assert.equal(e.notes.get("a").parentId, "b");
  project(e);
  assert.equal(e.notes.get("a").parentId, "b");
});

test("deleting the leaves of a synced object does not replace its new scalar with an empty object", async (t) => {
  const { db } = await open(t);
  install(db);
  localEvent(db, "items", "item", { "/fields/value/old": 7 });
  localEvent(db, "items", "item", { "/fields/value": "new", "/fields/value/old": { __etude_sync_deleted__: true } });
  assert.deepEqual(rowFor(db, "items", "item"), { fields: { value: "new" } });
  assert.deepEqual(rows(db, "items").get("item"), { fields: { value: "new" } });
});

test("a user deck named like a conflict suffix cannot displace another deck during sync", async (t) => {
  const e = await open(t);
  install(e.db);
  for (const [key, name] of [["a", "Notes"], ["b", "Notes [cccccccc]"], ["cccccccc1", "Notes"]]) {
    localEvent(e.db, "decks", key, { "/name": name, "/config": {} });
  }
  projectDirty(e);
  const names = () => e.db.all("SELECT name FROM decks ORDER BY sync_id").map((r) => r.name);
  const incremental = names();
  assert.equal(new Set(incremental).size, 3);
  project(e);
  assert.deepEqual(names(), incremental);
});

test("a case-insensitive deck merge keeps the destination spelling at every depth", async (t) => {
  const e = await open(t);
  e.ensureDeck("Parent::One::Two");
  e.ensureDeck("Next::ONE");
  e.renameDeck("Parent", "next");
  assert.deepEqual(e.db.all("SELECT name FROM decks ORDER BY name").map((r) => r.name), ["Next", "Next::ONE", "Next::ONE::Two"]);
});

test("deck home API and frame decode a literal percent sign exactly once", async (t) => {
  const e = await open(t);
  const app = createApp(e);
  for (const name of ["100%", "Rate%20A", "A/B"]) {
    e.ensureDeck(name);
    e.updateDeck(name, { config: { home: { html: "<p>Test</p>" } } });
    const path = encodeURIComponent(name);
    const res = await app.request(`/api/decks/${path}/home`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).deck.name, name);
    assert.equal((await app.request(`/frame-home/${path}`)).status, 200);
  }
});

test("a drill can reach a daily goal above the 50-answer script history limit, including replay", async (t) => {
  const e = await open(t);
  install(e.db);
  e.upsertItem({ id: "drill", type: "basic", deck: "Runs", fields: { front: "q", back: "a" } });
  e.updateDeck("Runs", { config: { scheduler: "drill", schedulerOptions: { perDay: 52 } } });
  const id = e.db.get("SELECT id FROM cards")!.id;
  const start = new Date(2026, 1, 4, 12);
  const due = () => e.db.get("SELECT due FROM cards WHERE id=?", id)!.due;
  for (let i = 0; i < 51; i++) e.rate(id, 0, { at: new Date(+start + i * 1000) });
  drain(e.db);
  project(e);
  e.rate(id, 0, { at: new Date(+start + 51_000) });
  assert.equal(due(), e.nextDayStart(start).toISOString());
  e.reschedule();
  assert.equal(due(), e.nextDayStart(start).toISOString());
  drain(e.db);
  projectDirty(e);
  assert.ok(Date.parse(due()) > +start + 51_000);
  const incremental = due();
  project(e);
  assert.equal(due(), incremental);
});

test("study boundaries before and after a missing local hour use the configured hour", async (t) => {
  const prior = process.env.TZ;
  process.env.TZ = "America/Vancouver";
  t.after(() => { if (prior === undefined) delete process.env.TZ; else process.env.TZ = prior; });
  const e = await open(t);
  const early = new Date(2026, 2, 8, 1, 30);
  const noon = new Date(2026, 2, 8, 12);
  assert.equal(+e.dayStart(early, 2), +new Date(2026, 2, 7, 2));
  assert.equal(+e.dayStart(noon, 2), +new Date(2026, 2, 8, 3));
  assert.equal(+e.nextDayStart(noon, 2), +new Date(2026, 2, 9, 2));
});

test("math grading distinguishes explicit infinity from overflow and division by zero", () => {
  assert.equal(math.equivalent("inf", "∞").equal, true);
  assert.equal(math.equivalent("1/0", "inf").equal, false);
  assert.equal(math.equivalent("10^400", "10^500").equal, false);
  assert.equal(math.equivalent("1=1", "1=1").equal, true);
});

test("math equivalence checks beyond the first narrow interval for absolute values and equations", () => {
  assert.equal(math.equivalent("|x-4|", "4-x").equal, false);
  assert.equal(math.equivalent("y=|x-4|", "y=4-x").equal, false);
});

test("invalid numeric bases cannot turn into correct answers when raised to zero", async () => {
  await initSandbox();
  const value = (x: string) => runScript("return std.parseNumber(x)", { params: ["x"], args: { x }, where: "numeric" });
  for (const x of ["^0", "()^0", "(1+)^0", "(0/0)^0"]) assert.equal(value(x), null, x);
  assert.equal(value("2^0"), 1);
});

test("Markdown import preserves fenced percent markers on CRLF input without exposing comments", () => {
  const tick = String.fromCharCode(96).repeat(3);
  const md = [tick, "%%code%%", tick, "", "shown %%hidden%%"].join("\r\n");
  const exported = docToMarkdown(markdownToDoc(md));
  assert.match(exported, /%%code%%/);
  assert.doesNotMatch(exported, /hidden/);
});

test("large code blocks with many short backtick runs export without overflowing the stack", () => {
  const code = "a\u0060".repeat(180_000);
  const md = docToMarkdown({ type: "doc", content: [{ type: "codeBlock", content: [{ type: "text", text: code }] }] });
  assert.ok(md.includes(code));
});

test("a late failed save cannot overwrite newer edits after switching away and back", async () => {
  const { NoteSaver } = await importWeb("../web/src/lib/note-saver.ts");
  const gate = Promise.withResolvers<void>();
  const writes: unknown[] = [];
  const saver = new NoteSaver({
    save: async (_id: string, patch: unknown) => {
      writes.push(patch);
      if (writes.length === 1) await gate.promise;
    },
  });
  saver.setTarget("a");
  saver.queue({ doc: "old", title: "keep" });
  const run = saver.flush();
  saver.setTarget("b");
  saver.queue({ doc: "new" }, "a");
  saver.setTarget("a");
  gate.reject(new Error("offline"));
  await run;
  await saver.flush();
  assert.deepEqual(writes, [{ doc: "old", title: "keep" }, { doc: "new", title: "keep" }]);
  assert.equal(saver.busy(), false);
});

test("a synchronous save exception does not leave the saver locked forever", async () => {
  const { NoteSaver } = await importWeb("../web/src/lib/note-saver.ts");
  let attempts = 0;
  const saver = new NoteSaver({ save: () => {
    if (++attempts === 1) throw new Error("serialization failed");
    return Promise.resolve(null);
  } });
  saver.setTarget("a");
  saver.queue({ content: "draft" });
  await saver.flush();
  await saver.flush();
  assert.equal(attempts, 2);
  assert.equal(saver.busy(), false);
});

test("Kanban ignores stale server broadcasts and late acknowledgements across views", async () => {
  const { kanbanChanged, latestBoard, markBoardSaved, syncLatestBoard } = await importWeb("../web/src/editor/kanban-events.ts");
  const old = { cards: {} }, current = { cards: { c: {} } };
  syncLatestBoard("board", current, "3");
  kanbanChanged("board", old, "outside", { updated: "2", dirty: false });
  assert.equal(latestBoard("board"), current);
  markBoardSaved("board", "1", old);
  assert.equal(latestBoard("board"), current);
  kanbanChanged("board", current, "editor", { updated: "3" });
  markBoardSaved("board", "4", old, old);
  assert.equal(latestBoard("board", "4"), current);
  assert.equal(syncLatestBoard("board", old, "4"), false);
});

test("ACP status-only updates retain the identity of a background task", () => {
  const conn = new AcpConnection({ id: "test", name: "Test", command: process.execPath, args: [] });
  const update = (fields: object) => (conn as any).onMessage({ method: "session/update", params: {
    sessionId: "s", update: { sessionUpdate: "tool_call_update", toolCallId: "t", status: "in_progress", ...fields },
  } });
  update({ title: "Build", name: "build", kind: "execute" });
  const tasks = conn.backgroundTasks("s");
  assert.equal(tasks.length, 1);
  update({});
  assert.deepEqual(conn.backgroundTasks("s"), tasks);
  update({ status: "completed" });
  assert.deepEqual(conn.backgroundTasks("s"), []);
});

test("shared descendants past 256 levels stay in their space and out of personal sync", async (t) => {
  const e = await open(t);
  const { installShareTables, spaceNotes, shareIndex } = await import("../src/core/share/local.ts");
  install(e.db);
  installShareTables(e.db);
  e.db.run("INSERT INTO share_spaces(id,root_id,role) VALUES('space','0','view')");
  e.db.tx(() => {
    for (let i = 0; i <= 257; i++) e.db.run("INSERT INTO notes(id,parent_id,created,updated) VALUES(?,?,?,?)", String(i), i ? String(i - 1) : null, "1", "1");
  });
  assert.equal(shareIndex(e.db, ["257"]).get("257")?.readonly, true);
  assert.equal(shareIndex(e.db).size, 258);
  assert.equal(spaceNotes(e.db, "0").length, 258);
  drain(e.db);
  assert.equal(rows(e.db, "notes").size, 0);
});

test("full sync removes outgoing links with a deleted note even with foreign keys deferred", async (t) => {
  const e = await open(t);
  install(e.db);
  const a = e.notes.create({ title: "Page" });
  e.notes.create({ title: "Target" });
  e.notes.update(a.id, { doc: markdownToDoc("[[Target]]") });
  assert.ok(e.db.get("SELECT 1 FROM note_links WHERE from_id=?", a.id));
  drain(e.db);
  localEvent(e.db, "notes", a.id, {}, true);
  project(e);
  assert.equal(e.db.get("SELECT 1 FROM note_links WHERE from_id=?", a.id), undefined);
});

test("a failed OPFS delete cannot retry over a newer queued write", async () => {
  const fs = await importWeb("../src/browser/shims/vfs.ts");
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  let failures = 2;
  let stored = "";
  const root = {
    async *entries() {},
    async removeEntry() {
      entered.resolve();
      await resume.promise;
      if (failures-- > 0) throw new Error("busy");
      stored = "";
    },
    async getFileHandle() {
      return { createWritable: async () => ({
        write: async (b: Uint8Array) => { stored = new TextDecoder().decode(b); },
        close: async () => {},
      }) };
    },
  };
  await fs.mountOpfs("/store", { root: async () => root });
  fs.writeFileSync("/store/doc", "old");
  await fs.flush();
  fs.rmSync("/store/doc");
  const removal = assert.rejects(fs.flush(), /busy/);
  await entered.promise;
  fs.writeFileSync("/store/doc", "new");
  const writing = fs.flush();
  resume.resolve();
  await removal;
  await writing;
  await fs.flush();
  assert.equal(stored, "new");
});

test("browser fetch forwards a Request intact and shuts down a failed worker", async (t) => {
  const { startCore } = await importWeb("../src/browser/client.ts");
  const g = globalThis as any;
  const prior = { Worker: g.Worker, location: g.location, BroadcastChannel: g.BroadcastChannel };
  g.BroadcastChannel = undefined;
  t.after(() => { Object.assign(g, prior); });
  let stopped = 0;
  g.location = { href: import.meta.url };
  g.Worker = class {
    onmessage!: (ev: any) => void;
    terminate() { stopped++; }
    postMessage({ id, http }: any) {
      if (http) this.onmessage({ data: { id, ok: true, value: { status: 200, body: JSON.stringify([
        http.method, http.headers["content-type"], new TextDecoder().decode(http.body ?? new Uint8Array()),
      ]) } } });
    }
  };
  const core = startCore();
  const req = new Request(import.meta.url, { method: "PATCH", headers: { "content-type": "application/json" }, body: "{}" });
  const result = await core.fetch(req);
  core.worker.onmessageerror();
  assert.deepEqual(await result.json(), ["PATCH", "application/json", "{}"]);
  assert.equal(stopped, 1);
  await assert.rejects(core.call("next"), /worker/i);
});

test("undoing a spread leaves cards rescheduled since the spread alone", async (t) => {
  const e = await open(t);
  const { spreadBacklog, undoSpreadBacklog } = await import("../src/core/home.ts");
  for (const id of ["one", "two"]) e.upsertItem({ id, type: "basic", deck: "Deck", fields: { front: id, back: "a" } });
  const at = new Date("2026-04-01T12:00:00Z");
  const due = "2026-03-01T12:00:00.000Z";
  e.db.run("UPDATE cards SET state=2, due=?, last_review=?, stability=4, difficulty=5", due, due);
  const result = spreadBacklog(e, { now: at, days: 2 });
  const [first, second] = result.previous;
  const newDue = new Date("2026-04-20T12:00:00Z");
  e.setDue([first.cardId], newDue);
  assert.equal(undoSpreadBacklog(e, { token: result.token }).restored, 1);
  assert.equal(e.db.get("SELECT due FROM cards WHERE id=?", first.cardId)?.due, newDue.toISOString());
  assert.equal(e.db.get("SELECT due FROM cards WHERE id=?", second.cardId)?.due, due);
  assert.equal(undoSpreadBacklog(e, { previous: result.previous }).restored, 0);
});

const feed = (body: string) => ["BEGIN:VCALENDAR", "VERSION:2.0", body, "END:VCALENDAR"].join("\r\n");
const entry = (uid: string) => ["BEGIN:VEVENT", "UID:" + uid, "SUMMARY:" + uid, "DTSTART;VALUE=DATE:20260601", "END:VEVENT"].join("\r\n");

async function subscription(t: TestContext) {
  const { calendar } = await open(t);
  const { DEFAULT_CLOUD } = await import("../src/core/account.ts");
  const { calendar: cal } = await calendar.subscribe({ url: DEFAULT_CLOUD, name: "Feed" }, { sync: false });
  const sync = (body: string | Promise<string>) => calendar.syncSubscribedCalendar(cal.id, {
    lookup: async () => [{ address: "2000::1", family: 6 }],
    fetchImpl: async () => new Response(await body),
  });
  const titles = () => calendar.listRawEvents({ calendarIds: [cal.id] }).map((ev) => ev.title).sort();
  await sync(feed(entry("original")));
  return { calendar, cal, sync, titles };
}

test("a truncated, malformed or non-calendar response cannot prune a subscription", async (t) => {
  const { sync, titles } = await subscription(t);
  for (const invalid of ["<html>unavailable</html>", feed("broken line"), feed(entry("partial")).slice(0, -8), feed(entry("broken").replace("20260601", "bad"))]) {
    await assert.rejects(sync(invalid));
    assert.deepEqual(titles(), ["original"]);
  }
  await sync(feed(""));
  assert.deepEqual(titles(), []);
});

test("subscription pruning preserves locally added and manually imported events", async (t) => {
  const { calendar, cal, sync, titles } = await subscription(t);
  calendar.createEvent({ calendarId: cal.id, title: "local", allDay: true, startAt: "2026-06-01" });
  calendar.importIcs({ calendarId: cal.id, ics: feed(entry("manual")) });
  await sync(feed(""));
  assert.deepEqual(titles(), ["local", "manual"]);
});

test("a slow subscription refresh cannot erase a newer response or undo a calendar rename", async (t) => {
  const { calendar, cal, sync, titles } = await subscription(t);
  const slow = Promise.withResolvers<string>();
  const pending = sync(slow.promise);
  const latest = sync(feed(entry("current")));
  calendar.updateCalendar(cal.id, { name: "Renamed" });
  await latest;
  slow.resolve(feed(entry("outdated")));
  await assert.rejects(pending, /superseded/);
  assert.deepEqual(titles(), ["current"]);
  assert.equal(calendar.getCalendar(cal.id).name, "Renamed");
  assert.equal(calendar.getCalendar(cal.id).syncError, null);
});

test("CLI preserves a literal double dash after the option terminator", async () => {
  const { parseInvocation } = await import("../src/cli/run.ts");
  assert.equal(parseInvocation(["note", "new", "--", "--"])?.named.title, "--");
});

test("overlapping tag renames move each original tag and its instructions once", async (t) => {
  const e = await open(t);
  e.upsertItem({ id: "tagged", type: "basic", deck: "Deck", fields: { front: "q", back: "a" }, tags: ["root", "root::child", "other"] });
  e.setTagMeta("root", { instructions: "first" });
  e.setTagMeta("root::child", { instructions: "second" });
  e.renameTag("root", "root::child");
  assert.deepEqual(e.item("tagged").tags.sort(), ["other", "root::child", "root::child::child"]);
  assert.deepEqual(e.listTags().map((r) => [r.tag, r.instructions]), [["other", null], ["root::child", "first"], ["root::child::child", "second"]]);
  assert.equal(e.db.get("SELECT COUNT(*) AS n FROM tag_meta WHERE tag='root'")!.n, 0);
});

test("unknown search properties and sort keys cannot resolve to inherited methods", async (t) => {
  const e = await open(t);
  assert.throws(() => e.searchItems("prop:constructor>0"), /unknown prop/);
  assert.equal(e.searchItems("", { order: "constructor" }).total, 0);
  assert.equal(e.search("", { order: "constructor" }).total, 0);
});

test("Anki reviews and buried cards use the receiving study day boundary", async (t) => {
  const e = await open(t);
  e.updateSettings({ dayStartHour: 8 });
  const now = new Date(2026, 10, 6, 6);
  t.mock.timers.enable({ apis: ["Date"], now });
  e.importAnki(join(import.meta.dirname, "fixtures", "anki", "sample.apkg"));
  const reviews = e.db.all("SELECT due FROM cards WHERE state=2");
  assert.ok(reviews.length);
  for (const card of reviews) assert.equal(new Date(card.due).getHours(), 8);
  assert.equal(e.db.get("SELECT buried_until FROM cards WHERE buried_until IS NOT NULL")!.buried_until, new Date(2026, 10, 6, 8).toISOString());
});

test("desktop startup detects a child exit while the readiness probe is pending", async (t) => {
  const { registerHooks } = await import("node:module");
  const { EventEmitter } = await import("node:events");
  const child = new EventEmitter();
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "electron" && context.parentURL?.endsWith("/desktop/engine.ts")) {
        return { url: "data:text/javascript,export const utilityProcess = { fork: () => globalThis.testChild }", shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
  (globalThis as any).testChild = child;
  t.after(() => { hooks.deregister(); delete (globalThis as any).testChild; });
  t.mock.method(globalThis, "fetch", async () => {
    child.emit("exit", 42);
    return Response.json({ dbPath: "collection", version: "1" });
  });
  const { Engine } = await importWeb("../desktop/engine.ts");
  await assert.rejects(Engine.spawn({ root: ".", env: {}, log() {}, output() {} }, 12345, "collection"), /exit code 42/);
});

test("documentation search retries an unavailable index on reopen", async (t) => {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM('<button data-docs-search-open></button><div id="docs-search-modal"><input id="docs-search-input"><div id="docs-search-results"></div></div>', { runScripts: "outside-only" });
  t.after(() => dom.window.close());
  let requests = 0;
  dom.window.fetch = async () => ++requests === 1 ? new Response(null, { status: 503 }) : Response.json([{ slug: "start", title: "Start", href: "start/" }]);
  dom.window.eval(readFileSync(new URL("../site/src/assets/docs.js", import.meta.url), "utf8"));
  for (let i = 0; i < 3; i++) {
    dom.window.document.querySelector("button")!.click();
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  assert.equal(requests, 2);
  assert.equal(dom.window.document.querySelector(".docs-search-item-title")?.textContent, "Start");
});

test("service worker returns successful network responses even when storage is full", async () => {
  const { runInNewContext } = await import("node:vm");
  const { DEFAULT_CLOUD } = await import("../src/core/account.ts");
  const script = readFileSync(new URL("../src/browser/sw.js", import.meta.url), "utf8").replace('"__BASE__"', '"/app"');
  const cache = { match: async () => undefined, put: async () => { throw new Error("quota"); } };
  const handlers = runInNewContext(script + "\n[page, built, fresh]", {
    self: { addEventListener() {} }, caches: { open: async () => cache, match: cache.match }, URL, Response,
    fetch: async () => new Response("online"),
  });
  for (const handler of handlers) {
    assert.equal(await (await handler(new Request(new URL("/app/", DEFAULT_CLOUD)))).text(), "online");
  }
});

test("offline precache follows minified worker imports and absolute sandbox WASM URLs", async () => {
  const { collectPrecacheAssets } = await import("../src/browser/vite.config.ts");
  const bundle = {
    "assets/worker-a.js": { type: "asset", source: 'import(`./engine-b.js`)' },
    "assets/engine-b.js": { type: "asset", source: 'import"./helper.js";new URL(`/app/assets/sandbox.wasm`, import.meta.url)' },
    "assets/helper.js": { type: "chunk", imports: ["assets/shared.js"] },
    "assets/shared.js": { type: "chunk" },
    "assets/sandbox.wasm": { type: "asset", source: new Uint8Array() },
    "assets/other.js": { type: "chunk" },
  };
  assert.deepEqual(collectPrecacheAssets(bundle, "/app"), ["engine-b.js", "helper.js", "sandbox.wasm", "shared.js", "worker-a.js"].map((name) => "/app/assets/" + name));
});

test("a keepalive flush still writes a newer edit when the previous active save fails", async () => {
  const { NoteSaver } = await importWeb("../web/src/lib/note-saver.ts");
  const gate = Promise.withResolvers<void>();
  const writes: unknown[] = [];
  const saver = new NoteSaver({
    save: async (_id: string, patch: unknown, opts: unknown) => {
      writes.push({ patch, opts });
      if (writes.length === 1) await gate.promise;
    },
  });
  saver.setTarget("a");
  saver.queue({ doc: "old", title: "keep" });
  const run = saver.flush();
  saver.queue({ doc: "new" });
  const leaving = saver.dispose();
  gate.reject(new Error("offline"));
  await Promise.all([run, leaving]);
  assert.deepEqual(writes[1], { patch: { doc: "new", title: "keep" }, opts: { keepalive: true } });
  assert.equal(saver.busy(), false);
});

test("full-page and embedded saves serialize by board and discard superseded debounces only", async () => {
  const { kanbanChanged, saveBoardPatch } = await importWeb("../web/src/editor/kanban-events.ts");
  const first = { cards: { a: {} } }, next = { cards: { a: {}, b: {} } };
  const gate = Promise.withResolvers<void>();
  const writes: unknown[] = [];
  const save = async (patch: unknown) => {
    writes.push(patch);
    if (writes.length === 1) await gate.promise;
    return patch;
  };
  kanbanChanged("shared", first, "page");
  const active = saveBoardPatch("shared", { board: first }, save);
  kanbanChanged("shared", next, "embedded");
  const queued = saveBoardPatch("shared", { board: next }, save);
  await Promise.resolve();
  assert.equal(writes.length, 1);
  gate.resolve();
  await Promise.all([active, queued]);
  await saveBoardPatch("shared", { board: first }, save);
  await saveBoardPatch("shared", { title: "keep", board: first }, save);
  assert.deepEqual(writes, [{ board: first }, { board: next }, { title: "keep" }]);
});

test("a personal note arriving after its parent was shared stays outside that space", async (t) => {
  const e = await open(t);
  const { installShareTables, spaceNotes } = await import("../src/core/share/local.ts");
  install(e.db);
  installShareTables(e.db);
  const parent = e.notes.create({ kind: "folder", title: "Folder" });
  e.db.run("INSERT INTO share_spaces(id,root_id,role) VALUES('space',?,'owner')", parent.id);
  localEvent(e.db, "notes", "private", { "/title": "Draft", "/parent_id": parent.id });
  for (const apply of [projectDirty, project]) {
    apply(e);
    assert.equal(e.notes.get("private").parentId, null);
    assert.equal(spaceNotes(e.db, parent.id).length, 1);
  }
});

test("browser files do not alias caller-owned write or read buffers", async () => {
  const fs = await importWeb("../src/browser/shims/vfs.ts");
  const input = Buffer.from("draft");
  fs.mkdirSync("/buffer-test");
  fs.writeFileSync("/buffer-test/page", input);
  input.fill(0);
  assert.equal(fs.readFileSync("/buffer-test/page", "utf8"), "draft");
  fs.readFileSync("/buffer-test/page").fill(0);
  assert.equal(fs.readFileSync("/buffer-test/page", "utf8"), "draft");
  const fd = fs.openSync("/buffer-test/file", "w");
  fs.writeSync(fd, input);
  input.fill(1);
  fs.closeSync(fd);
  assert.deepEqual(fs.readFileSync("/buffer-test/file"), Buffer.alloc(5));
});

test("browser rename rejects missing parents and directory destinations before moving the source", async () => {
  const fs = await importWeb("../src/browser/shims/vfs.ts");
  fs.mkdirSync("/rename-test/sub");
  fs.writeFileSync("/rename-test/file", "keep");
  assert.throws(() => fs.renameSync("/rename-test/file", "/rename-test/absent/file"), { code: "ENOENT" });
  assert.throws(() => fs.renameSync("/rename-test/file", "/rename-test/sub"), { code: "EISDIR" });
  assert.throws(() => fs.writeFileSync("/rename-test/sub", "bad"), { code: "EISDIR" });
  assert.equal(fs.readFileSync("/rename-test/file", "utf8"), "keep");
});

test("is:due respects exact drill times while ordinary reviews are due all study day", async (t) => {
  const e = await open(t);
  const now = new Date(2026, 3, 8, 12);
  t.mock.timers.enable({ apis: ["Date"], now });
  for (const deck of ["Drills", "Reviews"]) e.upsertItem({ id: deck, deck, type: "basic", fields: { front: "q", back: "a" } });
  e.updateDeck("Drills", { config: { scheduler: "drill" } });
  const later = new Date(+now + 60_000);
  e.db.run("UPDATE cards SET state=2,due=?", later.toISOString());
  const dueIds = () => e.search("is:due").rows.map((r) => r.itemId).sort();
  assert.deepEqual(e.queue({}).reviews.map((r) => r.item_id), ["Reviews"]);
  assert.deepEqual(dueIds(), ["Reviews"]);
  assert.equal(e.searchItems("-is:due").total, 1);
  t.mock.timers.setTime(+later);
  assert.deepEqual(dueIds(), ["Drills", "Reviews"]);
});
