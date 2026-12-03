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

test("parameterized card text, attributes, and rich answer slots update safely across locales", () => {
  const dom = new JSDOM(`<div id="root">
    <span data-i18n="count" data-i18n-fallback="Part {n}" data-i18n-params='{"n":2}'>Part 2</span>
    <input data-i18n-placeholder="prompt" data-i18n-placeholder-fallback="Name {count} boxes" data-i18n-params='{"count":2}' placeholder="Name 2 boxes">
    <p data-i18n-slots="answer" data-i18n-fallback="You wrote {answer}">You wrote <b data-i18n-slot="answer">&lt;script&gt;</b></p>
  </div>`);
  const root = dom.window.document.querySelector("#root")!;
  const translate = (key: string, fallback: string, params?: Record<string, number>) => {
    const template = ({ count: "Parte {n}", prompt: "Nomeie {count} caixas", answer: "{answer} você escreveu" } as Record<string, string>)[key] ?? fallback;
    return template.replace(/\{(n|count)\}/g, (_match, name) => String(params?.[name]));
  };
  applyCardI18n(root, translate);
  assert.equal(root.querySelector("span")!.textContent, "Parte 2");
  assert.equal(root.querySelector("input")!.placeholder, "Nomeie 2 caixas");
  assert.equal(root.querySelector("p")!.textContent, "<script> você escreveu");
  assert.equal(root.querySelector("p b")!.textContent, "<script>");
  assert.equal(root.querySelector("script"), null);
  applyCardI18n(root, (_key: string, fallback: string, params?: Record<string, number>) => fallback.replace(/\{(n|count)\}/g, (_match, name) => String(params?.[name])));
  assert.equal(root.querySelector("p")!.textContent, "You wrote <script>");
  assert.equal(root.querySelector("input")!.placeholder, "Name 2 boxes");
});

test("math help translates as one message while preserving and reordering code examples", () => {
  const html = readFileSync(new URL("../types/math/template.html", import.meta.url), "utf8");
  const dom = new JSDOM(`<div id="root">${html}</div>`);
  const root = dom.window.document.querySelector("#root")!;
  const help = root.querySelector('[data-i18n-slots="card.math.helpExamples"]')!;
  const original = help.textContent;
  const slots = [...help.querySelectorAll("code")].map((el) => el.textContent);
  assert.equal(slots.length, 8);
  applyCardI18n(root, (_key: string, fallback: string) => fallback);
  assert.equal(help.textContent, original);
  applyCardI18n(root, () => "{list}; {sine}; {pi}; {power}; {rootPlain}; {rootLatex}; {fractionPlain}; {fractionLatex}");
  assert.deepEqual([...help.querySelectorAll("code")].map((el) => el.textContent), slots.toReversed());
  applyCardI18n(root, (_key: string, fallback: string) => fallback);
  assert.equal(help.textContent, original);
});
