import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { run } from "../src/cli/run.ts";
import { agentFor, type AssistantContent } from "../src/core/agent.ts";
import { createSnapshot } from "../src/core/agent-snapshots.ts";
import { Etude } from "../src/core/engine.ts";
import { docFromText } from "../src/core/notes.ts";
import { openSql, type SqlValue } from "../src/core/sql.ts";
import { syncFor } from "../src/core/sync/client.ts";
import { drain, install, localEvent, rowFor } from "../src/core/sync/log.ts";
import { project, projectChanges, projectionPending } from "../src/core/sync/project.ts";
import { createApp } from "../src/server/app.ts";

async function collection(t: TestContext, disk = false) {
  const home = mkdtempSync(join(tmpdir(), "etude-projection-"));
  const e = await Etude.open(disk ? join(home, "test.db") : ":memory:", { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  install(e.db);
  return e;
}

const removed = { __etude_sync_deleted__: true };

function makeNotes(e: Etude) {
  return [
    e.notes.create({ kind: "page", doc: docFromText("Original") }),
    e.notes.create({ kind: "web", content: "<p>Original</p>" }),
    e.notes.create({ kind: "file", content: "Original" }),
    e.notes.create({ kind: "canvas", scene: { elements: [{ id: "a", type: "text", text: "Original" }] } }),
    e.notes.create({ kind: "kanban", template: ["Original"] }),
    e.notes.create({ kind: "database", template: "tasks" }),
  ];
}

for (const mode of ["changes", "full"]) for (const invalid of [null, removed]) {
  test(`Sync ${mode} rejects ${invalid ? "removed" : "null"} bodies without revising established notes`, async t => {
    const e = await collection(t);
    const notes = makeNotes(e);
    drain(e.db);
    project(e);
    const read = () => e.db.all("SELECT * FROM notes ORDER BY id");
    const before = read();
    const fixes = notes.map(({ id, kind }) => {
      const field = kind === "page" ? "doc" : kind === "web" || kind === "file" ? "text" : "scene";
      const value = rowFor(e.db, "notes", id)![field];
      localEvent(e.db, "notes", id, { ["/" + field]: invalid, "/title": "Pending" });
      return () => localEvent(e.db, "notes", id, { ["/" + field]: value });
    });
    if (mode === "full") e.db.run("DELETE FROM sync_meta WHERE key='projection'");
    assert.equal(projectChanges(e), mode);
    const ids = notes.map(n => n.id).sort();
    for (let pass = 0; pass < 3; pass++) {
      if (pass) project(e);
      assert.deepEqual(read(), before);
      assert.equal(projectionPending(e), "changes");
      assert.equal(e.db.get("SELECT 1 FROM sync_meta WHERE key='fallback'"), undefined);
      assert.deepEqual(e.db.all("SELECT key FROM sync_dirty WHERE tbl='notes' ORDER BY key").map(r => r.key), ids);
      assert.deepEqual(Object.keys(JSON.parse(e.db.get("SELECT value FROM sync_meta WHERE key='rejected_notes'")!.value)).sort(), ids);
    }
    for (const fix of fixes) fix();
    projectChanges(e);
    assert.equal(projectionPending(e), null);
    assert.ok(read().every(r => r.title === "Pending"));
  });
}

test("Sync only initializes absent legacy bodies on new rows, never explicit removals or encoded nulls", async t => {
  const e = await collection(t);
  localEvent(e.db, "notes", "legacy", { "/title": "Legacy" });
  localEvent(e.db, "notes", "removed", { "/kind": "file", "/text": removed });
  localEvent(e.db, "notes", "encoded", { "/kind": "kanban", "/scene": "null" });
  project(e);
  assert.deepEqual(e.notes.get("legacy").doc, { type: "doc", content: [] });
  assert.deepEqual(syncFor(e).status().rejectedNotes.map(n => n.id), ["encoded", "removed"]);
  assert.equal(e.db.all("SELECT id FROM notes").length, 1);
  localEvent(e.db, "notes", "legacy", { "/title": "Unverified" });
  project(e);
  assert.equal(e.notes.get("legacy").title, "Legacy");
  assert.equal(syncFor(e).status().rejectedNotesCount, 3);
});

test("Sync status bounds rejected notes and clears corrections and deletions across client, HTTP and CLI", async t => {
  const e = await collection(t);
  const app = createApp(e);
  const ids = Array.from({ length: 23 }, (_, i) => "note-" + String(i).padStart(2, "0"));
  for (const id of ids) localEvent(e.db, "notes", id, { "/kind": "page", "/doc": null });
  projectChanges(e);
  const check = async (remaining: string[]) => {
    const status = syncFor(e).status();
    assert.equal(status.rejectedNotesCount, remaining.length);
    assert.deepEqual(status.rejectedNotes.map(r => r.id), remaining.slice(0, 20));
    for (const r of status.rejectedNotes) assert.match(r.reason, /fix .*source device/i);
    const response = await app.request("/api/sync/status");
    assert.equal(response.status, 200);
    const http = await response.json();
    let output = "", recovery = "";
    const code = await run(["sync", "status"], {
      env: {}, stdout: s => output += s, stderr: s => recovery += s, stdin: () => "", isTTY: false,
    }, { etude: e });
    assert.equal(code, 0, recovery);
    for (const actual of [http, JSON.parse(output)]) {
      assert.deepEqual(actual.rejectedNotes, status.rejectedNotes);
      assert.equal(actual.rejectedNotesCount, remaining.length);
    }
    if (remaining.length) {
      assert.match(recovery, /source device/i);
      for (const { id } of status.rejectedNotes) assert.ok(recovery.includes(id));
    } else assert.equal(recovery, "");
  };
  await check(ids);
  assert.equal(e.db.all("SELECT id FROM notes").length, 0);
  localEvent(e.db, "notes", ids[0], { "/doc": JSON.stringify(docFromText("Fixed")) });
  projectChanges(e);
  await check(ids.slice(1));
  for (const id of ids.slice(1)) localEvent(e.db, "notes", id, {}, true);
  project(e);
  await check([]);
  assert.equal(projectionPending(e), null);
});

for (const mode of ["changes", "full", "fallback"]) for (const drained of [true, false]) {
  test(`Sync ${mode} keeps competing ${drained ? "drained" : "queued"} writes under the projection lock`, async t => {
    const e = await collection(t, true);
    const [page, web, file, canvas, board, database] = makeNotes(e);
    const chat = agentFor(e).createConversation();
    const deck = e.ensureDeck("Original");
    e.updateSettings({ newPerDay: 17 });
    drain(e.db);
    project(e);
    // Mark the same rows dirty so incremental replay also has stale values to overwrite.
    for (const n of [page, web, file, canvas, board, database]) localEvent(e.db, "notes", n.id, { "/title": "Remote" });
    localEvent(e.db, "agent_conversations", chat.id, { "/title": "Remote" });
    localEvent(e.db, "decks", e.db.get("SELECT sync_id FROM decks WHERE id=?", deck)!.sync_id, { "/name": "Remote" });
    localEvent(e.db, "settings", "settings", { "/value/newPerDay": 22 });
    if (mode === "full") e.db.run("DELETE FROM sync_meta WHERE key='projection'");
    const other = await Etude.open(e.path, { home: e.home });
    try {
      let raced = false, failed = false;
      const all = e.db.all.bind(e.db);
      t.mock.method(e.db, "all", (query: string, ...args: SqlValue[]) => {
        if (mode === "fallback" && !failed && query.includes("SELECT DISTINCT tbl,key FROM sync_dirty")) {
          failed = true;
          throw new Error("forced incremental failure");
        }
        return all(query, ...args);
      });
      const exec = e.db.sql.exec.bind(e.db.sql);
      t.mock.method(e.db.sql, "exec", (sql: string) => {
        if (!raced && (mode !== "fallback" || failed) && /^BEGIN IMMEDIATE/i.test(sql)) {
          raced = true;
          other.db.tx(() => {
            other.notes.update(page.id, { doc: docFromText("Winner") });
            for (const n of [web, file]) other.notes.update(n.id, { content: "Winner" });
            other.notes.update(canvas.id, { scene: { elements: [{ id: "b", type: "text", text: "Winner" }] } });
            board.board!.columns[0].name = "Winner";
            other.notes.update(board.id, { board: board.board });
            database.database!.properties[0].name = "Winner";
            other.notes.update(database.id, { database: database.database });
            other.renameDeck("Original", "Winner");
            agentFor(other).renameConversation(chat.id, "Winner");
            other.updateSettings({ newPerDay: 31 });
            if (drained) drain(other.db);
          });
        }
        exec(sql);
      });
      assert.equal(projectChanges(e), mode === "full" ? "full" : "changes");
      assert.ok(raced);
      const fallback = e.db.get("SELECT value FROM sync_meta WHERE key='fallback'");
      if (mode === "fallback") assert.match(fallback!.value, /forced incremental failure/);
      else assert.equal(fallback, undefined);
      for (const device of [e, other]) {
        for (const n of [page, web, file, canvas]) assert.equal(device.notes.get(n.id).text, "Winner", n.kind);
        assert.equal(device.notes.get(board.id).board!.columns[0].name, "Winner");
        assert.equal(device.notes.get(database.id).database!.properties[0].name, "Winner");
        assert.equal(device.deck(deck).name, "Winner");
        assert.equal(agentFor(device).conversation(chat.id).title, "Winner");
        assert.equal(device.settings().newPerDay, 31);
        assert.equal(device.db.get("SELECT 1 FROM sync_outbox"), undefined);
        assert.equal(projectionPending(device), null);
      }
      assert.equal(e.db.sql.isTransaction, false);
      assert.equal(e.db.get("PRAGMA foreign_keys")!.foreign_keys, 1);
      assert.deepEqual(e.db.all("PRAGMA foreign_key_check"), []);
      assert.throws(() => e.db.run("INSERT INTO item_tags VALUES('missing','tag')"), /FOREIGN KEY/);
    } finally {
      other.close();
    }
  });
}

test("Sync rechecks the projection decision after acquiring the write lock", async t => {
  const e = await collection(t, true);
  project(e);
  const other = await Etude.open(e.path, { home: e.home });
  try {
    assert.equal(projectionPending(e), null);
    const exec = e.db.sql.exec.bind(e.db.sql);
    let raced = false;
    t.mock.method(e.db.sql, "exec", (sql: string) => {
      if (!raced && /^BEGIN IMMEDIATE/i.test(sql)) {
        raced = true;
        other.db.tx(() => {
          other.ensureDeck("New");
          other.db.run("DELETE FROM sync_meta WHERE key='projection'");
        });
      }
      exec(sql);
    });
    assert.equal(projectChanges(e), "full");
    assert.ok(raced);
    assert.equal(e.deck("New").name, "New");
    assert.equal(projectionPending(e), null);
  } finally {
    other.close();
  }
});

for (const method of ["get", "all"] as const) for (const change of [
  "INSERT INTO sample VALUES (2)",
  "WITH vals(n) AS (VALUES (2),(3)) INSERT INTO sample SELECT n FROM vals",
  "UPDATE sample SET n=4",
  "DELETE FROM sample",
]) test(`${method} rolls back ${change.split(" ")[0]} RETURNING decoding failure`, async t => {
  const home = mkdtempSync(join(tmpdir(), "etude-returning-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const path = join(home, "sample.db");
  const db = await openSql(path);
  try {
    db.exec("CREATE TABLE sample(n); INSERT INTO sample VALUES(1)");
    const stmt = db.prepare(change + " RETURNING 9223372036854775807 AS n");
    assert.throws(() => stmt[method](), RangeError);
    assert.equal(db.isTransaction, false);
    assert.equal((db.prepare("SELECT group_concat(n) AS ns FROM sample").get() as { ns: string }).ns, "1");
    db.exec("BEGIN IMMEDIATE");
    assert.ok(db.prepare("UPDATE sample SET n=5 RETURNING n")[method]());
    assert.equal(db.isTransaction, true);
    db.exec("ROLLBACK");
    assert.ok(db.prepare("INSERT INTO sample VALUES (6) RETURNING n").get());
  } finally {
    db.close();
  }
  const reopened = await openSql(path);
  try {
    assert.deepEqual(reopened.prepare("SELECT n FROM sample ORDER BY n").all().map(r => (r as { n: number }).n), [1, 6]);
  } finally {
    reopened.close();
  }
});

for (const driver of ["node", "wasm"] as const) test(`${driver} run checks signed RETURNING rowid boundaries before commit`, async () => {
  const db = await openSql(":memory:", driver);
  try {
    db.exec("CREATE TABLE sample(n INTEGER PRIMARY KEY)");
    assert.throws(() => db.prepare("INSERT INTO sample VALUES(9223372036854775807) RETURNING n").run(), RangeError);
    assert.deepEqual(db.prepare("SELECT 1 FROM sample").all(), []);
    const insert = db.prepare("INSERT INTO sample VALUES(?) RETURNING n");
    for (const sign of [1n, -1n]) {
      const limit = sign * BigInt(Number.MAX_SAFE_INTEGER);
      for (const overflow of [limit + sign, sign > 0 ? 9223372036854775807n : -9223372036854775808n]) {
        assert.throws(() => insert.run(overflow), RangeError);
        assert.equal(db.isTransaction, false);
        assert.deepEqual(db.prepare("SELECT 1 FROM sample").all(), []);
      }
      assert.equal(insert.run(limit).lastInsertRowid, Number(limit));
      assert.equal((db.prepare("SELECT n FROM sample").get() as { n: number }).n, Number(limit));
      db.exec("DELETE FROM sample");
    }
  } finally {
    db.close();
  }
});

test("Ask skips capture with Sync enabled and still reports a successful write", async t => {
  const e = await collection(t, true);
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true, feedback: { kind: "openai-chat", url: "http://127.0.0.1/v1/chat/completions", model: "sample" } } });
  const a = agentFor(e);
  const chat = a.createConversation("custom:sample");
  a["marketThemes"] = async () => [];
  e.db.run("INSERT INTO sync_meta VALUES('config',?)", JSON.stringify({ enabled: true }));
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    const delta = calls++ ? { content: "Created" } : {
      tool_calls: [{ index: 0, id: "call", type: "function", function: { name: "etude_run", arguments: JSON.stringify({ argv: ["deck", "create", "Practice"] }) } }],
    };
    return new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`, { headers: { "Content-Type": "text/event-stream" } });
  });
  const answer = await a.send(chat.id, { text: "Create a deck" }, () => {});
  assert.equal(e.deck("Practice").name, "Practice");
  assert.equal((answer.content as AssistantContent).changed, true);
  assert.equal(answer.canUndo, false);
  assert.equal(answer.snapshot, null);
  assert.equal(existsSync(a.snapshotDir), false);
});

test("Ask rechecks Sync at reply commit, removes unused capture and refreshes historical Undo eligibility", async t => {
  const e = await collection(t, true);
  const a = agentFor(e);
  const chat = a.createConversation();
  const reply = { text: "Changed", items: [], llm: [], model: "test", ms: 1, changed: true };
  const first = createSnapshot(e.db.sql, a.snapshotDir, chat.id);
  assert.equal(a.store.saveReply(chat.id, reply, first).canUndo, true);
  const second = createSnapshot(e.db.sql, a.snapshotDir, chat.id);
  const other = await Etude.open(e.path, { home: e.home });
  try {
    const exec = e.db.sql.exec.bind(e.db.sql);
    let raced = false;
    t.mock.method(e.db.sql, "exec", (sql: string) => {
      if (!raced && /^BEGIN IMMEDIATE/i.test(sql)) {
        raced = true;
        other.db.run("INSERT INTO sync_meta VALUES('config',?)", JSON.stringify({ enabled: true }));
      }
      exec(sql);
    });
    const saved = a.store.saveReply(chat.id, reply, second);
    assert.ok(raced);
    assert.equal(saved.canUndo, false);
    assert.equal(saved.snapshot, null);
    assert.equal(e.db.get("SELECT snapshot FROM agent_messages WHERE id=?", saved.id)!.snapshot, null);
    assert.equal(readdirSync(a.snapshotDir).length, 1);
    assert.ok(existsSync(first));
    assert.deepEqual(a.conversation(chat.id).messages.map(m => m.canUndo), [false, false]);
    other.db.run("UPDATE sync_meta SET value=? WHERE key='config'", JSON.stringify({ enabled: false }));
    assert.deepEqual(a.conversation(chat.id).messages.map(m => m.canUndo), [true, false]);
  } finally {
    other.close();
  }
});
