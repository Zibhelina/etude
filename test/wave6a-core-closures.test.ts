import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import * as React from "react";
import { rolldown } from "rolldown";
import { run } from "../src/cli/run.ts";
import { createSnapshot } from "../src/core/agent-snapshots.ts";
import type { AgentTasks } from "../src/core/agent-tasks.ts";
import { agentFor } from "../src/core/agent.ts";
import { agyBackgroundTasks, resetAgyTaskCache } from "../src/core/agy-tasks.ts";
import { claudeBackgroundTasks, resetClaudeTaskCache } from "../src/core/claude-tasks.ts";
import { Etude } from "../src/core/engine.ts";
import { checkEntry } from "../src/core/market-entry.ts";
import type { SchedulerDef } from "../src/core/model.ts";
import { validateScheduler } from "../src/core/schedulers.ts";
import { openWasm } from "../src/core/sql-wasm.ts";
import { drain, install, localEvent, rowFor } from "../src/core/sync/log.ts";
import { project, projectChanges, projectionPending } from "../src/core/sync/project.ts";
import { createApp } from "../src/server/app.ts";

function scratch(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-closures-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return home;
}

async function collection(t: TestContext, disk = false) {
  const home = mkdtempSync(join(tmpdir(), "etude-closures-"));
  const e = await Etude.open(disk ? join(home, "test.db") : ":memory:", { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  return e;
}

async function cli(e: Etude, args: string[], input?: unknown) {
  let err = "";
  const code = await run(args, {
    env: {}, stdout() {}, stderr: s => err += s, stdin: () => JSON.stringify(input), isTTY: false,
  }, { etude: e });
  return { code, err };
}

for (const via of ["engine", "HTTP", "CLI", "already undone"]) test(`Ask undo checks eligibility under the restore lock via ${via}`, async t => {
  const e = await collection(t, true);
  const agent = agentFor(e);
  const chat = agent.createConversation();
  const file = createSnapshot(e.db.sql, agent.snapshotDir, chat.id);
  agent.store.saveReply(chat.id, { text: "Changed", items: [], llm: [], model: "test", ms: 1, changed: true }, file);
  const app = createApp(e);
  const other = await Etude.open(e.path, { home: e.home });
  try {
    install(other.db);
    const exec = e.db.sql.exec.bind(e.db.sql);
    let raced = false;
    t.mock.method(e.db.sql, "exec", (sql: string) => {
      if (!raced && /^BEGIN IMMEDIATE/i.test(sql)) {
        raced = true;
        other.db.tx(() => {
          if (via === "already undone") other.db.run("UPDATE agent_messages SET undone=1 WHERE conversation_id=?", chat.id);
          else other.db.run("INSERT INTO sync_meta VALUES('config',?)", JSON.stringify({ enabled: true }));
          other.ensureDeck("Concurrent");
        });
      }
      exec(sql);
    });
    if (via === "HTTP") {
      const res = await app.request(`/api/agent/conversations/${chat.id}/undo`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      assert.equal(res.status, 409, await res.text());
    } else if (via === "CLI") {
      const { code, err } = await cli(e, ["agent", "undo", chat.id, "--yes"]);
      assert.equal(code, 5, err);
      assert.match(err, /conflict/);
    } else assert.throws(() => agent.undo(chat.id), { status: 409 });
    assert.ok(raced);
    assert.equal(e.db.sql.isTransaction, false);
    assert.equal(e.db.get("PRAGMA foreign_keys")!.foreign_keys, 1);
    assert.equal(other.deck("Concurrent").name, "Concurrent");
    assert.equal(e.db.get("SELECT undone FROM agent_messages WHERE conversation_id=?", chat.id)!.undone, Number(via === "already undone"));
  } finally {
    other.close();
  }
});

for (const method of ["get", "all"] as const) test(`WASM ${method} rolls back failed RETURNING decoding before another commit and reopen`, async t => {
  const path = join(scratch(t), "returning.db");
  const db = await openWasm(path);
  try {
    db.exec("CREATE TABLE sample(n)");
    const stmt = db.prepare("WITH vals(n) AS (VALUES (1),(2)) INSERT INTO sample SELECT n FROM vals RETURNING CASE WHEN n=? THEN 9223372036854775807 ELSE n END");
    assert.throws(() => stmt[method](method === "get" ? 1 : 2), RangeError);
    assert.equal(db.isTransaction, false);
    assert.deepEqual(db.prepare("SELECT n FROM sample").all(), []);
    assert.ok(db.prepare("INSERT INTO sample VALUES (3) RETURNING n").get());
    for (const change of ["UPDATE sample SET n=4", "DELETE FROM sample"]) {
      assert.throws(() => db.prepare(change + " RETURNING 9223372036854775807 AS n")[method](), RangeError);
    }
    db.exec("CREATE TABLE later(n)");
  } finally {
    db.close();
  }
  const reopened = await openWasm(path);
  try {
    assert.deepEqual(reopened.prepare("SELECT n FROM sample WHERE n<>3").all(), []);
    assert.equal(reopened.prepare("SELECT n FROM sample").all().length, 1);
  } finally {
    reopened.close();
  }
});

const scheduler = { id: "sample", name: "Sample", schedule: "return { due: ctx.now }" };
for (const mode of ["changes", "full"]) {
  const apply = (e: Etude) => {
    if (mode === "full") e.db.run("DELETE FROM sync_meta WHERE key='projection'");
    assert.equal(projectChanges(e), mode);
    assert.equal(e.db.get("SELECT 1 FROM sync_meta WHERE key='fallback'"), undefined);
  };

  for (const table of ["types", "schedulers"]) test(`Sync ${mode} preserves established ${table} and cards after a required field disappears`, async t => {
    const e = await collection(t);
    install(e.db);
    const id = scheduler.id;
    const save = () => table === "types" ? e.saveType({ ...e.type("basic"), id, name: "Sample" }) : e.saveScheduler(scheduler);
    save();
    drain(e.db);
    project(e);
    if (table === "types") e.deleteType(id);
    else e.deleteScheduler(id);
    drain(e.db);
    apply(e);
    save();
    e.upsertItem({ id, type: table === "types" ? id : "basic", deck: "Example", fields: { front: "Q", back: "A" } });
    if (table === "schedulers") e.updateDeck("Example", { config: { scheduler: id } });
    drain(e.db);
    apply(e);
    const records = () => [e.db.get(`SELECT * FROM ${table} WHERE id=?`, id), e.item(id), e.db.all("SELECT * FROM cards WHERE item_id=?", id)];
    const before = records();
    assert.equal(e.db.all("SELECT * FROM cards WHERE item_id=?", id).length, 1);
    localEvent(e.db, table, id, { "/def/id": { __etude_sync_deleted__: true } });
    assert.throws(() => apply(e), /Sync:.*sample.*id/);
    assert.deepEqual(records(), before);
    assert.equal(projectionPending(e), mode);
    localEvent(e.db, table, id, { "/def/id": id });
    apply(e);
    assert.deepEqual(records(), before);
    localEvent(e.db, table, id, { "/def/name": { __etude_sync_deleted__: true } });
    assert.throws(() => apply(e), /Sync:.*sample.*name/);
    assert.deepEqual(records(), before);
    assert.equal(projectionPending(e), mode);
    localEvent(e.db, table, id, { "/def/name": "Corrected" });
    apply(e);
    if (table === "schedulers") {
      localEvent(e.db, table, id, { "/def/description": { text: "Bad" } });
      assert.throws(() => apply(e), /Sync:.*sample.*description/);
      assert.equal(e.scheduler(id).name, "Corrected");
    }
  });

  test(`Sync ${mode} records malformed note keys, applies peers and clears corrected diagnostics`, async t => {
    const e = await collection(t);
    install(e.db);
    const notes = (["page", "canvas", "kanban", "database", "file", "web"] as const).map(kind => e.notes.create({ title: kind, kind }));
    const peer = e.notes.create({ title: "Peer" });
    drain(e.db);
    project(e);
    const fixes = notes.map(({ id, kind }) => {
      const field = kind === "page" ? "doc" : kind === "web" || kind === "file" ? "text" : "scene";
      const value = rowFor(e.db, "notes", id)![field];
      localEvent(e.db, "notes", id, { ["/" + field]: 42, "/parent_id": peer.id, "/title": "Rejected" });
      return () => localEvent(e.db, "notes", id, { ["/" + field]: value });
    });
    localEvent(e.db, "notes", peer.id, { "/title": "Visible" });
    apply(e);
    assert.equal(e.notes.get(peer.id).title, "Visible");
    const diagnostics = () => e.db.get("SELECT value FROM sync_meta WHERE key='rejected_notes'")?.value;
    assert.equal(projectionPending(e), "changes");
    assert.equal(e.db.all("SELECT key FROM sync_dirty WHERE tbl='notes'").length, notes.length);
    const rejected = JSON.parse(diagnostics()) as Record<string, string>;
    for (const note of notes) {
      assert.match(rejected[note.id], /fix .*source device/i);
      assert.equal(e.notes.get(note.id).title, note.title);
      assert.equal(e.notes.get(note.id).parentId, null);
    }
    fixes[0]();
    apply(e);
    assert.equal(Object.keys(JSON.parse(diagnostics())).length, notes.length - 1);
    for (const fix of fixes.slice(1)) fix();
    apply(e);
    assert.equal(diagnostics(), undefined);
    assert.equal(projectionPending(e), null);
  });
}

test("scheduler display fields and defaults are validated at every import boundary", async t => {
  const e = await collection(t);
  const app = createApp(e);
  const option = { name: "count", kind: "number", default: 1, min: 0, max: 2 };
  const bad = { text: "invalid" };
  for (const patch of [
    { description: bad }, { description: null }, { description: "x".repeat(4097) }, { name: "a\0b" },
    { options: [null] }, { options: [{ name: "flag", kind: "boolean", default: 1 }] },
    { options: [{ name: "text", kind: "text", default: false }] }, { options: [{ name: "flag", kind: "boolean", max: 10 }] },
    { stats: { groupBy: "box", label: bad } },
    ...[{ label: bad }, { description: bad }, { suffix: bad }, { default: bad }, { min: "0" }, { max: -1 },
      { default: 3 }, { kind: "other" }, { min: 3 }].map(o => ({ options: [{ ...option, ...o }] })),
  ]) {
    const def = { ...scheduler, ...patch };
    assert.throws(() => e.saveScheduler(def as SchedulerDef), /invalid scheduler/);
    const pack = { etude: "pack/1", schedulers: [{ ...scheduler, id: "earlier" }, def], items: [{ id: "item", deck: "Example", type: "basic" }] };
    for (const dryRun of [true, false]) assert.throws(() => e.importPack(pack, { dryRun }), /invalid scheduler/);
    const entry = { etudeMarket: 1, id: "sample", name: "Sample", author: "Example", kind: "deck", content: pack };
    assert.match(checkEntry(entry).join(" "), /content.schedulers\[1\]/);
    const res = await app.request("/api/schedulers/sample", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(def) });
    assert.equal(res.status, 400);
    for (const args of [["validate", "-"], ["import", "-"], ["import", "-", "--dry-run"]]) {
      const { code, err } = await cli(e, ["scheduler", ...args], def);
      assert.equal(code, 4, err);
    }
    assert.equal(e.db.get("SELECT 1 FROM schedulers WHERE builtin=0"), undefined);
  }
  for (const value of [Infinity, -Infinity, NaN]) {
    for (const key of ["min", "max", "default"]) assert.ok(validateScheduler({ ...scheduler, options: [{ ...option, [key]: value }] }).length);
  }
});

const require = createRequire(import.meta.url);
async function bundle(path: string, external: (id: string) => boolean) {
  const build = await rolldown({
    input: fileURLToPath(new URL(path, import.meta.url)),
    resolve: { alias: { "@": fileURLToPath(new URL("../web/src", import.meta.url)) } },
    transform: { define: { "import.meta.env.DEV": "true" } },
    external,
    onLog(level, log, next) { if (log.code !== "MODULE_LEVEL_DIRECTIVE") next(level, log); },
  });
  try {
    const { output } = await build.generate({ format: "cjs", dynamicImportInCjs: false, codeSplitting: false });
    return output[0].code;
  } finally {
    await build.close();
  }
}

test("direct worker messages reject augmented tuples and nested arrays before invoking the engine", async () => {
  const code = await bundle("../src/browser/worker-core.ts", id => !/(worker-core|protocol|client|retryable-boot)\.ts$/.test(id));
  let invoked = 0;
  const collection = { next: () => ++invoked };
  const load = (id: string) => {
    if (id === "../core/engine.ts") return { Etude: { open: () => collection } };
    if (id === "../server/app.ts") return { createApp: () => ({}) };
    return { mountOpfs() {}, existsSync: () => false, allReady() {}, flush() {}, Buffer };
  };
  type Reply = { ok: boolean; error?: string };
  const worker = { addEventListener() {}, onmessage(_event: object) {}, postMessage(_reply: Reply) {} };
  new Function("exports", "require", "self", code + "\nexports.start([])")({}, load, worker);
  const dispatch = (args: unknown[]) => new Promise<Reply>(resolve => {
    worker.postMessage = resolve;
    worker.onmessage({ data: { id: 1, method: "next", args: structuredClone(args) } });
  });
  for (const key of ["-1", "01", "1.5", "4294967295", "4294967296"]) {
    const extra = { [key]: true };
    for (const args of [Object.assign([], extra), [{ allowedCardIds: Object.assign([1], extra) }]]) {
      assert.match((await dispatch(args)).error ?? "", /indexed elements/, key);
    }
  }
  assert.equal(invoked, 0);
  assert.equal((await dispatch([{ allowedCardIds: [1, 2] }])).ok, true);
  assert.equal(invoked, 1);
});

test("mounted Deck Options can display legacy scheduler rows with malformed labels and help", async t => {
  const e = await collection(t);
  e.saveScheduler(scheduler);
  e.updateDeck(e.ensureDeck("Example"), { config: { scheduler: scheduler.id } });
  const bad = { text: "invalid" };
  const options = [{ name: "count", kind: "number", label: bad, suffix: bad, description: bad, default: 2 }];
  e.db.run("UPDATE schedulers SET def=? WHERE id=?", JSON.stringify({ ...scheduler, name: bad, description: bad, options }), scheduler.id);
  const code = await bundle("../web/src/components/deck-options.tsx", id =>
    ["@/lib/api", "@/lib/report-type-label", "@/lib/i18n"].includes(id) || !/^(?:@\/|\.|\/|[A-Z]:)/i.test(id));
  const { window } = new JSDOM("<main/>", { url: "https://example.test/", pretendToBeVisual: true });
  const globals = {
    window, document: window.document, HTMLFormElement: window.HTMLFormElement, HTMLElement: window.HTMLElement, DocumentFragment: window.DocumentFragment,
    getComputedStyle: window.getComputedStyle, CustomEvent: window.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, globals);
  t.after(() => {
    window.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(window.document.querySelector("main")!);
  const load = (id: string) => {
    if (id === "@/lib/api") return { peekSettings: () => ({}), api: {
      schedulers: async () => e.listSchedulers(), deckFaces: async () => [], settings: async () => ({}),
    } };
    if (id === "@/lib/report-type-label") return { useReportTypeLabel: () => String };
    if (id === "@/lib/i18n") return { t: String, useI18n: () => ({ t: String, locale: "en", fmtNumber: String, fmtPercent: String }),
      fmtNumber: String, fmtFixed: String, fmtPercent: String, fmtList: String, fmtDateTime: String };
    return require(id);
  };
  const components = {} as { DeckOptions: React.ComponentType<Record<string, unknown>> };
  new Function("exports", "require", code)(components, load);
  try {
    const deck = { ...e.deck("Example"), typeSchedulers: [] };
    await React.act(async () => root.render(React.createElement(components.DeckOptions, {
      deck, decks: [deck], presets: [], onChanged() {}, renderInstructions: () => null,
    })));
    assert.equal(window.document.querySelector<HTMLInputElement>('input[aria-label="count"]')?.value, "2");
    assert.doesNotMatch(window.document.body.textContent, /\[object Object\]/);
  } finally {
    await React.act(() => root.unmount());
  }
});

test("optional task imports retain successes and retry only the failed store once per concurrent batch", async () => {
  const code = await bundle("../src/core/agent-tasks.ts", id => !id.endsWith("agent-tasks.ts"));
  const store = { session: () => ({ id: "chat", acp_agent: "agent", acp_session: "session", cwd: null }), linkedSessions: () => [], sessionConversations: () => [] };
  for (const failed of ["hermes", "claude", "agy"]) {
    const calls = new Map<string, number>();
    const checked = new Set<string>();
    const load = (id: string) => {
      if (id === "./acp-agents.ts") return { acpAvailable: () => true };
      const key = id.replace(/^\.\//, "").replace(/-tasks\.ts$/, "");
      calls.set(key, (calls.get(key) ?? 0) + 1);
      if (key === failed && calls.get(key) === 1) throw new Error("unavailable");
      const check = () => { checked.add(key); return false; };
      return { isHermesAgent: check, isClaudeAgent: check, isAntigravityAgent: check };
    };
    const mod = {} as { AgentTasks: typeof AgentTasks };
    new Function("exports", "require", code)(mod, load);
    const tasks = new mod.AgentTasks({ store, pool: () => null, agentDefs: () => [{ id: "agent", command: "sample", name: "Sample", args: [] }] });
    try {
      for (const attempt of [1, 2, 3]) {
        await Promise.all([tasks.readyTasks(), tasks.readyTasks()]);
        checked.clear();
        tasks.backgroundTasks("chat");
        for (const name of ["hermes", "claude", "agy"]) {
          assert.equal(calls.get(name), failed === name && attempt > 1 ? 2 : 1);
          assert.equal(checked.has(name), failed !== name || attempt > 1);
        }
      }
    } finally {
      tasks.close();
    }
  }
});

test("Antigravity reconciles conditional timers, reused ids, expiry and bounded inactive subagents", t => {
  const dir = scratch(t);
  t.after(resetAgyTaskCache);
  const def = { id: "agy", command: "agy", name: "Example", args: ["--app-data-dir", dir] };
  const logs = join(dir, "brain", "session", ".system_generated", "logs");
  mkdirSync(logs, { recursive: true });
  const file = join(logs, "transcript.jsonl");
  const records: object[] = [];
  const tool = (name: string, args: object, content: string) => {
    records.push({ type: "PLANNER_RESPONSE", tool_calls: [{ name, args }] }, { type: "GENERIC", created_at: 1000, status: "RUNNING", content });
  };
  const launch = (id: string, condition?: string) => tool(condition ? "schedule" : "run_command",
    { TimerCondition: condition, DurationSeconds: 5 }, "Tool is running as a background task with task id: " + id);
  const finish = (id: string) => records.push({ type: "SYSTEM_MESSAGE", content: "[Message] sender=" + id + " content=Done" });
  const read = (now: number) => {
    appendFileSync(file, records.splice(0).map(r => JSON.stringify(r) + "\n").join(""));
    return agyBackgroundTasks(def, "session", 0, now).map(task => task.id);
  };
  launch("watch", "cmd");
  launch("expire", "later");
  launch("all", "any");
  launch("reused", "cmd");
  launch("reused");
  for (let i = 0; i < 2000; i++) launch("job" + i);
  for (let i = 0; i < 2000; i++) finish("job" + i);
  assert.deepEqual(read(2000), ["watch", "expire", "reused"]);
  finish("cmd");
  assert.deepEqual(read(7000), ["reused"]);
  assert.deepEqual(read(2000), ["reused"]);
  finish("reused");
  for (let i = 0; i <= 300; i++) {
    tool("invoke_subagent", { Role: "Example " + i }, 'Created the following subagent: ' + JSON.stringify({ conversationId: "child" + i }));
    if (i) finish("child" + i);
  }
  assert.deepEqual(read(8000), ["child0"]);
  for (const id of [1, 300]) tool("send_message", { Recipient: "child" + id }, "Sent");
  assert.deepEqual(read(9000), ["child0", "child300"]);
});

test("Claude transcript and fallback location caches evict idle sessions and refresh recently read sessions", t => {
  const home = scratch(t);
  t.after(resetClaudeTaskCache);
  const def = { id: "claude", command: "claude-agent-acp", name: "Example", args: [], env: { CLAUDE_CONFIG_DIR: home } };
  const projects = join(home, "projects");
  for (const dir of ["one", "two"]) mkdirSync(join(projects, dir), { recursive: true });
  const [newer, older] = readdirSync(projects).map(dir => join(projects, dir));
  const write = (dir: string, id: number, title: string) => writeFileSync(join(dir, id + ".jsonl"), [
    { type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", id: "call", input: { description: title } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "call" }] }, toolUseResult: { backgroundTaskId: "job" } },
  ].map(row => JSON.stringify(row) + "\n").join(""));
  const title = (id: number) => claudeBackgroundTasks(def, String(id), home)[0]?.title;
  for (let id = 0; id < 128; id++) {
    write(older, id, "first");
    assert.equal(title(id), "first");
  }
  assert.equal(title(0), "first");
  for (const id of [128, 129]) {
    write(older, id, "first");
    assert.equal(title(id), "first");
  }
  for (const id of [0, 1]) write(newer, id, "newer");
  write(older, 2, "later");
  assert.equal(title(0), "first");
  assert.equal(title(1), "newer");
  assert.equal(title(2), "later");
});
