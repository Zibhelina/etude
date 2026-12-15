import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createSnapshot, restoreSnapshot } from "../src/core/agent-snapshots.ts";
import { run } from "../src/cli/run.ts";
import { Db } from "../src/core/db.ts";
import { Etude } from "../src/core/engine.ts";
import { createWasmConnection, loadSqliteWasm, openWasm } from "../src/core/sql-wasm.ts";

test("a rejected WASM persist rolls back committed and autocommit writes before further use", async () => {
  let reject = true, image: Uint8Array | undefined;
  const sql = await createWasmConnection({ persist(bytes) {
    if (reject) throw new Error("storage unavailable");
    image = bytes;
  } });
  try {
    assert.throws(() => sql.exec("CREATE TABLE rejected(x)"), /storage unavailable/);
    assert.equal(sql.prepare("SELECT 1 FROM sqlite_master WHERE name='rejected'").get(), undefined);
    reject = false;
    const db = new Db(sql);
    db.setSetting("sounds", true);
    const write = sql.prepare("INSERT INTO settings VALUES ('rejected', 'true') RETURNING key");
    let hooks = 0;
    reject = true;
    assert.throws(() => db.tx(() => {
      db.setSetting("sounds", false);
      db.afterCommit(() => hooks++);
    }), /storage unavailable/);
    assert.equal(sql.isTransaction, false);
    assert.equal(db.setting("sounds", null), true);
    assert.throws(() => write.get(), /storage unavailable/);
    assert.equal(db.setting("rejected", null), null);
    reject = false;
    db.tx(() => db.setSetting("next", true));
    assert.equal(hooks, 0);
    assert.equal(db.get("PRAGMA foreign_keys")!.foreign_keys, 1);
  } finally {
    sql.close();
  }
  const reopened = new Db(await createWasmConnection({ bytes: image }));
  try {
    assert.equal(reopened.setting("sounds", null), true);
    assert.equal(reopened.setting("rejected", null), null);
    assert.equal(reopened.setting("next", null), true);
  } finally {
    reopened.close();
  }
});

for (const operation of ["writeFileSync", "renameSync"] as const) test(`WASM ${operation} failure cannot leak a rejected notification into a later commit`, async (t) => {
  const home = fs.mkdtempSync(join(tmpdir(), "etude-persist-"));
  const path = join(home, "test.db");
  let reject = false;
  const { writeFileSync, renameSync } = fs;
  const check = (file: fs.PathLike | number) => {
    if (reject && String(file).startsWith(path + ".tmp-")) throw new Error("storage unavailable");
  };
  const hook = operation === "writeFileSync"
    ? t.mock.method(fs, "writeFileSync", (...args: Parameters<typeof writeFileSync>) => { check(args[0]); writeFileSync(...args); })
    : t.mock.method(fs, "renameSync", (...args: Parameters<typeof renameSync>) => { check(args[0]); renameSync(...args); });
  try {
    syncBuiltinESMExports();
    const db = new Db(await openWasm(path));
    try {
      const peer = await openWasm(path);
      try {
        peer.exec("INSERT INTO settings VALUES ('other', 'true')");
      } finally {
        peer.close();
      }
      let hooks = 0;
      reject = true;
      assert.throws(() => db.tx(() => {
        db.run("INSERT INTO notifications (id,title,created) VALUES ('rejected','Rejected',1)");
        db.afterCommit(() => hooks++);
      }), /storage unavailable/);
      reject = false;
      assert.equal(db.get("SELECT 1 FROM notifications"), undefined);
      db.tx(() => db.setSetting("next", true));
      assert.equal(hooks, 0);
    } finally {
      db.close();
    }
    const reopened = await Db.open(path, "wasm");
    try {
      assert.equal(reopened.get("SELECT 1 FROM notifications"), undefined);
      assert.equal(reopened.setting("other", null), true);
      assert.equal(reopened.setting("next", null), true);
    } finally {
      reopened.close();
    }
    assert.ok(!fs.readdirSync(home).some((name) => name.includes(".tmp-")));
  } finally {
    hook.mock.restore();
    syncBuiltinESMExports();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("WASM export failures restore the prior image and a failed restore invalidates the connection", async (t) => {
  const sqlite = await loadSqliteWasm();
  const sql = await createWasmConnection({ persist() {} });
  try {
    sql.exec("CREATE TABLE t(n)");
    const read = sql.prepare("SELECT * FROM t");
    t.mock.method(sqlite.capi, "sqlite3_js_db_export", () => { throw new Error("export failed"); });
    assert.throws(() => sql.exec("INSERT INTO t VALUES (1)"), /export failed/);
    assert.deepEqual(read.all(), []);
    t.mock.method(sqlite.capi, "sqlite3_deserialize", () => 1);
    assert.throws(() => sql.exec("INSERT INTO t VALUES (2)"), /restore/);
    assert.throws(() => read.all(), /closed/i);
    assert.throws(() => sql.exec("DELETE FROM t"), /closed/i);
    assert.throws(() => sql.serialize!(), /closed/i);
  } finally {
    sql.close();
  }
});

test("deck reorder folds duplicate names, writes only moved positions and rolls previews back", async (t) => {
  const home = fs.mkdtempSync(join(tmpdir(), "etude-deck-order-"));
  const e = await Etude.open(":memory:", { home });
  t.after(() => {
    e.close();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const names = Array.from({ length: 2000 }, (_, i) => "Deck" + i);
  e.db.tx(() => names.forEach((name, i) => e.db.run("INSERT INTO decks(name, position) VALUES (?,?)", name, i)));
  const changes = () => Number(e.db.get("SELECT total_changes() AS n")!.n);
  const start = changes();
  assert.deepEqual(e.reorderDecks("", [...names, "deck0", "DECK1"]), names);
  assert.equal(changes() - start, 0);
  const snapshot = createSnapshot(e.db.sql, home, "order");
  const swapped = [names[1], names[0], ...names.slice(2)];
  assert.deepEqual(e.reorderDecks("", ["deck1", "DECK1"]), swapped);
  assert.equal(changes() - start, 2);
  let out = "";
  assert.equal(await run(["deck", "reorder", "Deck0", "--dry-run"], {
    env: {}, stdout: (s) => out += s, stderr: () => {}, stdin: () => "", isTTY: false,
  }, { etude: e }), 0);
  assert.equal(JSON.parse(out).dryRun, true);
  assert.equal(e.deck("Deck1").position, 0);
  restoreSnapshot(e.db, snapshot, () => e.invalidateCaches());
  assert.equal(e.deck("Deck1").position, 1);
});

test("keyed commit hooks keep registration order across previews and reentrant commits", async (t) => {
  const db = await Db.open(":memory:");
  t.after(() => db.close());
  const calls: string[] = [];
  const unkeyed = () => calls.push("each");
  db.tx(() => {
    db.afterCommit(unkeyed);
    db.afterCommit(() => {
      calls.push("first");
      db.tx(() => db.afterCommit(() => calls.push("next transaction"), "key"));
    }, "key");
    db.dryRunTx(() => db.afterCommit(() => calls.push("preview"), "another"));
    db.tx(() => db.afterCommit(() => calls.push("duplicate"), "key"));
    db.afterCommit(() => calls.push("another"), "another");
    db.afterCommit(unkeyed);
  });
  assert.deepEqual(calls, ["each", "first", "next transaction", "another", "each"]);
});
