// Import a large local pack, search across pages and reopen the collection.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { browserPreview } from "./browser-preview.mjs";

const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "firefox", "webkit"].includes(engine));
const launcher = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"))("playwright-core")[engine];
const server = await browserPreview();
async function transfer(width, height, touch) {
  const errors = [];
  const activate = (el) => touch ? el.tap() : el.click();
  async function visit(fn) {
    const context = await launcher.launchPersistentContext("", {
      executablePath: engine === "chromium" ? process.env.CHROMIUM ?? "/usr/bin/chromium" : undefined,
      viewport: { width, height }, isMobile: touch, hasTouch: touch, locale: "en-US", reducedMotion: "reduce",
    });
    try {
      await context.route(/^https?:/, (r) => new URL(r.request().url()).origin === server.origin ? r.continue() : r.abort());
      const page = context.pages()[0] ?? await context.newPage();
      page.setDefaultTimeout(12000);
      page.on("pageerror", (e) => errors.push(e.message));
      return await fn(page);
    } finally {
      await context.close();
    }
  }
  const count = Number(process.env.QA_CARDS ?? 2501);
  assert.ok(Number.isSafeInteger(count) && count > 200);
  const deck = "QA Revisão";
  const items = Array.from({ length: count }, (_, i) => ({
    id: "qa-" + i, type: "basic", deck, fields: { front: "Revisão pergunta" + i + "xyz", back: "Resposta " + i },
  }));
  const buffer = Buffer.from(JSON.stringify({ etude: "pack/1", name: deck, decks: [{ name: deck }], items }));
  const out = process.env.SHOTS;
  if (out) await mkdir(out, { recursive: true });
  await visit(async (page) => {
    try {
      await page.goto(server.origin + "/?library=1");
      const pick = page.getByRole("button", { name: /^Import( file| from Anki)?$/ }).first();
      await pick.waitFor();
      const start = Date.now();
      const [chooser] = await Promise.all([page.waitForEvent("filechooser"), activate(pick)]);
      await chooser.setFiles({ name: "large.pack.json", mimeType: "application/json", buffer });
      await page.getByText(deck, { exact: true }).first().waitFor({ timeout: 60000 });
      console.log(engine, width, "imported", count, "in", Date.now() - start, "ms");
      await page.goto(server.origin + "/browse");
      const counter = page.locator("[data-browse-count]");
      const search = page.locator(".browse-search input:visible").first();
      await counter.waitFor();
      assert.equal(await counter.innerText(), count.toLocaleString("en-US") + " cards");
      await search.waitFor();
      for (const i of [0, 200, count - 1]) {
        await search.fill("pergunta" + i + "xyz");
        const row = page.locator('[data-item-row][data-id="qa-' + i + '"]');
        await row.waitFor();
        await page.waitForFunction(() => document.querySelectorAll("[data-item-row]").length === 1);
        assert.equal(await row.getAttribute("data-id"), "qa-" + i);
      }
      if (out) await page.screenshot({ path: resolve(out, width + "-search.png") });
      await activate(page.locator("[data-item-row]").first());
      const openEdit = async () => {
        if (width === 390) {
          const editBtn = page.locator(".pdr-fc-edit-btn");
          await editBtn.waitFor();
          await activate(editBtn);
        } else {
          const editBtn = page.locator("#browse-inspector .bu-seg").getByRole("button", { name: "Edit", exact: true });
          await editBtn.waitFor();
          await activate(editBtn);
        }
      };
      await openEdit();
      const field = page.locator(":is([contenteditable=true], textarea):visible").nth(1);
      const readField = () => field.evaluate((el) => ("value" in el ? el.value : el.innerText));
      const answer = "Resposta revisada çã 日本語";
      assert.equal(await readField(), "Resposta " + (count - 1));
      await activate(field);
      await page.keyboard.press("Control+a");
      await page.keyboard.insertText(answer);
      const save = page.getByRole("button", { name: "Save", exact: true });
      await activate(save);
      if (width === 390) await page.locator(".pdr-fc-card").getByText(answer, { exact: true }).first().waitFor();
      else await page.locator("[data-savebar][inert]").waitFor({ state: "attached" });
      if (width !== 390) assert.equal(await readField(), answer);
      const edited = page.url();
      assert.equal(new URL(edited).searchParams.get("item"), "qa-" + (count - 1));
      await page.reload();
      if (width === 390) {
        await page.locator(".pdr-fc-card").getByText(answer, { exact: true }).first().waitFor();
        await page.locator(".pdr-fc-card").getByText(items.at(-1).fields.front, { exact: true }).first().waitFor();
      } else {
        const preview = page.frameLocator("iframe:visible").first();
        await preview.getByText(items.at(-1).fields.front, { exact: true }).first().waitFor();
        await activate(page.getByRole("button", { name: /Front.*flip/i }));
        await preview.getByText(answer, { exact: true }).first().waitFor();
        await openEdit();
        await page.waitForFunction((value) => [...document.querySelectorAll("[contenteditable=true], textarea")].some((el) => ("value" in el ? el.value : el.innerText) === value), answer);
        assert.equal(await readField(), answer);
      }
      if (out) await page.screenshot({ path: resolve(out, width + "-opened.png") });
      await page.goto(server.origin + "/browse");
      await counter.waitFor();
      assert.equal(await counter.innerText(), count.toLocaleString("en-US") + " cards");
    } catch (err) {
      console.error((await page.locator("body").innerText()).slice(0, 300));
      if (out) await page.screenshot({ path: resolve(out, width + "-error.png") });
      throw err;
    }
  });
  assert.deepEqual(errors, []);
  console.log(engine, width, "large pack reloaded");
}
try {
  await transfer(1440, 900, false);
  if (engine !== "firefox") {
    await transfer(390, 844, true);
    await transfer(820, 1180, true);
  }
} finally {
  await server.close();
}
