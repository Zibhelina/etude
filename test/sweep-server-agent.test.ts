import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http, { type RequestOptions } from "node:http";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test, type TestContext } from "node:test";
import { expandRRule, parseIcs, parseRRule } from "../src/core/calendar.ts";
import { fetchSubscribedIcs } from "../src/core/calendar-ics.ts";
import { addElement, editElement } from "../src/core/canvas-edit.ts";
import { Etude } from "../src/core/engine.ts";
import { addCard, checkBoard, emptyBoard, findCard } from "../src/core/kanban.ts";
import { checkDoc, emptyScene } from "../src/core/notes.ts";
import { patchDoc } from "../src/core/notes-edit.ts";
import { docToMarkdown, markdownToDoc } from "../src/core/notes-md.ts";
import { createApp } from "../src/server/app.ts";

async function collection(t: TestContext) {
  const dir = mkdtempSync(join(import.meta.dirname, ".sweep-"));
  let e: Etude | undefined;
  t.after(() => {
    e?.close();
    rmSync(dir, { recursive: true, force: true });
  });
  e = await Etude.open(join(dir, "test.db"), { home: dir });
  return e;
}

function timeZone(t: TestContext, zone: string) {
  const original = process.env.TZ;
  process.env.TZ = zone;
  t.after(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });
}

function jsonRequest(app: ReturnType<typeof createApp>, path: string, data: unknown, method = "POST") {
  return app.request(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
}

test("same-millisecond edits cannot reuse a stale note revision", async (t) => {
  const { notes } = await collection(t);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const n = notes.create({ kind: "file", content: "original" });
  const edit = (content: string) => notes.update(n.id, { base: n.updated, content });
  edit("first");
  assert.throws(() => edit("stale"), { status: 409 });
  assert.equal(notes.get(n.id).text, "first");
});

test("resolving a link changes page and board revisions before stale saves", async (t) => {
  const { notes } = await collection(t);
  const doc = markdownToDoc("[[Destination]]");
  const page = notes.create({ doc });
  const { board } = addCard(emptyBoard(), undefined, { title: "Link", doc });
  const plan = notes.create({ kind: "kanban", board });
  notes.create({ title: "Destination" });
  assert.throws(() => notes.update(page.id, { base: page.updated, doc }), { status: 409 });
  assert.throws(() => notes.update(plan.id, { base: plan.updated, board }), { status: 409 });
});

test("Markdown files sharing a page or folder stem retain distinct bodies", async (t) => {
  const { notes } = await collection(t);
  const result = notes.importMarkdown([
    { path: "a.md", text: "first" }, { path: "a.txt", text: "second" },
    { path: "a/a.md", text: "third" }, { path: "b/b.md", text: "fourth" },
  ]);
  assert.deepEqual(result.ids.map((id) => notes.get(id).text.trim()).sort(), ["first", "fourth", "second", "third"]);
  assert.equal(result.folders, 0);
  assert.equal(result.pages, 4);
});

test("patching a paragraph break rewrites both sides and preserves the next block", () => {
  const doc = markdownToDoc("one\n\ntwo\n\nthree");
  const result = patchDoc(doc, "one\n\n", "one ");
  assert.deepEqual(result.blocks, [0, 1]);
  assert.deepEqual(result.doc, markdownToDoc("one two\n\nthree"));
  assert.deepEqual(patchDoc(doc, "\n\n", " ", { all: true }).doc, markdownToDoc("one two three"));
});

test("inline code preserves literal entity text", () => {
  const source = "`&lt; &amp; &gt;`";
  assert.equal(docToMarkdown(markdownToDoc(source)).trim(), source);
});

test("nested lists under multi-digit markers round-trip and a partial delimiter keeps text", () => {
  const doc = markdownToDoc("11. Parent\n    - nested\n12. End");
  assert.deepEqual(markdownToDoc(docToMarkdown(doc)), doc);
  assert.match(docToMarkdown(markdownToDoc("---\nkept\n---body")), /kept/);
});

test("image-only pages cannot be hidden by converting them to folders", async (t) => {
  const { notes } = await collection(t);
  const p = notes.create({ doc: { type: "doc", content: [{ type: "image", attrs: { src: "image.png" } }] } });
  assert.equal(p.empty, false);
  assert.equal(notes.list().find((n) => n.id === p.id)?.empty, false);
  assert.throws(() => notes.update(p.id, { kind: "folder" }), /empty page/);
});

test("imports resolve paths before ambiguous page titles", async (t) => {
  const { notes } = await collection(t);
  notes.importMarkdown([
    { path: "A/Info.md", text: "first" },
    { path: "B/Info.md", text: "second" },
    { path: "A/Summary.md", text: "[[B/Info]] [Info](../B/Info.md) [Info](Info.md)" },
  ]);
  const links = notes.resolve("A/Summary").doc.content![0].content!.filter((n) => n.type === "noteLink");
  const a = notes.resolve("A/Info").id, b = notes.resolve("B/Info").id;
  assert.deepEqual(links.map((n) => n.attrs?.id), [b, b, a]);
});

test("new and moved notes reject archived or missing parents without changing the tree", async (t) => {
  const { notes } = await collection(t);
  const folder = notes.create({ kind: "folder" });
  const live = notes.create();
  notes.setArchived(folder.id, true);
  assert.throws(() => notes.create({ parentId: folder.id }), { status: 409 });
  assert.throws(() => notes.move(live.id, folder.id), { status: 409 });
  assert.throws(() => notes.move(live.id, "missing"), { status: 404 });
  assert.equal(notes.get(live.id).parentId, null);
});

test("board columns without ids get distinct ids and inherited properties never count as cards", () => {
  const board = checkBoard({ columns: [{ name: "Open" }, { name: "Closed" }] }, checkDoc);
  assert.notEqual(board.columns[0].id, board.columns[1].id);
  const next = addCard(board, undefined, { title: "constructor" });
  assert.equal(findCard(next.board, "constructor").id, next.card.id);
  assert.throws(() => findCard(board, "toString"), { status: 404 });
  const unusual = checkBoard({ columns: [{ cards: ["__proto__"] }], cards: { ["__proto__"]: { title: "test" } } }, checkDoc);
  assert.equal(Object.hasOwn(unusual.cards, "__proto__"), true);
  assert.equal(findCard(JSON.parse(JSON.stringify(unusual)), "__proto__").title, "test");
});

test("bound arrows preserve their free end across style changes and moves, then detach cleanly", () => {
  const box = addElement(emptyScene(), "rectangle", { x: 300, y: 100 });
  const incoming = addElement(box.scene, "arrow", { x: 100, y: 200, to: box.id });
  const outgoing = addElement(incoming.scene, "arrow", { from: box.id, width: 100, height: 90 });
  const styled = editElement(outgoing.scene, box.id, { color: "#cccccc" });
  assert.deepEqual(styled.scene.elements.slice(1), outgoing.scene.elements.slice(1));
  const moved = editElement(styled.scene, box.id, { dx: 90 });
  const end = (el: Record<string, any>) => [el.x + el.points.at(-1)[0], el.y + el.points.at(-1)[1]];
  assert.deepEqual(end(moved.scene.elements[2]), end(outgoing.scene.elements[2]));
  assert.deepEqual([moved.scene.elements[1].x, moved.scene.elements[1].y], [100, 200]);
  const detached = editElement(moved.scene, incoming.id, { from: "", to: "" });
  assert.equal(detached.scene.elements[1].endBinding, null);
  assert.equal(detached.scene.elements[1].startBinding, null);
});

test("resizing a bound label updates its bounds and keeps it centered", () => {
  const box = addElement(emptyScene(), "rectangle", { text: "Label", fontSize: 20, height: 100 });
  const { scene } = editElement(box.scene, box.label!, { fontSize: 36 });
  assert.equal(scene.elements[1].height, 45);
  assert.equal(scene.elements[1].y, 27.5);
});

test("a mixed file and page patch fails before writing to disk", async (t) => {
  const e = await collection(t);
  const dir = join(e.home, "folder");
  mkdirSync(dir);
  const file = join(dir, "file.txt");
  writeFileSync(file, "original");
  const folder = e.folders.open(dir);
  const path = "/api/notes/" + encodeURIComponent("fs:" + folder.id + "/file.txt");
  const app = createApp(e);
  assert.equal((await app.request(path)).status, 200);
  const response = await jsonRequest(app, path, { content: "changed", doc: markdownToDoc("page") }, "PATCH");
  assert.equal(response.status, 400);
  assert.equal(readFileSync(file, "utf8"), "original");
});

function icsEvent(lines: string) {
  return parseIcs("BEGIN:VCALENDAR\nBEGIN:VEVENT\n" + lines + "\nEND:VEVENT\nEND:VCALENDAR").events[0];
}

test("date-only UNTIL includes the last evening in the event's zone", () => {
  const slots = expandRRule({
    startAt: "2026-12-12T02:00:00.000Z", endAt: "2026-12-12T03:00:00.000Z",
    timezone: "America/Phoenix", allDay: false, rrule: "FREQ=DAILY;UNTIL=20261212", exdates: [],
  }, "2026-12-11T00:00:00Z", "2026-12-15T00:00:00Z");
  assert.deepEqual(slots.map((s) => s.startAt), ["2026-12-12T02:00:00.000Z", "2026-12-13T02:00:00.000Z"]);
});

test("floating recurrence cutoffs use the same clock as their start", (t) => {
  timeZone(t, "America/Phoenix");
  const dates = (suffix: string) => expandRRule(
    icsEvent("DTSTART:20261211T190000\nRRULE:FREQ=DAILY;UNTIL=20261212T190000" + suffix),
    "2026-12-11", "2026-12-15",
  ).map((s) => s.startAt);
  assert.deepEqual(dates("Z"), ["2026-12-12T02:00:00.000Z"]);
  assert.deepEqual(dates(""), ["2026-12-12T02:00:00.000Z", "2026-12-13T02:00:00.000Z"]);
});

test("yearly month-day rules consider every month and intersect weekday filters", () => {
  const dates = (filter: string) => expandRRule({
    startAt: "2026-01-01", endAt: "2026-01-02", allDay: true, timezone: "",
    rrule: "FREQ=YEARLY;BYMONTHDAY=1;COUNT=3" + filter, exdates: [],
  }, "2026-01-01", "2027-01-01").map((s) => s.startAt);
  assert.deepEqual(dates(""), ["2026-01-01", "2026-02-01", "2026-03-01"]);
  assert.deepEqual(dates(";BYDAY=TH,SU"), ["2026-01-01", "2026-02-01", "2026-03-01"]);
  assert.deepEqual(dates(";BYDAY=1TH"), ["2026-01-01"]);
});

test("spring gap times are omitted without using COUNT and an explicit fall instant is retained", () => {
  const slots = (startAt: string) => expandRRule({
    startAt, endAt: startAt, timezone: "America/New_York", allDay: false,
    rrule: "FREQ=DAILY;COUNT=2", exdates: [],
  }, "2026-01-01", "2027-01-01").map((s) => s.startAt);
  assert.deepEqual(slots("2026-03-07T07:30:00.000Z"), ["2026-03-07T07:30:00.000Z", "2026-03-09T06:30:00.000Z"]);
  assert.deepEqual(slots("2026-11-01T06:30:00.000Z"), ["2026-11-01T06:30:00.000Z", "2026-11-02T06:30:00.000Z"]);
});

test("switching all-day events to timed events picks 09:00 across both clock changes", async (t) => {
  timeZone(t, "America/New_York");
  const { calendar } = await collection(t);
  for (const [day, expected] of [["2026-03-08", "2026-03-08T13:00:00.000Z"], ["2026-11-01", "2026-11-01T14:00:00.000Z"]]) {
    const ev = calendar.createEvent({ title: "Start", startAt: day, allDay: true });
    assert.equal(calendar.updateEvent(ev.id, { allDay: false }).startAt, expected);
  }
  const series = () => calendar.createEvent({ title: "Daily", startAt: "2026-03-07", allDay: true, rrule: "FREQ=DAILY;COUNT=3" });
  for (const scope of ["this", "following"] as const) {
    assert.equal(calendar.updateEvent(series().id, { allDay: false }, scope, "2026-03-08").startAt, "2026-03-08T13:00:00.000Z");
  }
  assert.throws(() => calendar.updateEvent(series().id, { allDay: false, startAt: "bad" }), { status: 400 });
});

test("invalid compact recurrence cutoffs cannot silently roll to another date", () => {
  for (const end of ["20260230T070000Z", "20260228T256000Z"]) {
    assert.throws(() => parseRRule("FREQ=DAILY;UNTIL=" + end), { status: 400 });
  }
});

test("ICS resolves ambiguous and nonexistent local timestamps using the pre-transition offset", () => {
  assert.equal(icsEvent("DTSTART;TZID=Europe/Berlin:20261025T023000").startAt, "2026-10-25T00:30:00.000Z");
  assert.equal(icsEvent("DTSTART;TZID=Europe/Berlin:20260329T023000").startAt, "2026-03-29T01:30:00.000Z");
});

test("ICS nominal days preserve local time while an explicit 24 hours stays elapsed time", () => {
  const end = (duration: string) => icsEvent("DTSTART;TZID=America/New_York:20260307T090000\nDURATION:" + duration).endAt;
  assert.equal(end("P1D"), "2026-03-08T13:00:00.000Z");
  assert.equal(end("P1DT1H"), "2026-03-08T14:00:00.000Z");
  assert.equal(end("PT24H"), "2026-03-08T14:00:00.000Z");
});

test("subscription transport connects only to the checked addresses and keeps the original host", async (t) => {
  const records = [{ address: "93.184.216.34", family: 4 }];
  const used: unknown[] = [];
  let host: string | undefined;
  const feed = "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n";
  t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected fetch"); });
  t.mock.method(http, "get", (url: URL, opts: RequestOptions, callback: (response: Readable) => void) => {
    host = url.hostname;
    opts.lookup!(url.hostname, { all: true }, (_, list) => used.push(list));
    opts.lookup!(url.hostname, {}, (_, address) => used.push(address));
    callback(Object.assign(Readable.from([Buffer.from(feed)]), { statusCode: 200, headers: {} }));
    return new EventEmitter();
  });
  assert.equal(await fetchSubscribedIcs("http://feed.example/calendar", { lookup: async () => records }), feed);
  assert.equal(host, "feed.example");
  assert.deepEqual(used, [records, records[0].address]);
});

test("subscription timeout covers DNS and failures during redirects or streaming have gateway statuses", async () => {
  const url = "https://feed.example/calendar";
  const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  let expired = false;
  const guard = setTimeout(() => { expired = true; release(); }, 1000);
  try {
    const request = fetchSubscribedIcs(url, { lookup: async () => { await wait; return lookup(); }, timeoutMs: 10, fetchImpl: async () => new Response("late") });
    await assert.rejects(request, { status: 504 });
    assert.equal(expired, false);
  } finally {
    clearTimeout(guard);
    release();
  }
  const redirect = () => new Response(null, { status: 302, headers: { Location: "http://[" } });
  await assert.rejects(fetchSubscribedIcs(url, { lookup, fetchImpl: async () => redirect() }), { status: 502 });
  const broken = (name: string) => new Response(new ReadableStream({ start(c) { c.error(new DOMException("stream failed", name)); } }));
  for (const [name, status] of [["TimeoutError", 504], ["NetworkError", 502]] as const) {
    await assert.rejects(fetchSubscribedIcs(url, { lookup, fetchImpl: async () => broken(name) }), { status });
  }
});
