// Copy and edit on the user's own messages. Through the real UI: `etude serve` on a scratch collection with the
// scripted ACP agent (test/fixtures/fake-acp-agent.mjs), driven in Chromium. Not part of `npm test` (it needs
// Chromium, playwright-core and a built web app):
//   npm run build && node test/e2e/ask-edit.ts [<screenshot dir>]
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { Etude } from "../../src/core/engine.ts";
const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { chromium } = require("playwright-core");

const WT = resolve(import.meta.dirname, "../..");
const scratch = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "ask-edit-"));
const SHOTS = process.argv[2] ?? join(scratch, "shots");
mkdirSync(SHOTS, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise<number>((r) => { const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as any).port; s.close(() => r(p)); }); });

const db = join(scratch, "etude.db");
{
  const e = await Etude.open(db, { home: scratch });
  e.updateSettings({ ai: { ...e.settings().ai, agents: [{ id: "fake", name: "Fakey", command: process.execPath, args: [join(WT, "test/fixtures/fake-acp-agent.mjs")] }] }, onboarding: { ...e.settings().onboarding, done: true } });
  e.addAgentProfile({ id: "p-fake", name: "Fakey", brain: { kind: "external", agent: "fake" } });
  e.setDefaultAgentProfile("p-fake");
  e.close();
}
const server = spawn(process.execPath, ["src/cli/main.ts", "--db", db, "serve", "--port", String(port)], { cwd: WT, env: { ...process.env, ETUDE_HOME: scratch }, stdio: ["ignore", "ignore", "inherit"] });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 100; i++) { if (await fetch(base + "/api/agent/profiles").then((r) => r.ok, () => false)) break; await sleep(150); }

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/sbin/chromium" });
let failed = false;
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: (process.env.SCHEME as any) ?? "dark", locale: "en-US" });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(e.message));
  await page.addInitScript(() => {
    try {
      if (!localStorage.getItem("etude.agent.open")) localStorage.setItem("etude.agent.open", "1");
    } catch {}
  });
  const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) });
  await page.goto(base + "/");
  await page.getByText("Skip", { exact: true }).click({ timeout: 2500 }).catch(() => {});
  const panel = page.locator("[data-agent-panel] [data-agent-tab=on]");
  await panel.waitFor();
  const box = panel.locator("[data-agent-input][aria-label=Message]");
  const say = async (text: string, reply: string) => {
    await box.fill(text);
    await box.press("Enter");
    await panel.getByText(reply, { exact: true }).waitFor();
    await sleep(300);
  };
  await say("keep this", "echo: keep this");
  await say("drop this", "echo: drop this");

  // Hover shows Copy and Edit under the message; they're hidden otherwise.
  const users = panel.locator("[data-agent-user]");
  const second = users.nth(1);
  const actions = second.locator("[data-agent-user-actions]");
  await panel.locator("[data-agent-input][aria-label=Message]").hover();
  assert.equal(await actions.evaluate((el: HTMLElement) => getComputedStyle(el).opacity), "0", "hidden without hover");
  await second.hover();
  await sleep(250);
  assert.equal(await actions.evaluate((el: HTMLElement) => getComputedStyle(el).opacity), "1", "shown on hover");
  await shot("1-hover");

  await second.locator("[data-agent-user-copy]").click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "drop this", "Copy puts the message on the clipboard");

  // Escape closes the editor and leaves the chat alone.
  await second.locator("[data-agent-user-edit]").click();
  const editor = second.locator("[data-agent-user-editing] textarea");
  await editor.waitFor();
  assert.equal(await editor.inputValue(), "drop this");
  await editor.press("Escape");
  await editor.waitFor({ state: "detached" });
  assert.equal(await users.count(), 2);

  // A draft in the composer survives an edit.
  await box.fill("a draft");
  await second.hover();
  await second.locator("[data-agent-user-edit]").click();
  await editor.waitFor();
  await editor.fill("hello");
  await shot("2-editing");
  await editor.press("Enter");
  await panel.getByText("Hello!", { exact: true }).waitFor();
  await sleep(400);
  await shot("3-after-edit");
  assert.equal(await users.count(), 2, "the edited message took the old one's place");
  assert.equal(await panel.getByText("drop this", { exact: true }).count(), 0);
  assert.equal(await panel.getByText("echo: drop this", { exact: true }).count(), 0, "and the old reply is gone");
  assert.equal(await panel.getByText("echo: keep this", { exact: true }).count(), 1, "what came before stays");
  assert.equal((await box.textContent())?.trim(), "a draft");

  // The server agrees after a reload.
  await page.reload();
  await panel.getByText("Hello!", { exact: true }).waitFor();
  const texts = await panel.locator("[data-agent-user]").allInnerTexts();
  assert.deepEqual(texts.map((t: string) => t.trim()), ["keep this", "hello"]);
  assert.deepEqual(errors, []);
  console.log(`ok, screenshots in ${SHOTS}`);
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
process.exit(failed ? 1 : 0);
