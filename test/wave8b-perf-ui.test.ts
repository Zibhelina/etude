import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { act, createElement, Profiler, useEffect, useRef, type ComponentType } from "react";
import { rolldown } from "rolldown";
import { transformSync } from "rolldown/experimental";
import { useVisibleInterval } from "../web/src/lib/use-visible-interval.ts";
import { Etude } from "../src/core/engine.ts";
import { emptyScene } from "../src/core/notes.ts";
import { createApp } from "../src/server/app.ts";
import { copyScene, createEditorWriters, detachedEditorDrafts, pendingPictures } from "../web/src/lib/local-save.ts";

const web = fileURLToPath(new URL("../web/src", import.meta.url));
const require = createRequire(import.meta.url);
const source = (path: string) => readFileSync(join(web, path + ".tsx"), "utf8");

async function setup(t: TestContext) {
  const { window } = new JSDOM('<main style="overflow-y:auto"></main>', { pretendToBeVisual: true, url: "https://example.test/" });
  const { document } = window;
  const main = document.querySelector("main")!;
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  const globals = { window, document, IS_REACT_ACT_ENVIRONMENT: true, Element: window.Element };
  Object.defineProperties(globalThis, Object.getOwnPropertyDescriptors(globals));
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(main);
  t.after(async () => {
    await act(() => root.unmount());
    window.close();
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  const frames = new Map<number, FrameRequestCallback>();
  let seq = 0;
  const frame = () => act(() => {
    const batch = [...frames.values()];
    frames.clear();
    for (const cb of batch) cb(0);
  });
  async function load(path: string, shell: Record<string, unknown>, extra = {}) {
    const bundle = await rolldown({
      input: join(web, path),
      external: id => !id.startsWith("/") && id !== "./decks-window" && !/^[A-Z]:[/\\]/i.test(id),
    });
    const { output } = await bundle.generate({ format: "cjs" });
    await bundle.close();
    const exports: Record<string, ComponentType> = {};
    const stubs = new Proxy({
      cn: (...classes: string[]) => classes.filter(Boolean).join(" "), useI18n: () => ({ t: String, fmtNumber: String }),
      useDeckCoverShape: () => ["square", () => {}],
      EXIT_MS: {}, usePresence: (mounted: boolean) => ({ mounted }), useRetainedValue: (v: unknown) => v,
      ...shell,
    } as Record<string, unknown>, { get: (obj, key: string) => obj[key] ?? (() => null) });
    const bindings = {
      exports, require: (id: string) => id.startsWith("react") ? require(id) : stubs,
      requestAnimationFrame: (fn: FrameRequestCallback) => { frames.set(++seq, fn); return seq; },
      cancelAnimationFrame: (id: number) => frames.delete(id),
      localStorage: window.localStorage, getComputedStyle: window.getComputedStyle,
      IntersectionObserver: undefined, setInterval: () => 1, clearInterval() {}, ...extra,
    };
    Function(...Object.keys(bindings), output[0].code)(...Object.values(bindings));
    return exports;
  }
  return { root, window, document, main, frames, frame, load };
}

test("detached embedded Canvas copy imports its draft title, background, shapes and pending PNG", async t => {
  const dir = mkdtempSync(join(tmpdir(), "canvas-copy-"));
  const e = await Etude.open(join(dir, "c.db"));
  t.after(() => { e.close(); rmSync(dir, { recursive: true, force: true }); });
  const app = createApp(e);
  const title = "Sketch – 画";
  const scene = emptyScene();
  scene.appState.viewBackgroundColor = "#abcdef";
  scene.elements.push({ id: "photo", type: "image", fileId: "pic", x: 10, y: 20, width: 50, height: 60 },
    { id: "box", type: "rectangle", x: 0, y: 0, width: 100, height: 100 });
  const dataURL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  pendingPictures.set(scene, { pic: { id: "pic", mimeType: "image/png", dataURL } });
  const code = source("editor/note-canvas");
  const config = code.slice(code.indexOf("const SAVE_MS"), code.indexOf("const DEFAULT_H"));
  const writers = Function("createEditorWriters", "copyScene", "toast", "tr",
    transformSync("canvas.tsx", config, { lang: "tsx" }).code + "\nreturn writers;")(
    createEditorWriters, copyScene, { error() {} }, String,
  ) as ReturnType<typeof createEditorWriters<typeof scene, { updated: string }>>;
  const detach = writers.attach("canvas", () => {});
  const writer = writers.get("canvas")!;
  writer.queue("1", async () => { throw Error("offline"); }, { preview: scene, title });
  detach();
  await writer.flush();
  const draft = detachedEditorDrafts.getSnapshot().find(d => d.id === "canvas")!;
  t.after(() => draft.discard());
  const data = await draft.copyText();
  const imported = await app.request("/api/notes/import-excalidraw", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ data }),
  });
  assert.equal(imported.status, 200);
  const saved = await imported.json();
  assert.equal(saved.title, title);
  assert.deepEqual(saved.scene.elements, scene.elements);
  assert.deepEqual(saved.scene.appState, scene.appState);
  const exported = await app.request("/api/notes/" + saved.id + "/export");
  assert.equal((await exported.json()).files.pic.dataURL, dataURL);
  assert.deepEqual(scene.files, {});
});

test("desktop deck drag scrolls 500 rows, survives a count refresh and drops before paint", async t => {
  const { window, main, root, load, frames, frame } = await setup(t);
  let decks = Array.from({ length: 500 }, (_, id) => ({ id, name: "Deck " + id, depth: 0, cards: 1, new: 1, review: 0, learning: 0 }));
  const moves: string[] = [];
  const wrapper = ({ children }: { children: React.ReactNode }) => children;
  const counts = await load("lib/study-counts.ts", {});
  const { DecksPage } = await load("pages/decks.tsx", {
    ...counts, Page: wrapper, DeckContextMenu: wrapper, useLibrary: () => ({ decks, courses: [] }), useDeckActions: () => ({}),
    useDeckComposer: () => ({}), useMilestone: () => ({}), cssZoom: () => 1, parentOf: () => "", leafOf: String,
    moveDeck: (_all: unknown, _name: string, parent: string) => moves.push(parent),
  });
  await act(() => root.render(createElement(DecksPage)));
  const rows = [...main.querySelectorAll<HTMLElement>("[data-deck]")];
  assert.equal(rows.length, 500);
  rows[0].parentElement!.getBoundingClientRect = () => new window.DOMRect(0, -main.scrollTop, 600, 30000);
  let reads = 0;
  main.scrollTop = 120;
  rows.forEach((row, i) => {
    row.getBoundingClientRect = () => { reads++; return new window.DOMRect(0, i * 60 - main.scrollTop, 600, 60); };
  });
  const grip = rows[5].querySelector<HTMLElement>("[data-grip]")!;
  grip.setPointerCapture = () => {};
  const pointer = (type: string, clientY: number) => {
    grip.dispatchEvent(new window.PointerEvent(type, { bubbles: true, button: 0, clientY }));
  };
  await act(() => pointer("pointerdown", 210));
  assert.equal(reads, 500);
  for (let i = 0; i < 10; i++) {
    main.scrollTop += 600;
    main.dispatchEvent(new window.Event("scroll"));
    await frame();
    assert.equal(reads, 500);
  }
  decks = decks.map(d => ({ ...d, new: 2 }));
  await act(() => root.render(createElement(DecksPage)));
  main.scrollTop += 60;
  main.dispatchEvent(new window.Event("scroll"));
  pointer("pointermove", 210);
  await act(() => pointer("pointerup", 270));
  assert.deepEqual(moves, ["Deck 107"]);
  assert.equal(reads, 500);
  assert.equal(frames.size, 0);
});

test("touch drop hit-tests the release point even when the next preview frame has not run", async t => {
  const { load, window, document, root, main, frames } = await setup(t);
  let hold!: () => void;
  t.mock.method(window, "setTimeout", (fn: () => void) => { hold = fn; return 1; });
  const { useTouchDrag } = await load("editor/database/touch-drag.ts", {}, {
    DataTransfer: class { types = ["text/plain"]; },
    DragEvent: window.MouseEvent,
  }) as unknown as { useTouchDrag(): React.Ref<HTMLDivElement> };
  function Board() {
    return createElement("div", { ref: useTouchDrag(), className: "db-root" },
      ...["start", "middle", "end"].map(id => createElement("div", { key: id, id, draggable: true, "data-card": "" })));
  }
  await act(() => root.render(createElement(Board)));
  const cards = [...main.querySelectorAll("[data-card]")];
  const drops: string[] = [];
  document.elementFromPoint = x => cards[x];
  main.addEventListener("drop", e => drops.push((e.target as Element).id));
  const touch = (type: string, clientX: number) => {
    const touches = [{ clientX, clientY: 0 }];
    cards[0].dispatchEvent(Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches: touches }));
  };
  touch("touchstart", 0);
  hold();
  touch("touchmove", 1);
  assert.equal(frames.size, 1);
  touch("touchend", 2);
  assert.deepEqual(drops, ["end"]);
  assert.equal(frames.size, 0);
  assert.equal(document.querySelector(".db-drag"), null);
});

for (const kind of ["row", "col"] as const) {
  test(`Notebook ${kind} drag measures 500 lines once, paints once and commits the final gap`, async t => {
    const { window, root, load, document, frames, frame } = await setup(t);
    const row = kind === "row";
    const wrapper = document.createElement("div");
    wrapper.className = "tableWrapper";
    const table = document.createElement("table");
    wrapper.append(table);
    document.body.append(wrapper);
    const lines = Array.from({ length: 500 }, () => row ? table.insertRow() : (table.rows[0] ?? table.insertRow()).insertCell());
    if (row) table.rows[0].insertCell();
    let reads = 0, offset = 0;
    lines.forEach((line, i) => {
      line.getBoundingClientRect = () => {
        reads++;
        return new window.DOMRect(row ? 0 : i * 30 - offset, row ? i * 30 - offset : 0, 30, 30);
      };
    });
    table.getBoundingClientRect = () => new window.DOMRect(row ? 0 : -offset, row ? -offset : 0, row ? 30 : 15000, row ? 15000 : 30);
    const commands: number[] = [];
    const move = ({ to }: { to: number }) => () => commands.push(to);
    const editor = {
      isEditable: true, on() {}, off() {}, commands: { focus() {} },
      view: { dom: table, posAtDOM: () => 0, dispatch() {} },
      state: {
        doc: { nodeAt: () => ({ type: { name: "table" } }), resolve: () => ({ depth: 1, node: () => ({ type: { name: "table" } }), before: () => 0 }) },
        tr: { setSelection() {} },
      },
    };
    const { TableControls } = await load("editor/note-table-ui.tsx", {
      moveTableRow: move, moveTableColumn: move, TextSelection: { near() {} },
      TableMap: { get: () => ({ height: row ? 500 : 1, width: row ? 1 : 500, map: [0] }) },
    });
    let paints = 0;
    await act(() => root.render(createElement(Profiler, { id: kind, onRender: () => { paints++; } },
      createElement(TableControls as ComponentType<{ editor: object }>, { editor }))));
    table.dispatchEvent(new window.MouseEvent("mousemove", { bubbles: true, clientX: 1, clientY: 1 }));
    await frame();
    const grip = document.querySelector(".note-tbl-grip.is-" + kind)!;
    const pointer = (type: string, value: number) => {
      grip.dispatchEvent(new window.PointerEvent(type, { bubbles: true, button: 0, clientX: value, clientY: value }));
    };
    reads = 0;
    await act(() => pointer("pointerdown", 1));
    assert.equal(reads, 500);
    paints = 0;
    for (let i = 1; i <= 10; i++) await act(() => pointer("pointermove", i * 30));
    assert.equal(document.querySelector(".note-tbl-mark"), null);
    assert.equal(frames.size, 1);
    await frame();
    assert.equal(paints, 1);
    const mark = document.querySelector<HTMLElement>(".note-tbl-mark")!;
    assert.equal(row ? mark.style.top : mark.style.left, "298.5px");
    assert.equal(reads, 500);
    offset = 90;
    wrapper.dispatchEvent(new window.Event("scroll"));
    pointer("pointermove", 330);
    await act(() => pointer("pointerup", 600));
    assert.deepEqual(commands, [22]);
    assert.equal(reads, 500);
    assert.equal(frames.size, 0);
  });
}

// Run the actual clock declarations with React's effects, instrumenting each setter separately.
const clocks = [
  ["pages/calendar/index", "const [clockKey,", "const todayKey =", 30000],
  ["pages/calendar/time-grid", "const [now,", "// Auto-scroll", 30000],
  ["pages/calendar/month-view", "const [nowMs,", "const weeks =", 60000],
  ["pages/calendar/agenda-view", "const [nowMs,", "const weekEnd =", 60000],
  ["pages/deck/status", "const [now, setNow]", "const ms = new Date(deadline)", 30000],
  ["pages/study/study-header", "const [elapsedSec,", "return (\n    <span", 500],
  ["components/note-share", "const [now, setNow] = useState(Date.now)", "return now;", 30000],
  ["components/profile-header", "const [now, setNow]", "// A small pop", 30000],
  ["components/minimi", "const [hover, setHover]", "// Resize mode", 2600],
  ["components/agent/message-list", "const [now, setNow]", "useEffect(() => {\n    if (!open) return;", 1000],
] as const;

test("all ten presentation clocks stop when hidden, catch up on visibility and release their timers", async t => {
  const { root, window, document } = await setup(t);
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 1000 });
  const intervals = new Set<ReturnType<typeof setInterval>>();
  const start = setInterval, stop = clearInterval;
  let ticks = 0;
  const schedule = (fn: () => void, ms: number) => {
    const timer = start(() => { ticks++; fn(); }, ms);
    intervals.add(timer);
    return timer;
  };
  const cancel = (timer: ReturnType<typeof setInterval>) => { intervals.delete(timer); stop(timer); };
  Object.assign(window, { setInterval: schedule, clearInterval: cancel });
  const changes = clocks.map(() => [] as unknown[]);
  const effects = clocks.map(([path, from, to, ms], index) => {
    const file = source(path);
    const begin = file.indexOf(from), end = file.indexOf(to, begin);
    assert.ok(begin >= 0 && end > begin, path);
    const set = (value: unknown) => changes[index].push(typeof value === "function" ? value(0) : value);
    const bindings = {
      useState: () => [0, set], useEffect, useMemo: (fn: () => unknown) => fn(), useRef, useVisibleInterval, setInterval: schedule, clearInterval: cancel,
      active: true, resetKey: "study", shownAt: { current: 1000 }, dayKey: (d: Date | number) => (d instanceof Date ? d.getTime() : d), calendarClockKey: (d: Date) => d.getTime(), ms,
      setPage: set, holiday: false, tasks: [{}], open: true, syncStatus: async () => null, STATUS_EVENT: "sync", setLastSync() {},
    };
    const { code: js, errors } = transformSync(path + ".tsx", file.slice(begin, end), { lang: "tsx" });
    assert.deepEqual(errors, [], path);
    return Function(...Object.keys(bindings), "return () => {" + js + "}")(...Object.values(bindings));
  });
  function Clocks() {
    for (const effect of effects) effect();
    return null;
  }
  const visible = (value: boolean) => act(() => {
    Object.defineProperty(document, "hidden", { value: !value, configurable: true });
    document.dispatchEvent(new window.Event("visibilitychange"));
  });
  await act(async () => root.render(createElement(Clocks)));
  assert.equal(intervals.size, 10);
  await visible(false);
  changes.forEach(values => { values.length = 0; });
  await act(() => {
    t.mock.timers.tick(10 * 60000);
    window.dispatchEvent(new window.Event("focus"));
  });
  assert.equal(ticks, 0);
  assert.equal(intervals.size, 0);
  assert.equal(changes.flat().length, 0);
  await visible(true);
  assert.equal(intervals.size, 10);
  clocks.forEach(([path], index) => {
    const values = changes[index].map(v => v instanceof Date ? v.getTime() : v);
    assert.deepEqual(values, [path.includes("study") ? 600 : path.includes("minimi") ? true : Date.now()], path);
  });
  await act(() => t.mock.timers.tick(60000));
  clocks.forEach(([path, , , ms], index) => assert.equal(changes[index].length, 1 + Math.floor(60000 / ms), path));
  await act(() => root.render(null));
  await visible(false);
  await visible(true);
  assert.equal(intervals.size, 0);
});
