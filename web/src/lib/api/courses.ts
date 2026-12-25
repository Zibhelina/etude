import type {
  BundledCourseSummary,
  CourseDeckInstallResult,
  CourseDeckStatus,
  CourseExportPackage,
  CourseFsrsStatus,
  CourseManifestInfo,
  CourseMnemonicReviewResult,
  CourseProgressInfo,
  CourseStructuredManifest,
  CourseV2Manifest,
  CourseV3Manifest,
  InstalledCourseInfo,
} from "./types/courses";
import { call } from "./client";
import { withBase } from "@/lib/router";
import { apiToken } from "../transport";

export function isCourseV2Manifest(manifest: CourseManifestInfo): manifest is CourseV2Manifest {
  return manifest.etude === "course/2" || manifest.etude === "course/3";
}

export function isCourseV3Manifest(manifest: CourseManifestInfo): manifest is CourseV3Manifest {
  return manifest.etude === "course/3";
}

export function isStructuredCourseManifest(manifest: CourseManifestInfo): manifest is CourseStructuredManifest {
  return manifest.etude === "course/2" || manifest.etude === "course/3";
}

function tokenQuery(): string {
  const token = apiToken();
  return token ? `?token=${encodeURIComponent(token)}` : "";
}

export const coursesApi = {
  courses: () => call<{ courses: InstalledCourseInfo[]; bundled: BundledCourseSummary[] }>("GET", "/api/courses"),
  bundledCourses: () => call<{ bundled: BundledCourseSummary[] }>("GET", "/api/courses/bundled"),
  installBundledCourse: (target: string | { id: string } | { all: true }) =>
    call<{ installed: InstalledCourseInfo[]; status?: "installed" | "updated" | "unchanged" }>(
      "POST",
      "/api/courses/install-bundled",
      typeof target === "string" ? { id: target } : target,
    ),
  course: (id: string) => call<InstalledCourseInfo>("GET", `/api/courses/${encodeURIComponent(id)}`),
  courseDecks: (id: string) => call<{ decks: CourseDeckStatus[] }>("GET", `/api/courses/${encodeURIComponent(id)}/decks`),
  installCourseDeck: (id: string, deckId: string) =>
    call<CourseDeckInstallResult>(
      "POST",
      `/api/courses/${encodeURIComponent(id)}/decks/${encodeURIComponent(deckId)}/install`,
    ),
  reviewCourseMnemonic: (id: string, mnemonicId: string, rating: 1 | 2 | 3 | 4, durationMs?: number) =>
    call<CourseMnemonicReviewResult>(
      "POST",
      `/api/courses/${encodeURIComponent(id)}/mnemonics/${encodeURIComponent(mnemonicId)}/review`,
      durationMs !== undefined ? { rating, durationMs } : { rating },
    ),
  courseFsrsStatus: (id: string) =>
    call<CourseFsrsStatus>("GET", `/api/courses/${encodeURIComponent(id)}/fsrs-status`),
  importCourse: (payload: Record<string, unknown>) =>
    call<{ course: InstalledCourseInfo; status: "installed" | "updated" | "unchanged" }>("POST", "/api/courses/import", payload),
  exportCourse: (id: string) => call<CourseExportPackage>("GET", `/api/courses/${encodeURIComponent(id)}/export`),
  removeCourse: (id: string) => call<{ removed: string }>("DELETE", `/api/courses/${encodeURIComponent(id)}`),
  saveCourseProgress: (
    id: string,
    body: { state?: Record<string, unknown>; doneCount?: number; totalCount?: number; minsLeft?: number | null; currentId?: string | null; currentTitle?: string | null },
  ) => call<CourseProgressInfo>("PUT", `/api/courses/${encodeURIComponent(id)}/progress`, body),
  resetCourseProgress: (id: string) => call<{ reset: string }>("DELETE", `/api/courses/${encodeURIComponent(id)}/progress`),
  courseFrameUrl: (id: string) => withBase(`/frame-course/${encodeURIComponent(id)}${tokenQuery()}`),
  courseMediaUrl: (id: string, name: string, version?: string) => {
    const params: string[] = [];
    if (version) params.push(`v=${encodeURIComponent(version.slice(0, 12))}`);
    const token = apiToken();
    if (token) params.push(`token=${encodeURIComponent(token)}`);
    const qs = params.length ? `?${params.join("&")}` : "";
    return withBase(`/api/courses/${encodeURIComponent(id)}/media/${encodeURIComponent(name)}${qs}`);
  },
};
