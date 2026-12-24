import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test, { type TestContext } from "node:test";
import { JSDOM } from "jsdom";
import { rolldown } from "rolldown";
import { collectPrecacheAssets } from "../src/browser/vite.config.ts";
import { inlineAsset } from "../web/vite.config.ts";

// Runs the shell's own modules in a page, with controlled imports, requests, sockets and frames.
const { window } = new JSDOM("<main></main>", { url: "https://example.test/", pretendToBeVisual: true });
const { document } = window;
const main = document.querySelector("main")!;
const never = () => new Promise<never>(() => {});
Object.assign(globalThis, {
  window, document, IS_REACT_ACT_ENVIRONMENT: true, fetch: never,
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
});
window.matchMedia ??= ((media: string) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} })) as never;
for (const key of ["location", "history", "navigator", "localStorage", "sessionStorage", "Element", "HTMLElement", "Node", "Event", "CustomEvent", "KeyboardEvent",
  "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "matchMedia"] as const) {
  Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true });
}
let visibility = "visible";
Object.defineProperty(document, "visibilityState", { get: () => visibility, configurable: true });
Object.defineProperty(document, "hidden", { get: () => visibility === "hidden", configurable: true });

const { act, createElement: h, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const require = createRequire(import.meta.url);
test.after(() => window.close());

const web = fileURLToPath(new URL("../web/src/", import.meta.url));
const file = (base: string) => [base, `${base}.ts`, `${base}.tsx`, `${base}/index.tsx`].find((p) => /\.tsx?$/.test(p) && existsSync(p));

/**
 * A fresh copy of real modules in one bundle. `stubs` replaces modules by source text; a lazy `import("@/x")` asks
 * globalThis.lazyImport, so a test decides when and how it settles.
 */
async function load(entry: string, stubs: Record<string, string> = {}): Promise<any> {
  const bundle = await rolldown({
    input: "\0entry",
    external: /^(react|react-dom)(\/|$)/,
    transform: { jsx: { runtime: "automatic" }, define: { "import.meta.env": "{}", __ETUDE_BROWSER__: "false" } },
    plugins: [{
      name: "test-modules",
      resolveId(id, importer) {
        if (id === "\0entry") return id;
        if (id in stubs) return `\0stub:${id}`;
        if (/\.(css|webp|png|jpe?g|svg|mp3|wav|ogg|woff2)(\?.*)?$/.test(id)) return "\0asset";
        if (id.startsWith("@/")) return file(web + id.slice(2));
        if (id.startsWith(".") && importer && !importer.startsWith("\0")) {
          const path = fileURLToPath(new URL(id, `file://${importer}`));
          const alias = path.startsWith(web) ? `@/${path.slice(web.length).replace(/\.tsx?$/, "")}` : "";
          return alias in stubs ? `\0stub:${alias}` : file(path);
        }
      },
      load(id) {
        if (id === "\0entry") return { code: entry, moduleType: "tsx" };
        if (id === "\0asset") return "export default ''";
        if (id.startsWith("\0stub:")) return { code: stubs[id.slice(6)], moduleType: "tsx" };
      },
      transform(code, id) {
        if (id.startsWith(web)) return code.replace(/\bimport\((["'])(@\/[^"']+)\1\)/g, "globalThis.lazyImport($1$2$1)");
      },
    }],
  });
  try {
    const { output } = await bundle.generate({ format: "cjs", codeSplitting: false });
    const exports = {};
    new Function("exports", "require", output[0].code)(exports, require);
    return exports;
  } finally {
    await bundle.close();
  }
}

function mount(t: TestContext) {
  const root = createRoot(main);
  t.after(async () => { await act(async () => root.unmount()); });
  return (node: any) => act(async () => root.render(node));
}
const find = <T extends HTMLElement>(selector: string) => {
  const el = document.querySelector<T>(selector);
  assert.ok(el, selector);
  return el;
};
const frame = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const send = (type: string, detail?: unknown) => act(async () => void window.dispatchEvent(new window.CustomEvent(type, { detail })));
const press = (key: string, options = {}, target: EventTarget = document.body) => {
  const event = new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options });
  return act(async () => void target.dispatchEvent(event)).then(() => event);
};

type Settle = { path: string; resolve(value: unknown): void; reject(error: Error): void };
/** Every lazy import the shell asks for, in order. */
function lazyImports() {
  const asked: Settle[] = [];
  Object.assign(globalThis, {
    lazyImport: (path: string) => new Promise((resolve, reject) => { asked.push({ path, resolve, reject }); }),
  });
  const last = (path: string) => {
    const hit = asked.findLast((x) => x.path === path);
    assert.ok(hit, `${path} was not requested`);
    return hit;
  };
  return {
    count: (path: string) => asked.filter((x) => x.path === path).length,
    resolve: (path: string, value: unknown) => act(async () => last(path).resolve(value)),
    reject: (path: string) => act(async () => last(path).reject(new Error("offline"))),
  };
}
const quiet = {
  "@/lib/live-reload": "export const recoverStalePage = async () => false",
  "@/lib/telemetry": "export const reportError = (...args) => (globalThis.reported ??= []).push(args)",
  "@/lib/i18n": "export const t = String, fmtNumber = String, translateApiError = String, useI18n = () => ({ t: String, fmtNumber: String })",
  sonner: "export const toast = { error: (text) => (globalThis.toasts ??= []).push(text), success() {} }",
  "@/lib/device": "export const isPhone = () => false",
};
const lazyPages = () => load('export * from "@/lib/lazy-pages"; export * from "@/lib/note-graph-event";', quiet);
/** A pane with something typed in it, beside whatever is being tested. */
function Draft() {
  const [value, setValue] = useState("");
  return h("input", { id: "draft", value, onChange: (e: any) => setValue(e.target.value) });
}
async function type(selector: string, value: string) {
  const el = find<HTMLInputElement>(selector);
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}

// ---------------------------------------------------------------- C1: lazy pieces

test("an optional host that fails to load leaves the open panes alone and opens on the next request", async (t) => {
  const imports = lazyImports();
  Object.assign(globalThis, { toasts: [] });
  const { LazyNoteGraphHost, NOTE_GRAPH_EVENT } = await lazyPages();
  await mount(t)(h("div", null, h(Draft), h(LazyNoteGraphHost, { initialOpen: true })));
  await type("#draft", "unsaved");
  await imports.reject("@/components/note-graph");
  assert.equal(find<HTMLInputElement>("#draft").value, "unsaved");
  assert.equal(document.querySelector("[data-lazy-failure]"), null);
  assert.deepEqual((globalThis as any).toasts, ["shell.errorBoundary.title"]);
  await send(NOTE_GRAPH_EVENT);
  assert.equal(imports.count("@/components/note-graph"), 2);
  await imports.resolve("@/components/note-graph", { NoteGraphHost: () => h("i", { id: "graph" }) });
  find("#graph");
  assert.equal(find<HTMLInputElement>("#draft").value, "unsaved");
});

test("a page that fails to load or to draw says so in its own space and can be tried again", async (t) => {
  const imports = lazyImports();
  const { LazyStatsPage } = await lazyPages();
  await mount(t)(h("div", null, h(Draft), h(LazyStatsPage, {})));
  await type("#draft", "unsaved");
  await imports.reject("@/pages/stats");
  const retry = () => act(async () => [...find("[data-lazy-failure=page]").querySelectorAll("button")].at(-1)!.click());
  await retry();
  let broken = true;
  const consoleError = console.error;
  console.error = () => {};
  t.after(() => { console.error = consoleError; });
  await imports.resolve("@/pages/stats", { StatsPage: () => {
    if (broken) throw new Error("bad data");
    return h("i", { id: "stats" });
  } });
  find("[data-lazy-failure=page]");
  broken = false;
  await retry();
  find("#stats");
  assert.equal(imports.count("@/pages/stats"), 2);
  assert.equal(find<HTMLInputElement>("#draft").value, "unsaved");
});

test("concurrent mounts share one request", async (t) => {
  const imports = lazyImports();
  const { LazyStatsPage, preloadRoute } = await lazyPages();
  preloadRoute("/stats");
  await mount(t)(h("div", null, h(LazyStatsPage, { key: 1 }), h(LazyStatsPage, { key: 2 })));
  assert.equal(imports.count("@/pages/stats"), 1);
});

const finderStubs = {
  ...quiet,
  "@/components/terminal-host": "export const useTerminal = () => null",
  "@/lib/shortcut-blocked": "export const shortcutBlocked = () => false",
};
test("what's typed while the finder loads lands in its box, and a failed load lets go of the keyboard", async (t) => {
  const imports = lazyImports();
  const { DeckFinder } = await load('export * from "@/components/deck-finder"', finderStubs);
  await mount(t)(h(DeckFinder, { enabled: true }));
  const pageKeys: string[] = [];
  const listen = (e: KeyboardEvent) => pageKeys.push(e.key);
  document.body.addEventListener("keydown", listen);
  t.after(() => document.body.removeEventListener("keydown", listen));
  await press("k", { ctrlKey: true });
  await press("a");
  await imports.reject("@/components/deck-finder-panel");
  await press("b");
  assert.deepEqual(pageKeys, ["k", "b"]);
  await press("k", { ctrlKey: true });
  for (const key of ["b", "i", "x", "Backspace", "o"]) await press(key);
  assert.deepEqual(pageKeys, ["k", "b", "k"]);
  await imports.resolve("@/components/deck-finder-panel", { FinderPanel: ({ first }: { first: string }) => h("i", { id: "finder" }, first) });
  assert.equal(find("#finder").textContent, "bio");
  await press("c");
  assert.equal(pageKeys.at(-1), "c");
});

test("a right-click before Etude's menu is loaded opens it once ready, never the browser's", async (t) => {
  const imports = lazyImports();
  const { AppContextMenuHost } = await load('export * from "@/components/app-context-menu-host"', quiet);
  await mount(t)(h("div", null, h("p", { id: "text" }), h(AppContextMenuHost, { path: "/" })));
  const rightClick = async (options = {}, target = find("#text")) => {
    const event = new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 7, clientY: 9, button: 2, ...options });
    await act(async () => void target.dispatchEvent(event));
    return event.defaultPrevented;
  };
  assert.equal(await rightClick({ shiftKey: true }), false);
  assert.equal(await rightClick(), true);
  await imports.reject("@/components/app-context-menu");
  assert.equal(await rightClick(), false, "the browser's menu is the fallback after a failed load");
  assert.equal(await rightClick(), true);
  let first: any;
  await imports.resolve("@/components/app-context-menu", { AppContextMenu: (props: any) => { first = props.first; return null; } });
  assert.deepEqual([first.target.id, first.x, first.y], ["text", 7, 9]);
});

test("feedback opens with the request that made it load", async (t) => {
  const imports = lazyImports();
  const { FeedbackHost, openFeedback } = await load('export * from "@/components/feedback-dialog"', quiet);
  await mount(t)(h(FeedbackHost));
  assert.equal(imports.count("@/components/feedback-form"), 0);
  await act(async () => openFeedback({ kind: "idea" }));
  await imports.resolve("@/components/feedback-form", { FeedbackDialog: ({ open, req }: any) => h("i", { id: "feedback" }, `${open} ${req.kind}`) });
  assert.equal(find("#feedback").textContent, "true idea");
});

// ---------------------------------------------------------------- C2: realtime

class FakeSocket {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  static all: FakeSocket[] = [];
  readyState = 0;
  onopen: any = null; onclose: any = null; onmessage: any = null; onerror: any = null;
  listeners: [string, (event: unknown) => void][] = [];
  addEventListener(type: string, fn: (event: unknown) => void) { this.listeners.push([type, fn]); }
  removeEventListener(type: string, fn: unknown) { this.listeners = this.listeners.filter(([t, f]) => t !== type || f !== fn); }
  constructor() { FakeSocket.all.push(this); }
  send() {}
  open() { this.readyState = 1; this.emit("open"); }
  // A browser reports the close later; a page on its way into the back/forward cache may not hear it at all.
  close() { this.readyState = 2; }
  emit(type: string) {
    (this as any)[`on${type}`]?.({ type });
    for (const [t, fn] of this.listeners) if (t === type) fn({ type });
  }
}
const shown = (persisted: boolean) => window.dispatchEvent(Object.assign(new window.Event("pageshow"), { persisted }));

for (const ending of ["pagehide", "close"]) {
  test(`a ${ending} tells turns and state listeners the connection is gone, once`, async (t) => {
    Object.defineProperty(globalThis, "WebSocket", { value: FakeSocket, configurable: true, writable: true });
    FakeSocket.all = [];
    const rt = await load('export * from "@/lib/realtime"', { "@/lib/transport": "export const isLocal = () => false, apiToken = () => '', etudeFetch = () => new Promise(() => {})" });
    const states: boolean[] = [], ends: string[] = [];
    const off = rt.onRealtimeState((on: boolean) => states.push(on));
    t.after(() => { off(); window.dispatchEvent(new window.Event("pagehide")); });
    rt.connectRealtime();
    FakeSocket.all[0].open();
    states.length = 0;
    void rt.subscribeTurn("turn", {}, () => {}).then((reason: string) => ends.push(reason));
    await Promise.resolve();
    if (ending === "pagehide") window.dispatchEvent(new window.Event("pagehide"));
    FakeSocket.all[0].readyState = 3;
    FakeSocket.all[0].emit("close");
    await Promise.resolve();
    assert.deepEqual(ends, ["disconnected"]);
    assert.deepEqual(states, [false]);
    assert.equal(rt.isRealtimeConnected(), false);
    if (ending === "close") return;
    // Only the state listener is left, and that's enough to come back.
    shown(true);
    assert.equal(FakeSocket.all.length, 2);
    FakeSocket.all[1].open();
    assert.deepEqual(states, [false, true]);
  });
}

// ---------------------------------------------------------------- C3: card preferences

test("card preferences are asked for again after a failure or a sync, and stay bounded", async () => {
  const asked: string[] = [];
  let fail = true;
  Object.assign(globalThis, { typePrefs: async (type: string) => {
    asked.push(type);
    if (fail) throw new Error("offline");
    return { type };
  } });
  const source = readFileSync(`${web}components/card-frame.tsx`, "utf8");
  const start = source.indexOf("const PREF_CACHE_MAX"), end = source.indexOf("// Local (serverless) frame HTML cache");
  assert.ok(start > 0 && end > start);
  const { prefsFor } = await load(`
    import { SYNC_RECEIVED_EVENT } from "@/lib/sync";
    import { safeDecodeURIComponent } from "@/lib/http";
    const api = { typePrefs: globalThis.typePrefs };
    ${source.slice(start, end)}
    export { prefsFor };`);
  assert.deepEqual(await prefsFor("a"), {});
  fail = false;
  assert.deepEqual(await prefsFor("a"), { type: "a" });
  await prefsFor("a");
  assert.deepEqual(asked, ["a", "a"]);
  window.dispatchEvent(new window.Event("etude:sync-received"));
  await prefsFor("a");
  assert.equal(asked.length, 3);
  for (let i = 0; i < 63; i++) await prefsFor(`t${i}`);
  await prefsFor("a");
  await prefsFor("one-more");
  asked.length = 0;
  await prefsFor("a");
  assert.deepEqual(asked, [], "a used entry stays");
  await prefsFor("t0");
  assert.deepEqual(asked, ["t0"], "the least recently used one went");
});

// ---------------------------------------------------------------- C4, C5: sync status

type Status = Record<string, unknown>;
function statusServer() {
  const reads: { answer(status: Status): Promise<void> }[] = [];
  Object.assign(globalThis, { etudeFetch: (url: string) => {
    if (!url.endsWith("/status")) return never();
    return new Promise((resolve) => reads.push({ answer: (status) => act(async () => resolve({ ok: true, json: async () => status })) }));
  } });
  return reads;
}
const syncStubs = {
  "@/lib/transport": "export const etudeFetch = (...args) => globalThis.etudeFetch(...args), isLocal = () => false",
  "@/lib/agent-profiles": "export const profilesApi = { load: async () => {} }",
  "@/lib/avatar": "export const loadAvatar = () => {}",
  "@/lib/fun": "export const loadFunMode = () => {}",
  "@/lib/holiday": "export const loadHoliday = () => {}",
  "@/lib/minimi-face": "export const loadMinimiFace = () => {}",
  "@/lib/theme": "export const refreshTheme = () => {}",
  "@/lib/router": "export const useLocation = () => ({ path: globalThis.path ?? '/' })",
  "@/lib/account": "export const ACCOUNT_EVENT = 'etude:account'",
};

test("an older status answer never replaces a newer one, and every reader shares one request", async (t) => {
  const reads = statusServer();
  const store = await load('export * from "@/lib/sync-status-store"; export { shareStatus } from "@/lib/sync"', syncStubs);
  const Reader = () => h("i", null, String(store.useSyncStatus((s: any) => s?.error ?? null)));
  await mount(t)(h("div", null, h(Reader), h(Reader)));
  assert.equal(reads.length, 1);
  await act(async () => void store.refreshSyncStatus(true));
  await reads[1].answer({ configured: true, error: "new" });
  await reads[0].answer({ configured: true, error: "old" });
  assert.equal(main.textContent, "newnew");
  await act(async () => void store.refreshSyncStatus(true));
  await act(async () => store.shareStatus({ configured: true, error: "event" }));
  await reads[2].answer({ configured: true, error: "late" });
  assert.equal(main.textContent, "eventevent");
});

test("media reads never overlap, slow down while hidden and catch up on waking", async (t) => {
  const { pollMedia } = await load('export { pollMedia } from "@/components/sync-coordinator"', syncStubs);
  t.after(() => { visibility = "visible"; });
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  let reads = 0;
  let gate = Promise.withResolvers<void>();
  const stop = pollMedia(() => { reads++; return gate.promise; });
  const finish = async () => { gate.resolve(); gate = Promise.withResolvers<void>(); for (let i = 0; i < 5; i++) await Promise.resolve(); };
  t.mock.timers.tick(2_000);
  t.mock.timers.tick(20_000);
  assert.equal(reads, 1, "a slow answer holds the next read back");
  visibility = "hidden";
  await finish();
  t.mock.timers.tick(14_000);
  assert.equal(reads, 1);
  t.mock.timers.tick(1_000);
  assert.equal(reads, 2, "a hidden window still reads, so files are still announced");
  await finish();
  visibility = "visible";
  document.dispatchEvent(new window.Event("visibilitychange"));
  assert.equal(reads, 3);
  stop();
  await finish();
  t.mock.timers.tick(60_000);
  assert.equal(reads, 3);
});

test("sync news reaches the app without re-rendering it for media, and announces files and changes", async (t) => {
  const reads = statusServer();
  const { SyncCoordinator } = await load('export { SyncCoordinator } from "@/components/sync-coordinator"', syncStubs);
  let renders = 0, remote = 0, media = 0;
  const onMedia = () => media++;
  window.addEventListener("etude:media", onMedia);
  t.after(() => window.removeEventListener("etude:media", onMedia));
  const App = () => { renders++; return h(SyncCoordinator, { onRemoteData: () => remote++ }); };
  await mount(t)(h(App));
  assert.equal(main.innerHTML, "");
  await reads[0].answer({ configured: true, received: 5, media: { active: false, received: 2 } });
  assert.deepEqual([remote, media], [0, 0], "the first read is only where counting starts");
  await send("etude:sync-status", { configured: true, received: 5, media: { active: true, received: 2 } });
  await send("etude:sync-status", { configured: true, received: 6, media: { active: true, received: 3 } });
  await send("etude:sync-status", { configured: true, received: 6, media: { active: false, received: 3 } });
  assert.deepEqual([remote, media, renders], [1, 2, 1]);
  (globalThis as any).path = "/study";
  t.after(() => { delete (globalThis as any).path; });
});

// ---------------------------------------------------------------- P1-2: open work survives a refresh

test("a background change keeps what's typed on Calendar, Library and Study, and refreshes in place", async (t) => {
  const { ScreenDataKey, screenKey, useScreenRefresh } = await load('export * from "@/lib/screen-refresh"');
  let refreshes = 0;
  const Screen = () => { useScreenRefresh(() => refreshes++); return h(Draft); };
  const render = mount(t);
  const show = (path: string, revision: number) =>
    render(h(ScreenDataKey.Provider, { key: path, value: revision }, h(Screen, { key: screenKey(path, revision) })));
  for (const path of ["/calendar", "/agenda", "/", "/decks", "/study"]) {
    refreshes = 0;
    await show(path, 0);
    await type("#draft", "unsaved");
    await show(path, 1);
    assert.equal(find<HTMLInputElement>("#draft").value, "unsaved", path);
    assert.equal(refreshes, 1, path);
  }
  assert.notEqual(screenKey("/stats", 0), screenKey("/stats", 1));
});

// ---------------------------------------------------------------- C6 and small shell fixes

test("a request during a running load gets exactly one more after it", async () => {
  const { coalesceLoad } = await import("../web/src/lib/coalesce-load.ts");
  const runs: PromiseWithResolvers<void>[] = [];
  const load = coalesceLoad(() => { const run = Promise.withResolvers<void>(); runs.push(run); return run.promise; });
  const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  load(); load(); load();
  assert.equal(runs.length, 1);
  runs[0].reject(new Error("offline"));
  await flush();
  assert.equal(runs.length, 2);
  load();
  load.stop();
  runs[1].resolve();
  await flush();
  assert.equal(runs.length, 2);
});

test("drop positions measured once agree with measuring every row again, at any scroll", async () => {
  const { rowBelow, rowMiddles } = await import("../web/src/lib/drag-rows.ts");
  const heights = [36, 12, 36, 60, 36];
  const at = (scroll: number) => heights.map((height, i) => ({
    key: String(i), rect: { top: 50 + heights.slice(0, i).reduce((a, b) => a + b, 0) - scroll, height },
  }));
  const once = rowMiddles(at(10), 10);
  for (const scroll of [0, 10, 75]) for (let y = 0; y < 300; y += 3) {
    const naive = at(scroll).find(({ rect }) => y < rect.top + rect.height / 2)?.key ?? null;
    assert.equal(rowBelow(once, y, scroll), naive);
  }
});

test("the drag ghost follows the pointer without rendering again", async (t) => {
  const { SidebarDragGhost } = await load('export * from "@/components/sidebar-drag-ghost"');
  const ref = { current: null as null | { move(top: number): void } };
  let renders = 0;
  const Icon = () => { renders++; return h("i", { id: "icon" }); };
  await mount(t)(h(SidebarDragGhost, { ref, left: 4, top: 20.4, width: 36, kind: "route" }, h(Icon)));
  const ghost = find("#icon").parentElement!;
  assert.equal(ghost.style.transform, "translate3d(0, 20px, 0)");
  ref.current!.move(81);
  assert.equal(ghost.style.transform, "translate3d(0, 81px, 0)");
  assert.equal(renders, 1);
});

test("a web tab's bar only renders for its own page", async (t) => {
  const { webTabs, useWebTab } = await load('export * from "@/lib/web-tabs"', { "@/lib/i18n": quiet["@/lib/i18n"] });
  const [a, b] = [webTabs.create("https://a.test/"), webTabs.create("https://b.test/")];
  let renders = 0;
  const Bar = () => { renders++; return useWebTab(a)?.title ?? "gone"; };
  await mount(t)(h(Bar));
  await act(async () => webTabs.set(b, { title: "Other" }));
  assert.equal(renders, 1);
  await act(async () => webTabs.set(a, { title: "Mine" }));
  assert.equal(main.textContent, "Mine");
  await act(async () => webTabs.keep(new Set([b])));
  assert.equal(main.textContent, "gone");
});

test("offline install keeps the shell's lazy pieces and deck icons as files", () => {
  const chunk = (name: string) => ({ type: "chunk", fileName: `assets/${name}.js`, facadeModuleId: `/repo/web/src/${name}.tsx`, viteMetadata: { importedCss: new Set([`assets/${name}.css`]) } });
  const names = ["pages/decks", "components/note-graph", "components/minimi-chat", "components/deck-finder-panel", "components/app-context-menu", "components/chat-sidebar",
    "components/onboarding-tour", "components/feedback-form", "components/golden-ticket", "components/ai-consent", "components/phone-decks-sheets"];
  const icon = { type: "asset", fileName: "assets/leaf.webp", originalFileNames: ["../../web/src/assets/deck-icons/leaf.webp"] };
  const list = collectPrecacheAssets(Object.fromEntries([...names.map(chunk), icon].map((item) => [item.fileName, item])), "/app");
  for (const name of names) for (const ext of ["js", "css"]) assert.ok(list.includes(`/app/assets/${name}.${ext}`), name);
  assert.ok(list.includes("/app/assets/leaf.webp"));
  assert.equal(inlineAsset("/repo/web/src/assets/deck-icons/leaf.webp"), false);
  assert.equal(inlineAsset("C:\\repo\\web\\src\\assets\\deck-icons\\leaf.webp"), false);
  assert.equal(inlineAsset("/repo/web/src/assets/other.webp"), undefined);
});

test("the small month's own rules load with Home and none are left behind in the calendar's sheet", () => {
  const css = (name: string) => readFileSync(`${web}pages/calendar/${name}.css`, "utf8");
  const selectors = (sheet: string) => [...sheet.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]+)\{/g)].flatMap((m) => m[1].split(/,(?![^(]*\))/).map((s) => s.trim()));
  const calendar = selectors(css("calendar")), mini = selectors(css("mini-month"));
  for (const rule of [".cal-icon-btn", ".cal-icon-btn:hover", '.cal-icon-btn[data-active="true"]', ".cal-tabular", ".cal-mini-day", ".cal-mini-dot", 'html:not(.dark) .cal-mini-day[data-outside="true"]']) {
    assert.ok(mini.includes(rule), rule);
    assert.ok(!calendar.includes(rule), rule);
  }
  // Same weight as the calendar's own day rule, so it has to come after it.
  const week = calendar.indexOf('.cal-mini-day[data-in-week="true"]');
  assert.ok(week > calendar.indexOf(":is(.cal-shell, .cal-phone-sheet) .cal-mini-day"));
  assert.ok(!mini.includes('.cal-mini-day[data-in-week="true"]'));
  assert.match(readFileSync(`${web}components/home-calendar.tsx`, "utf8"), /import "@\/pages\/calendar\/mini-month\.css"/);
});
