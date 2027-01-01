import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { after, test, type TestContext } from "node:test";
import { JSDOM } from "jsdom";
import { transformSync } from "rolldown/experimental";
import { BUILTIN_THEMES } from "../src/core/themes.ts";

const { window } = new JSDOM('<div id="root"></div>', { url: "https://example.org/settings" });
const { document, history } = window;
after(() => window.close());
const observed = new Map<Element, IntersectionObserverCallback>();
class Observer {
  callback: IntersectionObserverCallback;
  constructor(callback: IntersectionObserverCallback) { this.callback = callback; }
  observe(el: Element) { observed.set(el, this.callback); }
  unobserve(el: Element) { observed.delete(el); }
  disconnect() { for (const [el, cb] of observed) if (cb === this.callback) observed.delete(el); }
}
const saved = { dayStartHour: 4, learnAheadMinutes: 20, ai: {
  gradingEnabled: false, assistantEnabled: false, language: "English", autoFeedback: "never",
  feedback: null as { kind: string; model: string } | null, decision: null, vision: null,
} };
const fixture = { saved, themes: BUILTIN_THEMES.map(theme => ({ ...theme, builtin: true })), phone: false };
const frames = new Map<number, FrameRequestCallback>();
let frame = 0;
Object.assign(window, {
  IntersectionObserver: Observer, innerWidth: 1440, scrollTo: () => {}, CSS: { escape: String },
  requestAnimationFrame: (cb: FrameRequestCallback) => { frames.set(++frame, cb); return frame; },
  cancelAnimationFrame: (id: number) => frames.delete(id),
});
window.Element.prototype.scrollIntoView = () => {};
Object.assign(globalThis, { window, fixture, IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
});
for (const key of ["CSS", "document", "history", "location", "localStorage", "HTMLFormElement", "HTMLSelectElement", "HTMLInputElement", "HTMLElement", "Element", "Node", "Event", "CustomEvent", "MutationObserver", "getComputedStyle", "DocumentFragment", "IntersectionObserver", "requestAnimationFrame", "cancelAnimationFrame"]) {
  Object.defineProperty(globalThis, key, { value: window[key], configurable: true });
}

// Keep the real page, shortcuts and settings controls, isolating the collection and platform bridges.
const stubs: Record<string, string> = {
  "./settings.css": "export {}",
  "@/lib/api": "export const peekSettings = () => fixture.saved, api = { settings: async () => fixture.saved, themes: async () => ({ themes: fixture.themes, selected: 'snow' }) }",
  "@/lib/i18n": `export const currentLocale = () => 'en', fmtHour = String, fmtPercent = String, fmtFixed = String, fmtNumber = String, fmtUsd = String, fmtFixedPercent = String, localeInfo = () => null, PSEUDO_LOCALE = 'en-XA',
    t = k => ['settings.shortcuts.vim.title', 'settings.search.a69e25b2f0'].includes(k) ? 'Teclas Vim' : k,
    useI18n = () => ({ t, locale: 'en', pref: 'auto', localeName: String, availableLocales: [] })`,
  "@/lib/router": "export const ReplaceRouteContext = fixture.context, useLocation = () => ({ hash: location.hash, params: new URLSearchParams() }), appPath = () => '/settings', navigate = () => {}",
  "@/lib/account": "export const account = {status: async () => null}, peekAccountStatus = () => null, openMail = null, openOutsideAsync = null, walletWarning80 = Boolean, chatModelsOf = null",
  "@/lib/platform": "export const isNativeApp = () => false, desktopApp = () => null, canShowPurchases = () => true",
  "@/lib/device": "export const isPhone = () => fixture.phone, usePhone = isPhone, useNarrow = isPhone, dialogClasses = () => ''",
  "@/lib/phone": "export const usePhone = () => fixture.phone",
  "@/lib/vim": "export const useVimMode = () => false, setVimMode = null",
  "@/lib/native": "export const serverless = () => false, chatGptSignInHere = () => true, saveApiKey = null",
  "@/lib/http": "export const safeDecodeURIComponent = decodeURIComponent",
  "@/lib/storekit": "export const STOREKIT_EVENT = 'storekit', canBuyInApp = () => false, inAppCreditPackIds = () => []",
  "@/lib/reduce-motion": "export const prefersReducedMotion = () => true, useReduceMotion = () => 'auto', setReduceMotion = null",
  "@/lib/agent-profiles": "export const profilesApi = {}",
  "@/lib/app-zoom": "export const APP_ZOOM_MAX = 2, APP_ZOOM_MIN = 0.5, APP_ZOOM_PRESETS = [1], useAppZoom = () => [1], stepAppZoom = null",
  "@/lib/fun": "export const useFunMode = null, setFunMode = null",
  "@/lib/minimi-face": "export const useMinimiFace = null",
  "@/lib/minimi-hidden": "export const setMinimiHidden = null, useMinimiHidden = null",
  "@/lib/local-url": "export const saveBlobFile = null, useEtudeSrc = s => s",
  "@/lib/sounds": "export const useSounds = () => true, playSound = null, setSounds = null",
  "@/lib/deck-skins": "export const getPhoneDeckHeaderStyle = () => 'full-bleed', setPhoneDeckHeaderStyle = () => {}",
  "@/lib/agent-events": "export const prefillAskEtude = () => {}",
  "@/lib/spell-client": "export const preloadSpellLanguages = () => {}, retrySpellLanguage = null, useSpellManifest = () => ({}), useSpellStatuses = () => ({})",
  "@/components/settings-account": "export const ACCOUNT_EVENT = 'account'",
  "@/components/local-agents": "export const useLocalAgents = () => ({}), LocalAgents = () => null",
  "@/components/ai-consent": "export const useAiConsent = () => ({}), AiConsentBlocks = () => null",
};
for (const [name, members] of Object.entries({
  "deck-steps-input": "StepsInput", "profile-header": "ProfileHeader", avatar: "MyAvatar", "update-bar": "UpdateSettingsRow", logo: "Logo Wordmark",
  "settings-data": "DataSection", "settings-cleanup": "CleanupSection", "settings-sync": "SyncSection", "settings-desktop": "DesktopSection",
  "settings-privacy": "PrivacySection ActivitySection HiddenAuthorsSection", "settings-plugins": "PluginsSection", "feedback-dialog": "openFeedback",
  "code-editor": "CodeEditor", "card-frame": "CardFrame", holiday: "HolidayBlock", "minimi-faces": "useMinimiFaces",
  "settings-agents": "AskSettings", "settings-chatgpt": "ChatGptBlock", "ai-quick-connect": "AiQuickConnect", "app-store-plans": "AppStoreCreditPacks", markdown: "Markdown",
})) stubs[`@/components/${name}`] = members.split(" ").map(m => `export const ${m} = () => null;`).join("");
const { act, createContext, createElement } = await import("react");
Object.assign(fixture, { context: createContext(null) });
const { createRoot } = await import("react-dom/client");
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.endsWith(".css")) return { shortCircuit: true, url: "data:text/javascript," };
    if (/\.(webp|png|jpe?g|svg|mp3|wav|ogg)(\?.*)?$/.test(id)) return { shortCircuit: true, url: "data:text/javascript,export default ''" };
    if (stubs[id]) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stubs[id])}` };
    if (/^\.\.?\//.test(id) && /\/web\/src\/(?:components|pages)\//.test(context.parentURL ?? "")) {
      const bare = new URL(id.replace(/\.tsx?$/, ""), context.parentURL).href;
      const alias = `@/${bare.split("/web/src/")[1]}`;
      if (stubs[alias]) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stubs[alias])}` };
      const tsx = new URL(`${bare}.tsx`);
      const ts = new URL(`${bare}.ts`);
      return { shortCircuit: true, url: (existsSync(tsx) ? tsx : ts).href };
    }
    if (id.startsWith("@/")) return { shortCircuit: true, url: new URL(`../web/src/${id.slice(2)}.${id.includes("components/") && !["@/components/settings-model", "@/components/settings-changes"].includes(id) ? "tsx" : "ts"}`, import.meta.url).href };
    return next(id, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const out = transformSync(url, readFileSync(new URL(url), "utf8"), { lang: "tsx", jsx: { runtime: "automatic" } });
    return { shortCircuit: true, format: "module", source: out.code };
  },
});
const source = "../web/src/pages/settings.tsx";
const { SettingsPage } = await import(source);
hooks.deregister();

async function render(t: TestContext, hash = "", width = 1440) {
  history.replaceState(null, "", `/settings${hash}`);
  Object.assign(window, { innerWidth: width });
  const root = createRoot(document.getElementById("root")!);
  t.after(async () => {
    await act(async () => root.unmount());
    frames.clear();
    assert.equal(observed.size, 0);
  });
  await act(async () => root.render(createElement(SettingsPage)));
}

test("the wide page preserves the section index but skips distant controls until needed", async t => {
  await render(t);
  const initial = document.querySelectorAll("*").length;
  assert.equal(document.querySelectorAll("[data-group]").length, 9);
  assert.ok(document.querySelector('[data-group="study"] input'));
  assert.equal(document.querySelector("#vim-keys, #navigation, #ai"), null);
  const appearance = document.querySelector('[data-group="appearance"]')!;
  const callback = observed.get(appearance)!;
  await act(async () => callback([{ target: appearance, isIntersecting: true } as IntersectionObserverEntry], new IntersectionObserver(callback)));
  const control = document.querySelector("#navigation");
  assert.ok(control);
  assert.equal(observed.has(appearance), false);
  assert.equal(document.querySelector("#vim-keys, #ai"), null);
  await act(async () => document.querySelector<HTMLElement>('a[data-id="keys"]')!.click());
  assert.ok(document.querySelector("#vim-keys"));
  assert.ok(document.querySelector("#navigation") === control, "navigation control preserved");
  assert.ok(initial < document.querySelectorAll("*").length / 2, "most of the synthetic page should stay off the initial render path");
});

async function search(query: string) {
  const input = document.querySelector<HTMLInputElement>('input[type="search"]')!;
  await act(async () => {
    window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "/" }));
    assert.ok(document.activeElement === input, "search input focused");
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input, query);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await act(async () => { input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  await act(async () => {
    for (const [id, cb] of [...frames]) { frames.delete(id); cb(0); }
  });
}

test("localized keyboard search mounts the reference before landing on the matching row", async t => {
  await render(t);
  await search("Teclas");
  assert.equal(window.location.hash, "#keys");
  assert.ok(document.querySelector(".settings-flash #vim-keys"));
});

test("an endpoint search opens the fold even when AI controls were not mounted", async t => {
  fixture.saved = { ...saved, ai: { ...saved.ai, feedback: { kind: "chatgpt", model: "example" } } };
  t.after(() => { fixture.saved = saved; });
  await render(t);
  await search("vision model");
  assert.equal(window.location.hash, "#ai");
  assert.ok(document.querySelector('[data-disclosure="ai-endpoints"] button[aria-expanded="true"]'));
  assert.equal(document.querySelector("#vim-keys"), null);
});

test("a direct nested link mounts the matching section without waiting for intersection", async t => {
  await render(t, "#navigation");
  assert.ok(document.querySelector("#navigation"));
  assert.equal(document.querySelector("#vim-keys"), null);
});

test("Tab can traverse all controls in document order before the next animation frame", async t => {
  await render(t);
  await act(async () => {
    const tab = new window.KeyboardEvent("keydown", { key: "Tab", cancelable: true });
    window.dispatchEvent(tab);
    assert.equal(tab.defaultPrevented, false);
    assert.ok(document.querySelector("#vim-keys"));
    assert.ok(document.querySelector("#navigation"));
    assert.ok(document.querySelector("#ai"));
  });
});

test("split mode opens just the chosen section with no desktop placeholders", async t => {
  await render(t, "#keys", 900);
  assert.ok(document.querySelector("#vim-keys"));
  assert.equal(document.querySelectorAll("[data-group]").length, 1);
  assert.equal(observed.size, 0);
});

test("phone deep links retain the phone-specific keyboard reference", async t => {
  fixture.phone = true;
  t.after(() => { fixture.phone = false; });
  await render(t, "#keys", 390);
  assert.ok(document.querySelector('[data-settings-mode="phone"] #keys kbd'));
  assert.equal(document.querySelector("#vim-keys"), null);
  assert.equal(observed.size, 0);
});

test("without IntersectionObserver all sections remain available", async t => {
  Object.defineProperty(globalThis, "IntersectionObserver", { value: undefined, configurable: true });
  t.after(() => { Object.defineProperty(globalThis, "IntersectionObserver", { value: Observer, configurable: true }); });
  await render(t);
  assert.ok(document.querySelector("#navigation"));
  assert.ok(document.querySelector("#ai"));
  assert.ok(document.querySelector("#vim-keys"));
});
