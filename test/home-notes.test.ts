import assert from "node:assert/strict";
import { it } from "node:test";
import { homeNotes, homeShelfNotes } from "../web/src/lib/home-notes.ts";

const page = {
  kind: "page" as const, id: "cell", title: "Diffusion", icon: null,
  excerpt: "Passive transport", updatedAt: "2026-01-01",
};
const canvas = {
  kind: "canvas" as const, id: "map", title: "Cell", icon: null, itemCount: 8, updatedAt: "2026-01-02",
};
const pins = Array.from({ length: 6 }, (_, i) => ({ id: String(i), title: String(i), updated: "2025-12-01" }));

it("keeps pin order and recent previews without duplicating a pinned note", () => {
  const result = homeNotes([pins[1], { ...pins[0], id: "cell", title: "" }], [canvas, page], false);
  assert.deepEqual(result.notes.map((n) => n.id), ["1", "cell", "map"]);
  assert.equal(result.notes[1].title, page.title);
  assert.equal(result.notes[1].preview, page);
  assert.equal(result.notes[1].updated, pins[0].updated);
  assert.equal(result.notes[2].pinned, false);
  assert.equal(result.hidden, 0);
});

it("reserves space for recent notes in visit order and expands to all pins", () => {
  const chat = { kind: "chat" as const, id: "thread", title: "", preview: "", updatedAt: "2026-01-03" };
  const items = [page, chat, canvas];
  const result = homeNotes(pins, items, false);
  assert.deepEqual(result.notes.map((n) => n.id), ["0", "1", "map", "cell"]);
  assert.equal(result.hidden, 4);
  assert.equal(homeNotes(pins, items, true).notes.length, 8);
  assert.deepEqual(homeNotes([], [chat], false), { notes: [], hidden: 0 });
  assert.equal(items[0], page);
});

it("fills the shelf slots without repeating pins or recently opened notes", () => {
  const pinned = { ...pins[0], pinned: "2026-01-01" };
  const recent = { ...pins[1], id: canvas.id, title: canvas.title, opened: "2026-01-03" };
  const shelf = homeShelfNotes([pinned], [page, canvas], [pinned, recent, ...pins.slice(2)]);
  assert.deepEqual(shelf.map((n) => n.id), ["0", "map", "cell", "2", "3", "4", "5"]);
  assert.equal(shelf[0], pinned);
  assert.equal(shelf[1], recent);
  assert.equal(shelf[2].title, page.title);
  const manyPins = Array.from({ length: 15 }, (_, i) => ({ id: String(i), title: String(i), updated: "2025-12-01" }));
  assert.equal(homeShelfNotes(manyPins, [], []).length, 12);
  assert.equal(homeShelfNotes(manyPins, [], [], 4).length, 4);
  assert.deepEqual(homeShelfNotes([], [], []), []);
});
