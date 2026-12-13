// JavaScript with tests runs here, in the sandbox. Everything else goes to the AI grader.
const lang = String(view.language || "").trim().toLowerCase();
const js = ["js", "javascript", "node", "mjs", "ecmascript"].includes(lang);
const tests = Array.isArray(key.tests) ? key.tests : [];
if (!js || !tests.length) return { defer: true };

const show = (v) => {
  if (v === undefined) return "undefined";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number" && !Number.isFinite(v)) return String(v);
  try {
    return JSON.stringify(v, (_, value) =>
      value === undefined || (typeof value === "number" && !Number.isFinite(value)) ? String(value) : value
    ) ?? String(v);
  } catch { return String(v); }
};
// JSON answers compare by value. Stringifying alone depends on key order and turns [NaN] into [null].
const same = (a, b) => {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b) || (Array.isArray(a) && a.length !== b.length)) return false;
  if (Object.prototype.toString.call(a) !== Object.prototype.toString.call(b)) return false;
  const keys = Object.keys(b);
  return Object.keys(a).length === keys.length && keys.every((k) => Object.hasOwn(a, k) && same(a[k], b[k]));
};

let run;
try {
  // Direct eval inside the answer's own scope sees its functions and variables.
  run = new Function(`"use strict";\n${answer}\n;return (__expr) => eval(__expr);`)();
} catch (e) {
  return { score: 0, feedback: `The code doesn't run: ${e?.message ?? show(e)}`, details: { tests: tests.map(([expr, expected]) => ({ expr, expected: show(expected), got: "not run", ok: false })) } };
}
const results = tests.map(([expr, expected]) => {
  try {
    const got = run(expr);
    return { expr, expected: show(expected), got: show(got), ok: same(got, expected) };
  } catch (e) {
    return { expr, expected: show(expected), got: e?.message != null ? `${e.name}: ${e.message}` : show(e), ok: false };
  }
});
const passed = results.filter((r) => r.ok).length;
const first = results.find((r) => !r.ok);
return {
  score: passed / results.length,
  feedback: first ? `${passed} of ${results.length} tests pass. First failure: \`${first.expr}\` should be \`${first.expected}\`, got \`${first.got}\`.` : `All ${results.length} tests pass.`,
  details: { tests: results },
};
