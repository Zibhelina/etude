// PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/study-batch.ts
// Exercise the source router and real scheduler on isolated, ephemeral servers.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { createServer } from "vite";
import { Etude } from "../../src/core/engine.ts";
import { createApp } from "../../src/server/app.ts";
import { attachRealtimeWs } from "../../src/server/realtime.ts";

const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
const home = mkdtempSync(join(tmpdir(), "study-batch-"));
const e = await Etude.open(join(home, "collection.db"), { home });
const server = serve({ fetch: createApp(e).fetch, hostname: "127.0.0.1", port: 0 });
const detach = attachRealtimeWs(server, e, { localOnly: true });
let vite: Awaited<ReturnType<typeof createServer>> | undefined;
let browser: any;
try {
  if (!server.listening) await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  process.env.ETUDE_PORT = String(address.port);
  vite = await createServer({ configFile: resolve("web/vite.config.ts"), server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }, logLevel: "error" });
  await vite.listen();
  const base = vite.resolvedUrls!.local[0];
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/sbin/chromium" });
  e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
  const create = (id: string, deck = "Spanish") => e.createItem({ id, deck, type: "basic", fields: { front: id, back: `Answer ${id}` } }).cardIds[0];
  const outside = create("outside");
  create("child", "Spanish::Other");
  const one = create("one");
  const ten = Array.from({ length: 10 }, (_, i) => create(`word-${i}`));
  const reviews = () => e.db.all<{ card_id: number }>("SELECT card_id FROM reviews WHERE practice=0 ORDER BY id").map((r) => r.card_id);
  for (const width of [390, 1440]) {
    const mobile = width === 390;
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en-US", isMobile: mobile, hasTouch: mobile, reducedMotion: mobile ? "no-preference" : "reduce" });
    page.setDefaultTimeout(12000);
    await page.route("**/api/update**", (route: any) => route.abort());
    const errors: string[] = [];
    page.on("pageerror", (err: Error) => errors.push(err.message));
    const scopes: number[][] = [];
    let failLoad = mobile;
    let failRate = mobile;
    await page.route("**/api/study/next*", (route: any) => {
      if (route.request().method() !== "POST") errors.push("Unscoped next");
      scopes.push(route.request().postDataJSON()?.allowedCardIds);
      if (failLoad) return route.abort();
      return route.continue();
    });
    await page.route("**/api/study/rate", (route: any) => {
      if (failRate) return route.abort();
      return route.continue();
    });
    const start = (ids: number[], deck = "Spanish") => page.evaluate(`import('/src/lib/study-batch.ts').then(m => m.startBatch(${JSON.stringify(deck)}, ${JSON.stringify(ids)}, ${mobile}))`);
    const reveal = async () => {
      await page.locator("#study-main").waitFor();
      await page.frameLocator(".st-stage iframe:visible").first().locator("body").getByText(/one|word-/).first().waitFor();
      await page.locator("#study-main").click();
      await page.locator(".st-rb.r1").waitFor();
    };
    const rate = async (r: number) => {
      const response = page.waitForResponse((res: any) => res.url().endsWith("/api/study/rate") && res.ok());
      await page.locator(`.st-rb.r${r}`).click();
      const receipt = await (await response).json();
      await page.locator(".st-rb.r1").waitFor({ state: "hidden" });
      return receipt;
    };
    try {
      await page.goto(`${base}study?deck=Spanish&batch=missing&card=${outside}&ahead=1`);
      await page.locator(":is(.st-batch-end, .st-end-phone) [role=alert]").waitFor();
      assert.equal(scopes.length, 0);
      if (!mobile) assert.equal(e.undo()?.cardId, one); // Start with no prior history.
      await start(mobile ? [one] : [...ten, ten[0]]);
      if (mobile) {
        await page.locator(":is(.st-batch-end, .st-end-phone) [role=alert]").waitFor();
        failLoad = false;
        await page.locator(":is(.st-batch-actions, .st-end-actions) .st-pri").click();
        await reveal();
        assert.equal(await page.locator(".st-guide-caption").count(), 0);
        await page.locator(".st-guide-line .st-sugg[role=status]").waitFor();
        assert.ok(await page.locator(".st-guide-help").isVisible());
        const boxes = await page.locator(".st-rb").evaluateAll((els: any[]) => els.map((el) => el.getBoundingClientRect().x));
        assert.equal(new Set(boxes).size, 4);
        if (process.env.SHOTS) {
          await page.waitForFunction("getComputedStyle(document.querySelector('.st-rt')).opacity === '1'");
          await page.screenshot({ path: join(process.env.SHOTS, "guide.png") });
        }
        await Promise.all([page.waitForEvent("requestfailed", (r: any) => r.url().endsWith("/api/study/rate")), page.locator(".st-rb.r1").click()]);
        assert.deepEqual(reviews(), []);
        assert.ok(await page.locator(".st-rb.r1").isVisible());
        failRate = false;
        const before = scopes.length;
        const receipt = await rate(1);
        await page.locator(".st-batch-end time").waitFor();
        assert.equal(await page.locator(".st-batch-end time").getAttribute("datetime"), receipt.due);
        assert.deepEqual(reviews(), [one]);
        assert.equal(scopes.length, before);
        await page.locator(".st-batch-undo").click();
        await reveal();
        assert.deepEqual(reviews(), []);
        await rate(3);
        await page.locator(".st-batch-actions .st-pri").click();
        await page.waitForURL(/deck\?name=Spanish&add=1/);
        assert.ok(scopes.every((ids) => ids.length === 1 && ids[0] === one));
        // A second successful rating of the same ID must not retire captions.
        await start([one]);
        await reveal();
        await rate(1);
        await page.locator(".st-batch-end time").waitFor();
        assert.equal(await page.evaluate("JSON.parse(localStorage.getItem('etude.study.guide')).length"), 1);
        assert.equal(e.undo()?.cardId, one);
      } else {
        for (let i = 0; i < 10; i++) {
          await reveal();
          assert.equal(await page.locator(".st-guide-caption").count(), 0);
          assert.equal(await page.locator(".st-guide-line .st-sugg[role=status]").count(), i < 2 ? 1 : 0);
          if (i === 0) assert.ok(await page.locator(".st-guide-help").isVisible());
          if (i === 2) {
            await page.locator(".st-guide-help").click();
            await page.locator(".st-guide-glossary").waitFor();
            if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "help.png") });
            await page.keyboard.press("Escape");
          }
          if (i === 0) failLoad = true;
          await rate(3);
          if (i === 0) {
            await page.locator(".st-batch-end [role=alert]").waitFor();
            failLoad = false;
            await page.locator(".st-batch-actions .st-pri").click();
          }
          if (i === 1) await page.reload();
          assert.equal(reviews().length, i + 1);
        }
        await page.locator(".st-batch-actions .st-pri").waitFor();
        assert.deepEqual(new Set(reviews()), new Set(ten));
        assert.match(await page.locator(".st-batch-end h2").innerText(), /10 Spanish cards/);
        await page.locator(".st-batch-undo").click();
        await reveal();
        assert.equal(reviews().length, 9);
        await rate(3);
        await page.locator(".st-batch-actions .st-pri").click();
        await reveal();
        await rate(3);
        assert.equal(reviews().length, 11);
        assert.ok(scopes.every((ids) => ids.every((id) => ten.includes(id))));
        assert.ok(ten.includes(reviews().at(-1)!));
        await page.locator("#study-main").waitFor();
        await page.setViewportSize({ width: 820, height: 920 });
        const drill = create("one-drill", "Drill");
        e.updateDeck("Drill", { config: { scheduler: "drill" } });
        e.setSuspended([drill], true);
        await start([drill], "Drill");
        await page.getByText("1 saved · 0 ready now").waitFor();
        e.setSuspended([drill], false);
        await page.evaluate("window.dispatchEvent(new Event('focus'))");
        await page.locator("#study-main").waitFor();
        await page.frameLocator(".st-stage iframe:visible").first().getByText("one-drill").waitFor();
        await page.locator("#study-main").click();
        await page.locator(".st-slot .st-row .st-pri:not(#study-main)").click();
        await page.locator(".st-batch-end time").waitFor();
        assert.equal(reviews().at(-1), drill);
        assert.equal(await page.locator(".st-rb").count(), 0);
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "receipt.png") });
        const free = e.createItem({ id: "compare", deck: "Compare", type: "free", fields: { prompt: "Recall a shape", reference: "A triangle", input: "plain" } }).cardIds[0];
        await start([free], "Compare");
        await page.frameLocator(".st-stage iframe:visible").first().locator("textarea#answer").fill("Three lines");
        await page.locator("#study-main").click();
        await page.getByText("How close were you?", { exact: true }).waitFor();
        assert.equal(await page.locator(".st-rb.sel").count(), 0);
        assert.notEqual(reviews().at(-1), free);
        await rate(2);
        await page.locator(".st-batch-end time").waitFor();
        assert.equal(reviews().at(-1), free);
      }
      assert.deepEqual(errors, []);
      console.log(`${width}px scoped study passed`);
    } catch (err) {
      console.error(errors, (await page.locator("body").innerText()).slice(0, 800), scopes);
      throw err;
    } finally { await page.close(); }
  }
} finally {
  await browser?.close();
  await vite?.close();
  detach();
  server.close();
  e.close();
  rmSync(home, { recursive: true, force: true });
}
