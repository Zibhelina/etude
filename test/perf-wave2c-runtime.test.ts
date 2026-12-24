import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { rolldown } from "rolldown";
import * as railModel from "../web/src/components/agent/query-rail-model.ts";

const { window } = new JSDOM("<main></main>", { pretendToBeVisual: true });
const { document } = window;
const main = document.querySelector("main")!;
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
const { act, createElement: h } = await import("react");
const { createRoot } = await import("react-dom/client");
const require = createRequire(import.meta.url);
test.after(() => window.close());

// Run the real TSX with controlled host services and no unrelated UI.
async function load(file: string, services: Record<string, unknown> = {}) {
  const bundle = await rolldown({
    input: fileURLToPath(new URL(`../web/src/${file}.tsx`, import.meta.url)),
    external: (_, importer) => !!importer,
    transform: { jsx: { runtime: "automatic" } },
  });
  try {
    const { output } = await bundle.generate({ format: "cjs" });
    const exports: Record<string, React.ComponentType<Record<string, unknown>>> = {};
    const mocks: Record<string, unknown> = {
      cn: (...parts: unknown[]) => parts.filter(Boolean).join(" "),
      t: String, fmtNumber: String, useI18n: () => ({ t: String, fmtNumber: String }),
      usePresence: (mounted: boolean) => ({ mounted }), useRetainedValue: (v: unknown) => v, EXIT_MS: {},
      ...services,
    };
    const deps = new Proxy(mocks, { get: (obj, key: string) => key in obj ? obj[key] : () => null });
    new Function("exports", "require", output[0].code)(exports, (id: string) => id.startsWith("react") ? require(id) : deps);
    return exports;
  } finally {
    await bundle.close();
  }
}

function mount(t: TestContext) {
  const root = createRoot(main);
  t.after(() => act(() => root.unmount()));
  return (node: React.ReactNode) => act(async () => root.render(node));
}

function frames(t: TestContext) {
  const pending = new Map<number, FrameRequestCallback>();
  let id = 0;
  t.mock.method(window, "requestAnimationFrame", (fn: FrameRequestCallback) => {
    pending.set(++id, fn);
    return id;
  });
  t.mock.method(window, "cancelAnimationFrame", (key: number) => pending.delete(key));
  return {
    pending,
    flush() {
      const batch = [...pending.values()];
      pending.clear();
      act(() => batch.forEach(fn => fn(0)));
    },
  };
}

test("500 phone siblings snapshot once, follow scroll and commit the release position with Undo", async t => {
  const { pending, flush } = frames(t);
  const moves: unknown[][] = [];
  let undo: () => Promise<void>;
  const move = await load("components/move-deck", {
    api: { moveDeck: async (...args: unknown[]) => { moves.push(args); return { name: args[0] }; } },
    toast: { success: (_: string, opts: { action: { onClick: typeof undo } }) => { undo = opts.action.onClick; } },
  });
  const { studyRemainingCounts } = await import("../web/src/lib/study-counts.ts");
  const { DeckList } = await load("components/phone-decks", {
    ...move, ...await load("pages/decks-window"), studyRemainingCounts,
    useDeckActions: () => ({}), useLongPress: () => ({}), MoveDeckDialog: () => null,
  });
  const decks = Array.from({ length: 500 }, (_, id) => ({
    id, name: `Root::${id}`, depth: 1, cards: 0, new: 0, learning: 0, review: 0,
  }));
  const render = mount(t);
  const list = (items: typeof decks) => h(DeckList, { decks: items, parent: "Root", label: "Root", onChanged() {} });
  await render(list(decks));
  act(() => main.querySelector<HTMLButtonElement>("[aria-pressed]")!.click());
  const grips = [...main.querySelectorAll<HTMLButtonElement>('[aria-label="decks.phone.gripAria"]')];
  assert.equal(grips.length, 500);
  let reads = 0, scroll = 0;
  const rows = grips.map((grip, i) => {
    grip.setPointerCapture = () => {};
    const row = grip.parentElement!.parentElement!;
    row.getBoundingClientRect = () => {
      reads++;
      return new window.DOMRect(0, 80 * i - scroll, 350, i === 0 ? 72 : 80);
    };
    return row;
  });
  let listReads = 0;
  rows[0].parentElement!.getBoundingClientRect = () => {
    listReads++;
    return new window.DOMRect(0, -scroll, 350, 40000);
  };
  const pointer = (i: number, type: string, clientY: number) => {
    grips[i].dispatchEvent(new window.PointerEvent(type, { bubbles: true, pointerId: 1, clientY }));
  };
  act(() => pointer(0, "pointerdown", 40));
  assert.equal(reads, 500);
  reads = 0;
  act(() => {
    for (let y = 41; y <= 240; y++) pointer(0, "pointermove", y);
  });
  assert.equal(pending.size, 1);
  assert.ok(!rows[0].style.transform || rows[0].style.transform === "translateY(0px)");
  flush();
  assert.equal(rows[0].style.transform, "translateY(200px)");
  assert.equal(rows[2].style.transform, "translateY(-72px)");
  assert.equal(listReads, 1);
  await render(list(decks.map(d => ({ ...d, cards: 9, review: 3 }))));
  assert.equal(rows[0].style.transform, "translateY(200px)");
  scroll = 800;
  window.dispatchEvent(new window.Event("scroll"));
  flush();
  assert.equal(rows[0].style.transform, "translateY(1000px)");
  assert.equal(rows[12].style.transform, "translateY(-72px)");
  await act(async () => {
    pointer(0, "pointermove", 300);
    pointer(0, "pointerup", 40000);
  });
  assert.equal(reads, 0);
  assert.equal(pending.size, 0);
  assert.deepEqual(moves, [["Root::0", "Root", 499]]);
  await undo!();
  assert.deepEqual(moves.at(-1), ["Root::0", "Root", 0]);
  await act(async () => {
    pointer(499, "pointerdown", 39160);
    pointer(499, "pointerup", -900);
  });
  assert.deepEqual(moves.at(-1), ["Root::499", "Root", 0]);
  act(() => {
    pointer(499, "pointerdown", 39160);
    pointer(499, "pointermove", -900);
  });
  flush();
  assert.equal(rows[0].style.transform, "translateY(80px)");
  act(() => {
    pointer(499, "pointermove", 100);
    pointer(499, "pointercancel", 100);
  });
  assert.equal(pending.size, 0);
  assert.ok(rows.every(row => !row.style.transform));
  const listRect = rows[0].parentElement!.getBoundingClientRect;
  act(() => pointer(0, "pointerdown", 0));
  rows[0].parentElement!.getBoundingClientRect = () => new window.DOMRect(0, -scroll, 420, 40000);
  act(() => pointer(0, "pointerup", 500));
  assert.equal(moves.length, 3);
  rows[0].parentElement!.getBoundingClientRect = listRect;
  act(() => pointer(0, "pointerdown", 0));
  await render(list([decks[1], decks[0], ...decks.slice(2)]));
  act(() => pointer(0, "pointerup", 500));
  assert.equal(moves.length, 3);
  await render(list(decks));
  act(() => {
    pointer(0, "pointerdown", 0);
    pointer(0, "pointermove", 500);
  });
  await render(list(decks.slice(0, 499)));
  act(() => pointer(0, "pointerup", 500));
  assert.equal(pending.size, 0);
  assert.equal(moves.length, 3);
});

test("500 Ask questions skip streaming geometry, then refresh once and navigate by keyboard", async t => {
  const { flush } = frames(t);
  const scroller = document.createElement("div");
  const log = scroller.appendChild(document.createElement("div"));
  log.dataset.agentLog = "";
  let resize!: (entries: { target: HTMLElement }[]) => void;
  let reduced = false;
  Object.assign(globalThis, {
    matchMedia: () => ({ matches: reduced }),
    ResizeObserver: class {
      constructor(fn: typeof resize) { resize = fn; }
      observe() {}
      disconnect() {}
    },
  });
  let reads = 0, height = 51000, width = 720;
  Object.defineProperties(scroller, {
    clientWidth: { get: () => width }, clientHeight: { value: 500 }, scrollHeight: { get: () => height },
  });
  scroller.scrollTop = height - 500;
  const items = Array.from({ length: 500 }, (_, index) => {
    const node = log.appendChild(document.createElement("div"));
    node.dataset.agentMsgId = String(index);
    node.getBoundingClientRect = () => {
      reads++;
      return new window.DOMRect(0, index * 100 - scroller.scrollTop, 640, 80);
    };
    return { id: String(index), index, label: String(index) };
  });
  const { QueryRail } = await load("components/agent/query-rail", railModel);
  const jumps: ScrollToOptions[] = [];
  scroller.scrollTo = (options: ScrollToOptions | number = {}) => {
    if (typeof options !== "number") jumps.push(options);
  };
  const following = { current: true };
  const render = mount(t);
  const props = { scrollerRef: { current: scroller }, following, onBeforeJump: () => { following.current = false; } };
  await render(h(QueryRail, { ...props, items }));
  const active = () => main.querySelector("[aria-current=location]")?.getAttribute("data-query-dot");
  const scroll = (top: number) => {
    scroller.scrollTop = top;
    scroller.dispatchEvent(new window.Event("scroll"));
    flush();
  };
  flush();
  for (let i = 0; i < 100; i++) {
    height += 80;
    resize([{ target: log }]);
    scroll(height - 500);
  }
  assert.equal(reads, 0);
  assert.equal(active(), "499");
  await render(h(QueryRail, { ...props, items: [...items] }));
  flush();
  height += 100;
  resize([{ target: log }]);
  flush();
  assert.equal(reads, 0);
  following.current = false;
  scroll(height - 524);
  assert.equal(reads, 0);
  scroll(10000);
  assert.equal(reads, 500);
  assert.equal(active(), "101");
  scroll(20000);
  assert.equal(reads, 500);
  assert.equal(active(), "201");
  following.current = true;
  scroll(height - 500);
  width = 600;
  act(() => resize([{ target: scroller }]));
  flush();
  assert.equal(reads, 1000);
  await render(h(QueryRail, { ...props, items: items.slice(1) }));
  flush();
  assert.equal(reads, 1499);
  assert.equal(active(), "498");
  await render(h(QueryRail, { ...props, items }));
  flush();
  assert.equal(reads, 1999);
  resize([{ target: log }]);
  flush();
  assert.equal(reads, 1999);
  const dots = main.querySelectorAll<HTMLButtonElement>("[data-query-dot]");
  act(() => dots[201].dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, key: "ArrowUp" })));
  assert.equal(document.activeElement, dots[200]);
  act(() => dots[200].click());
  assert.equal(active(), "200");
  assert.equal(following.current, false);
  assert.equal(reads, 2499);
  scroll(19980);
  assert.equal(reads, 2499);
  reduced = true;
  act(() => dots[14].click());
  assert.deepEqual(jumps, [{ top: 19980, behavior: "smooth" }, { top: 1380, behavior: "auto" }]);
});

test("only the visible active local composer polls and interpolates, including after reactivation", async t => {
  const polls: string[] = [];
  const late = Promise.withResolvers<void>();
  const { useLocalProgress } = await load("components/agent-controls", {
    agentApi: { localProgress: async (model: string) => {
      polls.push(model);
      if (polls.length === 5) await late.promise;
      return { phase: "loading", elapsedSec: 1, etaSec: 5 };
    } },
  });
  const { Composer } = await load("components/agent/composer", {
    useLocalProgress, useComposerSnow: () => [false], useSlashMenu: () => ({}), useAiConsent: () => ({}),
    useDictation: () => ({ state: "idle", bars: [], start: () => {}, finish: () => {}, cancel: () => {} }),
    ComposerControlsBar: ({ right }: { right: React.ReactNode }) => right,
    ContextRing: ({ localProgress }: { localProgress: { elapsedSec: number } | null }) => h("output", null, localProgress?.elapsedSec),
  });
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: 1000 });
  const interval = setInterval;
  let ticks = 0;
  t.mock.method(globalThis, "setInterval", (callback: () => void, ms: number) =>
    interval(() => { if (ms === 250) ticks++; callback(); }, ms));
  const render = mount(t);
  const chats = ["local:a", "local:b", "remote"].map(model => ({
    model, busy: true, text: "", controls: [], messages: [], atts: [], profile: { brain: {} }, input: { current: null },
  }));
  const show = (tab: number) => render(chats.map((chat, i) => h(Composer, { key: chat.model, chat, active: i === tab })));
  const tick = (ms: number) => act(async () => t.mock.timers.tick(ms));
  const visibility = (value: DocumentVisibilityState) => act(async () => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value });
    document.dispatchEvent(new window.Event("visibilitychange"));
  });
  await show(0);
  assert.deepEqual(polls, ["local:a"]);
  await tick(250);
  assert.equal(main.textContent, "1.25");
  await tick(450);
  assert.deepEqual(polls, ["local:a", "local:a"]);
  await show(1);
  assert.deepEqual(polls, ["local:a", "local:a", "local:b"]);
  assert.equal(ticks, 2);
  await visibility("hidden");
  await tick(3500);
  await show(0);
  await tick(3500);
  assert.equal(polls.length, 3);
  assert.equal(ticks, 2);
  assert.equal(main.textContent, "");
  await visibility("visible");
  assert.deepEqual(polls.slice(3), ["local:a"]);
  await tick(250);
  assert.equal(main.textContent, "1.25");
  await show(2);
  await tick(3500);
  assert.equal(polls.length, 4);
  assert.equal(ticks, 3);
  assert.equal(main.textContent, "");
  await show(0);
  await show(2);
  await act(async () => late.resolve());
  await tick(3500);
  assert.equal(polls.length, 5);
  assert.equal(ticks, 3);
  assert.equal(main.textContent, "");
});

test("CardFrame stamps a 750 KB document once per mounted HTML and nonce pair", async t => {
  const page = globalThis as { __etudeFrameNonce?: string };
  page.__etudeFrameNonce = "one";
  t.after(() => { delete page.__etudeFrameNonce; });
  const html = '<script nonce="%ETUDE_NONCE%"></script>' + " ".repeat(750000);
  const { CardFrame } = await load("components/card-frame", {
    isLocal: () => true, etudeFetch: async () => ({ ok: true, headers: new Headers(), text: async () => html }),
  });
  const replace = t.mock.method(String.prototype, "replaceAll");
  const stamps = () => replace.mock.calls.filter(call => call.arguments[0] === 'nonce="%ETUDE_NONCE%"').length;
  const render = mount(t);
  const preview = (source: string, frameKey = "front") => render(h(CardFrame, { frameKey, html: source }));
  for (let i = 0; i < 10; i++) await preview(html);
  const frame = () => main.querySelector("iframe")!;
  assert.equal(stamps(), 1);
  assert.equal(frame().getAttribute("sandbox"), "allow-scripts");
  assert.ok(frame().srcdoc.startsWith('<script nonce="one">'));
  await preview(html + "x");
  assert.equal(stamps(), 2);
  page.__etudeFrameNonce = "two";
  await preview(html + "x");
  assert.equal(stamps(), 3);
  assert.ok(frame().srcdoc.startsWith('<script nonce="two">'));
  await preview(html + "x", "retry");
  assert.equal(stamps(), 4);
  for (let i = 0; i < 3; i++) await render(h(CardFrame, { frameKey: "offline", src: "/frame/test" }));
  assert.equal(stamps(), 5);
  assert.ok(frame().srcdoc.startsWith('<script nonce="two">'));
});
