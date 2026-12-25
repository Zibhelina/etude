// Progress persistence, FSRS-6 status sync, and v3 block/skill handlers for CourseV2Player.
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type {
  CourseBundledDeck,
  CourseDeckStatus,
  CourseFsrsStatus,
  CourseMnemonicReviewResult,
  CourseStructuredManifest,
  CourseV3ProgressState,
  DrillProgressRecord,
  InstalledCourseInfo,
  WidgetGoalTelemetry,
} from "@/lib/api/types/courses";
import { announceDataChange } from "@/lib/agent-events";
import { haptic } from "@/lib/haptics";
import { guardLocalSave } from "@/lib/local-save";
import { navigate } from "@/lib/router";
import {
  applySkillsMastered,
  applySkillsMisconception,
  buildCourseProgressPayload,
  enc,
  parseCourseState,
  type CoursePlayerSaveControl,
  type FlatLesson,
} from "./player-helpers";
import type { CourseDiagnosticProgress, CourseSkillNode } from "./v3/v3-types";

export interface UseCoursePlayerStateArgs {
  course: InstalledCourseInfo;
  manifest: CourseStructuredManifest;
  flatLessons: FlatLesson[];
  lessonMap: Map<string, FlatLesson>;
  skillGraph: CourseSkillNode[];
  phone: boolean;
  saveControlRef?: MutableRefObject<CoursePlayerSaveControl | null>;
  fmtNumber(n: number): string;
  saveErrorText(error: string): string;
  onCourseUpdated(course: InstalledCourseInfo): void;
  onOpenLesson(lessonId: string): void;
  onOpenOverview(): void;
}

export function useCoursePlayerState({
  course,
  manifest,
  flatLessons,
  lessonMap,
  skillGraph,
  phone,
  saveControlRef,
  fmtNumber,
  saveErrorText,
  onCourseUpdated,
  onOpenLesson,
  onOpenOverview,
}: UseCoursePlayerStateArgs) {
  const [state, setState] = useState<CourseV3ProgressState>(() => parseCourseState(course.progress.state));
  const [decksStatus, setDecksStatus] = useState<CourseDeckStatus[]>(course.decksStatus ?? []);
  const [fsrsStatus, setFsrsStatus] = useState<CourseFsrsStatus | null>(null);
  const [installingDeckId, setInstallingDeckId] = useState<string | null>(null);

  const courseRef = useRef(course);
  courseRef.current = course;
  const stateRef = useRef(state);
  stateRef.current = state;
  const pendingStateRef = useRef<CourseV3ProgressState | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const savingRef = useRef<Promise<boolean> | null>(null);
  const suppressedRef = useRef(false);

  useEffect(() => {
    if (course.progress.updatedAt === null && course.progress.doneCount === 0) {
      setState(parseCourseState(course.progress.state));
    }
  }, [course.id, course.progress.updatedAt, course.progress.doneCount]);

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

  const reloadFsrsStatus = useCallback(async () => {
    try {
      const st = await api.courseFsrsStatus(course.id);
      setFsrsStatus(st);
    } catch {
      // Non-fatal: inline mnemonics still work with local state.
    }
  }, [course.id]);

  useEffect(() => {
    if (course.decksStatus?.length) setDecksStatus(course.decksStatus);
    else if (manifest.decks?.length) void reloadDecks();
    void reloadFsrsStatus();
  }, [course.id, course.decksStatus, manifest.decks?.length, reloadDecks, reloadFsrsStatus]);

  const buildPayload = useCallback(
    (next: CourseV3ProgressState) => buildCourseProgressPayload(flatLessons, lessonMap, next),
    [flatLessons, lessonMap],
  );

  const flushSave = useCallback(async (): Promise<boolean> => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (suppressedRef.current) return false;
    if (savingRef.current) return savingRef.current;
    if (!pendingStateRef.current) return true;

    const drain = async (): Promise<boolean> => {
      while (pendingStateRef.current && !suppressedRef.current) {
        const snapshot = pendingStateRef.current;
        pendingStateRef.current = null;
        try {
          const payload = buildPayload(snapshot);
          const progress = await api.saveCourseProgress(courseRef.current.id, payload);
          if (!pendingStateRef.current && !suppressedRef.current) {
            onCourseUpdated({ ...courseRef.current, progress });
          }
        } catch (err) {
          if (!suppressedRef.current) {
            pendingStateRef.current = pendingStateRef.current ?? snapshot;
            toast.error(saveErrorText(String(err instanceof Error ? err.message : err)));
          }
          return false;
        }
      }
      return !suppressedRef.current;
    };

    savingRef.current = drain().finally(() => {
      savingRef.current = null;
    });
    return savingRef.current;
  }, [buildPayload, onCourseUpdated, saveErrorText]);

  const cancelPendingSave = useCallback(async (): Promise<void> => {
    suppressedRef.current = true;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingStateRef.current = null;
    if (savingRef.current) {
      try {
        await savingRef.current;
      } catch {
        // Settled before destructive reset/remove.
      }
    }
  }, []);

  const resumeSaving = useCallback(() => {
    suppressedRef.current = false;
  }, []);

  useEffect(() => {
    if (!saveControlRef) return;
    const control: CoursePlayerSaveControl = { cancelPendingSave, resumeSaving };
    saveControlRef.current = control;
    return () => {
      if (saveControlRef.current === control) saveControlRef.current = null;
    };
  }, [cancelPendingSave, resumeSaving, saveControlRef]);

  const persistState = useCallback(
    (next: CourseV3ProgressState, immediate = false) => {
      if (suppressedRef.current) return;
      setState(next);
      stateRef.current = next;
      pendingStateRef.current = next;
      const optimistic = buildPayload(next);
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
    [buildPayload, flushSave, onCourseUpdated],
  );

  useEffect(() => {
    const unguard = guardLocalSave(
      () => !suppressedRef.current && Boolean(pendingStateRef.current || savingRef.current),
      flushSave,
    );
    const flushNow = () => {
      if (!suppressedRef.current) void flushSave();
    };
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

  const toggleLessonComplete = useCallback(
    (lessonId: string) => {
      const prev = stateRef.current;
      const nextDone = !prev.completedLessons[lessonId];
      if (phone) haptic(nextDone ? "success" : "light");
      const nextCompleted = { ...prev.completedLessons };
      if (nextDone) nextCompleted[lessonId] = true;
      else delete nextCompleted[lessonId];
      persistState({ ...prev, completedLessons: nextCompleted, currentLessonId: lessonId }, true);
    },
    [persistState, phone],
  );

  const advanceFromLesson = useCallback(
    (lessonId: string, nextLessonId: string | null) => {
      if (!stateRef.current.completedLessons[lessonId]) toggleLessonComplete(lessonId);
      if (nextLessonId) onOpenLesson(nextLessonId);
      else onOpenOverview();
    },
    [onOpenLesson, onOpenOverview, toggleLessonComplete],
  );

  const handleBeatChange = useCallback(
    (lessonId: string, beatIndex: number) => {
      const prev = stateRef.current;
      if (prev.currentBeatByLesson?.[lessonId] === beatIndex) return;
      persistState(
        { ...prev, currentBeatByLesson: { ...(prev.currentBeatByLesson ?? {}), [lessonId]: beatIndex } },
        false,
      );
    },
    [persistState],
  );

  const handleBeatComplete = useCallback(
    (beatKey: string) => {
      const prev = stateRef.current;
      if (prev.completedBeats?.[beatKey]) return;
      persistState(
        { ...prev, completedBeats: { ...(prev.completedBeats ?? {}), [beatKey]: true } },
        false,
      );
    },
    [persistState],
  );

  const handleExerciseResult = useCallback(
    (blockId: string, passed: boolean) => {
      const prev = stateRef.current;
      const existing = prev.exercises[blockId];
      persistState(
        {
          ...prev,
          exercises: {
            ...prev.exercises,
            [blockId]: { passed: passed || Boolean(existing?.passed), attempts: (existing?.attempts ?? 0) + 1 },
          },
        },
        false,
      );
    },
    [persistState],
  );

  const handleGameComplete = useCallback(
    (gameId: string, score: number) => {
      const prev = stateRef.current;
      const best = Math.max(prev.games[gameId] ?? 0, score);
      if (best === prev.games[gameId]) return;
      persistState({ ...prev, games: { ...prev.games, [gameId]: best } }, false);
    },
    [persistState],
  );

  const handleChallengeResult = useCallback(
    (blockId: string, passed: boolean, telemetry: WidgetGoalTelemetry, skillIds?: string[]) => {
      const prev = stateRef.current;
      const existing = prev.challenges?.[blockId];
      const nextSkills = passed ? applySkillsMastered(skillGraph, prev.skills, skillIds) : prev.skills;
      persistState(
        {
          ...prev,
          challenges: {
            ...(prev.challenges ?? {}),
            [blockId]: {
              passed: passed || Boolean(existing?.passed),
              attempts: (existing?.attempts ?? 0) + 1,
              ...(telemetry.snapshot ? { snapshot: telemetry.snapshot } : {}),
            },
          },
          ...(nextSkills ? { skills: nextSkills } : {}),
        },
        false,
      );
    },
    [persistState, skillGraph],
  );

  const handleDrillProgress = useCallback(
    (blockId: string, record: DrillProgressRecord) => {
      const prev = stateRef.current;
      persistState({ ...prev, drills: { ...(prev.drills ?? {}), [blockId]: record } }, false);
    },
    [persistState],
  );

  const handleDrillMastered = useCallback(
    (_blockId: string, skillIds?: string[]) => {
      if (phone) haptic("success");
      const prev = stateRef.current;
      const nextSkills = applySkillsMastered(skillGraph, prev.skills, skillIds);
      if (nextSkills !== prev.skills) persistState({ ...prev, skills: nextSkills }, false);
    },
    [persistState, phone, skillGraph],
  );

  const handleDrillMisconception = useCallback(
    (_blockId: string, _misconceptionId: string, skillIds?: string[]) => {
      const prev = stateRef.current;
      const nextSkills = applySkillsMisconception(skillGraph, prev.skills, skillIds);
      if (nextSkills !== prev.skills) persistState({ ...prev, skills: nextSkills }, false);
    },
    [persistState, skillGraph],
  );

  const handleWorkedExampleProgress = useCallback(
    (blockId: string, nextRec: { completedSteps: string[]; mastered: boolean }, skillIds?: string[]) => {
      const prev = stateRef.current;
      const nextSkills = nextRec.mastered ? applySkillsMastered(skillGraph, prev.skills, skillIds) : prev.skills;
      persistState(
        {
          ...prev,
          workedExamples: { ...(prev.workedExamples ?? {}), [blockId]: nextRec },
          ...(nextSkills ? { skills: nextSkills } : {}),
        },
        false,
      );
    },
    [persistState, skillGraph],
  );

  const handleProofResult = useCallback(
    (blockId: string, solved: boolean, attempts: number, skillIds?: string[]) => {
      if (phone && solved) haptic("success");
      const prev = stateRef.current;
      const nextSkills = solved ? applySkillsMastered(skillGraph, prev.skills, skillIds) : prev.skills;
      persistState(
        {
          ...prev,
          proofs: {
            ...(prev.proofs ?? {}),
            [blockId]: { solved: solved || Boolean(prev.proofs?.[blockId]?.solved), attempts },
          },
          ...(nextSkills ? { skills: nextSkills } : {}),
        },
        false,
      );
    },
    [persistState, phone, skillGraph],
  );

  const handleMnemonicRated = useCallback(
    (mnemonicId: string, rating: 1 | 2 | 3 | 4, result: CourseMnemonicReviewResult) => {
      if (phone) haptic(rating >= 3 ? "success" : "light");
      const prev = stateRef.current;
      persistState(
        {
          ...prev,
          mnemonics: {
            ...(prev.mnemonics ?? {}),
            [mnemonicId]: { cardId: result.cardId, lastRatedAt: new Date().toISOString(), lastRating: rating },
          },
        },
        false,
      );
      announceDataChange();
      void reloadFsrsStatus();
    },
    [persistState, phone, reloadFsrsStatus],
  );

  const handleDiagnosticComplete = useCallback(
    (result: CourseDiagnosticProgress) => {
      const prev = stateRef.current;
      const nextSkills = { ...(prev.skills ?? {}) };
      for (const skillId of result.placedOutSkills) {
        const cur = nextSkills[skillId];
        if (cur?.status !== "mastered") {
          nextSkills[skillId] = {
            status: "placed-out",
            masteryScore: Math.max(cur?.masteryScore ?? 0.9, 0.9),
            lastPracticedAt: result.completedAt,
            implicitCredit: cur?.implicitCredit ?? 0,
            mnemonicCardIds: cur?.mnemonicCardIds ?? [],
          };
        }
      }
      persistState({ ...prev, skills: nextSkills, diagnostic: result }, true);
      if (result.recommendedLessonId && lessonMap.has(result.recommendedLessonId)) {
        onOpenLesson(result.recommendedLessonId);
      }
    },
    [lessonMap, onOpenLesson, persistState],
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

  return {
    state,
    stateRef,
    decksStatus,
    fsrsStatus,
    installingDeckId,
    flushSave,
    cancelPendingSave,
    resumeSaving,
    persistState,
    toggleLessonComplete,
    advanceFromLesson,
    handleBeatChange,
    handleBeatComplete,
    handleExerciseResult,
    handleGameComplete,
    handleChallengeResult,
    handleDrillProgress,
    handleDrillMastered,
    handleDrillMisconception,
    handleWorkedExampleProgress,
    handleProofResult,
    handleMnemonicRated,
    handleDiagnosticComplete,
    handleInstallDeck,
    handleDeckInstalled,
  };
}
