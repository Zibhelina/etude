import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  advanceRun, bankLearned, beginRun, dailyView, easeRun, gradeRun, nextStepOf, pathStops, readStudy, reviewsOn, settleStep, stepOf,
  type DailyRun,
} from "../web/src/pages/games/shanshui/daily-progress.ts";
import { DAILY_NEW_LIMIT, addDaysIso, buildDailyPlan, dailyStatsFor, type ReviewGrade } from "../web/src/pages/games/shanshui/srs.ts";
import type { ShanshuiProgress } from "../web/src/pages/games/shanshui/types.ts";

const TODAY = "2026-12-28";
const NEW_PLAYER: ShanshuiProgress = { stars: {}, bestScore: {}, mastery: {}, last: "dawn", muted: false, speechEnabled: true };

/** The progress after saving a patch, as the game does. */
const saving = (before: ShanshuiProgress, patch: Partial<ShanshuiProgress>): ShanshuiProgress => ({ ...before, ...patch });
const gradeAll = (run: DailyRun, grade: ReviewGrade): DailyRun => stepOf(run).entryIds.reduce((r, id) => gradeRun(r, id, grade), run);
const states = (progress: ShanshuiProgress, run: DailyRun | null = null): string[] =>
  pathStops(progress, buildDailyPlan(progress, TODAY), run).map((s) => `${s.mode}:${s.state}`);

function playPlan(progress: ShanshuiProgress, steps = Infinity): ShanshuiProgress {
  let run = beginRun(buildDailyPlan(progress, TODAY));
  let saved = progress;
  for (let k = 0; k < Math.min(steps, run.plan.steps.length); k++) {
    saved = saving(saved, settleStep(saved, gradeAll(run, "clean")));
    run = advanceRun(run);
  }
  return saved;
}

describe("Shanshui saved study data", () => {
  it("opens saves from before the daily path", () => {
    const study = readStudy(NEW_PLAYER);
    assert.deepEqual(study, { srs: {}, daily: undefined, difficulty: undefined, runs: { journey: 0, lanterns: 0, listen: 0, demons: 0 } });
    assert.equal(buildDailyPlan({ ...NEW_PLAYER, ...study }, TODAY).steps[0].mode, "journey");
  });

  it("keeps a sound save as it is", () => {
    const { srs, daily, runs } = playPlan(NEW_PLAYER);
    const read = readStudy(JSON.parse(JSON.stringify({ srs, daily, runs, difficulty: "storm" })) as object);
    assert.deepEqual(read, { srs, daily, runs, difficulty: "storm" });
  });

  it("drops damaged parts without throwing", () => {
    const card = { reps: 2, lapses: 0, intervalDays: 400, dueIso: TODAY, lastIso: TODAY };
    const [first, second] = buildDailyPlan(NEW_PLAYER, TODAY).steps[0].entryIds;
    const read = readStudy({
      srs: { [first]: { read: card, learn: { ...card, dueIso: "soon" }, listen: null, other: card }, [second]: "x", unknown: { read: card } },
      daily: { dateIso: TODAY, streak: -3, newLearnedToday: "4", stepsDoneToday: Number.NaN, completedDay: "yes", lastCompletedIso: 7 },
      difficulty: "toString", runs: [1, 2],
    });
    assert.deepEqual(read.srs, { [first]: { read: { ...card, intervalDays: 30 } } });
    assert.deepEqual(read.daily, { dateIso: TODAY, streak: 0, newLearnedToday: 0, stepsDoneToday: 0, completedDay: false, lastCompletedIso: "" });
    assert.equal(read.difficulty, undefined);
    for (const junk of [null, 5, "x", [], { dateIso: "2026-13-40" }]) {
      const progress = { ...NEW_PLAYER, ...readStudy({ srs: junk, daily: junk, difficulty: junk, runs: junk }) };
      assert.equal(progress.daily, undefined);
      assert.ok(buildDailyPlan(progress, TODAY).steps.length > 0);
    }
  });
});

describe("Shanshui daily run", () => {
  it("keeps the worst grade of a character", () => {
    let run = beginRun(buildDailyPlan(NEW_PLAYER, TODAY));
    for (const grade of ["slip", "clean", "miss", "slip"] as const) run = gradeRun(run, "sun", grade);
    assert.deepEqual(run.grades, { sun: "miss" });
  });

  it("walks the plan, and only the last step completes the day", () => {
    const plan = buildDailyPlan(NEW_PLAYER, TODAY);
    let run = beginRun(plan);
    let progress = NEW_PLAYER;
    for (let k = 0; k < plan.steps.length; k++) {
      assert.equal(stepOf(run), plan.steps[k]);
      assert.equal(dailyStatsFor(progress, TODAY).completedDay, false);
      progress = saving(progress, settleStep(progress, gradeAll(run, "clean")));
      if (nextStepOf(run)) run = advanceRun(run);
    }
    const stats = dailyStatsFor(progress, TODAY);
    assert.deepEqual([stats.completedDay, stats.streak, stats.newLearnedToday], [true, 1, DAILY_NEW_LIMIT]);
    assert.equal(reviewsOn(progress, TODAY), plan.steps.slice(1).reduce((sum, s) => sum + s.entryIds.length, 0));
    assert.equal(dailyView(progress, buildDailyPlan(progress, TODAY), null).complete, true);
  });

  it("starts the next step clean and eases only the current one", () => {
    const plan = buildDailyPlan({ ...NEW_PLAYER, difficulty: "storm" }, TODAY);
    const run = easeRun(advanceRun({ ...gradeAll(beginRun(plan), "slip"), settled: true }));
    assert.deepEqual([run.stepIndex, run.grades, run.settled], [1, {}, false]);
    assert.deepEqual(run.plan.steps.map((s) => s.difficulty), ["storm", "calm", "storm", "storm"]);
  });

  it("banks each learned character once, so leaving midway unlocks no extra ones", () => {
    const run = beginRun(buildDailyPlan(NEW_PLAYER, TODAY));
    const ids = stepOf(run).entryIds;
    let progress = NEW_PLAYER;
    for (const id of ids.slice(0, 3)) progress = saving(progress, bankLearned(progress, run, id, "clean"));
    assert.deepEqual([progress.daily?.newLearnedToday, progress.daily?.stepsDoneToday, progress.runs], [3, 0, undefined]);
    assert.deepEqual(buildDailyPlan(progress, TODAY).steps[0].entryIds, ids.slice(3));

    progress = saving(progress, bankLearned(progress, run, ids[3], "slip"));
    const cards = progress.srs;
    progress = saving(progress, settleStep(progress, gradeAll(run, "clean")));
    assert.deepEqual(progress.srs, cards);
    assert.deepEqual([progress.daily?.newLearnedToday, progress.daily?.stepsDoneToday], [4, 1]);
  });
});

describe("Shanshui path strip", () => {
  it("brings back the steps finished earlier today", () => {
    assert.deepEqual(states(NEW_PLAYER), ["journey:current", "lanterns:ahead", "listen:ahead", "demons:ahead"]);
    const halfway = playPlan(NEW_PLAYER, 2);
    assert.deepEqual(states(halfway), ["journey:done", "lanterns:done", "listen:current", "demons:ahead"]);
    assert.deepEqual(states(halfway, beginRun(buildDailyPlan(halfway, TODAY))), ["journey:done", "lanterns:done", "listen:current", "demons:ahead"]);
    assert.deepEqual(states(playPlan(NEW_PLAYER)), ["journey:done", "lanterns:done", "listen:done", "demons:done"]);
  });

  it("shows a fresh path the next day", () => {
    const progress = playPlan(NEW_PLAYER);
    const tomorrow = addDaysIso(TODAY, 1);
    const view = dailyView(progress, buildDailyPlan(progress, tomorrow), null);
    assert.deepEqual([view.complete, view.started, view.streak], [false, false, 1]);
    assert.equal(view.stops[0].state, "current");
  });
});
