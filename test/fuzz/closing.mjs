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
  const answer = editor.locator("[contenteditable=true]:visible").nth(1);
  const openCard = async () => {
    await page.goto(site.origin + "/browse");
    await press(page.locator('[data-item-row][data-id="qa-card-0"]'));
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
  await page.waitForFunction(() => document.querySelector("[data-savebar] button:last-child:enabled"));
  await shot("later-edit");
  assert.equal(await answer.innerText(), "First version + later edit");
  await check("card changed while saving", true);
  await press(button(editor, "Save"));
  await editor.locator("[data-savebar][inert]").waitFor({ state: "attached" });
  await check("card saved", false);
  await openCard();
  assert.equal(await answer.innerText(), "First version + later edit");
  console.log(width, "card both edits survived");
  await page.goto(site.origin + "/" + paths.note);
  const note = page.locator(".ProseMirror[contenteditable=true]:visible").filter({ hasText: "Café" }).first();
  await press(note.locator("p").first());
  await page.keyboard.press("Control+End");
  const noteWrite = await delayWrite(page, "PATCH", "/api/notes/");
  await page.keyboard.insertText(" last sentence");
  await noteWrite.waiting();
  await check("notes saving", true);
  if (width === 390) {
    await shot("phone");
    await press(button(page, "Back to Notebook"));
    await page.waitForURL("**/notes");
  }
  const home = page.locator(width === 390 ? "[data-phone-dock]" : "[data-shell-sidebar]");
  await press(button(home, "Home"));
  await page.waitForURL("**/start");
  await page.waitForTimeout(350);
  await shot("home");
  await check("notes saving after leaving", true);
  const expected = "Café 日本語 Etude last sentence";
  if (width === 390) {
    await press(button(home, "Notes"));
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
    await note.getByText(expected, { exact: true }).waitFor();
    await shot("reopened");
    console.log(width, "returned before save, latest sentence shown");
  }
  await page.goto(site.origin + "/" + paths.note);
  assert.equal(await note.innerText(), expected);
  await shot("reload");
  console.log(width, "note survived leaving and reload");
});
