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

test("plugin CSS skips invalid backslash-newline escapes without stalling", async () => {
  const { spawnSync } = await import("node:child_process");
  const css = ".x { color: blue\\\n red; background: image-set(\\\n url(#icon) 1x); width: 2px }";
  const module = new URL("../src/core/plugin-css.ts", import.meta.url);
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { sanitizePluginCss } from ${JSON.stringify(module.href)};
    console.log(sanitizePluginCss(${JSON.stringify(css)}).css);
  `], { encoding: "utf8", timeout: 3000 });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  assert.match(result.stdout, /width: 2px/);
});

test("pack export retains items that currently have no active faces", async (t) => {
  const e = await collection(t);
  e.saveType({ id: "optional", name: "Optional", fields: [{ name: "front", kind: "text" }], faces: ["main"],
    facesWhen: "return fields.front ? ['main'] : [];", template: { html: "{{front}}" }, grader: { kind: "self" } });
  e.upsertItem({ id: "draft", type: "optional", deck: "Drafts", fields: { front: "" } });
  assert.equal(e.db.get("SELECT count(*) n FROM cards")!.n, 0);
  assert.deepEqual(e.exportPack({ deck: "Drafts" }).items.map((item) => item.id), ["draft"]);
  assert.deepEqual(e.exportPack({ query: "is:new" }).items, []);
});

test("pack rollback removes new inline media and keeps preexisting files", async (t) => {
  const { readdirSync } = await import("node:fs");
  const e = await collection(t);
  const existing = e.storeMedia("first.png", Buffer.from("a"));
  const items = [
    { id: "q", deck: "Test", type: "basic", fields: { front: "data:image/png;base64,YQ==", back: "data:image/png;base64,Yg==" } },
    { id: "bad", deck: "Test", type: "missing", fields: {} },
  ];
  assert.throws(() => e.importPack({ etude: "pack/1", items }), /import failed/);
  assert.deepEqual(readdirSync(join(e.mediaDir, "files")), [existing.file.slice("files/".length)]);
  assert.equal(e.db.get("SELECT COUNT(*) AS n FROM items")!.n, 0);
});

test("media cleanup keeps Anki URLs with punctuation inside the filename", async (t) => {
  const { mkdirSync, utimesSync, writeFileSync } = await import("node:fs");
  const e = await collection(t, true);
  const dir = join(e.mediaDir, "anki");
  mkdirSync(dir, { recursive: true });
  for (const name of ["a=b.png", "it's.png", "old.png"]) {
    writeFileSync(join(dir, name), "x");
    utimesSync(join(dir, name), 1, 1);
  }
  e.upsertItem({ id: "punctuation", type: "basic", deck: "Test",
    fields: { front: '<img src="/media/anki/a%3Db.png">', back: `<img src="/media/anki/it's.png">` } });
  assert.deepEqual(e.unusedMedia().map((f) => f.path), ["anki/old.png"]);
});

async function openFolder(t: TestContext) {
  const { mkdirSync } = await import("node:fs");
  const { fsId } = await import("../src/core/folders.ts");
  const e = await collection(t, true);
  const dir = join(e.home, "local");
  mkdirSync(dir);
  const folder = e.folders.open(dir);
  return { e, dir, at: (rel: string) => fsId(folder.id, rel) };
}

test("folder rename keeps pins and custom order in a case-distinct sibling", async (t) => {
  const { existsSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { e, dir, at } = await openFolder(t);
  mkdirSync(join(dir, "Shelf"));
  if (existsSync(join(dir, "shelf"))) return t.skip("case-insensitive disk");
  mkdirSync(join(dir, "shelf", "group"), { recursive: true });
  writeFileSync(join(dir, "shelf", "group", "a.md"), "text");
  e.folders.pin(at("shelf/group/a.md"), true);
  e.folders.arrange(at("shelf/group"), ["a.md"]);
  e.folders.rename(at("Shelf"), "Moved");
  assert.ok(e.folders.summary(at("shelf/group/a.md")).pinned);
  assert.ok(e.folders.isArranged(at("shelf/group")));
});

test("folder bring refuses a partial move before trashing unlisted files", async (t) => {
  const { existsSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { bringIntoNotebook } = await import("../src/core/folder-bring.ts");
  const { e, dir, at } = await openFolder(t);
  mkdirSync(join(dir, "Docs"));
  for (const name of ["page.md", ".hidden.md"]) writeFileSync(join(dir, "Docs", name), "text");
  await assert.rejects(bringIntoNotebook(e, [at("Docs")], null), /hidden|unlisted/i);
  assert.ok(existsSync(join(dir, "Docs", ".hidden.md")));
  assert.equal(e.notes.list().length, 0);
});

test("folder trash applies the same location checks as restore", async (t) => {
  const { existsSync, mkdirSync, symlinkSync, writeFileSync } = await import("node:fs");
  const { e, dir, at } = await openFolder(t);
  const bin = join(e.home, "other");
  mkdirSync(bin);
  symlinkSync(bin, join(dir, ".trash"), "junction");
  writeFileSync(join(dir, "a.md"), "text");
  assert.throws(() => e.folders.trash(at("a.md")), /leaves the folder/);
  assert.ok(existsSync(join(dir, "a.md")));
});

test("folder media cleanup recognizes mixed-case Markdown extensions", async (t) => {
  const { mkdirSync, utimesSync, writeFileSync } = await import("node:fs");
  const { e, dir } = await openFolder(t);
  const file = join(e.mediaDir, "anki", "kept.png");
  mkdirSync(join(e.mediaDir, "anki"), { recursive: true });
  writeFileSync(file, "image");
  utimesSync(file, 1, 1);
  writeFileSync(join(dir, "read.Md"), "![](/media/anki/kept.png)");
  assert.deepEqual(e.unusedMedia(), []);
});

test("folder take avoids merging a note tree into a linked directory", async (t) => {
  const { existsSync, mkdirSync, symlinkSync } = await import("node:fs");
  const { takeIntoFolder } = await import("../src/core/folder-take.ts");
  const { e, dir, at } = await openFolder(t);
  const other = join(e.home, "other");
  mkdirSync(other);
  symlinkSync(other, join(dir, "Docs"), "junction");
  const group = e.notes.create({ kind: "folder", title: "Docs" });
  e.notes.create({ parentId: group.id, kind: "file", title: "a.md", content: "text" });
  await takeIntoFolder(e, group.id, at(""), { keep: true });
  assert.ok(!existsSync(join(other, "a.md")));
  assert.ok(existsSync(join(dir, "Docs 2", "a.md")));
});

test("folder bring follows links in mixed-case page extensions", async (t) => {
  const { writeFileSync, readFileSync } = await import("node:fs");
  const { bringIntoNotebook } = await import("../src/core/folder-bring.ts");
  const { e, dir, at } = await openFolder(t);
  writeFileSync(join(dir, "a.md"), "text");
  const file = join(dir, "other.ETUDE");
  const link = { type: "noteLink", attrs: { id: at("a.md"), title: "a.md" } };
  writeFileSync(file, JSON.stringify({ etude: 1, doc: { type: "doc", content: [{ type: "paragraph", content: [link] }] } }));
  const result = await bringIntoNotebook(e, [at("a.md")], null);
  assert.equal(result.relinked.files, 1);
  assert.ok(readFileSync(file, "utf8").includes(result.moved[0].id));
});

const samplePackage = join(import.meta.dirname, "fixtures", "anki", "sample.apkg");

async function ankiSample() {
  const { readFileSync } = await import("node:fs");
  const { openPackage } = await import("../src/core/anki/package.ts");
  const { readCollection } = await import("../src/core/anki/collection.ts");
  return readCollection(openPackage(readFileSync(samplePackage)).collection);
}

test("Anki import preview counts actual media bytes without creating files", async (t) => {
  const { existsSync } = await import("node:fs");
  const e = await collection(t, true);
  const preview = e.importAnki(samplePackage, { dryRun: true });
  assert.equal(existsSync(join(e.mediaDir, "anki")), false);
  const actual = e.importAnki(samplePackage);
  assert.ok(actual.media.bytes > 0);
  assert.deepEqual(preview.media, actual.media);
});

test("Anki import rolls back cards and reviews when its media destination fails", async (t) => {
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const e = await collection(t, true);
  mkdirSync(e.mediaDir, { recursive: true });
  writeFileSync(join(e.mediaDir, "anki"), "occupied");
  assert.throws(() => e.importAnki(samplePackage));
  assert.equal(e.db.get("SELECT COUNT(*) n FROM cards")!.n, 0);
  assert.equal(e.db.get("SELECT COUNT(*) n FROM reviews")!.n, 0);
});

test("Anki deck configs with colliding slugs keep their own limits", async () => {
  const { convertCollection } = await import("../src/core/anki/convert.ts");
  const col = await ankiSample();
  col.configs[0].name = "A B";
  col.configs[1].name = "A-B";
  const plan = convertCollection(col, { scheduling: false, media: new Map() });
  assert.equal(plan.presets.length, 2);
  for (const deck of plan.decks) {
    const source = col.decks.find((d) => d.name === deck.name)!;
    const cfg = col.configs.find((c) => c.id === source.configId)!;
    assert.equal(plan.presets.find((p) => p.id === deck.presetId)?.config.newPerDay, cfg.newPerDay);
  }
});

test("Anki typed clozes accept answers nested inside another cloze", async () => {
  const { initSandbox, runScript } = await import("../src/core/sandbox.ts");
  const { convertCollection } = await import("../src/core/anki/convert.ts");
  await initSandbox();
  const col = await ankiSample();
  const plan = convertCollection(col, { scheduling: false, media: new Map() });
  const type = plan.types.find((t) => t.id === "anki-cloze-typed")!;
  const result = runScript<{ key: { accepted: string[] } }>(type.prepare!, {
    params: ["fields", "face"], args: { fields: { Text: "{{c1::one {{c2::two::hint}}}}" }, face: "c2" }, where: "cloze",
  });
  assert.deepEqual(result.key.accepted, ["two"]);
});

test("Anki short steps stay at least one schedulable minute", async () => {
  const { convertCollection } = await import("../src/core/anki/convert.ts");
  const col = await ankiSample();
  for (const cfg of col.configs) {
    cfg.learnSteps = [0.25, 2];
    cfg.relearnSteps = [0.1];
  }
  const [p] = convertCollection(col, { scheduling: false, media: new Map() }).presets;
  assert.deepEqual(p.config.learningSteps, ["1m", "2m"]);
  assert.deepEqual(p.config.relearningSteps, ["1m"]);
});

test("Anki failed re-import leaves earlier media files intact", async (t) => {
  const { mkdirSync, readFileSync, readdirSync, writeFileSync } = await import("node:fs");
  const e = await collection(t, true);
  const dir = join(e.mediaDir, "anki");
  mkdirSync(join(dir, "beep.mp3"), { recursive: true });
  writeFileSync(join(dir, "dot.png"), "original");
  assert.throws(() => e.importAnki(samplePackage));
  assert.equal(readFileSync(join(dir, "dot.png"), "utf8"), "original");
  assert.deepEqual(readdirSync(dir).sort(), ["beep.mp3", "dot.png"]);
  assert.equal(e.db.get("SELECT COUNT(*) n FROM items")!.n, 0);
});

function basic(e: Etude, id = "x", deck = "Root", tags: string[] = []) {
  return e.createItem({ id, deck, type: "basic", fields: { front: id, back: "answer" }, tags }).cardIds[0];
}

test("a failed subtree rename rolls back even the newly created parent", async (t) => {
  const e = await collection(t);
  const child = "Root::" + "c".repeat(490);
  basic(e, "q", child);
  assert.throws(() => e.renameDeck("Root", "Parent::Longer"), /too long/);
  assert.equal(e.item("q").deck, child);
  assert.throws(() => e.deck("Parent"), /unknown deck/);
});

test("reorder resolves the stored parent and preserves distinct non-ASCII siblings", async (t) => {
  const e = await collection(t);
  e.ensureDeck("Root::É");
  e.ensureDeck("Root::é");
  assert.deepEqual(e.reorderDecks("root", ["ROOT::É", "Root::é"]), ["Root::É", "Root::é"]);
  assert.deepEqual(e.reorderDecks("Root", ["Root::é", "Root::É"]), ["Root::é", "Root::É"]);
});

test("duplicating a maximum length item reserves space for a unique suffix", async (t) => {
  const e = await collection(t);
  const id = "x".repeat(200);
  basic(e, id);
  const copy = e.duplicateItem(id);
  assert.equal(copy.length, 200);
  assert.notEqual(e.duplicateItem(id), copy);
  assert.equal(e.item(copy).fields.front, id);
});

test("a rating validates the attempt again under the write lock", async (t) => {
  const e = await collection(t);
  const id = basic(e);
  const { attemptId } = await e.submit(id, 1, "answer");
  assert.ok(attemptId);
  const tx = e.db.tx.bind(e.db);
  t.mock.method(e.db, "tx", (fn: () => unknown) => {
    e.rate(id, 3, { attemptId });
    return tx(fn);
  }, { times: 1 });
  assert.throws(() => e.rate(id, 4, { attemptId }), /already rated/);
  assert.equal(e.db.get("SELECT count(*) AS n FROM reviews")!.n, 1);
});

test("rating and undo preserve unrelated and longer sibling burials", async (t) => {
  const e = await collection(t);
  e.saveType({ id: "multi", name: "Multi", faces: ["a", "b", "c", "d"], fields: [{ name: "front", kind: "text" }], template: { html: "{{front}}" }, grader: { kind: "self" } });
  const [id, long, manual, fresh] = e.createItem({ id: "multi", type: "multi", fields: { front: "x" }, deck: "Root" }).cardIds;
  const later = new Date(e.nextDayStart().getTime() + 86400_000);
  const buried = (card: number) => e.db.get("SELECT buried_until FROM cards WHERE id=?", card)!.buried_until;
  e.setBuried([long], later);
  e.rate(id, 3);
  assert.equal(buried(long), later.toISOString());
  assert.ok(buried(fresh));
  e.setBuried([manual], later);
  e.undo();
  assert.equal(buried(long), later.toISOString());
  assert.equal(buried(manual), later.toISOString());
  assert.equal(buried(fresh), null);
});

test("rated search excludes future reviews even with a rating filter", async (t) => {
  const e = await collection(t);
  e.rate(basic(e, "future"), 4, { at: new Date(Date.now() + 3600_000) });
  e.rate(basic(e, "past"), 4, { at: new Date(Date.now() - 3600_000) });
  for (const query of ["rated:1", "rated:1:4"]) assert.deepEqual(e.search(query).rows.map((r) => r.itemId), ["past"]);
});

function clock(t: TestContext, zone: string, iso: string) {
  const prior = process.env.TZ;
  process.env.TZ = zone;
  t.after(() => { if (prior === undefined) delete process.env.TZ; else process.env.TZ = prior; });
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(iso) });
}

test("weekly totals include the entire first study day across fall back", async (t) => {
  clock(t, "America/New_York", "2025-11-02T12:00:00-05:00");
  const e = await collection(t);
  e.rate(basic(e), 4, { at: new Date("2025-10-27T04:30:00-04:00") });
  const stats = e.stats({}, 7);
  assert.equal(stats.weeks[0].reviews, 1);
});

test("adaptive pace uses seven local study days and groups reviews across midnight", async (t) => {
  clock(t, "America/New_York", "2025-11-02T12:00:00-05:00");
  const e = await collection(t);
  const id = basic(e);
  e.updateDeck("Root", { config: { adaptivePace: true } });
  for (const time of ["2025-10-26T04:05:00-04:00", "2025-10-26T23:30:00-04:00", "2025-10-27T02:30:00-04:00"]) {
    const ts = new Date(time).toISOString();
    for (let i = 0; i < 10; i++) {
      e.db.run(`INSERT INTO reviews (card_id, ts, rating, state, card_before, due_after, duration_ms)
                VALUES (?, ?, 3, 2, '{"stability":2}', ?, 60000)`, id, ts, ts);
    }
  }
  const summary = e.learnerSummary("Root");
  assert.ok(summary.adaptive);
  assert.equal(summary.pace?.minutesPerDay, 30);
});

test("adaptive queues resolve the deck before placement and skip archived levels after a cached read", async (t) => {
  const e = await collection(t);
  const first = basic(e, "first", "Root::Old", ["l1"]);
  const second = basic(e, "second", "Root", ["l2"]);
  e.updateDeck("Root", { config: { adaptiveChallenge: true, levels: [{ tag: "l1" }, { tag: "l2" }] } });
  assert.equal(e.queue({ deck: "root", placement: true }).news.length, 1);
  assert.deepEqual(e.queue({ deck: "Root" }).news.map((c) => c.id), [first]);
  e.setDeckArchived("Root::Old", true);
  assert.deepEqual(e.queue({ deck: "Root" }).news.map((c) => c.id), [second]);
});

test("skill tags matching Object properties are ordinary skill names", async () => {
  const { fitSkills } = await import("../src/core/learner.ts");
  const fit = fitSkills([{ cardId: 1, key: "k", skills: ["constructor", "__proto__"], score: 1 }]);
  for (const key of ["constructor", "__proto__"]) {
    assert.equal(fit.answers[key], 1);
    assert.equal(fit.success[key], 1);
    assert.ok(Number.isFinite(fit.ability[key]));
  }
});

test("Study and the deck tree charge suspended answers to the parent allowance", async (t) => {
  const e = await collection(t);
  const first = basic(e, "one", "Root::First");
  basic(e, "two");
  basic(e, "three");
  e.updateDeck("Root", { config: { newPerDay: 2 } });
  e.rate(first, 4);
  e.setSuspended([first], true);
  for (const counts of [e.counts({ deck: "Root" }), e.deckTree()[0]]) {
    assert.equal(counts.new, 1);
    assert.equal(counts.doneToday, 1);
  }
});

test("Home and the due badge include the full adaptive allowance", async (t) => {
  const { buildHomeSummary, libraryDueBadge } = await import("../src/core/home.ts");
  const e = await collection(t);
  for (const id of ["a", "b", "c"]) basic(e, id);
  e.updateDeck("Root", { config: { adaptivePace: true, newPerDay: 1, newPerDayMin: 3, newPerDayMax: 3 } });
  assert.equal(e.counts({ deck: "Root" }).new, 3);
  assert.equal(buildHomeSummary(e).today.dueNew, 3);
  assert.equal(libraryDueBadge(e).dueTotal, 3);
});

test("a cached deck tree expires at rollover even inside the usual cache lifetime", async (t) => {
  clock(t, "UTC", "2025-01-01T03:59:59Z");
  const e = await collection(t);
  basic(e);
  e.updateDeck("Root", { config: { todayLimits: { day: e.studyDay(), newPerDay: 0 } } });
  assert.equal(e.deckTree()[0].new, 0);
  t.mock.timers.tick(2000);
  assert.equal(e.deckTree()[0].new, 1);
});

test("Leitner Hard clamps the stored box after the box list shrinks", async (t) => {
  clock(t, "UTC", "2025-01-01T12:00:00Z");
  const e = await collection(t);
  const id = basic(e);
  e.updateDeck("Root", { config: { scheduler: "leitner" } });
  e.rate(id, 4);
  e.updateDeck("Root", { config: { scheduler: "leitner", schedulerOptions: { boxes: "5" } } });
  assert.equal(e.rate(id, 2).due, "2025-01-06T04:00:00.000Z");
});

test("deadline replay caps at review time even after the exam", async (t) => {
  clock(t, "UTC", "2025-01-01T12:00:00Z");
  const e = await collection(t);
  const id = basic(e);
  e.updateDeck("Root", { config: { deadline: "2025-01-03T12:00:00Z", deadlineMargin: 6, enableFuzz: false } });
  const due = e.rate(id, 4).due;
  t.mock.timers.setTime(Date.parse("2025-01-05T12:00:00Z"));
  e.reschedule();
  assert.equal(e.item("x").cards[0].due, due);
});

test("script previews get the original creation time after a due date change", async (t) => {
  const e = await collection(t);
  const id = basic(e);
  e.saveScheduler({ id: "created", name: "Created", schedule: "return { due: Date.parse(card.created) + 864000000 };" });
  e.updateDeck("Root", { config: { scheduler: "created" } });
  e.setDue([id], new Date(Date.now() + 2 * 86400_000));
  assert.equal(e.present(id).intervals[3], e.rate(id, 3).due);
});

test("rating previews account for Easy Days and the live load", async (t) => {
  clock(t, "UTC", "2025-01-01T12:00:00Z");
  const e = await collection(t);
  const id = basic(e);
  const other = basic(e, "other");
  e.updateDeck("Root", { config: { enableFuzz: false } });
  const due = new Date(e.present(id).intervals[4]);
  e.rate(other, 4);
  e.setDue([other], due);
  for (const enableLoadBalance of [false, true]) {
    const easyDays = Array<number>(7).fill(1);
    if (!enableLoadBalance) easyDays[due.getDay()] = 0;
    e.updateDeck("Root", { config: { enableFuzz: false, easyDays, enableLoadBalance } });
    const preview = e.present(id).intervals[4];
    const result = e.rate(id, 4);
    assert.notEqual(result.due, due.toISOString());
    assert.equal(preview, result.due);
    e.undo();
  }
});

test("optimizing a mixed deck leaves a type-selected drill's due date alone", async (t) => {
  const { defaultWeights } = await import("../src/core/optimize.ts");
  const e = await collection(t);
  const weights = defaultWeights();
  weights.splice(0, 4, 0.05, 0.08, 0.12, 0.20);
  e.updateDeck(e.ensureDeck("Root"), { config: { weights } });
  for (let i = 0; i < 100; i++) {
    const id = basic(e, "q" + i);
    for (let j = 0; j < 6; j++) {
      const ts = new Date(Date.UTC(2024, 0, 1 + 2 ** j, 12)).toISOString();
      e.db.run("INSERT INTO reviews (card_id, ts, rating, state, card_before, due_after) VALUES (?, ?, ?, ?, '{}', ?)",
        id, ts, j && (i + j) % 11 === 0 ? 1 : 3, j ? 2 : 0, ts);
    }
  }
  e.saveType({ ...e.type("basic"), id: "practice", name: "Practice", scheduler: "drill" });
  const [id] = e.createItem({ id: "drill", type: "practice", deck: "Root", fields: { front: "q", back: "a" } }).cardIds;
  e.rate(id, 0);
  const due = new Date("2040-01-01T12:00:00Z");
  e.setDue([id], due);
  const result = await e.optimizeWeights({ deck: "Root" }, { apply: true, reschedule: true });
  assert.equal(result.rescheduled, 100);
  assert.equal(e.item("drill").cards[0].due, due.toISOString());
});

test("moving between distinct accented parents never merges two existing decks", async (t) => {
  const e = await collection(t);
  basic(e, "first", "É::Unit");
  basic(e, "second", "é::Unit");
  assert.throws(() => e.moveDeck("É::Unit", "é"), /already has/);
  assert.equal(e.item("first").deck, "É::Unit");
});

test("invalid clock settings cannot break queue construction or survive a read", async (t) => {
  const e = await collection(t);
  basic(e);
  for (const patch of [{ dayStartHour: 1.5 }, { learnAheadMinutes: NaN }, { learnAheadMinutes: -1 }]) {
    assert.throws(() => e.updateSettings(patch), /dayStartHour|learnAheadMinutes/);
  }
  e.db.setSetting("settings", { dayStartHour: null, learnAheadMinutes: "invalid" });
  assert.equal(e.settings().dayStartHour, 4);
  assert.equal(e.queue({}).news.length, 1);
});

test("fractional learning and relearning steps reach the scheduler in whole minutes", async (t) => {
  clock(t, "UTC", "2025-01-01T12:00:00Z");
  const e = await collection(t);
  const id = basic(e);
  e.updateDeck("Root", { config: { learningSteps: ["0.5h", "1.5h"], relearningSteps: ["0.25m"] } });
  assert.equal(e.present(id).intervals[1], "2025-01-01T12:30:00.000Z");
  assert.equal(e.rate(id, 3).due, "2025-01-01T13:30:00.000Z");
  e.rate(id, 4);
  t.mock.timers.tick(86400_000);
  assert.equal(e.rate(id, 1).due, "2025-01-02T12:01:00.000Z");
});

test("a non-numeric script grade never suggests a failing rating", async (t) => {
  const e = await collection(t);
  e.saveType({ ...e.type("basic"), id: "scored", name: "Scored", grader: { kind: "script", code: "return {score: 'unknown'};" } });
  const [id] = e.createItem({ id: "x", type: "scored", deck: "Root", fields: { front: "q", back: "a" } }).cardIds;
  const { grade } = await e.submit(id, 1, "answer");
  assert.equal(grade.suggested, null);
  assert.equal(grade.verdict, "ungraded");
  assert.ok(grade.grader.error);
});

test("malformed response content falls back to self review without losing the attempt", async (t) => {
  const e = await collection(t);
  e.saveType({ ...e.type("basic"), id: "judged", name: "Judged", grader: { kind: "hybrid", code: "return {defer: true};" } });
  const [id] = e.createItem({ id: "x", type: "judged", deck: "Root", fields: { front: "q", back: "a" } }).cardIds;
  e.updateSettings({ ai: { ...e.settings().ai, gradingEnabled: true, decision: null, feedback: { kind: "openai-chat", url: "http://127.0.0.1:9/chat", model: "test" } } });
  t.mock.method(globalThis, "fetch", async () => Response.json({ choices: [{ message: { content: [] } }] }));
  const { grade, attemptId } = await e.submit(id, 1, "answer");
  assert.ok(attemptId);
  assert.equal(grade.verdict, "ungraded");
  assert.ok(grade.selfReview && grade.grader.error);
});

test("a case-insensitive deck lookup retains the in-progress concept cap", async (t) => {
  const e = await collection(t);
  const first = basic(e, "first", "Root", ["concept::a"]);
  basic(e, "second", "Root", ["concept::b"]);
  e.updateDeck("Root", { config: { prerequisites: true, conceptsInProgress: 1 } });
  e.rate(first, 3);
  assert.equal(e.counts({ deck: "Root" }).new, 0);
  assert.equal(e.counts({ deck: "root" }).new, 0);
});

test("Library does not cache a pre-write result against a post-write stamp", async (t) => {
  const e = await collection(t);
  const id = basic(e);
  const read = e.db.all.bind(e.db);
  const mock = t.mock.method(e.db, "all", (query: string, ...values: import("../src/core/sql.ts").SqlValue[]) => {
    const rows = read(query, ...values);
    if (query.includes("SELECT r.ts, r.rating, r.state, r.duration_ms")) e.rate(id, 4);
    return rows;
  });
  e.libraryStats();
  mock.mock.restore();
  assert.equal(e.libraryStats().today.reviews, 1);
});

test("presets reject invalid weights before they replace working intervals", async (t) => {
  const e = await collection(t);
  const weights = Array<number>(21).fill(1);
  weights[2] = NaN;
  assert.throws(() => e.savePreset({ id: "broken", name: "Broken", config: { weights } }), /weights/);
  assert.throws(() => e.preset("broken"), /unknown preset/);
});
