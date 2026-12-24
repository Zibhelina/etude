// PLAYWRIGHT_FROM=<project with playwright-core> SHOTS=<output dir> node test/e2e/desktop-home.ts
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { Etude } from "../../src/core/engine.ts";
import { createApp } from "../../src/server/app.ts";
import { attachRealtimeWs } from "../../src/server/realtime.ts";

const { chromium } = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"))("playwright-core");
await using cleanup = new AsyncDisposableStack();
const home = mkdtempSync(join(tmpdir(), "desktop-home-"));
cleanup.defer(() => rmSync(home, { recursive: true, force: true }));
const e = await Etude.open(join(home, "collection.db"), { home });
cleanup.defer(() => e.close());
e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
for (const [i, deck] of ["Astronomy", "Botany", "Music Theory", "Architecture"].entries()) {
  for (let j = 0; j < 15 - i * 3; j++) {
    e.createItem({ id: `sample-${i}-${j}`, deck, type: "basic", fields: { front: "Question", back: "Answer" } });
  }
}
for (const [i, title] of ["Planetary motion", "Field observations", "Intervals", "Materials", "Sketches"].entries()) {
  const page = e.notes.create({ title });
  if (i < 2) e.notes.pin(page.id);
}
const at = (hour: number) => new Date(new Date().setHours(hour, 0, 0, 0)).toISOString();
for (const [i, title] of ["Lab preparation", "Reading group", "Piano practice"].entries()) {
  e.calendar.createEvent({ title, calendarId: e.calendar.listCalendars()[0].id, startAt: at(9 + i * 5), endAt: at(10 + i * 5) });
}
const server = serve({ fetch: createApp(e, { webDist: resolve("web/dist") }).fetch, hostname: "127.0.0.1", port: 0 });
if (!server.listening) await once(server, "listening");
cleanup.use(server);
cleanup.defer(attachRealtimeWs(server, e));
const address = server.address();
assert.ok(address && typeof address === "object");
const base = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" });
cleanup.defer(() => browser.close());

for (const theme of ["midnight", "snow"]) {
  e.updateSettings({ theme });
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => { if (window === window.top) localStorage.setItem("etude.winter.greetingSeen2026", "1"); });
  page.setDefaultTimeout(6000);
  const errors: string[] = [];
  page.on("pageerror", (err: Error) => errors.push(err.message));
  page.on("console", (msg: { type(): string; text(): string }) => { if (msg.type() === "error") errors.push(msg.text()); });
  const section = (id: string) => page.locator(`[data-section="${id}"]`);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const shot = async (name: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, theme + "-" + name + ".png"), animations: "disabled" });
  };
  const width = async () => {
    const overflow = await page.locator(".dh-column, .dh-grid, .dh-section").evaluateAll((nodes: HTMLElement[]) =>
      nodes.filter(n => n.scrollWidth > n.clientWidth + 1).map(n => [n.className, n.scrollWidth, n.clientWidth]));
    assert.deepEqual(overflow, []);
  };
  const pick = async (id: string, view: string) => {
    await section(id).locator(".dh-vpick").click();
    await page.getByRole("menuitemcheckbox", { name: view, exact: true }).click();
    await page.getByRole("menu").waitFor({ state: "detached" });
    assert.equal(await section(id).locator(".dh-vpick").innerText(), view);
  };
  try {
    await page.goto(base + "/start");
    await page.locator(".dh-note-cards .ns-card").first().waitFor();
    await page.locator(".dh-cal-row [role=checkbox]").first().waitFor();
    await page.waitForFunction((id: string) => document.documentElement.dataset.theme === id &&
      [...document.querySelectorAll<HTMLImageElement>(".dh-art img")].every(img => img.naturalWidth > 0), theme);
    await shot("home");
    assert.equal(await page.locator("[data-shell-sidebar]").evaluate((el: HTMLElement) => el.offsetWidth), 52);
    await width();
    assert.doesNotMatch(await page.locator(".dh-column").innerText(), /(?:notes|home|decks)\.[a-z]+\./);
    await section("deck").locator(".dh-vpick").click();
    await page.getByRole("menu").waitFor();
    await page.keyboard.press("Control+k");
    await page.keyboard.press("r");
    assert.equal(await page.locator("[data-deck-finder]").count(), 0);
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "detached" });
    await page.keyboard.press("Control+k");
    await page.locator("[data-deck-finder]").first().waitFor();
    await page.keyboard.press("Escape");
    await page.locator("[data-deck-finder]").first().waitFor({ state: "detached" });
    const pin = page.locator(".dh-note-cards .ns-pin").first();
    const id = await page.locator(".dh-note-cards .ns-card").first().getAttribute("data-note");
    await pin.focus();
    await pin.press("Enter");
    const unpinned = page.locator(`.dh-note-files [data-note="${id}"] .ns-pin`);
    await unpinned.waitFor();
    await unpinned.press("Enter");
    await page.locator(`.dh-note-cards [data-note="${id}"] .ns-pin`).waitFor();
    const covers = page.locator(".dh-cover");
    assert.equal(await covers.count(), 4);
    await covers.nth(1).click();
    assert.match(await page.locator("[data-study-primary]").innerText(), /Botany/);
    await page.locator(".dh-cal-row [role=checkbox]").first().click();
    await page.getByText(/1 of 3 blocks done/).first().waitFor();
    await pick("agenda", "Day dial");
    assert.equal(await page.locator(".dh-cal-dial path").count(), 60);
    await pick("agenda", "Month");
    const agendaHalf = await section("agenda").boundingBox();
    const monthHalf = await section("agenda").locator(".cal-mini").boundingBox();
    const listHalf = await section("agenda").locator(".home-day-panel").boundingBox();
    assert.ok(agendaHalf && monthHalf && listHalf);
    assert.ok(Math.abs(monthHalf.x - agendaHalf.x) <= 2 && Math.abs(monthHalf.width - agendaHalf.width) <= 2, "Month fills half-span section width");
    assert.ok(Math.abs(listHalf.x - agendaHalf.x) <= 2 && Math.abs(listHalf.width - agendaHalf.width) <= 2, "Day panel fills half-span section width");
    await shot("month-half");
    await pick("agenda", "Schedule");
    await pick("notes", "Cards");
    await pick("notes", "List");
    await pick("deck", "List");
    assert.equal(await page.locator(".dh-deck-row").count(), 4);
    await pick("deck", "Summary");
    await page.getByRole("progressbar").first().waitFor();
    await pick("deck", "Covers");
    await pick("notes", "Pinned + Files");
    await pick("agenda", "Week");
    await button("Edit").click();
    await page.locator(".dh-pulse").scrollIntoViewIfNeeded();
    await shot("edit");
    await button("Calendar first").click();
    await pick("agenda", "Month");
    const agendaFull = await section("agenda").locator(".dh-cal").boundingBox();
    const monthFull = await section("agenda").locator(".cal-mini").boundingBox();
    const listFull = await section("agenda").locator(".home-day-panel").boundingBox();
    assert.ok(agendaFull && monthFull && listFull);
    assert.ok(Math.abs(monthFull.x - agendaFull.x) <= 2, "Full-span month aligns to left edge");
    assert.ok(listFull.x > monthFull.x + monthFull.width, "Full-span month places day panel beside calendar");
    assert.ok(Math.abs((listFull.x + listFull.width) - (agendaFull.x + agendaFull.width)) <= 2, "Full-span day panel aligns to right edge");
    await shot("month-full");
    await pick("agenda", "Week");
    await section("deck").locator(".dh-grip").dragTo(section("agenda").locator("h2"));
    assert.equal(await page.locator(".dh-section").first().getAttribute("data-section"), "deck");
    await button("Notebook first").click();
    await section("notes").getByRole("button", { name: /Move down/ }).press("Enter");
    await section("deck").getByText("Half", { exact: true }).click();
    await button("Add section").click();
    await page.getByRole("menuitemcheckbox", { name: "Study Activity" }).click();
    await page.keyboard.press("Escape");
    await page.locator(".dh-activity-grid").waitFor();
    assert.equal(await page.locator(".dh-activity-grid i").count(), 182);
    await button("Done").click();
    await page.reload();
    await page.locator(".dh-activity-grid").waitFor();
    assert.equal(await section("deck").getAttribute("data-span"), "1");
    assert.equal(await page.locator(".dh-cal-row [aria-checked=true]").count(), 1);
    for (const w of [820, 390]) {
      await page.setViewportSize({ width: w, height: 900 });
      await width();
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await button("Edit").click();
    for (const id of ["activity", "notes", "agenda", "deck"]) {
      await section(id).getByRole("button", { name: /Hide/ }).click();
    }
    await button("Done").click();
    await button("Customize Home").click();
    await button("Flashcards first").click();
    await button("Done").click();
    await covers.nth(1).click();
    await page.keyboard.press("r");
    await page.waitForURL(/study\?.*deck=Botany/);
    assert.deepEqual(errors, []);
    console.log(theme, "Home, rail, views, completion, presets, drag, keyboard, persistence and overflow passed");
  } catch (error) {
    await shot("failure");
    console.error(errors, (await page.locator("body").innerText()).slice(-650));
    throw error;
  } finally {
    await page.close();
  }
}

// Exercise the two transitions with actual review and scheduling data.
const today = new Date();
const after = (days: number) => new Date(today.getTime() + days * 86_400_000).toISOString();
const lifecycle = await browser.newPage({ locale: "en-US", viewport: { width: 1440, height: 900 } });
await lifecycle.addInitScript(() => { if (window === window.top) localStorage.setItem("etude.winter.greetingSeen2026", "1"); });
lifecycle.setDefaultTimeout(6000);
const previous = after(-6);
e.db.run("UPDATE cards SET state=2, due=?, stability=4, difficulty=5, reps=2, last_review=?", after(-2), previous);
e.db.run("INSERT INTO reviews (card_id, ts, rating, state, card_before, due_after, practice) SELECT id, ?, 3, 2, '{}', ?, 0 FROM cards LIMIT 1", previous, after(-2));
const loading = Promise.withResolvers<void>();
await lifecycle.route("**/api/home", async (route: { fulfill(options: { json: unknown }): Promise<void> }) => {
  await loading.promise;
  await route.fulfill({ json: {} });
}, { times: 1 });
await lifecycle.goto(base + "/start");
await lifecycle.locator(".home-root[aria-busy=true] .dh-loading").waitFor();
loading.resolve();
await lifecycle.getByRole("button", { name: "Try again" }).click();
const options = lifecycle.getByRole("button", { name: "Warm-up options" });
await options.click();
await lifecycle.getByRole("menuitem", { name: "Choose decks" }).click();
await lifecycle.getByRole("dialog").getByText("Botany").waitFor();
await lifecycle.keyboard.press("Escape");
await lifecycle.getByRole("dialog").waitFor({ state: "hidden" });
await options.click();
await lifecycle.getByRole("menuitem", { name: "Spread over 7 days" }).click();
await lifecycle.getByRole("dialog").getByRole("button", { name: "Spread over 7 days" }).click();
const undo = lifecycle.waitForResponse("**/api/home/spread-backlog/undo");
await lifecycle.getByRole("button", { name: "Undo" }).click();
assert.ok((await undo).ok());
await lifecycle.locator('[data-home-state="returning"]').waitFor();
e.db.run("UPDATE cards SET due=?", after(1));
await lifecycle.reload();
await lifecycle.locator('[data-home-state="caught_up"]').waitFor();
await lifecycle.getByRole("button", { name: "Practice ahead" }).waitFor();
await lifecycle.getByRole("button", { name: "Open recent note" }).waitFor();
await lifecycle.locator(".dh-cal-week").waitFor();
await lifecycle.locator(".dh-notes").waitFor();
await lifecycle.close();
console.log("Returning, triage, spread, undo and caught up passed");
