import { Diagnostic, MAX_REGEX_MS, MAX_REGEX_PATTERN, MAX_REGEX_WORK, type RegexBudget } from "./formula-types.ts";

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
export const regexBudget = (): RegexBudget => ({ work: 0, ms: 0 });

export function runRegex<T>(pattern: string, flags: string, input: string, budget: RegexBudget, pos: number, run: (re: RegExp) => T): T {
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
