import assert from "node:assert/strict";
import { test } from "node:test";

const { appointmentDoneKey, homeCalendarDays, homeDayPlan } = await import(
  new URL("../web/src/lib/home-calendar.ts", import.meta.url).href
);
const day = "2026-06-01";
const at = (hour: number) => new Date(2026, 5, 1, hour).getTime();
const event = (id: string, start: number, end: number) => ({
  id, masterId: "series", calendarId: "work", occurrenceKey: String(start), title: id,
  startAt: new Date(at(start)).toISOString(), endAt: new Date(at(end)).toISOString(),
});

test("Day Dial clips overnight occurrences, weights by duration and skips occupied time in nested events", () => {
  const rows = homeCalendarDays({ startDay: day, endDay: "2026-06-02" }, {
    calendar: {
      calendars: [{ id: "work", visible: true }],
      events: [event("override", -4, 2), event("long", 8, 13), event("nested", 9, 10), event("late", 16, 27)],
    },
  }, []).get(day);
  assert.equal(appointmentDoneKey(rows[0], day), "override:-4");
  const done = new Set(["override:-4", "late:16"]);
  const single = homeDayPlan(rows.slice(0, 1), day, done, at(1));
  assert.equal(single.total, 120);
  assert.equal(single.completed, 120);
  const plan = homeDayPlan(rows, day, done, at(9));
  assert.equal(plan.total, 16 * 60);
  assert.equal(plan.completed, 10 * 60);
  assert.equal(plan.gap, 3 * 60);
});

test("Day Dial reports zero or untimed tasks without creating fictional event durations", () => {
  const empty = homeDayPlan([], day, new Set(), at(0));
  assert.equal(empty.total, 0);
  assert.equal(empty.completed, 0);
  const rows = homeCalendarDays({ startDay: day, endDay: "2026-06-02" }, {
    agenda: ["start", "finish"].map(propertyId => ({
      kind: "task", date: day, noteId: "board", cardId: "row", title: "Reading", propertyId,
    })),
  }, []).get(day);
  const plan = homeDayPlan(rows, day, new Set(["task:board:row:finish"]), at(9));
  assert.equal(plan.timed, false);
  assert.equal(plan.completed, 1);
  assert.equal(plan.total, 2);
  assert.equal(plan.gap, 0);
});
