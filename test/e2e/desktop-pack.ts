// Run after npm run build on Linux with the desktop dependencies installed.
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { Etude } from "../../src/core/engine.ts";

const { _electron } = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"))("playwright-core");
const worktree = resolve(import.meta.dirname, "../..");
// The Electron package installs its runtime on first use after a clean npm ci.
const executablePath = createRequire(join(worktree, "desktop/package.json"))("electron");
const scratch = mkdtempSync(join(tmpdir(), "desktop-pack-"));
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const image = readFileSync(join(worktree, "web/public/apple-touch-icon.png"));
const errors: string[] = [];

async function launch(profile: string, action: (page: any, app: any) => Promise<void>) {
  const home = join(scratch, profile);
  mkdirSync(home, { recursive: true });
  const port = await new Promise<number>((done, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });
  const engine = await Etude.open(join(home, "etude.db"), { home });
  try {
    engine.updateSettings({ onboarding: { ...engine.settings().onboarding, done: true } });
    if (profile === "source") {
      const { url } = engine.storeMedia("picture.png", image);
      engine.createItem({ id: "picture", deck: "Media", type: "basic", fields: { front: "Which app?\n\n![Logo](" + url + ")", back: "Etude" } });
    }
  } finally {
    engine.close();
  }
  const env = { PATH: process.env.PATH, HOME:home, ETUDE_HOME: home, ETUDE_PORT: String(port), ETUDE_TELEMETRY: "0",
    XDG_CONFIG_HOME: join(home, "config"), LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" } as Record<string, string>;
  const app = await _electron.launch({
    executablePath,
    args: ["--ozone-platform=headless", join(worktree, "desktop")], env, cwd: join(worktree, "desktop"),
  });
  try {
    const page = await app.firstWindow();
    page.on("pageerror", (e: Error) => errors.push(e.message));
    page.setDefaultTimeout(12000);
    await page.waitForURL((url: URL) => url.hostname === "127.0.0.1" && !url.searchParams.has("token"), { timeout: 25000 });
    await page.evaluate(() => { localStorage.setItem("etude.winter.greetingSeen2026", "1"); });
    await app.evaluate(({ BrowserWindow }: any) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1400, height: 900 }));
    await page.locator("main").first().waitFor();
    const greeting = page.locator(".winter-greeting-dialog");
    if (await greeting.isVisible().catch(() => false)) {
      await page.keyboard.press("Escape");
      await greeting.waitFor({ state: "hidden" });
    }
    try {
      await action(page, app);
    } finally {
      if (shots) await page.screenshot({ path: join(shots, profile + ".png") });
    }
  } finally {
    await app.close();
  }
}

const navigate = (page: any, path: string) => page.evaluate((to: string) => {
  history.pushState(null, "", to);
  dispatchEvent(new PopStateEvent("popstate"));
}, path);

try {
  const file = join(scratch, "Media.pack.json");
  await launch("source", async (page, app) => {
    await navigate(page, "/deck?name=Media");
    await page.getByRole("tab", { name: "Manage" }).click();
    // Electron owns the save dialog. Choose a path inside the scratch directory.
    await app.evaluate(({ BrowserWindow }: any, path: string) => {
      const session = BrowserWindow.getAllWindows()[0].webContents.session;
      session.once("will-download", (_event: unknown, item: any) => {
        item.setSavePath(path);
        item.once("done", (_event: unknown, state: string) => { (globalThis as any).packSaved = state; });
      });
    }, file);
    await page.getByRole("link", { name: "Download", exact: true }).click();
    let result;
    for (let i = 0; !result && i < 100; i++) {
      await new Promise((done) => setTimeout(done, 100));
      result = await app.evaluate(() => (globalThis as any).packSaved);
    }
    assert.equal(result, "completed");
    const pack = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(pack.items.length, 1);
    assert.deepEqual(Object.values(pack.mediaFiles), [image.toString("base64")]);
    console.log("Desktop downloaded one card and the original PNG");
  });
  await launch("destination", async (page, app) => {
    await navigate(page, "/?library=1");
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: /^Import( file)?$/ }).first().click(),
    ]);
    await chooser.setFiles(file);
    await page.getByText("Media", { exact: true }).first().waitFor();
    await navigate(page, "/browse");
    const row = page.locator('[data-item-row][data-id="picture"]');
    assert.equal(await row.locator(".browse-title").innerText(), "Which app? Logo");
    await row.click();
    await page.reload();
    const verifyImage = async () => {
      const img = page.frameLocator("iframe:visible").first().locator("img").first();
      await img.waitFor({ state: "attached" });
      await img.evaluate((el: HTMLImageElement) => el.decode());
      assert.equal(await img.evaluate((el: HTMLImageElement) => el.naturalWidth), image.readUInt32BE(16));
    };
    await verifyImage();
    console.log("Desktop imported the file in a fresh profile and rendered the PNG after reload");
    // Only interrupt the named child of this disposable Electron instance.
    const stopTestEngine = () => app.evaluate(({ app }: any) => {
      const engines = app.getAppMetrics().filter((m: any) => m.type === "Utility" && m.name === "Etude engine");
      if (engines.length !== 1 || !Number.isInteger(engines[0].pid) || engines[0].pid <= 1) {
        throw new Error("Expected exactly one test engine");
      }
      process.kill(engines[0].pid, "SIGKILL");
    });
    const checkRecovered = async (label: string) => {
      assert.equal(await row.locator(".browse-title").innerText(), "Which app? Logo");
      await row.click();
      await verifyImage();
      if (shots) await page.screenshot({ path: join(shots, label + ".png") });
      console.log(label, "saved card and PNG recovered");
    };
    const started = (url: URL) => url.hostname === "127.0.0.1" && !url.searchParams.has("token");
    await Promise.all([page.waitForURL("**/starting.html**"), stopTestEngine()]);
    await page.waitForURL((url: URL) => started(url) && url.pathname === "/browse", { timeout: 30000 });
    await checkRecovered("automatic");
    await stopTestEngine();
    await page.locator("#retry").waitFor();
    console.log("second interruption", await page.locator("#title").innerText());
    if (shots) await page.screenshot({ path: join(shots, "retry.png") });
    await page.locator("#retry").click();
    await page.waitForURL(started, { timeout: 30000 });
    await page.locator("main").first().waitFor();
    await navigate(page, "/browse");
    await checkRecovered("manual");
  });
  assert.deepEqual(errors, []);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
