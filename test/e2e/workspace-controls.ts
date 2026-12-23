// PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/workspace-controls.ts
import { once } from "node:events";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { Etude } from "../../src/core/engine.ts";
import { createApp } from "../../src/server/app.ts";

const { chromium } = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"))("playwright-core");
await using cleanup = new AsyncDisposableStack();
const home = mkdtempSync(join(tmpdir(), "workspace-controls-"));
cleanup.defer(() => rmSync(home, { recursive: true, force: true }));
const e = await Etude.open(join(home, "collection.db"), { home });
cleanup.defer(() => e.close());
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" });
cleanup.defer(() => browser.close());
const server = serve({ fetch: createApp(e, { webDist: resolve(process.env.WEB ?? "web/dist") }).fetch, hostname: "127.0.0.1", port: 0 });
{
  if (!server.listening) await once(server, "listening");
  cleanup.use(server);
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
  e.createItem({ id: "one", deck: "Sample", type: "basic", fields: { front: "Question", back: "Answer" } });
  for (const width of [1280, 820, 390]) {
    const touch = width <= 820;
    const page = await browser.newPage({ locale: "en-US", viewport: { width, height: 850 }, hasTouch: touch, isMobile: width === 390 });
    const errors: string[] = [];
    page.on("pageerror", (err: Error) => errors.push(err.message));
    page.setDefaultTimeout(6000);
    await page.route("**/api/update**", (route: { fulfill(opts: { status: number }): Promise<void> }) => route.fulfill({ status: 204 }));
    const shot = async (name: string) => {
      if (process.env.SHOTS) {
        await page.evaluate(async () => {
          const animations = document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity);
          await Promise.allSettled(animations.map(a => a.finished));
        });
        await page.screenshot({ path: join(process.env.SHOTS, `workspace-${name}-${width}.png`) });
      }
    };
    try {
      if (width === 390) {
        await page.goto(base + "/settings");
        await page.getByText("Appearance", { exact: true }).first().waitFor();
        await page.goto(base + "/deck?name=Sample&tab=cards");
        await page.locator("h1").first().waitFor();
        await page.goto(base + "/plugin/sample/overview");
        const fallback = page.locator('[data-plugin-screen] [data-ui="panel"]');
        await fallback.getByText("Plugin not installed", { exact: true }).waitFor();
        assert.equal(await fallback.locator('[data-ui="action"]').count(), 2);
        await shot("plugin");
        assert.deepEqual(errors, []);
        console.log(`${width}px: phone Settings, Deck and plugin fallback passed`);
        continue;
      }
      for (const route of ["/settings", "/deck?name=Sample&tab=cards", "/home?deck=Sample"]) {
        await page.goto(base + route);
        const box = page.locator('[data-ui="search"]:visible').first();
        await box.waitFor();
        const input = box.locator("input");
        const roomy = (await box.getAttribute("data-size")) === "roomy";
        const dimensions = await box.evaluate((el: HTMLElement) => {
          const inner = getComputedStyle(el.querySelector("input")!);
          return [el.offsetHeight, getComputedStyle(el).borderRadius, inner.borderLeftWidth, inner.paddingLeft, inner.boxShadow];
        });
        assert.deepEqual(dimensions, [
          touch || roomy ? 44 : 36,
          "9999px",
          "0px",
          "0px",
          "none",
        ]);
        await input.fill(route === "/settings" ? "keyboard" : "Question");
        if (route === "/settings") await page.locator("[data-settings-results] button").first().waitFor();
        await shot(route.slice(1).split("?")[0]);
        await box.locator("button").click();
        assert.equal(await input.inputValue(), "");
        assert.ok(await input.evaluate((el: HTMLInputElement) => document.activeElement === el));
      }
      await page.goto(base + "/deck?name=Sample&tab=overview");
      await page.locator('[data-ui="action"]').filter({ hasText: "Edit" }).first().click();
      const panel = page.locator('[data-ui="panel"]').first();
      await panel.locator("textarea").fill("Sample description");
      await panel.getByRole("tab", { name: "Preview" }).click();
      await panel.getByText("Sample description", { exact: true }).waitFor();
      assert.equal(await panel.evaluate((el: HTMLElement) => getComputedStyle(el).borderRadius), "16px");
      await panel.scrollIntoViewIfNeeded();
      await shot("editor");
      await panel.getByRole("button", { name: "Cancel" }).click();
      await page.goto(base + "/deck?name=Sample&tab=manage");
      await page.getByRole("button", { name: /^Move to/i }).first().click();
      const dialog = page.getByRole("dialog");
      await dialog.locator('[data-ui="field"]').fill("Practice");
      assert.ok(await dialog.locator('[data-ui="action"]').isEnabled());
      await shot("move");
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      await page.goto(base + "/plugin/sample/overview");
      const fallback = page.locator('[data-plugin-screen] [data-ui="panel"]');
      await fallback.getByText("Plugin not installed", { exact: true }).waitFor();
      assert.equal(await fallback.locator('[data-ui="action"]').count(), 2);
      await shot("plugin");
      assert.deepEqual(errors, []);
      console.log(`${width}px: Settings, deck filters, editor tabs, Move Deck and plugin fallback passed`);
    } catch (err) {
      await shot("failure");
      console.error(page.url(), (await page.locator("body").innerText()).slice(-420), errors);
      throw err;
    } finally { await page.close(); }
  }
}
