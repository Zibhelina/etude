// Safe condition evaluator (`where`), deterministic seeded drill instantiator,
// and misconception-aware drill grader. Zero eval() / new Function().

import type { DrillMisconceptionRule, DrillTemplate } from "./courses-schema.ts";
import {
  areExpressionsEquivalent,
  closeEnough,
  collectMathIdentifiers,
  evalMathExpr,
  hashSeed,
  isForbiddenMathIdent,
  isOffByNonZeroConstant,
  mulberry32,
  parseMathExpr,
  parseNumericInput,
  substituteMathParams,
} from "./math-expr-ast.ts";

const MAX_CONDITION_LENGTH = 512;
const MAX_DRAW_ATTEMPTS = 128;
export const MAX_INT_CANDIDATES = 10_000;

type CondToken =
  | { type: "op"; value: "&&" | "||" | "!" | "==" | "!=" | "<=" | ">=" | "<" | ">" }
  | { type: "lparen" }
  | { type: "rparen" }
  | { type: "str"; value: string }
  | { type: "expr"; value: string };

function findMatchingParen(s: string, openIdx: number): number {
  let depth = 0;
  for (let j = openIdx; j < s.length; j++) {
    const c = s[j];
    if (c === '"' || c === "'") {
      j++;
      while (j < s.length && s[j] !== c) j++;
      continue;
    }
    if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0) return j;
    }
  }
  return -1;
}

function containsBooleanOrCompareOp(s: string, start: number, end: number): boolean {
  for (let j = start; j < end; j++) {
    const c = s[j];
    if (c === '"' || c === "'") {
      j++;
      while (j < end && s[j] !== c) j++;
      continue;
    }
    const two = s.slice(j, j + 2);
    if (two === "&&" || two === "||" || two === "==" || two === "!=" || two === "<=" || two === ">=") {
      return true;
    }
    if (c === "<" || c === ">") return true;
  }
  return false;
}

function tokenizeCondition(raw: string): { ok: true; tokens: CondToken[] } | { ok: false; error: string } {
  const s = raw.trim();
  if (!s) return { ok: false, error: "Empty condition" };
  if (s.length > MAX_CONDITION_LENGTH) return { ok: false, error: "Condition too long" };
  const tokens: CondToken[] = [];
  let i = 0;
  let exprBuf = "";
  const booleanCloseIndices = new Set<number>();
  const flushExpr = () => {
    const trimmed = exprBuf.trim();
    if (trimmed) tokens.push({ type: "expr", value: trimmed });
    exprBuf = "";
  };

  while (i < s.length) {
    const two = s.slice(i, i + 2);
    if (two === "&&" || two === "||" || two === "==" || two === "!=" || two === "<=" || two === ">=") {
      flushExpr();
      tokens.push({ type: "op", value: two });
      i += 2;
      continue;
    }
    const ch = s[i];
    if (ch === "<" || ch === ">") {
      flushExpr();
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (ch === "!" && exprBuf.trim() === "") {
      tokens.push({ type: "op", value: "!" });
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      flushExpr();
      let j = i + 1;
      while (j < s.length && s[j] !== ch) j++;
      if (j >= s.length) return { ok: false, error: "Unterminated string literal in condition" };
      tokens.push({ type: "str", value: s.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    if (ch === "(" && exprBuf.trim() === "") {
      const closeIdx = findMatchingParen(s, i);
      if (closeIdx < 0) return { ok: false, error: 'Missing ")" in condition' };
      if (containsBooleanOrCompareOp(s, i + 1, closeIdx)) {
        booleanCloseIndices.add(closeIdx);
        tokens.push({ type: "lparen" });
        i++;
        continue;
      }
      // Arithmetic grouping parenthesis (e.g. `(a + b) > 0`): keep inside exprBuf.
      exprBuf += ch;
      i++;
      continue;
    }
    if (ch === ")" && booleanCloseIndices.has(i)) {
      flushExpr();
      booleanCloseIndices.delete(i);
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }
    exprBuf += ch;
    i++;
  }
  flushExpr();
  return { ok: true, tokens };
}

export function parseConditionExpr(raw: string): { ok: true } | { ok: false; error: string } {
  const lexed = tokenizeCondition(raw);
  if (!lexed.ok) return lexed;
  const tokens = lexed.tokens;
  let pos = 0;
  const peek = () => tokens[pos];

  function parseOr(): { ok: true } | { ok: false; error: string } {
    let r = parseAnd();
    if (!r.ok) return r;
    while (peek()?.type === "op" && (peek() as { type: "op"; value: string }).value === "||") {
      pos++;
      r = parseAnd();
      if (!r.ok) return r;
    }
    return { ok: true };
  }
  function parseAnd(): { ok: true } | { ok: false; error: string } {
    let r = parseNot();
    if (!r.ok) return r;
    while (peek()?.type === "op" && (peek() as { type: "op"; value: string }).value === "&&") {
      pos++;
      r = parseNot();
      if (!r.ok) return r;
    }
    return { ok: true };
  }
  function parseNot(): { ok: true } | { ok: false; error: string } {
    if (peek()?.type === "op" && (peek() as { type: "op"; value: string }).value === "!") {
      pos++;
      return parseNot();
    }
    return parseAtom();
  }
  function parseAtom(): { ok: true } | { ok: false; error: string } {
    if (peek()?.type === "lparen") {
      pos++;
      const inner = parseOr();
      if (!inner.ok) return inner;
      if (peek()?.type !== "rparen") return { ok: false, error: 'Missing ")" in condition' };
      pos++;
      return { ok: true };
    }
    const left = peek();
    if (!left || (left.type !== "expr" && left.type !== "str")) return { ok: false, error: "Expected expression in condition" };
    if (left.type === "expr") {
      const p = parseMathExpr(left.value);
      if (!p.ok) return p;
    }
    pos++;
    const cmp = peek();
    if (cmp?.type !== "op" || !["==", "!=", "<=", ">=", "<", ">"].includes(cmp.value)) {
      return { ok: false, error: "Expected comparison operator in condition" };
    }
    pos++;
    const right = peek();
    if (!right || (right.type !== "expr" && right.type !== "str")) return { ok: false, error: "Expected right-hand side in condition" };
    if (right.type === "expr") {
      const p = parseMathExpr(right.value);
      if (!p.ok) return p;
    }
    pos++;
    return { ok: true };
  }

  const out = parseOr();
  if (!out.ok) return out;
  if (pos < tokens.length) return { ok: false, error: "Unexpected trailing token in condition" };
  return { ok: true };
}

export function evalConditionExpr(raw: string, env: Readonly<Record<string, number | string>>): boolean {
  const lexed = tokenizeCondition(raw);
  if (!lexed.ok) throw new Error(`Invalid condition "${raw}": ${lexed.error}`);
  const tokens = lexed.tokens;
  const numEnv: Record<string, number> = {};
  for (const [k, v] of Object.entries(env)) {
    if (typeof v === "number") numEnv[k] = v;
  }
  let pos = 0;
  const peek = () => tokens[pos];

  function evalOperand(tok: CondToken): number | string {
    if (tok.type === "str") return tok.value;
    if (tok.type === "expr") {
      if (Object.hasOwn(env, tok.value) && typeof env[tok.value] === "string") return env[tok.value];
      const parsed = parseMathExpr(tok.value);
      if (!parsed.ok) throw new Error(parsed.error);
      return evalMathExpr(parsed.ast, numEnv);
    }
    throw new Error("Invalid condition operand");
  }
  function evalOr(): boolean {
    let val = evalAnd();
    while (peek()?.type === "op" && (peek() as { type: "op"; value: string }).value === "||") { pos++; val = evalAnd() || val; }
    return val;
  }
  function evalAnd(): boolean {
    let val = evalNot();
    while (peek()?.type === "op" && (peek() as { type: "op"; value: string }).value === "&&") { pos++; val = evalNot() && val; }
    return val;
  }
  function evalNot(): boolean {
    if (peek()?.type === "op" && (peek() as { type: "op"; value: string }).value === "!") { pos++; return !evalNot(); }
    return evalAtom();
  }
  function evalAtom(): boolean {
    if (peek()?.type === "lparen") {
      pos++;
      const inner = evalOr();
      if (peek()?.type !== "rparen") throw new Error('Missing ")" in condition');
      pos++;
      return inner;
    }
    const leftTok = tokens[pos++];
    const cmpTok = tokens[pos++];
    const rightTok = tokens[pos++];
    if (!leftTok || !rightTok || cmpTok?.type !== "op") throw new Error("Malformed comparison in condition");
    const l = evalOperand(leftTok);
    const r = evalOperand(rightTok);
    switch (cmpTok.value) {
      case "==": return typeof l === "number" && typeof r === "number" ? Math.abs(l - r) <= 1e-9 : String(l) === String(r);
      case "!=": return typeof l === "number" && typeof r === "number" ? Math.abs(l - r) > 1e-9 : String(l) !== String(r);
      case "<": return Number(l) < Number(r);
      case "<=": return Number(l) <= Number(r);
      case ">": return Number(l) > Number(r);
      case ">=": return Number(l) >= Number(r);
      default: throw new Error(`Unsupported comparison "${cmpTok.value}"`);
    }
  }
  return evalOr();
}

export interface DrillInstance {
  templateId: string;
  seed: number;
  params: Record<string, number | string>;
  numericParams: Record<string, number>;
  prompt: string;
  answerKind: DrillTemplate["answerKind"];
  answer?: string;
  expectedNumeric?: number;
  variables: string[];
  tolerance: number;
  probeDomain: [number, number];
  options?: Array<{ id: string; label: string; correct?: boolean; feedback?: string }>;
  inputs?: Array<{ id: string; label: string; answer: string; expectedNumeric?: number; unit?: string; kind: "numeric" | "expression" }>;
  diagnostics: DrillMisconceptionRule[];
  hints: string[];
  solution?: string;
}

export interface DrillGradeResult {
  correct: boolean;
  matchedDiagnostic?: { id: string; feedback: string };
  parseError?: string;
  perInput?: Record<string, boolean>;
}

function formatComputedNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (Math.abs(n - Math.round(n)) <= 1e-10) return String(Math.round(n));
  return String(Number(n.toPrecision(12)));
}

export function renderTemplateText(
  text: string,
  params: Readonly<Record<string, number | string>>,
  numericParams: Readonly<Record<string, number>>,
): string {
  return text.replace(/\{\{(?!\{)\s*(=)?\s*([^{}]+?)\s*\}\}/g, (full, isExpr: string | undefined, body: string) => {
    if (isExpr) {
      const parsed = parseMathExpr(body);
      if (!parsed.ok) return full;
      const val = evalMathExpr(parsed.ast, numericParams);
      return Number.isFinite(val) ? formatComputedNumber(val) : full;
    }
    return Object.hasOwn(params, body) ? String(params[body]) : full;
  });
}

function shuffleWithRng<T>(arr: readonly T[], rng: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function instantiateDrillTemplate(template: DrillTemplate, seed: number | string): DrillInstance {
  const numericSeed = typeof seed === "string" ? hashSeed(seed) : seed >>> 0;
  const rng = mulberry32(numericSeed);

  let chosenParams: Record<string, number | string> | null = null;
  let chosenNumeric: Record<string, number> | null = null;

  for (let attempt = 0; attempt < MAX_DRAW_ATTEMPTS; attempt++) {
    const params: Record<string, number | string> = {};
    const numericParams: Record<string, number> = {};
    let validDraw = true;

    for (const spec of template.params ?? []) {
      if (typeof spec.name !== "string" || !spec.name.trim() || isForbiddenMathIdent(spec.name)) {
        throw new Error(`Forbidden or invalid param name "${String(spec.name)}" in drill template "${template.id}"`);
      }
      if (spec.kind === "int") {
        const step = spec.step ?? 1;
        if (
          !Number.isFinite(spec.min) ||
          !Number.isFinite(spec.max) ||
          !Number.isFinite(step) ||
          step <= 0 ||
          spec.min > spec.max
        ) {
          throw new Error(`Invalid int param "${spec.name}" in drill template "${template.id}"`);
        }
        const span = Math.floor((spec.max - spec.min) / step) + 1;
        if (!Number.isFinite(span) || span <= 0 || span > MAX_INT_CANDIDATES) {
          throw new Error(
            `Int param "${spec.name}" span exceeds maximum of ${MAX_INT_CANDIDATES} candidates in drill template "${template.id}"`,
          );
        }
        const excluded = new Set(spec.exclude ?? []);
        const candidates: number[] = [];
        for (let k = 0; k < span; k++) {
          const v = spec.min + k * step;
          if (!excluded.has(v)) candidates.push(v);
        }
        if (candidates.length === 0) throw new Error(`No valid values for int param "${spec.name}" in drill template "${template.id}"`);
        const picked = candidates[Math.floor(rng() * candidates.length)];
        params[spec.name] = picked;
        numericParams[spec.name] = picked;
      } else if (spec.kind === "pick") {
        if (!spec.values.length) throw new Error(`Empty pick values for param "${spec.name}" in drill template "${template.id}"`);
        for (const val of spec.values) {
          if (!((typeof val === "number" && Number.isFinite(val)) || typeof val === "string")) {
            throw new Error(`Invalid pick value for param "${spec.name}" in drill template "${template.id}"`);
          }
        }
        const picked = spec.values[Math.floor(rng() * spec.values.length)];
        params[spec.name] = picked;
        if (typeof picked === "number" && Number.isFinite(picked)) numericParams[spec.name] = picked;
      } else if (spec.kind === "computed") {
        const parsed = parseMathExpr(spec.expr);
        if (!parsed.ok) throw new Error(`Invalid computed param "${spec.name}" in drill template "${template.id}": ${parsed.error}`);
        const val = evalMathExpr(parsed.ast, numericParams);
        if (!Number.isFinite(val)) { validDraw = false; break; }
        const clean = Math.abs(val - Math.round(val)) <= 1e-10 ? Math.round(val) : Number(val.toPrecision(12));
        params[spec.name] = clean;
        numericParams[spec.name] = clean;
      }
    }

    if (!validDraw) continue;
    if (template.where && !evalConditionExpr(template.where, params)) continue;
    chosenParams = params;
    chosenNumeric = numericParams;
    break;
  }

  if (!chosenParams || !chosenNumeric) {
    throw new Error(`Could not satisfy where constraint for drill template "${template.id}" after ${MAX_DRAW_ATTEMPTS} attempts`);
  }

  const render = (s: string) => renderTemplateText(s, chosenParams!, chosenNumeric!);
  const variables = [...(template.variables ?? [])];
  const probeDomain: [number, number] = template.probeDomain ?? [-5, 5];
  const tolerance = template.tolerance ?? (template.answerKind === "numeric" ? 1e-4 : 1e-6);

  let renderedAnswer: string | undefined;
  let expectedNumeric: number | undefined;
  if (template.answer !== undefined) {
    renderedAnswer = typeof template.answer === "number" ? String(template.answer) : render(template.answer);
    if (template.answerKind === "numeric") {
      const parsed = parseMathExpr(renderedAnswer);
      if (!parsed.ok) throw new Error(`Invalid numeric answer in template "${template.id}": ${parsed.error}`);
      const val = evalMathExpr(parsed.ast, chosenNumeric);
      if (!Number.isFinite(val)) throw new Error(`Numeric answer in template "${template.id}" evaluated to non-finite value`);
      expectedNumeric = val;
    }
  }

  const options = template.options
    ? shuffleWithRng(
        template.options.map((o) => ({
          id: o.id,
          label: render(o.label),
          ...(o.correct !== undefined ? { correct: o.correct } : {}),
          ...(o.feedback !== undefined ? { feedback: render(o.feedback) } : {}),
        })),
        rng,
      )
    : undefined;

  const inputs = template.inputs?.map((inp) => {
    const kind = inp.kind ?? "numeric";
    const ansStr = typeof inp.answer === "number" ? String(inp.answer) : render(inp.answer);
    let expNum: number | undefined;
    if (kind === "numeric") {
      const p = parseMathExpr(ansStr);
      if (p.ok) {
        const v = evalMathExpr(p.ast, chosenNumeric!);
        if (Number.isFinite(v)) expNum = v;
      }
    }
    return {
      id: inp.id,
      label: render(inp.label),
      answer: ansStr,
      ...(expNum !== undefined ? { expectedNumeric: expNum } : {}),
      ...(inp.unit !== undefined ? { unit: inp.unit } : {}),
      kind,
    };
  });

  const diagnostics: DrillMisconceptionRule[] = (template.diagnostics ?? []).map((d) => ({
    id: d.id,
    ...(d.matchExpr !== undefined ? { matchExpr: render(d.matchExpr) } : {}),
    ...(d.matchPattern !== undefined ? { matchPattern: d.matchPattern } : {}),
    feedback: render(d.feedback),
  }));

  return {
    templateId: template.id,
    seed: numericSeed,
    params: chosenParams,
    numericParams: chosenNumeric,
    prompt: render(template.prompt),
    answerKind: template.answerKind,
    ...(renderedAnswer !== undefined ? { answer: renderedAnswer } : {}),
    ...(expectedNumeric !== undefined ? { expectedNumeric } : {}),
    variables,
    tolerance,
    probeDomain,
    ...(options ? { options } : {}),
    ...(inputs ? { inputs } : {}),
    diagnostics,
    hints: (template.hints ?? []).map(render),
    ...(template.solution !== undefined ? { solution: render(template.solution) } : {}),
  };
}

export function gradeDrillSubmission(
  instance: DrillInstance,
  userInput: string | Record<string, string>,
): DrillGradeResult {
  if (instance.answerKind === "mcq") {
    const raw = typeof userInput === "string" ? userInput.trim() : "";
    const opt = instance.options?.find((o) => o.id === raw || o.label.trim() === raw);
    if (!opt) return { correct: false, parseError: "Please select an option" };
    if (opt.correct) return { correct: true };
    return { correct: false, ...(opt.feedback ? { matchedDiagnostic: { id: opt.id, feedback: opt.feedback } } : {}) };
  }

  if (instance.answerKind === "multi-input") {
    let map: Record<string, string>;
    if (typeof userInput === "string") {
      try {
        const parsed = JSON.parse(userInput) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { correct: false, parseError: "Expected multi-input answers" };
        map = parsed as Record<string, string>;
      } catch {
        return { correct: false, parseError: "Invalid multi-input answer payload" };
      }
    } else {
      map = userInput;
    }
    const perInput: Record<string, boolean> = {};
    let allCorrect = true;
    for (const inp of instance.inputs ?? []) {
      const val = String(map[inp.id] ?? "").trim();
      if (!val) { perInput[inp.id] = false; allCorrect = false; continue; }
      if (inp.kind === "expression") {
        const eq = areExpressionsEquivalent(val, inp.answer, instance.variables, instance.probeDomain, instance.tolerance, instance.numericParams);
        if (!eq.ok) return { correct: false, parseError: eq.error, perInput };
        perInput[inp.id] = eq.equivalent;
        if (!eq.equivalent) allCorrect = false;
      } else {
        const num = parseNumericInput(val);
        if (!num.ok) return { correct: false, parseError: num.error, perInput };
        const ok = inp.expectedNumeric !== undefined && closeEnough(num.value, inp.expectedNumeric, instance.tolerance);
        perInput[inp.id] = ok;
        if (!ok) allCorrect = false;
      }
    }
    return { correct: allCorrect, perInput };
  }

  const raw = typeof userInput === "string" ? userInput.trim() : "";
  if (!raw) return { correct: false, parseError: "Please enter an answer" };

  if (instance.answerKind === "numeric") {
    const parsed = parseNumericInput(raw);
    if (!parsed.ok) return { correct: false, parseError: parsed.error };
    const expected = instance.expectedNumeric;
    if (expected === undefined) return { correct: false, parseError: "Missing expected numeric answer" };
    if (closeEnough(parsed.value, expected, instance.tolerance)) return { correct: true };

    for (const diag of instance.diagnostics) {
      if (diag.matchExpr) {
        const dp = parseMathExpr(diag.matchExpr);
        if (dp.ok) {
          const dv = evalMathExpr(dp.ast, instance.numericParams);
          if (Number.isFinite(dv) && closeEnough(parsed.value, dv, instance.tolerance)) {
            return { correct: false, matchedDiagnostic: { id: diag.id, feedback: diag.feedback } };
          }
        }
      }
      if ((diag.matchPattern === "sign-flip" || diag.matchPattern === "missing-negative") && Math.abs(expected) > instance.tolerance && closeEnough(parsed.value, -expected, instance.tolerance)) {
        return { correct: false, matchedDiagnostic: { id: diag.id, feedback: diag.feedback } };
      }
      if (diag.matchPattern === "reciprocal" && Math.abs(expected) > instance.tolerance && closeEnough(parsed.value, 1 / expected, instance.tolerance)) {
        return { correct: false, matchedDiagnostic: { id: diag.id, feedback: diag.feedback } };
      }
    }
    return { correct: false };
  }

  if (!instance.answer) return { correct: false, parseError: "Missing expected expression answer" };
  const eq = areExpressionsEquivalent(raw, instance.answer, instance.variables, instance.probeDomain, instance.tolerance, instance.numericParams);
  if (eq.ok && eq.equivalent) return { correct: true };

  const userSyntax = parseMathExpr(raw, { knownVariables: instance.variables });
  if (!userSyntax.ok) return { correct: false, parseError: userSyntax.error };

  const expectedParsed = parseMathExpr(instance.answer, { knownVariables: instance.variables });
  const expectedAst = expectedParsed.ok ? substituteMathParams(expectedParsed.ast, instance.numericParams, new Set(instance.variables)) : null;

  for (const diag of instance.diagnostics) {
    if (diag.matchExpr) {
      const diagParsed = parseMathExpr(diag.matchExpr, { knownVariables: instance.variables });
      if (diagParsed.ok) {
        const diagVars = new Set(instance.variables);
        for (const id of collectMathIdentifiers(diagParsed.ast)) {
          if (!Object.hasOwn(instance.numericParams, id)) diagVars.add(id);
        }
        const match = areExpressionsEquivalent(raw, diag.matchExpr, [...diagVars], instance.probeDomain, instance.tolerance, instance.numericParams);
        if (match.ok && match.equivalent) return { correct: false, matchedDiagnostic: { id: diag.id, feedback: diag.feedback } };
      }
    }
    if (diag.matchPattern && expectedAst) {
      if (diag.matchPattern === "sign-flip" || diag.matchPattern === "missing-negative") {
        const neg = areExpressionsEquivalent(raw, `-(${instance.answer})`, instance.variables, instance.probeDomain, instance.tolerance, instance.numericParams);
        if (neg.ok && neg.equivalent) return { correct: false, matchedDiagnostic: { id: diag.id, feedback: diag.feedback } };
      } else if (diag.matchPattern === "reciprocal") {
        const rec = areExpressionsEquivalent(raw, `1/(${instance.answer})`, instance.variables, instance.probeDomain, instance.tolerance, instance.numericParams);
        if (rec.ok && rec.equivalent) return { correct: false, matchedDiagnostic: { id: diag.id, feedback: diag.feedback } };
      } else if (diag.matchPattern === "off-by-constant" && eq.ok) {
        if (isOffByNonZeroConstant(userSyntax.ast, expectedAst, instance.variables, instance.probeDomain, instance.tolerance, `obc|${instance.answer}`)) {
          return { correct: false, matchedDiagnostic: { id: diag.id, feedback: diag.feedback } };
        }
      }
    }
  }

  if (!eq.ok) return { correct: false, parseError: eq.error };
  return { correct: false };
}
