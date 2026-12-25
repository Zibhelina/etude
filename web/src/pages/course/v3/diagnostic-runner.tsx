// Adaptive DAG-pruning Smart Placement Check ("Skip what you already know") for Etude Courses v3.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, RotateCcw, SkipForward } from "lucide-react";
import { Markdown } from "@/components/markdown";
import {
  computePlacementSummary,
  createInitialDiagnosticState,
  gradeDiagnosticInput,
  normalizeDiagnosticQuestion,
  recordDiagnosticOutcome,
  selectNextDiagnosticItem,
  type DiagnosticPlacementSummary,
  type DiagnosticRunState,
} from "./diagnostic-logic.ts";
import type {
  CourseDiagnosticConfig,
  CourseDiagnosticProgress,
  CourseSkillNode,
  CourseUnitLike,
} from "./v3-types.ts";
import "./knowledge-graph.css";

export {
  computePlacementSummary,
  createInitialDiagnosticState,
  gradeDiagnosticInput,
  normalizeDiagnosticQuestion,
  recordDiagnosticOutcome,
  selectNextDiagnosticItem,
  type DiagnosticPlacementSummary,
  type DiagnosticRunState,
};

export interface DiagnosticRunnerProps {
  courseName: string;
  diagnostic: CourseDiagnosticConfig;
  skills: readonly CourseSkillNode[];
  units?: readonly CourseUnitLike[];
  /** Optional symbolic expression grader injected by Wave 1B (e.g. src/shared/math-expr.ts). */
  evaluateExpression?: (input: string, expected: string, variables?: string[]) => boolean;
  onComplete(result: CourseDiagnosticProgress): void;
  onCancel(): void;
  className?: string;
}

export function DiagnosticRunner({
  courseName,
  diagnostic,
  skills,
  units,
  evaluateExpression,
  onComplete,
  onCancel,
  className,
}: DiagnosticRunnerProps) {
  const maxQuestions = Math.max(1, diagnostic.maxQuestions ?? 10);
  const [runState, setRunState] = useState<DiagnosticRunState>(() => createInitialDiagnosticState());
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [textInput, setTextInput] = useState("");
  const [lastNote, setLastNote] = useState<string | null>(null);

  const skillById = useMemo(() => new Map(skills.map((s) => [s.id, s])), [skills]);
  const unitById = useMemo(() => new Map((units ?? []).map((u) => [u.id, u])), [units]);
  const currentItem = useMemo(
    () => selectNextDiagnosticItem(diagnostic.items, skills, runState, maxQuestions),
    [diagnostic.items, skills, runState, maxQuestions],
  );
  const currentQuestion = useMemo(
    () => (currentItem ? normalizeDiagnosticQuestion(currentItem) : null),
    [currentItem],
  );
  const summary = useMemo(() => computePlacementSummary(skills, units, runState), [skills, units, runState]);

  const advance = useCallback(
    (outcome: "pass" | "fail" | "skip") => {
      if (!currentItem) return;
      setLastNote(
        outcome === "pass"
          ? "Verified — stepping up"
          : outcome === "skip"
            ? "Skipped — finding your starting point"
            : "Noted — adjusting your starting point",
      );
      setRunState((prev) => recordDiagnosticOutcome(skills, prev, currentItem, outcome));
      setSelectedOptionId(null);
      setTextInput("");
    },
    [currentItem, skills],
  );

  const handleSubmit = useCallback(() => {
    if (!currentItem || !currentQuestion) return;
    if (currentQuestion.kind === "mcq") {
      if (!selectedOptionId) return;
      advance(currentQuestion.options.find((o) => o.id === selectedOptionId)?.isCorrect ? "pass" : "fail");
      return;
    }
    if (!textInput.trim()) return;
    advance(gradeDiagnosticInput(currentQuestion, textInput, evaluateExpression) ? "pass" : "fail");
  }, [advance, currentItem, currentQuestion, evaluateExpression, selectedOptionId, textInput]);

  useEffect(() => {
    if (!currentQuestion) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inEditable = tag === "INPUT" || tag === "TEXTAREA";
      if (e.key === "Enter" && !e.shiftKey) {
        if ((currentQuestion.kind === "mcq" && selectedOptionId) || (currentQuestion.kind !== "mcq" && inEditable && textInput.trim())) {
          e.preventDefault();
          handleSubmit();
        }
        return;
      }
      if (inEditable || currentQuestion.kind !== "mcq") return;
      const k = e.key.toLowerCase();
      const idx = k >= "1" && k <= "9" ? Number(k) - 1 : k >= "a" && k <= "f" ? k.charCodeAt(0) - 97 : -1;
      if (idx >= 0 && idx < currentQuestion.options.length) {
        e.preventDefault();
        setSelectedOptionId(currentQuestion.options[idx].id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentQuestion, handleSubmit, selectedOptionId, textInput]);

  const placedGroups = useMemo(() => {
    const byUnit = new Map<string, CourseSkillNode[]>();
    for (const s of summary.placedOutSkills) {
      const list = byUnit.get(s.unitId) ?? [];
      list.push(s);
      byUnit.set(s.unitId, list);
    }
    return [...byUnit.entries()].map(([unitId, list]) => {
      const u = unitById.get(unitId);
      return { unitId, label: u ? `Unit ${u.number} · ${u.title}` : unitId, skills: list };
    });
  }, [summary.placedOutSkills, unitById]);

  const totalSteps = Math.min(maxQuestions, Math.max(1, diagnostic.items.length));
  const completedCount = runState.askedItemIds.length;
  const canSubmit = currentQuestion ? (currentQuestion.kind === "mcq" ? selectedOptionId !== null : textInput.trim().length > 0) : false;

  const probeMetaLabel = useMemo(() => {
    if (!currentItem) return "Placement probe";
    const skill = skillById.get(currentItem.skillId);
    const unit = skill ? unitById.get(skill.unitId) : undefined;
    return unit ? `Placement probe · Unit ${unit.number}` : "Placement probe";
  }, [currentItem, skillById, unitById]);

  return (
    <section className={`cv3-diag-root ${className ?? ""}`} aria-label="Smart placement check">
      <header className="cv3-diag-header">
        <div className="cv3-diag-header-copy">
          <h2 className="cv3-diag-title">{diagnostic.title?.trim() || "Smart placement check"}</h2>
          <p className="cv3-diag-subtitle">{diagnostic.subtitle?.trim() || `Skip what you already know in ${courseName}.`}</p>
        </div>
      </header>

      <div className="cv3-diag-progress" aria-label={`Progress: ${completedCount} of up to ${totalSteps}`}>
        <div className="cv3-diag-segments" aria-hidden="true">
          {Array.from({ length: totalSteps }, (_, idx) => (
            <span key={idx} className={`cv3-diag-seg ${idx < completedCount ? "is-done" : currentItem && idx === completedCount ? "is-active" : ""}`} />
          ))}
        </div>
        <span className="cv3-diag-step-count">
          {currentItem
            ? `Question ${completedCount + 1} of up to ${totalSteps}`
            : `Completed in ${completedCount} ${completedCount === 1 ? "check" : "checks"}`}
        </span>
      </div>

      {currentItem && currentQuestion ? (
        <div className="cv3-diag-stage">
          <div className="cv3-diag-probe-meta">
            <span>{probeMetaLabel}</span>
          </div>
          {lastNote && <p className="cv3-diag-feedback" role="status">{lastNote}</p>}
          <div className="cv3-diag-prompt"><Markdown>{currentQuestion.prompt}</Markdown></div>

          {currentQuestion.kind === "mcq" ? (
            <div className="cv3-diag-options" role="radiogroup" aria-label="Answer choices">
              {currentQuestion.options.map((opt) => {
                const isSelected = selectedOptionId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={`cv3-diag-option ${isSelected ? "is-selected" : ""}`}
                    onClick={() => setSelectedOptionId(opt.id)}
                  >
                    <span className="cv3-diag-opt-letter" aria-hidden="true">{opt.letter}</span>
                    <span className="cv3-diag-opt-label"><Markdown>{opt.label}</Markdown></span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="cv3-diag-input-row">
              <input
                type="text"
                className="cv3-diag-input"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder={currentQuestion.placeholder}
                autoComplete="off"
                spellCheck={false}
                aria-label={currentQuestion.placeholder}
              />
              {currentQuestion.unit && <span className="cv3-diag-unit">{currentQuestion.unit}</span>}
            </div>
          )}

          <footer className="cv3-diag-actions">
            <button type="button" className="cv3-diag-skip-btn" onClick={() => advance("skip")}>
              <SkipForward size={15} aria-hidden="true" />
              <span>I&apos;m not sure — skip</span>
            </button>
            <button type="button" className="cv3-diag-primary-btn" disabled={!canSubmit} onClick={handleSubmit}>
              <Check size={15} aria-hidden="true" />
              <span>Check answer</span>
            </button>
          </footer>
        </div>
      ) : (
        <div className="cv3-diag-summary">
          <div className="cv3-diag-summary-head">
            <h3 className="cv3-diag-summary-title">Placement summary</h3>
            <p className="cv3-diag-summary-sub">
              {summary.placedOutSkills.length > 0
                ? `You placed out of ${summary.placedOutSkills.length} ${summary.placedOutSkills.length === 1 ? "skill" : "skills"}${summary.placedOutUnitIds.length > 0 ? ` across ${summary.placedOutUnitIds.length} ${summary.placedOutUnitIds.length === 1 ? "unit" : "units"}` : ""}. You can revisit any placed-out lesson anytime.`
                : "Starting from the beginning gives you the cleanest foundation for this course."}
            </p>
          </div>

          {placedGroups.length > 0 && (
            <div className="cv3-diag-placed-list">
              {placedGroups.map((group) => (
                <div key={group.unitId} className="cv3-diag-placed-group">
                  <div className="cv3-diag-placed-unit">{group.label}</div>
                  <div className="cv3-diag-placed-skills">
                    {group.skills.map((skill) => (
                      <span key={skill.id} className="cv3-diag-placed-tag">
                        <span aria-hidden="true">◇</span>
                        <span>{skill.title}</span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {summary.recommendedLessonId && (
            <div className="cv3-diag-rec-box">
              <span className="cv3-diag-rec-label">Recommended starting point</span>
              <div className="cv3-diag-rec-title">{summary.recommendedLessonTitle ?? summary.recommendedLessonId}</div>
              <div className="cv3-diag-rec-meta">
                {summary.recommendedUnitLabel ?? courseName}
                {summary.recommendedMinutes ? ` · ~${summary.recommendedMinutes} min` : ""}
              </div>
            </div>
          )}

          <footer className="cv3-diag-summary-actions">
            <button
              type="button"
              className="cv3-diag-primary-btn"
              onClick={() =>
                onComplete({
                  completedAt: new Date().toISOString(),
                  placedOutSkills: runState.placedOutSkillIds,
                  recommendedLessonId: summary.recommendedLessonId,
                })
              }
            >
              <span>Start at recommended lesson</span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
            <button type="button" className="cv3-diag-secondary-btn" onClick={onCancel}>
              <span>Retake later</span>
            </button>
            <button
              type="button"
              className="cv3-diag-ghost-btn"
              onClick={() => {
                setRunState(createInitialDiagnosticState());
                setSelectedOptionId(null);
                setTextInput("");
                setLastNote(null);
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>Run again</span>
            </button>
          </footer>
        </div>
      )}
    </section>
  );
}
