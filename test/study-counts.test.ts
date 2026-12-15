import { test } from "node:test";
import assert from "node:assert/strict";
import { Etude } from "../src/core/engine.ts";
import { buildHomeSummary } from "../src/core/home.ts";
import { evaluateReceiptCounts, studyRemainingCounts } from "../web/src/lib/study-counts.ts";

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

test("Home, Decks, Deck Home, Study, and BatchReceipt agree after rating a first card Good into learn-ahead", async (t) => {
  const start = new Date("2026-03-20T09:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now: start.getTime() });
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  e.updateSettings({ ai: { decision: null, feedback: null, vision: null, autoFeedback: "never", language: "English" } });

  const created = e.createItem({ id: "first", type: "basic", deck: "My cards", fields: { front: "2+2", back: "4" } });
  const cardId = created.cardIds[0];

  // Before review: post-creation receipt reports 1 ready card.
  const beforeCounts = e.counts({ deck: "My cards", allowedCardIds: [cardId] });
  assert.deepEqual(evaluateReceiptCounts(beforeCounts), { kind: "ready", ready: 1 });

  // Rate Good: moves into 10m learning step (inside the 20m learn-ahead window).
  e.rate(cardId, 3);

  // Scoped receipt counts now have doneToday === 1 -> receipt clears instead of staying stale.
  const afterScoped = e.counts({ deck: "My cards", allowedCardIds: [cardId] });
  assert.equal(afterScoped.doneToday, 1);
  assert.deepEqual(evaluateReceiptCounts(afterScoped), { kind: "reviewed" });

  // Home, Decks (deckTree via studyRemainingCounts), Deck Home, and Study all agree on 1 learning card.
  const home = buildHomeSummary(e, { now: start });
  const deckNode = e.deckTree().find((d) => d.name === "My cards")!;
  const deckRemaining = studyRemainingCounts(deckNode);
  const deckHome = e.deckHome("My cards");
  const studyRemaining = studyRemainingCounts(e.counts({ deck: "My cards" }));

  assert.equal(home.today.dueLearning, 1);
  assert.equal(home.today.dueTotal, 1);
  assert.equal(deckRemaining.learning, 1);
  assert.equal(deckRemaining.total, 1);
  assert.equal(deckHome.stats.learningCount, 1);
  assert.equal(deckHome.stats.dueCount, 1);
  assert.equal(studyRemaining.learning, 1);
  assert.equal(studyRemaining.total, 1);

  // A new card blocked by daily limit (doneToday === 0) still reports ready: 0 instead of reviewed.
  e.updateDeck("My cards", { config: { newPerDay: 0 } });
  const second = e.createItem({ id: "second", type: "basic", deck: "My cards", fields: { front: "3+3", back: "6" } });
  const blockedCounts = e.counts({ deck: "My cards", allowedCardIds: second.cardIds });
  assert.deepEqual(evaluateReceiptCounts(blockedCounts), { kind: "ready", ready: 0 });
});
