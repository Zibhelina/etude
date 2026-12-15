import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { Etude } from "../src/core/engine.ts";
import { openWasm } from "../src/core/sql-wasm.ts";
import { drain, install, localEvent, receive } from "../src/core/sync/log.ts";
import { project, projectChanges, projectionPending } from "../src/core/sync/project.ts";

async function device(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-registers-"));
  const e = await Etude.open(":memory:", { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  install(e.db);
  return e;
}

function send(a: Etude, b: Etude) {
  drain(a.db);
  for (const r of a.db.all("SELECT id,body FROM sync_events WHERE sent=0 ORDER BY rowid")) receive(b.db, r.id, JSON.parse(r.body));
}

for (const mode of ["changes", "full"]) {
  const rebuild = (e: Etude) => {
    if (mode === "full") e.db.run("DELETE FROM sync_meta WHERE key='projection'");
    assert.equal(projectChanges(e), mode);
    assert.equal(projectionPending(e), null);
    assert.equal(e.db.get("SELECT 1 FROM sync_meta WHERE key='fallback'"), undefined);
  };

  test(`Sync (${mode}) keeps a deleted type dead across an offline rename until a complete recreation`, async (t) => {
    const a = await device(t), b = await device(t);
    const id = "sample";
    const def = { ...a.type("basic"), id, name: "Original" };
    a.saveType(def);
    send(a, b);
    project(a);
    project(b);
    a.deleteType(id);
    drain(a.db);
    // Give the offline edit a strictly newer clock even when both writes land in one millisecond.
    b.db.run("UPDATE sync_control SET wall=?", a.db.get("SELECT wall FROM sync_control")!.wall + 1);
    b.saveType({ ...b.type(id), name: "Renamed" });
    b.upsertItem({ id: "unrelated", type: "basic", deck: "Sample", fields: { front: "Q", back: "A" } });
    const note = b.notes.create({ kind: "web", title: "Independent", content: "<p>Visible</p>" });
    send(b, a);
    send(a, b);
    for (const e of [a, b]) {
      rebuild(e);
      assert.throws(() => e.type(id), { status: 404 });
      assert.equal(e.notes.get(note.id).content, note.content);
      assert.equal(e.item("unrelated").fields.front, "Q");
    }

    // Even a partial event carrying the row key lacks a type definition.
    localEvent(b.db, "types", id, { "/id": id, "/def/name": "Still deleted" });
    rebuild(b);
    assert.throws(() => b.type(id), { status: 404 });
    send(b, a);
    a.saveType({ ...def, name: "Recreated" });
    send(a, b);
    localEvent(b.db, "types", id, { "/def/template/css": 17 });
    assert.throws(() => rebuild(b), /Sync:.*sample.*template.css/);
    assert.throws(() => b.type(id), { status: 404 });
    localEvent(b.db, "types", id, { "/def/template/css": "" });
    rebuild(b);
    assert.equal(b.type(id).name, "Recreated");
  });

  for (const table of ["types", "schedulers"] as const) {
    test(`Sync (${mode}) requires a fresh definition id after deleting ${table} and validates recreations`, async (t) => {
      const a = await device(t), b = await device(t);
      const id = "sample";
      const type = { ...a.type("basic"), id, name: "Original" };
      const scheduler = { id, name: "Original", schedule: "return { days: 2 }" };
      const save = (e: Etude, name: string) => table === "types" ? e.saveType({ ...type, name }) : e.saveScheduler({ ...scheduler, name });
      const read = (e: Etude) => table === "types" ? e.type(id) : e.scheduler(id);
      save(a, "Original");
      send(a, b);
      project(a);
      project(b);
      if (table === "types") a.deleteType(id);
      else a.deleteScheduler(id);
      drain(a.db);
      b.db.run("UPDATE sync_control SET wall=?", a.db.get("SELECT wall FROM sync_control")!.wall + 1);
      if (table === "types") b.saveType({
        ...type, name: "Changed", fields: [...type.fields, { name: "supplement", kind: "text" }],
        template: { html: "{{supplement}}" }, grader: { kind: "script", code: "return {score: 1}" },
      });
      else save(b, "Renamed");
      b.ensureDeck("Independent");
      send(b, a);
      send(a, b);
      for (const e of [a, b]) {
        rebuild(e);
        assert.throws(() => read(e), { status: 404 });
        assert.equal(e.deck("Independent").name, "Independent");
      }
      const partial = "partial";
      localEvent(b.db, table, partial, {}, true);
      localEvent(b.db, table, partial, { "/def/id": partial, "/def/name": "Incomplete", "/updated": "2026-01-01" });
      rebuild(b);
      assert.equal(b.db.get(`SELECT 1 FROM ${table} WHERE id=?`, partial), undefined);
      save(a, "Recreated");
      send(a, b);
      rebuild(b);
      const valid = read(b);
      assert.equal(valid.name, "Recreated");
      const bad = table === "types" ? { "/def/template/html": 42 } : { "/def/schedule": "return (" };
      const fix = table === "types" ? { "/def/template/html": type.template.html } : { "/def/schedule": scheduler.schedule };
      localEvent(b.db, table, id, bad);
      assert.throws(() => rebuild(b), table === "types" ? /Sync:.*sample.*template.html/ : /Sync:.*scheduler.*sample.*schedule/);
      assert.deepEqual(read(b), valid);
      assert.equal(b.db.get("SELECT 1 FROM sync_meta WHERE key='fallback'"), undefined);
      localEvent(b.db, table, id, fix);
      rebuild(b);
      assert.deepEqual(read(b), valid);
    });
  }

  test(`Sync (${mode}) honors sibling tombstones and rejects overflow without changing the last valid type`, async (t) => {
    const e = await device(t);
    const id = "sample";
    e.saveType({ ...e.type("basic"), id, name: "Original" });
    drain(e.db);
    project(e);
    for (const table of ["presets", "items", "decks", "notes"]) {
      localEvent(e.db, table, "gone", {}, true);
      localEvent(e.db, table, "gone", { "/name": "Later", "/title": "Later" });
    }
    rebuild(e);
    for (const table of ["presets", "items", "decks", "notes"]) {
      assert.equal(e.db.get(`SELECT 1 FROM ${table} WHERE ${table === "decks" ? "sync_id" : "id"}='gone'`), undefined);
    }
    const fields = '[{"name":"score","kind":"number","default":1e400}]';
    const before = e.type(id);
    assert.throws(() => receive(e.db, "overflow", {
      v: 1, key: id, table: "types", stamp: [Date.now() + 1000, 0, "peer"], fields: { "/def/fields": JSON.parse(fields) },
    }), /Sync:.*sample.*finite/);
    assert.equal(projectionPending(e), null);
    // A restored register may already contain the literal, before any event re-serialization.
    localEvent(e.db, "types", id, { "/def/fields": [] });
    e.db.run("UPDATE sync_registers SET value=? WHERE tbl='types' AND key=? AND field='/def/fields'", fields, id);
    assert.throws(() => rebuild(e), /Sync:.*sample.*default/);
    assert.deepEqual(e.type(id), before);
  });
}

test("a competing process sees the committed 24th profile before checking the limit", { timeout: 30000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), "etude-profile-lock-"));
  const path = join(home, "test.db");
  let e: Etude | undefined;
  try {
    e = await Etude.open(path, { home });
    const [minimi] = e.agentProfiles().profiles;
    const profiles = Array.from({ length: 22 }, (_, i) => ({ ...minimi, id: "custom-" + i }));
    e.updateSettings({ agentProfiles: profiles });
    assert.equal(e.agentProfiles().profiles.length, 23);
    const child = spawn(process.execPath, ["--input-type=module", "-e", `
      import { DatabaseSync } from "node:sqlite";
      import { once } from "node:events";
      import { Etude } from "${new URL("../src/core/engine.ts", import.meta.url).href}";
      import { createApp } from "${new URL("../src/server/app.ts", import.meta.url).href}";
      const e = await Etude.open(process.argv[1], { home: process.argv[2] });
      try {
        const app = createApp(e);
        process.send(e.agentProfiles().profiles.length);
        await once(process, "message");
        // Prove contention before allowing the other process to commit, without a timing race.
        const probe = new DatabaseSync(e.path + (process.env.ETUDE_SQL === "wasm" ? ".wasm-lock" : ""));
        try {
          probe.exec("BEGIN IMMEDIATE");
          process.send("unlocked");
        } catch (err) {
          process.send(err.errcode);
        } finally {
          probe.close();
        }
        const res = await app.request("/api/agent/profiles", {
          method: "POST", headers: { "content-type": "application/json" }, body: '{"name":"Second"}',
        });
        process.send([res.status, (await res.json()).error]);
      } finally {
        e.close();
      }
    `, path, home], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
    const exited = once(child, "exit");
    const message = () => Promise.race([
      once(child, "message").then(([v]) => v),
      exited.then(([code]) => { throw new Error(`writer exited early: ${code}`); }),
    ]);
    try {
      assert.equal(await message(), 23);
      e.db.sql.exec("BEGIN IMMEDIATE");
      e.db.setSetting("settings", { ...e.settings(), agentProfiles: [...profiles, { ...minimi, id: "first", name: "First" }] });
      child.send("start");
      assert.equal(await message(), 5); // SQLITE_BUSY
      const result = message();
      e.db.sql.exec("COMMIT");
      const [status, error] = await result;
      assert.equal(status, 400);
      assert.match(error, /at most 24 agents/);
      assert.equal((await exited)[0], 0);
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await exited;
    }
    e.close();
    const reopened = e = await Etude.open(path, { home });
    assert.equal(reopened.agentProfiles().profiles.length, 24);
    assert.equal(reopened.agentProfile("first").name, "First");
    assert.throws(() => reopened.agentProfile("second"), { status: 404 });
  } finally {
    e?.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test("WASM holds the advisory lock across savepoints and releases it on errors, rollback and close", async () => {
  const dir = mkdtempSync(join(tmpdir(), "etude-image-lock-"));
  const path = join(dir, "collection.db");
  const db = await openWasm(path);
  const probe = new DatabaseSync(path + ".wasm-lock");
  const free = () => probe.exec("BEGIN IMMEDIATE; ROLLBACK");
  const held = () => assert.throws(free, { errcode: 5 });
  try {
    db.exec("CREATE TABLE t (n INTEGER UNIQUE)");
    db.function("checked", {}, () => {
      held();
      return 1;
    });
    const insert = db.prepare("INSERT INTO t VALUES (checked()) RETURNING n");
    assert.deepEqual(insert.all().map((r) => ({ ...r as object })), [{ n: 1 }]);
    free();
    assert.throws(() => insert.run(), /UNIQUE/);
    free();
    db.prepare("BEGIN").run();
    db.exec("SAVEPOINT preview; INSERT INTO t VALUES (2); ROLLBACK TO preview; RELEASE preview");
    held();
    db.prepare("ROLLBACK").run();
    free();
    db.exec("BEGIN IMMEDIATE");
    held();
    db.close();
    free();
  } finally {
    db.close();
    probe.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
