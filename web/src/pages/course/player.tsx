// Native Course v2 Overview & Focused Lesson Player (`/course?id=<id>&lesson=<lessonId>`).
// Renders interactive lessons with Markdown/KaTeX, matte callouts, Manim video explainers,
// interactive math/chemistry widgets, exercises, mini-games, and 1-click spaced-repetition quiz decks.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronLeft,
  Download,
  List,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { CourseBundledDeck, CourseDeckStatus } from "@/lib/api/types/courses";
import { announceDataChange } from "@/lib/agent-events";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { guardLocalSave } from "@/lib/local-save";
import { usePhone } from "@/lib/phone";
import { setPhoneNavDir } from "@/lib/phone-nav";
import { navigate } from "@/lib/router";
import { ActionSheet, PhoneGlassButton } from "@/components/phone-shell";
import { CommandItem, CompactMenu } from "@/components/ui/workspace";
import { DropdownMenu, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  buildCourseProgressPayload,
  enc,
  parseCourseState,
  type CourseV2PlayerProps,
  type CourseV2ProgressState,
  type FlatLesson,
} from "./player-helpers";
import { InlineMathText } from "./widgets/math-label";
import { CourseOverviewView } from "./player-overview";
import { CourseLessonView } from "./player-lesson";
import { MobileSyllabusSheet } from "./player-syllabus";
import "./player.css";

export type { CourseV2PlayerProps } from "./player-helpers";

export function CourseV2Player({
  course,
  manifest,
  initialLessonId,
  onCourseUpdated,
  onResetProgress,
  onExportCourse,
  onRequestRemove,
  busy = false,
}: CourseV2PlayerProps) {
  const { t, fmtNumber } = useI18n();
  const phone = usePhone();

  const flatLessons = useMemo<FlatLesson[]>(() => {
    const out: FlatLesson[] = [];
    manifest.units.forEach((unit, unitIndex) => {
      unit.lessons.forEach((lesson, lessonIndexInUnit) => {
        out.push({ unit, lesson, index: out.length, unitIndex, lessonIndexInUnit });
      });
    });
    return out;
  }, [manifest]);

  const lessonMap = useMemo(() => {
    const map = new Map<string, FlatLesson>();
    for (const entry of flatLessons) map.set(entry.lesson.id, entry);
    return map;
  }, [flatLessons]);

  const bundledDeckMap = useMemo(() => {
    const map = new Map<string, CourseBundledDeck>();
    for (const d of manifest.decks ?? []) map.set(d.id, d);
    return map;
  }, [manifest.decks]);

  const [state, setState] = useState<CourseV2ProgressState>(() => parseCourseState(course.progress.state));
  const [activeLessonId, setActiveLessonId] = useState<string | null>(() =>
    initialLessonId && lessonMap.has(initialLessonId) ? initialLessonId : null,
  );
  const [railOpen, setRailOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true,
  );
  const [mobileSyllabusOpen, setMobileSyllabusOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [decksStatus, setDecksStatus] = useState<CourseDeckStatus[]>(course.decksStatus ?? []);
  const [installingDeckId, setInstallingDeckId] = useState<string | null>(null);

  const readerScrollRef = useRef<HTMLDivElement>(null);
  const courseRef = useRef(course);
  courseRef.current = course;
  const stateRef = useRef(state);
  stateRef.current = state;
  const pendingStateRef = useRef<CourseV2ProgressState | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const savingRef = useRef<Promise<boolean> | null>(null);

  // Sync if URL lesson query param changes externally.
  useEffect(() => {
    if (initialLessonId && lessonMap.has(initialLessonId)) {
      setActiveLessonId(initialLessonId);
    } else if (initialLessonId === null) {
      // Keep current lesson if navigating internally; only reset if course changed.
    }
  }, [initialLessonId, lessonMap]);

  // Reset local progress state if progress was reset on the server.
  useEffect(() => {
    if (course.progress.updatedAt === null && course.progress.doneCount === 0) {
      setState(parseCourseState(course.progress.state));
    }
  }, [course.id, course.progress.updatedAt, course.progress.doneCount]);

  // Load or refresh bundled quiz deck statuses.
  const reloadDecks = useCallback(async () => {
    if (!manifest.decks?.length) {
      setDecksStatus([]);
      return;
    }
    try {
      const res = await api.courseDecks(course.id);
      setDecksStatus(res.decks ?? []);
    } catch {
      // Non-fatal: deck blocks still show bundled deck preview cleanly.
    }
  }, [course.id, manifest.decks?.length]);

  useEffect(() => {
    if (course.decksStatus?.length) {
      setDecksStatus(course.decksStatus);
    } else if (manifest.decks?.length) {
      void reloadDecks();
    }
  }, [course.id, course.decksStatus, manifest.decks?.length, reloadDecks]);

  const deckStatusMap = useMemo(() => {
    const map = new Map<string, CourseDeckStatus>();
    for (const s of decksStatus) map.set(s.id, s);
    return map;
  }, [decksStatus]);

  const buildProgressPayload = useCallback(
    (next: CourseV2ProgressState) => buildCourseProgressPayload(flatLessons, lessonMap, next),
    [flatLessons, lessonMap],
  );

  const flushSave = useCallback(async (): Promise<boolean> => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (savingRef.current) return savingRef.current;
    if (!pendingStateRef.current) return true;

    const drain = async (): Promise<boolean> => {
      while (pendingStateRef.current) {
        const snapshot = pendingStateRef.current;
        pendingStateRef.current = null;
        try {
          const payload = buildProgressPayload(snapshot);
          const progress = await api.saveCourseProgress(courseRef.current.id, payload);
          if (!pendingStateRef.current) {
            onCourseUpdated({ ...courseRef.current, progress });
          }
        } catch (err) {
          pendingStateRef.current = pendingStateRef.current ?? snapshot;
          toast.error(t("notes.view.saveError", { error: String(err instanceof Error ? err.message : err) }));
          return false;
        }
      }
      return true;
    };

    savingRef.current = drain().finally(() => {
      savingRef.current = null;
    });
    return savingRef.current;
  }, [buildProgressPayload, onCourseUpdated, t]);

  const persistState = useCallback(
    (next: CourseV2ProgressState, immediate = false) => {
      setState(next);
      stateRef.current = next;
      pendingStateRef.current = next;
      const optimistic = buildProgressPayload(next);
      onCourseUpdated({
        ...courseRef.current,
        progress: {
          ...courseRef.current.progress,
          ...optimistic,
          updatedAt: new Date().toISOString(),
        },
      });
      if (immediate) {
        void flushSave();
        return;
      }
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void flushSave();
      }, 350);
    },
    [buildProgressPayload, flushSave, onCourseUpdated],
  );

  useEffect(() => {
    const unguard = guardLocalSave(
      () => Boolean(pendingStateRef.current || savingRef.current),
      flushSave,
    );
    const flushNow = () => void flushSave();
    const onVis = () => {
      if (document.visibilityState === "hidden") flushNow();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", flushNow);
    return () => {
      unguard();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", flushNow);
      flushNow();
    };
  }, [flushSave]);

  // Keep URL query synchronized with active lesson without polluting history stack.
  const syncUrlLesson = useCallback(
    (lessonId: string | null) => {
      const nextUrl = lessonId
        ? `/course?id=${enc(course.id)}&lesson=${enc(lessonId)}`
        : `/course?id=${enc(course.id)}`;
      if (typeof window !== "undefined") {
        const current = `${window.location.pathname}${window.location.search}`;
        if (current !== nextUrl) {
          navigate(nextUrl, { replace: true });
        }
      }
    },
    [course.id],
  );

  const openLesson = useCallback(
    (lessonId: string) => {
      if (!lessonMap.has(lessonId)) return;
      if (phone) haptic("light");
      setActiveLessonId(lessonId);
      setMobileSyllabusOpen(false);
      if (typeof window !== "undefined" && window.innerWidth < 960) {
        setRailOpen(false);
      }
      syncUrlLesson(lessonId);
      if (stateRef.current.currentLessonId !== lessonId) {
        persistState({ ...stateRef.current, currentLessonId: lessonId }, false);
      }
      requestAnimationFrame(() => {
        if (readerScrollRef.current) {
          readerScrollRef.current.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    },
    [lessonMap, persistState, phone, syncUrlLesson],
  );

  const openOverview = useCallback(() => {
    if (phone) haptic("light");
    setActiveLessonId(null);
    setMobileSyllabusOpen(false);
    syncUrlLesson(null);
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  }, [phone, syncUrlLesson]);

  const backToCourses = useCallback(() => {
    void flushSave();
    if (phone) {
      haptic("light");
      setPhoneNavDir("pop");
    }
    navigate("/courses");
  }, [flushSave, phone]);

  const toggleLessonComplete = useCallback(
    (lessonId: string) => {
      const prev = stateRef.current;
      const nextDone = !prev.completedLessons[lessonId];
      if (phone) haptic(nextDone ? "success" : "light");
      const nextCompleted = { ...prev.completedLessons };
      if (nextDone) nextCompleted[lessonId] = true;
      else delete nextCompleted[lessonId];
      persistState(
        {
          ...prev,
          completedLessons: nextCompleted,
          currentLessonId: lessonId,
        },
        true,
      );
    },
    [persistState, phone],
  );

  const advanceFromLesson = useCallback(
    (lessonId: string, nextLessonId: string | null) => {
      if (!stateRef.current.completedLessons[lessonId]) {
        toggleLessonComplete(lessonId);
      }
      if (nextLessonId) openLesson(nextLessonId);
      else openOverview();
    },
    [openLesson, openOverview, toggleLessonComplete],
  );

  const handleExerciseResult = useCallback(
    (blockId: string, passed: boolean) => {
      const prev = stateRef.current;
      const existing = prev.exercises[blockId];
      const next: CourseV2ProgressState = {
        ...prev,
        exercises: {
          ...prev.exercises,
          [blockId]: {
            passed: passed || Boolean(existing?.passed),
            attempts: (existing?.attempts ?? 0) + 1,
          },
        },
      };
      persistState(next, false);
    },
    [persistState],
  );

  const handleGameComplete = useCallback(
    (gameId: string, score: number) => {
      const prev = stateRef.current;
      const best = Math.max(prev.games[gameId] ?? 0, score);
      if (best === prev.games[gameId]) return;
      persistState(
        {
          ...prev,
          games: { ...prev.games, [gameId]: best },
        },
        false,
      );
    },
    [persistState],
  );

  const handleInstallDeck = useCallback(
    async (deck: CourseBundledDeck) => {
      if (installingDeckId) return;
      if (phone) haptic("medium");
      setInstallingDeckId(deck.id);
      try {
        const res = await api.installCourseDeck(course.id, deck.id);
        announceDataChange();
        await reloadDecks();
        if (phone) haptic("success");
        toast.success(`Added “${deck.title}” to Decks`, {
          description: `${fmtNumber(res.totalCards)} cards ready to study`,
          action: {
            label: "Study Deck",
            onClick: () => navigate(`/study?deck=${enc(res.deckName)}`),
          },
        });
      } catch (e) {
        if (phone) haptic("error");
        toast.error(`Couldn’t add ${deck.title}`, { description: (e as Error).message });
      } finally {
        setInstallingDeckId(null);
      }
    },
    [course.id, fmtNumber, installingDeckId, phone, reloadDecks],
  );

  const handleDeckInstalled = useCallback(() => {
    announceDataChange();
    void reloadDecks();
  }, [reloadDecks]);

  const doneCount = useMemo(
    () => flatLessons.reduce((acc, e) => acc + (state.completedLessons[e.lesson.id] ? 1 : 0), 0),
    [flatLessons, state.completedLessons],
  );
  const totalCount = flatLessons.length;
  const progressPct = totalCount > 0 ? Math.min(100, Math.round((doneCount / totalCount) * 100)) : 0;
  const allDone = totalCount > 0 && doneCount >= totalCount;

  const remainingMins = useMemo(() => {
    let mins = 0;
    for (const entry of flatLessons) {
      if (!state.completedLessons[entry.lesson.id]) mins += entry.lesson.minutes ?? 10;
    }
    return mins;
  }, [flatLessons, state.completedLessons]);

  const totalEstimatedMins = useMemo(() => {
    if (typeof manifest.estimatedMinutes === "number" && manifest.estimatedMinutes > 0) {
      return manifest.estimatedMinutes;
    }
    return flatLessons.reduce((acc, e) => acc + (e.lesson.minutes ?? 10), 0);
  }, [flatLessons, manifest.estimatedMinutes]);

  // Recommended next lesson for the Overview Hero CTA.
  const nextLessonEntry = useMemo<FlatLesson | null>(() => {
    if (!flatLessons.length) return null;
    if (state.currentLessonId && lessonMap.has(state.currentLessonId) && !state.completedLessons[state.currentLessonId]) {
      return lessonMap.get(state.currentLessonId)!;
    }
    const firstIncomplete = flatLessons.find((e) => !state.completedLessons[e.lesson.id]);
    return firstIncomplete ?? flatLessons[0];
  }, [flatLessons, lessonMap, state.completedLessons, state.currentLessonId]);

  const activeEntry = activeLessonId ? lessonMap.get(activeLessonId) ?? null : null;
  const prevEntry = activeEntry && activeEntry.index > 0 ? flatLessons[activeEntry.index - 1] : null;
  const nextEntry = activeEntry && activeEntry.index < flatLessons.length - 1 ? flatLessons[activeEntry.index + 1] : null;

  const desktopMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="cv2-nav-btn is-icon" aria-label={t("decks.course.optionsAria")}>
          <MoreHorizontal size={16} />
        </button>
      </DropdownMenuTrigger>
      <CompactMenu align="end">
        {activeEntry && (
          <CommandItem icon={<BookOpen size={15} />} onSelect={openOverview}>
            Course overview
          </CommandItem>
        )}
        <CommandItem icon={<RotateCcw size={15} />} disabled={busy} onSelect={() => void onResetProgress()}>
          {t("decks.courses.resetProgress")}
        </CommandItem>
        <CommandItem icon={<Download size={15} />} onSelect={() => void onExportCourse()}>
          {t("decks.courses.exportJson")}
        </CommandItem>
        <DropdownMenuSeparator />
        <CommandItem icon={<Trash2 size={15} />} variant="destructive" disabled={busy} onSelect={onRequestRemove}>
          {t("decks.course.removeCourse")}
        </CommandItem>
      </CompactMenu>
    </DropdownMenu>
  );

  const header = phone ? (
    <header className="cv2-phone-header">
      <div className="cv2-phone-header-row">
        <PhoneGlassButton
          label={activeEntry ? "Course overview" : t("decks.course.backToCourses")}
          data-phone-back=""
          onClick={activeEntry ? openOverview : backToCourses}
        >
          <ChevronLeft className="size-[22px]" />
        </PhoneGlassButton>

        <div className="cv2-phone-header-mid">
          <div className="cv2-phone-header-title">
            {activeEntry ? <InlineMathText text={activeEntry.lesson.title} /> : manifest.name}
          </div>
          <div className="cv2-phone-header-sub">
            {activeEntry
              ? `Unit ${activeEntry.unit.number} · Lesson ${fmtNumber(activeEntry.index + 1)} of ${fmtNumber(totalCount)}`
              : `${fmtNumber(doneCount)} of ${fmtNumber(totalCount)} lessons`}
          </div>
        </div>

        <div className="cv2-phone-header-actions">
          {activeEntry && (
            <PhoneGlassButton
              label="Course syllabus"
              onClick={() => setMobileSyllabusOpen(true)}
            >
              <List className="size-[19px]" />
            </PhoneGlassButton>
          )}
          <PhoneGlassButton
            label={t("decks.course.optionsAria")}
            onClick={() => setMenuOpen(true)}
          >
            <MoreHorizontal className="size-[19px]" />
          </PhoneGlassButton>
        </div>
      </div>
      <div
        className="cv2-phone-progress"
        role="progressbar"
        aria-label={manifest.name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progressPct}
      >
        <i style={{ width: `${progressPct}%` }} />
      </div>
    </header>
  ) : (
    <header className="cv2-topbar">
      <div className="cv2-top-left">
        {activeEntry && (
          <button
            type="button"
            className="cv2-nav-btn is-icon"
            aria-label={railOpen ? "Hide syllabus" : "Show syllabus"}
            aria-expanded={railOpen}
            onClick={() => setRailOpen((v) => !v)}
          >
            {railOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </button>
        )}
        <button type="button" className="cv2-nav-btn" onClick={backToCourses}>
          <ChevronLeft size={15} />
          <span>{t("shell.nav.courses")}</span>
        </button>
        {activeEntry && (
          <>
            <span className="cv2-crumb-sep" aria-hidden="true">/</span>
            <button type="button" className="cv2-nav-btn" onClick={openOverview}>
              Overview
            </button>
          </>
        )}
      </div>

      <div className="cv2-top-center">
        <div className="cv2-top-title">{manifest.name}</div>
        <div className="cv2-top-meta">
          {activeEntry
            ? `Lesson ${fmtNumber(activeEntry.index + 1)} of ${fmtNumber(totalCount)} · ${fmtNumber(progressPct)}% complete`
            : `${fmtNumber(doneCount)} of ${fmtNumber(totalCount)} lessons completed`}
        </div>
      </div>

      <div className="cv2-top-right">{desktopMenu}</div>

      <div
        className="cv2-progress-line"
        role="progressbar"
        aria-label={manifest.name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progressPct}
      >
        <i style={{ width: `${progressPct}%` }} />
      </div>
    </header>
  );

  return (
    <div className="cv2-root" data-course-v2-player={course.id}>
      {header}
      {activeEntry ? (
        <CourseLessonView
          courseId={course.id}
          manifest={manifest}
          phone={phone}
          railOpen={railOpen}
          readerScrollRef={readerScrollRef}
          activeEntry={activeEntry}
          prevEntry={prevEntry}
          nextEntry={nextEntry}
          state={state}
          doneCount={doneCount}
          totalCount={totalCount}
          progressPct={progressPct}
          bundledDeckMap={bundledDeckMap}
          deckStatusMap={deckStatusMap}
          installingDeckId={installingDeckId}
          fmtNumber={fmtNumber}
          onCloseRail={() => setRailOpen(false)}
          onOpenOverview={openOverview}
          onOpenLesson={openLesson}
          onInstallDeck={(deck) => void handleInstallDeck(deck)}
          onToggleLessonComplete={toggleLessonComplete}
          onAdvanceFromLesson={advanceFromLesson}
          onExerciseResult={handleExerciseResult}
          onGameComplete={handleGameComplete}
          onDeckInstalled={handleDeckInstalled}
        />
      ) : (
        <CourseOverviewView
          courseId={course.id}
          manifest={manifest}
          state={state}
          doneCount={doneCount}
          totalCount={totalCount}
          progressPct={progressPct}
          allDone={allDone}
          remainingMins={remainingMins}
          totalEstimatedMins={totalEstimatedMins}
          nextLessonEntry={nextLessonEntry}
          deckStatusMap={deckStatusMap}
          installingDeckId={installingDeckId}
          fmtNumber={fmtNumber}
          onOpenLesson={openLesson}
          onInstallDeck={(deck) => void handleInstallDeck(deck)}
        />
      )}

      {phone && mobileSyllabusOpen && (
        <MobileSyllabusSheet
          manifest={manifest}
          activeLessonId={activeEntry?.lesson.id ?? null}
          completedLessons={state.completedLessons}
          deckStatusMap={deckStatusMap}
          installingDeckId={installingDeckId}
          onOpenOverview={openOverview}
          onOpenLesson={openLesson}
          onInstallDeck={(deck) => void handleInstallDeck(deck)}
          onClose={() => setMobileSyllabusOpen(false)}
        />
      )}

      {phone && (
        <ActionSheet
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          title={manifest.name}
          description={`${fmtNumber(doneCount)} of ${fmtNumber(totalCount)} lessons completed`}
          groups={[
            [
              ...(activeEntry
                ? [
                    {
                      label: "Course overview",
                      icon: BookOpen,
                      onClick: () => {
                        setMenuOpen(false);
                        openOverview();
                      },
                    },
                  ]
                : []),
              {
                label: t("decks.courses.resetProgress"),
                icon: RotateCcw,
                disabled: busy,
                onClick: () => {
                  setMenuOpen(false);
                  void onResetProgress();
                },
              },
              {
                label: t("decks.courses.exportJson"),
                icon: Download,
                onClick: () => {
                  setMenuOpen(false);
                  void onExportCourse();
                },
              },
            ],
            [
              {
                label: t("decks.course.removeCourse"),
                icon: Trash2,
                tone: "danger",
                onClick: () => {
                  setMenuOpen(false);
                  onRequestRemove();
                },
              },
            ],
          ]}
        />
      )}
    </div>
  );
}
