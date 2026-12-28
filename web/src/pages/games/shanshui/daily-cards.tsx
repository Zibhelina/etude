// What the daily path shows between steps: a finished step with the way on, a failed one with ways out, and the day's end.

import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { MODE_HANZI, fill, gloss, type Copy } from "./copy";
import { nextStepOf, reviewsOn, stepOf, type DailyRun } from "./daily-progress";
import { calculateStars, type ShanshuiSession } from "./engine";
import { Stars } from "./entry-screen";
import { progressOf, starsOf, type ActionResult } from "./mode-panels";
import { dailyStatsFor } from "./srs";
import type { ShanshuiProgress } from "./types";

interface DailyCardProps {
  copy: Copy;
  run: DailyRun;
  /** How the last action mode ended, or null after a lesson in the valley. */
  result: ActionResult | null;
  lesson: ShanshuiSession;
  progress: ShanshuiProgress;
  onNext: () => void;
  onRetry: (ease: boolean) => void;
  onSkip: () => void;
  onBonus: () => void;
  onMenu: (choice: "daily" | "journey") => void;
}

function DayCard({ copy, run, progress, onBonus, onMenu }: DailyCardProps) {
  const { dateIso, bonusMode } = run.plan;
  const { streak, newLearnedToday } = dailyStatsFor(progress, dateIso);
  const title = bonusMode ? copy.bonusDone : copy.dayDone;
  const facts = [[copy.dayStreak, streak], [copy.newToday, newLearnedToday], [copy.reviewsToday, reviewsOn(progress, dateIso)]] as const;
  return (
    <section className="shanshui-complete is-day" aria-label={title} data-testid="shanshui-daily-complete">
      <span className="shanshui-seal" lang="zh-CN" aria-hidden>功成</span>
      <h1>{title}</h1>
      <p>{copy.dayDoneLead}</p>
      <dl className="shanshui-facts shanshui-num">
        {facts.map(([label, n]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{n}</dd>
          </div>
        ))}
      </dl>
      <div className="shanshui-actions">
        <button type="button" className="s3d-btn-primary shanshui-primary" onClick={onBonus}>{copy.bonus}</button>
        <button type="button" className="s3d-btn-ghost shanshui-ghost" onClick={() => onMenu("journey")}>{copy.freePick}</button>
      </div>
    </section>
  );
}

function StepCard({ copy, run, result, lesson, onNext, onRetry, onSkip, onMenu }: DailyCardProps) {
  const step = stepOf(run);
  const next = nextStepOf(run);
  const place = { n: run.stepIndex + 1, total: run.plan.steps.length };
  const passed = run.settled;
  const title = passed ? fill(copy.stepDone, place) : copy.defeat;
  const stars = result ? starsOf(result.run.session.hearts) : calculateStars(lesson);
  const grades = Object.values(run.grades);
  const clean = grades.filter((g) => g === "clean").length;
  return (
    <section className={cn("shanshui-complete", !passed && "is-defeat")} aria-label={title} data-testid="shanshui-daily-step" data-won={passed}>
      <span className="shanshui-seal" lang="zh-CN" aria-hidden>{MODE_HANZI[step.mode]}</span>
      <h1>{title}</h1>
      <p>{passed ? copy.modes[step.mode].name : `${copy.modes[step.mode].name} · ${fill(copy.stepOf, place)}`}</p>
      {passed && <Stars count={stars} label={fill(copy.starsLabel, { n: stars })} size={30} />}
      <p className="shanshui-num">
        {!passed && result && `${progressOf(result.run, copy)} · `}
        {fill(copy.recalled, { n: clean })}
        {clean < grades.length && ` · ${fill(copy.toRevisit, { n: grades.length - clean })}`}
      </p>
      {passed && next && <p>{gloss({ en: next.reasonEn, pt: next.reasonPt }, copy)}</p>}
      <div className="shanshui-actions">
        {passed && next && (
          <button type="button" className="s3d-btn-primary shanshui-primary" data-testid="shanshui-daily-next" onClick={onNext}>
            {copy.nextStep} <span lang="zh-CN" aria-hidden>{MODE_HANZI[next.mode]}</span> {copy.modes[next.mode].name}
            <ArrowRight size={17} aria-hidden />
          </button>
        )}
        {!passed && (
          <>
            <button type="button" className="s3d-btn-primary shanshui-primary" data-testid="shanshui-daily-retry" onClick={() => onRetry(false)}>
              {copy.tryAgain}
            </button>
            {step.difficulty !== "calm" && (
              <button type="button" className="s3d-btn-ghost shanshui-ghost" data-testid="shanshui-daily-ease" onClick={() => onRetry(true)}>
                {copy.ease} <span lang="zh-CN" aria-hidden>柔</span>
              </button>
            )}
            <button type="button" className="s3d-btn-ghost shanshui-ghost" data-testid="shanshui-daily-skip" onClick={onSkip}>
              {next ? copy.skip : copy.finishDay}
            </button>
          </>
        )}
        <button type="button" className="s3d-btn-ghost shanshui-ghost shanshui-quiet" onClick={() => onMenu("daily")}>{copy.toMenu}</button>
      </div>
    </section>
  );
}

export function DailyCard(props: DailyCardProps) {
  const over = props.run.settled && !nextStepOf(props.run);
  return <div className="s3d-overlay-center shanshui-overlay">{over ? <DayCard {...props} /> : <StepCard {...props} />}</div>;
}
