import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CURRICULUM, calculateStars, createSession, currentEntry, entryByChar, selectFreeChar, submitForgePick, submitStroke,
  submitToneKey, type ShanshuiSession,
} from "../web/src/pages/games/shanshui/engine.ts";
import {
  activeDemonPrompt, activeLantern, answerLantern, createDemonSession, createLanternSession, createListenSession,
  currentListenEntry, selectDemon, stepDemonSession, stepLanternSession, stepListenSession, submitDemonStroke,
  submitListenStroke, type GameMode,
} from "../web/src/pages/games/shanshui/modes.ts";
import {
  DAILY_NEW_LIMIT, DIFFICULTY_TUNING, addDaysIso, advanceDailyProgress, buildDailyPlan, dailyStatsFor,
  recommendedDifficulty, recordSkillReview,
  type DailyPlan, type DailyStep, type DifficultyTier, type ReviewGrade, type SrsBank,
} from "../web/src/pages/games/shanshui/srs.ts";
import type { HanziEntry, Point2D, ShanshuiProgress } from "../web/src/pages/games/shanshui/types.ts";

const TIERS: readonly DifficultyTier[] = ["calm", "steady", "storm"];
const DAY_1 = "2026-12-28";
const DAY_2 = "2026-12-29";
const NEW_PLAYER: ShanshuiProgress = {
  stars: {}, bestScore: {}, mastery: {}, last: "dawn", muted: false, speechEnabled: true,
};

function entry(char: string): HanziEntry {
  const hit = entryByChar(char);
  assert.ok(hit, `${char} should be in the curriculum`);
  return hit;
}

const entries = (chars: string): HanziEntry[] => [...chars].map(entry);
const charsOf = (step: DailyStep): string =>
  step.entryIds.map((id) => CURRICULUM.find((e) => e.id === id)?.char ?? "?").join("");
const modesOf = (plan: DailyPlan): GameMode[] => plan.steps.map((s) => s.mode);

function stepFor(plan: DailyPlan, mode: GameMode): DailyStep {
  const step = plan.steps.find((s) => s.mode === mode);
  assert.ok(step, `the plan should have a ${mode} step`);
  return step;
}

function withMastered(count: number, extra: Partial<ShanshuiProgress> = {}): ShanshuiProgress {
  const card = { seen: 1, mastered: 1, mistakes: 0, bestStrokeAccuracy: 1, toneStreak: 1 };
  return { ...NEW_PLAYER, mastery: Object.fromEntries(CURRICULUM.slice(0, count).map((e) => [e.id, card])), ...extra };
}

function play(
  progress: ShanshuiProgress, step: DailyStep, final: boolean, today: string, grade: ReviewGrade = "clean",
): ShanshuiProgress {
  const results = step.entryIds.map((entryId) => ({ entryId, grade }));
  return { ...progress, ...advanceDailyProgress(progress, step, results, final, today) };
}

function playDay(progress: ShanshuiProgress, today: string): ShanshuiProgress {
  const { steps } = buildDailyPlan(progress, today);
  return steps.reduce((p, step, i) => play(p, step, i === steps.length - 1, today), progress);
}

describe("Shanshui difficulty tiers", () => {
  it("uses the calibrated values", () => {
    const { calm, steady, storm } = DIFFICULTY_TUNING;
    assert.deepEqual([calm.hearts, steady.hearts, storm.hearts], [4, 3, 3]);
    assert.deepEqual(TIERS.map((t) => DIFFICULTY_TUNING[t].strictStrokes), [false, false, true]);
    assert.deepEqual(TIERS.map((t) => DIFFICULTY_TUNING[t].demons.baseSpeed), [0.036, 0.054, 0.08]);
    assert.deepEqual(TIERS.map((t) => DIFFICULTY_TUNING[t].listen.patienceSeconds), [32, 22, 14]);
    assert.deepEqual(TIERS.map((t) => DIFFICULTY_TUNING[t].lanterns.baseSpeed), [0.04, 0.06, 0.088]);
    assert.deepEqual([storm.demons.showPinyin, storm.listen.showMeaning, storm.lanterns.showMeaning], [false, false, false]);
  });

  it("recommends calm until 12 characters and two runs in that mode", () => {
    assert.equal(recommendedDifficulty(NEW_PLAYER, "demons"), "calm");
    assert.equal(recommendedDifficulty(withMastered(11, { runs: { demons: 9 } }), "demons"), "calm");
    assert.equal(recommendedDifficulty(withMastered(12, { runs: { demons: 1 } }), "demons"), "calm");
    const ready = withMastered(12, { runs: { demons: 2 } });
    assert.equal(recommendedDifficulty(ready, "demons"), "steady");
    assert.equal(recommendedDifficulty(ready, "listen"), "calm", "each mode warms up on its own");
  });

  it("recommends storm only with 36 characters and few lapses, or by choice", () => {
    const bank = (reps: number, lapses: number): SrsBank =>
      ({ one: { demons: { reps, lapses, intervalDays: 4, dueIso: DAY_1, lastIso: DAY_1 } } });
    const at = (count: number, srs?: SrsBank): DifficultyTier =>
      recommendedDifficulty(withMastered(count, { runs: { demons: 5 }, srs }), "demons");
    assert.equal(at(35, bank(20, 0)), "steady");
    assert.equal(at(36, bank(20, 1)), "storm");
    assert.equal(at(36, bank(10, 10)), "steady");
    assert.equal(at(36), "steady", "no reviews are no evidence");
    assert.equal(recommendedDifficulty({ ...NEW_PLAYER, difficulty: "storm" }, "demons"), "storm");
    assert.equal(recommendedDifficulty(withMastered(43, { runs: { demons: 9 }, difficulty: "calm" }), "demons"), "calm");
  });
});

describe("Shanshui memory", () => {
  it("adds days across months, years, leap days and clock changes", () => {
    assert.equal(addDaysIso("2026-12-31", 1), "2027-01-01");
    assert.equal(addDaysIso("2028-02-28", 1), "2028-02-29");
    assert.equal(addDaysIso("2027-03-01", -1), "2027-02-28");
    assert.equal(addDaysIso("2026-10-24", 2), "2026-10-26");
    assert.throws(() => addDaysIso("soon", 1), RangeError);
  });

  it("grows on clean, tightens on slip and stays due on a miss", () => {
    let bank: SrsBank = {};
    let today = DAY_1;
    const review = (grade: ReviewGrade) => {
      bank = recordSkillReview(bank, "mountain", "read", grade, today);
      const card = bank.mountain?.read;
      assert.ok(card);
      return card;
    };
    const intervals: number[] = [];
    for (let i = 0; i < 7; i++) {
      const card = review("clean");
      intervals.push(card.intervalDays);
      assert.equal(card.dueIso, addDaysIso(today, card.intervalDays));
      assert.equal(card.reps, i + 1);
      today = card.dueIso;
    }
    assert.deepEqual(intervals, [1, 2, 4, 9, 20, 30, 30]);

    const slip = review("slip");
    assert.deepEqual([slip.intervalDays, slip.reps, slip.lapses], [24, 8, 0]);
    const miss = review("miss");
    assert.deepEqual([miss.intervalDays, miss.reps, miss.lapses, miss.dueIso], [1, 8, 1, today]);
    assert.equal(review("clean").intervalDays, 2);
  });

  it("starts a card from any grade without touching the old bank or other skills", () => {
    const empty: SrsBank = {};
    const slip = recordSkillReview(empty, "one", "learn", "slip", DAY_1);
    assert.deepEqual(slip.one?.learn, { reps: 1, lapses: 0, intervalDays: 1, dueIso: DAY_2, lastIso: DAY_1 });
    assert.deepEqual(empty, {});
    const both = recordSkillReview(slip, "one", "read", "miss", DAY_1);
    assert.deepEqual(both.one?.learn, slip.one?.learn);
    assert.deepEqual(both.one?.read, { reps: 0, lapses: 1, intervalDays: 1, dueIso: DAY_1, lastIso: DAY_1 });
    assert.equal(slip.one?.read, undefined);
  });
});

describe("Shanshui daily path", () => {
  it("teaches 一二三山 on day 1 and practises exactly those", () => {
    const plan = buildDailyPlan(NEW_PLAYER, DAY_1);
    assert.deepEqual(modesOf(plan), ["journey", "lanterns", "listen", "demons"]);
    for (const step of plan.steps) {
      assert.equal(charsOf(step), "一二三山", step.mode);
      assert.equal(step.difficulty, "calm");
    }
    assert.deepEqual(plan.steps.map((s) => s.targetCount), [4, 8, 6, 6]);
    assert.deepEqual(plan.steps.map((s) => s.isNewLesson ?? false), [true, false, false, false]);
    assert.equal(plan.steps[0].reasonEn, "Learn 4 new characters in the valley");
    assert.equal(plan.steps[0].reasonPt, "Aprenda 4 novos caracteres no vale");
    assert.equal(new Set(plan.steps.map((s) => s.id)).size, 4);
    assert.deepEqual(
      [plan.newCount, plan.reviewCount, plan.alreadyCompletedToday, plan.bonusMode], [DAILY_NEW_LIMIT, 0, false, false],
    );
  });

  it("asks the real sessions of day 1 for nothing else", () => {
    const allowed = new Set("一二三山");
    for (const step of buildDailyPlan(NEW_PLAYER, DAY_1).steps.slice(1)) {
      const opts = {
        difficulty: step.difficulty, targetTotal: step.targetCount,
        entries: CURRICULUM.filter((e) => step.entryIds.includes(e.id)),
      };
      const asked = new Set<string>();
      if (step.mode === "lanterns") {
        for (const e of createLanternSession("all", 3, opts).queue) asked.add(e.char);
      } else if (step.mode === "listen") {
        for (const e of createListenSession("all", 3, opts).queue) asked.add(e.char);
      } else {
        const s = createDemonSession("all", 3, opts);
        for (let i = 0; i < 100 && !s.finished; i++) {
          stepDemonSession(s, 1);
          writeDemon(s, asked);
        }
        assert.ok(s.won && s.bossDefeated);
      }
      assert.deepEqual(asked, allowed, step.mode);
    }
  });

  it("carries on where the player stopped", () => {
    const first = buildDailyPlan(NEW_PLAYER, DAY_1);
    let progress = play(NEW_PLAYER, first.steps[0], false, DAY_1);
    assert.deepEqual(modesOf(buildDailyPlan(progress, DAY_1)), ["lanterns", "listen", "demons"]);
    assert.equal(charsOf(stepFor(buildDailyPlan(progress, DAY_1), "listen")), "一二三山");
    progress = play(progress, first.steps[1], false, DAY_1);
    assert.deepEqual(modesOf(buildDailyPlan(progress, DAY_1)), ["listen", "demons"]);
    assert.deepEqual([progress.daily?.newLearnedToday, progress.daily?.stepsDoneToday, progress.daily?.completedDay], [4, 2, false]);
  });

  it("offers the rest of a half-learned lesson", () => {
    const [lesson] = buildDailyPlan(NEW_PLAYER, DAY_1).steps;
    const results = lesson.entryIds.slice(0, 3).map((entryId) => ({ entryId, grade: "clean" as const }));
    const progress = { ...NEW_PLAYER, ...advanceDailyProgress(NEW_PLAYER, lesson, results, false, DAY_1) };
    const [rest] = buildDailyPlan(progress, DAY_1).steps;
    assert.deepEqual([charsOf(rest), rest.reasonEn], ["山", "Learn 1 new character in the valley"]);
    assert.equal(rest.reasonPt, "Aprenda 1 novo caractere no vale");
  });

  it("brings 水日月明 on day 2 along with day 1's reviews", () => {
    const plan = buildDailyPlan(playDay(NEW_PLAYER, DAY_1), DAY_2);
    assert.deepEqual(modesOf(plan), ["journey", "lanterns", "listen", "demons"]);
    assert.equal(charsOf(plan.steps[0]), "水日月明");
    assert.equal(charsOf(stepFor(plan, "lanterns")), "一二三山水日月明");
    assert.equal(charsOf(stepFor(plan, "listen")), "一二三水日月");
    assert.equal(charsOf(stepFor(plan, "demons")), "一二三水日月");
    assert.deepEqual([plan.newCount, plan.reviewCount], [4, 4]);
  });

  it("puts the most overdue and lapsed reviews first", () => {
    const card = (dueIso: string, lapses: number) => ({ read: { reps: 2, lapses, intervalDays: 2, dueIso, lastIso: "2026-12-01" } });
    const progress = withMastered(4, {
      srs: { one: card(DAY_1, 0), two: card(DAY_1, 3), three: card("2026-12-20", 0), mountain: card(DAY_2, 9) },
    });
    assert.equal(charsOf(stepFor(buildDailyPlan(progress, DAY_1), "lanterns")), "三二一水日月明");
  });

  it("borrows known characters to fill a letter", () => {
    let progress = playDay(NEW_PLAYER, DAY_1);
    progress = { ...progress, daily: { ...dailyStatsFor(progress, DAY_1), completedDay: false } };
    progress = { ...progress, srs: recordSkillReview(progress.srs ?? {}, "mountain", "listen", "miss", DAY_1) };
    const plan = buildDailyPlan(progress, DAY_1);
    assert.deepEqual(modesOf(plan), ["listen"]);
    assert.deepEqual([charsOf(plan.steps[0]), plan.steps[0].targetCount], ["山一二", 3]);
  });

  it("never practises unknown characters, and gets through the whole curriculum", () => {
    let progress = NEW_PLAYER;
    const known = new Set<string>();
    for (let day = 0; day < 40; day++) {
      const today = addDaysIso(DAY_1, day);
      const plan = buildDailyPlan(progress, today);
      const lesson = plan.steps.find((s) => s.mode === "journey");
      assert.ok((lesson?.entryIds.length ?? 0) <= DAILY_NEW_LIMIT);
      for (const id of lesson?.entryIds ?? []) known.add(id);
      for (const step of plan.steps) {
        assert.equal(new Set(step.entryIds).size, step.entryIds.length);
        assert.ok(step.targetCount >= step.entryIds.length || step.mode === "journey");
        for (const id of step.entryIds) assert.ok(known.has(id), `day ${day + 1} ${step.mode} ${id}`);
        if (step.mode === "listen") assert.equal(step.targetCount % 3, 0);
      }
      progress = playDay(progress, today);
    }
    assert.equal(known.size, CURRICULUM.length);
    for (const e of CURRICULUM) {
      for (const skill of ["learn", "read", "listen", "demons"] as const) assert.ok(progress.srs?.[e.id]?.[skill], `${e.char} ${skill}`);
    }
    assert.equal(progress.daily?.streak, 40);
  });

  it("applies the chosen or overriding difficulty to every step", () => {
    const tiers = (plan: DailyPlan) => new Set(plan.steps.map((s) => s.difficulty));
    assert.deepEqual(tiers(buildDailyPlan({ ...NEW_PLAYER, difficulty: "steady" }, DAY_1)), new Set(["steady"]));
    assert.deepEqual(tiers(buildDailyPlan({ ...NEW_PLAYER, difficulty: "steady" }, DAY_1, "storm")), new Set(["storm"]));
  });

  it("counts a character once per step, by its worst grade, and ignores unknown ids", () => {
    const step = stepFor(buildDailyPlan(NEW_PLAYER, DAY_1), "lanterns");
    const { srs, runs } = advanceDailyProgress(NEW_PLAYER, step, [
      { entryId: "one", grade: "clean" }, { entryId: "one", grade: "miss" }, { entryId: "one", grade: "clean" },
      { entryId: "two", grade: "clean" }, { entryId: "two", grade: "clean" }, { entryId: "nobody", grade: "clean" },
    ], false, DAY_1);
    assert.deepEqual([srs?.one?.read?.lapses, srs?.one?.read?.dueIso], [1, DAY_1]);
    assert.deepEqual([srs?.two?.read?.reps, srs?.two?.read?.intervalDays], [1, 1]);
    assert.deepEqual(Object.keys(srs ?? {}), ["one", "two"]);
    assert.deepEqual(runs, { lanterns: 1 });
    assert.deepEqual(NEW_PLAYER.srs, undefined);
  });
});

describe("Shanshui streak and bonus", () => {
  it("extends the streak on consecutive days and restarts it after a gap", () => {
    let progress = playDay(NEW_PLAYER, DAY_1);
    assert.deepEqual(progress.daily, {
      dateIso: DAY_1, newLearnedToday: 4, stepsDoneToday: 4, completedDay: true, streak: 1, lastCompletedIso: DAY_1,
    });
    progress = playDay(progress, DAY_2);
    assert.equal(progress.daily?.streak, 2);
    assert.equal(dailyStatsFor(progress, "2026-12-30").streak, 2, "still alive the next day");
    assert.equal(dailyStatsFor(progress, "2026-12-31").streak, 0, "lost after a missed day");
    progress = playDay(progress, "2026-12-31");
    assert.deepEqual([progress.daily?.streak, progress.daily?.lastCompletedIso], [1, "2026-12-31"]);
  });

  it("does not move the streak before the last step", () => {
    const [lesson] = buildDailyPlan(NEW_PLAYER, DAY_1).steps;
    const { daily } = play(NEW_PLAYER, lesson, false, DAY_1);
    assert.deepEqual([daily?.streak, daily?.completedDay, daily?.lastCompletedIso], [0, false, ""]);
  });

  it("offers a bonus round of the weakest characters once the day is done", () => {
    let progress = playDay(playDay(NEW_PLAYER, DAY_1), DAY_2);
    progress = { ...progress, srs: recordSkillReview(progress.srs ?? {}, "moon", "read", "miss", DAY_2) };
    const plan = buildDailyPlan(progress, DAY_2);
    assert.ok(plan.alreadyCompletedToday && plan.bonusMode);
    assert.deepEqual(modesOf(plan), ["lanterns", "demons"]);
    assert.equal(plan.newCount, 0);
    for (const step of plan.steps) {
      assert.equal(step.entryIds.length, 6);
      assert.equal(step.entryIds[0], "moon", "the lapsed one leads");
    }
  });

  it("leaves the schedule and streak alone after a clean bonus round, but counts a miss", () => {
    const progress = playDay(NEW_PLAYER, DAY_1);
    const bonus = stepFor(buildDailyPlan(progress, DAY_1), "demons");
    const after = play(progress, bonus, true, DAY_1);
    assert.deepEqual(after.srs, progress.srs);
    assert.deepEqual([after.daily?.streak, after.daily?.completedDay], [1, true]);
    assert.equal(play(progress, bonus, true, DAY_1, "miss").srs?.one?.demons?.dueIso, DAY_1);
  });

  it("lets a bonus round clear a review the daily limit left over", () => {
    const progress = playDay(playDay(NEW_PLAYER, DAY_1), DAY_2);
    assert.equal(progress.srs?.mountain?.demons?.dueIso, DAY_2);
    const after = play(progress, stepFor(buildDailyPlan(progress, DAY_2), "demons"), true, DAY_2);
    assert.equal(after.srs?.mountain?.demons?.dueIso, "2026-12-31");
    assert.equal(after.daily?.streak, 2);
  });
});

function writeDemon(s: ReturnType<typeof createDemonSession>, asked?: Set<string>): void {
  const active = activeDemonPrompt(s);
  if (!active) return;
  asked?.add(active.entry.char);
  selectDemon(s, active.demon.id);
  for (const stroke of active.entry.strokes) assert.ok(submitDemonStroke(s, stroke).ok);
}

const shifted = (e: HanziEntry, dx: number): Point2D[] => e.strokes[0].map((p) => ({ x: p.x + dx, y: p.y }));

describe("Shanshui difficulty in the action modes", () => {
  it("plays steady over the whole scope by default", () => {
    for (const create of [createDemonSession, createListenSession, createLanternSession]) {
      const s = create("dawn", 5);
      assert.deepEqual([s.difficulty, s.hearts, s.maxHearts], ["steady", 3, 3]);
      assert.deepEqual(create("dawn", 5, { difficulty: "steady" }), s);
      assert.deepEqual(create("dawn", 5, { entries: [] }), s);
      assert.equal(create("dawn", 5, { difficulty: "calm" }).hearts, 4);
    }
  });

  it("scales demon speed, crowd, elites and boss seals", () => {
    const runs = TIERS.map((difficulty) => {
      const s = createDemonSession("dawn", 11, { difficulty });
      const { spawned } = stepDemonSession(s, 0.1);
      assert.equal(s.spawnCooldown, DIFFICULTY_TUNING[difficulty].demons.spawnGap);
      const speed = spawned[0].speed;
      let crowd = 0;
      for (let i = 0; i < 90; i++) {
        stepDemonSession(s, 0.1);
        crowd = Math.max(crowd, s.demons.length);
      }
      const kinds: string[] = [];
      let seals = 0;
      const full = createDemonSession("dawn", 11, { difficulty });
      for (let i = 0; i < 200 && !full.finished; i++) {
        for (const d of stepDemonSession(full, 1).spawned) {
          kinds.push(d.kind);
          if (d.kind === "boss") seals = d.prompts.length;
        }
        writeDemon(full);
      }
      assert.ok(full.won, difficulty);
      return { speed, crowd, seals, elites: kinds.filter((k) => k === "elite").length };
    });
    assert.ok(runs[0].speed < runs[1].speed && runs[1].speed < runs[2].speed);
    assert.ok(Math.abs(runs[2].speed / runs[0].speed - 0.08 / 0.036) < 1e-9);
    assert.deepEqual(runs.map((r) => r.crowd), [2, 3, 3]);
    assert.deepEqual(runs.map((r) => r.elites), [0, 2, 3]);
    assert.deepEqual(runs.map((r) => r.seals), [3, 4, 4]);
  });

  it("scales listening patience, on every word", () => {
    for (const difficulty of TIERS) {
      const seconds = DIFFICULTY_TUNING[difficulty].listen.patienceSeconds;
      const s = createListenSession("dawn", 2, { difficulty });
      assert.deepEqual([s.patience, s.maxPatience], [seconds, seconds]);
      assert.equal(stepListenSession(s, seconds - 0.1).timedOut, false);
      assert.equal(stepListenSession(s, 0.2).timedOut, true);
      assert.equal(s.patience, seconds);
    }
  });

  it("scales lantern speed and crowd without letting one overtake another", () => {
    const speeds: number[] = [];
    for (const difficulty of TIERS) {
      const { maxActive, baseSpeed } = DIFFICULTY_TUNING[difficulty].lanterns;
      for (const targetTotal of [4, 8, undefined]) {
        const s = createLanternSession("dawn", 6, { difficulty, targetTotal });
        let crowd = 0;
        for (let i = 0; i < 4000 && !s.finished; i++) {
          for (const l of stepLanternSession(s, 0.1).spawned) {
            if (l.id === 1) speeds.push(l.speed);
            assert.ok(Math.abs(l.x) <= 1);
          }
          crowd = Math.max(crowd, s.lanterns.length);
          const top = activeLantern(s);
          if (!top) continue;
          assert.equal(top.id, Math.min(...s.lanterns.map((l) => l.id)));
          if (top.height > 0.85) answerLantern(s, top.choices.findIndex((c) => c.correct));
        }
        assert.ok(s.won);
        assert.equal(crowd, maxActive);
        assert.equal(speeds.at(-1), baseSpeed);
      }
    }
  });

  it("judges strokes strictly only in storm", () => {
    const sloppy = shifted(entry("一"), 0.15);
    for (const difficulty of TIERS) {
      const opts = { difficulty, entries: entries("一") };
      const listen = createListenSession("all", 1, opts);
      const demons = createDemonSession("all", 1, opts);
      stepDemonSession(demons, 0.1);
      const accepted = difficulty !== "storm";
      assert.equal(submitListenStroke(listen, sloppy).ok, accepted, difficulty);
      assert.equal(submitDemonStroke(demons, sloppy).ok, accepted, difficulty);
    }
  });

  it("asks only for the given characters, as many times as requested", () => {
    const given = entries("山水日月");
    for (const difficulty of TIERS) {
      const opts = { difficulty, entries: given, targetTotal: 6 };
      const lanterns = createLanternSession("verse", 4, opts);
      const listen = createListenSession("verse", 4, { ...opts, targetTotal: 5 });
      const demons = createDemonSession("verse", 4, opts);
      assert.deepEqual([lanterns.totalTarget, lanterns.queue.length], [6, 6]);
      assert.equal(listen.queue.length, 6, "words round up to whole letters");
      assert.equal(demons.targetTotal, 6);
      for (const s of [lanterns, listen, demons]) assert.deepEqual(new Set(s.queue), new Set(given));

      const asked = new Set<string>();
      for (let i = 0; i < 100 && !demons.finished; i++) {
        stepDemonSession(demons, 1);
        writeDemon(demons, asked);
      }
      assert.deepEqual([demons.won, demons.sealed], [true, 6]);
      assert.deepEqual(asked, new Set("山水日月"), "the boss draws from the same characters");

      for (let e = currentListenEntry(listen); e; e = currentListenEntry(listen)) {
        for (const stroke of e.strokes) assert.ok(submitListenStroke(listen, stroke).ok);
      }
      assert.deepEqual([listen.won, listen.lettersDone], [true, 2]);
    }
  });

  it("copes with a single character and odd targets", () => {
    const one = entries("一");
    assert.equal(createLanternSession("all", 1, { entries: one, targetTotal: 4 }).queue.length, 4);
    assert.equal(createLanternSession("all", 1, { targetTotal: Number.NaN }).totalTarget, 15);
    const boss = createDemonSession("all", 1, { entries: one, targetTotal: 1 });
    assert.equal(stepDemonSession(boss, 0.1).spawned[0].kind, "boss");
  });
});

function finishCharacter(s: ShanshuiSession): void {
  const e = currentEntry(s);
  assert.ok(e);
  if (s.phase === "forge") for (const part of e.components ?? []) submitForgePick(s, part.char);
  for (const stroke of e.strokes) assert.ok(submitStroke(s, stroke).ok);
  assert.ok(submitToneKey(s, e.tone).ok);
}

describe("Shanshui journey with custom entries", () => {
  it("teaches exactly those characters in order, then ends, from any selection", () => {
    for (const selection of ["free", "dawn"] as const) {
      const s = createSession(selection, [], { customEntries: entries("水明山") });
      assert.deepEqual(s.queue.map((q) => q.entryId), entries("水明山").map((e) => e.id));
      assert.equal(selectFreeChar(s, "one").ok, false);
      for (let i = 0; i < 3; i++) finishCharacter(s);
      assert.deepEqual([s.finished, s.completed, calculateStars(s)], [true, 3, 3]);
      assert.equal(currentEntry(s), null);
    }
  });

  it("rates stars by the characters taught and brings weak ones back", () => {
    const s = createSession("dawn", [], { customEntries: entries("一二") });
    const scribble = Array.from({ length: 40 }, (_, i) => ({ x: i % 2 ? 0.95 : 0.05, y: 1 - i / 40 }));
    for (let i = 0; i < 4; i++) submitStroke(s, scribble);
    for (let i = 0; i < 3; i++) finishCharacter(s);
    assert.equal(s.finished, true);
    assert.equal(s.queue.length, 3);
    assert.equal(calculateStars(s), 1, "four slips over two characters");
  });

  it("keeps the usual lesson without options, and judges strictly on request", () => {
    assert.deepEqual(createSession("dawn", [], { customEntries: [] }), createSession("dawn", []));
    const sloppy = shifted(entry("一"), 0.15);
    const start = (strictStrokes?: boolean) => createSession("free", [], { customEntries: entries("一"), strictStrokes });
    assert.equal(submitStroke(start(), sloppy).ok, true);
    assert.equal(submitStroke(start(true), sloppy).ok, false);
  });
});
