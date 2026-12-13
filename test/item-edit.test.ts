import { test } from "node:test";
import assert from "node:assert/strict";
import { Etude } from "../src/core/engine.ts";
import { editable, itemEditBase, mergeItemEdit } from "../src/core/item-edit.ts";
import { createApp } from "../src/server/app.ts";

const original = {
  id: "q", type: "basic", deck: "D", fields: { front: "Question", back: "Answer" },
  tags: ["keep", "remove"], source: "Book", notes: "Note",
};

test("edits preserve concurrent changes, card identity and scheduling, including on retry", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const app = createApp(e, { webDist: null });
  const put = (body: unknown) => app.request("/api/items/q", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  assert.equal((await put(original)).status, 200);
  const editBase = itemEditBase(e.item("q"));
  e.rate(e.item("q").cards[0].id, 3);
  const latest = { ...original, deck: "Moved", archived: true, source: "New source", tags: ["remove", "remote"],
    fields: { ...original.fields, front: "New front" } };
  assert.equal((await put(latest)).status, 200);
  const snapshot = () => ({
    cards: e.db.all("SELECT * FROM cards"), reviews: e.db.all("SELECT * FROM reviews"),
  });
  const before = snapshot();
  const local = { ...original, editBase, fields: { ...original.fields, back: "New back" },
    notes: "New note", tags: ["keep", "local"] };
  for (const result of ["updated", "unchanged"]) {
    const response = await put(local);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).result, result);
    const saved = e.item("q");
    assert.equal(saved.archived, true);
    assert.deepEqual(editable(saved), {
      ...editable(latest), fields: { front: "New front", back: "New back" },
      tags: ["remote", "local"], notes: "New note",
    });
    assert.deepEqual(snapshot(), before);
  }
});

test("a stale form cannot overwrite conflicting changes, partially apply a move, or revive a deletion", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  e.upsertItem(original);
  const editBase = itemEditBase(e.item("q"));
  const app = createApp(e, { webDist: null });
  const put = (change: object) => app.request("/api/items/q", {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...original, editBase, deck: "Conflicting move", ...change }),
  });
  e.upsertItem({ ...original, notes: "B", fields: { ...original.fields, front: "New" } });
  const before = e.item("q");
  for (const change of [
    { fields: { ...original.fields, front: "Other" } }, { notes: "A" }, { type: "typed" },
    { editBase: { ...editBase, created: "other" } },
  ]) {
    assert.equal((await put(change)).status, 409);
    assert.deepEqual(e.item("q"), before);
  }
  assert.equal((await put({ editBase: {} })).status, 400);
  assert.equal(e.db.get("SELECT id FROM decks WHERE name = ?", "Conflicting move"), undefined);
  e.deleteItems(["q"]);
  assert.equal((await put({})).status, 409);
  assert.throws(() => e.item("q"), /unknown item/);
});

test("compare structured fields by value and distinguish omissions from explicit null", () => {
  const base = { ...original, fields: { extra: { a: 1, b: 2 }, optional: null } };
  const edit = { ...original, fields: { extra: { b: 2, a: 1 } }, tags: ["remove", "keep"] };
  const latest = { ...base, fields: { ...base.fields, extra: { a: 3 }, newKey: 4 } };
  assert.deepEqual(mergeItemEdit(base, edit, latest), {
    ...editable(edit), fields: { extra: { a: 3 }, newKey: 4 },
  });
  assert.equal(mergeItemEdit(base, edit, { ...latest, fields: { ...latest.fields, optional: 1 } }), null);
});
