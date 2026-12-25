// Web client course types — re-exported directly from the single canonical shared schema.
import type {
  CourseDeckStatus,
  CourseManifestInfo,
  CourseProgressInfo,
} from "../../../../../src/shared/courses-schema.ts";

export * from "../../../../../src/shared/courses-schema.ts";

export interface InstalledCourseInfo {
  id: string;
  manifest: CourseManifestInfo;
  hash: string;
  source: "local" | "market" | "bundled";
  installedAt: string;
  updatedAt: string;
  lastOpened: string | null;
  bytes: number;
  progress: CourseProgressInfo;
  decksStatus?: CourseDeckStatus[];
}

export interface CourseExportPackage {
  manifest: CourseManifestInfo;
  html: string;
  media?: Record<string, { mime: string; base64: string }>;
}
