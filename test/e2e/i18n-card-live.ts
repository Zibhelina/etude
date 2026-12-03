// Live locale changes in result messages in real sandboxed card frames, against a scratch collection.
// Run after `npm run build`: PLAYWRIGHT_FROM=/path/to/playwright node test/e2e/i18n-card-live.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Etude } from "../../src/core/engine.ts";

const root = resolve(import.meta.dirname, "../..");
const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? root, "package.json"));
const { chromium } = require("playwright-core");
const home = mkdtempSync(join(tmpdir(), "etude-i18n-e2e-"));
const db = join(home, "etude.db");
const e = await Etude.open(db, { home });
e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
e.importPack(JSON.parse(readFileSync(join(root, "examples/showcase.pack.json"), "utf8")));
const showcase = e.watchList({ deck: "Etude Showcase" });
const cards = ["typed", "numeric", "math", "code"].map((type) => ({ type, id: showcase.find((c) => c.type === type)!.cardId }));
e.close();
const freePort = () => new Promise<number>((done) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const port = (s.address() as { port: number }).port;
    s.close(() => done(port));
  });
});
const apiPort = await freePort();
const vitePort = await freePort();
const prod = `http://127.0.0.1:${apiPort}`;
const dev = `http://127.0.0.1:${vitePort}`;
const server = spawn(process.execPath, [join(root, "src/cli/main.ts"), "--db", db, "serve", "--port", String(apiPort)], { cwd: root, env: { ...process.env, ETUDE_HOME: home }, stdio: "ignore" });
const vite = spawn(join(root, "node_modules/.bin/vite"), ["--config", "web/vite.config.ts", "--host", "127.0.0.1", "--port", String(vitePort), "--strictPort"], { cwd: root, env: { ...process.env, ETUDE_PORT: String(apiPort) }, stdio: "ignore" });
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const ready = async (url: string) => {
  for (let i = 0; i < 100; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await sleep(100);
  }
  throw new Error(`server did not start: ${url}`);
};
let browser: any;
try {
  await Promise.all([ready(`${prod}/api/notes`), ready(`${dev}/api/notes`)]);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err: Error) => errors.push(err.message));

  for (const card of cards) {
    const url = `${dev}/study?card=${card.id}&lang=en-XA`;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    await page.goto(url, { waitUntil: "domcontentloaded" });
    const frame = page.frameLocator("iframe").first();
    if (card.type === "typed" || card.type === "numeric" || card.type === "math") {
      const input = frame.locator(card.type === "numeric" ? "input[data-part]" : "#answer").first();
      await input.waitFor();
      await input.fill(card.type === "math" ? "x+1" : "hello");
    }
    if (card.type === "math") {
      const preview = frame.locator(".mx-preview");
      assert.match(await preview.textContent() ?? "", /^\[/, "math preview uses a complete pseudolocalized message");
      assert.ok(await preview.locator(".katex").count(), "the preview retains the rendered expression");
      await page.locator("iframe").first().evaluate((iframe: HTMLIFrameElement) => iframe.contentWindow!.postMessage({ etude: 1, type: "locale", locale: "pt-BR", strings: { "card.math.readsAs": "{expression} interpretado" } }, "*"));
      await preview.filter({ hasText: /interpretado$/ }).waitFor();
      assert.ok(await preview.locator(".katex").count(), "the rendered expression survives reordering");
      await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; (await import(path)).setLocalePref("en"); });
      await preview.filter({ hasText: /^reads as/ }).waitFor();
      await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; (await import(path)).setLocalePref("en-XA"); });
      await preview.filter({ hasText: /^\[/ }).waitFor();
      await frame.locator(".mx-q").click();
      const help = frame.locator(".mx-help");
      await help.waitFor({ state: "visible" });
      assert.match(await help.textContent() ?? "", /^\[/, "math help is one pseudolocalized message");
      const examples = await help.locator("code").allTextContents();
      assert.equal(examples.length, 8);
      await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; (await import(path)).setLocalePref("en"); });
      await page.waitForTimeout(200);
      assert.match(await help.textContent() ?? "", /^LaTeX or plain:/);
      assert.deepEqual(await help.locator("code").allTextContents(), examples);
      await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; (await import(path)).setLocalePref("en-XA"); });
      await page.waitForTimeout(200);
      assert.match(await help.textContent() ?? "", /^\[/);
      assert.deepEqual(await help.locator("code").allTextContents(), examples);
    }
    await page.locator("iframe").first().evaluate((iframe: HTMLIFrameElement, type: string) => {
      const result = type === "code"
        ? { grade: { score: 0, details: { tests: [{ ok: false, expr: "1 + 1", expected: "2", got: "3" }] } }, key: {} }
        : type === "math"
          ? { grade: { score: 0 }, key: { answers: ["2", "3", "4"] }, answer: "x+1" }
          : type === "numeric"
          ? { grade: { score: 0, details: { parts: [{ correct: false }] } }, key: { parts: [{ answer: 2 }] }, answer: ["hello"] }
          : { grade: { score: 0 }, key: { answers: ["world", "earth", "moon"] }, answer: "hello" };
      iframe.contentWindow!.postMessage({ etude: 1, type: "result", result }, "*");
    }, card.type);
    const selector = card.type === "code" ? ".code-verdict" : card.type === "math" ? ".mx-yours" : ".ex-yours";
    const resultText = frame.locator(selector).first();
    await resultText.waitFor();
    await resultText.waitFor({ state: "visible" });
    await page.waitForTimeout(300);
    assert.match(await resultText.textContent() ?? "", /\[/, `${card.type}: initial result uses en-XA`);
    if (card.type === "math" || card.type === "typed") {
      await page.locator("iframe").first().evaluate((iframe: HTMLIFrameElement) => iframe.contentWindow!.postMessage({ etude: 1, type: "locale", locale: "ja", strings: {} }, "*"));
      if (card.type === "math") {
        const expected = new Intl.ListFormat("ja", { type: "disjunction" }).formatToParts(["2", "3", "4"]).filter((part) => part.type === "literal").map((part) => part.value);
        await frame.locator(".mx-accepted i").first().waitFor();
        await page.waitForTimeout(100);
        assert.deepEqual(await frame.locator(".mx-accepted i").allTextContents(), expected, "math alternatives use Japanese list separators");
        assert.equal(await frame.locator(".mx-accepted > span").count(), 3, "all math expressions remain present");
      } else {
        const expected = new Intl.ListFormat("ja", { type: "unit" }).format(["earth", "moon"]);
        await page.waitForTimeout(100);
        assert.equal(await frame.locator('.ex-also [data-i18n-slot="answers"]').textContent(), expected, "typed alternatives use Japanese list separators");
      }
    }
    await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; (await import(path)).setLocalePref("en"); });
    await page.waitForTimeout(200);
    assert.doesNotMatch(await resultText.textContent() ?? "", /\[/, `${card.type}: result follows the language change`);
    if (card.type === "typed" || card.type === "numeric") assert.match(await resultText.textContent() ?? "", /You wrote hello/, `${card.type}: keeps the answer`);
    if (card.type === "typed") assert.match(await frame.locator(".ex-also").textContent() ?? "", /Also accepted: earth/);
    if (card.type === "math") assert.ok(await resultText.locator(".katex").count(), "math answer stays rendered");
    if (card.type === "code") assert.match(await frame.locator(".code-test .want").first().textContent() ?? "", /expected 2/);
    await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; (await import(path)).setLocalePref("en-XA"); });
    await page.waitForTimeout(200);
    assert.match(await resultText.textContent() ?? "", /\[/, `${card.type}: switches back to en-XA`);
    if (card.type === "typed" || card.type === "numeric") assert.match(await resultText.textContent() ?? "", /hello/, `${card.type}: keeps the answer after repeated changes`);
    console.log(`ok: ${card.type} updates its result without losing values`);
  }
  // Exercise fallback plural language through the real opaque-origin frame and its live update message.
  const fallbackFrame = page.frameLocator("iframe").first();
  await fallbackFrame.locator("#card").evaluate((root: HTMLElement) => {
    const probe = document.createElement("span");
    probe.id = "fallback-plural-probe";
    probe.dataset.i18n = "card.test.count";
    probe.dataset.i18nParams = JSON.stringify({ count: 0 });
    root.append(probe);
  });
  const probe = fallbackFrame.locator("#fallback-plural-probe");
  const sendLocale = async (stringLocales: Record<string, string>) => page.locator("iframe").first().evaluate((iframe: HTMLIFrameElement, locales: Record<string, string>) => {
    iframe.contentWindow!.postMessage({ etude: 1, type: "locale", locale: "pt-BR", strings: { "card.test.count": { one: "{count} card", other: "{count} cards" } }, stringLocales: locales }, "*");
  }, stringLocales);
  await sendLocale({ "card.test.count": "en" });
  await probe.filter({ hasText: /^0 cards$/ }).waitFor();
  await sendLocale({});
  await probe.filter({ hasText: /^0 card$/ }).waitFor();
  assert.deepEqual(errors, []);
  console.log("ok: sandboxed card result locale changes");
} finally {
  if (browser) await browser.close();
  vite.kill("SIGTERM");
  server.kill("SIGTERM");
}
