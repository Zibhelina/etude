import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { appMenuDataHome, desktopEntry, syncAppMenuEntry } from "../desktop/app-menu.ts";

test("AppImage finds the launcher and icon in the XDG data directory", () => {
  const home = join(tmpdir(), "test-home");
  const custom = join(tmpdir(), "Custom data");
  assert.equal(appMenuDataHome(home, custom), custom);
  for (const invalid of [undefined, "", "relative/path"]) {
    assert.equal(appMenuDataHome(home, invalid), join(home, ".local", "share"));
  }
});

test("AppImage refreshes a changed or missing icon even when the launcher stays the same", (t) => {
  const root = mkdtempSync(join(tmpdir(), "etude-menu-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const share = join(root, "share");
  const source = join(root, "web", "dist", "icon-512.png");
  const icon = join(share, "icons", "hicolor", "512x512", "apps", "etude-desktop.png");
  const entry = desktopEntry(share);
  const sync = () => syncAppMenuEntry(share, "/Etude.AppImage", root);
  mkdirSync(join(root, "web", "dist"), { recursive: true });
  writeFileSync(source, "old");
  sync();
  assert.equal(readFileSync(icon, "utf8"), "old");
  utimesSync(entry, 1000000000, 1000000000);
  const entryTime = statSync(entry).mtimeMs;
  writeFileSync(source, "new");
  sync();
  assert.equal(readFileSync(icon, "utf8"), "new");
  assert.equal(statSync(entry).mtimeMs, entryTime);
  rmSync(icon);
  sync();
  assert.equal(readFileSync(icon, "utf8"), "new");
  utimesSync(icon, 1000000000, 1000000000);
  const iconTime = statSync(icon).mtimeMs;
  sync();
  assert.equal(statSync(icon).mtimeMs, iconTime);
  syncAppMenuEntry(share, "/moved/Etude.AppImage", root);
  assert.ok(readFileSync(entry, "utf8").includes('Exec="/moved/Etude.AppImage" %U'));
});
