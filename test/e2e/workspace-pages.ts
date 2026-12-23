// PLAYWRIGHT_FROM=<project with playwright-core> SHOTS=<output dir> node test/e2e/workspace-pages.ts
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { Etude } from "../../src/core/engine.ts";
import { createApp } from "../../src/server/app.ts";

const { chromium } = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"))("playwright-core");
await using cleanup = new AsyncDisposableStack();
const home = mkdtempSync(join(tmpdir(), "workspace-pages-"));
cleanup.defer(() => rmSync(home, { recursive: true, force: true }));
const e = await Etude.open(join(home, "collection.db"), { home });
cleanup.defer(() => e.close());
e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
const first = e.createItem({ id: "orbit", deck: "Sample", type: "basic", fields: { front: "Orbit", back: "Path around a star" } });
e.createItem({ id: "comet", deck: "Sample", type: "basic", fields: { front: "Comet", back: "Icy object" } });
e.rate(first.cardIds[0], 3); // Show the Stats dashboard instead of the first-review prompt.
e.updateDeck(e.createDeck("Past lessons"), { archived: true });

const server = serve({ fetch: createApp(e, { webDist: resolve("web/dist") }).fetch, hostname: "127.0.0.1", port: 0 });
if (!server.listening) await once(server, "listening");
cleanup.use(server);
const address = server.address();
assert.ok(address && typeof address === "object");
const base = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" });
cleanup.defer(() => browser.close());

for (const width of [1280, 820, 390]) {
  const touch = width <= 820;
  const page = await browser.newPage({ locale: "en-US", viewport: { width, height: 850 }, hasTouch: touch, isMobile: width === 390 });
  const errors: string[] = [];
  page.on("pageerror", (err: Error) => errors.push(err.message));
  await page.addInitScript(() => { if (window === window.top) localStorage.setItem("etude.winter.greetingSeen2026", "1"); });
  page.setDefaultTimeout(6000);
  await page.route("**/api/update**", (route: { fulfill(options: { status: number }): Promise<void> }) => route.fulfill({ status: 204 }));
  const checkWidth = async () => {
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(scrollWidth <= width, `${page.url()} scrolls to ${scrollWidth}px at ${width}px`);
  };
  const shot = async (name: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `workspace-pages-${name}-${width}.png`), animations: "disabled" });
  };
  try {
    let titleStyle: string[] | undefined;
    await page.route("**/api/market**", (route: { abort(): Promise<void> }) => route.abort());
    const routes = ["browse", "types", "calendar", "stats", "archive", "market", "?library=1", "settings"];
    if (width === 390) routes.push("more");
    for (const route of routes) {
      await page.goto(`${base}/${route}`);
      if (width === 390) {
        const ready = route === "calendar"
          ? page.locator('[data-phone-agenda], [role="tablist"], h1').first()
          : page.locator("h1:visible, [data-phone-more], [data-phone-settings]").first();
        await ready.waitFor();
        await checkWidth();
        assert.deepEqual(errors, []);
        continue;
      }
      if (route !== "calendar") {
        const heading = page.locator('h1[data-ui="title"]:visible').first();
        await heading.waitFor();
        const style = await heading.evaluate((el: HTMLElement) => {
          const s = getComputedStyle(el);
          return [s.fontFamily, s.fontSize, s.fontWeight, s.lineHeight, s.letterSpacing];
        });
        titleStyle ??= style;
        assert.deepEqual(style, titleStyle, `Page title on ${route} at ${width}px`);
        if (route !== "settings") { // Settings starts below a variable-height profile cover.
          const top = await heading.evaluate(async (el: HTMLElement) => {
            const animations = document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity);
            await Promise.allSettled(animations.map(a => a.finished));
            return el.getBoundingClientRect().top;
          });
          const phoneNav = ["archive", "?library=1"].includes(route);
          const subnav = page.locator("[data-flashcards-subnav]:visible").first();
          const subnavSpace = (await subnav.count())
            ? await subnav.evaluate((el: HTMLElement) => Math.round(el.getBoundingClientRect().height + parseFloat(getComputedStyle(el).marginBottom)))
            : 0;
          const expectedTop = width === 390
            ? (subnavSpace ? 8 + subnavSpace : phoneNav ? 64 : 20)
            : 36 + subnavSpace;
          assert.equal(Math.round(top), expectedTop, `Title inset on ${route} at ${width}px`);
        }
      }
      if (route === "browse" || route === "types") {
        const browse = route === "browse";
        const input = page.getByLabel(browse ? "Search cards" : "Search types", { exact: true });
        const match = page.locator(browse ? '[data-item-row][data-id="orbit"]' : '[data-type="cloze"]');
        const other = page.locator(browse ? '[data-item-row][data-id="comet"]' : '[data-type="basic"]');
        await match.waitFor();
        await other.waitFor();
        const field = input.locator("..");
        assert.deepEqual(await field.evaluate((el: HTMLElement) => [el.dataset.ui, el.offsetHeight, getComputedStyle(el).borderRadius]),
          ["search", browse || touch ? 44 : 34, touch ? "10px" : "8px"]);
        if (touch) await input.tap(); else await input.click();
        await page.keyboard.type(browse ? "Orbit" : "Cloze");
        await other.waitFor({ state: "hidden" });
        await match.waitFor();
        await checkWidth();
        const clear = page.getByRole("button", { name: "Clear search", exact: true });
        await clear.waitFor();
        await shot(route);
        if (touch) await clear.tap(); else await clear.click();
        assert.equal(await input.inputValue(), "");
        assert.ok(await input.evaluate((el: HTMLInputElement) => el === document.activeElement));
        await other.waitFor();
        if (!browse) {
          const group = page.getByRole("radiogroup", { name: "Group by" });
          const choices = group.getByRole("radio");
          await choices.first().focus();
          await page.keyboard.down("ArrowRight");
          try {
            await group.getByRole("radio", { name: "What you do", checked: true }).waitFor();
          } finally {
            await page.keyboard.up("ArrowRight");
          }
          await choices.last().click();
          await group.getByRole("radio", { name: "Folder", checked: true }).waitFor();
          await checkWidth();
          await shot("grouping");
          await choices.first().click();
        }
      } else if (route === "archive" || route === "calendar" || route === "stats") {
        const ready = route === "archive" ? page.locator('[data-archived="Past lessons"]')
          : page.getByRole("tablist", { name: route === "calendar" ? "Calendar view" : "Stats" });
        await ready.waitFor();
        const control = page.locator(route === "calendar" ? ".cal-new-btn" : route === "stats" ? '[data-ui="choice"]:visible' : ".archive-tools button[aria-pressed]").first();
        await control.waitFor();
        assert.deepEqual(await control.evaluate((el: HTMLElement) => [el.offsetHeight, getComputedStyle(el).borderRadius]),
          [touch ? 44 : 32, touch ? "10px" : "8px"]);
        await shot(route);
        if (route === "stats") {
          await control.focus();
          await page.keyboard.press("Enter");
          await page.locator('[data-ui="choices"] [role="option"]').first().waitFor();
          await page.keyboard.press("Escape");
          await page.locator('[data-ui="choices"]').waitFor({ state: "hidden" });
          assert.ok(await control.evaluate((el: HTMLElement) => el === document.activeElement));
        }
      }
      await checkWidth();
      assert.deepEqual(errors, []);
    }
    if (width > 390) {
      await page.goto(`${base}/start`);
      await page.locator('[data-section="agenda"] .dh-vpick').click();
      await page.getByRole("menuitemcheckbox", { name: "Month" }).click();
      const selected = page.locator('.home-calendar [data-selected="true"]');
      await selected.waitFor();
      const [side, height, hitWidth] = await selected.evaluate((el: HTMLElement) => {
        const mark = getComputedStyle(el, "::before");
        return [parseFloat(mark.width), parseFloat(mark.height), el.offsetWidth];
      });
      assert.ok(side > 0 && side === height && side <= hitWidth, "Square Home date inside its full hit area");
      const month = await page.locator(".home-calendar .cal-mini").boundingBox();
      assert.ok(month && (touch ? month.height >= month.width : Math.abs(month.width - month.height) <= 1), "Square Home month on pointer-fine, or touch-target height on coarse");
      const agenda = await page.locator(".home-day-panel").boundingBox();
      assert.ok(agenda && agenda.x === month.x && agenda.width === month.width, "Agenda and month share both edges");
      assert.deepEqual(errors, []);
    }
    console.log(`${width}px: page title style and position, search/clear, Calendar, Stats, Archive and horizontal overflow passed`);
  } catch (err) {
    await shot("failure");
    console.error(page.url(), (await page.locator("body").innerText()).slice(-420), errors);
    throw err;
  } finally {
    await page.close();
  }
}
