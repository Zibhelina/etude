// Ask's slash commands, mode picker, plans and diffs through the real UI: `etude serve` on a scratch collection
// with the scripted ACP agent (test/fixtures/fake-acp-agent.mjs), driven in Chromium. Not part of `npm test`
// (it needs Chromium, playwright-core and a built web app):
//   npm run build && node test/e2e/ask-parity.ts [<screenshot dir>]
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
const scratch = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "ask-parity-"));
const SHOTS = process.argv[2] ?? join(scratch, "shots");
mkdirSync(SHOTS, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise<number>((r) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const p = (s.address() as any).port;
    s.close(() => r(p));
  });
});

const db = join(scratch, "etude.db");
{
  const e = await Etude.open(db, { home: scratch });
  e.updateSettings({ ai: { ...e.settings().ai, agents: [{ id: "fake", name: "Fakey", command: process.execPath, args: [join(WT, "test/fixtures/fake-acp-agent.mjs")], env: { FAKE_PLAN_MS: "1500", FAKE_ACP_COMMANDS_MS: "700" } }] } });
  e.addAgentProfile({ id: "p-fake", name: "Fakey", brain: { kind: "external", agent: "fake" } });
  e.setDefaultAgentProfile("p-fake");
  e.close();
}
const server = spawn(process.execPath, ["src/cli/main.ts", "--db", db, "serve", "--port", String(port)], { cwd: WT, env: { ...process.env, ETUDE_HOME: scratch }, stdio: ["ignore", "ignore", "inherit"] });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 100; i++) {
  if (await fetch(base + "/api/agent/profiles").then((r) => r.ok, () => false)) break;
  await sleep(150);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/sbin/chromium" });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, colorScheme: (process.env.SCHEME as any) ?? "dark", locale: "en-US" });
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(e.message));
  await page.addInitScript(() => {
    try {
      localStorage.setItem("etude.agent.open", "1");
      if (!localStorage.getItem("etude.agent.width")) localStorage.setItem("etude.agent.width", "560");
    } catch {}
  });
  await page.goto(base + "/");
  const panel = page.locator("[data-agent-panel]");
  await page.getByText("Skip", { exact: true }).click({ timeout: 4000 }).catch(() => {});
  await panel.waitFor();
  const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) });
  const on = panel.locator("[data-agent-tab=on]");
  const box = () => on.locator("[data-agent-input][aria-label=Message]");
  const ended = () => on.locator("button[aria-label=Stop]").waitFor({ state: "detached", timeout: 20000 });

  // Before the first message: the agent lists its commands a moment after its session opens, and "/" shows them.
  await box().fill("/");
  await on.locator("[data-agent-slash-menu] [data-slash-command=help]").waitFor({ timeout: 8000 });
  await box().fill("");

  await box().fill("hello");
  await box().press("Enter");
  await on.getByText("Hello!").waitFor({ timeout: 15000 });
  await ended();

  // ---- slash commands: "/" opens the agent's list, typing filters it, Tab completes
  await box().fill("/");
  const menu = on.locator("[data-agent-slash-menu]");
  await menu.waitFor();
  assert.ok(await menu.locator("[data-slash-command=help]").count(), "the agent's /help is offered");
  assert.ok(await menu.locator("[data-slash-command=steer]").count(), "and its /steer");
  await box().fill("/hel");
  assert.equal(await menu.locator("[data-slash-command]").count(), 1);
  await shot("1-slash-menu");
  const boxText = (loc: any) =>
    loc.evaluate((el: HTMLElement) => {
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll(".cm-placeholder").forEach((n) => n.remove());
      return clone.textContent ?? "";
    });
  await box().press("Tab");
  assert.equal(await boxText(box()), "/help ");
  await menu.waitFor({ state: "detached", timeout: 2000 });
  await box().pressSequentially("decks");
  await box().press("Enter");
  await on.getByText("helped (1 block)").waitFor({ timeout: 15000 });
  await ended();
  // Esc closes the menu without closing the panel.
  await box().fill("/");
  await menu.waitFor();
  await box().press("Escape");
  await menu.waitFor({ state: "detached", timeout: 2000 });
  assert.ok(await panel.isVisible(), "Esc closed only the menu");
  await box().fill("");

  // ---- the mode is a pill; the mode that skips asking isn't offered under "Only dangerous"
  const mode = on.locator("[data-agent-control=edit_approval_policy]");
  await mode.waitFor();
  await mode.click();
  const modes = page.locator("[data-agent-control-list=edit_approval_policy] [cmdk-item]");
  await modes.first().waitFor();
  assert.deepEqual(await modes.allInnerTexts(), ["Ask", "Allow"]);
  await shot("2-mode-pill");
  await modes.filter({ hasText: "Allow" }).click();
  await on.locator("[data-agent-control=edit_approval_policy]", { hasText: "Allow" }).waitFor();

  // ---- a plan that moves while the reply runs: a bar over the message box, then a checklist in the reply
  await box().fill("planwork");
  await box().press("Enter");
  const bar = on.locator("[data-agent-plan-bar]");
  await bar.waitFor({ timeout: 10000 });
  await bar.getByText("Read the decks").waitFor();
  await shot("3-plan-bar");
  await bar.getByText("Make the new deck").waitFor({ timeout: 5000 });
  await bar.locator("button").click();
  await bar.locator("[data-plan-step=completed]").first().waitFor();
  await shot("3b-plan-bar-open");
  await on.getByText("All three steps are done.").waitFor({ timeout: 15000 });
  await ended();
  assert.equal(await bar.count(), 0, "the bar goes when the reply is done");
  const card = on.locator("[data-agent-reply] [data-agent-plan]").last();
  await card.waitFor();
  assert.equal(await card.locator("[data-plan-step=completed]").count(), 3);
  await shot("4-plan-in-reply");

  // ---- a step that changed files: +/- on the row, the diff when it opens
  await box().fill("diff");
  await box().press("Enter");
  await on.getByText("Changed two files.").waitFor({ timeout: 15000 });
  await ended();
  // A finished reply folds its steps into one row; the step shows how many lines it changed.
  const reply = on.locator("[data-agent-reply]").last();
  await reply.locator("[data-agent-work]").click();
  assert.equal((await reply.locator("[data-agent-diff-count]").innerText()).replace(/\s+/g, " "), "+2 −1");
  await reply.getByText("Edit files").click();
  const diff = on.locator("[data-agent-diff='/p/a.txt']");
  await diff.waitFor();
  const flat = async (sel: string) => (await diff.locator(sel).innerText()).replace(/\s+/g, "");
  assert.equal(await flat("[data-diff-line=add]"), "2+2");
  assert.equal(await flat("[data-diff-line=del]"), "2−two");
  await on.locator("[data-agent-diff='/p/new.txt']").getByText("new file").waitFor();
  await sleep(200);
  await shot("5-diff");

  assert.deepEqual(errors, [], "no page errors");
  console.log(`ok · screenshots in ${SHOTS}`);
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser.close();
  server.kill();
  process.exit(failed ? 1 : 0);
}
