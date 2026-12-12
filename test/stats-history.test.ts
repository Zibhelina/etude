import { test } from "node:test";
import assert from "node:assert/strict";
import { Etude } from "../src/core/engine.ts";
import { studyRemainingCounts } from "../web/src/lib/study-counts.ts";

async function collection() {
  const e = await Etude.open(":memory:");
  e.importPack({ etude: "pack/1", items: ["Alpha::A", "Alpha::B", "Beta"].map((deck, i) => ({
    id: `test-${i}`, type: "basic", deck, fields: { front: deck, back: "answer" },
  })) });
  const id = e.search("deck:Alpha::A").rows[0].cardId;
  return { e, id };
}

const old = new Date(Date.now() - 400 * 86_400_000);

test("Stats finds older reviews even after a reset, only in their own scope", async (t) => {
  const { e, id } = await collection();
  t.after(() => e.close());
  assert.equal(e.stats().hasStudyHistory, false);
  e.rate(id, 1, { at: old });
  e.resetCards([id]);
  const stats = e.stats({ deck: "Alpha" }, 182);
  assert.deepEqual(stats.days, []);
  assert.equal(stats.cards.total, stats.cards.new);
  assert.equal(stats.hasStudyHistory, true);
  assert.equal(e.stats().hasStudyHistory, true);
  assert.equal(e.stats({ deck: "Alpha::B" }).hasStudyHistory, false);
  assert.equal(e.stats({ query: "deck:Beta" }).hasStudyHistory, false);
  e.setDeckArchived("Alpha::A", true);
  assert.equal(e.stats().hasStudyHistory, false);
});

test("Stats ignores practice and undone reviews, but keeps imported scheduling without a log", async (t) => {
  const { e, id } = await collection();
  t.after(() => e.close());
  e.rate(id, 3, { practice: true });
  assert.equal(e.stats().hasStudyHistory, false);
  e.rate(id, 1);
  assert.equal(e.stats().hasStudyHistory, true);
  e.undo();
  assert.equal(e.stats().hasStudyHistory, false);
  e.rate(id, 3, { at: old });
  e.db.run("DELETE FROM reviews WHERE card_id = ?", id);
  assert.equal(e.stats().hasStudyHistory, true);
});

test("Unrated drill runs are study history outside the chart window too", async (t) => {
  const { e, id } = await collection();
  t.after(() => e.close());
  e.updateDeck("Alpha::A", { config: { scheduler: "drill" } });
  assert.equal(e.stats().hasStudyHistory, false);
  e.rate(id, 0, { at: old });
  e.resetCards([id]);
  assert.equal(e.stats({ deck: "Alpha::A" }, 182).hasStudyHistory, true);
});

test("First-review targets use deck queue counts, not inventory, and respect the selected scope", async (t) => {
  const { e, id } = await collection();
  t.after(() => e.close());
  e.setSuspended([id], true);
  e.updateDeck("Alpha::B", { config: { mode: "watch" } });
  const nodes = e.deckTree();
  const alpha = nodes.find((d) => d.name === "Alpha")!;
  assert.equal(alpha.cards, 2);
  assert.equal(studyRemainingCounts(alpha).total, 0);
  assert.equal(e.next({ deck: alpha.name }).card, null);
  const beta = nodes.find((d) => d.name === "Beta")!;
  assert.equal(studyRemainingCounts(beta).total, 1);
  assert.ok(e.next({ deck: beta.name }).card);
  e.updateDeck("Beta", { config: { newPerDay: 0 } });
  assert.equal(e.stats().hasStudyHistory, false);
  assert.ok(e.deckTree().every((d) => studyRemainingCounts(d).total === 0));
});

test("Blank Browse can distinguish no results from archived-only and empty collections", async (t) => {
  const { e } = await collection();
  t.after(() => e.close());
  assert.equal(e.search("is:due").total, 0);
  assert.equal(e.search("", { limit: 0 }).total, 3);
  e.setArchived(["test-0", "test-1", "test-2"], true);
  assert.equal(e.search("").total, 0);
  assert.equal(e.search("is:archived", { limit: 0 }).total, 3);
});
