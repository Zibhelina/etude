// Live locale changes in occlusion card states in real sandboxed card frames, against a scratch collection.
// Run after `npm run build`: PLAYWRIGHT_FROM=/path/to/playwright node test/e2e/i18n-occlusion.ts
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
const pack = JSON.parse(readFileSync(join(root, "examples/showcase.pack.json"), "utf8"));
const template = pack.items.find((item: any) => item.type === "occlusion");
for (const [id, label] of [["i18n-occlusion-labelled", "heart"], ["i18n-occlusion-unlabelled", ""]]) {
  const item = structuredClone(template);
  item.id = id;
  item.fields.image = "data:image/png;base64,broken";
  item.fields.boxes = [
    { id: "first", group: "both", x: 0.1, y: 0.1, w: 0.2, h: 0.2, label },
    { id: "second", group: "both", x: 0.5, y: 0.1, w: 0.2, h: 0.2, label },
  ];
  pack.items.push(item);
}
e.importPack(pack);
const showcase = e.watchList({ deck: "Etude Showcase" });
const cards = ["labelled", "unlabelled"].map((type) => ({ type, id: showcase.find((c) => c.itemId === `i18n-occlusion-${type}`)!.cardId }));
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
    const stage = frame.locator(".io-stage");
    await stage.waitFor();
    const label = frame.locator(card.type === "labelled" ? ".io-input" : ".io-self");
    await label.waitFor();
    const displayed = async () => card.type === "labelled" ? await label.getAttribute("placeholder") : await label.textContent();
    assert.match(await displayed() ?? "", /^\[/, `${card.type}: prompt begins in en-XA`);
    await stage.waitFor({ state: "visible" });
    await page.waitForTimeout(300);
    assert.match(await stage.getAttribute("data-msg") ?? "", /^\[/, "image error starts in en-XA");
    if (card.type === "labelled") await label.fill("unsaved answer");
    await page.locator("iframe").first().evaluate((iframe: HTMLIFrameElement) => iframe.contentWindow!.postMessage({ etude: 1, type: "locale", locale: "fr", strings: {} }, "*"));
    await page.waitForTimeout(200);
    assert.equal(await frame.locator(".io-pct").textContent(), new Intl.NumberFormat("fr", { style: "percent", maximumFractionDigits: 0 }).format(1), "zoom uses locale-specific percent spacing");
    await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; (await import(path)).setLocalePref("en"); });
    await page.waitForTimeout(200);
    assert.match(await displayed() ?? "", card.type === "labelled" ? /Name the 2 highlighted boxes/ : /Name the highlighted parts to yourself/);
    assert.equal(await stage.getAttribute("data-msg"), "The image couldn't be loaded.");
    assert.equal(await frame.locator(".io-pct").textContent(), "100%", "English zoom display remains unchanged");
    if (card.type === "labelled") assert.equal(await label.inputValue(), "unsaved answer");
    if (card.type === "unlabelled") {
      await page.locator("iframe").first().evaluate((iframe: HTMLIFrameElement) => iframe.contentWindow!.postMessage({ etude: 1, type: "result", result: { grade: { score: null }, key: { answers: [], labels: {} } } }, "*"));
      const result = frame.locator(".io-said");
      await result.waitFor();
      assert.match(await result.textContent() ?? "", /These boxes have no label/);
      await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; (await import(path)).setLocalePref("en-XA"); });
      await page.waitForTimeout(200);
      assert.match(await result.textContent() ?? "", /^\[/, "unlabelled result follows locale changes");
    }
    console.log(`ok: ${card.type} occlusion follows locale changes`);
  }
  assert.deepEqual(errors, []);
  console.log("ok: sandboxed occlusion locale changes");
} finally {
  if (browser) await browser.close();
  vite.kill("SIGTERM");
  server.kill("SIGTERM");
}
