import { test } from "node:test";
import assert from "node:assert/strict";
import { Etude } from "../src/core/engine.ts";
import { studyRemainingCounts } from "../web/src/lib/study-counts.ts";

test("studyRemainingCounts includes learn-ahead learning cards served at the end of a session", async (t) => {
  const start = new Date("2026-03-20T09:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now: start.getTime() });
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  e.updateSettings({ ai: { decision: null, feedback: null, vision: null, autoFeedback: "never", language: "English" } });

  e.upsertItem({ id: "uhr", type: "basic", deck: "German", fields: { front: "die Uhr", back: "die Uhren" } });
  const first = e.next({ deck: "German" });
  assert.ok(first.card);

  // Pressing Again schedules the card a few minutes ahead (inside the learn-ahead window).
  e.rate(first.card.cardId, 1);

  const next = e.next({ deck: "German" });
  assert.ok(next.card, "learn-ahead card is still served");
  assert.equal(next.counts.learning, 0, "not yet past its due timestamp");
  assert.equal(next.counts.learningSoon, 1, "present in the learn-ahead queue");

  assert.deepEqual(studyRemainingCounts(next.counts), {
    new: 0,
    learning: 1,
    review: 0,
    total: 1,
  });

  // Once the card's due time passes, the study count stays stable at 1.
  t.mock.timers.setTime(start.getTime() + 15 * 60_000);
  const later = e.next({ deck: "German" });
  assert.equal(later.counts.learning, 1);
  assert.deepEqual(studyRemainingCounts(later.counts), {
    new: 0,
    learning: 1,
    review: 0,
    total: 1,
  });
});

test("studyRemainingCounts returns zeros for null or empty counts", () => {
  assert.deepEqual(studyRemainingCounts(null), { new: 0, learning: 0, review: 0, total: 0 });
  assert.deepEqual(studyRemainingCounts({ new: 0, learning: 0, learningSoon: 0, review: 0 }), {
    new: 0,
    learning: 0,
    review: 0,
    total: 0,
  });
});
