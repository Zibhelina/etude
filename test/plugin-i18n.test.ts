import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PERMISSION_LABELS, STATIC_PERMISSIONS, describePermission } from "../src/core/plugins.ts";
import { createTranslator, type MessageCatalog } from "../src/i18n/index.ts";
import { bundledPluginDescription, pluginPermissionLabel } from "../web/src/lib/plugin-labels.ts";

const catalog = JSON.parse(readFileSync(new URL("../i18n/locales/en.json", import.meta.url), "utf8")) as MessageCatalog;
const en = createTranslator({ locale: "en", catalog });
const pseudo = createTranslator({ locale: "en-XA", catalog });

test("plugin permission labels follow the UI locale while IDs and unknown labels stay intact", () => {
  for (const permission of STATIC_PERMISSIONS) {
    assert.equal(pluginPermissionLabel(permission, "wrong fallback", en), PERMISSION_LABELS[permission]);
    assert.match(pluginPermissionLabel(permission, "wrong fallback", pseudo), /^\[/);
  }
  assert.ok(pluginPermissionLabel("ui.commands", undefined, pseudo).includes("Ctrl/⌘K"));
  assert.equal(en("settings.plugins.installedToastDetail", { shortcut: "Ctrl/⌘K" }), "Open it from Ctrl/⌘K or the right-click menu.");
  assert.ok(pseudo("settings.plugins.installedToastDetail", { shortcut: "Ctrl/⌘K" }).includes("Ctrl/⌘K"));
  assert.equal(pluginPermissionLabel("net:example.com", undefined, en), describePermission("net:example.com"));
  assert.match(pluginPermissionLabel("net:example.com", undefined, pseudo), /^\[.*example\.com/);
  assert.equal(pluginPermissionLabel("future.permission", "Server description", pseudo), "Server description");
  assert.equal(pluginPermissionLabel("net:<unsafe>", undefined, pseudo), "net:<unsafe>");
});

test("only the unmodified bundled example description is localized", () => {
  const manifest = JSON.parse(readFileSync(new URL("../examples/plugins/pomodoro/plugin.json", import.meta.url), "utf8"));
  assert.equal(bundledPluginDescription(manifest, true, en), manifest.description);
  assert.match(bundledPluginDescription(manifest, true, pseudo), /^\[/);
  assert.ok(bundledPluginDescription(manifest, true, pseudo).includes("Ctrl/⌘K"));
  assert.equal(bundledPluginDescription(manifest, false, pseudo), manifest.description);
  assert.equal(bundledPluginDescription({ ...manifest, description: "Custom text" }, true, pseudo), "Custom text");
  assert.equal(bundledPluginDescription({ ...manifest, id: "another" }, true, pseudo), manifest.description);
});
