// Pure adaptive DAG-pruning diagnostic selection, question normalization, and grading logic.
// Kept React/CSS-free so both DiagnosticRunner and Node unit tests execute the exact same code path.

import {
  collectMathIdentifiers,
  gradeDrillSubmission,
  hashSeed,
  instantiateDrillTemplate,
  parseMathExpr,
  type DrillInstance,
} from "../../../../../src/shared/math-expr.ts";
import { getPrerequisiteClosure } from "./fire-engine.ts";
import type {
  CourseDiagnosticItem,
  CourseDrillBlock,
  CoursePracticeBlock,
  CourseSkillNode,
  CourseUnitLike,
} from "./v3-types.ts";

export interface DiagnosticRunState {
  askedItemIds: string[];
  passedSkillIds: string[];
  failedSkillIds: string[];
  placedOutSkillIds: string[];
  targetTier: 1 | 2 | 3;
}

export interface DiagnosticPlacementSummary {
  placedOutSkills: CourseSkillNode[];
  placedOutUnitIds: string[];
  recommendedSkill: CourseSkillNode | null;
  recommendedLessonId: string | null;
  recommendedLessonTitle: string | null;
  recommendedUnitLabel: string | null;
  recommendedMinutes: number | null;
}

export interface NormalizedDiagnosticQuestion {
  kind: "mcq" | "numeric" | "expression";
  prompt: string;
  options: Array<{ id: string; letter: string; label: string; isCorrect: boolean }>;
  expectedAnswer: string | number | null;
  variables?: string[];
  tolerance: number;
  unit?: string;
  placeholder: string;
  drillInstance?: DrillInstance;
}

const MATH_CONSTANTS: ReadonlySet<string> = new Set(["pi", "e", "inf", "infinity"]);

export function createInitialDiagnosticState(): DiagnosticRunState {
  return { askedItemIds: [], passedSkillIds: [], failedSkillIds: [], placedOutSkillIds: [], targetTier: 2 };
}

/**
 * Selects the next highest-information diagnostic probe using DAG pruning:
 * starts at tier 2 -> steps up to tier 3 on pass (pruning placed-out prereqs);
 * steps down to tier 1 on miss/skip (pruning harder dependents of failed prereqs).
 */
export function selectNextDiagnosticItem(
  items: readonly CourseDiagnosticItem[],
  skills: readonly CourseSkillNode[],
  state: DiagnosticRunState,
  maxQuestions = 10,
): CourseDiagnosticItem | null {
  if (state.askedItemIds.length >= maxQuestions) return null;

  const askedSet = new Set(state.askedItemIds);
  const excluded = new Set([...state.passedSkillIds, ...state.placedOutSkillIds, ...state.failedSkillIds]);
  const failedSet = new Set(state.failedSkillIds);
  const closureCache = new Map<string, string[]>();
  const closureOf = (id: string) => {
    let list = closureCache.get(id);
    if (!list) {
      list = getPrerequisiteClosure(skills, id);
      closureCache.set(id, list);
    }
    return list;
  };

  const candidates: Array<{ item: CourseDiagnosticItem; index: number; unplacedClosure: number }> = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (askedSet.has(item.id) || excluded.has(item.skillId)) continue;
    const closure = closureOf(item.skillId);
    if (closure.some((p) => failedSet.has(p))) continue;
    candidates.push({ item, index: i, unplacedClosure: closure.filter((id) => !excluded.has(id)).length });
  }
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const tierDiff = Math.abs(a.item.tier - state.targetTier) - Math.abs(b.item.tier - state.targetTier);
    if (tierDiff !== 0) return tierDiff;
    const closureDiff =
      state.targetTier >= 2 ? b.unplacedClosure - a.unplacedClosure : a.unplacedClosure - b.unplacedClosure;
    return closureDiff || a.index - b.index;
  });
  return candidates[0].item;
}

export function recordDiagnosticOutcome(
  skills: readonly CourseSkillNode[],
  state: DiagnosticRunState,
  item: CourseDiagnosticItem,
  outcome: "pass" | "fail" | "skip",
): DiagnosticRunState {
  const askedItemIds = [...state.askedItemIds, item.id];
  if (outcome === "pass") {
    const placedOutSet = new Set(state.placedOutSkillIds);
    placedOutSet.add(item.skillId);
    for (const p of getPrerequisiteClosure(skills, item.skillId)) placedOutSet.add(p);
    const passedSet = new Set(state.passedSkillIds);
    passedSet.add(item.skillId);
    return {
      askedItemIds,
      passedSkillIds: [...passedSet],
      failedSkillIds: [...state.failedSkillIds],
      placedOutSkillIds: [...placedOutSet],
      targetTier: item.tier < 3 ? ((item.tier + 1) as 1 | 2 | 3) : 3,
    };
  }
  const failedSet = new Set(state.failedSkillIds);
  failedSet.add(item.skillId);
  return {
    askedItemIds,
    passedSkillIds: [...state.passedSkillIds],
    failedSkillIds: [...failedSet],
    placedOutSkillIds: [...state.placedOutSkillIds],
    targetTier: item.tier > 1 ? ((item.tier - 1) as 1 | 2 | 3) : 1,
  };
}

export function computePlacementSummary(
  skills: readonly CourseSkillNode[],
  units: readonly CourseUnitLike[] | undefined,
  state: DiagnosticRunState,
): DiagnosticPlacementSummary {
  const placedSet = new Set(state.placedOutSkillIds);
  const failedSet = new Set(state.failedSkillIds);
  const placedOutSkills = skills.filter((s) => placedSet.has(s.id));

  const byUnit = new Map<string, CourseSkillNode[]>();
  for (const s of skills) {
    const list = byUnit.get(s.unitId) ?? [];
    list.push(s);
    byUnit.set(s.unitId, list);
  }
  const placedOutUnitIds = [...byUnit.entries()]
    .filter(([, list]) => list.length > 0 && list.every((s) => placedSet.has(s.id)))
    .map(([unitId]) => unitId);

  const unplaced = skills.filter((s) => !placedSet.has(s.id));
  const frontier = unplaced.filter((s) => (s.prerequisites ?? []).every((p) => placedSet.has(p)));
  const recommendedSkill =
    frontier.find((s) => failedSet.has(s.id)) ??
    frontier[0] ??
    unplaced.find((s) => failedSet.has(s.id)) ??
    unplaced[0] ??
    null;

  let recommendedLessonId = recommendedSkill?.lessonId ?? null;
  let recommendedLessonTitle = recommendedSkill?.title ?? null;
  let recommendedUnitLabel: string | null = null;
  let recommendedMinutes: number | null = null;

  if (recommendedSkill && units) {
    for (const unit of units) {
      const lesson = (unit.lessons ?? []).find((l) => l.id === recommendedSkill.lessonId);
      if (lesson) {
        recommendedLessonId = lesson.id;
        recommendedLessonTitle = lesson.title;
        recommendedUnitLabel = `Unit ${unit.number} · ${unit.title}`;
        recommendedMinutes = lesson.minutes ?? null;
        break;
      }
    }
  }

  return {
    placedOutSkills,
    placedOutUnitIds,
    recommendedSkill,
    recommendedLessonId,
    recommendedLessonTitle,
    recommendedUnitLabel,
    recommendedMinutes,
  };
}

function inferExpressionVariables(expected: string): string[] | undefined {
  const parsed = parseMathExpr(expected);
  if (!parsed.ok) return undefined;
  const ids = [...collectMathIdentifiers(parsed.ast)].filter((v) => !MATH_CONSTANTS.has(v.toLowerCase()));
  return ids.length > 0 ? ids : undefined;
}

export function normalizeDiagnosticQuestion(item: CourseDiagnosticItem): NormalizedDiagnosticQuestion {
  const block = item.block;
  if (block.type === "drill") {
    const tpl = (block as CourseDrillBlock).templates[0];
    if (tpl) {
      try {
        const inst = instantiateDrillTemplate(tpl, hashSeed(`diag:${item.id}`));
        const options = (inst.options ?? []).map((opt, idx) => ({
          id: opt.id || String(idx),
          letter: String.fromCharCode(65 + idx),
          label: opt.label,
          isCorrect: opt.correct === true,
        }));
        const kind: "mcq" | "numeric" | "expression" =
          inst.answerKind === "mcq" || options.length > 0
            ? "mcq"
            : inst.answerKind === "expression"
              ? "expression"
              : "numeric";
        const expectedAnswer =
          kind === "numeric" && inst.expectedNumeric !== undefined ? inst.expectedNumeric : inst.answer ?? null;
        return {
          kind,
          prompt: inst.prompt,
          options,
          expectedAnswer,
          variables: inst.variables.length > 0 ? inst.variables : undefined,
          tolerance: inst.tolerance,
          placeholder: kind === "expression" ? "Enter an expression" : "Enter a number",
          drillInstance: inst,
        };
      } catch {
        const options = (tpl.options ?? []).map((opt, idx) => ({
          id: opt.id || String(idx),
          letter: String.fromCharCode(65 + idx),
          label: opt.label,
          isCorrect: opt.correct === true,
        }));
        const kind: "mcq" | "numeric" | "expression" =
          tpl.answerKind === "mcq" || options.length > 0
            ? "mcq"
            : tpl.answerKind === "expression"
              ? "expression"
              : "numeric";
        return {
          kind,
          prompt: tpl.prompt,
          options,
          expectedAnswer: tpl.answer ?? null,
          variables: tpl.variables,
          tolerance: tpl.tolerance ?? 1e-3,
          placeholder: kind === "expression" ? "Enter an expression" : "Enter a number",
        };
      }
    }
  }

  if (block.type === "practice" || block.type === "exercise" || block.type === "quiz") {
    const ex = block as CoursePracticeBlock;
    const correctId = typeof ex.correctOptionId === "string" ? ex.correctOptionId : null;
    const options = (Array.isArray(ex.options) ? ex.options : []).map((opt, idx) => {
      const letter = String.fromCharCode(65 + idx);
      if (typeof opt === "string") {
        const id = String(idx);
        const isCorrect =
          (correctId !== null && (correctId === id || correctId.toLowerCase() === letter.toLowerCase())) ||
          ex.answer === idx || ex.answer === id || ex.answer === opt;
        return { id, letter, label: opt, isCorrect };
      }
      const id = opt.id || String(idx);
      const label = opt.label ?? opt.text ?? "";
      const isCorrect =
        opt.correct === true || (correctId !== null && correctId === id) ||
        ex.answer === id || ex.answer === idx || (typeof ex.answer === "string" && ex.answer === label);
      return { id, letter, label, isCorrect };
    });
    const kind: "mcq" | "numeric" | "expression" =
      ex.kind === "mcq" || options.length > 0 ? "mcq" : ex.kind === "expression" ? "expression" : "numeric";
    const expectedAnswer = typeof ex.answer === "number" || typeof ex.answer === "string" ? ex.answer : null;
    const explicitVars = Array.isArray(ex.variables)
      ? ex.variables.filter((v): v is string => typeof v === "string")
      : undefined;
    const variables =
      explicitVars && explicitVars.length > 0
        ? explicitVars
        : kind === "expression" && typeof expectedAnswer === "string"
          ? inferExpressionVariables(expectedAnswer)
          : undefined;
    return {
      kind,
      prompt: ex.prompt ?? ex.title ?? "Solve the problem below.",
      options,
      expectedAnswer,
      variables,
      tolerance: typeof ex.tolerance === "number" && Number.isFinite(ex.tolerance) ? ex.tolerance : 1e-3,
      unit: typeof ex.unit === "string" ? ex.unit : undefined,
      placeholder: ex.placeholder?.trim() || (kind === "expression" ? "Enter an expression" : "Enter a number"),
    };
  }

  return {
    kind: "numeric",
    prompt: typeof block.prompt === "string" ? block.prompt : "Evaluate this skill checkpoint.",
    options: [],
    expectedAnswer: block.type === "interactive-challenge" && typeof block.goal?.target === "number" ? block.goal.target : null,
    tolerance: block.type === "interactive-challenge" && typeof block.goal?.tolerance === "number" ? block.goal.tolerance : 1e-2,
    placeholder: "Enter target value",
  };
}

function parseDiagNumber(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase().replace(/−/g, "-").replace(/,/g, "").replace(/\s+/g, "");
  if (!cleaned) return null;
  const atom = (t: string): number | null => {
    if (t === "pi" || t === "π") return Math.PI;
    if (t === "-pi" || t === "-π") return -Math.PI;
    if (t === "e") return Math.E;
    if (t === "-e") return -Math.E;
    const m = /^(-?)sqrt\(([^)]+)\)$/.exec(t);
    if (m) {
      const v = Number(m[2]);
      return Number.isFinite(v) && v >= 0 ? (m[1] === "-" ? -1 : 1) * Math.sqrt(v) : null;
    }
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  };
  if (cleaned.includes("/")) {
    const parts = cleaned.split("/");
    if (parts.length !== 2) return null;
    const a = atom(parts[0]);
    const b = atom(parts[1]);
    return a !== null && b !== null && b !== 0 ? a / b : null;
  }
  return atom(cleaned);
}

function normalizeExpr(raw: string): string {
  return raw.trim().toLowerCase().replace(/−/g, "-").replace(/\s+/g, "").replace(/(\d)\*([a-z(])/g, "$1$2").replace(/\*\*/g, "^");
}

export function gradeDiagnosticInput(
  q: NormalizedDiagnosticQuestion,
  rawInput: string,
  evaluateExpression?: (input: string, expected: string, variables?: string[]) => boolean,
): boolean {
  if (q.drillInstance) {
    return gradeDrillSubmission(q.drillInstance, rawInput).correct;
  }
  if (q.expectedAnswer === null) return false;
  if (q.kind === "expression" && typeof q.expectedAnswer === "string") {
    if (evaluateExpression) {
      try {
        return evaluateExpression(rawInput, q.expectedAnswer, q.variables);
      } catch {
        // Fall through to normalization check.
      }
    }
    if (normalizeExpr(rawInput) === normalizeExpr(q.expectedAnswer)) return true;
  }
  const got = parseDiagNumber(rawInput);
  const exp = typeof q.expectedAnswer === "number" ? q.expectedAnswer : parseDiagNumber(q.expectedAnswer);
  if (got !== null && exp !== null) return Math.abs(got - exp) <= q.tolerance;
  return normalizeExpr(rawInput) === normalizeExpr(String(q.expectedAnswer));
}
