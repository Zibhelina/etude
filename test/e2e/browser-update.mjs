// An interrupted deployment must leave a usable offline build until the next one is installed.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { populate } from "../fuzz/collection.mjs";
import { browserPreview, waitForResult } from "./browser-preview.mjs";

const { chromium } = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"))("playwright-core");
const out = process.env.SHOTS;
if (out) mkdirSync(out, { recursive: true });
const build = process.env.ETUDE_BROWSER_OUT ?? "dist-browser";
const html = readFileSync(join(build, "index.html"), "utf8");
const worker = readFileSync(join(build, "sw.js"), "utf8");
const entry = html.match(/<script type="module"[^>]+src="(\/app\/assets\/[^"]+\.js)"/)?.[1];
assert.ok(entry && worker.includes(entry), "Build with VITE_APP_BASE=/app");
const replacement = "/app/assets/index-qa-next.js";
const nextHtml = html.replaceAll(entry, replacement);
const nextScript = readFileSync(join(build, entry.slice(5)), "utf8") + "\nwindow.nextBuild = true;";
let phase = "installed";
const requests = new Map();
const chunk = JSON.parse(worker.match(/const PRECACHE = (\[.*\]);/)[1]).find((url) => url.endsWith(".js") && url !== entry);
assert.ok(chunk);
const host = await browserPreview(build, "/app/", (req, res, next) => {
  const path = req.url.split("?")[0];
  if (phase === "offline") return res.destroy();
  if (phase === "installed") return next();
  const send = (type, body, status = 200) => {
    res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
    res.end(body);
  };
  if (path === "/app/sw.js") {
    requests.set(phase, (requests.get(phase) ?? 0) + 1);
    const updated = worker.replaceAll(entry, replacement).replace(/etude-web-[0-9a-f]+/, "etude-web-" + phase);
    return send("text/javascript", updated);
  }
  if (phase === "mixed" && path === "/app/") return send("text/html", html);
  if (phase === "fallback" && path === chunk) {
    console.log("HTML fallback for", path);
    requests.set("html", true);
    return send("text/html", nextHtml);
  }
  if (path === replacement) {
    if (phase === "complete" || phase === "fallback") return send("text/javascript", nextScript);
    requests.set("503", true);
    console.log("503 for", path);
    return send("text/plain", "Not published yet", 503);
  }
  if ((req.headers.accept ?? "").includes("text/html") || path === "/app/") return send("text/html", nextHtml);
  return next();
});
const profile = mkdtempSync(join(tmpdir(), "etude-update-"));
const root = host.origin + "/app";
let context, page;
async function launch() {
  context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
    locale: "en-US", reducedMotion: "reduce", viewport: { width: 1280, height: 800 },
  });
  await context.route(/^https?:/, (r) => new URL(r.request().url()).origin === host.origin ? r.continue() : r.abort());
  page = context.pages()[0] ?? await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => console.log(phase, e.message.slice(0, 150)));
}
async function shot(name) {
  if (out) await page.screenshot({ path: join(out, name + ".png") });
}
async function inspect(label) {
  const state = await page.evaluate(async () => {
    const names = (await caches.keys()).filter((key) => key.startsWith("etude-web-"));
    const versions = [];
    for (const name of names) {
      const cache = await caches.open(name);
      const shell = await cache.match("/app/");
      const src = (await shell?.text())?.match(/<script type="module"[^>]+src="([^"]+)"/)?.[1];
      versions.push([name, src, src && !!(await cache.match(src))]);
    }
    return { next: !!window.nextBuild, running: !!window.__etudeCore, versions };
  });
  console.log(label, JSON.stringify(state));
  await shot(label);
  return state;
}
async function verify(paths, expectNext, label) {
  await page.goto(root + "/" + paths.note);
  const note = page.locator(".ProseMirror:visible").filter({ hasText: "Café 日本語 Etude" }).first();
  await note.waitFor({ timeout: 6000 }).catch(() => {});
  const state = await inspect(label);
  assert.equal(state.next, expectNext);
  assert.ok(await note.isVisible(), "Saved note should reopen " + label);
  await page.goto(root + "/browse");
  await page.locator('[data-item-row][data-id="qa-card-0"]').waitFor();
  assert.equal(await page.locator("[data-item-row]").count(), 5);
}
try {
  await launch();
  const paths = await populate(page, root);
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated");
  await inspect("installed");
  for (phase of ["mixed", "interrupted", "fallback"]) {
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); });
    await waitForResult(page, async () => !(await navigator.serviceWorker.ready).installing, null, phase + " install to finish");
    assert.ok(requests.get(phase), "Browser should check for " + phase);
    assert.equal(await page.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting), false);
    console.log(phase, "installation rejected");
  }
  assert.ok(requests.get("503") && requests.get("html"));
  const prefetched = await page.evaluate(async () => (await fetch("/app/")).text());
  assert.ok(prefetched.includes(entry), "Prefetch must preserve the installed page");
  await page.goto(root + "/");
  await page.waitForFunction(() => !!window.__etudeCore, null, { timeout: 3000 }).catch(() => {});
  const previous = await inspect("interrupted");
  assert.equal(previous.versions.length, 1, "Failed updates must release their storage");
  await context.close();
  phase = "offline";
  await launch();
  await verify(paths, false, "offline-previous");
  assert.equal(previous.running, true);
  phase = "complete";
  // A regular user navigation must be enough to discover a healthy release.
  await page.goto(root + "/");
  await page.waitForFunction(() => !!window.__etudeCore);
  await waitForResult(page, async () => (await navigator.serviceWorker.ready).waiting?.state === "installed", null, "complete update to be ready");
  assert.ok(requests.get("complete"));
  assert.equal((await inspect("upgrade-ready")).next, false);
  await context.close();
  phase = "offline";
  await launch();
  await verify(paths, true, "offline-upgraded");
  console.log("Saved note and five cards available across both restarts");
} finally {
  await context?.close();
  await host.close();
  rmSync(profile, { recursive: true, force: true });
}
