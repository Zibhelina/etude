// Walks the player through today's plan: which step is in play, how each character went, and saving as steps finish.

import { useRef, useState, type RefObject } from "react";
import { advanceRun, bankLearned, beginRun, easeRun, gradeRun, settleStep, stepOf, type DailyRun } from "./daily-progress";
import type { DailyPlan, DailyStep, ReviewGrade } from "./srs";
import type { ShanshuiProgress } from "./types";

export function useDailyPath({ progressRef, save }: {
  progressRef: RefObject<ShanshuiProgress>;
  save: (patch: Partial<ShanshuiProgress>) => void;
}) {
  /** Read by the frame loop between renders, so the ref leads and the state follows. */
  const runRef = useRef<DailyRun | null>(null);
  const [run, setRun] = useState<DailyRun | null>(null);
  const put = (next: DailyRun | null) => {
    runRef.current = next;
    setRun(next);
  };

  const begin = (plan: DailyPlan): DailyStep => {
    const next = beginRun(plan);
    put(next);
    return stepOf(next);
  };
  const quit = () => put(null);

  const grade = (entryId: string, result: ReviewGrade) => {
    const now = runRef.current;
    if (now && !now.settled) put(gradeRun(now, entryId, result));
  };
  /** A character of the lesson was completed. */
  const learned = (entryId: string, result: ReviewGrade) => {
    const now = runRef.current;
    if (!now || now.settled) return;
    grade(entryId, result);
    save(bankLearned(progressRef.current, now, entryId, result));
  };
  /** Saves the step once, however it ended. */
  const settle = () => {
    const now = runRef.current;
    if (!now || now.settled) return;
    save(settleStep(progressRef.current, now));
    put({ ...now, settled: true });
  };

  /** The same step again, at the calm pace when `ease` is set. */
  const retry = (ease: boolean): DailyStep | null => {
    const now = runRef.current;
    if (!now) return null;
    const next = ease ? easeRun(now) : now;
    put(next);
    return stepOf(next);
  };
  const advance = (): DailyStep | null => {
    const now = runRef.current;
    if (!now) return null;
    const next = advanceRun(now);
    put(next);
    return stepOf(next);
  };

  return { run, runRef, begin, quit, grade, learned, settle, retry, advance };
}
