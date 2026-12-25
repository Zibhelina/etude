import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fc from "fast-check";
import { DEFAULT_PRESET, type CardRow, type PresetConfig, type Rating } from "../src/core/model.ts";
import {
  applyEasyDays,
  capToDeadline,
  emptyCard,
  pickBalancedInterval,
  preview,
  replay,
  retrievability,
  schedule,
} from "../src/core/scheduler.ts";

const SEED = 20260420;
const BASE_MS = Date.UTC(2026, 0, 1, 12, 0, 0);

const ratingArb = fc.constantFrom<Rating>(1, 2, 3, 4);

const presetArb = fc.record({
  desiredRetention: fc.double({ min: 0.7, max: 0.97, noNaN: true, noDefaultInfinity: true }),
  maximumInterval: fc.integer({ min: 30, max: 36500 }),
  enableFuzz: fc.boolean(),
  enableShortTerm: fc.boolean(),
}).map((p): PresetConfig => ({
  ...DEFAULT_PRESET,
  ...p,
  autoRate: { ...DEFAULT_PRESET.autoRate },
  schedulerOptions: {},
  newPerFace: {},
}));

function makeCard(now: Date, id = "item-1", face = "front"): CardRow {
  return {
    ...emptyCard(now),
    id: 1,
    item_id: id,
    face,
    suspended: 0,
    buried_until: null,
  };
}

describe("FSRS scheduler properties", () => {
  it("maintains finite positive stability, bounded difficulty, and non-NaN fields across arbitrary review histories", async () => {
    await fc.assert(
      fc.property(
        presetArb,
        fc.array(
          fc.record({
            rating: ratingArb,
            // Delta in minutes from the previous due/review time (0m up to 60 days).
            deltaMinutes: fc.integer({ min: 1, max: 60 * 24 * 60 }),
          }),
          { minLength: 1, maxLength: 25 },
        ),
        (cfg, history) => {
          let nowMs = BASE_MS;
          const card = makeCard(new Date(nowMs));
          for (const step of history) {
            nowMs += step.deltaMinutes * 60_000;
            const at = new Date(nowMs);
            const { next, dueUncapped } = schedule(card, step.rating, at, cfg);
            assert.ok(Number.isFinite(next.stability) && next.stability > 0, `invalid stability: ${next.stability}`);
            assert.ok(
              Number.isFinite(next.difficulty) && next.difficulty >= 1 && next.difficulty <= 10,
              `difficulty out of [1, 10]: ${next.difficulty}`,
            );
            assert.ok(Number.isFinite(next.elapsed_days) && next.elapsed_days >= 0);
            assert.ok(Number.isFinite(next.scheduled_days) && next.scheduled_days >= 0);
            assert.ok(Number.isFinite(Date.parse(next.due)));
            assert.ok(Number.isFinite(Date.parse(dueUncapped)));
            assert.ok(Date.parse(next.due) >= at.getTime(), "due timestamp moved backward before review time");
            assert.equal(next.reps, card.reps + 1);
            Object.assign(card, next);

            const r = retrievability(card, new Date(nowMs + 86_400_000), cfg);
            if (r !== null) {
              assert.ok(Number.isFinite(r) && r >= 0 && r <= 1, `retrievability out of [0, 1]: ${r}`);
            }
          }
        },
      ),
      { seed: SEED, numRuns: 150 },
    );
  });

  it("ensures Again never produces a longer interval than Good or Easy from the same card state", async () => {
    await fc.assert(
      fc.property(
        presetArb.map((c) => ({ ...c, enableFuzz: false })),
        fc.array(
          fc.record({ rating: ratingArb, deltaHours: fc.integer({ min: 1, max: 24 * 30 }) }),
          { minLength: 0, maxLength: 12 },
        ),
        fc.integer({ min: 1, max: 24 * 30 }),
        (cfg, warmup, probeHours) => {
          let nowMs = BASE_MS;
          const card = makeCard(new Date(nowMs));
          for (const step of warmup) {
            nowMs += step.deltaHours * 3_600_000;
            const { next } = schedule(card, step.rating, new Date(nowMs), cfg);
            Object.assign(card, next);
          }
          const probeAt = new Date(nowMs + probeHours * 3_600_000);
          const again = schedule(card, 1, probeAt, cfg).next;
          const good = schedule(card, 3, probeAt, cfg).next;
          const easy = schedule(card, 4, probeAt, cfg).next;

          assert.ok(
            Date.parse(again.due) <= Date.parse(good.due),
            `Again due (${again.due}) exceeded Good due (${good.due})`,
          );
          assert.ok(
            Date.parse(again.due) <= Date.parse(easy.due),
            `Again due (${again.due}) exceeded Easy due (${easy.due})`,
          );
          assert.ok(
            Date.parse(good.due) <= Date.parse(easy.due),
            `Good due (${good.due}) exceeded Easy due (${easy.due})`,
          );

          const prev = preview(card, probeAt, cfg);
          assert.equal(prev[1], again.due);
          assert.equal(prev[3], good.due);
          assert.equal(prev[4], easy.due);
        },
      ),
      { seed: SEED + 1, numRuns: 150 },
    );
  });

  it("replays review histories deterministically and matches incremental schedule()", async () => {
    await fc.assert(
      fc.property(
        presetArb,
        fc.array(
          fc.record({ rating: ratingArb, deltaMinutes: fc.integer({ min: 1, max: 24 * 60 * 14 }) }),
          { minLength: 1, maxLength: 20 },
        ),
        (cfg, steps) => {
          const created = new Date(BASE_MS);
          let nowMs = BASE_MS;
          const card = makeCard(created, "replay-item", "front");
          const key = JSON.stringify([card.item_id, card.face]);
          const log: { ts: string; rating: number }[] = [];

          for (const s of steps) {
            nowMs += s.deltaMinutes * 60_000;
            const at = new Date(nowMs);
            log.push({ ts: at.toISOString(), rating: s.rating });
            const { next } = schedule(card, s.rating, at, cfg);
            Object.assign(card, next);
          }

          const replayedA = replay(log, created, cfg, key);
          const replayedB = replay([...log].reverse(), created, cfg, key);
          assert.deepEqual(replayedA, replayedB, "replay must be order-independent when timestamps are distinct");
          assert.equal(replayedA.due, card.due);
          assert.equal(replayedA.stability, card.stability);
          assert.equal(replayedA.difficulty, card.difficulty);
          assert.equal(replayedA.reps, card.reps);
          assert.equal(replayedA.lapses, card.lapses);
        },
      ),
      { seed: SEED + 2, numRuns: 120 },
    );
  });

  it("respects deadline caps and bounded balanced intervals", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 400 }),
        fc.integer({ min: 2, max: 365 }),
        fc.integer({ min: 1, max: 72 }),
        fc.integer({ min: 2, max: 180 }),
        fc.boolean(),
        (dueDays, deadlineDays, marginHours, maxInterval, loadBalance) => {
          const now = new Date(BASE_MS);
          const due = new Date(BASE_MS + dueDays * 86_400_000);
          const deadline = new Date(BASE_MS + deadlineDays * 86_400_000);
          const cfg: PresetConfig = {
            ...DEFAULT_PRESET,
            deadline: deadline.toISOString(),
            deadlineMargin: marginHours,
            maximumInterval: maxInterval,
            easyDays: [0.5, 1, 1, 1, 1, 1, 0.5],
          };

          const capped = capToDeadline(due, now, cfg);
          assert.ok(capped.getTime() <= due.getTime(), "capToDeadline must never push due later");
          assert.ok(capped.getTime() <= deadline.getTime(), "capToDeadline must never exceed future deadline");

          const picked = pickBalancedInterval(
            Math.min(dueDays, maxInterval),
            now,
            maxInterval,
            cfg.deadline,
            marginHours,
            4,
            new Map(),
            cfg.easyDays,
            loadBalance,
            true,
          );
          assert.ok(Number.isFinite(picked) && picked >= 1 && picked <= maxInterval);

          const shifted = applyEasyDays(
            { state: 2, scheduled_days: Math.min(dueDays, maxInterval), due: due.toISOString() },
            due.toISOString(),
            now,
            cfg,
            4,
            true,
          );
          assert.ok(Number.isFinite(Date.parse(shifted.due)));
          assert.ok(shifted.scheduled_days >= 1);
        },
      ),
      { seed: SEED + 3, numRuns: 150 },
    );
  });
});
