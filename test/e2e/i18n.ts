// Locale switching and pseudolocalization in real browser windows, against a scratch collection.
// Run after `npm run build`: PLAYWRIGHT_FROM=/path/to/playwright node test/e2e/i18n.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Etude } from "../../src/core/engine.ts";

const root = resolve(import.meta.dirname, "../..");
const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? root, "package.json"));
const { chromium } = require("playwright-core");
const home = mkdtempSync(join(tmpdir(), "etude-i18n-e2e-"));
const db = join(home, "etude.db");
const e = await Etude.open(db, { home });
e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
e.close();
const freePort = () => new Promise<number>((done) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const port = (s.address() as { port: number }).port;
    s.close(() => done(port));
  });
});
const apiPort = await freePort();
const vitePort = await freePort();
const prod = `http://127.0.0.1:${apiPort}`;
const dev = `http://127.0.0.1:${vitePort}`;
const server = spawn(process.execPath, [join(root, "src/cli/main.ts"), "--db", db, "serve", "--port", String(apiPort)], { cwd: root, env: { ...process.env, ETUDE_HOME: home }, stdio: "ignore" });
const vite = spawn(join(root, "node_modules/.bin/vite"), ["--config", "web/vite.config.ts", "--host", "127.0.0.1", "--port", String(vitePort), "--strictPort"], { cwd: root, env: { ...process.env, ETUDE_PORT: String(apiPort) }, stdio: "ignore" });
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const ready = async (url: string) => {
  for (let i = 0; i < 100; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await sleep(100);
  }
  throw new Error(`server did not start: ${url}`);
};
let browser: any;
try {
  await Promise.all([ready(`${prod}/api/notes`), ready(`${dev}/api/notes`)]);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err: Error) => errors.push(err.message));

  await page.goto(`${dev}/settings?lang=en-XA`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1000); // The first Notes visit can open the built-in tutorial.
  await page.goto(`${dev}/settings?lang=en-XA`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-group="privacy"]').waitFor();
  assert.equal(await page.locator("html").getAttribute("data-pseudo"), "1");
  assert.match(await page.locator('[data-group="privacy"]').innerText(), /\[/);
  const pluginSection = page.locator('[data-group="plugins"]');
  await pluginSection.waitFor();
  await page.waitForFunction(() => document.querySelector('[data-group="plugins"]')?.textContent?.includes("Pomodoro"));
  const pluginText = await pluginSection.innerText();
  assert.ok(pluginText.includes("Pomodoro"));
  assert.ok(!pluginText.includes("A focus timer that floats over every screen"), "bundled example description is localized");
  assert.ok(!pluginText.includes("Show a floating panel over Etude"), "plugin permission description is localized");
  const reportTypes = await page.evaluate(async () => {
    const path = "/src/lib/api.ts";
    return (await import(path)).api.types();
  });
  const typed = reportTypes.find((type: any) => type.id === "typed");
  assert.ok(typed, "built-in typed type exists in the fixture");
  typed.name = "My typed card";
  typed.edited = true;
  await page.route("**/api/types", (route: any) => route.fulfill({ status: 200, json: reportTypes }));
  await page.route("**/api/cleanup", (route: any) => route.fulfill({ status: 200, json: {
    leftover: { cards: 4, reviewed: 0, reviews: 0, faces: [
      { type: "basic", typeName: "Basic", face: "old", cards: 1, reviews: 0 },
      { type: "typed", typeName: "My typed card", face: "old", cards: 1, reviews: 0 },
      { type: "custom", typeName: "My own type", face: "old", cards: 1, reviews: 0 },
      { type: "basic", typeName: "Stale custom name", face: "older", cards: 1, reviews: 0 },
    ] }, media: { count: 0, bytes: 0, files: [] },
  } }));
  await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; (await import(path)).setLocalePref("en"); });
  await page.waitForTimeout(100);
  await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; (await import(path)).setLocalePref("en-XA"); });
  const cleanup = page.locator("#cleanup");
  const checkLabel = await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; return (await import(path)).t("settings.cleanup.checkNow"); });
  await cleanup.getByRole("button", { name: checkLabel }).click();
  const translatedType = await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; return (await import(path)).t("editor.builtinType.basic.name"); });
  await cleanup.getByText(translatedType, { exact: true }).waitFor();
  for (const custom of ["My typed card", "My own type", "Stale custom name"]) assert.ok(await cleanup.getByText(custom, { exact: true }).count(), `${custom} remains unchanged`);
  const deleteLabel = await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; return (await import(path)).t("settings.common.delete"); });
  await cleanup.locator("li").filter({ hasText: translatedType }).getByRole("button", { name: deleteLabel }).click();
  const confirmation = page.getByRole("alertdialog");
  assert.ok((await confirmation.innerText()).includes(translatedType), "confirmation uses the localized type name");
  const cancelLabel = await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; return (await import(path)).t("settings.common.cancel"); });
  await confirmation.getByRole("button", { name: cancelLabel }).click();
  await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; (await import(path)).setLocalePref("en"); });
  await cleanup.getByText("Basic", { exact: true }).waitFor();
  await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; (await import(path)).setLocalePref("en-XA"); });
  await cleanup.getByText(translatedType, { exact: true }).waitFor();
  await page.unroute("**/api/types");
  await page.unroute("**/api/cleanup");
  const mappedError = await page.evaluate(async () => {
    const modulePath = "/src/lib/i18n.tsx";
    const i18n = await import(modulePath);
    return i18n.translateApiError("Your session expired; sign in again.", "unauthorized");
  });
  assert.match(mappedError, /^\[/, "known errors use the active translated catalog");
  let errorRequest = 0;
  await page.route("**/api/settings", (route: any) => route.fulfill({ status: 401, json: errorRequest++ === 0
    ? { error: { message: "Your session expired; sign in again.", code: "unauthorized" } }
    : { error: "A specific server error", code: "custom_error" } }));
  const apiErrors = await page.evaluate(async () => {
    const modulePath = "/src/lib/api.ts";
    const { api } = await import(modulePath);
    const fail = async () => { try { await api.settings(); return null; } catch (e: any) { return { message: e.message, code: e.code, status: e.status }; } };
    return [await fail(), await fail()];
  });
  assert.equal(apiErrors[0]?.code, "unauthorized");
  assert.equal(apiErrors[0]?.status, 401);
  assert.match(apiErrors[0]?.message ?? "", /^\[/, "known API errors are localized");
  assert.deepEqual(apiErrors[1], { message: "A specific server error", code: "custom_error", status: 401 });
  await page.unroute("**/api/settings");
  const agentFailures = [
    { error: { message: "Session expired.", code: "unauthorized" } },
    { error: "A specific upload failure", code: "custom_upload" },
    { error: "Consent needed", code: "ai_consent", provider: "Example AI" },
    { error: "Session expired.", code: "unauthorized" },
  ];
  await page.route("**/api/agent/**", (route: any) => {
    const url = route.request().url();
    const index = url.endsWith("/api/agent/models") ? 0 : url.includes("/conversations/test/attachments") ? 1 : url.endsWith("/conversations/test/messages") ? 2 : url.endsWith("/turns/test/events") ? 3 : -1;
    return index < 0 ? route.continue() : route.fulfill({ status: 401, json: agentFailures[index] });
  });
  const agentErrors = await page.evaluate(async () => {
    const path = "/src/lib/agent.ts";
    const { agentApi } = await import(path);
    const capture = async (fn: () => Promise<unknown>) => { try { await fn(); return null; } catch (e: any) { return { message: e.message, code: e.code, provider: e.provider }; } };
    return [
      await capture(() => agentApi.models()),
      await capture(() => agentApi.upload("test", new File(["x"], "test.txt"))),
      await capture(() => agentApi.send("test", { text: "test", attachments: [] }, () => {})),
      await capture(() => agentApi.follow("test", () => {})),
    ];
  });
  assert.match(agentErrors[0]?.message ?? "", /^\[/, "known agent API error is localized");
  assert.equal(agentErrors[0]?.code, "unauthorized");
  assert.deepEqual(agentErrors[1], { message: "A specific upload failure", code: "custom_upload", provider: undefined });
  assert.deepEqual(agentErrors[2], { message: "Consent needed", code: "ai_consent", provider: "Example AI" });
  assert.match(agentErrors[3]?.message ?? "", /^\[/, "stream reconnection errors are localized");
  await page.unroute("**/api/agent/**");
  await page.route("**/api/agent/profiles", (route: any) => route.fulfill({ status: 401, json: { error: { message: "Session expired.", code: "unauthorized" } } }));
  await page.route("**/api/account/market/stats", (route: any) => route.fulfill({ status: 429, json: { error: "Too many requests.", code: "rate_limited" } }));
  const otherClientErrors = await page.evaluate(async () => {
    const profilesPath = "/src/lib/agent-profiles.ts", marketPath = "/src/lib/market-social.ts";
    const { profilesApi } = await import(profilesPath);
    const { social } = await import(marketPath);
    const capture = async (fn: () => Promise<unknown>) => { try { await fn(); return null; } catch (e: any) { return { message: e.message, code: e.code, status: e.status }; } };
    return [await capture(() => profilesApi.load()), await capture(() => social.stats())];
  });
  assert.match(otherClientErrors[0]?.message ?? "", /^\[/, "agent profile errors are localized");
  assert.equal(otherClientErrors[0]?.code, "unauthorized");
  assert.match(otherClientErrors[1]?.message ?? "", /^\[/, "Market social errors are localized");
  assert.equal(otherClientErrors[1]?.code, "rate_limited");
  assert.equal(otherClientErrors[1]?.status, 429);
  await page.unroute("**/api/agent/profiles");
  await page.unroute("**/api/account/market/stats");
  await page.route("**/api/agent/profiles", (route: any) => route.fulfill({ status: 200, json: {} }));
  const invalidProfiles = await page.evaluate(async () => {
    const path = "/src/lib/agent-profiles.ts";
    try { await (await import(path)).profilesApi.load(); return ""; } catch (e: any) { return e.message as string; }
  });
  assert.match(invalidProfiles, /^\[/, "invalid profile response is localized");
  await page.unroute("**/api/agent/profiles");
  const keyStorageError = await page.evaluate(async () => {
    const path = "/src/lib/native.ts";
    try { await (await import(path)).saveLocalKey("UNUSED_TEST_KEY", ""); return ""; }
    catch (e: any) { return e.message as string; }
  });
  assert.match(keyStorageError, /^\[/, "desktop key-storage error is localized");
  assert.ok(keyStorageError.includes("~/.etude/.env"), "the storage path remains unchanged");
  const search = page.locator('input[type="search"]').filter({ visible: true }).first();
  await search.fill("privacy");
  await page.locator("[data-settings-results] button").first().waitFor();
  await page.locator("[data-settings-results] button").first().click();
  await page.waitForTimeout(200);
  assert.ok(await page.locator('[data-group="privacy"]').count());

  await page.locator("[data-banner-pill]").click();
  await page.locator("[data-banner-file]").setInputFiles({ name: "not-an-image.txt", mimeType: "text/plain", buffer: Buffer.from("not an image") });
  const bannerError = page.locator("[data-sonner-toast]").last();
  await bannerError.waitFor();
  assert.match(await bannerError.innerText(), /\[Çĥööšé å þîçţûŕé/);
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+j");
  const switcher = page.locator("[data-minimi-chat] [data-agent-switcher]").first();
  await switcher.waitFor();
  assert.match(await switcher.getAttribute("aria-label") ?? "", /^\[/, "agent switcher is accessible in the active locale");
  const profiles = await page.evaluate(async () => { const path = "/src/lib/agent-profiles.ts"; return (await import(path)).profilesApi.load(); });
  const unavailable = { ...profiles.profiles[0], id: "unavailable-test-agent", name: "Unavailable test agent", available: false, note: "Runs on the computer where it's set up", brain: { kind: "external", agent: "missing-test-agent" } };
  await page.route("**/api/agent/profiles", (route: any) => route.fulfill({ status: 200, json: { ...profiles, profiles: [...profiles.profiles, unavailable] } }));
  await page.evaluate(async () => { const path = "/src/lib/agent-profiles.ts"; await (await import(path)).profilesApi.load(); });
  await page.unroute("**/api/agent/profiles");
  await switcher.click();
  const unavailableRow = page.locator("[data-agent-switcher-list] [role=option]").filter({ hasText: "Unavailable test agent" });
  await unavailableRow.waitFor();
  assert.match(await unavailableRow.innerText(), /\[/, "unavailable profile note follows the active locale");
  assert.ok(!(await unavailableRow.innerText()).includes("Runs on the computer"));
  await page.keyboard.press("Escape");
  const effort = page.locator("[data-minimi-chat] [data-agent-control=effort]");
  await effort.waitFor();
  assert.match(await effort.innerText(), /^\[/, "model reasoning effort follows the active locale");
  await effort.click();
  const effortMenu = page.locator("[data-agent-control-list=effort]");
  await effortMenu.waitFor();
  assert.match(await effortMenu.innerText(), /\[/, "reasoning effort choices are localized");
  await effort.click();
  await page.route("**/api/agent/profiles", (route: any) => route.fulfill({ status: 200, json: { ...profiles, default: unavailable.id, profiles: [{ ...unavailable, banner: null }, ...profiles.profiles] } }));
  await page.evaluate(async () => { const path = "/src/lib/agent-profiles.ts"; await (await import(path)).profilesApi.load(); });
  await page.unroute("**/api/agent/profiles");
  await page.waitForFunction(() => document.querySelector("[data-minimi-chat] [data-agent-switcher]")?.textContent?.includes("Unavailable test agent"));
  const emptyAgent = page.locator("[data-minimi-chat] .mchat-log");
  await emptyAgent.waitFor();
  const expectedNote = await page.evaluate(async () => { const path = "/src/lib/i18n.tsx"; return (await import(path)).t("agent.profile.unavailableHere"); });
  assert.ok((await emptyAgent.innerText()).includes(expectedNote), "unavailable profile explanation is localized");
  await page.keyboard.press("Escape");

  // The sample collection includes a built-in Basic card; its type label must
  // be localized without changing identifiers for custom or edited types.
  await page.goto(`${dev}/study?lang=en-XA`, { waitUntil: "domcontentloaded" });
  await page.locator(".st-tag").first().waitFor();
  await page.waitForFunction(() => document.querySelector(".st-tag")?.textContent?.includes("["));
  const typeLabel = await page.locator(".st-tag").first().innerText();
  assert.ok((await page.locator(".st-eyebrow").first().innerText()).includes(typeLabel));

  await page.goto(`${dev}/browse?lang=en-XA`, { waitUntil: "domcontentloaded" });
  const firstRow = page.locator(".browse-tw tbody tr").first();
  await firstRow.waitFor();
  assert.match(await firstRow.innerText(), /åĝö/, "relative dates use the active locale");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => {
    const cell = document.querySelector(".browse-tw tbody tr td:nth-child(2)");
    return !!cell && cell.getBoundingClientRect().width >= 110;
  });
  const cardColumn = await firstRow.locator("td").nth(1).boundingBox();
  assert.ok(cardColumn && cardColumn.width >= 110, "card titles have room in a narrow window");
  assert.ok(await page.locator("[data-browse-count]").evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth), "card count is not truncated in a narrow window");
  const narrowContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US" });
  const narrowPage = await narrowContext.newPage();
  await narrowPage.goto(`${dev}/types?lang=en-XA`, { waitUntil: "domcontentloaded" });
  await narrowPage.waitForTimeout(1000);
  await narrowPage.goto(`${dev}/types?lang=en-XA`, { waitUntil: "domcontentloaded" });
  const bubble = narrowPage.locator(".types-bubble");
  await bubble.waitFor();
  const bubbleBox = await bubble.boundingBox();
  assert.ok(bubbleBox && bubbleBox.x + bubbleBox.width <= 390, "the expanded helper fits a narrow window");
  assert.ok(await bubble.evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth), "helper text does not overflow its bubble");
  await narrowContext.close();

  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US" });
  const phonePage = await phoneContext.newPage();
  await phonePage.goto(`${dev}/settings?device=phone&lang=en-XA`, { waitUntil: "domcontentloaded" });
  await phonePage.waitForTimeout(1000);
  await phonePage.goto(`${dev}/settings?device=phone&lang=en-XA`, { waitUntil: "domcontentloaded" });
  const phoneSettings = phonePage.locator('[data-settings-mode="phone"]');
  await phoneSettings.waitFor();
  assert.match(await phoneSettings.innerText(), /\[Šýšţéɱ/, "the built-in system theme is localized on the phone");
  await phoneContext.close();

  const englishContext = await browser.newContext({ locale: "en-US" });
  const englishPage = await englishContext.newPage();
  await englishPage.goto(`${dev}/settings?lang=en`, { waitUntil: "domcontentloaded" });
  const originalError = await englishPage.evaluate(async () => {
    const modulePath = "/src/lib/i18n.tsx";
    const i18n = await import(modulePath);
    return i18n.translateApiError("Your session expired; sign in again.", "unauthorized");
  });
  assert.equal(originalError, "Your session expired; sign in again.", "English keeps the original server message");
  await englishPage.route("**/api/settings", (route: any) => route.fulfill({ status: 401, json: { error: "Your session expired; sign in again.", code: "unauthorized" } }));
  const originalApiError = await englishPage.evaluate(async () => {
    const modulePath = "/src/lib/api.ts";
    const { api } = await import(modulePath);
    try { await api.settings(); return null; } catch (e: any) { return { message: e.message, code: e.code }; }
  });
  assert.deepEqual(originalApiError, { message: "Your session expired; sign in again.", code: "unauthorized" });
  await englishPage.route("**/api/agent/models", (route: any) => route.fulfill({ status: 401, json: { error: "Session expired.", code: "unauthorized" } }));
  const originalAgentError = await englishPage.evaluate(async () => {
    const path = "/src/lib/agent.ts";
    try { await (await import(path)).agentApi.models(); return null; } catch (e: any) { return { message: e.message, code: e.code }; }
  });
  assert.deepEqual(originalAgentError, { message: "Session expired.", code: "unauthorized" });
  await englishPage.route("**/api/agent/profiles", (route: any) => route.fulfill({ status: 401, json: { error: "Session expired.", code: "unauthorized" } }));
  await englishPage.route("**/api/account/market/stats", (route: any) => route.fulfill({ status: 400, json: { error: "Custom Market detail", code: "custom_market" } }));
  const englishClients = await englishPage.evaluate(async () => {
    const profilesPath = "/src/lib/agent-profiles.ts", marketPath = "/src/lib/market-social.ts";
    const capture = async (fn: () => Promise<unknown>) => { try { await fn(); return null; } catch (e: any) { return { message: e.message, code: e.code }; } };
    return [await capture(() => import(profilesPath).then((m) => m.profilesApi.load())), await capture(() => import(marketPath).then((m) => m.social.stats()))];
  });
  assert.deepEqual(englishClients, [{ message: "Session expired.", code: "unauthorized" }, { message: "Custom Market detail", code: "custom_market" }]);
  await englishContext.close();

  const prodContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
  const prodPage = await prodContext.newPage();
  await prodPage.goto(`${prod}/settings?lang=en-XA`, { waitUntil: "domcontentloaded" });
  await prodPage.waitForTimeout(1000);
  assert.equal(await prodPage.locator("html").getAttribute("data-pseudo"), null, "pseudolocalization is dev-only");
  assert.deepEqual(errors, []);
  console.log("ok: i18n dev pseudolocale, settings search, and production gating");
} finally {
  if (browser) await browser.close();
  vite.kill("SIGTERM");
  server.kill("SIGTERM");
}
