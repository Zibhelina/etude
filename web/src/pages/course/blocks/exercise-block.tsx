import { useEffect, useMemo, useState } from "react";
import { Check, CheckCircle2, ChevronDown, ChevronRight, HelpCircle, Lightbulb, RotateCcw, XCircle } from "lucide-react";
import type { CoursePracticeBlock } from "@/lib/api/types/courses";
import { Markdown } from "@/components/markdown";
import "./blocks.css";

export interface CourseExerciseBlockViewProps {
  block: CoursePracticeBlock;
  savedResult?: { passed: boolean; attempts: number };
  onResult(blockId: string, passed: boolean): void;
}

interface NormalizedOption {
  id: string;
  letter: string;
  label: string;
  feedback: string | null;
  isCorrect: boolean;
}

/** Parses decimals, scientific notation (e.g. 6.022e23), Unicode minus, and simple fractions (e.g. -3/4). */
export function parseNumericAnswer(raw: string): number | null {
  const cleaned = raw.trim().replace(/−/g, "-").replace(/,/g, "");
  if (!cleaned) return null;
  if (cleaned.includes("/")) {
    const parts = cleaned.split("/");
    if (parts.length !== 2) return null;
    const num = Number(parts[0].trim());
    const den = Number(parts[1].trim());
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
    return num / den;
  }
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function normalizeOptions(block: CoursePracticeBlock): NormalizedOption[] {
  const raw = Array.isArray(block.options) ? block.options : [];
  const correctId = typeof block.correctOptionId === "string" ? block.correctOptionId : null;
  const rawAnswer = block.answer;

  return raw.map((opt, idx) => {
    const letter = String.fromCharCode(65 + idx);
    if (typeof opt === "string") {
      const id = String(idx);
      const isCorrect =
        (correctId !== null && (correctId === id || correctId.toLowerCase() === letter.toLowerCase())) ||
        rawAnswer === idx ||
        rawAnswer === id ||
        rawAnswer === opt;
      return { id, letter, label: opt, feedback: null, isCorrect };
    }

    const rec = opt as Record<string, unknown>;
    const id = typeof rec.id === "string" && rec.id ? rec.id : String(idx);
    const label =
      (typeof rec.label === "string" && rec.label) ||
      (typeof rec.text === "string" && rec.text) ||
      "";
    const feedback =
      (typeof rec.feedback === "string" && rec.feedback.trim()) ||
      (typeof rec.explanation === "string" && rec.explanation.trim()) ||
      (typeof rec.why === "string" && rec.why.trim()) ||
      null;

    const isCorrect =
      rec.correct === true ||
      (correctId !== null && correctId === id) ||
      rawAnswer === id ||
      rawAnswer === idx ||
      (typeof rawAnswer === "string" && rawAnswer === label);

    return { id, letter, label, feedback, isCorrect };
  });
}

function normalizeHints(block: CoursePracticeBlock): string[] {
  const rawHints = block.hints;
  if (Array.isArray(rawHints)) {
    return rawHints.filter((h): h is string => typeof h === "string" && h.trim().length > 0);
  }
  if (typeof block.hint === "string" && block.hint.trim()) {
    return [block.hint.trim()];
  }
  return [];
}

export function CourseExerciseBlockView({ block, savedResult, onResult }: CourseExerciseBlockViewProps) {
  const blockId = block.id ?? block.title ?? "exercise";
  const options = useMemo(() => normalizeOptions(block), [block]);
  const hints = useMemo(() => normalizeHints(block), [block]);

  const kind = block.kind ?? (options.length > 0 ? "mcq" : "numeric");
  const solution =
    (typeof block.solution === "string" && block.solution.trim()) ||
    (typeof block.explanation === "string" && block.explanation.trim()) ||
    null;
  const unit = typeof block.unit === "string" && block.unit.trim() ? block.unit.trim() : null;
  const placeholder =
    typeof block.placeholder === "string" && block.placeholder.trim() ? block.placeholder.trim() : "Enter a number";
  const tolerance =
    typeof block.tolerance === "number" && Number.isFinite(block.tolerance) && block.tolerance >= 0
      ? block.tolerance
      : 1e-3;
  const expectedNumeric = useMemo(() => {
    if (typeof block.answer === "number" && Number.isFinite(block.answer)) return block.answer;
    if (typeof block.answer === "string") return parseNumericAnswer(block.answer);
    return null;
  }, [block.answer]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [numericValue, setNumericValue] = useState("");
  const [status, setStatus] = useState<"idle" | "correct" | "wrong">("idle");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(savedResult?.attempts ?? 0);
  const [solved, setSolved] = useState(Boolean(savedResult?.passed));
  const [hintsShown, setHintsShown] = useState(0);
  const [solutionOpen, setSolutionOpen] = useState(false);

  useEffect(() => {
    setSelectedId(null);
    setNumericValue("");
    setStatus("idle");
    setFeedback(null);
    setAttempts(savedResult?.attempts ?? 0);
    setSolved(Boolean(savedResult?.passed));
    setHintsShown(0);
    setSolutionOpen(false);
  }, [blockId]);

  useEffect(() => {
    if (savedResult?.passed) setSolved(true);
  }, [savedResult?.passed]);

  const handleSelectOption = (opt: NormalizedOption) => {
    setSelectedId(opt.id);
    const nextAttempts = attempts + 1;
    setAttempts(nextAttempts);

    if (opt.isCorrect) {
      setStatus("correct");
      setSolved(true);
      setFeedback(opt.feedback ?? "Correct! Nice work.");
      if (solution) setSolutionOpen(true);
      onResult(blockId, true);
    } else {
      setStatus("wrong");
      setFeedback(opt.feedback ?? "Not quite — review the setup or reveal a hint and try again.");
      onResult(blockId, false);
    }
  };

  const handleCheckNumeric = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseNumericAnswer(numericValue);
    if (parsed === null) {
      setStatus("wrong");
      setFeedback("Please enter a valid number (decimals or fractions like `3/2` are accepted).");
      return;
    }

    const nextAttempts = attempts + 1;
    setAttempts(nextAttempts);

    if (expectedNumeric !== null && Math.abs(parsed - expectedNumeric) <= tolerance) {
      setStatus("correct");
      setSolved(true);
      setFeedback(
        `Correct! Your answer **${numericValue.trim()}**${unit ? ` ${unit}` : ""} matches the exact value.`,
      );
      if (solution) setSolutionOpen(true);
      onResult(blockId, true);
    } else {
      setStatus("wrong");
      setFeedback("Not quite within tolerance — check your arithmetic or open a hint and try again.");
      onResult(blockId, false);
    }
  };

  const handleRetry = () => {
    setSelectedId(null);
    setStatus("idle");
    setFeedback(null);
    if (kind === "numeric") setNumericValue("");
  };

  const handleNextHint = () => {
    setHintsShown((prev) => Math.min(hints.length, prev + 1));
  };

  const canShowSolution = Boolean(solution) && (solved || attempts > 0);

  return (
    <section className="cb-block cb-ex-block" aria-label={block.title || "Practice exercise"}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker">
            <HelpCircle size={13} aria-hidden />
            <span>{kind === "numeric" ? "Numeric Check" : "Practice Check"}</span>
          </div>
          {block.title && (
            <h3 className="cb-title">
              <Markdown className="cb-md cb-md-inline">{block.title}</Markdown>
            </h3>
          )}
        </div>
        <div className="cb-head-meta">
          {solved && (
            <span className="cb-pill cb-pill-success">
              <Check size={12} aria-hidden />
              <span>Solved</span>
            </span>
          )}
          {attempts > 0 && !solved && (
            <span className="cb-pill cb-tabular">
              {attempts} {attempts === 1 ? "try" : "tries"}
            </span>
          )}
        </div>
      </header>

      {block.prompt && (
        <div className="cb-ex-prompt">
          <Markdown className="cb-md">{block.prompt}</Markdown>
        </div>
      )}

      {kind === "mcq" && options.length > 0 ? (
        <div className="cb-ex-options" role="group" aria-label="Answer choices">
          {options.map((opt) => {
            const isSelected = selectedId === opt.id;
            let state: "idle" | "selected" | "correct" | "wrong" = "idle";
            if (isSelected && status === "correct") state = "correct";
            else if (isSelected && status === "wrong") state = "wrong";
            else if (isSelected) state = "selected";

            return (
              <button
                key={opt.id}
                type="button"
                className="cb-ex-option"
                data-state={state}
                aria-pressed={isSelected}
                onClick={() => handleSelectOption(opt)}
              >
                <span className="cb-ex-key" aria-hidden>
                  {opt.letter}
                </span>
                <span className="cb-ex-option-body">
                  <Markdown className="cb-md cb-md-inline">{opt.label}</Markdown>
                </span>
                {state === "correct" && (
                  <CheckCircle2 size={17} className="cb-ex-option-icon" style={{ color: "var(--cb-sage)" }} aria-hidden />
                )}
                {state === "wrong" && (
                  <XCircle size={17} className="cb-ex-option-icon" style={{ color: "var(--cb-rose)" }} aria-hidden />
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <form className="cb-ex-numeric-form" onSubmit={handleCheckNumeric}>
          <div className="cb-ex-input-group">
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              className="cb-ex-input"
              placeholder={placeholder}
              value={numericValue}
              aria-label={block.title ? `Answer for ${block.title}` : "Numeric answer"}
              onChange={(e) => {
                setNumericValue(e.target.value);
                if (status !== "idle") {
                  setStatus("idle");
                  setFeedback(null);
                }
              }}
            />
            {unit && <span className="cb-ex-unit">{unit}</span>}
          </div>
          <button type="submit" className="cb-btn cb-btn-primary" style={{ minHeight: 44 }}>
            Check Answer
          </button>
        </form>
      )}

      {/* Diagnostic feedback banner */}
      {feedback && (
        <div
          className="cb-feedback"
          data-tone={status === "correct" ? "correct" : "wrong"}
          role="status"
          aria-live="polite"
        >
          {status === "correct" ? (
            <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden />
          ) : (
            <XCircle size={17} className="cb-feedback-icon" aria-hidden />
          )}
          <div className="cb-feedback-body">
            <Markdown className="cb-md cb-md-inline">{feedback}</Markdown>
          </div>
        </div>
      )}

      {/* Action toolbar: hints, retry, worked solution */}
      {(hints.length > 0 || status === "wrong" || canShowSolution) && (
        <div className="cb-ex-toolbar">
          {hints.length > 0 && hintsShown < hints.length && (
            <button type="button" className="cb-btn cb-btn-sm" onClick={handleNextHint}>
              <Lightbulb size={14} aria-hidden />
              <span>
                Show hint ({hintsShown + 1}/{hints.length})
              </span>
            </button>
          )}

          {status === "wrong" && (
            <button type="button" className="cb-btn cb-btn-sm" onClick={handleRetry}>
              <RotateCcw size={13} aria-hidden />
              <span>Retry</span>
            </button>
          )}

          {canShowSolution && (
            <button
              type="button"
              className="cb-btn cb-btn-ghost cb-btn-sm"
              aria-expanded={solutionOpen}
              onClick={() => setSolutionOpen((open) => !open)}
            >
              {solutionOpen ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
              <span>{solutionOpen ? "Hide worked solution" : "Show worked solution"}</span>
            </button>
          )}
        </div>
      )}

      {/* Progressive hints */}
      {hintsShown > 0 && (
        <div className="cb-hints-list" aria-label="Hints">
          {hints.slice(0, hintsShown).map((hint, idx) => (
            <div key={idx} className="cb-hint-item">
              <span className="cb-hint-num">Hint {idx + 1}.</span>
              <div style={{ minWidth: 0, flex: "1 1 auto" }}>
                <Markdown className="cb-md cb-md-inline">{hint}</Markdown>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Collapsible worked solution */}
      {solution && solutionOpen && (
        <div className="cb-solution">
          <div className="cb-solution-label">Worked Solution</div>
          <Markdown className="cb-md">{solution}</Markdown>
        </div>
      )}
    </section>
  );
}
