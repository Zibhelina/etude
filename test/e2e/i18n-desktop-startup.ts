// Desktop startup errors in a real unpackaged Electron app with an isolated, intentionally unbuilt copy.
// Run after npm install: PLAYWRIGHT_FROM=/path/to/playwright node test/e2e/i18n-desktop-startup.ts
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? root, "package.json"));
const { _electron } = require("playwright-core");
const scratch = mkdtempSync(join(tmpdir(), "etude-i18n-startup-"));
const appRoot = join(scratch, "app");
mkdirSync(appRoot);
cpSync(join(root, "desktop"), join(appRoot, "desktop"), { recursive: true, filter: (path) => !path.startsWith(join(root, "desktop", "node_modules")) });
for (const name of ["src", "i18n", "bin", "package.json", "node_modules"]) symlinkSync(join(root, name), join(appRoot, name));
symlinkSync(join(root, "desktop/node_modules"), join(appRoot, "desktop/node_modules"));
const env = { ...process.env, ETUDE_HOME: join(scratch, "collection"), XDG_CONFIG_HOME: join(scratch, "config"), LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" } as Record<string, string>;
delete env.ETUDE_DB;
delete env.ETUDE_REMOTE;
const app = await _electron.launch({
  executablePath: join(root, "desktop/node_modules/electron/dist/electron"),
  args: ["--ozone-platform=headless", join(appRoot, "desktop")],
  env,
  cwd: join(appRoot, "desktop"),
});
try {
  const page = await app.firstWindow();
  await page.locator("#retry").waitFor();
  assert.equal(await page.locator("#title").textContent(), "Etude couldn't start.");
  assert.match(await page.locator("#detail").textContent() ?? "", /The web app isn't built yet/);
  await page.evaluate(() => (window as any).etudeDesktop.locale.set("en-XA"));
  await page.locator("#retry").click();
  await page.waitForFunction(() => document.querySelector("#detail")?.textContent?.startsWith("["));
  assert.match(await page.locator("#title").textContent() ?? "", /^\[/);
  assert.match(await page.locator("#retry").textContent() ?? "", /^\[/);
  assert.match(await page.locator("#logs").textContent() ?? "", /^\[/);
  const detail = await page.locator("#detail").textContent() ?? "";
  assert.ok(detail.includes("`npm run build`"));
  assert.ok(detail.includes(appRoot));
  assert.equal(await page.locator("html").getAttribute("lang"), "en");
  console.log("ok: desktop startup error uses the saved locale and keeps diagnostic details");
} finally { await app.close(); }
