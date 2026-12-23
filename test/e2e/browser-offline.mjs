// Run with VITE_APP_BASE=/app npm run build:browser, then this file with the same ETUDE_BROWSER_OUT.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { routes } from "./browser-destinations.mjs";
import { checkPlugin } from "./browser-plugin.mjs";
import { populate } from "../fuzz/collection.mjs";
import { browserPreview } from "./browser-preview.mjs";

const { chromium } = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"))("playwright-core");
const build = process.env.ETUDE_BROWSER_OUT ?? "dist-browser";
assert.ok(existsSync(join(build, "sw.js")), "Build with VITE_APP_BASE=/app");
const out = process.env.SHOTS;
if (out) mkdirSync(out, { recursive: true });
const server = await browserPreview(build, "/app/");
const base = server.origin + "/app/";
let browser;
let stopped = false;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" });
  const context = await browser.newContext({ locale: "en-US", reducedMotion: "reduce" });
  await context.route(/^https?:/, (r) => new URL(r.request().url()).origin === server.origin ? r.continue() : r.abort());
  const page = await context.newPage();
  const errors = [];
  page.setDefaultTimeout(12000);
  page.on("requestfailed", (req) => {
    if (req.url().startsWith(base) && req.failure()?.errorText !== "net::ERR_ABORTED") errors.push(new URL(req.url()).pathname);
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (res) => {
    if (res.url().startsWith(base) && res.status() >= 400) errors.push(res.status() + " " + res.url());
  });
  try {
    await page.goto(base + "types/basic");
    await page.getByText("Basic", { exact: true }).first().waitFor();
    await page.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated");
    console.log("Installed", base);
    // Chromium can still run fetches from the service worker with the page offline.
    // Shut down the host too, so uncached resources cannot pass this check.
    await server.close();
    stopped = true;
    await context.unrouteAll();
    await context.setOffline(true);
    for (const [route, expected] of Object.entries({ "types/basic": "Basic", ...routes })) {
      const response = await page.goto(base + route);
      assert.ok(response?.fromServiceWorker(), route + " served by worker");
      await page.getByText(expected, { exact: true }).first().waitFor();
      assert.ok(new URL(page.url()).pathname.startsWith("/app/"));
      if (out) await page.screenshot({ path: join(out, route.replace(/[/?=]/g, "-") + ".png") });
      console.log("Offline", route, expected);
    }
    const courseId = await page.evaluate(async () => {
      const res = await window.__etudeCore.fetch("/api/courses/import", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html: "<!doctype html><html><head><title>Offline course</title></head><body>First lesson</body></html>", filename: "offline.html" }),
      });
      if (!res.ok) throw new Error(await res.text());
      return (await res.json()).course.id;
    });
    await checkPlugin(page, base, false, out, true);
    const course = await page.goto(base + "course?id=" + encodeURIComponent(courseId));
    assert.ok(course?.fromServiceWorker());
    await page.frameLocator("[data-course-page] iframe").getByText("First lesson").waitFor();
    console.log("Offline course opened");
    const paths = await populate(page, base.slice(0, -1));
    const populated = {
      library: "QA & Notes", deck: "Overview", home: "Study queue", note: "Café 日本語 Etude",
      board: "Add column", database: "Link to existing database", browse: "数学", type: "Try it",
      study: "Show answer", watch: "Show an answer", embed: "Show answer",
    };
    for (const [name, expected] of Object.entries(populated)) {
      const response = await page.goto(base + paths[name]);
      assert.ok(response?.fromServiceWorker(), name + " served by worker");
      await page.getByText(expected, { exact: true }).first().waitFor();
      if (name === "library") {
        await page.getByRole("button", { name: "Covers", exact: true }).click();
        const covers = page.locator("section.dk-covers").locator('img[src*=".webp"]:visible');
        await covers.first().waitFor();
        const decoded = await covers.evaluateAll(async (images) => {
          await Promise.allSettled(images.map((image) => image.decode()));
          return images.filter((image) => image.naturalWidth > 0).length;
        });
        assert.ok(decoded >= 2, "Expected top-level deck covers");
      }
      if (name === "embed" || name === "study" || name === "watch") {
        const question = page.frameLocator("iframe:visible").first().getByText(/\d \+ 3 = \?/).first();
        await question.waitFor();
        if (name === "embed") {
          assert.notEqual(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), "rgba(0, 0, 0, 0)");
        }
      }
      if (out) await page.screenshot({ path: join(out, "populated-" + name + ".png") });
      console.log("Offline populated", name, expected);
    }
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(page.url(), errors, (await page.locator("body").innerText()).slice(-260));
    throw error;
  }
} finally {
  await browser?.close();
  if (!stopped) await server.close();
}
