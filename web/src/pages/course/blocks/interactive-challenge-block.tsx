// Interactive Visual-as-Assessment Challenge Block (`type: "interactive-challenge"`).
// Wraps any registered course widget in frameless mode, wires WidgetGoalTelemetry,
// surfaces misconception diagnostics & progressive hints, and unlocks conceptual explanation.
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Check, CheckCircle2, Lightbulb, RotateCcw, Target } from "lucide-react";
import type {
  ChallengeProgressRecord,
  CourseInteractiveChallengeBlock,
  WidgetGoalTelemetry,
} from "@/lib/api/types/courses";
import { Markdown } from "@/components/markdown";
import { CourseWidgetBlockView, InlineMathText } from "../widgets";
import "./v3-blocks.css";

export interface InteractiveChallengeBlockProps {
  block: CourseInteractiveChallengeBlock;
  savedProgress?: ChallengeProgressRecord;
  hintSignal?: number;
  onResult?: (
    blockId: string,
    passed: boolean,
    telemetry: WidgetGoalTelemetry,
    skillIds?: string[],
  ) => void;
}

export function InteractiveChallengeBlockView({
  block,
  savedProgress,
  hintSignal = 0,
  onResult,
}: InteractiveChallengeBlockProps) {
  const [prevBlockId, setPrevBlockId] = useState(block.id);
  const [telemetry, setTelemetry] = useState<WidgetGoalTelemetry>({
    progress: savedProgress?.passed ? 1 : 0,
    satisfied: Boolean(savedProgress?.passed),
  });
  const [passed, setPassed] = useState(Boolean(savedProgress?.passed));
  const passedRef = useRef(Boolean(savedProgress?.passed));
  const [verifyFeedback, setVerifyFeedback] = useState<{
    tone: "correct" | "wrong" | "warn";
    text: string;
  } | null>(null);
  const [hintsShown, setHintsShown] = useState(0);
  const [resetNonce, setResetNonce] = useState(0);
  const lastHintSignalRef = useRef(hintSignal);
  const prevHintBlockIdRef = useRef(block.id);

  const hints = block.hints ?? [];

  // Reset per-block state during render before child widgets mount so a synchronous
  // child useEmitGoal effect on initial mount is never overwritten by a parent effect.
  if (prevBlockId !== block.id) {
    const initialPassed = Boolean(savedProgress?.passed);
    setPrevBlockId(block.id);
    setPassed(initialPassed);
    setTelemetry({
      progress: initialPassed ? 1 : 0,
      satisfied: initialPassed,
    });
    setVerifyFeedback(null);
    setHintsShown(0);
    setResetNonce(0);
  }

  useEffect(() => {
    passedRef.current = passed;
  }, [passed]);

  useEffect(() => {
    if (savedProgress?.passed) {
      passedRef.current = true;
      setPassed(true);
    }
  }, [savedProgress?.passed]);

  useEffect(() => {
    if (prevHintBlockIdRef.current !== block.id) {
      prevHintBlockIdRef.current = block.id;
      lastHintSignalRef.current = hintSignal;
      return;
    }
    if (hintSignal > lastHintSignalRef.current && hints.length > 0) {
      lastHintSignalRef.current = hintSignal;
      setHintsShown((prev) => Math.min(hints.length, prev + 1));
    }
  }, [block.id, hintSignal, hints.length]);

  const handleGoalChange = useCallback(
    (next: WidgetGoalTelemetry) => {
      setTelemetry(next);
      if (next.satisfied && !passedRef.current) {
        passedRef.current = true;
        setPassed(true);
        setVerifyFeedback({
          tone: "correct",
          text: next.readout
            ? `Target locked (${next.readout}).`
            : "Target locked — nicely done.",
        });
        onResult?.(block.id, true, next, block.skillIds);
      } else if (!next.satisfied && next.misconceptionId && block.diagnostics?.[next.misconceptionId]) {
        setVerifyFeedback({
          tone: "warn",
          text: block.diagnostics[next.misconceptionId],
        });
      }
    },
    [block.diagnostics, block.id, block.skillIds, onResult],
  );

  const handleVerify = () => {
    if (telemetry.satisfied || passedRef.current) {
      passedRef.current = true;
      setPassed(true);
      setVerifyFeedback({
        tone: "correct",
        text: telemetry.readout
          ? `Verified (${telemetry.readout}).`
          : "Verified — target satisfied.",
      });
      onResult?.(block.id, true, { ...telemetry, satisfied: true, progress: 1 }, block.skillIds);
      return;
    }

    const diagText =
      (telemetry.misconceptionId && block.diagnostics?.[telemetry.misconceptionId]) ||
      (telemetry.readout
        ? `Not yet on target (${telemetry.readout}). Adjust the figure and try again.`
        : "Not yet on target — adjust the interactive figure or reveal a hint.");

    setVerifyFeedback({ tone: "wrong", text: diagText });
    onResult?.(block.id, false, telemetry, block.skillIds);
  };

  const handleReset = () => {
    setResetNonce((n) => n + 1);
    setTelemetry({ progress: 0, satisfied: false });
    setVerifyFeedback(null);
  };

  const liveDiagnostic =
    !passed && telemetry.misconceptionId ? block.diagnostics?.[telemetry.misconceptionId] : undefined;
  const pct = passed ? 100 : Math.max(0, Math.min(100, Math.round(telemetry.progress * 100)));

  return (
    <section
      className="cv3-block cv3-ic-block"
      aria-label={block.title || "Interactive challenge"}
      data-challenge-id={block.id}
    >
      {(block.title || passed) && (
        <header className="cv3-head cv3-ic-head">
          <div className="cv3-ic-head-inline">
            <div className="cv3-kicker">
              <Target size={13} aria-hidden="true" />
              <span>Interactive challenge</span>
            </div>
            {block.title && (
              <h3 className="cv3-title">
                <InlineMathText text={block.title} />
              </h3>
            )}
          </div>
          {passed && (
            <div className="cv3-meta-row">
              <span className="cv3-badge is-success">
                <Check size={12} strokeWidth={2.5} aria-hidden="true" />
                <span>Target locked</span>
              </span>
            </div>
          )}
        </header>
      )}

      {block.prompt && (
        <div className="cv3-prompt">
          <Markdown>{block.prompt}</Markdown>
        </div>
      )}

      <div className="cv3-ic-goal-strip">
        <span className="cv3-ic-goal-label">
          <Target size={14} aria-hidden="true" />
          <span>
            <InlineMathText text={block.goal.label} />
          </span>
        </span>
        <span className={`cv3-ic-readout cv3-tabular${passed ? " is-passed" : ""}`}>
          {passed ? (
            <>
              <CheckCircle2 size={14} aria-hidden="true" />
              <span>{telemetry.readout ? `${telemetry.readout} · Locked` : "Locked"}</span>
            </>
          ) : telemetry.readout ? (
            <span>{telemetry.readout}</span>
          ) : (
            <span>{pct > 0 ? `${pct}%` : "Manipulate figure"}</span>
          )}
        </span>
      </div>

      <div className={`cv3-ic-track${passed ? " is-passed" : ""}`} aria-hidden="true" />

      <div className="cv3-ic-stage" data-swipe-lock="true">
        <CourseWidgetBlockView
          key={`${block.id}:${resetNonce}`}
          frameless
          solved={passed}
          block={{
            id: block.id,
            type: "widget",
            widget: block.widget,
            config: block.config,
          }}
          challenge={block.goal}
          onGoalChange={handleGoalChange}
        />
      </div>

      {liveDiagnostic && (!verifyFeedback || verifyFeedback.text !== liveDiagnostic) && (
        <div className="cv3-feedback" data-tone="warn" role="status" aria-live="polite">
          <AlertCircle size={16} className="cv3-feedback-icon" aria-hidden="true" />
          <div className="cv3-feedback-body">
            <Markdown>{liveDiagnostic}</Markdown>
          </div>
        </div>
      )}

      {verifyFeedback && (
        <div className="cv3-feedback" data-tone={verifyFeedback.tone} role="status" aria-live="polite">
          {verifyFeedback.tone === "correct" ? (
            <CheckCircle2 size={16} className="cv3-feedback-icon" aria-hidden="true" />
          ) : (
            <AlertCircle size={16} className="cv3-feedback-icon" aria-hidden="true" />
          )}
          <div className="cv3-feedback-body">
            <Markdown>{verifyFeedback.text}</Markdown>
          </div>
        </div>
      )}

      <div className="cv3-toolbar">
        {!passed && (
          <button type="button" className="cv3-btn is-primary" onClick={handleVerify}>
            <Check size={15} aria-hidden="true" />
            <span>Verify</span>
          </button>
        )}
        {hints.length > 0 && hintsShown < hints.length && (
          <button
            type="button"
            className="cv3-btn is-sm"
            onClick={() => setHintsShown((prev) => Math.min(hints.length, prev + 1))}
          >
            <Lightbulb size={14} aria-hidden="true" />
            <span>
              Hint ({hintsShown + 1}/{hints.length})
            </span>
          </button>
        )}
        <button type="button" className="cv3-btn is-ghost is-sm" onClick={handleReset}>
          <RotateCcw size={13} aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>

      {hintsShown > 0 && (
        <div className="cv3-hints" aria-label="Hints">
          {hints.slice(0, hintsShown).map((hint, idx) => (
            <div key={idx} className="cv3-hint-row">
              <span className="cv3-hint-label">Hint {idx + 1}.</span>
              <div className="cv3-feedback-body">
                <Markdown>{hint}</Markdown>
              </div>
            </div>
          ))}
        </div>
      )}

      {passed && block.explanation && (
        <div className="cv3-explanation">
          <div className="cv3-explanation-head">Why this works</div>
          <Markdown>{block.explanation}</Markdown>
        </div>
      )}
    </section>
  );
}
