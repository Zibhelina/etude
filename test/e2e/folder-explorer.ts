// PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/folder-explorer.ts
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { docFromText } from "../../src/core/notes.ts";
import { withLaunch } from "./launch-fixture.ts";

await withLaunch(async ({ page, base, e, expected }) => {
  e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
  const start = e.notes.create({ title: "Start here" });
  const root = e.notes.create({ title: "Collection", kind: "folder" });
  const sub = e.notes.create({ parentId: root.id, title: "Drawings", kind: "folder" });
  const nested = e.notes.create({ parentId: sub.id, title: "Outline", doc: docFromText("Inside the outline") });
  const note = e.notes.create({ parentId: root.id, title: "Journal", doc: docFromText("New observations") });
  for (let i = 1; i < 40; i++) e.notes.create({ parentId: root.id, title: `Section ${i}` });
  const tail = e.notes.create({ parentId: root.id, title: "Summary", doc: docFromText("Beyond the first batch") });
  const dir = join(e.home, "Samples");
  mkdirSync(join(dir, "Reports"), { recursive: true });
  writeFileSync(join(dir, "Reports", "Draft.md"), "Draft contents");
  const disk = `fs:${e.folders.open(dir).id}`;
  const reports = `${disk}/Reports`;
  const draft = `${reports}/Draft.md`;

  const row = (id: string) => page.locator(`[data-notes-slot] [data-note-row="${id}"]`);
  const tab = (id: string, active: boolean) => page.locator(`[data-tab="${id}"][aria-selected="${active}"]`);
  const explorer = page.locator(".folder-explorer");
  const card = (id: string) => explorer.locator(`.fe-card[data-id="${id}"]`);
  const list = (id: string) => explorer.locator(`.fe-list-row[data-id="${id}"]`);
  const column = (id: string) => explorer.locator(`.fe-column button[data-id="${id}"]`);
  const peek = explorer.locator(".fe-peek");
  const click = async (key: string) => explorer.getByRole("button", { name: await expected(`notes.folder.${key}`), exact: true }).click();

  await page.goto(`${base}notes?id=${start.id}`);
  await page.locator("textarea.note-title").waitFor();
  await page.locator('[data-drawer-expand="notes"]').click();
  await row(root.id).locator(".note-row-chev").click();
  await row(sub.id).waitFor();
  await row(root.id).press("Space");
  await row(sub.id).waitFor({ state: "detached" });
  await row(root.id).press("ArrowRight");
  await row(sub.id).waitFor();
  await row(root.id).press("ArrowLeft");
  await row(sub.id).waitFor({ state: "detached" });
  assert.equal(await row(start.id).getAttribute("aria-selected"), "true");

  await row(root.id).click({ modifiers: ["ControlOrMeta"] });
  await tab(root.id, false).waitFor();
  await row(disk).click({ button: "middle" });
  await tab(disk, false).waitFor();
  assert.ok(await tab(start.id, true).isVisible());
  await row(root.id).press("Enter");
  await tab(root.id, true).waitFor();
  assert.equal(await page.locator(".note-topbar .note-nav-btn").count(), 2);
  assert.equal(await explorer.locator(".fe-top .fe-icon").count(), 0);
  await card(sub.id).locator(".fe-child", { hasText: nested.title }).waitFor();
  assert.equal(await page.locator(".note-topbar .note-nav-btn").count(), 2);
  assert.equal(await explorer.locator(".fe-top .fe-icon").count(), 0);
  await card(note.id).hover();
  await card(note.id).locator(".fe-eye").click();
  await peek.getByText("New observations").waitFor();
  const pinned = page.waitForResponse(`**/api/notes/${note.id}/pin`);
  await peek.getByRole("button", { name: "Pin", exact: true }).click();
  assert.equal((await pinned).status(), 200);
  await peek.getByRole("button", { name: "Unpin", exact: true }).waitFor();
  assert.ok(e.notes.get(note.id).pinned);
  await card(tail.id).locator(".fe-select").click();
  await peek.getByText("Beyond the first batch").waitFor();

  await card(sub.id).locator(".fe-folder-title").click();
  await card(nested.id).waitFor();
  await page.locator(".note-topbar").getByRole("button", { name: await expected("notes.view.backToNotebookAria"), exact: true }).click();
  await card(note.id).waitFor();
  await page.locator(".note-topbar").getByRole("button", { name: await expected("notes.folder.forwardAria"), exact: true }).click();
  await card(nested.id).waitFor();
  await page.locator(".note-topbar").getByRole("button", { name: await expected("notes.view.backToNotebookAria"), exact: true }).click();
  await card(sub.id).waitFor();

  await click("list");
  await list(sub.id).locator("[aria-expanded=false]").click();
  await list(nested.id).locator(".fe-label").click();
  await peek.getByText("Inside the outline").waitFor();
  assert.ok(await tab(root.id, true).isVisible());
  await list(sub.id).locator("[aria-expanded=true]").click();
  await list(nested.id).waitFor({ state: "detached" });

  await click("columns");
  await column(sub.id).click();
  await column(nested.id).click();
  await peek.getByText("Inside the outline").waitFor();
  await peek.getByRole("button", { name: "Close", exact: true }).click();
  await peek.waitFor({ state: "hidden" });
  await column(note.id).hover();
  await explorer.locator(`.fe-col-row:has(button[data-id="${note.id}"]) .fe-col-eye`).click();
  await peek.getByText("New observations").waitFor();
  await click("cards");
  await peek.waitFor({ state: "visible" });
  await peek.getByRole("button", { name: "Close", exact: true }).click();
  await peek.waitFor({ state: "hidden" });
  await card(note.id).locator(".fe-select").click();
  await tab(note.id, true).waitFor();

  // A disk directory never expanded in the sidebar must still expose its real children.
  await row(disk).click();
  await card(reports).locator(".fe-child", { hasText: "Draft" }).waitFor();
  assert.equal(await row(reports).count(), 0);
  await card(reports).hover();
  await card(reports).locator(".fe-folder-eye").click();
  await peek.getByText("Draft", { exact: true }).waitFor();
  await peek.getByRole("button", { name: "Close", exact: true }).click();
  await peek.waitFor({ state: "hidden" });
  await card(reports).hover();
  await card(reports).locator(".fe-folder-eye").click();
  await peek.getByText("Draft", { exact: true }).waitFor();
  await click("list");
  await list(reports).locator("[aria-expanded=false]").click();
  await list(draft).locator(".fe-label").click();
  await peek.getByText("Draft contents").waitFor();
  await click("columns");
  await column(reports).click();
  await column(draft).waitFor();
  assert.equal(await row(reports).count(), 0);
}, 1600);

await withLaunch(async ({ page, base, e }) => {
  e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
  const root = e.notes.create({ title: "Collection", kind: "folder" });
  const note = e.notes.create({ title: "Long".repeat(32), parentId: root.id });
  await page.goto(`${base}notes?device=phone&id=${root.id}`);
  const explorer = page.locator(".folder-explorer");
  const body = explorer.locator(`.fe-card[data-id="${note.id}"] .fe-select`);
  await body.waitFor();
  assert.equal(await explorer.locator(".fe-peek").isVisible(), false);
  assert.ok(await explorer.evaluate((el: HTMLElement) =>
    el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth + 1));
  await body.tap();
  assert.equal(await page.locator("textarea.note-title").inputValue(), note.title);
}, 390);
console.log("ok: folder navigation, previews, collapsed disk folders and phone layout");
