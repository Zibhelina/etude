// Pure TypeScript offline math tokenizer, recursive-descent parser, evaluator,
// symbolic/numeric equivalence prober, seeded PRNG, and AST-to-LaTeX formatter.
// ZERO external dependencies, ZERO eval() / new Function().

const MAX_EXPR_LENGTH = 512;
const MAX_TOKENS = 256;
const MAX_PARSE_DEPTH = 64;

export type MathNode =
  | { kind: "num"; value: number }
  | { kind: "ident"; name: string }
  | { kind: "unary"; op: "+" | "-"; arg: MathNode }
  | { kind: "binary"; op: "+" | "-" | "*" | "/" | "^"; left: MathNode; right: MathNode }
  | { kind: "call"; fn: string; args: MathNode[] };

export type MathParseResult = { ok: true; ast: MathNode } | { ok: false; error: string };
export type NumericParseResult = { ok: true; value: number } | { ok: false; error: string };
export interface EquivalenceResult {
  ok: boolean;
  error?: string;
  equivalent: boolean;
}

const CONSTANTS: ReadonlyMap<string, number> = new Map([
  ["pi", Math.PI],
  ["e", Math.E],
  ["inf", Infinity],
  ["infinity", Infinity],
]);

type MathFnSpec = { minArgs: number; maxArgs: number; eval: (...args: number[]) => number };

const FUNCTIONS: ReadonlyMap<string, MathFnSpec> = new Map([
  ["sin", { minArgs: 1, maxArgs: 1, eval: (x) => Math.sin(x) }],
  ["cos", { minArgs: 1, maxArgs: 1, eval: (x) => Math.cos(x) }],
  ["tan", { minArgs: 1, maxArgs: 1, eval: (x) => Math.tan(x) }],
  ["sec", { minArgs: 1, maxArgs: 1, eval: (x) => 1 / Math.cos(x) }],
  ["csc", { minArgs: 1, maxArgs: 1, eval: (x) => 1 / Math.sin(x) }],
  ["cot", { minArgs: 1, maxArgs: 1, eval: (x) => Math.cos(x) / Math.sin(x) }],
  ["asin", { minArgs: 1, maxArgs: 1, eval: (x) => Math.asin(x) }],
  ["acos", { minArgs: 1, maxArgs: 1, eval: (x) => Math.acos(x) }],
  ["atan", { minArgs: 1, maxArgs: 1, eval: (x) => Math.atan(x) }],
  ["sinh", { minArgs: 1, maxArgs: 1, eval: (x) => Math.sinh(x) }],
  ["cosh", { minArgs: 1, maxArgs: 1, eval: (x) => Math.cosh(x) }],
  ["tanh", { minArgs: 1, maxArgs: 1, eval: (x) => Math.tanh(x) }],
  ["sqrt", { minArgs: 1, maxArgs: 1, eval: (x) => Math.sqrt(x) }],
  ["abs", { minArgs: 1, maxArgs: 1, eval: (x) => Math.abs(x) }],
  ["ln", { minArgs: 1, maxArgs: 1, eval: (x) => Math.log(x) }],
  ["log", { minArgs: 1, maxArgs: 2, eval: (x, b) => (b === undefined ? Math.log10(x) : Math.log(x) / Math.log(b)) }],
  ["exp", { minArgs: 1, maxArgs: 1, eval: (x) => Math.exp(x) }],
  ["floor", { minArgs: 1, maxArgs: 1, eval: (x) => Math.floor(x) }],
  ["ceil", { minArgs: 1, maxArgs: 1, eval: (x) => Math.ceil(x) }],
  ["round", { minArgs: 1, maxArgs: 1, eval: (x) => Math.round(x) }],
  ["min", { minArgs: 2, maxArgs: 8, eval: (...a) => Math.min(...a) }],
  ["max", { minArgs: 2, maxArgs: 8, eval: (...a) => Math.max(...a) }],
]);

export const FORBIDDEN_IDENTS: ReadonlySet<string> = new Set([
  "__proto__", "constructor", "prototype", "tostring", "valueof",
  "window", "globalthis", "process", "require", "eval", "function",
]);

export function isForbiddenMathIdent(name: string): boolean {
  return FORBIDDEN_IDENTS.has(name.trim().toLowerCase());
}

type Token =
  | { type: "num"; value: number; pos: number }
  | { type: "ident"; value: string; pos: number }
  | { type: "op"; value: "+" | "-" | "*" | "/" | "^"; pos: number }
  | { type: "lparen"; pos: number }
  | { type: "rparen"; pos: number }
  | { type: "comma"; pos: number };

function normalizeMathChars(raw: string): string {
  return raw
    .replaceAll("\u2212", "-")
    .replaceAll("\u2013", "-")
    .replaceAll("\u00d7", "*")
    .replaceAll("\u00b7", "*")
    .replaceAll("\u22c5", "*")
    .replaceAll("\u00f7", "/")
    .replaceAll("\u03c0", " pi ")
    .replaceAll("\u221e", " inf ");
}

const isDigit = (ch: string) => ch >= "0" && ch <= "9";
const isIdentStart = (ch: string) => (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_";
const isIdentPart = (ch: string) => isIdentStart(ch) || isDigit(ch);

function tokenizeMath(raw: string): { ok: true; tokens: Token[] } | { ok: false; error: string } {
  if (typeof raw !== "string") return { ok: false, error: "Expression must be a string" };
  const s = normalizeMathChars(raw).trim();
  if (!s) return { ok: false, error: "Expression is empty" };
  if (s.length > MAX_EXPR_LENGTH) return { ok: false, error: `Expression exceeds maximum length (${MAX_EXPR_LENGTH})` };

  const tokens: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") { i++; continue; }
    if (tokens.length >= MAX_TOKENS) return { ok: false, error: `Expression exceeds maximum token limit (${MAX_TOKENS})` };

    if (isDigit(ch) || (ch === "." && i + 1 < s.length && isDigit(s[i + 1]))) {
      const start = i;
      let hasDot = false;
      while (i < s.length && (isDigit(s[i]) || (!hasDot && s[i] === "."))) {
        if (s[i] === ".") hasDot = true;
        i++;
      }
      // Scientific notation ONLY when e/E is followed by [+-]?digits (so `2e` and `2e^x` parse as `2 * e`).
      if (i < s.length && (s[i] === "e" || s[i] === "E")) {
        let j = i + 1;
        if (j < s.length && (s[j] === "+" || s[j] === "-")) j++;
        if (j < s.length && isDigit(s[j])) {
          i = j;
          while (i < s.length && isDigit(s[i])) i++;
        }
      }
      const value = Number(s.slice(start, i));
      if (!Number.isFinite(value)) return { ok: false, error: `Invalid number "${s.slice(start, i)}"` };
      tokens.push({ type: "num", value, pos: start });
      continue;
    }
    if (isIdentStart(ch)) {
      const start = i;
      while (i < s.length && isIdentPart(s[i])) i++;
      const ident = s.slice(start, i);
      if (FORBIDDEN_IDENTS.has(ident.toLowerCase())) return { ok: false, error: `Disallowed identifier "${ident}"` };
      tokens.push({ type: "ident", value: ident, pos: start });
      continue;
    }
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "^") { tokens.push({ type: "op", value: ch, pos: i++ }); continue; }
    if (ch === "(") { tokens.push({ type: "lparen", pos: i++ }); continue; }
    if (ch === ")") { tokens.push({ type: "rparen", pos: i++ }); continue; }
    if (ch === ",") { tokens.push({ type: "comma", pos: i++ }); continue; }
    return { ok: false, error: `Unexpected character "${ch}" at position ${i}` };
  }
  return { ok: true, tokens };
}

function splitCompactIdents(tokens: Token[], knownVariables: readonly string[]): Token[] {
  if (knownVariables.length === 0) return tokens;
  const knownSet = new Set(knownVariables);
  const atoms = [...new Set([...knownVariables, "pi", "e"])].sort((a, b) => b.length - a.length);
  const fnNames = [...FUNCTIONS.keys()].sort((a, b) => b.length - a.length);
  const out: Token[] = [];

  for (let idx = 0; idx < tokens.length; idx++) {
    const tok = tokens[idx];
    if (tok.type !== "ident") { out.push(tok); continue; }
    const lower = tok.value.toLowerCase();
    if (knownSet.has(tok.value) || CONSTANTS.has(lower) || FUNCTIONS.has(lower) || tok.value.length <= 1) {
      out.push(tok);
      continue;
    }
    const next = tokens[idx + 1];
    const followedByCall = next !== undefined && (next.type === "lparen" || (next.type === "op" && next.value === "^"));
    const parts: string[] = [];
    let pos = 0;
    let matched = true;
    while (pos < tok.value.length) {
      const rest = tok.value.slice(pos);
      if (followedByCall) {
        const fnHit = fnNames.find((fn) => rest.toLowerCase() === fn);
        if (fnHit) { parts.push(fnHit); pos = tok.value.length; break; }
      }
      const atomHit = atoms.find((a) => rest.startsWith(a));
      if (!atomHit) { matched = false; break; }
      parts.push(atomHit);
      pos += atomHit.length;
    }
    if (matched && parts.length > 1) {
      for (const part of parts) out.push({ type: "ident", value: part, pos: tok.pos });
    } else {
      out.push(tok);
    }
  }
  return out;
}

export function parseMathExpr(raw: string, opts?: { knownVariables?: readonly string[] }): MathParseResult {
  const lexed = tokenizeMath(raw);
  if (!lexed.ok) return lexed;
  const tokens = opts?.knownVariables?.length ? splitCompactIdents(lexed.tokens, opts.knownVariables) : lexed.tokens;
  let pos = 0;
  let depth = 0;

  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token => tokens[pos++];
  const enter = (): string | null => (++depth > MAX_PARSE_DEPTH ? `Expression nesting exceeds limit (${MAX_PARSE_DEPTH})` : null);
  const leave = () => { depth--; };

  function parseAddSub(): MathParseResult {
    const err = enter();
    if (err) return { ok: false, error: err };
    try {
      let left = parseMulDiv();
      if (!left.ok) return left;
      while (true) {
        const t = peek();
        if (t?.type === "op" && (t.value === "+" || t.value === "-")) {
          consume();
          const right = parseMulDiv();
          if (!right.ok) return right;
          left = { ok: true, ast: { kind: "binary", op: t.value, left: left.ast, right: right.ast } };
        } else break;
      }
      return left;
    } finally { leave(); }
  }

  function parseMulDiv(): MathParseResult {
    const err = enter();
    if (err) return { ok: false, error: err };
    try {
      let left = parseUnary();
      if (!left.ok) return left;
      while (true) {
        const t = peek();
        if (t?.type === "op" && (t.value === "*" || t.value === "/")) {
          consume();
          const right = parseUnary();
          if (!right.ok) return right;
          left = { ok: true, ast: { kind: "binary", op: t.value, left: left.ast, right: right.ast } };
        } else if (t !== undefined && (t.type === "lparen" || t.type === "ident" || t.type === "num")) {
          const right = parseUnary();
          if (!right.ok) return right;
          left = { ok: true, ast: { kind: "binary", op: "*", left: left.ast, right: right.ast } };
        } else break;
      }
      return left;
    } finally { leave(); }
  }

  function parseUnary(): MathParseResult {
    const err = enter();
    if (err) return { ok: false, error: err };
    try {
      const t = peek();
      if (t?.type === "op" && (t.value === "+" || t.value === "-")) {
        consume();
        const arg = parseUnary();
        if (!arg.ok) return arg;
        return { ok: true, ast: { kind: "unary", op: t.value, arg: arg.ast } };
      }
      return parsePower();
    } finally { leave(); }
  }

  function parsePower(): MathParseResult {
    const err = enter();
    if (err) return { ok: false, error: err };
    try {
      const base = parsePrimary();
      if (!base.ok) return base;
      const t = peek();
      if (t?.type === "op" && t.value === "^") {
        consume();
        const exp = parseUnary();
        if (!exp.ok) return exp;
        return { ok: true, ast: { kind: "binary", op: "^", left: base.ast, right: exp.ast } };
      }
      return base;
    } finally { leave(); }
  }

  function parseCallArgs(fnName: string): { ok: true; args: MathNode[] } | { ok: false; error: string } {
    const spec = FUNCTIONS.get(fnName)!;
    const args: MathNode[] = [];
    if (peek()?.type === "rparen") return { ok: false, error: `Function "${fnName}" requires at least ${spec.minArgs} argument(s)` };
    while (true) {
      const arg = parseAddSub();
      if (!arg.ok) return arg;
      args.push(arg.ast);
      if (peek()?.type === "comma") { consume(); continue; }
      break;
    }
    if (peek()?.type !== "rparen") return { ok: false, error: `Expected ")" after "${fnName}(..."` };
    consume();
    if (args.length < spec.minArgs || args.length > spec.maxArgs) {
      return { ok: false, error: `Function "${fnName}" expects ${spec.minArgs} argument(s), got ${args.length}` };
    }
    return { ok: true, args };
  }

  function parsePrimary(): MathParseResult {
    const t = peek();
    if (!t) return { ok: false, error: "Unexpected end of expression" };
    if (t.type === "num") { consume(); return { ok: true, ast: { kind: "num", value: t.value } }; }
    if (t.type === "ident") {
      consume();
      const lower = t.value.toLowerCase();
      if (FUNCTIONS.has(lower)) {
        const nextTok = peek();
        if (nextTok?.type === "op" && nextTok.value === "^") {
          consume();
          const exp = parsePrimary();
          if (!exp.ok) return exp;
          if (peek()?.type !== "lparen") return { ok: false, error: `Expected "(" after "${t.value}^..."` };
          consume();
          const args = parseCallArgs(lower);
          if (!args.ok) return args;
          return { ok: true, ast: { kind: "binary", op: "^", left: { kind: "call", fn: lower, args: args.args }, right: exp.ast } };
        }
        if (peek()?.type !== "lparen") return { ok: false, error: `Function "${t.value}" must be called with parentheses, e.g. ${lower}(x)` };
        consume();
        const args = parseCallArgs(lower);
        if (!args.ok) return args;
        return { ok: true, ast: { kind: "call", fn: lower, args: args.args } };
      }
      return { ok: true, ast: { kind: "ident", name: CONSTANTS.has(lower) ? lower : t.value } };
    }
    if (t.type === "lparen") {
      consume();
      const inner = parseAddSub();
      if (!inner.ok) return inner;
      if (peek()?.type !== "rparen") return { ok: false, error: 'Missing closing ")"' };
      consume();
      return inner;
    }
    return { ok: false, error: `Unexpected token "${t.type === "op" ? t.value : t.type}" at position ${t.pos}` };
  }

  const res = parseAddSub();
  if (!res.ok) return res;
  if (pos < tokens.length) return { ok: false, error: `Unexpected trailing token at position ${tokens[pos].pos}` };
  return res;
}

export function collectMathIdentifiers(ast: MathNode, out: Set<string> = new Set()): Set<string> {
  switch (ast.kind) {
    case "num": return out;
    case "ident":
      if (!CONSTANTS.has(ast.name.toLowerCase())) out.add(ast.name);
      return out;
    case "unary": return collectMathIdentifiers(ast.arg, out);
    case "binary":
      collectMathIdentifiers(ast.left, out);
      return collectMathIdentifiers(ast.right, out);
    case "call":
      for (const a of ast.args) collectMathIdentifiers(a, out);
      return out;
  }
}

export function substituteMathParams(
  ast: MathNode,
  params: Readonly<Record<string, number>>,
  protectedVars?: ReadonlySet<string>,
): MathNode {
  switch (ast.kind) {
    case "num": return ast;
    case "ident":
      if (Object.hasOwn(params, ast.name) && !protectedVars?.has(ast.name)) {
        const val = params[ast.name];
        return val < 0 ? { kind: "unary", op: "-", arg: { kind: "num", value: -val } } : { kind: "num", value: val };
      }
      return ast;
    case "unary": return { kind: "unary", op: ast.op, arg: substituteMathParams(ast.arg, params, protectedVars) };
    case "binary": return { kind: "binary", op: ast.op, left: substituteMathParams(ast.left, params, protectedVars), right: substituteMathParams(ast.right, params, protectedVars) };
    case "call": return { kind: "call", fn: ast.fn, args: ast.args.map((a) => substituteMathParams(a, params, protectedVars)) };
  }
}

export function evalMathExpr(ast: MathNode, env: Readonly<Record<string, number>> = {}): number {
  switch (ast.kind) {
    case "num": return ast.value;
    case "ident": {
      if (Object.hasOwn(env, ast.name)) return env[ast.name];
      const c = CONSTANTS.get(ast.name.toLowerCase());
      return c !== undefined ? c : Number.NaN;
    }
    case "unary": {
      const v = evalMathExpr(ast.arg, env);
      return ast.op === "-" ? -v : v;
    }
    case "binary": {
      const l = evalMathExpr(ast.left, env);
      const r = evalMathExpr(ast.right, env);
      if (ast.op === "+") return l + r;
      if (ast.op === "-") return l - r;
      if (ast.op === "*") return l * r;
      if (ast.op === "/") return r === 0 ? Number.NaN : l / r;
      return Math.pow(l, r);
    }
    case "call": {
      const spec = FUNCTIONS.get(ast.fn);
      return spec ? spec.eval(...ast.args.map((a) => evalMathExpr(a, env))) : Number.NaN;
    }
  }
}

export function parseNumericInput(raw: string): NumericParseResult {
  const parsed = parseMathExpr(raw);
  if (!parsed.ok) return parsed;
  const vars = collectMathIdentifiers(parsed.ast);
  if (vars.size > 0) return { ok: false, error: `Unexpected variable(s) in numeric answer: ${[...vars].join(", ")}` };
  const value = evalMathExpr(parsed.ast);
  if (!Number.isFinite(value)) return { ok: false, error: "Expression does not evaluate to a finite number" };
  return { ok: true, value };
}

export function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function closeEnough(a: number, b: number, tol: number): boolean {
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
}

export function buildProbePoints(variables: readonly string[], domain: [number, number], seedKey: string): Record<string, number>[] {
  const lo = Math.min(domain[0], domain[1]);
  const hi = Math.max(domain[0], domain[1]);
  const rng = mulberry32(hashSeed(seedKey));
  const points: Record<string, number>[] = [];
  const drawIn = (a: number, b: number) => a + (0.03 + 0.94 * rng()) * (b - a);
  const pushPoint = (pick: () => number) => {
    const env: Record<string, number> = {};
    for (const v of variables) env[v] = pick();
    points.push(env);
  };

  if (lo < 0 && hi > 0) {
    const unitHi = Math.min(0.95, hi);
    const unitLo = Math.max(-0.95, lo);
    for (let i = 0; i < 6; i++) pushPoint(() => drawIn(0.05, unitHi));
    for (let i = 0; i < 4; i++) pushPoint(() => drawIn(unitLo, -0.05));
    for (let i = 0; i < 12; i++) pushPoint(() => drawIn(0.05, hi));
    for (let i = 0; i < 10; i++) pushPoint(() => drawIn(lo, -0.05));
  } else {
    for (let i = 0; i < 32; i++) pushPoint(() => drawIn(lo, hi));
  }
  return points;
}

export function areExpressionsEquivalent(
  userRaw: string,
  expectedRaw: string,
  variables: readonly string[],
  domain: [number, number] = [-5, 5],
  tolerance = 1e-6,
  expectedParams?: Readonly<Record<string, number>>,
): EquivalenceResult {
  const userParsed = parseMathExpr(userRaw, { knownVariables: variables });
  if (!userParsed.ok) return { ok: false, error: userParsed.error, equivalent: false };
  const expectedParsed = parseMathExpr(expectedRaw, { knownVariables: variables });
  if (!expectedParsed.ok) return { ok: false, error: `Invalid expected expression: ${expectedParsed.error}`, equivalent: false };

  const allowedVars = new Set(variables);
  for (const id of collectMathIdentifiers(userParsed.ast)) {
    if (!allowedVars.has(id)) return { ok: false, error: `Unknown variable "${id}"`, equivalent: false };
  }

  const expectedAst = expectedParams
    ? substituteMathParams(expectedParsed.ast, expectedParams, allowedVars)
    : expectedParsed.ast;

  if (variables.length === 0) {
    const u = evalMathExpr(userParsed.ast);
    const e = evalMathExpr(expectedAst);
    return { ok: true, equivalent: Number.isFinite(u) && Number.isFinite(e) && closeEnough(u, e, tolerance) };
  }

  const probes = buildProbePoints(variables, domain, `${expectedRaw}|${variables.join(",")}|${domain[0]},${domain[1]}`);
  let validAgreements = 0;
  let mismatches = 0;

  for (const env of probes) {
    const u = evalMathExpr(userParsed.ast, env);
    const e = evalMathExpr(expectedAst, env);
    const uFin = Number.isFinite(u);
    const eFin = Number.isFinite(e);
    if (!uFin && !eFin) continue;
    if (!uFin || !eFin) {
      if ((uFin ? Math.abs(u) : Math.abs(e)) > 1e12) continue;
      mismatches++;
      continue;
    }
    if (!closeEnough(u, e, tolerance)) return { ok: true, equivalent: false };
    validAgreements++;
  }
  return { ok: true, equivalent: validAgreements >= 6 && mismatches === 0 };
}

export function isOffByNonZeroConstant(
  userAst: MathNode,
  expectedAst: MathNode,
  variables: readonly string[],
  domain: [number, number],
  tolerance: number,
  seedKey: string,
): boolean {
  if (variables.length === 0) return false;
  const diffs: number[] = [];
  for (const env of buildProbePoints(variables, domain, seedKey)) {
    const u = evalMathExpr(userAst, env);
    const e = evalMathExpr(expectedAst, env);
    if (Number.isFinite(u) && Number.isFinite(e)) diffs.push(u - e);
  }
  if (diffs.length < 6) return false;
  const base = diffs[0];
  return Math.abs(base) > tolerance * 10 && diffs.every((d) => closeEnough(d, base, tolerance * 10));
}

const LATEX_FN: Readonly<Record<string, string>> = {
  sin: "\\sin", cos: "\\cos", tan: "\\tan", sec: "\\sec", csc: "\\csc", cot: "\\cot",
  asin: "\\arcsin", acos: "\\arccos", atan: "\\arctan",
  sinh: "\\sinh", cosh: "\\cosh", tanh: "\\tanh",
  ln: "\\ln", log: "\\log", min: "\\min", max: "\\max",
};

function precedenceOf(node: MathNode): number {
  if (node.kind === "num" || node.kind === "ident" || node.kind === "call") return 4;
  if (node.kind === "unary") return 3;
  return node.op === "^" ? 3 : node.op === "*" || node.op === "/" ? 2 : 1;
}

function nodeToLatex(node: MathNode): string {
  switch (node.kind) {
    case "num": return String(node.value);
    case "ident": {
      const lower = node.name.toLowerCase();
      if (lower === "pi") return "\\pi";
      if (lower === "inf" || lower === "infinity") return "\\infty";
      if (/^[a-zA-Z]\d+$/.test(node.name)) return `${node.name[0]}_{${node.name.slice(1)}}`;
      return node.name;
    }
    case "unary": {
      const inner = nodeToLatex(node.arg);
      const wrap = node.arg.kind === "binary" && (node.arg.op === "+" || node.arg.op === "-");
      return `${node.op}${wrap ? `\\left(${inner}\\right)` : inner}`;
    }
    case "binary": {
      if (node.op === "/") return `\\frac{${nodeToLatex(node.left)}}{${nodeToLatex(node.right)}}`;
      if (node.op === "^") {
        const wrap = node.left.kind === "unary" || node.left.kind === "binary" || (node.left.kind === "num" && node.left.value < 0);
        const base = wrap ? `\\left(${nodeToLatex(node.left)}\\right)` : nodeToLatex(node.left);
        return `${base}^{${nodeToLatex(node.right)}}`;
      }
      if (node.op === "*") {
        const lPrec = precedenceOf(node.left);
        const rPrec = precedenceOf(node.right);
        const lStr = lPrec < 2 ? `\\left(${nodeToLatex(node.left)}\\right)` : nodeToLatex(node.left);
        const rStr = rPrec < 2 ? `\\left(${nodeToLatex(node.right)}\\right)` : nodeToLatex(node.right);
        const omitDot =
          (node.left.kind === "num" && node.right.kind !== "num") ||
          (node.left.kind === "ident" && node.right.kind === "call") ||
          (lPrec < 2 && (rPrec < 2 || node.right.kind === "ident" || node.right.kind === "call"));
        return omitDot ? `${lStr}${rStr}` : `${lStr} \\cdot ${rStr}`;
      }
      const lStr = nodeToLatex(node.left);
      const rWrap = node.op === "-" && node.right.kind === "binary" && (node.right.op === "+" || node.right.op === "-");
      return `${lStr} ${node.op} ${rWrap ? `\\left(${nodeToLatex(node.right)}\\right)` : nodeToLatex(node.right)}`;
    }
    case "call": {
      const args = node.args.map(nodeToLatex);
      if (node.fn === "sqrt") return `\\sqrt{${args[0]}}`;
      if (node.fn === "abs") return `\\left|${args[0]}\\right|`;
      if (node.fn === "exp") return `e^{${args[0]}}`;
      if (node.fn === "floor") return `\\lfloor ${args[0]} \\rfloor`;
      if (node.fn === "ceil") return `\\lceil ${args[0]} \\rceil`;
      const cmd = LATEX_FN[node.fn] ?? `\\operatorname{${node.fn}}`;
      return `${cmd}\\left(${args.join(", ")}\\right)`;
    }
  }
}

/** Converts a math expression string to KaTeX-ready LaTeX; returns "" if empty or incomplete/invalid. */
export function exprToLatex(raw: string): string {
  if (!raw || !raw.trim()) return "";
  const parsed = parseMathExpr(raw);
  return parsed.ok ? nodeToLatex(parsed.ast) : "";
}
