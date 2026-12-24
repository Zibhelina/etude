// PLAYWRIGHT_FROM=<project with playwright-core> SHOTS=<output dir> node test/e2e/phone-home.ts
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { Etude } from "../../src/core/engine.ts";
import { buildHomeSummary } from "../../src/core/home.ts";
import { createApp } from "../../src/server/app.ts";
import { attachRealtimeWs } from "../../src/server/realtime.ts";

const { chromium } = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"))("playwright-core");
await using cleanup = new AsyncDisposableStack();
const home = mkdtempSync(join(tmpdir(), "phone-home-"));
cleanup.defer(() => rmSync(home, { recursive: true, force: true }));
const e = await Etude.open(join(home, "collection.db"), { home });
cleanup.defer(() => e.close());
e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
for (const deck of ["Earth", "Moon", "Sun", "Mars"]) {
  e.createItem({ id: deck, deck, type: "basic", fields: { front: deck, back: "Space" } });
}

const server = serve({ fetch: createApp(e, { webDist: resolve("web/dist") }).fetch, hostname: "127.0.0.1", port: 0 });
if (!server.listening) await once(server, "listening");
cleanup.use(server);
cleanup.defer(attachRealtimeWs(server, e, { localOnly: true }));
const address = server.address();
assert.ok(address && typeof address === "object");
const base = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" });
cleanup.defer(() => browser.close());

type Route = { continue(): Promise<void>; fulfill(response: { status: number; json?: unknown }): Promise<void> };
const radius = (el: HTMLElement) => getComputedStyle(el).borderRadius;
const errors: string[] = [];
for (const [width, theme] of [[390, "midnight"], [320, "snow"], [430, "paper"]] as const) {
  e.updateSettings({ theme });
  const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
  await page.addInitScript(() => {
    if (window === window.top) localStorage.setItem("etude.winter.greetingSeen2026", "1");
  });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (err: Error) => errors.push(err.message));
  const shot = async (state: string) => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `home-${theme}-${state}.png`), animations: "disabled" });
  };
  const summary = Promise.withResolvers<void>();
  const agenda = Promise.withResolvers<void>();
  const models = Promise.withResolvers<void>();
  await page.route("**/api/home", async (route: Route) => {
    await summary.promise;
    await route.fulfill({ status: 503 });
  });
  await page.route("**/api/calendar/events?*", async (route: Route) => {
    await agenda.promise;
    await route.continue();
  });
  await page.route("**/api/agent/models", async (route: Route) => {
    await models.promise;
    await route.fulfill({ status: 503 });
  });
  await page.goto(`${base}/start?device=phone`);
  const cover = page.locator(".home-s1-placeholder");
  await cover.waitFor();
  const placeholder = await cover.boundingBox();
  assert.equal(placeholder.width, Math.min(336, width - 54));
  await shot("loading");
  summary.resolve();
  await page.locator(".home-p-recovery").waitFor();
  await shot("recovery");
  const menu = page.locator("[data-phone-menu-button]:visible").first();
  await page.keyboard.press("Tab");
  await menu.focus();
  assert.equal(await menu.evaluate((el: HTMLElement) => getComputedStyle(el).outlineWidth), "2px");
  await menu.tap();
  await page.locator(".m-drawer.is-open").waitFor();
  await page.locator(".m-drawer-sync-text").getByText("Sign in to sync").waitFor();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("etude:sync-status", {
    detail: { media: { active: false, error: "offline" } },
  })));
  await page.locator(".m-drawer-sync-dot.is-error").waitFor();
  assert.equal(await page.locator(".m-drawer-sync-text small").innerText(), "Sync error");
  const search = page.locator("[data-phone-drawer-search]");
  assert.equal(await search.evaluate(radius), "9999px");
  await search.tap();
  const field = page.locator("[data-drawer-search-bar] input");
  assert.equal(await field.evaluate(radius), "9999px");
  assert.equal(await field.locator("..").evaluate(radius), "9999px");
  assert.equal(await page.getByRole("button", { name: "Close search" }).evaluate(radius), "9999px");
  assert.equal(await page.getByRole("button", { name: "All", exact: true }).evaluate(radius), "9999px");
  await page.getByRole("button", { name: "Close search" }).tap();
  await page.keyboard.press("Escape");
  await page.locator(".m-drawer.is-open").waitFor({ state: "hidden" });
  await page.unroute("**/api/home");
  await page.getByRole("button", { name: "Try again", exact: true }).tap();
  await page.locator(".home-p-agenda-placeholder").first().waitFor();
  assert.equal(await page.locator(".home-p-agenda-placeholder").count(), 3);
  assert.equal(await page.locator(".home-p-agenda-empty").count(), 0);
  const card = page.locator(".home-s1-card-wrap.is-active");
  assert.ok(Math.abs((await card.boundingBox()).y - placeholder.y) < 2);
  assert.equal(await card.locator(".home-s1-card").evaluate(radius), "20px");
  assert.equal(await page.locator(".home-s1-cta-area .home-p-cta").evaluate(radius), "12px");
  await shot("cards");
  agenda.resolve();
  await page.locator(".home-p-agenda-empty").waitFor();
  const dots = page.locator(".home-s1-dots button");
  assert.equal(await dots.count(), 4);
  await dots.last().tap();
  await page.locator(".home-s1-dots button:last-child[aria-current]").waitFor();
  assert.equal(await dots.last().getAttribute("aria-label"), await card.locator("h3").innerText());
  await page.locator("[data-phone-home-ask]").tap();
  const sheet = page.locator(".home-ask-sheet");
  await sheet.getByText("Loading…").waitFor();
  const send = sheet.locator('[type="submit"]');
  await sheet.locator("input").fill("  ");
  assert.ok(await send.isDisabled());
  models.resolve();
  await sheet.getByText("Select model").waitFor();
  await sheet.locator("input").fill("What is due?");
  assert.ok(await send.isEnabled());
  await shot("ask");
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden" });
  const empty = page.locator(".home-p-note-empty");
  await empty.scrollIntoViewIfNeeded();
  assert.match(await empty.innerText(), /No notes yet/);
  await shot("notebook");
  await page.evaluate(() => {
    const sections = ["flashcards", "agenda", "notebook", "etudex", "capture"];
    localStorage.setItem("etude.phone.homeModules.v2", JSON.stringify(sections.map(id => ({ id, enabled: false }))));
  });
  await page.reload();
  await page.getByText("Your Home is clear").waitFor();
  await shot("clear");
  await page.locator(".home-p-empty button").tap();
  await page.locator(".home-cust-list").waitFor();
  await shot("customize");
  await page.locator(".home-cust-row").nth(3).getByRole("switch").tap();
  await page.getByRole("button", { name: "Done", exact: true }).tap();
  const hint = page.getByText("Ask about any deck, note, or schedule to start a thread.");
  await hint.waitFor();
  await page.locator(".home-p-view-trigger").tap();
  await shot("picker");
  await page.getByRole("menuitemradio", { name: /Minimal/ }).tap();
  assert.equal(await hint.count(), 0);
  const homeSummary = buildHomeSummary(e);
  await page.route("**/api/home", (route: Route) => route.fulfill({
    status: 200,
    json: { ...homeSummary, state: "returning", today: { ...homeSummary.today, warmupDecks: homeSummary.today.topDecks } },
  }));
  await page.evaluate(() => localStorage.removeItem("etude.phone.homeModules.v2"));
  await page.reload();
  await page.getByRole("button", { name: "Triage decks" }).tap();
  const triage = page.getByRole("dialog", { name: "Triage decks" });
  assert.equal(await triage.locator(".score-sheet").evaluate(radius), "24px 24px 0px 0px");
  assert.equal(await triage.getByRole("button", { name: "Pause new", exact: true }).first().evaluate(radius), "9999px");
  assert.equal(await triage.locator(".home-p-triage-play").first().evaluate(radius), "50%");
  await shot("triage");
  await page.close();
  console.log(`Phone Home passed at ${width}px (${theme})`);
}
assert.deepEqual(errors, []);
