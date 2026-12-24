import type { CourseManifestInfo, CourseProgressInfo, InstalledCourseInfo } from "./types/courses";
import { call } from "./client";
import { withBase } from "@/lib/router";
import { apiToken } from "../transport";

export const coursesApi = {
  courses: () => call<{ courses: InstalledCourseInfo[] }>("GET", "/api/courses"),
  course: (id: string) => call<InstalledCourseInfo>("GET", `/api/courses/${encodeURIComponent(id)}`),
  importCourse: (payload: Record<string, unknown>) =>
    call<{ course: InstalledCourseInfo; status: "installed" | "updated" | "unchanged" }>("POST", "/api/courses/import", payload),
  exportCourse: (id: string) => call<{ manifest: CourseManifestInfo; html: string }>("GET", `/api/courses/${encodeURIComponent(id)}/export`),
  removeCourse: (id: string) => call<{ removed: string }>("DELETE", `/api/courses/${encodeURIComponent(id)}`),
  saveCourseProgress: (
    id: string,
    body: { state?: Record<string, unknown>; doneCount?: number; totalCount?: number; minsLeft?: number | null; currentId?: string | null; currentTitle?: string | null },
  ) => call<CourseProgressInfo>("PUT", `/api/courses/${encodeURIComponent(id)}/progress`, body),
  resetCourseProgress: (id: string) => call<{ reset: string }>("DELETE", `/api/courses/${encodeURIComponent(id)}/progress`),
  courseFrameUrl: (id: string) => withBase(`/frame-course/${encodeURIComponent(id)}${apiToken() ? `?token=${encodeURIComponent(apiToken()!)}` : ""}`),
};
