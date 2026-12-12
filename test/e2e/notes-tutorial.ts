// npm run build && node test/e2e/notes-tutorial.ts
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { Etude } from "../../src/core/engine.ts";
import { createApp } from "../../src/server/app.ts";

const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
const home = mkdtempSync(join(tmpdir(), "notes-tutorial-"));
const db = join(home, "etude.db");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/sbin/chromium" });
let requests = 0;
try {
  for (const restart of [false, true]) {
    const e = await Etude.open(db, { home });
    if (!restart) e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
    const app = createApp(e, { webDist: resolve(process.env.WEB ?? "web/dist") });
    const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
    const ctx = await browser.newContext({ locale: "en-US" });
    try {
      await ctx.route("**/api/update**", (route: any) => route.abort());
      ctx.on("request", (req: any) => { if (req.url().endsWith("/api/notes/tutorial")) requests++; });
      ctx.setDefaultTimeout(6000);
      const address = server.address();
      assert.ok(address && typeof address === "object");
      const url = `http://127.0.0.1:${address.port}/notes`;
      const pages = await Promise.all([ctx.newPage(), ctx.newPage()]);
      await Promise.all(pages.map(async (page) => {
        await page.goto(url);
        await page.locator(".ns-acts").waitFor();
        await page.reload();
        await page.locator(".ns-acts").waitFor();
      }));
      const [page, other] = pages;
      const ask = async () => {
        await page.locator('.ns-acts [aria-label="More"]').click();
        await page.getByRole("menuitem", { name: "Notebook tutorial" }).click();
        await page.getByText("Add example pages and 6 practice cards to Decks?").waitFor();
      };
      await ask();
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      assert.equal(requests, 0);
      assert.equal(e.notes.list().length, 0);
      for (const table of ["decks", "items", "cards", "reviews"]) assert.equal(e.db.all(`SELECT * FROM ${table}`).length, 0, table);
      if (!restart) continue;
      await other.locator(".ns-acts").getByText("New page", { exact: true }).click();
      await other.locator(".ProseMirror").first().waitFor();
      assert.equal(e.notes.list().length, 1);
      assert.equal(requests, 0);
      await ask();
      await page.getByRole("button", { name: "Add examples" }).click();
      await page.waitForURL(/notes\?id=[0-9a-f-]{36}/);
      assert.equal(requests, 1);
      assert.equal(e.notes.get(new URL(page.url()).searchParams.get("id")!).title, "Start here");
      assert.equal(e.notes.list().length, 17);
      assert.equal(e.db.all("SELECT * FROM items").length, 6);
    } finally {
      await ctx.close();
      server.close();
      await once(server, "close");
      e.close();
    }
  }
  console.log("Notebook: two windows, reload, restart, cancel, first page and confirmed examples passed");
} finally {
  await browser.close();
  rmSync(home, { recursive: true, force: true });
}
