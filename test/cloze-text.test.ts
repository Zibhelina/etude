import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeBlank, parseCloze, serializeBlank } from "../web/src/lib/cloze-text.ts";

const prepare = new Function("fields", readFileSync("types/cloze/prepare.js", "utf8"));
const grade = new Function("key", "answer", "std", readFileSync("types/cloze/grade.js", "utf8"));

test("multiple blanks produce one checked question, with only hints in the view", () => {
  const first = serializeBlank({ answers: ["80", "eighty"], hint: "port" });
  const last = serializeBlank({ answers: ["café"], hint: "" });
  const text = `HTTP: ${first}. Coffee: ${last}.`;
  assert.equal(text, "HTTP: {{80|eighty::port}}. Coffee: {{café}}.");
  const { view, key } = prepare({ text });
  assert.equal(view.text, "HTTP: ⟦0⟧. Coffee: ⟦1⟧.");
  assert.deepEqual(view.blanks.map((b: { hint: string }) => b.hint), ["port", ""]);
  assert.deepEqual(key.answers, [["80", "eighty"], ["café"]]);
  assert.equal(grade(key, ["eighty", "café"], { looseEqual: Object.is }).score, 1);
});

test("selection preserves Unicode, surrounding whitespace, Markdown, and another blank byte for byte", () => {
  const text = "🌕 **Moon**\r\n  Lua  {{ lune | moon :: satellite }}";
  const change = makeBlank(text, text.indexOf("  Lua"), text.indexOf("{{"))!;
  const result = text.slice(0, change.from) + change.insert + text.slice(change.to);
  assert.equal(result, "🌕 **Moon**\r\n  {{Lua}}  {{ lune | moon :: satellite }}");
  const [blank, untouched] = parseCloze(result)!;
  assert.equal(serializeBlank(untouched), result.slice(untouched.from, untouched.to));
  assert.equal(result.slice(0, blank.from) + blank.answers[0] + result.slice(blank.to), text);
});

test("adjacent blanks can be edited independently, including duplicate answers", () => {
  const text = "{{A}}{{A}}";
  const second = parseCloze(text)![1];
  assert.equal(text.slice(0, second.from) + serializeBlank({ ...second, hint: "letter" }), "{{A}}{{A::letter}}");
});

test("unrepresentable syntax stays in source, even next to a valid chip", () => {
  for (const raw of ["{{a", "a}}", "{{}}", "{{ }}", "{{x|}}", "{{x::}}", "{{x::y::z}}", "{{x\ny}}", "{{c1::Paris}}", "{{a {{nested}}}}", "{{{P(B)}}}", "\\{{literal}}"])
    assert.equal(parseCloze(`{{valid}} ${raw}`), null, raw);
  for (const answer of ["", "  ", "a|b", "a::b", "{x}", "a\nb", "a}}{{b", "a:"])
    assert.equal(serializeBlank({ answers: [answer], hint: "clue" }), null, answer);
  assert.equal(serializeBlank({ answers: ["a"], hint: "extra::field" }), null);
  assert.equal(makeBlank(" {{old}} ", 0, 9), null);
  assert.equal(makeBlank("a | b", 0, 5), null);
  assert.equal(makeBlank(" ", 0, 1), null);
});
