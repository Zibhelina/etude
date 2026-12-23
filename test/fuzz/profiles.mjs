import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { browserPreview } from "../e2e/browser-preview.mjs";

const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "firefox", "webkit"].includes(engine));
const launcher = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"))("playwright-core")[engine];

export async function runProfiles(name, run) {
  const sizes = engine === "firefox" ? [[1440, 900]] : [[1440, 900], [390, 844], [820, 1180]];
  const profiles = sizes.filter(([w]) => !process.env.ACTION_WIDTH || Number(process.env.ACTION_WIDTH) === w);
  assert.ok(profiles.length);
  const out = mkdtempSync(join(tmpdir(), `etude-${name}-`));
  console.log("Evidence", out);
  const site = await browserPreview();
  async function sweep(width, height) {
    const touch = width < 1000;
    const phone = width === 390;
    const record = (r) => appendFileSync(join(out, width + ".jsonl"), JSON.stringify({ engine, ...r }) + "\n");
    const context = await launcher.launchPersistentContext("", {
      executablePath: engine === "chromium" ? process.env.CHROMIUM ?? "/usr/bin/chromium" : undefined,
      viewport: { width, height }, hasTouch: touch, isMobile: touch, locale: "en-US", reducedMotion: "reduce",
      serviceWorkers: "block", acceptDownloads: false,
    });
    await context.addInitScript(() => {
      try { localStorage.setItem("etude.winter.greetingSeen2026", "1"); } catch {}
    });
    try {
      const page = context.pages()[0] ?? await context.newPage();
      page.setDefaultTimeout(6500);
      await context.route(/^https?:/, (r) => new URL(r.request().url()).origin === site.origin ? r.continue() : r.abort());
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("crash", () => errors.push("renderer crash"));
      page.on("response", (res) => {
        if (res.status() >= 400 && res.url().startsWith(site.origin + "/")) errors.push(res.status() + " " + res.url());
      });
      await run({ width, phone, touch, page, site, record, errors, out });
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
  try {
    for (const result of await Promise.allSettled(profiles.map(([w,h]) => sweep(w,h)))) {
      if (result.status === "rejected") {
        console.error(result.reason);
        process.exitCode = 1;
      }
    }
  } finally {
    await site.close();
  }
}
