import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { Text } from "@codemirror/state";
import { JSDOM } from "jsdom";
import * as React from "react";
import { act, createElement } from "react";
import { rolldown } from "rolldown";
import { transformSync } from "rolldown/experimental";
import { parseAst } from "rolldown/parseAst";
import * as model from "../src/core/database.ts";
import * as query from "../src/core/database-query.ts";
import type { DatabaseDoc } from "../src/core/database.ts";
import { Etude } from "../src/core/engine.ts";
import type { Note } from "../src/core/notes.ts";
import { createApp } from "../src/server/app.ts";
import { mergeDatabase, sameValue } from "../web/src/editor/database/merge.ts";
import { timelineLabels } from "../web/src/editor/database/timeline-labels.ts";
import { followPointer } from "../web/src/editor/database/pointer-drag.ts";
import { copyScene, createEditorWriters, draftRecoveryActions, missingEditorTarget, pendingPictures } from "../web/src/lib/local-save.ts";
import { deferScene, NoteSaver, onSceneSaved, sceneSaved } from "../web/src/lib/note-saver.ts";
import { createReloadQueue } from "../web/src/pages/notes/reload-queue.ts";

const { addProperty, addRow, addRows, emptyDatabase } = model;
const { window } = new JSDOM("<main></main>", { url: "https://example.test/", pretendToBeVisual: true });
let frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
Object.assign(globalThis, {
  window, document: window.document, CustomEvent: window.CustomEvent, localStorage: window.localStorage, IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (fn: FrameRequestCallback) => (frames.set(++frameId, fn), frameId),
  cancelAnimationFrame: (id: number) => frames.delete(id),
});
const runFrames = () => {
  const due = [...frames.values()];
  frames = new Map();
  for (const fn of due) fn(0);
  return due.length;
};
const { createRoot } = await import("react-dom/client");
test.after(() => window.close());

const web = fileURLToPath(new URL("../web/src/", import.meta.url));
const read = (file: string) => readFileSync(join(web, file), "utf8");
const settle = () => new Promise<void>((done) => setImmediate(done));
const hooks = Object.fromEntries(Object.entries(React).filter(([k]) => k.startsWith("use")));

/** Runs one part of a source file with its imports replaced. */
function part(file: string, from: string, to: string | null, name: string, deps: Record<string, unknown> = {}): any {
  const source = read(file);
  const start = source.indexOf(from);
  const end = to === null ? source.length : source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `${file}: ${from}`);
  const js = transformSync(file, source.slice(start, end).replace(/^export /gm, ""), { lang: "tsx", jsx: { runtime: "classic" } }).code;
  const all: Record<string, unknown> = { React, ...hooks, ...deps };
  return Function(...Object.keys(all), js + "\nreturn " + name)(...Object.values(all));
}

function mountRoot(t: TestContext) {
  const box = window.document.body.appendChild(window.document.createElement("div"));
  const root = createRoot(box);
  t.after(async () => {
    await act(() => root.unmount());
    box.remove();
  });
  return { box, root };
}

function hook<T>(t: TestContext, use: () => T) {
  const { root } = mountRoot(t);
  const out = {} as { current: T };
  const Probe = () => {
    out.current = use();
    return null;
  };
  return { out, render: () => act(async () => root.render(createElement(Probe))) };
}

class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
const offline = () => new TypeError("Failed to fetch");
const wake = (type: "focus" | "online") => act(async () => { window.dispatchEvent(new window.Event(type)); });

// ---------------------------------------------------------------- the database editor

const bundle = await rolldown({
  input: "fixture",
  makeAbsoluteExternalsRelative: false,
  plugins: [{
    name: "editor",
    resolveId(id) { if (id === "fixture") return "\0fixture"; },
    load(id) {
      if (id === "\0fixture") return ["database-events", "database/index", "database/shared"]
        .map((path) => `export * from "${web.replaceAll("\\", "/")}editor/${path}";`).join("\n");
    },
  }],
  external: (id) => id.startsWith("@/") || id.startsWith("react") || id.endsWith("database-query.ts") ||
    ["sonner", "lucide-react", "./database.css", "./row-peek", "./property", "./cards", "./dates",
      "./setup", "./view-settings", "./touch-drag", "../note-icon"].includes(id),
});
const { output } = await bundle.generate({ format: "cjs", codeSplitting: false });
await bundle.close();
const require = createRequire(import.meta.url);

type Draft = {
  note: Note;
  saving?: boolean;
  change(patch: Partial<Note>, options?: { immediate?: boolean }): void;
  flush(): Promise<boolean>;
  serverWrite<T>(run: () => Promise<T>, noteOf: (reply: T) => Note): Promise<T>;
};

async function setup(t: TestContext) {
  const e = await Etude.open(":memory:");
  const app = createApp(e);
  const { root } = mountRoot(t);
  t.after(() => e.close());
  const requests: { status: number }[] = [];
  const api = {
    async updateNote(id: string, patch: object) {
      const response = await app.request("/api/notes/" + encodeURIComponent(id), {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch),
      });
      requests.push({ status: response.status });
      const body = await response.json();
      if (!response.ok) throw new ApiError(body.error, response.status);
      return body as Note;
    },
    note: async (id: string) => e.notes.get(id) as Note,
    noteStamp: async (id: string) => e.notes.stamp(id),
    notesTreeStamp: async () => ({ stamp: e.notes.treeStamp() }),
    notes: async () => e.notes.list(),
    databases: async () => [],
  };
  let workspace: any;
  let poll!: () => Promise<void>;
  const formats: unknown[] = [];
  const shell: Record<string, unknown> = {
    api, ApiError, draftRecoveryActions, missingEditorTarget, isFsId: () => false, isLocal: () => true,
    guardLocalSave: () => () => {}, toast: { error: () => 1, dismiss() {}, success() {} }, navigate() {},
    useReadOnly: () => false, useLocation: () => ({ params: new URLSearchParams() }),
    useI18n: () => ({ t: String, lang: "en" }), t: String, currentLocale: () => "en", intlLocale: () => "en-US", useTouchDrag: () => null,
    Tools() { workspace = editor.useDb(); return null; },
    starterDocument: () => emptyDatabase(), boardTypes: [],
  };
  // Every other control draws nothing.
  const quiet = new Proxy(shell, {
    get: (all, name) => (name in all ? all[name as string] : name === "__esModule" ? true : () => null),
    has: () => true,
  });
  const editor: any = {};
  Function("exports", "require", "setInterval", "clearInterval", output[0].code)(editor, (id: string) => {
    if (id.startsWith("react")) return require(id);
    if (id.endsWith("database-query.ts")) return {
      ...query, formatValue(p: model.DatabaseProperty, v: unknown) {
        if (p.type === "title") formats.push(v);
        return query.formatValue(p, v);
      },
    };
    return quiet;
  }, (fn: typeof poll, ms: number) => {
    if (ms === 4000) poll = fn;
    return fn;
  }, () => {});
  const drafts = new Map<string, Draft>();
  const Writer = ({ note }: { note: Note }) => {
    drafts.set(note.id, editor.useDatabaseDraft(note));
    return null;
  };
  const mount = (notes: Note[], table = false) => act(async () => {
    root.render(createElement(React.Fragment, null,
      ...notes.map((note) => createElement(Writer, { key: note.id, note })),
      table && createElement(editor.DatabaseEditor, { source: notes[0], links: {} })));
  });
  return { e, api, requests, formats, mount, poll: () => poll(), draft: (id: string) => drafts.get(id)!, workspace: () => workspace };
}

const rowIds = (note: { database?: DatabaseDoc | null }) => note.database!.rows.map((r) => r.id);

test("D1: an edit typed while a server write runs is kept, saved and merged with it", async (t) => {
  const { e, mount, draft, requests } = await setup(t);
  const note = e.notes.create({ kind: "database", database: addRow(emptyDatabase(), { id: "a" }) }) as Note;
  await mount([note]);
  const reply = Promise.withResolvers<Note>();
  const writing = draft(note.id).serverWrite(() => reply.promise, (n) => n);
  await act(async () => draft(note.id).change({ database: addRow(draft(note.id).note.database!, { id: "mine" }) }));
  await act(async () => {
    reply.resolve(e.notes.update(note.id, { database: addRow(note.database!, { id: "by-server" }) }) as Note);
    await writing;
    await draft(note.id).flush();
  });
  assert.deepEqual(rowIds(e.notes.get(note.id) as Note).sort(), ["a", "by-server", "mine"]);
  assert.deepEqual(rowIds(draft(note.id).note).sort(), ["a", "by-server", "mine"]);
  assert.ok(requests.length > 0 && requests.every((r) => r.status === 200), JSON.stringify(requests));
  assert.ok(!draft(note.id).saving);
});

test("D1: merging keeps both sides' cells, honours removals and renumbers local rows", () => {
  let base = addRows(emptyDatabase(), [{ id: "a" }, { id: "b" }, { id: "c" }]);
  base = addProperty(base, { id: "n", name: "N", type: "number" } as model.DatabaseProperty);
  const title = base.properties[0].id;
  const mine = addRow(model.editRow({ ...base, rows: base.rows.filter((r) => r.id !== "c") }, "a", { props: { [title]: "local" } }), { id: "mine" });
  const theirs = addRow(model.editRow(base, "a", { props: { n: 7 } }), { id: "theirs" });
  const merged = mergeDatabase(base, mine, theirs);
  const a = merged.rows.find((r) => r.id === "a")!;
  assert.deepEqual([a.props[title], a.props.n], ["local", 7]);
  assert.deepEqual(merged.rows.map((r) => r.id).sort(), ["a", "b", "mine", "theirs"]);
  const numbers = merged.rows.map((r) => r.uniqueId);
  assert.equal(new Set(numbers).size, numbers.length);
  assert.ok(merged.nextUniqueId > Math.max(...numbers));
});

test("D5: a mirrored refresh can't put an older copy over a newer saved edit", async (t) => {
  const { e, api, mount, draft } = await setup(t);
  const b0 = e.notes.create({ kind: "database", database: addRow(emptyDatabase(), { id: "b1" }) }) as Note;
  let a0 = e.notes.create({ kind: "database", database: addRow(emptyDatabase(), { id: "a1" }) }) as Note;
  const rel = { id: "rel", name: "Rel", type: "relation", databaseId: b0.id, twoWay: true, inverseId: "inv" } as model.DatabaseProperty;
  a0 = e.notes.update(a0.id, { database: addProperty(a0.database!, rel) }) as Note;
  await mount([a0, e.notes.get(b0.id) as Note]);
  const real = api.note;
  const asked = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  api.note = async (id) => {
    const copy = structuredClone(await real(id));
    if (id === b0.id) {
      asked.resolve();
      await gate.promise;
    }
    return copy;
  };
  let saving!: Promise<boolean>;
  await act(async () => {
    draft(a0.id).change({ database: { ...a0.database!, rows: a0.database!.rows.map((r) => ({ ...r, props: { ...r.props, rel: ["b1"] } })) } });
    saving = draft(a0.id).flush();
    await asked.promise;
  });
  const now = await real(b0.id);
  await act(async () => {
    await draft(b0.id).serverWrite(async () => now, (n) => n);
    draft(b0.id).change({ database: addRow(now.database!, { id: "b2" }) });
    await draft(b0.id).flush();
  });
  await act(async () => {
    gate.resolve();
    await saving;
  });
  assert.ok(rowIds(e.notes.get(b0.id) as Note).includes("b2"));
  assert.ok(rowIds(draft(b0.id).note).includes("b2"));
});

test("D6: a related database survives a server error and leaves only when it's gone", async (t) => {
  const { e, api, mount, poll, workspace } = await setup(t);
  const target = e.notes.create({ kind: "database", database: addRow(emptyDatabase(), { id: "x" }) }) as Note;
  const rel = { id: "rel", name: "Rel", type: "relation", databaseId: target.id } as model.DatabaseProperty;
  const owner = e.notes.create({ kind: "database", database: addProperty(emptyDatabase(), rel) }) as Note;
  await mount([owner], true);
  await act(settle);
  assert.ok(workspace().related[target.id]);
  const stamp = api.noteStamp;
  api.noteStamp = async () => { throw new ApiError("busy", 503); };
  await act(() => poll());
  assert.ok(workspace().related[target.id], "kept after a 503");
  api.noteStamp = async () => { throw new ApiError("gone", 404); };
  await act(() => poll());
  assert.equal(workspace().related[target.id], undefined);
  api.noteStamp = stamp;
});

test("(b) one edit or a peek change doesn't format 5,000 rows again", async (t) => {
  const { e, mount, formats, draft, workspace } = await setup(t);
  const db = emptyDatabase();
  db.properties = db.properties.slice(0, 1);
  db.views = [{ id: "table", name: "Table", layout: "table" }];
  const title = db.properties[0].id;
  const note = e.notes.create({ kind: "database", database: addRows(db, Array.from({ length: 5000 }, (_, i) => ({ id: "r" + i, props: { [title]: "Row " + i } }))) }) as Note;
  await mount([note], true);
  assert.ok(formats.length >= 5000, "the fixture draws every row");
  formats.length = 0;
  await act(async () => {
    const d = draft(note.id).note.database!;
    draft(note.id).change({ database: { ...d, rows: d.rows.map((r) => (r.id === "r2500" ? { ...r, props: { [title]: "x" } } : r)) } });
  });
  assert.ok(formats.includes("x"));
  assert.ok(formats.length <= 4, `${formats.length} titles formatted for one edit`);
  await act(async () => void (await draft(note.id).flush()));
  formats.length = 0;
  await act(async () => workspace().setPeekMode("center"));
  assert.ok(formats.length <= 4, `${formats.length} titles formatted for a peek change`);
});

test("D2, D12: a drop keeps the option it already has in a group and skips computed properties", () => {
  const move = part("editor/database/cards.tsx", "function membership(", "export function Board()", "boardMove", {
    strings: (v: unknown) => (Array.isArray(v) ? v : []), isComputed: model.isComputed, verificationStatus: model.verificationStatus, sameValue,
  });
  const p = { id: "s", type: "status", options: [{ id: "doing", group: "in_progress" }, { id: "review", group: "in_progress" }, { id: "done", group: "complete" }] };
  const spec = { propertyId: "s", statusBy: "group" };
  const row = { id: "r", props: { s: "review" } };
  assert.deepEqual(move(row, [{ p, key: "in_progress", old: "in_progress", spec }]), {});
  assert.deepEqual(move(row, [{ p, key: "complete", old: "in_progress", spec }]), { s: "done" });
  assert.deepEqual(move(row, [{ p: { id: "by", type: "created_by" }, key: "someone" }]), {});
  const verified = { state: "verified", start: "2026-01-01T00:00:00.000Z" };
  assert.deepEqual(move({ id: "v", props: { v: verified } }, [{ p: { id: "v", type: "verification" }, key: "verified", old: "verified" }]), {});
});

test("D3: a far date builds only the labels in view, at the places the full range gives them", () => {
  for (const zoom of ["hours", "day", "week", "bi_week", "month", "quarter", "year", "5_years"] as model.TimelineZoom[]) {
    const all = timelineLabels("2026-01-14", 900, zoom, 0, 899);
    const some = timelineLabels("2026-01-14", 900, zoom, 300, 340);
    assert.equal(all.before, 0);
    assert.deepEqual(some.labels, all.labels.filter((l) => l.offset + l.days > 300 && l.offset <= 340), zoom);
    const width = (x: typeof all) => x.before + x.labels.reduce((n, l) => n + l.days, 0) + x.after;
    assert.equal(width(some), width(all), zoom);
    assert.ok(timelineLabels("1926-12-23", 60_000, zoom, 36_000, 36_060).labels.length <= 62, zoom);
  }
});

test("D9, D10: a number field commits a finished value, never a partial one", async (t) => {
  const NumberInput = part("editor/database/number-input.tsx", "export function readNumberDraft", null, "NumberInput");
  const { box, root } = mountRoot(t);
  const commits: unknown[] = [];
  await act(() => root.render(createElement(NumberInput, { value: 50, commit: (v: unknown) => commits.push(v) })));
  const input = box.querySelector("input")!;
  const type = (text: string) => act(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  const press = (key: string) => act(() => { input.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true })); });
  for (const text of ["1", "10", "100"]) {
    await type(text);
    assert.equal(input.value, text);
  }
  assert.deepEqual(commits, []);
  await press("Enter");
  assert.deepEqual(commits, [100]);
  await type("7");
  await press("Escape");
  assert.equal(input.value, "50");
  await type("");
  await act(() => { input.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true })); });
  assert.deepEqual(commits, [100, undefined]);
});

test("D11: a new form question and its property are one change to the latest document", () => {
  const db = emptyDatabase();
  const id = db.views[0].id;
  const form = { form: { questions: [{ id: "1", propertyId: "q" }] } } as Partial<model.DatabaseView>;
  assert.throws(() => model.editView(db, id, form));
  assert.doesNotThrow(() => model.editView(addProperty(db, { id: "q", name: "Q", type: "text" } as model.DatabaseProperty), id, form));
  const source = read("editor/database/form-view.tsx");
  const add = source.slice(source.indexOf("const addPropertyQuestion ="), source.indexOf("const handleLabelChange ="));
  assert.match(add, /updateWithView\(/);
  assert.doesNotMatch(add, /\b(?:update|setView)\(/);
});

test("(d) options are looked up through one index per option list", () => {
  const source = read("editor/database/shared.tsx");
  const start = source.indexOf("const optionIndexes =");
  const end = source.indexOf("\n}\n", start) + 3;
  const js = transformSync("x.ts", source.slice(start, end).replace("export ", ""), { lang: "ts" }).code;
  const findOption = Function(js + "\nreturn findOption")();
  let reads = 0;
  const options = Array.from({ length: 1000 }, (_, i) => Object.defineProperty({ name: "n" + i }, "id", { get: () => (reads++, "o" + i) }));
  const p = { options };
  assert.equal(findOption(p, "o999").name, "n999");
  const indexed = reads;
  for (let i = 0; i < 1000; i++) assert.equal(findOption(p, "o" + i).name, "n" + i);
  assert.equal(reads, indexed, "later lookups don't scan");
  assert.equal(findOption(p, "gone"), undefined);
  assert.equal(findOption({ options: [{ id: "o1", name: "renamed" }] }, "o1").name, "renamed");
});

test("(d) sub-item ancestors come from one pass over the rows, through chains and cycles", () => {
  const ancestors = part("editor/database/cell.tsx", "export function subitemAncestors(", "/** The value a row holds now", "subitemAncestors", {
    strings: (v: unknown) => (Array.isArray(v) ? v : []),
  });
  const size = 3000;
  let reads = 0;
  // Listed deepest first, so a rescan per level would be quadratic.
  const rows = Array.from({ length: size }, (_, i) => ({
    id: "r" + i, props: Object.defineProperty({}, "kids", { get: () => (reads++, i ? ["r" + (i - 1)] : ["r" + (size - 1)]) }),
  }));
  const db = { rows: [...rows, { id: "alone", props: {} }], subitems: { parentPropertyId: "up", childPropertyId: "kids" } };
  const found = ancestors(db, "r0");
  assert.equal(found.size, size);
  assert.ok(!found.has("alone"));
  assert.ok(reads <= size * 2, `${reads} reads`);
  assert.deepEqual([...ancestors({ ...db, rows: [{ id: "a", archived: true, props: { kids: ["b"] } }, { id: "b", props: { up: ["c"] } }] }, "b")], ["b", "c"]);
});

// ---------------------------------------------------------------- canvas pictures

const picture = { id: "pic", dataURL: "data:image/png;base64,AAAA", mimeType: "image/png" };
const image = (version: number) => ({ id: "x", type: "image", fileId: "pic", version, versionNonce: version });
const sceneSaver = (storePicture: () => Promise<string>) =>
  part("editor/canvas-board.tsx", "export function useSceneSaver", "export interface CanvasBoardProps", "useSceneSaver", {
    uploading: new Map(), storePicture, pendingPictures, onSceneSaved, toast: { error() {} }, t: String,
  });
const bytesIn = (scene: any) => (copyScene(scene, "Board").files as any).pic?.dataURL;

test("(a) a full canvas keeps its picture bytes until a save that names the picture succeeds", async (t) => {
  let uploads = 0;
  let down = true;
  const sent: any[] = [];
  const saver = new NoteSaver<any, any>({
    save: async (_id, patch) => {
      sent.push(JSON.stringify(patch));
      if (down) throw new ApiError("offline", 503);
      return { ok: true };
    },
  });
  saver.setTarget("c");
  const emitted: any[] = [];
  const emit = (scene: any) => {
    emitted.push(scene);
    saver.queue({ scene }, "c");
  };
  const onPrepare = (prepare: any, draft: any) => emit(deferScene(draft, prepare));
  const use = sceneSaver(async () => (uploads++, "files/pic.png"));
  const { out, render } = hook(t, () => use(null, emit, "c", onPrepare));
  await render();
  const draw = (version: number, files: object = { pic: picture }) => out.current({ elements: [image(version)], appState: {}, files });
  const pending = () => bytesIn(saver.pendingPatch("c")!.scene);

  draw(1);
  assert.equal(pending(), picture.dataURL, "before the upload");
  await saver.flush();
  assert.equal(uploads, 1);
  assert.equal(pending(), picture.dataURL, "upload ok, PATCH failed");
  draw(2, {});
  assert.equal(pending(), picture.dataURL, "next stroke");
  await saver.flush();
  assert.equal(pending(), picture.dataURL, "second failure");

  // Reopening the board from the failed draft starts with the same bytes.
  const reopened: any[] = [];
  const again = hook(t, () => use(saver.pendingPatch("c")!.scene, (s: any) => reopened.push(s), "c", onPrepare));
  await again.render();
  again.out.current({ elements: [image(3)], appState: {}, files: {} });
  assert.equal(bytesIn(reopened[0]), picture.dataURL, "after reopening");

  down = false;
  draw(4);
  await saver.flush();
  assert.equal(saver.busy(), false);
  draw(5);
  assert.equal(bytesIn(emitted.at(-1)), undefined, "acknowledged");
  assert.equal(emitted.at(-1).files.pic.media, "files/pic.png");
  assert.equal(uploads, 1);
  assert.ok(sent.length >= 3 && sent.every((body) => !body.includes("base64")), "bytes never go into a PATCH");
});

test("(a) saving a drawing without the picture doesn't forget its bytes", async (t) => {
  const use = sceneSaver(async () => "files/pic.png");
  const scenes: any[] = [];
  const { out, render } = hook(t, () => use(null, (s: any) => scenes.push(s), "c", async (prepare: any) => scenes.push(await prepare())));
  await render();
  out.current({ elements: [image(1)], appState: {}, files: { pic: picture } });
  await settle();
  out.current({ elements: [], appState: {}, files: {} });
  sceneSaved(scenes.at(-1));
  out.current({ elements: [image(2)], appState: {}, files: {} });
  assert.equal(bytesIn(scenes.at(-1)), picture.dataURL);
  sceneSaved(scenes.at(-1));
  out.current({ elements: [image(3)], appState: {}, files: {} });
  assert.equal(bytesIn(scenes.at(-1)), undefined);
});

test("(a) an embedded canvas keeps the bytes across the next stroke too", async (t) => {
  let down = true;
  const writers = createEditorWriters<any, { updated: string }>({
    delay: 1e6, error() {},
    async save(_id, scene) {
      if (down) throw new ApiError("offline", 503);
      sceneSaved(scene);
      return { updated: "2" };
    },
  });
  const detach = writers.attach("c", () => {});
  t.after(detach);
  const writer = writers.get("c")!;
  const use = sceneSaver(async () => "files/pic.png");
  const { out, render } = hook(t, () => use(null, (s: any) => writer.queue("1", () => s, { preview: s }), "c",
    (prepare: any, draft: any) => writer.queue("1", prepare, { preview: draft, prepare: true })));
  await render();
  out.current({ elements: [image(1)], appState: {}, files: { pic: picture } });
  await writer.flush();
  out.current({ elements: [image(2)], appState: {}, files: {} });
  assert.equal(bytesIn(writer.draft!.preview), picture.dataURL);
  down = false;
  await writer.flush();
  assert.equal(writer.pending, false);
  out.current({ elements: [image(3)], appState: {}, files: {} });
  assert.equal(bytesIn(writer.draft!.preview), undefined);
  await writer.flush();
  assert.match(read("editor/note-canvas.tsx"), /const saved = await saveEditorPatch[\s\S]{0,200}sceneSaved\(scene\);\s*return saved;/);
});

test("(a) panning and selecting serialize nothing, while every real change is emitted", async (t) => {
  const scenes: any[] = [];
  const box = { id: "a", type: "rectangle", version: 1, versionNonce: 11 };
  const line = { id: "b", type: "line", version: 1, versionNonce: 22 };
  const use = sceneSaver(async () => "files/pic.png");
  const { out, render } = hook(t, () => use({ elements: [box, line], files: {} }, (s: any) => scenes.push(s), "c", () => {}));
  await render();
  const change = (elements: object[], appState: object = {}) => out.current({ elements, appState, files: {} });
  change([box, line]);
  assert.equal(scenes.length, 0, "the first report repeats what was opened");
  const stringify = JSON.stringify;
  let calls = 0;
  JSON.stringify = ((...args: Parameters<typeof stringify>) => (calls++, stringify(...args))) as typeof stringify;
  try {
    for (let i = 0; i < 50; i++) change([box, line], { scrollX: i, selectedElementIds: { a: true } });
  } finally {
    JSON.stringify = stringify;
  }
  assert.deepEqual([calls, scenes.length], [0, 0]);
  change([{ ...box, version: 2, versionNonce: 12 }, line]);
  change([line, { ...box, version: 2, versionNonce: 12 }]);
  change([line, { ...box, version: 2, versionNonce: 12, isDeleted: true }]);
  change([line], { viewBackgroundColor: "#fff" });
  assert.deepEqual(scenes.map((s) => s.elements.map((e: any) => e.id).join("")), ["ab", "ba", "b", "b"]);
  assert.notEqual(scenes[0].elements[1], line, "Excalidraw mutates its elements, so a scene holds copies");
});

// ---------------------------------------------------------------- embedded blocks offline

test("D7: a board stays open through a failed refresh, and only a deleted one is missing", async (t) => {
  const note = { id: "k", kind: "kanban", updated: "1", title: "B", board: { columns: [] } };
  let answer: () => Promise<unknown> = async () => { throw offline(); };
  const use = part("editor/note-kanban.tsx", "export function useBoardNote", "function KanbanBlock(", "useBoardNote", {
    api: { note: () => answer() }, ApiError, tr: String, isLocal: () => false, missingEditorTarget,
    writers: { get: () => undefined, attach: () => () => {} }, hasBoardWrite: () => false, retainBoard: () => () => {},
    syncLatestBoard: () => true, latestBoard: () => undefined, kanbanChanged() {}, queueBoard() {},
    KANBAN_CHANGED: "kanban-changed", KANBAN_DISCARDED: "kanban-discarded",
  });
  const { out, render } = hook(t, () => use("k") as any);
  await render();
  assert.equal(out.current.note, null, "still opening, not missing");
  answer = async () => note;
  await wake("online");
  assert.equal(out.current.note.id, "k");
  answer = async () => { throw offline(); };
  await wake("focus");
  assert.equal(out.current.note.id, "k");
  answer = async () => { throw new ApiError("gone", 404); };
  await wake("focus");
  assert.equal(out.current.note, "missing");
});

test("D8: a canvas or database block that failed to load is read again, and only a deleted one is missing", async (t) => {
  let answer: () => Promise<unknown>;
  let calls = 0;
  const api = { note: () => (calls++, answer()), noteStamp: async () => ({ updated: "1" }) };
  const common = {
    api, ApiError, missingEditorTarget, NodeViewWrapper: "div", isLocal: () => true, useI18n: () => ({ t: String }), cn: () => "", tr: String,
  };
  const Canvas = part("editor/note-canvas.tsx", "function CanvasView(", "export const CanvasEmbed", "CanvasView", {
    ...common, useScheme: () => "light", useResizable: () => ({ box: { current: null } }),
    writers: { get: () => undefined, attach: () => () => {} }, DEFAULT_H: 460, Preview: () => createElement("i", null, "LOADED"),
    Maximize2: "i", Minimize2: "i", ArrowUpRight: "i",
  });
  const Database = part("editor/note-database.tsx", "function DatabaseBlock(", "export const DatabaseEmbed", "DatabaseBlock", {
    ...common, dt: String, noLinks: {}, DatabaseEditor: () => createElement("i", null, "LOADED"),
  });
  const cases = [
    { View: Canvas, missing: "notes.editor.canvas.missing", note: { id: "n", kind: "canvas", updated: "1", title: "C", scene: { elements: [] } } },
    { View: Database, missing: "unavailable", note: { id: "n", updated: "1", title: "D", database: {} } },
  ];
  for (const { View, missing, note } of cases) {
    const { box, root } = mountRoot(t);
    const props = { node: { attrs: { id: "n" } }, editor: { isEditable: false }, extension: { options: { page: () => null, links: () => null } }, updateAttributes() {} };
    answer = async () => { throw offline(); };
    await act(async () => root.render(createElement(View, props)));
    assert.ok(!box.textContent!.includes(missing), box.textContent!);
    answer = async () => { throw new ApiError("busy", 503); };
    await wake("focus");
    assert.ok(!box.textContent!.includes(missing));
    answer = async () => note;
    await wake("online");
    assert.match(box.textContent!, /LOADED/);
    const opened = calls;
    await wake("focus");
    assert.equal(calls, opened, "a loaded block isn't read again here");
    await act(async () => root.render(null));
    answer = async () => { throw new ApiError("gone", 404); };
    await act(async () => root.render(createElement(View, props)));
    assert.ok(box.textContent!.includes(missing));
    await act(async () => root.render(null));
  }
});

// ---------------------------------------------------------------- pointer work, PDF and Markdown

const pointer = (target: EventTarget, type: string, x: number, y = 0) =>
  target.dispatchEvent(new window.MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));

test("(e) resizing a block draws once a frame and saves the exact release point", async (t) => {
  const update: unknown[] = [];
  const useResizable = part("editor/note-resize.tsx", "const MIN_W", null, "useResizable", {
    followPointer, cssZoom: () => 1, cn: () => "", useI18n: () => ({ t: String }),
  });
  let renders = 0;
  let size: any;
  const { box, root } = mountRoot(t);
  const Block = () => {
    renders++;
    size = useResizable({}, (a: unknown) => update.push(a));
    return createElement("div", { ref: size.box }, size.handles);
  };
  await act(() => root.render(createElement(Block)));
  const el = box.firstElementChild as HTMLElement;
  el.getBoundingClientRect = () => ({ width: 400, height: 200 }) as DOMRect;
  box.getBoundingClientRect = () => ({ width: 1000 }) as DOMRect;
  const [, right, bottom] = box.querySelectorAll("span");
  const press = (edge: Element) => act(() => { pointer(edge, "pointerdown", 100, 100); });
  await press(right);
  renders = 0;
  await act(() => { for (let x = 101; x <= 140; x++) pointer(window, "pointermove", x, 100); });
  assert.equal(renders, 0);
  await act(() => { assert.equal(runFrames(), 1); });
  assert.equal(size.width, 480);
  await act(() => {
    pointer(window, "pointermove", 145, 100);
    pointer(window, "pointerup", 150, 100);
    assert.deepEqual(update, [{ width: 500 }], "saved before pointerup returns");
  });
  assert.equal(runFrames(), 0, "no late frame");
  await press(bottom);
  await act(() => { pointer(window, "pointerup", 100, 100); });
  assert.equal(update.length, 1, "a plain click saves nothing");
  await press(bottom);
  await act(() => { pointer(window, "pointermove", 100, 150); runFrames(); pointer(window, "pointercancel", 0); });
  assert.equal(update.length, 1);
  assert.equal(size.height, null);
  assert.equal(window.document.body.className, "");
});

test("(e) framing a cover follows the frame rate, and cancelling restores it", async (t) => {
  const calls: unknown[] = [];
  const useCoverDrag = part("pages/notes/page-look.tsx", "export function useCoverDrag", null, "useCoverDrag", { followPointer });
  const { out, render } = hook(t, () => useCoverDrag({ kind: "image", y: 50 }, (y: number, done: boolean) => calls.push([y, done])) as any);
  await render();
  const el = window.document.createElement("div");
  el.getBoundingClientRect = () => ({ height: 200 }) as DOMRect;
  const down = () => out.current({ button: 0, clientX: 0, clientY: 100, pointerId: 1, currentTarget: el });
  down();
  for (let y = 101; y <= 120; y++) pointer(el, "pointermove", 0, y);
  assert.deepEqual(calls, []);
  runFrames();
  pointer(el, "pointermove", 0, 125);
  pointer(el, "pointerup", 0, 130);
  assert.deepEqual(calls, [[40, false], [35, true]]);
  assert.equal(runFrames(), 0);
  down();
  pointer(el, "pointermove", 0, 180);
  pointer(el, "pointercancel", 0, 180);
  assert.deepEqual(calls.at(-1), [50, false]);
});

test("the page being read in a PDF is found without measuring every page", () => {
  const pageAt = part("editor/note-embed.tsx", "export function pdfPageAt", "/** Finds the page being read at most", "pdfPageAt");
  let reads = 0;
  const sheets = Array.from({ length: 1000 }, (_, i) => ({ get offsetTop() { reads++; return 12 + i * 112; }, offsetHeight: 100, dataset: { page: String(i + 1) } }));
  const at = (scrollTop: number) => pageAt({ scrollTop, clientHeight: 300, getElementsByClassName: () => sheets });
  for (const top of [0, 11, 12, 13, 5_000, 50_123, 111_900]) {
    const old = sheets.find((k) => k.offsetTop + k.offsetHeight > top + 100);
    assert.equal(at(top), old ? Number(old.dataset.page) : null);
  }
  reads = 0;
  at(50_123);
  assert.ok(reads <= 11, `${reads} pages measured`);
  assert.equal(at(1e9), null);
  const source = read("editor/note-embed.tsx");
  assert.match(source, /const PdfSheet = memo\(PdfPage\)/);
  assert.doesNotMatch(source, /<PdfPage\b/);
});

test("a Markdown document without <details> skips the line scan, and one with it finds the same blocks", () => {
  const find = part("editor/markdown-file.ts", "function hasDetails(", "/** `key: value` lines as rows", "findDetailsBlocks");
  const doc = Text.of(Array.from({ length: 5000 }, (_, i) => "line " + i));
  let lines = 0;
  const line = doc.line.bind(doc);
  doc.line = (n) => (lines++, line(n));
  assert.deepEqual(find(doc, 0), []);
  assert.equal(lines, 0);
  const text = "a\n<Details open>\nx\n</details>\n```\n<details>\n```\nend";
  const [[from, to]] = find(Text.of(text.split("\n")), 0);
  assert.equal(text.slice(from, to), "<Details open>\nx\n</details>");
  assert.equal(find(Text.of(text.split("\n")), 0).length, 1);
});

// ---------------------------------------------------------------- the notebook tree

test("D20: a reload asked for during another one runs once more afterwards", async () => {
  const gates: PromiseWithResolvers<void>[] = [];
  const targets: unknown[] = [];
  const reload = createReloadQueue<string>((target) => {
    targets.push(target);
    gates.push(Promise.withResolvers<void>());
    return gates.at(-1)!.promise;
  });
  const first = reload();
  let fresh = false;
  const after = Promise.all([reload(), reload()]).then(() => { fresh = true; });
  gates[0].resolve();
  await first;
  await settle();
  assert.equal(targets.length, 2, "both callers share one trailing load");
  assert.equal(fresh, false, "and wait for it");
  gates[1].resolve();
  await after;

  // A target starts at once; a failed load still lets the trailing one run.
  const plain = reload();
  const trailing = reload();
  const targeted = reload("n");
  assert.deepEqual(targets.slice(2), [undefined, "n"]);
  gates[2].reject(new Error("offline"));
  await assert.rejects(plain);
  gates[3].resolve();
  await targeted;
  await settle();
  gates[4].resolve();
  await trailing;
  assert.equal(targets.length, 5);

  const tree = read("pages/notes/use-notebook-tree.ts");
  assert.equal(tree.match(/createReloadQueue\(async/g)?.length, 2, "the list and the folders on disk");
});

test("D21: pinning while offline reports one error and no unhandled rejection", async () => {
  const errors: string[] = [];
  let reloads = 0;
  const setPinned = part("pages/notes/use-note-actions.ts", "const setPinned =", "const closeFolder =", "setPinned", {
    patchRow() {}, listRef: { current: [] }, isFsId: () => false, reloadMarked: async () => {},
    api: { pinNote: async () => { throw offline(); } }, toast: { error: (m: string) => errors.push(m) },
    reload: async () => { reloads++; throw offline(); },
  });
  await assert.doesNotReject(setPinned(["a"], true));
  assert.deepEqual([errors, reloads], [["Failed to fetch"], 1]);
});

// ---------------------------------------------------------------- imports

test("web/src has no runtime import cycles", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(path) && !path.endsWith(".d.ts")) files.push(path);
    }
  };
  walk(web);
  const locate = (from: string, spec: string) => {
    const base = spec.startsWith("@/") ? join(web, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(from), spec) : null;
    if (!base) return;
    return [base, base + ".ts", base + ".tsx", join(base, "index.ts"), join(base, "index.tsx")].find((p) => existsSync(p) && statSync(p).isFile());
  };
  const graph = new Map(files.map((file) => {
    const { body } = parseAst(readFileSync(file, "utf8"), { lang: file.endsWith("x") ? "tsx" : "ts" }, file) as { body: any[] };
    const targets = body.flatMap((n) => {
      if (!/^(Import|ExportNamed|ExportAll)Declaration$/.test(n.type) || !n.source || n.importKind === "type" || n.exportKind === "type") return [];
      if (n.specifiers?.length && n.specifiers.every((s: any) => s.importKind === "type" || s.exportKind === "type")) return [];
      return locate(file, n.source.value) ?? [];
    });
    return [file, targets] as const;
  }));
  assert.ok(graph.size > 400);
  const cycles: string[] = [];
  const state = new Map<string, "open" | "done">();
  const path: string[] = [];
  const visit = (file: string) => {
    state.set(file, "open");
    path.push(file);
    for (const next of graph.get(file) ?? []) {
      if (state.get(next) === "open") cycles.push([...path.slice(path.indexOf(next)), next].map((p) => p.slice(web.length)).join(" -> "));
      else if (!state.has(next) && graph.has(next)) visit(next);
    }
    path.pop();
    state.set(file, "done");
  };
  for (const file of files) if (!state.has(file)) visit(file);
  assert.deepEqual(cycles, []);
});
