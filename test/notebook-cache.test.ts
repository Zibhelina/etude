import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { transformSync } from "rolldown/experimental";

// This client module has no runtime dependency on the DOM, React or the API client.
const cachePath = "../web/src/pages/notes/note-cache.ts";
const { createNoteCache } = await import(cachePath);

function page(id: string) {
  return { id, title: "Before", doc: { type: "doc" }, local: { folder: "root", path: id, name: id, type: "etude", size: 0, pageTitle: "Previous" } };
}

test("editing a cached note defers serialization through metadata saves and reads only the latest draft once", () => {
  const { cacheNote, patchCache, getCachedNote } = createNoteCache(() => {});
  const original = page("a");
  cacheNote(original);
  let reads = 0;
  const doc = { type: "doc", content: [{ type: "paragraph" }] };
  patchCache("a", { doc: () => assert.fail("superseded draft") });
  patchCache("a", { doc: () => { reads++; return doc; } });
  patchCache("a", { title: "After", pageTitle: "  Title  ", updated: "v2", icon: null });
  assert.equal(reads, 0);
  const saved = getCachedNote("a");
  assert.equal(saved.doc, doc);
  assert.equal(saved.title, "After");
  assert.equal(saved.updated, "v2");
  assert.equal(saved.local.pageTitle, "Title");
  assert.equal(original.local.pageTitle, "Previous");
  assert.equal(getCachedNote("a"), saved);
  assert.equal(reads, 1);
  patchCache("a", { pageTitle: null });
  assert.ok(!Object.hasOwn(getCachedNote("a").local, "pageTitle"));
});

test("a concrete document or a fresh snapshot replaces pending editor reads", () => {
  const { cacheNote, patchCache, getCachedNote } = createNoteCache(() => {});
  const stale = () => assert.fail("serialized a discarded editor");
  cacheNote(page("a"));
  patchCache("a", { doc: stale });
  const doc = { type: "doc", content: [] };
  patchCache("a", { doc });
  assert.equal(getCachedNote("a").doc, doc);
  patchCache("a", { doc: stale });
  const fresh = page("a");
  cacheNote(fresh);
  assert.equal(getCachedNote("a"), fresh);
});

test("folder eviction forgets descendants and their drafts but not similarly named siblings", () => {
  const cleared: string[] = [];
  const { cacheNote, patchCache, evictNote, getCachedNote } = createNoteCache((id: string) => cleared.push(id));
  const parent = "fs:root/a";
  const child = `${parent}/b/c`;
  for (const id of [parent, child, `${parent}b`]) cacheNote(page(id));
  patchCache(child, { doc: () => assert.fail("evicted draft") });
  evictNote(parent);
  assert.deepEqual(cleared, [parent]);
  assert.equal(getCachedNote(parent), undefined);
  patchCache(child, { title: "Late save" });
  assert.equal(getCachedNote(child), undefined);
  assert.equal(getCachedNote(`${parent}b`).id, `${parent}b`);
  cacheNote(page(child));
  assert.equal(getCachedNote(child).title, "Before");
});

test("cache capacity follows write order, not how often panes read a note", () => {
  const { cacheNote, patchCache, getCachedNote } = createNoteCache(() => {});
  for (let i = 0; i < 32; i++) cacheNote(page(String(i)));
  patchCache("0", { title: "Promoted" });
  assert.ok(getCachedNote("1"));
  cacheNote(page("32"));
  assert.equal(getCachedNote("1"), undefined);
  assert.equal(getCachedNote("0").title, "Promoted");
  assert.ok(getCachedNote("32"));
});

// Mount the production hooks with a controlled transport and no app shell.
const coordinatorPath = "../web/src/pages/notes/note-write-coordinator.ts";
const { createNoteWriteCoordinator } = await import(coordinatorPath);

function hook(file: string, name: string, deps: Record<string, unknown>) {
  const source = readFileSync(new URL(`../web/src/pages/notes/${file}.ts`, import.meta.url), "utf8");
  const start = source.indexOf("export function " + name + "(");
  assert.notEqual(start, -1);
  const code = transformSync(file, source.slice(start + "export ".length), { lang: "ts" }).code;
  const bindings = { ...Object.fromEntries(Object.entries(React).filter(([key]) => key.startsWith("use"))), ...deps };
  return Function(...Object.keys(bindings), code + "\nreturn " + name)(...Object.values(bindings));
}

function workspace(t: TestContext) {
  const { window } = new JSDOM("<main></main>", { url: "https://example.test/notes" });
  const previous = new Map(["window", "document", "IS_REACT_ACT_ENVIRONMENT"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(window.document.querySelector("main")!);
  t.after(() => {
    act(() => root.unmount());
    window.close();
    for (const [key, value] of previous) {
      if (value) Object.defineProperty(globalThis, key, value);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  const unload = () => !window.dispatchEvent(new window.Event("beforeunload", { cancelable: true }));
  return { root, window, unload };
}

test("a failed draft survives pane unmount and cache eviction, then releases unload and reload guards on HTTP 200", async (t) => {
  const { root, unload, window } = workspace(t);
  const cache = createNoteCache(() => {});
  const original = { ...page("draft"), kind: "page", updated: "v1" };
  const primed = new Map([[original.id, original]]);
  let status = 503;
  let held = false;
  let reads = 0;
  const persisted: unknown[] = [];
  const writes = createNoteWriteCoordinator({
    holdReload: () => {
      held = true;
      return () => { held = false; };
    },
    save: async (id: string, patch: { doc: () => unknown; title: string; base: string }) => {
      const response = new Response(null, { status });
      if (!response.ok) throw Object.assign(new Error("offline"), { status: response.status });
      const saved = { ...original, ...patch, id, doc: patch.doc(), updated: "v2" };
      persisted.push(saved);
      return saved;
    },
  });
  const useSaver = hook("use-note-saver", "useSaver", {});
  const no = () => false;
  const usePaneDocument = hook("use-pane-document", "usePaneDocument", {
    useSaver, isStartTab: no, isWebTab: no, isChatTab: no, isScreenTab: no, isLocal: () => true,
    conflictHooks: () => ({ base: (id: string) => writes.snapshot(id)?.updated }),
  });
  const ctx = { ...cache, primed, writes, bumps: {}, patchRow: () => {}, lookup: () => undefined };
  let edit: (id: string, patch: unknown) => void;
  function Pane() {
    const { loaded, queueSave, saver } = usePaneDocument(ctx, "p", original.id, true);
    edit = queueSave;
    return React.createElement("article", null, loaded.title, "/", loaded.doc.text, "/", saver.state);
  }
  await act(async () => root.render(React.createElement(Pane)));
  await act(async () => {
    edit("draft", { title: "Revised", doc: () => assert.fail("superseded") });
    edit("draft", { doc: () => { reads++; return { type: "doc", text: "newest" }; } });
    assert.equal(reads, 0);
    assert.equal((await writes.flushTarget("draft")).status, "failed");
  });
  assert.equal(persisted.length, 0);
  await act(async () => root.render(null));
  cache.evictNote("draft");
  assert.equal(writes.state("draft"), "error");
  assert.ok(held);
  assert.ok(unload());
  await writes.writing("draft");
  await act(async () => root.render(React.createElement(Pane)));
  assert.equal(window.document.querySelector("article")?.textContent, "Revised/newest/error");
  assert.equal(writes.snapshot("draft").updated, "v1");
  status = 200;
  await act(async () => {
    window.dispatchEvent(new window.Event("online"));
    await writes.writing("draft");
  });
  assert.deepEqual(persisted, [{ ...original, title: "Revised", doc: { type: "doc", text: "newest" }, updated: "v2", base: "v1" }]);
  assert.equal(writes.has("draft"), false);
  assert.equal(writes.recover("draft"), undefined);
  assert.equal(held, false);
  assert.equal(unload(), false);
  assert.equal(cache.getCachedNote("draft").updated, "v2");
});

test("note actions refuse a failed target and its descendants without blocking healthy notes", async (t) => {
  const { root } = workspace(t);
  const calls: string[] = [];
  let offline = true;
  const writes = createNoteWriteCoordinator({
    save: async (id: string) => {
      if (offline && id !== "ok") throw Object.assign(new Error("offline"), { status: 503 });
      return page(id);
    },
  });
  const client = { getHooks: () => undefined, changed: () => {}, onSaved: () => {} };
  const list = ["bad", "ok", "parent", "fs:root/sub/file"].map((id) => ({ id, title: id, parentId: id === "bad" ? "parent" : null }));
  const notebook = {
    list, listRef: { current: list }, lookup: (id: string) => list.find((n) => n.id === id),
    reload: async () => {}, patchRow: () => {},
  };
  const useNoteActions = hook("use-note-actions", "useNoteActions", {
    useI18n: () => ({ t: (key: string) => key }),
    isFsId: (id: string) => id?.startsWith("fs:"),
    api: {
      updateNote: async (id: string, change: { kind?: string }) => {
        calls.push(change.kind ? "convert " + id : "rename " + id);
        return page(id);
      },
      moveNote: async (id: string) => { calls.push("move " + id); },
      deleteNote: async (id: string) => { calls.push("delete " + id); return { ids: [id] }; },
    },
    toast: { error: assert.fail },
  });
  let actions: ReturnType<typeof useNoteActions>;
  function Actions() {
    actions = useNoteActions({ writes }, notebook, {}, { patchCache: () => {}, bumpNote: () => {} });
    return null;
  }
  await act(async () => root.render(React.createElement(Actions)));
  for (const row of list.filter((n) => n.id !== "parent")) {
    writes.attach(row.id, client);
    writes.queue(row.id, { title: "Draft" }, client, page(row.id));
  }
  const results = await writes.flushAll();
  assert.equal(results.get("bad").status, "failed");
  assert.equal(results.get("ok").status, "saved");
  assert.equal(results.get("fs:root/sub/file").status, "failed");
  await act(async () => {
    await actions.rename.done("bad", "Rename");
    await actions.setKind(list[0], "folder");
    await actions.deleteNow([list[2]]);
    await assert.rejects(actions.place([{ id: "bad", parentId: null }]));
    await assert.rejects(actions.place([{ id: "fs:root/sub", parentId: "fs:root" }]));
    assert.deepEqual(calls, []);
    await actions.rename.done("ok", "Allowed");
    await actions.setKind(list[1], "folder");
    await actions.place([{ id: "ok", parentId: null }]);
  });
  assert.deepEqual(calls, ["rename ok", "convert ok", "move ok"]);
  assert.equal(writes.has("bad"), true);
  offline = false;
  await writes.flushAll();
});

test("reopening during the closing write serializes the newest edit and routes the acknowledgement to the new pane", async (t) => {
  const { unload } = workspace(t);
  const gate = Promise.withResolvers<void>();
  const calls: unknown[] = [];
  const writes = createNoteWriteCoordinator({
    save: async (id: string, patch: unknown) => {
      calls.push(patch);
      if (calls.length === 1) await gate.promise;
      return page(id);
    },
  });
  const saved: string[] = [];
  const client = (name: string) => ({ getHooks: () => undefined, changed: () => {}, onSaved: () => saved.push(name) });
  const first = client("old");
  const next = client("new");
  const detach = writes.attach("a", first);
  writes.queue("a", { content: "old", title: "kept" }, first, page("a"));
  detach();
  const close = writes.attach("a", next);
  assert.equal(writes.recover("a").content, "old");
  writes.queue("a", { content: "new" }, next, page("a"));
  const save = writes.flushTarget("a");
  assert.equal(calls.length, 1);
  gate.reject(Object.assign(new Error("offline"), { status: 503 }));
  assert.deepEqual(await save, { ok: true, status: "saved" });
  assert.deepEqual(calls, [{ title: "kept", content: "old" }, { title: "kept", content: "new" }]);
  assert.deepEqual(saved, ["new"]);
  close();
  assert.equal(unload(), false);
});
