// Run after npm run build with PLAYWRIGHT_FROM pointing to playwright-core.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { freePort } from "../../desktop/find.ts";
import { desktopLaunch } from "./desktop-launch.ts";
import { Etude } from "../../src/core/engine.ts";

const root = resolve(import.meta.dirname, "../..");
const { _electron } = createRequire(join(process.env.PLAYWRIGHT_FROM ?? root, "package.json"))("playwright-core");
const home = mkdtempSync(join(realpathSync(tmpdir()), "etude-recovery-"));
const db = join(home, "etude.db");
const e = await Etude.open(db, { home });
e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
e.createItem({ id: "saved", type: "basic", deck: "Demo", fields: { front: "A saved question", back: "São Paulo · 東京" } });
e.close();
const app = await _electron.launch(desktopLaunch(home, await freePort()));
try {
  const page = await app.firstWindow();
  await page.waitForURL((url: URL) => url.hostname === "127.0.0.1" && !url.searchParams.has("token"));
  const win = await app.browserWindow(page);
  await page.evaluate(() => {
    localStorage.setItem("etude.winter.greetingSeen2026", "1");
    history.pushState(null, "", "/browse?item=saved");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  const answer = ".item-inspector [contenteditable=true]";
  await page.locator(answer).nth(1).waitFor({ timeout: 10000 });
  await app.evaluate(({ dialog }: any) => {
    (globalThis as any).asked = 0;
    dialog.showMessageBox = async () => { (globalThis as any).asked++; return { response: 0 }; };
  });
  for (let i = 0; i < 2; ++i) {
    await win.evaluate((w: any) => new Promise<void>((done, reject) => {
      const timer = setTimeout(() => reject(new Error("Renderer did not stop")), 5000);
      w.webContents.once("render-process-gone", () => { clearTimeout(timer); done(); });
      w.webContents.forcefullyCrashRenderer();
    }));
    let ready = false;
    for (let n = 0; n < 100 && !ready; n++) {
      await wait(100);
      ready = await win.evaluate(async (w: any, selector: string) => {
        const wc = w.webContents;
        if (wc.isCrashed() || wc.isLoading()) return false;
        return wc.executeJavaScript(`document.querySelectorAll(${JSON.stringify(selector)})[1]?.innerText === "São Paulo · 東京"`).catch(() => false);
      }, answer);
    }
    assert.ok(ready, "The saved card should return after the renderer stops");
    assert.equal(await app.evaluate(() => (globalThis as any).asked), i, "Only retry automatically once in a minute");
    if (process.env.SHOTS) {
      mkdirSync(process.env.SHOTS, { recursive: true });
      await wait(500);
      const png = await win.evaluate(async (w: any) => (await w.capturePage()).toPNG().toString("base64"));
      writeFileSync(join(process.env.SHOTS, "recovered-" + i + ".png"), Buffer.from(png, "base64"));
    }
  }
  console.log("Verified renderer restart, saved answer, and bounded retry");
} finally {
  await app.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 3 });
}
