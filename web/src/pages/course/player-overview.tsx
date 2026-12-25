// Course Overview & Syllabus Roadmap view for CourseV2Player.
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Layers,
  Loader2,
  Play,
  Plus,
} from "lucide-react";
import type { CourseBundledDeck, CourseDeckStatus, CourseV2Manifest } from "@/lib/api/types/courses";
import { navigate } from "@/lib/router";
import { Markdown } from "@/components/markdown";
import { InlineMathText } from "./widgets/math-label";
import {
  CourseHeroCover,
  LessonKindIcon,
  enc,
  inferLessonKind,
  type CourseV2ProgressState,
  type FlatLesson,
} from "./player-helpers";

export interface CourseOverviewViewProps {
  courseId: string;
  manifest: CourseV2Manifest;
  state: CourseV2ProgressState;
  doneCount: number;
  totalCount: number;
  progressPct: number;
  allDone: boolean;
  remainingMins: number;
  totalEstimatedMins: number;
  nextLessonEntry: FlatLesson | null;
  deckStatusMap: Map<string, CourseDeckStatus>;
  installingDeckId: string | null;
  fmtNumber(n: number): string;
  onOpenLesson(lessonId: string): void;
  onInstallDeck(deck: CourseBundledDeck): void;
}

export function CourseOverviewView({
  courseId,
  manifest,
  state,
  doneCount,
  totalCount,
  progressPct,
  allDone,
  remainingMins,
  totalEstimatedMins,
  nextLessonEntry,
  deckStatusMap,
  installingDeckId,
  fmtNumber,
  onOpenLesson,
  onInstallDeck,
}: CourseOverviewViewProps) {
  return (
    <div className="cv2-overview-scroll">
      <div className="cv2-overview-inner">
        <section className="cv2-hero" aria-label="Course overview">
          <div className="cv2-hero-copy">
            {(manifest.subject || manifest.level) && (
              <div className="cv2-hero-kicker">
                {manifest.subject && <span>{manifest.subject}</span>}
                {manifest.subject && manifest.level && <span aria-hidden="true">·</span>}
                {manifest.level && <span>{manifest.level}</span>}
              </div>
            )}
            <h1 className="cv2-hero-title">{manifest.name}</h1>
            {manifest.subtitle && <p className="cv2-hero-sub">{manifest.subtitle}</p>}
            {manifest.description && <p className="cv2-hero-desc">{manifest.description}</p>}

            <div className="cv2-hero-progress">
              <div className="cv2-hero-bar-row">
                <div
                  className="cv2-hero-bar"
                  role="progressbar"
                  aria-label={manifest.name}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progressPct}
                >
                  <i className={allDone ? "is-done" : undefined} style={{ width: `${progressPct}%` }} />
                </div>
                <span className="cv2-hero-pct">{fmtNumber(progressPct)}% complete</span>
              </div>
              <div className="cv2-hero-stats">
                <span className="cv2-hero-stat">
                  {allDone ? <CheckCircle2 size={14} /> : <BookOpen size={14} />}
                  <span>
                    {doneCount > 0
                      ? `${fmtNumber(doneCount)} of ${fmtNumber(totalCount)} lessons complete`
                      : `${fmtNumber(totalCount)} lessons`}
                  </span>
                </span>
                {(remainingMins > 0 || totalEstimatedMins > 0) && (
                  <span className="cv2-hero-stat">
                    <Clock size={14} />
                    <span>
                      {doneCount > 0 && remainingMins > 0
                        ? `~${fmtNumber(remainingMins)} min left`
                        : `~${fmtNumber(totalEstimatedMins)} min`}
                    </span>
                  </span>
                )}
                {manifest.decks && manifest.decks.length > 0 && (
                  <span className="cv2-hero-stat">
                    <Layers size={14} />
                    <span>
                      {fmtNumber(manifest.decks.length)}{" "}
                      {manifest.decks.length === 1 ? "quiz deck" : "quiz decks"}
                    </span>
                  </span>
                )}
              </div>
            </div>

            {nextLessonEntry && (
              <div className="cv2-hero-actions">
                <button
                  type="button"
                  className="cv2-hero-cta"
                  onClick={() => onOpenLesson(nextLessonEntry.lesson.id)}
                >
                  <Play size={15} className="fill-current" aria-hidden="true" />
                  <span>
                    {doneCount === 0 && !state.currentLessonId
                      ? "Start course"
                      : allDone
                        ? "Review from Start"
                        : (
                          <>
                            Continue: <InlineMathText text={nextLessonEntry.lesson.title} />
                          </>
                        )}
                  </span>
                </button>
              </div>
            )}
          </div>

          <CourseHeroCover courseId={courseId} manifest={manifest} />
        </section>

        {manifest.decks && manifest.decks.length > 0 && (
          <section aria-label="Bundled quiz decks">
            <div className="cv2-sec-head">
              <h2 className="cv2-sec-title">Quiz Decks</h2>
              <span className="cv2-sec-meta">
                Spaced-repetition flashcards paired with each unit
              </span>
            </div>
            <div className="cv2-decks-grid">
              {manifest.decks.map((deck) => {
                const st = deckStatusMap.get(deck.id);
                const installed = Boolean(st?.installed);
                const itemCount = st?.itemCount ?? deck.pack.items.length;
                const dueCount = st?.dueCount ?? 0;
                const busyDeck = installingDeckId === deck.id;
                return (
                  <article key={deck.id} className="cv2-deck-card" data-course-deck={deck.id}>
                    <div className="cv2-deck-card-head">
                      <h3 className="cv2-deck-card-title">
                        <InlineMathText text={deck.title} />
                      </h3>
                      <span className={`cv2-deck-pill${installed ? " is-installed" : ""}`}>
                        {installed ? (
                          <>
                            <Check size={11} aria-hidden="true" />
                            <span>
                              {dueCount > 0 ? `In Decks · ${fmtNumber(dueCount)} due` : "In Decks"}
                            </span>
                          </>
                        ) : (
                          <span>Not added</span>
                        )}
                      </span>
                    </div>
                    {deck.description && (
                      <p className="cv2-deck-card-desc">
                        <InlineMathText text={deck.description} />
                      </p>
                    )}
                    <div className="cv2-deck-card-foot">
                      <span className="cv2-deck-count">
                        {fmtNumber(itemCount)} {itemCount === 1 ? "card" : "cards"}
                      </span>
                      {installed ? (
                        <button
                          type="button"
                          className="cv2-deck-btn is-primary"
                          onClick={() => navigate(`/study?deck=${enc(deck.deckName)}`)}
                        >
                          <Play size={12} className="fill-current" aria-hidden="true" />
                          <span>Study Deck</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="cv2-deck-btn is-primary"
                          disabled={busyDeck}
                          onClick={() => onInstallDeck(deck)}
                        >
                          {busyDeck ? (
                            <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                          ) : (
                            <Plus size={13} aria-hidden="true" />
                          )}
                          <span>{busyDeck ? "Adding…" : "Add to Decks"}</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        <section aria-label="Course curriculum">
          <div className="cv2-sec-head">
            <h2 className="cv2-sec-title">Curriculum</h2>
            <span className="cv2-sec-meta">
              {fmtNumber(manifest.units.length)} {manifest.units.length === 1 ? "unit" : "units"} ·{" "}
              {fmtNumber(totalCount)} {totalCount === 1 ? "lesson" : "lessons"}
            </span>
          </div>

          <div className="cv2-units">
            {manifest.units.map((unit) => {
              const unitDone = unit.lessons.reduce(
                (acc, l) => acc + (state.completedLessons[l.id] ? 1 : 0),
                0,
              );
              const unitComplete = unit.lessons.length > 0 && unitDone >= unit.lessons.length;
              return (
                <article key={unit.id} className="cv2-unit" data-course-unit={unit.id}>
                  <header className="cv2-unit-head">
                    <div className="min-w-0">
                      <div className="cv2-unit-kicker">Unit {unit.number}</div>
                      <h3 className="cv2-unit-title">
                        <InlineMathText text={unit.title} />
                      </h3>
                      {unit.summary && (
                        <div className="cv2-unit-summary">
                          <Markdown>{unit.summary}</Markdown>
                        </div>
                      )}
                    </div>
                    <span className={`cv2-unit-pill${unitComplete ? " is-done" : ""}`}>
                      {unitComplete && <Check size={12} strokeWidth={2.4} aria-hidden="true" />}
                      <span>
                        {fmtNumber(unitDone)} / {fmtNumber(unit.lessons.length)}
                      </span>
                    </span>
                  </header>

                  <div className="cv2-lesson-list">
                    {unit.lessons.map((lesson, idx) => {
                      const isDone = Boolean(state.completedLessons[lesson.id]);
                      const isNext = nextLessonEntry?.lesson.id === lesson.id && !isDone;
                      const kindInfo = inferLessonKind(lesson);
                      return (
                        <button
                          key={lesson.id}
                          type="button"
                          className="cv2-lesson-row"
                          data-course-lesson={lesson.id}
                          onClick={() => onOpenLesson(lesson.id)}
                        >
                          <span
                            className={`cv2-lesson-check${isDone ? " is-done" : isNext ? " is-next" : ""}`}
                            aria-hidden="true"
                          >
                            {isDone ? <Check size={13} strokeWidth={2.5} /> : idx + 1}
                          </span>
                          <span className="cv2-lesson-info">
                            <span className="cv2-lesson-title">
                              <InlineMathText text={lesson.title} />
                            </span>
                            {(lesson.subtitle || lesson.summary) && (
                              <span className="cv2-lesson-sub">
                                <InlineMathText text={lesson.subtitle || lesson.summary || ""} />
                              </span>
                            )}
                          </span>
                          <span className="cv2-lesson-meta">
                            <span className="cv2-kind-badge">
                              <LessonKindIcon kind={kindInfo.kind} />
                              <span>{kindInfo.label}</span>
                            </span>
                            {typeof lesson.minutes === "number" && lesson.minutes > 0 && (
                              <span>{fmtNumber(lesson.minutes)} min</span>
                            )}
                            <ChevronRight size={15} aria-hidden="true" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
