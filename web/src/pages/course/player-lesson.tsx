// Focused Lesson Reader view (desktop syllabus rail, lesson blocks, completion bar, navigation) for CourseV2Player.
import type { RefObject } from "react";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Circle, Clock } from "lucide-react";
import type {
  CourseBlock,
  CourseBundledDeck,
  CourseCalloutBlock,
  CourseDeckBlock,
  CourseDeckStatus,
  CourseFigureBlock,
  CourseGameBlock,
  CourseMarkdownBlock,
  CoursePracticeBlock,
  CourseV2Manifest,
  CourseVideoBlock,
  CourseWidgetBlock,
} from "@/lib/api/types/courses";
import { Markdown } from "@/components/markdown";
import { CourseWidgetBlockView } from "./widgets";
import { InlineMathText } from "./widgets/math-label";
import { CourseVideoBlockView } from "./blocks/video-player";
import { CourseExerciseBlockView } from "./blocks/exercise-block";
import { CourseDeckBlockView } from "./blocks/deck-block";
import { CourseGameBlockView } from "./blocks/games";
import {
  CalloutIcon,
  CourseFigureBlockView,
  LessonKindIcon,
  inferLessonKind,
  type CourseV2ProgressState,
  type FlatLesson,
} from "./player-helpers";
import { DesktopSyllabusRail } from "./player-syllabus";

export interface CourseLessonViewProps {
  courseId: string;
  manifest: CourseV2Manifest;
  phone: boolean;
  railOpen: boolean;
  readerScrollRef: RefObject<HTMLDivElement | null>;
  activeEntry: FlatLesson;
  prevEntry: FlatLesson | null;
  nextEntry: FlatLesson | null;
  state: CourseV2ProgressState;
  doneCount: number;
  totalCount: number;
  progressPct: number;
  bundledDeckMap: Map<string, CourseBundledDeck>;
  deckStatusMap: Map<string, CourseDeckStatus>;
  installingDeckId: string | null;
  fmtNumber(n: number): string;
  onCloseRail(): void;
  onOpenOverview(): void;
  onOpenLesson(lessonId: string): void;
  onInstallDeck(deck: CourseBundledDeck): void;
  onToggleLessonComplete(lessonId: string): void;
  onAdvanceFromLesson(lessonId: string, nextLessonId: string | null): void;
  onExerciseResult(blockId: string, passed: boolean): void;
  onGameComplete(gameId: string, score: number): void;
  onDeckInstalled(): void;
}

function decorateLessonMarkdown(root: HTMLElement) {
  root.querySelectorAll("table").forEach((table) => {
    const headers = [...table.querySelectorAll("thead th")].map((th) => (th.textContent ?? "").trim());
    if (headers.length >= 3) {
      table.classList.add("cv2-table-cards");
      table.querySelectorAll("tbody tr").forEach((tr) => {
        [...tr.children].forEach((cell, idx) => {
          if (cell instanceof HTMLElement && headers[idx]) {
            cell.dataset.label = headers[idx];
          }
        });
      });
    }
    if (!table.parentElement?.classList.contains("cv2-table-wrap")) {
      const wrap = document.createElement("div");
      wrap.className = "cv2-table-wrap";
      table.parentNode?.insertBefore(wrap, table);
      wrap.appendChild(table);
    }
  });
}

export function CourseLessonView({
  courseId,
  manifest,
  phone,
  railOpen,
  readerScrollRef,
  activeEntry,
  prevEntry,
  nextEntry,
  state,
  doneCount,
  totalCount,
  progressPct,
  bundledDeckMap,
  deckStatusMap,
  installingDeckId,
  fmtNumber,
  onCloseRail,
  onOpenOverview,
  onOpenLesson,
  onInstallDeck,
  onToggleLessonComplete,
  onAdvanceFromLesson,
  onExerciseResult,
  onGameComplete,
  onDeckInstalled,
}: CourseLessonViewProps) {
  const renderBlock = (block: CourseBlock, index: number) => {
    const key = block.id ? `${block.type}-${block.id}` : `${block.type}-${index}`;
    const blockId = block.id ?? `${activeEntry.lesson.id}-b-${index}`;

    switch (block.type) {
      case "markdown":
      case "explainer": {
        const md = block as CourseMarkdownBlock;
        const text =
          (typeof md.content === "string" && md.content) ||
          (typeof md.body === "string" && md.body) ||
          "";
        if (!text && !md.title) return null;
        return (
          <div key={key} className="cv2-block-md">
            {md.title && (
              <h3 className="cv2-block-title">
                <InlineMathText text={md.title} />
              </h3>
            )}
            {text && <Markdown decorate={decorateLessonMarkdown}>{text}</Markdown>}
          </div>
        );
      }

      case "callout": {
        const co = block as CourseCalloutBlock;
        const text =
          (typeof co.content === "string" && co.content) ||
          (typeof co.body === "string" && co.body) ||
          "";
        return (
          <aside key={key} className="cv2-callout" data-callout-variant={co.variant ?? "note"}>
            <div className="cv2-callout-head">
              <CalloutIcon variant={co.variant} />
              <span>
                <InlineMathText
                  text={co.title || (co.variant ? co.variant[0].toUpperCase() + co.variant.slice(1) : "Note")}
                />
              </span>
            </div>
            {text && (
              <div className="cv2-callout-body">
                <Markdown>{text}</Markdown>
              </div>
            )}
          </aside>
        );
      }

      case "video":
        return <CourseVideoBlockView key={key} courseId={courseId} block={block as CourseVideoBlock} />;

      case "widget":
        return <CourseWidgetBlockView key={key} block={block as CourseWidgetBlock} />;

      case "exercise":
      case "practice":
      case "quiz": {
        const ex = block as CoursePracticeBlock;
        const exId = ex.id ?? blockId;
        return (
          <CourseExerciseBlockView
            key={key}
            block={ex}
            savedResult={state.exercises[exId]}
            onResult={(id, passed) => onExerciseResult(id || exId, passed)}
          />
        );
      }

      case "game":
      case "minigame": {
        const gm = block as CourseGameBlock;
        const gmId = gm.id ?? gm.game ?? blockId;
        return (
          <CourseGameBlockView
            key={key}
            block={gm}
            savedBest={state.games[gmId]}
            onComplete={(id, score) => onGameComplete(id || gmId, score)}
          />
        );
      }

      case "deck": {
        const dk = block as CourseDeckBlock;
        return (
          <CourseDeckBlockView
            key={key}
            courseId={courseId}
            block={dk}
            deck={bundledDeckMap.get(dk.deckId)}
            status={deckStatusMap.get(dk.deckId)}
            onDeckInstalled={onDeckInstalled}
          />
        );
      }

      case "image":
      case "figure":
        return <CourseFigureBlockView key={key} courseId={courseId} block={block as CourseFigureBlock} />;

      default:
        return null;
    }
  };

  const lessonKind = inferLessonKind(activeEntry.lesson);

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
            {activeEntry.lesson.blocks.map((block, index) => renderBlock(block, index))}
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
                    <span>Mark Lesson Complete</span>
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
                    <span className="cv2-step-title">Back to Overview</span>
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
                    <span className="cv2-step-title">Back to Course Overview</span>
                  </span>
                  <CheckCircle2 size={16} aria-hidden="true" />
                </button>
              )}
            </nav>
          </footer>
        </article>
      </div>
    </div>
  );
}
