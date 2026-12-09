// Courses section on the Library page (desktop and phone): header + installed courses with progress rings,
// play button and context/overflow menu.
import { useState } from "react";
import { Check, Download, GraduationCap, MoreHorizontal, Play, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, type InstalledCourseInfo } from "@/lib/api";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { fmtNumber, t, useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { download } from "@/components/type-editor/starter";
import { useRetainedValue } from "@/lib/motion-presence";

const enc = encodeURIComponent;

export function courseProgressLabel(c: InstalledCourseInfo): string {
  const { doneCount, totalCount, minsLeft } = c.progress;
  const total = totalCount || c.manifest.lessons?.length || 0;
  if (total > 0) {
    if (doneCount >= total) return t("decks.courses.completedLessons", { count: total, n: fmtNumber(total) });
    const progress =
      doneCount > 0
        ? t("decks.courses.doneOfTotal", { count: total, done: fmtNumber(doneCount), total: fmtNumber(total) })
        : t("decks.common.lessonsCount", { count: total, n: fmtNumber(total) });
    if (typeof minsLeft === "number" && minsLeft > 0) {
      return t("decks.courses.progressWithTime", { progress, mins: fmtNumber(minsLeft) });
    }
    return progress;
  }
  return c.progress.updatedAt ? t("decks.courses.inProgress") : t("decks.courses.interactiveCourse");
}

export function CourseBadge({ course, size = 46 }: { course: InstalledCourseInfo; size?: number }) {
  const total = course.progress.totalCount || course.manifest.lessons?.length || 0;
  const done = course.progress.doneCount;
  const ratio = total > 0 ? Math.min(1, done / total) : 0;
  const completed = total > 0 && done >= total;
  const r = 19;
  const circ = 2 * Math.PI * r;
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--et-tile-bg)] text-foreground"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg viewBox="0 0 44 44" className="absolute inset-0 size-full -rotate-90">
        <circle cx="22" cy="22" r={r} fill="none" stroke="var(--et-tile-border)" strokeWidth="2.5" />
        {ratio > 0 && (
          <circle
            cx="22"
            cy="22"
            r={r}
            fill="none"
            stroke="var(--primary)"
            strokeWidth="2.75"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={circ * (1 - ratio)}
          />
        )}
      </svg>
      {course.manifest.icon ? (
        <span className="relative text-[19px] leading-none">{course.manifest.icon}</span>
      ) : completed ? (
        <Check className="relative size-[18px] text-primary" strokeWidth={2.5} />
      ) : (
        <GraduationCap className="relative size-[18px] text-primary" />
      )}
    </span>
  );
}

export function CoursesSection({
  courses,
  phone = false,
  onChanged,
}: {
  courses: InstalledCourseInfo[];
  phone?: boolean;
  onChanged(): void;
}) {
  const { t: tr, fmtNumber: fn } = useI18n();
  const [removing, setRemoving] = useState<InstalledCourseInfo | null>(null);
  const shownRemoving = useRetainedValue(removing);
  const [busy, setBusy] = useState(false);

  if (!courses.length) return null;

  const totalLessons = courses.reduce((a, c) => a + (c.progress.totalCount || c.manifest.lessons?.length || 0), 0);
  const coursesTxt = tr("decks.common.coursesCount", { count: courses.length, n: fn(courses.length) });
  const aside =
    totalLessons > 0
      ? tr("decks.courses.summary", {
          courses: coursesTxt,
          lessons: tr("decks.common.lessonsCount", { count: totalLessons, n: fn(totalLessons) }),
        })
      : coursesTxt;

  const openCourse = (c: InstalledCourseInfo) => navigate(`/course?id=${enc(c.id)}`);

  const resetProgress = async (c: InstalledCourseInfo) => {
    setBusy(true);
    try {
      await api.resetCourseProgress(c.id);
      toast.success(tr("decks.courses.resetSuccess", { name: c.manifest.name }));
      onChanged();
    } catch (e) {
      toast.error(tr("decks.courses.resetError"), { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const exportPkg = async (c: InstalledCourseInfo) => {
    try {
      const pkg = await api.exportCourse(c.id);
      download(`${c.id}.course.json`, pkg);
    } catch (e) {
      toast.error(tr("decks.courses.exportError"), { description: (e as Error).message });
    }
  };

  const confirmRemove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await api.removeCourse(removing.id);
      toast.success(tr("decks.courses.removedSuccess", { name: removing.manifest.name }));
      setRemoving(null);
      onChanged();
    } catch (e) {
      toast.error(tr("decks.courses.removeError"), { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className={cn(phone ? "mx-5 mt-8" : "mt-10")} aria-label={tr("decks.courses.title")} data-loaded-fade data-courses-section>
        <div className="mb-2 flex items-baseline justify-between">
          <span className="score-kicker font-semibold">{tr("decks.courses.title")}</span>
          <span className="text-[13px] text-muted-foreground tabular">{aside}</span>
        </div>
        <div className={cn(phone ? "divide-y divide-border/60" : "relative")}>
          {courses.map((c) => {
            const subline = courseProgressLabel(c);
            const hasProgress = c.progress.doneCount > 0 || !!c.progress.updatedAt;
            const row = (
              <div
                data-course={c.id}
                className={cn(
                  "lib-row group relative flex cursor-pointer items-center gap-3 rounded-[16px] select-none transition-colors",
                  phone ? "min-h-[4.25rem] py-2.5" : "-mx-2.5 min-h-[4.25rem] px-2.5 py-2",
                )}
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest("button,[role=menuitem]")) openCourse(c);
                }}
              >
                <CourseBadge course={c} size={phone ? 42 : 46} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <button
                      type="button"
                      data-course-name
                      className="block max-w-full truncate text-left text-[15.5px] font-semibold hover:underline"
                      onClick={() => openCourse(c)}
                    >
                      {c.manifest.name}
                    </button>
                    {c.manifest.subtitle && !phone && (
                      <span className="truncate text-[12.5px] text-muted-foreground">{c.manifest.subtitle}</span>
                    )}
                  </div>
                  <div className="mt-[3px] flex items-center gap-2 text-[13px] text-muted-foreground tabular">
                    <span className="truncate">{subline}</span>
                  </div>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className={cn(
                        "flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-opacity hover:bg-accent hover:text-foreground",
                        !phone && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
                      )}
                      aria-label={tr("decks.courses.moreOptionsFor", { name: c.manifest.name })}
                    >
                      <MoreHorizontal className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem onSelect={() => openCourse(c)}>
                      <Play className="size-4" /> {tr("decks.courses.openCourse")}
                    </DropdownMenuItem>
                    {hasProgress && (
                      <DropdownMenuItem disabled={busy} onSelect={() => void resetProgress(c)}>
                        <RotateCcw className="size-4" /> {tr("decks.courses.resetProgress")}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onSelect={() => void exportPkg(c)}>
                      <Download className="size-4" /> {tr("decks.courses.exportJson")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" disabled={busy} onSelect={() => setRemoving(c)}>
                      <Trash2 className="size-4" /> {tr("decks.common.remove")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <button
                  type="button"
                  className="lib-play flex size-[38px] shrink-0 items-center justify-center rounded-full transition-[transform,background-color,color] active:scale-90"
                  onClick={() => openCourse(c)}
                  aria-label={tr("decks.courses.openAria", { name: c.manifest.name })}
                >
                  <Play className="size-3.5 translate-x-px fill-current" />
                </button>
              </div>
            );

            if (phone) return <div key={c.id}>{row}</div>;
            return (
              <ContextMenu key={c.id}>
                <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>
                <ContextMenuContent className="w-48">
                  <ContextMenuItem onSelect={() => openCourse(c)}>
                    <Play className="size-4" /> {tr("decks.courses.openCourse")}
                  </ContextMenuItem>
                  {hasProgress && (
                    <ContextMenuItem disabled={busy} onSelect={() => void resetProgress(c)}>
                      <RotateCcw className="size-4" /> {tr("decks.courses.resetProgress")}
                    </ContextMenuItem>
                  )}
                  <ContextMenuItem onSelect={() => void exportPkg(c)}>
                    <Download className="size-4" /> {tr("decks.courses.exportJson")}
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem variant="destructive" disabled={busy} onSelect={() => setRemoving(c)}>
                    <Trash2 className="size-4" /> {tr("decks.common.remove")}
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            );
          })}
        </div>
      </section>

      <Dialog open={Boolean(removing)} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("decks.courses.removeTitle", { name: shownRemoving?.manifest.name ?? "" })}</DialogTitle>
            <DialogDescription>
              {shownRemoving?.source === "market" ? tr("decks.courses.removeBodyMarket") : tr("decks.courses.removeBody")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRemoving(null)}>{tr("decks.common.cancel")}</Button>
            <Button variant="destructive" disabled={busy} onClick={() => void confirmRemove()}>{tr("decks.common.remove")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
