// Database formulas operate only on data. Names are built-ins, property references are
// literal strings, and the caller supplies a clock and a lookup for just one row.
export type FormulaValue = null | boolean | number | string | FormulaValue[];
export interface FormulaError { ok: false; error: string; pos: number }
export type FormulaResult = { ok: true; value: FormulaValue } | FormulaError;
type Expression =
  | { op: "literal"; pos: number; value: FormulaValue }
  | { op: "prop"; pos: number; name: string }
  | { op: "call"; pos: number; name: string; args: Expression[] };
export type ParsedFormula = { ok: true; ast: Expression; dependencies: string[] } | FormulaError;

export const FORMULA_FUNCTIONS = [
  'prop("Name")', "if(condition, yes, no)", "empty(value)", "coalesce(values...)", "and(values...)", "or(values...)", "not(value)",
  "round(n, digits?)", "floor(n)", "ceil(n)", "abs(n)", "min(values...)", "max(values...)", "sqrt(n)", "pow(a, b)", "toNumber(value)",
  "concat(values...)", "contains(text, part)", "startsWith(text, prefix)", "endsWith(text, suffix)", "length(value)", "lower(text)", "upper(text)",
  "trim(text)", "replace(text, from, to)", "slice(text, start, end?)", "join(list, separator)", "format(value)",
  "now()", "today()", "dateBetween(end, start, unit)", "dateAdd(date, n, unit)", "dateSubtract(date, n, unit)", "formatDate(date, pattern)",
  "year(date)", "month(date)", "day(date)", "timestamp(date)",
  "count(list)", "sum(list)", "avg(list)", "first(list)", "last(list)", "unique(list)",
];
const functions = new Map(FORMULA_FUNCTIONS.map(signature => {
  const [name, args] = signature.slice(0, -1).split("(");
  const n = args ? args.split(",").length : 0;
  return [name, { signature, min: args.endsWith("?") ? n - 1 : n, max: args.endsWith("...") ? Infinity : n }];
}));
const MAX_LENGTH = 16_384;
const MAX_TOKENS = 1024;
const MAX_OUTPUT = 65536;
const MAX_DEPTH = 96;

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
  const number = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
  const word = /[A-Za-z_][A-Za-z_0-9]*/y;
  const operator = /==|!=|<=|>=|&&|\|\||[+*/%^!<>?:(),-]/y;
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
      const re = /[\d.]/.test(s[i]) ? number : /[A-Za-z_]/.test(s[i]) ? word : operator;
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

/** Only rewrite the argument of prop(), never matching text inside a string. */
export function renameFormulaProperty(source: string, from: string, to: string, stableIds?: ReadonlySet<string>): string {
  let tokens: Token[];
  try { tokens = tokenize(source); } catch { return source; }
  let result = "", start = 0;
  for (let i = 2; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== "string" || stableIds?.has(t.text) || t.text.normalize("NFC").toLowerCase() !== from.normalize("NFC").toLowerCase()) continue;
    if (tokens[i - 2].type === "word" && tokens[i - 2].text === "prop" && tokens[i - 1].text === "(" && tokens[i + 1].text === ")") {
      result += source.slice(start, t.pos) + JSON.stringify(to);
      start = t.end;
    }
  }
  return result + source.slice(start);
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
    function primary(depth: number): Expression {
      const { type, text, pos } = tokens[i++];
      if (type === "number") {
        if (!Number.isFinite(Number(text))) throw new Diagnostic("Number is too large", pos);
        return { op: "literal", pos, value: Number(text) };
      }
      if (type === "string") return { op: "literal", pos, value: text };
      if (text === "true" || text === "false" || text === "null") return { op: "literal", pos, value: text === "null" ? null : text === "true" };
      if (text === "(") {
        const sub = expression(0, depth + 1);
        expect(")");
        return sub;
      }
      if (text === "!" || text === "-" || text === "+" || text === "not") {
        const name = text === "-" ? "negate" : text === "+" ? "positive" : "not";
        return { op: "call", pos, name, args: [expression(7, depth + 1)] };
      }
      if (type !== "word") throw new Diagnostic("Expected a value or function", pos);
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
      const args: Expression[] = [];
      if (!at(")")) {
        args.push(expression(0, depth + 1));
        while (at(",")) { i++; args.push(expression(0, depth + 1)); }
      }
      expect(")");
      if (args.length < fn.min || args.length > fn.max) throw new Diagnostic("Expected " + fn.signature, pos);
      return { op: "call", pos, name: text, args };
    }
    function expression(min: number, depth: number): Expression {
      if (depth > MAX_DEPTH) throw new Diagnostic("Formula is nested too deeply", tokens[i].pos);
      let left = primary(depth);
      for (;;) {
        const { text, pos, type } = tokens[i];
        const rank = type === "string" ? undefined : precedence.get(text);
        if (!rank || rank < min) break;
        i++;
        const right = expression(text === "^" ? rank : rank + 1, depth + 1);
        left = { op: "call", pos, name: text, args: [left, right] };
      }
      if (min === 0 && at("?")) {
        const pos = tokens[i++].pos;
        const yes = expression(0, depth + 1);
        expect(":");
        const no = expression(0, depth + 1);
        left = { op: "call", pos, name: "if", args: [left, yes, no] };
      }
      return left;
    }
    const ast = expression(0, 0);
    if (tokens[i].type !== "end") throw new Diagnostic("Unexpected token " + tokens[i].text, tokens[i].pos);
    return { ok: true, ast, dependencies: [...refs] };
  } catch (e) {
    return failure(e);
  }
}

const isEmpty = (v: FormulaValue) => v == null || v === "" || (Array.isArray(v) && !v.length);
const text = (v: FormulaValue): string => Array.isArray(v) ? v.map(text).join(", ") : String(v ?? "");
const dayMs = 86_400_000;
const durations = new Map([["millisecond", 1], ["second", 1000], ["minute", 60_000], ["hour", 3_600_000], ["day", dayMs], ["week", dayMs * 7]]);
const months = new Map([["month", 1], ["quarter", 3], ["year", 12]]);

function asDate(value: FormulaValue, pos: number): Date {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?)?$/.test(value)) throw new Diagnostic("Expected an ISO date", pos);
  const day = value.slice(0, 10);
  const date = new Date(value.includes("T") && !/(Z|[+-]\d\d:\d\d)$/.test(value) ? value + "Z" : value);
  if (!Number.isFinite(date.getTime()) || new Date(day).toISOString().slice(0, 10) !== day || value.slice(11, 13) === "24") throw new Diagnostic("Invalid date", pos);
  return date;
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

function dateOperation(name: string, args: FormulaValue[], pos: number): string | number {
  const [a, b, c] = args;
  const d = asDate(a, pos);
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate();
  switch (name) {
    case "year": return y;
    case "month": return m;
    case "day": return day;
    case "timestamp": return d.getTime();
    case "formatDate": {
      if (typeof b !== "string" || b.length > 256) throw new Diagnostic("Expected a short date format", pos);
      const iso = d.toISOString();
      const fields: Record<string, string> = {
        YYYY: iso.slice(0, 4), YY: iso.slice(2, 4), MM: iso.slice(5, 7), M: String(m), DD: iso.slice(8, 10), D: String(day),
        HH: iso.slice(11, 13), H: String(d.getUTCHours()), mm: iso.slice(14, 16), ss: iso.slice(17, 19),
      };
      return b.replace(/\[[^\]]*\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|mm|ss/g, token => {
        if (token.startsWith("[")) return token.slice(1, -1);
        if (fields[token]) return fields[token];
        const width = token.length === 3 ? "short" : "long";
        return d.toLocaleString("en", { timeZone: "UTC", ...(token[0] === "M" ? { month: width } : { weekday: width }) });
      });
    }
  }
  const unit = text(c).trim().toLowerCase().replace(/s$/, "");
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
  return String(a).length === 10 && (!scale || scale >= dayMs) ? iso.slice(0, 10) : iso;
}

function data(v: unknown, pos: number, budget: { left: number }, depth = 0): FormulaValue {
  budget.left -= typeof v === "string" ? v.length + 1 : 1;
  if (budget.left < 0) throw new Diagnostic("Too much data for one formula", pos);
  if (v == null) return null;
  if (typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) return v;
  if (Array.isArray(v) && depth < 10 && v.length <= MAX_OUTPUT) return v.map(entry => data(entry, pos, budget, depth + 1));
  if (typeof v === "object" && "start" in v && typeof v.start === "string") return v.start;
  throw new Diagnostic("Expected a value or list", pos);
}

function compute(name: string, args: FormulaValue[], pos: number, now: Date): FormulaValue {
  const [a, b, c] = args;
  const fail = (message: string): never => { throw new Diagnostic(message, pos); };
  const num = (v: FormulaValue) => typeof v === "number" ? v : fail("Expected a number");
  const str = (v: FormulaValue) => typeof v === "string" ? v : fail("Expected text");
  const list = (v: FormulaValue) => Array.isArray(v) ? v : fail("Expected a list");
  switch (name) {
    case "now": return now.toISOString();
    case "empty": return isEmpty(a);
    case "not": return !a;
    case "positive": return num(a);
    case "negate": return -num(a);
    case "+": return typeof a === "string" || typeof b === "string" ? text(a) + text(b) : num(a) + num(b);
    case "-": return num(a) - num(b);
    case "*": return num(a) * num(b);
    case "/": return num(b) === 0 ? fail("Division by zero") : num(a) / num(b);
    case "%": return num(b) === 0 ? fail("Division by zero") : num(a) % num(b);
    case "^": case "pow": return num(a) ** num(b);
    case "==": return a === b || (Array.isArray(a) && Array.isArray(b) && JSON.stringify(a) === JSON.stringify(b));
    case "!=": return !compute("==", args, pos, now);
    case "<": case "<=": case ">": case ">=": {
      if (!(typeof a === "number" && typeof b === "number") && !(typeof a === "string" && typeof b === "string")) fail("Compare two numbers or two strings");
      return name === "<" ? a! < b! : name === "<=" ? a! <= b! : name === ">" ? a! > b! : a! >= b!;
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
    case "max": case "min": {
      const values = args.flat().map(num);
      return !values.length ? null : values.reduce((x, y) => name === "max" ? Math.max(x, y) : Math.min(x, y));
    }
    case "toNumber": {
      if (Array.isArray(a) || isEmpty(a)) fail("Expected a number");
      return Number(a);
    }
    case "concat": return args.map(text).join("");
    case "contains": return Array.isArray(a) ? a.includes(b) : str(a).includes(str(b));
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
    case "slice": {
      const start = num(b), end = c === undefined ? undefined : num(c);
      return Array.isArray(a) ? a.slice(start, end) : Array.from(str(a)).slice(start, end).join("");
    }
    case "join": {
      const values = list(a), separator = str(b);
      if ((values.length - 1) * separator.length > MAX_OUTPUT) fail("Result is too long");
      return values.map(text).join(separator);
    }
    case "format": return text(a);
    case "count": return list(a).length;
    case "first": return list(a)[0] ?? null;
    case "last": return list(a).at(-1) ?? null;
    case "unique": return [...new Set(list(a))];
    case "sum": case "avg": {
      const values = list(a).filter(v => !isEmpty(v)).map(num);
      const sum = values.reduce((x, y) => x + y, 0);
      return name === "sum" ? sum : values.length ? sum / values.length : null;
    }
    default: return dateOperation(name, args, pos);
  }
}

/** Parse once per column and evaluate against each row. Conditional branches are lazy. */
export function evaluateFormula(source: string | ParsedFormula, get: (name: string) => unknown = () => undefined, now: Date | string = new Date(), today?: string): FormulaResult {
  const parsed = typeof source === "string" ? parseFormula(source) : source;
  if (!parsed.ok) return parsed;
  const clock = new Date(now);
  let remaining = MAX_TOKENS;
  const budget = { left: 4 * MAX_OUTPUT };
  function visit(node: Expression, depth: number): FormulaValue {
    const { pos } = node;
    if (--remaining < 0 || depth > MAX_DEPTH) throw new Diagnostic("Too many nested operations", pos);
    if (node.op === "literal") return node.value;
    if (node.op === "prop") {
      try {
        const v = get(node.name);
        if (v === undefined) throw new Diagnostic("Unknown property " + node.name, pos);
        return data(v, pos, budget);
      } catch (e) {
        throw new Diagnostic(e instanceof Error ? e.message : "Invalid property", pos);
      }
    }
    const { name, args } = node;
    const next = (arg: Expression) => visit(arg, depth + 1);
    if (name === "today") return today ?? (typeof now === "string" ? now.slice(0, 10) : clock.toISOString().slice(0, 10));
    if (name === "if") return next(args[0]) ? next(args[1]) : next(args[2]);
    if (name === "and" || name === "&&") return args.every(next);
    if (name === "or" || name === "||") return args.some(next);
    if (name === "coalesce") {
      for (const arg of args) {
        const value = next(arg);
        if (!isEmpty(value)) return value;
      }
      return null;
    }
    const result = compute(name, args.map(next), pos, clock);
    if (typeof result === "number" && !Number.isFinite(result)) throw new Diagnostic("Expected a finite number", pos);
    if (typeof result === "string" && result.length > MAX_OUTPUT) throw new Diagnostic("Result is too long", pos);
    return result;
  }
  try {
    return { ok: true, value: visit(parsed.ast, 0) };
  } catch (e) {
    return failure(e);
  }
}
