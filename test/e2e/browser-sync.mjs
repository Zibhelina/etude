// With a local etude-cloud checkout and its dependencies installed, run after build:browser.
// Set ETUDE_CLOUD_DIR and PLAYWRIGHT_FROM. SYNC_MANUAL=1 clicks Sync now after reconnecting.
// Only use the disposable local server and its file mailer. Keep sign-in screens out of captures.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { populate } from "../fuzz/collection.mjs";
import { browserPreview, waitForResult } from "./browser-preview.mjs";

assert.ok(process.env.ETUDE_CLOUD_DIR, "Set ETUDE_CLOUD_DIR to the local etude-cloud checkout");
const cloud = resolve(process.env.ETUDE_CLOUD_DIR);
const moduleAt = (file) => import(pathToFileURL(join(cloud, "src", file)));
const { serve } = createRequire(join(cloud, "package.json"))("@hono/node-server");
const { loadConfig } = await moduleAt("config.ts");
const { createContext } = await moduleAt("context.ts");
const { createApp } = await moduleAt("app.ts");
const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "webkit"].includes(engine));
const launcher = createRequire(resolve(process.env.PLAYWRIGHT_FROM ?? ".", "package.json"))("playwright-core")[engine];
const out = process.env.SHOTS;
if (out) await mkdir(out, { recursive: true });
const site = await browserPreview();
const dir = await mkdtemp(join(tmpdir(), "etude-sync-ui-"));
const users = [];
const errors = [];
const email = "offline@example.test";
const phrase = randomUUID();
let server;
let cloudContext;
let origin;
const button = (p, name) => p.getByRole("button", { name, exact: true });
async function open(width, height, device) {
  const context = await launcher.launchPersistentContext(join(dir, device), {
    executablePath: engine === "chromium" ? process.env.CHROMIUM ?? "/usr/bin/chromium" : undefined,
    viewport: { width, height }, isMobile: width < 1000, hasTouch: width < 1000, locale: "en-US", reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  users.push(context);
  await context.route(/^https?:/, (r) => [site.origin, origin].includes(new URL(r.request().url()).origin) ? r.continue() : r.abort());
  const p = context.pages()[0] ?? await context.newPage();
  p.setDefaultTimeout(9000);
  p.on("pageerror", (e) => errors.push(e.name));
  return p;
}
async function activate(locator) {
  if (locator.page().viewportSize().width < 1000) await locator.tap();
  else await locator.click();
}
try {
  const cfg = loadConfig({ ETUDE_CLOUD_DATA_DIR: dir, ETUDE_CLOUD_MAILER: "file", ETUDE_CLOUD_PROVIDERS: "fake",
    ETUDE_CLOUD_BILLING: "off", ETUDE_CLOUD_MARKET: "off", ETUDE_CLOUD_ORIGINS: site.origin });
  cloudContext = createContext(cfg);
  const app = createApp(cloudContext);
  server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  await once(server, "listening");
  origin = "http://127.0.0.1:" + server.address().port;
  async function login(p, first) {
    await p.goto(site.origin + "/settings#sync");
    await activate(button(p, "Other sync options"));
    const destination = p.locator('input[autocomplete="url"]:visible');
    await destination.fill(origin);
    const form = destination.locator("xpath=ancestor::form");
    await form.locator('input[type=email]').fill(email);
    const outbox = join(dir, "outbox");
    const old = await readdir(outbox).catch(() => []);
    await activate(button(form, "Send code"));
    const code = p.locator('input[autocomplete="one-time-code"]:visible');
    await code.waitFor();
    const added = (await readdir(outbox)).filter((name) => !old.includes(name));
    const letters = await Promise.all(added.map(async (name) => JSON.parse(await readFile(join(outbox, name), "utf8"))));
    const letter = letters.find((m) => m.to === email && m.meta.kind === "magic_link");
    assert.ok(letter);
    await code.fill(letter.meta.code);
    await activate(button(code.locator("xpath=ancestor::form"), "Verify"));
    const passwords = p.locator('input[type=password]:visible');
    await passwords.first().fill(phrase);
    if (first) await passwords.nth(1).fill(phrase);
    await activate(button(p, first ? "Start syncing" : "Unlock"));
    if (first) {
      await activate(p.getByText("I've saved this key somewhere safe.", { exact: true }));
      await activate(button(p, "Continue"));
    }
    await runSync(p);
  }
  async function runSync(p) {
    const go = button(p, "Sync now");
    await activate(go);
    await p.waitForFunction(() => Array.from(document.querySelectorAll("button")).some(b => b.innerText.trim() === "Sync now" && !b.disabled));
    await waitForResult(p, async () => {
      const state = await (await window.__etudeCore.fetch("/api/sync/status")).json();
      return state.unlocked && !!state.lastSync && !state.error;
    }, undefined, "unlocked sync status");
    console.log(engine, p.viewportSize().width, "sync finished");
  }
  const p = await open(1440, 900, "one");
  await populate(p, site.origin);
  await login(p, true);
  const q = await open(390, 844, "two");
  await login(q, false);
  await q.goto(site.origin + "/browse");
  await q.locator('[data-item-row][data-id="qa-card-0"]').waitFor();
  console.log("second profile received original card");
  const row = (page) => page.locator('[data-item-row][data-id="qa-card-0"]');
  const editor = (page) => page.locator(".item-inspector:visible");
  const answer = (page) => editor(page).locator("[contenteditable=true]:visible").nth(1);
  const draft = "São Paulo · 日本語";
  const saved = async (page, value) => waitForResult(page, async (expected) => {
    const response = await window.__etudeCore.fetch("/api/items/qa-card-0");
    return response.ok && (await response.json()).fields.back === expected;
  }, value, "saved answer");
  await activate(row(q));
  assert.equal(await answer(q).innerText(), "3");
  await q.context().setOffline(true);
  await q.waitForFunction(() => !navigator.onLine);
  await activate(answer(q));
  await q.keyboard.press("Control+a");
  await q.keyboard.insertText(draft);
  await activate(button(editor(q), "Save"));
  await editor(q).locator("[data-savebar][inert]").waitFor({ state: "attached" });
  await saved(q, draft);
  await saved(p, "3");
  console.log("edit saved only in offline profile");
  await answer(q).scrollIntoViewIfNeeded();
  if (out) await q.screenshot({ path: join(out, "offline.png") });
  await q.context().setOffline(false);
  await q.waitForFunction(() => navigator.onLine);
  if (process.env.SYNC_MANUAL === "1") {
    await q.goto(site.origin + "/settings#sync");
    await runSync(q);
    await runSync(p);
    await saved(p, draft);
  } else {
    // The Web app checks the server every 30 s while visible.
    const start = Date.now();
    for (;;) {
      const value = await p.evaluate(async () => (await (await window.__etudeCore.fetch("/api/items/qa-card-0")).json()).fields.back);
      if (value === draft) break;
      assert.ok(Date.now() - start < 48000, "automatic sync did not converge in 48 seconds");
      await delay(500);
    }
    console.log(engine, "automatic sync after reconnect", Date.now() - start, "ms");
  }
  await p.goto(site.origin + "/browse");
  await activate(row(p));
  assert.equal(await answer(p).innerText(), draft);
  if (out) await p.screenshot({ path: join(out, "received.png") });
  console.log(engine, "offline change visible in first profile");

  // Sync while both editors stay open with unsaved drafts.
  await q.goto(site.origin + "/browse");
  await activate(row(q));
  const question = (page) => editor(page).locator("[contenteditable=true]:visible").first();
  async function edit(target, value) {
    await activate(target);
    await target.press("Control+a");
    await target.page().keyboard.insertText(value);
    await editor(target.page()).locator("[data-savebar]:not([inert])").waitFor();
    assert.equal(await target.innerText(), value);
  }
  async function save(page) {
    await activate(button(editor(page), "Save"));
    await editor(page).locator("[data-savebar][inert]").waitFor({ state: "attached" });
  }
  const current = (page) => page.evaluate(async () =>
    (await (await window.__etudeCore.fetch("/api/items/qa-card-0")).json()).fields);
  async function sync(...pages) {
    for (const page of pages) {
      const ok = await page.evaluate(async () => (await window.__etudeCore.fetch("/api/sync/now", {
        method: "POST", body: "{}", headers: { "Content-Type": "application/json" },
      })).ok);
      assert.ok(ok);
    }
  }
  await edit(answer(q), "Revised answer");
  await edit(question(p), "Revised question");
  await save(p);
  await sync(p, q);
  assert.equal((await current(q)).front, "Revised question");
  await save(q);
  await q.reload();
  assert.equal(await question(q).innerText(), "Revised question");
  assert.equal(await answer(q).innerText(), "Revised answer");
  if (out) await q.screenshot({ path: join(out, "reloaded.png") });
  assert.deepEqual(await current(q), { front: "Revised question", back: "Revised answer" });
  await sync(q, p);
  assert.deepEqual(await current(q), await current(p));
  await p.reload();
  assert.equal(await answer(p).innerText(), "Revised answer");
  console.log(engine, "concurrent edits survived reload and sync");

  await edit(answer(q), "Unsaved on phone");
  await edit(answer(p), "Already saved on desktop");
  await save(p);
  await sync(p, q);
  await saved(q, "Already saved on desktop");
  const conflict = q.getByRole("alertdialog");
  await activate(button(editor(q), "Save"));
  await conflict.getByText("This changed somewhere else. Reload and try again.").waitFor();
  if (out) await q.screenshot({ path: join(out, "conflict.png") });
  await activate(button(conflict, "Keep editing"));
  await conflict.waitFor({ state: "hidden" });
  assert.equal(await answer(q).innerText(), "Unsaved on phone");
  await saved(q, "Already saved on desktop");
  await activate(button(editor(q), "Save"));
  await activate(button(conflict, "Discard"));
  await q.waitForFunction(() => document.querySelector('[data-field=back] [contenteditable=true]')?.innerText === "Already saved on desktop");
  await saved(q, "Already saved on desktop");
  console.log(engine, "same field conflict preserved both versions until explicit discard");

  // Let the app pull on reconnect. A direct POST bypasses the UI refresh that
  // used to remount the deck sheet and erase the text still being typed.
  for (const [receiver, writer, surface] of [[q, p, "deck"], [p, q, "browse"]]) {
    if (surface === "deck") {
      await receiver.goto(site.origin + "/deck?name=" + encodeURIComponent("QA & Notes"));
      await activate(receiver.getByRole("tab", { name: "Cards", exact: true }));
      await activate(receiver.getByText(/^Revised question/).first());
    } else {
      await receiver.reload();
    }
    const preview = editor(receiver).frameLocator(".browse-flip iframe").first();
    async function receiveQuestion(text) {
      await offline(receiver, true);
      await edit(question(writer), text);
      await save(writer);
      await sync(writer);
      await offline(receiver, false);
      await receiver.waitForFunction((expected) =>
        document.querySelector(".item-inspector [data-field=front] [contenteditable=true]")?.innerText === expected,
        text, { timeout: 45000 });
      await preview.getByText(text, { exact: true }).first().waitFor();
    }
    await preview.getByText(await question(receiver).innerText(), { exact: true }).first().waitFor();
    await receiveQuestion("New question in " + surface);
    if (out) await receiver.screenshot({ path: join(out, surface + "-clean.png") });
    console.log(engine, surface, "clean editor and preview updated");
    const local = "Unsaved in " + surface;
    const remote = "Question updated while editing in " + surface;
    await edit(answer(receiver), local);
    if (out) await receiver.screenshot({ path: join(out, surface + "-draft.png") });
    await receiveQuestion(remote);
    assert.equal(await answer(receiver).innerText(), local);
    if (out) await receiver.screenshot({ path: join(out, surface + "-received.png") });
    await save(receiver);
    await sync(receiver, writer);
    const expected = { front: remote, back: local };
    assert.deepEqual(await current(writer), expected);
    await receiver.reload();
    assert.equal(await question(receiver).innerText(), remote);
    assert.equal(await answer(receiver).innerText(), local);
    console.log(engine, surface, "draft survived automatic sync, save, return sync and reload");
  }

  // With both edits already saved offline, sync merges independent fields.
  // Two writes to the same field converge on one of the committed values.
  async function offline(page, value) {
    await page.context().setOffline(value);
    await page.waitForFunction((expected) => navigator.onLine === expected, !value);
  }
  for (const same of [false, true]) {
    await Promise.all([p.reload(), q.reload()]);
    await answer(p).waitFor();
    await answer(q).waitFor();
    const start = await current(p);
    assert.deepEqual(start, await current(q));
    await Promise.all([offline(p, true), offline(q, true)]);
    await edit(same ? answer(p) : question(p), same ? "Answer on desktop" : "Offline front");
    await save(p);
    await edit(answer(q), same ? "Answer on phone" : "Offline back");
    await save(q);
    const left = await current(p);
    const right = await current(q);
    assert.equal(left.back, same ? "Answer on desktop" : start.back);
    assert.equal(left.front, same ? start.front : "Offline front");
    assert.equal(right.front, start.front);
    assert.equal(right.back, same ? "Answer on phone" : "Offline back");
    await offline(p, false);
    await offline(q, false);
    await sync(p, q);
    await sync(q, p);
    await Promise.all([p.reload(), q.reload()]);
    const result = await current(p);
    assert.deepEqual(result, await current(q));
    for (const page of [p, q]) {
      assert.equal(await question(page).innerText(), result.front);
      assert.equal(await answer(page).innerText(), result.back);
      if (out) await page.screenshot({ path: join(out, (same ? "same-" : "independent-") + page.viewportSize().width + ".png") });
    }
    if (same) {
      assert.equal(result.front, start.front);
      assert.ok([left.back, right.back].includes(result.back));
    } else {
      assert.deepEqual(result, { front: "Offline front", back: "Offline back" });
    }
    console.log(engine, same ? "offline same field converged" : "offline independent edits preserved", result);
  }
  assert.deepEqual(errors, []);
} finally {
  await Promise.all(users.map((u) => u.close()));
  if (server) await new Promise((resolve) => server.close(resolve));
  cloudContext?.db.close();
  await site.close();
  await rm(dir, { recursive: true, force: true });
}
