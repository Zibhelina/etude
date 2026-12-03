// Notes tree move notification in en-XA, against a scratch collection.
// Run after `npm run build`: PLAYWRIGHT_FROM=/path/to/playwright node test/e2e/i18n-notes-move.ts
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
e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
const folder = e.notes.create({ title: "Destino", kind: "folder" });
const source = e.notes.create({ title: "Página original" });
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

  const url = `${dev}/notes?lang=en-XA`;
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(800);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const from = page.locator(`[role=tree] [data-note-row="${source.id}"]`).first();
  const to = page.locator(`[role=tree] [data-note-row="${folder.id}"]`).first();
  await from.waitFor();
  await to.waitFor();
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  assert.ok(a && b);
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2, { steps: 2 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
  const toast = page.locator("[data-sonner-toast]").last();
  await toast.waitFor();
  const content = await toast.innerText();
  assert.match(content, /Ɱöṽéð/);
  assert.match(content, /Página original/);
  assert.match(content, /Destino/);
  assert.match(content, /Ûñðö/);
  console.log("ok: drag notification preserves titles and localizes the message and Undo");
  assert.deepEqual(errors, []);
  console.log("ok: Notes drag localization");
} finally {
  if (browser) await browser.close();
  vite.kill("SIGTERM");
  server.kill("SIGTERM");
}
