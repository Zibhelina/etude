// Core types, constants, MIME helpers, and lightweight pure utilities for Etude courses (course/1, course/2, and course/3).
import { extname } from "node:path";
import {
  deriveCourseLessons,
  type AnyCourseManifest,
  type CourseProgress,
  type CourseStructuredManifest,
} from "../shared/courses-schema.ts";

export * from "../shared/courses-schema.ts";

export const COURSE_ID = /^[a-z0-9][a-z0-9-]{1,63}$/;
export const COURSE_MEDIA_NAME = /^[a-zA-Z0-9._-]+$/;
export const MAX_COURSE_BYTES = 16 * 1024 * 1024;
export const MAX_COURSE_MEDIA_ASSET_BYTES = 8 * 1024 * 1024;
export const MAX_COURSE_MEDIA_TOTAL_BYTES = 32 * 1024 * 1024;
export const MAX_PROGRESS_BYTES = 512 * 1024;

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
  /** Self-contained HTML document (course/1); empty or omitted for course/2 and course/3. */
  html?: string;
  /** Binary media assets (course/2 and course/3), either raw bytes or serialized base64 map. */
  media?: CourseMediaAsset[] | CourseMediaMap;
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

/** Derives a flat lesson outline list from a course/2 or course/3 unit hierarchy. */
export function deriveCourseV2Lessons(manifest: Pick<CourseStructuredManifest, "units">) {
  return deriveCourseLessons(manifest);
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
