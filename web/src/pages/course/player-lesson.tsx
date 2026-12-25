// Dual-Lens Lesson View: mounts Guided Flow (`CourseGuidedPlayer`) or Reference / Textbook View
// (`flattenLessonBlocks` + `renderV3Block`) alongside the collapsible desktop syllabus rail.
import { useEffect, useMemo, useState, type RefObject } from "react";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Circle, Clock, Eye } from "lucide-react";
import type {
  CourseBundledDeck,
  CourseDeckStatus,
  CourseFsrsStatus,
  CourseMnemonicReviewResult,
  CourseStructuredManifest,
  CourseV3ProgressState,
  DrillProgressRecord,
  WidgetGoalTelemetry,
} from "@/lib/api/types/courses";
import { Markdown } from "@/components/markdown";
import { InlineMathText } from "./widgets/math-label";
import { renderV3Block, type V3BlockRenderContext } from "./blocks/render-v3-block";
import { flattenLessonBlocks } from "./v3/auto-chunk";
import { CourseGuidedPlayer } from "./v3/guided-player";
import {
  LessonKindIcon,
  inferLessonKind,
  type FlatLesson,
} from "./player-helpers";
import { DesktopSyllabusRail } from "./player-syllabus";

export interface CourseLessonViewProps {
  courseId: string;
  manifest: CourseStructuredManifest;
  lens: "guided" | "reference";
  phone: boolean;
  railOpen: boolean;
  readerScrollRef: RefObject<HTMLDivElement | null>;
  activeEntry: FlatLesson;
  prevEntry: FlatLesson | null;
  nextEntry: FlatLesson | null;
  state: CourseV3ProgressState;
  fsrsStatus: CourseFsrsStatus | null;
  doneCount: number;
  totalCount: number;
  progressPct: number;
  bundledDeckMap: Map<string, CourseBundledDeck>;
  deckStatusMap: Map<string, CourseDeckStatus>;
  installingDeckId: string | null;
  fmtNumber(n: number): string;
  onCloseRail(): void;
  onToggleLens(): void;
  onOpenOverview(): void;
  onOpenLesson(lessonId: string): void;
  onInstallDeck(deck: CourseBundledDeck): void;
  onToggleLessonComplete(lessonId: string): void;
  onAdvanceFromLesson(lessonId: string, nextLessonId: string | null): void;
  onBeatChange(lessonId: string, beatIndex: number): void;
  onBeatComplete(beatKey: string): void;
  onExerciseResult(blockId: string, passed: boolean): void;
  onGameComplete(gameId: string, score: number): void;
  onDeckInstalled(): void;
  onChallengeResult(
    blockId: string,
    passed: boolean,
    telemetry: WidgetGoalTelemetry,
    skillIds?: string[],
  ): void;
  onDrillProgress(blockId: string, record: DrillProgressRecord): void;
  onDrillMastered(blockId: string, skillIds?: string[]): void;
  onDrillMisconception(blockId: string, misconceptionId: string, skillIds?: string[]): void;
  onWorkedExampleProgress(
    blockId: string,
    next: { completedSteps: string[]; mastered: boolean },
    skillIds?: string[],
  ): void;
  onProofResult(blockId: string, solved: boolean, attempts: number, skillIds?: string[]): void;
  onMnemonicRated(
    mnemonicId: string,
    rating: 1 | 2 | 3 | 4,
    result: CourseMnemonicReviewResult,
    skillIds?: string[],
  ): void;
}

export function CourseLessonView({
  courseId,
  manifest,
  lens,
  phone,
  railOpen,
  readerScrollRef,
  activeEntry,
  prevEntry,
  nextEntry,
  state,
  fsrsStatus,
  doneCount,
  totalCount,
  progressPct,
  bundledDeckMap,
  deckStatusMap,
  installingDeckId,
  fmtNumber,
  onCloseRail,
  onToggleLens,
  onOpenOverview,
  onOpenLesson,
  onInstallDeck,
  onToggleLessonComplete,
  onAdvanceFromLesson,
  onBeatChange,
  onBeatComplete,
  onExerciseResult,
  onGameComplete,
  onDeckInstalled,
  onChallengeResult,
  onDrillProgress,
  onDrillMastered,
  onDrillMisconception,
  onWorkedExampleProgress,
  onProofResult,
  onMnemonicRated,
}: CourseLessonViewProps) {
  const [expandAllDerivations, setExpandAllDerivations] = useState(false);

  useEffect(() => {
    setExpandAllDerivations(false);
  }, [activeEntry.lesson.id]);

  // Allow pressing `V` in Reference View to switch cleanly back to Guided Flow.
  useEffect(() => {
    if (lens !== "reference") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
      if (e.key === "v" || e.key === "V") {
        e.preventDefault();
        onToggleLens();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lens, onToggleLens]);

  const flatBlocks = useMemo(() => flattenLessonBlocks(activeEntry.lesson), [activeEntry.lesson]);
  const hasWorkedExamples = useMemo(
    () => flatBlocks.some((b) => b.type === "worked-example"),
    [flatBlocks],
  );
  const lessonKind = inferLessonKind(activeEntry.lesson);

  const sharedRenderCtx = useMemo<
    Omit<V3BlockRenderContext, "framelessWidgets" | "isActiveBeat" | "isRetryBeat" | "hintSignal">
  >(
    () => ({
      courseId,
      lessonId: activeEntry.lesson.id,
      state,
      fsrsStatus,
      bundledDeckMap,
      deckStatusMap,
      expandAllDerivations,
      onExerciseResult,
      onGameComplete,
      onDeckInstalled,
      onChallengeResult,
      onDrillProgress,
      onDrillMastered,
      onDrillMisconception,
      onWorkedExampleProgress,
      onProofResult,
      onMnemonicRated,
    }),
    [
      activeEntry.lesson.id,
      bundledDeckMap,
      courseId,
      deckStatusMap,
      expandAllDerivations,
      fsrsStatus,
      onChallengeResult,
      onDeckInstalled,
      onDrillMastered,
      onDrillMisconception,
      onDrillProgress,
      onExerciseResult,
      onGameComplete,
      onMnemonicRated,
      onProofResult,
      onWorkedExampleProgress,
      state,
    ],
  );

  return (
    <div className="cv2-lesson-shell">
      {!phone && railOpen && (
        <DesktopSyllabusRail
          manifest={manifest}
          activeLessonId={activeEntry.lesson.id}
          completedLessons={state.completedLessons}
          deckStatusMap={deckStatusMap}
          installingDeckId={installingDeckId}
          onOpenOverview={onOpenOverview}
          onOpenLesson={onOpenLesson}
          onInstallDeck={onInstallDeck}
          onClose={onCloseRail}
        />
      )}

      {lens === "guided" ? (
        <CourseGuidedPlayer
          lesson={activeEntry.lesson}
          unitNumber={activeEntry.unit.number}
          unitTitle={activeEntry.unit.title}
          initialBeatIndex={state.currentBeatByLesson?.[activeEntry.lesson.id] ?? 0}
          hasPrevLesson={Boolean(prevEntry)}
          hasNextLesson={Boolean(nextEntry)}
          showReferenceButton={false}
          renderContext={sharedRenderCtx}
          onBeatChange={onBeatChange}
          onBeatComplete={onBeatComplete}
          onToggleLens={onToggleLens}
          onPrevLesson={() => {
            if (prevEntry) onOpenLesson(prevEntry.lesson.id);
          }}
          onNextLesson={() => onAdvanceFromLesson(activeEntry.lesson.id, nextEntry?.lesson.id ?? null)}
          onOpenOverview={onOpenOverview}
        />
      ) : (
        <div ref={readerScrollRef} className="cv2-reader-scroll">
          <article className="cv2-reader" data-active-lesson={activeEntry.lesson.id}>
            <header className="cv2-lesson-head">
              <div className="cv2-lesson-kicker">
                Unit {activeEntry.unit.number} · <InlineMathText text={activeEntry.unit.title} />
              </div>
              <h1 className="cv2-lesson-h1">
                <InlineMathText text={activeEntry.lesson.title} />
              </h1>
              {(activeEntry.lesson.subtitle || activeEntry.lesson.summary) && (
                <p className="cv2-lesson-lead">
                  <InlineMathText text={activeEntry.lesson.subtitle || activeEntry.lesson.summary || ""} />
                </p>
              )}
              <div className="cv2-lesson-badges">
                <span className="cv2-kind-badge">
                  <LessonKindIcon kind={lessonKind.kind} />
                  <span>{lessonKind.label}</span>
                </span>
                {typeof activeEntry.lesson.minutes === "number" && activeEntry.lesson.minutes > 0 && (
                  <span className="cv2-kind-badge">
                    <Clock size={12} aria-hidden="true" />
                    <span>{fmtNumber(activeEntry.lesson.minutes)} min</span>
                  </span>
                )}
                {state.completedLessons[activeEntry.lesson.id] && (
                  <span className="cv2-done-badge">
                    <Check size={12} strokeWidth={2.5} aria-hidden="true" />
                    <span>Completed</span>
                  </span>
                )}
                {hasWorkedExamples && (
                  <button
                    type="button"
                    className="cv2-ref-expand-btn"
                    aria-pressed={expandAllDerivations}
                    onClick={() => setExpandAllDerivations((v) => !v)}
                  >
                    <Eye size={12} aria-hidden="true" />
                    <span>{expandAllDerivations ? "Hide faded steps" : "Expand all derivations"}</span>
                  </button>
                )}
              </div>
            </header>

            {activeEntry.lesson.objectives && activeEntry.lesson.objectives.length > 0 && (
              <section className="cv2-objectives" aria-label="Learning objectives">
                <h2 className="cv2-objectives-title">In this lesson</h2>
                <ul className="cv2-objectives-list">
                  {activeEntry.lesson.objectives.map((obj, idx) => (
                    <li key={idx}>
                      <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                      <Markdown>{obj}</Markdown>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <div className="cv2-blocks">
              {flatBlocks.map((block, index) =>
                renderV3Block(block, index, {
                  ...sharedRenderCtx,
                  framelessWidgets: false,
                  isActiveBeat: false,
                  isRetryBeat: false,
                }),
              )}
            </div>

            <footer className="cv2-footer">
              <div className="cv2-complete-row">
                <div className="cv2-complete-copy">
                  <strong>
                    {state.completedLessons[activeEntry.lesson.id]
                      ? "Lesson completed"
                      : "Finished this lesson?"}
                  </strong>
                  <span>
                    {fmtNumber(doneCount)} of {fmtNumber(totalCount)} lessons complete ({fmtNumber(progressPct)}%)
                  </span>
                </div>
                <button
                  type="button"
                  className={`cv2-complete-btn${state.completedLessons[activeEntry.lesson.id] ? " is-done" : ""}`}
                  onClick={() => onToggleLessonComplete(activeEntry.lesson.id)}
                >
                  {state.completedLessons[activeEntry.lesson.id] ? (
                    <>
                      <CheckCircle2 size={16} aria-hidden="true" />
                      <span>Completed</span>
                    </>
                  ) : (
                    <>
                      <Circle size={16} aria-hidden="true" />
                      <span>Mark lesson complete</span>
                    </>
                  )}
                </button>
              </div>

              <nav className="cv2-nav-footer" aria-label="Lesson navigation">
                {prevEntry ? (
                  <button
                    type="button"
                    className="cv2-step-btn"
                    onClick={() => onOpenLesson(prevEntry.lesson.id)}
                  >
                    <ArrowLeft size={16} aria-hidden="true" />
                    <span className="cv2-step-text">
                      <span className="cv2-step-kicker">Previous lesson</span>
                      <span className="cv2-step-title">
                        <InlineMathText text={prevEntry.lesson.title} />
                      </span>
                    </span>
                  </button>
                ) : (
                  <button type="button" className="cv2-step-btn" onClick={onOpenOverview}>
                    <ArrowLeft size={16} aria-hidden="true" />
                    <span className="cv2-step-text">
                      <span className="cv2-step-kicker">Course</span>
                      <span className="cv2-step-title">Back to overview</span>
                    </span>
                  </button>
                )}

                {nextEntry ? (
                  <button
                    type="button"
                    className="cv2-step-btn is-next"
                    onClick={() => onAdvanceFromLesson(activeEntry.lesson.id, nextEntry.lesson.id)}
                  >
                    <span className="cv2-step-text">
                      <span className="cv2-step-kicker">Next lesson</span>
                      <span className="cv2-step-title">
                        <InlineMathText text={nextEntry.lesson.title} />
                      </span>
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="cv2-step-btn is-next"
                    onClick={() => onAdvanceFromLesson(activeEntry.lesson.id, null)}
                  >
                    <span className="cv2-step-text">
                      <span className="cv2-step-kicker">Finish</span>
                      <span className="cv2-step-title">Back to course overview</span>
                    </span>
                    <CheckCircle2 size={16} aria-hidden="true" />
                  </button>
                )}
              </nav>
            </footer>
          </article>
        </div>
      )}
    </div>
  );
}
