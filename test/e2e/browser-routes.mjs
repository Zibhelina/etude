// After npm run build:browser, run with PLAYWRIGHT_FROM pointing to a project with playwright-core.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { routes } from "./browser-destinations.mjs";
import { browserPreview } from "./browser-preview.mjs";

const require = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"));
const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "firefox", "webkit"].includes(engine));
const launcher = require("playwright-core")[engine];
const out = process.env.SHOTS;
if (out) mkdirSync(out, { recursive: true });
const profiles = [[1440, 900, false]];
// Firefox has no mobile viewport emulation in Playwright.
if (engine !== "firefox") profiles.push([390, 844, true], [820, 1180, true]);
const server = await browserPreview();
let browser;
try {
  const origin = server.origin;
  browser = await launcher.launch(engine === "chromium" ? { executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" } : {});
  if (engine === "webkit") {
    const page = await browser.newPage();
    try {
      await page.goto(origin + "/start");
      await page.locator("[data-etude-storage-cover], .cc-inline [data-field=front]").first().waitFor({ timeout: 12000 });
      if (await page.locator("[data-etude-storage-cover]").count()) {
        assert.equal(await page.evaluate(() => !!window.__etudeCore), false);
        await page.getByRole("button", { name: "Try again" }).waitFor();
        if (out) await page.screenshot({ path: join(out, "private-storage.png") });
      }
    } finally {
      await page.close();
    }
  }
  const failures = [];
  for (const [width, height, touch] of profiles) {
    const options = { viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: "reduce", locale: "en-US" };
    // WebKit's private contexts may lack OPFS. An empty path creates a fresh temporary profile.
    const context = engine === "webkit" ? await launcher.launchPersistentContext("", options) : await browser.newContext(options);
    try {
      await context.route(/^https?:/, (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      const page = context.pages()[0] ?? await context.newPage();
      page.setDefaultTimeout(12000);
      const records = [];
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("response", (res) => {
        if (res.status() >= 400 && res.url().startsWith(origin + "/")) errors.push(res.status() + " " + res.url());
      });
      for (const [route, expected] of Object.entries(routes)) {
        const name = route.startsWith("?") ? "library" : route;
        try {
          await page.goto(origin + "/" + route);
          await page.getByText(expected, { exact: true }).first().waitFor();
          await page.evaluate(() => document.fonts.ready);
          const state = await page.evaluate(() => {
            const root = document.querySelector("#root");
            const controls = [...root.querySelectorAll("button,a[href],input,select,textarea,[role=button],[role=tab],[contenteditable=true]")]
              .filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !el.closest("[inert],[aria-hidden=true]") && el.getClientRects().length)
              .map((el) => el.getAttribute("aria-label") || el.title || el.innerText?.trim().slice(0, 70) || el.placeholder || el.tagName);
            return { path: location.pathname + location.search, device: document.documentElement.dataset.device, text: root.innerText.trim(), controls };
          });
          records.push({ route, ...state });
          console.log(width, name, state.path, state.controls.length, state.text.replaceAll("\n", " ").slice(-85));
          assert.equal(state.device, width === 390 ? "phone" : "desktop");
          if (route === "ask" && width !== 390) assert.equal(state.path, "/agents");
          assert.doesNotMatch(state.text, /This screen ran into a problem|Something went wrong/);
        } catch (error) {
          errors.push(error.message);
        }
        if (out) await page.screenshot({ path: join(out, width + "-" + name + ".png") });
        if (width === 390 && ["agents", "etudex", "ask"].includes(route) && !errors.length) {
          const panel = page.locator("[data-agent-panel]");
          const background = page.locator("[data-shell-root] > main");
          assert.ok(await background.evaluate((el) => el.inert));
          await page.keyboard.press("Tab");
          assert.equal(await background.evaluate((el) => el.contains(document.activeElement)), false);
          await panel.getByRole("button", { name: "Close", exact: true }).tap();
          await panel.waitFor({ state: "hidden" });
          assert.equal(await background.evaluate((el) => el.inert), false);
        }
        if (errors.length) failures.push({ width, route, errors: errors.splice(0) });
      }
      // Traverse More through real pointer/touch events, including history restoration.
      const activate = (locator) => touch ? locator.tap() : locator.click();
      await page.goto(origin + "/more");
      for (const name of ["agenda", "market", "settings"]) {
        const action = name === "settings" ? name : "/" + name;
        const row = page.locator(`[data-more-page] [data-more-action="${action}"]`);
        await activate(row);
        await page.waitForURL(origin + "/" + name);
        await page.getByText(routes[name], { exact: true }).first().waitFor();
        await page.goBack();
        await row.waitFor();
        if (width === 390) await page.waitForFunction((key) => document.activeElement?.dataset.moreAction === key, action);
        console.log(width, "More →", name, "→ Back");
      }
      if (errors.length) failures.push({ width, route: "More navigation", errors: errors.splice(0) });
      // Traverse Flashcards subpages from Decks through real pointer/touch events.
      await page.goto(origin + "/?library=1");
      for (const name of ["browse", "stats", "types"]) {
        const link = page.locator(`[data-flashcards-subpages] [data-flashcards-subpage="/${name}"]`);
        await activate(link);
        await page.waitForURL(origin + "/" + name);
        await page.getByText(routes[name], { exact: true }).first().waitFor();
        await page.goBack();
        await link.waitFor();
        console.log(width, "Decks →", name, "→ Back");
      }
      if (errors.length) failures.push({ width, route: "Decks subpages navigation", errors: errors.splice(0) });
      if (!touch) {
        // A single missing editor chunk must not leave a saved canvas stuck loading.
        await page.goto(origin + "/notes");
        const boardChunk = "**/assets/canvas-excalidraw-*.js";
        await page.route(boardChunk, (r) => r.abort());
        await page.getByRole("article").getByRole("button", { name: "More", exact: true }).click();
        await page.getByRole("menuitem", { name: "Canvas", exact: true }).click();
        const reload = page.getByRole("alert").getByRole("button", { name: "Reload", exact: true });
        await reload.waitFor();
        if (out) await page.screenshot({ path: join(out, "canvas-error.png") });
        const address = page.url();
        assert.ok(new URL(address).searchParams.get("id"));
        await page.unroute(boardChunk);
        await reload.click();
        await page.locator(".excalidraw canvas.interactive").first().waitFor();
        assert.equal(page.url(), address);
        if (out) await page.screenshot({ path: join(out, "canvas-recovered.png") });
        if (errors.length) failures.push({ width, route: "Canvas recovery", errors });
        console.log(width, "Notebook → Canvas → interrupted load → Reload");
      }
      if (out) writeFileSync(join(out, width + ".json"), JSON.stringify(records, null, 2));
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(failures, []);
} finally {
  await browser?.close();
  await server.close();
}
