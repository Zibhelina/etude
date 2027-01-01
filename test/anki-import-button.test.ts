import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import { transformSync } from "rolldown/experimental";

// Run the actual picker and Radix dialog. Only platform selection and the app
// boundary (requests, navigation, translations and notifications) are stubbed.
const { window } = new JSDOM('<div id="root"></div><textarea>draft</textarea>', { url: "https://example.org/start" });
const { document } = window;
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, "localStorage", { value: window.localStorage, configurable: true });
for (const key of ["HTMLElement", "HTMLInputElement", "Element", "Node", "NodeFilter", "CustomEvent", "MutationObserver", "getComputedStyle"]) {
  Object.assign(globalThis, { [key]: window[key] });
}
const routes: string[] = [];
const errors: string[] = [];
const reports: string[] = [];
const uploads: [string, boolean][] = [];
const api = {
  async importAnki(file: File, opts: { scheduling: boolean }) {
    uploads.push([file.name, opts.scheduling]);
    if (file.name === "broken.apkg") throw new Error("not an Anki package");
    return { items: { created: 5, updated: 1, unchanged: 3 }, cards: 12, reviews: 0, media: { files: 1 }, skipped: [] };
  },
};
Object.assign(globalThis, { api, routes, errors, reports });
const stubs: Record<string, string> = {
  "@/lib/api": "export const api = globalThis.api",
  "@/lib/agent-events": "export const announceDataChange = () => {}",
  "@/lib/i18n": "export const t = (k, p) => k + (p ? JSON.stringify(p) : ''), fmtNumber = String, useI18n = () => ({ t })",
  "@/lib/router": "export const navigate = url => globalThis.routes.push(url), addBeforeNavigate = () => () => {}",
  sonner: "export const toast = { error: msg => globalThis.errors.push(msg), success: (_, opts) => globalThis.reports.push(opts.description) }",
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
const source = "../web/src/components/anki-import-button.tsx";
const { AnkiImportButton } = await import(source);
hooks.deregister();
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const root = createRoot(document.getElementById("root")!);
let imported = 0;
let picker: HTMLInputElement;
let denied = false;
window.HTMLInputElement.prototype.click = function () {
  if (this.type !== "file") return window.HTMLElement.prototype.click.call(this);
  if (denied) throw new DOMException("Denied", "NotAllowedError");
  picker = this;
};
const select = async (name: string) => {
  const trigger = document.querySelector<HTMLButtonElement>("#root button")!;
  trigger.focus();
  trigger.click();
  assert.equal(picker.accept, ".apkg,.colpkg");
  assert.equal(picker.multiple, false);
  Object.defineProperty(picker, "files", { value: [new File(["data"], name)] });
  await act(async () => { picker.dispatchEvent(new window.Event("change")); });
};
const dialog = () => document.querySelector('[role="dialog"]');
const action = (key: string) => [...dialog()!.querySelectorAll("button")].find((button) => button.textContent === `decks.common.${key}`)!;

test("Anki import only writes after confirmation, and restores the draft on every exit without a result", async () => {
  await act(async () => { root.render(createElement(AnkiImportButton, { onImported: () => imported++ }, "Import")); });
  assert.equal(picker, undefined);
  denied = true;
  document.querySelector<HTMLButtonElement>("#root button")!.click();
  denied = false;
  assert.equal(errors[0], "decks.import.pickerFailed");
  await select("other.json");
  assert.equal(dialog(), null);
  await select("Sample.APKG");
  assert.equal(document.getElementById(dialog()!.getAttribute("aria-describedby")!)?.textContent, "Sample.APKG");
  await act(async () => { action("cancel").click(); });
  assert.equal(dialog(), null);
  assert.ok(document.activeElement === document.querySelector("#root button"), "trigger button regains focus");
  assert.deepEqual(uploads, []);
  await select("broken.apkg");
  await act(async () => { action("import").click(); });
  assert.equal(dialog(), null);
  assert.equal(errors.length, 3);
  assert.equal(document.querySelector("textarea")!.value, "draft");
  assert.deepEqual(routes, []);
  assert.equal(imported, 0);
  await select("Sample.colpkg");
  const scheduling = dialog()!.querySelector("input")!;
  assert.equal(scheduling.checked, true);
  await act(async () => { scheduling.click(); });
  await act(async () => { const submit = action("import"); submit.click(); submit.click(); });
  assert.deepEqual(uploads, [["broken.apkg", true], ["Sample.colpkg", false]]);
  assert.equal(imported, 1);
  assert.deepEqual(routes, ["/?library=1"]);
  assert.match(reports[0], /"created":"5".*"updated":"1".*"unchanged":"3".*"count":12/);
  await act(async () => { root.unmount(); });
  window.close();
});
