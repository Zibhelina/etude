// Backward-Faded Worked Example Block (`type: "worked-example"`).
// Shown steps display derivations paired with rationale; faded steps prompt inline
// symbolic/numeric/MCQ completion with live KaTeX preview, hints, reveal, and takeaway unlock.
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, BookOpen, Check, CheckCircle2, Eye, Lightbulb, XCircle } from "lucide-react";
import type {
  CourseWorkedExampleBlock,
  WorkedExampleStep,
} from "@/lib/api/types/courses";
import {
  areExpressionsEquivalent,
  exprToLatex,
  parseMathExpr,
  parseNumericInput,
} from "../../../../../src/shared/math-expr.ts";
import { Markdown } from "@/components/markdown";
import { InlineMathText } from "../widgets/math-label";
import "./v3-blocks.css";

export interface WorkedExampleBlockProps {
  block: CourseWorkedExampleBlock;
  savedProgress?: { completedSteps: string[]; mastered: boolean };
  expandAll?: boolean;
  hintSignal?: number;
  onProgressChange?: (
    blockId: string,
    next: { completedSteps: string[]; mastered: boolean },
    skillIds?: string[],
  ) => void;
}

interface StepFeedback {
  tone: "correct" | "wrong" | "warn";
  text: string;
}

function checkFadedStep(step: WorkedExampleStep, rawInput: string): StepFeedback & { passed: boolean } {
  const check = step.check;
  if (!check) return { passed: true, tone: "correct", text: "Step completed." };

  if (check.kind === "mcq") {
    const opt = (check.options ?? []).find((o) => o.id === rawInput);
    if (!opt) return { passed: false, tone: "wrong", text: "Please select an option." };
    if (opt.correct) {
      return { passed: true, tone: "correct", text: opt.feedback || "Correct step." };
    }
    return {
      passed: false,
      tone: opt.feedback ? "warn" : "wrong",
      text: opt.feedback || "Not quite — review the previous step or reveal a hint.",
    };
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { passed: false, tone: "wrong", text: "Enter your step before checking." };
  }

  const tol = check.tolerance ?? (check.kind === "numeric" ? 1e-4 : 1e-6);

  if (check.kind === "numeric") {
    const parsed = parseNumericInput(trimmed);
    if (!parsed.ok) return { passed: false, tone: "wrong", text: parsed.error };
    const exp =
      typeof check.answer === "number"
        ? { ok: true as const, value: check.answer }
        : parseNumericInput(String(check.answer ?? ""));
    if (!exp.ok) return { passed: false, tone: "wrong", text: "Missing expected numeric value." };
    if (Math.abs(parsed.value - exp.value) <= tol) {
      return { passed: true, tone: "correct", text: "Exact match — nicely done." };
    }
    for (const diag of check.diagnostics ?? []) {
      if (diag.matchExpr) {
        const dp = parseNumericInput(diag.matchExpr);
        if (dp.ok && Math.abs(parsed.value - dp.value) <= tol) {
          return { passed: false, tone: "warn", text: diag.feedback };
        }
      }
      if ((diag.matchPattern === "sign-flip" || diag.matchPattern === "missing-negative") && Math.abs(parsed.value + exp.value) <= tol) {
        return { passed: false, tone: "warn", text: diag.feedback };
      }
      if (diag.matchPattern === "reciprocal" && Math.abs(exp.value) > tol && Math.abs(parsed.value - 1 / exp.value) <= tol) {
        return { passed: false, tone: "warn", text: diag.feedback };
      }
    }
    return { passed: false, tone: "wrong", text: "Not quite — check your calculation or open a hint." };
  }

  const expected = String(check.answer ?? "");
  const vars = check.variables ?? [];
  const eq = areExpressionsEquivalent(trimmed, expected, vars, [-5, 5], tol);
  if (eq.ok && eq.equivalent) {
    return { passed: true, tone: "correct", text: "Equivalent expression — step verified." };
  }
  const syntax = parseMathExpr(trimmed, { knownVariables: vars });
  if (!syntax.ok) return { passed: false, tone: "wrong", text: syntax.error };

  for (const diag of check.diagnostics ?? []) {
    if (diag.matchExpr) {
      const m = areExpressionsEquivalent(trimmed, diag.matchExpr, vars, [-5, 5], tol);
      if (m.ok && m.equivalent) {
        return { passed: false, tone: "warn", text: diag.feedback };
      }
    }
    if (diag.matchPattern === "sign-flip" || diag.matchPattern === "missing-negative") {
      const neg = areExpressionsEquivalent(trimmed, `-(${expected})`, vars, [-5, 5], tol);
      if (neg.ok && neg.equivalent) {
        return { passed: false, tone: "warn", text: diag.feedback };
      }
    }
  }
  return { passed: false, tone: "wrong", text: "Not quite equivalent — check the algebra or open a hint." };
}

function previewLatex(raw: string, vars: string[]): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = parseMathExpr(trimmed, { knownVariables: vars });
  if (!parsed.ok) return null;
  try {
    return exprToLatex(trimmed);
  } catch {
    return null;
  }
}

export function WorkedExampleBlockView({
  block,
  savedProgress,
  expandAll = false,
  hintSignal = 0,
  onProgressChange,
}: WorkedExampleBlockProps) {
  const fadedIds = useMemo(
    () => block.steps.filter((s) => s.mode === "faded").map((s) => s.id),
    [block.steps],
  );

  const [completed, setCompleted] = useState<string[]>(() => savedProgress?.completedSteps ?? []);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [feedbacks, setFeedbacks] = useState<Record<string, StepFeedback>>({});
  const [hintOpen, setHintOpen] = useState<Record<string, boolean>>({});
  const lastHintSignalRef = useRef(hintSignal);

  useEffect(() => {
    setCompleted(savedProgress?.completedSteps ?? []);
    setRevealed({});
    setInputs({});
    setFeedbacks({});
    setHintOpen({});
    lastHintSignalRef.current = hintSignal;
  }, [block.id]);

  useEffect(() => {
    if (hintSignal > lastHintSignalRef.current) {
      lastHintSignalRef.current = hintSignal;
      const nextStep = block.steps.find(
        (s) => s.mode === "faded" && s.hint && !completed.includes(s.id) && !revealed[s.id] && !hintOpen[s.id],
      );
      if (nextStep) {
        setHintOpen((prev) => ({ ...prev, [nextStep.id]: true }));
      }
    }
  }, [block.steps, completed, hintOpen, hintSignal, revealed]);

  const markStepDone = (stepId: string) => {
    const nextCompleted = completed.includes(stepId) ? completed : [...completed, stepId];
    setCompleted(nextCompleted);
    const allSolved = fadedIds.every((id) => nextCompleted.includes(id));
    onProgressChange?.(
      block.id,
      { completedSteps: nextCompleted, mastered: allSolved },
      block.skillIds,
    );
  };

  const handleCheckStep = (step: WorkedExampleStep, overrideVal?: string) => {
    const val = overrideVal ?? inputs[step.id] ?? "";
    const result = checkFadedStep(step, val);
    setFeedbacks((prev) => ({ ...prev, [step.id]: { tone: result.tone, text: result.text } }));
    if (result.passed) {
      markStepDone(step.id);
    }
  };

  const handleRevealStep = (stepId: string) => {
    // Revealing a step displays the derivation without granting unearned mastery credit.
    setRevealed((prev) => ({ ...prev, [stepId]: true }));
  };

  const allResolved =
    expandAll ||
    fadedIds.every((id) => completed.includes(id) || Boolean(revealed[id]));

  const solvedCount = fadedIds.filter((id) => completed.includes(id)).length;

  return (
    <section
      className="cv3-block cv3-surface"
      aria-label={block.title || "Worked example"}
      data-worked-example-id={block.id}
    >
      <header className="cv3-head">
        <div className="cv3-head-main">
          <div className="cv3-kicker">
            <BookOpen size={13} aria-hidden="true" />
            <span>Worked example</span>
          </div>
          <h3 className="cv3-title">
            <InlineMathText text={block.title} />
          </h3>
        </div>
        {fadedIds.length > 0 && (
          <div className="cv3-meta-row">
            <span className={`cv3-badge cv3-tabular${allResolved ? " is-success" : ""}`}>
              {allResolved && <Check size={12} strokeWidth={2.5} aria-hidden="true" />}
              <span>
                {allResolved
                  ? "Complete"
                  : `${solvedCount} / ${fadedIds.length} ${fadedIds.length === 1 ? "check" : "checks"}`}
              </span>
            </span>
          </div>
        )}
      </header>

      <div className="cv3-prompt">
        <Markdown>{block.statement}</Markdown>
      </div>

      <div className="cv3-we-steps">
        {block.steps.map((step, idx) => {
          const isFaded = step.mode === "faded";
          const isDone = !isFaded || expandAll || completed.includes(step.id) || Boolean(revealed[step.id]);
          const val = inputs[step.id] ?? "";
          const fb = feedbacks[step.id];
          const latex =
            isFaded && !isDone && step.check?.kind === "expression"
              ? previewLatex(val, step.check.variables ?? [])
              : null;

          return (
            <div
              key={step.id}
              className={`cv3-we-step${isFaded ? " is-faded" : ""}${isFaded && isDone ? " is-done" : ""}`}
            >
              <span className="cv3-we-num cv3-tabular" aria-hidden="true">
                {isFaded && isDone ? <Check size={12} strokeWidth={2.5} /> : idx + 1}
              </span>

              <div className="cv3-we-step-body">
                {isDone ? (
                  <div className="cv3-we-step-row">
                    <div>
                      <Markdown>{step.content}</Markdown>
                    </div>
                    <div className="cv3-we-rationale">
                      <InlineMathText text={step.label} />
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="cv3-we-faded-label">
                      <InlineMathText text={step.label} />
                    </div>

                    {step.check?.kind === "mcq" && step.check.options ? (
                      <div className="cv3-options" role="group" aria-label={step.label}>
                        {step.check.options.map((opt, optIdx) => {
                          const letter = String.fromCharCode(65 + optIdx);
                          const isSelected = val === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              className="cv3-option"
                              data-state={isSelected && fb ? (fb.tone === "correct" ? "correct" : "wrong") : "idle"}
                              onClick={() => {
                                setInputs((prev) => ({ ...prev, [step.id]: opt.id }));
                                handleCheckStep(step, opt.id);
                              }}
                            >
                              <span className="cv3-option-key" aria-hidden="true">{letter}</span>
                              <span className="cv3-option-body">
                                <Markdown>{opt.label}</Markdown>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : step.check ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleCheckStep(step);
                        }}
                      >
                        <div className="cv3-dr-input-row">
                          <input
                            type="text"
                            inputMode="text"
                            className="cv3-input"
                            data-state={fb ? (fb.tone === "correct" ? "correct" : "wrong") : undefined}
                            autoComplete="off"
                            spellCheck={false}
                            value={val}
                            placeholder={
                              step.check.kind === "expression"
                                ? "Enter exact expression"
                                : "Enter exact value or fraction"
                            }
                            aria-label={step.label}
                            onChange={(e) => {
                              setInputs((prev) => ({ ...prev, [step.id]: e.target.value }));
                              if (fb) {
                                setFeedbacks((prev) => {
                                  const next = { ...prev };
                                  delete next[step.id];
                                  return next;
                                });
                              }
                            }}
                          />
                          <button type="submit" className="cv3-btn is-primary">
                            Check step
                          </button>
                        </div>
                        {step.check.kind === "expression" && val.trim().length > 0 && (
                          <div className="cv3-latex-preview" aria-live="polite">
                            <span className="cv3-latex-preview-label">Preview</span>
                            {latex ? (
                              <InlineMathText text={`$${latex}$`} />
                            ) : (
                              <span className="cv3-subtitle" style={{ margin: 0 }}>
                                Keep typing…
                              </span>
                            )}
                          </div>
                        )}
                      </form>
                    ) : null}

                    {fb && (
                      <div className="cv3-feedback" data-tone={fb.tone} role="status" aria-live="polite">
                        {fb.tone === "correct" ? (
                          <CheckCircle2 size={15} className="cv3-feedback-icon" aria-hidden="true" />
                        ) : fb.tone === "warn" ? (
                          <AlertCircle size={15} className="cv3-feedback-icon" aria-hidden="true" />
                        ) : (
                          <XCircle size={15} className="cv3-feedback-icon" aria-hidden="true" />
                        )}
                        <div className="cv3-feedback-body">
                          <Markdown>{fb.text}</Markdown>
                        </div>
                      </div>
                    )}

                    <div className="cv3-toolbar">
                      {step.hint && !hintOpen[step.id] && (
                        <button
                          type="button"
                          className="cv3-btn is-sm"
                          onClick={() => setHintOpen((prev) => ({ ...prev, [step.id]: true }))}
                        >
                          <Lightbulb size={13} aria-hidden="true" />
                          <span>Hint</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="cv3-btn is-ghost is-sm"
                        onClick={() => handleRevealStep(step.id)}
                      >
                        <Eye size={13} aria-hidden="true" />
                        <span>Reveal step</span>
                      </button>
                    </div>

                    {step.hint && hintOpen[step.id] && (
                      <div className="cv3-hints">
                        <div className="cv3-hint-row">
                          <span className="cv3-hint-label">Hint.</span>
                          <div className="cv3-feedback-body">
                            <Markdown>{step.hint}</Markdown>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {allResolved && block.takeaway && (
        <div className="cv3-we-takeaway">
          <div className="cv3-explanation-head">Key takeaway</div>
          <Markdown>{block.takeaway}</Markdown>
        </div>
      )}
    </section>
  );
}
