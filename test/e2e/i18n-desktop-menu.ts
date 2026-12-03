// Native menu labels and shortcuts across locale changes in a real Electron app.
// The real Electron app (desktop/) on a scratch collection, its own engine and its own app data, headless. Not part
// of `npm test`. Run after `npm run build` with playwright-core available.
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { Etude } from "../../src/core/engine.ts";
const require = createRequire(join(process.env.PLAYWRIGHT_FROM ?? process.cwd(), "package.json"));
const { _electron } = require("playwright-core");

const WT = resolve(import.meta.dirname, "../..");
const scratch = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "desktop-windows-"));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise<number>((r) => { const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as any).port; s.close(() => r(p)); }); });

const db = join(scratch, "etude.db");
const env = { ...process.env, ETUDE_HOME: scratch, ETUDE_PORT: String(port), XDG_CONFIG_HOME: join(scratch, "config"), LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" } as Record<string, string>;
delete env.ETUDE_DB;
{
  const e = await Etude.open(db, { home: scratch });
  e.updateSettings({ onboarding: { ...e.settings().onboarding, done: true } });
  e.close();
}

const app = await _electron.launch({
  executablePath: join(WT, "desktop/node_modules/electron/dist/electron"),
  args: ["--ozone-platform=headless", join(WT, "desktop")],
  env,
  cwd: join(WT, "desktop"),
});
try {
  const page = await app.firstWindow();
  for (let i = 0; i < 200 && !/127\.0\.0\.1/.test(page.url()); i++) await sleep(150);
  await page.waitForLoadState();
  const snapshot = () => app.evaluate(({ Menu }: any) => {
    const walk = (items: any[]): any[] => items.flatMap((x: any) => [
      ...(x.role ? [{ role: x.role.toLowerCase(), label: x.label, accelerator: x.accelerator ?? null }] : []),
      ...(x.submenu ? walk(x.submenu.items) : []),
    ]);
    return walk(Menu.getApplicationMenu()?.items ?? []);
  });
  const english = await snapshot();
  await page.evaluate(() => (window as any).etudeDesktop.locale.set("en-XA"));
  await page.waitForFunction(() => document.documentElement.dataset.pseudo === "1");
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.pseudo === "1");
  const pseudo = await snapshot();
  for (const role of ["editmenu", "undo", "redo", "cut", "copy", "paste", "selectall", "windowmenu", "minimize", "close", "quit", "togglefullscreen", "toggledevtools", "help", "about"]) {
    const items = pseudo.filter((item: any) => item.role === role);
    assert.ok(items.length, `missing role ${role}`);
    for (const item of items) assert.match(item.label, /^\[/, `${role} was not localized: ${item.label}`);
  }
  assert.deepEqual(pseudo.map((x: any) => [x.role, x.accelerator]), english.map((x: any) => [x.role, x.accelerator]), "native roles and keyboard shortcuts stay intact");
  await page.evaluate(() => (window as any).etudeDesktop.locale.set("en"));
  await page.waitForFunction(() => !document.documentElement.dataset.pseudo);
  assert.deepEqual(await snapshot(), english, "switching back restores the English native menus");
  console.log("ok: native desktop roles localize without changing their actions or shortcuts");
} finally { await app.close(); }
