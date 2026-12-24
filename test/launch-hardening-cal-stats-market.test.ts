import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";
import { libraryDueBadge } from "../src/core/home.ts";
import { marketDeckFor } from "../src/core/feedback.ts";
import { pluginsFor } from "../src/core/plugins.ts";
import {
  MAX_COVER_BYTES,
  MarketError,
  buildIndex,
  entryJson,
  entryPath,
  fetchCover,
  findInstalled,
  forgetInstall,
  installFile,
  installState,
  installedEntries,
  metaOf,
  type MarketFile,
} from "../src/core/market.ts";
import {
  addTask,
  clearScheduledByEventIds,
  computeEventDurationMin,
  getTasksForDay,
  markTaskScheduled,
  parseDailyPlanStore,
  serializeDailyPlanStore,
  suggestTimeBlockSlot,
  updateScheduledByEventId,
  type DailyPlanStore,
} from "../web/src/pages/calendar/daily-planner-model.ts";

function makeTempDir(prefix: string): string {
  return mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), prefix));
}

async function openTempEtude(t: test.TestContext): Promise<{ e: Etude; root: string }> {
  const root = makeTempDir("etude-lh-csm-");
  const e = await Etude.open(join(root, "etude.db"), { home: join(root, "home") });
  t.after(() => {
    e.close();
    rmSync(root, { recursive: true, force: true });
  });
  return { e, root };
}

// ============================================================
// 1. Daily Planner model: custom durations, sync, late-night slots
// ============================================================

test("daily planner: preserves custom event durations, updates by eventId, and clears deleted calendar events", () => {
  assert.equal(computeEventDurationMin("2026-12-24T10:00:00.000Z", "2026-12-24T10:45:00.000Z", false), 45);
  assert.equal(computeEventDurationMin("2026-12-24T10:00:00.000Z", "2026-12-24T12:15:00.000Z", false), 135);
  assert.equal(computeEventDurationMin("2026-12-24", "2026-12-25", true), null);
  assert.equal(computeEventDurationMin("2026-12-24T10:00:00.000Z", "2026-12-24T10:00:00.000Z", false), null);
  assert.equal(computeEventDurationMin("bad", "2026-12-24T10:00:00.000Z", false), null);

  let store: DailyPlanStore = {};
  store = addTask(store, "2026-12-24", "Deep work", { id: "t1" }).store;
  store = addTask(store, "2026-12-24", "Review notes", { id: "t2" }).store;
  store = markTaskScheduled(store, "2026-12-24", "t1", {
    eventId: "ev-1",
    startAt: "2026-12-24T09:00:00.000Z",
    durationMin: 45,
  });
  store = markTaskScheduled(store, "2026-12-24", "t2", {
    eventId: "ev-2",
    startAt: "2026-12-24T11:00:00.000Z",
    durationMin: 90,
  });

  // Round-trip through storage serializer keeps custom durations intact.
  const roundTripped = parseDailyPlanStore(serializeDailyPlanStore(store));
  assert.equal(getTasksForDay(roundTripped, "2026-12-24")[0].scheduledDurationMin, 45);
  assert.equal(getTasksForDay(roundTripped, "2026-12-24")[1].scheduledDurationMin, 90);

  // Drag/resize/edit on the calendar syncs startAt + custom duration back onto the task.
  const resized = updateScheduledByEventId(roundTripped, "ev-1", {
    startAt: "2026-12-24T14:30:00.000Z",
    durationMin: 75,
  });
  const t1 = getTasksForDay(resized, "2026-12-24")[0];
  assert.equal(t1.scheduledEventId, "ev-1");
  assert.equal(t1.scheduledStartAt, "2026-12-24T14:30:00.000Z");
  assert.equal(t1.scheduledDurationMin, 75);

  // Switching the event to all-day clears durationMin while keeping the date startAt.
  const allDay = updateScheduledByEventId(resized, "ev-1", {
    startAt: "2026-12-24",
    durationMin: null,
  });
  assert.equal(getTasksForDay(allDay, "2026-12-24")[0].scheduledStartAt, "2026-12-24");
  assert.equal(getTasksForDay(allDay, "2026-12-24")[0].scheduledDurationMin, undefined);

  // Deleting a calendar clears all tasks linked to any of its events.
  const cleared = clearScheduledByEventIds(allDay, ["ev-1", "ev-2"]);
  assert.equal(getTasksForDay(cleared, "2026-12-24")[0].scheduledEventId, undefined);
  assert.equal(getTasksForDay(cleared, "2026-12-24")[1].scheduledEventId, undefined);
});

test("daily planner: suggestTimeBlockSlot never jumps into the past or overlaps busy late-night events", () => {
  const localIso = (y: number, m: number, d: number, hh: number, mm: number) =>
    new Date(y, m - 1, d, hh, mm, 0, 0).toISOString();

  // 21:40 with busy 22:00-23:00 -> must skip busy event and suggest 23:00-24:00
  const now2140 = new Date(2026, 11, 24, 21, 40, 0, 0);
  const slot1 = suggestTimeBlockSlot(
    "2026-12-24",
    [{ startAt: localIso(2026, 12, 24, 22, 0), endAt: localIso(2026, 12, 24, 23, 0), allDay: false }],
    60,
    now2140,
  );
  assert.equal(slot1.startAt, localIso(2026, 12, 24, 23, 0));
  assert.equal(slot1.endAt, localIso(2026, 12, 25, 0, 0));
  assert.ok(Date.parse(slot1.startAt) > now2140.getTime());

  // 22:15 with no events -> must pick 22:30-23:30 (not jump backwards to 22:00)
  const now2215 = new Date(2026, 11, 24, 22, 15, 0, 0);
  const slot2 = suggestTimeBlockSlot("2026-12-24", [], 60, now2215);
  assert.equal(slot2.startAt, localIso(2026, 12, 24, 22, 30));
  assert.equal(slot2.endAt, localIso(2026, 12, 24, 23, 30));
  assert.ok(Date.parse(slot2.startAt) > now2215.getTime());

  // 23:40 for 60m -> must roll forward to 00:00-01:00 next day instead of jumping backwards to 23:00
  const now2340 = new Date(2026, 11, 24, 23, 40, 0, 0);
  const slot3 = suggestTimeBlockSlot("2026-12-24", [], 60, now2340);
  assert.equal(slot3.startAt, localIso(2026, 12, 25, 0, 0));
  assert.equal(slot3.endAt, localIso(2026, 12, 25, 1, 0));
  assert.ok(Date.parse(slot3.startAt) > now2340.getTime());

  // 23:15 for 30m with busy 23:30-00:00 -> must skip busy and pick 00:00-00:30 next day
  const now2315 = new Date(2026, 11, 24, 23, 15, 0, 0);
  const slot4 = suggestTimeBlockSlot(
    "2026-12-24",
    [{ startAt: localIso(2026, 12, 24, 23, 30), endAt: localIso(2026, 12, 25, 0, 0), allDay: false }],
    30,
    now2315,
  );
  assert.equal(slot4.startAt, localIso(2026, 12, 25, 0, 0));
  assert.equal(slot4.endAt, localIso(2026, 12, 25, 0, 30));
});

// ============================================================
// 2. Calendar UNTIL recurring shift + allDay timezone toggle
// ============================================================

test("calendar: moving a recurring event with UNTIL in scope=all or scope=following shifts UNTIL instead of vanishing", async (t) => {
  const { e } = await openTempEtude(t);
  const cal = e.calendar;

  // Timed series: June 1..5 at 10:00Z (5 occurrences)
  const timed = cal.createEvent({
    title: "Standup",
    startAt: "2026-06-01T10:00:00.000Z",
    endAt: "2026-06-01T10:30:00.000Z",
    timezone: "UTC",
    rrule: "FREQ=DAILY;UNTIL=20260605T100000Z",
  });
  assert.equal(cal.listEvents({ start: "2026-06-01", end: "2026-06-30" }).length, 5);

  // Move whole series forward past original UNTIL (June 1 -> June 11) via scope="all"
  const movedAll = cal.updateEvent(timed.id, { startAt: "2026-06-11T10:00:00.000Z" }, "all");
  assert.match(movedAll.rrule ?? "", /UNTIL=20260615T100000Z/);
  const occAfterAll = cal.listEvents({ start: "2026-06-01", end: "2026-06-30" });
  assert.equal(occAfterAll.length, 5);
  assert.equal(occAfterAll[0].startAt, "2026-06-11T10:00:00.000Z");
  assert.equal(occAfterAll[4].startAt, "2026-06-15T10:00:00.000Z");

  // Split at June 13 via scope="following" and move June 13..15 forward to June 20..22
  const movedFollowing = cal.updateEvent(
    timed.id,
    { startAt: "2026-06-20T12:00:00.000Z" },
    "following",
    "2026-06-13T10:00:00.000Z",
  );
  assert.match(movedFollowing.rrule ?? "", /UNTIL=20260622T120000Z/);
  const occAfterSplit = cal.listEvents({ start: "2026-06-01", end: "2026-06-30" });
  // 2 earlier (June 11, 12) + 3 shifted following (June 20, 21, 22)
  assert.equal(occAfterSplit.length, 5);
  assert.deepEqual(
    occAfterSplit.map((o) => o.startAt),
    [
      "2026-06-11T10:00:00.000Z",
      "2026-06-12T10:00:00.000Z",
      "2026-06-20T12:00:00.000Z",
      "2026-06-21T12:00:00.000Z",
      "2026-06-22T12:00:00.000Z",
    ],
  );

  // All-day series with UNTIL moved forward via scope="all" with occurrenceKey
  const allDay = cal.createEvent({
    title: "Sprint",
    startAt: "2026-07-01",
    endAt: "2026-07-02",
    allDay: true,
    rrule: "FREQ=DAILY;UNTIL=20260703",
  });
  const movedAllDay = cal.updateEvent(allDay.id, { startAt: "2026-07-12" }, "all", "2026-07-02");
  assert.equal(movedAllDay.startAt, "2026-07-11");
  assert.match(movedAllDay.rrule ?? "", /UNTIL=20260713/);
  const allDayOcc = cal.listEvents({ start: "2026-07-01", end: "2026-07-31" });
  assert.deepEqual(allDayOcc.map((o) => o.startAt), ["2026-07-11", "2026-07-12", "2026-07-13"]);
});

test("calendar: toggling allDay=true without explicit startAt respects target.timezone wall-clock day", async (t) => {
  const { e } = await openTempEtude(t);
  const cal = e.calendar;

  // 2026-06-15T03:00:00Z is 2026-06-14 20:00 in America/Los_Angeles (UTC-7), and 2026-06-15 12:00 in Asia/Tokyo (UTC+9).
  const la = cal.createEvent({
    title: "LA Evening",
    startAt: "2026-06-15T03:00:00.000Z",
    endAt: "2026-06-15T04:00:00.000Z",
    timezone: "America/Los_Angeles",
  });
  const laAllDay = cal.updateEvent(la.id, { allDay: true }, "all");
  assert.equal(laAllDay.allDay, true);
  assert.equal(laAllDay.startAt, "2026-06-14");
  assert.equal(laAllDay.endAt, "2026-06-15");

  const tokyo = cal.createEvent({
    title: "Tokyo Morning",
    startAt: "2026-06-14T22:00:00.000Z",
    endAt: "2026-06-14T23:00:00.000Z",
    timezone: "Asia/Tokyo",
  });
  const tokyoAllDay = cal.updateEvent(tokyo.id, { allDay: true }, "all");
  assert.equal(tokyoAllDay.allDay, true);
  assert.equal(tokyoAllDay.startAt, "2026-06-15");
  assert.equal(tokyoAllDay.endAt, "2026-06-16");
});

// ============================================================
// 3. Calendar reviewForecast SQL query count <= 5
// ============================================================

test("calendar: reviewForecast runs in <= 5 SQL queries across 50+ decks and still respects drill schedulers", async (t) => {
  const { e } = await openTempEtude(t);
  const dueIso = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const startDay = e.studyDay(new Date());
  const endDay = e.studyDay(new Date(Date.now() + 10 * 86_400_000));

  for (let i = 0; i < 50; i++) {
    const deck = `Deck${i}`;
    e.upsertItem({ id: `it-${i}`, type: "basic", deck, fields: { front: `Q${i}`, back: `A${i}` } });
  }
  // Add a parent drill deck, a subdeck inheriting drill, and a subdeck overriding back to FSRS.
  e.upsertItem({ id: "drill-parent", type: "basic", deck: "Drills", fields: { front: "D1", back: "B1" } });
  e.upsertItem({ id: "drill-child", type: "basic", deck: "Drills::Sub", fields: { front: "D2", back: "B2" } });
  e.upsertItem({ id: "drill-override", type: "basic", deck: "Drills::Fsrs", fields: { front: "D3", back: "B3" } });
  e.updateDeck("Drills", { config: { scheduler: "drill", schedulerOptions: { perDay: 0 } } });
  e.updateDeck("Drills::Fsrs", { config: { scheduler: "fsrs" } });
  e.db.run("UPDATE cards SET state = 2, due = ?", dueIso);

  let queries = 0;
  const origAll = e.db.all.bind(e.db);
  const origGet = e.db.get.bind(e.db);
  e.db.all = ((...args: Parameters<typeof origAll>) => {
    queries++;
    return origAll(...args);
  }) as typeof e.db.all;
  e.db.get = ((...args: Parameters<typeof origGet>) => {
    queries++;
    return origGet(...args);
  }) as typeof e.db.get;

  try {
    const fc = e.calendar.reviewForecast(startDay, endDay);
    const total = Object.values(fc).reduce((a, b) => a + b, 0);
    // 50 regular decks + 1 Drills::Fsrs override = 51 (Drills and Drills::Sub excluded)
    assert.equal(total, 51);
    assert.ok(queries <= 5, `expected <= 5 SQL queries, ran ${queries}`);
  } finally {
    e.db.all = origAll;
    e.db.get = origGet;
  }
});

// ============================================================
// 4. Stats resilience on corrupt ts / Infinity stability + perf + Home cache
// ============================================================

test("stats: handles corrupt review timestamps, negative duration_ms, Infinity stability, and clamps bestStreak >= streak", async (t) => {
  const { e } = await openTempEtude(t);
  const { cardIds: [c1] } = e.createItem({ id: "c1", type: "basic", deck: "Math", fields: { front: "1+1", back: "2" } });
  const { cardIds: [c2] } = e.createItem({ id: "c2", type: "basic", deck: "Math", fields: { front: "2+2", back: "4" } });
  const { cardIds: [c3] } = e.createItem({ id: "c3", type: "basic", deck: "Math", fields: { front: "3+3", back: "6" } });

  // Build a 10-day streak ending today.
  const todayStart = e.dayStart(new Date());
  for (let i = 0; i < 10; i++) {
    const dt = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() - i, 12, 0, 0);
    const ts = dt.toISOString();
    e.db.run(
      "INSERT INTO reviews (card_id, ts, rating, state, duration_ms, practice, card_before, due_after) VALUES (?, ?, 3, 2, 1500, 0, '{}', ?)",
      c1,
      ts,
      ts,
    );
  }
  // Inject corrupt timestamp and negative duration_ms into reviews.
  e.db.run("INSERT INTO reviews (card_id, ts, rating, state, duration_ms, practice, card_before, due_after) VALUES (?, 'not-a-timestamp', 3, 2, -9000, 0, '{}', '2026-01-01T00:00:00.000Z')", c1);
  const nowIso = new Date().toISOString();
  e.db.run(
    "INSERT INTO reviews (card_id, ts, rating, state, duration_ms, practice, card_before, due_after) VALUES (?, ?, 3, 2, -5000, 0, '{}', ?)",
    c2,
    nowIso,
    nowIso,
  );
  // Inject Infinity stability (9e999 in SQLite) and corrupt last_review into cards.
  e.db.run("UPDATE cards SET state = 2, stability = 9e999, difficulty = 5, last_review = ? WHERE id = ?", new Date().toISOString(), c1);
  e.db.run("UPDATE cards SET state = 2, stability = 10, difficulty = 5, last_review = 'corrupt-date' WHERE id = ?", c2);
  e.db.run("UPDATE cards SET state = 2, stability = 5, difficulty = 4, last_review = ? WHERE id = ?", new Date().toISOString(), c3);

  // Querying with days=7 must not throw (previously threw TypeError -> HTTP 500) while keeping bestStreak scoped to the window.
  const st = e.stats({}, 7);
  assert.equal(st.streak, 10);
  assert.equal(st.bestStreak, 7);
  assert.ok(st.today.ms >= 0);
  assert.equal(st.hours.length, 24);
  assert.ok(Number.isFinite(st.recall ?? 0));

  const lib = e.libraryStats({}, 7);
  assert.equal(lib.streak, 10);
  assert.ok(lib.today.ms >= 0);

  // Archive summary sibling path must also survive corrupt stability / last_review.
  e.setDeckArchived("Math", true);
  const arch = e.archiveSummary();
  assert.equal(arch.length, 1);
  assert.ok(arch[0].recall === null || Number.isFinite(arch[0].recall));
});

test("home: libraryDueBadge caches repeated polls and invalidates on DB writes", async (t) => {
  const { e } = await openTempEtude(t);
  e.upsertItem({ id: "h1", type: "basic", deck: "Bio", fields: { front: "DNA", back: "Deoxyribonucleic acid" } });
  const first = libraryDueBadge(e);
  assert.equal(first.dueTotal, 1);

  let queries = 0;
  const origAll = e.db.all.bind(e.db);
  e.db.all = ((...args: Parameters<typeof origAll>) => {
    queries++;
    return origAll(...args);
  }) as typeof e.db.all;
  try {
    const badge = libraryDueBadge(e);
    assert.equal(badge.dueTotal, 1);
    assert.equal(badge.returning, false);
    assert.equal(queries, 0, `expected 0 db.all queries on cache hit, got ${queries}`);
  } finally {
    e.db.all = origAll;
  }

  // Writing a new item invalidates changeStamp and updates the badge.
  e.upsertItem({ id: "h2", type: "basic", deck: "Bio", fields: { front: "RNA", back: "Ribonucleic acid" } });
  assert.equal(libraryDueBadge(e).dueTotal, 2);
});

// ============================================================
// 5. Market: ${kind}/${id} keys, installGone across kinds, streaming cap, routes
// ============================================================

test("market: separates installed keys by kind/id, supports legacy fallback, and detects local deletion for all kinds", async (t) => {
  const { e } = await openTempEtude(t);

  const deckFile: MarketFile<"deck"> = {
    etudeMarket: 1,
    kind: "deck",
    id: "shared-slug",
    name: "Shared Deck",
    description: "",
    author: "tester",
    tags: [],
    version: "1.0.0",
    updated: "2026-12-01",
    content: {
      etude: "pack/1",
      decks: [{ name: "Shared Deck" }],
      items: [{ id: "sd-1", type: "basic", deck: "Shared Deck", fields: { front: "Q", back: "A" } }],
    },
  };
  const themeFile: MarketFile<"theme"> = {
    etudeMarket: 1,
    kind: "theme",
    id: "shared-slug",
    name: "Shared Theme",
    description: "",
    author: "tester",
    tags: [],
    version: "1.0.0",
    updated: "2026-12-01",
    content: {
      id: "shared-slug",
      name: "Shared Theme",
      scheme: "dark",
      vars: { "--background": "#101010", "--foreground": "#f0f0f0" },
    },
  };
  const typeFile: MarketFile<"type"> = {
    etudeMarket: 1,
    kind: "type",
    id: "custom-quiz",
    name: "Custom Quiz",
    description: "",
    author: "tester",
    tags: [],
    version: "1.0.0",
    updated: "2026-12-01",
    content: {
      etude: "pack/1",
      types: [
        {
          id: "custom-quiz",
          name: "Custom Quiz",
          description: "Quiz",
          fields: [{ name: "q", kind: "text" }, { name: "a", kind: "text" }],
          faces: ["main"],
          template: { html: "<div>{{q}}</div>", css: "", js: "" },
          grader: { kind: "self" },
        },
      ],
      items: [],
    },
  };
  const pluginFile: MarketFile<"plugin"> = {
    etudeMarket: 1,
    kind: "plugin",
    id: "hello-plug",
    name: "Hello Plugin",
    description: "",
    author: "tester",
    tags: [],
    version: "1.0.0",
    updated: "2026-12-01",
    content: {
      manifest: {
        etude: "plugin/1",
        id: "hello-plug",
        name: "Hello Plugin",
        version: "1.0.0",
        author: "tester",
        description: "Test plugin",
        main: "main.js",
        permissions: [],
        platforms: ["desktop", "web"],
      },
      files: { "main.js": "function activate() {}" },
    },
  };

  installFile(e, deckFile);
  installFile(e, themeFile);
  installFile(e, typeFile);
  installFile(e, pluginFile);

  const installed = installedEntries(e);
  assert.ok(installed["deck/shared-slug"]);
  assert.ok(installed["theme/shared-slug"]);
  assert.equal(installState(e, metaOf(deckFile)), "installed");
  assert.equal(installState(e, metaOf(themeFile)), "installed");
  assert.equal(installState(e, metaOf(typeFile)), "installed");
  assert.equal(installState(e, metaOf(pluginFile)), "installed");

  // Feedback attribution still resolves `${kind}/${id}` keys to clean slug.
  assert.deepEqual(marketDeckFor(e, "Shared Deck"), { slug: "shared-slug", version: "1.0.0" });

  // Forgetting by (id, kind) removes only that kind.
  assert.equal(forgetInstall(e, "shared-slug", "theme"), true);
  assert.equal(installState(e, metaOf(themeFile)), null);
  assert.equal(installState(e, metaOf(deckFile)), "installed");

  // Reinstall theme, then delete each local artifact -> installGone() detects deletion for all 4 kinds!
  const reTheme = installFile(e, themeFile);
  assert.equal(installState(e, metaOf(themeFile)), "installed");
  e.deleteTheme(reTheme.ids[0]);
  assert.equal(installState(e, metaOf(themeFile)), null);

  e.deleteDeck("Shared Deck", { items: true });
  assert.equal(installState(e, metaOf(deckFile)), null);

  e.deleteType("custom-quiz");
  assert.equal(installState(e, metaOf(typeFile)), null);

  pluginsFor(e).uninstall("hello-plug");
  assert.equal(installState(e, metaOf(pluginFile)), null);

  // Legacy bare-id key compatibility fallback on read.
  e.upsertItem({ id: "leg-1", type: "basic", deck: "Legacy Deck", fields: { front: "Q", back: "A" } });
  e.db.setSetting("market", {
    installed: {
      "legacy-slug": { kind: "deck", name: "Legacy Deck", version: "1.0.0", updated: "2026-01-01", at: "2026-01-01", ids: ["Legacy Deck"] },
    },
  });
  assert.ok(findInstalled(installedEntries(e), "deck", "legacy-slug"));
  assert.equal(findInstalled(installedEntries(e), "theme", "legacy-slug"), undefined);
});

test("market: HTTP /api/market returns distinct installedIds for same-id entries and /api/market/forget supports kind", async (t) => {
  const { e, root } = await openTempEtude(t);
  const catalog = join(root, "catalog");
  mkdirSync(join(catalog, "entries", "decks"), { recursive: true });
  mkdirSync(join(catalog, "entries", "themes"), { recursive: true });

  const deckFile: MarketFile<"deck"> = {
    etudeMarket: 1,
    kind: "deck",
    id: "aurora",
    name: "Aurora Deck",
    description: "",
    author: "tester",
    tags: [],
    version: "1.0.0",
    updated: "2026-12-01",
    content: {
      etude: "pack/1",
      decks: [{ name: "Aurora Deck" }],
      items: [{ id: "au-1", type: "basic", deck: "Aurora Deck", fields: { front: "Q", back: "A" } }],
    },
  };
  const themeFile: MarketFile<"theme"> = {
    etudeMarket: 1,
    kind: "theme",
    id: "aurora",
    name: "Aurora Theme",
    description: "",
    author: "tester",
    tags: [],
    version: "1.0.0",
    updated: "2026-12-01",
    content: { id: "aurora", name: "Aurora Theme", scheme: "dark", vars: { "--background": "#111", "--foreground": "#eee" } },
  };
  writeFileSync(join(catalog, entryPath("deck", "aurora")), entryJson(deckFile));
  writeFileSync(join(catalog, entryPath("theme", "aurora")), entryJson(themeFile));
  const { index, problems } = await buildIndex(catalog, { repo: "test/repo" });
  assert.deepEqual(problems, []);
  writeFileSync(join(catalog, "index.json"), JSON.stringify(index));

  e.updateSettings({ market: { url: catalog, repo: "test/repo" } });
  installFile(e, deckFile);
  installFile(e, themeFile);

  const app = createApp(e);
  const res = await app.request("/api/market");
  assert.equal(res.status, 200);
  const data = (await res.json()) as { entries: { kind: string; id: string; installed: string | null; installedIds: string[] }[] };
  const d = data.entries.find((x) => x.kind === "deck" && x.id === "aurora");
  const th = data.entries.find((x) => x.kind === "theme" && x.id === "aurora");
  assert.equal(d?.installed, "installed");
  assert.deepEqual(d?.installedIds, ["Aurora Deck"]);
  assert.equal(th?.installed, "installed");
  assert.deepEqual(th?.installedIds, ["aurora"]);

  // Forget only the theme via HTTP route.
  const forgetRes = await app.request("/api/market/forget", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: "aurora", kind: "theme" }),
  });
  assert.equal(forgetRes.status, 200);
  assert.deepEqual(await forgetRes.json(), { forgot: true });
  assert.equal(installState(e, metaOf(themeFile)), null);
  assert.equal(installState(e, metaOf(deckFile)), "installed");
});

test("market: fetchCover enforces streaming byte cap on chunked responses without Content-Length", async (t) => {
  let chunksSent = 0;
  const server = createServer((_req, res) => {
    // Chunked response without Content-Length that tries to stream far past MAX_COVER_BYTES.
    res.writeHead(200, { "content-type": "image/png" });
    const chunk = Buffer.alloc(64 * 1024, 0x41);
    const send = () => {
      if (res.destroyed || chunksSent >= 40) {
        res.end();
        return;
      }
      chunksSent++;
      res.write(chunk, () => {
        setImmediate(send);
      });
    };
    send();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const port = (server.address() as AddressInfo).port;

  await assert.rejects(
    () => fetchCover(`http://127.0.0.1:${port}`, "covers/decks/too-big.png"),
    (err: unknown) => err instanceof MarketError && err.message.includes(String(MAX_COVER_BYTES)),
  );
  // Stream was cancelled well before all 40 chunks (2.5 MB) were sent.
  assert.ok(chunksSent < 30, `expected early stream abort, sent ${chunksSent} chunks`);
});
