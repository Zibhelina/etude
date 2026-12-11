// /btw: a side question beside a chat. A chat alone in the Notebook is mid-reply; `/btw …` in its box opens a side
// chat in a pane on its right that knows what the main chat is doing, while the main reply goes on untouched. A
// follow-up in the side chat, a second /btw (a tab beside the first), and /btw from the side panel (a tab there).
// Through the real UI: `etude serve` on a scratch collection with the scripted ACP agent
// (test/fixtures/fake-acp-agent.mjs), driven in Chromium. Not part of `npm test` (it needs Chromium, playwright-core
// and a built web app):
//   npm run build && node test/e2e/ask-btw.ts [<screenshot dir>]
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { Etude } from "../../src/core/engine.ts";
const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { chromium } = require("playwright-core");

const WT = resolve(import.meta.dirname, "../..");
const scratch = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "ask-btw-"));
const SHOTS = process.argv[2] ?? join(scratch, "shots");
mkdirSync(SHOTS, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise<number>((r) => { const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as any).port; s.close(() => r(p)); }); });

const db = join(scratch, "etude.db");
const log = join(scratch, "agent.jsonl");
{
  const e = await Etude.open(db, { home: scratch });
  e.updateSettings({ ai: { ...e.settings().ai, agents: [{ id: "fake", name: "Fakey", command: process.execPath, args: [join(WT, "test/fixtures/fake-acp-agent.mjs")], env: { FAKE_ACP_LOG: log, FAKE_SLOW_MS: "7000" } }] } });
  e.addAgentProfile({ id: "p-fake", name: "Fakey", brain: { kind: "external", agent: "fake" } });
  e.setDefaultAgentProfile("p-fake");
  e.close();
}
const prompts = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []).filter((m) => m.method === "session/prompt").map((m) => m.params.prompt.map((b: any) => b.text ?? "").join("\n---\n"));
const server = spawn(process.execPath, ["src/cli/main.ts", "--db", db, "serve", "--port", String(port)], { cwd: WT, env: { ...process.env, ETUDE_HOME: scratch }, stdio: ["ignore", "ignore", "inherit"] });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 100; i++) { if (await fetch(base + "/api/agent/profiles").then((r) => r.ok, () => false)) break; await sleep(150); }

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/sbin/chromium" });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: (process.env.SCHEME as any) ?? "dark", locale: "en-US" });
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(e.message));
  if (process.env.DEBUG_BTW) {
    page.on("console", (m: any) => console.log("[console]", m.type(), m.text()));
    page.on("response", (r: any) => r.url().includes("/btw") && console.log("[btw]", r.status(), r.url()));
  }
  await page.addInitScript(() => {
    try {
      if (!localStorage.getItem("etude.agent.open")) localStorage.setItem("etude.agent.open", "1");
    } catch {}
  });
  await page.goto(base + "/notes");
  await page.getByText("Skip", { exact: true }).click({ timeout: 4000 }).catch(() => {});
  const panel = page.locator("[data-agent-panel]");
  await panel.waitFor();
  await page.locator("[data-pane]").first().waitFor();
  const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) });
  const chats = page.locator(".note-chat-host [data-agent-docked]");
  const boxText = (loc: any) =>
    loc.evaluate((el: HTMLElement) => {
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll(".cm-placeholder").forEach((n) => n.remove());
      return clone.textContent?.trim() ?? "";
    });
  const turn = async (scope: any, text: string) => {
    const box = scope.locator("[data-agent-input][aria-label=Message]");
    await box.fill(text);
    await box.press("Enter");
  };
  const done = (scope: any) => scope.locator("button[aria-label=Stop]").waitFor({ state: "detached", timeout: 20000 });

  // A chat alone in the Notebook (the start page's New chat), with one reply.
  const on = panel.locator("[data-agent-tab=on]");
  await page.locator("[data-pane]").getByText("New chat", { exact: true }).first().click();
  const main = chats.first();
  await main.waitFor();
  await turn(main, "say Here are today's headlines.");
  await main.locator("[data-agent-scroll]").getByText("Here are today's headlines.", { exact: true }).last().waitFor();
  await done(main);
  assert.equal(await page.locator("[data-pane]").count(), 1, "the chat is alone");
  const P = (await page.locator("[data-pane]").first().boundingBox())!;

  // ---- mid-reply, /btw: the menu offers it, Enter opens a side chat on the right; the main reply goes on.
  await turn(main, "slow");
  await main.getByText("Halfway there.").last().waitFor();
  const box = main.locator("[data-agent-input][aria-label=Message]");
  await box.fill("/bt");
  await page.locator("[data-slash-command=btw]").waitFor();
  await shot("0-menu");
  await box.fill("/btw say It is reading the deck, halfway there.");
  assert.equal(await main.locator("button[aria-label=Steer]").count(), 0, "/btw isn't steering");
  await sleep(600);
  assert.equal(await page.locator("[data-agent-slash-menu]").count(), 0, "the menu is gone");
  await box.press("Enter");
  await page.locator("[data-pane]").nth(1).waitFor();
  assert.equal(await page.locator("[data-pane]").count(), 2, "a pane of its own");
  const side = page.locator("[data-pane]").nth(1).locator("[data-agent-docked]");
  await side.locator("[data-agent-scroll]").getByText("It is reading the deck, halfway there.", { exact: true }).last().waitFor();
  assert.equal(await boxText(box), "", "the main box is cleared");
  assert.ok((await main.locator("button[aria-label=Stop]").count()) > 0, "the main reply is still going");
  const sideBox = (await page.locator("[data-pane]").nth(1).boundingBox())!;
  assert.ok(sideBox.x > P.x + 100, "on the right");
  await shot("1-side-open");

  // What the side chat's agent heard: the main chat, and what it was doing right then.
  const heard = prompts().at(-1)!;
  assert.match(heard, /<side-chat>[\s\S]*Here are today's headlines\.[\s\S]*User: slow[\s\S]*Reading the deck[\s\S]*Halfway there\./);
  assert.match(heard, /---\nsay It is reading the deck, halfway there\.$/);
  assert.equal(await side.locator("[data-agent-input][aria-label=Message]").getAttribute("aria-placeholder"), "Ask a follow-up question");
  assert.equal((await side.locator("[data-agent-input][aria-label=Message] .cm-placeholder").textContent())?.trim(), "Ask a follow-up question");

  // The main reply ends on its own, and never heard the side question.
  await main.getByText("All the way there.").last().waitFor({ timeout: 20000 });
  await done(main);
  assert.ok(prompts().filter((p) => !p.includes("<side-chat>")).every((p) => !p.includes("reading the deck, halfway")));
  await shot("2-main-done");

  // ---- a follow-up in the side chat goes on in its own session.
  await turn(side, "say Follow-up answered.");
  await side.locator("[data-agent-scroll]").getByText("Follow-up answered.", { exact: true }).last().waitFor();
  await done(side);
  assert.ok(!prompts().at(-1)!.includes("<side-chat>"), "the follow-up reuses the side chat's session");

  // ---- a second /btw: a tab beside the first, in the same pane.
  await turn(main, "/btw say Second side question.");
  await page.locator("[data-agent-scroll]").getByText("Second side question.", { exact: true }).last().waitFor();
  assert.equal(await page.locator("[data-pane]").count(), 2, "no third pane");
  assert.equal(await page.locator("[data-pane]").nth(1).locator(".note-tab[data-tab^='chat:']").count(), 2, "two side tabs");
  await shot("3-second-side");

  // ---- a bare /btw asks for a question; the box keeps it.
  await turn(main, "/btw");
  await page.getByText("Write a question after /btw").waitFor();

  // ---- from the side panel: a tab there, in front.
  await turn(on, "say Panel chat.");
  await on.locator("[data-agent-scroll]").getByText("Panel chat.", { exact: true }).last().waitFor();
  await done(on);
  await turn(on, "/btw say From the panel.");
  await panel.locator("[role=tab]").nth(1).waitFor({ timeout: 8000 });
  await panel.locator("[data-agent-tab=on]").getByText("From the panel.", { exact: true }).last().waitFor();
  assert.equal(await panel.locator("[role=tab]").count(), 2);
  await shot("4-panel-side");

  assert.deepEqual(errors, []);
  console.log("ok", SHOTS);
} catch (e) {
  failed = true;
  console.error(e);
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: join(SHOTS, "failed.png") }).catch(() => {});
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
