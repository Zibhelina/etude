import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { transformSync } from "rolldown/experimental";

// Exercise the real Library rows, count rings, and Radix menu without a collection or layout engine.
const { window } = new JSDOM('<main style="overflow-y:auto"></main>', { url: "https://example.org/", pretendToBeVisual: true });
const { document } = window;
const main = document.querySelector("main")!;
const decks = Array.from({ length: 280 }, (_, id) => ({ id, name: `Set ${id}`, depth: 0, cards: 3, new: 1, review: 1, learning: 1 }));
decks[1] = { ...decks[1], name: "Set 0::Leaf", depth: 1 };
const routes: string[] = [];
const moves: unknown[][] = [];
const api = {
  decks: async () => decks, courses: async () => ({ courses: [] }), libraryStats: async () => null,
  moveDeck: async (...args: unknown[]) => { moves.push(args); return { name: args[0] }; },
};
Object.assign(globalThis, { window, document, api, routes, IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, "localStorage", { value: window.localStorage, configurable: true });
for (const key of ["HTMLElement", "Element", "Node", "NodeFilter", "DOMRect", "CustomEvent", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
  Object.assign(globalThis, { [key]: window[key] });
}
const observed = new Set<Element>();
let changes: (entries: { target: Element; isIntersecting: boolean }[]) => void;
let disconnected = 0;
class Observer {
  constructor(callback: typeof changes, options: { root: Element }) {
    assert.equal(options.root, main);
    changes = callback;
  }
  observe(el: Element) { observed.add(el); }
  unobserve(el: Element) { observed.delete(el); }
  disconnect() { disconnected++; }
}
Object.assign(globalThis, { IntersectionObserver: Observer });
const stubs: Record<string, string> = {
  "@/lib/api": "export const api = globalThis.api, relative = String",
  "@/lib/router": "export const navigate = url => globalThis.routes.push(url)",
  "@/lib/i18n": "export const t = k => k, fmtNumber = String, fmtDate = String, translateApiError = String, useI18n = () => ({ t, fmtNumber })",
  "@/lib/device": "export const isPhone = () => false, usePhone = isPhone, useNarrow = isPhone, dialogClasses = () => ''",
  "@/lib/deck-icons": "export const artUrl = String, DECK_ART = [], EMOJI_SUGGESTIONS = [], parseDeckIcon = () => null",
  "@/lib/deck-skins": "export const skinUrl = () => '', skinSlotUrl = () => '', editorialSkinUrl = () => '', resolveDeckCover = () => '', resolveSingleDeckCover = () => '', defaultEditorialSkin = () => 'editorial-sea-bridge', DECK_SKINS = [], getPhoneDeckHeaderStyle = () => 'full-bleed', setPhoneDeckHeaderStyle = () => {}, getEditorialArtProfile = () => null, supportsEtudimOverlay = () => false",
  "@/components/deck-etudim-overlay": "export const DeckEtudimOverlay = () => null",
  "@/lib/local-url": "export const useEtudeSrc = (s) => s ?? undefined, EtudeImg = () => null",
  "@/lib/lazy-pages": "export const LazyPhoneDecks = () => null, LazyPhoneSheet = LazyPhoneDecks, LazyPhoneOptionList = LazyPhoneDecks",
  "@/lib/http": "export const safeJsonParse = JSON.parse",
  "@/lib/composer": "export const archivedPath = () => false, samePath = archivedPath",
  "@/components/phone-shell": "export const Mark = () => null, ActionSheet = Mark, PhoneTitle = Mark, PhoneIconButton = Mark, PhoneAskButton = Mark, PhoneMenuButton = Mark, useSheetDetent = () => ({ expanded: false, toggle: () => {} })",
  "@/components/phone-home-primitives": "export const HomeCoverShelf = () => null",
  "@/components/library-courses": "export const CoursesSection = () => null",
  "@/components/library-session": "export const SessionCard = () => null, DonePanel = SessionCard, StreakCelebration = SessionCard, useMilestone = () => ({})",
  "@/components/item-editor": "export const NewItemDialog = () => null",
  "@/components/anki-import-button": "export const pickImportFiles = () => null",
  "@/components/archive-link": "export const ArchiveLink = () => null, useArchiveCount = () => 0",
  "@/components/deck-finder": "export const FINDER_KEY = '', openDeckFinder = () => null",
  "@/lib/deck-cover-shape": "export const useDeckCoverShape = () => ['square', () => {}]",
  "@/components/flashcards-subpages": "export const FlashcardsSubpageStrip = () => null, FlashcardsDesktopNav = () => null",
  "@/pages/archive": "export const ArchivePage = () => null",
  sonner: "export const toast = { success() {}, error(e) { throw Error(e) } }",
};
const hooks = registerHooks({
  resolve(id, context, next) {
    if (stubs[id]) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stubs[id])}` };
    if (id.endsWith(".css")) return { shortCircuit: true, url: "data:text/javascript," };
    if (/\.(webp|png|jpe?g|svg|mp3|wav|ogg)(\?.*)?$/.test(id)) return { shortCircuit: true, url: "data:text/javascript,export default ''" };
    if (id === "./decks-window") id = "@/pages/decks-window";
    if (id.startsWith("./") && context.parentURL?.includes("/web/src/lib/")) {
      const bare = id.slice(2).replace(/\.ts$/, "");
      const alias = `@/lib/${bare}`;
      if (stubs[alias]) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stubs[alias])}` };
      return { shortCircuit: true, url: new URL(`../web/src/lib/${bare}.ts`, import.meta.url).href };
    }
    if (id.startsWith("@/")) {
      const base = new URL(`../web/src/${id.slice(2)}`, import.meta.url);
      const tsUrl = new URL(`${base.href}.ts`);
      const tsxUrl = new URL(`${base.href}.tsx`);
      const target = id.startsWith("@/lib/")
        ? tsUrl
        : existsSync(tsxUrl)
          ? tsxUrl
          : existsSync(tsUrl)
            ? tsUrl
            : tsxUrl;
      return { shortCircuit: true, url: target.href };
    }
    return next(id, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const out = transformSync(url, readFileSync(new URL(url), "utf8"), { lang: "tsx", jsx: { runtime: "automatic" } });
    return { shortCircuit: true, format: "module", source: out.code };
  },
});
const desktop = "../web/src/pages/decks.tsx", phone = "../web/src/components/phone-decks.tsx";
const { DecksPage } = await import(desktop);
const { PhoneDecks } = await import(phone);
hooks.deregister();
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const row = (n: number) => main.querySelector<HTMLElement>(`[data-deck="Set ${n}"]`)!;
const rings = () => main.querySelectorAll("[data-deck-ring]").length;
const tallies = () => main.querySelectorAll(".dk-tally").length;

test("desktop: keep find, tab stops and drag targets; move the expensive content without replacing focused buttons", async (t) => {
  const root = createRoot(main);
  t.after(() => act(() => root.unmount()));
  await act(async () => root.render(createElement(DecksPage)));
  assert.equal(observed.size, decks.length);
  assert.equal(main.querySelectorAll("[data-deck-name]").length, decks.length);
  assert.equal(main.querySelectorAll("[data-grip]").length, decks.length);
  assert.ok(tallies() > 0 && tallies() < 30);
  assert.equal(row(279).querySelector("svg"), null);
  const name = row(279).querySelector<HTMLButtonElement>("[data-deck-name]")!;
  assert.equal(name.textContent, "Set 279");
  name.focus();
  const last = row(279);
  await act(() => changes([...observed].map((target) => ({ target, isIntersecting: target === last }))));
  assert.ok(document.activeElement === name, "focused deck name stays focused");
  assert.equal(tallies(), 1);
  assert.ok(row(279).querySelector(".dk-tally"));
  await act(() => row(0).querySelector<HTMLButtonElement>("[aria-expanded]")!.click());
  assert.equal(observed.size, decks.length - 1);
  assert.ok(!main.textContent?.includes("Leaf"));
  await act(async () => { row(279).querySelector("[data-grip]")!.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, key: "ArrowUp" })); });
  assert.deepEqual(moves, [["Set 279", "", 277]]);
  await act(async () => { name.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
  const rename = document.querySelector<HTMLElement>("[role=menuitem]")!;
  assert.equal(rename.textContent, "decks.common.rename");
  await act(async () => rename.click());
  assert.equal(routes.at(-1), "/deck?name=Set%20279&rename=1");
});

test("phone: an offscreen deck keeps its practice action and gains its badge on entry", async () => {
  assert.equal(observed.size, 0);
  const previous = disconnected;
  const root = createRoot(main);
  try {
    await act(async () => root.render(createElement(PhoneDecks)));
    assert.equal(observed.size, decks.length - 1);
    assert.ok(rings() > 0 && rings() < 30);
    const last = [...observed].at(-1)!;
    const play = last.querySelector<HTMLButtonElement>(".lib-play")!;
    assert.equal(play.children.length, 0);
    await act(() => changes([{ target: last, isIntersecting: true }]));
    assert.ok(last.querySelector("[data-deck-ring]"));
    play.click();
    assert.equal(routes.at(-1), "/study?deck=Set%20279");
  } finally {
    await act(() => root.unmount());
  }
  assert.equal(observed.size, 0);
  assert.equal(disconnected, previous + 1);
});

test("drag can reach a cold row without replacing the captured grip on scroll", async (t) => {
  window.localStorage.clear();
  const root = createRoot(main);
  t.after(() => act(() => root.unmount()));
  await act(async () => root.render(createElement(DecksPage)));
  const grip = row(0).querySelector<HTMLButtonElement>("[data-grip]")!;
  grip.setPointerCapture = () => {};
  const last = row(279);
  let offset = 0;
  [...observed].forEach((el, i) => { el.getBoundingClientRect = () => new window.DOMRect(0, i * 60 - offset, 600, 56); });
  Object.assign(globalThis, { innerHeight: 800 });
  await act(() => { grip.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, button: 0, clientY: 100 })); });
  offset = 279 * 60 - 200;
  await act(async () => {
    window.dispatchEvent(new window.Event("scroll"));
    grip.dispatchEvent(new window.PointerEvent("pointermove", { clientY: 228 }));
    changes([{ target: row(0), isIntersecting: false }]);
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
  });
  assert.ok(row(0).querySelector("[data-grip]") === grip, "captured grip element preserved");
  assert.equal(last.querySelector("svg"), null);
  await act(async () => { grip.dispatchEvent(new window.PointerEvent("pointerup", { clientY: 228 })); });
  assert.deepEqual(moves.at(-1), ["Set 0", "Set 279", undefined]);
});

test("desktop: windowing cuts the 280-deck DOM by more than half vs. the no-observer fallback", async (t) => {
  window.localStorage.clear();
  const root = createRoot(main);
  try {
    await act(async () => root.render(createElement(DecksPage)));
    const initial = main.querySelectorAll("*").length;
    Object.assign(globalThis, { IntersectionObserver: undefined });
    await act(async () => root.render(createElement(DecksPage, { key: "fallback" })));
    assert.equal(observed.size, 0);
    assert.equal(tallies(), decks.length);
    const eager = main.querySelectorAll("*").length;
    t.diagnostic(`Synthetic Library elements: ${initial} initial, ${eager} eager`);
    assert.ok(initial < eager / 2);
  } finally {
    Object.assign(globalThis, { IntersectionObserver: Observer });
    await act(() => root.unmount());
  }
});

test.after(() => window.close());
