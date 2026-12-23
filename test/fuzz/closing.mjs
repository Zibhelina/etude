import assert from "node:assert/strict";
import { join } from "node:path";
import { populate } from "./collection.mjs";
import { runProfiles } from "./profiles.mjs";
import { checkReloadGuard, delayWrite } from "../e2e/pending-write.mjs";
import { waitForResult } from "../e2e/browser-preview.mjs";

await runProfiles("closing", async ({ page, site, width, out, touch, record }) => {
  const press = (el) => (touch ? el.tap() : el.click());
  const button = (root, name) => root.getByRole("button", { name, exact: true });
  const shot = (name) => page.screenshot({ path: join(out, width + "-" + name + ".png") });
  const paths = await populate(page, site.origin);
  const check = async (step, expected) => {
    await checkReloadGuard(page, expected, step);
    record({ step, warned: expected });
    console.log(width, step, expected);
  };
  const editor = page.locator(".item-inspector:visible");
  const answer = editor.locator(":is([contenteditable=true], textarea):visible").nth(1);
  const readAnswer = () => answer.evaluate((el) => ("value" in el ? el.value : el.innerText));
  const openCard = async () => {
    await page.goto(site.origin + "/browse");
    await press(page.locator('[data-item-row][data-id="qa-card-0"]'));
    if (width === 390) {
      const editBtn = page.locator(".pdr-fc-edit-btn");
      await editBtn.waitFor();
      await press(editBtn);
    } else {
      const editBtn = page.locator('#browse-inspector .bu-seg button:has-text("Edit")');
      await editBtn.waitFor();
      if (await editBtn.getAttribute("aria-pressed") !== "true") await press(editBtn);
    }
    await answer.waitFor();
  };
  await openCard();
  await press(answer);
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText("First version");
  const cardWrite = await delayWrite(page, "PUT", "/api/items/qa-card-0");
  await press(button(editor, "Save"));
  await cardWrite.waiting();
  await press(answer);
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText(" + later edit");
  await shot("pending");
  await check("card saving", true);
  await cardWrite.release();
  await page.waitForFunction(() => {
    const save = document.querySelector("[data-savebar] button:last-child") ?? Array.from(document.querySelectorAll(".item-inspector button")).find((b) => b.textContent?.trim() === "Save");
    return !!save && !save.disabled;
  });
  await shot("later-edit");
  assert.equal(await readAnswer(), "First version + later edit");
  await check("card changed while saving", true);
  await press(button(editor, "Save"));
  if (width === 390) await editor.waitFor({ state: "hidden" });
  else await editor.locator("[data-savebar][inert]").waitFor({ state: "attached" });
  await check("card saved", false);
  await openCard();
  assert.equal(await readAnswer(), "First version + later edit");
  console.log(width, "card both edits survived");
  await page.goto(site.origin + "/" + paths.note);
  await page.locator(".ProseMirror:visible").filter({ hasText: "Café" }).first().waitFor();
  const editMode = page.locator('button[data-note-mode="reading"]:visible');
  if (await editMode.count()) await press(editMode.first());
  const note = page.locator(".ProseMirror[contenteditable=true]:visible").filter({ hasText: "Café" }).first();
  await press(note.locator("p").first());
  await page.keyboard.press("Control+End");
  const noteWrite = await delayWrite(page, "PATCH", "/api/notes/");
  await page.keyboard.insertText(" last sentence");
  await noteWrite.waiting();
  await check("notes saving", true);
  const openDrawerNav = async (id) => {
    await press(page.locator("[data-phone-menu-button]:visible").first());
    const drawer = page.locator("nav[data-phone-drawer]");
    await drawer.waitFor();
    await press(drawer.locator(`[data-drawer-nav="${id}"]`));
  };
  if (width === 390) {
    await shot("phone");
    await press(button(page, "Back to Notebook"));
    await page.waitForURL("**/notes");
    await openDrawerNav("home");
  } else {
    const home = page.locator("[data-shell-sidebar]");
    await press(button(home, "Home"));
  }
  await page.waitForURL("**/start");
  await page.waitForTimeout(350);
  await shot("home");
  await check("notes saving after leaving", true);
  const expected = "Café 日本語 Etude last sentence";
  if (width === 390) {
    await openDrawerNav("notebook");
    await page.waitForURL("**/notes*");
    await press(page.getByText("QA Study notes", { exact: true }).filter({ visible: true }).first());
    await page.waitForURL("**/notes?id=*");
    await page.waitForTimeout(400);
    if (await note.isVisible()) {
      assert.equal(await note.innerText(), expected, "Never display the old text as saved");
      await check("notes saving after reopen", true);
    }
  }
  await noteWrite.release();
  await waitForResult(
    page,
    async (id) => {
      const res = await window.__etudeCore.fetch("/api/notes/" + id);
      return JSON.stringify(await res.json()).includes("last sentence");
    },
    new URLSearchParams(paths.note.split("?")[1]).get("id"),
    "last sentence persisted"
  );
  await check("notes written", false);
  if (width === 390) {
    await page.locator(".ProseMirror:visible").filter({ hasText: "Café" }).first().getByText(expected, { exact: true }).waitFor();
    await shot("reopened");
    console.log(width, "returned before save, latest sentence shown");
  }
  await page.goto(site.origin + "/" + paths.note);
  await page.locator(".ProseMirror:visible").filter({ hasText: "Café" }).first().waitFor();
  assert.equal(await page.locator(".ProseMirror:visible").filter({ hasText: "Café" }).first().innerText(), expected);
  await shot("reload");
  console.log(width, "note survived leaving and reload");
});
