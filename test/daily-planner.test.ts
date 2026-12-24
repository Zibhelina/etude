import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DAILY_PLANNER_MAX_TITLE,
  addTask,
  clearScheduledByEventId,
  clearTaskScheduled,
  deleteTask,
  getDayProgress,
  getTasksForDay,
  isValidDayKey,
  markTaskScheduled,
  moveTaskToDay,
  moveTaskToTomorrow,
  nextDayKey,
  parseDailyPlanStore,
  prevDayKey,
  pruneDailyPlanStore,
  serializeDailyPlanStore,
  suggestTimeBlockSlot,
  toggleTask,
  updateTaskTitle,
  type DailyPlanStore,
} from "../web/src/pages/calendar/daily-planner-model.ts";

describe("daily-planner-model", () => {
  it("validates strict YYYY-MM-DD calendar dates including leap years", () => {
    assert.equal(isValidDayKey("2026-12-24"), true);
    assert.equal(isValidDayKey("2024-02-29"), true);
    assert.equal(isValidDayKey("2026-02-29"), false);
    assert.equal(isValidDayKey("2026-04-31"), false);
    assert.equal(isValidDayKey("2026-13-01"), false);
    assert.equal(isValidDayKey("2026-00-10"), false);
    assert.equal(isValidDayKey("not-a-date"), false);
    assert.equal(isValidDayKey("2026-1-5"), false);
  });

  it("steps day keys cleanly across month, year, and leap boundaries", () => {
    assert.equal(nextDayKey("2026-12-31"), "2027-01-01");
    assert.equal(prevDayKey("2027-01-01"), "2026-12-31");
    assert.equal(nextDayKey("2024-02-28"), "2024-02-29");
    assert.equal(nextDayKey("2024-02-29"), "2024-03-01");
    assert.equal(nextDayKey("2026-02-28"), "2026-03-01");
  });

  it("adds, toggles, renames, and deletes tasks immutably", () => {
    const fixedNow = new Date("2026-12-24T09:00:00.000Z");
    const empty: DailyPlanStore = {};

    // Whitespace-only titles and invalid days are ignored.
    assert.equal(addTask(empty, "2026-12-24", "   ").task, null);
    assert.equal(addTask(empty, "2026-02-31", "Read chapter 3").task, null);

    const added1 = addTask(empty, "2026-12-24", "  Review   calculus notes  ", { id: "t1", now: fixedNow });
    assert.ok(added1.task);
    assert.equal(added1.task.title, "Review calculus notes");
    assert.equal(added1.task.done, false);
    assert.deepEqual(empty, {});

    const longTitle = "x".repeat(DAILY_PLANNER_MAX_TITLE + 40);
    const added2 = addTask(added1.store, "2026-12-24", longTitle, { id: "t2", now: fixedNow });
    assert.equal(added2.task?.title.length, DAILY_PLANNER_MAX_TITLE);

    const toggled = toggleTask(added2.store, "2026-12-24", "t1");
    assert.equal(getTasksForDay(toggled, "2026-12-24")[0].done, true);
    assert.equal(getTasksForDay(added2.store, "2026-12-24")[0].done, false);

    const renamed = updateTaskTitle(toggled, "2026-12-24", "t2", "Practice Anki deck");
    assert.equal(getTasksForDay(renamed, "2026-12-24")[1].title, "Practice Anki deck");
    // Blank rename is a no-op.
    assert.equal(updateTaskTitle(renamed, "2026-12-24", "t2", "   "), renamed);

    const afterDeleteOne = deleteTask(renamed, "2026-12-24", "t1");
    assert.equal(getTasksForDay(afterDeleteOne, "2026-12-24").length, 1);

    // Deleting the final task removes the empty day bucket.
    const afterDeleteAll = deleteTask(afterDeleteOne, "2026-12-24", "t2");
    assert.equal("2026-12-24" in afterDeleteAll, false);
  });

  it("computes progress stats deterministically", () => {
    assert.deepEqual(getDayProgress([]), { done: 0, total: 0, remaining: 0, pct: 0 });
    let store: DailyPlanStore = {};
    store = addTask(store, "2026-12-24", "One", { id: "1" }).store;
    store = addTask(store, "2026-12-24", "Two", { id: "2" }).store;
    store = addTask(store, "2026-12-24", "Three", { id: "3" }).store;
    store = toggleTask(store, "2026-12-24", "1");
    assert.deepEqual(getDayProgress(getTasksForDay(store, "2026-12-24")), {
      done: 1,
      total: 3,
      remaining: 2,
      pct: 33,
    });
    store = toggleTask(store, "2026-12-24", "2");
    store = toggleTask(store, "2026-12-24", "3");
    assert.deepEqual(getDayProgress(getTasksForDay(store, "2026-12-24")), {
      done: 3,
      total: 3,
      remaining: 0,
      pct: 100,
    });
  });

  it("marks and clears time-block scheduling and clears schedule when moved to tomorrow", () => {
    let store: DailyPlanStore = {};
    store = addTask(store, "2026-12-24", "Write lab report", { id: "t1" }).store;
    store = markTaskScheduled(store, "2026-12-24", "t1", {
      eventId: "ev_123",
      startAt: "2026-12-24T14:00:00.000Z",
      durationMin: 60,
    });

    const scheduledTask = getTasksForDay(store, "2026-12-24")[0];
    assert.equal(scheduledTask.scheduledEventId, "ev_123");
    assert.equal(scheduledTask.scheduledStartAt, "2026-12-24T14:00:00.000Z");
    assert.equal(scheduledTask.scheduledDurationMin, 60);

    const cleared = clearTaskScheduled(store, "2026-12-24", "t1");
    assert.equal(getTasksForDay(cleared, "2026-12-24")[0].scheduledStartAt, undefined);

    const moved = moveTaskToTomorrow(store, "2026-12-24", "t1");
    assert.equal(moved.moved, true);
    assert.equal(moved.targetDay, "2026-12-25");
    assert.equal("2026-12-24" in moved.store, false);
    const tomorrowTasks = getTasksForDay(moved.store, "2026-12-25");
    assert.equal(tomorrowTasks.length, 1);
    assert.equal(tomorrowTasks[0].title, "Write lab report");
    // Moving to a new day clears stale event linkage so user can schedule on the new day.
    assert.equal(tomorrowTasks[0].scheduledEventId, undefined);
    assert.equal(tomorrowTasks[0].scheduledStartAt, undefined);

    // Moving to same day or missing task is a safe no-op.
    assert.equal(moveTaskToDay(moved.store, "2026-12-25", "t1", "2026-12-25").moved, false);
    assert.equal(moveTaskToDay(moved.store, "2026-12-25", "missing", "2026-12-26").moved, false);

    // Deleting a backing calendar event clears scheduled linkage across days, leaving unrelated tasks intact.
    let linked: DailyPlanStore = {};
    linked = addTask(linked, "2026-12-24", "Block A", { id: "a" }).store;
    linked = addTask(linked, "2026-12-24", "Block B", { id: "b" }).store;
    linked = addTask(linked, "2026-12-25", "All-day block", { id: "c" }).store;
    linked = markTaskScheduled(linked, "2026-12-24", "a", { eventId: "ev_del", startAt: "2026-12-24T14:00:00.000Z", durationMin: 30 });
    linked = markTaskScheduled(linked, "2026-12-24", "b", { eventId: "ev_keep", startAt: "2026-12-24T15:00:00.000Z", durationMin: 60 });
    linked = markTaskScheduled(linked, "2026-12-25", "c", { eventId: "ev_allday", startAt: "2026-12-25", durationMin: null });
    assert.equal(getTasksForDay(linked, "2026-12-25")[0].scheduledDurationMin, undefined);

    const afterEventDelete = clearScheduledByEventId(linked, "ev_del");
    assert.equal(getTasksForDay(afterEventDelete, "2026-12-24")[0].scheduledEventId, undefined);
    assert.equal(getTasksForDay(afterEventDelete, "2026-12-24")[0].scheduledStartAt, undefined);
    assert.equal(getTasksForDay(afterEventDelete, "2026-12-24")[1].scheduledEventId, "ev_keep");
    assert.equal(clearScheduledByEventId(afterEventDelete, "ev_missing"), afterEventDelete);
  });

  it("defensively parses corrupt storage payloads and prunes oldest days on serialize", () => {
    assert.deepEqual(parseDailyPlanStore(null), {});
    assert.deepEqual(parseDailyPlanStore("{bad json"), {});
    assert.deepEqual(parseDailyPlanStore("[]"), {});

    const messy = JSON.stringify({
      "bad-key": [{ id: "1", title: "Ignore me", done: false }],
      "2026-02-30": [{ id: "2", title: "Invalid date", done: false }],
      "2026-12-24": [
        { id: "a", title: "  Clean task  ", done: 1, createdAt: "2026-12-24T08:00:00.000Z", scheduledDurationMin: 30 },
        { id: "a", title: "Duplicate id", done: false },
        { id: "b", title: "   ", done: false },
        { id: "c", title: "Custom duration", done: false, scheduledDurationMin: 45 },
        { id: "d", title: "Bad duration", done: false, scheduledDurationMin: -10 },
      ],
    });
    const parsed = parseDailyPlanStore(messy);
    assert.deepEqual(Object.keys(parsed), ["2026-12-24"]);
    assert.equal(parsed["2026-12-24"].length, 3);
    assert.equal(parsed["2026-12-24"][0].title, "Clean task");
    assert.equal(parsed["2026-12-24"][0].done, true);
    assert.equal(parsed["2026-12-24"][0].scheduledDurationMin, 30);
    assert.equal(parsed["2026-12-24"][1].scheduledDurationMin, 45);
    assert.equal(parsed["2026-12-24"][2].scheduledDurationMin, undefined);

    let many: DailyPlanStore = {};
    for (let i = 1; i <= 5; i++) {
      many = addTask(many, `2026-12-0${i}`, `Task ${i}`, { id: `id_${i}` }).store;
    }
    const pruned = pruneDailyPlanStore(many, 3);
    assert.deepEqual(Object.keys(pruned), ["2026-12-03", "2026-12-04", "2026-12-05"]);
    const roundTrip = parseDailyPlanStore(serializeDailyPlanStore(many, 2));
    assert.deepEqual(Object.keys(roundTrip), ["2026-12-04", "2026-12-05"]);
  });

  it("suggests clean non-overlapping 30m and 60m time-block slots", () => {
    const localIso = (y: number, m: number, d: number, hh: number, mm: number) =>
      new Date(y, m - 1, d, hh, mm, 0, 0).toISOString();

    const now = new Date(2026, 11, 24, 10, 12, 0, 0); // Dec 24, 10:12 local
    const existing = [
      // All-day event should NOT block timed slots
      { startAt: "2026-12-24", endAt: "2026-12-25", allDay: true },
      // Busy 10:30–11:30
      { startAt: localIso(2026, 12, 24, 10, 30), endAt: localIso(2026, 12, 24, 11, 30), allDay: false },
      // Busy 12:00–13:00 (leaves a 30m gap 11:30–12:00, not enough for 60m)
      { startAt: localIso(2026, 12, 24, 12, 0), endAt: localIso(2026, 12, 24, 13, 0), allDay: false },
    ];

    const slot30 = suggestTimeBlockSlot("2026-12-24", existing, 30, now);
    assert.equal(slot30.startAt, localIso(2026, 12, 24, 11, 30));
    assert.equal(slot30.endAt, localIso(2026, 12, 24, 12, 0));

    const slot60 = suggestTimeBlockSlot("2026-12-24", existing, 60, now);
    assert.equal(slot60.startAt, localIso(2026, 12, 24, 13, 0));
    assert.equal(slot60.endAt, localIso(2026, 12, 24, 14, 0));

    // Future day with no events starts at 09:00 local.
    const futureSlot = suggestTimeBlockSlot("2026-12-26", [], 60, now);
    assert.equal(futureSlot.startAt, localIso(2026, 12, 26, 9, 0));
    assert.equal(futureSlot.endAt, localIso(2026, 12, 26, 10, 0));
  });
});
