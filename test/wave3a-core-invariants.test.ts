import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import type { startCore } from "../src/browser/client.ts";
import type { localCore } from "../web/src/lib/local-save.ts";
import { Etude } from "../src/core/engine.ts";
import { checkScene, docFromText } from "../src/core/notes.ts";
import { drain, install, localEvent } from "../src/core/sync/log.ts";
import { project, projectChanges, projectionPending } from "../src/core/sync/project.ts";
import { createApp } from "../src/server/app.ts";
import { cardFrame } from "../src/server/frame.ts";

async function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-invariants-"));
  const e = await Etude.open(":memory:", { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  install(e.db);
  return e;
}

for (const mode of ["changes", "full"]) {
  test(`Sync (${mode}) preserves the last renderable type until a valid correction arrives`, async (t) => {
    const e = await fixture(t);
    const id = "example";
    const fields = [{ name: "score", kind: "number" as const, default: 0 }];
    e.saveType({ id, name: "Example", fields, template: { html: "<p>Example</p>", css: "" }, grader: { kind: "self" } });
    drain(e.db);
    project(e);
    for (const [field, value, message, correction] of [
      ["/def/template/css", 17, /example.*template.css/, "p {color: teal}"],
      ["/def/fields", [{ ...fields[0], default: "bad" }], /example.*default.*number/, fields],
      ["/def/id", "different", /example.*definition id/, id],
    ] as const) {
      const before = e.type(id);
      localEvent(e.db, "types", id, { [field]: value });
      if (mode === "full") e.db.run("DELETE FROM sync_meta WHERE key='projection'");
      assert.equal(projectionPending(e), mode);
      assert.throws(() => projectChanges(e), message);
      assert.deepEqual(e.type(id), before);
      assert.match(cardFrame(e.type(id), "/"), /Example/);
      assert.equal(projectionPending(e), mode);
      localEvent(e.db, "types", id, { [field]: correction });
      assert.equal(projectChanges(e), mode);
      assert.equal(projectionPending(e), null);
      assert.match(cardFrame(e.type(id), "/"), /color: teal/);
    }
  });

  test(`Sync (${mode}) invalidates stale bases for equal and older stamps exactly once`, async (t) => {
    const e = await fixture(t);
    const n = e.notes.create({ title: "Editor", doc: docFromText("initial") });
    drain(e.db);
    project(e);
    for (const updated of [n.updated, "2000-01-01T00:00:00.000Z"]) {
      const base = e.notes.stamp(n.id).updated;
      const doc = docFromText("winner " + updated);
      localEvent(e.db, "notes", n.id, { "/doc": JSON.stringify(doc), "/updated": updated });
      if (mode === "full") e.db.run("DELETE FROM sync_meta WHERE key='projection'");
      assert.equal(projectChanges(e), mode);
      const saved = e.notes.get(n.id);
      assert.deepEqual(saved.doc, doc);
      assert.ok(saved.updated > base);
      assert.throws(() => e.notes.update(n.id, { base, doc: n.doc }), { status: 409, code: "changed" });
      project(e);
      assert.equal(e.notes.stamp(n.id).updated, saved.updated);
      assert.equal(e.db.get("SELECT 1 FROM sync_outbox"), undefined);
    }
  });
}

test("archive and restore change polling stamps for a subtree even in the same millisecond", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) });
  const e = await fixture(t);
  const root = e.notes.create({ title: "Parent" });
  const child = e.notes.create({ title: "Related", kind: "database", parentId: root.id });
  const app = createApp(e);
  for (const archived of [true, false]) {
    const before = [root, child].map(({ id }) => e.notes.stamp(id).updated);
    e.notes.setArchived(root.id, archived);
    for (const [i, { id }] of [root, child].entries()) {
      const poll = await app.request(`/api/notes/${id}/stamp`);
      const { updated } = await poll.json();
      assert.ok(updated > before[i]);
      assert.equal(e.notes.get(id).updated, updated);
      assert.equal(e.notes.get(id).archived, archived);
    }
  }
});

test("canvas writes require own file metadata while legacy drawings stay readable and repairable", async (t) => {
  const e = await fixture(t);
  const note = e.notes.create({ title: "Board", kind: "canvas" });
  const app = createApp(e);
  const image = { type: "image", id: "asset", fileId: "pic" };
  const scene = { elements: [image], files: {} };
  const res = await app.request(`/api/notes/${note.id}`, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ scene, base: note.updated }),
  });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /pic/);
  assert.deepEqual(e.notes.get(note.id), note);
  assert.throws(() => checkScene({ elements: [{ ...image, fileId: "constructor" }] }), /constructor/);
  assert.deepEqual(checkScene({ elements: [{ ...image, isDeleted: true }] }).elements, []);
  assert.equal(checkScene({ elements: [{ ...image, fileId: null }] }).elements.length, 1);
  e.db.run("UPDATE notes SET scene=? WHERE id=?", JSON.stringify(scene), note.id);
  const legacy = e.notes.get(note.id);
  assert.equal(legacy.scene!.elements[0].id, "asset");
  const files = { pic: { mimeType: "image/png", media: "files/" + "a".repeat(64) + ".png" } };
  assert.deepEqual(e.notes.update(note.id, { base: legacy.updated, scene: { ...scene, files } }).scene!.files, files);
});

test("concurrent frame requests share a failed import and recover with a fresh module", async () => {
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../src/browser/worker-core.ts", import.meta.url)),
    external: (id) => !id.endsWith("worker-core.ts") && !id.endsWith("retryable-boot.ts"),
    transform: { define: { "import.meta.env.DEV": "true" } },
  });
  try {
    const { output } = await bundle.generate({ format: "cjs", dynamicImportInCjs: false });
    const worker = {} as { createFrameLoader(): () => Promise<unknown> };
    const calls: string[] = [];
    const require = (id: string) => {
      if (id.startsWith("./frame-local.ts")) {
        calls.push(id);
        if (!id.includes("?")) throw new Error("offline");
      }
      return { mountOpfs: () => new Promise<void>(() => {}) };
    };
    new Function("exports", "require", "self", output[0].code)(worker, require, { addEventListener() {} });
    const load = worker.createFrameLoader();
    const first = load();
    assert.equal(load(), first);
    await assert.rejects(first, /offline/);
    const retry = load();
    assert.equal(load(), retry);
    await retry;
    assert.equal(load(), retry);
    assert.equal(calls.length, 2);
    assert.equal(calls[0], "./frame-local.ts");
    assert.match(calls[1], /\?retry/);
  } finally {
    await bundle.close();
  }
});

export function checkArrayKeys(core: ReturnType<typeof startCore>, local: NonNullable<ReturnType<typeof localCore>>) {
  const overflow = Object.assign([1], { "4294967295": 1 });
  const computed = Object.assign([1], { [-1]: 1 });
  const negative = Object.assign([1], { "-1": 1 });
  const padded = Object.assign([1], { "01": 1 });
  const decimal = Object.assign([1], { "1.5": 1 });
  // @ts-expect-error The largest uint32 is reserved.
  core.call("submit", 1, 2, overflow);
  // @ts-expect-error The largest uint32 is reserved.
  local.call("next", { allowedCardIds: overflow });
  // @ts-expect-error Computed negative keys survive the array index signature.
  core.call("next", { allowedCardIds: computed });
  // @ts-expect-error Computed negative keys survive the array index signature.
  local.call("submit", 1, 2, computed);
  // @ts-expect-error Negative string.
  core.call("submit", 1, 2, negative);
  // @ts-expect-error Negative string.
  local.call("submit", 1, 2, negative);
  // @ts-expect-error Leading zero.
  core.call("submit", 1, 2, padded);
  // @ts-expect-error Leading zero.
  local.call("submit", 1, 2, padded);
  // @ts-expect-error Fractional index.
  core.call("submit", 1, 2, decimal);
  // @ts-expect-error Fractional index.
  local.call("submit", 1, 2, decimal);
  const larger = Object.assign([1], { "10000000000": 1 });
  // @ts-expect-error A longer decimal string also exceeds the bound.
  core.call("submit", 1, 2, larger);
  const maximum = Object.assign([1], { "4294967294": 1 });
  local.call("submit", 1, 2, maximum);
  core.call("next", { allowedCardIds: [1, 2] });
  local.call("submit", 1, 2, [1, "two"] as const);
}
