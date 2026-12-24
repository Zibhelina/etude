import type { FormulaCatalogEntry, HigherOrderName } from "./formula-types.ts";

export const FORMULA_CATALOG: readonly FormulaCatalogEntry[] = [
  // Property
  { name: "prop", signature: 'prop("Name")', category: "property", description: "Read a property from the current row or a related page.", example: 'prop("Status")', method: true },
  { name: "id", signature: "id(page?)", category: "property", description: "Return the current row ID or a related page ID.", example: "id()", method: true },

  // Logic
  { name: "if", signature: "if(condition, yes, no)", category: "logic", description: "Evaluate one branch based on a condition.", example: 'if(prop("Done"), "Yes", "No")' },
  { name: "ifs", signature: "ifs(c1, v1, c2, v2, ..., fallback?)", category: "logic", description: "Evaluate conditions in order and return the first matching value.", example: 'ifs(prop("Score") >= 90, "A", prop("Score") >= 80, "B", "C")' },
  { name: "let", signature: "let(name, value, body)", category: "logic", description: "Bind a local variable for use inside an expression.", example: 'let(x, prop("Points") * 2, x + 1)' },
  { name: "lets", signature: "lets(n1, v1, n2, v2, ..., body)", category: "logic", description: "Bind multiple local variables sequentially.", example: 'lets(a, prop("Price"), b, a * 0.1, a + b)' },
  { name: "empty", signature: "empty(value)", category: "logic", description: "Return true when a value is null, blank text, or an empty list.", example: 'empty(prop("Due"))', method: true },
  { name: "coalesce", signature: "coalesce(values...)", category: "logic", description: "Return the first non-empty value.", example: 'coalesce(prop("Estimate"), 0)' },
  { name: "and", signature: "and(values...)", category: "logic", description: "Return true when all arguments are truthy.", example: 'and(prop("Done"), prop("Score") > 0)' },
  { name: "or", signature: "or(values...)", category: "logic", description: "Return true when any argument is truthy.", example: 'or(prop("Done"), prop("Score") == 0)' },
  { name: "not", signature: "not(value)", category: "logic", description: "Logical negation of a value.", example: 'not(prop("Done"))', method: true },
  { name: "equal", signature: "equal(a, b)", category: "logic", description: "Return true when two values are equal.", example: 'prop("Status").equal("Complete")', method: true },
  { name: "unequal", signature: "unequal(a, b)", category: "logic", description: "Return true when two values differ.", example: 'prop("Status").unequal("Complete")', method: true },

  // Math
  { name: "add", signature: "add(a, b)", category: "math", description: "Add two numbers or concatenate strings.", example: "add(2, 3)", method: true },
  { name: "subtract", signature: "subtract(a, b)", category: "math", description: "Subtract the second number from the first.", example: "subtract(10, 4)", method: true },
  { name: "multiply", signature: "multiply(a, b)", category: "math", description: "Multiply two numbers.", example: "multiply(6, 7)", method: true },
  { name: "divide", signature: "divide(a, b)", category: "math", description: "Divide the first number by the second.", example: "divide(10, 2)", method: true },
  { name: "mod", signature: "mod(a, b)", category: "math", description: "Remainder after division.", example: "mod(10, 3)", method: true },
  { name: "round", signature: "round(n, digits?)", category: "math", description: "Round a number to an optional number of decimal places.", example: "round(3.14159, 2)", method: true },
  { name: "floor", signature: "floor(n)", category: "math", description: "Round down to the nearest integer.", example: "floor(2.9)", method: true },
  { name: "ceil", signature: "ceil(n)", category: "math", description: "Round up to the nearest integer.", example: "ceil(2.1)", method: true },
  { name: "abs", signature: "abs(n)", category: "math", description: "Return the absolute value of a number.", example: "abs(-42)", method: true },
  { name: "sign", signature: "sign(n)", category: "math", description: "Return -1, 0, or 1 for the sign of a number.", example: "sign(-5)", method: true },
  { name: "sqrt", signature: "sqrt(n)", category: "math", description: "Return the square root of a number.", example: "sqrt(16)", method: true },
  { name: "cbrt", signature: "cbrt(n)", category: "math", description: "Return the cube root of a number.", example: "cbrt(27)", method: true },
  { name: "pow", signature: "pow(a, b)", category: "math", description: "Raise a number to a power.", example: "pow(2, 8)", method: true },
  { name: "exp", signature: "exp(n)", category: "math", description: "Return e raised to the power n.", example: "exp(1)", method: true },
  { name: "ln", signature: "ln(n)", category: "math", description: "Return the natural logarithm of a number.", example: "ln(e())", method: true },
  { name: "log10", signature: "log10(n)", category: "math", description: "Return the base-10 logarithm of a number.", example: "log10(1000)", method: true },
  { name: "log2", signature: "log2(n)", category: "math", description: "Return the base-2 logarithm of a number.", example: "log2(8)", method: true },
  { name: "pi", signature: "pi()", category: "math", description: "Return the mathematical constant π.", example: "round(pi(), 4)" },
  { name: "e", signature: "e()", category: "math", description: "Return Euler's number e.", example: "round(e(), 4)" },
  { name: "min", signature: "min(values...)", category: "math", description: "Return the smallest number in arguments or a list.", example: "min(4, 1, 9)", method: true },
  { name: "max", signature: "max(values...)", category: "math", description: "Return the largest number in arguments or a list.", example: "max(4, 1, 9)", method: true },
  { name: "toNumber", signature: "toNumber(value)", category: "math", description: "Convert text or boolean to a number.", example: 'toNumber("42.5")', method: true },
  { name: "formatNumber", signature: "formatNumber(n, fmt?, decimals?)", category: "math", description: "Format a number as plain, comma-grouped, percent, integer, or currency.", example: 'formatNumber(1234.5, "USD", 2)', method: true },

  // Text
  { name: "concat", signature: "concat(values...)", category: "text", description: "Join strings (or concatenate lists when all inputs are lists).", example: 'concat("Task ", prop("ID"))', method: true },
  { name: "contains", signature: "contains(value, part)", category: "text", description: "Check if text contains a substring or a list contains an item.", example: 'contains(prop("Tags"), "Design")', method: true },
  { name: "startsWith", signature: "startsWith(text, prefix)", category: "text", description: "Check if text starts with a prefix.", example: 'startsWith(prop("Title"), "RFC")', method: true },
  { name: "endsWith", signature: "endsWith(text, suffix)", category: "text", description: "Check if text ends with a suffix.", example: 'endsWith(prop("Email"), ".org")', method: true },
  { name: "length", signature: "length(value)", category: "text", description: "Return code-point length of text or item count of a list.", example: 'prop("Tags").length()', method: true },
  { name: "lower", signature: "lower(text)", category: "text", description: "Convert text to lowercase.", example: 'prop("Title").lower()', method: true },
  { name: "upper", signature: "upper(text)", category: "text", description: "Convert text to uppercase.", example: 'prop("Title").upper()', method: true },
  { name: "trim", signature: "trim(text)", category: "text", description: "Strip leading and trailing whitespace.", example: 'trim("  hello  ")', method: true },
  { name: "replace", signature: "replace(text, from, to)", category: "text", description: "Replace the first literal occurrence of a substring.", example: 'replace("a.b.c", ".", "-")', method: true },
  { name: "replaceAll", signature: "replaceAll(text, from, to)", category: "text", description: "Replace every literal occurrence of a substring.", example: 'replaceAll("a.b.c", ".", "-")', method: true },
  { name: "regexReplace", signature: "regexReplace(text, pattern, to)", category: "text", description: "Replace the first ReDoS-safe regex match.", example: 'regexReplace("v12", "\\\\d+", "13")', method: true },
  { name: "regexReplaceAll", signature: "regexReplaceAll(text, pattern, to)", category: "text", description: "Replace every ReDoS-safe regex match.", example: 'regexReplaceAll("a1b2", "\\\\d", "#")', method: true },
  { name: "test", signature: "test(text, pattern)", category: "text", description: "Test whether text matches a ReDoS-safe regex pattern.", example: 'test(prop("Code"), "^[A-Z]+-\\\\d+$")', method: true },
  { name: "regexTest", signature: "regexTest(text, pattern)", category: "text", description: "Alias of test() for ReDoS-safe regex matching.", example: 'regexTest("abc123", "\\\\d+")', method: true },
  { name: "match", signature: "match(text, pattern)", category: "text", description: "Return all ReDoS-safe regex matches as a list.", example: 'match("a12 b34", "\\\\d+")', method: true },
  { name: "regexMatch", signature: "regexMatch(text, pattern)", category: "text", description: "Alias of match() returning all regex matches.", example: 'regexMatch("a12 b34", "\\\\d+")', method: true },
  { name: "slice", signature: "slice(value, start, end?)", category: "text", description: "Extract a section of text or a list.", example: 'slice("design", 0, 3)', method: true },
  { name: "substring", signature: "substring(text, start, end?)", category: "text", description: "Extract characters between start and end indices.", example: 'substring("notebook", 0, 4)', method: true },
  { name: "repeat", signature: "repeat(text, count)", category: "text", description: "Repeat text a given number of times.", example: 'repeat("★", 5)', method: true },
  { name: "split", signature: "split(text, separator)", category: "text", description: "Split text into a list using a separator.", example: '"a,b,c".split(",")', method: true },
  { name: "format", signature: "format(value)", category: "text", description: "Convert any value to plain text.", example: 'format(prop("Points"))', method: true },

  // Date
  { name: "now", signature: "now()", category: "date", description: "Return the current UTC ISO timestamp.", example: "now()" },
  { name: "today", signature: "today()", category: "date", description: "Return today's date as YYYY-MM-DD.", example: "today()" },
  { name: "dateBetween", signature: "dateBetween(end, start, unit)", category: "date", description: "Compute the signed difference between two dates in a unit.", example: 'dateBetween(prop("Due"), today(), "days")', method: true },
  { name: "dateAdd", signature: "dateAdd(date, n, unit)", category: "date", description: "Add date/time units to a date.", example: 'dateAdd(today(), 7, "days")', method: true },
  { name: "dateSubtract", signature: "dateSubtract(date, n, unit)", category: "date", description: "Subtract date/time units from a date.", example: 'dateSubtract(today(), 1, "month")', method: true },
  { name: "formatDate", signature: "formatDate(date, pattern)", category: "date", description: "Format a date using pattern tokens (YYYY, MMM, DD, HH, mm).", example: 'formatDate(now(), "MMM D, YYYY")', method: true },
  { name: "year", signature: "year(date)", category: "date", description: "Extract the 4-digit year from a date.", example: "year(today())", method: true },
  { name: "month", signature: "month(date)", category: "date", description: "Extract the month (1–12) from a date.", example: "month(today())", method: true },
  { name: "day", signature: "day(date)", category: "date", description: "Extract the day of the month (1–31) from a date.", example: "day(today())", method: true },
  { name: "date", signature: "date(date)", category: "date", description: "Extract the day of the month (1–31) from a date.", example: "date(today())", method: true },
  { name: "weekday", signature: "weekday(date)", category: "date", description: "Return ISO day of week (1=Mon .. 7=Sun).", example: "weekday(today())", method: true },
  { name: "dayOfWeek", signature: "dayOfWeek(date)", category: "date", description: "Alias of weekday() (1=Mon .. 7=Sun).", example: "dayOfWeek(today())", method: true },
  { name: "week", signature: "week(date)", category: "date", description: "Return ISO week number of the year (1–53).", example: "week(today())", method: true },
  { name: "hour", signature: "hour(date)", category: "date", description: "Extract UTC hour (0–23) from a timestamp.", example: "hour(now())", method: true },
  { name: "minute", signature: "minute(date)", category: "date", description: "Extract UTC minute (0–59) from a timestamp.", example: "minute(now())", method: true },
  { name: "timestamp", signature: "timestamp(date)", category: "date", description: "Convert a date to Unix epoch milliseconds.", example: "timestamp(today())", method: true },
  { name: "fromTimestamp", signature: "fromTimestamp(ms)", category: "date", description: "Convert Unix epoch milliseconds to an ISO timestamp.", example: "fromTimestamp(86400000)" },
  { name: "parseDate", signature: "parseDate(str)", category: "date", description: "Parse an ISO date or timestamp string.", example: 'parseDate("2026-05-01")' },
  { name: "dateRange", signature: "dateRange(start, end)", category: "date", description: "Construct a date range from start and end dates.", example: 'dateRange("2026-05-01", "2026-05-10")', method: true },
  { name: "dateStart", signature: "dateStart(range)", category: "date", description: "Return the start date of a date or range.", example: 'dateStart(prop("Due"))', method: true },
  { name: "dateEnd", signature: "dateEnd(range)", category: "date", description: "Return the end date of a date or range.", example: 'dateEnd(prop("Due"))', method: true },

  // List
  { name: "map", signature: "map(list, expr)", category: "list", description: "Transform each item using current and index.", example: 'prop("Tasks").map(current.prop("Title"))', method: true },
  { name: "filter", signature: "filter(list, expr)", category: "list", description: "Keep items where expr is truthy (with current and index).", example: 'prop("Tasks").filter(current.prop("Status") == "Complete")', method: true },
  { name: "find", signature: "find(list, expr)", category: "list", description: "Return the first item matching expr, or null.", example: "[1, 4, 9].find(current > 3)", method: true },
  { name: "findIndex", signature: "findIndex(list, expr)", category: "list", description: "Return the index of the first matching item, or -1.", example: "[1, 4, 9].findIndex(current > 3)", method: true },
  { name: "some", signature: "some(list, expr)", category: "list", description: "Return true if any item matches expr.", example: 'prop("Tasks").some(current.prop("Status") == "Blocked")', method: true },
  { name: "every", signature: "every(list, expr)", category: "list", description: "Return true if every item matches expr.", example: 'prop("Tasks").every(current.prop("Done"))', method: true },
  { name: "sort", signature: "sort(list, keyExpr?, dir?)", category: "list", description: "Sort a list naturally or by an optional key expression.", example: "[3, 1, 2].sort()", method: true },
  { name: "flat", signature: "flat(list)", category: "list", description: "Flatten nested lists into a single list.", example: "[[1, 2], [3]].flat()", method: true },
  { name: "at", signature: "at(list, index)", category: "list", description: "Return the item at an index (supports negative indices).", example: 'prop("Tags").at(-1)', method: true },
  { name: "reverse", signature: "reverse(list)", category: "list", description: "Return a reversed copy of a list.", example: "[1, 2, 3].reverse()", method: true },
  { name: "includes", signature: "includes(value, item)", category: "list", description: "Return true if a list includes an item or text includes a substring.", example: 'prop("Tags").includes("Art")', method: true },
  { name: "join", signature: "join(list, separator)", category: "list", description: "Join list items into text with a separator.", example: 'prop("Tags").join(", ")', method: true },
  { name: "first", signature: "first(list)", category: "list", description: "Return the first item of a list, or null.", example: 'prop("Tasks").first()', method: true },
  { name: "last", signature: "last(list)", category: "list", description: "Return the last item of a list, or null.", example: 'prop("Tasks").last()', method: true },
  { name: "unique", signature: "unique(list)", category: "list", description: "Remove duplicate items while keeping first-seen order.", example: 'prop("Tags").unique()', method: true },
  { name: "count", signature: "count(list)", category: "list", description: "Return the number of items in a list.", example: 'count(prop("Tasks"))', method: true },
  { name: "sum", signature: "sum(list)", category: "list", description: "Sum all numeric items in a list.", example: 'prop("Ratings").sum()', method: true },
  { name: "avg", signature: "avg(list)", category: "list", description: "Return the average of numeric items in a list.", example: 'prop("Ratings").avg()', method: true },
  { name: "mean", signature: "mean(values...)", category: "list", description: "Return the arithmetic mean of numbers or a list.", example: "mean([2, 4, 6])", method: true },
  { name: "median", signature: "median(values...)", category: "list", description: "Return the median of numbers or a list.", example: "median([1, 3, 9])", method: true },

  // Style
  { name: "style", signature: "style(value, styles...)", category: "style", description: "Apply safe inline styles (b, i, u, s, c, color, <color>_background).", example: 'style("Done", "b", "green")', method: true },
  { name: "unstyle", signature: "unstyle(value, styles...)", category: "style", description: "Remove all or specified inline styles from styled text.", example: 'unstyle(style("Done", "b", "green"), "b")', method: true },
  { name: "link", signature: "link(label, url)", category: "style", description: "Attach a safe http(s), mailto, or relative link to text.", example: 'link("Docs", "https://example.org")', method: true },

  // People
  { name: "name", signature: "name(value)", category: "people", description: "Extract the display name of a person or related page.", example: 'name(prop("Owner"))', method: true },
  { name: "email", signature: "email(value)", category: "people", description: "Extract the email address of a person.", example: 'email(prop("Owner"))', method: true },
];

export const FORMULA_FUNCTIONS: string[] = FORMULA_CATALOG.map(entry => entry.signature);

interface FnSpec {
  signature: string;
  min: number;
  max: number;
}

export const HIGHER_ORDER_FNS = new Set<HigherOrderName>(["map", "filter", "find", "findIndex", "some", "every", "sort"]);

export const functions = new Map<string, FnSpec>([
  ...FORMULA_CATALOG.map((entry): [string, FnSpec] => {
    const open = entry.signature.indexOf("(");
    const args = entry.signature.slice(open + 1, -1).trim();
    if (!args) return [entry.name, { signature: entry.signature, min: 0, max: 0 }];
    const parts = args.split(",").map(s => s.trim());
    const variadic = parts.some(p => p.endsWith("..."));
    const required = parts.filter(p => !p.endsWith("?") && !p.endsWith("...")).length;
    const min = entry.name === "ifs" ? 2 : entry.name === "unstyle" ? 1 : entry.name === "style" ? 1 : entry.name === "concat" || entry.name === "and" || entry.name === "or" || entry.name === "coalesce" || entry.name === "min" || entry.name === "max" || entry.name === "mean" || entry.name === "median" ? 1 : required;
    const max = variadic ? Infinity : parts.length;
    return [entry.name, { signature: entry.signature, min, max }];
  }),
]);

// Explicit method allowlist for dot-chaining. Prototype/JS properties are NEVER in this Map.
export const ALLOWED_METHODS = new Map<string, FnSpec>(
  FORMULA_CATALOG.filter(entry => entry.method).map(entry => {
    const fn = functions.get(entry.name)!;
    // Dot-call supplies the receiver as the first argument, so method arity is shifted by 1.
    const min = Math.max(0, fn.min - 1);
    const max = fn.max === Infinity ? Infinity : Math.max(0, fn.max - 1);
    return [entry.name, { signature: entry.signature, min, max }];
  }),
);

// Special case: .prop("Name") takes 1 string argument (the property name on the related page).
ALLOWED_METHODS.set("prop", { signature: '.prop("Name")', min: 1, max: 1 });

// Special case: .id() takes 0 arguments (receiver is the page ref).
ALLOWED_METHODS.set("id", { signature: ".id()", min: 0, max: 0 });

export const RESERVED_IDENTIFIERS = new Set(["true", "false", "null", "and", "or", "not", "current", "index"]);

export const FORBIDDEN_VAR_NAMES = new Set(["__proto__", "constructor", "prototype"]);

export const STYLE_COLORS = new Set(["grey", "blue", "green", "teal", "gold", "orange", "red", "pink", "purple", "brown"]);

export const SUPPORTED_CURRENCIES = new Set([
  "USD", "EUR", "BRL", "CAD", "GBP", "JPY", "CNY", "KRW", "INR", "AUD", "CHF",
  "MXN", "ARS", "SEK", "NOK", "DKK", "PLN", "TRY", "NZD", "SGD", "HKD",
]);
