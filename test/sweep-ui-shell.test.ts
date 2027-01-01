import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test, { type TestContext } from "node:test";
import { JSDOM } from "jsdom";
import { rolldown } from "rolldown";
import * as itemEdit from "../src/core/item-edit.ts";

// Mount the actual screens with controlled requests, frames and geometry.
const { window } = new JSDOM("<main></main>", { url: "https://example.test/", pretendToBeVisual: true });
const { document } = window;
const main = document.querySelector("main")!;
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true, innerHeight: 844,
  ResizeObserver: class { observe() {} disconnect() {} } });
for (const key of ["location", "localStorage", "sessionStorage", "Element", "HTMLElement", "SVGElement", "Event", "CustomEvent",
  "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"] as const) {
  Object.defineProperty(globalThis, key, { value: window[key], configurable: true });
}
window.scrollTo = () => {};
const { act, createElement: h } = await import("react");
const { createRoot } = await import("react-dom/client");
const require = createRequire(import.meta.url);
const noop = () => undefined;
const children = (props: { children: unknown }) => props.children;
const common = {
  cn: (...parts: string[]) => parts.filter(Boolean).join(" "),
  t: String, fmtNumber: String, fmtDate: String, fmtFixed: String,
  useI18n: () => ({ t: String, fmtNumber: String }),
  useDeckCoverShape: () => ["square", noop] as const,
  usePresence: (open: boolean) => ({ mounted: open }), useRetainedValue: (v: unknown) => v, EXIT_MS: {},
  toast: Object.assign(noop, { error: noop, success: noop }), Button: "button", Input: "input", Page: children,
  PageTitle: "h1",
  Action: ({ icon: _icon, ...props }: Record<string, unknown>) => h("button", props),
  SearchField: ({ containerClassName, clear: _clear, shortcut: _shortcut, ...props }: Record<string, unknown>) =>
    h("div", { className: containerClassName }, h("input", { ...props, type: "search" })),
};

const web = fileURLToPath(new URL("../web/src/", import.meta.url));
// Parts split out of a screen or the API client run for real; everything else is mocked.
const PARTS = /(?:^|\/)(?:lib\/api\/|components\/sidebar\/|pages\/(?:settings|market|browse)\/|lib\/market-helpers(?:\.ts)?$)/;

async function load(file: string, mocks: Record<string, unknown> = {}, expose = "") {
  const input = path.join(web, file);
  const inWeb = (id: string, importer: string) =>
    path.relative(web, id.startsWith("@/") ? path.join(web, id.slice(2)) : path.resolve(path.dirname(importer), id)).replaceAll("\\", "/");
  const bundle = await rolldown({
    input,
    resolve: { alias: { "@": web } },
    external: (id, importer) => !!importer && !path.isAbsolute(id) && !(/^(?:@\/|\.)/.test(id) && PARTS.test(inWeb(id, importer))),
    transform: { jsx: { runtime: "automatic" } },
    plugins: expose ? [{ name: "test-entry", transform: (code, id) => path.resolve(id) === input ? code + "\nexport { " + expose + " };" : null }] : [],
  });
  try {
    const { output } = await bundle.generate({ format: "cjs" });
    const exports: Record<string, any> = {};
    const stubs: Record<string, unknown> = { ...common, ...mocks };
    const deps = new Proxy(stubs, { get: (obj, key: string) => key in obj ? obj[key] : noop });
    new Function("exports", "require", output[0].code)(exports, (id: string) => id.startsWith("react") ? require(id) : deps);
    return exports;
  } finally {
    await bundle.close();
  }
}

function mount(t: TestContext) {
  const root = createRoot(main);
  t.after(async () => { await act(() => root.unmount()); });
  return (component: any, props = {}) => act(async () => root.render(h(component, props)));
}
const find = (selector: string) => {
  const el = main.querySelector<HTMLElement>(selector);
  assert.ok(el, selector);
  return el;
};
const click = (selector: string) => act(async () => find(selector).click());
const press = (key: string, target: Element = document.body, options = {}) => act(async () => {
  target.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }));
});
const tick = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
test.after(() => window.close());

test("the pages command operates the live dock and leaves an unrelated drawer alone", async () => {
  const slot = await import("../web/src/lib/sidebar-slot.ts");
  slot.setDockedDrawer("agents");
  slot.setNotesPagesOpen(false);
  assert.equal(slot.getDockedDrawer(), "agents");
  slot.setNotesPagesOpen(true);
  slot.setNotesPagesOpen(true);
  assert.equal(slot.getDockedDrawer(), "notes");
  slot.setNotesPagesOpen(false);
  assert.equal(slot.getDockedDrawer(), null);
});

test("sidebar shortcuts respect inputs, composition, open dialogs and keyboard layout", async () => {
  const { sidebarShortcut } = await import("../web/src/lib/shortcut-blocked.ts");
  main.innerHTML = "<aside data-shell-sidebar></aside><input>";
  const shortcut = (options = {}) => sidebarShortcut(new window.KeyboardEvent("keydown", { key: "[", ctrlKey: true, ...options }));
  assert.equal(shortcut(), "rail");
  assert.equal(shortcut({ isComposing: true }), null);
  assert.equal(shortcut({ ctrlKey: false, key: "ü", code: "BracketLeft" }), null);
  find("input").focus();
  assert.equal(shortcut(), null);
  find("input").blur();
  main.insertAdjacentHTML("beforeend", "<div role=dialog></div>");
  assert.equal(shortcut(), null);
  main.replaceChildren();
});

test("useSidebar locks desktop mode to the 52px Studio Rail or hidden", async (t) => {
  const { sidebarShortcut } = await import("../web/src/lib/shortcut-blocked.ts");
  localStorage.setItem("etude.sidebar.mode", "open");
  t.after(() => localStorage.removeItem("etude.sidebar.mode"));
  const { useSidebar } = await load("app/use-sidebar-mode.ts", {
    sidebarShortcut,
    tabShortcut: () => false,
    pulseShellMotion: noop,
  });
  const states: string[] = [];
  let setMode: ((m: "open" | "rail" | "none") => void) | null = null;
  function Probe() {
    const [mode, set] = useSidebar(false);
    states.push(mode);
    setMode = set;
    return h("aside", { "data-shell-sidebar": "" }, mode);
  }
  const render = mount(t);
  await render(Probe);
  assert.equal(states.at(-1), "rail");
  await act(async () => setMode!("open"));
  assert.equal(states.at(-1), "rail");
  assert.equal(localStorage.getItem("etude.sidebar.mode"), "rail");
  await press("]", document.body, { ctrlKey: true });
  assert.equal(states.at(-1), "rail");
  await press("[", document.body, { ctrlKey: true });
  assert.equal(states.at(-1), "none");
  assert.equal(localStorage.getItem("etude.sidebar.mode"), "none");
  await press("]", document.body, { ctrlKey: true });
  assert.equal(states.at(-1), "rail");
});

test("resize tracks a single pointer in layout pixels and releases shell motion on blur", async () => {
  const { startDragResize } = await import("../web/src/lib/drag-resize.ts");
  const { isShellMoving } = await import("../web/src/lib/shell-motion.ts");
  const frames: number[] = [];
  document.documentElement.style.zoom = "1.5";
  const stop = startDragResize({ pointerId: 1, startCoord: 20, startSize: 200, clamp: Math.round,
    onFrame: (n) => frames.push(n), onCommit: () => assert.fail("unexpected commit"), onCancel: (n) => frames.push(n) });
  try {
    window.dispatchEvent(new window.PointerEvent("pointermove", { pointerId: 1, clientX: 80 }));
    window.dispatchEvent(new window.PointerEvent("pointerup", { pointerId: 2 }));
    await tick();
    assert.equal(isShellMoving(), true);
    window.dispatchEvent(new window.Event("blur"));
    window.dispatchEvent(new window.PointerEvent("pointerup", { pointerId: 1 }));
    assert.deepEqual(frames, [240, 200]);
    assert.equal(isShellMoving(), false);
  } finally {
    stop();
    document.documentElement.style.zoom = "";
  }
});

test("phone sheet wraps keyboard focus, skips disabled actions and restores the opener", async (t) => {
  const { ActionSheet } = await load("components/phone-shell.tsx");
  const opener = document.body.appendChild(document.createElement("button"));
  t.after(() => opener.remove());
  opener.focus();
  const render = mount(t);
  const groups = [[{ label: "a" }, { label: "b", disabled: true }, { label: "c" }]];
  await render(ActionSheet, { open: true, groups });
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
  assert.ok(dialog, '[role="dialog"]');
  const buttons = dialog.querySelectorAll<HTMLElement>("button:enabled");
  const first = buttons[0], last = buttons[buttons.length - 1];
  assert.ok(first && last && first !== last, "sheet action buttons");
  assert.ok(document.activeElement === first, "first action button focused");
  await press("Tab", first, { shiftKey: true });
  assert.ok(document.activeElement === last, "last action button focused");
  await press("Tab", last);
  assert.ok(document.activeElement === first, "wraps focus to first action button");
  await render(ActionSheet, { open: false, groups });
  assert.ok(document.activeElement === opener, "opener regains focus on close");
});

async function loadArchive(api: object) {
  const { ListRow } = await load("components/ui/workspace.tsx");
  return load("pages/archive.tsx", {
    api, ListRow, leafOf: String, AlertDialog: (p: { open: boolean; children: unknown }) => p.open ? p.children : null,
    AlertDialogContent: children, AlertDialogFooter: children, AlertDialogAction: "button",
  });
}

test("Library refreshes after a pending snapshot and toggles the last archived deck inline", async (t: TestContext) => {
  const first = Promise.withResolvers<object[]>();
  let reads = 0, reload!: () => Promise<void>;
  const api = {
    decks: () => ++reads === 1 ? first.promise : Promise.resolve([]),
    courses: async () => ({ courses: [] }), libraryStats: async () => null,
    archive: async () => [{ name: "A", id: 1, cards: 1, subdecks: [] }],
  };
  const { useLibrary } = await load("pages/deck-helpers.tsx", { api });
  const { ArchivePage } = await loadArchive(api);
  const { DecksPage } = await load("pages/decks.tsx", {
    ArchivePage, useLibrary: () => { const state = useLibrary(); reload = state.reload; return state; },
    useDeckActions: () => ({}), useDeckComposer: () => ({}), useMilestone: () => ({}),
  });
  await mount(t)(DecksPage);
  assert.equal(main.querySelector("[data-archive-link]"), null);
  await act(async () => {
    const refreshed = reload();
    first.resolve([{ name: "A" }]);
    await refreshed;
  });
  assert.equal(reads, 2);
  const trigger = '[data-ui="list-row"] > button[data-archive-link]';
  assert.equal(find(trigger).getAttribute("aria-expanded"), "false");
  assert.equal(main.querySelector("[data-archived], .archive-tools button[aria-pressed]"), null);
  await click(trigger);
  assert.equal(find(trigger).getAttribute("aria-expanded"), "true");
  assert.ok(find('[data-archived="A"] [data-ui="list-row"] > button.archive-entry'));
  assert.ok(find(".archive-tools button[aria-pressed]"));
  await click(trigger);
  assert.equal(find(trigger).getAttribute("aria-expanded"), "false");
  assert.equal(main.querySelector("[data-archived], .archive-tools button[aria-pressed]"), null);
});

test("a grip tap keeps a child in place and fast drops use the release position", async (t) => {
  const moves: unknown[][] = [];
  const decks = ["A", "A::B", "C", "C::D"].map((name, id) => ({ name, id, depth: name.includes("::") ? 1 : 0 }));
  const move = await load("components/move-deck.tsx", { api: { moveDeck: async (...args: string[]) => { moves.push(args); return { name: args[0] }; } } });
  const rows = await load("pages/decks-window.tsx");
  const counts = await load("lib/study-counts.ts");
  const { DecksPage } = await load("pages/decks.tsx", {
    ...move, ...rows, ...counts, useLibrary: () => ({ decks, courses: [], reload: async () => {} }), useDeckActions: () => ({}),
    useDeckComposer: () => ({}), useMilestone: () => ({}), DeckContextMenu: children, cssZoom: () => 1,
  });
  await mount(t)(DecksPage);
  const measure = () => main.querySelectorAll("[data-deck]").forEach((row, i) => {
    row.getBoundingClientRect = () => new window.DOMRect(0, 100 + i * 60, 500, 56);
  });
  measure();
  const pointer = (name: string, type: string, clientY: number) => {
    const grip = find(`[data-deck="${name}"] [data-grip]`);
    grip.setPointerCapture = noop;
    grip.dispatchEvent(new window.PointerEvent(type, { clientY, button: 0, bubbles: true }));
  };
  await act(async () => {
    pointer("C::D", "pointerdown", 300);
    pointer("C::D", "pointerup", 301);
    pointer("A", "pointerdown", 125);
    pointer("A", "pointermove", 245);
    pointer("A", "pointerup", 300);
  });
  assert.deepEqual(moves, [["A", "C::D", undefined]]);
  await click('[data-deck="C"] [aria-expanded]');
  await act(async () => { pointer("A", "pointerdown", 125); pointer("A", "pointermove", 245); await tick(); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 720)); });
  assert.ok(find('[data-deck="C::D"]'));
  measure();
  await act(async () => pointer("A", "pointerup", 300));
  assert.deepEqual(moves[1], ["A", "C::D", undefined]);
  window.localStorage.clear();
});

test("a delayed settings read cannot repopulate the cache after saving", async () => {
  const old = Promise.withResolvers<unknown>();
  let reads = 0;
  const { api, peekSettings } = await load("lib/api.ts", {
    jsonFetch: async (method: string) => ({ res: { ok: true }, data: method === "PATCH" ? {} : ++reads === 1 ? await old.promise : { newPerDay: 30 } }),
  });
  const stale = api.settings();
  await api.saveSettings({ newPerDay: 30 });
  const recent = api.settings();
  assert.equal(reads, 2);
  await recent;
  old.resolve({ newPerDay: 10 });
  await stale;
  assert.equal(peekSettings().newPerDay, 30);
  assert.equal((await api.settings()).newPerDay, 30);
  assert.equal(reads, 2);
});

test("settings refresh applies untouched values while preserving edits made during save", async () => {
  const { mergeSettingsDraft } = await load("pages/settings/use-settings-draft.ts", { draftOf: structuredClone });
  const baseline = { newPerDay: 20, reviewsPerDay: 40 };
  assert.deepEqual(mergeSettingsDraft({ ...baseline, newPerDay: 30 }, baseline, { ...baseline, reviewsPerDay: 55 }),
    { newPerDay: 30, reviewsPerDay: 55 });
});

test("renamed pending types reload and discard by route without clobbering another draft", async () => {
  const { readPending, stashPending, clearPending } = await load("components/type-editor/starter.ts");
  stashPending({ def: { id: "b", label: "original" } });
  stashPending({ def: { id: "b", label: "edited" } }, "a");
  assert.equal(readPending("a").def.label, "edited");
  clearPending("a");
  assert.equal(readPending("a"), null);
  assert.equal(readPending("b").def.label, "original");
  clearPending("b");
});

test("Market install receipts use the fields belonging to the installed kind", async () => {
  const { installDescription, deckCountSegments } = await load("pages/market/model.ts", {}, "deckCountSegments");
  assert.equal(installDescription("theme", { theme: "x" }, true), "market.toast.themeOnNow");
  assert.equal(installDescription("plugin", { plugin: "x", pausedForPermissions: true }), "market.toast.pluginPaused");
  assert.equal(installDescription("course", { course: "x" }), "market.toast.courseInLibrary");
  assert.equal(installDescription("deck", { items: { created: 1, updated: 0 }, types: { created: 0 } }), "market.toast.itemsReport");
  assert.equal(
    installDescription("deck", { items: { created: 438, updated: 0 }, types: { created: 1 }, cardsCreated: 1734 }),
    "market.toast.itemsAndTypesReport (market.count.cards).",
  );
  assert.deepEqual(deckCountSegments(438, 1734, true), ["editor.common.itemCount", "market.count.cards"]);
  assert.deepEqual(deckCountSegments(438, undefined, true), ["editor.common.itemCount"]);
  assert.deepEqual(deckCountSegments(25, undefined, false), ["market.count.cards"]);
});

test("large and constant practice metrics draw a finite, bounded axis", async (t) => {
  const { ProgressChart } = await load("components/stats-viz.tsx", { useWidth: () => [null, 480] });
  const render = mount(t);
  for (const values of [[0], [0, 1e9], [1e16], [-Number.MAX_VALUE, Number.MAX_VALUE], [0.2, 0.3]]) {
    await render(ProgressChart, { points: values.map((value) => ({ value, at: "2026-01-01" })), better: "higher", digits: 1, unit: "" });
    const ticks = main.querySelectorAll("line").length;
    assert.ok(ticks > 0 && ticks <= 8);
    assert.doesNotMatch(find("svg").outerHTML, /NaN|Infinity/);
  }
});

test("drawer size leaves room for the page and follows CSS zoom", async () => {
  const { drawerLimit, layoutWidth, canDockDrawer } = await load("components/sidebar/use-drawer-dock.ts");
  assert.equal(canDockDrawer(375, 52), false);
  assert.equal(canDockDrawer(512, 52), false);
  assert.equal(canDockDrawer(572, 52), true);
  assert.equal(canDockDrawer(820, 232), true);
  assert.equal(drawerLimit(820, 232, true), 288);
  assert.equal(drawerLimit(1280, 232, true), 540);
  document.documentElement.style.zoom = "1.25";
  try {
    assert.equal(layoutWidth(), Math.floor(window.innerWidth / 1.25));
  } finally {
    document.documentElement.style.zoom = "";
  }
});

test("a queued count refresh wins and older responses cannot overwrite Home", async (t) => {
  const requests = Array.from({ length: 3 }, () => Promise.withResolvers<number>());
  let reads = 0;
  const home = await load("lib/home.ts", {
    jsonFetch: async () => ({ res: { ok: true }, data: { dueTotal: await requests[reads++].promise } }),
  });
  await mount(t)(() => home.useSidebarDueBadge());
  home.refreshSidebarDueBadge();
  home.refreshQueueBadge({});
  home.refreshQueueBadge({});
  await act(async () => requests[0].resolve(4));
  assert.equal(reads, 2);
  assert.equal(main.textContent, "");
  await act(async () => requests[1].resolve(2));
  assert.equal(main.textContent, "2");
  home.refreshSidebarDueBadge();
  await act(async () => {
    home.publishHomeSummary({ state: "caught_up" });
    requests[2].resolve(3);
  });
  assert.equal(main.textContent, "");
});

test("a plugin revision immediately drops the previous document even at the same URL", async (t) => {
  const next = Promise.withResolvers<string>();
  let reads = 0;
  const { usePluginFrameSrc } = await load("components/plugin-host.tsx", {
    isLocal: () => true, etudeFetch: async () => ({ ok: true, text: () => ++reads === 1 ? "original" : next.promise }),
  });
  const Frame = ({ revision }: { revision: string }) => usePluginFrameSrc("/plugin/frame", revision).srcDoc;
  const render = mount(t);
  await render(Frame, { revision: "1" });
  assert.equal(main.textContent, "original");
  await render(Frame, { revision: "2" });
  assert.equal(main.textContent, "");
  await act(async () => next.resolve("updated"));
  assert.equal(main.textContent, "updated");
});

class Conflict extends Error { status = 409; }
const card = { cardId: 42, itemId: "x", deck: "Set", type: "basic", grader: "self", scheduler: { ratings: false }, seed: 1, view: {}, intervals: {} };
const result = { grade: { grader: { kind: "self" } }, attemptId: 1, key: { answer: "value" } };
function studyMocks(api: object, onFrame: (p: any) => void = noop) {
  return {
    api, ApiError: Conflict, useLocation: () => ({ path: "/study", params: new URLSearchParams() }),
    useAgentReadiness: () => ({}), useSketch: () => ({}), homeApi: { activity: async () => ({}) },
    studyRemainingCounts: () => ({ total: 1 }), reducedMotion: () => true, useGlide: () => noop,
    useStudyTypeLabel: () => String, useSwapIn: () => ({}), Slot: children, CardStage: children,
    CardFrame: (props: any) => { onFrame(props); return null; }, ratingLabel: String,
  };
}

test("Study retries the exact card and answer and never repeats a persisted rating", async (t) => {
  const ids: number[] = [], post: unknown[] = [], rates: number[] = [];
  let fail = true, frame: any;
  const api = {
    card: async (id: number) => { ids.push(id); if (fail) { fail = false; throw Error("offline"); } return { ...card }; },
    counts: async () => ({ new: 1 }), settings: async () => ({}),
    submit: async (_: unknown, value: unknown) => { post.push(value); if (post.length === 1) throw Error("offline"); return result; },
    rate: async (id: number) => { rates.push(id); fail = true; return { reviewId: 2 }; },
  };
  const { StudyPage } = await load("pages/study.tsx", studyMocks(api, (p) => { frame = p; }));
  await mount(t)(StudyPage, { scope: {}, title: "Set", startCard: 42 });
  assert.deepEqual(ids, [42]);
  await click(".st-batch-end button");
  assert.deepEqual(ids, [42, 42]);
  await act(async () => frame.onSubmit("draft"));
  assert.equal(find("#study-main").textContent, "compose.retry");
  await click("#study-main");
  assert.deepEqual(post, ["draft", "draft"]);
  assert.equal(frame.mode, "result");
  await press(" ", document.body, { repeat: true });
  main.setAttribute("inert", "");
  try { await press("r"); } finally { main.removeAttribute("inert"); }
  assert.deepEqual(rates, []);
  await press("r");
  assert.deepEqual(rates, [42]);
  await click(".st-batch-end button");
  assert.deepEqual(ids, [42, 42, 42, 42]);
  assert.deepEqual(rates, [42]);
});

test("Embed reloads a conflicting card, applies the retry view and leaves focused buttons alone", async (t) => {
  let frame: any, reads = 0, submits = 0, ratings = 0;
  const api = {
    card: async () => ({ ...card, seed: ++reads }), counts: async () => ({ new: 1 }),
    submit: async () => {
      if (++submits === 1) throw new Conflict();
      return submits === 2 ? { retry: { hint: "hint", view: { step: 2 } } } : result;
    },
    rate: async () => { ratings++; },
  };
  const { EmbedStudy } = await load("pages/embed.tsx", studyMocks(api, (p) => { frame = p; }));
  await mount(t)(EmbedStudy, { cardId: 42, scope: {}, limit: 1, title: "Set" });
  await act(async () => frame.onSubmit("stale"));
  await click("[role=alert] button");
  assert.equal(reads, 2);
  assert.equal(submits, 1);
  await act(async () => frame.onSubmit("first"));
  assert.deepEqual(frame.view, { step: 2 });
  await act(async () => frame.onSubmit("second"));
  await press("Enter", find("button:last-child"));
  await press(" ", document.body, { repeat: true });
  assert.equal(ratings, 0);
  await click("button.h-10");
  assert.equal(ratings, 1);
});

test("Watch retries failed lists and cards and ignores other controls and finished navigation", async (t) => {
  const ids: number[] = [];
  let lists = 0;
  const api = {
    watchList: async () => { if (!lists++) throw Error("offline"); return { cards: [{ cardId: 2 }, { cardId: 3 }] }; },
    watchCard: async (id: number) => { ids.push(id); if (ids.length === 2) throw Error("offline"); return { card: { ...card, cardId: id }, demo: {} }; },
    watchGrade: async () => result,
  };
  const { WatchPage } = await load("pages/watch.tsx", studyMocks(api));
  await mount(t)(WatchPage, { scope: {}, title: "Set" });
  await click(".st-pri");
  const input = document.body.appendChild(document.createElement("input"));
  try { await press("ArrowRight", input); } finally { input.remove(); }
  await press("ArrowRight", document.body, { altKey: true });
  assert.deepEqual(ids, [2]);
  await press("ArrowRight");
  assert.deepEqual(ids, [2, 3]);
  await click(".st-pri");
  assert.deepEqual(ids, [2, 3, 3]);
  await click(".st-pri");
  await press("Enter", find(".st-sec"));
  assert.ok(find(".st-sec"));
  await press("ArrowRight");
  await press("ArrowLeft");
  assert.deepEqual(ids, [2, 3, 3]);
});

test("Browse follows new links without rewriting history from its previous search", async (t) => {
  let params = new URLSearchParams("q=first");
  const api = { decks: async () => [], types: async () => [], tags: async () => [], search: async () => ({ rows: [], total: 0 }) };
  const { BrowsePage } = await load("pages/browse.tsx", {
    api, ORDERS: [], groupItems: () => [], useLocation: () => ({ path: "/browse", params }),
    useReplaceRoute: () => assert.fail, ItemEditor: ({ id }: { id: string }) => id,
    useItemEditor: () => ({ editorRef: { current: null }, requestExit: (leave: () => void) => leave() }),
  });
  const render = mount(t);
  await render(BrowsePage, { initialQuery: "first", openItem: null });
  params = new URLSearchParams("q=second&item=x");
  await render(BrowsePage, { initialQuery: "second", openItem: "x" });
  assert.equal((find(".browse-page input") as HTMLInputElement).value, "second");
  assert.equal(find("#browse-inspector").textContent, "x");
  params = new URLSearchParams("q=first");
  await render(BrowsePage, { initialQuery: "first", openItem: null });
  assert.equal((find(".browse-page input") as HTMLInputElement).value, "first");
  assert.equal(main.querySelector("#browse-inspector"), null);
});

test("a clean item preview switches frames only when the latest sync preview arrives", async (t) => {
  const pending = Promise.withResolvers<{ view: { front: string } }>();
  const latest = Promise.withResolvers<{ view: { front: string } }>();
  const requests = [Promise.resolve({ view: { front: "Original" } }), pending.promise, latest.promise];
  const { ItemPreview } = await load("components/item-preview.tsx", {
    api: { previewItem: () => requests.shift() },
    CardFrame: ({ frameKey, view }: any) => h("span", { "data-frame": frameKey }, view.front),
  });
  const render = mount(t);
  const refresh = (front: string) => render(ItemPreview, {
    item: { id: "item", type: "basic", fields: { front } }, type: { faces: ["main"] }, fields: { front }, dirty: false,
  });
  await refresh("Original");
  const first = find("[data-frame]").dataset.frame;
  await refresh("Intermediate");
  await refresh("Latest");
  assert.equal(find("[data-frame]").dataset.frame, first);
  await act(async () => latest.resolve({ view: { front: "Latest" } }));
  assert.notEqual(find("[data-frame]").dataset.frame, first);
  await act(async () => pending.resolve({ view: { front: "Intermediate" } }));
  assert.equal(find("[data-frame]").textContent, "Latest");
  assert.equal(requests.length, 0);
});

test("background refresh keeps the editor mounted and combines a synced source with unsaved notes", async (t) => {
  const { ScreenDataKey, screenKey, useScreenRefresh } = await load("lib/screen-refresh.ts");
  let source = "First source";
  const api = {
    item: async () => ({
      deck: "Set", id: "x", type: "basic", fields: {}, tags: [], notes: "", source, created: "now",
      reviews: [], attempts: [], cards: [{ id: 1, suspended: 0 }],
    }),
    type: async () => ({ fields: [] }),
  };
  const { ItemEditor } = await load("components/item-editor.tsx", { ...itemEdit, api, useScreenRefresh });
  const render = mount(t);
  const screen = ({ path, value }: { path: string; value: number }) =>
    h(ScreenDataKey.Provider, { value }, h(ItemEditor, { key: screenKey(path, value), id: "x", decks: [], tags: [] }));
  for (const path of ["/deck", "/browse"]) {
    source = "First source";
    await render(screen, { path, value: 0 });
    const selector = 'input[placeholder="editor.item.notesPlaceholder"]';
    const notes = find(selector) as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(notes, "Local draft");
      notes.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    source = "Synced source";
    await render(screen, { path, value: 1 });
    assert.equal(find(selector), notes);
    assert.equal(notes.value, "Local draft");
    assert.equal((find('input[placeholder="editor.item.sourcePlaceholder"]') as HTMLInputElement).value, source);
  }
});

test("item editor recovers from a missing type, preserves typing and undoes only changed faces", async (t) => {
  const item = { deck: "Set", id: "x", type: "basic", fields: {}, tags: [], notes: "", source: "", reviews: [], attempts: [],
    cards: [{ id: 1, suspended: 0 }, { id: 2, suspended: 1 }] };
  const changes: unknown[] = [];
  const saving = Promise.withResolvers<void>();
  let loads = 0, saves = 0, undo!: () => Promise<void>;
  const api = {
    item: async () => item,
    type: async () => { if (!loads++) throw Error("offline"); return { fields: [] }; },
    saveItem: async () => { saves++; await saving.promise; return { item: { ...item, notes: "first" } }; },
    bulkCards: async (action: string, ids: number[]) => { changes.push([action, ids]); },
  };
  const toast = Object.assign((_: string, options: any) => { undo = options.action.onClick; }, { success: noop, error: assert.fail });
  const { ItemEditor } = await load("components/item-editor.tsx", {
    ...itemEdit, api, toast, DropdownMenu: children, DropdownMenuContent: children, DropdownMenuItem: "button",
  });
  await mount(t)(ItemEditor, { id: "x", decks: [], tags: [], onSaved: noop });
  assert.match(find("[role=alert]").textContent, /offline/);
  await click("[role=alert] button");
  const notes = find('input[placeholder="editor.item.notesPlaceholder"]') as HTMLInputElement;
  const edit = (text: string) => act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(notes, text);
    notes.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await edit("first");
  await press("s", notes, { ctrlKey: true });
  await edit("second");
  await press("s", notes, { ctrlKey: true });
  assert.equal(saves, 1);
  await act(async () => saving.resolve());
  assert.equal(notes.value, "second");
  const suspend = [...main.querySelectorAll("button")].find((b) => b.textContent === "editor.common.suspend")!;
  await act(async () => suspend.click());
  await act(async () => undo());
  assert.equal(notes.value, "second");
  assert.deepEqual(changes, [["suspend", [1]], ["unsuspend", [1]]]);
});

test("Archive retries a failed read and retries only remaining decks after partial deletion", async (t) => {
  let list = ["A", "B"].map((name, id) => ({ name, id, cards: 1, subdecks: [] }));
  let reads = 0;
  const removed: string[] = [];
  const api = {
    archive: async () => { if (!reads++) throw Error("offline"); return list; },
    deleteDeck: async (name: string) => {
      removed.push(name);
      if (removed.length === 2) throw Error("offline");
      list = list.filter((d) => d.name !== name);
    },
  };
  const { ArchivePage } = await loadArchive(api);
  await mount(t)(ArchivePage, { initiallyOpen: true, decks: [] });
  assert.match(find("[role=alert]").textContent, /offline/);
  await click("[role=alert] button");
  assert.equal(main.querySelector("[role=alert]"), null);
  await click(".archive-tools button[aria-pressed]");
  await click('[data-archived="A"] .archive-entry');
  await click('[data-archived="B"] .archive-entry');
  await click('[aria-label="decks.archive.deleteForGoodAria"]');
  await click('button[variant="destructive"]');
  assert.deepEqual(removed, ["A", "B"]);
  assert.equal(main.querySelector('[data-archived="A"]'), null);
  assert.equal(find('[data-archived="B"] .archive-entry').getAttribute("aria-pressed"), "true");
  await click('button[variant="destructive"]');
  assert.deepEqual(removed, ["A", "B", "B"]);
  assert.equal(main.querySelector(".archive-entry"), null);
  assert.equal(main.querySelector('button[variant="destructive"]'), null);
});

test("a late record receipt cannot be delivered to a replacement card frame", async (t) => {
  const receipt = Promise.withResolvers<object>();
  let records = 0;
  const { CardFrame } = await load("components/card-frame.tsx", { isLocal: () => false });
  const render = mount(t);
  const onRecord = () => { records++; return receipt.promise; };
  await render(CardFrame, { frameKey: "first", onRecord });
  const first = (find("iframe") as HTMLIFrameElement).contentWindow!;
  const record = (source: Window) => window.dispatchEvent(new window.MessageEvent("message", {
    source, data: { etude: 1, type: "record", req: 1 },
  }));
  record(first);
  assert.equal(records, 1);
  await render(CardFrame, { frameKey: "second", onRecord });
  const second = (find("iframe") as HTMLIFrameElement).contentWindow!;
  const messages: unknown[] = [];
  second.postMessage = (value: unknown) => { messages.push(value); };
  record(first);
  await act(async () => receipt.resolve({ reviewId: 1 }));
  assert.equal(records, 1);
  assert.deepEqual(messages, []);
  record(second);
  await act(async () => {});
  assert.equal(records, 2);
  assert.equal(messages.length, 1);
});
