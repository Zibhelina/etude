import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { localizeMenuRoles } from "../desktop/menu-i18n.ts";
import { createTranslator, type MessageCatalog } from "../src/i18n/index.ts";

test("native menu roles keep their actions and English labels while other locales localize them", () => {
  const en = JSON.parse(readFileSync(new URL("../i18n/locales/en.json", import.meta.url), "utf8")) as MessageCatalog;
  const roles = ["editmenu", "undo", "redo", "cut", "copy", "paste", "pasteAndMatchStyle", "delete", "selectAll", "startSpeaking", "stopSpeaking", "windowmenu", "minimize", "zoom", "close", "front", "togglefullscreen", "toggleDevTools", "help", "services", "hide", "hideOthers", "unhide", "about", "quit"];
  const tree = { items: roles.map((role) => ({ role, label: `original ${role}` })) };
  const before = structuredClone(tree);
  localizeMenuRoles(tree, createTranslator({ locale: "en", catalog: en }), "en", false);
  assert.deepEqual(tree, before);
  const missing: string[] = [];
  const translate = createTranslator({ locale: "en-XA", catalog: en, fallbackCatalog: en });
  const tracked = (key: string) => { if (!(key in en)) missing.push(key); return translate(key); };
  localizeMenuRoles(tree, tracked, "en-XA", true);
  for (const [i, item] of tree.items.entries()) {
    assert.equal(item.role, roles[i]);
    assert.match(item.label, /^\[/, `role ${item.role} needs a catalog entry`);
    assert.ok(!item.label.includes("desktop.menu.role."), `role ${item.role} must not fall back to its key`);
  }
  const speech = { items: [{ label: "Speech", submenu: { items: [{ role: "startSpeaking", label: "Start Speaking" }] } }] };
  localizeMenuRoles(speech, tracked, "en-XA", true);
  assert.deepEqual(missing, []);
  assert.match(speech.items[0].label, /^\[/);
  assert.match(speech.items[0].submenu.items[0].label, /^\[/);
});
