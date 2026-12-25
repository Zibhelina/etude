// Shared types, progress-state helpers, icons, cover, and figure blocks for CourseV2Player.
import { useEffect, useState } from "react";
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
  CourseUnit,
  CourseV2Manifest,
  InstalledCourseInfo,
} from "@/lib/api/types/courses";
import { useEtudeSrc } from "@/lib/local-url";
import { Markdown } from "@/components/markdown";

export interface ExerciseResult {
  passed: boolean;
  attempts: number;
}

export interface CourseV2ProgressState {
  completedLessons: Record<string, boolean>;
  exercises: Record<string, ExerciseResult>;
  games: Record<string, number>;
  currentLessonId: string | null;
}

export interface FlatLesson {
  unit: CourseUnit;
  lesson: CourseLesson;
  index: number;
  unitIndex: number;
  lessonIndexInUnit: number;
}

export interface CourseV2PlayerProps {
  course: InstalledCourseInfo;
  manifest: CourseV2Manifest;
  initialLessonId?: string | null;
  onCourseUpdated(course: InstalledCourseInfo): void;
  onResetProgress(): Promise<void>;
  onExportCourse(): Promise<void>;
  onRequestRemove(): void;
  busy?: boolean;
}

export const enc = encodeURIComponent;

export function parseCourseState(raw: Record<string, unknown> | undefined | null): CourseV2ProgressState {
  const completedLessons: Record<string, boolean> = {};
  const exercises: Record<string, ExerciseResult> = {};
  const games: Record<string, number> = {};
  let currentLessonId: string | null = null;

  if (raw && typeof raw === "object") {
    const rawDone = raw.completedLessons;
    if (rawDone && typeof rawDone === "object" && !Array.isArray(rawDone)) {
      for (const [k, v] of Object.entries(rawDone as Record<string, unknown>)) {
        if (v === true) completedLessons[k] = true;
      }
    }
    const rawEx = raw.exercises;
    if (rawEx && typeof rawEx === "object" && !Array.isArray(rawEx)) {
      for (const [k, v] of Object.entries(rawEx as Record<string, unknown>)) {
        if (v && typeof v === "object") {
          const rec = v as Record<string, unknown>;
          exercises[k] = {
            passed: rec.passed === true,
            attempts: typeof rec.attempts === "number" && Number.isFinite(rec.attempts) ? rec.attempts : 0,
          };
        }
      }
    }
    const rawGames = raw.games;
    if (rawGames && typeof rawGames === "object" && !Array.isArray(rawGames)) {
      for (const [k, v] of Object.entries(rawGames as Record<string, unknown>)) {
        if (typeof v === "number" && Number.isFinite(v)) games[k] = v;
      }
    }
    if (typeof raw.currentLessonId === "string" && raw.currentLessonId.trim()) {
      currentLessonId = raw.currentLessonId.trim();
    }
  }

  return { completedLessons, exercises, games, currentLessonId };
}

export function buildCourseProgressPayload(
  flatLessons: FlatLesson[],
  lessonMap: Map<string, FlatLesson>,
  next: CourseV2ProgressState,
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

export function inferLessonKind(lesson: CourseLesson): { label: string; kind: string } {
  const explicit = ((lesson as CourseLesson & { kind?: string }).kind ?? "").trim().toLowerCase();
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

  const types = new Set(lesson.blocks.map((b) => b.type));
  if (types.has("game") || types.has("minigame")) return { label: "Mini-Game", kind: "game" };
  if (types.has("widget")) return { label: "Interactive Lab", kind: "lab" };
  if (types.has("deck") && !types.has("video")) return { label: "Quiz", kind: "quiz" };
  if (types.has("exercise") || types.has("practice")) return { label: "Practice", kind: "practice" };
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

export function CourseHeroCover({ courseId, manifest }: { courseId: string; manifest: CourseV2Manifest }) {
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
