import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";
import { run } from "../src/cli/run.ts";
import "../src/cli/commands/index.ts";

function scratch(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "etude-batch-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, db: join(dir, "etude.db") };
}

async function open(t: TestContext) {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  return e;
}

const draft = (id: string, deck = "Study") => ({ id, deck, type: "basic", fields: { front: id, back: "Answer" } });
const pair = { id: "pair", name: "Pair", faces: ["one", "two"], fields: [{ name: "front", kind: "markdown" as const }], template: { html: "{{front}}" }, grader: { kind: "self" as const } };

test("create-only returns actual faces, reconciles a lost receipt after rating and never edits on conflict", async (t) => {
  const e = await open(t);
  e.ensureDeck("Study");
  e.saveType(pair);
  const input = { ...draft("batch.1", "study :: First"), type: pair.id, fields: { front: "One", extra: { a: 1, b: 2 } }, tags: ["a b", "a-b"] };
  const receipt = e.createItem(input);
  const cardIds = e.item(input.id).cards.map((c) => c.id);
  assert.equal(cardIds.length, 2);
  assert.deepEqual(receipt, { itemId: input.id, deck: "Study::First", cardIds, created: true });
  e.rate(cardIds[0], 4);
  const before = e.item(input.id);
  const retry = e.createItem({ ...input, fields: { extra: { b: 2, a: 1 }, front: "One" }, tags: ["a-b"] });
  assert.deepEqual(retry, { ...receipt, created: false });
  for (const change of [{ deck: "Other::Child" }, { notes: "different" }, { fields: { front: "changed" } }, { archived: true }]) {
    assert.throws(() => e.createItem({ ...input, ...change }), { status: 409 });
  }
  assert.throws(() => e.deck("Other"), { status: 404 });
  const after = e.item(input.id);
  assert.equal(after.updated, before.updated);
  assert.deepEqual(after.fields, before.fields);
  assert.deepEqual(after.reviews, before.reviews);
  assert.deepEqual(after.cards.map((c) => c.id), cardIds);
  assert.equal(e.upsertItem({ ...input, notes: "intentional edit" }), "updated");
  assert.equal(e.item(input.id).notes, "intentional edit");
});

test("a failed second face rolls back the first face, tags, item and entire deck path", async (t) => {
  const e = await open(t);
  e.saveType(pair);
  e.db.sql.exec("CREATE TRIGGER reject_face BEFORE INSERT ON cards WHEN NEW.face = 'two' BEGIN SELECT RAISE(ABORT, 'second face rejected'); END;");
  const input = { id: "abort", deck: "Empty::Child", type: pair.id, fields: { front: "One" }, tags: ["example"] };
  assert.throws(() => e.createItem(input), /second face rejected/);
  assert.throws(() => e.deck("Empty"), { status: 404 });
  assert.throws(() => e.item(input.id), { status: 404 });
  assert.equal(e.db.all("SELECT * FROM cards WHERE item_id = ?", input.id).length, 0);
  assert.equal(e.db.all("SELECT * FROM item_tags WHERE item_id = ?", input.id).length, 0);
  e.db.sql.exec("DROP TRIGGER reject_face");
  assert.equal(e.createItem(input).cardIds.length, 2);
});

test("batch intersects descendants, ignores duplicates and missing cards, and never widens on fallback", async (t) => {
  const e = await open(t);
  const [unrelated] = e.createItem(draft("other", "Study::Other")).cardIds;
  const [saved] = e.createItem(draft("saved", "Study::Unit::Part")).cardIds;
  const [outside] = e.createItem(draft("outside", "Study2")).cardIds;
  const scope = { deck: "Study", allowedCardIds: [outside, saved, saved, 99999] };
  assert.equal(e.counts(scope).new, 1);
  assert.equal(e.counts({ allowedCardIds: scope.allowedCardIds }).new, 2);
  assert.equal(e.next(scope, { exclude: saved }).card?.cardId, saved);
  assert.equal(e.next({ ...scope, ahead: true }).card?.cardId, saved);
  assert.equal(e.next({ ...scope, allowedCardIds: [] }).card, null);
  assert.equal(e.next({ ...scope, allowedCardIds: [99999] }).card, null);
  e.rate(unrelated, 1);
  assert.equal(e.next(scope).card?.cardId, saved);
  e.rate(saved, 1);
  assert.equal(e.next(scope, { exclude: saved }).card?.cardId, saved, "learning fallback");
  e.setSuspended([saved], true);
  assert.equal(e.next(scope).card, null);
  e.setSuspended([saved], false);
  e.deleteItems(["saved"]);
  assert.equal(e.next(scope).card, null);
});

test("sibling burial, next due and Undo are recomputed within the same batch", async (t) => {
  const e = await open(t);
  e.saveType(pair);
  const [unrelated] = e.createItem(draft("other")).cardIds;
  const [one, two] = e.createItem({ id: "twins", type: pair.id, deck: "Study", fields: { front: "one" } }).cardIds;
  const scope = { deck: "Study", allowedCardIds: [one, two] };
  e.setDue([unrelated], new Date(Date.now() + 3600_000));
  assert.equal(e.counts(scope).nextDue, null);
  assert.equal(e.counts(scope).new, 2);
  e.rate(one, 4);
  assert.equal(e.counts(scope).new, 0);
  assert.equal(e.counts(scope).doneToday, 1);
  assert.equal(e.next(scope).card, null);
  assert.equal(e.counts({ allowedCardIds: [two] }).nextDue, null);
  assert.equal(e.undo()?.cardId, one);
  assert.equal(e.counts(scope).doneToday, 0);
  assert.equal(e.counts(scope).new, 2);
  assert.equal(e.next(scope, { exclude: one }).card?.cardId, two);
});

test("daily caps are allocated before intersection and spent by other descendants", async (t) => {
  const e = await open(t);
  const [first] = e.createItem(draft("first", "Study::A")).cardIds;
  const [later] = e.createItem(draft("later", "Study::B")).cardIds;
  const scope = { deck: "Study", allowedCardIds: [later] };
  e.updateDeck("Study", { config: { newPerDay: 1, reviewsPerDay: 1 } });
  assert.equal(e.counts(scope).new, 0, "an unsaved card occupies today's only slot");
  e.rate(first, 4);
  assert.equal(e.counts(scope).new, 0, "outside rating spent today's new allowance");
  assert.equal(e.next(scope).card, null);
  e.rate(later, 4);
  e.setDue([first], new Date(Date.now() - 7200_000));
  e.setDue([later], new Date(Date.now() - 3600_000));
  assert.equal(e.counts({ deck: "Study" }).review, 1);
  assert.equal(e.counts(scope).review, 0);
  e.rate(first, 4);
  assert.equal(e.counts(scope).review, 0, "outside review spent today's review allowance");
  assert.equal(e.next(scope).card, null);
  e.updateDeck("Study", { config: { reviewsPerDay: 2 } });
  assert.equal(e.next(scope).card?.cardId, later);
});

test("a batch cannot skip prerequisites or show unrelated lock reasons", async (t) => {
  const e = await open(t);
  const [base] = e.createItem({ ...draft("base"), tags: ["concept::base"] }).cardIds;
  const [locked] = e.createItem({ ...draft("dependent"), tags: ["needs::base"] }).cardIds;
  e.updateDeck("Study", { config: { prerequisites: true } });
  assert.equal(e.counts({ deck: "Study", allowedCardIds: [base] }).locked, 0);
  const result = e.next({ deck: "Study", allowedCardIds: [locked] });
  assert.equal(result.counts.locked, 1);
  assert.equal(result.card, null);
});

test("JSON create and scoped study routes validate batches, preserve GET and intentional PUT", async (t) => {
  const e = await open(t);
  const app = createApp(e);
  const send = (path: string, body: unknown, method = "POST") => app.request(`/api/${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const input = draft("demo.1");
  const receipt = await (await send("items", { ...input, createOnly: true })).json();
  assert.deepEqual(receipt, { itemId: input.id, deck: "Study", cardIds: [e.item(input.id).cards[0].id], created: true });
  assert.deepEqual(await (await send("items", input)).json(), { ...receipt, created: false });
  assert.equal((await send("items", { ...input, source: "different" })).status, 409);
  assert.equal((await send(`items/${input.id}`, { ...input, source: "different", createOnly: true }, "PUT")).status, 409);
  assert.equal((await send("items", { ...input, createOnly: false })).status, 400);
  assert.equal((await send("items", { ...input, id: "bad id" })).status, 400);
  assert.equal((await send("items", { ...input, id: 42 })).status, 400);
  assert.equal((await (await send(`items/${input.id}`, { ...input, source: "edited" }, "PUT")).json()).result, "updated");
  const { cardIds } = e.createItem(draft("second"));
  const scope = { deck: "Study", allowedCardIds: cardIds };
  const counts = await (await send("study/counts", scope)).json();
  assert.equal(counts.new, 1);
  const next = await (await send("study/next", { ...scope, exclude: cardIds[0] })).json();
  assert.deepEqual(next.counts, counts);
  assert.equal(next.card.cardId, cardIds[0]);
  assert.equal((await (await send("study/next", { ...scope, q: "id:demo.1" })).json()).card, null);
  assert.equal((await (await send("study/next", { allowedCardIds: [] })).json()).card, null);
  for (const allowedCardIds of [undefined, null, "1", ["1"], [0], [-1], [1.5], [Number.MAX_SAFE_INTEGER + 1], Array(1001).fill(1)]) {
    for (const verb of ["counts", "next"]) assert.equal((await send(`study/${verb}`, { allowedCardIds })).status, 400);
  }
  assert.equal((await (await app.request("/api/study/counts?deck=Study")).json()).new, 2);
  assert.equal((await (await app.request("/api/study/next?deck=Study")).json()).card.itemId, input.id);
});

test("CLI create-only, retry, conflict, upsert and scoped counts/next", async (t) => {
  const { dir, db } = scratch(t);
  const cli = async (...argv: string[]) => {
    let out = "", err = "";
    const code = await run(["--db", db, ...argv, "--json"], { stdout: (x) => (out += x), stderr: (x) => (err += x), stdin: () => "", isTTY: false, env: { ETUDE_HOME: dir } });
    return { code, data: out.trim() ? JSON.parse(out) : null, err };
  };
  const add = ["item", "add", "--deck", "Study", "--id", "a", "--front", "A", "--back", "B"];
  const first = await cli(...add, "--create-only");
  assert.equal(first.code, 0, first.err);
  assert.equal(first.data.created, true);
  assert.deepEqual((await cli(...add, "--create-only")).data, { ...first.data, created: false });
  assert.match((await cli(...add, "--create-only", "--notes", "changed")).err, /conflict/);
  assert.notEqual((await cli(...add, "--create-only", "--upsert")).code, 0);
  assert.equal((await cli(...add, "--upsert", "--notes", "changed")).data.result, "updated");
  const [id] = first.data.cardIds;
  assert.equal((await cli("study", "counts", "--card-ids", `${id},${id}`)).data.new, 1);
  assert.equal((await cli("study", "next", "--card-ids", String(id))).data.card.cardId, id);
  assert.equal((await cli("study", "next", "--card-ids", "99999")).data.card, null);
  assert.notEqual((await cli("study", "counts", "--card-ids", "1,,2")).code, 0);
});
