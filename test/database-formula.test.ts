import assert from "node:assert/strict";
import test from "node:test";
import { addPerson, addProperty, addRow, addRows, editProperty, emptyDatabase } from "../src/core/database.ts";
import {
  FORMULA_CATALOG, FORMULA_FUNCTIONS, evaluateFormula, isFormulaRichText, parseFormula,
  renameFormulaProperty, richPlainText,
} from "../src/core/database-formula.ts";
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
    ['prop("Points").valueOf()', 14], ["1;2", 1], ["100 = 100", 4],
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

test("Formula 2.0 list literals, dot-chaining, list operations and prototype-escape rejection", () => {
  check({
    "[1, 2, 3]": [1, 2, 3],
    "[]": [],
    "[[1, 2], [3, [4]]].flat()": [1, 2, 3, 4],
    "[10, 20, 30].at(1)": 20,
    "[10, 20, 30].at(-1)": 30,
    "[10, 20, 30].at(9)": null,
    "[1, 2, 3].reverse()": [3, 2, 1],
    '[1, 2, 3].includes(2)': true,
    '"hello world".includes("world")': true,
    '"a,b,c".split(",").map(current.upper()).join("-")': "A-B-C",
    "[1, 2].concat([3, 4])": [1, 2, 3, 4],
    'prop("Tags").unique().sort().join(" / ")': "Art / Music",
    'prop("Ratings").sum()': 12,
    'prop("Ratings").avg()': 3,
    'prop("Ratings").mean()': 3,
    'prop("Ratings").median()': 3,
    "[1, 9, 2, 8].median()": 5,
    'prop("Ratings").min()': 1,
    'prop("Ratings").max()': 5,
    'prop("Ratings").first()': 3,
    'prop("Ratings").last()': 3,
    'prop("Ratings").count()': 4,
    'prop("Ratings").length()': 4,
    'prop("Ratings").slice(1, 3)': [5, 1],
    "(3.14159).round(2)": 3.14,
    "3.add(4).multiply(2)": 14,
  });

  // Strict whitelisted dot-chaining: prototype and JS internal methods MUST fail at dot position.
  for (const [source, pos] of [
    ['prop("Points").valueOf()', 14],
    ['prop("Points").toString()', 14],
    ['prop("Points").constructor()', 14],
    ['prop("Points").__proto__()', 14],
    ['prop("Points").__proto__', 14],
    ['prop("Points").prototype', 14],
    ['prop("Points").hasOwnProperty("x")', 14],
    ['prop("Points").call()', 14],
    ['prop("Points").apply()', 14],
    ['[1, 2].constructor()', 6],
    ['let(x, 1, x.valueOf())', 11],
  ] as const) {
    const res = evaluateFormula(source, name => fields.get(name), now);
    assert.ok(!res.ok, source);
    assert.equal(res.pos, pos, source);
  }
});

test("Formula 2.0 let/lets lexical scoping and higher-order lambdas (map/filter/find/findIndex/some/every/sort)", () => {
  check({
    'let(x, prop("Points") * 2, x + 3)': 13,
    "lets(a, 2, b, a * 3, c, a + b, c * 10)": 80,
    "let(x, 10, let(x, x + 5, x) + x)": 25,
    "[1, 2, 3, 4].map(current * 2 + index)": [2, 5, 8, 11],
    "map([1, 2, 3], current + 10)": [11, 12, 13],
    "[1, 2, 3, 4, 5].filter(current % 2 == 1)": [1, 3, 5],
    "filter([1, 2, 3, 4], current > 2)": [3, 4],
    "[3, 8, 12, 5].find(current > 6)": 8,
    "[3, 8, 12, 5].find(current > 99)": null,
    "[3, 8, 12, 5].findIndex(current > 6)": 1,
    "[3, 8, 12, 5].findIndex(current > 99)": -1,
    "[2, 4, 6].some(current > 5)": true,
    "[2, 4, 6].some(current > 10)": false,
    "[2, 4, 6].every(current % 2 == 0)": true,
    "[2, 4, 5].every(current % 2 == 0)": false,
    "[3, 1, 4, 1, 5].sort()": [1, 1, 3, 4, 5],
    '[3, 1, 4, 2].sort("desc")': [4, 3, 2, 1],
    "[3, 1, 4, 2].sort(-current)": [4, 3, 2, 1],
    '["bb", "a", "ccc"].sort(current.length())': ["a", "bb", "ccc"],
    '["bb", "a", "ccc"].sort(current.length(), "desc")': ["ccc", "bb", "a"],
    "[[1, 2], [3, 4]].map(current.map(current * 10 + index))": [[10, 21], [30, 41]],
    "let(factor, 10, [1, 2, 3].map(current * factor))": [10, 20, 30],
    "[null, 3, 1, null, 2].sort()": [1, 2, 3, null, null],
  });

  // Reject unsafe variable names, malformed lets, and out-of-scope lambda bindings.
  for (const bad of [
    "let(__proto__, 1, 1)",
    "let(constructor, 1, 1)",
    "let(prototype, 1, 1)",
    "let(toString, 1, 1)",
    "let(true, 1, 1)",
    "let(current, 1, 1)",
    "lets(a, 1, b, 2)",
    "lets()",
    "current + 1",
    "index + 1",
  ]) {
    assert.equal(evaluateFormula(bad, name => fields.get(name), now).ok, false, bad);
  }
});

test("Formula 2.0 logic, math, text, ReDoS-safe regex, and date/time extensions", () => {
  check({
    'ifs(false, 1/0, true, "second", 1/0)': "second",
    'ifs(false, "a", false, "b", "fallback")': "fallback",
    'ifs(false, "a", false, "b")': null,
    "equal(5, 5)": true,
    "unequal(5, 6)": true,
    "5.equal(5)": true,
    "5.unequal(5)": false,
    "add(2, 3)": 5,
    "subtract(10, 4)": 6,
    "multiply(3, 7)": 21,
    "divide(9, 3)": 3,
    "mod(10, 3)": 1,
    "mean(2, 4, 6)": 4,
    "median(9, 1, 5)": 5,
    "cbrt(27)": 3,
    "round(exp(1), 6) == round(e(), 6)": true,
    "round(ln(e()), 6)": 1,
    "log10(1000)": 3,
    "log2(8)": 3,
    "sign(-9)": -1,
    "sign(0)": 0,
    "sign(9)": 1,
    "round(pi(), 4)": 3.1416,
    'formatNumber(1234.5, "number")': "1234.5",
    'formatNumber(1234.5, "number_with_commas")': "1,234.5",
    'formatNumber(1234.567, "USD", 2)': "$1,234.57",
    'formatNumber(1234, "JPY")': "¥1,234",
    'formatNumber(42.5, "percent", 1)': "42.5%",
    'substring("📐notebook", 1, 5)': "note",
    'repeat("ab", 3)': "ababab",
    'replaceAll("a.b.c", ".", "$&")': "a$&b$&c",
    'test("TASK-42", "^[A-Z]+-\\\\d+$")': true,
    'regexTest("nope", "^\\\\d+$")': false,
    'match("a12 b345 c6", "\\\\d+")': ["12", "345", "6"],
    'regexMatch("no digits", "\\\\d+")': [],
    'regexReplace("v12-v34", "\\\\d+", "99")': "v99-v34",
    'regexReplaceAll("a1b2c3", "\\\\d", "#")': "a#b#c#",
    // Dates: day() stays 1-31, plus date(), weekday()/dayOfWeek() ISO 1-7, week() ISO 1-53, hour, minute, ranges
    'day("2024-02-29")': 29,
    'date("2024-02-29")': 29,
    'weekday("2024-02-29")': 4, // Thursday
    'dayOfWeek("2024-03-03")': 7, // Sunday
    'weekday("2024-03-04")': 1, // Monday
    'week("2024-01-01")': 1,
    'week("2024-02-29")': 9,
    'week("2020-12-31")': 53,
    'week("2024-12-30")': 1,
    "hour(now())": 18,
    "minute(now())": 19,
    'dateStart(prop("Due"))': "2024-03-01",
    'dateEnd(prop("Due"))': "2024-03-02",
    'dateRange("2024-03-01", "2024-03-05")': { start: "2024-03-01", end: "2024-03-05" },
    'dateEnd(dateRange("2024-03-01", "2024-03-05"))': "2024-03-05",
    'parseDate("2024-03-01")': "2024-03-01",
    'parseDate("2024-03-01 09:30:00Z")': "2024-03-01T09:30:00.000Z",
    "fromTimestamp(86400000)": "1970-01-02T00:00:00.000Z",
  });

  // ReDoS safety guards: reject nested quantifiers, overlapping alternations, backrefs, oversized pattern/input.
  for (const unsafe of [
    'test("aaaaaaaaaaaaaaaaaaaaaaaaaaaaab", "(a+)+$")',
    'test("aaaaaaaaaaaaaaaaaaaaaaaaaaaaab", "(a*)*$")',
    'test("aaaaaaaaaaaaaaaaaaaaaaaaaaaaab", "(a?)+$")',
    'test("aaaaaaaaaaaaaaaaaaaaaaaaaaaaab", "(a|aa)+$")',
    'test("aaaaaaaaaaaaaaaaaaaaaaaaaaaaab", "([a-z]+)*$")',
    'test("aaaaaaaaaaaaaaaaaaaaaaaaaaaaab", ".*.*.*.*b")',
    'test("aa", "(a)\\\\1")',
    `test("abc", "${"a".repeat(257)}")`,
    `test("${"a".repeat(4097)}", "a+")`,
    'repeat("x", 100000)',
  ]) {
    assert.equal(evaluateFormula(unsafe, name => fields.get(name), now).ok, false, unsafe);
  }
});

test("Formula 2.0 safe rich output (style, unstyle, link) and strict XSS URL rejection", () => {
  const styled = evaluateFormula('style("Done", "b", "i", "green", "blue_background")', undefined, now);
  assert.ok(styled.ok);
  assert.equal(isFormulaRichText(styled.value), true);
  assert.equal(richPlainText(styled.value), "Done");
  assert.deepEqual(styled.value, {
    __rich: true,
    segments: [{ text: "Done", bold: true, italic: true, color: "green", background: "blue" }],
  });

  const partialUnstyle = evaluateFormula('style("Done", "b", "green").unstyle("b")', undefined, now);
  assert.ok(partialUnstyle.ok);
  assert.deepEqual(partialUnstyle.value, {
    __rich: true,
    segments: [{ text: "Done", color: "green" }],
  });

  const fullUnstyle = evaluateFormula('style("Done", "b").unstyle()', undefined, now);
  assert.deepEqual(fullUnstyle, { ok: true, value: "Done" });

  const combined = evaluateFormula('style("Status: ", "b") + link("Docs", "https://example.org")', undefined, now);
  assert.ok(combined.ok);
  assert.deepEqual(combined.value, {
    __rich: true,
    segments: [
      { text: "Status: ", bold: true },
      { text: "Docs", href: "https://example.org" },
    ],
  });
  assert.equal(richPlainText(combined.value), "Status: Docs");

  // Allowed safe URL schemes: https, http, mailto, relative /path.
  for (const url of ["https://example.org/docs", "http://example.org", "mailto:team@example.invalid", "/notes/abc"]) {
    const res = evaluateFormula(`link("Open", ${JSON.stringify(url)})`, undefined, now);
    assert.ok(res.ok, url);
  }

  // Strictly reject XSS & unsafe URL schemes and unknown styles.
  for (const bad of [
    'link("x", "javascript:alert(1)")',
    'link("x", "  JaVaScRiPt:alert(1)")',
    'link("x", "java\\tscript:alert(1)")',
    'link("x", "data:text/html,<script>alert(1)</script>")',
    'link("x", "vbscript:msgbox(1)")',
    'link("x", "file:///etc/passwd")',
    'link("x", "//evil.example/x")',
    'style("x", "not_a_color")',
  ]) {
    assert.equal(evaluateFormula(bad, undefined, now).ok, false, bad);
  }
});

test("Formula 2.0 2-hop relation traversal, person name/email/id, rename guard, and cycle detection", () => {
  let tasks = addProperty(emptyDatabase("tasks"), { id: "points", name: "Points", type: "number" });
  tasks = addRows(tasks, [
    { id: "t1", props: { title: "Design", status: "done", points: 5 } },
    { id: "t2", props: { title: "Build", status: "doing", points: 8 } },
    { id: "t3", props: { title: "QA", status: "done", points: 3 } },
  ]);

  let projects = addPerson(emptyDatabase(), { id: "u1", name: "Ada Lovelace", email: "ada@example.invalid" });
  projects = addProperty(projects, { id: "tasks", name: "Tasks", type: "relation", databaseId: "tasks" });
  projects = addProperty(projects, { id: "owner", name: "Owner", type: "person" });
  projects = addProperty(projects, { id: "statuses", name: "Task Statuses", type: "formula", formula: 'prop("Tasks").map(current.prop("Status"))' });
  projects = addProperty(projects, { id: "doneCount", name: "Done Count", type: "formula", formula: 'prop("Tasks").filter(current.prop("Status") == "Complete").length()' });
  projects = addProperty(projects, { id: "donePoints", name: "Done Points", type: "formula", formula: 'prop("Tasks").filter(current.prop("Status") == "Complete").map(current.prop("Points")).sum()' });
  projects = addProperty(projects, { id: "firstStatus", name: "First Status", type: "formula", formula: 'prop("Tasks").first().prop("Status")' });
  projects = addProperty(projects, { id: "rawTasks", name: "Raw Tasks", type: "formula", formula: 'prop("Tasks")' });
  projects = addProperty(projects, { id: "ownerEmail", name: "Owner Email", type: "formula", formula: 'prop("Owner").first().email()' });
  projects = addProperty(projects, { id: "ownerName", name: "Owner Name", type: "formula", formula: 'name(prop("Owner"))' });
  projects = addProperty(projects, { id: "rowId", name: "Row ID", type: "formula", formula: "id()" });
  projects = addRows(projects, [
    { id: "p1", props: { title: "Alpha", tasks: ["t1", "t2", "t3"], owner: ["u1"] } },
    { id: "p2", props: { title: "Empty" } },
  ]);

  const res = queryDatabase(projects, { databases: { tasks }, now });
  assert.deepEqual(res.errors, {});
  assert.deepEqual(res.values.p1.statuses, ["Complete", "In progress", "Complete"]);
  assert.equal(res.values.p1.doneCount, 2);
  assert.equal(res.values.p1.donePoints, 8);
  assert.equal(res.values.p1.firstStatus, "Complete");
  assert.equal(res.values.p2.firstStatus, null);
  // Materialized output must return plain titles, never internal __rowRef objects.
  assert.deepEqual(res.values.p1.rawTasks, ["Design", "Build", "QA"]);
  assert.equal(res.values.p1.ownerEmail, "ada@example.invalid");
  assert.equal(res.values.p1.ownerName, "Ada Lovelace");
  assert.equal(res.values.p1.rowId, "p1");

  // Renaming "Status" on projects MUST NOT rewrite current.prop("Status") inside related traversal!
  const renamed = editProperty(projects, "status", { name: "Phase" });
  assert.equal(renamed.properties.find(p => p.id === "statuses")!.formula, 'prop("Tasks").map(current.prop("Status"))');

  // Cross-database 2-hop formula cycle detection produces #CYCLE! cleanly.
  let cycA = addProperty(emptyDatabase(), { id: "rel", name: "Rel", type: "relation", databaseId: "B" });
  cycA = addProperty(cycA, { id: "val", name: "Val", type: "formula", formula: 'prop("Rel").map(current.prop("Val")).first()' });
  cycA = addRow(cycA, { id: "a1", props: { rel: ["b1"] } });
  let cycB = addProperty(emptyDatabase(), { id: "rel", name: "Rel", type: "relation", databaseId: "A" });
  cycB = addProperty(cycB, { id: "val", name: "Val", type: "formula", formula: 'prop("Rel").map(current.prop("Val")).first()' });
  cycB = addRow(cycB, { id: "b1", props: { rel: ["a1"] } });
  const cycRes = queryDatabase(cycA, { databases: { A: cycA, B: cycB }, now });
  assert.equal(cycRes.values.a1.val, "#CYCLE!");
});

test("FORMULA_CATALOG exposes complete, valid metadata for all Formula 2.0 functions and dot-methods", () => {
  assert.ok(FORMULA_CATALOG.length >= 75);
  assert.equal(FORMULA_FUNCTIONS.length, FORMULA_CATALOG.length);
  const names = new Set<string>();
  const categories = new Set(["property", "logic", "math", "text", "date", "list", "style", "people"]);
  for (const entry of FORMULA_CATALOG) {
    assert.ok(!names.has(entry.name), `duplicate catalog entry ${entry.name}`);
    names.add(entry.name);
    assert.ok(entry.signature.includes("("), entry.signature);
    assert.ok(categories.has(entry.category), entry.category);
    assert.ok(entry.description.length > 0, entry.name);
    assert.ok(entry.example.length > 0, entry.name);
  }
  for (const required of ["let", "lets", "ifs", "map", "filter", "find", "some", "every", "sort", "style", "unstyle", "link", "test", "match", "weekday", "week", "dateRange", "name", "email", "id"]) {
    assert.ok(names.has(required), `missing ${required} in FORMULA_CATALOG`);
  }
});
