import assert from "node:assert/strict";
import { join } from "node:path";
import { createRequire } from "node:module";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import * as React from "react";
import { act, createElement } from "react";
import { rolldown } from "rolldown";
import { addProperty, addRows, editRow, emptyDatabase } from "../src/core/database.ts";
import * as query from "../src/core/database-query.ts";
import { Etude } from "../src/core/engine.ts";
import type { Note } from "../src/core/notes.ts";
import { single, type Layout } from "../web/src/lib/note-layout.ts";

const { window } = new JSDOM("<main/>", { url: "https://example.test/", pretendToBeVisual: true });
const { document } = window;
async function mountRoot(t: TestContext) {
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  const globals = {
    window, document, localStorage: window.localStorage, CustomEvent: window.CustomEvent,
    Element: window.Element, Range: window.Range, IS_REACT_ACT_ENVIRONMENT: true,
  };
  Object.defineProperties(globalThis, Object.getOwnPropertyDescriptors(globals));
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.querySelector("main")!);
  t.after(async () => {
    await act(() => root.unmount());
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  return root;
}
test.after(() => window.close());
const require = createRequire(import.meta.url);
const web = fileURLToPath(new URL("../web/src", import.meta.url));
const modules = await Promise.all([
  "editor/database/index.tsx", "editor/database-events.ts", "pages/notes/use-workspace-zoom.ts", "components/agent-panel.tsx",
].map(async path => {
  const bundle = await rolldown({
    input: join(web, path),
    resolve: { alias: { "@": web } },
    external: id => id.startsWith("react") || id.endsWith("database-query.ts") ||
      (id.startsWith("@/") && !["@/lib/pane-zoom", "@/lib/note-layout"].includes(id)) ||
      id.startsWith("./agent/") || ["sonner", "lucide-react", "./database.css", "./row-peek", "./property", "./cards",
        "./dates", "./setup", "./view-settings", "./touch-drag", "../note-icon", "../database-events"].includes(id),
  });
  const { output } = await bundle.generate({ format: "cjs", dynamicImportInCjs: false });
  await bundle.close();
  return output[0].code;
}));

type Hooks = {
  DatabaseWorkbenchActive: React.Context<boolean>;
  DATABASE_CHANGED: string;
  DatabaseEditor: React.ComponentType<{ source: Note; links: object; onOverrides?: () => void }>;
  useDatabaseDraft(source: Note, active?: boolean): { change(patch: object): void; flush(): Promise<boolean> };
  useWorkspaceZoom(workspace: object, notebook: object | null, navigation: object): void;
  usePanelZoom(phone: boolean, closing: object, panel: object): { zoomBodyRef: React.RefObject<HTMLDivElement | null> };
};
function fixture(api = {}) {
  const frames = new Map<number, FrameRequestCallback>();
  let seq = 0;
  const frame = () => {
    const batch = [...frames.values()];
    frames.clear();
    for (const cb of batch) cb(0);
  };
  const intervals = new Map<() => void, number>();
  const formats: unknown[] = [];
  const shell: Record<string, unknown> = {
    api, useReadOnly: () => false, isLocal: () => true, guardLocalSave: () => () => {}, isFsId: () => false,
    useLocation: () => ({ params: new URLSearchParams() }), isWebTab: () => false,
    windowStore: { get: () => "", set() {} }, useI18n: () => ({ t: String }), t: String,
    useTouchDrag: () => null, boardTypes: [], starterDocument: emptyDatabase,
  };
  const hooks = {} as Hooks;
  let writer!: ReturnType<Hooks["useDatabaseDraft"]>;
  for (const code of modules) Function("exports", "require", "requestAnimationFrame", "cancelAnimationFrame", "setInterval", "clearInterval", code)(
    hooks, (id: string) => {
      if (id === "../database-events") return {
        get DATABASE_CHANGED() { return hooks.DATABASE_CHANGED; },
        useDatabaseDraft(...args: Parameters<Hooks["useDatabaseDraft"]>) {
          writer = hooks.useDatabaseDraft(...args);
          return writer;
        },
      };
      if (id.startsWith("react")) return require(id);
      if (id.endsWith("database-query.ts")) return {
        ...query, formatValue(p: Parameters<typeof query.formatValue>[0], v: unknown) {
          if (p.type === "title") formats.push(v);
          return query.formatValue(p, v);
        },
      };
      return new Proxy(shell, { get: (obj, key) => typeof key === "string" ? obj[key] ?? (() => null) : undefined });
    },
    (cb: FrameRequestCallback) => { frames.set(++seq, cb); return seq; },
    (id: number) => frames.delete(id),
    (fn: () => void, ms: number) => { intervals.set(fn, ms); return fn; },
    (fn: () => void) => intervals.delete(fn),
  );
  return { hooks, frames, frame, intervals, formats, writer: () => writer };
}

for (const surface of ["Notebook", "Etudex", "Ask"]) {
  test(`${surface} batches 100 wheel events, anchors the last point and cancels unmounted frames`, async t => {
    const { hooks, frames, frame } = fixture();
    const root = await mountRoot(t);
    const layoutRef = { current: single(["note"]) };
    const panel = surface === "Ask";
    function Pane() {
      const ref = React.useRef<HTMLDivElement>(null);
      if (panel) {
        const { zoomBodyRef } = hooks.usePanelZoom(false, { current: false }, ref);
        return createElement("div", { ref, "data-agent-panel": "" }, createElement("div", { ref: zoomBodyRef }));
      }
      hooks.useWorkspaceZoom({
        phone: false, activeRef: { current: true }, layoutRef,
        setLayout(fn: (l: Layout) => Layout) { layoutRef.current = fn(layoutRef.current); },
      }, surface === "Notebook" ? { byIdRef: { current: new Map() } } : null, { focusPane() {} });
      return createElement("section", { "data-pane": layoutRef.current.focus, "data-etudex-room": surface === "Etudex" ? "" : undefined });
    }
    await act(() => root.render(createElement(Pane)));
    const el = document.querySelector<HTMLElement>(panel ? "[data-agent-panel] > div" : "section")!;
    const events: string[] = [];
    const geometry = t.mock.method(el, "getBoundingClientRect", () => new window.DOMRect(0, 0, 200, 100));
    document.elementFromPoint = (x, y) => { events.push(`read ${x},${y}`); return el; };
    const set = el.style.setProperty.bind(el.style);
    t.mock.method(el.style, "setProperty", (key: string, value: string) => {
      events.push("write " + key);
      set(key, value);
    });
    const wheel = (i: number) => el.dispatchEvent(new window.WheelEvent("wheel", {
      bubbles: true, cancelable: true, ctrlKey: true, deltaY: -0.2, clientX: i, clientY: 20,
    }));
    for (let i = 0; i < 100; i++) assert.equal(wheel(i), false);
    assert.equal(events.length, 0);
    assert.equal(geometry.mock.callCount(), 0);
    assert.equal(frames.size, 1);
    frame();
    const key = panel ? "--panel-zoom" : "--pane-zoom";
    assert.deepEqual(events, ["read 99,20", "write " + key]);
    assert.equal(geometry.mock.callCount(), 1);
    assert.ok(Math.abs(Number(el.style.getPropertyValue(key)) - Math.exp(0.2)) < 1e-9);
    frame();
    assert.equal(geometry.mock.callCount(), 2); // measure the reflowed anchor after paint
    assert.equal(frames.size, 0);
    wheel(100);
    await act(() => root.render(null));
    assert.equal(frames.size, 0);
    frame();
    assert.equal(events.length, 2);
  });
}

test("replacing the pane cancels a pending zoom and settling before paint commits its full scale", async t => {
  const { hooks, frame, frames } = fixture();
  const root = await mountRoot(t);
  const layoutRef = { current: single(["first"]) };
  const workspace = {
    phone: false, activeRef: { current: true }, layoutRef,
    setLayout(fn: (l: Layout) => Layout) { layoutRef.current = fn(layoutRef.current); },
  };
  function Pane() {
    hooks.useWorkspaceZoom(workspace, null, { focusPane() {} });
    return createElement("section", { "data-pane": layoutRef.current.focus, "data-etudex-room": "" });
  }
  await act(() => root.render(createElement(Pane)));
  let settle!: () => void;
  t.mock.method(window, "setTimeout", (fn: () => void) => { settle = fn; return 1; });
  const wheel = () => document.querySelector("section")!.dispatchEvent(new window.WheelEvent("wheel", {
    bubbles: true, cancelable: true, ctrlKey: true, deltaY: -100,
  }));
  wheel();
  layoutRef.current = single(["replacement"]);
  await act(() => root.render(createElement(Pane)));
  frame();
  assert.equal(document.querySelector("section")!.style.getPropertyValue("--pane-zoom"), "");
  wheel();
  wheel();
  settle();
  assert.equal(frames.size, 0);
  const pane = layoutRef.current.root;
  assert.ok(pane.k === "pane" && pane.zoom === 1.21);
});

test("database resume ignores stale reads, coalesces focus and retries a failed stamp", async t => {
  const engine = await Etude.open(":memory:");
  const root = await mountRoot(t);
  t.after(() => engine.close());
  const db = addRows(emptyDatabase(), [{ id: "r0", props: { title: "Initial row" } }]);
  const source = engine.notes.create({ kind: "database", database: db });
  const external = engine.notes.update(source.id, { database: editRow(db, "r0", { props: { title: "External row" } }) });
  const pending = Promise.withResolvers<Note>();
  let stamps = 0, reads = 0;
  const { hooks, intervals, formats } = fixture({
    databases: async () => [],
    noteStamp: async () => {
      if (++stamps === 2) throw new Error("offline");
      return engine.notes.stamp(source.id);
    },
    note: async () => ++reads === 1 ? pending.promise : engine.notes.get(source.id),
  });
  const editor = createElement(hooks.DatabaseEditor, { links: {}, source });
  const show = (value: boolean) => act(async () => {
    root.render(createElement(hooks.DatabaseWorkbenchActive.Provider, { value }, editor));
  });
  await show(false);
  assert.equal(stamps, 0);
  assert.equal(intervals.size, 0);
  await show(true);
  await act(async () => { window.dispatchEvent(new window.Event("focus")); });
  assert.equal(stamps, 1);
  assert.equal(reads, 1);
  await show(false);
  await show(true);
  assert.equal(stamps, 2);
  assert.deepEqual(formats, ["Initial row"]);
  await act(async () => { pending.resolve(external); });
  assert.deepEqual(formats, ["Initial row"]);
  await act(async () => {
    for (const [fn, ms] of intervals) if (ms === 3500) await fn();
  });
  assert.equal(stamps, 3);
  assert.equal(reads, 2);
  assert.deepEqual(formats, ["Initial row", "External row"]);
  await act(() => root.render(null));
  assert.equal(intervals.size, 0);
  await act(async () => { window.dispatchEvent(new window.Event("focus")); });
  assert.equal(stamps, 3);
});

for (const embedded of [false, true]) {
  test(`${embedded ? "embedded" : "full-page"} database pauses presentation work while its workbench is inert`, async t => {
    const engine = await Etude.open(":memory:");
    const root = await mountRoot(t);
    t.after(() => {
      Reflect.deleteProperty(document, "hidden");
      engine.close();
    });
    const target = engine.notes.create({ kind: "database" });
    const db = addProperty(emptyDatabase(), { type: "relation", id: "link", name: "Link", databaseId: target.id });
    db.properties = db.properties.filter(p => p.type === "title" || p.type === "relation");
    db.views = [{ id: "table", name: "Table", layout: "table", hidden: ["link"] }];
    const rows = Array.from({ length: 5000 }, (_, i) => ({ id: "r" + i, props: { title: "Row " + i } }));
    const source = engine.notes.create({ kind: "database", database: addRows(db, rows) });
    let polls = 0, sourcePolls = 0, writes = 0, catalogs = 0;
    const delays = new Map<string, PromiseWithResolvers<void>>();
    const reads: string[] = [];
    const ack = Promise.withResolvers<void>();
    const { hooks, intervals, formats, writer } = fixture({
      notesTreeStamp: async () => { polls++; return { stamp: engine.notes.treeStamp() }; },
      note: async (id: string) => {
        const result = engine.notes.get(id);
        reads.push(id);
        await delays.get(id)?.promise;
        return result;
      },
      noteStamp: async (id: string) => {
        if (id === source.id) sourcePolls++;
        return engine.notes.stamp(id);
      },
      databases: async () => { catalogs++; return []; }, notes: async () => engine.notes.list(),
      updateNote: async (id: string, patch: object) => {
        writes++;
        const saved = engine.notes.update(id, patch);
        await ack.promise;
        return saved;
      },
    });
    const show = (value: boolean, note = source) => act(async () => {
      const editor = createElement(hooks.DatabaseEditor, { links: {}, source: note, onOverrides: embedded ? () => {} : undefined });
      root.render(createElement(hooks.DatabaseWorkbenchActive.Provider, { value }, editor));
    });
    const visible = (value: boolean) => act(async () => {
      Object.defineProperty(document, "hidden", { value: !value, configurable: true });
      document.dispatchEvent(new window.Event("visibilitychange"));
    });
    const advance = () => act(async () => {
      for (const fn of [...intervals.keys()]) await fn();
    });
    const samples: { stage: string; formats: number; sources: number; intervals: number[] }[] = [];
    let lastFormat = 0, lastSource = 0;
    const sample = (stage: string) => {
      samples.push({
        stage, formats: formats.length - lastFormat, sources: sourcePolls - lastSource,
        intervals: [...intervals.values()].sort((a, b) => a - b),
      });
      lastFormat = formats.length;
      lastSource = sourcePolls;
    };
    const idle = async (stage: string, count: number) => {
      await act(() => { window.dispatchEvent(new window.Event("focus")); });
      await advance();
      assert.equal(formats.length, lastFormat);
      assert.equal(polls, count);
      sample(stage);
    };
    const refreshed = (stage: string, count: number, title: string) => {
      assert.equal(polls, count);
      assert.equal(formats.length - lastFormat, 5000, stage);
      assert.equal(new Set(formats.slice(lastFormat)).size, 5000);
      assert.equal(document.querySelector<HTMLInputElement>(".db-name")!.value, title);
      assert.match(document.querySelector('[data-row="r0"]')!.textContent!, /Saved row/);
      assert.equal(document.querySelector(".db-status")!.textContent, "notes.save.saved");
      sample(stage);
    };
    await show(true);
    assert.equal(new Set(formats).size, 5000);
    assert.equal(polls, 1);
    assert.equal(sourcePolls, 1);
    let pending!: Promise<boolean>;
    await act(() => {
      writer().change({ database: editRow(source.database!, "r0", { props: { title: "Saved row" } }) });
      pending = writer().flush();
    });
    assert.equal(writes, 1);
    lastFormat = formats.length;
    lastSource = sourcePolls;
    await show(false);
    assert.equal(document.hidden, false);
    await idle("in flight", 1);
    await show(true);
    assert.equal(formats.length - lastFormat, 5000);
    assert.equal(sourcePolls, lastSource);
    assert.equal(document.querySelector(".db-status")!.textContent, "notes.save.saving");
    lastFormat = formats.length;
    await show(false);
    await act(async () => { ack.resolve(); assert.ok(await pending); });
    assert.equal(formats.length, lastFormat);
    assert.equal(engine.notes.get(source.id).database!.rows[0].props.title, "Saved row");
    const external = engine.notes.update(source.id, { title: "External title" });
    await show(false, external);
    await idle("external edit", 2);
    await show(true, external);
    refreshed("activated", 3, external.title);

    await visible(false);
    await show(false, external);
    await show(true, external);
    engine.notes.update(source.id, { title: "Changed on disk" });
    await idle("hidden", 3);
    await visible(true);
    refreshed("visible", 4, "Changed on disk");
    await advance();
    refreshed("active tick", 5, "Changed on disk");
    assert.equal(writes, 1);
    for (const first of [source.id, target.id]) {
      const second = first === source.id ? target.id : source.id;
      const toggle = first === source.id ? show : visible;
      await toggle(false);
      const before = catalogs;
      for (let i = 0; i < 10; i++) window.dispatchEvent(new window.Event("etude:notes-changed"));
      assert.equal(catalogs, before);
      const changed = engine.notes.update(source.id, {
        database: editRow(engine.notes.get(source.id).database!, "r1", { props: { title: "Change " + first } }),
      });
      engine.notes.update(target.id, { database: addRows(engine.notes.get(target.id).database!, [{ id: first }]) });
      reads.length = 0;
      for (const id of [first, second]) delays.set(id, Promise.withResolvers<void>());
      await toggle(true);
      assert.equal(catalogs, before + 1);
      assert.deepEqual(new Set(reads), new Set([source.id, target.id]));
      await act(async () => delays.get(first)!.resolve());
      assert.equal(formats.length, lastFormat, "wait for both reads");
      await act(async () => delays.get(second)!.resolve());
      assert.equal(formats.length - lastFormat, 5000);
      assert.ok(formats.slice(lastFormat).includes(changed.database!.rows[1].props.title));
      lastFormat = formats.length;
      engine.notes.update(target.id, { title: "Rename " + first });
      await act(async () => {
        for (const [fn, ms] of intervals) if (ms === 4000) await fn();
      });
      assert.equal(formats.length, lastFormat, "a relation rename leaves formatted cells intact");
    }
    const asleep = { formats: 0, sources: 0, intervals: [] };
    const awake = { formats: 5000, sources: 1, intervals: [3500, 4000, 60_000] };
    assert.deepEqual(samples, [
      { stage: "in flight", ...asleep },
      { stage: "external edit", ...asleep },
      { stage: "activated", ...awake },
      { stage: "hidden", ...asleep },
      { stage: "visible", ...awake },
      { stage: "active tick", ...awake },
    ]);
  });
}
