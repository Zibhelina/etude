// Against a built web app: PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/manual-review.ts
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
const home = mkdtempSync(join(tmpdir(), "manual-review-"));
const e = await Etude.open(join(home, "collection.db"), { home });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/sbin/chromium" });
const server = serve({ fetch: createApp(e, { webDist: resolve(process.env.WEB ?? "web/dist") }).fetch, hostname: "127.0.0.1", port: 0 });
try {
  e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true }, ai: { ...e.settings().ai, autoFeedback: "always" } });
  if (!server.listening) await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  for (const [type, width] of [["free", 1280], ["draw", 390]] as const) {
    const { cardIds } = e.createItem({ id: type, deck: type, type, fields: { prompt: "Recall the shape", reference: "A triangle", ...(type === "free" ? { input: "plain" } : {}) } });
    const page = await browser.newPage({ locale: "en-US", isMobile: width === 390, hasTouch: width === 390, viewport: { width, height: 844 } });
    page.setDefaultTimeout(8000);
    await page.route("**/api/update**", (route: any) => route.abort());
    const forbidden: string[] = [];
    page.on("request", (req: any) => {
      const path = new URL(req.url()).pathname;
      if (/^\/api\/(agent\/(models|controls|send)|study\/feedback|ai\/test)/.test(path)) forbidden.push(path);
    });
    await page.goto(`${base}/study?deck=${type}`);
    const frame = page.frameLocator("iframe:visible").first();
    if (type === "free") await frame.locator("textarea#answer").fill("Three straight sides");
    else {
      const canvas = frame.locator("canvas").first();
      // The entrance animates an ancestor of the iframe. Chromium can send the
      // initial pointerdown to that moving frame instead of the canvas inside it.
      await canvas.waitFor();
      await page.locator("iframe:visible").first().evaluate(async (frame: Element) => {
        const entering = [];
        for (let el: Element | null = frame; el; el = el.parentElement) {
          for (const animation of el.getAnimations()) {
            if (animation.effect?.getComputedTiming().endTime !== Infinity) entering.push(animation.finished);
          }
        }
        await Promise.allSettled(entering);
      });
      await canvas.hover({ position: { x: 20, y: 40 } });
      const box = await canvas.boundingBox();
      assert.ok(box);
      await page.mouse.down();
      await page.mouse.move(box.x + 90, box.y + 70, { steps: 8 });
      await page.mouse.up();
    }
    await page.locator("#study-main").click();
    await page.getByText("Compare with answer", { exact: true }).waitFor();
    await frame.getByText("A triangle", { exact: true }).first().waitFor();
    await page.getByText("How close were you?", { exact: true }).waitFor();
    assert.equal(await page.locator(".st-rb:visible").count(), 4);
    assert.equal(await page.locator("[data-agent-launcher]:visible").count(), 0);
    assert.doesNotMatch(await page.locator("body").innerText(), /Explain this|OPENROUTER_API_KEY/i);
    assert.deepEqual(forbidden, []);
    await Promise.all([page.waitForResponse((r: any) => r.url().endsWith("/api/study/rate") && r.ok()), page.locator(".st-rb.r3").click()]);
    assert.ok(e.db.get("SELECT 1 FROM reviews WHERE card_id = ? AND rating = 3 AND practice = 0", cardIds[0]));
    await page.close();
    console.log(`${type} (${width}px): reference, self-review and persisted rating passed`);
  }
} finally {
  await browser.close();
  server.close();
  e.close();
  rmSync(home, { recursive: true, force: true });
}
