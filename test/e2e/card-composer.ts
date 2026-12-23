// PLAYWRIGHT_FROM=<project with playwright-core> node test/e2e/card-composer.ts
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { createServer } from "vite";
import { Etude } from "../../src/core/engine.ts";
import { createApp } from "../../src/server/app.ts";

const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
const home = mkdtempSync(join(tmpdir(), "composer-"));
const e = await Etude.open(join(home, "collection.db"), { home });
const server = serve({ fetch: createApp(e).fetch, hostname: "127.0.0.1", port: 0 });
let vite: Awaited<ReturnType<typeof createServer>> | undefined;
let browser: any;
try {
  if (!server.listening) await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  process.env.ETUDE_PORT = String(address.port);
  // Exercise the exported inline host inside the real shell, independently of the Home rollout.
  vite = await createServer({ configFile: resolve("web/vite.config.ts"), server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }, logLevel: "silent",
    plugins: [{ name: "inline-host", enforce: "pre", transform(_, id) {
      if (id.endsWith("/components/desktop-home.tsx")) return `import { CompactComposer } from '@/components/item-editor';
        export function DesktopHome() { return <div style={{padding:16}}><CompactComposer /></div>; }`;
      if (id.endsWith("/components/phone-home.tsx")) return `import { CompactComposer } from '@/components/item-editor';
        export function PhoneHome() { return <div style={{padding:16}}><CompactComposer /></div>; }`;
    } }],
  });
  await vite.listen();
  const base = vite.resolvedUrls!.local[0];
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" });
  e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
  for (const width of [390, 1440]) {
    const mobile = width === 390;
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en-US", isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce" });
    page.setDefaultTimeout(8000);
    const errors: string[] = [];
    page.on("pageerror", (err: Error) => errors.push(err.message));
    await page.route("**/api/update**", (route: any) => route.abort());
    const side = (name: string) => page.locator(`[data-field=${name}] :is([contenteditable=true], textarea)`).first();
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const fill = async (name: string, text: string) => { await side(name).click(); await page.keyboard.press("Control+a"); await page.keyboard.insertText(text); };
    const shot = async (label: string) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${label}-${width}.png`) }); };
    try {
      await page.goto(`${base}start`);
      await page.getByText("My cards", { exact: true }).first().waitFor();
      await shot("inline");
      await fill("front", "luna"); await fill("back", "moon");
      if (mobile) {
        await button("Save & study").click();
        await page.getByText("Try to remember the answer.", { exact: true }).waitFor();
        await page.locator("#study-main").click();
        await page.locator(".st-rb.r3").click();
        await page.getByText("1 card reviewed", { exact: true }).waitFor();
        await page.getByText("Saved in My cards", { exact: true }).waitFor();
        await shot("review");
        await button("Add another card").click();
        await side("front").waitFor();
        await fill("front", "sol"); await fill("back", "sun");
        await button("Preview").click();
        await page.locator(".pdr-fc-card").getByText("sol", { exact: true }).waitFor();
        await page.locator(".pdr-fc-card").getByText("sun", { exact: true }).waitFor();
        await button("Edit").click();
        await side("back").waitFor();
        await button("Add & next").click();
        await side("front").waitFor();
        await fill("front", "agua"); await fill("back", "water");
        await button("Save").click();
        await page.getByText(/My cards/).first().waitFor();
        assert.deepEqual(errors, []);
        console.log(`${width}px inline, study, phone composer preview and save passed`);
        continue;
      } else {
        await button("More options").click();
        await page.locator(".cc-dialog").waitFor();
        assert.equal(await side("front").innerText(), "luna");
        await button("Show answer").click(); await button("Show front").click();
        await page.locator(".cc-dialog iframe").first().waitFor();
        await page.locator(".cc-dialog iframe").first().contentFrame().getByText("luna").waitFor();
        await shot("expanded");
      }
      await side("back").focus(); await page.keyboard.press("Control+Enter");
      await button("Edit last").waitFor();
      await page.waitForFunction(() => !!document.activeElement?.closest('[data-field="front"]'));
      await fill("front", "agua"); await fill("back", "water");
      await shot("next");
      await button("Edit last").click(); await button("Save").waitFor();
      await fill("back", mobile ? "Sun" : "Moon"); await button("Save").click();
      await button("Edit last").waitFor();
      assert.equal(await side("front").innerText(), "agua");
      await button("Add & finish").click();
      await button("Study these 2 cards →").waitFor();
      assert.deepEqual(errors, []);
      console.log(`${width}px inline, preview, keyboard, edit last, receipt passed`);
    } catch (error) { console.error(errors, (await page.locator("body").innerText()).slice(-700)); await shot("error"); throw error; }
    finally { await page.close(); }
  }
} finally {
  await browser?.close(); await vite?.close(); server.close(); e.close(); rmSync(home, { recursive: true, force: true });
}
