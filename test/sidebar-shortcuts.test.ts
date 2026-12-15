import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { sidebarShortcuts } from "../web/src/components/agent/sidebar-shortcuts.ts";

const routes = {
  notebook: ["/notes"],
  decks: ["/", "/deck", "/browse", "/stats", "/types", "/types/basic", "/home"],
  study: ["/study", "/watch"],
  agenda: ["/agenda", "/calendar"],
  home: ["/start"],
  market: ["/market"],
  general: ["/settings", "/course", "/plugin/foo/bar", "/more", "/unknown"],
};

for (const [context, paths] of Object.entries(routes)) {
  test(`Ask sidebar routes for ${context}`, () => {
    for (const path of paths) {
      const shortcuts = sidebarShortcuts(path);
      assert.equal(shortcuts.context, context, path);
      assert.equal(shortcuts.items.length, 4);
      assert.equal(new Set(shortcuts.items.map(item => item.key)).size, 4);
    }
  });
}

test("Ask sidebar shortcuts have translations and button descriptions", () => {
  const keys = new Set(Object.values(routes).flatMap(([path]) => sidebarShortcuts(path).items.map(item => item.key)));
  const dir = new URL("../i18n/locales/", import.meta.url);
  const files = readdirSync(dir).filter(file => /^[^.]+\.json$/.test(file));
  assert.equal(files.length, 18);
  for (const file of [...files, "en.context.json"]) {
    const locale = JSON.parse(readFileSync(new URL(file, dir), "utf8"));
    for (const key of keys) {
      const value = file === "en.context.json" ? locale[key]?.description : locale[key];
      assert.ok(typeof value === "string" && value.trim(), `${file} missing ${key}`);
    }
  }
});
