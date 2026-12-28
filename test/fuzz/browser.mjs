// Opt-in exploration of a local, disposable WASM collection. Run after npm run build:browser.
import { populate } from "./collection.mjs";
import { browserPreview } from "../e2e/browser-preview.mjs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { appendFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

const require = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"));
const { chromium } = require("playwright-core");
const steps = Number(process.env.FUZZ_STEPS ?? 100);
if (!Number.isSafeInteger(steps) || steps < 1) throw new Error("FUZZ_STEPS must be a positive integer");
const pace = Number(process.env.FUZZ_PAUSE_MS ?? 100);
if (!Number.isSafeInteger(pace) || pace < 0) throw new Error("FUZZ_PAUSE_MS must be a non-negative integer");
const locale = process.env.FUZZ_LOCALE ?? "en-US";
const runSeed = Number(process.env.FUZZ_SEED ?? 0);
if (!Number.isSafeInteger(runSeed)) throw new Error("FUZZ_SEED must be an integer");
const out = mkdtempSync(join(tmpdir(), "etude-explore-"));
console.log("Evidence", out);
const server = await browserPreview();
const origin = server.origin;
const populated = process.env.FUZZ_POPULATED === "1";
const compact = process.env.FUZZ_COMPACT === "1";
const stride = Number(process.env.FUZZ_STRIDE ?? 20);
if (!Number.isSafeInteger(stride) || stride < 1) throw new Error("FUZZ_STRIDE must be a positive integer");
const initial = ["start", "more", "types", "notes", "settings", "agenda", "browse", "?library=1", "stats", "agents", "market"];
let browser;
async function explore(width, height, touch) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch, acceptDownloads: false, serviceWorkers: "block", locale, reducedMotion: "reduce", colorScheme: compact ? "dark" : "light" });
  await context.route(/^https?:/, (r) => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
  const page = await context.newPage();
  context.on("page", (popup) => void popup.close());
  const issues = [];
  const failedRequests = [];
  page.on("requestfailed", (r) => {
    if (!r.url().startsWith(origin + "/")) return;
    failedRequests.push({ path: new URL(r.url()).pathname, reason: r.failure()?.errorText });
    if (failedRequests.length > 10) failedRequests.shift();
  });
  const seen = new Map();
  const log = (event) => appendFileSync(join(out, width + ".jsonl"), JSON.stringify(event) + "\n");
  page.on("pageerror", (e) => issues.push(e.message));
  page.on("crash", () => issues.push("renderer crash"));
  page.on("response", (r) => { if (r.status() >= 500) issues.push(r.status() + " " + r.url()); });
  let actions = 0;
  let seed = width ^ runSeed;
  log({ width, height, touch, locale, runSeed, steps, pace, populated, stride, compact });
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  try {
    const starts = populated ? [...Object.values(await populate(page, origin)), ...initial] : initial;
    for (let i = 0; i < steps; i++) {
      if (i % stride === 0) {
        const start = starts[(i / stride) % starts.length];
        log({ start, i });
        if (i) await page.waitForTimeout(600);
        await page.goto(origin + "/" + start);
        await page.waitForFunction(() => !!window.__etudeCore, null, { timeout: 12000 });
        await page.waitForFunction(() => document.querySelector("#root")?.innerText.trim(), null, { timeout: 10000 });
        await page.waitForTimeout(450);
      }
      const choices = await page.evaluate(() => {
        const results = [];
        for (const el of document.querySelectorAll('button,[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=tab],[role=treeitem],input,textarea,[contenteditable=true]')) {
          if (el.closest("[inert],[aria-hidden=true],[aria-disabled=true],:disabled") || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
          const b = el.getBoundingClientRect();
          const x = b.x + b.width / 2, y = b.y + b.height / 2;
          if (!b.width || !b.height || !el.contains(document.elementFromPoint(x, y))) continue;
          const label = el.getAttribute("aria-label") || el.title || el.innerText?.trim().slice(0, 70) || el.placeholder || el.tagName;
          if (/sign in|purchase|checkout|subscribe|send|sync now|upload|download|export|print|import|open link/i.test(label) || el.type === "file") continue;
          results.push({ x, y, label, field: el.isContentEditable || el.matches("textarea,input[type=text],input[type=search]") });
        }
        return results;
      });
      const path = new URL(page.url()).pathname;
      const count = (c) => seen.get(path + " " + c.label) ?? 0;
      const min = Math.min(...choices.map(count));
      const pool = choices.filter((c) => count(c) === min);
      const next = pool[Math.floor(random() * pool.length)];
      if (!next || random() < 0.12) {
        const key = random() < 0.6 ? "Escape" : "Tab";
        log({ i, path, key });
        await page.keyboard.press(key);
        actions++;
      } else {
        log({ i, path, ...next });
        seen.set(path + " " + next.label, count(next) + 1);
        if (touch) await page.touchscreen.tap(next.x, next.y);
        else await page.mouse.click(next.x, next.y);
        actions++;
        if (next.field) {
          await page.keyboard.insertText("Etude QA " + i);
          actions++;
        }
      }
      await page.waitForTimeout(pace);
      await page.waitForFunction(() => document.querySelector("#root")?.innerText.trim(), null, { polling: 100, timeout: 10000 });
      if (await page.locator("#root > [role=alert] h1").count()) issues.push("root error boundary");
      if (issues.length) throw new Error(issues.join("\n"));
      if (i % 50 === 49) console.log(width, actions, "actions,", seen.size, "distinct route/label pairs");
    }
  } catch (error) {
    log({ error: error.message, failedRequests });
    await page.screenshot({ path: join(out, width + "-failure.png") }).catch(() => {});
    throw error;
  } finally {
    log({ actions, pairs: seen.size, issues });
    await context.close();
  }
}
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" });
  const results = await Promise.allSettled(compact
    ? [explore(1024, 640, false), explore(320, 568, true), explore(768, 1024, true)]
    : [explore(1440, 900, false), explore(390, 844, true), explore(820, 1180, true)]);
  for (const result of results) if (result.status === "rejected") {
    console.error(result.reason);
    process.exitCode = 1;
  }
} finally {
  await browser?.close();
  await server.close();
}
