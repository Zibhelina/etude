// Course cover components, metadata helpers, and Installed/Featured course cards for CoursesPage.
import { useEffect, useState, type ReactNode } from "react";
import {
  BookOpen,
  Check,
  Clock,
  Download,
  Layers,
  Loader2,
  MoreHorizontal,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { api } from "@/lib/api";
import { isStructuredCourseManifest } from "@/lib/api/courses";
import type { BundledCourseSummary, InstalledCourseInfo } from "@/lib/api/types/courses";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useEtudeSrc } from "@/lib/local-url";
import { CommandItem, CompactMenu } from "@/components/ui/workspace";
import { DropdownMenu, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { courseProgressLabel } from "@/components/library-courses";
import calculusCover from "../../../examples/courses/calculus-1/media/cover.webp";
import chemistryCover from "../../../examples/courses/high-school-chemistry/media/cover.webp";
import linearAlgebraCover from "../../../examples/courses/linear-algebra/media/cover.webp";
import algorithmsCover from "../../../examples/courses/algorithms/media/cover.webp";
import electromagnetismCover from "../../../examples/courses/electromagnetism/media/cover.webp";
import probabilityCover from "../../../examples/courses/probability/media/cover.webp";
import deepLearningCover from "../../../examples/courses/deep-learning/media/cover.webp";
import bcMortgageCover from "../../../examples/courses/bc-mortgage-services/media/cover.webp";
import operatingSystemsCover from "../../../examples/courses/operating-systems/media/cover.webp";
import computerNetworkingCover from "../../../examples/courses/computer-networking/media/cover.webp";
import distributedSystemsCover from "../../../examples/courses/distributed-systems/media/cover.webp";
import statisticalLearningCover from "../../../examples/courses/statistical-learning/media/cover.webp";
import cryptographyCover from "../../../examples/courses/cryptography/media/cover.webp";
import convexOptimizationCover from "../../../examples/courses/convex-optimization/media/cover.webp";
import discreteMathCover from "../../../examples/courses/discrete-math/media/cover.webp";
import thermalPhysicsCover from "../../../examples/courses/thermal-physics/media/cover.webp";
import neuroscienceCover from "../../../examples/courses/neuroscience/media/cover.webp";
import causalInferenceCover from "../../../examples/courses/causal-inference/media/cover.webp";
import microeconomicsGameTheoryCover from "../../../examples/courses/microeconomics-game-theory/media/cover.webp";
import organicChemistryCover from "../../../examples/courses/organic-chemistry/media/cover.webp";
import quantumMechanicsCover from "../../../examples/courses/quantum-mechanics/media/cover.webp";
import computerArchitectureCover from "../../../examples/courses/computer-architecture/media/cover.webp";
import molecularCellBiologyCover from "../../../examples/courses/molecular-cell-biology/media/cover.webp";
import musicTheoryHarmonyCover from "../../../examples/courses/music-theory-harmony/media/cover.webp";
import financialMarketsValuationCover from "../../../examples/courses/financial-markets-valuation/media/cover.webp";
import differentialEquationsCover from "../../../examples/courses/differential-equations/media/cover.webp";
import compilersInterpretersCover from "../../../examples/courses/compilers-interpreters/media/cover.webp";
import classicalMechanicsCover from "../../../examples/courses/classical-mechanics/media/cover.webp";
import macroeconomicsMonetaryPolicyCover from "../../../examples/courses/macroeconomics-monetary-policy/media/cover.webp";
import astrophysicsCosmologyCover from "../../../examples/courses/astrophysics-cosmology/media/cover.webp";
import informationTheoryCover from "../../../examples/courses/information-theory/media/cover.webp";
import controlTheoryRoboticsCover from "../../../examples/courses/control-theory-robotics/media/cover.webp";
import signalProcessingFourierCover from "../../../examples/courses/signal-processing-fourier/media/cover.webp";
import biochemistryMetabolismCover from "../../../examples/courses/biochemistry-metabolism/media/cover.webp";
import geneticsEvolutionaryBiologyCover from "../../../examples/courses/genetics-evolutionary-biology/media/cover.webp";
import realAnalysisTopologyCover from "../../../examples/courses/real-analysis-topology/media/cover.webp";
import specialGeneralRelativityCover from "../../../examples/courses/special-general-relativity/media/cover.webp";
import fluidMechanicsAerodynamicsCover from "../../../examples/courses/fluid-mechanics-aerodynamics/media/cover.webp";
import abstractAlgebraGaloisTheoryCover from "../../../examples/courses/abstract-algebra-galois-theory/media/cover.webp";
import numericalMethodsScientificComputingCover from "../../../examples/courses/numerical-methods-scientific-computing/media/cover.webp";
import complexAnalysisConformalGeometryCover from "../../../examples/courses/complex-analysis-conformal-geometry/media/cover.webp";
import inorganicCoordinationChemistryCover from "../../../examples/courses/inorganic-coordination-chemistry/media/cover.webp";
import solidStatePhysicsSemiconductorsCover from "../../../examples/courses/solid-state-physics-semiconductors/media/cover.webp";
import ecologyPopulationEcosystemDynamicsCover from "../../../examples/courses/ecology-population-ecosystem-dynamics/media/cover.webp";
import numberTheoryModularArithmeticCover from "../../../examples/courses/number-theory-modular-arithmetic/media/cover.webp";
import computerGraphicsRenderingGeometryCover from "../../../examples/courses/computer-graphics-rendering-geometry/media/cover.webp";

export const BUNDLED_COVERS: Record<string, string> = {
  "calculus-1": calculusCover,
  "high-school-chemistry": chemistryCover,
  "linear-algebra": linearAlgebraCover,
  algorithms: algorithmsCover,
  electromagnetism: electromagnetismCover,
  probability: probabilityCover,
  "deep-learning": deepLearningCover,
  "bc-mortgage-services-2026": bcMortgageCover,
  "operating-systems": operatingSystemsCover,
  "computer-networking": computerNetworkingCover,
  "distributed-systems": distributedSystemsCover,
  "statistical-learning": statisticalLearningCover,
  cryptography: cryptographyCover,
  "convex-optimization": convexOptimizationCover,
  "discrete-math": discreteMathCover,
  "thermal-physics": thermalPhysicsCover,
  neuroscience: neuroscienceCover,
  "causal-inference": causalInferenceCover,
  "microeconomics-game-theory": microeconomicsGameTheoryCover,
  "organic-chemistry": organicChemistryCover,
  "quantum-mechanics": quantumMechanicsCover,
  "computer-architecture": computerArchitectureCover,
  "molecular-cell-biology": molecularCellBiologyCover,
  "music-theory-harmony": musicTheoryHarmonyCover,
  "financial-markets-valuation": financialMarketsValuationCover,
  "differential-equations": differentialEquationsCover,
  "compilers-interpreters": compilersInterpretersCover,
  "classical-mechanics": classicalMechanicsCover,
  "macroeconomics-monetary-policy": macroeconomicsMonetaryPolicyCover,
  "astrophysics-cosmology": astrophysicsCosmologyCover,
  "information-theory": informationTheoryCover,
  "control-theory-robotics": controlTheoryRoboticsCover,
  "signal-processing-fourier": signalProcessingFourierCover,
  "biochemistry-metabolism": biochemistryMetabolismCover,
  "genetics-evolutionary-biology": geneticsEvolutionaryBiologyCover,
  "real-analysis-topology": realAnalysisTopologyCover,
  "special-general-relativity": specialGeneralRelativityCover,
  "fluid-mechanics-aerodynamics": fluidMechanicsAerodynamicsCover,
  "abstract-algebra-galois-theory": abstractAlgebraGaloisTheoryCover,
  "numerical-methods-scientific-computing": numericalMethodsScientificComputingCover,
  "complex-analysis-conformal-geometry": complexAnalysisConformalGeometryCover,
  "inorganic-coordination-chemistry": inorganicCoordinationChemistryCover,
  "solid-state-physics-semiconductors": solidStatePhysicsSemiconductorsCover,
  "ecology-population-ecosystem-dynamics": ecologyPopulationEcosystemDynamicsCover,
  "number-theory-modular-arithmetic": numberTheoryModularArithmeticCover,
  "computer-graphics-rendering-geometry": computerGraphicsRenderingGeometryCover,
};

export function courseSubject(c: InstalledCourseInfo): string | null {
  if (isStructuredCourseManifest(c.manifest) && c.manifest.subject?.trim()) {
    return c.manifest.subject.trim();
  }
  return null;
}

export function courseLevel(c: InstalledCourseInfo): string | null {
  if (isStructuredCourseManifest(c.manifest) && c.manifest.level?.trim()) {
    return c.manifest.level.trim();
  }
  return null;
}

export function courseLessonTotal(c: InstalledCourseInfo): number {
  if (c.progress.totalCount > 0) return c.progress.totalCount;
  if (isStructuredCourseManifest(c.manifest)) {
    return c.manifest.units.reduce((acc, u) => acc + u.lessons.length, 0);
  }
  return c.manifest.lessons?.length ?? 0;
}

export function courseDeckCount(c: InstalledCourseInfo): number {
  if (isStructuredCourseManifest(c.manifest)) return c.manifest.decks?.length ?? 0;
  return 0;
}

export function courseEstimatedMins(c: InstalledCourseInfo): number | null {
  if (typeof c.progress.minsLeft === "number" && c.progress.minsLeft > 0) return c.progress.minsLeft;
  if (isStructuredCourseManifest(c.manifest)) {
    if (typeof c.manifest.estimatedMinutes === "number" && c.manifest.estimatedMinutes > 0) {
      return c.manifest.estimatedMinutes;
    }
    const sum = c.manifest.units.reduce(
      (acc, u) => acc + u.lessons.reduce((la, l) => la + (l.minutes ?? 0), 0),
      0,
    );
    return sum > 0 ? sum : null;
  }
  return null;
}

export function formatCourseDuration(minutes: number, fmtNumber: (n: number) => string): string {
  if (minutes >= 120) {
    const halfHrs = Math.round((minutes / 60) * 2) / 2;
    const label = Number.isInteger(halfHrs) ? fmtNumber(halfHrs) : String(halfHrs);
    return `~${label} hrs`;
  }
  const rounded = Math.max(5, Math.round(minutes / 5) * 5);
  return `~${fmtNumber(rounded)} min`;
}

export function courseFallbackGlyph(icon: string | undefined, name: string | null | undefined): string {
  if (icon && icon.trim()) return icon.trim();
  const trimmed = (name ?? "").trim();
  return trimmed ? trimmed[0].toUpperCase() : "C";
}

export function InstalledCourseCover({
  course,
  menuTrigger,
}: {
  course: InstalledCourseInfo;
  menuTrigger: ReactNode;
}) {
  const v2 = isStructuredCourseManifest(course.manifest) ? course.manifest : null;
  const rawCoverUrl = v2?.cover ? api.courseMediaUrl(course.id, v2.cover) : null;
  const resolvedSrc = useEtudeSrc(rawCoverUrl);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [rawCoverUrl]);

  const hasCover = Boolean(resolvedSrc && !imgFailed);
  const subject = courseSubject(course);

  return (
    <div className="crs-cover">
      {hasCover ? (
        <>
          <img
            src={resolvedSrc}
            alt=""
            className="crs-cover-img"
            loading="lazy"
            onError={() => setImgFailed(true)}
          />
          <span className="crs-cover-dissolve" aria-hidden="true" />
        </>
      ) : (
        <div className="crs-cover-fallback" aria-hidden="true">
          <span className="crs-cover-glyph">{courseFallbackGlyph(course.manifest.icon, course.manifest.name)}</span>
        </div>
      )}
      <div className="crs-cover-top">
        {!subject && (
          <span className={`crs-cover-pill${hasCover ? "" : " is-fallback"}`}>
            {v2 ? "Interactive course" : "Course"}
          </span>
        )}
        {menuTrigger}
      </div>
    </div>
  );
}

export function BundledCourseCover({ item }: { item: BundledCourseSummary }) {
  const staticSrc = BUNDLED_COVERS[item.id];
  const [imgFailed, setImgFailed] = useState(false);
  const hasCover = Boolean(staticSrc && !imgFailed);

  return (
    <div className="crs-cover">
      {hasCover ? (
        <>
          <img
            src={staticSrc}
            alt=""
            className="crs-cover-img"
            loading="lazy"
            onError={() => setImgFailed(true)}
          />
          <span className="crs-cover-dissolve" aria-hidden="true" />
        </>
      ) : (
        <div className="crs-cover-fallback" aria-hidden="true">
          <span className="crs-cover-glyph">{courseFallbackGlyph(item.icon, item.name)}</span>
        </div>
      )}
      {!item.subject?.trim() && (
        <div className="crs-cover-top">
          <span className={`crs-cover-pill${hasCover ? "" : " is-fallback"}`}>Featured</span>
        </div>
      )}
    </div>
  );
}

export interface InstalledCourseCardProps {
  course: InstalledCourseInfo;
  phone: boolean;
  busy: boolean;
  onOpen(course: InstalledCourseInfo, target: "overview" | "resume" | "start"): void;
  onOpenPhoneSheet(course: InstalledCourseInfo): void;
  onResetProgress(course: InstalledCourseInfo): void;
  onExport(course: InstalledCourseInfo): void;
  onRequestRemove(course: InstalledCourseInfo): void;
}

export function InstalledCourseCard({
  course: c,
  phone,
  busy,
  onOpen,
  onOpenPhoneSheet,
  onResetProgress,
  onExport,
  onRequestRemove,
}: InstalledCourseCardProps) {
  const { t, fmtNumber } = useI18n();
  const v2 = isStructuredCourseManifest(c.manifest) ? c.manifest : null;
  const total = courseLessonTotal(c);
  const done = c.progress.doneCount;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  const completed = total > 0 && done >= total;
  const hasProgress = done > 0 || Boolean(c.progress.updatedAt);
  const decksCount = courseDeckCount(c);
  const mins = courseEstimatedMins(c);
  const subj = courseSubject(c);
  const level = courseLevel(c);
  const hasCover = Boolean(v2?.cover);

  const progressSummary =
    total > 0
      ? completed
        ? `${fmtNumber(total)} of ${fmtNumber(total)} lessons`
        : done > 0
          ? `${fmtNumber(done)} of ${fmtNumber(total)} lessons`
          : mins
            ? `${fmtNumber(total)} lessons · ${formatCourseDuration(mins, fmtNumber)}`
            : `${fmtNumber(total)} lessons`
      : courseProgressLabel(c);

  const ctaLabel = completed
    ? "Review course"
    : hasProgress
      ? "Continue"
      : "Start course";

  const menuButton = phone ? (
    <button
      type="button"
      className={`crs-cover-menu-btn${hasCover ? "" : " is-fallback"}`}
      aria-label={t("decks.courses.moreOptionsFor", { name: c.manifest.name })}
      onClick={(e) => {
        e.stopPropagation();
        haptic("light");
        onOpenPhoneSheet(c);
      }}
    >
      <MoreHorizontal size={16} />
    </button>
  ) : (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={`crs-cover-menu-btn${hasCover ? "" : " is-fallback"}`}
          aria-label={t("decks.courses.moreOptionsFor", { name: c.manifest.name })}
          onClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontal size={16} />
        </button>
      </DropdownMenuTrigger>
      <CompactMenu align="end" onClick={(e) => e.stopPropagation()}>
        <CommandItem icon={<Play size={15} />} onSelect={() => onOpen(c, "overview")}>
          {t("decks.courses.openCourse")}
        </CommandItem>
        {hasProgress && (
          <CommandItem
            icon={<RotateCcw size={15} />}
            disabled={busy}
            onSelect={() => onResetProgress(c)}
          >
            {t("decks.courses.resetProgress")}
          </CommandItem>
        )}
        <CommandItem icon={<Download size={15} />} onSelect={() => onExport(c)}>
          {t("decks.courses.exportJson")}
        </CommandItem>
        <DropdownMenuSeparator />
        <CommandItem
          icon={<Trash2 size={15} />}
          variant="destructive"
          disabled={busy}
          onSelect={() => onRequestRemove(c)}
        >
          {t("decks.common.remove")}
        </CommandItem>
      </CompactMenu>
    </DropdownMenu>
  );

  return (
    <article
      data-course-card={c.id}
      className="crs-card is-clickable"
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest("button,[role=menuitem]")) {
          onOpen(c, "overview");
        }
      }}
    >
      <InstalledCourseCover course={c} menuTrigger={menuButton} />
      <div className="crs-card-body">
        {(subj || level) && (
          <div className="crs-kicker">
            {subj && <span>{subj}</span>}
            {subj && level && <span aria-hidden="true">·</span>}
            {level && <span>{level}</span>}
          </div>
        )}
        <h3 className="crs-card-title">{c.manifest.name}</h3>
        {(c.manifest.subtitle || c.manifest.description) && (
          <p className="crs-card-sub">{c.manifest.subtitle || c.manifest.description}</p>
        )}

        <div className="crs-progress-block">
          <div
            className="crs-progress-track"
            role="progressbar"
            aria-label={c.manifest.name}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
          >
            <div className={`crs-progress-fill${completed ? " is-done" : ""}`} style={{ width: `${pct}%` }} />
          </div>
          <div className="crs-meta-row">
            <span className="crs-meta-left">
              {completed ? <Check size={13} aria-hidden="true" /> : <Clock size={13} aria-hidden="true" />}
              <span>{progressSummary}</span>
            </span>
            {decksCount > 0 && (
              <span className="crs-deck-badge">
                <Layers size={12} aria-hidden="true" />
                <span>
                  {fmtNumber(decksCount)} {decksCount === 1 ? "quiz deck" : "quiz decks"}
                </span>
              </span>
            )}
          </div>
        </div>

        <div className="crs-card-foot">
          <button
            type="button"
            className="crs-cta-primary"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(c, !v2 ? "overview" : completed ? "start" : hasProgress ? "resume" : "start");
            }}
          >
            <Play size={13} className="fill-current" aria-hidden="true" />
            <span>{ctaLabel}</span>
          </button>
          {v2 && (
            <button
              type="button"
              className="crs-cta-secondary"
              onClick={(e) => {
                e.stopPropagation();
                onOpen(c, "overview");
              }}
            >
              Overview
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export interface BundledCourseCardProps {
  item: BundledCourseSummary;
  busy: boolean;
  onInstall(item: BundledCourseSummary): void;
}

export function BundledCourseCard({ item, busy, onInstall }: BundledCourseCardProps) {
  const { fmtNumber } = useI18n();
  return (
    <article data-bundled-course={item.id} className="crs-card">
      <BundledCourseCover item={item} />
      <div className="crs-card-body">
        {(item.subject || item.level) && (
          <div className="crs-kicker">
            {item.subject && <span>{item.subject}</span>}
            {item.subject && item.level && <span aria-hidden="true">·</span>}
            {item.level && <span>{item.level}</span>}
          </div>
        )}
        <h3 className="crs-card-title">{item.name}</h3>
        {(item.subtitle || item.description) && (
          <p className="crs-card-sub">{item.subtitle || item.description}</p>
        )}
        <div className="crs-progress-block">
          <div className="crs-meta-row">
            <span className="crs-meta-left">
              <BookOpen size={13} aria-hidden="true" />
              <span>
                {fmtNumber(item.lessonCount)} lessons
                {item.estimatedMinutes > 0 ? ` · ${formatCourseDuration(item.estimatedMinutes, fmtNumber)}` : ""}
              </span>
            </span>
            {item.deckCount > 0 && (
              <span className="crs-deck-badge">
                <Layers size={12} aria-hidden="true" />
                <span>
                  {fmtNumber(item.deckCount)} {item.deckCount === 1 ? "quiz deck" : "quiz decks"}
                </span>
              </span>
            )}
          </div>
        </div>
        <div className="crs-card-foot">
          <button
            type="button"
            className="crs-cta-primary"
            disabled={busy}
            onClick={() => onInstall(item)}
          >
            {busy ? (
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <Plus size={14} aria-hidden="true" />
            )}
            <span>{busy ? "Adding…" : "Add Course"}</span>
          </button>
        </div>
      </div>
    </article>
  );
}
