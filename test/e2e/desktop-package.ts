// Run after desktop/build.ts with PLAYWRIGHT_FROM set to a playwright-core installation.
// DESKTOP_APP overrides the packaged executable, e.g. with a binary from a .deb.
// Set CUSTOM_DATA=1 on Linux to exercise AppImage updates outside ~/.local/share.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { freePort } from "../../desktop/find.ts";
import { Etude } from "../../src/core/engine.ts";

const { chromium } = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"))("playwright-core");
const linux = process.platform === "linux";
const mac = process.platform === "darwin";
const win = process.platform === "win32";
assert.ok(linux || mac || win);
const defaultApp = linux ? "Etude-linux-x86_64.AppImage"
  : win ? "win-unpacked/Etude.exe"
  : join(process.arch === "arm64" ? "mac-arm64" : "mac", "Etude.app", "Contents", "MacOS", "Etude");
const executable = resolve(process.env.DESKTOP_APP ?? join("desktop/dist/out", defaultApp));
const image = linux && executable.endsWith(".AppImage");
const custom = image && process.env.CUSTOM_DATA === "1";
const shots = process.env.SHOTS;
const home = mkdtempSync(join(tmpdir(), "etude-packaged-"));
const config = join(home, "config");
const profile = join(home, "Electron profile");
const share = custom ? join(home, "Custom data") : join(home, ".local/share");
const icon = join(share, "icons/hicolor/512x512/apps/etude-desktop.png");
const entry = join(share, "applications/etude-desktop.desktop");
const expected = image ? readFileSync("web/dist/icon-512.png") : undefined;
const errors: string[] = [];
const draft = "São Paulo · 日本語";
const env = {
  PATH: process.env.PATH, LANG: "en_US.UTF-8", HOME: home, XDG_CONFIG_HOME: config, TERM: "dumb",
  ...(win ? {
    SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec, USERPROFILE: home,
    LOCALAPPDATA: join(home, "Local"), APPDATA: join(home, "Roaming"), TEMP: home, TMP: home,
  } : {}),
  ...(custom ? { XDG_DATA_HOME: share } : {}),
  TMPDIR: home, ETUDE_HOME: home, ETUDE_TELEMETRY: "0", APPIMAGE_EXTRACT_AND_RUN: "1",
};

async function launch(again: boolean) {
  const args = [`--user-data-dir=${profile}`, "--remote-debugging-port=0", "--lang=en-US"];
  if (linux) args.push("--ozone-platform=headless");
  // Keep the disposable profile independent of the runner's interactive Keychain.
  if (mac) args.push("--use-mock-keychain");
  // Chromium writes the ephemeral port in this profile even for a GUI process without a console.
  const active = join(profile, "DevToolsActivePort");
  rmSync(active, { force: true, maxRetries: 10, retryDelay: 100 });
  const proc = spawn(executable, args, {
    cwd: home, env: { ...env, ETUDE_PORT: String(await freePort()) }, stdio: "ignore",
  });
  await once(proc, "spawn");
  const exit = once(proc, "exit");
  let browser;
  try {
    let port = 0;
    for (let i = 0; i < 300 && !port && proc.exitCode === null && !proc.signalCode; i++) {
      await delay(100);
      if (!existsSync(active)) continue;
      try {
        const parsed = Number(readFileSync(active, "utf8").split("\n")[0]);
        if (Number.isFinite(parsed) && parsed > 0) port = parsed;
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== "EBUSY" && code !== "EPERM" && code !== "ENOENT") throw err;
      }
    }
    assert.ok(port, "Packaged window failed to start");
    browser = await chromium.connectOverCDP("http://127.0.0.1:" + port, { noDefaults: true, timeout: 30000 });
    const context = browser.contexts()[0];
    const page = context.pages()[0] ?? await context.waitForEvent("page", { timeout: 30000 });
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e: Error) => errors.push(e.name));
    await page.waitForURL((url: URL) => url.hostname === "127.0.0.1" && !url.searchParams.has("token"), { timeout: 25000 });
    await page.evaluate(() => { localStorage.setItem("etude.winter.greetingSeen2026", "1"); });
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.locator("main").first().waitFor();
    const greeting = page.locator(".winter-greeting-dialog");
    if (await greeting.isVisible().catch(() => false)) {
      await page.keyboard.press("Escape");
      await greeting.waitFor({ state: "hidden" });
    }
    console.log(process.platform, "Opened packaged window", again ? "restart" : "initial");
    if (expected) {
      for (let i = 0; i < 30 && !expected.equals(readFileSync(icon)); i++) await delay(100);
      assert.ok(expected.equals(readFileSync(icon)), "Stale launcher icon");
      const desktop = readFileSync(entry, "utf8");
      assert.ok(desktop.includes("Icon=etude-desktop"));
      assert.ok(desktop.includes('Exec="' + executable + '" %U'));
      if (custom) assert.equal(readFileSync(join(home, ".local/share/applications/etude-desktop.desktop"), "utf8"), "left alone");
      console.log("Verified launcher and exact icon", custom ? "custom" : "default");
    }
    const sidebar = page.locator("[data-shell-sidebar]");
    if (shots && !again) await page.screenshot({ path: join(shots, "start.png") });
    await sidebar.getByRole("button", { name: "Decks", exact: true }).click();
    await page.locator('[data-flashcards-subpages] [data-flashcards-subpage="/browse"]').click();
    await page.locator('[data-item-row][data-id="qa-desktop"]').click();
    const editBtn = page.locator('#browse-inspector .bu-seg').getByRole("button", { name: "Edit", exact: true });
    await editBtn.waitFor();
    if (await editBtn.getAttribute("aria-pressed") !== "true") await editBtn.click();
    const editor = page.locator(".item-inspector:visible");
    const answer = editor.locator("[contenteditable=true]:visible").nth(1);
    assert.equal(await answer.innerText(), again ? draft : "Original");
    if (!again) {
      await answer.scrollIntoViewIfNeeded();
      await answer.click();
      await answer.press(mac ? "Meta+a" : "Control+a");
      await page.keyboard.insertText(draft);
      await editor.locator("[data-savebar]:not([inert])").waitFor();
      assert.equal(await answer.innerText(), draft);
      await editor.getByRole("button", { name: "Save", exact: true }).click();
      await editor.locator("[data-savebar][inert]").waitFor({ state: "attached" });
      assert.equal(await answer.innerText(), draft);
    }
    await answer.scrollIntoViewIfNeeded();
    if (shots) await page.screenshot({ path: join(shots, again ? "reopened.png" : "saved.png") });
    await page.close({ runBeforeUnload: true });
    const closed = await Promise.race([exit, delay(8500, null, { ref: false })]);
    assert.equal(closed?.[0], 0, "Application did not exit normally");
  } finally {
    // A failed edit can leave a native unsaved-changes dialog blocking normal quit.
    if (proc.pid && proc.exitCode === null && !proc.signalCode) {
      proc.kill("SIGKILL");
      await exit;
    }
    await browser?.close();
  }
}

try {
  if (shots) mkdirSync(shots, { recursive: true });
  mkdirSync(profile);
  // The Mac build runs outside /Applications. Decline moving it in this test profile.
  if (mac) writeFileSync(join(profile, "desktop.json"), JSON.stringify({ declined: ["applications"] }));
  const engine = await Etude.open(join(home, "etude.db"), { home });
  try {
    engine.updateSettings({ onboarding: { ...engine.settings().onboarding, done: true } });
    engine.createItem({ id: "qa-desktop", deck: "Desktop", type: "basic", fields: { front: "Desktop QA", back: "Original" } });
  } finally {
    engine.close();
  }
  if (image) {
    if (custom) {
      const other = join(home, ".local/share/applications/etude-desktop.desktop");
      mkdirSync(dirname(other), { recursive: true });
      writeFileSync(other, "left alone");
    }
    mkdirSync(dirname(icon), { recursive: true });
    mkdirSync(dirname(entry), { recursive: true });
    writeFileSync(icon, "stale");
    writeFileSync(entry, "[Desktop Entry]\nName=Etude\nExec=/old/Etude.AppImage\nIcon=etude-desktop\n");
  }
  await launch(false);
  if (image) writeFileSync(icon, "stale again");
  await launch(true);
  assert.deepEqual(errors, []);
  console.log("Verified saved answer after a full restart");
} finally {
  rmSync(home, { recursive: true, force: true, maxRetries: 4 });
}
