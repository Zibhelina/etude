import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";

const four = { id: "four", name: "Four", faces: ["a", "new", "review", "learning"], fields: [{ name: "front", kind: "markdown" as const }], template: { html: "{{front}}" }, grader: { kind: "self" as const } };

/** Rates face "a" of an item whose other faces are new, due for review and in learning; returns the faces that got buried. */
async function buriedAfterRating(t: { after(fn: () => void): void }, config: Record<string, boolean>) {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-bury-"));
  const e = await Etude.open(join(dir, "etude.db"));
  t.after(() => e.close());
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  e.saveType(four);
  e.upsertItem({ id: "x", type: "four", deck: "D", fields: { front: "x" } });
  e.updateDeck("D", { config });
  const id = (face: string) => e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'x' AND face = ?", face)!.id;
  const past = new Date(Date.now() - 3600_000).toISOString();
  e.db.run("UPDATE cards SET state = 2, due = ?, scheduled_days = 5, stability = 5, difficulty = 5, reps = 3, last_review = ? WHERE id = ?", past, past, id("review"));
  e.db.run("UPDATE cards SET state = 1, due = ?, reps = 1, last_review = ? WHERE id = ?", past, past, id("learning"));
  e.rate(id("a"), 3);
  return e.db.all<{ face: string }>("SELECT face FROM cards WHERE item_id = 'x' AND buried_until IS NOT NULL ORDER BY face").map((r) => r.face);
}

test("bury siblings: new siblings only by default", async (t) => {
  assert.deepEqual(await buriedAfterRating(t, {}), ["new"]);
});

test("bury siblings: review siblings have their own switch; learning siblings are left alone", async (t) => {
  assert.deepEqual(await buriedAfterRating(t, { burySiblings: false, buryReviewSiblings: true }), ["review"]);
  assert.deepEqual(await buriedAfterRating(t, { buryReviewSiblings: true }), ["new", "review"]);
  assert.deepEqual(await buriedAfterRating(t, { burySiblings: false }), []);
});
