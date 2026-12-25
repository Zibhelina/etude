// Bundled flagship showcase courses shipped in examples/courses/ (course/2 format).
// Static new URL(..., import.meta.url) entries allow Node to read from disk while Vite bundles
// them as lazy-fetched static assets in the Serverless Web Edition and Capacitor mobile apps.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { EtudeError } from "./errors.ts";
import type { Etude } from "./engine.ts";
import {
  courseMediaMime,
  coursesFor,
  deriveCourseV2Lessons,
  flattenLessonBlocks,
  isStructuredCourse,
  type CourseMediaAsset,
  type CoursePackage,
  type CourseStructuredManifest,
  type InstalledCourse,
} from "./courses.ts";
import { BUNDLED_CATALOG_1, type BundledCourseEntry } from "./bundled-courses-catalog-1.ts";
import { BUNDLED_CATALOG_2 } from "./bundled-courses-catalog-2.ts";
import { BUNDLED_CATALOG_3 } from "./bundled-courses-catalog-3.ts";
import { BUNDLED_CATALOG_4 } from "./bundled-courses-catalog-4.ts";
import { BUNDLED_CATALOG_5 } from "./bundled-courses-catalog-5.ts";
import { BUNDLED_CATALOG_6 } from "./bundled-courses-catalog-6.ts";
import { BUNDLED_CATALOG_7 } from "./bundled-courses-catalog-7.ts";
import { BUNDLED_CATALOG_8 } from "./bundled-courses-catalog-8.ts";
import { BUNDLED_CATALOG_9 } from "./bundled-courses-catalog-9.ts";
import { BUNDLED_CATALOG_10 } from "./bundled-courses-catalog-10.ts";

export interface BundledCourseSummary {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  subject: string;
  level: string;
  icon: string;
  accent: string;
  cover?: string;
  tags: string[];
  estimatedMinutes: number;
  unitCount: number;
  lessonCount: number;
  deckCount: number;
  version: string;
  installed: boolean;
  available: boolean;
}

const REGISTRY: readonly BundledCourseEntry[] = [
  ...BUNDLED_CATALOG_1,
  ...BUNDLED_CATALOG_2,
  ...BUNDLED_CATALOG_3,
  ...BUNDLED_CATALOG_4,
  ...BUNDLED_CATALOG_5,
  ...BUNDLED_CATALOG_6,
  ...BUNDLED_CATALOG_7,
  ...BUNDLED_CATALOG_8,
  ...BUNDLED_CATALOG_9,
  ...BUNDLED_CATALOG_10,
];

export const BUNDLED_COURSE_IDS: readonly string[] = REGISTRY.map((r) => r.id);

type BundledFetch = (input: URL) => Promise<Pick<Response, "ok" | "status" | "type" | "arrayBuffer">>;

export async function readBundledOptional(url: URL, fetchImpl: BundledFetch = fetch): Promise<Uint8Array | null> {
  if (url.protocol === "file:") {
    const filePath = fileURLToPath(url);
    if (!existsSync(filePath)) return null;
    const buf = readFileSync(filePath);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const r = await fetchImpl(url);
  if (r.status === 404) return null;
  // iOS Capacitor's WKURLSchemeHandler returns a plain URLResponse (not HTTPURLResponse) for media
  // extensions (.mp4, .mp3, .wav, ...), which WebKit exposes to fetch() as status 0 (ok === false)
  // even when the local bundle file loaded with its full body.
  if (
    r.status === 0 &&
    r.type !== "opaque" &&
    r.type !== "opaqueredirect" &&
    r.type !== "error" &&
    url.protocol !== "http:" &&
    url.protocol !== "https:"
  ) {
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.byteLength > 0) return bytes;
  }
  if (!r.ok) throw new EtudeError(`couldn't load bundled course asset (${r.status})`, 502);
  return new Uint8Array(await r.arrayBuffer());
}

function readLocalManifestSync(entry: BundledCourseEntry): CourseStructuredManifest | null {
  if (entry.manifestUrl.protocol !== "file:") return null;
  const filePath = fileURLToPath(entry.manifestUrl);
  if (!existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as CourseStructuredManifest;
    return parsed && isStructuredCourse(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Lists all bundled showcase courses and whether each is already installed in the collection. */
export function listBundledCourses(installedIds: ReadonlySet<string> = new Set()): BundledCourseSummary[] {
  return REGISTRY.map((entry) => {
    const local = readLocalManifestSync(entry);
    const available = entry.manifestUrl.protocol !== "file:" || local !== null;
    if (!local) {
      return {
        ...entry.fallback,
        installed: installedIds.has(entry.id),
        available,
      };
    }
    const derivedLessons = local.lessons?.length ? local.lessons : deriveCourseV2Lessons(local);
    const estimatedMinutes =
      typeof local.estimatedMinutes === "number"
        ? local.estimatedMinutes
        : derivedLessons.reduce((sum, l) => sum + (l.minutes ?? 0), 0) || entry.fallback.estimatedMinutes;
    return {
      id: local.id || entry.id,
      name: local.name || entry.fallback.name,
      subtitle: local.subtitle ?? entry.fallback.subtitle,
      description: local.description ?? entry.fallback.description,
      subject: local.subject ?? entry.fallback.subject,
      level: local.level ?? entry.fallback.level,
      icon: local.icon ?? entry.fallback.icon,
      accent: local.accent ?? entry.fallback.accent,
      ...(local.cover ? { cover: local.cover } : entry.fallback.cover ? { cover: entry.fallback.cover } : {}),
      tags: local.tags?.length ? local.tags : entry.fallback.tags,
      estimatedMinutes,
      unitCount: local.units?.length ?? entry.fallback.unitCount,
      lessonCount: derivedLessons.length || entry.fallback.lessonCount,
      deckCount: local.decks?.length ?? entry.fallback.deckCount,
      version: local.version || entry.fallback.version,
      installed: installedIds.has(entry.id),
      available: true,
    };
  });
}

/** Loads a bundled showcase course and all available media assets into a CoursePackage. */
export async function loadBundledCourse(id: string): Promise<CoursePackage> {
  const entry = REGISTRY.find((r) => r.id === id);
  if (!entry) throw new EtudeError(`unknown bundled course "${id}"`, 404);

  const rawManifest = await readBundledOptional(entry.manifestUrl);
  if (!rawManifest) {
    throw new EtudeError(`bundled course "${id}" assets are not present in this install`, 404);
  }
  let manifest: CourseStructuredManifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(rawManifest)) as CourseStructuredManifest;
  } catch (e) {
    throw new EtudeError(`bundled course "${id}" manifest is invalid JSON: ${(e as Error).message}`, 500);
  }
  if (!manifest || !isStructuredCourse(manifest)) {
    throw new EtudeError(`bundled course "${id}" must declare etude: "course/2" or "course/3"`, 500);
  }
  if (manifest.etude === "course/3") {
    manifest = {
      ...manifest,
      units: manifest.units.map((u) => ({
        ...u,
        lessons: u.lessons.map((l) => (Array.isArray(l.blocks) ? l : { ...l, blocks: flattenLessonBlocks(l) })),
      })),
    };
  }
  if (!manifest.lessons || manifest.lessons.length === 0) {
    manifest = { ...manifest, lessons: deriveCourseV2Lessons(manifest) };
  }

  const media: CourseMediaAsset[] = [];
  for (const [name, url] of Object.entries(entry.media)) {
    const data = await readBundledOptional(url);
    if (!data) continue;
    media.push({ name, mime: courseMediaMime(name), data });
  }

  return {
    manifest,
    html: "",
    ...(media.length ? { media } : {}),
  };
}

/** Installs one bundled showcase course into the collection. */
export async function installBundledCourse(
  e: Etude,
  id: string,
): Promise<{ course: InstalledCourse; status: "installed" | "updated" | "unchanged" }> {
  const pkg = await loadBundledCourse(id);
  return coursesFor(e).install(pkg, { source: "bundled" });
}

/** Installs all available bundled showcase courses into the collection. */
export async function installAllBundledCourses(e: Etude): Promise<InstalledCourse[]> {
  const installed: InstalledCourse[] = [];
  for (const entry of REGISTRY) {
    const res = await installBundledCourse(e, entry.id);
    installed.push(res.course);
  }
  return installed;
}
