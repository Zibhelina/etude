import assert from "node:assert/strict";
import { test } from "node:test";
import { saveAndroidDocument, type AndroidDocuments } from "../src/browser/android-documents.ts";

function recorder(overrides: Partial<AndroidDocuments> = {}) {
  const events: string[] = [];
  const chunks: Buffer[] = [];
  const plugin: AndroidDocuments = {
    async choose({ name, mime }) {
      events.push(name, mime);
      return { cancelled: false };
    },
    async write({ data }) {
      events.push("write");
      chunks.push(Buffer.from(data, "base64"));
    },
    async finish() { events.push("finish"); },
    ...overrides,
  };
  return { plugin, events, chunks };
}

test("Android exports preserve bytes across bounded writes and close once", async () => {
  const { plugin, chunks, events } = recorder();
  const raw = Buffer.alloc(2 * 384 * 1024 + 41);
  for (let i = 0; i < raw.length; i++) raw[i] = i % 253;
  await saveAndroidDocument(plugin, new Blob([raw], { type: "text/csv; charset=UTF-8" }), "日本語.csv");
  assert.deepEqual(events, ["日本語.csv", "text/csv", "write", "write", "write", "finish"]);
  assert.deepEqual(chunks.map((b) => b.length), [384 * 1024, 384 * 1024, 41]);
  assert.deepEqual(Buffer.concat(chunks), raw);
});

test("Android closes empty documents and supplies a MIME fallback", async () => {
  const { plugin, events } = recorder();
  await saveAndroidDocument(plugin, new Blob(), "empty");
  assert.deepEqual(events, ["empty", "application/octet-stream", "finish"]);
});

test("Cancelling or failing to open the picker never writes or closes another document", async () => {
  const { plugin, events } = recorder({ async choose() { return { cancelled: true }; } });
  await saveAndroidDocument(plugin, new Blob(["unused"]), "cancelled");
  plugin.choose = async () => { throw new Error("busy"); };
  await assert.rejects(saveAndroidDocument(plugin, new Blob(["unused"]), "busy"), /busy/);
  assert.deepEqual(events, []);
});

test("Android closes a partial export on write failure and surfaces close errors", async () => {
  const { plugin, events } = recorder();
  const write = plugin.write;
  plugin.write = async (chunk) => {
    await write(chunk);
    if (events.length === 4) throw new Error("full");
  };
  await assert.rejects(saveAndroidDocument(plugin, new Blob([new Uint8Array(900000)]), "partial"), /full/);
  assert.deepEqual(events, ["partial", "application/octet-stream", "write", "write", "finish"]);
  plugin.finish = async () => { throw new Error("close failed"); };
  await assert.rejects(saveAndroidDocument(plugin, new Blob(), "empty"), /close failed/);
});
