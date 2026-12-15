import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import * as React from "react";
import { act, createElement } from "react";
import { rolldown } from "rolldown";
import * as model from "../src/core/database.ts";
import * as query from "../src/core/database-query.ts";
import type { DatabaseDoc } from "../src/core/database.ts";
import { Etude } from "../src/core/engine.ts";
import { fsId, isFsId, type LocalInfo } from "../src/core/folders.ts";
import type { Note } from "../src/core/notes.ts";
import { draftRecoveryActions, missingEditorTarget } from "../web/src/lib/local-save.ts";
import { createApp } from "../src/server/app.ts";

const { addProperty, addRow, addRows, emptyDatabase } = model;
const { window } = new JSDOM("<main/>", { url: "https://example.test/", pretendToBeVisual: true });
Object.assign(globalThis, {
  window, document: window.document, CustomEvent: window.CustomEvent, localStorage: window.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");
test.after(() => window.close());

// Mount the shared writer and the real editor, including its context, table and cell formatters.
const editor = fileURLToPath(new URL("../web/src/editor/", import.meta.url));
const bundle = await rolldown({
  input: "fixture",
  makeAbsoluteExternalsRelative: false,
  plugins: [{
    name: "editor",
    resolveId(id) { if (id === "fixture") return "\0fixture"; },
    load(id) {
      if (id === "\0fixture") return ["database-events", "database/index", "database/shared"]
        .map(path => `export * from "${editor.replaceAll("\\", "/")}${path}";`).join("\n");
    },
  }],
  external: id => id.startsWith("@/") || id.startsWith("react") || id.endsWith("database-query.ts") ||
    ["sonner", "lucide-react", "./database.css", "./row-peek", "./property", "./cards", "./dates",
      "./setup", "./view-settings", "./touch-drag", "../note-icon"].includes(id),
});
const { output } = await bundle.generate({ format: "cjs", codeSplitting: false });
await bundle.close();
const require = createRequire(import.meta.url);
type Draft = {
  note: Note;
  error?: string;
  change(patch: Partial<Note> & { local?: LocalInfo }): void;
  flush(): Promise<boolean>;
  reload(): Promise<void>;
};
type Editor = {
  useDatabaseDraft(note: Note): Draft;
  DatabaseEditor: React.ComponentType<{ source: Note; links: object }>;
  useDb(): { related: Record<string, DatabaseDoc>; db: DatabaseDoc };
  DATABASE_CHANGED: string;
};

async function setup(t: TestContext) {
  const e = await Etude.open(":memory:");
  const app = createApp(e);
  const root = createRoot(window.document.querySelector("main")!);
  t.after(async () => {
    await act(() => root.unmount());
    e.close();
  });
  const requests: { patch: Partial<Note> & { base: string }; status: number }[] = [];
  const guards = new Set<() => boolean>();
  const api = {
    async createNote(input: object) {
      const response = await app.request("/api/notes", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
      });
      assert.ok(response.ok);
      return response.json() as Promise<Note>;
    },
    async updateNote(id: string, patch: Partial<Note> & { base: string }) {
      const response = await app.request("/api/notes/" + encodeURIComponent(id), {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch),
      });
      requests.push({ patch, status: response.status });
      const body = await response.json();
      if (!response.ok) throw Object.assign(new Error(body.error), { status: response.status });
      return body as Note;
    },
    note: async (id: string) => isFsId(id) ? e.folders.get(id) : e.notes.get(id),
    noteStamp: async (id: string) => isFsId(id) ? e.folders.stamp(id) : e.notes.stamp(id),
    notesTreeStamp: async () => ({ stamp: e.notes.treeStamp() }),
    notes: async () => e.notes.list(),
    databases: async () => [],
  };
  let workspace!: ReturnType<Editor["useDb"]>;
  let poll!: () => Promise<void>;
  const minutes = new Set<() => void>();
  const formats: unknown[] = [];
  let notice: React.ReactNode;
  const shell = {
    api, draftRecoveryActions, missingEditorTarget, isFsId, isLocal: () => true, guardLocalSave: (busy: () => boolean) => {
      guards.add(busy);
      return () => guards.delete(busy);
    },
    toast: {
      error(_message: string, options?: { description: React.ReactNode }) {
        if (options) notice = options.description;
        return 1;
      },
      dismiss() { notice = null; },
      success() {},
    },
    navigate() {},
    useReadOnly: () => false, useLocation: () => ({ params: new URLSearchParams() }),
    useI18n: () => ({ t: String }), t: String, useTouchDrag: () => null,
    Tools() { workspace = hooks.useDb(); return null; },
    starterDocument: () => emptyDatabase(), boardTypes: [],
  };
  const controls = Object.fromEntries([
    "Popover", "PopoverTrigger", "PopoverContent", "AddProperty", "Properties", "Starter", "NewRows",
    "File", "Plus", "GripVertical", "Ellipsis", "X", "Pencil", "Copy", "Archive", "Trash2", "Check",
    "ChevronDown", "ChevronRight", "ChevronsLeft", "Table2", "List", "Columns3", "GalleryHorizontal", "GanttChart", "CalendarDays", "Search", "Settings", "Maximize2",
  ].map(name => [name, () => null]));
  const hooks = {} as Editor;
  Function("exports", "require", "setInterval", "clearInterval", output[0].code)(
    hooks, (id: string) => {
      if (id.startsWith("react")) return require(id);
      if (id.endsWith("database-query.ts")) return {
        ...query, formatValue(p: model.DatabaseProperty, v: unknown) {
          if (p.type === "title") formats.push(v);
          return query.formatValue(p, v);
        },
      };
      if (id === "lucide-react" || id.startsWith("@/components/ui/") || ["./property", "./row-peek", "./view-settings", "./setup"].includes(id))
        return { ...shell, ...controls };
      return shell;
    },
    (fn: typeof poll, ms: number) => {
      if (ms === 4000) poll = fn;
      if (ms === 60000) minutes.add(fn);
      return fn;
    }, (fn: () => void) => minutes.delete(fn),
  );
  let draft!: Draft;
  function Writer({ note }: { note: Note }) {
    draft = hooks.useDatabaseDraft(note);
    return null;
  }
  const mount = (note: Note, table = false) => act(async () => {
    root.render(createElement(React.Fragment, null, createElement(Writer, { note }),
      table && createElement(hooks.DatabaseEditor, { source: note, links: {} })));
  });
  const change = (note: Note) => act(() => {
    window.dispatchEvent(new window.CustomEvent(hooks.DATABASE_CHANGED, { detail: { note } }));
  });
  const detach = () => act(async () => { root.render(null); });
  const showNotice = () => act(() => root.render(notice));
  return { e, api, requests, mount, change, formats, guards, minutes, detach, showNotice,
    poll: () => poll(), draft: () => draft, workspace: () => workspace };
}

function click(key: string) {
  const button = [...window.document.querySelectorAll("button")].find(b => b.textContent?.includes(key));
  assert.ok(button, key);
  assert.ok(!button.disabled);
  button.click();
}

test("confirmed database Reload cannot replace a row added while its GET is pending", async t => {
  const { e, api, mount, draft, guards } = await setup(t);
  const note = e.notes.create({ kind: "database" });
  await mount(note, true);
  const latest = e.notes.update(note.id, { database: addRow(note.database!, { id: "external" }) });
  await act(async () => {
    draft().change({ database: addRow(note.database!, { id: "mine" }) });
    assert.equal(await draft().flush(), false);
  });
  const response = Promise.withResolvers<Note>();
  t.mock.method(window, "confirm", () => true);
  const get = t.mock.method(api, "note", () => response.promise);
  await act(() => click("notes.database.reload"));
  assert.equal(get.mock.callCount(), 1);
  await act(() => draft().change({ database: addRow(draft().note.database!, { id: "after-confirm" }) }));
  await act(async () => response.resolve(latest));
  assert.deepEqual(draft().note.database!.rows.map(r => r.id), ["mine", "after-confirm"]);
  assert.ok([...guards].some(busy => busy()));
  await act(async () => { assert.equal(await draft().flush(), false); });
});

test("a deleted database offers recovery even after the last editor detaches", async t => {
  const { e, mount, draft, guards, detach, showNotice } = await setup(t);
  const note = e.notes.create({ kind: "database" });
  await mount(note);
  e.notes.delete(note.id);
  await act(async () => {
    draft().change({ database: addRow(note.database!, { id: "detached" }) });
    assert.equal(await draft().flush(), false);
  });
  await detach();
  assert.ok([...guards].some(busy => busy()));
  await showNotice();
  await act(async () => click("editor.common.save"));
  assert.equal(guards.size, 0);
  assert.equal(e.notes.get(e.notes.list()[0].id).database!.rows[0].id, "detached");
  await showNotice();
  assert.equal(window.document.querySelector("button"), null);
});

test("a retry at the same database revision invalidates the earlier Reload", async t => {
  const { e, api, mount, draft, guards } = await setup(t);
  const note = e.notes.create({ kind: "database" });
  await mount(note);
  const latest = e.notes.update(note.id, { database: addRow(note.database!, { id: "external" }) });
  await act(async () => {
    draft().change({ database: addRow(note.database!, { id: "mine" }) });
    assert.equal(await draft().flush(), false);
  });
  const response = Promise.withResolvers<Note>();
  const get = t.mock.method(api, "note", () => response.promise);
  const reload = draft().reload();
  get.mock.restore();
  await act(async () => { assert.equal(await draft().flush(), false); });
  await act(async () => { response.resolve(latest); await reload; });
  assert.ok(draft().error);
  assert.equal(draft().note.database!.rows[0].id, "mine");
  assert.ok([...guards].some(busy => busy()));
});

for (const archived of [true, false]) {
  for (const save of [true, false]) {
    test(`${archived ? "archived" : "deleted"} database retains rows until ${save ? "saved as new" : "confirmed discard"}`, async t => {
      const { e, api, mount, draft, guards, requests } = await setup(t);
      const note = e.notes.create({ kind: "database" });
      await mount(note, true);
      if (archived) e.notes.setArchived(note.id, true);
      else e.notes.delete(note.id);
      await act(async () => {
        draft().change({ database: addRow(note.database!, { id: "retained" }) });
        assert.equal(await draft().flush(), false);
      });
      assert.equal(requests[0].status, archived ? 409 : 404);
      let copied = "";
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (s: string) => { copied = s; } } });
      t.after(() => { Reflect.deleteProperty(navigator, "clipboard"); });
      await act(async () => click("notes.editor.portal.copyDraft"));
      assert.match(copied, /retained/);
      let confirm = false;
      t.mock.method(window, "confirm", () => confirm);
      await act(() => click("notes.editor.portal.discardDraft"));
      const fail = t.mock.method(api, "createNote", async () => { throw Object.assign(new Error("offline"), { status: 503 }); });
      await act(async () => click("editor.common.save"));
      fail.mock.restore();
      assert.ok([...guards].some(busy => busy()));
      assert.equal(draft().note.database!.rows[0].id, "retained");
      if (save) {
        await act(async () => click("editor.common.save"));
        const saved = e.notes.list()[0];
        assert.notEqual(saved.id, note.id);
        assert.equal(e.notes.get(saved.id).database!.rows[0].id, "retained");
      } else {
        confirm = true;
        await act(() => click("notes.editor.portal.discardDraft"));
        assert.equal(e.notes.list().length, 0);
      }
      assert.equal(guards.size, 0);
      assert.ok(!draft().error);
    });
  }
}

for (const metadata of [{ title: "Renamed" }, { icon: "📚" }, { look: { cover: { kind: "preset", id: "sky" } } }] as const) {
  test(`a delayed ${Object.keys(metadata)[0]} acknowledgement preserves the queued row's base across conflict and retry`, async t => {
    const { e, mount, draft, requests } = await setup(t);
    const initial = e.notes.create({ kind: "database" });
    await mount(initial);
    e.notes.update(initial.id, { database: addRow(initial.database!, { id: "theirs" }) });
    await act(async () => {
      draft().change(metadata);
      const saving = draft().flush();
      draft().change({ database: addRow(initial.database!, { id: "new" }) });
      assert.equal(await saving, false);
    });
    assert.deepEqual(requests.map(r => r.status), [200, 409]);
    assert.deepEqual(requests[0].patch, { base: initial.updated, ...metadata });
    assert.equal(requests[1].patch.base, initial.updated);
    assert.ok(draft().error);
    assert.equal(draft().note.database!.rows[0].id, "new");
    await act(async () => { assert.equal(await draft().flush(), false); });
    assert.equal(requests[2].status, 409);
    assert.equal(e.notes.get(initial.id).database!.rows[0].id, "theirs");
    await act(() => draft().reload());
    assert.equal(draft().note.database!.rows[0].id, "theirs");
    assert.ok(!draft().error);
  });
}

test("local file page title also preserves the original database revision", async t => {
  const { e, mount, draft, requests } = await setup(t);
  const vault = mkdtempSync(join(tmpdir(), "etude-db-local-"));
  t.after(() => rmSync(vault, { recursive: true, force: true, maxRetries: 5 }));
  const folder = e.folders.open(vault);
  const initial = e.folders.create(fsId(folder.id), { kind: "database", title: "File" });
  await mount(initial);
  e.folders.writePage(initial.id, { database: addRow(initial.database!, { id: "theirs" }) });
  await act(async () => {
    draft().change({ local: { ...initial.local, pageTitle: "Renamed" } });
    const saving = draft().flush();
    draft().change({ database: addRow(initial.database!, { id: "new" }) });
    assert.equal(await saving, false);
  });
  assert.deepEqual(requests.map(r => r.status), [200, 409]);
  assert.deepEqual(requests[0].patch, { base: initial.updated, pageTitle: "Renamed" });
  assert.equal(requests[1].patch.base, initial.updated);
  assert.equal(e.folders.get(initial.id).database!.rows[0].id, "theirs");
});

test("unchanged body advances the base for a queued edit, and queued metadata never resends an old body", async t => {
  const { e, mount, draft, requests } = await setup(t);
  const initial = e.notes.create({ kind: "database" });
  await mount(initial);
  await act(async () => {
    draft().change({ title: "First" });
    const saving = draft().flush();
    draft().change({ database: addRow(initial.database!, { id: "new" }) });
    assert.ok(await saving);
  });
  assert.deepEqual(requests.map(r => r.status), [200, 200]);
  assert.notEqual(requests[1].patch.base, initial.updated);
  e.notes.update(initial.id, { database: addRow(draft().note.database!, { id: "theirs" }) });
  await act(async () => {
    draft().change({ title: "Second" });
    const saving = draft().flush();
    draft().change({ icon: "📚" });
    assert.ok(await saving);
  });
  assert.deepEqual(requests.slice(2).map(r => r.patch.database), [undefined, undefined]);
  assert.deepEqual(draft().note.database!.rows.map(r => r.id), ["new", "theirs"]);
  assert.equal(draft().note.updated, e.notes.get(initial.id).updated);
});

const linked = (id: string) => addProperty(emptyDatabase(), { type: "relation", id: "link", name: "Link", databaseId: id });

test("pruning a transitive edge evicts its subtree and rejects late reads and events before a fresh restore", async t => {
  const { e, mount, workspace, change, api, poll } = await setup(t);
  const b = e.notes.create({ kind: "database", title: "B" });
  const a = e.notes.create({ kind: "database", title: "A", database: linked(b.id) });
  const owner = e.notes.create({ kind: "database", title: "Owner", database: linked(a.id) });
  await mount(owner, true);
  const read = () => workspace().related[b.id];
  assert.deepEqual(read(), b.database);
  const started = Promise.withResolvers<void>();
  const stale = Promise.withResolvers<Note>();
  const get = api.note;
  api.note = id => {
    if (id !== b.id) return get(id);
    started.resolve();
    return stale.promise;
  };
  e.notes.update(b.id, { title: "Changed" });
  const pending = poll();
  await started.promise;
  const removed = e.notes.update(a.id, { database: emptyDatabase() });
  await change(removed);
  assert.equal(read(), undefined);
  await change(b);
  assert.equal(read(), undefined);
  e.notes.setArchived(b.id, true);
  api.note = get;
  await act(async () => { stale.resolve(b); await pending; await poll(); });
  await change(e.notes.update(a.id, { database: a.database }));
  assert.equal(read(), undefined);
  await act(poll);
  assert.equal(read(), undefined);
  e.notes.setArchived(b.id, false);
  await act(poll);
  assert.deepEqual(read(), b.database);
  e.notes.update(a.id, { database: emptyDatabase() });
  await act(poll);
  assert.equal(read(), undefined);
  await change(b);
  assert.equal(read(), undefined);
});

test("an alternate path keeps a cycle reachable until its last incoming edge disappears", async t => {
  const { e, mount, change, workspace } = await setup(t);
  const b = e.notes.create({ kind: "database" });
  const c = e.notes.create({ kind: "database", database: linked(b.id) });
  e.notes.update(b.id, { database: linked(c.id) });
  const a = e.notes.create({ kind: "database", database: linked(b.id) });
  const other = e.notes.create({ kind: "database", database: linked(c.id) });
  const database = addProperty(linked(a.id), { id: "second", name: "Second", type: "relation", databaseId: other.id });
  const owner = e.notes.create({ kind: "database", database });
  await mount(owner, true);
  await change(e.notes.update(a.id, { database: emptyDatabase() }));
  assert.ok(workspace().related[b.id]);
  assert.ok(workspace().related[c.id]);
  await change(e.notes.update(other.id, { database: emptyDatabase() }));
  assert.deepEqual(new Set(Object.keys(workspace().related)), new Set([owner.id, a.id, other.id]));
});

function many() {
  const db = emptyDatabase();
  db.properties = db.properties.slice(0, 1);
  db.views = [{ id: "table", name: "Table", layout: "table" }];
  return addRows(db, Array.from({ length: 5000 }, (_, i) => ({ id: "r" + i, props: { title: "Row " + i } })));
}

test("a hidden 5,000-row database pauses its clock and recomputes once on return", async t => {
  const { e, mount, formats, minutes } = await setup(t);
  await mount(e.notes.create({ kind: "database", database: many() }), true);
  const visible = async (hidden: boolean) => {
    Object.defineProperty(window.document, "hidden", { value: hidden, configurable: true });
    await act(async () => { window.document.dispatchEvent(new window.Event("visibilitychange")); });
  };
  t.after(() => { Reflect.deleteProperty(window.document, "hidden"); });
  assert.equal(minutes.size, 1);
  formats.length = 0;
  await visible(true);
  await act(() => minutes.forEach(fn => fn()));
  assert.equal(formats.length, 0);
  assert.equal(minutes.size, 0);
  await visible(false);
  assert.equal(minutes.size, 1);
  assert.equal(new Set(formats).size, 5000);
  const count = formats.length;
  formats.length = 0;
  await act(() => minutes.forEach(fn => fn()));
  assert.equal(formats.length, count);
});

test("mounted 5,000-row table formats only the toggled row on selection and deselection", async t => {
  const { e, mount, formats } = await setup(t);
  await mount(e.notes.create({ kind: "database", database: many() }), true);
  assert.equal(new Set(formats).size, 5000);
  const box = window.document.querySelector<HTMLInputElement>('[data-row="r2500"] input')!;
  for (const checked of [true, false]) {
    formats.length = 0;
    await act(() => box.click());
    assert.equal(box.checked, checked);
    assert.equal(box.closest("[data-row]")!.getAttribute("data-selected"), String(checked));
    assert.deepEqual(formats, ["Row 2500"]);
  }
});

test("bulk operations visit every input row once and retain the exact per-row clock and immutable snapshots", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2030, 0, 1) });
  const db = many();
  const ids = db.rows.map(r => r.id);
  const before = structuredClone(db);
  const selected = new Set(ids);
  function once(transform: (input: DatabaseDoc) => DatabaseDoc) {
    let reads = 0;
    const rows = db.rows.slice();
    db.rows.forEach((row, index) => {
      Object.defineProperty(rows, index, { get() { reads++; return row; } });
    });
    const result = transform({ ...db, rows });
    assert.equal(reads, 5000);
    assert.equal(result.nextUniqueId, db.nextUniqueId);
    assert.deepEqual(db, before);
    return result;
  }
  const edited = once(input => model.updateRows(input, ids, { props: { title: "Edited" } }));
  const archived = once(input => model.archiveRows(input, selected));
  assert.equal(once(input => model.deleteRows(input, selected)).rows.length, 0);
  assert.equal(selected.size, 5000);
  for (const [i, row] of db.rows.entries()) {
    const updated = new Date(Date.parse(row.updated) + 1).toISOString();
    assert.deepEqual(edited.rows[i], { ...row, props: { title: "Edited" }, updated });
    assert.deepEqual(archived.rows[i], { ...row, archived: true, updated });
  }
});

test("bulk validation is atomic and deletion only unlinks self relations in rows and templates", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2030, 0, 1) });
  const links = ["a", "b", "c"];
  const props = { link: links, remote: links };
  const schema = addProperty(linked("self"), { id: "remote", type: "relation", databaseId: "other", name: "Remote" });
  const db = model.addTemplate(addRows(schema, [{ id: "a" }, { id: "b" }, { id: "c", props }, { id: "d" }]),
    { id: "template", name: "Template", props });
  const before = structuredClone(db);
  t.mock.timers.tick(100);
  const removed = model.deleteRows(db, ["a", "b", "a"]);
  assert.deepEqual(removed, model.removeRow(model.removeRow(db, "b"), "a"));
  for (const page of [removed.rows[0], removed.templates[0]]) {
    assert.deepEqual(page.props.link, ["c"]);
    assert.deepEqual(page.props.remote, links);
  }
  assert.equal(removed.rows[0].updated, new Date().toISOString());
  assert.equal(removed.rows[1], db.rows[3]);
  const patch = { props: { status: "doing" }, icon: "📚" };
  assert.deepEqual(model.updateRows(db, ["a", "c"], patch), model.editRow(model.editRow(db, "a", patch), "c", patch));
  for (const action of [model.archiveRows, model.deleteRows, (d: DatabaseDoc, ids: string[]) => model.updateRows(d, ids, patch)]) {
    assert.equal(action(db, []), db);
    assert.throws(() => action(db, ["a", "absent"]), /no row/);
    assert.throws(() => action({ ...db, locked: true }, ["a"]), /unlock/);
  }
  assert.throws(() => model.updateRows(db, ["a", "c"], { props: { missing: true } }), /unknown property/);
  assert.deepEqual(db, before);
});

test("grouped selection keeps keyboard focus and bulk archive takes one undo across groups", async t => {
  const { e, mount, workspace, draft } = await setup(t);
  const db = addRows(emptyDatabase(), [{ id: "a" }, { id: "b", props: { status: "doing" } }]);
  db.views[0].group = { propertyId: "status" };
  const initial = e.notes.create({ kind: "database", database: db });
  await mount(initial, true);
  const find = (selector: string) => {
    const el = window.document.querySelector<HTMLElement>(selector);
    assert.ok(el, selector);
    return el;
  };
  const cell = find(".db-data .db-sticky");
  const key = (target: HTMLElement, key: string, ctrlKey = false) =>
    act(() => { target.dispatchEvent(new window.KeyboardEvent("keydown", { key, ctrlKey, bubbles: true })); });
  cell.focus();
  await key(cell, "ArrowDown");
  const second = find('[data-row="b"] .db-sticky');
  assert.equal(window.document.activeElement, second);
  await act(() => find(".db-head input").click());
  assert.equal(window.document.activeElement, second);
  await act(() => find('.db-bulk [title="notes.database.archive"]').click());
  assert.ok(workspace().db.rows.every(r => r.archived));
  await act(async () => { assert.ok(await draft().flush()); });
  assert.ok(e.notes.get(initial.id).database!.rows.every(r => r.archived));
  await key(find(".db-root"), "z", true);
  assert.deepEqual(workspace().db.rows, initial.database!.rows);
  await act(async () => { assert.ok(await draft().flush()); });
  assert.ok(e.notes.get(initial.id).database!.rows.every(r => !r.archived));
});
