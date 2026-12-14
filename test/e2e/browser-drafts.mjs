// Card edits must survive cancelled exits from the Browse drawer and the deck sheet.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { browserPreview, waitForResult } from "./browser-preview.mjs";
import { populate } from "../fuzz/collection.mjs";

const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "webkit", "firefox"].includes(engine));
const launcher = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"))("playwright-core")[engine];
const out = process.env.SHOTS;
if (out) mkdirSync(out, { recursive: true });
const server = await browserPreview();
async function exercise(width, height, touch) {
  const context = await launcher.launchPersistentContext("", {
    executablePath: engine === "chromium" ? process.env.CHROMIUM ?? "/usr/bin/chromium" : undefined,
    viewport: { width, height }, hasTouch: touch, isMobile: touch, locale: "en-US", reducedMotion: "reduce",
  });
  const errors = [];
  const page = context.pages()[0] ?? await context.newPage();
  page.setDefaultTimeout(7000);
  const snap = async (name) => {
    if (out) await page.screenshot({ path: resolve(out, width + "-" + name + ".png") });
  };
  const press = (el) => touch ? el.tap() : el.click();
  const editor = page.locator(".item-inspector:visible");
  const answer = editor.locator("[contenteditable=true]:visible").nth(1);
  const dialog = page.getByRole("alertdialog", { name: "Unsaved changes" });
  const button = (el, name) => el.getByRole("button", { name, exact: true });
  const row = (n) => page.locator('[data-item-row][data-id="qa-card-' + n + '"]');
  const draft = "Meu rascunho 日本語";
  async function edit() {
    assert.equal(await answer.innerText(), "3");
    await press(answer);
    await page.keyboard.press("Control+a");
    await page.keyboard.insertText(draft);
    await editor.locator("[data-savebar]:not([inert])").waitFor();
  }
  async function keep(step, leave) {
    const url = page.url();
    await leave();
    await dialog.waitFor();
    await snap(step);
    await press(button(dialog, "Keep editing"));
    await dialog.waitFor({ state: "detached" });
    assert.equal(await answer.innerText(), draft);
    assert.equal(page.url(), url);
    console.log(engine, width, step, "retained");
  }
  try {
    await context.route(/^https?:/, (r) => new URL(r.request().url()).origin === server.origin ? r.continue() : r.abort());
    page.on("pageerror", (err) => errors.push(err.message));
    const paths = await populate(page, server.origin);
    await page.goto(server.origin + "/?library=1");
    const browse = page.locator('[data-flashcards-subpages] [data-flashcards-subpage="/browse"]');
    await press(browse);
    await press(row(0));
    const home = button(page.locator("[data-shell-sidebar]"), "Home");
    if (width === 1440) {
      await answer.waitFor();
      await press(home);
      await page.waitForURL("**/start");
      await editor.waitFor({ state: "hidden" });
      await page.evaluate(() => history.back());
    }
    await edit();
    await keep("escape", () => page.keyboard.press("Escape"));
    const close = () => press(button(editor, width === 390 ? "Back to list" : "Close"));
    await keep("close", close);
    await keep("practice", () => press(button(editor, "Practice")));
    const historyBack = () => page.evaluate(() => history.back());
    await keep("history", historyBack);
    if (width === 1440) {
      const length = await page.evaluate(() => history.length);
      await keep("forward", () => page.evaluate(() => history.forward()));
      await keep("forward-again", () => page.evaluate(() => history.forward()));
      assert.equal(await page.evaluate(() => history.length), length);
      await keep("sidebar", () => press(home));
      await keep("row", () => press(row(1)));
      await button(editor, "Close").focus();
      await keep("arrow", () => page.keyboard.press("ArrowDown"));
    }
    if (engine === "chromium") {
      const unload = page.waitForEvent("dialog");
      await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
      const warning = await unload;
      assert.equal(warning.type(), "beforeunload");
      await warning.dismiss();
      assert.equal(await answer.innerText(), draft);
      console.log(engine, width, "reload cancelled");
    }
    await close();
    await press(button(dialog, "Discard"));
    await editor.waitFor({ state: "hidden" });
    await press(row(0));
    assert.equal(await answer.innerText(), "3");
    await close();
    await editor.waitFor({ state: "hidden" });
    await press(row(0));
    await edit();
    await historyBack();
    await press(button(dialog, "Discard"));
    await browse.waitFor();
    assert.equal(new URL(page.url()).pathname, "/");
    await page.evaluate(() => history.forward());
    assert.equal(await answer.innerText(), "3");
    await close();
    await editor.waitFor({ state: "hidden" });
    if (width === 1440) {
      // Open Browse inside Notebook instead of as a standalone room.
      await page.goto(server.origin + "/notes");
      await page.locator(".note-pane").first().waitFor();
      await button(page.locator("[data-shell-sidebar]"), "Decks").click({ button: "right" });
      await press(page.getByRole("menuitem", { name: /^Open to the side/ }));
      const pane = page.locator("[data-screen-pane]");
      await pane.waitFor({ state: "attached" });
      await press(pane.locator('[data-flashcards-subpage="/browse"]'));
      await press(row(0));
      await edit();
      const newTab = () => press(button(pane, "New tab"));
      const closeTab = () => press(button(pane, "Close Browse"));
      await keep("notebook-new-tab", newTab);
      await keep("notebook-close-tab", closeTab);
      await keep("notebook-practice", () => press(button(editor, "Practice")));
      await newTab();
      await press(button(dialog, "Discard"));
      await editor.waitFor({ state: "hidden" });
      await press(page.getByRole("tab", { name: /^Browse/ }));
      assert.equal(await answer.innerText(), "3");
      await edit();
      await closeTab();
      await press(button(dialog, "Discard"));
      await editor.waitFor({ state: "hidden" });
      await page.getByRole("tab", { name: /^Browse/ }).waitFor({ state: "detached" });
    }
    await page.goto(server.origin + "/" + paths.deck);
    await press(page.getByRole("tab", { name: "Cards", exact: true }));
    await press(page.getByText(/^0 \+ 3/).first());
    await edit();
    await keep("sheet", () => page.keyboard.press("Escape"));
    const back = () => press(button(editor, "Back to list"));
    await keep("sheet-back", back);
    await press(button(editor, "Save"));
    await editor.locator("[data-savebar][inert]").waitFor({ state: "attached" });
    await back();
    await editor.waitFor({ state: "hidden" });
    await page.goto(server.origin + "/browse");
    await press(row(0));
    assert.equal(await answer.innerText(), draft);
    if (width === 1440) {
      // The inspector stays mounted while bulk actions update the same card.
      const bulk = page.locator(".browse-bulk");
      const modal = page.getByRole("dialog");
      const deck = editor.locator('input[list^="decks-"]');
      async function select(action) {
        await press(page.locator('.browse-page button[aria-label="Select"]').first());
        await press(row(0));
        await press(button(bulk, action));
      }
      async function move(destination) {
        await select("Move");
        await modal.locator("input").first().fill(destination);
        await press(button(modal, "Move"));
      }
      async function checkDeck(value) {
        await page.waitForFunction((name) => document.querySelector('.item-inspector input[list^="decks-"]')?.value === name, value);
        assert.equal(await deck.inputValue(), value);
      }
      const revised = "Revisada durante o lote";
      await press(answer);
      await page.keyboard.press("Control+a");
      await page.keyboard.insertText(revised);
      await move("数学");
      await checkDeck("数学");
      await press(page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo", exact: true }).last());
      await checkDeck("QA & Notes");
      await move("数学");
      await checkDeck("数学");
      await select("Tags");
      await modal.locator("input").first().fill("revisar");
      await modal.locator("input").first().press("Enter");
      await press(button(modal, "Apply"));
      await editor.getByText("revisar", { exact: true }).first().waitFor();
      await select("More actions");
      await press(page.getByRole("menuitem", { name: "Archive", exact: true }));
      await editor.getByText("archived", { exact: true }).first().waitFor();
      assert.equal(await answer.innerText(), revised);
      await snap("bulk");
      await press(button(editor, "Save"));
      await editor.locator("[data-savebar][inert]").waitFor({ state: "attached" });
      await page.reload();
      await answer.waitFor();
      const stored = await page.evaluate(async () => (await window.__etudeCore.fetch("/api/items/qa-card-0")).json());
      assert.equal(stored.deck, "数学");
      assert.deepEqual(stored.tags, ["revisar"]);
      assert.equal(stored.archived, true);
      assert.equal(stored.fields.back, revised);
      console.log(engine, width, "bulk move, undo, tags and archive survived save and reload");
    }
    // Rotate a phone or narrow a tablet/desktop window with unsaved changes.
    const sizes = width === 390 ? [[844, 390], [390, 492]] :
      width === 820 ? [[1180, 820], [507, 1180], [375, 820]] : [[816, 564], [550, 640]];
    const save = button(editor, "Save");
    let expected = await answer.innerText();
    async function append(text) {
      await press(answer);
      await page.keyboard.press("End");
      await page.keyboard.insertText(text);
      expected += text;
      assert.equal(await answer.innerText(), expected);
    }
    await append(" →");
    await press(button(editor, "More"));
    await press(page.getByRole("menuitem", { name: "Suspend", exact: true }));
    const suspended = editor.getByText("suspended", { exact: true }).first();
    await suspended.waitFor();
    const flags = () => page.evaluate(async () => {
      const res = await window.__etudeCore.fetch("/api/items/qa-card-0");
      return (await res.json()).cards.map((card) => Boolean(card.suspended));
    });
    assert.deepEqual(await flags(), [true]);
    assert.equal(await answer.innerText(), expected);
    await snap("suspended");
    await press(page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo", exact: true }).last());
    await suspended.waitFor({ state: "hidden" });
    assert.deepEqual(await flags(), [false]);
    assert.equal(await answer.innerText(), expected);
    console.log(engine, width, "suspend and undo persisted without losing the draft");
    for (const [w, h] of sizes) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [w, h]);
      await answer.scrollIntoViewIfNeeded();
      await append(" " + w);
      await snap("resize-" + w);
      const box = await save.boundingBox();
      assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= w && box.y + box.height <= h);
      await save.click({ trial: true });
    }
    await press(save);
    await editor.locator("[data-savebar][inert]").waitFor({ state: "attached" });
    await page.setViewportSize({ width, height });
    await page.reload();
    assert.equal(await answer.innerText(), expected);
    console.log(engine, width, "typing after resize, save and reload verified");

    const note = await page.evaluate(async () => {
      const write = async (path, method, body) => {
        const res = await window.__etudeCore.fetch(path, {
          method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        if (!res.ok) throw new Error(await res.text());
        return res.json();
      };
      await write("/api/items/qa-embedded", "PUT", {
        type: "basic", deck: "QA", fields: { front: "Question", back: "Answer" },
        tags: ["notes", "keep"], source: "Book", notes: "Extra", archived: true,
      });
      return (await write("/api/notes", "POST", { title: "Inline card", doc: {
        type: "doc", content: [{ type: "noteCard", attrs: { item: "qa-embedded" } }],
      } })).id;
    });
    await page.goto(server.origin + "/notes?id=" + encodeURIComponent(note));
    const block = page.locator(".note-card");
    await press(button(block, "Edit"));
    const inlineAnswer = block.locator("[contenteditable=true]").nth(1);
    await press(inlineAnswer);
    await inlineAnswer.press("Control+a");
    await page.keyboard.insertText("Revised");
    await press(button(block, "Save"));
    await button(block, "Edit").waitFor();
    await page.reload();
    await button(block, "Edit").waitFor();
    const { fields, tags, source, notes, archived } = await page.evaluate(async () =>
      (await window.__etudeCore.fetch("/api/items/qa-embedded")).json());
    assert.deepEqual({ fields, tags, source, notes, archived }, {
      fields: { front: "Question", back: "Revised" }, tags: ["notes", "keep"], source: "Book", notes: "Extra", archived: true,
    });
    console.log(engine, width, "inline card metadata preserved");
    const frame = block.frameLocator("iframe.note-cards-frame");
    const content = frame.frameLocator("iframe:visible").first();
    const reveal = frame.getByRole("button", { name: "Show answer" });
    await content.getByText("Question", { exact: true }).first().waitFor();
    await snap("inline-card");
    await press(reveal);
    await content.getByText("Revised", { exact: true }).first().waitFor();
    await snap("inline-answer");
    await press(frame.getByRole("button", { name: /^Good/ }));
    await waitForResult(page, async () => {
      const saved = await (await window.__etudeCore.fetch("/api/items/qa-embedded")).json();
      return saved.reviews.length === 1 && saved.reviews[0].rating === 3;
    }, undefined, "single review in parent collection");
    console.log(engine, width, "review recorded in parent collection");
    assert.deepEqual(errors, []);
    console.log(engine, width, "discard and save verified");
  } catch (err) {
    await snap("failure");
    throw err;
  } finally {
    await context.close();
  }
}
try {
  await exercise(1440, 900, false);
  if (engine !== "firefox") {
    await exercise(390, 844, true);
    await exercise(820, 1180, true);
  }
} finally {
  await server.close();
}
