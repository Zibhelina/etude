// Public barrel for Etude's safe offline math expression parser, symbolic equivalence prober,
// seeded drill instantiator/grader, and KaTeX preview formatter (zero eval, zero external deps).

export {
  FORBIDDEN_IDENTS,
  areExpressionsEquivalent,
  collectMathIdentifiers,
  evalMathExpr,
  exprToLatex,
  hashSeed,
  isForbiddenMathIdent,
  mulberry32,
  parseMathExpr,
  parseNumericInput,
  substituteMathParams,
  type EquivalenceResult,
  type MathNode,
  type MathParseResult,
  type NumericParseResult,
} from "./math-expr-ast.ts";

export {
  MAX_INT_CANDIDATES,
  evalConditionExpr,
  gradeDrillSubmission,
  instantiateDrillTemplate,
  parseConditionExpr,
  renderTemplateText,
  type DrillGradeResult,
  type DrillInstance,
} from "./math-drill.ts";
