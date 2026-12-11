// Local-first Calendar tests: schema & CRUD, RRULE expansion (incl. ordinals, DST wall-clock,
// safety bounds), scoped edits & deletes (this/following/all), RFC 5545 .ics import/export
// idempotency, SSRF subscription checks, HTTP API, CLI verbs, agent-guard, MCP tools, and forecast.
process.env.TZ = "America/Vancouver";

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import {
  assertSafeSubscriptionUrl,
  expandRRule,
  exportCalendarIcs,
  fetchSubscribedIcs,
  isPrivateIp,
  normalizeSubscriptionUrl,
  parseIcs,
  parseIcsDuration,
  parseRRule,
} from "../src/core/calendar.ts";
import { agentRefusal, mcpRefusal } from "../src/core/agent-guard.ts";
import { CHEATSHEET_COMMANDS, cheatSheet } from "../src/core/agent-cheatsheet.ts";
import { createApp } from "../src/server/app.ts";
import { parseInvocation, run } from "../src/cli/run.ts";
import "../src/cli/commands/index.ts";

async function setup(t: TestContext, path = ":memory:") {
  const home = mkdtempSync(join(tmpdir(), "etude-cal-"));
  const dbPath = path === ":memory:" ? ":memory:" : join(home, "etude.db");
  const e = await Etude.open(dbPath, { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  return { e, home, dbPath };
}

test("schema exists on init without premature seeding; Personal calendar seeds on first read", async (t) => {
  const { e } = await setup(t);
  const tables = e.db
    .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('calendars', 'calendar_events') ORDER BY name")
    .map((r) => r.name);
  assert.deepEqual(tables, ["calendar_events", "calendars"]);
  assert.equal(e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM calendars")!.n, 0);

  const list = e.calendar.listCalendars();
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "Personal");
  assert.equal(list[0].isDefault, true);
  assert.equal(list[0].visible, true);
  assert.equal(list[0].source, "local");
  assert.equal(list[0].color, "#5b8fb9");
});

test("calendar CRUD: create, update, default promotion, and preventing deletion of last local calendar", async (t) => {
  const { e } = await setup(t);
  const personal = e.calendar.listCalendars()[0];
  assert.throws(() => e.calendar.deleteCalendar(personal.id), /last local calendar/);

  const classes = e.calendar.createCalendar({ name: "Classes", color: "#6ca389", description: "Term schedule" });
  assert.equal(classes.color, "#6ca389");
  assert.equal(classes.isDefault, false);

  const updated = e.calendar.updateCalendar(classes.id, { name: "Lectures", visible: false, isDefault: true });
  assert.equal(updated.name, "Lectures");
  assert.equal(updated.visible, false);
  assert.equal(updated.isDefault, true);
  assert.equal(e.calendar.getCalendar(personal.id).isDefault, false);

  // Deleting the default calendar auto-promotes the remaining local calendar.
  e.calendar.createEvent({ calendarId: classes.id, title: "Intro", startAt: "2026-12-08", allDay: true });
  const del = e.calendar.deleteCalendar(classes.id);
  assert.equal(del.ok, true);
  assert.equal(del.deletedEvents, 1);
  assert.equal(e.calendar.getCalendar(personal.id).isDefault, true);
  assert.throws(() => e.calendar.deleteCalendar(personal.id), /last local calendar/);

  // A subscribed (.ics) calendar can be deleted even when only one local calendar exists.
  const sub = e.calendar.createCalendar({ name: "Holidays", source: "ics", sourceUrl: "webcal://example.org/holidays.ics" });
  assert.equal(sub.sourceUrl, "https://example.org/holidays.ics");
  assert.equal(e.calendar.deleteCalendar(sub.id).ok, true);
});

test("RRULE expansion: DAILY, WEEKLY (BYDAY + INTERVAL), MONTHLY (ordinals & negative BYMONTHDAY), YEARLY, COUNT, UNTIL, EXDATE", () => {
  // DAILY with INTERVAL=2 and COUNT=4, plus an EXDATE (RFC 5545 counts excluded dates toward COUNT).
  const daily = expandRRule(
    {
      startAt: "2026-12-01",
      endAt: "2026-12-02",
      allDay: true,
      timezone: "",
      rrule: "FREQ=DAILY;INTERVAL=2;COUNT=4",
      exdates: ["2026-12-05"],
    },
    "2026-12-01",
    "2026-12-31",
  );
  assert.deepEqual(daily.map((s) => s.startAt), ["2026-12-01", "2026-12-03", "2026-12-07"]);

  // WEEKLY with INTERVAL=2 and BYDAY=MO,WE,FR
  const weekly = expandRRule(
    {
      startAt: "2026-12-02", // Wednesday
      endAt: "2026-12-03",
      allDay: true,
      timezone: "",
      rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;UNTIL=20261220",
      exdates: [],
    },
    "2026-12-01",
    "2026-12-31",
  );
  assert.deepEqual(weekly.map((s) => s.startAt), ["2026-12-02", "2026-12-04", "2026-12-14", "2026-12-16", "2026-12-18"]);

  // MONTHLY ordinal: 1st Monday and last Friday
  const firstMon = expandRRule(
    {
      startAt: "2026-01-01",
      endAt: "2026-01-02",
      allDay: true,
      timezone: "",
      rrule: "FREQ=MONTHLY;BYDAY=1MO",
      exdates: [],
    },
    "2026-01-01",
    "2026-04-01",
  );
  assert.deepEqual(firstMon.map((s) => s.startAt), ["2026-01-05", "2026-02-02", "2026-03-02"]);

  const lastFri = expandRRule(
    {
      startAt: "2026-01-01",
      endAt: "2026-01-02",
      allDay: true,
      timezone: "",
      rrule: "FREQ=MONTHLY;BYDAY=-1FR",
      exdates: [],
    },
    "2026-01-01",
    "2026-04-01",
  );
  assert.deepEqual(lastFri.map((s) => s.startAt), ["2026-01-30", "2026-02-27", "2026-03-27"]);

  // MONTHLY negative BYMONTHDAY=-1 (last day of month, including Feb leap check)
  const monthEnd = expandRRule(
    {
      startAt: "2028-01-31",
      endAt: "2028-02-01",
      allDay: true,
      timezone: "",
      rrule: "FREQ=MONTHLY;BYMONTHDAY=-1",
      exdates: [],
    },
    "2028-01-01",
    "2028-05-01",
  );
  assert.deepEqual(monthEnd.map((s) => s.startAt), ["2028-01-31", "2028-02-29", "2028-03-31", "2028-04-30"]);

  // YEARLY with BYMONTH + ordinal BYDAY (US Thanksgiving: 4th Thu of Nov)
  const yearly = expandRRule(
    {
      startAt: "2025-11-27",
      endAt: "2025-11-28",
      allDay: true,
      timezone: "",
      rrule: "FREQ=YEARLY;BYMONTH=11;BYDAY=4TH",
      exdates: [],
    },
    "2025-01-01",
    "2028-01-01",
  );
  assert.deepEqual(yearly.map((s) => s.startAt), ["2025-11-27", "2026-11-26", "2027-11-25"]);
});

test("RRULE expansion preserves wall-clock across DST transition and stays bounded on pathological rules", () => {
  // America/Vancouver springs forward on 2026-03-08 at 02:00 PST (UTC-8) -> 03:00 PDT (UTC-7).
  // A recurring 09:00 America/Vancouver standup should be 17:00Z before DST and 16:00Z after DST.
  const slots = expandRRule(
    {
      startAt: "2026-03-07T17:00:00.000Z",
      endAt: "2026-03-07T18:00:00.000Z",
      allDay: false,
      timezone: "America/Vancouver",
      rrule: "FREQ=DAILY",
      exdates: [],
    },
    "2026-03-07T00:00:00.000Z",
    "2026-03-10T00:00:00.000Z",
  );
  assert.deepEqual(slots.map((s) => s.startAt), [
    "2026-03-07T17:00:00.000Z", // 09:00 PST (UTC-8)
    "2026-03-08T16:00:00.000Z", // 09:00 PDT (UTC-7)
    "2026-03-09T16:00:00.000Z", // 09:00 PDT (UTC-7)
  ]);

  // Pathological impossible rule (Feb 30) must terminate immediately with 0 occurrences.
  const t0 = Date.now();
  const impossible = expandRRule(
    {
      startAt: "2026-01-01",
      endAt: "2026-01-02",
      allDay: true,
      timezone: "",
      rrule: "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30",
      exdates: [],
    },
    "2026-01-01",
    "2500-01-01",
  );
  assert.deepEqual(impossible, []);
  assert.ok(Date.now() - t0 < 500, "impossible RRULE took too long");

  // Fast-forward from a long-ago master and cap maxOccurrences safely.
  const capped = expandRRule(
    {
      startAt: "1990-01-01",
      endAt: "1990-01-02",
      allDay: true,
      timezone: "",
      rrule: "FREQ=DAILY",
      exdates: [],
    },
    "2026-01-01",
    "2030-01-01",
    { maxOccurrences: 12 },
  );
  assert.equal(capped.length, 12);
  assert.equal(capped[0].startAt, "2026-01-01");

  // Invalid RRULE rejected by parser.
  assert.throws(() => parseRRule("FREQ=SECONDLY"));
  assert.throws(() => parseRRule("FREQ=DAILY;INTERVAL=0"));
});

test("recurring scoped edits and deletes: this, following, all (and override cleanup)", async (t) => {
  const { e } = await setup(t);
  const master = e.calendar.createEvent({
    title: "Standup",
    startAt: "2026-12-01T17:00:00.000Z",
    endAt: "2026-12-01T17:30:00.000Z",
    timezone: "UTC",
    rrule: "FREQ=DAILY;COUNT=6",
  });

  // 1. Edit single occurrence ('this') -> creates override row sharing uid + recurrenceId.
  const ov = e.calendar.updateEvent(
    master.id,
    { title: "Demo Day", startAt: "2026-12-03T18:00:00.000Z", endAt: "2026-12-03T19:00:00.000Z" },
    "this",
    "2026-12-03T17:00:00.000Z",
  );
  assert.equal(ov.uid, master.uid);
  assert.equal(ov.recurrenceId, "2026-12-03T17:00:00.000Z");

  let occs = e.calendar.listEvents({ start: "2026-12-01T00:00:00Z", end: "2026-12-10T00:00:00Z" });
  assert.equal(occs.length, 6);
  const dec3 = occs.find((o) => o.occurrenceKey === "2026-12-03T17:00:00.000Z")!;
  assert.equal(dec3.title, "Demo Day");
  assert.equal(dec3.startAt, "2026-12-03T18:00:00.000Z");
  assert.equal(dec3.isOverride, true);
  assert.equal(dec3.masterId, master.id);

  // 2. Delete the override with scope='this' -> must NOT ghost the original master occurrence back!
  e.calendar.deleteEvent(ov.id, "this");
  occs = e.calendar.listEvents({ start: "2026-12-01T00:00:00Z", end: "2026-12-10T00:00:00Z" });
  assert.equal(occs.length, 5);
  assert.ok(!occs.some((o) => o.occurrenceKey === "2026-12-03T17:00:00.000Z"));

  // 3. Edit 'following' from Dec 5 -> truncates master before Dec 5 & creates new series with remaining COUNT=2.
  const split = e.calendar.updateEvent(
    master.id,
    { title: "Late Standup", location: "Room B" },
    "following",
    "2026-12-05T17:00:00.000Z",
  );
  assert.notEqual(split.id, master.id);
  occs = e.calendar.listEvents({ start: "2026-12-01T00:00:00Z", end: "2026-12-12T00:00:00Z" });
  assert.deepEqual(
    occs.map((o) => [o.startAt.slice(0, 10), o.title]),
    [
      ["2026-12-01", "Standup"],
      ["2026-12-02", "Standup"],
      ["2026-12-04", "Standup"],
      ["2026-12-05", "Late Standup"],
      ["2026-12-06", "Late Standup"],
    ],
  );

  // 4. Delete 'following' on master starting Dec 4 -> leaves Dec 1 and Dec 2.
  e.calendar.deleteEvent(master.id, "following", "2026-12-04T17:00:00.000Z");
  occs = e.calendar.listEvents({ start: "2026-12-01T00:00:00Z", end: "2026-12-12T00:00:00Z" });
  assert.deepEqual(occs.map((o) => o.startAt.slice(0, 10)), ["2026-12-01", "2026-12-02", "2026-12-05", "2026-12-06"]);

  // 5. Delta-shifting time on scope='all' with occurrenceKey keeps master's original start date.
  e.calendar.updateEvent(
    master.id,
    { startAt: "2026-12-02T19:00:00.000Z", endAt: "2026-12-02T19:45:00.000Z" },
    "all",
    "2026-12-02T17:00:00.000Z",
  );
  const shifted = e.calendar.getEvent(master.id);
  assert.equal(shifted.startAt, "2026-12-01T19:00:00.000Z");
  assert.equal(shifted.endAt, "2026-12-01T19:45:00.000Z");

  // 6. Delete 'all' removes master + any overrides sharing uid.
  e.calendar.updateEvent(split.id, { title: "Special" }, "this", "2026-12-06T17:00:00.000Z");
  const removed = e.calendar.deleteEvent(split.id, "all");
  assert.equal(removed.deleted, 2);
});

test("RFC 5545 .ics parser, exporter, folding, VALARM, DURATION, escaping, and idempotent re-import", async (t) => {
  assert.deepEqual(parseIcsDuration("-PT15M"), { sign: -1, ms: 15 * 60_000, days: 1 });
  assert.deepEqual(parseIcsDuration("P2D"), { sign: 1, ms: 2 * 86_400_000, days: 2 });

  const sample = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Test//Fixture//EN",
    "X-WR-CALNAME:University Term",
    "BEGIN:VEVENT",
    "UID:lec-1@example.org",
    "DTSTART;TZID=\"America/New_York\":20261208T100000",
    "DURATION:PT1H15M",
    "SUMMARY:Algorithms\\, Part 1\\; Intro",
    "DESCRIPTION:Line one\\nLiteral slash-n: \\\\n and folded ",
    " continuation text with emoji 📘",
    "LOCATION:Hall 101",
    "URL:https://example.org/syllabus",
    "RRULE:FREQ=WEEKLY;BYDAY=TU,TH;COUNT=6",
    "EXDATE;TZID=America/New_York:20261210T100000,20261217T100000",
    "STATUS:TENTATIVE",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "SUMMARY:Alarm summary must not overwrite event title",
    "TRIGGER:-PT15M",
    "END:VALARM",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:-P1D",
    "END:VALARM",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:holiday-1@example.org",
    "DTSTART;VALUE=DATE:20261225",
    "DTEND;VALUE=DATE:20261226",
    "SUMMARY:Winter Break",
    "URL:javascript:alert(1)",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

  const parsed = parseIcs(sample);
  assert.equal(parsed.name, "University Term");
  assert.equal(parsed.events.length, 2);

  const lec = parsed.events[0];
  assert.equal(lec.title, "Algorithms, Part 1; Intro");
  assert.equal(lec.description, "Line one\nLiteral slash-n: \\n and folded continuation text with emoji 📘");
  assert.equal(lec.startAt, "2026-12-08T15:00:00.000Z"); // 10:00 EST (UTC-5)
  assert.equal(lec.endAt, "2026-12-08T16:15:00.000Z");
  assert.equal(lec.timezone, "America/New_York");
  assert.equal(lec.status, "tentative");
  assert.deepEqual(lec.reminders, [15, 1440]);
  assert.equal(lec.exdates.length, 2);

  const hol = parsed.events[1];
  assert.equal(hol.allDay, true);
  assert.equal(hol.startAt, "2026-12-25");
  assert.equal(hol.endAt, "2026-12-26");
  assert.equal(hol.url, ""); // Unsafe javascript: URL dropped

  // Idempotent import & update detection
  const { e } = await setup(t);
  const first = e.calendar.importIcs({ calendarName: "Imported", color: "#5a9e9e", ics: sample });
  assert.equal(first.created, 2);
  assert.equal(first.updated, 0);
  assert.equal(first.skipped, 0);

  const second = e.calendar.importIcs({ calendarId: first.calendar.id, ics: sample });
  assert.equal(second.created, 0);
  assert.equal(second.updated, 0);
  assert.equal(second.skipped, 2);

  const modified = sample.replace("Hall 101", "Room 204");
  const third = e.calendar.importIcs({ calendarId: first.calendar.id, ics: modified });
  assert.equal(third.created, 0);
  assert.equal(third.updated, 1);
  assert.equal(third.skipped, 1);

  // Round-trip export obeys CRLF and 75-octet UTF-8 folding
  const exported = exportCalendarIcs([first.calendar], e.calendar.listRawEvents({ calendarIds: [first.calendar.id] }));
  assert.ok(exported.endsWith("\r\n"));
  for (const line of exported.split("\r\n")) {
    assert.ok(Buffer.byteLength(line, "utf8") <= 75, `unfolded line > 75 octets: ${line}`);
  }
  const reparsed = parseIcs(exported);
  assert.equal(reparsed.events.length, 2);
  assert.equal(reparsed.events.find((x) => x.uid === "lec-1@example.org")?.location, "Room 204");
  assert.deepEqual(reparsed.events.find((x) => x.uid === "lec-1@example.org")?.reminders, [15, 1440]);
});

test("SSRF guard blocks private/loopback/link-local/CGNAT/ULA/metadata/credentials/schemes and unsafe redirects", async () => {
  assert.equal(normalizeSubscriptionUrl("webcal://example.org/cal.ics"), "https://example.org/cal.ics");
  assert.equal(normalizeSubscriptionUrl("webcals://example.org/cal.ics"), "https://example.org/cal.ics");

  for (const bad of [
    "127.0.0.1",
    "10.0.0.1",
    "172.16.0.5",
    "192.168.1.10",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:169.254.169.254",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "ff02::1",
    "2002:0a00:0001::1",
    "64:ff9b::10.0.0.1",
  ]) {
    assert.equal(isPrivateIp(bad), true, `expected private: ${bad}`);
  }
  for (const good of ["93.184.216.34", "1.1.1.1", "8.8.8.8", "2606:2800:220:1:248:1893:25c8:1946"]) {
    assert.equal(isPrivateIp(good), false, `expected public: ${good}`);
  }

  const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];
  const mixedLookup = async () => [
    { address: "93.184.216.34", family: 4 },
    { address: "10.0.0.9", family: 4 },
  ];

  await assert.rejects(() => assertSafeSubscriptionUrl("file:///etc/passwd", { lookup: publicLookup }), /http:/);
  await assert.rejects(() => assertSafeSubscriptionUrl("https://user:pass@example.org/a.ics", { lookup: publicLookup }), /credentials/);
  await assert.rejects(() => assertSafeSubscriptionUrl("http://localhost/a.ics", { lookup: publicLookup }), /not allowed/);
  await assert.rejects(() => assertSafeSubscriptionUrl("http://169.254.169.254/latest/meta-data", { lookup: publicLookup }), /not allowed/);
  await assert.rejects(() => assertSafeSubscriptionUrl("https://rebind.example/a.ics", { lookup: mixedLookup }), /blocked private/);

  // Redirect hop onto private target must be rejected.
  await assert.rejects(
    () =>
      fetchSubscribedIcs("webcal://example.org/feed.ics", {
        lookup: publicLookup,
        fetchImpl: async () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1:4610/api/decks" } }),
      }),
    /not allowed/,
  );

  // Oversized response body (> maxBytes) must be rejected.
  await assert.rejects(
    () =>
      fetchSubscribedIcs("https://example.org/huge.ics", {
        lookup: publicLookup,
        maxBytes: 64,
        fetchImpl: async () => new Response("X".repeat(200), { status: 200 }),
      }),
    /too large/,
  );

  // Valid feed succeeds through injected lookup + fetch.
  const body = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n";
  const got = await fetchSubscribedIcs("webcal://example.org/ok.ics", {
    lookup: publicLookup,
    fetchImpl: async (u) => {
      assert.equal(String(u), "https://example.org/ok.ics");
      return new Response(body, { status: 200, headers: { "content-type": "text/calendar" } });
    },
  });
  assert.equal(got, body);
});

test("HTTP API endpoints, review forecast, and CLI verbs", async (t) => {
  const { e, home, dbPath } = await setup(t, "file");
  const app = createApp(e);
  const req = (method: string, path: string, json?: unknown) =>
    app.request(path, {
      method,
      headers: method === "GET" ? {} : { "content-type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(json ?? {}),
    });

  // Seed one studied card due tomorrow (local noon) for forecast check.
  const tomorrow = new Date(Date.now() + 86_400_000);
  const tomorrowDay = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
  const tomorrowIso = new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), 12, 0, 0).toISOString();
  e.upsertItem({ id: "cal.card.1", type: "basic", deck: "Physics", fields: { front: "F?", back: "ma" } });
  e.db.run("UPDATE cards SET state = 2, due = ? WHERE item_id = 'cal.card.1'", tomorrowIso);

  const cals = (await (await req("GET", "/api/calendars")).json()) as any[];
  assert.equal(cals.length, 1);
  assert.equal(cals[0].name, "Personal");

  const work = (await (await req("POST", "/api/calendars", { name: "Work", color: "#c49a5a" })).json()) as any;
  assert.equal(work.name, "Work");

  const created = (await (
    await req("POST", "/api/calendar/events", {
      calendarId: work.id,
      title: "Sprint Planning",
      startAt: "2026-12-08T17:00:00.000Z",
      endAt: "2026-12-08T18:00:00.000Z",
      rrule: "FREQ=WEEKLY;COUNT=3",
      reminders: [15],
    })
  ).json()) as any;
  assert.equal(created.title, "Sprint Planning");

  const listed = (await (
    await req("GET", "/api/calendar/events?start=2026-12-01&end=2026-12-31")
  ).json()) as any;
  assert.equal(listed.events.length, 3);
  const forecastRes = (await (
    await req("GET", `/api/calendar/events?start=${tomorrowDay}&end=${tomorrowDay}&forecast=1`)
  ).json()) as any;
  assert.equal(forecastRes.forecast[tomorrowDay], 1);

  // Scoped PATCH via HTTP API
  await req("PATCH", `/api/calendar/events/${created.id}`, {
    title: "Retro",
    scope: "this",
    occurrenceKey: "2026-12-15T17:00:00.000Z",
  });
  const afterPatch = (await (await req("GET", "/api/calendar/events?start=2026-12-01&end=2026-12-31&q=retro")).json()) as any;
  assert.equal(afterPatch.events.length, 1);
  assert.equal(afterPatch.events[0].title, "Retro");

  // Explicit empty calendars param returns empty list
  const emptyList = (await (await req("GET", "/api/calendar/events?start=2026-12-01&end=2026-12-31&calendars=")).json()) as any;
  assert.deepEqual(emptyList.events, []);

  // Export .ics & re-import idempotently
  const expRes = await req("GET", `/api/calendar/export.ics?calendarId=${work.id}`);
  assert.equal(expRes.status, 200);
  const icsText = await expRes.text();
  assert.match(icsText, /SUMMARY:Sprint Planning/);
  assert.match(icsText, /SUMMARY:Retro/);
  const impRes = (await (await req("POST", "/api/calendar/import", { calendarId: work.id, ics: icsText })).json()) as any;
  assert.equal(impRes.created, 0);
  assert.equal(impRes.skipped, 2);

  // CLI verbs against same collection
  const cli = async (argv: string[], stdinText = "") => {
    let out = "", err = "";
    const code = await run(["--db", dbPath, ...argv], { stdout: (s) => (out += s), stderr: (s) => (err += s), stdin: () => stdinText, isTTY: false, env: { ETUDE_HOME: home } });
    return { code, out, err, json: out.trim().startsWith("{") || out.trim().startsWith("[") ? JSON.parse(out) : null };
  };
  assert.equal((await cli(["calendar", "list"])).json.length, 2);
  const addCli = await cli(["calendar", "add", "CLI Event", "--all-day", "--start", "2026-12-12", "--calendar", "Work"]);
  assert.equal(addCli.code, 0, addCli.err);
  assert.equal(addCli.json.endAt, "2026-12-13");
  assert.equal((await cli(["calendar", "get", addCli.json.id])).json.title, "CLI Event");
  const outFile = join(home, "out.ics");
  assert.equal((await cli(["calendar", "export", "-o", outFile])).code, 0);
  assert.match(readFileSync(outFile, "utf8"), /CLI Event/);
  assert.equal((await cli(["calendar", "remove", addCli.json.id, "--yes"])).code, 0);
});

test("agent-guard classifies calendar file & network verbs; cheat-sheet includes calendar commands", async (t) => {
  const { e, home } = await setup(t);
  const attachDir = join(home, "attachments");
  const outside = join(home, "outside.ics");
  writeFileSync(outside, "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n");

  const ask = (argv: string[]) => {
    const inv = parseInvocation(argv)!;
    assert.ok(inv, argv.join(" "));
    return agentRefusal({ cmd: inv.cmd, values: inv.values, named: inv.named, attachmentDir: attachDir });
  };
  const mcp = (argv: string[]) => {
    const inv = parseInvocation(argv)!;
    assert.ok(inv, argv.join(" "));
    return mcpRefusal(inv.cmd, inv.values, inv.named);
  };

  // External network subscriptions/sync are user-only for both Ask Etude and MCP.
  assert.ok(ask(["calendar", "subscribe", "https://example.org/a.ics"]));
  assert.ok(mcp(["calendar", "subscribe", "https://example.org/a.ics"]));
  assert.ok(ask(["calendar", "sync", "--all"]));
  assert.ok(mcp(["calendar", "sync", "--all"]));

  // Disk read outside attachmentDir and disk write via --output are refused for Ask Etude.
  assert.ok(ask(["calendar", "import", outside]));
  assert.equal(ask(["calendar", "import", "-"]), null);
  assert.ok(ask(["calendar", "export", "-o", join(home, "leak.ics")]));

  // Local calendar CRUD remains allowed.
  assert.equal(ask(["calendar", "list"]), null);
  assert.equal(ask(["calendar", "add", "Study", "--start", "2026-12-08"]), null);

  for (const name of ["calendar list", "calendar create", "calendar events", "calendar add", "calendar update", "calendar remove"]) {
    assert.ok(CHEATSHEET_COMMANDS.includes(name), `missing ${name} in CHEATSHEET_COMMANDS`);
  }
  const sheet = await cheatSheet(e);
  assert.match(sheet, /calendar events/);
  assert.match(sheet, /calendar add/);
});

test("MCP stdio exposes calendar_read and calendar_write; --read-only omits calendar_write", async (t) => {
  const { home, dbPath } = await setup(t, "file");
  const main = join(import.meta.dirname, "..", "src", "cli", "main.ts");
  const callMcp = (args: string[], messages: unknown[]) => {
    const res = spawnSync(process.execPath, [main, "mcp", "--db", dbPath, ...args], {
      input: messages.map((m) => JSON.stringify(m)).join("\n") + "\n",
      encoding: "utf8",
      env: { ...process.env, ETUDE_HOME: home },
      timeout: 30_000,
    });
    assert.equal(res.status, 0, res.stderr);
    return res.stdout.trim().split("\n").map((l) => JSON.parse(l));
  };

  // Read-write server: create calendar, add event, update occurrence, read, import stdin ics, require confirm for delete_calendar.
  const rw = callMcp([], [
    { jsonrpc: "2.0", id: 0, method: "initialize", params: {} },
    { jsonrpc: "2.0", id: 1, method: "tools/list" },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "calendar_write", arguments: { action: "create_calendar", name: "Labs", color: "#5a9e9e" } } },
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "calendar_write",
        arguments: { action: "add_event", calendar: "Labs", title: "Lab 1", start: "2026-12-10T18:00:00Z", end: "2026-12-10T20:00:00Z", reminders: [10, 30], rrule: "FREQ=WEEKLY;COUNT=2" },
      },
    },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "calendar_read", arguments: { action: "events", start: "2026-12-01", end: "2026-12-31", calendar: "Labs", forecast: true } } },
    {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "calendar_write",
        arguments: {
          action: "import_ics",
          calendar: "Labs",
          ics: "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:mcp-1@example.org\r\nDTSTART;VALUE=DATE:20261215\r\nDTEND;VALUE=DATE:20261216\r\nSUMMARY:Imported via MCP\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n",
        },
      },
    },
    { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "calendar_write", arguments: { action: "delete_calendar", calendar: "Labs" } } },
    { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "calendar_write", arguments: { action: "delete_calendar", calendar: "Labs", confirm: true } } },
  ]);

  assert.match(rw[0].result.instructions, /calendar_read/);
  const toolNames = rw[1].result.tools.map((x: any) => x.name);
  assert.ok(toolNames.includes("calendar_read"));
  assert.ok(toolNames.includes("calendar_write"));
  assert.equal(rw[2].result.isError, false, rw[2].result.content[0].text);
  assert.equal(rw[3].result.isError, false, rw[3].result.content[0].text);
  const eventsPayload = JSON.parse(rw[4].result.content[0].text);
  assert.equal(eventsPayload.events.length, 2);
  assert.deepEqual(eventsPayload.events[0].reminders, [10, 30]);
  assert.ok(typeof eventsPayload.forecast === "object");
  assert.equal(rw[5].result.isError, false, rw[5].result.content[0].text);
  assert.equal(JSON.parse(rw[5].result.content[0].text).created, 1);
  assert.equal(rw[6].result.isError, true, "delete_calendar without confirm must fail");
  assert.equal(rw[7].result.isError, false, rw[7].result.content[0].text);

  // Verify calendar_read get + calendar_write update_event (scoped) + remove_event round-trip.
  const addedId = JSON.parse(rw[3].result.content[0].text).id as string;
  assert.ok(addedId);
  const rw2 = callMcp([], [
    { jsonrpc: "2.0", id: 0, method: "initialize", params: {} },
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "calendar_write", arguments: { action: "add_event", title: "Weekly Sync", start: "2026-12-08T16:00:00Z", end: "2026-12-08T17:00:00Z", rrule: "FREQ=WEEKLY;COUNT=3", reminders: [15] } } },
  ]);
  const syncEv = JSON.parse(rw2[1].result.content[0].text);
  const rw3 = callMcp([], [
    { jsonrpc: "2.0", id: 0, method: "initialize", params: {} },
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "calendar_read", arguments: { action: "get", id: syncEv.id } } },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "calendar_write", arguments: { action: "update_event", id: syncEv.id, scope: "this", occurrence: "2026-12-15T16:00:00.000Z", title: "Moved Sync", reminders: [] } } },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "calendar_write", arguments: { action: "remove_event", id: syncEv.id, scope: "all" } } },
  ]);
  assert.equal(JSON.parse(rw3[1].result.content[0].text).title, "Weekly Sync");
  assert.deepEqual(JSON.parse(rw3[2].result.content[0].text).reminders, []);
  assert.equal(JSON.parse(rw3[3].result.content[0].text).ok, true);

  // Read-only server: keeps calendar_read, omits calendar_write, refuses calendar_write & etude_run writes.
  const ro = callMcp(["--read-only"], [
    { jsonrpc: "2.0", id: 0, method: "initialize", params: {} },
    { jsonrpc: "2.0", id: 1, method: "tools/list" },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "calendar_read", arguments: { action: "calendars" } } },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "calendar_read", arguments: { action: "agenda" } } },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "calendar_write", arguments: { action: "create_calendar", name: "Nope" } } },
    { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["calendar", "export"] } } },
  ]);
  const roNames = ro[1].result.tools.map((x: any) => x.name);
  assert.ok(roNames.includes("calendar_read"));
  assert.ok(!roNames.includes("calendar_write"));
  assert.equal(ro[2].result.isError, false);
  assert.equal(ro[3].result.isError, false);
  assert.equal(ro[4].result.isError, true);
  assert.equal(ro[5].result.isError, true);
});
