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

export type RuntimeValue =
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

export interface RegexBudget { work: number; ms: number }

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

export type Expression =
  | { op: "literal"; pos: number; value: null | boolean | number | string }
  | { op: "list"; pos: number; items: Expression[] }
  | { op: "var"; pos: number; name: string }
  | { op: "prop"; pos: number; name: string }
  | { op: "memberProp"; pos: number; target: Expression; name: string }
  | { op: "lets"; pos: number; bindings: { name: string; pos: number; value: Expression }[]; body: Expression }
  | { op: "lambda"; pos: number; name: HigherOrderName; list: Expression; body?: Expression; dir?: Expression }
  | { op: "call"; pos: number; name: string; args: Expression[] };

export type HigherOrderName = "map" | "filter" | "find" | "findIndex" | "some" | "every" | "sort";

export type ParsedFormula = { ok: true; ast: Expression; dependencies: string[] } | FormulaError;

export function isFormulaRichText(v: unknown): v is FormulaRichText {
  return typeof v === "object" && v !== null && (v as FormulaRichText).__rich === true && Array.isArray((v as FormulaRichText).segments);
}

export function isFormulaRowRef(v: unknown): v is FormulaRowRef {
  return typeof v === "object" && v !== null && (v as FormulaRowRef).__rowRef === true && typeof (v as FormulaRowRef).title === "string";
}

export function isDateRange(v: unknown): v is FormulaDateRange {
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

export const MAX_LENGTH = 16_384;

export const MAX_TOKENS = 1024;

export const MAX_OUTPUT = 65_536;

export const MAX_DEPTH = 96;

export const MAX_STEPS = 16_384;

export const MAX_REGEX_PATTERN = 256;

export const MAX_REGEX_INPUT = 4096;

export const MAX_SEGMENTS = 1024;

/** One query's regex work, in estimated character steps. Past it, a query that is also slow in practice stops. */
export const MAX_REGEX_WORK = 2 ** 28;

export const MAX_REGEX_MS = 500;

export class Diagnostic extends Error {
  pos: number;
  constructor(error: string, pos: number) {
    super(error);
    this.pos = pos;
  }
}

export function failure(e: unknown): FormulaError {
  return { ok: false, error: e instanceof Error ? e.message : "Invalid formula", pos: e instanceof Diagnostic ? e.pos : 0 };
}

/** `walk` pays for the elements visited inside lists: variables let a short formula hold the same list many times over. */
export type Budget = { left: number; steps: number; walk: number };

export function spend(budget: Budget, n: number, pos: number) {
  if ((budget.walk -= n) < 0) throw new Diagnostic("Too much data for one formula", pos);
}
