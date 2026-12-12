// Generated from @zibhelina/etude-widgets — do not hand-edit.

// Safe, zero-eval arithmetic expression evaluator for declarative widget specs.
// Supports +, -, *, /, %, ^, parentheses, variables, and whitelisted pure math functions.

type Token =
  | { type: "num"; value: number }
  | { type: "id"; value: string }
  | { type: "op"; value: string }
  | { type: "lparen" }
  | { type: "rparen" }
  | { type: "comma" };

const MAX_EXPR_LEN = 256;
const MAX_DEPTH = 24;

const CONSTANTS: Record<string, number> = Object.assign(Object.create(null), {
  pi: Math.PI,
  PI: Math.PI,
  e: Math.E,
});

const FUNCTIONS: Record<string, (...args: number[]) => number> = Object.assign(Object.create(null), {
  abs: (x: number) => Math.abs(x),
  min: (...xs: number[]) => Math.min(...xs),
  max: (...xs: number[]) => Math.max(...xs),
  floor: (x: number) => Math.floor(x),
  ceil: (x: number) => Math.ceil(x),
  sqrt: (x: number) => Math.sqrt(Math.max(0, x)),
  sin: (x: number) => Math.sin(x),
  cos: (x: number) => Math.cos(x),
  tan: (x: number) => Math.tan(x),
  log: (x: number) => Math.log(Math.max(1e-12, x)),
  log2: (x: number) => Math.log2(Math.max(1e-12, x)),
  exp: (x: number) => Math.exp(x),
  round: (x: number, digits = 0) => {
    const p = Math.pow(10, Math.max(0, Math.min(6, Math.round(digits))));
    return Math.round(x * p) / p;
  },
  clamp: (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x)),
});

function tokenize(input: string): Token[] {
  if (input.length > MAX_EXPR_LEN) {
    throw new Error("Expression exceeds maximum length");
  }
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i++;
      continue;
    }
    if (
      (ch >= "0" && ch <= "9") ||
      (ch === "." && i + 1 < input.length && input[i + 1] >= "0" && input[i + 1] <= "9")
    ) {
      let start = i;
      let dots = 0;
      while (i < input.length && ((input[i] >= "0" && input[i] <= "9") || input[i] === ".")) {
        if (input[i] === ".") dots++;
        i++;
      }
      if (dots > 1) throw new Error(`Invalid number near "${input.slice(start, i)}"`);
      const value = Number(input.slice(start, i));
      if (!Number.isFinite(value)) throw new Error(`Invalid number "${input.slice(start, i)}"`);
      tokens.push({ type: "num", value });
      continue;
    }
    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_") {
      let start = i;
      while (
        i < input.length &&
        ((input[i] >= "a" && input[i] <= "z") ||
          (input[i] >= "A" && input[i] <= "Z") ||
          (input[i] >= "0" && input[i] <= "9") ||
          input[i] === "_")
      ) {
        i++;
      }
      tokens.push({ type: "id", value: input.slice(start, i) });
      continue;
    }
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "%" || ch === "^") {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${ch}" in expression`);
  }
  return tokens;
}

/** Evaluates a numeric literal or safe arithmetic expression against `vars`. */
export function evaluateExpr(
  expr: number | string,
  vars: Record<string, number> = {}
): number {
  if (typeof expr === "number") {
    return Number.isFinite(expr) ? expr : 0;
  }
  const trimmed = expr.trim();
  if (!trimmed) return 0;
  const direct = Number(trimmed);
  if (Number.isFinite(direct)) return direct;

  const tokens = tokenize(trimmed);
  let pos = 0;

  function peek(): Token | undefined {
    return tokens[pos];
  }
  function consume(): Token {
    return tokens[pos++];
  }

  function parseAddSub(depth: number): number {
    if (depth > MAX_DEPTH) throw new Error("Expression too deeply nested");
    let left = parseMulDiv(depth + 1);
    while (true) {
      const t = peek();
      if (t?.type === "op" && (t.value === "+" || t.value === "-")) {
        consume();
        const right = parseMulDiv(depth + 1);
        left = t.value === "+" ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseMulDiv(depth: number): number {
    if (depth > MAX_DEPTH) throw new Error("Expression too deeply nested");
    let left = parseUnary(depth + 1);
    while (true) {
      const t = peek();
      if (t?.type === "op" && (t.value === "*" || t.value === "/" || t.value === "%")) {
        consume();
        const right = parseUnary(depth + 1);
        if (t.value === "*") left = left * right;
        else if (t.value === "/") left = right === 0 ? 0 : left / right;
        else left = right === 0 ? 0 : left % right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary(depth: number): number {
    if (depth > MAX_DEPTH) throw new Error("Expression too deeply nested");
    const t = peek();
    if (t?.type === "op" && (t.value === "+" || t.value === "-")) {
      consume();
      const val = parseUnary(depth + 1);
      return t.value === "-" ? -val : val;
    }
    return parsePow(depth + 1);
  }

  function parsePow(depth: number): number {
    if (depth > MAX_DEPTH) throw new Error("Expression too deeply nested");
    const base = parsePrimary(depth + 1);
    const t = peek();
    if (t?.type === "op" && t.value === "^") {
      consume();
      const exp = parseUnary(depth + 1);
      return Math.pow(base, exp);
    }
    return base;
  }

  function parsePrimary(depth: number): number {
    if (depth > MAX_DEPTH) throw new Error("Expression too deeply nested");
    const t = peek();
    if (!t) throw new Error("Unexpected end of expression");

    if (t.type === "num") {
      consume();
      return t.value;
    }
    if (t.type === "id") {
      consume();
      const next = peek();
      if (next?.type === "lparen") {
        const fn = Object.prototype.hasOwnProperty.call(FUNCTIONS, t.value)
          ? FUNCTIONS[t.value]
          : undefined;
        if (!fn) throw new Error(`Unknown function "${t.value}"`);
        consume(); // (
        const args: number[] = [];
        if (peek()?.type !== "rparen") {
          args.push(parseAddSub(depth + 1));
          while (peek()?.type === "comma") {
            consume();
            args.push(parseAddSub(depth + 1));
          }
        }
        if (peek()?.type !== "rparen") throw new Error(`Missing closing ")" for ${t.value}`);
        consume();
        const res = fn(...args);
        return Number.isFinite(res) ? res : 0;
      }
      if (Object.prototype.hasOwnProperty.call(vars, t.value)) {
        return vars[t.value];
      }
      if (Object.prototype.hasOwnProperty.call(CONSTANTS, t.value)) {
        return CONSTANTS[t.value];
      }
      throw new Error(`Unknown variable "${t.value}"`);
    }
    if (t.type === "lparen") {
      consume();
      const val = parseAddSub(depth + 1);
      if (peek()?.type !== "rparen") throw new Error('Missing closing ")"');
      consume();
      return val;
    }
    throw new Error("Invalid token in expression");
  }

  const result = parseAddSub(0);
  if (pos < tokens.length) {
    throw new Error("Trailing tokens in expression");
  }
  return Number.isFinite(result) ? result : 0;
}

/** Validates syntax of an expression against an optional set of known variable names. */
export function validateExprSyntax(
  expr: number | string,
  allowedVars: Iterable<string> = []
): string | null {
  if (typeof expr === "number") {
    return Number.isFinite(expr) ? null : "Expected a finite number";
  }
  const dummyVars: Record<string, number> = {};
  for (const name of allowedVars) dummyVars[name] = 1;
  try {
    evaluateExpr(expr, dummyVars);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/** Formats `{{expr}}` templates cleanly against `vars`. */
export function interpolateTemplate(
  template: string | number,
  vars: Record<string, number>
): string {
  if (typeof template === "number") return String(template);
  if (!template.includes("{{")) return template;
  return template.replace(/\{\{([^}]+)\}\}/g, (_m, exprRaw: string) => {
    try {
      const val = evaluateExpr(exprRaw, vars);
      return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(4)));
    } catch {
      return exprRaw.trim();
    }
  });
}
