// Run against an isolated `etude serve --port 4690` with the same temporary ETUDE_HOME.
// Set PLAYWRIGHT_FROM to the directory containing node_modules and CHROMIUM to the browser executable.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

const { chromium } = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"))("playwright-core");
assert.ok(resolve(process.env.ETUDE_HOME ?? "").startsWith(tmpdir() + sep), "Use a temporary ETUDE_HOME");
const port = Number(process.env.ETUDE_TEST_PORT ?? 4690);
assert.equal(port, 4690, "Use the disposable Notebook server");
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" });
const created = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.route("**/api/update**", (route) => route.fulfill({ json: {} }));
  const request = page.request;
  const settings = await request.patch(base + "/api/settings", { data: { "onboarding.done": true } });
  assert.ok(settings.ok(), await settings.text());
  const room = page.locator('[data-workbench-layer="notes"]');
  const editor = room.locator(".note-editor .ProseMirror").first();
  const host = page.locator(".note-slash-host");
  const etudex = page.locator('[data-sidebar-flyout-trigger="agents"]').first();

  async function openSuggestion(query) {
    const note = await request.post(base + "/api/notes", { data: { title: "Suggestion test", kind: "page" } });
    assert.ok(note.ok(), await note.text());
    const { id } = await note.json();
    created.push(id);
    await page.goto(base + "/notes?id=" + id);
    await editor.click();
    await page.keyboard.type(query);
    if (query.startsWith("/")) await host.getByText("Nothing called that", { exact: true }).waitFor();
    else await host.getByRole("option").first().waitFor();
    assert.equal(await host.count(), 1, query);
  }

  for (const query of ["/doesnotexist", "[[unmatched"]) {
    await openSuggestion(query);
    // A keyboard-style activation changes rooms without first blurring the editor.
    if (query.startsWith("/")) await etudex.click();
    else await etudex.evaluate((button) => button.click());
    await page.waitForURL("**/agents");
    await page.locator('[data-workbench-layer="notes"].is-backgrounded[inert]').waitFor({ state: "attached" });
    assert.equal(await host.count(), 0, `${query} left a popup in Etudex`);
    assert.equal(await editor.locator("[data-decoration-id]").count(), 0, `${query} stayed active`);
    console.log(query, "→ /agents, 0 suggestion hosts");
  }

  await openSuggestion("[[unmatched");
  await host.getByRole("option").first().focus();
  assert.equal(await host.count(), 1, "Moving focus inside the menu closed it");
  await room.locator("textarea.note-title").first().focus();
  assert.equal(await host.count(), 0, "Moving focus outside the editor and menu left a popup");
  assert.equal(await editor.locator("[data-decoration-id]").count(), 0);

  await openSuggestion("/doesnotexist");
  await room.evaluate((element) => { element.inert = true; });
  assert.equal(await host.count(), 0, "An inert editor left a popup without a route change");
  assert.equal(await editor.locator("[data-decoration-id]").count(), 0);
  await openSuggestion("/doesnotexist");
  await room.evaluate((element) => { element.style.display = "none"; });
  assert.equal(await host.count(), 0, "A hidden editor left a popup");
  await openSuggestion("[[unmatched");
  await editor.evaluate((element) => element.remove());
  assert.equal(await host.count(), 0, "A disconnected editor left a popup");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  for (const id of created) {
    const archived = await fetch(base + "/api/notes/" + id + "/archive", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ archived: true }),
    });
    assert.ok(archived.ok, await archived.text());
  }
}
