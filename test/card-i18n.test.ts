import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { applyCardI18n } from "../runtime/i18n.js";

test("card messages can reorder shortcut elements across language changes", () => {
  const dom = new JSDOM('<div id="root"><p data-i18n-slots="hint" data-i18n-fallback="Use {shortcut}.">Use <span data-i18n-slot="shortcut"><kbd>Alt</kbd>+<kbd>↑</kbd></span>.</p></div>');
  const root = dom.window.document.querySelector("#root")!;
  const p = root.querySelector("p")!;
  applyCardI18n(root, (_key: string, fallback: string) => fallback);
  assert.equal(p.textContent, "Use Alt+↑.");
  applyCardI18n(root, () => "{shortcut} depois <b>texto</b>");
  assert.equal(p.textContent, "Alt+↑ depois <b>texto</b>");
  assert.equal(p.querySelectorAll("kbd").length, 2);
  assert.equal(p.querySelector("b"), null);
  applyCardI18n(root, () => "Again {shortcut}!");
  assert.equal(p.textContent, "Again Alt+↑!");
});

test("built-in shortcut hints translate as whole messages without changing keys", () => {
  for (const type of ["code", "order"]) {
    const html = readFileSync(new URL(`../types/${type}/template.html`, import.meta.url), "utf8");
    const dom = new JSDOM(`<div id="root">${html}</div>`);
    const root = dom.window.document.querySelector("#root")!;
    const hints = [...root.querySelectorAll("[data-i18n-slots]")];
    assert.equal(hints.length, type === "code" ? 2 : 1);
    applyCardI18n(root, () => "Atalho {shortcut}");
    for (const hint of hints) {
      assert.match(hint.textContent ?? "", /^Atalho /);
      assert.ok(hint.querySelector("kbd"));
      assert.ok(!(hint.textContent ?? "").includes("{shortcut}"));
    }
  }
});
