// Database formulas operate only on data. Names are built-ins or lexical bindings,
// dot-chaining dispatches strictly against an explicit allowlist, and the caller supplies
// a clock, a lookup for one row, and optional bounded related-row traversal.

export interface FormulaRichSegment {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  code?: boolean;
  color?: string;
  background?: string;
  href?: string;
}

export interface FormulaRichText {
  __rich: true;
  segments: FormulaRichSegment[];
}

export interface FormulaRowRef {
  __rowRef: true;
  id: string;
  title: string;
  email?: string;
  props?: Record<string, unknown>;
}

export interface FormulaDateRange {
  start: string;
  end?: string;
}

export type FormulaValue =
  | null
  | boolean
  | number
  | string
  | FormulaDateRange
  | FormulaRichText
  | FormulaValue[];

type RuntimeValue =
  | null
  | boolean
  | number
  | string
  | FormulaDateRange
  | FormulaRichText
  | FormulaRowRef
  | RuntimeValue[];

export interface FormulaError { ok: false; error: string; pos: number }
export type FormulaResult = { ok: true; value: FormulaValue } | FormulaError;

export interface FormulaEvalOptions {
  rowId?: string;
  resolveRelated?: (ref: FormulaRowRef, propertyName: string) => unknown;
  /** Pass one budget for all rows of a query. Without it each evaluation gets its own. */
  regex?: RegexBudget;
}

export type FormulaCatalogCategory = "property" | "logic" | "math" | "text" | "date" | "list" | "style" | "people";

export interface FormulaCatalogEntry {
  name: string;
  signature: string;
  category: FormulaCatalogCategory;
  description: string;
  example: string;
  method?: boolean;
}

type Expression =
  | { op: "literal"; pos: number; value: null | boolean | number | string }
  | { op: "list"; pos: number; items: Expression[] }
  | { op: "var"; pos: number; name: string }
  | { op: "prop"; pos: number; name: string }
  | { op: "memberProp"; pos: number; target: Expression; name: string }
  | { op: "lets"; pos: number; bindings: { name: string; pos: number; value: Expression }[]; body: Expression }
  | { op: "lambda"; pos: number; name: HigherOrderName; list: Expression; body?: Expression; dir?: Expression }
  | { op: "call"; pos: number; name: string; args: Expression[] };

type HigherOrderName = "map" | "filter" | "find" | "findIndex" | "some" | "every" | "sort";

export type ParsedFormula = { ok: true; ast: Expression; dependencies: string[] } | FormulaError;

export function isFormulaRichText(v: unknown): v is FormulaRichText {
  return typeof v === "object" && v !== null && (v as FormulaRichText).__rich === true && Array.isArray((v as FormulaRichText).segments);
}

export function isFormulaRowRef(v: unknown): v is FormulaRowRef {
  return typeof v === "object" && v !== null && (v as FormulaRowRef).__rowRef === true && typeof (v as FormulaRowRef).title === "string";
}

function isDateRange(v: unknown): v is FormulaDateRange {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !("__rich" in v) && !("__rowRef" in v)
    && "start" in v && typeof (v as FormulaDateRange).start === "string";
}

export function richPlainText(v: unknown): string {
  if (isFormulaRichText(v)) return v.segments.map(s => s.text).join("");
  if (isFormulaRowRef(v)) return v.title;
  if (isDateRange(v)) return v.start + (v.end ? " → " + v.end : "");
  if (Array.isArray(v)) return v.map(richPlainText).join(", ");
  return String(v ?? "");
}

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

const HIGHER_ORDER_FNS = new Set<HigherOrderName>(["map", "filter", "find", "findIndex", "some", "every", "sort"]);

const functions = new Map<string, FnSpec>([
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
const ALLOWED_METHODS = new Map<string, FnSpec>(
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

const RESERVED_IDENTIFIERS = new Set(["true", "false", "null", "and", "or", "not", "current", "index"]);
const FORBIDDEN_VAR_NAMES = new Set(["__proto__", "constructor", "prototype"]);

const STYLE_COLORS = new Set(["grey", "blue", "green", "teal", "gold", "orange", "red", "pink", "purple", "brown"]);
const SUPPORTED_CURRENCIES = new Set([
  "USD", "EUR", "BRL", "CAD", "GBP", "JPY", "CNY", "KRW", "INR", "AUD", "CHF",
  "MXN", "ARS", "SEK", "NOK", "DKK", "PLN", "TRY", "NZD", "SGD", "HKD",
]);

const MAX_LENGTH = 16_384;
const MAX_TOKENS = 1024;
const MAX_OUTPUT = 65_536;
const MAX_DEPTH = 96;
const MAX_STEPS = 16_384;
const MAX_REGEX_PATTERN = 256;
const MAX_REGEX_INPUT = 4096;
const MAX_SEGMENTS = 1024;
/** One query's regex work, in estimated character steps. Past it, a query that is also slow in practice stops. */
const MAX_REGEX_WORK = 2 ** 28;
const MAX_REGEX_MS = 500;

class Diagnostic extends Error {
  pos: number;
  constructor(error: string, pos: number) {
    super(error);
    this.pos = pos;
  }
}

function failure(e: unknown): FormulaError {
  return { ok: false, error: e instanceof Error ? e.message : "Invalid formula", pos: e instanceof Diagnostic ? e.pos : 0 };
}

interface Token { type: "number" | "word" | "string" | "operator" | "end"; text: string; pos: number; end: number }

function tokenize(s: string): Token[] {
  if (s.length > MAX_LENGTH) throw new Diagnostic("Formula is too long", MAX_LENGTH);
  const number = /(?:\d+(?:\.\d+|\.(?![A-Za-z_]))?|\.\d+)(?:[eE][+-]?\d+)?/y;
  const word = /[A-Za-z_][A-Za-z_0-9]*/y;
  const operator = /==|!=|<=|>=|&&|\|\||[+*/%^!<>?:(),[\].-]/y;
  const escapes: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "\\": "\\", "'": "'", '"': '"', "/": "/" };
  const tokens: Token[] = [];
  let i = 0;
  while (i < s.length) {
    if (/\s/.test(s[i])) { i++; continue; }
    if (tokens.length >= MAX_TOKENS) throw new Diagnostic("Too many terms", i);
    const pos = i;
    if (s[i] === '"' || s[i] === "'") {
      const quote = s[i++];
      let text = "";
      while (i < s.length && s[i] !== quote) {
        if (s[i] !== "\\") { text += s[i++]; continue; }
        const c = s[++i];
        if (c === "u" && /^[a-fA-F0-9]{4}$/.test(s.slice(i + 1, i + 5))) {
          text += String.fromCharCode(parseInt(s.slice(i + 1, i + 5), 16));
          i += 5;
        } else if (Object.hasOwn(escapes, c)) text += escapes[s[i++]];
        else throw new Diagnostic("Invalid escape", i - 1);
      }
      if (i === s.length) throw new Diagnostic("Unclosed quote", pos);
      tokens.push({ type: "string", text, pos, end: ++i });
    } else {
      const isNum = /\d/.test(s[i]) || (s[i] === "." && /\d/.test(s[i + 1] ?? ""));
      const re = isNum ? number : /[A-Za-z_]/.test(s[i]) ? word : operator;
      re.lastIndex = i;
      const match = re.exec(s);
      if (!match) throw new Diagnostic("Unexpected character " + s[i], i);
      i = re.lastIndex;
      tokens.push({ type: re === number ? "number" : re === word ? "word" : "operator", text: match[0], pos, end: i });
    }
  }
  tokens.push({ type: "end", text: "", pos: i, end: i });
  return tokens;
}

/** Only rewrite top-level prop() arguments, never text inside strings or related-row .prop() calls. */
export function renameFormulaProperty(source: string, from: string, to: string, stableIds?: ReadonlySet<string>): string {
  let tokens: Token[];
  try { tokens = tokenize(source); } catch { return source; }
  let result = "", start = 0;
  for (let i = 2; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== "string" || stableIds?.has(t.text) || t.text.normalize("NFC").toLowerCase() !== from.normalize("NFC").toLowerCase()) continue;
    if (i >= 3 && tokens[i - 3].type === "operator" && tokens[i - 3].text === ".") continue;
    if (tokens[i - 2].type === "word" && tokens[i - 2].text === "prop" && tokens[i - 1].text === "(" && tokens[i + 1].text === ")") {
      result += source.slice(start, t.pos) + JSON.stringify(to);
      start = t.end;
    }
  }
  return result + source.slice(start);
}

function assertValidVarName(tok: Token) {
  if (
    tok.type !== "word"
    || RESERVED_IDENTIFIERS.has(tok.text)
    || FORBIDDEN_VAR_NAMES.has(tok.text)
    || Object.hasOwn(Object.prototype, tok.text)
  ) {
    throw new Diagnostic("Invalid variable name " + (tok.text || ""), tok.pos);
  }
}

function withScope(base: ReadonlySet<string>, extra: readonly string[]): Set<string> {
  const next = new Set(base);
  for (const name of extra) next.add(name);
  return next;
}

const precedence = new Map([
  ["or", "||"], ["and", "&&"], ["==", "!="], ["<", "<=", ">", ">="], ["+", "-"], ["*", "/", "%"], ["^"],
].flatMap((ops, i) => ops.map(op => [op, i + 1] as const)));

export function parseFormula(source: string): ParsedFormula {
  try {
    const tokens = tokenize(source);
    const refs = new Set<string>();
    let i = 0;
    const at = (op: string) => tokens[i].type === "operator" && tokens[i].text === op;
    const expect = (op: string) => {
      if (!at(op)) throw new Diagnostic("Expected " + op, tokens[i].pos);
      i++;
    };

    function parseHigherOrderArgs(name: HigherOrderName, listExpr: Expression, pos: number, depth: number, scope: ReadonlySet<string>): Expression {
      const lambdaScope = withScope(scope, ["current", "index"]);
      if (name === "sort") {
        let body: Expression | undefined;
        let dir: Expression | undefined;
        if (!at(")")) {
          body = expression(0, depth + 1, lambdaScope);
          if (at(",")) {
            i++;
            dir = expression(0, depth + 1, scope);
          }
        }
        expect(")");
        return { op: "lambda", pos, name, list: listExpr, body, dir };
      }
      if (at(")")) throw new Diagnostic("Expected " + functions.get(name)!.signature, pos);
      const body = expression(0, depth + 1, lambdaScope);
      expect(")");
      return { op: "lambda", pos, name, list: listExpr, body };
    }

    function primary(depth: number, scope: ReadonlySet<string>): Expression {
      const { type, text, pos } = tokens[i++];
      if (type === "number") {
        if (!Number.isFinite(Number(text))) throw new Diagnostic("Number is too large", pos);
        return { op: "literal", pos, value: Number(text) };
      }
      if (type === "string") return { op: "literal", pos, value: text };
      if (text === "true" || text === "false" || text === "null") return { op: "literal", pos, value: text === "null" ? null : text === "true" };
      if (text === "(") {
        const sub = expression(0, depth + 1, scope);
        expect(")");
        return sub;
      }
      if (text === "[") {
        const items: Expression[] = [];
        if (!at("]")) {
          items.push(expression(0, depth + 1, scope));
          while (at(",")) { i++; items.push(expression(0, depth + 1, scope)); }
        }
        expect("]");
        return { op: "list", pos, items };
      }
      if (text === "!" || text === "-" || text === "+" || text === "not") {
        const name = text === "-" ? "negate" : text === "+" ? "positive" : "not";
        return { op: "call", pos, name, args: [expression(7, depth + 1, scope)] };
      }
      if (type !== "word") throw new Diagnostic("Expected a value or function", pos);
      if (scope.has(text) && !at("(")) {
        return { op: "var", pos, name: text };
      }
      if (text === "let") {
        expect("(");
        const nameTok = tokens[i++];
        assertValidVarName(nameTok);
        expect(",");
        const value = expression(0, depth + 1, scope);
        expect(",");
        const body = expression(0, depth + 1, withScope(scope, [nameTok.text]));
        expect(")");
        return { op: "lets", pos, bindings: [{ name: nameTok.text, pos: nameTok.pos, value }], body };
      }
      if (text === "lets") {
        expect("(");
        const bindings: { name: string; pos: number; value: Expression }[] = [];
        let curScope = scope;
        while (true) {
          const isNextBinding = bindings.length === 0 || (tokens[i + 1]?.type === "operator" && tokens[i + 1].text === ",");
          if (!isNextBinding) break;
          const nameTok = tokens[i++];
          assertValidVarName(nameTok);
          expect(",");
          const value = expression(0, depth + 1, curScope);
          expect(",");
          bindings.push({ name: nameTok.text, pos: nameTok.pos, value });
          curScope = withScope(curScope, [nameTok.text]);
        }
        const body = expression(0, depth + 1, curScope);
        expect(")");
        return { op: "lets", pos, bindings, body };
      }
      const fn = functions.get(text);
      if (!fn) throw new Diagnostic("Unknown function " + text, pos);
      expect("(");
      if (text === "prop") {
        const arg = tokens[i++];
        if (arg.type !== "string") throw new Diagnostic('Use prop("Property name")', arg.pos);
        expect(")");
        refs.add(arg.text);
        return { op: "prop", pos, name: arg.text };
      }
      if (HIGHER_ORDER_FNS.has(text as HigherOrderName)) {
        if (at(")")) throw new Diagnostic("Expected " + fn.signature, pos);
        const listExpr = expression(0, depth + 1, scope);
        if (text === "sort") {
          let body: Expression | undefined;
          let dir: Expression | undefined;
          if (at(",")) {
            i++;
            body = expression(0, depth + 1, withScope(scope, ["current", "index"]));
            if (at(",")) {
              i++;
              dir = expression(0, depth + 1, scope);
            }
          }
          expect(")");
          return { op: "lambda", pos, name: "sort", list: listExpr, body, dir };
        }
        if (!at(",")) throw new Diagnostic("Expected " + fn.signature, pos);
        i++;
        return parseHigherOrderArgs(text as HigherOrderName, listExpr, pos, depth, scope);
      }
      const args: Expression[] = [];
      if (!at(")")) {
        args.push(expression(0, depth + 1, scope));
        while (at(",")) { i++; args.push(expression(0, depth + 1, scope)); }
      }
      expect(")");
      if (args.length < fn.min || args.length > fn.max) throw new Diagnostic("Expected " + fn.signature, pos);
      return { op: "call", pos, name: text, args };
    }

    function postfix(depth: number, scope: ReadonlySet<string>): Expression {
      let expr = primary(depth, scope);
      while (at(".")) {
        const dotPos = tokens[i++].pos;
        const member = tokens[i++];
        if (member.type !== "word") throw new Diagnostic("Expected a method name after '.'", dotPos);
        const spec = ALLOWED_METHODS.get(member.text);
        if (!spec) throw new Diagnostic("Unknown method " + member.text, dotPos);
        expect("(");
        if (member.text === "prop") {
          const arg = tokens[i++];
          if (arg.type !== "string") throw new Diagnostic('Use .prop("Property name")', arg.pos);
          expect(")");
          expr = { op: "memberProp", pos: dotPos, target: expr, name: arg.text };
          continue;
        }
        if (HIGHER_ORDER_FNS.has(member.text as HigherOrderName)) {
          expr = parseHigherOrderArgs(member.text as HigherOrderName, expr, dotPos, depth + 1, scope);
          continue;
        }
        const extraArgs: Expression[] = [];
        if (!at(")")) {
          extraArgs.push(expression(0, depth + 1, scope));
          while (at(",")) { i++; extraArgs.push(expression(0, depth + 1, scope)); }
        }
        expect(")");
        if (extraArgs.length < spec.min || extraArgs.length > spec.max) {
          throw new Diagnostic("Expected " + spec.signature, dotPos);
        }
        expr = { op: "call", pos: dotPos, name: member.text, args: [expr, ...extraArgs] };
      }
      return expr;
    }

    function expression(min: number, depth: number, scope: ReadonlySet<string>): Expression {
      if (depth > MAX_DEPTH) throw new Diagnostic("Formula is nested too deeply", tokens[i].pos);
      let left = postfix(depth, scope);
      for (;;) {
        const { text, pos, type } = tokens[i];
        const rank = type === "string" ? undefined : precedence.get(text);
        if (!rank || rank < min) break;
        i++;
        const right = expression(text === "^" ? rank : rank + 1, depth + 1, scope);
        left = { op: "call", pos, name: text, args: [left, right] };
      }
      if (min === 0 && at("?")) {
        const pos = tokens[i++].pos;
        const yes = expression(0, depth + 1, scope);
        expect(":");
        const no = expression(0, depth + 1, scope);
        left = { op: "call", pos, name: "if", args: [left, yes, no] };
      }
      return left;
    }

    const ast = expression(0, 0, new Set());
    if (tokens[i].type !== "end") throw new Diagnostic("Unexpected token " + tokens[i].text, tokens[i].pos);
    return { ok: true, ast, dependencies: [...refs] };
  } catch (e) {
    return failure(e);
  }
}

const isEmpty = (v: RuntimeValue): boolean => {
  if (v == null || v === "") return true;
  if (Array.isArray(v)) return !v.length;
  if (isFormulaRichText(v)) return richPlainText(v) === "";
  return false;
};

/** `walk` pays for the elements visited inside lists: variables let a short formula hold the same list many times over. */
type Budget = { left: number; steps: number; walk: number };

function spend(budget: Budget, n: number, pos: number) {
  if ((budget.walk -= n) < 0) throw new Diagnostic("Too much data for one formula", pos);
}

const text = (v: RuntimeValue, budget: Budget, pos: number): string => {
  if (isFormulaRichText(v)) return richPlainText(v);
  if (isFormulaRowRef(v)) return v.title;
  if (isDateRange(v)) return v.start + (v.end ? " → " + v.end : "");
  if (Array.isArray(v)) {
    return v.map((item) => {
      spend(budget, 1, pos);
      const s = text(item, budget, pos);
      if (!Array.isArray(item)) spend(budget, s.length, pos);
      return s;
    }).join(", ");
  }
  return String(v ?? "");
};

function valuesEqual(a: RuntimeValue, b: RuntimeValue, budget: Budget, pos: number): boolean {
  if (a === b) return true;
  if (isFormulaRowRef(a) && isFormulaRowRef(b)) return a.id === b.id && a.title === b.title;
  if (isFormulaRowRef(a) && typeof b === "string") return a.title === b;
  if (typeof a === "string" && isFormulaRowRef(b)) return a === b.title;
  if (isFormulaRichText(a) && isFormulaRichText(b)) {
    return a.segments.length === b.segments.length && JSON.stringify(a.segments) === JSON.stringify(b.segments);
  }
  if (isFormulaRichText(a) && typeof b === "string") return richPlainText(a) === b;
  if (typeof a === "string" && isFormulaRichText(b)) return a === richPlainText(b);
  if (isDateRange(a) && isDateRange(b)) return a.start === b.start && (a.end ?? null) === (b.end ?? null);
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, idx) => {
      spend(budget, 1, pos);
      return valuesEqual(item, b[idx], budget, pos);
    });
  }
  return false;
}

interface SortKey { value: RuntimeValue; empty: boolean; text: string }
/** Read once per item, so a sort doesn't walk a list again for each comparison. */
const sortKey = (value: RuntimeValue, budget: Budget, pos: number): SortKey =>
  ({ value, empty: isEmpty(value), text: isDateRange(value) ? value.start : text(value, budget, pos) });

function compareSortKeys(a: SortKey, b: SortKey): number {
  if (a.empty || b.empty) return a.empty && b.empty ? 0 : a.empty ? 1 : -1;
  if (typeof a.value === "number" && typeof b.value === "number") return a.value - b.value;
  if (typeof a.value === "boolean" && typeof b.value === "boolean") return Number(a.value) - Number(b.value);
  return a.text < b.text ? -1 : a.text > b.text ? 1 : 0;
}

const dayMs = 86_400_000;
const durations = new Map([["millisecond", 1], ["second", 1000], ["minute", 60_000], ["hour", 3_600_000], ["day", dayMs], ["week", dayMs * 7]]);
const months = new Map([["month", 1], ["quarter", 3], ["year", 12]]);

function extractDateString(value: RuntimeValue, pos: number): string {
  if (isDateRange(value)) return value.start;
  if (typeof value === "string") return value;
  throw new Diagnostic("Expected an ISO date", pos);
}

function asDate(value: RuntimeValue, pos: number): Date {
  const s = extractDateString(value, pos);
  if (!/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?)?$/.test(s)) throw new Diagnostic("Expected an ISO date", pos);
  const day = s.slice(0, 10);
  const date = new Date(s.includes("T") && !/(Z|[+-]\d\d:\d\d)$/.test(s) ? s + "Z" : s);
  if (!Number.isFinite(date.getTime()) || new Date(day).toISOString().slice(0, 10) !== day || s.slice(11, 13) === "24") throw new Diagnostic("Invalid date", pos);
  return date;
}

function isoWeek(d: Date): number {
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNr = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNr + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstDayNr = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNr + 3);
  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * dayMs));
}

/** Moving one month forward from January 31 lands on the last day of February. */
function shiftMonths(date: Date, count: number): Date {
  const d = new Date(date);
  d.setUTCMonth(d.getUTCMonth() + count, 1);
  const end = new Date(d);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  d.setUTCDate(Math.min(date.getUTCDate(), end.getUTCDate()));
  return d;
}

function dateOperation(name: string, args: RuntimeValue[], pos: number, budget: Budget): RuntimeValue {
  const [a, b, c] = args;
  if (name === "parseDate") {
    if (typeof a !== "string") throw new Diagnostic("Expected a date string", pos);
    const trimmed = a.trim().replace(/^(\d{4}-\d\d-\d\d)\s+(\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?)$/, "$1T$2");
    const parsed = asDate(trimmed, pos);
    return trimmed.length === 10 ? trimmed : parsed.toISOString();
  }
  if (name === "fromTimestamp") {
    if (typeof a !== "number" || !Number.isFinite(a)) throw new Diagnostic("Expected a finite timestamp", pos);
    const d = new Date(a);
    if (!Number.isFinite(d.getTime()) || d.getUTCFullYear() < 0 || d.getUTCFullYear() > 9999) throw new Diagnostic("Date out of range", pos);
    return d.toISOString();
  }
  if (name === "dateRange") {
    const startStr = extractDateString(a, pos);
    const endStr = extractDateString(b, pos);
    const startDate = asDate(startStr, pos);
    const endDate = asDate(endStr, pos);
    if (endDate.getTime() < startDate.getTime()) throw new Diagnostic("Date range ends before it starts", pos);
    return { start: startStr, end: endStr };
  }
  if (name === "dateStart") {
    if (a == null) return null;
    const s = extractDateString(a, pos);
    asDate(s, pos);
    return s;
  }
  if (name === "dateEnd") {
    if (a == null) return null;
    if (isDateRange(a)) {
      const target = a.end ?? a.start;
      asDate(target, pos);
      return target;
    }
    const s = extractDateString(a, pos);
    asDate(s, pos);
    return s;
  }

  const d = asDate(a, pos);
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate();
  switch (name) {
    case "year": return y;
    case "month": return m;
    case "day":
    case "date": return day;
    case "weekday":
    case "dayOfWeek": {
      const wd = d.getUTCDay();
      return wd === 0 ? 7 : wd;
    }
    case "week": return isoWeek(d);
    case "hour": return d.getUTCHours();
    case "minute": return d.getUTCMinutes();
    case "timestamp": return d.getTime();
    case "formatDate": {
      if (typeof b !== "string" || b.length > 256) throw new Diagnostic("Expected a short date format", pos);
      const iso = d.toISOString();
      const h24 = d.getUTCHours();
      const h12 = h24 % 12 || 12;
      const fields: Record<string, string> = {
        YYYY: iso.slice(0, 4), YY: iso.slice(2, 4), MM: iso.slice(5, 7), M: String(m), DD: iso.slice(8, 10), D: String(day),
        HH: iso.slice(11, 13), H: String(h24), hh: String(h12).padStart(2, "0"), h: String(h12),
        mm: iso.slice(14, 16), ss: iso.slice(17, 19), A: h24 >= 12 ? "PM" : "AM", a: h24 >= 12 ? "pm" : "am",
      };
      return b.replace(/\[[^\]]*\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|ss|A|a/g, token => {
        if (token.startsWith("[")) return token.slice(1, -1);
        if (Object.hasOwn(fields, token)) return fields[token];
        const width = token.length === 3 ? "short" : "long";
        return d.toLocaleString("en", { timeZone: "UTC", ...(token[0] === "M" ? { month: width } : { weekday: width }) });
      });
    }
  }
  const unit = text(c, budget, pos).trim().toLowerCase().replace(/s$/, "");
  const scale = durations.get(unit), stride = months.get(unit);
  if (!scale && !stride) throw new Diagnostic("Unknown date unit " + unit, pos);
  if (name === "dateBetween") {
    const other = asDate(b, pos);
    if (scale) return Math.trunc((d.getTime() - other.getTime()) / scale) || 0;
    const [later, earlier] = d >= other ? [d, other] : [other, d];
    let n = (later.getUTCFullYear() - earlier.getUTCFullYear()) * 12 + later.getUTCMonth() - earlier.getUTCMonth();
    if (shiftMonths(earlier, n) > later) n--;
    return Math.trunc(n / stride!) * (d >= other ? 1 : -1) || 0;
  }
  if (typeof b !== "number" || !Number.isInteger(b)) throw new Diagnostic("Expected a whole number of date units", pos);
  const n = name === "dateAdd" ? b : -b;
  const result = stride ? shiftMonths(d, stride * n) : new Date(d.getTime() + n * scale!);
  if (!(result.getUTCFullYear() >= 0 && result.getUTCFullYear() <= 9999)) throw new Diagnostic("Date out of range", pos);
  const iso = result.toISOString();
  const baseStr = extractDateString(a, pos);
  return baseStr.length === 10 && (!scale || scale >= dayMs) ? iso.slice(0, 10) : iso;
}

// ---------------------------------------------------------------- ReDoS-Safe Regex Compiler

const MAX_VARIABLE_QUANTIFIERS = 6;
const MAX_BRANCH_FACTOR = 64;
const MAX_OVERLAPPING_OPTIONALS = 3;
type AtomKind = "literal" | "class" | "shorthand" | "dot" | "group" | "anchor";
interface AtomInfo {
  kind: AtomKind;
  text: string;
  quantified: boolean;
  variableRepeatable: boolean;
  nullable: boolean;
  lazy?: boolean;
  /** What a group can start with, when that's one known atom. */
  lead?: AtomInfo;
}
interface GroupFrame {
  hasQuantifier: boolean;
  hasVariableRepeatable: boolean;
  hasAlternation: boolean;
  hasInnerAlternation: boolean;
  branches: string[];
  currentBranch: string;
  currentBranchNullable: boolean;
  anyBranchNullable: boolean;
  varRepsInBranch: AtomInfo[];
  optionalsInBranch: AtomInfo[];
  hasLazyRepeat: boolean;
  first: AtomInfo | null;
  curAtom: AtomInfo | null;
}

function readQuantifier(
  pattern: string,
  start: number,
  pos: number,
): { end: number; repeatable: boolean; variable: boolean; nullable: boolean; lazy: boolean } | null {
  const ch = pattern[start];
  if (ch === "*" || ch === "+") {
    const end = pattern[start + 1] === "?" ? start + 2 : start + 1;
    return { end, repeatable: true, variable: true, nullable: ch === "*", lazy: end === start + 2 };
  }
  if (ch === "?") {
    const end = pattern[start + 1] === "?" ? start + 2 : start + 1;
    return { end, repeatable: false, variable: true, nullable: true, lazy: end === start + 2 };
  }
  if (ch === "{") {
    const m = /^\{(\d+)(?:,(\d*))?\}\??/.exec(pattern.slice(start));
    if (!m) return null;
    const min = Number(m[1]);
    const max = m[2] === undefined ? min : m[2] === "" ? Infinity : Number(m[2]);
    if (min > 1000 || (Number.isFinite(max) && max > 1000)) {
      throw new Diagnostic("Unsafe regex: repetition count too large", pos);
    }
    return { end: start + m[0].length, repeatable: max > 1, variable: min !== max, nullable: min === 0, lazy: m[0].endsWith("?") };
  }
  return null;
}

/** Quantified alternations only allow plain literal branches with distinct non-empty leading chars (case-insensitive safe-by-default). */
function branchesMayOverlap(branches: string[]): boolean {
  const seenFirst = new Set<string>();
  for (const branch of branches) {
    if (!branch || /[\[\\.(\^$]/.test(branch)) return true;
    const first = branch[0].toLowerCase();
    if (seenFirst.has(first)) return true;
    seenFirst.add(first);
  }
  return false;
}

type AtomBucket =
  | { kind: "lit"; ch: string }
  | { kind: "digit" | "alpha" | "space" | "any" };

function atomBucket(a: AtomInfo): AtomBucket {
  if (a.kind === "literal") {
    if (a.text.length === 1) return { kind: "lit", ch: a.text };
    if (a.text.length === 2 && a.text[0] === "\\" && !/[xuc0-9a-zA-Z]/.test(a.text[1])) {
      return { kind: "lit", ch: a.text[1] };
    }
    return { kind: "any" };
  }
  if (a.kind === "shorthand") {
    if (a.text === "\\d") return { kind: "digit" };
    if (a.text === "\\s") return { kind: "space" };
    return { kind: "any" };
  }
  if (a.kind === "class") {
    if (a.text === "[0-9]") return { kind: "digit" };
    if (a.text === "[a-z]" || a.text === "[A-Z]" || a.text === "[a-zA-Z]" || a.text === "[A-Za-z]") {
      return { kind: "alpha" };
    }
    return { kind: "any" };
  }
  return { kind: "any" };
}

function litMatchesBucket(ch: string, bucket: "digit" | "alpha" | "space"): boolean {
  if (bucket === "digit") return /^[0-9]$/.test(ch);
  if (bucket === "alpha") return /^[a-zA-Z]$/.test(ch);
  return /^\s$/.test(ch);
}

function atomsMayOverlap(a: AtomInfo, b: AtomInfo): boolean {
  const ba = atomBucket(a);
  const bb = atomBucket(b);
  if (ba.kind === "any" || bb.kind === "any") return true;
  if (ba.kind === "lit" && bb.kind === "lit") return ba.ch.toLowerCase() === bb.ch.toLowerCase();
  if (ba.kind === "lit" && bb.kind !== "lit") return litMatchesBucket(ba.ch, bb.kind);
  if (bb.kind === "lit" && ba.kind !== "lit") return litMatchesBucket(bb.ch, ba.kind);
  return ba.kind === bb.kind;
}

function readRegexEscape(
  pattern: string,
  start: number,
  inClass: boolean,
  pos: number,
): { end: number; raw: string; kind: AtomKind; decoded?: string } {
  const next = pattern[start + 1];
  if (next === undefined) throw new Diagnostic("Invalid regex escape", pos);
  if (!inClass && (/[1-9]/.test(next) || next === "k")) {
    throw new Diagnostic("Unsafe regex: backreferences are not allowed", pos);
  }
  const rest = pattern.slice(start);
  if (next === "x") {
    const m = /^\\x([0-9a-fA-F]{2})/.exec(rest);
    if (m) return { end: start + m[0].length, raw: m[0], kind: "literal", decoded: String.fromCharCode(parseInt(m[1], 16)) };
    return { end: start + 2, raw: "\\x", kind: "literal" };
  }
  if (next === "u") {
    if (pattern[start + 2] === "{") {
      throw new Diagnostic("Unsafe regex: Unicode code-point escapes require unsupported u flag", pos);
    }
    const m4 = /^\\u([0-9a-fA-F]{4})/.exec(rest);
    if (m4) return { end: start + m4[0].length, raw: m4[0], kind: "literal", decoded: String.fromCharCode(parseInt(m4[1], 16)) };
    return { end: start + 2, raw: "\\u", kind: "literal" };
  }
  if (next === "c") {
    const mc = /^\\c([a-zA-Z])/.exec(rest);
    if (mc) return { end: start + mc[0].length, raw: mc[0], kind: "shorthand" };
    return { end: start + 2, raw: "\\c", kind: "shorthand" };
  }
  if (next === "p" || next === "P") {
    if (pattern[start + 2] === "{") {
      throw new Diagnostic("Unsafe regex: Unicode property escapes require unsupported u flag", pos);
    }
    return { end: start + 2, raw: "\\" + next, kind: "shorthand" };
  }
  if (next === "0") {
    const mo = /^\\0[0-7]{0,2}/.exec(rest);
    if (mo) return { end: start + mo[0].length, raw: mo[0], kind: "shorthand" };
  }
  const kind: AtomKind = /[dDwWsS]/.test(next) ? "shorthand" : !inClass && /[bB]/.test(next) ? "anchor" : "literal";
  const decoded =
    kind === "literal" && !/[a-zA-Z0-9]/.test(next)
      ? next
      : next === "t"
        ? "\t"
        : next === "n"
          ? "\n"
          : next === "r"
            ? "\r"
            : next === "f"
              ? "\f"
              : next === "v"
                ? "\v"
                : undefined;
  return { end: start + 2, raw: "\\" + next, kind, decoded };
}

function finalizeCurAtom(frame: GroupFrame) {
  const cur = frame.curAtom;
  if (!cur) return;
  if (cur.variableRepeatable) {
    frame.varRepsInBranch.push(cur);
  } else if (!cur.nullable) {
    // A mandatory non-empty separator clears only prior variable repeatables provably disjoint from it.
    frame.varRepsInBranch = frame.varRepsInBranch.filter((prev) => atomsMayOverlap(prev, cur));
    frame.optionalsInBranch = frame.optionalsInBranch.filter((prev) => leadsMayOverlap(prev, cur));
  } else if (cur.kind !== "anchor") frame.optionalsInBranch.push(cur);
  if (!cur.nullable) frame.currentBranchNullable = false;
}

function pushAtom(frame: GroupFrame, kind: AtomKind, text: string) {
  finalizeCurAtom(frame);
  frame.curAtom = { kind, text, quantified: false, variableRepeatable: false, nullable: kind === "anchor" };
  frame.first ??= frame.curAtom;
}

const leadsMayOverlap = (a: AtomInfo, b: AtomInfo) => atomsMayOverlap(a.lead ?? a, b.lead ?? b);

/**
 * Optional parts that can match the same text as the repeat after them each double its backtracking. So does an
 * optional group around a lazy repeat that can be empty: it has two ways to match nothing at every position.
 */
function checkOptionals(frame: GroupFrame, repeat: AtomInfo, emptyLazy: boolean, pos: number) {
  const before = frame.optionalsInBranch.filter((prev) => leadsMayOverlap(prev, repeat));
  const stacked = before.filter((a) => before.some((b) => a !== b && leadsMayOverlap(a, b))).length;
  if (stacked > MAX_OVERLAPPING_OPTIONALS || (emptyLazy && before.length)) {
    throw new Diagnostic("Unsafe regex: overlapping optional groups are not allowed", pos);
  }
}

/** Shared by every row of a query, so a pattern that is merely slow on one row can't add up to a stall. */
export interface RegexBudget { work: number; ms: number }
export const regexBudget = (): RegexBudget => ({ work: 0, ms: 0 });

function runRegex<T>(pattern: string, flags: string, input: string, budget: RegexBudget, pos: number, run: (re: RegExp) => T): T {
  const { re, repeats, branches } = compileSafeRegex(pattern, flags, pos);
  // The estimate alone would refuse quick patterns over many rows: most fail at their first character.
  if (budget.work > MAX_REGEX_WORK && budget.ms > MAX_REGEX_MS) throw new Diagnostic("Too much text for this regex", pos);
  budget.work += input.length * (repeats ? input.length : 1) * branches;
  const started = performance.now();
  try {
    return run(re);
  } finally {
    budget.ms += performance.now() - started;
  }
}

function compileSafeRegex(pattern: string, flags: string, pos: number): { re: RegExp; repeats: boolean; branches: number } {
  if (pattern.length > MAX_REGEX_PATTERN) {
    throw new Diagnostic(`Regex pattern is too long (max ${MAX_REGEX_PATTERN} chars)`, pos);
  }
  const makeFrame = (): GroupFrame => ({
    hasQuantifier: false,
    hasVariableRepeatable: false,
    hasAlternation: false,
    hasInnerAlternation: false,
    branches: [],
    currentBranch: "",
    currentBranchNullable: true,
    anyBranchNullable: false,
    varRepsInBranch: [],
    optionalsInBranch: [],
    hasLazyRepeat: false,
    first: null,
    curAtom: null,
  });
  const stack: GroupFrame[] = [makeFrame()];
  let inClass = false;
  let dotStarCount = 0;
  let variableQuantifiers = 0;
  let branchBudget = 1;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    const top = stack[stack.length - 1];
    if (ch === "\\") {
      const esc = readRegexEscape(pattern, i, inClass, pos);
      if (inClass) {
        if (top.curAtom) top.curAtom.text += esc.raw;
      } else {
        top.currentBranch += esc.raw;
        pushAtom(top, esc.kind, esc.decoded ?? esc.raw);
      }
      i = esc.end - 1;
      continue;
    }
    if (inClass) {
      if (top.curAtom) top.curAtom.text += ch;
      if (ch === "]") inClass = false;
      continue;
    }
    if (ch === "[") {
      inClass = true;
      top.currentBranch += "[";
      pushAtom(top, "class", "[");
      continue;
    }
    if (ch === "(") {
      finalizeCurAtom(top);
      top.curAtom = null;
      stack.push(makeFrame());
      if (pattern[i + 1] === "?") {
        const p2 = pattern[i + 2];
        const p3 = pattern[i + 3];
        if (p2 === "=" || p2 === "!" || (p2 === "<" && (p3 === "=" || p3 === "!"))) {
          throw new Diagnostic("Unsafe regex: lookaround assertions are not allowed", pos);
        }
        // Skip non-capturing prefix marker without letting it pollute branch text.
        if (p2 === ":") i += 2;
      }
      continue;
    }
    if (ch === "|") {
      finalizeCurAtom(top);
      if (top.currentBranchNullable) top.anyBranchNullable = true;
      top.hasAlternation = true;
      top.branches.push(top.currentBranch);
      top.currentBranch = "";
      top.currentBranchNullable = true;
      top.varRepsInBranch = [];
      top.optionalsInBranch = [];
      top.curAtom = null;
      continue;
    }
    if (ch === ")") {
      if (stack.length <= 1) throw new Diagnostic("Invalid regex pattern", pos);
      const finished = stack.pop()!;
      finalizeCurAtom(finished);
      if (finished.currentBranchNullable) finished.anyBranchNullable = true;
      finished.branches.push(finished.currentBranch);
      const q = readQuantifier(pattern, i + 1, pos);
      const parent = stack[stack.length - 1];
      const groupNullable = (!!q && q.nullable) || finished.anyBranchNullable;
      const groupAtom: AtomInfo = { kind: "group", text: "(", quantified: !!q, variableRepeatable: false, nullable: groupNullable,
        ...(!finished.hasAlternation && finished.first && !finished.first.nullable && { lead: finished.first.lead ?? finished.first }) };
      if (
        finished.hasAlternation &&
        (finished.anyBranchNullable ||
          finished.hasInnerAlternation ||
          finished.hasQuantifier ||
          branchesMayOverlap(finished.branches))
      ) {
        if ((branchBudget *= Math.max(2, finished.branches.length)) > MAX_BRANCH_FACTOR) {
          throw new Diagnostic("Unsafe regex: too many overlapping or nullable alternations", pos);
        }
      }
      if (q) {
        if (q.repeatable && (finished.hasQuantifier || finished.anyBranchNullable)) {
          throw new Diagnostic("Unsafe regex: nested quantifiers are not allowed", pos);
        }
        if (q.repeatable && (finished.hasInnerAlternation || (finished.hasAlternation && branchesMayOverlap(finished.branches)))) {
          throw new Diagnostic("Unsafe regex: overlapping quantified alternation is not allowed", pos);
        }
        if (q.variable) {
          if (q.repeatable) {
            if (++variableQuantifiers > MAX_VARIABLE_QUANTIFIERS) {
              throw new Diagnostic("Unsafe regex: too many variable quantifiers", pos);
            }
          } else if ((branchBudget *= 2) > MAX_BRANCH_FACTOR) {
            throw new Diagnostic("Unsafe regex: too many branching quantifiers or alternations", pos);
          }
        }
        i = q.end - 1;
      }
      const isVarRep = (!!q && q.variable && q.repeatable) || finished.hasVariableRepeatable;
      if (isVarRep && parent.varRepsInBranch.some((prev) => atomsMayOverlap(prev, groupAtom))) {
        throw new Diagnostic("Unsafe regex: overlapping variable quantifiers are not allowed", pos);
      }
      if (isVarRep) checkOptionals(parent, groupAtom, !!q?.nullable && finished.anyBranchNullable && finished.hasLazyRepeat, pos);
      groupAtom.variableRepeatable = isVarRep;
      if (finished.hasLazyRepeat) parent.hasLazyRepeat = true;
      parent.first ??= groupAtom;
      if ((q && (q.variable || q.nullable)) || finished.hasQuantifier) parent.hasQuantifier = true;
      if (finished.hasAlternation || finished.hasInnerAlternation) parent.hasInnerAlternation = true;
      if (isVarRep) parent.hasVariableRepeatable = true;
      parent.curAtom = groupAtom;
      parent.currentBranch += "(";
      continue;
    }
    const q = readQuantifier(pattern, i, pos);
    if (q) {
      if (!top.curAtom || top.curAtom.quantified) {
        throw new Diagnostic("Unsafe regex: chained quantifiers are not allowed", pos);
      }
      if (q.variable) {
        if (q.repeatable) {
          if (++variableQuantifiers > MAX_VARIABLE_QUANTIFIERS) {
            throw new Diagnostic("Unsafe regex: too many variable quantifiers", pos);
          }
        } else if ((branchBudget *= 2) > MAX_BRANCH_FACTOR) {
          throw new Diagnostic("Unsafe regex: too many branching quantifiers or alternations", pos);
        }
      }
      const isVarRep = q.variable && q.repeatable;
      if (isVarRep && top.varRepsInBranch.some((prev) => atomsMayOverlap(prev, top.curAtom!))) {
        throw new Diagnostic("Unsafe regex: overlapping variable quantifiers are not allowed", pos);
      }
      if (isVarRep) {
        checkOptionals(top, top.curAtom, false, pos);
        if (q.lazy) top.hasLazyRepeat = true;
      }
      if (top.curAtom.kind === "dot" && q.repeatable && ++dotStarCount > 2) {
        throw new Diagnostic("Unsafe regex: too many unbounded wildcard repetitions", pos);
      }
      if (q.variable || q.nullable) top.hasQuantifier = true;
      if (q.nullable) top.curAtom.nullable = true;
      if (isVarRep) {
        top.curAtom.variableRepeatable = true;
        top.hasVariableRepeatable = true;
      }
      top.curAtom.quantified = true;
      i = q.end - 1;
      continue;
    }
    top.currentBranch += ch;
    const kind: AtomKind = ch === "." ? "dot" : ch === "^" || ch === "$" ? "anchor" : "literal";
    pushAtom(top, kind, ch);
  }
  try {
    return { re: new RegExp(pattern, flags), repeats: variableQuantifiers > 0, branches: branchBudget };
  } catch {
    throw new Diagnostic("Invalid regex pattern", pos);
  }
}

// ---------------------------------------------------------------- Safe Rich Text & URLs

function isSafeFormulaUrl(raw: string): string | null {
  if (/[\x00-\x1f\x7f]/.test(raw)) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  const compact = trimmed.replace(/\s+/g, "");
  if (/^(?:javascript|data|vbscript|file|blob):/i.test(compact)) return null;
  if (/^\/[\\/]/.test(trimmed) || trimmed.startsWith("\\")) return null;
  if (trimmed.startsWith("/")) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === "https:" || parsed.protocol === "http:" ? trimmed : null;
    } catch {
      return null;
    }
  }
  if (/^mailto:/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "mailto:") return null;
      const addr = trimmed.slice(7).trim();
      return addr.length > 0 && !/[<>]/.test(addr) ? trimmed : null;
    } catch {
      return null;
    }
  }
  return null;
}

function toRichSegments(v: RuntimeValue, budget: Budget, pos: number): FormulaRichSegment[] {
  if (isFormulaRichText(v)) return v.segments.map(s => ({ ...s }));
  return [{ text: text(v, budget, pos) }];
}

function applyStyleToken(seg: FormulaRichSegment, rawToken: string, pos: number) {
  const token = rawToken.trim().toLowerCase();
  if (token === "b") { seg.bold = true; return; }
  if (token === "i") { seg.italic = true; return; }
  if (token === "u") { seg.underline = true; return; }
  if (token === "s") { seg.strikethrough = true; return; }
  if (token === "c") { seg.code = true; return; }
  if (token.endsWith("_background")) {
    const base = token.slice(0, -11) === "gray" ? "grey" : token.slice(0, -11);
    if (!STYLE_COLORS.has(base)) throw new Diagnostic("Unknown background style " + rawToken, pos);
    seg.background = base;
    return;
  }
  const normalized = token === "gray" ? "grey" : token;
  if (STYLE_COLORS.has(normalized)) { seg.color = normalized; return; }
  throw new Diagnostic("Unknown style " + rawToken, pos);
}

function removeStyleToken(seg: FormulaRichSegment, rawToken: string, pos: number) {
  const token = rawToken.trim().toLowerCase();
  if (token === "b") { delete seg.bold; return; }
  if (token === "i") { delete seg.italic; return; }
  if (token === "u") { delete seg.underline; return; }
  if (token === "s") { delete seg.strikethrough; return; }
  if (token === "c") { delete seg.code; return; }
  if (token.endsWith("_background")) {
    const base = token.slice(0, -11) === "gray" ? "grey" : token.slice(0, -11);
    if (!STYLE_COLORS.has(base)) throw new Diagnostic("Unknown background style " + rawToken, pos);
    if (seg.background === base) delete seg.background;
    return;
  }
  const normalized = token === "gray" ? "grey" : token;
  if (STYLE_COLORS.has(normalized)) {
    if (seg.color === normalized) delete seg.color;
    return;
  }
  throw new Diagnostic("Unknown style " + rawToken, pos);
}

function hasAnySegmentStyle(seg: FormulaRichSegment): boolean {
  return !!(seg.bold || seg.italic || seg.underline || seg.strikethrough || seg.code || seg.color || seg.background || seg.href);
}

function concatRich(parts: RuntimeValue[], pos: number, budget: Budget): FormulaRichText {
  const segments: FormulaRichSegment[] = [];
  let totalLen = 0;
  for (const part of parts) {
    for (const seg of toRichSegments(part, budget, pos)) {
      totalLen += seg.text.length;
      if (totalLen > MAX_OUTPUT) throw new Diagnostic("Result is too long", pos);
      segments.push(seg);
      if (segments.length > MAX_SEGMENTS) throw new Diagnostic("Too many styled segments", pos);
    }
  }
  return { __rich: true, segments };
}

function formatNumberValue(n: number, fmtArg: RuntimeValue | undefined, decArg: RuntimeValue | undefined, pos: number): string {
  const fmt = fmtArg === undefined || fmtArg === null ? "number_with_commas" : typeof fmtArg === "string" ? fmtArg.trim() : (() => { throw new Diagnostic("Expected a number format string", pos); })();
  let decimals: number | undefined;
  if (decArg !== undefined && decArg !== null) {
    if (typeof decArg !== "number" || !Number.isInteger(decArg) || decArg < 0 || decArg > 15) {
      throw new Diagnostic("Expected decimals between 0 and 15", pos);
    }
    decimals = decArg;
  }
  if (fmt === "number") {
    return new Intl.NumberFormat("en-US", {
      useGrouping: false,
      ...(decimals !== undefined ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals } : { maximumFractionDigits: 8 }),
    }).format(n);
  }
  if (fmt === "number_with_commas" || fmt === "comma" || fmt === "commas") {
    return new Intl.NumberFormat("en-US", {
      useGrouping: true,
      ...(decimals !== undefined ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals } : { maximumFractionDigits: 8 }),
    }).format(n);
  }
  if (fmt === "integer") {
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n);
  }
  if (fmt === "percent") {
    const opts: Intl.NumberFormatOptions = decimals !== undefined
      ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
      : { maximumFractionDigits: 8 };
    return new Intl.NumberFormat("en-US", opts).format(n) + "%";
  }
  const upper = fmt.toUpperCase();
  if (SUPPORTED_CURRENCIES.has(upper)) {
    const opts: Intl.NumberFormatOptions = {
      style: "currency",
      currency: upper,
      ...(decimals !== undefined ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals } : {}),
    };
    return new Intl.NumberFormat("en-US", opts).format(n);
  }
  throw new Diagnostic("Unknown number format " + fmt, pos);
}

function flattenList(items: RuntimeValue[], pos: number, budget: { left: number }, depth = 0): RuntimeValue[] {
  const out: RuntimeValue[] = [];
  for (const item of items) {
    if (Array.isArray(item) && depth < 10) {
      // Empty lists add nothing to the result, but still take a visit.
      if (--budget.left < 0) throw new Diagnostic("Result is too long", pos);
      for (const nested of flattenList(item, pos, budget, depth + 1)) {
        if (--budget.left < 0 || out.length >= MAX_OUTPUT) throw new Diagnostic("Result is too long", pos);
        out.push(nested);
      }
    } else {
      if (--budget.left < 0 || out.length >= MAX_OUTPUT) throw new Diagnostic("Result is too long", pos);
      out.push(item);
    }
  }
  return out;
}

function data(v: unknown, pos: number, budget: { left: number }, depth = 0): RuntimeValue {
  budget.left -= typeof v === "string" ? v.length + 1 : 1;
  if (budget.left < 0) throw new Diagnostic("Too much data for one formula", pos);
  if (v == null) return null;
  if (typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) return v;
  if (isFormulaRichText(v)) return v;
  if (isFormulaRowRef(v)) return v;
  if (Array.isArray(v) && depth < 10 && v.length <= MAX_OUTPUT) return v.map(entry => data(entry, pos, budget, depth + 1));
  if (isDateRange(v)) return v.end ? { start: v.start, end: v.end } : v.start;
  throw new Diagnostic("Expected a value or list", pos);
}

/** Materialize internal row/person proxies to display strings so callers never see internal __rowRef objects. */
function materialize(v: RuntimeValue, budget: Budget, pos: number, depth = 0): FormulaValue {
  if (depth) spend(budget, typeof v === "string" ? v.length + 1 : 1, pos);
  if (v == null || typeof v === "string" || typeof v === "boolean" || typeof v === "number") return v;
  if (isFormulaRowRef(v)) return v.title;
  if (isFormulaRichText(v)) return v;
  if (isDateRange(v)) return v;
  if (Array.isArray(v)) return depth < 12 ? v.map(x => materialize(x, budget, pos, depth + 1)) : [];
  return null;
}

function compute(
  name: string,
  args: RuntimeValue[],
  pos: number,
  now: Date,
  budget: Budget,
  regex: RegexBudget,
  options?: FormulaEvalOptions,
): RuntimeValue {
  const [a, b, c] = args;
  const fail = (message: string): never => { throw new Diagnostic(message, pos); };
  const num = (v: RuntimeValue) => typeof v === "number" ? v : fail("Expected a number");
  const str = (v: RuntimeValue) => typeof v === "string" ? v : isFormulaRichText(v) ? richPlainText(v) : isFormulaRowRef(v) ? v.title : fail("Expected text");
  const list = (v: RuntimeValue) => Array.isArray(v) ? v : fail("Expected a list");
  switch (name) {
    case "now": return now.toISOString();
    case "pi": return Math.PI;
    case "e": return Math.E;
    case "id": {
      if (args.length === 0) return options?.rowId ?? "";
      if (isFormulaRowRef(a)) return a.id;
      return "";
    }
    case "name": {
      if (a == null) return "";
      if (isFormulaRowRef(a)) return a.title;
      if (Array.isArray(a)) return a.map(item => isFormulaRowRef(item) ? item.title : text(item, budget, pos)).join(", ");
      return text(a, budget, pos);
    }
    case "email": {
      if (a == null) return "";
      if (isFormulaRowRef(a)) return a.email ?? "";
      if (Array.isArray(a)) {
        return a.map(item => isFormulaRowRef(item) ? (item.email ?? "") : typeof item === "string" && item.includes("@") ? item : "").filter(Boolean).join(", ");
      }
      return typeof a === "string" && a.includes("@") ? a : "";
    }
    case "empty": return isEmpty(a);
    case "not": return !a;
    case "positive": return num(a);
    case "negate": return -num(a);
    case "+":
    case "add": {
      if (isFormulaRichText(a) || isFormulaRichText(b)) return concatRich([a, b], pos, budget);
      return typeof a === "string" || typeof b === "string" || isFormulaRowRef(a) || isFormulaRowRef(b)
        ? text(a, budget, pos) + text(b, budget, pos)
        : num(a) + num(b);
    }
    case "-":
    case "subtract": return num(a) - num(b);
    case "*":
    case "multiply": return num(a) * num(b);
    case "/":
    case "divide": return num(b) === 0 ? fail("Division by zero") : num(a) / num(b);
    case "%":
    case "mod": return num(b) === 0 ? fail("Division by zero") : num(a) % num(b);
    case "^":
    case "pow": return num(a) ** num(b);
    case "==":
    case "equal": return valuesEqual(a, b, budget, pos);
    case "!=":
    case "unequal": return !valuesEqual(a, b, budget, pos);
    case "<": case "<=": case ">": case ">=": {
      const av = isFormulaRowRef(a) ? a.title : isDateRange(a) ? a.start : a;
      const bv = isFormulaRowRef(b) ? b.title : isDateRange(b) ? b.start : b;
      if (!(typeof av === "number" && typeof bv === "number") && !(typeof av === "string" && typeof bv === "string")) {
        fail("Compare two numbers or two strings");
      }
      return name === "<" ? av! < bv! : name === "<=" ? av! <= bv! : name === ">" ? av! > bv! : av! >= bv!;
    }
    case "round": {
      const n = num(a), digits = b === undefined ? 0 : num(b);
      if (!Number.isInteger(digits) || Math.abs(digits) > 15) fail("Use between -15 and 15 digits");
      const scale = 10 ** digits;
      return Math.round((n + Math.sign(n) * Number.EPSILON) * scale) / scale;
    }
    case "abs": return Math.abs(num(a));
    case "floor": return Math.floor(num(a));
    case "ceil": return Math.ceil(num(a));
    case "sqrt": return Math.sqrt(num(a));
    case "cbrt": return Math.cbrt(num(a));
    case "exp": return Math.exp(num(a));
    case "ln": return Math.log(num(a));
    case "log10": return Math.log10(num(a));
    case "log2": return Math.log2(num(a));
    case "sign": return Math.sign(num(a)) || 0;
    case "formatNumber": return formatNumberValue(num(a), b, c, pos);
    case "max": case "min": {
      const values = args.flat().filter(v => !isEmpty(v)).map(num);
      return !values.length ? null : values.reduce((x, y) => name === "max" ? Math.max(x, y) : Math.min(x, y));
    }
    case "mean": {
      const values = args.flat().filter(v => !isEmpty(v)).map(num);
      return values.length ? values.reduce((x, y) => x + y, 0) / values.length : null;
    }
    case "median": {
      const values = args.flat().filter(v => !isEmpty(v)).map(num);
      if (!values.length) return null;
      values.sort((x, y) => x - y);
      const mid = Math.floor(values.length / 2);
      return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
    }
    case "toNumber": {
      if (Array.isArray(a) || isEmpty(a)) fail("Expected a number");
      return Number(isFormulaRichText(a) ? richPlainText(a) : isFormulaRowRef(a) ? a.title : a);
    }
    case "concat": {
      if (args.length > 0 && args.every(Array.isArray)) {
        const merged: RuntimeValue[] = [];
        for (const arr of args as RuntimeValue[][]) {
          budget.left -= arr.length;
          if (budget.left < 0 || merged.length + arr.length > MAX_OUTPUT) fail("Result is too long");
          merged.push(...arr);
        }
        return merged;
      }
      if (args.some(isFormulaRichText)) return concatRich(args, pos, budget);
      let out = "";
      for (const part of args) {
        const s = text(part, budget, pos);
        if (out.length + s.length > MAX_OUTPUT) fail("Result is too long");
        out += s;
      }
      return out;
    }
    case "contains":
    case "includes": {
      if (Array.isArray(a)) return a.some(item => valuesEqual(item, b, budget, pos));
      return str(a).includes(str(b));
    }
    case "startsWith": return str(a).startsWith(str(b));
    case "endsWith": return str(a).endsWith(str(b));
    case "length": return Array.isArray(a) ? a.length : Array.from(str(a)).length;
    case "lower": return str(a).toLowerCase();
    case "upper": return str(a).toUpperCase();
    case "trim": return str(a).trim();
    case "replace": {
      const replacement = str(c);
      return str(a).replace(str(b), () => replacement);
    }
    case "replaceAll": {
      const source = str(a), find = str(b), replacement = str(c);
      if (!find) {
        const chars = Array.from(source);
        const outLen = (chars.length + 1) * replacement.length + source.length;
        if (outLen > MAX_OUTPUT) fail("Result is too long");
        return replacement + chars.join(replacement) + replacement;
      }
      const parts = source.split(find);
      const outLen = source.length + (parts.length - 1) * (replacement.length - find.length);
      if (outLen > MAX_OUTPUT) fail("Result is too long");
      return parts.join(replacement);
    }
    case "test":
    case "regexTest": {
      const input = str(a), pattern = str(b);
      if (input.length > MAX_REGEX_INPUT) fail(`Text input is too long for regex (max ${MAX_REGEX_INPUT} chars)`);
      return runRegex(pattern, "", input, regex, pos, re => re.test(input));
    }
    case "match":
    case "regexMatch": {
      const input = str(a), pattern = str(b);
      if (input.length > MAX_REGEX_INPUT) fail(`Text input is too long for regex (max ${MAX_REGEX_INPUT} chars)`);
      return runRegex(pattern, "g", input, regex, pos, re => {
        const out: string[] = [];
        let m: RegExpExecArray | null;
        while ((m = re.exec(input)) !== null) {
          out.push(m[0]);
          if (out.length >= MAX_TOKENS) fail("Too many regex matches");
          if (m[0].length === 0) re.lastIndex++;
        }
        return out;
      });
    }
    case "regexReplace":
    case "regexReplaceAll": {
      const input = str(a), pattern = str(b), replacement = str(c);
      if (input.length > MAX_REGEX_INPUT) fail(`Text input is too long for regex (max ${MAX_REGEX_INPUT} chars)`);
      let count = 0;
      const out = runRegex(pattern, name === "regexReplaceAll" ? "g" : "", input, regex, pos, re => input.replace(re, () => {
        if (++count > MAX_TOKENS) fail("Too many regex replacements");
        return replacement;
      }));
      if (out.length > MAX_OUTPUT) fail("Result is too long");
      return out;
    }
    case "slice": {
      const start = num(b), end = c === undefined ? undefined : num(c);
      return Array.isArray(a) ? a.slice(start, end) : Array.from(str(a)).slice(start, end).join("");
    }
    case "substring": {
      const chars = Array.from(str(a));
      let start = Math.max(0, Math.trunc(num(b)));
      let end = c === undefined ? chars.length : Math.max(0, Math.trunc(num(c)));
      if (start > end) [start, end] = [end, start];
      return chars.slice(start, end).join("");
    }
    case "repeat": {
      const base = str(a), n = num(b);
      if (!Number.isInteger(n) || n < 0) fail("Expected a non-negative integer count");
      if (base.length * n > MAX_OUTPUT) fail("Result is too long");
      return base.repeat(n);
    }
    case "split": {
      const parts = str(a).split(str(b));
      if (parts.length > MAX_OUTPUT) fail("Result is too long");
      return parts;
    }
    case "join": {
      const values = list(a), separator = str(b);
      if ((values.length - 1) * separator.length > MAX_OUTPUT) fail("Result is too long");
      let length = 0;
      return values.map((value) => {
        const s = text(value, budget, pos);
        if ((length += s.length) > MAX_OUTPUT) fail("Result is too long");
        return s;
      }).join(separator);
    }
    case "format": return text(a, budget, pos);
    case "count": return list(a).length;
    case "first": return list(a)[0] ?? null;
    case "last": return list(a).at(-1) ?? null;
    case "at": {
      const items = list(a), idx = num(b);
      if (!Number.isInteger(idx)) fail("Expected an integer index");
      return items.at(idx) ?? null;
    }
    case "reverse": return [...list(a)].reverse();
    case "flat": return flattenList(list(a), pos, budget);
    case "unique": {
      const items = list(a);
      const out: RuntimeValue[] = [];
      const seenPrimitives = new Set<null | boolean | number>();
      const seenStrings = new Set<string>();
      const complexOut: RuntimeValue[] = [];
      for (const item of items) {
        if (--budget.steps < 0) throw new Diagnostic("Too many nested operations", pos);
        if (item === null || typeof item === "boolean" || typeof item === "number") {
          if (!seenPrimitives.has(item)) {
            seenPrimitives.add(item);
            out.push(item);
          }
          continue;
        }
        if (typeof item === "string") {
          if (seenStrings.has(item)) continue;
          let dup = false;
          for (const existing of complexOut) {
            if (--budget.steps < 0) throw new Diagnostic("Too many nested operations", pos);
            if (valuesEqual(existing, item, budget, pos)) { dup = true; break; }
          }
          if (!dup) {
            seenStrings.add(item);
            out.push(item);
          }
          continue;
        }
        if (
          (isFormulaRowRef(item) && seenStrings.has(item.title))
          || (isFormulaRichText(item) && seenStrings.has(richPlainText(item)))
        ) continue;
        let dup = false;
        for (const existing of complexOut) {
          if (--budget.steps < 0) throw new Diagnostic("Too many nested operations", pos);
          if (valuesEqual(existing, item, budget, pos)) { dup = true; break; }
        }
        if (!dup) {
          complexOut.push(item);
          out.push(item);
        }
      }
      return out;
    }
    case "sum": case "avg": {
      const values = list(a).filter(v => !isEmpty(v)).map(num);
      const sum = values.reduce((x, y) => x + y, 0);
      return name === "sum" ? sum : values.length ? sum / values.length : null;
    }
    case "style": {
      const segments = toRichSegments(a, budget, pos);
      for (let idx = 1; idx < args.length; idx++) {
        const token = typeof args[idx] === "string" ? args[idx] as string : fail("Expected a style name");
        for (const seg of segments) applyStyleToken(seg, token, pos);
      }
      return { __rich: true, segments };
    }
    case "unstyle": {
      if (args.length === 1) return richPlainText(a);
      const segments = toRichSegments(a, budget, pos);
      for (let idx = 1; idx < args.length; idx++) {
        const token = typeof args[idx] === "string" ? args[idx] as string : fail("Expected a style name");
        for (const seg of segments) removeStyleToken(seg, token, pos);
      }
      return segments.some(hasAnySegmentStyle) ? { __rich: true, segments } : segments.map(s => s.text).join("");
    }
    case "link": {
      const rawUrl = typeof b === "string" ? b : fail("Expected a URL string");
      const safeUrl = isSafeFormulaUrl(rawUrl);
      if (!safeUrl) throw new Diagnostic("Unsafe URL in link()", pos);
      const segments = toRichSegments(a, budget, pos).map(seg => ({ ...seg, href: safeUrl }));
      return { __rich: true, segments };
    }
    default: return dateOperation(name, args, pos, budget);
  }
}

/** Parse once per column and evaluate against each row. Conditional branches are lazy. */
export function evaluateFormula(
  source: string | ParsedFormula,
  get: (name: string) => unknown = () => undefined,
  now: Date | string = new Date(),
  today?: string,
  options?: FormulaEvalOptions,
): FormulaResult {
  const parsed = typeof source === "string" ? parseFormula(source) : source;
  if (!parsed.ok) return parsed;
  const clock = new Date(now);
  const budget: Budget = { left: 4 * MAX_OUTPUT, steps: MAX_STEPS, walk: 4 * MAX_OUTPUT };
  const regex = options?.regex ?? regexBudget();

  function resolveMemberProp(target: RuntimeValue, propName: string, pos: number): RuntimeValue {
    if (target == null) return null;
    if (!isFormulaRowRef(target)) throw new Diagnostic("prop() can only be called on a related page", pos);
    if (FORBIDDEN_VAR_NAMES.has(propName) || Object.hasOwn(Object.prototype, propName)) {
      throw new Diagnostic("Unknown property " + propName, pos);
    }
    if (options?.resolveRelated) {
      try {
        const v = options.resolveRelated(target, propName);
        if (v === undefined) throw new Diagnostic("Unknown property " + propName, pos);
        return data(v, pos, budget);
      } catch (e) {
        if (e instanceof Diagnostic) throw e;
        throw new Diagnostic(e instanceof Error ? e.message : "Invalid property", pos);
      }
    }
    if (target.props && typeof target.props === "object") {
      if (Object.hasOwn(target.props, propName)) return data(target.props[propName], pos, budget);
      const folded = propName.normalize("NFC").toLowerCase();
      for (const key of Object.keys(target.props)) {
        if (key.normalize("NFC").toLowerCase() === folded) return data(target.props[key], pos, budget);
      }
      throw new Diagnostic("Unknown property " + propName, pos);
    }
    throw new Diagnostic("Related database unavailable", pos);
  }

  function visit(node: Expression, depth: number, env: ReadonlyMap<string, RuntimeValue>): RuntimeValue {
    const { pos } = node;
    if (--budget.steps < 0 || depth > MAX_DEPTH) throw new Diagnostic("Too many nested operations", pos);
    if (node.op === "literal") return node.value;
    if (node.op === "var") {
      if (!env.has(node.name)) throw new Diagnostic("Unknown variable " + node.name, pos);
      return env.get(node.name)!;
    }
    if (node.op === "list") {
      if (node.items.length > MAX_OUTPUT) throw new Diagnostic("List is too long", pos);
      return node.items.map(item => visit(item, depth + 1, env));
    }
    if (node.op === "prop") {
      try {
        const v = get(node.name);
        if (v === undefined) throw new Diagnostic("Unknown property " + node.name, pos);
        return data(v, pos, budget);
      } catch (e) {
        if (e instanceof Diagnostic) throw e;
        throw new Diagnostic(e instanceof Error ? e.message : "Invalid property", pos);
      }
    }
    if (node.op === "memberProp") {
      const target = visit(node.target, depth + 1, env);
      return resolveMemberProp(target, node.name, pos);
    }
    if (node.op === "lets") {
      const nextEnv = new Map(env);
      for (const binding of node.bindings) {
        nextEnv.set(binding.name, visit(binding.value, depth + 1, nextEnv));
      }
      return visit(node.body, depth + 1, nextEnv);
    }
    if (node.op === "lambda") {
      const rawList = visit(node.list, depth + 1, env);
      if (!Array.isArray(rawList)) throw new Diagnostic("Expected a list", pos);
      const runWith = (item: RuntimeValue, idx: number): RuntimeValue => {
        const childEnv = new Map(env);
        childEnv.set("current", item);
        childEnv.set("index", idx);
        return visit(node.body!, depth + 1, childEnv);
      };
      switch (node.name) {
        case "map":
          return rawList.map((item, idx) => {
            const val = runWith(item, idx);
            budget.left -= typeof val === "string" ? val.length + 1 : 1;
            if (budget.left < 0) throw new Diagnostic("Too much data for one formula", pos);
            return val;
          });
        case "filter":
          return rawList.filter((item, idx) => Boolean(runWith(item, idx)));
        case "find": {
          for (let idx = 0; idx < rawList.length; idx++) {
            if (runWith(rawList[idx], idx)) return rawList[idx];
          }
          return null;
        }
        case "findIndex": {
          for (let idx = 0; idx < rawList.length; idx++) {
            if (runWith(rawList[idx], idx)) return idx;
          }
          return -1;
        }
        case "some": {
          for (let idx = 0; idx < rawList.length; idx++) {
            if (runWith(rawList[idx], idx)) return true;
          }
          return false;
        }
        case "every": {
          for (let idx = 0; idx < rawList.length; idx++) {
            if (!runWith(rawList[idx], idx)) return false;
          }
          return true;
        }
        case "sort": {
          let desc = false;
          let keyBody = node.body;
          if (!node.dir && keyBody?.op === "literal" && (keyBody.value === "asc" || keyBody.value === "desc")) {
            desc = keyBody.value === "desc";
            keyBody = undefined;
          } else if (node.dir) {
            const dirVal = visit(node.dir, depth + 1, env);
            if (dirVal !== "asc" && dirVal !== "desc") throw new Diagnostic('Sort direction must be "asc" or "desc"', node.dir.pos);
            desc = dirVal === "desc";
          }
          const keyed = rawList.map((item, idx) => ({
            item,
            idx,
            key: sortKey(keyBody ? (() => {
              const childEnv = new Map(env);
              childEnv.set("current", item);
              childEnv.set("index", idx);
              return visit(keyBody, depth + 1, childEnv);
            })() : item, budget, pos),
          }));
          keyed.sort((x, y) => {
            const cmp = compareSortKeys(x.key, y.key);
            if (cmp !== 0) {
              // Empty values stay last regardless of sort direction.
              if (x.key.empty || y.key.empty) return cmp;
              return desc ? -cmp : cmp;
            }
            return x.idx - y.idx;
          });
          return keyed.map(entry => entry.item);
        }
      }
    }

    const { name, args } = node;
    const next = (arg: Expression) => visit(arg, depth + 1, env);
    if (name === "today") return today ?? (typeof now === "string" ? now.slice(0, 10) : clock.toISOString().slice(0, 10));
    if (name === "if") return next(args[0]) ? next(args[1]) : next(args[2]);
    if (name === "ifs") {
      for (let idx = 0; idx + 1 < args.length; idx += 2) {
        if (next(args[idx])) return next(args[idx + 1]);
      }
      return args.length % 2 === 1 ? next(args[args.length - 1]) : null;
    }
    if (name === "and" || name === "&&") return args.every(next);
    if (name === "or" || name === "||") return args.some(next);
    if (name === "coalesce") {
      for (const arg of args) {
        const value = next(arg);
        if (!isEmpty(value)) return value;
      }
      return null;
    }
    const result = compute(name, args.map(next), pos, clock, budget, regex, options);
    if (typeof result === "number" && !Number.isFinite(result)) throw new Diagnostic("Expected a finite number", pos);
    if (typeof result === "string" && result.length > MAX_OUTPUT) throw new Diagnostic("Result is too long", pos);
    return result;
  }

  try {
    return { ok: true, value: materialize(visit(parsed.ast, 0, new Map()), { ...budget, walk: 4 * MAX_OUTPUT }, parsed.ast.pos) };
  } catch (e) {
    return failure(e);
  }
}
