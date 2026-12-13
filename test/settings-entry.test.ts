import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { transformSync } from "rolldown/experimental";
import { draftOf } from "../web/src/components/settings-model.ts";
import { settingsChanges } from "../web/src/components/settings-changes.ts";

const saved = draftOf({ dayStartHour: 4, learnAheadMinutes: 20, ai: {
  gradingEnabled: false, assistantEnabled: false, language: "English", autoFeedback: "never",
  feedback: null, decision: null, vision: null,
} });

test("Study saves only its edits, even with an incomplete saved provider", () => {
  const older = { ...saved, ai: { ...saved.ai, localUrl: "unfinished" } };
  const changes = settingsChanges(older, { ...older, newPerDay: 5 });
  assert.deepEqual(changes.patch, { newPerDay: 5 });
  assert.equal(changes.invalid, false);
  assert.deepEqual(changes.errors, {});
  assert.equal(settingsChanges(saved, { ...saved, newPerDay: NaN }).invalid, true);
});

test("an unfinished AI edit can be kept while saving study changes, never submitted", () => {
  const draft = { ...saved, ai: { ...saved.ai, localUrl: "bad url" } };
  assert.equal(settingsChanges(saved, draft).invalid, true);
  const changes = settingsChanges(saved, { ...draft, showCardTimer: true });
  assert.equal(changes.studyOnly, true);
  assert.equal(changes.invalid, false);
  assert.deepEqual(changes.patch, { showCardTimer: true });
  assert.ok(changes.errors.localUrl);
  const valid = { ...saved.ai, assistantEnabled: true };
  assert.equal(settingsChanges(saved, { ...saved, ai: valid }).patch.ai?.assistantEnabled, true);
});

// Run the real sign-in, Sync and disclosure controls without any network access.
const { window } = new JSDOM('<div id="root"></div>', { url: "https://example.org/settings" });
const { document } = window;
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, "localStorage", { value: window.localStorage, configurable: true });
for (const key of ["HTMLInputElement", "HTMLElement", "Element", "Node", "Event", "CustomEvent", "MutationObserver", "getComputedStyle"]) {
  Object.assign(globalThis, { [key]: window[key] });
}
const calls: unknown[] = [];
const fixture = {
  browser: false,
  initialSync: null as Record<string, unknown> | null,
  navigate: (url: string) => calls.push(url),
  account: {
    status: async () => ({ signedIn: false, server: "https://sync.etude.study" }),
    signin: async (email: string) => calls.push(["account", email]),
  },
  jsonFetch: async (method: string, path: string, body: unknown) => {
    if (method === "GET" && fixture.initialSync) return { res: { ok: true }, data: fixture.initialSync };
    if (method === "POST") calls.push([path, body]);
    const configured = method === "POST";
    const kind = (body as { folder?: string })?.folder ? "folder" : "cloud";
    return { res: { ok: true }, data: { configured, bound: false, kind: configured ? kind : null, hasKeys: true, pending: 0 } };
  },
};
Object.assign(globalThis, { fixture });
const stubs: Record<string, string> = {
  "@/lib/api": "export const relative = String, api = {}",
  "@/lib/reduce-motion": "export const prefersReducedMotion = () => true, useReducedMotion = () => true",
  "@/lib/i18n": "export const t = String, useI18n = () => ({ t }), fmtDate = String, fmtDateTime = String, fmtFixedPercent = String, fmtNumber = String, fmtUsd = String, localizedStoreSafeMessage = String, translateApiError = String",
  "@/lib/account": "export const ACCOUNT_EVENT = 'account', account = globalThis.fixture.account, AccountApiError = Error, passkeysHere = () => false, bytes = String, walletQuota = Number, walletWarning80 = Boolean, openOutsideAsync = null, getPasskey = null, createPasskey = null",
  "@/lib/http": "export const jsonFetch = globalThis.fixture.jsonFetch",
  "@/lib/transport": "export const isLocal = () => globalThis.fixture.browser",
  "@/lib/platform": "export const isNativeApp = () => false, desktopApp = () => null, isIOSApp = () => false, canShowPurchases = () => true",
  "@/lib/router": "export const navigate = globalThis.fixture.navigate",
  "@/lib/sync": "export const shareStatus = () => {}",
  "@/lib/storekit": "export const STOREKIT_EVENT = 'storekit', canBuyInApp = () => false, inAppCreditPackIds = () => [], inAppProductIds = () => [], storeSource = String",
  "@/lib/local-url": "export const saveBlobFile = null",
  "@/components/app-store-plans": "export const SyncPlansPage = null, AppStoreCreditPacks = null, AppStoreManage = null, BRAND_BUTTON = ''",
  "@/components/type-editor/starter": "export const download = null",
  "@/components/ui/smooth-fold": "export const SmoothFold = null",
};
const hooks = registerHooks({
  resolve(id, context, next) {
    if (stubs[id]) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stubs[id])}` };
    if (id.startsWith("@/")) return { shortCircuit: true, url: new URL(`../web/src/${id.slice(2)}.${id.includes("components/") ? "tsx" : "ts"}`, import.meta.url).href };
    return next(id, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const out = transformSync(url, readFileSync(new URL(url), "utf8"), { lang: "tsx", jsx: { runtime: "automatic" } });
    return { shortCircuit: true, format: "module", source: out.code };
  },
});
const source = "../web/src/components/settings-sync.tsx";
const { SyncSection } = await import(source);
hooks.deregister();
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const button = (key: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === key)!;
const fill = async (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
});

test("normal Settings keeps credentials closed; folder setup requires an explicit submit and still needs unlock", async (t) => {
  const root = createRoot(document.getElementById("root")!);
  t.after(async () => { await act(async () => root.unmount()); });
  calls.length = 0;
  await act(async () => root.render(createElement(SyncSection)));
  assert.match(document.body.textContent!, /settings.page.savedDevice/);
  assert.equal(document.querySelector("input"), null);
  await act(async () => button("settings.page.otherSync").click());
  assert.ok(document.querySelector('input[autocomplete="url"]'));
  await fill(document.querySelector('input[autocomplete="off"]')!, "/example/shared");
  assert.equal(document.querySelector('input[type="email"]'), null);
  assert.deepEqual(calls, []);
  await act(async () => button("sync.setup.useThisFolder").click());
  assert.deepEqual(calls, [["/api/sync/setup", { folder: "/example/shared" }]]);
  assert.ok(document.querySelector('input[type="password"]'));
});

for (const configured of [true, false]) test(`Settings switches unfinished cloud setup to a folder with Sync ${configured ? "on" : "off"}`, async (t) => {
  const root = createRoot(document.getElementById("root")!);
  t.after(async () => { fixture.initialSync = null; await act(async () => root.unmount()); });
  calls.length = 0;
  fixture.initialSync = { configured, kind: "cloud", server: "https://sync.etude.study", bound: false };
  await act(async () => root.render(createElement(SyncSection)));
  await act(async () => button("settings.page.otherSync").click());
  await fill(document.querySelector('input[autocomplete="off"]')!, "/example/shared");
  assert.deepEqual(calls, []);
  await act(async () => button("sync.setup.useThisFolder").click());
  assert.ok(document.querySelector('input[type="password"]'));
  assert.deepEqual(calls, [["/api/sync/setup", { folder: "/example/shared" }]]);
  await act(async () => button("settings.page.otherSync").click());
  await act(async () => button("sync.action.cancel").click());
  assert.ok(document.querySelector('input[type="password"]'));
  assert.equal(calls.length, 1);
});

test("direct browser entry opens sign-in with a way home and no folder option", async (t) => {
  const root = createRoot(document.getElementById("root")!);
  t.after(async () => { await act(async () => root.unmount()); });
  calls.length = 0;
  fixture.browser = true;
  await act(async () => root.render(createElement(SyncSection, { direct: true })));
  assert.match(document.body.textContent!, /settings.page.savedBrowser/);
  await fill(document.querySelector('[data-account-signin] input[type="email"]')!, "student@example.org");
  assert.deepEqual(calls, []);
  await act(async () => button("sync.account.signin.emailCode").click());
  assert.ok(document.querySelector('input[autocomplete="one-time-code"]'));
  await act(async () => button("settings.page.otherSync").click());
  assert.ok(document.querySelector('input[autocomplete="url"]'));
  assert.equal(document.querySelector('input[autocomplete="off"]'), null);
  await act(async () => button("settings.page.backHome").click());
  assert.deepEqual(calls, [["account", "student@example.org"], "/start"]);
});

test("custom server setup validates the endpoint before requesting a sign-in code", async (t) => {
  const root = createRoot(document.getElementById("root")!);
  t.after(async () => { await act(async () => root.unmount()); });
  calls.length = 0;
  fixture.browser = true;
  await act(async () => root.render(createElement(SyncSection)));
  await act(async () => button("settings.page.otherSync").click());
  const server = document.querySelector<HTMLInputElement>('input[autocomplete="url"]')!;
  await fill(document.querySelector('input[type="email"]')!, "student@example.org");
  await fill(server, "not a URL");
  await act(async () => button("sync.setup.sendCode").click());
  assert.deepEqual(calls, []);
  assert.match(document.body.textContent!, /sync.validation.enterServerUrl/);
  await fill(server, "https://sync.example.org");
  await act(async () => button("sync.setup.sendCode").click());
  assert.deepEqual(calls, [
    ["/api/sync/setup", { server: "https://sync.example.org" }],
    ["/api/sync/signin", { email: "student@example.org" }],
  ]);
  assert.ok(document.querySelector('input[autocomplete="one-time-code"]'));
});
