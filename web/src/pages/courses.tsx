// Dedicated Courses Hub (`/courses`) — Desktop, Tablet, Phone, and Web Edition.
// Displays installed courses with 16:10 matte editorial covers, progress tracking, subject filters,
// search, file import (.course.json / .json / .html), and 1-click Featured starter courses.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  FolderDown,
  GraduationCap,
  Loader2,
  MoreHorizontal,
  Play,
  RotateCcw,
  Sparkles,
  Store,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { isStructuredCourseManifest } from "@/lib/api/courses";
import type { BundledCourseSummary, CourseFsrsStatus, InstalledCourseInfo } from "@/lib/api/types/courses";
import { announceDataChange } from "@/lib/agent-events";
import { DATA_EVENT } from "@/lib/agent";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useRetainedValue } from "@/lib/motion-presence";
import { usePhone } from "@/lib/phone";
import {
  getPhoneReturnTarget,
  setPhoneNavDir,
} from "@/lib/phone-nav";
import { isIOSApp } from "@/lib/platform";
import { navigate } from "@/lib/router";
import { useScreenRefresh } from "@/lib/screen-refresh";
import { SYNC_RECEIVED_EVENT } from "@/lib/sync";
import { Page } from "@/components/page";
import { Action, CommandItem, CompactMenu, PageTitle, SearchField } from "@/components/ui/workspace";
import { DropdownMenu, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ActionSheet, PhoneAskButton, PhoneIconButton, PhoneMenuButton, PhoneTitle } from "@/components/phone-shell";
import { PhoneSearch } from "@/components/phone-decks-sheets";
import { PhoneDecksTabs } from "@/components/phone-decks";
import { download } from "@/components/type-editor/starter";
import { courseProgressLabel } from "@/components/library-courses";
import {
  BundledCourseCard,
  InstalledCourseCard,
  courseLevel,
  courseSubject,
} from "./courses-cards";
import { CourseNextStepStrip } from "./course/v3/course-next-step-strip";
import type { NextBestStepRecommendation } from "./course/v3/v3-types";
import "./courses.css";

const enc = encodeURIComponent;

export function CoursesPage() {
  const { t, fmtNumber } = useI18n();
  const phone = usePhone();
  const [courses, setCourses] = useState<InstalledCourseInfo[] | null>(null);
  const [fsrsByCourse, setFsrsByCourse] = useState<Record<string, CourseFsrsStatus | undefined>>({});
  const [bundled, setBundled] = useState<BundledCourseSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [subject, setSubject] = useState<string>("all");
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [installingAll, setInstallingAll] = useState(false);
  const [importing, setImporting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<InstalledCourseInfo | null>(null);
  const shownRemoving = useRetainedValue(removing);
  const [sheetCourse, setSheetCourse] = useState<InstalledCourseInfo | null>(null);
  const inflightRef = useRef<Promise<void> | null>(null);
  const lastFetchedRef = useRef(0);

  const returnTarget = phone ? getPhoneReturnTarget("/courses") : null;

  const load = useCallback(() => {
    if (inflightRef.current) return inflightRef.current;
    const p = api
      .courses()
      .then((res) => {
        const list = res.courses ?? [];
        setCourses(list);
        setBundled(res.bundled ?? []);
        setError(null);
        lastFetchedRef.current = Date.now();
        const structured = list.filter((c) => isStructuredCourseManifest(c.manifest));
        if (structured.length > 0) {
          void Promise.all(
            structured.map(async (c) => {
              try {
                const st = await api.courseFsrsStatus(c.id);
                return [c.id, st] as const;
              } catch {
                return [c.id, undefined] as const;
              }
            }),
          ).then((entries) => {
            const map: Record<string, CourseFsrsStatus | undefined> = {};
            for (const [id, st] of entries) map[id] = st;
            setFsrsByCourse(map);
          });
        } else {
          setFsrsByCourse({});
        }
      })
      .catch((e) => {
        setError((e as Error).message || t("decks.course.loadError"));
        setCourses((prev) => prev ?? []);
      })
      .finally(() => {
        if (inflightRef.current === p) inflightRef.current = null;
      });
    inflightRef.current = p;
    return p;
  }, [t]);

  useScreenRefresh(load);

  useEffect(() => {
    void load();
    const onFocus = () => {
      if (Date.now() - lastFetchedRef.current < 4_000) return;
      void load();
    };
    const onExternal = () => void load();
    window.addEventListener("focus", onFocus);
    window.addEventListener(SYNC_RECEIVED_EVENT, onExternal);
    window.addEventListener(DATA_EVENT, onExternal);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(SYNC_RECEIVED_EVENT, onExternal);
      window.removeEventListener(DATA_EVENT, onExternal);
    };
  }, [load]);

  const installedList = courses ?? [];
  const uninstalledBundled = useMemo(
    () => bundled.filter((b) => !b.installed && b.available),
    [bundled],
  );

  const hasCatalog = uninstalledBundled.length > 0;

  // Dynamic subject filter chips: live inside Featured Courses when the catalog is present,
  // or filter installed courses when all bundled courses are already installed.
  const subjects = useMemo(() => {
    const counts = new Map<string, number>();
    if (hasCatalog) {
      for (const b of uninstalledBundled) {
        if (b.subject?.trim()) {
          const s = b.subject.trim();
          counts.set(s, (counts.get(s) ?? 0) + 1);
        }
      }
    } else {
      for (const c of installedList) {
        const s = courseSubject(c);
        if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [hasCatalog, installedList, uninstalledBundled]);

  useEffect(() => {
    if (subject !== "all" && !subjects.some(([s]) => s === subject)) {
      setSubject("all");
    }
  }, [subject, subjects]);

  const q = query.trim().toLowerCase();

  const filteredInstalled = useMemo(() => {
    return installedList.filter((c) => {
      const subj = courseSubject(c);
      if (!hasCatalog && subject !== "all" && subj !== subject) return false;
      if (!q) return true;
      const hay = [
        c.manifest.name,
        c.manifest.subtitle ?? "",
        c.manifest.description ?? "",
        subj ?? "",
        courseLevel(c) ?? "",
        ...(c.manifest.tags ?? []),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [hasCatalog, installedList, subject, q]);

  const filteredBundled = useMemo(() => {
    return uninstalledBundled.filter((b) => {
      if (subject !== "all" && b.subject?.trim() !== subject) return false;
      if (!q) return true;
      const hay = [b.name, b.subtitle, b.description, b.subject, b.level, ...(b.tags ?? [])]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [uninstalledBundled, subject, q]);

  const openCourse = (c: InstalledCourseInfo, target: "overview" | "resume" | "start" = "overview") => {
    if (phone) {
      haptic("light");
      setPhoneNavDir("push");
    }
    let lessonId: string | null = null;
    if (target !== "overview" && isStructuredCourseManifest(c.manifest)) {
      let firstId: string | null = null;
      for (const u of c.manifest.units) {
        if (u.lessons[0]?.id) {
          firstId = u.lessons[0].id;
          break;
        }
      }
      lessonId = target === "resume" ? (c.progress.currentId || firstId) : firstId;
    }
    const lessonParam = lessonId ? `&lesson=${enc(lessonId)}` : "";
    navigate(`/course?id=${enc(c.id)}${lessonParam}`);
  };

  const handleNextBestStep = (rec: NextBestStepRecommendation) => {
    if (phone) {
      haptic("light");
      setPhoneNavDir("push");
    }
    if (rec.kind === "diagnostic-placement") {
      navigate(`/course?id=${enc(rec.courseId)}&diagnostic=1`);
      return;
    }
    if (rec.lessonId) {
      navigate(`/course?id=${enc(rec.courseId)}&lesson=${enc(rec.lessonId)}`);
      return;
    }
    navigate(`/course?id=${enc(rec.courseId)}&tab=map`);
  };

  const handleViewMasteryMap = (courseId: string) => {
    if (phone) {
      haptic("light");
      setPhoneNavDir("push");
    }
    navigate(`/course?id=${enc(courseId)}&tab=map`);
  };

  const handleImportCourse = () => {
    const input = document.createElement("input");
    input.type = "file";
    const ios =
      isIOSApp() ||
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (!ios) input.accept = ".course.json,.json,.html,.htm,application/json,text/html";
    input.multiple = true;
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      if (!files.length) return;
      setImporting(true);
      let importedCount = 0;
      let lastImported: InstalledCourseInfo | null = null;
      try {
        for (const file of files) {
          try {
            const text = await file.text();
            const isHtml = /\.html?$/i.test(file.name) || text.trimStart().startsWith("<");
            let payload: Record<string, unknown>;
            if (isHtml) {
              payload = { html: text, filename: file.name };
            } else {
              const parsed = JSON.parse(text) as unknown;
              if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                throw new Error("Expected a valid course JSON package.");
              }
              payload = parsed as Record<string, unknown>;
            }
            const res = await api.importCourse(payload);
            importedCount++;
            lastImported = res.course;
          } catch (e) {
            toast.error(`Couldn’t import ${file.name}`, {
              description: (e as Error).message,
            });
          }
        }
        if (importedCount > 0) {
          announceDataChange();
          await load();
          if (phone) haptic("success");
          const label =
            importedCount === 1 && lastImported
              ? `Added ${lastImported.manifest.name}`
              : `Imported ${fmtNumber(importedCount)} courses`;
          toast.success(
            label,
            lastImported
              ? {
                  action: {
                    label: t("decks.courses.openCourse"),
                    onClick: () => openCourse(lastImported!),
                  },
                }
              : undefined,
          );
        }
      } finally {
        setImporting(false);
      }
    };
    input.click();
  };

  const handleInstallBundled = async (item: BundledCourseSummary) => {
    if (installingId || installingAll) return;
    if (phone) haptic("medium");
    setInstallingId(item.id);
    try {
      const res = await api.installBundledCourse(item.id);
      announceDataChange();
      await load();
      if (phone) haptic("success");
      const added = res.installed[0];
      toast.success(
        `Added ${item.name}`,
        added
          ? {
              action: {
                label: t("decks.courses.openCourse"),
                onClick: () => openCourse(added),
              },
            }
          : undefined,
      );
    } catch (e) {
      if (phone) haptic("error");
      toast.error(`Couldn’t add ${item.name}`, { description: (e as Error).message });
    } finally {
      setInstallingId(null);
    }
  };

  const handleInstallAllBundled = async () => {
    if (installingAll || installingId) return;
    if (phone) haptic("medium");
    setInstallingAll(true);
    try {
      const res = await api.installBundledCourse({ all: true });
      announceDataChange();
      await load();
      if (phone) haptic("success");
      toast.success(
        res.installed.length === 1
          ? `Added ${res.installed[0].manifest.name}`
          : `Added ${fmtNumber(res.installed.length)} featured courses`,
      );
    } catch (e) {
      if (phone) haptic("error");
      toast.error("Couldn’t add featured courses", { description: (e as Error).message });
    } finally {
      setInstallingAll(false);
    }
  };

  const handleResetProgress = async (c: InstalledCourseInfo) => {
    setBusyId(c.id);
    try {
      await api.resetCourseProgress(c.id);
      toast.success(t("decks.courses.resetSuccess", { name: c.manifest.name }));
      await load();
    } catch (e) {
      toast.error(t("decks.courses.resetError"), { description: (e as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const handleExport = async (c: InstalledCourseInfo) => {
    try {
      const pkg = await api.exportCourse(c.id);
      download(`${c.id}.course.json`, pkg);
    } catch (e) {
      toast.error(t("decks.courses.exportError"), { description: (e as Error).message });
    }
  };

  const confirmRemove = async () => {
    if (!removing) return;
    setBusyId(removing.id);
    try {
      await api.removeCourse(removing.id);
      announceDataChange();
      toast.success(t("decks.courses.removedSuccess", { name: removing.manifest.name }));
      setRemoving(null);
      await load();
    } catch (e) {
      toast.error(t("decks.courses.removeError"), { description: (e as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const showHeaderSubjectChips = !hasCatalog && subjects.length > 1;
  const showCatalogSubjectChips = hasCatalog && subjects.length > 1;

  const subjectChips = subjects.length > 1 && (
    <div className="crs-chips" role="group" aria-label="Filter by subject">
      <button
        type="button"
        className="crs-chip"
        aria-pressed={subject === "all"}
        onClick={() => {
          if (phone) haptic("selection");
          setSubject("all");
        }}
      >
        <span>{t("decks.common.all")}</span>
      </button>
      {subjects.map(([subj, count]) => (
        <button
          key={subj}
          type="button"
          className="crs-chip"
          aria-pressed={subject === subj}
          onClick={() => {
            if (phone) haptic("selection");
            setSubject(subj);
          }}
        >
          <span>{subj}</span>
          <span className="crs-chip-count">{fmtNumber(count)}</span>
        </button>
      ))}
    </div>
  );

  const loadingSkeleton = (
    <div className="crs-grid" role="status" aria-busy="true" aria-label={t("decks.common.loading")}>
      {[0, 1].map((i) => (
        <div key={i} className="crs-sk-card">
          <div className="et-shimmer crs-sk-cover" />
          <div className="crs-sk-body">
            <span className="et-shimmer crs-sk-line" style={{ width: "36%", height: 11 }} />
            <span className="et-shimmer crs-sk-line" style={{ width: "68%", height: 20 }} />
            <span className="et-shimmer crs-sk-line" style={{ width: "88%", height: 13 }} />
            <span className="et-shimmer crs-sk-line" style={{ width: "100%", height: 36, marginTop: 8 }} />
          </div>
        </div>
      ))}
    </div>
  );

  const mainContent = (
    <>
      {courses === null && loadingSkeleton}

      {courses !== null && error && installedList.length === 0 && (
        <div className="crs-no-match" role="alert">
          <p>{error}</p>
          <div className="mt-3 flex justify-center">
            <Action variant="outline" onClick={() => void load()}>
              Try again
            </Action>
          </div>
        </div>
      )}

      {courses !== null && installedList.length === 0 && !q && subject === "all" && (
        <div className="crs-empty-hero">
          <div className="crs-empty-copy">
            <span className="crs-empty-icon" aria-hidden="true">
              <GraduationCap size={20} strokeWidth={1.8} />
            </span>
            <div>
              <h2>Structured courses, built for deep mastery</h2>
              <p>
                Learn step by step with animated visualizers, interactive labs, practice exercises, and bundled flashcard decks.
              </p>
            </div>
          </div>
          <Action variant="outline" disabled={importing} onClick={handleImportCourse}>
            {importing ? <Loader2 size={14} className="animate-spin" /> : <FolderDown size={14} />}
            <span>Import course</span>
          </Action>
        </div>
      )}

      {courses !== null && installedList.length > 0 && !q && (hasCatalog || subject === "all") && (
        <CourseNextStepStrip
          courses={installedList}
          fsrsByCourse={fsrsByCourse}
          onAction={handleNextBestStep}
          onViewMasteryMap={handleViewMasteryMap}
        />
      )}

      {courses !== null && filteredInstalled.length > 0 && (
        <section className="crs-section" aria-label="Installed courses">
          {uninstalledBundled.length > 0 && (
            <div className="crs-section-head">
              <h2 className="crs-section-title">Your Courses</h2>
              <span className="text-xs text-muted-foreground tabular">
                {fmtNumber(filteredInstalled.length)}{" "}
                {filteredInstalled.length === 1 ? "course" : "courses"}
              </span>
            </div>
          )}
          <div className="crs-grid">
            {filteredInstalled.map((c) => (
              <InstalledCourseCard
                key={c.id}
                course={c}
                phone={phone}
                busy={busyId === c.id}
                onOpen={openCourse}
                onOpenPhoneSheet={setSheetCourse}
                onResetProgress={(course) => void handleResetProgress(course)}
                onExport={(course) => void handleExport(course)}
                onRequestRemove={setRemoving}
              />
            ))}
          </div>
        </section>
      )}

      {courses !== null && (filteredBundled.length > 0 || (hasCatalog && subject !== "all")) && (
        <section className="crs-section" aria-label="Featured courses">
          <div className="crs-section-head">
            <div>
              <h2 className="crs-section-title">Featured Courses</h2>
              <p className="crs-section-sub">
                Ready-to-study interactive courses with videos, labs, and spaced-repetition quiz decks.
              </p>
            </div>
            {filteredBundled.length > 1 && (
              <Action
                variant="outline"
                disabled={installingAll || Boolean(installingId)}
                onClick={() => void handleInstallAllBundled()}
              >
                {installingAll ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                <span>Add All</span>
              </Action>
            )}
          </div>
          {showCatalogSubjectChips && subjectChips}
          {filteredBundled.length > 0 ? (
            <div className="crs-grid">
              {filteredBundled.map((item) => (
                <BundledCourseCard
                  key={item.id}
                  item={item}
                  busy={installingAll || installingId === item.id}
                  onInstall={(b) => void handleInstallBundled(b)}
                />
              ))}
            </div>
          ) : (
            <div className="crs-no-match" role="status">
              No featured courses match your current filter.
              <div className="mt-3 flex justify-center">
                <Action
                  variant="outline"
                  onClick={() => {
                    setQuery("");
                    setSubject("all");
                  }}
                >
                  Clear filters
                </Action>
              </div>
            </div>
          )}
        </section>
      )}

      {courses !== null &&
        filteredInstalled.length === 0 &&
        filteredBundled.length === 0 &&
        (q || subject !== "all") && (
          <div className="crs-no-match" role="status">
            No courses match your current filter.
            <div className="mt-3 flex justify-center">
              <Action
                variant="outline"
                onClick={() => {
                  setQuery("");
                  setSubject("all");
                }}
              >
                Clear filters
              </Action>
            </div>
          </div>
        )}
    </>
  );

  const removeDialog = (
    <Dialog open={Boolean(removing)} onOpenChange={(open) => !open && setRemoving(null)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {t("decks.courses.removeTitle", { name: shownRemoving?.manifest.name ?? "" })}
          </DialogTitle>
          <DialogDescription>
            {shownRemoving?.source === "market"
              ? t("decks.courses.removeBodyMarket")
              : t("decks.courses.removeBody")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Action variant="ghost" onClick={() => setRemoving(null)}>
            {t("decks.common.cancel")}
          </Action>
          <Action variant="destructive" disabled={Boolean(busyId)} onClick={() => void confirmRemove()}>
            {t("decks.common.remove")}
          </Action>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  if (phone) {
    const sheetHasProgress = sheetCourse
      ? sheetCourse.progress.doneCount > 0 || Boolean(sheetCourse.progress.updatedAt)
      : false;
    return (
      <div className="crs-phone-root" data-courses-page>
        <PhoneTitle
          title={t("shell.nav.courses")}
          menu={<PhoneMenuButton className="-ml-2" />}
          actions={
            <>
              <PhoneIconButton
                label="Import course"
                className={importing ? "opacity-50" : undefined}
                onClick={() => {
                  if (!importing) handleImportCourse();
                }}
              >
                <FolderDown strokeWidth={1.85} />
              </PhoneIconButton>
              <PhoneAskButton />
            </>
          }
        />
        {!returnTarget && <PhoneDecksTabs active="courses" inset />}
        <div className="crs-phone-body">
          {(installedList.length > 0 || uninstalledBundled.length > 0) && (
            <PhoneSearch
              value={query}
              onChange={setQuery}
              label="Search courses"
              clearLabel="Clear search"
            />
          )}
          {showHeaderSubjectChips && subjectChips}
          {mainContent}
        </div>
        {sheetCourse && (
          <ActionSheet
            open={Boolean(sheetCourse)}
            onClose={() => setSheetCourse(null)}
            title={sheetCourse.manifest.name}
            description={courseProgressLabel(sheetCourse)}
            groups={[
              [
                {
                  label: t("decks.courses.openCourse"),
                  icon: Play,
                  onClick: () => {
                    const target = sheetCourse;
                    setSheetCourse(null);
                    openCourse(target, "overview");
                  },
                },
                ...(sheetHasProgress
                  ? [
                      {
                        label: t("decks.courses.resetProgress"),
                        icon: RotateCcw,
                        disabled: busyId === sheetCourse.id,
                        onClick: () => {
                          const target = sheetCourse;
                          setSheetCourse(null);
                          void handleResetProgress(target);
                        },
                      },
                    ]
                  : []),
                {
                  label: t("decks.courses.exportJson"),
                  icon: Download,
                  onClick: () => {
                    const target = sheetCourse;
                    setSheetCourse(null);
                    void handleExport(target);
                  },
                },
              ],
              [
                {
                  label: t("decks.common.remove"),
                  icon: Trash2,
                  tone: "danger",
                  onClick: () => {
                    const target = sheetCourse;
                    setSheetCourse(null);
                    setRemoving(target);
                  },
                },
              ],
            ]}
          />
        )}
        {removeDialog}
      </div>
    );
  }

  return (
    <Page wide className="ui-page crs-page" data-courses-page>
      <header className="crs-head">
        <div className="crs-head-row">
          <PageTitle>{t("shell.nav.courses")}</PageTitle>
          <div className="crs-head-actions">
            <SearchField
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.preventDefault();
                  setQuery("");
                }
              }}
              placeholder="Search courses…"
              aria-label="Search courses"
              containerClassName="crs-search"
              clear={query ? { label: "Clear search", run: () => setQuery("") } : undefined}
            />
            <Action variant="outline" disabled={importing} onClick={handleImportCourse}>
              {importing ? <Loader2 size={14} className="animate-spin" /> : <FolderDown size={14} />}
              <span>Import course</span>
            </Action>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Action variant="ghost" icon aria-label="More course options">
                  <MoreHorizontal size={16} />
                </Action>
              </DropdownMenuTrigger>
              <CompactMenu align="end">
                <CommandItem icon={<FolderDown size={15} />} onSelect={handleImportCourse}>
                  Import course file…
                </CommandItem>
                {uninstalledBundled.length > 0 && (
                  <CommandItem
                    icon={<Sparkles size={15} />}
                    disabled={installingAll}
                    onSelect={() => void handleInstallAllBundled()}
                  >
                    Add all featured courses
                  </CommandItem>
                )}
                <DropdownMenuSeparator />
                <CommandItem icon={<Store size={15} />} onSelect={() => navigate("/market")}>
                  Browse Market
                </CommandItem>
              </CompactMenu>
            </DropdownMenu>
          </div>
        </div>
        {showHeaderSubjectChips && subjectChips}
      </header>

      {mainContent}
      {removeDialog}
    </Page>
  );
}
