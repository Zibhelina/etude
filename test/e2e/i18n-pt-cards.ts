// Verify the draft pt-BR card catalog inside real sandboxed card frames.
// Run after `npm run build`: PLAYWRIGHT_FROM=/path/to/playwright node test/e2e/i18n-pt-cards.ts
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
const pt = JSON.parse(readFileSync(join(root, "i18n/locales/pt-BR.json"), "utf8"));
const pack = JSON.parse(readFileSync(join(root, "examples/showcase.pack.json"), "utf8"));
pack.items.find((item: any) => item.type === "mcq").fields.options[1].correct = true;
e.importPack(pack);
const showcase = e.watchList({ deck: "Etude Showcase" });
const cards = ["order", "match", "draw", "mcq"].map((type) => ({ type, id: showcase.find((c) => c.type === type)!.cardId }));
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

  const selectors: Record<string, string> = { order: ".help", match: ".help", draw: ".pad-hint", mcq: ".hint span" };
  const expected: Record<string, string> = { order: "Arraste para ordenar", match: "Escolha um item à esquerda", draw: "Desenhe com o mouse", mcq: "Selecione todas as opções aplicáveis" };
  for (const card of cards) {
    assert.ok(card.id, `fixture contains ${card.type}`);
    const url = `${dev}/study?card=${card.id}&lang=en-XA`;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    await page.goto(url, { waitUntil: "domcontentloaded" });
    const frame = page.frameLocator("iframe").first();
    const hint = frame.locator(selectors[card.type]);
    await hint.waitFor();
    await page.locator("iframe").first().evaluate((iframe: HTMLIFrameElement, strings: object) => iframe.contentWindow!.postMessage({ etude: 1, type: "locale", locale: "pt-BR", strings }, "*"), pt);
    await hint.filter({ hasText: expected[card.type] }).waitFor();
    if (card.type === "draw") assert.equal(await frame.locator('[data-tool="pen"]').getAttribute("aria-label"), "Caneta");
    if (card.type === "order") assert.equal(await hint.locator("kbd").count(), 3, "shortcut remains intact");
    console.log(`ok: ${card.type} uses draft pt-BR in sandbox`);
  }

  assert.deepEqual(errors, []);
} finally {
  if (browser) await browser.close();
  vite.kill("SIGTERM");
  server.kill("SIGTERM");
}
