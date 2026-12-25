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
  type CourseMediaAsset,
  type CoursePackage,
  type CourseV2Manifest,
  type InstalledCourse,
} from "./courses.ts";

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

interface BundledCourseEntry {
  id: string;
  fallback: Omit<BundledCourseSummary, "installed" | "available">;
  manifestUrl: URL;
  media: Record<string, URL>;
}

const REGISTRY: readonly BundledCourseEntry[] = [
  {
    id: "calculus-1",
    fallback: {
      id: "calculus-1",
      name: "Calculus I",
      subtitle: "Limits, Derivatives, and the Geometry of Accumulation",
      description:
        "A visual, first-principles course in single-variable calculus — from approaching the unreachable with limits to instantaneous rates of change, curve optimization, and the Fundamental Theorem of Calculus.",
      subject: "Mathematics",
      level: "University · First-Year",
      icon: "∫",
      accent: "#7db0b3",
      cover: "cover.webp",
      tags: ["calculus", "mathematics", "stem", "derivatives", "integrals"],
      estimatedMinutes: 97,
      unitCount: 4,
      lessonCount: 8,
      deckCount: 2,
      version: "1.0.0",
    },
    manifestUrl: new URL("../../examples/courses/calculus-1/course.json", import.meta.url),
    media: {
      "cover.webp": new URL("../../examples/courses/calculus-1/media/cover.webp", import.meta.url),
      "limits-approaching.mp4": new URL("../../examples/courses/calculus-1/media/limits-approaching.mp4", import.meta.url),
      "limits-approaching.webp": new URL("../../examples/courses/calculus-1/media/limits-approaching.webp", import.meta.url),
      "secant-to-tangent.mp4": new URL("../../examples/courses/calculus-1/media/secant-to-tangent.mp4", import.meta.url),
      "secant-to-tangent.webp": new URL("../../examples/courses/calculus-1/media/secant-to-tangent.webp", import.meta.url),
      "derivative-shape.mp4": new URL("../../examples/courses/calculus-1/media/derivative-shape.mp4", import.meta.url),
      "derivative-shape.webp": new URL("../../examples/courses/calculus-1/media/derivative-shape.webp", import.meta.url),
      "ftc-area-derivative.mp4": new URL("../../examples/courses/calculus-1/media/ftc-area-derivative.mp4", import.meta.url),
      "ftc-area-derivative.webp": new URL("../../examples/courses/calculus-1/media/ftc-area-derivative.webp", import.meta.url),
    },
  },
  {
    id: "high-school-chemistry",
    fallback: {
      id: "high-school-chemistry",
      name: "High School Chemistry",
      subtitle: "Atoms, Bonding, Reactions, and the Architecture of Matter",
      description:
        "From electron shells and chemical bonds to balancing reactions and pH neutralization, with animated visualizers, interactive labs, and quiz decks.",
      subject: "Chemistry",
      level: "High School · AP Prep",
      icon: "⚗",
      accent: "#8cb89f",
      cover: "cover.webp",
      tags: ["chemistry", "science", "stoichiometry", "acids-bases"],
      estimatedMinutes: 96,
      unitCount: 4,
      lessonCount: 8,
      deckCount: 2,
      version: "1.0.0",
    },
    manifestUrl: new URL("../../examples/courses/high-school-chemistry/course.json", import.meta.url),
    media: {
      "cover.webp": new URL("../../examples/courses/high-school-chemistry/media/cover.webp", import.meta.url),
      "bohr-atom-shells.mp4": new URL("../../examples/courses/high-school-chemistry/media/bohr-atom-shells.mp4", import.meta.url),
      "bohr-atom-shells.webp": new URL("../../examples/courses/high-school-chemistry/media/bohr-atom-shells.webp", import.meta.url),
      "ionic-vs-covalent.mp4": new URL("../../examples/courses/high-school-chemistry/media/ionic-vs-covalent.mp4", import.meta.url),
      "ionic-vs-covalent.webp": new URL("../../examples/courses/high-school-chemistry/media/ionic-vs-covalent.webp", import.meta.url),
      "balancing-stoichiometry.mp4": new URL("../../examples/courses/high-school-chemistry/media/balancing-stoichiometry.mp4", import.meta.url),
      "balancing-stoichiometry.webp": new URL("../../examples/courses/high-school-chemistry/media/balancing-stoichiometry.webp", import.meta.url),
      "ph-neutralization.mp4": new URL("../../examples/courses/high-school-chemistry/media/ph-neutralization.mp4", import.meta.url),
      "ph-neutralization.webp": new URL("../../examples/courses/high-school-chemistry/media/ph-neutralization.webp", import.meta.url),
    },
  },
  {
    id: "bc-mortgage-services-2026",
    fallback: {
      id: "bc-mortgage-services-2026",
      name: "BC Mortgage Services Mastery (2026)",
      subtitle: "21-chapter independent exam-prep course for BC Mortgage Services licensing under the October 13, 2026 MSA.",
      description:
        "A comprehensive 21-chapter independent mastery course covering BC law, the October 13, 2026 Mortgage Services Act, FINTRAC AML compliance, BC land title & foreclosure, financial statements, Canadian mortgage mathematics & HP 10bII+, OSFI B-20 underwriting, commercial DSCR/LTV, refinancing/VTB analysis, real estate appraisal, and end-to-end mortgage brokering. Not affiliated with UBC Sauder or BCFSA.",
      subject: "Finance & Real Estate Law",
      level: "Professional · Licensing Prep",
      icon: "⌂",
      accent: "#7db0b3",
      cover: "cover.webp",
      tags: ["mortgage", "british-columbia", "finance", "real-estate", "msa-2026", "exam-prep"],
      estimatedMinutes: 980,
      unitCount: 6,
      lessonCount: 21,
      deckCount: 6,
      version: "1.0.0",
    },
    manifestUrl: new URL("../../examples/courses/bc-mortgage-services/course.json", import.meta.url),
    media: {
      "cover.webp": new URL("../../examples/courses/bc-mortgage-services/media/cover.webp", import.meta.url),
      "mod1-law.webp": new URL("../../examples/courses/bc-mortgage-services/media/mod1-law.webp", import.meta.url),
      "mod2-property.webp": new URL("../../examples/courses/bc-mortgage-services/media/mod2-property.webp", import.meta.url),
      "mod3-statements.webp": new URL("../../examples/courses/bc-mortgage-services/media/mod3-statements.webp", import.meta.url),
      "mod4-finance.webp": new URL("../../examples/courses/bc-mortgage-services/media/mod4-finance.webp", import.meta.url),
      "mod5-underwriting.webp": new URL("../../examples/courses/bc-mortgage-services/media/mod5-underwriting.webp", import.meta.url),
      "mod6-appraisal.webp": new URL("../../examples/courses/bc-mortgage-services/media/mod6-appraisal.webp", import.meta.url),
      "manim-semi-annual-rate.mp4": new URL("../../examples/courses/bc-mortgage-services/media/manim-semi-annual-rate.mp4", import.meta.url),
      "manim-amortization-tipping.mp4": new URL("../../examples/courses/bc-mortgage-services/media/manim-amortization-tipping.mp4", import.meta.url),
      "manim-ltv-dscr-constraint.mp4": new URL("../../examples/courses/bc-mortgage-services/media/manim-ltv-dscr-constraint.mp4", import.meta.url),
      "manim-vtb-market-value.mp4": new URL("../../examples/courses/bc-mortgage-services/media/manim-vtb-market-value.mp4", import.meta.url),
    },
  },
];

export const BUNDLED_COURSE_IDS: readonly string[] = REGISTRY.map((r) => r.id);

async function readBundledOptional(url: URL): Promise<Uint8Array | null> {
  if (url.protocol === "file:") {
    const filePath = fileURLToPath(url);
    if (!existsSync(filePath)) return null;
    const buf = readFileSync(filePath);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const r = await fetch(url);
  if (r.status === 404) return null;
  if (!r.ok) throw new EtudeError(`couldn't load bundled course asset (${r.status})`, 502);
  return new Uint8Array(await r.arrayBuffer());
}

function readLocalManifestSync(entry: BundledCourseEntry): CourseV2Manifest | null {
  if (entry.manifestUrl.protocol !== "file:") return null;
  const filePath = fileURLToPath(entry.manifestUrl);
  if (!existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as CourseV2Manifest;
    return parsed?.etude === "course/2" ? parsed : null;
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
  let manifest: CourseV2Manifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(rawManifest)) as CourseV2Manifest;
  } catch (e) {
    throw new EtudeError(`bundled course "${id}" manifest is invalid JSON: ${(e as Error).message}`, 500);
  }
  if (manifest?.etude !== "course/2") {
    throw new EtudeError(`bundled course "${id}" must declare etude: "course/2"`, 500);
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
