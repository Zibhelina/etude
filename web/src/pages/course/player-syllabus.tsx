// Shared syllabus list, quiz deck shortcuts, desktop rail, and phone bottom sheet for CourseV2Player.
import { BookOpen, Check, X } from "lucide-react";
import type { CourseBundledDeck, CourseDeckStatus, CourseStructuredManifest } from "@/lib/api/types/courses";
import { navigate } from "@/lib/router";
import { compactRailDeckTitle, enc } from "./player-helpers";
import { InlineMathText } from "./widgets/math-label";

export interface SyllabusListProps {
  manifest: CourseStructuredManifest;
  activeLessonId: string | null;
  completedLessons: Record<string, boolean>;
  onOpenLesson(lessonId: string): void;
}

export function SyllabusList({
  manifest,
  activeLessonId,
  completedLessons,
  onOpenLesson,
}: SyllabusListProps) {
  return (
    <>
      {manifest.units.map((unit) => (
        <div key={unit.id}>
          <div className="cv2-rail-unit-label">
            Unit {unit.number} · <InlineMathText text={unit.title} />
          </div>
          <div className="cv2-rail-items">
            {unit.lessons.map((lesson) => {
              const isActive = activeLessonId === lesson.id;
              const isDone = Boolean(completedLessons[lesson.id]);
              return (
                <button
                  key={lesson.id}
                  type="button"
                  className={`cv2-rail-item${isActive ? " is-active" : ""}`}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => onOpenLesson(lesson.id)}
                >
                  <span
                    className={`cv2-rail-dot${isDone ? " is-done" : isActive ? " is-active" : ""}`}
                    aria-hidden="true"
                  >
                    {isDone && <Check size={11} strokeWidth={2.6} />}
                  </span>
                  <span className="cv2-rail-item-title">
                    <InlineMathText text={lesson.title} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}

export interface RailQuizDecksProps {
  decks?: CourseBundledDeck[];
  deckStatusMap: Map<string, CourseDeckStatus>;
  installingDeckId: string | null;
  onInstallDeck(deck: CourseBundledDeck): void;
}

export function RailQuizDecks({
  decks,
  deckStatusMap,
  installingDeckId,
  onInstallDeck,
}: RailQuizDecksProps) {
  if (!decks?.length) return null;
  return (
    <div className="cv2-rail-decks">
      <div className="cv2-rail-unit-label">Quiz Decks</div>
      {decks.map((deck) => {
        const st = deckStatusMap.get(deck.id);
        const installed = Boolean(st?.installed);
        const busyDeck = installingDeckId === deck.id;
        return (
          <div key={deck.id} className="cv2-rail-deck-row">
            <span className="cv2-rail-deck-name" title={deck.title}>
              <InlineMathText text={compactRailDeckTitle(deck.title)} />
            </span>
            {installed ? (
              <button
                type="button"
                className="cv2-rail-deck-action"
                onClick={() => navigate(`/study?deck=${enc(deck.deckName)}`)}
              >
                Study
              </button>
            ) : (
              <button
                type="button"
                className="cv2-rail-deck-action"
                disabled={busyDeck}
                onClick={() => onInstallDeck(deck)}
              >
                {busyDeck ? "…" : "Add"}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

export interface DesktopSyllabusRailProps {
  manifest: CourseStructuredManifest;
  activeLessonId: string | null;
  completedLessons: Record<string, boolean>;
  deckStatusMap: Map<string, CourseDeckStatus>;
  installingDeckId: string | null;
  onOpenOverview(): void;
  onOpenLesson(lessonId: string): void;
  onInstallDeck(deck: CourseBundledDeck): void;
  onClose(): void;
}

export function DesktopSyllabusRail({
  manifest,
  activeLessonId,
  completedLessons,
  deckStatusMap,
  installingDeckId,
  onOpenOverview,
  onOpenLesson,
  onInstallDeck,
  onClose,
}: DesktopSyllabusRailProps) {
  return (
    <>
      <div className="cv2-rail-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="cv2-rail" aria-label="Course syllabus">
        <div className="cv2-rail-head">
          <button type="button" className="cv2-rail-overview-btn" onClick={onOpenOverview}>
            <BookOpen size={14} aria-hidden="true" />
            <span>Course Overview</span>
          </button>
        </div>
        <div className="cv2-rail-body">
          <SyllabusList
            manifest={manifest}
            activeLessonId={activeLessonId}
            completedLessons={completedLessons}
            onOpenLesson={onOpenLesson}
          />
        </div>
        <RailQuizDecks
          decks={manifest.decks}
          deckStatusMap={deckStatusMap}
          installingDeckId={installingDeckId}
          onInstallDeck={onInstallDeck}
        />
      </aside>
    </>
  );
}

export interface MobileSyllabusSheetProps {
  manifest: CourseStructuredManifest;
  activeLessonId: string | null;
  completedLessons: Record<string, boolean>;
  deckStatusMap: Map<string, CourseDeckStatus>;
  installingDeckId: string | null;
  onOpenOverview(): void;
  onOpenLesson(lessonId: string): void;
  onInstallDeck(deck: CourseBundledDeck): void;
  onClose(): void;
}

export function MobileSyllabusSheet({
  manifest,
  activeLessonId,
  completedLessons,
  deckStatusMap,
  installingDeckId,
  onOpenOverview,
  onOpenLesson,
  onInstallDeck,
  onClose,
}: MobileSyllabusSheetProps) {
  return (
    <div
      className="cv2-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Course syllabus"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cv2-sheet">
        <div className="cv2-sheet-handle" aria-hidden="true" />
        <div className="cv2-sheet-head">
          <h2>Syllabus</h2>
          <button
            type="button"
            className="cv2-nav-btn is-icon"
            aria-label="Close syllabus"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
        <div className="cv2-sheet-body">
          <button type="button" className="cv2-rail-overview-btn" onClick={onOpenOverview}>
            <BookOpen size={15} aria-hidden="true" />
            <span>Course Overview</span>
          </button>
          <SyllabusList
            manifest={manifest}
            activeLessonId={activeLessonId}
            completedLessons={completedLessons}
            onOpenLesson={onOpenLesson}
          />
          <RailQuizDecks
            decks={manifest.decks}
            deckStatusMap={deckStatusMap}
            installingDeckId={installingDeckId}
            onInstallDeck={onInstallDeck}
          />
        </div>
      </div>
    </div>
  );
}
