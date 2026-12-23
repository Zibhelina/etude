// PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/deck-entry.ts
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { Etude } from "../../src/core/engine.ts";
import { createApp } from "../../src/server/app.ts";

const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" });
try {
  for (const width of [1440, 390]) {
    const home = mkdtempSync(join(tmpdir(), "deck-entry-"));
    const e = await Etude.open(join(home, "collection.db"), { home });
    const server = serve({ fetch: createApp(e, { webDist: resolve(process.env.WEB ?? "web/dist") }).fetch, hostname: "127.0.0.1", port: 0 });
    const page = await browser.newPage({ locale: "en-US", isMobile: width === 390, hasTouch: width === 390, viewport: { width, height: 844 } });
    try {
      if (!server.listening) await new Promise<void>((resolve) => server.once("listening", resolve));
      const address = server.address();
      assert.ok(address && typeof address === "object");
      const base = `http://127.0.0.1:${address.port}`;
      page.setDefaultTimeout(10000);
      await page.route("**/api/update**", (route: any) => route.abort());
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const dialog = page.getByRole("dialog");
      const tab = (name: string) => page.getByRole("tab", { name, exact: true });
      const close = async () => {
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
      };
      const deck = "Verbs & phrases";
      const route = `${base}/deck?name=${encodeURIComponent(deck)}`;
      e.ensureDeck("Retired");
      e.setDeckArchived("Retired", true);
      await page.goto(`${base}/?library=1`);
      if (width === 390) {
        const phoneEmpty = page.locator("[data-phone-decks-empty]");
        await phoneEmpty.waitFor();
        await button("Make a flashcard").click();
        await dialog.locator('[data-field="front"]').waitFor();
        await close();
        assert.equal(e.deckTree().length, 0);
        await button("New blank deck").click();
        const name = dialog.getByRole("textbox", { name: "Deck name" });
        await name.fill("retired");
        await name.press("Enter");
        await dialog.getByRole("alert").waitFor();
        assert.equal(e.deck("Retired").archived, true);
        e.ensureDeck("Other");
        await name.fill("other");
        await name.press("Enter");
        await dialog.getByText(/already exists/).waitFor();
        await name.fill(deck);
        await name.press("Enter");
        await page.locator(".pdr-state").waitFor();
        await button("Add your first card").waitFor();
        assert.equal(new URL(page.url()).searchParams.get("name"), deck);
        assert.equal(e.deckTree().find((d) => d.name === deck)?.cards, 0);
        await page.locator(".pdr-state").getByText("Start with a word or question.", { exact: true }).waitFor();
        await button("Add your first card").click();
        await dialog.locator('[data-field="front"] textarea').fill("to read");
        await dialog.locator('[data-field="back"] textarea').fill("lire");
        await button("Save").click();
        await page.getByText(`1 card added to ${deck}`, { exact: true }).waitFor();
        assert.equal(e.deckTree().find((d) => d.name === deck)?.cards, 1);
        console.log(`${width}px: phone empty Decks, name conflicts, empty Deck Detail and first card passed`);
        continue;
      }
      const entry = page.locator(".deck-entry");
      await entry.waitFor();
      assert.deepEqual(await entry.getByRole("button").allTextContents(), ["Make a flashcard", "New deck", "Import"]);
      await button("Make a flashcard").click();
      await dialog.locator('[data-field="front"]').waitFor();
      await close();
      assert.equal(e.deckTree().length, 0);
      await button("New deck").click();
      const name = dialog.getByRole("textbox", { name: "Deck name" });
      assert.equal(await dialog.getByRole("textbox").count(), 1);
      assert.doesNotMatch(await dialog.innerText(), /::/);
      await name.fill("retired");
      await name.press("Enter");
      await dialog.getByRole("alert").waitFor();
      assert.equal(e.deck("Retired").archived, true);
      // Another window created this deck since our list loaded. Never merge into it.
      e.ensureDeck("Other");
      await name.fill("other");
      await name.press("Enter");
      await dialog.getByText(/already exists/).waitFor();
      await name.fill(deck);
      await name.press("Enter");
      await entry.waitFor();
      await button("Add your first card").waitFor();
      assert.equal(new URL(page.url()).searchParams.get("name"), deck);
      assert.equal(e.deckTree().find((d) => d.name === deck)?.cards, 0);
      await button("Add skin").waitFor();
      await button("Rename deck").waitFor();
      for (const title of ["Overview", "Cards"]) {
        await tab(title).click();
        await entry.getByText("Start with a word or question.", { exact: true }).waitFor();
        assert.equal(await page.locator('.deck-practice, input[placeholder="Search this deck"]').count(), 0);
        assert.doesNotMatch(await page.locator("body").innerText(), /No description/);
        await entry.getByText("Add your first card").click();
        await dialog.locator('[data-field="front"]').waitFor();
        await dialog.getByText(deck, { exact: true }).waitFor();
        await close();
        await entry.getByText("Paste a list").click();
        await dialog.getByLabel("Front 1", { exact: true }).waitFor();
        if (title === "Overview") await close();
      }
      await dialog.getByLabel("Front 1", { exact: true }).fill("to read");
      await dialog.getByLabel("Back 1", { exact: true }).fill("lire");
      await button("Add 1 card").click();
      const receipt = page.getByText(`1 card added to ${deck}`, { exact: true });
      await receipt.waitFor();
      await page.getByPlaceholder("Search this deck").waitFor();
      assert.equal(e.deckTree().find((d) => d.name === deck)?.cards, 1);
      for (const title of ["Overview", "Options", "Manage"]) {
        await tab(title).click();
        await receipt.waitFor();
      }
      await page.goto(`${route}&add=1&tab=cards`);
      await dialog.locator('[data-field="front"]').waitFor();
      await close();
      assert.equal(new URL(page.url()).searchParams.has("add"), false);
      await page.reload();
      await page.getByPlaceholder("Search this deck").waitFor();
      assert.equal(await dialog.count(), 0);
      await page.goto(`${base}/browse?q=${encodeURIComponent(`deck:"${deck}"`)}`);
      await page.locator(".browse-tr").first().waitFor();
      await button("New card").click();
      await dialog.getByText(deck, { exact: true }).waitFor();
      const fillCard = async () => {
        for (const [side, word] of [["front", "to write"], ["back", "écrire"]]) {
          await dialog.locator(`[data-field="${side}"] [contenteditable="true"]`).first().click();
          await page.keyboard.insertText(word);
        }
        await button("Add & finish").click();
      };
      await fillCard();
      await receipt.waitFor();
      await page.locator(".browse-tr").nth(1).waitFor();
      assert.equal(await page.locator("#browse-inspector").count(), 0);
      assert.equal(e.deckTree().find((d) => d.name === deck)?.cards, 2);
      e.setDeckArchived(deck, true);
      e.setDeckArchived("Other", true);
      await page.goto(`${base}/?library=1`);
      await button("Make a flashcard").click();
      await fillCard();
      await entry.waitFor({ state: "hidden" });
      await page.getByText("1 card added to My cards", { exact: true }).waitFor();
      assert.equal(e.deckTree().find((d) => d.name === "My cards")?.cards, 1);
      console.log(`${width}px: empty Decks, name conflicts, both tabs, paste, receipts, Study handoff and scoped Browse passed`);
    } finally {
      await page.close();
      server.close();
      e.close();
      rmSync(home, { recursive: true, force: true });
    }
  }
} finally {
  await browser.close();
}
