import { test } from "node:test";
import assert from "node:assert/strict";
import { default_w, FSRS } from "ts-fsrs";
import { Etude } from "../src/core/engine.ts";
import type { CardRow } from "../src/core/model.ts";
import { retrievability } from "../src/core/scheduler.ts";

const DAY = 86_400_000;
const now = Date.parse("2026-03-10T12:34:56.789Z");

async function fixture() {
  const e = await Etude.open(":memory:");
  for (const [i, age] of [DAY - 1, DAY, DAY + 1, 6 * DAY, -2 * DAY, null].entries()) {
    const id = `sample-${i}`;
    e.upsertItem({ id, type: "basic", deck: i < 3 ? "A" : "B", fields: { front: id, back: "x" } });
    e.db.run("UPDATE cards SET state = 2, reps = 1, stability = ?, last_review = ? WHERE item_id = ?",
      0.123456785 + i, age === null ? null : new Date(now - age).toISOString(), id);
  }
  return e;
}

test("Stats constructs FSRS engines per distinct config, not per card or curve point", async (t) => {
  const e = await fixture();
  t.after(() => e.close());
  const engines = t.mock.method(FSRS.prototype, "useStrategy");
  e.stats();
  // Both decks share the default config, so only 1 FSRS engine is constructed.
  assert.equal(engines.mock.callCount(), 1);
  const weights = [...default_w];
  weights[20] = 0.5;
  e.updateDeck("B", { config: { weights } });
  engines.mock.resetCalls();
  e.stats();
  // Distinct weights produce 2 FSRS engines (still not per card or curve point).
  assert.equal(engines.mock.callCount(), 2);
});

test("Stats matches scheduler predictions across elapsed-day boundaries, future reviews and changed weights", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now });
  const e = await fixture();
  t.after(() => e.close());
  const cards = e.db.all<CardRow & { deck: string }>("SELECT c.*, d.name AS deck FROM cards c JOIN items i ON c.item_id = i.id JOIN decks d ON i.deck_id = d.id ORDER BY c.id");
  const original = e.stats();
  const weights = [...default_w];
  weights[20] = 0.5;
  e.updateDeck("B", { config: { weights } });
  const s = e.stats();
  assert.notEqual(s.recall, original.recall);
  const recall = (c: typeof cards[number], days: number) => retrievability(c, new Date(now + days * DAY), e.configFor(c.deck)) ?? 0;
  // Missing review dates count as zero in deck/overall means but are excluded from memory charts.
  assert.equal(s.recall, cards.reduce((sum, c) => sum + recall(c, 0), 0) / cards.length);
  const studied = cards.filter((c) => c.last_review);
  const bins = Array<number>(10).fill(0);
  for (const c of studied) bins[Math.min(9, Math.floor(10 * recall(c, 0)))]++;
  assert.deepEqual(s.recallBins, bins);
  for (const p of s.curve) assert.equal(p.recall, studied.reduce((sum, c) => sum + recall(c, p.days), 0) / studied.length);
  e.setDeckArchived("B", true);
  const [archived] = e.archiveSummary();
  const b = studied.filter((c) => c.deck === "B");
  assert.equal(archived.recall, b.reduce((sum, c) => sum + recall(c, 0), 0) / b.length);
  assert.equal(archived.curve.at(-1)!.recall, b.reduce((sum, c) => sum + recall(c, 14), 0) / b.length);
});
