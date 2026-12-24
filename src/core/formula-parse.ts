import { ALLOWED_METHODS, FORBIDDEN_VAR_NAMES, functions, HIGHER_ORDER_FNS, RESERVED_IDENTIFIERS } from "./formula-catalog.ts";
import {
  Diagnostic, type Expression, failure, type HigherOrderName, MAX_DEPTH, MAX_LENGTH, MAX_TOKENS, type ParsedFormula,
} from "./formula-types.ts";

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
