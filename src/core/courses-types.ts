// Core types, constants, MIME helpers, and lightweight pure utilities for Etude courses (course/1 & course/2).
import { extname } from "node:path";

export const COURSE_ID = /^[a-z0-9][a-z0-9-]{1,63}$/;
export const COURSE_MEDIA_NAME = /^[a-zA-Z0-9._-]+$/;
export const MAX_COURSE_BYTES = 16 * 1024 * 1024;
export const MAX_COURSE_MEDIA_ASSET_BYTES = 8 * 1024 * 1024;
export const MAX_COURSE_MEDIA_TOTAL_BYTES = 32 * 1024 * 1024;
export const MAX_PROGRESS_BYTES = 512 * 1024;

export interface CourseLessonOutline {
  id: string;
  title: string;
  unit?: string;
  minutes?: number;
}

export interface CourseManifest {
  etude: "course/1";
  id: string;
  name: string;
  subtitle?: string;
  description?: string;
  author?: string;
  version: string;
  icon?: string;
  language?: string;
  tags?: string[];
  units?: string[];
  lessons?: CourseLessonOutline[];
  kit?: string;
}

export interface CourseVideoChapter {
  time: number;
  title: string;
  summary?: string;
}

export interface CourseMarkdownBlock {
  type: "markdown" | "explainer";
  id?: string;
  title?: string;
  body: string;
  [key: string]: unknown;
}

export interface CourseVideoBlock {
  type: "video";
  id?: string;
  title?: string;
  src: string;
  poster?: string;
  caption?: string;
  durationSeconds?: number;
  chapters?: CourseVideoChapter[];
  transcript?: string;
  [key: string]: unknown;
}

export interface CourseCalloutBlock {
  type: "callout";
  id?: string;
  variant?: "note" | "tip" | "warning" | "theorem" | "intuition" | "formula" | string;
  title?: string;
  body: string;
  [key: string]: unknown;
}

export interface CourseWidgetBlock {
  type: "widget";
  id?: string;
  widget: string;
  title?: string;
  caption?: string;
  config?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface CoursePracticeBlock {
  type: "practice" | "exercise" | "quiz";
  id?: string;
  title?: string;
  prompt?: string;
  kind?: "mcq" | "numeric" | "short" | "match" | "order" | string;
  options?: Array<string | { id?: string; label: string; explanation?: string }>;
  answer?: unknown;
  tolerance?: number;
  hint?: string;
  explanation?: string;
  questions?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface CourseGameBlock {
  type: "game" | "minigame";
  id?: string;
  game: string;
  title?: string;
  description?: string;
  config?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface CourseDeckBlock {
  type: "deck";
  id?: string;
  deckId: string;
  title?: string;
  description?: string;
  [key: string]: unknown;
}

export interface CourseFigureBlock {
  type: "image" | "figure";
  id?: string;
  src: string;
  alt?: string;
  caption?: string;
  [key: string]: unknown;
}

export interface CourseCustomBlock {
  type: string;
  id?: string;
  [key: string]: unknown;
}

export type CourseBlock =
  | CourseMarkdownBlock
  | CourseVideoBlock
  | CourseCalloutBlock
  | CourseWidgetBlock
  | CoursePracticeBlock
  | CourseGameBlock
  | CourseDeckBlock
  | CourseFigureBlock
  | CourseCustomBlock;

export interface CourseLesson {
  id: string;
  title: string;
  subtitle?: string;
  summary?: string;
  minutes?: number;
  objectives?: string[];
  deckId?: string;
  blocks: CourseBlock[];
}

export interface CourseUnit {
  id: string;
  number: number;
  title: string;
  summary: string;
  deckId?: string;
  lessons: CourseLesson[];
}

export interface CourseBundledDeckPack {
  etude: "pack/1";
  name?: string;
  decks: Array<{
    name: string;
    description?: string;
    instructions?: string;
    preset?: string | null;
    config?: Record<string, unknown>;
  }>;
  items: Array<{
    id: string;
    type: string;
    deck: string;
    fields: Record<string, unknown>;
    tags?: string[];
    source?: string;
    notes?: string;
  }>;
  types?: Array<Record<string, unknown>>;
  presets?: Array<Record<string, unknown>>;
  tags?: Array<string | { name: string; description?: string; instructions?: string }>;
}

export interface CourseBundledDeck {
  id: string;
  deckName: string;
  title: string;
  description: string;
  unitId?: string;
  tags?: string[];
  pack: CourseBundledDeckPack;
}

export interface CourseV2Manifest {
  etude: "course/2";
  id: string;
  name: string;
  subtitle?: string;
  description?: string;
  subject?: string;
  level?: string;
  author?: string;
  version: string;
  icon?: string;
  cover?: string;
  accent?: string;
  language?: string;
  tags?: string[];
  estimatedMinutes?: number;
  units: CourseUnit[];
  decks?: CourseBundledDeck[];
  lessons?: CourseLessonOutline[];
  kit?: string;
}

export type AnyCourseManifest = CourseManifest | CourseV2Manifest;

export interface CourseMediaAsset {
  name: string;
  mime: string;
  data: Uint8Array;
}

export interface CourseSerializedMedia {
  mime: string;
  base64: string;
}

export type CourseMediaMap = Record<string, CourseSerializedMedia>;

export interface CoursePackage {
  manifest: AnyCourseManifest;
  /** Self-contained HTML document (course/1); empty or omitted for course/2. */
  html?: string;
  /** Binary media assets (course/2), either raw bytes or serialized base64 map. */
  media?: CourseMediaAsset[] | CourseMediaMap;
}

export interface CourseProgress {
  state: Record<string, unknown>;
  doneCount: number;
  totalCount: number;
  minsLeft: number | null;
  currentId: string | null;
  currentTitle: string | null;
  updatedAt: string | null;
}

export interface InstalledCourse {
  id: string;
  manifest: AnyCourseManifest;
  hash: string;
  source: "local" | "market" | "bundled";
  installedAt: string;
  updatedAt: string;
  lastOpened: string | null;
  bytes: number;
  progress: CourseProgress;
}

export interface CourseDeckStatus {
  id: string;
  deckName: string;
  title: string;
  description: string;
  unitId?: string;
  itemCount: number;
  installed: boolean;
  existingCards: number;
  dueCount: number;
  newCount: number;
  learningCount: number;
  reviewCount: number;
  sampleCards: Array<{ front: string; type: string }>;
}

export interface CourseDeckInstallResult {
  deckName: string;
  installed: true;
  created: number;
  updated: number;
  unchanged: number;
  totalCards: number;
}

export const ALLOWED_COURSE_MEDIA_MIMES: ReadonlySet<string> = new Set([
  "image/webp",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/avif",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/ogg",
  "audio/wav",
  "audio/mp4",
  "audio/webm",
  "application/json",
  "text/plain",
  "text/vtt",
]);

const MEDIA_MIME_BY_EXT: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".txt": "text/plain",
  ".vtt": "text/vtt",
  ".json": "application/json",
  ".pdf": "application/pdf",
};

export function isCourseV2(manifest: AnyCourseManifest): manifest is CourseV2Manifest {
  return manifest.etude === "course/2";
}

export function isSafeCourseMediaName(name: string): boolean {
  return (
    typeof name === "string" &&
    name.length > 0 &&
    name.length <= 128 &&
    COURSE_MEDIA_NAME.test(name) &&
    name !== "." &&
    name !== ".." &&
    !name.startsWith(".") &&
    !name.includes("..")
  );
}

export function courseMediaMime(filename: string): string {
  return MEDIA_MIME_BY_EXT[extname(filename).toLowerCase()] ?? "application/octet-stream";
}

/** Derives a flat lesson outline list from a course/2 unit hierarchy. */
export function deriveCourseV2Lessons(manifest: Pick<CourseV2Manifest, "units">): CourseLessonOutline[] {
  const out: CourseLessonOutline[] = [];
  for (const unit of manifest.units ?? []) {
    const unitLabel = Number.isFinite(unit.number) ? `Unit ${unit.number} · ${unit.title}` : unit.title;
    for (const lesson of unit.lessons ?? []) {
      out.push({
        id: lesson.id,
        title: lesson.title,
        ...(unitLabel ? { unit: unitLabel } : {}),
        ...(typeof lesson.minutes === "number" && Number.isFinite(lesson.minutes) ? { minutes: lesson.minutes } : {}),
      });
    }
  }
  return out;
}

export function toUint8Array(data: unknown): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return new Uint8Array(0);
}

export const slugify = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
