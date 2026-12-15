import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Etude } from "../src/core/engine.ts";
import { syncFor } from "../src/core/sync/client.ts";
import { decryptEvent, generateVaultKey, syncKeys } from "../src/core/sync/crypto.ts";
import { install } from "../src/core/sync/log.ts";
import { FolderTransport, type WireEvent } from "../src/core/sync/transport.ts";

const budget = 6 * 1024 * 1024;

async function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "etude-push-"));
  const e = await Etude.open(":memory:", { home: dir });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });
  install(e.db);
  const transport = new FolderTransport(dir, "test");
  const key = await syncKeys(generateVaultKey());
  const add = (id: string, body: string, ciphertext: string | null = null) =>
    e.db.run("INSERT INTO sync_events(id,body,ciphertext) VALUES(?,?,?)", id, body, ciphertext);
  const push = (send: (events: WireEvent[]) => Promise<void>) => {
    transport.push = send;
    return syncFor(e)["push"](transport, key);
  };
  return { db: e.db, add, push, key };
}

test("large retries read only a budgeted prefix of ciphertext and never return its plaintext", async (t) => {
  const { db, add, push } = await setup(t);
  const ciphertext = "A".repeat(budget / 8);
  const body = JSON.stringify({ text: "b".repeat(512 * 1024) });
  for (let i = 18; i >= 0; i--) add(String(i).padStart(2, "0"), body, ciphertext);
  const all = t.mock.method(db, "all");
  const batches: string[][] = [];
  await push(async (events) => {
    assert.equal(db.sql.isTransaction, false);
    assert.ok(events.every((ev) => ev.ciphertext === ciphertext));
    batches.push(events.map((ev) => ev.id));
  });
  assert.deepEqual(batches.map((b) => b.length), [8, 8, 3]);
  assert.deepEqual(batches.flat(), Array.from({ length: 19 }, (_, i) => String(i).padStart(2, "0")));
  const payloads = all.mock.calls.map((c) => c.result as { body?: string; ciphertext?: string }[])
    .filter((rows) => rows[0]?.ciphertext);
  assert.deepEqual(payloads.map((rows) => rows.length), [8, 8, 3]);
  for (const rows of payloads) assert.ok(rows.every((r) => r.body == null));
});

test("UTF-8 sizing, exact boundary, failed push and retry preserve the original ciphertext", async (t) => {
  const { db, add, push, key } = await setup(t);
  const value = { text: "漢字🪶" };
  const body = JSON.stringify(value);
  const size = 4 * Math.ceil((Buffer.byteLength(body) + 29) / 3);
  add("a", "{}", "x".repeat(budget - size));
  add("b", body);
  add("c", body);
  let failed = "";
  await assert.rejects(push(async (events) => {
    assert.deepEqual(events.map((ev) => ev.id), ["a", "b"]);
    failed = events[1].ciphertext;
    assert.equal(failed.length, size);
    assert.equal(db.get("SELECT ciphertext FROM sync_events WHERE id='b'")!.ciphertext, failed);
    throw new Error("interrupted");
  }), /interrupted/);
  assert.equal(db.get("SELECT count(*) n FROM sync_events WHERE sent=1")!.n, 0);
  assert.equal(db.get("SELECT ciphertext FROM sync_events WHERE id='c'")!.ciphertext, null);
  const batches: string[][] = [];
  await push(async (events) => {
    batches.push(events.map((ev) => ev.id));
    for (const ev of events) {
      if (ev.id === "b") assert.equal(ev.ciphertext, failed);
      if (ev.id !== "a") assert.deepEqual(await decryptEvent(key, ev.id, ev.ciphertext), value);
    }
  });
  assert.deepEqual(batches, [["a", "b"], ["c"]]);
  assert.equal(db.get("SELECT count(*) n FROM sync_events WHERE sent=0")!.n, 0);
});

test("a single oversize event advances, ordinary pages still stop at 200", async (t) => {
  const { add, push } = await setup(t);
  add("a", "{}", "x".repeat(budget + 4));
  for (let i = 0; i < 201; i++) add("b" + i, "{}", "AAAA");
  const sizes: number[] = [];
  await push(async (events) => { sizes.push(events.length); });
  assert.deepEqual(sizes, [1, 200, 1]);
});

test("the final ciphertext check still splits events that grow during JSON serialization", async (t) => {
  const { add, push, key } = await setup(t);
  add("a", "{}", "A".repeat(budget - 56));
  add("b", '{"n":1e20}');
  const batches: string[][] = [];
  await push(async (events) => {
    batches.push(events.map((ev) => ev.id));
    for (const event of events) {
      if (event.id === "b") assert.deepEqual(await decryptEvent(key, event.id, event.ciphertext), { n: 1e20 });
    }
  });
  assert.deepEqual(batches, [["a"], ["b"]]);
});
