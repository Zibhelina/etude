import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installOpfsPool, openWasm, releaseOpfsPool } from "../src/core/sql-wasm.ts";

// Under Node the wasm driver keeps the collection in memory and writes the file back after each
// commit. A second connection to the same file (the CLI next to an open collection) must not be
// invisible to the first, or the first overwrites its writes on its next commit.
test("wasm driver: two connections to one file see each other's writes and don't undo them", async (t) => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-wasm-two-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "x.db");
  const a = await openWasm(path);
  a.exec("CREATE TABLE t (id TEXT PRIMARY KEY)");
  a.prepare("INSERT INTO t VALUES (?)").run("x");

  const b = await openWasm(path);
  b.prepare("DELETE FROM t WHERE id = ?").run("x");
  b.close();

  assert.deepEqual(a.prepare("SELECT id FROM t").all().map((r: any) => r.id), [], "a sees b's delete");
  a.prepare("INSERT INTO t VALUES (?)").run("y");
  a.close();

  const c = await openWasm(path);
  assert.deepEqual(c.prepare("SELECT id FROM t ORDER BY id").all().map((r: any) => r.id), ["y"], "x stays deleted");
  c.close();
});

// The wasm driver reads rows straight from the WebAssembly exports; they must come out as node:sqlite's do.
test("wasm driver: rows have node:sqlite's values for every storage class", async () => {
  const { Db } = await import("../src/core/db.ts");
  const [node, wasm] = [await Db.open(":memory:", "node"), await Db.open(":memory:", "wasm")];
  try {
    const rows = (db: any) => {
      db.sql.exec("CREATE TABLE v (i INTEGER, r REAL, t TEXT, b BLOB, n)");
      db.run("INSERT INTO v VALUES (?, ?, ?, ?, ?)", 42, 1.5, "olá, 世界 🎴", new Uint8Array([0, 1, 255]), null);
      db.run("INSERT INTO v VALUES (?, ?, ?, ?, ?)", -4503599627370495, 2, "", new Uint8Array(0), 7);
      db.run("INSERT INTO v VALUES (?, ?, ?, ?, ?)", 0, -0.25, "a\u0000b", null, "x");
      return db.all("SELECT i, r, t, b, n, i * 2 AS twice, length(t) AS len FROM v ORDER BY rowid").map((r: any) => ({ ...r }));
    };
    const got = rows(wasm);
    assert.deepEqual(got, rows(node));
    assert.equal(got[0].t, "olá, 世界 🎴");
    assert.deepEqual(got[1].b, new Uint8Array(0));
    assert.equal(Object.getPrototypeOf(wasm.get("SELECT 1 AS one")), null);
    assert.equal(wasm.get("SELECT 1 WHERE 0"), undefined);
    assert.deepEqual(wasm.all("SELECT 1 WHERE 0"), []);
    for (const db of [node, wasm]) assert.throws(() => db.get("SELECT 9007199254740993 AS big"), RangeError);
  } finally {
    node.close();
    wasm.close();
  }
});

// Db and the wasm driver keep compiled statements. A statement must come back clean after an
// error, keep the error's code, and work when SQL running inside it (an SQL function) asks for it again.
for (const driver of ["node", "wasm"] as const) {
  test(`${driver} driver: reused statements keep errors, bindings and nested use apart`, async () => {
    const { Db } = await import("../src/core/db.ts");
    const db = await Db.open(":memory:", driver);
    try {
      db.sql.exec("CREATE TABLE u (id TEXT PRIMARY KEY)");
      db.run("INSERT INTO u VALUES (?)", "a");
      assert.throws(() => db.run("INSERT INTO u VALUES (?)", "a"), (e: any) => e.code === "ERR_SQLITE_ERROR" && /UNIQUE/.test(e.message));
      db.run("INSERT INTO u VALUES (?)", "b");
      assert.deepEqual(db.all("SELECT id FROM u ORDER BY id").map((r) => r.id), ["a", "b"]);
      assert.equal(db.get("SELECT count(*) n FROM u WHERE id = ?", "a")!.n, 1);
      assert.equal(db.get("SELECT count(*) n FROM u WHERE id = ?", "zz")!.n, 0);
      db.sql.function("depth", { deterministic: false }, (n: any) => (Number(n) > 0 ? db.get("SELECT depth(?) + 1 AS v", Number(n) - 1)!.v : 0));
      assert.equal(db.get("SELECT depth(?) + 1 AS v", 3)!.v, 4);
      // A schema change recompiles what was cached for the table.
      db.sql.exec("ALTER TABLE u ADD COLUMN note TEXT DEFAULT 'x'");
      assert.deepEqual({ ...db.get("SELECT * FROM u WHERE id = ?", "a")! }, { id: "a", note: "x" });
    } finally {
      db.close();
    }
  });
}

test("OPFS SAH pool: recovers after transient InvalidStateError and releaseOpfsPool pauses without deleting files", async (t) => {
  t.after(async () => {
    await releaseOpfsPool();
  });

  // Calling releaseOpfsPool before anything opened is a safe no-op.
  await releaseOpfsPool();

  let paused = false;
  let pauseCalls = 0;
  let unpauseCalls = 0;
  let removeCalls = 0;
  const fakePool = {
    isPaused: () => paused,
    pauseVfs: () => {
      pauseCalls++;
      paused = true;
    },
    unpauseVfs: async () => {
      unpauseCalls++;
      paused = false;
      return fakePool;
    },
    removeVfs: async () => {
      removeCalls++;
    },
  };

  let shouldFail = true;
  const seenOpts: any[] = [];
  const fakeSqlite = {
    installOpfsSAHPoolVfs: async (opts: any) => {
      seenOpts.push(opts);
      if (shouldFail) throw new Error("InvalidStateError: The object is in an invalid state.");
      return fakePool;
    },
  };

  // Exhausting a short budget throws, clears the cached pool promise, and never poisons the next attempt.
  await assert.rejects(
    () => installOpfsPool(fakeSqlite, 60),
    /couldn't open the collection storage.*InvalidStateError/,
  );
  assert.ok(seenOpts.length >= 2, "retried within the budget");
  assert.equal(seenOpts[0].preserveOnInitFailure, true);
  assert.equal(seenOpts[1].forceReinitIfPreviouslyFailed, true);

  // Subsequent attempt recovers immediately with forceReinitIfPreviouslyFailed: true.
  shouldFail = false;
  const beforeSuccess = seenOpts.length;
  const pool = await installOpfsPool(fakeSqlite, 60);
  assert.equal(pool, fakePool);
  assert.equal(seenOpts[beforeSuccess].preserveOnInitFailure, true);
  assert.equal(seenOpts[beforeSuccess].forceReinitIfPreviouslyFailed, true);

  // Releasing the pool pauses the VFS (releases SAH locks) without ever calling removeVfs().
  await releaseOpfsPool();
  assert.equal(pauseCalls, 1);
  assert.equal(removeCalls, 0);
  assert.equal(paused, true);

  // Re-acquiring after release unpauses cleanly.
  const reopened = await installOpfsPool(fakeSqlite, 60);
  assert.equal(reopened, fakePool);
  assert.equal(unpauseCalls, 1);
  assert.equal(paused, false);
});
