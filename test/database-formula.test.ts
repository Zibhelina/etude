import assert from "node:assert/strict";
import test from "node:test";
import { addProperty, addRow, editProperty, emptyDatabase } from "../src/core/database.ts";
import { evaluateFormula, parseFormula, renameFormulaProperty } from "../src/core/database-formula.ts";
import { queryDatabase } from "../src/core/database-query.ts";

const now = "2024-02-29T18:19:20.000Z";
const fields = new Map<string, unknown>([
  ["Points", 5], ["Missing", null], ["Ratings", [3, 5, 1, 3]], ["Tags", ["Art", "Music", "Art"]],
  ["Due", { start: "2024-03-01", end: "2024-03-02" }], ["Empty", []], ["Blank", ""],
]);
function check(cases: Record<string, unknown>) {
  for (const [source, value] of Object.entries(cases)) {
    assert.deepEqual(evaluateFormula(source, name => fields.get(name), now), { ok: true, value }, source);
  }
}
test("formula precedence, associativity, escaped literals and property dependencies", () => {
  check({
    "2 + 3 * 4 ^ 2 - 12 / 3 % 3": 49,
    "2 ^ 3 ^ 2": 512,
    "-2 ^ 2": -4,
    "(-2) ^ 2": 4,
    "2 ^ -2": 0.25,
    "2e2 + .25 + 3.": 203.25,
    "10 - 5 - 4": 1,
    "8 / 4 / 2": 1,
    "1 < 2 && 2 <= 2 && 9 >= 5 && 3 > 2 && 4 != 5 && 6 == 6": true,
    "true or false and false": true,
    "false || true && !false": true,
    "not false and not (1 > 3)": true,
    "false ? 4 : true ? 5 : 6": 5,
    "true ? false ? 2 : 4 : 6": 4,
    "null == null": true,
    'null == ""': false,
    '"1" != 1': true,
    '"total " + prop("Points")': "total 5",
    "prop('Points') + prop(\"Points\")": 10,
    [String.raw`"a\"b\\c\n\t\u2260"`]: 'a"b\\c\n\t≠',
    [String.raw`'it\'s a test'`]: "it's a test",
    ['"!" + "(" + ")"']: "!()",
  });
  const formula = parseFormula('prop("A") * (prop("B") + prop("A"))');
  assert.ok(formula.ok);
  assert.deepEqual(formula.dependencies, ["A", "B"]);
  assert.deepEqual(evaluateFormula(formula, name => name === "A" ? 2 : 5), { ok: true, value: 14 });
});
test("conditional forms evaluate only needed operands, with zero and false distinct from empty cells", () => {
  check({
    'if(true, "yes", 9/0)': "yes",
    "if(false, 1/0, 9)": 9,
    "true ? 0 : 1/0": 0,
    "false && (1/0)": false,
    "true || (1/0)": true,
    "and(1, 0, 9/0)": false,
    "or(false, not(false), 8/0)": true,
    'empty(prop("Missing")) and empty(prop("Empty")) and empty(prop("Blank"))': true,
    "empty(false) or empty(0)": false,
    "coalesce(null, '', 0, 9/0)": 0,
    "coalesce(null, false, true)": false,
    "coalesce(null, '')": null,
  });
});
test("math functions, list inputs and conversion", () => {
  check({
    "round(2.6)": 3,
    "round(1.005, 2)": 1.01,
    "round(125, -1)": 130,
    "floor(-1.5)": -2,
    "ceil(-1.5)": -1,
    "abs(-3)": 3,
    "min(7,2,4)": 2,
    "max(7,2,4)": 7,
    'min(prop("Ratings"))': 1,
    "sqrt(16)": 4,
    "pow(3, 3)": 27,
    'toNumber("7.5") + toNumber(true)': 8.5,
  });
});
test("text and list functions treat strings literally and keep Unicode code points intact", () => {
  check({
    'concat("a", "b", 3)': "ab3",
    'contains("paper", "ape")': true,
    'contains(prop("Tags"), "Art")': true,
    'startsWith("trial", "tri")': true,
    'endsWith("trial", "al")': true,
    'length("📐π")': 2,
    'length(prop("Tags"))': 3,
    'lower("BOOK")': "book",
    'upper("read")': "READ",
    'trim("  held  ")': "held",
    'replace("one.one", ".", "$&")': "one$&one",
    'slice("📐design", 1, 4)': "des",
    'slice("last", -2)': "st",
    'slice(prop("Tags"), 1, 2)': ["Music"],
    'join(unique(prop("Tags")), " & ")': "Art & Music",
    'format(prop("Points"))': "5",
    'count(prop("Ratings"))': 4,
    'sum(prop("Ratings"))': 12,
    'avg(prop("Ratings"))': 3,
    'sum(prop("Empty"))': 0,
    'avg(prop("Empty"))': null,
    'first(prop("Ratings"))': 3,
    'last(prop("Ratings"))': 3,
    'last(prop("Empty"))': null,
    'unique(prop("Ratings"))': [3, 5, 1],
  });
});
test("one injected clock, UTC arithmetic, date-only output and clamped month ends", () => {
  check({
    "now()": now,
    "today()": "2024-02-29",
    'dateBetween(prop("Due"), today(), "days")': 1,
    'dateBetween(today(), prop("Due"), "days")': -1,
    'dateBetween("2024-04-28", today(), "months")': 1,
    'dateBetween("2024-02-29", "2024-01-31", "months")': 1,
    'dateBetween("2024-01-31", "2024-02-29", "months")': -1,
    'dateBetween("2027-01-01", "2024-01-01", "years")': 3,
    'dateBetween("2024-03-01T00:00:00+02:00", "2024-02-29T21:30:00Z", "minutes")': 30,
    'dateAdd("2024-01-31", 1, "month")': "2024-02-29",
    'dateAdd(today(), 1, "year")': "2025-02-28",
    'dateAdd("2024-12-31", 1, "quarter")': "2025-03-31",
    'dateAdd(today(), 7, "hours")': "2024-02-29T07:00:00.000Z",
    'dateSubtract(today(), 1, "week")': "2024-02-22",
    'dateSubtract(now(), 30, "seconds")': "2024-02-29T18:18:50.000Z",
    'formatDate(now(), "YYYY-MM-DD [at] HH:mm:ss")': "2024-02-29 at 18:19:20",
    'formatDate(today(), "ddd, MMM D, YY")': "Thu, Feb 29, 24",
    "year(now())": 2024, "month(now())": 2, "day(now())": 29,
    'timestamp("1970-01-02")': 86_400_000,
  });
});
test("formula diagnostics mark the token or operation, refuse arbitrary names and bound work", () => {
  for (const [source, pos] of [
    ["", 0], ["1 +", 3], ["(5", 2], ["1 2", 2], ["5,", 1], ["'unfinished", 0], ["'\\q'", 1],
    ["prop(1)", 5], ['1 + prop("Unknown")', 4], ["sqrt()", 0], ["if(true, 5)", 0],
    ["2 / 0", 2], ["5 % 0", 2], ['"x" * 5', 4], ['sqrt("x")', 0], ["sqrt(-2)", 0], ["1e999", 0],
    ['toNumber("none")', 0], ["count(1)", 0], ["round(3, 100)", 0], ['year("2025-02-29")', 0],
    ['replace("a", "b", 1)', 0], ['formatDate(today(), null)', 0], ['day("2025-01-01T24:00")', 0],
    ['dateAdd("2024-01-01",1,"unknown")', 0], ["window", 0], ["constructor()", 0], ["__proto__()", 0],
    ['prop("Points").valueOf()', 14], ["1;2", 1], ["[1,2,3]", 0], ["100 = 100", 4],
  ] as const) {
    const result = evaluateFormula(source, name => fields.get(name), now);
    assert.ok(!result.ok, source);
    assert.equal(result.pos, pos, source);
    assert.ok(result.error.length > 0);
  }
  for (const source of ["1+".repeat(1000) + "1", "1".repeat(17000), "(".repeat(200) + "1" + ")".repeat(200), "!".repeat(150) + "true"]) {
    assert.equal(evaluateFormula(source).ok, false);
  }
  assert.equal(evaluateFormula('join(prop("Large"), "..........")', () => Array(10000).fill(0)).ok, false);
  assert.equal(evaluateFormula('format(prop("Large"))', () => Array(1000).fill("x".repeat(1000))).ok, false);
});
test("property rename updates real references only, with safe escaping and stable IDs", () => {
  const source = `concat("prop('Rate')", prop ('Rate'), prop("Rate"), prop("Rate (%)"))`;
  assert.equal(renameFormulaProperty(source, "Rate", 'New "rate"'), String.raw`concat("prop('Rate')", prop ("New \"rate\""), prop("New \"rate\""), prop("Rate (%)"))`);
  let db = addRow(emptyDatabase("habit"), { id: "r", props: { score: 8, baseline: 3 } });
  db = addProperty(db, { id: "double", name: "Double", type: "formula", formula: 'prop("delta") * 2' });
  db = addProperty(db, { id: "mixed", name: "Mixed", type: "formula", formula: 'prop("sCore") - prop("score")' });
  db = editProperty(db, "score", { name: "Score (new)" });
  db = editProperty(db, "delta", { name: "Difference" });
  assert.equal(queryDatabase(db).values.r.double, 10);
  assert.equal(queryDatabase(db).values.r.mixed, 0);
  assert.equal(db.properties.at(-1)?.formula, 'prop("Score (new)") - prop("score")');
});
test("dependency graph detects self and mutual cycles, propagates errors and recovers on edits", () => {
  let db = addRow(emptyDatabase(), { id: "r" });
  for (const [id, formula] of Object.entries({
    direct: 'prop("direct")', a: 'prop("B")', b: 'if(false, prop("A"), 3)', child: 'prop("a")+1',
    missing: 'prop("Absent")', invalid: "3 +", valid: "3 + 4",
  })) db = addProperty(db, { id, name: id.toUpperCase(), type: "formula", formula });
  const result = queryDatabase(db);
  for (const key of ["direct", "a", "b", "child"]) {
    assert.equal(result.values.r[key], "#CYCLE!");
    assert.equal(result.errors.r[key].error, "#CYCLE!");
  }
  assert.equal(result.values.r.missing, "#ERROR!");
  assert.equal(result.errors.r.invalid.pos, 3);
  assert.equal(result.values.r.valid, 7);
  const fixed = queryDatabase(editProperty(db, "b", { formula: "3" }));
  assert.equal(fixed.values.r.child, 4);
});
