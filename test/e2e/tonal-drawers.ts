// Against a built app: PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/tonal-drawers.ts
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { agentFor } from "../../src/core/agent.ts";
import { Etude } from "../../src/core/engine.ts";
import { createApp } from "../../src/server/app.ts";

const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
const home = mkdtempSync(join(tmpdir(), "drawer-test-"));
const e = await Etude.open(join(home, "collection.db"), { home });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/sbin/chromium" });
const server = serve({ fetch: createApp(e, { webDist: resolve(process.env.WEB ?? "web/dist") }).fetch, hostname: "127.0.0.1", port: 0 });
try {
  if (!server.listening) await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true }, ai: { ...e.settings().ai, assistantEnabled: true } });
  e.createItem({ id: "sample-1", deck: "Sample", type: "basic", fields: { front: "Question", back: "Answer" } });
  const folder = e.notes.create({ kind: "folder", title: "Experiments" });
  const nested = e.notes.create({ parentId: folder.id, title: "Pendulum period" });
  e.notes.markOpened(nested.id);
  e.notes.pin(e.notes.create({ title: "Lab schedule" }).id);
  mkdirSync(join(home, "Samples", "Readings"), { recursive: true });
  writeFileSync(join(home, "Samples", "Readings", "Measurements.md"), "Sample readings");
  e.folders.open(join(home, "Samples"));
  const agent = agentFor(e);
  for (const name of ["Atlas", "Echo", "Orbit", "Tutor", "Quill"]) {
    const profile = e.addAgentProfile({ name, brain: { kind: "model", model: null } });
    const chat = agent.createConversation(null, profile.id);
    agent.renameConversation(chat.id, `${name} review`);
  }
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
  page.setDefaultTimeout(6000);
  await page.route("**/api/update**", (route: any) => route.fulfill({ status: 204 }));
  const errors: string[] = [];
  page.on("pageerror", (error: Error) => errors.push(error.message));
  const peekAndPin = async (kind: string) => {
    await page.locator(`[data-sidebar-flyout-trigger=${kind}]`).hover();
    const peek = page.locator(".sb-flyout.is-open");
    await peek.waitFor();
    assert.equal(await peek.evaluate((el: HTMLElement) => getComputedStyle(el).backdropFilter), "none");
    await peek.locator(".drawer-head .drawer-icon").first().click();
    await page.locator(`[data-sidebar-dock=${kind}]`).waitFor();
  };
  await page.goto(`${base}/notes`);
  await peekAndPin("notes");
  const search = page.locator(".drawer-search input");
  const tree = page.locator("[data-note-tree-surface]");
  await tree.getByText("Experiments").waitFor();
  const stored = () => page.evaluate(() => localStorage.getItem("etude.notes.open"));
  const before = await stored();
  await page.keyboard.press("/");
  assert.ok(await search.evaluate((el: HTMLElement) => el === document.activeElement));
  await search.fill("Pendulum");
  await page.locator(".drawer-scroll").getByText("Pendulum period").waitFor();
  await search.fill("Measurements");
  await page.locator(".drawer-scroll").getByText("Measurements").waitFor();
  await search.press("Escape");
  await tree.waitFor();
  assert.equal(await stored(), before);
  assert.equal(await tree.getByText("Pendulum period").count(), 0);
  await page.locator(".drawer-section-toggle").filter({ hasText: "Recent" }).click();
  assert.equal(await page.locator(`.note-row[data-note-row="${nested.id}"]`).count(), 0);
  await tree.locator(`[data-note-row="${folder.id}"] .note-row-chev`).click();
  await tree.getByText("Pendulum period").waitFor();
  assert.equal(await page.locator(`.note-row[data-note-row="${nested.id}"]`).count(), 1);
  // Active row keeps its primary tint on hover.
  const activeRow = page.locator(`.note-row[data-note-row="${nested.id}"]`);
  await activeRow.click();
  await page.locator(`.note-row.is-on[data-note-row="${nested.id}"]`).waitFor();
  const activeBgIdle = await activeRow.evaluate((el: HTMLElement) => getComputedStyle(el).backgroundColor);
  await activeRow.hover();
  assert.equal(await activeRow.evaluate((el: HTMLElement) => getComputedStyle(el).backgroundColor), activeBgIdle);
  // Leaving Notebook for another page hides the Notebook sidebar, so Browse stays clean and owns `/`.
  await page.locator("nav").getByRole("button", { name: "Decks" }).click();
  await page.locator('[data-flashcards-subpages] [data-flashcards-subpage="/browse"]').click();
  const browseSearch = page.locator(".browse-search input");
  await browseSearch.waitFor();
  assert.equal(await page.locator("[data-sidebar-dock]").count(), 0);
  await page.keyboard.press("/");
  assert.equal(await browseSearch.evaluate((el: HTMLElement) => el === document.activeElement), true);
  // Returning to Notebook restores its docked sidebar.
  await page.locator('[data-sidebar-flyout-trigger="notes"]').click();
  await page.locator('[data-sidebar-dock="notes"]').waitFor();
  await tree.waitFor();
  for (const [label, kind] of [["Folder", "folder"], ["Page", "page"], ["Canvas", "canvas"], ["Board", "kanban"]]) {
    const created = page.waitForResponse((r: any) => r.url() === `${base}/api/notes` && r.request().method() === "POST");
    await page.locator(".drawer-bar").getByText(label, { exact: true }).click();
    assert.equal((await (await created).json()).kind, kind);
    if (kind === "folder") await page.locator(".note-row-rename").press("Enter");
  }
  await page.goto(`${base}/agents`);
  await peekAndPin("agents");
  const filter = page.locator(".drawer-head .csb-all-agents");
  const chats = page.locator("[data-chat-row]");
  const agents = page.locator(".drawer-person[aria-pressed]");
  assert.equal(await page.locator(".csb .drawer-bar, .csb-group-agent").count(), 0);
  await filter.click();
  await agents.filter({ hasText: "Atlas" }).click();
  assert.deepEqual(await chats.locator("[data-chat-title]").allTextContents(), ["Atlas review"]);
  await filter.click();
  await agents.first().waitFor();
  assert.equal(await agents.count(), 7); // All, the default agent and five sample profiles.
  await agents.filter({ hasText: "Quill" }).click();
  assert.deepEqual(await chats.locator("[data-chat-title]").allTextContents(), ["Quill review"]);
  await filter.click();
  await agents.filter({ hasText: /^All$/ }).click();
  assert.equal(await chats.count(), 5);
  // Leaving Etudex for Home hides the Etudex sidebar, and returning restores it.
  await page.locator("nav").getByRole("button", { name: "Home" }).click();
  await page.locator('[data-app-room="/start"]').waitFor();
  assert.equal(await page.locator("[data-sidebar-dock]").count(), 0);
  await page.locator('[data-sidebar-flyout-trigger="agents"]').click();
  await page.locator('[data-sidebar-dock="agents"]').waitFor();
  // Hovering Notebook from Home never opens a cross-page hover preview.
  await page.locator("nav").getByRole("button", { name: "Home" }).click();
  await page.locator('[data-app-room="/start"]').waitFor();
  assert.equal(await page.locator("[data-sidebar-dock]").count(), 0);
  await page.locator('[data-sidebar-flyout-trigger="notes"]').hover();
  await page.waitForTimeout(220);
  assert.equal(await page.locator(".sb-flyout.is-open").count(), 0);
  // In collapsed rail mode on Etudex, Etudex peeks its drawer while other icons show their name tooltip and dismiss it.
  await page.locator('[data-sidebar-flyout-trigger="agents"]').click();
  await page.locator('[data-sidebar-dock="agents"]').waitFor();
  await page.locator('[data-sidebar-dock="agents"] .drawer-head .drawer-icon').first().click();
  await page.locator('[data-sidebar-dock="agents"]').waitFor({ state: "detached" });
  await page.locator('[data-shell-sidebar][data-collapsed]').waitFor();
  await page.locator('[data-sidebar-flyout-trigger="notes"]').hover();
  await page.locator('[data-slot="tooltip-content"]', { hasText: "Notes" }).waitFor();
  assert.equal(await page.locator(".sb-flyout.is-open").count(), 0);
  await page.locator('[data-nav-route="/agenda"] button').hover();
  await page.locator('[data-slot="tooltip-content"]', { hasText: "Agenda" }).waitFor();
  await page.locator('[data-nav-route="/market"] button').hover();
  await page.locator('[data-slot="tooltip-content"]', { hasText: "Market" }).waitFor();
  await page.locator('[data-sidebar-flyout-trigger="agents"]').hover();
  await page.locator('.sb-flyout.is-open[data-sidebar-flyout="agents"]').waitFor();
  await page.locator('[data-sidebar-flyout-trigger="notes"]').hover();
  await page.locator(".sb-flyout").waitFor({ state: "detached" });
  await page.locator('[data-slot="tooltip-content"]', { hasText: "Notes" }).waitFor();
  // Moving straight up along the right edge of collapsed buttons mid-slide-in must also dismiss the flyout.
  const etudexBox = await page.locator('[data-sidebar-flyout-trigger="agents"]').boundingBox();
  const notesBox = await page.locator('[data-sidebar-flyout-trigger="notes"]').boundingBox();
  assert.ok(etudexBox && notesBox);
  await page.mouse.move(etudexBox.x + etudexBox.width - 8, etudexBox.y + etudexBox.height / 2);
  await page.waitForTimeout(115);
  await page.mouse.move(notesBox.x + notesBox.width - 8, notesBox.y + notesBox.height / 2);
  await page.locator(".sb-flyout").waitFor({ state: "detached" });
  await page.locator('[data-slot="tooltip-content"]', { hasText: "Notes" }).waitFor();
  await page.goto(`${base}/notes?device=phone`);
  await page.locator('[data-device="phone"] :is([data-note-row], [data-pn-card], [data-pn-row], [data-phone-notebook])').first().waitFor();
  assert.equal(await page.locator(".drawer-search").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Tonal drawer checks passed");
} finally {
  await browser.close();
  server.close();
  e.close();
  rmSync(home, { recursive: true, force: true });
}
