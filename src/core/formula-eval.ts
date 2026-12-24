import { FORBIDDEN_VAR_NAMES } from "./formula-catalog.ts";
import { dateOperation } from "./formula-dates.ts";
import { parseFormula } from "./formula-parse.ts";
import { regexBudget, runRegex } from "./formula-regex.ts";
import {
  applyStyleToken, concatRich, formatNumberValue, hasAnySegmentStyle, isSafeFormulaUrl, removeStyleToken, toRichSegments,
} from "./formula-rich-text.ts";
import {
  type Budget, Diagnostic, type Expression, failure, type FormulaEvalOptions, type FormulaResult, type FormulaValue, isDateRange,
  isFormulaRichText, isFormulaRowRef, MAX_DEPTH, MAX_OUTPUT, MAX_REGEX_INPUT, MAX_STEPS, MAX_TOKENS, type ParsedFormula,
  type RegexBudget, richPlainText, type RuntimeValue, spend,
} from "./formula-types.ts";
import { compareSortKeys, isEmpty, sortKey, text, valuesEqual } from "./formula-values.ts";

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
