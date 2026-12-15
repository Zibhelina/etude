import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Etude } from "../src/core/engine.ts";
import { addCard, emptyBoard } from "../src/core/kanban.ts";
import type { Note } from "../src/core/notes.ts";
import { createApp } from "../src/server/app.ts";

const coordinatorPath = "../web/src/pages/notes/note-write-coordinator.ts";
const eventsPath = "../web/src/editor/kanban-events.ts";
const { createNoteWriteCoordinator } = await import(coordinatorPath);
const { clearLatestBoard, kanbanChanged, queueBoard, saveBoardPatch } = await import(eventsPath);

async function workspace(t: TestContext, kind: "kanban" | "canvas" | "web" | "page") {
  const collection = await Etude.open(":memory:");
  t.after(() => collection.close());
  const note = collection.notes.create({ kind, title: "Original", ...(kind === "kanban" ? { board: emptyBoard() } : {}) });
  const { id } = note;
  const app = createApp(collection);
  const target = new EventTarget();
  Object.assign(globalThis, { window: target, document: target });
  t.after(() => {
    clearLatestBoard(id);
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
  });
  const sent: object[] = [];
  const saved: object[] = [];
  const revisions: string[] = [];
  const patch = async (body: object) => {
    sent.push(body);
    const response = await app.request("/api/notes/" + id, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    if (!response.ok) throw Object.assign(new Error(response.statusText), { status: response.status });
    const result: Note = await response.json();
    revisions.push(result.updated);
    return result;
  };
  const writes = createNoteWriteCoordinator({
    save: (target: string, body: object) => saveBoardPatch(target, body, patch),
  });
  const client = {
    onSaved(_note: Note, body: object) { saved.push(body); },
    changed() {},
    getHooks: () => ({ base: () => writes.snapshot(id).updated }),
  };
  const detach = writes.attach(id, client);
  t.after(detach);
  const queue = (body: object) => writes.queue(id, body, client, note);
  return { note, patch, sent, saved, revisions, queue, flush: () => writes.flushTarget(id), latest: () => collection.notes.get(id) };
}

for (const mode of ["sequential", "overlapping", "external"] as const) {
  test(`mixed Kanban page rename followed by a superseding portal edit (${mode})`, async (t) => {
    const e = await workspace(t, "kanban");
    const { id, updated } = e.note;
    const page = addCard(e.note.board!, undefined, { title: "page" }).board;
    e.queue({ title: "Renamed" });
    kanbanChanged(id, page, "page", { updated, origin: e.note.board });
    e.queue({ board: page });
    const portal = addCard(page, undefined, { title: "portal" }).board;
    kanbanChanged(id, portal, "portal", { updated, origin: page });
    queueBoard(id, portal, updated);
    const external = addCard(emptyBoard(), undefined, { title: "external" }).board;
    if (mode === "external") await e.patch({ board: external, base: updated });
    const flushPortal = () => saveBoardPatch(id, { board: portal, base: updated }, e.patch);
    const saving = e.flush();
    const pending = mode === "overlapping" ? flushPortal() : undefined;
    assert.ok((await saving).ok);
    if (mode === "external") {
      await assert.rejects(flushPortal(), { status: 409 });
      assert.deepEqual(e.latest().board, external);
    } else {
      await (pending ?? flushPortal());
      assert.deepEqual(e.latest().board, portal);
    }
    assert.equal(e.latest().title, "Renamed");
    assert.deepEqual(e.sent.slice(-2), [{ title: "Renamed" }, { board: portal, base: mode === "external" ? updated : e.revisions[0] }]);
    assert.deepEqual(e.saved, [{ title: "Renamed" }]);
  });
}

for (const kind of ["canvas", "web", "page", "kanban"] as const) {
  test(`mixed ${kind} acknowledgement matches the transmitted body and revision`, async (t) => {
    const e = await workspace(t, kind);
    const body = kind === "canvas" ? { scene: { elements: [], appState: {}, files: {} } }
      : kind === "web" ? { content: "<p>new</p>" }
      : kind === "page" ? { doc: { type: "doc", content: [{ type: "paragraph" }] } }
      : { board: addCard(emptyBoard(), undefined, { title: "new" }).board };
    e.queue({ title: "Renamed", ...body });
    assert.ok((await e.flush()).ok);
    assert.deepEqual(e.sent, [{ title: "Renamed", ...body, base: e.note.updated }]);
    assert.deepEqual(e.saved, e.sent);
  });
}
