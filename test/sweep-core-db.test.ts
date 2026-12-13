import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Etude } from "../src/core/engine.ts";

async function collection(t: TestContext, disk = false) {
  const home = mkdtempSync(join(tmpdir(), "sweep-"));
  let e: Etude | undefined;
  t.after(() => {
    e?.close();
    rmSync(home, { recursive: true, force: true });
  });
  e = await Etude.open(disk ? join(home, "collection.db") : ":memory:", { home });
  return e;
}

test("SQL opening closes the native handle if WAL setup or schema initialization fails", async (t) => {
  const { DatabaseSync } = await import("node:sqlite");
  const { Db } = await import("../src/core/db.ts");
  const { openWasm } = await import("../src/core/sql-wasm.ts");
  const { writeFileSync } = await import("node:fs");
  const dir = mkdtempSync(join(tmpdir(), "sql-open-"));
  const path = join(dir, "test.db");
  const db = new DatabaseSync(path);
  try {
    db.exec("CREATE TABLE items (unrelated TEXT)");
  } finally {
    db.close();
  }
  const runs = t.mock.method(DatabaseSync.prototype, "exec");
  const handles = () => new Set(runs.mock.calls.map((call) => call.this as InstanceType<typeof DatabaseSync>));
  try {
    await assert.rejects(Db.open(path, "node"), /deck_id/);
    writeFileSync(path + "-wal", "");
    writeFileSync(join(dir, "broken.db"), "invalid");
    await assert.rejects(Db.open(join(dir, "broken.db"), "node"), /not a database/);
    runs.mock.mockImplementationOnce(() => { throw new Error("checkpoint failed"); });
    await assert.rejects(openWasm(path), /checkpoint failed/);
    assert.deepEqual([...handles()].map((handle) => handle.isOpen), [false, false, false]);
  } finally {
    for (const handle of handles()) if (handle.isOpen) handle.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("SQL image opening releases the WASM database on corrupt bytes and bad schema patches", async (t) => {
  const { loadSqliteWasm, createWasmConnection, openImageSync } = await import("../src/core/sql-wasm.ts");
  const sqlite = await loadSqliteWasm();
  const close = t.mock.method(sqlite.oo1.DB.prototype, "close");
  await assert.rejects(createWasmConnection({ bytes: new Uint8Array(1024) }));
  assert.throws(() => openImageSync(new Uint8Array(), "BAD SQL;"));
  assert.equal(close.mock.callCount(), 2);
});

test("SQL WASM close discards an unfinished transaction", async () => {
  const { createWasmConnection } = await import("../src/core/sql-wasm.ts");
  let image: Uint8Array | undefined;
  const db = await createWasmConnection({ persist: (bytes) => { image = bytes; } });
  try {
    db.exec("CREATE TABLE t (v); INSERT INTO t VALUES (1)");
    db.exec("BEGIN; INSERT INTO t VALUES (2)");
  } finally {
    db.close();
  }
  const reopened = await createWasmConnection({ bytes: image });
  try {
    assert.equal((reopened.prepare("SELECT count(*) AS n FROM t").get() as { n: number }).n, 1);
  } finally {
    reopened.close();
  }
});

test("SQL WASM persists returning statements read through get and all after statement reset", async () => {
  const { createWasmConnection } = await import("../src/core/sql-wasm.ts");
  const images: Uint8Array[] = [];
  const db = await createWasmConnection({ persist: (bytes) => images.push(bytes) });
  try {
    db.exec("CREATE TABLE t (v)");
    const insert = db.prepare("INSERT INTO t VALUES (?) RETURNING v");
    insert.get(1);
    insert.all(2);
    db.prepare("SELECT v FROM t").all();
    assert.equal(images.length, 3);
    const reopened = await createWasmConnection({ bytes: images.at(-1) });
    try {
      assert.equal((reopened.prepare("SELECT sum(v) AS n FROM t").get() as { n: number }).n, 3);
    } finally {
      reopened.close();
    }
  } finally {
    db.close();
  }
});

test("cancellation during retry backoff prevents another request", async () => {
  const { retryTransient } = await import("../src/core/net-retry.ts");
  const stop = new AbortController();
  let calls = 0;
  const request = retryTransient(async () => {
    if (++calls > 1) return;
    throw new Error("ECONNRESET");
  }, { signal: stop.signal });
  queueMicrotask(() => stop.abort());
  await assert.rejects(request, { name: "AbortError" });
  assert.equal(calls, 1);
});

test("sync recovery codes reject an extra symbol after the checksum", async () => {
  const { generateRecoveryKey, parseRecoveryKey } = await import("../src/core/sync/crypto.ts");
  const code = await generateRecoveryKey();
  assert.equal((await parseRecoveryKey(code.toLowerCase())).length, 30);
  await assert.rejects(parseRecoveryKey(code + "0"), /56 characters/);
});

test("sync folder key changes reject a stale envelope version", async () => {
  const { FolderTransport } = await import("../src/core/sync/transport.ts");
  const dir = mkdtempSync(join(tmpdir(), "key-version-"));
  try {
    const a = new FolderTransport(dir, "a"), b = new FolderTransport(dir, "b");
    await a.putKeys({ v: 1 });
    const version = (await b.keys())!.etag;
    await a.putKeys({ v: 1, passkeys: {} }, version);
    await assert.rejects(b.putKeys({ v: 1 }, version), /changed/);
    assert.deepEqual((await b.keys())!.keys, { v: 1, passkeys: {} });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sync cannot initialize a replacement key when a bound vault loses its envelope", async (t) => {
  const { existsSync } = await import("node:fs");
  const { syncFor } = await import("../src/core/sync/client.ts");
  const e = await collection(t, true);
  const sync = syncFor(e);
  const folder = join(e.home, "vault");
  sync.setup({ folder });
  await sync.unlock({ password: "first-test-password" });
  const file = join(folder, "keys.json");
  rmSync(file);
  await assert.rejects(sync.unlock({ password: "next-test-password" }), /vault/);
  assert.equal(existsSync(file), false);
});

test("sync full projection ignores an incomplete preset after deletion, like incremental projection", async (t) => {
  const { install, localEvent } = await import("../src/core/sync/log.ts");
  const { project, projectDirty } = await import("../src/core/sync/project.ts");
  const e = await collection(t);
  install(e.db);
  localEvent(e.db, "presets", "p", {}, true);
  localEvent(e.db, "presets", "p", { "/config/newPerDay": 5 });
  localEvent(e.db, "decks", "d", { "/name": "Test", "/preset_id": "p" });
  projectDirty(e);
  assert.equal(e.db.get("SELECT preset_id FROM decks WHERE sync_id='d'")?.preset_id, null);
  project(e);
  assert.equal(e.db.get("SELECT preset_id FROM decks WHERE sync_id='d'")?.preset_id, null);
});

test("sharing preserves an unreadable device key file instead of replacing it", async (t) => {
  const { mkdirSync, writeFileSync, readFileSync } = await import("node:fs");
  const { accountFor } = await import("../src/core/account.ts");
  const { shareFor } = await import("../src/core/share/client.ts");
  const e = await collection(t);
  accountFor(e).adopt("https://example.invalid", "token", { id: "owner", device: { id: "device" } });
  const path = join(e.home, "share", "owner.json");
  mkdirSync(join(e.home, "share"), { recursive: true });
  writeFileSync(path, "{");
  const share = shareFor(e);
  share.transport.getIdentity = async () => null;
  share.transport.putIdentity = async () => {};
  await assert.rejects(share.ensureIdentity(), /couldn't read the sharing keys/);
  assert.equal(readFileSync(path, "utf8"), "{");
});

test("sharing sends an edit made while the previous upload awaited acknowledgment", async (t) => {
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const { accountFor } = await import("../src/core/account.ts");
  const { shareFor } = await import("../src/core/share/client.ts");
  const { installShareTables } = await import("../src/core/share/local.ts");
  const { generateVaultKey, toB64 } = await import("../src/core/sync/crypto.ts");
  const e = await collection(t);
  accountFor(e).adopt("https://example.invalid", "token", { id: "owner", device: { id: "device" } });
  const root = e.notes.create({ title: "Before" });
  e.db.run("UPDATE notes SET updated='1999-12-31T00:00:00.000Z' WHERE id=?", root.id);
  mkdirSync(join(e.home, "share"), { recursive: true });
  writeFileSync(join(e.home, "share", "owner.json"), JSON.stringify({ keys: { space: { 2: toB64(generateVaultKey()) } } }));
  installShareTables(e.db);
  e.db.run("INSERT INTO share_spaces(id, root_id, role, epoch) VALUES ('space', ?, 'owner', 2)", root.id);
  const share = shareFor(e);
  let sent = 0;
  share.transport.pull = async () => ({ events: [], cursor: 0, more: false });
  share.transport.push = async (_, batch) => {
    if (!sent) e.db.run("UPDATE notes SET title='After', updated='2000-01-01T00:00:00.000Z' WHERE id=?", root.id);
    return { events: batch.map(({ id }) => ({ id, seq: ++sent, duplicate: false })) };
  };
  await share.syncSpace("space");
  await share.syncSpace("space");
  assert.equal(sent, 2);
  assert.equal(JSON.parse(e.db.get("SELECT base FROM share_state")!.base).title, "After");
});

test("browser storage replaces a deleted directory with a file even across a failed flush", async () => {
  const vfs = await import("../src/browser/shims/vfs.ts");
  let directory = true, denied = true, stored = "";
  const root = {
    async *entries() { yield ["old", { kind: "directory", async *entries() {} }]; },
    async removeEntry() {
      if (denied) throw new Error("busy");
      directory = false;
    },
    async getFileHandle() {
      if (directory) throw new Error("still a directory");
      return { createWritable: async () => ({
        write: async (b: Uint8Array) => { stored = new TextDecoder().decode(b); },
        close: async () => {},
      }) };
    },
  };
  const path = "/vfs-change/old";
  await vfs.mountOpfs("/vfs-change", { root: async () => root as unknown as FileSystemDirectoryHandle });
  vfs.rmSync(path, { recursive: true });
  vfs.writeFileSync(path, "now a file");
  await assert.rejects(vfs.flush(), /busy/);
  denied = false;
  await vfs.flush();
  assert.equal(stored, "now a file");
});

async function syncFixture(t: TestContext) {
  const { syncFor } = await import("../src/core/sync/client.ts");
  const { createVault } = await import("../src/core/sync/crypto.ts");
  const { FolderTransport } = await import("../src/core/sync/transport.ts");
  const e = await collection(t, true);
  const folder = join(e.home, "vault");
  const transport = new FolderTransport(folder, "local");
  const password = "test-password";
  const { vk, keys } = await createVault(password, { m: 32, t: 1, p: 1 });
  await transport.putKeys(keys);
  const sync = syncFor(e);
  sync.setup({ folder });
  await sync.unlock({ password });
  Object.assign(sync, { transport: () => transport });
  return { e, transport, sync, vk };
}

test("sync resume checks the last authenticated part when a snapshot shrinks", async (t) => {
  const { encryptSnapshotPart } = await import("../src/core/sync/crypto.ts");
  const { sync, transport, vk } = await syncFixture(t);
  const ref = { id: "test", seq: 42 };
  const first = await encryptSnapshotPart(vk, ref, 0, JSON.stringify({ v: 1, part: 0, last: false, registers: [], deleted: [] }));
  const parts = [first.hash, "cut"];
  Object.assign(transport, {
    snapshot: async () => ({ pointer: { ...ref, parts, size: 1 } }),
    getBlob: async (name: string) => {
      if (name === first.hash) return first.ciphertext;
      throw new Error("offline");
    },
  });
  const pull = t.mock.method(transport, "pull");
  await assert.rejects(sync.now({ waitMedia: true }), /offline/);
  parts.pop();
  await sync.now({ waitMedia: true });
  assert.equal(pull.mock.calls[0].arguments[0], "");
});

test("sync media settlement waits for sibling transfers after a failure", async (t) => {
  const { localEvent } = await import("../src/core/sync/log.ts");
  const { sync, e, transport } = await syncFixture(t);
  for (const file of ["a", "b"]) {
    localEvent(e.db, "media", file, { "/hash": file });
    localEvent(e.db, "blob", file, { "/name": file });
  }
  let settled = false;
  transport.getBlob = async (name) => {
    if (name === "a") throw new Error("first failed");
    await new Promise<void>((resolve) => setImmediate(resolve));
    settled = true;
    throw new Error("second failed");
  };
  await assert.rejects(sync.now({ waitMedia: true }), /first failed/);
  assert.equal(settled, true);
});

test("sync media keeps a local edit made during download and sends it on the next pass", async (t) => {
  const { localEvent, rowFor } = await import("../src/core/sync/log.ts");
  const { encryptBlob, sha256Hex } = await import("../src/core/sync/crypto.ts");
  const { mkdirSync, readFileSync, writeFileSync } = await import("node:fs");
  const { sync, e, transport, vk } = await syncFixture(t);
  mkdirSync(e.mediaDir, { recursive: true });
  const file = join(e.mediaDir, "clip.mp3");
  writeFileSync(file, "before");
  await sync.now({ waitMedia: true });
  const remote = Buffer.from("remote");
  const hash = await sha256Hex(remote), blob = await encryptBlob(vk, remote);
  localEvent(e.db, "media", "clip.mp3", { "/hash": hash });
  localEvent(e.db, "blob", hash, { "/name": blob.hash });
  transport.getBlob = async () => {
    writeFileSync(file, "edited locally");
    return new Uint8Array(blob.ciphertext);
  };
  await sync.now({ waitMedia: true });
  assert.equal(readFileSync(file, "utf8"), "edited locally");
  await sync.now({ waitMedia: true });
  assert.equal(rowFor(e.db, "media", "clip.mp3")?.hash, await sha256Hex(Buffer.from("edited locally")));
});

test("sync upload keeps identical files separate if one changes after scanning", async (t) => {
  const { localEvent, rowFor } = await import("../src/core/sync/log.ts");
  const { encryptBlob, sha256Hex } = await import("../src/core/sync/crypto.ts");
  const { mkdirSync, readdirSync, writeFileSync } = await import("node:fs");
  const { sync, e, transport, vk } = await syncFixture(t);
  mkdirSync(e.mediaDir, { recursive: true });
  for (const name of ["a.mp3", "b.mp3"]) writeFileSync(join(e.mediaDir, name), "original");
  const [first, second] = readdirSync(e.mediaDir, { withFileTypes: true }).map((d) => d.name);
  const remote = Buffer.from("remote");
  const hash = await sha256Hex(remote), blob = await encryptBlob(vk, remote);
  localEvent(e.db, "media", "incoming.mp3", { "/hash": hash });
  localEvent(e.db, "blob", hash, { "/name": blob.hash });
  transport.getBlob = async () => {
    writeFileSync(join(e.mediaDir, first), "edited");
    return new Uint8Array(blob.ciphertext);
  };
  await sync.now({ waitMedia: true });
  assert.equal(rowFor(e.db, "media", first)?.hash, await sha256Hex(Buffer.from("edited")));
  assert.equal(rowFor(e.db, "media", second)?.hash, await sha256Hex(Buffer.from("original")));
});

test("SQL browser opening releases the OPFS handle if journal setup fails", async (t) => {
  const module = new URL("../src/core/sql-wasm.ts?opfs", import.meta.url);
  const { loadSqliteWasm, openWasm } = await import(module.href);
  const sqlite = await loadSqliteWasm();
  let closed = false;
  const install = sqlite.installOpfsSAHPoolVfs;
  t.after(() => {
    if (install) sqlite.installOpfsSAHPoolVfs = install;
    else delete sqlite.installOpfsSAHPoolVfs;
  });
  sqlite.installOpfsSAHPoolVfs = async () => ({
    OpfsSAHPoolDb: class {
      exec() { throw new Error("journal unavailable"); }
      close() { closed = true; }
    },
  });
  const node = Object.getOwnPropertyDescriptor(process.versions, "node")!;
  let opening: Promise<unknown>;
  try {
    Object.defineProperty(process.versions, "node", { value: undefined });
    opening = openWasm("/opfs-test.db");
  } finally {
    Object.defineProperty(process.versions, "node", node);
  }
  await assert.rejects(opening, /journal unavailable/);
  assert.equal(closed, true);
});

test("SQL WASM refuses to overwrite another connection's newer commit", async () => {
  const { openWasm } = await import("../src/core/sql-wasm.ts");
  const dir = mkdtempSync(join(tmpdir(), "overlap-"));
  const path = join(dir, "collection.db");
  const first = await openWasm(path);
  try {
    first.exec("CREATE TABLE t (n INTEGER)");
    const other = await openWasm(path);
    try {
      first.exec("BEGIN IMMEDIATE; INSERT INTO t VALUES (1)");
      other.exec("INSERT INTO t VALUES (2)");
      assert.throws(() => first.exec("COMMIT"), /changed/);
      assert.deepEqual(first.prepare("SELECT n FROM t").all().map((row) => (row as { n: number }).n), [2]);
      first.exec("INSERT INTO t VALUES (3)");
      assert.equal((other.prepare("SELECT sum(n) AS n FROM t").get() as { n: number }).n, 5);
    } finally {
      other.close();
    }
  } finally {
    first.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("SQL WASM keeps committed writes preceding a later error in the same batch", async () => {
  const { createWasmConnection } = await import("../src/core/sql-wasm.ts");
  let bytes: Uint8Array | undefined;
  const db = await createWasmConnection({ persist: (data) => { bytes = data; } });
  try {
    db.exec("CREATE TABLE t (n INTEGER UNIQUE)");
    assert.throws(() => db.exec("INSERT INTO t VALUES (1); INSERT INTO t VALUES (1)"), /UNIQUE/);
  } finally {
    db.close();
  }
  const reopened = await createWasmConnection({ bytes });
  try {
    assert.equal(reopened.prepare("SELECT n FROM t").all().length, 1);
  } finally {
    reopened.close();
  }
});

test("failed builtin loading closes the opened database", async (t) => {
  const { Db } = await import("../src/core/db.ts");
  const close = t.mock.method(Db.prototype, "close");
  const dir = mkdtempSync(join(tmpdir(), "open-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  await assert.rejects(Etude.open(join(dir, "collection.db"), { home: dir, builtinTypesDir: join(dir, "missing") }), /ENOENT/);
  assert.equal(close.mock.callCount(), 1);
});

test("in-memory collections own separate temporary media and release it on close", async (t) => {
  const { existsSync } = await import("node:fs");
  const first = await collection(t);
  const other = await Etude.open(":memory:", { home: first.home });
  const folder = other.mediaDir;
  try {
    assert.notEqual(first.mediaDir, folder);
    const item = other.storeMedia("a.png", new Uint8Array([1]));
    assert.equal(first.readMediaFile(item.file), null);
    assert.ok(existsSync(item.path));
  } finally {
    other.close();
  }
  assert.equal(existsSync(folder), false);
});
