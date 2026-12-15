import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Etude } from "../src/core/engine.ts";
import { addCard, emptyBoard } from "../src/core/kanban.ts";
import type { Note } from "../src/core/notes.ts";
import { createApp } from "../src/server/app.ts";

const coordinatorPath = "../web/src/pages/notes/note-write-coordinator.ts";
const eventsPath = "../web/src/editor/kanban-events.ts";
const { createNoteWriteCoordinator } = await import(coordinatorPath);
const { clearLatestBoard, latestBoard, retainBoard, syncLatestBoard, kanbanChanged, saveBoardPatch } = await import(eventsPath);
const board = (title: string) => addCard(emptyBoard(), undefined, { title }).board;
const body = (kind: string, text: string) => {
  if (kind === "kanban") return { board: board(text) };
  if (kind === "canvas") return { scene: { elements: [{ id: text, type: "rectangle" }], appState: {}, files: {} } };
  if (kind === "page") return { doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] } };
  return { content: text };
};

async function session(t: TestContext, kind: "kanban" | "page" | "canvas" | "web") {
  const collection = await Etude.open(":memory:");
  t.after(() => collection.close());
  const note = collection.notes.create({ kind, title: "Initial", ...body(kind, "original") });
  const { id } = note;
  const app = createApp(collection);
  const patch = (change: object) => app.request("/api/notes/" + id, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(change),
  });
  const target = new EventTarget();
  Object.assign(globalThis, { window: target, document: target });
  const title = Promise.withResolvers<void>();
  const changes: { title?: string; base?: string }[] = [];
  const writes = createNoteWriteCoordinator({
    save: (_id: string, change: object) => saveBoardPatch(id, change, async (sent: { title?: string }) => {
      changes.push(sent);
      const response = await patch(sent);
      if (sent.title) await title.promise;
      if (!response.ok) throw Object.assign(new Error(response.statusText), { status: response.status });
      return response.json();
    }),
  });
  const client = { onSaved() {}, changed() {}, getHooks: () => ({ base: () => writes.snapshot(id).updated }) };
  const detach = writes.attach(id, client);
  const release = retainBoard(id, writes.has);
  t.after(() => {
    release();
    clearLatestBoard(id);
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
  });
  const queue = (change: object) => writes.queue(id, change, client, note);
  const flush = () => writes.flushTarget(id);
  return { id, note, patch, title, changes, writes, queue, flush, detach, latest: (): Note => collection.notes.get(id) };
}

for (const kind of ["kanban", "canvas", "web", "page"] as const) {
  test(`a title acknowledgement cannot rebase a queued ${kind} edit over an external body`, async (t) => {
    const e = await session(t, kind);
    assert.equal((await e.patch(body(kind, "theirs"))).status, 200);
    const external = e.latest();
    e.queue({ title: "Renamed" });
    const saving = e.flush();
    const mine = body(kind, "mine");
    e.queue(mine);
    const draining = e.flush();
    e.title.resolve();
    await saving;
    const result = await draining;
    assert.deepEqual(e.changes, [{ title: "Renamed" }, { ...mine, base: e.note.updated }]);
    assert.equal(result.error.status, 409);
    assert.deepEqual(e.latest(), { ...external, title: "Renamed", updated: e.latest().updated });
    assert.deepEqual(e.writes.recover(e.id), { ...e.note, title: "Renamed", ...mine });
  });
}

test("a metadata save with an unchanged board advances the queued edit", async (t) => {
  const e = await session(t, "kanban");
  e.queue({ title: "Renamed" });
  const saving = e.flush();
  const mine = board("mine");
  e.queue({ board: mine });
  e.title.resolve();
  await saving;
  const base = e.latest().updated;
  assert.ok((await e.flush()).ok);
  assert.deepEqual(e.changes[1], { base, board: mine });
});

test("opening a portal during a page debounce cannot turn a board write into a base-only PATCH", async (t) => {
  const e = await session(t, "kanban");
  const mine = board("mine");
  kanbanChanged(e.id, mine, "page", { updated: e.note.updated });
  e.queue({ board: mine });
  assert.equal((await e.patch({ board: board("theirs") })).status, 200);
  const external = e.latest();
  syncLatestBoard(e.id, external.board, external.updated);
  const result = await e.flush();
  assert.deepEqual(e.changes, [{ board: mine, base: e.note.updated }]);
  assert.equal(result.error.status, 409);
  assert.equal(latestBoard(e.id, external.updated), mine);
  assert.deepEqual(e.latest(), external);
});

test("discard while a portal stays mounted permits refresh, later edits and clean eviction", () => {
  const id = "shared";
  const release = retainBoard(id, () => false);
  kanbanChanged(id, board("discarded"), "page", { updated: "1" });
  clearLatestBoard(id, "discard");
  const fresh = board("original");
  assert.ok(syncLatestBoard(id, fresh, "1"));
  assert.equal(latestBoard(id), fresh);
  const next = board("new");
  kanbanChanged(id, next, "portal", { updated: "1" });
  release();
  assert.equal(latestBoard(id), next);
  clearLatestBoard(id, "discard");
  for (let i = 0; i < 128; i++) syncLatestBoard(String(i), fresh, "2");
  assert.equal(latestBoard(id), undefined);
});
