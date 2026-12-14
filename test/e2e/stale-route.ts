// PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/stale-route.ts after npm run build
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
const home = mkdtempSync(join(tmpdir(), "route-test-"));
const engine = await Etude.open(join(home, "collection.db"), { home });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/sbin/chromium" });
const server = serve({ fetch: createApp(engine, { webDist: resolve("web/dist") }).fetch, hostname: "127.0.0.1", port: 0 });
try {
  if (!server.listening) await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  engine.updateSettings({ onboarding: { ...engine.settings().onboarding, done: true } });
  for (const changed of [false, true]) {
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    let loads = 0;
    await page.route("**/api/update**", (route: any) => route.fulfill({ json: {} }));
    await page.route("**/stats", (route: any) => {
      if (route.request().isNavigationRequest()) loads++;
      return route.continue();
    });
    // The missing chunk stays unavailable through hover preloading and retries until a full reload.
    await page.route(/\/assets\/stats-[^/]+\.js$/, (route: any) => loads ? route.continue() : route.fulfill({ status: 404 }));
    if (changed) await page.route("**/api/app-build", (route: any) => route.fulfill({ json: { entry: "/assets/index-new.js" } }), { times: 1 });
    await page.goto(`${base}/?library=1`);
    await page.locator('[data-flashcards-subpages] [data-flashcards-subpage="/stats"]').click();
    if (changed) {
      await page.getByText(/The update finished/).waitFor();
      await page.waitForFunction(() => (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).type === "reload");
      await page.getByText("Your progress starts with one review.", { exact: true }).waitFor();
      assert.equal(loads, 1);
    } else {
      await page.getByText("This screen ran into a problem").waitFor();
      assert.equal(loads, 0);
    }
    assert.equal(page.url(), `${base}/stats`);
    await page.close();
  }
  console.log("ok: stale route recovers only on a confirmed build change");
} finally {
  await browser.close();
  server.close();
  engine.close();
  rmSync(home, { recursive: true, force: true });
}
