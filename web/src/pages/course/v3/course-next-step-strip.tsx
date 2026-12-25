// Calm Open Canvas "Next Best Step" daily launcher strip for `/courses`.
// Powered by `recommendNextBestStep` in `fire-engine.ts` across installed courses & live FSRS status.
import { useMemo } from "react";
import { ArrowRight, Compass, Play, RefreshCw, Sparkles } from "lucide-react";
import { isStructuredCourseManifest } from "@/lib/api/courses";
import type { CourseFsrsStatus, InstalledCourseInfo } from "@/lib/api/types/courses";
import { parseCourseState } from "../player-helpers";
import { InlineMathText } from "../widgets/math-label";
import { recommendNextBestStep } from "./fire-engine";
import type {
  CourseV3ProgressState,
  NextBestStepRecommendation,
  RecommendableCourse,
} from "./v3-types";
import "./guided-player.css";

export interface CourseNextStepStripProps {
  courses: readonly InstalledCourseInfo[];
  fsrsByCourse?: Record<string, CourseFsrsStatus | undefined>;
  onAction(recommendation: NextBestStepRecommendation): void;
  onViewMasteryMap(courseId: string): void;
}

export function CourseNextStepStrip({
  courses,
  fsrsByCourse,
  onAction,
  onViewMasteryMap,
}: CourseNextStepStripProps) {
  const recommendation = useMemo(() => {
    const recommendable: RecommendableCourse[] = [];
    const progressByCourse: Record<string, CourseV3ProgressState | undefined> = {};

    for (const c of courses) {
      if (!isStructuredCourseManifest(c.manifest)) continue;
      recommendable.push({
        id: c.id,
        manifest: c.manifest,
        lastOpened: c.lastOpened,
        updatedAt: c.updatedAt,
      });
      progressByCourse[c.id] = parseCourseState(c.progress.state);
    }

    if (recommendable.length === 0) return null;
    return recommendNextBestStep(recommendable, progressByCourse, fsrsByCourse);
  }, [courses, fsrsByCourse]);

  if (!recommendation) return null;

  const isDue = recommendation.kind === "fsrs-refresh";

  return (
    <section className="cv3-next-strip" aria-label="Recommended next step" data-next-step={recommendation.kind}>
      <div className="cv3-next-copy">
        <div className={`cv3-next-kicker${isDue ? " is-due" : ""}`}>
          {recommendation.kind === "fsrs-refresh" ? (
            <RefreshCw size={13} aria-hidden="true" />
          ) : recommendation.kind === "diagnostic-placement" ? (
            <Sparkles size={13} aria-hidden="true" />
          ) : (
            <Compass size={13} aria-hidden="true" />
          )}
          <span>
            {recommendation.kind === "fsrs-refresh"
              ? "Spaced repetition refresh"
              : recommendation.kind === "diagnostic-placement"
                ? "Placement check available"
                : recommendation.kind === "resume-beat"
                  ? "Pick up where you left off"
                  : "Next step"}
          </span>
        </div>
        <h2 className="cv3-next-title"><InlineMathText text={recommendation.title} /></h2>
        <p className="cv3-next-sub"><InlineMathText text={recommendation.subtitle} /></p>
      </div>

      <div className="cv3-next-actions">
        <button
          type="button"
          className="cv3-next-primary"
          onClick={() => onAction(recommendation)}
        >
          <Play size={13} className="fill-current" aria-hidden="true" />
          <span>{recommendation.actionLabel}</span>
        </button>
        <button
          type="button"
          className="cv3-next-link"
          onClick={() => onViewMasteryMap(recommendation.courseId)}
        >
          <span>Mastery map</span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
