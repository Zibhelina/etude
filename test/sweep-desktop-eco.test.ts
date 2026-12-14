import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { runInContext } from "node:vm";
import { JSDOM } from "jsdom";
import katex from "katex";
import { marked } from "marked";
import { windowBounds } from "../desktop/window-bounds.ts";
import { createDesktopI18n } from "../desktop/i18n.ts";
import { Etude } from "../src/core/engine.ts";
import { applyCardI18n } from "../runtime/i18n.js";
import math from "../runtime/mathexpr.js";
import { buildDocsSite } from "../site/docs-build.ts";
import { gradeCode } from "../site/grade-code.ts";
import { initSandbox, runScript } from "../src/core/sandbox.ts";
import { createTranslator, formatMessage, resolveLocale } from "../src/i18n/index.ts";

const root = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const load = (path: string) => import(new URL("../" + path, import.meta.url).href);

function scratch(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "etude test "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("desktop keeps the launch token on the engine origin, including default ports", async () => {
  const { Engine } = await load("desktop/engine.ts");
  const engine = new Engine("http://127.0.0.1:80", "test", "db", "1", null);
  assert.equal(engine.remote, false);
  for (const path of ["/notes", "//elsewhere.invalid/notes", "/\\elsewhere.invalid", "https://elsewhere.invalid"]) {
    const url = new URL(engine.url(path + "?q=1#tab"));
    assert.equal(url.origin, "http://127.0.0.1");
    assert.ok(engine.contains(url.href));
    assert.equal(url.searchParams.get("token"), "test");
    assert.equal(url.searchParams.get("q"), "1");
    assert.equal(url.hash, "#tab");
  }
});

test("restore requires a reachable title bar and fits a smaller remaining display", () => {
  const area = { x: 0, y: 0, width: 1024, height: 768 };
  const size = { width: 800, height: 600 };
  for (const [x, y] of [[1023, 0], [0, -550], [0, 765], [-900, 64]]) {
    assert.deepEqual(windowBounds({ ...size, x, y }, [area], area), size);
  }
  const saved = { ...size, x: -900, y: 64 };
  assert.deepEqual(windowBounds(saved, [area, { ...area, x: -1024 }], area), saved);
  assert.deepEqual(windowBounds({ width: 4000, height: 2000 }, [area], area), { width: 1024, height: 768 });
});

test("desktop tolerates null preferences and blocks direct engine navigation in web tabs", async (t) => {
  const dir = scratch(t);
  writeFileSync(join(dir, "desktop.json"), "null");
  const stub = `
    export const app = { isPackaged: true, getPath: () => ${JSON.stringify(dir)} };
    export const dialog = {}, Menu = {}, clipboard = {}, nativeTheme = {}, shell = {}, webContents = {};
    export const session = { fromPartition: () => session, setPermissionRequestHandler() {}, setPermissionCheckHandler() {},
      webRequest: { onBeforeRequest(fn) { session.check = fn; }, onHeadersReceived() {} } };`;
  const url = "data:text/javascript," + encodeURIComponent(stub);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      return specifier === "electron" ? { shortCircuit: true, url } : next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  assert.equal((await load("desktop/integrate.ts")).remoteSetting(), undefined);
  const { session } = await import(url);
  const { protectWeb } = await load("desktop/web.ts");
  protectWeb((url: string) => url.startsWith("http://127.0.0.1/"));
  for (const [url, cancel] of [["http://127.0.0.1/notes", true], ["https://example.invalid/", false]]) {
    session.check({ url, resourceType: "mainFrame" }, (result: unknown) => assert.deepEqual(result, { cancel }));
  }
});

test("engine resolves relative collection paths before changing the child's working directory", async (t) => {
  const stub = `import { EventEmitter } from "node:events";
    export let options;
    export const utilityProcess = { fork(_file, _args, opts) {
      options = opts;
      return Object.assign(new EventEmitter(), { kill() { this.emit("exit", 0); } });
    } };`;
  const url = "data:text/javascript," + encodeURIComponent(stub);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      return specifier === "electron" ? { shortCircuit: true, url } : next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  const child = await import(url);
  t.mock.method(globalThis, "fetch", async () => {
    if (!child.options) throw new Error("offline", { cause: { code: "ECONNREFUSED" } });
    return Response.json({ dbPath: child.options.env.ETUDE_DB, version: "1" });
  });
  const { Engine } = await load("desktop/engine.ts");
  const env = { ETUDE_HOME: "relative", ETUDE_DB: "relative/test.db" };
  const engine = await Engine.start({ root: scratch(t), env, log() {}, output() {} });
  engine.stop();
  assert.equal(child.options.env.ETUDE_DB, join(process.cwd(), env.ETUDE_DB));
  assert.equal(child.options.env.ETUDE_HOME, join(process.cwd(), env.ETUDE_HOME));
});

test("AppImage installation preserves an existing command outside PATH", { skip: process.platform !== "linux" }, (t) => {
  const home = scratch(t);
  const bin = join(home, ".local", "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "etude"), "other", { mode: 0o755 });
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { registerHooks } from "node:module";
    registerHooks({ resolve(id, context, next) {
      return id === "electron" ? { shortCircuit: true, url: "data:text/javascript,export const app={isPackaged:true}" } : next(id, context);
    }});
    const { installCommand } = await import("./desktop/command.ts");
    const result = await installCommand({ PATH: "" }, k => k);
    if (result.ours || result.canInstall) process.exitCode = 1;
  `], { cwd: root, env: { ...process.env, HOME: home, APPIMAGE: join(home, "test.AppImage") }, encoding: "utf8" });
  assert.equal(readFileSync(join(bin, "etude"), "utf8"), "other");
  assert.equal(result.status, 0, result.stderr);
});

test("locale resolution honors script before region and ignores extension subtags", () => {
  assert.equal(resolveLocale("zh_Hans_HK"), "zh-CN");
  assert.equal(resolveLocale("zh-Hant-CN"), "zh-TW");
  assert.equal(resolveLocale("zh-CN-x-tw"), "zh-CN");
  const t = createTranslator({ locale: "ja", catalog: {}, fallbackCatalog: { constructor: "fallback" } });
  assert.equal(t("constructor"), "fallback");
  assert.equal(t("toString"), "toString");
  assert.equal(formatMessage("{constructor} {n}", "en", { n: 1 }), "{constructor} 1");
});

test("installed CLI can load both shared widget modules under node_modules", (t) => {
  const dir = join(scratch(t), "node_modules", "etude");
  for (const path of ["bin", "src/shared", "web/src/lib", "src/cli"]) mkdirSync(join(dir, path), { recursive: true });
  const shared = ["src/shared/widget-ui-css.ts", "src/shared/etude-widgets-runtime.ts", "web/src/lib/widget-ui-css.ts", "web/src/lib/etude-widgets-runtime.ts"];
  for (const path of ["package.json", "bin/etude.js", ...shared]) copyFileSync(join(root, path), join(dir, path));
  writeFileSync(join(dir, "src/cli/main.ts"), shared.map(path => `import "../../${path}";`).join("\n"));
  const run = spawnSync(process.execPath, ["bin/etude.js"], { cwd: dir, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
});

test("pack check without inputs fails and docs check works from a path containing spaces", (t) => {
  const empty = spawnSync(process.execPath, ["scripts/check-pack.ts"], { cwd: root, encoding: "utf8" });
  assert.equal(empty.status, 2);
  assert.match(empty.stderr, /Usage:/);
  const dir = scratch(t);
  mkdirSync(join(dir, "scripts"));
  mkdirSync(join(dir, "docs"));
  symlinkSync(join(root, "src"), join(dir, "src"), "junction");
  copyFileSync(join(root, "scripts/gen-cli-docs.ts"), join(dir, "scripts/gen-cli-docs.ts"));
  writeFileSync(join(dir, "docs/cli.md"), "stale");
  const check = spawnSync(process.execPath, ["scripts/gen-cli-docs.ts", "--check"], { cwd: dir, encoding: "utf8" });
  assert.equal(check.status, 1);
  assert.match(check.stderr, /out of date/);
});

await initSandbox();
function script(path: string, args: Record<string, unknown>, seed = 1) {
  return runScript<any>(read("types/" + path + ".js"), { params: [...Object.keys(args), "rng"], args, seed, where: path });
}

// Run the actual card scripts against the frame API with a structured-cloning parent.
function frame(t: TestContext, type: string, view = {}, answer: unknown = null) {
  const dom = new JSDOM('<div id="card"></div>', { runScripts: "outside-only" });
  const { window } = dom;
  t.after(() => window.close());
  const messages: { type: string; answer?: unknown; ready?: boolean }[] = [];
  Object.assign(window, {
    marked, katex, math, applyCardI18n, cardAudio: () => ({}),
    ResizeObserver: class { observe() {} },
    postMessage: (msg: { type: string }) => messages.push(structuredClone(msg)),
  });
  Object.defineProperty(window.HTMLCanvasElement.prototype, "getContext", { value: () => ({}) });
  const source = read("runtime/runtime.js").replace(/^import .*$/gm, "").replace(/import\.meta\.url/g, "location.href")
    .replace(/^export function /gm, "function ").replace(/^export \{.*$/gm, "");
  const context = dom.getInternalVMContext();
  const { createApi, expand } = runInContext(source + "\nforwardKeys(); ({createApi, expand})", context);
  const api = createApi({ view, answer });
  api.root.innerHTML = expand(read("types/" + type + "/template.html"), view);
  runInContext("(etude => {\n" + read("types/" + type + "/card.js") + "\n})", context)(api);
  return { api, window, messages, expand };
}

test("frame plurals honor numeric parameters and leave absent placeholders alone", (t) => {
  const { api } = frame(t, "typed");
  api._locale("en", { count: { one: "{items} item", other: "{items} items" } });
  assert.equal(api.t("count", { items: 1 }), "1 item");
  assert.equal(api.t("count", { items: 2 }), "2 items");
  assert.equal(api.t("label", "{constructor} {n}", { n: 2 }), "{constructor} 2");
});

test("IME confirmation does not submit or forward a shortcut", (t) => {
  const { api, window, messages } = frame(t, "typed");
  const input = api.$("input");
  const enter = (isComposing: boolean, ctrlKey = false) => input.dispatchEvent(new window.KeyboardEvent("keydown", {
    key: "Enter", isComposing, ctrlKey, bubbles: true, cancelable: true,
  }));
  enter(true);
  enter(true, true);
  assert.equal(messages.length, 0);
  enter(false);
  assert.equal(messages[0].type, "submit");
});

test("frame retries a failed clone and resolves a saved run even if a progress listener throws", async (t) => {
  const { api, messages, expand } = frame(t, "typed");
  assert.equal(expand("{{constructor}}|{{toString}}", {}), "|");
  assert.throws(() => api.asset("constructor"), /unknown asset/);
  assert.throws(() => api.submit(() => 0), /clone/i);
  api.submit(7);
  api.submit(8);
  assert.deepEqual(messages.map(m => m.answer), [7]);
  let progress;
  api.onProgress(() => { throw new Error("bad listener"); });
  api.onProgress((value: unknown) => { progress = value; });
  const pending = api.record({ score: 1 });
  api._recordResult(1, true, { progress: 3 });
  assert.deepEqual(await pending, { progress: 3 });
  assert.equal(progress, 3);
  assert.equal(messages.at(-1)?.type, "error");
});

test("cloze preserves adjacent answers, uppercase text and balanced TeX braces", (t) => {
  const text = String.raw`{{a}}{{b}}MAX $x^{{{2}}}$ {{\frac{1}{2}}} ⟦99⟧ ⟦0⟧ ETUDEBLANKAX`;
  const { view, key } = script("cloze/prepare", { fields: { text } });
  assert.deepEqual(key.answers, [["a"], ["b"], ["2"], ["\\frac{1}{2}"]]);
  const { api } = frame(t, "cloze", view);
  assert.equal(api.$$("input").length, 4);
  assert.match(api.root.textContent, /MAX/);
  assert.match(api.root.textContent, /⟦99⟧ ⟦0⟧ ETUDEBLANKAX/);
});

test("numeric examples and revealed solutions meet the configured tolerance", (t) => {
  const { view, key } = script("numeric/prepare", { fields: { answer: 1234567.89, tolerance: 0, unit: "m" } });
  const answer = script("numeric/demo", { key });
  const grade = script("numeric/grade", { key, answer });
  assert.equal(grade.score, 1);
  const { api } = frame(t, "numeric", view, answer);
  api._result({ grade, key, answer });
  assert.equal(api.$(".expected").textContent, "1234567.89 m");
});

test("equation scores are scale independent and unordered matches can be reassigned", () => {
  for (const [a, b] of [["0.00000001*x=0", "x=1"], ["x/1000000000=1/1000000000", "x=2"], ["x=x", "x"], ["x=1/0", "1/0"]]) {
    assert.equal(math.equivalent(a, b).equal, false, a);
    assert.equal(math.equivalent(b, a).equal, false, b);
  }
  assert.equal(math.equivalent("0.00000000000001*x=0", "x=0").equal, true);
  const list = "1.0000004,1", expected = "1,1.0000012";
  assert.equal(math.check(list, expected).score, 1);
  assert.equal(math.check(list, expected, { ordered: true }).score, 0.5);
});

test("order cannot start solved or count an unknown extra step as correct", () => {
  const { view, key } = script("order/prepare", { fields: { steps: ["1", "2", "3"] } }, 2677);
  assert.notDeepEqual(view.blocks.map((b: { id: string }) => b.id), key.order);
  const grade = script("order/grade", { key, answer: ["gone", ...key.order] });
  assert.ok(grade.score < 1);
  assert.deepEqual(grade.details.inOrder, key.order);
});

test("matching discards links to removed options", (t) => {
  const view = { left: [{ id: "l0", text: "a" }], right: [{ id: "r0", text: "b" }] };
  const { api, messages } = frame(t, "match", view, { l0: "r0", l4: "r4" });
  api.submit();
  assert.deepEqual(messages.at(-1)?.answer, { l0: "r0" });
});

test("occlusion accepts a valid longer alias despite a short tie, but rejects another box's label", () => {
  for (const answers of [["cat", "caste"], ["caste", "cat"]]) {
    const grade = (others: unknown[]) => script("occlusion/grade", { key: { answers, others }, answer: "cast" });
    assert.equal(grade([]).score, 1);
    assert.equal(grade([{ answers: ["cast"] }]).score, 0);
  }
});

test("empty submissions cannot earn full credit from an empty key or an optional regex", () => {
  assert.equal(script("typed/grade", { view: { match: "regex" }, key: { answers: [".*"] }, answer: "" }).score, 0);
  assert.equal(script("mcq/grade", { view: {}, key: { correct: [] }, answer: [] }).score, null);
  assert.equal(script("order/grade", { key: { order: [] }, answer: [] }).score, null);
});

test("palm contact cannot finish a pen stroke, and saved image text stays inside src", (t) => {
  const { api, window, messages } = frame(t, "draw");
  const canvas = api.$("canvas");
  const pointer = (event: string, id: number) => canvas.dispatchEvent(Object.assign(new window.Event(event), {
    pointerId: id, pointerType: id === 1 ? "pen" : "touch", clientX: 20, clientY: 30, button: 0, buttons: 1, pressure: 0.5,
  }));
  pointer("pointerdown", 1);
  pointer("pointerdown", 2);
  pointer("pointerup", 2);
  assert.equal(messages.at(-1)?.ready, false);
  pointer("pointerup", 1);
  assert.equal(messages.at(-1)?.ready, true);

  const saved = frame(t, "draw").api;
  saved.root.append(saved.$("template").content);
  const image = 'pic" title="extra';
  saved._result({ key: {}, answer: { image } });
  const img = saved.$(".dr-mine img");
  assert.equal(img.getAttribute("src"), image);
  assert.equal(img.hasAttribute("title"), false);
});

test("code tests compare JSON by value, report thrown null and run without host globals", async () => {
  const args = {
    answer: "function f(){throw null}", view: { language: "js" },
    key: { tests: [["f()", 1], ["({b:2,a:1})", { a: 1, b: 2 }], ["[NaN]", [null]], ["typeof document", "undefined"], ["typeof process", "undefined"], ["typeof key", "undefined"]] },
  };
  const site = await gradeCode(read("types/code/grade.js"), args);
  assert.deepEqual(site.details.tests.map((row: { ok: boolean }) => row.ok), [false, true, false, true, true, true]);
  assert.deepEqual(site, script("code/grade", args));
});

test("private cloze and numeric answers stay out of study metadata and public home fields", async (t) => {
  const engine = await Etude.open(":memory:", { home: scratch(t) });
  t.after(() => engine.close());
  engine.upsertItem({ id: "gap", type: "cloze", deck: "T", fields: { text: "Fill {{hidden}}." } });
  engine.upsertItem({ id: "sum", type: "numeric", deck: "T", fields: { prompt: "Sum?", parts: [{ label: "total", answer: 45678 }] } });
  for (const card of engine.deckHome("T").cards) {
    const study = engine.present(card.cardId, 1);
    assert.doesNotMatch(JSON.stringify(card.fields), /hidden|45678/);
    assert.doesNotMatch(study.title, /hidden|45678/);
    assert.doesNotMatch(JSON.stringify(study.view), /hidden|45678/);
    assert.match(JSON.stringify(study.view), card.type === "cloze" ? /Fill/ : /total/);
  }
});

test("multiple correct choices remain answerable after a single-select import", () => {
  const options = [{ text: "a", correct: true }, { text: "b", correct: true }, { text: "c", correct: false }];
  const { view, key } = script("mcq/prepare", { fields: { options, multiple: false } });
  assert.equal(view.multiple, true);
  assert.equal(script("mcq/grade", { view, key, answer: ["o0", "o1"] }).score, 1);
});

test("desktop falls back to English if a catalog contains null", (t) => {
  const root = scratch(t);
  const dir = join(root, "i18n", "locales");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "en.json"), JSON.stringify({ action: "Open" }));
  writeFileSync(join(dir, "ja.json"), "null");
  const desktop = createDesktopI18n({ root, systemLocales: () => ["ja"], allowPseudo: false });
  assert.equal(desktop.t("action"), "Open");
});

function sitePage(t: TestContext, html: string, url: string) {
  const { window } = new JSDOM(html, { url, runScripts: "outside-only", pretendToBeVisual: true });
  t.after(() => window.close());
  Object.assign(window, {
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    IntersectionObserver: class { observe() {} },
  });
  return window;
}

test("download pages ignore unknown tabs, show the Node requirement and wire the donation link", (t) => {
  const count = JSON.parse(read("examples/showcase.pack.json")).items.length;
  for (const dir of ["site/src", "site/locales/pt-BR"]) {
    const w = sitePage(t, read(dir + "/download.html"), "https://example.invalid/download.html#constructor");
    const doc = w.document;
    w.eval(read("site/src/assets/download.js"));
    assert.match(doc.body.textContent!, new RegExp(count + " cards"));
    assert.notEqual(doc.querySelector("[data-panel]")!.getAttribute("data-show"), "constructor");
    const style = doc.createElement("style");
    style.textContent = read("site/src/assets/site.css");
    doc.head.append(style);
    doc.querySelector<HTMLElement>('[data-os="mac"]')!.click();
    doc.querySelector<HTMLElement>("[data-term-toggle]")!.click();
    const steps = doc.querySelector("[data-term-install]")!;
    assert.equal(w.getComputedStyle(steps).display, "block");
    const version = dir.endsWith("pt-BR") ? "v24 ou mais recente" : "v24 or newer";
    assert.match(doc.querySelector("[data-node-cmd]")!.textContent!, new RegExp("node --version\\s+# " + version));
    const link = doc.querySelector<HTMLAnchorElement>("[data-mac-main]")!;
    link.addEventListener("click", e => e.preventDefault());
    link.click();
    assert.ok(doc.querySelector('[data-dl-thanks]:not([hidden]) a[href^="https://ko-fi.com/"]'));
    doc.querySelector<HTMLElement>('[data-os="web"]')!.click();
    assert.equal(w.getComputedStyle(steps).display, "none");
  }
});

test("docs mirrors resolve prose after inline fences and same-page search releases scrolling", async (t) => {
  const outDir = scratch(t);
  mkdirSync(join(outDir, "vs"));
  for (const path of ["llms.txt", "download.html", "sync.html", "compare.html", "for.html", "tutorials.html", "gallery.html", "vs/anki.html", "vs/remnote.html", "vs/notion.html", "vs/obsidian.html", "vs/quizlet.html"]) {
    writeFileSync(join(outDir, path), "");
  }
  buildDocsSite({ siteDir: join(root, "site"), outDir, footerHtml: "", version: "1" });
  const docFile = (name: string) => readFileSync(join(outDir, "docs", name), "utf8");
  const notebook = docFile("notebook.md");
  for (const target of ["search", "mcp"]) assert.ok(notebook.includes("](https://etude.study/docs/" + target + ")"));
  const w = sitePage(t, docFile("quickstart.html"), "https://example.invalid/docs/quickstart");
  w.fetch = async () => new Response(docFile("search-index.json"));
  w.eval(read("site/src/assets/docs.js"));
  const doc = w.document;
  const input = doc.querySelector<HTMLInputElement>("#docs-search-input")!;
  const modal = doc.querySelector<HTMLElement>("#docs-search-modal")!;
  for (const method of ["mouse", "keyboard"]) {
    doc.querySelector<HTMLElement>("[data-docs-search-open]")!.click();
    input.value = "2. Make a card";
    input.dispatchEvent(new w.Event("input"));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(modal.hidden, false);
    const selected = doc.querySelector<HTMLAnchorElement>('.docs-search-item[aria-selected="true"]')!;
    assert.equal(selected.hash, "#2-make-a-card");
    if (method === "mouse") selected.click();
    else input.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    assert.ok(modal.hidden);
    assert.ok(!doc.documentElement.classList.contains("nav-locked"));
  }
});

test("repeated copies restore the original docs button label", async (t) => {
  const w = sitePage(t, '<button data-copy-page>Copy page</button>', "https://example.invalid/docs/");
  Object.defineProperty(w.navigator, "clipboard", { value: { writeText: async () => {} } });
  w.fetch = async () => new Response("page");
  const resets: (() => void)[] = [];
  w.setTimeout = (fn: () => void) => resets.push(fn);
  w.eval(read("site/src/assets/docs.js"));
  const button = w.document.querySelector("button")!;
  for (let i = 0; i < 2; i++) {
    button.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(button.textContent, "Copied");
  }
  resets.at(-1)!();
  assert.equal(button.textContent, "Copy page");
});

test("preview server survives malformed paths and preserves query strings on redirects", async (t) => {
  const dir = scratch(t);
  mkdirSync(join(dir, "tools"));
  mkdirSync(join(dir, "dist", "docs"), { recursive: true });
  writeFileSync(join(dir, "dist", "index.html"), "home");
  copyFileSync(join(root, "site/tools/serve.mjs"), join(dir, "tools/serve.mjs"));
  const child = spawn(process.execPath, ["tools/serve.mjs", "0"], { cwd: dir });
  try {
    const [data] = await once(child.stdout, "data", { signal: AbortSignal.timeout(5000) });
    const base = String(data).trim();
    for (const path of ["", "etude/"]) assert.equal(await (await fetch(base + path)).text(), "home");
    assert.equal((await fetch(base + "%")).status, 400);
    const result = await fetch(base + "etude/docs?q=study", { redirect: "manual" });
    assert.equal(result.status, 301);
    assert.equal(result.headers.get("location"), "/etude/docs/?q=study");
  } finally {
    // Windows locks the child's working directory until it exits. Stop it before scratch's cleanup hook.
    if (child.exitCode == null && child.signalCode == null) {
      const done = once(child, "close");
      child.kill();
      await done;
    }
  }
});
