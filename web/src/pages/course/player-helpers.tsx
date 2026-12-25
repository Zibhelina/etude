// Shared types, progress-state helpers, icons, cover, and figure blocks for CourseV2Player (course/2 & course/3).
import { useEffect, useState, type MutableRefObject } from "react";
import {
  AlertTriangle,
  BookOpen,
  FlaskConical,
  Gamepad2,
  Info,
  Layers,
  Lightbulb,
  Sigma,
  Sparkles,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  CourseFigureBlock,
  CourseLesson,
  CourseStructuredManifest,
  CourseUnit,
  CourseV3Lesson,
  CourseV3ProgressState,
  CourseV3Unit,
  InstalledCourseInfo,
  SkillMasteryRecord,
} from "@/lib/api/types/courses";
import { useEtudeSrc } from "@/lib/local-url";
import { Markdown } from "@/components/markdown";
import { flattenLessonBlocks } from "./v3/auto-chunk";
import { parseCourseState, type ExerciseResult } from "./v3/course-state";
import { applyFireKnockdown, applyFireMasteryCredit } from "./v3/fire-engine";
import type { CourseSkillNode } from "./v3/v3-types";

export { parseCourseState, type ExerciseResult };

export type CourseV2ProgressState = CourseV3ProgressState;
export type StructuredLesson = CourseLesson | CourseV3Lesson;
export type StructuredUnit = CourseUnit | CourseV3Unit;

export interface FlatLesson {
  unit: StructuredUnit;
  lesson: StructuredLesson;
  index: number;
  unitIndex: number;
  lessonIndexInUnit: number;
}

export interface CoursePlayerSaveControl {
  cancelPendingSave(): Promise<void>;
  resumeSaving(): void;
}

export interface CourseV2PlayerProps {
  course: InstalledCourseInfo;
  manifest: CourseStructuredManifest;
  initialLessonId?: string | null;
  saveControlRef?: MutableRefObject<CoursePlayerSaveControl | null>;
  onCourseUpdated(course: InstalledCourseInfo): void;
  onResetProgress(): Promise<void>;
  onExportCourse(): Promise<void>;
  onRequestRemove(): void;
  busy?: boolean;
}

export const enc = encodeURIComponent;

export function applySkillsMastered(
  graph: readonly CourseSkillNode[],
  prevSkills: Record<string, SkillMasteryRecord> | undefined,
  skillIds: readonly string[] | undefined,
): Record<string, SkillMasteryRecord> | undefined {
  if (!skillIds?.length || graph.length === 0) return prevSkills;
  const nowIso = new Date().toISOString();
  let acc = prevSkills;
  for (const id of skillIds) {
    acc = applyFireMasteryCredit(graph, acc, id, nowIso);
  }
  return acc;
}

export function applySkillsMisconception(
  graph: readonly CourseSkillNode[],
  prevSkills: Record<string, SkillMasteryRecord> | undefined,
  skillIds: readonly string[] | undefined,
): Record<string, SkillMasteryRecord> | undefined {
  if (!skillIds?.length || graph.length === 0) return prevSkills;
  const nowIso = new Date().toISOString();
  let acc = prevSkills;
  for (const id of skillIds) {
    acc = applyFireKnockdown(graph, acc, id, undefined, nowIso);
  }
  return acc;
}

export function buildCourseProgressPayload(
  flatLessons: FlatLesson[],
  lessonMap: Map<string, FlatLesson>,
  next: CourseV3ProgressState,
) {
  const totalCount = flatLessons.length;
  let doneCount = 0;
  let minsLeft = 0;
  for (const entry of flatLessons) {
    if (next.completedLessons[entry.lesson.id]) {
      doneCount++;
    } else {
      minsLeft += entry.lesson.minutes ?? 10;
    }
  }
  const currentEntry = next.currentLessonId ? lessonMap.get(next.currentLessonId) : null;
  return {
    state: next as unknown as Record<string, unknown>,
    doneCount,
    totalCount,
    minsLeft: totalCount > 0 ? minsLeft : null,
    currentId: currentEntry?.lesson.id ?? null,
    currentTitle: currentEntry?.lesson.title ?? null,
  };
}

export function inferLessonKind(lesson: StructuredLesson): { label: string; kind: string } {
  const explicit = ((lesson as StructuredLesson & { kind?: string }).kind ?? "").trim().toLowerCase();
  if (explicit === "lab" || explicit === "interactive" || explicit === "interactive-lab") {
    return { label: "Interactive Lab", kind: "lab" };
  }
  if (explicit === "practice" || explicit === "exercise") {
    return { label: "Practice", kind: "practice" };
  }
  if (explicit === "game" || explicit === "minigame" || explicit === "mini-game") {
    return { label: "Mini-Game", kind: "game" };
  }
  if (explicit === "quiz" || explicit === "deck") {
    return { label: "Quiz", kind: "quiz" };
  }
  if (explicit === "explainer") {
    return { label: "Explainer", kind: "explainer" };
  }

  const types = new Set(flattenLessonBlocks(lesson).map((b) => b.type));
  if (types.has("game") || types.has("minigame")) return { label: "Mini-Game", kind: "game" };
  if (types.has("widget") || types.has("interactive-challenge")) return { label: "Interactive Lab", kind: "lab" };
  if (types.has("deck") && !types.has("video")) return { label: "Quiz", kind: "quiz" };
  if (types.has("drill") || types.has("exercise") || types.has("practice") || types.has("proof-builder")) {
    return { label: "Practice", kind: "practice" };
  }
  return { label: "Explainer", kind: "explainer" };
}

export function LessonKindIcon({ kind }: { kind: string }) {
  switch (kind) {
    case "lab":
      return <FlaskConical size={12} aria-hidden="true" />;
    case "game":
      return <Gamepad2 size={12} aria-hidden="true" />;
    case "quiz":
      return <Layers size={12} aria-hidden="true" />;
    case "practice":
      return <Sparkles size={12} aria-hidden="true" />;
    default:
      return <BookOpen size={12} aria-hidden="true" />;
  }
}

export function compactRailDeckTitle(title: string): string {
  const stripped = title.replace(/\s+quiz\s+deck$/i, "").trim();
  return stripped || title;
}

export function CalloutIcon({ variant }: { variant?: string }) {
  switch ((variant ?? "").toLowerCase()) {
    case "warning":
    case "caution":
      return <AlertTriangle size={15} aria-hidden="true" />;
    case "theorem":
    case "formula":
      return <Sigma size={15} aria-hidden="true" />;
    case "insight":
    case "intuition":
    case "tip":
      return <Lightbulb size={15} aria-hidden="true" />;
    default:
      return <Info size={15} aria-hidden="true" />;
  }
}

export function CourseHeroCover({
  courseId,
  manifest,
}: {
  courseId: string;
  manifest: CourseStructuredManifest;
}) {
  const rawUrl = manifest.cover ? api.courseMediaUrl(courseId, manifest.cover) : null;
  const resolved = useEtudeSrc(rawUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [rawUrl]);

  if (resolved && !failed) {
    return (
      <div className="cv2-hero-cover">
        <img src={resolved} alt="" onError={() => setFailed(true)} />
      </div>
    );
  }
  return (
    <div className="cv2-hero-cover" aria-hidden="true">
      <div className="cv2-hero-cover-fallback">
        {manifest.icon?.trim() || manifest.name.trim()[0]?.toUpperCase() || "C"}
      </div>
    </div>
  );
}

export function CourseFigureBlockView({ courseId, block }: { courseId: string; block: CourseFigureBlock }) {
  const raw =
    (typeof block.src === "string" && block.src.trim()) ||
    (typeof block.media === "string" && block.media.trim()) ||
    "";
  const isSafeExternal = /^https?:\/\/|^data:image\/(?:png|jpe?g|gif|webp|avif);/i.test(raw);
  const isUnsafeScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) && !isSafeExternal;
  const resolved = useEtudeSrc(isSafeExternal || isUnsafeScheme || !raw ? null : api.courseMediaUrl(courseId, raw));
  const src = isUnsafeScheme ? null : isSafeExternal ? raw : resolved;
  if (!src) return null;
  return (
    <figure className="cv2-figure">
      <img src={src} alt={block.alt ?? block.caption ?? ""} loading="lazy" decoding="async" />
      {block.caption && (
        <figcaption>
          <Markdown>{block.caption}</Markdown>
        </figcaption>
      )}
    </figure>
  );
}
