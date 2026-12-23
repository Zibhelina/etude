import assert from "node:assert/strict";
import { join } from "node:path";
import { populate } from "./collection.mjs";
import { runProfiles } from "./profiles.mjs";
import { checkReloadGuard, delayWrite } from "../e2e/pending-write.mjs";
import { waitForResult } from "../e2e/browser-preview.mjs";

await runProfiles("tables", async ({ page, site, width, phone, out, touch, record }) => {
  page.setDefaultTimeout(16000);
  const press = (el) => (touch ? el.tap() : el.click());
  const button = (name) => page.getByRole("button", { name, exact: true }).first();
  const shot = (name) => page.screenshot({ path: join(out, width + "-" + name + ".png") });
  const paths = await populate(page, site.origin);
  const open = () => page.goto(site.origin + "/" + paths.database);
  const id = new URLSearchParams(paths.database.split("?")[1]).get("id");
  const name = page.locator(".db-name:visible");
  const value = "QA Geometria";
  const cell = "Área do círculo";
  const saved = async (title) =>
    waitForResult(
      page,
      async ({ id, value, cell }) => {
        const note = await (await window.__etudeCore.fetch("/api/notes/" + id)).json();
        return note.title === value && note.database.rows.some((r) => r.props.title === cell);
      },
      { id, value: title, cell },
      "stored database name and row"
    );
  try {
    await open();
    const blank = button("New empty database");
    await blank.waitFor();
    const write = await delayWrite(page, "PATCH", "/api/notes/" + id);
    await press(blank);
    const input = page.locator(".db-data .db-sticky :is(input,textarea):visible").first();
    await input.fill(cell);
    await input.press("Enter");
    await name.fill(value);
    await name.press("Enter");
    await write.waiting();
    await shot("pending");
    assert.equal(await name.inputValue(), value);
    await checkReloadGuard(page, true, "database row and title pending");
    if (phone) {
      await press(button("Back to Notebook"));
      await press(page.locator("[data-phone-menu-button]:visible").first());
      const drawer = page.locator("nav[data-phone-drawer]");
      await drawer.waitFor();
      await press(drawer.locator('[data-drawer-nav="home"]'));
    } else {
      const shell = page.locator("[data-shell-sidebar]");
      await press(shell.getByRole("button", { name: "Home", exact: true }));
    }
    await page.waitForURL("**/start");
    await checkReloadGuard(page, true, "database pending after leaving");
    await write.release();
    await saved(value);
    await checkReloadGuard(page, false, "database saved");
    await open();
    await page.locator(".db-data").getByText(cell, { exact: true }).waitFor();
    assert.equal(await name.inputValue(), value);
    await shot("restored");
    record({ title: value, cell, restored: true });
    console.log(width, "saved and reopened");

    // Reject one local write. The failed draft must stay protected until Retry succeeds.
    await page.evaluate((path) => {
      const send = window.__etudeTransport;
      window.__etudeTransport = async (input, init) => {
        if (init?.method === "PATCH" && String(input) === path) {
          window.__etudeTransport = send;
          return Response.json({ error: "QA write failed" }, { status: 503 });
        }
        return send(input, init);
      };
    }, "/api/notes/" + id);
    const updated = value + " final";
    await name.fill(updated);
    await name.press("Enter");
    const error = page.locator(".db-danger[role=alert]").filter({ hasText: "QA write failed" });
    await error.waitFor();
    await shot("rejected");
    await checkReloadGuard(page, true, "database draft needs retry");
    await press(error.getByRole("button", { name: "Retry" }));
    await error.waitFor({ state: "hidden" });
    await saved(updated);
    await checkReloadGuard(page, false, "database retry saved");
    await page.reload();
    await page.locator(".db-data").getByText(cell, { exact: true }).waitFor();
    assert.equal(await name.inputValue(), updated);
    await shot("retried");
    record({ title: updated, cell, retried: true });
    console.log(width, "recovered after rejected write and reload");
    for (const label of ["Board", "Gallery", "List", "Calendar", "Timeline", "Table"]) {
      const compact = page.locator(".db-tabs-compact .db-tab-pill");
      if (await compact.isVisible()) {
        await press(compact);
        await press(page.locator(".db-pop").getByRole("button", { name: label, exact: true }));
        await page.locator(".db-tabs-compact .db-tab-pill", { hasText: label }).waitFor();
      } else {
        const tab = page.locator(".db-tabs").getByRole("tab", { name: label, exact: true });
        await press(tab);
        await page.locator(".db-tabs").getByRole("tab", { name: label, exact: true, selected: true }).waitFor();
      }
      await page.locator(".db-layout").waitFor();
      if (label === "Table") await page.locator(".db-data").getByText(cell, { exact: true }).waitFor();
      await shot(label);
      record({ tab: label, selected: true });
    }
    console.log(width, "six views selected and returned to saved row");
  } catch (error) {
    console.log(width, page.url(), (await page.locator("body").innerText()).slice(-240));
    await shot("failure");
    throw error;
  }
});
