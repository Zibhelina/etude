// Parameterized Diagnostic Drill Block (`type: "drill"`).
// Powered by deterministic offline AST engine (`src/shared/math-expr.ts`): seeded variations,
// live KaTeX expression preview, misconception-specific feedback, and segmented Mastery Bar.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Lightbulb,
  Sparkles,
  XCircle,
} from "lucide-react";
import type { CourseDrillBlock, DrillProgressRecord } from "@/lib/api/types/courses";
import {
  exprToLatex,
  gradeDrillSubmission,
  instantiateDrillTemplate,
  parseMathExpr,
  type DrillGradeResult,
} from "../../../../../src/shared/math-expr.ts";
import { Markdown } from "@/components/markdown";
import { InlineMathText } from "../widgets/math-label";
import "./v3-blocks.css";

export interface DrillBlockProps {
  courseId: string;
  block: CourseDrillBlock;
  savedProgress?: DrillProgressRecord;
  hintSignal?: number;
  onProgressChange?: (blockId: string, record: DrillProgressRecord) => void;
  onMastered?: (blockId: string, skillIds?: string[]) => void;
  onMisconception?: (blockId: string, misconceptionId: string, skillIds?: string[]) => void;
}

function defaultDrillRecord(saved?: DrillProgressRecord): DrillProgressRecord {
  return {
    mastered: Boolean(saved?.mastered),
    streak: saved?.streak ?? 0,
    points: saved?.points ?? 0,
    seedOffset: saved?.seedOffset ?? 0,
    attempts: saved?.attempts ?? 0,
    misconceptionsHit: { ...(saved?.misconceptionsHit ?? {}) },
  };
}

const MATH_PREVIEW_TRIGGER = /[*/^()]|(?:\d|\b)[xtuh]\b|\b(?:sqrt|sin|cos|tan|sec|ln|log|exp|abs|pi)\b/i;
const DEFAULT_PREVIEW_VARS = ["x", "t", "u", "h"];

function safeExprLatex(raw: string, variables: string[], alwaysPreview = false): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!alwaysPreview && !MATH_PREVIEW_TRIGGER.test(trimmed)) return null;
  const knownVariables = variables.length > 0 ? variables : DEFAULT_PREVIEW_VARS;
  try {
    const parsed = parseMathExpr(trimmed, { knownVariables });
    if (!parsed.ok) return null;
    return exprToLatex(trimmed);
  } catch {
    return null;
  }
}

export function DrillBlockView({
  courseId,
  block,
  savedProgress,
  hintSignal = 0,
  onProgressChange,
  onMastered,
  onMisconception,
}: DrillBlockProps) {
  const masteryMode = block.mastery?.mode ?? "streak";
  const masteryTarget = Math.max(1, block.mastery?.target ?? 3);

  const [record, setRecord] = useState<DrillProgressRecord>(() => defaultDrillRecord(savedProgress));
  const [inputVal, setInputVal] = useState("");
  const [multiVal, setMultiVal] = useState<Record<string, string>>({});
  const [selectedMcq, setSelectedMcq] = useState<string | null>(null);
  const [grade, setGrade] = useState<DrillGradeResult | null>(null);
  const [solvedCurrent, setSolvedCurrent] = useState(false);
  const [peekedSolution, setPeekedSolution] = useState(false);
  const [hintsShown, setHintsShown] = useState(0);
  const [solutionOpen, setSolutionOpen] = useState(false);
  const lastHintSignalRef = useRef(hintSignal);

  useEffect(() => {
    setRecord(defaultDrillRecord(savedProgress));
    setInputVal("");
    setMultiVal({});
    setSelectedMcq(null);
    setGrade(null);
    setSolvedCurrent(false);
    setPeekedSolution(false);
    setHintsShown(0);
    setSolutionOpen(false);
    lastHintSignalRef.current = hintSignal;
  }, [block.id]);

  const instance = useMemo(() => {
    if (!block.templates.length) return null;
    const tpl = block.templates[record.seedOffset % block.templates.length];
    try {
      return instantiateDrillTemplate(tpl, `${courseId}:${block.id}:${record.seedOffset}`);
    } catch {
      return null;
    }
  }, [block.id, block.templates, courseId, record.seedOffset]);

  useEffect(() => {
    if (hintSignal > lastHintSignalRef.current && instance && instance.hints.length > 0) {
      lastHintSignalRef.current = hintSignal;
      setHintsShown((prev) => Math.min(instance.hints.length, prev + 1));
    }
  }, [hintSignal, instance]);

  const liveLatex = useMemo(() => {
    if (!instance || (instance.answerKind !== "expression" && instance.answerKind !== "numeric")) {
      return null;
    }
    return safeExprLatex(inputVal, instance.variables, instance.answerKind === "expression");
  }, [inputVal, instance]);

  if (!instance) {
    return (
      <section className="cv3-block cv3-surface">
        <p className="cv3-subtitle">This drill has no valid templates configured.</p>
      </section>
    );
  }

  const filledSegments = record.mastered
    ? masteryTarget
    : Math.min(masteryTarget, masteryMode === "points" ? record.points : record.streak);

  const applySubmission = (submission: string | Record<string, string>) => {
    const res = gradeDrillSubmission(instance, submission);
    setGrade(res);
    if (res.parseError) return;

    const nextMisconceptions = { ...record.misconceptionsHit };
    if (res.matchedDiagnostic) {
      nextMisconceptions[res.matchedDiagnostic.id] = (nextMisconceptions[res.matchedDiagnostic.id] ?? 0) + 1;
    }

    let nextStreak = record.streak;
    let nextPoints = record.points;
    let nextMastered = record.mastered;
    const wasMastered = record.mastered;

    if (res.correct) {
      setSolvedCurrent(true);
      if (!solvedCurrent && !peekedSolution) {
        nextStreak = record.streak + 1;
        nextPoints = record.points + 1;
        const metric = masteryMode === "points" ? nextPoints : nextStreak;
        if (metric >= masteryTarget) nextMastered = true;
      }
      if (instance.solution) setSolutionOpen(true);
    } else {
      nextStreak = 0;
    }

    const nextRecord: DrillProgressRecord = {
      ...record,
      mastered: nextMastered,
      streak: nextStreak,
      points: nextPoints,
      attempts: record.attempts + 1,
      misconceptionsHit: nextMisconceptions,
    };

    setRecord(nextRecord);
    onProgressChange?.(block.id, nextRecord);

    if (nextMastered && !wasMastered) {
      onMastered?.(block.id, block.skillIds);
    }
    if (!res.correct && res.matchedDiagnostic) {
      onMisconception?.(block.id, res.matchedDiagnostic.id, block.skillIds);
    }
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (solvedCurrent) {
      handleNextVariation();
      return;
    }
    if (instance.answerKind === "multi-input") {
      applySubmission(multiVal);
    } else if (instance.answerKind === "mcq") {
      if (selectedMcq) applySubmission(selectedMcq);
    } else {
      applySubmission(inputVal);
    }
  };

  const handleNextVariation = () => {
    const nextRecord: DrillProgressRecord = {
      ...record,
      seedOffset: record.seedOffset + 1,
    };
    setRecord(nextRecord);
    onProgressChange?.(block.id, nextRecord);
    setInputVal("");
    setMultiVal({});
    setSelectedMcq(null);
    setGrade(null);
    setSolvedCurrent(false);
    setPeekedSolution(false);
    setHintsShown(0);
    setSolutionOpen(false);
  };

  const handleToggleSolution = () => {
    if (!solutionOpen && !solvedCurrent) setPeekedSolution(true);
    setSolutionOpen((prev) => !prev);
  };

  const feedbackText = grade
    ? grade.correct
      ? peekedSolution
        ? "Correct. Try a fresh variation without peeking to earn the mastery segment."
        : "Correct — clean solve."
      : grade.parseError
        ? grade.parseError
        : grade.matchedDiagnostic
          ? grade.matchedDiagnostic.feedback
          : "Not quite — check your step or reveal a hint, then try again."
    : null;

  return (
    <section
      className="cv3-block cv3-surface"
      aria-label={block.title || "Diagnostic drill"}
      data-drill-id={block.id}
    >
      <header className="cv3-head">
        <div className="cv3-head-main">
          <div className="cv3-kicker">
            <Sparkles size={13} aria-hidden="true" />
            <span>Diagnostic drill · Variation {record.seedOffset + 1}</span>
          </div>
          {block.title && (
            <h3 className="cv3-title">
              <InlineMathText text={block.title} />
            </h3>
          )}
          {block.subtitle && <p className="cv3-subtitle">{block.subtitle}</p>}
        </div>
        <div className="cv3-meta-row">
          {record.mastered && (
            <span className="cv3-badge is-success">
              <Check size={12} strokeWidth={2.5} aria-hidden="true" />
              <span>Skill mastered</span>
            </span>
          )}
        </div>
      </header>

      <div className="cv3-dr-meter" aria-label={`Mastery ${filledSegments} of ${masteryTarget}`}>
        <div className="cv3-dr-segments" aria-hidden="true">
          {Array.from({ length: masteryTarget }, (_, idx) => (
            <span key={idx} className={`cv3-dr-seg${idx < filledSegments ? " is-filled" : ""}`} />
          ))}
        </div>
        <span className="cv3-dr-meter-label cv3-tabular">
          {record.mastered
            ? "Mastered"
            : `${filledSegments} / ${masteryTarget} ${masteryMode === "streak" ? "clean streak" : "points"}`}
        </span>
      </div>

      <div className="cv3-prompt">
        <Markdown>{instance.prompt}</Markdown>
      </div>

      {instance.answerKind === "mcq" && instance.options ? (
        <div className="cv3-options" role="group" aria-label="Drill options">
          {instance.options.map((opt, idx) => {
            const isSelected = selectedMcq === opt.id;
            const letter = String.fromCharCode(65 + idx);
            let optState: "idle" | "selected" | "correct" | "wrong" = "idle";
            if (isSelected && grade) {
              optState = grade.correct ? "correct" : "wrong";
            } else if (isSelected) {
              optState = "selected";
            }
            return (
              <button
                key={opt.id}
                type="button"
                className="cv3-option"
                data-state={optState}
                onClick={() => {
                  setSelectedMcq(opt.id);
                  applySubmission(opt.id);
                }}
              >
                <span className="cv3-option-key" aria-hidden="true">{letter}</span>
                <span className="cv3-option-body">
                  <Markdown>{opt.label}</Markdown>
                </span>
                {optState === "correct" && <CheckCircle2 size={16} style={{ color: "var(--success)", flex: "none" }} aria-hidden="true" />}
                {optState === "wrong" && <XCircle size={16} style={{ color: "var(--danger)", flex: "none" }} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      ) : (
        <form className="cv3-dr-form" onSubmit={handleSubmitForm}>
          {instance.answerKind === "multi-input" && instance.inputs ? (
            <div className="cv3-dr-multi-grid">
              {instance.inputs.map((inp) => {
                const val = multiVal[inp.id] ?? "";
                const fieldStatus =
                  grade?.perInput && inp.id in grade.perInput
                    ? grade.perInput[inp.id]
                      ? "correct"
                      : "wrong"
                    : undefined;
                const preview = safeExprLatex(val, instance.variables, inp.kind === "expression");
                return (
                  <label key={inp.id} className="cv3-dr-field">
                    <span className="cv3-dr-field-label">
                      <InlineMathText text={inp.label} />
                      {inp.unit ? ` (${inp.unit})` : ""}
                    </span>
                    <input
                      type="text"
                      className="cv3-input"
                      data-state={fieldStatus}
                      autoComplete="off"
                      spellCheck={false}
                      value={val}
                      placeholder={inp.kind === "expression" ? "Enter expression" : "Enter value"}
                      onChange={(e) => {
                        setMultiVal((prev) => ({ ...prev, [inp.id]: e.target.value }));
                        if (grade) setGrade(null);
                      }}
                    />
                    {preview && (
                      <div className="cv3-latex-preview">
                        <span className="cv3-latex-preview-label">Preview</span>
                        <InlineMathText text={`$${preview}$`} />
                      </div>
                    )}
                  </label>
                );
              })}
            </div>
          ) : (
            <div>
              <div className="cv3-dr-input-row">
                <input
                  type="text"
                  inputMode={instance.answerKind === "numeric" ? "decimal" : "text"}
                  className="cv3-input"
                  data-state={grade ? (grade.correct ? "correct" : "wrong") : undefined}
                  autoComplete="off"
                  spellCheck={false}
                  value={inputVal}
                  placeholder={
                    instance.answerKind === "expression"
                      ? "Enter expression (e.g. 2x + 1, sin(x), pi/2)"
                      : "Enter number or fraction (e.g. 3/4, pi/2)"
                  }
                  aria-label="Drill answer"
                  onChange={(e) => {
                    setInputVal(e.target.value);
                    if (grade) setGrade(null);
                  }}
                />
                {!solvedCurrent && (
                  <button type="submit" className="cv3-btn is-primary">
                    Check
                  </button>
                )}
              </div>
              {liveLatex && (
                <div className="cv3-latex-preview" aria-live="polite">
                  <span className="cv3-latex-preview-label">Preview</span>
                  <InlineMathText text={`$${liveLatex}$`} />
                </div>
              )}
            </div>
          )}

          {instance.answerKind === "multi-input" && !solvedCurrent && (
            <div>
              <button type="submit" className="cv3-btn is-primary">
                Check answers
              </button>
            </div>
          )}
        </form>
      )}

      {feedbackText && grade && (
        <div
          className="cv3-feedback"
          data-tone={grade.correct ? "correct" : grade.matchedDiagnostic ? "warn" : "wrong"}
          role="status"
          aria-live="polite"
        >
          {grade.correct ? (
            <CheckCircle2 size={16} className="cv3-feedback-icon" aria-hidden="true" />
          ) : grade.matchedDiagnostic ? (
            <AlertCircle size={16} className="cv3-feedback-icon" aria-hidden="true" />
          ) : (
            <XCircle size={16} className="cv3-feedback-icon" aria-hidden="true" />
          )}
          <div className="cv3-feedback-body">
            <Markdown>{feedbackText}</Markdown>
          </div>
        </div>
      )}

      <div className="cv3-toolbar">
        {(solvedCurrent || (grade && !grade.correct && !grade.parseError)) && (
          <button
            type="button"
            className={solvedCurrent ? "cv3-btn is-primary" : "cv3-btn is-sm"}
            onClick={handleNextVariation}
          >
            <span>Next variation</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        )}
        {instance.hints.length > 0 && hintsShown < instance.hints.length && (
          <button
            type="button"
            className="cv3-btn is-sm"
            onClick={() => setHintsShown((prev) => Math.min(instance.hints.length, prev + 1))}
          >
            <Lightbulb size={14} aria-hidden="true" />
            <span>
              Hint ({hintsShown + 1}/{instance.hints.length})
            </span>
          </button>
        )}
        {instance.solution && (
          <button
            type="button"
            className="cv3-btn is-ghost is-sm"
            aria-expanded={solutionOpen}
            onClick={handleToggleSolution}
          >
            {solutionOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
            <span>{solutionOpen ? "Hide solution" : "Show solution"}</span>
          </button>
        )}
      </div>

      {hintsShown > 0 && (
        <div className="cv3-hints" aria-label="Hints">
          {instance.hints.slice(0, hintsShown).map((hint, idx) => (
            <div key={idx} className="cv3-hint-row">
              <span className="cv3-hint-label">Hint {idx + 1}.</span>
              <div className="cv3-feedback-body">
                <Markdown>{hint}</Markdown>
              </div>
            </div>
          ))}
        </div>
      )}

      {solutionOpen && instance.solution && (
        <div className="cv3-explanation">
          <div className="cv3-explanation-head">Worked solution</div>
          <Markdown>{instance.solution}</Markdown>
        </div>
      )}
    </section>
  );
}
