// Native Structured Course Player (`course/2` & `course/3`, `/course?id=<id>&lesson=<lessonId>`).
// Coordinates Dual-Lens Guided Flow / Reference View, live FSRS-6 mnemonic sync, FIRe mastery
// credit & knockdown, Interactive Mastery Map, and Adaptive Placement Check.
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
import type { CourseBundledDeck, CourseDeckStatus } from "@/lib/api/types/courses";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { usePhone } from "@/lib/phone";
import { setPhoneNavDir } from "@/lib/phone-nav";
import { navigate } from "@/lib/router";
import { ActionSheet, PhoneGlassButton } from "@/components/phone-shell";
import { CommandItem, CompactMenu } from "@/components/ui/workspace";
import { DropdownMenu, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { enc, type CourseV2PlayerProps, type FlatLesson } from "./player-helpers";
import { InlineMathText } from "./widgets/math-label";
import { deriveCourseSkillGraph } from "./v3/auto-chunk";
import { CourseOverviewView, type OverviewTab } from "./player-overview";
import { CourseLessonView } from "./player-lesson";
import { MobileSyllabusSheet } from "./player-syllabus";
import { useCoursePlayerState } from "./use-course-player-state";
import "./player.css";

export type { CourseV2PlayerProps } from "./player-helpers";

function readInitialOverviewParams(): { tab?: OverviewTab; diagnostic: boolean } {
  if (typeof window === "undefined") return { diagnostic: false };
  const params = new URLSearchParams(window.location.search);
  const rawTab = params.get("tab");
  const tab: OverviewTab | undefined =
    rawTab === "map" || rawTab === "curriculum" || rawTab === "decks" ? rawTab : undefined;
  return { tab, diagnostic: params.get("diagnostic") === "1" };
}

export function CourseV2Player({
  course,
  manifest,
  initialLessonId,
  saveControlRef,
  onCourseUpdated,
  onResetProgress,
  onExportCourse,
  onRequestRemove,
  busy = false,
}: CourseV2PlayerProps) {
  const { t, fmtNumber } = useI18n();
  const phone = usePhone();
  const overviewParams = useMemo(() => readInitialOverviewParams(), []);
  const skillGraph = useMemo(() => deriveCourseSkillGraph(manifest), [manifest]);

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

  const [activeLessonId, setActiveLessonId] = useState<string | null>(() =>
    initialLessonId && lessonMap.has(initialLessonId) ? initialLessonId : null,
  );
  const [mobileSyllabusOpen, setMobileSyllabusOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const readerScrollRef = useRef<HTMLDivElement>(null);

  const syncUrlLesson = useCallback(
    (lessonId: string | null) => {
      const nextUrl = lessonId
        ? `/course?id=${enc(course.id)}&lesson=${enc(lessonId)}`
        : `/course?id=${enc(course.id)}`;
      if (typeof window !== "undefined") {
        const current = `${window.location.pathname}${window.location.search}`;
        if (current !== nextUrl) navigate(nextUrl, { replace: true });
      }
    },
    [course.id],
  );

  const openLessonRef = useRef<(lessonId: string) => void>(() => {});
  const openOverviewRef = useRef<() => void>(() => {});

  const saveErrorText = useCallback(
    (error: string) => t("notes.view.saveError", { error }),
    [t],
  );

  const playerState = useCoursePlayerState({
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
    onOpenLesson: useCallback((id: string) => openLessonRef.current(id), []),
    onOpenOverview: useCallback(() => openOverviewRef.current(), []),
  });

  const { state, stateRef, decksStatus, fsrsStatus, installingDeckId, flushSave, persistState } = playerState;
  const lens: "guided" | "reference" =
    state.lens ?? (manifest.etude === "course/3" ? "guided" : "reference");

  const [railOpen, setRailOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 && lens === "reference" : false,
  );

  useEffect(() => {
    if (initialLessonId && lessonMap.has(initialLessonId)) {
      setActiveLessonId(initialLessonId);
    }
  }, [initialLessonId, lessonMap]);

  const openLesson = useCallback(
    (lessonId: string) => {
      if (!lessonMap.has(lessonId)) return;
      if (phone) haptic("light");
      setActiveLessonId(lessonId);
      setMobileSyllabusOpen(false);
      if (typeof window !== "undefined" && window.innerWidth < 960) setRailOpen(false);
      syncUrlLesson(lessonId);
      if (stateRef.current.currentLessonId !== lessonId) {
        persistState({ ...stateRef.current, currentLessonId: lessonId }, false);
      }
      requestAnimationFrame(() => {
        if (readerScrollRef.current) readerScrollRef.current.scrollTo({ top: 0, behavior: "smooth" });
        else window.scrollTo({ top: 0, behavior: "smooth" });
      });
    },
    [lessonMap, persistState, phone, stateRef, syncUrlLesson],
  );
  openLessonRef.current = openLesson;

  const openOverview = useCallback(() => {
    if (phone) haptic("light");
    setActiveLessonId(null);
    setMobileSyllabusOpen(false);
    syncUrlLesson(null);
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  }, [phone, syncUrlLesson]);
  openOverviewRef.current = openOverview;

  const backToCourses = useCallback(() => {
    void flushSave();
    if (phone) {
      haptic("light");
      setPhoneNavDir("pop");
    }
    navigate("/courses");
  }, [flushSave, phone]);

  const setLens = useCallback(
    (nextLens: "guided" | "reference") => {
      if (nextLens === lens) return;
      if (phone) haptic("selection");
      persistState({ ...stateRef.current, lens: nextLens }, false);
    },
    [lens, persistState, phone, stateRef],
  );

  const toggleLens = useCallback(() => {
    setLens(lens === "guided" ? "reference" : "guided");
  }, [lens, setLens]);

  const deckStatusMap = useMemo(() => {
    const map = new Map<string, CourseDeckStatus>();
    for (const s of decksStatus) map.set(s.id, s);
    return map;
  }, [decksStatus]);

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

  const nextLessonEntry = useMemo<FlatLesson | null>(() => {
    if (!flatLessons.length) return null;
    if (state.currentLessonId && lessonMap.has(state.currentLessonId) && !state.completedLessons[state.currentLessonId]) {
      return lessonMap.get(state.currentLessonId)!;
    }
    if (
      state.diagnostic?.recommendedLessonId &&
      lessonMap.has(state.diagnostic.recommendedLessonId) &&
      !state.completedLessons[state.diagnostic.recommendedLessonId]
    ) {
      return lessonMap.get(state.diagnostic.recommendedLessonId)!;
    }
    return flatLessons.find((e) => !state.completedLessons[e.lesson.id]) ?? flatLessons[0];
  }, [flatLessons, lessonMap, state.completedLessons, state.currentLessonId, state.diagnostic?.recommendedLessonId]);

  const activeEntry = activeLessonId ? lessonMap.get(activeLessonId) ?? null : null;
  const prevEntry = activeEntry && activeEntry.index > 0 ? flatLessons[activeEntry.index - 1] : null;
  const nextEntry = activeEntry && activeEntry.index < flatLessons.length - 1 ? flatLessons[activeEntry.index + 1] : null;

  const lensSwitch = activeEntry && (
    <div className="cv2-lens-toggle" role="group" aria-label="Lesson view lens">
      <button
        type="button"
        className={`cv2-lens-btn${lens === "guided" ? " is-active" : ""}`}
        aria-pressed={lens === "guided"}
        onClick={() => setLens("guided")}
      >
        Guided
      </button>
      <button
        type="button"
        className={`cv2-lens-btn${lens === "reference" ? " is-active" : ""}`}
        aria-pressed={lens === "reference"}
        onClick={() => setLens("reference")}
      >
        Reference
      </button>
    </div>
  );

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
            <PhoneGlassButton label="Course syllabus" onClick={() => setMobileSyllabusOpen(true)}>
              <List className="size-[19px]" />
            </PhoneGlassButton>
          )}
          <PhoneGlassButton label={t("decks.course.optionsAria")} onClick={() => setMenuOpen(true)}>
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
            <button type="button" className="cv2-nav-btn cv2-crumb-overview" onClick={openOverview}>
              <ChevronLeft size={15} className="cv2-crumb-back-icon" aria-hidden="true" />
              <span>Overview</span>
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

      <div className="cv2-top-right">
        {lensSwitch}
        {desktopMenu}
      </div>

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
    <div className="cv2-root" data-course-v2-player={course.id} data-course-version={manifest.etude}>
      {header}
      {activeEntry ? (
        <CourseLessonView
          courseId={course.id}
          manifest={manifest}
          lens={lens}
          phone={phone}
          railOpen={railOpen}
          readerScrollRef={readerScrollRef}
          activeEntry={activeEntry}
          prevEntry={prevEntry}
          nextEntry={nextEntry}
          state={state}
          fsrsStatus={fsrsStatus}
          doneCount={doneCount}
          totalCount={totalCount}
          progressPct={progressPct}
          bundledDeckMap={bundledDeckMap}
          deckStatusMap={deckStatusMap}
          installingDeckId={installingDeckId}
          fmtNumber={fmtNumber}
          onCloseRail={() => setRailOpen(false)}
          onToggleLens={toggleLens}
          onOpenOverview={openOverview}
          onOpenLesson={openLesson}
          onInstallDeck={(deck) => void playerState.handleInstallDeck(deck)}
          onToggleLessonComplete={playerState.toggleLessonComplete}
          onAdvanceFromLesson={playerState.advanceFromLesson}
          onBeatChange={playerState.handleBeatChange}
          onBeatComplete={playerState.handleBeatComplete}
          onExerciseResult={playerState.handleExerciseResult}
          onGameComplete={playerState.handleGameComplete}
          onDeckInstalled={playerState.handleDeckInstalled}
          onChallengeResult={playerState.handleChallengeResult}
          onDrillProgress={playerState.handleDrillProgress}
          onDrillMastered={playerState.handleDrillMastered}
          onDrillMisconception={playerState.handleDrillMisconception}
          onWorkedExampleProgress={playerState.handleWorkedExampleProgress}
          onProofResult={playerState.handleProofResult}
          onMnemonicRated={playerState.handleMnemonicRated}
        />
      ) : (
        <CourseOverviewView
          courseId={course.id}
          manifest={manifest}
          state={state}
          fsrsStatus={fsrsStatus}
          doneCount={doneCount}
          totalCount={totalCount}
          progressPct={progressPct}
          allDone={allDone}
          remainingMins={remainingMins}
          totalEstimatedMins={totalEstimatedMins}
          nextLessonEntry={nextLessonEntry}
          deckStatusMap={deckStatusMap}
          installingDeckId={installingDeckId}
          initialTab={overviewParams.tab}
          autoOpenDiagnostic={overviewParams.diagnostic}
          fmtNumber={fmtNumber}
          onOpenLesson={openLesson}
          onInstallDeck={(deck) => void playerState.handleInstallDeck(deck)}
          onDiagnosticComplete={playerState.handleDiagnosticComplete}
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
          onInstallDeck={(deck) => void playerState.handleInstallDeck(deck)}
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
                      label: lens === "guided" ? "Switch to Reference view" : "Switch to Guided flow",
                      icon: BookOpen,
                      onClick: () => {
                        setMenuOpen(false);
                        toggleLens();
                      },
                    },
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
                disabled: busy,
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
