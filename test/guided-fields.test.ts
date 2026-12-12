import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";

// Import the web validator in Node without the browser locale loader. Return message
// IDs so the checks don't depend on the local machine's language or wording.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/i18n") return { shortCircuit: true, url: "data:text/javascript,export const t = key => key" };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith("/type.json")) return { shortCircuit: true, format: "module", source: `export default ${readFileSync(new URL(url), "utf8")}` };
    return next(url, context);
  },
});
const modulePath = "../web/src/lib/guided-fields.ts";
const { guidedKind, fieldProblem } = await import(modulePath);
hooks.deregister();
const stock = (name: string) => ({ ...JSON.parse(readFileSync(new URL(`../types/${name}/type.json`, import.meta.url), "utf8")), builtin: true });
const error = (name: string, fields: Record<string, unknown>) => fieldProblem(stock(name), fields)?.name ?? null;

test("guided fields require the original schema, grader kind and built-in flag", () => {
  for (const name of ["basic", "cloze", "mcq", "typed", "occlusion"]) {
    const type = stock(name);
    assert.equal(guidedKind(type), name);
    assert.equal(guidedKind({ ...type, builtin: false }), null);
    assert.equal(guidedKind({ ...type, grader: { kind: "ai" } }), null);
    assert.equal(guidedKind({ ...type, fields: [...type.fields, { name: "other", kind: "text" }] }), null);
    type.fields[0].label = "Edited";
    assert.equal(guidedKind(type), null);
  }
  assert.equal(guidedKind(stock("match")), null);
});

test("Basic validates in reading order, accepts media and delegates generators to the sandbox", () => {
  assert.equal(error("basic", { front: " \n " }), "front");
  assert.equal(error("basic", { front: "Q", back: "\t" }), "back");
  assert.equal(error("basic", { front: "![](/media/files/q.png)", back: "![](/media/files/a.png)" }), null);
  assert.equal(error("basic", { generator: "return {front: 'Q', back: 'A'}" }), null);
  assert.equal(error("basic", { generator: " " }), "generator");
});

test("typed answers and blanks cannot be empty or impossible to check", () => {
  for (const answers of [[], [" "], ["cat", ""], [false]]) assert.equal(error("typed", { prompt: "Q", answers }), "answers");
  assert.equal(error("typed", { prompt: "Q", answers: ["["], match: "regex" }), "answers");
  assert.equal(error("typed", { prompt: "Q", answers: ["cat", "kitten"], match: "exact" }), null);
  for (const text of ["none", "{{}}", "{{ | ::hint}}", "{{ok}} {{ ::no}}", "{{open"]) assert.equal(error("cloze", { text }), "text");
  assert.equal(error("cloze", { text: "{{80|eighty::number}} {{more}}" }), null);
});

test("multiple choice requires filled options and a possible selection, including implicit multi-select", () => {
  const a = { text: "A", correct: true, why: "first" };
  const b = { text: "B" };
  for (const options of [[a], [b, b], [a, { text: "  " }], [a, null]]) assert.equal(error("mcq", { prompt: "Q", options }), "options");
  assert.equal(error("mcq", { prompt: "Q", options: [a, b] }), null);
  const options = [a, { ...b, correct: true }];
  assert.equal(error("mcq", { prompt: "Q", options, multiple: false }), "options");
  assert.equal(error("mcq", { prompt: "Q", options }), null);
  assert.equal(error("mcq", { prompt: "Q", options, multiple: true, shuffle: false }), null);
});

test("occlusion needs an image and normalized, uniquely identified covers; groups may repeat", () => {
  const box = { id: "b1", group: "g1", x: 0, y: 0, w: 0.4, h: 0.25 };
  const image = "/media/files/map.png";
  assert.equal(error("occlusion", {}), "image");
  for (const boxes of [[], [box, box], [{ ...box, x: 1 }], [{ ...box, h: 0 }]]) assert.equal(error("occlusion", { image, boxes }), "boxes");
  assert.equal(error("occlusion", { image, boxes: [box, { ...box, x: 0.5, id: "b2" }] }), null);
});

test("edited schemas use their own required fields, including false, zero and defaults", () => {
  const type = { ...stock("typed"), fields: [
    { name: "flag", kind: "boolean", required: true, default: false },
    { name: "count", kind: "number", required: true },
    { name: "solution", kind: "markdown", required: true, private: true },
  ] };
  assert.equal(fieldProblem(type, { count: 0 })?.name, "solution");
  assert.equal(fieldProblem(type, { count: 0, solution: "ok" }), null);
  assert.equal(fieldProblem(type, { count: "0", solution: "ok" })?.name, "count");
});
