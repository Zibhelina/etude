// Chats open as Notebook tabs alongside the Pages tree: the app sidebar keeps showing Pages and screens while each
// chat tab has its own collapsible chat sidebar; picking a chat switches the chat in front, another chat opens in a
// new Notebook tab, renaming updates the tab title, toggling hides/shows the chat sidebar, New chat blanks the tab,
// and clicking Agents in the sidebar brings the chat tab back into focus. Through the real UI: `etude serve` on a
// scratch collection, driven in Chromium. Not part of `npm test`. From an etude2 worktree:
//   npm run build && node test/e2e/notes-chats.ts [<screenshot dir>]   (WEB=<dir> serves another build)
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { Etude } from "../../src/core/engine.ts";
import { agentFor } from "../../src/core/agent.ts";
const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { chromium } = require("playwright-core");

const WT = resolve(import.meta.dirname, "../..");
const scratch = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "notes-chats-"));
const SHOTS = process.argv[2] ?? join(scratch, "shots");
mkdirSync(SHOTS, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise<number>((r) => { const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as any).port; s.close(() => r(p)); }); });

const db = join(scratch, "etude.db");
const ids: Record<string, string> = {};
let pageId = "";
{
  const e = await Etude.open(db, { home: scratch });
  pageId = e.notes.create({ title: "Lecture notes" }).id;
  const a = agentFor(e);
  const store = (a as any).store;
  for (const [title, said] of [["Triangle rasterization", "how do I fill a triangle"], ["Keypad lock", "which lock fits 54 mm"]]) {
    const c = a.createConversation(null);
    a.renameConversation(c.id, title);
    store.run("INSERT INTO agent_messages (conversation_id, role, content, created) VALUES (?, 'user', ?, ?)", c.id, JSON.stringify({ text: said, attachments: [] }), new Date().toISOString());
    ids[title] = c.id;
  }
  e.close();
}
const server = spawn(process.execPath, ["src/cli/main.ts", "--db", db, "serve", "--port", String(port), ...(process.env.WEB ? ["--web", process.env.WEB] : [])], { cwd: WT, env: { ...process.env, ETUDE_HOME: scratch }, stdio: ["ignore", "ignore", "inherit"] });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 100; i++) { if (await fetch(base + "/api/agent/profiles").then((r) => r.ok, () => false)) break; await sleep(150); }

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/sbin/chromium" });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" , locale: "en-US"});
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(e.message));
  await page.addInitScript(() => {
    try {
      if (!localStorage.getItem("etude.agent.open")) localStorage.setItem("etude.agent.open", "1");
    } catch {}
  });
  await page.goto(base + "/notes");
  await page.getByText("Skip", { exact: true }).click({ timeout: 4000 }).catch(() => {});
  const panel = page.locator("[data-agent-panel]");
  await panel.waitFor();
  const sb = page.locator("[data-notes-slot]");
  await sb.waitFor();

  // Open the panel's chat as a Notebook page: the app sidebar keeps showing Pages and screens,
  // and the chat tab has its own collapsible chat sidebar (closed at first).
  await panel.locator("[data-chat-tab]").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open as a page" }).click();
  const chatPage = page.locator(".note-chat-page");
  await chatPage.waitFor();
  await sleep(400);
  assert.ok((await page.locator("[data-shell-sidebar] .sb-item").count()) > 3, "app sidebar keeps Library, Notebook, Agents…");
  assert.equal(await sb.locator("[role=tree]").count(), 1, "app sidebar keeps the Pages tree");
  assert.equal(await sb.locator("[data-chat-sidebar]").count(), 0, "no embedded chat list inside the Pages slot");
  const list = chatPage.locator("[data-chat-sidebar]");
  assert.equal(await list.count(), 0, "chat sidebar starts closed");
  await chatPage.locator("[data-chat-sidebar-toggle]").click();
  await list.waitFor();
  await page.screenshot({ path: join(SHOTS, "1-chats.png") });

  // Pick a chat in the chat sidebar: the chat in front shows it.
  await list.locator(`[data-chat-row="${ids["Keypad lock"]}"] .csb-row-main`).click();
  await chatPage.getByText("which lock fits 54 mm").first().waitFor();
  assert.ok((await list.locator(`[data-chat-row="${ids["Keypad lock"]}"]`).getAttribute("class"))!.includes("is-on"));
  const tabsBefore = await page.locator(".note-tabs [data-tab]").count();

  // Another in a new tab, from the row's menu.
  const row = list.locator(`[data-chat-row="${ids["Triangle rasterization"]}"]`);
  await row.hover();
  await row.locator(".csb-row-more").click();
  await page.getByRole("menuitem", { name: "Open in a new tab" }).click();
  await chatPage.getByText("how do I fill a triangle").first().waitFor();
  assert.equal(await page.locator(".note-tabs [data-tab]").count(), tabsBefore + 1, "opened in a new Notebook tab");
  assert.ok((await list.locator(`[data-chat-row="${ids["Triangle rasterization"]}"]`).getAttribute("class"))!.includes("is-on"));

  // Switching back to the first chat's tab brings it forward without opening a third chat tab.
  await page.locator(".note-tabs .note-tab", { hasText: "Keypad lock" }).click();
  await chatPage.getByText("which lock fits 54 mm").first().waitFor();
  assert.equal(await page.locator(".note-tabs [data-tab]").count(), tabsBefore + 1);
  assert.ok((await list.locator(`[data-chat-row="${ids["Keypad lock"]}"]`).getAttribute("class"))!.includes("is-on"));

  // Rename in the sidebar: the open chat's tab follows.
  await list.locator(`[data-chat-row="${ids["Keypad lock"]}"] .csb-row-main`).dblclick();
  await list.getByLabel("Chat name").fill("Door lock");
  await list.getByLabel("Chat name").press("Enter");
  await page.locator(".note-topbar").getByText("Door lock").first().waitFor({ timeout: 5000 });

  // The chat's own sidebar button collapses and reopens the chat list while the app sidebar stays intact.
  await list.getByRole("button", { name: "Close the sidebar" }).click();
  await list.waitFor({ state: "detached" });
  assert.ok((await page.locator("[data-shell-sidebar] .sb-item").count()) > 3, "app sidebar rows remain visible");
  await page.screenshot({ path: join(SHOTS, "2-collapsed.png") });
  await chatPage.locator("[data-chat-sidebar-toggle]").click();
  await list.waitFor();

  // New chat from the sidebar: the chat in front becomes a blank one.
  await list.getByRole("button", { name: "New chat", exact: true }).click();
  await sleep(500);
  assert.equal(await list.locator(".csb-row.is-on[data-chat-row]").count(), 0);

  // From a regular Notebook page, clicking Agents in the sidebar brings the chat tab back to the front.
  await sb.locator(`[data-note-row="${pageId}"]`).first().click();
  await page.locator("[data-pane] .note-title").first().waitFor();
  await page.getByRole("button", { name: "Agents", exact: true }).first().click();
  await chatPage.waitFor();

  assert.deepEqual(errors, []);
  console.log("ok", SHOTS, tabsBefore);
} catch (e) {
  failed = true;
  console.error(e);
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: join(SHOTS, "fail.png") }).catch(() => {});
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
