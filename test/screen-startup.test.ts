import assert from "node:assert/strict";
import { test } from "node:test";
import { Etude } from "../src/core/engine.ts";
import { buildHomeSummary } from "../src/core/home.ts";
import { createApp } from "../src/server/app.ts";

test("activity probes never build a queue, and the badge skips unrelated Home sections", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const app = createApp(e);
  const activity = async () => (await app.request("/api/collection/activity")).json();
  const queue = t.mock.method(e, "deckTree");
  const agenda = t.mock.method(e, "agenda");
  assert.deepEqual(await activity(), { hasReviews: false, hasCalendarEvents: false });
  e.calendar.createEvent({ calendarId: e.calendar.listCalendars()[0].id, startAt: "2038-06-01", allDay: true, title: "Future" });
  assert.deepEqual(await activity(), { hasReviews: false, hasCalendarEvents: true });
  assert.equal(queue.mock.callCount(), 0);
  e.upsertItem({ id: "one", type: "basic", deck: "Root::Leaf", fields: { front: "A", back: "B" } });
  const badge = await (await app.request("/api/study/due-badge")).json();
  assert.equal(agenda.mock.callCount(), 0);
  const summary = buildHomeSummary(e);
  assert.equal(summary.today.dueTotal, 1);
  assert.deepEqual(badge, { dueTotal: summary.today.dueTotal, returning: summary.state === "returning" });
  assert.equal(buildHomeSummary(e), summary);
  assert.equal(agenda.mock.callCount(), 1);
  e.db.run("UPDATE cards SET suspended = 1");
  assert.deepEqual(await (await app.request("/api/study/due-badge")).json(), { dueTotal: 0, returning: false });
  assert.equal(buildHomeSummary(e).today.dueTotal, 0);
});

test("Stats reuses the same view but not a different time window, mutation or relative search", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const app = createApp(e);
  const stats = t.mock.method(e, "stats");
  const get = async (suffix: string) => {
    const res = await app.request(`/api/stats${suffix}`);
    assert.equal(res.status, 200);
    return res.json();
  };
  assert.deepEqual(await get(""), await get(""));
  assert.equal(stats.mock.callCount(), 1);
  await get("?days=7");
  e.upsertItem({ id: "item", type: "basic", deck: "Deck", fields: { front: "X", back: "Y" } });
  await get("?days=7");
  await get("?q=is:due");
  await get("?q=is:due");
  assert.equal(stats.mock.callCount(), 5);
});
