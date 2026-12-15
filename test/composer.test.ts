import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { Etude } from "../src/core/engine.ts";
import { archivedPath, destination, draftId, receiptGroups, saveRows } from "../web/src/lib/composer.ts";

const deck = { id: 1, name: "Spanish", mode: "study" as const, archived: false };

test("composer destinations require an explicit choice, not a name heuristic or due rank", () => {
  const tutorial = { ...deck, name: "Renamed examples", examples: true };
  const personal = { ...deck, name: "Notes", id: 2 };
  const retired = { ...deck, name: "Retired", archived: true };
  assert.ok(archivedPath("retired :: Unit 2", [retired]));
  assert.equal(destination([retired, tutorial, { ...deck, mode: "watch" }], "Minhas cartas").name, "Minhas cartas");
  assert.equal(destination([tutorial, personal], "My cards").id, 2);
  assert.equal(destination([deck, personal], "My cards").name, "");
  assert.equal(destination([deck, personal], "My cards", undefined, personal).id, 2);
  assert.equal(destination([deck, personal], "My cards", "Spanish", personal).id, 1);
});

test("receipts group real numeric faces, deduplicate retries and bound scoped requests", () => {
  const item = { itemId: "a", deck: "A", created: true, cardIds: [4, 9] };
  const groups = receiptGroups([item, { ...item, created: false }, { ...item, deck: "B", cardIds: Array.from({ length: 1001 }, (_, i) => i + 10) }]);
  assert.deepEqual(groups[0], { deck: "A", cardIds: [4, 9] });
  assert.deepEqual(groups.map((g) => g.cardIds.length), [2, 1000, 1]);
});

test("paste retry after losing receipt seven reconciles all ten IDs and honors the deck limit", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const id = e.ensureDeck(deck.name);
  e.updateDeck(id, { config: { newPerDay: 7 } });
  const rows = Array.from({ length: 10 }, () => draftId());
  const confirmed: ReturnType<typeof e.createItem>[] = [];
  const write = async (key: string) => e.createItem({ id: key, type: "basic", deck: deck.name, fields: { front: key, back: "answer" }, expectedDeckId: id });
  const first = await saveRows(rows, async (key) => {
    const receipt = await write(key);
    if (key === rows[6]) throw new Error("lost response");
    return receipt;
  }, (r) => confirmed.push(r));
  assert.deepEqual(first.remaining, rows.slice(6));
  await saveRows(first.remaining, write, (r) => confirmed.push(r));
  assert.equal(confirmed[6].created, false);
  const [group] = receiptGroups(confirmed);
  assert.equal(group.cardIds.length, 10);
  assert.equal(e.deckTree()[0].cards, 10);
  assert.equal(e.counts({ deck: group.deck, allowedCardIds: group.cardIds }).new, 7);
});

test("staged deck creation doesn't merge with a concurrent create or enter an archived parent", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const row = { id: draftId(), deck: "My cards", type: "basic", fields: { front: "Words", back: "More words" }, expectedDeckId: null };
  const saved = e.createItem(row);
  assert.equal(e.createItem(row).created, false);
  assert.throws(() => e.createItem({ ...row, id: draftId() }), { status: 409 });
  assert.throws(() => e.createItem({ ...row, id: draftId(), expectedDeckId: saved.deckId! + 1 }), { status: 409 });
  e.setDeckArchived(row.deck, true);
  assert.throws(() => e.createItem({ ...row, id: draftId(), deck: "My cards::New" }), { status: 409 });
  assert.throws(() => e.deck("My cards::New"), { status: 404 });
});

test("scoped Undo cannot remove an intervening review and a stale deck cannot be merged", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const deck = "Terms";
  e.createDeck(deck);
  assert.throws(() => e.createDeck("terms"), { status: 409 });
  const rate = (id: string) => e.rate(e.createItem({ id, type: "basic", deck, fields: { front: id, back: "answer" } }).cardIds[0], 3);
  const first = rate("first"), other = rate("other");
  assert.throws(() => e.undo(first.reviewId), { status: 409 });
  assert.equal(e.undo(other.reviewId)?.itemId, "other");
  assert.equal(e.undo(first.reviewId)?.itemId, "first");
});

test("all shipped locales and context cover every manual creation and first review key", () => {
  const path = new URL("../i18n/locales/", import.meta.url);
  const keys = (file: string) => Object.keys(JSON.parse(readFileSync(new URL(file, path), "utf8"))).filter((k) => /^(compose|reviewGuide|deckEntry|cardFields|cardGrouping|visualCard|pasteGrid)\./.test(k)).sort();
  const expected = keys("en.json");
  assert.ok(expected.includes("compose.studyThese"));
  for (const file of readdirSync(path).filter((f) => /^(?:[a-z]{2}(?:-[A-Z]{2})?|en\.context)\.json$/.test(f))) assert.deepEqual(keys(file), expected, file);
});

test("single-card inline field toolbar buttons skip Tab order so Question tabs straight to Answer", () => {
  const src = readFileSync(new URL("../web/src/components/live-editor.tsx", import.meta.url), "utf8");
  const toolsBlock = src.match(/<div className="cf-tools">([\s\S]*?)<\/div>/);
  assert.ok(toolsBlock, "expected .cf-tools block in live-editor.tsx");
  const buttons = [...toolsBlock[1].matchAll(/<button\b[^>]*>/g)];
  assert.equal(buttons.length, 2, "expected Add image and Source buttons in .cf-tools");
  for (const [tag] of buttons) {
    assert.match(tag, /\btabIndex=\{-1\}/, `expected tabIndex={-1} on ${tag}`);
  }
});
