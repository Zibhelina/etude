// Course player screen (`/course?id=<id>`): hosts an installed course inside a sandboxed iframe,
// pushes the active Etude theme (variables + color scheme) live without reloading, and persists
// course progress back to the collection's SQLite database.
import { Action } from "@/components/ui/workspace";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, Download, MoreHorizontal, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, type InstalledCourseInfo } from "@/lib/api";
import { isStructuredCourseManifest } from "@/lib/api/courses";
import { useI18n } from "@/lib/i18n";
import { usePhone } from "@/lib/phone";
import { navigate } from "@/lib/router";
import { pageScheme, THEME_EVENT } from "@/lib/theme";
import { guardLocalSave } from "@/lib/local-save";
import { etudeFetch, isLocal } from "@/lib/transport";
import { haptic } from "@/lib/haptics";
import { setPhoneNavDir } from "@/lib/phone-nav";
import { ActionSheet, PhoneGlassButton } from "@/components/phone-shell";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { download } from "@/components/type-editor/starter";
import { courseProgressLabel } from "@/components/library-courses";
import { SessionTop } from "./study/session-top";
import { CourseSkeleton } from "./study/session-skeleton";
import { CourseV2Player } from "./course/player";
import type { CoursePlayerSaveControl } from "./course/player-helpers";
import "./study-desktop.css";

const COURSE_THEME_VARS = [
  "--background",
  "--foreground",
  "--card",
  "--card-foreground",
  "--popover",
  "--popover-foreground",
  "--muted",
  "--muted-foreground",
  "--secondary",
  "--secondary-foreground",
  "--border",
  "--input",
  "--primary",
  "--primary-foreground",
  "--accent",
  "--accent-foreground",
  "--success",
  "--warning",
  "--danger",
  "--highlight",
  "--radius",
  "--font-sans",
  "--font-mono",
];

function collectThemeVars(): { vars: Record<string, string>; colorScheme: "dark" | "light" } {
  const cs = getComputedStyle(document.documentElement);
  const vars: Record<string, string> = {};
  for (const k of COURSE_THEME_VARS) {
    const v = cs.getPropertyValue(k).trim();
    if (v) vars[k] = v;
  }
  const hl = cs.getPropertyValue("--card-highlight").trim();
  if (hl) vars["--highlight"] = hl;
  return { vars, colorScheme: pageScheme() };
}

function applyCourseNonce(html: string): string {
  const nonce = (window as unknown as { __etudeFrameNonce?: string }).__etudeFrameNonce ?? "";
  return html.replaceAll('nonce="%ETUDE_NONCE%"', () => `nonce="${nonce}"`);
}

// A lesson can finish saving after the reader returns to the library or reopens the course.
type ProgressPatch = Parameters<typeof api.saveCourseProgress>[1];
type CourseReader = (reload: boolean) => void;
type ProgressDraft = {
  current: ProgressPatch | null;
  writing?: Promise<boolean>;
  deleting?: Promise<void>;
  unguard?: () => void;
  generation: number;
  readers: Set<CourseReader>;
};
const progressWrites = new Map<string, ProgressDraft>();
// Never reuse a generation after the last reader releases its course.
let nextGeneration = 0;

function progressFor(id: string) {
  let draft = progressWrites.get(id);
  if (!draft) {
    draft = { current: null, generation: ++nextGeneration, readers: new Set() };
    progressWrites.set(id, draft);
  }
  return draft;
}

function releaseProgress(id: string, draft: ProgressDraft) {
  if (progressWrites.get(id) !== draft || draft.current || draft.writing || draft.deleting) return;
  draft.unguard?.();
  draft.unguard = undefined;
  if (!draft.readers.size) progressWrites.delete(id);
}

export function CoursePage({ id, lesson }: { id: string; lesson?: string | null }) {
  const { t } = useI18n();
  const phone = usePhone();
  const [course, setCourse] = useState<InstalledCourseInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const [removing, setRemoving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [frameReady, setFrameReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const local = isLocal();
  const [localHtml, setLocalHtml] = useState<string | null>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const courseRef = useRef<InstalledCourseInfo | null>(null);
  courseRef.current = course;
  const saveTimer = useRef<number | null>(null);
  const reader = useRef<CourseReader | null>(null);
  const playerSaveControlRef = useRef<CoursePlayerSaveControl | null>(null);

  useEffect(() => {
    setFrameReady(false);
  }, [id, run]);

  useEffect(() => {
    if (!id) {
      setError(t("decks.course.noneSelected"));
      return;
    }
    let live = true;
    const draft = progressFor(id);
    const load = async () => {
      const generation = draft.generation;
      const current = () => live && generation === draft.generation;
      try {
        while (current() && (draft.deleting || draft.writing)) await (draft.deleting ?? draft.writing);
        if (!current()) return;
        // The debounce can drain while this GET is in flight after a failed DELETE.
        const buffered = draft.current;
        const c = await api.course(id);
        if (draft.deleting) await draft.deleting;
        if (!current()) return;
        setRun(generation);
        setCourse({ ...c, progress: { ...c.progress, ...buffered, ...draft.current } });
      } catch (e) {
        if (current()) setError((e as Error).message || t("decks.course.loadError"));
      }
    };
    const refresh: CourseReader = (reload) => {
      frameRef.current = null;
      setCourse(null);
      setLocalHtml(null);
      setRemoving(false);
      setError(null);
      if (reload) void load();
    };
    reader.current = refresh;
    draft.readers.add(refresh);
    refresh(true);
    return () => {
      live = false;
      reader.current = null;
      draft.readers.delete(refresh);
      releaseProgress(id, draft);
    };
  }, [id]);

  // Serverless mode: fetch legacy course/1 HTML from the local worker and render via srcDoc with the page's CSP nonce.
  useEffect(() => {
    if (!local || !course || isStructuredCourseManifest(course.manifest)) {
      setLocalHtml(null);
      return;
    }
    let live = true;
    setLocalHtml(null);
    etudeFetch(`/frame-course/${encodeURIComponent(course.id)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.text()) || `HTTP ${r.status}`);
        return r.text();
      })
      .then(async (html) => {
        const draft = progressWrites.get(id);
        if (draft?.deleting) await draft.deleting;
        if (live && draft?.generation === run) setLocalHtml(applyCourseNonce(html));
      })
      .catch((e) => {
        if (live && progressWrites.get(id)?.generation === run) setError((e as Error).message || t("decks.course.loadError"));
      });
    return () => {
      live = false;
    };
  }, [id, local, course?.id, course?.hash, run]);

  const pushTheme = useCallback(() => {
    const win = frameRef.current?.contentWindow;
    if (!win || !id) return;
    const { vars, colorScheme } = collectThemeVars();
    win.postMessage({ etudeCourse: id, kind: "theme", vars, colorScheme }, "*");
  }, [id]);

  const pushState = useCallback(
    (state: Record<string, unknown>) => {
      const win = frameRef.current?.contentWindow;
      if (!win || !id) return;
      win.postMessage({ etudeCourse: id, kind: "state", state }, "*");
    },
    [id],
  );

  useEffect(() => {
    window.addEventListener(THEME_EVENT, pushTheme);
    return () => window.removeEventListener(THEME_EVENT, pushTheme);
  }, [pushTheme]);

  const flushSave = useCallback((): Promise<boolean> => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const pendingSave = progressWrites.get(id);
    if (pendingSave?.deleting) return Promise.resolve(false);
    if (pendingSave?.writing) return pendingSave.writing;
    if (!pendingSave?.current) return Promise.resolve(true);
    const drain = async () => {
      while (pendingSave.current && !pendingSave.deleting) {
        const payload = pendingSave.current;
        pendingSave.current = null;
        try {
          const progress = await api.saveCourseProgress(id, payload);
          if (!pendingSave.current && !pendingSave.deleting) setCourse((cur) => cur && { ...cur, progress });
        } catch (error) {
          // A later summary may omit the lesson state carried by the failed save.
          pendingSave.current = Object.assign({}, payload, pendingSave.current);
          toast.error(t("notes.view.saveError", { error: String(error instanceof Error ? error.message : error) }));
          return false;
        }
      }
      return true;
    };
    pendingSave.writing = drain().finally(() => {
      pendingSave.writing = undefined;
      releaseProgress(id, pendingSave);
    });
    return pendingSave.writing;
  }, [id, t]);

  const getDraft = useCallback(() => {
    const draft = progressFor(id);
    draft.unguard ??= guardLocalSave(() => !!draft.current || !!draft.writing || !!draft.deleting, flushSave);
    return draft;
  }, [id, flushSave]);

  const scheduleSave = useCallback(() => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = null;
      void flushSave();
    }, 350);
  }, [flushSave]);

  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (progressWrites.get(id)?.generation !== run) return;
      if (!frameRef.current || ev.source !== frameRef.current.contentWindow) return;
      const d = ev.data;
      if (!d || d.etudeCourse !== id) return;
      if (d.kind === "ready") {
        pushTheme();
        const saved = courseRef.current?.progress.state;
        if (saved && Object.keys(saved).length > 0) pushState(saved);
        return;
      }
      if (d.kind === "save" || d.kind === "progress") {
        const s = d.summary && typeof d.summary === "object" ? d.summary : {};
        const next: ProgressPatch = {
          ...(d.kind === "save" && d.state && typeof d.state === "object" ? { state: d.state } : {}),
          ...(typeof s.doneCount === "number" ? { doneCount: s.doneCount } : {}),
          ...(typeof s.totalCount === "number" ? { totalCount: s.totalCount } : {}),
          ...(typeof s.minsLeft === "number" || s.minsLeft === null ? { minsLeft: s.minsLeft } : {}),
          ...(typeof s.currentId === "string" || s.currentId === null ? { currentId: s.currentId } : {}),
          ...(typeof s.currentTitle === "string" || s.currentTitle === null ? { currentTitle: s.currentTitle } : {}),
        };
        // Update visible header immediately, debounce the DB write.
        setCourse((cur) => cur && { ...cur, progress: { ...cur.progress, ...next } });
        const pendingSave = getDraft();
        pendingSave.current = { ...pendingSave.current, ...next };
        if (!pendingSave.deleting) scheduleSave();
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [id, run, pushTheme, pushState, getDraft, scheduleSave]);

  useEffect(() => {
    const hide = () => void flushSave();
    const onVisibility = () => { if (document.visibilityState === "hidden") hide(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", hide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", hide);
      hide();
    };
  }, [flushSave]);

  const resetProgressOrRemoveCourse = async (action: "reset" | "remove") => {
    const remove = action === "remove";
    if (!course || course.id !== id || progressWrites.get(id)?.generation !== run) return;
    const initiator = reader.current;
    const pendingSave = getDraft();
    if (pendingSave.deleting) return;
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    // Pause the drain, keeping its guard and any failed in-flight payload until DELETE commits.
    let finish!: () => void;
    pendingSave.deleting = new Promise<void>((resolve) => { finish = resolve; });
    setBusy(true);
    try {
      await playerSaveControlRef.current?.cancelPendingSave();
      await pendingSave.writing;
      if (remove) await api.removeCourse(id);
      else await api.resetCourseProgress(id);
      // Invalidate every old frame and pre-DELETE GET before waking waiting readers.
      pendingSave.generation = ++nextGeneration;
      pendingSave.current = null;
    } catch (e) {
      playerSaveControlRef.current?.resumeSaving();
      if (pendingSave.current) scheduleSave();
      toast.error(t(remove ? "decks.courses.removeError" : "decks.courses.resetError"), { description: (e as Error).message });
      return;
    } finally {
      pendingSave.deleting = undefined;
      finish();
      setBusy(false);
      releaseProgress(id, pendingSave);
    }
    for (const refresh of pendingSave.readers) refresh(!remove || refresh !== initiator);
    if (remove) {
      toast.success(t("decks.courses.removedSuccess", { name: course.manifest.name }));
      if (initiator && reader.current === initiator) navigate("/courses");
    } else {
      toast.success(t("decks.course.progressReset"));
    }
  };

  const exportPkg = async () => {
    if (!course) return;
    try {
      const pkg = await api.exportCourse(course.id);
      download(`${course.id}.course.json`, pkg);
    } catch (e) {
      toast.error(t("decks.courses.exportError"), { description: (e as Error).message });
    }
  };

  if (error && !phone) {
    return (
      <div className="sx flex h-full min-h-0 flex-col bg-background">
        <SessionTop title="" back={t("shell.nav.courses")} backLabel={t("decks.course.backToCourses")} onBack={() => navigate("/courses")} />
        <div className="sx-end flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
          <h2>{t("decks.course.notAvailable")}</h2>
          <p role="alert">{error}</p>
          <div className="sx-end-actions">
            <button type="button" className="st-pri" onClick={() => navigate("/courses")}>{t("decks.course.backToCourses")}</button>
          </div>
        </div>
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex min-h-dvh flex-col bg-background px-5 pt-[calc(0.85rem+env(safe-area-inset-top))] pb-10">
        <div className="mb-10 flex items-center">
          <PhoneGlassButton label={t("decks.course.backToCourses")} data-phone-back="" onClick={() => navigate("/courses")}>
            <ChevronLeft className="size-[22px]" />
          </PhoneGlassButton>
        </div>
        <div className="m-glass-card rounded-[24px] p-6 text-center">
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-foreground">{t("decks.course.notAvailable")}</h1>
          <p className="mt-2 text-[14.5px] text-muted-foreground">{error}</p>
          <button
            type="button"
            onClick={() => {
              haptic("light");
              navigate("/courses");
            }}
            className="lib-primary mt-6 inline-flex h-12 w-full items-center justify-center rounded-[var(--et-r-md)] text-[15.5px] font-semibold"
          >
            {t("decks.course.backToCourses")}
          </button>
        </div>
      </div>
    );
  }

  if (course && isStructuredCourseManifest(course.manifest)) {
    return (
      <div className="sx flex h-full min-h-0 flex-col overflow-hidden bg-background phone:h-auto phone:min-h-dvh phone:overflow-visible" data-course-page={id}>
        <CourseV2Player
          course={course}
          manifest={course.manifest}
          initialLessonId={lesson}
          saveControlRef={playerSaveControlRef}
          onCourseUpdated={(updated) => setCourse(updated)}
          onResetProgress={() => resetProgressOrRemoveCourse("reset")}
          onExportCourse={exportPkg}
          onRequestRemove={() => setRemoving(true)}
          busy={busy}
        />
        <Dialog open={removing} onOpenChange={setRemoving}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("decks.courses.removeTitle", { name: course.manifest.name })}</DialogTitle>
              <DialogDescription>{t("decks.courses.removeBody")}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Action variant="ghost" onClick={() => setRemoving(false)}>{t("decks.common.cancel")}</Action>
              <Action variant="destructive" disabled={busy} onClick={() => void resetProgressOrRemoveCourse("remove")}>{t("decks.common.remove")}</Action>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  const totalLessons = course ? course.progress.totalCount || course.manifest.lessons?.length || 0 : 0;
  const doneLessons = course?.progress.doneCount ?? 0;
  const progressPct = totalLessons > 0 ? Math.min(100, Math.round((doneLessons / totalLessons) * 100)) : 0;
  const menu = course && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="st-ib"
          aria-label={t("decks.course.optionsAria")}
        >
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem disabled={busy} onSelect={() => void resetProgressOrRemoveCourse("reset")}>
          <RotateCcw className="size-4" /> {t("decks.courses.resetProgress")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void exportPkg()}>
          <Download className="size-4" /> {t("decks.courses.exportJson")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" disabled={busy} onSelect={() => setRemoving(true)}>
          <Trash2 className="size-4" /> {t("decks.course.removeCourse")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="sx flex h-full min-h-0 flex-col overflow-hidden bg-background phone:h-dvh" data-course-page={id}>
      {phone ? (
        <header className="relative z-10 shrink-0 bg-background/90 backdrop-blur-xl">
          <div className="flex items-center gap-3 px-4 pt-[calc(0.6rem+env(safe-area-inset-top))] pb-2.5">
            <PhoneGlassButton
              label={t("decks.course.backToCourses")}
              data-phone-back=""
              onClick={() => {
                haptic("light");
                setPhoneNavDir("pop");
                navigate("/courses");
              }}
            >
              <ChevronLeft className="size-[22px]" />
            </PhoneGlassButton>

            <div className="min-w-0 flex-1 text-center">
              {course ? (
                <>
                  <div className="flex items-center justify-center gap-1.5">
                    {course.manifest.icon && (
                      <span className="text-[15px] leading-none" aria-hidden="true">
                        {course.manifest.icon}
                      </span>
                    )}
                    <span className="truncate text-[15.5px] font-semibold tracking-[-0.015em] text-foreground">
                      {course.manifest.name}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11.5px] text-muted-foreground tabular">
                    {course.progress.currentTitle || courseProgressLabel(course)}
                  </div>
                </>
              ) : (
                <div className="mx-auto flex flex-col items-center gap-1.5">
                  <div className="m-shimmer h-4 w-32 rounded-[6px]" />
                  <div className="m-shimmer h-3 w-20 rounded-[6px]" />
                </div>
              )}
            </div>

            {course ? (
              <PhoneGlassButton
                label={t("decks.course.optionsAria")}
                onClick={() => {
                  haptic("light");
                  setMenuOpen(true);
                }}
              >
                <MoreHorizontal className="size-[19px]" />
              </PhoneGlassButton>
            ) : (
              <span className="size-11 shrink-0" aria-hidden="true" />
            )}
          </div>
          {/* Razor-thin live progress indicator along header edge */}
          <div className="h-[2px] w-full bg-border/35" aria-hidden="true">
            <div
              className="h-full bg-primary transition-[width] duration-300 ease-out"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </header>
      ) : (
        <SessionTop
          title={course?.manifest.name ?? t("decks.common.loading")}
          back={t("shell.nav.courses")}
          backLabel={t("decks.course.backToCourses")}
          onBack={() => navigate("/courses")}
          progress={!course || totalLessons > 0 ? doneLessons / Math.max(1, totalLessons) : null}
          meta={course && <span className="tabular">{courseProgressLabel(course)}</span>}
        >
          {menu}
        </SessionTop>
      )}
      <div className="relative min-h-0 flex-1 phone:pb-[env(safe-area-inset-bottom)]">
        {course && (!local || localHtml !== null) ? (
          <>
            {phone && !frameReady && (
              <div className="m-reveal pointer-events-none absolute inset-0 z-10 flex flex-col gap-5 bg-background px-5 pt-7" aria-hidden="true">
                <div className="m-shimmer h-3 w-28 rounded-[6px]" />
                <div className="flex flex-col gap-2.5">
                  <div className="m-shimmer h-7 w-[82%] rounded-[6px]" />
                  <div className="m-shimmer h-7 w-[58%] rounded-[6px]" />
                </div>
                <div className="flex gap-2">
                  <div className="m-shimmer h-7 w-20 rounded-[8px]" />
                  <div className="m-shimmer h-7 w-20 rounded-[8px]" />
                  <div className="m-shimmer h-7 w-24 rounded-[8px]" />
                </div>
                <div className="flex flex-col gap-2.5 pt-2">
                  <div className="m-shimmer h-4 w-full rounded-[6px]" />
                  <div className="m-shimmer h-4 w-[94%] rounded-[6px]" />
                  <div className="m-shimmer h-4 w-[86%] rounded-[6px]" />
                  <div className="m-shimmer h-4 w-[68%] rounded-[6px]" />
                </div>
                <div className="m-shimmer mt-2 h-40 w-full rounded-[12px]" />
              </div>
            )}
            <iframe
              key={`${course.id}:${course.hash}:${run}`}
              ref={frameRef}
              src={local ? undefined : api.courseFrameUrl(course.id)}
              srcDoc={local ? (localHtml ?? undefined) : undefined}
              title={course.manifest.name}
              sandbox="allow-scripts allow-pointer-lock"
              onLoad={() => {
                pushTheme();
                setFrameReady(true);
              }}
              className={
                phone
                  ? `block size-full border-0 bg-background transition-opacity duration-300 ${frameReady ? "opacity-100" : "opacity-0"}`
                  : "block size-full border-0 bg-background"
              }
            />
          </>
        ) : phone ? (
          <div className="m-reveal flex size-full flex-col gap-5 bg-background px-5 pt-7" aria-label={t("decks.course.loading")}>
            <div className="m-shimmer h-3 w-28 rounded-[6px]" />
            <div className="flex flex-col gap-2.5">
              <div className="m-shimmer h-7 w-[82%] rounded-[6px]" />
              <div className="m-shimmer h-7 w-[58%] rounded-[6px]" />
            </div>
            <div className="flex gap-2">
              <div className="m-shimmer h-7 w-20 rounded-[8px]" />
              <div className="m-shimmer h-7 w-20 rounded-[8px]" />
              <div className="m-shimmer h-7 w-24 rounded-[8px]" />
            </div>
            <div className="flex flex-col gap-2.5 pt-2">
              <div className="m-shimmer h-4 w-full rounded-[6px]" />
              <div className="m-shimmer h-4 w-[94%] rounded-[6px]" />
              <div className="m-shimmer h-4 w-[86%] rounded-[6px]" />
              <div className="m-shimmer h-4 w-[68%] rounded-[6px]" />
            </div>
            <div className="m-shimmer mt-2 h-40 w-full rounded-[12px]" />
          </div>
        ) : (
          <CourseSkeleton label={t("decks.course.loading")} />
        )}
      </div>

      {phone && course && (
        <ActionSheet
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          title={course.manifest.name}
          description={courseProgressLabel(course)}
          groups={[
            [
              { label: t("decks.courses.resetProgress"), icon: RotateCcw, disabled: busy, onClick: () => void resetProgressOrRemoveCourse("reset") },
              { label: t("decks.courses.exportJson"), icon: Download, onClick: () => void exportPkg() },
            ],
            [
              { label: t("decks.course.removeCourse"), icon: Trash2, tone: "danger", onClick: () => setRemoving(true) },
            ],
          ]}
        />
      )}

      <Dialog open={removing} onOpenChange={setRemoving}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("decks.courses.removeTitle", { name: course?.manifest.name ?? "" })}</DialogTitle>
            <DialogDescription>{t("decks.courses.removeBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Action variant="ghost" onClick={() => setRemoving(false)}>{t("decks.common.cancel")}</Action>
            <Action variant="destructive" disabled={busy} onClick={() => void resetProgressOrRemoveCourse("remove")}>{t("decks.common.remove")}</Action>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
