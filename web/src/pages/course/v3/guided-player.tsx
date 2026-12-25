// Dual-Lens Guided Flow Player for Etude Courses v3 (with automatic course/2 beat chunking).
// Features: 3px segmented beat rail, centered 740px Open Canvas stage (.cv3-guided),
// progressive reveal slots, obligatory Same-Session Memory Retry beat on FSRS lapse (Again/Hard),
// sticky quiet bottom action bar, full keyboard shortcuts, and swipe-safe mobile touch.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Eye,
  Lightbulb,
} from "lucide-react";
import type {
  CourseBeat,
  CourseMnemonicBlock,
  CourseMnemonicReviewResult,
  CourseV3Block,
  CourseV3Lesson,
  DrillProgressRecord,
  WidgetGoalTelemetry,
} from "@/lib/api/types/courses";
import { InlineMathText } from "../widgets/math-label";
import { renderV3Block, type V3BlockRenderContext } from "../blocks/render-v3-block";
import { autoChunkLessonToBeats } from "./auto-chunk";
import "./guided-player.css";

export interface CourseGuidedPlayerProps {
  lesson: CourseV3Lesson;
  unitNumber: number;
  unitTitle: string;
  initialBeatIndex: number;
  hasPrevLesson: boolean;
  hasNextLesson: boolean;
  showReferenceButton?: boolean;
  renderContext: Omit<V3BlockRenderContext, "framelessWidgets" | "isActiveBeat" | "isRetryBeat" | "hintSignal">;
  onBeatChange(lessonId: string, beatIndex: number): void;
  onBeatComplete(beatKey: string): void;
  onToggleLens(): void;
  onPrevLesson(): void;
  onNextLesson(): void;
  onOpenOverview(): void;
}

const BEAT_KIND_LABELS: Record<string, string> = {
  hook: "Opening question",
  discover: "Explore",
  concept: "Core idea",
  challenge: "Interactive challenge",
  example: "Worked example",
  drill: "Diagnostic drill",
  mnemonic: "Memory check",
  synthesis: "Synthesis",
};

const INLINE_HINT_BLOCK_TYPES = new Set([
  "interactive-challenge",
  "worked-example",
  "drill",
  "proof-builder",
]);

function beatHasHints(beat: CourseBeat): boolean {
  return beat.blocks.some((b) => {
    if (b.type === "interactive-challenge" || b.type === "proof-builder") {
      return Array.isArray(b.hints) && b.hints.length > 0;
    }
    if (b.type === "drill") {
      return Array.isArray(b.templates) && b.templates.some((t) => Array.isArray(t.hints) && t.hints.length > 0);
    }
    if (b.type === "worked-example") {
      return Array.isArray(b.steps) && b.steps.some((s) => s.mode === "faded" && Boolean(s.hint));
    }
    return false;
  });
}

function beatHasInlineHintButton(beat: CourseBeat): boolean {
  return beat.blocks.some((b) => INLINE_HINT_BLOCK_TYPES.has(b.type));
}

function beatHasUnsolvedCheck(
  beat: CourseBeat,
  lessonId: string,
  state: V3BlockRenderContext["state"],
): boolean {
  return beat.blocks.some((b, idx) => {
    const id = typeof b.id === "string" && b.id ? b.id : `${lessonId}-b-${idx}`;
    switch (b.type) {
      case "interactive-challenge":
        return !state.challenges?.[id]?.passed;
      case "worked-example": {
        const hasFaded = Array.isArray(b.steps) && b.steps.some((s) => s.mode === "faded");
        return hasFaded && !state.workedExamples?.[id]?.mastered;
      }
      case "drill":
        return !state.drills?.[id]?.mastered;
      case "proof-builder":
        return !state.proofs?.[id]?.solved;
      case "exercise":
      case "practice":
      case "quiz":
        return !state.exercises[id]?.passed;
      default:
        return false;
    }
  });
}

function isSwipeLockedTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      '[data-swipe-lock="true"], input, textarea, select, button, a, video, svg, canvas, [contenteditable="true"]',
    ),
  );
}

export function CourseGuidedPlayer({
  lesson,
  unitNumber,
  unitTitle,
  initialBeatIndex,
  hasPrevLesson,
  hasNextLesson,
  showReferenceButton = false,
  renderContext,
  onBeatChange,
  onBeatComplete,
  onToggleLens,
  onPrevLesson,
  onNextLesson,
  onOpenOverview,
}: CourseGuidedPlayerProps) {
  const baseBeats = useMemo(() => autoChunkLessonToBeats(lesson), [lesson]);

  // Index all mnemonic blocks in this lesson so any in-session lapse (Again/Hard)
  // can be re-queued into an obligatory Same-Session Memory Retry wrap-up beat.
  const mnemonicById = useMemo(() => {
    const map = new Map<string, CourseMnemonicBlock>();
    const collect = (blocks: readonly CourseV3Block[] | undefined) => {
      for (const b of blocks ?? []) {
        if (b.type === "mnemonic" && typeof b.id === "string") {
          map.set(b.id, b as CourseMnemonicBlock);
        }
      }
    };
    for (const beat of baseBeats) {
      collect(beat.blocks);
      collect(beat.reveal);
    }
    return map;
  }, [baseBeats]);

  const [lapsedMnemonicIds, setLapsedMnemonicIds] = useState<string[]>([]);
  const [beatIndex, setBeatIndex] = useState(() =>
    Math.max(0, Math.min(Math.max(0, baseBeats.length - 1), initialBeatIndex)),
  );
  const [revealedByBeat, setRevealedByBeat] = useState<Record<string, boolean>>({});
  const [hintSignal, setHintSignal] = useState(0);

  const stageScrollRef = useRef<HTMLDivElement>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const clamped = Math.max(0, Math.min(Math.max(0, baseBeats.length - 1), initialBeatIndex));
    setBeatIndex(clamped);
    setLapsedMnemonicIds([]);
    setRevealedByBeat({});
    setHintSignal(0);
  }, [lesson.id]);

  const retryBeatPrefix = `${lesson.id}::retry-`;

  const beats = useMemo<CourseBeat[]>(() => {
    if (lapsedMnemonicIds.length === 0) return baseBeats;
    const validIds = lapsedMnemonicIds.filter((id) => mnemonicById.has(id));
    if (validIds.length === 0) return baseBeats;
    const retryBeats: CourseBeat[] = validIds.map((id, idx) => ({
      id: `${retryBeatPrefix}${idx}-${id}`,
      kind: "mnemonic",
      title:
        validIds.length > 1
          ? `Quick memory check (${idx + 1} of ${validIds.length})`
          : "Quick memory check before you finish",
      blocks: [mnemonicById.get(id)!],
      gate: "attempt",
    }));
    return [...baseBeats, ...retryBeats];
  }, [baseBeats, lapsedMnemonicIds, mnemonicById, retryBeatPrefix]);

  const safeIndex = Math.max(0, Math.min(Math.max(0, beats.length - 1), beatIndex));
  const activeBeat = beats[safeIndex] ?? null;
  const isRetryBeat = Boolean(activeBeat?.id.startsWith(retryBeatPrefix));
  const hasReveal = Boolean(activeBeat?.reveal && activeBeat.reveal.length > 0);
  const isRevealed = activeBeat ? Boolean(revealedByBeat[activeBeat.id]) : false;
  const isLastBeat = safeIndex >= beats.length - 1;

  const scrollStageTop = useCallback(() => {
    requestAnimationFrame(() => {
      if (stageScrollRef.current) {
        stageScrollRef.current.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  }, []);

  const jumpToBeat = useCallback(
    (nextIndex: number) => {
      if (nextIndex < 0 || nextIndex >= beats.length) return;
      setBeatIndex(nextIndex);
      setHintSignal(0);
      onBeatChange(lesson.id, nextIndex);
      scrollStageTop();
    },
    [beats.length, lesson.id, onBeatChange, scrollStageTop],
  );

  const revealCurrent = useCallback(() => {
    if (!activeBeat || !hasReveal) return;
    setRevealedByBeat((prev) => ({ ...prev, [activeBeat.id]: true }));
  }, [activeBeat, hasReveal]);

  const goForward = useCallback(() => {
    if (!activeBeat) {
      onNextLesson();
      return;
    }
    if (hasReveal && !isRevealed) {
      revealCurrent();
      return;
    }
    onBeatComplete(`${lesson.id}::${activeBeat.id}`);
    if (!isLastBeat) {
      jumpToBeat(safeIndex + 1);
    } else {
      onNextLesson();
    }
  }, [
    activeBeat,
    hasReveal,
    isLastBeat,
    isRevealed,
    jumpToBeat,
    lesson.id,
    onBeatComplete,
    onNextLesson,
    revealCurrent,
    safeIndex,
  ]);

  const goBack = useCallback(() => {
    if (safeIndex > 0) {
      jumpToBeat(safeIndex - 1);
    } else if (hasPrevLesson) {
      onPrevLesson();
    } else {
      onOpenOverview();
    }
  }, [hasPrevLesson, jumpToBeat, onOpenOverview, onPrevLesson, safeIndex]);

  // Wrap block callbacks so Guided Flow auto-reveals reveal slots and queues FSRS lapses.
  const wrappedCtx = useMemo<V3BlockRenderContext>(() => {
    const autoReveal = () => {
      if (activeBeat && hasReveal && !isRevealed) {
        setRevealedByBeat((prev) => ({ ...prev, [activeBeat.id]: true }));
      }
    };
    return {
      ...renderContext,
      framelessWidgets: true,
      isActiveBeat: true,
      isRetryBeat,
      hintSignal,
      onExerciseResult: (blockId: string, passed: boolean) => {
        renderContext.onExerciseResult(blockId, passed);
        if (passed) autoReveal();
      },
      onChallengeResult: (
        blockId: string,
        passed: boolean,
        telemetry: WidgetGoalTelemetry,
        skillIds?: string[],
      ) => {
        renderContext.onChallengeResult?.(blockId, passed, telemetry, skillIds);
        if (passed) autoReveal();
      },
      onDrillProgress: (blockId: string, rec: DrillProgressRecord) => {
        renderContext.onDrillProgress?.(blockId, rec);
        if (rec.mastered) autoReveal();
      },
      onWorkedExampleProgress: (
        blockId: string,
        next: { completedSteps: string[]; mastered: boolean },
        skillIds?: string[],
      ) => {
        renderContext.onWorkedExampleProgress?.(blockId, next, skillIds);
        if (next.mastered) autoReveal();
      },
      onProofResult: (blockId: string, solved: boolean, attempts: number, skillIds?: string[]) => {
        renderContext.onProofResult?.(blockId, solved, attempts, skillIds);
        if (solved) autoReveal();
      },
      onMnemonicRated: (
        mnemonicId: string,
        rating: 1 | 2 | 3 | 4,
        result: CourseMnemonicReviewResult,
        skillIds?: string[],
      ) => {
        renderContext.onMnemonicRated?.(mnemonicId, rating, result, skillIds);
        // Obligatory Same-Session Memory Retry on Again (1) or Hard (2) during main lesson flow
        if (!isRetryBeat && rating <= 2 && mnemonicById.has(mnemonicId)) {
          setLapsedMnemonicIds((prev) => (prev.includes(mnemonicId) ? prev : [...prev, mnemonicId]));
        }
        autoReveal();
      },
    };
  }, [activeBeat, hasReveal, hintSignal, isRetryBeat, isRevealed, mnemonicById, renderContext]);

  const canHint = activeBeat ? beatHasHints(activeBeat) : false;
  const showFooterHint = Boolean(activeBeat && canHint && !beatHasInlineHintButton(activeBeat));
  const hasUnsolvedCheck = activeBeat
    ? beatHasUnsolvedCheck(activeBeat, lesson.id, renderContext.state)
    : false;

  // Keyboard shortcuts: Enter, ArrowLeft/ArrowRight, V (lens toggle), H (hint/reveal).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
        return;
      }

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goBack();
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        goForward();
        return;
      }
      if (e.key === "Enter" && tag !== "BUTTON" && tag !== "A") {
        e.preventDefault();
        goForward();
        return;
      }
      if (e.key === "v" || e.key === "V") {
        e.preventDefault();
        onToggleLens();
        return;
      }
      if (e.key === "h" || e.key === "H") {
        if (canHint) {
          e.preventDefault();
          setHintSignal((n) => n + 1);
        } else if (hasReveal && !isRevealed) {
          e.preventDefault();
          revealCurrent();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canHint, goBack, goForward, hasReveal, isRevealed, onToggleLens, revealCurrent]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1 || isSwipeLockedTarget(e.target)) {
      touchStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0) goForward();
    else goBack();
  };

  if (!activeBeat) {
    return (
      <div className="cv3-guided-shell">
        <div className="cv3-guided">
          <p className="cv3-subtitle">This lesson has no content blocks yet.</p>
        </div>
      </div>
    );
  }

  const kindLabel = activeBeat.kind ? BEAT_KIND_LABELS[activeBeat.kind] ?? activeBeat.kind : null;
  const demoteForwardCta = hasUnsolvedCheck && !(hasReveal && !isRevealed);
  const primaryLabel =
    hasReveal && !isRevealed
      ? "Reveal insight"
      : !isLastBeat
        ? demoteForwardCta
          ? "Skip"
          : "Continue"
        : hasNextLesson
          ? "Next lesson"
          : "Finish lesson";

  return (
    <div
      className="cv3-guided-shell"
      data-guided-lesson={lesson.id}
      data-active-beat={activeBeat.id}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="cv3-beat-rail-bar">
        <nav className="cv3-beat-rail" aria-label="Lesson steps">
          {beats.map((b, idx) => {
            const key = `${lesson.id}::${b.id}`;
            const isCompleted = Boolean(renderContext.state.completedBeats?.[key]) || idx < safeIndex;
            const isCurrent = idx === safeIndex;
            const isMasteredBeat =
              isCompleted &&
              (b.kind === "challenge" || b.kind === "drill" || b.kind === "example" || b.kind === "mnemonic");
            const isRetry = b.id.startsWith(retryBeatPrefix);
            return (
              <button
                key={b.id}
                type="button"
                className={`cv3-beat-seg${isCurrent ? " is-active" : isMasteredBeat ? " is-mastered" : isCompleted ? " is-done" : ""}${isRetry && !isCurrent ? " is-retry" : ""}`}
                aria-label={`Step ${idx + 1} of ${beats.length}${b.title ? `: ${b.title}` : ""}`}
                aria-current={isCurrent ? "step" : undefined}
                onClick={() => jumpToBeat(idx)}
              />
            );
          })}
        </nav>
        <span className="cv3-beat-counter">
          Step {safeIndex + 1} of {beats.length}
        </span>
      </div>

      <div ref={stageScrollRef} className="cv3-guided-scroll">
        <article className="cv3-guided">
          <header className="cv3-beat-head">
            <div className="cv3-beat-context">
              <span className="cv3-beat-context-unit">
                Unit {unitNumber} · <InlineMathText text={unitTitle} />
              </span>
              {kindLabel && (
                <span className="cv3-beat-context-kind">{kindLabel}</span>
              )}
            </div>
            {safeIndex === 0 && (
              <h1 className="cv3-beat-lesson-title">
                <InlineMathText text={lesson.title} />
              </h1>
            )}
            {activeBeat.title && activeBeat.title !== lesson.title && (
              <h2 className="cv3-beat-title">
                <InlineMathText text={activeBeat.title} />
              </h2>
            )}
          </header>

          <div className="cv3-beat-blocks">
            {activeBeat.blocks.map((block, idx) => renderV3Block(block, idx, wrappedCtx))}
          </div>

          {hasReveal && isRevealed && activeBeat.reveal && (
            <div className="cv3-beat-reveal" role="region" aria-label="Revealed insight">
              <div className="cv3-beat-reveal-label">
                <CheckCircle2 size={14} aria-hidden="true" />
                <span>Insight</span>
              </div>
              {activeBeat.reveal.map((block, idx) => renderV3Block(block, idx + 100, wrappedCtx))}
            </div>
          )}
        </article>
      </div>

      <footer className="cv3-guided-footer">
        <div className="cv3-guided-footer-inner">
          <div className="cv3-guided-footer-left">
            <button
              type="button"
              className="cv3-footer-btn"
              onClick={goBack}
              aria-keyshortcuts="ArrowLeft"
            >
              <ArrowLeft size={15} aria-hidden="true" />
              <span>{safeIndex > 0 ? "Back" : hasPrevLesson ? "Previous" : "Overview"}</span>
            </button>

            {showFooterHint && (
              <button
                type="button"
                className="cv3-footer-btn is-ghost"
                onClick={() => setHintSignal((n) => n + 1)}
                aria-keyshortcuts="h"
              >
                <Lightbulb size={15} aria-hidden="true" />
                <span className="cv3-footer-secondary-label">Hint</span>
              </button>
            )}

            {showReferenceButton && (
              <button
                type="button"
                className="cv3-footer-btn is-ghost"
                onClick={onToggleLens}
                aria-keyshortcuts="v"
              >
                <BookOpen size={15} aria-hidden="true" />
                <span className="cv3-footer-secondary-label">Reference</span>
              </button>
            )}
          </div>

          <div className="cv3-guided-footer-right">
            <button
              type="button"
              className={`cv3-footer-btn ${demoteForwardCta ? "cv3-nav-btn--secondary" : "is-primary"}`}
              onClick={goForward}
              aria-keyshortcuts="Enter"
            >
              {hasReveal && !isRevealed ? (
                <Eye size={15} aria-hidden="true" />
              ) : isLastBeat && !hasNextLesson ? (
                <CheckCircle2 size={15} aria-hidden="true" />
              ) : null}
              <span>{primaryLabel}</span>
              {!(hasReveal && !isRevealed) && !(isLastBeat && !hasNextLesson) && (
                <ArrowRight size={15} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
