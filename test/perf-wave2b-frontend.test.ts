import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { transformSync } from "rolldown/experimental";
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "vite";
import config, { collectPrecacheAssets } from "../src/browser/vite.config.ts";

const CSS_BUDGET = 860_000;

test("browser boot keeps storage recovery separate and the application graph small and precached", async (t) => {
  const env = process.env.NODE_ENV;
  t.after(() => {
    if (env === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = env;
  });
  const result = await build({
    ...config, configFile: false, logLevel: "error",
    build: { ...config.build, write: false },
    // The isolated worker's card-frame assets are generated separately by build:browser.
    worker: { ...config.worker, plugins: () => [{
      name: "frame-strings",
      enforce: "pre",
      resolveId(id) {
        if (id === "./gen/frame-runtime.js?raw" || id === "./gen/frame.css?raw" || id === "./gen/katex-fonts.css?raw") return "\0frame-asset";
      },
      load(id) {
        if (id === "\0frame-asset") return 'export default ""';
      },
    }] },
  });
  assert.ok(!Array.isArray(result) && "output" in result);
  const chunks = result.output.filter((c) => c.type === "chunk");
  const byName = new Map(chunks.map((c) => [c.fileName, c]));
  const entry = (suffix: string) => {
    const chunk = chunks.find((c) => c.facadeModuleId?.replaceAll("\\", "/").endsWith(suffix));
    assert.ok(chunk, suffix);
    return chunk;
  };
  const boot = entry("/browser/index.html");
  const app = entry("/web/src/main.tsx");
  const graph = (...roots: typeof chunks) => {
    const seen = new Set(roots);
    for (const chunk of seen) for (const name of chunk.imports) {
      const dep = byName.get(name);
      assert.ok(dep, name);
      seen.add(dep);
    }
    return [...seen];
  };
  const modules = (list: typeof chunks) => list.flatMap((c) => c.moduleIds).map((id) => id.replaceAll("\\", "/"));
  for (const id of modules(chunks)) assert.doesNotMatch(id, /\/@xterm\/|terminal-panel\.tsx/);
  for (const item of result.output) {
    if (!/\.m?js$/.test(item.fileName)) continue;
    const js = item.type === "chunk" ? item.code : Buffer.from(item.source).toString();
    const hits = js.match(/data-etudex-terminal|etudex-terminal-slot|["'`]terminal\./g);
    assert.equal(hits?.length ?? 0, 0, item.fileName + " " + hits?.slice(0, 3));
  }
  const bootstrap = graph(boot);
  for (const id of modules(bootstrap)) assert.doesNotMatch(id, /\/web\/src\/|\/node_modules\/react(-dom)?\//);
  for (const chunk of chunks.filter((c) => c.facadeModuleId?.endsWith("showcase.pack.json?raw"))) {
    for (const id of modules(graph(chunk))) assert.doesNotMatch(id, /\/browser\/harness\.ts$/);
  }
  assert.ok(bootstrap.some((c) => c.dynamicImports.includes(app.fileName)));
  const initial = graph(boot, app);
  const bytes = initial.reduce((sum, c) => sum + Buffer.byteLength(c.code), 0);
  t.diagnostic(`${initial.length} initial chunks, ${bytes} bytes, ${bootstrap.length} bootstrap chunks`);
  assert.ok(initial.length <= 15, String(initial.length));
  // Shell budget: about 4% over what it takes now (1_539_481). Something heavier belongs in a lazy chunk.
  assert.ok(bytes < 1_600_000, String(bytes));
  for (const id of modules(initial)) {
    assert.doesNotMatch(id, /\/(?:@excalidraw|pdfjs-dist|@?codemirror|@tiptap|manim-web|@?shiki)\/|\/manim-runtime\.js|\/(?:lecture|lecture-capture|note-audio)\.tsx?$/);
  }
  const precache = collectPrecacheAssets(Object.fromEntries(result.output.map((c) => [c.fileName, c])), "/app");
  const css = initial.flatMap((c) => [...(c.viteMetadata?.importedCss ?? [])]);
  assert.ok(css.length && css.every((name) => bootstrap.some((c) => c.code.includes(name))));
  for (const name of [...initial.map((c) => c.fileName), ...css]) assert.ok(precache.includes("/app/" + name), name);
  // Whatever the shell can open has to open offline. Interface languages have their own cache (sw.js), and the guided
  // tour's 1 MB sample deck is only fetched after the person agrees to add it.
  const notPrecached = [/\/i18n\/locales\/[\w-]+\.json$/, /\/examples\/showcase\.pack\.json\?raw$/];
  // The bootstrap's own imports are for the phone apps, which carry every file with them.
  const shell = initial.filter((c) => !bootstrap.includes(c));
  const lazy = new Set(shell.flatMap((c) => c.dynamicImports));
  const missing = [...lazy].filter((name) => {
    const source = byName.get(name)?.facadeModuleId?.replaceAll("\\", "/") ?? name;
    return !precache.includes("/app/" + name) && !notPrecached.some((ok) => ok.test(source));
  }).map((name) => byName.get(name)?.facadeModuleId ?? name);
  assert.deepEqual(missing, []);
  for (const file of ["decks", "deck-finder-panel", "app-context-menu", "chat-sidebar", "onboarding-tour", "feedback-form", "golden-ticket", "ai-consent", "phone-decks-sheets", "note-graph", "minimi-chat"]) {
    const chunk = entry(`/${file}.tsx`);
    assert.ok(!initial.includes(chunk), `${file} is back in the first load`);
    for (const c of graph(chunk)) for (const name of [c.fileName, ...(c.viteMetadata?.importedCss ?? [])]) assert.ok(precache.includes("/app/" + name), name);
  }
  // The phone's sheets and the full calendar stay out of the first stylesheet; the small month Home shows stays in.
  const styles = result.output.flatMap((c) => c.type === "asset" && css.includes(c.fileName) ? [String(c.source)] : []).join("");
  t.diagnostic(`${Buffer.byteLength(styles)} bytes of initial CSS`);
  assert.ok(Buffer.byteLength(styles) < CSS_BUDGET, String(Buffer.byteLength(styles)));
  assert.doesNotMatch(styles, /\.pdr-options|\.cal-toolbar|\.et-tour-card|\.ob-ticket-card/);
  assert.match(styles, /\.cal-icon-btn:hover/);
  // Deck icons are files the service worker keeps, not text inside the script.
  assert.ok(precache.filter((name) => /\.webp$/.test(name)).length > 70);
});

const source = (file: string, ext = "tsx") => readFileSync(new URL(`../web/src/${file}.${ext}`, import.meta.url), "utf8");
const identity = <T>(x: T) => x;

// Run the production callbacks with controlled requests and state setters.
function evaluate(code: string, bindings: Record<string, unknown>, expression: string) {
  const js = transformSync("screen.tsx", code, { lang: "tsx" }).code;
  return Function("require", ...Object.keys(bindings), js + "\nreturn " + expression)(createRequire(import.meta.url), ...Object.values(bindings));
}

type Row = { cardId: number; itemId: string };
type Batch = { limit: number; offset: number; order: string; reverse: boolean };
function browse(count: number, search: (q: string, opts: Batch) => Promise<{ total: number; rows: Row[] }>) {
  const src = source("pages/browse");
  const query = source("pages/browse/query", "ts"), hook = source("pages/browse/use-browse-search", "ts");
  const constants = query.slice(query.indexOf("const PAGE"), query.indexOf("const DAY")).replaceAll("export ", "");
  const body = hook.slice(hook.indexOf("type SearchRequest"), hook.lastIndexOf("  return {")) + src.slice(src.indexOf("const refresh = useRef"), src.indexOf("// Debounce typing"));
  const state = { rows: [] as Row[], checked: new Set(["removed", "kept"]), cursor: "removed", archived: false };
  let request: Promise<void>;
  const callbacks = evaluate(constants + body, {
    fullQuery: 'deck:"Words" is:new', order: "due", reverse: true, api: { search },
    rows: Array.from({ length: count }), total: count + 200, loadingMore: false,
    useRef: (current: unknown) => ({ current }), useCallback: (fn: (...args: unknown[]) => Promise<void>) => (...args: unknown[]) => request = fn(...args),
    setOnlyArchived: (v: boolean) => state.archived = v, setLibrary: identity, setResultQuery: identity,
    setChecked: (f: (s: Set<string>) => Set<string>) => state.checked = f(state.checked),
    setCursor: (f: (v: string) => string) => state.cursor = f(state.cursor),
    setRows: (rows: Row[] | ((prev: Row[]) => Row[])) => state.rows = typeof rows === "function" ? rows(state.rows) : rows, setTotal: identity, setLoadingMore: identity,
    setError: (err: unknown) => assert.equal(err, null),
  }, "{run, loadMore, refresh: refresh.current}") as {
    run(q?: string, target?: number): Promise<void>;
    loadMore(): Promise<void>;
    refresh(): void;
  };
  return { state, ...callbacks, refresh: () => { callbacks.refresh(); return request; } };
}

test("Browse refresh batches loaded results, preserving order, filters, faces and only visible selections", async () => {
  for (const [count, limits] of [[1000, [1000]], [2500, [1000, 1000, 500]]] as const) {
    const calls: number[] = [];
    const { state, refresh } = browse(count, async (q, { limit, offset, order, reverse }) => {
      assert.equal(q, 'deck:"Words" is:new');
      assert.deepEqual([order, reverse, offset], ["due", true, calls.reduce((a, b) => a + b, 0)]);
      calls.push(limit);
      const rows = Array.from({ length: Math.min(limit, count - offset - 1) }, (_, i) => ({ cardId: i + offset, itemId: "kept" }));
      if (offset === 1000) rows[0].cardId = 999;
      return { total: count - 1, rows };
    });
    await refresh();
    assert.deepEqual(calls, limits);
    assert.equal(state.rows.length, count - 1 - Number(count > 1000));
    assert.equal(state.rows.at(-1)?.cardId, count - 2);
    assert.deepEqual([...state.checked], ["kept"]);
    assert.equal(state.cursor, null);
  }
});

test("Browse opening and pagination stay at 200, navigation cancels a refresh and blank results check archives", async () => {
  const calls: [string, number, number][] = [];
  const old = Promise.withResolvers<{ total: number; rows: Row[] }>();
  const { state, run, loadMore } = browse(200, async (q, { limit, offset }) => {
    calls.push([q, limit, offset]);
    if (q === "old") return old.promise;
    return { total: Number(q === "is:archived"), rows: [] };
  });
  await run("first");
  await loadMore();
  const stale = run("old", 2500);
  await run("");
  old.resolve({ total: 2500, rows: Array(1000).fill({ cardId: 1, itemId: "stale" }) });
  await stale;
  assert.deepEqual(calls, [["first", 200, 0], ['deck:"Words" is:new', 200, 200], ["old", 1000, 0], ["", 200, 0], ["is:archived", 0, undefined]]);
  assert.equal(state.archived, true);
  assert.deepEqual(state.rows, []);
});

const page = (offset: number, length: number) => ({
  total: 1400, rows: Array.from({ length }, (_, i) => ({ cardId: offset + i, itemId: String(offset + i) })),
});

test("Browse keeps Show More to 1,200 rows while a 1,000-row refresh is pending", async () => {
  const first = Promise.withResolvers<ReturnType<typeof page>>();
  const calls: number[][] = [];
  const { state, refresh, loadMore } = browse(1000, async (_, { offset, limit }) => {
    calls.push([offset, limit]);
    return offset ? page(offset, limit) : first.promise;
  });
  state.rows = page(0, 1000).rows;
  const pending = refresh();
  await loadMore();
  assert.deepEqual(calls, [[0, 1000]]);
  first.resolve(page(0, 1000));
  await pending;
  assert.deepEqual(calls, [[0, 1000], [1000, 200]]);
  assert.deepEqual(state.rows, page(0, 1200).rows);
});

test("Browse carries pending pagination into a refresh but resets a new sort to one page", async () => {
  const old = Promise.withResolvers<ReturnType<typeof page>>();
  const calls: number[][] = [];
  const { state, refresh, loadMore, run } = browse(1000, async (_, { offset, limit }) => {
    calls.push([offset, limit]);
    return calls.length === 1 ? old.promise : page(offset, limit);
  });
  const more = loadMore();
  await refresh();
  old.resolve(page(2000, 200));
  await more;
  assert.deepEqual(state.rows, page(0, 1200).rows);
  const reset = run();
  await loadMore();
  await reset;
  assert.deepEqual(calls, [[1000, 200], [0, 1000], [1000, 200], [0, 200]]);
  assert.deepEqual(state.rows, page(0, 200).rows);
});

test("table renders 5,000 selected rows in result order without scanning the selection for each row", () => {
  const src = source("editor/database/table");
  const row = source("editor/database/table/table-row");
  const rows = Array.from({ length: 5000 }, (_, i) => ({ id: String(i) }));
  const selected = rows.map((r) => r.id).reverse();
  selected.includes = () => assert.fail("linear selection scan");
  const noop = () => null;
  const table = evaluate(src.slice(src.indexOf("function Table()")) + row.slice(row.indexOf("export function SubitemAddRow")).replaceAll("export ", ""), {
    useState: () => [selected, noop], useMemo: (make: () => unknown) => make(), useRef: noop,
    useDb: () => ({ props: [{ id: "title" }], result: { rows }, view: {} }),
    dt: identity, Header: noop, AddProperty: noop, Pop: noop, Properties: noop, Ellipsis: noop,
    GridCell: noop, Plus: noop, GripVertical: noop, NewPage: noop, Footer: noop, Bulk: noop,
  }, "Table")();
  const [, body, , bulk] = table.props.children.props.children;
  assert.deepEqual(bulk.props.rows, rows);
  assert.equal(selected[0], "4999");
  const rendered = body.props.children[0];
  assert.equal(rendered.length, 5000);
  for (const row of rendered) {
    assert.equal(row.props["data-selected"], true);
    assert.equal(row.props.children[1].props.children[2].props.checked, true);
  }
});

test("relation cells index each resolved document once, including self links, missing targets and replacements", () => {
  const links = source("editor/database/cell/relation-index", "ts");
  const src = links.slice(links.indexOf("export function rowUrl")) + source("editor/database/cell/value").replace(/^import [^;]*;$/gm, "");
  let reads = 0;
  const rows = Array.from({ length: 5000 }, (_, i) => ({ get id() { reads++; return String(i); }, title: "Row " + i }));
  const db = { rows };
  const related: Record<string, typeof db> = { other: db };
  const index = source("editor/database/index");
  const target = evaluate("", { db, related }, index.match(/target: (.*),/)![1]);
  const value = evaluate(src.slice(0, src.indexOf("export type FieldProps")).replaceAll("export ", ""), {
    useDb: () => ({ db, note: { id: "here" }, target }), dt: identity, withBase: identity,
    isComputed: () => false, strings: identity, rowTitle: (_db: unknown, row: { title: string }) => row.title,
  }, "Value");
  const cell = (databaseId: string) => value({
    p: { type: "relation", id: "link", databaseId }, row: { props: { link: ["4999", "gone"] } },
  }).props.children;
  assert.equal(cell("self")[0].props.href, "/notes?id=here&row=4999");
  assert.equal(cell("other")[0].props.href, "/notes?id=other&row=4999");
  assert.equal(cell("other")[1].props.children, "unavailable");
  assert.equal(reads, rows.length);
  related.other = { rows: [{ id: "4999", title: "Changed" }] };
  assert.equal(cell("other")[0].props.children, "Changed");
  delete related.other;
  assert.equal(cell("other")[0].type, "span");
  assert.equal(cell("other")[0].props.children, "unavailable");
  assert.equal(cell("self")[0].props.children, "Row 4999");
});

test("related databases stop resolving when archived or outside the current sharing space", async () => {
  const src = source("editor/database/index");
  const target = { id: "target", database: { properties: [] }, share: { space: "a" } };
  const note = { id: "owner", database: { properties: [{ type: "relation", databaseId: "target" }] }, share: { space: "a" } };
  const events = new (globalThis.window?.EventTarget ?? EventTarget)();
  let state: unknown;
  let loaded: ReturnType<typeof Promise.withResolvers<void>>;
  let cleanup: (() => void) | undefined;
  const related = evaluate(src.slice(src.indexOf("function useRelated"), src.indexOf("function isBlank")), {
    useState: (initial: unknown) => [state ?? initial, (value: unknown) => { state = value; loaded.resolve(); }],
    useMemo: (make: () => unknown) => make(), useEffect: (start: () => () => void) => { cleanup ??= start(); },
    document: { hidden: false }, window: events, DATABASE_CHANGED: "changed", api: { note: async () => target, notesTreeStamp: async () => ({ stamp: "tree" }) },
    setInterval: () => 0, clearInterval: identity,
  }, "useRelated");
  const change = (patch: object) => events.dispatchEvent(new CustomEvent("changed", { detail: { note: { ...target, ...patch } } }));
  try {
    for (const patch of [{ archived: true }, { share: { space: "b" } }]) {
      loaded = Promise.withResolvers<void>();
      state = undefined;
      related(note);
      await loaded.promise;
      assert.equal(related(note).target, target.database);
      assert.equal(related({ ...note, share: { space: "b" } }).target, undefined);
      change(patch);
      assert.equal(related(note).target, undefined);
      cleanup?.();
      cleanup = undefined;
    }
  } finally {
    cleanup?.();
  }
});

const eventsPath = "../web/src/editor/kanban-events.ts";
const cachePath = "../web/src/pages/notes/note-cache.ts";
const { syncLatestBoard, latestBoard, clearLatestBoard, markBoardSaved, kanbanChanged, retainBoard, saveBoardPatch } = await import(eventsPath);
const { createNoteCache } = await import(cachePath);

function pressure() {
  for (let i = 0; i < 128; i++) syncLatestBoard("board" + i, { cards: {} }, "1");
}

test("Kanban limits 128 clean boards to the most recent 32 and promotes a read", () => {
  clearLatestBoard();
  pressure();
  const retained = Array.from({ length: 128 }, (_, i) => i).filter((i) => latestBoard("board" + i));
  assert.deepEqual(retained, Array.from({ length: 32 }, (_, i) => 96 + i));
  assert.ok(latestBoard("board96"));
  syncLatestBoard("extra", {}, "1");
  assert.equal(latestBoard("board97"), undefined);
  assert.ok(latestBoard("board96"));
});

test("Notebook capacity and folder eviction release only clean inactive snapshots", () => {
  clearLatestBoard();
  const cache = createNoteCache(clearLatestBoard);
  for (const id of ["clean", "draft", "fs:root/f/child"]) {
    syncLatestBoard(id, {}, "1");
    cache.cacheNote({ id, kind: "kanban", board: {} });
  }
  kanbanChanged("draft", { local: true }, "pane");
  for (let i = 0; i < 31; i++) cache.cacheNote({ id: "page" + i, kind: "page" });
  assert.equal(latestBoard("clean"), undefined);
  assert.ok(latestBoard("draft").local);
  cache.evictNote("draft");
  assert.ok(latestBoard("draft").local);
  cache.evictNote("draft", "discard");
  assert.equal(latestBoard("draft"), undefined);
  assert.ok(latestBoard("fs:root/f/child"));
  cache.evictNote("fs:root/f");
  assert.equal(latestBoard("fs:root/f/child"), undefined);
});

test("mounted panes, portals and detached pending writers protect even clean board versions", () => {
  clearLatestBoard();
  const cache = createNoteCache(clearLatestBoard);
  for (const id of ["mounted", "pending"]) syncLatestBoard(id, {}, "1");
  const pane = retainBoard("mounted", () => false);
  const portal = retainBoard("mounted", () => false);
  let pending = true;
  retainBoard("pending", () => pending)();
  pane();
  pressure();
  for (const id of ["mounted", "pending"]) {
    cache.evictNote(id);
    assert.ok(latestBoard(id));
  }
  portal();
  assert.equal(latestBoard("mounted"), undefined);
  pending = false;
  pressure();
  for (const id of ["mounted", "pending"]) assert.equal(latestBoard(id), undefined);
});

test("Kanban eviction respects queued writes, newer edits and stale acknowledgements", async () => {
  clearLatestBoard();
  const id = "shared";
  const first = {}, next = {};
  const gate = Promise.withResolvers<void>();
  syncLatestBoard(id, first, "1");
  const active = saveBoardPatch(id, { board: first }, () => gate.promise);
  const queued = saveBoardPatch(id, { board: first }, () => assert.fail("stale board sent"));
  pressure();
  assert.equal(latestBoard(id), first);
  kanbanChanged(id, next, "portal");
  gate.resolve();
  await active;
  assert.equal(await queued, null);
  assert.equal(markBoardSaved(id, "2", first, first), false);
  pressure();
  assert.equal(latestBoard(id, "2"), next);
  assert.equal(syncLatestBoard(id, first, "1"), false);
  assert.equal(markBoardSaved(id, "3", next, next), true);
  pressure();
  assert.equal(latestBoard(id), undefined);
});

test("a detached portal conflict retains the server snapshot and original draft base until resolved", async () => {
  clearLatestBoard();
  const savePath = "../web/src/lib/local-save.ts";
  const { createEditorWriters } = await import(savePath);
  const id = "conflict";
  const conflict = Object.assign(new Error("conflict"), { status: 409 });
  const writers = createEditorWriters({
    delay: 500,
    save: async () => { throw conflict; },
    error: (err: Error) => assert.equal(err, conflict),
  });
  const portal = source("editor/note-kanban");
  const pending = evaluate(portal.slice(portal.indexOf("function hasBoardWrite"), portal.indexOf("const noLinks")), { writers }, "hasBoardWrite");
  const detach = writers.attach(id, () => assert.fail("unexpected acknowledgement"));
  const release = retainBoard(id, pending);
  const writer = writers.get(id);
  const draft = {}, fresh = {};
  kanbanChanged(id, draft, "portal", { updated: "1" });
  writer.queue("1", () => draft);
  const saving = writer.flush();
  detach();
  release();
  await saving;
  assert.equal(writer.draft.conflict, conflict);
  assert.ok(syncLatestBoard(id, fresh, "2"));
  pressure();
  assert.equal(latestBoard(id), fresh);
  assert.equal(writer.draft.base, "1");
  assert.equal(writer.draft.read(), draft);
  assert.ok(writer.discard(writer.draft));
  pressure();
  assert.equal(latestBoard(id), undefined);
});

test("closing many edited portals trims their snapshots as soon as the final writes settle", async () => {
  clearLatestBoard();
  const savePath = "../web/src/lib/local-save.ts";
  const { createEditorWriters } = await import(savePath);
  const writers = createEditorWriters({
    delay: 500,
    save: async (id: string, board: object) => ({ id, board, updated: "2" }),
    saved: (note: { id: string; board: object; updated: string }) => markBoardSaved(note.id, note.updated, note.board),
    error: assert.fail,
  });
  const src = source("editor/note-kanban");
  const lifecycle = src.slice(src.indexOf("const release = retainBoard"), src.indexOf("}, [flush, id]"));
  const mount = evaluate(src.slice(src.indexOf("function hasBoardWrite"), src.indexOf("const noLinks")) + `
    function attach(id: string) {
      const mounted = { current: true };
      const flush = () => writers.get(id).flush();
      ${lifecycle}
    }`, { writers, retainBoard, window: new EventTarget(), document: new EventTarget(), isLocal: () => true }, "attach");
  const writes = [];
  for (let i = 0; i < 128; i++) {
    const id = String(i);
    const close = mount(id);
    const board = {};
    kanbanChanged(id, board, "portal", { updated: "1" });
    const writer = writers.get(id);
    writer.queue("1", () => board);
    close();
    writes.push(writer.inFlight.current);
  }
  await Promise.all(writes);
  assert.equal(writes.filter((_, i) => latestBoard(String(i))).length, 32);
});
