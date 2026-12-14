// A fresh engine and browser context per launch scenario; never use the developer's server.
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
type Launch = { page: any; base: string; e: Etude; expected(key: string): Promise<string> };
export async function withLaunch(run: (fixture: Launch) => Promise<void>, width = 1440, options: { realtime?: boolean } = {}) {
  const home = mkdtempSync(join(tmpdir(), "entry-"));
  const e = await Etude.open(join(home, "collection.db"), { home });
  const server = serve({ fetch: createApp(e).fetch, hostname: "127.0.0.1", port: 0 });
  const detach = options.realtime ? attachRealtimeWs(server, e) : undefined;
  let vite: Awaited<ReturnType<typeof createServer>> | undefined;
  let browser: any;
  try {
    if (!server.listening) await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    assert.ok(address && typeof address === "object");
    process.env.ETUDE_PORT = String(address.port);
    vite = await createServer({ configFile: resolve("web/vite.config.ts"), server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }, logLevel: "silent" });
    await vite.listen();
    const base = vite.resolvedUrls!.local[0];
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" });
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale: "en-US", isMobile: width < 600, hasTouch: width <= 820, reducedMotion: "reduce" });
    await page.addInitScript(() => { try { localStorage.setItem("etude.winter.greetingSeen2026", "1"); } catch {} });
    page.setDefaultTimeout(12000);
    const errors: string[] = [];
    page.on("pageerror", (err: Error) => errors.push(err.message));
    await page.route("**/api/update**", (r: any) => r.abort());
    const expected = (key: string) => page.evaluate(async (key: string) => {
      const path = "/src/lib/i18n.tsx";
      return (await import(path)).t(key);
    }, key);
    try {
      await run({ page, base, e, expected });
      assert.deepEqual(errors, []);
    } catch (err) {
      console.error(page.url(), errors, await page.locator("body").innerText());
      throw err;
    }
  } finally {
    await browser?.close();
    detach?.();
    await vite?.close();
    server.close();
    e.close();
    rmSync(home, { recursive: true, force: true });
  }
}
