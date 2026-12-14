// Course player screen (`/course?id=<id>`): hosts an installed course inside a sandboxed iframe,
// pushes the active Etude theme (variables + color scheme) live without reloading, and persists
// course progress back to the collection's SQLite database.
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Download, MoreHorizontal, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, type InstalledCourseInfo } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { pageScheme, THEME_EVENT } from "@/lib/theme";
import { guardLocalSave } from "@/lib/local-save";
import { etudeFetch, isLocal } from "@/lib/transport";
import { Button } from "@/components/ui/button";
import { EtudeLoadingScreen } from "@/components/etude-logo-fold";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { download } from "@/components/type-editor/starter";
import { courseProgressLabel } from "@/components/library-courses";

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
  return html.replaceAll("%ETUDE_NONCE%", nonce);
}

// A lesson can finish saving after the reader returns to the library or reopens the course.
type ProgressPatch = Parameters<typeof api.saveCourseProgress>[1];
type ProgressDraft = { current: ProgressPatch | null; writing?: Promise<boolean>; discarded?: boolean; unguard?: () => void };
const progressWrites = new Map<string, ProgressDraft>();

function releaseProgress(id: string, draft: ProgressDraft) {
  if (progressWrites.get(id) !== draft) return;
  draft.unguard?.();
  progressWrites.delete(id);
}

export function CoursePage({ id }: { id: string }) {
  const { t } = useI18n();
  const [course, setCourse] = useState<InstalledCourseInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const local = isLocal();
  const [localHtml, setLocalHtml] = useState<string | null>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const courseRef = useRef<InstalledCourseInfo | null>(null);
  courseRef.current = course;
  const saveTimer = useRef<number | null>(null);
  const resettingRef = useRef(false);

  useEffect(() => {
    if (!id) {
      setError(t("decks.course.noneSelected"));
      return;
    }
    let live = true;
    setError(null);
    const previous = progressWrites.get(id)?.writing;
    (previous ? previous.then(() => api.course(id)) : api.course(id))
      .then((c) => live && setCourse({ ...c, progress: { ...c.progress, ...progressWrites.get(id)?.current } }))
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [id]);

  // Serverless mode: fetch the course HTML from the local worker and render via srcDoc with the page's CSP nonce.
  useEffect(() => {
    if (!local || !course) {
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
      .then((html) => {
        if (live) setLocalHtml(applyCourseNonce(html));
      })
      .catch((e) => {
        if (live) setError((e as Error).message || t("decks.course.loadError"));
      });
    return () => {
      live = false;
    };
  }, [local, course?.id, course?.hash, run]);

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
    if (pendingSave?.writing) return pendingSave.writing;
    if (!pendingSave?.current) return Promise.resolve(true);
    const drain = async () => {
      while (pendingSave.current) {
        const payload = pendingSave.current;
        pendingSave.current = null;
        try {
          const progress = await api.saveCourseProgress(id, payload);
          if (!pendingSave.current && !resettingRef.current) setCourse((cur) => cur && { ...cur, progress });
        } catch (error) {
          // A later summary may omit the lesson state carried by the failed save.
          if (!pendingSave.discarded) pendingSave.current = Object.assign({}, payload, pendingSave.current);
          toast.error(t("notes.view.saveError", { error: String(error instanceof Error ? error.message : error) }));
          return false;
        }
      }
      return true;
    };
    pendingSave.writing = drain().finally(() => {
      pendingSave.writing = undefined;
      if (!pendingSave.current) releaseProgress(id, pendingSave);
    });
    return pendingSave.writing;
  }, [id, t]);

  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.source !== frameRef.current?.contentWindow) return;
      const d = ev.data;
      if (!d || d.etudeCourse !== id) return;
      if (d.kind === "ready") {
        pushTheme();
        const saved = courseRef.current?.progress.state;
        if (saved && Object.keys(saved).length > 0) pushState(saved);
        return;
      }
      if (d.kind === "save" || d.kind === "progress") {
        if (resettingRef.current) return;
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
        const pendingSave: ProgressDraft = progressWrites.get(id) ?? { current: null };
        progressWrites.set(id, pendingSave);
        pendingSave.unguard ??= guardLocalSave(() => !!pendingSave.current || !!pendingSave.writing, flushSave);
        pendingSave.current = { ...(pendingSave.current ?? {}), ...next };
        if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => {
          saveTimer.current = null;
          void flushSave();
        }, 350);
      }
    };
    const hide = () => void flushSave();
    const onVisibility = () => { if (document.visibilityState === "hidden") hide(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", hide);
    window.addEventListener("message", onMsg);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("message", onMsg);
      hide();
    };
  }, [id, pushTheme, pushState, flushSave]);

  const resetProgress = async () => {
    if (!course) return;
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const pendingSave = progressWrites.get(course.id);
    if (pendingSave) {
      pendingSave.current = null;
      pendingSave.discarded = true;
      if (!pendingSave.writing) releaseProgress(course.id, pendingSave);
    }
    resettingRef.current = true;
    setBusy(true);
    try {
      await pendingSave?.writing;
      await api.resetCourseProgress(course.id);
      const fresh = await api.course(course.id);
      setCourse(fresh);
      setRun((r) => r + 1);
      toast.success(t("decks.course.progressReset"));
    } catch (e) {
      toast.error(t("decks.courses.resetError"), { description: (e as Error).message });
    } finally {
      resettingRef.current = false;
      setBusy(false);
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

  const removeCourse = async () => {
    if (!course) return;
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const pendingSave = progressWrites.get(course.id);
    if (pendingSave) {
      pendingSave.current = null;
      pendingSave.discarded = true;
      if (!pendingSave.writing) releaseProgress(course.id, pendingSave);
    }
    resettingRef.current = true;
    setBusy(true);
    try {
      await pendingSave?.writing;
      await api.removeCourse(course.id);
      toast.success(t("decks.courses.removedSuccess", { name: course.manifest.name }));
      navigate("/?library=1");
    } catch (e) {
      toast.error(t("decks.courses.removeError"), { description: (e as Error).message });
    } finally {
      resettingRef.current = false;
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-start gap-4 px-6 py-16">
        <h1 className="lib-title text-2xl font-semibold">{t("decks.course.notAvailable")}</h1>
        <p className="text-sm text-muted-foreground">{error}</p>
        <Button variant="outline" onClick={() => navigate("/?library=1")}>
          <ArrowLeft className="mr-1.5 size-4" /> {t("decks.course.backToLibrary")}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background phone:h-[calc(100dvh-var(--tabbar-h))]" data-course-page={id}>
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-[var(--et-hairline)] bg-[var(--et-glass-bg)] px-3 backdrop-blur-xl">
        <button
          type="button"
          onClick={() => navigate("/?library=1")}
          className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-foreground/85 transition-colors hover:bg-accent hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          <span>{t("decks.common.library")}</span>
        </button>
        <span className="text-border" aria-hidden>/</span>
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="truncate text-[14px] font-semibold text-foreground">{course?.manifest.name ?? t("decks.common.loading")}</span>
          {course?.manifest.subtitle && (
            <span className="hidden truncate text-[12.5px] text-muted-foreground sm:inline">{course.manifest.subtitle}</span>
          )}
        </div>
        {course && (
          <span className="hidden shrink-0 text-[12.5px] text-muted-foreground tabular md:inline">
            {courseProgressLabel(course)}
          </span>
        )}
        {course && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                aria-label={t("decks.course.optionsAria")}
              >
                <MoreHorizontal className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem disabled={busy} onSelect={() => void resetProgress()}>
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
        )}
      </header>
      <div className="relative min-h-0 flex-1">
        {course && (!local || localHtml !== null) ? (
          <iframe
            key={`${course.id}:${course.hash}:${run}`}
            ref={frameRef}
            src={local ? undefined : api.courseFrameUrl(course.id)}
            srcDoc={local ? (localHtml ?? undefined) : undefined}
            title={course.manifest.name}
            sandbox="allow-scripts allow-pointer-lock"
            onLoad={pushTheme}
            className="block size-full border-0 bg-background"
          />
        ) : (
          <EtudeLoadingScreen size={96} label={t("decks.course.loading")} className="size-full pb-10" />
        )}
      </div>

      <Dialog open={removing} onOpenChange={setRemoving}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("decks.courses.removeTitle", { name: course?.manifest.name ?? "" })}</DialogTitle>
            <DialogDescription>{t("decks.courses.removeBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRemoving(false)}>{t("decks.common.cancel")}</Button>
            <Button variant="destructive" disabled={busy} onClick={() => void removeCourse()}>{t("decks.common.remove")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
