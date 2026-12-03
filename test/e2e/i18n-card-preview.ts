// Live locale changes in a built-in type preview, against a scratch collection.
// Run after `npm run build`: PLAYWRIGHT_FROM=/path/to/playwright node test/e2e/i18n-card-preview.ts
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

  await page.goto(`${dev}/types/math?lang=en-XA`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(500);
  await page.goto(`${dev}/types/math?lang=en-XA`, { waitUntil: "domcontentloaded" });
  const frame = page.locator(".types-live iframe").first().contentFrame();
  const answer = frame.locator("#answer");
  await answer.waitFor();
  await answer.fill("x+1");
  const preview = frame.locator(".mx-preview");
  await preview.locator(".katex").first().waitFor();
  assert.match(await preview.textContent() ?? "", /^\[/, "the math preview follows the pseudolocale");
  await frame.locator(".mx-q").click();
  const help = frame.locator(".mx-help");
  await help.waitFor({ state: "visible" });
  assert.match(await help.textContent() ?? "", /^\[/);
  assert.equal(await help.locator("code").count(), 8);
  await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; (await import(path)).setLocalePref("en"); });
  await preview.filter({ hasText: /^reads as/ }).waitFor();
  assert.match(await help.textContent() ?? "", /^LaTeX or plain:/);
  assert.equal(await answer.inputValue(), "x+1", "the answer survives a locale change");
  await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; (await import(path)).setLocalePref("en-XA"); });
  await preview.filter({ hasText: /^\[/ }).waitFor();
  assert.match(await help.textContent() ?? "", /^\[/);
  assert.equal(await answer.inputValue(), "x+1");
  assert.deepEqual(errors, []);
  console.log("ok: type preview follows locale changes without losing the answer");
} finally {
  if (browser) await browser.close();
  vite.kill("SIGTERM");
  server.kill("SIGTERM");
}
