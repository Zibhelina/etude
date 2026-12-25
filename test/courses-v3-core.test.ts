import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { EtudeError } from "../src/core/errors.ts";
import {
  checkCourse,
  courseHash,
  coursesFor,
  flattenLessonBlocks,
  getCourseFsrsStatus,
  isCourseImportPayload,
  isCourseV2,
  isCourseV3,
  isStructuredCourse,
  loadCourseSource,
  packageFromHtml,
  reviewCourseMnemonic,
  type CoursePackage,
  type CourseV2Manifest,
  type CourseV3Manifest,
  type DrillTemplate,
} from "../src/core/courses.ts";
import {
  areExpressionsEquivalent,
  evalConditionExpr,
  evalMathExpr,
  exprToLatex,
  gradeDrillSubmission,
  hashSeed,
  instantiateDrillTemplate,
  mulberry32,
  parseConditionExpr,
  parseMathExpr,
  parseNumericInput,
  renderTemplateText,
  substituteMathParams,
} from "../src/shared/math-expr.ts";
import { createApp } from "../src/server/app.ts";

function makeTemp() {
  const dir = mkdtempSync(join(tmpdir(), "etude-courses-v3-"));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function evalExpr(raw: string, env: Record<string, number> = {}, knownVariables?: string[]): number {
  const res = parseMathExpr(raw, knownVariables ? { knownVariables } : undefined);
  assert.equal(res.ok, true, `expected "${raw}" to parse, got error: ${res.ok ? "" : res.error}`);
  return evalMathExpr(res.ast, env);
}

function makeSampleV3Manifest(overrides: Partial<CourseV3Manifest> = {}): CourseV3Manifest {
  return {
    etude: "course/3",
    id: "calc-v3-sample",
    name: "Calculus I",
    subtitle: "Limits, derivatives, and integration",
    version: "3.0.0",
    units: [
      {
        id: "u1",
        number: 1,
        title: "Limits",
        summary: "Approaching values continuously.",
        lessons: [
          {
            id: "l1",
            title: "Understanding Limits",
            minutes: 10,
            skillIds: ["s-limits"],
            beats: [
              {
                id: "b1",
                kind: "hook",
                blocks: [{ type: "markdown", body: "What happens near $x = 1$?" }],
                reveal: [
                  {
                    type: "mnemonic",
                    id: "mnem-limit-def",
                    cardType: "basic",
                    prompt: "Does $\\lim_{x \\to a} f(x)$ depend on $f(a)$?",
                    answer: "No — only on values of $f(x)$ near $a$, not at $a$ itself.",
                    skillIds: ["s-limits"],
                    tags: ["core-concept"],
                  },
                ],
              },
              {
                id: "b2",
                kind: "drill",
                gate: "master",
                blocks: [
                  {
                    type: "drill",
                    id: "drill-1",
                    mastery: { mode: "streak", target: 3 },
                    skillIds: ["s-limits"],
                    templates: [
                      {
                        id: "t-linear-limit",
                        params: [
                          { name: "a", kind: "int", min: 2, max: 6 },
                          { name: "b", kind: "int", min: -4, max: 4, exclude: [0] },
                        ],
                        where: "a != b && a + b != 0",
                        prompt: "Evaluate $\\lim_{x \\to {{b}}} ({{a}}x + 1)$.",
                        answerKind: "numeric",
                        answer: "a * b + 1",
                        diagnostics: [
                          { id: "forgot-plus-1", matchExpr: "a * b", feedback: "Don't forget the $+1$ constant term." },
                        ],
                        solution: "Direct substitution yields ${{= a * b + 1}}$.",
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        id: "u2",
        number: 2,
        title: "Derivatives",
        summary: "Instantaneous rates of change.",
        lessons: [
          {
            id: "l2",
            title: "The Derivative & Chain Rule",
            minutes: 14,
            skillIds: ["s-deriv", "s-chain"],
            blocks: [
              {
                type: "worked-example",
                id: "we-1",
                title: "Differentiate 3x^2",
                statement: "Find $f'(x)$ for $f(x)=3x^2$.",
                steps: [
                  { id: "st1", mode: "shown", label: "Power rule", content: "$\\frac{d}{dx} x^n = nx^{n-1}$" },
                  {
                    id: "st2",
                    mode: "faded",
                    label: "Apply to $3x^2$",
                    content: "$6x$",
                    check: {
                      kind: "expression",
                      answer: "6*x",
                      variables: ["x"],
                      diagnostics: [{ id: "no-mult", matchExpr: "3*x", feedback: "Multiply by the exponent 2." }],
                    },
                  },
                ],
              },
              {
                type: "mnemonic",
                id: "mnem-chain-cloze",
                cardType: "cloze",
                prompt: "The derivative of $f(g(x))$ is {{f'(g(x)) * g'(x)::chain rule}}.",
                answer: "Multiply the outer derivative evaluated at the inner function by the inner derivative.",
                skillIds: ["s-chain"],
              },
              {
                type: "mnemonic",
                id: "mnem-diff-cont",
                cardType: "choice",
                prompt: "Which statement is always true at $x = a$?",
                options: [
                  { id: "a", label: "Differentiable implies continuous", correct: true },
                  { id: "b", label: "Continuous implies differentiable", correct: false, feedback: "$|x|$ is continuous at 0 but not differentiable." },
                ],
                skillIds: ["s-deriv"],
              },
            ],
          },
        ],
      },
    ],
    skills: [
      { id: "s-limits", title: "Limits", unitId: "u1", lessonId: "l1", interactivityGate: "micro-pf" },
      {
        id: "s-deriv",
        title: "Derivatives",
        unitId: "u2",
        lessonId: "l2",
        prerequisites: ["s-limits"],
        fireEncompassings: [{ skillId: "s-limits", weight: 0.4 }],
        fireWeight: 0.35,
        interactivityGate: "micro-pf",
      },
      {
        id: "s-chain",
        title: "Chain Rule",
        unitId: "u2",
        lessonId: "l2",
        prerequisites: ["s-deriv"],
        fireEncompassings: [
          { skillId: "s-deriv", weight: 0.5 },
          { skillId: "s-limits", weight: 0.2 },
        ],
        interactivityGate: "direct-med",
        layout: { col: 2, row: 0 },
      },
    ],
    diagnostic: {
      enabled: true,
      estimatedMinutes: 5,
      items: [
        {
          id: "diag-1",
          skillId: "s-deriv",
          tier: 2,
          block: {
            type: "drill",
            id: "diag-drill-1",
            templates: [
              {
                id: "dt-1",
                params: [{ name: "k", kind: "int", min: 2, max: 5 }],
                prompt: "Find $\\frac{d}{dx}({{k}}x^2)$.",
                answerKind: "expression",
                variables: ["x"],
                answer: "2*k*x",
              },
            ],
          },
        },
      ],
    },
    ...overrides,
  };
}

// ========================================================================= 1. math-expr parser & evaluator (18 tests)

describe("math-expr: tokenizer, parser, evaluator, and safety", () => {
  it("evaluates addition, subtraction, multiplication, and division precedence", () => {
    assert.equal(evalExpr("2 + 3 * 4"), 14);
    assert.equal(evalExpr("(2 + 3) * 4"), 20);
    assert.equal(evalExpr("10 - 3 - 2"), 5);
    assert.equal(evalExpr("12 / 3 / 2"), 2);
  });

  it("evaluates right-associative exponentiation", () => {
    assert.equal(evalExpr("2^3^2"), 512);
    assert.equal(evalExpr("(2^3)^2"), 64);
  });

  it("handles unary minus and plus precedence relative to exponentiation", () => {
    assert.equal(evalExpr("-x^2", { x: 3 }), -9);
    assert.equal(evalExpr("(-x)^2", { x: 3 }), 9);
    assert.equal(evalExpr("2^-3"), 0.125);
    assert.equal(evalExpr("--5"), 5);
    assert.ok(Math.abs(evalExpr("e^-x", { x: 2 }) - Math.exp(-2)) < 1e-12);
  });

  it("parses implicit multiplication for number-variable and number-paren", () => {
    assert.equal(evalExpr("2x", { x: 5 }), 10);
    assert.equal(evalExpr("3(x+1)", { x: 4 }), 15);
    assert.equal(evalExpr("(x+1)2", { x: 4 }), 10);
    assert.equal(evalExpr("x(x+1)", { x: 3 }), 12);
  });

  it("parses implicit multiplication for adjacent parens, powers, constants, and functions", () => {
    assert.equal(evalExpr("(x+1)(x-1)", { x: 5 }), 24);
    assert.equal(evalExpr("x^2y", { x: 3, y: 4 }), 36);
    assert.ok(Math.abs(evalExpr("2sin(x)", { x: Math.PI / 6 }) - 1) < 1e-12);
    assert.ok(Math.abs(evalExpr("2pi") - 2 * Math.PI) < 1e-12);
    assert.ok(Math.abs(evalExpr("2e^x", { x: 1 }) - 2 * Math.E) < 1e-12);
  });

  it("splits compact multi-variable tokens when knownVariables is supplied", () => {
    assert.equal(evalExpr("2xy", { x: 3, y: 5 }, ["x", "y"]), 30);
    assert.ok(Math.abs(evalExpr("xsin(x)", { x: Math.PI / 2 }, ["x"]) - Math.PI / 2) < 1e-12);
  });

  it("evaluates trigonometric and reciprocal trigonometric functions", () => {
    assert.ok(Math.abs(evalExpr("sin(pi/2)") - 1) < 1e-12);
    assert.ok(Math.abs(evalExpr("cos(0)") - 1) < 1e-12);
    assert.ok(Math.abs(evalExpr("tan(pi/4)") - 1) < 1e-12);
    assert.ok(Math.abs(evalExpr("sec(0)") - 1) < 1e-12);
    assert.ok(Math.abs(evalExpr("csc(pi/2)") - 1) < 1e-12);
    assert.ok(Math.abs(evalExpr("cot(pi/4)") - 1) < 1e-12);
  });

  it("evaluates inverse trig and hyperbolic functions", () => {
    assert.ok(Math.abs(evalExpr("asin(1)") - Math.PI / 2) < 1e-12);
    assert.ok(Math.abs(evalExpr("acos(0)") - Math.PI / 2) < 1e-12);
    assert.ok(Math.abs(evalExpr("atan(1)") - Math.PI / 4) < 1e-12);
    assert.ok(Math.abs(evalExpr("sinh(0)") - 0) < 1e-12);
    assert.ok(Math.abs(evalExpr("cosh(0)") - 1) < 1e-12);
    assert.ok(Math.abs(evalExpr("tanh(0)") - 0) < 1e-12);
  });

  it("evaluates sqrt, abs, ln, log (1-arg & 2-arg), exp, floor, ceil", () => {
    assert.ok(Math.abs(evalExpr("sqrt(9)") - 3) < 1e-12);
    assert.equal(evalExpr("abs(-7.5)"), 7.5);
    assert.ok(Math.abs(evalExpr("ln(e^3)") - 3) < 1e-12);
    assert.ok(Math.abs(evalExpr("log(100)") - 2) < 1e-12);
    assert.ok(Math.abs(evalExpr("log(8, 2)") - 3) < 1e-12);
    assert.ok(Math.abs(evalExpr("exp(2)") - Math.E ** 2) < 1e-12);
    assert.equal(evalExpr("floor(3.9)"), 3);
    assert.equal(evalExpr("ceil(3.1)"), 4);
  });

  it("supports trig power notation sin^2(x) + cos^2(x)", () => {
    assert.ok(Math.abs(evalExpr("sin^2(x) + cos^2(x)", { x: 1.23 }) - 1) < 1e-12);
    assert.ok(Math.abs(evalExpr("cos^3(0)") - 1) < 1e-12);
  });

  it("parses numeric inputs with fractions, constants, roots, decimals, and scientific notation", () => {
    const cases: Array<[string, number]> = [
      ["3/4", 0.75],
      ["pi/2", Math.PI / 2],
      ["sqrt(2)", Math.SQRT2],
      ["-1.5", -1.5],
      ["e^2", Math.E ** 2],
      ["1e-3", 0.001],
      ["2.5E+2", 250],
    ];
    for (const [raw, expected] of cases) {
      const r = parseNumericInput(raw);
      assert.equal(r.ok, true, `expected "${raw}" to parse`);
      assert.ok(Math.abs(r.value - expected) < 1e-12);
    }
  });

  it("normalizes Unicode math operators and symbols", () => {
    const r1 = parseNumericInput("−3 × 4 ÷ 2");
    assert.equal(r1.ok, true);
    assert.equal(r1.value, -6);
    const r2 = parseNumericInput("π/4");
    assert.equal(r2.ok, true);
    assert.ok(Math.abs(r2.value - Math.PI / 4) < 1e-12);
  });

  it("rejects free variables, division by zero, and complex NaNs in parseNumericInput", () => {
    assert.equal(parseNumericInput("2x").ok, false);
    assert.equal(parseNumericInput("1/0").ok, false);
    assert.equal(parseNumericInput("sqrt(-1)").ok, false);
    assert.equal(parseNumericInput("   ").ok, false);
  });

  it("rejects JavaScript injection and prototype-pollution identifiers", () => {
    const bad = [
      "eval(1)",
      "process.exit(1)",
      "__proto__",
      "constructor",
      "prototype",
      "window",
      "globalThis",
      "1; 2",
      "x = 5",
      "alert('xss')",
      "1 + [2]",
      "{a:1}",
      "function(){}",
    ];
    for (const payload of bad) {
      assert.equal(parseMathExpr(payload).ok, false, `expected "${payload}" to be rejected`);
    }
  });

  it("rejects deeply nested and oversized DoS expressions", () => {
    assert.equal(parseMathExpr("(".repeat(100) + "1" + ")".repeat(100)).ok, false);
    assert.equal(parseMathExpr("1+".repeat(300) + "1").ok, false);
  });

  it("returns NaN safely on poles/division-by-zero without throwing", () => {
    const p = parseMathExpr("1 / (x - 2)");
    assert.equal(p.ok, true);
    assert.ok(Number.isNaN(evalMathExpr(p.ast, { x: 2 })));
  });

  it("substitutes numeric params without leaking into protected variables", () => {
    const p = parseMathExpr("2*a*x - b");
    assert.equal(p.ok, true);
    const sub = substituteMathParams(p.ast, { a: 3, b: 5, x: 99 }, new Set(["x"]));
    assert.equal(evalMathExpr(sub, { x: 4 }), 19);
  });

  it("formats expressions cleanly into KaTeX-ready LaTeX via exprToLatex", () => {
    assert.equal(exprToLatex("2x^2 + 3/4"), "2x^{2} + \\frac{3}{4}");
    assert.equal(exprToLatex("sin(pi*x)/sqrt(x)"), "\\frac{\\sin\\left(\\pi \\cdot x\\right)}{\\sqrt{x}}");
    assert.equal(exprToLatex("abs(x-1)"), "\\left|x - 1\\right|");
    assert.equal(exprToLatex("exp(-x)"), "e^{-x}");
    assert.equal(exprToLatex("x0 + 1"), "x_{0} + 1");
    assert.equal(exprToLatex(""), "");
    assert.equal(exprToLatex("2x +"), "");
  });
});

// ========================================================================= 2. symbolic equivalence prober (11 tests)

describe("math-expr: symbolic equivalence probing", () => {
  it("confirms 2x == x + x == 2*x", () => {
    assert.equal(areExpressionsEquivalent("2x", "x + x", ["x"]).equivalent, true);
    assert.equal(areExpressionsEquivalent("2*x", "2x", ["x"]).equivalent, true);
  });

  it("confirms factored vs expanded polynomial equivalence", () => {
    assert.equal(areExpressionsEquivalent("(x+1)(x-1)", "x^2 - 1", ["x"]).equivalent, true);
    assert.equal(areExpressionsEquivalent("(x+2)^2", "x^2 + 4x + 4", ["x"]).equivalent, true);
  });

  it("confirms rational expressions with removable singularities or poles", () => {
    assert.equal(areExpressionsEquivalent("(x^2 - 1)/(x - 1)", "x + 1", ["x"]).equivalent, true);
    assert.equal(areExpressionsEquivalent("1/x", "x^(-1)", ["x"]).equivalent, true);
  });

  it("confirms Pythagorean and double-angle trig identities", () => {
    assert.equal(areExpressionsEquivalent("sin(x)^2 + cos(x)^2", "1", ["x"]).equivalent, true);
    assert.equal(areExpressionsEquivalent("sin^2(x) + cos^2(x)", "1", ["x"]).equivalent, true);
    assert.equal(areExpressionsEquivalent("sin(2x)", "2sin(x)cos(x)", ["x"]).equivalent, true);
  });

  it("confirms inverse trig identity across interior unit interval probes", () => {
    assert.equal(areExpressionsEquivalent("asin(x)", "pi/2 - acos(x)", ["x"]).equivalent, true);
  });

  it("confirms exponential and positive-domain logarithmic identities", () => {
    assert.equal(areExpressionsEquivalent("e^(x+1)", "e*exp(x)", ["x"]).equivalent, true);
    assert.equal(areExpressionsEquivalent("ln(x^2)", "2*ln(x)", ["x"], [0.5, 5]).equivalent, true);
  });

  it("rejects domain mismatches on [-5, 5] for ln(x^2) vs 2*ln(x) and sqrt(-x) vs sqrt(x)", () => {
    assert.equal(areExpressionsEquivalent("ln(x^2)", "2*ln(x)", ["x"], [-5, 5]).equivalent, false);
    assert.equal(areExpressionsEquivalent("sqrt(-x)", "sqrt(x)", ["x"], [-5, 5]).equivalent, false);
  });

  it("rejects non-equivalent algebraic and transcendental expressions", () => {
    assert.equal(areExpressionsEquivalent("2x", "2x + 1", ["x"]).equivalent, false);
    assert.equal(areExpressionsEquivalent("x^2", "x^3", ["x"]).equivalent, false);
    assert.equal(areExpressionsEquivalent("abs(x)", "x", ["x"], [-5, 5]).equivalent, false);
    assert.equal(areExpressionsEquivalent("sin(x)", "cos(x)", ["x"]).equivalent, false);
  });

  it("supports multi-variable symbolic equivalence", () => {
    assert.equal(areExpressionsEquivalent("x^2y + yx^2", "2*x^2*y", ["x", "y"]).equivalent, true);
    assert.equal(areExpressionsEquivalent("x^2y", "x*y^2", ["x", "y"]).equivalent, false);
  });

  it("returns ok=false with error when user types an unknown variable", () => {
    const bad = areExpressionsEquivalent("2t", "2x", ["x"]);
    assert.equal(bad.ok, false);
    assert.equal(bad.equivalent, false);
    assert.match(bad.error ?? "", /Unknown variable "t"/);
  });

  it("supports zero-variable constant equivalence", () => {
    assert.equal(areExpressionsEquivalent("pi/2", "1.5707963268", []).equivalent, true);
    assert.equal(areExpressionsEquivalent("sqrt(8)", "2*sqrt(2)", []).equivalent, true);
    assert.equal(areExpressionsEquivalent("1/0", "0", []).equivalent, false);
  });
});

// ========================================================================= 3. seeded drills & grading (11 tests)

describe("math-expr: seeded PRNG, conditions, drill instantiation, and diagnostic grading", () => {
  it("produces deterministic streams from hashSeed + mulberry32", () => {
    const r1 = mulberry32(hashSeed("calc1::drill-1::0"));
    const r2 = mulberry32(hashSeed("calc1::drill-1::0"));
    const r3 = mulberry32(hashSeed("calc1::drill-1::1"));
    assert.deepEqual([r1(), r1(), r1()], [r2(), r2(), r2()]);
    assert.notDeepEqual([r1(), r1()], [r3(), r3()]);
  });

  it("validates and evaluates safe where conditions with boolean and math ops", () => {
    assert.equal(parseConditionExpr("a != b && a + b != 0").ok, true);
    assert.equal(parseConditionExpr("a > 1 || (b <= 0 && !a == 0)").ok, true);
    assert.equal(parseConditionExpr("a === b").ok, false);
    assert.equal(evalConditionExpr("a != b && a + b != 0", { a: 3, b: -2 }), true);
    assert.equal(evalConditionExpr("a != b && a + b != 0", { a: 3, b: -3 }), false);
    assert.equal(evalConditionExpr("a^2 - 4*b*c > 0", { a: 5, b: 1, c: 2 }), true);
    assert.equal(evalConditionExpr('mode == "sin"', { mode: "sin" }), true);
  });

  it("instantiates int, pick, and computed params deterministically while honoring where", () => {
    const tpl: DrillTemplate = {
      id: "quad-deriv-point",
      params: [
        { name: "a", kind: "int", min: 2, max: 6 },
        { name: "b", kind: "int", min: -5, max: 5, exclude: [0] },
        { name: "x0", kind: "pick", values: [-2, 1, 2, 3] },
        { name: "slope", kind: "computed", expr: "2 * a * x0 + b" },
      ],
      where: "slope != 0 && a != b",
      prompt: "Find $f'({{x0}})$ for $f(x) = {{a}}x^2 + ({{b}})x$.",
      answerKind: "numeric",
      answer: "2 * a * x0 + b",
      solution: "$f'({{x0}}) = {{= 2 * a * x0 + b}}$.",
    };
    const inst1 = instantiateDrillTemplate(tpl, "seed-A");
    const inst2 = instantiateDrillTemplate(tpl, "seed-A");
    assert.deepEqual(inst1, inst2);
    assert.notEqual(inst1.numericParams.slope, 0);
    assert.notEqual(inst1.numericParams.a, inst1.numericParams.b);
    assert.ok(!inst1.prompt.includes("{{"));
    assert.ok(inst1.solution?.includes(String(inst1.expectedNumeric)));
  });

  it("grades numeric drills with fractions and matches ordered diagnostics (matchExpr, sign-flip, reciprocal)", () => {
    const tpl: DrillTemplate = {
      id: "num-diag",
      params: [
        { name: "a", kind: "int", min: 2, max: 6 },
        { name: "b", kind: "int", min: 1, max: 5 },
      ],
      where: "a != b",
      prompt: "Compute $2({{a}}) + {{b}}$.",
      answerKind: "numeric",
      answer: "2 * a + b",
      diagnostics: [
        { id: "forgot-2", matchExpr: "a + b", feedback: "Forgot to multiply by 2." },
        { id: "sign-err", matchPattern: "sign-flip", feedback: "Check your sign." },
        { id: "recip", matchPattern: "reciprocal", feedback: "Inverted value." },
      ],
    };
    const inst = instantiateDrillTemplate(tpl, 11);
    const { a, b } = inst.numericParams;
    const ans = 2 * a + b;
    assert.equal(gradeDrillSubmission(inst, String(ans)).correct, true);
    assert.equal(gradeDrillSubmission(inst, `${ans * 3}/3`).correct, true);
    assert.equal(gradeDrillSubmission(inst, String(a + b)).matchedDiagnostic?.id, "forgot-2");
    assert.equal(gradeDrillSubmission(inst, String(-ans)).matchedDiagnostic?.id, "sign-err");
    assert.equal(gradeDrillSubmission(inst, `1/${ans}`).matchedDiagnostic?.id, "recip");
  });

  it("grades symbolic expression drills across equivalent user inputs", () => {
    const tpl: DrillTemplate = {
      id: "sym-deriv",
      params: [
        { name: "a", kind: "int", min: 2, max: 5 },
        { name: "b", kind: "int", min: 1, max: 6 },
      ],
      prompt: "Find $f'(x)$ for $f(x) = {{a}}x^2 - {{b}}x$.",
      answerKind: "expression",
      variables: ["x"],
      answer: "2*a*x - b",
    };
    const inst = instantiateDrillTemplate(tpl, 42);
    const { a, b } = inst.numericParams;
    assert.equal(gradeDrillSubmission(inst, `${2 * a}x - ${b}`).correct, true);
    assert.equal(gradeDrillSubmission(inst, `-${b} + ${a}x + ${a}x`).correct, true);
  });

  it("matches symbolic diagnostics even when user keeps an uneliminated variable like h", () => {
    const tpl: DrillTemplate = {
      id: "sym-limit-h",
      params: [
        { name: "a", kind: "int", min: 2, max: 5 },
        { name: "b", kind: "int", min: 1, max: 6 },
      ],
      prompt: "Take $\\lim_{h \\to 0} ({{= 2*a}}x + {{a}}h - {{b}})$.",
      answerKind: "expression",
      variables: ["x"],
      answer: "2*a*x - b",
      diagnostics: [
        { id: "kept-h", matchExpr: "2*a*x + a*h - b", feedback: "Set h -> 0 to finish the limit." },
      ],
    };
    const inst = instantiateDrillTemplate(tpl, 17);
    const { a, b } = inst.numericParams;
    const res = gradeDrillSubmission(inst, `${2 * a}x + ${a}h - ${b}`);
    assert.equal(res.correct, false);
    assert.equal(res.parseError, undefined);
    assert.equal(res.matchedDiagnostic?.id, "kept-h");
  });

  it("matches off-by-constant and sign-flip patterns on expression drills", () => {
    const tpl: DrillTemplate = {
      id: "sym-patterns",
      params: [{ name: "a", kind: "int", min: 2, max: 5 }],
      prompt: "Differentiate ${{a}}x^2$.",
      answerKind: "expression",
      variables: ["x"],
      answer: "2*a*x",
      diagnostics: [
        { id: "sign", matchPattern: "sign-flip", feedback: "Wrong sign." },
        { id: "const", matchPattern: "off-by-constant", feedback: "Extra constant term." },
      ],
    };
    const inst = instantiateDrillTemplate(tpl, 5);
    const { a } = inst.numericParams;
    assert.equal(gradeDrillSubmission(inst, `-${2 * a}x`).matchedDiagnostic?.id, "sign");
    assert.equal(gradeDrillSubmission(inst, `${2 * a}x + 7`).matchedDiagnostic?.id, "const");
  });

  it("prevents learners from cheating by typing raw template parameter names", () => {
    const tpl: DrillTemplate = {
      id: "no-cheat",
      params: [
        { name: "a", kind: "int", min: 2, max: 5 },
        { name: "b", kind: "int", min: 1, max: 5 },
      ],
      prompt: "Differentiate ${{a}}x^2 - {{b}}x$.",
      answerKind: "expression",
      variables: ["x"],
      answer: "2*a*x - b",
    };
    const inst = instantiateDrillTemplate(tpl, 3);
    const res = gradeDrillSubmission(inst, "2*a*x - b");
    assert.equal(res.correct, false);
    assert.match(res.parseError ?? "", /Unknown variable/);
  });

  it("grades mcq drills with templated options and distractor feedback", () => {
    const tpl: DrillTemplate = {
      id: "mcq-1",
      params: [{ name: "n", kind: "int", min: 2, max: 4 }],
      prompt: "Derivative of $x^{{{n}}}$?",
      answerKind: "mcq",
      options: [
        { id: "ok", label: "${{n}}x^{{{= n - 1}}}$", correct: true },
        { id: "bad", label: "$x^{{{n}}}$", correct: false, feedback: "Bring down exponent {{n}}." },
      ],
    };
    const inst = instantiateDrillTemplate(tpl, 7);
    assert.equal(gradeDrillSubmission(inst, "ok").correct, true);
    const wrong = gradeDrillSubmission(inst, "bad");
    assert.equal(wrong.correct, false);
    assert.equal(wrong.matchedDiagnostic?.id, "bad");
    assert.ok(wrong.matchedDiagnostic?.feedback.includes(String(inst.numericParams.n)));
  });

  it("grades multi-input drills with mixed numeric and symbolic fields", () => {
    const tpl: DrillTemplate = {
      id: "multi-1",
      params: [{ name: "m", kind: "int", min: 2, max: 5 }],
      prompt: "Give slope and tangent line.",
      answerKind: "multi-input",
      variables: ["x"],
      inputs: [
        { id: "slope", label: "Slope", answer: "m", kind: "numeric" },
        { id: "expr", label: "Line", answer: "m*x", kind: "expression" },
      ],
    };
    const inst = instantiateDrillTemplate(tpl, 9);
    const m = inst.numericParams.m;
    assert.deepEqual(gradeDrillSubmission(inst, { slope: String(m), expr: `${m}x` }), {
      correct: true,
      perInput: { slope: true, expr: true },
    });
    assert.deepEqual(gradeDrillSubmission(inst, { slope: String(m), expr: `${m}x + 1` }), {
      correct: false,
      perInput: { slope: true, expr: false },
    });
  });

  it("throws deterministically when a template where constraint cannot be satisfied", () => {
    const impossible: DrillTemplate = {
      id: "imp",
      params: [{ name: "a", kind: "int", min: 1, max: 3 }],
      where: "a > 10",
      prompt: "Impossible",
      answerKind: "numeric",
      answer: "a",
    };
    assert.throws(() => instantiateDrillTemplate(impossible, 1), /where constraint/i);
  });

  it("renders LaTeX triple braces cleanly in renderTemplateText", () => {
    assert.equal(renderTemplateText("\\frac{{{k}}}{x}", { k: 5 }, { k: 5 }), "\\frac{5}{x}");
    assert.equal(
      renderTemplateText("\\frac{{{= a^2}}}{{{= 2*k}}}", { a: 3, k: 4 }, { a: 3, k: 4 }),
      "\\frac{9}{8}",
    );
  });

  it("rejects unbounded int param ranges, forbidden param names, and invalid pick values in instantiateDrillTemplate and checkCourse", () => {
    const unboundedTpl: DrillTemplate = {
      id: "dos-range",
      params: [{ name: "n", kind: "int", min: 0, max: 1e10, step: 1 }],
      prompt: "Compute {{n}}.",
      answerKind: "numeric",
      answer: "n",
    };
    assert.throws(() => instantiateDrillTemplate(unboundedTpl, 1), /exceeds maximum/i);

    const badCourse = makeSampleV3Manifest();
    (badCourse.units[0].lessons[0].beats![1].blocks[0] as { templates: DrillTemplate[] }).templates = [unboundedTpl];
    assert.ok(checkCourse({ manifest: badCourse, html: "" }).some((m) => /exceeds maximum/i.test(m)));

    const forbiddenTpl: DrillTemplate = {
      id: "forbidden-param",
      params: [{ name: "__proto__", kind: "int", min: 1, max: 3 }],
      prompt: "Bad",
      answerKind: "numeric",
      answer: "1",
    };
    assert.throws(() => instantiateDrillTemplate(forbiddenTpl, 1), /forbidden|invalid param name/i);
    const badForbiddenCourse = makeSampleV3Manifest();
    (badForbiddenCourse.units[0].lessons[0].beats![1].blocks[0] as { templates: DrillTemplate[] }).templates = [forbiddenTpl];
    assert.ok(checkCourse({ manifest: badForbiddenCourse, html: "" }).some((m) => /forbidden parameter name/i.test(m)));

    const badPickCourse = makeSampleV3Manifest();
    (badPickCourse.units[0].lessons[0].beats![1].blocks[0] as { templates: DrillTemplate[] }).templates = [
      {
        id: "bad-pick",
        params: [{ name: "p", kind: "pick", values: [Number.NaN] }],
        prompt: "Bad",
        answerKind: "numeric",
        answer: "1",
      },
    ];
    assert.ok(checkCourse({ manifest: badPickCourse, html: "" }).some((m) => /finite numbers or strings/i.test(m)));
  });

  it("parses and evaluates parenthesized arithmetic at the start of where conditions", () => {
    assert.equal(parseConditionExpr("(a + b) > 0").ok, true);
    assert.equal(evalConditionExpr("(a + b) > 0", { a: 3, b: -1 }), true);
    assert.equal(evalConditionExpr("(a + b) > 0", { a: 1, b: -4 }), false);
    assert.equal(parseConditionExpr("((a + b) * 2) > 0 && (a - b) != 0").ok, true);
    assert.equal(evalConditionExpr("((a + b) * 2) > 0 && (a - b) != 0", { a: 2, b: 1 }), true);
    assert.equal(evalConditionExpr("((a + b) > 0) && (c > 0)", { a: 2, b: 1, c: 3 }), true);
  });
});

// ========================================================================= 4. course/3 validation, DAG, FIRe & store (12 tests)

describe("courses-validate & store: course/3 schema, DAG, FIRe, hashing, and backwards compat", () => {
  it("accepts a full valid course/3 manifest with beats, skills, FIRe, and diagnostic", () => {
    const manifest = makeSampleV3Manifest();
    assert.deepEqual(checkCourse({ manifest, html: "" }), []);
    assert.equal(isCourseV3(manifest), true);
    assert.equal(isCourseV2(manifest), true);
    assert.equal(isStructuredCourse(manifest), true);
  });

  it("flattens beat blocks and reveals accurately via flattenLessonBlocks", () => {
    const manifest = makeSampleV3Manifest();
    assert.equal(flattenLessonBlocks(manifest.units[0].lessons[0]).length, 3);
    assert.equal(flattenLessonBlocks(manifest.units[1].lessons[0]).length, 3);
  });

  it("installs, summarizes (stripping beats/blocks/diagnostic items), retrieves, and exports course/3", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      const store = coursesFor(e);
      const res = store.install({ manifest: makeSampleV3Manifest(), html: "" });
      assert.equal(res.status, "installed");
      assert.equal(res.course.manifest.lessons?.length, 2);

      const listed = store.list();
      assert.equal(listed.length, 1);
      const listedM = listed[0].manifest as CourseV3Manifest;
      assert.equal(listedM.units[0].lessons[0].beats, undefined);
      assert.deepEqual(listedM.units[0].lessons[0].blocks, []);
      assert.deepEqual(listedM.diagnostic?.items, []);
      assert.equal(listedM.diagnostic?.itemCount, 1);

      const full = store.get("calc-v3-sample")!;
      assert.equal((full.manifest as CourseV3Manifest).units[0].lessons[0].beats?.length, 2);

      const exported = store.exportPackage("calc-v3-sample");
      assert.equal(exported?.manifest.etude, "course/3");
      e.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("rejects self-loop skill prerequisites via DAG validator", () => {
    const selfLoop = makeSampleV3Manifest({
      skills: [{ id: "s1", title: "S1", unitId: "u1", lessonId: "l1", prerequisites: ["s1"] }],
      diagnostic: undefined,
    });
    const errs = checkCourse({ manifest: selfLoop, html: "" });
    assert.ok(errs.some((m) => /cycle/i.test(m)));
  });

  it("rejects multi-node prerequisite DAG cycles via Kahn's topological sort", () => {
    const threeCycle = makeSampleV3Manifest({
      skills: [
        { id: "a", title: "A", unitId: "u1", lessonId: "l1", prerequisites: ["c"] },
        { id: "b", title: "B", unitId: "u1", lessonId: "l1", prerequisites: ["a"] },
        { id: "c", title: "C", unitId: "u2", lessonId: "l2", prerequisites: ["b"] },
      ],
      diagnostic: undefined,
    });
    const errs = checkCourse({ manifest: threeCycle, html: "" });
    assert.ok(errs.some((m) => /cycle/i.test(m)));
  });

  it("rejects upward FIRe encompassing edges", () => {
    const upward = makeSampleV3Manifest({
      skills: [
        { id: "s-limits", title: "Limits", unitId: "u1", lessonId: "l1", fireEncompassings: [{ skillId: "s-deriv", weight: 0.3 }] },
        { id: "s-deriv", title: "Derivatives", unitId: "u2", lessonId: "l2", prerequisites: ["s-limits"] },
      ],
      diagnostic: undefined,
    });
    assert.ok(checkCourse({ manifest: upward, html: "" }).some((m) => /transitive prerequisite ancestor/i.test(m)));
  });

  it("rejects lateral sibling FIRe encompassing edges and out-of-range weights", () => {
    const lateral = makeSampleV3Manifest({
      skills: [
        { id: "root", title: "Root", unitId: "u1", lessonId: "l1" },
        { id: "sib-a", title: "Sib A", unitId: "u2", lessonId: "l2", prerequisites: ["root"] },
        { id: "sib-b", title: "Sib B", unitId: "u2", lessonId: "l2", prerequisites: ["root"], fireEncompassings: [{ skillId: "sib-a", weight: 0.25 }] },
      ],
      diagnostic: undefined,
    });
    assert.ok(checkCourse({ manifest: lateral, html: "" }).some((m) => /transitive prerequisite ancestor/i.test(m)));

    const badWeight = makeSampleV3Manifest({
      skills: [
        { id: "s1", title: "S1", unitId: "u1", lessonId: "l1" },
        { id: "s2", title: "S2", unitId: "u2", lessonId: "l2", prerequisites: ["s1"], fireEncompassings: [{ skillId: "s1", weight: 1.5 }] },
      ],
      diagnostic: undefined,
    });
    assert.ok(checkCourse({ manifest: badWeight, html: "" }).some((m) => /weight/i.test(m)));
  });

  it("statically rejects malformed drill answer and where expressions on install", () => {
    const badAns = makeSampleV3Manifest();
    (badAns.units[0].lessons[0].beats![1].blocks[0] as { templates: DrillTemplate[] }).templates[0].answer = "a * + * b";
    assert.ok(checkCourse({ manifest: badAns, html: "" }).some((m) => /invalid math expression/i.test(m)));

    const badWhere = makeSampleV3Manifest();
    (badWhere.units[0].lessons[0].beats![1].blocks[0] as { templates: DrillTemplate[] }).templates[0].where = "a === b";
    assert.ok(checkCourse({ manifest: badWhere, html: "" }).some((m) => /\.where is invalid/i.test(m)));
  });

  it("statically rejects malformed {{= ... }} prompt expressions and diagnostic matchExprs", () => {
    const badPrompt = makeSampleV3Manifest();
    (badPrompt.units[0].lessons[0].beats![1].blocks[0] as { templates: DrillTemplate[] }).templates[0].prompt = "Compute {{= eval(1) }}.";
    assert.ok(checkCourse({ manifest: badPrompt, html: "" }).some((m) => /invalid template expression/i.test(m)));

    const badDiag = makeSampleV3Manifest();
    (badDiag.units[0].lessons[0].beats![1].blocks[0] as { templates: DrillTemplate[] }).templates[0].diagnostics = [
      { id: "d1", matchExpr: "1 + ; 2", feedback: "Bad" },
    ];
    assert.ok(checkCourse({ manifest: badDiag, html: "" }).some((m) => /invalid math expression/i.test(m)));
  });

  it("hashes course/3 cleanly without altering course/1 or course/2 hashes", () => {
    const v1 = packageFromHtml("<html><title>X</title></html>", { id: "c1" });
    const v2: CoursePackage = {
      manifest: {
        etude: "course/2",
        id: "c2",
        name: "C2",
        version: "1.0.0",
        units: [{ id: "u1", number: 1, title: "U", summary: "S", lessons: [{ id: "l1", title: "L", blocks: [{ type: "markdown", body: "Hi" }] }] }],
      },
      html: "",
    };
    const v3: CoursePackage = {
      manifest: { ...v2.manifest, etude: "course/3" } as CourseV3Manifest,
      html: "",
    };
    assert.equal(courseHash(v1).length, 64);
    assert.equal(courseHash(v2).length, 64);
    assert.equal(courseHash(v3).length, 64);
    assert.notEqual(courseHash(v2), courseHash(v3));
  });

  it("preserves full course/2 backwards compatibility", () => {
    const v2: CourseV2Manifest = {
      etude: "course/2",
      id: "legacy-v2",
      name: "Legacy V2",
      version: "1.0.0",
      units: [{ id: "u1", number: 1, title: "U1", summary: "Summary", lessons: [{ id: "l1", title: "L1", blocks: [{ type: "markdown", body: "Hello" }] }] }],
    };
    assert.deepEqual(checkCourse({ manifest: v2, html: "" }), []);
    assert.equal(isCourseV2(v2), true);
    assert.equal(isCourseV3(v2), false);
    assert.equal(isStructuredCourse(v2), true);
  });

  it("loads a course/3 folder with media assets via loadCourseSource", () => {
    const tmp = makeTemp();
    try {
      const folder = join(tmp.dir, "v3-folder");
      mkdirSync(join(folder, "media"), { recursive: true });
      writeFileSync(join(folder, "course.json"), JSON.stringify(makeSampleV3Manifest()));
      writeFileSync(join(folder, "media", "note.txt"), "hello");
      assert.equal(isCourseImportPayload({ etude: "course/3", id: "c3" }), true);
      assert.equal(isCourseImportPayload({ manifest: { etude: "course/3", id: "c3" } }), true);
      assert.equal(isCourseImportPayload({ package: { manifest: { etude: "course/3", id: "c3" } } }), true);
      assert.equal(isCourseImportPayload({ etude: "pack/1", decks: [] }), false);

      const loaded = loadCourseSource(folder);
      assert.equal(loaded.manifest.etude, "course/3");
      assert.equal(Array.isArray(loaded.media) ? loaded.media.length : 0, 1);
      assert.deepEqual(checkCourse(loaded), []);
    } finally {
      tmp.cleanup();
    }
  });
});

// ========================================================================= 5. Inline mnemonic FSRS-6 & HTTP routes (8 tests)

describe("courses-decks & HTTP routes: inline FSRS-6 mnemonic enrollment, review, and status", () => {
  it("keeps zero decks and zero enrolled cards before any mnemonic is reviewed", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      coursesFor(e).install({ manifest: makeSampleV3Manifest(), html: "" });
      const status = getCourseFsrsStatus(e, "calc-v3-sample");
      assert.equal(status.totalEnrolled, 0);
      assert.equal(status.dueCount, 0);
      assert.equal(e.db.get("SELECT id FROM decks WHERE name = 'Courses::Calculus I::Unit 1'"), undefined);
      e.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("lazily enrolls a single beat mnemonic into Courses::<Title>::Unit <N> with expected tags", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      coursesFor(e).install({ manifest: makeSampleV3Manifest(), html: "" });

      const r1 = reviewCourseMnemonic(e, "calc-v3-sample", "mnem-limit-def", 3, 2400);
      assert.equal(r1.cardId, "course-mnem::calc-v3-sample::mnem-limit-def");
      assert.equal(r1.deckName, "Courses::Calculus I::Unit 1");
      assert.equal(r1.rating, 3);
      assert.ok(r1.state >= 1);

      const count = e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM items WHERE id LIKE 'course-mnem::calc-v3-sample::%'")!.n;
      assert.equal(count, 1);
      const itemRow = e.item(r1.cardId);
      assert.ok(itemRow.tags.includes("course::calc-v3-sample"));
      assert.ok(itemRow.tags.includes("lesson::l1"));
      assert.ok(itemRow.tags.includes("skill::s-limits"));
      assert.ok(itemRow.tags.includes("core-concept"));
      e.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("stays idempotent across repeated reviews with zero duplicates and real FSRS-6 due advancement", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      coursesFor(e).install({ manifest: makeSampleV3Manifest(), html: "" });

      const r1 = reviewCourseMnemonic(e, "calc-v3-sample", "mnem-limit-def", 3, 1800);
      const r2 = reviewCourseMnemonic(e, "calc-v3-sample", "mnem-limit-def", 4, 1200);
      assert.equal(r2.cardId, r1.cardId);
      assert.ok(r2.intervalDays >= 1, `expected Easy rating to schedule >= 1 day, got ${r2.intervalDays}`);
      assert.ok(new Date(r2.due).getTime() > new Date(r1.due).getTime());
      assert.equal(e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM items WHERE id = ?", r1.cardId)!.n, 1);
      assert.equal(e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM cards WHERE item_id = ?", r1.cardId)!.n, 1);
      assert.equal(e.db.get<{ reps: number }>("SELECT reps FROM cards WHERE item_id = ?", r1.cardId)!.reps, 2);
      e.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("supports basic, cloze, and choice mnemonic card types across lesson.blocks and lesson.beats", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      coursesFor(e).install({ manifest: makeSampleV3Manifest(), html: "" });

      const rBasic = reviewCourseMnemonic(e, "calc-v3-sample", "mnem-limit-def", 3);
      const rCloze = reviewCourseMnemonic(e, "calc-v3-sample", "mnem-chain-cloze", 3);
      const rChoice = reviewCourseMnemonic(e, "calc-v3-sample", "mnem-diff-cont", 1);

      assert.equal(e.item(rBasic.cardId).type, "basic");
      assert.equal(e.item(rCloze.cardId).type, "cloze");
      assert.equal(e.item(rChoice.cardId).type, "mcq");
      assert.equal(rCloze.deckName, "Courses::Calculus I::Unit 2");
      assert.equal(rChoice.deckName, "Courses::Calculus I::Unit 2");

      // Pipe-syntax cloze `{{hidden|hint}}` normalizes to standard `{{c1::hidden::hint}}`.
      const pipeManifest = makeSampleV3Manifest({ id: "calc-v3-pipe" });
      pipeManifest.units[0].lessons[0].blocks = [
        {
          type: "mnemonic",
          id: "mnem-pipe-cloze",
          cardType: "cloze",
          prompt: "Power rule says $\\frac{d}{dx}x^n =$ {{n*x^(n-1)|power rule}}.",
        },
      ];
      coursesFor(e).install({ manifest: pipeManifest, html: "" });
      const rPipe = reviewCourseMnemonic(e, "calc-v3-pipe", "mnem-pipe-cloze", 3);
      assert.equal(
        e.item(rPipe.cardId).fields.text,
        "Power rule says $\\frac{d}{dx}x^n =$ {{c1::n*x^(n-1)::power rule}}.",
      );
      e.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("computes dueCount, byMnemonic, and dueBySkill accurately in getCourseFsrsStatus", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      coursesFor(e).install({ manifest: makeSampleV3Manifest(), html: "" });

      const r1 = reviewCourseMnemonic(e, "calc-v3-sample", "mnem-limit-def", 4);
      const r2 = reviewCourseMnemonic(e, "calc-v3-sample", "mnem-chain-cloze", 4);
      reviewCourseMnemonic(e, "calc-v3-sample", "mnem-diff-cont", 4);

      const fresh = getCourseFsrsStatus(e, "calc-v3-sample");
      assert.equal(fresh.totalEnrolled, 3);
      assert.equal(fresh.dueCount, 0);
      assert.equal(fresh.byMnemonic["mnem-limit-def"].isDue, false);

      const pastIso = new Date(Date.now() - 3600_000).toISOString();
      e.db.run("UPDATE cards SET due = ? WHERE item_id IN (?, ?)", pastIso, r1.cardId, r2.cardId);

      const dueStatus = getCourseFsrsStatus(e, "calc-v3-sample");
      assert.equal(dueStatus.totalEnrolled, 3);
      assert.equal(dueStatus.dueCount, 2);
      assert.equal(dueStatus.byMnemonic["mnem-limit-def"].isDue, true);
      assert.equal(dueStatus.byMnemonic["mnem-chain-cloze"].isDue, true);
      assert.equal(dueStatus.byMnemonic["mnem-diff-cont"].isDue, false);
      assert.equal(dueStatus.dueBySkill["s-limits"], 1);
      assert.equal(dueStatus.dueBySkill["s-chain"], 1);
      e.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("rejects cross-deck item ID collisions with 409 Conflict", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      e.upsertItem({
        id: "course-mnem::calc-v3-sample::mnem-conflict",
        type: "basic",
        deck: "Personal",
        fields: { front: "a", back: "b" },
      });
      const m = makeSampleV3Manifest();
      m.units[0].lessons[0].blocks = [
        { type: "mnemonic", id: "mnem-conflict", cardType: "basic", prompt: "Hi", answer: "There" },
      ];
      coursesFor(e).install({ manifest: m, html: "" });

      assert.throws(
        () => reviewCourseMnemonic(e, "calc-v3-sample", "mnem-conflict", 3),
        (err: unknown) => err instanceof EtudeError && err.status === 409,
      );
      e.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("handles POST /api/courses/import and POST /api/courses/:id/mnemonics/:mnemonicId/review over HTTP", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      const app = createApp(e);

      const impRes = await app.request("/api/courses/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(makeSampleV3Manifest()),
      });
      assert.equal(impRes.status, 200);

      const badRating = await app.request("/api/courses/calc-v3-sample/mnemonics/mnem-limit-def/review", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rating: 9 }),
      });
      assert.equal(badRating.status, 400);

      const boolRating = await app.request("/api/courses/calc-v3-sample/mnemonics/mnem-limit-def/review", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rating: true }),
      });
      assert.equal(boolRating.status, 400);

      const badDuration = await app.request("/api/courses/calc-v3-sample/mnemonics/mnem-limit-def/review", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rating: 3, durationMs: "fast" }),
      });
      assert.equal(badDuration.status, 400);

      const missingMnem = await app.request("/api/courses/calc-v3-sample/mnemonics/does-not-exist/review", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rating: 3 }),
      });
      assert.equal(missingMnem.status, 404);

      const revRes = await app.request("/api/courses/calc-v3-sample/mnemonics/mnem-limit-def/review", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rating: 4, durationMs: 1800 }),
      });
      assert.equal(revRes.status, 200);
      const revJson = (await revRes.json()) as { cardId: string; deckName: string; rating: number; intervalDays: number };
      assert.equal(revJson.cardId, "course-mnem::calc-v3-sample::mnem-limit-def");
      assert.equal(revJson.deckName, "Courses::Calculus I::Unit 1");
      assert.equal(revJson.rating, 4);
      assert.ok(revJson.intervalDays >= 1);
      e.close();
    } finally {
      tmp.cleanup();
    }
  });

  it("serves GET /api/courses/:id/fsrs-status over HTTP and 404s on unknown course", async () => {
    const tmp = makeTemp();
    try {
      const e = await Etude.open(join(tmp.dir, "etude.db"), { home: tmp.dir });
      const app = createApp(e);
      coursesFor(e).install({ manifest: makeSampleV3Manifest(), html: "" });
      reviewCourseMnemonic(e, "calc-v3-sample", "mnem-limit-def", 3);

      const stRes = await app.request("/api/courses/calc-v3-sample/fsrs-status");
      assert.equal(stRes.status, 200);
      const stJson = (await stRes.json()) as { totalEnrolled: number; byMnemonic: Record<string, unknown> };
      assert.equal(stJson.totalEnrolled, 1);
      assert.ok(stJson.byMnemonic["mnem-limit-def"]);

      const notFound = await app.request("/api/courses/nonexistent-course/fsrs-status");
      assert.equal(notFound.status, 404);
      e.close();
    } finally {
      tmp.cleanup();
    }
  });
});
