// First-run sign-in errors in en-XA, against a scratch collection.
// Run after `npm run build`: PLAYWRIGHT_FROM=/path/to/playwright node test/e2e/i18n-onboarding-errors.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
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
e.updateSettings({ avatar: { kind: "char", id: "ash" } });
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
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err: Error) => errors.push(err.message));

  await page.goto(`${dev}/?lang=en-XA`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1200);
  if (!(await page.locator("[data-ob-col]").count())) await page.evaluate(() => window.dispatchEvent(new Event("etude:onboarding")));
  await page.locator("[data-ob-foot] [data-ob-primary]").click();
  await page.locator("[data-ob-skip]").click(); // setup level
  await page.waitForTimeout(150);
  await page.locator("[data-ob-skip]").click(); // AI
  await page.waitForTimeout(150);
  await page.locator("[data-ob-opt]").first().click(); // Etude account & Sync
  await page.locator("[data-ob-foot] [data-ob-primary]").click();
  await page.locator('#ob-email input[type="email"]').fill("nobody@example.invalid");
  await page.route("**/api/sync/signin", (route: any) => route.fulfill({ status: 401, json: { error: { message: "Session expired.", code: "unauthorized" } } }));
  await page.locator("[data-ob-foot] [data-ob-primary]").click();
  const problem = page.locator("[data-ob-col] .text-destructive p");
  await problem.waitFor();
  const expected = await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; return (await import(path)).t("error.unauthorized"); });
  assert.equal(await problem.innerText(), expected, "known sign-in error follows the active locale");
  await page.unroute("**/api/sync/signin");

  assert.deepEqual(errors, []);
  console.log("ok: first-run sign-in error locale");
} finally {
  if (browser) await browser.close();
  vite.kill("SIGTERM");
  server.kill("SIGTERM");
}
