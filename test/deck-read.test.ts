import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { Etude } from "../src/core/engine.ts";

async function fixture(t: TestContext) {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  for (let i = 0; i < 12; i++) {
    e.upsertItem({ id: `q${i}`, type: "basic", deck: `Course::${i}`, fields: { front: `q${i}`, back: "a" }, tags: [i ? "needs::base" : "concept::base"] });
  }
  e.savePreset({ id: "course", name: "Course", config: { prerequisites: true, implicitReviews: true, newPerDay: 7 } });
  e.updateDeck("Course", { presetId: "course" });
  return e;
}

test("one deck tree shares settings, deck layers and prerequisite reads across siblings", async (t) => {
  const e = await fixture(t);
  const gets = t.mock.method(e.db, "get");
  const alls = t.mock.method(e.db, "all");
  const tree = e.deckTree();
  assert.equal(tree.find((d) => d.name === "Course")!.locked, 11);
  const sql = [...gets.mock.calls, ...alls.mock.calls].map((c) => c.arguments[0]);
  assert.equal(sql.filter((s) => s.includes("FROM settings")).length, 1);
  assert.equal(sql.filter((s) => s.includes("FROM decks WHERE name")).length, 0);
  assert.ok(sql.filter((s) => s.includes("TOTAL(state)")).length <= 1);
  assert.ok(sql.filter((s) => s.includes("SELECT i.id FROM items i JOIN decks")).length <= 1);
  for (const d of tree) assert.equal(d.locked, e.counts({ deck: d.name }).locked);
});

test("mixed sibling mastery thresholds pick the same first gated card as Study", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  for (const id of ["base", "first", "second"]) {
    e.upsertItem({ id, type: "basic", deck: `Course::${id}`, fields: { front: id, back: "answer" }, tags: [id === "base" ? "concept::unit" : "needs::unit"] });
  }
  e.updateDeck("Course::first", { config: { prerequisites: true, masteryStreak: 1 } });
  e.updateDeck("Course::second", { config: { prerequisites: true, masteryStreak: 2 } });
  e.rate(e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'base'")!.id, 4);
  for (const newOrder of ["added-desc", "deck"] as const) {
    e.updateDeck("Course", { config: { newOrder } });
    const tree = e.deckTree().find((d) => d.name === "Course")!;
    const study = e.counts({ deck: "Course" });
    assert.deepEqual([tree.new, tree.locked], [study.new, study.locked]);
  }
});

test("equal totals do not hide prerequisite changes between deck reads", async (t) => {
  const e = await fixture(t);
  assert.equal(e.deckTree().find((d) => d.name === "Course")!.locked, 11);
  e.db.run("UPDATE item_tags SET tag = 'concept::other' WHERE item_id = 'q0'");
  assert.equal(e.deckTree().find((d) => d.name === "Course")!.locked, 0);
});

test("nested deck reads keep override variants distinct and release settings and presets on error", async (t) => {
  const e = await fixture(t);
  e.updateDeck("Course", { config: { newPerDay: 2 } });
  const expected = e.deck("Course");
  assert.throws(() => e.withDeckRead(() => {
    assert.deepEqual(e.withDeckRead(() => e.deck("Course")), expected);
    assert.equal(e.configFor("Course::1").newPerDay, 2);
    throw new Error("stop");
  }), /stop/);
  e.updateSettings({ newPerDay: 13 });
  e.savePreset({ id: "course", name: "Course", config: { newPerDay: 9 } });
  e.updateDeck("Course", { config: {} });
  const result = e.withDeckRead(() => e.deck("Course"));
  assert.equal(result.resolved.newPerDay, 9);
  assert.equal(result.presetBase.newPerDay, 13);
});
